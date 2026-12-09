//! requests — module ĐỀ XUẤT – PHÊ DUYỆT, port từ Node `server/modules/requests` (dialect SQLite, bảng `req_*` dùng chung).
//!
//! ĐỢT 1 (phần ĐỌC + đánh dấu sao, có test): phạm vi nhìn thấy (visible_where / can_view, kể cả ủy quyền `dl_delegations`),
//! `GET /api/requests` (danh sách + bộ lọc + phạm vi todo/mine/follow/done/dept/all/overdue/starred/draft), `GET /api/requests/counts`,
//! `POST /api/requests/{id}/star`. Mọi tuyến còn lại (tạo/sửa/gửi/duyệt/từ chối/trả lại/chuyển tiếp, loại đề xuất, báo cáo,
//! nhãn, liên kết, in, ký…) và `format=csv|xlsx` được chuyển Node — động cơ luồng duyệt (SLA, điều kiện bước, bộ đếm, khóa tệp)
//! sẽ port ở đợt sau. Phân quyền 2 lớp: quyền per-request (`requests.view_all`) + per-object (`can_view`); admin không vượt
//! quyền xem NHÁP của người khác ngoài quy tắc Node (admin được xem nháp).
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, forbidden, guard_csrf, into_resp, not_found, now_str, ok, Out};
use axum::extract::{Path, Query, Request, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

pub const PERM_TYPES: &str = "requests.types.manage";
pub const PERM_VIEW_ALL: &str = "requests.view_all";
pub const PERM_INVALIDATE: &str = "requests.invalidate";
const STATUSES: [&str; 7] = ["draft", "pending", "approved", "rejected", "returned", "cancelled", "invalidated"];
type Resp = axum::response::Response;

#[derive(Clone, sqlx::FromRow)]
pub struct Req {
    pub id: i64,
    pub requester_id: i64,
    pub created_by: Option<i64>,
    pub department_id: Option<i64>,
    pub status: String,
    pub current_step_id: Option<i64>,
    pub code: Option<String>,
    pub title: String,
}

#[derive(Clone)]
pub struct RequestService {
    db: PgPool,
}

impl RequestService {
    pub fn new(db: PgPool) -> Self {
        Self { db }
    }
    pub async fn get(&self, id: i64) -> Result<Option<Req>, sqlx::Error> {
        sqlx::query_as("SELECT id, requester_id, created_by, department_id, status, current_step_id, code, title FROM req_requests WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.db).await
    }
    /// Những người đang ỦY QUYỀN cho `uid` xử lý đề xuất (bảng `dl_delegations`; chưa có bảng ⇒ rỗng).
    pub async fn principals_of(&self, uid: i64) -> Vec<i64> {
        let now = now_str();
        sqlx::query_scalar::<_, i64>(
            "SELECT DISTINCT d.principal_id FROM dl_delegations d WHERE d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL \
             AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE '%\"requests\"%'",
        )
        .bind(uid).bind(&now).bind(&now).fetch_all(&self.db).await
        .map(|v| v.into_iter().filter(|x| *x != uid).collect())
        .unwrap_or_default()
    }
    async fn exists(&self, sql: &'static str, a: i64, b: i64) -> bool {
        sqlx::query_scalar::<_, i64>(sql).bind(a).bind(b).fetch_one(&self.db).await.map_or(false, |n| n > 0)
    }
    /// Tầng 2 (per-object): xem một đề xuất.
    pub async fn can_view(&self, u: &User, r: &Req) -> bool {
        if r.requester_id == u.id || r.created_by == Some(u.id) {
            return true;
        }
        if r.status == "draft" {
            return u.is_admin;
        }
        if u.can(PERM_VIEW_ALL) {
            return true;
        }
        if self.exists("SELECT COUNT(*) FROM req_followers WHERE request_id = ? AND user_id = ?", r.id, u.id).await
            || self.exists("SELECT COUNT(*) FROM req_approvers WHERE request_id = ? AND user_id = ?", r.id, u.id).await
            || r.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d))
            || self.exists("SELECT COUNT(*) FROM req_approvers WHERE request_id = ? AND acted_by = ?", r.id, u.id).await
        {
            return true;
        }
        // Ủy quyền: đề xuất đang chờ người đã ủy quyền cho tôi (không phải đề xuất của chính tôi)
        if r.status == "pending" && r.requester_id != u.id {
            if let Some(step) = r.current_step_id {
                let ps = self.principals_of(u.id).await;
                if !ps.is_empty() {
                    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM req_approvers a JOIN req_steps s ON s.id = a.step_id WHERE a.step_id = ");
                    qb.push_bind(step).push(" AND a.status = 'pending' AND s.status = 'pending' AND a.user_id IN (");
                    let mut sep = qb.separated(",");
                    for p in &ps {
                        sep.push_bind(*p);
                    }
                    qb.push(")");
                    let n: i64 = qb.build_query_scalar().fetch_one(&self.db).await.unwrap_or(0);
                    return n > 0;
                }
            }
        }
        // người duyệt hiện tại của chính tôi
        if r.status == "pending" {
            if let Some(step) = r.current_step_id {
                return self.exists("SELECT COUNT(*) FROM req_approvers a JOIN req_steps s ON s.id = a.step_id WHERE a.step_id = ? AND a.user_id = ? AND a.status = 'pending' AND s.status = 'pending'", step, u.id).await;
            }
        }
        false
    }
}

fn push_ids(qb: &mut QueryBuilder<Sqlite>, ids: &[i64]) {
    let mut s = qb.separated(",");
    for d in ids {
        s.push_bind(*d);
    }
}

const OVERDUE: &str = "r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps so WHERE so.id = r.current_step_id AND so.status = 'pending' AND so.due_at IS NOT NULL AND so.due_at < ";

impl RequestService {
    /// Tầng 1: điều kiện hiển thị cho danh sách (bí danh `r`).
    fn push_visible(&self, qb: &mut QueryBuilder<Sqlite>, u: &User, ps: &[i64]) {
        if u.can(PERM_VIEW_ALL) {
            qb.push("(r.status <> 'draft' OR r.requester_id = ").push_bind(u.id).push(")");
            return;
        }
        qb.push("(r.requester_id = ").push_bind(u.id).push(" OR (r.status <> 'draft' AND (EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = ")
            .push_bind(u.id).push(") OR EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id AND (a.user_id = ").push_bind(u.id).push(" OR a.acted_by = ").push_bind(u.id).push("))");
        if !u.managed_dept_ids.is_empty() {
            qb.push(" OR r.department_id IN (");
            push_ids(qb, &u.managed_dept_ids);
            qb.push(")");
        }
        if !ps.is_empty() {
            qb.push(" OR (r.status = 'pending' AND r.requester_id <> ").push_bind(u.id)
                .push(" AND EXISTS (SELECT 1 FROM req_approvers ad WHERE ad.step_id = r.current_step_id AND ad.status = 'pending' AND ad.user_id IN (");
            push_ids(qb, ps);
            qb.push(")))");
        }
        qb.push(")))");
    }

    fn push_filters(&self, qb: &mut QueryBuilder<Sqlite>, u: &User, ps: &[i64], f: &HashMap<String, String>) -> Result<(), String> {
        qb.push("r.deleted_at IS NULL AND ");
        self.push_visible(qb, u, ps);
        let uid = u.id;
        let scope = f.get("scope").map(String::as_str);
        match scope {
            Some("todo") => {
                qb.push(" AND r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a JOIN req_steps s ON s.id = a.step_id WHERE a.step_id = r.current_step_id AND a.status = 'pending' AND s.status = 'pending' AND (a.user_id = ")
                    .push_bind(uid);
                if !ps.is_empty() {
                    qb.push(" OR (r.requester_id <> ").push_bind(uid).push(" AND a.user_id IN (");
                    push_ids(qb, ps);
                    qb.push("))");
                }
                qb.push("))");
            }
            Some("mine") => {
                qb.push(" AND r.requester_id = ").push_bind(uid);
            }
            Some("follow") => {
                qb.push(" AND EXISTS (SELECT 1 FROM req_followers f2 WHERE f2.request_id = r.id AND f2.user_id = ").push_bind(uid).push(")");
            }
            Some("done") => {
                qb.push(" AND EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id AND (a.user_id = ").push_bind(uid).push(" OR a.acted_by = ").push_bind(uid)
                    .push(") AND a.status IN ('approved','rejected','returned','forwarded','transferred'))");
            }
            Some("dept") => {
                if u.managed_dept_ids.is_empty() {
                    qb.push(" AND 0");
                } else {
                    qb.push(" AND r.status <> 'draft' AND r.department_id IN (");
                    push_ids(qb, &u.managed_dept_ids);
                    qb.push(")");
                }
            }
            Some("all") => {
                if !u.can(PERM_VIEW_ALL) {
                    return Err("Bạn không có quyền xem toàn bộ đề xuất".into());
                }
                qb.push(" AND r.status <> 'draft'");
            }
            Some("overdue") => {
                qb.push(" AND ").push(OVERDUE).push_bind(now_str()).push(")");
            }
            Some("starred") => {
                qb.push(" AND EXISTS (SELECT 1 FROM req_stars st WHERE st.request_id = r.id AND st.user_id = ").push_bind(uid).push(")");
            }
            Some("draft") => {
                qb.push(" AND r.requester_id = ").push_bind(uid).push(" AND r.status = 'draft'");
            }
            _ => {}
        }
        if f.get("overdue").map(String::as_str) == Some("1") && scope != Some("overdue") {
            qb.push(" AND ").push(OVERDUE).push_bind(now_str()).push(")");
        }
        let num = |k: &str| f.get(k).and_then(|v| v.parse::<i64>().ok()).filter(|x| *x != 0);
        if let Some(v) = num("type_id") {
            qb.push(" AND r.type_id = ").push_bind(v);
        }
        if let Some(c) = f.get("category").filter(|s| !s.is_empty()) {
            qb.push(" AND r.type_id IN (SELECT id FROM req_types WHERE group_name = ").push_bind(c.clone()).push(")");
        }
        match f.get("status").map(String::as_str) {
            Some("open") => {
                qb.push(" AND r.status IN ('draft','pending','returned')");
            }
            Some(s) if STATUSES.contains(&s) => {
                qb.push(" AND r.status = ").push_bind(s.to_string());
            }
            _ => {}
        }
        if let Some(v) = num("department_id") {
            qb.push(" AND r.department_id = ").push_bind(v);
        }
        if let Some(v) = num("requester_id") {
            qb.push(" AND r.requester_id = ").push_bind(v);
        }
        if let Some(d) = f.get("from").filter(|s| !s.is_empty()) {
            qb.push(" AND COALESCE(r.submitted_at, r.created_at) >= ").push_bind(format!("{} 00:00:00", d.chars().take(10).collect::<String>()));
        }
        if let Some(d) = f.get("to").filter(|s| !s.is_empty()) {
            qb.push(" AND COALESCE(r.submitted_at, r.created_at) <= ").push_bind(format!("{} 23:59:59", d.chars().take(10).collect::<String>()));
        }
        if f.get("urgent").map(String::as_str) == Some("1") {
            qb.push(" AND r.urgent = 1");
        }
        if let Some(v) = num("label_id") {
            qb.push(" AND EXISTS (SELECT 1 FROM req_request_labels rl WHERE rl.request_id = r.id AND rl.label_id = ").push_bind(v).push(")");
        }
        if let Some(t) = f.get("q").filter(|s| !s.is_empty()) {
            let like = format!("%{t}%");
            qb.push(" AND (r.title LIKE ").push_bind(like.clone()).push(" OR r.code LIKE ").push_bind(like.clone()).push(" OR r.counter_label LIKE ").push_bind(like.clone())
                .push(" OR r.data LIKE ").push_bind(like).push(")");
        }
        Ok(())
    }
}

const LIST_SELECT: &str = "SELECT r.id, r.code, r.counter_no, r.counter_label, r.title, r.type_id, r.type_name, r.requester_id, r.department_id, r.status, r.urgent, r.round, \
 r.submitted_at, r.decided_at, r.created_at, r.updated_at, r.current_step_id, r.decided_note, u.full_name AS requester_name, d.name AS department_name, \
 s.name AS step_name, s.step_no AS step_no, s.activated_at AS step_activated_at, s.due_at AS step_due_at, s.overdue_at AS step_overdue_at, s.sla_hours AS step_sla_hours, s.mode AS step_mode, \
 (SELECT COUNT(*) FROM req_steps x WHERE x.request_id = r.id AND x.round = r.round AND x.status <> 'skipped') AS step_total, \
 (SELECT group_concat(a.user_id) FROM req_approvers a WHERE a.step_id = r.current_step_id AND a.status = 'pending') AS current_approver_ids, \
 (SELECT COUNT(*) FROM comments c WHERE c.entity = 'request' AND c.entity_id = r.id AND c.deleted_at IS NULL) AS comment_count, \
 (SELECT group_concat(rl.label_id) FROM req_request_labels rl WHERE rl.request_id = r.id) AS label_ids \
 FROM req_requests r LEFT JOIN users u ON u.id = r.requester_id LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN req_steps s ON s.id = r.current_step_id WHERE ";

fn csv_ids(v: &Value) -> Vec<i64> {
    v.as_str().map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).unwrap_or_default()
}

fn q<T>(r: Result<T, sqlx::Error>) -> Result<T, Resp> {
    r.map_err(|e| into_resp(crate::meetings::db_err(e)))
}

async fn list_rows(svc: &RequestService, u: &User, f: &HashMap<String, String>, limit: i64) -> Result<Vec<Value>, Resp> {
    let ps = svc.principals_of(u.id).await;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(LIST_SELECT);
    svc.push_filters(&mut qb, u, &ps, f).map_err(|m| into_resp(forbidden(&m)))?;
    qb.push(" ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, r.urgent DESC, COALESCE(r.submitted_at, r.created_at) DESC, r.id DESC LIMIT ")
        .push_bind(limit);
    let rows = q(qb.build().fetch_all(&svc.db).await)?;
    let stars: Vec<i64> = q(sqlx::query_scalar("SELECT request_id FROM req_stars WHERE user_id = ?").bind(u.id).fetch_all(&svc.db).await)?;
    let now = now_str();
    Ok(rows
        .iter()
        .map(|r| {
            let mut x = row_json(r);
            let cur = csv_ids(&x["current_approver_ids"]);
            let status = x["status"].as_str().unwrap_or("").to_string();
            let rid = x["requester_id"].as_i64().unwrap_or(0);
            let id = x["id"].as_i64().unwrap_or(0);
            let overdue = status == "pending" && x["step_due_at"].as_str().map_or(false, |d| d < now.as_str());
            let on_behalf: Vec<i64> = if status == "pending" && rid != u.id && !cur.contains(&u.id) { cur.iter().copied().filter(|c| ps.contains(c)).collect() } else { vec![] };
            x["can_act"] = json!(status == "pending" && (cur.contains(&u.id) || !on_behalf.is_empty()));
            x["label_ids"] = json!(csv_ids(&x["label_ids"]));
            x["overdue"] = json!(overdue);
            x["starred"] = json!(stars.contains(&id));
            x["on_behalf_ids"] = json!(on_behalf);
            x["current_approver_ids"] = json!(cur);
            x
        })
        .collect())
}

async fn list(State(st): State<crate::AppState>, Extension(svc): Extension<RequestService>, AuthUser(u): AuthUser, Query(f): Query<HashMap<String, String>>, req: Request) -> Resp {
    // Xuất tệp chưa port ⇒ Node.
    if f.contains_key("format") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    let limit = f.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|x| *x > 0).unwrap_or(1000).min(5000);
    match list_rows(&svc, &u, &f, limit).await {
        Ok(rows) => match ok(json!(rows)) {
            Ok(r) | Err(r) => r,
        },
        Err(r) => r,
    }
}

async fn count_of(svc: &RequestService, u: &User, ps: &[i64], pairs: &[(&str, &str)]) -> Result<i64, Resp> {
    let f: HashMap<String, String> = pairs.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM req_requests r WHERE ");
    svc.push_filters(&mut qb, u, ps, &f).map_err(|m| into_resp(forbidden(&m)))?;
    q(qb.build_query_scalar().fetch_one(&svc.db).await)
}

async fn counts(Extension(svc): Extension<RequestService>, AuthUser(u): AuthUser) -> Out {
    let ps = svc.principals_of(u.id).await;
    let dept = if u.managed_dept_ids.is_empty() { 0 } else { count_of(&svc, &u, &ps, &[("scope", "dept"), ("status", "pending")]).await? };
    ok(json!({
        "todo": count_of(&svc, &u, &ps, &[("scope", "todo")]).await?,
        "mine": count_of(&svc, &u, &ps, &[("scope", "mine"), ("status", "open")]).await?,
        "follow": count_of(&svc, &u, &ps, &[("scope", "follow"), ("status", "pending")]).await?,
        "dept": dept,
        "overdue": count_of(&svc, &u, &ps, &[("scope", "overdue")]).await?,
        "starred": count_of(&svc, &u, &ps, &[("scope", "starred")]).await?,
        "draft": count_of(&svc, &u, &ps, &[("scope", "draft")]).await?,
    }))
}

async fn star(Extension(svc): Extension<RequestService>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let r = q(svc.get(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy đề xuất")))?;
    if !svc.can_view(&u, &r).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem đề xuất này")));
    }
    let b = body.map(|j| j.0).unwrap_or(Value::Null);
    let cur: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM req_stars WHERE request_id = ? AND user_id = ?").bind(r.id).bind(u.id).fetch_one(&svc.db).await)?;
    let want = match b.get("starred") {
        None | Some(Value::Null) => cur == 0,
        Some(v) => v.as_bool().unwrap_or_else(|| v.as_i64().map_or(false, |x| x != 0)),
    };
    if want {
        q(sqlx::query("INSERT OR IGNORE INTO req_stars (request_id, user_id, created_at) VALUES (?, ?, ?)").bind(r.id).bind(u.id).bind(now_str()).execute(&svc.db).await)?;
    } else {
        q(sqlx::query("DELETE FROM req_stars WHERE request_id = ? AND user_id = ?").bind(r.id).bind(u.id).execute(&svc.db).await)?;
    }
    ok(json!({ "ok": true, "starred": want }))
}

/// Gieo 3 quyền + vai trò mặc định (theo `roleDefaults` Node). Idempotent.
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    for (c, n) in [
        (PERM_TYPES, "Quản lý loại đề xuất (biểu mẫu, luồng duyệt), thay thế người duyệt hàng loạt"),
        (PERM_VIEW_ALL, "Xem toàn bộ đề xuất của cơ quan"),
        (PERM_INVALIDATE, "Vô hiệu hóa đề xuất đã duyệt"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'requests', ?)").bind(c).bind(n).execute(db).await?;
    }
    for (role, perms) in [("director", vec![PERM_TYPES, PERM_VIEW_ALL, PERM_INVALIDATE]), ("hr", vec![PERM_TYPES])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT r.id, ? FROM roles r WHERE r.code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

/// Chỉ khai các tuyến đã port; `/api/requests` còn lại (POST…) rơi về Node qua `.fallback`.
pub fn routes_with(svc: RequestService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/requests", get(list).post(crate::proxy::proxy_handler))
        .route("/api/requests/counts", get(counts))
        .route("/api/requests/{id}/star", post(star))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn mem() -> PgPool {
        let p = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for ddl in [
            "CREATE TABLE req_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, type_id INTEGER, title TEXT, requester_id INTEGER, created_by INTEGER, department_id INTEGER, status TEXT, current_step_id INTEGER, urgent INTEGER DEFAULT 0, round INTEGER DEFAULT 1, submitted_at TEXT, created_at TEXT, data TEXT DEFAULT '{}', counter_label TEXT, counter_no INTEGER, type_name TEXT, decided_at TEXT, updated_at TEXT, decided_note TEXT, deleted_at TEXT)",
            "CREATE TABLE req_followers (request_id INTEGER, user_id INTEGER)",
            "CREATE TABLE req_approvers (id INTEGER PRIMARY KEY AUTOINCREMENT, step_id INTEGER, request_id INTEGER, user_id INTEGER, status TEXT, acted_by INTEGER)",
            "CREATE TABLE req_steps (id INTEGER PRIMARY KEY, request_id INTEGER, round INTEGER, status TEXT, name TEXT, step_no INTEGER, activated_at TEXT, due_at TEXT, overdue_at TEXT, sla_hours REAL, mode TEXT)",
            "CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT)",
            "CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT)",
            "CREATE TABLE comments (entity TEXT, entity_id INTEGER, deleted_at TEXT)",
            "CREATE TABLE req_request_labels (request_id INTEGER, label_id INTEGER)",
            "CREATE TABLE req_stars (request_id INTEGER, user_id INTEGER, created_at TEXT)",
            "CREATE TABLE dl_delegations (principal_id INTEGER, delegate_id INTEGER, status TEXT, deleted_at TEXT, start_at TEXT, end_at TEXT, scopes TEXT)",
            "INSERT INTO req_requests (id, requester_id, department_id, status, current_step_id, title) VALUES (1, 1, 10, 'draft', NULL, 'nháp'), (2, 1, 10, 'pending', 5, 'chờ'), (3, 2, 20, 'approved', NULL, 'xong')",
            "INSERT INTO req_steps (id, request_id, round, status, name, step_no) VALUES (5, 2, 1, 'pending', 'Duyệt', 1)",
            "INSERT INTO req_approvers (step_id, request_id, user_id, status) VALUES (5, 2, 7, 'pending')",
            "INSERT INTO req_followers VALUES (3, 9)",
            "INSERT INTO dl_delegations VALUES (7, 8, 'active', NULL, '2000-01-01 00:00:00', '2999-01-01 00:00:00', '[\"requests\"]')",
        ] {
            sqlx::query(ddl).execute(&p).await.unwrap();
        }
        p
    }
    fn user(id: i64, perms: &[&str], admin: bool, managed: Vec<i64>) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: managed, direct_report_ids: vec![] }
    }

    #[tokio::test]
    async fn view_rules() {
        let svc = RequestService::new(mem().await);
        let (draft, pend, done) = (svc.get(1).await.unwrap().unwrap(), svc.get(2).await.unwrap().unwrap(), svc.get(3).await.unwrap().unwrap());
        // người lập luôn xem; nháp chỉ người lập + admin
        assert!(svc.can_view(&user(1, &[], false, vec![]), &draft).await);
        assert!(!svc.can_view(&user(5, &[PERM_VIEW_ALL], false, vec![]), &draft).await, "view_all không xem nháp của người khác");
        assert!(svc.can_view(&user(5, &[], true, vec![]), &draft).await);
        // người duyệt, người theo dõi, trưởng phòng, người được ủy quyền, view_all
        assert!(svc.can_view(&user(7, &[], false, vec![]), &pend).await);
        assert!(svc.can_view(&user(9, &[], false, vec![]), &done).await);
        assert!(svc.can_view(&user(5, &[], false, vec![10]), &pend).await);
        assert!(!svc.can_view(&user(5, &[], false, vec![30]), &pend).await);
        assert!(svc.can_view(&user(8, &[], false, vec![]), &pend).await, "người nhận ủy quyền của người duyệt");
        assert!(svc.can_view(&user(5, &[PERM_VIEW_ALL], false, vec![]), &done).await);
        assert!(!svc.can_view(&user(6, &[], false, vec![]), &done).await);
    }

    #[tokio::test]
    async fn list_scopes() {
        let svc = RequestService::new(mem().await);
        let f = |k: &str, v: &str| -> HashMap<String, String> { [(k.to_string(), v.to_string())].into() };
        let u8_ = user(8, &[], false, vec![]);
        let rows = list_rows(&svc, &u8_, &f("scope", "todo"), 100).await.ok().unwrap();
        assert_eq!(rows.len(), 1, "việc cần duyệt hộ (ủy quyền)");
        assert_eq!(rows[0]["id"], 2);
        assert_eq!(rows[0]["can_act"], true);
        assert_eq!(rows[0]["on_behalf_ids"], json!([7]));
        let admin = user(1, &[PERM_VIEW_ALL], false, vec![]);
        assert_eq!(list_rows(&svc, &admin, &f("scope", "all"), 100).await.ok().unwrap().len(), 2, "all bỏ nháp");
        assert_eq!(list_rows(&svc, &admin, &f("scope", "draft"), 100).await.ok().unwrap().len(), 1);
        assert!(list_rows(&svc, &user(6, &[], false, vec![]), &f("scope", "all"), 100).await.is_err(), "thiếu requests.view_all");
        assert_eq!(list_rows(&svc, &user(6, &[], false, vec![]), &HashMap::new(), 100).await.ok().unwrap().len(), 0);
    }
}
