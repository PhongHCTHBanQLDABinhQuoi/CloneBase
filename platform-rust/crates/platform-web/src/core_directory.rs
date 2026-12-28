//! Danh bạ (`GET /api/directory/{users,departments,positions}`) — nhóm lõi `directory` của `PORTED_CORE`.
//!
//! Bản chuẩn: `server/core/routes.js` (mục "Danh bạ") + `rbac.guestScopeIds`.
//!   * Đăng nhập là đủ; không cần quyền riêng.
//!   * Điện thoại, thư, ngày sinh theo lựa chọn ẩn của từng người; chính chủ và người có `admin.users.view`
//!     (không phải khách) thấy đủ.
//!   * Khách chỉ thấy người trong phạm vi; tài khoản dịch vụ không hiện.
//!
//! Yêu cầu mang mã API (`Authorization: Bearer`) và phương thức khác GET đẩy sang Node: Node sở hữu việc xác thực
//! mã API (phạm vi, giới hạn tần suất, nhật ký).

use std::collections::HashSet;

use axum::extract::{Request, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;

use crate::auth::err;
use crate::goals::row_json;
use crate::{proxy, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/directory/users", get(users).fallback(proxy::proxy_handler))
        .route("/api/directory/departments", get(departments).fallback(proxy::proxy_handler))
        .route("/api/directory/positions", get(positions).fallback(proxy::proxy_handler))
}

/// Người gọi theo cookie; `Err` = câu trả lời phải gửi ngay (chuyển Node hoặc 401).
#[allow(clippy::result_large_err)]
async fn caller(st: &AppState, req: Request) -> Result<(User, Option<String>), Response> {
    let bearer = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split_once(char::is_whitespace))
        .is_some_and(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"));
    if bearer {
        return Err(proxy::proxy_handler(State(st.clone()), req).await);
    }
    match req.extensions().get::<User>() {
        Some(u) => Ok((u.clone(), req.uri().query().map(String::from))),
        None => Err(err(StatusCode::UNAUTHORIZED, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại")),
    }
}

fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("directory: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}

async fn rows(db: &SqlitePool, sql: &'static str) -> Result<Vec<Value>, Response> {
    Ok(sqlx::query(sql).fetch_all(db).await.map_err(db_err)?.iter().map(row_json).collect())
}

/// `Some(phạm vi)` nếu người gọi là tài khoản khách: bản thân, người quản lý, thành viên cùng nhóm, đồng nghiệp
/// cùng phòng — khớp `rbac.guestScopeIds` của Node.
pub(crate) async fn guest_scope(db: &SqlitePool, u: &User) -> Result<Option<HashSet<i64>>, sqlx::Error> {
    let row: Option<(Option<String>, Option<i64>)> =
        sqlx::query_as("SELECT account_type, manager_id FROM users WHERE id = ?").bind(u.id).fetch_optional(db).await?;
    let Some((Some(kind), manager_id)) = row else { return Ok(None) };
    if kind != "guest" {
        return Ok(None);
    }
    let mut ids: HashSet<i64> = HashSet::from([u.id]);
    ids.extend(manager_id.filter(|m| *m != 0));
    let mates: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT m2.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
         JOIN user_group_members m2 ON m2.group_id = m.group_id WHERE m.user_id = ?",
    )
    .bind(u.id)
    .fetch_all(db)
    .await?;
    ids.extend(mates);
    if let Some(dept) = u.department_id.filter(|d| *d != 0) {
        let same: Vec<i64> = sqlx::query_scalar("SELECT id FROM users WHERE department_id = ? AND deleted_at IS NULL")
            .bind(dept)
            .fetch_all(db)
            .await?;
        ids.extend(same);
    }
    Ok(Some(ids))
}

/// `encodeURIComponent` của JavaScript.
fn encode_component(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// Biến một dòng CSDL thành mục danh bạ: che trường người đó chọn ẩn, bỏ cột nội bộ.
fn present(mut u: Map<String, Value>, me: i64, see_all: bool) -> Value {
    let id = u.get("id").and_then(Value::as_i64).unwrap_or(0);
    let avatar_path = u.remove("avatar_path");
    let updated = u.remove("avatar_updated_at");
    let avatar = match avatar_path.as_ref().and_then(Value::as_str) {
        Some(p) if !p.is_empty() => {
            let v = updated.as_ref().and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("1");
            json!(format!("/api/avatars/{id}?v={}", encode_component(v)))
        }
        _ => Value::Null,
    };
    u.insert("avatar_url".into(), avatar);
    let open = id == me || see_all;
    for (flag, field, marker) in [("hide_phone", "phone", "phone_hidden"), ("hide_email", "email", "email_hidden"), ("hide_birth_date", "birth_date", "birth_hidden")] {
        let hidden = u.remove(flag).and_then(|v| v.as_i64()).unwrap_or(0) != 0;
        if hidden && !open {
            u.insert(field.into(), Value::Null);
            u.insert(marker.into(), json!(true));
        }
    }
    let guest = u.get("account_type").and_then(Value::as_str) == Some("guest");
    if !guest {
        u.remove("guest_org");
    }
    u.insert("is_guest".into(), json!(guest));
    Value::Object(u)
}

const USERS_ACTIVE: &str = concat!(
    "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.title, u.department_id, u.position_id, ",
    "u.is_manager, u.job_group, u.support_kind, u.manager_id, u.avatar_color, u.status, d.name AS department_name, p.name AS position_name, ",
    "u.avatar_path, u.avatar_updated_at, u.hide_phone, u.hide_email, u.hide_birth_date, u.birth_date, u.account_type, u.guest_org ",
    "FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id ",
    "WHERE u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'service' AND u.status = 'active' ",
    "ORDER BY COALESCE(p.level, 9), u.sort_order, u.full_name"
);
const USERS_ALL: &str = concat!(
    "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.title, u.department_id, u.position_id, ",
    "u.is_manager, u.job_group, u.support_kind, u.manager_id, u.avatar_color, u.status, d.name AS department_name, p.name AS position_name, ",
    "u.avatar_path, u.avatar_updated_at, u.hide_phone, u.hide_email, u.hide_birth_date, u.birth_date, u.account_type, u.guest_org ",
    "FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id ",
    "WHERE u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'service' ",
    "ORDER BY COALESCE(p.level, 9), u.sort_order, u.full_name"
);

async fn users(State(st): State<AppState>, req: Request) -> Response {
    match users_inner(st, req).await {
        Ok(r) | Err(r) => r,
    }
}

async fn users_inner(st: AppState, req: Request) -> Result<Response, Response> {
    let (me, query) = caller(&st, req).await?;
    // `req.query.all === '1'` của Express: tham số lặp lại thành mảng ⇒ không bằng '1'.
    let all: Vec<&str> = query.as_deref().unwrap_or("").split('&').filter_map(|p| p.strip_prefix("all=")).collect();
    let list = rows(&st.pg, if all == ["1"] { USERS_ALL } else { USERS_ACTIVE }).await?;
    let scope = guest_scope(&st.pg, &me).await.map_err(db_err)?;
    let see_all = scope.is_none() && me.can("admin.users.view");
    let out: Vec<Value> = list
        .into_iter()
        .filter_map(|v| match v {
            Value::Object(m) => Some(m),
            _ => None,
        })
        .filter(|m| scope.as_ref().is_none_or(|s| m.get("id").and_then(Value::as_i64).is_some_and(|i| s.contains(&i))))
        .map(|m| present(m, me.id, see_all))
        .collect();
    Ok(Json(out).into_response())
}

async fn departments(State(st): State<AppState>, req: Request) -> Response {
    match departments_inner(st, req).await {
        Ok(r) | Err(r) => r,
    }
}

async fn departments_inner(st: AppState, req: Request) -> Result<Response, Response> {
    let (me, _) = caller(&st, req).await?;
    let mut list = rows(
        &st.pg,
        "SELECT d.*, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id AND u.deleted_at IS NULL AND u.status='active') AS member_count \
         FROM departments d WHERE d.deleted_at IS NULL ORDER BY d.sort_order, d.name",
    )
    .await?;
    if let Some(scope) = guest_scope(&st.pg, &me).await.map_err(db_err)? {
        // Khách không xem sơ đồ tổ chức: chỉ tên các phòng của người trong phạm vi.
        let pairs: Vec<(i64, Option<i64>)> = sqlx::query_as("SELECT id, department_id FROM users").fetch_all(&st.pg).await.map_err(db_err)?;
        let depts: HashSet<i64> = pairs.into_iter().filter(|(id, _)| scope.contains(id)).filter_map(|(_, d)| d).collect();
        list = list
            .into_iter()
            .filter(|d| d["id"].as_i64().is_some_and(|i| depts.contains(&i)))
            .map(|d| json!({ "id": d["id"], "name": d["name"], "code": d["code"], "kind": d["kind"], "parent_id": null, "sort_order": d["sort_order"] }))
            .collect();
    }
    Ok(Json(list).into_response())
}

async fn positions(State(st): State<AppState>, req: Request) -> Response {
    match positions_inner(st, req).await {
        Ok(r) | Err(r) => r,
    }
}

async fn positions_inner(st: AppState, req: Request) -> Result<Response, Response> {
    caller(&st, req).await?;
    let list = rows(&st.pg, "SELECT * FROM positions WHERE deleted_at IS NULL ORDER BY level, sort_order, name").await?;
    Ok(Json(list).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row() -> Map<String, Value> {
        let v = json!({
            "id": 7, "phone": "0900000000", "email": "a@example.test", "birth_date": "1990-01-02",
            "hide_phone": 1, "hide_email": 0, "hide_birth_date": 1,
            "avatar_path": "avatars/u7.png", "avatar_updated_at": "2026-12-28 10:00:00",
            "account_type": "staff", "guest_org": null,
        });
        v.as_object().cloned().unwrap_or_default()
    }

    #[test]
    fn che_truong_an_voi_nguoi_khac() {
        let v = present(row(), 1, false);
        assert_eq!((&v["phone"], &v["phone_hidden"]), (&Value::Null, &json!(true)));
        assert_eq!((&v["birth_date"], &v["birth_hidden"]), (&Value::Null, &json!(true)));
        assert_eq!(v["email"], "a@example.test");
        assert!(v.get("email_hidden").is_none());
        for k in ["hide_phone", "hide_email", "hide_birth_date", "avatar_path", "avatar_updated_at", "guest_org"] {
            assert!(v.get(k).is_none(), "{k}");
        }
        assert_eq!(v["avatar_url"], "/api/avatars/7?v=2026-12-28%2010%3A00%3A00");
        assert_eq!(v["is_guest"], false);
    }

    #[test]
    fn chinh_chu_va_nguoi_co_quyen_thay_du() {
        for v in [present(row(), 7, false), present(row(), 1, true)] {
            assert_eq!(v["phone"], "0900000000");
            assert_eq!(v["birth_date"], "1990-01-02");
            assert!(v.get("phone_hidden").is_none() && v.get("birth_hidden").is_none());
        }
    }
}
