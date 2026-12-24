// Dữ liệu MẪU TỔNG HỢP cho chế độ xem mẫu (?preview=sample) — đúng hình dạng JSON của /api/payroll/*.
// Tên và số tiền đều là giả định (số tròn), KHÔNG phải số liệu của người thật.

const LCS = 2000000;
const NGAY_CHUAN = 22;

const col = (code, name, kind, grp, formula = null, extra = {}) => ({
  code, name, kind, grp, formula, source: null, role: null, show_on_slip: 1, note: null, ...extra
});

const DEF = {
  cfg_date: '2026-11-01',
  columns: [
    col('HSL', 'Hệ số lương', 'coef', 'info'),
    col('NGAY_CONG', 'Ngày công thực tế', 'number', 'info'),
    col('LUONG_HS', 'Lương theo hệ số', 'money', 'income', 'ROUND(HSL * LCS, 0)'),
    col('PC_KHAC', 'Phụ cấp, thu nhập khác', 'money', 'income'),
    col('BH', 'Bảo hiểm bắt buộc', 'money', 'deduction', 'ROUND(LUONG_HS * TL_BH, 0)', { role: 'insurance' }),
    col('TAM_UNG', 'Tạm ứng trong tháng', 'money', 'deduction'),
    col('TONG_THU_NHAP', 'Tổng thu nhập', 'money', 'total', 'LUONG_HS + PC_KHAC', { role: 'gross' }),
    col('TONG_KHAU_TRU', 'Tổng khấu trừ', 'money', 'total', 'BH + TAM_UNG'),
    col('THUC_LINH', 'Thực lĩnh', 'money', 'total', 'TONG_THU_NHAP - TONG_KHAU_TRU', { role: 'net' }),
    col('GHI_CHU', 'Ghi chú', 'text', 'info')
  ],
  constants: [
    { code: 'LCS', name: 'Lương cơ sở (giả định)', value: LCS, source: null, note: 'Giá trị mẫu' },
    { code: 'NGAY_CHUAN', name: 'Số ngày công chuẩn của tháng', value: NGAY_CHUAN, source: null, note: null },
    { code: 'TL_BH', name: 'Tỷ lệ bảo hiểm người lao động đóng', value: 0.1, source: null, note: 'Giá trị mẫu' }
  ],
  tax: null
};

const PEOPLE = [
  { user_id: 901, username: 'mau.a', full_name: 'Nhân sự mẫu A', title: 'Chuyên viên (mẫu)', department_id: 1, department_name: 'Phòng mẫu 1', in: { HSL: 3, NGAY_CONG: 22, PC_KHAC: 500000, TAM_UNG: 0, GHI_CHU: 'Dữ liệu mẫu' } },
  { user_id: 902, username: 'mau.b', full_name: 'Nhân sự mẫu B', title: 'Kế toán (mẫu)', department_id: 1, department_name: 'Phòng mẫu 1', in: { HSL: 2.5, NGAY_CONG: 21, PC_KHAC: 0, TAM_UNG: 1000000 } },
  { user_id: 903, username: 'mau.c', full_name: 'Nhân sự mẫu C', title: 'Kỹ sư (mẫu)', department_id: 2, department_name: 'Phòng mẫu 2', in: { HSL: 4, NGAY_CONG: 22, PC_KHAC: 1000000, TAM_UNG: 0 } },
  { user_id: 0, username: 'demo_preview', full_name: 'Chế độ xem mẫu', title: null, department_id: 2, department_name: 'Phòng mẫu 2', in: { HSL: 3.5, NGAY_CONG: 22, PC_KHAC: 500000, TAM_UNG: 0 } }
];

function calcOf(d) {
  const LUONG_HS = Math.round((d.HSL || 0) * LCS);
  const BH = Math.round(LUONG_HS * 0.1);
  const TONG_THU_NHAP = LUONG_HS + (d.PC_KHAC || 0);
  const TONG_KHAU_TRU = BH + (d.TAM_UNG || 0);
  return { LUONG_HS, BH, TONG_THU_NHAP, TONG_KHAU_TRU, THUC_LINH: TONG_THU_NHAP - TONG_KHAU_TRU };
}

function buildRows(people, withMissing) {
  return people.map((p, i) => {
    const data = { ...p.in };
    const warnings = {};
    if (withMissing && i === 2) {
      delete data.HSL;
      warnings.HSL = 'Chưa có hồ sơ nhân sự (mẫu)';
    }
    return {
      id: 9000 + i, user_id: p.user_id, username: p.username, full_name: p.full_name, title: p.title,
      department_id: p.department_id, department_name: p.department_name,
      data, calc: calcOf(data), errors: {}, warnings
    };
  });
}

function totalsOf(rows) {
  const codes = DEF.columns.filter((c) => c.kind === 'money' || c.kind === 'number');
  const sumInto = (sums, r) => {
    for (const c of codes) {
      const v = c.formula ? r.calc[c.code] : r.data[c.code];
      if (typeof v === 'number') sums[c.code] = (sums[c.code] || 0) + v;
    }
  };
  const all = { count: 0, sums: {} };
  const depts = [];
  for (const r of rows) {
    let d = depts.find((x) => x.department_id === r.department_id);
    if (!d) {
      d = { department_id: r.department_id, department_name: r.department_name, count: 0, sums: {} };
      depts.push(d);
    }
    d.count += 1;
    all.count += 1;
    sumInto(d.sums, r);
    sumInto(all.sums, r);
  }
  return { departments: depts, all };
}

const CAN = {
  draft: { edit: true, submit: true, remove: true, sync: true },
  pending: { withdraw: true, approve: true, return: true },
  approved: { send: true, reopen: true, bank: true },
  sent: { reopen: true, bank: true, acks: true, remind: true }
};
function canOf(status) {
  const base = { edit: false, submit: false, withdraw: false, approve: false, return: false, send: false, reopen: false, remove: false, sync: false, bank: false, acks: false, remind: false };
  return { ...base, ...CAN[status] };
}

const PERIODS = [
  { id: 9003, name: 'Bảng lương tháng 12/2026 (mẫu)', month: 12, year: 2026, status: 'draft', note: 'Dữ liệu mẫu tổng hợp', missing: true },
  { id: 9002, name: 'Bảng lương tháng 11/2026 (mẫu)', month: 11, year: 2026, status: 'pending', note: null },
  { id: 9001, name: 'Bảng lương tháng 10/2026 (mẫu)', month: 10, year: 2026, status: 'sent', note: null }
];

function periodList() {
  return PERIODS.map((p) => ({
    id: p.id, name: p.name, month: p.month, year: p.year, status: p.status, note: p.note,
    template_id: 90, template_name: 'Mẫu bảng lương minh họa (mẫu)', kind: 'monthly',
    created_at: `2026-${String(p.month).padStart(2, '0')}-25 08:00:00`,
    submitted_at: p.status === 'draft' ? null : `2026-${String(p.month).padStart(2, '0')}-26 09:00:00`,
    approved_at: p.status === 'sent' ? '2026-10-27 10:00:00' : null,
    sent_at: p.status === 'sent' ? '2026-10-28 08:30:00' : null,
    created_by_name: 'Người lập mẫu',
    row_count: PEOPLE.length, error_count: 0, missing_count: p.missing ? 1 : 0
  }));
}

function periodDetail(id) {
  const p = PERIODS.find((x) => x.id === id);
  if (!p) return null;
  const rows = buildRows(PEOPLE, !!p.missing);
  const mm = String(p.month).padStart(2, '0');
  const past = p.status !== 'draft';
  return {
    period: {
      id: p.id, name: p.name, month: p.month, year: p.year, status: p.status, note: p.note,
      template_id: 90, template_name: 'Mẫu bảng lương minh họa (mẫu)', kind: 'monthly',
      created_at: `2026-${mm}-25 08:00:00`, created_by_name: 'Người lập mẫu',
      submitted_at: past ? `2026-${mm}-26 09:00:00` : null, submitted_by_name: past ? 'Người lập mẫu' : '',
      approved_at: p.status === 'sent' ? '2026-10-27 10:00:00' : null, approved_by_name: p.status === 'sent' ? 'Lãnh đạo mẫu' : '',
      approve_note: p.status === 'sent' ? 'Đã đối chiếu (mẫu)' : null,
      sent_at: p.status === 'sent' ? '2026-10-28 08:30:00' : null, sent_by_name: p.status === 'sent' ? 'Người lập mẫu' : ''
    },
    def: DEF,
    rows,
    totals: totalsOf(rows),
    roles: { gross: 'TONG_THU_NHAP', taxable: null, insurance: 'BH', family: null, npt: null, assessable: null, tax: null, net: 'THUC_LINH' },
    sources: [],
    sync: null,
    has_sources: false,
    source_labels: {},
    acks: p.status === 'sent' ? { viewed: 3, confirmed: 2 } : null,
    logs: [
      past ? { id: 2, period_id: p.id, user_id: 0, action: 'submit', text: 'trình duyệt bảng lương', created_at: `2026-${mm}-26 09:00:00`, user_name: 'Người lập mẫu' } : null,
      { id: 1, period_id: p.id, user_id: 0, action: 'create', text: 'lập kỳ lương theo mẫu "Mẫu bảng lương minh họa (mẫu)", thêm 4 người', created_at: `2026-${mm}-25 08:00:00`, user_name: 'Người lập mẫu' }
    ].filter(Boolean),
    can: canOf(p.status)
  };
}

function slipOf(pid) {
  const p = PERIODS.find((x) => x.id === pid && x.status === 'sent');
  if (!p) return null;
  const row = buildRows(PEOPLE, false)[3];
  const val = (c) => (c.formula ? row.calc[c.code] : row.data[c.code]) ?? null;
  const labels = { info: 'Thông tin', income: 'Thu nhập', deduction: 'Khấu trừ', total: 'Tổng' };
  const groups = Object.keys(labels)
    .map((g) => ({
      grp: g, label: labels[g],
      items: DEF.columns.filter((c) => c.grp === g).map((c) => ({ code: c.code, name: c.name, kind: c.kind, value: val(c), error: null }))
    }))
    .filter((g) => g.items.length);
  return {
    period: { id: p.id, name: p.name, month: p.month, year: p.year, status: 'sent', sent_at: '2026-10-28 08:30:00', kind: 'monthly' },
    person: { user_id: 0, username: 'demo_preview', full_name: 'Chế độ xem mẫu', title: null, department_name: 'Phòng mẫu 2' },
    groups,
    net: { code: 'THUC_LINH', name: 'Thực lĩnh', value: row.calc.THUC_LINH, words: 'Sáu triệu tám trăm nghìn đồng' },
    org: { name: 'Đơn vị mẫu', parent: 'Cơ quan chủ quản mẫu' },
    ack: { viewed_at: '2026-10-28 09:00:00', confirmed_at: null, confirm_note: null },
    inquiry: null
  };
}

const ADVANCES = [
  { id: 9101, user_id: 901, user_name: 'Nhân sự mẫu A', department_name: 'Phòng mẫu 1', amount: 2000000, reason: 'Đề xuất ứng lương (dữ liệu mẫu)', needed_date: '2026-12-28', status: 'pending', created_at: '2026-12-20 08:00:00', decided_at: null, decided_by_name: null, decision_note: null, deduct_ym: null, deducted_period_id: null, deducted_period_name: null, deducted_period_status: null, can_cancel: false, can_decide: true, can_set_deduct: false },
  { id: 9102, user_id: 0, user_name: 'Chế độ xem mẫu', department_name: 'Phòng mẫu 2', amount: 1000000, reason: 'Việc gia đình (dữ liệu mẫu)', needed_date: null, status: 'approved', created_at: '2026-11-10 08:00:00', decided_at: '2026-11-11 09:00:00', decided_by_name: 'Lãnh đạo mẫu', decision_note: 'Đồng ý (mẫu)', deduct_ym: '2026-12', deducted_period_id: null, deducted_period_name: null, deducted_period_status: null, can_cancel: false, can_decide: false, can_set_deduct: true }
];

function taxSettlement(year) {
  const rows = buildRows(PEOPLE, false).map((r) => {
    const gross = r.calc.TONG_THU_NHAP;
    return {
      user_id: r.user_id, username: r.username, full_name: r.full_name, department_name: r.department_name,
      periods: 1, months: 1, gross, insurance: r.calc.BH, taxable: 0, family: 186000000, assessable: 0, tax_due: 0, withheld: 0,
      payable: 0, refund: 0, net: r.calc.THUC_LINH, npt_count: 0, npt_months: 0, exempt_small: false, authorized: r.user_id === 902, self_registered: false,
      detail: [{ period_id: 9001, name: 'Bảng lương tháng 10/2026 (mẫu)', month: 10, kind: 'monthly', status: 'sent', gross, insurance: r.calc.BH, taxable: null, npt: null, tax: null, net: r.calc.THUC_LINH }]
    };
  });
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  return {
    year, can_edit: true, dependents_source: 'hrm', exempt_max: 50000,
    gt: { self: 15500000, npt: 6200000, self_basis: { from: '2026-01-01', basis: 'Căn cứ mẫu', note: '' }, npt_basis: { from: '2026-01-01', basis: 'Căn cứ mẫu', note: '' } },
    periods: [{ id: 9001, name: 'Bảng lương tháng 10/2026 (mẫu)', month: 10, status: 'sent', kind: 'monthly' }],
    rows,
    tax: { from: '2026-01-01', basis: 'Biểu thuế lũy tiến (mẫu)', brackets: [{ rate: 0.05, to: 10000000 }, { rate: 0.1, to: 30000000 }, { rate: 0.35, to: null }] },
    totals: { count: rows.length, gross: sum('gross'), insurance: sum('insurance'), taxable: 0, family: sum('family'), assessable: 0, tax_due: 0, withheld: 0, payable: 0, refund: 0, npt_count: 0, authorized: 1 },
    warnings: ['Kỳ "Bảng lương tháng 10/2026 (mẫu)" không có cột vai trò "Thu nhập chịu thuế" nên không cộng vào thu nhập chịu thuế']
  };
}

function myIncome(year) {
  const all = taxSettlement(year);
  const me = all.rows[3];
  const { detail, ...row } = me;
  return {
    year, years: [2026], row, detail,
    gt: all.gt, tax: { from: all.tax.from, basis: all.tax.basis }, exempt_max: all.exempt_max,
    authorization: { authorized: false }
  };
}

const CONFIG = {
  can_edit: true, customized: false, updated_at: null, updated_by_name: '',
  items: [
    { key: 'luong_co_so', name: 'Mức lương cơ sở', kind: 'money', unit: 'đồng/tháng', versions: [{ from: '2026-01-01', value: LCS, basis: 'Căn cứ mẫu' }] },
    { key: 'bhxh_nld', name: 'Tỷ lệ BHXH người lao động đóng', kind: 'rate', unit: null, versions: [{ from: '2026-01-01', value: 0.08, basis: 'Căn cứ mẫu' }] },
    { key: 'tran_bh_he_so', name: 'Trần đóng bảo hiểm (số lần lương cơ sở)', kind: 'number', unit: 'lần', versions: [{ from: '2026-01-01', value: 20, basis: 'Căn cứ mẫu' }] }
  ],
  tax: [{ from: '2026-01-01', basis: 'Biểu thuế lũy tiến (mẫu)', brackets: [{ rate: 0.05, to: 10000000 }, { rate: 0.1, to: 30000000 }, { rate: 0.35, to: null }] }],
  signers: { preparer_title: 'Người lập', accountant_title: 'Kế toán', accountant_name: '', head_title: 'Thủ trưởng đơn vị', head_name: '' },
  current: {
    date: '2026-12-24',
    values: { luong_co_so: LCS, bhxh_nld: 0.08, tran_bh_he_so: 20 },
    basis: {
      luong_co_so: { from: '2026-01-01', basis: 'Căn cứ mẫu', note: '' },
      bhxh_nld: { from: '2026-01-01', basis: 'Căn cứ mẫu', note: '' },
      tran_bh_he_so: { from: '2026-01-01', basis: 'Căn cứ mẫu', note: '' }
    },
    tax: { from: '2026-01-01', basis: 'Biểu thuế lũy tiến (mẫu)', brackets: [{ rate: 0.05, to: 10000000 }, { rate: 0.1, to: 30000000 }, { rate: 0.35, to: null }] }
  }
};

const TEMPLATES = [
  { id: 90, name: 'Mẫu bảng lương minh họa (mẫu)', description: 'Mẫu ví dụ: cột nhập tay, cột công thức và hằng số.', column_count: DEF.columns.length, constant_count: DEF.constants.length, period_count: PERIODS.length, created_at: '2026-01-05 08:00:00', updated_at: '2026-01-05 08:00:00' }
];

function templateDetail(id) {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return null;
  return {
    ...t,
    columns: DEF.columns.map((c, i) => ({ ...c, id: 9500 + i, template_id: id, sort_order: i })),
    constants: DEF.constants.map((c, i) => ({ ...c, id: 9600 + i, template_id: id, sort_order: i })),
    errors: [],
    config_values: CONFIG.current.values
  };
}

function acksOf(pid) {
  const rows = PEOPLE.map((p, i) => ({
    user_id: p.user_id, full_name: p.full_name, username: p.username, department_name: p.department_name,
    viewed_at: i < 3 ? '2026-10-28 09:00:00' : null, confirmed_at: i < 2 ? '2026-10-28 09:05:00' : null, confirm_note: null, inquiry_status: null
  }));
  return { status: 'sent', sent_at: '2026-10-28 08:30:00', total: rows.length, viewed: 3, confirmed: 2, rate: 50, rows, last_remind_at: null, period_id: pid };
}

class SampleNotFound extends Error {
  constructor() {
    super('Không tìm thấy (dữ liệu mẫu)');
    this.status = 404;
  }
}

/** Trả dữ liệu mẫu theo đường dẫn tương đối của /api/payroll (bản sao sâu, sửa không ảnh hưởng nguồn). */
export function sampleGet(path) {
  const [p, qs] = String(path).split('?');
  const q = new URLSearchParams(qs || '');
  const year = Number(q.get('year')) || 2026;
  let out;
  let m;
  if (p === '/periods') out = periodList();
  else if ((m = p.match(/^\/periods\/(\d+)$/))) out = periodDetail(Number(m[1]));
  else if ((m = p.match(/^\/periods\/(\d+)\/acks$/))) out = acksOf(Number(m[1]));
  else if ((m = p.match(/^\/periods\/(\d+)\/bank-check$/))) out = { count: PEOPLE.length, skipped: 0, missing: [], sample_content: 'Thanh toan luong (mau)', total: null };
  else if (p === '/slips') out = PERIODS.filter((x) => x.status === 'sent').map((x) => ({ id: x.id, name: x.name, month: x.month, year: x.year, sent_at: '2026-10-28 08:30:00', kind: 'monthly', viewed: 1, viewed_at: '2026-10-28 09:00:00', confirmed_at: null, inquiry_status: null }));
  else if ((m = p.match(/^\/slips\/(\d+)$/))) out = slipOf(Number(m[1]));
  else if (p === '/advances') {
    const scope = q.get('scope') || 'mine';
    out = scope === 'mine' ? ADVANCES.filter((a) => a.user_id === 0) : scope === 'pending' ? ADVANCES.filter((a) => a.status === 'pending') : ADVANCES;
  } else if (p === '/tax/settlement') out = taxSettlement(year);
  else if (p === '/my/income') out = myIncome(year);
  else if (p === '/config') out = CONFIG;
  else if (p === '/templates') out = TEMPLATES;
  else if ((m = p.match(/^\/templates\/(\d+)$/))) out = templateDetail(Number(m[1]));
  if (out === undefined || out === null) throw new SampleNotFound();
  return JSON.parse(JSON.stringify(out));
}
