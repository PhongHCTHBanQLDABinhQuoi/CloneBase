'use strict';
/**
 * NHÓM NGƯỜI DÙNG ngoài phòng ban: tổ công tác, ban chỉ đạo, hội đồng, tiểu ban…
 *  - Thành viên có vai trò trong nhóm: 'member' hoặc 'manager' (người quản lý nhóm, được sửa thành viên).
 *  - Gán vai trò hệ thống cho nhóm → thành viên thừa hưởng quyền (xử lý trong rbac.loadUser; không gồm vai trò admin).
 *  - API (đã đăng nhập): GET /api/groups, GET /api/groups/:id, GET /api/groups/:id/members,
 *    POST /api/groups, PUT /api/groups/:id, DELETE /api/groups/:id,
 *    POST /api/groups/:id/members, DELETE /api/groups/:id/members/:userId, PUT /api/groups/:id/roles.
 *  - Dịch vụ cho module khác: ctx.groups.list(user), ctx.groups.memberIds(groupId), ctx.groups.groupsOf(userId).
 * Quyền: 'admin.groups.manage' (tạo/sửa/xóa mọi nhóm); 'admin.roles.manage' (gán vai trò cho nhóm). Người quản lý nhóm sửa được thành viên.
 * Tài khoản khách chỉ thấy nhóm mình là thành viên.
 */
const express = require('express');
const { ah, validate, badRequest, forbidden, notFound, toInt, now } = require('./http');

const KINDS = ['taskforce', 'steering', 'council', 'committee', 'other'];
const KIND_LABELS = { taskforce: 'Tổ công tác', steering: 'Ban chỉ đạo', council: 'Hội đồng', committee: 'Tiểu ban', other: 'Nhóm khác' };
const PERM_MANAGE = 'admin.groups.manage';
const PERM_ROLES = 'admin.roles.manage';

function createGroups({ db, rbac }) {
  const get = (id) => db.get('SELECT * FROM user_groups WHERE id = ? AND deleted_at IS NULL', id);
  const memberRow = (gid, uid) => db.get('SELECT * FROM user_group_members WHERE group_id = ? AND user_id = ?', gid, uid);
  const isManager = (user, gid) => !!(user && db.get(`SELECT 1 FROM user_group_members WHERE group_id = ? AND user_id = ? AND role = 'manager'`, gid, user.id));
  const isMember = (user, gid) => !!(user && memberRow(gid, user.id));
  const canManageAll = (user) => rbac.can(user, PERM_MANAGE);
  const canManage = (user, gid) => canManageAll(user) || isManager(user, gid);
  const canView = (user, gid) => !!user && (!user.is_guest || isMember(user, gid));

  function decorate(g, user) {
    g.kind_label = KIND_LABELS[g.kind] || g.kind;
    g.member_count = db.value(`SELECT COUNT(*) FROM user_group_members m JOIN users u ON u.id = m.user_id
                               WHERE m.group_id = ? AND u.deleted_at IS NULL AND u.status = 'active'`, g.id);
    g.manager_ids = db.all(`SELECT user_id FROM user_group_members WHERE group_id = ? AND role = 'manager'`, g.id).map((r) => r.user_id);
    g.roles = db.all(`SELECT r.code, r.name FROM user_group_roles gr JOIN roles r ON r.id = gr.role_id WHERE gr.group_id = ? ORDER BY r.id`, g.id);
    const mine = user ? memberRow(g.id, user.id) : null;
    g.my_role = mine ? mine.role : null;
    g.can_manage = user ? canManage(user, g.id) : false;
    return g;
  }

  /** Danh sách nhóm người dùng được xem (khách: chỉ nhóm của mình). */
  function list(user, { q = '', mine = false } = {}) {
    const where = ['g.deleted_at IS NULL']; const params = [];
    if (mine || (user && user.is_guest)) { where.push('EXISTS (SELECT 1 FROM user_group_members m WHERE m.group_id = g.id AND m.user_id = ?)'); params.push(user.id); }
    if (q) { where.push('(g.name LIKE ? OR g.code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    return db.all(`SELECT g.* FROM user_groups g WHERE ${where.join(' AND ')} ORDER BY g.name`, ...params).map((g) => decorate(g, user));
  }

  function members(gid, { activeOnly = false } = {}) {
    return db.all(`SELECT m.user_id, m.role, m.position, m.added_at, u.full_name, u.username, u.title, u.status, u.account_type,
                     u.department_id, d.name AS department_name
                   FROM user_group_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id
                   WHERE m.group_id = ? AND u.deleted_at IS NULL ${activeOnly ? "AND u.status = 'active'" : ''}
                   ORDER BY CASE m.role WHEN 'manager' THEN 0 ELSE 1 END, u.full_name`, gid);
  }
  /** Id thành viên đang hoạt động của nhóm — dùng cho module khác (giao việc, mời họp theo nhóm…). */
  const memberIds = (gid) => members(gid, { activeOnly: true }).map((m) => m.user_id);
  /** Các nhóm (chưa xóa) mà người dùng là thành viên. */
  const groupsOf = (userId) => db.all(`SELECT g.id, g.name, g.kind, m.role FROM user_group_members m
                                       JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL WHERE m.user_id = ? ORDER BY g.name`, userId);

  function addMembers(gid, userIds, role, actorId) {
    const t = now(); let n = 0;
    for (const uid of [...new Set((userIds || []).map(Number).filter(Number.isInteger))]) {
      const u = db.get('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL', uid);
      if (!u) continue;
      const cur = memberRow(gid, uid);
      if (cur) {
        if (role && cur.role !== role) { db.run('UPDATE user_group_members SET role = ? WHERE group_id = ? AND user_id = ?', role, gid, uid); n++; }
        continue;
      }
      db.run('INSERT INTO user_group_members (group_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)', gid, uid, role || 'member', actorId, t);
      n++;
    }
    return n;
  }

  function setRoles(gid, codes) {
    const valid = db.all(`SELECT id, code FROM roles WHERE code <> 'admin'`);
    const ids = [...new Set((codes || []).map(String))].map((c) => valid.find((r) => r.code === c)).filter(Boolean).map((r) => r.id);
    db.run('DELETE FROM user_group_roles WHERE group_id = ?', gid);
    for (const rid of ids) db.run('INSERT OR IGNORE INTO user_group_roles (group_id, role_id) VALUES (?, ?)', gid, rid);
    return ids.length;
  }

  return { KINDS, KIND_LABELS, get, list, members, memberIds, groupsOf, canManage, canManageAll, canView, isManager, isMember, addMembers, setRoles, decorate };
}

const groupSchema = {
  name: { type: 'string', label: 'Tên nhóm', required: true, max: 200 },
  code: { type: 'string', max: 40 },
  kind: { type: 'enum', values: KINDS, label: 'Loại nhóm' },
  description: { type: 'string', max: 2000 },
  decision_ref: { type: 'string', max: 200 },
  start_date: { type: 'date' }, end_date: { type: 'date' },
};

/** Gắn API /api/groups vào router lõi (đã qua requireAuth). */
function groupRoutes(r, ctx) {
  const { db, audit, rbac } = ctx;
  const svc = ctx.groups;
  const g = express.Router({ caseSensitive: true, strict: true });
  g.param('id', (req, res, next, v) => {
    const id = toInt(v);
    const row = id ? svc.get(id) : null;
    if (!row || !svc.canView(req.user, id)) return next(notFound('Không tìm thấy nhóm'));
    req.group = row; next();
  });
  g.param('userId', (req, res, next, v) => { req.memberId = toInt(v); if (!req.memberId) return next(badRequest('Người dùng không hợp lệ')); next(); });
  const reload = () => { /* quyền thừa hưởng thay đổi: lần gọi API kế tiếp tự nạp lại (loadUser đọc trực tiếp CSDL) */ };

  g.get('/', (req, res) => res.json(svc.list(req.user, { q: String(req.query.q || '').slice(0, 100), mine: req.query.mine === '1' })));
  g.get('/kinds', (req, res) => res.json(svc.KINDS.map((k) => ({ value: k, label: svc.KIND_LABELS[k] }))));
  g.post('/', ah(async (req, res) => {
    if (!svc.canManageAll(req.user)) throw forbidden('Bạn không có quyền tạo nhóm người dùng');
    const data = validate(req.body, groupSchema);
    if (data.start_date && data.end_date && data.end_date < data.start_date) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
    const t = now();
    const id = db.tx(() => {
      const gid = db.insert('user_groups', { ...data, kind: data.kind || 'taskforce', created_by: req.user.id, created_at: t, updated_at: t });
      svc.addMembers(gid, req.body.member_ids, 'member', req.user.id);
      svc.addMembers(gid, req.body.manager_ids, 'manager', req.user.id);
      if (Array.isArray(req.body.roles) && req.body.roles.length) {
        if (!rbac.can(req.user, PERM_ROLES)) throw forbidden('Bạn không có quyền gán vai trò cho nhóm');
        svc.setRoles(gid, req.body.roles);
      }
      return gid;
    });
    audit.log(req, 'group.create', 'user_group', id, `Tạo nhóm ${data.name}`);
    res.json({ id });
  }));
  g.get('/:id', (req, res) => res.json({ ...svc.decorate({ ...req.group }, req.user), members: svc.members(req.group.id) }));
  g.get('/:id/members', (req, res) => res.json(svc.members(req.group.id, { activeOnly: req.query.all !== '1' })));
  g.put('/:id', ah(async (req, res) => {
    const gid = req.group.id;
    if (!svc.canManage(req.user, gid)) throw forbidden('Bạn không có quyền sửa nhóm này');
    const data = validate(req.body, groupSchema, { partial: true });
    if (!svc.canManageAll(req.user)) delete data.kind; // người quản lý nhóm không đổi loại nhóm
    db.tx(() => {
      db.update('user_groups', gid, { ...data, updated_at: now() });
      // Thay danh sách thành viên khi gửi member_ids / manager_ids
      if (Array.isArray(req.body.member_ids) || Array.isArray(req.body.manager_ids)) {
        const managers = (Array.isArray(req.body.manager_ids) ? req.body.manager_ids : svc.members(gid).filter((m) => m.role === 'manager').map((m) => m.user_id)).map(Number);
        const membersIn = (Array.isArray(req.body.member_ids) ? req.body.member_ids : svc.members(gid).filter((m) => m.role === 'member').map((m) => m.user_id)).map(Number);
        if (!svc.canManageAll(req.user) && !managers.includes(req.user.id)) throw badRequest('Không thể tự gỡ mình khỏi vai trò người quản lý nhóm');
        const keep = new Set([...managers, ...membersIn]);
        for (const m of svc.members(gid)) if (!keep.has(m.user_id)) db.run('DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?', gid, m.user_id);
        svc.addMembers(gid, membersIn.filter((id) => !managers.includes(id)), 'member', req.user.id);
        svc.addMembers(gid, managers, 'manager', req.user.id);
      }
      if (Array.isArray(req.body.roles)) {
        if (!rbac.can(req.user, PERM_ROLES)) throw forbidden('Bạn không có quyền gán vai trò cho nhóm');
        svc.setRoles(gid, req.body.roles);
      }
    });
    reload();
    audit.log(req, 'group.update', 'user_group', gid, `Cập nhật nhóm ${req.group.name}`, { fields: Object.keys(data), members: req.body.member_ids ? req.body.member_ids.length : undefined, roles: req.body.roles });
    res.json({ ok: true });
  }));
  g.delete('/:id', ah(async (req, res) => {
    if (!svc.canManageAll(req.user)) throw forbidden('Bạn không có quyền xóa nhóm');
    db.run('UPDATE user_groups SET deleted_at = ? WHERE id = ?', now(), req.group.id);
    audit.log(req, 'group.delete', 'user_group', req.group.id, `Xóa nhóm ${req.group.name}`);
    res.json({ ok: true });
  }));
  g.post('/:id/members', ah(async (req, res) => {
    const gid = req.group.id;
    if (!svc.canManage(req.user, gid)) throw forbidden('Bạn không có quyền sửa thành viên nhóm này');
    const role = req.body.role === 'manager' ? 'manager' : 'member';
    const ids = Array.isArray(req.body.user_ids) ? req.body.user_ids : [req.body.user_id];
    const n = svc.addMembers(gid, ids, role, req.user.id);
    if (req.body.position !== undefined && ids.length === 1) {
      db.run('UPDATE user_group_members SET position = ? WHERE group_id = ? AND user_id = ?', String(req.body.position || '').slice(0, 100) || null, gid, Number(ids[0]));
    }
    audit.log(req, 'group.members_add', 'user_group', gid, `Thêm ${n} thành viên vào nhóm ${req.group.name}`, { user_ids: ids, role });
    res.json({ ok: true, added: n });
  }));
  g.delete('/:id/members/:userId', ah(async (req, res) => {
    const gid = req.group.id;
    if (!svc.canManage(req.user, gid)) throw forbidden('Bạn không có quyền sửa thành viên nhóm này');
    if (req.memberId === req.user.id && !svc.canManageAll(req.user)) throw badRequest('Không thể tự gỡ mình khỏi nhóm đang quản lý');
    const n = db.run('DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?', gid, req.memberId).changes;
    if (!n) throw notFound('Người này không thuộc nhóm');
    audit.log(req, 'group.members_remove', 'user_group', gid, `Gỡ thành viên #${req.memberId} khỏi nhóm ${req.group.name}`);
    res.json({ ok: true });
  }));
  g.put('/:id/roles', ah(async (req, res) => {
    if (!rbac.can(req.user, PERM_ROLES)) throw forbidden('Bạn không có quyền gán vai trò cho nhóm');
    if (!Array.isArray(req.body.roles)) throw badRequest('Danh sách vai trò không hợp lệ');
    const n = svc.setRoles(req.group.id, req.body.roles);
    audit.log(req, 'group.roles', 'user_group', req.group.id, `Gán ${n} vai trò cho nhóm ${req.group.name}`, { roles: req.body.roles });
    res.json({ ok: true, roles: n });
  }));
  r.use('/groups', g);
}

module.exports = { createGroups, groupRoutes, GROUP_KINDS: KIND_LABELS };
