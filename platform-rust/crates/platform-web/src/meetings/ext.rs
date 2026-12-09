//! meetings ext (đợt 3) — phần 1: chương trình họp, chuẩn bị trước, ghi chú, phần mở rộng chi tiết.
//! NỢ phần 2: biểu quyết (polls), khách mời (guests), quy trình kết luận (submit/approve/return/reopen/send/settings),
//! mẫu .docx (templates), thống kê (stats), in (print-data/docx). Chi tiết đang trả `polls: []`, `guests_list: []`.

use super::*;
use crate::goals::row_json;

const CONCL_STATUS: &[(&str, &str)] = &[("draft", "Đang tổng hợp"), ("submitted", "Chờ chủ trì phê duyệt"), ("approved", "Chủ trì đã phê duyệt")];
fn concl_label(s: &str) -> &'static str {
    CONCL_STATUS.iter().find(|x| x.0 == s).map(|x| x.1).unwrap_or("Đang tổng hợp")
}

fn is_chair(u: &User, m: &MeetingRow) -> bool {
    match m.chair_id {
        Some(c) => c == u.id,
        None => m.created_by == Some(u.id),
    }
}

/// Bổ sung chi tiết cuộc họp: chương trình, chuẩn bị, ghi chú, kết luận (Node `decorateDetail`).
pub(super) async fn decorate(svc: &MeetingService, u: &User, m: &MeetingRow, full: &mut Value) -> Result<(), sqlx::Error> {
    let manage = svc.can_manage(u, m);
    let member = svc.is_member(m.id, u.id).await?;
    let now = now_str();
    let agenda: Vec<Value> = sqlx::query(
        "SELECT a.*, us.full_name AS presenter_name FROM mt_agenda_items a LEFT JOIN users us ON us.id = a.presenter_id \
         WHERE a.meeting_id = ? AND a.deleted_at IS NULL ORDER BY a.sort_order, a.id",
    )
    .bind(m.id)
    .fetch_all(&svc.db)
    .await?
    .iter()
    .map(row_json)
    .collect();
    let minutes: i64 = agenda.iter().map(|a| a["duration_min"].as_i64().unwrap_or(0)).sum();
    let prep: Vec<Value> = sqlx::query(
        "SELECT p.*, us.full_name AS user_name, a.title AS agenda_title FROM mt_prep_items p JOIN users us ON us.id = p.user_id \
         LEFT JOIN mt_agenda_items a ON a.id = p.agenda_item_id WHERE p.meeting_id = ? AND p.deleted_at IS NULL \
         ORDER BY p.status = 'done', p.due_at IS NULL, p.due_at, p.id",
    )
    .bind(m.id)
    .fetch_all(&svc.db)
    .await?
    .iter()
    .map(|r| {
        let mut p = row_json(r);
        let done = p["status"] == "done";
        let mine = p["user_id"].as_i64() == Some(u.id);
        p["can_done"] = json!(mine && !done && m.status == "scheduled");
        p["can_undo"] = json!(done && (mine || manage));
        p["overdue"] = json!(!done && p["due_at"].as_str().map_or(false, |d| d < now.as_str()));
        p
    })
    .collect();
    let my = sqlx::query("SELECT body, updated_at FROM mt_notes WHERE meeting_id = ? AND user_id = ? AND scope = 'private' AND deleted_at IS NULL")
        .bind(m.id)
        .bind(u.id)
        .fetch_optional(&svc.db)
        .await?
        .map(|r| row_json(&r));
    let shared: Vec<Value> = if manage || member || u.can(PERM_VIEW_ALL) {
        sqlx::query(
            "SELECT n.id, n.user_id, n.body, n.created_at, n.updated_at, us.full_name AS user_name FROM mt_notes n JOIN users us ON us.id = n.user_id \
             WHERE n.meeting_id = ? AND n.scope = 'shared' AND n.deleted_at IS NULL ORDER BY n.id",
        )
        .bind(m.id)
        .fetch_all(&svc.db)
        .await?
        .iter()
        .map(|r| {
            let mut n = row_json(r);
            n["can_edit"] = json!(n["user_id"].as_i64() == Some(u.id) || manage);
            n
        })
        .collect()
    } else {
        vec![]
    };
    // Kết luận (cột concl_* do migration Node thêm vào mt_meetings)
    let c = sqlx::query(
        "SELECT concl_status, concl_drafter_id, concl_submitted_at, concl_approved_by, concl_approved_at, concl_return_note, concl_visibility, \
         concl_recipients, concl_sent_at, concl_sent_by, notice_no, notice_date, signer_mode, signer_name, invite_no, minutes_no FROM mt_meetings WHERE id = ?",
    )
    .bind(m.id)
    .fetch_one(&svc.db)
    .await?;
    let c = row_json(&c);
    let status = c["concl_status"].as_str().unwrap_or("draft").to_string();
    let drafter = c["concl_drafter_id"].as_i64().or(m.secretary_id).or(m.created_by);
    let chair = is_chair(u, m) || u.is_admin;
    let recipients: Value = c["concl_recipients"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(json!([]));
    let (dn, an, sn) = (svc.name_of(drafter).await, svc.name_of(c["concl_approved_by"].as_i64()).await, svc.name_of(c["concl_sent_by"].as_i64()).await);
    full["agenda"] = json!(agenda);
    full["agenda_minutes"] = json!(minutes);
    full["prep"] = json!(prep);
    full["my_note"] = json!(my);
    full["shared_notes"] = json!(shared);
    full["polls"] = json!([]);
    full["conclusion_visible"] = json!(true);
    full["conclusion"] = json!({
        "status": status, "status_label": concl_label(&status), "drafter_id": drafter, "drafter_name": dn,
        "submitted_at": c["concl_submitted_at"], "approved_at": c["concl_approved_at"], "approved_by_name": an, "return_note": c["concl_return_note"],
        "visibility": c["concl_visibility"].as_str().unwrap_or("viewers"), "recipients": recipients, "sent_at": c["concl_sent_at"], "sent_by_name": sn,
        "notice_no": c["notice_no"], "notice_date": c["notice_date"], "signer_mode": c["signer_mode"].as_str().unwrap_or("tl"), "signer_name": c["signer_name"],
        "invite_no": c["invite_no"], "minutes_no": c["minutes_no"],
        "can": {
            "settings": manage,
            "submit": (manage || drafter == Some(u.id)) && status == "draft",
            "approve": chair && status == "submitted", "return": chair && status == "submitted",
            "reopen": (is_chair(u, m) || manage) && status == "approved",
            "send": manage && status == "approved",
        },
    });
    full["guests_list"] = json!([]);
    full["mail_configured"] = json!(false);
    full["templates"] = json!([]);
    if let Some(p) = full.get_mut("perm").and_then(|p| p.as_object_mut()) {
        let sched = m.status == "scheduled";
        p.insert("agenda".into(), json!(manage && sched));
        p.insert("prep".into(), json!(manage));
        p.insert("polls".into(), json!(manage));
        p.insert("notes_shared".into(), json!(manage || member));
        p.insert("guests".into(), json!(manage));
    }
    Ok(())
}

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────
fn s_of(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(|v| v.as_str()).map(|x| x.trim().to_string())
}
fn i_of(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(to_i64)
}
fn forbid(m: &str) -> Response {
    into_resp(forbidden(m))
}
fn req_manage(svc: &MeetingService, u: &User, m: &MeetingRow, msg: &str) -> Result<(), Response> {
    if svc.can_manage(u, m) { Ok(()) } else { Err(forbid(msg)) }
}
const MANAGE_MSG: &str = "Chỉ người tạo, chủ trì hoặc thư ký được thực hiện";

async fn load_for_item(svc: &MeetingService, u: &User, mid: i64) -> Result<MeetingRow, Response> {
    let m = q(svc.get(mid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy cuộc họp")))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(forbid("Bạn không có quyền xem cuộc họp này"));
    }
    Ok(m)
}

// ── Chương trình ─────────────────────────────────────────────────────────────────────────────
fn agenda_fields(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut v: Vec<(&'static str, Val)> = Vec::new();
    match s_of(b, "title") {
        Some(t) if t.is_empty() => return Err("Nội dung là bắt buộc".into()),
        Some(t) if t.chars().count() > 1000 => return Err("Nội dung tối đa 1000 ký tự".into()),
        Some(t) => v.push(("title", Val::Str(t))),
        None if !partial => return Err("Nội dung là bắt buộc".into()),
        None => {}
    }
    if let Some(x) = get_int(b, "presenter_id", "Người trình bày")? {
        v.push(("presenter_id", x));
    }
    if let Some(x) = get_str(b, "presenter_text", 300, "Người trình bày", false)? {
        v.push(("presenter_text", x));
    }
    if let Some(x) = get_str(b, "note", 2000, "Ghi chú", false)? {
        v.push(("note", x));
    }
    if let Some(n) = get_int(b, "duration_min", "Thời lượng")? {
        if let Val::Int(d) = n {
            if !(0..=1440).contains(&d) {
                return Err("Thời lượng (phút) phải từ 0 đến 1440".into());
            }
        }
        v.push(("duration_min", n));
    }
    if let Some(x) = get_int(b, "sort_order", "Thứ tự")? {
        v.push(("sort_order", x));
    }
    Ok(v)
}

async fn insert_row(db: &SqlitePool, table: &'static str, data: &[(&'static str, Val)]) -> Result<i64, sqlx::Error> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("INSERT INTO {table} ("));
    for (i, (k, _)) in data.iter().enumerate() {
        if i > 0 {
            qb.push(", ");
        }
        qb.push(*k);
    }
    qb.push(") VALUES (");
    for (i, (_, v)) in data.iter().enumerate() {
        if i > 0 {
            qb.push(", ");
        }
        bind_val(&mut qb, v);
    }
    qb.push(") RETURNING id");
    qb.build_query_scalar::<i64>().fetch_one(db).await
}

async fn agenda_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let mut d = agenda_fields(&b, false).map_err(|x| into_resp(bad(x)))?;
    let max: i64 = q(sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) FROM mt_agenda_items WHERE meeting_id = ?").bind(m.id).fetch_one(&svc.db).await)?;
    if val_of(&d, "sort_order").is_none() {
        d.push(("sort_order", Val::Int(max + 1)));
    }
    let now = now_str();
    d.extend([("meeting_id", Val::Int(m.id)), ("created_by", Val::Int(u.id)), ("created_at", Val::Str(now.clone())), ("updated_at", Val::Str(now))]);
    let aid = q(insert_row(&svc.db, "mt_agenda_items", &d).await)?;
    let title = str_of(&d, "title").unwrap_or_default();
    svc.hist(m.id, u.id, "agenda", &format!("thêm mục chương trình: {}", title.chars().take(200).collect::<String>())).await;
    ok(json!({ "id": aid }))
}

async fn load_agenda(svc: &MeetingService, u: &User, aid: i64) -> Result<(i64, String, Option<i64>, MeetingRow), Response> {
    let row: Option<(i64, String, Option<i64>)> = q(sqlx::query_as("SELECT meeting_id, title, presenter_id FROM mt_agenda_items WHERE id = ? AND deleted_at IS NULL").bind(aid).fetch_optional(&svc.db).await)?;
    let (mid, title, pres) = row.ok_or_else(|| into_resp(not_found("Không tìm thấy mục chương trình")))?;
    let m = svc.get(mid).await.ok().flatten().ok_or_else(|| forbid("Không có quyền"))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(forbid("Bạn không có quyền xem cuộc họp này"));
    }
    req_manage(svc, u, &m, MANAGE_MSG)?;
    Ok((mid, title, pres, m))
}

async fn agenda_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(aid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let _ = load_agenda(&svc, &u, aid).await?;
    let d = agenda_fields(&b, true).map_err(|x| into_resp(bad(x)))?;
    q(update_row(&svc.db, "mt_agenda_items", aid, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    ok(json!({ "ok": true }))
}

async fn agenda_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(aid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (_mid, title, _p, m) = load_agenda(&svc, &u, aid).await?;
    q(sqlx::query("UPDATE mt_agenda_items SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(aid).execute(&svc.db).await)?;
    q(sqlx::query("UPDATE mt_prep_items SET agenda_item_id = NULL WHERE agenda_item_id = ?").bind(aid).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "agenda", &format!("xóa mục chương trình: {}", title.chars().take(200).collect::<String>())).await;
    ok(json!({ "ok": true }))
}

async fn agenda_reorder(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let ids: Vec<i64> = b.get("ids").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(to_i64).collect()).ok_or_else(|| into_resp(bad("Thứ tự là bắt buộc")))?;
    let now = now_str();
    for (i, aid) in ids.iter().enumerate() {
        q(sqlx::query("UPDATE mt_agenda_items SET sort_order = ?, updated_at = ? WHERE id = ? AND meeting_id = ?").bind(i as i64 + 1).bind(&now).bind(aid).bind(m.id).execute(&svc.db).await)?;
    }
    ok(json!({ "ok": true }))
}

// ── Chuẩn bị trước ───────────────────────────────────────────────────────────────────────────
fn prep_fields(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut v: Vec<(&'static str, Val)> = Vec::new();
    match get_int(b, "user_id", "Người chuẩn bị")? {
        Some(Val::Null) | None if !partial => return Err("Người chuẩn bị là bắt buộc".into()),
        Some(x) => v.push(("user_id", x)),
        None => {}
    }
    match s_of(b, "content") {
        Some(t) if t.is_empty() => return Err("Nội dung cần chuẩn bị là bắt buộc".into()),
        Some(t) if t.chars().count() > 3000 => return Err("Nội dung cần chuẩn bị tối đa 3000 ký tự".into()),
        Some(t) => v.push(("content", Val::Str(t))),
        None if !partial => return Err("Nội dung cần chuẩn bị là bắt buộc".into()),
        None => {}
    }
    if let Some(d) = b.get("due_at") {
        match d.as_str().map(str::trim) {
            None | Some("") => v.push(("due_at", Val::Null)),
            Some(s) => v.push(("due_at", Val::Str(norm_datetime(s).map_err(|_| "Hạn hoàn thành không hợp lệ".to_string())?))),
        }
    }
    if let Some(x) = get_int(b, "agenda_item_id", "Mục chương trình")? {
        v.push(("agenda_item_id", x));
    }
    Ok(v)
}

async fn add_member_if_missing(svc: &MeetingService, mid: i64, uid: i64) -> Result<(), Response> {
    if !q(svc.is_member(mid, uid).await)? {
        q(sqlx::query("INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, 'member', 'pending')").bind(mid).bind(uid).execute(&svc.db).await)?;
    }
    Ok(())
}

async fn prep_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    if m.status != "scheduled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    let mut d = prep_fields(&b, false).map_err(|x| into_resp(bad(x)))?;
    let uid = match val_of(&d, "user_id") { Some(Val::Int(n)) => *n, _ => return Err(into_resp(bad("Người chuẩn bị không hợp lệ"))) };
    let active: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL").bind(uid).fetch_one(&svc.db).await)?;
    if active == 0 {
        return Err(into_resp(bad("Người chuẩn bị không hợp lệ")));
    }
    if let Some(Val::Int(aid)) = val_of(&d, "agenda_item_id") {
        let ok_ag: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_agenda_items WHERE id = ? AND meeting_id = ? AND deleted_at IS NULL").bind(*aid).bind(m.id).fetch_one(&svc.db).await)?;
        if ok_ag == 0 {
            return Err(into_resp(bad("Mục chương trình không thuộc cuộc họp")));
        }
    }
    let now = now_str();
    d.extend([("meeting_id", Val::Int(m.id)), ("status", Val::Str("pending".into())), ("created_by", Val::Int(u.id)), ("created_at", Val::Str(now.clone())), ("updated_at", Val::Str(now))]);
    let pid = q(insert_row(&svc.db, "mt_prep_items", &d).await)?;
    add_member_if_missing(&svc, m.id, uid).await?;
    let content = str_of(&d, "content").unwrap_or_default();
    svc.hist(m.id, u.id, "prep", &format!("giao chuẩn bị cho {}: {}", svc.name_of(Some(uid)).await, content.chars().take(200).collect::<String>())).await;
    ok(json!({ "id": pid }))
}

async fn load_prep(svc: &MeetingService, u: &User, pid: i64) -> Result<(i64, i64, String, MeetingRow), Response> {
    let row: Option<(i64, i64, String, String)> = q(sqlx::query_as("SELECT meeting_id, user_id, content, status FROM mt_prep_items WHERE id = ? AND deleted_at IS NULL").bind(pid).fetch_optional(&svc.db).await)?;
    let (mid, uid, content, status) = row.ok_or_else(|| into_resp(not_found("Không tìm thấy yêu cầu chuẩn bị")))?;
    let m = svc.get(mid).await.ok().flatten().ok_or_else(|| forbid("Không có quyền"))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(forbid("Bạn không có quyền xem cuộc họp này"));
    }
    Ok((uid, if status == "done" { 1 } else { 0 }, content, m))
}

async fn prep_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (old_uid, _d, _c, m) = load_prep(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let d = prep_fields(&b, true).map_err(|x| into_resp(bad(x)))?;
    q(update_row(&svc.db, "mt_prep_items", pid, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    if let Some(Val::Int(nu)) = val_of(&d, "user_id") {
        if *nu != old_uid {
            add_member_if_missing(&svc, m.id, *nu).await?;
        }
    }
    ok(json!({ "ok": true }))
}

async fn prep_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (_u, _d, _c, m) = load_prep(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    q(sqlx::query("UPDATE mt_prep_items SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(pid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

async fn prep_done(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (uid, done, content, m) = load_prep(&svc, &u, pid).await?;
    if uid != u.id {
        return Err(forbid("Chỉ người được giao xác nhận đã chuẩn bị"));
    }
    if done == 1 {
        return Err(into_resp(bad("Đã xác nhận trước đó")));
    }
    let b = body.map(|j| j.0).unwrap_or(json!({}));
    let note = s_of(&b, "note").filter(|x| !x.is_empty());
    if note.as_ref().map_or(false, |n| n.chars().count() > 2000) {
        return Err(into_resp(bad("Ghi chú tối đa 2000 ký tự")));
    }
    let now = now_str();
    q(sqlx::query("UPDATE mt_prep_items SET status = 'done', done_at = ?, done_note = ?, updated_at = ? WHERE id = ?").bind(&now).bind(note).bind(&now).bind(pid).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "prep", &format!("xác nhận đã chuẩn bị: {}", content.chars().take(200).collect::<String>())).await;
    ok(json!({ "ok": true }))
}

async fn prep_undo(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (uid, _d, _c, m) = load_prep(&svc, &u, pid).await?;
    if uid != u.id && !svc.can_manage(&u, &m) {
        return Err(forbid("Bạn không có quyền"));
    }
    q(sqlx::query("UPDATE mt_prep_items SET status = 'pending', done_at = NULL, updated_at = ? WHERE id = ?").bind(now_str()).bind(pid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

// ── Ghi chú ──────────────────────────────────────────────────────────────────────────────────
async fn my_note(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    let body = s_of(&b, "body").unwrap_or_default();
    if body.chars().count() > 50000 {
        return Err(into_resp(bad("Ghi chú tối đa 50000 ký tự")));
    }
    let ex: Option<i64> = q(sqlx::query_scalar("SELECT id FROM mt_notes WHERE meeting_id = ? AND user_id = ? AND scope = 'private' AND deleted_at IS NULL").bind(m.id).bind(u.id).fetch_optional(&svc.db).await)?;
    let now = now_str();
    if body.is_empty() {
        if let Some(nid) = ex {
            q(sqlx::query("UPDATE mt_notes SET deleted_at = ? WHERE id = ?").bind(&now).bind(nid).execute(&svc.db).await)?;
        }
        return ok(json!({ "ok": true, "cleared": true }));
    }
    match ex {
        Some(nid) => { q(sqlx::query("UPDATE mt_notes SET body = ?, updated_at = ? WHERE id = ?").bind(&body).bind(&now).bind(nid).execute(&svc.db).await)?; }
        None => { q(sqlx::query("INSERT INTO mt_notes (meeting_id, user_id, scope, body, created_at, updated_at) VALUES (?, ?, 'private', ?, ?, ?)").bind(m.id).bind(u.id).bind(&body).bind(&now).bind(&now).execute(&svc.db).await)?; }
    }
    ok(json!({ "ok": true }))
}

fn note_body(b: &Value) -> Result<String, Response> {
    let body = s_of(b, "body").unwrap_or_default();
    if body.is_empty() {
        return Err(into_resp(bad("Nội dung ghi chú là bắt buộc")));
    }
    if body.chars().count() > 20000 {
        return Err(into_resp(bad("Nội dung ghi chú tối đa 20000 ký tự")));
    }
    Ok(body)
}

async fn note_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) && !q(svc.is_member(m.id, u.id).await)? {
        return Err(forbid("Chỉ thành phần cuộc họp được ghi chú chung"));
    }
    let body = note_body(&b)?;
    let now = now_str();
    let nid: i64 = q(sqlx::query_scalar("INSERT INTO mt_notes (meeting_id, user_id, scope, body, created_at, updated_at) VALUES (?, ?, 'shared', ?, ?, ?) RETURNING id").bind(m.id).bind(u.id).bind(body).bind(&now).bind(&now).fetch_one(&svc.db).await)?;
    ok(json!({ "id": nid }))
}

async fn load_note(svc: &MeetingService, u: &User, nid: i64) -> Result<(i64, MeetingRow), Response> {
    let row: Option<(i64, i64)> = q(sqlx::query_as("SELECT meeting_id, user_id FROM mt_notes WHERE id = ? AND scope = 'shared' AND deleted_at IS NULL").bind(nid).fetch_optional(&svc.db).await)?;
    let (mid, owner) = row.ok_or_else(|| into_resp(not_found("Không tìm thấy ghi chú")))?;
    let m = svc.get(mid).await.ok().flatten().ok_or_else(|| forbid("Không có quyền"))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(forbid("Bạn không có quyền xem cuộc họp này"));
    }
    if owner != u.id && !svc.can_manage(u, &m) {
        return Err(forbid("Chỉ người viết hoặc người tổ chức được sửa, xóa ghi chú"));
    }
    Ok((nid, m))
}

async fn note_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(nid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_note(&svc, &u, nid).await?;
    let body = note_body(&b)?;
    q(sqlx::query("UPDATE mt_notes SET body = ?, updated_at = ? WHERE id = ?").bind(body).bind(now_str()).bind(nid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

async fn note_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(nid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    load_note(&svc, &u, nid).await?;
    q(sqlx::query("UPDATE mt_notes SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(nid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

pub(super) fn routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/api/meetings/{id}/agenda", post(agenda_create))
        .route("/api/meetings/{id}/agenda/reorder", post(agenda_reorder))
        .route("/api/meetings/agenda/{aid}", put(agenda_update).delete(agenda_delete))
        .route("/api/meetings/{id}/prep", post(prep_create))
        .route("/api/meetings/prep/{pid}", put(prep_update).delete(prep_delete))
        .route("/api/meetings/prep/{pid}/done", post(prep_done))
        .route("/api/meetings/prep/{pid}/undo", post(prep_undo))
        .route("/api/meetings/{id}/my-note", put(my_note))
        .route("/api/meetings/{id}/notes", post(note_create))
        .route("/api/meetings/notes/{nid}", put(note_update).delete(note_delete))
}
