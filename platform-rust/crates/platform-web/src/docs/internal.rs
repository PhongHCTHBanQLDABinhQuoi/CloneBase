//! VĂN BẢN NỘI BỘ — khớp `routes-internal.js`: dự thảo → trình → văn thư cấp số theo SỔ & ban hành
//! → người nhận đọc, xác nhận; theo dõi, nhắc đọc; sửa sau ban hành (bắt buộc lý do, lưu phiên bản).
//!
//! CHƯA port: thông báo trong ứng dụng (nhắc đọc chỉ ghi `reminded_at`), tệp qua `file_ids`, CSV.

use super::db::{self, p, P};
use super::numbers;
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query, State};
use axum::routing::{get, post, put};
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;
const KIND: &str = "internal";

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/internal", get(list).post(create))
        .route("/api/docs/internal/books", get(books).post(book_create))
        .route("/api/docs/internal/books/{bid}", put(book_update).delete(book_delete))
        .route("/api/docs/internal/counts", get(counts))
        .route("/api/docs/internal/preview-symbol", get(preview_symbol))
        .route("/api/docs/registers/internal", get(register))
        .route("/api/docs/internal/{id}", get(detail).put(update_doc).delete(remove))
        .route("/api/docs/internal/{id}/submit", post(submit))
        .route("/api/docs/internal/{id}/return", post(give_back))
        .route("/api/docs/internal/{id}/issue", post(issue))
        .route("/api/docs/internal/{id}/confirm", post(confirm))
        .route("/api/docs/internal/{id}/reads", get(reads))
        .route("/api/docs/internal/{id}/remind", post(remind))
        .route("/api/docs/internal/{id}/versions", get(versions))
        .route("/api/docs/internal/{id}/amend", post(amend))
}

// ── Quyền per-object (bí danh bảng `n`) ──────────────────────────────────────────────────────
pub(super) fn visible(u: &User) -> Visible {
    let mut c = vec![
        "n.created_by = ?".to_string(),
        "n.drafter_id = ?".into(),
        "n.signer_id = ?".into(),
        "(n.status = 'issued' AND EXISTS (SELECT 1 FROM doc_internal_reads rr WHERE rr.doc_id = n.id AND rr.user_id = ?))".into(),
    ];
    let mut ps = p![u.id, u.id, u.id, u.id];
    if u.can(PERM_INT_ISSUE) {
        c.push("n.status <> 'draft'".into());
    }
    if u.can(PERM_VIEW_ALL) {
        c.push("n.status = 'issued'".into());
    }
    let md = &u.managed_dept_ids;
    if !md.is_empty() {
        c.push(format!("(n.status <> 'draft' AND n.dept_id IN ({}))", marks(md.len())));
        ps.extend(md.iter().map(|x| P::I(*x)));
    }
    Visible { sql: format!("({})", c.join(" OR ")), ps }
}
pub(super) async fn can_view(svc: &DocsService, u: &User, id: i64) -> bool {
    let v = visible(u);
    let mut ps = vec![P::I(id)];
    ps.extend(v.ps);
    svc.exists(&format!("SELECT 1 FROM doc_internal n WHERE n.id = ? AND n.deleted_at IS NULL AND {}", v.sql), &ps).await
}
async fn get_doc(svc: &DocsService, id: i64) -> Result<Value, Response> {
    svc.one("SELECT * FROM doc_internal WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy văn bản nội bộ"))
}
async fn load(svc: &DocsService, u: &User, id: i64) -> Result<Value, Response> {
    let d = get_doc(svc, id).await?;
    if !can_view(svc, u, id).await {
        return Err(deny("Bạn không có quyền xem văn bản này"));
    }
    Ok(d)
}
fn is_drafter(u: &User, d: &Value) -> bool {
    DocsService::is_drafter(u, d)
}
/// Theo dõi tình hình đọc: người soạn, người ký, văn thư, view_all, lãnh đạo phòng soạn.
fn can_track(u: &User, d: &Value) -> bool {
    is_drafter(u, d)
        || db::id_of(d, "signer_id") == Some(u.id)
        || u.can(PERM_INT_ISSUE)
        || u.can(PERM_VIEW_ALL)
        || db::id_of(d, "dept_id").is_some_and(|x| u.managed_dept_ids.contains(&x))
}
fn editable(d: &Value) -> bool {
    matches!(db::s(d, "status").as_str(), "draft" | "returned")
}
fn flag(d: &Value, k: &str) -> bool {
    d.get(k).and_then(Value::as_i64).unwrap_or(0) != 0
}

// ── Nơi nhận ─────────────────────────────────────────────────────────────────────────────────
async fn recipients(svc: &DocsService, id: i64) -> Result<(Vec<i64>, Vec<i64>), Response> {
    let rows = svc.all("SELECT user_id, dept_id FROM doc_internal_recipients WHERE doc_id = ?", &p![id]).await.map_err(ise)?;
    let pick = |k: &str| {
        let mut v: Vec<i64> = rows.iter().filter_map(|r| db::id_of(r, k)).collect();
        v.sort_unstable();
        v
    };
    Ok((pick("user_id"), pick("dept_id")))
}
async fn check_recipients(svc: &DocsService, users: &[i64], depts: &[i64]) -> Result<(), Response> {
    for x in users {
        if !svc.exists("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL", &p![*x]).await {
            return Err(bad("Người nhận không hợp lệ"));
        }
    }
    for x in depts {
        if svc.dept(*x).await.is_none() {
            return Err(bad("Phòng nhận không hợp lệ"));
        }
    }
    Ok(())
}
async fn set_recipients(c: &mut sqlx::SqliteConnection, id: i64, users: &[i64], depts: &[i64]) -> Result<(), sqlx::Error> {
    db::exec(c, "DELETE FROM doc_internal_recipients WHERE doc_id = ?", &p![id]).await?;
    for x in users {
        db::exec(c, "INSERT INTO doc_internal_recipients (doc_id, user_id) VALUES (?, ?)", &p![id, *x]).await?;
    }
    for x in depts {
        db::exec(c, "INSERT INTO doc_internal_recipients (doc_id, dept_id) VALUES (?, ?)", &p![id, *x]).await?;
    }
    Ok(())
}
/// Người nhận thực tế: cá nhân + nhân sự đang làm việc của phòng (gồm tổ trực thuộc),
/// trừ người soạn, người tạo, người ký.
async fn target_users(svc: &DocsService, d: &Value, users: &[i64], depts: &[i64]) -> Result<Vec<i64>, Response> {
    let mut all: Vec<i64> = vec![];
    for x in users {
        if svc.active_user(*x).await {
            all.push(*x);
        }
    }
    if !depts.is_empty() {
        let sql = format!(
            "WITH RECURSIVE t(id) AS (SELECT id FROM departments WHERE id IN ({}) \
             UNION SELECT c.id FROM departments c JOIN t ON c.parent_id = t.id WHERE c.deleted_at IS NULL) \
             SELECT u.id FROM users u WHERE u.status = 'active' AND u.deleted_at IS NULL AND u.username <> 'admin' AND u.department_id IN (SELECT id FROM t)",
            marks(depts.len())
        );
        let ps: Vec<P> = depts.iter().map(|x| P::I(*x)).collect();
        all.extend(svc.all(&sql, &ps).await.map_err(ise)?.iter().filter_map(|r| db::id_of(r, "id")));
    }
    let skip: Vec<i64> = ["drafter_id", "created_by", "signer_id"].iter().filter_map(|k| db::id_of(d, k)).collect();
    all.sort_unstable();
    all.dedup();
    all.retain(|x| !skip.contains(x));
    Ok(all)
}

// ── Sổ ───────────────────────────────────────────────────────────────────────────────────────
fn book_codes(b: &Value) -> Vec<String> {
    serde_json::from_str(&db::s(b, "type_codes")).unwrap_or_default()
}
async fn get_book(svc: &DocsService, id: i64) -> Option<Value> {
    svc.one("SELECT * FROM doc_internal_books WHERE id = ? AND deleted_at IS NULL", &p![id]).await.ok().flatten()
}
/// Loại văn bản phải thuộc sổ; loại đã có sổ riêng không được vào sổ "mọi loại".
async fn check_book(svc: &DocsService, book_id: i64, type_code: &str) -> Result<(), Response> {
    let b = get_book(svc, book_id).await.filter(|b| flag(b, "active")).ok_or_else(|| bad("Sổ văn bản nội bộ không tồn tại hoặc đã ngừng sử dụng"))?;
    let codes = book_codes(&b);
    if !codes.is_empty() {
        if !codes.iter().any(|c| c == type_code) {
            return Err(bad(format!("“{}” không thuộc {}", type_name(type_code), db::s(&b, "name"))));
        }
        return Ok(());
    }
    let others = svc.all("SELECT * FROM doc_internal_books WHERE deleted_at IS NULL AND active = 1 AND id <> ?", &p![book_id]).await.map_err(ise)?;
    match others.iter().find(|x| book_codes(x).iter().any(|c| c == type_code)) {
        Some(x) => Err(bad(format!("“{}” được cấp số trong {}", type_name(type_code), db::s(x, "name")))),
        None => Ok(()),
    }
}

pub(super) async fn books(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let v = visible(&u);
    let counted = svc
        .all(&format!("SELECT n.book_id, COUNT(*) AS c FROM doc_internal n WHERE n.deleted_at IS NULL AND {} GROUP BY n.book_id", v.sql), &v.ps)
        .await
        .map_err(ise)?;
    let manage = u.can(PERM_INT_ISSUE);
    let mut out = vec![];
    for mut b in svc.all("SELECT * FROM doc_internal_books WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await.map_err(ise)? {
        if !manage && !flag(&b, "active") {
            continue;
        }
        let id = db::i(&b, "id");
        b["type_codes"] = json!(book_codes(&b));
        b["doc_count"] = json!(counted.iter().find(|x| db::i(x, "book_id") == id).map_or(0, |x| db::i(x, "c")));
        if manage {
            b["issued_total"] = json!(svc.num("SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND number IS NOT NULL AND deleted_at IS NULL", &p![id]).await.map_err(ise)?);
        }
        out.push(b);
    }
    reply(json!(out))
}

/// Chuẩn hóa thân yêu cầu sổ → cột (chỉ các trường có gửi lên).
fn book_cols(b: &Value) -> Result<Vec<(&'static str, P)>, Response> {
    let mut set: Vec<(&'static str, P)> = vec![];
    if b.get("code").is_some() {
        let code = need(b, "code", 20, "mã sổ")?.to_uppercase();
        if code.len() < 2 || !code.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Err(bad("Mã sổ không hợp lệ"));
        }
        set.push(("code", code.into()));
    }
    if b.get("name").is_some() {
        set.push(("name", need(b, "name", 200, "tên sổ")?.into()));
    }
    if let Some(a) = b.get("type_codes").and_then(Value::as_array) {
        let codes: Vec<&str> = a.iter().filter_map(Value::as_str).filter(|c| type_of(c).is_some_and(|t| !t.4)).collect();
        set.push(("type_codes", json!(codes).to_string().into()));
    }
    if b.get("abbr").is_some() {
        set.push(("abbr", text(b, "abbr", 20).into()));
    }
    if b.get("suffix").is_some() {
        let s = text(b, "suffix", 20);
        if s.as_ref().is_some_and(|x| !x.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, 'Đ' | 'đ' | '.'))) {
            return Err(bad("Hậu tố ký hiệu không hợp lệ"));
        }
        set.push(("suffix", s.into()));
    }
    for k in ["dept_in_symbol", "active"] {
        if let Some(v) = b.get(k).and_then(|v| v.as_bool().or_else(|| v.as_i64().map(|x| x != 0))) {
            set.push((k, v.into()));
        }
    }
    if let Some(v) = b.get("sort_order").and_then(Value::as_i64) {
        set.push(("sort_order", v.into()));
    }
    if b.get("note").is_some() {
        set.push(("note", text(b, "note", 1000).into()));
    }
    Ok(set)
}
fn require_clerk(u: &User) -> Result<(), Response> {
    if u.can(PERM_INT_ISSUE) {
        Ok(())
    } else {
        Err(deny("Chỉ văn thư được quản lý sổ văn bản nội bộ"))
    }
}
async fn code_used(svc: &DocsService, code: &P, except: i64) -> bool {
    svc.exists("SELECT 1 FROM doc_internal_books WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[code.clone(), P::I(except)]).await
}
pub(super) async fn book_create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_clerk(&u)?;
    need(&b, "code", 20, "mã sổ")?;
    need(&b, "name", 200, "tên sổ")?;
    let mut set = book_cols(&b)?;
    if let Some((_, code)) = set.iter().find(|(k, _)| *k == "code") {
        if code_used(&svc, code, 0).await {
            return Err(bad("Mã sổ đã tồn tại"));
        }
    }
    let t = now_str();
    set.extend([("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_at", t.into())]);
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    let id = db::insert(&mut c, "doc_internal_books", set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc_internal_book.create", "doc_internal_book", id, "Thêm sổ văn bản nội bộ").await;
    reply(json!({ "id": id }))
}
async fn book_update(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(bid): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_clerk(&u)?;
    let cur = get_book(&svc, bid).await.ok_or_else(|| missing("Không tìm thấy sổ"))?;
    let mut set = book_cols(&b)?;
    if let Some((_, code @ P::S(s))) = set.iter().find(|(k, _)| *k == "code") {
        if *s != db::s(&cur, "code") {
            if svc.num("SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND deleted_at IS NULL", &p![bid]).await.map_err(ise)? > 0 {
                return Err(bad("Sổ đã có văn bản, không đổi được mã sổ"));
            }
            if code_used(&svc, code, bid).await {
                return Err(bad("Mã sổ đã tồn tại"));
            }
        }
    }
    set.push(("updated_at", now_str().into()));
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_internal_books", bid, set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc_internal_book.update", "doc_internal_book", bid, "Sửa sổ văn bản nội bộ").await;
    reply(json!({ "ok": true }))
}
pub(super) async fn book_delete(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(bid): Path<i64>) -> Res {
    require_csrf(&h)?;
    require_clerk(&u)?;
    get_book(&svc, bid).await.ok_or_else(|| missing("Không tìm thấy sổ"))?;
    if svc.num("SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND deleted_at IS NULL", &p![bid]).await.map_err(ise)? > 0 {
        return Err(bad("Sổ đã có văn bản — chỉ có thể ngừng sử dụng sổ"));
    }
    let t = now_str();
    svc.one("UPDATE doc_internal_books SET deleted_at = ?, updated_at = ? WHERE id = ? RETURNING id", &p![t.clone(), t, bid]).await.map_err(ise)?;
    svc.audit(u.id, "doc_internal_book.delete", "doc_internal_book", bid, "Xóa sổ văn bản nội bộ").await;
    reply(json!({ "ok": true }))
}

// ── Danh sách ────────────────────────────────────────────────────────────────────────────────
fn filtered(u: &User, q: &HashMap<String, String>) -> Visible {
    let v = visible(u);
    let mut wh = vec!["n.deleted_at IS NULL".to_string(), v.sql];
    let mut ps = v.ps;
    let get = |k: &str| q.get(k).map(String::as_str).filter(|x| !x.is_empty());
    let mine = "EXISTS (SELECT 1 FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.user_id = ?";
    match get("scope") {
        Some("received") => {
            wh.push(format!("n.status = 'issued' AND {mine})"));
            ps.push(P::I(u.id));
        }
        Some("unread") => {
            wh.push(format!("n.status = 'issued' AND {mine} AND ((n.require_confirm = 1 AND x.confirmed_at IS NULL) OR (n.require_confirm = 0 AND x.read_at IS NULL)))"));
            ps.push(P::I(u.id));
        }
        Some("mine") => {
            wh.push("(n.drafter_id = ? OR n.created_by = ?)".into());
            ps.extend(p![u.id, u.id]);
        }
        Some("issue") => {
            wh.push("n.status = 'pending'".into());
            if !u.can(PERM_INT_ISSUE) {
                wh.push("0".into());
            }
        }
        _ => {}
    }
    match get("status") {
        Some("open") => wh.push("n.status IN ('draft','pending','returned')".into()),
        Some(s) => {
            wh.push("n.status = ?".into());
            ps.push(P::from(s));
        }
        None => {}
    }
    if let Some(y) = get("year") {
        wh.push("COALESCE(n.year, CAST(substr(n.created_at, 1, 4) AS INTEGER)) = ?".into());
        ps.push(P::I(y.parse().unwrap_or(0)));
    }
    for (key, cond) in [
        ("book_id", "n.book_id = ?"),
        ("type_code", "n.type_code = ?"),
        ("dept_id", "n.dept_id = ?"),
        ("from", "n.issued_date >= ?"),
        ("to", "n.issued_date <= ?"),
    ] {
        if let Some(x) = get(key) {
            wh.push(cond.into());
            ps.push(P::from(x));
        }
    }
    if let Some(x) = get("q") {
        for w in unaccent(x).split_whitespace().take(8) {
            wh.push("n.search_text LIKE ?".into());
            ps.push(P::S(format!("%{w}%")));
        }
    }
    super::ext::list_filters(KIND, "n", q, &mut wh, &mut ps);
    Visible { sql: wh.join(" AND "), ps }
}

/// Tham số đầu tiên của câu này là id người xem (cột "của tôi").
const LIST_SQL: &str = "SELECT n.*, b.name AS book_name, b.code AS book_code, dp.name AS dept_name, dr.full_name AS drafter_name, \
    sg.full_name AS signer_name, ib.full_name AS issued_by_name, me.read_at AS my_read_at, me.confirmed_at AS my_confirmed_at, \
    CASE WHEN me.user_id IS NULL THEN 0 ELSE 1 END AS is_recipient, \
    (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id) AS rec_total, \
    (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.read_at IS NOT NULL) AS rec_read, \
    (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.confirmed_at IS NOT NULL) AS rec_confirmed, \
    (SELECT group_concat(tg.name, '|') FROM doc_tag_links tl JOIN doc_tags tg ON tg.id = tl.tag_id AND tg.deleted_at IS NULL WHERE tl.doc_kind = 'internal' AND tl.doc_id = n.id) AS tag_names \
    FROM doc_internal n LEFT JOIN doc_internal_books b ON b.id = n.book_id LEFT JOIN departments dp ON dp.id = n.dept_id \
    LEFT JOIN users dr ON dr.id = n.drafter_id LEFT JOIN users sg ON sg.id = n.signer_id LEFT JOIN users ib ON ib.id = n.issued_by \
    LEFT JOIN doc_internal_reads me ON me.doc_id = n.id AND me.user_id = ? WHERE ";

fn decorate(u: &User, mut d: Value) -> Value {
    let recipient = flag(&d, "is_recipient");
    let pending = recipient
        && db::s(&d, "status") == "issued"
        && db::s(&d, if flag(&d, "require_confirm") { "my_confirmed_at" } else { "my_read_at" }).is_empty();
    let track = can_track(u, &d);
    let name = type_name(&db::s(&d, "type_code"));
    let excerpt: String = db::s(&d, "content").chars().take(200).collect();
    let custom = super::ext::custom_of(&d);
    let validity = super::ext::validity_of(KIND, &d);
    let tags: Vec<String> = db::s(&d, "tag_names").split('|').filter(|x| !x.is_empty()).map(str::to_string).collect();
    if let Some(o) = d.as_object_mut() {
        o.insert("tags".into(), json!(tags));
        o.insert("custom".into(), custom);
        o.insert("validity".into(), json!(validity));
        o.remove("tag_names");
        o.remove("custom_json");
        o.insert("type_name".into(), json!(name));
        o.insert("is_recipient".into(), json!(recipient));
        o.insert("my_pending".into(), json!(pending));
        if !track {
            for k in ["rec_total", "rec_read", "rec_confirmed"] {
                o.remove(k);
            }
        }
        o.remove("search_text");
        o.remove("content");
        o.insert("excerpt".into(), json!(excerpt));
    }
    d
}

pub(super) async fn list(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let f = filtered(&u, &q);
    let limit = q.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v > 0).unwrap_or(1000).min(5000);
    let mut ps = vec![P::I(u.id)];
    ps.extend(f.ps);
    let rows = svc
        .all(
            &format!("{LIST_SQL}{} ORDER BY CASE n.status WHEN 'issued' THEN 1 ELSE 0 END, COALESCE(n.issued_date, '9999') DESC, n.year DESC, n.number DESC, n.id DESC LIMIT {limit}", f.sql),
            &ps,
        )
        .await
        .map_err(ise)?;
    if super::csv::wanted(&q) {
        let rows: Vec<Value> = rows.into_iter().map(|d| decorate(&u, d)).collect();
        return super::csv::send("van-ban-noi-bo.csv", &[("Số, ký hiệu", "symbol"), ("Ngày ban hành", "issued_date"), ("Sổ", "book_name"), ("Loại", "type_name"),
            ("Trích yếu", "summary"), ("Đơn vị soạn thảo", "dept_name"), ("Người soạn", "drafter_name"), ("Người ký", "signer_name"), ("Trạng thái", "status")], &rows);
    }
    reply(json!(rows.into_iter().map(|d| decorate(&u, d)).collect::<Vec<_>>()))
}

async fn counts(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let mut scopes = serde_json::Map::new();
    for scope in ["received", "unread", "mine", "issue"] {
        let f = filtered(&u, &HashMap::from([("scope".to_string(), scope.to_string())]));
        let n = svc.num(&format!("SELECT COUNT(*) FROM doc_internal n WHERE {}", f.sql), &f.ps).await.map_err(ise)?;
        scopes.insert(scope.into(), json!(n));
    }
    let mut out = json!({ "scopes": scopes });
    let f = filtered(&u, &HashMap::new());
    for (key, expr) in [("books", "n.book_id"), ("types", "n.type_code"), ("years", "COALESCE(n.year, CAST(substr(n.created_at, 1, 4) AS INTEGER))")] {
        let rows = svc.all(&format!("SELECT {expr} AS k, COUNT(*) AS c FROM doc_internal n WHERE {} GROUP BY k", f.sql), &f.ps).await.map_err(ise)?;
        let m: serde_json::Map<String, Value> = rows.iter().map(|x| (db::s(x, "k"), x["c"].clone())).collect();
        out[key] = Value::Object(m);
    }
    reply(out)
}

async fn preview_symbol(State(svc): Svc, AuthUser(_u): AuthUser, Query(q): Qs) -> Res {
    let num = |k: &str| q.get(k).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
    let book = num("book_id");
    if get_book(&svc, book).await.is_none() {
        return Err(bad("Sổ không hợp lệ"));
    }
    let rec = json!({ "kind": KIND, "book_id": book, "dept_id": num("dept_id"), "type_code": q.get("type_code").cloned().unwrap_or_else(|| "TB".into()) });
    let cfg = numbers::config(&svc).await;
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    let (_, next, symbol) = numbers::next_free(&mut c, &cfg, &rec, this_year()).await.map_err(ise)?;
    reply(json!({ "next": next, "symbol": symbol }))
}

/// Sổ đăng ký văn bản nội bộ (mẫu Phụ lục IV NĐ 30).
pub(super) async fn register(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    if ![PERM_VIEW_ALL, PERM_INT_ISSUE, PERM_IN_MANAGE, PERM_OUT_ISSUE].iter().any(|x| u.can(x)) {
        return Err(deny("Chỉ văn thư, lãnh đạo được xem sổ đăng ký văn bản"));
    }
    let pick = |k: &str, d: String| q.get(k).filter(|v| !v.is_empty()).map(|v| v.chars().take(10).collect()).unwrap_or(d);
    let from: String = pick("from", format!("{}-01-01", this_year()));
    let to: String = pick("to", today_str());
    if from > to {
        return Err(bad("Khoảng thời gian không hợp lệ"));
    }
    let mut sql = "SELECT n.*, b.name AS book_name, sg.full_name AS signer_name, dp.code AS dept_code FROM doc_internal n \
        LEFT JOIN doc_internal_books b ON b.id = n.book_id LEFT JOIN users sg ON sg.id = n.signer_id LEFT JOIN departments dp ON dp.id = n.dept_id \
        WHERE n.deleted_at IS NULL AND n.number IS NOT NULL AND n.issued_date BETWEEN ? AND ?"
        .to_string();
    let mut ps = p![from.clone(), to.clone()];
    if let Some(b) = q.get("book_id").and_then(|v| v.parse::<i64>().ok()).filter(|x| *x > 0) {
        sql.push_str(" AND n.book_id = ?");
        ps.push(P::I(b));
    }
    sql.push_str(" ORDER BY b.sort_order, n.book_id, n.year, n.number");
    let org = svc.org_code().await;
    let mut rows = vec![];
    for d in svc.all(&sql, &ps).await.map_err(ise)? {
        let (ru, rd) = recipients(&svc, db::i(&d, "id")).await?;
        let mut names = vec![];
        for x in rd {
            names.push(svc.dept(x).await.map(|v| db::s(&v, "name")).unwrap_or_default());
        }
        for x in ru {
            names.push(svc.name_of(x).await);
        }
        names.retain(|x| !x.is_empty());
        let code = Some(db::s(&d, "dept_code")).filter(|x| !x.is_empty()).unwrap_or_else(|| org.clone());
        let version = db::i(&d, "version");
        rows.push(json!({
            "id": d["id"], "book_name": d["book_name"], "symbol": d["symbol"], "issued_date": d["issued_date"], "number": d["number"],
            "type_summary": format!("{} – {}", type_name(&db::s(&d, "type_code")), db::s(&d, "summary")),
            "signer": db::s(&d, "signer_name"), "recipients": names.join("; "), "archive": format!("VT, {code}"), "copies": "",
            "transfer_date": db::s(&d, "issued_at").chars().take(10).collect::<String>(), "sign": "",
            "note": if version > 1 { format!("Đã sửa đổi (lần {})", version - 1) } else { String::new() },
        }));
    }
    if super::csv::wanted(&q) {
        return super::csv::send("so-van-ban-noi-bo.csv", &[("Sổ", "book_name"), ("Số, ký hiệu", "symbol"), ("Ngày tháng", "issued_date"), ("Tên loại và trích yếu", "type_summary"),
            ("Người ký", "signer"), ("Nơi nhận", "recipients"), ("Đơn vị nhận bản lưu", "archive"), ("Số lượng bản", "copies"), ("Ngày chuyển", "transfer_date"), ("Ký nhận", "sign"), ("Ghi chú", "note")], &rows);
    }
    reply(json!({ "from": from, "to": to, "rows": rows }))
}

// ── Tạo, sửa, trình, ban hành ────────────────────────────────────────────────────────────────
pub(super) async fn refresh_search(svc: &DocsService, id: i64) {
    let Ok(d) = get_doc(svc, id).await else { return };
    // Khớp `refreshSearchInt` của `service.js`: có cả TÊN SỔ nội bộ và `extraSearch`
    // (giá trị trường tùy chỉnh + tên nhãn). Thiếu hai phần này thì `?q=` tìm hụt.
    let book = match db::id_of(&d, "book_id") {
        Some(b) => svc
            .one("SELECT name FROM doc_internal_books WHERE id = ?", &p![b])
            .await
            .ok()
            .flatten()
            .map(|r| db::s(&r, "name"))
            .unwrap_or_default(),
        None => String::new(),
    };
    let parts = [
        db::s(&d, "symbol"),
        db::s(&d, "number"),
        db::s(&d, "summary"),
        type_name(&db::s(&d, "type_code")).to_string(),
        book,
        db::s(&d, "content").chars().take(2000).collect(),
        db::s(&d, "note"),
        super::ext::extra_search(svc, "internal", &d).await,
    ];
    let joined = parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" | ");
    let _ = svc.one("UPDATE doc_internal SET search_text = ? WHERE id = ? RETURNING id", &p![unaccent(&joined), id]).await;
}
fn content_of(b: &Value) -> Option<String> {
    b.get("content").and_then(Value::as_str).filter(|x| !x.is_empty()).map(|x| x.chars().take(100_000).collect())
}
async fn check_signer_user(svc: &DocsService, id: Option<i64>) -> Result<(), Response> {
    match id {
        Some(x) if !svc.active_user(x).await => Err(bad("Người ký không hợp lệ")),
        _ => Ok(()),
    }
}

pub(super) async fn create(State(svc): Svc, Ev(ev): Ev, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let book = db::id_of(&b, "book_id").ok_or_else(|| bad("Thiếu sổ văn bản"))?;
    let type_code = need(&b, "type_code", 10, "loại văn bản")?;
    if type_of(&type_code).is_none_or(|t| t.4) {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let summary = need(&b, "summary", 3000, "trích yếu")?;
    let dept_id = db::id_of(&b, "dept_id").ok_or_else(|| bad("Thiếu đơn vị soạn thảo"))?;
    check_book(&svc, book, &type_code).await?;
    if svc.dept(dept_id).await.is_none() {
        return Err(bad("Đơn vị soạn thảo không hợp lệ"));
    }
    let signer = db::id_of(&b, "signer_id");
    check_signer_user(&svc, signer).await?;
    let (ru, rd) = (ids(&b, "recipient_user_ids"), ids(&b, "recipient_dept_ids"));
    check_recipients(&svc, &ru, &rd).await?;
    let effective = date(&b, "effective_date", "Ngày hiệu lực")?;
    let expiry = date(&b, "expiry_date", "Ngày hết hiệu lực")?;
    if matches!((&effective, &expiry), (Some(a), Some(z)) if z <= a) {
        return Err(bad("Ngày hết hiệu lực phải sau ngày có hiệu lực"));
    }
    let custom = super::ext::norm_custom(&svc, KIND, &type_code, b.get("custom").filter(|v| !v.is_null()).unwrap_or(&json!({})), &json!({})).await?;
    let tag_ids = ids(&b, "tag_ids");
    let res_id = db::id_of(&b, "reservation_id");
    let t = now_str();
    let mut cols: Vec<(&str, P)> = vec![
        ("book_id", book.into()),
        ("custom_json", super::ext::stored_custom(&custom).into()),
        ("type_code", type_code.clone().into()),
        ("summary", summary.into()),
        ("content", content_of(&b).into()),
        ("dept_id", dept_id.into()),
        ("drafter_id", u.id.into()),
        ("signer_id", signer.into()),
        ("urgency", one_of(&b, "urgency", URGENCY, "Độ khẩn")?.unwrap_or_else(|| "normal".into()).into()),
        ("require_confirm", b.get("require_confirm").and_then(Value::as_bool).unwrap_or(true).into()),
        ("read_deadline", date(&b, "read_deadline", "Hạn đọc")?.into()),
        ("effective_date", effective.into()),
        ("expiry_date", expiry.into()),
        ("note", text(&b, "note", 3000).into()),
        ("status", "draft".into()),
        ("version", 1i64.into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ];
    let mut tx = svc.begin().await?;
    if let Some(r) = res_id {
        let doc = json!({ "type_code": type_code, "dept_id": dept_id, "book_id": book });
        let x = numbers::reservation_for_doc(&mut tx, &u, r, KIND, &doc).await?;
        for k in ["year", "number", "symbol"] {
            cols.push((k, P::from(&x[k])));
        }
        cols.push(("reservation_id", r.into()));
    }
    let id = db::insert(&mut tx, "doc_internal", cols).await.map_err(ise)?;
    if let Some(r) = res_id {
        numbers::mark_used(&mut tx, r, KIND, id).await.map_err(ise)?;
    }
    set_recipients(&mut tx, id, &ru, &rd).await.map_err(ise)?;
    super::ext::set_tags(&mut tx, KIND, id, &tag_ids).await.map_err(ise)?;
    hist_on(&mut tx, KIND, id, u.id, "create", "tạo dự thảo văn bản nội bộ").await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.attach_files(u.id, &b, "doc_internal", id).await; // khớp `files.attach` của Node
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_internal.create", "doc_internal", id, "Tạo văn bản nội bộ").await;

    // "Ban hành ngay" / "Trình ngay": lỗi bước này không làm mất dự thảo đã lưu.
    let want_issue = b.get("issue").and_then(Value::as_bool) == Some(true) && u.can(PERM_INT_ISSUE);
    let mut out = json!({ "id": id, "status": "draft", "symbol": Value::Null, "error": Value::Null });
    let step = if want_issue {
        Some(do_issue(&svc, &ev, &u, id, &b).await.map(|(_, symbol, _)| {
            out["symbol"] = json!(symbol);
            "issued"
        }))
    } else if b.get("submit").and_then(Value::as_bool) == Some(true) {
        Some(do_submit(&svc, &u, id).await.map(|()| "pending"))
    } else {
        None
    };
    match step {
        Some(Ok(s)) => out["status"] = json!(s),
        Some(Err(r)) => {
            let bytes = axum::body::to_bytes(r.into_body(), 64 * 1024).await.unwrap_or_default();
            out["error"] = serde_json::from_slice::<Value>(&bytes).map(|v| v["error"].clone()).unwrap_or(Value::Null);
        }
        None => {}
    }
    reply(out)
}

pub(super) async fn detail(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let d = load(&svc, &u, id).await?;
    if db::s(&d, "status") == "issued" {
        let _ = svc.one("UPDATE doc_internal_reads SET read_at = ? WHERE doc_id = ? AND user_id = ? AND read_at IS NULL RETURNING doc_id", &p![now_str(), id, u.id]).await;
    }
    let row = svc.one(&format!("{LIST_SQL} n.id = ?"), &p![u.id, id]).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản nội bộ"))?;
    let mut full = decorate(&u, row);
    full["content"] = d["content"].clone();
    let (ru, rd) = recipients(&svc, id).await?;
    full["recipient_user_ids"] = json!(ru);
    full["recipient_dept_ids"] = json!(rd);
    let mine = svc.one("SELECT read_at, confirmed_at FROM doc_internal_reads WHERE doc_id = ? AND user_id = ?", &p![id, u.id]).await.map_err(ise)?;
    full["my_read"] = json!(mine);
    full["history"] = json!(svc.history(KIND, id).await);
    full["versions"] = json!(version_list(&svc, id).await?);
    full["file_count"] = json!(svc.count_files("doc_internal", id).await);
    let drafter = is_drafter(&u, &d);
    let issuer = u.can(PERM_INT_ISSUE);
    let status = db::s(&d, "status");
    let own_draft = drafter && editable(&d);
    full["perm"] = json!({
        "edit": own_draft || (issuer && status == "pending"),
        "remove": own_draft && (db::id_of(&d, "number").is_none() || db::id_of(&d, "reservation_id").is_some()),
        "submit": own_draft,
        "return_back": issuer && status == "pending",
        "issue": issuer && (status == "pending" || own_draft),
        "confirm": mine.as_ref().is_some_and(|m| db::s(m, "confirmed_at").is_empty()) && status == "issued" && flag(&d, "require_confirm"),
        "track": can_track(&u, &d) && status == "issued",
        "amend": status == "issued" && (issuer || drafter),
        "upload": own_draft || (issuer && status != "draft"),
    });
    reply(full)
}

async fn update_doc(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    let status = db::s(&d, "status");
    if !(is_drafter(&u, &d) && editable(&d) || u.can(PERM_INT_ISSUE) && status == "pending") {
        return Err(deny(if status == "issued" {
            "Văn bản đã ban hành — dùng chức năng “Sửa sau ban hành” (bắt buộc lý do)"
        } else {
            "Bạn không được sửa văn bản ở bước này"
        }));
    }
    let has = |k: &str| b.get(k).is_some();
    let book = db::id_of(&b, "book_id").unwrap_or_else(|| db::i(&d, "book_id"));
    let type_code = text(&b, "type_code", 10).unwrap_or_else(|| db::s(&d, "type_code"));
    let dept_id = db::id_of(&b, "dept_id").unwrap_or_else(|| db::i(&d, "dept_id"));
    if db::id_of(&d, "number").is_some() && (book != db::i(&d, "book_id") || type_code != db::s(&d, "type_code") || dept_id != db::i(&d, "dept_id")) {
        return Err(bad(format!("Văn bản đã có số giữ trước {} — không đổi sổ, loại hoặc đơn vị soạn được", db::s(&d, "symbol"))));
    }
    if type_of(&type_code).is_none_or(|t| t.4) {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    check_book(&svc, book, &type_code).await?;
    if has("dept_id") && svc.dept(dept_id).await.is_none() {
        return Err(bad("Đơn vị soạn thảo không hợp lệ"));
    }
    let mut set: Vec<(&str, P)> = vec![];
    for (k, v) in [("book_id", P::I(book)), ("type_code", type_code.into()), ("dept_id", dept_id.into())] {
        if has(k) {
            set.push((k, v));
        }
    }
    if has("summary") {
        set.push(("summary", need(&b, "summary", 3000, "trích yếu")?.into()));
    }
    if has("content") {
        set.push(("content", content_of(&b).into()));
    }
    if has("signer_id") {
        let s = db::id_of(&b, "signer_id");
        check_signer_user(&svc, s).await?;
        set.push(("signer_id", s.into()));
    }
    if let Some(v) = one_of(&b, "urgency", URGENCY, "Độ khẩn")? {
        set.push(("urgency", v.into()));
    }
    if let Some(input) = b.get("custom") {
        let code = text(&b, "type_code", 10).unwrap_or_else(|| db::s(&d, "type_code"));
        let out = super::ext::norm_custom(&svc, KIND, &code, input, &super::ext::custom_of(&d)).await?;
        set.push(("custom_json", super::ext::stored_custom(&out).into()));
    }
    if let Some(v) = b.get("require_confirm").and_then(Value::as_bool) {
        set.push(("require_confirm", v.into()));
    }
    for (k, label) in [("read_deadline", "Hạn đọc"), ("effective_date", "Ngày hiệu lực"), ("expiry_date", "Ngày hết hiệu lực")] {
        if has(k) {
            set.push((k, date(&b, k, label)?.into()));
        }
    }
    if has("note") {
        set.push(("note", text(&b, "note", 3000).into()));
    }
    let rec_change = has("recipient_user_ids") || has("recipient_dept_ids");
    let (cu, cd) = recipients(&svc, id).await?;
    let nu = if has("recipient_user_ids") { ids(&b, "recipient_user_ids") } else { cu };
    let nd = if has("recipient_dept_ids") { ids(&b, "recipient_dept_ids") } else { cd };
    if rec_change {
        check_recipients(&svc, &nu, &nd).await?;
    }
    let changed: Vec<&str> = set.iter().map(|(k, _)| *k).collect();
    set.push(("updated_at", now_str().into()));
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_internal", id, set).await.map_err(ise)?;
    if has("tag_ids") {
        super::ext::set_tags(&mut tx, KIND, id, &ids(&b, "tag_ids")).await.map_err(ise)?;
    }
    if rec_change {
        set_recipients(&mut tx, id, &nu, &nd).await.map_err(ise)?;
    }
    hist_on(&mut tx, KIND, id, u.id, "update", &format!("sửa {}", if changed.is_empty() { "nơi nhận".into() } else { changed.join(", ") })).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.attach_files(u.id, &b, "doc_internal", id).await; // khớp `files.attach` của Node
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_internal.update", "doc_internal", id, "Sửa văn bản nội bộ").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    let res_id = db::id_of(&d, "reservation_id");
    if !is_drafter(&u, &d) || !editable(&d) || (db::id_of(&d, "number").is_some() && res_id.is_none()) {
        return Err(deny("Chỉ người soạn được xóa dự thảo chưa cấp số"));
    }
    let t = now_str();
    let mut set: Vec<(&str, P)> = vec![("deleted_at", t.clone().into()), ("updated_at", t.into())];
    if res_id.is_some() {
        set.extend([("number", P::N), ("symbol", P::N)]);
    }
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_internal", id, set).await.map_err(ise)?;
    if let Some(r) = res_id {
        numbers::release(&mut tx, r).await.map_err(ise)?;
    }
    hist_on(&mut tx, KIND, id, u.id, "delete", "xóa dự thảo").await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_internal.delete", "doc_internal", id, "Xóa dự thảo văn bản nội bộ").await;
    reply(json!({ "ok": true }))
}

async fn do_submit(svc: &DocsService, u: &User, id: i64) -> Result<(), Response> {
    let d = load(svc, u, id).await?;
    if !is_drafter(u, &d) {
        return Err(deny("Chỉ người soạn được trình"));
    }
    if !editable(&d) {
        return Err(bad("Văn bản đã được trình"));
    }
    let t = now_str();
    svc.one("UPDATE doc_internal SET status = 'pending', submitted_at = ?, return_reason = NULL, updated_at = ? WHERE id = ? RETURNING id", &p![t.clone(), t, id])
        .await
        .map_err(ise)?;
    svc.hist(KIND, id, u.id, "submit", "trình văn thư cấp số, ban hành").await;
    svc.audit(u.id, "doc_internal.submit", "doc_internal", id, "Trình ban hành văn bản nội bộ").await;
    Ok(())
}
async fn submit(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    do_submit(&svc, &u, id).await?;
    reply(json!({ "ok": true, "status": "pending" }))
}
pub(super) async fn give_back(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    if !u.can(PERM_INT_ISSUE) {
        return Err(deny("Chỉ văn thư được trả lại"));
    }
    if db::s(&d, "status") != "pending" {
        return Err(bad("Văn bản không ở bước chờ cấp số, ban hành"));
    }
    let reason = need(&b, "reason", 3000, "lý do trả lại")?;
    let t = now_str();
    svc.one("UPDATE doc_internal SET status = 'returned', returned_at = ?, returned_by = ?, return_reason = ?, updated_at = ? WHERE id = ? AND status = 'pending' RETURNING id",
        &p![t.clone(), u.id, reason.clone(), t, id]).await.map_err(ise)?;
    svc.hist(KIND, id, u.id, "return", &format!("trả lại: {reason}")).await;
    svc.audit(u.id, "doc_internal.return", "doc_internal", id, "Trả lại văn bản nội bộ").await;
    reply(json!({ "ok": true }))
}

/// Cấp số theo sổ & ban hành trong MỘT giao dịch → (số, ký hiệu, năm).
async fn do_issue(svc: &DocsService, ev: &Events, u: &User, id: i64, b: &Value) -> Result<(i64, String, i64), Response> {
    let d = load(svc, u, id).await?;
    if !u.can(PERM_INT_ISSUE) {
        return Err(deny("Chỉ văn thư được cấp số, ban hành văn bản nội bộ"));
    }
    let status = db::s(&d, "status");
    let reserved = db::id_of(&d, "reservation_id").is_some();
    if status == "issued" || (db::id_of(&d, "number").is_some() && !reserved) {
        return Err(bad(format!("Văn bản đã được cấp số {}", db::s(&d, "symbol"))));
    }
    if status == "draft" && !is_drafter(u, &d) {
        return Err(bad("Dự thảo chưa được trình ban hành"));
    }
    if db::s(&d, "content").trim().is_empty() && svc.count_files("doc_internal", id).await == 0 {
        return Err(bad("Cần có nội dung hoặc tệp văn bản (bản đã ký) trước khi ban hành"));
    }
    let issued = date(b, "issued_date", "Ngày ban hành")?.unwrap_or_else(today_str);
    if issued > today_str() {
        return Err(bad("Ngày ban hành không được sau ngày hôm nay"));
    }
    let (ru, rd) = recipients(svc, id).await?;
    let targets = target_users(svc, &d, &ru, &rd).await?;
    if targets.is_empty() {
        return Err(bad("Chưa có nơi nhận (phòng hoặc cá nhân)"));
    }
    let year: i64 = issued[..4].parse().unwrap_or_else(|_| this_year());
    let cfg = numbers::config(svc).await;
    let t = now_str();
    let mut tx = svc.begin().await?;
    // Đọc lại trong giao dịch: người khác có thể vừa ban hành.
    let cur = db::one(&mut tx, "SELECT * FROM doc_internal WHERE id = ? AND deleted_at IS NULL AND status <> 'issued'", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| bad("Văn bản đã được cấp số"))?;
    let rec = json!({ "kind": KIND, "book_id": cur["book_id"], "type_code": cur["type_code"], "dept_id": cur["dept_id"] });
    let (number, symbol) = match db::id_of(&cur, "number") {
        Some(n) => {
            if db::i(&cur, "year") != year {
                return Err(bad(format!("Số {} được giữ cho năm {} — ngày ban hành phải thuộc năm đó", db::s(&cur, "symbol"), db::i(&cur, "year"))));
            }
            (n, db::s(&cur, "symbol"))
        }
        None => {
            let (_, n, symbol) = numbers::next_free(&mut tx, &cfg, &rec, year).await.map_err(ise)?;
            numbers::bump_seq(&mut tx, &rec, year, "", n).await.map_err(ise)?;
            (n, symbol)
        }
    };
    db::update(&mut tx, "doc_internal", id, vec![
        ("year", year.into()),
        ("number", number.into()),
        ("symbol", symbol.clone().into()),
        ("issued_date", issued.clone().into()),
        ("issued_at", t.clone().into()),
        ("issued_by", u.id.into()),
        ("status", "issued".into()),
        ("updated_at", t.clone().into()),
    ])
    .await
    .map_err(ise)?;
    for x in &targets {
        db::exec(&mut tx, "INSERT OR IGNORE INTO doc_internal_reads (doc_id, user_id, added_at) VALUES (?, ?, ?)", &p![id, *x, t.clone()]).await.map_err(ise)?;
    }
    hist_on(&mut tx, KIND, id, u.id, "issue", &format!("cấp số {symbol} ngày {}, ban hành tới {} người nhận", fmt_d(&issued), targets.len())).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    refresh_search(svc, id).await;
    super::ext::apply_pending(svc, u, KIND, id).await;
    svc.audit(u.id, "doc_internal.issue", "doc_internal", id, &format!("Cấp số, ban hành {symbol}")).await;
    ev.emit("docs.internal.issued", json!({ "id": id, "type": "doc_internal", "title": format!("{symbol}: {}", db::s(&d, "summary")).chars().take(300).collect::<String>(),
        "actor_id": u.id, "symbol": symbol, "number": number, "year": year, "recipients": targets.len(), "link": format!("/docs/internal/{id}") }));
    Ok((number, symbol, year))
}
pub(super) async fn issue(State(svc): Svc, Ev(ev): Ev, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let (number, symbol, year) = do_issue(&svc, &ev, &u, id, &b).await?;
    reply(json!({ "ok": true, "number": number, "symbol": symbol, "year": year }))
}

// ── Đọc, xác nhận, nhắc đọc ──────────────────────────────────────────────────────────────────
pub(super) async fn confirm(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    if db::s(&d, "status") != "issued" {
        return Err(bad("Văn bản chưa ban hành"));
    }
    let t = now_str();
    let row = svc
        .one("UPDATE doc_internal_reads SET read_at = COALESCE(read_at, ?), confirmed_at = COALESCE(confirmed_at, ?) WHERE doc_id = ? AND user_id = ? RETURNING confirmed_at", &p![t.clone(), t, id, u.id])
        .await
        .map_err(ise)?
        .ok_or_else(|| deny("Bạn không thuộc nơi nhận văn bản này"))?;
    svc.audit(u.id, "doc_internal.confirm", "doc_internal", id, "Xác nhận đã đọc").await;
    reply(json!({ "ok": true, "confirmed_at": row["confirmed_at"] }))
}
pub(super) async fn reads(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let d = load(&svc, &u, id).await?;
    if !can_track(&u, &d) {
        return Err(deny("Bạn không được xem tình hình đọc văn bản này"));
    }
    let items = svc
        .all(
            "SELECT r.user_id, r.read_at, r.confirmed_at, r.reminded_at, r.remind_count, r.added_at, u.full_name, u.title, u.avatar_color, dp.name AS department_name \
             FROM doc_internal_reads r JOIN users u ON u.id = r.user_id LEFT JOIN departments dp ON dp.id = u.department_id \
             WHERE r.doc_id = ? ORDER BY dp.sort_order, u.sort_order, u.full_name",
            &p![id],
        )
        .await
        .map_err(ise)?;
    let done = |k: &str| items.iter().filter(|x| !db::s(x, k).is_empty()).count();
    reply(json!({ "require_confirm": flag(&d, "require_confirm"), "read_deadline": d["read_deadline"], "total": items.len(),
                  "read": done("read_at"), "confirmed": done("confirmed_at"), "items": items }))
}
pub(super) async fn remind(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    if !can_track(&u, &d) {
        return Err(deny("Bạn không được nhắc đọc văn bản này"));
    }
    if db::s(&d, "status") != "issued" {
        return Err(bad("Văn bản chưa ban hành"));
    }
    let col = if flag(&d, "require_confirm") { "confirmed_at" } else { "read_at" };
    let pick = ids(&b, "user_ids");
    let targets: Vec<i64> = svc
        .all(&format!("SELECT user_id FROM doc_internal_reads WHERE doc_id = ? AND {col} IS NULL"), &p![id])
        .await
        .map_err(ise)?
        .iter()
        .map(|x| db::i(x, "user_id"))
        .filter(|x| pick.is_empty() || pick.contains(x))
        .collect();
    for x in &targets {
        svc.one("UPDATE doc_internal_reads SET reminded_at = ?, remind_count = remind_count + 1 WHERE doc_id = ? AND user_id = ? RETURNING doc_id", &p![now_str(), id, *x])
            .await
            .map_err(ise)?;
    }
    svc.hist(KIND, id, u.id, "remind", &format!("nhắc {} người đọc", targets.len())).await;
    svc.audit(u.id, "doc_internal.remind", "doc_internal", id, "Nhắc đọc văn bản nội bộ").await;
    reply(json!({ "ok": true, "count": targets.len() }))
}

// ── Phiên bản, sửa sau ban hành ──────────────────────────────────────────────────────────────
async fn version_list(svc: &DocsService, id: i64) -> Result<Vec<Value>, Response> {
    let rows = svc
        .all(
            "SELECT v.id, v.version, v.reason, v.changes, v.created_at, v.created_by, u.full_name AS user_name FROM doc_versions v \
             LEFT JOIN users u ON u.id = v.created_by WHERE v.doc_kind = 'internal' AND v.doc_id = ? ORDER BY v.version DESC, v.id DESC",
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
    load(&svc, &u, id).await?;
    reply(json!(version_list(&svc, id).await?))
}

pub(super) async fn amend(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, id).await?;
    if db::s(&d, "status") != "issued" {
        return Err(bad("Chỉ áp dụng cho văn bản đã ban hành"));
    }
    if !u.can(PERM_INT_ISSUE) && !is_drafter(&u, &d) {
        return Err(deny("Chỉ văn thư hoặc người soạn được sửa văn bản sau ban hành"));
    }
    let reason = need(&b, "reason", 2000, "lý do sửa đổi")?;
    let has = |k: &str| b.get(k).is_some();
    let mut set: Vec<(&str, &str, P)> = vec![];
    if has("summary") {
        set.push(("summary", "Trích yếu", need(&b, "summary", 3000, "trích yếu")?.into()));
    }
    if has("content") {
        set.push(("content", "Nội dung", content_of(&b).into()));
    }
    if has("signer_id") {
        let s = db::id_of(&b, "signer_id");
        check_signer_user(&svc, s).await?;
        set.push(("signer_id", "Người ký", s.into()));
    }
    if let Some(v) = one_of(&b, "urgency", URGENCY, "Độ khẩn")? {
        set.push(("urgency", "Độ khẩn", v.into()));
    }
    if let Some(v) = b.get("require_confirm").and_then(Value::as_bool) {
        set.push(("require_confirm", "Yêu cầu xác nhận đã đọc", v.into()));
    }
    for (k, label) in [("read_deadline", "Hạn đọc"), ("effective_date", "Ngày hiệu lực")] {
        if has(k) {
            set.push((k, label, date(&b, k, label)?.into()));
        }
    }
    if has("note") {
        set.push(("note", "Ghi chú", text(&b, "note", 3000).into()));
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
    let mut changes = vec![];
    let mut cols: Vec<(&str, P)> = vec![];
    for (k, label, v) in set {
        let after = match &v {
            P::I(x) => x.to_string(),
            P::S(x) => x.clone(),
            P::N => String::new(),
        };
        let before = db::s(&d, k);
        if before != after {
            changes.push(json!({ "field": k, "label": label, "before": shown(&svc, k, &before).await, "after": shown(&svc, k, &after).await }));
            cols.push((k, v));
        }
    }
    let (cu, cd) = recipients(&svc, id).await?;
    let nu = if has("recipient_user_ids") { ids(&b, "recipient_user_ids") } else { cu.clone() };
    let nd = if has("recipient_dept_ids") { ids(&b, "recipient_dept_ids") } else { cd.clone() };
    let rec_changed = nu != cu || nd != cd;
    let mut targets = vec![];
    if rec_changed {
        check_recipients(&svc, &nu, &nd).await?;
        targets = target_users(&svc, &d, &nu, &nd).await?;
        changes.push(json!({ "field": "recipients", "label": "Nơi nhận", "before": super::outgoing::rec_text(&svc, &cu, &cd).await, "after": super::outgoing::rec_text(&svc, &nu, &nd).await }));
    }
    let new_files = super::outgoing::own_new_files(&svc, &u, &b).await?;
    if !new_files.is_empty() {
        changes.push(json!({ "field": "files", "label": "Tệp đính kèm", "before": "", "after": new_files }));
    }
    if changes.is_empty() {
        return Err(bad("Không có nội dung nào thay đổi"));
    }
    let version = db::i(&d, "version").max(1);
    let snapshot = json!({ "summary": d["summary"], "content": d["content"], "signer_id": d["signer_id"], "urgency": d["urgency"],
        "require_confirm": d["require_confirm"], "read_deadline": d["read_deadline"], "effective_date": d["effective_date"], "note": d["note"],
        "issued_date": d["issued_date"], "symbol": d["symbol"], "version": version, "recipient_user_ids": cu, "recipient_dept_ids": cd });
    let reconfirm = b.get("reconfirm").and_then(Value::as_bool) == Some(true);
    let t = now_str();
    let mut tx = svc.begin().await?;
    db::insert(&mut tx, "doc_versions", vec![
        ("doc_kind", KIND.into()),
        ("doc_id", id.into()),
        ("version", version.into()),
        ("snapshot", snapshot.to_string().into()),
        ("changes", Value::Array(changes.clone()).to_string().into()),
        ("reason", reason.clone().into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
    ])
    .await
    .map_err(ise)?;
    cols.extend([("version", P::I(version + 1)), ("updated_at", t.clone().into())]);
    db::update(&mut tx, "doc_internal", id, cols).await.map_err(ise)?;
    if rec_changed {
        set_recipients(&mut tx, id, &nu, &nd).await.map_err(ise)?;
        for x in &targets {
            db::exec(&mut tx, "INSERT OR IGNORE INTO doc_internal_reads (doc_id, user_id, added_at) VALUES (?, ?, ?)", &p![id, *x, t.clone()]).await.map_err(ise)?;
        }
    }
    if reconfirm {
        db::exec(&mut tx, "UPDATE doc_internal_reads SET read_at = NULL, confirmed_at = NULL, reminded_at = NULL WHERE doc_id = ?", &p![id]).await.map_err(ise)?;
    }
    let labels: Vec<String> = changes.iter().map(|c| db::s(c, "label").to_lowercase()).collect();
    hist_on(&mut tx, KIND, id, u.id, "amend", &format!("sửa đổi sau ban hành (phiên bản {}): {}. Lý do: {reason}", version + 1, labels.join(", "))).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.attach_files(u.id, &b, "doc_internal", id).await;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_internal.amend", "doc_internal", id, &format!("Sửa sau ban hành: {reason}")).await;
    reply(json!({ "ok": true, "version": version + 1 }))
}

/// Giá trị hiển thị trong lịch sử sửa đổi (khớp `disp` của Node): tên người ký, nhãn độ khẩn, Có/Không, ngày dd/mm/yyyy.
async fn shown(svc: &DocsService, field: &str, v: &str) -> String {
    if v.is_empty() {
        return String::new();
    }
    match field {
        "signer_id" => svc.name_of(v.parse().unwrap_or(0)).await,
        "urgency" => super::meta::URGENCY.iter().find(|x| x.0 == v).map_or(v, |x| x.1).to_string(),
        "require_confirm" => if matches!(v, "0" | "false") { "Không" } else { "Có" }.to_string(),
        "read_deadline" | "effective_date" | "issued_date" if v.len() == 10 => format!("{}/{}/{}", &v[8..], &v[5..7], &v[..4]),
        _ => v.chars().take(20_000).collect(),
    }
}

/// Per-object `doc_internal` — Nền đăng ký vào registry trong `main.rs`.
pub struct DocInternalEntity(pub DocsService);
#[async_trait]
impl EntityAccess for DocInternalEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        can_view(&self.0, user, id).await
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Ok(d) = load(&self.0, user, id).await else { return false };
        is_drafter(user, &d) && editable(&d) || user.can(PERM_INT_ISSUE) && db::s(&d, "status") != "draft"
    }
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{amend, books, book_create, book_delete, confirm, create, detail, give_back, issue, list, reads, register, remind, remove, versions};
}
