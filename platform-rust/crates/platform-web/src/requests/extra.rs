//! Gói 2: nhắc duyệt thủ công, xin ý kiến, chèn bước trước/sau, chữ ký bắt buộc, nhắc sắp hạn và leo thang.

use super::flow::{self, WRITE_LOCK};
use super::util::*;
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::Json;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

type Out = R<axum::response::Response>;
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}

// ── nhắc duyệt thủ công ──────────────────────────────────────────────────────
/// Mỗi người nhắc tối đa một lần trong khoảng này trên một đề xuất…
const REMIND_GAP_HOURS: i64 = 4;
/// …và cả đề xuất (mọi người cộng lại) nhận tối đa chừng này lượt trong một ngày.
const REMIND_PER_DAY: i64 = 3;

/// Người lập hoặc người theo dõi được nhắc; người duyệt và người chỉ có quyền xem thì không.
async fn may_remind(db: &SqlitePool, u: &User, r: &Value) -> bool {
    vs(r, "status") == "pending" && (vi(r, "requester_id") == u.id || r["created_by"].as_i64() == Some(u.id) || flow::is_follower(db, vi(r, "id"), u.id).await)
}

fn hours_before(now: &str, hours: i64) -> String {
    let m = minutes_of(now).unwrap_or(0) - hours * 60;
    let (y, mo, d) = civil_from_days(m.div_euclid(1440));
    let t = m.rem_euclid(1440);
    format!("{y:04}-{mo:02}-{d:02} {:02}:{:02}:{}", t / 60, t % 60, now.get(17..19).unwrap_or("00"))
}

/// Ghi một lượt nhắc nếu còn trong giới hạn. Một câu lệnh duy nhất để hai yêu cầu song song không cùng lọt.
async fn take_remind_slot(db: &SqlitePool, rid: i64, uid: i64, step: i64, now: &str) -> R<bool> {
    let n = exec(
        db,
        "INSERT INTO req_reminders (request_id, step_id, user_id, created_at) SELECT ?, ?, ?, ? \
         WHERE NOT EXISTS (SELECT 1 FROM req_reminders WHERE request_id = ? AND user_id = ? AND created_at > ?) \
         AND (SELECT COUNT(*) FROM req_reminders WHERE request_id = ? AND created_at >= ?) < ?",
        &[
            P::I(rid), P::I(step), P::I(uid), ps(now), P::I(rid), P::I(uid), ps(hours_before(now, REMIND_GAP_HOURS)),
            P::I(rid), ps(format!("{} 00:00:00", now.get(..10).unwrap_or(""))), P::I(REMIND_PER_DAY),
        ],
    )
    .await?;
    Ok(n > 0)
}

pub(super) async fn remind(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let x = super::http_req::load(&st, &u, id).await?;
    if !may_remind(db, &u, &x).await {
        return Err(forbid("Chỉ người đề xuất hoặc người theo dõi được nhắc duyệt đề xuất đang chờ"));
    }
    let step = flow::current_step(db, &x).await.ok_or_else(|| bad("Đề xuất không có bước đang chờ"))?;
    let mut to = flow::pending_approvers(db, vi(&step, "id")).await;
    to.retain(|a| *a != u.id);
    if to.is_empty() {
        return Err(bad("Không có người duyệt nào đang đến lượt để nhắc"));
    }
    if !take_remind_slot(db, id, u.id, vi(&step, "id"), &now_ts()).await? {
        return Err(bad(format!("Đã nhắc gần đây. Mỗi người nhắc cách nhau {REMIND_GAP_HOURS} giờ, mỗi đề xuất tối đa {REMIND_PER_DAY} lượt một ngày")));
    }
    let who = name_of(db, u.id).await;
    let body = format!("Bước “{}” đang chờ bạn.", vs(&step, "name"));
    flow::notify_approvers(db, &x, &to, &format!("{who} nhắc duyệt đề xuất"), Some(&body), Some(u.id)).await;
    flow::hist(db, id, Some(u.id), "remind", &format!("nhắc {} duyệt bước “{}”", names(db, &to).await, vs(&step, "name")), None).await;
    ok(json!({ "ok": true, "reminded": to.len() }))
}

// ── xin ý kiến (không quyết định) ────────────────────────────────────────────
pub(super) async fn consult(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let question = req_str(&b, "question", 2000, "Nội dung cần hỏi")?;
    let _g = WRITE_LOCK.lock().await;
    let x = super::http_req::load(&st, &u, id).await?;
    let Some((_, on_behalf)) = flow::actor_row(db, &x, u.id).await else {
        return Err(forbid("Chỉ người duyệt đang đến lượt được xin ý kiến"));
    };
    let step = flow::current_step(db, &x).await.map_or(0, |s| vi(&s, "id"));
    let mut asked = vec![];
    for to in uniq_ints(&b["user_ids"]).into_iter().take(10) {
        if to == u.id || to == vi(&x, "requester_id") || !active_user(db, to).await {
            continue;
        }
        let open = value_i(db, "SELECT COUNT(*) FROM req_consults WHERE request_id = ? AND user_id = ? AND asker_id = ? AND answered_at IS NULL", &[P::I(id), P::I(to), P::I(u.id)]).await;
        if open > 0 {
            continue;
        }
        insert(db, "INSERT INTO req_consults (request_id, step_id, asker_id, user_id, question, created_at) VALUES (?, ?, ?, ?, ?, ?)", &[P::I(id), P::I(step), P::I(u.id), P::I(to), ps(question.clone()), ps(now_ts())]).await?;
        // Người được hỏi phải thành người theo dõi phiếu thì mới đọc được bình luận và tệp đính kèm
        // của phiếu — cả hai đều lọc theo bảng này. (Ghi chú cũ nói "bình luận do Node phục vụ" đã lỗi
        // thời: `/api/comments` và `/api/files` nay là tuyến Rust.)
        exec(db, "INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)", &[P::I(id), P::I(to)]).await?;
        asked.push(to);
    }
    if asked.is_empty() {
        return Err(bad("Không có người hợp lệ để xin ý kiến (trùng câu hỏi chưa trả lời, chính bạn hoặc người đề xuất)"));
    }
    flow::hist(db, id, Some(u.id), "consult", &format!("xin ý kiến {}: {question}", names(db, &asked).await), on_behalf).await;
    let title = format!("{} xin ý kiến của bạn về đề xuất", name_of(db, u.id).await);
    flow::notify_req(db, &x, &asked, &title, Some(&question), Some(u.id), "request").await;
    ok(json!({ "ok": true, "asked": asked }))
}

pub(super) async fn answer_consult(State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, cid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let answer = req_str(&b, "answer", 4000, "Ý kiến")?;
    let _g = WRITE_LOCK.lock().await;
    let x = super::http_req::load(&st, &u, id).await?;
    let c = one(db, "SELECT asker_id, user_id FROM req_consults WHERE id = ? AND request_id = ?", &[P::I(cid), P::I(id)]).await.ok_or_else(|| nf("Không tìm thấy câu hỏi"))?;
    if vi(&c, "user_id") != u.id {
        return Err(forbid("Chỉ người được hỏi được trả lời"));
    }
    let n = exec(db, "UPDATE req_consults SET answer = ?, answered_at = ? WHERE id = ? AND answered_at IS NULL", &[ps(answer.clone()), ps(now_ts()), P::I(cid)]).await?;
    if n == 0 {
        return Err(bad("Câu hỏi này đã được trả lời"));
    }
    flow::hist(db, id, Some(u.id), "consult_reply", &format!("góp ý: {answer}"), None).await;
    let title = format!("{} đã góp ý đề xuất", name_of(db, u.id).await);
    flow::notify_req(db, &x, &[vi(&c, "asker_id")], &title, Some(&answer), Some(u.id), "request").await;
    ok(json!({ "ok": true }))
}

// ── chèn người duyệt trước / sau mình ────────────────────────────────────────
pub(super) async fn insert_step(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let to = req_int(&b, "user_id", "Người duyệt cần chèn")?;
    let before = match b.get("position").and_then(Value::as_str) {
        Some("before") => true,
        Some("after") => false,
        _ => return Err(bad("Vị trí chèn phải là before hoặc after")),
    };
    let note = opt_str(&b, "note", 2000, "Ghi chú")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = super::http_req::load(&st, &u, id).await?;
    let Some((_, on_behalf)) = flow::actor_row(db, &x, u.id).await else {
        return Err(forbid("Chỉ người duyệt đang đến lượt được chèn bước duyệt"));
    };
    if to == u.id || to == vi(&x, "requester_id") || Some(to) == on_behalf {
        return Err(bad("Không chèn chính mình hoặc người đề xuất vào luồng duyệt"));
    }
    if !active_user(db, to).await {
        return Err(bad("Người được chọn không tồn tại hoặc đã ngừng hoạt động"));
    }
    let step = flow::current_step(db, &x).await.ok_or_else(|| bad("Đề xuất không có bước đang chờ"))?;
    let (sid, round, no) = (vi(&step, "id"), vi(&x, "round"), vi(&step, "step_no"));
    if value_i(db, "SELECT COUNT(*) FROM req_steps WHERE request_id = ? AND round = ?", &[P::I(id), P::I(round)]).await >= 25 {
        return Err(bad("Luồng duyệt đã quá dài, không chèn thêm được"));
    }
    let new_no = if before { no } else { no + 1 };
    exec(db, "UPDATE req_steps SET step_no = step_no + 1 WHERE request_id = ? AND round = ? AND step_no >= ?", &[P::I(id), P::I(round), P::I(new_no)]).await?;
    let now = now_ts();
    let name = format!("Bước chèn: {}", name_of(db, to).await);
    let new_id = insert(
        db,
        "INSERT INTO req_steps (request_id, round, step_no, name, approver_type, status, step_key, mode) VALUES (?, ?, ?, ?, 'user', 'waiting', ?, 'all')",
        &[P::I(id), P::I(round), P::I(new_no), ps(name.clone()), ps(format!("ins{}", now.replace([' ', ':', '-'], "")))],
    )
    .await?;
    insert(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, added_by, created_at) VALUES (?, ?, ?, 1, 'added', 'pending', ?, ?)", &[P::I(new_id), P::I(id), P::I(to), P::I(u.id), ps(now.clone())]).await?;
    let place = if before { "trước" } else { "sau" };
    let suffix = if note.is_empty() { String::new() } else { format!(" — {note}") };
    flow::hist(db, id, Some(u.id), "insert_step", &format!("chèn {} duyệt {place} bước “{}”{suffix}", name_of(db, to).await, vs(&step, "name")), on_behalf).await;
    if before {
        // Bước đang chạy lùi về chờ; duyệt xong bước chèn thì tự kích hoạt lại, hạn xử lý tính lại từ lúc đó.
        exec(db, "UPDATE req_steps SET status = 'waiting', activated_at = NULL, due_at = NULL, overdue_at = NULL, soon_reminded_at = NULL, escalated_at = NULL WHERE id = ?", &[P::I(sid)]).await?;
        exec(db, "UPDATE req_approvers SET sla_reminded_at = NULL WHERE step_id = ?", &[P::I(sid)]).await?;
        flow::activate_next(db, &x, u.id, new_no - 1).await?;
    }
    st.events.emit("request.updated", json!({ "id": id, "type": "request", "actor_id": u.id }));
    ok(json!({ "ok": true, "step_id": new_id }))
}

// ── chữ ký bắt buộc ──────────────────────────────────────────────────────────
/// `uid` đã ký một hồ sơ còn hiệu lực của đề xuất kể từ khi bước này bắt đầu.
pub(super) async fn signed_for_step(db: &SqlitePool, rid: i64, uid: i64, since: &str) -> bool {
    one(
        db,
        "SELECT 1 AS x FROM esign_docs d JOIN esign_signers s ON s.doc_id = d.id WHERE d.source_type = 'request' AND d.source_id = ? \
         AND d.deleted_at IS NULL AND d.status IN ('pending','completed') AND s.user_id = ? AND s.status = 'signed' AND s.acted_at >= ?",
        &[P::I(rid), P::I(uid), ps(since)],
    )
    .await
    .is_some()
}

/// Bước yêu cầu ký vừa bắt đầu: khóa mọi tệp đính kèm để trình ký đúng bản đang duyệt.
pub(super) async fn lock_for_signing(db: &SqlitePool, rid: i64, actor: i64) -> R<u64> {
    exec(
        db,
        "INSERT OR IGNORE INTO req_locked_files (file_id, request_id, locked_by, locked_at) \
         SELECT id, ?, ?, ? FROM files WHERE entity = 'request' AND entity_id = ? AND deleted_at IS NULL",
        &[P::I(rid), P::I(actor), ps(now_ts()), P::I(rid)],
    )
    .await
}

// ── nhắc sắp đến hạn và leo thang ────────────────────────────────────────────
/// Nhắc trước hạn khi còn không quá chừng này giờ.
const SOON_HOURS: i64 = 4;
/// Quá hạn thêm chừng này giờ làm việc thì báo lên quản lý trực tiếp của người duyệt.
const ESCALATE_AFTER_WORK_HOURS: f64 = 16.0;

pub(crate) async fn due_soon_and_escalate(db: &SqlitePool, now: &str) -> R<(usize, usize)> {
    const BASE: &str = "SELECT s.id AS step_id, s.name AS step_name, s.due_at, r.* FROM req_steps s \
        JOIN req_requests r ON r.id = s.request_id AND r.current_step_id = s.id \
        WHERE s.status = 'pending' AND r.status = 'pending' AND r.deleted_at IS NULL AND s.due_at IS NOT NULL";
    let limit = hours_before(now, -SOON_HOURS);
    let (mut soon, mut escalated) = (0, 0);
    for x in all(db, &format!("{BASE} AND s.soon_reminded_at IS NULL AND s.due_at >= ? AND s.due_at <= ?"), &[ps(now), ps(limit)]).await {
        let sid = vi(&x, "step_id");
        if exec(db, "UPDATE req_steps SET soon_reminded_at = ? WHERE id = ? AND soon_reminded_at IS NULL", &[ps(now), P::I(sid)]).await? == 0 {
            continue;
        }
        let to = flow::pending_approvers(db, sid).await;
        let body = format!("Bước “{}” đến hạn lúc {}.", vs(&x, "step_name"), super::fields::date_text(&vs(&x, "due_at")));
        flow::notify_approvers(db, &x, &to, "Đề xuất sắp đến hạn duyệt", Some(&body), None).await;
        soon += 1;
    }
    for x in all(db, &format!("{BASE} AND s.escalated_at IS NULL AND s.due_at < ?"), &[ps(now)]).await {
        let Some(at) = add_working_hours(db, &vs(&x, "due_at"), ESCALATE_AFTER_WORK_HOURS).await else { continue };
        if at.as_str() > now {
            continue;
        }
        let (sid, rid) = (vi(&x, "step_id"), vi(&x, "id"));
        if exec(db, "UPDATE req_steps SET escalated_at = ? WHERE id = ? AND escalated_at IS NULL", &[ps(now), P::I(sid)]).await? == 0 {
            continue;
        }
        for a in flow::pending_approvers(db, sid).await {
            let Some(boss) = direct_manager_of(db, a).await.filter(|b| *b != a && *b != vi(&x, "requester_id")) else { continue };
            let late = name_of(db, a).await;
            // Quản lý của người duyệt chưa chắc được xem đề xuất: khi đó chỉ báo sự việc, không kèm tiêu đề, nội dung.
            let sees = match platform_core::rbac::load_user(db, boss).await {
                Ok(Some(b)) => flow::can_view(db, &b, &x).await,
                _ => false,
            };
            if sees {
                flow::notify_req(db, &x, &[boss], &format!("Đề xuất quá hạn lâu, đang chờ {late}"), None, None, "request.overdue").await;
            } else {
                notify(db, &[boss], Note { kind: "request.overdue", title: format!("{late} có đề xuất quá hạn duyệt lâu"), body: Some("Đề nghị đôn đốc xử lý.".into()), link: "/requests".into(), entity_id: None, actor: None }).await;
            }
            flow::hist(db, rid, None, "escalate", &format!("báo quản lý của {late}: bước “{}” quá hạn lâu", vs(&x, "step_name")), None).await;
            escalated += 1;
        }
    }
    Ok((soon, escalated))
}

/// Mỗi 15 phút trong ngày làm việc. Tắt bằng `DISABLE_JOBS=true`.
pub(crate) fn spawn_jobs(pool: SqlitePool) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(900)).await;
            let now = now_ts();
            if !crate::timeoff::util::Cal::load(&pool).await.is_working(&now[..10]) || !("07:00".."18:00").contains(&&now[11..16]) {
                continue;
            }
            let _g = WRITE_LOCK.lock().await;
            if let Ok((s, e)) = due_soon_and_escalate(&pool, &now).await {
                if s + e > 0 {
                    tracing::info!("requests.sla: nhắc sắp hạn {s}, leo thang {e}");
                }
            }
        }
    });
}

// ── dữ liệu kèm chi tiết đề xuất ─────────────────────────────────────────────
pub(super) async fn detail_extras(db: &SqlitePool, u: &User, x: &Value, out: &mut Value) {
    let id = vi(x, "id");
    // Người theo dõi mở phiếu lần đầu: ghi nhận đã xem.
    let _ = exec(db, "UPDATE req_followers SET seen_at = ? WHERE request_id = ? AND user_id = ? AND seen_at IS NULL", &[ps(now_ts()), P::I(id), P::I(u.id)]).await;
    out["followers_seen"] = json!(all(db, "SELECT user_id, seen_at FROM req_followers WHERE request_id = ? AND seen_at IS NOT NULL", &[P::I(id)]).await);
    out["consults"] = json!(all(
        db,
        "SELECT c.*, a.full_name AS asker_name, b.full_name AS user_name FROM req_consults c \
         LEFT JOIN users a ON a.id = c.asker_id LEFT JOIN users b ON b.id = c.user_id WHERE c.request_id = ? ORDER BY c.id",
        &[P::I(id)],
    )
    .await);
    let step = flow::current_step(db, x).await;
    let need_sign = match &step {
        Some(s) if vi(s, "require_sign") == 1 && flow::actor_row(db, x, u.id).await.is_some() => !signed_for_step(db, id, u.id, &vs(s, "activated_at")).await,
        _ => false,
    };
    out["perm"]["remind"] = json!(may_remind(db, u, x).await);
    out["perm"]["consult"] = out["perm"]["approve"].clone();
    out["perm"]["need_sign"] = json!(need_sign);
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn db() -> SqlitePool {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        db
    }

    #[tokio::test]
    async fn manual_reminder_is_rate_limited() {
        let db = db().await;
        let go = |uid, now| take_remind_slot(&db, 1, uid, 1, now);
        assert!(go(1, "2026-03-02 08:00:00").await.ok().unwrap());
        assert!(!go(1, "2026-03-02 11:59:00").await.ok().unwrap(), "chưa đủ khoảng cách");
        assert!(go(2, "2026-03-02 09:00:00").await.ok().unwrap());
        assert!(go(1, "2026-03-02 12:01:00").await.ok().unwrap());
        assert!(!go(3, "2026-03-02 13:00:00").await.ok().unwrap(), "đủ 3 lượt trong ngày");
        assert!(go(3, "2026-03-03 08:00:00").await.ok().unwrap());
    }

    #[tokio::test]
    async fn due_soon_reminds_once_and_long_overdue_escalates_once() {
        let db = db().await;
        for sql in [
            "CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT, entity TEXT, entity_id INTEGER, actor_id INTEGER, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
            "INSERT INTO users (id, username, full_name, status) VALUES (1, 'sep', 'Sếp', 'active'), (3, 'lap', 'Người lập', 'active')",
            "INSERT INTO users (id, username, full_name, status, manager_id) VALUES (2, 'duyet', 'Người duyệt', 'active', 1)",
            "INSERT INTO req_requests (id, type_id, title, requester_id, status, current_step_id) VALUES (1, 1, 'sắp hạn', 3, 'pending', 1), (2, 1, 'quá hạn', 3, 'pending', 2)",
            "INSERT INTO req_steps (id, request_id, round, step_no, name, status, due_at) VALUES (1, 1, 1, 1, 'B1', 'pending', '2026-03-02 12:00:00'), (2, 2, 1, 1, 'B1', 'pending', '2026-02-23 10:00:00')",
            "INSERT INTO req_approvers (step_id, request_id, user_id) VALUES (1, 1, 2), (2, 2, 2)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert_eq!(due_soon_and_escalate(&db, "2026-03-02 10:00:00").await.ok().unwrap(), (1, 1));
        assert_eq!(due_soon_and_escalate(&db, "2026-03-02 10:15:00").await.ok().unwrap(), (0, 0), "mỗi bước một lần");
        let boss: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM notifications WHERE user_id = 1 AND type = 'request.overdue'").fetch_one(&db).await.unwrap();
        assert_eq!(boss, 1);
    }

    #[tokio::test]
    async fn working_hours_respect_holiday_half_day_and_makeup() {
        let db = db().await;
        // 2026-03-02 là thứ Hai. Thứ Ba nghỉ cả ngày, thứ Bảy 07/03 làm bù.
        for sql in [
            "INSERT INTO holidays (date, name, kind) VALUES ('2026-03-03', 'nghỉ', 'holiday')",
            "INSERT INTO holidays (date, name, kind) VALUES ('2026-03-07', 'làm bù', 'makeup')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert_eq!(add_working_hours(&db, "2026-03-02 16:00:00", 2.0).await.unwrap(), "2026-03-04 08:30:00");
        assert_eq!(add_working_hours(&db, "2026-03-06 16:00:00", 2.0).await.unwrap(), "2026-03-07 08:30:00");
    }
}
