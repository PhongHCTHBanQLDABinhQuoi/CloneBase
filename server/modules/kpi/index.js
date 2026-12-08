'use strict';
/**
 * Module ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG THEO HIỆU QUẢ CÔNG VIỆC (KPI) — M11.
 * Căn cứ QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026 (Quy chế + Hướng dẫn chấm điểm):
 *  - Bộ tiêu chí Mẫu 1A (lãnh đạo, quản lý / chuyên môn, nghiệp vụ), Mẫu 1B (lái xe, bảo vệ, lễ tân – tạp vụ, vị trí khác) — criteria.js
 *  - Kỳ đánh giá tháng (phiếu cá nhân) và quý (tổng hợp bình quân 03 tháng, Phụ lục I)
 *  - Quy trình 4 bước (Quy chế Điều 10): tự đánh giá → trưởng phòng nhận xét → Phòng HCTH tổng hợp → Giám đốc phê duyệt; trả lại; kiến nghị 03 ngày làm việc
 *  - Sổ theo dõi vi phạm (Hướng dẫn Điều 4–5), trừ điểm bổ sung ≤ 10 điểm/tháng (Phụ lục II), hạ bậc, văn bản phê bình, kỷ luật (Quy chế Điều 8)
 *  - Gợi ý tự động từ Công việc / Nghỉ phép / Lịch họp / Bảng tin (gọi phòng thủ — module có thể chưa cài)
 *  - Đánh giá đồng nghiệp Mẫu 2A/2B (tham khảo), bản in Mẫu 1A/1B, nhắc việc hằng ngày 08:00
 * Bộ tính điểm thuần: scoring.js (có kiểm thử đơn vị).
 */
const C = require('./criteria');
const { makeService, PERM, STATUS } = require('./service');
const { buildRoutes } = require('./routes');
const EXT = require('./ext');
const PROD = require('./products');

module.exports = {
  id: 'kpi',
  name: 'Đánh giá xếp loại',
  icon: 'award',
  order: 70,
  nav: [{ path: '/kpi', label: 'Đánh giá xếp loại', icon: 'award', order: 70 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý kỳ đánh giá; rà soát, tổng hợp phiếu; chốt tổng hợp quý (Phòng HCTH)' },
    { code: PERM.approve, name: 'Chấm điểm thực tế, xếp loại, phê duyệt phiếu và kết quả quý; trả lời kiến nghị (Giám đốc)' },
    { code: PERM.viewAll, name: 'Xem kết quả đánh giá, xếp loại toàn cơ quan' },
    { code: PERM.record, name: 'Ghi sổ theo dõi vi phạm (HCTH: toàn cơ quan; trưởng phòng: phòng mình)' },
  ],
  roleDefaults: {
    director: [PERM.approve, PERM.viewAll],
    hr: [PERM.manage, PERM.viewAll, PERM.record],
    manager: [PERM.record],
    clerk: [], staff: [],
  },
  STATUS,
  criteria: C,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS kpi_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'month',               -- month | quarter (tổng hợp quý)
  year INTEGER NOT NULL, month INTEGER, quarter INTEGER NOT NULL,
  name TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
  deadline TEXT,                                    -- hạn nộp phiếu tự đánh giá
  status TEXT NOT NULL DEFAULT 'open',              -- open | locked
  peer_enabled INTEGER NOT NULL DEFAULT 0,          -- lấy ý kiến đồng nghiệp (Mẫu 2A/2B)
  criteria_version TEXT NOT NULL,
  closed_by INTEGER, closed_at TEXT,                -- kỳ quý: Phòng HCTH chốt tổng hợp
  approved_by INTEGER, approved_at TEXT,            -- kỳ quý: Giám đốc phê duyệt, công khai
  note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_periods_ym ON kpi_periods(kind, year, quarter, month);

CREATE TABLE IF NOT EXISTS kpi_evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES kpi_periods(id),
  user_id INTEGER NOT NULL, department_id INTEGER, position_name TEXT, title TEXT,
  form_code TEXT NOT NULL, criteria_version TEXT NOT NULL, is_director INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',             -- draft | submitted | dept_reviewed | hr_reviewed | approved
  self_scores TEXT, self_notes TEXT, self_report TEXT, submitted_at TEXT,
  dept_scores TEXT, dept_comment TEXT, dept_reviewer_id INTEGER, dept_reviewed_at TEXT,
  hr_scores TEXT, hr_comment TEXT, hr_reviewer_id INTEGER, hr_reviewed_at TEXT,
  final_scores TEXT, director_comment TEXT, approver_id INTEGER, approved_at TEXT,
  rank_override TEXT, override_reason TEXT,
  return_note TEXT, returned_by INTEGER, returned_at TEXT, returned_from TEXT,
  total_score REAL, extra_deduction REAL, official_score REAL, base_rank TEXT, final_rank TEXT, demoted INTEGER, tntt_rate INTEGER,
  self_official REAL, self_rank TEXT, work_days REAL, actual_days REAL, result_json TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_eval_period_user ON kpi_evaluations(period_id, user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_kpi_eval_user ON kpi_evaluations(user_id);
CREATE INDEX IF NOT EXISTS idx_kpi_eval_status ON kpi_evaluations(period_id, status);

CREATE TABLE IF NOT EXISTS kpi_eval_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, evaluation_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_hist_eval ON kpi_eval_history(evaluation_id);

CREATE TABLE IF NOT EXISTS kpi_violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL,
  code TEXT NOT NULL, criterion_key TEXT, form_code TEXT,
  description TEXT, times INTEGER NOT NULL DEFAULT 1, points REAL NOT NULL DEFAULT 0, total_points REAL,
  late_minutes INTEGER, late_days INTEGER,
  criticism INTEGER NOT NULL DEFAULT 0, reminder INTEGER NOT NULL DEFAULT 0, discipline INTEGER NOT NULL DEFAULT 0, demote INTEGER NOT NULL DEFAULT 0,
  excused INTEGER NOT NULL DEFAULT 0, excuse_note TEXT,
  source TEXT NOT NULL DEFAULT 'manual', source_ref TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_viol_user_date ON kpi_violations(user_id, date);
CREATE INDEX IF NOT EXISTS idx_kpi_viol_date ON kpi_violations(date);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_viol_source ON kpi_violations(source_ref) WHERE source_ref IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS kpi_peer_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, reviewer_id INTEGER NOT NULL, reviewee_id INTEGER NOT NULL,
  scores TEXT, total REAL, comment TEXT, submitted_at TEXT, created_at TEXT, updated_at TEXT,
  UNIQUE (period_id, reviewer_id, reviewee_id));

CREATE TABLE IF NOT EXISTS kpi_appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  content TEXT NOT NULL, deadline TEXT, status TEXT NOT NULL DEFAULT 'pending', response TEXT, result TEXT,
  responder_id INTEGER, responded_at TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_appeals_target ON kpi_appeals(target_type, target_id);

CREATE TABLE IF NOT EXISTS kpi_quarter_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  department_id INTEGER, position_name TEXT, title TEXT, form_code TEXT,
  months_json TEXT, average REAL, base_rank TEXT, computed_rank TEXT, rank_override TEXT, override_reason TEXT, final_rank TEXT, tntt_rate INTEGER,
  criticisms INTEGER, discipline INTEGER, demoted INTEGER, actual_days REAL, reasons_json TEXT, notes_json TEXT,
  created_at TEXT, updated_at TEXT, UNIQUE (period_id, user_id));
`,
  }, {
    // Đợt 3: tổng hợp, xếp loại năm (phiếu đánh giá năm), tiềm năng (ma trận 9 ô), danh mục sản phẩm công việc chuẩn (Phụ lục 4 HD 06)
    id: '002_annual_matrix_products',
    sql: EXT.MIGRATION_SQL + PROD.MIGRATION_SQL,
  }],

  init(ctx) {
    const svc = makeService(ctx);
    ctx.kpiService = svc;
    const { db, entities, scheduler, rbac } = ctx;

    entities.register('kpi_evaluation', {
      canView: (user, id) => svc.canViewEval(user, svc.getEval(id)),
      canComment: (user, id) => svc.canViewEval(user, svc.getEval(id)),
      canAttach: (user, id) => {
        const ev = svc.getEval(id); if (!ev) return false;
        const p = svc.getPeriod(ev.period_id);
        return !!p && svc.actionsFor(user, ev, p).attach;
      },
      title: (id) => { const ev = svc.getEval(id); if (!ev) return 'Phiếu đánh giá'; const p = svc.getPeriod(ev.period_id); return `Phiếu đánh giá ${ev.full_name} — ${p ? p.name : ''}`; },
      link: (id) => `/kpi/evaluations/${id}`,
      watchers: (id) => {
        const ev = svc.getEval(id); if (!ev) return [];
        return [ev.user_id, ...svc.deptReviewerIds(ev), ev.hr_reviewer_id, ev.approver_id].filter(Boolean);
      },
    });
    entities.register('kpi_violation', {
      canView: (user, id) => svc.canViewViolation(user, db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', id)),
      canComment: (user, id) => svc.canViewViolation(user, db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', id)),
      canAttach: (user, id) => {
        const v = db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', id);
        return !!v && (svc.canRecordFor(user, v.user_id) || svc.canDecideViolation(user));
      },
      title: (id) => {
        const v = db.get('SELECT * FROM kpi_violations WHERE id = ?', id);
        return v ? `Vi phạm ${svc.nameOf(v.user_id)} ngày ${svc.fmtDate(v.date)}` : 'Vi phạm';
      },
      link: (id) => { const v = db.get('SELECT user_id, date FROM kpi_violations WHERE id = ?', id); return v ? `/kpi/violations?month=${v.date.slice(0, 7)}&user_id=${v.user_id}` : '/kpi/violations'; },
      watchers: (id) => { const v = db.get('SELECT user_id, created_by FROM kpi_violations WHERE id = ?', id); return v ? [v.user_id, v.created_by] : []; },
    });

    // Nhắc việc hằng ngày 08:00: phiếu chưa nộp khi gần hạn; mốc “trước ngày 22 tháng cuối quý” và “trước ngày 02 tháng đầu quý sau”
    scheduler.daily('kpi.reminders', '08:00', () => svc.runReminders());
    void rbac;
  },

  routes(r, ctx) {
    EXT.buildExtRoutes(r, ctx); // so sánh kỳ, đánh giá năm, ma trận 9 ô (ext.js)
    PROD.buildProductRoutes(r, ctx); // danh mục sản phẩm công việc chuẩn, bảng quy đổi KPI (products.js)
    buildRoutes(r, ctx);
  },

  summary(ctx, user) {
    const svc = ctx.kpiService;
    if (!svc) return null;
    const items = svc.inbox(user);
    const others = items.filter((x) => x.kind !== 'self');
    const cards = [{ label: 'Phiếu đánh giá cần tôi xử lý', value: others.length, link: '/kpi', tone: others.length ? 'violet' : 'green', icon: 'award' }];
    for (const it of items.filter((x) => x.kind === 'self').slice(0, 2)) {
      const value = it.returned ? 'Bị trả lại' : (it.deadline ? `Hạn ${it.deadline.slice(8, 10)}/${it.deadline.slice(5, 7)}` : 'Chưa nộp');
      cards.push({ label: `Phiếu tự đánh giá kỳ ${it.period_name} chưa nộp`, value, link: it.link, tone: 'orange', icon: 'award' });
    }
    // Phiếu đánh giá năm (đợt 3)
    let annual = [];
    try { annual = ctx.kpiExt ? ctx.kpiExt.annualInbox(user) : []; } catch (e) { annual = []; }
    const annualOthers = annual.filter((x) => x.kind !== 'self');
    if (annualOthers.length) cards.push({ label: 'Phiếu đánh giá năm cần tôi xử lý', value: annualOthers.length, link: '/kpi/annual', tone: 'violet', icon: 'award' });
    for (const it of annual.filter((x) => x.kind === 'self').slice(0, 1)) cards.push({ label: it.title, value: 'Chưa nộp', link: it.link, tone: 'orange', icon: 'award' });
    const all = [...others, ...annualOthers];
    const lists = all.length ? [{ title: 'Đánh giá xếp loại — việc cần xử lý', link: '/kpi', icon: 'award', emptyText: 'Không có phiếu chờ xử lý', items: all.slice(0, 8) }] : [];
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.kpiService;
    if (!svc || !svc.canSeeAll(user)) return [];
    return ctx.db.all(`SELECT e.id, u.full_name, p.name AS period_name, e.status FROM kpi_evaluations e JOIN users u ON u.id = e.user_id JOIN kpi_periods p ON p.id = e.period_id
                       WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND u.full_name LIKE ? ORDER BY p.year DESC, p.month DESC LIMIT 10`, `%${q}%`)
      .map((e) => ({ type: 'Đánh giá xếp loại', title: `Phiếu đánh giá ${e.full_name} — ${e.period_name}`, subtitle: STATUS[e.status], link: `/kpi/evaluations/${e.id}` }));
  },
};
