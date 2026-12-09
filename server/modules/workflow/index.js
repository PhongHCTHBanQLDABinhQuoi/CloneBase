'use strict';
/**
 * Module QUY TRÌNH (tương đương Base Workflow):
 *  thiết kế mẫu quy trình (trường chung + trường theo bước đầu vào/đầu ra, các bước có người phụ trách mặc định, thời hạn theo ngày
 *  làm việc, người theo dõi bước; lý do thất bại; chuyển tiếp sang quy trình khác; bộ đếm số phiếu; phòng được tạo/xem phiếu),
 *  phiếu chạy theo quy trình: tạo – chuyển bước (kiểm tra trường bắt buộc) – trả về – giao lại – hoàn thành – hủy – thất bại – mở lại
 *  – chuyển tiếp; Kanban theo bước, cảnh báo quá hạn bước, thống kê, giao việc từ phiếu, nhập/xuất CSV, nạp mẫu theo Base.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');
const F = require('./fields');
const K = require('../requests/fieldkit');
const { makeService, PERM, JOB_STATUS, ASSIGNEE_TYPES, VISIT_RESULT, COUNTER_RESET, DEFAULT_COUNTER_PATTERN, parseJson } = require('./service');
const { seedTemplates, seedBaseTemplates } = require('./seed');

/** Tên bước kèm số thứ tự — bỏ số thứ tự nếu tên bước đã có mã số (VD “7.1.1 Tổ Pháp chế…” theo Base). */
const stepTitle = (s) => (/^\d/.test(s.name || '') ? s.name : `${s.step_no}. ${s.name}`);
const extras = require('./extras');

/** Dịch vụ nội bộ theo ctx (routes dùng); ctx.workflowService là dịch vụ công khai cho module khác. */
const INTERNAL = new WeakMap();

/**
 * Dịch vụ công khai ctx.workflowService — các hàm rõ ràng cho module khác (VD nhóm Liên kết tự động):
 *   get(id) → phiếu (bản ghi wf_jobs) | null
 *   create(user, { template_id, title, description?, data?, urgent?, followers?, assignee_id?, file_ids? }, { force? }) → phiếu
 *   advance(user, jobOrId, { to_step_id?, assignee_id?, note?, data?, complete_if_last? = true }, { force? }) → phiếu
 *       chuyển sang bước kế tiếp (hoặc bước chỉ định); phiếu ở bước kết thúc và không chỉ định bước → hoàn thành phiếu
 *   fail(user, jobOrId, { reason, note? }, { force? }) → phiếu (đánh dấu thất bại)
 *   rollback(user, jobOrId, { to_step_id?, note }, { force? }) → phiếu (kéo ngược về bước trước, giữ dữ liệu)
 * user: đối tượng người dùng (req.user) hoặc id người dùng. force = true: bỏ qua kiểm tra quyền xử lý / tạo phiếu
 * (nơi gọi tự chịu trách nhiệm kiểm tra). Mọi hàm chạy trong giao dịch, phát sự kiện workflow.* sau khi ghi thành công.
 * Ngoài ra giữ các hàm đọc của dịch vụ nội bộ (canView, visibleWhere, hist, nameOf, linksOf, …).
 */
function publicApi(ctx, svc) {
  const { badRequest: bad, forbidden: deny, notFound: nf } = require('../../core/http');
  const asUser = (u) => {
    if (u && typeof u === 'object' && u.perms instanceof Set) return u;
    const id = Number(u && typeof u === 'object' ? u.id : u);
    const x = Number.isInteger(id) ? ctx.rbac.loadUser(id) : null;
    if (!x) throw bad('Người thực hiện không hợp lệ');
    return x;
  };
  const jobOf = (x) => {
    const j = svc.get(Number(x && typeof x === 'object' ? x.id : x));
    if (!j) throw nf('Không tìm thấy phiếu quy trình');
    return j;
  };
  return {
    ...svc,
    get: (id) => svc.get(Number(id)) || null,
    create(user, input = {}, { force = false } = {}) {
      const u = asUser(user);
      const tpl = svc.getTpl(Number(input.template_id));
      if (!tpl || !tpl.is_active) throw bad('Quy trình không tồn tại hoặc đã ngừng sử dụng');
      if (!force && !svc.canCreate(u, tpl)) throw deny('Người thực hiện không được tạo phiếu theo quy trình này');
      const title = String(input.title || '').trim().slice(0, 500);
      if (!title) throw bad('Tiêu đề phiếu là bắt buộc');
      const start = svc.startStepOf(tpl);
      const data = svc.prepareData(u, tpl, null, input.data || {}, { draft: true, only: (f) => !f.stage_key || (start && f.stage_key === start.step_key && f.io === 'input') });
      return svc.tx(() => {
        const j = svc.create(u, tpl, { title, description: input.description || null, data, urgent: !!input.urgent, followers: input.followers || [], assignee_id: input.assignee_id || null });
        if (Array.isArray(input.file_ids) && input.file_ids.length) ctx.files.attach(u, input.file_ids, 'workflow_job', j.id);
        return svc.get(j.id);
      });
    },
    advance(user, job, opts = {}, { force = false } = {}) {
      const u = asUser(user); const j = jobOf(job);
      if (j.status !== 'active') throw bad('Phiếu không còn đang xử lý');
      const next = svc.nextStepOf(j);
      const completeIfLast = opts.complete_if_last !== false;
      return svc.tx(() => {
        if (!opts.to_step_id && !next) {
          if (!completeIfLast) throw bad('Phiếu đang ở bước cuối');
          return svc.complete(u, j, { note: opts.note || null, data: opts.data || null }, { force });
        }
        return svc.forward(u, j, { assignee_id: opts.assignee_id || null, note: opts.note || null, data: opts.data || null, to_step_id: opts.to_step_id || null }, { force });
      });
    },
    fail(user, job, opts = {}, { force = false } = {}) {
      const u = asUser(user); const j = jobOf(job);
      if (j.status !== 'active') throw bad('Phiếu không còn đang xử lý');
      return svc.tx(() => svc.fail(u, j, { reason: opts.reason, note: opts.note || null }, { force }));
    },
    rollback(user, job, opts = {}, { force = false } = {}) {
      const u = asUser(user); const j = jobOf(job);
      if (j.status !== 'active') throw bad('Phiếu không còn đang xử lý');
      if (!opts.note) throw bad('Cần ghi lý do kéo ngược');
      return svc.tx(() => svc.back(u, j, { to_step_id: opts.to_step_id || null, note: String(opts.note).slice(0, 4000) }, { force }));
    },
  };
}

module.exports = {
  id: 'workflow',
  name: 'Quy trình',
  icon: 'workflow',
  order: 25,
  nav: [{ path: '/workflow', label: 'Quy trình', icon: 'workflow', order: 25 }],
  permissions: [
    { code: PERM.templates, name: 'Thiết kế, quản lý mẫu quy trình' },
    { code: PERM.viewAll, name: 'Xem toàn bộ phiếu quy trình của cơ quan' },
  ],
  roleDefaults: { director: [PERM.templates, PERM.viewAll], manager: [PERM.templates], hr: [], clerk: [], staff: [] },
  JOB_STATUS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS wf_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT, description TEXT, department_id INTEGER, color TEXT,
  fields TEXT NOT NULL DEFAULT '[]', default_followers TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS wf_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL, step_no INTEGER NOT NULL, name TEXT NOT NULL, description TEXT,
  assignee_type TEXT NOT NULL DEFAULT 'creator', assignee_user_id INTEGER, assignee_role TEXT, assignee_dept_id INTEGER,
  duration_days INTEGER, is_final INTEGER NOT NULL DEFAULT 0, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_steps_tpl ON wf_steps(template_id, step_no);
CREATE TABLE IF NOT EXISTS wf_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL,
  code TEXT, code_prefix TEXT, code_year INTEGER, code_seq INTEGER,
  title TEXT NOT NULL, description TEXT, data TEXT NOT NULL DEFAULT '{}', urgent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  current_step_id INTEGER, current_visit_id INTEGER, assignee_id INTEGER, step_started_at TEXT, step_due_at TEXT,
  overdue_notified_at TEXT, completed_at TEXT, cancelled_at TEXT, cancel_reason TEXT,
  department_id INTEGER, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wf_jobs_code ON wf_jobs(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wf_jobs_tpl ON wf_jobs(template_id, status);
CREATE INDEX IF NOT EXISTS idx_wf_jobs_assignee ON wf_jobs(assignee_id, status);
CREATE TABLE IF NOT EXISTS wf_job_followers (job_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (job_id, user_id));
CREATE INDEX IF NOT EXISTS idx_wf_fol_user ON wf_job_followers(user_id);
CREATE TABLE IF NOT EXISTS wf_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, step_id INTEGER NOT NULL, step_no INTEGER, step_name TEXT,
  assignee_id INTEGER, started_at TEXT NOT NULL, due_at TEXT, ended_at TEXT, result TEXT, note TEXT, ended_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_wf_visits_job ON wf_visits(job_id);
CREATE INDEX IF NOT EXISTS idx_wf_visits_step ON wf_visits(step_id);
CREATE INDEX IF NOT EXISTS idx_wf_visits_user ON wf_visits(assignee_id);
CREATE TABLE IF NOT EXISTS wf_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_hist_job ON wf_history(job_id);
`,
  }, {
    // Nâng cấp theo Base Workflow: trường theo bước, thất bại, chuyển tiếp, bộ đếm, theo dõi bước, phòng được tạo/xem
    id: '002_base_workflow',
    sql: `
ALTER TABLE wf_templates ADD COLUMN fail_reasons TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_templates ADD COLUMN forwards TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_templates ADD COLUMN create_depts TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_templates ADD COLUMN view_depts TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_templates ADD COLUMN managers TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_templates ADD COLUMN counter_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wf_templates ADD COLUMN counter_pattern TEXT;
ALTER TABLE wf_templates ADD COLUMN counter_reset TEXT NOT NULL DEFAULT 'none';
ALTER TABLE wf_templates ADD COLUMN counter_value INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wf_templates ADD COLUMN counter_period TEXT;
ALTER TABLE wf_templates ADD COLUMN start_step_key TEXT;
ALTER TABLE wf_steps ADD COLUMN step_key TEXT;
ALTER TABLE wf_steps ADD COLUMN followers TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wf_steps ADD COLUMN follower_depts TEXT NOT NULL DEFAULT '[]';
UPDATE wf_steps SET step_key = 's' || id WHERE step_key IS NULL;
ALTER TABLE wf_jobs ADD COLUMN counter_no TEXT;
ALTER TABLE wf_jobs ADD COLUMN counter_seq INTEGER;
ALTER TABLE wf_jobs ADD COLUMN failed_at TEXT;
ALTER TABLE wf_jobs ADD COLUMN failed_by INTEGER;
ALTER TABLE wf_jobs ADD COLUMN fail_reason TEXT;
ALTER TABLE wf_jobs ADD COLUMN fail_note TEXT;
ALTER TABLE wf_jobs ADD COLUMN reopened_at TEXT;
CREATE TABLE IF NOT EXISTS wf_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_job_id INTEGER NOT NULL, to_job_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'forward',
  note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_links_from ON wf_links(from_job_id);
CREATE INDEX IF NOT EXISTS idx_wf_links_to ON wf_links(to_job_id);
`,
  }, {
    // Ủy quyền (nhật ký “thay mặt”), nhãn phiếu, lưu trữ phiếu đã kết thúc
    id: '003_uy_quyen_nhan_luu_tru',
    sql: `
ALTER TABLE wf_history ADD COLUMN on_behalf_of INTEGER;
ALTER TABLE wf_visits ADD COLUMN ended_on_behalf_of INTEGER;
ALTER TABLE wf_jobs ADD COLUMN archived_at TEXT;
ALTER TABLE wf_jobs ADD COLUMN archived_by INTEGER;
CREATE INDEX IF NOT EXISTS idx_wf_jobs_archived ON wf_jobs(archived_at);
CREATE INDEX IF NOT EXISTS idx_wf_visits_ended_by ON wf_visits(ended_by);
CREATE TABLE IF NOT EXISTS wf_job_tags (
  job_id INTEGER NOT NULL, tag TEXT NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (job_id, tag));
CREATE INDEX IF NOT EXISTS idx_wf_tags_tag ON wf_job_tags(tag);
`,
  }, {
    // Đợt 3: tùy chọn mẫu (khóa thông tin chung, chặn sửa bước trước, kéo ngược, tự lưu trữ, email), cấu hình bước
    // (giao người theo điều kiện, kiểu giao, tự chuyển bước, SLA theo điều kiện, việc cần làm, ký điện tử),
    // dữ liệu trường bảo mật tách riêng, việc cần làm theo bước, mẫu in Word, khóa tệp trình ký
    id: '004_dot3_mo_rong',
    sql: `
ALTER TABLE wf_templates ADD COLUMN options TEXT NOT NULL DEFAULT '{}';
ALTER TABLE wf_steps ADD COLUMN config TEXT NOT NULL DEFAULT '{}';
ALTER TABLE wf_jobs ADD COLUMN secure_data TEXT NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS wf_checklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, step_id INTEGER NOT NULL, visit_id INTEGER, content TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, done_by INTEGER, done_at TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_check_visit ON wf_checklist(visit_id);
CREATE INDEX IF NOT EXISTS idx_wf_check_job ON wf_checklist(job_id);
CREATE TABLE IF NOT EXISTS wf_print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT, file_id INTEGER NOT NULL,
  include_comments INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_print_tpl ON wf_print_templates(template_id);
CREATE TABLE IF NOT EXISTS wf_locked_files (
  file_id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, locked_by INTEGER, locked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_locked_job ON wf_locked_files(job_id);
`,
  }],

  seed(ctx) { seedTemplates(ctx); },

  init(ctx) {
    const { db, entities, scheduler, calendar } = ctx;
    const svc = makeService(ctx);
    INTERNAL.set(ctx, svc);
    ctx.workflowService = publicApi(ctx, svc);
    entities.register('workflow_job', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canView(user, svc.get(id)),
      canAttach: (user, id) => {
        const j = svc.get(id);
        if (!j || !svc.canView(user, j)) return false;
        return j.created_by === user.id || svc.isHandler(user, j) || svc.canManage(user, j)
          || !!db.get('SELECT 1 FROM wf_visits WHERE job_id = ? AND assignee_id = ?', j.id, user.id);
      },
      // Tệp đã khóa (để trình ký) không xóa được; còn lại: người tải lên hoặc quản lý quy trình
      isFileLocked: (f) => !!db.get('SELECT 1 FROM wf_locked_files WHERE file_id = ?', f.id),
      canDeleteFile: (user, id, f) => {
        if (db.get('SELECT 1 FROM wf_locked_files WHERE file_id = ?', f.id)) return false;
        const j = svc.get(id);
        return !!j && (f.uploaded_by === user.id || svc.canManage(user, j));
      },
      title: (id) => { const j = svc.get(id); return j ? `${j.code} – ${j.title}` : 'Phiếu quy trình'; },
      link: (id) => `/workflow/jobs/${id}`,
      watchers: (id) => svc.watchers(id),
    });
    entities.register('workflow_print_tpl', {
      canView: (user, id) => !!db.get('SELECT 1 FROM wf_print_templates WHERE id = ? AND deleted_at IS NULL', id),
      canComment: () => false,
      canAttach: (user) => ctx.rbac.can(user, PERM.templates),
      canDeleteFile: (user) => ctx.rbac.can(user, PERM.templates),
      title: (id) => (db.get('SELECT name FROM wf_print_templates WHERE id = ?', id) || {}).name || 'Mẫu in quy trình',
      link: () => '/workflow',
      watchers: () => [],
    });
    // Tự lưu trữ phiếu đã kết thúc quá N ngày (theo cấu hình từng quy trình) — 01:30 hằng ngày
    scheduler.daily('workflow.auto_archive', '01:30', () => {
      const n = svc.tx(() => svc.autoArchive(null));
      if (n) ctx.audit.log(null, 'workflow_job.auto_archive', 'workflow_job', null, `Tự động lưu trữ ${n} phiếu quy trình đã kết thúc`);
    });
    entities.register('workflow_template', {
      canView: (user, id) => !!svc.getTpl(id),
      canComment: (user) => ctx.rbac.can(user, PERM.templates),
      canAttach: (user) => ctx.rbac.can(user, PERM.templates),
      title: (id) => (svc.getTpl(id) || {}).name,
      link: (id) => `/workflow/templates/${id}`,
      watchers: () => [],
    });

    // Cảnh báo phiếu quá hạn bước — 08:00 mỗi ngày làm việc
    scheduler.daily('workflow.overdue', '08:00', () => {
      if (!calendar.isWorkingDay(today())) return;
      const rows = db.all(`SELECT j.*, s.name AS step_name FROM wf_jobs j LEFT JOIN wf_steps s ON s.id = j.current_step_id
                           WHERE j.deleted_at IS NULL AND j.status = 'active' AND j.step_due_at IS NOT NULL AND j.step_due_at < ?`, now());
      for (const j of rows) {
        const due = `${j.step_due_at.slice(8, 10)}/${j.step_due_at.slice(5, 7)}/${j.step_due_at.slice(0, 4)}`;
        // Người xử lý + người đang được người xử lý ủy quyền
        svc.notifyAssignee(j, j.assignee_id, `Quá hạn bước “${j.step_name}”`, `Hạn xử lý bước: ${due}. Đề nghị khẩn trương xử lý, chuyển bước.`, null, 'workflow.overdue');
        if (!j.overdue_notified_at && j.created_by !== j.assignee_id) {
          svc.notifyJob(j, [j.created_by], `Phiếu quá hạn ở bước “${j.step_name}” (${svc.nameOf(j.assignee_id)} đang xử lý)`, `Hạn xử lý bước: ${due}`, null, 'workflow.overdue');
        }
        // Email theo mẫu của quy trình (sự kiện quá hạn bước) — mỗi lượt quá hạn một lần
        if (!j.overdue_notified_at) { const st = svc.getStep(j.current_step_id); svc.sendEmails(j, 'overdue', st ? st.step_key : ''); }
        db.run('UPDATE wf_jobs SET overdue_notified_at = ? WHERE id = ?', now(), j.id);
      }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  /** Bàn giao khi nhân sự nghỉ / điều chuyển: phiếu đang xử lý và việc theo dõi phiếu còn mở của `from` chuyển cho `to`. */
  async handover(ctx, { from, to, dryRun, actor } = {}) {
    const svc = INTERNAL.get(ctx);
    const a = actor && typeof actor === 'object' ? actor : (ctx.rbac.loadUser(Number(actor)) || { id: null, full_name: 'Hệ thống' });
    if (!svc || !from) return { label: 'Quy trình', count: 0 };
    const out = dryRun ? svc.handover(a, from, to, true) : svc.tx(() => svc.handover(a, from, to, false));
    if (!dryRun && out.count) ctx.audit.log({ user: a }, 'workflow_job.handover', 'workflow_job', null, `Bàn giao phiếu quy trình từ ${svc.nameOf(from)} cho ${svc.nameOf(to)}: ${out.jobs} phiếu đang xử lý, ${out.follows} lượt theo dõi`, out);
    return { label: `Quy trình: ${out.jobs} phiếu đang xử lý, ${out.follows} phiếu đang theo dõi`, count: out.count };
  },

  summary(ctx, user) {
    const { db } = ctx;
    const n = now();
    // Phiếu tôi xử lý + phiếu của người đang ủy quyền cho tôi
    const ids = [user.id, ...(ctx.workflowService ? ctx.workflowService.principalsOf(user.id) : [])];
    const mine = db.all(`SELECT j.id, j.code, j.counter_no, j.title, j.step_due_at, j.urgent, j.assignee_id, t.name AS template_name, s.name AS step_name
                         FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id
                         WHERE j.deleted_at IS NULL AND j.status = 'active' AND j.assignee_id IN (${ids.map(() => '?').join(',')})
                         ORDER BY CASE WHEN j.step_due_at IS NULL THEN 1 ELSE 0 END, j.step_due_at, j.id`, ...ids);
    const overdue = mine.filter((j) => j.step_due_at && j.step_due_at < n).length;
    return {
      cards: [
        { label: 'Phiếu quy trình tôi đang xử lý', value: mine.length, link: '/workflow?scope=mine', tone: 'blue', icon: 'workflow' },
        { label: 'Phiếu quá hạn bước', value: overdue, link: '/workflow?scope=mine&tab=overdue', tone: overdue ? 'red' : 'green', icon: 'alert' },
      ],
      lists: [{
        title: 'Phiếu quy trình đang chờ tôi xử lý', link: '/workflow?scope=mine', icon: 'workflow', emptyText: 'Không có phiếu nào đang chờ',
        items: mine.slice(0, 8).map((j) => {
          const od = j.step_due_at && j.step_due_at < n;
          return {
            title: `${j.counter_no ? `[${j.counter_no}] ` : ''}${j.code}, ${j.title}`, link: `/workflow/jobs/${j.id}`,
            subtitle: `${j.template_name}, bước: ${j.step_name || ''}${j.step_due_at ? `, hạn ${j.step_due_at.slice(8, 10)}/${j.step_due_at.slice(5, 7)}` : ''}${j.assignee_id !== user.id ? `, xử lý thay ${ctx.workflowService.nameOf(j.assignee_id)}` : ''}`,
            badge: od ? 'Quá hạn' : (j.urgent ? 'Khẩn' : 'Đang xử lý'), badgeColor: od || j.urgent ? 'red' : 'blue',
          };
        }),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.workflowService;
    const { where, params } = svc.visibleWhere(user);
    return ctx.db.all(`SELECT j.id, j.code, j.counter_no, j.title, j.status, t.name AS template_name, s.name AS step_name FROM wf_jobs j
                       JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id
                       WHERE j.deleted_at IS NULL AND ${where} AND (j.title LIKE ? OR j.code LIKE ? OR j.counter_no LIKE ? OR j.data LIKE ? OR j.description LIKE ?)
                       ORDER BY j.id DESC LIMIT 10`, ...params, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      .map((j) => ({
        type: 'Quy trình', title: `${j.counter_no ? `[${j.counter_no}] ` : ''}${j.code}, ${j.title}`,
        subtitle: `${j.template_name}, ${j.status === 'active' ? `bước: ${j.step_name || ''}` : JOB_STATUS[j.status]}`, link: `/workflow/jobs/${j.id}`,
      }));
  },
};

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, files, auth } = ctx;
  const svc = INTERNAL.get(ctx) || ctx.workflowService;
  const T = () => now();
  const isNum = (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route'));
  r.param('id', isNum);
  r.param('tid', isNum);

  const loadJob = (req) => {
    const j = svc.get(toInt(req.params.id));
    if (!j) throw notFound('Không tìm thấy phiếu');
    if (!svc.canView(req.user, j)) throw forbidden('Bạn không có quyền xem phiếu này');
    return j;
  };
  const loadTpl = (req) => {
    const t = svc.getTpl(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy quy trình');
    return t;
  };
  const canImport = (user, t) => rbac.can(user, PERM.templates) || svc.canManageTpl(user, t);

  // ------------------------------------------------------------ CẤU HÌNH
  r.get('/meta', (req, res) => {
    res.json({
      assigneeTypes: ASSIGNEE_TYPES, fieldTypes: F.FIELD_TYPES, ioTypes: F.IO_TYPES, statuses: JOB_STATUS, visitResults: VISIT_RESULT,
      counterReset: COUNTER_RESET, defaultCounterPattern: DEFAULT_COUNTER_PATTERN, otherReason: 'Khác',
      roles: db.all('SELECT code, name FROM roles ORDER BY id'),
      canManageTemplates: rbac.can(req.user, PERM.templates), canViewAll: rbac.can(req.user, PERM.viewAll),
      // Đợt 3
      assignKinds: svc.ASSIGN_KINDS, prevEdit: svc.PREV_EDIT, backModes: svc.BACK_MODES, emailEvents: svc.EMAIL_EVENTS, emailTo: svc.EMAIL_TO, emailVars: svc.EMAIL_VARS,
      colTypes: K.COL_TYPES, condOps: K.OPS, mailConfigured: !!(ctx.mail && ctx.mail.isConfigured && ctx.mail.isConfigured()),
      hasTables: !!(ctx.tablesService && typeof ctx.tablesService.options === 'function'), tables: extras.tablesList(ctx),
      hasEsign: !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function') && rbac.can(req.user, 'esign.use'),
      hasRequests: !!ctx.requestsService,
    });
  });

  // ------------------------------------------------------------ MẪU QUY TRÌNH
  const tplName = (id) => db.get('SELECT id, name, is_active FROM wf_templates WHERE id = ? AND deleted_at IS NULL', id);
  function tplOut(t, user, { lite = false } = {}) {
    const x = svc.decodeTpl(t);
    x.steps = svc.stepsOf(t.id);
    x.can_manage_jobs = svc.canManageTpl(user, x);
    x.can_create = !!x.is_active && svc.canCreate(user, x);
    x.can_view_all_jobs = svc.canViewTplJobs(user, x);
    x.can_import = canImport(user, x);
    x.counter_next = svc.counterNext(t);
    x.forwards_info = (x.forwards || []).map(tplName).filter(Boolean);
    x.field_count = x.fields.filter((f) => f.type !== 'title').length;
    if (lite) delete x.fields;
    return x;
  }
  r.get('/templates', (req, res) => {
    const all = req.query.all === '1' && rbac.can(req.user, PERM.templates);
    const n = T();
    const vis = svc.visibleWhere(req.user);
    const counts = new Map();
    for (const c of db.all(`SELECT j.template_id, j.status, COUNT(*) AS n,
          SUM(CASE WHEN j.status = 'active' AND j.step_due_at < ? THEN 1 ELSE 0 END) AS od,
          SUM(CASE WHEN j.status = 'active' AND j.assignee_id = ? THEN 1 ELSE 0 END) AS mine
        FROM wf_jobs j WHERE j.deleted_at IS NULL AND ${vis.where} GROUP BY j.template_id, j.status`, n, req.user.id, ...vis.params)) {
      const o = counts.get(c.template_id) || { active: 0, done: 0, failed: 0, cancelled: 0, overdue: 0, mine: 0 };
      o[c.status] = c.n; o.overdue += c.od || 0; o.mine += c.mine || 0;
      counts.set(c.template_id, o);
    }
    const rows = db.all(`SELECT t.*, d.name AS department_name, d.sort_order AS dept_sort FROM wf_templates t LEFT JOIN departments d ON d.id = t.department_id
      WHERE t.deleted_at IS NULL ${all ? '' : 'AND t.is_active = 1'} ORDER BY t.is_active DESC, COALESCE(d.sort_order, 999), t.sort_order, t.id`);
    res.json(rows.map((t) => {
      const c = counts.get(t.id) || {};
      return { ...tplOut(t, req.user, { lite: req.query.lite === '1' }), active_count: c.active || 0, done_count: c.done || 0, failed_count: c.failed || 0, overdue_count: c.overdue || 0, my_count: c.mine || 0 };
    }));
  });
  r.get('/templates/:tid', (req, res) => {
    const t = loadTpl(req);
    if (!t.is_active && !rbac.can(req.user, PERM.templates)) throw notFound('Quy trình đã ngừng sử dụng');
    const out = tplOut(db.get('SELECT * FROM wf_templates WHERE id = ?', t.id), req.user);
    out.department_name = t.department_id ? db.value('SELECT name FROM departments WHERE id = ?', t.department_id) : null;
    res.json(out);
  });

  const userIds = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(Number.isInteger))].filter((id) => db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id));
  const deptIds = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(Number.isInteger))].filter((id) => db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id));
  /** Chuẩn hóa dữ liệu mẫu quy trình gửi lên. Trả về { data, steps } (steps = null nếu không đổi bước). */
  function tplPayload(body, partial, tid = null) {
    body = body || {};
    const data = validate(body, {
      name: { type: 'string', required: !partial, max: 200, label: 'Tên quy trình' },
      code: { type: 'string', max: 10, pattern: /^[A-Za-zĐđ0-9]{1,10}$/, label: 'Ký hiệu mã phiếu' },
      description: { type: 'string', max: 4000 }, department_id: { type: 'int' }, color: { type: 'string', max: 20, pattern: /^#[0-9a-fA-F]{3,8}$/, label: 'Màu' },
      is_active: { type: 'bool' }, sort_order: { type: 'int' },
      counter_enabled: { type: 'bool' }, counter_pattern: { type: 'string', max: 100, label: 'Mẫu số phiếu' },
      counter_reset: { type: 'enum', values: Object.keys(COUNTER_RESET), label: 'Cách đánh số' },
    }, { partial });
    if (data.code) data.code = data.code.toUpperCase();
    if (data.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', data.department_id)) throw badRequest('Phòng phụ trách không tồn tại');
    if (data.counter_pattern !== undefined) {
      data.counter_pattern = data.counter_pattern || DEFAULT_COUNTER_PATTERN;
      if (!data.counter_pattern.includes('{counter}')) throw badRequest('Mẫu số phiếu phải có {counter}');
    }
    if (body.counter_next !== undefined && body.counter_next !== null && body.counter_next !== '') {
      const nx = Number(body.counter_next);
      if (!Number.isInteger(nx) || nx < 1 || nx > 1e9) throw badRequest('Số phiếu tiếp theo phải là số nguyên dương');
      const reset = data.counter_reset || (tid ? db.value('SELECT counter_reset FROM wf_templates WHERE id = ?', tid) : 'none') || 'none';
      data.counter_value = nx - 1;
      data.counter_period = svc.periodKey(reset);
    }
    let steps = null; let stepKeys;
    if (!partial || body.steps !== undefined) {
      steps = svc.normSteps(body.steps);
      stepKeys = new Set(steps.map((s) => s.step_key));
    } else stepKeys = new Set(svc.stepsOf(tid).map((s) => s.step_key));
    let fieldsArr = null;
    if (!partial || body.fields !== undefined) {
      fieldsArr = F.normFields(body.fields || [], { stepKeys });
      // Bảo mật trường: chỉ giữ người dùng còn tồn tại
      for (const f of fieldsArr) {
        if (!f.secure) continue;
        f.secure.users = f.secure.users.filter((id) => db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id));
        if (!f.secure.users.length && !f.secure.steps.length) delete f.secure;
      }
      data.fields = JSON.stringify(fieldsArr);
    } else if (steps) {
      const cur = svc.getTpl(tid);
      F.normFields(cur ? cur.fields : [], { stepKeys }); // trường cũ không được trỏ tới bước đã xóa
    }
    // Cấu hình mở rộng của bước (điều kiện theo trường của biểu mẫu)
    if (steps) {
      const fieldsForCfg = fieldsArr || (tid ? (svc.getTpl(tid) || {}).fields || [] : []);
      const order = new Map(steps.map((s, i) => [s.step_key, i + 1]));
      steps.forEach((s, i) => { s.config = svc.normStepConfig(s.config, fieldsForCfg, stepKeys, s.name, i + 1, order); });
    }
    if (body.options !== undefined) data.options = JSON.stringify(svc.normOptions(body.options, stepKeys));
    if (body.start_step_key !== undefined) data.start_step_key = body.start_step_key && stepKeys.has(String(body.start_step_key)) ? String(body.start_step_key) : null;
    else if (steps && tid) {
      const cur = db.value('SELECT start_step_key FROM wf_templates WHERE id = ?', tid);
      if (cur && !stepKeys.has(cur)) data.start_step_key = null;
    }
    if (body.default_followers !== undefined) data.default_followers = JSON.stringify(userIds(body.default_followers));
    if (body.managers !== undefined) data.managers = JSON.stringify(userIds(body.managers));
    if (body.create_depts !== undefined) data.create_depts = JSON.stringify(deptIds(body.create_depts));
    if (body.view_depts !== undefined) data.view_depts = JSON.stringify(deptIds(body.view_depts));
    if (body.fail_reasons !== undefined) {
      const raw = Array.isArray(body.fail_reasons) ? body.fail_reasons : String(body.fail_reasons || '').split(/\r?\n/);
      const list = [...new Set(raw.map((x) => String(x).trim().slice(0, 200)).filter((x) => x && x !== 'Khác'))];
      if (list.length > 30) throw badRequest('Tối đa 30 lý do thất bại');
      data.fail_reasons = JSON.stringify(list);
    }
    if (body.forwards !== undefined) {
      const ids = [...new Set((Array.isArray(body.forwards) ? body.forwards : []).map(Number).filter(Number.isInteger))]
        .filter((id) => id !== tid && db.get('SELECT 1 FROM wf_templates WHERE id = ? AND deleted_at IS NULL', id));
      data.forwards = JSON.stringify(ids);
    }
    return { data, steps };
  }
  /** Lưu danh sách bước: giữ id bước cũ (lịch sử phiếu), bước bị bỏ → xóa mềm nếu không còn phiếu đang ở bước đó. */
  function saveSteps(tid, steps) {
    const existing = svc.stepsOf(tid);
    const keep = new Set(steps.filter((s) => s.id && existing.some((e) => e.id === s.id)).map((s) => s.id));
    for (const e of existing) {
      if (keep.has(e.id)) continue;
      const n = db.value(`SELECT COUNT(*) FROM wf_jobs WHERE current_step_id = ? AND status = 'active' AND deleted_at IS NULL`, e.id);
      if (n) throw badRequest(`Bước “${e.name}” đang có ${n} phiếu xử lý — không thể xóa. Hãy chuyển các phiếu sang bước khác trước.`);
      db.run('UPDATE wf_steps SET deleted_at = ? WHERE id = ?', T(), e.id);
    }
    steps.forEach((s, i) => {
      const row = {
        step_no: i + 1, step_key: s.step_key, name: s.name, description: s.description, assignee_type: s.assignee_type, assignee_user_id: s.assignee_user_id,
        assignee_role: s.assignee_role, assignee_dept_id: s.assignee_dept_id, duration_days: s.duration_days, is_final: s.is_final,
        followers: JSON.stringify(s.followers || []), follower_depts: JSON.stringify(s.follower_depts || []), config: JSON.stringify(s.config || {}),
      };
      if (s.id && keep.has(s.id)) db.update('wf_steps', s.id, row);
      else db.insert('wf_steps', { template_id: tid, ...row });
    });
  }
  r.post('/templates', auth.requirePerm(PERM.templates), ah(async (req, res) => {
    const { data, steps } = tplPayload(req.body, false);
    const id = db.tx(() => {
      const tid = db.insert('wf_templates', {
        ...data, code: data.code || 'QT', is_active: data.is_active === undefined ? 1 : data.is_active, default_followers: data.default_followers || '[]',
        sort_order: data.sort_order ?? db.value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wf_templates'),
        created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      saveSteps(tid, steps);
      return tid;
    });
    audit.log(req, 'workflow_template.create', 'workflow_template', id, `Tạo quy trình: ${data.name}`);
    res.json({ id });
  }));
  // Nạp 13 quy trình theo cấu hình Base Workflow (chạy nhiều lần không tạo trùng — đối chiếu theo tên)
  r.post('/templates/seed-base', auth.requirePerm(PERM.templates), ah(async (req, res) => {
    const out = db.tx(() => seedBaseTemplates(ctx));
    audit.log(req, 'workflow_template.seed_base', 'workflow_template', null,
      `Nạp mẫu quy trình theo Base: tạo mới ${out.created.length}, bỏ qua ${out.skipped.length} (đã có)`, out);
    res.json(out);
  }));
  r.put('/templates/:tid', auth.requirePerm(PERM.templates), ah(async (req, res) => {
    const t = loadTpl(req);
    const { data, steps } = tplPayload(req.body, true, t.id);
    db.tx(() => {
      db.update('wf_templates', t.id, { ...data, updated_at: T() });
      if (steps) saveSteps(t.id, steps);
    });
    audit.log(req, 'workflow_template.update', 'workflow_template', t.id, `Cập nhật quy trình: ${data.name || t.name}`);
    res.json({ ok: true });
  }));
  r.post('/templates/:tid/status', auth.requirePerm(PERM.templates), ah(async (req, res) => {
    const t = loadTpl(req);
    const active = req.body && (req.body.is_active === true || req.body.is_active === 1 || req.body.is_active === '1') ? 1 : 0;
    db.update('wf_templates', t.id, { is_active: active, updated_at: T() });
    audit.log(req, active ? 'workflow_template.activate' : 'workflow_template.deactivate', 'workflow_template', t.id, `${active ? 'Kích hoạt' : 'Ngừng sử dụng'} quy trình: ${t.name}`);
    res.json({ ok: true, is_active: active });
  }));
  r.delete('/templates/:tid', auth.requirePerm(PERM.templates), ah(async (req, res) => {
    const t = loadTpl(req);
    const n = db.value(`SELECT COUNT(*) FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL`, t.id);
    if (n) throw badRequest(`Quy trình đã có ${n} phiếu — không thể xóa. Hãy chọn “Ngừng sử dụng”.`);
    db.update('wf_templates', t.id, { deleted_at: T() });
    audit.log(req, 'workflow_template.delete', 'workflow_template', t.id, `Xóa quy trình: ${t.name}`);
    res.json({ ok: true });
  }));

  // Thống kê theo quy trình: số phiếu mỗi bước, quá hạn, thời gian xử lý trung bình mỗi bước
  r.get('/templates/:tid/stats', (req, res) => {
    const t = loadTpl(req);
    const n = T();
    const vis = svc.visibleWhere(req.user);
    const from = req.query.from ? `${String(req.query.from).slice(0, 10)} 00:00:00` : '0000';
    const to = req.query.to ? `${String(req.query.to).slice(0, 10)} 23:59:59` : '9999';
    const jobs = db.all(`SELECT j.id, j.status, j.current_step_id, j.step_due_at, j.created_at, j.completed_at, j.fail_reason FROM wf_jobs j
                         WHERE j.deleted_at IS NULL AND j.template_id = ? AND j.created_at BETWEEN ? AND ? AND ${vis.where}`, t.id, from, to, ...vis.params);
    const ids = new Set(jobs.map((j) => j.id));
    const steps = db.all('SELECT * FROM wf_steps WHERE template_id = ? ORDER BY deleted_at IS NOT NULL, step_no, id', t.id);
    const stay = db.all(`SELECT job_id, step_id, SUM((julianday(ended_at) - julianday(started_at)) * 24) AS hours,
                           SUM(CASE WHEN due_at IS NOT NULL AND ended_at > due_at AND result <> 'reassign' THEN 1 ELSE 0 END) AS late
                         FROM wf_visits WHERE ended_at IS NOT NULL AND job_id IN (SELECT id FROM wf_jobs WHERE template_id = ?)
                         GROUP BY job_id, step_id`, t.id).filter((x) => ids.has(x.job_id));
    const rows = steps.filter((s) => !s.deleted_at || stay.some((x) => x.step_id === s.id)).map((s) => {
      const at = jobs.filter((j) => j.status === 'active' && j.current_step_id === s.id);
      const st = stay.filter((x) => x.step_id === s.id);
      return {
        step_id: s.id, step_no: s.step_no, name: s.name, deleted: !!s.deleted_at, duration_days: s.duration_days,
        open: at.length, overdue: at.filter((j) => j.step_due_at && j.step_due_at < n).length,
        failed: jobs.filter((j) => j.status === 'failed' && j.current_step_id === s.id).length,
        processed: st.length, late: st.filter((x) => x.late > 0).length,
        avg_hours: st.length ? Math.round((st.reduce((a, x) => a + x.hours, 0) / st.length) * 10) / 10 : null,
      };
    });
    const done = jobs.filter((j) => j.status === 'done' && j.completed_at);
    const reasons = {};
    jobs.filter((j) => j.status === 'failed').forEach((j) => { reasons[j.fail_reason || 'Không ghi'] = (reasons[j.fail_reason || 'Không ghi'] || 0) + 1; });
    const totals = {
      total: jobs.length, active: jobs.filter((j) => j.status === 'active').length, done: done.length,
      failed: jobs.filter((j) => j.status === 'failed').length, cancelled: jobs.filter((j) => j.status === 'cancelled').length,
      overdue: jobs.filter((j) => j.status === 'active' && j.step_due_at && j.step_due_at < n).length,
      avg_total_hours: done.length ? Math.round((done.reduce((a, j) => a + (new Date(j.completed_at.replace(' ', 'T')) - new Date(j.created_at.replace(' ', 'T'))) / 3600000, 0) / done.length) * 10) / 10 : null,
      fail_reasons: Object.entries(reasons).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    };
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `thong-ke-quy-trinh-${t.id}-${today()}.csv`, [
        { label: 'Bước', value: (x) => `${stepTitle(x)}${x.deleted ? ' (đã xóa)' : ''}` }, { label: 'Thời hạn (ngày làm việc)', key: 'duration_days' },
        { label: 'Phiếu đang ở bước', key: 'open' }, { label: 'Quá hạn bước', key: 'overdue' }, { label: 'Thất bại tại bước', key: 'failed' },
        { label: 'Số phiếu đã xử lý qua bước', key: 'processed' }, { label: 'Số phiếu xử lý trễ hạn', key: 'late' },
        { label: 'Thời gian xử lý trung bình (giờ)', key: 'avg_hours' },
      ], rows);
    }
    res.json({ template_id: t.id, steps: rows, totals });
  });

  // ------------------------------------------------------------ DANH SÁCH PHIẾU
  function teamIds(user) {
    const ids = new Set(user.directReportIds || []);
    if (user.managedDeptIds.length) {
      db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`, ...user.managedDeptIds).forEach((x) => ids.add(x.id));
    }
    ids.delete(user.id);
    return [...ids];
  }
  function listQuery(user, q) {
    const uid = user.id;
    const where = ['j.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user);
    where.push(vis.where); params.push(...vis.params);
    switch (q.scope) {
      case 'mine': {
        // Phiếu giao cho tôi + phiếu đang xử lý của người đã ủy quyền cho tôi (ctx.delegation)
        const ps = svc.principalsOf(uid);
        where.push(`(j.assignee_id = ?${ps.length ? ` OR (j.status = 'active' AND j.assignee_id IN (${ps.map(() => '?').join(',')}))` : ''})`);
        params.push(uid, ...ps);
        break;
      }
      case 'created': where.push('j.created_by = ?'); params.push(uid); break;
      case 'follow': where.push('EXISTS (SELECT 1 FROM wf_job_followers f WHERE f.job_id = j.id AND f.user_id = ?)'); params.push(uid); break;
      case 'handled': where.push(`EXISTS (SELECT 1 FROM wf_visits v WHERE v.job_id = j.id AND v.assignee_id = ? AND v.ended_at IS NOT NULL)`); params.push(uid); break;
      case 'team': {
        const ids = teamIds(user);
        if (!ids.length) where.push('0');
        else { where.push(`j.assignee_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
        break;
      }
      case 'all': if (!rbac.can(user, PERM.viewAll)) throw forbidden('Bạn không có quyền xem toàn bộ phiếu'); break;
      default: break;
    }
    if (q.template_id) { where.push('j.template_id = ?'); params.push(toInt(q.template_id)); }
    if (q.step_id) { where.push(`j.current_step_id = ? AND j.status = 'active'`); params.push(toInt(q.step_id)); }
    const tab = q.tab || (q.overdue === '1' ? 'overdue' : '');
    if (tab === 'overdue') { where.push(`j.status = 'active' AND j.step_due_at < ?`); params.push(T()); } else if (JOB_STATUS[tab]) { where.push('j.status = ?'); params.push(tab); }
    if (q.status && JOB_STATUS[q.status]) { where.push('j.status = ?'); params.push(String(q.status)); }
    if (q.assignee_id) { where.push('j.assignee_id = ?'); params.push(toInt(q.assignee_id)); }
    if (q.from) { where.push('j.created_at >= ?'); params.push(`${String(q.from).slice(0, 10)} 00:00:00`); }
    if (q.to) { where.push('j.created_at <= ?'); params.push(`${String(q.to).slice(0, 10)} 23:59:59`); }
    if (q.q) {
      where.push('(j.title LIKE ? OR j.code LIKE ? OR j.counter_no LIKE ? OR j.data LIKE ? OR j.description LIKE ?)');
      params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    }
    // Nhãn phiếu
    if (q.tag) { where.push('EXISTS (SELECT 1 FROM wf_job_tags g WHERE g.job_id = j.id AND g.tag = ?)'); params.push(String(q.tag).slice(0, 40)); }
    // Lưu trữ: mặc định ẩn phiếu đã lưu trữ; archived=1 → chỉ phiếu lưu trữ; archived=all → cả hai
    if (q.archived === '1' || q.tab === 'archived') where.push('j.archived_at IS NOT NULL');
    else if (q.archived !== 'all') where.push('j.archived_at IS NULL');
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT j.id, j.template_id, j.code, j.counter_no, j.title, j.status, j.urgent, j.current_step_id, j.assignee_id, j.step_started_at, j.step_due_at,
      j.completed_at, j.cancelled_at, j.failed_at, j.fail_reason, j.created_by, j.created_at, j.updated_at, j.archived_at,
      (SELECT group_concat(g.tag, '|') FROM wf_job_tags g WHERE g.job_id = j.id) AS tags_str,
      t.name AS template_name, t.color AS template_color, s.name AS step_name, s.step_no AS step_no,
      u.full_name AS assignee_name, c.full_name AS creator_name,
      (SELECT COUNT(*) FROM wf_steps x WHERE x.template_id = j.template_id AND x.deleted_at IS NULL) AS step_total,
      (SELECT COUNT(*) FROM comments m WHERE m.entity = 'workflow_job' AND m.entity_id = j.id AND m.deleted_at IS NULL) AS comment_count
    FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id
    LEFT JOIN users u ON u.id = j.assignee_id LEFT JOIN users c ON c.id = j.created_by
    WHERE ${where}`;
  const decorate = (j, n) => {
    j.overdue = !!(j.status === 'active' && j.step_due_at && j.step_due_at < n);
    j.tags = j.tags_str ? j.tags_str.split('|').sort() : [];
    delete j.tags_str;
    return j;
  };

  r.get('/jobs', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const n = T();
    const limit = Math.min(5000, toInt(req.query.limit) || (['csv', 'xlsx'].includes(req.query.format) ? 5000 : 1000));
    const order = req.query.sort === 'recent' ? 'COALESCE(j.completed_at, j.failed_at, j.cancelled_at, j.updated_at) DESC, j.id DESC'
      : `CASE j.status WHEN 'active' THEN 0 ELSE 1 END, j.urgent DESC, COALESCE(j.step_due_at, '9999'), j.id DESC`;
    const rows = db.all(`${LIST_SQL(where)} ORDER BY ${order} LIMIT ${limit}`, ...params).map((j) => decorate(j, n));
    // Phiếu tôi xử lý thay theo ủy quyền
    const ps = new Set(svc.principalsOf(req.user.id));
    for (const j of rows) j.on_behalf_of = j.status === 'active' && j.assignee_id !== req.user.id && ps.has(j.assignee_id) ? j.assignee_id : null;
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      const cols = [
        { label: 'Mã phiếu', key: 'code' }, { label: 'Số phiếu', key: 'counter_no' }, { label: 'Quy trình', key: 'template_name' }, { label: 'Tiêu đề phiếu', key: 'title' },
        { label: 'Nhãn', value: (j) => j.tags.join('; ') },
        { label: 'Trạng thái', value: (j) => (j.overdue ? 'Quá hạn bước' : JOB_STATUS[j.status]) }, { label: 'Lý do thất bại', key: 'fail_reason' },
        { label: 'Bước hiện tại', value: (j) => (j.step_name ? stepTitle({ step_no: j.step_no, name: j.step_name }) : '') },
        { label: 'Người đang xử lý', value: (j) => (j.status === 'active' ? j.assignee_name : '') },
        { label: 'Hạn bước', key: 'step_due_at' }, { label: 'Người tạo', key: 'creator_name' }, { label: 'Ngày tạo', key: 'created_at' },
        { label: 'Ngày hoàn thành', key: 'completed_at' },
      ];
      if (req.query.template_id) {
        const t = svc.getTplAny(toInt(req.query.template_id));
        if (t) {
          const dataMap = new Map(db.all('SELECT id, data, secure_data, description FROM wf_jobs WHERE template_id = ?', t.id)
            .map((x) => [x.id, { data: { ...parseJson(x.data, {}), ...parseJson(x.secure_data, {}) }, description: x.description }]));
          cols.push({ label: 'Mô tả, ghi chú', value: (j) => (dataMap.get(j.id) || {}).description || '' });
          const steps = new Map(svc.stepsOf(t.id).map((s) => [s.step_key, s]));
          const seen = new Set();
          // Trường bảo mật: chỉ xuất giá trị khi người xuất được xem trường đó trên từng phiếu
          const scCache = new Map();
          const sc = (j) => { if (!scCache.has(j.id)) scCache.set(j.id, svc.secureCtx(req.user, j)); return scCache.get(j.id); };
          for (const f of t.fields) {
            if (f.type === 'title') continue;
            let lbl = f.label;
            if (seen.has(F.normLabel(lbl))) lbl = `${lbl} (B${(steps.get(f.stage_key) || {}).step_no || '?'})`;
            seen.add(F.normLabel(lbl));
            cols.push({ label: lbl, value: (j) => (f.secure && !svc.canSeeField(f, sc(j)) ? '(bảo mật)' : F.formatValue(f, ((dataMap.get(j.id) || {}).data || {})[f.key], svc.nameOf, svc.fileName)) });
          }
        }
      }
      return sendCsv(res, `danh-sach-phieu-quy-trinh-${today()}.csv`, cols, rows);
    }
    res.json(rows);
  });

  r.get('/counts', (req, res) => {
    const c = (q) => { const { where, params } = listQuery(req.user, q); return db.value(`SELECT COUNT(*) FROM wf_jobs j WHERE ${where}`, ...params); };
    const base = { scope: req.query.scope || 'mine', template_id: req.query.template_id, q: req.query.q, tag: req.query.tag };
    res.json({
      mine: c({ scope: 'mine', tab: 'active' }), overdue: c({ scope: 'mine', tab: 'overdue' }), created: c({ scope: 'created', tab: 'active' }),
      follow: c({ scope: 'follow', tab: 'active' }), team: c({ scope: 'team', tab: 'active' }),
      tabs: {
        all: c({ ...base }), active: c({ ...base, tab: 'active' }), done: c({ ...base, tab: 'done' }),
        failed: c({ ...base, tab: 'failed' }), overdue: c({ ...base, tab: 'overdue' }), cancelled: c({ ...base, tab: 'cancelled' }),
        archived: c({ ...base, tab: 'archived' }),
      },
    });
  });

  // ------------------------------------------------------------ NHÃN PHIẾU
  /** Danh sách nhãn đang dùng trên các phiếu người dùng được xem. */
  r.get('/tags', (req, res) => {
    const vis = svc.visibleWhere(req.user);
    res.json(db.all(`SELECT g.tag, COUNT(*) AS count FROM wf_job_tags g JOIN wf_jobs j ON j.id = g.job_id
                     WHERE j.deleted_at IS NULL AND ${vis.where} GROUP BY g.tag ORDER BY g.tag`, ...vis.params));
  });

  // ------------------------------------------------------------ THỐNG KÊ THEO NGƯỜI XỬ LÝ
  /**
   * Theo từng người xử lý (trong phạm vi phiếu được xem): số phiếu đang xử lý (đang quá hạn), số lượt đã xử lý xong trong kỳ
   * (lượt kết thúc trong khoảng from..to, không tính lượt “giao lại”), đúng hạn / trễ hạn (lượt có hạn bước), không có hạn,
   * thời gian xử lý trung bình mỗi lượt, số lượt do người được ủy quyền xử lý thay.
   */
  r.get('/stats/handlers', (req, res) => {
    const n = T();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : `${today().slice(0, 4)}-01-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : today();
    const vis = svc.visibleWhere(req.user);
    const extra = []; const ep = [];
    if (req.query.template_id) { extra.push('j.template_id = ?'); ep.push(toInt(req.query.template_id)); }
    const dept = toInt(req.query.department_id);
    const W = `j.deleted_at IS NULL AND ${vis.where}${extra.length ? ` AND ${extra.join(' AND ')}` : ''}`;
    const cur = db.all(`SELECT j.assignee_id AS user_id, COUNT(*) AS active, SUM(CASE WHEN j.step_due_at IS NOT NULL AND j.step_due_at < ? THEN 1 ELSE 0 END) AS active_overdue
                        FROM wf_jobs j WHERE ${W} AND j.status = 'active' GROUP BY j.assignee_id`, n, ...vis.params, ...ep);
    const visits = db.all(`SELECT v.assignee_id AS user_id, v.started_at, v.ended_at, v.due_at, v.ended_by, v.ended_on_behalf_of
                           FROM wf_visits v JOIN wf_jobs j ON j.id = v.job_id
                           WHERE ${W} AND v.ended_at IS NOT NULL AND v.result <> 'reassign' AND v.ended_at BETWEEN ? AND ?`,
    ...vis.params, ...ep, `${from} 00:00:00`, `${to} 23:59:59`);
    const map = new Map();
    const row = (uid) => {
      if (!map.has(uid)) map.set(uid, { user_id: uid, active: 0, active_overdue: 0, processed: 0, with_due: 0, on_time: 0, late: 0, no_due: 0, delegated: 0, hours: 0 });
      return map.get(uid);
    };
    for (const c of cur) { const o = row(c.user_id); o.active = c.active; o.active_overdue = c.active_overdue || 0; }
    for (const v of visits) {
      const o = row(v.user_id);
      o.processed++;
      const h = (new Date(v.ended_at.replace(' ', 'T')) - new Date(v.started_at.replace(' ', 'T'))) / 3600000;
      if (Number.isFinite(h) && h >= 0) o.hours += h;
      if (v.due_at) { o.with_due++; if (v.ended_at <= v.due_at) o.on_time++; else o.late++; } else o.no_due++;
      if (v.ended_on_behalf_of) o.delegated++;
    }
    const users = new Map(db.all(`SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id`).map((u) => [u.id, u]));
    let rows = [...map.values()].filter((o) => o.user_id).map((o) => {
      const u = users.get(o.user_id) || {};
      return {
        user_id: o.user_id, name: u.full_name || `#${o.user_id}`, department_id: u.department_id || null, department_name: u.department_name || '',
        active: o.active, active_overdue: o.active_overdue, processed: o.processed, with_due: o.with_due, on_time: o.on_time, late: o.late, no_due: o.no_due,
        delegated: o.delegated, rate: o.with_due ? Math.round((o.on_time / o.with_due) * 1000) / 10 : null,
        avg_hours: o.processed ? Math.round((o.hours / o.processed) * 10) / 10 : null,
      };
    });
    if (dept) { const set = rbac.withDescendants([dept]); rows = rows.filter((x) => set.has(x.department_id)); }
    rows.sort((a, b) => (b.active + b.processed) - (a.active + a.processed) || a.name.localeCompare(b.name, 'vi'));
    const totals = rows.reduce((a, x) => { for (const k of ['active', 'active_overdue', 'processed', 'with_due', 'on_time', 'late', 'no_due', 'delegated']) a[k] += x[k]; return a; },
      { active: 0, active_overdue: 0, processed: 0, with_due: 0, on_time: 0, late: 0, no_due: 0, delegated: 0 });
    totals.rate = totals.with_due ? Math.round((totals.on_time / totals.with_due) * 1000) / 10 : null;
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `thong-ke-nguoi-xu-ly-quy-trinh-${from}-${to}.csv`, [
        { label: 'Người xử lý', key: 'name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Đang xử lý', key: 'active' },
        { label: 'Đang quá hạn', key: 'active_overdue' }, { label: 'Lượt đã xử lý trong kỳ', key: 'processed' }, { label: 'Có hạn bước', key: 'with_due' },
        { label: 'Đúng hạn', key: 'on_time' }, { label: 'Quá hạn', key: 'late' }, { label: 'Tỷ lệ đúng hạn (%)', key: 'rate' },
        { label: 'Không có hạn', key: 'no_due' }, { label: 'Thời gian xử lý trung bình (giờ)', key: 'avg_hours' }, { label: 'Do người được ủy quyền xử lý thay', key: 'delegated' },
      ], rows);
    }
    res.json({ from, to, rows, totals });
  });

  // ------------------------------------------------------------ LƯU TRỮ PHIẾU ĐÃ KẾT THÚC (hàng loạt theo quy trình)
  r.post('/templates/:tid/archive', ah(async (req, res) => {
    const t = loadTpl(req);
    if (!svc.canManageTpl(req.user, t)) throw forbidden('Chỉ quản lý quy trình được lưu trữ phiếu hàng loạt');
    const data = validate(req.body, {
      before: { type: 'date', required: true, label: 'Kết thúc trước ngày' }, statuses: { type: 'array', label: 'Trạng thái' },
    });
    const sts = (data.statuses || ['done', 'cancelled', 'failed']).filter((s) => ['done', 'cancelled', 'failed'].includes(s));
    if (!sts.length) throw badRequest('Chọn trạng thái phiếu cần lưu trữ');
    const t0 = T();
    const ids = db.all(`SELECT id FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL AND archived_at IS NULL AND status IN (${sts.map(() => '?').join(',')})
                        AND COALESCE(completed_at, failed_at, cancelled_at, updated_at) < ?`, t.id, ...sts, `${data.before} 00:00:00`).map((x) => x.id);
    db.tx(() => {
      for (const id of ids) {
        db.update('wf_jobs', id, { archived_at: t0, archived_by: req.user.id });
        svc.hist(id, req.user.id, 'archive', 'lưu trữ phiếu (lưu trữ hàng loạt)');
      }
    });
    audit.log(req, 'workflow_job.archive_bulk', 'workflow_template', t.id, `Lưu trữ ${ids.length} phiếu đã kết thúc trước ${data.before} của quy trình “${t.name}”`, { statuses: sts, count: ids.length });
    res.json({ ok: true, count: ids.length });
  }));

  // ------------------------------------------------------------ PHIẾU
  const jobSchema = {
    title: { type: 'string', required: true, max: 500, label: 'Tiêu đề phiếu' }, description: { type: 'string', max: 20000 },
    urgent: { type: 'bool' }, followers: { type: 'array', of: 'int' }, file_ids: { type: 'array', of: 'int' }, assignee_id: { type: 'int' },
  };
  r.post('/jobs', ah(async (req, res) => {
    const body = req.body || {};
    const t = svc.getTpl(toInt(body.template_id));
    if (!t || !t.is_active) throw badRequest('Quy trình không tồn tại hoặc đã ngừng sử dụng');
    if (!svc.canCreate(req.user, t)) throw forbidden('Bạn không thuộc phòng được tạo phiếu theo quy trình này');
    const base = validate(body, jobSchema);
    const start = svc.startStepOf(t);
    if (!start) throw badRequest('Quy trình chưa có bước nào');
    // Trường chung + trường đầu vào của bước bắt đầu
    svc.checkSecureInput(req.user, t, null, body.data);
    const data = svc.prepareData(req.user, t, null, body.data, { only: (f) => !f.stage_key || (f.stage_key === start.step_key && f.io === 'input') });
    const job = svc.tx(() => {
      const j = svc.create(req.user, t, { ...base, data });
      if (base.file_ids && base.file_ids.length) files.attach(req.user, base.file_ids, 'workflow_job', j.id);
      if (body.link_request_id && ctx.requestsService && ctx.requestsService.addLink) {
        try { ctx.requestsService.addLink(req.user, toInt(body.link_request_id), 'workflow_job', j.id, 'Tạo phiếu từ đề xuất'); } catch (e) { /* liên kết là phụ — không chặn tạo phiếu */ }
      }
      return j;
    });
    audit.log(req, 'workflow_job.create', 'workflow_job', job.id, `Tạo phiếu ${job.code}${job.counter_no ? ` (số ${job.counter_no})` : ''}: ${job.title}`);
    res.json({ id: job.id, code: job.code, counter_no: job.counter_no });
  }));

  function filesMeta(fields, data) {
    const ids = [];
    for (const f of fields) if (f.type === 'file' && Array.isArray(data[f.key])) ids.push(...data[f.key].map(Number).filter(Number.isInteger));
    if (!ids.length) return {};
    const out = {};
    db.all(`SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, ...ids).forEach((x) => { out[x.id] = x; });
    return out;
  }

  r.get('/jobs/:id', (req, res) => {
    const j = loadJob(req);
    const me = req.user;
    const t = svc.getTplAny(j.template_id);
    const vd = svc.visibleData(me, j, t);
    const data = vd.data;
    const full = svc.fullData(j);
    const out = { ...j, data, hidden_fields: vd.hidden };
    delete out.secure_data;
    out.template = {
      id: t.id, name: t.name, code: t.code, color: t.color, department_id: t.department_id, is_active: t.is_active, description: t.description,
      fail_reasons: t.fail_reasons || [], counter_enabled: !!t.counter_enabled,
      forwards: (t.forwards || []).map(tplName).filter((x) => x && x.is_active),
    };
    out.template.department_name = t.department_id ? db.value('SELECT name FROM departments WHERE id = ?', t.department_id) : null;
    out.fields = t.fields;
    out.steps = svc.stepsOf(t.id).map((s) => ({ id: s.id, step_no: s.step_no, name: s.name, step_key: s.step_key, description: s.description, duration_days: s.duration_days, is_final: s.is_final }));
    out.current_step = j.current_step_id ? svc.getStep(j.current_step_id) : null;
    out.creator_name = svc.nameOf(j.created_by);
    out.assignee_name = svc.nameOf(j.assignee_id);
    out.failed_by_name = j.failed_by ? svc.nameOf(j.failed_by) : null;
    out.followers = svc.followerIds(j.id);
    out.overdue = !!(j.status === 'active' && j.step_due_at && j.step_due_at < T());
    out.files_meta = filesMeta(t.fields, data);
    out.links = svc.linksOf(me, j.id);
    out.visits = db.all(`SELECT v.*, u.full_name AS assignee_name,
                           CASE WHEN v.ended_on_behalf_of IS NOT NULL AND e.full_name IS NOT NULL THEN e.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE e.full_name END AS ended_by_name,
                           ROUND((julianday(COALESCE(v.ended_at, ?)) - julianday(v.started_at)) * 24, 1) AS hours
                         FROM wf_visits v LEFT JOIN users u ON u.id = v.assignee_id LEFT JOIN users e ON e.id = v.ended_by
                         LEFT JOIN users ob ON ob.id = v.ended_on_behalf_of
                         WHERE v.job_id = ? ORDER BY v.id`, T(), j.id);
    // Nhật ký: thao tác theo ủy quyền hiển thị “B (thay mặt A)”
    out.history = db.all(`SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL
                              THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name
                          FROM wf_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of
                          WHERE h.job_id = ? ORDER BY h.id DESC`, j.id);
    out.tags = db.all('SELECT tag FROM wf_job_tags WHERE job_id = ? ORDER BY tag', j.id).map((x) => x.tag);
    out.archived_by_name = j.archived_by ? svc.nameOf(j.archived_by) : null;
    const handle = svc.canHandle(me, j);
    const manage = svc.canManage(me, j, t);
    const handler = svc.isHandler(me, j);
    const onBehalf = svc.onBehalfOf(me, j);
    if (j.status === 'active') {
      const next = svc.nextStepOf(j);
      const auto = next ? svc.resolveAssignee(next, t, j.created_by, full, j.id) : null;
      out.next_step = next ? { ...next, default_assignee_id: auto.id, assign_how: auto.how } : null;
      out.later_steps = manage ? svc.laterStepsOf(j).map((s) => ({ id: s.id, step_no: s.step_no, name: s.name, step_key: s.step_key, default_assignee_id: svc.resolveAssignee(s, t, j.created_by, full, j.id).id })) : [];
      out.prev_steps = svc.backTargets(me, j, t).map((s) => ({ id: s.id, name: s.name, step_no: s.step_no, default_assignee_id: svc.lastHandlerOf(j.id, s.id) || svc.defaultAssignee(s, j.created_by) || j.created_by }));
      out.can_complete = svc.canCompleteAt(j);
      out.missing_next = next ? svc.missingForLeave(t, full, out.current_step, next) : [];
      out.missing_complete = out.can_complete ? svc.missingForLeave(t, full, out.current_step, null) : [];
    } else { out.next_step = null; out.later_steps = []; out.prev_steps = []; out.can_complete = false; out.missing_next = []; out.missing_complete = []; }
    out.checklist = svc.checklistOf(j.current_visit_id);
    out.template.options = t.options;
    out.perm = {
      handle, manage,
      edit: j.status === 'active' && (j.created_by === me.id || handler || manage),
      edit_step: j.status === 'active' && (handler || manage),
      cancel: j.status === 'active' && (j.created_by === me.id || manage),
      fail: j.status === 'active' && handle,
      reopen: svc.canReopen(me, j),
      transfer: svc.canTransfer(me, j, t) && out.template.forwards.length > 0,
      followers: j.created_by === me.id || handler || manage,
      task: j.status === 'active' && !!ctx.tasksService && rbac.can(me, 'tasks.create') && (j.created_by === me.id || handler || manage),
      attach: ctx.entities.canAttach(me, 'workflow_job', j.id),
      on_behalf_of: onBehalf, on_behalf_name: onBehalf ? svc.nameOf(onBehalf) : null,
      tags: j.created_by === me.id || handler || manage,
      archive: j.status !== 'active' && !j.archived_at && (j.created_by === me.id || manage),
      unarchive: !!j.archived_at && (j.created_by === me.id || manage),
    };
    // Đợt 3: khóa thông tin chung, sửa trường bước trước, việc cần làm, liên kết đề xuất, ký điện tử, mẫu in
    extras.decorateJob(ctx, svc, me, j, t, out, { manage, handler });
    res.json(out);
  });

  // Sửa phiếu: tiêu đề/mô tả/khẩn + trường chung (người tạo, người xử lý, quản lý); trường của bước hiện tại (người xử lý, quản lý).
  // Trường của bước đã qua / chưa đến: chỉ đọc.
  r.put('/jobs/:id', ah(async (req, res) => {
    const j = loadJob(req);
    if (j.status !== 'active') throw badRequest('Phiếu đã kết thúc, không sửa được');
    const me = req.user;
    const t = svc.getTplAny(j.template_id);
    const manage = svc.canManage(me, j, t);
    const handler = svc.isHandler(me, j);
    // Khóa sửa thông tin chung từ bước 2 (tùy chọn của quy trình): sau khi phiếu đã chuyển bước, chỉ quản lý quy trình sửa được
    const lockedGeneral = extras.generalLocked(db, t, j) && !manage;
    const canGeneral = (j.created_by === me.id || handler || manage) && !lockedGeneral;
    const canStep = handler || manage;
    if (!(j.created_by === me.id || handler || manage)) throw forbidden('Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được sửa phiếu');
    const body = req.body || {};
    const base = validate(body, { title: jobSchema.title, description: jobSchema.description, urgent: jobSchema.urgent }, { partial: true });
    if (Object.keys(base).length && !canGeneral) throw forbidden(lockedGeneral ? 'Thông tin chung của phiếu đã khóa sau bước đầu tiên — chỉ quản lý quy trình được sửa' : 'Bạn không được sửa thông tin chung của phiếu');
    const upd = { ...base, updated_at: T() };
    if (base.urgent !== undefined) upd.urgent = base.urgent ? 1 : 0;
    const cur = svc.getStep(j.current_step_id);
    const stepNoOf = new Map(svc.stepsOf(t.id).map((s) => [s.step_key, s.step_no]));
    const prevEdit = (t.options || {}).prev_edit || 'locked';
    // Trường bước trước: theo mức chặn của quy trình (khóa hoàn toàn / chỉ quản lý / người xử lý và quản lý)
    const allowed = (f) => {
      if (!f.stage_key) return canGeneral;
      if (cur && f.stage_key === cur.step_key) return canStep;
      if (cur && (stepNoOf.get(f.stage_key) || 999) < cur.step_no) return (prevEdit === 'open' && canStep) || (prevEdit === 'manager' && manage);
      return false;
    };
    let changed = [];
    let merged = null;
    if (body.data !== undefined) {
      const input = typeof body.data === 'object' && body.data ? body.data : {};
      svc.checkSecureInput(me, t, j, input);
      const old = svc.fullData(j);
      for (const k of Object.keys(input)) {
        const f = t.fields.find((x) => x.key === k);
        if (!f || F.NO_INPUT.includes(f.type) || allowed(f)) continue;
        let same = false;
        try { same = JSON.stringify(F.cleanValue(f, input[k], db, { tables: ctx.tablesService, draft: true })) === JSON.stringify(old[k] ?? F.emptyOf(f)); } catch { same = false; }
        if (!same) throw forbidden(`Trường “${f.label}” chỉ đọc (${!f.stage_key && lockedGeneral ? 'thông tin chung đã khóa sau bước đầu tiên' : 'thuộc bước đã qua hoặc chưa đến, hoặc bạn không phải người xử lý bước'})`);
      }
      const clean = svc.prepareData(me, t, j.id, input, { partial: true, only: allowed, draft: (f) => !!f.stage_key });
      changed = Object.keys(clean).filter((k) => JSON.stringify(clean[k]) !== JSON.stringify(old[k] ?? F.emptyOf(t.fields.find((x) => x.key === k))));
      merged = { ...old, ...clean };
    }
    svc.tx(() => {
      db.update('wf_jobs', j.id, upd);
      if (merged) svc.saveData(me, t, j, merged);
      const labels = changed.map((k) => (t.fields.find((x) => x.key === k) || {}).label).filter(Boolean);
      svc.hist(j.id, me.id, 'update', `cập nhật thông tin phiếu${labels.length ? `: ${labels.slice(0, 15).join(', ')}${labels.length > 15 ? '…' : ''}` : ''}`,
        j.created_by !== me.id && !manage ? svc.onBehalfOf(me, j) : null);
    });
    audit.log(req, 'workflow_job.update', 'workflow_job', j.id, `Cập nhật phiếu ${j.code}`, { fields: changed });
    res.json({ ok: true, changed });
  }));

  const act = (name, schema, fn, auditText, { requireActive = true } = {}) => r.post(`/jobs/:id/${name}`, ah(async (req, res) => {
    const j = loadJob(req);
    if (requireActive && j.status !== 'active') throw badRequest('Phiếu đã kết thúc');
    const data = validate(req.body, schema);
    const after = svc.tx(() => fn(req.user, j, data));
    const a = after.job || after;
    audit.log(req, `workflow_job.${name}`, 'workflow_job', j.id, auditText(j, after, data), { ...data, data: undefined });
    res.json({ ok: true, status: a.status, current_step_id: a.current_step_id, assignee_id: a.assignee_id, id: a.id, code: a.code, copied: after.copied });
  }));
  act('forward', { assignee_id: { type: 'int' }, note: { type: 'string', max: 4000 }, data: { type: 'json' }, to_step_id: { type: 'int' } }, svc.forward,
    (j, a) => `Chuyển bước phiếu ${j.code} → ${(svc.getStep(a.current_step_id) || {}).name}, giao ${svc.nameOf(a.assignee_id)}`);
  act('back', { to_step_id: { type: 'int' }, note: { type: 'string', required: true, max: 4000, label: 'Lý do trả về' } }, svc.back,
    (j, a) => `Trả về phiếu ${j.code} → bước ${(svc.getStep(a.current_step_id) || {}).name}`);
  act('reassign', { assignee_id: { type: 'int', required: true, label: 'Người xử lý mới' }, note: { type: 'string', max: 4000 } }, svc.reassign,
    (j, a) => `Giao lại phiếu ${j.code} cho ${svc.nameOf(a.assignee_id)}`);
  act('complete', { note: { type: 'string', max: 4000 }, data: { type: 'json' } }, svc.complete, (j) => `Hoàn thành phiếu ${j.code}`);
  act('cancel', { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } }, svc.cancel, (j) => `Hủy phiếu ${j.code}`);
  act('fail', { reason: { type: 'string', required: true, max: 300, label: 'Lý do thất bại' }, note: { type: 'string', max: 4000 } }, svc.fail,
    (j, a, d) => `Đánh dấu thất bại phiếu ${j.code}: ${d.reason}`);
  act('reopen', { assignee_id: { type: 'int' }, note: { type: 'string', max: 4000 } }, svc.reopen,
    (j, a) => `Mở lại phiếu ${j.code} (${JOB_STATUS[j.status]}), giao ${svc.nameOf(a.assignee_id)}`, { requireActive: false });
  act('transfer', { template_id: { type: 'int', required: true, label: 'Quy trình đích' }, title: { type: 'string', max: 500 }, note: { type: 'string', max: 4000 }, assignee_id: { type: 'int' } },
    svc.transfer, (j, a) => `Chuyển tiếp phiếu ${j.code} → phiếu ${a.job.code} (${(svc.getTplAny(a.job.template_id) || {}).name})`, { requireActive: false });

  r.put('/jobs/:id/followers', ah(async (req, res) => {
    const j = loadJob(req);
    if (!(j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Bạn không có quyền thay đổi người theo dõi');
    const { user_ids: ids } = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Người theo dõi' } });
    const before = new Set(svc.followerIds(j.id));
    db.tx(() => { svc.setFollowers(j.id, ids); svc.hist(j.id, req.user.id, 'followers', 'cập nhật người theo dõi'); });
    const added = svc.followerIds(j.id).filter((id) => !before.has(id));
    if (added.length) svc.notifyJob(j, added, `${req.user.full_name} thêm bạn theo dõi phiếu`, null, req.user.id);
    audit.log(req, 'workflow_job.followers', 'workflow_job', j.id, `Cập nhật người theo dõi phiếu ${j.code}`);
    res.json({ ok: true });
  }));

  // Gắn nhãn phiếu (người tạo, người đang xử lý / được ủy quyền, quản lý quy trình) — tối đa 10 nhãn, mỗi nhãn ≤ 40 ký tự
  r.put('/jobs/:id/tags', ah(async (req, res) => {
    const j = loadJob(req);
    if (!(j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người tạo, người xử lý hoặc quản lý quy trình được gắn nhãn phiếu');
    const { tags } = validate(req.body, { tags: { type: 'array', required: true, label: 'Nhãn' } });
    const seen = new Set(); const list = [];
    for (const raw of tags) {
      const tag = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const k = unaccent(tag);
      if (!tag || seen.has(k)) continue;
      seen.add(k); list.push(tag);
    }
    if (list.length > 10) throw badRequest('Mỗi phiếu tối đa 10 nhãn');
    const before = db.all('SELECT tag FROM wf_job_tags WHERE job_id = ?', j.id).map((x) => x.tag);
    db.tx(() => {
      db.run('DELETE FROM wf_job_tags WHERE job_id = ?', j.id);
      for (const tag of list) db.run('INSERT OR IGNORE INTO wf_job_tags (job_id, tag, created_by, created_at) VALUES (?, ?, ?, ?)', j.id, tag, req.user.id, T());
      svc.hist(j.id, req.user.id, 'tags', list.length ? `gắn nhãn: ${list.join(', ')}` : 'bỏ toàn bộ nhãn', svc.onBehalfOf(req.user, j));
    });
    audit.log(req, 'workflow_job.tags', 'workflow_job', j.id, `Gắn nhãn phiếu ${j.code}: ${list.join(', ') || '(không)'}`, { before, after: list });
    res.json({ ok: true, tags: list });
  }));

  // Lưu trữ / bỏ lưu trữ phiếu đã kết thúc (người tạo, quản lý quy trình) — body { archived: true|false }
  r.post('/jobs/:id/archive', ah(async (req, res) => {
    const j = loadJob(req);
    if (!(j.created_by === req.user.id || svc.canManage(req.user, j))) throw forbidden('Chỉ người tạo phiếu hoặc quản lý quy trình được lưu trữ phiếu');
    const { archived } = validate(req.body, { archived: { type: 'bool' } });
    const want = archived === undefined || archived === null ? 1 : archived;
    if (want && j.status === 'active') throw badRequest('Chỉ lưu trữ được phiếu đã kết thúc (hoàn thành, thất bại, đã hủy)');
    if (want && j.archived_at) throw badRequest('Phiếu đã được lưu trữ');
    if (!want && !j.archived_at) throw badRequest('Phiếu chưa được lưu trữ');
    db.tx(() => {
      db.update('wf_jobs', j.id, want ? { archived_at: T(), archived_by: req.user.id } : { archived_at: null, archived_by: null });
      svc.hist(j.id, req.user.id, want ? 'archive' : 'unarchive', want ? 'lưu trữ phiếu' : 'bỏ lưu trữ phiếu');
    });
    audit.log(req, want ? 'workflow_job.archive' : 'workflow_job.unarchive', 'workflow_job', j.id, `${want ? 'Lưu trữ' : 'Bỏ lưu trữ'} phiếu ${j.code}`);
    res.json({ ok: true, archived: !!want });
  }));

  // Giao việc từ phiếu → module Công việc
  r.post('/jobs/:id/tasks', ah(async (req, res) => {
    const j = loadJob(req);
    if (!ctx.tasksService) throw badRequest('Module Công việc chưa được kích hoạt');
    if (!rbac.can(req.user, 'tasks.create')) throw forbidden('Bạn không có quyền giao việc');
    if (j.status !== 'active') throw badRequest('Phiếu đã kết thúc');
    if (!(j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được giao việc từ phiếu');
    const data = validate(req.body, {
      title: { type: 'string', required: true, max: 500, label: 'Tên công việc' }, assignee_id: { type: 'int', required: true, label: 'Người chủ trì' },
      due_date: { type: 'string', max: 25 }, description: { type: 'string', max: 20000 },
    });
    const taskId = db.tx(() => {
      const id = ctx.tasksService.create(req.user, { ...data, source_type: 'workflow', source_id: j.id });
      svc.hist(j.id, req.user.id, 'task', `giao việc “${data.title}” cho ${svc.nameOf(data.assignee_id)}`);
      return id;
    });
    audit.log(req, 'task.create', 'task', taskId, `Giao việc từ phiếu ${j.code}: ${data.title}`);
    res.json({ id: taskId });
  }));

  // ------------------------------------------------------------ NHẬP PHIẾU HÀNG LOẠT TỪ CSV
  const SPECIAL = {
    __title: { label: 'Tiêu đề phiếu', words: ['tieu de', 'tieu de phieu', 'ten', 'ten phieu', 'ten nhiem vu', 'ten ho so', 'ho so', 'chu ho', 'ten chu ho', 'ho ten chu ho'] },
    __description: { label: 'Mô tả, ghi chú', words: ['mo ta', 'ghi chu', 'mo ta ghi chu'] },
    __urgent: { label: 'Khẩn (có/không)', words: ['khan', 'muc do khan'] },
    __owner: { label: 'Người tạo phiếu (tên đăng nhập hoặc họ tên)', words: ['nguoi tao', 'tao boi', 'nguoi tao phieu'] },
    __assignee: { label: 'Người xử lý bước bắt đầu (tên đăng nhập hoặc họ tên)', words: ['nguoi xu ly', 'nguoi dang xu ly', 'nguoi phu trach', 'nguoi thuc hien', 'giao cho', 'nguoi duoc giao'] },
    __followers: { label: 'Người theo dõi (cách nhau bởi ;)', words: ['nguoi theo doi'] },
  };
  function importTargets(t) {
    const steps = new Map(svc.stepsOf(t.id).map((s) => [s.step_key, s]));
    return [
      ...Object.entries(SPECIAL).map(([value, s]) => ({ value, label: s.label, group: 'Phiếu' })),
      ...t.fields.filter((f) => !['title', 'file'].includes(f.type)).map((f) => {
        const s = steps.get(f.stage_key);
        return { value: f.key, label: f.label, group: s ? `Bước ${stepTitle(s)}` : 'Trường chung', required: f.required, type: f.type };
      }),
    ];
  }
  function suggest(headers, targets) {
    return headers.map((h) => {
      const n = F.normLabel(h);
      for (const [k, s] of Object.entries(SPECIAL)) if (s.words.includes(n)) return k;
      const f = targets.find((x) => !x.value.startsWith('__') && (F.normLabel(x.label) === n || x.value === h.trim().toLowerCase()));
      return f ? f.value : '';
    });
  }
  function readImport(req) {
    const body = req.body || {};
    const t = svc.getTpl(toInt(body.template_id));
    if (!t) throw notFound('Không tìm thấy quy trình');
    if (!canImport(req.user, t)) throw forbidden('Chỉ quản lý quy trình được nhập phiếu hàng loạt');
    const csv = String(body.csv || '');
    if (!csv.trim()) throw badRequest('Tệp CSV trống');
    if (csv.length > 5 * 1024 * 1024) throw badRequest('Tệp CSV quá lớn (tối đa 5 MB)');
    const p = F.parseCsv(csv);
    if (!p.headers.length || !p.headers.some(Boolean)) throw badRequest('Không đọc được dòng tiêu đề cột của tệp CSV');
    return { body, t, p };
  }
  r.post('/import/preview', ah(async (req, res) => {
    const { t, p } = readImport(req);
    const targets = importTargets(t);
    res.json({
      headers: p.headers, sample: p.rows.slice(0, 5), total: p.rows.length, delimiter: p.delimiter === '\t' ? 'tab' : p.delimiter,
      targets, suggestions: suggest(p.headers, targets), steps: svc.stepsOf(t.id).map((s) => ({ id: s.id, step_no: s.step_no, name: s.name })),
      start_step_id: (svc.startStepOf(t) || {}).id || null,
    });
  }));
  r.post('/import', ah(async (req, res) => {
    const { body, t, p } = readImport(req);
    if (p.rows.length > 3000) throw badRequest('Mỗi lần nhập tối đa 3.000 dòng');
    const targets = importTargets(t);
    const valid = new Set(targets.map((x) => x.value));
    const mapping = (Array.isArray(body.mapping) ? body.mapping : suggest(p.headers, targets)).map((x) => (x && valid.has(String(x)) ? String(x) : ''));
    if (!mapping.includes('__title')) throw badRequest('Cần ghép một cột với “Tiêu đề phiếu”');
    const steps = svc.stepsOf(t.id);
    const start = body.start_step_id ? steps.find((s) => s.id === Number(body.start_step_id)) : svc.startStepOf(t, steps);
    if (!start) throw badRequest('Bước bắt đầu không hợp lệ');
    const allowMissing = body.allow_missing === true || body.allow_missing === 1 || body.allow_missing === '1';
    const dryRun = body.dry_run === true || body.dry_run === 1 || body.dry_run === '1';
    // Tra người dùng theo tên đăng nhập hoặc họ tên (họ tên phải duy nhất)
    const users = db.all(`SELECT id, username, full_name FROM users WHERE deleted_at IS NULL AND status = 'active'`);
    const byUsername = new Map(users.map((u) => [u.username.toLowerCase(), u.id]));
    const byName = new Map();
    users.forEach((u) => { const k = unaccent(u.full_name).replace(/\s+/g, ' ').trim(); byName.set(k, byName.has(k) ? -1 : u.id); });
    const lookupUser = (s) => {
      const x = String(s || '').trim();
      if (!x) return null;
      const a = byUsername.get(x.toLowerCase());
      if (a) return a;
      const b = byName.get(unaccent(x).replace(/\s+/g, ' ').trim());
      return b && b > 0 ? b : null;
    };
    const fieldsByKey = new Map(t.fields.map((f) => [f.key, f]));
    const inStart = (f) => !f.stage_key || (f.stage_key === start.step_key && f.io === 'input');
    const results = [];
    const DRY = new Error('dry-run');
    try {
      svc.tx(() => {
        p.rows.forEach((row, i) => {
          const line = i + 2;
          let title = '';
          try {
            const job = db.tx(() => {
              const raw = {}; let description = ''; let urgent = false; let owner = null; let assignee = null; let followers = [];
              mapping.forEach((target, idx) => {
                if (!target) return;
                const cell = String(row[idx] ?? '').trim();
                if (target === '__title') title = cell.slice(0, 500);
                else if (target === '__description') description = cell ? (description ? `${description}\n${cell}` : cell) : description;
                else if (target === '__urgent') urgent = /^(x|có|co|1|true|khẩn|khan|yes)$/i.test(cell);
                else if (target === '__owner') { if (cell) { owner = lookupUser(cell); if (!owner) throw badRequest(`Không tìm thấy người tạo “${cell}”`); } }
                else if (target === '__assignee') { if (cell) { assignee = lookupUser(cell); if (!assignee) throw badRequest(`Không tìm thấy người xử lý “${cell}”`); } }
                else if (target === '__followers') {
                  followers = cell.split(/[;|\n]/).map((x) => x.trim()).filter(Boolean).map((x) => { const id = lookupUser(x); if (!id) throw badRequest(`Không tìm thấy người theo dõi “${x}”`); return id; });
                } else {
                  const f = fieldsByKey.get(target);
                  if (f && cell) raw[f.key] = F.parseImportValue(f, cell, { lookupUser });
                }
              });
              if (!title) throw badRequest('Thiếu tiêu đề phiếu');
              const data = F.validateData(t.fields, raw, db, { partial: true, draft: true, only: (f) => f.type !== 'file' });
              if (!allowMissing) {
                const miss = F.missingRequired(t.fields, data, { only: (f) => f.type !== 'file' && inStart(f) });
                if (miss.length) throw badRequest(`Thiếu trường bắt buộc: ${miss.map((f) => f.label).join(', ')}`);
              }
              return svc.create(req.user, t, { title, description, data, urgent, followers, assignee_id: assignee, start_step_id: start.id, owner_id: owner, silent: true });
            });
            results.push({ line, ok: true, id: job.id, code: job.code, counter_no: job.counter_no, title, assignee_name: svc.nameOf(job.assignee_id) });
          } catch (e) {
            if (e === DRY) throw e;
            results.push({ line, ok: false, title, error: e.message });
          }
        });
        if (dryRun) throw DRY;
      });
    } catch (e) { if (e !== DRY) throw e; }
    const created = results.filter((x) => x.ok).length;
    if (!dryRun) {
      audit.log(req, 'workflow_job.import', 'workflow_template', t.id, `Nhập ${created}/${results.length} phiếu từ CSV vào quy trình “${t.name}” (bước ${stepTitle(start)})`,
        { created, failed: results.length - created });
    }
    if (dryRun) results.forEach((x) => { if (x.ok) { delete x.id; } });
    res.json({ dry_run: dryRun, total: results.length, created, failed: results.length - created, start_step: { id: start.id, step_no: start.step_no, name: start.name }, results });
  }));

  // Đợt 3: việc cần làm, chuyển / kéo ngược hàng loạt, tra mã phiếu, xuất lịch sử bước, báo cáo phễu, mẫu in Word, ký điện tử, trường bảng
  extras.routes(r, ctx, svc, { loadJob, loadTpl, listQuery, stepTitle });
}
