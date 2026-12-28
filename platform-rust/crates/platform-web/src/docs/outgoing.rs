//! VĂN BẢN ĐI — khớp `server/modules/docs/routes-outgoing.js`.
//!
//! Trình cần tệp dự thảo; phát hành BẮT BUỘC có bản đã ký (`files.entity = 'doc_outgoing_signed'`).
//! CHƯA port: gắn tệp qua `file_ids` (module tệp của Nền), thông báo, CSV.

use super::db::{self, p, P};
use super::numbers;
use super::*;
use crate::auth::{forbid_unless, AuthUser};
use axum::extract::{Path, Query, State};
use axum::routing::{get, post};
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/outgoing", get(list).post(create))
        .route("/api/docs/outgoing/counts", get(counts))
        .route("/api/docs/outgoing/options", get(options))
        .route("/api/docs/outgoing/preview-symbol", get(preview_symbol))
        .route("/api/docs/outgoing/{id}", get(detail).put(update_doc).delete(remove))
        .route("/api/docs/outgoing/{id}/submit", post(submit))
        .route("/api/docs/outgoing/{id}/withdraw", post(withdraw))
        .route("/api/docs/outgoing/{id}/review", post(review))
        .route("/api/docs/outgoing/{id}/sign", post(sign))
        .route("/api/docs/outgoing/{id}/return", post(give_back))
        .route("/api/docs/outgoing/{id}/number", post(number))
        .route("/api/docs/outgoing/{id}/issue", post(issue))
        .route("/api/docs/outgoing/{id}/versions", get(versions))
        .route("/api/docs/outgoing/{id}/amend", post(amend))
}

fn is_secret(d: &Value) -> bool {
    !matches!(db::s(d, "secrecy").as_str(), "" | "normal")
}
fn editable(d: &Value) -> bool {
    matches!(db::s(d, "status").as_str(), "draft" | "returned")
}
fn rec_of(d: &Value) -> Value {
    json!({ "kind": "out", "type_code": d["type_code"], "dept_id": d["dept_id"], "secrecy": d["secrecy"] })
}

fn filtered(svc: &DocsService, u: &User, q: &HashMap<String, String>) -> Visible {
    let vis = svc.out_visible(u);
    let mut wh = vec!["o.deleted_at IS NULL".to_string(), vis.sql];
    let mut ps = vis.ps;
    let get = |k: &str| q.get(k).map(String::as_str).filter(|v| !v.is_empty());
    let id = P::I(u.id);
    match get("scope") {
        Some("mine") => {
            wh.push("(o.drafter_id = ? OR o.created_by = ?)".into());
            ps.extend([id.clone(), id]);
        }
        Some("review") => {
            wh.push("o.status = 'reviewing' AND o.reviewer_id = ?".into());
            ps.push(id);
        }
        Some("sign") => {
            wh.push("o.status = 'signing' AND o.signer_id = ?".into());
            ps.push(id);
        }
        Some("todo") => {
            wh.push("((o.status = 'reviewing' AND o.reviewer_id = ?) OR (o.status = 'signing' AND o.signer_id = ?) OR (o.status = 'returned' AND o.drafter_id = ?))".into());
            ps.extend([id.clone(), id.clone(), id]);
        }
        Some("issue") => {
            wh.push("o.status = 'signed'".into());
            if !u.can(PERM_OUT_ISSUE) {
                wh.push("0".into());
            }
        }
        Some("received") => {
            wh.push("o.status = 'issued' AND EXISTS (SELECT 1 FROM doc_outgoing_recipients rr WHERE rr.doc_id = o.id AND (rr.user_id = ? OR rr.dept_id = ?))".into());
            ps.extend([id, P::I(u.department_id.unwrap_or(0))]);
        }
        _ => {}
    }
    if let Some(y) = get("year") {
        wh.push("COALESCE(o.year, CAST(substr(o.created_at, 1, 4) AS INTEGER)) = ?".into());
        ps.push(P::I(y.parse().unwrap_or(0)));
    }
    match get("status") {
        Some("open") => wh.push("o.status IN ('draft','reviewing','signing','signed','returned')".into()),
        Some(s) => {
            wh.push("o.status = ?".into());
            ps.push(P::from(s));
        }
        None => {}
    }
    for (key, cond) in [
        ("type_code", "o.type_code = ?"),
        ("dept_id", "o.dept_id = ?"),
        ("from", "o.issued_date >= ?"),
        ("to", "o.issued_date <= ?"),
        ("series", "o.series = ?"),
        ("signer_id", "o.signer_id = ?"),
    ] {
        if let Some(v) = get(key) {
            wh.push(cond.into());
            ps.push(P::from(v));
        }
    }
    match get("secrecy") {
        Some("secret") => wh.push("o.secrecy <> 'normal'".into()),
        Some(s) if SECRECY.contains(&s) => {
            wh.push("o.secrecy = ?".into());
            ps.push(P::from(s));
        }
        _ => {}
    }
    if let Some(v) = get("q") {
        for w in unaccent(v).split_whitespace().take(8) {
            wh.push("o.search_text LIKE ?".into());
            ps.push(P::S(format!("%{w}%")));
        }
    }
    super::ext::list_filters("out", "o", q, &mut wh, &mut ps);
    Visible { sql: wh.join(" AND "), ps }
}

const LIST_SQL: &str = "SELECT o.*, dr.full_name AS drafter_name, rv.full_name AS reviewer_name, sg.full_name AS signer_name, \
    dp.name AS dept_name, dp.code AS dept_code, ib.full_name AS issued_by_name, \
    (SELECT group_concat(tg.name, '|') FROM doc_tag_links tl JOIN doc_tags tg ON tg.id = tl.tag_id AND tg.deleted_at IS NULL WHERE tl.doc_kind = 'out' AND tl.doc_id = o.id) AS tag_names \
    FROM doc_outgoing o LEFT JOIN users dr ON dr.id = o.drafter_id LEFT JOIN users rv ON rv.id = o.reviewer_id \
    LEFT JOIN users sg ON sg.id = o.signer_id LEFT JOIN departments dp ON dp.id = o.dept_id LEFT JOIN users ib ON ib.id = o.issued_by WHERE ";

/// `LIST_SQL` kèm `reply_to_label` (số đến của văn bản được trả lời): chỉ lộ khi người xem được xem văn bản đến đó.
/// Tham số trả về phải đứng TRƯỚC tham số của mệnh đề WHERE.
fn list_sql(svc: &DocsService, u: &User) -> (String, Vec<P>) {
    let vi = svc.in_visible(u);
    let label = format!(
        "CASE WHEN o.reply_to_incoming_id IS NULL THEN NULL ELSE COALESCE((SELECT i.number || '/' || i.year FROM doc_incoming i \
         WHERE i.id = o.reply_to_incoming_id AND i.deleted_at IS NULL AND {}), '{NO_VIEW}') END AS reply_to_label",
        vi.sql
    );
    (LIST_SQL.replacen(" FROM doc_outgoing o ", &format!(", {label} FROM doc_outgoing o "), 1), vi.ps)
}

/// Trích yếu văn bản mật không đi ra khỏi hệ thống qua tệp xuất (khớp Node).
fn mask_export(mut d: Value) -> Value {
    if !matches!(db::s(&d, "secrecy").as_str(), "" | "normal") {
        d["summary"] = json!("(Văn bản mật)");
    }
    d
}
fn decorate(mut d: Value) -> Value {
    let t = type_of(&db::s(&d, "type_code"));
    if let Some(o) = d.as_object_mut() {
        o.insert("type_name".into(), json!(t.map_or("", |t| t.1)));
        o.insert("type_abbr".into(), json!(t.map_or("", |t| t.2)));
        o.remove("search_text");
    }
    let custom = super::ext::custom_of(&d);
    let validity = super::ext::validity_of("out", &d);
    let tags: Vec<String> = db::s(&d, "tag_names").split('|').filter(|x| !x.is_empty()).map(str::to_string).collect();
    if let Some(o) = d.as_object_mut() {
        o.insert("tags".into(), json!(tags));
        o.insert("custom".into(), custom);
        o.insert("validity".into(), json!(validity));
        o.remove("tag_names");
        o.remove("custom_json");
    }
    d
}

pub(super) async fn list(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let f = filtered(&svc, &u, &q);
    let limit = q.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v > 0).unwrap_or(1000).min(5000);
    let (sql, mut ps) = list_sql(&svc, &u);
    ps.extend(f.ps.iter().cloned());
    let rows = svc
        .all(
            &format!(
                "{sql}{} ORDER BY CASE o.status WHEN 'issued' THEN 1 ELSE 0 END, COALESCE(o.issued_date, '9999') DESC, o.year DESC, o.number DESC, o.id DESC LIMIT {limit}",
                f.sql
            ),
            &ps,
        )
        .await
        .map_err(ise)?;
    if super::csv::wanted(&q) {
        let rows: Vec<Value> = rows.into_iter().map(decorate).map(mask_export).collect();
        return super::csv::send("van-ban-di.csv", &[("Số, ký hiệu", "symbol"), ("Ngày ban hành", "issued_date"), ("Loại", "type_name"), ("Trích yếu", "summary"),
            ("Phòng soạn thảo", "dept_name"), ("Người soạn", "drafter_name"), ("Người ký", "signer_name"), ("Nơi nhận", "recipients"), ("Trạng thái", "status")], &rows);
    }
    reply(json!(rows.into_iter().map(decorate).collect::<Vec<_>>()))
}

pub(super) async fn counts(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let mut out = serde_json::Map::new();
    for scope in ["todo", "mine", "review", "sign", "issue", "received"] {
        let mut q = HashMap::from([("scope".to_string(), scope.to_string())]);
        if scope == "mine" {
            q.insert("status".into(), "open".into());
        }
        let f = filtered(&svc, &u, &q);
        let n = svc.num(&format!("SELECT COUNT(*) FROM doc_outgoing o WHERE {}", f.sql), &f.ps).await.map_err(ise)?;
        out.insert(scope.into(), json!(n));
    }
    reply(Value::Object(out))
}

pub(super) async fn options(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let vis = svc.out_visible(&u);
    let rows = svc
        .all(
            &format!(
                "SELECT o.id, o.symbol, o.summary, o.secrecy, o.issued_date FROM doc_outgoing o WHERE o.deleted_at IS NULL AND o.status = 'issued' AND {} \
                 ORDER BY o.issued_date DESC, o.id DESC LIMIT 400",
                vis.sql
            ),
            &vis.ps,
        )
        .await
        .map_err(ise)?;
    let out: Vec<Value> = rows
        .iter()
        .map(|o| {
            let mut label = format!("{} ngày {}", db::s(o, "symbol"), fmt_d(&db::s(o, "issued_date")));
            if !is_secret(o) {
                label.push_str(&format!(" – {}", db::s(o, "summary").chars().take(90).collect::<String>()));
            }
            json!({ "id": o["id"], "label": label })
        })
        .collect();
    reply(json!(out))
}

pub(super) async fn preview_symbol(State(svc): Svc, AuthUser(_u): AuthUser, Query(q): Qs) -> Res {
    let type_code = q.get("type_code").cloned().unwrap_or_else(|| "CV".into());
    if type_of(&type_code).is_none() {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let rec = json!({ "kind": "out", "type_code": type_code, "secrecy": q.get("secrecy").cloned().unwrap_or_else(|| "normal".into()),
                      "dept_id": q.get("dept_id").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0) });
    let cfg = numbers::config(&svc).await;
    let mut conn = svc.pg.acquire().await.map_err(ise)?;
    let (series, next, symbol) = numbers::next_free(&mut conn, &cfg, &rec, this_year()).await.map_err(ise)?;
    reply(json!({ "series": series, "next": next, "symbol": symbol }))
}

pub(super) async fn refresh_search(svc: &DocsService, id: i64) {
    let Ok(Some(d)) = svc.get_out(id).await else { return };
    let parts = [
        db::s(&d, "symbol"),
        db::s(&d, "number"),
        db::s(&d, "summary"),
        type_name(&db::s(&d, "type_code")).to_string(),
        db::s(&d, "recipients"),
        db::s(&d, "note"),
        super::ext::extra_search(svc, "out", &d).await,
    ];
    let joined = parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" | ");
    let _ = svc.one("UPDATE doc_outgoing SET search_text = ? WHERE id = ? RETURNING id", &p![unaccent(&joined), id]).await;
}

pub(super) async fn recipients(svc: &DocsService, id: i64) -> Result<(Vec<i64>, Vec<i64>), Response> {
    let rows = svc.all("SELECT user_id, dept_id FROM doc_outgoing_recipients WHERE doc_id = ?", &p![id]).await.map_err(ise)?;
    let pick = |k: &str| {
        let mut v: Vec<i64> = rows.iter().filter_map(|r| db::id_of(r, k)).collect();
        v.sort_unstable();
        v
    };
    Ok((pick("user_id"), pick("dept_id")))
}
pub(super) async fn set_recipients(c: &mut sqlx::SqliteConnection, id: i64, users: &[i64], depts: &[i64]) -> Result<(), sqlx::Error> {
    db::exec(c, "DELETE FROM doc_outgoing_recipients WHERE doc_id = ?", &p![id]).await?;
    for x in users {
        db::exec(c, "INSERT INTO doc_outgoing_recipients (doc_id, user_id) VALUES (?, ?)", &p![id, *x]).await?;
    }
    for x in depts {
        db::exec(c, "INSERT INTO doc_outgoing_recipients (doc_id, dept_id) VALUES (?, ?)", &p![id, *x]).await?;
    }
    Ok(())
}

/// Người ký nháy: mặc định trưởng phòng soạn thảo; bỏ nếu trùng người soạn / người ký.
pub(super) async fn norm_reviewer(svc: &DocsService, requested: Option<&Value>, dept_id: i64, drafter: i64, signer: i64) -> Result<Option<i64>, Response> {
    let rv = match requested {
        None => svc.dept_head(dept_id).await,
        Some(v) => v.as_i64().filter(|x| *x > 0),
    };
    let rv = rv.filter(|r| *r != drafter && *r != signer);
    if let Some(r) = rv {
        if !svc.active_user(r).await {
            return Err(bad("Người ký nháy không hợp lệ"));
        }
    }
    Ok(rv)
}
pub(super) async fn check_reply(svc: &DocsService, u: &User, id: Option<i64>) -> Result<(), Response> {
    match id {
        Some(i) if !svc.can_view_in(u, i).await => Err(bad("Văn bản đến được trả lời không hợp lệ")),
        _ => Ok(()),
    }
}
/// `reply_to` của chi tiết văn bản đi (hàm thuần). Người KHÔNG được xem văn bản đến đó chỉ biết "có trả lời một
/// văn bản đến": không số đến, ký hiệu, cơ quan ban hành, trích yếu. Khớp `routes-outgoing.js`.
fn reply_to_json(x: &Value, can_view: bool) -> Value {
    if !can_view {
        return json!({ "id": x["id"], "can_view": false });
    }
    json!({ "id": x["id"], "number": x["number"], "year": x["year"], "symbol": x["symbol"], "issuer": x["issuer"],
            "summary": if is_secret(x) { Value::Null } else { x["summary"].clone() }, "can_view": true })
}
fn copies(b: &Value) -> Option<i64> {
    b.get("copies").and_then(Value::as_i64).filter(|x| (1..=100_000).contains(x))
}

pub(super) async fn create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let type_code = need(&b, "type_code", 10, "loại văn bản")?;
    let summary = need(&b, "summary", 3000, "trích yếu")?;
    let dept_id = db::id_of(&b, "dept_id").ok_or_else(|| bad("Thiếu phòng soạn thảo"))?;
    let signer = db::id_of(&b, "signer_id").ok_or_else(|| bad("Thiếu người ký"))?;
    let mode = one_of(&b, "sign_mode", SIGN_MODE, "Hình thức ký")?.ok_or_else(|| bad("Thiếu hình thức ký"))?;
    if svc.dept(dept_id).await.is_none() {
        return Err(bad("Phòng soạn thảo không hợp lệ"));
    }
    svc.check_signer(&type_code, &mode, signer).await?;
    let reply_in = db::id_of(&b, "reply_to_incoming_id");
    check_reply(&svc, &u, reply_in).await?;
    let reviewer = norm_reviewer(&svc, b.get("reviewer_id"), dept_id, u.id, signer).await?;
    let urgency = one_of(&b, "urgency", URGENCY, "Độ khẩn")?.unwrap_or_else(|| "normal".into());
    let secrecy = one_of(&b, "secrecy", SECRECY, "Độ mật")?.unwrap_or_else(|| "normal".into());
    let effective = date(&b, "effective_date", "Ngày có hiệu lực")?;
    let expiry = date(&b, "expiry_date", "Ngày hết hiệu lực")?;
    if matches!((&effective, &expiry), (Some(a), Some(z)) if z <= a) {
        return Err(bad("Ngày hết hiệu lực phải sau ngày có hiệu lực"));
    }
    let secret_until = if secrecy != "normal" { date(&b, "secret_until", "Thời hạn bảo vệ bí mật")? } else { None };
    let marks = if secrecy != "normal" { super::ext::norm_marks(&b) } else { None };
    let custom = super::ext::norm_custom(&svc, "out", &type_code, b.get("custom").filter(|v| !v.is_null()).unwrap_or(&json!({})), &json!({})).await?;
    let tag_ids = ids(&b, "tag_ids");
    let res_id = db::id_of(&b, "reservation_id");
    let t = now_str();
    let mut cols: Vec<(&str, P)> = vec![
        ("type_code", type_code.clone().into()),
        ("summary", summary.clone().into()),
        ("dept_id", dept_id.into()),
        ("drafter_id", u.id.into()),
        ("reviewer_id", reviewer.into()),
        ("signer_id", signer.into()),
        ("sign_mode", mode.into()),
        ("recipients", text(&b, "recipients", 5000).into()),
        ("copies", copies(&b).into()),
        ("urgency", urgency.into()),
        ("secrecy", secrecy.clone().into()),
        ("reply_to_incoming_id", reply_in.into()),
        ("note", text(&b, "note", 3000).into()),
        ("effective_date", effective.into()),
        ("expiry_date", expiry.into()),
        ("secret_until", secret_until.into()),
        ("secret_marks", marks.into()),
        ("custom_json", super::ext::stored_custom(&custom).into()),
        ("status", "draft".into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ];
    let mut tx = svc.begin().await?;
    let mut reserved_symbol = String::new();
    if let Some(r) = res_id {
        let doc = json!({ "type_code": type_code, "dept_id": dept_id, "secrecy": secrecy });
        let x = numbers::reservation_for_doc(&mut tx, &u, r, "out", &doc).await?;
        reserved_symbol = db::s(&x, "symbol");
        for k in ["year", "series", "number", "symbol"] {
            cols.push((k, P::from(&x[k])));
        }
        cols.extend([("reservation_id", r.into()), ("numbered_by", P::from(&x["decided_by"])), ("numbered_at", P::from(&x["decided_at"]))]);
    }
    let id = db::insert(&mut tx, "doc_outgoing", cols).await.map_err(ise)?;
    if let Some(r) = res_id {
        numbers::mark_used(&mut tx, r, "out", id).await.map_err(ise)?;
    }
    set_recipients(&mut tx, id, &ids(&b, "internal_user_ids"), &ids(&b, "internal_dept_ids")).await.map_err(ise)?;
    super::ext::set_tags(&mut tx, "out", id, &tag_ids).await.map_err(ise)?;
    let tail = if reserved_symbol.is_empty() { String::new() } else { format!(" từ số đã giữ {reserved_symbol}") };
    hist_on(&mut tx, "out", id, u.id, "create", &format!("tạo dự thảo{tail}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    // Gắn tệp dự thảo đã tải lên; văn bản mật thì chuyển ngay sang thực thể `*_mat` (khớp Node).
    svc.attach_files(u.id, &b, "doc_outgoing", id).await;
    svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &secrecy).await;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_outgoing.create", "doc_outgoing", id, "Tạo dự thảo văn bản đi").await;
    // "Lưu & trình ký": lỗi bước trình không làm mất dự thảo đã lưu (khớp Node).
    let mut out = json!({ "id": id, "status": "draft", "submit_error": Value::Null });
    if b.get("submit").and_then(Value::as_bool) == Some(true) {
        match submit(State(svc.clone()), AuthUser(u.clone()), h, Path(id)).await {
            Ok(_) => {
                let d = svc.load_out(&u, id).await?;
                out["status"] = json!(db::s(&d, "status"));
            }
            Err(r) => {
                let bytes = axum::body::to_bytes(r.into_body(), 64 * 1024).await.unwrap_or_default();
                out["submit_error"] = serde_json::from_slice::<Value>(&bytes).map(|v| v["error"].clone()).unwrap_or(Value::Null);
            }
        }
    }
    reply(out)
}

pub(super) async fn detail(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let d = svc.load_out(&u, id).await?;
    svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    let (sql, mut ps) = list_sql(&svc, &u);
    ps.push(P::I(id));
    let row = svc.one(&format!("{sql} o.id = ?"), &ps).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đi"))?;
    let mut full = decorate(row);
    let (ru, rd) = recipients(&svc, id).await?;
    full["internal_user_ids"] = json!(ru);
    full["internal_dept_ids"] = json!(rd);
    if let Some(i) = db::id_of(&d, "reply_to_incoming_id") {
        if let Some(x) = svc.get_in(i).await.map_err(ise)? {
            full["reply_to"] = reply_to_json(&x, svc.can_view_in(&u, i).await);
        }
    }
    full["secret_marks"] = json!(super::ext::marks_of(&d));
    full["signed_count"] = json!(svc.count_files("doc_outgoing_signed", id).await);
    full["draft_count"] = json!(svc.count_files("doc_outgoing", id).await);
    full["history"] = json!(svc.history("out", id).await);
    full["versions"] = json!(version_list(&svc, id).await?);
    let drafter = DocsService::is_drafter(&u, &d);
    let issue = u.can(PERM_OUT_ISSUE);
    let status = db::s(&d, "status");
    let is_reviewer = db::id_of(&d, "reviewer_id") == Some(u.id);
    let is_signer = db::id_of(&d, "signer_id") == Some(u.id);
    let edit_draft = drafter && editable(&d);
    let has_no = db::id_of(&d, "number").is_some();
    let dated = !db::s(&d, "issued_date").is_empty();
    full["perm"] = json!({
        "amend": status == "issued" && issue,
        "edit": edit_draft || (issue && status == "signed"),
        "edit_full": edit_draft,
        "remove": edit_draft && (!has_no || (db::id_of(&d, "reservation_id").is_some() && !dated)),
        "submit": edit_draft,
        "withdraw": drafter && matches!(status.as_str(), "reviewing" | "signing"),
        "review": status == "reviewing" && is_reviewer,
        "sign": status == "signing" && is_signer,
        "return_back": (status == "reviewing" && is_reviewer) || (status == "signing" && is_signer) || (status == "signed" && issue),
        "number": status == "signed" && issue && (!has_no || !dated),
        "issue": status == "signed" && issue,
        "upload_draft": edit_draft || is_reviewer || is_signer,
        "upload_signed": (matches!(status.as_str(), "signing" | "signed") && is_signer) || (matches!(status.as_str(), "signed" | "issued") && issue),
    });
    reply(full)
}

fn type_code_of(b: &Value, d: &Value) -> String {
    text(b, "type_code", 10).unwrap_or_else(|| db::s(d, "type_code"))
}

pub(super) async fn update_doc(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    let has = |k: &str| b.get(k).is_some();
    let drafter = DocsService::is_drafter(&u, &d);
    let status = db::s(&d, "status");
    let mut set: Vec<(&str, P)> = vec![];
    if drafter && editable(&d) {
        let type_code = text(&b, "type_code", 10).unwrap_or_else(|| db::s(&d, "type_code"));
        let mode = one_of(&b, "sign_mode", SIGN_MODE, "Hình thức ký")?.unwrap_or_else(|| db::s(&d, "sign_mode"));
        let signer = db::id_of(&b, "signer_id").unwrap_or_else(|| db::i(&d, "signer_id"));
        let dept_id = db::id_of(&b, "dept_id").unwrap_or_else(|| db::i(&d, "dept_id"));
        let secrecy = one_of(&b, "secrecy", SECRECY, "Độ mật")?.unwrap_or_else(|| db::s(&d, "secrecy"));
        if has("dept_id") && svc.dept(dept_id).await.is_none() {
            return Err(bad("Phòng soạn thảo không hợp lệ"));
        }
        svc.check_signer(&type_code, &mode, signer).await?;
        if db::id_of(&d, "number").is_some() {
            let cfg = numbers::config(&svc).await;
            if type_code != db::s(&d, "type_code") || dept_id != db::i(&d, "dept_id") || numbers::series_for(&cfg, &secrecy, &type_code) != db::s(&d, "series") {
                return Err(bad(format!("Văn bản đã có số giữ trước {} — không đổi loại, đơn vị soạn hoặc dãy số được", db::s(&d, "symbol"))));
            }
        }
        if has("reviewer_id") || has("dept_id") || has("signer_id") {
            let requested = b.get("reviewer_id").or_else(|| d.get("reviewer_id"));
            let rv = norm_reviewer(&svc, requested, dept_id, db::i(&d, "drafter_id"), signer).await?;
            set.push(("reviewer_id", rv.into()));
        }
        for (k, v) in [("type_code", P::from(type_code)), ("sign_mode", mode.into()), ("signer_id", signer.into()), ("dept_id", dept_id.into())] {
            if has(k) {
                set.push((k, v));
            }
        }
        if has("secrecy") {
            if secrecy == "normal" {
                set.extend([("secret_until", P::N), ("secret_marks", P::N)]);
            }
            set.push(("secrecy", secrecy.clone().into()));
        }
        if secrecy != "normal" {
            if let Some(m) = super::ext::norm_marks(&b) {
                set.push(("secret_marks", m.into()));
            }
            if has("secret_until") {
                set.push(("secret_until", date(&b, "secret_until", "Thời hạn bảo vệ bí mật")?.into()));
            }
        }
        if let Some(input) = b.get("custom") {
            let out = super::ext::norm_custom(&svc, "out", &type_code_of(&b, &d), input, &super::ext::custom_of(&d)).await?;
            set.push(("custom_json", super::ext::stored_custom(&out).into()));
        }
        if has("summary") {
            set.push(("summary", need(&b, "summary", 3000, "trích yếu")?.into()));
        }
        if let Some(v) = one_of(&b, "urgency", URGENCY, "Độ khẩn")? {
            set.push(("urgency", v.into()));
        }
        if has("reply_to_incoming_id") {
            let r = db::id_of(&b, "reply_to_incoming_id");
            check_reply(&svc, &u, r).await?;
            set.push(("reply_to_incoming_id", r.into()));
        }
        for (k, label) in [("effective_date", "Ngày có hiệu lực"), ("expiry_date", "Ngày hết hiệu lực")] {
            if has(k) {
                set.push((k, date(&b, k, label)?.into()));
            }
        }
    } else if u.can(PERM_OUT_ISSUE) && status == "signed" {
        // Văn thư chỉ sửa nơi nhận, số bản, ghi chú.
    } else if status == "issued" {
        return Err(deny("Văn bản đã phát hành — dùng chức năng “Sửa sau ban hành” (bắt buộc nhập lý do)"));
    } else {
        return Err(deny("Chỉ người soạn được sửa dự thảo (khi chưa trình hoặc bị trả lại)"));
    }
    if has("recipients") {
        set.push(("recipients", text(&b, "recipients", 5000).into()));
    }
    if has("copies") {
        set.push(("copies", copies(&b).into()));
    }
    if has("note") {
        set.push(("note", text(&b, "note", 3000).into()));
    }
    let changed: Vec<&str> = set.iter().map(|(k, _)| *k).collect();
    set.push(("updated_at", now_str().into()));
    let (cu, cd) = recipients(&svc, id).await?;
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_outgoing", id, set).await.map_err(ise)?;
    // Đến được đây là người soạn (dự thảo) hoặc văn thư → được gắn nhãn (khớp Node).
    if b.get("tag_ids").is_some() {
        super::ext::set_tags(&mut tx, "out", id, &ids(&b, "tag_ids")).await.map_err(ise)?;
    }
    if has("internal_user_ids") || has("internal_dept_ids") {
        let nu = if has("internal_user_ids") { ids(&b, "internal_user_ids") } else { cu };
        let nd = if has("internal_dept_ids") { ids(&b, "internal_dept_ids") } else { cd };
        set_recipients(&mut tx, id, &nu, &nd).await.map_err(ise)?;
    }
    let what = if changed.is_empty() { "nơi nhận nội bộ".to_string() } else { format!("({})", changed.join(", ")) };
    hist_on(&mut tx, "out", id, u.id, "update", &format!("sửa {what}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_outgoing.update", "doc_outgoing", id, "Sửa văn bản đi").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    let res_id = db::id_of(&d, "reservation_id").filter(|_| db::s(&d, "issued_date").is_empty());
    if !DocsService::is_drafter(&u, &d) || !editable(&d) || (db::id_of(&d, "number").is_some() && res_id.is_none()) {
        return Err(deny("Chỉ người soạn được xóa dự thảo chưa cấp số"));
    }
    if svc.signing_pending("out", id).await.map_err(ise)? {
        return Err(bad(SIGNING_LOCKED));
    }
    let mut set: Vec<(&str, P)> = vec![("deleted_at", now_str().into())];
    if res_id.is_some() {
        set.extend([("number", P::N), ("symbol", P::N), ("series", P::N)]);
    }
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_outgoing", id, set).await.map_err(ise)?;
    if let Some(r) = res_id {
        numbers::release(&mut tx, r).await.map_err(ise)?;
    }
    hist_on(&mut tx, "out", id, u.id, "delete", "xóa dự thảo").await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_outgoing.delete", "doc_outgoing", id, "Xóa dự thảo văn bản đi").await;
    reply(json!({ "ok": true }))
}

/// Chuyển trạng thái có điều kiện (chống hai người bấm cùng lúc) + lịch sử.
pub(super) async fn transition(svc: &DocsService, u: &User, d: &Value, mut set: Vec<(&str, P)>, action: &str, msg: &str) -> Result<(), Response> {
    let id = db::i(d, "id");
    set.push(("updated_at", now_str().into()));
    let mut tx = svc.begin().await?;
    if db::num(&mut tx, "SELECT COUNT(*) FROM doc_outgoing WHERE id = ? AND status = ? AND deleted_at IS NULL", &p![id, db::s(d, "status")])
        .await
        .map_err(ise)?
        == 0
    {
        return Err(bad("Văn bản vừa được người khác xử lý, hãy tải lại"));
    }
    db::update(&mut tx, "doc_outgoing", id, set).await.map_err(ise)?;
    hist_on(&mut tx, "out", id, u.id, action, msg).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, &format!("doc_outgoing.{action}"), "doc_outgoing", id, msg).await;
    Ok(())
}

pub(super) async fn submit(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    if !DocsService::is_drafter(&u, &d) {
        return Err(deny("Chỉ người soạn được trình"));
    }
    if !editable(&d) {
        return Err(bad("Văn bản đã được trình"));
    }
    svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    svc.check_signer(&db::s(&d, "type_code"), &db::s(&d, "sign_mode"), db::i(&d, "signer_id")).await?;
    if svc.count_files("doc_outgoing", id).await == 0 {
        return Err(bad("Cần đính kèm tệp dự thảo trước khi trình"));
    }
    let reviewer = db::id_of(&d, "reviewer_id");
    let to = if reviewer.is_some() { "reviewing" } else { "signing" };
    let who = svc.name_of(reviewer.unwrap_or_else(|| db::i(&d, "signer_id"))).await;
    let msg = if reviewer.is_some() { format!("trình {who} ký nháy") } else { format!("trình {who} ký") };
    let set = vec![("status", to.into()), ("submitted_at", now_str().into()), ("return_reason", P::N), ("returned_at", P::N)];
    transition(&svc, &u, &d, set, "submit", &msg).await?;
    reply(json!({ "ok": true, "status": to }))
}

pub(super) async fn withdraw(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    let status = db::s(&d, "status");
    if !DocsService::is_drafter(&u, &d) || !matches!(status.as_str(), "reviewing" | "signing") {
        return Err(deny("Chỉ rút lại được văn bản đang chờ ký nháy/ký"));
    }
    let set = return_set(&u, &status, "Người soạn rút lại để chỉnh sửa");
    transition(&svc, &u, &d, set, "withdraw", "rút lại dự thảo để chỉnh sửa").await?;
    reply(json!({ "ok": true }))
}

fn return_set(u: &User, step: &str, reason: &str) -> Vec<(&'static str, P)> {
    vec![
        ("status", "returned".into()),
        ("returned_at", now_str().into()),
        ("returned_by", u.id.into()),
        ("returned_step", step.into()),
        ("return_reason", reason.into()),
    ]
}

pub(super) async fn review(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    if db::s(&d, "status") != "reviewing" {
        return Err(bad("Văn bản không ở bước ký nháy"));
    }
    // Ký nháy là thao tác đích danh của người được giao — quản trị (`*`) không ký thay.
    if db::id_of(&d, "reviewer_id") != Some(u.id) {
        return Err(deny("Bạn không phải người ký nháy văn bản này"));
    }
    let note = text(&b, "note", 2000);
    let tail = note.clone().map(|n| format!(": {n}")).unwrap_or_default();
    let msg = format!("ký nháy, trình {} ký{tail}", svc.name_of(db::i(&d, "signer_id")).await);
    let set = vec![("status", "signing".into()), ("reviewed_at", now_str().into()), ("review_note", note.into())];
    transition(&svc, &u, &d, set, "review", &msg).await?;
    reply(json!({ "ok": true }))
}

pub(super) async fn sign(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    if db::s(&d, "status") != "signing" {
        return Err(bad("Văn bản không ở bước trình ký"));
    }
    if db::id_of(&d, "signer_id") != Some(u.id) {
        return Err(deny("Bạn không phải người ký văn bản này"));
    }
    let note = text(&b, "note", 2000);
    let by = match db::s(&d, "sign_mode").as_str() {
        "tl" => " (TL. Giám đốc)",
        "kt" => " (KT. Giám đốc)",
        _ => "",
    };
    let msg = format!("ký duyệt{by}{}", note.clone().map(|n| format!(": {n}")).unwrap_or_default());
    let set = vec![("status", "signed".into()), ("signed_at", now_str().into()), ("sign_note", note.into())];
    transition(&svc, &u, &d, set, "sign", &msg).await?;
    // Bản đã ký người ký tải kèm (khớp Node: gắn vào `doc_outgoing_signed`, văn bản mật sang `*_mat`).
    if svc.attach_files(u.id, &b, "doc_outgoing_signed", id).await > 0 {
        svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    }
    reply(json!({ "ok": true }))
}

pub(super) async fn give_back(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    let status = db::s(&d, "status");
    let step = match status.as_str() {
        "reviewing" if db::id_of(&d, "reviewer_id") == Some(u.id) => "ký nháy",
        "signing" if db::id_of(&d, "signer_id") == Some(u.id) => "ký",
        "signed" if u.can(PERM_OUT_ISSUE) => "cấp số, phát hành",
        _ => return Err(deny("Bạn không thể trả lại văn bản ở bước này")),
    };
    let reason = need(&b, "reason", 3000, "lý do trả lại")?;
    let set = return_set(&u, &status, &reason);
    transition(&svc, &u, &d, set, "return", &format!("trả lại ở bước {step}: {reason}")).await?;
    reply(json!({ "ok": true }))
}

fn issued_date_of(b: &Value) -> Result<String, Response> {
    let d = date(b, "issued_date", "Ngày ban hành")?.unwrap_or_else(today_str);
    if d > today_str() {
        return Err(bad("Ngày ban hành không được sau ngày hôm nay"));
    }
    Ok(d)
}

/// Cấp số (hoặc dùng số đã giữ) trong giao dịch đang mở → (số, ký hiệu, năm).
pub(super) async fn do_number(
    tx: &mut sqlx::SqliteConnection,
    cfg: &numbers::NumberCfg,
    u: &User,
    id: i64,
    issued: &str,
) -> Result<(i64, String, i64), Response> {
    let d = db::one(tx, "SELECT * FROM doc_outgoing WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy văn bản đi"))?;
    if db::s(&d, "status") != "signed" {
        return Err(bad("Chỉ cấp số, phát hành văn bản đã được ký"));
    }
    let year: i64 = issued[..4].parse().unwrap_or_else(|_| this_year());
    let t = now_str();
    if let Some(n) = db::id_of(&d, "number") {
        let symbol = db::s(&d, "symbol");
        if db::s(&d, "issued_date").is_empty() {
            if year != db::i(&d, "year") {
                return Err(bad(format!("Số {symbol} được giữ cho năm {} — ngày ban hành phải thuộc năm đó", db::i(&d, "year"))));
            }
            db::update(tx, "doc_outgoing", id, vec![("issued_date", issued.into()), ("updated_at", t.into())]).await.map_err(ise)?;
            hist_on(tx, "out", id, u.id, "number", &format!("dùng số đã giữ {symbol}, ngày ban hành {}", fmt_d(issued))).await.map_err(ise)?;
        }
        return Ok((n, symbol, db::i(&d, "year")));
    }
    let rec = rec_of(&d);
    let (series, n, symbol) = numbers::next_free(tx, cfg, &rec, year).await.map_err(ise)?;
    db::update(
        tx,
        "doc_outgoing",
        id,
        vec![
            ("year", year.into()),
            ("series", series.clone().into()),
            ("number", n.into()),
            ("symbol", symbol.clone().into()),
            ("issued_date", issued.into()),
            ("numbered_by", u.id.into()),
            ("numbered_at", t.clone().into()),
            ("updated_at", t.into()),
        ],
    )
    .await
    .map_err(ise)?;
    numbers::bump_seq(tx, &rec, year, &series, n).await.map_err(ise)?;
    hist_on(tx, "out", id, u.id, "number", &format!("cấp số {symbol} ngày {}", fmt_d(issued))).await.map_err(ise)?;
    Ok((n, symbol, year))
}

pub(super) async fn number(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    // Lõi cấp số tách sang `numbers::number_outgoing` (dịch vụ dùng chung cho esign); route giữ nguyên hành vi.
    let issued = b.get("issued_date").and_then(Value::as_str).unwrap_or("");
    let out = numbers::number_outgoing(&svc, &u, id, issued).await?;
    reply(json!({ "ok": true, "number": out["number"], "symbol": out["symbol"], "year": out["year"] }))
}

pub(super) async fn issue(State(svc): Svc, Ev(ev): Ev, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    forbid_unless(&u, PERM_OUT_ISSUE)?;
    let d = svc.load_out(&u, id).await?;
    if db::s(&d, "status") != "signed" {
        return Err(bad("Chỉ phát hành văn bản đã được ký"));
    }
    let issued = match db::s(&d, "issued_date") {
        x if !x.is_empty() => x,
        _ => issued_date_of(&b)?,
    };
    // Bản phát hành văn thư tải kèm: GẮN TRƯỚC rồi mới đếm — `routes-outgoing.js` phát hành gắn
    // `file_ids` vào `doc_outgoing_signed` ngay trong giao dịch, TRƯỚC phép đếm bắt buộc. Gắn sau phép
    // đếm thì lần phát hành đầu luôn bị từ chối dù văn thư có tải bản đã ký.
    if svc.attach_files(u.id, &b, "doc_outgoing_signed", id).await > 0 {
        svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    }
    if svc.count_files("doc_outgoing_signed", id).await == 0 {
        return Err(bad("Bắt buộc tải lên bản văn bản đã ký (bản scan/bản ký số) trước khi phát hành"));
    }
    svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    let cfg = numbers::config(&svc).await;
    let reply_in = db::id_of(&d, "reply_to_incoming_id");
    let t = now_str();
    let mut tx = svc.begin().await?;
    let (n, symbol, year) = do_number(&mut tx, &cfg, &u, id, &issued).await?;
    let mut set: Vec<(&str, P)> = vec![("status", "issued".into()), ("issued_at", t.clone().into()), ("issued_by", u.id.into()), ("updated_at", t.clone().into())];
    if b.get("recipients").is_some() {
        set.push(("recipients", text(&b, "recipients", 5000).into()));
    }
    if let Some(c) = copies(&b) {
        set.push(("copies", c.into()));
    }
    db::update(&mut tx, "doc_outgoing", id, set).await.map_err(ise)?;
    hist_on(&mut tx, "out", id, u.id, "issue", &format!("phát hành văn bản {symbol}")).await.map_err(ise)?;
    if let Some(i) = reply_in {
        db::exec(&mut tx, "UPDATE doc_incoming SET reply_outgoing_id = ?, updated_at = ? WHERE id = ? AND reply_outgoing_id IS NULL", &p![id, t, i])
            .await
            .map_err(ise)?;
        hist_on(&mut tx, "in", i, u.id, "reply", &format!("phát hành văn bản trả lời số {symbol}")).await.map_err(ise)?;
    }
    tx.commit().await.map_err(ise)?;
    refresh_search(&svc, id).await;
    super::ext::apply_pending(&svc, &u, "out", id).await;
    svc.audit(u.id, "doc_outgoing.issue", "doc_outgoing", id, &format!("Phát hành văn bản đi {symbol}")).await;
    let secret = is_secret(&d);
    let title: String = if secret {
        format!("Văn bản đi số {symbol} (văn bản mật)")
    } else {
        format!("{symbol}: {}", db::s(&d, "summary")).chars().take(300).collect()
    };
    ev.emit(
        "docs.outgoing.issued",
        json!({ "id": id, "type": "doc_outgoing", "title": title, "actor_id": u.id, "symbol": symbol, "number": n, "year": year,
                "issued_date": issued, "type_code": d["type_code"], "secret": secret, "reply_to_incoming_id": reply_in,
                "link": format!("/docs/outgoing/{id}") }),
    );
    reply(json!({ "ok": true, "number": n, "symbol": symbol, "year": year }))
}

pub(super) async fn version_list(svc: &DocsService, id: i64) -> Result<Vec<Value>, Response> {
    let rows = svc
        .all(
            "SELECT v.id, v.version, v.reason, v.changes, v.created_at, v.created_by, u.full_name AS user_name \
             FROM doc_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.doc_kind = 'out' AND v.doc_id = ? ORDER BY v.version DESC, v.id DESC",
            &p![id],
        )
        .await
        .map_err(ise)?;
    Ok(rows
        .into_iter()
        .map(|mut v| {
            v["changes"] = serde_json::from_str(&db::s(&v, "changes")).unwrap_or_else(|_| json!([]));
            v
        })
        .collect())
}
pub(super) async fn versions(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    svc.load_out(&u, id).await?;
    reply(json!(version_list(&svc, id).await?))
}

/// Sửa sau phát hành: bắt buộc lý do, lưu phiên bản cũ.
/// Tên các tệp người gọi vừa tải lên và chưa gắn vào đâu (đúng tập `attach_files` sẽ nhận).
pub(super) async fn own_new_files(svc: &DocsService, u: &User, b: &Value) -> Result<String, Response> {
    let mut names = vec![];
    for fid in ids(b, "file_ids") {
        let row = svc.one("SELECT original_name FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &p![fid, u.id]).await.map_err(ise)?;
        if let Some(r) = row {
            names.push(db::s(&r, "original_name"));
        }
    }
    Ok(names.join("; "))
}

/// Tên nơi nhận nội bộ ghi vào lịch sử sửa đổi: phòng trước, cá nhân sau.
pub(super) async fn rec_text(svc: &DocsService, users: &[i64], depts: &[i64]) -> String {
    let mut v = vec![];
    for d in depts {
        if let Some(x) = svc.dept(*d).await {
            v.push(db::s(&x, "name"));
        }
    }
    if !users.is_empty() {
        v.push(svc.names(users).await);
    }
    v.retain(|x| !x.is_empty());
    v.join("; ")
}

pub(super) async fn amend(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_out(&u, id).await?;
    if db::s(&d, "status") != "issued" {
        return Err(bad("Chỉ áp dụng cho văn bản đã phát hành"));
    }
    if !u.can(PERM_OUT_ISSUE) {
        return Err(deny("Chỉ văn thư được sửa văn bản sau phát hành"));
    }
    let reason = need(&b, "reason", 2000, "lý do sửa đổi")?;
    let mut set: Vec<(&str, &str, P)> = vec![];
    if b.get("summary").is_some() {
        set.push(("summary", "Trích yếu", need(&b, "summary", 3000, "trích yếu")?.into()));
    }
    for (k, label, max) in [("recipients", "Nơi nhận", 5000), ("note", "Ghi chú", 3000)] {
        if b.get(k).is_some() {
            set.push((k, label, text(&b, k, max).into()));
        }
    }
    if let Some(c) = copies(&b) {
        set.push(("copies", "Số bản", c.into()));
    }
    if let Some(v) = one_of(&b, "urgency", URGENCY, "Độ khẩn")? {
        set.push(("urgency", "Độ khẩn", v.into()));
    }
    if let Some(v) = date(&b, "issued_date", "Ngày ban hành")? {
        if v[..4].parse::<i64>().ok() != Some(db::i(&d, "year")) {
            return Err(bad("Không đổi được năm ban hành (số đã cấp theo năm)"));
        }
        if v > today_str() {
            return Err(bad("Ngày ban hành không được sau ngày hôm nay"));
        }
        set.push(("issued_date", "Ngày ban hành", v.into()));
    }
    let show = |x: &P| match x {
        P::I(i) => i.to_string(),
        P::S(s) => s.clone(),
        P::N => String::new(),
    };
    let mut changes = vec![];
    let mut cols: Vec<(&str, P)> = vec![];
    for (k, label, v) in set {
        let before = db::s(&d, k);
        let after = show(&v);
        if before != after {
            changes.push(json!({ "field": k, "label": label, "before": before, "after": after }));
            cols.push((k, v));
        }
    }
    let (cu, cd) = recipients(&svc, id).await?;
    let nu = if b.get("internal_user_ids").is_some() { ids(&b, "internal_user_ids") } else { cu.clone() };
    let nd = if b.get("internal_dept_ids").is_some() { ids(&b, "internal_dept_ids") } else { cd.clone() };
    let rec_changed = nu != cu || nd != cd;
    if rec_changed {
        changes.push(json!({ "field": "internal", "label": "Nơi nhận nội bộ", "before": rec_text(&svc, &cu, &cd).await, "after": rec_text(&svc, &nu, &nd).await }));
    }
    let new_files = own_new_files(&svc, &u, &b).await?;
    if !new_files.is_empty() {
        changes.push(json!({ "field": "files", "label": "Tệp bản đã ký", "before": "", "after": new_files }));
    }
    if changes.is_empty() {
        return Err(bad("Không có nội dung nào thay đổi"));
    }
    let snapshot = json!({ "summary": d["summary"], "recipients": d["recipients"], "copies": d["copies"], "urgency": d["urgency"],
        "note": d["note"], "issued_date": d["issued_date"], "symbol": d["symbol"], "internal_user_ids": cu, "internal_dept_ids": cd });
    let mut tx = svc.begin().await?;
    let version = db::num(&mut tx, "SELECT MAX(version) FROM doc_versions WHERE doc_kind = 'out' AND doc_id = ?", &p![id]).await.map_err(ise)? + 1;
    db::insert(
        &mut tx,
        "doc_versions",
        vec![
            ("doc_kind", "out".into()),
            ("doc_id", id.into()),
            ("version", version.into()),
            ("snapshot", snapshot.to_string().into()),
            ("changes", Value::Array(changes.clone()).to_string().into()),
            ("reason", reason.clone().into()),
            ("created_by", u.id.into()),
            ("created_at", now_str().into()),
        ],
    )
    .await
    .map_err(ise)?;
    cols.push(("updated_at", now_str().into()));
    db::update(&mut tx, "doc_outgoing", id, cols).await.map_err(ise)?;
    if rec_changed {
        set_recipients(&mut tx, id, &nu, &nd).await.map_err(ise)?;
    }
    let labels: Vec<String> = changes.iter().map(|c| db::s(c, "label").to_lowercase()).collect();
    hist_on(&mut tx, "out", id, u.id, "amend", &format!("sửa đổi sau phát hành (lần {version}): {}. Lý do: {reason}", labels.join(", ")))
        .await
        .map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    if svc.attach_files(u.id, &b, "doc_outgoing_signed", id).await > 0 {
        svc.sync_secure_files(&["doc_outgoing", "doc_outgoing_signed"], id, &db::s(&d, "secrecy")).await;
    }
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_outgoing.amend", "doc_outgoing", id, &format!("Sửa sau phát hành: {reason}")).await;
    reply(json!({ "ok": true, "version": version }))
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{list, counts, options, preview_symbol, create, detail, update_doc, remove, submit, withdraw, review, sign, give_back, number, issue, versions, amend};
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn reply_to_chi_con_id_khi_khong_duoc_xem() {
        let x: Value = serde_json::from_str(r#"{"id":5,"number":12,"year":2026,"symbol":"9/CV-X","issuer":"Sở X","summary":"Nội dung","secrecy":"normal"}"#).unwrap();
        assert_eq!(reply_to_json(&x, false), json!({ "id": 5, "can_view": false }));
        let full = reply_to_json(&x, true);
        assert_eq!((full["number"].as_i64(), full["issuer"].as_str(), full["summary"].as_str(), full["can_view"].as_bool()), (Some(12), Some("Sở X"), Some("Nội dung"), Some(true)));
        // Văn bản mật: người được xem vẫn không nhận trích yếu ở đây.
        let mut s = x.clone();
        s["secrecy"] = json!("secret");
        assert!(reply_to_json(&s, true)["summary"].is_null());
    }
}
