//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/docs/index.js.
//! Trích yếu văn bản MẬT không bao giờ xuất hiện trong tiêu đề trả về (trừ văn bản nội bộ, như bản gốc).

use super::db::P;
use super::{fmt_d, internal, today_str, DocsService, Visible};
use super::{PERM_ARCHIVE, PERM_INT_ISSUE, PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_VIEW_ALL};
use crate::admin::overview::{all, i, js, num, s};
use crate::tables_svc::unaccent;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn is_secret(d: &Value) -> bool {
    !matches!(s(d, "secrecy"), "" | "normal")
}
fn in_label(d: &Value) -> String {
    format!("Văn bản đến số {}/{}", js(d, "number"), js(d, "year"))
}
fn out_title(d: &Value) -> String {
    let symbol = s(d, "symbol");
    let label = if symbol.is_empty() { format!("Dự thảo {} #{}", super::type_name(s(d, "type_code")), i(d, "id")) } else { format!("Văn bản đi số {symbol}") };
    if is_secret(d) { format!("{label} (văn bản mật)") } else { format!("{label}: {}", js(d, "summary")) }
}
fn out_status(x: &str) -> &'static str {
    match x {
        "draft" => "Dự thảo",
        "reviewing" => "Chờ ký nháy",
        "signing" => "Chờ ký",
        "signed" => "Đã ký – chờ cấp số, phát hành",
        "issued" => "Đã phát hành",
        "returned" => "Bị trả lại",
        _ => "undefined",
    }
}
fn int_status(x: &str) -> &'static str {
    match x {
        "draft" => "Dự thảo",
        "pending" => "Chờ cấp số, ban hành",
        "returned" => "Bị trả lại",
        "issued" => "Đã ban hành",
        _ => "undefined",
    }
}
fn in_status(x: &str) -> (&'static str, &'static str) {
    match x {
        "registered" => ("Đã vào sổ", "gray"),
        "pending_direction" => ("Chờ chỉ đạo", "orange"),
        "processing" => ("Đang xử lý", "blue"),
        "done" => ("Đã xử lý", "green"),
        "archived" => ("Lưu", "gray"),
        _ => ("undefined", "gray"),
    }
}
fn urgency_label(x: &str) -> &'static str {
    match x {
        "normal" => "Thường",
        "urgent" => "Khẩn",
        "very_urgent" => "Thượng khẩn",
        "flash" => "Hỏa tốc",
        _ => "undefined",
    }
}
fn archive_status(x: &str) -> &'static str {
    match x {
        "open" => "Đang lập",
        "closed" => "Đã đóng",
        "submitted" => "Đã nộp lưu",
        _ => "undefined",
    }
}
/// `inVisibleWhere` của Node: như `in_visible`, cộng thêm người được giao công việc sinh từ văn bản (chỉ văn bản thường).
fn in_where(svc: &DocsService, u: &User) -> Visible {
    let mut v = svc.in_visible(u);
    v.sql = format!(
        "({} OR (i.secrecy = 'normal' AND EXISTS (SELECT 1 FROM tasks t WHERE t.source_type = 'doc_incoming' AND t.source_id = i.id AND t.deleted_at IS NULL \
         AND (t.assignee_id = ? OR t.assigner_id = ? OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ?)))))",
        v.sql
    );
    v.ps.extend([P::I(u.id), P::I(u.id), P::I(u.id)]);
    v
}
/// `fileVisibleWhere` của Node (bí danh `f`).
fn file_where(u: &User) -> Visible {
    if u.can(PERM_ARCHIVE) || u.can(PERM_VIEW_ALL) {
        return Visible { sql: "1 = 1".into(), ps: vec![] };
    }
    let mut c = vec![
        "f.owner_id = ?".to_string(),
        "f.created_by = ?".into(),
        "EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = f.id AND l.borrower_id = ? AND l.deleted_at IS NULL)".into(),
    ];
    let mut ps = vec![P::I(u.id), P::I(u.id), P::I(u.id)];
    let mut depts: Vec<i64> = u.department_id.into_iter().chain(u.managed_dept_ids.iter().copied()).collect();
    depts.sort_unstable();
    depts.dedup();
    if !depts.is_empty() {
        c.push(format!("f.dept_id IN ({})", super::marks(depts.len())));
        ps.extend(depts.into_iter().map(P::I));
    }
    Visible { sql: format!("({})", c.join(" OR ")), ps }
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = DocsService::new(db.clone());
    let words: Vec<String> = unaccent(q).split_whitespace().take(6).map(|w| format!("%{w}%")).collect();
    if words.is_empty() {
        return Ok(vec![]);
    }
    let find = async |table: &str, a: &str, v: Visible, order: &str, limit: i64| {
        let like = vec![format!("{a}.search_text LIKE ?"); words.len()].join(" AND ");
        let mut ps = v.ps;
        ps.extend(words.iter().map(|w| P::S(w.clone())));
        all(db, &format!("SELECT {a}.* FROM {table} {a} WHERE {a}.deleted_at IS NULL AND {} AND {like} ORDER BY {order} LIMIT {limit}", v.sql), &ps).await
    };
    let mut out = vec![];
    for d in find("doc_incoming", "i", in_where(&svc, u), "i.id DESC", 6).await? {
        let title = if is_secret(&d) { json!(format!("{} (văn bản mật)", in_label(&d))) } else { d["summary"].clone() };
        out.push(json!({ "type": "Văn bản đến", "title": title,
            "subtitle": format!("Số đến {}/{}, {}, {}", js(&d, "number"), js(&d, "year"), s(&d, "symbol"), js(&d, "issuer")),
            "link": format!("/docs/incoming/{}", i(&d, "id")) }));
    }
    for d in find("doc_outgoing", "o", svc.out_visible(u), "o.id DESC", 6).await? {
        let title = if is_secret(&d) { json!(out_title(&d)) } else { d["summary"].clone() };
        let symbol = s(&d, "symbol");
        out.push(json!({ "type": "Văn bản đi", "title": title,
            "subtitle": format!("{}, {}", if symbol.is_empty() { "Chưa cấp số" } else { symbol }, out_status(s(&d, "status"))),
            "link": format!("/docs/outgoing/{}", i(&d, "id")) }));
    }
    for d in find("doc_internal", "n", internal::visible(u), "n.id DESC", 6).await? {
        let symbol = s(&d, "symbol");
        out.push(json!({ "type": "Văn bản nội bộ", "title": d["summary"],
            "subtitle": format!("{}, {}", if symbol.is_empty() { "Chưa cấp số" } else { symbol }, int_status(s(&d, "status"))),
            "link": format!("/docs/internal/{}", i(&d, "id")) }));
    }
    for f in find("doc_archive_files", "f", file_where(u), "f.year DESC, f.id DESC", 5).await? {
        out.push(json!({ "type": "Hồ sơ lưu trữ", "title": format!("{}: {}", js(&f, "code"), js(&f, "title")),
            "subtitle": format!("Năm {}, {}", js(&f, "year"), archive_status(s(&f, "status"))),
            "link": format!("/docs/archive/{}", i(&f, "id")) }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = DocsService::new(db.clone());
    let td = today_str();
    let me = || P::I(u.id);
    let day = || P::S(td.clone());
    let wait_direct = num(db, "SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status = 'pending_direction' AND leader_id = ?", &[me()]).await?;
    let mine = "SELECT COUNT(DISTINCT i.id) FROM doc_incoming i JOIN doc_incoming_assignees x ON x.doc_id = i.id WHERE i.deleted_at IS NULL AND i.status = 'processing' AND x.user_id = ? AND x.role IN ('main','collab','handler')";
    let wait_handle = num(db, mine, &[me()]).await?;
    let overdue_mine = num(db, &format!("{mine} AND i.due_date < ?"), &[me(), day()]).await?;
    let wait_sign = num(db, "SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND ((status = 'reviewing' AND reviewer_id = ?) OR (status = 'signing' AND signer_id = ?))", &[me(), me()]).await?;
    let mut cards = vec![
        json!({ "label": "Văn bản đến chờ tôi chỉ đạo/xử lý", "value": wait_direct + wait_handle, "link": "/docs/incoming?scope=todo", "tone": if overdue_mine != 0 { "red" } else { "blue" }, "icon": "inbox" }),
        json!({ "label": "Văn bản đi chờ tôi ký nháy/ký", "value": wait_sign, "link": "/docs/outgoing?scope=todo", "tone": "violet", "icon": "edit" }),
    ];
    if u.can(PERM_OUT_ISSUE) {
        let n = num(db, "SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status = 'signed'", &[]).await?;
        cards.push(json!({ "label": "Văn bản chờ cấp số, phát hành", "value": n, "link": "/docs/outgoing?scope=issue", "tone": "orange", "icon": "hash" }));
    }
    if u.can(PERM_IN_MANAGE) {
        let n = num(db, "SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status IN ('registered','pending_direction','processing') AND due_date < ?", &[day()]).await?;
        cards.push(json!({ "label": "Văn bản đến quá hạn xử lý", "value": n, "link": "/docs/incoming?overdue=1&status=open&scope=all", "tone": if n != 0 { "red" } else { "green" }, "icon": "alert" }));
    }
    let n = num(db, "SELECT COUNT(*) FROM doc_internal n JOIN doc_internal_reads r ON r.doc_id = n.id AND r.user_id = ? WHERE n.deleted_at IS NULL AND n.status = 'issued' AND ((n.require_confirm = 1 AND r.confirmed_at IS NULL) OR (n.require_confirm = 0 AND r.read_at IS NULL))", &[me()]).await?;
    if n != 0 {
        cards.push(json!({ "label": "Văn bản nội bộ chưa đọc, chưa xác nhận", "value": n, "link": "/docs/internal?scope=unread", "tone": "red", "icon": "file-text" }));
    }
    if u.can(PERM_INT_ISSUE) {
        let n = num(db, "SELECT COUNT(*) FROM doc_internal WHERE deleted_at IS NULL AND status = 'pending'", &[]).await?;
        if n != 0 {
            cards.push(json!({ "label": "Văn bản nội bộ chờ cấp số, ban hành", "value": n, "link": "/docs/internal?scope=issue", "tone": "orange", "icon": "hash" }));
        }
    }
    if u.can(PERM_ARCHIVE) {
        let n = num(db, "SELECT COUNT(*) FROM doc_archive_loans WHERE deleted_at IS NULL AND status = 'borrowed' AND due_date < ?", &[day()]).await?;
        if n != 0 {
            cards.push(json!({ "label": "Hồ sơ cho mượn quá hạn chưa trả", "value": n, "link": "/docs/archive?loans=overdue", "tone": "red", "icon": "archive" }));
        }
    }
    let kinds: Vec<&str> = [(PERM_OUT_ISSUE, "out"), (PERM_INT_ISSUE, "internal")].into_iter().filter(|(p, _)| u.can(p)).map(|(_, k)| k).collect();
    if !kinds.is_empty() {
        let ps: Vec<P> = kinds.iter().map(|k| P::from(*k)).collect();
        let n = num(db, &format!("SELECT COUNT(*) FROM doc_number_reservations WHERE deleted_at IS NULL AND status = 'pending' AND kind IN ({})", super::marks(kinds.len())), &ps).await?;
        if n != 0 {
            cards.push(json!({ "label": "Yêu cầu giữ số chờ duyệt cấp số", "value": n, "link": "/docs/numbers?scope=pending", "tone": "orange", "icon": "hash" }));
        }
    }
    let n = num(db, "SELECT COUNT(*) FROM doc_archive_loans WHERE deleted_at IS NULL AND status = 'borrowed' AND borrower_id = ? AND due_date < ?", &[me(), day()]).await?;
    if n != 0 {
        cards.push(json!({ "label": "Hồ sơ tôi mượn đã quá hạn trả", "value": n, "link": "/docs/archive?loans=mine", "tone": "red", "icon": "archive" }));
    }
    let v = in_where(&svc, u);
    let recent = all(db, &format!("SELECT i.* FROM doc_incoming i WHERE i.deleted_at IS NULL AND {} ORDER BY i.id DESC LIMIT 8", v.sql), &v.ps).await?;
    let items: Vec<Value> = recent
        .iter()
        .map(|d| {
            let due = s(d, "due_date");
            let status = s(d, "status");
            let (badge, color) = if !due.is_empty() && due < td.as_str() && ["registered", "pending_direction", "processing"].contains(&status) {
                ("Quá hạn", "red")
            } else if d["urgency"].as_str() != Some("normal") {
                (urgency_label(s(d, "urgency")), "red")
            } else {
                in_status(status)
            };
            let title = if is_secret(d) { json!(format!("{} (văn bản mật)", in_label(d))) } else { d["summary"].clone() };
            json!({ "title": title,
                    "subtitle": format!("Số đến {}/{}, {}, {}, {}", js(d, "number"), js(d, "year"), s(d, "symbol"), js(d, "issuer"), fmt_d(s(d, "received_date"))),
                    "link": format!("/docs/incoming/{}", i(d, "id")), "badge": badge, "badgeColor": color })
        })
        .collect();
    Ok(Some(json!({
        "cards": cards,
        "lists": [{ "title": "Văn bản đến mới", "link": "/docs/incoming", "icon": "inbox", "emptyText": "Chưa có văn bản đến", "items": items }],
    })))
}
