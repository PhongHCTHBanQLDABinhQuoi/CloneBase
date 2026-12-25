'use strict';
/**
 * Dịch vụ TIN NHẮN NỘI BỘ: hội thoại (1-1, nhóm/kênh), thành viên (thủ công / tự đồng bộ theo toàn cơ quan,
 * phòng ban, vai trò), tin nhắn (nhắc @, trả lời, sửa, thu hồi, cảm xúc, tệp, ghim), đã đọc, chưa đọc, tìm kiếm,
 * sự kiện thời gian thực (ctx.notify.emit → window event 'qtdh:chat' ở trình duyệt).
 *
 * Nguyên tắc quyền: CHỈ thành viên được đọc/gửi tin. Quyền chat.manage_all chỉ xem danh sách kênh nhóm và quản lý
 * thành viên — không đọc nội dung (kể cả tệp đính kèm, vì tệp kiểm tra quyền qua thực thể chat_message).
 *
 * Đợt 3: loại tin 'bot' (webhook, Trợ lý điều hành — user_id NULL, bot_name), 'poll' (bình chọn trong kênh);
 * trả lời theo luồng (thread_root_id: không hiện ở dòng tin chính, không tính chưa đọc của hội thoại);
 * tin chuyển tiếp (forwarded_from_*), tin đã lưu, liên kết công việc/đề xuất tạo từ tin (chat_msg_links).
 */
const { badRequest, forbidden, notFound, now, unaccent, HttpError } = require('../../core/http');

const PERM = { manageAll: 'chat.manage_all' };
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '✅'];
const COLORS = ['#1d64d8', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#4f46e5', '#0d9488'];
const AUTO_SCOPES = { org: 'Toàn cơ quan', dept: 'Theo phòng ban', roles: 'Theo vai trò' };
const MAX_BODY = 5000;
const MAX_FILES = 20;
/** Nhóm lớn hơn ngưỡng này: sự kiện "đã xem" chỉ gửi cho chính người đọc (giảm tải SSE). */
const READ_EVENT_LIMIT = 50;

const snippet = (s, n = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const escLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);
const parseIdList = (s) => String(s || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);

function makeService(ctx) {
  const { db, rbac, notify, settings } = ctx;
  const typingSeen = new Map(); // `${uid}:${cid}` -> ms (chống gửi dồn sự kiện đang gõ)

  // ------------------------------------------------------------------ Truy vấn cơ bản
  const getConv = (id) => db.get('SELECT * FROM chat_conversations WHERE id = ? AND deleted_at IS NULL', id);
  const membership = (cid, uid) => db.get('SELECT * FROM chat_members WHERE conversation_id = ? AND user_id = ?', cid, uid);
  const memberIds = (cid) => db.all('SELECT user_id FROM chat_members WHERE conversation_id = ?', cid).map((r) => r.user_id);
  const canManageAll = (user) => rbac.can(user, PERM.manageAll);
  const userName = (id) => (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || 'Người dùng';
  const editWindowHours = () => Number(settings.get('chat.edit_window_hours', 24)) || 0;
  const adminAccountId = () => db.value(`SELECT id FROM users WHERE lower(username) = 'admin'`) || 0;

  /** Tên hiển thị của hội thoại với một người xem (1-1 → tên người còn lại). */
  function titleFor(c, viewerId) {
    if (c.kind !== 'direct') return c.name || 'Nhóm';
    const other = db.get(`SELECT u.full_name FROM chat_members m JOIN users u ON u.id = m.user_id
                          WHERE m.conversation_id = ? AND m.user_id <> ? LIMIT 1`, c.id, viewerId || 0);
    return other ? other.full_name : 'Hội thoại cá nhân';
  }

  function loadForMember(user, cid) {
    const c = getConv(cid);
    if (!c) throw notFound('Không tìm thấy hội thoại');
    const mb = membership(cid, user.id);
    if (!mb) throw forbidden('Bạn không phải thành viên của hội thoại này');
    return { c, mb };
  }
  /** Quản trị kênh (thành viên vai trò admin) hoặc người có quyền chat.manage_all. Chỉ áp dụng cho nhóm. */
  function loadForManage(user, cid) {
    const c = getConv(cid);
    if (!c) throw notFound('Không tìm thấy hội thoại');
    if (c.kind !== 'group') throw badRequest('Hội thoại cá nhân không có chức năng quản trị');
    const mb = membership(cid, user.id);
    if (!(mb && mb.role === 'admin') && !canManageAll(user)) throw forbidden('Chỉ quản trị kênh mới thực hiện được thao tác này');
    return { c, mb };
  }
  /**
   * Kênh riêng tư = mọi nhóm/kênh KHÔNG phải kênh toàn cơ quan (auto_scope ≠ 'org'): nhóm kín, kênh theo phòng ban, theo vai trò.
   * Ở kênh riêng tư, chat.manage_all KHÔNG đủ để thêm thành viên, đổi thành viên tự động hay quản lý webhook —
   * phải đang là thành viên có vai trò quản trị kênh (nếu không, người ngoài kênh tự mở đường vào đọc/bơm nội dung).
   */
  const isPrivate = (c) => c.auto_scope !== 'org';
  const isChannelAdmin = (mb) => !!mb && mb.role === 'admin';
  // Duoc quan tri kenh (tao/thu hoi webhook, them thanh vien...): quan tri kenh dang la thanh vien;
  // rieng kenh toan co quan thi chat.manage_all cung duoc (xem isPrivate). Dung chung cho
  // `loadForChannelAdmin` (chan that) va co `perms.webhook` cua chi tiet hoi thoai, de khong lech nhau.
  const mayChannelAdmin = (c, mb, user) => c.kind === 'group' && (isChannelAdmin(mb) || (!isPrivate(c) && canManageAll(user)));
  /** Như loadForManage, nhưng ở kênh riêng tư chỉ nhận quản trị kênh đang là thành viên (dùng cho webhook). */
  function loadForChannelAdmin(user, cid) {
    const c = getConv(cid);
    if (!c) throw notFound('Không tìm thấy hội thoại');
    if (c.kind !== 'group') throw badRequest('Hội thoại cá nhân không có chức năng quản trị');
    const mb = membership(cid, user.id);
    if (!mayChannelAdmin(c, mb, user)) throw forbidden('Chỉ quản trị kênh mới thực hiện được thao tác này');
    return { c, mb };
  }
  const canPost = (c, mb) => !!mb && c.kind !== 'bot' && (!c.admin_only_post || mb.role === 'admin');
  const MSG_KINDS = "('text','bot','poll')";

  // ------------------------------------------------------------------ Thành viên tự động
  function desiredAuto(c) {
    const adminId = adminAccountId();
    let ids = [];
    if (c.auto_scope === 'org') {
      ids = db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL`).map((r) => r.id);
    } else if (c.auto_scope === 'dept' && c.department_id) {
      const depts = c.include_subdepts ? [...rbac.withDescendants([c.department_id])] : [c.department_id];
      ids = db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL
                    AND department_id IN (SELECT value FROM json_each(?))`, JSON.stringify(depts)).map((r) => r.id);
    } else if (c.auto_scope === 'roles') {
      for (const code of String(c.auto_roles || '').split(',').map((s) => s.trim()).filter(Boolean)) ids.push(...rbac.usersWithRole(code));
    }
    return new Set(ids.filter((id) => id !== adminId));
  }

  /** Đồng bộ thành viên tự động của một kênh: thêm người còn thiếu, bỏ người không còn thuộc phạm vi (trừ thành viên thủ công). */
  function syncAuto(c, { emit = true } = {}) {
    if (!c || !c.auto_scope || c.deleted_at) return { added: [], removed: [] };
    const want = desiredAuto(c);
    const cur = db.all('SELECT user_id, source, role FROM chat_members WHERE conversation_id = ?', c.id);
    const have = new Map(cur.map((r) => [r.user_id, r]));
    const added = []; const removed = [];
    let removedAdmin = false;
    const t = now();
    for (const uid of want) {
      if (have.has(uid)) continue;
      db.run(`INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at)
              VALUES (?, ?, 'member', ?, ?, ?)`, c.id, uid, c.auto_scope, c.last_message_id || 0, t);
      added.push(uid);
    }
    for (const r of cur) {
      if (r.source !== 'manual' && !want.has(r.user_id)) {
        db.run('DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?', c.id, r.user_id);
        removed.push(r.user_id);
        if (r.role === 'admin') removedAdmin = true;
      }
    }
    if (added.length || removed.length) {
      db.run('UPDATE chat_conversations SET updated_at = ? WHERE id = ?', t, c.id);
      if (removedAdmin) ensureAdmin(c.id);
      if (emit) {
        notify.emit(added, 'chat', 'conversation.update', { conversation_id: c.id });
        notify.emit(removed, 'chat', 'conversation.removed', { conversation_id: c.id });
      }
    }
    return { added, removed };
  }
  let lastSyncAll = 0;
  function syncAll({ force = true } = {}) {
    if (!force && Date.now() - lastSyncAll < 60 * 1000) return;
    lastSyncAll = Date.now();
    for (const c of db.all('SELECT * FROM chat_conversations WHERE deleted_at IS NULL AND auto_scope IS NOT NULL')) {
      try { db.tx(() => syncAuto(c)); } catch (e) { console.error('[chat] Đồng bộ thành viên kênh', c.id, e.message); }
    }
  }
  /**
   * Bổ sung ngay một người vào các kênh tự động mà họ thuộc phạm vi nhưng chưa là thành viên
   * (VD: tài khoản mới tạo, vừa chuyển phòng) — chạy khi người đó mở danh sách hội thoại; chỉ ghi khi có thay đổi.
   */
  function syncForUser(user) {
    const rows = db.all(`SELECT c.* FROM chat_conversations c WHERE c.deleted_at IS NULL AND c.auto_scope IS NOT NULL
                         AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = ?)`, user.id);
    for (const c of rows) {
      if (!desiredAuto(c).has(user.id)) continue;
      try { db.tx(() => syncAuto(c)); } catch (e) { console.error('[chat] Đồng bộ thành viên kênh', c.id, e.message); }
    }
  }
  /** Nhóm không còn quản trị nào → chỉ định thành viên tham gia sớm nhất. */
  function ensureAdmin(cid) {
    if (db.get(`SELECT 1 FROM chat_members WHERE conversation_id = ? AND role = 'admin'`, cid)) return null;
    const m = db.get(`SELECT user_id FROM chat_members WHERE conversation_id = ? ORDER BY joined_at, user_id LIMIT 1`, cid);
    if (!m) return null;
    const c = db.get('SELECT kind FROM chat_conversations WHERE id = ?', cid);
    if (!c || c.kind !== 'group') return null;
    db.run(`UPDATE chat_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?`, cid, m.user_id);
    return m.user_id;
  }

  // ------------------------------------------------------------------ Tin nhắn: đọc & chuẩn hóa
  const MSG_SELECT = `SELECT m.*, u.full_name AS user_name, u.username, u.avatar_color
                      FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id`;

  /** Nhãn liên kết công việc / đề xuất tạo từ tin nhắn (không lộ nội dung, chỉ mã). */
  function linkLabel(l) {
    if (l.kind === 'task') return `Công việc #${l.target_id}`;
    if (l.kind === 'request') {
      let code = null;
      try { code = db.value('SELECT code FROM req_requests WHERE id = ?', l.target_id); } catch (_) { code = null; }
      return `Đề xuất ${code || `#${l.target_id}`}`;
    }
    return `${l.kind} #${l.target_id}`;
  }
  function pollData(rows, viewerId) {
    const out = new Map();
    const pollIds = rows.filter((r) => r.kind === 'poll').map((r) => r.id);
    if (!pollIds.length) return out;
    const pj = JSON.stringify(pollIds);
    const prow = db.all('SELECT * FROM chat_polls WHERE message_id IN (SELECT value FROM json_each(?))', pj);
    const opts = db.all('SELECT * FROM chat_poll_options WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY sort_order, id', pj);
    const votes = db.all('SELECT message_id, option_id, user_id FROM chat_poll_votes WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id', pj);
    const t = now();
    for (const p of prow) {
      const vs = votes.filter((v) => v.message_id === p.message_id);
      out.set(p.message_id, {
        multi: !!p.multi, anonymous: !!p.anonymous, deadline: p.deadline, closed_at: p.closed_at, created_by: p.created_by,
        closed: !!p.closed_at || (!!p.deadline && p.deadline <= t), voter_count: new Set(vs.map((v) => v.user_id)).size,
        options: opts.filter((o) => o.message_id === p.message_id).map((o) => {
          const ov = vs.filter((v) => v.option_id === o.id);
          return { id: o.id, label: o.label, count: ov.length, voter_ids: p.anonymous ? undefined : ov.map((v) => v.user_id) };
        }),
        my_votes: viewerId ? vs.filter((v) => v.user_id === viewerId).map((v) => v.option_id) : undefined,
      });
    }
    return out;
  }
  function serialize(rows, viewerId = null) {
    if (!rows.length) return [];
    const ids = JSON.stringify(rows.map((r) => r.id));
    const polls = pollData(rows, viewerId);
    const links = db.all('SELECT message_id, kind, target_id FROM chat_msg_links WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY id', ids);
    const saved = viewerId ? new Set(db.all('SELECT message_id FROM chat_saved WHERE user_id = ? AND message_id IN (SELECT value FROM json_each(?))', viewerId, ids).map((r) => r.message_id)) : null;
    const files = db.all(`SELECT id, original_name, mime, size, entity_id FROM files
                          WHERE entity = 'chat_message' AND deleted_at IS NULL AND entity_id IN (SELECT value FROM json_each(?)) ORDER BY id`, ids);
    const reacts = db.all(`SELECT message_id, emoji, user_id FROM chat_reactions
                           WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id`, ids);
    const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter(Boolean))];
    const replies = replyIds.length
      ? db.all(`SELECT m.id, m.user_id, m.body, m.recalled_at, m.has_files, u.full_name AS user_name
                FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.id IN (SELECT value FROM json_each(?))`, JSON.stringify(replyIds))
      : [];
    const repMap = new Map(replies.map((r) => [r.id, r]));
    return rows.map((m) => {
      const recalled = !!m.recalled_at;
      const rr = new Map();
      for (const r of reacts) {
        if (r.message_id !== m.id) continue;
        if (!rr.has(r.emoji)) rr.set(r.emoji, []);
        rr.get(r.emoji).push(r.user_id);
      }
      const rep = m.reply_to_id ? repMap.get(m.reply_to_id) : null;
      return {
        id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, user_name: m.user_name || (m.kind === 'system' ? 'Hệ thống' : (m.bot_name || 'Người dùng')),
        username: m.username || null, avatar_color: m.avatar_color || null, kind: m.kind, bot_name: m.bot_name || null,
        thread_root_id: m.thread_root_id || null, thread_count: m.thread_count || 0, thread_last_at: m.thread_last_at || null,
        forwarded: !!m.forwarded_from_id, forwarded_from_name: m.forwarded_from_name || null,
        meta: (() => { if (!m.meta) return null; try { return JSON.parse(m.meta); } catch (_) { return null; } })(),
        poll: polls.get(m.id) || null,
        links: links.filter((l) => l.message_id === m.id).map((l) => ({ kind: l.kind, target_id: l.target_id, label: linkLabel(l) })),
        saved: saved ? saved.has(m.id) : undefined,
        body: recalled ? null : m.body,
        recalled, recalled_at: m.recalled_at, edited: !!m.edited_at, edited_at: m.edited_at,
        reply_to: rep ? {
          id: rep.id, user_id: rep.user_id, user_name: rep.user_name || 'Người dùng', recalled: !!rep.recalled_at,
          body: rep.recalled_at ? null : snippet(rep.body, 200), has_files: !!rep.has_files,
        } : null,
        mentions: parseIdList(m.mentions),
        files: recalled ? [] : files.filter((f) => f.entity_id === m.id).map(({ entity_id, ...f }) => f), // eslint-disable-line no-unused-vars
        reactions: [...rr.entries()].map(([emoji, userIds]) => ({ emoji, count: userIds.length, user_ids: userIds })),
        pinned: !!m.pinned_at, pinned_at: m.pinned_at, pinned_by: m.pinned_by,
        created_at: m.created_at,
      };
    });
  }
  const getMessage = (id, viewerId = null) => serialize(db.all(`${MSG_SELECT} WHERE m.id = ?`, id), viewerId)[0] || null;

  function listMessages(user, cid, { before, after, around, limit = 30 } = {}) {
    loadForMember(user, cid);
    limit = Math.min(100, Math.max(1, Number(limit) || 30));
    // Dòng tin chính: không gồm tin trả lời trong luồng
    const base = `${MSG_SELECT} WHERE m.conversation_id = ? AND m.deleted_at IS NULL AND m.thread_root_id IS NULL`;
    let items; let hasBefore = false; let hasAfter = false;
    if (around) {
      const half = Math.max(5, Math.floor(limit / 2));
      const older = db.all(`${base} AND m.id <= ? ORDER BY m.id DESC LIMIT ?`, cid, around, half + 1);
      const newer = db.all(`${base} AND m.id > ? ORDER BY m.id ASC LIMIT ?`, cid, around, half + 1);
      hasBefore = older.length > half; hasAfter = newer.length > half;
      items = [...older.slice(0, half).reverse(), ...newer.slice(0, half)];
    } else if (after) {
      const rows = db.all(`${base} AND m.id > ? ORDER BY m.id ASC LIMIT ?`, cid, after, limit + 1);
      hasAfter = rows.length > limit; items = rows.slice(0, limit); hasBefore = true;
    } else {
      const rows = before
        ? db.all(`${base} AND m.id < ? ORDER BY m.id DESC LIMIT ?`, cid, before, limit + 1)
        : db.all(`${base} ORDER BY m.id DESC LIMIT ?`, cid, limit + 1);
      hasBefore = rows.length > limit; items = rows.slice(0, limit).reverse();
    }
    return { items: serialize(items, user.id), has_more_before: hasBefore, has_more_after: hasAfter };
  }
  /** Tin gốc và các tin trả lời trong luồng. */
  function threadMessages(user, rootId) {
    const root = db.get('SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL', rootId);
    if (!root) throw notFound('Không tìm thấy tin nhắn');
    loadForMember(user, root.conversation_id);
    if (root.thread_root_id) return threadMessages(user, root.thread_root_id);
    const rows = db.all(`${MSG_SELECT} WHERE m.thread_root_id = ? AND m.deleted_at IS NULL ORDER BY m.id LIMIT 500`, root.id);
    return { root: getMessage(root.id, user.id), items: serialize(rows, user.id) };
  }

  // ------------------------------------------------------------------ Nhắc tên @tendangnhap
  /** Trả về id thành viên hội thoại được nhắc (không gồm người gửi). */
  function resolveMentions(body, cid, senderId) {
    const names = new Set();
    for (const m of String(body || '').matchAll(/(^|\s)@([a-z0-9_.]+)/gi)) {
      const n = m[2].toLowerCase();
      names.add(n); names.add(n.replace(/\.+$/, ''));
    }
    if (!names.size) return [];
    return db.all(`SELECT DISTINCT u.id FROM users u JOIN chat_members mb ON mb.user_id = u.id AND mb.conversation_id = ?
                   WHERE lower(u.username) IN (SELECT value FROM json_each(?)) AND u.id <> ?`, cid, JSON.stringify([...names]), senderId)
      .map((r) => r.id);
  }

  function cleanBody(body) {
    const s = String(body ?? '').replace(/\r\n?/g, '\n').replace(/^\s*\n|\s+$/g, '');
    if (s.length > MAX_BODY) throw badRequest(`Tin nhắn tối đa ${MAX_BODY} ký tự`);
    return s;
  }

  /** Thêm tin nhắn hệ thống (VD: "A đã thêm B vào nhóm"). Không tính chưa đọc. */
  function postSystem(cid, text, { emit = true } = {}) {
    const t = now();
    const id = db.insert('chat_messages', { conversation_id: cid, user_id: null, kind: 'system', body: String(text).slice(0, 1000), has_files: 0, created_at: t });
    db.run('UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?', id, t, t, cid);
    if (emit) notify.emit(memberIds(cid), 'chat', 'message.new', { conversation_id: cid, kind: 'group', message: getMessage(id) });
    return id;
  }

  function sendMessage(user, cid, data = {}) {
    const { c, mb } = loadForMember(user, cid);
    if (!canPost(c, mb)) throw forbidden('Chỉ quản trị kênh được gửi tin nhắn trong kênh này');
    const body = cleanBody(data.body);
    const fileIds = (Array.isArray(data.file_ids) ? data.file_ids : []).map(Number).filter(Number.isInteger);
    if (fileIds.length > MAX_FILES) throw badRequest(`Tối đa ${MAX_FILES} tệp mỗi tin nhắn`);
    if (!body && !fileIds.length) throw badRequest('Nội dung tin nhắn trống');
    let root = null;
    if (data.thread_root_id) {
      root = db.get('SELECT * FROM chat_messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL', Number(data.thread_root_id), cid);
      if (!root || root.thread_root_id || root.kind === 'system' || root.recalled_at) throw badRequest('Tin nhắn gốc của luồng không hợp lệ');
    }
    let replyId = null;
    if (data.reply_to_id) {
      const rep = db.get('SELECT id FROM chat_messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL', Number(data.reply_to_id), cid);
      if (!rep) throw badRequest('Tin nhắn được trả lời không hợp lệ');
      replyId = rep.id;
    }
    const mentionIds = resolveMentions(body, cid, user.id);
    const t = now();
    const id = db.tx(() => {
      const mid = db.insert('chat_messages', {
        conversation_id: cid, user_id: user.id, kind: 'text', body, search_text: unaccent(body) || null, reply_to_id: replyId,
        mentions: mentionIds.length ? `,${mentionIds.join(',')},` : null, has_files: 0, created_at: t, thread_root_id: root ? root.id : null,
      });
      const n = fileIds.length ? ctx.files.attach(user, fileIds, 'chat_message', mid) : 0;
      if (n) db.run('UPDATE chat_messages SET has_files = 1 WHERE id = ?', mid);
      if (!body && !n) throw badRequest('Tệp đính kèm không hợp lệ (tệp phải do bạn vừa tải lên)');
      if (root) {
        db.run(`UPDATE chat_messages SET thread_count = (SELECT COUNT(*) FROM chat_messages x WHERE x.thread_root_id = ? AND x.deleted_at IS NULL),
                thread_last_at = ? WHERE id = ?`, root.id, t, root.id);
      } else {
        db.run('UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?', mid, t, t, cid);
        db.run('UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', mid, t, cid, user.id);
      }
      return mid;
    });
    const msg = getMessage(id);
    const members = memberIds(cid);
    notify.emit(members, 'chat', 'message.new', { conversation_id: cid, kind: c.kind, name: c.kind === 'group' ? c.name : null, message: msg });
    if (root) notify.emit(members, 'chat', 'message.update', { conversation_id: cid, message: getMessage(root.id) });
    typingSeen.delete(`${user.id}:${cid}`);
    try { notifyAfterSend(user, c, msg, mentionIds, members, root); } catch (e) { console.error('[chat] thông báo', e.message); }
    return getMessage(id, user.id);
  }

  /**
   * Thông báo chuông: KHÔNG tạo cho từng tin. Chỉ khi (1) bị nhắc @, hoặc (2) tin 1-1 mà người nhận không trực tuyến
   * (gộp: chỉ 1 thông báo chưa đọc cho mỗi hội thoại 1-1).
   */
  function notifyAfterSend(user, c, msg, mentionIds, members, root = null) {
    const text = msg.body ? snippet(msg.body, 200) : '[Tệp đính kèm]';
    if (mentionIds.length) {
      notify.send(mentionIds, {
        type: 'chat.mention', title: `${user.full_name} nhắc đến bạn${c.kind === 'group' ? ` trong ${c.name}` : ''}`,
        body: text, link: root ? `/chat/${c.id}?msg=${root.id}&thread=1` : `/chat/${c.id}?msg=${msg.id}`, entity: 'chat_conversation', entityId: c.id, actorId: user.id,
      });
    }
    if (root) {
      // Trả lời trong luồng: báo người viết tin gốc và những người đã trả lời luồng (gộp một thông báo chưa đọc mỗi luồng)
      const link = `/chat/${c.id}?msg=${root.id}&thread=1`;
      const part = new Set([root.user_id, ...db.all('SELECT DISTINCT user_id FROM chat_messages WHERE thread_root_id = ? AND user_id IS NOT NULL', root.id).map((r) => r.user_id)]);
      const to = [...part].filter((uid) => uid && uid !== user.id && !mentionIds.includes(uid) && members.includes(uid))
        .filter((uid) => { const m = membership(c.id, uid); return m && !m.muted; })
        .filter((uid) => !db.get(`SELECT 1 FROM notifications WHERE user_id = ? AND type = 'chat.thread' AND link = ? AND is_read = 0`, uid, link));
      if (to.length) {
        notify.send(to, {
          type: 'chat.thread', title: `${user.full_name} trả lời trong luồng${c.kind === 'group' ? ` tại ${c.name}` : ''}`,
          body: text, link, entity: 'chat_conversation', entityId: c.id, actorId: user.id,
        });
      }
      return;
    }
    if (c.kind === 'direct') {
      const other = members.find((id) => id !== user.id);
      if (!other || mentionIds.includes(other) || notify.isOnline(other)) return;
      const om = membership(c.id, other);
      if (!om || om.muted) return;
      const pending = db.get(`SELECT 1 FROM notifications WHERE user_id = ? AND type = 'chat.direct' AND entity = 'chat_conversation'
                              AND entity_id = ? AND is_read = 0`, other, c.id);
      if (pending) return;
      notify.send([other], {
        type: 'chat.direct', title: `Tin nhắn mới từ ${user.full_name}`, body: text,
        link: `/chat/${c.id}`, entity: 'chat_conversation', entityId: c.id, actorId: user.id,
      });
    }
  }

  function loadOwnMessage(user, mid) {
    const m = db.get('SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL', mid);
    if (!m) throw notFound('Không tìm thấy tin nhắn');
    const { c, mb } = loadForMember(user, m.conversation_id);
    if (m.kind !== 'text' || m.user_id !== user.id) throw forbidden('Bạn chỉ được thao tác với tin nhắn của mình');
    if (m.recalled_at) throw badRequest('Tin nhắn đã được thu hồi');
    const hours = editWindowHours();
    if (hours > 0 && Date.now() - new Date(m.created_at.replace(' ', 'T')).getTime() > hours * 3600 * 1000) {
      throw forbidden(`Chỉ được sửa/thu hồi tin nhắn trong vòng ${hours} giờ sau khi gửi`);
    }
    return { m, c, mb };
  }

  function editMessage(user, mid, rawBody) {
    const { m, c } = loadOwnMessage(user, mid);
    const body = cleanBody(rawBody);
    if (!body && !m.has_files) throw badRequest('Nội dung tin nhắn trống');
    const mentionIds = resolveMentions(body, c.id, user.id);
    const old = new Set(parseIdList(m.mentions));
    const t = now();
    db.run(`UPDATE chat_messages SET body = ?, search_text = ?, mentions = ?, edited_at = ?, updated_at = ? WHERE id = ?`,
      body, unaccent(body) || null, mentionIds.length ? `,${mentionIds.join(',')},` : null, t, t, m.id);
    const msg = getMessage(m.id);
    notify.emit(memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: msg });
    const fresh = mentionIds.filter((id) => !old.has(id));
    if (fresh.length) {
      notify.send(fresh, {
        type: 'chat.mention', title: `${user.full_name} nhắc đến bạn${c.kind === 'group' ? ` trong ${c.name}` : ''}`,
        body: snippet(body, 200), link: `/chat/${c.id}?msg=${m.id}`, entity: 'chat_conversation', entityId: c.id, actorId: user.id,
      });
    }
    return msg;
  }

  /** Thu hồi: xóa nội dung, gỡ tệp đính kèm (xóa mềm), bỏ cảm xúc và ghim. */
  function recallMessage(user, mid) {
    const { m, c } = loadOwnMessage(user, mid);
    const t = now();
    db.tx(() => {
      db.run(`UPDATE chat_messages SET body = NULL, search_text = NULL, mentions = NULL, recalled_at = ?, pinned_at = NULL, pinned_by = NULL,
              updated_at = ? WHERE id = ?`, t, t, m.id);
      db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'chat_message' AND entity_id = ? AND deleted_at IS NULL`, t, user.id, m.id);
      db.run('DELETE FROM chat_reactions WHERE message_id = ?', m.id);
    });
    const msg = getMessage(m.id);
    notify.emit(memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: msg });
    return msg;
  }

  function loadMemberMessage(user, mid) {
    const m = db.get('SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL', mid);
    if (!m) throw notFound('Không tìm thấy tin nhắn');
    const { c, mb } = loadForMember(user, m.conversation_id);
    return { m, c, mb };
  }

  function toggleReaction(user, mid, emoji) {
    if (!REACTIONS.includes(emoji)) throw badRequest('Biểu tượng cảm xúc không hợp lệ');
    const { m, c } = loadMemberMessage(user, mid);
    if (!['text', 'bot', 'poll'].includes(m.kind) || m.recalled_at) throw badRequest('Không thể thả cảm xúc cho tin nhắn này');
    const had = db.run('DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', m.id, user.id, emoji).changes;
    if (!had) db.run('INSERT INTO chat_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)', m.id, user.id, emoji, now());
    const msg = getMessage(m.id);
    notify.emit(memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: msg });
    return msg;
  }

  function pinMessage(user, mid, pinned) {
    const { m, c, mb } = loadMemberMessage(user, mid);
    if (!canPost(c, mb)) throw forbidden('Chỉ quản trị kênh được ghim tin nhắn trong kênh này');
    if (!['text', 'bot', 'poll'].includes(m.kind) || m.recalled_at) throw badRequest('Không thể ghim tin nhắn này');
    if (pinned) db.run('UPDATE chat_messages SET pinned_at = ?, pinned_by = ? WHERE id = ?', now(), user.id, m.id);
    else db.run('UPDATE chat_messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ?', m.id);
    const msg = getMessage(m.id);
    notify.emit(memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: msg });
    return msg;
  }

  function pinnedMessages(user, cid) {
    loadForMember(user, cid);
    return serialize(db.all(`${MSG_SELECT} WHERE m.conversation_id = ? AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL
                             ORDER BY m.pinned_at DESC LIMIT 100`, cid), user.id);
  }

  function conversationFiles(user, cid) {
    loadForMember(user, cid);
    return db.all(`SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name, m.id AS message_id
                   FROM chat_messages m JOIN files f ON f.entity = 'chat_message' AND f.entity_id = m.id AND f.deleted_at IS NULL
                   LEFT JOIN users u ON u.id = f.uploaded_by
                   WHERE m.conversation_id = ? AND m.recalled_at IS NULL AND m.deleted_at IS NULL ORDER BY f.id DESC LIMIT 300`, cid);
  }

  // ------------------------------------------------------------------ Đã đọc / chưa đọc
  function markRead(user, cid, upTo) {
    const { c, mb } = loadForMember(user, cid);
    const last = c.last_message_id || 0;
    const target = upTo ? Math.min(Number(upTo) || 0, last) : last;
    let lastRead = mb.last_read_id;
    if (target > mb.last_read_id) {
      db.run('UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', target, now(), cid, user.id);
      lastRead = target;
      const members = memberIds(cid);
      notify.emit(members.length > READ_EVENT_LIMIT ? [user.id] : members, 'chat', 'read',
        { conversation_id: cid, user_id: user.id, last_read_id: target });
    }
    // Đọc hội thoại thì các thông báo chuông của hội thoại đó coi như đã xem
    const cleared = lastRead >= last
      ? db.run(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND entity = 'chat_conversation' AND entity_id = ? AND is_read = 0`, user.id, cid).changes
      : 0;
    return { last_read_id: lastRead, notifications_cleared: cleared };
  }

  const UNREAD_COND = `m.kind IN ('text','bot','poll') AND m.recalled_at IS NULL AND m.deleted_at IS NULL AND m.thread_root_id IS NULL
    AND (m.user_id IS NULL OR m.user_id <> mb.user_id)`;
  /** Tổng tin chưa đọc (không tính hội thoại đã tắt thông báo) và số hội thoại có tin chưa đọc. */
  function unreadSummary(userId) {
    const r = db.get(`SELECT COUNT(*) AS n, COUNT(DISTINCT mb.conversation_id) AS convs
                      FROM chat_members mb
                      JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL
                      JOIN chat_messages m ON m.conversation_id = mb.conversation_id AND m.id > mb.last_read_id
                      WHERE mb.user_id = ? AND mb.muted = 0 AND ${UNREAD_COND}`, userId);
    return { unread: r ? r.n : 0, conversations: r ? r.convs : 0 };
  }

  // ------------------------------------------------------------------ Danh sách & chi tiết hội thoại
  function partnersOf(cids, viewerId) {
    if (!cids.length) return new Map();
    const rows = db.all(`SELECT m.conversation_id, u.id, u.username, u.full_name, u.avatar_color, u.title, u.status, d.name AS department_name
                         FROM chat_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id
                         WHERE m.conversation_id IN (SELECT value FROM json_each(?)) AND m.user_id <> ?`, JSON.stringify(cids), viewerId);
    return new Map(rows.map(({ conversation_id, ...u }) => [conversation_id, { ...u, online: notify.isOnline(u.id) }]));
  }

  function listConversations(user) {
    syncAll({ force: false });
    syncForUser(user);
    const rows = db.all(`SELECT c.id, c.kind, c.name, c.description, c.color, c.department_id, c.auto_scope, c.admin_only_post,
        c.last_message_id, c.last_message_at, c.created_at, c.created_by,
        mb.role AS my_role, mb.pinned, mb.muted, mb.last_read_id,
        lm.user_id AS lm_user_id, lm.kind AS lm_kind, substr(lm.body, 1, 160) AS lm_body, lm.recalled_at AS lm_recalled, lm.has_files AS lm_files,
        lm.created_at AS lm_at, COALESCE(lu.full_name, lm.bot_name) AS lm_user_name,
        (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id AND m.id > mb.last_read_id AND ${UNREAD_COND}) AS unread,
        EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = c.id AND m.id > mb.last_read_id AND ${UNREAD_COND}
                AND m.mentions LIKE '%,' || mb.user_id || ',%') AS mention,
        (SELECT COUNT(*) FROM chat_members x WHERE x.conversation_id = c.id) AS member_count
      FROM chat_members mb
      JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL
      LEFT JOIN chat_messages lm ON lm.id = c.last_message_id
      LEFT JOIN users lu ON lu.id = lm.user_id
      WHERE mb.user_id = ? AND (c.kind <> 'direct' OR c.last_message_id IS NOT NULL OR c.created_by = mb.user_id)
      ORDER BY mb.pinned DESC, COALESCE(c.last_message_at, c.created_at) DESC, c.id`, user.id);
    const partners = partnersOf(rows.filter((r) => r.kind === 'direct').map((r) => r.id), user.id);
    return rows.map((r) => ({
      id: r.id, kind: r.kind, name: r.kind === 'direct' ? ((partners.get(r.id) || {}).full_name || 'Hội thoại cá nhân') : r.name,
      description: r.description, color: r.color, department_id: r.department_id, auto_scope: r.auto_scope,
      admin_only_post: !!r.admin_only_post, my_role: r.my_role, pinned: !!r.pinned, muted: !!r.muted,
      last_read_id: r.last_read_id, last_message_id: r.last_message_id, last_message_at: r.last_message_at || r.created_at,
      unread: r.unread, mention: !!r.mention, member_count: r.member_count,
      partner: r.kind === 'direct' ? partners.get(r.id) || null : null,
      last_message: r.last_message_id ? {
        id: r.last_message_id, user_id: r.lm_user_id, user_name: r.lm_user_name, kind: r.lm_kind,
        body: r.lm_recalled ? null : r.lm_body, recalled: !!r.lm_recalled, has_files: !!r.lm_files, created_at: r.lm_at,
      } : null,
    }));
  }

  function detail(user, cid) {
    const c = getConv(cid);
    if (!c) throw notFound('Không tìm thấy hội thoại');
    const mb = membership(cid, user.id);
    if (!mb && !(c.kind === 'group' && canManageAll(user))) throw forbidden('Bạn không phải thành viên của hội thoại này');
    const members = db.all(`SELECT m.user_id, m.role, m.source, m.last_read_id, m.joined_at, u.username, u.full_name, u.avatar_color, u.title, u.status,
                              d.name AS department_name
                            FROM chat_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id
                            WHERE m.conversation_id = ? ORDER BY CASE m.role WHEN 'admin' THEN 0 ELSE 1 END, u.sort_order, u.full_name`, cid)
      .map((m) => ({ ...m, online: notify.isOnline(m.user_id) }));
    const manage = c.kind === 'group' && ((mb && mb.role === 'admin') || canManageAll(user));
    // Thêm thành viên: ở kênh riêng tư chat.manage_all không đủ (xem isPrivate)
    const manageMembers = mayChannelAdmin(c, mb, user);
    const partner = c.kind === 'direct' ? members.find((m) => m.user_id !== user.id) || null : null;
    const dept = c.department_id ? db.get('SELECT name FROM departments WHERE id = ?', c.department_id) : null;
    return {
      id: c.id, kind: c.kind, name: c.kind === 'direct' ? (partner ? partner.full_name : 'Hội thoại cá nhân') : c.name,
      description: c.description, color: c.color, department_id: c.department_id, department_name: dept ? dept.name : null,
      auto_scope: c.auto_scope, auto_scope_label: c.auto_scope ? AUTO_SCOPES[c.auto_scope] : null,
      auto_roles: c.auto_roles ? c.auto_roles.split(',') : [], include_subdepts: !!c.include_subdepts,
      admin_only_post: !!c.admin_only_post, created_by: c.created_by, created_by_name: c.created_by ? userName(c.created_by) : null,
      created_at: c.created_at, last_message_id: c.last_message_id || 0,
      is_member: !!mb, my_role: mb ? mb.role : null, my_source: mb ? mb.source : null, is_bot: c.kind === 'bot',
      pinned: mb ? !!mb.pinned : false, muted: mb ? !!mb.muted : false, last_read_id: mb ? mb.last_read_id : 0,
      partner, members, member_count: members.length,
      pinned_count: mb ? db.value('SELECT COUNT(*) FROM chat_messages WHERE conversation_id = ? AND pinned_at IS NOT NULL AND deleted_at IS NULL', cid) : 0,
      edit_window_hours: editWindowHours(),
      perms: {
        post: canPost(c, mb), manage,
        add_members: c.kind === 'group' && (manageMembers || (!!mb && !c.auto_scope && !c.admin_only_post)),
        leave: c.kind === 'group' && !!mb && mb.source === 'manual',
        pin: canPost(c, mb), delete: manage,
        // `webhook`: bay dung luat cua `loadForChannelAdmin` — tuyen webhook van kiem lai y het.
        webhook: manageMembers,
      },
    };
  }

  // ------------------------------------------------------------------ Tạo hội thoại
  function getOrCreateDirect(user, otherId) {
    otherId = Number(otherId);
    if (!Number.isInteger(otherId) || otherId <= 0) throw badRequest('Chưa chọn người nhận');
    if (otherId === user.id) throw badRequest('Không thể nhắn tin cho chính mình');
    const other = db.get('SELECT id, status FROM users WHERE id = ? AND deleted_at IS NULL', otherId);
    if (!other || other.status !== 'active') throw notFound('Người nhận không tồn tại hoặc đã ngừng hoạt động');
    const key = [user.id, otherId].sort((a, b) => a - b).join(':');
    const found = db.get('SELECT id FROM chat_conversations WHERE direct_key = ?', key);
    if (found) return { id: found.id, created: false };
    const t = now();
    const id = db.tx(() => {
      const cid = db.insert('chat_conversations', { kind: 'direct', direct_key: key, created_by: user.id, created_at: t, updated_at: t });
      for (const uid of [user.id, otherId]) {
        db.run(`INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)`, cid, uid, t);
      }
      return cid;
    });
    return { id, created: true };
  }

  /** Kiểm tra & chuẩn hóa cấu hình thành viên tự động. */
  function normAuto(user, data, current = {}) {
    const scope = data.auto_scope !== undefined ? (data.auto_scope || null) : current.auto_scope || null;
    if (scope && !AUTO_SCOPES[scope]) throw badRequest('Kiểu thành viên tự động không hợp lệ');
    const out = { auto_scope: scope, department_id: null, include_subdepts: 1, auto_roles: null };
    if (scope === 'dept') {
      const deptId = Number(data.department_id !== undefined ? data.department_id : current.department_id);
      const d = Number.isInteger(deptId) ? db.get('SELECT id FROM departments WHERE id = ? AND deleted_at IS NULL', deptId) : null;
      if (!d) throw badRequest('Chưa chọn phòng ban cho kênh');
      out.department_id = d.id;
      out.include_subdepts = (data.include_subdepts !== undefined ? data.include_subdepts : (current.include_subdepts ?? 1)) ? 1 : 0;
    } else if (scope === 'roles') {
      const roles = (data.auto_roles !== undefined ? data.auto_roles : String(current.auto_roles || '').split(','));
      const list = (Array.isArray(roles) ? roles : String(roles).split(',')).map((s) => String(s).trim()).filter(Boolean);
      const valid = list.filter((code) => db.get('SELECT 1 FROM roles WHERE code = ?', code));
      if (!valid.length) throw badRequest('Chưa chọn vai trò cho kênh');
      out.auto_roles = [...new Set(valid)].join(',');
    } else if (data.department_id !== undefined && data.department_id) {
      // Kênh gắn phòng ban nhưng không tự đồng bộ (chỉ để hiển thị) — vẫn lưu
      const d = db.get('SELECT id FROM departments WHERE id = ? AND deleted_at IS NULL', Number(data.department_id));
      out.department_id = d ? d.id : null;
    }
    // Quyền: toàn cơ quan / theo vai trò → chat.manage_all; theo phòng → manage_all hoặc người quản lý phòng đó
    const changed = out.auto_scope !== (current.auto_scope || null) || out.department_id !== (current.department_id || null)
      || (out.auto_roles || null) !== (current.auto_roles || null) || out.include_subdepts !== (current.include_subdepts ?? 1);
    if (out.auto_scope && changed && !canManageAll(user)) {
      if (out.auto_scope !== 'dept' || !(user.managedDeptIds || []).includes(out.department_id)) {
        throw forbidden(out.auto_scope === 'dept'
          ? 'Chỉ quản trị hệ thống hoặc người quản lý phòng ban mới tạo được kênh tự đồng bộ theo phòng đó'
          : 'Chỉ quản trị hệ thống mới tạo được kênh toàn cơ quan hoặc theo vai trò');
      }
    }
    // Kênh riêng tư đang có: đổi phạm vi thành viên tự động sẽ kéo người mới vào đọc toàn bộ lịch sử →
    // chỉ quản trị kênh đang là thành viên mới được đổi (chat.manage_all không đủ).
    if (out.auto_scope && changed && current.id && isPrivate(current) && !isChannelAdmin(membership(current.id, user.id))) {
      throw forbidden('Chỉ quản trị kênh mới đổi được thành viên tự động của kênh này');
    }
    return out;
  }

  function validColor(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : null; }

  function activeUserIds(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!list.length) return [];
    return db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`, JSON.stringify(list)).map((r) => r.id);
  }
  const namesOf = (ids) => (ids.length ? db.all('SELECT full_name FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY full_name', JSON.stringify(ids)).map((r) => r.full_name) : []);
  const listNames = (ids, max = 5) => { const n = namesOf(ids); return n.length > max ? `${n.slice(0, max).join(', ')} và ${n.length - max} người khác` : n.join(', '); };

  function createGroup(req, data) {
    const user = req.user;
    const name = String(data.name || '').trim();
    if (!name) throw badRequest('Tên nhóm/kênh là bắt buộc');
    if (name.length > 150) throw badRequest('Tên nhóm/kênh tối đa 150 ký tự');
    const description = String(data.description || '').trim().slice(0, 1000) || null;
    const auto = normAuto(user, data);
    const t = now();
    const color = validColor(data.color) || COLORS[Math.floor(Math.random() * COLORS.length)];
    const extra = activeUserIds(data.member_ids).filter((id) => id !== user.id);
    const cid = db.tx(() => {
      const id = db.insert('chat_conversations', {
        kind: 'group', name, description, color, ...auto, admin_only_post: data.admin_only_post ? 1 : 0,
        created_by: user.id, created_at: t, updated_at: t,
      });
      db.run(`INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'admin', 'manual', 0, ?)`, id, user.id, t);
      for (const uid of extra) {
        db.run(`INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)`, id, uid, t);
      }
      const sys = postSystem(id, `${user.full_name} đã tạo ${auto.auto_scope ? 'kênh' : 'nhóm'} “${name}”`, { emit: false });
      syncAuto(getConv(id), { emit: false });
      db.run('UPDATE chat_members SET last_read_id = ? WHERE conversation_id = ?', sys, id);
      return id;
    });
    const members = memberIds(cid);
    ctx.audit.log(req, 'chat.channel.create', 'chat_conversation', cid, `Tạo ${auto.auto_scope ? 'kênh' : 'nhóm'} tin nhắn: ${name}`,
      { members: members.length, auto_scope: auto.auto_scope, department_id: auto.department_id, auto_roles: auto.auto_roles, admin_only_post: !!data.admin_only_post });
    notify.emit(members, 'chat', 'conversation.update', { conversation_id: cid });
    return cid;
  }

  function updateGroup(req, cid, data) {
    const user = req.user;
    const { c } = loadForManage(user, cid);
    const patch = {};
    const changes = [];
    if (data.name !== undefined) {
      const name = String(data.name || '').trim();
      if (!name) throw badRequest('Tên nhóm/kênh là bắt buộc');
      if (name.length > 150) throw badRequest('Tên nhóm/kênh tối đa 150 ký tự');
      if (name !== c.name) { patch.name = name; changes.push(`tên “${c.name}” → “${name}”`); }
    }
    if (data.description !== undefined) { patch.description = String(data.description || '').trim().slice(0, 1000) || null; if (patch.description !== c.description) changes.push('mô tả'); }
    if (data.color !== undefined && validColor(data.color)) patch.color = validColor(data.color);
    if (data.admin_only_post !== undefined) {
      patch.admin_only_post = data.admin_only_post ? 1 : 0;
      if (patch.admin_only_post !== c.admin_only_post) changes.push(patch.admin_only_post ? 'bật “chỉ quản trị đăng”' : 'tắt “chỉ quản trị đăng”');
    }
    if (['auto_scope', 'department_id', 'include_subdepts', 'auto_roles'].some((k) => data[k] !== undefined)) {
      const auto = normAuto(user, data, c);
      Object.assign(patch, auto);
      if (auto.auto_scope !== c.auto_scope || auto.department_id !== c.department_id || auto.auto_roles !== c.auto_roles) changes.push('thành viên tự động');
    }
    const t = now();
    const before = memberIds(cid);
    db.tx(() => {
      db.update('chat_conversations', cid, { ...patch, updated_at: t });
      if (patch.auto_scope !== undefined && patch.auto_scope !== c.auto_scope) {
        // Đổi/bỏ chế độ tự động: thành viên tự động cũ chuyển theo chế độ mới (bỏ tự động → giữ lại dạng thủ công)
        db.run(`UPDATE chat_members SET source = ? WHERE conversation_id = ? AND source <> 'manual'`, patch.auto_scope || 'manual', cid);
      }
      if (patch.name) postSystem(cid, `${user.full_name} đã đổi tên thành “${patch.name}”`, { emit: false });
      syncAuto(getConv(cid), { emit: false });
    });
    const after = memberIds(cid);
    if (changes.length) ctx.audit.log(req, 'chat.channel.update', 'chat_conversation', cid, `Cập nhật kênh tin nhắn ${patch.name || c.name}: ${changes.join('; ')}`.slice(0, 480));
    notify.emit(after, 'chat', 'conversation.update', { conversation_id: cid });
    notify.emit(before.filter((id) => !after.includes(id)), 'chat', 'conversation.removed', { conversation_id: cid });
    if (patch.name) emitLast(cid);
    return detail(user, cid);
  }

  function addMembers(req, cid, ids) {
    const user = req.user;
    const c = getConv(cid);
    if (!c) throw notFound('Không tìm thấy hội thoại');
    if (c.kind !== 'group') throw badRequest('Không thể thêm thành viên vào hội thoại cá nhân — hãy tạo nhóm mới');
    const mb = membership(cid, user.id);
    // Kênh riêng tư: chat.manage_all KHÔNG đủ — người ngoài kênh không được tự thêm mình/người khác vào để đọc lịch sử
    const manage = isChannelAdmin(mb) || (!isPrivate(c) && canManageAll(user));
    if (!manage && !(mb && !c.auto_scope && !c.admin_only_post)) throw forbidden('Chỉ quản trị kênh mới thêm được thành viên');
    const add = activeUserIds(ids).filter((id) => !membership(cid, id));
    if (!add.length) throw badRequest('Không có thành viên mới để thêm');
    const t = now();
    db.tx(() => {
      for (const uid of add) {
        db.run(`INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', ?, ?)`,
          cid, uid, c.last_message_id || 0, t);
      }
      const sys = postSystem(cid, `${user.full_name} đã thêm ${listNames(add)} vào nhóm`, { emit: false });
      db.run('UPDATE chat_members SET last_read_id = ? WHERE conversation_id = ? AND user_id IN (SELECT value FROM json_each(?))', sys, cid, JSON.stringify(add));
    });
    ctx.audit.log(req, 'chat.member.add', 'chat_conversation', cid, `Thêm ${add.length} thành viên vào ${c.name}: ${listNames(add, 10)}`.slice(0, 480), { user_ids: add });
    const all = memberIds(cid);
    notify.emit(all, 'chat', 'conversation.update', { conversation_id: cid });
    emitLast(cid);
    return detail(user, cid);
  }

  function emitLast(cid) {
    const c = getConv(cid);
    if (c && c.last_message_id) notify.emit(memberIds(cid), 'chat', 'message.new', { conversation_id: cid, kind: c.kind, message: getMessage(c.last_message_id) });
  }

  function removeMember(req, cid, uid) {
    const user = req.user;
    if (uid === user.id) return leave(req, cid);
    const { c } = loadForManage(user, cid);
    const target = membership(cid, uid);
    if (!target) throw notFound('Người này không phải thành viên');
    if (target.source !== 'manual') {
      throw badRequest(`Thành viên được đồng bộ tự động (${AUTO_SCOPES[target.source] || target.source}) — điều chỉnh phạm vi kênh hoặc phòng ban của người đó`);
    }
    db.tx(() => {
      db.run('DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?', cid, uid);
      if (target.role === 'admin') ensureAdmin(cid);
      postSystem(cid, `${user.full_name} đã mời ${userName(uid)} ra khỏi nhóm`, { emit: false });
    });
    ctx.audit.log(req, 'chat.member.remove', 'chat_conversation', cid, `Xóa thành viên ${userName(uid)} khỏi ${c.name}`, { user_id: uid });
    notify.emit([uid], 'chat', 'conversation.removed', { conversation_id: cid });
    notify.emit(memberIds(cid), 'chat', 'conversation.update', { conversation_id: cid });
    emitLast(cid);
    return { ok: true };
  }

  function leave(req, cid) {
    const user = req.user;
    const { c, mb } = loadForMember(user, cid);
    if (c.kind !== 'group') throw badRequest('Không thể rời hội thoại cá nhân');
    if (mb.source !== 'manual') throw badRequest('Bạn là thành viên tự động của kênh này (theo cơ quan/phòng ban/vai trò) nên không thể rời — có thể tắt thông báo');
    let deleted = false;
    db.tx(() => {
      db.run('DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?', cid, user.id);
      if (!memberIds(cid).length) {
        db.run('UPDATE chat_conversations SET deleted_at = ?, updated_at = ? WHERE id = ?', now(), now(), cid);
        deleted = true;
      } else {
        if (mb.role === 'admin') ensureAdmin(cid);
        postSystem(cid, `${user.full_name} đã rời nhóm`, { emit: false });
      }
    });
    ctx.audit.log(req, 'chat.member.leave', 'chat_conversation', cid, `${user.full_name} rời ${c.name}${deleted ? ' (nhóm không còn thành viên — đã xóa)' : ''}`);
    notify.emit([user.id], 'chat', 'conversation.removed', { conversation_id: cid });
    if (!deleted) { notify.emit(memberIds(cid), 'chat', 'conversation.update', { conversation_id: cid }); emitLast(cid); }
    return { ok: true };
  }

  function setRole(req, cid, uid, role) {
    const user = req.user;
    if (!['admin', 'member'].includes(role)) throw badRequest('Vai trò không hợp lệ');
    const { c } = loadForManage(user, cid);
    const target = membership(cid, uid);
    if (!target) throw notFound('Người này không phải thành viên');
    if (target.role === role) return detail(user, cid);
    if (role === 'member') {
      const admins = db.value(`SELECT COUNT(*) FROM chat_members WHERE conversation_id = ? AND role = 'admin'`, cid);
      if (admins <= 1 && !canManageAll(user)) throw badRequest('Kênh cần ít nhất một quản trị — hãy chỉ định người khác trước');
    }
    db.tx(() => {
      db.run('UPDATE chat_members SET role = ? WHERE conversation_id = ? AND user_id = ?', role, cid, uid);
      postSystem(cid, role === 'admin' ? `${user.full_name} đã chỉ định ${userName(uid)} làm quản trị kênh` : `${user.full_name} đã bỏ quyền quản trị kênh của ${userName(uid)}`, { emit: false });
    });
    ctx.audit.log(req, 'chat.member.role', 'chat_conversation', cid, `${role === 'admin' ? 'Chỉ định' : 'Bỏ'} quản trị kênh ${c.name}: ${userName(uid)}`, { user_id: uid, role });
    notify.emit(memberIds(cid), 'chat', 'conversation.update', { conversation_id: cid });
    emitLast(cid);
    return detail(user, cid);
  }

  function deleteGroup(req, cid) {
    const user = req.user;
    const { c } = loadForManage(user, cid);
    const members = memberIds(cid);
    db.run('UPDATE chat_conversations SET deleted_at = ?, updated_at = ? WHERE id = ?', now(), now(), cid);
    ctx.audit.log(req, 'chat.channel.delete', 'chat_conversation', cid, `Xóa kênh tin nhắn: ${c.name}`, { members: members.length });
    notify.emit(members, 'chat', 'conversation.removed', { conversation_id: cid });
    return { ok: true };
  }

  function setMemberFlag(user, cid, field, value) {
    loadForMember(user, cid);
    db.run(`UPDATE chat_members SET ${field === 'muted' ? 'muted' : 'pinned'} = ? WHERE conversation_id = ? AND user_id = ?`, value ? 1 : 0, cid, user.id);
    notify.emit([user.id], 'chat', 'conversation.update', { conversation_id: cid });
    return { ok: true };
  }

  function typing(user, cid) {
    const { c } = loadForMember(user, cid);
    const key = `${user.id}:${cid}`;
    const last = typingSeen.get(key) || 0;
    if (Date.now() - last < 1500) return { ok: true };
    typingSeen.set(key, Date.now());
    if (typingSeen.size > 5000) typingSeen.clear();
    notify.emit(memberIds(cid).filter((id) => id !== user.id), 'chat', 'typing',
      { conversation_id: c.id, user_id: user.id, full_name: user.full_name });
    return { ok: true };
  }

  // ------------------------------------------------------------------ Tìm kiếm
  function searchMessages(user, q, { conversationId = null, limit = 50 } = {}) {
    const term = unaccent(String(q || '').trim());
    if (term.length < 2) return [];
    if (conversationId) loadForMember(user, conversationId);
    const rows = db.all(`SELECT m.id, m.conversation_id, m.user_id, substr(m.body, 1, 400) AS body, m.created_at, u.full_name AS user_name,
                           u.avatar_color, c.kind, c.name, m.bot_name, m.thread_root_id
                         FROM chat_messages m
                         JOIN chat_members mb ON mb.conversation_id = m.conversation_id AND mb.user_id = ?
                         JOIN chat_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL
                         LEFT JOIN users u ON u.id = m.user_id
                         WHERE m.kind IN ${MSG_KINDS} AND m.recalled_at IS NULL AND m.deleted_at IS NULL
                           AND m.search_text LIKE ? ESCAPE '\\' ${conversationId ? 'AND m.conversation_id = ?' : ''}
                         ORDER BY m.id DESC LIMIT ?`,
    user.id, `%${escLike(term)}%`, ...(conversationId ? [conversationId] : []), Math.min(200, Number(limit) || 50));
    const partners = partnersOf([...new Set(rows.filter((r) => r.kind === 'direct').map((r) => r.conversation_id))], user.id);
    return rows.map((r) => ({
      ...r, user_name: r.user_name || r.bot_name || null, conversation_name: r.kind === 'direct' ? ((partners.get(r.conversation_id) || {}).full_name || 'Hội thoại cá nhân') : r.name,
    }));
  }

  // ------------------------------------------------------------------ Quản trị (chat.manage_all) — không có nội dung tin
  function adminChannels(user) {
    if (!canManageAll(user)) throw forbidden();
    const rows = db.all(`SELECT c.id, c.name, c.description, c.color, c.auto_scope, c.auto_roles, c.department_id, c.admin_only_post,
                           c.created_at, c.last_message_at, c.created_by, cu.full_name AS created_by_name, d.name AS department_name,
                           (SELECT COUNT(*) FROM chat_members x WHERE x.conversation_id = c.id) AS member_count,
                           (SELECT group_concat(u.full_name, ', ') FROM chat_members x JOIN users u ON u.id = x.user_id
                              WHERE x.conversation_id = c.id AND x.role = 'admin') AS admin_names,
                           EXISTS (SELECT 1 FROM chat_members x WHERE x.conversation_id = c.id AND x.user_id = ?) AS is_member
                         FROM chat_conversations c LEFT JOIN users cu ON cu.id = c.created_by LEFT JOIN departments d ON d.id = c.department_id
                         WHERE c.kind = 'group' AND c.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE`, user.id);
    const directCount = db.value(`SELECT COUNT(*) FROM chat_conversations WHERE kind = 'direct' AND deleted_at IS NULL AND last_message_id IS NOT NULL`);
    return {
      items: rows.map((r) => ({ ...r, admin_only_post: !!r.admin_only_post, is_member: !!r.is_member, auto_scope_label: r.auto_scope ? AUTO_SCOPES[r.auto_scope] : null })),
      direct_count: directCount,
    };
  }

  const canViewMessage = (user, mid) => {
    const m = db.get('SELECT conversation_id FROM chat_messages WHERE id = ?', mid);
    return !!m && !!getConv(m.conversation_id) && !!membership(m.conversation_id, user.id);
  };

  return {
    PERM, REACTIONS, COLORS, AUTO_SCOPES,
    getConv, membership, memberIds, titleFor, canViewMessage, isMember: (user, cid) => !!getConv(cid) && !!membership(cid, user.id),
    syncAuto, syncAll, syncForUser, postSystem, ensureAdmin,
    listConversations, detail, listMessages, getMessage, sendMessage, editMessage, recallMessage, toggleReaction, pinMessage,
    serialize, threadMessages, notifyAfterSend, loadForMember, loadForManage, loadForChannelAdmin, canPost, cleanBody, snippet, MSG_SELECT,
    pinnedMessages, conversationFiles, markRead, unreadSummary, getOrCreateDirect, createGroup, updateGroup, addMembers,
    removeMember, leave, setRole, deleteGroup, setMemberFlag, typing, searchMessages, adminChannels,
    HttpError,
  };
}

module.exports = { makeService, PERM, REACTIONS, COLORS, AUTO_SCOPES };
