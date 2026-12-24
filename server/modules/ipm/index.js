'use strict';
/**
 * Module DỰ ÁN ĐẦU TƯ (quản lý dự án đầu tư công do Ban QLDA làm chủ đầu tư hoặc được giao quản lý).
 *
 * Căn cứ (ghi chú — cần Phòng HCTH xác nhận văn bản hiện hành): Luật Đầu tư công số 58/2024/QH15; Luật Xây dựng;
 * Nghị định 175/2024/NĐ-CP (quản lý hoạt động xây dựng, giai đoạn và cơ cấu tổng mức đầu tư); Luật Đấu thầu số 22/2023/QH15;
 * Luật Đất đai 2024 (bồi thường, giải phóng mặt bằng); QĐ 08/QĐ-BQLDA-HCTH (chức năng, nhiệm vụ: Phòng QLCTXD quản lý dự án,
 * tiến độ, nghiệm thu, bảo hành; Phòng KH-TC kế hoạch vốn, đấu thầu – hợp đồng, tạm ứng, thanh toán, giải ngân, bảo lãnh).
 *
 * Chức năng: danh mục dự án (nhóm, loại – cấp công trình, quyết định chủ trương, phê duyệt và các lần điều chỉnh, cơ cấu
 * tổng mức đầu tư, nguồn vốn, giai đoạn, phụ trách, liên kết dự án bên Công việc); hồ sơ pháp lý theo giai đoạn (danh mục
 * thủ tục mẫu cấu hình được); gói thầu – kế hoạch và kết quả lựa chọn nhà thầu; danh mục nhà thầu dùng chung và đánh giá;
 * hợp đồng (phụ lục, bảo lãnh có nhắc hạn, tạm ứng – thanh toán – thu hồi tạm ứng, nghiệm thu, bảo hành); kế hoạch vốn
 * năm theo nguồn và giải ngân, tỷ lệ theo tháng, cảnh báo chậm giải ngân, biểu đồ; tiến độ (mốc kế hoạch – thực tế,
 * % khối lượng); báo cáo tổng hợp danh mục, giải ngân theo nguồn, giám sát – đánh giá đầu tư theo kỳ (xuất Excel, in).
 *
 * Quyền: ipm.view (xem danh mục), ipm.manage (Phòng QLCTXD), ipm.finance (Phòng KH-TC: vốn, giải ngân, thanh toán).
 * Số liệu tiền chỉ hiện cho người được cấp trực tiếp ipm.manage/ipm.finance (quản trị hệ thống không tự xem được).
 * Dịch vụ cho module khác: ctx.ipmService (list, get, label, exists, canView).
 */
const C = require('./catalogs');
const { makeService } = require('./service');
const { projectRoutes } = require('./routes-projects');
const { procureRoutes } = require('./routes-procure');
const { financeRoutes } = require('./routes-finance');
const { reportRoutes } = require('./routes-reports');
const { now, today } = require('../../core/http');

const P = C.PERM;

const ROLES = [
  ['ipm_manager', 'Quản lý dự án đầu tư (Phòng QLCTXD)', 'Phòng Quản lý công trình xây dựng: danh mục dự án, hồ sơ pháp lý, gói thầu, hợp đồng, nghiệm thu, bảo hành, tiến độ.'],
  ['ipm_finance', 'Kế hoạch – Tài chính dự án (Phòng KH-TC)', 'Phòng Kế hoạch – Tài chính: kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; số liệu chi trả bồi thường.'],
];

const addDays = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const vnDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

module.exports = {
  id: 'ipm',
  name: 'Dự án đầu tư',
  icon: 'layers',
  order: 44,
  nav: [{ path: '/ipm', label: 'Dự án đầu tư', icon: 'layers', order: 44, perm: P.view }],
  permissions: [
    { code: P.view, name: 'Xem danh mục dự án đầu tư, hồ sơ pháp lý, tiến độ (không kèm số liệu tài chính)' },
    { code: P.manage, name: 'Quản lý dự án đầu tư (Phòng QLCTXD): dự án, quyết định, hồ sơ pháp lý, gói thầu, hợp đồng, nghiệm thu, tiến độ; xem giá trị dự án, hợp đồng' },
    { code: P.finance, name: 'Tài chính dự án (Phòng KH-TC): kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; xem toàn bộ số liệu tài chính' },
  ],
  roleDefaults: {
    director: [P.view, P.finance],
    manager: [P.view],
    ipm_manager: [P.view, P.manage],
    ipm_finance: [P.view, P.finance],
    gpmb_officer: [P.view],
    hr: [], clerk: [], staff: [],
  },
  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS ipm_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  group_code TEXT, work_type TEXT, work_level TEXT, location TEXT, scale TEXT, investor TEXT, decision_level TEXT,
  funding_sources TEXT NOT NULL DEFAULT '[]', start_year INTEGER, end_year INTEGER,
  phase TEXT NOT NULL DEFAULT 'prepare', status TEXT NOT NULL DEFAULT 'active',
  department_id INTEGER, officer_id INTEGER, task_project_id INTEGER,
  progress_pct REAL NOT NULL DEFAULT 0, progress_date TEXT, description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ipm_proj_code ON ipm_projects(code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ipm_proj_officer ON ipm_projects(officer_id, status);

CREATE TABLE IF NOT EXISTS ipm_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                               -- policy | approve | adjust
  number TEXT, date TEXT, authority TEXT, total INTEGER,
  cost_gpmb INTEGER, cost_construction INTEGER, cost_equipment INTEGER, cost_management INTEGER,
  cost_consulting INTEGER, cost_other INTEGER, cost_contingency INTEGER, content TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_dec_proj ON ipm_decisions(project_id);

CREATE TABLE IF NOT EXISTS ipm_legal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, phase TEXT NOT NULL, name TEXT NOT NULL, basis TEXT,
  status TEXT NOT NULL DEFAULT 'todo', doc_no TEXT, doc_date TEXT, issuer TEXT, due_date TEXT, note TEXT, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_legal_proj ON ipm_legal_items(project_id);

CREATE TABLE IF NOT EXISTS ipm_contractors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, tax_code TEXT, address TEXT, representative TEXT, rep_title TEXT,
  phone TEXT, email TEXT, note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ipm_contractor_tax ON ipm_contractors(tax_code) WHERE deleted_at IS NULL AND tax_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS ipm_contractor_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contractor_id INTEGER NOT NULL, contract_id INTEGER, project_id INTEGER,
  review_date TEXT, rating TEXT, score REAL, content TEXT, reviewer_id INTEGER, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_review_k ON ipm_contractor_reviews(contractor_id);

CREATE TABLE IF NOT EXISTS ipm_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, field TEXT, price INTEGER,
  funding_source TEXT, selection_method TEXT, procurement_mode TEXT, online INTEGER NOT NULL DEFAULT 0, org_time TEXT,
  contract_type TEXT, duration TEXT, plan_decision_no TEXT, plan_decision_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned', contractor_id INTEGER, award_price INTEGER, award_decision_no TEXT, award_decision_date TEXT,
  note TEXT, sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_pkg_proj ON ipm_packages(project_id);

CREATE TABLE IF NOT EXISTS ipm_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, package_id INTEGER, contractor_id INTEGER,
  number TEXT NOT NULL, sign_date TEXT, name TEXT, value INTEGER, contract_type TEXT, start_date TEXT, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active', acceptance_date TEXT, acceptance_no TEXT, acceptance_note TEXT,
  warranty_months INTEGER, warranty_end TEXT, warranty_note TEXT, settlement_value INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_contract_proj ON ipm_contracts(project_id);
CREATE INDEX IF NOT EXISTS idx_ipm_contract_k ON ipm_contracts(contractor_id);

CREATE TABLE IF NOT EXISTS ipm_contract_amendments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contract_id INTEGER NOT NULL, number TEXT, sign_date TEXT, content TEXT,
  value_change INTEGER NOT NULL DEFAULT 0, new_end_date TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_amend_c ON ipm_contract_amendments(contract_id);

CREATE TABLE IF NOT EXISTS ipm_guarantees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contract_id INTEGER NOT NULL, kind TEXT NOT NULL, bank TEXT, number TEXT, value INTEGER,
  issue_date TEXT, expiry_date TEXT, status TEXT NOT NULL DEFAULT 'active', reminded_stage INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_guar_exp ON ipm_guarantees(status, expiry_date);

CREATE TABLE IF NOT EXISTS ipm_disbursements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, contract_id INTEGER,
  kind TEXT NOT NULL,                               -- advance | payment | other
  pay_date TEXT NOT NULL, plan_year INTEGER, amount INTEGER NOT NULL, advance_recovered INTEGER NOT NULL DEFAULT 0,
  funding_source TEXT, voucher_no TEXT, content TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_disb_proj ON ipm_disbursements(project_id, plan_year);
CREATE INDEX IF NOT EXISTS idx_ipm_disb_contract ON ipm_disbursements(contract_id);

CREATE TABLE IF NOT EXISTS ipm_capital_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, year INTEGER NOT NULL, funding_source TEXT,
  kind TEXT NOT NULL,                               -- initial | adjust | supplement
  amount INTEGER NOT NULL DEFAULT 0, decision_no TEXT, decision_date TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_cap_year ON ipm_capital_plans(year, project_id);

CREATE TABLE IF NOT EXISTS ipm_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other',
  planned_date TEXT, actual_date TEXT, percent REAL, note TEXT, sort_order INTEGER DEFAULT 0, reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_ms_proj ON ipm_milestones(project_id);

CREATE TABLE IF NOT EXISTS ipm_progress_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, log_date TEXT NOT NULL, percent REAL NOT NULL, note TEXT,
  created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_plog ON ipm_progress_log(project_id, log_date);

CREATE TABLE IF NOT EXISTS ipm_period_notes (
  project_id INTEGER NOT NULL, period_key TEXT NOT NULL, issues TEXT, proposals TEXT, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (project_id, period_key));
`,
  }, {
    // Vai trò nghiệp vụ dùng quyền của module (quản trị gán thêm người; lần khởi tạo đầu gán theo phòng — xem seed)
    id: '002_roles',
    up(db) {
      for (const [code, name, desc] of [...ROLES, ['gpmb_officer', 'Cán bộ bồi thường, GPMB (Phòng BT&PTQĐ, các Tổ)', 'Phòng Bồi thường và Phát triển quỹ đất, các Tổ nghiệp vụ Bồi thường, Tổ Pháp chế: hồ sơ hộ dân, tiến trình, phương án, chi trả, bàn giao mặt bằng.']]) {
        db.run('INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(code) DO NOTHING', code, name, desc, now());
      }
    },
  }],

  /** Lần khởi tạo đầu: gán vai trò nghiệp vụ theo phòng (Phòng QLCTXD → ipm_manager, Phòng KH-TC → ipm_finance). */
  seed(ctx) {
    const { db } = ctx;
    const assign = (deptCode, roleCode) => {
      const role = db.get('SELECT id FROM roles WHERE code = ?', roleCode);
      if (!role) return;
      const users = db.all(`SELECT u.id FROM users u JOIN departments d ON d.id = u.department_id
                            WHERE d.code = ? AND u.deleted_at IS NULL AND u.status = 'active'`, deptCode);
      for (const u of users) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', u.id, role.id);
    };
    assign('QLCTXD', 'ipm_manager');
    assign('KHTC', 'ipm_finance');
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.ipmModule = svc;
    ctx.ipmService = svc.publicService;
    const { db, entities, scheduler, notify, rbac } = ctx;

    // ---- Thực thể per-object (tệp đính kèm /api/files, bình luận /api/comments do Node phục vụ).
    // LUẬT PHẢI KHỚP bản Rust (platform-web/src/ipm.rs, `impl EntityAccess for Entity`) — sửa một bên phải sửa bên kia:
    //   ipm_project : xem + bình luận = quyền ipm.* cấp TRỰC TIẾP;        đính kèm = ipm.manage cấp trực tiếp
    //   ipm_legal   : xem = quyền ipm.* cấp trực tiếp; không bình luận;   đính kèm = ipm.manage cấp trực tiếp
    //   ipm_contract, ipm_package (bản scan hợp đồng, phụ lục, hồ sơ thầu — chứa giá trị thương mại):
    //                 xem + đính kèm = canValues (ipm.manage hoặc ipm.finance cấp trực tiếp); không bình luận
    // Mọi luật đều đòi bản ghi còn tồn tại; quản trị hệ thống ('*') KHÔNG vượt; người chỉ có ipm.view KHÔNG xem được
    // tệp hợp đồng, gói thầu (JSON đã che số tiền thì bản scan cũng phải che).
    const legalExists = (id) => !!db.get('SELECT 1 FROM ipm_legal_items WHERE id = ? AND deleted_at IS NULL', id);
    const getPackage = (id) => db.get('SELECT id, name, project_id FROM ipm_packages WHERE id = ? AND deleted_at IS NULL', id);
    entities.register('ipm_project', {
      canView: (user, id) => svc.canViewExact(user) && !!svc.getProject(id),
      canComment: (user, id) => svc.canViewExact(user) && !!svc.getProject(id),
      canAttach: (user, id) => svc.canManageExact(user) && !!svc.getProject(id),
      canDeleteFile: (user, id, f) => svc.canManageExact(user) || (f && f.uploaded_by === user.id),
      title: (id) => { const p = svc.getProject(id); return p ? `Dự án ${p.code}: ${p.name}` : `Dự án #${id}`; },
      link: (id) => `/ipm/projects/${id}`,
      watchers: (id) => { const p = svc.getProject(id); return p && p.officer_id ? [p.officer_id] : []; },
    });
    entities.register('ipm_legal', {
      canView: (user, id) => svc.canViewExact(user) && legalExists(id),
      canComment: () => false,
      canAttach: (user, id) => svc.canManageExact(user) && legalExists(id),
      canDeleteFile: (user) => svc.canManageExact(user),
      title: (id) => { const l = db.get('SELECT name FROM ipm_legal_items WHERE id = ?', id); return l ? `Hồ sơ pháp lý: ${l.name}` : `Hồ sơ pháp lý #${id}`; },
      link: (id) => { const l = db.get('SELECT project_id FROM ipm_legal_items WHERE id = ?', id); return l ? `/ipm/projects/${l.project_id}?tab=legal` : '/ipm'; },
    });
    entities.register('ipm_contract', {
      canView: (user, id) => svc.canValues(user) && !!svc.getContract(id),
      canComment: () => false,
      canAttach: (user, id) => svc.canValues(user) && !!svc.getContract(id),
      canDeleteFile: (user) => svc.canValues(user),
      title: (id) => { const c = svc.getContract(id); return c ? `Hợp đồng số ${c.number}` : `Hợp đồng #${id}`; },
      link: (id) => `/ipm/contracts/${id}`,
    });
    entities.register('ipm_package', {
      canView: (user, id) => svc.canValues(user) && !!getPackage(id),
      canComment: () => false,
      canAttach: (user, id) => svc.canValues(user) && !!getPackage(id),
      canDeleteFile: (user) => svc.canValues(user),
      title: (id) => { const g = getPackage(id); return g ? `Gói thầu: ${g.name}` : `Gói thầu #${id}`; },
      link: (id) => { const g = getPackage(id); return g ? `/ipm/projects/${g.project_id}?tab=packages` : '/ipm/packages'; },
    });

    // ---- Nhắc bảo lãnh sắp hết hạn (mỗi mốc nhắc một lần) và mốc tiến độ sắp đến hạn
    function runReminders() {
      const o = svc.cat.options();
      const t = today();
      const stages = [...o.guarantee_remind_days].sort((a, b) => a - b);
      const maxDays = Math.max(...stages, 0);
      let sentG = 0; let sentM = 0;
      if (maxDays > 0) {
        const rows = db.all(`SELECT g.*, c.number AS contract_number, c.project_id, p.code AS project_code, p.officer_id
                             FROM ipm_guarantees g JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL
                             JOIN ipm_projects p ON p.id = c.project_id AND p.deleted_at IS NULL
                             WHERE g.deleted_at IS NULL AND g.status = 'active' AND g.expiry_date IS NOT NULL AND g.expiry_date <= ?`, addDays(t, maxDays));
        const financeUsers = rbac.usersWithPerm(P.finance, { exact: true });
        for (const g of rows) {
          const left = Math.round((Date.parse(g.expiry_date) - Date.parse(t)) / 86400000);
          const stage = left < 0 ? -1 : stages.find((d) => left <= d);
          if (stage === undefined) continue;
          if (g.reminded_stage !== null && g.reminded_stage !== undefined && g.reminded_stage <= stage) continue;
          if (!db.run('UPDATE ipm_guarantees SET reminded_stage = ? WHERE id = ? AND (reminded_stage IS NULL OR reminded_stage > ?)', stage, g.id, stage).changes) continue;
          // Bảo lãnh là dữ liệu chỉ dành cho người có ipm.finance (API /ipm/guarantees, chi tiết hợp đồng): thông báo nêu loại bảo
          // lãnh, số hợp đồng, ngày hết hiệu lực nên CHỈ gửi người được cấp đúng ipm.finance. Cán bộ phụ trách dự án chỉ nhận khi
          // chính họ có ipm.finance (khi đó đã nằm trong financeUsers) — khớp run_reminders của bản Rust.
          notify.send(financeUsers, {
            type: 'ipm.guarantee',
            title: left < 0
              ? `${C.GUARANTEE_KINDS[g.kind]} hợp đồng số ${g.contract_number} (dự án ${g.project_code}) đã hết hiệu lực ngày ${vnDate(g.expiry_date)}`
              : `${C.GUARANTEE_KINDS[g.kind]} hợp đồng số ${g.contract_number} (dự án ${g.project_code}) hết hiệu lực ngày ${vnDate(g.expiry_date)}, còn ${left} ngày`,
            body: 'Đề nghị đôn đốc nhà thầu gia hạn hoặc thực hiện thủ tục theo hợp đồng.',
            link: `/ipm/contracts/${g.contract_id}`, entity: 'ipm_contract', entityId: g.contract_id,
          });
          sentG++;
        }
      }
      const md = Number(o.milestone_remind_days) || 0;
      if (md > 0) {
        const ms = db.all(`SELECT m.*, p.code AS project_code, p.officer_id FROM ipm_milestones m JOIN ipm_projects p ON p.id = m.project_id AND p.deleted_at IS NULL
                           WHERE m.deleted_at IS NULL AND m.actual_date IS NULL AND m.reminded_at IS NULL AND m.planned_date IS NOT NULL
                             AND m.planned_date <= ? AND m.planned_date >= ? AND p.officer_id IS NOT NULL AND p.status = 'active'`, addDays(t, md), t);
        for (const m of ms) {
          if (!db.run('UPDATE ipm_milestones SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL', now(), m.id).changes) continue;
          notify.send([m.officer_id], {
            type: 'ipm.milestone', title: `Mốc tiến độ “${m.name}” (dự án ${m.project_code}) đến hạn ngày ${vnDate(m.planned_date)}`,
            link: `/ipm/projects/${m.project_id}?tab=progress`, entity: 'ipm_project', entityId: m.project_id,
          });
          sentM++;
        }
      }
      return { guarantees: sentG, milestones: sentM };
    }
    svc.runReminders = runReminders;
    scheduler.daily('ipm.reminders', '07:40', runReminders);
  },

  routes(r, ctx) {
    const svc = ctx.ipmModule;
    const ID = /^\d+$/;
    for (const name of ['id', 'did', 'lid', 'mid', 'gid', 'kid', 'vid', 'cid', 'aid', 'bid']) {
      r.param(name, (req, res, next, v) => (ID.test(v) ? next() : next('route')));
    }
    r.get('/meta', (req, res) => {
      if (!svc.canView(req.user)) return res.status(403).json({ error: 'Bạn không có quyền xem module Dự án đầu tư' });
      res.json({
        perms: svc.permsOf(req.user), catalogs: svc.cat.all(), options: svc.cat.options(),
        phases: C.PHASES, statuses: C.STATUSES, decision_kinds: C.DECISION_KINDS, legal_status: C.LEGAL_STATUS,
        package_status: C.PACKAGE_STATUS, contract_status: C.CONTRACT_STATUS, guarantee_kinds: C.GUARANTEE_KINDS,
        guarantee_status: C.GUARANTEE_STATUS, disb_kinds: C.DISB_KINDS, plan_kinds: C.PLAN_KINDS, milestone_kinds: C.MILESTONE_KINDS,
        ratings: C.RATINGS, cost_fields: C.COST_FIELDS.map(([key, label]) => ({ key, label })),
        has_tasks: !!ctx.modules.find((m) => m.id === 'tasks'), has_gpmb: !!ctx.gpmbService, today: today(),
      });
    });
    /** Chạy ngay kiểm tra nhắc bảo lãnh, mốc tiến độ (bình thường chạy tự động 07:40 hằng ngày). */
    r.post('/reminders/run', (req, res) => {
      if (!svc.canFinance(req.user) && !svc.canManage(req.user)) return res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' });
      const out = svc.runReminders();
      ctx.audit.log(req, 'ipm.reminders', 'ipm', null, `Chạy nhắc hạn: ${out.guarantees} bảo lãnh, ${out.milestones} mốc tiến độ`);
      res.json(out);
    });
    projectRoutes(r, ctx, svc);
    procureRoutes(r, ctx, svc);
    financeRoutes(r, ctx, svc);
    reportRoutes(r, ctx, svc);
  },

  summary(ctx, user) {
    const svc = ctx.ipmModule;
    if (!svc || !svc.canView(user)) return null;
    const { db } = ctx;
    const cards = []; const lists = [];
    const t = today();
    if (svc.canFinance(user)) {
      const lim = addDays(t, Math.max(...svc.cat.options().guarantee_remind_days, 30));
      const g = db.value(`SELECT COUNT(*) FROM ipm_guarantees g JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL
                          WHERE g.deleted_at IS NULL AND g.status = 'active' AND g.expiry_date <= ?`, lim);
      if (g) cards.push({ label: 'Bảo lãnh hợp đồng sắp hết hạn', value: g, link: '/ipm/capital?tab=guarantees', tone: 'red', icon: 'shield' });
      const year = Number(t.slice(0, 4));
      const rows = svc.capitalSummary(year);
      const byP = new Map();
      for (const x of rows) { const o = byP.get(x.project_id) || { plan: 0, disbursed: 0 }; o.plan += x.plan; o.disbursed += x.disbursed; byP.set(x.project_id, o); }
      const late = [...byP.values()].filter((o) => svc.lateFlag(year, o.plan, o.disbursed).late).length;
      if (late) cards.push({ label: `Dự án chậm giải ngân năm ${year}`, value: late, link: '/ipm/capital', tone: 'orange', icon: 'layers' });
    }
    const mine = db.all(`SELECT m.id, m.name, m.planned_date, p.id AS project_id, p.code FROM ipm_milestones m JOIN ipm_projects p ON p.id = m.project_id AND p.deleted_at IS NULL
                         WHERE m.deleted_at IS NULL AND m.actual_date IS NULL AND m.planned_date < ? AND p.officer_id = ? AND p.status = 'active' ORDER BY m.planned_date LIMIT 20`, t, user.id);
    if (mine.length) {
      cards.push({ label: 'Mốc tiến độ dự án đã quá hạn', value: mine.length, link: '/ipm?mine=1', tone: 'orange', icon: 'flag' });
      lists.push({
        title: 'Mốc tiến độ dự án quá hạn', link: '/ipm?mine=1', icon: 'flag', emptyText: 'Không có',
        items: mine.slice(0, 6).map((m) => ({ title: `${m.code}: ${m.name}`, subtitle: `Kế hoạch ${vnDate(m.planned_date)}`, link: `/ipm/projects/${m.project_id}?tab=progress`, badge: 'Quá hạn', badgeColor: 'red' })),
      });
    }
    if (svc.canManage(user) || svc.canFinance(user)) {
      const n = db.value("SELECT COUNT(*) FROM ipm_projects WHERE deleted_at IS NULL AND status = 'active'");
      if (n) cards.push({ label: 'Dự án đầu tư đang triển khai', value: n, link: '/ipm', tone: 'blue', icon: 'layers', kind: 'info' });
    }
    return cards.length || lists.length ? { cards, lists } : null;
  },

  search(ctx, user, q) {
    const svc = ctx.ipmModule;
    if (!svc || !svc.canView(user)) return [];
    return ctx.db.all(`SELECT id, code, name, phase, status FROM ipm_projects WHERE deleted_at IS NULL AND (code LIKE ? OR name LIKE ? OR location LIKE ?)
                       ORDER BY code LIMIT 10`, `%${q}%`, `%${q}%`, `%${q}%`)
      .map((p) => ({ type: 'Dự án đầu tư', title: `${p.code}: ${p.name}`, subtitle: `${C.PHASES[p.phase] || ''}, ${C.STATUSES[p.status] || ''}`, link: `/ipm/projects/${p.id}` }));
  },

  /** Bàn giao khi nhân sự nghỉ, điều chuyển: các dự án đang triển khai/tạm dừng do người “from” phụ trách. */
  handover: async (ctx, { from, to, dryRun, actor }) => {
    const { db } = ctx;
    const rows = db.all("SELECT id, code FROM ipm_projects WHERE deleted_at IS NULL AND officer_id = ? AND status IN ('active','paused')", from);
    if (!dryRun && rows.length && to) {
      db.tx(() => { for (const p of rows) db.run('UPDATE ipm_projects SET officer_id = ?, updated_at = ? WHERE id = ?', to, now(), p.id); });
      const who = actor && typeof actor === 'object' ? actor : (actor ? { id: Number(actor) } : null);
      ctx.audit.log({ user: who }, 'ipm.handover', 'ipm', null, `Bàn giao ${rows.length} dự án đầu tư phụ trách sang người nhận`, { from, to, projects: rows.map((p) => p.code) });
    }
    return { label: 'Dự án đầu tư đang phụ trách', count: rows.length };
  },
};
