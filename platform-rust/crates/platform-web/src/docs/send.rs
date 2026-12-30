//! Gửi văn bản đi qua thư điện tử (port `routes-send.js`): danh bạ, liên kết tải có thời hạn, nhật ký.
//! Thư xếp vào `email_queue`; tiến trình gửi nền của Node phát đi.

use super::db::{self, p, P};
use super::meta::can_setup;
use super::{bad, deny, fmt_d, ise, missing, now_str, reply, require_csrf, DocsService, Res};
use super::{PERM_OUT_ISSUE, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use platform_core::cau_hinh;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use sha2::{Digest, Sha256};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use time::{OffsetDateTime, UtcOffset};

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/contacts", get(contacts).post(contact_create))
        .route("/api/docs/contacts/{cid}", put(contact_update).delete(contact_delete))
        .route("/api/docs/outgoing/{id}/sends", get(sends_of))
        .route("/api/docs/outgoing/{id}/send", post(send))
        .route("/api/docs/sends", get(sends))
        .route("/api/docs/sends/{sid}/revoke", post(revoke))
        .route("/api/public/docs/d/{token}", get(download))
}

type Svc = State<DocsService>;
type Qs = Query<HashMap<String, String>>;

async fn setting_str(svc: &DocsService, key: &str) -> String {
    svc.setting(key).await.and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
}

/// Tên cơ quan và tên ngắn ghi trong thư gửi văn bản.
pub(super) async fn org_names(svc: &DocsService) -> (String, String) {
    let ten = Some(setting_str(svc, "org.name").await).filter(|v| !v.is_empty());
    let ngan = cau_hinh::ten_ngan_rieng(&svc.pg).await;
    (ten.unwrap_or_else(|| cau_hinh::TEN_CO_QUAN_MAC_DINH.into()), ngan.unwrap_or_else(|| cau_hinh::TEN_NGAN_MAC_DINH.into()))
}

fn email_ok(s: &str) -> bool {
    let bad_char = |c: char| c.is_whitespace() || "<>(),;:\"".contains(c);
    let Some((local, domain)) = s.split_once('@') else { return false };
    !local.is_empty()
        && !local.contains(bad_char)
        && !domain.contains(bad_char)
        && !domain.contains('@')
        && domain.rsplit_once('.').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty())
}

pub(super) async fn mail_configured(svc: &DocsService) -> bool {
    let mut from = setting_str(svc, "mail.from_addr").await;
    if from.is_empty() {
        from = Some(setting_str(svc, "mail.user").await).filter(|x| email_ok(x)).unwrap_or_default();
    }
    !setting_str(svc, "mail.host").await.is_empty() && !from.is_empty()
}

async fn link_days(svc: &DocsService) -> i64 {
    svc.setting("docs.send_link_days").await.and_then(|v| v.as_i64()).filter(|x| *x != 0).unwrap_or(7).clamp(1, 60)
}

fn is_secret(d: &Value) -> bool {
    !matches!(db::s(d, "secrecy").as_str(), "" | "normal")
}

// ── Danh bạ cơ quan nhận ─────────────────────────────────────────────────────────────────────
async fn contacts(State(svc): Svc, AuthUser(_u): AuthUser, Query(q): Qs) -> Res {
    let needle = q.get("q").map(|s| s.trim().to_string()).unwrap_or_default();
    let mut sql = "SELECT * FROM doc_contacts WHERE deleted_at IS NULL".to_string();
    let mut ps = vec![];
    if q.get("all").map(String::as_str) != Some("1") {
        sql.push_str(" AND active = 1");
    }
    if !needle.is_empty() {
        sql.push_str(" AND (name LIKE ? OR email LIKE ? OR group_name LIKE ?)");
        ps.extend(std::iter::repeat_n(P::S(format!("%{needle}%")), 3));
    }
    sql.push_str(" ORDER BY COALESCE(group_name, ''), name LIMIT 1000");
    reply(json!(svc.all(&sql, &ps).await.map_err(ise)?))
}

fn require_setup(u: &platform_core::User) -> Result<(), Response> {
    if can_setup(u) {
        Ok(())
    } else {
        Err(deny("Chỉ văn thư hoặc quản trị được quản lý danh bạ"))
    }
}

fn contact_cols(b: &Value, create: bool) -> Result<Vec<(&'static str, P)>, Response> {
    let mut set: Vec<(&'static str, P)> = vec![];
    for (k, max) in [("name", 300), ("email", 200), ("address", 500), ("phone", 50), ("group_name", 100), ("note", 1000)] {
        let Some(v) = b.get(k) else { continue };
        let v = v.as_str().map(str::trim).unwrap_or_default();
        if v.chars().count() > max {
            return Err(bad("Nội dung quá dài"));
        }
        if k == "email" && !v.is_empty() && !email_ok(v) {
            return Err(bad("Địa chỉ thư điện tử không hợp lệ"));
        }
        set.push((k, P::from((!v.is_empty()).then_some(v))));
    }
    let name_missing = set.iter().find(|x| x.0 == "name").map_or(create, |x| matches!(x.1, P::N));
    if name_missing {
        // Khớp `validate()` của Node: {error, details:{field}} với thông điệp "<nhãn> là bắt buộc".
        let msg = "Tên cơ quan, tổ chức nhận là bắt buộc";
        return Err((StatusCode::BAD_REQUEST, Json(json!({ "error": msg, "details": { "name": msg } }))).into_response());
    }
    if let Some(v) = b.get("active").and_then(Value::as_bool) {
        set.push(("active", v.into()));
    } else if create {
        set.push(("active", true.into()));
    }
    Ok(set)
}

async fn contact_of(svc: &DocsService, id: i64) -> Result<Value, Response> {
    svc.one("SELECT * FROM doc_contacts WHERE id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy nơi nhận"))
}

async fn contact_create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    let mut set = contact_cols(&b, true)?;
    let t = now_str();
    set.extend([("created_by", P::I(u.id)), ("created_at", P::from(&t)), ("updated_at", P::from(&t))]);
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    let id = db::insert(&mut c, "doc_contacts", set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.contact.create", "doc_contact", id, &format!("Thêm nơi nhận: {}", db::s(&b, "name"))).await;
    reply(json!({ "id": id }))
}

async fn contact_update(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    let old = contact_of(&svc, cid).await?;
    let mut set = contact_cols(&b, false)?;
    set.push(("updated_at", now_str().into()));
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_contacts", cid, set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.contact.update", "doc_contact", cid, &format!("Sửa nơi nhận: {}", db::s(&old, "name"))).await;
    reply(json!({ "ok": true }))
}

async fn contact_delete(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    let old = contact_of(&svc, cid).await?;
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_contacts", cid, vec![("deleted_at", now_str().into())]).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.contact.delete", "doc_contact", cid, &format!("Xóa nơi nhận: {}", db::s(&old, "name"))).await;
    reply(json!({ "ok": true }))
}

// ── Gửi & nhật ký ────────────────────────────────────────────────────────────────────────────
const SEND_SQL: &str = "SELECT s.*, u.full_name AS sent_by_name FROM doc_sends s LEFT JOIN users u ON u.id = s.sent_by";

async fn send_row(svc: &DocsService, mut s: Value) -> Result<Value, Response> {
    let state = if !db::s(&s, "revoked_at").is_empty() {
        "revoked".to_string()
    } else if db::s(&s, "expires_at") < now_str() {
        "expired".to_string()
    } else if db::i(&s, "download_count") > 0 {
        "downloaded".to_string()
    } else {
        db::s(&s, "status")
    };
    let mut mail = Value::Null;
    if let Some(m) = db::id_of(&s, "mail_id") {
        mail = svc.one("SELECT status FROM email_queue WHERE id = ?", &p![m]).await.map_err(ise)?.map_or(Value::Null, |m| m["status"].clone());
    }
    if let Some(o) = s.as_object_mut() {
        o.remove("token_hash");
    }
    s["state"] = json!(state);
    s["mail_status"] = mail;
    Ok(s)
}

async fn view_out(svc: &DocsService, u: &platform_core::User, id: i64) -> Result<Value, Response> {
    let not_found = || missing("Không tìm thấy văn bản đi");
    let d = svc.get_out(id).await.map_err(ise)?.ok_or_else(not_found)?;
    if !svc.can_view_out(u, id).await {
        return Err(not_found());
    }
    Ok(d)
}

async fn sends_of(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let d = view_out(&svc, &u, id).await?;
    let mut items = vec![];
    for s in svc.all(&format!("{SEND_SQL} WHERE s.doc_kind = 'out' AND s.doc_id = ? ORDER BY s.id DESC"), &p![id]).await.map_err(ise)? {
        items.push(send_row(&svc, s).await?);
    }
    reply(json!({
        "items": items, "mail_configured": mail_configured(&svc).await,
        "can_send": u.can(PERM_OUT_ISSUE) && db::s(&d, "status") == "issued" && !is_secret(&d),
        "link_days": link_days(&svc).await, "signed_count": svc.count_files("doc_outgoing_signed", id).await,
    }))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn sha(s: &str) -> String {
    hex(&Sha256::digest(s.as_bytes()))
}

/// Thư văn bản + HTML đơn giản (cùng nội dung với `mail.layout` của Node).
fn layout(title: &str, lines: &[String], url: &str, org_short: &str, org: &str, app: &str) -> (String, String) {
    let footer = "Thư gửi tự động từ hệ thống quản lý văn bản, vui lòng không trả lời thư này.";
    let mut text = vec![title.to_string(), String::new()];
    text.extend_from_slice(lines);
    text.extend([String::new(), format!("Tải văn bản: {url}"), String::new(), "--".into(), format!("{app}, {org}"), footer.into()]);
    let e = |s: &str| super::docx::esc(s).replace('\n', "<br>");
    let body: String = lines.iter().map(|l| format!("<p style=\"margin:0 0 10px;font-size:15px;line-height:1.55\">{}</p>", e(l))).collect();
    let html = format!(
        "<!DOCTYPE html><html lang=\"vi\"><body style=\"margin:0;padding:24px;background:#f6f9fe;font-family:Arial,Helvetica,sans-serif;color:#0f172a\">\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dfe7f1;border-radius:6px\">\
<tr><td style=\"padding:14px 22px;background:#1557b0;color:#ffffff;font-size:15px;font-weight:bold\">{}</td></tr><tr><td style=\"padding:22px\">\
<h1 style=\"margin:0 0 12px;font-size:18px\">{}</h1>{body}<p style=\"margin:18px 0 6px\"><a href=\"{}\" style=\"display:inline-block;padding:10px 18px;background:#1557b0;color:#ffffff;text-decoration:none;border-radius:4px;font-weight:bold\">Tải văn bản</a></p></td></tr>\
<tr><td style=\"padding:14px 22px;border-top:1px solid #dfe7f1;font-size:12.5px;color:#475569\">{}, {}<br>{}</td></tr></table></body></html>",
        e(org_short), e(title), e(url), e(app), e(org), e(footer)
    );
    (text.join("\n"), html)
}

async fn send(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = view_out(&svc, &u, id).await?;
    if !u.can(PERM_OUT_ISSUE) {
        return Err(deny("Chỉ văn thư được gửi văn bản ra ngoài"));
    }
    if db::s(&d, "status") != "issued" {
        return Err(bad("Chỉ gửi văn bản đã phát hành"));
    }
    if is_secret(&d) {
        return Err(bad("Không gửi văn bản mật qua thư điện tử (Luật Bảo vệ bí mật nhà nước 2018) — phát hành theo đường bưu chính, giao trực tiếp"));
    }
    if !mail_configured(&svc).await {
        return Err(bad("Chưa cấu hình máy chủ thư (SMTP) — quản trị hệ thống cần cấu hình trước khi gửi"));
    }
    if svc.count_files("doc_outgoing_signed", id).await == 0 {
        return Err(bad("Văn bản chưa có bản đã ký để gửi"));
    }
    let mut targets: Vec<(Option<i64>, Option<String>, String)> = vec![];
    for cid in super::ids(&b, "contact_ids") {
        let c = svc.one("SELECT * FROM doc_contacts WHERE id = ? AND deleted_at IS NULL", &p![cid]).await.map_err(ise)?.ok_or_else(|| bad("Nơi nhận không hợp lệ"))?;
        let email = db::s(&c, "email").trim().to_string();
        if !email_ok(&email) {
            return Err(bad(format!("{} chưa có địa chỉ thư điện tử hợp lệ", db::s(&c, "name"))));
        }
        targets.push((Some(cid), Some(db::s(&c, "name")), email));
    }
    let typed = b.get("emails").and_then(Value::as_str).unwrap_or_default();
    for e in typed.split(|c: char| c.is_whitespace() || c == ',' || c == ';').filter(|x| !x.is_empty()) {
        if !email_ok(e) || e.len() > 200 {
            return Err(bad(format!("Địa chỉ thư điện tử không hợp lệ: {e}")));
        }
        targets.push((None, None, e.to_string()));
    }
    let mut seen = std::collections::HashSet::new();
    targets.retain(|x| seen.insert(x.2.to_lowercase()));
    if targets.is_empty() {
        return Err(bad("Chọn nơi nhận trong danh bạ hoặc nhập địa chỉ thư điện tử"));
    }
    if targets.len() > 100 {
        return Err(bad("Tối đa 100 nơi nhận mỗi lần gửi"));
    }
    let days = match b.get("days").and_then(Value::as_i64) {
        Some(n) if (1..=60).contains(&n) => n,
        Some(_) => return Err(bad("Số ngày hiệu lực liên kết không hợp lệ")),
        None => link_days(&svc).await,
    };
    let message: Option<String> = super::text(&b, "message", 3000);
    let at = OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).map_err(|_| bad("Lỗi múi giờ"))?) + time::Duration::days(days);
    let exp = format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", at.year(), at.month() as u8, at.day(), at.hour(), at.minute(), at.second());
    // Địa chỉ công khai: chỉ lấy từ cấu hình hoặc Host của yêu cầu văn thư đang dùng.
    let mut base = setting_str(&svc, "mail.app_url").await;
    if base.is_empty() {
        let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
        base = format!("{}://{}", head("x-forwarded-proto").unwrap_or_else(|| "http".into()), head("host").unwrap_or_default());
    }
    let base = base.trim_end_matches('/').to_string();
    let or = |v: String, d: &str| if v.is_empty() { d.to_string() } else { v };
    let (org, org_short) = org_names(&svc).await;
    let app = or(setting_str(&svc, "org.app_name").await, "Hệ thống Quản trị – Điều hành");
    let (symbol, summary) = (db::s(&d, "symbol"), db::s(&d, "summary"));
    let t = now_str();
    let mut out = vec![];
    let mut tx = svc.begin().await?;
    for (contact, name, email) in &targets {
        let mut raw = [0u8; 24];
        getrandom::fill(&mut raw).map_err(|_| bad("Không sinh được liên kết"))?;
        let token = hex(&raw);
        let url = format!("{base}/api/public/docs/d/{token}");
        let mut lines = vec![format!(
            "{org} gửi văn bản số {symbol} ngày {}{}.",
            fmt_d(&db::s(&d, "issued_date")),
            if summary.is_empty() { String::new() } else { format!(": {summary}") }
        )];
        lines.extend(message.clone());
        lines.push(format!("Liên kết tải văn bản có hiệu lực đến {} ngày {}. Vui lòng không chuyển tiếp liên kết cho người khác.", &exp[11..16], fmt_d(&exp[..10])));
        let (text, html) = layout(&format!("Văn bản số {symbol}"), &lines, &url, &org_short, &org, &app);
        let subject: String = format!("[{org_short}] Văn bản số {symbol}").replace(['\r', '\n'], " ").chars().take(300).collect();
        let mail = db::insert(&mut tx, "email_queue", vec![
            ("to_addr", P::from(email)), ("kind", "doc_send".into()), ("priority", P::I(1)), ("subject", subject.into()),
            ("body_text", text.into()), ("body_html", html.into()), ("status", "pending".into()), ("attempts", P::I(0)), ("created_at", P::from(&t)),
        ])
        .await
        .map_err(ise)?;
        let sid = db::insert(&mut tx, "doc_sends", vec![
            ("doc_kind", "out".into()), ("doc_id", P::I(id)), ("contact_id", P::from(*contact)), ("name", P::from(name.clone())), ("email", P::from(email)),
            ("token_hash", sha(&token).into()), ("expires_at", P::from(&exp)), ("message", P::from(message.clone())), ("mail_id", P::I(mail)),
            ("status", "queued".into()), ("sent_by", P::I(u.id)), ("sent_at", P::from(&t)), ("created_at", P::from(&t)),
        ])
        .await
        .map_err(ise)?;
        out.push(json!({ "id": sid, "email": email, "queued": true }));
    }
    let list = targets.iter().map(|x| x.1.clone().unwrap_or_else(|| x.2.clone())).collect::<Vec<_>>().join("; ");
    super::hist_on(&mut tx, "out", id, u.id, "send", &format!("gửi qua thư điện tử tới {} nơi nhận: {list} (liên kết tải hiệu lực {days} ngày)", targets.len())).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_outgoing.email", "doc_outgoing", id, &format!("Gửi văn bản {symbol} qua thư điện tử tới {} nơi nhận", targets.len())).await;
    reply(json!({ "ok": true, "count": out.len(), "items": out, "expires_at": exp }))
}

async fn revoke(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>) -> Res {
    require_csrf(&h)?;
    if !u.can(PERM_OUT_ISSUE) {
        return Err(deny("Chỉ văn thư được thu hồi liên kết"));
    }
    let s = svc.one("SELECT * FROM doc_sends WHERE id = ?", &p![sid]).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy lượt gửi"))?;
    if !db::s(&s, "revoked_at").is_empty() {
        return Err(bad("Liên kết đã bị thu hồi"));
    }
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_sends", sid, vec![("revoked_at", now_str().into()), ("revoked_by", P::I(u.id))]).await.map_err(ise)?;
    drop(c);
    let (doc, email) = (db::i(&s, "doc_id"), db::s(&s, "email"));
    svc.hist("out", doc, u.id, "send_revoke", &format!("thu hồi liên kết tải đã gửi {email}")).await;
    svc.audit(u.id, "doc_outgoing.email_revoke", "doc_outgoing", doc, &format!("Thu hồi liên kết tải gửi {email}")).await;
    reply(json!({ "ok": true }))
}

async fn sends(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    if !u.can(PERM_OUT_ISSUE) && !u.can(PERM_VIEW_ALL) {
        return Err(deny("Chỉ văn thư, lãnh đạo được xem nhật ký gửi"));
    }
    let day = |k: &str, d: &str| q.get(k).filter(|v| !v.is_empty()).map(|v| v.chars().take(10).collect()).unwrap_or_else(|| d.to_string());
    let rows = svc
        .all(&format!("{SEND_SQL} WHERE substr(s.sent_at, 1, 10) BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 2000"), &p![day("from", "0000"), day("to", "9999")])
        .await
        .map_err(ise)?;
    let mut out = vec![];
    for s in rows {
        let doc = db::i(&s, "doc_id");
        let mut x = send_row(&svc, s).await?;
        let d = svc.get_out(doc).await.map_err(ise)?;
        // Trích yếu văn bản mật không bao giờ hiện trong nhật ký gửi.
        let visible = d.as_ref().is_some_and(|d| !is_secret(d));
        x["symbol"] = json!(d.as_ref().map(|d| db::s(d, "symbol")).unwrap_or_default());
        x["summary"] = json!(d.as_ref().filter(|_| visible).map(|d| db::s(d, "summary")).unwrap_or_default());
        let label = match db::s(&x, "state").as_str() {
            "queued" => "Đã xếp hàng gửi",
            "downloaded" => "Đã tải",
            "expired" => "Hết hạn",
            "revoked" => "Đã thu hồi",
            "failed" => "Lỗi",
            other => other,
        }
        .to_string();
        x["state_label"] = json!(label);
        out.push(x);
    }
    if super::csv::wanted(&q) {
        return super::csv::send("nhat-ky-gui-van-ban.csv", &[("Thời điểm gửi", "sent_at"), ("Số, ký hiệu", "symbol"), ("Trích yếu", "summary"), ("Nơi nhận", "name"),
            ("Thư điện tử", "email"), ("Người gửi", "sent_by_name"), ("Hết hạn liên kết", "expires_at"), ("Lượt tải", "download_count"), ("Tải lần đầu", "first_download_at"), ("Trạng thái", "state_label")], &out);
    }
    for x in &mut out {
        if let Some(o) = x.as_object_mut() {
            o.remove("state_label");
        }
    }
    reply(json!(out))
}

// ── Tải công khai bằng mã bí mật ─────────────────────────────────────────────────────────────
static HITS: LazyLock<Mutex<HashMap<String, (u32, Instant)>>> = LazyLock::new(Default::default);

fn hit(key: String, max: u32, window: Duration) -> bool {
    let Ok(mut m) = HITS.lock() else { return false };
    let now = Instant::now();
    if m.len() > 10_000 {
        m.retain(|_, v| v.1 > now);
    }
    let e = m.entry(key).or_insert((0, now + window));
    if e.1 <= now {
        *e = (0, now + window);
    }
    e.0 += 1;
    e.0 <= max
}

fn page(status: StatusCode, title: &str, msg: &str) -> Response {
    let e = super::docx::esc;
    let body = format!(
        "<!DOCTYPE html><html lang=\"vi\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{}</title></head>\n\
<body style=\"font-family:Arial,sans-serif;max-width:560px;margin:60px auto;padding:0 18px;color:#1f2937\"><h1 style=\"font-size:20px\">{}</h1><p>{}</p></body></html>",
        e(title), e(title), e(msg)
    );
    (status, [(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], body).into_response()
}

async fn download(State(svc): Svc, h: HeaderMap, Path(token): Path<String>) -> Res {
    let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    let ip: String = head("x-forwarded-for").split(',').next_back().unwrap_or_default().trim().chars().take(64).collect();
    let too_many = || page(StatusCode::TOO_MANY_REQUESTS, "Quá nhiều lượt truy cập", "Vui lòng thử lại sau ít phút.");
    // Không có IP chuyển tiếp thì mọi người dùng chung một rổ — nới giới hạn để không chặn nhầm.
    let max = if ip.is_empty() { 300 } else { 30 };
    if !hit(format!("ip:{ip}"), max, Duration::from_secs(600)) {
        return Ok(too_many());
    }
    let invalid = || page(StatusCode::NOT_FOUND, "Liên kết không hợp lệ", "Liên kết tải văn bản không đúng hoặc đã bị thay đổi.");
    if !(20..=64).contains(&token.len()) || !token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Ok(invalid());
    }
    let Some(s) = svc.one("SELECT * FROM doc_sends WHERE token_hash = ?", &p![sha(&token)]).await.map_err(ise)? else { return Ok(invalid()) };
    let sid = db::i(&s, "id");
    if !hit(format!("send:{sid}"), 20, Duration::from_secs(3600)) {
        return Ok(too_many());
    }
    let agent: String = head("user-agent").chars().take(200).collect();
    let log = async |ok: bool| {
        let _ = svc
            .one("INSERT INTO doc_send_hits (send_id, at, ip, user_agent, ok) VALUES (?, ?, ?, ?, ?) RETURNING id", &p![sid, now_str(), ip.clone(), agent.clone(), ok])
            .await;
    };
    let refuse = if !db::s(&s, "revoked_at").is_empty() {
        Some((StatusCode::GONE, "Liên kết đã bị thu hồi", "Cơ quan gửi đã thu hồi liên kết này. Vui lòng liên hệ văn thư cơ quan gửi."))
    } else if db::s(&s, "expires_at") < now_str() {
        Some((StatusCode::GONE, "Liên kết đã hết hạn", "Liên kết tải văn bản đã hết thời hạn. Vui lòng liên hệ văn thư cơ quan gửi để được gửi lại."))
    } else {
        None
    };
    if let Some((status, title, msg)) = refuse {
        log(false).await;
        return Ok(page(status, title, msg));
    }
    let doc = db::i(&s, "doc_id");
    let d = svc.get_out(doc).await.map_err(ise)?.filter(|d| db::s(d, "status") == "issued" && !is_secret(d));
    let Some(d) = d else {
        log(false).await;
        return Ok(page(StatusCode::NOT_FOUND, "Văn bản không còn được cung cấp", "Văn bản không còn được cung cấp qua liên kết này."));
    };
    let mut files = vec![];
    for f in svc.all("SELECT * FROM files WHERE entity = 'doc_outgoing_signed' AND entity_id = ? AND deleted_at IS NULL ORDER BY id", &p![doc]).await.map_err(ise)? {
        if let Some(path) = super::print::upload_path(&db::s(&f, "stored_path")) {
            if let Ok(bytes) = tokio::fs::read(path).await {
                files.push((db::s(&f, "original_name"), db::s(&f, "mime"), bytes));
            }
        }
    }
    if files.is_empty() {
        log(false).await;
        return Ok(page(StatusCode::NOT_FOUND, "Chưa có tệp văn bản", "Văn bản chưa có tệp để tải. Vui lòng liên hệ văn thư cơ quan gửi."));
    }
    log(true).await;
    let t = now_str();
    let _ = svc
        .one(
            "UPDATE doc_sends SET download_count = download_count + 1, first_download_at = COALESCE(first_download_at, ?), last_download_at = ?, last_ip = ?, status = 'downloaded' WHERE id = ? RETURNING id",
            &p![t.clone(), t, ip.clone(), sid],
        )
        .await;
    let (name, mime, bytes) = if files.len() == 1 {
        let (n, m, b) = files.remove(0);
        (n, if m.is_empty() { "application/octet-stream".into() } else { m }, b)
    } else {
        let mut used: Vec<String> = vec![];
        let entries: Vec<(String, Vec<u8>)> = files
            .into_iter()
            .map(|(original, _, bytes)| {
                let mut name = original.clone();
                let mut i = 1;
                while used.contains(&name) {
                    i += 1;
                    name = match original.rsplit_once('.') {
                        Some((a, ext)) => format!("{a}-{i}.{ext}"),
                        None => format!("{original}-{i}"),
                    };
                }
                used.push(name.clone());
                (name, bytes)
            })
            .collect();
        let safe: String = db::s(&d, "symbol").chars().map(|c| if c.is_ascii_alphanumeric() || "_.-".contains(c) { c } else { '-' }).collect();
        (format!("van-ban-{safe}.zip"), "application/zip".into(), super::docx::create_zip(&entries))
    };
    let mut res = super::print::attachment(&name, &mime, bytes);
    let headers = res.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, header::HeaderValue::from_static("nosniff"));
    headers.insert(header::CONTENT_SECURITY_POLICY, header::HeaderValue::from_static("default-src 'none'; sandbox"));
    Ok(res)
}
