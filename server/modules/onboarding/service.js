'use strict';
/**
 * Nghiệp vụ module HỘI NHẬP – NGHỈ VIỆC: xác định người phụ trách đầu mục (vai trò / người cụ thể / quản lý trực tiếp
 * của nhân sự / chính nhân sự), hạn theo ngày làm việc, giao công việc qua ctx.tasksService, đồng bộ trạng thái đầu mục
 * theo trạng thái công việc, tính tiến độ quy trình.
 */
const { now, today, badRequest, notFound, conflict } = require('../../core/http');

const PERM = { manage: 'onboarding.manage' };
const KINDS = { onboard: 'Hội nhập', offboard: 'Nghỉ việc, chuyển công tác' };
const KIND_PREFIX = { onboard: 'Hội nhập', offboard: 'Nghỉ việc' };
const OWNER_TYPES = { role: 'Theo vai trò', user: 'Người cụ thể', manager: 'Quản lý trực tiếp của nhân sự', employee: 'Chính nhân sự' };
const ITEM_STATUS = { pending: 'Đang chờ', open: 'Đang thực hiện', done: 'Hoàn thành', skipped: 'Bỏ qua' };
/** Loại đầu mục: task – giao công việc cho người phụ trách; read_ack – người mới đọc tài liệu và xác nhận;
 *  form – người mới điền biểu mẫu thông tin cá nhân (tạo đề xuất cập nhật hồ sơ, Phòng HCTH duyệt). */
const ITEM_KINDS = { task: 'Công việc giao người phụ trách', read_ack: 'Người mới đọc tài liệu và xác nhận', form: 'Người mới điền biểu mẫu thông tin cá nhân' };
/** Trường hồ sơ mặc định của biểu mẫu thông tin cá nhân (khóa trường của module Hồ sơ nhân sự). */
const DEFAULT_FORM_FIELDS = ['birth_place', 'hometown', 'ethnicity', 'religion', 'permanent_address', 'current_address', 'emergency_name', 'emergency_relation', 'emergency_phone',
  'id_number', 'id_issue_date', 'id_issue_place', 'social_insurance_no', 'tax_code', 'bank_account', 'bank_name', 'education_level', 'major', 'political_theory', 'it_level', 'foreign_language'];
const SELF_KINDS = ['read_ack', 'form'];
const OPEN_ITEM = ['open', 'pending'];
const PROC_STATUS = { active: 'Đang thực hiện', done: 'Hoàn thành', cancelled: 'Đã hủy' };
const OPEN_TASK = ['todo', 'doing', 'review'];

const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');

function makeService(ctx) {
  const { db, rbac, calendar } = ctx;

  const canManage = (user) => rbac.can(user, PERM.manage);
  const userRow = (uid) => (uid ? db.get(`SELECT u.id, u.full_name, u.username, u.department_id, u.status, u.joined_at, u.manager_id, u.title,
                                           d.name AS department_name, p.name AS position_name
                                         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id
                                         WHERE u.id = ? AND u.deleted_at IS NULL`, uid) : null);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const isActiveUser = (uid) => !!(uid && db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, uid));
  const roles = () => db.all('SELECT code, name FROM roles ORDER BY id');
  const roleName = (code) => (db.get('SELECT name FROM roles WHERE code = ?', code) || {}).name || code;

  // ------------------------------------------------------------------ Mẫu quy trình
  const getTemplate = (id) => (id ? db.get('SELECT * FROM ob_templates WHERE id = ? AND deleted_at IS NULL', id) : null);
  const templateItems = (tid) => db.all(`SELECT i.*, u.full_name AS owner_user_name FROM ob_template_items i LEFT JOIN users u ON u.id = i.owner_user_id
                                         WHERE i.template_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.id`, tid);

  /** Hạn đầu mục: n ngày làm việc sau ngày bắt đầu (n = 0 → chính ngày bắt đầu). */
  const dueDate = (start, n) => (Number(n) > 0 ? calendar.addWorkingDays(start, Number(n)) : start);

  /**
   * Xác định người phụ trách đầu mục cho một nhân sự.
   * role: người đang hoạt động đầu tiên có vai trò (ưu tiên tài khoản cá nhân hơn tài khoản quản trị chung, bỏ qua chính nhân sự);
   * manager: quản lý trực tiếp (users.manager_id, không có → trưởng phòng); employee: chính nhân sự; user: người được chọn.
   */
  function resolveOwner(item, employeeId) {
    if (SELF_KINDS.includes(item.item_kind)) return { owner_id: employeeId, basis: 'Chính người mới thực hiện' };
    switch (item.owner_type) {
      case 'user':
        return isActiveUser(item.owner_user_id)
          ? { owner_id: item.owner_user_id, basis: 'Người được chỉ định' }
          : { owner_id: null, basis: 'Người được chỉ định không còn hoạt động' };
      case 'manager': {
        const m = rbac.directManagerOf(employeeId);
        return m && m !== employeeId ? { owner_id: m, basis: 'Quản lý trực tiếp của nhân sự' } : { owner_id: null, basis: 'Nhân sự chưa có quản lý trực tiếp, trưởng phòng' };
      }
      case 'employee':
        return { owner_id: employeeId, basis: 'Chính nhân sự' };
      case 'role': {
        const r = db.get(`SELECT u.id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
                          WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND u.id <> ?
                          ORDER BY CASE WHEN lower(u.username) = 'admin' THEN 1 ELSE 0 END, COALESCE(u.sort_order, 100), u.id LIMIT 1`, item.owner_role, employeeId || 0);
        return r ? { owner_id: r.id, basis: `Vai trò ${roleName(item.owner_role)}` } : { owner_id: null, basis: `Chưa có người giữ vai trò ${roleName(item.owner_role)}` };
      }
      default:
        return { owner_id: null, basis: 'Chưa xác định' };
    }
  }
  /** Xem trước các đầu mục sẽ tạo (người phụ trách, hạn) khi khởi tạo quy trình. */
  function preview(template, employeeId, startDate) {
    return templateItems(template.id).map((it) => {
      const o = resolveOwner(it, employeeId);
      return {
        template_item_id: it.id, title: it.title, description: it.description, owner_type: it.owner_type, owner_role: it.owner_role,
        owner_user_id: it.owner_user_id, due_days: it.due_days, due_date: dueDate(startDate, it.due_days), require_approval: it.require_approval,
        item_kind: it.item_kind || 'task', doc_url: it.doc_url || null, form_fields: it.form_fields || null,
        owner_id: o.owner_id, owner_name: nameOf(o.owner_id), basis: o.basis,
      };
    });
  }

  // ------------------------------------------------------------------ Quy trình
  const getProcess = (id) => (id ? db.get('SELECT * FROM ob_processes WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getItem = (id) => (id ? db.get('SELECT * FROM ob_items WHERE id = ?', id) : null);
  const hasTasksTable = () => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks'`);
  const processItems = (pid) => (hasTasksTable()
    ? db.all(`SELECT i.*, u.full_name AS owner_name, ud.full_name AS done_by_name,
                t.status AS task_status, t.deleted_at AS task_deleted_at, t.due_date AS task_due, t.progress AS task_progress
              FROM ob_items i LEFT JOIN users u ON u.id = i.owner_id LEFT JOIN users ud ON ud.id = i.done_by
              LEFT JOIN tasks t ON t.id = i.task_id
              WHERE i.process_id = ? ORDER BY i.sort_order, i.id`, pid)
    : db.all(`SELECT i.*, u.full_name AS owner_name, ud.full_name AS done_by_name FROM ob_items i
              LEFT JOIN users u ON u.id = i.owner_id LEFT JOIN users ud ON ud.id = i.done_by
              WHERE i.process_id = ? ORDER BY i.sort_order, i.id`, pid));
  const ownsItem = (pid, uid) => !!db.get('SELECT 1 FROM ob_items WHERE process_id = ? AND owner_id = ?', pid, uid);

  function canView(user, p) {
    if (!p || !user) return false;
    if (canManage(user) || p.employee_id === user.id || p.created_by === user.id || p.manager_id === user.id) return true;
    if (ownsItem(p.id, user.id)) return true;
    return rbac.manages(user, p.employee_id);
  }
  /** Quản lý một quy trình (thêm đầu mục, bỏ qua, hủy): người có quyền onboarding.manage hoặc người khởi tạo. */
  const canManageProcess = (user, p) => !!p && (canManage(user) || p.created_by === user.id);
  function visibleWhere(user, a = 'p') {
    if (canManage(user)) return { where: '1=1', params: [] };
    const u = user.id;
    let where = `(${a}.employee_id = ? OR ${a}.created_by = ? OR ${a}.manager_id = ? OR EXISTS (SELECT 1 FROM ob_items x WHERE x.process_id = ${a}.id AND x.owner_id = ?)
                  OR EXISTS (SELECT 1 FROM users eu WHERE eu.id = ${a}.employee_id AND eu.manager_id = ?)`;
    const params = [u, u, u, u, u];
    if (user.managedDeptIds && user.managedDeptIds.length) {
      where += ` OR ${a}.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`;
      params.push(...user.managedDeptIds);
    }
    return { where: `${where})`, params };
  }
  function progress(pid) {
    const rows = db.all('SELECT status, due_date FROM ob_items WHERE process_id = ?', pid);
    const td = today();
    const total = rows.length;
    const done = rows.filter((r) => r.status === 'done').length;
    const skipped = rows.filter((r) => r.status === 'skipped').length;
    const open = rows.filter((r) => OPEN_ITEM.includes(r.status)).length;
    const pending = rows.filter((r) => r.status === 'pending').length;
    const overdue = rows.filter((r) => OPEN_ITEM.includes(r.status) && r.due_date && r.due_date < td).length;
    const base = total - skipped;
    return { total, done, skipped, open, pending, overdue, pct: base > 0 ? Math.round((done / base) * 100) : (total ? 100 : 0) };
  }
  function hist(pid, uid, action, text) {
    db.run('INSERT INTO ob_history (process_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', pid, uid || null, action, String(text || '').slice(0, 2000), now());
  }
  const watchers = (pid) => {
    const p = getProcess(pid);
    if (!p) return [];
    return [...new Set([p.created_by, p.employee_id, p.manager_id, ...db.all('SELECT DISTINCT owner_id FROM ob_items WHERE process_id = ? AND owner_id IS NOT NULL', pid).map((r) => r.owner_id)].filter(Boolean))];
  };
  const hrIds = () => rbac.usersWithPerm(PERM.manage, { exact: true });

  /** Giao công việc cho người phụ trách đầu mục (cần module Công việc). Trả về id công việc hoặc null. */
  function createTask(user, p, item) {
    const ts = ctx.tasksService;
    if (!ts || typeof ts.create !== 'function' || !item.owner_id) return null;
    if (SELF_KINDS.includes(item.item_kind)) return null;
    const emp = userRow(p.employee_id) || { full_name: '' };
    const desc = [
      item.description || '',
      `Đầu mục thuộc quy trình ${KINDS[p.kind].toLowerCase()} “${p.template_name || ''}” của ${emp.full_name}${emp.department_name ? ` (${emp.department_name})` : ''}, ngày bắt đầu ${fmtD(p.start_date)}.`,
      'Báo cáo kết quả công việc này để đầu mục tự chuyển sang “Hoàn thành” trong mục Hội nhập – nghỉ việc.',
    ].filter(Boolean).join('\n\n');
    return ts.create(user, {
      title: `${KIND_PREFIX[p.kind]}: ${item.title} – ${emp.full_name}`.slice(0, 500),
      description: desc, assignee_id: item.owner_id, priority: 'normal', start_date: today() < item.due_date ? today() : item.due_date,
      due_date: item.due_date, require_approval: item.require_approval ? 1 : 0, source_type: 'onboarding', source_id: p.id,
    });
  }

  /** Cập nhật trạng thái quy trình theo đầu mục: hết đầu mục mở → hoàn thành; có đầu mục mở lại → đang thực hiện. */
  function refreshProcess(pid, actorId) {
    const p = getProcess(pid);
    if (!p || p.status === 'cancelled') return;
    const pr = progress(pid);
    if (p.status === 'active' && pr.total > 0 && pr.open === 0) {
      db.update('ob_processes', pid, { status: 'done', completed_at: now(), updated_at: now() });
      hist(pid, actorId, 'complete', 'hoàn thành toàn bộ đầu mục, quy trình kết thúc');
      ctx.notify.send([p.created_by, p.manager_id, ...(p.kind === 'onboard' ? [p.employee_id] : [])], {
        type: 'onboarding.done', title: `Hoàn thành quy trình ${KINDS[p.kind].toLowerCase()}: ${nameOf(p.employee_id)}`,
        link: `/onboarding/${pid}`, entity: 'ob_process', entityId: pid, actorId,
      });
    } else if (p.status === 'done' && pr.open > 0) {
      db.update('ob_processes', pid, { status: 'active', completed_at: null, updated_at: now() });
      hist(pid, actorId, 'reopen', 'có đầu mục mở lại, quy trình tiếp tục');
    }
  }

  /** Trạng thái đầu mục tương ứng với trạng thái công việc liên kết. */
  const itemStatusForTask = (taskStatus) => (taskStatus === 'done' ? 'done' : taskStatus === 'cancelled' ? 'skipped' : 'open');

  /** Áp trạng thái công việc vào đầu mục (dùng cho sự kiện task.status và đối soát khi mở quy trình). */
  function applyTaskStatus(item, task, actorId) {
    if (!item) return false;
    if (!task || task.deleted_at) {
      if (!item.task_id) return false;
      db.update('ob_items', item.id, { task_id: null, note: 'Công việc liên kết đã bị xóa, cần giao lại', updated_at: now() });
      hist(item.process_id, actorId, 'task.deleted', `công việc của đầu mục “${item.title}” đã bị xóa`);
      return true;
    }
    const to = itemStatusForTask(task.status);
    if (to === item.status) return false;
    const upd = { status: to, updated_at: now() };
    if (to === 'done') Object.assign(upd, { done_at: task.completed_at || now(), done_by: actorId || task.assignee_id });
    else if (to === 'open') Object.assign(upd, { done_at: null, done_by: null });
    else if (to === 'skipped') Object.assign(upd, { done_at: null, done_by: actorId || null, note: 'Công việc liên kết đã bị hủy' });
    db.update('ob_items', item.id, upd);
    hist(item.process_id, actorId, `item.${to}`, `${to === 'done' ? 'hoàn thành' : to === 'skipped' ? 'bỏ qua (công việc bị hủy)' : 'mở lại'} đầu mục “${item.title}” theo công việc #${task.id}`);
    return true;
  }
  /** Đối soát toàn bộ đầu mục của quy trình với công việc (phòng khi sự kiện bị lỡ). */
  function reconcile(pid) {
    if (!hasTasksTable()) return;
    const items = db.all('SELECT * FROM ob_items WHERE process_id = ? AND task_id IS NOT NULL', pid);
    if (!items.length) return;
    let changed = false;
    db.tx(() => {
      for (const it of items) {
        const t = db.get('SELECT id, status, deleted_at, completed_at, assignee_id FROM tasks WHERE id = ?', it.task_id);
        if (applyTaskStatus(it, t, null)) changed = true;
      }
      if (changed) refreshProcess(pid, null);
    });
  }

  /** Đầu mục có công việc đang mở (trạng thái do module Công việc quyết định). */
  function hasActiveTask(item) {
    if (!item || !item.task_id || !hasTasksTable()) return false;
    const t = db.get('SELECT status, deleted_at FROM tasks WHERE id = ?', item.task_id);
    return !!t && !t.deleted_at && OPEN_TASK.includes(t.status);
  }

  function checkStart(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw badRequest('Ngày bắt đầu không hợp lệ');
  }

  /** Mẫu hội nhập mặc định: cấu hình onboarding.default_template_id, không có thì mẫu hội nhập đang áp dụng đầu tiên. */
  function defaultTemplateId(kind = 'onboard') {
    const cfg = Number(ctx.settings.get(`onboarding.default_${kind}_template_id`, 0)) || 0;
    if (cfg && db.get('SELECT 1 FROM ob_templates WHERE id = ? AND active = 1 AND deleted_at IS NULL AND kind = ?', cfg, kind)) return cfg;
    const t = db.get('SELECT id FROM ob_templates WHERE kind = ? AND active = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1', kind);
    return t ? t.id : null;
  }
  /** Ngày hết thử việc gợi ý: hợp đồng thử việc (module Hồ sơ nhân sự) đang hiệu lực của nhân sự. */
  function probationFromContracts(employeeId) {
    if (!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hrm_contracts'`)) return null;
    const c = db.get(`SELECT end_date FROM hrm_contracts WHERE user_id = ? AND deleted_at IS NULL AND end_date IS NOT NULL AND end_date >= ?
                      AND lower(COALESCE(contract_type, '')) LIKE '%thử việc%' ORDER BY end_date DESC LIMIT 1`, employeeId, today());
    return c ? c.end_date : null;
  }

  /**
   * KHỞI TẠO QUY TRÌNH (dùng chung cho API và module khác, VD Tuyển dụng khởi tạo cho người trúng tuyển).
   *   start(actor, { employee_id, start_date, template_id?, note?, probation_end?, owners? }) → { id, items, tasks }
   * actor: người dùng thực hiện (đối tượng req.user hoặc id). template_id bỏ trống → mẫu hội nhập mặc định.
   * Người gọi tự kiểm quyền nghiệp vụ. Ném lỗi (400/404/409) khi dữ liệu không hợp lệ hoặc nhân sự đang có quy trình cùng loại.
   */
  function start(actor, data = {}) {
    const user = typeof actor === 'object' && actor ? actor : (ctx.auth && typeof ctx.auth.loadUser === 'function' ? ctx.auth.loadUser(Number(actor)) : null);
    if (!user || !user.id) throw badRequest('Thiếu người khởi tạo quy trình');
    const employeeId = Number(data.employee_id || data.employeeId);
    const startDate = String(data.start_date || data.startDate || today()).slice(0, 10);
    checkStart(startDate);
    const tplId = Number(data.template_id || data.templateId) || defaultTemplateId('onboard');
    const tpl = getTemplate(tplId);
    if (!tpl || !tpl.active) throw notFound('Không tìm thấy mẫu quy trình đang áp dụng');
    const emp = userRow(employeeId);
    if (!emp) throw notFound('Không tìm thấy nhân sự');
    if (tpl.kind === 'onboard' && emp.status !== 'active') throw badRequest('Tài khoản nhân sự đang bị khóa. Mở khóa tài khoản trước khi khởi tạo quy trình hội nhập.');
    if (db.get(`SELECT 1 FROM ob_processes WHERE employee_id = ? AND kind = ? AND status = 'active' AND deleted_at IS NULL`, emp.id, tpl.kind)) {
      throw conflict(`${emp.full_name} đang có quy trình ${KINDS[tpl.kind].toLowerCase()} chưa hoàn thành`);
    }
    const probation = data.probation_end || data.probationEnd || (tpl.kind === 'onboard' ? probationFromContracts(emp.id) : null);
    if (probation && (!/^\d{4}-\d{2}-\d{2}$/.test(String(probation)) || probation < startDate)) throw badRequest('Ngày hết thử việc phải sau ngày bắt đầu');
    const items = preview(tpl, emp.id, startDate);
    if (!items.length) throw badRequest('Mẫu quy trình chưa có đầu mục nào');
    const overrides = data.owners && typeof data.owners === 'object' ? data.owners : {};
    for (const it of items) {
      const o = Number(overrides[it.template_item_id]) || 0;
      if (o && !SELF_KINDS.includes(it.item_kind)) {
        if (!isActiveUser(o)) throw badRequest(`Người phụ trách đầu mục “${it.title}” không hợp lệ`);
        it.owner_id = o;
      }
    }
    const managerId = rbac.directManagerOf(emp.id) || null;
    const endDate = items.reduce((m, i) => (i.due_date > m ? i.due_date : m), startDate);
    const t = now();
    let taskCount = 0;
    const pid = db.tx(() => {
      const id = db.insert('ob_processes', {
        kind: tpl.kind, template_id: tpl.id, template_name: tpl.name, employee_id: emp.id, department_id: emp.department_id || null,
        manager_id: managerId, start_date: startDate, end_date: endDate, status: 'active', note: data.note || null, probation_end: probation || null,
        created_by: user.id, created_at: t, updated_at: t,
      });
      const p = getProcess(id);
      items.forEach((it, idx) => {
        const self = SELF_KINDS.includes(it.item_kind);
        const iid = db.insert('ob_items', {
          process_id: id, template_item_id: it.template_item_id, sort_order: idx + 1, title: it.title, description: it.description || null,
          owner_type: self ? 'employee' : it.owner_type, owner_role: it.owner_role || null, owner_id: it.owner_id || null, due_date: it.due_date,
          require_approval: it.require_approval ? 1 : 0, status: self ? 'pending' : 'open', note: it.owner_id ? null : 'Chưa xác định người phụ trách',
          item_kind: it.item_kind || 'task', doc_url: it.doc_url || null, form_fields: it.form_fields || null,
          created_at: t, updated_at: t,
        });
        const taskId = createTask(user, p, getItem(iid));
        if (taskId) { db.update('ob_items', iid, { task_id: taskId }); taskCount++; }
      });
      hist(id, user.id, 'create', `khởi tạo quy trình ${KINDS[tpl.kind].toLowerCase()} theo mẫu “${tpl.name}”, ${items.length} đầu mục, giao ${taskCount} công việc`);
      return id;
    });
    ctx.notify.send([emp.id, managerId], {
      type: 'onboarding.start',
      title: tpl.kind === 'onboard' ? `Bắt đầu quy trình hội nhập: ${emp.full_name}` : `Bắt đầu quy trình nghỉ việc, chuyển công tác: ${emp.full_name}`,
      body: `Ngày bắt đầu ${fmtD(startDate)}, ${items.length} đầu mục`, link: `/onboarding/${pid}`, entity: 'ob_process', entityId: pid, actorId: user.id,
    });
    ctx.audit.log({ user }, 'onboarding.process.create', 'ob_process', pid, `Khởi tạo ${KINDS[tpl.kind].toLowerCase()}: ${emp.full_name}`, { template_id: tpl.id, tasks: taskCount });
    return { id: pid, items: items.length, tasks: taskCount };
  }

  /** Kết quả duyệt đề xuất cập nhật hồ sơ (module Hồ sơ nhân sự) của đầu mục biểu mẫu. */
  function onChangeDecided({ id, status, source, source_id: sourceId, actor_id: actorId, note } = {}) {
    if (source !== 'onboarding' || !sourceId) return;
    const item = db.get('SELECT * FROM ob_items WHERE id = ? AND change_request_id = ?', sourceId, id);
    if (!item || item.status === 'done' || item.status === 'skipped') return;
    const p = getProcess(item.process_id);
    if (!p || p.status === 'cancelled') return;
    db.tx(() => {
      if (status === 'approved') {
        db.update('ob_items', item.id, { status: 'done', done_at: now(), done_by: actorId || null, note: 'Phòng HCTH đã duyệt thông tin khai báo', updated_at: now() });
        hist(p.id, actorId, 'item.done', `Phòng HCTH duyệt thông tin cá nhân, hoàn thành đầu mục “${item.title}”`);
      } else {
        db.update('ob_items', item.id, { status: 'open', change_request_id: null, note: status === 'rejected' ? `Phòng HCTH trả lại: ${note || 'đề nghị khai báo lại'}` : 'Đề xuất đã hủy, cần khai báo lại', updated_at: now() });
        hist(p.id, actorId, 'item.returned', `đề xuất thông tin cá nhân của đầu mục “${item.title}” ${status === 'rejected' ? 'bị trả lại' : 'đã hủy'}`);
        if (status === 'rejected') ctx.notify.send([p.employee_id], { type: 'onboarding.item', title: `Cần khai báo lại: ${item.title}`, body: note || '', link: `/onboarding/${p.id}`, entity: 'ob_process', entityId: p.id, actorId });
      }
      refreshProcess(p.id, actorId);
    });
  }

  /** Nhắc trước ngày hết thử việc (onboarding.probation_remind_days, mặc định 7 ngày): quản lý trực tiếp, người khởi tạo, Phòng HCTH. */
  function runProbationReminders() {
    const days = Number(ctx.settings.get('onboarding.probation_remind_days', 7)) || 7;
    const td = today();
    const hi = calendar.ymd(new Date(calendar.parse(td).getTime() + days * 86400000));
    const rows = db.all(`SELECT p.*, e.full_name AS employee_name FROM ob_processes p JOIN users e ON e.id = p.employee_id
                         WHERE p.deleted_at IS NULL AND p.kind = 'onboard' AND p.status <> 'cancelled' AND p.probation_end IS NOT NULL
                           AND p.probation_end >= ? AND p.probation_end <= ? AND e.status = 'active' AND e.deleted_at IS NULL`, td, hi);
    let sent = 0;
    for (const p of rows) {
      const ins = db.run('INSERT OR IGNORE INTO ob_reminders (process_id, kind, due_date, sent_at) VALUES (?, ?, ?, ?)', p.id, 'probation', p.probation_end, now());
      if (!ins.changes) continue;
      const left = Math.round((calendar.parse(p.probation_end) - calendar.parse(td)) / 86400000);
      ctx.notify.send([p.manager_id, p.created_by, ...hrIds()].filter((x) => x && x !== p.employee_id), {
        type: 'onboarding.probation', title: `Sắp hết thời gian thử việc: ${p.employee_name}`,
        body: `Hết thử việc ngày ${fmtD(p.probation_end)} (còn ${left} ngày). Đề nghị nhận xét, đánh giá kết quả thử việc và tham mưu ký hợp đồng.`,
        link: `/onboarding/${p.id}`, entity: 'ob_process', entityId: p.id,
      });
      sent++;
    }
    return { sent };
  }

  return {
    PERM, KINDS, OWNER_TYPES, ITEM_STATUS, PROC_STATUS, canManage, userRow, nameOf, isActiveUser, roles, roleName,
    getTemplate, templateItems, dueDate, resolveOwner, preview, getProcess, getItem, processItems, hasTasksTable, canView, canManageProcess, visibleWhere,
    progress, hist, watchers, hrIds, createTask, refreshProcess, applyTaskStatus, reconcile, hasActiveTask, checkStart, fmtD,
    ITEM_KINDS, SELF_KINDS, OPEN_ITEM, DEFAULT_FORM_FIELDS, defaultTemplateId, probationFromContracts,
    start, startProcess: start, onChangeDecided, runProbationReminders,
  };
}

module.exports = { makeService, PERM, KINDS, OWNER_TYPES, ITEM_STATUS, PROC_STATUS, ITEM_KINDS, SELF_KINDS, OPEN_ITEM, DEFAULT_FORM_FIELDS, fmtD };
