//! meetings ext (đợt 3) — phần 1: chương trình họp, chuẩn bị trước, ghi chú, phần mở rộng chi tiết.
//! NỢ phần 2: biểu quyết (polls), khách mời (guests), quy trình kết luận (submit/approve/return/reopen/send/settings),
//! mẫu .docx (templates), thống kê (stats), in (print-data/docx). Chi tiết đang trả `polls: []`, `guests_list: []`.

use super::*;
use axum::routing::delete;
use crate::goals::row_json;

const CONCL_STATUS: &[(&str, &str)] = &[("draft", "Đang tổng hợp"), ("submitted", "Chờ chủ trì phê duyệt"), ("approved", "Chủ trì đã phê duyệt")];
fn concl_label(s: &str) -> &'static str {
    CONCL_STATUS.iter().find(|x| x.0 == s).map(|x| x.1).unwrap_or("Đang tổng hợp")
}

/// Giá trị cấu hình dạng chuỗi (bảng `settings` lưu JSON) — rỗng nếu chưa đặt.
async fn setting_str(svc: &MeetingService, key: &str) -> String {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&svc.db).await.ok().flatten();
    let Some(raw) = raw else { return String::new() };
    match serde_json::from_str::<Value>(&raw) {
        Ok(Value::String(x)) => x,
        Ok(_) => String::new(),
        Err(_) => raw,
    }
}
/// Đã cấu hình máy chủ thư hay chưa — CHỈ báo trạng thái, không bật/gửi gì.
/// Khớp `isConfigured()` của Node (`server/core/mail.js`): có `mail.host` VÀ có địa chỉ gửi
/// (`mail.from_addr`, hoặc `mail.user` nếu nó là một địa chỉ thư hợp lệ).
pub(super) async fn mail_configured(svc: &MeetingService) -> bool {
    let mut from = setting_str(svc, "mail.from_addr").await;
    if from.is_empty() {
        let user = setting_str(svc, "mail.user").await;
        if email_ok(&user) {
            from = user;
        }
    }
    !setting_str(svc, "mail.host").await.is_empty() && !from.is_empty()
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
    // `agenda` bị gán đè bằng mảng mục chương trình (trên), nên chuỗi "nội dung dự kiến" của cột
    // `mt_meetings.agenda` mất ở tuyến chi tiết. Trả lại dưới tên `agenda_text` — đúng tên mà
    // `print-data` đã dùng — và GIỮ `agenda` là mảng để không phá GATE hiện có.
    full["agenda_text"] = json!(m.agenda.clone().unwrap_or_default());
    full["agenda_minutes"] = json!(minutes);
    full["prep"] = json!(prep);
    full["my_note"] = json!(my);
    full["shared_notes"] = json!(shared);
    let mut polls: Vec<Value> = Vec::new();
    for p in sqlx::query("SELECT * FROM mt_polls WHERE meeting_id = ? AND deleted_at IS NULL ORDER BY id").bind(m.id).fetch_all(&svc.db).await?.iter().map(row_json) {
        polls.push(poll_view(svc, &p, u, m).await?);
    }
    full["polls"] = json!(polls);
    // Cùng một hàm quyết định với danh sách/lịch tuần (`concl_access`); `m` đã qua kiểm quyền xem ở `load`.
    let (see, see_notice) = concl_access(u, m, member, true);
    full["conclusion_visible"] = json!(see);
    if !see {
        // Không được xem kết luận: ẩn cả nội dung kết luận nằm trong lịch sử và ý kiến trả lại của chủ trì.
        full["conclusions"] = json!([]);
        full["conclusion_notice"] = Value::Null;
        full["concl_return_note"] = Value::Null;
        mask_concl_history(&mut full["history"]);
    } else if !see_notice {
        full["conclusion_notice"] = Value::Null; // bản tổng hợp chưa phê duyệt chỉ người tổ chức xem
    }
    full["conclusion"] = json!({
        "status": status, "status_label": concl_label(&status), "drafter_id": drafter, "drafter_name": dn,
        "submitted_at": c["concl_submitted_at"], "approved_at": c["concl_approved_at"], "approved_by_name": an, "return_note": if see { c["concl_return_note"].clone() } else { Value::Null },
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
    full["guests_list"] = if manage { json!(sqlx::query("SELECT * FROM mt_guests WHERE meeting_id = ? AND deleted_at IS NULL ORDER BY id").bind(m.id).fetch_all(&svc.db).await?.iter().map(row_json).collect::<Vec<_>>()) } else { json!([]) };
    full["mail_configured"] = json!(mail_configured(svc).await);
    // Mẫu .docx đang bật, lọc theo loại cuộc họp (mẫu dùng chung có `meeting_kind` NULL) — khớp Node.
    full["templates"] = json!(sqlx::query(
        "SELECT id, doc_type, meeting_kind, name FROM mt_doc_templates \
         WHERE deleted_at IS NULL AND active = 1 AND (meeting_kind IS NULL OR meeting_kind = ?) \
         ORDER BY doc_type, meeting_kind IS NULL, name",
    )
    .bind(&m.kind)
    .fetch_all(&svc.db)
    .await?
    .iter()
    .map(row_json)
    .collect::<Vec<_>>());
    if let Some(p) = full.get_mut("perm").and_then(|p| p.as_object_mut()) {
        let sched = m.status == "scheduled";
        p.insert("agenda".into(), json!(manage && sched));
        p.insert("prep".into(), json!(manage));
        p.insert("polls".into(), json!(manage));
        p.insert("notes_shared".into(), json!(manage || member));
        p.insert("guests".into(), json!(manage));
    }
    // Gợi ý điểm danh: chỉ người được điểm danh mới thấy ai đang có đơn nghỉ/công tác đã duyệt trong ngày họp.
    if full["perm"]["attendance"] == true {
        let away = users_on_leave(&svc.db, m.start_at.get(..10).unwrap_or("")).await;
        if let Some(list) = full["members"].as_array_mut() {
            for x in list {
                let on = x["user_id"].as_i64().map_or(false, |id| away.contains(&id));
                x["on_leave"] = json!(on);
            }
        }
    }
    Ok(())
}

/// Người có đơn nghỉ phép/công tác đã duyệt phủ ngày `day` (bảng của phân hệ Nghỉ phép).
/// Chỉ trả mã người dùng, không lộ loại đơn hay lý do; cơ sở dữ liệu chưa có phân hệ này thì rỗng.
async fn users_on_leave(db: &SqlitePool, day: &str) -> std::collections::BTreeSet<i64> {
    sqlx::query_scalar::<_, i64>(
        "SELECT DISTINCT r.user_id FROM to_request_days d JOIN to_requests r ON r.id = d.request_id \
         WHERE d.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL",
    )
    .bind(day)
    .fetch_all(db)
    .await
    .map(|v| v.into_iter().collect())
    .unwrap_or_default()
}

#[cfg(test)]
mod leave_tests {
    use super::*;

    #[tokio::test]
    async fn only_approved_requests_of_that_day() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        assert!(users_on_leave(&db, "2026-01-05").await.is_empty()); // chưa có phân hệ Nghỉ phép
        for sql in [
            "CREATE TABLE to_requests (id INTEGER, user_id INTEGER, status TEXT, deleted_at TEXT)",
            "CREATE TABLE to_request_days (request_id INTEGER, date TEXT)",
            "INSERT INTO to_requests VALUES (1, 11, 'approved', NULL), (2, 12, 'pending', NULL), (3, 13, 'approved', '2026-01-01')",
            "INSERT INTO to_request_days VALUES (1, '2026-01-05'), (2, '2026-01-05'), (3, '2026-01-05'), (1, '2026-01-06')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert_eq!(users_on_leave(&db, "2026-01-05").await.into_iter().collect::<Vec<_>>(), vec![11]);
        assert!(users_on_leave(&db, "2026-01-07").await.is_empty());
    }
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
    if let Some(Val::Int(p)) = val_of(&d, "presenter_id") {
        svc.notify(&m, &[*p], "Bạn được phân công trình bày", Some(&title.chars().take(200).collect::<String>()), u.id).await;
    }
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
    let (_mid, old_title, old_presenter, m) = load_agenda(&svc, &u, aid).await?;
    let d = agenda_fields(&b, true).map_err(|x| into_resp(bad(x)))?;
    q(update_row(&svc.db, "mt_agenda_items", aid, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    if let Some(Val::Int(p)) = val_of(&d, "presenter_id") {
        if Some(*p) != old_presenter {
            let title = str_of(&d, "title").unwrap_or(old_title);
            svc.notify(&m, &[*p], "Bạn được phân công trình bày", Some(&title.chars().take(200).collect::<String>()), u.id).await;
        }
    }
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
    let mut note: String = content.chars().take(200).collect();
    if let Some(due) = str_of(&d, "due_at").filter(|x| x.len() >= 16) {
        note = format!("{note} (hạn {} {})", &due[11..16], super::fmt_d_vn(&due));
    }
    svc.notify(&m, &[uid], "Yêu cầu chuẩn bị trước cuộc họp", Some(&note), u.id).await;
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
    let (old_uid, _d, old_content, m) = load_prep(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let d = prep_fields(&b, true).map_err(|x| into_resp(bad(x)))?;
    q(update_row(&svc.db, "mt_prep_items", pid, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    if let Some(Val::Int(nu)) = val_of(&d, "user_id") {
        if *nu != old_uid {
            add_member_if_missing(&svc, m.id, *nu).await?;
            let content = str_of(&d, "content").unwrap_or(old_content);
            svc.notify(&m, &[*nu], "Yêu cầu chuẩn bị trước cuộc họp", Some(&content.chars().take(200).collect::<String>()), u.id).await;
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
    // Tệp kèm theo xác nhận vào "Tài liệu họp" (chỉ tệp chưa gắn do chính người này tải lên).
    svc.attach(u.id, &b, "meeting", m.id).await;
    q(sqlx::query("UPDATE mt_prep_items SET status = 'done', done_at = ?, done_note = ?, updated_at = ? WHERE id = ?").bind(&now).bind(note).bind(&now).bind(pid).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "prep", &format!("xác nhận đã chuẩn bị: {}", content.chars().take(200).collect::<String>())).await;
    let creator: Option<i64> = q(sqlx::query_scalar::<_, Option<i64>>("SELECT created_by FROM mt_prep_items WHERE id = ?").bind(pid).fetch_optional(&svc.db).await)?.flatten();
    let to: Vec<i64> = [m.created_by, m.chair_id, m.secretary_id, creator].into_iter().flatten().collect();
    svc.notify(&m, &to, &format!("{} đã chuẩn bị xong", svc.name_of(Some(u.id)).await), Some(&content.chars().take(200).collect::<String>()), u.id).await;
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

// ── Biểu quyết ───────────────────────────────────────────────────────────────────────────────
/// Người được bỏ phiếu: thành viên không báo vắng; nếu đã điểm danh thì phải có mặt hoặc đến muộn.
async fn can_vote(svc: &MeetingService, u: &User, m: &MeetingRow) -> Result<bool, sqlx::Error> {
    let x: Option<(Option<String>, Option<String>)> = sqlx::query_as("SELECT response, attendance FROM mt_members WHERE meeting_id = ? AND user_id = ?").bind(m.id).bind(u.id).fetch_optional(&svc.db).await?;
    Ok(match x {
        None => false,
        Some((resp, Some(att))) if !att.is_empty() => { let _ = resp; att == "present" || att == "late" }
        Some((resp, _)) => resp.as_deref() != Some("decline"),
    })
}

fn poll_options(p: &Value) -> Vec<String> {
    p["options_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default()
}

pub(super) async fn poll_view(svc: &MeetingService, p: &Value, u: &User, m: &MeetingRow) -> Result<Value, sqlx::Error> {
    let pid = p["id"].as_i64().unwrap_or(0);
    let opts = poll_options(p);
    let secret = p["secret"].as_i64().unwrap_or(0) != 0;
    let multi = p["multi"].as_i64().unwrap_or(0) != 0;
    let status = p["status"].as_str().unwrap_or("open");
    let voted: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ? AND user_id = ?").bind(pid).bind(u.id).fetch_one(&svc.db).await?;
    let voted = voted > 0;
    let manage = svc.can_manage(u, m);
    let show = manage || voted || status == "closed";
    let mut counts = vec![0i64; opts.len()];
    for (idx, n) in sqlx::query_as::<_, (i64, i64)>("SELECT option_idx, COUNT(*) FROM mt_poll_votes WHERE poll_id = ? GROUP BY option_idx").bind(pid).fetch_all(&svc.db).await? {
        if let Some(c) = counts.get_mut(idx as usize) {
            *c = n;
        }
    }
    let voters: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ?").bind(pid).fetch_one(&svc.db).await?;
    let eligible: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM mt_members WHERE meeting_id = ? AND (CASE WHEN attendance IS NOT NULL AND attendance <> '' THEN attendance IN ('present','late') ELSE COALESCE(response,'') <> 'decline' END)",
    ).bind(m.id).fetch_one(&svc.db).await?;
    let mine: Vec<i64> = if secret { vec![] } else { sqlx::query_scalar("SELECT option_idx FROM mt_poll_votes WHERE poll_id = ? AND user_id = ?").bind(pid).bind(u.id).fetch_all(&svc.db).await? };
    let mut by_option = Value::Null;
    if !secret && show {
        let mut v = Vec::new();
        for i in 0..opts.len() {
            let rows = sqlx::query("SELECT v.user_id, us.full_name FROM mt_poll_votes v JOIN users us ON us.id = v.user_id WHERE v.poll_id = ? AND v.option_idx = ? ORDER BY us.full_name").bind(pid).bind(i as i64).fetch_all(&svc.db).await?;
            v.push(json!(rows.iter().map(row_json).collect::<Vec<_>>()));
        }
        by_option = json!(v);
    }
    let cv = can_vote(svc, u, m).await?;
    Ok(json!({
        "id": pid, "question": p["question"], "options": opts, "multi": multi, "secret": secret, "status": status, "created_at": p["created_at"], "closed_at": p["closed_at"],
        "voted": voted, "my_choices": mine, "can_vote": status == "open" && cv && (!voted || !secret), "voters_count": voters, "eligible": eligible,
        "results": if show { json!(counts) } else { Value::Null }, "by_option": by_option, "can_manage": manage, "can_delete": manage && voters == 0,
    }))
}

async fn poll_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, "Chỉ chủ trì, thư ký hoặc người tạo được tổ chức biểu quyết")?;
    let question = s_of(&b, "question").unwrap_or_default();
    if question.is_empty() {
        return Err(into_resp(bad("Nội dung biểu quyết là bắt buộc")));
    }
    if question.chars().count() > 1000 {
        return Err(into_resp(bad("Nội dung biểu quyết tối đa 1000 ký tự")));
    }
    let raw = b.get("options").and_then(|v| v.as_array()).ok_or_else(|| into_resp(bad("Các lựa chọn là bắt buộc")))?;
    let mut opts: Vec<String> = Vec::new();
    for o in raw {
        let t: String = o.as_str().map(str::trim).unwrap_or("").chars().take(300).collect();
        if !t.is_empty() && !opts.contains(&t) {
            opts.push(t);
        }
    }
    if opts.len() < 2 {
        return Err(into_resp(bad("Cần ít nhất 02 lựa chọn khác nhau")));
    }
    if opts.len() > 20 {
        return Err(into_resp(bad("Tối đa 20 lựa chọn")));
    }
    let (multi, secret) = (b.get("multi").map_or(false, truthy), b.get("secret").map_or(false, truthy));
    let now = now_str();
    let pid: i64 = q(sqlx::query_scalar(
        "INSERT INTO mt_polls (meeting_id, question, options_json, multi, secret, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?) RETURNING id",
    ).bind(m.id).bind(&question).bind(serde_json::to_string(&opts).unwrap_or_default()).bind(multi as i64).bind(secret as i64).bind(u.id).bind(&now).bind(&now).fetch_one(&svc.db).await)?;
    svc.hist(m.id, u.id, "poll", &format!("mở biểu quyết{}: {}", if secret { " kín" } else { "" }, question.chars().take(200).collect::<String>())).await;
    ok(json!({ "id": pid }))
}

pub(super) async fn load_poll(svc: &MeetingService, u: &User, pid: i64) -> Result<(Value, MeetingRow), Response> {
    let row = q(sqlx::query("SELECT * FROM mt_polls WHERE id = ? AND deleted_at IS NULL").bind(pid).fetch_optional(&svc.db).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy biểu quyết")))?;
    let p = row_json(&row);
    let m = svc.get(p["meeting_id"].as_i64().unwrap_or(0)).await.ok().flatten().ok_or_else(|| forbid("Không có quyền"))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(forbid("Bạn không có quyền xem cuộc họp này"));
    }
    Ok((p, m))
}

async fn poll_vote(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (p, m) = load_poll(&svc, &u, pid).await?;
    if p["status"] != "open" {
        return Err(into_resp(bad("Biểu quyết đã kết thúc")));
    }
    if !q(can_vote(&svc, &u, &m).await)? {
        return Err(forbid("Chỉ người tham dự cuộc họp được biểu quyết"));
    }
    let choices: Vec<i64> = b.get("choices").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(to_i64).collect()).ok_or_else(|| into_resp(bad("Lựa chọn là bắt buộc")))?;
    let n = poll_options(&p).len() as i64;
    let mut pick: Vec<i64> = Vec::new();
    for c in choices {
        if c >= 0 && c < n && !pick.contains(&c) {
            pick.push(c);
        }
    }
    if pick.is_empty() {
        return Err(into_resp(bad("Chưa chọn phương án")));
    }
    let (multi, secret) = (p["multi"].as_i64().unwrap_or(0) != 0, p["secret"].as_i64().unwrap_or(0) != 0);
    if !multi && pick.len() > 1 {
        return Err(into_resp(bad("Biểu quyết này chỉ được chọn 01 phương án")));
    }
    let voted: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ? AND user_id = ?").bind(pid).bind(u.id).fetch_one(&svc.db).await)?;
    if voted > 0 && secret {
        return Err(into_resp(bad("Biểu quyết kín: mỗi người chỉ bỏ phiếu một lần, không sửa được")));
    }
    let now = now_str();
    let mut tx = q(svc.db.begin().await)?;
    if voted > 0 {
        q(sqlx::query("DELETE FROM mt_poll_votes WHERE poll_id = ? AND user_id = ?").bind(pid).bind(u.id).execute(&mut *tx).await)?;
    } else {
        q(sqlx::query("INSERT INTO mt_poll_voters (poll_id, user_id, voted_at) VALUES (?, ?, ?)").bind(pid).bind(u.id).bind(&now).execute(&mut *tx).await)?;
    }
    for i in pick {
        // Phiếu kín: không lưu người bỏ phiếu cùng phương án đã chọn
        q(sqlx::query("INSERT INTO mt_poll_votes (poll_id, user_id, option_idx, created_at) VALUES (?, ?, ?, ?)")
            .bind(pid).bind(if secret { None } else { Some(u.id) }).bind(i).bind(if secret { None } else { Some(now.clone()) }).execute(&mut *tx).await)?;
    }
    q(tx.commit().await)?;
    ok(json!({ "ok": true }))
}

async fn poll_close(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (p, m) = load_poll(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    if p["status"] == "closed" {
        return Err(into_resp(bad("Biểu quyết đã kết thúc")));
    }
    let now = now_str();
    q(sqlx::query("UPDATE mt_polls SET status = 'closed', closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ?").bind(&now).bind(u.id).bind(&now).bind(pid).execute(&svc.db).await)?;
    let voters: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ?").bind(pid).fetch_one(&svc.db).await)?;
    svc.hist(m.id, u.id, "poll", &format!("kết thúc biểu quyết: {} ({voters} người bỏ phiếu)", p["question"].as_str().unwrap_or("").chars().take(150).collect::<String>())).await;
    ok(json!({ "ok": true }))
}

async fn poll_reopen(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (p, m) = load_poll(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    if p["status"] == "open" {
        return Err(into_resp(bad("Biểu quyết đang mở")));
    }
    q(sqlx::query("UPDATE mt_polls SET status = 'open', closed_at = NULL, closed_by = NULL, updated_at = ? WHERE id = ?").bind(now_str()).bind(pid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

async fn poll_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (_p, m) = load_poll(&svc, &u, pid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let voters: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ?").bind(pid).fetch_one(&svc.db).await)?;
    if voters > 0 {
        return Err(into_resp(bad("Biểu quyết đã có người bỏ phiếu — chỉ được kết thúc, không xóa")));
    }
    q(sqlx::query("UPDATE mt_polls SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(pid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

// ── Quy trình kết luận ───────────────────────────────────────────────────────────────────────
/// Nội dung kết luận đổi sau khi đã trình/phê duyệt → quay về bước tổng hợp (Node `conclusionChanged`).
pub(super) async fn conclusion_changed(svc: &MeetingService, mid: i64, actor: i64) {
    let st: Option<String> = sqlx::query_scalar("SELECT concl_status FROM mt_meetings WHERE id = ?").bind(mid).fetch_optional(&svc.db).await.ok().flatten();
    if matches!(st.as_deref(), Some(s) if !s.is_empty() && s != "draft") {
        let _ = sqlx::query("UPDATE mt_meetings SET concl_status = 'draft', concl_approved_at = NULL, concl_approved_by = NULL, updated_at = ? WHERE id = ?").bind(now_str()).bind(mid).execute(&svc.db).await;
        svc.hist(mid, actor, "conclusion", "nội dung kết luận thay đổi, cần trình chủ trì phê duyệt lại").await;
    }
}

async fn concl_state(svc: &MeetingService, mid: i64) -> Result<(String, Option<i64>), Response> {
    let r: (Option<String>, Option<i64>) = q(sqlx::query_as("SELECT concl_status, concl_drafter_id FROM mt_meetings WHERE id = ?").bind(mid).fetch_one(&svc.db).await)?;
    Ok((r.0.filter(|x| !x.is_empty()).unwrap_or_else(|| "draft".into()), r.1))
}

async fn concl_settings(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let (_, old_drafter) = concl_state(&svc, m.id).await?;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE mt_meetings SET updated_at = ");
    qb.push_bind(now_str());
    if b.get("drafter_id").is_some() {
        qb.push(", concl_drafter_id = ").push_bind(i_of(&b, "drafter_id").filter(|x| *x > 0));
    }
    if let Some(v) = b.get("visibility") {
        let v = v.as_str().unwrap_or("");
        if !["viewers", "members", "restricted"].contains(&v) {
            return Err(into_resp(bad("Quyền xem kết luận không hợp lệ")));
        }
        qb.push(", concl_visibility = ").push_bind(v.to_string());
    }
    if let Some(r) = b.get("recipients") {
        let mut ids: Vec<i64> = r.as_array().map(|a| a.iter().filter_map(to_i64).collect()).ok_or_else(|| into_resp(bad("Người liên quan không hợp lệ")))?;
        ids.sort_unstable();
        ids.dedup();
        qb.push(", concl_recipients = ").push_bind(serde_json::to_string(&ids).unwrap_or_default());
    }
    for (k, max) in [("notice_no", 30usize), ("signer_name", 200), ("invite_no", 30), ("minutes_no", 30)] {
        if b.get(k).is_some() {
            let v = s_of(&b, k).unwrap_or_default();
            if v.chars().count() > max {
                return Err(into_resp(bad(format!("{k} tối đa {max} ký tự"))));
            }
            qb.push(format!(", {k} = ")).push_bind(Some(v).filter(|x| !x.is_empty()));
        }
    }
    if b.get("notice_date").is_some() {
        let v = s_of(&b, "notice_date").unwrap_or_default();
        if !v.is_empty() && (v.len() != 10 || parse_ymd(&v).is_none()) {
            return Err(into_resp(bad("Ngày thông báo không hợp lệ")));
        }
        qb.push(", notice_date = ").push_bind(Some(v).filter(|x| !x.is_empty()));
    }
    if let Some(v) = b.get("signer_mode") {
        let v = v.as_str().unwrap_or("");
        if v != "tl" && v != "gd" {
            return Err(into_resp(bad("Hình thức ký không hợp lệ")));
        }
        qb.push(", signer_mode = ").push_bind(v.to_string());
    }
    qb.push(" WHERE id = ").push_bind(m.id);
    q(qb.build().execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "conclusion", "cập nhật thiết lập kết luận (người tổng hợp, quyền xem, số văn bản)").await;
    if let Some(new) = i_of(&b, "drafter_id").filter(|x| *x > 0) {
        if Some(new) != old_drafter {
            svc.notify(&m, &[new], "Bạn được giao tổng hợp kết luận cuộc họp", None, u.id).await;
        }
    }
    ok(json!({ "ok": true }))
}

async fn concl_submit(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    let (st, drafter) = concl_state(&svc, m.id).await?;
    let drafter_eff = drafter.or(m.secretary_id).or(m.created_by);
    if !svc.can_manage(&u, &m) && drafter_eff != Some(u.id) {
        return Err(forbid("Chỉ người tổng hợp hoặc người tổ chức trình kết luận"));
    }
    if st != "draft" {
        return Err(into_resp(bad("Kết luận đã được trình hoặc đã phê duyệt")));
    }
    let nc: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_conclusions WHERE meeting_id = ? AND deleted_at IS NULL").bind(m.id).fetch_one(&svc.db).await)?;
    if nc == 0 && m.conclusion_notice.as_deref().unwrap_or("").trim().is_empty() {
        return Err(into_resp(bad("Chưa có nội dung kết luận để trình")));
    }
    let now = now_str();
    q(sqlx::query("UPDATE mt_meetings SET concl_status = 'submitted', concl_submitted_at = ?, concl_return_note = NULL, concl_drafter_id = COALESCE(concl_drafter_id, ?), updated_at = ? WHERE id = ?").bind(&now).bind(u.id).bind(&now).bind(m.id).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "conclusion", "trình chủ trì phê duyệt kết luận").await;
    if let Some(chair) = m.chair_id {
        svc.notify(&m, &[chair], &format!("{} trình phê duyệt kết luận cuộc họp", svc.name_of(Some(u.id)).await), None, u.id).await;
    }
    ok(json!({ "ok": true }))
}

fn note_of(b: &Value, required: bool) -> Result<Option<String>, Response> {
    let n = s_of(b, "note").filter(|x| !x.is_empty());
    if required && n.is_none() {
        return Err(into_resp(bad("Ý kiến chỉnh sửa là bắt buộc")));
    }
    if n.as_ref().map_or(false, |x| x.chars().count() > 2000) {
        return Err(into_resp(bad("Ghi chú tối đa 2000 ký tự")));
    }
    Ok(n)
}

async fn concl_approve(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    if !is_chair(&u, &m) && !u.is_admin {
        return Err(forbid("Chỉ chủ trì cuộc họp phê duyệt kết luận"));
    }
    let (st, drafter) = concl_state(&svc, m.id).await?;
    if st != "submitted" {
        return Err(into_resp(bad("Kết luận chưa được trình phê duyệt")));
    }
    let note = note_of(&body.map(|j| j.0).unwrap_or(json!({})), false)?;
    let now = now_str();
    q(sqlx::query("UPDATE mt_meetings SET concl_status = 'approved', concl_approved_by = ?, concl_approved_at = ?, notice_date = COALESCE(notice_date, ?), updated_at = ? WHERE id = ?").bind(u.id).bind(&now).bind(today_str()).bind(&now).bind(m.id).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "conclusion", &format!("phê duyệt kết luận{}", note.map(|n| format!(": {n}")).unwrap_or_default())).await;
    let to: Vec<i64> = [drafter.or(m.secretary_id).or(m.created_by), m.secretary_id, m.created_by].into_iter().flatten().collect();
    svc.notify(&m, &to, "Chủ trì đã phê duyệt kết luận", Some("Có thể gửi thông báo kết luận cho thành phần dự họp và người liên quan."), u.id).await;
    ok(json!({ "ok": true }))
}

async fn concl_return(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    if !is_chair(&u, &m) && !u.is_admin {
        return Err(forbid("Chỉ chủ trì cuộc họp trả lại kết luận"));
    }
    let (st, drafter) = concl_state(&svc, m.id).await?;
    if st != "submitted" {
        return Err(into_resp(bad("Kết luận chưa được trình phê duyệt")));
    }
    let note = note_of(&b, true)?.unwrap_or_default();
    q(sqlx::query("UPDATE mt_meetings SET concl_status = 'draft', concl_return_note = ?, updated_at = ? WHERE id = ?").bind(&note).bind(now_str()).bind(m.id).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "conclusion", &format!("trả lại kết luận để chỉnh sửa: {note}")).await;
    if let Some(to) = drafter.or(m.secretary_id).or(m.created_by) {
        svc.notify(&m, &[to], "Chủ trì trả lại kết luận để chỉnh sửa", Some(&note), u.id).await;
    }
    ok(json!({ "ok": true }))
}

async fn concl_reopen(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    if !is_chair(&u, &m) && !svc.can_manage(&u, &m) {
        return Err(forbid("Bạn không có quyền"));
    }
    let (st, _) = concl_state(&svc, m.id).await?;
    if st != "approved" {
        return Err(into_resp(bad("Kết luận chưa được phê duyệt")));
    }
    q(sqlx::query("UPDATE mt_meetings SET concl_status = 'draft', concl_approved_at = NULL, concl_approved_by = NULL, updated_at = ? WHERE id = ?").bind(now_str()).bind(m.id).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "conclusion", "mở lại kết luận để chỉnh sửa (cần phê duyệt lại)").await;
    ok(json!({ "ok": true }))
}

// ── Khách mời ngoài ──────────────────────────────────────────────────────────────────────────
fn email_ok(e: &str) -> bool {
    let bad = |c: char| c.is_whitespace() || "@<>()\",;".contains(c);
    match e.split_once('@') {
        Some((l, r)) => !l.is_empty() && !l.contains(bad) && !r.contains(bad) && r.contains('.') && !r.starts_with('.') && !r.ends_with('.'),
        None => false,
    }
}

async fn guests_add(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_for_item(&svc, &u, id).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    let items = b.get("items").and_then(|v| v.as_array()).ok_or_else(|| into_resp(bad("Danh sách khách mời là bắt buộc")))?;
    let cut = |v: &Value, k: &str, n: usize| -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().chars().take(n).collect() };
    let mut out: Vec<(String, Option<String>, Option<String>, Option<String>)> = Vec::new();
    for (i, it) in items.iter().take(200).enumerate() {
        let name = cut(it, "name", 200);
        let email = cut(it, "email", 200).to_lowercase();
        if name.is_empty() && email.is_empty() {
            continue;
        }
        if !email.is_empty() && !email_ok(&email) {
            return Err(into_resp(bad(format!("Dòng {}: địa chỉ thư không hợp lệ ({email})", i + 1))));
        }
        let dup: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_guests WHERE meeting_id = ? AND email = ? AND deleted_at IS NULL").bind(m.id).bind(&email).fetch_one(&svc.db).await)?;
        if !email.is_empty() && (dup > 0 || out.iter().any(|o| o.1.as_deref() == Some(email.as_str()))) {
            return Err(into_resp(bad(format!("Dòng {}: {email} đã có trong danh sách", i + 1))));
        }
        let nz = |s: String| if s.is_empty() { None } else { Some(s) };
        out.push((if name.is_empty() { email.clone() } else { name }, nz(email), nz(cut(it, "org", 300)), nz(cut(it, "title", 200))));
    }
    if out.is_empty() {
        return Err(into_resp(bad("Danh sách khách mời trống")));
    }
    let now = now_str();
    let n = out.len();
    for (name, email, org, title) in out {
        let status = if email.is_some() { "pending" } else { "no_email" };
        q(sqlx::query("INSERT INTO mt_guests (meeting_id, name, email, org, title, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(m.id).bind(name).bind(email).bind(org).bind(title).bind(status).bind(u.id).bind(&now).bind(&now).execute(&svc.db).await)?;
    }
    svc.hist(m.id, u.id, "guests", &format!("thêm {n} khách mời ngoài cơ quan")).await;
    ok(json!({ "added": n }))
}

async fn guest_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let mid: i64 = q(sqlx::query_scalar("SELECT meeting_id FROM mt_guests WHERE id = ? AND deleted_at IS NULL").bind(gid).fetch_optional(&svc.db).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy khách mời")))?;
    let m = load_for_item(&svc, &u, mid).await?;
    req_manage(&svc, &u, &m, MANAGE_MSG)?;
    q(sqlx::query("UPDATE mt_guests SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(gid).execute(&svc.db).await)?;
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
        .route("/api/meetings/{id}/polls", post(poll_create))
        .route("/api/meetings/polls/{pid}", delete(poll_delete))
        .route("/api/meetings/polls/{pid}/vote", post(poll_vote))
        .route("/api/meetings/polls/{pid}/close", post(poll_close))
        .route("/api/meetings/polls/{pid}/reopen", post(poll_reopen))
        .route("/api/meetings/{id}/conclusion/settings", put(concl_settings))
        .route("/api/meetings/{id}/conclusion/submit", post(concl_submit))
        .route("/api/meetings/{id}/conclusion/approve", post(concl_approve))
        .route("/api/meetings/{id}/conclusion/return", post(concl_return))
        .route("/api/meetings/{id}/conclusion/reopen", post(concl_reopen))
        .route("/api/meetings/{id}/guests", post(guests_add))
        .route("/api/meetings/guests/{gid}", delete(guest_delete))
        // CỐ Ý ĐỂ NODE: `POST /api/meetings/{id}/guests/send` gửi giấy mời qua thư — toàn bộ phụ thuộc SMTP
        // (yêu cầu `mail.isConfigured()` + đẩy hàng đợi thư). Theo quyết định kiến trúc "Node làm worker nền"
        // (scheduler + hàng đợi mail + SSE), tuyến này KHÔNG port — để rơi xuống proxy Node.
        .route("/api/meetings/{id}/my-note", put(my_note))
        .route("/api/meetings/{id}/notes", post(note_create))
        .route("/api/meetings/notes/{nid}", put(note_update).delete(note_delete))
}
