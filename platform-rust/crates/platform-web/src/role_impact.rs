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
    // Lấy luôn HỌ TÊN: người quản trị cần biết ĐÍCH DANH ai mất quyền, chứ con số thì không
    // quyết được gì. Người gọi đã phải có `admin.roles.manage` nên đây là người cùng cơ quan.
    let rows: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT x.user_id, COALESCE(u.full_name, u.username) FROM ({GRANTS}) x \
         JOIN users u ON u.id = x.user_id AND u.status = 'active' AND u.deleted_at IS NULL \
         WHERE x.role_id = ?1 ORDER BY 2"
    )))
    .bind(role_id)
    .fetch_all(db)
    .await?;
    let holders: Vec<i64> = rows.iter().map(|x| x.0).collect();
    let other_sql = format!("SELECT DISTINCT rp.perm_code FROM ({GRANTS}) x JOIN role_permissions rp ON rp.role_id = x.role_id WHERE x.user_id = ?1 AND x.role_id <> ?2");
    let (mut losing, mut gaining): (Vec<Value>, Vec<Value>) = (vec![], vec![]);
    for (uid, ten) in &rows {
        let other: BTreeSet<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(other_sql.clone())).bind(uid).bind(role_id).fetch_all(db).await?.into_iter().collect();
        let everything = other.contains("*");
        // Quyền còn đến từ nguồn khác (vai trò khác, nhóm) thì người này KHÔNG thực sự mất.
        let mat: Vec<&String> = if everything { vec![] } else { removed.iter().copied().filter(|p| !other.contains(*p)).collect() };
        let them: Vec<&String> = if everything { vec![] } else { added.iter().copied().filter(|p| !other.contains(*p)).collect() };
        if !mat.is_empty() {
            losing.push(json!({ "id": uid, "full_name": ten, "perms": mat }));
        }
        if !them.is_empty() {
            gaining.push(json!({ "id": uid, "full_name": ten, "perms": them }));
        }
    }
    Ok(Some(json!({
        "added": added, "removed": removed, "holders": holders.len(),
        "losing": losing.len(), "gaining": gaining.len(),
        "losing_users": losing, "gaining_users": gaining,
    })))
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
        // Nói rõ ĐÍCH DANH ai mất quyền: chỉ A (71), vì B (72) còn `t.a` từ vai trò R2.
        let mat = v["losing_users"].as_array().unwrap();
        assert_eq!(mat.len(), 1);
        assert_eq!((mat[0]["id"].as_i64(), mat[0]["full_name"].as_str()), (Some(71), Some("A")));
        assert_eq!(mat[0]["perms"][0].as_str(), Some("t.a"));
        let them = v["gaining_users"].as_array().unwrap();
        assert_eq!(them.len(), 2);
        assert!(them.iter().all(|x| x["perms"][0].as_str() == Some("t.b")));
        assert!(impact(&db, 999, &[]).await.unwrap().is_none());
    }
}
