//! Văn bản MẬT: xem/tải bản có DẤU CHÌM, chặn tải bản gốc (port `docs/routes-ext.js` secure/*
//! + `docs/service-ext.js`). Dấu chìm dựng bằng engine PDF dùng chung `crate::esign::pdf`.
//!
//! 3 route:
//!   GET /api/docs/secure/{kind}/{id}/files          — danh sách tệp mật (JSON, không lộ bản gốc)
//!   GET /api/docs/secure/file/{fid}[?download=1]     — bản có DẤU CHÌM (PDF; ảnh → 1 trang PDF)
//!   GET /api/docs/secure/file/{fid}/original         — bản GỐC (chỉ docs.secret.original, có nhật ký)
//!
//! Kiểm quyền 2 lớp: per-request (đăng nhập) + per-object (`can_view_in`/`can_view_out`); bản gốc
//! cần quyền tường minh `docs.secret.original` (admin `*` KHÔNG tự có — kiểm perms trực tiếp).

use super::{bad, deny, ise, missing, now_str, reply, DocsService, Res, PERM_SECRET_ORIGINAL};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use platform_core::User;
use serde_json::json;
use std::collections::HashMap;
use super::db::{p, P, i as di, s as ds};

type Svc = State<DocsService>;

fn is_secret_v(d: &serde_json::Value) -> bool {
    !matches!(ds(d, "secrecy").as_str(), "" | "normal")
}
/// Thực thể tệp của từng loại (khớp các lời gọi sync_secure_files hiện có).
fn entities_of(kind: &str) -> &'static [&'static str] {
    match kind {
        "in" => &["doc_incoming"],
        "out" => &["doc_outgoing", "doc_outgoing_signed"],
        _ => &[],
    }
}
fn base_of(entity: &str) -> &str { entity.strip_suffix("_mat").unwrap_or(entity) }
fn kind_of_base(base: &str) -> Option<&'static str> {
    if base == "doc_incoming" { Some("in") }
    else if base == "doc_outgoing" || base == "doc_outgoing_signed" { Some("out") }
    else { None }
}
fn entity_label(base: &str) -> &'static str {
    match base { "doc_incoming" => "Tệp văn bản đến", "doc_outgoing" => "Dự thảo/bản đã ký", "doc_outgoing_signed" => "Bản đã ký phát hành", _ => "Tệp" }
}

async fn load_doc(svc: &DocsService, u: &User, kind: &str, id: i64) -> Result<serde_json::Value, axum::response::Response> {
    match kind {
        "in" => {
            let d = svc.get_in(id).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đến"))?;
            if !svc.can_view_in(u, id).await { return Err(deny("Bạn không có quyền xem văn bản này")); }
            Ok(d)
        }
        "out" => {
            let d = svc.get_out(id).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đi"))?;
            if !svc.can_view_out(u, id).await { return Err(deny("Bạn không có quyền xem văn bản này")); }
            Ok(d)
        }
        _ => Err(bad("Loại văn bản không hợp lệ")),
    }
}

/// `GET /secure/{kind}/{id}/files` — danh sách tệp (bản mật = thực thể `*_mat`).
async fn files_list(State(svc): Svc, AuthUser(u): AuthUser, Path((kind, id)): Path<(String, i64)>) -> Res {
    if kind == "internal" { return Err(bad("Văn bản nội bộ không có độ mật")); }
    let d = load_doc(&svc, &u, &kind, id).await?;
    // Đồng bộ tệp thường ↔ *_mat theo độ mật hiện tại.
    svc.sync_secure_files(entities_of(&kind), id, &ds(&d, "secrecy")).await;
    let ents: Vec<String> = entities_of(&kind).iter().map(|b| format!("{b}_mat")).collect();
    let mut files = vec![];
    if !ents.is_empty() {
        let placeholders = ents.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let mut ps: Vec<P> = ents.iter().map(|e| P::S(e.clone())).collect();
        ps.push(P::I(id));
        let sql = format!(
            "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.entity, f.uploaded_by, u.full_name AS uploaded_by_name \
             FROM files f LEFT JOIN users u ON u.id = f.uploaded_by \
             WHERE f.entity IN ({placeholders}) AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id");
        for f in svc.all(&sql, &ps).await.map_err(ise)? {
            let name = ds(&f, "original_name");
            let mime = ds(&f, "mime");
            let viewable = mime.contains("pdf") || mime.contains("image/png") || mime.contains("image/jpeg") || mime.contains("image/jpg")
                || { let l = name.to_lowercase(); l.ends_with(".pdf") || l.ends_with(".png") || l.ends_with(".jpg") || l.ends_with(".jpeg") };
            let base = base_of(&ds(&f, "entity")).to_string();
            let mut o = f.clone();
            o["group"] = json!(base);
            o["group_label"] = json!(entity_label(&base));
            o["viewable"] = json!(viewable);
            files.push(o);
        }
    }
    let secrecy = ds(&d, "secrecy");
    reply(json!({
        "files": files,
        "can_original": u.perms.iter().any(|x| x == PERM_SECRET_ORIGINAL),
        "font_ok": resolve_fonts(&svc).await.unicode,
        "secrecy": secrecy,
        "secrecy_label": super::meta::label(super::meta::SECRECY, &secrecy),
    }))
}

/// Tệp mật theo id → (file, kind, doc, secret) sau khi kiểm quyền xem per-object.
async fn secure_file_of(svc: &DocsService, u: &User, fid: i64) -> Result<(serde_json::Value, &'static str, serde_json::Value, bool), axum::response::Response> {
    let f = svc.one("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &p![fid]).await.map_err(ise)?
        .ok_or_else(|| missing("Tệp không tồn tại"))?;
    let entity = ds(&f, "entity");
    let base = base_of(&entity).to_string();
    let Some(kind) = kind_of_base(&base) else { return Err(deny("Tệp không thuộc văn bản")); };
    let eid = di(&f, "entity_id");
    let d = load_doc(svc, u, kind, eid).await?;
    let secret = entity.ends_with("_mat");
    Ok((f, kind, d, secret))
}

async fn read_file_bytes(f: &serde_json::Value) -> Result<Vec<u8>, axum::response::Response> {
    let path = super::print::upload_path(&ds(f, "stored_path")).ok_or_else(|| missing("Tệp đã bị mất trên máy chủ"))?;
    tokio::fs::read(&path).await.map_err(|_| missing("Tệp đã bị mất trên máy chủ"))
}

fn stamp_time() -> String {
    let n = now_str(); // "YYYY-MM-DD HH:MM:SS"
    if n.len() >= 19 { format!("{} {}/{}/{}", &n[11..19], &n[8..10], &n[5..7], &n[0..4]) } else { n }
}
fn client_ip(h: &HeaderMap) -> String {
    let get = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    get("x-forwarded-for").and_then(|v| v.split(',').next_back().map(|s| s.trim().to_string())).filter(|s| !s.is_empty())
        .or_else(|| get("x-real-ip")).unwrap_or_default().chars().take(64).collect()
}
fn slug(s: &str) -> String {
    let a = crate::esign::pdf::to_ascii(s).to_lowercase();
    let mut out = String::new();
    let mut dash = false;
    for c in a.chars() {
        if c.is_ascii_alphanumeric() { out.push(c); dash = false; }
        else if !dash { out.push('-'); dash = true; }
    }
    out.trim_matches('-').to_string()
}
async fn resolve_fonts(svc: &DocsService) -> crate::esign::pdf::Fonts {
    fn pick(v: Option<serde_json::Value>) -> Option<String> {
        v.and_then(|v| v.as_str().map(str::to_string)).filter(|s| !s.trim().is_empty())
    }
    let mut fp = pick(svc.setting("docs.font_path").await);
    if fp.is_none() { fp = pick(svc.setting("esign.font_path").await); }
    crate::esign::pdf::Fonts::resolve(&fp.unwrap_or_default())
}
fn can_watermark(bytes: &[u8]) -> bool {
    let is_pdf = bytes.get(..bytes.len().min(1024)).map(|h| h.windows(5).any(|w| w == b"%PDF-")).unwrap_or(false);
    is_pdf || crate::esign::pdf::img::detect(bytes).is_some()
}

/// `GET /secure/file/{fid}` — bản có dấu chìm (PDF). `?download=1` để tải.
async fn secure_view(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(fid): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Res {
    let (f, kind, d, _secret) = secure_file_of(&svc, &u, fid).await?;
    let bytes = read_file_bytes(&f).await?;
    if !can_watermark(&bytes) {
        return Err(bad("Tệp không phải PDF hoặc ảnh JPG/PNG nên không xem trực tiếp được. Liên hệ văn thư để được cấp bản phù hợp."));
    }
    let secrecy = ds(&d, "secrecy");
    let label = if is_secret_v(&d) { format!("Văn bản {}", super::meta::label(super::meta::SECRECY, &secrecy).to_lowercase()) } else { "Bản xem có dấu chìm".to_string() };
    let info = crate::esign::pdf::WmInfo { name: svc.name_of(u.id).await, username: u.username.clone(), time: stamp_time(), ip: client_ip(&h), label };
    let mut fonts = resolve_fonts(&svc).await;
    let out = crate::esign::pdf::watermark(&bytes, &info, &mut fonts).map_err(bad)?;
    let dl = q.get("download").map(|v| v == "1").unwrap_or(false);
    let doc_entity = base_of(&ds(&f, "entity")).to_string();
    let eid = di(&f, "entity_id");
    svc.audit(u.id, if dl { "doc.secure.download" } else { "doc.secure.view" }, &doc_entity, eid,
        &format!("{} bản có dấu chìm tệp #{fid} (độ mật {secrecy})", if dl { "Tải" } else { "Xem" })).await;
    let name = format!("{}-dau-chim.pdf", slug(ds(&f, "original_name").rsplit_once('.').map(|(a, _)| a).unwrap_or(&ds(&f, "original_name"))));
    let disp = format!("{}; filename*=UTF-8''{name}", if dl { "attachment" } else { "inline" });
    let _ = kind;
    Ok(([
        (header::CONTENT_TYPE, "application/pdf".to_string()),
        (header::CONTENT_DISPOSITION, disp),
        (header::CACHE_CONTROL, "no-store".to_string()),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        (header::CONTENT_SECURITY_POLICY, "frame-ancestors 'self'".to_string()),
    ], out).into_response())
}

/// `GET /secure/file/{fid}/original` — bản gốc (không dấu chìm): chỉ `docs.secret.original`.
async fn secure_original(State(svc): Svc, AuthUser(u): AuthUser, Path(fid): Path<i64>) -> Res {
    let (f, _kind, d, _secret) = secure_file_of(&svc, &u, fid).await?;
    if !u.perms.iter().any(|x| x == PERM_SECRET_ORIGINAL) {
        return Err(deny("Văn bản mật chỉ được xem ở chế độ có dấu chìm. Bạn không có quyền tải bản gốc."));
    }
    let bytes = read_file_bytes(&f).await?;
    let doc_entity = base_of(&ds(&f, "entity")).to_string();
    let eid = di(&f, "entity_id");
    svc.audit(u.id, "doc.secure.original", &doc_entity, eid, &format!("Tải bản gốc tệp #{fid} của văn bản mật (độ mật {})", ds(&d, "secrecy"))).await;
    let mime = { let m = ds(&f, "mime"); if m.is_empty() { "application/octet-stream".to_string() } else { m } };
    let orig = ds(&f, "original_name");
    Ok(([
        (header::CONTENT_TYPE, mime),
        // `core/files.js` bọc tên tệp bằng `encodeURIComponent`; tên tệp tiếng Việt để nguyên thì
        // axum từ chối tiêu đề ("failed to parse header value", 500).
        (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", super::csv::enc(&orig))),
        (header::CACHE_CONTROL, "no-store".to_string()),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
    ], bytes).into_response())
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/secure/{kind}/{id}/files", get(files_list))
        .route("/api/docs/secure/file/{fid}", get(secure_view))
        .route("/api/docs/secure/file/{fid}/original", get(secure_original))
}
