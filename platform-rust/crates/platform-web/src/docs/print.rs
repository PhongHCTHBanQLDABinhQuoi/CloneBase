//! In mẫu Word (port `routes-print.js`): quản lý mẫu, phiếu giải quyết, phiếu trình, sổ đăng ký.

use super::db::{self, p, P};
use super::meta::{can_setup, label, sign_label, SECRECY, URGENCY};
use super::{bad, deny, docx, fmt_d, ise, missing, now_str, reply, require_csrf, templates, today_str, type_name, DocsService, Res};
use super::{PERM_INT_ISSUE, PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use platform_core::cau_hinh::{CO_QUAN_CHU_QUAN_MAC_DINH, TEN_CO_QUAN_MAC_DINH};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use std::collections::HashMap;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/print/templates", get(list))
        .route("/api/docs/print/templates/{tpl}", post(set).delete(reset))
        .route("/api/docs/print/templates/{tpl}/default.docx", get(default_docx))
        .route("/api/docs/print/templates/{tpl}/current.docx", get(current_docx))
        .route("/api/docs/incoming/{id}/print.docx", get(incoming))
        .route("/api/docs/outgoing/{id}/print.docx", get(outgoing))
        .route("/api/docs/registers/{book}/print.docx", get(register))
}

type Svc = State<DocsService>;
const DOCX: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

pub(super) fn upload_path(stored: &str) -> Option<std::path::PathBuf> {
    if stored.is_empty() || stored.contains("..") {
        return None;
    }
    let base = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    Some(std::path::PathBuf::from(base).join(stored))
}

pub(super) fn attachment(name: &str, mime: &str, bytes: Vec<u8>) -> Response {
    let encoded: String = name
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    (
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{encoded}")),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        bytes,
    )
        .into_response()
}

fn known(tpl: &str) -> Result<(&'static str, &'static str, &'static str, Vec<&'static str>), Response> {
    templates::catalog().into_iter().find(|t| t.0 == tpl).ok_or_else(|| missing("Mẫu in không tồn tại"))
}

async fn custom(svc: &DocsService, tpl: &str) -> Result<Option<Value>, Response> {
    svc.one(
        "SELECT t.*, f.original_name, f.stored_path FROM doc_templates t LEFT JOIN files f ON f.id = t.file_id AND f.deleted_at IS NULL \
         WHERE t.tpl = ? AND t.deleted_at IS NULL ORDER BY t.id DESC LIMIT 1",
        &p![tpl],
    )
    .await
    .map_err(ise)
}

/// Mẫu văn thư tải lên (nếu còn đọc được) — không thì mẫu mặc định.
async fn template_bytes(svc: &DocsService, tpl: &str) -> Result<Vec<u8>, Response> {
    if let Some(path) = custom(svc, tpl).await?.and_then(|c| upload_path(&db::s(&c, "stored_path"))) {
        if let Ok(bytes) = tokio::fs::read(path).await {
            return Ok(bytes);
        }
    }
    Ok(templates::build(tpl))
}

async fn render(svc: &DocsService, tpl: &str, data: &Value, name: String) -> Res {
    let template = template_bytes(svc, tpl).await?;
    let out = docx::render(&template, data).map_err(|e| bad(format!("Không điền được mẫu in: {e}")))?;
    Ok(attachment(&name, DOCX, out))
}

/// Địa chỉ công khai của hệ thống: chỉ lấy từ cấu hình, thiếu thì lấy `Host` của chính yêu cầu đang
/// chạy — **không đoán tên miền**. Cùng cách với `docs::send` và `workflow`.
async fn app_base(svc: &DocsService, h: &HeaderMap) -> String {
    let mut base = svc.setting("mail.app_url").await.and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
    if base.is_empty() {
        let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
        base = format!("{}://{}", head("x-forwarded-proto").filter(|v| v == "https").unwrap_or_else(|| "http".into()), head("host").unwrap_or_default());
    }
    base.trim_end_matches('/').to_string()
}

/// Như `render` nhưng chèn **mã QR tra cứu** vào ô `{{ma_qr}}` của mẫu (mẫu nào không có ô đó thì in
/// `lookup` bằng chữ). Chỉ dùng cho bản in CỦA MỘT VĂN BẢN — sổ đăng ký không có mục nào để tra.
async fn render_qr(svc: &DocsService, tpl: &str, data: &Value, name: String, link: &str, lookup: &str) -> Res {
    let template = template_bytes(svc, tpl).await?;
    let out = docx::render_with_qr(&template, data, link, lookup).map_err(|e| bad(format!("Không điền được mẫu in: {e}")))?;
    Ok(attachment(&name, DOCX, out))
}

async fn list(State(svc): Svc, AuthUser(_u): AuthUser) -> Res {
    let mut out = vec![];
    for (key, name, scope, vars) in templates::catalog() {
        let custom = custom(&svc, key).await?.map(|c| {
            let title = Some(db::s(&c, "name")).filter(|x| !x.is_empty()).unwrap_or_else(|| db::s(&c, "original_name"));
            let ph: Value = serde_json::from_str(&db::s(&c, "placeholders")).unwrap_or_else(|_| json!([]));
            json!({ "id": c["id"], "name": title, "created_at": c["created_at"], "placeholders": ph })
        });
        out.push(json!({ "key": key, "name": name, "scope": scope, "vars": vars, "custom": custom }));
    }
    reply(json!(out))
}

async fn default_docx(State(_svc): Svc, AuthUser(_u): AuthUser, Path(tpl): Path<String>) -> Res {
    known(&tpl)?;
    Ok(attachment(&format!("mau-{tpl}-mac-dinh.docx"), DOCX, templates::build(&tpl)))
}
async fn current_docx(State(svc): Svc, AuthUser(_u): AuthUser, Path(tpl): Path<String>) -> Res {
    known(&tpl)?;
    Ok(attachment(&format!("mau-{tpl}.docx"), DOCX, template_bytes(&svc, &tpl).await?))
}

async fn set(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tpl): Path<String>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let (_, name, _, vars) = known(&tpl)?;
    if !can_setup(&u) {
        return Err(deny("Chỉ văn thư hoặc quản trị được thay mẫu in"));
    }
    let file_id = b.get("file_id").and_then(Value::as_i64).ok_or_else(|| bad("Thiếu tệp mẫu"))?;
    let f = svc
        .one("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &p![file_id])
        .await
        .map_err(ise)?
        .filter(|f| db::id_of(f, "uploaded_by") == Some(u.id) && db::s(f, "entity").is_empty())
        .ok_or_else(|| bad("Tệp mẫu không hợp lệ (tải tệp .docx lên trước)"))?;
    let original = db::s(&f, "original_name");
    if !original.to_lowercase().ends_with(".docx") {
        return Err(bad("Mẫu in phải là tệp Word .docx"));
    }
    let invalid = |e: String| bad(format!("Tệp không phải mẫu Word hợp lệ: {e}"));
    let path = upload_path(&db::s(&f, "stored_path")).ok_or_else(|| invalid("không đọc được tệp".into()))?;
    let bytes = tokio::fs::read(path).await.map_err(|_| invalid("không đọc được tệp".into()))?;
    let ph = docx::placeholders(&bytes).map_err(invalid)?;
    docx::render(&bytes, &json!({})).map_err(invalid)?;
    if ph.is_empty() {
        return Err(bad("Mẫu chưa có biến nào dạng {{ten_bien}} — tải mẫu mặc định để xem tên biến"));
    }
    let t = now_str();
    let mut tx = svc.begin().await?;
    db::exec(&mut tx, "UPDATE doc_templates SET deleted_at = ? WHERE tpl = ? AND deleted_at IS NULL", &p![t.clone(), tpl.clone()]).await.map_err(ise)?;
    let cols = vec![
        ("tpl", P::from(&tpl)),
        ("name", P::from(&original)),
        ("file_id", P::I(file_id)),
        ("placeholders", P::S(json!(ph).to_string())),
        ("created_by", P::I(u.id)),
        ("created_at", P::from(t)),
    ];
    let id = db::insert(&mut tx, "doc_templates", cols).await.map_err(ise)?;
    db::exec(&mut tx, "UPDATE files SET entity = 'doc_template', entity_id = ? WHERE id = ?", &p![id, file_id]).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc.template.set", "doc_template", id, &format!("Thay mẫu in: {name}")).await;
    let unknown: Vec<&String> = ph
        .iter()
        .filter(|x| {
            let bare = x.strip_prefix('#').unwrap_or(x);
            !vars.iter().any(|v| v == x || v.starts_with(&format!("{x}:")) || v.split([':', ',']).any(|s| s.trim() == bare))
        })
        .collect();
    reply(json!({ "ok": true, "id": id, "placeholders": ph, "unknown": unknown }))
}

async fn reset(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tpl): Path<String>) -> Res {
    require_csrf(&h)?;
    let (_, name, _, _) = known(&tpl)?;
    if !can_setup(&u) {
        return Err(deny("Chỉ văn thư hoặc quản trị được thay mẫu in"));
    }
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::exec(&mut c, "UPDATE doc_templates SET deleted_at = ? WHERE tpl = ? AND deleted_at IS NULL", &p![now_str(), tpl]).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.template.reset", "doc_template", 0, &format!("Dùng lại mẫu in mặc định: {name}")).await;
    reply(json!({ "ok": true }))
}

pub(super) async fn org(svc: &DocsService) -> Value {
    let get = |v: Option<Value>, d: &str| v.and_then(|v| v.as_str().map(str::to_string)).filter(|x| !x.is_empty()).unwrap_or_else(|| d.to_string());
    let rieng = svc.setting("docs.place_name").await;
    let dia_danh = platform_core::cau_hinh::dia_danh(&svc.pg, rieng.as_ref().and_then(Value::as_str)).await;
    json!({
        "co_quan_chu_quan": get(svc.setting("org.parent").await, CO_QUAN_CHU_QUAN_MAC_DINH).to_uppercase(),
        "co_quan": get(svc.setting("org.name").await, TEN_CO_QUAN_MAC_DINH).to_uppercase(),
        "dia_danh": dia_danh,
    })
}
fn extend(mut base: Value, more: Value) -> Value {
    if let (Some(a), Value::Object(b)) = (base.as_object_mut(), more) {
        a.extend(b);
    }
    base
}
/// “ngày 08 tháng 12 năm 2026” — ngày < 10 và tháng 1, 2 ghi thêm số 0 (Phụ lục I NĐ 30).
fn long_date(ymd: &str) -> String {
    let ymd = if ymd.len() >= 10 { ymd.to_string() } else { today_str() };
    let n = |r: std::ops::Range<usize>| ymd.get(r).and_then(|x| x.parse::<u32>().ok()).unwrap_or(0);
    let (y, m, d) = (n(0..4), n(5..7), n(8..10));
    let month = if m <= 2 { format!("{m:02}") } else { m.to_string() };
    format!("ngày {d:02} tháng {month} năm {y}")
}
fn first(d: &Value, keys: &[&str]) -> String {
    keys.iter().map(|k| db::s(d, k)).find(|x| !x.is_empty()).unwrap_or_default()
}
async fn name_by(svc: &DocsService, d: &Value, k: &str) -> String {
    match db::id_of(d, k) {
        Some(x) => svc.name_of(x).await,
        None => String::new(),
    }
}
fn is_secret(d: &Value) -> bool {
    !matches!(db::s(d, "secrecy").as_str(), "" | "normal")
}

async fn incoming(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    let not_found = || missing("Không tìm thấy văn bản đến");
    let d = svc.get_in(id).await.map_err(ise)?.ok_or_else(not_found)?;
    if !svc.can_view_in(&u, id).await {
        return Err(not_found());
    }
    let asg = svc
        .all(
            "SELECT x.role, u.full_name AS user_name, dd.name AS dept_name FROM doc_incoming_assignees x \
             LEFT JOIN users u ON u.id = x.user_id LEFT JOIN departments dd ON dd.id = x.dept_id WHERE x.doc_id = ? \
             ORDER BY CASE x.role WHEN 'main' THEN 0 WHEN 'collab' THEN 1 WHEN 'handler' THEN 2 ELSE 3 END, x.id",
            &p![id],
        )
        .await
        .map_err(ise)?;
    let names = |role: &str| {
        asg.iter()
            .filter(|x| db::s(x, "role") == role)
            .map(|x| {
                if role == "main" && !db::s(x, "dept_name").is_empty() {
                    format!("{} ({})", db::s(x, "dept_name"), db::s(x, "user_name"))
                } else {
                    first(x, &["user_name", "dept_name"])
                }
            })
            .collect::<Vec<_>>()
            .join("; ")
    };
    let secret = is_secret(&d);
    let (urgency, secrecy) = (db::s(&d, "urgency"), db::s(&d, "secrecy"));
    let mut mark = String::new();
    if urgency != "normal" {
        mark.push_str(&format!(", {}", label(URGENCY, &urgency)));
    }
    if secret {
        mark.push_str(&format!(", {}", label(SECRECY, &secrecy)));
    }
    let day = |k: &str| fmt_d(&db::s(&d, k));
    let or_dots = |v: String| if v.is_empty() { "…".to_string() } else { v };
    let kind = Some(type_name(&db::s(&d, "type_code"))).filter(|x| !x.is_empty()).unwrap_or("Văn bản");
    let data = extend(org(&svc).await, json!({
        "ngay_thang_nam": long_date(&first(&d, &["directed_at", "created_at"])), "loai_van_ban": kind,
        "so_ky_hieu": or_dots(db::s(&d, "symbol")), "ngay_van_ban": or_dots(day("doc_date")), "co_quan_ban_hanh": d["issuer"],
        "trich_yeu": if secret { json!("(văn bản mật)") } else { d["summary"].clone() },
        "so_den": format!("{}/{}", db::i(&d, "number"), db::i(&d, "year")), "ngay_den": day("received_date"), "do_khan_mat": mark,
        "y_kien_chi_dao": db::s(&d, "direction"), "chu_tri": names("main"), "phoi_hop": names("collab"),
        "han_xu_ly": if db::s(&d, "directed_at").is_empty() { String::new() } else { day("due_date") },
        "ngay_chi_dao": day("directed_at"), "lanh_dao": name_by(&svc, &d, "directed_by").await,
        "y_kien_phong": db::s(&d, "dept_note"), "ca_nhan_giai_quyet": names("handler"), "ngay_y_kien_phong": day("dept_note_at"),
        "lanh_dao_phong": name_by(&svc, &d, "dept_note_by").await, "de_xuat": db::s(&d, "handler_note"), "ngay_de_xuat": day("handler_note_at"),
        "nguoi_giai_quyet": name_by(&svc, &d, "handler_note_by").await, "ket_qua": db::s(&d, "result"),
    }));
    let (n, y) = (db::i(&d, "number"), db::i(&d, "year"));
    svc.audit(u.id, "doc_incoming.print", "doc_incoming", id, &format!("In phiếu giải quyết văn bản đến số {n}/{y} (.docx)")).await;
    let link = format!("{}/ui/docs?den={id}", app_base(&svc, &h).await);
    render_qr(&svc, "phieu_giai_quyet", &data, format!("phieu-giai-quyet-van-ban-den-{n}-{y}.docx"), &link, &format!("Số đến {n}/{y}")).await
}

async fn outgoing(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Res {
    let not_found = || missing("Không tìm thấy văn bản đi");
    let d = svc.get_out(id).await.map_err(ise)?.ok_or_else(not_found)?;
    if !svc.can_view_out(&u, id).await {
        return Err(not_found());
    }
    let dept = match db::id_of(&d, "dept_id") {
        Some(x) => svc.dept(x).await,
        None => None,
    };
    // Chỉ nêu văn bản đến được trả lời khi người in được xem nó.
    let mut reply_to = "Không".to_string();
    if let Some(i) = db::id_of(&d, "reply_to_incoming_id") {
        if svc.can_view_in(&u, i).await {
            if let Some(x) = svc.get_in(i).await.map_err(ise)? {
                reply_to = format!("Văn bản đến số {}/{}", db::i(&x, "number"), db::i(&x, "year"));
                if !db::s(&x, "symbol").is_empty() {
                    reply_to.push_str(&format!(" ({} của {})", db::s(&x, "symbol"), db::s(&x, "issuer")));
                }
            }
        }
    }
    let files = svc
        .all("SELECT original_name FROM files WHERE entity IN ('doc_outgoing','doc_outgoing_mat') AND entity_id = ? AND deleted_at IS NULL ORDER BY id", &p![id])
        .await
        .map_err(ise)?
        .iter()
        .map(|f| db::s(f, "original_name"))
        .collect::<Vec<_>>()
        .join("; ");
    let signer = name_by(&svc, &d, "signer_id").await;
    let title = svc
        .one("SELECT title FROM users WHERE id = ?", &p![db::id_of(&d, "signer_id")])
        .await
        .map_err(ise)?
        .map(|x| db::s(&x, "title"))
        .unwrap_or_default();
    let mode = db::s(&d, "sign_mode");
    let to = match mode.as_str() {
        "gd" => "Giám đốc",
        "kt" => "Phó Giám đốc",
        _ => "Trưởng phòng Hành chính - Tổng hợp",
    };
    let kind = type_name(&db::s(&d, "type_code"));
    let mut symbol = db::s(&d, "symbol");
    if symbol.is_empty() {
        let cfg = super::numbers::config(&svc).await;
        let mut c = svc.pg.acquire().await.map_err(ise)?;
        let mut rec = d.clone();
        rec["kind"] = json!("out");
        symbol = super::numbers::make_symbol(&mut c, &cfg, &rec, 0).await.map_err(ise)?;
        if let Some(rest) = symbol.strip_prefix("00") {
            symbol = format!("…{rest}");
        }
    }
    let done = |note: &str, at: &str, verb: &str| {
        let note = db::s(&d, note);
        let at = db::s(&d, at);
        match (note.is_empty(), at.is_empty()) {
            (false, _) => note,
            (true, false) => format!("Đã {verb} {}", fmt_d(&at)),
            _ => String::new(),
        }
    };
    let data = extend(org(&svc).await, json!({
        "ngay_thang_nam": long_date(&first(&d, &["submitted_at", "created_at"])), "kinh_gui": format!("{to} {signer}").trim(),
        "trich_yeu": if is_secret(&d) { json!("(văn bản mật)") } else { d["summary"].clone() }, "loai_van_ban": kind,
        "so_ky_hieu": symbol, "don_vi_soan": dept.map(|x| db::s(&x, "name")).unwrap_or_default(), "nguoi_soan": name_by(&svc, &d, "drafter_id").await,
        "nguoi_ky_nhay": if db::id_of(&d, "reviewer_id").is_some() { name_by(&svc, &d, "reviewer_id").await } else { "Không qua ký nháy".into() },
        "nguoi_ky": if title.is_empty() { signer.clone() } else { format!("{signer} – {title}") },
        "hinh_thuc_ky": sign_label(&mode, &svc.ma_phong_tl().await), "do_khan": label(URGENCY, &db::s(&d, "urgency")), "do_mat": label(SECRECY, &db::s(&d, "secrecy")),
        "noi_nhan": db::s(&d, "recipients"), "so_ban": db::s(&d, "copies"), "tra_loi_van_ban": reply_to,
        "tai_lieu_kem": if files.is_empty() { "Không".to_string() } else { files },
        "noi_dung_trinh": Some(db::s(&d, "note")).filter(|x| !x.is_empty()).unwrap_or_else(|| format!(
            "Kính trình {signer} xem xét, ký ban hành {} nêu trên.", Some(kind).filter(|x| !x.is_empty()).unwrap_or("văn bản").to_lowercase())),
        "y_kien_ky_nhay": done("review_note", "reviewed_at", "ký nháy"), "y_kien_ky": done("sign_note", "signed_at", "ký"),
    }));
    svc.audit(u.id, "doc_outgoing.print", "doc_outgoing", id, &format!("In phiếu trình văn bản đi #{id} (.docx)")).await;
    let link = format!("{}/ui/docs?di={id}", app_base(&svc, &h).await);
    let lookup = Some(db::s(&d, "symbol")).filter(|x| !x.is_empty()).unwrap_or_else(|| format!("Văn bản đi #{id}"));
    render_qr(&svc, "phieu_trinh", &data, format!("phieu-trinh-van-ban-di-{id}.docx"), &link, &lookup).await
}

/// Sổ đăng ký bản Word: dùng đúng dữ liệu (và quyền, che trích yếu mật) của sổ trên màn hình.
async fn register(State(svc): Svc, AuthUser(u): AuthUser, Path(book): Path<String>, Query(q): Query<HashMap<String, String>>) -> Res {
    let tpl = match book.as_str() {
        "incoming" => "so_den",
        "outgoing" => "so_di",
        "internal" => "so_noi_bo",
        _ => return Err(missing("Sổ không hợp lệ")),
    };
    if ![PERM_VIEW_ALL, PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_INT_ISSUE].iter().any(|x| u.can(x)) {
        return Err(deny("Chỉ văn thư, lãnh đạo được in sổ đăng ký văn bản"));
    }
    let y = today_str()[..4].to_string();
    let pick = |k: &str, d: String| q.get(k).filter(|v| !v.is_empty()).map(|v| v.chars().take(10).collect()).unwrap_or(d);
    let from: String = pick("from", format!("{y}-01-01"));
    let to: String = pick("to", today_str());
    if from > to {
        return Err(bad("Khoảng thời gian không hợp lệ"));
    }
    let mut query = HashMap::from([("from".to_string(), from.clone()), ("to".to_string(), to.clone())]);
    let book_id = q.get("book_id").and_then(|v| v.parse::<i64>().ok()).filter(|x| *x > 0);
    if let Some(b) = book_id {
        query.insert("book_id".into(), b.to_string());
    }
    let res = match tpl {
        "so_den" => super::reports::incoming(State(svc.clone()), AuthUser(u.clone()), Query(query)).await?,
        "so_di" => super::reports::outgoing(State(svc.clone()), AuthUser(u.clone()), Query(query)).await?,
        _ => super::internal::register(State(svc.clone()), AuthUser(u.clone()), Query(query)).await?,
    };
    let body = axum::body::to_bytes(res.into_body(), usize::MAX).await.map_err(|_| bad("Không đọc được sổ"))?;
    let parsed: Value = serde_json::from_slice(&body).map_err(|_| bad("Không đọc được sổ"))?;
    let rows: Vec<Value> = parsed["rows"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|x| {
            let day = |k: &str| fmt_d(&db::s(x, k));
            if tpl == "so_den" {
                json!({ "ngay_den": day("received_date"), "so_den": x["number"], "tac_gia": x["issuer"], "so_ky_hieu": db::s(x, "symbol"),
                    "ngay_van_ban": day("doc_date"), "trich_yeu": x["type_summary"], "noi_nhan": x["recipients"], "ngay_chuyen": day("transfer_date"), "ky_nhan": "", "ghi_chu": x["note"] })
            } else {
                let mut note = vec![];
                if tpl == "so_noi_bo" && book_id.is_none() {
                    note.push(db::s(x, "book_name"));
                }
                note.push(db::s(x, "note"));
                note.retain(|s| !s.is_empty());
                json!({ "so_ky_hieu": x["symbol"], "ngay_van_ban": day("issued_date"), "trich_yeu": x["type_summary"], "nguoi_ky": x["signer"], "noi_nhan": x["recipients"],
                    "ban_luu": x["archive"], "so_ban": x["copies"], "ngay_chuyen": day("transfer_date"), "ky_nhan": "", "ghi_chu": note.join("; ") })
            }
        })
        .collect();
    let book_name = match book_id.filter(|_| tpl == "so_noi_bo") {
        Some(b) => svc.one("SELECT name FROM doc_internal_books WHERE id = ? AND deleted_at IS NULL", &p![b]).await.map_err(ise)?.map(|x| db::s(&x, "name")),
        None => None,
    };
    let year = |s: &str| s.get(..4).unwrap_or_default().to_string();
    let title = book_name.unwrap_or_else(|| {
        if year(&to) == year(&from) { format!("Năm {}", year(&from)) } else { format!("Năm {}–{}", year(&from), year(&to)) }
    });
    let data = extend(org(&svc).await, json!({
        "ten_so": title, "tu_ngay": fmt_d(&from), "den_ngay": fmt_d(&to), "tong_so": rows.len(), "ngay_in": fmt_d(&today_str()), "ds": rows,
    }));
    let name = templates::catalog().into_iter().find(|t| t.0 == tpl).map_or("", |t| t.1);
    svc.audit(u.id, "docs.register.print", "settings", 0, &format!("In {name} từ {} đến {} (.docx)", fmt_d(&from), fmt_d(&to))).await;
    render(&svc, tpl, &data, format!("{}-{from}-{to}.docx", tpl.replace('_', "-"))).await
}
