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
//! (user_groups/user_group_roles), account_type (khách/dịch vụ — user có password_hash NULL tức
//! tài khoản dịch vụ đã bị export loại sẵn), 2FA, lịch sử đăng nhập. ĐÃ nhập: phòng ban/chức danh
//! + trường tổ chức của user (department/position/manager/is_manager) để chạy được data-scope.
//!
//! Liên kết tổ chức dùng KHOÁ TỰ NHIÊN (export đã giải quyết sẵn, không mang id Node sang):
//! phòng ban/chức danh = `key` (code | "name:<tên>"); quản lý trực tiếp = username. Nhập theo
//! nhiều lượt để gỡ phụ thuộc vòng: phòng ban (cơ bản) → users (dept/pos/is_manager) → phòng ban
//! (cha + trưởng/phó/lãnh đạo) → users (manager_id). Không cần ràng buộc UNIQUE trên DB: tra
//! find-or-insert trong một transaction (dữ liệu nhỏ, chạy lại idempotent).

use anyhow::{Context, Result};
use serde::Deserialize;
use sqlx::PgPool;
use std::collections::HashMap;

#[derive(Deserialize, Default)]
struct Export {
    #[serde(default)]
    roles: Vec<RoleRow>,
    #[serde(default)]
    permissions: Vec<PermRow>,
    #[serde(default)]
    role_permissions: Vec<RolePermRow>,
    #[serde(default)]
    positions: Vec<PositionRow>,
    #[serde(default)]
    departments: Vec<DeptRow>,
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
struct PositionRow {
    key: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    code: Option<String>,
    #[serde(default = "lvl5")]
    level: i32,
    #[serde(default = "professional")]
    job_group: String,
    #[serde(default)]
    sort_order: i32,
}
fn lvl5() -> i32 {
    5
}
fn professional() -> String {
    "professional".to_string()
}
#[derive(Deserialize)]
struct DeptRow {
    key: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    code: Option<String>,
    #[serde(default = "department")]
    kind: String,
    #[serde(default)]
    sort_order: i32,
    #[serde(default)]
    parent_key: Option<String>,
    #[serde(default)]
    head_username: Option<String>,
    #[serde(default)]
    deputy_username: Option<String>,
    #[serde(default)]
    leader_username: Option<String>,
}
fn department() -> String {
    "department".to_string()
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
    #[serde(default)]
    is_manager: bool,
    #[serde(default)]
    dept_key: Option<String>,
    #[serde(default)]
    pos_key: Option<String>,
    #[serde(default)]
    manager_username: Option<String>,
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
    println!("  positions        : {}", report.positions);
    println!("  departments      : {}", report.departments);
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
    positions: usize,
    departments: usize,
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

    // 4) Positions — find-or-insert theo khoá tự nhiên. Lưu bản đồ khoá → id.
    let mut pos_id: HashMap<String, i64> = HashMap::new();
    for p in &data.positions {
        if p.key.trim().is_empty() {
            continue;
        }
        let id = find_or_insert_position(&mut tx, p).await?;
        pos_id.insert(p.key.clone(), id);
        rep.positions += 1;
    }

    // 5) Departments — LƯỢT A: tạo/cập nhật phần cơ bản (chưa gắn cha / trưởng-phó-lãnh đạo,
    //    vì cha có thể nhập sau và trưởng/phó là user chưa tồn tại). Lưu bản đồ khoá → id.
    let mut dept_id: HashMap<String, i64> = HashMap::new();
    for d in &data.departments {
        if d.key.trim().is_empty() {
            continue;
        }
        let id = find_or_insert_department(&mut tx, d).await?;
        dept_id.insert(d.key.clone(), id);
        rep.departments += 1;
    }

    // 6) Users (upsert theo username đã chuẩn hoá). Giữ nguyên password_hash (scrypt). Gắn
    //    department_id/position_id/is_manager ngay; manager_id để LƯỢT sau (cần mọi user tồn tại).
    for u in &data.users {
        let username = norm_username(&u.username);
        if username.is_empty() || u.password_hash.trim().is_empty() {
            rep.skipped
                .push(format!("user '{}' thiếu username/password_hash", u.username));
            continue;
        }
        let dept = u.dept_key.as_deref().and_then(|k| dept_id.get(k).copied());
        if u.dept_key.is_some() && dept.is_none() {
            rep.skipped.push(format!(
                "user '{}': phòng ban '{}' không khớp",
                u.username,
                u.dept_key.as_deref().unwrap_or("")
            ));
        }
        let pos = u.pos_key.as_deref().and_then(|k| pos_id.get(k).copied());
        if u.pos_key.is_some() && pos.is_none() {
            rep.skipped.push(format!(
                "user '{}': chức danh '{}' không khớp",
                u.username,
                u.pos_key.as_deref().unwrap_or("")
            ));
        }
        sqlx::query(
            "INSERT INTO users (username, full_name, email, password_hash, is_active, \
               must_change_password, department_id, position_id, is_manager) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
             ON CONFLICT (username) DO UPDATE SET \
               full_name = EXCLUDED.full_name, email = EXCLUDED.email, \
               password_hash = EXCLUDED.password_hash, is_active = EXCLUDED.is_active, \
               must_change_password = EXCLUDED.must_change_password, \
               department_id = EXCLUDED.department_id, position_id = EXCLUDED.position_id, \
               is_manager = EXCLUDED.is_manager, updated_at = now()",
        )
        .bind(&username)
        .bind(&u.full_name)
        .bind(&u.email)
        .bind(&u.password_hash)
        .bind(u.status == "active")
        .bind(u.must_change_password)
        .bind(dept)
        .bind(pos)
        .bind(u.is_manager)
        .execute(&mut *tx)
        .await?;
        rep.users += 1;
    }

    // 7) Departments — LƯỢT B: gắn cha + trưởng/phó/lãnh đạo (user giờ đã tồn tại).
    for d in &data.departments {
        let Some(&id) = dept_id.get(&d.key) else {
            continue;
        };
        let parent = d.parent_key.as_deref().and_then(|k| dept_id.get(k).copied());
        if d.parent_key.is_some() && parent.is_none() {
            rep.skipped.push(format!(
                "phòng ban '{}': cha '{}' không khớp",
                d.key,
                d.parent_key.as_deref().unwrap_or("")
            ));
        }
        let head = user_id_by_username(&mut tx, d.head_username.as_deref()).await?;
        let deputy = user_id_by_username(&mut tx, d.deputy_username.as_deref()).await?;
        let leader = user_id_by_username(&mut tx, d.leader_username.as_deref()).await?;
        sqlx::query(
            "UPDATE departments SET parent_id = $2, head_user_id = $3, \
               deputy_user_id = $4, leader_user_id = $5, updated_at = now() WHERE id = $1",
        )
        .bind(id)
        .bind(parent)
        .bind(head)
        .bind(deputy)
        .bind(leader)
        .execute(&mut *tx)
        .await?;
    }

    // 8) Users — LƯỢT B: gắn quản lý trực tiếp (manager_id) theo username.
    for u in &data.users {
        let Some(mgr_name) = u.manager_username.as_deref() else {
            continue;
        };
        let username = norm_username(&u.username);
        let mgr = user_id_by_username(&mut tx, Some(mgr_name)).await?;
        if mgr.is_none() {
            rep.skipped
                .push(format!("user '{}': quản lý '{}' không khớp", u.username, mgr_name));
            continue;
        }
        sqlx::query("UPDATE users SET manager_id = $2, updated_at = now() WHERE username = $1")
            .bind(&username)
            .bind(mgr)
            .execute(&mut *tx)
            .await?;
    }

    // 9) user_roles — khoá (username, role_code).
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

/// Tra user id theo username (đã chuẩn hoá). `None` nếu không truyền hoặc không có.
async fn user_id_by_username(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    username: Option<&str>,
) -> Result<Option<i64>> {
    let Some(name) = username else {
        return Ok(None);
    };
    let name = norm_username(name);
    if name.is_empty() {
        return Ok(None);
    }
    let row: Option<(i64,)> = sqlx::query_as("SELECT id FROM users WHERE username = $1")
        .bind(&name)
        .fetch_optional(&mut **tx)
        .await?;
    Ok(row.map(|r| r.0))
}

/// Find-or-insert chức danh theo khoá tự nhiên (code nếu có, ngược lại name+code NULL). Trả id.
async fn find_or_insert_position(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    p: &PositionRow,
) -> Result<i64> {
    let code = p.code.as_deref().map(str::trim).filter(|c| !c.is_empty());
    let existing: Option<(i64,)> = match code {
        Some(c) => sqlx::query_as("SELECT id FROM positions WHERE code = $1 AND deleted_at IS NULL")
            .bind(c)
            .fetch_optional(&mut **tx)
            .await?,
        None => sqlx::query_as(
            "SELECT id FROM positions WHERE name = $1 AND code IS NULL AND deleted_at IS NULL",
        )
        .bind(&p.name)
        .fetch_optional(&mut **tx)
        .await?,
    };
    if let Some((id,)) = existing {
        sqlx::query(
            "UPDATE positions SET name = $2, code = $3, level = $4, job_group = $5, \
               sort_order = $6 WHERE id = $1",
        )
        .bind(id)
        .bind(&p.name)
        .bind(&p.code)
        .bind(p.level)
        .bind(&p.job_group)
        .bind(p.sort_order)
        .execute(&mut **tx)
        .await?;
        Ok(id)
    } else {
        let (id,): (i64,) = sqlx::query_as(
            "INSERT INTO positions (name, code, level, job_group, sort_order) \
             VALUES ($1, $2, $3, $4, $5) RETURNING id",
        )
        .bind(&p.name)
        .bind(&p.code)
        .bind(p.level)
        .bind(&p.job_group)
        .bind(p.sort_order)
        .fetch_one(&mut **tx)
        .await?;
        Ok(id)
    }
}

/// Find-or-insert phòng ban theo khoá tự nhiên (LƯỢT A — chỉ phần cơ bản). Trả id.
async fn find_or_insert_department(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    d: &DeptRow,
) -> Result<i64> {
    let code = d.code.as_deref().map(str::trim).filter(|c| !c.is_empty());
    let existing: Option<(i64,)> = match code {
        Some(c) => {
            sqlx::query_as("SELECT id FROM departments WHERE code = $1 AND deleted_at IS NULL")
                .bind(c)
                .fetch_optional(&mut **tx)
                .await?
        }
        None => sqlx::query_as(
            "SELECT id FROM departments WHERE name = $1 AND code IS NULL AND deleted_at IS NULL",
        )
        .bind(&d.name)
        .fetch_optional(&mut **tx)
        .await?,
    };
    if let Some((id,)) = existing {
        sqlx::query(
            "UPDATE departments SET name = $2, code = $3, kind = $4, sort_order = $5, \
               updated_at = now() WHERE id = $1",
        )
        .bind(id)
        .bind(&d.name)
        .bind(&d.code)
        .bind(&d.kind)
        .bind(d.sort_order)
        .execute(&mut **tx)
        .await?;
        Ok(id)
    } else {
        let (id,): (i64,) = sqlx::query_as(
            "INSERT INTO departments (name, code, kind, sort_order) \
             VALUES ($1, $2, $3, $4) RETURNING id",
        )
        .bind(&d.name)
        .bind(&d.code)
        .bind(&d.kind)
        .bind(d.sort_order)
        .fetch_one(&mut **tx)
        .await?;
        Ok(id)
    }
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
