'use strict';
/**
 * Module HỒ SƠ NHÂN SỰ (thay Base HRM):
 *  hồ sơ mở rộng gắn users.id (bảng riêng hrm_profiles — không đổi cấu trúc bảng users của lõi);
 *  hợp đồng (loại hợp đồng có số ngày nhắc riêng), quá trình công tác, diễn biến lương + ngày nâng bậc dự kiến,
 *  khen thưởng – kỷ luật, đào tạo – bồi dưỡng; trường nhạy cảm chỉ chính chủ và người có ĐÚNG quyền hrm.manage xem;
 *  báo cáo cơ cấu, biến động nhân sự, xuất “Danh sách trích ngang”; nhắc tự động hằng ngày.
 * Đợt 3: vị trí việc làm và định biên (positions.js), trường tùy chỉnh (customfields.js), giấy tờ nhân sự (documents.js),
 *  người phụ thuộc (dependents.js — bảng hrm_dependents), đề xuất cập nhật thông tin (changes.js), quyết định nhân sự có hiệu lực
 *  và tạm nghỉ (decisions.js), sinh văn bản từ mẫu Word (templates.js), danh mục loại hợp đồng – lý do nghỉ việc (catalogs.js),
 *  báo cáo biến động (movement.js).
 *
 * Dịch vụ cho module khác (ctx.hrmService): positions() — vị trí việc làm đang dùng (kèm định biên, hiện có);
 *  findDuplicates(uid, { id_number, social_insurance_no }); taxDependentsAt(uid, date); createChangeRequest(...).
 * Sự kiện phát: 'hrm.change_request.decided', 'hrm.decision.applied' (không kèm dữ liệu nhạy cảm).
 */
const { makeService, PERM } = require('./service');
const { buildRoutes } = require('./routes');
const { migrations } = require('./migrations');

const DOMAINS = ['./documents', './dependents', './changes', './decisions', './templates'].map((m) => require(m));

module.exports = {
  id: 'hrm',
  name: 'Hồ sơ nhân sự',
  icon: 'user-check',
  order: 80,
  nav: [{ path: '/hrm', label: 'Hồ sơ nhân sự', icon: 'user-check', order: 80 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý hồ sơ nhân sự: sửa toàn bộ, xem trường nhạy cảm, hợp đồng, lương, giấy tờ, người phụ thuộc; duyệt đề xuất cập nhật; quyết định nhân sự (Phòng HCTH)' },
    { code: PERM.viewAll, name: 'Xem hồ sơ nhân sự toàn cơ quan (không gồm trường nhạy cảm)' },
  ],
  roleDefaults: {
    director: [PERM.viewAll],
    hr: [PERM.manage, PERM.viewAll],
    manager: [], clerk: [], staff: [],
  },

  migrations,

  seed(ctx) {
    const defs = { 'hrm.raise_cycle_high': 36, 'hrm.raise_cycle_low': 24, 'hrm.raise_cycle_hd111': 36, 'hrm.contract_remind_days': 30, 'hrm.raise_remind_days': 60 };
    for (const [k, v] of Object.entries(defs)) if (ctx.settings.get(k, null) === null) ctx.settings.set(k, v);
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.hrmService = svc;
    for (const d of DOMAINS) if (typeof d.extend === 'function') d.extend(ctx, svc);
    const { db } = ctx;
    const contractOwner = (id) => (db.get('SELECT user_id FROM hrm_contracts WHERE id = ? AND deleted_at IS NULL', id) || {}).user_id;
    ctx.entities.register('hrm_contract', {
      canView: (user, id) => { const uid = contractOwner(id); return !!uid && svc.canViewProfile(user, uid); },
      canComment: (user, id) => { const uid = contractOwner(id); return !!uid && (uid === user.id || svc.canManage(user)); },
      canAttach: (user, id) => !!contractOwner(id) && svc.canManage(user),
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => { const c = db.get('SELECT c.contract_no, u.full_name FROM hrm_contracts c JOIN users u ON u.id = c.user_id WHERE c.id = ?', id); return c ? `Hợp đồng ${c.contract_no || ''} – ${c.full_name}` : `Hợp đồng #${id}`; },
      link: (id) => `/hrm/${contractOwner(id) || ''}?tab=contracts`,
      watchers: (id) => [contractOwner(id), ...svc.hrIds()].filter(Boolean),
    });
    // Giấy tờ hồ sơ cá nhân khác (bản chụp, văn bản sinh từ mẫu…): chỉ chính chủ và người có đúng quyền hrm.manage
    ctx.entities.register('hrm_profile', {
      canView: (user, uid) => svc.canViewSensitive(user, uid),
      canComment: (user, uid) => svc.canViewSensitive(user, uid),
      canAttach: (user, uid) => !!svc.userRow(uid) && (user.id === uid || svc.hasSensitive(user)),
      canDeleteFile: (user) => svc.hasSensitive(user),
      title: (uid) => `Hồ sơ nhân sự – ${(svc.userRow(uid) || {}).full_name || uid}`,
      link: (uid) => `/hrm/${uid}?tab=files`,
      watchers: (uid) => [uid, ...svc.hrIds()],
    });
    ctx.entities.register('hrm_document', {
      canView: (user, id) => svc.canViewDocument(user, svc.getDocument(id)),
      canComment: (user, id) => svc.canViewDocument(user, svc.getDocument(id)),
      canAttach: (user, id) => !!svc.getDocument(id) && svc.hasSensitive(user),
      canDeleteFile: (user) => svc.hasSensitive(user),
      title: (id) => { const d = db.get('SELECT t.name, u.full_name FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id JOIN users u ON u.id = d.user_id WHERE d.id = ?', id); return d ? `${d.name} – ${d.full_name}` : `Giấy tờ #${id}`; },
      link: (id) => `/hrm/${(svc.getDocument(id) || {}).user_id || ''}?tab=files`,
      watchers: (id) => { const d = svc.getDocument(id); return d ? [d.user_id] : []; },
    });
    ctx.entities.register('hrm_change_request', {
      canView: (user, id) => svc.canViewChangeRequest(user, svc.getChangeRequest(id)),
      canComment: (user, id) => svc.canViewChangeRequest(user, svc.getChangeRequest(id)),
      canAttach: (user, id) => { const c = svc.getChangeRequest(id); return !!c && (svc.hasSensitive(user) || (c.status === 'pending' && (c.user_id === user.id || c.created_by === user.id))); },
      canDeleteFile: (user, id) => { const c = svc.getChangeRequest(id); return !!c && (svc.hasSensitive(user) || (c.status === 'pending' && c.created_by === user.id)); },
      title: (id) => { const c = svc.getChangeRequest(id); return c ? `Đề xuất cập nhật thông tin – ${(svc.userRow(c.user_id) || {}).full_name || ''}` : `Đề xuất #${id}`; },
      link: (id) => `/hrm/changes/${id}`,
      watchers: (id) => { const c = svc.getChangeRequest(id); return c ? [c.user_id, c.created_by, ...(c.assigned_to ? [c.assigned_to] : svc.hrIds())] : []; },
    });
    ctx.entities.register('hrm_decision', {
      canView: (user, id) => { const d = svc.getDecision(id); return !!d && svc.canViewProfile(user, d.user_id); },
      canComment: (user) => svc.canManage(user),
      canAttach: (user, id) => !!svc.getDecision(id) && svc.canManage(user),
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => { const d = svc.getDecision(id); return d ? `Quyết định ${(svc.DECISION_KINDS[d.kind] || {}).label || ''} – ${(svc.userRow(d.user_id) || {}).full_name || ''}` : `Quyết định #${id}`; },
      link: (id) => `/hrm/${(svc.getDecision(id) || {}).user_id || ''}?tab=decisions`,
      watchers: () => svc.hrIds(),
    });
    ctx.entities.register('hrm_template', {
      canView: (user) => svc.canManage(user),
      canAttach: (user) => svc.canManage(user),
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => `Mẫu văn bản #${id}`,
      link: () => '/hrm/templates',
      watchers: () => [],
    });
    // 07:00 áp dụng quyết định đến ngày hiệu lực, chuyển trạng thái tạm nghỉ; 07:45 nhắc hợp đồng, nâng lương, sắp hết tạm nghỉ; 07:50 nhắc giấy tờ
    ctx.scheduler.daily('hrm.decisions', '07:00', () => svc.runDecisionJob());
    ctx.scheduler.daily('hrm.reminders', '07:45', () => { svc.runReminders(); svc.runLeaveReminders(); });
    ctx.scheduler.daily('hrm.doc_reminders', '07:50', () => svc.runDocReminders());
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  summary(ctx, user) {
    const svc = ctx.hrmService;
    const { db } = ctx;
    const cards = []; const lists = [];
    if (svc.hasSensitive(user)) {
      const pending = db.value(`SELECT COUNT(*) FROM hrm_change_requests WHERE status = 'pending' AND deleted_at IS NULL`);
      if (pending) cards.push({ label: 'Đề xuất cập nhật thông tin chờ duyệt', value: pending, link: '/hrm/changes', tone: 'red', icon: 'edit' });
      const td = ctx.today();
      const docs = db.value(`SELECT COUNT(*) FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id JOIN users u ON u.id = d.user_id
                             WHERE d.deleted_at IS NULL AND t.has_expiry = 1 AND u.status = 'active' AND u.deleted_at IS NULL AND d.expiry_date IS NOT NULL
                               AND d.expiry_date <= date(?, '+' || t.remind_days || ' days')`, td);
      if (docs) cards.push({ label: 'Giấy tờ sắp hết hạn, đã hết hạn', value: docs, link: '/hrm/documents?status=expiring', tone: 'orange', icon: 'file-text' });
    }
    if (!svc.canManage(user)) return cards.length ? { cards, lists } : null;
    const contracts = svc.expiringContracts(Number(ctx.settings.get('hrm.contract_remind_days', 30)), { perType: true });
    const raises = svc.upcomingRaises(Number(ctx.settings.get('hrm.raise_remind_days', 60)));
    const decisions = db.value(`SELECT COUNT(*) FROM hrm_decisions WHERE status = 'pending' AND deleted_at IS NULL`);
    cards.push(
      { label: 'Hợp đồng sắp hết hạn', value: contracts.length, link: '/hrm/reports', tone: contracts.length ? 'red' : 'green', icon: 'file-text' },
      { label: 'Sắp đến kỳ nâng lương', value: raises.length, link: '/hrm/reports', tone: raises.length ? 'violet' : 'green', icon: 'award' },
    );
    if (decisions) cards.push({ label: 'Quyết định nhân sự chờ hiệu lực', value: decisions, link: '/hrm/decisions?status=pending', tone: 'blue', icon: 'clock', kind: 'info' });
    if (contracts.length || raises.length) {
      lists.push({
        title: 'Nhân sự cần xử lý (hợp đồng, nâng lương)', link: '/hrm/reports', icon: 'user-check', emptyText: 'Không có',
        items: [
          ...contracts.slice(0, 6).map((c) => ({ title: c.full_name, subtitle: `Hợp đồng ${c.contract_no || ''} hết hạn ${svc.fmtD(c.end_date)}`, link: `/hrm/${c.user_id}?tab=contracts`, badge: `Còn ${c.days_left} ngày`, badgeColor: 'red' })),
          ...raises.slice(0, 6).map((x) => ({ title: x.full_name, subtitle: `Nâng bậc dự kiến ${svc.fmtD(x.next_date)}`, link: `/hrm/${x.user_id}?tab=salary`, badge: x.overdue ? 'Đã đến hạn' : `Còn ${x.days_left} ngày`, badgeColor: 'violet' })),
        ],
      });
    }
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.hrmService;
    const deptIds = svc.scopeDeptIds(user);
    if (deptIds && !deptIds.length) return [];
    const params = [`%${q}%`, `%${q}%`];
    let where = '';
    if (deptIds) { where = `AND u.department_id IN (${deptIds.map(() => '?').join(',')})`; params.push(...deptIds); }
    return ctx.db.all(`SELECT u.id, u.full_name, d.name AS dept, p.rank_title, p.job_position FROM users u LEFT JOIN departments d ON d.id = u.department_id
                       LEFT JOIN hrm_profiles p ON p.user_id = u.id
                       WHERE u.deleted_at IS NULL AND u.username <> 'admin' AND (u.full_name LIKE ? OR p.job_position LIKE ?) ${where} ORDER BY u.full_name LIMIT 10`, ...params)
      .map((u) => ({ type: 'Hồ sơ nhân sự', title: u.full_name, subtitle: [u.dept, u.job_position || u.rank_title].filter(Boolean).join(', '), link: `/hrm/${u.id}` }));
  },

  /**
   * Bàn giao khi nhân sự nghỉ / điều chuyển: đề xuất cập nhật thông tin đang chờ duyệt được giao cho người `from`
   * (và cấu hình “người duyệt đề xuất”) chuyển sang `to`. Nếu `to` không có quyền hrm.manage → trả về hàng chung của Phòng HCTH.
   */
  async handover(ctx, { from, to, dryRun, actor }) {
    const { db, settings } = ctx;
    const svc = ctx.hrmService;
    const rows = db.all(`SELECT id FROM hrm_change_requests WHERE status = 'pending' AND deleted_at IS NULL AND assigned_to = ?`, from);
    const isReviewer = Number(settings.get('hrm.change_reviewer_id', 0)) === Number(from);
    const count = rows.length + (isReviewer ? 1 : 0);
    if (!dryRun && count) {
      const toUser = to ? ctx.auth.loadUser(to) : null;
      const target = toUser && svc.hasSensitive(toUser) ? to : null;
      db.tx(() => {
        if (rows.length) db.run(`UPDATE hrm_change_requests SET assigned_to = ?, updated_at = ? WHERE status = 'pending' AND deleted_at IS NULL AND assigned_to = ?`, target, ctx.now(), from);
        if (isReviewer) settings.set('hrm.change_reviewer_id', target, actor ? actor.id : null);
      });
      ctx.audit.log({ user: actor || null }, 'hrm.handover', 'user', from, `Bàn giao ${rows.length} đề xuất cập nhật thông tin chờ duyệt${isReviewer ? ' và vai trò người duyệt' : ''}`);
    }
    return { label: 'Đề xuất cập nhật thông tin nhân sự chờ duyệt (người duyệt được giao)', count };
  },
};
