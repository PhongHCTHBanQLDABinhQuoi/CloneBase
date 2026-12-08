//! platform-migrate — nhập người dùng + vai trò + quyền từ bản Node (SQLite) sang PostgreSQL.
//!
//! KHÔNG đọc SQLite trực tiếp (tránh phụ thuộc C/libsqlite3 trên toolchain GNU). Thay vào đó:
//!   1. Chạy `node scripts/export-node-data.js <app.db> > data/node-export.json` (Node đọc SQLite
//!      bằng `node:sqlite`, xuất JSON theo KHOÁ TỰ NHIÊN: role.code, perm_code, username).
//!   2. `platform-migrate <node-export.json>` đọc JSON đó và upsert sang PG.
//!
//! Hash mật khẩu scrypt của Node được GIỮ NGUYÊN; `platform-core::auth::verify_password` verify
//! được, và login ở gateway sẽ tự rehash sang Argon2id. Khớp theo khoá tự nhiên nên chạy lại
//! (idempotent) an toàn — cập nhật bản ghi đã có.
//!
//! GIỚI HẠN bước này (ghi rõ để làm tiếp): CHƯA nhập vai trò thừa hưởng qua nhóm
//! (user_groups/user_group_roles), phòng ban/chức danh, account_type (khách/dịch vụ — user có
//! password_hash NULL tức tài khoản dịch vụ đã bị export loại sẵn), 2FA, lịch sử đăng nhập.

use anyhow::{Context, Result};
use serde::Deserialize;
use sqlx::PgPool;

#[derive(Deserialize, Default)]
struct Export {
    #[serde(default)]
    roles: Vec<RoleRow>,
    #[serde(default)]
    permissions: Vec<PermRow>,
    #[serde(default)]
    role_permissions: Vec<RolePermRow>,
    #[serde(default)]
    users: Vec<UserRow>,
    #[serde(default)]
    user_roles: Vec<UserRoleRow>,
}

#[derive(Deserialize)]
struct RoleRow {
    code: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    is_system: bool,
}
#[derive(Deserialize)]
struct PermRow {
    code: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
}
#[derive(Deserialize)]
struct RolePermRow {
    role_code: String,
    perm_code: String,
}
#[derive(Deserialize)]
struct UserRow {
    username: String,
    #[serde(default)]
    full_name: String,
    #[serde(default)]
    email: Option<String>,
    password_hash: String,
    #[serde(default = "active")]
    status: String,
    #[serde(default)]
    must_change_password: bool,
}
fn active() -> String {
    "active".to_string()
}
#[derive(Deserialize)]
struct UserRoleRow {
    username: String,
    role_code: String,
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();

    let path = std::env::args().nth(1).context(
        "Dùng: platform-migrate <node-export.json>  (tạo bằng: node scripts/export-node-data.js <app.db>)",
    )?;
    let raw = std::fs::read_to_string(&path).with_context(|| format!("không đọc được {path}"))?;
    let data: Export = serde_json::from_str(&raw).context("JSON export không hợp lệ")?;

    let database_url =
        std::env::var("DATABASE_URL").context("thiếu DATABASE_URL (đặt trong .env)")?;
    let pg = platform_core::db::connect_pg(&database_url)
        .await
        .context("không kết nối được PostgreSQL")?;

    // Bảo đảm schema + vai trò hệ thống đã sẵn (phòng khi chạy trước platform-web lần đầu).
    platform_core::migrate::run(&pg).await.context("chạy migration lõi")?;
    platform_core::seed::seed_system_roles(&pg)
        .await
        .context("gieo vai trò hệ thống")?;

    let report = import(&pg, &data).await.context("nhập dữ liệu")?;

    println!("── platform-migrate: HOÀN TẤT ──");
    println!("  roles            : {}", report.roles);
    println!("  permissions      : {}", report.permissions);
    println!("  role_permissions : {}", report.role_permissions);
    println!("  users            : {}", report.users);
    println!("  user_roles       : {}", report.user_roles);
    if !report.skipped.is_empty() {
        println!("  BỎ QUA ({}):", report.skipped.len());
        for s in &report.skipped {
            println!("    - {s}");
        }
    }
    Ok(())
}

#[derive(Default)]
struct Report {
    roles: usize,
    permissions: usize,
    role_permissions: usize,
    users: usize,
    user_roles: usize,
    skipped: Vec<String>,
}

fn norm_username(s: &str) -> String {
    // Node: username UNIQUE COLLATE NOCASE + login dùng lower(username). Chuẩn hoá về chữ thường.
    s.trim().to_lowercase()
}

async fn import(pg: &PgPool, data: &Export) -> Result<Report> {
    let mut rep = Report::default();
    let mut tx = pg.begin().await?;

    // 1) Roles (upsert theo code).
    for r in &data.roles {
        if r.code.trim().is_empty() {
            continue;
        }
        sqlx::query(
            "INSERT INTO roles (code, name, is_system) VALUES ($1, $2, $3) \
             ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_system = EXCLUDED.is_system",
        )
        .bind(&r.code)
        .bind(if r.name.is_empty() { &r.code } else { &r.name })
        .bind(r.is_system)
        .execute(&mut *tx)
        .await?;
        rep.roles += 1;
    }

    // 2) Permissions (upsert theo code). description = name ?? description của Node.
    for p in &data.permissions {
        if p.code.trim().is_empty() {
            continue;
        }
        let desc = p.name.clone().or_else(|| p.description.clone());
        upsert_perm(&mut tx, &p.code, desc.as_deref()).await?;
        rep.permissions += 1;
    }

    // 3) role_permissions — khoá (role_code, perm_code). Bảo đảm perm tồn tại (kể cả '*' không
    //    nằm trong bảng permissions của Node) rồi mới liên kết theo id.
    for rp in &data.role_permissions {
        upsert_perm(&mut tx, &rp.perm_code, None).await?;
        let affected = sqlx::query(
            "INSERT INTO role_permissions (role_id, permission_id) \
             SELECT r.id, p.id FROM roles r, permissions p \
             WHERE r.code = $1 AND p.code = $2 \
             ON CONFLICT DO NOTHING",
        )
        .bind(&rp.role_code)
        .bind(&rp.perm_code)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if affected == 0 {
            // đã tồn tại HOẶC role_code không khớp role nào.
            let role_ok: Option<(i64,)> = sqlx::query_as("SELECT id FROM roles WHERE code = $1")
                .bind(&rp.role_code)
                .fetch_optional(&mut *tx)
                .await?;
            if role_ok.is_none() {
                rep.skipped
                    .push(format!("role_permission: role '{}' không tồn tại", rp.role_code));
                continue;
            }
        }
        rep.role_permissions += 1;
    }

    // 4) Users (upsert theo username đã chuẩn hoá). Giữ nguyên password_hash (scrypt).
    for u in &data.users {
        let username = norm_username(&u.username);
        if username.is_empty() || u.password_hash.trim().is_empty() {
            rep.skipped
                .push(format!("user '{}' thiếu username/password_hash", u.username));
            continue;
        }
        sqlx::query(
            "INSERT INTO users (username, full_name, email, password_hash, is_active, must_change_password) \
             VALUES ($1, $2, $3, $4, $5, $6) \
             ON CONFLICT (username) DO UPDATE SET \
               full_name = EXCLUDED.full_name, email = EXCLUDED.email, \
               password_hash = EXCLUDED.password_hash, is_active = EXCLUDED.is_active, \
               must_change_password = EXCLUDED.must_change_password, updated_at = now()",
        )
        .bind(&username)
        .bind(&u.full_name)
        .bind(&u.email)
        .bind(&u.password_hash)
        .bind(u.status == "active")
        .bind(u.must_change_password)
        .execute(&mut *tx)
        .await?;
        rep.users += 1;
    }

    // 5) user_roles — khoá (username, role_code).
    for ur in &data.user_roles {
        let username = norm_username(&ur.username);
        let affected = sqlx::query(
            "INSERT INTO user_roles (user_id, role_id) \
             SELECT u.id, r.id FROM users u, roles r \
             WHERE u.username = $1 AND r.code = $2 \
             ON CONFLICT DO NOTHING",
        )
        .bind(&username)
        .bind(&ur.role_code)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if affected == 0 {
            let both: Option<(i64, i64)> = sqlx::query_as(
                "SELECT (SELECT id FROM users WHERE username = $1), (SELECT id FROM roles WHERE code = $2)",
            )
            .bind(&username)
            .bind(&ur.role_code)
            .fetch_optional(&mut *tx)
            .await?;
            if both.is_none() {
                rep.skipped.push(format!(
                    "user_role: ('{}','{}') không khớp",
                    ur.username, ur.role_code
                ));
                continue;
            }
        }
        rep.user_roles += 1;
    }

    tx.commit().await?;
    Ok(rep)
}

/// Upsert một permission theo code (idempotent). Chỉ cập nhật description khi truyền vào.
async fn upsert_perm(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    code: &str,
    description: Option<&str>,
) -> Result<()> {
    if code.trim().is_empty() {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO permissions (code, description) VALUES ($1, $2) \
         ON CONFLICT (code) DO UPDATE SET description = COALESCE(EXCLUDED.description, permissions.description)",
    )
    .bind(code)
    .bind(description)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
