'use strict';
/**
 * Module TIN NHẮN NỘI BỘ (tương đương Base Message / XSpace):
 *  hội thoại 1-1, nhóm/kênh (tên, màu, mô tả, quản trị kênh, chỉ quản trị đăng, gắn phòng ban/toàn cơ quan/vai trò
 *  để tự đồng bộ thành viên), tin nhắn (nhắc @tendangnhap, trả lời trích dẫn, sửa/thu hồi, cảm xúc, tệp/ảnh, ghim),
 *  đã xem / chưa đọc, tìm kiếm, thời gian thực (SSE → window event 'qtdh:chat'), khung chat nổi (giao diện onShell).
 *
 * Quyền: chỉ thành viên xem/gửi. chat.manage_all xem danh sách kênh nhóm + quản lý thành viên, KHÔNG đọc nội dung.
 * Nhật ký: chỉ ghi thao tác quản trị kênh (tạo, sửa, đổi thành viên, xóa) — không ghi nội dung tin nhắn.
 */
const { makeService, PERM } = require('./service');
const { buildRoutes } = require('./routes');
const { seedChannels } = require('./seed');
const { makeExtra, migrate002 } = require('./extra');
const { unaccent } = require('../../core/http');

module.exports = {
  id: 'chat',
  name: 'Tin nhắn',
  icon: 'message',
  order: 3,
  nav: [{ path: '/chat', label: 'Tin nhắn', icon: 'message', order: 3 }],
  permissions: [
    { code: PERM.manageAll, name: 'Quản lý mọi kênh tin nhắn (danh sách kênh, thành viên — không đọc nội dung tin nhắn)' },
  ],
  roleDefaults: { director: [], manager: [], hr: [], clerk: [], staff: [] },

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS chat_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'group',              -- direct | group
  name TEXT, description TEXT, color TEXT,
  direct_key TEXT UNIQUE,                          -- 'idNhỏ:idLớn' cho hội thoại 1-1
  auto_scope TEXT,                                 -- NULL | org | dept | roles (tự đồng bộ thành viên)
  department_id INTEGER, include_subdepts INTEGER NOT NULL DEFAULT 1, auto_roles TEXT,
  admin_only_post INTEGER NOT NULL DEFAULT 0,      -- chỉ quản trị kênh được đăng
  last_message_id INTEGER, last_message_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_conv_auto ON chat_conversations(auto_scope) WHERE auto_scope IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',             -- admin (quản trị kênh) | member
  source TEXT NOT NULL DEFAULT 'manual',           -- manual | org | dept | roles
  pinned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0,
  last_read_id INTEGER NOT NULL DEFAULT 0, last_read_at TEXT,
  joined_at TEXT,
  PRIMARY KEY (conversation_id, user_id));
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id, conversation_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER,                                 -- người gửi; NULL = tin hệ thống
  kind TEXT NOT NULL DEFAULT 'text',               -- text | system
  body TEXT, search_text TEXT,                     -- search_text: không dấu, chữ thường (tìm kiếm)
  reply_to_id INTEGER, mentions TEXT,              -- mentions dạng ',3,15,'
  has_files INTEGER NOT NULL DEFAULT 0,
  pinned_at TEXT, pinned_by INTEGER,
  edited_at TEXT, recalled_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_msg_conv ON chat_messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_msg_pinned ON chat_messages(conversation_id, pinned_at) WHERE pinned_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, emoji TEXT NOT NULL, created_at TEXT,
  PRIMARY KEY (message_id, user_id, emoji));
`,
  }, {
    // Đợt 3: luồng trả lời, tin của bot (webhook, Trợ lý điều hành), bình chọn, tin chuyển tiếp, tin đã lưu, liên kết công việc/đề xuất
    id: '002_dot3',
    up: (db) => migrate002(db),
  }],

  seed(ctx) {
    seedChannels(ctx, makeService(ctx));
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.chatService = svc;
    svc.extra = makeExtra(ctx, svc, { PERM });
    // Trợ lý điều hành: kiểm tra mỗi 5 phút, chỉ gửi trong khung giờ buổi sáng ngày làm việc, mỗi người một lần mỗi ngày
    ctx.scheduler.every('chat.assistant_digest', 5 * 60 * 1000, () => svc.extra.runAssistant());
    // Cầu thời gian thực cho gateway Rust: Rust ghi CSDL, Node (giữ kết nối SSE) phát sự kiện/chuông. Chỉ nhận qua /_internal/events.
    ctx.events.on('chat.bridge', (p) => {
      if (p && p.op === 'setting' && p.key === 'chat.assistant') return ctx.settings.set(p.key, p.value, p.by);
      if (!p || !Array.isArray(p.users)) return;
      if (p.op === 'emit') return ctx.notify.emit(p.users, 'chat', p.type, p.data);
      if (p.op === 'send') {
        const to = p.skip_online ? p.users.filter((uid) => !ctx.notify.isOnline(uid)) : p.users;
        if (to.length) ctx.notify.send(to, p.data);
      }
    });
    const noComment = () => false;
    ctx.entities.register('chat_conversation', {
      canView: (user, id) => svc.isMember(user, id),
      canComment: noComment, canAttach: noComment,
      title: (id) => { const c = svc.getConv(id); return c ? (c.kind === 'group' ? c.name : 'Tin nhắn cá nhân') : 'Tin nhắn'; },
      link: (id) => `/chat/${id}`,
    });
    // Tệp đính kèm tin nhắn: chỉ thành viên hội thoại tải được (quản trị hệ thống cũng không vượt quyền — xem core/files.js)
    ctx.entities.register('chat_message', {
      canView: (user, id) => svc.canViewMessage(user, id),
      canComment: noComment, canAttach: noComment,
      title: () => 'Tin nhắn',
      link: (id) => { const m = ctx.db.get('SELECT conversation_id FROM chat_messages WHERE id = ?', id); return m ? `/chat/${m.conversation_id}?msg=${id}` : '/chat'; },
      canDeleteFile: () => false,
    });
    try { svc.syncAll(); } catch (e) { console.error('[chat] Đồng bộ thành viên kênh:', e.message); }
    ctx.scheduler.every('chat.sync_members', 10 * 60 * 1000, () => svc.syncAll());
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  /** Webhook đầu vào: POST /api/public/chat/hook/:id/:token (giới hạn tần suất, chỉ văn bản). */
  publicRoutes(r, ctx) { ctx.chatService.extra.buildPublicRoutes(r); },

  summary(ctx, user) {
    const { unread, conversations } = ctx.chatService.unreadSummary(user.id);
    return {
      cards: [{
        label: conversations ? `Tin nhắn chưa đọc (${conversations} hội thoại)` : 'Tin nhắn chưa đọc',
        value: unread, link: '/chat', tone: unread ? 'orange' : 'cyan', icon: 'message',
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.chatService;
    const out = [];
    const nq = unaccent(q);
    for (const c of svc.listConversations(user)) {
      if (c.kind === 'group' && unaccent(c.name).includes(nq)) {
        out.push({ type: 'Kênh tin nhắn', title: c.name, subtitle: `${c.member_count} thành viên${c.description ? `, ${c.description}` : ''}`, link: `/chat/${c.id}` });
      }
      if (out.length >= 5) break;
    }
    for (const m of svc.searchMessages(user, q, { limit: 8 })) {
      out.push({ type: 'Tin nhắn', title: m.body.length > 120 ? `${m.body.slice(0, 119)}…` : m.body, subtitle: `${m.user_name || ''}, ${m.conversation_name}, ${m.created_at.slice(11, 16)} ${m.created_at.slice(8, 10)}/${m.created_at.slice(5, 7)}/${m.created_at.slice(0, 4)}`, link: `/chat/${m.conversation_id}?msg=${m.id}` });
    }
    return out;
  },
};
