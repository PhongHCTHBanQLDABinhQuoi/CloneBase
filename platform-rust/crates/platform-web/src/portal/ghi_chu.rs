//! Dòng 619 — Cổng nhân viên: **ghi chú cá nhân** và **tài liệu ghim** (kiểu Xspace).
//!
//! Cả hai là của RIÊNG một người: không chia sẻ, không bình luận, không ai khác đọc được — kể cả
//! quản trị viên — vì đây là chỗ ghi việc riêng, không phải hồ sơ công vụ. Mọi truy vấn vì thế luôn
//! kèm `user_id = <người đang đăng nhập>`, không nhận `user_id` từ người gọi.
//!
//! Tài liệu ghim chỉ là **lối tắt** tới một mục trong Kho tài liệu (không nhân bản tệp), và **chỉ ghim
//! được tài liệu mà chính mình là chủ hoặc chính mình tạo ra** — để cái lối tắt không thành đường vòng
//! đọc tài liệu của người khác khi quyền thay đổi về sau.
use super::*;

const TOI_DA_GHI_CHU: i64 = 500;
const TOI_DA_GHIM: i64 = 200;

fn txt(b: &Value, k: &str, max: usize) -> Option<String> {
    b.get(k).and_then(Value::as_str).map(|s| s.trim().chars().take(max).collect::<String>()).filter(|s| !s.is_empty())
}

fn bool_of(b: &Value, k: &str) -> Option<bool> {
    b.get(k).and_then(Value::as_bool)
}

// ───────────────────────── ghi chú ─────────────────────────

/// GET /api/portal/notes — ghi chú của CHÍNH mình, mục ghim lên đầu.
async fn notes_list(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    let rows = qa(
        &db,
        "SELECT id, title, body, color, pinned, sort_order, created_at, updated_at FROM portal_notes \
         WHERE user_id = ? AND deleted_at IS NULL ORDER BY pinned DESC, sort_order, id DESC",
        &[P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    ok(json!({ "rows": rows, "total": rows.len() }))
}

async fn note_create(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let title = txt(&b, "title", 200);
    let body = txt(&b, "body", 20000);
    // Ghi chú rỗng hoàn toàn thì không tạo: bấm nhầm sẽ đẻ ra một loạt thẻ trắng.
    if title.is_none() && body.is_none() {
        return Err(fail(StatusCode::BAD_REQUEST, "Ghi chú phải có tiêu đề hoặc nội dung"));
    }
    let n = qn(&db, "SELECT COUNT(*) FROM portal_notes WHERE user_id = ? AND deleted_at IS NULL", &[P::I(u.id)]).await.map_err(server_err)?;
    if n >= TOI_DA_GHI_CHU {
        return Err(fail(StatusCode::BAD_REQUEST, "Đã đạt số ghi chú tối đa — xóa bớt rồi thêm tiếp"));
    }
    let t = now_str();
    qx(
        &db,
        "INSERT INTO portal_notes (user_id, title, body, color, pinned, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        &[
            P::I(u.id),
            title.map_or(P::S(String::new()), P::S),
            body.map_or(P::S(String::new()), P::S),
            txt(&b, "color", 20).map_or(P::S(String::new()), P::S),
            P::I(bool_of(&b, "pinned").unwrap_or(false) as i64),
            P::I(b.get("sort_order").and_then(Value::as_i64).unwrap_or(0)),
            P::S(t.clone()),
            P::S(t),
        ],
    )
    .await
    .map_err(server_err)?;
    let id = qn(&db, "SELECT id FROM portal_notes WHERE user_id = ? ORDER BY id DESC LIMIT 1", &[P::I(u.id)]).await.map_err(server_err)?;
    ok(json!({"ok": true, "id": id}))
}

/// PUT /api/portal/notes/{id} — sửa một phần; chỉ ghi chú của chính mình.
async fn note_update(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let cu = q1(&db, "SELECT * FROM portal_notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(id), P::I(u.id)])
        .await
        .map_err(server_err)?;
    // Ghi chú của người khác và ghi chú không có thật trả CÙNG một lỗi: đừng để dò ra ai có ghi chú nào.
    let Some(cu) = cu else { return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy ghi chú")) };
    let title = match b.get("title") {
        Some(_) => txt(&b, "title", 200).unwrap_or_default(),
        None => s_of(&cu, "title"),
    };
    let body = match b.get("body") {
        Some(_) => txt(&b, "body", 20000).unwrap_or_default(),
        None => s_of(&cu, "body"),
    };
    if title.is_empty() && body.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Ghi chú phải có tiêu đề hoặc nội dung"));
    }
    let color = match b.get("color") {
        Some(_) => txt(&b, "color", 20).unwrap_or_default(),
        None => s_of(&cu, "color"),
    };
    let pinned = bool_of(&b, "pinned").unwrap_or(i_of(&cu, "pinned") != 0) as i64;
    let sort = b.get("sort_order").and_then(Value::as_i64).unwrap_or(i_of(&cu, "sort_order"));
    qx(
        &db,
        "UPDATE portal_notes SET title = ?, body = ?, color = ?, pinned = ?, sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        &[P::S(title), P::S(body), P::S(color), P::I(pinned), P::I(sort), P::S(now_str()), P::I(id), P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    ok(json!({"ok": true}))
}

async fn note_delete(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let n = qx(
        &db,
        "UPDATE portal_notes SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        &[P::S(now_str()), P::I(id), P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    if n == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy ghi chú"));
    }
    ok(json!({"ok": true}))
}

// ───────────────────────── tài liệu ghim ─────────────────────────

/// GET /api/portal/pinned-docs — lối tắt tới tài liệu của chính mình. Tài liệu đã bị xóa thì KHÔNG hiện
/// (lối tắt treo chẳng giúp ai), nhưng cũng không tự xóa bản ghi ghim: chủ tài liệu có thể khôi phục.
async fn pins_list(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    let rows = qa(
        &db,
        "SELECT p.id, p.drive_file_id, p.note, p.sort_order, p.created_at, f.name, f.mime, f.size, f.kind, f.updated_at \
         FROM portal_pinned_docs p JOIN drive_files f ON f.id = p.drive_file_id \
         WHERE p.user_id = ? AND p.deleted_at IS NULL AND f.deleted_at IS NULL \
           AND (f.owner_id = ? OR f.created_by = ?) \
         ORDER BY p.sort_order, p.id DESC",
        &[P::I(u.id), P::I(u.id), P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    ok(json!({ "rows": rows, "total": rows.len() }))
}

async fn pin_create(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let Some(fid) = b.get("drive_file_id").and_then(Value::as_i64).filter(|x| *x > 0) else {
        return Err(fail(StatusCode::BAD_REQUEST, "Thiếu tài liệu cần ghim"));
    };
    // CHỈ ghim được tài liệu của chính mình. Tài liệu của người khác và tài liệu không có thật trả
    // cùng một lỗi, để lối tắt không thành cách dò xem trong kho có những gì.
    let co = qn(
        &db,
        "SELECT COUNT(*) FROM drive_files WHERE id = ? AND deleted_at IS NULL AND (owner_id = ? OR created_by = ?)",
        &[P::I(fid), P::I(u.id), P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    if co == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy tài liệu của bạn"));
    }
    let n = qn(&db, "SELECT COUNT(*) FROM portal_pinned_docs WHERE user_id = ? AND deleted_at IS NULL", &[P::I(u.id)]).await.map_err(server_err)?;
    if n >= TOI_DA_GHIM {
        return Err(fail(StatusCode::BAD_REQUEST, "Đã ghim tối đa số tài liệu — bỏ bớt rồi ghim tiếp"));
    }
    if qn(
        &db,
        "SELECT COUNT(*) FROM portal_pinned_docs WHERE user_id = ? AND drive_file_id = ? AND deleted_at IS NULL",
        &[P::I(u.id), P::I(fid)],
    )
    .await
    .map_err(server_err)?
        > 0
    {
        return Err(fail(StatusCode::CONFLICT, "Tài liệu này đã được ghim"));
    }
    qx(
        &db,
        "INSERT INTO portal_pinned_docs (user_id, drive_file_id, note, sort_order, created_at) VALUES (?, ?, ?, ?, ?)",
        &[
            P::I(u.id),
            P::I(fid),
            txt(&b, "note", 500).map_or(P::S(String::new()), P::S),
            P::I(b.get("sort_order").and_then(Value::as_i64).unwrap_or(0)),
            P::S(now_str()),
        ],
    )
    .await
    .map_err(server_err)?;
    let id = qn(&db, "SELECT id FROM portal_pinned_docs WHERE user_id = ? ORDER BY id DESC LIMIT 1", &[P::I(u.id)]).await.map_err(server_err)?;
    ok(json!({"ok": true, "id": id}))
}

async fn pin_delete(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let n = qx(
        &db,
        "UPDATE portal_pinned_docs SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        &[P::S(now_str()), P::I(id), P::I(u.id)],
    )
    .await
    .map_err(server_err)?;
    if n == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy tài liệu đã ghim"));
    }
    ok(json!({"ok": true}))
}

pub(super) fn routes() -> Router<crate::AppState> {
    use axum::routing::{delete, put};
    Router::new()
        .route("/api/portal/notes", get(notes_list).post(note_create))
        .route("/api/portal/notes/{id}", put(note_update).delete(note_delete))
        .route("/api/portal/pinned-docs", get(pins_list).post(pin_create))
        .route("/api/portal/pinned-docs/{id}", delete(pin_delete))
}
