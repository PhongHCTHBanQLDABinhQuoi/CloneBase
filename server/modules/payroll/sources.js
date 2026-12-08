'use strict';
/**
 * NGUỒN DỮ LIỆU HỆ THỐNG cho cột / hằng số của bảng lương ("Cột loại Hệ thống").
 *
 *  - hrm.*  : Hồ sơ nhân sự (bảng hrm_profiles: salary_coef, position_allowance, % thâm niên vượt khung, các phụ cấp dạng số)
 *             và số người phụ thuộc đang được giảm trừ trong kỳ (bảng hrm_dependents nếu đã có).
 *  - att.*  : Chấm công — ctx.attendanceService.monthSummary('YYYY-MM'), CHỈ dùng khi bảng công tháng đã duyệt.
 *  - adv.total : tổng tiền ứng lương đã duyệt cần trừ trong kỳ (gắn khoản ứng vào kỳ để không trừ hai lần).
 *  - cfg.*  : tham số cấu hình (lương cơ sở, giảm trừ gia cảnh, tỷ lệ và trần bảo hiểm…) theo ngày áp dụng của kỳ.
 *  - sum:MÃ, src.months : kỳ "Tổng hợp" — cộng cột MÃ của các kỳ nguồn đã duyệt; số kỳ nguồn có tên người đó.
 *
 * Module nguồn chưa có hàm / bảng thì KHÔNG lỗi: cột để trống (giữ giá trị nhập tay nếu có) và có cảnh báo.
 * Không ghi số liệu lương vào cảnh báo (chỉ tên người, tên trường thiếu).
 */

const ATT_FIELDS = [
  ['att.standard_days', 'Ngày công chuẩn của tháng', 'number', (r) => r.standard_days],
  ['att.work_days', 'Ngày công thực tế', 'number', (r) => r.work_days],
  ['att.paid_leave_days', 'Ngày nghỉ có hưởng lương', 'number', (r) => r.paid_leave_days],
  ['att.unpaid_leave_days', 'Ngày nghỉ không hưởng lương', 'number', (r) => r.unpaid_leave_days],
  ['att.ot_normal', 'Giờ làm thêm ngày thường', 'number', (r) => r.ot_hours && r.ot_hours.normal],
  ['att.ot_weekend', 'Giờ làm thêm ngày nghỉ hằng tuần', 'number', (r) => r.ot_hours && r.ot_hours.weekend],
  ['att.ot_holiday', 'Giờ làm thêm ngày lễ, tết', 'number', (r) => r.ot_hours && r.ot_hours.holiday],
  ['att.ot_night', 'Giờ làm thêm ban đêm', 'number', (r) => r.ot_hours && r.ot_hours.night],
  ['att.ot_weighted', 'Giờ làm thêm quy đổi (đã nhân hệ số)', 'number', (r) => r.ot_hours_weighted],
  ['att.late_count', 'Số lần đi muộn', 'number', (r) => r.late_count],
  ['att.late_minutes', 'Số phút đi muộn', 'number', (r) => r.late_minutes],
];
const ATT_BY_KEY = Object.fromEntries(ATT_FIELDS.map((a) => [a[0], a]));

const TNVK_CANDIDATES = ['seniority_over_frame_pct', 'over_frame_pct', 'over_frame_seniority', 'tnvk_pct', 'tnvk_percent', 'tnvk', 'vuot_khung_pct', 'tham_nien_vuot_khung', 'beyond_frame_pct', 'extra_seniority_pct', 'seniority_pct'];
const TNVK_RE = /vuot_?khung|tnvk|over_?frame|beyond_?frame/;
const ALLOW_RE = /allowance|phu_?cap|^pc_|_coef$|he_?so/;

const SOURCE_RE = /^(hrm\.[a-z][a-z0-9_]{0,40}|att\.[a-z_]{2,30}|adv\.total|cfg\.[a-z_]{2,40}|sum:[A-Z_][A-Z0-9_]{0,29}|src\.months)$/;

const pad2 = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function makeSources(ctx, cfg) {
  const { db } = ctx;

  const tableExists = (name) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);
  /** Tên cột của bảng (tên bảng là hằng số trong mã, không lấy từ người dùng). */
  const tableCols = (name) => (tableExists(name) ? db.all(`PRAGMA table_info(${name})`).map((c) => ({ name: c.name, type: String(c.type || '').toUpperCase() })) : []);
  const hrmFields = () => (ctx.hrmService && Array.isArray(ctx.hrmService.FIELDS) ? ctx.hrmService.FIELDS : []);

  /** Trường % thâm niên vượt khung trong hồ sơ (nếu nhóm Hồ sơ đã bổ sung). */
  function tnvkColumn(cols = tableCols('hrm_profiles')) {
    const names = new Set(cols.map((c) => c.name));
    const byLabel = hrmFields().find((f) => /vượt khung/i.test(f.label || '') && names.has(f.key));
    if (byLabel) return byLabel.key;
    const cand = TNVK_CANDIDATES.find((k) => names.has(k));
    if (cand) return cand;
    const re = cols.find((c) => TNVK_RE.test(c.name));
    return re ? re.name : null;
  }

  /** Danh mục nguồn (cho giao diện soạn mẫu). */
  function catalog() {
    const cols = tableCols('hrm_profiles');
    const colNames = new Set(cols.map((c) => c.name));
    const fields = hrmFields();
    const labelOf = (key) => (fields.find((f) => f.key === key) || {}).label || key;
    const hrm = [];
    const hasProfiles = cols.length > 0;
    hrm.push({ key: 'hrm.salary_coef', label: 'Hệ số lương', kind: 'coef', available: colNames.has('salary_coef') });
    hrm.push({ key: 'hrm.position_allowance', label: 'Hệ số phụ cấp chức vụ', kind: 'coef', available: colNames.has('position_allowance') });
    const tn = tnvkColumn(cols);
    hrm.push({ key: 'hrm.tnvk', label: 'Phần trăm thâm niên vượt khung (%)', kind: 'number', available: !!tn, note: tn ? `Trường hồ sơ: ${labelOf(tn)}` : 'Hồ sơ nhân sự chưa có trường này; cột để nhập tay cho đến khi được bổ sung' });
    hrm.push({ key: 'hrm.salary_step', label: 'Bậc lương', kind: 'number', available: colNames.has('salary_step') });
    const skip = new Set(['salary_coef', 'position_allowance', 'salary_step', tn].filter(Boolean));
    const extra = new Map();
    for (const f of fields) {
      if (skip.has(f.key) || !colNames.has(f.key)) continue;
      if (!['number', 'int'].includes(f.type)) continue;
      if (!/phụ cấp|hệ số/i.test(f.label || '') && !ALLOW_RE.test(f.key)) continue;
      extra.set(f.key, f.label || f.key);
    }
    for (const c of cols) {
      if (skip.has(c.name) || extra.has(c.name)) continue;
      if (!/REAL|INT|NUM|DOUBLE|FLOAT/.test(c.type)) continue;
      if (!ALLOW_RE.test(c.name) || /months|step|date/.test(c.name)) continue;
      extra.set(c.name, labelOf(c.name));
    }
    for (const [k, l] of extra) hrm.push({ key: `hrm.${k}`, label: l, kind: 'number', available: true });
    const depOk = tableExists('hrm_dependents');
    hrm.push({ key: 'hrm.dependents', label: 'Số người phụ thuộc đang được giảm trừ trong kỳ', kind: 'number', available: depOk, note: depOk ? null : 'Chưa có bảng người phụ thuộc trong Hồ sơ nhân sự' });
    if (!hasProfiles) hrm.forEach((h) => { if (h.key !== 'hrm.dependents') h.available = false; });

    const attOk = !!(ctx.attendanceService && typeof ctx.attendanceService.monthSummary === 'function');
    const att = ATT_FIELDS.map(([key, label, kind]) => ({ key, label, kind, available: attOk, note: attOk ? 'Chỉ lấy khi bảng công tháng đã duyệt' : 'Module Chấm công chưa cung cấp dữ liệu tổng hợp tháng' }));
    const cfgItems = cfg.ITEMS.map((it) => ({ key: `cfg.${it.key}`, label: it.name, kind: it.kind === 'rate' ? 'number' : it.kind === 'money' ? 'money' : 'number', available: true }));
    return [
      { key: 'hrm', label: 'Hồ sơ nhân sự', items: hrm },
      { key: 'att', label: 'Chấm công', items: att },
      { key: 'adv', label: 'Ứng lương', items: [{ key: 'adv.total', label: 'Tổng tiền ứng lương đã duyệt cần trừ trong kỳ', kind: 'money', available: true }] },
      { key: 'cfg', label: 'Tham số cấu hình (lương cơ sở, giảm trừ, bảo hiểm)', items: cfgItems },
      { key: 'sum', label: 'Kỳ tổng hợp', items: [
        { key: 'sum:', label: 'Cộng một cột của các kỳ nguồn (nhập mã cột)', kind: 'money', available: true, pattern: true },
        { key: 'src.months', label: 'Số kỳ nguồn có tên người này', kind: 'number', available: true },
      ] },
    ];
  }

  /** Nhãn hiển thị của một nguồn. */
  function labelOf(source) {
    if (!source) return '';
    if (source.startsWith('sum:')) return `Cộng cột ${source.slice(4)} của các kỳ nguồn`;
    for (const g of catalog()) {
      const it = g.items.find((x) => x.key === source);
      if (it) return `${g.label}: ${it.label}`;
    }
    if (source.startsWith('hrm.')) return `Hồ sơ nhân sự: trường ${source.slice(4)}`;
    return source;
  }

  /** Kiểm tra mã nguồn khi lưu mẫu. forConstant: hằng số chỉ nhận cfg.* */
  function validSource(source, { forConstant = false } = {}) {
    if (!source) return true;
    if (!SOURCE_RE.test(source)) return false;
    if (forConstant) return source.startsWith('cfg.') && !!cfg.ITEM_BY_KEY[source.slice(4)];
    if (source.startsWith('cfg.')) return !!cfg.ITEM_BY_KEY[source.slice(4)];
    if (source.startsWith('att.')) return !!ATT_BY_KEY[source];
    return true;
  }

  // ------------------------------------------------------------------------------------ Thu thập dữ liệu cho kỳ
  /**
   * Lấy dữ liệu nguồn cho kỳ lương p (định nghĩa def, các dòng rows [{user_id, full_name}]).
   * Trả về { values: Map(uid → {mã: số|null}), rowWarn: Map(uid → {mã: thông báo}), wholeMissing: Set(mã), warnings: [], constants, tax, used }.
   */
  async function collect(p, def, rows) {
    const ym = `${p.year}-${pad2(p.month)}`;
    const start = `${ym}-01`;
    const end = `${ym}-${pad2(lastDay(p.year, p.month))}`;
    const uids = [...new Set(rows.map((r) => r.user_id))];
    const nameOf = new Map(rows.map((r) => [r.user_id, r.full_name]));
    const warnings = [];
    const values = new Map(uids.map((u) => [u, {}]));
    const rowWarn = new Map(uids.map((u) => [u, {}]));
    const wholeMissing = new Set();
    const used = { hrm: false, att: false, adv: false, cfg: false, sum: false };
    const res = cfg.resolve(start);
    const sysCols = def.columns.filter((c) => c.source);
    const set = (uid, code, v) => { const o = values.get(uid); if (o) o[code] = v; };
    const warn = (uid, code, msg) => { const o = rowWarn.get(uid); if (o) o[code] = msg; };

    // Hằng số liên kết cấu hình
    const constants = {};
    for (const c of def.constants) {
      if (!c.source || !c.source.startsWith('cfg.')) continue;
      used.cfg = true;
      const v = res.values[c.source.slice(4)];
      if (v === null || v === undefined) warnings.push(`Tham số "${c.name}" chưa có mức áp dụng cho tháng ${pad2(p.month)}/${p.year}; giữ giá trị cũ`);
      else constants[c.code] = v;
    }

    // ---- Hồ sơ nhân sự
    const hrmCols = sysCols.filter((c) => c.source.startsWith('hrm.') && c.source !== 'hrm.dependents');
    if (hrmCols.length) {
      used.hrm = true;
      const cols = tableCols('hrm_profiles');
      const names = new Set(cols.map((c) => c.name));
      if (!cols.length) {
        warnings.push('Chưa có dữ liệu Hồ sơ nhân sự (bảng hồ sơ chưa tồn tại); các cột lấy từ hồ sơ để nhập tay');
        hrmCols.forEach((c) => wholeMissing.add(c.code));
      } else {
        const tn = tnvkColumn(cols);
        const map = new Map(); // code → tên cột thật
        for (const c of hrmCols) {
          const field = c.source === 'hrm.tnvk' ? tn : c.source.slice(4);
          if (!field || !names.has(field)) {
            warnings.push(`Hồ sơ nhân sự chưa có trường cho cột "${c.name}"; cột này để nhập tay`);
            wholeMissing.add(c.code);
            continue;
          }
          map.set(c.code, field);
        }
        const fieldsSel = [...new Set(map.values())];
        if (fieldsSel.length && uids.length) {
          const prof = new Map();
          for (let i = 0; i < uids.length; i += 400) {
            const chunk = uids.slice(i, i + 400);
            // Tên cột lấy từ PRAGMA (không từ người dùng); giá trị dùng tham số ?
            for (const r of db.all(`SELECT user_id, ${fieldsSel.map((f) => `"${f}"`).join(', ')} FROM hrm_profiles WHERE user_id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) prof.set(r.user_id, r);
          }
          for (const uid of uids) {
            const pr = prof.get(uid);
            for (const [code, field] of map) {
              const v = pr ? num(pr[field]) : null;
              if (v !== null) { set(uid, code, v); continue; }
              // Hệ số lương bắt buộc phải có; phụ cấp, % vượt khung để trống trong hồ sơ hiểu là 0
              if (field === 'salary_coef') { set(uid, code, null); warn(uid, code, pr ? 'Hồ sơ chưa có hệ số lương' : 'Chưa có hồ sơ nhân sự'); }
              else if (pr) set(uid, code, 0);
              // Chưa có hồ sơ: giữ giá trị đang có của các cột phụ cấp (cảnh báo đã nằm ở cột hệ số lương)
            }
          }
        }
      }
    }

    // ---- Người phụ thuộc
    const depCols = sysCols.filter((c) => c.source === 'hrm.dependents');
    if (depCols.length) {
      used.hrm = true;
      const cols = new Set(tableCols('hrm_dependents').map((c) => c.name));
      if (!cols.size || !cols.has('user_id')) {
        warnings.push('Hồ sơ nhân sự chưa có danh sách người phụ thuộc; cột số người phụ thuộc để nhập tay');
        depCols.forEach((c) => wholeMissing.add(c.code));
      } else {
        const where = ['user_id IN (__IDS__)'];
        const params = [];
        if (cols.has('deleted_at')) where.push('deleted_at IS NULL');
        if (cols.has('is_tax_dependent')) where.push('COALESCE(is_tax_dependent, 0) = 1');
        if (cols.has('from_date')) { where.push(`(from_date IS NULL OR from_date = '' OR from_date <= ?)`); params.push(end); }
        if (cols.has('to_date')) { where.push(`(to_date IS NULL OR to_date = '' OR to_date >= ?)`); params.push(start); }
        const counts = new Map();
        for (let i = 0; i < uids.length; i += 400) {
          const chunk = uids.slice(i, i + 400);
          const sql = `SELECT user_id, COUNT(*) AS n FROM hrm_dependents WHERE ${where.join(' AND ').replace('__IDS__', chunk.map(() => '?').join(','))} GROUP BY user_id`;
          for (const r of db.all(sql, ...chunk, ...params)) counts.set(r.user_id, r.n);
        }
        for (const uid of uids) for (const c of depCols) set(uid, c.code, counts.get(uid) || 0);
      }
    }

    // ---- Chấm công
    const attCols = sysCols.filter((c) => c.source.startsWith('att.'));
    if (attCols.length) {
      used.att = true;
      const svc = ctx.attendanceService;
      const fn = svc && typeof svc.monthSummary === 'function' ? svc.monthSummary : null;
      const giveUp = (msg) => { warnings.push(msg); attCols.forEach((c) => wholeMissing.add(c.code)); };
      if (!fn) giveUp('Module Chấm công chưa cung cấp dữ liệu tổng hợp tháng; các cột chấm công để nhập tay');
      else {
        let sum = null;
        try { sum = await Promise.resolve(fn.call(svc, ym)); } catch (e) { sum = null; giveUp(`Không lấy được dữ liệu chấm công tháng ${pad2(p.month)}/${p.year} (${String(e && e.message || e).slice(0, 120)})`); }
        if (sum && !wholeMissing.has(attCols[0].code)) {
          if (sum.status !== 'approved') {
            giveUp(`Bảng chấm công tháng ${pad2(p.month)}/${p.year} chưa được duyệt${sum.status ? ` (trạng thái: ${String(sum.status).slice(0, 30)})` : ''}; chưa lấy dữ liệu chấm công`);
          } else if (!Array.isArray(sum.rows)) {
            giveUp(`Dữ liệu chấm công tháng ${pad2(p.month)}/${p.year} không đúng định dạng`);
          } else {
            const byUser = new Map(sum.rows.map((r) => [Number(r.user_id), r]));
            for (const uid of uids) {
              const r = byUser.get(uid);
              for (const c of attCols) {
                if (!r) { set(uid, c.code, null); warn(uid, c.code, 'Không có trong bảng chấm công tháng'); continue; }
                const v = num(ATT_BY_KEY[c.source][3](r));
                set(uid, c.code, v === null ? 0 : v);
              }
            }
          }
        } else if (!sum && fn && !wholeMissing.has(attCols[0].code)) giveUp(`Chưa có dữ liệu chấm công tháng ${pad2(p.month)}/${p.year}`);
      }
    }

    // ---- Ứng lương
    const advCols = sysCols.filter((c) => c.source === 'adv.total');
    let advClaim = null;
    if (advCols.length) {
      used.adv = true;
      const eligible = db.all(`SELECT a.id, a.user_id, a.amount FROM pr_advances a
                               WHERE a.deleted_at IS NULL AND a.status = 'approved' AND (a.deduct_ym IS NULL OR a.deduct_ym <= ?)
                                 AND (a.deducted_period_id IS NULL OR a.deducted_period_id = ?
                                      OR NOT EXISTS (SELECT 1 FROM pr_periods x WHERE x.id = a.deducted_period_id AND x.deleted_at IS NULL))`, ym, p.id)
        .filter((a) => values.has(a.user_id));
      const totals = new Map();
      for (const a of eligible) totals.set(a.user_id, (totals.get(a.user_id) || 0) + Number(a.amount || 0));
      for (const uid of uids) for (const c of advCols) set(uid, c.code, totals.get(uid) || 0);
      advClaim = eligible.map((a) => a.id);
    }

    // ---- Tham số cấu hình dùng làm cột
    for (const c of sysCols.filter((x) => x.source.startsWith('cfg.'))) {
      used.cfg = true;
      const v = res.values[c.source.slice(4)];
      if (v === null || v === undefined) { warnings.push(`Tham số cho cột "${c.name}" chưa có mức áp dụng`); wholeMissing.add(c.code); continue; }
      for (const uid of uids) set(uid, c.code, v);
    }

    // ---- Kỳ tổng hợp
    const sumCols = sysCols.filter((c) => c.source.startsWith('sum:') || c.source === 'src.months');
    if (sumCols.length) {
      used.sum = true;
      let ids = [];
      try { ids = JSON.parse(p.sources_json || '[]'); } catch { ids = []; }
      ids = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
      if (!ids.length) { warnings.push('Kỳ tổng hợp chưa chọn kỳ nguồn'); sumCols.forEach((c) => wholeMissing.add(c.code)); }
      const acc = new Map(uids.map((u) => [u, { months: 0, sums: {} }]));
      for (const sid of ids) {
        const sp = db.get('SELECT * FROM pr_periods WHERE id = ? AND deleted_at IS NULL', sid);
        if (!sp) { warnings.push(`Kỳ nguồn #${sid} không còn tồn tại`); continue; }
        if (!['approved', 'sent'].includes(sp.status)) { warnings.push(`Kỳ nguồn "${sp.name}" chưa được duyệt nên không được cộng`); continue; }
        let sdef = {};
        try { sdef = JSON.parse(sp.def_json || '{}'); } catch { sdef = {}; }
        const scols = Array.isArray(sdef.columns) ? sdef.columns : [];
        for (const c of sumCols.filter((x) => x.source.startsWith('sum:'))) {
          if (!scols.some((x) => x.code === c.source.slice(4))) warnings.push(`Kỳ nguồn "${sp.name}" không có cột ${c.source.slice(4)}`);
        }
        for (const r of db.all('SELECT user_id, data, calc FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', sp.id)) {
          const a = acc.get(r.user_id);
          if (!a) continue;
          a.months++;
          let data = {}; let calc = {};
          try { data = JSON.parse(r.data || '{}'); } catch { data = {}; }
          try { calc = JSON.parse(r.calc || '{}'); } catch { calc = {}; }
          for (const c of sumCols.filter((x) => x.source.startsWith('sum:'))) {
            const code = c.source.slice(4);
            const sc = scols.find((x) => x.code === code);
            if (!sc) continue;
            const v = num(sc.formula ? calc[code] : data[code]);
            if (v !== null) a.sums[code] = Number(((a.sums[code] || 0) + v).toPrecision(15));
          }
        }
      }
      if (ids.length) {
        for (const uid of uids) {
          const a = acc.get(uid);
          for (const c of sumCols) {
            if (c.source === 'src.months') set(uid, c.code, a.months);
            else set(uid, c.code, a.sums[c.source.slice(4)] || 0);
            if (!a.months) warn(uid, c.code, 'Không có trong kỳ nguồn nào');
          }
        }
      }
    }

    return { values, rowWarn, wholeMissing, warnings: [...new Set(warnings)], constants, tax: res.tax, cfgDate: start, used, advClaim, nameOf };
  }

  return { catalog, labelOf, validSource, collect, tnvkColumn, tableExists, tableCols, ATT_FIELDS };
}

module.exports = { makeSources, SOURCE_RE, ATT_FIELDS };
