// Tiện ích dùng chung của phân hệ Tiền lương (payroll).
// LƯU Ý PII: không ghi số liệu lương ra console / localStorage / URL / toast.

export const PERIOD_STATUS = {
  draft: ['Nháp', 'todo'],
  pending: ['Chờ duyệt', 'review'],
  approved: ['Đã duyệt', 'info'],
  sent: ['Đã gửi phiếu', 'done']
};

export const ADVANCE_STATUS = {
  pending: ['Chờ duyệt', 'review'],
  approved: ['Đã duyệt', 'done'],
  rejected: ['Không duyệt', 'danger'],
  cancelled: ['Đã hủy', 'cancelled']
};

export const INQUIRY_STATUS = {
  open: ['Thắc mắc đang chờ trả lời', 'review'],
  answered: ['Thắc mắc đã được trả lời', 'info'],
  closed: ['Thắc mắc đã đóng', 'todo']
};

// Khớp GROUPS / ROLES của backend (payroll/svc.rs).
export const GROUPS = [
  ['info', 'Thông tin'],
  ['income', 'Thu nhập'],
  ['deduction', 'Khấu trừ'],
  ['total', 'Tổng'],
  ['employer', 'Đơn vị đóng (không trừ vào lương)']
];

export const ROLE_LABEL = {
  gross: 'Tổng thu nhập',
  taxable: 'Thu nhập chịu thuế',
  insurance: 'Bảo hiểm bắt buộc người lao động đóng',
  family: 'Giảm trừ gia cảnh',
  npt: 'Số người phụ thuộc',
  assessable: 'Thu nhập tính thuế',
  tax: 'Thuế TNCN đã khấu trừ',
  net: 'Thực lĩnh'
};

export const KIND_LABEL = { money: 'Tiền', coef: 'Hệ số', number: 'Số', text: 'Chữ', rate: 'Tỷ lệ' };

export function statusLabel(map, s) {
  return (map[s] && map[s][0]) || s || '—';
}
export function statusTone(map, s) {
  return (map[s] && map[s][1]) || 'todo';
}
export function groupLabel(grp) {
  const g = GROUPS.find((x) => x[0] === grp);
  return g ? g[1] : grp || 'Khác';
}

export function isBlank(v) {
  return v === null || v === undefined || v === '';
}

const NF = {};
function nf(max) {
  if (!NF[max]) NF[max] = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: max });
  return NF[max];
}

/** Số nguyên kiểu Việt Nam (dấu chấm ngăn nghìn). Vắng mặt/null → "—" (KHÔNG coi là 0). */
export function fmtMoney(v) {
  if (isBlank(v)) return '—';
  const n = Number(v);
  return Number.isFinite(n) ? nf(0).format(n) : String(v);
}

/** Định dạng theo kiểu cột của mẫu bảng lương: money | coef | number | text | rate. */
export function fmtVal(v, kind) {
  if (isBlank(v)) return '—';
  if (kind === 'text') return String(v);
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (kind === 'money') return nf(0).format(n);
  if (kind === 'coef') return nf(3).format(n);
  if (kind === 'rate') return `${nf(3).format(n * 100)}%`;
  return nf(2).format(n);
}

/** Chuỗi đưa vào ô nhập (không dấu ngăn nghìn, dấu phẩy thập phân) — backend tự chuẩn hóa. */
export function editText(v) {
  if (isBlank(v)) return '';
  return typeof v === 'number' ? String(v).replace('.', ',') : String(v);
}

export function isNumKind(kind) {
  return kind !== 'text';
}

export function fmtDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
}
export function fmtDateTime(s) {
  if (!s) return '—';
  const str = String(s).replace('T', ' ');
  const time = str.slice(11, 16);
  return time ? `${fmtDate(str)} ${time}` : fmtDate(str);
}
export function monthLabel(p) {
  if (!p || isBlank(p.month) || isBlank(p.year)) return '—';
  return `${String(p.month).padStart(2, '0')}/${p.year}`;
}
export function ymLabel(ym) {
  if (!ym) return '—';
  const p = String(ym).split('-');
  return p.length >= 2 ? `${p[1]}/${p[0]}` : String(ym);
}

/** Chuẩn hóa lỗi API thành trạng thái hiển thị; 403 → "không đủ quyền". */
export function errInfo(e) {
  const status = e?.status || 0;
  return {
    status,
    forbidden: status === 403,
    notFound: status === 404,
    message: e?.message || 'Lỗi kết nối máy chủ'
  };
}

/** Mở liên kết tải tệp (xlsx/csv). URL chỉ chứa mã kỳ / năm — không chứa tên hay số tiền. */
export function openDownload(path) {
  window.open(`/api/payroll${path}`, '_blank', 'noopener');
}

/** Giá trị một ô theo định nghĩa cột: cột công thức lấy `calc`, cột nhập/nguồn lấy `data`. */
export function cellValue(row, col) {
  if (!row || !col) return null;
  const src = col.formula ? row.calc : row.data;
  return src ? src[col.code] : null;
}

export function yearOptionsFrom(years, withAll = true) {
  const set = Array.from(new Set(years.filter((y) => !isBlank(y)).map(Number))).sort((a, b) => b - a);
  const opts = set.map((y) => ({ label: `Năm ${y}`, value: y }));
  return withAll ? [{ label: 'Mọi năm', value: 'all' }, ...opts] : opts;
}
