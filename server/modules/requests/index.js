'use strict';
/**
 * Module ĐỀ XUẤT – PHÊ DUYỆT (tương đương Base Request):
 *  loại đề xuất cấu hình được theo danh mục (biểu mẫu trường động + luồng duyệt nhiều bước, có điều kiện theo trường
 *  và theo phòng/tổ người đề xuất; người duyệt: quản lý trực tiếp, cố định, vai trò, người đề xuất tự chọn;
 *  tuần tự / song song; SLA giờ; bộ đếm số phiếu), lập nháp – gửi – duyệt / từ chối / trả lại bổ sung – chuyển tiếp,
 *  bổ sung người duyệt – hủy; người theo dõi, đánh dấu sao, bình luận, đính kèm, nhắc quá hạn, thống kê, xuất CSV, in phiếu.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const F = require('./fields');
const K = require('./fieldkit');
const { makeService, PERM, STATUS, STEP_STATUS, APPROVER_TYPES, STEP_MODES, DEPT_OPS, COUNTER_DEFAULT, parseJson } = require('./service');
const { seedTypes, loadBaseTypes } = require('./seed');
const extras = require('./extras');

module.exports = {
  id: 'requests',
  name: 'Đề xuất – Phê duyệt',
  icon: 'send',
  order: 20,
  nav: [{ path: '/requests', label: 'Đề xuất – Phê duyệt', icon: 'send', order: 20 }],
  permissions: [
    { code: PERM.types, name: 'Quản lý loại đề xuất (biểu mẫu, luồng duyệt), thay thế người duyệt hàng loạt' },
    { code: PERM.viewAll, name: 'Xem toàn bộ đề xuất của cơ quan' },
    { code: PERM.invalidate, name: 'Vô hiệu hóa đề xuất đã duyệt' },
  ],
  roleDefaults: { director: [PERM.types, PERM.viewAll, PERM.invalidate], hr: [PERM.types], manager: [], clerk: [], staff: [] },
  STATUS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS req_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, group_name TEXT, description TEXT,
  fields TEXT NOT NULL DEFAULT '[]', steps TEXT NOT NULL DEFAULT '[]', default_followers TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS req_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, code_year INTEGER, code_seq INTEGER,
  type_id INTEGER NOT NULL, type_name TEXT, fields TEXT NOT NULL DEFAULT '[]',
  title TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', urgent INTEGER NOT NULL DEFAULT 0,
  requester_id INTEGER NOT NULL, department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft', round INTEGER NOT NULL DEFAULT 0, current_step_id INTEGER,
  submitted_at TEXT, decided_at TEXT, decided_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_req_code ON req_requests(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_req_requester ON req_requests(requester_id, status);
CREATE INDEX IF NOT EXISTS idx_req_type ON req_requests(type_id);
CREATE INDEX IF NOT EXISTS idx_req_dept ON req_requests(department_id);
CREATE TABLE IF NOT EXISTS req_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, round INTEGER NOT NULL, step_no INTEGER NOT NULL,
  name TEXT NOT NULL, approver_type TEXT, condition_text TEXT,
  status TEXT NOT NULL DEFAULT 'waiting', skip_reason TEXT, activated_at TEXT, decided_at TEXT, reminded_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_steps_req ON req_steps(request_id, round);
CREATE TABLE IF NOT EXISTS req_approvers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, step_id INTEGER NOT NULL, request_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  grp INTEGER NOT NULL DEFAULT 1, kind TEXT NOT NULL DEFAULT 'auto', status TEXT NOT NULL DEFAULT 'pending',
  note TEXT, acted_at TEXT, added_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_appr_user ON req_approvers(user_id, status);
CREATE INDEX IF NOT EXISTS idx_req_appr_step ON req_approvers(step_id);
CREATE INDEX IF NOT EXISTS idx_req_appr_req ON req_approvers(request_id);
CREATE TABLE IF NOT EXISTS req_followers (
  request_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (request_id, user_id));
CREATE INDEX IF NOT EXISTS idx_req_fol_user ON req_followers(user_id);
CREATE TABLE IF NOT EXISTS req_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_hist ON req_history(request_id);
`,
  }, {
    // Theo Base Request: bộ đếm số phiếu, tệp bắt buộc, lựa chọn người duyệt của người đề xuất,
    // chế độ tuần tự/song song + SLA từng bước, nhắc quá hạn từng người duyệt, đánh dấu sao.
    id: '002_base_request',
    sql: `
ALTER TABLE req_types ADD COLUMN counter_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_types ADD COLUMN counter_pattern TEXT;
ALTER TABLE req_types ADD COLUMN counter_start INTEGER NOT NULL DEFAULT 1;
ALTER TABLE req_types ADD COLUMN counter_value INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_types ADD COLUMN attach_label TEXT;
ALTER TABLE req_types ADD COLUMN attach_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_requests ADD COLUMN approver_choices TEXT NOT NULL DEFAULT '{}';
ALTER TABLE req_requests ADD COLUMN counter_no INTEGER;
ALTER TABLE req_requests ADD COLUMN counter_label TEXT;
ALTER TABLE req_steps ADD COLUMN step_key TEXT;
ALTER TABLE req_steps ADD COLUMN mode TEXT;
ALTER TABLE req_steps ADD COLUMN sla_hours REAL;
ALTER TABLE req_steps ADD COLUMN due_at TEXT;
ALTER TABLE req_steps ADD COLUMN overdue_at TEXT;
ALTER TABLE req_approvers ADD COLUMN sla_reminded_at TEXT;
CREATE INDEX IF NOT EXISTS idx_req_steps_due ON req_steps(status, due_at);
CREATE TABLE IF NOT EXISTS req_stars (
  request_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (request_id, user_id));
CREATE INDEX IF NOT EXISTS idx_req_stars_user ON req_stars(user_id);
`,
  }, {
    // Ủy quyền (người xử lý thực tế, lịch sử “thay mặt”), phạm vi sử dụng loại đề xuất, vô hiệu hóa,
    // liên kết công việc, thay thế người duyệt hàng loạt
    id: '003_uy_quyen_mo_rong',
    sql: `
ALTER TABLE req_approvers ADD COLUMN acted_by INTEGER;
ALTER TABLE req_approvers ADD COLUMN replaced_from INTEGER;
CREATE INDEX IF NOT EXISTS idx_req_appr_acted ON req_approvers(acted_by);
ALTER TABLE req_history ADD COLUMN on_behalf_of INTEGER;
ALTER TABLE req_types ADD COLUMN allow_users TEXT NOT NULL DEFAULT '[]';
ALTER TABLE req_types ADD COLUMN allow_depts TEXT NOT NULL DEFAULT '[]';
ALTER TABLE req_types ADD COLUMN allow_roles TEXT NOT NULL DEFAULT '[]';
ALTER TABLE req_requests ADD COLUMN invalidated_at TEXT;
ALTER TABLE req_requests ADD COLUMN invalidated_by INTEGER;
ALTER TABLE req_requests ADD COLUMN invalidate_reason TEXT;
CREATE TABLE IF NOT EXISTS req_task_links (
  request_id INTEGER NOT NULL, task_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (request_id, task_id));
CREATE INDEX IF NOT EXISTS idx_req_task_task ON req_task_links(task_id);
`,
  }, {
    // Đợt 3: SLA do người đề xuất đặt, người theo dõi theo điều kiện, điều kiện bước (đánh giá lại), liên kết, mẫu in Word,
    // khóa tệp trình ký, nhãn theo nhóm đề xuất
    id: '004_dot3_mo_rong',
    sql: `
ALTER TABLE req_types ADD COLUMN sla_editable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_types ADD COLUMN print_approved_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_types ADD COLUMN cond_followers TEXT NOT NULL DEFAULT '[]';
ALTER TABLE req_requests ADD COLUMN sla_overrides TEXT NOT NULL DEFAULT '{}';
ALTER TABLE req_steps ADD COLUMN cond_json TEXT;
CREATE TABLE IF NOT EXISTS req_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL,
  note TEXT, created_by INTEGER, created_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_req_links_uq ON req_links(request_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_req_links_target ON req_links(target_type, target_id);
CREATE TABLE IF NOT EXISTS req_print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT, file_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_print_type ON req_print_templates(type_id);
CREATE TABLE IF NOT EXISTS req_locked_files (
  file_id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL, locked_by INTEGER, locked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_locked_req ON req_locked_files(request_id);
CREATE TABLE IF NOT EXISTS req_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, group_name TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'blue',
  sort_order INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_labels_group ON req_labels(group_name);
CREATE TABLE IF NOT EXISTS req_request_labels (
  request_id INTEGER NOT NULL, label_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (request_id, label_id));
CREATE INDEX IF NOT EXISTS idx_req_rl_label ON req_request_labels(label_id);
`,
  }],

  seed(ctx) { seedTypes(ctx, makeService(ctx)); },

  init(ctx) {
    const { db, entities, scheduler, calendar, notify } = ctx;
    const svc = makeService(ctx);
    // Hàm liên module: đề xuất liên kết tới một mục (phiếu quy trình, công việc); tạo liên kết từ module khác
    svc.linksForTarget = (user, type, id) => extras.linksForTarget(ctx, svc, user, type, id);
    svc.addLink = (user, requestId, type, targetId, note) => {
      const x = svc.get(requestId);
      if (!x || !svc.canView(user, x)) throw forbidden('Bạn không có quyền xem đề xuất cần liên kết');
      return svc.tx(() => extras.addLink(ctx, svc, user, x, type, targetId, note));
    };
    ctx.requestsService = svc;
    entities.register('request', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canView(user, svc.get(id)),
      canAttach: (user, id) => {
        const r = svc.get(id);
        if (!r || !svc.canView(user, r)) return false;
        if (ctx.rbac.isAdmin(user)) return true;
        if (r.requester_id === user.id) return ['draft', 'returned', 'pending'].includes(r.status);
        return svc.isApproverAny(r.id, user.id) || !!svc.actorRow(r, user.id);
      },
      isFileLocked: (f) => !!db.get('SELECT 1 FROM req_locked_files WHERE file_id = ?', f.id),
      canDeleteFile: (user, id, f) => {
        const r = svc.get(id);
        // Tệp đã khóa (để trình ký) không xóa được
        if (db.get('SELECT 1 FROM req_locked_files WHERE file_id = ?', f.id)) return false;
        return !!r && r.requester_id === user.id && f.uploaded_by === user.id && ['draft', 'returned'].includes(r.status);
      },
      title: (id) => { const r = svc.get(id); return r ? `${r.code || 'Đề xuất (nháp)'} – ${r.title}` : 'Đề xuất'; },
      link: (id) => `/requests/${id}`,
      watchers: (id) => svc.watchers(id),
    });
    // Tệp mẫu in Word của loại đề xuất: ai đăng nhập cũng tải được mẫu (không chứa dữ liệu), chỉ người quản lý loại được sửa
    entities.register('request_print_tpl', {
      canView: (user, id) => !!db.get('SELECT 1 FROM req_print_templates WHERE id = ? AND deleted_at IS NULL', id),
      canComment: () => false,
      canAttach: (user) => ctx.rbac.can(user, PERM.types),
      canDeleteFile: (user) => ctx.rbac.can(user, PERM.types),
      title: (id) => (db.get('SELECT name FROM req_print_templates WHERE id = ?', id) || {}).name || 'Mẫu in đề xuất',
      link: () => '/requests/types',
      watchers: () => [],
    });
    // Hồ sơ ký điện tử tạo từ tệp của đề xuất hoàn thành → ghi lịch sử, báo người đề xuất
    if (ctx.events) {
      ctx.events.on('esign.completed', (p) => {
        try {
          const d = p && p.id && db.get(`SELECT id, code, title, source_type, source_id FROM esign_docs WHERE id = ?`, p.id);
          if (!d || d.source_type !== 'request') return;
          const r = svc.get(d.source_id);
          if (!r) return;
          svc.hist(r.id, null, 'esign', `hồ sơ ký điện tử ${d.code} đã hoàn thành ký`);
          svc.notifyReq(r, [r.requester_id], `Hồ sơ ký ${d.code} đã hoàn thành`, d.title, p.actor_id || null);
        } catch (e) { console.error('[requests] esign.completed:', e.message); }
      });
    }

    // SLA: bước quá hạn → đánh dấu + nhắc người duyệt (mỗi người một lần) — kiểm tra 5 phút/lần
    scheduler.every('requests.sla', 5 * 60 * 1000, () => {
      const out = svc.checkSla();
      if (out.marked || out.reminded) ctx.audit.log(null, 'request.sla_check', 'request', null, `Tự động kiểm tra quá hạn đề xuất: ${out.marked} bước mới quá hạn, nhắc ${out.reminded} lượt`, out);
    });

    // Nhắc người duyệt (bước KHÔNG đặt SLA): chờ ở một bước quá 2 ngày làm việc — mỗi ngày làm việc lúc 08:30
    scheduler.daily('requests.remind', '08:30', () => {
      const d = today();
      if (!calendar.isWorkingDay(d)) return;
      const rows = db.all(`SELECT s.id AS step_id, s.name AS step_name, s.activated_at, r.* FROM req_steps s
                           JOIN req_requests r ON r.id = s.request_id AND r.current_step_id = s.id
                           WHERE s.status = 'pending' AND r.status = 'pending' AND r.deleted_at IS NULL AND s.activated_at IS NOT NULL
                             AND s.due_at IS NULL`);
      for (const x of rows) {
        const waited = calendar.workingDaysBetween(x.activated_at.slice(0, 10), d) - 1;
        if (waited <= 2) continue;
        const ids = svc.pendingApprovers(x.step_id);
        if (!ids.length) continue;
        notify.send(ids, {
          type: 'request.remind', title: `Nhắc duyệt đề xuất: ${x.code || ''} ${x.title}`,
          body: `Đề xuất của ${svc.nameOf(x.requester_id)} đã chờ ở bước “${x.step_name}” ${waited} ngày làm việc. Đề nghị xem xét, cho ý kiến.`,
          link: `/requests/${x.id}`, entity: 'request', entityId: x.id,
        });
        // Người đang được ủy quyền duyệt thay
        for (const a of ids) {
          const ds = svc.delegatesOf(a).filter((d) => d !== x.requester_id && !ids.includes(d));
          if (ds.length) {
            notify.send(ds, {
              type: 'request.remind', title: `Nhắc duyệt đề xuất (thay mặt ${svc.nameOf(a)}): ${x.code || ''} ${x.title}`,
              body: `Đề xuất đã chờ ở bước “${x.step_name}” ${waited} ngày làm việc.`, link: `/requests/${x.id}`, entity: 'request', entityId: x.id,
            });
          }
        }
        db.run('UPDATE req_steps SET reminded_at = ? WHERE id = ?', now(), x.step_id);
      }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  /**
   * Bàn giao khi nhân sự nghỉ / điều chuyển: lượt duyệt đang chờ của `from` và việc theo dõi đề xuất còn mở chuyển cho `to`.
   * dryRun → chỉ đếm. Trả về { label, count }.
   */
  async handover(ctx, { from, to, dryRun, actor } = {}) {
    const svc = ctx.requestsService;
    const a = actor && typeof actor === 'object' ? actor : (ctx.rbac.loadUser(Number(actor)) || { id: null, full_name: 'Hệ thống' });
    if (!from) return { label: 'Đề xuất – Phê duyệt', count: 0 };
    const out = dryRun ? svc.handover(a, from, to, true) : svc.tx(() => svc.handover(a, from, to, false));
    if (!dryRun && out.count) ctx.audit.log({ user: a }, 'request.handover', 'request', null, `Bàn giao đề xuất từ ${svc.nameOf(from)} cho ${svc.nameOf(to)}: ${out.approvals} đề xuất đang chờ duyệt, ${out.follows} lượt theo dõi`, out);
    return { label: `Đề xuất: ${out.approvals} đề xuất chờ duyệt, ${out.follows} đề xuất đang theo dõi`, count: out.count };
  },

  summary(ctx, user) {
    const { db } = ctx;
    const svc = ctx.requestsService;
    const t = now();
    // Lượt duyệt của tôi + của người đang ủy quyền cho tôi (không tính đề xuất do tôi lập)
    const ps = svc.principalsOf(user.id);
    const who = ps.length ? `(a.user_id = ? OR (r.requester_id <> ? AND a.user_id IN (${ps.map(() => '?').join(',')})))` : 'a.user_id = ?';
    const whoP = ps.length ? [user.id, user.id, ...ps] : [user.id];
    const todo = db.all(`SELECT r.id, r.code, r.counter_label, r.title, r.type_name, r.requester_id, r.urgent, s.name AS step_name, s.activated_at, s.due_at,
                           MIN(CASE WHEN a.user_id = ? THEN 0 ELSE a.user_id END) AS for_user
                         FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id
                         JOIN req_approvers a ON a.step_id = s.id AND a.status = 'pending' AND ${who}
                         WHERE r.deleted_at IS NULL AND r.status = 'pending' AND s.status = 'pending'
                         GROUP BY r.id ORDER BY r.urgent DESC, CASE WHEN s.due_at IS NOT NULL AND s.due_at < ? THEN 0 ELSE 1 END, s.activated_at LIMIT 8`, user.id, ...whoP, t);
    const todoCount = db.value(`SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND ${who}
                                JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending'
                                WHERE r.deleted_at IS NULL AND r.status = 'pending'`, ...whoP);
    const todoOverdue = db.value(`SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND ${who}
                                JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' AND s.due_at IS NOT NULL AND s.due_at < ?
                                WHERE r.deleted_at IS NULL AND r.status = 'pending'`, ...whoP, t);
    const minePending = db.value(`SELECT COUNT(*) FROM req_requests WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','returned')`, user.id);
    const cards = [
      { label: 'Đề xuất chờ tôi duyệt', value: todoCount, link: '/requests?scope=todo', tone: 'violet', icon: 'send' },
      { label: 'Đề xuất của tôi đang chờ', value: minePending, link: '/requests?scope=mine&status=open', tone: 'cyan', icon: 'clock' },
    ];
    if (todoOverdue) cards.push({ label: 'Đề xuất quá hạn chờ tôi duyệt', value: todoOverdue, link: '/requests?scope=overdue', tone: 'red', icon: 'alert' });
    return {
      cards,
      lists: [{
        title: 'Đề xuất chờ tôi duyệt', link: '/requests?scope=todo', icon: 'send', emptyText: 'Không có đề xuất nào chờ duyệt',
        items: todo.map((x) => {
          const late = x.due_at && x.due_at < t;
          return {
            title: `${x.code}${x.counter_label ? ` (số ${x.counter_label})` : ''}, ${x.title}`, link: `/requests/${x.id}`,
            subtitle: `${svc.nameOf(x.requester_id)}, ${x.type_name || ''}, bước: ${x.step_name}${x.for_user ? `, duyệt thay ${svc.nameOf(x.for_user)}` : ''}`,
            badge: late ? 'Quá hạn' : x.urgent ? 'Khẩn' : 'Chờ duyệt', badgeColor: late || x.urgent ? 'red' : 'violet',
          };
        }),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.requestsService;
    const { where, params } = svc.visibleWhere(user);
    return ctx.db.all(`SELECT r.id, r.code, r.counter_label, r.title, r.status, r.type_name, r.requester_id FROM req_requests r
                       WHERE r.deleted_at IS NULL AND ${where} AND (r.title LIKE ? OR r.code LIKE ? OR r.counter_label LIKE ? OR r.data LIKE ?) ORDER BY r.id DESC LIMIT 10`,
    ...params, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`).map((x) => ({
      type: 'Đề xuất', title: `${x.code || 'Nháp'}${x.counter_label ? ` (số ${x.counter_label})` : ''}, ${x.title}`,
      subtitle: `${STATUS[x.status]}, ${x.type_name || ''}, ${svc.nameOf(x.requester_id)}`, link: `/requests/${x.id}`,
    }));
  },
};

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, files, auth, notify } = ctx;
  const svc = ctx.requestsService;
  const T = () => now();
  const isNum = (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route'));
  r.param('id', isNum);
  r.param('tid', isNum);

  const loadReq = (req) => {
    const x = svc.get(toInt(req.params.id));
    if (!x) throw notFound('Không tìm thấy đề xuất');
    if (!svc.canView(req.user, x)) throw forbidden('Bạn không có quyền xem đề xuất này');
    return x;
  };
  const deptOf = (uid) => (db.get('SELECT department_id FROM users WHERE id = ?', uid) || {}).department_id || null;

  // ------------------------------------------------------------ THÔNG TIN CẤU HÌNH
  r.get('/meta', (req, res) => {
    res.json({
      approverTypes: APPROVER_TYPES, fieldTypes: F.FIELD_TYPES, ops: F.OPS, condTypes: F.COND_TYPES, statuses: STATUS, stepStatuses: STEP_STATUS,
      stepModes: STEP_MODES, deptOps: DEPT_OPS, counterDefault: COUNTER_DEFAULT,
      roles: db.all('SELECT code, name FROM roles ORDER BY id'),
      canManageTypes: rbac.can(req.user, PERM.types), canViewAll: rbac.can(req.user, PERM.viewAll),
      canInvalidate: rbac.can(req.user, PERM.invalidate), canCreateTask: !!ctx.tasksService && rbac.can(req.user, 'tasks.create'),
      hasDelegation: !!ctx.delegation, delegatedFrom: svc.principalsOf(req.user.id),
      directorId: rbac.directorId(),
      // Đợt 3
      colTypes: K.COL_TYPES, condOps: K.OPS, approverStatuses: svc.APPROVER_STATUS || {},
      hasTables: !!(ctx.tablesService && typeof ctx.tablesService.options === 'function'), tables: tablesList(),
      hasEsign: !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function') && rbac.can(req.user, 'esign.use'),
    });
  });
  /** Danh sách bảng dữ liệu (module Bảng dữ liệu) — rỗng nếu chưa có. */
  function tablesList() {
    if (!ctx.tablesService || typeof ctx.tablesService.list !== 'function') return [];
    try {
      const l = ctx.tablesService.list();
      return Array.isArray(l) ? l.map((t) => ({ id: String(t.id), name: t.name || t.title || `Bảng ${t.id}` })) : [];
    } catch (e) { return []; }
  }

  // ------------------------------------------------------------ LOẠI ĐỀ XUẤT
  const typeOut = (t, user) => {
    const x = svc.decodeType(t);
    x.can_use = svc.canUseType(user, x);
    x.restricted = svc.isRestricted(x);
    x.scope_text = svc.scopeText(x);
    return x;
  };
  // ?usable=1 → chỉ loại người dùng được lập đề xuất (giới hạn người / phòng / vai trò)
  r.get('/types', (req, res) => {
    const all = req.query.all === '1' && rbac.can(req.user, PERM.types);
    const rows = db.all(`SELECT t.*, (SELECT COUNT(*) FROM req_requests x WHERE x.type_id = t.id AND x.deleted_at IS NULL AND x.status <> 'draft') AS request_count
                         FROM req_types t WHERE t.deleted_at IS NULL ${all ? '' : 'AND t.is_active = 1'} ORDER BY t.sort_order, t.id`);
    let out = rows.map((t) => typeOut(t, req.user));
    if (req.query.usable === '1') out = out.filter((t) => t.can_use);
    res.json(out);
  });

  // Nạp mẫu 12 loại đề xuất theo cấu hình Base (chạy nhiều lần không tạo trùng — so khớp theo tên loại)
  r.post('/types/load-base', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const { deactivate_old: deactivateOld } = validate(req.body, { deactivate_old: { type: 'bool' } });
    const out = db.tx(() => loadBaseTypes(ctx, { svc, deactivateOld: !!deactivateOld }));
    audit.log(req, 'request_type.load_base', 'request_type', null,
      `Nạp mẫu loại đề xuất theo Base: thêm ${out.created.length}, đã có ${out.skipped.length}${out.deactivated.length ? `, ngừng ${out.deactivated.length} loại mẫu cũ` : ''}`, out);
    if (out.created.length || out.deactivated.length) {
      notify.send(rbac.usersWithPerm(PERM.types, { exact: true }), {
        type: 'request_type', title: `${req.user.full_name} đã nạp ${out.created.length} loại đề xuất theo cấu hình Base`,
        body: [out.created.join(', '), out.deactivated.length ? `Ngừng sử dụng: ${out.deactivated.join(', ')}` : ''].filter(Boolean).join(' — ') || null,
        link: '/requests/types', actorId: req.user.id,
      });
    }
    res.json(out);
  }));

  // Kiểm tra quá hạn (SLA) ngay — dùng khi tác vụ nền tắt hoặc cần nhắc ngay
  r.post('/sla/check', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const out = svc.checkSla();
    audit.log(req, 'request.sla_check', 'request', null, `Kiểm tra quá hạn đề xuất: ${out.overdue} bước quá hạn, ${out.marked} bước mới đánh dấu, nhắc ${out.reminded} lượt`, out);
    res.json(out);
  }));

  r.get('/types/:tid', (req, res) => {
    const t = svc.getType(toInt(req.params.tid));
    if (!t || (!t.is_active && !rbac.can(req.user, PERM.types))) throw notFound('Không tìm thấy loại đề xuất');
    res.json({ ...t, can_use: svc.canUseType(req.user, t), restricted: svc.isRestricted(t), scope_text: svc.scopeText(t) });
  });
  function typePayload(body, partial) {
    const data = validate(body, {
      name: { type: 'string', required: !partial, max: 200, label: 'Tên loại đề xuất' }, group_name: { type: 'string', max: 100 },
      description: { type: 'string', max: 2000 }, is_active: { type: 'bool' }, sort_order: { type: 'int' },
      counter_enabled: { type: 'bool' }, counter_pattern: { type: 'string', max: 100, label: 'Mẫu bộ đếm' },
      counter_start: { type: 'int', min: 1, max: 999999999, label: 'Số bắt đầu của bộ đếm' },
      attach_label: { type: 'string', max: 200, label: 'Nhãn mục tài liệu đính kèm' }, attach_required: { type: 'bool' },
      sla_editable: { type: 'bool' }, print_approved_only: { type: 'bool' },
    }, { partial });
    const out = { ...data };
    if (out.counter_start === null) out.counter_start = 1;
    if (out.counter_pattern !== undefined) {
      out.counter_pattern = out.counter_pattern || null;
      if (out.counter_pattern && !out.counter_pattern.includes('{counter}')) throw badRequest('Mẫu bộ đếm phải chứa {counter}, ví dụ: {counter}/{day}-{month}-{year}');
    }
    if (out.attach_label !== undefined) out.attach_label = out.attach_label || null;
    const fields = F.normFields(body.fields !== undefined ? body.fields : []);
    if (!partial || body.fields !== undefined) out.fields = JSON.stringify(fields);
    let stepsN = null;
    if (!partial || body.steps !== undefined) { stepsN = svc.normSteps(body.steps, fields); out.steps = JSON.stringify(stepsN); }
    // Trường dành cho người duyệt phải gắn với một bước có trong luồng duyệt
    if (stepsN) {
      const keys = new Set(stepsN.map((s) => s.key));
      const bad = fields.find((f) => f.approver_step && !keys.has(f.approver_step));
      if (bad) throw badRequest(`Trường “${bad.label}” dành cho người duyệt gắn với bước không có trong luồng duyệt`);
    }
    if (body.cond_followers !== undefined) out.cond_followers = JSON.stringify(svc.normCondFollowers(body.cond_followers, fields));
    if (body.default_followers !== undefined) {
      const ids = (Array.isArray(body.default_followers) ? body.default_followers : []).map(Number).filter(Number.isInteger);
      out.default_followers = JSON.stringify([...new Set(ids)].filter((id) => db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id)));
    }
    // Phạm vi sử dụng: người / phòng (kể cả phòng con) / vai trò được lập đề xuất loại này — để trống cả ba = mọi người
    const intsOf = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (body.allow_users !== undefined) out.allow_users = JSON.stringify(intsOf(body.allow_users).filter((id) => db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id)).slice(0, 500));
    if (body.allow_depts !== undefined) out.allow_depts = JSON.stringify(intsOf(body.allow_depts).filter((id) => db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id)));
    if (body.allow_roles !== undefined) {
      const codes = [...new Set((Array.isArray(body.allow_roles) ? body.allow_roles : []).map(String))];
      out.allow_roles = JSON.stringify(codes.filter((c) => db.get('SELECT 1 FROM roles WHERE code = ?', c)));
    }
    return out;
  }
  r.post('/types', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const data = typePayload(req.body, false);
    const id = db.insert('req_types', {
      ...data, is_active: data.is_active === undefined ? 1 : data.is_active, default_followers: data.default_followers || '[]',
      sort_order: data.sort_order ?? db.value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_types'),
      created_by: req.user.id, created_at: T(), updated_at: T(),
    });
    audit.log(req, 'request_type.create', 'request_type', id, `Tạo loại đề xuất: ${data.name}`);
    res.json({ id });
  }));
  r.put('/types/:tid', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const t = svc.getType(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    const body = { ...req.body };
    // Sửa luồng duyệt mà không gửi kèm biểu mẫu → kiểm tra điều kiện theo biểu mẫu hiện có
    if (body.steps !== undefined && body.fields === undefined) body.fields = t.fields;
    // Sửa biểu mẫu mà không gửi kèm luồng duyệt → kiểm tra lại điều kiện các bước theo biểu mẫu mới
    if (body.fields !== undefined && body.steps === undefined) body.steps = t.steps;
    const data = typePayload(body, true);
    db.update('req_types', t.id, { ...data, updated_at: T() });
    audit.log(req, 'request_type.update', 'request_type', t.id, `Cập nhật loại đề xuất: ${data.name || t.name}`,
      { is_active: data.is_active, counter_enabled: data.counter_enabled, counter_start: data.counter_start, counter_pattern: data.counter_pattern });
    res.json({ ok: true });
  }));
  r.delete('/types/:tid', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const t = svc.getType(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    const open = db.value(`SELECT COUNT(*) FROM req_requests WHERE type_id = ? AND deleted_at IS NULL AND status IN ('pending','returned')`, t.id);
    if (open) throw badRequest(`Còn ${open} đề xuất đang xử lý thuộc loại này. Hãy ngừng sử dụng thay vì xóa.`);
    db.update('req_types', t.id, { deleted_at: T() });
    audit.log(req, 'request_type.delete', 'request_type', t.id, `Xóa loại đề xuất: ${t.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ DANH SÁCH
  function listQuery(user, q) {
    const uid = user.id;
    const where = ['r.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user);
    where.push(vis.where); params.push(...vis.params);
    switch (q.scope) {
      case 'todo': {
        // Lượt duyệt của tôi + của người đang ủy quyền cho tôi (ctx.delegation), trừ đề xuất do tôi lập
        const ps = svc.principalsOf(uid);
        where.push(`r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a JOIN req_steps s ON s.id = a.step_id
                    WHERE a.step_id = r.current_step_id AND a.status = 'pending' AND s.status = 'pending'
                      AND (a.user_id = ?${ps.length ? ` OR (r.requester_id <> ? AND a.user_id IN (${ps.map(() => '?').join(',')}))` : ''}))`);
        params.push(uid);
        if (ps.length) params.push(uid, ...ps);
        break;
      }
      case 'mine': where.push('r.requester_id = ?'); params.push(uid); break;
      case 'follow': where.push('EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = ?)'); params.push(uid); break;
      case 'done': where.push(`EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id AND (a.user_id = ? OR a.acted_by = ?) AND a.status IN ('approved','rejected','returned','forwarded','transferred'))`); params.push(uid, uid); break;
      case 'dept':
        if (!user.managedDeptIds.length) where.push('0');
        else { where.push(`r.status <> 'draft' AND r.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`); params.push(...user.managedDeptIds); }
        break;
      case 'all':
        if (!rbac.can(user, PERM.viewAll)) throw forbidden('Bạn không có quyền xem toàn bộ đề xuất');
        where.push(`r.status <> 'draft'`); break;
      // Quá hạn: đề xuất (trong phạm vi được xem) có bước đang chờ đã quá SLA
      case 'overdue': where.push(OVERDUE_SQL); params.push(now()); break;
      // Đã đánh dấu: mỗi người tự gắn sao
      case 'starred': where.push('EXISTS (SELECT 1 FROM req_stars st WHERE st.request_id = r.id AND st.user_id = ?)'); params.push(uid); break;
      case 'draft': where.push(`r.requester_id = ? AND r.status = 'draft'`); params.push(uid); break;
      default: break;
    }
    if (q.overdue === '1' && q.scope !== 'overdue') { where.push(OVERDUE_SQL); params.push(now()); }
    if (q.type_id) { where.push('r.type_id = ?'); params.push(toInt(q.type_id)); }
    if (q.category) { where.push('r.type_id IN (SELECT id FROM req_types WHERE group_name = ?)'); params.push(String(q.category)); }
    if (q.status === 'open') where.push(`r.status IN ('draft','pending','returned')`);
    else if (q.status && STATUS[q.status]) { where.push('r.status = ?'); params.push(String(q.status)); }
    if (q.department_id) { where.push('r.department_id = ?'); params.push(toInt(q.department_id)); }
    if (q.requester_id) { where.push('r.requester_id = ?'); params.push(toInt(q.requester_id)); }
    if (q.from) { where.push('COALESCE(r.submitted_at, r.created_at) >= ?'); params.push(`${String(q.from).slice(0, 10)} 00:00:00`); }
    if (q.to) { where.push('COALESCE(r.submitted_at, r.created_at) <= ?'); params.push(`${String(q.to).slice(0, 10)} 23:59:59`); }
    if (q.urgent === '1') where.push('r.urgent = 1');
    if (q.label_id) { where.push('EXISTS (SELECT 1 FROM req_request_labels rl WHERE rl.request_id = r.id AND rl.label_id = ?)'); params.push(toInt(q.label_id)); }
    if (q.q) { where.push('(r.title LIKE ? OR r.code LIKE ? OR r.counter_label LIKE ? OR r.data LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return { where: where.join(' AND '), params };
  }
  const OVERDUE_SQL = `r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps so WHERE so.id = r.current_step_id AND so.status = 'pending'
                       AND so.due_at IS NOT NULL AND so.due_at < ?)`;
  const LIST_SQL = (where) => `SELECT r.id, r.code, r.counter_no, r.counter_label, r.title, r.type_id, r.type_name, r.requester_id, r.department_id, r.status, r.urgent, r.round,
      r.submitted_at, r.decided_at, r.created_at, r.updated_at, r.current_step_id, r.decided_note,
      u.full_name AS requester_name, d.name AS department_name,
      s.name AS step_name, s.step_no AS step_no, s.activated_at AS step_activated_at, s.due_at AS step_due_at, s.overdue_at AS step_overdue_at,
      s.sla_hours AS step_sla_hours, s.mode AS step_mode,
      (SELECT COUNT(*) FROM req_steps x WHERE x.request_id = r.id AND x.round = r.round AND x.status <> 'skipped') AS step_total,
      (SELECT group_concat(a.user_id) FROM req_approvers a WHERE a.step_id = r.current_step_id AND a.status = 'pending') AS current_approver_ids,
      (SELECT COUNT(*) FROM comments c WHERE c.entity = 'request' AND c.entity_id = r.id AND c.deleted_at IS NULL) AS comment_count,
      (SELECT group_concat(rl.label_id) FROM req_request_labels rl WHERE rl.request_id = r.id) AS label_ids
    FROM req_requests r LEFT JOIN users u ON u.id = r.requester_id LEFT JOIN departments d ON d.id = r.department_id
    LEFT JOIN req_steps s ON s.id = r.current_step_id
    WHERE ${where}`;
  const decorator = (user) => {
    const t = now();
    const stars = new Set(db.all('SELECT request_id FROM req_stars WHERE user_id = ?', user.id).map((x) => x.request_id));
    const ps = new Set(svc.principalsOf(user.id));
    return (x) => {
      x.current_approver_ids = x.current_approver_ids ? x.current_approver_ids.split(',').map(Number) : [];
      x.label_ids = x.label_ids ? x.label_ids.split(',').map(Number) : [];
      x.overdue = x.status === 'pending' && !!x.step_due_at && x.step_due_at < t;
      x.starred = stars.has(x.id);
      // Đề xuất tôi được duyệt thay (ủy quyền): người duyệt hiện tại đã ủy quyền cho tôi
      x.on_behalf_ids = x.status === 'pending' && x.requester_id !== user.id && !x.current_approver_ids.includes(user.id)
        ? x.current_approver_ids.filter((id) => ps.has(id)) : [];
      x.can_act = x.status === 'pending' && (x.current_approver_ids.includes(user.id) || x.on_behalf_ids.length > 0);
      return x;
    };
  };

  r.get('/', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const limit = Math.min(5000, toInt(req.query.limit) || 1000);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
                         r.urgent DESC, COALESCE(r.submitted_at, r.created_at) DESC, r.id DESC LIMIT ${limit}`, ...params).map(decorator(req.user));
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      const cols = [
        { label: 'Mã đề xuất', value: (x) => x.code || 'Nháp' }, { label: 'Bộ đếm', value: (x) => x.counter_label || '' },
        { label: 'Loại đề xuất', key: 'type_name' }, { label: 'Tiêu đề', key: 'title' },
        { label: 'Người đề xuất', key: 'requester_name' }, { label: 'Phòng', key: 'department_name' },
        { label: 'Trạng thái', value: (x) => STATUS[x.status] }, { label: 'Khẩn', value: (x) => (x.urgent ? 'Có' : '') },
        { label: 'Ngày gửi', key: 'submitted_at' }, { label: 'Bước hiện tại', value: (x) => (x.step_name ? `${x.step_no}. ${x.step_name}` : '') },
        { label: 'Người đang duyệt', value: (x) => x.current_approver_ids.map(svc.nameOf).join(', ') },
        { label: 'Hạn xử lý bước', value: (x) => (x.status === 'pending' && x.step_due_at ? x.step_due_at : '') },
        { label: 'Quá hạn', value: (x) => (x.overdue ? 'Có' : '') },
        { label: 'Ngày kết thúc', key: 'decided_at' }, { label: 'Ý kiến / lý do', key: 'decided_note' },
      ];
      // Lọc theo một loại → xuất kèm các trường dữ liệu của biểu mẫu
      if (req.query.type_id) {
        const t = svc.getType(toInt(req.query.type_id));
        if (t) {
          const dataMap = new Map(db.all(`SELECT id, data FROM req_requests WHERE type_id = ?`, t.id).map((x) => [x.id, parseJson(x.data, {})]));
          const fileName = (id) => (db.get('SELECT original_name FROM files WHERE id = ? AND deleted_at IS NULL', id) || {}).original_name || '';
          for (const f of t.fields.filter((y) => y.type !== 'title')) cols.push({ label: f.label, value: (x) => F.formatValue(f, (dataMap.get(x.id) || {})[f.key], svc.nameOf, fileName) });
        }
      }
      return sendCsv(res, `danh-sach-de-xuat-${today()}.csv`, cols, rows);
    }
    res.json(rows);
  });

  r.get('/counts', (req, res) => {
    const c = (q) => { const { where, params } = listQuery(req.user, q); return db.value(`SELECT COUNT(*) FROM req_requests r WHERE ${where}`, ...params); };
    res.json({
      todo: c({ scope: 'todo' }), mine: c({ scope: 'mine', status: 'open' }), follow: c({ scope: 'follow', status: 'pending' }),
      dept: req.user.managedDeptIds.length ? c({ scope: 'dept', status: 'pending' }) : 0,
      overdue: c({ scope: 'overdue' }), starred: c({ scope: 'starred' }), draft: c({ scope: 'draft' }),
    });
  });

  // ------------------------------------------------------------ THỐNG KÊ
  r.get('/report', (req, res) => {
    const from = String(req.query.from || `${today().slice(0, 4)}-01-01`).slice(0, 10);
    const to = String(req.query.to || today()).slice(0, 10);
    const { where, params } = listQuery(req.user, { scope: req.query.scope || '', from, to, department_id: req.query.department_id });
    const rows = db.all(`SELECT r.type_id, COALESCE(t.name, r.type_name) AS type_name, r.status, COUNT(*) AS n,
                           AVG(CASE WHEN r.status IN ('approved','rejected') AND r.decided_at IS NOT NULL AND r.submitted_at IS NOT NULL
                               THEN (julianday(r.decided_at) - julianday(r.submitted_at)) * 24 END) AS avg_hours
                         FROM req_requests r LEFT JOIN req_types t ON t.id = r.type_id
                         WHERE ${where} AND r.status <> 'draft' GROUP BY r.type_id, r.status`, ...params);
    const byType = new Map();
    const totals = { total: 0 };
    for (const s of Object.keys(STATUS)) totals[s] = 0;
    for (const x of rows) {
      if (!byType.has(x.type_id)) byType.set(x.type_id, { type_id: x.type_id, type_name: x.type_name, total: 0, hours: 0, decided: 0, ...Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0])) });
      const o = byType.get(x.type_id);
      o[x.status] = x.n; o.total += x.n; totals[x.status] += x.n; totals.total += x.n;
      if (x.avg_hours !== null && ['approved', 'rejected'].includes(x.status)) { o.hours += x.avg_hours * x.n; o.decided += x.n; }
    }
    const list = [...byType.values()].map((o) => ({ ...o, avg_hours: o.decided ? Math.round((o.hours / o.decided) * 10) / 10 : null })).sort((a, b) => b.total - a.total);
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `thong-ke-de-xuat-${from}-${to}.csv`, [
        { label: 'Loại đề xuất', key: 'type_name' }, { label: 'Tổng số', key: 'total' }, { label: 'Chờ duyệt', key: 'pending' },
        { label: 'Đã duyệt', key: 'approved' }, { label: 'Từ chối', key: 'rejected' }, { label: 'Trả lại bổ sung', key: 'returned' },
        { label: 'Đã hủy', key: 'cancelled' }, { label: 'Thời gian xử lý trung bình (giờ)', key: 'avg_hours' },
        { label: 'Đã vô hiệu', key: 'invalidated' },
      ], list);
    }
    res.json({ from, to, by_type: list, totals });
  });

  /**
   * Thống kê duyệt đúng hạn theo SLA đã cấu hình cho từng bước:
   *  - theo loại: số bước có SLA đã có kết quả (duyệt / từ chối / trả lại), đúng hạn, trễ hạn, đang chờ quá hạn;
   *  - theo người duyệt (người được giao lượt duyệt): số lượt xử lý, trên bước có SLA đúng hạn / trễ hạn, số lượt do người được ủy quyền
   *    xử lý thay, thời gian phản hồi trung bình (từ lúc bước bắt đầu đến lúc xử lý), đang chờ / đang quá hạn.
   * Phạm vi dữ liệu như thống kê đề xuất (theo ngày gửi from..to và quyền xem).
   */
  r.get('/report/sla', (req, res) => {
    const from = String(req.query.from || `${today().slice(0, 4)}-01-01`).slice(0, 10);
    const to = String(req.query.to || today()).slice(0, 10);
    const { where, params } = listQuery(req.user, { scope: req.query.scope || '', from, to, department_id: req.query.department_id });
    const t = now();
    const r1 = (n) => Math.round(n * 10) / 10;
    const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    // Theo loại: các bước có SLA
    const steps = db.all(`SELECT s.status, s.due_at, s.decided_at, s.request_id, r.type_id, COALESCE(t.name, r.type_name) AS type_name, COALESCE(t.group_name, 'Khác') AS group_name
                          FROM req_steps s JOIN req_requests r ON r.id = s.request_id LEFT JOIN req_types t ON t.id = r.type_id
                          WHERE ${where} AND r.status <> 'draft' AND s.due_at IS NOT NULL AND s.activated_at IS NOT NULL`, ...params);
    // Theo nhóm đề xuất (danh mục): số đề xuất đã gửi, số đề xuất có bước quá hạn (đã trễ hoặc đang quá hạn), % quá hạn
    const groupTotals = db.all(`SELECT COALESCE(t.group_name, 'Khác') AS group_name, COUNT(*) AS n FROM req_requests r LEFT JOIN req_types t ON t.id = r.type_id
                                WHERE ${where} AND r.status <> 'draft' GROUP BY COALESCE(t.group_name, 'Khác')`, ...params);
    const byGroup = new Map(groupTotals.map((g) => [g.group_name, { group_name: g.group_name, requests: g.n, sla_steps: 0, on_time: 0, late: 0, pending_overdue: 0, overdue_ids: new Set() }]));
    for (const s of steps) {
      const g = byGroup.get(s.group_name);
      if (!g) continue;
      g.sla_steps++;
      const decided = ['approved', 'rejected', 'returned'].includes(s.status) && s.decided_at;
      if (decided) { if (s.decided_at <= s.due_at) g.on_time++; else { g.late++; g.overdue_ids.add(s.request_id); } } else if (s.status === 'pending' && s.due_at < t) { g.pending_overdue++; g.overdue_ids.add(s.request_id); }
    }
    const groupRows = [...byGroup.values()].map((g) => ({
      group_name: g.group_name, requests: g.requests, sla_steps: g.sla_steps, on_time: g.on_time, late: g.late, pending_overdue: g.pending_overdue,
      overdue_requests: g.overdue_ids.size, overdue_pct: rate(g.overdue_ids.size, g.requests), rate: rate(g.on_time, g.on_time + g.late),
    })).sort((a, b) => b.requests - a.requests);
    const byType = new Map();
    for (const s of steps) {
      if (!byType.has(s.type_id)) byType.set(s.type_id, { type_id: s.type_id, type_name: s.type_name, sla_steps: 0, decided: 0, on_time: 0, late: 0, pending: 0, pending_overdue: 0 });
      const o = byType.get(s.type_id);
      o.sla_steps++;
      if (['approved', 'rejected', 'returned'].includes(s.status) && s.decided_at) {
        o.decided++;
        if (s.decided_at <= s.due_at) o.on_time++; else o.late++;
      } else if (s.status === 'pending') {
        o.pending++;
        if (s.due_at < t) o.pending_overdue++;
      }
    }
    const typeRows = [...byType.values()].map((o) => ({ ...o, rate: rate(o.on_time, o.on_time + o.late) })).sort((a, b) => b.sla_steps - a.sla_steps);
    // Theo người duyệt
    const appr = db.all(`SELECT a.user_id, a.acted_by, a.status, a.acted_at, s.activated_at, s.due_at, s.sla_hours, s.status AS step_status
                         FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id
                         WHERE ${where} AND r.status <> 'draft' AND s.activated_at IS NOT NULL AND a.status NOT IN ('skipped','queued')`, ...params);
    const byUser = new Map();
    const ACTED = ['approved', 'rejected', 'returned', 'forwarded', 'transferred'];
    for (const a of appr) {
      if (!byUser.has(a.user_id)) byUser.set(a.user_id, { user_id: a.user_id, name: svc.nameOf(a.user_id), actions: 0, sla_actions: 0, on_time: 0, late: 0, delegated: 0, hours: 0, timed: 0, pending: 0, pending_overdue: 0, sla_sum: 0, late_hours: 0 });
      const o = byUser.get(a.user_id);
      if (ACTED.includes(a.status) && a.acted_at) {
        o.actions++;
        if (a.acted_by && a.acted_by !== a.user_id) o.delegated++;
        const h = (new Date(a.acted_at.replace(' ', 'T')) - new Date(a.activated_at.replace(' ', 'T'))) / 3600000;
        if (Number.isFinite(h) && h >= 0) { o.hours += h; o.timed++; }
        if (a.due_at) {
          o.sla_actions++; o.sla_sum += Number(a.sla_hours) || 0;
          if (a.acted_at <= a.due_at) o.on_time++; else { o.late++; o.late_hours += Math.max(0, (new Date(a.acted_at.replace(' ', 'T')) - new Date(a.due_at.replace(' ', 'T'))) / 3600000); }
        }
      } else if (a.status === 'pending' && a.step_status === 'pending') {
        o.pending++;
        if (a.due_at && a.due_at < t) o.pending_overdue++;
      }
    }
    const userRows = [...byUser.values()].map((o) => ({
      user_id: o.user_id, name: o.name, actions: o.actions, sla_actions: o.sla_actions, on_time: o.on_time, late: o.late, delegated: o.delegated,
      rate: rate(o.on_time, o.on_time + o.late), avg_hours: o.timed ? r1(o.hours / o.timed) : null, pending: o.pending, pending_overdue: o.pending_overdue,
      avg_sla_hours: o.sla_actions ? r1(o.sla_sum / o.sla_actions) : null, avg_late_hours: o.late ? r1(o.late_hours / o.late) : null,
      late_pct: rate(o.late, o.sla_actions),
    })).sort((a, b) => b.actions + b.pending - (a.actions + a.pending));
    const tot = typeRows.reduce((acc, o) => { acc.on_time += o.on_time; acc.late += o.late; acc.pending_overdue += o.pending_overdue; acc.sla_steps += o.sla_steps; return acc; },
      { on_time: 0, late: 0, pending_overdue: 0, sla_steps: 0 });
    tot.rate = rate(tot.on_time, tot.on_time + tot.late);
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      if (req.query.by === 'approver') {
        return sendCsv(res, `ty-le-duyet-dung-han-theo-nguoi-duyet-${from}-${to}.csv`, [
          { label: 'Người duyệt', key: 'name' }, { label: 'Số lượt đã xử lý', key: 'actions' }, { label: 'Lượt trên bước có SLA', key: 'sla_actions' },
          { label: 'Đúng hạn', key: 'on_time' }, { label: 'Trễ hạn', key: 'late' }, { label: 'Tỷ lệ đúng hạn (%)', key: 'rate' }, { label: 'Tỷ lệ trễ hạn (%)', key: 'late_pct' },
          { label: 'SLA trung bình (giờ)', key: 'avg_sla_hours' }, { label: 'Thời gian phản hồi trung bình (giờ)', key: 'avg_hours' },
          { label: 'Trễ trung bình so với SLA (giờ)', key: 'avg_late_hours' },
          { label: 'Do người được ủy quyền xử lý thay', key: 'delegated' },
          { label: 'Đang chờ', key: 'pending' }, { label: 'Đang quá hạn', key: 'pending_overdue' },
        ], userRows);
      }
      if (req.query.by === 'group') {
        return sendCsv(res, `ty-le-qua-han-theo-nhom-de-xuat-${from}-${to}.csv`, [
          { label: 'Nhóm đề xuất', key: 'group_name' }, { label: 'Số đề xuất đã gửi', key: 'requests' }, { label: 'Đề xuất có bước quá hạn', key: 'overdue_requests' },
          { label: 'Tỷ lệ đề xuất quá hạn (%)', key: 'overdue_pct' }, { label: 'Số bước có SLA', key: 'sla_steps' }, { label: 'Bước đúng hạn', key: 'on_time' },
          { label: 'Bước trễ hạn', key: 'late' }, { label: 'Bước đang quá hạn', key: 'pending_overdue' }, { label: 'Tỷ lệ bước đúng hạn (%)', key: 'rate' },
        ], groupRows);
      }
      return sendCsv(res, `ty-le-duyet-dung-han-theo-loai-${from}-${to}.csv`, [
        { label: 'Loại đề xuất', key: 'type_name' }, { label: 'Số bước có SLA', key: 'sla_steps' }, { label: 'Đã có kết quả', key: 'decided' },
        { label: 'Đúng hạn', key: 'on_time' }, { label: 'Trễ hạn', key: 'late' }, { label: 'Tỷ lệ đúng hạn (%)', key: 'rate' },
        { label: 'Đang chờ', key: 'pending' }, { label: 'Đang quá hạn', key: 'pending_overdue' },
      ], typeRows);
    }
    res.json({ from, to, totals: tot, by_type: typeRows, by_approver: userRows, by_group: groupRows });
  });

  // ------------------------------------------------------------ XEM TRƯỚC LUỒNG DUYỆT
  r.post('/flow-preview', ah(async (req, res) => {
    const body = req.body || {};
    const t = svc.getType(toInt(body.type_id));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    // Sửa đề xuất của người khác (quản trị) → xem trước theo người đề xuất
    let requesterId = req.user.id;
    if (body.request_id) {
      const x = svc.get(toInt(body.request_id));
      if (x && (x.requester_id === req.user.id || rbac.isAdmin(req.user))) requesterId = x.requester_id;
    }
    let data = {};
    try { data = F.validateData(t.fields, body.data, db, { draft: true }); } catch (_) { data = {}; }
    const choices = svc.normChoices(t, body.approver_choices, requesterId, { lenient: true });
    let slaOverrides = {};
    try { slaOverrides = t.sla_editable ? svc.normSlaOverrides(t, body.sla_overrides) : {}; } catch (_) { slaOverrides = {}; }
    res.json(svc.buildPlan(t, data, requesterId, { choices, slaOverrides }).map((p) => {
      const o = { ...p, approver_names: p.approvers.map(svc.nameOf) };
      delete o.cond_json;
      return o;
    }));
  }));

  // ------------------------------------------------------------ DUYỆT HÀNG LOẠT
  /** Duyệt nhiều đề xuất đang chờ mình (hoặc chờ người đã ủy quyền cho mình) — từng phiếu kiểm quyền và giao dịch riêng. */
  // Kết quả cho id không tồn tại HOẶC người gọi không xem được: giống hệt nhau, không lộ mã / tiêu đề (không dò được đề xuất của người khác).
  const bulkUnseen = (id) => ({ id, ok: false, code: null, title: null, error: 'Không tìm thấy đề xuất' });
  r.post('/bulk-approve', ah(async (req, res) => {
    const { ids, note } = validate(req.body, {
      ids: { type: 'array', of: 'int', required: true, label: 'Danh sách đề xuất' }, note: { type: 'string', max: 4000 },
    });
    const list = [...new Set(ids)];
    if (!list.length) throw badRequest('Chưa chọn đề xuất nào');
    if (list.length > 200) throw badRequest('Mỗi lần duyệt tối đa 200 đề xuất');
    const results = [];
    for (const id of list) {
      const x = svc.get(id);
      // Không tồn tại / không xem được → cùng một kết quả trung tính, không kèm mã hay tiêu đề.
      if (!x || !svc.canView(req.user, x)) { results.push(bulkUnseen(id)); continue; }
      try {
        const out = svc.tx(() => svc.approve(req.user, x, note));
        audit.log(req, 'request.approve', 'request', x.id, `Duyệt đề xuất (duyệt hàng loạt): ${x.code} ${x.title}${out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : ''}`,
          { note, final: out.final, bulk: true, on_behalf_of: out.onBehalf || null });
        results.push({ id, ok: true, code: x.code, title: x.title, final: !!out.final, step_done: !!out.stepDone, on_behalf_of: out.onBehalf || null,
          on_behalf_name: out.onBehalf ? svc.nameOf(out.onBehalf) : null, status: svc.get(id).status });
      } catch (e) {
        if (!e.status || e.status >= 500) console.error('[requests] bulk-approve', id, e);
        results.push({ id, ok: false, code: x.code, title: x.title, error: e.status && e.status < 500 ? e.message : 'Lỗi hệ thống' });
      }
    }
    const approved = results.filter((x) => x.ok).length;
    res.json({ total: results.length, approved, failed: results.length - approved, results });
  }));

  // ------------------------------------------------------------ THAY THẾ NGƯỜI DUYỆT HÀNG LOẠT (quản trị phân hệ)
  r.get('/replace-approver/preview', auth.requirePerm(PERM.types), (req, res) => {
    const fromId = toInt(req.query.from_user_id);
    if (!fromId) throw badRequest('Chọn người cần thay thế');
    const rows = db.all(`SELECT r.id, r.code, r.title, r.current_step_id, a.step_id, a.status, s.name AS step_name, s.step_no, s.status AS step_status
                         FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id
                         WHERE a.user_id = ? AND a.status IN ('pending','queued') AND r.status = 'pending' AND r.deleted_at IS NULL
                           AND s.status IN ('pending','waiting') AND s.round = r.round ORDER BY r.id, s.step_no`, fromId);
    const map = new Map();
    for (const x of rows) {
      if (!map.has(x.id)) map.set(x.id, { id: x.id, code: x.code, title: x.title, steps: [], current: false });
      const o = map.get(x.id);
      o.steps.push(`${x.step_no}. ${x.step_name}`);
      if (x.step_id === x.current_step_id && x.status === 'pending') o.current = true;
    }
    res.json({ from_user_id: fromId, from_name: svc.nameOf(fromId), requests: [...map.values()], rows: rows.length, types: svc.typesUsing(fromId) });
  });
  r.post('/replace-approver', auth.requirePerm(PERM.types), ah(async (req, res) => {
    const data = validate(req.body, {
      from_user_id: { type: 'int', required: true, label: 'Người cần thay thế' }, to_user_id: { type: 'int', required: true, label: 'Người thay thế' },
      include_types: { type: 'bool' }, note: { type: 'string', max: 2000 },
    });
    const out = svc.tx(() => {
      const x = svc.replaceApprover(req.user, data.from_user_id, data.to_user_id, data.note);
      x.types = data.include_types ? svc.replaceInTypes(data.from_user_id, data.to_user_id) : [];
      return x;
    });
    audit.log(req, 'request.replace_approver', 'request', null,
      `Thay thế người duyệt ${svc.nameOf(data.from_user_id)} bằng ${svc.nameOf(data.to_user_id)}: ${out.requests.length} đề xuất${out.types.length ? `, ${out.types.length} loại đề xuất` : ''}${out.skipped.length ? `, bỏ qua ${out.skipped.length}` : ''}`,
      { ...data, requests: out.requests.map((x) => x.id), skipped: out.skipped, types: out.types });
    if (out.requests.length || out.types.length) {
      notify.send([data.from_user_id], {
        type: 'request', title: `${req.user.full_name} đã chuyển các lượt duyệt đề xuất của bạn cho ${svc.nameOf(data.to_user_id)}`,
        body: `${out.requests.length} đề xuất đang chờ${data.note ? `. ${data.note}` : ''}`, link: '/requests', actorId: req.user.id,
      });
    }
    res.json(out);
  }));

  // ------------------------------------------------------------ TẠO / XEM / SỬA
  const baseSchema = {
    title: { type: 'string', required: true, max: 500, label: 'Tiêu đề đề xuất' },
    urgent: { type: 'bool' }, followers: { type: 'array', of: 'int' }, file_ids: { type: 'array', of: 'int' },
  };
  r.post('/', ah(async (req, res) => {
    const body = req.body || {};
    const t = svc.getType(toInt(body.type_id));
    if (!t || !t.is_active) throw badRequest('Loại đề xuất không tồn tại hoặc đã ngừng sử dụng');
    if (!svc.canUseType(req.user, t)) throw forbidden(`Bạn không thuộc phạm vi được sử dụng loại đề xuất “${t.name}” (${svc.scopeText(t)})`);
    const base = validate(body, baseSchema);
    const data = F.validateData(t.fields, body.data, db, { draft: !body.submit, tables: ctx.tablesService, checkFiles: svc.fileChecker(req.user, null) });
    const choices = svc.normChoices(t, body.approver_choices, req.user.id);
    const slaOv = t.sla_editable ? svc.normSlaOverrides(t, body.sla_overrides) : {};
    const result = svc.tx(() => {
      const id = db.insert('req_requests', {
        type_id: t.id, type_name: t.name, fields: JSON.stringify(t.fields), title: base.title, data: JSON.stringify(data),
        approver_choices: JSON.stringify(choices), sla_overrides: JSON.stringify(slaOv),
        urgent: base.urgent ? 1 : 0, requester_id: req.user.id, department_id: deptOf(req.user.id), status: 'draft', round: 0,
        created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      svc.setFollowers(id, [...t.default_followers, ...(base.followers || [])], req.user.id);
      if (base.file_ids && base.file_ids.length) files.attach(req.user, base.file_ids, 'request', id);
      svc.attachFieldFiles(req.user, t.fields, id, data);
      if (body.link && body.link.target_type && body.link.target_id) extras.addLink(ctx, svc, req.user, svc.get(id), body.link.target_type, toInt(body.link.target_id), body.link.note, { silent: true });
      svc.hist(id, req.user.id, 'create', `lập đề xuất “${t.name}”`);
      const after = body.submit ? svc.submit(req.user, svc.get(id)) : svc.get(id);
      return after;
    });
    audit.log(req, body.submit ? 'request.submit' : 'request.create', 'request', result.id,
      `${body.submit ? 'Gửi' : 'Lưu nháp'} đề xuất: ${result.code || ''}${result.counter_label ? ` (số ${result.counter_label})` : ''} ${base.title}`);
    res.json({ id: result.id, code: result.code, counter_label: result.counter_label, status: result.status });
  }));

  r.get('/:id', (req, res) => {
    const x = loadReq(req);
    const me = req.user;
    const out = { ...x, data: parseJson(x.data, {}), fields: parseJson(x.fields, []) };
    const t = svc.getType(x.type_id);
    // Đang soạn / bổ sung → dùng biểu mẫu hiện hành của loại đề xuất
    if (t && ['draft', 'returned'].includes(x.status)) out.fields = t.fields;
    out.type_active = !!(t && t.is_active);
    out.type_description = t ? t.description : null;
    out.requester_name = svc.nameOf(x.requester_id);
    out.department_name = x.department_id ? db.value('SELECT name FROM departments WHERE id = ?', x.department_id) : null;
    out.followers = svc.followerIds(x.id);
    const steps = db.all('SELECT * FROM req_steps WHERE request_id = ? ORDER BY round, step_no', x.id);
    const appr = db.all(`SELECT a.*, u.full_name AS user_name, b.full_name AS added_by_name, ab.full_name AS acted_by_name, rf.full_name AS replaced_from_name
                         FROM req_approvers a
                         LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users b ON b.id = a.added_by
                         LEFT JOIN users ab ON ab.id = a.acted_by LEFT JOIN users rf ON rf.id = a.replaced_from
                         WHERE a.request_id = ? ORDER BY a.id`, x.id);
    const t0 = now();
    for (const s of steps) {
      s.approvers = appr.filter((a) => a.step_id === s.id);
      s.overdue = svc.isOverdueStep(s, t0);
    }
    out.steps = steps;
    out.overdue = steps.some((s) => s.id === x.current_step_id && s.overdue);
    out.approver_choices = parseJson(x.approver_choices, {});
    out.starred = svc.isStarred(x.id, me.id);
    out.attach_label = t ? t.attach_label : null;
    out.attach_required = !!(t && t.attach_required);
    out.counter_enabled = !!(t && t.counter_enabled);
    // Lịch sử: thao tác theo ủy quyền hiển thị “B (thay mặt A)”
    out.history = db.all(`SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL
                              THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name
                          FROM req_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of
                          WHERE h.request_id = ? ORDER BY h.id DESC`, x.id);
    if (x.invalidated_by) out.invalidated_by_name = svc.nameOf(x.invalidated_by);
    // Công việc tạo từ đề xuất (liên kết hai chiều: tasks.source_type = 'request')
    out.tasks = [];
    if (ctx.tasksService) {
      for (const l of db.all('SELECT task_id FROM req_task_links WHERE request_id = ? ORDER BY created_at', x.id)) {
        const tk = ctx.tasksService.get(l.task_id);
        if (!tk) continue;
        const can = ctx.tasksService.canView ? !!ctx.tasksService.canView(me, tk) : true;
        out.tasks.push(can ? { id: tk.id, title: tk.title, status: tk.status, assignee_id: tk.assignee_id, assignee_name: svc.nameOf(tk.assignee_id), due_date: tk.due_date }
          : { id: tk.id, hidden: true, title: 'Công việc (không có quyền xem)', status: tk.status });
      }
    }
    const isReq = x.requester_id === me.id;
    const admin = rbac.isAdmin(me);
    const actor = svc.actorRow(x, me.id);
    out.perm = {
      edit: (isReq || admin) && ['draft', 'returned'].includes(x.status),
      submit: (isReq || admin) && ['draft', 'returned'].includes(x.status) && out.type_active,
      remove: (isReq || admin) && x.status === 'draft',
      cancel: (isReq || admin) && ['pending', 'returned'].includes(x.status),
      approve: !!actor,
      on_behalf_of: actor && actor.onBehalf ? actor.onBehalf : null,
      on_behalf_name: actor && actor.onBehalf ? svc.nameOf(actor.onBehalf) : null,
      followers: isReq || admin,
      attach: ctx.entities.canAttach(me, 'request', x.id),
      star: true,
      invalidate: x.status === 'approved' && rbac.can(me, PERM.invalidate),
      task: x.status === 'approved' && !!ctx.tasksService && rbac.can(me, 'tasks.create'),
    };
    // Đợt 3: trường người duyệt, tệp của trường, liên kết, nhãn, ký điện tử, mẫu in, chuyển loại, giao hẳn bước
    extras.decorateDetail(ctx, svc, me, x, out, { type: t, actor });
    res.json(out);
  });

  // Giao hẳn bước cho người khác (chuyển quyền duyệt)
  r.post('/:id/transfer-step', ah(async (req, res) => {
    const x = loadReq(req);
    const { user_id: to, note } = validate(req.body, { user_id: { type: 'int', required: true, label: 'Người nhận' }, note: { type: 'string', max: 4000 } });
    const out = svc.tx(() => svc.transferStep(req.user, x, to, note));
    audit.log(req, 'request.transfer_step', 'request', x.id, `Giao bước của đề xuất ${x.code} cho ${svc.nameOf(to)}${out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : ''}`, { to, note, on_behalf_of: out.onBehalf || null });
    res.json({ ok: true });
  }));

  r.put('/:id', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.requester_id !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người đề xuất được sửa');
    if (!['draft', 'returned'].includes(x.status)) throw badRequest('Chỉ sửa được đề xuất nháp hoặc bị trả lại bổ sung');
    const body = req.body || {};
    const base = validate(body, baseSchema, { partial: true });
    const t = svc.getType(x.type_id);
    const fields = t ? t.fields : parseJson(x.fields, []);
    const upd = { updated_at: T() };
    if (base.title !== undefined) upd.title = base.title;
    if (base.urgent !== undefined) upd.urgent = base.urgent ? 1 : 0;
    let newData = null;
    if (body.data !== undefined) {
      newData = F.validateData(fields, body.data, db, { draft: !body.submit, base: parseJson(x.data, {}), tables: ctx.tablesService, checkFiles: svc.fileChecker(req.user, x.id) });
      upd.data = JSON.stringify(newData); upd.fields = JSON.stringify(fields);
    }
    if (body.approver_choices !== undefined && t) upd.approver_choices = JSON.stringify(svc.normChoices(t, body.approver_choices, x.requester_id));
    if (body.sla_overrides !== undefined && t) upd.sla_overrides = JSON.stringify(t.sla_editable ? svc.normSlaOverrides(t, body.sla_overrides) : {});
    const result = svc.tx(() => {
      db.update('req_requests', x.id, upd);
      if (base.followers) svc.setFollowers(x.id, base.followers, x.requester_id);
      if (base.file_ids && base.file_ids.length) files.attach(req.user, base.file_ids, 'request', x.id);
      if (newData) svc.attachFieldFiles(req.user, fields, x.id, newData);
      svc.hist(x.id, req.user.id, 'update', 'cập nhật nội dung đề xuất');
      return body.submit ? svc.submit(req.user, svc.get(x.id)) : svc.get(x.id);
    });
    audit.log(req, body.submit ? 'request.submit' : 'request.update', 'request', x.id,
      `${body.submit ? 'Gửi' : 'Cập nhật'} đề xuất: ${result.code || ''}${result.counter_label ? ` (số ${result.counter_label})` : ''} ${result.title}`);
    res.json({ ok: true, status: result.status, code: result.code, counter_label: result.counter_label });
  }));

  r.delete('/:id', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.requester_id !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người đề xuất được xóa');
    if (x.status !== 'draft') throw badRequest('Chỉ xóa được đề xuất nháp. Đề xuất đã gửi hãy dùng chức năng Hủy.');
    db.update('req_requests', x.id, { deleted_at: T() });
    audit.log(req, 'request.delete', 'request', x.id, `Xóa đề xuất nháp: ${x.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ XỬ LÝ
  r.post('/:id/submit', ah(async (req, res) => {
    const x = loadReq(req);
    const after = svc.tx(() => svc.submit(req.user, x));
    audit.log(req, 'request.submit', 'request', x.id, `Gửi đề xuất: ${after.code}${after.counter_label ? ` (số ${after.counter_label})` : ''} ${x.title}`);
    res.json({ ok: true, status: after.status, code: after.code, counter_label: after.counter_label });
  }));
  // Đánh dấu sao (mỗi người tự gắn cho mình) — body { starred: true|false }; không gửi → đảo trạng thái
  r.post('/:id/star', ah(async (req, res) => {
    const x = loadReq(req);
    const { starred } = validate(req.body, { starred: { type: 'bool' } });
    const want = starred === undefined || starred === null ? !svc.isStarred(x.id, req.user.id) : !!starred;
    if (want) db.run('INSERT OR IGNORE INTO req_stars (request_id, user_id, created_at) VALUES (?, ?, ?)', x.id, req.user.id, T());
    else db.run('DELETE FROM req_stars WHERE request_id = ? AND user_id = ?', x.id, req.user.id);
    audit.log(req, want ? 'request.star' : 'request.unstar', 'request', x.id, `${want ? 'Đánh dấu' : 'Bỏ đánh dấu'} đề xuất ${x.code || ''} ${x.title}`);
    res.json({ ok: true, starred: want });
  }));
  r.post('/:id/approve', ah(async (req, res) => {
    const x = loadReq(req);
    const { note, data } = validate(req.body, { note: { type: 'string', max: 4000 }, data: { type: 'json' } });
    const out = svc.tx(() => svc.approve(req.user, x, note, data && typeof data === 'object' ? data : null));
    const ob = out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : '';
    audit.log(req, 'request.approve', 'request', x.id, `Duyệt đề xuất: ${x.code} ${x.title}${ob}`, { note, final: out.final, on_behalf_of: out.onBehalf || null });
    res.json({ ok: true, ...out, status: svc.get(x.id).status });
  }));
  r.post('/:id/reject', ah(async (req, res) => {
    const x = loadReq(req);
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 4000, label: 'Lý do từ chối' } });
    const out = svc.tx(() => svc.reject(req.user, x, note)) || {};
    audit.log(req, 'request.reject', 'request', x.id, `Từ chối đề xuất: ${x.code} ${x.title}${out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : ''}`, { note, on_behalf_of: out.onBehalf || null });
    res.json({ ok: true });
  }));
  r.post('/:id/return', ah(async (req, res) => {
    const x = loadReq(req);
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 4000, label: 'Nội dung yêu cầu bổ sung' } });
    const out = svc.tx(() => svc.giveBack(req.user, x, note)) || {};
    audit.log(req, 'request.return', 'request', x.id, `Trả lại đề xuất: ${x.code} ${x.title}${out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : ''}`, { note, on_behalf_of: out.onBehalf || null });
    res.json({ ok: true });
  }));
  r.post('/:id/forward', ah(async (req, res) => {
    const x = loadReq(req);
    const { user_id: to, note } = validate(req.body, { user_id: { type: 'int', required: true, label: 'Người nhận' }, note: { type: 'string', max: 4000 } });
    const out = svc.tx(() => svc.forward(req.user, x, to, note)) || {};
    audit.log(req, 'request.forward', 'request', x.id, `Chuyển tiếp đề xuất ${x.code} cho ${svc.nameOf(to)}${out.onBehalf ? ` — thay mặt ${svc.nameOf(out.onBehalf)}` : ''}`, { to, note, on_behalf_of: out.onBehalf || null });
    res.json({ ok: true });
  }));
  r.post('/:id/invalidate', ah(async (req, res) => {
    const x = loadReq(req);
    if (!rbac.can(req.user, PERM.invalidate)) throw forbidden('Bạn không có quyền vô hiệu hóa đề xuất');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do vô hiệu hóa' } });
    svc.tx(() => svc.invalidate(req.user, x, reason));
    audit.log(req, 'request.invalidate', 'request', x.id, `Vô hiệu hóa đề xuất đã duyệt: ${x.code} ${x.title}`, { reason });
    res.json({ ok: true });
  }));
  // Tạo công việc từ đề xuất đã duyệt (module Công việc) — liên kết hai chiều
  r.post('/:id/tasks', ah(async (req, res) => {
    const x = loadReq(req);
    if (!ctx.tasksService) throw badRequest('Module Công việc chưa được kích hoạt');
    if (!rbac.can(req.user, 'tasks.create')) throw forbidden('Bạn không có quyền giao việc');
    if (x.status !== 'approved') throw badRequest('Chỉ tạo công việc từ đề xuất đã được phê duyệt');
    const data = validate(req.body, {
      title: { type: 'string', required: true, max: 500, label: 'Tên công việc' }, assignee_id: { type: 'int', required: true, label: 'Người chủ trì' },
      due_date: { type: 'string', max: 25 }, description: { type: 'string', max: 20000 },
      collaborators: { type: 'array', of: 'int' }, followers: { type: 'array', of: 'int' },
    });
    if (!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, data.assignee_id)) throw badRequest('Người chủ trì không tồn tại hoặc đã ngừng hoạt động');
    const taskId = db.tx(() => {
      const id = ctx.tasksService.create(req.user, {
        ...data, description: data.description || `Thực hiện theo đề xuất ${x.code}${x.counter_label ? ` (số ${x.counter_label})` : ''}: ${x.title}`,
        source_type: 'request', source_id: x.id,
      });
      db.run('INSERT OR IGNORE INTO req_task_links (request_id, task_id, created_by, created_at) VALUES (?, ?, ?, ?)', x.id, id, req.user.id, T());
      svc.hist(x.id, req.user.id, 'task', `tạo công việc “${data.title}” giao ${svc.nameOf(data.assignee_id)} chủ trì`);
      return id;
    });
    if (x.requester_id !== req.user.id) svc.notifyReq(x, [x.requester_id], `${req.user.full_name} tạo công việc từ đề xuất`, data.title, req.user.id);
    audit.log(req, 'task.create', 'task', taskId, `Tạo công việc từ đề xuất ${x.code}: ${data.title}`, { request_id: x.id });
    res.json({ id: taskId });
  }));
  r.post('/:id/add-approvers', ah(async (req, res) => {
    const x = loadReq(req);
    const { user_ids: ids, note } = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Người duyệt bổ sung' }, note: { type: 'string', max: 4000 } });
    if (!ids.length) throw badRequest('Cần chọn người duyệt bổ sung');
    const added = svc.tx(() => svc.addApprovers(req.user, x, ids, note));
    audit.log(req, 'request.add_approver', 'request', x.id, `Bổ sung người duyệt đề xuất ${x.code}: ${added.map(svc.nameOf).join(', ')}`);
    res.json({ ok: true, added });
  }));
  r.post('/:id/cancel', ah(async (req, res) => {
    const x = loadReq(req);
    const { reason } = validate(req.body, { reason: { type: 'string', max: 2000 } });
    svc.tx(() => svc.cancel(req.user, x, reason));
    audit.log(req, 'request.cancel', 'request', x.id, `Hủy đề xuất: ${x.code} ${x.title}`, { reason });
    res.json({ ok: true });
  }));
  r.put('/:id/followers', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.requester_id !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người đề xuất được thay đổi người theo dõi');
    const { user_ids: ids } = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Người theo dõi' } });
    const before = new Set(svc.followerIds(x.id));
    db.tx(() => {
      svc.setFollowers(x.id, ids, x.requester_id);
      svc.hist(x.id, req.user.id, 'followers', 'cập nhật người theo dõi');
    });
    const added = svc.followerIds(x.id).filter((id) => !before.has(id));
    if (added.length && x.status !== 'draft') svc.notifyReq(x, added, `${req.user.full_name} thêm bạn theo dõi đề xuất`, null, req.user.id);
    audit.log(req, 'request.followers', 'request', x.id, `Cập nhật người theo dõi đề xuất ${x.code || x.title}`);
    res.json({ ok: true });
  }));

  // Đợt 3: liên kết, chuyển loại, nhãn, xuất Excel theo nhóm, trường bảng, khóa tệp, ký điện tử, mẫu in Word
  extras.routes(r, ctx, svc, { loadReq, listQuery });
}
