'use strict';
/**
 * Mở rộng TIN NHẮN (đợt 3):
 *  - Webhook đầu vào cho từng kênh: đường dẫn bí mật kèm mã (chỉ lưu mã băm); hệ thống ngoài POST văn bản, "bot" đăng vào kênh.
 *    Công khai tại /api/public/chat/hook/:id/:token — giới hạn tần suất, giới hạn độ dài, chỉ nhận văn bản (làm sạch thẻ HTML,
 *    ký tự điều khiển). Quản trị kênh tạo, thu hồi.
 *  - Tạo công việc từ một tin nhắn (dịch vụ tasksService, liên kết ngược source_type = 'chat_message'); ghi liên kết đề xuất
 *    đã lập từ tin nhắn.
 *  - Bình chọn trong kênh; chuyển tiếp tin sang hội thoại khác; lưu tin, mục "Tin đã lưu"; luồng trả lời.
 *  - Bot "Trợ lý điều hành": mỗi sáng ngày làm việc gửi tin nhắn riêng tóm tắt việc đến hạn hôm nay, quá hạn,
 *    đề xuất chờ duyệt, lịch họp hôm nay (chỉ số liệu của chính người nhận, đọc chỉ đọc; không chép nội dung đề xuất).
 */
const crypto = require('crypto');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, unaccent, HttpError } = require('../../core/http');

const HOOK_MAX = 4000;
const POLL_MAX_OPTIONS = 20;
const ASSISTANT_NAME = 'Trợ lý điều hành';
const ASSIST_DEF = { enabled: true, time: '07:30', until: '11:30', skip_empty: true, roles: ['director', 'manager'] };
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Migration 002 (thêm cột có kiểm tra để chạy an toàn trên CSDL đang dùng). */
function migrate002(db) {
  const have = new Set(db.all('PRAGMA table_info(chat_messages)').map((c) => c.name));
  for (const [col, def] of [['thread_root_id', 'INTEGER'], ['thread_count', 'INTEGER NOT NULL DEFAULT 0'], ['thread_last_at', 'TEXT'], ['bot_name', 'TEXT'],
    ['forwarded_from_id', 'INTEGER'], ['forwarded_from_name', 'TEXT'], ['meta', 'TEXT']]) {
    if (!have.has(col)) db.exec(`ALTER TABLE chat_messages ADD COLUMN ${col} ${def}`);
  }
  db.exec(`
CREATE INDEX IF NOT EXISTS idx_chat_msg_thread ON chat_messages(thread_root_id) WHERE thread_root_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS chat_webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL, token_hint TEXT,
  created_by INTEGER, created_at TEXT, revoked_at TEXT, revoked_by INTEGER, last_used_at TEXT, use_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_chat_webhooks_conv ON chat_webhooks(conversation_id);
CREATE TABLE IF NOT EXISTS chat_polls (
  message_id INTEGER PRIMARY KEY, multi INTEGER NOT NULL DEFAULT 0, anonymous INTEGER NOT NULL DEFAULT 0, deadline TEXT,
  closed_at TEXT, closed_by INTEGER, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS chat_poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, label TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_chat_poll_opt ON chat_poll_options(message_id);
CREATE TABLE IF NOT EXISTS chat_poll_votes (
  message_id INTEGER NOT NULL, option_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (message_id, option_id, user_id));
CREATE TABLE IF NOT EXISTS chat_saved (user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (user_id, message_id));
CREATE TABLE IF NOT EXISTS chat_msg_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_msg_links ON chat_msg_links(message_id);
CREATE TABLE IF NOT EXISTS chat_assistant_prefs (user_id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS chat_assistant_log (
  user_id INTEGER NOT NULL, day TEXT NOT NULL, conversation_id INTEGER, message_id INTEGER, created_at TEXT, PRIMARY KEY (user_id, day));
`);
}

/** Làm sạch văn bản nhận từ webhook: chỉ chữ thuần — bỏ thẻ HTML (kể cả nội dung script/style), ký tự điều khiển, ký tự đảo hướng. */
function cleanHookText(input) {
  let t = String(input).replace(/\r\n?/g, '\n');
  t = t.replace(/<(script|style|iframe|object|embed|svg|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-zA-Z][^>]*>/g, '');
  // eslint-disable-next-line no-control-regex
  t = t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, '');
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  return t;
}

function makeExtra(ctx, svc, { PERM }) {
  const { db, notify, rbac, settings } = ctx;
  const hasTable = (t) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, t);
  const assistCfg = () => ({ ...ASSIST_DEF, ...(settings.get('chat.assistant', {}) || {}) });

  // ================================================================ ĐĂNG TIN CỦA BOT
  function postBot(cid, { body, botName, meta = null }) {
    const t = now();
    const id = db.tx(() => {
      const mid = db.insert('chat_messages', {
        conversation_id: cid, user_id: null, kind: 'bot', bot_name: String(botName || 'Ứng dụng').slice(0, 80), body,
        search_text: unaccent(body) || null, meta: meta ? JSON.stringify(meta) : null, has_files: 0, created_at: t,
      });
      db.run('UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?', mid, t, t, cid);
      return mid;
    });
    const c = svc.getConv(cid);
    notify.emit(svc.memberIds(cid), 'chat', 'message.new', { conversation_id: cid, kind: c ? c.kind : 'group', name: c ? c.name : null, message: svc.getMessage(id) });
    return id;
  }

  // ================================================================ TRỢ LÝ ĐIỀU HÀNH
  function defaultEnabled(uid) {
    const u = db.get('SELECT is_manager, username FROM users WHERE id = ?', uid);
    if (!u || String(u.username).toLowerCase() === 'admin') return false;
    const roles = db.all('SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', uid).map((r) => r.code);
    return !!u.is_manager || roles.some((r) => assistCfg().roles.includes(r));
  }
  function assistantEnabled(uid) {
    const p = db.get('SELECT enabled FROM chat_assistant_prefs WHERE user_id = ?', uid);
    return p ? !!p.enabled : defaultEnabled(uid);
  }
  function botConversation(uid) {
    const key = `assistant:${uid}`;
    const found = db.get('SELECT id FROM chat_conversations WHERE direct_key = ? AND deleted_at IS NULL', key);
    if (found) return found.id;
    const t = now();
    return db.tx(() => {
      const cid = db.insert('chat_conversations', {
        kind: 'bot', name: ASSISTANT_NAME, description: 'Bản tin điều hành mỗi sáng ngày làm việc: việc đến hạn, quá hạn, đề xuất chờ duyệt, lịch họp hôm nay',
        color: '#0E7490', direct_key: key, created_by: null, created_at: t, updated_at: t,
      });
      db.run(`INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)`, cid, uid, t);
      return cid;
    });
  }
  const hhmm = (s) => String(s || '').slice(11, 16);
  const dmy = (s) => `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}`;
  /** Số liệu bản tin của một người (chỉ dữ liệu của chính họ; đọc chỉ đọc). */
  function digest(uid) {
    const td = today(); const n = now();
    const sections = [];
    if (hasTable('tasks') && ctx.modules.some((m) => m.id === 'tasks')) {
      try {
        const dueToday = db.all(`SELECT id, title, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')
                                 AND substr(due_date, 1, 10) = ? ORDER BY due_date, id`, uid, td);
        const overdue = db.all(`SELECT id, title, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')
                                AND due_date IS NOT NULL AND substr(due_date, 1, 10) < ? ORDER BY due_date, id`, uid, td);
        const toApprove = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status = 'review'`, uid, uid) || 0;
        sections.push({
          key: 'due_today', title: 'Việc đến hạn hôm nay', count: dueToday.length, link: '/tasks?scope=mine',
          items: dueToday.slice(0, 6).map((t) => ({ text: t.title, sub: `Hạn ${hhmm(t.due_date)}`, link: `/tasks/${t.id}` })),
        });
        sections.push({
          key: 'overdue', title: 'Việc quá hạn', count: overdue.length, link: '/tasks?scope=mine&overdue=1', tone: overdue.length ? 'red' : null,
          items: overdue.slice(0, 6).map((t) => ({ text: t.title, sub: `Hạn ${dmy(t.due_date)}`, link: `/tasks/${t.id}` })),
        });
        if (toApprove) sections.push({ key: 'task_review', title: 'Kết quả công việc chờ bạn duyệt', count: toApprove, link: '/tasks?scope=assigned&status=review', items: [] });
      } catch (e) { console.error('[chat] trợ lý, công việc:', e.message); }
    }
    if (hasTable('req_requests') && ctx.modules.some((m) => m.id === 'requests')) {
      try {
        const rs = ctx.requestsService;
        const ps = rs && typeof rs.principalsOf === 'function' ? rs.principalsOf(uid) : [];
        const who = ps.length ? `(a.user_id = ? OR (r.requester_id <> ? AND a.user_id IN (${ps.map(() => '?').join(',')})))` : 'a.user_id = ?';
        const whoP = ps.length ? [uid, uid, ...ps] : [uid];
        const cnt = db.value(`SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND ${who}
                              JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' WHERE r.deleted_at IS NULL AND r.status = 'pending'`, ...whoP) || 0;
        let late = 0;
        try {
          late = db.value(`SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND ${who}
                           JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' AND s.due_at IS NOT NULL AND s.due_at < ?
                           WHERE r.deleted_at IS NULL AND r.status = 'pending'`, ...whoP, n) || 0;
        } catch (_) { late = 0; }
        // Không liệt kê tiêu đề, nội dung đề xuất (có thể chứa thông tin cá nhân) — chỉ số lượng
        sections.push({ key: 'requests', title: 'Đề xuất chờ bạn duyệt', count: cnt, link: '/requests?scope=todo', note: late ? `${late} đề xuất đã quá hạn xử lý` : null, tone: late ? 'red' : null, items: [] });
      } catch (e) { console.error('[chat] trợ lý, đề xuất:', e.message); }
    }
    if (hasTable('mt_meetings') && hasTable('mt_members') && ctx.modules.some((m) => m.id === 'meetings')) {
      try {
        const rows = db.all(`SELECT m.id, m.title, m.start_at, m.end_at, m.location FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ?
                             WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline'
                             AND substr(m.start_at, 1, 10) <= ? AND substr(m.end_at, 1, 10) >= ? ORDER BY m.start_at`, uid, td, td);
        sections.push({
          key: 'meetings', title: 'Lịch họp hôm nay', count: rows.length, link: '/meetings?tab=mine',
          items: rows.slice(0, 8).map((m) => ({ text: m.title, sub: `${hhmm(m.start_at)}${m.end_at ? ` đến ${hhmm(m.end_at)}` : ''}${m.location ? `, ${m.location}` : ''}`, link: `/meetings/${m.id}` })),
        });
      } catch (e) { console.error('[chat] trợ lý, lịch họp:', e.message); }
    }
    return sections;
  }
  function digestBody(uid, sections) {
    const u = db.get('SELECT full_name FROM users WHERE id = ?', uid) || {};
    const d = new Date();
    const name = String(u.full_name || '').trim().split(/\s+/).slice(-1)[0] || '';
    const lines = [`Chào buổi sáng${name ? ` ${name}` : ''}, bản tin điều hành ${WEEKDAY[d.getDay()].toLowerCase()}, ngày ${dmy(today())}:`];
    for (const s of sections) lines.push(`- ${s.title}: ${s.count}${s.note ? ` (${s.note})` : ''}`);
    if (!sections.some((s) => s.count)) lines.push('Hôm nay bạn không có việc đến hạn, việc quá hạn, đề xuất chờ duyệt hay lịch họp.');
    return lines.join('\n');
  }
  /** Gửi bản tin cho một người. force: gửi cả khi đã gửi hôm nay / không có số liệu (gửi thử). */
  function sendDigest(uid, { force = false } = {}) {
    const day = today();
    if (!force && db.get('SELECT 1 FROM chat_assistant_log WHERE user_id = ? AND day = ?', uid, day)) return null;
    const sections = digest(uid);
    if (!force && assistCfg().skip_empty && !sections.some((s) => s.count)) {
      db.run('INSERT OR IGNORE INTO chat_assistant_log (user_id, day, created_at) VALUES (?, ?, ?)', uid, day, now());
      return null;
    }
    const cid = botConversation(uid);
    const mid = postBot(cid, { body: digestBody(uid, sections), botName: ASSISTANT_NAME, meta: { type: 'digest', date: day, sections } });
    db.run(`INSERT INTO chat_assistant_log (user_id, day, conversation_id, message_id, created_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, day) DO UPDATE SET conversation_id = excluded.conversation_id, message_id = excluded.message_id, created_at = excluded.created_at`,
    uid, day, cid, mid, now());
    return { conversation_id: cid, message_id: mid };
  }
  /** Chạy theo lịch: ngày làm việc, trong khung giờ buổi sáng cấu hình được. */
  function runAssistant({ force = false } = {}) {
    const cfg = assistCfg();
    if (!cfg.enabled && !force) return 0;
    const t = now().slice(11, 16);
    if (!force && (t < cfg.time || t >= cfg.until)) return 0;
    if (!force && !ctx.calendar.isWorkingDay(today())) return 0;
    let n = 0;
    for (const u of db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin'`)) {
      if (!assistantEnabled(u.id)) continue;
      try { if (sendDigest(u.id)) n++; } catch (e) { console.error('[chat] trợ lý điều hành', u.id, e.message); }
    }
    return n;
  }

  // ================================================================ ROUTES (đã đăng nhập)
  function buildRoutes(r) {
    const { audit } = ctx;
    r.param('wid', (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
    const loadMsg = (user, mid) => {
      const m = db.get('SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL', mid);
      if (!m) throw notFound('Không tìm thấy tin nhắn');
      const { c, mb } = svc.loadForMember(user, m.conversation_id);
      return { m, c, mb };
    };

    // ------------------------------------------------------------ Một tin, luồng, định vị
    r.get('/messages/:mid', (req, res) => {
      const { m } = loadMsg(req.user, toInt(req.params.mid));
      res.json(svc.getMessage(m.id, req.user.id));
    });
    r.get('/messages/:mid/locate', (req, res) => {
      const { m } = loadMsg(req.user, toInt(req.params.mid));
      res.json({ conversation_id: m.conversation_id, thread_root_id: m.thread_root_id || null });
    });
    r.get('/messages/:mid/thread', (req, res) => res.json(svc.threadMessages(req.user, toInt(req.params.mid))));

    // ------------------------------------------------------------ Lưu tin
    r.post('/messages/:mid/save', ah(async (req, res) => {
      const { m } = loadMsg(req.user, toInt(req.params.mid));
      if (m.kind === 'system' || m.recalled_at) throw badRequest('Không lưu được tin nhắn này');
      const had = !!db.get('SELECT 1 FROM chat_saved WHERE user_id = ? AND message_id = ?', req.user.id, m.id);
      const want = req.body && req.body.saved !== undefined ? !!req.body.saved : !had;
      if (want && !had) db.run('INSERT INTO chat_saved (user_id, message_id, created_at) VALUES (?, ?, ?)', req.user.id, m.id, now());
      if (!want && had) db.run('DELETE FROM chat_saved WHERE user_id = ? AND message_id = ?', req.user.id, m.id);
      res.json({ saved: want });
    }));
    r.get('/saved', (req, res) => {
      const rows = db.all(`${svc.MSG_SELECT} JOIN chat_saved s ON s.message_id = m.id AND s.user_id = ?
                           JOIN chat_members mb ON mb.conversation_id = m.conversation_id AND mb.user_id = s.user_id
                           JOIN chat_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL
                           WHERE m.deleted_at IS NULL AND m.recalled_at IS NULL ORDER BY s.created_at DESC LIMIT 300`, req.user.id);
      const items = svc.serialize(rows, req.user.id);
      const convs = new Map();
      for (const it of items) {
        if (!convs.has(it.conversation_id)) { const c = svc.getConv(it.conversation_id); convs.set(it.conversation_id, c ? svc.titleFor(c, req.user.id) : ''); }
        it.conversation_name = convs.get(it.conversation_id);
      }
      res.json(items);
    });

    // ------------------------------------------------------------ Chuyển tiếp
    r.post('/messages/:mid/forward', ah(async (req, res) => {
      const user = req.user;
      const { m, c: src } = loadMsg(user, toInt(req.params.mid));
      if (!['text', 'bot', 'poll'].includes(m.kind) || m.recalled_at) throw badRequest('Không chuyển tiếp được tin nhắn này');
      const v = validate(req.body, {
        conversation_ids: { type: 'array', of: 'int', label: 'Hội thoại' }, user_ids: { type: 'array', of: 'int', label: 'Người nhận' },
        note: { type: 'string', max: 1000, label: 'Lời nhắn kèm' },
      });
      const targets = new Set((v.conversation_ids || []).filter((x) => x > 0));
      for (const uid of (v.user_ids || []).filter((x) => x > 0 && x !== user.id)) targets.add(svc.getOrCreateDirect(user, uid).id);
      if (!targets.size) throw badRequest('Chọn hội thoại hoặc người nhận');
      if (targets.size > 20) throw badRequest('Chuyển tiếp tối đa 20 hội thoại mỗi lần');
      const srcName = m.user_id ? (db.value('SELECT full_name FROM users WHERE id = ?', m.user_id) || 'Người dùng') : (m.bot_name || 'Ứng dụng');
      const files = m.has_files ? db.all(`SELECT * FROM files WHERE entity = 'chat_message' AND entity_id = ? AND deleted_at IS NULL`, m.id) : [];
      const baseBody = m.kind === 'poll' ? `[Bình chọn] ${m.body || ''}` : (m.body || '');
      const out = [];
      for (const cid of targets) {
        const { c, mb } = svc.loadForMember(user, cid);
        if (!svc.canPost(c, mb)) throw forbidden(`Bạn không được gửi tin trong “${svc.titleFor(c, user.id)}”`);
        const body = svc.cleanBody(v.note ? `${v.note}\n\n${baseBody}` : baseBody);
        const t = now();
        const id = db.tx(() => {
          const mid = db.insert('chat_messages', {
            conversation_id: cid, user_id: user.id, kind: 'text', body, search_text: unaccent(body) || null, has_files: files.length ? 1 : 0,
            forwarded_from_id: m.id, forwarded_from_name: srcName, created_at: t,
          });
          // Tệp đính kèm: tạo bản ghi tệp mới trỏ cùng nội dung (chat không xóa vật lý tệp khi thu hồi)
          for (const f of files) {
            db.insert('files', { original_name: f.original_name, stored_path: f.stored_path, mime: f.mime, size: f.size, sha256: f.sha256, uploaded_by: user.id, entity: 'chat_message', entity_id: mid, created_at: t });
          }
          db.run('UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?', mid, t, t, cid);
          db.run('UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', mid, t, cid, user.id);
          return mid;
        });
        const msg = svc.getMessage(id);
        const members = svc.memberIds(cid);
        notify.emit(members, 'chat', 'message.new', { conversation_id: cid, kind: c.kind, name: c.kind === 'group' ? c.name : null, message: msg });
        try { svc.notifyAfterSend(user, c, msg, [], members); } catch (e) { console.error('[chat] chuyển tiếp', e.message); }
        out.push({ conversation_id: cid, message_id: id });
      }
      // Nhật ký: chỉ ghi thao tác, không ghi nội dung tin nhắn
      audit.log(req, 'chat.forward', 'chat_conversation', src.id, `Chuyển tiếp một tin nhắn tới ${out.length} hội thoại`, { conversations: out.map((x) => x.conversation_id) });
      res.json({ ok: true, items: out });
    }));

    // ------------------------------------------------------------ Bình chọn trong kênh
    r.post('/conversations/:id/polls', ah(async (req, res) => {
      const user = req.user;
      const { c, mb } = svc.loadForMember(user, toInt(req.params.id));
      if (c.kind !== 'group') throw badRequest('Bình chọn chỉ dùng trong nhóm, kênh');
      if (!svc.canPost(c, mb)) throw forbidden('Chỉ quản trị kênh được tạo bình chọn trong kênh này');
      const v = validate(req.body, {
        question: { type: 'string', required: true, max: 500, label: 'Câu hỏi bình chọn' }, options: { type: 'array', required: true, label: 'Các lựa chọn' },
        multi: { type: 'bool' }, anonymous: { type: 'bool' }, deadline: { type: 'datetime', label: 'Hạn bình chọn' },
      });
      const seen = new Set(); const opts = [];
      for (const o of v.options) {
        const label = String(o ?? '').replace(/\s+/g, ' ').trim();
        if (!label) continue;
        if (label.length > 200) throw badRequest('Mỗi lựa chọn tối đa 200 ký tự');
        if (seen.has(label.toLowerCase())) throw badRequest(`Lựa chọn bị trùng: ${label}`);
        seen.add(label.toLowerCase()); opts.push(label);
      }
      if (opts.length < 2) throw badRequest('Bình chọn cần ít nhất 2 lựa chọn');
      if (opts.length > POLL_MAX_OPTIONS) throw badRequest(`Tối đa ${POLL_MAX_OPTIONS} lựa chọn`);
      const t = now();
      if (v.deadline && v.deadline <= t) throw badRequest('Hạn bình chọn phải sau thời điểm hiện tại');
      const id = db.tx(() => {
        const mid = db.insert('chat_messages', { conversation_id: c.id, user_id: user.id, kind: 'poll', body: v.question, search_text: unaccent(v.question), has_files: 0, created_at: t });
        db.insert('chat_polls', { message_id: mid, multi: v.multi ? 1 : 0, anonymous: v.anonymous ? 1 : 0, deadline: v.deadline || null, created_by: user.id, created_at: t });
        opts.forEach((label, i) => db.insert('chat_poll_options', { message_id: mid, label, sort_order: i }));
        db.run('UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?', mid, t, t, c.id);
        db.run('UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', mid, t, c.id, user.id);
        return mid;
      });
      notify.emit(svc.memberIds(c.id), 'chat', 'message.new', { conversation_id: c.id, kind: c.kind, name: c.name, message: svc.getMessage(id) });
      audit.log(req, 'chat.poll.create', 'chat_conversation', c.id, `Tạo bình chọn trong ${c.name} (${opts.length} lựa chọn)`);
      res.json(svc.getMessage(id, user.id));
    }));
    const loadPoll = (user, mid) => {
      const x = loadMsg(user, mid);
      if (x.m.kind !== 'poll') throw badRequest('Tin nhắn không phải bình chọn');
      const p = db.get('SELECT * FROM chat_polls WHERE message_id = ?', x.m.id);
      if (!p) throw notFound('Không tìm thấy bình chọn');
      return { ...x, p };
    };
    r.post('/messages/:mid/vote', ah(async (req, res) => {
      const { m, c, p } = loadPoll(req.user, toInt(req.params.mid));
      const t = now();
      if (p.closed_at || (p.deadline && p.deadline <= t)) throw badRequest('Bình chọn đã kết thúc');
      const body = req.body || {};
      const ids = [...new Set((Array.isArray(body.option_ids) ? body.option_ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      const valid = new Set(db.all('SELECT id FROM chat_poll_options WHERE message_id = ?', m.id).map((o) => o.id));
      if (ids.some((x) => !valid.has(x))) throw badRequest('Lựa chọn không thuộc bình chọn này');
      if (!p.multi && ids.length > 1) throw badRequest('Bình chọn này chỉ được chọn một lựa chọn');
      db.tx(() => {
        db.run('DELETE FROM chat_poll_votes WHERE message_id = ? AND user_id = ?', m.id, req.user.id);
        for (const oid of ids) db.run('INSERT INTO chat_poll_votes (message_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)', m.id, oid, req.user.id, t);
      });
      notify.emit(svc.memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: svc.getMessage(m.id) });
      res.json(svc.getMessage(m.id, req.user.id));
    }));
    r.post('/messages/:mid/poll-close', ah(async (req, res) => {
      const { m, c, mb, p } = loadPoll(req.user, toInt(req.params.mid));
      if (p.created_by !== req.user.id && mb.role !== 'admin') throw forbidden('Chỉ người tạo bình chọn hoặc quản trị kênh được đóng bình chọn');
      if (p.closed_at) throw badRequest('Bình chọn đã đóng');
      db.run('UPDATE chat_polls SET closed_at = ?, closed_by = ? WHERE message_id = ?', now(), req.user.id, m.id);
      notify.emit(svc.memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: svc.getMessage(m.id) });
      audit.log(req, 'chat.poll.close', 'chat_conversation', c.id, `Đóng bình chọn trong ${c.name}`);
      res.json(svc.getMessage(m.id, req.user.id));
    }));

    // ------------------------------------------------------------ Tạo công việc / ghi liên kết đề xuất từ tin nhắn
    r.post('/messages/:mid/task', ah(async (req, res) => {
      const user = req.user;
      const { m, c } = loadMsg(user, toInt(req.params.mid));
      if (!ctx.tasksService || typeof ctx.tasksService.create !== 'function') throw badRequest('Module Công việc chưa được bật');
      if (!rbac.can(user, 'tasks.create')) throw forbidden('Bạn không có quyền giao việc');
      if (m.kind === 'system' || m.recalled_at) throw badRequest('Không tạo công việc từ tin nhắn này');
      const v = validate(req.body, {
        title: { type: 'string', required: true, max: 500, label: 'Tên công việc' }, description: { type: 'string', max: 20000, label: 'Mô tả' },
        assignee_id: { type: 'int', required: true, label: 'Người chủ trì' }, due_date: { type: 'string', max: 25, label: 'Hạn hoàn thành' },
        priority: { type: 'enum', values: ['low', 'normal', 'high', 'urgent'], label: 'Mức ưu tiên' },
        collaborators: { type: 'array', of: 'int' }, followers: { type: 'array', of: 'int' }, expected_output: { type: 'string', max: 2000 },
      });
      if (!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, v.assignee_id)) throw badRequest('Người chủ trì không hợp lệ');
      const taskId = db.tx(() => {
        const id = ctx.tasksService.create(user, { ...v, source_type: 'chat_message', source_id: m.id });
        db.insert('chat_msg_links', { message_id: m.id, kind: 'task', target_id: id, created_by: user.id, created_at: now() });
        return id;
      });
      audit.log(req, 'task.create', 'task', taskId, `Giao việc từ tin nhắn: ${v.title}`);
      notify.emit(svc.memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: svc.getMessage(m.id) });
      res.json({ id: taskId });
    }));
    r.post('/messages/:mid/links', ah(async (req, res) => {
      const user = req.user;
      const { m, c } = loadMsg(user, toInt(req.params.mid));
      const v = validate(req.body, { kind: { type: 'enum', values: ['request'], required: true, label: 'Loại liên kết' }, target_id: { type: 'int', required: true, label: 'Mã đề xuất' } });
      if (!hasTable('req_requests')) throw badRequest('Module Đề xuất chưa được bật');
      const r0 = db.get('SELECT id, requester_id FROM req_requests WHERE id = ? AND deleted_at IS NULL', v.target_id);
      if (!r0 || r0.requester_id !== user.id) throw forbidden('Chỉ ghi liên kết với đề xuất do chính bạn lập');
      if (!db.get('SELECT 1 FROM chat_msg_links WHERE message_id = ? AND kind = ? AND target_id = ?', m.id, v.kind, r0.id)) {
        db.insert('chat_msg_links', { message_id: m.id, kind: v.kind, target_id: r0.id, created_by: user.id, created_at: now() });
      }
      audit.log(req, 'chat.link.request', 'request', r0.id, 'Lập đề xuất từ tin nhắn');
      notify.emit(svc.memberIds(c.id), 'chat', 'message.update', { conversation_id: c.id, message: svc.getMessage(m.id) });
      res.json({ ok: true });
    }));

    // ------------------------------------------------------------ Webhook đầu vào của kênh (quản trị kênh)
    // Kênh riêng tư: chỉ quản trị kênh đang là thành viên (chat.manage_all không đủ) — tránh người ngoài kênh bơm tin qua webhook.
    r.get('/conversations/:id/webhooks', (req, res) => {
      const { c } = svc.loadForChannelAdmin(req.user, toInt(req.params.id));
      res.json(db.all(`SELECT w.id, w.name, w.token_hint, w.created_at, w.revoked_at, w.last_used_at, w.use_count, u.full_name AS created_by_name
                       FROM chat_webhooks w LEFT JOIN users u ON u.id = w.created_by WHERE w.conversation_id = ? ORDER BY w.revoked_at IS NOT NULL, w.id DESC`, c.id));
    });
    r.post('/conversations/:id/webhooks', ah(async (req, res) => {
      const { c } = svc.loadForChannelAdmin(req.user, toInt(req.params.id));
      const v = validate(req.body, { name: { type: 'string', required: true, max: 60, label: 'Tên hiển thị của bot' } });
      if (db.value('SELECT COUNT(*) FROM chat_webhooks WHERE conversation_id = ? AND revoked_at IS NULL', c.id) >= 10) throw badRequest('Mỗi kênh tối đa 10 webhook đang hoạt động');
      const token = crypto.randomBytes(24).toString('base64url');
      const id = db.insert('chat_webhooks', { conversation_id: c.id, name: v.name, token_hash: sha(token), token_hint: token.slice(-4), created_by: req.user.id, created_at: now() });
      audit.log(req, 'chat.webhook.create', 'chat_conversation', c.id, `Tạo webhook "${v.name}" cho kênh ${c.name}`);
      const path = `/api/public/chat/hook/${id}/${token}`;
      res.json({ id, name: v.name, path, url: ctx.mail && ctx.mail.linkFor ? (ctx.mail.linkFor('/') || '').replace(/\/#\/$/, '') + path : path, token });
    }));
    r.delete('/conversations/:id/webhooks/:wid', ah(async (req, res) => {
      const { c } = svc.loadForChannelAdmin(req.user, toInt(req.params.id));
      const w = db.get('SELECT * FROM chat_webhooks WHERE id = ? AND conversation_id = ?', toInt(req.params.wid), c.id);
      if (!w) throw notFound('Không tìm thấy webhook');
      if (!w.revoked_at) db.run('UPDATE chat_webhooks SET revoked_at = ?, revoked_by = ? WHERE id = ?', now(), req.user.id, w.id);
      audit.log(req, 'chat.webhook.revoke', 'chat_conversation', c.id, `Thu hồi webhook "${w.name}" của kênh ${c.name}`);
      res.json({ ok: true });
    }));

    // ------------------------------------------------------------ Trợ lý điều hành
    r.get('/assistant', (req, res) => {
      const p = db.get('SELECT enabled, updated_at FROM chat_assistant_prefs WHERE user_id = ?', req.user.id);
      const cfg = assistCfg();
      const conv = db.get('SELECT id FROM chat_conversations WHERE direct_key = ? AND deleted_at IS NULL', `assistant:${req.user.id}`);
      res.json({
        enabled: assistantEnabled(req.user.id), custom: !!p, default_enabled: defaultEnabled(req.user.id), time: cfg.time, until: cfg.until,
        system_enabled: !!cfg.enabled, skip_empty: !!cfg.skip_empty, roles: Array.isArray(cfg.roles) ? cfg.roles.map(String) : [],
        conversation_id: conv ? conv.id : null, can_manage: rbac.can(req.user, PERM.manageAll),
      });
    });
    r.put('/assistant', ah(async (req, res) => {
      const v = validate(req.body, { enabled: { type: 'bool', required: true, label: 'Bật trợ lý' } });
      db.run(`INSERT INTO chat_assistant_prefs (user_id, enabled, updated_at) VALUES (?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`, req.user.id, v.enabled, now());
      audit.log(req, 'chat.assistant.pref', 'user', req.user.id, v.enabled ? 'Bật bản tin Trợ lý điều hành' : 'Tắt bản tin Trợ lý điều hành');
      res.json({ enabled: !!v.enabled });
    }));
    r.post('/assistant/preview', ah(async (req, res) => {
      if (!ctx.auth.limiter.hit(`chat.assistant.preview:${req.user.id}`, 10, 60 * 60000)) throw new HttpError(429, 'Bạn đã gửi thử quá nhiều lần, vui lòng thử lại sau');
      const out = sendDigest(req.user.id, { force: true });
      res.json({ ok: true, ...out });
    }));
    r.put('/assistant/settings', ah(async (req, res) => {
      if (!rbac.can(req.user, PERM.manageAll)) throw forbidden('Chỉ người quản lý kênh tin nhắn được đổi cấu hình trợ lý');
      const v = validate(req.body, {
        enabled: { type: 'bool' }, skip_empty: { type: 'bool' },
        time: { type: 'string', pattern: /^([01]\d|2[0-3]):[0-5]\d$/, label: 'Giờ gửi' }, until: { type: 'string', pattern: /^([01]\d|2[0-3]):[0-5]\d$/, label: 'Gửi muộn nhất' },
        roles: { type: 'array', label: 'Vai trò mặc định bật' },
      }, { partial: true });
      const cur = assistCfg();
      for (const k of ['enabled', 'skip_empty']) if (v[k] !== undefined) cur[k] = !!v[k];
      for (const k of ['time', 'until']) if (v[k]) cur[k] = v[k];
      if (v.roles) cur.roles = v.roles.map(String).filter((x) => db.get('SELECT 1 FROM roles WHERE code = ?', x));
      if (cur.until <= cur.time) throw badRequest('Giờ gửi muộn nhất phải sau giờ bắt đầu gửi');
      settings.set('chat.assistant', cur, req.user.id);
      audit.log(req, 'chat.assistant.settings', 'chat', null, `Cấu hình Trợ lý điều hành: ${cur.enabled ? 'bật' : 'tắt'}, gửi từ ${cur.time} đến ${cur.until}`, cur);
      res.json(cur);
    }));
    r.post('/assistant/run', ah(async (req, res) => {
      if (!rbac.can(req.user, PERM.manageAll)) throw forbidden('Chỉ người quản lý kênh tin nhắn được chạy trợ lý thủ công');
      const n = runAssistant({ force: true });
      audit.log(req, 'chat.assistant.run', 'chat', null, `Chạy thủ công Trợ lý điều hành: gửi ${n} bản tin`);
      res.json({ ok: true, sent: n });
    }));
  }

  // ================================================================ ROUTE CÔNG KHAI: webhook đầu vào
  function buildPublicRoutes(r) {
    const limiter = ctx.auth.limiter;
    r.post('/hook/:hid/:token', ah(async (req, res) => {
      const ip = req.ip || 'unknown';
      if (!limiter.hit(`chathook:ip:${ip}`, 120, 60000)) throw new HttpError(429, 'Gửi quá nhiều yêu cầu, vui lòng thử lại sau');
      const hid = /^\d+$/.test(req.params.hid) ? Number(req.params.hid) : 0;
      const token = String(req.params.token || '');
      const invalid = () => new HttpError(404, 'Đường dẫn webhook không hợp lệ hoặc đã bị thu hồi');
      if (!hid || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw invalid();
      const w = db.get('SELECT * FROM chat_webhooks WHERE id = ? AND revoked_at IS NULL', hid);
      const want = Buffer.from(w ? w.token_hash : sha('x'), 'hex');
      const got = Buffer.from(sha(token), 'hex');
      if (!w || !crypto.timingSafeEqual(want, got)) throw invalid();
      if (!limiter.hit(`chathook:${hid}`, Number(settings.get('chat.webhook.per_minute', 30)) || 30, 60000)) throw new HttpError(429, 'Webhook gửi quá nhiều tin trong một phút');
      const c = svc.getConv(w.conversation_id);
      if (!c || c.kind !== 'group') throw invalid();
      const b = req.body;
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw badRequest('Nội dung gửi lên phải là JSON dạng {"text": "..."}');
      if (b.files !== undefined || b.attachments !== undefined || b.file_ids !== undefined) throw badRequest('Webhook chỉ nhận văn bản, không nhận tệp đính kèm');
      const raw = b.text !== undefined ? b.text : (b.content !== undefined ? b.content : b.message);
      if (typeof raw !== 'string') throw badRequest('Thiếu trường "text" dạng chuỗi');
      if (raw.length > HOOK_MAX * 2) throw new HttpError(413, `Nội dung tối đa ${HOOK_MAX} ký tự`);
      const text = cleanHookText(raw);
      if (!text) throw badRequest('Nội dung trống sau khi làm sạch');
      if (text.length > HOOK_MAX) throw new HttpError(413, `Nội dung tối đa ${HOOK_MAX} ký tự`);
      const id = postBot(c.id, { body: text, botName: w.name });
      db.run('UPDATE chat_webhooks SET last_used_at = ?, use_count = use_count + 1 WHERE id = ?', now(), w.id);
      res.json({ ok: true, id });
    }));
  }

  return { postBot, digest, sendDigest, runAssistant, assistantEnabled, botConversation, buildRoutes, buildPublicRoutes, cleanHookText };
}

module.exports = { makeExtra, migrate002, cleanHookText, ASSISTANT_NAME };
