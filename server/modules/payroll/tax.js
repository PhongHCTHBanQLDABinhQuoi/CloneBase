'use strict';
/**
 * QUYẾT TOÁN THUẾ TNCN NĂM (bảng hỗ trợ) và "THU NHẬP NĂM CỦA TÔI".
 *
 * Số liệu lấy từ các kỳ lương trong năm (theo năm của kỳ) đã duyệt hoặc đã gửi phiếu, theo VAI TRÒ cột:
 *   taxable (thu nhập chịu thuế), insurance (bảo hiểm bắt buộc NLĐ đóng), tax (thuế đã khấu trừ), npt (số người phụ thuộc), gross, net.
 * Quyết toán: giảm trừ bản thân tính đủ 12 tháng; người phụ thuộc theo số tháng thực tế
 * (bảng hrm_dependents nếu có, nếu không lấy theo cột "Số người phụ thuộc" của các kỳ hằng tháng);
 * thuế phải nộp = biểu lũy tiến năm (ngưỡng tháng × 12) trên thu nhập tính thuế.
 * ĐÂY CHỈ LÀ BẢNG HỖ TRỢ — tờ khai 05/QTT-TNCN và phụ lục 05-1/BK-QTT-TNCN chính thức lập trên phần mềm của cơ quan thuế.
 */
const F = require('./formula');
const { annualBrackets } = require('./config');

const r0 = (x) => Math.round(Number(x) || 0);
const add = (a, b) => Number(((a || 0) + (b || 0)).toPrecision(15));

function makeTax(ctx, svc) {
  const { db } = ctx;

  /** Các kỳ trong năm đã duyệt/gửi phiếu (onlySent: chỉ kỳ đã gửi phiếu — dùng cho nhân viên tự xem). */
  const yearPeriods = (year, { onlySent = false } = {}) => db.all(
    `SELECT * FROM pr_periods WHERE deleted_at IS NULL AND year = ? AND status IN (${onlySent ? `'sent'` : `'approved','sent'`}) ORDER BY month, id`, year,
  );

  /** Số tháng-người phụ thuộc trong năm theo bảng hrm_dependents (null nếu chưa có bảng). */
  function dependentMonths(year, userIds) {
    if (!svc.sources.tableExists('hrm_dependents')) return null;
    const cols = new Set(svc.sources.tableCols('hrm_dependents').map((c) => c.name));
    if (!cols.has('user_id')) return null;
    const sel = ['user_id', cols.has('from_date') ? 'from_date' : 'NULL AS from_date', cols.has('to_date') ? 'to_date' : 'NULL AS to_date'];
    const where = ['user_id IN (__IDS__)'];
    if (cols.has('deleted_at')) where.push('deleted_at IS NULL');
    if (cols.has('is_tax_dependent')) where.push('COALESCE(is_tax_dependent, 0) = 1');
    const out = new Map();
    const ids = [...new Set(userIds)];
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const rows = db.all(`SELECT ${sel.join(', ')} FROM hrm_dependents WHERE ${where.join(' AND ').replace('__IDS__', chunk.map(() => '?').join(','))}`, ...chunk);
      for (const d of rows) {
        let months = 0;
        for (let m = 1; m <= 12; m++) {
          const s = `${year}-${String(m).padStart(2, '0')}-01`;
          const e = `${year}-${String(m).padStart(2, '0')}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`;
          if ((!d.from_date || d.from_date <= e) && (!d.to_date || d.to_date >= s)) months++;
        }
        const cur = out.get(d.user_id) || { months: 0, count: 0 };
        cur.months += months;
        if (months) cur.count++;
        out.set(d.user_id, cur);
      }
    }
    return out;
  }

  /**
   * Tổng hợp quyết toán năm theo người. Trả về { year, rows, totals, warnings, tax:{from,basis,brackets}, gt:{self, npt} }.
   * userId: chỉ một người (dùng cho "Thu nhập năm của tôi").
   */
  function settlement(year, { userId = null, onlySent = false } = {}) {
    const periods = yearPeriods(year, { onlySent });
    const warnings = [];
    const people = new Map();
    const nptByMonth = new Map(); // uid → Map(month → số NPT lớn nhất trong tháng)
    for (const p of periods) {
      const def = svc.defOf(p);
      const codes = Object.fromEntries(['gross', 'taxable', 'insurance', 'tax', 'npt', 'net', 'family'].map((r) => [r, svc.roleCode(def, r)]));
      if (!codes.taxable && !onlySent) warnings.push(`Kỳ "${p.name}" không có cột vai trò "Thu nhập chịu thuế" nên không cộng vào thu nhập chịu thuế`);
      const rows = userId
        ? db.all('SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, userId)
        : db.all('SELECT * FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id);
      for (const raw of rows) {
        const row = svc.rowOut(raw);
        if (!people.has(row.user_id)) {
          people.set(row.user_id, {
            user_id: row.user_id, username: row.username, full_name: row.full_name, department_name: row.department_name,
            periods: 0, months: new Set(), gross: 0, taxable: 0, insurance: 0, withheld: 0, net: 0, detail: [],
          });
        }
        const a = people.get(row.user_id);
        a.periods++;
        if ((p.kind || 'monthly') === 'monthly') a.months.add(p.month);
        const v = (role) => { const c = codes[role]; if (!c) return null; const x = svc.valueOf(def, row, c); return typeof x === 'number' ? x : null; };
        const item = { period_id: p.id, name: p.name, month: p.month, kind: p.kind || 'monthly', status: p.status,
          gross: v('gross'), taxable: v('taxable'), insurance: v('insurance'), tax: v('tax'), net: v('net'), npt: v('npt') };
        a.detail.push(item);
        a.gross = add(a.gross, item.gross);
        a.taxable = add(a.taxable, item.taxable);
        a.insurance = add(a.insurance, item.insurance);
        a.withheld = add(a.withheld, item.tax);
        a.net = add(a.net, item.net);
        if (item.npt !== null && (p.kind || 'monthly') === 'monthly') {
          if (!nptByMonth.has(row.user_id)) nptByMonth.set(row.user_id, new Map());
          const mm = nptByMonth.get(row.user_id);
          mm.set(p.month, Math.max(mm.get(p.month) || 0, item.npt));
        }
      }
    }
    const res = svc.config.resolve(`${year}-12-31`);
    const gtSelf = Number(res.values.giam_tru_ban_than) || 0;
    const gtNpt = Number(res.values.giam_tru_npt) || 0;
    const brackets = res.tax ? annualBrackets(res.tax.brackets) : null;
    const exemptMax = Number(res.values.mien_thue_qtt) || 0;
    const uids = [...people.keys()];
    const depMonths = dependentMonths(year, uids);
    const auth = new Map(db.all(`SELECT user_id, authorized, authorized_by, authorized_at, self_registered FROM pr_tax_settlements WHERE year = ?`, year).map((x) => [x.user_id, x]));
    const out = [];
    for (const a of people.values()) {
      let nptMonths = 0;
      let nptCount = 0;
      if (depMonths) { const d = depMonths.get(a.user_id); nptMonths = d ? d.months : 0; nptCount = d ? d.count : 0; }
      else {
        const mm = nptByMonth.get(a.user_id);
        if (mm) { for (const n of mm.values()) nptMonths += n; nptCount = Math.max(0, ...mm.values()); }
      }
      const family = gtSelf * 12 + gtNpt * nptMonths;
      const assessable = Math.max(0, r0(a.taxable - a.insurance - family));
      const due = brackets ? r0(F.progressiveTax(assessable, brackets)) : 0;
      const diff = r0(due - a.withheld);
      const au = auth.get(a.user_id);
      out.push({
        user_id: a.user_id, username: a.username, full_name: a.full_name, department_name: a.department_name,
        periods: a.periods, months: a.months.size, gross: r0(a.gross), net: r0(a.net),
        taxable: r0(a.taxable), npt_count: nptCount, npt_months: nptMonths, family: r0(family), insurance: r0(a.insurance),
        assessable, tax_due: due, withheld: r0(a.withheld),
        payable: diff > 0 ? diff : 0, refund: diff < 0 ? -diff : 0, exempt_small: diff > 0 && diff <= exemptMax,
        authorized: au ? !!au.authorized : false, self_registered: au ? !!au.self_registered : false,
        detail: a.detail,
      });
    }
    out.sort((x, y) => String(x.full_name).localeCompare(String(y.full_name), 'vi'));
    const totals = { count: out.length };
    for (const k of ['gross', 'taxable', 'family', 'insurance', 'assessable', 'tax_due', 'withheld', 'payable', 'refund', 'npt_count']) totals[k] = out.reduce((s, x) => s + (x[k] || 0), 0);
    totals.authorized = out.filter((x) => x.authorized).length;
    return {
      year, periods: periods.map((p) => ({ id: p.id, name: p.name, month: p.month, status: p.status, kind: p.kind || 'monthly' })),
      rows: out, totals, warnings: [...new Set(warnings)],
      tax: res.tax ? { from: res.tax.from, basis: res.tax.basis, brackets: res.tax.brackets } : null,
      gt: { self: gtSelf, npt: gtNpt, self_basis: res.basis.giam_tru_ban_than, npt_basis: res.basis.giam_tru_npt },
      exempt_max: exemptMax, dependents_source: depMonths ? 'hrm' : 'periods',
    };
  }

  /** Ghi nhận ủy quyền quyết toán của một người trong năm. */
  function setAuthorization(year, userId, authorized, { by, self = false }) {
    const t = require('../../core/http').now();
    const ex = db.get('SELECT id FROM pr_tax_settlements WHERE year = ? AND user_id = ?', year, userId);
    if (ex) db.run('UPDATE pr_tax_settlements SET authorized = ?, authorized_by = ?, authorized_at = ?, self_registered = ?, updated_at = ? WHERE id = ?', authorized ? 1 : 0, by, t, self ? 1 : 0, t, ex.id);
    else db.run(`INSERT INTO pr_tax_settlements (year, user_id, authorized, authorized_by, authorized_at, self_registered, created_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, year, userId, authorized ? 1 : 0, by, t, self ? 1 : 0, by, t, t);
  }

  return { settlement, setAuthorization, yearPeriods };
}

/** Cột Excel theo phụ lục 05-1/BK-QTT-TNCN (Phụ lục I Thông tư 89/2026/TT-BTC, thay Thông tư 80/2021/TT-BTC). */
const BK05_COLUMNS = [
  { label: '[06] STT', key: 'stt', width: 6 },
  { label: '[07] Họ và tên', key: 'full_name', type: 'text', width: 28 },
  { label: '[08] Mã số thuế', key: 'tax_code', type: 'text', width: 16 },
  { label: '[09] Số CCCD/Hộ chiếu (khi chưa có MST)', key: 'id_number', type: 'text', width: 18 },
  { label: '[10] Cá nhân ủy quyền quyết toán thay', key: 'auth_mark', type: 'text', width: 12 },
  { label: '[11] Cá nhân nước ngoài ủy quyền quyết toán dưới 12 tháng', key: 'blank', type: 'text', width: 12 },
  { label: '[12] Tổng thu nhập chịu thuế', key: 'taxable', type: 'number', width: 16 },
  { label: '[13] TNCT tại tổ chức trước khi điều chuyển', key: 'blank', width: 12 },
  { label: '[14] TNCT được miễn theo Hiệp định', key: 'blank', width: 12 },
  { label: '[15] TNCT được miễn theo hợp đồng dầu khí', key: 'blank', width: 12 },
  { label: '[16] Số lượng người phụ thuộc', key: 'npt_count', type: 'number', width: 10 },
  { label: '[17] Tổng số tiền giảm trừ gia cảnh', key: 'family', type: 'number', width: 16 },
  { label: '[18] Từ thiện, nhân đạo, khuyến học', key: 'zero', type: 'number', width: 12 },
  { label: '[19] Bảo hiểm được trừ', key: 'insurance', type: 'number', width: 14 },
  { label: '[20] Quỹ hưu trí tự nguyện được trừ', key: 'zero', type: 'number', width: 12 },
  { label: '[21] Thu nhập tính thuế', key: 'assessable', type: 'number', width: 16 },
  { label: '[22] Số thuế TNCN đã khấu trừ', key: 'withheld', type: 'number', width: 14 },
  { label: '[23] Số thuế đã khấu trừ tại tổ chức trước khi điều chuyển', key: 'blank', width: 12 },
  { label: '[24] Tổng số thuế phải nộp', key: 'q_due', type: 'number', width: 14 },
  { label: '[25] Số thuế đã nộp thừa', key: 'q_refund', type: 'number', width: 14 },
  { label: '[26] Số thuế còn phải nộp', key: 'q_payable', type: 'number', width: 14 },
  { label: '[27] Cá nhân có số thuế được miễn', key: 'q_exempt', type: 'text', width: 12 },
];

module.exports = { makeTax, BK05_COLUMNS };
