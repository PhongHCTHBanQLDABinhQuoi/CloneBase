//! Xem trước tác động khi đổi quyền của một vai trò: quyền nào thêm/bớt, bao nhiêu người thực sự mất hay
//! được thêm quyền (tính cả nguồn khác: vai trò khác gán trực tiếp hoặc thừa kế qua nhóm).

use std::collections::BTreeSet;

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use platform_core::PgPool;
use serde_json::{json, Value};

use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;

/// (người, vai trò) đang có hiệu lực: gán trực tiếp hoặc qua nhóm còn hạn (nhóm không cấp vai trò `admin`).
const GRANTS: &str = "SELECT ur.user_id, ur.role_id FROM user_roles ur \
  UNION SELECT m.user_id, gr.role_id FROM user_group_members m \
    JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
    JOIN user_group_roles gr ON gr.group_id = m.group_id \
    JOIN roles r ON r.id = gr.role_id AND r.code <> 'admin' \
   WHERE (g.start_date IS NULL OR g.start_date = '' OR substr(g.start_date,1,10) <= date('now','localtime')) \
     AND (g.end_date IS NULL OR g.end_date = '' OR substr(g.end_date,1,10) >= date('now','localtime'))";

async fn impact(db: &PgPool, role_id: i64, next: &[String]) -> Result<Option<Value>, sqlx::Error> {
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM roles WHERE id = ?").bind(role_id).fetch_one(db).await?;
    if exists == 0 {
        return Ok(None);
    }
    let current: BTreeSet<String> = sqlx::query_scalar("SELECT perm_code FROM role_permissions WHERE role_id = ?").bind(role_id).fetch_all(db).await?.into_iter().collect();
    let next: BTreeSet<String> = next.iter().cloned().collect();
    let added: Vec<&String> = next.difference(&current).collect();
    let removed: Vec<&String> = current.difference(&next).collect();
    let holders: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT x.user_id FROM ({GRANTS}) x JOIN users u ON u.id = x.user_id AND u.status = 'active' AND u.deleted_at IS NULL WHERE x.role_id = ?1"
    )))
    .bind(role_id)
    .fetch_all(db)
    .await?;
    let other_sql = format!("SELECT DISTINCT rp.perm_code FROM ({GRANTS}) x JOIN role_permissions rp ON rp.role_id = x.role_id WHERE x.user_id = ?1 AND x.role_id <> ?2");
    let (mut losing, mut gaining) = (0, 0);
    for uid in &holders {
        let other: BTreeSet<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(other_sql.clone())).bind(uid).bind(role_id).fetch_all(db).await?.into_iter().collect();
        let everything = other.contains("*");
        losing += i64::from(!everything && removed.iter().any(|p| !other.contains(*p)));
        gaining += i64::from(!everything && added.iter().any(|p| !other.contains(*p)));
    }
    Ok(Some(json!({ "added": added, "removed": removed, "holders": holders.len(), "losing": losing, "gaining": gaining })))
}

async fn preview(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Response {
    if !csrf_ok(&h) {
        return err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)");
    }
    if !u.can("admin.roles.manage") {
        return err(StatusCode::FORBIDDEN, "Bạn không có quyền sửa phân quyền");
    }
    let next: Vec<String> = b.get("perms").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
    match impact(&st.pg, id, &next).await {
        Ok(Some(v)) => Json(v).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Không tìm thấy vai trò"),
        Err(e) => {
            tracing::error!("role impact: {e}");
            err(StatusCode::INTERNAL_SERVER_ERROR, "Không tính được tác động")
        }
    }
}

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/admin/roles/{id}/impact", post(preview))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn chi_dem_nguoi_thuc_su_mat_quyen() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (71,'x71','A','active'), (72,'x72','B','active')",
            "INSERT INTO roles (id, code, name) VALUES (81,'r81','R1'), (82,'r82','R2')",
            "INSERT OR IGNORE INTO permissions (code, module, name) VALUES ('t.a','t','A'), ('t.b','t','B')",
            "INSERT INTO role_permissions (role_id, perm_code) VALUES (81,'t.a'), (82,'t.a')",
            "INSERT INTO user_roles (user_id, role_id) VALUES (71,81), (72,81), (72,82)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        let v = impact(&db, 81, &["t.b".into()]).await.unwrap().unwrap();
        assert_eq!((v["holders"].as_i64(), v["losing"].as_i64(), v["gaining"].as_i64()), (Some(2), Some(1), Some(2)));
        assert!(impact(&db, 999, &[]).await.unwrap().is_none());
    }
}
