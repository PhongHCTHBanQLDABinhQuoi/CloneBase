// Tiện ích dùng chung cho phân hệ Bồi thường – GPMB (định dạng, nhãn, thông báo lỗi).
// Không chứa dữ liệu người dân; không ghi log dữ liệu.

// Trạng thái hồ sơ → tông StatusChip (theo DESIGN.md §5).
export const STATUS_TONE = { open: 'doing', blocked: 'review', done: 'done', stopped: 'todo' };

export function isBlank(v) {
  return v === null || v === undefined || v === '';
}

export function fmtDate(s) {
  if (!s) return '';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
}

export function fmtDateTime(s) {
  if (!s) return '';
  const str = String(s).replace('T', ' ');
  const time = str.slice(11, 16);
  return `${fmtDate(str)}${time ? ` ${time}` : ''}`;
}

export function fmtNum(n, digits = 0) {
  if (isBlank(n) || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: digits });
}

// Số tiền: máy chủ trả null khi người xem không có quyền → hiển thị gạch, không suy đoán.
export function fmtMoney(n) {
  if (isBlank(n)) return '—';
  return `${fmtNum(n)} đ`;
}

export function fmtArea(n) {
  if (isBlank(n)) return '';
  return `${fmtNum(n, 1)} m²`;
}

export function stepLabel(s) {
  if (!s) return '';
  return `${s.no ? `${s.no}. ` : ''}${s.name || ''}`;
}

export function codeOptions(list) {
  return (list || []).map((x) => ({ label: x.name, value: x.code }));
}

export function mapOptions(obj) {
  return Object.entries(obj || {}).map(([value, label]) => ({ label, value }));
}

// Thông báo lỗi cho người dùng: 403 nói rõ là thiếu quyền, còn lại dùng thông báo máy chủ trả về.
export function errText(e, fallback = 'Thao tác thất bại') {
  const msg = (e && e.message) || fallback;
  if (e && e.status === 403) return `Không đủ quyền: ${msg}`;
  return msg;
}

export function todayLocal() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
