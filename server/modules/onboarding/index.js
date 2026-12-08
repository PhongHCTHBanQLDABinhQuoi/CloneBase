'use strict';
/**
 * Module HỘI NHẬP – NGHỈ VIỆC (tương đương Base Onboard):
 *  - Mẫu quy trình (hội nhập / nghỉ việc, chuyển công tác): danh sách đầu mục; người phụ trách theo vai trò, người cụ thể,
 *    quản lý trực tiếp của nhân sự hoặc chính nhân sự; hạn = số ngày làm việc sau ngày bắt đầu (ctx.calendar.addWorkingDays).
 *  - Khởi tạo cho một nhân sự → mỗi đầu mục giao một công việc cho người phụ trách (ctx.tasksService.create,
 *    source_type 'onboarding', source_id = id quy trình); theo dõi % hoàn thành; trạng thái đầu mục đồng bộ theo
 *    công việc (ctx.events 'task.status': hoàn thành → Hoàn thành, hủy → Bỏ qua, mở lại → Đang thực hiện).
 *  - Quyền onboarding.manage (Tổ chức – Nhân sự; quản trị có toàn quyền).
 *
 * Móc nối Cổng nhân viên: portal(ctx, user) → khối “Hội nhập – nghỉ việc” khi người dùng có quy trình hoặc đầu mục phụ trách.
 *
 * Đợt 3: đầu mục dành cho chính người mới (đọc tài liệu và xác nhận; điền biểu mẫu thông tin cá nhân → đề xuất cập nhật hồ sơ
 *  ở module Hồ sơ nhân sự, hoàn thành khi Phòng HCTH duyệt); trạng thái đầu mục Đang chờ, Đang thực hiện, Hoàn thành;
 *  ngày hết thử việc và nhắc trước (07:30 hằng ngày); hook bàn giao đầu mục đang phụ trách.
 *  Dịch vụ cho module khác: ctx.onboardingService.start(actor, { employee_id, start_date, template_id?, note?, probation_end?, owners? })
 *  → { id, items, tasks } (template_id bỏ trống → mẫu hội nhập mặc định). Người gọi tự kiểm quyền.
 */
const { makeService, PERM, KINDS, PROC_STATUS } = require('./service');
const { buildRoutes } = require('./routes');
const { seedTemplates } = require('./seed');
const { today, now } = require('../../core/http');
const { FORM_STEP } = require('./seed');

/** CSDL đang chạy: đầu mục “Đọc và xác nhận…” của chính nhân sự → bước đọc tài liệu; thêm bước khai báo thông tin cá nhân vào mẫu hội nhập. */
function upgradeTemplates(db) {
  db.run(`UPDATE ob_template_items SET item_kind = 'read_ack' WHERE owner_type = 'employee' AND deleted_at IS NULL AND title LIKE 'Đọc và xác nhận%'`);
  const t = now();
  for (const tpl of db.all(`SELECT id FROM ob_templates WHERE kind = 'onboard' AND deleted_at IS NULL`)) {
    if (db.get(`SELECT 1 FROM ob_template_items WHERE template_id = ? AND item_kind = 'form' AND deleted_at IS NULL`, tpl.id)) continue;
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM ob_template_items WHERE template_id = ? AND deleted_at IS NULL', tpl.id);
    db.insert('ob_template_items', {
      template_id: tpl.id, sort_order: max + 1, title: FORM_STEP.title, description: FORM_STEP.description, owner_type: 'employee', owner_role: null, owner_user_id: null,
      due_days: FORM_STEP.due_days, require_approval: 0, item_kind: 'form', form_fields: JSON.stringify(FORM_STEP.fields), created_at: t, updated_at: t,
    });
  }
}

module.exports = {
  id: 'onboarding',
  name: 'Hội nhập – nghỉ việc',
  icon: 'clipboard',
  order: 82,
  nav: [{ path: '/onboarding', label: 'Hội nhập – nghỉ việc', icon: 'clipboard', order: 82 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý mẫu quy trình hội nhập, nghỉ việc; khởi tạo và theo dõi quy trình cho nhân sự' },
  ],
  roleDefaults: {
    hr: [PERM.manage],
    director: [], manager: [], clerk: [], staff: [],
  },
  KINDS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS ob_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                               -- onboard | offboard
  name TEXT NOT NULL, description TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS ob_template_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES ob_templates(id),
  sort_order INTEGER DEFAULT 0, title TEXT NOT NULL, description TEXT,
  owner_type TEXT NOT NULL DEFAULT 'role',          -- role | user | manager (quản lý trực tiếp của nhân sự) | employee
  owner_role TEXT, owner_user_id INTEGER,
  due_days INTEGER NOT NULL DEFAULT 0,              -- số ngày làm việc sau ngày bắt đầu
  require_approval INTEGER NOT NULL DEFAULT 0,      -- công việc giao ra cần người khởi tạo duyệt kết quả
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_tpl_items ON ob_template_items(template_id);

CREATE TABLE IF NOT EXISTS ob_processes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL, template_id INTEGER, template_name TEXT,
  employee_id INTEGER NOT NULL, department_id INTEGER, manager_id INTEGER,
  start_date TEXT NOT NULL, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',            -- active | done | cancelled
  note TEXT, completed_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_proc_emp ON ob_processes(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_ob_proc_status ON ob_processes(status);

CREATE TABLE IF NOT EXISTS ob_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, process_id INTEGER NOT NULL REFERENCES ob_processes(id),
  template_item_id INTEGER, sort_order INTEGER DEFAULT 0, title TEXT NOT NULL, description TEXT,
  owner_type TEXT, owner_role TEXT, owner_id INTEGER, due_date TEXT, require_approval INTEGER NOT NULL DEFAULT 0,
  task_id INTEGER, status TEXT NOT NULL DEFAULT 'open',   -- open | done | skipped
  done_at TEXT, done_by INTEGER, note TEXT,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_items_proc ON ob_items(process_id);
CREATE INDEX IF NOT EXISTS idx_ob_items_owner ON ob_items(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_ob_items_task ON ob_items(task_id);

CREATE TABLE IF NOT EXISTS ob_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, process_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_hist ON ob_history(process_id);
`,
  }, {
    id: '002_self_steps',
    sql: `
ALTER TABLE ob_template_items ADD COLUMN item_kind TEXT NOT NULL DEFAULT 'task';   -- task | read_ack | form
ALTER TABLE ob_template_items ADD COLUMN doc_url TEXT;                              -- tài liệu cần đọc (đường dẫn)
ALTER TABLE ob_template_items ADD COLUMN form_fields TEXT;                          -- JSON khóa trường hồ sơ cần khai báo
ALTER TABLE ob_items ADD COLUMN item_kind TEXT NOT NULL DEFAULT 'task';
ALTER TABLE ob_items ADD COLUMN doc_url TEXT;
ALTER TABLE ob_items ADD COLUMN form_fields TEXT;
ALTER TABLE ob_items ADD COLUMN change_request_id INTEGER;                          -- đề xuất cập nhật hồ sơ (module Hồ sơ nhân sự)
ALTER TABLE ob_items ADD COLUMN started_at TEXT;
ALTER TABLE ob_processes ADD COLUMN probation_end TEXT;                             -- ngày hết thử việc
CREATE TABLE IF NOT EXISTS ob_reminders (
  process_id INTEGER NOT NULL, kind TEXT NOT NULL, due_date TEXT NOT NULL, sent_at TEXT, PRIMARY KEY (process_id, kind, due_date));
`,
    up: upgradeTemplates,
  }],

  seed(ctx) { seedTemplates(ctx); },

  init(ctx) {
    const { db, entities, events } = ctx;
    const svc = makeService(ctx);
    ctx.onboardingService = svc;
    entities.register('ob_process', {
      canView: (user, id) => svc.canView(user, svc.getProcess(id)),
      canComment: (user, id) => svc.canView(user, svc.getProcess(id)),
      canAttach: (user, id) => { const p = svc.getProcess(id); return !!p && (svc.canManageProcess(user, p) || p.employee_id === user.id); },
      canDeleteFile: (user, id) => svc.canManageProcess(user, svc.getProcess(id)),
      title: (id) => { const p = svc.getProcess(id); return p ? `${KINDS[p.kind]}: ${svc.nameOf(p.employee_id)}` : `Quy trình #${id}`; },
      link: (id) => `/onboarding/${id}`,
      watchers: (id) => svc.watchers(id),
    });

    // Tài liệu cần đọc gắn với đầu mục mẫu: người quản lý mẫu, hoặc người có đầu mục được tạo từ mẫu này (chính người mới)
    entities.register('ob_template_item', {
      canView: (user, id) => svc.canManage(user) || !!db.get(`SELECT 1 FROM ob_items i JOIN ob_processes p ON p.id = i.process_id
                                                              WHERE i.template_item_id = ? AND p.deleted_at IS NULL AND (p.employee_id = ? OR i.owner_id = ? OR p.manager_id = ? OR p.created_by = ?)`, id, user.id, user.id, user.id, user.id),
      canComment: () => false,
      canAttach: (user, id) => svc.canManage(user) && !!db.get('SELECT 1 FROM ob_template_items WHERE id = ? AND deleted_at IS NULL', id),
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => `Tài liệu hội nhập #${id}`,
      link: () => '/onboarding/templates',
      watchers: () => [],
    });
    // Kết quả duyệt đề xuất cập nhật hồ sơ của đầu mục biểu mẫu (module Hồ sơ nhân sự)
    events.on('hrm.change_request.decided', (payload) => {
      try { svc.onChangeDecided(payload); } catch (e) { console.error('[onboarding] Kết quả duyệt đề xuất:', e.message); }
    });
    ctx.scheduler.daily('onboarding.probation', '07:30', () => svc.runProbationReminders());

    // Đồng bộ đầu mục theo trạng thái công việc liên kết
    events.on('task.status', ({ task, user } = {}) => {
      try {
        if (!task || task.source_type !== 'onboarding') return;
        const item = db.get('SELECT * FROM ob_items WHERE task_id = ?', task.id);
        if (!item) return;
        const p = svc.getProcess(item.process_id);
        if (!p || p.status === 'cancelled') return;
        db.tx(() => {
          if (svc.applyTaskStatus(item, task, user ? user.id : null)) svc.refreshProcess(p.id, user ? user.id : null);
        });
      } catch (e) { console.error('[onboarding] Đồng bộ công việc:', e.message); }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx, ctx.onboardingService); },

  summary(ctx, user) {
    const svc = ctx.onboardingService;
    if (!svc) return null;
    const { db } = ctx;
    const td = today();
    const cards = []; const lists = [];
    if (svc.canManage(user)) {
      const active = db.all(`SELECT p.*, e.full_name AS employee_name FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id
                             WHERE p.deleted_at IS NULL AND p.status = 'active' ORDER BY p.start_date LIMIT 50`);
      const overdue = db.value(`SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id
                                WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.due_date < ?`, td);
      const unassigned = db.value(`SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id
                                   WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id IS NULL`);
      cards.push({ label: 'Quy trình hội nhập, nghỉ việc đang thực hiện', value: active.length, link: '/onboarding?status=active', tone: 'cyan', icon: 'clipboard', kind: 'info' });
      if (overdue) cards.push({ label: 'Đầu mục hội nhập, nghỉ việc quá hạn', value: overdue, link: '/onboarding?status=active', tone: 'red', icon: 'clipboard' });
      if (unassigned) cards.push({ label: 'Đầu mục hội nhập, nghỉ việc chưa có người phụ trách', value: unassigned, link: '/onboarding?status=active', tone: 'orange', icon: 'clipboard' });
      if (active.length) {
        lists.push({
          title: 'Hội nhập, nghỉ việc đang thực hiện', link: '/onboarding', icon: 'clipboard', emptyText: 'Không có quy trình đang thực hiện',
          items: active.slice(0, 6).map((p) => {
            const pr = svc.progress(p.id);
            return { title: p.employee_name, subtitle: `${KINDS[p.kind]}, bắt đầu ${svc.fmtD(p.start_date)}`, link: `/onboarding/${p.id}`, badge: `${pr.pct}%`, badgeColor: pr.overdue ? 'red' : 'blue' };
          }),
        });
      }
    }
    const mine = db.get(`SELECT * FROM ob_processes WHERE deleted_at IS NULL AND status = 'active' AND employee_id = ? ORDER BY id DESC LIMIT 1`, user.id);
    if (mine && !svc.canManage(user)) {
      cards.push({ label: mine.kind === 'onboard' ? 'Tiến độ hội nhập của tôi' : 'Tiến độ thủ tục nghỉ việc của tôi', value: `${svc.progress(mine.id).pct}%`, link: `/onboarding/${mine.id}`, tone: 'cyan', icon: 'clipboard', kind: 'info' });
    }
    if (!cards.length && !lists.length) return null;
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.onboardingService;
    const vis = svc.visibleWhere(user);
    return ctx.db.all(`SELECT p.id, p.kind, p.status, p.start_date, e.full_name AS employee_name FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id
                       WHERE p.deleted_at IS NULL AND ${vis.where} AND (e.full_name LIKE ? OR p.template_name LIKE ?) ORDER BY p.id DESC LIMIT 10`,
    ...vis.params, `%${q}%`, `%${q}%`)
      .map((p) => ({ type: 'Hội nhập – nghỉ việc', title: `${KINDS[p.kind]}: ${p.employee_name}`, subtitle: `Bắt đầu ${svc.fmtD(p.start_date)}, ${PROC_STATUS[p.status]}`, link: `/onboarding/${p.id}` }));
  },

  /** Móc nối Cổng nhân viên (hợp đồng: docs/03 — Cổng nhân viên). */
  portal(ctx, user) {
    const svc = ctx.onboardingService;
    if (!svc) return null;
    const { db } = ctx;
    const td = today();
    const p = db.get(`SELECT * FROM ob_processes WHERE deleted_at IS NULL AND employee_id = ? AND status IN ('active','done') ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, id DESC LIMIT 1`, user.id);
    const owned = db.all(`SELECT i.id, i.title, i.due_date, i.process_id, e.full_name AS employee_name FROM ob_items i JOIN ob_processes p ON p.id = i.process_id
                          LEFT JOIN users e ON e.id = p.employee_id
                          WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id = ? AND p.employee_id <> ?
                          ORDER BY i.due_date LIMIT 5`, user.id, user.id);
    if (!p && !owned.length) return null;
    const items = [];
    if (p) {
      const pr = svc.progress(p.id);
      items.push({ label: p.kind === 'onboard' ? 'Quy trình hội nhập của tôi' : 'Thủ tục nghỉ việc của tôi', value: `${pr.pct}%, ${PROC_STATUS[p.status].toLowerCase()}`, link: `/onboarding/${p.id}` });
      items.push({ label: 'Ngày bắt đầu', value: svc.fmtD(p.start_date) });
      if (pr.open) items.push({ label: 'Đầu mục còn lại', value: `${pr.open}${pr.overdue ? `, ${pr.overdue} quá hạn` : ''}`, link: `/onboarding/${p.id}`, tone: pr.overdue ? 'red' : undefined });
      const mine = db.value(`SELECT COUNT(*) FROM ob_items WHERE process_id = ? AND owner_id = ? AND item_kind IN ('read_ack','form') AND status IN ('open','pending')`, p.id, user.id);
      if (mine && p.status === 'active') items.push({ label: 'Bước tôi cần tự thực hiện', value: mine, link: `/onboarding/${p.id}`, tone: 'orange' });
      if (p.probation_end && p.kind === 'onboard') items.push({ label: 'Hết thời gian thử việc', value: svc.fmtD(p.probation_end) });
    }
    if (owned.length) items.push({ label: 'Đầu mục tôi phụ trách cho người khác', value: owned.length, link: '/onboarding?scope=mine', tone: owned.some((i) => i.due_date < td) ? 'red' : undefined });
    return {
      title: 'Hội nhập – nghỉ việc', icon: 'clipboard', link: '/onboarding', order: 15, items,
      list: owned.map((i) => ({ title: i.title, subtitle: `${i.employee_name}, hạn ${svc.fmtD(i.due_date)}`, link: `/onboarding/${i.process_id}`, badge: i.due_date < td ? 'Quá hạn' : null, badgeColor: 'red' })),
    };
  },

  /**
   * Bàn giao khi nhân sự nghỉ / điều chuyển: đầu mục hội nhập, nghỉ việc ĐANG MỞ mà `from` phụ trách (không gồm quy trình của chính `from`
   * và bước dành cho chính người mới), quy trình đang chạy có `from` là quản lý trực tiếp → chuyển sang `to`.
   * Công việc (module Công việc) đã giao cho `from` do hook bàn giao của module Công việc chuyển.
   */
  async handover(ctx, { from, to, dryRun, actor }) {
    const { db } = ctx;
    const svc = ctx.onboardingService;
    const items = db.all(`SELECT i.id, i.process_id, i.title FROM ob_items i JOIN ob_processes p ON p.id = i.process_id
                          WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id = ? AND p.employee_id <> ?
                            AND COALESCE(i.item_kind, 'task') = 'task'`, from, from);
    const procs = db.all(`SELECT id FROM ob_processes WHERE deleted_at IS NULL AND status = 'active' AND manager_id = ? AND employee_id <> ?`, from, from);
    if (!dryRun && to && (items.length || procs.length)) {
      const toName = svc.nameOf(to); const fromName = svc.nameOf(from);
      db.tx(() => {
        for (const it of items) {
          db.update('ob_items', it.id, { owner_id: to, updated_at: now() });
          svc.hist(it.process_id, actor ? actor.id : null, 'handover', `bàn giao đầu mục “${it.title}” từ ${fromName} sang ${toName}`);
        }
        for (const p of procs) {
          db.update('ob_processes', p.id, { manager_id: to, updated_at: now() });
          svc.hist(p.id, actor ? actor.id : null, 'handover', `đổi quản lý trực tiếp theo dõi từ ${fromName} sang ${toName}`);
        }
      });
      ctx.audit.log({ user: actor || null }, 'onboarding.handover', 'user', from, `Bàn giao ${items.length} đầu mục hội nhập, nghỉ việc và ${procs.length} quy trình theo dõi sang ${toName}`);
    }
    return { label: 'Đầu mục hội nhập, nghỉ việc đang phụ trách', count: items.length + procs.length };
  },
};
