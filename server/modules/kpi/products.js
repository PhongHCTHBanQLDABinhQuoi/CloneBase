'use strict';
/**
 * DANH MỤC SẢN PHẨM CÔNG VIỆC CHUẨN VÀ BẢNG QUY ĐỔI KPI — Phụ lục 4 HD 06-HD/BTCTU ngày 12/8/2026 (Ban Tổ chức Thành ủy TP.HCM).
 *  - Danh mục chuẩn của cơ quan: tên công việc, kết quả đầu ra, thời hạn hoàn thành, loại (thường xuyên/đột xuất),
 *    điểm chuẩn, hệ số độ khó, điểm quy đổi tối đa = điểm chuẩn × hệ số độ khó.
 *  - Bảng thống kê của cá nhân theo quý (10 cột): tiến độ % (theo số ngày làm việc chậm), kết quả % (chất lượng),
 *    điểm thực hiện = điểm chuẩn × (30% tiến độ + 70% kết quả), điểm quy đổi thực tế = điểm thực hiện × hệ số độ khó,
 *    KPI = B / A × 70 (tối đa 70), cột 10 (vượt yêu cầu) tự tổng hợp; điểm thưởng 5%/việc nổi trội, tối đa 10% (07 điểm).
 *  - Đây là bảng phục vụ báo cáo trên phần mềm đánh giá của Thành phố; KHÔNG thay thế phiếu Mẫu 1A/1B theo QĐ 09 của Ban.
 * Mọi tỷ lệ, ngưỡng lấy từ cấu hình (ext.js, settings 'kpi.ext_config').
 */
const S = require('./scoring');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, unaccent } = require('../../core/http');
const { readXlsx, excelSerialToYmd } = require('../../lib/xlsx');
const { sendXlsx, rankBy } = require('./ext');

const SHEET_STATUS = { draft: 'Đang lập', submitted: 'Chờ lãnh đạo xác nhận', confirmed: 'Đã xác nhận' };
const WORK_TYPE = { regular: 'Thường xuyên', adhoc: 'Đột xuất' };
const RESULT_LABEL = { 100: 'Đạt đầy đủ yêu cầu', 80: 'Đạt yêu cầu, chỉnh sửa nhỏ', 60: 'Hoàn thành cơ bản', 0: 'Không đạt yêu cầu' };
const RANK_LABEL = { HTXS: 'Hoàn thành xuất sắc nhiệm vụ', HTT: 'Hoàn thành tốt nhiệm vụ', HT: 'Hoàn thành nhiệm vụ', KHT: 'Không hoàn thành nhiệm vụ' };

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS kpi_prod_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, name TEXT NOT NULL, output TEXT, deadline_text TEXT, deadline_days INTEGER,
  work_type TEXT NOT NULL DEFAULT 'regular', std_points REAL NOT NULL DEFAULT 10, difficulty REAL NOT NULL DEFAULT 100,
  department_id INTEGER, position_text TEXT, note TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_prod_cat_dept ON kpi_prod_catalog(department_id, active);
CREATE TABLE IF NOT EXISTS kpi_prod_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, year INTEGER NOT NULL, quarter INTEGER NOT NULL, department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft', general_score REAL, note TEXT,
  submitted_at TEXT, confirmed_by INTEGER, confirmed_at TEXT, confirm_note TEXT, return_note TEXT,
  result_json TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_prod_sheet ON kpi_prod_sheets(user_id, year, quarter) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS kpi_prod_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sheet_id INTEGER NOT NULL, catalog_id INTEGER, task_id INTEGER,
  name TEXT NOT NULL, output TEXT, work_type TEXT NOT NULL DEFAULT 'regular', std_points REAL NOT NULL DEFAULT 10, difficulty REAL NOT NULL DEFAULT 100,
  due_date TEXT, done_date TEXT, progress_pct REAL, result_pct REAL, outstanding INTEGER NOT NULL DEFAULT 0, evidence TEXT, note TEXT,
  sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_prod_items_sheet ON kpi_prod_items(sheet_id);
`;

function makeProducts(ctx) {
  const { db, rbac, calendar } = ctx;
  const svc = ctx.kpiService;
  const cfg = () => ctx.kpiExt.config().product;
  const round2 = S.round2;

  function lateDays(due, done) {
    if (!due || !done) return null;
    const d1 = String(due).slice(0, 10); const d2 = String(done).slice(0, 10);
    if (d2 <= d1) return 0;
    const next = calendar.ymd(new Date(calendar.parse(d1).getTime() + 86400000));
    return calendar.workingDaysBetween(next, d2);
  }
  function progressFromLate(late, c) {
    for (const lv of c.progressByLate) if (lv.max === null || late <= lv.max) return lv.pct;
    return 0;
  }
  /** Tính một dòng (Phụ lục 4, cột 5–10). */
  function calcItem(it, c) {
    const std = Number(it.std_points) || 0; const diff = Number(it.difficulty) || 100;
    const late = lateDays(it.due_date, it.done_date);
    let progress = it.progress_pct;
    let progressSource = 'manual';
    if (late !== null) { progress = progressFromLate(late, c); progressSource = 'dates'; }
    const done = !!it.done_date || (progress !== null && progress !== undefined && Number(progress) > 0 && it.result_pct !== null && it.result_pct !== undefined);
    const prog = progress === null || progress === undefined ? 0 : Number(progress);
    const res = it.result_pct === null || it.result_pct === undefined ? 0 : Number(it.result_pct);
    const maxPts = round2(std * diff / 100);
    const exec = round2(std * (c.weights.progress * prog + c.weights.result * res) / 10000);
    const actual = round2(exec * diff / 100);
    const early = !!(it.due_date && it.done_date && String(it.done_date).slice(0, 10) < String(it.due_date).slice(0, 10));
    const exceed = early && res === 100;
    return { late, progress: progress === undefined ? null : progress, progressSource, maxPts, exec, actual, exceed, early, done, notDone: !done || res === 0, isLate: late !== null && late > 0 };
  }
  function calcSheet(sheet, items) {
    const c = cfg();
    const rows = items.map((it) => ({ ...it, calc: calcItem(it, c) }));
    const A = round2(rows.reduce((a, r) => a + r.calc.maxPts, 0));
    const B = round2(rows.reduce((a, r) => a + r.calc.actual, 0));
    const kpi = A > 0 ? round2(Math.min(c.kpiMax, (B / A) * c.kpiMax)) : null;
    let bonusRaw = 0;
    for (const r of rows) {
      r.calc.itemKpi = A > 0 ? round2((r.calc.actual / A) * c.kpiMax) : 0;
      r.calc.bonus = r.outstanding ? round2((c.bonusPerItemPct / 100) * r.calc.itemKpi) : 0;
      bonusRaw += r.calc.bonus;
    }
    const bonusCap = round2(Math.min(c.bonusCapPoints, (c.bonusCapPct / 100) * c.kpiMax));
    const bonus = round2(Math.min(bonusCap, bonusRaw));
    const kpiWithBonus = kpi === null ? null : round2(Math.min(c.kpiMax, kpi + bonus));
    const general = sheet.general_score === null || sheet.general_score === undefined ? null : Number(sheet.general_score);
    const total = kpi === null || general === null ? null : round2(Math.min(100, general + kpi + bonus));
    const n = rows.length;
    const notDone = rows.filter((r) => r.calc.notDone).length;
    const lateCount = rows.filter((r) => r.calc.isLate).length;
    const exceedCount = rows.filter((r) => r.calc.exceed).length;
    const exceedRate = n ? round2((exceedCount / n) * 100) : 0;
    const lateRate = n ? round2((lateCount / n) * 100) : 0;
    let rank = rankBy(total, c.thresholds); const reasons = [];
    if (rank === 'HTXS' && !(notDone === 0 && exceedRate >= c.exceedMinPct)) { rank = 'HTT'; reasons.push(`Chưa đủ điều kiện Hoàn thành xuất sắc: hoàn thành 100% nhiệm vụ, trong đó ít nhất ${c.exceedMinPct}% vượt mức (HD 06 mục 7.2)`); }
    if (rank === 'HTT' && (notDone > 0 || lateCount > 0)) { rank = 'HT'; reasons.push('Có nhiệm vụ chưa hoàn thành hoặc chậm tiến độ: không đạt mức Hoàn thành tốt (HD 06 chú thích 4)'); }
    if (rank === 'HT' && (notDone > 0 || lateRate > c.lateMaxPctForHT)) { rank = 'KHT'; reasons.push(`Có nhiệm vụ chưa hoàn thành hoặc trên ${c.lateMaxPctForHT}% nhiệm vụ chậm tiến độ (HD 06 mục 7.4; trừ lý do khách quan, bất khả kháng được xác nhận)`); }
    return {
      items: rows, A, B, kpi, bonusRaw: round2(bonusRaw), bonusCap, bonus, kpiWithBonus, general, total, n, notDone, lateCount, exceedCount, exceedRate, lateRate,
      rank, rankLabel: rank ? RANK_LABEL[rank] : null, reasons, config: c,
    };
  }
  const getSheet = (id) => db.get(`SELECT s.*, u.full_name, d.name AS department_name FROM kpi_prod_sheets s JOIN users u ON u.id = s.user_id
                                   LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = ? AND s.deleted_at IS NULL`, id);
  const itemsOf = (sid) => db.all('SELECT * FROM kpi_prod_items WHERE sheet_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', sid);
  const canView = (u, s) => !!s && (s.user_id === u.id || svc.canSeeAll(u) || rbac.manages(u, s.user_id));
  const canConfirm = (u, s) => !!s && s.user_id !== u.id && (svc.can(u, svc.PERM.manage) || rbac.manages(u, s.user_id) || svc.can(u, svc.PERM.approve));
  const canEdit = (u, s) => !!s && s.status === 'draft' && (s.user_id === u.id || (s.created_by === u.id && rbac.manages(u, s.user_id)));
  return { calcItem, calcSheet, getSheet, itemsOf, canView, canConfirm, canEdit, lateDays, cfg };
}

function buildProductRoutes(r, ctx) {
  const { db, audit, notify, files, rbac } = ctx;
  const svc = ctx.kpiService;
  const P = makeProducts(ctx);
  ctx.kpiProducts = P;
  const { PERM } = svc;
  const need = (...p) => ctx.auth.requirePerm(...p);
  r.param('sheetId', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('itemId', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('catId', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  // ---------------------------------------------------------------- Danh mục chuẩn
  const catSchema = {
    code: { type: 'string', max: 40, label: 'Mã' }, name: { type: 'string', required: true, max: 500, label: 'Tên công việc' },
    output: { type: 'string', max: 1000, label: 'Kết quả đầu ra' }, deadline_text: { type: 'string', max: 200, label: 'Thời hạn hoàn thành' },
    deadline_days: { type: 'int', min: 0, max: 365, label: 'Thời hạn (ngày làm việc)' }, work_type: { type: 'enum', values: Object.keys(WORK_TYPE), label: 'Loại công việc' },
    std_points: { type: 'number', min: 0, max: 1000, label: 'Điểm chuẩn' }, difficulty: { type: 'number', min: 1, max: 1000, label: 'Hệ số độ khó (%)' },
    department_id: { type: 'int', label: 'Phòng áp dụng' }, position_text: { type: 'string', max: 300, label: 'Vị trí việc làm áp dụng' },
    note: { type: 'string', max: 2000 }, active: { type: 'bool' }, sort_order: { type: 'int' },
  };
  function catalogRows(q = {}) {
    const w = ['c.deleted_at IS NULL']; const p = [];
    if (q.active === '1') w.push('c.active = 1');
    if (q.dept_id) { w.push('(c.department_id IS NULL OR c.department_id = ?)'); p.push(toInt(q.dept_id)); }
    if (q.q) { w.push('(c.name LIKE ? OR c.output LIKE ? OR c.code LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return db.all(`SELECT c.*, d.name AS department_name FROM kpi_prod_catalog c LEFT JOIN departments d ON d.id = c.department_id
                   WHERE ${w.join(' AND ')} ORDER BY c.sort_order, c.department_id IS NOT NULL, d.sort_order, c.name`, ...p)
      .map((c) => ({ ...c, max_points: S.round2(c.std_points * c.difficulty / 100) }));
  }
  const catCols = [
    { label: 'TT', value: (c) => c._i }, { label: 'Mã', key: 'code', type: 'text' }, { label: 'Tên công việc', key: 'name' }, { label: 'Kết quả đầu ra', key: 'output' },
    { label: 'Thời hạn hoàn thành', key: 'deadline_text' }, { label: 'Thời hạn (ngày làm việc)', key: 'deadline_days' },
    { label: 'Loại công việc', value: (c) => WORK_TYPE[c.work_type] || '' }, { label: 'Điểm chuẩn', key: 'std_points' }, { label: 'Hệ số độ khó (%)', key: 'difficulty' },
    { label: 'Điểm quy đổi tối đa', key: 'max_points' }, { label: 'Phòng áp dụng', key: 'department_name' }, { label: 'Vị trí việc làm', key: 'position_text' }, { label: 'Ghi chú', key: 'note' },
  ];
  r.get('/products/catalog', (req, res) => {
    const rows = catalogRows(req.query);
    if (req.query.format === 'xlsx') {
      rows.forEach((c, i) => { c._i = i + 1; });
      return sendXlsx(res, 'danh-muc-san-pham-cong-viec-chuan.xlsx', [{ name: 'Danh mục chuẩn', columns: catCols, rows }]);
    }
    res.json({ rows, work_types: WORK_TYPE, can_manage: svc.can(req.user, PERM.manage) });
  });
  r.get('/products/catalog/template', (req, res) => {
    sendXlsx(res, 'mau-nhap-danh-muc-san-pham-chuan.xlsx', [{
      name: 'Danh mục chuẩn',
      columns: [{ label: 'Mã', key: 'code', type: 'text' }, { label: 'Tên công việc', key: 'name' }, { label: 'Kết quả đầu ra', key: 'output' }, { label: 'Thời hạn hoàn thành', key: 'deadline_text' },
        { label: 'Thời hạn (ngày làm việc)', key: 'deadline_days' }, { label: 'Loại công việc (Thường xuyên/Đột xuất)', key: 'work_type' }, { label: 'Điểm chuẩn', key: 'std_points' },
        { label: 'Hệ số độ khó (%)', key: 'difficulty' }, { label: 'Phòng áp dụng (để trống: toàn Ban)', key: 'dept' }, { label: 'Vị trí việc làm', key: 'position_text' }],
      rows: [{ code: 'HCTH-01', name: 'Tham mưu soạn thảo văn bản hành chính', output: 'Dự thảo văn bản trình ký', deadline_text: 'Theo thời hạn giao', deadline_days: 3, work_type: 'Thường xuyên', std_points: 10, difficulty: 100, dept: '', position_text: '' }],
    }]);
  });
  r.post('/products/catalog', need(PERM.manage), ah(async (req, res) => {
    const d = validate(req.body, catSchema);
    const t = now();
    const id = db.insert('kpi_prod_catalog', { ...d, work_type: d.work_type || 'regular', std_points: d.std_points ?? 10, difficulty: d.difficulty ?? 100, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'kpi.product_catalog.create', 'kpi_product', id, `Thêm sản phẩm công việc chuẩn: ${d.name}`);
    res.json({ id });
  }));
  r.post('/products/catalog/import', need(PERM.manage), ah(async (req, res) => {
    const d = validate(req.body, { file_id: { type: 'int', required: true, label: 'Tệp Excel' }, dry_run: { type: 'bool' } });
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', d.file_id);
    if (!f || f.uploaded_by !== req.user.id) throw notFound('Không tìm thấy tệp đã tải lên');
    let sheets;
    try { sheets = readXlsx(require('node:fs').readFileSync(files.absPath(f))); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx)'); }
    const rows = (sheets[0] && sheets[0].rows) || [];
    const depts = db.all('SELECT id, name FROM departments WHERE deleted_at IS NULL');
    const norm = (s) => unaccent(String(s || '')).replace(/\s+/g, ' ').trim();
    const items = []; const errors = [];
    rows.slice(1).forEach((row, i) => {
      const [code, name, output, deadlineText, deadlineDays, wt, std, diff, dept, pos] = row.map((v) => (v === null || v === undefined ? '' : String(v).trim()));
      if (!name) return;
      const line = i + 2;
      const stdN = std === '' ? 10 : Number(String(std).replace(',', '.')); const diffN = diff === '' ? 100 : Number(String(diff).replace(',', '.').replace('%', ''));
      if (!Number.isFinite(stdN) || stdN < 0) { errors.push(`Dòng ${line}: điểm chuẩn không hợp lệ`); return; }
      if (!Number.isFinite(diffN) || diffN <= 0) { errors.push(`Dòng ${line}: hệ số độ khó không hợp lệ`); return; }
      let deptId = null;
      if (dept) { const m = depts.find((x) => norm(x.name) === norm(dept)); if (!m) { errors.push(`Dòng ${line}: không tìm thấy phòng "${dept}"`); return; } deptId = m.id; }
      items.push({ code: code || null, name: name.slice(0, 500), output: output || null, deadline_text: deadlineText || null, deadline_days: deadlineDays && /^\d+$/.test(deadlineDays) ? Number(deadlineDays) : null,
        work_type: /đột|dot/i.test(norm(wt)) ? 'adhoc' : 'regular', std_points: stdN, difficulty: diffN < 10 ? diffN * 100 : diffN, department_id: deptId, position_text: pos || null });
    });
    if (d.dry_run || errors.length) return res.json({ ok: !errors.length, count: items.length, errors, preview: items.slice(0, 50) });
    const t = now();
    db.tx(() => { for (const it of items) db.insert('kpi_prod_catalog', { ...it, active: 1, created_by: req.user.id, created_at: t, updated_at: t }); });
    audit.log(req, 'kpi.product_catalog.import', 'kpi_product', null, `Nhập ${items.length} sản phẩm công việc chuẩn từ Excel`);
    res.json({ ok: true, count: items.length, errors: [] });
  }));
  r.put('/products/catalog/:catId', need(PERM.manage), ah(async (req, res) => {
    const c = db.get('SELECT * FROM kpi_prod_catalog WHERE id = ? AND deleted_at IS NULL', toInt(req.params.catId));
    if (!c) throw notFound('Không tìm thấy sản phẩm công việc');
    const d = validate(req.body, catSchema, { partial: true });
    db.update('kpi_prod_catalog', c.id, { ...d, updated_at: now() });
    audit.log(req, 'kpi.product_catalog.update', 'kpi_product', c.id, `Sửa sản phẩm công việc chuẩn: ${c.name}`, d);
    res.json({ ok: true });
  }));
  r.delete('/products/catalog/:catId', need(PERM.manage), ah(async (req, res) => {
    const c = db.get('SELECT * FROM kpi_prod_catalog WHERE id = ? AND deleted_at IS NULL', toInt(req.params.catId));
    if (!c) throw notFound('Không tìm thấy sản phẩm công việc');
    db.update('kpi_prod_catalog', c.id, { deleted_at: now() });
    audit.log(req, 'kpi.product_catalog.delete', 'kpi_product', c.id, `Xóa sản phẩm công việc chuẩn: ${c.name}`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Bảng thống kê của cá nhân theo quý
  function yq(src) {
    const t = today();
    const year = toInt(src.year) || Number(t.slice(0, 4));
    const quarter = toInt(src.quarter) || S.quarterOfMonth(Number(t.slice(5, 7)));
    if (quarter < 1 || quarter > 4 || year < 2020 || year > 2100) throw badRequest('Quý, năm không hợp lệ');
    return { year, quarter };
  }
  function summaryOf(s) {
    const c = P.calcSheet(s, P.itemsOf(s.id));
    return { id: s.id, user_id: s.user_id, full_name: s.full_name, department_id: s.department_id, department_name: s.department_name, year: s.year, quarter: s.quarter,
      status: s.status, n: c.n, A: c.A, B: c.B, kpi: c.kpi, bonus: c.bonus, general: c.general, total: c.total, rank: c.rank, exceedCount: c.exceedCount, lateCount: c.lateCount, notDone: c.notDone };
  }
  r.get('/products/sheets', (req, res) => {
    const { year, quarter } = yq(req.query);
    let rows = db.all(`SELECT s.*, u.full_name, u.sort_order, d.name AS department_name FROM kpi_prod_sheets s JOIN users u ON u.id = s.user_id
                       LEFT JOIN departments d ON d.id = s.department_id WHERE s.deleted_at IS NULL AND s.year = ? AND s.quarter = ?
                       ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name`, year, quarter);
    rows = rows.filter((s) => P.canView(req.user, s));
    if (req.query.dept_id) rows = rows.filter((s) => s.department_id === toInt(req.query.dept_id));
    const list = rows.map(summaryOf);
    if (req.query.format === 'xlsx') {
      list.forEach((s, i) => { s._i = i + 1; });
      audit.log(req, 'kpi.product_sheet.export_list', 'kpi', null, `Xuất tổng hợp bảng sản phẩm công việc Quý ${quarter}/${year}`);
      return sendXlsx(res, `tong-hop-san-pham-cong-viec-quy-${quarter}-${year}.xlsx`, [{
        name: 'Tổng hợp',
        columns: [{ label: 'STT', key: '_i' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Số nhiệm vụ', key: 'n' },
          { label: 'Tổng điểm quy đổi tối đa (A)', key: 'A' }, { label: 'Tổng điểm quy đổi thực tế (B)', key: 'B' }, { label: 'KPI (tối đa 70)', key: 'kpi' },
          { label: 'Điểm thưởng', key: 'bonus' }, { label: 'Tiêu chuẩn chung (30)', key: 'general' }, { label: 'Tổng điểm', key: 'total' },
          { label: 'Số nhiệm vụ vượt yêu cầu', key: 'exceedCount' }, { label: 'Số nhiệm vụ chậm tiến độ', key: 'lateCount' },
          { label: 'Mức xếp loại tham khảo', value: (s) => RANK_LABEL[s.rank] || '' }, { label: 'Trạng thái', value: (s) => SHEET_STATUS[s.status] }],
        rows: list,
      }]);
    }
    const mine = db.get('SELECT id FROM kpi_prod_sheets WHERE user_id = ? AND year = ? AND quarter = ? AND deleted_at IS NULL', req.user.id, year, quarter);
    res.json({ year, quarter, rows: list, mine: mine ? mine.id : null, statuses: SHEET_STATUS, can: { viewAll: svc.canSeeAll(req.user), manager: (req.user.managedDeptIds || []).length > 0 } });
  });
  r.post('/products/sheets', ah(async (req, res) => {
    const { year, quarter } = yq(req.body || {});
    const uid = toInt((req.body || {}).user_id) || req.user.id;
    if (uid !== req.user.id && !rbac.manages(req.user, uid) && !svc.can(req.user, PERM.manage)) throw forbidden('Chỉ lập bảng cho mình hoặc nhân sự do mình quản lý');
    const u = svc.userInfo(uid);
    if (!u || u.status !== 'active') throw badRequest('Người dùng không hợp lệ');
    const ex = db.get('SELECT id FROM kpi_prod_sheets WHERE user_id = ? AND year = ? AND quarter = ? AND deleted_at IS NULL', uid, year, quarter);
    if (ex) return res.json({ id: ex.id, existed: true });
    const t = now();
    const id = db.insert('kpi_prod_sheets', { user_id: uid, year, quarter, department_id: u.department_id || null, status: 'draft', created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'kpi.product_sheet.create', 'kpi_product_sheet', id, `Lập bảng sản phẩm công việc Quý ${quarter}/${year} của ${u.full_name}`);
    res.json({ id });
  }));
  const loadSheet = (req) => {
    const s = P.getSheet(toInt(req.params.sheetId));
    if (!s) throw notFound('Không tìm thấy bảng sản phẩm công việc');
    if (!P.canView(req.user, s)) throw forbidden('Bạn không có quyền xem bảng này');
    return s;
  };
  r.get('/products/sheets/:sheetId', (req, res) => {
    const s = loadSheet(req);
    const calc = P.calcSheet(s, P.itemsOf(s.id));
    if (req.query.format === 'xlsx') {
      calc.items.forEach((it, i) => { it._i = i + 1; });
      const cols = [
        { label: '(1) Stt', key: '_i' }, { label: '(2) Tên công việc', key: 'name' }, { label: '(3) Điểm chuẩn', key: 'std_points' }, { label: '(4) Hệ số độ khó (%)', key: 'difficulty' },
        { label: '(5) Điểm quy đổi tối đa', value: (it) => it.calc.maxPts }, { label: '(6) Tiến độ %', value: (it) => it.calc.progress ?? '' }, { label: '(7) Kết quả %', value: (it) => it.result_pct ?? '' },
        { label: '(8) Điểm thực hiện', value: (it) => it.calc.exec }, { label: '(9) Điểm quy đổi thực tế', value: (it) => it.calc.actual }, { label: '(10) Vượt yêu cầu', value: (it) => (it.calc.exceed ? 'X' : '') },
        { label: 'Kết quả đầu ra', key: 'output' }, { label: 'Thời hạn', key: 'due_date', type: 'date' }, { label: 'Ngày hoàn thành', key: 'done_date', type: 'date' },
        { label: 'Số ngày chậm', value: (it) => it.calc.late ?? '' }, { label: 'Loại công việc', value: (it) => WORK_TYPE[it.work_type] || '' },
        { label: 'Đề xuất điểm thưởng', value: (it) => (it.outstanding ? it.calc.bonus : '') }, { label: 'Minh chứng', key: 'evidence' },
      ];
      const tot = [
        { name: 'Tổng điểm quy đổi tối đa (A)', v: calc.A }, { name: 'Tổng điểm quy đổi thực tế (B)', v: calc.B }, { name: `KPI = B / A × ${calc.config.kpiMax}`, v: calc.kpi },
        { name: 'Tổng số nhiệm vụ thực hiện trong quý', v: calc.n }, { name: 'Tổng số nhiệm vụ vượt tiến độ, chất lượng', v: calc.exceedCount },
        { name: 'Tổng số điểm thưởng được đề xuất', v: calc.bonus }, { name: 'Tiêu chuẩn chung', v: calc.general ?? '' }, { name: 'Tổng điểm', v: calc.total ?? '' },
        { name: 'Mức xếp loại tham khảo', v: calc.rankLabel || '' },
      ];
      audit.log(req, 'kpi.product_sheet.export', 'kpi_product_sheet', s.id, `Xuất bảng sản phẩm công việc Quý ${s.quarter}/${s.year} của ${s.full_name}`);
      return sendXlsx(res, `bang-san-pham-cong-viec-${s.quarter}-${s.year}-${s.user_id}.xlsx`, [
        { name: 'Phụ lục 4', columns: cols, rows: calc.items },
        { name: 'Tổng hợp', columns: [{ label: 'Chỉ tiêu', key: 'name' }, { label: 'Giá trị', key: 'v' }], rows: tot },
      ]);
    }
    res.json({
      sheet: s, calc, statuses: SHEET_STATUS, work_types: WORK_TYPE, result_labels: RESULT_LABEL,
      can: { edit: P.canEdit(req.user, s), submit: s.status === 'draft' && s.user_id === req.user.id, confirm: s.status === 'submitted' && P.canConfirm(req.user, s),
        reopen: s.status !== 'draft' && (P.canConfirm(req.user, s) || (s.status === 'submitted' && s.user_id === req.user.id)), remove: s.status === 'draft' && (s.user_id === req.user.id || svc.can(req.user, PERM.manage)), import_tasks: P.canEdit(req.user, s) && !!ctx.tasksService },
      confirmed_by_name: svc.nameOf(s.confirmed_by),
    });
  });
  r.put('/products/sheets/:sheetId', ah(async (req, res) => {
    const s = loadSheet(req);
    if (!P.canEdit(req.user, s)) throw forbidden('Bảng đã nộp hoặc bạn không có quyền sửa');
    const c = P.cfg();
    const d = validate(req.body, { general_score: { type: 'number', min: 0, max: c.generalMax, label: `Điểm tiêu chuẩn chung (tối đa ${c.generalMax})` }, note: { type: 'string', max: 4000 } }, { partial: true });
    db.update('kpi_prod_sheets', s.id, { ...d, updated_at: now() });
    res.json({ ok: true });
  }));
  const itemSchema = {
    catalog_id: { type: 'int' }, name: { type: 'string', max: 500, label: 'Tên công việc' }, output: { type: 'string', max: 1000 },
    work_type: { type: 'enum', values: Object.keys(WORK_TYPE) }, std_points: { type: 'number', min: 0, max: 1000, label: 'Điểm chuẩn' },
    difficulty: { type: 'number', min: 1, max: 1000, label: 'Hệ số độ khó (%)' }, due_date: { type: 'date', label: 'Thời hạn' }, done_date: { type: 'date', label: 'Ngày hoàn thành' },
    progress_pct: { type: 'number', min: 0, max: 100, label: 'Tiến độ %' }, result_pct: { type: 'number', min: 0, max: 100, label: 'Kết quả %' },
    outstanding: { type: 'bool' }, evidence: { type: 'string', max: 3000 }, note: { type: 'string', max: 2000 }, sort_order: { type: 'int' },
  };
  function cleanItem(d, base = {}) {
    const c = P.cfg();
    if (d.result_pct !== undefined && d.result_pct !== null && !c.resultLevels.includes(Number(d.result_pct))) throw badRequest(`Kết quả % chỉ nhận các mức ${c.resultLevels.join(', ')}`);
    const out = { ...d };
    if (d.catalog_id) {
      const cat = db.get('SELECT * FROM kpi_prod_catalog WHERE id = ? AND deleted_at IS NULL', d.catalog_id);
      if (!cat) throw notFound('Không tìm thấy sản phẩm trong danh mục chuẩn');
      if (!d.name && !base.name) out.name = cat.name;
      if (d.output === undefined && !base.output) out.output = cat.output;
      if (d.work_type === undefined && !base.id) out.work_type = cat.work_type;
      if (d.std_points === undefined && !base.id) out.std_points = cat.std_points;
      if (d.difficulty === undefined && !base.id) out.difficulty = cat.difficulty;
    }
    if (!out.name && !base.name) throw badRequest('Cần nhập tên công việc hoặc chọn từ danh mục chuẩn');
    if ((out.done_date || base.done_date) && (out.due_date || base.due_date) === undefined) { /* cho phép */ }
    return out;
  }
  r.post('/products/sheets/:sheetId/items', ah(async (req, res) => {
    const s = loadSheet(req);
    if (!P.canEdit(req.user, s)) throw forbidden('Bảng đã nộp hoặc bạn không có quyền sửa');
    const c = P.cfg();
    const d = cleanItem(validate(req.body, itemSchema));
    const t = now();
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM kpi_prod_items WHERE sheet_id = ?', s.id);
    const id = db.insert('kpi_prod_items', {
      sheet_id: s.id, catalog_id: d.catalog_id || null, name: d.name, output: d.output || null, work_type: d.work_type || 'regular',
      std_points: d.std_points ?? c.defaultStdPoints, difficulty: d.difficulty ?? c.defaultDifficulty, due_date: d.due_date || null, done_date: d.done_date || null,
      progress_pct: d.progress_pct ?? null, result_pct: d.result_pct ?? null, outstanding: d.outstanding ? 1 : 0, evidence: d.evidence || null, note: d.note || null,
      sort_order: d.sort_order ?? max + 1, created_by: req.user.id, created_at: t, updated_at: t,
    });
    db.update('kpi_prod_sheets', s.id, { updated_at: t });
    res.json({ id });
  }));
  const loadItem = (req) => {
    const s = loadSheet(req);
    const it = db.get('SELECT * FROM kpi_prod_items WHERE id = ? AND sheet_id = ? AND deleted_at IS NULL', toInt(req.params.itemId), s.id);
    if (!it) throw notFound('Không tìm thấy dòng công việc');
    if (!P.canEdit(req.user, s)) throw forbidden('Bảng đã nộp hoặc bạn không có quyền sửa');
    return { s, it };
  };
  r.put('/products/sheets/:sheetId/items/:itemId', ah(async (req, res) => {
    const { s, it } = loadItem(req);
    const d = cleanItem(validate(req.body, itemSchema, { partial: true }), it);
    if (d.outstanding !== undefined) d.outstanding = d.outstanding ? 1 : 0;
    db.update('kpi_prod_items', it.id, { ...d, updated_at: now() });
    db.update('kpi_prod_sheets', s.id, { updated_at: now() });
    res.json({ ok: true });
  }));
  r.delete('/products/sheets/:sheetId/items/:itemId', ah(async (req, res) => {
    const { s, it } = loadItem(req);
    db.update('kpi_prod_items', it.id, { deleted_at: now() });
    db.update('kpi_prod_sheets', s.id, { updated_at: now() });
    res.json({ ok: true });
  }));
  /** Lấy các công việc có hạn trong quý (module Công việc) vào bảng. */
  r.post('/products/sheets/:sheetId/import-tasks', ah(async (req, res) => {
    const s = loadSheet(req);
    if (!P.canEdit(req.user, s)) throw forbidden('Bảng đã nộp hoặc bạn không có quyền sửa');
    if (!ctx.tasksService || !db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks'`)) throw badRequest('Module Công việc chưa sẵn sàng');
    const rng = S.quarterRange(s.year, s.quarter);
    const c = P.cfg();
    const tasks = db.all(`SELECT id, title, status, due_date, completed_at, quality, expected_output FROM tasks
                          WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' AND parent_id IS NULL AND due_date IS NOT NULL
                            AND substr(due_date, 1, 10) BETWEEN ? AND ? ORDER BY due_date`, s.user_id, rng.from, rng.to);
    const have = new Set(db.all('SELECT task_id FROM kpi_prod_items WHERE sheet_id = ? AND deleted_at IS NULL AND task_id IS NOT NULL', s.id).map((x) => x.task_id));
    const t = now(); let n = 0;
    let order = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM kpi_prod_items WHERE sheet_id = ?', s.id);
    db.tx(() => {
      for (const tk of tasks) {
        if (have.has(tk.id)) continue;
        const done = tk.status === 'done' ? String(tk.completed_at || '').slice(0, 10) || null : null;
        const result = tk.status === 'done' ? (tk.quality === 'khong_dat' ? 0 : 100) : null;
        db.insert('kpi_prod_items', {
          sheet_id: s.id, task_id: tk.id, name: String(tk.title).slice(0, 500), output: tk.expected_output || null, work_type: 'regular',
          std_points: c.defaultStdPoints, difficulty: c.defaultDifficulty, due_date: String(tk.due_date).slice(0, 10), done_date: done,
          progress_pct: null, result_pct: result, outstanding: 0, note: tk.status === 'done' ? null : 'Công việc chưa hoàn thành', sort_order: ++order,
          created_by: req.user.id, created_at: t, updated_at: t,
        });
        n++;
      }
    });
    audit.log(req, 'kpi.product_sheet.import_tasks', 'kpi_product_sheet', s.id, `Lấy ${n} công việc vào bảng sản phẩm Quý ${s.quarter}/${s.year}`);
    res.json({ added: n, total: tasks.length });
  }));
  r.post('/products/sheets/:sheetId/submit', ah(async (req, res) => {
    const s = loadSheet(req);
    if (s.status !== 'draft' || s.user_id !== req.user.id) throw forbidden('Chỉ người lập nộp bảng đang lập');
    const calc = P.calcSheet(s, P.itemsOf(s.id));
    if (!calc.n) throw badRequest('Bảng chưa có công việc nào');
    const t = now();
    db.update('kpi_prod_sheets', s.id, { status: 'submitted', submitted_at: t, return_note: null, result_json: JSON.stringify({ kpi: calc.kpi, bonus: calc.bonus, total: calc.total, rank: calc.rank }), updated_at: t });
    const head = rbac.deptHeadOf(s.user_id);
    notify.send(head ? [head] : svc.permUsers(PERM.manage), { type: 'kpi.product', title: `${s.full_name} gửi bảng sản phẩm công việc Quý ${S.ROMAN[s.quarter]}/${s.year}`, body: 'Đề nghị lãnh đạo xác nhận (Phụ lục 4 HD 06-HD/BTCTU).', link: `/kpi/products/${s.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.product_sheet.submit', 'kpi_product_sheet', s.id, `Nộp bảng sản phẩm công việc Quý ${s.quarter}/${s.year}`);
    res.json({ ok: true });
  }));
  r.post('/products/sheets/:sheetId/confirm', ah(async (req, res) => {
    const s = loadSheet(req);
    if (s.status !== 'submitted' || !P.canConfirm(req.user, s)) throw forbidden('Chỉ lãnh đạo trực tiếp hoặc Phòng HCTH xác nhận bảng đã nộp');
    const d = validate(req.body, { note: { type: 'string', max: 2000 } });
    const calc = P.calcSheet(s, P.itemsOf(s.id));
    const t = now();
    db.update('kpi_prod_sheets', s.id, { status: 'confirmed', confirmed_by: req.user.id, confirmed_at: t, confirm_note: d.note || null, result_json: JSON.stringify({ kpi: calc.kpi, bonus: calc.bonus, total: calc.total, rank: calc.rank }), updated_at: t });
    notify.send([s.user_id], { type: 'kpi.product', title: `Bảng sản phẩm công việc Quý ${S.ROMAN[s.quarter]}/${s.year} đã được xác nhận`, link: `/kpi/products/${s.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.product_sheet.confirm', 'kpi_product_sheet', s.id, `Xác nhận bảng sản phẩm công việc của ${s.full_name} Quý ${s.quarter}/${s.year}`);
    res.json({ ok: true });
  }));
  r.post('/products/sheets/:sheetId/reopen', ah(async (req, res) => {
    const s = loadSheet(req);
    const own = s.user_id === req.user.id && s.status === 'submitted';
    if (s.status === 'draft' || !(P.canConfirm(req.user, s) || own)) throw forbidden();
    const d = validate(req.body, { note: { type: 'string', max: 2000, required: !own, label: 'Lý do trả lại' } });
    db.update('kpi_prod_sheets', s.id, { status: 'draft', return_note: d.note || null, confirmed_by: null, confirmed_at: null, updated_at: now() });
    if (!own) notify.send([s.user_id], { type: 'kpi.product', title: `Bảng sản phẩm công việc Quý ${S.ROMAN[s.quarter]}/${s.year} được trả lại để bổ sung`, body: d.note, link: `/kpi/products/${s.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.product_sheet.reopen', 'kpi_product_sheet', s.id, `${own ? 'Rút lại' : 'Trả lại'} bảng sản phẩm công việc Quý ${s.quarter}/${s.year} của ${s.full_name}`);
    res.json({ ok: true });
  }));
  r.delete('/products/sheets/:sheetId', ah(async (req, res) => {
    const s = loadSheet(req);
    if (s.status !== 'draft' || !(s.user_id === req.user.id || svc.can(req.user, PERM.manage))) throw forbidden('Chỉ xóa được bảng đang lập của mình');
    db.update('kpi_prod_sheets', s.id, { deleted_at: now() });
    audit.log(req, 'kpi.product_sheet.delete', 'kpi_product_sheet', s.id, `Xóa bảng sản phẩm công việc Quý ${s.quarter}/${s.year} của ${s.full_name}`);
    res.json({ ok: true });
  }));
  void excelSerialToYmd;
}

module.exports = { buildProductRoutes, makeProducts, MIGRATION_SQL, SHEET_STATUS, WORK_TYPE, RESULT_LABEL };
