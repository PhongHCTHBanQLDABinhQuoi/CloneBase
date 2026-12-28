//! Gói 6: chấm điểm công việc (thang 0–10) tách khỏi bước duyệt Đạt/Không đạt. Bảng và tuyến riêng của Rust.

use super::core::{body, Body};
use super::cx::{bad, forbidden, int, oi, st, Cx, R};
use super::input::{f, validate, F, K};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::Router;
use serde_json::{json, Value};

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/tasks/{id}/score", get(read).put(write))
}

/// Cùng luật với duyệt kết quả: người giao việc chấm, người chủ trì không tự chấm việc người khác giao.
fn score_allowed(status: &str, can_manage: bool, assignee: Option<i64>, assigner: Option<i64>, me: i64, is_admin: bool) -> bool {
    matches!(status, "review" | "done") && can_manage && !(assignee == Some(me) && assigner != assignee && !is_admin)
}

async fn may_score(cx: &mut Cx, t: &Value) -> R<bool> {
    let manage = cx.can_manage(t).await?;
    Ok(score_allowed(st(t, "status"), manage, oi(t, "assignee_id"), oi(t, "assigner_id"), cx.user.id, cx.user.is_admin))
}

async fn current(cx: &mut Cx, id: i64) -> R<Value> {
    cx.one("SELECT s.score, s.note, s.scored_at, u.full_name AS scored_by_name FROM tk_scores s LEFT JOIN users u ON u.id = s.scored_by WHERE s.task_id = ?", json!([id])).await
}

async fn read(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let t = cx.load_task(id).await?;
    let score = current(&mut cx, id).await?;
    let can = may_score(&mut cx, &t).await?;
    cx.done(json!({ "score": score, "can_score": can })).await
}

async fn write(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("score", K::Int, "Điểm").req(), f("note", K::Str, "Nhận xét").max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !matches!(st(&t, "status"), "review" | "done") {
        return Err(bad("Chỉ chấm điểm công việc đã báo cáo kết quả"));
    }
    if !may_score(&mut cx, &t).await? {
        return Err(forbidden("Chỉ người giao việc được chấm điểm, người chủ trì không tự chấm"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let score = int(&data, "score");
    if !(0..=10).contains(&score) {
        return Err(bad("Điểm từ 0 đến 10"));
    }
    let (me, now) = (cx.user.id, cx.now.clone());
    cx.run(
        "INSERT INTO tk_scores (task_id, score, note, scored_by, scored_at) VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT(task_id) DO UPDATE SET score = excluded.score, note = excluded.note, scored_by = excluded.scored_by, scored_at = excluded.scored_at",
        json!([id, score, data["note"], me, now]),
    )
    .await?;
    cx.hist(id, "score", &format!("chấm điểm {score}/10")).await?;
    cx.audit("task.score", "task", Some(id), &format!("Chấm điểm: {}", st(&t, "title")), Some(json!({ "score": score }))).await?;
    cx.done(json!({ "ok": true })).await
}

#[cfg(test)]
mod tests {
    use super::score_allowed;

    #[test]
    fn only_manager_scores_reported_work_and_never_own_assignment_from_others() {
        let (me, boss) = (7, 2);
        assert!(score_allowed("review", true, Some(9), Some(me), me, false));
        assert!(score_allowed("done", true, Some(me), Some(me), me, false));
        assert!(!score_allowed("doing", true, Some(9), Some(me), me, false));
        assert!(!score_allowed("done", false, Some(9), Some(boss), me, false));
        assert!(!score_allowed("done", true, Some(me), Some(boss), me, false));
    }
}