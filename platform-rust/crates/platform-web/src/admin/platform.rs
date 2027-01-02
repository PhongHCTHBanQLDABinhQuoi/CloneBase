//! admin::platform — chức năng nền tảng (khớp `server/modules/admin/platform.js` + phần sao lưu, thư của `index.js`):
//! danh mục module, tài khoản dịch vụ, mã API, webhook (cấu hình + nhật ký), thư (xem cấu hình, gửi lại),
//! sao lưu (liệt kê, tạo, tải, xóa), nhật ký bàn giao, báo cáo sử dụng + xuất Excel.
//!
//! CÒN Ở NODE (tuyến `any(proxy)` hoặc ký tự đại diện):
//!  - gửi thư thử, gửi/gửi lại/gửi thử webhook: tiến trình gửi (TLS) nằm ở Node;
//!  - xem trước + thực hiện bàn giao: móc nối nằm trong từng phân hệ Node;
//!  - phục hồi sao lưu: phải đóng/mở CSDL Node đang dùng chung; tài liệu API: đọc từ router Node.
//!
//! Bí mật: mã API chỉ trả một lần, CSDL lưu SHA-256; khóa webhook chỉ trả khi tạo/đổi; mật khẩu SMTP
//! không bao giờ trả về; không ghi bí mật vào nhật ký.

use super::*;
use axum::body::Bytes;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path as FsPath, PathBuf};

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/admin/modules", get(modules_list))
        .route("/api/admin/service-accounts", get(service_list).post(service_create))
        .route("/api/admin/api-tokens", get(tokens_list).post(token_create))
        .route("/api/admin/api-tokens/{id}", delete(token_revoke).fallback(proxy::proxy_handler))
        .route("/api/admin/api-tokens/{id}/logs", get(token_logs))
        .route("/api/admin/webhooks", get(hooks_list).post(hook_create))
        .route("/api/admin/webhooks/process", any(proxy::proxy_handler))
        .route("/api/admin/webhooks/deliveries/{id}/resend", any(proxy::proxy_handler))
        .route("/api/admin/webhooks/{id}", put(hook_update).delete(hook_delete).fallback(proxy::proxy_handler))
        .route("/api/admin/webhooks/{id}/secret", post(hook_secret))
        .route("/api/admin/webhooks/{id}/test", any(proxy::proxy_handler))
        .route("/api/admin/webhooks/{id}/deliveries", get(hook_deliveries))
        .route("/api/admin/mail", get(mail_get).put(mail_put))
        .route("/api/admin/mail/test", any(proxy::proxy_handler))
        .route("/api/admin/mail/retry", post(mail_retry))
        .route("/api/admin/backups", get(backups_list).post(backup_create))
        .route("/api/admin/backups/{name}", delete(backup_delete).fallback(proxy::proxy_handler))
        .route("/api/admin/backups/{name}/download", get(backup_download))
        .route("/api/admin/backups/{name}/restore", any(proxy::proxy_handler))
        .route("/api/admin/handover/logs", get(handover_logs))
        .route("/api/admin/usage", get(usage_get))
        .route("/api/admin/usage/export", get(usage_export))
        .route("/api/admin/logo", post(logo_set).delete(logo_remove))
}

const API: &str = "admin.api.manage";
const BACKUP: &str = "admin.backup.manage";
const HANDOVER: &str = "admin.handover.manage";
const USAGE: &str = "admin.usage.view";

fn server_err(what: &str, e: impl std::fmt::Display) -> Response {
    tracing::error!("admin {what}: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi máy chủ")
}
fn random_bytes<const N: usize>() -> Result<[u8; N], Response> {
    let mut b = [0u8; N];
    getrandom::fill(&mut b).map_err(|e| server_err("ngẫu nhiên", e))?;
    Ok(b)
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
/// Giá trị cấu hình (lưu dạng JSON trong `settings`).
async fn setting(db: &PgPool, key: &str) -> Option<Value> {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(db).await.ok().flatten().flatten();
    raw.map(|s| serde_json::from_str(&s).unwrap_or(Value::String(s)))
}
async fn setting_str(db: &PgPool, key: &str) -> String {
    match setting(db, key).await {
        Some(Value::Null) | None => String::new(),
        Some(v) => jstr(&v),
    }
}
fn json_list(v: Option<&Value>) -> Value {
    v.and_then(|v| v.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).filter(Value::is_array).unwrap_or_else(|| json!([]))
}
fn str_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
fn int_of(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0)
}
fn split_roles(rows: &mut [Value]) {
    for r in rows.iter_mut() {
        let Some(o) = r.as_object_mut() else { continue };
        let list: Vec<Value> = o.get("roles").and_then(Value::as_str).map(|s| s.split(',').map(|x| json!(x)).collect()).unwrap_or_default();
        o.insert("roles".into(), Value::Array(list));
    }
}
async fn paged(db: &PgPool, q: &HashMap<String, String>, def: i64, cols: &str, from: &str, ps: &[P]) -> Out {
    let total = count(db, &format!("SELECT COUNT(*) {from}"), ps).await;
    let (limit, offset) = paging(q, def, 200);
    let mut p2 = ps.to_vec();
    p2.push(P::I(limit));
    p2.push(P::I(offset));
    let items = all(db, &format!("SELECT {cols} {from} ORDER BY id DESC LIMIT ? OFFSET ?"), &p2).await;
    ok(json!({ "total": total, "items": items }))
}

// ── Danh mục phân hệ ───────────────────────────────────────────────────────────────────────
/// Phân hệ có móc nối bàn giao ở bản Node.
const HANDOVER_MODULES: &[&str] = &["attendance", "automation", "booking", "citizen", "docs", "esign", "gpmb", "hrm", "ipm", "meetings", "onboarding", "recruit", "requests", "tables", "tasks", "timeoff", "training", "workflow"];
const ICONS: &[(&str, &str)] = &[
    ("admin", "settings"), ("assets", "archive"), ("attendance", "clock"), ("automation", "git-merge"), ("booking", "key"), ("chat", "message"),
    ("citizen", "users"), ("dashboard", "pie-chart"), ("delegation", "user-check"), ("docs", "file-text"), ("drive", "folder"), ("esign", "edit"),
    ("goals", "target"), ("gpmb", "map-pin"), ("hrm", "user-check"), ("ipm", "layers"), ("kpi", "award"), ("meetings", "calendar"), ("news", "rss"),
    ("onboarding", "clipboard"), ("payroll", "briefcase"), ("portal", "user"), ("recruit", "user-check"), ("requests", "send"), ("tables", "database"),
    ("tasks", "check-square"), ("timeoff", "umbrella"), ("training", "book"), ("workflow", "workflow"),
];
async fn modules_list(AuthUser(u): AuthUser) -> Out {
    need(&u, USERS_VIEW)?;
    let out: Vec<Value> = MODULES
        .iter()
        .map(|(id, name)| {
            let icon = ICONS.iter().find(|(m, _)| m == id).map_or("grid", |(_, i)| *i);
            json!({ "id": id, "name": name, "icon": icon, "guest_allowed": !GUEST_BLOCKED.contains(id), "handover": HANDOVER_MODULES.contains(id), "api": true })
        })
        .collect();
    ok(Value::Array(out))
}

// ── Tài khoản dịch vụ ──────────────────────────────────────────────────────────────────────
async fn service_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, API)?;
    let mut rows = all(
        &st.pg,
        "SELECT u.id, u.username, u.full_name, u.status, u.created_at, \
           (SELECT group_concat(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles, \
           (SELECT COUNT(*) FROM api_tokens k WHERE k.user_id = u.id AND k.revoked_at IS NULL) AS tokens \
         FROM users u WHERE u.account_type = 'service' AND u.deleted_at IS NULL ORDER BY u.full_name",
        &[],
    )
    .await;
    split_roles(&mut rows);
    ok(Value::Array(rows))
}
async fn service_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    if !u.can(USERS_MANAGE) {
        return Err(forb("Cần quyền quản lý tài khoản để tạo tài khoản dịch vụ"));
    }
    const SF: &[F] = &[f("username", "Tên đăng nhập", K::S(50), true), f("full_name", "Tên hiển thị", K::S(120), true), f("note", "note", K::S(500), false)];
    let mut d = checked(&b, SF, false)?;
    let roles: Vec<String> = match b.get("roles").and_then(Value::as_array) {
        Some(a) => a.iter().map(jstr).collect(),
        None => vec!["staff".into()],
    };
    // Tài khoản dịch vụ không bao giờ mang vai trò quản trị.
    let roles: Vec<String> = roles.into_iter().filter(|c| c != "admin").collect();
    if !roles.is_empty() && !u.can(ROLES) {
        return Err(forb("Bạn không có quyền phân vai trò"));
    }
    let username = d_str(&d, "username").unwrap_or_default();
    let pw = format!("Sv@{}1", hex(&random_bytes::<24>()?));
    let ts = now_ts();
    d.push(("account_type", P::S("service".into())));
    d.push(("status", P::S("active".into())));
    d.push(("password_hash", P::S(hash(&pw)?)));
    d.push(("must_change_password", P::I(0)));
    d.push(("job_group", P::S("support".into())));
    d.push(("created_at", P::S(ts.clone())));
    d.push(("updated_at", P::S(ts)));
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "users", &d).await?;
    for c in &roles {
        tx_run(&mut tx, "INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ?", &[P::I(id), P::S(c.clone())]).await?;
    }
    commit(tx).await?;
    audit(&st.pg, u.id, "user.create", "user", Some(id), &format!("Tạo tài khoản dịch vụ {username}"), Some(&json!({ "roles": roles }))).await;
    ok(json!({ "id": id }))
}

// ── Mã truy cập API ────────────────────────────────────────────────────────────────────────
fn api_modules() -> Vec<(&'static str, &'static str)> {
    MODULES.iter().filter(|(id, _)| *id != "admin").copied().chain([("directory", "Danh bạ, nhóm người dùng (lõi)")]).collect()
}
async fn rate_per_minute(db: &PgPool) -> i64 {
    setting(db, "api.rate_per_minute").await.as_ref().and_then(jnum).map(|n| n as i64).filter(|n| *n != 0).unwrap_or(120).clamp(10, 5000)
}
async fn tokens_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, API)?;
    let mut items = all(
        &st.pg,
        "SELECT k.id, k.name, k.prefix, k.user_id, k.scope, k.modules, k.expires_at, k.last_used_at, k.last_used_ip, k.use_count, \
           k.revoked_at, k.note, k.created_at, k.created_by, u.username, u.full_name AS user_name, u.status AS user_status, c.full_name AS created_by_name \
         FROM api_tokens k JOIN users u ON u.id = k.user_id LEFT JOIN users c ON c.id = k.created_by \
         ORDER BY k.revoked_at IS NOT NULL, k.id DESC",
        &[],
    )
    .await;
    let td = today();
    for k in items.iter_mut() {
        let exp = str_of(k, "expires_at");
        let state = if !str_of(k, "revoked_at").is_empty() {
            "revoked"
        } else if !exp.is_empty() && exp < td.as_str() {
            "expired"
        } else if str_of(k, "user_status") != "active" {
            "disabled"
        } else {
            "active"
        };
        let mods = json_list(k.get("modules"));
        if let Some(o) = k.as_object_mut() {
            o.insert("modules".into(), mods);
            o.insert("state".into(), json!(state));
        }
    }
    let modules: Vec<Value> = api_modules().into_iter().map(|(id, name)| json!({ "id": id, "name": name })).collect();
    let services = all(&st.pg, "SELECT id, username, full_name, status FROM users WHERE account_type = 'service' AND deleted_at IS NULL ORDER BY full_name", &[]).await;
    ok(json!({ "items": items, "modules": modules, "rate_per_minute": rate_per_minute(&st.pg).await, "service_accounts": services }))
}
/// Hạn tối đa 3 năm: cùng ngày-tháng sau 3 năm (so sánh chuỗi ISO).
fn max_expiry(td: &str) -> String {
    let y: i64 = td.get(..4).and_then(|s| s.parse().ok()).unwrap_or(0);
    format!("{}{}", y + 3, td.get(4..).unwrap_or(""))
}
async fn token_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    const TF: &[F] = &[
        f("name", "Tên mã", K::S(120), true),
        f("user_id", "Tài khoản dịch vụ", K::I(None, None), true),
        f("scope", "Phạm vi", K::E(&["read", "write"]), true),
        f("modules", "Chức năng được gọi", K::A, true),
        f("expires_at", "Hạn dùng", K::D, true),
        f("note", "note", K::S(500), false),
    ];
    let d = checked(&b, TF, false)?;
    let uid = d_int(&d, "user_id").unwrap_or(0);
    let t = one(&st.pg, "SELECT username, status, account_type FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await;
    let Some(t) = t.filter(|t| str_of(t, "account_type") == "service") else { return Err(bad("Mã truy cập phải gắn với một tài khoản dịch vụ")) };
    if str_of(&t, "status") != "active" {
        return Err(bad("Tài khoản dịch vụ đang bị vô hiệu hóa"));
    }
    if is_admin_account(&st.pg, uid).await {
        return Err(bad("Không cấp mã cho tài khoản mang vai trò Quản trị hệ thống"));
    }
    let valid: HashSet<&str> = api_modules().iter().map(|(id, _)| *id).collect();
    let mut mods: Vec<String> = vec![];
    for m in b.get("modules").and_then(Value::as_array).into_iter().flatten().map(jstr) {
        if valid.contains(m.as_str()) && !mods.contains(&m) {
            mods.push(m);
        }
    }
    if mods.is_empty() {
        return Err(bad("Chọn ít nhất một chức năng được gọi"));
    }
    let exp = d_str(&d, "expires_at").unwrap_or_default();
    let td = today();
    if !valid_date(&exp) || exp < td {
        return Err(bad("Hạn dùng phải từ hôm nay trở đi"));
    }
    if exp > max_expiry(&td) {
        return Err(bad("Hạn dùng tối đa 3 năm"));
    }
    // Mã gốc chỉ tồn tại trong phản hồi này; CSDL lưu SHA-256 + 12 ký tự đầu để nhận diện.
    use base64::Engine;
    let raw = format!("qtdh_{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(random_bytes::<32>()?));
    let prefix: String = raw.chars().take(12).collect();
    let (name, scope) = (d_str(&d, "name").unwrap_or_default(), d_str(&d, "scope").unwrap_or_default());
    let row: Data = vec![
        ("name", P::S(name.clone())),
        ("prefix", P::S(prefix.clone())),
        ("token_hash", P::S(hex(&Sha256::digest(raw.as_bytes())))),
        ("user_id", P::I(uid)),
        ("scope", P::S(scope.clone())),
        ("modules", P::S(json!(mods).to_string())),
        ("expires_at", P::S(exp.clone())),
        ("note", d_str(&d, "note").filter(|s| !s.is_empty()).map_or(P::N, P::S)),
        ("created_by", P::I(u.id)),
        ("created_at", P::S(now_ts())),
    ];
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "api_tokens", &row).await?;
    commit(tx).await?;
    let kind = if scope == "write" { "đọc-ghi" } else { "chỉ đọc" };
    audit(&st.pg, u.id, "api_token.create", "api_token", Some(id), &format!("Tạo mã truy cập API \"{name}\" ({kind}) cho {}", str_of(&t, "username")), Some(&json!({ "modules": mods, "expires_at": exp, "prefix": prefix }))).await;
    ok(json!({ "id": id, "token": raw, "prefix": prefix }))
}
async fn token_row(db: &PgPool, id: i64) -> Result<Value, Response> {
    one(db, "SELECT name, prefix FROM api_tokens WHERE id = ?", &[P::I(id)]).await.ok_or_else(|| err(StatusCode::NOT_FOUND, "Không tìm thấy mã truy cập"))
}
async fn token_revoke(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    let k = token_row(&st.pg, id).await?;
    let n = sqlx::query("UPDATE api_tokens SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL").bind(now_ts()).bind(u.id).bind(id).execute(&st.pg).await.map_err(dberr)?;
    if n.rows_affected() == 0 {
        return Err(bad("Mã này đã bị thu hồi"));
    }
    audit(&st.pg, u.id, "api_token.revoke", "api_token", Some(id), &format!("Thu hồi mã truy cập API \"{}\" ({}…)", str_of(&k, "name"), str_of(&k, "prefix")), None).await;
    ok(json!({ "ok": true }))
}
async fn token_logs(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, API)?;
    token_row(&st.pg, id).await?;
    paged(&st.pg, &q, 50, "id, method, path, status, ip, ms, created_at", "FROM api_token_logs WHERE token_id = ?", &[P::I(id)]).await
}

// ── Webhook ra ─────────────────────────────────────────────────────────────────────────────
const MAX_ATTEMPTS: i64 = 8;
const EVENTS: &[(&str, &str)] = &[
    ("task.created", "Công việc: tạo mới"), ("task.status", "Công việc: đổi trạng thái"), ("task.done", "Công việc: hoàn thành"),
    ("request.created", "Đề xuất: gửi mới"), ("request.approved", "Đề xuất: được duyệt"), ("request.rejected", "Đề xuất: bị từ chối"),
    ("request.returned", "Đề xuất: trả lại bổ sung"), ("workflow.created", "Quy trình: tạo phiếu"), ("workflow.stage", "Quy trình: chuyển bước"),
    ("workflow.done", "Quy trình: hoàn thành"), ("workflow.failed", "Quy trình: thất bại"), ("docs.incoming.created", "Văn bản đến: vào sổ"),
    ("docs.outgoing.issued", "Văn bản đi: phát hành"), ("esign.completed", "Ký điện tử: hoàn tất"), ("timeoff.approved", "Nghỉ phép, công tác: được duyệt"),
    ("meeting.created", "Lịch họp: tạo mới"), ("citizen.petition.created", "Tiếp công dân: đơn mới"), ("gpmb.case.updated", "Giải phóng mặt bằng: cập nhật hồ sơ"),
    ("tables.record.created", "Bảng dữ liệu: thêm bản ghi"),
    // Thêm 02/01/2027 — cùng lúc với Tự động hóa: năm sự kiện này máy chủ vốn đã phát, webhook vẫn
    // nhận được nếu đăng ký `*`, nhưng không chọn riêng được vì không có trong danh mục này.
    ("recruit.hired", "Tuyển dụng: tiếp nhận người trúng tuyển thành nhân sự"), ("training.completed", "Đào tạo: học viên hoàn thành khóa"),
    ("request.updated", "Đề xuất: được sửa"), ("request.deleted", "Đề xuất: bị xóa"),
    ("workflow.updated", "Quy trình: sửa phiếu (đổi người xử lý, sửa thông tin)"),
];
fn events_json() -> Value {
    Value::Array(EVENTS.iter().map(|(name, label)| json!({ "name": name, "label": label })).collect())
}
/// `^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,3}$` hoặc `*`.
fn valid_event(e: &str) -> bool {
    if e == "*" {
        return true;
    }
    let parts: Vec<&str> = e.split('.').collect();
    (2..=4).contains(&parts.len())
        && e.starts_with(|c: char| c.is_ascii_lowercase())
        && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_'))
}
/// Chặn liên kết cục bộ (dịch vụ siêu dữ liệu đám mây) và địa chỉ không định tuyến. Node kiểm lại lúc gửi (cả DNS).
fn blocked_ip(ip: std::net::IpAddr) -> bool {
    use std::net::IpAddr;
    let v4 = |a: std::net::Ipv4Addr| a.is_link_local() || a.octets()[0] == 0;
    match ip {
        IpAddr::V4(a) => v4(a),
        IpAddr::V6(a) => a.to_ipv4_mapped().map_or(a.is_unspecified() || (a.segments()[0] & 0xffc0) == 0xfe80, v4),
    }
}
fn check_url(raw: &str) -> Result<reqwest::Url, &'static str> {
    let u = reqwest::Url::parse(raw.trim()).map_err(|_| "Địa chỉ URL không hợp lệ")?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("URL phải bắt đầu bằng http:// hoặc https://");
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err("URL không được chứa tên đăng nhập, mật khẩu");
    }
    let host = u.host_str().unwrap_or("").trim_start_matches('[').trim_end_matches(']');
    if host.parse().is_ok_and(blocked_ip) {
        return Err("Không cho phép gửi tới địa chỉ liên kết cục bộ (169.254.x.x)");
    }
    Ok(u)
}
const HOOK_F: &[F] = &[
    f("name", "Tên webhook", K::S(120), true),
    f("url", "Địa chỉ nhận (URL)", K::S(500), true),
    f("events", "Sự kiện", K::A, true),
    f("enabled", "enabled", K::B, false),
];
fn clean_hook(b: &Value, partial: bool) -> Result<Data, Response> {
    let mut d = checked(b, HOOK_F, partial)?;
    // PUT một phần không được xóa trắng trường bắt buộc.
    if d.iter().any(|(k, p)| *k != "enabled" && matches!(p, P::N) || matches!(p, P::S(s) if s.is_empty())) {
        return Err(bad("Tên, địa chỉ nhận và sự kiện không được để trống"));
    }
    if let Some(url) = d_str(&d, "url") {
        let u = check_url(&url).map_err(bad)?;
        d_set(&mut d, "url", P::S(u.to_string()));
    }
    if let Some(ev) = d_str(&d, "events") {
        let mut list: Vec<String> = vec![];
        for e in serde_json::from_str::<Vec<Value>>(&ev).unwrap_or_default().iter().map(jstr) {
            if valid_event(&e) && !list.contains(&e) {
                list.push(e);
            }
        }
        if list.is_empty() {
            return Err(bad("Chọn ít nhất một sự kiện"));
        }
        d_set(&mut d, "events", P::S(json!(list).to_string()));
    }
    Ok(d)
}
async fn hook_row(db: &PgPool, id: i64) -> Result<Value, Response> {
    one(db, "SELECT id, name FROM webhooks WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| err(StatusCode::NOT_FOUND, "Không tìm thấy webhook"))
}
fn ts_days_ago(days: i64) -> String {
    let now = now_ts();
    let d = parse_day(&now).and_then(|d| d.checked_sub(time::Duration::days(days))).map(ymd).unwrap_or_default();
    format!("{d}{}", now.get(10..).unwrap_or(""))
}
async fn hooks_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, API)?;
    let rows = all(&st.pg, "SELECT * FROM webhooks WHERE deleted_at IS NULL ORDER BY id DESC", &[]).await;
    let since = ts_days_ago(1);
    let mut items = vec![];
    for w in &rows {
        let s = one(
            &st.pg,
            "SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed, \
               SUM(CASE WHEN status = 'success' AND delivered_at >= ? THEN 1 ELSE 0 END) AS ok24h FROM webhook_deliveries WHERE webhook_id = ?",
            &[P::S(since.clone()), P::I(int_of(w, "id"))],
        )
        .await
        .unwrap_or(Value::Null);
        let hint: String = str_of(w, "secret").chars().take(4).collect();
        items.push(json!({
            "id": w["id"], "name": w["name"], "url": w["url"], "events": json_list(w.get("events")), "enabled": int_of(w, "enabled") != 0,
            "last_status": w["last_status"], "last_delivery_at": w["last_delivery_at"], "created_at": w["created_at"],
            "stats": { "pending": int_of(&s, "pending"), "failed": int_of(&s, "failed"), "ok24h": int_of(&s, "ok24h") },
            "secret_hint": format!("{hint}…"),
        }));
    }
    ok(json!({ "items": items, "events": events_json(), "max_attempts": MAX_ATTEMPTS }))
}
async fn hook_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    let mut d = clean_hook(&b, false)?;
    if !matches!(d_get(&d, "enabled"), Some(P::I(_))) {
        d_set(&mut d, "enabled", P::I(1));
    }
    let name = d_str(&d, "name").unwrap_or_default();
    let host = d_str(&d, "url").and_then(|s| reqwest::Url::parse(&s).ok()).and_then(|u| u.host_str().map(String::from)).unwrap_or_default();
    let events = json_list(Some(&json!(d_str(&d, "events"))));
    let secret = hex(&random_bytes::<24>()?);
    let ts = now_ts();
    d.push(("secret", P::S(secret.clone())));
    d.push(("created_by", P::I(u.id)));
    d.push(("created_at", P::S(ts.clone())));
    d.push(("updated_at", P::S(ts)));
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "webhooks", &d).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "webhook.create", "webhook", Some(id), &format!("Tạo webhook \"{name}\" tới {host}"), Some(&json!({ "events": events }))).await;
    ok(json!({ "id": id, "secret": secret }))
}
async fn hook_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    let w = hook_row(&st.pg, id).await?;
    let mut d = clean_hook(&b, true)?;
    let changes = d_json(&d);
    d.push(("updated_at", P::S(now_ts())));
    let mut tx = begin(&st.pg).await?;
    tx_update(&mut tx, "webhooks", id, &d).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "webhook.update", "webhook", Some(id), &format!("Cập nhật webhook \"{}\"", str_of(&w, "name")), Some(&changes)).await;
    ok(json!({ "ok": true }))
}
async fn hook_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    let w = hook_row(&st.pg, id).await?;
    let mut tx = begin(&st.pg).await?;
    tx_run(&mut tx, "UPDATE webhooks SET deleted_at = ?, enabled = 0 WHERE id = ?", &[P::S(now_ts()), P::I(id)]).await?;
    tx_run(&mut tx, "UPDATE webhook_deliveries SET status = 'failed', last_error = 'Webhook đã bị xóa', next_attempt_at = NULL WHERE webhook_id = ? AND status = 'pending'", &[P::I(id)]).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "webhook.delete", "webhook", Some(id), &format!("Xóa webhook \"{}\"", str_of(&w, "name")), None).await;
    ok(json!({ "ok": true }))
}
async fn hook_secret(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, API)?;
    let w = hook_row(&st.pg, id).await?;
    let secret = hex(&random_bytes::<24>()?);
    sqlx::query("UPDATE webhooks SET secret = ?, updated_at = ? WHERE id = ?").bind(&secret).bind(now_ts()).bind(id).execute(&st.pg).await.map_err(dberr)?;
    audit(&st.pg, u.id, "webhook.secret", "webhook", Some(id), &format!("Tạo lại khóa bí mật của webhook \"{}\"", str_of(&w, "name")), None).await;
    ok(json!({ "secret": secret }))
}
async fn hook_deliveries(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, API)?;
    if count(&st.pg, "SELECT COUNT(*) FROM webhooks WHERE id = ?", &[P::I(id)]).await == 0 {
        return Err(err(StatusCode::NOT_FOUND, "Không tìm thấy webhook"));
    }
    let mut from = "FROM webhook_deliveries WHERE webhook_id = ?".to_string();
    let mut ps = vec![P::I(id)];
    if let Some(s) = q.get("status").filter(|s| ["pending", "success", "failed"].contains(&s.as_str())) {
        from.push_str(" AND status = ?");
        ps.push(P::S(s.clone()));
    }
    paged(&st.pg, &q, 30, "id, event, payload, status, attempts, next_attempt_at, http_status, duration_ms, last_error, manual, created_at, delivered_at, updated_at", &from, &ps).await
}

// ── Thư điện tử (SMTP) ─────────────────────────────────────────────────────────────────────
async fn mail_get(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, SETTINGS)?;
    let db = &st.pg;
    let host = setting_str(db, "mail.host").await;
    let user = setting_str(db, "mail.user").await;
    let from = setting_str(db, "mail.from_addr").await;
    let port = setting_str(db, "mail.port").await.parse::<i64>().ok().filter(|p| *p != 0).unwrap_or(587);
    let secure = Some(setting_str(db, "mail.secure").await).filter(|s| !s.is_empty()).unwrap_or_else(|| "starttls".into());
    let stats = one(
        db,
        "SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed, \
           SUM(CASE WHEN status = 'sent' AND sent_at >= ? THEN 1 ELSE 0 END) AS sent24h FROM email_queue",
        &[P::S(ts_days_ago(1))],
    )
    .await
    .unwrap_or(Value::Null);
    let last = one(db, "SELECT last_error FROM email_queue WHERE status IN ('failed','pending') AND last_error IS NOT NULL ORDER BY id DESC LIMIT 1", &[]).await;
    let file_mode = std::env::var("MAIL_TRANSPORT").is_ok_and(|v| v.eq_ignore_ascii_case("file"));
    let configured = !host.is_empty() && (!from.is_empty() || user.contains('@'));
    // Mật khẩu SMTP KHÔNG bao giờ trả về: chỉ báo đã đặt hay chưa.
    let pass_set = !setting_str(db, "mail.pass").await.is_empty();
    ok(json!({
        "host": host, "port": port, "secure": secure, "user": user, "from_addr": from,
        "from_name": setting_str(db, "mail.from_name").await,
        "app_url": setting_str(db, "mail.app_url").await.trim_end_matches('/'),
        "pass_set": pass_set, "transport": if file_mode { "file" } else { "smtp" }, "configured": configured,
        "stats": { "pending": int_of(&stats, "pending"), "failed": int_of(&stats, "failed"), "sent24h": int_of(&stats, "sent24h"), "last_error": last.map(|l| l["last_error"].clone()) },
    }))
}
/// Trường chữ theo `validate` của Node: `None` = không gửi, `Some(Null)` = gửi null.
fn mail_text(b: &Value, key: &str, label: &str, max: usize, trim: bool) -> Result<Option<Value>, Response> {
    let s = match b.get(key) {
        None => return Ok(None),
        Some(Value::Null) => return Ok(Some(Value::Null)),
        Some(v) if v.is_array() || v.is_object() => return Err(bad(format!("{label} không hợp lệ"))),
        Some(v) => jstr(v),
    };
    let s = if trim { s.trim().to_string() } else { s };
    if s.encode_utf16().count() > max {
        return Err(bad(format!("{label} tối đa {max} ký tự")));
    }
    Ok(Some(Value::String(s)))
}
/// Khớp `mail.EMAIL_RE` của Node.
fn mail_address(s: &str) -> bool {
    let part = |p: &str| !p.is_empty() && !p.chars().any(|c| c.is_whitespace() || "@<>(),;:\"".contains(c));
    s.split_once('@').is_some_and(|(local, domain)| {
        part(local) && part(domain) && domain.char_indices().any(|(i, c)| c == '.' && i > 0 && i + 1 < domain.len())
    })
}
/// `^https?://[^\s/?#]+` (không phân biệt hoa thường).
fn web_url(s: &str) -> bool {
    let l = s.to_ascii_lowercase();
    l.strip_prefix("http://").or_else(|| l.strip_prefix("https://")).is_some_and(|r| r.chars().next().is_some_and(|c| !c.is_whitespace() && !"/?#".contains(c)))
}

/// Ghi cấu hình SMTP, khớp `r.put('/mail')` của Node. Chỉ tám khoá `mail.*`; mật khẩu để trống là
/// giữ nguyên, không vào nhật ký, không trả về.
async fn mail_put(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let db = &st.pg;
    let host = mail_text(&b, "host", "Máy chủ SMTP", 200, true)?;
    let port = match b.get("port") {
        None => None,
        Some(Value::Null) => Some(Value::Null),
        Some(v) if v.as_str() == Some("") => Some(Value::Null),
        Some(v) => match jnum(v).filter(|n| n.fract() == 0.0) {
            None => return Err(bad("Cổng phải là số nguyên")),
            Some(n) if n < 1.0 => return Err(bad("Cổng tối thiểu 1")),
            Some(n) if n > 65535.0 => return Err(bad("Cổng tối đa 65535")),
            Some(n) => Some(json!(n as i64)),
        },
    };
    let secure = match b.get("secure") {
        None => None,
        Some(Value::Null) => Some(Value::Null),
        Some(v) => match v.as_str() {
            Some("") => Some(Value::Null),
            Some("tls" | "starttls" | "none") => Some(v.clone()),
            _ => return Err(bad("Bảo mật không hợp lệ")),
        },
    };
    let user = mail_text(&b, "user", "user", 200, true)?;
    let pass = mail_text(&b, "pass", "pass", 500, false)?;
    let clear_pass = b.get("clear_pass").map(|v| v.as_bool() == Some(true) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on")));
    let from_addr = mail_text(&b, "from_addr", "from_addr", 200, true)?;
    let from_name = mail_text(&b, "from_name", "from_name", 120, true)?;
    let mut app_url = mail_text(&b, "app_url", "app_url", 300, true)?;

    let text = |v: &Option<Value>| v.as_ref().and_then(Value::as_str).unwrap_or("").to_string();
    let host_s = text(&host);
    if !host_s.chars().all(|c| c.is_ascii_alphanumeric() || ".:-".contains(c)) {
        return Err(bad("Tên máy chủ SMTP không hợp lệ"));
    }
    if !text(&from_addr).is_empty() && !mail_address(&text(&from_addr)) {
        return Err(bad("Địa chỉ người gửi không đúng định dạng email"));
    }
    let merged = async |new: &Option<Value>, key: &str| match new {
        Some(v) => v.as_str().unwrap_or("").to_string(),
        None => setting_str(db, key).await,
    };
    let cur_host = merged(&host, "mail.host").await;
    if !cur_host.is_empty() && merged(&from_addr, "mail.from_addr").await.is_empty() && !mail_address(&merged(&user, "mail.user").await) {
        return Err(bad("Cần nhập địa chỉ người gửi (hoặc tài khoản SMTP phải là một địa chỉ email)"));
    }
    let url_s = text(&app_url);
    if !url_s.is_empty() {
        if !web_url(&url_s) {
            return Err(bad("Địa chỉ truy cập hệ thống phải bắt đầu bằng http:// hoặc https://"));
        }
        app_url = Some(json!(url_s.trim_end_matches('/')));
    } else if app_url.is_none() && !cur_host.is_empty() && setting_str(db, "mail.app_url").await.is_empty() {
        // Như `req.protocol` của Node: chỉ tin `X-Forwarded-Proto` khi đặt TRUST_PROXY=true.
        let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok());
        let trusted = std::env::var("TRUST_PROXY").is_ok_and(|v| v == "true");
        let proto = if trusted && head("x-forwarded-proto").is_some_and(|p| p.split(',').next().is_some_and(|p| p.trim() == "https")) { "https" } else { "http" };
        app_url = head("host").map(|host| json!(format!("{proto}://{host}")));
    }

    let fields = [("host", "mail.host", &host), ("port", "mail.port", &port), ("secure", "mail.secure", &secure), ("user", "mail.user", &user),
        ("from_addr", "mail.from_addr", &from_addr), ("from_name", "mail.from_name", &from_name), ("app_url", "mail.app_url", &app_url)];
    let mut items = Vec::new();
    let mut logged = serde_json::Map::new();
    for (name, key, v) in fields {
        if let Some(v) = v {
            items.push((key, if v.is_null() { json!("") } else { v.clone() }));
            logged.insert(name.into(), v.clone());
        }
    }
    if let Some(c) = clear_pass {
        logged.insert("clear_pass".into(), json!(c));
    }
    let new_pass = text(&pass);
    if clear_pass == Some(true) {
        items.push(("mail.pass", json!("")));
    } else if !new_pass.is_empty() {
        items.push(("mail.pass", json!(new_pass)));
    }
    if !new_pass.is_empty() {
        logged.insert("pass_changed".into(), json!(true));
    }
    save_settings(db, &st.events, u.id, &items).await?;
    audit(db, u.id, "settings.mail", "settings", None, "Cập nhật cấu hình thư điện tử (SMTP)", Some(&Value::Object(logged))).await;
    mail_get(State(st), AuthUser(u)).await
}
/// Xếp lại thư lỗi; tác vụ nền của Node gửi ở chu kỳ kế tiếp.
async fn mail_retry(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let n = sqlx::query("UPDATE email_queue SET status = 'pending', attempts = 0, next_attempt_at = NULL WHERE status = 'failed' AND (kind IS NULL OR kind <> 'password_reset')")
        .execute(&st.pg)
        .await
        .map_err(dberr)?
        .rows_affected();
    audit(&st.pg, u.id, "settings.mail_retry", "settings", None, &format!("Gửi lại {n} thư lỗi"), None).await;
    ok(json!({ "ok": true, "retried": n }))
}

// ── Sao lưu ────────────────────────────────────────────────────────────────────────────────
fn upload_dir() -> PathBuf {
    PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
}
/// `BACKUP_DIR`, mặc định cạnh thư mục uploads (trùng `data/backups` của Node).
fn backup_dir() -> PathBuf {
    std::env::var("BACKUP_DIR").map(PathBuf::from).unwrap_or_else(|_| upload_dir().parent().unwrap_or(FsPath::new("../data")).join("backups"))
}
/// Chỉ nhận tên thư mục dạng `backup-…` — loại `..`, `.` và mọi ký tự phân cách đường dẫn.
fn valid_backup_name(n: &str) -> bool {
    n.starts_with("backup-") && n.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'-'))
}
fn backup_path(name: &str) -> Result<PathBuf, Response> {
    if !valid_backup_name(name) {
        return Err(bad("Tên bản sao lưu không hợp lệ"));
    }
    let p = backup_dir().join(name);
    if p.is_dir() {
        Ok(p)
    } else {
        Err(err(StatusCode::NOT_FOUND, "Không tìm thấy bản sao lưu"))
    }
}
fn dir_size(p: &FsPath) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    rd.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => dir_size(&e.path()),
            _ => e.metadata().map_or(0, |m| m.len()),
        })
        .sum()
}
/// Sao chép cây thư mục; bỏ qua liên kết tượng trưng.
fn copy_dir(from: &FsPath, to: &FsPath) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let t = e.file_type()?;
        if t.is_dir() {
            copy_dir(&e.path(), &to.join(e.file_name()))?;
        } else if t.is_file() {
            std::fs::copy(e.path(), to.join(e.file_name()))?;
        }
    }
    Ok(())
}
fn scan_backups() -> Vec<Value> {
    let Ok(rd) = std::fs::read_dir(backup_dir()) else { return vec![] };
    let mut items: Vec<(String, Value)> = rd
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !name.starts_with("backup-") {
                return None;
            }
            let info: Value = std::fs::read_to_string(e.path().join("info.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
            let kind = info.get("kind").and_then(Value::as_str).unwrap_or("manual");
            let v = json!({ "name": name, "kind": kind, "note": str_of(&info, "note"), "created_at": info.get("created_at"), "size": dir_size(&e.path()) });
            Some((name, v))
        })
        .collect();
    items.sort_by(|a, b| b.0.cmp(&a.0));
    items.into_iter().map(|(_, v)| v).collect()
}
async fn backups_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, BACKUP)?;
    let items = tokio::task::spawn_blocking(scan_backups).await.map_err(|e| server_err("sao lưu", e))?;
    // Sao lưu tự động vẫn do bộ lập lịch Node chạy.
    let auto = setting(&st.pg, "backup.auto").await.is_some_and(|v| !matches!(v, Value::Null | Value::Bool(false)));
    let mut jobs: Vec<Value> = if auto {
        let at = Some(setting_str(&st.pg, "backup.time").await).filter(|s| !s.is_empty()).unwrap_or_else(|| "23:00".into());
        vec![json!({ "name": "core.backup", "kind": "daily", "at": at, "where": "node" })]
    } else {
        vec![]
    };
    // Gộp các tác vụ nền đang chạy trong tiến trình Node (hàng đợi thư, quét chuông thông báo,
    // webhook ra, dọn phiên…). Không gộp thì trang này chỉ hiện một dòng, và tác vụ nào chết cũng
    // không ai thấy. Hỏi Node không được ⇒ giữ nguyên danh sách, không làm hỏng trang.
    for j in st.events.node_jobs().await {
        let ten = j.get("name").and_then(Value::as_str).unwrap_or("").to_string();
        if ten.is_empty() || jobs.iter().any(|x| x.get("name").and_then(Value::as_str) == Some(ten.as_str())) {
            continue;
        }
        jobs.push(j);
    }
    ok(json!({ "items": items, "jobs": jobs }))
}
async fn backup_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?;
    need(&u, BACKUP)?;
    let note: String = body.as_ref().map(|Json(b)| str_of(b, "note")).unwrap_or("").chars().take(200).collect();
    let ts = now_ts();
    let name = format!("backup-{}-manual", ts.replace(['-', ':'], "").replace(' ', "-"));
    let dir = backup_dir().join(&name);
    std::fs::create_dir_all(backup_dir()).map_err(|e| server_err("sao lưu", e))?;
    // `create_dir` thất bại nếu đã tồn tại — không ghi đè bản sao lưu cùng giây.
    std::fs::create_dir(&dir).map_err(|_| err(StatusCode::CONFLICT, "Vừa có bản sao lưu cùng thời điểm, hãy thử lại"))?;
    let db_out = dir.join("app.db").to_string_lossy().into_owned();
    if let Err(e) = sqlx::query("VACUUM INTO ?").bind(db_out).execute(&st.pg).await {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(dberr(e));
    }
    let info = json!({ "name": name, "kind": "manual", "note": note, "created_at": ts.replace(' ', "T"), "version": 1 });
    let d2 = dir.clone();
    let size = tokio::task::spawn_blocking(move || -> std::io::Result<u64> {
        if upload_dir().is_dir() {
            copy_dir(&upload_dir(), &d2.join("uploads"))?;
        }
        std::fs::write(d2.join("info.json"), info.to_string())?;
        Ok(dir_size(&d2))
    })
    .await
    .map_err(|e| server_err("sao lưu", e))?;
    let size = match size {
        Ok(s) => s,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(server_err("sao lưu", e));
        }
    };
    audit(&st.pg, u.id, "backup.create", "backup", None, &format!("Tạo bản sao lưu {name}"), None).await;
    ok(json!({ "name": name, "size": size }))
}
async fn backup_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(name): Path<String>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, BACKUP)?;
    let p = backup_path(&name)?;
    std::fs::remove_dir_all(p).map_err(|e| server_err("xóa sao lưu", e))?;
    audit(&st.pg, u.id, "backup.delete", "backup", None, &format!("Xóa bản sao lưu {name}"), None).await;
    ok(json!({ "ok": true }))
}
async fn backup_download(State(st): State<AppState>, AuthUser(u): AuthUser, Path(name): Path<String>) -> Out {
    need(&u, BACKUP)?;
    let p = backup_path(&name)?.join("app.db");
    let bytes = tokio::fs::read(p).await.map_err(|_| err(StatusCode::NOT_FOUND, "Bản sao lưu thiếu tệp CSDL"))?;
    audit(&st.pg, u.id, "backup.download", "backup", None, &format!("Tải bản sao lưu {name}"), None).await;
    Ok(download(bytes, "application/octet-stream", &format!("{name}.db")))
}
fn download(bytes: Vec<u8>, mime: &'static str, name: &str) -> Response {
    use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_TYPE};
    ([(CONTENT_TYPE, mime.to_string()), (CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")), (CACHE_CONTROL, "no-store".to_string())], bytes).into_response()
}

// ── Nhật ký bàn giao ───────────────────────────────────────────────────────────────────────
async fn handover_logs(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, HANDOVER)?;
    let total = count(&st.pg, "SELECT COUNT(*) FROM handover_logs", &[]).await;
    let (limit, offset) = paging(&q, 30, 200);
    let mut items = all(
        &st.pg,
        "SELECT h.*, f.full_name AS from_name, o.full_name AS to_name, a.full_name AS actor_name FROM handover_logs h \
         LEFT JOIN users f ON f.id = h.from_user_id LEFT JOIN users o ON o.id = h.to_user_id LEFT JOIN users a ON a.id = h.actor_id \
         ORDER BY h.id DESC LIMIT ? OFFSET ?",
        &[P::I(limit), P::I(offset)],
    )
    .await;
    for x in items.iter_mut() {
        let r = json_list(x.get("results"));
        if let Some(o) = x.as_object_mut() {
            o.insert("results".into(), r);
        }
    }
    ok(json!({ "total": total, "items": items }))
}

// ── Báo cáo sử dụng ────────────────────────────────────────────────────────────────────────
fn parse_day(s: &str) -> Option<time::Date> {
    let s = s.get(..10)?;
    if !valid_date(s) {
        return None;
    }
    let m = time::Month::try_from(s[5..7].parse::<u8>().ok()?).ok()?;
    time::Date::from_calendar_date(s[..4].parse().ok()?, m, s[8..10].parse().ok()?).ok()
}
fn ymd(d: time::Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}
fn monday(d: time::Date) -> time::Date {
    d.saturating_sub(time::Duration::days(d.weekday().number_days_from_monday() as i64))
}
/// Tiền tố hành động nhật ký (`task.create`) → phân hệ.
fn module_of(p: &str) -> &str {
    let has = |id: &str| MODULES.iter().any(|(m, _)| *m == id);
    match p {
        "auth" | "session" | "file" | "comment" => return "core",
        "settings" | "user" | "role" | "department" | "position" | "holiday" | "backup" | "login_history" | "group" | "api_token" | "webhook" | "handover" => return "admin",
        "doc" => return "docs",
        _ => {}
    }
    if has(p) {
        return p;
    }
    let plural = format!("{p}s");
    MODULES.iter().find(|(m, _)| *m == plural).or_else(|| MODULES.iter().find(|(m, _)| !p.is_empty() && (m.starts_with(p) || p.starts_with(m)))).map_or("core", |(m, _)| *m)
}
fn module_label(k: &str) -> &str {
    MODULES.iter().find(|(id, _)| *id == k).map_or("Lõi hệ thống (đăng nhập, tệp, bình luận)", |(_, n)| *n)
}
/// Khoảng báo cáo tối đa (ngày) — chặn vòng lặp dựng cột quá lớn.
const MAX_RANGE_DAYS: i64 = 3660;

async fn usage(db: &PgPool, q: &HashMap<String, String>) -> Result<Value, Response> {
    let to = q.get("to").filter(|s| s.len() == 10).and_then(|s| parse_day(s)).or_else(|| parse_day(&today())).ok_or_else(|| bad("Ngày không hợp lệ"))?;
    let from = q.get("from").filter(|s| s.len() == 10).and_then(|s| parse_day(s)).unwrap_or_else(|| to.saturating_sub(time::Duration::days(29)));
    if from > to {
        return Err(bad("Ngày bắt đầu phải trước ngày kết thúc"));
    }
    if (to - from).whole_days() > MAX_RANGE_DAYS {
        return Err(bad("Khoảng báo cáo tối đa 10 năm"));
    }
    let weekly = q.get("group").map(String::as_str) == Some("week");
    let inactive_days = q.get("inactive_days").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0).unwrap_or(60).clamp(1, 3650);
    let range = [P::S(format!("{} 00:00:00", ymd(from))), P::S(format!("{} 23:59:59", ymd(to)))];
    let key = |d: &str| parse_day(d).map(|d| ymd(if weekly { monday(d) } else { d })).unwrap_or_default();

    // Đăng nhập theo ngày / tuần: (thành công, thất bại, người)
    let mut buckets: BTreeMap<String, (i64, i64, HashSet<i64>)> = BTreeMap::new();
    let mut d = if weekly { monday(from) } else { from };
    while d <= to {
        buckets.insert(ymd(d), Default::default());
        d = d.saturating_add(time::Duration::days(if weekly { 7 } else { 1 }));
    }
    for r in all(db, "SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n, SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed FROM login_history WHERE created_at BETWEEN ? AND ? GROUP BY d", &range).await {
        if let Some(b) = buckets.get_mut(&key(str_of(&r, "d"))) {
            b.0 += int_of(&r, "n") - int_of(&r, "failed");
            b.1 += int_of(&r, "failed");
        }
    }
    for r in all(db, "SELECT DISTINCT substr(created_at, 1, 10) AS d, user_id FROM login_history WHERE success = 1 AND user_id IS NOT NULL AND created_at BETWEEN ? AND ?", &range).await {
        if let Some(b) = buckets.get_mut(&key(str_of(&r, "d"))) {
            b.2.insert(int_of(&r, "user_id"));
        }
    }
    let (total_ok, total_failed) = buckets.values().fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1));
    let logins: Vec<Value> = buckets
        .iter()
        .map(|(p, b)| {
            let end = if weekly { parse_day(p).map(|d| ymd(d.saturating_add(time::Duration::days(6)))).unwrap_or_default() } else { p.clone() };
            json!({ "period": p, "period_end": end, "logins": b.0, "failed": b.1, "users": b.2.len() })
        })
        .collect();
    let active_users = count(db, "SELECT COUNT(DISTINCT user_id) FROM login_history WHERE success = 1 AND created_at BETWEEN ? AND ?", &range).await;
    let total_users = count(db, "SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND status = 'active' AND COALESCE(account_type, 'staff') <> 'service'", &[]).await;

    // Người dùng hoạt động theo phân hệ
    let acts = all(db, "SELECT CASE WHEN instr(action, '.') > 0 THEN substr(action, 1, instr(action, '.') - 1) ELSE action END AS p, COUNT(*) AS n, user_id FROM audit_logs WHERE created_at BETWEEN ? AND ? AND user_id IS NOT NULL GROUP BY p, user_id", &range).await;
    let mut mods: BTreeMap<String, (i64, HashSet<i64>)> = BTreeMap::new();
    for a in &acts {
        let m = mods.entry(module_of(str_of(a, "p")).to_string()).or_default();
        m.0 += int_of(a, "n");
        m.1.insert(int_of(a, "user_id"));
    }
    let mut mods: Vec<(String, i64, usize)> = mods.into_iter().map(|(k, (n, us))| (k, n, us.len())).collect();
    mods.sort_by(|a, b| b.2.cmp(&a.2).then(b.1.cmp(&a.1)));
    let modules: Vec<Value> = mods.iter().map(|(k, n, us)| json!({ "key": k, "label": module_label(k), "actions": n, "users": us })).collect();

    // Tài khoản không hoạt động
    let mut inactive = all(
        db,
        "SELECT u.id, u.username, u.full_name, u.last_login_at, u.created_at, COALESCE(u.account_type, 'staff') AS account_type, u.expires_at, d.name AS department_name \
         FROM users u LEFT JOIN departments d ON d.id = u.department_id \
         WHERE u.deleted_at IS NULL AND u.status = 'active' AND COALESCE(u.account_type, 'staff') <> 'service' AND u.username <> 'admin' \
           AND COALESCE(u.last_login_at, u.created_at, '2000-01-01') < ? \
         ORDER BY COALESCE(u.last_login_at, '0'), u.full_name",
        &[P::S(ts_days_ago(inactive_days))],
    )
    .await;
    let now_day = parse_day(&today());
    for x in inactive.iter_mut() {
        let days = match (now_day, parse_day(str_of(x, "last_login_at"))) {
            (Some(n), Some(l)) => json!((n - l).whole_days()),
            _ => Value::Null,
        };
        if let Some(o) = x.as_object_mut() {
            o.insert("days".into(), days);
        }
    }

    // Dung lượng tệp
    let live = one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NULL", &[]).await.unwrap_or(Value::Null);
    let gone = one(db, "SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NOT NULL", &[]).await.unwrap_or(Value::Null);
    let mut by_mod: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for e in all(db, "SELECT COALESCE(entity, '') AS entity, COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NULL GROUP BY entity", &[]).await {
        let ent = str_of(&e, "entity");
        let k = if ent.is_empty() { "core" } else { module_of(ent.split(['.', '_', ':']).next().unwrap_or("")) };
        let x = by_mod.entry(k.to_string()).or_default();
        x.0 += int_of(&e, "n");
        x.1 += int_of(&e, "size");
    }
    let mut by_mod: Vec<(String, (i64, i64))> = by_mod.into_iter().collect();
    by_mod.sort_by(|a, b| b.1 .1.cmp(&a.1 .1));
    let by_module: Vec<Value> = by_mod
        .iter()
        .map(|(k, (n, s))| json!({ "key": k, "label": if k == "core" { "Lõi (bình luận, tệp chưa gắn, ảnh)" } else { module_label(k) }, "files": n, "size": s }))
        .collect();
    let top = all(db, "SELECT f.uploaded_by AS user_id, u.full_name, COUNT(*) AS files, COALESCE(SUM(f.size), 0) AS size FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.deleted_at IS NULL GROUP BY f.uploaded_by ORDER BY size DESC LIMIT 10", &[]).await;
    let db_file: String = sqlx::query_as::<_, (i64, String, String)>("PRAGMA database_list").fetch_all(db).await.ok().and_then(|r| r.into_iter().find(|x| x.1 == "main")).map(|x| x.2).unwrap_or_default();
    let flen = |p: &str| std::fs::metadata(p).map_or(0, |m| m.len());
    let db_size = flen(&db_file) + flen(&format!("{db_file}-wal"));
    let backup_size = tokio::task::spawn_blocking(|| dir_size(&backup_dir())).await.unwrap_or(0);
    let n_inactive = inactive.len();
    Ok(json!({
        "range": { "from": ymd(from), "to": ymd(to), "group": if weekly { "week" } else { "day" }, "inactive_days": inactive_days },
        "totals": { "logins": total_ok, "failed": total_failed, "active_users": active_users, "total_users": total_users, "inactive": n_inactive },
        "logins": logins, "modules": modules, "inactive": inactive,
        "storage": { "files": int_of(&live, "n"), "size": int_of(&live, "size"), "deleted_files": int_of(&gone, "n"), "deleted_size": int_of(&gone, "size"),
                     "db_size": db_size, "backup_size": backup_size, "by_module": by_module, "top_uploaders": top },
    }))
}
async fn usage_get(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, USAGE)?;
    ok(usage(&st.pg, &q).await?)
}

/// Một sheet: tiêu đề in đậm; số ghi kiểu số, còn lại ghi CHUỖI (không bao giờ thành công thức).
fn sheet(wb: &mut rust_xlsxwriter::Workbook, name: &str, cols: &[(&str, &str)], rows: &[Value]) -> Result<(), rust_xlsxwriter::XlsxError> {
    let bold = rust_xlsxwriter::Format::new().set_bold();
    let ws = wb.add_worksheet();
    ws.set_name(name)?;
    for (c, (label, _)) in cols.iter().enumerate() {
        ws.write_with_format(0, c as u16, *label, &bold)?;
        ws.set_column_width(c as u16, 22)?;
    }
    for (r, row) in rows.iter().enumerate() {
        let r = r as u32 + 1;
        for (c, (_, key)) in cols.iter().enumerate() {
            match row.get(*key) {
                Some(Value::Number(n)) => {
                    ws.write_number(r, c as u16, n.as_f64().unwrap_or(0.0))?;
                }
                Some(Value::String(s)) => {
                    ws.write_string(r, c as u16, s)?;
                }
                _ => {}
            }
        }
    }
    ws.set_freeze_panes(1, 0)?;
    Ok(())
}
fn usage_workbook(u: &Value) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let arr = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let mb = |v: &Value| json!((v.as_f64().unwrap_or(0.0) / 1_048_576.0 * 100.0).round() / 100.0);
    let weekly = u["range"]["group"] == "week";
    let mut wb = rust_xlsxwriter::Workbook::new();
    sheet(
        &mut wb,
        if weekly { "Dang nhap theo tuan" } else { "Dang nhap theo ngay" },
        &[(if weekly { "Tuần từ ngày" } else { "Ngày" }, "period"), ("Đến ngày", "period_end"), ("Lượt đăng nhập thành công", "logins"), ("Lượt thất bại", "failed"), ("Số người đăng nhập", "users")],
        &arr(&u["logins"]),
    )?;
    sheet(&mut wb, "Hoat dong theo module", &[("Phân hệ", "label"), ("Số người hoạt động", "users"), ("Số thao tác", "actions")], &arr(&u["modules"]))?;
    let mut inactive = arr(&u["inactive"]);
    for x in inactive.iter_mut() {
        let kind = match str_of(x, "account_type") {
            "guest" => "Khách",
            "service" => "Tài khoản dịch vụ",
            _ => "Viên chức, người lao động",
        };
        x["account_type"] = json!(kind);
    }
    sheet(
        &mut wb,
        "Khong hoat dong",
        &[("Tên đăng nhập", "username"), ("Họ và tên", "full_name"), ("Phòng ban", "department_name"), ("Loại tài khoản", "account_type"), ("Đăng nhập gần nhất", "last_login_at"), ("Số ngày không đăng nhập", "days")],
        &inactive,
    )?;
    let s = &u["storage"];
    let mut files: Vec<Value> = arr(&s["by_module"]).iter().map(|x| json!({ "label": x["label"], "files": x["files"], "mb": mb(&x["size"]) })).collect();
    files.push(json!({ "label": "Tổng cộng tệp đang dùng", "files": s["files"], "mb": mb(&s["size"]) }));
    files.push(json!({ "label": "Tệp đã xóa (chờ dọn)", "files": s["deleted_files"], "mb": mb(&s["deleted_size"]) }));
    files.push(json!({ "label": "Cơ sở dữ liệu", "mb": mb(&s["db_size"]) }));
    files.push(json!({ "label": "Bản sao lưu", "mb": mb(&s["backup_size"]) }));
    sheet(&mut wb, "Dung luong tep", &[("Phân hệ", "label"), ("Số tệp", "files"), ("Dung lượng (MB)", "mb")], &files)?;
    wb.save_to_buffer()
}
async fn usage_export(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, USAGE)?;
    let rep = usage(&st.pg, &q).await?;
    let (from, to) = (str_of(&rep["range"], "from").to_string(), str_of(&rep["range"], "to").to_string());
    let buf = usage_workbook(&rep).map_err(|e| server_err("xuất Excel", e))?;
    audit(&st.pg, u.id, "usage.export", "usage", None, &format!("Xuất báo cáo sử dụng hệ thống {from} đến {to}"), None).await;
    Ok(download(buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", &format!("bao-cao-su-dung-{from}-{to}.xlsx")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_names_reject_traversal() {
        assert!(valid_backup_name("backup-20260101-000000-manual"));
        for bad in ["..", ".", "backup-/../x", "backup-a\\b", "other"] {
            assert!(!valid_backup_name(bad), "{bad}");
        }
    }
    #[test]
    fn webhook_url_rules() {
        assert!(check_url("https://example.test/hook").is_ok());
        for bad in ["ftp://a", "http://u:p@example.test/", "http://169.254.169.254/", "http://[fe80::1]/", "http://[::ffff:169.254.1.1]/", "http://0.0.0.0/"] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn event_names() {
        assert!(valid_event("*"));
        assert!(valid_event("docs.incoming.created"));
        assert!(!valid_event("task"));
        assert!(!valid_event("Task.created"));
    }
    #[test]
    fn audit_prefix_to_module() {
        assert_eq!(module_of("task"), "tasks");
        assert_eq!(module_of("user"), "admin");
        assert_eq!(module_of("auth"), "core");
    }
}

// ── Biểu trưng đơn vị ─────────────────────────────────────────────────────────────────────
// Trước đây phần này "vướng thư mục tệp" nên để Node. Nhưng `GET /api/meta` do Rust phục vụ đã trả
// `logoUrl` trỏ tới `/api/meta/logo`, nên khi chạy **một tiến trình Rust cho một cơ quan** (Cách A)
// thì đường dẫn ấy 404: trang đăng nhập và đầu trang mất biểu trưng. Thư mục tệp không có gì vướng
// hơn ảnh đại diện — dùng lại đúng cách đọc/ghi của `account.rs`.

/// 1 MB, đúng hạn mức của bản Node (`imageUpload(1024 * 1024, 'Biểu trưng')`).
const LOGO_MAX: usize = 1024 * 1024;

/// Đường dẫn tệp biểu trưng, chỉ trong `branding/`, không cho đi ra ngoài kho tải lên.
fn logo_path(rel: &str) -> Option<PathBuf> {
    let name = rel.strip_prefix("branding/")?;
    (!name.is_empty() && !name.contains(['/', '\\']) && !name.contains(".."))
        .then(|| crate::account::upload_dir().join("branding").join(name))
}

/// `logoUrl` trả về giao diện: kèm mốc sửa để trình duyệt không giữ ảnh cũ trong bộ đệm.
async fn logo_url(db: &PgPool) -> Value {
    let rel = setting_str(db, "org.logo_path").await;
    if rel.is_empty() {
        return Value::Null;
    }
    let ver = Some(setting_str(db, "org.logo_updated_at").await).filter(|s| !s.is_empty()).unwrap_or_else(|| "1".into());
    json!(format!("/api/meta/logo?v={}", ver.replace([' ', ':'], "-")))
}

async fn logo_set(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let ct = h.get(axum::http::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let data = crate::account::file_part(ct, &body).filter(|d| !d.is_empty()).ok_or_else(|| bad("Chưa chọn tệp ảnh"))?;
    if data.len() > LOGO_MAX {
        return Err(err(StatusCode::PAYLOAD_TOO_LARGE, "Biểu trưng vượt quá dung lượng cho phép (1024 KB)"));
    }
    // Loại ảnh theo NỘI DUNG THẬT, không tin đuôi tệp hay Content-Type người gửi khai.
    let (ext, mime) = crate::account::sniff_image(data).ok_or_else(|| bad("Tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ"))?;
    let dir = crate::account::upload_dir().join("branding");
    let io = |e: std::io::Error| {
        tracing::error!("biểu trưng: lưu tệp: {e}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "không lưu được biểu trưng")
    };
    std::fs::create_dir_all(&dir).map_err(io)?;
    let rand = platform_core::security::random_token().ok_or_else(|| err(StatusCode::INTERNAL_SERVER_ERROR, "không lưu được biểu trưng"))?;
    let name = format!("logo-{}-{}.{ext}", crate::account::unix_now(), &rand[..12]);
    std::fs::write(dir.join(&name), data).map_err(io)?;
    let rel = format!("branding/{name}");
    let cu = setting_str(&st.pg, "org.logo_path").await;
    crate::admin::save_settings(
        &st.pg,
        &st.events,
        u.id,
        &[("org.logo_path", json!(rel)), ("org.logo_updated_at", json!(now_ts()))],
    )
    .await?;
    // Xóa tệp cũ SAU khi đã ghi khóa mới: đổi thứ tự thì lỗi ghi sẽ để lại một khóa trỏ vào hư không.
    if !cu.is_empty() && cu != rel {
        if let Some(p) = logo_path(&cu) {
            let _ = std::fs::remove_file(p);
        }
    }
    audit(
        &st.pg,
        u.id,
        "settings.logo",
        "settings",
        None,
        "Thay biểu trưng đơn vị",
        Some(&json!({ "size": data.len(), "mime": mime })),
    )
    .await;
    ok(json!({ "logoUrl": logo_url(&st.pg).await }))
}

async fn logo_remove(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let cu = setting_str(&st.pg, "org.logo_path").await;
    crate::admin::save_settings(
        &st.pg,
        &st.events,
        u.id,
        &[("org.logo_path", Value::Null), ("org.logo_updated_at", json!(now_ts()))],
    )
    .await?;
    if !cu.is_empty() {
        if let Some(p) = logo_path(&cu) {
            let _ = std::fs::remove_file(p);
        }
    }
    audit(&st.pg, u.id, "settings.logo_reset", "settings", None, "Dùng lại biểu trưng mặc định", None).await;
    ok(json!({ "logoUrl": Value::Null }))
}

/// `GET /api/meta/logo` — ảnh biểu trưng. KHÔNG cần đăng nhập: trang đăng nhập cũng hiện biểu trưng.
pub(crate) async fn logo_get(State(st): State<AppState>) -> Result<Response, Response> {
    let none = || err(StatusCode::NOT_FOUND, "Chưa đặt biểu trưng riêng");
    let rel = setting_str(&st.pg, "org.logo_path").await;
    let path = Some(rel).filter(|s| !s.is_empty()).as_deref().and_then(logo_path).ok_or_else(none)?;
    let data = std::fs::read(&path).map_err(|_| err(StatusCode::NOT_FOUND, "Biểu trưng không còn trên máy chủ"))?;
    let (_, mime) = crate::account::sniff_image(&data).ok_or_else(none)?;
    Ok((
        [
            (axum::http::header::CONTENT_TYPE, mime),
            (axum::http::header::CACHE_CONTROL, "public, max-age=86400"),
            (axum::http::header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox"),
            (axum::http::header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        data,
    )
        .into_response())
}

#[cfg(test)]
mod thu_bieu_trung {
    use super::logo_path;

    #[test]
    fn duong_dan_bieu_trung_khong_di_ra_ngoai_kho_tai_len() {
        assert!(logo_path("branding/logo-1.png").is_some());
        assert!(logo_path("branding/../app.db").is_none());
        assert!(logo_path("branding/a/b.png").is_none());
        assert!(logo_path("avatars/u1.png").is_none(), "chỉ nhận thư mục branding");
        assert!(logo_path("branding/").is_none());
        assert!(logo_path("app.db").is_none());
    }
}
