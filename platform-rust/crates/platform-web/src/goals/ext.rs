//! goals/ext — port `server/modules/goals/ext.js` + phần liên kết công việc của routes.js:
//! cấu hình bảng điểm, khóa cây mục tiêu, chia sẻ riêng, lãnh đạo đánh giá, bảng điểm/xếp hạng,
//! xuất/nhập Excel, liên kết công việc ↔ KR, thực thể per-object `goal`.

use super::*;
use crate::docs::unaccent;
use async_trait::async_trait;
use axum::extract::Query;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use platform_core::entity::EntityAccess;
use rust_xlsxwriter::{Color, ExcelDateTime, Format, Workbook};
use sqlx::sqlite::SqliteRow;
use std::collections::HashMap;

type Fail = Response;

fn dbe(e: sqlx::Error) -> Fail {
    into_resp(db_err(e))
}
fn fail(m: impl Into<String>) -> Fail {
    into_resp(bad(m))
}
/// Lỗi kiểm dữ liệu — cùng dạng `badRequest(msg, errors)` của Node.
pub(super) fn invalid(field: &str, msg: &str) -> Fail {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg, "details": { field: msg } }))).into_response()
}

// ── Kiểm dữ liệu vào (theo quy tắc `validate` của Node) ──────────────────────────────────────
pub(super) fn number_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::Bool(b) => Some(*b as i64 as f64),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
    .filter(|x: &f64| x.is_finite())
}
/// Ok(None) = không gửi / null / rỗng.
fn opt_score(b: &Value, key: &str, label: &str) -> Result<Option<f64>, Fail> {
    match b.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.is_empty() => Ok(None),
        Some(v) => {
            let n = number_of(v).ok_or_else(|| invalid(key, &format!("{label} phải là số")))?;
            if n < 0.0 {
                return Err(invalid(key, &format!("{label} tối thiểu 0")));
            }
            if n > 100.0 {
                return Err(invalid(key, &format!("{label} tối đa 100")));
            }
            Ok(Some(n))
        }
    }
}
fn flag(v: &Value) -> bool {
    matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on"))
}
fn need_int(b: &Value, key: &str, label: &str) -> Result<i64, Fail> {
    let required = || invalid(key, &format!("{label} là bắt buộc"));
    match b.get(key) {
        None | Some(Value::Null) => Err(required()),
        Some(Value::String(s)) if s.is_empty() => Err(required()),
        Some(v) => number_of(v).filter(|x| x.fract() == 0.0).map(|x| x as i64).ok_or_else(|| invalid(key, &format!("{label} phải là số nguyên"))),
    }
}
fn positive(s: Option<&String>) -> Option<i64> {
    s.and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0)
}
fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}

impl GoalService {
    async fn period_json(&self, id: i64) -> Result<Value, Fail> {
        match self.period_row(id).await.map_err(dbe)? {
            Some(r) => Ok(row_json(&r)),
            None => Err(into_resp(not_found("Không tìm thấy kỳ mục tiêu"))),
        }
    }
    /// Hàng mục tiêu (kèm cột nối) mà người dùng được xem.
    async fn visible_rows(&self, u: &User, sql: &str, binds: &[Value]) -> Result<Vec<Value>, Fail> {
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for b in binds {
            q = match b {
                Value::Number(n) => q.bind(n.as_i64()),
                other => q.bind(other.as_str().map(str::to_string)),
            };
        }
        let rows: Vec<SqliteRow> = q.fetch_all(&self.db).await.map_err(dbe)?;
        let mut out = Vec::new();
        for r in &rows {
            let v = row_json(r);
            if let Some(g) = self.get(v["id"].as_i64().unwrap_or(0)).await.map_err(dbe)? {
                if self.can_view(u, &g).await {
                    out.push(v);
                }
            }
        }
        Ok(out)
    }
    async fn unreviewed_score(&self) -> Option<f64> {
        let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'goals.unreviewed_score'").fetch_optional(&self.db).await.ok().flatten().flatten();
        let Some(raw) = raw else { return Some(100.0) };
        match serde_json::from_str::<Value>(&raw) {
            Ok(v) => number_of(&v),
            Err(_) => raw.trim().parse().ok(),
        }
    }
    async fn audit_opt(&self, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: String) {
        if let Err(e) = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(uid).bind(action).bind(entity).bind(id).bind(summary).bind(now_str()).execute(&self.db).await
        {
            tracing::warn!("goals: ghi nhật ký lỗi: {e}");
        }
    }
    /// Thông báo gắn với kỳ mục tiêu (không gắn thực thể).
    async fn notify_period(&self, ids: &[i64], kind: &str, title: String, body: Option<&str>, link: String, actor: i64) {
        let uniq: HashSet<i64> = ids.iter().copied().filter(|x| *x > 0 && *x != actor).collect();
        for to in uniq {
            if let Err(e) = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0)")
                .bind(to).bind(kind).bind(&title).bind(body).bind(&link).bind(actor).bind(now_str()).execute(&self.db).await
            {
                tracing::warn!("goals: ghi thông báo lỗi: {e}");
            }
        }
    }
}

// ── Cấu hình bảng điểm ───────────────────────────────────────────────────────────────────────
pub(super) async fn config_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    ok(tidy(json!({
        "unreviewed_score": svc.unreviewed_score().await,
        "visibility": {"public":"Công khai (toàn Ban)","dept":"Nội bộ phòng","private":"Hạn chế (người liên quan, lãnh đạo)"},
        "can_manage": svc.can_manage_periods(&u).await,
        "note": "Điểm mục tiêu = tiến độ × điểm lãnh đạo đánh giá (%). Mục tiêu chưa được đánh giá tạm tính theo hệ số cấu hình (mặc định 100%; để trống thì không tính vào bảng điểm).",
    })))
}

pub(super) async fn config_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.can_manage_periods(&u).await {
        return Err(into_resp(forbidden("Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được cấu hình")));
    }
    let score = opt_score(&b, "unreviewed_score", "Hệ số tạm tính khi chưa đánh giá")?;
    let now = now_str();
    sqlx::query("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('goals.unreviewed_score', ?, ?, ?) \
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
        .bind(tidy(json!(score)).to_string()).bind(now).bind(u.id).execute(&svc.db).await.map_err(dbe)?;
    svc.audit_opt(u.id, "goal.config", "goal", None, "Cập nhật cấu hình bảng điểm mục tiêu".into()).await;
    ok(json!({ "ok": true }))
}

// ── Khóa cây mục tiêu ────────────────────────────────────────────────────────────────────────
pub(super) async fn period_lock(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.can_manage_periods(&u).await {
        return Err(into_resp(forbidden("Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được khóa cây mục tiêu")));
    }
    let p = svc.period_json(pid).await?;
    let locked = match b.get("locked") {
        None | Some(Value::Null) => return Err(invalid("locked", "Trạng thái khóa là bắt buộc")),
        Some(Value::String(s)) if s.is_empty() => return Err(invalid("locked", "Trạng thái khóa là bắt buộc")),
        Some(v) => flag(v),
    };
    let now = now_str();
    sqlx::query("UPDATE gl_periods SET tree_locked = ?, locked_by = ?, locked_at = ?, updated_at = ? WHERE id = ?")
        .bind(locked as i64).bind(locked.then_some(u.id)).bind(locked.then(|| now.clone())).bind(&now).bind(pid)
        .execute(&svc.db).await.map_err(dbe)?;
    let name = text(&p["name"]);
    if locked {
        let owners: Vec<i64> = sqlx::query_scalar("SELECT DISTINCT owner_id FROM gl_goals WHERE period_id = ? AND deleted_at IS NULL AND status = 'active'")
            .bind(pid).fetch_all(&svc.db).await.map_err(dbe)?;
        svc.notify_period(&owners, "goal.locked", format!("Cây mục tiêu kỳ {name} đã được khóa"),
            Some("Không thêm, sửa, xóa mục tiêu và kết quả then chốt; tiếp tục check-in tiến độ định kỳ."), format!("/goals?period={pid}"), u.id).await;
    }
    let (action, verb) = if locked { ("goal_period.lock", "Khóa") } else { ("goal_period.unlock", "Mở khóa") };
    svc.audit(u.id, action, "goal_period", pid, format!("{verb} cây mục tiêu kỳ {name}")).await;
    ok(json!({ "ok": true }))
}

// ── Chia sẻ riêng ────────────────────────────────────────────────────────────────────────────
pub(super) async fn viewers_put(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Chỉ người có quyền sửa mục tiêu được chia sẻ")));
    }
    let list = match b.get("user_ids") {
        Some(Value::Array(a)) => a,
        None | Some(Value::Null) => return Err(invalid("user_ids", "Người được xem là bắt buộc")),
        _ => return Err(invalid("user_ids", "Người được xem phải là danh sách")),
    };
    let mut seen = HashSet::new();
    let ids: Vec<i64> = list.iter().filter_map(|v| number_of(v).filter(|x| x.fract() == 0.0).map(|x| x as i64))
        .filter(|x| *x > 0 && seen.insert(*x)).take(200).collect();
    let mut tx = svc.db.begin().await.map_err(dbe)?;
    sqlx::query("DELETE FROM gl_goal_viewers WHERE goal_id = ?").bind(id).execute(&mut *tx).await.map_err(dbe)?;
    for uid in &ids {
        sqlx::query("INSERT OR IGNORE INTO gl_goal_viewers (goal_id, user_id, created_by, created_at) VALUES (?, ?, ?, ?)")
            .bind(id).bind(uid).bind(u.id).bind(now_str()).execute(&mut *tx).await.map_err(dbe)?;
    }
    tx.commit().await.map_err(dbe)?;
    svc.audit(u.id, "goal.share", "goal", id, format!("Chia sẻ mục tiêu \"{}\" cho {} người", g.title, ids.len())).await;
    ok(json!({ "ok": true, "count": ids.len() }))
}

// ── Dòng 593: liên kết CHÉO giữa các mục tiêu ────────────────────────────────
//
// `parent_id` là CÂY: một cha, tiến độ lan lên theo cây. Thực tế một mục tiêu thường góp phần cho
// nhiều mục tiêu khác, hoặc chặn / bị chặn bởi mục tiêu của phòng khác. Nhét hết vào cây thì hoặc
// phải chọn một cha duy nhất rồi bỏ qua phần còn lại, hoặc dựng cây giả.
//
// **Tiến độ KHÔNG lan theo liên kết chéo** — chỉ lan theo cây. Lan theo cả hai thì một kết quả được
// tính hai lần ở hai nhánh và không ai lần ra con số ở đâu nữa. Liên kết chéo là để người đọc THẤY
// mối quan hệ, không phải để máy cộng số.
pub(super) const LINK_KINDS: [(&str, &str); 4] = [
    ("align", "Góp phần cho"),
    ("relate", "Liên quan"),
    ("blocks", "Đang chặn"),
    ("blocked_by", "Bị chặn bởi"),
];
/// Chiều ngược của một loại, để mục tiêu bên kia thấy đúng mối quan hệ chứ không thấy ngược.
fn kind_nguoc(k: &str) -> &'static str {
    match k {
        "align" => "aligned_by",
        "blocks" => "blocked_by",
        "blocked_by" => "blocks",
        _ => "relate",
    }
}
fn nhan_kind(k: &str) -> &'static str {
    match k {
        "aligned_by" => "Được góp phần bởi",
        _ => LINK_KINDS.iter().find(|(c, _)| *c == k).map(|(_, l)| *l).unwrap_or("Liên quan"),
    }
}

/// Mọi liên kết chéo của một mục tiêu: chiều đi và chiều về gộp làm một danh sách.
///
/// Chỉ trả những mục tiêu mà **chính người đang hỏi** xem được; mục tiêu kia không xem được thì bỏ
/// hẳn khỏi danh sách, không trả tên. Liên kết là cách DẪN, không phải cách chia sẻ.
pub(super) async fn links_of(svc: &GoalService, u: &User, id: i64) -> Vec<Value> {
    let rows = sqlx::query(
        "SELECT l.target_id AS other_id, l.kind, l.note, l.created_at, 1 AS di FROM gl_goal_links l WHERE l.goal_id = ?1 \
         UNION ALL \
         SELECT l.goal_id AS other_id, l.kind, l.note, l.created_at, 0 AS di FROM gl_goal_links l WHERE l.target_id = ?1 \
         ORDER BY created_at",
    )
    .bind(id)
    .fetch_all(&svc.db)
    .await
    .unwrap_or_default();
    let mut out = vec![];
    for r in rows.iter().map(row_json) {
        let oid = r["other_id"].as_i64().unwrap_or(0);
        let Ok(Some(g)) = svc.get(oid).await else { continue };
        if !svc.can_view(u, &g).await {
            continue;
        }
        let di = r["di"].as_i64().unwrap_or(1) == 1;
        let kind = r["kind"].as_str().unwrap_or("relate").to_string();
        let kind = if di { kind } else { kind_nguoc(&kind).to_string() };
        out.push(json!({
            "goal_id": oid, "title": g.title, "level": g.level, "status": g.status,
            "progress": g.progress, "kind": kind, "kind_label": nhan_kind(&kind),
            "note": r["note"], "incoming": !di,
        }));
    }
    out
}

/// GET /api/goals/{id}/links
pub(super) async fn links_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let _ = svc.load_goal(&u, id).await?;
    ok(json!({ "items": links_of(&svc, &u, id).await, "kinds": LINK_KINDS.iter().map(|(c, l)| json!({ "code": c, "label": l })).collect::<Vec<_>>() }))
}

/// POST /api/goals/{id}/links — thêm một liên kết chéo.
pub(super) async fn link_add(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Chỉ người có quyền sửa mục tiêu được thêm liên kết")));
    }
    let target = b.get("target_id").and_then(|v| number_of(v)).filter(|x| x.fract() == 0.0).map(|x| x as i64).unwrap_or(0);
    if target <= 0 {
        return Err(invalid("target_id", "Thiếu mục tiêu cần liên kết"));
    }
    if target == id {
        return Err(invalid("target_id", "Không liên kết một mục tiêu với chính nó"));
    }
    let kind = b.get("kind").and_then(|v| v.as_str()).unwrap_or("align").trim().to_string();
    if !LINK_KINDS.iter().any(|(c, _)| *c == kind) {
        return Err(invalid("kind", "Loại liên kết không hợp lệ"));
    }
    // Phải XEM ĐƯỢC mục tiêu kia. Không thì liên kết thành cách dò xem mục tiêu nào có thật.
    let Ok(Some(tg)) = svc.get(target).await else {
        return Err(invalid("target_id", "Không tìm thấy mục tiêu cần liên kết"));
    };
    if !svc.can_view(&u, &tg).await {
        return Err(invalid("target_id", "Không tìm thấy mục tiêu cần liên kết"));
    }
    // Đã là cha/con trong CÂY thì thôi: quan hệ ấy đã có, thêm liên kết chéo nữa chỉ làm màn hình
    // hiện hai lần cùng một thứ.
    if g.parent_id == Some(target) || tg.parent_id == Some(id) {
        return Err(invalid("target_id", "Hai mục tiêu đã là cha–con trong cây căn chỉnh"));
    }
    let san: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_goal_links WHERE (goal_id = ?1 AND target_id = ?2) OR (goal_id = ?2 AND target_id = ?1)")
        .bind(id)
        .bind(target)
        .fetch_one(&svc.db)
        .await
        .unwrap_or(1);
    if san > 0 {
        return Err(invalid("target_id", "Hai mục tiêu này đã liên kết với nhau"));
    }
    let so: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_goal_links WHERE goal_id = ?").bind(id).fetch_one(&svc.db).await.unwrap_or(0);
    if so >= 20 {
        return Err(invalid("target_id", "Mỗi mục tiêu liên kết tối đa 20 mục tiêu khác"));
    }
    let note: String = b.get("note").and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(300).collect();
    sqlx::query("INSERT INTO gl_goal_links (goal_id, target_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id)
        .bind(target)
        .bind(&kind)
        .bind(&note)
        .bind(u.id)
        .bind(now_str())
        .execute(&svc.db)
        .await
        .map_err(dbe)?;
    svc.audit(u.id, "goal.link", "goal", id, format!("Liên kết mục tiêu \"{}\" → \"{}\" ({})", g.title, tg.title, nhan_kind(&kind))).await;
    ok(json!({ "ok": true, "items": links_of(&svc, &u, id).await }))
}

/// DELETE /api/goals/{id}/links/{target} — gỡ liên kết, từ BẤT KỲ đầu nào của nó.
pub(super) async fn link_del(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, target)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Chỉ người có quyền sửa mục tiêu được gỡ liên kết")));
    }
    let n = sqlx::query("DELETE FROM gl_goal_links WHERE (goal_id = ?1 AND target_id = ?2) OR (goal_id = ?2 AND target_id = ?1)")
        .bind(id)
        .bind(target)
        .execute(&svc.db)
        .await
        .map_err(dbe)?
        .rows_affected();
    if n == 0 {
        return Err(into_resp(not_found("Không có liên kết này")));
    }
    svc.audit(u.id, "goal.unlink", "goal", id, format!("Gỡ liên kết của mục tiêu \"{}\"", g.title)).await;
    ok(json!({ "ok": true, "items": links_of(&svc, &u, id).await }))
}

// ── Lãnh đạo đánh giá ────────────────────────────────────────────────────────────────────────
pub(super) async fn review_put(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_review(&u, &g).await {
        return Err(into_resp(forbidden("Chỉ lãnh đạo, người quản lý trực tiếp đánh giá mục tiêu (không tự đánh giá mục tiêu mình phụ trách)")));
    }
    let score = opt_score(&b, "score", "Điểm đánh giá (%)")?;
    let comment = b.get("comment").and_then(Value::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    if comment.as_ref().is_some_and(|c| c.chars().count() > 3000) {
        return Err(invalid("comment", "comment tối đa 3000 ký tự"));
    }
    let Some(score) = score else {
        sqlx::query("DELETE FROM gl_goal_reviews WHERE goal_id = ?").bind(id).execute(&svc.db).await.map_err(dbe)?;
        svc.audit(u.id, "goal.review.delete", "goal", id, format!("Bỏ đánh giá mục tiêu: {}", g.title)).await;
        return ok(json!({ "ok": true, "removed": true }));
    };
    let t = now_str();
    sqlx::query("INSERT INTO gl_goal_reviews (goal_id, reviewer_id, score, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) \
                 ON CONFLICT(goal_id) DO UPDATE SET reviewer_id = excluded.reviewer_id, score = excluded.score, comment = excluded.comment, updated_at = excluded.updated_at")
        .bind(id).bind(u.id).bind(score).bind(&comment).bind(&t).bind(&t).execute(&svc.db).await.map_err(dbe)?;
    let shown = tidy(json!(score));
    let extra = comment.as_ref().map(|c| format!(". {}", c.chars().take(200).collect::<String>())).unwrap_or_default();
    svc.notify(&[g.owner_id], "goal.review", format!("{} đánh giá mục tiêu: {}", svc.name_of(u.id).await, g.title), Some(format!("Điểm đánh giá: {shown}%{extra}")), id, u.id).await;
    svc.audit(u.id, "goal.review", "goal", id, format!("Đánh giá mục tiêu \"{}\": {shown}%", g.title)).await;
    ok(json!({ "ok": true }))
}

// ── Bảng điểm, xếp hạng ──────────────────────────────────────────────────────────────────────
/// Bình quân gia quyền (giá trị, trọng số); tổng trọng số 0 ⇒ bình quân thường.
fn wavg(items: &[(f64, f64)]) -> Option<f64> {
    (!items.is_empty()).then(|| weighted_progress(items))
}

async fn scoreboard_data(svc: &GoalService, u: &User, period_id: i64, level: &str) -> Result<Value, Fail> {
    let period = svc.period_json(period_id).await?;
    let goals = svc
        .visible_rows(u, "SELECT g.*, d.name AS department_name, u.full_name AS owner_name, rv.score AS review_score, rv.comment AS review_comment, rv.reviewer_id \
             FROM gl_goals g LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id \
             LEFT JOIN gl_goal_reviews rv ON rv.goal_id = g.id \
             WHERE g.deleted_at IS NULL AND g.period_id = ? AND g.level = ? AND g.status <> 'cancelled'", &[json!(period_id), json!(level)])
        .await?;
    let def = svc.unreviewed_score().await;
    let mut order: Vec<i64> = Vec::new();
    let mut groups: HashMap<i64, (Value, Value, Vec<Value>)> = HashMap::new();
    for g in goals {
        let Some(key) = g[if level == "dept" { "department_id" } else { "owner_id" }].as_i64().filter(|k| *k != 0) else { continue };
        let entry = groups.entry(key).or_insert_with(|| {
            order.push(key);
            (g[if level == "dept" { "department_name" } else { "owner_name" }].clone(), g["department_name"].clone(), Vec::new())
        });
        let eff = g["review_score"].as_f64().or(def);
        entry.2.push(json!({
            "id": g["id"], "title": g["title"], "weight": f(&g["weight"]), "progress": f(&g["progress"]), "review_score": g["review_score"],
            "effective_score": eff, "points": eff.map(|e| round1(f(&g["progress"]) * e / 100.0)), "status": g["status"], "provisional": g["review_score"].is_null(),
        }));
    }
    let mut rows: Vec<Value> = order
        .iter()
        .map(|key| {
            let (name, dept, goals) = &groups[key];
            let weight = |g: &Value| f(&g["weight"]).max(0.0);
            let points = wavg(&goals.iter().filter(|g| !g["points"].is_null()).map(|g| (f(&g["points"]), weight(g))).collect::<Vec<_>>());
            let progress = wavg(&goals.iter().map(|g| (f(&g["progress"]), weight(g))).collect::<Vec<_>>()).unwrap_or(0.0);
            let reviewed: Vec<f64> = goals.iter().filter(|g| g["provisional"] == false).map(|g| f(&g["review_score"])).collect();
            json!({
                "key": key, "name": name, "department_name": dept, "goal_count": goals.len(), "reviewed_count": reviewed.len(),
                "progress": progress, "review_avg": (!reviewed.is_empty()).then(|| round1(reviewed.iter().sum::<f64>() / reviewed.len() as f64)),
                "points": points, "provisional": reviewed.len() < goals.len(), "goals": goals,
            })
        })
        .collect();
    rows.sort_by(|a, b| {
        let p = |v: &Value| v["points"].as_f64().unwrap_or(-1.0);
        p(b).total_cmp(&p(a))
            .then_with(|| f(&b["progress"]).total_cmp(&f(&a["progress"])))
            .then_with(|| unaccent(text(&a["name"])).cmp(&unaccent(text(&b["name"]))))
    });
    let (mut rank, mut prev) = (0usize, None::<f64>);
    for (i, row) in rows.iter_mut().enumerate() {
        match row["points"].as_f64() {
            None => row["rank"] = Value::Null,
            Some(p) => {
                if prev != Some(p) {
                    rank = i + 1;
                    prev = Some(p);
                }
                row["rank"] = json!(rank);
            }
        }
    }
    Ok(tidy(json!({ "period": period, "type": level, "rows": rows, "unreviewed_score": def })))
}

// ── Ghi Excel ────────────────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy, PartialEq)]
enum Col {
    Auto,
    Text,
    Date,
}
struct Sheet {
    name: &'static str,
    cols: Vec<(&'static str, Col)>,
    rows: Vec<Vec<Value>>,
}

fn is_plain_number(s: &str) -> bool {
    let t = s.strip_prefix('-').unwrap_or(s);
    let (a, b) = t.split_once('.').map_or((t, None), |(a, b)| (a, Some(b)));
    let digits = |x: &str| !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit());
    digits(a) && a.len() <= 15 && b.map_or(true, digits) && !(a.len() > 1 && a.starts_with('0'))
}

fn build_xlsx(sheets: &[Sheet]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = Workbook::new();
    let head = Format::new().set_bold().set_background_color(Color::RGB(0xD6E6FB));
    let date_fmt = Format::new().set_num_format("dd/mm/yyyy");
    for s in sheets {
        let ws = wb.add_worksheet();
        ws.set_name(s.name)?;
        for (c, (label, kind)) in s.cols.iter().enumerate() {
            let c16 = c as u16;
            ws.write_string_with_format(0, c16, *label, &head)?;
            let longest = s.rows.iter().take(200).map(|r| r.get(c).map_or(0, |v| v.as_str().map_or_else(|| if v.is_null() { 0 } else { v.to_string().len() }, |x| x.chars().count()))).max().unwrap_or(0);
            ws.set_column_width(c16, (longest.max(label.chars().count()) + 2).clamp(8, 60) as f64)?;
            for (i, row) in s.rows.iter().enumerate() {
                let r = i as u32 + 1;
                match row.get(c) {
                    None | Some(Value::Null) => {}
                    Some(Value::Number(n)) => {
                        if *kind == Col::Text {
                            ws.write_string(r, c16, n.to_string())?;
                        } else {
                            ws.write_number(r, c16, n.as_f64().unwrap_or(0.0))?;
                        }
                    }
                    Some(v) => {
                        let t = v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string());
                        if t.is_empty() {
                        } else if *kind == Col::Date {
                            match ExcelDateTime::parse_from_str(&t) {
                                Ok(d) => ws.write_datetime_with_format(r, c16, &d, &date_fmt)?,
                                Err(_) => ws.write_string(r, c16, &t)?,
                            };
                        } else if *kind == Col::Auto && is_plain_number(&t) {
                            ws.write_number(r, c16, t.parse::<f64>().unwrap_or(0.0))?;
                        } else {
                            ws.write_string(r, c16, &t)?;
                        }
                    }
                }
            }
        }
        ws.set_freeze_panes(1, 0)?;
        if !s.cols.is_empty() && !s.rows.is_empty() {
            ws.autofilter(0, 0, s.rows.len() as u32, s.cols.len() as u16 - 1)?;
        }
    }
    wb.save_to_buffer()
}

/// `encodeURIComponent` của JS.
fn encode_component(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn send_xlsx(filename: &str, sheets: &[Sheet]) -> Out {
    let buf = build_xlsx(sheets).map_err(|e| {
        tracing::error!("goals: tạo Excel lỗi: {e}");
        into_resp((StatusCode::INTERNAL_SERVER_ERROR, "Không tạo được tệp Excel".into()))
    })?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", encode_component(filename))),
        ],
        buf,
    )
        .into_response())
}

pub(super) async fn scoreboard(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let pid = positive(q.get("period_id")).ok_or_else(|| fail("Cần chọn kỳ mục tiêu"))?;
    let level = if q.get("type").map(String::as_str) == Some("dept") { "dept" } else { "personal" };
    let d = scoreboard_data(&svc, &u, pid, level).await?;
    if q.get("format").map(String::as_str) != Some("xlsx") {
        return ok(d);
    }
    let dept = level == "dept";
    let kind = if dept { "theo phòng" } else { "cá nhân" };
    svc.audit(u.id, "goal.scoreboard.export", "goal_period", pid, format!("Xuất bảng điểm mục tiêu {kind} kỳ {}", text(&d["period"]["name"]))).await;
    let rows = d["rows"].as_array().cloned().unwrap_or_default();
    let owner_col = if dept { "Phòng" } else { "Người phụ trách" };
    let mut cols = vec![("Hạng", Col::Auto), (if dept { "Phòng" } else { "Họ và tên" }, Col::Auto)];
    if !dept {
        cols.push(("Phòng", Col::Auto));
    }
    cols.extend([("Số mục tiêu", Col::Auto), ("Đã được đánh giá", Col::Auto), ("Tiến độ bình quân (%)", Col::Auto),
        ("Điểm lãnh đạo đánh giá bình quân (%)", Col::Auto), ("Điểm (tiến độ × đánh giá)", Col::Auto), ("Ghi chú", Col::Auto)]);
    let summary = rows.iter().map(|x| {
        let mut r = vec![x["rank"].clone(), x["name"].clone()];
        if !dept {
            r.push(x["department_name"].clone());
        }
        r.extend([x["goal_count"].clone(), x["reviewed_count"].clone(), x["progress"].clone(), x["review_avg"].clone(), x["points"].clone(),
            json!(if x["provisional"] == true { "Có mục tiêu chưa được đánh giá (tạm tính)" } else { "" })]);
        r
    }).collect();
    let detail = rows.iter().flat_map(|x| {
        x["goals"].as_array().cloned().unwrap_or_default().into_iter().map(|g| {
            vec![x["name"].clone(), g["title"].clone(), g["weight"].clone(), g["progress"].clone(), g["review_score"].clone(), g["points"].clone()]
        })
    }).collect();
    send_xlsx(&format!("bang-diem-muc-tieu-{level}-{pid}.xlsx"), &[
        Sheet { name: if dept { "Xếp hạng phòng" } else { "Xếp hạng cá nhân" }, cols, rows: summary },
        Sheet { name: "Chi tiết mục tiêu", cols: vec![(owner_col, Col::Auto), ("Mục tiêu", Col::Auto), ("Trọng số", Col::Auto), ("Tiến độ (%)", Col::Auto),
            ("Điểm lãnh đạo đánh giá (%)", Col::Auto), ("Điểm", Col::Auto)], rows: detail },
    ])
}

const COLS_GOAL: [&str; 15] = ["Mã dòng", "Loại", "Thuộc mục tiêu / mục tiêu cha", "Cấp", "Phòng", "Tên", "Người phụ trách (tên đăng nhập)", "Trọng số",
    "Kiểu chỉ số", "Giá trị đầu", "Giá trị đích", "Đơn vị", "Hạn", "Mô tả", "Phạm vi xem"];

fn level_text(l: &str) -> &'static str {
    match l {
        "org" => "Cấp Ban",
        "dept" => "Cấp phòng",
        "personal" => "Cá nhân",
        _ => "",
    }
}

pub(super) async fn export(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let Some(pid) = positive(q.get("period_id")) else { return Err(into_resp(not_found("Không tìm thấy kỳ mục tiêu"))) };
    let p = svc.period_json(pid).await?;
    let goals = svc
        .visible_rows(&u, "SELECT g.*, d.name AS department_name, u.full_name AS owner_name, u.username AS owner_username, rv.score AS review_score \
             FROM gl_goals g LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id LEFT JOIN gl_goal_reviews rv ON rv.goal_id = g.id \
             WHERE g.deleted_at IS NULL AND g.period_id = ? ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.sort_order, g.id", &[json!(pid)])
        .await?;
    let ids: HashSet<i64> = goals.iter().filter_map(|g| g["id"].as_i64()).collect();
    let mut rows: Vec<Vec<Value>> = Vec::new();
    let mut kr_total = 0;
    for g in &goals {
        let g = tidy(g.clone());
        let id = g["id"].as_i64().unwrap_or(0);
        let parent = g["parent_id"].as_i64().map(|p| if ids.contains(&p) { format!("G{p}") } else { format!("#{p}") }).unwrap_or_default();
        let status = match text(&g["status"]) {
            "active" => "Đang thực hiện",
            "done" => "Đã hoàn thành",
            "cancelled" => "Đã hủy",
            other => other,
        };
        let vis = match text(&g["visibility"]) {
            "public" => "Công khai",
            "dept" => "Nội bộ phòng",
            "private" => "Hạn chế",
            _ => "",
        };
        rows.push(vec![json!(format!("G{id}")), json!("Mục tiêu"), json!(parent), json!(level_text(text(&g["level"]))), g["department_name"].clone(), g["title"].clone(),
            g["owner_username"].clone(), g["weight"].clone(), Value::Null, Value::Null, Value::Null, Value::Null, Value::Null, g["description"].clone(), json!(vis),
            g["owner_name"].clone(), Value::Null, g["progress"].clone(), json!(status), g["review_score"].clone()]);
        let krs = svc.rows_json("SELECT k.*, u.username AS owner_username, u.full_name AS owner_name FROM gl_key_results k LEFT JOIN users u ON u.id = k.owner_id \
             WHERE k.deleted_at IS NULL AND k.goal_id = ? ORDER BY k.sort_order, k.id", &[id]).await.map_err(dbe)?;
        for k in krs {
            let k = tidy(k);
            kr_total += 1;
            let kind = if k["auto_tasks"].as_i64().unwrap_or(0) != 0 {
                "Theo công việc"
            } else {
                match text(&k["kind"]) {
                    "number" => "Số lượng",
                    "percent" => "Phần trăm",
                    "boolean" => "Có/không",
                    _ => "",
                }
            };
            rows.push(vec![json!(format!("K{}", k["id"])), json!("KR"), json!(format!("G{id}")), Value::Null, Value::Null, k["title"].clone(), k["owner_username"].clone(),
                k["weight"].clone(), json!(kind), k["start_value"].clone(), k["target_value"].clone(), k["unit"].clone(), k["due_date"].clone(), Value::Null, Value::Null,
                k["owner_name"].clone(), k["current_value"].clone(), k["progress"].clone(), Value::Null, Value::Null]);
        }
    }
    let mut cols: Vec<(&'static str, Col)> = COLS_GOAL.iter().enumerate()
        .map(|(i, l)| (*l, if [0, 2, 6].contains(&i) { Col::Text } else if i == 12 { Col::Date } else { Col::Auto })).collect();
    cols.extend([("Họ tên người phụ trách", Col::Auto), ("Giá trị hiện tại", Col::Auto), ("Tiến độ (%)", Col::Auto), ("Trạng thái", Col::Auto), ("Điểm lãnh đạo đánh giá (%)", Col::Auto)]);
    let name = text(&p["name"]);
    svc.audit(u.id, "goal.export", "goal_period", pid, format!("Xuất mục tiêu kỳ {name} ({} mục tiêu, {kr_total} KR)", goals.len())).await;
    // Mỗi cụm ký tự không phải chữ/số → một dấu '-'.
    let mut slug = String::new();
    for c in name.chars() {
        if c.is_alphanumeric() {
            slug.push(c);
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    send_xlsx(&format!("muc-tieu-{slug}.xlsx"), &[Sheet { name: "Mục tiêu và KR", cols, rows }])
}

pub(super) async fn import_template(AuthUser(u): AuthUser) -> Out {
    let me = u.username.clone();
    let row = |v: [&str; 7], rest: &[(usize, Value)]| {
        let mut r = vec![Value::Null; 15];
        for (i, x) in v.iter().enumerate() {
            r[i] = json!(x);
        }
        for (i, x) in rest {
            r[*i] = x.clone();
        }
        r
    };
    let rows = vec![
        row(["M1", "Mục tiêu", "", "Cá nhân", "", "Hoàn thành hồ sơ chuẩn bị đầu tư dự án A", &me],
            &[(7, json!(1)), (13, json!("Ví dụ: căn chỉnh vào mục tiêu có sẵn ghi #<mã số mục tiêu> ở cột C")), (14, json!("Công khai"))]),
        row(["K1", "KR", "M1", "", "", "Số hồ sơ trình thẩm định", &me], &[(7, json!(1)), (8, json!("Số lượng")), (9, json!(0)), (10, json!(5)), (11, json!("hồ sơ"))]),
        row(["K2", "KR", "M1", "", "", "Quyết định phê duyệt được ban hành", &me], &[(7, json!(1)), (8, json!("Có/không"))]),
    ];
    let cols = COLS_GOAL.iter().enumerate().map(|(i, l)| (*l, if [0, 2, 6].contains(&i) { Col::Text } else { Col::Auto })).collect();
    let help = [
        ("Mã dòng", "Mã tự đặt, không trùng (VD M1, M2, K1). Dùng để KR chỉ ra mục tiêu chứa nó và mục tiêu con chỉ ra mục tiêu cha."),
        ("Loại", "Mục tiêu hoặc KR (kết quả then chốt)."),
        ("Thuộc mục tiêu / mục tiêu cha", "Với KR: mã dòng của mục tiêu. Với mục tiêu: mã dòng mục tiêu cha trong tệp, hoặc #<mã số> của mục tiêu đã có trên hệ thống; để trống nếu là mục tiêu gốc."),
        ("Cấp", "Cấp Ban, Cấp phòng hoặc Cá nhân (mục tiêu)."),
        ("Phòng", "Tên phòng (bắt buộc với mục tiêu cấp phòng)."),
        ("Người phụ trách", "Tên đăng nhập hoặc họ tên đầy đủ; để trống thì là người nhập."),
        ("Kiểu chỉ số", "Số lượng, Phần trăm hoặc Có/không (KR)."),
        ("Hạn", "Ngày dạng dd/mm/yyyy (KR, không bắt buộc)."),
        ("Phạm vi xem", "Công khai, Nội bộ phòng hoặc Hạn chế (mục tiêu)."),
    ];
    send_xlsx("mau-nhap-muc-tieu.xlsx", &[
        Sheet { name: "Mục tiêu", cols, rows },
        Sheet { name: "Hướng dẫn", cols: vec![("Cột", Col::Auto), ("Cách ghi", Col::Auto)], rows: help.iter().map(|(a, b)| vec![json!(a), json!(b)]).collect() },
    ])
}

// ── Nhập từ Excel ────────────────────────────────────────────────────────────────────────────
fn norm(v: &str) -> String {
    unaccent(v).split_whitespace().collect::<Vec<_>>().join(" ")
}
/// Ok(None) = ô trống; Err = không phải số.
fn num_cell(v: &str) -> Result<Option<f64>, ()> {
    if v.is_empty() {
        return Ok(None);
    }
    let t = v.replacen(',', ".", 1).replacen('%', "", 1);
    let t = t.trim();
    if t.is_empty() {
        return Ok(Some(0.0));
    }
    t.parse::<f64>().ok().filter(|x| x.is_finite()).map(Some).ok_or(())
}
/// Ngày ô Excel: số serial, `YYYY-MM-DD` hoặc `dd/mm/yyyy`.
fn date_cell(v: &str) -> Result<Option<String>, ()> {
    if v.is_empty() {
        return Ok(None);
    }
    let digits = |x: &str| !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit());
    let (int, frac) = v.split_once('.').map_or((v, None), |(a, b)| (a, Some(b)));
    if int.len() == 5 && digits(int) && frac.map_or(true, digits) {
        return Ok(Some(add_days("1899-12-30", int.parse().map_err(|_| ())?)));
    }
    let s = v.trim();
    let b = s.as_bytes();
    if b.len() >= 10 && b[..10].iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() }) {
        return Ok(Some(s[..10].to_string()));
    }
    let p: Vec<&str> = s.split('/').collect();
    if p.len() == 3 && p[..2].iter().all(|x| digits(x) && x.len() <= 2) && digits(p[2]) && p[2].len() == 4 {
        return Ok(Some(format!("{}-{:0>2}-{:0>2}", p[2], p[1], p[0])));
    }
    Err(())
}

struct NewGoal {
    line: usize,
    code: String,
    level: &'static str,
    department_id: Option<i64>,
    owner_id: i64,
    title: String,
    weight: f64,
    description: Option<String>,
    visibility: &'static str,
    parent_ref: String,
}
struct NewKr {
    line: usize,
    goal_code: String,
    title: String,
    owner_id: i64,
    weight: f64,
    kind: &'static str,
    start: f64,
    target: f64,
    unit: Option<String>,
    due: Option<String>,
}

pub(super) async fn import(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let file_id = need_int(&b, "file_id", "Tệp Excel")?;
    let period_id = need_int(&b, "period_id", "Kỳ mục tiêu")?;
    let dry_run = b.get("dry_run").is_some_and(flag);
    let period = svc.period_json(period_id).await?;
    if period["status"] != "open" && !svc.can_manage(&u) {
        return Err(fail("Kỳ mục tiêu đã đóng"));
    }
    svc.assert_unlocked(period_id).await.map_err(|(_, m)| fail(m))?;
    let file: Option<(Option<String>, Option<i64>)> = sqlx::query_as("SELECT stored_path, uploaded_by FROM files WHERE id = ? AND deleted_at IS NULL")
        .bind(file_id).fetch_optional(&svc.db).await.map_err(dbe)?;
    let Some((Some(rel), _)) = file.filter(|x| x.1 == Some(u.id)) else { return Err(into_resp(not_found("Không tìm thấy tệp đã tải lên"))) };
    let unreadable = || fail("Không đọc được tệp Excel (.xlsx)");
    if rel.is_empty() || rel.contains("..") || rel.starts_with('/') || rel.starts_with('\\') || rel.contains(':') {
        return Err(unreadable());
    }
    let dir = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    let bytes = tokio::fs::read(std::path::Path::new(&dir).join(rel)).await.map_err(|_| unreadable())?;
    let sheet = crate::docgen::read_xlsx(&bytes).map_err(|_| unreadable())?;

    let users: Vec<(i64, String, String)> = sqlx::query_as("SELECT id, username, COALESCE(full_name, '') FROM users WHERE deleted_at IS NULL AND status = 'active'")
        .fetch_all(&svc.db).await.map_err(dbe)?;
    let depts: Vec<(i64, String)> = sqlx::query_as("SELECT id, name FROM departments WHERE deleted_at IS NULL").fetch_all(&svc.db).await.map_err(dbe)?;
    let find_user = |v: &str| -> Option<i64> {
        let s = norm(v);
        if s.is_empty() {
            return Some(u.id);
        }
        if let Some(x) = users.iter().find(|x| norm(&x.1) == s) {
            return Some(x.0);
        }
        let by_name: Vec<i64> = users.iter().filter(|x| norm(&x.2) == s).map(|x| x.0).collect();
        (by_name.len() == 1).then(|| by_name[0])
    };

    let mut errors: Vec<String> = Vec::new();
    let mut goals: Vec<NewGoal> = Vec::new();
    let mut krs: Vec<NewKr> = Vec::new();
    let mut codes: HashSet<String> = HashSet::new();
    for (i, row) in sheet.iter().enumerate().skip(1) {
        let line = i + 1;
        let c = |k: usize| row.get(k).map(String::as_str).unwrap_or("");
        if c(5).trim().is_empty() {
            continue;
        }
        let code = c(0).trim().to_string();
        let kind_row = norm(c(1));
        let mut err = |m: String| errors.push(format!("Dòng {line}: {m}"));
        if code.is_empty() {
            err("thiếu mã dòng".into());
            continue;
        }
        if !codes.insert(code.clone()) {
            err(format!("mã dòng \"{code}\" bị trùng"));
            continue;
        }
        let Some(owner) = find_user(c(6)) else {
            err(format!("không xác định được người phụ trách \"{}\"", c(6)));
            continue;
        };
        let weight = match num_cell(c(7)) {
            Ok(w) if w.map_or(true, |x| (0.0..=1000.0).contains(&x)) => w.unwrap_or(1.0),
            _ => {
                err("trọng số không hợp lệ".into());
                continue;
            }
        };
        let title: String = c(5).trim().chars().take(300).collect();
        if kind_row == "muc tieu" {
            let level = match norm(c(3)).as_str() {
                "cap ban" | "ban" => "org",
                "cap phong" | "phong" => "dept",
                "ca nhan" | "" => "personal",
                _ => {
                    err(format!("cấp \"{}\" không hợp lệ", c(3)));
                    continue;
                }
            };
            let mut dept = None;
            if level == "dept" {
                let want = norm(c(4));
                let Some(d) = depts.iter().find(|x| norm(&x.1) == want) else {
                    err(format!("không tìm thấy phòng \"{}\"", c(4)));
                    continue;
                };
                dept = Some(d.0);
            }
            let visibility = match norm(c(14)).as_str() {
                "" | "cong khai" => "public",
                "noi bo phong" => "dept",
                "han che" => "private",
                _ => {
                    err(format!("phạm vi xem \"{}\" không hợp lệ", c(14)));
                    continue;
                }
            };
            if level == "personal" {
                dept = svc.dept_of(owner).await;
            }
            if !svc.can_create(&u, level, dept, owner).await {
                err(match level {
                    "org" => "Chỉ lãnh đạo Ban được tạo mục tiêu cấp Ban",
                    "dept" => "Chỉ trưởng phòng (người phụ trách phòng) hoặc lãnh đạo Ban được tạo mục tiêu của phòng",
                    _ => "Bạn chỉ được tạo mục tiêu cá nhân của mình hoặc của nhân sự do mình quản lý",
                }.into());
                continue;
            }
            let description = Some(c(13).trim().to_string()).filter(|x| !x.is_empty());
            goals.push(NewGoal { line, code, level, department_id: dept, owner_id: owner, title, weight, description, visibility, parent_ref: c(2).trim().to_string() });
        } else if kind_row == "kr" {
            let goal_code = c(2).trim().to_string();
            if goal_code.is_empty() {
                err("KR cần ghi mã dòng mục tiêu ở cột C".into());
                continue;
            }
            let kind = match norm(c(8)).as_str() {
                "" | "so luong" => "number",
                "phan tram" => "percent",
                "co/khong" | "co khong" | "co-khong" => "boolean",
                _ => {
                    err(format!("kiểu chỉ số \"{}\" không hợp lệ", c(8)));
                    continue;
                }
            };
            let (Ok(start), Ok(target)) = (num_cell(c(9)), num_cell(c(10))) else {
                err("giá trị đầu, đích phải là số".into());
                continue;
            };
            if kind == "number" && target.is_none() {
                err("KR số lượng cần giá trị đích".into());
                continue;
            }
            if kind != "boolean" && target.unwrap_or(100.0) == start.unwrap_or(0.0) {
                err("giá trị đích phải khác giá trị đầu".into());
                continue;
            }
            let Ok(due) = date_cell(c(12)) else {
                err("hạn không đúng định dạng ngày".into());
                continue;
            };
            let unit = match kind {
                "percent" => Some(Some(c(11).trim()).filter(|x| !x.is_empty()).unwrap_or("%").to_string()),
                "boolean" => None,
                _ => Some(c(11).trim().to_string()).filter(|x| !x.is_empty()),
            };
            let boolean = kind == "boolean";
            krs.push(NewKr { line, goal_code, title, owner_id: owner, weight, kind, unit, due,
                start: if boolean { 0.0 } else { start.unwrap_or(0.0) }, target: if boolean { 1.0 } else { target.unwrap_or(100.0) } });
        } else {
            err(format!("loại \"{}\" không hợp lệ (Mục tiêu hoặc KR)", c(1)));
        }
    }
    // Kiểm tra tham chiếu
    for k in &krs {
        if !goals.iter().any(|g| g.code == k.goal_code) {
            errors.push(format!("Dòng {}: không tìm thấy mục tiêu \"{}\" trong tệp", k.line, k.goal_code));
        }
    }
    let rank = |l: &str| level_rank(l).unwrap_or(2);
    for g in &goals {
        if g.parent_ref.is_empty() {
            continue;
        }
        let parent_level = if let Some(n) = g.parent_ref.strip_prefix('#') {
            // Như `check_parent` của luồng tạo thường: mục tiêu cha mà người nhập không được xem bị báo đúng như
            // "không tìm thấy" (không cho căn chỉnh vào, không dò được tồn tại); cha đã hủy cũng bị từ chối.
            let found = match svc.get(n.trim().parse().unwrap_or(0)).await.map_err(dbe)? {
                Some(p) if svc.can_view(&u, &p).await => Some(p),
                _ => None,
            };
            match found {
                Some(p) => {
                    if p.status == "cancelled" {
                        errors.push(format!("Dòng {}: mục tiêu cha {} đã bị hủy", g.line, g.parent_ref));
                        continue;
                    }
                    p.level
                }
                None => {
                    errors.push(format!("Dòng {}: không tìm thấy mục tiêu cha {}", g.line, g.parent_ref));
                    continue;
                }
            }
        } else {
            match goals.iter().find(|x| x.code == g.parent_ref) {
                Some(p) => p.level.to_string(),
                None => {
                    errors.push(format!("Dòng {}: không tìm thấy mục tiêu cha \"{}\" trong tệp", g.line, g.parent_ref));
                    continue;
                }
            }
        };
        if rank(&parent_level) > rank(g.level) {
            errors.push(format!("Dòng {}: mục tiêu {} không thể căn chỉnh vào mục tiêu {}", g.line, level_name(g.level), level_name(&parent_level)));
        }
    }
    if goals.is_empty() && errors.is_empty() {
        errors.push("Tệp không có dòng mục tiêu nào".into());
    }
    if dry_run || !errors.is_empty() {
        let mut items = Vec::new();
        for g in goals.iter().take(100) {
            items.push(json!({ "code": g.code, "level": g.level, "title": g.title, "owner": svc.name_of(g.owner_id).await,
                "krs": krs.iter().filter(|k| k.goal_code == g.code).count() }));
        }
        return ok(json!({ "ok": errors.is_empty(), "dry_run": true, "goals": goals.len(), "krs": krs.len(), "errors": errors, "items": items }));
    }
    // Ghi: mục tiêu cha trước, trong một giao dịch
    let t = now_str();
    let mut id_of: HashMap<String, i64> = HashMap::new();
    let mut order: Vec<&NewGoal> = goals.iter().collect();
    order.sort_by_key(|g| rank(g.level));
    let mut tx = svc.db.begin().await.map_err(dbe)?;
    while !order.is_empty() {
        let Some(i) = order.iter().position(|g| g.parent_ref.is_empty() || g.parent_ref.starts_with('#') || id_of.contains_key(&g.parent_ref)) else {
            return Err(fail("Quan hệ mục tiêu cha – con bị vòng lặp"));
        };
        let g = order.remove(i);
        let parent = match g.parent_ref.strip_prefix('#') {
            Some(n) => n.trim().parse::<i64>().ok(),
            None => id_of.get(&g.parent_ref).copied(),
        };
        let gid: i64 = sqlx::query_scalar(
            "INSERT INTO gl_goals (period_id, parent_id, level, department_id, owner_id, title, description, weight, progress_mode, progress, status, visibility, \
             checkin_freq, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auto', 0, 'active', ?, 'weekly', 0, ?, ?, ?) RETURNING id",
        )
        .bind(period_id).bind(parent).bind(g.level).bind(g.department_id).bind(g.owner_id).bind(&g.title).bind(&g.description).bind(g.weight).bind(g.visibility)
        .bind(u.id).bind(&t).bind(&t).fetch_one(&mut *tx).await.map_err(dbe)?;
        id_of.insert(g.code.clone(), gid);
    }
    let mut kr_ids = Vec::new();
    for (so, k) in krs.iter().enumerate() {
        let kid: i64 = sqlx::query_scalar(
            "INSERT INTO gl_key_results (goal_id, title, kind, start_value, target_value, current_value, unit, weight, owner_id, auto_tasks, progress, due_date, sort_order, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(id_of.get(&k.goal_code)).bind(&k.title).bind(k.kind).bind(k.start).bind(k.target).bind(k.start).bind(&k.unit).bind(k.weight).bind(k.owner_id)
        .bind(&k.due).bind(so as i64 + 1).bind(u.id).bind(&t).bind(&t).fetch_one(&mut *tx).await.map_err(dbe)?;
        kr_ids.push(kid);
    }
    tx.commit().await.map_err(dbe)?;
    for kid in kr_ids {
        svc.recalc_kr(kid).await.map_err(dbe)?;
    }
    for gid in id_of.values() {
        svc.recalc_goal(*gid).await.map_err(dbe)?;
        emit(&st, "goal.created", *gid, u.id);
    }
    let others: Vec<i64> = goals.iter().map(|g| g.owner_id).collect();
    let name = text(&period["name"]);
    svc.notify_period(&others, "goal.assigned", format!("{} nhập mục tiêu kỳ {name} cho bạn", svc.name_of(u.id).await), None, format!("/goals?period={period_id}&tab=mine"), u.id).await;
    svc.audit(u.id, "goal.import", "goal_period", period_id, format!("Nhập {} mục tiêu, {} KR từ Excel vào kỳ {name}", goals.len(), krs.len())).await;
    ok(json!({ "ok": true, "dry_run": false, "created_goals": goals.len(), "created_krs": krs.len() }))
}

// ── Liên kết công việc ↔ KR ──────────────────────────────────────────────────────────────────
pub(super) async fn task_link(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(kid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (k, g) = svc.load_kr(&u, kid).await?;
    if !svc.can_edit(&u, &g).await && k.owner_id != Some(u.id) {
        return Err(into_resp(forbidden("Bạn không có quyền liên kết công việc với kết quả then chốt này")));
    }
    if !svc.tasks_ready().await {
        return Err(fail("Phân hệ Công việc chưa được cài đặt"));
    }
    let tid = need_int(&b, "task_id", "Công việc")?;
    let title: Option<String> = sqlx::query_scalar("SELECT title FROM tasks WHERE id = ? AND deleted_at IS NULL").bind(tid).fetch_optional(&svc.db).await.map_err(dbe)?;
    let Some(title) = title else { return Err(into_resp(not_found("Không tìm thấy công việc"))) };
    if !st.entities.can_view(&u, "task", tid).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem công việc này")));
    }
    let n = sqlx::query("INSERT OR IGNORE INTO gl_kr_tasks (kr_id, task_id, created_by, created_at) VALUES (?, ?, ?, ?)")
        .bind(kid).bind(tid).bind(u.id).bind(now_str()).execute(&svc.db).await.map_err(dbe)?.rows_affected();
    svc.recalc_kr(kid).await.map_err(dbe)?;
    if n > 0 {
        svc.audit(u.id, "goal_kr.link_task", "goal", g.id, format!("Liên kết công việc #{tid} \"{title}\" với KR \"{}\"", k.title)).await;
        emit(&st, "goal.updated", g.id, u.id);
    }
    ok(json!({ "ok": true, "linked": n > 0 }))
}

pub(super) async fn task_unlink(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path((kid, tid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (k, g) = svc.load_kr(&u, kid).await?;
    if !svc.can_edit(&u, &g).await && k.owner_id != Some(u.id) {
        return Err(into_resp(forbidden("Bạn không có quyền gỡ liên kết công việc")));
    }
    let n = sqlx::query("DELETE FROM gl_kr_tasks WHERE kr_id = ? AND task_id = ?").bind(kid).bind(tid).execute(&svc.db).await.map_err(dbe)?.rows_affected();
    svc.recalc_kr(kid).await.map_err(dbe)?;
    if n > 0 {
        svc.audit(u.id, "goal_kr.unlink_task", "goal", g.id, format!("Gỡ liên kết công việc #{tid} khỏi KR \"{}\"", k.title)).await;
        emit(&st, "goal.updated", g.id, u.id);
    }
    ok(json!({ "ok": true }))
}

// ── Thực thể per-object `goal` (bình luận, tệp đính kèm) ─────────────────────────────────────
pub struct GoalEntity {
    svc: GoalService,
}
impl GoalEntity {
    pub fn new(svc: GoalService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for GoalEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(g)) => self.svc.can_view(user, &g).await,
            _ => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(g)) => self.svc.can_view(user, &g).await && self.svc.can_checkin(user, &g).await,
            _ => false,
        }
    }
}

/// Dòng 597 — thực thể per-object `goal_checkin`: **bình luận gắn vào TỪNG LẦN check-in**.
///
/// Mỗi lần check-in vốn đã có ô `note` của chính người check-in, nhưng đó là lời của một người, không
/// phải một cuộc trao đổi. Cần bàn về một con số đã báo ("tháng này tụt vì đâu?") thì phải bình luận
/// ở mục tiêu, nơi chẳng ai biết đang nói về lần báo nào.
///
/// Quyền **mượn nguyên của mục tiêu cha**, không tự đặt luật mới: xem được mục tiêu thì xem được bình
/// luận của các lần check-in thuộc nó; bình luận được thì cũng vậy. Một lần check-in không phải một
/// thứ có quyền riêng — nó là một dòng trong lịch sử của mục tiêu.
pub struct GoalCheckinEntity {
    svc: GoalService,
}
impl GoalCheckinEntity {
    pub fn new(svc: GoalService) -> Self {
        Self { svc }
    }
    /// Mục tiêu chứa lần check-in này (bỏ qua lần đã xoá).
    async fn goal_of(&self, id: i64) -> Option<i64> {
        sqlx::query_scalar::<_, i64>("SELECT goal_id FROM gl_checkins WHERE id = ? AND deleted_at IS NULL")
            .bind(id)
            .fetch_optional(self.svc.db())
            .await
            .ok()
            .flatten()
    }
}
#[async_trait]
impl EntityAccess for GoalCheckinEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        let Some(gid) = self.goal_of(id).await else { return false };
        match self.svc.get(gid).await {
            Ok(Some(g)) => self.svc.can_view(user, &g).await,
            _ => false,
        }
    }
    /// **Không** đính tệp vào một lần check-in. Tệp của mục tiêu vẫn đính vào chính mục tiêu; thêm
    /// một nơi nữa để treo tệp chỉ làm người ta không biết tìm ở đâu, và `goal_checkin` cố ý KHÔNG
    /// nằm trong danh sách loại được đính tệp (danh sách đó còn phải khớp với bản Node).
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}
