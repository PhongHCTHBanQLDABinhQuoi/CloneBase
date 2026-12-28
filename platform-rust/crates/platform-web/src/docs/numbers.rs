//! GIỮ SỐ – DUYỆT CẤP SỐ (`routes-numbers.js`) + bộ sinh số, ký hiệu DÙNG CHUNG cho văn bản đi/nội bộ.
//!
//! Mọi hàm cấp số chạy trên kết nối của giao dịch `BEGIN IMMEDIATE` (khoản 1 Điều 15 NĐ 30: số và
//! ký hiệu duy nhất trong năm).
//!
//! Lớp 1: `docs.outgoing.issue` (dãy văn bản đi), `docs.internal.issue` (sổ nội bộ); ai đăng nhập cũng
//! tạo được yêu cầu. Lớp 2 ([`DocNumberResEntity`]): người yêu cầu hoặc văn thư đúng loại. Phiếu giữ số của
//! văn bản MẬT áp quy tắc văn bản mật: văn thư phải có ĐÚNG quyền cấp số — quyền `*` của quản trị không thỏa.

use super::db::{self, p, P};
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query, State};
use axum::routing::{get, post};
use sqlx::SqliteConnection;
use std::collections::HashMap;

type Svc = State<DocsService>;
type Qs = Query<HashMap<String, String>>;

const RES_STATUS: &[(&str, &str)] = &[
    ("pending", "Chờ duyệt cấp số"),
    ("approved", "Đã cấp số, chưa dùng"),
    ("used", "Đã dùng"),
    ("rejected", "Từ chối"),
    ("cancelled", "Đã hủy"),
];

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/numbers", get(list).post(create))
        .route("/api/docs/numbers/counts", get(counts))
        .route("/api/docs/numbers/suggest", get(suggest))
        .route("/api/docs/numbers/{id}", get(detail))
        .route("/api/docs/numbers/{id}/approve", post(approve))
        .route("/api/docs/numbers/{id}/reject", post(reject))
        .route("/api/docs/numbers/{id}/cancel", post(cancel))
}

// ── Sinh số, ký hiệu ─────────────────────────────────────────────────────────────────────────
/// Cấu hình ký hiệu, đọc TRƯỚC khi mở giao dịch.
pub(crate) struct NumberCfg {
    pub org: String,
    separate: Vec<String>,
    secret_series: bool,
}
pub(crate) async fn config(svc: &DocsService) -> NumberCfg {
    NumberCfg {
        org: svc.org_code().await,
        separate: svc
            .setting("docs.separate_series")
            .await
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default(),
        secret_series: svc.setting("docs.secret_series").await != Some(Value::Bool(false)),
    }
}
/// Dãy số văn bản đi: `MAT` (mật) · mã loại (dãy riêng) · `CHUNG`.
pub(crate) fn series_for(cfg: &NumberCfg, secrecy: &str, type_code: &str) -> String {
    if !matches!(secrecy, "" | "normal") && cfg.secret_series {
        "MAT".into()
    } else if cfg.separate.iter().any(|x| x == type_code) {
        type_code.to_string()
    } else {
        "CHUNG".into()
    }
}
pub(super) async fn dept_code(c: &mut SqliteConnection, dept_id: i64) -> Result<String, sqlx::Error> {
    Ok(db::one(c, "SELECT code FROM departments WHERE id = ? AND deleted_at IS NULL", &p![dept_id])
        .await?
        .map(|d| db::s(&d, "code"))
        .unwrap_or_default())
}
pub(super) async fn book_on(c: &mut SqliteConnection, id: i64) -> Result<Option<Value>, sqlx::Error> {
    db::one(c, "SELECT * FROM doc_internal_books WHERE id = ? AND deleted_at IS NULL", &p![id]).await
}
/// `<số 2 chữ số>/<viết tắt>-<mã CQ>[-<mã phòng>][-<hậu tố sổ>]`. `rec` cần `kind,type_code,dept_id,book_id`.
pub(crate) async fn make_symbol(c: &mut SqliteConnection, cfg: &NumberCfg, rec: &Value, number: i64) -> Result<String, sqlx::Error> {
    let type_abbr = type_of(&db::s(rec, "type_code")).map_or("", |t| t.2).to_string();
    let mut parts: Vec<String> = vec![];
    if db::s(rec, "kind") == "internal" {
        let book = book_on(c, db::i(rec, "book_id")).await?.ok_or(sqlx::Error::RowNotFound)?;
        let abbr = Some(db::s(&book, "abbr")).filter(|a| !a.is_empty()).unwrap_or(type_abbr);
        parts.push(abbr);
        parts.push(cfg.org.clone());
        if db::i(&book, "dept_in_symbol") != 0 {
            parts.push(dept_code(c, db::i(rec, "dept_id")).await?);
        }
        parts.push(db::s(&book, "suffix"));
    } else {
        parts.push(type_abbr);
        parts.push(cfg.org.clone());
        parts.push(dept_code(c, db::i(rec, "dept_id")).await?);
    }
    parts.retain(|x| !x.is_empty());
    Ok(format!("{number:02}/{}", parts.join("-")))
}

/// Kiểm trùng số/ký hiệu — trả lý do trùng hoặc None.
pub(super) async fn taken(
    c: &mut SqliteConnection,
    cfg: &NumberCfg,
    rec: &Value,
    year: i64,
    series: &str,
    n: i64,
    except_res: i64,
) -> Result<Option<String>, sqlx::Error> {
    let symbol = make_symbol(c, cfg, rec, n).await?;
    if db::s(rec, "kind") == "internal" {
        let book = db::i(rec, "book_id");
        if db::num(c, "SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND year = ? AND number = ?", &p![book, year, n]).await? > 0 {
            return Ok(Some(format!("Số {n} đã cấp trong sổ này năm {year}")));
        }
        if db::num(c, "SELECT COUNT(*) FROM doc_number_reservations WHERE kind = 'internal' AND book_id = ? AND year = ? AND number = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?",
            &p![book, year, n, except_res]).await? > 0 {
            return Ok(Some(format!("Số {n} đã được giữ cho yêu cầu khác")));
        }
    } else {
        if db::num(c, "SELECT COUNT(*) FROM doc_outgoing WHERE year = ? AND series = ? AND number = ?", &p![year, series, n]).await? > 0 {
            return Ok(Some(format!("Số {n} đã cấp cho văn bản đi khác trong năm {year}")));
        }
        if db::num(c, "SELECT COUNT(*) FROM doc_number_reservations WHERE kind = 'out' AND year = ? AND series = ? AND number = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?",
            &p![year, series, n, except_res]).await? > 0 {
            return Ok(Some(format!("Số {n} đã được giữ cho yêu cầu khác")));
        }
    }
    if db::num(c, "SELECT (SELECT COUNT(*) FROM doc_outgoing WHERE year = ? AND symbol = ?) + (SELECT COUNT(*) FROM doc_internal WHERE year = ? AND symbol = ?)",
        &p![year, symbol.clone(), year, symbol.clone()]).await? > 0 {
        return Ok(Some(format!("Ký hiệu {symbol} đã tồn tại trong năm {year}")));
    }
    if db::num(c, "SELECT COUNT(*) FROM doc_number_reservations WHERE year = ? AND symbol = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?",
        &p![year, symbol.clone(), except_res]).await? > 0 {
        return Ok(Some(format!("Ký hiệu {symbol} đã được giữ")));
    }
    Ok(None)
}

/// Số kế tiếp còn trống → (dãy, số, ký hiệu). KHÔNG ghi CSDL.
pub(crate) async fn next_free(
    c: &mut SqliteConnection,
    cfg: &NumberCfg,
    rec: &Value,
    year: i64,
) -> Result<(String, i64, String), sqlx::Error> {
    let (series, start) = if db::s(rec, "kind") == "internal" {
        let book = db::i(rec, "book_id");
        let seq = db::num(c, "SELECT last_number FROM doc_internal_seq WHERE book_id = ? AND year = ?", &p![book, year]).await?;
        let used = db::num(c, "SELECT MAX(number) FROM doc_internal WHERE book_id = ? AND year = ?", &p![book, year]).await?;
        (String::new(), seq.max(used))
    } else {
        let series = series_for(cfg, &db::s(rec, "secrecy"), &db::s(rec, "type_code"));
        let seq = db::num(c, "SELECT last_number FROM doc_number_seq WHERE year = ? AND series = ?", &p![year, series.clone()]).await?;
        let used = db::num(c, "SELECT MAX(number) FROM doc_outgoing WHERE year = ? AND series = ?", &p![year, series.clone()]).await?;
        (series, seq.max(used))
    };
    let mut n = start + 1;
    while taken(c, cfg, rec, year, &series, n, 0).await?.is_some() {
        n += 1;
    }
    let symbol = make_symbol(c, cfg, rec, n).await?;
    Ok((series, n, symbol))
}

/// Ghi nhận số đã dùng vào bộ đếm (không bao giờ lùi).
pub(crate) async fn bump_seq(c: &mut SqliteConnection, rec: &Value, year: i64, series: &str, n: i64) -> Result<(), sqlx::Error> {
    if db::s(rec, "kind") == "internal" {
        db::exec(c, "INSERT INTO doc_internal_seq (book_id, year, last_number, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(book_id, year) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at",
            &p![db::i(rec, "book_id"), year, n, now_str()]).await?;
    } else {
        db::exec(c, "INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(year, series) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at",
            &p![year, series, n, now_str()]).await?;
    }
    Ok(())
}

/// Số đã giữ dùng cho văn bản mới: đúng người, đúng loại, chưa dùng.
pub(crate) async fn reservation_for_doc(
    c: &mut SqliteConnection,
    u: &User,
    res_id: i64,
    kind: &str,
    doc: &Value,
) -> Result<Value, Response> {
    let r = db::one(c, "SELECT * FROM doc_number_reservations WHERE id = ? AND deleted_at IS NULL", &p![res_id])
        .await
        .map_err(ise)?
        .ok_or_else(|| bad("Không tìm thấy số đã giữ"))?;
    if db::s(&r, "kind") != kind || db::s(&r, "status") != "approved" || db::id_of(&r, "used_id").is_some() {
        return Err(bad("Số đã giữ không còn dùng được"));
    }
    if !can_see(u, &r) {
        return Err(deny("Số này được giữ cho người khác"));
    }
    let same = db::s(&r, "type_code") == db::s(doc, "type_code")
        && db::i(&r, "dept_id") == db::i(doc, "dept_id")
        && (kind == "internal" && db::i(&r, "book_id") == db::i(doc, "book_id")
            || kind == "out" && db::s(&r, "secrecy") == db::s(doc, "secrecy"));
    if !same {
        return Err(bad(format!("Số {} được giữ cho loại văn bản, đơn vị soạn hoặc độ mật khác", db::s(&r, "symbol"))));
    }
    Ok(r)
}
pub(crate) async fn mark_used(c: &mut SqliteConnection, res_id: i64, kind: &str, doc_id: i64) -> Result<(), sqlx::Error> {
    let t = now_str();
    db::exec(c, "UPDATE doc_number_reservations SET status = 'used', used_kind = ?, used_id = ?, used_at = ?, updated_at = ? WHERE id = ?",
        &p![kind, doc_id, t.clone(), t, res_id]).await?;
    Ok(())
}
/// Trả số đã giữ về "đã cấp, chưa dùng" (khi xóa dự thảo).
pub(crate) async fn release(c: &mut SqliteConnection, res_id: i64) -> Result<(), sqlx::Error> {
    db::exec(c, "UPDATE doc_number_reservations SET status = 'approved', used_kind = NULL, used_id = NULL, used_at = NULL, updated_at = ? WHERE id = ? AND status = 'used'",
        &p![now_str(), res_id]).await?;
    Ok(())
}

// ── API dịch vụ cho module khác (esign /number) ───────────────────────────────────────────────
// Ba hàm dưới trả DỮ LIỆU thuần (không bọc Response HTTP) để esign gọi khi port /number. Khớp
// `ctx.docsService.{getReservation, reserveNumber, numberOutgoing}` của Node. `mark_used` đã có ở trên
// (ứng với `markReservationUsed`).

/// Đọc trạng thái một yêu cầu giữ số (module khác dùng để chờ văn thư duyệt). `None` nếu không có/đã xóa.
/// Dữ liệu thuần: id, status, year, symbol, number… (khớp `pubRes` của Node, bỏ trường nội bộ).
// `allow(dead_code)`: điểm vào cho esign /number (chưa port) — sẽ được gọi khi esign nối native.
#[allow(dead_code)]
pub(crate) async fn get_reservation(svc: &DocsService, id: i64) -> Result<Option<Value>, sqlx::Error> {
    svc.one(
        "SELECT id, kind, status, number, symbol, year, series, book_id, type_code, dept_id, summary, \
         used_kind, used_id, source_module, source_type, source_id, decided_at \
         FROM doc_number_reservations WHERE id = ? AND deleted_at IS NULL",
        &p![id],
    )
    .await
}

/// Xin giữ số (và cấp ngay nếu `immediate=true` và người gọi có quyền văn thư) — lõi của route `create`.
/// `b` nhận cùng khuôn body route: `kind, type_code, dept_id, summary, secrecy, book_id?, expected_date?,
/// note?, source_module?, source_type?, source_id?, immediate?, number?`. Trả bản ghi yêu cầu (gồm
/// `status, symbol, id, year…`). KHÔNG cấp ngay khi thiếu quyền → trả yêu cầu `pending`.
pub(crate) async fn reserve_number(svc: &DocsService, u: &User, b: &Value) -> Result<Value, Response> {
    let r0 = norm_input(svc, b).await?;
    let t = now_str();
    let immediate = b.get("immediate").and_then(Value::as_bool).unwrap_or(false) && can_issue_kind(u, &db::s(&r0, "kind"));
    let mut cols: Vec<(&str, P)> = ["kind", "book_id", "type_code", "dept_id", "secrecy", "summary", "expected_date", "note"]
        .iter()
        .map(|k| (*k, P::from(&r0[*k])))
        .collect();
    cols.push(("source_module", text(b, "source_module", 40).into()));
    cols.push(("source_type", text(b, "source_type", 60).into()));
    cols.push(("source_id", db::id_of(b, "source_id").into()));
    cols.extend([
        ("status", "pending".into()),
        ("requested_by", u.id.into()),
        ("requested_at", t.clone().into()),
        ("created_at", t.clone().into()),
        ("updated_at", t.into()),
    ]);
    let mut conn = svc.pg.acquire().await.map_err(ise)?;
    let id = db::insert(&mut conn, "doc_number_reservations", cols).await.map_err(ise)?;
    drop(conn);
    svc.audit(u.id, "doc_number.request", "doc_number", id, "Yêu cầu giữ số").await;
    if immediate {
        allocate(svc, u, id, db::id_of(b, "number"), None, None).await
    } else {
        get_res(svc, id).await
    }
}

/// Văn thư cấp số văn bản đi (dùng khi điền số vào PDF trong luồng ký điện tử). Trả
/// `{symbol, number, year, issued_date}`. Giữ y hệt hành vi route `outgoing::number` (bỏ CSRF): kiểm
/// quyền cấp số đi, kiểm per-object, đã cấp+phát hành → lỗi, ngày ban hành hợp lệ; cấp (hoặc dùng số
/// đã giữ) qua `outgoing::do_number`. `issued_date` rỗng → hôm nay.
pub(crate) async fn number_outgoing(svc: &DocsService, u: &User, out_id: i64, issued_date: &str) -> Result<Value, Response> {
    crate::auth::forbid_unless(u, PERM_OUT_ISSUE)?;
    let d = svc.load_out(u, out_id).await?;
    if db::id_of(&d, "number").is_some() && !db::s(&d, "issued_date").is_empty() {
        return Err(bad(format!("Văn bản đã được cấp số {}", db::s(&d, "symbol"))));
    }
    let issued = {
        let v = json!({ "issued_date": issued_date });
        match date(&v, "issued_date", "Ngày ban hành")? {
            Some(x) if x > today_str() => return Err(bad("Ngày ban hành không được sau ngày hôm nay")),
            Some(x) => x,
            None => today_str(),
        }
    };
    let cfg = config(svc).await;
    let mut tx = svc.begin().await?;
    let (n, symbol, year) = super::outgoing::do_number(&mut tx, &cfg, u, out_id, &issued).await?;
    tx.commit().await.map_err(ise)?;
    super::outgoing::refresh_search(svc, out_id).await;
    svc.audit(u.id, "doc_outgoing.number", "doc_outgoing", out_id, &format!("Cấp số {symbol}")).await;
    Ok(json!({ "symbol": symbol, "number": n, "year": year, "issued_date": issued }))
}

// ── Yêu cầu giữ số ───────────────────────────────────────────────────────────────────────────
fn can_issue_kind(u: &User, kind: &str) -> bool {
    u.can(if kind == "out" { PERM_OUT_ISSUE } else { PERM_INT_ISSUE })
}
fn is_secret(r: &Value) -> bool {
    !matches!(db::s(r, "secrecy").as_str(), "" | "normal")
}
/// Văn thư được XỬ LÝ một phiếu giữ số (xem đủ, duyệt, từ chối, hủy, dùng số). Phiếu của văn bản MẬT (độ mật
/// khác `normal`) áp quy tắc văn bản mật: phải có ĐÚNG quyền cấp số của loại sổ đó — quyền `*` của quản trị
/// KHÔNG thỏa. Khớp `svc.resIssuer` của Node.
fn res_issuer(u: &User, r: &Value) -> bool {
    let kind = db::s(r, "kind");
    if is_secret(r) {
        has_exact_perm(u, if kind == "out" { PERM_OUT_ISSUE } else { PERM_INT_ISSUE })
    } else {
        can_issue_kind(u, &kind)
    }
}
/// Xem được phiếu giữ số: người yêu cầu, hoặc văn thư được xử lý phiếu đó (khớp `svc.canSeeRes`).
pub(super) fn can_see(u: &User, r: &Value) -> bool {
    db::id_of(r, "requested_by") == Some(u.id) || res_issuer(u, r)
}
pub(super) async fn get_res(svc: &DocsService, id: i64) -> Result<Value, Response> {
    svc.one("SELECT * FROM doc_number_reservations WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy yêu cầu giữ số"))
}

/// Duyệt cấp số trong MỘT giao dịch: kiểm lại trạng thái → chọn số → ghi → cập nhật bộ đếm.
pub(super) async fn allocate(svc: &DocsService, u: &User, id: i64, chosen: Option<i64>, chosen_year: Option<i64>, note: Option<String>) -> Result<Value, Response> {
    let cfg = config(svc).await;
    let mut tx = svc.begin().await?;
    let r = db::one(&mut tx, "SELECT * FROM doc_number_reservations WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .ok_or_else(|| missing("Không tìm thấy yêu cầu giữ số"))?;
    if db::s(&r, "status") != "pending" {
        return Err(bad("Yêu cầu không ở trạng thái chờ duyệt"));
    }
    let year = match chosen_year {
        Some(y) if !(2000..=2100).contains(&y) => return Err(bad("Năm không hợp lệ")),
        Some(y) => y,
        None => db::id_of(&r, "year").unwrap_or_else(this_year),
    };
    let (series, suggested, _) = next_free(&mut tx, &cfg, &r, year).await.map_err(ise)?;
    let n = match chosen {
        Some(n) if !(1..=999_999).contains(&n) => return Err(bad("Số không hợp lệ")),
        Some(n) => {
            if let Some(why) = taken(&mut tx, &cfg, &r, year, &series, n, id).await.map_err(ise)? {
                return Err(crate::auth::err(StatusCode::CONFLICT, &format!("Trùng số: {why}")));
            }
            n
        }
        None => suggested,
    };
    let symbol = make_symbol(&mut tx, &cfg, &r, n).await.map_err(ise)?;
    let t = now_str();
    db::update(&mut tx, "doc_number_reservations", id, vec![
        ("status", "approved".into()),
        ("year", year.into()),
        ("series", Some(series.clone()).filter(|s| !s.is_empty()).into()),
        ("number", n.into()),
        ("symbol", symbol.into()),
        ("decided_by", u.id.into()),
        ("decided_at", t.clone().into()),
        ("decision_note", note.into()),
        ("updated_at", t.into()),
    ])
    .await
    .map_err(ise)?;
    bump_seq(&mut tx, &r, year, &series, n).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_number.approve", "doc_number", id, "Duyệt cấp số giữ trước").await;
    get_res(svc, id).await
}

fn decorate(r: Value, u: &User) -> Value {
    let status = db::s(&r, "status");
    let mine_or_issuer = can_see(u, &r);
    let mut out = r.clone();
    out["type_name"] = json!(type_name(&db::s(&r, "type_code")));
    out["status_label"] = json!(RES_STATUS.iter().find(|x| x.0 == status).map_or(status.as_str(), |x| x.1));
    // Ở danh sách, người không thuộc diện được xem vẫn thấy dòng (đối chiếu số đã giữ) nhưng trích yếu, ghi chú bị che.
    if is_secret(&r) && !mine_or_issuer {
        out["summary"] = json!("(Văn bản mật)");
        out["note"] = Value::Null;
    }
    out["can_decide"] = json!(status == "pending" && res_issuer(u, &r));
    out["can_cancel"] = json!(matches!(status.as_str(), "pending" | "approved") && mine_or_issuer);
    out["can_use"] = json!(status == "approved" && db::id_of(&r, "used_id").is_none() && mine_or_issuer);
    out
}

pub(super) async fn list(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let mut own = vec!["requested_by = ?".to_string()];
    let mut ps = p![u.id];
    if u.can(PERM_OUT_ISSUE) {
        own.push("kind = 'out'".into());
    }
    if u.can(PERM_INT_ISSUE) {
        own.push("kind = 'internal'".into());
    }
    let mut wh = vec!["deleted_at IS NULL".to_string(), format!("({})", own.join(" OR "))];
    match q.get("scope").map(String::as_str) {
        Some("mine") => {
            wh.push("requested_by = ?".into());
            ps.push(P::I(u.id));
        }
        Some("pending") => wh.push("status = 'pending'".into()),
        _ => {}
    }
    if let Some(k) = q.get("kind").filter(|k| ["out", "internal"].contains(&k.as_str())) {
        wh.push("kind = ?".into());
        ps.push(P::from(k));
    }
    let rows = svc
        .all(&format!("SELECT * FROM doc_number_reservations WHERE {} ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, id DESC LIMIT 1000", wh.join(" AND ")), &ps)
        .await
        .map_err(ise)?;
    reply(json!(rows.into_iter().map(|r| decorate(r, &u)).collect::<Vec<_>>()))
}

pub(super) async fn counts(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let mut pending = 0;
    for kind in ["out", "internal"] {
        if can_issue_kind(&u, kind) {
            pending += svc.num("SELECT COUNT(*) FROM doc_number_reservations WHERE deleted_at IS NULL AND status = 'pending' AND kind = ?", &p![kind]).await.map_err(ise)?;
        }
    }
    let mine = svc.num("SELECT COUNT(*) FROM doc_number_reservations WHERE deleted_at IS NULL AND requested_by = ? AND status IN ('pending','approved')", &p![u.id]).await.map_err(ise)?;
    reply(json!({ "pending": pending, "mine": mine }))
}

pub(super) async fn detail(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let r = get_res(&svc, id).await?;
    if !can_see(&u, &r) {
        return Err(deny("Bạn không có quyền xem yêu cầu giữ số này"));
    }
    let mut out = decorate(r, &u);
    // `routes-numbers.js` GET /numbers/:id: phiếu đang chờ mà mình được quyết → kèm số gợi ý;
    // phiếu đã dùng → kèm nhãn ngắn của văn bản đã dùng số.
    if db::s(&out, "status") == "pending" && out["can_decide"] == Value::Bool(true) {
        let exp = Some(db::s(&out, "expected_date")).filter(|x| x.len() >= 4).unwrap_or_else(today_str);
        let year: i64 = exp[..4].parse().unwrap_or_else(|_| this_year());
        match suggest_for(&svc, &out, year).await {
            Ok(s) => out["suggest"] = s,
            Err(e) => out["suggest_error"] = json!(e),
        }
    }
    let used_kind = db::s(&out, "used_kind");
    if let (false, Some(uid)) = (used_kind.is_empty(), db::id_of(&out, "used_id")) {
        out["used"] = super::ext::doc_ref(&svc, &u, &used_kind, uid).await.unwrap_or(Value::Null);
    }
    reply(out)
}

/// Số, ký hiệu gợi ý cho một phiếu giữ số (không ghi CSDL) — `svc.suggestNumber`.
async fn suggest_for(svc: &DocsService, rec: &Value, year: i64) -> Result<Value, String> {
    let cfg = config(svc).await;
    let mut conn = svc.pg.acquire().await.map_err(|e| e.to_string())?;
    let (series, number, symbol) = next_free(&mut conn, &cfg, rec, year).await.map_err(|e| e.to_string())?;
    Ok(json!({ "series": Some(series).filter(|s| !s.is_empty()), "number": number, "symbol": symbol }))
}

pub(super) async fn norm_input(svc: &DocsService, b: &Value) -> Result<Value, Response> {
    let kind = if db::s(b, "kind") == "internal" { "internal" } else { "out" };
    let type_code = db::s(b, "type_code");
    if type_of(&type_code).is_none_or(|t| t.4) {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let dept_id = db::id_of(b, "dept_id").ok_or_else(|| bad("Đơn vị soạn thảo không hợp lệ"))?;
    if svc.dept(dept_id).await.is_none() {
        return Err(bad("Đơn vị soạn thảo không hợp lệ"));
    }
    let summary = need(b, "summary", 1000, "trích yếu văn bản cần giữ số")?;
    let secrecy = one_of(b, "secrecy", SECRECY, "Độ mật")?.unwrap_or_else(|| "normal".into());
    let mut book_id = None;
    if kind == "internal" {
        let bid = db::id_of(b, "book_id").ok_or_else(|| bad("Sổ văn bản nội bộ không hợp lệ"))?;
        let book = svc
            .one("SELECT * FROM doc_internal_books WHERE id = ? AND deleted_at IS NULL AND active = 1", &p![bid])
            .await
            .map_err(ise)?
            .ok_or_else(|| bad("Sổ văn bản nội bộ không hợp lệ"))?;
        let codes: Vec<String> = serde_json::from_str(&db::s(&book, "type_codes")).unwrap_or_default();
        if !codes.is_empty() && !codes.contains(&type_code) {
            return Err(bad(format!("“{}” không thuộc {}", type_name(&type_code), db::s(&book, "name"))));
        }
        book_id = Some(bid);
    }
    Ok(json!({ "kind": kind, "type_code": type_code, "dept_id": dept_id, "summary": summary, "secrecy": secrecy, "book_id": book_id,
               "expected_date": date(b, "expected_date", "Ngày dự kiến")?, "note": text(b, "note", 1000) }))
}

pub(super) async fn create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let r = reserve_number(&svc, &u, &b).await?;
    reply(decorate(r, &u))
}

pub(super) async fn suggest(State(svc): Svc, AuthUser(_u): AuthUser, Query(q): Qs) -> Res {
    let mut b = json!({ "summary": "(xem trước)" });
    for k in ["kind", "type_code", "dept_id", "secrecy", "book_id"] {
        if let Some(v) = q.get(k) {
            b[k] = if k == "dept_id" || k == "book_id" { json!(v.parse::<i64>().unwrap_or(0)) } else { json!(v) };
        }
    }
    let r0 = norm_input(&svc, &b).await?;
    let year: i64 = q.get("year").and_then(|s| s.parse().ok()).unwrap_or_else(this_year);
    let cfg = config(&svc).await;
    let mut conn = svc.pg.acquire().await.map_err(ise)?;
    let (series, number, symbol) = next_free(&mut conn, &cfg, &r0, year).await.map_err(ise)?;
    let mut out = json!({ "year": year, "series": Some(series.clone()).filter(|s| !s.is_empty()), "number": number, "symbol": symbol });
    if let Some(n) = q.get("number").and_then(|s| s.parse::<i64>().ok()) {
        if n < 1 {
            return Err(bad("Số không hợp lệ"));
        }
        let except = q.get("except").and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        let why = taken(&mut conn, &cfg, &r0, year, &series, n, except).await.map_err(ise)?;
        let sym = if why.is_none() { Some(make_symbol(&mut conn, &cfg, &r0, n).await.map_err(ise)?) } else { None };
        out["check"] = json!({ "number": n, "symbol": sym, "ok": why.is_none(), "reason": why });
    }
    reply(out)
}

pub(super) async fn approve(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let r = get_res(&svc, id).await?;
    if !can_see(&u, &r) {
        return Err(deny("Bạn không có quyền xem yêu cầu giữ số này"));
    }
    if !res_issuer(&u, &r) {
        return Err(deny("Chỉ văn thư được duyệt cấp số"));
    }
    let out = allocate(&svc, &u, id, db::id_of(&b, "number"), db::id_of(&b, "year"), text(&b, "note", 1000)).await?;
    reply(decorate(out, &u))
}

pub(super) async fn reject(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let r = get_res(&svc, id).await?;
    if !can_see(&u, &r) {
        return Err(deny("Bạn không có quyền xem yêu cầu giữ số này"));
    }
    if !res_issuer(&u, &r) {
        return Err(deny("Chỉ văn thư được từ chối"));
    }
    if db::s(&r, "status") != "pending" {
        return Err(bad("Yêu cầu không ở trạng thái chờ duyệt"));
    }
    let reason = need(&b, "reason", 1000, "lý do")?;
    let t = now_str();
    svc.one("UPDATE doc_number_reservations SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'pending' RETURNING id",
        &p![u.id, t.clone(), reason, t, id]).await.map_err(ise)?;
    svc.audit(u.id, "doc_number.reject", "doc_number", id, "Từ chối giữ số").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn cancel(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let r = get_res(&svc, id).await?;
    let status = db::s(&r, "status");
    if !can_see(&u, &r) {
        return Err(deny("Chỉ người yêu cầu hoặc văn thư được hủy"));
    }
    if status == "approved" && !res_issuer(&u, &r) {
        return Err(deny("Số đã cấp chỉ văn thư được hủy (để ghi chú số bỏ trống trong sổ)"));
    }
    if !matches!(status.as_str(), "pending" | "approved") {
        return Err(bad("Yêu cầu đã dùng số hoặc đã kết thúc"));
    }
    svc.one("UPDATE doc_number_reservations SET status = 'cancelled', decision_note = COALESCE(?, decision_note), updated_at = ? WHERE id = ? AND status IN ('pending','approved') RETURNING id",
        &p![text(&b, "reason", 1000), now_str(), id]).await.map_err(ise)?;
    svc.audit(u.id, "doc_number.cancel", "doc_number", id, "Hủy yêu cầu giữ số").await;
    reply(json!({ "ok": true }))
}

/// Per-object `doc_number`.
pub struct DocNumberResEntity(pub DocsService);
#[async_trait]
impl EntityAccess for DocNumberResEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        get_res(&self.0, id).await.is_ok_and(|r| can_see(user, &r))
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{list, counts, detail, suggest, create, approve, reject, cancel};
}

#[cfg(test)]
mod unit {
    use super::*;

    fn user(id: i64, perms: &[&str], is_admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }
    fn res(kind: &str, secrecy: &str) -> Value {
        json!({ "kind": kind, "secrecy": secrecy, "requested_by": 4 })
    }

    #[test]
    fn phieu_mat_doi_dung_quyen_cap_so() {
        let admin = user(99, &["*"], true);
        let clerk = user(2, &[PERM_OUT_ISSUE], false);
        let owner = user(4, &[], false);
        // Phiếu thường: quyền `*` vẫn thỏa như trước.
        assert!(res_issuer(&admin, &res("out", "normal")) && can_see(&admin, &res("out", "normal")));
        // Phiếu mật: `*` không thỏa; văn thư đúng loại và người yêu cầu thì được.
        for secrecy in ["confidential", "secret", "top_secret"] {
            let r = res("out", secrecy);
            assert!(!res_issuer(&admin, &r) && !can_see(&admin, &r), "{secrecy}");
            assert!(res_issuer(&clerk, &r) && can_see(&clerk, &r), "{secrecy}");
            assert!(!res_issuer(&owner, &r) && can_see(&owner, &r), "{secrecy}");
        }
        // Quyền cấp số văn bản đi không mở phiếu mật của sổ nội bộ.
        assert!(!can_see(&clerk, &res("internal", "secret")));
    }
}
