// Tiện ích dùng chung cho phân hệ Dự án đầu tư (ipm): định dạng, nhãn, màu trạng thái, tuỳ chọn biểu mẫu.

/** Nhóm nghìn bằng dấu chấm kiểu Việt Nam. */
function groupThousands(n) {
  const neg = n < 0;
  const digits = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return neg ? `-${digits}` : digits;
}

/** Trường tiền vắng mặt / null (người xem không có quyền tài chính) → null, KHÔNG coi là 0. */
export function moneyOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** "8.800.000.000 đ"; thiếu dữ liệu → "—". */
export function fmtMoney(v, unit = true) {
  const n = moneyOrNull(v);
  if (n === null) return '—';
  return unit ? `${groupThousands(n)} đ` : groupThousands(n);
}

/** Số tiền trên một bản ghi: máy chủ che (`values_hidden`) → nói rõ, không hiện "0" hay "—". */
export function money(v, rec) {
  return rec && rec.values_hidden ? 'Không có quyền xem' : fmtMoney(v);
}

/** Dạng rút gọn cho ô thống kê: "4,08 tỷ đ", "350 triệu đ". */
export function fmtMoneyShort(v) {
  const n = moneyOrNull(v);
  if (n === null) return '—';
  const abs = Math.abs(n);
  const dec = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
  if (abs >= 1e9) return `${dec(n / 1e9)} tỷ đ`;
  if (abs >= 1e6) return `${dec(n / 1e6)} triệu đ`;
  return `${groupThousands(n)} đ`;
}

export function fmtPct(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${String(Math.round(n * 10) / 10).replace('.', ',')}%`;
}

export function fmtDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
}

/** "Số, ngày" cho quyết định / văn bản. */
export function docRef(no, date) {
  if (!no && !date) return '—';
  if (no && date) return `${no}, ngày ${fmtDate(date)}`;
  return no || fmtDate(date);
}

export function clampPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

// ── Nhãn mặc định (dùng khi meta chưa tải; khi có meta thì lấy nhãn từ máy chủ) ──
export const LABELS = {
  phases: { prepare: 'Chuẩn bị dự án', execute: 'Thực hiện dự án', close: 'Kết thúc xây dựng' },
  statuses: { active: 'Đang triển khai', paused: 'Tạm dừng', done: 'Hoàn thành', cancelled: 'Dừng thực hiện' },
  package_status: { planned: 'Trong kế hoạch', selecting: 'Đang lựa chọn nhà thầu', awarded: 'Đã có kết quả', cancelled: 'Hủy, không thực hiện' },
  contract_status: { active: 'Đang thực hiện', accepted: 'Đã nghiệm thu hoàn thành', liquidated: 'Đã thanh lý', terminated: 'Chấm dứt' },
  legal_status: { todo: 'Chưa thực hiện', doing: 'Đang thực hiện', done: 'Đã hoàn thành', na: 'Không áp dụng' },
  decision_kinds: { policy: 'Quyết định chủ trương đầu tư', approve: 'Quyết định phê duyệt dự án', adjust: 'Quyết định điều chỉnh dự án' },
  disb_kinds: { advance: 'Tạm ứng', payment: 'Thanh toán khối lượng', other: 'Chi khác (bồi thường, quản lý dự án…)' },
  plan_kinds: { initial: 'Giao đầu năm', adjust: 'Điều chỉnh', supplement: 'Bổ sung' },
  milestone_kinds: { start: 'Khởi công', item: 'Hoàn thành hạng mục', handover: 'Bàn giao đưa vào sử dụng', other: 'Mốc khác' },
  guarantee_kinds: { performance: 'Bảo lãnh thực hiện hợp đồng', advance: 'Bảo lãnh tạm ứng', warranty: 'Bảo lãnh bảo hành' },
  guarantee_status: { active: 'Đang hiệu lực', released: 'Đã giải tỏa, hoàn trả' }
};

// Thứ tự nghiệp vụ (máy chủ trả map đã sắp theo bảng chữ cái nên phải tự giữ thứ tự).
const ORDER = {
  phases: ['prepare', 'execute', 'close'],
  statuses: ['active', 'paused', 'done', 'cancelled'],
  package_status: ['planned', 'selecting', 'awarded', 'cancelled'],
  contract_status: ['active', 'accepted', 'liquidated', 'terminated'],
  legal_status: ['todo', 'doing', 'done', 'na'],
  decision_kinds: ['policy', 'approve', 'adjust'],
  disb_kinds: ['advance', 'payment', 'other'],
  plan_kinds: ['initial', 'adjust', 'supplement'],
  milestone_kinds: ['start', 'item', 'handover', 'other'],
  guarantee_kinds: ['performance', 'advance', 'warranty'],
  guarantee_status: ['active', 'released']
};

/** Tuỳ chọn NSelect từ một bảng mã của meta (`meta.statuses`…), giữ thứ tự nghiệp vụ. */
export function enumOptions(meta, key) {
  const map = { ...(LABELS[key] || {}), ...((meta && meta[key]) || {}) };
  const order = ORDER[key] || [];
  const keys = [...order.filter((k) => k in map), ...Object.keys(map).filter((k) => !order.includes(k))];
  return keys.map((k) => ({ label: map[k], value: k }));
}

export function enumLabel(meta, key, code) {
  if (!code) return '—';
  return (meta && meta[key] && meta[key][code]) || (LABELS[key] && LABELS[key][code]) || code;
}

/** Tuỳ chọn NSelect từ một danh mục sửa được (`meta.catalogs.groups`…): [{code, name}]. */
export function catalogOptions(meta, key) {
  const list = (meta && meta.catalogs && meta.catalogs[key]) || [];
  return list.map((x) => ({ label: x.name, value: x.code }));
}

// ── Màu StatusChip theo trạng thái ──
const TONES = {
  project: { active: 'doing', paused: 'review', done: 'done', cancelled: 'cancelled' },
  phase: { prepare: 'todo', execute: 'accent', close: 'done' },
  package: { planned: 'todo', selecting: 'review', awarded: 'done', cancelled: 'cancelled' },
  contract: { active: 'doing', accepted: 'done', liquidated: 'todo', terminated: 'cancelled' },
  legal: { todo: 'todo', doing: 'doing', done: 'done', na: 'todo' },
  guarantee: { active: 'doing', released: 'todo' },
  rating: { good: 'done', pass: 'doing', fail: 'danger' }
};
export function tone(kind, code) {
  return (TONES[kind] && TONES[kind][code]) || 'todo';
}

/** Thông báo lỗi tử tế: 403 nói rõ là thiếu quyền, còn lại dùng thông điệp máy chủ. */
export function errText(e, fallback = 'Thao tác không thành công') {
  if (e && e.status === 403) return e.message || 'Bạn không đủ quyền thực hiện thao tác này.';
  if (e && e.status === 404) return e.message || 'Không tìm thấy dữ liệu.';
  return (e && e.message) || fallback;
}

export function todayStr(meta) {
  if (meta && meta.today) return meta.today;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Danh sách năm chọn được: năm nay +2 đến −7. */
export function yearChoices(thisYear) {
  return Array.from({ length: 10 }, (_, i) => thisYear + 2 - i).map((y) => ({ label: `Năm ${y}`, value: y }));
}
