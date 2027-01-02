//! sso — đăng nhập một lần (SSO) qua OpenID Connect (dòng 473).
//!
//! # Vì sao làm như thế này
//!
//! SSO là chỗ dễ mở toang cả hệ thống nhất, nên bản này cố tình **hẹp**:
//!
//! 1. **Không bao giờ tự tạo tài khoản.** Định danh bên ngoài chỉ được LIÊN KẾT với một tài khoản
//!    đã đăng ký sẵn trong hệ thống. Cơ quan cấp trên mở định danh cho cả thành phố; để tự tạo thì
//!    bất kỳ ai có định danh thành phố cũng vào được dữ liệu của Ban. Quyền vẫn do quản trị của Ban
//!    cấp, y như trước — SSO chỉ thay chỗ gõ mật khẩu.
//! 2. **Không vượt qua xác thực hai lớp.** Ai đã bật 2FA thì đăng nhập bằng SSO vẫn phải qua bước
//!    nhập mã, đúng bước 2 cũ (`POST /api/auth/login/2fa`). Mã chờ đi qua **cookie chỉ máy chủ đọc**,
//!    không nằm trên thanh địa chỉ. (Trước WAVE 8.7 cổng Rust từng tạo phiên thẳng ở bước 1 ⇒ bỏ qua
//!    bước 2; không lặp lại lỗi đó ở lối vào mới.)
//! 3. **Chỉ gọi nhà cung cấp qua `https`**, và địa chỉ phải công khai. Muốn thử với máy chủ giả trong
//!    mạng nội bộ thì phải bật riêng `sso.cho_phep_may_noi_bo` — mặc định TẮT.
//! 4. **Khoá bí mật (`client_secret`) không bao giờ đi ra khỏi máy chủ**: mọi tuyến đọc chỉ trả
//!    `co_khoa_bi_mat: true|false`.
//! 5. Mã đổi lấy phiếu đi kèm **PKCE (S256)** và **state dùng một lần** — quay lại lần hai với cùng
//!    một `state` là hỏng, vì dòng `sso_states` đã bị xoá ngay khi dùng.
//!
//! Chữ ký số (`id_token`) KHÔNG tự kiểm ở đây. Chủ thể lấy từ `userinfo`, gọi thẳng tới nhà cung cấp
//! qua TLS bằng chính phiếu vừa đổi được — tin cậy đến từ kênh TLS tới đúng máy chủ đã cấu hình, chứ
//! không từ chữ ký tự đọc. Tự viết phần kiểm chữ ký JWT là chỗ dễ sai hơn nhiều so với một lần gọi
//! HTTPS nữa.

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use platform_core::{auth, PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::auth::{err, AuthUser};
use crate::tables_svc::{all, count, one, run, P};
use crate::AppState;

type Out = Result<Response, Response>;

const STATE_PHUT: i64 = 10;
const COOKIE_2FA: &str = "qtdh_sso_2fa";
const KHOP: [&str; 2] = ["email", "username"];

fn bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
fn forb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn js(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn vs(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
fn vi(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
}
fn txt(b: &Value, k: &str) -> String {
    b.get(k).map(|v| v.as_str().map(String::from).unwrap_or_else(|| if v.is_null() { String::new() } else { v.to_string() })).unwrap_or_default().trim().to_string()
}

/// Mã ngẫu nhiên dùng cho `state` / `verifier` — cùng nguồn với mã phiên.
fn ma_ngau_nhien() -> Result<String, Response> {
    auth::new_session_token().map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "không tạo được mã ngẫu nhiên"))
}

fn s256(v: &str) -> String {
    use base64::Engine;
    use sha2::Digest;
    let mut h = sha2::Sha256::new();
    h.update(v.as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(h.finalize())
}

/// Ghép chuỗi tham số đúng cách (không tự nối chuỗi, không tự thoát ký tự).
fn thamso(pairs: &[(&str, &str)]) -> String {
    reqwest::Url::parse_with_params("http://x/", pairs).map(|u| u.query().unwrap_or("").to_string()).unwrap_or_default()
}

// ── Kiểm địa chỉ nhà cung cấp ──────────────────────────────────────────────

/// `https` bắt buộc; địa chỉ phải công khai, trừ khi quản trị bật riêng cho máy nội bộ.
async fn dia_chi_duoc(db: &PgPool, url: &str, cho_noi_bo: bool) -> Result<(), String> {
    let u = reqwest::Url::parse(url).map_err(|_| format!("Địa chỉ không hợp lệ: {url}"))?;
    if u.scheme() != "https" && !cho_noi_bo {
        return Err("Địa chỉ nhà cung cấp phải dùng https".into());
    }
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() {
        return Err("Địa chỉ nhà cung cấp thiếu tên máy chủ".into());
    }
    if cho_noi_bo {
        return Ok(());
    }
    // Dùng lại đúng bộ kiểm địa chỉ của webhook: chặn mạng nội bộ, mạng vòng lặp, địa chỉ dành riêng.
    let _ = db;
    if !crate::automation::webhook_host::host_cong_khai(&host).await {
        return Err("Địa chỉ nhà cung cấp trỏ vào mạng nội bộ; muốn thử thì bật sso.cho_phep_may_noi_bo".into());
    }
    Ok(())
}

async fn cho_noi_bo(db: &PgPool) -> bool {
    // `settings.value` của bản này giữ JSON, nên giá trị "1" nằm trong cặp nháy. Đọc thẳng chuỗi thô
    // thì cờ luôn TẮT dù quản trị đã bật — lỗi này đã bắt được ở cổng kiểm.
    let v = one(db, "SELECT value FROM settings WHERE key = 'sso.cho_phep_may_noi_bo'", &[]).await;
    let raw = v.as_ref().map(|r| vs(r, "value")).unwrap_or_default();
    let raw = serde_json::from_str::<Value>(raw.trim()).map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).unwrap_or(raw);
    matches!(raw.trim(), "1" | "true" | "yes")
}

// ── Quản trị nhà cung cấp ──────────────────────────────────────────────────

fn chi_quan_tri(u: &User) -> Result<(), Response> {
    if u.is_admin {
        return Ok(());
    }
    Err(forb("Chỉ quản trị hệ thống được cấu hình đăng nhập một lần"))
}

/// Bản ghi nhà cung cấp dành cho quản trị — **không kèm khoá bí mật**.
fn cho_quan_tri(r: &Value) -> Value {
    json!({
        "id": vi(r, "id"), "slug": vs(r, "slug"), "name": vs(r, "name"), "issuer": vs(r, "issuer"),
        "authorize_url": vs(r, "authorize_url"), "token_url": vs(r, "token_url"), "userinfo_url": vs(r, "userinfo_url"),
        "client_id": vs(r, "client_id"), "scopes": vs(r, "scopes"), "khop_theo": vs(r, "khop_theo"),
        "mien_cho_phep": vs(r, "mien_cho_phep"), "is_active": vi(r, "is_active") == 1,
        "co_khoa_bi_mat": !vs(r, "client_secret").is_empty(),
        "created_at": vs(r, "created_at"), "updated_at": vs(r, "updated_at"),
    })
}

async fn providers_admin(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    chi_quan_tri(&u)?;
    let rows = all(&st.pg, "SELECT * FROM sso_providers WHERE deleted_at IS NULL ORDER BY id", &[]).await;
    let mut items = vec![];
    for r in &rows {
        let mut it = cho_quan_tri(r);
        let n = count(&st.pg, "SELECT COUNT(*) FROM sso_links WHERE provider_id = ?", &[P::I(vi(r, "id"))]).await;
        it["so_lien_ket"] = json!(n);
        items.push(it);
    }
    js(json!({ "items": items, "khop_theo": KHOP, "cho_may_noi_bo": cho_noi_bo(&st.pg).await }))
}

/// Mã nhà cung cấp: **từ chối**, không âm thầm gạn. Gạn thì "KHÔNG HỢP LỆ!!" thành "khnghpl" và
/// quản trị có một nhà cung cấp mang cái mã chẳng ai gõ lại được — cổng kiểm đã bắt đúng chỗ này.
fn doc_slug(s: &str) -> String {
    let s = s.trim();
    if s.is_empty() || s.len() > 32 || !s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
        return String::new();
    }
    s.to_string()
}

/// Kiểm và chuẩn hoá một bản cấu hình. `cu` = bản đang có (khi sửa).
async fn doc_cau_hinh(db: &PgPool, b: &Value, cu: Option<&Value>) -> Result<Value, Response> {
    let noi_bo = cho_noi_bo(db).await;
    let lay = |k: &str, mac_dinh: &str| -> String {
        if b.get(k).is_some() {
            txt(b, k)
        } else {
            cu.map(|c| vs(c, k)).unwrap_or_else(|| mac_dinh.to_string())
        }
    };
    let slug = doc_slug(&lay("slug", "").to_ascii_lowercase());
    if slug.is_empty() {
        return Err(bad("Mã nhà cung cấp chỉ gồm chữ thường, số và dấu gạch ngang"));
    }
    let name = lay("name", "");
    if name.is_empty() {
        return Err(bad("Thiếu tên nhà cung cấp"));
    }
    let khop = lay("khop_theo", "email");
    if !KHOP.contains(&khop.as_str()) {
        return Err(bad("Chỉ khớp tài khoản theo email hoặc username"));
    }
    let authorize = lay("authorize_url", "");
    let token = lay("token_url", "");
    let userinfo = lay("userinfo_url", "");
    for (nhan, u) in [("địa chỉ chuyển tới", &authorize), ("địa chỉ đổi phiếu", &token), ("địa chỉ đọc định danh", &userinfo)] {
        if u.is_empty() {
            return Err(bad(&format!("Thiếu {nhan}")));
        }
        if let Err(m) = dia_chi_duoc(db, u, noi_bo).await {
            return Err(bad(&m));
        }
    }
    let client_id = lay("client_id", "");
    if client_id.is_empty() {
        return Err(bad("Thiếu mã ứng dụng (client_id) do nhà cung cấp cấp"));
    }
    // Khoá bí mật: chỉ ghi đè khi lần này có gửi; gửi rỗng lúc sửa = giữ nguyên khoá cũ.
    let secret = match b.get("client_secret").map(|v| v.as_str().unwrap_or("").trim().to_string()) {
        Some(s) if !s.is_empty() => s,
        _ => cu.map(|c| vs(c, "client_secret")).unwrap_or_default(),
    };
    if secret.is_empty() {
        return Err(bad("Thiếu khoá bí mật (client_secret) do nhà cung cấp cấp"));
    }
    let mien = lay("mien_cho_phep", "").to_ascii_lowercase();
    let scopes = {
        let s = lay("scopes", "openid profile email");
        if s.is_empty() { "openid profile email".to_string() } else { s }
    };
    let bat = match b.get("is_active") {
        Some(v) => matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || v.as_str().is_some_and(|x| x == "1" || x == "true"),
        None => cu.map(|c| vi(c, "is_active") == 1).unwrap_or(false),
    };
    Ok(json!({
        "slug": slug, "name": name, "issuer": lay("issuer", ""), "authorize_url": authorize, "token_url": token,
        "userinfo_url": userinfo, "client_id": client_id, "client_secret": secret, "scopes": scopes,
        "khop_theo": khop, "mien_cho_phep": mien, "is_active": i64::from(bat),
    }))
}

async fn provider_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    chi_quan_tri(&u)?;
    if !crate::auth::csrf_ok(&h) {
        return Err(forb("Thiếu dấu xác nhận yêu cầu"));
    }
    let c = doc_cau_hinh(&st.pg, &b, None).await?;
    if count(&st.pg, "SELECT COUNT(*) FROM sso_providers WHERE slug = ? AND deleted_at IS NULL", &[P::S(vs(&c, "slug"))]).await > 0 {
        return Err(bad("Mã nhà cung cấp đã có"));
    }
    run(
        &st.pg,
        "INSERT INTO sso_providers (slug, name, issuer, authorize_url, token_url, userinfo_url, client_id, client_secret, scopes, khop_theo, mien_cho_phep, is_active, created_by, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
        &[
            P::S(vs(&c, "slug")), P::S(vs(&c, "name")), P::S(vs(&c, "issuer")), P::S(vs(&c, "authorize_url")),
            P::S(vs(&c, "token_url")), P::S(vs(&c, "userinfo_url")), P::S(vs(&c, "client_id")), P::S(vs(&c, "client_secret")),
            P::S(vs(&c, "scopes")), P::S(vs(&c, "khop_theo")), P::S(vs(&c, "mien_cho_phep")), P::I(vi(&c, "is_active")), P::I(u.id),
        ],
    )
    .await?;
    let r = one(&st.pg, "SELECT * FROM sso_providers WHERE slug = ? AND deleted_at IS NULL", &[P::S(vs(&c, "slug"))]).await;
    ghi_kiem_toan(&st.pg, u.id, "sso.provider_create", &format!("Thêm nhà cung cấp đăng nhập một lần: {}", vs(&c, "name"))).await;
    js(json!({ "item": r.as_ref().map(cho_quan_tri) }))
}

async fn provider_update(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    chi_quan_tri(&u)?;
    if !crate::auth::csrf_ok(&h) {
        return Err(forb("Thiếu dấu xác nhận yêu cầu"));
    }
    let Some(cu) = one(&st.pg, "SELECT * FROM sso_providers WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
        return Err(err(StatusCode::NOT_FOUND, "Không có nhà cung cấp này"));
    };
    let c = doc_cau_hinh(&st.pg, &b, Some(&cu)).await?;
    if vs(&c, "slug") != vs(&cu, "slug")
        && count(&st.pg, "SELECT COUNT(*) FROM sso_providers WHERE slug = ? AND id <> ? AND deleted_at IS NULL", &[P::S(vs(&c, "slug")), P::I(id)]).await > 0
    {
        return Err(bad("Mã nhà cung cấp đã có"));
    }
    run(
        &st.pg,
        "UPDATE sso_providers SET slug = ?, name = ?, issuer = ?, authorize_url = ?, token_url = ?, userinfo_url = ?, \
         client_id = ?, client_secret = ?, scopes = ?, khop_theo = ?, mien_cho_phep = ?, is_active = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        &[
            P::S(vs(&c, "slug")), P::S(vs(&c, "name")), P::S(vs(&c, "issuer")), P::S(vs(&c, "authorize_url")),
            P::S(vs(&c, "token_url")), P::S(vs(&c, "userinfo_url")), P::S(vs(&c, "client_id")), P::S(vs(&c, "client_secret")),
            P::S(vs(&c, "scopes")), P::S(vs(&c, "khop_theo")), P::S(vs(&c, "mien_cho_phep")), P::I(vi(&c, "is_active")), P::I(id),
        ],
    )
    .await?;
    ghi_kiem_toan(&st.pg, u.id, "sso.provider_update", &format!("Sửa nhà cung cấp đăng nhập một lần: {}", vs(&c, "name"))).await;
    let r = one(&st.pg, "SELECT * FROM sso_providers WHERE id = ?", &[P::I(id)]).await;
    js(json!({ "item": r.as_ref().map(cho_quan_tri) }))
}

async fn provider_delete(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    chi_quan_tri(&u)?;
    if !crate::auth::csrf_ok(&h) {
        return Err(forb("Thiếu dấu xác nhận yêu cầu"));
    }
    let Some(cu) = one(&st.pg, "SELECT * FROM sso_providers WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
        return Err(err(StatusCode::NOT_FOUND, "Không có nhà cung cấp này"));
    };
    run(&st.pg, "UPDATE sso_providers SET deleted_at = datetime('now','localtime'), is_active = 0 WHERE id = ?", &[P::I(id)]).await?;
    // Gỡ luôn các liên kết: để lại thì bật lại nhà cung cấp là người cũ vào thẳng, không ai rà lại.
    run(&st.pg, "DELETE FROM sso_links WHERE provider_id = ?", &[P::I(id)]).await?;
    ghi_kiem_toan(&st.pg, u.id, "sso.provider_delete", &format!("Gỡ nhà cung cấp đăng nhập một lần: {}", vs(&cu, "name"))).await;
    js(json!({ "ok": true }))
}

/// Quản trị gỡ liên kết của một người (người đó quay lại dùng mật khẩu).
async fn link_delete(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Path((id, uid)): Path<(i64, i64)>) -> Out {
    chi_quan_tri(&u)?;
    if !crate::auth::csrf_ok(&h) {
        return Err(forb("Thiếu dấu xác nhận yêu cầu"));
    }
    let n = run(&st.pg, "DELETE FROM sso_links WHERE provider_id = ? AND user_id = ?", &[P::I(id), P::I(uid)]).await?;
    if n == 0 {
        return Err(err(StatusCode::NOT_FOUND, "Người này chưa liên kết định danh"));
    }
    ghi_kiem_toan(&st.pg, u.id, "sso.link_delete", &format!("Gỡ liên kết định danh của người dùng #{uid}")).await;
    js(json!({ "ok": true }))
}

async fn ghi_kiem_toan(db: &PgPool, uid: i64, action: &str, mo_ta: &str) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at) VALUES (?, ?, 'sso', 0, ?, datetime('now','localtime'))",
        &[P::I(uid), P::S(action.into()), P::S(mo_ta.into())],
    )
    .await;
}

// ── Lối vào cho người đăng nhập ────────────────────────────────────────────

/// Danh sách nút "đăng nhập bằng …" cho màn hình đăng nhập. Chỉ tên và mã, không gì khác.
async fn providers_public(State(st): State<AppState>) -> Out {
    let rows = all(&st.pg, "SELECT slug, name FROM sso_providers WHERE is_active = 1 AND deleted_at IS NULL ORDER BY id", &[]).await;
    js(json!({ "items": rows.iter().map(|r| json!({ "slug": vs(r, "slug"), "name": vs(r, "name") })).collect::<Vec<_>>() }))
}

/// Đường dẫn quay về, luôn do CHÍNH máy chủ này dựng từ tên máy trong yêu cầu — không nhận từ ngoài.
fn dia_chi_quay_ve(h: &HeaderMap, slug: &str) -> String {
    let host = h.get("x-forwarded-host").or_else(|| h.get(axum::http::header::HOST)).and_then(|v| v.to_str().ok()).unwrap_or("localhost");
    let scheme = h.get("x-forwarded-proto").and_then(|v| v.to_str().ok()).unwrap_or(if host.starts_with("localhost") || host.starts_with("127.0.0.1") { "http" } else { "https" });
    format!("{scheme}://{host}/api/auth/sso/{slug}/callback")
}

/// Chỉ nhận đường dẫn nội bộ làm nơi quay về sau khi vào được (không nhận địa chỉ ngoài).
fn noi_quay_ve(raw: &str) -> String {
    let s = raw.trim();
    if s.starts_with('/') && !s.starts_with("//") && !s.contains('\\') && s.len() < 300 {
        s.to_string()
    } else {
        "/".to_string()
    }
}

async fn start(State(st): State<AppState>, Path(slug): Path<String>, h: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Out {
    let Some(p) = one(&st.pg, "SELECT * FROM sso_providers WHERE slug = ? AND is_active = 1 AND deleted_at IS NULL", &[P::S(doc_slug(&slug.to_ascii_lowercase()))]).await else {
        return Err(err(StatusCode::NOT_FOUND, "Không có nhà cung cấp này, hoặc chưa được bật"));
    };
    let state = ma_ngau_nhien()?;
    let verifier = ma_ngau_nhien()?;
    let nonce = ma_ngau_nhien()?;
    let next = noi_quay_ve(q.get("next").map(String::as_str).unwrap_or("/"));
    let _ = run(&st.pg, "DELETE FROM sso_states WHERE expires_at < datetime('now','localtime')", &[]).await;
    run(
        &st.pg,
        "INSERT INTO sso_states (id, provider_id, verifier, nonce, next_url, ip, created_at, expires_at) \
         VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'), datetime('now','localtime', '+' || ? || ' minutes'))",
        &[
            P::S(auth::hash_token(&state)), P::I(vi(&p, "id")), P::S(verifier.clone()), P::S(nonce.clone()),
            P::S(next), P::S(crate::auth::client_ip(&h)), P::I(STATE_PHUT),
        ],
    )
    .await?;
    let redirect = dia_chi_quay_ve(&h, &vs(&p, "slug"));
    let qs = thamso(&[
        ("response_type", "code"),
        ("client_id", &vs(&p, "client_id")),
        ("redirect_uri", &redirect),
        ("scope", &vs(&p, "scopes")),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge", &s256(&verifier)),
        ("code_challenge_method", "S256"),
    ]);
    let noi = vs(&p, "authorize_url");
    let url = format!("{noi}{}{qs}", if noi.contains('?') { '&' } else { '?' });
    js(json!({ "url": url, "provider": vs(&p, "name") }))
}

/// Về màn hình đăng nhập kèm lý do, KHÔNG kèm chi tiết (đừng nói cho người lạ biết tài khoản nào có).
fn ve_man_dang_nhap(ly_do: &str) -> Response {
    Redirect::to(&format!("/ui/login?sso_error={ly_do}")).into_response()
}

async fn callback(State(st): State<AppState>, jar: CookieJar, Path(slug): Path<String>, h: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Out {
    let db = &st.pg;
    let Some(p) = one(db, "SELECT * FROM sso_providers WHERE slug = ? AND is_active = 1 AND deleted_at IS NULL", &[P::S(doc_slug(&slug.to_ascii_lowercase()))]).await else {
        return Ok(ve_man_dang_nhap("khong_co_nha_cung_cap"));
    };
    if q.get("error").is_some() {
        return Ok(ve_man_dang_nhap("nha_cung_cap_tu_choi"));
    }
    let (Some(code), Some(state)) = (q.get("code"), q.get("state")) else {
        return Ok(ve_man_dang_nhap("thieu_ma"));
    };
    // `state` DÙNG MỘT LẦN: đọc xong xoá ngay, nên phát lại cùng một lần quay về là hỏng.
    let sid = auth::hash_token(state);
    let Some(ss) = one(db, "SELECT * FROM sso_states WHERE id = ? AND provider_id = ? AND expires_at >= datetime('now','localtime')", &[P::S(sid.clone()), P::I(vi(&p, "id"))]).await else {
        return Ok(ve_man_dang_nhap("buoc_cho_het_han"));
    };
    let _ = run(db, "DELETE FROM sso_states WHERE id = ?", &[P::S(sid)]).await;

    let noi_bo = cho_noi_bo(db).await;
    let redirect = dia_chi_quay_ve(&h, &vs(&p, "slug"));
    let Ok(dinh_danh) = doi_phieu(db, &p, code, &vs(&ss, "verifier"), &redirect, noi_bo).await else {
        return Ok(ve_man_dang_nhap("khong_doc_duoc_dinh_danh"));
    };
    let subject = vs(&dinh_danh, "sub");
    if subject.is_empty() {
        return Ok(ve_man_dang_nhap("dinh_danh_thieu_chu_the"));
    }
    let email = vs(&dinh_danh, "email").to_ascii_lowercase();

    // Tên miền thư được phép (nếu có đặt).
    let mien = vs(&p, "mien_cho_phep");
    if !mien.trim().is_empty() {
        let cac: Vec<String> = mien.split(|c: char| c == ',' || c == ';' || c.is_whitespace()).filter(|s| !s.is_empty()).map(|s| s.trim_start_matches('@').to_string()).collect();
        let duoc = email.rsplit_once('@').map(|(_, d)| cac.iter().any(|m| m == d)).unwrap_or(false);
        if !duoc {
            ghi_that_bai(db, &h, &email, "Tên miền thư không được phép").await;
            return Ok(ve_man_dang_nhap("mien_khong_duoc_phep"));
        }
    }

    // 1) Đã liên kết rồi thì đi thẳng theo liên kết (đổi thư bên nhà cung cấp không kéo sang tài khoản khác).
    let san = one(db, "SELECT user_id FROM sso_links WHERE provider_id = ? AND subject = ?", &[P::I(vi(&p, "id")), P::S(subject.clone())]).await;
    let uid = match san {
        Some(r) => vi(&r, "user_id"),
        None => {
            // 2) Chưa liên kết: khớp với MỘT tài khoản đã đăng ký sẵn. Không khớp ⇒ dừng, KHÔNG tạo mới.
            let (cot, gia_tri) = match vs(&p, "khop_theo").as_str() {
                "username" => ("username", vs(&dinh_danh, "preferred_username").to_ascii_lowercase()),
                _ => ("email", email.clone()),
            };
            if gia_tri.is_empty() {
                ghi_that_bai(db, &h, &email, "Định danh không có trường để khớp").await;
                return Ok(ve_man_dang_nhap("dinh_danh_thieu_truong_khop"));
            }
            let sql = format!("SELECT id FROM users WHERE lower({cot}) = ? AND status = 'active' AND deleted_at IS NULL");
            let hop = all(db, &sql, &[P::S(gia_tri.clone())]).await;
            if hop.len() != 1 {
                ghi_that_bai(db, &h, &gia_tri, if hop.is_empty() { "Không có tài khoản đã đăng ký khớp định danh" } else { "Định danh khớp nhiều tài khoản" }).await;
                return Ok(ve_man_dang_nhap("khong_co_tai_khoan"));
            }
            let uid = vi(&hop[0], "id");
            // Một tài khoản chỉ gắn MỘT định danh của mỗi nhà cung cấp.
            if count(db, "SELECT COUNT(*) FROM sso_links WHERE provider_id = ? AND user_id = ?", &[P::I(vi(&p, "id")), P::I(uid)]).await > 0 {
                ghi_that_bai(db, &h, &gia_tri, "Tài khoản đã gắn một định danh khác").await;
                return Ok(ve_man_dang_nhap("tai_khoan_da_gan_dinh_danh_khac"));
            }
            run(
                db,
                "INSERT INTO sso_links (provider_id, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, datetime('now','localtime'))",
                &[P::I(vi(&p, "id")), P::S(subject.clone()), P::I(uid), P::S(email.clone())],
            )
            .await?;
            ghi_kiem_toan(db, uid, "sso.link_create", &format!("Liên kết định danh {} cho người dùng #{uid}", vs(&p, "name"))).await;
            uid
        }
    };

    // Tài khoản phải còn dùng được — kiểm lại ở đây, vì liên kết cũ vẫn nằm đó khi người ta nghỉ việc.
    let Some(tk) = one(
        db,
        "SELECT username, status, CASE WHEN locked_until IS NOT NULL AND locked_until > datetime('now','localtime') THEN 1 ELSE 0 END AS locked, \
                CASE WHEN expires_at IS NOT NULL AND substr(expires_at,1,10) < date('now','localtime') THEN 1 ELSE 0 END AS expired, \
                CASE WHEN totp_secret IS NULL OR totp_secret = '' THEN 0 ELSE 1 END AS totp \
         FROM users WHERE id = ? AND deleted_at IS NULL",
        &[P::I(uid)],
    )
    .await
    else {
        return Ok(ve_man_dang_nhap("tai_khoan_khong_dung_duoc"));
    };
    let username = vs(&tk, "username");
    if vs(&tk, "status") != "active" || vi(&tk, "locked") == 1 || vi(&tk, "expired") == 1 {
        ghi_that_bai(db, &h, &username, "Tài khoản bị khoá, hết hạn hoặc ngừng dùng").await;
        return Ok(ve_man_dang_nhap("tai_khoan_khong_dung_duoc"));
    }
    let _ = run(db, "UPDATE sso_links SET last_login_at = datetime('now','localtime') WHERE provider_id = ? AND subject = ?", &[P::I(vi(&p, "id")), P::S(subject)]).await;
    let next = noi_quay_ve(&vs(&ss, "next_url"));

    // XÁC THỰC HAI LỚP vẫn phải qua: SSO không phải cửa sau.
    if vi(&tk, "totp") == 1 {
        let ma_cho = ma_ngau_nhien()?;
        let _ = run(db, "DELETE FROM login_challenges WHERE expires_at < datetime('now','localtime')", &[]).await;
        run(
            db,
            "INSERT INTO login_challenges (id, user_id, remember, attempts, ip, created_at, expires_at) \
             VALUES (?, ?, 0, 0, ?, datetime('now','localtime'), datetime('now','localtime', '+5 minutes'))",
            &[P::S(auth::hash_token(&ma_cho)), P::I(uid), P::S(crate::auth::client_ip(&h))],
        )
        .await?;
        crate::auth::record_login(db, &h, Some(uid), &username, false, Some("Chờ xác thực hai lớp (SSO)")).await;
        let c = Cookie::build((COOKIE_2FA, ma_cho))
            .path("/")
            .http_only(true)
            .secure(st.cookie_secure)
            .same_site(SameSite::Lax)
            .max_age(time::Duration::minutes(5))
            .build();
        return Ok((jar.add(c), Redirect::to("/ui/login?sso=2fa")).into_response());
    }

    let Ok(token) = auth::create_session(db, uid).await else {
        return Ok(ve_man_dang_nhap("khong_tao_duoc_phien"));
    };
    let _ = run(
        db,
        "UPDATE sessions SET ip = ?, user_agent = ?, remember = 0 WHERE id = ?",
        &[P::S(crate::auth::client_ip(&h)), P::S(crate::auth::user_agent(&h)), P::S(auth::hash_token(&token))],
    )
    .await;
    crate::auth::record_login(db, &h, Some(uid), &username, true, None).await;
    ghi_kiem_toan(db, uid, "auth.sso_login", &format!("Đăng nhập một lần qua {}", vs(&p, "name"))).await;
    let jar = jar.add(crate::auth::session_cookie(&token, st.cookie_secure, false));
    Ok((jar, Redirect::to(&next)).into_response())
}

async fn ghi_that_bai(db: &PgPool, h: &HeaderMap, ai: &str, ly_do: &str) {
    crate::auth::record_login(db, h, None, ai, false, Some(ly_do)).await;
}

/// Đổi `code` lấy phiếu, rồi đọc định danh ở `userinfo`. Khoá bí mật chỉ đi trong thân yêu cầu TLS.
async fn doi_phieu(db: &PgPool, p: &Value, code: &str, verifier: &str, redirect: &str, noi_bo: bool) -> Result<Value, String> {
    let token_url = vs(p, "token_url");
    let info_url = vs(p, "userinfo_url");
    dia_chi_duoc(db, &token_url, noi_bo).await?;
    dia_chi_duoc(db, &info_url, noi_bo).await?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let body = thamso(&[
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect),
        ("client_id", &vs(p, "client_id")),
        ("client_secret", &vs(p, "client_secret")),
        ("code_verifier", verifier),
    ]);
    let res = client
        .post(&token_url)
        .header("content-type", "application/x-www-form-urlencoded")
        .header("accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| "Không gọi được nhà cung cấp".to_string())?;
    if !res.status().is_success() {
        return Err(format!("Nhà cung cấp trả mã {}", res.status().as_u16()));
    }
    let than = res.text().await.map_err(|_| "Không đọc được trả lời".to_string())?;
    let v: Value = serde_json::from_str(&than).map_err(|_| "Trả lời của nhà cung cấp không phải JSON".to_string())?;
    let access = vs(&v, "access_token");
    if access.is_empty() {
        return Err("Nhà cung cấp không trả phiếu truy cập".into());
    }
    let res = client
        .get(&info_url)
        .header("authorization", format!("Bearer {access}"))
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|_| "Không đọc được định danh".to_string())?;
    if !res.status().is_success() {
        return Err(format!("Đọc định danh trả mã {}", res.status().as_u16()));
    }
    let than = res.text().await.map_err(|_| "Không đọc được định danh".to_string())?;
    serde_json::from_str(&than).map_err(|_| "Định danh trả về không phải JSON".to_string())
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/auth/sso/providers", get(providers_public))
        .route("/api/auth/sso/{slug}/start", post(start))
        .route("/api/auth/sso/{slug}/callback", get(callback))
        .route("/api/admin/sso/providers", get(providers_admin).post(provider_create))
        .route("/api/admin/sso/providers/{id}", axum::routing::put(provider_update).delete(provider_delete))
        .route("/api/admin/sso/providers/{id}/links/{uid}", axum::routing::delete(link_delete))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chi_nhan_duong_dan_noi_bo_lam_noi_quay_ve() {
        assert_eq!(noi_quay_ve("/tai-lieu"), "/tai-lieu");
        assert_eq!(noi_quay_ve("https://ngoai.example/x"), "/");
        assert_eq!(noi_quay_ve("//ngoai.example/x"), "/");
        assert_eq!(noi_quay_ve("/\\ngoai"), "/");
        assert_eq!(noi_quay_ve(""), "/");
    }

    #[test]
    fn ma_thach_thuc_pkce_dung_s256_url_safe() {
        // Vectơ trong RFC 7636 phần phụ lục B.
        assert_eq!(s256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn slug_tu_choi_ky_tu_la() {
        assert_eq!(doc_slug("thanh-pho-01"), "thanh-pho-01");
        assert_eq!(doc_slug("thanh-pho_01 X"), "");
        assert_eq!(doc_slug("../../etc"), "");
        assert_eq!(doc_slug("KHÔNG HỢP LỆ!!"), "");
    }
}
