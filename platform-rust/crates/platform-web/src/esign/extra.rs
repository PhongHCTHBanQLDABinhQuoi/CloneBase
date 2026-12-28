//! Gói 2: bản nháp trình ký, bàn giao lượt ký cho người được ủy quyền, khung mã QR / ngày ký trên trang.
use super::*;

// ── Bản nháp (chỉ người soạn thấy; chưa tạo hồ sơ, chưa gửi cho ai) ──────────────────────────
const MAX_DRAFTS: i64 = 30;
const MAX_DRAFT_BYTES: usize = 100_000;

fn draft_parts(b: &Value) -> Result<(String, String), Response> {
    let p = b.get("payload").filter(|p| p.is_object()).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Thiếu nội dung bản nháp"))?;
    let text = p.to_string();
    if text.len() > MAX_DRAFT_BYTES {
        return Err(fail(StatusCode::BAD_REQUEST, "Bản nháp quá lớn"));
    }
    Ok((trunc(s_of(p, "title").trim(), 300), text))
}
pub(super) async fn draft_list(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    let mut rows = qa(&svc.db, "SELECT id, title, payload, updated_at FROM esign_drafts WHERE user_id = ? ORDER BY updated_at DESC, id DESC", &[P::I(u.id)]).await.map_err(server_err)?;
    for r in &mut rows {
        let p = serde_json::from_str::<Value>(&s_of(r, "payload")).unwrap_or_else(|_| json!({}));
        r["payload"] = p;
    }
    ok(json!(rows))
}
pub(super) async fn draft_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let (title, text) = draft_parts(&b)?;
    let _g = svc.write_lock.clone().lock_owned().await;
    if qn(&svc.db, "SELECT COUNT(*) FROM esign_drafts WHERE user_id = ?", &[P::I(u.id)]).await.map_err(server_err)? >= MAX_DRAFTS {
        return Err(fail(StatusCode::BAD_REQUEST, "Bạn đã có quá nhiều bản nháp, hãy xóa bớt"));
    }
    let id = qins(&svc.db, "INSERT INTO esign_drafts (user_id, title, payload, updated_at) VALUES (?, ?, ?, ?)", &[P::I(u.id), P::S(title), P::S(text), P::S(now_str())]).await.map_err(server_err)?;
    ok(json!({"id": id}))
}
pub(super) async fn draft_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let (title, text) = draft_parts(&b)?;
    own_draft(&svc, &u, id).await?;
    qx(&svc.db, "UPDATE esign_drafts SET title = ?, payload = ?, updated_at = ? WHERE id = ? AND user_id = ?", &[P::S(title), P::S(text), P::S(now_str()), P::I(id), P::I(u.id)]).await.map_err(server_err)?;
    ok(json!({"id": id}))
}
pub(super) async fn draft_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    own_draft(&svc, &u, id).await?;
    qx(&svc.db, "DELETE FROM esign_drafts WHERE id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await.map_err(server_err)?;
    ok(json!({"ok": true}))
}
/// Bản nháp của người khác coi như không tồn tại — kể cả với quản trị.
async fn own_draft(svc: &EsignService, u: &User, id: i64) -> Result<(), Response> {
    if qn(&svc.db, "SELECT COUNT(*) FROM esign_drafts WHERE id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await.map_err(server_err)? == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy bản nháp"));
    }
    Ok(())
}

// ── Bàn giao lượt ký ─────────────────────────────────────────────────────────────────────────
/// Người được mình ủy quyền (đang hiệu lực). Ủy quyền hết hạn / đã thu hồi không tính.
async fn delegates_now(svc: &EsignService, principal: i64) -> Result<Vec<Value>, Response> {
    let now = now_str();
    qa(&svc.db, "SELECT DISTINCT u.id, u.full_name FROM dl_delegations d JOIN users u ON u.id = d.delegate_id \
                 WHERE d.principal_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? \
                   AND u.status = 'active' AND u.deleted_at IS NULL ORDER BY u.full_name",
        &[P::I(principal), P::S(now.clone()), P::S(now)]).await.map_err(server_err)
}
/// Lượt ký còn mở của chính người gọi (không gồm bước cấp số — bước đó gắn với quyền văn thư).
async fn open_turn(svc: &EsignService, u: &User, d: &Value) -> Result<Value, Response> {
    if s_of(d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, "Hồ sơ không còn chờ ký"));
    }
    let s = svc.my_signer(i_of(d, "id"), u.id).await.map_err(server_err)?
        .ok_or_else(|| fail(StatusCode::FORBIDDEN, "Bạn không có tên trong danh sách người ký của hồ sơ này"))?;
    if !["pending", "waiting"].contains(&s_of(&s, "status").as_str()) || s_of(&s, "role") == "number" {
        return Err(fail(StatusCode::BAD_REQUEST, "Lượt của bạn không bàn giao được"));
    }
    Ok(s)
}
pub(super) async fn handover_options(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    let d = load_doc(&svc, &u, id).await?;
    open_turn(&svc, &u, &d).await?;
    ok(json!(delegates_now(&svc, u.id).await?))
}
pub(super) async fn handover(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _g = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(&svc, &u, id).await?;
    let s = open_turn(&svc, &u, &d).await?;
    let to = i_of(&b, "user_id");
    if !delegates_now(&svc, u.id).await?.iter().any(|x| i_of(x, "id") == to) || to == u.id {
        return Err(fail(StatusCode::BAD_REQUEST, "Chỉ bàn giao được cho người bạn đang ủy quyền"));
    }
    if svc.my_signer(id, to).await.map_err(server_err)?.is_some() {
        return Err(fail(StatusCode::BAD_REQUEST, "Người này đã có tên trong danh sách ký"));
    }
    let target = platform_core::rbac::load_user(&svc.db, to).await.map_err(server_err)?
        .filter(|t| t.can("esign.use"))
        .ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Người nhận chưa được dùng Ký điện tử"))?;
    // Bàn giao không được mở thêm quyền: người nhận phải tự xem được mục nguồn (kể cả văn bản mật).
    if let Some(t) = opt_s(&d, "source_type") {
        if !core.entities.can_view(&target, &t, i_of(&d, "source_id")).await {
            return Err(fail(StatusCode::FORBIDDEN, "Người nhận không có quyền xem mục nguồn của hồ sơ"));
        }
    }
    qx(&svc.db, "UPDATE esign_signers SET user_id = ?, delegated_from = COALESCE(delegated_from, ?), sla_reminded_at = NULL WHERE id = ?",
        &[P::I(to), P::I(u.id), P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)", &[P::I(id), P::I(u.id)]).await.map_err(server_err)?;
    let note = trunc(s_of(&b, "note").trim(), 500);
    let (from_name, to_name) = (svc.name_of(u.id).await, svc.name_of(to).await);
    let extra = if note.is_empty() { String::new() } else { format!(": {note}") };
    svc.hist(id, Some(u.id), "handover", &format!("bàn giao lượt ký cho {to_name}{extra}"), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.handover", Some(id), &format!("Bàn giao lượt ký hồ sơ {}", s_of(&d, "code"))).await;
    svc.notify_doc(&d, &[to], "esign.turn", &format!("{from_name} bàn giao lượt ký cho bạn"), &format!("Mã hồ sơ {}", s_of(&d, "code")), Some(u.id)).await;
    svc.notify_doc(&d, &[i_of(&d, "created_by")], "esign.handover", &format!("{from_name} đã bàn giao lượt ký"), &format!("Người ký mới: {to_name}"), Some(u.id)).await;
    ok(json!({"ok": true}))
}

// ── Khung mã QR / ngày ký ────────────────────────────────────────────────────────────────────
/// Chuẩn hóa `marks: {qr, date}`; trả `None` khi không đặt khung nào.
pub(super) fn norm_marks(v: Option<&Value>, page_count: i64) -> Result<Option<Value>, Response> {
    let mut out = serde_json::Map::new();
    for (key, who) in [("qr", "khung mã QR"), ("date", "khung ngày ký")] {
        let Some(b) = v.and_then(|v| v.get(key)).filter(|b| !b.is_null()) else { continue };
        let boxes = ext::norm_placements(Some(&json!([b])), page_count, who)?;
        if let Some(b) = boxes.into_iter().next() {
            out.insert(key.into(), b);
        }
    }
    Ok((!out.is_empty()).then(|| Value::Object(out)))
}
/// Đóng khung đã đặt vào bản đã ký, ngay trước khi thêm trang xác nhận.
pub(super) async fn apply_marks(svc: &EsignService, host: Option<&str>, proto: Option<&str>, d: &Value, bytes: Vec<u8>, completed_at: &str) -> Result<Vec<u8>, Response> {
    let Some(marks) = opt_s(d, "marks").and_then(|m| serde_json::from_str::<Value>(&m).ok()) else { return Ok(bytes) };
    let font_path = ext::setting_str(svc, "esign.font_path", "").await;
    let mut fonts = pdf::Fonts::resolve(&font_path);
    let bad = |e: String| { tracing::error!("esign: đóng khung QR/ngày lỗi: {e}"); fail(StatusCode::BAD_REQUEST, "Không đóng được khung mã QR / ngày ký vào PDF") };
    let mut out = bytes;
    if let Some(b) = marks.get("date") {
        out = pdf::stamp_signature(&out, std::slice::from_ref(b), None, &date_text(completed_at), "black", &mut fonts).map_err(bad)?;
    }
    if let Some(b) = marks.get("qr") {
        let url = ext::verify_url_from(svc, host, proto, d).await;
        out = pdf::stamp_qr(&out, b, &url, &mut fonts).map_err(bad)?;
    }
    Ok(out)
}
/// "Ngày 05 tháng 01 năm 2027" (thể thức NĐ 30: thêm số 0 cho ngày < 10 và tháng 1, 2).
fn date_text(at: &str) -> String {
    let mut p = at.get(..10).unwrap_or("").split('-').map(|x| x.parse::<u32>().unwrap_or(0));
    let (y, m, d) = (p.next().unwrap_or(0), p.next().unwrap_or(0), p.next().unwrap_or(0));
    let month = if m < 3 { format!("{m:02}") } else { m.to_string() };
    format!("Ngày {d:02} tháng {month} năm {y}")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn marks_are_validated_and_date_follows_format() {
        let b = json!({"page": 1, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.1});
        assert!(norm_marks(None, 3).unwrap().is_none());
        assert!(norm_marks(Some(&json!({"qr": null})), 3).unwrap().is_none());
        assert_eq!(norm_marks(Some(&json!({"qr": b})), 3).unwrap().unwrap()["qr"]["page"], 1);
        assert!(norm_marks(Some(&json!({"date": {"page": 9, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.1}})), 3).is_err());
        assert_eq!(date_text("2027-01-05 08:00:00"), "Ngày 05 tháng 01 năm 2027");
        assert_eq!(date_text("2026-12-28 08:00:00"), "Ngày 28 tháng 12 năm 2026");
    }
}
