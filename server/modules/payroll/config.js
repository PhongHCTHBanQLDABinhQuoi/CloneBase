'use strict';
/**
 * CẤU HÌNH THAM SỐ LƯƠNG – BẢO HIỂM – THUẾ (cấu hình được, có lịch sử theo ngày áp dụng).
 *
 * Lưu tại ctx.settings 'payroll.config' = { items: { khóa: [{ from, value, basis, note }] }, tax: [{ from, brackets, basis, note }], signers }.
 * Chưa lưu thì dùng giá trị mặc định dưới đây. Giá trị một kỳ lương = mức có ngày áp dụng (from) gần nhất ≤ ngày đầu tháng của kỳ.
 *
 * Giá trị mặc định tra cứu ngày 08/12/2026 từ nguồn chính thống (chinhphu.vn, thuvienphapluat.vn, luatvietnam.vn).
 * Phòng HCTH / Kế toán phải xác nhận lại trước khi sử dụng; mọi mức đều sửa được ở thẻ "Cấu hình" của module Lương.
 */
const F = require('./formula');

const M = 1000000;

/** Danh mục tham số. kind: money | rate (tỷ lệ 0–1) | number. */
const ITEMS = [
  { key: 'luong_co_so', name: 'Mức lương cơ sở', kind: 'money', unit: 'đồng/tháng', versions: [
    { from: '2024-07-01', value: 2340000, basis: 'Nghị định 73/2024/NĐ-CP ngày 30/6/2024' },
    { from: '2026-07-01', value: 2530000, basis: 'Nghị định 161/2026/NĐ-CP ngày 15/5/2026 (thay thế Nghị định 73/2024/NĐ-CP), hiệu lực 01/7/2026' },
  ] },
  { key: 'luong_toi_thieu_vung', name: 'Lương tối thiểu vùng I (tháng)', kind: 'money', unit: 'đồng/tháng', versions: [
    { from: '2024-07-01', value: 4960000, basis: 'Nghị định 74/2024/NĐ-CP ngày 30/6/2024' },
    { from: '2026-01-01', value: 5310000, basis: 'Nghị định 293/2025/NĐ-CP ngày 10/11/2025, vùng I (phường Bình Quới, TP.HCM)' },
  ] },
  { key: 'giam_tru_ban_than', name: 'Giảm trừ gia cảnh cho bản thân người nộp thuế', kind: 'money', unit: 'đồng/tháng', versions: [
    { from: '2020-07-01', value: 11 * M, basis: 'Nghị quyết 954/2020/UBTVQH14' },
    { from: '2026-01-01', value: 15.5 * M, basis: 'Nghị quyết 110/2025/UBTVQH15 ngày 17/10/2025, áp dụng từ kỳ tính thuế năm 2026; Luật Thuế TNCN số 109/2025/QH15' },
  ] },
  { key: 'giam_tru_npt', name: 'Giảm trừ gia cảnh cho mỗi người phụ thuộc', kind: 'money', unit: 'đồng/tháng', versions: [
    { from: '2020-07-01', value: 4.4 * M, basis: 'Nghị quyết 954/2020/UBTVQH14' },
    { from: '2026-01-01', value: 6.2 * M, basis: 'Nghị quyết 110/2025/UBTVQH15 ngày 17/10/2025, áp dụng từ kỳ tính thuế năm 2026; Luật Thuế TNCN số 109/2025/QH15' },
  ] },
  { key: 'bhxh_nld', name: 'Tỷ lệ BHXH người lao động đóng', kind: 'rate', versions: [
    { from: '2025-07-01', value: 0.08, basis: 'Luật Bảo hiểm xã hội số 41/2024/QH15 (quỹ hưu trí và tử tuất 8%)' },
  ] },
  { key: 'bhyt_nld', name: 'Tỷ lệ BHYT người lao động đóng', kind: 'rate', versions: [
    { from: '2015-01-01', value: 0.015, basis: 'Luật Bảo hiểm y tế; Nghị định 146/2018/NĐ-CP (1/3 của mức 4,5%)' },
  ] },
  { key: 'bhtn_nld', name: 'Tỷ lệ BHTN người lao động đóng', kind: 'rate', versions: [
    { from: '2026-01-01', value: 0.01, basis: 'Luật Việc làm số 74/2025/QH15 (tối đa 1% tiền lương tháng)' },
  ] },
  { key: 'bhxh_dv', name: 'Tỷ lệ BHXH đơn vị đóng', kind: 'rate', versions: [
    { from: '2025-07-01', value: 0.175, basis: 'Luật BHXH số 41/2024/QH15: hưu trí, tử tuất 14% + ốm đau, thai sản 3%; Nghị định 58/2020/NĐ-CP: tai nạn lao động, bệnh nghề nghiệp 0,5%' },
  ] },
  { key: 'bhyt_dv', name: 'Tỷ lệ BHYT đơn vị đóng', kind: 'rate', versions: [
    { from: '2015-01-01', value: 0.03, basis: 'Luật Bảo hiểm y tế; Nghị định 146/2018/NĐ-CP (2/3 của mức 4,5%)' },
  ] },
  { key: 'bhtn_dv', name: 'Tỷ lệ BHTN đơn vị đóng', kind: 'rate', versions: [
    { from: '2026-01-01', value: 0.01, basis: 'Luật Việc làm số 74/2025/QH15 (tối đa 1% quỹ tiền lương tháng)' },
  ] },
  { key: 'kpcd_dv', name: 'Tỷ lệ kinh phí công đoàn đơn vị đóng', kind: 'rate', versions: [
    { from: '2025-07-01', value: 0.02, basis: 'Luật Công đoàn số 50/2024/QH15 (2% quỹ tiền lương làm căn cứ đóng BHXH)' },
  ] },
  { key: 'tran_bh_he_so', name: 'Trần tiền lương đóng BHXH, BHYT (số lần lương cơ sở)', kind: 'number', unit: 'lần', versions: [
    { from: '2025-07-01', value: 20, basis: 'Luật BHXH số 41/2024/QH15: tối đa 20 lần mức tham chiếu (bằng mức lương cơ sở); Luật BHYT: tối đa 20 lần lương cơ sở' },
  ] },
  { key: 'tran_bhtn_he_so', name: 'Trần tiền lương đóng BHTN (số lần lương cơ sở với người hưởng lương do Nhà nước quy định)', kind: 'number', unit: 'lần', versions: [
    { from: '2026-01-01', value: 20, basis: 'Luật Việc làm số 74/2025/QH15. Người hưởng lương theo chế độ do đơn vị quyết định: tối đa 20 lần lương tối thiểu vùng' },
  ] },
  { key: 'mien_thue_qtt', name: 'Số thuế phải nộp thêm sau quyết toán được miễn (từ mức này trở xuống)', kind: 'money', unit: 'đồng', versions: [
    { from: '2021-01-01', value: 50000, basis: 'Nghị định 126/2020/NĐ-CP (cá nhân có số thuế phải nộp sau quyết toán từ 50.000 đồng trở xuống được miễn); cần xác nhận lại theo văn bản hướng dẫn Luật Thuế TNCN 2025' },
  ] },
];
const ITEM_BY_KEY = Object.fromEntries(ITEMS.map((i) => [i.key, i]));

/** Biểu thuế lũy tiến từng phần (thu nhập tính thuế THÁNG). to = ngưỡng trên của bậc, null = phần vượt. */
const TAX_DEFAULT = [
  {
    from: '2009-01-01',
    basis: 'Luật Thuế TNCN số 04/2007/QH12, sửa đổi bởi Luật số 26/2012/QH13 (biểu 7 bậc)',
    brackets: [
      { to: 5 * M, rate: 0.05 }, { to: 10 * M, rate: 0.10 }, { to: 18 * M, rate: 0.15 }, { to: 32 * M, rate: 0.20 },
      { to: 52 * M, rate: 0.25 }, { to: 80 * M, rate: 0.30 }, { to: null, rate: 0.35 },
    ],
  },
  {
    from: '2026-01-01',
    basis: 'Luật Thuế TNCN số 109/2025/QH15 ngày 10/12/2025 (biểu 5 bậc; hiệu lực 01/7/2026, riêng thu nhập từ tiền lương, tiền công của cá nhân cư trú áp dụng từ kỳ tính thuế năm 2026)',
    brackets: [
      { to: 10 * M, rate: 0.05 }, { to: 30 * M, rate: 0.10 }, { to: 60 * M, rate: 0.20 }, { to: 100 * M, rate: 0.30 }, { to: null, rate: 0.35 },
    ],
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const deep = (x) => JSON.parse(JSON.stringify(x));

function defaults() {
  return {
    items: Object.fromEntries(ITEMS.map((i) => [i.key, deep(i.versions)])),
    tax: deep(TAX_DEFAULT),
    signers: { preparer_title: 'Người lập', accountant_title: 'Kế toán', head_title: 'Thủ trưởng đơn vị', accountant_name: '', head_name: '' },
  };
}

const pickVersion = (versions, date) => {
  const list = (versions || []).filter((v) => v && DATE_RE.test(v.from) && v.from <= date).sort((a, b) => (a.from < b.from ? -1 : 1));
  return list.length ? list[list.length - 1] : null;
};

function makeConfig(ctx) {
  const KEY = 'payroll.config';

  /** Cấu hình đang lưu (hoặc mặc định), luôn đủ khóa. */
  function load() {
    const def = defaults();
    let saved = null;
    try { saved = ctx.settings.get(KEY, null); } catch { saved = null; }
    if (typeof saved === 'string') { try { saved = JSON.parse(saved); } catch { saved = null; } }
    if (!saved || typeof saved !== 'object') return { ...def, customized: false };
    const items = { ...def.items };
    for (const k of Object.keys(ITEM_BY_KEY)) if (saved.items && Array.isArray(saved.items[k])) items[k] = saved.items[k];
    return {
      items,
      tax: Array.isArray(saved.tax) && saved.tax.length ? saved.tax : def.tax,
      signers: { ...def.signers, ...(saved.signers || {}) },
      updated_at: saved.updated_at || null, updated_by: saved.updated_by || null, customized: true,
    };
  }

  /** Giá trị các tham số và biểu thuế áp dụng tại ngày date (YYYY-MM-DD). */
  function resolve(date) {
    const cfg = load();
    const values = {};
    const basis = {};
    for (const it of ITEMS) {
      const v = pickVersion(cfg.items[it.key], date);
      values[it.key] = v ? Number(v.value) : null;
      basis[it.key] = v ? { from: v.from, basis: v.basis || '', note: v.note || '' } : null;
    }
    const t = pickVersion(cfg.tax, date);
    return { date, values, basis, tax: t ? { from: t.from, basis: t.basis || '', brackets: t.brackets } : null };
  }

  /** Kiểm tra & lưu toàn bộ cấu hình gửi lên. Ném lỗi chuỗi nếu sai. */
  function normalize(body) {
    const out = { items: {}, tax: [], signers: {} };
    const items = (body && body.items) || {};
    for (const it of ITEMS) {
      const vs = Array.isArray(items[it.key]) ? items[it.key] : [];
      if (!vs.length) throw new Error(`${it.name}: cần ít nhất một mức`);
      if (vs.length > 30) throw new Error(`${it.name}: tối đa 30 mức`);
      const seen = new Set();
      out.items[it.key] = vs.map((v) => {
        const from = String((v && v.from) || '').slice(0, 10);
        if (!DATE_RE.test(from)) throw new Error(`${it.name}: ngày áp dụng không hợp lệ`);
        if (seen.has(from)) throw new Error(`${it.name}: trùng ngày áp dụng ${from}`);
        seen.add(from);
        const value = Number(v.value);
        if (v.value === null || v.value === '' || !Number.isFinite(value)) throw new Error(`${it.name}: giá trị phải là số`);
        if (value < 0) throw new Error(`${it.name}: giá trị không được âm`);
        if (it.kind === 'rate' && value > 1) throw new Error(`${it.name}: tỷ lệ nhập dạng thập phân (8% = 0,08)`);
        return { from, value, basis: String(v.basis || '').trim().slice(0, 500), note: String(v.note || '').trim().slice(0, 500) };
      }).sort((a, b) => (a.from < b.from ? -1 : 1));
    }
    const tax = Array.isArray(body && body.tax) ? body.tax : [];
    if (!tax.length) throw new Error('Biểu thuế TNCN cần ít nhất một phiên bản');
    if (tax.length > 20) throw new Error('Biểu thuế TNCN tối đa 20 phiên bản');
    const seenT = new Set();
    out.tax = tax.map((t) => {
      const from = String((t && t.from) || '').slice(0, 10);
      if (!DATE_RE.test(from)) throw new Error('Biểu thuế: ngày áp dụng không hợp lệ');
      if (seenT.has(from)) throw new Error(`Biểu thuế: trùng ngày áp dụng ${from}`);
      seenT.add(from);
      const brackets = (Array.isArray(t.brackets) ? t.brackets : []).map((b, i, arr) => ({
        to: i === arr.length - 1 || b.to === null || b.to === '' || b.to === undefined ? null : Number(b.to),
        rate: b.rate === null || b.rate === '' || b.rate === undefined ? null : Number(b.rate),
      }));
      const err = F.checkBrackets(brackets);
      if (err) throw new Error(`Biểu thuế áp dụng từ ${from}: ${err}`);
      return { from, brackets, basis: String(t.basis || '').trim().slice(0, 500), note: String(t.note || '').trim().slice(0, 500) };
    }).sort((a, b) => (a.from < b.from ? -1 : 1));
    const s = (body && body.signers) || {};
    const str = (v, max = 120) => String(v || '').trim().slice(0, max);
    out.signers = {
      preparer_title: str(s.preparer_title) || 'Người lập', accountant_title: str(s.accountant_title) || 'Kế toán',
      head_title: str(s.head_title) || 'Thủ trưởng đơn vị', accountant_name: str(s.accountant_name), head_name: str(s.head_name),
    };
    return out;
  }

  function save(body, userId) {
    const cfg = normalize(body);
    cfg.updated_at = require('../../core/http').now();
    cfg.updated_by = userId || null;
    ctx.settings.set(KEY, cfg, userId);
    return cfg;
  }
  function reset(userId) { ctx.settings.set(KEY, null, userId); }

  return { load, resolve, save, reset, normalize, ITEMS, ITEM_BY_KEY };
}

/** Biểu thuế năm = biểu tháng × 12 (dùng khi quyết toán). */
const annualBrackets = (brackets) => (brackets || []).map((b) => ({ to: b.to === null || b.to === undefined ? null : b.to * 12, rate: b.rate }));

module.exports = { makeConfig, ITEMS, ITEM_BY_KEY, TAX_DEFAULT, defaults, annualBrackets, pickVersion };
