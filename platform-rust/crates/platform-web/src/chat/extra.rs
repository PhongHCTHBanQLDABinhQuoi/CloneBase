//! Phần mở rộng của Tin nhắn (port `server/modules/chat/extra.js`): tệp đính kèm, chuyển tiếp, bình chọn,
//! liên kết công việc/đề xuất, webhook đầu vào, Trợ lý điều hành, chuông, nhật ký và sự kiện thời gian thực.
//! Mọi thao tác trên hội thoại đều đi qua `load_for_member` / `load_for_manage` (kiểm quyền theo đối tượng).

use super::*;
use axum::body::Bytes;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::delete;
use platform_core::auth::{hash_token, new_session_token};
use std::time::{Duration, Instant};

const POLL_MAX_OPTIONS: usize = 20;
const HOOK_MAX: usize = 4000;
const ASSISTANT_NAME: &str = "Trợ lý điều hành";

/// Lỗi kiểm dữ liệu theo trường (như `validate` Node): thân `{error, details:{field: msg}}`, status 400.
fn field_err(field: &str, msg: impl Into<String>) -> CErr {
    CErr::Field(field.to_string(), msg.into())
}
/// Dựng Response từ `CErr`.
pub(super) fn cerr_resp(e: CErr) -> Response {
    match e {
        CErr::Plain(s, m) => into_resp((s, m)),
        CErr::Field(f, m) => (StatusCode::BAD_REQUEST, Json(json!({ "error": m.clone(), "details": { f: m } }))).into_response(),
    }
}
fn jc(r: Result<Value, CErr>) -> Out {
    r.map(|v| Json(v).into_response()).map_err(cerr_resp)
}
/// Kiểm chuỗi giờ dạng HH:MM (00:00–23:59), khớp regex `^([01]\d|2[0-3]):[0-5]\d$` của Node.
fn hhmm_ok(v: &str) -> bool {
    let b = v.as_bytes();
    v.len() == 5
        && b[2] == b':'
        && b[..2].iter().chain(&b[3..]).all(u8::is_ascii_digit)
        && {
            let h = (b[0] - b'0') * 10 + (b[1] - b'0');
            let m = (b[3] - b'0') * 10 + (b[4] - b'0');
            h <= 23 && m <= 59
        }
}

// ── Tiện ích thuần ───────────────────────────────────────────────────────────────────────────
/// Giới hạn tần suất trong bộ nhớ: tối đa `max` lần trong mỗi cửa sổ `window`.
pub(super) fn hit(key: String, max: usize, window: Duration) -> bool {
    use std::sync::{Mutex, OnceLock};
    static M: OnceLock<Mutex<HashMap<String, Vec<Instant>>>> = OnceLock::new();
    let mut m = M.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    if m.len() > 5000 {
        m.clear();
    }
    let v = m.entry(key).or_default();
    let now = Instant::now();
    v.retain(|t| now.duration_since(*t) < window);
    if v.len() >= max {
        return false;
    }
    v.push(now);
    true
}

/// "YYYY-MM-DD HH:MM[:SS]" (chấp nhận chữ T) → "YYYY-MM-DD HH:MM:SS"; sai dạng → None.
pub(super) fn norm_datetime(v: &str) -> Option<String> {
    let s = v.trim().replace('T', " ");
    let s = match s.len() {
        16 => format!("{s}:00"),
        19 => s,
        _ => return None,
    };
    let ok = s.bytes().enumerate().all(|(i, c)| match i {
        4 | 7 => c == b'-',
        10 => c == b' ',
        13 | 16 => c == b':',
        _ => c.is_ascii_digit(),
    });
    ok.then_some(s)
}

/// Làm sạch văn bản webhook: bỏ khối script/style, chú thích, thẻ HTML, ký tự điều khiển/đảo hướng.
pub(super) fn clean_hook_text(input: &str) -> String {
    fn cut(t: &mut String, open: &str, close: &str, to_gt: bool) {
        loop {
            let low = t.to_ascii_lowercase();
            let Some(a) = low.find(open) else { break };
            let Some(b) = low[a..].find(close) else { break };
            let mut end = a + b + close.len();
            if to_gt {
                let Some(e) = low[a + b..].find('>') else { break };
                end = a + b + e + 1;
            }
            t.replace_range(a..end, "");
        }
    }
    let mut t = input.replace("\r\n", "\n").replace('\r', "\n");
    for tag in ["script", "style", "iframe", "object", "embed", "svg", "template"] {
        cut(&mut t, &format!("<{tag}"), &format!("</{tag}"), true);
    }
    cut(&mut t, "<!--", "-->", false);
    let mut out = String::new();
    let mut rest = t.as_str();
    while let Some(c) = rest.chars().next() {
        if c == '<' && rest[1..].starts_with(|n: char| n.is_ascii_alphabetic() || n == '/') {
            if let Some(e) = rest.find('>') {
                rest = &rest[e + 1..];
                continue;
            }
        }
        let banned = (c.is_control() && c != '\n' && c != '\t')
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}');
        if !banned {
            out.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    let mut out = out.split('\n').map(|l| l.trim_end_matches([' ', '\t'])).collect::<Vec<_>>().join("\n");
    while out.contains("\n\n\n\n") {
        out = out.replace("\n\n\n\n", "\n\n\n");
    }
    out.trim().to_string()
}

fn dmy(s: &str) -> String {
    match (s.get(8..10), s.get(5..7), s.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => s.to_string(),
    }
}
fn hhmm(s: &str) -> &str {
    s.get(11..16).unwrap_or("")
}
fn int_list(b: &Value, k: &str) -> Vec<i64> {
    let mut v: Vec<i64> = b.get(k).and_then(|v| v.as_array()).into_iter().flatten().filter_map(|x| x.as_i64()).filter(|n| *n > 0).collect();
    v.sort_unstable();
    v.dedup();
    v
}
fn too_many(msg: &str) -> (StatusCode, String) {
    (StatusCode::TOO_MANY_REQUESTS, msg.into())
}

// ── Chuông, nhật ký, thời gian thực ──────────────────────────────────────────────────────────
impl ChatService {
    /// Đẩy sự kiện cho giao diện qua Node (Node giữ kết nối SSE). Cầu nối tắt → bỏ qua.
    pub(super) fn push(&self, users: &[i64], kind: &str, data: Value) {
        if !users.is_empty() {
            self.bridge.emit("chat.bridge", json!({"op": "emit", "users": users, "type": kind, "data": data}));
        }
    }
    pub(super) async fn push_message(&self, cid: i64, kind: &str, mid: i64) {
        let users = self.member_ids(cid).await.unwrap_or_default();
        let (Ok(Some(msg)), Ok(Some(c))) = (self.get_message(mid, None).await, self.get_conv(cid).await) else {
            return;
        };
        let name = if vs(&c, "kind") == "group" { c["name"].clone() } else { Value::Null };
        self.push(&users, kind, json!({"conversation_id": cid, "kind": c["kind"], "name": name, "message": msg}));
    }
    /// Thông báo chuông. Cầu nối bật: Node ghi và đẩy (đủ SSE); tắt: Rust ghi thẳng vào bảng.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn notify(&self, ids: &[i64], kind: &str, title: String, body: &str, link: &str, cid: i64, actor: i64, skip_online: bool) {
        let ids: Vec<i64> = ids.iter().copied().filter(|i| *i != actor).collect();
        if ids.is_empty() {
            return;
        }
        if self.bridge.is_enabled() {
            self.bridge.emit("chat.bridge", json!({"op": "send", "users": ids, "skip_online": skip_online,
                "data": {"type": kind, "title": title, "body": body, "link": link, "entity": "chat_conversation", "entityId": cid, "actorId": actor}}));
            return;
        }
        let title: String = title.chars().take(300).collect();
        for uid in ids {
            let r = self
                .exec(
                    "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
                     VALUES (?, ?, ?, ?, ?, 'chat_conversation', ?, ?, 0, ?, 0)",
                    &a![uid, kind, title.clone(), body, link, cid, actor, now_str()],
                )
                .await;
            if let Err(e) = r {
                tracing::warn!("chat: ghi thông báo lỗi: {}", e.1);
            }
        }
    }
    /// Nhật ký thao tác — KHÔNG ghi nội dung tin nhắn. Lỗi ghi không làm hỏng yêu cầu.
    pub(super) async fn audit(&self, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: impl Into<String>) {
        let s: String = summary.into().chars().take(500).collect();
        let r = self
            .exec(
                "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                &a![uid, action, entity, id, s, now_str()],
            )
            .await;
        if let Err(e) = r {
            tracing::warn!("chat: ghi nhật ký lỗi: {}", e.1);
        }
    }
    /// Chuông sau khi gửi: người được @nhắc, người trong luồng, hoặc người nhận 1-1 đang không trực tuyến.
    pub(super) async fn after_send(&self, u: &User, cid: i64, mid: i64, mentions: &[i64], root: Option<i64>) {
        if let Err(e) = self.after_send_inner(u, cid, mid, mentions, root).await {
            tracing::warn!("chat: thông báo sau khi gửi lỗi: {}", e.1);
        }
    }
    async fn after_send_inner(&self, u: &User, cid: i64, mid: i64, mentions: &[i64], root: Option<i64>) -> R<()> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        let body = self.one("SELECT body FROM chat_messages WHERE id = ?", &a![mid]).await?.map(|r| snippet(vs(&r, "body"), 200)).unwrap_or_default();
        let text = if body.is_empty() { "[Tệp đính kèm]".to_string() } else { body };
        let who = self.user_name(u.id).await;
        let group = vs(&c, "kind") == "group";
        let at = |prep: &str| if group { format!(" {prep} {}", vs(&c, "name")) } else { String::new() };
        let thread_link = root.map(|r| format!("/chat/{cid}?msg={r}&thread=1"));
        if !mentions.is_empty() {
            let link = thread_link.clone().unwrap_or_else(|| format!("/chat/{cid}?msg={mid}"));
            self.notify(mentions, "chat.mention", format!("{who} nhắc đến bạn{}", at("trong")), &text, &link, cid, u.id, false).await;
        }
        if let (Some(rid), Some(link)) = (root, thread_link) {
            let part = self
                .all(
                    "SELECT DISTINCT m.user_id FROM chat_messages m JOIN chat_members mb ON mb.user_id = m.user_id AND mb.conversation_id = ? AND mb.muted = 0 \
                     WHERE (m.id = ? OR m.thread_root_id = ?) \
                     AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = m.user_id AND n.type = 'chat.thread' AND n.link = ? AND n.is_read = 0)",
                    &a![cid, rid, rid, link.clone()],
                )
                .await?;
            let to: Vec<i64> = part.iter().map(|r| vi(r, "user_id")).filter(|i| !mentions.contains(i)).collect();
            self.notify(&to, "chat.thread", format!("{who} trả lời trong luồng{}", at("tại")), &text, &link, cid, u.id, false).await;
        } else if vs(&c, "kind") == "direct" {
            let Some(other) = self.member_ids(cid).await?.into_iter().find(|i| *i != u.id) else { return Ok(()) };
            if mentions.contains(&other) || self.membership(cid, other).await?.map(|m| vi(&m, "muted") != 0).unwrap_or(true) {
                return Ok(());
            }
            let pending = self
                .val("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND type = 'chat.direct' AND entity = 'chat_conversation' AND entity_id = ? AND is_read = 0", &a![other, cid])
                .await?;
            if pending == 0 {
                self.notify(&[other], "chat.direct", format!("Tin nhắn mới từ {who}"), &text, &format!("/chat/{cid}"), cid, u.id, true).await;
            }
        }
        Ok(())
    }
}

// ── Tệp đính kèm, chuyển tiếp ────────────────────────────────────────────────────────────────
impl ChatService {
    pub(super) async fn files_of(&self, rows: &[Value]) -> R<Vec<Value>> {
        let ids: Vec<i64> = rows.iter().filter(|r| vi(r, "has_files") != 0).map(|r| vi(r, "id")).collect();
        if ids.is_empty() {
            return Ok(vec![]);
        }
        self.all(
            "SELECT id, entity_id, original_name, mime, size FROM files WHERE entity = 'chat_message' AND deleted_at IS NULL \
             AND entity_id IN (SELECT value FROM json_each(?)) ORDER BY id",
            &a![ids_json(&ids)],
        )
        .await
    }
    /// Số tệp gắn được: do chính người gửi tải lên, chưa gắn vào đâu.
    pub(super) async fn attachable(&self, u: &User, ids: &[i64]) -> R<i64> {
        if ids.is_empty() {
            return Ok(0);
        }
        self.val(
            "SELECT COUNT(*) FROM files WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))",
            &a![u.id, ids_json(ids)],
        )
        .await
    }
    pub(super) async fn attach(&self, u: &User, ids: &[i64], mid: i64) -> R<()> {
        let n = self
            .exec(
                "UPDATE files SET entity = 'chat_message', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL \
                 AND id IN (SELECT value FROM json_each(?))",
                &a![mid, u.id, ids_json(ids)],
            )
            .await?;
        if n > 0 {
            self.exec("UPDATE chat_messages SET has_files = 1 WHERE id = ?", &a![mid]).await?;
        }
        Ok(())
    }
    pub async fn conversation_files(&self, u: &User, cid: i64) -> R<Value> {
        self.load_for_member(u, cid).await?;
        Ok(json!(
            self.all(
                "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name, m.id AS message_id \
                 FROM chat_messages m JOIN files f ON f.entity = 'chat_message' AND f.entity_id = m.id AND f.deleted_at IS NULL \
                 LEFT JOIN users u ON u.id = f.uploaded_by \
                 WHERE m.conversation_id = ? AND m.recalled_at IS NULL AND m.deleted_at IS NULL ORDER BY f.id DESC LIMIT 300",
                &a![cid],
            )
            .await?
        ))
    }
    /// Chuyển tiếp: phải là thành viên nguồn VÀ được gửi ở mọi đích; kiểm đủ rồi mới ghi. Trả (hội thoại, tin).
    pub async fn forward(&self, u: &User, mid: i64, b: &Value) -> R<Vec<(i64, i64)>> {
        let (m, src, _) = self.load_member_message(u, mid).await?;
        if !["text", "bot", "poll"].contains(&vs(&m, "kind")) || !is_null(&m, "recalled_at") {
            return Err(bad("Không chuyển tiếp được tin nhắn này"));
        }
        let note = vs(b, "note").trim().to_string();
        if note.chars().count() > 1000 {
            return Err(bad("Lời nhắn kèm tối đa 1000 ký tự"));
        }
        let convs = int_list(b, "conversation_ids");
        let people: Vec<i64> = int_list(b, "user_ids").into_iter().filter(|i| *i != u.id).collect();
        if convs.is_empty() && people.is_empty() {
            return Err(bad("Chọn hội thoại hoặc người nhận"));
        }
        if convs.len() + people.len() > 20 {
            return Err(bad("Chuyển tiếp tối đa 20 hội thoại mỗi lần"));
        }
        let base = if vs(&m, "kind") == "poll" { format!("[Bình chọn] {}", vs(&m, "body")) } else { vs(&m, "body").to_string() };
        let body = clean_body(&if note.is_empty() { base } else { format!("{note}\n\n{base}") }).map_err(bad)?;
        for cid in &convs {
            let (c, mb) = self.load_for_member(u, *cid).await?;
            if !Self::can_post(&c, Some(&mb)) {
                return Err(forbidden(&format!("Bạn không được gửi tin trong “{}”", vs(&c, "name"))));
            }
        }
        let mut targets = convs;
        for uid in people {
            let cid = vi(&self.get_or_create_direct(u, uid).await?, "id");
            if !targets.contains(&cid) {
                targets.push(cid);
            }
        }
        let src_name = match vopt(&m, "user_id") {
            Some(i) => self.user_name(i).await,
            None => Some(vs(&m, "bot_name")).filter(|s| !s.is_empty()).unwrap_or("Ứng dụng").to_string(),
        };
        let has_files = (vi(&m, "has_files") != 0) as i64;
        let mut out = vec![];
        for cid in targets {
            let t = now_str();
            let id = self
                .insert_id(
                    "INSERT INTO chat_messages (conversation_id, user_id, kind, body, search_text, has_files, forwarded_from_id, forwarded_from_name, created_at) \
                     VALUES (?, ?, 'text', ?, ?, ?, ?, ?, ?)",
                    &a![cid, u.id, body.clone(), unaccent(&body), has_files, mid, src_name.clone(), t.clone()],
                )
                .await?;
            if has_files != 0 {
                // Bản ghi tệp mới trỏ cùng nội dung (chat không xóa vật lý tệp khi thu hồi).
                self.exec(
                    "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) \
                     SELECT original_name, stored_path, mime, size, sha256, ?, 'chat_message', ?, ? FROM files \
                     WHERE entity = 'chat_message' AND entity_id = ? AND deleted_at IS NULL",
                    &a![u.id, id, t.clone(), mid],
                )
                .await?;
            }
            self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![id, t.clone(), t.clone(), cid]).await?;
            self.exec("UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?", &a![id, t, cid, u.id]).await?;
            out.push((cid, id));
        }
        self.audit(u.id, "chat.forward", "chat_conversation", Some(vi(&src, "id")), format!("Chuyển tiếp một tin nhắn tới {} hội thoại", out.len())).await;
        Ok(out)
    }
}

// ── Bình chọn · liên kết · công việc ─────────────────────────────────────────────────────────
impl ChatService {
    pub(super) async fn poll_data(&self, rows: &[Value], viewer: Option<i64>) -> R<HashMap<i64, Value>> {
        let mut out = HashMap::new();
        let ids: Vec<i64> = rows.iter().filter(|r| vs(r, "kind") == "poll").map(|r| vi(r, "id")).collect();
        if ids.is_empty() {
            return Ok(out);
        }
        let pj = ids_json(&ids);
        let polls = self.all("SELECT * FROM chat_polls WHERE message_id IN (SELECT value FROM json_each(?))", &a![pj.clone()]).await?;
        let opts = self.all("SELECT * FROM chat_poll_options WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY sort_order, id", &a![pj.clone()]).await?;
        let votes = self.all("SELECT message_id, option_id, user_id FROM chat_poll_votes WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id", &a![pj]).await?;
        let t = now_str();
        for p in polls {
            let mid = vi(&p, "message_id");
            let mine: Vec<&Value> = votes.iter().filter(|v| vi(v, "message_id") == mid).collect();
            let anon = vi(&p, "anonymous") != 0;
            let options: Vec<Value> = opts
                .iter()
                .filter(|o| vi(o, "message_id") == mid)
                .map(|o| {
                    let who: Vec<i64> = mine.iter().filter(|v| vi(v, "option_id") == vi(o, "id")).map(|v| vi(v, "user_id")).collect();
                    let mut x = json!({"id": vi(o, "id"), "label": vs(o, "label"), "count": who.len()});
                    if !anon {
                        x["voter_ids"] = json!(who);
                    }
                    x
                })
                .collect();
            let closed = !is_null(&p, "closed_at") || (!is_null(&p, "deadline") && vs(&p, "deadline") <= t.as_str());
            let voters: HashSet<i64> = mine.iter().map(|v| vi(v, "user_id")).collect();
            let mut x = json!({"multi": vi(&p, "multi") != 0, "anonymous": anon, "deadline": p.get("deadline"), "closed_at": p.get("closed_at"),
                "created_by": p.get("created_by"), "closed": closed, "voter_count": voters.len(), "options": options});
            if let Some(v) = viewer {
                x["my_votes"] = json!(mine.iter().filter(|r| vi(r, "user_id") == v).map(|r| vi(r, "option_id")).collect::<Vec<_>>());
            }
            out.insert(mid, x);
        }
        Ok(out)
    }
    /// Trả id tin bình chọn.
    pub async fn create_poll(&self, u: &User, cid: i64, b: &Value) -> R<i64> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Bình chọn chỉ dùng trong nhóm, kênh"));
        }
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được tạo bình chọn trong kênh này"));
        }
        let q = vs(b, "question").trim().to_string();
        if q.is_empty() || q.chars().count() > 500 {
            return Err(bad("Câu hỏi bình chọn là bắt buộc (tối đa 500 ký tự)"));
        }
        let (mut seen, mut opts) = (HashSet::new(), Vec::<String>::new());
        for o in b.get("options").and_then(|v| v.as_array()).into_iter().flatten() {
            let label = o.as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
            if label.is_empty() {
                continue;
            }
            if label.chars().count() > 200 {
                return Err(bad("Mỗi lựa chọn tối đa 200 ký tự"));
            }
            if !seen.insert(label.to_lowercase()) {
                return Err(bad(format!("Lựa chọn bị trùng: {label}")));
            }
            opts.push(label);
        }
        if opts.len() < 2 {
            return Err(bad("Bình chọn cần ít nhất 2 lựa chọn"));
        }
        if opts.len() > POLL_MAX_OPTIONS {
            return Err(bad(format!("Tối đa {POLL_MAX_OPTIONS} lựa chọn")));
        }
        let t = now_str();
        let deadline = match vs(b, "deadline") {
            "" => None,
            d => Some(norm_datetime(d).ok_or_else(|| bad("Hạn bình chọn không hợp lệ"))?),
        };
        if deadline.as_deref().map(|d| d <= t.as_str()).unwrap_or(false) {
            return Err(bad("Hạn bình chọn phải sau thời điểm hiện tại"));
        }
        let mid = self
            .insert_id(
                "INSERT INTO chat_messages (conversation_id, user_id, kind, body, search_text, has_files, created_at) VALUES (?, ?, 'poll', ?, ?, 0, ?)",
                &a![cid, u.id, q.clone(), unaccent(&q), t.clone()],
            )
            .await?;
        self.exec(
            "INSERT INTO chat_polls (message_id, multi, anonymous, deadline, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &a![mid, jbool(b, "multi").unwrap_or(false) as i64, jbool(b, "anonymous").unwrap_or(false) as i64, deadline, u.id, t.clone()],
        )
        .await?;
        for (i, label) in opts.iter().enumerate() {
            self.exec("INSERT INTO chat_poll_options (message_id, label, sort_order) VALUES (?, ?, ?)", &a![mid, label.clone(), i as i64]).await?;
        }
        self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![mid, t.clone(), t.clone(), cid]).await?;
        self.exec("UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?", &a![mid, t, cid, u.id]).await?;
        self.push_message(cid, "message.new", mid).await;
        self.audit(u.id, "chat.poll.create", "chat_conversation", Some(cid), format!("Tạo bình chọn ({} lựa chọn)", opts.len())).await;
        Ok(mid)
    }
    async fn load_poll(&self, u: &User, mid: i64) -> R<(Value, Value, Value)> {
        let (m, _, mb) = self.load_member_message(u, mid).await?;
        if vs(&m, "kind") != "poll" {
            return Err(bad("Tin nhắn không phải bình chọn"));
        }
        let p = self.one("SELECT * FROM chat_polls WHERE message_id = ?", &a![mid]).await?.ok_or_else(|| not_found("Không tìm thấy bình chọn"))?;
        Ok((m, mb, p))
    }
    pub async fn vote(&self, u: &User, mid: i64, b: &Value) -> R<Value> {
        let (m, _, p) = self.load_poll(u, mid).await?;
        let t = now_str();
        if !is_null(&p, "closed_at") || (!is_null(&p, "deadline") && vs(&p, "deadline") <= t.as_str()) {
            return Err(bad("Bình chọn đã kết thúc"));
        }
        let ids = int_list(b, "option_ids");
        let valid: HashSet<i64> = self.all("SELECT id FROM chat_poll_options WHERE message_id = ?", &a![mid]).await?.iter().map(|o| vi(o, "id")).collect();
        if ids.iter().any(|x| !valid.contains(x)) {
            return Err(bad("Lựa chọn không thuộc bình chọn này"));
        }
        if vi(&p, "multi") == 0 && ids.len() > 1 {
            return Err(bad("Bình chọn này chỉ được chọn một lựa chọn"));
        }
        self.exec("DELETE FROM chat_poll_votes WHERE message_id = ? AND user_id = ?", &a![mid, u.id]).await?;
        for oid in ids {
            self.exec("INSERT INTO chat_poll_votes (message_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)", &a![mid, oid, u.id, t.clone()]).await?;
        }
        self.push_message(vi(&m, "conversation_id"), "message.update", mid).await;
        self.msg_or_404(mid, Some(u.id)).await
    }
    pub async fn close_poll(&self, u: &User, mid: i64) -> R<Value> {
        let (m, mb, p) = self.load_poll(u, mid).await?;
        if vi(&p, "created_by") != u.id && vs(&mb, "role") != "admin" {
            return Err(forbidden("Chỉ người tạo bình chọn hoặc quản trị kênh được đóng bình chọn"));
        }
        if !is_null(&p, "closed_at") {
            return Err(bad("Bình chọn đã đóng"));
        }
        self.exec("UPDATE chat_polls SET closed_at = ?, closed_by = ? WHERE message_id = ?", &a![now_str(), u.id, mid]).await?;
        let cid = vi(&m, "conversation_id");
        self.push_message(cid, "message.update", mid).await;
        self.audit(u.id, "chat.poll.close", "chat_conversation", Some(cid), "Đóng bình chọn").await;
        self.msg_or_404(mid, Some(u.id)).await
    }
    pub async fn link_request(&self, u: &User, mid: i64, b: &Value) -> Result<Value, CErr> {
        let (m, _, _) = self.load_member_message(u, mid).await?;
        if vs(b, "kind") != "request" {
            return Err(field_err("kind", "Loại liên kết không hợp lệ"));
        }
        let target = match b.get("target_id") {
            None | Some(Value::Null) => return Err(field_err("target_id", "Mã đề xuất là bắt buộc")),
            Some(v) => match v.as_i64() {
                Some(n) => n,
                None => return Err(field_err("target_id", "Mã đề xuất phải là số nguyên")),
            },
        };
        if self.val("SELECT COUNT(*) FROM req_requests WHERE id = ? AND requester_id = ? AND deleted_at IS NULL", &a![target, u.id]).await? == 0 {
            return Err(forbidden("Chỉ ghi liên kết với đề xuất do chính bạn lập").into());
        }
        if self.val("SELECT COUNT(*) FROM chat_msg_links WHERE message_id = ? AND kind = 'request' AND target_id = ?", &a![mid, target]).await? == 0 {
            self.exec("INSERT INTO chat_msg_links (message_id, kind, target_id, created_by, created_at) VALUES (?, 'request', ?, ?, ?)", &a![mid, target, u.id, now_str()]).await?;
        }
        self.audit(u.id, "chat.link.request", "request", Some(target), "Lập đề xuất từ tin nhắn").await;
        self.push_message(vi(&m, "conversation_id"), "message.update", mid).await;
        Ok(json!({"ok": true}))
    }
    /// Giao việc từ tin nhắn (quyền `tasks.create` do TaskService kiểm).
    pub async fn create_task(&self, u: &User, mid: i64, b: &Value) -> Result<Value, CErr> {
        let (m, _, _) = self.load_member_message(u, mid).await?;
        if vs(&m, "kind") == "system" || !is_null(&m, "recalled_at") {
            return Err(bad("Không tạo công việc từ tin nhắn này").into());
        }
        let title = vs(b, "title").trim().to_string();
        if title.is_empty() {
            return Err(field_err("title", "Tên công việc là bắt buộc"));
        }
        if title.chars().count() > 500 {
            return Err(field_err("title", "Tên công việc tối đa 500 ký tự"));
        }
        let assignee = b.get("assignee_id").and_then(|v| v.as_i64()).unwrap_or(0);
        if self.val("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &a![assignee]).await? == 0 {
            return Err(bad("Người chủ trì không hợp lệ").into());
        }
        let text = |k: &str| Some(vs(b, k).trim().to_string()).filter(|s| !s.is_empty());
        let priority = text("priority");
        if priority.as_deref().map(|p| !["low", "normal", "high", "urgent"].contains(&p)).unwrap_or(false) {
            return Err(bad("Mức ưu tiên không hợp lệ").into());
        }
        let task = crate::tasks::NewTask {
            title: title.clone(),
            assignee_id: assignee,
            description: text("description"),
            expected_output: text("expected_output"),
            priority,
            due_date: text("due_date"),
            source_type: Some("chat_message".into()),
            source_id: Some(mid),
            collaborators: int_list(b, "collaborators"),
            followers: int_list(b, "followers"),
            ..Default::default()
        };
        let id = crate::tasks::TaskService::new(self.db.clone())
            .create(u, task)
            .await
            .map_err(|(c, msg)| (StatusCode::from_u16(c).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), msg))?;
        self.exec("INSERT INTO chat_msg_links (message_id, kind, target_id, created_by, created_at) VALUES (?, 'task', ?, ?, ?)", &a![mid, id, u.id, now_str()]).await?;
        self.audit(u.id, "task.create", "task", Some(id), format!("Giao việc từ tin nhắn: {title}")).await;
        self.bridge.emit("task.created", json!({"id": id, "assignee_id": assignee, "actor_id": u.id}));
        self.push_message(vi(&m, "conversation_id"), "message.update", mid).await;
        Ok(json!({"id": id}))
    }
}

// ── Webhook đầu vào của kênh ─────────────────────────────────────────────────────────────────
impl ChatService {
    // Kênh riêng tư: chỉ quản trị kênh đang là thành viên (chat.manage_all không đủ) — tránh người ngoài kênh bơm tin qua webhook.
    pub async fn list_webhooks(&self, u: &User, cid: i64) -> R<Value> {
        self.load_for_channel_admin(u, cid).await?;
        Ok(json!(
            self.all(
                "SELECT w.id, w.name, w.token_hint, w.created_at, w.revoked_at, w.last_used_at, w.use_count, u.full_name AS created_by_name \
                 FROM chat_webhooks w LEFT JOIN users u ON u.id = w.created_by WHERE w.conversation_id = ? ORDER BY w.revoked_at IS NOT NULL, w.id DESC",
                &a![cid],
            )
            .await?
        ))
    }
    pub async fn create_webhook(&self, u: &User, cid: i64, b: &Value) -> Result<Value, CErr> {
        self.load_for_channel_admin(u, cid).await?;
        let name = vs(b, "name").trim().to_string();
        if name.is_empty() {
            return Err(field_err("name", "Tên hiển thị của bot là bắt buộc"));
        }
        if name.chars().count() > 60 {
            return Err(field_err("name", "Tên hiển thị của bot tối đa 60 ký tự"));
        }
        if self.val("SELECT COUNT(*) FROM chat_webhooks WHERE conversation_id = ? AND revoked_at IS NULL", &a![cid]).await? >= 10 {
            return Err(bad("Mỗi kênh tối đa 10 webhook đang hoạt động").into());
        }
        // Token ngẫu nhiên mật mã; CSDL chỉ giữ băm SHA-256 (cùng cách Node, token cũ vẫn dùng được).
        let token = new_session_token().map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Không sinh được mã".to_string()))?;
        let hint = token[token.len() - 4..].to_string();
        let id = self
            .insert_id(
                "INSERT INTO chat_webhooks (conversation_id, name, token_hash, token_hint, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                &a![cid, name.clone(), hash_token(&token), hint, u.id, now_str()],
            )
            .await?;
        self.audit(u.id, "chat.webhook.create", "chat_conversation", Some(cid), format!("Tạo webhook \"{name}\"")).await;
        let path = format!("/api/public/chat/hook/{id}/{token}");
        Ok(json!({"id": id, "name": name, "path": path, "url": path, "token": token}))
    }
    pub async fn revoke_webhook(&self, u: &User, cid: i64, wid: i64) -> R<Value> {
        self.load_for_channel_admin(u, cid).await?;
        self.one("SELECT id FROM chat_webhooks WHERE id = ? AND conversation_id = ?", &a![wid, cid]).await?.ok_or_else(|| not_found("Không tìm thấy webhook"))?;
        self.exec("UPDATE chat_webhooks SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL", &a![now_str(), u.id, wid]).await?;
        self.audit(u.id, "chat.webhook.revoke", "chat_conversation", Some(cid), "Thu hồi webhook").await;
        Ok(json!({"ok": true}))
    }
    async fn post_bot(&self, cid: i64, name: &str, body: &str, meta: Option<String>) -> R<i64> {
        let t = now_str();
        let name: String = name.chars().take(80).collect();
        let mid = self
            .insert_id(
                "INSERT INTO chat_messages (conversation_id, user_id, kind, bot_name, body, search_text, meta, has_files, created_at) \
                 VALUES (?, NULL, 'bot', ?, ?, ?, ?, 0, ?)",
                &a![cid, name, body, unaccent(body), meta, t.clone()],
            )
            .await?;
        self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![mid, t.clone(), t, cid]).await?;
        self.push_message(cid, "message.new", mid).await;
        Ok(mid)
    }
    /// Webhook công khai: xác thực bằng token trong đường dẫn, chỉ nhận chữ thuần, có giới hạn tần suất.
    pub async fn hook_receive(&self, hid: i64, token: &str, body: &[u8]) -> R<i64> {
        let minute = Duration::from_secs(60);
        let invalid = || not_found("Đường dẫn webhook không hợp lệ hoặc đã bị thu hồi");
        if !hit("chathook:all".into(), 600, minute) {
            return Err(too_many("Gửi quá nhiều yêu cầu, vui lòng thử lại sau"));
        }
        let w = self.one("SELECT * FROM chat_webhooks WHERE id = ? AND revoked_at IS NULL", &a![hid]).await?.ok_or_else(invalid)?;
        // So khớp băm của token (không so token thô).
        if vs(&w, "token_hash") != hash_token(token) {
            return Err(invalid());
        }
        let per_minute = self
            .one("SELECT value FROM settings WHERE key = 'chat.webhook.per_minute'", &[])
            .await
            .ok()
            .flatten()
            .and_then(|r| vs(&r, "value").trim_matches('"').parse::<usize>().ok())
            .filter(|n| *n > 0)
            .unwrap_or(30);
        if !hit(format!("chathook:{hid}"), per_minute, minute) {
            return Err(too_many("Webhook gửi quá nhiều tin trong một phút"));
        }
        let cid = vi(&w, "conversation_id");
        self.get_conv(cid).await?.filter(|c| vs(c, "kind") == "group").ok_or_else(invalid)?;
        let b: Value = serde_json::from_slice(body).ok().filter(Value::is_object).ok_or_else(|| bad("Nội dung gửi lên phải là JSON dạng {\"text\": \"...\"}"))?;
        if ["files", "attachments", "file_ids"].iter().any(|k| b.get(*k).is_some()) {
            return Err(bad("Webhook chỉ nhận văn bản, không nhận tệp đính kèm"));
        }
        let raw = ["text", "content", "message"].iter().find_map(|k| b.get(*k)).and_then(|v| v.as_str()).ok_or_else(|| bad("Thiếu trường \"text\" dạng chuỗi"))?;
        let too_long = || (StatusCode::PAYLOAD_TOO_LARGE, format!("Nội dung tối đa {HOOK_MAX} ký tự"));
        if raw.chars().count() > HOOK_MAX * 2 {
            return Err(too_long());
        }
        let text = clean_hook_text(raw);
        if text.is_empty() {
            return Err(bad("Nội dung trống sau khi làm sạch"));
        }
        if text.chars().count() > HOOK_MAX {
            return Err(too_long());
        }
        let mid = self.post_bot(cid, vs(&w, "name"), &text, None).await?;
        self.exec("UPDATE chat_webhooks SET last_used_at = ?, use_count = COALESCE(use_count, 0) + 1 WHERE id = ?", &a![now_str(), hid]).await?;
        Ok(mid)
    }
}

// ── Trợ lý điều hành (lịch gửi buổi sáng vẫn do Node chạy) ───────────────────────────────────
impl ChatService {
    async fn assist_cfg(&self) -> Value {
        let mut cfg = json!({"enabled": true, "time": "07:30", "until": "11:30", "skip_empty": true, "roles": ["director", "manager"]});
        let saved = self
            .one("SELECT value FROM settings WHERE key = 'chat.assistant'", &[])
            .await
            .ok()
            .flatten()
            .and_then(|r| serde_json::from_str::<Value>(vs(&r, "value")).ok());
        if let (Some(Value::Object(s)), Some(c)) = (saved, cfg.as_object_mut()) {
            c.extend(s);
        }
        cfg
    }
    async fn assistant_default(&self, uid: i64) -> R<bool> {
        let Some(u) = self.one("SELECT is_manager, username FROM users WHERE id = ?", &a![uid]).await? else { return Ok(false) };
        if vs(&u, "username").eq_ignore_ascii_case("admin") {
            return Ok(false);
        }
        if vi(&u, "is_manager") != 0 {
            return Ok(true);
        }
        let cfg = self.assist_cfg().await;
        let roles = self.all("SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?", &a![uid]).await?;
        Ok(cfg["roles"].as_array().into_iter().flatten().any(|c| roles.iter().any(|r| Some(vs(r, "code")) == c.as_str())))
    }
    async fn assistant_enabled(&self, uid: i64) -> R<bool> {
        match self.one("SELECT enabled FROM chat_assistant_prefs WHERE user_id = ?", &a![uid]).await? {
            Some(p) => Ok(vi(&p, "enabled") != 0),
            None => self.assistant_default(uid).await,
        }
    }
    async fn bot_conversation(&self, uid: i64) -> R<i64> {
        let key = format!("assistant:{uid}");
        if let Some(c) = self.one("SELECT id FROM chat_conversations WHERE direct_key = ? AND deleted_at IS NULL", &a![key.clone()]).await? {
            return Ok(vi(&c, "id"));
        }
        let t = now_str();
        let cid = self
            .insert_id(
                "INSERT INTO chat_conversations (kind, name, description, color, direct_key, created_by, created_at, updated_at) \
                 VALUES ('bot', ?, 'Bản tin điều hành mỗi sáng ngày làm việc: việc đến hạn, quá hạn, đề xuất chờ duyệt, lịch họp hôm nay', '#0E7490', ?, NULL, ?, ?)",
                &a![ASSISTANT_NAME, key, t.clone(), t.clone()],
            )
            .await?;
        self.exec("INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)", &a![cid, uid, t]).await?;
        Ok(cid)
    }
    /// Số liệu bản tin — chỉ dữ liệu của chính người nhận, chỉ đọc; bảng chưa có → bỏ mục đó.
    async fn digest(&self, uid: i64) -> Vec<Value> {
        let now = now_str();
        let today = now[..10].to_string();
        let mut out = vec![];
        let task_items = |rows: &[Value], overdue: bool| -> Vec<Value> {
            rows.iter()
                .take(6)
                .map(|t| {
                    let due = vs(t, "due_date");
                    json!({"text": vs(t, "title"), "sub": format!("Hạn {}", if overdue { dmy(due) } else { hhmm(due).to_string() }), "link": format!("/tasks/{}", vi(t, "id"))})
                })
                .collect()
        };
        const MINE: &str = "SELECT id, title, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')";
        let due = self.all(&format!("{MINE} AND substr(due_date, 1, 10) = ? ORDER BY due_date, id"), &a![uid, today.clone()]).await;
        let late = self.all(&format!("{MINE} AND due_date IS NOT NULL AND substr(due_date, 1, 10) < ? ORDER BY due_date, id"), &a![uid, today.clone()]).await;
        if let (Ok(due), Ok(late)) = (due, late) {
            out.push(json!({"key": "due_today", "title": "Việc đến hạn hôm nay", "count": due.len(), "link": "/tasks?scope=mine", "items": task_items(&due, false)}));
            out.push(json!({"key": "overdue", "title": "Việc quá hạn", "count": late.len(), "link": "/tasks?scope=mine&overdue=1",
                "tone": (!late.is_empty()).then_some("red"), "items": task_items(&late, true)}));
            let review = self.val("SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status = 'review'", &a![uid, uid]).await.unwrap_or(0);
            if review > 0 {
                out.push(json!({"key": "task_review", "title": "Kết quả công việc chờ bạn duyệt", "count": review, "link": "/tasks?scope=assigned&status=review", "items": []}));
            }
        }
        // Đề xuất: chỉ đếm, không liệt kê tiêu đề (có thể chứa thông tin cá nhân). Chưa tính việc được ủy quyền.
        const PENDING: &str = "SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND a.user_id = ? \
             JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' WHERE r.deleted_at IS NULL AND r.status = 'pending'";
        if let Ok(n) = self.val(PENDING, &a![uid]).await {
            let late = self.val(&format!("{PENDING} AND s.due_at IS NOT NULL AND s.due_at < ?"), &a![uid, now.clone()]).await.unwrap_or(0);
            out.push(json!({"key": "requests", "title": "Đề xuất chờ bạn duyệt", "count": n, "link": "/requests?scope=todo",
                "note": (late > 0).then(|| format!("{late} đề xuất đã quá hạn xử lý")), "tone": (late > 0).then_some("red"), "items": []}));
        }
        let meetings = self
            .all(
                "SELECT m.id, m.title, m.start_at, m.end_at, m.location FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ? \
                 WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline' AND substr(m.start_at, 1, 10) <= ? AND substr(m.end_at, 1, 10) >= ? ORDER BY m.start_at",
                &a![uid, today.clone(), today],
            )
            .await;
        if let Ok(rows) = meetings {
            let items: Vec<Value> = rows
                .iter()
                .take(8)
                .map(|m| {
                    let mut sub = hhmm(vs(m, "start_at")).to_string();
                    if !vs(m, "end_at").is_empty() {
                        sub = format!("{sub} đến {}", hhmm(vs(m, "end_at")));
                    }
                    if !vs(m, "location").is_empty() {
                        sub = format!("{sub}, {}", vs(m, "location"));
                    }
                    json!({"text": vs(m, "title"), "sub": sub, "link": format!("/meetings/{}", vi(m, "id"))})
                })
                .collect();
            out.push(json!({"key": "meetings", "title": "Lịch họp hôm nay", "count": rows.len(), "link": "/meetings?tab=mine", "items": items}));
        }
        out
    }
    async fn digest_body(&self, uid: i64, sections: &[Value]) -> String {
        let name = self.user_name(uid).await;
        let now = now_str();
        let dow = self.val("SELECT CAST(strftime('%w', ?) AS INTEGER)", &a![now[..10].to_string()]).await.unwrap_or(0);
        let day = ["chủ nhật", "thứ hai", "thứ ba", "thứ tư", "thứ năm", "thứ sáu", "thứ bảy"][(dow.clamp(0, 6)) as usize];
        let mut lines = vec![format!("Chào buổi sáng {}, bản tin điều hành {day}, ngày {}:", name.split_whitespace().last().unwrap_or(""), dmy(&now))];
        for s in sections {
            let note = if vs(s, "note").is_empty() { String::new() } else { format!(" ({})", vs(s, "note")) };
            lines.push(format!("- {}: {}{note}", vs(s, "title"), vi(s, "count")));
        }
        if !sections.iter().any(|s| vi(s, "count") > 0) {
            lines.push("Hôm nay bạn không có việc đến hạn, việc quá hạn, đề xuất chờ duyệt hay lịch họp.".into());
        }
        lines.join("\n")
    }
    /// Gửi bản tin ngay cho một người (kể cả đã gửi hôm nay hoặc không có số liệu) → (hội thoại, tin).
    async fn send_digest(&self, uid: i64) -> R<(i64, i64)> {
        let sections = self.digest(uid).await;
        let cid = self.bot_conversation(uid).await?;
        let body = self.digest_body(uid, &sections).await;
        let day = now_str()[..10].to_string();
        let meta = json!({"type": "digest", "date": day.clone(), "sections": sections}).to_string();
        let mid = self.post_bot(cid, ASSISTANT_NAME, &body, Some(meta)).await?;
        self.exec(
            "INSERT INTO chat_assistant_log (user_id, day, conversation_id, message_id, created_at) VALUES (?, ?, ?, ?, ?) \
             ON CONFLICT(user_id, day) DO UPDATE SET conversation_id = excluded.conversation_id, message_id = excluded.message_id, created_at = excluded.created_at",
            &a![uid, day, cid, mid, now_str()],
        )
        .await?;
        Ok((cid, mid))
    }
    pub async fn assistant_get(&self, u: &User) -> R<Value> {
        let cfg = self.assist_cfg().await;
        let custom = self.val("SELECT COUNT(*) FROM chat_assistant_prefs WHERE user_id = ?", &a![u.id]).await? > 0;
        let conv = self.one("SELECT id FROM chat_conversations WHERE direct_key = ? AND deleted_at IS NULL", &a![format!("assistant:{}", u.id)]).await?;
        // `roles`: vai trò mặc định được nhận bản tin — giao diện cần hiện ĐÚNG cấu hình hiện tại
        // (trước đây ô chọn vai trò luôn trống). Chỉ là mã vai trò, không có dữ liệu cá nhân.
        // Khớp Node (`server/modules/chat/extra.js`: `Array.isArray(cfg.roles) ? cfg.roles.map(String) : []`).
        let roles: Vec<String> = cfg["roles"]
            .as_array()
            .map(|a| a.iter().map(|v| v.as_str().map(|x| x.to_string()).unwrap_or_else(|| v.to_string())).collect())
            .unwrap_or_default();
        Ok(json!({
            "enabled": self.assistant_enabled(u.id).await?, "custom": custom, "default_enabled": self.assistant_default(u.id).await?,
            "time": cfg["time"], "until": cfg["until"], "system_enabled": cfg["enabled"], "skip_empty": cfg["skip_empty"], "roles": roles,
            "conversation_id": conv.map(|c| vi(&c, "id")), "can_manage": Self::can_manage_all(u),
        }))
    }
    pub async fn assistant_set(&self, u: &User, b: &Value) -> Result<Value, CErr> {
        let on = match jbool(b, "enabled") {
            Some(v) => v,
            None => return Err(field_err("enabled", "Bật trợ lý là bắt buộc")),
        };
        self.exec(
            "INSERT INTO chat_assistant_prefs (user_id, enabled, updated_at) VALUES (?, ?, ?) \
             ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at",
            &a![u.id, on as i64, now_str()],
        )
        .await?;
        self.audit(u.id, "chat.assistant.pref", "user", Some(u.id), if on { "Bật bản tin Trợ lý điều hành" } else { "Tắt bản tin Trợ lý điều hành" }).await;
        Ok(json!({"enabled": on}))
    }
    pub async fn assistant_preview(&self, u: &User) -> R<Value> {
        if !hit(format!("chat.assistant.preview:{}", u.id), 10, Duration::from_secs(3600)) {
            return Err(too_many("Bạn đã gửi thử quá nhiều lần, vui lòng thử lại sau"));
        }
        let (cid, mid) = self.send_digest(u.id).await?;
        Ok(json!({"ok": true, "conversation_id": cid, "message_id": mid}))
    }
    pub async fn assistant_settings(&self, u: &User, b: &Value) -> Result<Value, CErr> {
        if !Self::can_manage_all(u) {
            return Err(forbidden("Chỉ người quản lý kênh tin nhắn được đổi cấu hình trợ lý").into());
        }
        let mut cur = self.assist_cfg().await;
        for k in ["enabled", "skip_empty"] {
            if let Some(v) = jbool(b, k) {
                cur[k] = json!(v);
            }
        }
        for (k, label) in [("time", "Giờ gửi"), ("until", "Gửi muộn nhất")] {
            let v = vs(b, k);
            if !v.is_empty() {
                if !hhmm_ok(v) {
                    return Err(field_err(k, format!("{label} không đúng định dạng")));
                }
                cur[k] = json!(v);
            }
        }
        if let Some(roles) = b.get("roles").and_then(|v| v.as_array()) {
            let mut ok = vec![];
            for r in roles.iter().filter_map(|x| x.as_str()) {
                if self.val("SELECT COUNT(*) FROM roles WHERE code = ?", &a![r]).await? > 0 {
                    ok.push(r.to_string());
                }
            }
            cur["roles"] = json!(ok);
        }
        if vs(&cur, "until") <= vs(&cur, "time") {
            return Err(bad("Giờ gửi muộn nhất phải sau giờ bắt đầu gửi").into());
        }
        self.exec(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('chat.assistant', ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &a![cur.to_string(), now_str(), u.id],
        )
        .await?;
        // Node giữ bộ đệm cấu hình và chạy lịch gửi → báo để nạp lại.
        self.bridge.emit("chat.bridge", json!({"op": "setting", "key": "chat.assistant", "value": cur.clone(), "by": u.id}));
        let summary = format!("Cấu hình Trợ lý điều hành: gửi từ {} đến {}", vs(&cur, "time"), vs(&cur, "until"));
        self.audit(u.id, "chat.assistant.settings", "chat", None, summary).await;
        Ok(cur)
    }
    pub async fn assistant_run(&self, u: &User) -> R<Value> {
        if !Self::can_manage_all(u) {
            return Err(forbidden("Chỉ người quản lý kênh tin nhắn được chạy trợ lý thủ công"));
        }
        let users = self.all("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin'", &[]).await?;
        let mut sent = 0;
        for x in users {
            let uid = vi(&x, "id");
            if self.assistant_enabled(uid).await? {
                match self.send_digest(uid).await {
                    Ok(_) => sent += 1,
                    Err(e) => tracing::warn!("chat: trợ lý điều hành người dùng {uid}: {}", e.1),
                }
            }
        }
        self.audit(u.id, "chat.assistant.run", "chat", None, format!("Chạy thủ công Trợ lý điều hành: gửi {sent} bản tin")).await;
        Ok(json!({"ok": true, "sent": sent}))
    }
}

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────
async fn poll_create(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mid = s.create_poll(&u, id, &b).await.map_err(into_resp)?;
    j(s.msg_or_404(mid, Some(u.id)).await)
}
async fn poll_vote(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.vote(&u, mid, &b).await)
}
async fn poll_close(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.close_poll(&u, mid).await)
}
async fn msg_task(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    jc(s.create_task(&u, mid, &b).await)
}
async fn msg_link(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    jc(s.link_request(&u, mid, &b).await)
}
async fn hook_list(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.list_webhooks(&u, id).await)
}
async fn hook_create(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    jc(s.create_webhook(&u, id, &b).await)
}
async fn hook_revoke(Extension(s): Svc, AuthUser(u): AuthUser, Path((id, wid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.revoke_webhook(&u, id, wid).await)
}
/// Công khai (không phiên): token trong đường dẫn là bí mật. Vẫn đòi header `X-Requested-With` như Node.
async fn hook_public(Extension(s): Svc, Path((hid, token)): Path<(i64, String)>, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let id = s.hook_receive(hid, &token, &body).await.map_err(into_resp)?;
    ok(json!({"ok": true, "id": id}))
}
async fn assistant_get(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.assistant_get(&u).await)
}
async fn assistant_put(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    jc(s.assistant_set(&u, &b).await)
}
async fn assistant_preview(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.assistant_preview(&u).await)
}
async fn assistant_settings(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    jc(s.assistant_settings(&u, &b).await)
}
async fn assistant_run(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.assistant_run(&u).await)
}

pub(super) fn routes<S: Clone + Send + Sync + 'static>(r: Router<S>) -> Router<S> {
    r.route("/api/chat/assistant", get(assistant_get).put(assistant_put))
        .route("/api/chat/assistant/preview", post(assistant_preview))
        .route("/api/chat/assistant/settings", put(assistant_settings))
        .route("/api/chat/assistant/run", post(assistant_run))
        .route("/api/chat/conversations/{id}/polls", post(poll_create))
        .route("/api/chat/conversations/{id}/webhooks", get(hook_list).post(hook_create))
        .route("/api/chat/conversations/{id}/webhooks/{wid}", delete(hook_revoke))
        .route("/api/chat/messages/{mid}/vote", post(poll_vote))
        .route("/api/chat/messages/{mid}/poll-close", post(poll_close))
        .route("/api/chat/messages/{mid}/task", post(msg_task))
        .route("/api/chat/messages/{mid}/links", post(msg_link))
        .route("/api/public/chat/hook/{hid}/{token}", post(hook_public))
}
