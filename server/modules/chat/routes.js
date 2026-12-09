'use strict';
/**
 * API Tin nhắn nội bộ — gắn tại /api/chat (đã qua requireAuth).
 * Route tĩnh khai báo TRƯỚC route có tham số; tham số :id/:mid/:uid chỉ khớp số (Express 5 không dùng regex trong path).
 */
const { ah, badRequest, toInt } = require('../../core/http');

function buildRoutes(r, ctx) {
  const svc = ctx.chatService;
  const numOnly = (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route'));
  r.param('id', numOnly);
  r.param('mid', numOnly);
  r.param('uid', numOnly);
  const id = (req) => toInt(req.params.id);
  // Đợt 3: lưu tin, chuyển tiếp, bình chọn, luồng, công việc từ tin, webhook, Trợ lý điều hành (extra.js)
  svc.extra.buildRoutes(r);

  // ------------------------------------------------------------------ Tổng hợp
  r.get('/unread', (req, res) => res.json(svc.unreadSummary(req.user.id)));

  r.get('/presence', (req, res) => {
    const ids = String(req.query.ids || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300);
    res.json({ online: ids.filter((uid) => ctx.notify.isOnline(uid)) });
  });

  r.get('/search', (req, res) => {
    res.json(svc.searchMessages(req.user, req.query.q, { limit: toInt(req.query.limit) || 50 }));
  });

  r.get('/admin/channels', (req, res) => res.json(svc.adminChannels(req.user)));

  // ------------------------------------------------------------------ Hội thoại
  r.get('/conversations', (req, res) => res.json(svc.listConversations(req.user)));

  r.post('/conversations', ah(async (req, res) => {
    const cid = svc.createGroup(req, req.body || {});
    res.json(svc.detail(req.user, cid));
  }));

  r.post('/direct', ah(async (req, res) => {
    const out = svc.getOrCreateDirect(req.user, (req.body || {}).user_id);
    res.json(out);
  }));

  r.get('/conversations/:id', (req, res) => res.json(svc.detail(req.user, id(req))));

  r.put('/conversations/:id', ah(async (req, res) => res.json(svc.updateGroup(req, id(req), req.body || {}))));

  r.delete('/conversations/:id', ah(async (req, res) => res.json(svc.deleteGroup(req, id(req)))));

  r.get('/conversations/:id/messages', (req, res) => {
    res.json(svc.listMessages(req.user, id(req), {
      before: toInt(req.query.before), after: toInt(req.query.after), around: toInt(req.query.around), limit: toInt(req.query.limit) || 30,
    }));
  });

  r.post('/conversations/:id/messages', ah(async (req, res) => {
    const b = req.body || {};
    res.json(svc.sendMessage(req.user, id(req), { body: b.body, reply_to_id: toInt(b.reply_to_id), file_ids: b.file_ids, thread_root_id: toInt(b.thread_root_id) }));
  }));

  r.post('/conversations/:id/read', (req, res) => res.json(svc.markRead(req.user, id(req), toInt((req.body || {}).message_id))));

  r.post('/conversations/:id/typing', (req, res) => res.json(svc.typing(req.user, id(req))));

  r.post('/conversations/:id/pin', (req, res) => res.json(svc.setMemberFlag(req.user, id(req), 'pinned', !!(req.body || {}).pinned)));

  r.post('/conversations/:id/mute', (req, res) => res.json(svc.setMemberFlag(req.user, id(req), 'muted', !!(req.body || {}).muted)));

  r.get('/conversations/:id/pins', (req, res) => res.json(svc.pinnedMessages(req.user, id(req))));

  r.get('/conversations/:id/files', (req, res) => res.json(svc.conversationFiles(req.user, id(req))));

  r.get('/conversations/:id/search', (req, res) => {
    res.json(svc.searchMessages(req.user, req.query.q, { conversationId: id(req), limit: toInt(req.query.limit) || 100 }));
  });

  // ------------------------------------------------------------------ Thành viên
  r.post('/conversations/:id/members', ah(async (req, res) => {
    const ids = (req.body || {}).user_ids;
    if (!Array.isArray(ids) || !ids.length) throw badRequest('Chưa chọn thành viên');
    res.json(svc.addMembers(req, id(req), ids));
  }));

  r.post('/conversations/:id/leave', ah(async (req, res) => res.json(svc.leave(req, id(req)))));

  r.put('/conversations/:id/members/:uid', ah(async (req, res) => {
    res.json(svc.setRole(req, id(req), toInt(req.params.uid), String((req.body || {}).role || '')));
  }));

  r.delete('/conversations/:id/members/:uid', ah(async (req, res) => res.json(svc.removeMember(req, id(req), toInt(req.params.uid)))));

  // ------------------------------------------------------------------ Tin nhắn
  r.put('/messages/:mid', ah(async (req, res) => res.json(svc.editMessage(req.user, toInt(req.params.mid), (req.body || {}).body))));

  r.post('/messages/:mid/recall', ah(async (req, res) => res.json(svc.recallMessage(req.user, toInt(req.params.mid)))));

  r.post('/messages/:mid/react', ah(async (req, res) => res.json(svc.toggleReaction(req.user, toInt(req.params.mid), String((req.body || {}).emoji || '')))));

  r.post('/messages/:mid/pin', ah(async (req, res) => res.json(svc.pinMessage(req.user, toInt(req.params.mid), !!(req.body || {}).pinned))));
}

module.exports = { buildRoutes };
