//! SỔ ĐĂNG KÝ đến/đi, sổ theo dõi giải quyết (Phụ lục IV NĐ 30), thống kê, cấu hình — khớp `routes-reports.js`.
//!
//! Sổ liệt kê đủ số (kể cả văn bản mật) nhưng trích yếu mật bị che với người không được xem.
//! % tiến độ từ công việc liên kết: lấy từ task gốc (source_type=doc_incoming).

use super::db::{self, p};
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Query, State};
use axum::routing::get;
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;

const MASK: &str = "(Văn bản mật)";
const OPEN: &[&str] = &["registered", "pending_direction", "processing"];

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/registers/incoming", get(incoming))
        .route("/api/docs/registers/outgoing", get(outgoing))
        .route("/api/docs/registers/tracking", get(tracking))
        .route("/api/docs/stats", get(stats))
        .route("/api/docs/settings", get(settings_get).put(settings_put))
}

fn require_books(u: &User) -> Result<(), Response> {
    if [PERM_VIEW_ALL, PERM_IN_MANAGE, PERM_OUT_ISSUE].iter().any(|x| u.can(x)) {
        Ok(())
    } else {
        Err(deny("Chỉ văn thư, lãnh đạo được xem sổ đăng ký, thống kê văn bản"))
    }
}
fn period(q: &HashMap<String, String>) -> Result<(String, String), Response> {
    let pick = |k: &str, d: String| q.get(k).filter(|v| !v.is_empty()).map(|v| v.chars().take(10).collect()).unwrap_or(d);
    let from: String = pick("from", format!("{}-01-01", this_year()));
    let to: String = pick("to", today_str());
    if from > to {
        return Err(bad("Khoảng thời gian không hợp lệ"));
    }
    Ok((from, to))
}
fn is_secret(d: &Value) -> bool {
    !matches!(db::s(d, "secrecy").as_str(), "" | "normal")
}
fn day(d: &Value, k: &str) -> String {
    db::s(d, k).chars().take(10).collect()
}
fn urgency_label(c: &str) -> &'static str {
    match c {
        "urgent" => "Khẩn",
        "very_urgent" => "Thượng khẩn",
        "flash" => "Hỏa tốc",
        _ => "",
    }
}
fn secrecy_label(c: &str) -> &'static str {
    match c {
        "confidential" => "Mật",
        "secret" => "Tối mật",
        "top_secret" => "Tuyệt mật",
        _ => "",
    }
}
fn joined(parts: &[&str]) -> String {
    parts.iter().filter(|x| !x.is_empty()).copied().collect::<Vec<_>>().join(", ")
}

/// Người/phòng được phân công (không gồm "để biết") và danh sách "để biết".
async fn assignees(svc: &DocsService, doc_id: i64) -> Result<(String, String), Response> {
    let rows = svc
        .all(
            "SELECT x.role, u.full_name AS user_name, d.name AS dept_name FROM doc_incoming_assignees x \
             LEFT JOIN users u ON u.id = x.user_id LEFT JOIN departments d ON d.id = x.dept_id WHERE x.doc_id = ? \
             ORDER BY CASE x.role WHEN 'main' THEN 0 WHEN 'collab' THEN 1 WHEN 'handler' THEN 2 ELSE 3 END, x.id",
            &p![doc_id],
        )
        .await
        .map_err(ise)?;
    let (mut work, mut info) = (vec![], vec![]);
    for x in &rows {
        let (user, dept, role) = (db::s(x, "user_name"), db::s(x, "dept_name"), db::s(x, "role"));
        let who = if !user.is_empty() { user.clone() } else { dept.clone() };
        match role.as_str() {
            "info" => info.push(who),
            "main" if !dept.is_empty() => work.push(format!("{dept} ({user}) – chủ trì")),
            "main" => work.push(format!("{who} – chủ trì")),
            "collab" => work.push(format!("{who} – phối hợp")),
            _ => work.push(who),
        }
    }
    Ok((work.join("; "), info.join(", ")))
}

pub(super) async fn incoming(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    require_books(&u)?;
    let (from, to) = period(&q)?;
    let docs = svc
        .all("SELECT * FROM doc_incoming WHERE deleted_at IS NULL AND received_date BETWEEN ? AND ? ORDER BY year, number", &p![from.clone(), to.clone()])
        .await
        .map_err(ise)?;
    let mut rows = vec![];
    for d in docs {
        let id = db::i(&d, "id");
        let can = svc.can_view_in(&u, id).await;
        let secret = is_secret(&d);
        let (work, info) = assignees(&svc, id).await?;
        let mut to_whom = vec![];
        if !work.is_empty() {
            to_whom.push(work);
        }
        if !info.is_empty() {
            to_whom.push(format!("Để biết: {info}"));
        }
        if to_whom.is_empty() {
            if let Some(l) = db::id_of(&d, "leader_id") {
                to_whom.push(format!("Trình {}", svc.name_of(l).await));
            }
        }
        let summary = db::s(&d, "summary");
        let kind = type_name(&db::s(&d, "type_code"));
        let transfer = Some(day(&d, "directed_at")).filter(|x| !x.is_empty()).or_else(|| Some(day(&d, "submitted_at")).filter(|x| !x.is_empty()));
        let note = joined(&[urgency_label(&db::s(&d, "urgency")), secrecy_label(&db::s(&d, "secrecy")), if db::s(&d, "status") == "archived" { "Lưu" } else { "" }]);
        rows.push(json!({
            "id": id, "received_date": d["received_date"], "number": d["number"], "year": d["year"], "issuer": d["issuer"], "symbol": d["symbol"], "doc_date": d["doc_date"],
            "type_summary": if secret && !can { MASK.to_string() } else { format!("{kind} – {summary}") },
            "recipients": to_whom.join("; "), "transfer_date": transfer, "sign": "", "note": note, "can_view": can,
        }));
    }
    if super::csv::wanted(&q) {
        return super::csv::send("so-van-ban-den.csv", &[("Ngày đến", "received_date"), ("Số đến", "number"), ("Tác giả", "issuer"), ("Số, ký hiệu", "symbol"), ("Ngày văn bản", "doc_date"),
            ("Tên loại và trích yếu", "type_summary"), ("Đơn vị hoặc người nhận", "recipients"), ("Ngày chuyển", "transfer_date"), ("Ký nhận", "sign"), ("Ghi chú", "note")], &rows);
    }
    reply(json!({ "from": from, "to": to, "rows": rows }))
}

pub(super) async fn outgoing(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    require_books(&u)?;
    let (from, to) = period(&q)?;
    let org = svc.org_code().await;
    let docs = svc
        .all(
            "SELECT o.*, sg.full_name AS signer_name, dp.code AS dept_code FROM doc_outgoing o LEFT JOIN users sg ON sg.id = o.signer_id \
             LEFT JOIN departments dp ON dp.id = o.dept_id WHERE o.deleted_at IS NULL AND o.number IS NOT NULL AND o.issued_date BETWEEN ? AND ?",
            &p![from.clone(), to.clone()],
        )
        .await
        .map_err(ise)?;
    let archive = |d: &Value| format!("VT, {}", Some(db::s(d, "dept_code")).filter(|x| !x.is_empty()).unwrap_or_else(|| org.clone()));
    let mut rows = vec![];
    for d in docs {
        let id = db::i(&d, "id");
        let can = svc.can_view_out(&u, id).await;
        let secret = is_secret(&d);
        let by = match db::s(&d, "sign_mode").as_str() {
            "tl" => "TL. GĐ – ",
            "kt" => "KT. GĐ – ",
            _ => "",
        };
        let note = joined(&[if db::s(&d, "status") != "issued" { "Đã cấp số, chưa phát hành" } else { "" }, urgency_label(&db::s(&d, "urgency")), secrecy_label(&db::s(&d, "secrecy"))]);
        rows.push(json!({
            "id": id, "symbol": d["symbol"], "issued_date": d["issued_date"], "number": d["number"], "series": d["series"],
            "type_summary": if secret && !can { MASK.to_string() } else { format!("{} – {}", type_name(&db::s(&d, "type_code")), db::s(&d, "summary")) },
            "signer": format!("{by}{}", db::s(&d, "signer_name")),
            "recipients": if secret && !can { String::new() } else { db::s(&d, "recipients") },
            "archive": archive(&d), "copies": d["copies"], "transfer_date": Some(day(&d, "issued_at")).filter(|x| !x.is_empty()),
            "sign": "", "note": note, "can_view": can,
        }));
    }
    // Số đã giữ chưa gắn văn bản đi nào: vẫn vào sổ để sổ không "thủng" số.
    let reserved = svc
        .all(
            "SELECT r.*, dp.code AS dept_code FROM doc_number_reservations r LEFT JOIN departments dp ON dp.id = r.dept_id \
             WHERE r.deleted_at IS NULL AND r.kind = 'out' AND r.status IN ('approved','used') AND r.number IS NOT NULL \
             AND NOT (COALESCE(r.used_kind, '') = 'out' AND r.used_id IS NOT NULL) AND COALESCE(r.expected_date, substr(r.decided_at, 1, 10)) BETWEEN ? AND ?",
            &p![from.clone(), to.clone()],
        )
        .await
        .map_err(ise)?;
    for x in reserved {
        let date = Some(day(&x, "expected_date")).filter(|v| !v.is_empty()).unwrap_or_else(|| day(&x, "decided_at"));
        // Phiếu giữ số của văn bản mật: cùng quy tắc xem với trang Cấp số (quyền `*` không thỏa).
        let hidden = is_secret(&x) && !super::numbers::can_see(&u, &x);
        rows.push(json!({
            "id": Value::Null, "res_id": x["id"], "symbol": x["symbol"], "issued_date": date, "number": x["number"], "series": x["series"],
            "type_summary": if hidden { MASK.to_string() } else { format!("{} – {}", type_name(&db::s(&x, "type_code")), db::s(&x, "summary")) },
            "signer": "", "recipients": "", "archive": archive(&x), "copies": "", "transfer_date": Value::Null, "sign": "",
            "note": if db::s(&x, "status") == "used" { "Số giữ trước, đã dùng" } else { "Số giữ trước, chưa có văn bản" }, "can_view": false,
        }));
    }
    // Theo năm → dãy (CHUNG, dãy riêng, MẬT) → số.
    rows.sort_by_key(|r| {
        let series = db::s(r, "series");
        let rank = match series.as_str() {
            "CHUNG" => 0,
            "MAT" => 2,
            _ => 1,
        };
        (day(r, "issued_date").chars().take(4).collect::<String>(), rank, series, db::i(r, "number"))
    });
    if super::csv::wanted(&q) {
        return super::csv::send("so-van-ban-di.csv", &[("Số, ký hiệu", "symbol"), ("Ngày tháng", "issued_date"), ("Tên loại và trích yếu", "type_summary"), ("Người ký", "signer"),
            ("Nơi nhận", "recipients"), ("Đơn vị nhận bản lưu", "archive"), ("Số lượng bản", "copies"), ("Ngày chuyển", "transfer_date"), ("Ký nhận", "sign"), ("Ghi chú", "note")], &rows);
    }
    reply(json!({ "from": from, "to": to, "rows": rows }))
}

pub(super) async fn tracking(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    require_books(&u)?;
    let (from, to) = period(&q)?;
    let today = today_str();
    let docs = svc
        .all(
            "SELECT i.*, o.symbol AS reply_symbol FROM doc_incoming i LEFT JOIN doc_outgoing o ON o.id = i.reply_outgoing_id \
             WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ? AND ? AND i.status IN ('processing','done') ORDER BY i.year, i.number",
            &p![from.clone(), to.clone()],
        )
        .await
        .map_err(ise)?;
    let mut rows = vec![];
    for d in docs {
        let id = db::i(&d, "id");
        let due = db::s(&d, "due_date");
        let done = db::s(&d, "status") == "done";
        let finished = day(&d, "completed_at");
        let progress = if done {
            let late = if !due.is_empty() && finished > due { " (trễ hạn)" } else { "" };
            format!("Đã giải quyết ngày {}{late}", fmt_d(&finished))
        } else {
            // % tiến độ lấy từ công việc liên kết gốc (source_type=doc_incoming, không phải sub-task) — khớp Node.
            let main = svc
                .one(
                    "SELECT progress FROM tasks WHERE source_type = 'doc_incoming' AND source_id = ? AND parent_id IS NULL AND deleted_at IS NULL ORDER BY id LIMIT 1",
                    &p![id],
                )
                .await
                .map_err(ise)?;
            let head = match main {
                Some(m) => format!("Đang giải quyết – {}%", db::i(&m, "progress")),
                None => "Đang giải quyết".to_string(),
            };
            format!("{head}{}", if !due.is_empty() && due < today { " – QUÁ HẠN" } else { "" })
        };
        let (work, _) = assignees(&svc, id).await?;
        let dated = Some(db::s(&d, "doc_date")).filter(|x| !x.is_empty()).map(|x| format!(" ngày {}", fmt_d(&x))).unwrap_or_default();
        let symbol = Some(db::s(&d, "symbol")).filter(|x| !x.is_empty()).unwrap_or_else(|| "—".into());
        rows.push(json!({
            "id": id, "number": d["number"], "year": d["year"],
            "doc_info": format!("{} số {symbol}{dated} của {}", type_name(&db::s(&d, "type_code")), db::s(&d, "issuer")),
            "recipients": work, "due_date": d["due_date"], "progress": progress, "reply_symbol": db::s(&d, "reply_symbol"),
            "note": secrecy_label(&db::s(&d, "secrecy")), "overdue": !done && !due.is_empty() && due < today,
        }));
    }
    if super::csv::wanted(&q) {
        return super::csv::send("so-theo-doi-van-ban-den.csv", &[("Số đến", "number"), ("Văn bản", "doc_info"), ("Đơn vị hoặc người nhận", "recipients"), ("Thời hạn giải quyết", "due_date"),
            ("Tiến độ", "progress"), ("Văn bản trả lời", "reply_symbol"), ("Ghi chú", "note")], &rows);
    }
    reply(json!({ "from": from, "to": to, "rows": rows }))
}

fn group<'a>(rows: impl Iterator<Item = &'a Value>, key: impl Fn(&Value) -> String) -> Vec<Value> {
    let mut m: Vec<(String, i64)> = vec![];
    for x in rows {
        let k = Some(key(x)).filter(|k| !k.is_empty()).unwrap_or_else(|| "(Chưa xác định)".into());
        match m.iter_mut().find(|e| e.0 == k) {
            Some(e) => e.1 += 1,
            None => m.push((k, 1)),
        }
    }
    m.sort_by_key(|e| std::cmp::Reverse(e.1));
    m.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect()
}

pub(super) async fn stats(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    require_books(&u)?;
    let (from, to) = period(&q)?;
    let today = today_str();
    let inc = svc
        .all(
            "SELECT i.*, d.name AS main_dept_name, ud.name AS main_user_dept FROM doc_incoming i LEFT JOIN departments d ON d.id = i.main_dept_id \
             LEFT JOIN users u ON u.id = i.main_user_id LEFT JOIN departments ud ON ud.id = u.department_id \
             WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ? AND ?",
            &p![from.clone(), to.clone()],
        )
        .await
        .map_err(ise)?;
    let out = svc
        .all(
            "SELECT o.*, d.name AS dept_name FROM doc_outgoing o LEFT JOIN departments d ON d.id = o.dept_id \
             WHERE o.deleted_at IS NULL AND o.status = 'issued' AND o.issued_date BETWEEN ? AND ?",
            &p![from.clone(), to.clone()],
        )
        .await
        .map_err(ise)?;
    let is_open = |x: &Value| OPEN.contains(&db::s(x, "status").as_str());
    let late = |x: &Value| !db::s(x, "due_date").is_empty() && day(x, "completed_at") > db::s(x, "due_date");
    let status_label = |x: &Value| {
        match db::s(x, "status").as_str() {
            "registered" => "Đã vào sổ",
            "pending_direction" => "Chờ chỉ đạo",
            "processing" => "Đang xử lý",
            "done" => "Đã xử lý",
            "archived" => "Lưu",
            _ => "",
        }
        .to_string()
    };
    let mut overdue_list = svc
        .all(
            "SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.secrecy, i.due_date, i.status, mu.full_name AS main_user_name, md.name AS main_dept_name, \
             CAST(julianday(?) - julianday(i.due_date) AS INTEGER) AS days FROM doc_incoming i LEFT JOIN users mu ON mu.id = i.main_user_id \
             LEFT JOIN departments md ON md.id = i.main_dept_id WHERE i.deleted_at IS NULL AND i.status IN ('registered','pending_direction','processing') \
             AND i.due_date < ? ORDER BY i.due_date LIMIT 300",
            &p![today.clone(), today.clone()],
        )
        .await
        .map_err(ise)?;
    for x in &mut overdue_list {
        if is_secret(x) && !svc.can_view_in(&u, db::i(x, "id")).await {
            x["summary"] = json!(MASK);
        }
    }
    let pending = svc.num("SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('reviewing','signing','signed')", &[]).await.map_err(ise)?;
    let mut by_issuer = group(inc.iter(), |x| db::s(x, "issuer"));
    by_issuer.truncate(10);
    let incoming = json!({
        "total": inc.len(),
        "open": inc.iter().filter(|x| is_open(x)).count(),
        "done": inc.iter().filter(|x| db::s(x, "status") == "done").count(),
        "done_late": inc.iter().filter(|x| db::s(x, "status") == "done" && late(x)).count(),
        "archived": inc.iter().filter(|x| db::s(x, "status") == "archived").count(),
        "overdue": inc.iter().filter(|x| is_open(x) && !db::s(x, "due_date").is_empty() && db::s(x, "due_date") < today).count(),
        "by_type": group(inc.iter(), |x| type_name(&db::s(x, "type_code")).to_string()),
        "by_status": group(inc.iter(), status_label),
        "by_dept": group(inc.iter().filter(|x| db::id_of(x, "main_user_id").is_some()), |x| Some(db::s(x, "main_dept_name")).filter(|v| !v.is_empty()).unwrap_or_else(|| db::s(x, "main_user_dept"))),
        "by_urgency": group(inc.iter(), |x| Some(urgency_label(&db::s(x, "urgency"))).filter(|v| !v.is_empty()).unwrap_or("Thường").to_string()),
        "by_issuer": by_issuer,
    });
    let tl_code = svc.ma_phong_tl().await;
    let outgoing = json!({
        "total": out.len(),
        "by_type": group(out.iter(), |x| type_name(&db::s(x, "type_code")).to_string()),
        "by_dept": group(out.iter(), |x| db::s(x, "dept_name")),
        "by_sign": group(out.iter(), |x| {
            let mode = db::s(x, "sign_mode");
            super::meta::sign_label(if mode == "kt" || mode == "tl" { &mode } else { "gd" }, &tl_code)
        }),
        "pending": pending,
    });
    reply(json!({ "from": from, "to": to, "incoming": incoming, "outgoing": outgoing, "overdue_list": overdue_list }))
}

async fn current_settings(svc: &DocsService) -> Value {
    let tl = svc.setting("docs.tl_dept_code").await.and_then(|v| v.as_str().map(str::to_string)).unwrap_or_else(|| platform_core::cau_hinh::MA_PHONG_TL_MAC_DINH.into());
    json!({
        "orgCode": svc.org_code().await, "tlDeptCode": tl,
        "separateSeries": svc.setting("docs.separate_series").await.unwrap_or_else(|| json!([])),
        "secretSeries": svc.setting("docs.secret_series").await != Some(Value::Bool(false)),
        "dueDays": svc.setting("docs.due_days").await.and_then(|v| v.as_i64()).filter(|x| *x > 0).unwrap_or(7),
    })
}
pub(super) async fn settings_get(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let mut out = current_settings(&svc).await;
    out["can_edit"] = json!(u.can("admin.settings.manage"));
    reply(out)
}
pub(super) async fn settings_put(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    if !u.can("admin.settings.manage") {
        return Err(deny("Chỉ quản trị hệ thống được đổi cấu hình văn bản"));
    }
    let mut set: Vec<(&str, Value)> = vec![];
    if let Some(v) = text(&b, "orgCode", 20) {
        let v = v.to_uppercase();
        if v.chars().count() < 2 || !v.chars().all(|c| c.is_ascii_alphanumeric() || c == 'Đ') {
            return Err(bad("Ký hiệu cơ quan không hợp lệ"));
        }
        set.push(("docs.org_code", json!(v)));
    }
    if let Some(v) = text(&b, "tlDeptCode", 20) {
        set.push(("docs.tl_dept_code", json!(v)));
    }
    if let Some(a) = b.get("separateSeries").and_then(Value::as_array) {
        let codes: Vec<&str> = a.iter().filter_map(Value::as_str).filter(|c| type_of(c).is_some_and(|t| !t.4)).collect();
        set.push(("docs.separate_series", json!(codes)));
    }
    if let Some(v) = b.get("secretSeries").and_then(Value::as_bool) {
        set.push(("docs.secret_series", json!(v)));
    }
    if let Some(v) = b.get("dueDays") {
        let n = v.as_i64().filter(|x| (1..=60).contains(x)).ok_or_else(|| bad("Số ngày làm việc xử lý không hợp lệ"))?;
        set.push(("docs.due_days", json!(n)));
    }
    for (key, v) in set {
        svc.one(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by RETURNING key",
            &p![key, v.to_string(), now_str(), u.id],
        )
        .await
        .map_err(ise)?;
    }
    svc.audit(u.id, "docs.settings", "settings", 0, "Cập nhật cấu hình văn bản").await;
    reply(current_settings(&svc).await)
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{incoming, outgoing, settings_get, settings_put, stats, tracking};
}
