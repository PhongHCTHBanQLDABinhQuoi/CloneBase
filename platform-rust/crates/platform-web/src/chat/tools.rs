//! Tin nhắn — tiện ích chỉ có ở Rust: thẻ ngữ cảnh đầu nhóm, thẻ đề xuất/cuộc họp trong tin, danh mục kênh,
//! nhãn cá nhân, lọc "nhắc tới tôi", mời bằng liên kết, chủ đề (kênh con), nhắc khẩn và bản nháp.
//!
//! Mọi thao tác trên hội thoại kiểm tư cách THÀNH VIÊN trước (quản trị `*` không vượt), thao tác quản trị
//! kênh kiểm thêm quyền của kênh đó.

use super::*;
use axum::routing::delete;

const MAX_TABS: i64 = 12;
const MAX_LABELS: usize = 5;
const URGENT_PER_HOUR: i64 = 3;

fn short(b: &Value, key: &str, max: usize, what: &str) -> R<String> {
    let v = b.get(key).and_then(Value::as_str).unwrap_or("").trim().to_string();
    if v.chars().count() > max {
        return Err(bad(format!("{what} tối đa {max} ký tự")));
    }
    Ok(v)
}

fn new_token() -> R<String> {
    let mut b = [0u8; 24];
    getrandom::fill(&mut b).map_err(|_| (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "Không sinh được mã".into()))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

impl ChatService {
    /// Cộng/trừ một khoảng thời gian bằng hàm ngày của SQLite (cùng định dạng với `now_str`).
    async fn shift(&self, t: &str, by: &str) -> R<String> {
        Ok(self.one("SELECT datetime(?, ?) AS t", &a![t, by]).await?.map(|r| vs(&r, "t").to_string()).unwrap_or_default())
    }

    // ── Thẻ ngữ cảnh ─────────────────────────────────────────────────────────────────────
    pub async fn tabs(&self, u: &User, cid: i64) -> R<Value> {
        let (_, mb) = self.load_for_member(u, cid).await?;
        let mut items = self.all("SELECT t.id, t.title, t.url, t.created_by, t.created_at, us.full_name AS created_by_name FROM rs_chat_tabs t LEFT JOIN users us ON us.id = t.created_by WHERE t.conversation_id = ? ORDER BY t.id", &a![cid]).await?;
        for t in &mut items {
            t["can_delete"] = json!(vi(t, "created_by") == u.id || is_channel_admin(Some(&mb)));
        }
        Ok(json!({"items": items, "max": MAX_TABS}))
    }
    pub async fn add_tab(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được ghim thẻ trong kênh này"));
        }
        let title = short(b, "title", 60, "Tên thẻ")?;
        if title.is_empty() {
            return Err(bad("Vui lòng đặt tên thẻ"));
        }
        let url = crate::portal::internal_url(&short(b, "url", 300, "Đường dẫn")?).ok_or_else(|| bad("Chỉ ghim được đường dẫn trong hệ thống, bắt đầu bằng dấu /"))?;
        if self.val("SELECT COUNT(*) FROM rs_chat_tabs WHERE conversation_id = ?", &a![cid]).await? >= MAX_TABS {
            return Err(bad(format!("Mỗi hội thoại tối đa {MAX_TABS} thẻ")));
        }
        self.exec("INSERT INTO rs_chat_tabs (conversation_id, title, url, created_by, created_at) VALUES (?, ?, ?, ?, ?)", &a![cid, title, url, u.id, now_str()]).await?;
        self.tabs(u, cid).await
    }
    pub async fn remove_tab(&self, u: &User, cid: i64, id: i64) -> R<Value> {
        let (_, mb) = self.load_for_member(u, cid).await?;
        let t = self.one("SELECT * FROM rs_chat_tabs WHERE id = ? AND conversation_id = ?", &a![id, cid]).await?.ok_or_else(|| not_found("Không tìm thấy thẻ"))?;
        if vi(&t, "created_by") != u.id && !is_channel_admin(Some(&mb)) {
            return Err(forbidden("Chỉ người ghim hoặc quản trị kênh được gỡ thẻ"));
        }
        self.exec("DELETE FROM rs_chat_tabs WHERE id = ?", &a![id]).await?;
        self.tabs(u, cid).await
    }

    // ── Thẻ đề xuất / cuộc họp ───────────────────────────────────────────────────────────
    /// Tin chỉ lưu loại + mã đối tượng; nội dung và nút bấm do từng người xem tự tải theo quyền của họ.
    pub async fn post_card(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được gửi tin nhắn trong kênh này"));
        }
        let id = b.get("target_id").and_then(Value::as_i64).filter(|i| *i > 0).ok_or_else(|| bad("Thiếu mã đối tượng"))?;
        let (kind, text) = match b.get("kind").and_then(Value::as_str) {
            Some("request") => {
                let svc = crate::requests::RequestService::new(self.db.clone());
                let r = svc.get(id).await.map_err(db_err)?.ok_or_else(|| not_found("Không tìm thấy đề xuất"))?;
                if !svc.can_view(u, &r).await {
                    return Err(forbidden("Bạn không có quyền xem đề xuất này"));
                }
                ("request", "Thẻ đề xuất")
            }
            Some("meeting") => {
                let svc = crate::meetings::MeetingService::new(self.db.clone());
                let m = svc.get(id).await.map_err(db_err)?.ok_or_else(|| not_found("Không tìm thấy cuộc họp"))?;
                if !svc.can_view(u, &m).await.map_err(db_err)? {
                    return Err(forbidden("Bạn không có quyền xem cuộc họp này"));
                }
                ("meeting", "Thẻ cuộc họp")
            }
            _ => return Err(bad("Loại thẻ không hợp lệ")),
        };
        let t = now_str();
        let meta = json!({"card": {"kind": kind, "id": id}}).to_string();
        let mid = self
            .insert_id("INSERT INTO chat_messages (conversation_id, user_id, kind, body, search_text, has_files, created_at, meta) VALUES (?, ?, 'text', ?, '', 0, ?, ?)", &a![cid, u.id, text, t.clone(), meta])
            .await?;
        self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![mid, t.clone(), t.clone(), cid]).await?;
        self.exec("UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?", &a![mid, t, cid, u.id]).await?;
        self.push_message(cid, "message.new", mid).await;
        self.after_send(u, cid, mid, &[], None).await;
        self.msg_or_404(mid, Some(u.id)).await
    }

    // ── Danh mục, nhãn, nhắc tới tôi ─────────────────────────────────────────────────────
    /// Chỉ trả dữ liệu của hội thoại mình đang là thành viên.
    pub async fn organize(&self, u: &User) -> R<Value> {
        const MINE: &str = "SELECT mb.conversation_id FROM chat_members mb JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL WHERE mb.user_id = ?";
        let mut categories = Map::new();
        for r in self.all(&format!("SELECT conversation_id, category FROM rs_chat_categories WHERE conversation_id IN ({MINE})"), &a![u.id]).await? {
            categories.insert(vi(&r, "conversation_id").to_string(), r["category"].clone());
        }
        let mut labels: Map<String, Value> = Map::new();
        for r in self.all(&format!("SELECT conversation_id, label FROM rs_chat_labels WHERE user_id = ? AND conversation_id IN ({MINE}) ORDER BY label"), &a![u.id, u.id]).await? {
            if let Some(list) = labels.entry(vi(&r, "conversation_id").to_string()).or_insert_with(|| json!([])).as_array_mut() {
                list.push(r["label"].clone());
            }
        }
        let mentioned: Vec<i64> = self
            .all(
                "SELECT DISTINCT m.conversation_id FROM chat_messages m JOIN chat_members mb ON mb.conversation_id = m.conversation_id AND mb.user_id = ? \
                 JOIN chat_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL \
                 WHERE m.id > mb.last_read_id AND m.deleted_at IS NULL AND m.recalled_at IS NULL AND instr(COALESCE(m.mentions, ''), ?) > 0",
                &a![u.id, format!(",{},", u.id)],
            )
            .await?
            .iter()
            .map(|r| vi(r, "conversation_id"))
            .collect();
        Ok(json!({"categories": categories, "labels": labels, "mentioned": mentioned}))
    }
    pub async fn set_category(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        let (c, _) = self.load_for_member(u, cid).await?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Chỉ nhóm/kênh mới xếp danh mục"));
        }
        self.load_for_channel_admin(u, cid).await?;
        let category = short(b, "category", 40, "Danh mục")?;
        if category.is_empty() {
            self.exec("DELETE FROM rs_chat_categories WHERE conversation_id = ?", &a![cid]).await?;
        } else {
            self.exec(
                "INSERT INTO rs_chat_categories (conversation_id, category, updated_by, updated_at) VALUES (?, ?, ?, ?) \
                 ON CONFLICT(conversation_id) DO UPDATE SET category = excluded.category, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                &a![cid, category, u.id, now_str()],
            )
            .await?;
        }
        self.organize(u).await
    }
    pub async fn set_labels(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let mut labels: Vec<String> = vec![];
        for l in b.get("labels").and_then(Value::as_array).ok_or_else(|| bad("Thiếu danh sách nhãn"))? {
            let l = l.as_str().unwrap_or("").trim().to_string();
            if l.chars().count() > 30 {
                return Err(bad("Nhãn tối đa 30 ký tự"));
            }
            if !l.is_empty() && !labels.contains(&l) {
                labels.push(l);
            }
        }
        if labels.len() > MAX_LABELS {
            return Err(bad(format!("Tối đa {MAX_LABELS} nhãn mỗi hội thoại")));
        }
        self.exec("DELETE FROM rs_chat_labels WHERE user_id = ? AND conversation_id = ?", &a![u.id, cid]).await?;
        for l in labels {
            self.exec("INSERT INTO rs_chat_labels (user_id, conversation_id, label) VALUES (?, ?, ?)", &a![u.id, cid, l]).await?;
        }
        self.organize(u).await
    }

    // ── Mời bằng liên kết ────────────────────────────────────────────────────────────────
    async fn invite_gate(&self, u: &User, cid: i64) -> R<Value> {
        let (c, _) = self.load_for_member(u, cid).await?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Chỉ nhóm/kênh mới mời được bằng liên kết"));
        }
        if self.val("SELECT COUNT(*) FROM rs_chat_topics WHERE conversation_id = ?", &a![cid]).await? > 0 {
            return Err(bad("Chủ đề con chỉ nhận thành viên của nhóm cha"));
        }
        self.load_for_channel_admin(u, cid).await?;
        Ok(c)
    }
    pub async fn invites(&self, u: &User, cid: i64) -> R<Value> {
        self.invite_gate(u, cid).await?;
        let items = self.all("SELECT id, prefix, created_at, expires_at, max_uses, uses FROM rs_chat_invites WHERE conversation_id = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses ORDER BY id DESC", &a![cid, now_str()]).await?;
        Ok(json!({"items": items}))
    }
    /// Trả mã một lần duy nhất; CSDL chỉ giữ bản băm.
    pub async fn create_invite(&self, u: &User, cid: i64, b: &Value) -> R<(String, Value)> {
        self.invite_gate(u, cid).await?;
        let days = b.get("days").and_then(Value::as_i64).unwrap_or(7);
        let max_uses = b.get("max_uses").and_then(Value::as_i64).unwrap_or(20);
        if !(1..=30).contains(&days) || !(1..=200).contains(&max_uses) {
            return Err(bad("Hạn 1–30 ngày, số lượt 1–200"));
        }
        let token = new_token()?;
        let t = now_str();
        let expires = self.shift(&t, &format!("+{days} days")).await?;
        let id = self
            .insert_id(
                "INSERT INTO rs_chat_invites (conversation_id, token_hash, prefix, created_by, created_at, expires_at, max_uses) VALUES (?, ?, ?, ?, ?, ?, ?)",
                &a![cid, platform_core::auth::hash_token(&token), token[..6].to_string(), u.id, t.clone(), expires.clone(), max_uses],
            )
            .await?;
        self.audit(u.id, "chat.invite.create", "chat_conversation", Some(cid), "Tạo liên kết mời vào nhóm".to_string()).await;
        Ok((token, json!({"id": id, "expires_at": expires, "max_uses": max_uses})))
    }
    pub async fn revoke_invite(&self, u: &User, cid: i64, id: i64) -> R<Value> {
        self.invite_gate(u, cid).await?;
        let n = self.exec("UPDATE rs_chat_invites SET revoked_at = ? WHERE id = ? AND conversation_id = ? AND revoked_at IS NULL", &a![now_str(), id, cid]).await?;
        if n == 0 {
            return Err(not_found("Không tìm thấy liên kết mời"));
        }
        self.invites(u, cid).await
    }
    pub async fn join_by_invite(&self, u: &User, token: &str) -> R<Value> {
        let dead = || not_found("Liên kết mời không hợp lệ, đã hết hạn hoặc đã hết lượt");
        let guest = self.val("SELECT COUNT(*) FROM users WHERE id = ? AND account_type = 'guest'", &a![u.id]).await? > 0;
        if guest {
            return Err(forbidden("Tài khoản khách không tự vào nhóm bằng liên kết"));
        }
        let inv = self
            .one(
                "SELECT i.* FROM rs_chat_invites i JOIN chat_conversations c ON c.id = i.conversation_id AND c.deleted_at IS NULL \
                 WHERE i.token_hash = ? AND i.revoked_at IS NULL AND i.expires_at > ?",
                &a![platform_core::auth::hash_token(token), now_str()],
            )
            .await?
            .ok_or_else(dead)?;
        let cid = vi(&inv, "conversation_id");
        if self.membership(cid, u.id).await?.is_some() {
            return Ok(json!({"conversation_id": cid, "joined": false}));
        }
        // Trừ lượt trước, điều kiện trong cùng câu lệnh ⇒ không vượt số lượt khi nhiều người bấm cùng lúc.
        if self.exec("UPDATE rs_chat_invites SET uses = uses + 1 WHERE id = ? AND uses < max_uses", &a![vi(&inv, "id")]).await? == 0 {
            return Err(dead());
        }
        self.add_manual_member(cid, u.id).await?;
        let who = self.user_name(u.id).await;
        self.post_system(cid, &format!("{who} đã vào nhóm bằng liên kết mời")).await?;
        self.audit(u.id, "chat.invite.join", "chat_conversation", Some(cid), "Vào nhóm bằng liên kết mời".to_string()).await;
        Ok(json!({"conversation_id": cid, "joined": true}))
    }
    async fn add_manual_member(&self, cid: i64, uid: i64) -> R<()> {
        let t = now_str();
        let last = self.val("SELECT COALESCE(MAX(id), 0) FROM chat_messages WHERE conversation_id = ?", &a![cid]).await?;
        self.exec(
            "INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, source, last_read_id, last_read_at, joined_at) VALUES (?, ?, 'member', 'manual', ?, ?, ?)",
            &a![cid, uid, last, t.clone(), t],
        )
        .await?;
        Ok(())
    }

    // ── Chủ đề (kênh con) ────────────────────────────────────────────────────────────────
    pub async fn topics(&self, u: &User, parent: i64) -> R<Value> {
        self.load_for_member(u, parent).await?;
        let items = self
            .all(
                "SELECT c.id, c.name, c.last_message_at, \
                   (SELECT COUNT(*) FROM chat_members m WHERE m.conversation_id = c.id) AS member_count, \
                   EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = ?) AS joined \
                 FROM rs_chat_topics t JOIN chat_conversations c ON c.id = t.conversation_id AND c.deleted_at IS NULL \
                 WHERE t.parent_id = ? ORDER BY COALESCE(c.last_message_at, c.created_at) DESC",
                &a![u.id, parent],
            )
            .await?;
        Ok(json!({"items": items}))
    }
    pub async fn create_topic(&self, u: &User, parent: i64, b: &Value) -> R<Value> {
        let (c, mb) = self.load_for_member(u, parent).await?;
        if vs(&c, "kind") != "group" || self.val("SELECT COUNT(*) FROM rs_chat_topics WHERE conversation_id = ?", &a![parent]).await? > 0 {
            return Err(bad("Chỉ tạo chủ đề trong nhóm/kênh (không lồng chủ đề)"));
        }
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được tạo chủ đề trong kênh này"));
        }
        let name = short(b, "name", 80, "Tên chủ đề")?;
        if name.is_empty() {
            return Err(bad("Vui lòng đặt tên chủ đề"));
        }
        let t = now_str();
        let id = self
            .insert_id("INSERT INTO chat_conversations (kind, name, color, created_by, created_at, updated_at) VALUES ('group', ?, ?, ?, ?, ?)", &a![name.clone(), vs(&c, "color").to_string(), u.id, t.clone(), t.clone()])
            .await?;
        self.exec("INSERT INTO rs_chat_topics (conversation_id, parent_id, created_by, created_at) VALUES (?, ?, ?, ?)", &a![id, parent, u.id, t]).await?;
        self.add_manual_member(id, u.id).await?;
        self.exec("UPDATE chat_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?", &a![id, u.id]).await?;
        let who = self.user_name(u.id).await;
        self.post_system(id, &format!("{who} đã tạo chủ đề “{name}”")).await?;
        Ok(json!({"id": id}))
    }
    pub async fn join_topic(&self, u: &User, id: i64) -> R<Value> {
        let t = self
            .one("SELECT t.parent_id FROM rs_chat_topics t JOIN chat_conversations c ON c.id = t.conversation_id AND c.deleted_at IS NULL WHERE t.conversation_id = ?", &a![id])
            .await?
            .ok_or_else(|| not_found("Không tìm thấy chủ đề"))?;
        self.load_for_member(u, vi(&t, "parent_id")).await?;
        if self.membership(id, u.id).await?.is_none() {
            self.add_manual_member(id, u.id).await?;
            let who = self.user_name(u.id).await;
            self.post_system(id, &format!("{who} đã tham gia chủ đề")).await?;
        }
        Ok(json!({"id": id}))
    }

    // ── Nhắc khẩn ────────────────────────────────────────────────────────────────────────
    pub async fn urgent(&self, u: &User, mid: i64) -> R<Value> {
        let (m, c, _) = self.load_member_message(u, mid).await?;
        if vopt(&m, "user_id") != Some(u.id) || !is_null(&m, "recalled_at") {
            return Err(forbidden("Chỉ người gửi được nhắc khẩn tin của mình"));
        }
        if self.val("SELECT COUNT(*) FROM rs_chat_urgent WHERE message_id = ?", &a![mid]).await? > 0 {
            return Err(bad("Tin này đã được nhắc khẩn"));
        }
        let now = now_str();
        let hour_ago = self.shift(&now, "-1 hours").await?;
        if self.val("SELECT COUNT(*) FROM rs_chat_urgent WHERE by_user = ? AND created_at > ?", &a![u.id, hour_ago]).await? >= URGENT_PER_HOUR {
            return Err((axum::http::StatusCode::TOO_MANY_REQUESTS, format!("Mỗi giờ chỉ nhắc khẩn tối đa {URGENT_PER_HOUR} tin")));
        }
        self.exec("INSERT INTO rs_chat_urgent (message_id, by_user, created_at) VALUES (?, ?, ?)", &a![mid, u.id, now]).await?;
        let cid = vi(&c, "id");
        let who = self.user_name(u.id).await;
        let to = self.member_ids(cid).await?;
        let text = snippet(vs(&m, "body"), 200);
        self.notify(&to, "chat.urgent", format!("KHẨN — {who} nhắc bạn đọc tin"), &text, &format!("/chat/{cid}?msg={mid}"), cid, u.id, false).await;
        self.push_message(cid, "message.update", mid).await;
        self.msg_or_404(mid, Some(u.id)).await
    }

    // ── Bản nháp ─────────────────────────────────────────────────────────────────────────
    pub async fn draft(&self, u: &User, cid: i64) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let d = self.one("SELECT body, updated_at FROM rs_chat_drafts WHERE user_id = ? AND conversation_id = ?", &a![u.id, cid]).await?;
        Ok(d.unwrap_or_else(|| json!({"body": "", "updated_at": null})))
    }
    pub async fn save_draft(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let body = b.get("body").and_then(Value::as_str).ok_or_else(|| bad("Thiếu nội dung nháp"))?;
        if body.chars().count() > MAX_BODY {
            return Err(bad("Bản nháp quá dài"));
        }
        if body.trim().is_empty() {
            self.exec("DELETE FROM rs_chat_drafts WHERE user_id = ? AND conversation_id = ?", &a![u.id, cid]).await?;
        } else {
            self.exec(
                "INSERT INTO rs_chat_drafts (user_id, conversation_id, body, updated_at) VALUES (?, ?, ?, ?) \
                 ON CONFLICT(user_id, conversation_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
                &a![u.id, cid, body.to_string(), now_str()],
            )
            .await?;
        }
        self.draft(u, cid).await
    }
}

async fn tabs_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>) -> Out {
    j(s.tabs(&u, cid).await)
}
async fn tabs_post(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.add_tab(&u, cid, &b).await)
}
async fn tabs_delete(Extension(s): Svc, AuthUser(u): AuthUser, Path((cid, id)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.remove_tab(&u, cid, id).await)
}
async fn card_post(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.post_card(&u, cid, &b).await)
}
async fn organize_get(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.organize(&u).await)
}
async fn category_put(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.set_category(&u, cid, &b).await)
}
async fn labels_put(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.set_labels(&u, cid, &b).await)
}
async fn invites_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>) -> Out {
    j(s.invites(&u, cid).await)
}
async fn invites_post(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let made = s.create_invite(&u, cid, &b).await;
    let base = match crate::portal::app_url(&s.db).await {
        Some(x) => x,
        None => crate::portal::origin_of(&h).unwrap_or_default(),
    };
    j(made.map(|(token, mut out)| {
        let url = format!("{base}/ui/chat?invite={token}");
        out["qr_svg"] = json!(crate::assets_http::qr_svg(&url, 2));
        out["url"] = json!(url);
        out
    }))
}
async fn invites_delete(Extension(s): Svc, AuthUser(u): AuthUser, Path((cid, id)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.revoke_invite(&u, cid, id).await)
}
async fn invite_join(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.join_by_invite(&u, b.get("token").and_then(Value::as_str).unwrap_or("")).await)
}
async fn topics_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>) -> Out {
    j(s.topics(&u, cid).await)
}
async fn topics_post(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.create_topic(&u, cid, &b).await)
}
async fn topic_join(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.join_topic(&u, cid).await)
}
async fn urgent_post(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.urgent(&u, mid).await)
}
async fn draft_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>) -> Out {
    j(s.draft(&u, cid).await)
}
async fn draft_put(Extension(s): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.save_draft(&u, cid, &b).await)
}

pub(super) fn routes<S: Clone + Send + Sync + 'static>(r: Router<S>) -> Router<S> {
    r.route("/api/chat/organize", get(organize_get))
        .route("/api/chat/invite/join", post(invite_join))
        .route("/api/chat/conversations/{id}/tabs", get(tabs_get).post(tabs_post))
        .route("/api/chat/conversations/{id}/tabs/{tid}", delete(tabs_delete))
        .route("/api/chat/conversations/{id}/cards", post(card_post))
        .route("/api/chat/conversations/{id}/category", put(category_put))
        .route("/api/chat/conversations/{id}/labels", put(labels_put))
        .route("/api/chat/conversations/{id}/invites", get(invites_get).post(invites_post))
        .route("/api/chat/conversations/{id}/invites/{iid}", delete(invites_delete))
        .route("/api/chat/conversations/{id}/topics", get(topics_get).post(topics_post))
        .route("/api/chat/conversations/{id}/join-topic", post(topic_join))
        .route("/api/chat/conversations/{id}/draft", get(draft_get).put(draft_put))
        .route("/api/chat/messages/{mid}/urgent", post(urgent_post))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn mem() -> ChatService {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for sql in [
            include_str!("../../../platform-core/migrations/0001_node_core.sql"),
            include_str!("../../../platform-core/migrations/0016_chat.sql"),
            include_str!("../../../platform-core/migrations/0103_goi1_chat.sql"),
        ] {
            sqlx::raw_sql(sql).execute(&db).await.unwrap();
        }
        for (id, un) in [(1, "admin"), (2, "an"), (3, "binh"), (4, "chi")] {
            sqlx::query("INSERT INTO users (id, username, full_name, status) VALUES (?, ?, ?, 'active')").bind(id as i64).bind(un).bind(un).execute(&db).await.unwrap();
        }
        ChatService::new(db)
    }
    fn user(id: i64, admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: if admin { vec!["*".to_string()] } else { vec![] }, is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }
    fn code<T: std::fmt::Debug>(r: R<T>) -> u16 {
        r.unwrap_err().0.as_u16()
    }

    #[tokio::test]
    async fn nguoi_ngoai_va_quan_tri_he_thong_khong_dung_duoc_tien_ich_cua_nhom() {
        let s = mem().await;
        let (an, chi, admin) = (user(2, false), user(4, false), user(1, true));
        let g = s.create_group(&an, &json!({"name": "A", "member_ids": [3]})).await.unwrap();
        for u in [&chi, &admin] {
            assert_eq!(code(s.tabs(u, g).await), 403);
            assert_eq!(code(s.add_tab(u, g, &json!({"title": "x", "url": "/tasks"})).await), 403);
            assert_eq!(code(s.topics(u, g).await), 403);
            assert_eq!(code(s.save_draft(u, g, &json!({"body": "x"})).await), 403);
            assert_eq!(code(s.create_invite(u, g, &json!({})).await), 403);
            assert_eq!(code(s.set_labels(u, g, &json!({"labels": ["a"]})).await), 403);
        }
        assert_eq!(code(s.add_tab(&an, g, &json!({"title": "x", "url": "https://ngoai.example"})).await), 400);
        assert_eq!(s.add_tab(&an, g, &json!({"title": "Việc", "url": "/tasks"})).await.unwrap()["items"].as_array().unwrap().len(), 1);
        // thành viên thường không quản được liên kết mời
        assert_eq!(code(s.create_invite(&user(3, false), g, &json!({})).await), 403);
    }

    #[tokio::test]
    async fn lien_ket_moi_het_luot_va_thu_hoi() {
        let s = mem().await;
        let an = user(2, false);
        let g = s.create_group(&an, &json!({"name": "A", "member_ids": []})).await.unwrap();
        let (token, _) = s.create_invite(&an, g, &json!({"max_uses": 1})).await.unwrap();
        assert_eq!(s.join_by_invite(&user(3, false), &token).await.unwrap()["joined"], true);
        assert!(s.is_member(3, g).await);
        assert_eq!(code(s.join_by_invite(&user(4, false), &token).await), 404);
        let (token, info) = s.create_invite(&an, g, &json!({})).await.unwrap();
        s.revoke_invite(&an, g, info["id"].as_i64().unwrap()).await.unwrap();
        assert_eq!(code(s.join_by_invite(&user(4, false), &token).await), 404);
    }

    #[tokio::test]
    async fn chu_de_con_theo_thanh_vien_nhom_cha() {
        let s = mem().await;
        let (an, binh, chi) = (user(2, false), user(3, false), user(4, false));
        let g = s.create_group(&an, &json!({"name": "A", "member_ids": [3]})).await.unwrap();
        let t = s.create_topic(&an, g, &json!({"name": "Việc con"})).await.unwrap()["id"].as_i64().unwrap();
        assert_eq!(code(s.join_topic(&chi, t).await), 403);
        s.join_topic(&binh, t).await.unwrap();
        assert!(s.is_member(3, t).await);
        // không thêm người ngoài nhóm cha vào chủ đề
        assert!(s.add_members(&an, t, &json!([4])).await.is_err());
        s.leave(&binh, g).await.unwrap();
        assert!(!s.is_member(3, t).await);
        s.delete_group(&an, g).await.unwrap();
        assert!(s.get_conv(t).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn nhac_khan_chi_nguoi_gui_va_co_gioi_han() {
        let s = mem().await;
        let (an, binh) = (user(2, false), user(3, false));
        let g = s.create_group(&an, &json!({"name": "A", "member_ids": [3]})).await.unwrap();
        let mut ids = vec![];
        for n in 0..4 {
            ids.push(s.send_message(&an, g, &json!({"body": format!("tin {n} @binh")})).await.unwrap()["id"].as_i64().unwrap());
        }
        assert_eq!(s.organize(&binh).await.unwrap()["mentioned"], json!([g]));
        assert_eq!(code(s.urgent(&binh, ids[0]).await), 403);
        for id in &ids[..3] {
            assert_eq!(s.urgent(&an, *id).await.unwrap()["urgent"], true);
        }
        assert_eq!(code(s.urgent(&an, ids[3]).await), 429);
        // nhãn riêng của từng người
        s.set_labels(&an, g, &json!({"labels": ["Ưu tiên", "Ưu tiên"]})).await.unwrap();
        assert_eq!(s.organize(&an).await.unwrap()["labels"][g.to_string()], json!(["Ưu tiên"]));
        assert_eq!(s.organize(&binh).await.unwrap()["labels"], json!({}));
    }
}
