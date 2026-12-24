'use strict';
/**
 * Module CÔNG VIỆC (tương đương Base Wework):
 *  dự án/nhóm công việc, giao việc (1 người chủ trì + phối hợp + theo dõi), công việc con, checklist,
 *  cập nhật tiến độ, báo cáo kết quả → người giao duyệt (đánh giá chất lượng) / trả lại, đề nghị gia hạn,
 *  lịch sử, nhắc hạn & cảnh báo quá hạn tự động, thống kê theo người/phòng (dùng cho đánh giá KPI).
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const recurring = require('./recurring');
const { MIGRATION_004 } = require('./ext-schema');
const { makeExt } = require('./ext-service');
const { extRoutes } = require('./ext-routes');
const { projectRoutes } = require('./ext-project');
const { handover } = require('./handover');

const PERM = { create: 'tasks.create', viewAll: 'tasks.view_all', projectCreate: 'tasks.project.create', report: 'tasks.report', config: 'tasks.config' };
const STATUS = { todo: 'Chưa thực hiện', doing: 'Đang thực hiện', review: 'Chờ duyệt kết quả', done: 'Hoàn thành', cancelled: 'Đã hủy' };
const PRIORITY = { low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn' };
const MS_STATUS = { pending: 'Chưa đạt', done: 'Đã đạt', cancelled: 'Đã hủy' };

/** Cộng n ngày vào chuỗi ngày 'YYYY-MM-DD' hoặc ngày giờ 'YYYY-MM-DD HH:MM:SS' (giữ phần giờ). */
function shiftDate(s, n) {
  if (!s || !n) return s;
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  const p = (x) => String(x).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}${String(s).slice(10)}`;
}
const dayDiff = (a, b) => {
  const pa = String(a).slice(0, 10).split('-').map(Number); const pb = String(b).slice(0, 10).split('-').map(Number);
  return Math.round((new Date(pb[0], pb[1] - 1, pb[2]) - new Date(pa[0], pa[1] - 1, pa[2])) / 86400000);
};

/** Chuẩn hóa hạn: chỉ có ngày → 17:00 cùng ngày (hết giờ làm việc). */
function normDue(v, endTime = '17:00:00') {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const s = String(v).trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} ${endTime}`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  throw badRequest('Hạn hoàn thành không hợp lệ');
}

/** Thống kê công việc của một người trong kỳ (dùng cho module Đánh giá KPI). */
function statsForUser(ctx, userId, from, to) {
  const { db } = ctx;
  const rows = db.all(`SELECT id, status, due_date, submitted_at, completed_at, quality FROM tasks
                       WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' AND parent_id IS NULL
                       AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?`, userId, from, to);
  const nowStr = now();
  let completed = 0; let onTime = 0; let qualityOk = 0; let qualityRated = 0; let early = 0; let overdueOpen = 0;
  for (const t of rows) {
    const doneAt = t.submitted_at || t.completed_at;
    if (t.status === 'done') {
      completed++;
      if (doneAt && doneAt <= t.due_date) onTime++;
      if (doneAt && doneAt.slice(0, 10) < t.due_date.slice(0, 10)) early++;
      if (t.quality) { qualityRated++; if (t.quality === 'dat') qualityOk++; }
    } else if (t.due_date < nowStr) overdueOpen++;
  }
  const total = rows.length;
  const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : null);
  return {
    total, completed, onTime, early, overdueOpen, qualityOk, qualityRated,
    completionRate: pct(completed, total), onTimeRate: pct(onTime, total),
    qualityRate: pct(qualityOk, qualityRated || completed), earlyRate: pct(early, total),
  };
}

module.exports = {
  id: 'tasks',
  name: 'Công việc',
  icon: 'check-square',
  order: 10,
  nav: [{ path: '/tasks', label: 'Công việc', icon: 'check-square', order: 10 }],
  permissions: [
    { code: PERM.create, name: 'Giao việc / tạo công việc' },
    { code: PERM.projectCreate, name: 'Tạo dự án / nhóm công việc' },
    { code: PERM.viewAll, name: 'Xem toàn bộ công việc của cơ quan' },
    { code: PERM.report, name: 'Xem báo cáo thống kê công việc toàn cơ quan' },
    { code: PERM.config, name: 'Cấu hình phân hệ công việc (mã công việc, nhãn dùng chung, bắt buộc hạn và mô tả)' },
  ],
  roleDefaults: {
    director: [PERM.create, PERM.projectCreate, PERM.viewAll, PERM.report],
    manager: [PERM.create, PERM.projectCreate],
    hr: [PERM.create],
    clerk: [PERM.create],
    staff: [PERM.create],
  },
  statsForUser,
  STATUS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS task_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT, description TEXT,
  department_id INTEGER, owner_id INTEGER, visibility TEXT NOT NULL DEFAULT 'members',
  status TEXT NOT NULL DEFAULT 'active', color TEXT, start_date TEXT, end_date TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS task_project_members (
  project_id INTEGER NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', PRIMARY KEY (project_id, user_id));
CREATE TABLE IF NOT EXISTS task_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, sort_order INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER, section_id INTEGER, parent_id INTEGER,
  title TEXT NOT NULL, description TEXT, expected_output TEXT,
  assigner_id INTEGER, assignee_id INTEGER, department_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'todo', progress INTEGER NOT NULL DEFAULT 0,
  start_date TEXT, due_date TEXT, original_due_date TEXT,
  submitted_at TEXT, completed_at TEXT, result TEXT,
  quality TEXT, quality_note TEXT, approved_by INTEGER, approved_at TEXT,
  require_approval INTEGER NOT NULL DEFAULT 1,
  source_type TEXT, source_id INTEGER, sort_order INTEGER DEFAULT 0,
  reminded_at TEXT, overdue_notified_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assigner ON tasks(assigner_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_source ON tasks(source_type, source_id);
CREATE TABLE IF NOT EXISTS task_participants (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  role TEXT NOT NULL, PRIMARY KEY (task_id, user_id, role));
CREATE INDEX IF NOT EXISTS idx_task_part_user ON task_participants(user_id);
CREATE TABLE IF NOT EXISTS task_checklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  content TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, done_by INTEGER, done_at TEXT, sort_order INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS task_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_hist ON task_history(task_id);
CREATE TABLE IF NOT EXISTS task_extensions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  requested_by INTEGER, old_due TEXT, new_due TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER, decided_at TEXT, note TEXT, created_at TEXT);
`,
  }, recurring.MIGRATION, {
    // Mốc dự án (milestone) — hiển thị trên Gantt dạng hình thoi
    id: '003_milestones',
    sql: `
CREATE TABLE IF NOT EXISTS task_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_ms_project ON task_milestones(project_id, date);
`,
  }, MIGRATION_004],

  // Bàn giao khi nhân sự nghỉ/điều chuyển: chuyển các công việc đang mở của người `from` sang `to`
  handover,

  init(ctx) {
    const { db, rbac, entities, notify, scheduler, calendar } = ctx;
    const svc = makeService(ctx);
    ctx.tasksService = svc;
    ctx.tasksExt = makeExt(ctx, svc);
    ctx.tasksRecurring = recurring.setupRecurring(ctx);
    entities.register('task', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canView(user, svc.get(id)),
      canAttach: (user, id) => svc.canView(user, svc.get(id)),
      title: (id) => (svc.get(id) || {}).title,
      link: (id) => `/tasks/${id}`,
      watchers: (id) => svc.watchers(id),
    });
    // Tệp của trường tùy chỉnh kiểu "Tệp" (entity_id = id công việc)
    entities.register('task_cf', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: () => false,
      canAttach: (user, id) => { const t = svc.get(id); return svc.canWork(user, t); },
      canDeleteFile: (user, id) => { const t = svc.get(id); return svc.canWork(user, t); },
      title: (id) => (svc.get(id) || {}).title,
      link: (id) => `/tasks/${id}`,
    });
    const isProjectMember = (user, p) => !!p && (svc.canManageProject(user, p) || !!svc.projectRole(p.id, user.id));
    entities.register('task_project', {
      canView: (user, id) => svc.canViewProject(user, svc.getProject(id)),
      // Thảo luận dự án: mọi người xem được dự án đều trao đổi được
      canComment: (user, id) => svc.canViewProject(user, svc.getProject(id)),
      // Tài liệu dự án: thành viên, quản lý dự án được tải lên khi dự án đang thực hiện
      canAttach: (user, id) => { const p = svc.getProject(id); return !!p && p.status === 'active' && isProjectMember(user, p); },
      canDeleteFile: (user, id, f) => { const p = svc.getProject(id); return !!p && (svc.canManageProject(user, p) || (f && f.uploaded_by === user.id)); },
      title: (id) => (svc.getProject(id) || {}).name,
      link: (id) => `/tasks/projects/${id}?tab=discuss`,
      watchers: (id) => db.all('SELECT user_id FROM task_project_members WHERE project_id = ?', id).map((r) => r.user_id),
    });

    // Nhắc việc sắp đến hạn (trong 24 giờ tới) — kiểm tra mỗi 30 phút
    scheduler.every('tasks.due_soon', 30 * 60 * 1000, () => {
      const limit = now(new Date(Date.now() + 24 * 3600 * 1000));
      const rows = db.all(`SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','doing') AND due_date IS NOT NULL
                           AND due_date > ? AND due_date <= ? AND reminded_at IS NULL`, now(), limit);
      for (const t of rows) {
        notify.send([t.assignee_id, ...svc.participantIds(t.id, 'collaborator')], {
          type: 'task.due_soon', title: `Sắp đến hạn: ${t.title}`, body: `Hạn hoàn thành ${t.due_date.slice(11, 16)} ngày ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}`,
          link: `/tasks/${t.id}`, entity: 'task', entityId: t.id,
        });
        db.run('UPDATE tasks SET reminded_at = ? WHERE id = ?', now(), t.id);
      }
    });
    // Cảnh báo quá hạn — mỗi ngày 08:00 (chỉ ngày làm việc)
    scheduler.daily('tasks.overdue', '08:00', () => {
      if (!calendar.isWorkingDay(today())) return;
      const rows = db.all(`SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','doing') AND due_date < ?`, now());
      for (const t of rows) {
        notify.send([t.assignee_id, t.assigner_id], {
          type: 'task.overdue', title: `Quá hạn: ${t.title}`, body: `Hạn ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}/${t.due_date.slice(0, 4)} — đề nghị khẩn trương hoàn thành hoặc đề nghị gia hạn`,
          link: `/tasks/${t.id}`, entity: 'task', entityId: t.id,
        });
      }
    });
    void rbac;
  },

  routes(r, ctx) {
    recurring.recurringRoutes(r, ctx);
    const shared = buildRoutes(r, ctx);
    extRoutes(r, ctx, shared);
    projectRoutes(r, ctx, shared);
  },

  summary(ctx, user) {
    const { db } = ctx;
    const n = now();
    const mineOpen = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')`, user.id);
    const overdue = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing') AND due_date < ?`, user.id, n);
    const toApprove = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND status = 'review'`, user.id)
      + db.value(`SELECT COUNT(*) FROM task_extensions e JOIN tasks t ON t.id = e.task_id WHERE e.status = 'pending' AND t.assigner_id = ? AND t.deleted_at IS NULL`, user.id);
    const assignedOpen = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status IN ('todo','doing','review')`, user.id, user.id);
    const soon = db.all(`SELECT id, title, due_date, status FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')
                         AND due_date IS NOT NULL ORDER BY due_date LIMIT 8`, user.id);
    return {
      cards: [
        { label: 'Việc tôi chủ trì đang thực hiện', value: mineOpen, link: '/tasks?scope=mine', tone: 'blue', icon: 'check-square' },
        { label: 'Việc quá hạn của tôi', value: overdue, link: '/tasks?scope=mine&overdue=1', tone: overdue ? 'red' : 'green', icon: 'alert' },
        { label: 'Chờ tôi duyệt (kết quả, gia hạn)', value: toApprove, link: '/tasks?scope=assigned&status=review', tone: 'violet', icon: 'user-check' },
        { label: 'Việc tôi đã giao đang chạy', value: assignedOpen, link: '/tasks?scope=assigned', tone: 'cyan', icon: 'send' },
      ],
      lists: [{
        title: 'Công việc của tôi theo hạn', link: '/tasks?scope=mine', icon: 'clock', emptyText: 'Không có việc đang mở',
        items: soon.map((t) => ({
          title: t.title, link: `/tasks/${t.id}`,
          subtitle: `Hạn: ${t.due_date.slice(11, 16)} ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}/${t.due_date.slice(0, 4)}`,
          badge: t.due_date < n ? 'Quá hạn' : STATUS[t.status], badgeColor: t.due_date < n ? 'red' : (t.status === 'doing' ? 'blue' : 'gray'),
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.tasksService;
    const ext = ctx.tasksExt;
    const { where, params } = svc.visibleWhere(user);
    const codeId = ext.parseCode(q) || -1;
    return ctx.db.all(`SELECT t.id, t.title, t.status, u.full_name AS assignee FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
                       WHERE t.deleted_at IS NULL AND ${where} AND (t.id = ? OR t.title LIKE ? OR t.description LIKE ?) ORDER BY t.id = ? DESC, t.id DESC LIMIT 10`,
    ...params, codeId, `%${q}%`, `%${q}%`, codeId).map((t) => ({ type: 'Công việc', title: `${ext.codeOf(t.id)} ${t.title}`, subtitle: `${STATUS[t.status]}, ${t.assignee || ''}`, link: `/tasks/${t.id}` }));
  },
};

// =====================================================================================================
function makeService(ctx) {
  const { db, rbac } = ctx;
  const get = (id) => db.get('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', id);
  const getProject = (id) => db.get('SELECT * FROM task_projects WHERE id = ? AND deleted_at IS NULL', id);
  const participantIds = (taskId, role) => db.all('SELECT user_id FROM task_participants WHERE task_id = ? AND role = ?', taskId, role).map((r) => r.user_id);
  const projectRole = (pid, uid) => (db.get('SELECT role FROM task_project_members WHERE project_id = ? AND user_id = ?', pid, uid) || {}).role || null;

  function canViewProject(user, p) {
    if (!p) return false;
    if (rbac.can(user, PERM.viewAll)) return true;
    if (p.visibility === 'public' || p.owner_id === user.id || p.created_by === user.id) return true;
    if (projectRole(p.id, user.id)) return true;
    if (p.department_id && user.managedDeptIds.includes(p.department_id)) return true;
    if (p.visibility === 'department' && p.department_id === user.department_id) return true;
    return false;
  }
  function canManageProject(user, p) {
    if (!p) return false;
    return rbac.isAdmin(user) || p.owner_id === user.id || p.created_by === user.id || projectRole(p.id, user.id) === 'manager';
  }
  function canView(user, t) {
    if (!t) return false;
    if (rbac.can(user, PERM.viewAll)) return true;
    if ([t.assigner_id, t.assignee_id, t.created_by].includes(user.id)) return true;
    if (db.get('SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ?', t.id, user.id)) return true;
    if (t.project_id) { const p = getProject(t.project_id); if (p && canViewProject(user, p)) return true; }
    if (t.department_id && user.managedDeptIds.includes(t.department_id)) return true;
    if (t.parent_id) { const parent = get(t.parent_id); if (parent && (parent.assignee_id === user.id || parent.assigner_id === user.id)) return true; }
    // Quản lý trực tiếp (users.manager_id) xem việc nhân viên của mình chủ trì
    if (t.assignee_id && db.get('SELECT 1 FROM users WHERE id = ? AND manager_id = ?', t.assignee_id, user.id)) return true;
    return false;
  }
  /** Quyền quản lý công việc: sửa nội dung, đổi người chủ trì, duyệt kết quả, xóa. */
  function canManage(user, t) {
    if (!t) return false;
    if (rbac.isAdmin(user) || t.assigner_id === user.id || t.created_by === user.id) return true;
    if (t.project_id && canManageProject(user, getProject(t.project_id))) return true;
    if (t.parent_id) { const parent = get(t.parent_id); if (parent && parent.assignee_id === user.id) return true; }
    return false;
  }
  const canWork = (user, t) => !!t && (t.assignee_id === user.id || canManage(user, t));
  const isCollaborator = (user, t) => !!db.get(`SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'`, t.id, user.id);

  function visibleWhere(user, alias = 't') {
    if (rbac.can(user, PERM.viewAll)) return { where: '1=1', params: [] };
    const params = [user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.department_id || -1, user.id];
    let where = `(${alias}.assigner_id = ? OR ${alias}.assignee_id = ? OR ${alias}.created_by = ?
      OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = ${alias}.id AND p.user_id = ?)
      OR (${alias}.project_id IS NOT NULL AND (EXISTS (SELECT 1 FROM task_project_members m WHERE m.project_id = ${alias}.project_id AND m.user_id = ?)
           OR EXISTS (SELECT 1 FROM task_projects pp WHERE pp.id = ${alias}.project_id AND (pp.visibility = 'public' OR pp.owner_id = ? OR pp.created_by = ?
                      OR (pp.visibility = 'department' AND pp.department_id = ?)))))
      OR ${alias}.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = ?)`;
    if (user.managedDeptIds.length) {
      const ph = user.managedDeptIds.map(() => '?').join(',');
      where += ` OR ${alias}.department_id IN (${ph}) OR ${alias}.project_id IN (SELECT px.id FROM task_projects px WHERE px.department_id IN (${ph}))`;
      params.push(...user.managedDeptIds, ...user.managedDeptIds);
    }
    where += ')';
    return { where, params };
  }
  function watchers(id) {
    const t = get(id);
    if (!t) return [];
    return [t.assigner_id, t.assignee_id, ...db.all('SELECT user_id FROM task_participants WHERE task_id = ?', id).map((r) => r.user_id)];
  }
  function hist(taskId, userId, action, text) {
    db.run('INSERT INTO task_history (task_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', taskId, userId, action, text, now());
  }
  function setParticipants(taskId, role, ids) {
    db.run('DELETE FROM task_participants WHERE task_id = ? AND role = ?', taskId, role);
    for (const uid of [...new Set((ids || []).map(Number).filter(Boolean))]) {
      db.run('INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, ?)', taskId, uid, role);
    }
  }
  const deptOf = (uid) => (uid ? (db.get('SELECT department_id FROM users WHERE id = ?', uid) || {}).department_id || null : null);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');

  /** Tạo công việc — dùng chung cho API và các module khác (văn bản đến, cuộc họp, quy trình…). */
  /**
   * opts.silent: không gửi thông báo từng việc (nhập Excel, nhân bản dự án — nơi gọi tự gửi thông báo tổng hợp).
   * data.fields: giá trị trường tùy chỉnh { fieldId: giáTrị } (kiểm tra bắt buộc khi opts.enforceFields).
   * data.labels: id nhãn; data.estimated_hours; data.is_urgent, data.is_important.
   */
  function create(user, data, { fileIds = [], checklist = [], silent = false, enforceFields = false } = {}) {
    if (!data.title) throw badRequest('Tên công việc là bắt buộc');
    if (!data.assignee_id) throw badRequest('Cần chọn người chủ trì thực hiện');
    if (data.parent_id) {
      const parent = get(data.parent_id);
      if (!parent) throw notFound('Không tìm thấy công việc cha');
      if (!canWork(user, parent)) throw forbidden('Bạn không có quyền tạo công việc con');
      if (!data.project_id) data.project_id = parent.project_id;
    }
    if (data.project_id) {
      const p = getProject(data.project_id);
      if (!p) throw notFound('Không tìm thấy dự án');
      if (!canViewProject(user, p)) throw forbidden('Bạn không thuộc dự án này');
      if (p.status !== 'active') throw badRequest('Dự án đã đóng, không thể thêm công việc');
    }
    // Nhóm việc phải thuộc đúng dự án của công việc (nhận nhóm việc của dự án khác sẽ lộ tên nhóm việc đó).
    if (data.section_id && (!data.project_id || !db.get('SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?', data.section_id, data.project_id))) {
      throw badRequest('Nhóm việc không thuộc dự án của công việc');
    }
    const t = now();
    const due = normDue(data.due_date);
    const id = db.insert('tasks', {
      project_id: data.project_id || null, section_id: data.section_id || null, parent_id: data.parent_id || null,
      title: data.title, description: data.description || null, expected_output: data.expected_output || null,
      assigner_id: user.id, assignee_id: data.assignee_id, department_id: deptOf(data.assignee_id),
      priority: data.priority || 'normal', status: 'todo', progress: 0,
      start_date: data.start_date || today(), due_date: due, original_due_date: due,
      require_approval: data.require_approval === 0 ? 0 : 1,
      source_type: data.source_type || null, source_id: data.source_id || null,
      estimated_hours: data.estimated_hours === undefined || data.estimated_hours === null || data.estimated_hours === '' ? null : Number(data.estimated_hours),
      is_urgent: data.is_urgent ? 1 : 0, is_important: data.is_important ? 1 : 0,
      created_by: user.id, created_at: t, updated_at: t,
    });
    setParticipants(id, 'collaborator', (data.collaborators || []).filter((x) => Number(x) !== Number(data.assignee_id)));
    setParticipants(id, 'follower', data.followers || []);
    checklist.filter(Boolean).forEach((c, i) => db.run('INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?)', id, String(c).slice(0, 500), i));
    if (fileIds.length) ctx.files.attach(user, fileIds, 'task', id);
    const ext = ctx.tasksExt;
    if (ext) {
      if (Array.isArray(data.labels) && data.labels.length) ext.setLabels(id, data.labels);
      if (data.project_id && (data.fields || enforceFields)) ext.saveFieldValues(user, get(id), data.fields || {}, { enforceRequired: enforceFields });
      ext.emitLater('task.created', id, user.id);
    }
    hist(id, user.id, 'create', `giao việc cho ${nameOf(data.assignee_id)}`);
    if (silent) return id;
    ctx.notify.send([data.assignee_id], {
      type: 'task.assigned', title: `${user.full_name} giao việc cho bạn: ${data.title}`,
      body: due ? `Hạn hoàn thành: ${due.slice(11, 16)} ${due.slice(8, 10)}/${due.slice(5, 7)}/${due.slice(0, 4)}` : null,
      link: `/tasks/${id}`, entity: 'task', entityId: id, actorId: user.id,
    });
    ctx.notify.send([...(data.collaborators || []), ...(data.followers || [])], {
      type: 'task.participant', title: `Bạn được thêm vào công việc: ${data.title}`, link: `/tasks/${id}`, entity: 'task', entityId: id, actorId: user.id,
    });
    return id;
  }

  /**
   * Hủy công việc do module khác tạo (VD hủy quy trình hội nhập). Người gọi chịu trách nhiệm kiểm tra quyền nghiệp vụ.
   * Bỏ qua việc đã hoàn thành/đã hủy. Phát sự kiện task.status như thao tác hủy trên giao diện. Trả true nếu đã hủy.
   */
  function cancel(user, id, reason) {
    const t = get(id);
    if (!t || t.deleted_at || t.status === 'done' || t.status === 'cancelled') return false;
    db.update('tasks', t.id, { status: 'cancelled', updated_at: now() });
    hist(t.id, user.id, 'cancel', `hủy công việc: ${reason}`);
    if (ctx.events) ctx.events.emit('task.status', { task: get(t.id), from: t.status, to: 'cancelled', user });
    ctx.notify.send(watchers(t.id), {
      type: 'task.cancel', title: `${user.full_name} đã hủy công việc: ${t.title}`, body: reason, link: `/tasks/${t.id}`,
      entity: 'task', entityId: t.id, actorId: user.id,
    });
    return true;
  }

  return {
    get, getProject, participantIds, projectRole, canView, canViewProject, canManage, canManageProject, canWork, isCollaborator,
    visibleWhere, watchers, hist, setParticipants, deptOf, nameOf, create, cancel,
  };
}

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, notify, files, auth } = ctx;
  const svc = ctx.tasksService;
  const ext = ctx.tasksExt;
  const T = () => now();
  // Chỉ khớp :id là số; đường dẫn khác (report, counts…) chuyển sang route tiếp theo
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const loadTask = (req) => {
    const t = svc.get(toInt(req.params.id));
    if (!t) throw notFound('Không tìm thấy công việc');
    if (!svc.canView(req.user, t)) throw forbidden('Bạn không có quyền xem công việc này');
    return t;
  };
  const notifyTask = (t, userIds, title, body, actorId) => notify.send(userIds, {
    type: 'task', title: `${title}: ${t.title}`, body, link: `/tasks/${t.id}`, entity: 'task', entityId: t.id, actorId,
  });

  // ------------------------------------------------------------ DỰ ÁN
  r.get('/projects', (req, res) => {
    const rows = db.all(`SELECT p.*, d.name AS department_name, u.full_name AS owner_name,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.parent_id IS NULL) AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status = 'done') AS done_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status IN ('todo','doing') AND t.due_date < ?) AS overdue_count,
        (SELECT COUNT(*) FROM task_project_members m WHERE m.project_id = p.id) AS member_count
      FROM task_projects p LEFT JOIN departments d ON d.id = p.department_id LEFT JOIN users u ON u.id = p.owner_id
      WHERE p.deleted_at IS NULL ${req.query.status ? 'AND p.status = ?' : ''} ORDER BY p.status, p.id DESC`, T(), ...(req.query.status ? [req.query.status] : []));
    res.json(rows.filter((p) => svc.canViewProject(req.user, p)).map((p) => ({ ...p, my_role: svc.projectRole(p.id, req.user.id), can_manage: svc.canManageProject(req.user, p) })));
  });
  const projectSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên dự án' }, code: { type: 'string', max: 40 },
    description: { type: 'string', max: 5000 }, department_id: { type: 'int' }, owner_id: { type: 'int' },
    visibility: { type: 'enum', values: ['members', 'department', 'public'] }, color: { type: 'string', max: 20 },
    start_date: { type: 'date' }, end_date: { type: 'date' },
  };
  function setMembers(pid, members, managers) {
    db.run('DELETE FROM task_project_members WHERE project_id = ?', pid);
    const mg = new Set((managers || []).map(Number));
    for (const uid of new Set([...(members || []), ...(managers || [])].map(Number).filter(Boolean))) {
      db.run('INSERT INTO task_project_members (project_id, user_id, role) VALUES (?, ?, ?)', pid, uid, mg.has(uid) ? 'manager' : 'member');
    }
  }
  r.post('/projects', auth.requirePerm(PERM.projectCreate), ah(async (req, res) => {
    const data = validate(req.body, projectSchema);
    const id = db.tx(() => {
      const pid = db.insert('task_projects', { ...data, owner_id: data.owner_id || req.user.id, visibility: data.visibility || 'members', status: 'active', created_by: req.user.id, created_at: T(), updated_at: T() });
      setMembers(pid, req.body.members, [...(req.body.managers || []), data.owner_id || req.user.id]);
      (req.body.sections || ['Cần làm', 'Đang làm', 'Hoàn thành']).forEach((s, i) => db.run('INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)', pid, s, i));
      return pid;
    });
    ctx.tasksExt.projHist(id, req.user.id, 'create', `tạo dự án ${data.name}`);
    audit.log(req, 'task_project.create', 'task_project', id, `Tạo dự án ${data.name}`);
    notify.send(req.body.members || [], { type: 'project', title: `Bạn được thêm vào dự án: ${data.name}`, link: `/tasks/projects/${id}`, actorId: req.user.id });
    res.json({ id });
  }));
  r.get('/projects/:id', (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!p || !svc.canViewProject(req.user, p)) throw notFound('Không tìm thấy dự án hoặc bạn không có quyền');
    p.members = db.all(`SELECT m.user_id, m.role FROM task_project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.role, u.full_name`, p.id);
    p.sections = db.all('SELECT * FROM task_sections WHERE project_id = ? ORDER BY sort_order, id', p.id);
    p.can_manage = svc.canManageProject(req.user, p);
    p.department_name = p.department_id ? db.value('SELECT name FROM departments WHERE id = ?', p.department_id) : null;
    p.milestones = db.all('SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date, id', p.id);
    p.fields = ctx.tasksExt.fieldsOf(p.id);
    p.is_member = !!svc.projectRole(p.id, req.user.id) || p.can_manage;
    p.can_upload = p.status === 'active' && p.is_member;
    res.json(p);
  });
  r.put('/projects/:id', ah(async (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!svc.canManageProject(req.user, p)) throw forbidden('Chỉ quản lý dự án mới được sửa');
    const data = validate(req.body, projectSchema, { partial: true });
    db.tx(() => {
      db.update('task_projects', p.id, { ...data, updated_at: T() });
      if (req.body.members || req.body.managers) setMembers(p.id, req.body.members, [...(req.body.managers || []), data.owner_id || p.owner_id]);
    });
    ctx.tasksExt.projHist(p.id, req.user.id, 'update', `cập nhật thông tin dự án${req.body.members || req.body.managers ? ', thành viên' : ''}`);
    audit.log(req, 'task_project.update', 'task_project', p.id, `Cập nhật dự án ${p.name}`);
    res.json({ ok: true });
  }));
  r.post('/projects/:id/status', ah(async (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!svc.canManageProject(req.user, p)) throw forbidden();
    const status = ['active', 'closed'].includes(req.body.status) ? req.body.status : 'active';
    db.update('task_projects', p.id, { status, updated_at: T() });
    ctx.tasksExt.projHist(p.id, req.user.id, status, status === 'closed' ? 'đóng dự án' : 'mở lại dự án');
    audit.log(req, `task_project.${status}`, 'task_project', p.id, `${status === 'closed' ? 'Đóng' : 'Mở lại'} dự án ${p.name}`);
    res.json({ ok: true });
  }));
  r.delete('/projects/:id', ah(async (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!svc.canManageProject(req.user, p)) throw forbidden();
    if (db.value(`SELECT COUNT(*) FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')`, p.id)) {
      throw badRequest('Dự án còn công việc đang thực hiện. Hãy đóng dự án thay vì xóa.');
    }
    db.update('task_projects', p.id, { deleted_at: T() });
    audit.log(req, 'task_project.delete', 'task_project', p.id, `Xóa dự án ${p.name}`);
    res.json({ ok: true });
  }));
  r.post('/projects/:id/sections', ah(async (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!svc.canManageProject(req.user, p)) throw forbidden();
    const { name } = validate(req.body, { name: { type: 'string', required: true, max: 120, label: 'Tên nhóm việc' } });
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM task_sections WHERE project_id = ?', p.id);
    const sid = db.run('INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)', p.id, name, max + 1).id;
    ctx.tasksExt.projHist(p.id, req.user.id, 'section', `thêm nhóm việc "${name}"`);
    audit.log(req, 'task_section.create', 'task_project', p.id, `Thêm nhóm việc "${name}" cho dự án ${p.name}`);
    res.json({ id: sid });
  }));
  r.put('/sections/:sid', ah(async (req, res) => {
    const s = db.get('SELECT * FROM task_sections WHERE id = ?', toInt(req.params.sid));
    if (!s || !svc.canManageProject(req.user, svc.getProject(s.project_id))) throw forbidden();
    const data = validate(req.body, { name: { type: 'string', max: 120 }, sort_order: { type: 'int' } }, { partial: true });
    if (data.name === '') throw badRequest('Tên nhóm việc là bắt buộc');
    db.update('task_sections', s.id, data);
    if (data.name && data.name !== s.name) ctx.tasksExt.projHist(s.project_id, req.user.id, 'section', `đổi tên nhóm việc "${s.name}" thành "${data.name}"`);
    audit.log(req, 'task_section.update', 'task_project', s.project_id, `Sửa nhóm việc "${s.name}"`, data);
    res.json({ ok: true });
  }));
  r.delete('/sections/:sid', ah(async (req, res) => {
    const s = db.get('SELECT * FROM task_sections WHERE id = ?', toInt(req.params.sid));
    if (!s || !svc.canManageProject(req.user, svc.getProject(s.project_id))) throw forbidden();
    db.tx(() => { db.run('UPDATE tasks SET section_id = NULL WHERE section_id = ?', s.id); db.run('DELETE FROM task_sections WHERE id = ?', s.id); });
    ctx.tasksExt.projHist(s.project_id, req.user.id, 'section', `xóa nhóm việc "${s.name}"`);
    audit.log(req, 'task_section.delete', 'task_project', s.project_id, `Xóa nhóm việc "${s.name}"`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ MỐC DỰ ÁN (milestone)
  const msSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên mốc' }, date: { type: 'date', required: true, label: 'Ngày' },
    status: { type: 'enum', values: Object.keys(MS_STATUS), label: 'Trạng thái' }, description: { type: 'string', max: 2000 },
  };
  /** Mốc của các dự án người dùng được xem; ?project_id= để lọc một dự án, ?from=&to= để lọc theo ngày. */
  r.get('/milestones', (req, res) => {
    const where = ['m.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (req.query.project_id) { where.push('m.project_id = ?'); params.push(toInt(req.query.project_id)); }
    if (req.query.from) { where.push('m.date >= ?'); params.push(String(req.query.from).slice(0, 10)); }
    if (req.query.to) { where.push('m.date <= ?'); params.push(String(req.query.to).slice(0, 10)); }
    const rows = db.all(`SELECT m.*, p.name AS project_name FROM task_milestones m JOIN task_projects p ON p.id = m.project_id
                         WHERE ${where.join(' AND ')} ORDER BY m.date, m.id`, ...params);
    const cache = new Map();
    const access = (pid) => {
      if (!cache.has(pid)) { const p = svc.getProject(pid); cache.set(pid, { view: svc.canViewProject(req.user, p), manage: svc.canManageProject(req.user, p) }); }
      return cache.get(pid);
    };
    res.json(rows.filter((m) => access(m.project_id).view).map((m) => ({ ...m, can_manage: access(m.project_id).manage, overdue: m.status === 'pending' && m.date < today() })));
  });
  r.post('/projects/:id/milestones', ah(async (req, res) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy dự án');
    if (!svc.canManageProject(req.user, p)) throw forbidden('Chỉ quản lý dự án được thêm mốc');
    const data = validate(req.body, msSchema);
    const id = db.insert('task_milestones', { project_id: p.id, ...data, status: data.status || 'pending', created_by: req.user.id, created_at: T(), updated_at: T() });
    ctx.tasksExt.projHist(p.id, req.user.id, 'milestone', `thêm mốc "${data.name}" (${data.date.split('-').reverse().join('/')})`);
    audit.log(req, 'task_milestone.create', 'task_project', p.id, `Thêm mốc "${data.name}" (${data.date}) cho dự án ${p.name}`);
    res.json({ id });
  }));
  const loadMs = (req) => {
    const m = db.get('SELECT * FROM task_milestones WHERE id = ? AND deleted_at IS NULL', toInt(req.params.mid));
    if (!m) throw notFound('Không tìm thấy mốc dự án');
    const p = svc.getProject(m.project_id);
    if (!svc.canManageProject(req.user, p)) throw forbidden('Chỉ quản lý dự án được sửa mốc');
    return { m, p };
  };
  r.put('/milestones/:mid', ah(async (req, res) => {
    const { m, p } = loadMs(req);
    const data = validate(req.body, msSchema, { partial: true });
    if (data.name === '' || data.date === null) throw badRequest('Tên và ngày của mốc là bắt buộc');
    db.update('task_milestones', m.id, { ...data, updated_at: T() });
    ctx.tasksExt.projHist(p.id, req.user.id, 'milestone', `cập nhật mốc "${m.name}"${data.status && data.status !== m.status ? ` (${MS_STATUS[data.status]})` : ''}`);
    audit.log(req, 'task_milestone.update', 'task_project', p.id, `Sửa mốc "${m.name}" của dự án ${p.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/milestones/:mid', ah(async (req, res) => {
    const { m, p } = loadMs(req);
    db.update('task_milestones', m.id, { deleted_at: T() });
    ctx.tasksExt.projHist(p.id, req.user.id, 'milestone', `xóa mốc "${m.name}"`);
    audit.log(req, 'task_milestone.delete', 'task_project', p.id, `Xóa mốc "${m.name}" của dự án ${p.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ DANH SÁCH CÔNG VIỆC
  function listQuery(user, q) {
    const uid = user.id;
    const where = ['t.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user);
    where.push(vis.where); params.push(...vis.params);
    switch (q.scope) {
      case 'mine': where.push('t.assignee_id = ?'); params.push(uid); break;
      case 'assigned': where.push('t.assigner_id = ?'); params.push(uid); break;
      case 'collab': where.push(`EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ? AND p.role = 'collaborator')`); params.push(uid); break;
      case 'follow': where.push(`EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ? AND p.role = 'follower')`); params.push(uid); break;
      case 'dept':
        if (!user.managedDeptIds.length) where.push('0');
        else { where.push(`t.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`); params.push(...user.managedDeptIds); }
        break;
      case 'involved': where.push(`(t.assignee_id = ? OR t.assigner_id = ? OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ?))`); params.push(uid, uid, uid); break;
      // Nhân viên của tôi: việc do người có quản lý trực tiếp là tôi chủ trì
      case 'team': where.push('t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = ? AND ux.id <> ?)'); params.push(uid, uid); break;
      default: break;
    }
    if (q.project_id) { where.push('t.project_id = ?'); params.push(toInt(q.project_id)); }
    if (q.parent_id) { where.push('t.parent_id = ?'); params.push(toInt(q.parent_id)); } else if (q.include_sub !== '1' && !q.project_id) where.push('t.parent_id IS NULL');
    if (q.status === 'open') where.push(`t.status IN ('todo','doing','review')`);
    else if (q.status) { where.push('t.status = ?'); params.push(String(q.status)); }
    if (q.overdue === '1') { where.push(`t.status IN ('todo','doing') AND t.due_date < ?`); params.push(T()); }
    if (q.assignee_id) { where.push('t.assignee_id = ?'); params.push(toInt(q.assignee_id)); }
    if (q.department_id) { where.push('t.department_id = ?'); params.push(toInt(q.department_id)); }
    if (q.priority) { where.push('t.priority = ?'); params.push(String(q.priority)); }
    if (q.due_from) { where.push('t.due_date >= ?'); params.push(`${q.due_from} 00:00:00`); }
    if (q.due_to) { where.push('t.due_date <= ?'); params.push(`${q.due_to} 23:59:59`); }
    // Hoàn thành trong khoảng (bảng điều hành, thống kê)
    if (q.done_from) { where.push(`t.status = 'done' AND substr(t.completed_at, 1, 10) >= ?`); params.push(String(q.done_from).slice(0, 10)); }
    if (q.done_to) { where.push(`t.status = 'done' AND substr(t.completed_at, 1, 10) <= ?`); params.push(String(q.done_to).slice(0, 10)); }
    if (q.source_type) { where.push('t.source_type = ? AND t.source_id = ?'); params.push(String(q.source_type), toInt(q.source_id)); }
    if (q.q) {
      // Tìm theo tên, mô tả, mã công việc (CV-000123, #123) và tên nhãn
      const codeId = ext.parseCode(q.q) || -1;
      where.push(`(t.id = ? OR t.title LIKE ? OR t.description LIKE ? OR EXISTS (SELECT 1 FROM task_label_links ll JOIN task_labels lb ON lb.id = ll.label_id
                   WHERE ll.task_id = t.id AND lb.deleted_at IS NULL AND lb.name LIKE ?))`);
      params.push(codeId, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    }
    if (q.section_id) { where.push('t.section_id = ?'); params.push(toInt(q.section_id)); }
    if (q.label_id) {
      const ids = String(q.label_id).split(',').map(Number).filter(Number.isInteger).slice(0, 20);
      if (ids.length) { where.push(`EXISTS (SELECT 1 FROM task_label_links ll WHERE ll.task_id = t.id AND ll.label_id IN (${ids.map(() => '?').join(',')}))`); params.push(...ids); }
    }
    // Cờ: urgent | important | both | none (ma trận Eisenhower)
    if (q.flag === 'urgent') where.push('t.is_urgent = 1');
    else if (q.flag === 'important') where.push('t.is_important = 1');
    else if (q.flag === 'both') where.push('t.is_urgent = 1 AND t.is_important = 1');
    else if (q.flag === 'any') where.push('(t.is_urgent = 1 OR t.is_important = 1)');
    if (q.ids) {
      const ids = String(q.ids).split(',').map(Number).filter(Number.isInteger).slice(0, 1000);
      where.push(ids.length ? `t.id IN (${ids.map(() => '?').join(',')})` : '0'); params.push(...ids);
    }
    // Lọc theo trường tùy chỉnh kiểu chọn (cf_<idTrường>=giáTrị), chỉ khi xem trong một dự án
    if (q.project_id) {
      for (const [k, v] of Object.entries(q)) {
        const m = /^cf_(\d+)$/.exec(k);
        if (!m || v === undefined || v === '') continue;
        const f = db.get(`SELECT * FROM task_fields WHERE id = ? AND project_id = ? AND deleted_at IS NULL`, Number(m[1]), toInt(q.project_id));
        if (!f) continue;
        if (f.type === 'multiselect') { where.push(`EXISTS (SELECT 1 FROM task_field_values v, json_each(v.value) j WHERE v.task_id = t.id AND v.field_id = ? AND j.value = ?)`); params.push(f.id, String(v)); }
        else if (f.type === 'checkbox' && String(v) === '0') { where.push(`NOT EXISTS (SELECT 1 FROM task_field_values v WHERE v.task_id = t.id AND v.field_id = ? AND v.value = '1')`); params.push(f.id); }
        else if (['select', 'checkbox', 'user'].includes(f.type)) { where.push('EXISTS (SELECT 1 FROM task_field_values v WHERE v.task_id = t.id AND v.field_id = ? AND v.value = ?)'); params.push(f.id, String(v)); }
      }
    }
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT t.*, a.full_name AS assignee_name, a.avatar_color AS assignee_color, g.full_name AS assigner_name,
      p.name AS project_name, d.name AS department_name,
      (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL) AS sub_count,
      (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL AND s.status = 'done') AS sub_done,
      (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id) AS check_count,
      (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id AND c.done = 1) AS check_done,
      (SELECT COUNT(*) FROM comments c WHERE c.entity = 'task' AND c.entity_id = t.id AND c.deleted_at IS NULL) AS comment_count,
      (SELECT group_concat(user_id) FROM task_participants x WHERE x.task_id = t.id AND x.role = 'collaborator') AS collaborator_ids,
      (SELECT group_concat(label_id) FROM task_label_links ll WHERE ll.task_id = t.id) AS label_ids,
      (SELECT name FROM task_sections sc WHERE sc.id = t.section_id) AS section_name
    FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users g ON g.id = t.assigner_id
    LEFT JOIN task_projects p ON p.id = t.project_id LEFT JOIN departments d ON d.id = t.department_id
    WHERE ${where}`;
  const decorate = (t, nowStr) => {
    t.code = ext.codeOf(t.id);
    t.overdue = !!(t.due_date && ['todo', 'doing'].includes(t.status) && t.due_date < nowStr);
    t.collaborator_ids = t.collaborator_ids ? t.collaborator_ids.split(',').map(Number) : [];
    t.label_ids = t.label_ids ? t.label_ids.split(',').map(Number) : [];
    const doneAt = t.submitted_at || t.completed_at;
    t.on_time = t.status === 'done' && t.due_date ? (doneAt || '') <= t.due_date : null;
    return t;
  };
  const labelNames = () => new Map(ext.labels().map((l) => [l.id, l.name]));
  /** Cột xuất Excel danh sách công việc; kèm cột trường tùy chỉnh khi xuất trong một dự án. */
  function exportColumns(projectId) {
    const ln = labelNames();
    const cols = [
      { label: 'Mã', key: 'code', type: 'text' }, { label: 'Tên công việc', key: 'title' }, { label: 'Dự án', key: 'project_name' },
      { label: 'Nhóm việc', key: 'section_name' },
      { label: 'Người giao', key: 'assigner_name' }, { label: 'Người chủ trì', key: 'assignee_name' }, { label: 'Phòng', key: 'department_name' },
      { label: 'Ưu tiên', value: (t) => PRIORITY[t.priority] }, { label: 'Trạng thái', value: (t) => (t.overdue ? 'Quá hạn' : STATUS[t.status]) },
      { label: 'Khẩn cấp', value: (t) => (t.is_urgent ? 'Có' : '') }, { label: 'Quan trọng', value: (t) => (t.is_important ? 'Có' : '') },
      { label: 'Nhãn', value: (t) => t.label_ids.map((id) => ln.get(id)).filter(Boolean).join(', ') },
      { label: 'Tiến độ (%)', key: 'progress' }, { label: 'Thời lượng định mức (giờ)', key: 'estimated_hours' },
      { label: 'Ngày bắt đầu', key: 'start_date', type: 'date' }, { label: 'Hạn hoàn thành', key: 'due_date', type: 'date' },
      { label: 'Ngày báo cáo kết quả', key: 'submitted_at', type: 'date' }, { label: 'Ngày hoàn thành', key: 'completed_at', type: 'date' },
      { label: 'Đúng hạn', value: (t) => (t.on_time === null ? '' : t.on_time ? 'Có' : 'Không') },
      { label: 'Chất lượng', value: (t) => (t.quality === 'dat' ? 'Đạt' : t.quality === 'khong_dat' ? 'Không đạt' : '') },
      { label: 'Sản phẩm đầu ra', key: 'expected_output' },
    ];
    if (projectId) {
      for (const f of ext.fieldsOf(projectId).filter((x) => x.type !== 'heading')) {
        cols.push({
          label: f.name, type: f.type === 'date' || f.type === 'datetime' ? 'date' : f.type === 'text' || f.type === 'textarea' ? 'text' : undefined,
          value: (t) => { const v = db.value('SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?', t.id, f.id); return ext.fieldText(f, v ?? null); },
        });
      }
    }
    return cols;
  }

  r.get('/', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const nowStr = T();
    const order = req.query.sort === 'created' ? 't.id DESC' : `CASE t.status WHEN 'review' THEN 0 WHEN 'doing' THEN 1 WHEN 'todo' THEN 2 WHEN 'done' THEN 3 ELSE 4 END, COALESCE(t.due_date, '9999') , t.id DESC`;
    const limit = Math.min(2000, toInt(req.query.limit) || 500);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY ${order} LIMIT ${limit}`, ...params).map((t) => decorate(t, nowStr));
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      // Cột trường tùy chỉnh chỉ thêm khi người gọi xem được dự án (tên trường của dự án riêng không lộ qua tiêu đề cột).
      const xp = toInt(req.query.project_id);
      return sendCsv(res, 'danh-sach-cong-viec.csv', exportColumns(xp && svc.canViewProject(req.user, svc.getProject(xp)) ? xp : null), rows);
    }
    // Giá trị trường tùy chỉnh (cột danh sách của dự án)
    if (req.query.project_id && req.query.with_fields === '1') {
      const fields = ext.fieldsOf(toInt(req.query.project_id));
      const vals = ext.valuesFor(rows.map((t) => t.id), fields);
      for (const t of rows) t.cf = vals.get(t.id) || {};
    }
    res.json(rows);
  });

  r.get('/counts', (req, res) => {
    const out = {};
    for (const scope of ['mine', 'assigned', 'collab', 'follow', 'dept']) {
      const { where, params } = listQuery(req.user, { scope, status: 'open' });
      out[scope] = db.value(`SELECT COUNT(*) FROM tasks t WHERE ${where}`, ...params);
    }
    res.json(out);
  });

  // ------------------------------------------------------------ TẠO / XEM / SỬA
  const taskSchema = {
    title: { type: 'string', required: true, max: 500, label: 'Tên công việc' },
    description: { type: 'string', max: 20000 }, expected_output: { type: 'string', max: 2000 },
    assignee_id: { type: 'int', required: true, label: 'Người chủ trì' },
    priority: { type: 'enum', values: Object.keys(PRIORITY) },
    start_date: { type: 'date' }, due_date: { type: 'string', max: 25 },
    project_id: { type: 'int' }, section_id: { type: 'int' }, parent_id: { type: 'int' },
    collaborators: { type: 'array', of: 'int' }, followers: { type: 'array', of: 'int' },
    require_approval: { type: 'bool' }, source_type: { type: 'string', max: 30 }, source_id: { type: 'int' },
    estimated_hours: { type: 'number', min: 0, max: 10000, label: 'Thời lượng định mức (giờ)' },
    is_urgent: { type: 'bool' }, is_important: { type: 'bool' }, labels: { type: 'array', of: 'int' },
    fields: { type: 'json', label: 'Trường tùy chỉnh' },
  };
  r.post('/', auth.requirePerm(PERM.create), ah(async (req, res) => {
    const data = validate(req.body, taskSchema);
    if (data.due_date && data.start_date && normDue(data.due_date) < data.start_date) throw badRequest('Hạn hoàn thành phải sau ngày bắt đầu');
    const parent = data.parent_id ? svc.get(data.parent_id) : null;
    ext.checkRequired(data, data.project_id || (parent && parent.project_id));
    if (data.fields && typeof data.fields !== 'object') throw badRequest('Trường tùy chỉnh không hợp lệ');
    const id = db.tx(() => svc.create(req.user, data, { fileIds: req.body.file_ids || [], checklist: req.body.checklist || [], enforceFields: true }));
    audit.log(req, 'task.create', 'task', id, `Giao việc: ${data.title}`);
    res.json({ id, code: ext.codeOf(id) });
  }));

  r.get('/:id', (req, res) => {
    const t = loadTask(req);
    const nowStr = T();
    const full = decorate(db.get(`${LIST_SQL('t.id = ?')}`, t.id), nowStr);
    full.collaborators = svc.participantIds(t.id, 'collaborator');
    full.followers = svc.participantIds(t.id, 'follower');
    full.checklist = db.all('SELECT * FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id', t.id);
    full.subtasks = db.all(`${LIST_SQL('t.parent_id = ? AND t.deleted_at IS NULL')} ORDER BY t.id`, t.id).map((x) => decorate(x, nowStr));
    full.extensions = db.all(`SELECT e.*, u.full_name AS requested_by_name, d.full_name AS decided_by_name FROM task_extensions e
                              LEFT JOIN users u ON u.id = e.requested_by LEFT JOIN users d ON d.id = e.decided_by WHERE e.task_id = ? ORDER BY e.id DESC`, t.id);
    full.history = db.all(`SELECT h.*, u.full_name AS user_name FROM task_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.task_id = ? ORDER BY h.id DESC`, t.id);
    full.parent = t.parent_id ? db.get('SELECT id, title FROM tasks WHERE id = ?', t.parent_id) : null;
    if (full.parent) full.parent.code = ext.codeOf(full.parent.id);
    full.sections = t.project_id ? db.all('SELECT id, name FROM task_sections WHERE project_id = ? ORDER BY sort_order, id', t.project_id) : [];
    // Mở rộng: trường tùy chỉnh, phụ thuộc, sửa ngày hoàn thành, kiểm soát của dự án
    const proj = t.project_id ? svc.getProject(t.project_id) : null;
    full.fields = t.project_id ? ext.fieldsOf(t.project_id) : [];
    full.field_values = full.fields.length ? (ext.valuesFor([t.id], full.fields).get(t.id) || {}) : {};
    full.field_files = files.listFor('task_cf', t.id);
    full.predecessors = ext.predecessorsOf(t.id);
    full.successors = ext.successorsOf(t.id);
    full.date_warnings = ['done', 'cancelled'].includes(t.status) ? [] : ext.dateViolations(t);
    full.completion_edits = db.all(`SELECT c.*, u.full_name AS user_name FROM task_completion_edits c LEFT JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.id DESC`, t.id);
    full.project_settings = proj ? { dep_mode: proj.dep_mode, dep_auto_shift: !!proj.dep_auto_shift, lock_result: !!proj.lock_result, require_due: !!proj.require_due, require_description: !!proj.require_description } : null;
    full.actual_done_at = t.submitted_at || t.completed_at || null;
    const me = req.user;
    const locked = ext.lockedFor(me, t);
    full.locked = locked;
    full.perm = {
      manage: svc.canManage(me, t) && !locked, work: svc.canWork(me, t) && !locked,
      collaborate: (svc.canWork(me, t) || svc.isCollaborator(me, t)) && !locked,
      approve: svc.canManage(me, t) && (t.assigner_id !== t.assignee_id || rbac.isAdmin(me)),
      deps: !!t.project_id && svc.canManage(me, t) && !locked,
      edit_done_at: t.status === 'done' && svc.canManage(me, t) && !locked,
      fields: svc.canWork(me, t) && !locked,
    };
    res.json(full);
  });

  r.put('/:id', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc / quản lý dự án được sửa công việc');
    if (ext.lockedFor(req.user, t)) throw forbidden('Công việc đã hoàn thành, dự án khóa sửa kết quả: chỉ quản lý dự án được sửa');
    const data = validate(req.body, taskSchema, { partial: true });
    if (data.title === '' || data.title === null) throw badRequest('Tên công việc là bắt buộc');
    const changes = [];
    const upd = { updated_at: T() };
    const LBL = { title: 'tên', description: 'mô tả', expected_output: 'sản phẩm đầu ra', priority: 'mức ưu tiên', start_date: 'ngày bắt đầu', section_id: 'nhóm việc', estimated_hours: 'thời lượng định mức', is_urgent: 'cờ khẩn cấp', is_important: 'cờ quan trọng' };
    for (const k of ['title', 'description', 'expected_output', 'priority', 'start_date', 'section_id', 'estimated_hours', 'is_urgent', 'is_important']) {
      if (data[k] !== undefined && data[k] !== t[k]) { upd[k] = data[k]; changes.push(LBL[k]); }
    }
    if (data.due_date !== undefined) {
      const d = normDue(data.due_date);
      if (d !== t.due_date) { upd.due_date = d; upd.reminded_at = null; changes.push(`hạn hoàn thành đổi thành ${d ? `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : 'không có hạn'}`); }
    }
    const newStart = upd.start_date !== undefined ? upd.start_date : t.start_date;
    const newDue = upd.due_date !== undefined ? upd.due_date : t.due_date;
    if (newStart && newDue && newDue.slice(0, 10) < newStart) throw badRequest('Hạn hoàn thành phải sau ngày bắt đầu');
    // Chuyển dự án: kiểm tra quyền dự án đích; bỏ giá trị trường tùy chỉnh và phụ thuộc của dự án cũ; chuyển kèm việc con
    let projectMoved = false;
    if (data.project_id !== undefined && (data.project_id || null) !== (t.project_id || null)) {
      if (data.project_id) {
        const np = svc.getProject(data.project_id);
        if (!np) throw notFound('Không tìm thấy dự án');
        if (!svc.canViewProject(req.user, np)) throw forbidden('Bạn không thuộc dự án đích');
        if (np.status !== 'active') throw badRequest('Dự án đích đã đóng');
      }
      if (t.parent_id) throw badRequest('Công việc con thuộc dự án của công việc cha; hãy chuyển công việc cha');
      upd.project_id = data.project_id || null;
      if (data.section_id === undefined) upd.section_id = null;
      projectMoved = true;
      changes.push(data.project_id ? `chuyển sang dự án ${svc.getProject(data.project_id).name}` : 'bỏ khỏi dự án');
    }
    if (upd.section_id) {
      const sec = db.get('SELECT project_id FROM task_sections WHERE id = ?', upd.section_id);
      if (!sec || sec.project_id !== (upd.project_id !== undefined ? upd.project_id : t.project_id)) throw badRequest('Nhóm việc không thuộc dự án của công việc');
    }
    ext.checkRequired({ due_date: newDue, description: upd.description !== undefined ? upd.description : t.description }, upd.project_id !== undefined ? upd.project_id : t.project_id);
    let shifted = [];
    db.tx(() => {
      if (data.assignee_id && data.assignee_id !== t.assignee_id) {
        upd.assignee_id = data.assignee_id; upd.department_id = svc.deptOf(data.assignee_id);
        changes.push(`chuyển người chủ trì cho ${svc.nameOf(data.assignee_id)}`);
        notifyTask(t, [data.assignee_id], `${req.user.full_name} giao việc cho bạn`, null, req.user.id);
        notifyTask(t, [t.assignee_id], 'Bạn không còn là người chủ trì', null, req.user.id);
      }
      db.update('tasks', t.id, upd);
      if (projectMoved) {
        ext.clearFieldValues(t.id);
        db.run('DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?', t.id, t.id);
        for (const s of db.all('SELECT id FROM tasks WHERE parent_id = ? AND deleted_at IS NULL', t.id)) {
          db.update('tasks', s.id, { project_id: upd.project_id, section_id: null, updated_at: T() });
          ext.clearFieldValues(s.id);
          db.run('DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?', s.id, s.id);
        }
      }
      if (data.collaborators) {
        const before = new Set(svc.participantIds(t.id, 'collaborator'));
        svc.setParticipants(t.id, 'collaborator', data.collaborators);
        const added = data.collaborators.filter((x) => !before.has(x));
        if (added.length) notifyTask(t, added, 'Bạn được thêm phối hợp', null, req.user.id);
        changes.push('cập nhật người phối hợp');
      }
      if (data.followers) { svc.setParticipants(t.id, 'follower', data.followers); changes.push('cập nhật người theo dõi'); }
      if (data.labels) {
        const before = ext.labelIdsOf(t.id).join(',');
        const after = ext.setLabels(t.id, data.labels).sort((a, b) => a - b).join(',');
        if (before !== after) changes.push('cập nhật nhãn');
      }
      if (data.fields && typeof data.fields === 'object') {
        const fresh = svc.get(t.id);
        const ch = ext.saveFieldValues(req.user, fresh, data.fields, { enforceRequired: true });
        if (ch.length) changes.push(`cập nhật ${ch.join(', ')}`);
      }
      if (changes.length) svc.hist(t.id, req.user.id, 'update', `cập nhật: ${changes.join(', ')}`);
      if (upd.due_date !== undefined || upd.start_date !== undefined) shifted = ext.autoShift(req.user, t.id);
    });
    if (changes.length) notifyTask(t, svc.watchers(t.id), `${req.user.full_name} cập nhật công việc`, changes.join(', '), req.user.id);
    audit.log(req, 'task.update', 'task', t.id, `Cập nhật: ${t.title}`, { ...upd, fields: data.fields ? Object.keys(data.fields).length : undefined });
    const fresh = svc.get(t.id);
    res.json({ ok: true, shifted, warnings: ['done', 'cancelled'].includes(fresh.status) ? [] : ext.dateViolations(fresh) });
  }));

  r.delete('/:id', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc được xóa');
    if (ext.lockedFor(req.user, t)) throw forbidden('Công việc đã hoàn thành, dự án khóa sửa kết quả: chỉ quản lý dự án được xóa');
    db.tx(() => {
      db.run('UPDATE tasks SET deleted_at = ? WHERE id = ? OR parent_id = ?', T(), t.id, t.id);
    });
    notifyTask(t, svc.watchers(t.id), `${req.user.full_name} đã xóa công việc`, null, req.user.id);
    audit.log(req, 'task.delete', 'task', t.id, `Xóa: ${t.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ NHÂN BẢN
  // Tạo công việc mới từ công việc có sẵn (kèm các bước thực hiện, tùy chọn kèm việc con); ngày bắt đầu mới → dời hạn theo cùng số ngày.
  r.post('/:id/clone', auth.requirePerm(PERM.create), ah(async (req, res) => {
    const t = loadTask(req);
    const b = validate(req.body, {
      title: { type: 'string', max: 500, label: 'Tên công việc' }, assignee_id: { type: 'int', label: 'Người chủ trì' },
      start_date: { type: 'date', label: 'Ngày bắt đầu' }, include_checklist: { type: 'bool' }, include_subtasks: { type: 'bool' },
      include_participants: { type: 'bool' },
    }, { partial: true });
    const start0 = t.start_date || (t.created_at || '').slice(0, 10) || today();
    const delta = b.start_date ? dayDiff(start0, b.start_date) : 0;
    const withChecklist = b.include_checklist !== 0;
    const withPeople = b.include_participants !== 0;
    // Dự án đã đóng / không còn quyền → bản sao không thuộc dự án
    const projectOk = (pid) => { if (!pid) return false; const p = svc.getProject(pid); return !!p && p.status === 'active' && svc.canViewProject(req.user, p); };
    const parentOk = t.parent_id && (() => { const pr = svc.get(t.parent_id); return !!pr && svc.canWork(req.user, pr) && !['done', 'cancelled'].includes(pr.status); })();
    const copy = (src, overrides) => {
      const checklist = withChecklist ? db.all('SELECT content FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id', src.id).map((c) => c.content) : [];
      const pOk = projectOk(src.project_id);
      const nid = svc.create(req.user, {
        title: src.title, description: src.description, expected_output: src.expected_output, assignee_id: src.assignee_id,
        priority: src.priority, start_date: shiftDate(src.start_date || start0, delta), due_date: shiftDate(src.due_date, delta),
        project_id: pOk ? src.project_id : null, section_id: pOk ? src.section_id : null,
        collaborators: withPeople ? svc.participantIds(src.id, 'collaborator') : [], followers: withPeople ? svc.participantIds(src.id, 'follower') : [],
        require_approval: src.require_approval ? 1 : 0, estimated_hours: src.estimated_hours, is_urgent: src.is_urgent, is_important: src.is_important,
        labels: ext.labelIdsOf(src.id), ...overrides,
      }, { checklist });
      // Giá trị trường tùy chỉnh (trừ tệp) khi bản sao vẫn thuộc cùng dự án
      const nt = svc.get(nid);
      if (nt.project_id && nt.project_id === src.project_id) {
        for (const f of ext.fieldsOf(src.project_id).filter((x) => x.type !== 'file' && x.type !== 'heading')) {
          const v = db.value('SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?', src.id, f.id);
          if (v !== undefined && v !== null) db.run('INSERT OR REPLACE INTO task_field_values (task_id, field_id, value, updated_at) VALUES (?, ?, ?, ?)', nid, f.id, v, T());
        }
      }
      svc.hist(nid, req.user.id, 'clone', `nhân bản từ công việc ${ext.codeOf(src.id)}`);
      return nid;
    };
    let subCount = 0;
    const id = db.tx(() => {
      const nid = copy(t, {
        title: b.title || `${t.title} (bản sao)`, assignee_id: b.assignee_id || t.assignee_id, parent_id: parentOk ? t.parent_id : null,
        ...(parentOk ? {} : { project_id: projectOk(t.project_id) ? t.project_id : null }),
      });
      if (b.include_subtasks) {
        for (const s of db.all(`SELECT * FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY id`, t.id)) {
          copy(s, { parent_id: nid, project_id: projectOk(t.project_id) ? t.project_id : null, section_id: projectOk(s.project_id) ? s.section_id : null });
          subCount++;
        }
      }
      return nid;
    });
    audit.log(req, 'task.clone', 'task', id, `Nhân bản công việc #${t.id} "${t.title}"${subCount ? ` kèm ${subCount} việc con` : ''}`, { from: t.id, delta_days: delta });
    res.json({ id, subtasks: subCount });
  }));

  // ------------------------------------------------------------ CHUYỂN TRẠNG THÁI
  r.post('/:id/start', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canWork(req.user, t) && !svc.isCollaborator(req.user, t)) throw forbidden();
    if (t.status !== 'todo') throw badRequest('Công việc không ở trạng thái chưa thực hiện');
    const warnings = ext.enforceOrder(req.user, t, 'start');
    db.update('tasks', t.id, { status: 'doing', updated_at: T() });
    svc.hist(t.id, req.user.id, 'start', 'bắt đầu thực hiện');
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: 'doing', user: req.user });
    notifyTask(t, [t.assigner_id], `${req.user.full_name} bắt đầu thực hiện`, null, req.user.id);
    res.json({ ok: true, warnings });
  }));

  r.post('/:id/progress', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canWork(req.user, t) && !svc.isCollaborator(req.user, t)) throw forbidden('Bạn không tham gia công việc này');
    if (['done', 'cancelled'].includes(t.status)) throw badRequest('Công việc đã kết thúc');
    const { progress, note } = validate(req.body, { progress: { type: 'int', min: 0, max: 100, required: true, label: 'Tiến độ' }, note: { type: 'string', max: 2000 } });
    const warnings = t.status === 'todo' ? ext.enforceOrder(req.user, t, 'start') : [];
    db.update('tasks', t.id, { progress, status: t.status === 'todo' ? 'doing' : t.status, updated_at: T() });
    svc.hist(t.id, req.user.id, 'progress', `cập nhật tiến độ từ ${t.progress}% lên ${progress}%${note ? `: ${note}` : ''}`);
    if (t.status === 'todo') ctx.events.emit('task.status', { task: svc.get(t.id), from: 'todo', to: 'doing', user: req.user });
    if (note) ctx.comments.add(req, 'task', t.id, `[Cập nhật tiến độ ${progress}%] ${note}`);
    else notifyTask(t, [t.assigner_id], `Tiến độ ${progress}%`, null, req.user.id);
    res.json({ ok: true, warnings });
  }));

  r.post('/:id/submit', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canWork(req.user, t)) throw forbidden('Chỉ người chủ trì được báo cáo kết quả');
    if (!['todo', 'doing'].includes(t.status)) throw badRequest('Công việc không ở trạng thái đang thực hiện');
    const open = db.value(`SELECT COUNT(*) FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')`, t.id);
    if (open && !req.body.force) throw badRequest(`Còn ${open} công việc con chưa hoàn thành`);
    const { result } = validate(req.body, { result: { type: 'string', required: true, max: 20000, label: 'Báo cáo kết quả' } });
    const warnings = ext.enforceOrder(req.user, t, 'finish');
    const nowStr = T();
    const selfApprove = !t.require_approval || t.assigner_id === t.assignee_id;
    db.tx(() => {
      db.update('tasks', t.id, {
        result, submitted_at: nowStr, progress: 100, updated_at: nowStr,
        status: selfApprove ? 'done' : 'review', completed_at: selfApprove ? nowStr : null,
      });
      if (req.body.file_ids) files.attach(req.user, req.body.file_ids, 'task', t.id);
      svc.hist(t.id, req.user.id, 'submit', selfApprove ? 'báo cáo kết quả và hoàn thành' : 'báo cáo kết quả, trình người giao duyệt');
    });
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: selfApprove ? 'done' : 'review', user: req.user });
    if (selfApprove) ext.emitLater('task.done', t.id, req.user.id, (x) => x.status === 'done');
    notifyTask(t, selfApprove ? svc.watchers(t.id) : [t.assigner_id], selfApprove ? 'Đã hoàn thành' : `${req.user.full_name} trình duyệt kết quả`, result.slice(0, 200), req.user.id);
    audit.log(req, 'task.submit', 'task', t.id, `Báo cáo kết quả: ${t.title}`);
    res.json({ ok: true, status: selfApprove ? 'done' : 'review', warnings });
  }));

  r.post('/:id/approve', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc được duyệt kết quả');
    if (t.status !== 'review') throw badRequest('Công việc không ở trạng thái chờ duyệt');
    const { quality, note } = validate(req.body, { quality: { type: 'enum', values: ['dat', 'khong_dat'], required: true, label: 'Đánh giá chất lượng' }, note: { type: 'string', max: 2000 } });
    const warnings = ext.enforceOrder(req.user, t, 'finish');
    db.update('tasks', t.id, { status: 'done', completed_at: T(), quality, quality_note: note || null, approved_by: req.user.id, approved_at: T(), updated_at: T() });
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: 'done', user: req.user });
    ext.emitLater('task.done', t.id, req.user.id, (x) => x.status === 'done');
    svc.hist(t.id, req.user.id, 'approve', `duyệt hoàn thành, chất lượng: ${quality === 'dat' ? 'Đạt' : 'Không đạt'}${note ? ` (${note})` : ''}`);
    notifyTask(t, svc.watchers(t.id), `${req.user.full_name} đã duyệt hoàn thành`, `Chất lượng: ${quality === 'dat' ? 'Đạt' : 'Không đạt'}`, req.user.id);
    audit.log(req, 'task.approve', 'task', t.id, `Duyệt hoàn thành: ${t.title}`, { quality });
    res.json({ ok: true, warnings });
  }));

  r.post('/:id/return', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc được trả lại');
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được trả lại');
    if (!['review', 'done'].includes(t.status)) throw badRequest('Chỉ trả lại công việc đã báo cáo kết quả');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do trả lại' } });
    db.update('tasks', t.id, { status: 'doing', completed_at: null, submitted_at: null, quality: null, progress: Math.min(t.progress, 90), updated_at: T() });
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: 'doing', user: req.user });
    svc.hist(t.id, req.user.id, 'return', `trả lại yêu cầu làm lại/bổ sung: ${note}`);
    notifyTask(t, [t.assignee_id], `${req.user.full_name} trả lại kết quả`, note, req.user.id);
    audit.log(req, 'task.return', 'task', t.id, `Trả lại: ${t.title}`, { note });
    res.json({ ok: true });
  }));

  r.post('/:id/cancel', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc được hủy');
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được hủy');
    if (t.status === 'cancelled') throw badRequest('Công việc đã hủy');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } });
    db.update('tasks', t.id, { status: 'cancelled', updated_at: T() });
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: 'cancelled', user: req.user });
    svc.hist(t.id, req.user.id, 'cancel', `hủy công việc: ${reason}`);
    notifyTask(t, svc.watchers(t.id), `${req.user.full_name} đã hủy công việc`, reason, req.user.id);
    audit.log(req, 'task.cancel', 'task', t.id, `Hủy: ${t.title}`, { reason });
    res.json({ ok: true });
  }));

  r.post('/:id/reopen', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden();
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được mở lại');
    if (!['done', 'cancelled'].includes(t.status)) throw badRequest('Công việc đang mở');
    db.update('tasks', t.id, { status: 'doing', completed_at: null, updated_at: T() });
    svc.hist(t.id, req.user.id, 'reopen', 'mở lại công việc');
    ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: 'doing', user: req.user });
    notifyTask(t, svc.watchers(t.id), `${req.user.full_name} mở lại công việc`, null, req.user.id);
    audit.log(req, 'task.reopen', 'task', t.id, `Mở lại: ${t.title}`);
    res.json({ ok: true });
  }));

  // Kéo thả trên Kanban: đổi nhóm việc hoặc trạng thái đơn giản
  r.post('/:id/move', ah(async (req, res) => {
    const t = loadTask(req);
    const upd = { updated_at: T() };
    let warnings = [];
    if (req.body.section_id !== undefined) {
      if (!svc.canWork(req.user, t)) throw forbidden();
      upd.section_id = toInt(req.body.section_id);
      if (upd.section_id && !db.get('SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?', upd.section_id, t.project_id || -1)) throw badRequest('Nhóm việc không thuộc dự án của công việc');
    }
    if (req.body.status && req.body.status !== t.status) {
      const to = req.body.status;
      if (to === 'doing' && t.status === 'todo' && (svc.canWork(req.user, t) || svc.isCollaborator(req.user, t))) { warnings = ext.enforceOrder(req.user, t, 'start'); upd.status = 'doing'; }
      else if (to === 'todo' && t.status === 'doing' && svc.canWork(req.user, t)) upd.status = 'todo';
      else throw badRequest('Không thể chuyển trực tiếp sang trạng thái này. Hãy dùng chức năng Báo cáo kết quả / Duyệt.');
      svc.hist(t.id, req.user.id, 'status', `chuyển trạng thái thành ${STATUS[upd.status]}`);
    }
    db.update('tasks', t.id, upd);
    if (upd.status) ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: upd.status, user: req.user });
    res.json({ ok: true, warnings });
  }));

  // ------------------------------------------------------------ GIA HẠN
  r.post('/:id/extensions', ah(async (req, res) => {
    const t = loadTask(req);
    if (t.assignee_id !== req.user.id) throw forbidden('Chỉ người chủ trì được đề nghị gia hạn');
    if (!['todo', 'doing'].includes(t.status)) throw badRequest('Công việc không còn đang thực hiện');
    if (db.get(`SELECT 1 FROM task_extensions WHERE task_id = ? AND status = 'pending'`, t.id)) throw badRequest('Đã có đề nghị gia hạn đang chờ duyệt');
    const { new_due, reason } = validate(req.body, { new_due: { type: 'string', required: true, label: 'Hạn mới' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    const nd = normDue(new_due);
    if (t.due_date && nd <= t.due_date) throw badRequest('Hạn mới phải sau hạn hiện tại');
    const eid = db.insert('task_extensions', { task_id: t.id, requested_by: req.user.id, old_due: t.due_date, new_due: nd, reason, status: 'pending', created_at: T() });
    svc.hist(t.id, req.user.id, 'extension', `đề nghị gia hạn đến ${nd.slice(0, 16)}: ${reason}`);
    let shifted = [];
    if (t.assigner_id === req.user.id) {
      db.update('task_extensions', eid, { status: 'approved', decided_by: req.user.id, decided_at: T() });
      db.update('tasks', t.id, { due_date: nd, reminded_at: null, updated_at: T() });
      shifted = db.tx(() => ext.autoShift(req.user, t.id));
    } else notifyTask(t, [t.assigner_id], `${req.user.full_name} đề nghị gia hạn`, `Đến ${nd.slice(0, 16)}, lý do: ${reason}`, req.user.id);
    audit.log(req, 'task.extension.request', 'task', t.id, `Đề nghị gia hạn: ${t.title}`, { new_due: nd });
    res.json({ id: eid, shifted });
  }));
  r.post('/extensions/:eid/decide', ah(async (req, res) => {
    const e = db.get('SELECT * FROM task_extensions WHERE id = ?', toInt(req.params.eid));
    if (!e) throw notFound();
    const t = svc.get(e.task_id);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc được duyệt gia hạn');
    if (e.status !== 'pending') throw badRequest('Đề nghị đã được xử lý');
    const approve = !!req.body.approve;
    let shifted = [];
    db.tx(() => {
      db.update('task_extensions', e.id, { status: approve ? 'approved' : 'rejected', decided_by: req.user.id, decided_at: T(), note: req.body.note ? String(req.body.note).slice(0, 2000) : null });
      if (approve) db.update('tasks', t.id, { due_date: e.new_due, reminded_at: null, overdue_notified_at: null, updated_at: T() });
      svc.hist(t.id, req.user.id, 'extension.decide', `${approve ? 'đồng ý' : 'không đồng ý'} gia hạn${approve ? ` đến ${e.new_due.slice(0, 16)}` : ''}${req.body.note ? `: ${req.body.note}` : ''}`);
      if (approve) shifted = ext.autoShift(req.user, t.id);
    });
    notifyTask(t, [e.requested_by], `${approve ? 'Đồng ý' : 'Không đồng ý'} gia hạn`, req.body.note || null, req.user.id);
    audit.log(req, 'task.extension', 'task', t.id, `${approve ? 'Duyệt' : 'Từ chối'} gia hạn`);
    res.json({ ok: true, shifted });
  }));

  // ------------------------------------------------------------ CHECKLIST
  r.post('/:id/checklist', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canWork(req.user, t) && !svc.isCollaborator(req.user, t)) throw forbidden();
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành');
    const { content } = validate(req.body, { content: { type: 'string', required: true, max: 500, label: 'Nội dung' } });
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM task_checklist WHERE task_id = ?', t.id);
    res.json({ id: db.run('INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?)', t.id, content, max + 1).id });
  }));
  r.put('/checklist/:cid', ah(async (req, res) => {
    const c = db.get('SELECT * FROM task_checklist WHERE id = ?', toInt(req.params.cid));
    if (!c) throw notFound();
    const t = svc.get(c.task_id);
    if (!t || (!svc.canWork(req.user, t) && !svc.isCollaborator(req.user, t))) throw forbidden();
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành');
    const upd = {};
    if (req.body.done !== undefined) { upd.done = req.body.done ? 1 : 0; upd.done_by = req.body.done ? req.user.id : null; upd.done_at = req.body.done ? T() : null; }
    if (req.body.content) upd.content = String(req.body.content).slice(0, 500);
    db.update('task_checklist', c.id, upd);
    if (upd.done !== undefined) svc.hist(t.id, req.user.id, 'checklist', `${upd.done ? 'hoàn thành' : 'bỏ hoàn thành'} mục: ${c.content}`);
    // Tự tính tiến độ theo checklist nếu chưa nhập tay
    const tot = db.value('SELECT COUNT(*) FROM task_checklist WHERE task_id = ?', t.id);
    const dn = db.value('SELECT COUNT(*) FROM task_checklist WHERE task_id = ? AND done = 1', t.id);
    let warnings = [];
    if (tot && ['todo', 'doing'].includes(t.status)) {
      let status = dn ? 'doing' : t.status;
      // Chưa đủ điều kiện bắt đầu theo phụ thuộc (dự án chặn) → giữ trạng thái chưa thực hiện
      if (status === 'doing' && t.status === 'todo') { try { warnings = ext.enforceOrder(req.user, t, 'start'); } catch (_) { status = 'todo'; } }
      db.update('tasks', t.id, { progress: Math.round((dn / tot) * 100), status });
      if (status !== t.status) ctx.events.emit('task.status', { task: svc.get(t.id), from: t.status, to: status, user: req.user });
    }
    res.json({ ok: true, warnings });
  }));
  r.delete('/checklist/:cid', ah(async (req, res) => {
    const c = db.get('SELECT * FROM task_checklist WHERE id = ?', toInt(req.params.cid));
    if (!c) throw notFound();
    const t = svc.get(c.task_id);
    if (!t || !svc.canWork(req.user, t)) throw forbidden();
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành');
    db.run('DELETE FROM task_checklist WHERE id = ?', c.id);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ BÁO CÁO THỐNG KÊ
  r.get('/report', (req, res) => {
    const from = String(req.query.from || `${today().slice(0, 7)}-01`);
    const endOfMonth = () => { const d = new Date(); const e = new Date(d.getFullYear(), d.getMonth() + 1, 0); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`; };
    const to = String(req.query.to || endOfMonth());
    const canAll = rbac.can(req.user, PERM.report) || rbac.can(req.user, PERM.viewAll);
    let deptIds = canAll ? null : req.user.managedDeptIds;
    if (req.query.department_id) {
      const d = toInt(req.query.department_id);
      if (!canAll && !deptIds.includes(d)) throw forbidden('Bạn không có quyền xem báo cáo phòng này');
      deptIds = [d];
    }
    const userWhere = deptIds ? (deptIds.length ? `AND u.department_id IN (${deptIds.map(() => '?').join(',')})` : 'AND u.id = ?') : '';
    const userParams = deptIds ? (deptIds.length ? deptIds : [req.user.id]) : [];
    const users = db.all(`SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                          WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' ${userWhere} ORDER BY d.sort_order, u.sort_order, u.full_name`, ...userParams);
    const rows = users.map((u) => ({ ...u, ...statsForUser(ctx, u.id, from, to) }));
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `thong-ke-cong-viec-${from}-${to}.csv`, [
        { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Tổng số việc (hạn trong kỳ)', key: 'total' },
        { label: 'Hoàn thành', key: 'completed' }, { label: 'Đúng hạn', key: 'onTime' }, { label: 'Vượt tiến độ', key: 'early' },
        { label: 'Quá hạn chưa xong', key: 'overdueOpen' }, { label: 'Chất lượng đạt', key: 'qualityOk' },
        { label: 'Tỷ lệ hoàn thành (%)', key: 'completionRate' }, { label: 'Tỷ lệ đúng hạn (%)', key: 'onTimeRate' }, { label: 'Tỷ lệ chất lượng (%)', key: 'qualityRate' },
      ], rows);
    }
    res.json({ from, to, rows });
  });

  return { listQuery, LIST_SQL, decorate, loadTask, notifyTask, exportColumns };
}

module.exports.normDue = normDue;
module.exports.PERM = PERM;
module.exports.PRIORITY = PRIORITY;
