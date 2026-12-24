//! KHO LƯU TRỮ HỒ SƠ (Chương IV NĐ 30) — khớp `routes-archive.js`: lập hồ sơ → đưa văn bản vào
//! (mục lục, tờ số) → đóng → nhận nộp lưu; mượn – trả, nhắc trả.
//!
//! Quyền: `docs.archive.manage` (người làm lưu trữ) · người lập hồ sơ · đơn vị lập · người mượn.
//! Thấy hồ sơ KHÔNG mở quyền đọc văn bản bên trong: mỗi văn bản vẫn kiểm per-object, văn bản mật bị che.
//! CHƯA port: CSV, thông báo trong ứng dụng.

use super::db::{self, p, P};
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query, State};
use axum::routing::{get, post, put};
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;

const STATUS: &[&str] = &["open", "closed", "submitted"];
const KINDS: &[&str] = &["in", "out", "internal"];

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/archive", get(list).post(create))
        .route("/api/docs/archive/tree", get(tree))
        .route("/api/docs/archive/loans", get(loans))
        .route("/api/docs/archive/doc-options", get(doc_options))
        .route("/api/docs/archive/by-doc", get(by_doc))
        .route("/api/docs/archive/{id}", get(detail).put(update_doc).delete(remove))
        .route("/api/docs/archive/{id}/close", post(close))
        .route("/api/docs/archive/{id}/reopen", post(reopen))
        .route("/api/docs/archive/{id}/submit", post(submit))
        .route("/api/docs/archive/{id}/items", post(item_add))
        .route("/api/docs/archive/{id}/items/{iid}", put(item_update).delete(item_remove))
        .route("/api/docs/archive/{id}/items/{iid}/move", post(item_move))
        .route("/api/docs/archive/{id}/loans", post(lend))
        .route("/api/docs/archive/{id}/loans/{lid}/return", post(give_back))
        .route("/api/docs/archive/{id}/loans/{lid}/remind", post(remind))
}

// ── Quyền per-object (bí danh bảng `f`) ──────────────────────────────────────────────────────
fn can_archive(u: &User) -> bool {
    u.can(PERM_ARCHIVE)
}
fn my_depts(u: &User) -> Vec<i64> {
    let mut v: Vec<i64> = u.department_id.into_iter().chain(u.managed_dept_ids.iter().copied()).collect();
    v.sort_unstable();
    v.dedup();
    v
}
fn visible(u: &User) -> Visible {
    if can_archive(u) || u.can(PERM_VIEW_ALL) {
        return Visible { sql: "1 = 1".into(), ps: vec![] };
    }
    let mut c = vec![
        "f.owner_id = ?".to_string(),
        "f.created_by = ?".into(),
        "EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = f.id AND l.borrower_id = ? AND l.deleted_at IS NULL)".into(),
    ];
    let mut ps = p![u.id, u.id, u.id];
    let depts = my_depts(u);
    if !depts.is_empty() {
        c.push(format!("f.dept_id IN ({})", marks(depts.len())));
        ps.extend(depts.into_iter().map(P::I));
    }
    Visible { sql: format!("({})", c.join(" OR ")), ps }
}
pub(super) async fn can_view(svc: &DocsService, u: &User, id: i64) -> bool {
    let v = visible(u);
    let mut ps = vec![P::I(id)];
    ps.extend(v.ps);
    svc.exists(&format!("SELECT 1 FROM doc_archive_files f WHERE f.id = ? AND f.deleted_at IS NULL AND {}", v.sql), &ps).await
}
fn is_owner(u: &User, f: &Value) -> bool {
    db::id_of(f, "owner_id") == Some(u.id) || db::id_of(f, "created_by") == Some(u.id)
}
/// Người lưu trữ (trừ hồ sơ đã nộp lưu); người lập khi hồ sơ đang lập.
fn can_edit(u: &User, f: &Value) -> bool {
    let status = db::s(f, "status");
    can_archive(u) && status != "submitted" || status == "open" && is_owner(u, f)
}
async fn load(svc: &DocsService, u: &User, id: i64) -> Result<Value, Response> {
    let f = svc
        .one("SELECT * FROM doc_archive_files WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy hồ sơ"))?;
    if !can_view(svc, u, id).await {
        return Err(deny("Bạn không có quyền xem hồ sơ này"));
    }
    Ok(f)
}
async fn load_editable(svc: &DocsService, u: &User, id: i64) -> Result<Value, Response> {
    let f = load(svc, u, id).await?;
    if !can_edit(u, &f) {
        return Err(deny(match db::s(&f, "status").as_str() {
            "submitted" => "Hồ sơ đã nộp lưu, không sửa được",
            "closed" => "Hồ sơ đã đóng — chỉ người làm công tác lưu trữ được điều chỉnh",
            _ => "Bạn không được sửa hồ sơ này",
        }));
    }
    Ok(f)
}
fn require_archivist(u: &User) -> Result<(), Response> {
    if can_archive(u) {
        Ok(())
    } else {
        Err(deny("Chỉ người làm công tác lưu trữ được thực hiện thao tác này"))
    }
}

// ── Văn bản trong hồ sơ ──────────────────────────────────────────────────────────────────────
struct DocInfo {
    label: String,
    can_view: bool,
    deleted: bool,
    status: String,
    json: Value,
}
/// Nhãn + các trường mục lục của MỘT văn bản theo quyền của người xem (hàm thuần, không chạm CSDL).
/// Thấy hồ sơ KHÔNG mở quyền đọc văn bản bên trong: người không được xem văn bản chỉ nhận số/ký hiệu,
/// ngày, tác giả (để mục lục còn đọc được) — KHÔNG có trích yếu; văn bản mật che thêm ký hiệu, tác giả
/// và nhãn có chứa ký hiệu. Khớp `docInfo` của `routes-archive.js`.
fn doc_fields(kind: &str, id: i64, d: &Value, can_view: bool, deleted: bool, org: &str) -> (String, Value) {
    let secret = !matches!(db::s(d, "secrecy").as_str(), "" | "normal");
    let hide = secret && !can_view;
    let symbol = if hide { String::new() } else { db::s(d, "symbol") };
    let label = match kind {
        "in" => format!("Văn bản đến số {}/{}", db::i(d, "number"), db::i(d, "year")),
        "out" if !symbol.is_empty() => format!("Văn bản đi số {symbol}"),
        "out" => format!("Văn bản đi #{id}"),
        _ if !symbol.is_empty() => format!("Văn bản nội bộ số {symbol}"),
        _ => format!("Văn bản nội bộ #{id}"),
    };
    let summary = if can_view {
        format!("{}: {}", type_name(&db::s(d, "type_code")), db::s(d, "summary"))
    } else if secret {
        "(Văn bản mật)".to_string()
    } else {
        NO_VIEW.to_string()
    };
    let date = if kind == "in" {
        Some(db::s(d, "doc_date")).filter(|x| !x.is_empty()).unwrap_or_else(|| db::s(d, "received_date"))
    } else {
        db::s(d, "issued_date")
    };
    let author = if hide {
        String::new()
    } else if kind == "in" {
        db::s(d, "issuer")
    } else {
        org.to_string()
    };
    let plural = if kind == "internal" { "internal" } else if kind == "in" { "incoming" } else { "outgoing" };
    let json = json!({ "label": label, "symbol": symbol, "date": date, "author": author, "summary": summary, "pages": d["pages"],
                       "can_view": can_view, "link": format!("/docs/{plural}/{id}"), "deleted": deleted });
    (label, json)
}
/// Thông tin một văn bản trong hồ sơ, đã lọc theo quyền của người xem (xem [`doc_fields`]).
async fn doc_info(svc: &DocsService, u: &User, kind: &str, id: i64) -> Option<DocInfo> {
    let table = match kind {
        "in" => "doc_incoming",
        "out" => "doc_outgoing",
        "internal" => "doc_internal",
        _ => return None,
    };
    let d = svc.one(&format!("SELECT * FROM {table} WHERE id = ?"), &p![id]).await.ok().flatten()?;
    let deleted = !db::s(&d, "deleted_at").is_empty();
    let can_view = !deleted
        && match kind {
            "in" => svc.can_view_in(u, id).await,
            "out" => svc.can_view_out(u, id).await,
            _ => internal::can_view(svc, u, id).await,
        };
    let org = if kind == "in" { String::new() } else { svc.org_code().await };
    let (label, json) = doc_fields(kind, id, &d, can_view, deleted, &org);
    Some(DocInfo { label, can_view, deleted, status: db::s(&d, "status"), json })
}

/// Mục lục văn bản: STT, số ký hiệu, ngày, tác giả, trích yếu, tờ số (cộng dồn), ghi chú.
async fn item_rows(svc: &DocsService, u: &User, file_id: i64) -> Result<Vec<Value>, Response> {
    let items = svc.all("SELECT * FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &p![file_id]).await.map_err(ise)?;
    let mut sheet = 1;
    let mut out = vec![];
    for (idx, it) in items.iter().enumerate() {
        let kind = db::s(it, "doc_kind");
        let info = doc_info(svc, u, &kind, db::i(it, "doc_id")).await;
        let mut row = info.map_or_else(|| json!({ "label": "(Không tìm thấy văn bản)", "summary": "", "can_view": false }), |x| x.json);
        let pages = db::id_of(it, "pages").or_else(|| db::id_of(&row, "pages"));
        let sheets = match pages {
            Some(n) if n > 1 => format!("{sheet}-{}", sheet + n - 1),
            Some(_) => sheet.to_string(),
            None => String::new(),
        };
        sheet += pages.unwrap_or(0);
        if row["can_view"] != json!(true) {
            row["link"] = Value::Null;
        }
        for (k, v) in [("id", it["id"].clone()), ("stt", json!(idx + 1)), ("doc_kind", json!(kind)), ("doc_id", it["doc_id"].clone()),
                       ("pages", json!(pages)), ("sheets", json!(sheets)), ("note", it["note"].clone()), ("item_pages", it["pages"].clone())] {
            row[k] = v;
        }
        out.push(row);
    }
    Ok(out)
}

async fn active_loan(svc: &DocsService, file_id: i64) -> Result<Option<Value>, Response> {
    svc.one(
        "SELECT l.*, u.full_name AS borrower_name FROM doc_archive_loans l LEFT JOIN users u ON u.id = l.borrower_id \
         WHERE l.file_id = ? AND l.status = 'borrowed' AND l.deleted_at IS NULL",
        &p![file_id],
    )
    .await
    .map_err(ise)
}
async fn file_row(svc: &DocsService, u: &User, mut f: Value) -> Result<Value, Response> {
    let id = db::i(&f, "id");
    let loan = active_loan(svc, id).await?;
    let retention = if db::i(&f, "retention_permanent") != 0 {
        "Vĩnh viễn".to_string()
    } else {
        db::id_of(&f, "retention_years").map(|y| format!("{y} năm")).unwrap_or_default()
    };
    let dept = match db::id_of(&f, "dept_id") {
        Some(d) => svc.dept(d).await.map(|x| db::s(&x, "name")).unwrap_or_default(),
        None => String::new(),
    };
    let owner = svc.name_of(db::i(&f, "owner_id")).await;
    let count = svc.num("SELECT COUNT(*) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)?;
    let edit = can_edit(u, &f);
    let loan = loan.map(|l| json!({ "id": l["id"], "borrower_id": l["borrower_id"], "borrower_name": l["borrower_name"], "due_date": l["due_date"], "overdue": db::s(&l, "due_date") < today_str() }));
    if let Some(o) = f.as_object_mut() {
        o.remove("search_text");
    }
    for (k, v) in [("retention_text", json!(retention)), ("dept_name", json!(dept)), ("owner_name", json!(owner)),
                   ("item_count", json!(count)), ("loan", json!(loan)), ("can_edit", json!(edit))] {
        f[k] = v;
    }
    Ok(f)
}

// ── Danh sách ────────────────────────────────────────────────────────────────────────────────
pub(super) async fn list(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let v = visible(&u);
    let mut wh = vec!["f.deleted_at IS NULL".to_string(), v.sql];
    let mut ps = v.ps;
    let get = |k: &str| q.get(k).map(String::as_str).filter(|x| !x.is_empty());
    for (key, cond) in [("year", "f.year = ?"), ("dept_id", "f.dept_id = ?")] {
        if let Some(x) = get(key) {
            wh.push(cond.into());
            ps.push(P::I(x.parse().unwrap_or(0)));
        }
    }
    if let Some(s) = get("status").filter(|s| STATUS.contains(s)) {
        wh.push("f.status = ?".into());
        ps.push(P::from(s));
    }
    if get("mine") == Some("1") {
        wh.push("(f.owner_id = ? OR f.created_by = ?)".into());
        ps.extend(p![u.id, u.id]);
    }
    let lent = "EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = f.id AND l.status = 'borrowed' AND l.deleted_at IS NULL";
    match get("loan") {
        Some("borrowed") => wh.push(format!("{lent})")),
        Some("overdue") => {
            wh.push(format!("{lent} AND l.due_date < ?)"));
            ps.push(P::S(today_str()));
        }
        _ => {}
    }
    if let Some(x) = get("q") {
        for w in unaccent(x).split_whitespace().take(8) {
            wh.push("f.search_text LIKE ?".into());
            ps.push(P::S(format!("%{w}%")));
        }
    }
    let rows = svc
        .all(&format!("SELECT f.* FROM doc_archive_files f WHERE {} ORDER BY f.year DESC, f.code, f.id LIMIT 2000", wh.join(" AND ")), &ps)
        .await
        .map_err(ise)?;
    let mut out = vec![];
    for f in rows {
        out.push(file_row(&svc, &u, f).await?);
    }
    if super::csv::wanted(&q) {
        return super::csv::send("danh-muc-ho-so.csv", &[("Số và ký hiệu hồ sơ", "code"), ("Tiêu đề hồ sơ", "title"), ("Năm", "year"), ("Thời hạn bảo quản", "retention_text"),
            ("Đơn vị lập", "dept_name"), ("Người lập hồ sơ", "owner_name"), ("Số văn bản", "item_count"), ("Số tờ", "sheets"), ("Kho", "storage"), ("Kệ", "shelf"),
            ("Hộp", "box"), ("Trạng thái", "status"), ("Ghi chú", "note")], &out);
    }
    reply(json!(out))
}

pub(super) async fn tree(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let v = visible(&u);
    let rows = svc
        .all(&format!("SELECT f.year, f.status, COUNT(*) AS c FROM doc_archive_files f WHERE f.deleted_at IS NULL AND {} GROUP BY f.year, f.status ORDER BY f.year DESC", v.sql), &v.ps)
        .await
        .map_err(ise)?;
    let mut years: Vec<Value> = vec![];
    for x in &rows {
        let (year, c) = (db::i(x, "year"), db::i(x, "c"));
        if years.last().is_none_or(|y| db::i(y, "year") != year) {
            years.push(json!({ "year": year, "total": 0, "open": 0, "closed": 0, "submitted": 0 }));
        }
        if let Some(y) = years.last_mut() {
            y["total"] = json!(db::i(y, "total") + c);
            y[db::s(x, "status")] = json!(c);
        }
    }
    let base = format!(
        "SELECT COUNT(*) FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id AND f.deleted_at IS NULL \
         WHERE l.deleted_at IS NULL AND l.status = 'borrowed' AND {}",
        v.sql
    );
    let loans = svc.num(&base, &v.ps).await.map_err(ise)?;
    let mut ps = v.ps.clone();
    ps.push(P::S(today_str()));
    let overdue = svc.num(&format!("{base} AND l.due_date < ?"), &ps).await.map_err(ise)?;
    reply(json!({ "years": years, "loans": loans, "overdue": overdue, "can_manage": can_archive(&u) }))
}

pub(super) async fn loans(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let mut wh = vec!["l.deleted_at IS NULL".to_string(), "f.deleted_at IS NULL".into()];
    let mut ps = vec![];
    if !can_archive(&u) || q.get("mine").map(String::as_str) == Some("1") {
        wh.push("l.borrower_id = ?".into());
        ps.push(P::I(u.id));
    }
    match q.get("status").map(String::as_str).unwrap_or("borrowed") {
        "borrowed" => wh.push("l.status = 'borrowed'".into()),
        "overdue" => {
            wh.push("l.status = 'borrowed' AND l.due_date < ?".into());
            ps.push(P::S(today_str()));
        }
        "returned" => wh.push("l.status = 'returned'".into()),
        _ => {}
    }
    let mut rows = svc
        .all(
            &format!(
                "SELECT l.*, f.code, f.title, f.year, u.full_name AS borrower_name, lb.full_name AS lent_by_name, rb.full_name AS received_by_name \
                 FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id LEFT JOIN users u ON u.id = l.borrower_id \
                 LEFT JOIN users lb ON lb.id = l.lent_by LEFT JOIN users rb ON rb.id = l.received_by WHERE {} \
                 ORDER BY CASE l.status WHEN 'borrowed' THEN 0 ELSE 1 END, l.due_date, l.id DESC LIMIT 1000",
                wh.join(" AND ")
            ),
            &ps,
        )
        .await
        .map_err(ise)?;
    let today = today_str();
    for l in &mut rows {
        l["overdue"] = json!(db::s(l, "status") == "borrowed" && db::s(l, "due_date") < today);
    }
    reply(json!(rows))
}

/// Văn bản có thể đưa vào hồ sơ: người dùng xem được, chưa thuộc hồ sơ nào; đi/nội bộ phải đã ban hành.
pub(super) async fn doc_options(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let kind = q.get("kind").map(String::as_str).unwrap_or("in");
    if !KINDS.contains(&kind) {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let words = unaccent(q.get("q").map(String::as_str).unwrap_or(""));
    let year = q.get("year").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0);
    let (table, alias, extra, order) = match kind {
        "in" => ("doc_incoming", "i", "", "i.year DESC, i.number DESC"),
        "out" => ("doc_outgoing", "o", " AND o.status = 'issued'", "o.issued_date DESC, o.id DESC"),
        _ => ("doc_internal", "n", " AND n.status = 'issued'", "n.issued_date DESC, n.id DESC"),
    };
    let vis = match kind {
        "in" => svc.in_visible(&u),
        "out" => svc.out_visible(&u),
        _ => internal::visible(&u),
    };
    let mut sql = format!(
        "SELECT {alias}.* FROM {table} {alias} WHERE {alias}.deleted_at IS NULL{extra} AND {} \
         AND NOT EXISTS (SELECT 1 FROM doc_archive_items x WHERE x.doc_kind = ? AND x.doc_id = {alias}.id AND x.deleted_at IS NULL)",
        vis.sql
    );
    let mut ps = vis.ps;
    ps.push(P::from(kind));
    for w in words.split_whitespace().take(6) {
        sql.push_str(&format!(" AND {alias}.search_text LIKE ?"));
        ps.push(P::S(format!("%{w}%")));
    }
    if let Some(y) = year {
        sql.push_str(&format!(" AND {alias}.year = ?"));
        ps.push(P::I(y));
    }
    sql.push_str(&format!(" ORDER BY {order} LIMIT 100"));
    let out: Vec<Value> = svc
        .all(&sql, &ps)
        .await
        .map_err(ise)?
        .iter()
        .map(|d| {
            let secret = !matches!(db::s(d, "secrecy").as_str(), "" | "normal");
            let tail = if secret { " (văn bản mật)".to_string() } else { format!(": {}", db::s(d, "summary").chars().take(100).collect::<String>()) };
            let label = if kind == "in" {
                let sym = Some(db::s(d, "symbol")).filter(|x| !x.is_empty()).map(|x| format!(", {x}")).unwrap_or_default();
                format!("Số đến {}/{}{sym}, {}{tail}", db::i(d, "number"), db::i(d, "year"), db::s(d, "issuer"))
            } else {
                format!("{} ngày {}{tail}", db::s(d, "symbol"), fmt_d(&db::s(d, "issued_date")))
            };
            json!({ "id": d["id"], "label": label, "pages": d["pages"] })
        })
        .collect();
    reply(json!(out))
}

pub(super) async fn file_of_doc(svc: &DocsService, kind: &str, doc_id: i64) -> Result<Option<Value>, Response> {
    svc.one(
        "SELECT f.id, f.code, f.title, f.year, f.status FROM doc_archive_items i JOIN doc_archive_files f ON f.id = i.file_id AND f.deleted_at IS NULL \
         WHERE i.doc_kind = ? AND i.doc_id = ? AND i.deleted_at IS NULL",
        &p![kind, doc_id],
    )
    .await
    .map_err(ise)
}
pub(super) async fn by_doc(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let kind = q.get("kind").map(String::as_str).unwrap_or("");
    let id = q.get("id").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0);
    let (true, Some(id)) = (KINDS.contains(&kind), id) else {
        return Err(bad("Tham số không hợp lệ"));
    };
    if !doc_info(&svc, &u, kind, id).await.is_some_and(|x| x.can_view) {
        return Err(deny("Bạn không có quyền xem văn bản này"));
    }
    let mut file = file_of_doc(&svc, kind, id).await?;
    let mut open = vec![];
    if let Some(f) = &mut file {
        let can = can_view(&svc, &u, db::i(f, "id")).await;
        f["can_view"] = json!(can);
    } else {
        let v = visible(&u);
        for x in svc
            .all(&format!("SELECT f.* FROM doc_archive_files f WHERE f.deleted_at IS NULL AND f.status <> 'submitted' AND {} ORDER BY f.year DESC, f.code LIMIT 300", v.sql), &v.ps)
            .await
            .map_err(ise)?
        {
            if can_edit(&u, &x) {
                open.push(json!({ "id": x["id"], "code": x["code"], "title": x["title"], "year": x["year"], "status": x["status"] }));
            }
        }
    }
    reply(json!({ "file": file, "open_files": open }))
}

// ── Tạo, xem, sửa hồ sơ ──────────────────────────────────────────────────────────────────────
async fn refresh_search(svc: &DocsService, id: i64) {
    let Ok(Some(f)) = svc.one("SELECT f.*, d.name AS dept_name FROM doc_archive_files f LEFT JOIN departments d ON d.id = f.dept_id WHERE f.id = ?", &p![id]).await else { return };
    let joined = ["code", "title", "year", "dept_name", "storage", "shelf", "box", "note"]
        .iter()
        .map(|k| db::s(&f, k))
        .filter(|x| !x.is_empty())
        .collect::<Vec<_>>()
        .join(" | ");
    let _ = svc.one("UPDATE doc_archive_files SET search_text = ? WHERE id = ? RETURNING id", &p![unaccent(&joined), id]).await;
}
async fn code_used(svc: &DocsService, year: i64, code: &str, except: i64) -> bool {
    svc.exists("SELECT 1 FROM doc_archive_files WHERE year = ? AND code = ? AND id <> ? AND deleted_at IS NULL", &p![year, code, except]).await
}
/// Cột văn bản tự do của hồ sơ (trường, độ dài).
const FREE_TEXT: &[(&str, usize)] = &[("storage", 100), ("shelf", 100), ("box", 100), ("note", 3000)];
fn bounded(b: &Value, k: &str, min: i64, max: i64, label: &str) -> Result<Option<i64>, Response> {
    match b.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v.as_i64().filter(|x| (min..=max).contains(x)).map(Some).ok_or_else(|| bad(format!("{label} không hợp lệ"))),
    }
}

pub(super) async fn create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let title = need(&b, "title", 1000, "tiêu đề hồ sơ")?;
    let year = bounded(&b, "year", 1900, 2200, "Năm hồ sơ")?.unwrap_or_else(this_year);
    let manage = can_archive(&u);
    let owner = db::id_of(&b, "owner_id").unwrap_or(u.id);
    let dept = db::id_of(&b, "dept_id").or(u.department_id);
    if !manage {
        if owner != u.id {
            return Err(deny("Bạn chỉ lập hồ sơ do mình phụ trách"));
        }
        if dept.is_some_and(|d| !my_depts(&u).contains(&d)) {
            return Err(deny("Bạn chỉ lập hồ sơ cho đơn vị mình"));
        }
    }
    let dept_code = match dept {
        Some(d) => db::s(&svc.dept(d).await.ok_or_else(|| bad("Đơn vị lập hồ sơ không hợp lệ"))?, "code"),
        None => String::new(),
    };
    if !svc.exists("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL", &p![owner]).await {
        return Err(bad("Người lập hồ sơ không hợp lệ"));
    }
    let permanent = b.get("retention_permanent").and_then(Value::as_bool).unwrap_or(false);
    let years = if permanent { None } else { bounded(&b, "retention_years", 1, 200, "Thời hạn bảo quản")? };
    if !permanent && years.is_none() {
        return Err(bad("Chọn thời hạn bảo quản: vĩnh viễn hoặc số năm"));
    }
    let start = date(&b, "start_date", "Ngày bắt đầu")?;
    let end = date(&b, "end_date", "Ngày kết thúc")?;
    if matches!((&start, &end), (Some(a), Some(z)) if a > z) {
        return Err(bad("Ngày bắt đầu phải trước ngày kết thúc"));
    }
    // Mã tự sinh <mã đơn vị>.<số thứ tự 2 chữ số>, duy nhất trong năm.
    let code = match text(&b, "code", 50) {
        Some(c) => c,
        None => {
            let prefix = if dept_code.is_empty() { svc.org_code().await } else { dept_code };
            let mut n = svc.num("SELECT COUNT(*) FROM doc_archive_files WHERE year = ? AND COALESCE(dept_id, 0) = ?", &p![year, dept.unwrap_or(0)]).await.map_err(ise)? + 1;
            while code_used(&svc, year, &format!("{prefix}.{n:02}"), 0).await {
                n += 1;
            }
            format!("{prefix}.{n:02}")
        }
    };
    if code_used(&svc, year, &code, 0).await {
        return Err(bad(format!("Mã hồ sơ {code} đã có trong năm {year}")));
    }
    let t = now_str();
    let mut cols: Vec<(&str, P)> = vec![
        ("code", code.clone().into()),
        ("title", title.into()),
        ("year", year.into()),
        ("dept_id", dept.into()),
        ("owner_id", owner.into()),
        ("retention_permanent", permanent.into()),
        ("retention_years", years.into()),
        ("start_date", start.into()),
        ("end_date", end.into()),
        ("sheets", bounded(&b, "sheets", 0, 100_000, "Số tờ")?.into()),
        ("status", "open".into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ];
    for (k, max) in FREE_TEXT {
        cols.push((*k, text(&b, k, *max).into()));
    }
    let mut tx = svc.begin().await?;
    let id = db::insert(&mut tx, "doc_archive_files", cols).await.map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "create", &format!("lập hồ sơ {code}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_archive.create", "doc_archive_file", id, &format!("Lập hồ sơ {code}")).await;
    reply(json!({ "id": id, "code": code }))
}

pub(super) async fn detail(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let f = load(&svc, &u, id).await?;
    let manage = can_archive(&u);
    let owner = is_owner(&u, &f);
    let status = db::s(&f, "status");
    let edit = can_edit(&u, &f);
    let items = item_rows(&svc, &u, id).await?;
    let mut loans = svc
        .all(
            "SELECT l.*, u.full_name AS borrower_name, lb.full_name AS lent_by_name, rb.full_name AS received_by_name FROM doc_archive_loans l \
             LEFT JOIN users u ON u.id = l.borrower_id LEFT JOIN users lb ON lb.id = l.lent_by LEFT JOIN users rb ON rb.id = l.received_by \
             WHERE l.file_id = ? AND l.deleted_at IS NULL ORDER BY l.id DESC",
            &p![id],
        )
        .await
        .map_err(ise)?;
    for l in &mut loans {
        l["overdue"] = json!(db::s(l, "status") == "borrowed" && db::s(l, "due_date") < today_str());
    }
    let mut out = file_row(&svc, &u, f).await?;
    let lent = !out["loan"].is_null();
    out["perm"] = json!({
        "edit": edit, "items": edit,
        "close": status == "open" && (manage || owner), "reopen": status == "closed" && manage, "submit": status == "closed" && manage,
        "remove": status == "open" && (manage || owner) && items.is_empty() && loans.is_empty(),
        "lend": manage && !lent, "give_back": manage && lent, "manage": manage,
    });
    out["total_pages"] = json!(items.iter().map(|x| db::i(x, "pages")).sum::<i64>());
    out["items"] = json!(items);
    out["loans"] = json!(loans);
    out["history"] = json!(svc.history("archive", id).await);
    reply(out)
}

pub(super) async fn update_doc(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let f = load_editable(&svc, &u, id).await?;
    let has = |k: &str| b.get(k).is_some();
    let owner = db::id_of(&b, "owner_id");
    let dept = db::id_of(&b, "dept_id");
    if !can_archive(&u) {
        if owner.is_some_and(|o| Some(o) != db::id_of(&f, "owner_id")) {
            return Err(deny("Chỉ người làm công tác lưu trữ được đổi người lập hồ sơ"));
        }
        if dept.is_some_and(|d| !my_depts(&u).contains(&d) && Some(d) != db::id_of(&f, "dept_id")) {
            return Err(deny("Bạn chỉ lập hồ sơ cho đơn vị mình"));
        }
    }
    let mut set: Vec<(&str, P)> = vec![];
    let year = bounded(&b, "year", 1900, 2200, "Năm hồ sơ")?.unwrap_or_else(|| db::i(&f, "year"));
    let code = text(&b, "code", 50).unwrap_or_else(|| db::s(&f, "code"));
    if (year != db::i(&f, "year") || code != db::s(&f, "code")) && code_used(&svc, year, &code, id).await {
        return Err(bad(format!("Mã hồ sơ {code} đã có trong năm {year}")));
    }
    if has("year") {
        set.push(("year", year.into()));
    }
    if has("code") {
        set.push(("code", code.into()));
    }
    if has("title") {
        set.push(("title", need(&b, "title", 1000, "tiêu đề hồ sơ")?.into()));
    }
    if let Some(d) = dept {
        if svc.dept(d).await.is_none() {
            return Err(bad("Đơn vị lập hồ sơ không hợp lệ"));
        }
        set.push(("dept_id", d.into()));
    }
    if let Some(o) = owner {
        if !svc.exists("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL", &p![o]).await {
            return Err(bad("Người lập hồ sơ không hợp lệ"));
        }
        set.push(("owner_id", o.into()));
    }
    if has("retention_permanent") || has("retention_years") {
        let permanent = b.get("retention_permanent").and_then(Value::as_bool).unwrap_or_else(|| db::i(&f, "retention_permanent") != 0);
        let years = bounded(&b, "retention_years", 1, 200, "Thời hạn bảo quản")?.or_else(|| db::id_of(&f, "retention_years"));
        if !permanent && years.is_none() {
            return Err(bad("Chọn thời hạn bảo quản: vĩnh viễn hoặc số năm"));
        }
        set.push(("retention_permanent", permanent.into()));
        set.push(("retention_years", years.filter(|_| !permanent).into()));
    }
    let start = if has("start_date") { date(&b, "start_date", "Ngày bắt đầu")? } else { Some(db::s(&f, "start_date")).filter(|x| !x.is_empty()) };
    let end = if has("end_date") { date(&b, "end_date", "Ngày kết thúc")? } else { Some(db::s(&f, "end_date")).filter(|x| !x.is_empty()) };
    if matches!((&start, &end), (Some(a), Some(z)) if a > z) {
        return Err(bad("Ngày bắt đầu phải trước ngày kết thúc"));
    }
    if has("start_date") {
        set.push(("start_date", start.into()));
    }
    if has("end_date") {
        set.push(("end_date", end.into()));
    }
    if has("sheets") {
        set.push(("sheets", bounded(&b, "sheets", 0, 100_000, "Số tờ")?.into()));
    }
    for (k, max) in FREE_TEXT {
        if has(k) {
            set.push((*k, text(&b, k, *max).into()));
        }
    }
    let changed: Vec<&str> = set.iter().map(|(k, _)| *k).collect();
    set.push(("updated_at", now_str().into()));
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_archive_files", id, set).await.map_err(ise)?;
    if !changed.is_empty() {
        hist_on(&mut tx, "archive", id, u.id, "archive", &format!("sửa thông tin hồ sơ ({})", changed.join(", "))).await.map_err(ise)?;
    }
    tx.commit().await.map_err(ise)?;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_archive.update", "doc_archive_file", id, "Sửa hồ sơ").await;
    reply(json!({ "ok": true }))
}

/// Cập nhật hồ sơ + lịch sử + nhật ký trong một giao dịch.
async fn change(svc: &DocsService, u: &User, id: i64, mut set: Vec<(&str, P)>, action: &str, msg: &str) -> Result<(), Response> {
    set.push(("updated_at", now_str().into()));
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_archive_files", id, set).await.map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "archive", msg).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, &format!("doc_archive.{action}"), "doc_archive_file", id, msg).await;
    Ok(())
}

pub(super) async fn remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let f = load(&svc, &u, id).await?;
    if db::s(&f, "status") != "open" || !(can_archive(&u) || is_owner(&u, &f)) {
        return Err(deny("Chỉ xóa được hồ sơ đang lập của mình"));
    }
    if svc.num("SELECT COUNT(*) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)? > 0 {
        return Err(bad("Hồ sơ đã có văn bản — bỏ văn bản ra khỏi hồ sơ trước khi xóa"));
    }
    if svc.num("SELECT COUNT(*) FROM doc_archive_loans WHERE file_id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)? > 0 {
        return Err(bad("Hồ sơ đã có lịch sử mượn – trả, không xóa được"));
    }
    change(&svc, &u, id, vec![("deleted_at", now_str().into())], "delete", "xóa hồ sơ").await?;
    reply(json!({ "ok": true }))
}

pub(super) async fn close(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let f = load(&svc, &u, id).await?;
    if db::s(&f, "status") != "open" {
        return Err(bad("Hồ sơ không ở trạng thái đang lập"));
    }
    if !(can_archive(&u) || is_owner(&u, &f)) {
        return Err(deny("Chỉ người lập hồ sơ hoặc người làm công tác lưu trữ được đóng hồ sơ"));
    }
    let items = item_rows(&svc, &u, id).await?;
    if items.is_empty() {
        return Err(bad("Hồ sơ chưa có văn bản nào"));
    }
    let mut dates: Vec<String> = items.iter().map(|x| db::s(x, "date")).filter(|x| !x.is_empty()).collect();
    dates.sort();
    let pages: i64 = items.iter().map(|x| db::i(x, "pages")).sum();
    let keep = |col: &str, v: Option<String>| Some(db::s(&f, col)).filter(|x| !x.is_empty()).or(v);
    let set = vec![
        ("status", "closed".into()),
        ("closed_at", now_str().into()),
        ("closed_by", u.id.into()),
        ("start_date", keep("start_date", dates.first().cloned()).into()),
        ("end_date", keep("end_date", dates.last().cloned()).into()),
        ("sheets", db::id_of(&f, "sheets").or(Some(pages).filter(|x| *x > 0)).into()),
    ];
    let tail = if pages > 0 { format!(", {pages} tờ") } else { String::new() };
    change(&svc, &u, id, set, "close", &format!("đóng hồ sơ ({} văn bản{tail})", items.len())).await?;
    reply(json!({ "ok": true }))
}
pub(super) async fn reopen(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let f = load(&svc, &u, id).await?;
    require_archivist(&u)?;
    if db::s(&f, "status") != "closed" {
        return Err(bad("Chỉ mở lại được hồ sơ đã đóng (chưa nộp lưu)"));
    }
    let note = need(&b, "note", 1000, "lý do mở lại")?;
    let set = vec![("status", "open".into()), ("closed_at", P::N), ("closed_by", P::N)];
    change(&svc, &u, id, set, "reopen", &format!("mở lại hồ sơ: {note}")).await?;
    reply(json!({ "ok": true }))
}
pub(super) async fn submit(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let f = load(&svc, &u, id).await?;
    require_archivist(&u)?;
    if db::s(&f, "status") != "closed" {
        return Err(bad("Chỉ nhận nộp lưu hồ sơ đã đóng"));
    }
    let pick = |k: &str| if b.get(k).is_some() { text(&b, k, 100) } else { Some(db::s(&f, k)).filter(|x| !x.is_empty()) };
    let storage = pick("storage").ok_or_else(|| bad("Nhập vị trí lưu (kho) khi nhận nộp lưu"))?;
    let loc: Vec<String> = [("Kho", Some(storage.clone())), ("kệ", pick("shelf")), ("hộp", pick("box"))]
        .into_iter()
        .filter_map(|(w, v)| v.map(|v| if v.to_lowercase().starts_with(&w.to_lowercase()) { v } else { format!("{w} {v}") }))
        .collect();
    let mut set: Vec<(&str, P)> = vec![("status", "submitted".into()), ("submitted_at", now_str().into()), ("submitted_by", u.id.into()), ("storage", storage.into())];
    for (k, max) in FREE_TEXT.iter().skip(1) {
        if b.get(*k).is_some() {
            set.push((*k, text(&b, k, *max).into()));
        }
    }
    change(&svc, &u, id, set, "submit", &format!("nhận nộp lưu vào lưu trữ cơ quan ({})", loc.join(", "))).await?;
    refresh_search(&svc, id).await;
    reply(json!({ "ok": true }))
}

// ── Văn bản trong hồ sơ ──────────────────────────────────────────────────────────────────────
pub(super) async fn item_add(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let f = load_editable(&svc, &u, id).await?;
    let kind = one_of(&b, "doc_kind", KINDS, "Loại văn bản")?.ok_or_else(|| bad("Thiếu loại văn bản"))?;
    let doc_id = db::id_of(&b, "doc_id").ok_or_else(|| bad("Thiếu văn bản"))?;
    let info = doc_info(&svc, &u, &kind, doc_id)
        .await
        .filter(|x| !x.deleted && x.can_view)
        .ok_or_else(|| bad("Văn bản không tồn tại hoặc bạn không có quyền xem"))?;
    if kind != "in" && info.status != "issued" {
        return Err(bad("Chỉ đưa vào hồ sơ văn bản đã phát hành/ban hành"));
    }
    let pages = bounded(&b, "pages", 1, 100_000, "Số tờ")?;
    if let Some(x) = file_of_doc(&svc, &kind, doc_id).await? {
        return Err(bad(format!("Văn bản đã thuộc hồ sơ {} (năm {})", db::s(&x, "code"), db::i(&x, "year"))));
    }
    let t = now_str();
    let mut tx = svc.begin().await?;
    let order = db::num(&mut tx, "SELECT MAX(sort_order) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)? + 1;
    let item = db::insert(&mut tx, "doc_archive_items", vec![
        ("file_id", id.into()),
        ("doc_kind", kind.clone().into()),
        ("doc_id", doc_id.into()),
        ("sort_order", order.into()),
        ("pages", pages.into()),
        ("note", text(&b, "note", 1000).into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ])
    .await
    .map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "archive", &format!("thêm {}", info.label)).await.map_err(ise)?;
    hist_on(&mut tx, &kind, doc_id, u.id, "archive", &format!("đưa vào hồ sơ {}: {}", db::s(&f, "code"), db::s(&f, "title"))).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.add_item", "doc_archive_file", id, &format!("Thêm {}", info.label)).await;
    reply(json!({ "id": item }))
}
async fn load_item(svc: &DocsService, file_id: i64, item_id: i64) -> Result<Value, Response> {
    svc.one("SELECT * FROM doc_archive_items WHERE id = ? AND file_id = ? AND deleted_at IS NULL", &p![item_id, file_id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy văn bản trong hồ sơ"))
}
async fn item_update(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((id, iid)): Path<(i64, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    load_editable(&svc, &u, id).await?;
    load_item(&svc, id, iid).await?;
    let mut set: Vec<(&str, P)> = vec![("updated_at", now_str().into())];
    if b.get("pages").is_some() {
        set.push(("pages", bounded(&b, "pages", 1, 100_000, "Số tờ")?.into()));
    }
    if b.get("note").is_some() {
        set.push(("note", text(&b, "note", 1000).into()));
    }
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_archive_items", iid, set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc_archive.update_item", "doc_archive_file", id, "Sửa mục văn bản trong hồ sơ").await;
    reply(json!({ "ok": true }))
}
pub(super) async fn item_move(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((id, iid)): Path<(i64, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    load_editable(&svc, &u, id).await?;
    load_item(&svc, id, iid).await?;
    let up = db::s(&b, "dir") == "up";
    let mut tx = svc.begin().await?;
    let mut order: Vec<i64> = db::all(&mut tx, "SELECT id FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &p![id])
        .await
        .map_err(ise)?
        .iter()
        .map(|x| db::i(x, "id"))
        .collect();
    let at = order.iter().position(|x| *x == iid);
    let to = at.and_then(|i| if up { i.checked_sub(1) } else { Some(i + 1).filter(|j| *j < order.len()) });
    if let (Some(i), Some(j)) = (at, to) {
        order.swap(i, j);
        for (k, x) in order.iter().enumerate() {
            db::exec(&mut tx, "UPDATE doc_archive_items SET sort_order = ? WHERE id = ?", &p![k as i64 + 1, *x]).await.map_err(ise)?;
        }
    }
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.move_item", "doc_archive_file", id, "Sắp xếp mục lục hồ sơ").await;
    reply(json!({ "ok": true }))
}
pub(super) async fn item_remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((id, iid)): Path<(i64, i64)>) -> Res {
    require_csrf(&h)?;
    let f = load_editable(&svc, &u, id).await?;
    let it = load_item(&svc, id, iid).await?;
    let (kind, doc_id) = (db::s(&it, "doc_kind"), db::i(&it, "doc_id"));
    let label = doc_info(&svc, &u, &kind, doc_id).await.map_or_else(|| "văn bản".into(), |x| x.label);
    let t = now_str();
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_archive_items", iid, vec![("deleted_at", t.clone().into()), ("updated_at", t.into())]).await.map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "archive", &format!("bỏ {label} ra khỏi hồ sơ")).await.map_err(ise)?;
    hist_on(&mut tx, &kind, doc_id, u.id, "archive", &format!("bỏ ra khỏi hồ sơ {}", db::s(&f, "code"))).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.remove_item", "doc_archive_file", id, &format!("Bỏ {label}")).await;
    reply(json!({ "ok": true }))
}

// ── Mượn – trả ───────────────────────────────────────────────────────────────────────────────
pub(super) async fn lend(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    load(&svc, &u, id).await?;
    require_archivist(&u)?;
    let borrower = db::id_of(&b, "borrower_id").ok_or_else(|| bad("Thiếu người mượn"))?;
    let due = date(&b, "due_date", "Hạn trả")?.ok_or_else(|| bad("Thiếu hạn trả"))?;
    let borrowed = date(&b, "borrowed_at", "Ngày mượn")?.unwrap_or_else(today_str);
    if borrowed > today_str() {
        return Err(bad("Ngày mượn không được sau ngày hôm nay"));
    }
    if due < borrowed {
        return Err(bad("Hạn trả phải từ ngày mượn trở đi"));
    }
    if !svc.active_user(borrower).await {
        return Err(bad("Người mượn không hợp lệ"));
    }
    let purpose = text(&b, "purpose", 1000);
    let who = svc.name_of(borrower).await;
    let tail = purpose.as_ref().map(|x| format!(" ({x})")).unwrap_or_default();
    let msg = format!("cho {who} mượn, hạn trả {}{tail}", fmt_d(&due));
    let t = now_str();
    let mut tx = svc.begin().await?;
    if db::num(&mut tx, "SELECT COUNT(*) FROM doc_archive_loans WHERE file_id = ? AND status = 'borrowed' AND deleted_at IS NULL", &p![id]).await.map_err(ise)? > 0 {
        return Err(bad("Hồ sơ đang được cho mượn, chưa trả"));
    }
    let loan = db::insert(&mut tx, "doc_archive_loans", vec![
        ("file_id", id.into()),
        ("borrower_id", borrower.into()),
        ("purpose", purpose.into()),
        ("borrowed_at", borrowed.into()),
        ("due_date", due.into()),
        ("status", "borrowed".into()),
        ("lent_by", u.id.into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ])
    .await
    .map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "archive", &msg).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.lend", "doc_archive_file", id, &msg).await;
    reply(json!({ "id": loan }))
}
async fn open_loan(svc: &DocsService, u: &User, file_id: i64, loan_id: i64) -> Result<Value, Response> {
    load(svc, u, file_id).await?;
    require_archivist(u)?;
    let l = svc
        .one("SELECT * FROM doc_archive_loans WHERE id = ? AND file_id = ? AND deleted_at IS NULL", &p![loan_id, file_id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy phiếu mượn"))?;
    if db::s(&l, "status") != "borrowed" {
        return Err(bad("Hồ sơ đã được trả"));
    }
    Ok(l)
}
pub(super) async fn give_back(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((id, lid)): Path<(i64, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let l = open_loan(&svc, &u, id, lid).await?;
    let returned = date(&b, "returned_at", "Ngày trả")?.unwrap_or_else(today_str);
    if returned < db::s(&l, "borrowed_at") {
        return Err(bad("Ngày trả không được trước ngày mượn"));
    }
    if returned > today_str() {
        return Err(bad("Ngày trả không được sau ngày hôm nay"));
    }
    let late = if returned > db::s(&l, "due_date") { " (trả trễ hạn)" } else { "" };
    let msg = format!("nhận lại hồ sơ từ {}{late}", svc.name_of(db::i(&l, "borrower_id")).await);
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_archive_loans", lid, vec![
        ("status", "returned".into()),
        ("returned_at", returned.into()),
        ("received_by", u.id.into()),
        ("return_note", text(&b, "note", 1000).into()),
        ("updated_at", now_str().into()),
    ])
    .await
    .map_err(ise)?;
    hist_on(&mut tx, "archive", id, u.id, "archive", &msg).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.return", "doc_archive_file", id, &msg).await;
    reply(json!({ "ok": true }))
}
async fn remind(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((id, lid)): Path<(i64, i64)>) -> Res {
    require_csrf(&h)?;
    open_loan(&svc, &u, id, lid).await?;
    svc.one("UPDATE doc_archive_loans SET reminded_on = ? WHERE id = ? RETURNING id", &p![today_str(), lid]).await.map_err(ise)?;
    svc.audit(u.id, "doc_archive.remind", "doc_archive_file", id, "Nhắc trả hồ sơ").await;
    reply(json!({ "ok": true }))
}

/// Per-object `doc_archive_file` — Nền đăng ký vào registry trong `main.rs`.
pub struct DocArchiveEntity(pub DocsService);
#[async_trait]
impl EntityAccess for DocArchiveEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        can_view(&self.0, user, id).await
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        load(&self.0, user, id).await.is_ok_and(|f| can_edit(user, &f))
    }
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{by_doc, close, create, detail, doc_options, give_back, item_add, item_move, item_remove, lend, list, loans, remove, reopen, submit, tree, update_doc};
}

#[cfg(test)]
mod unit {
    use super::*;

    fn doc(secrecy: &str) -> Value {
        serde_json::from_str(&format!(
            r#"{{"id":7,"number":3,"year":2026,"symbol":"15/QĐ-UBND","issuer":"UBND phường","doc_date":"2026-03-02","received_date":"2026-03-05",
                "issued_date":"2026-03-04","type_code":"QD","summary":"Trích yếu riêng","pages":4,"secrecy":"{secrecy}"}}"#
        ))
        .unwrap()
    }

    #[test]
    fn nguoi_xem_duoc_nhan_du() {
        let (label, j) = doc_fields("in", 7, &doc("secret"), true, false, "");
        assert_eq!(label, "Văn bản đến số 3/2026");
        assert_eq!((j["summary"].as_str(), j["symbol"].as_str(), j["author"].as_str(), j["can_view"].as_bool()),
                   (Some("Quyết định: Trích yếu riêng"), Some("15/QĐ-UBND"), Some("UBND phường"), Some(true)));
    }

    #[test]
    fn van_ban_thuong_khong_duoc_xem_chi_mat_trich_yeu() {
        let (label, j) = doc_fields("out", 7, &doc("normal"), false, false, "BQLDA");
        assert_eq!(label, "Văn bản đi số 15/QĐ-UBND");
        assert_eq!((j["summary"].as_str(), j["symbol"].as_str(), j["author"].as_str(), j["date"].as_str(), j["can_view"].as_bool()),
                   (Some(NO_VIEW), Some("15/QĐ-UBND"), Some("BQLDA"), Some("2026-03-04"), Some(false)));
        assert!(!j.to_string().contains("Trích yếu riêng"));
    }

    #[test]
    fn van_ban_mat_khong_duoc_xem_che_ky_hieu_tac_gia_nhan() {
        for kind in ["in", "out"] {
            let (label, j) = doc_fields(kind, 7, &doc("confidential"), false, false, "BQLDA");
            let all = format!("{label} {j}");
            for leak in ["15/QĐ-UBND", "UBND phường", "BQLDA", "Trích yếu riêng"] {
                assert!(!all.contains(leak), "{kind}: lộ “{leak}” trong {all}");
            }
            assert_eq!((j["summary"].as_str(), j["symbol"].as_str(), j["author"].as_str(), j["can_view"].as_bool()), (Some("(Văn bản mật)"), Some(""), Some(""), Some(false)));
        }
        // Nhãn văn bản đến chỉ là số đến của cơ quan mình; văn bản đi mật dùng nhãn theo id.
        assert_eq!(doc_fields("in", 7, &doc("secret"), false, false, "").0, "Văn bản đến số 3/2026");
        assert_eq!(doc_fields("out", 7, &doc("secret"), false, false, "BQLDA").0, "Văn bản đi #7");
    }
}
