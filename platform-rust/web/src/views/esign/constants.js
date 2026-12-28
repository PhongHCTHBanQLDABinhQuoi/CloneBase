const meta = (map, key) => map[key] || { label: key || '—', tone: 'todo' };

export const DOC_STATUS = {
  pending: { label: 'Chờ ký', tone: 'review' },
  completed: { label: 'Hoàn thành', tone: 'done' },
  rejected: { label: 'Đã từ chối', tone: 'danger' },
  voided: { label: 'Đã vô hiệu', tone: 'cancelled' }
};
export const ROLES = {
  sign: { label: 'Ký', tone: 'accent' },
  initial: { label: 'Ký nháy', tone: 'info' },
  approve: { label: 'Xác nhận', tone: 'doing' },
  number: { label: 'Cấp số, ngày ban hành', tone: 'review' }
};
export const SIGNER_STATUS = {
  waiting: { label: 'Chưa đến lượt', tone: 'todo' },
  pending: { label: 'Đến lượt', tone: 'review' },
  signed: { label: 'Đã ký', tone: 'done' },
  approved: { label: 'Đã xác nhận', tone: 'done' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  skipped: { label: 'Không thực hiện', tone: 'cancelled' }
};
export const SOURCE_GROUPS = { esign: 'Ký điện tử', request: 'Đề xuất', workflow: 'Quy trình', docs: 'Văn bản' };

export const docStatus = (s) => meta(DOC_STATUS, s);
export const roleMeta = (r) => meta(ROLES, r);
export const signerStatus = (s) => meta(SIGNER_STATUS, s);

export const SIGNER_COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4f46e5'];
export const BOX_SIZE = { sign: { w: 0.26, h: 0.085 }, initial: { w: 0.15, h: 0.055 }, number: { w: 0.34, h: 0.026 } };
// Khung tùy chọn của hồ sơ (không thuộc người ký nào), đóng lên bản đã ký khi hoàn thành.
export const MARKS = { qr: { label: 'Mã QR xác minh', w: 0.14, h: 0.1, color: '#5b5b5b' }, date: { label: 'Ngày ký', w: 0.36, h: 0.03, color: '#7a5200' } };
// Bước cấp số có 2 ô theo thứ tự: ô Số rồi ô Ngày ban hành.
export const NUMBER_DATE_BOX = { w: 0.47, h: 0.026 };

export const DISCLAIMER_SHORT = 'Chữ ký điện tử NỘI BỘ (mật khẩu đăng nhập, ảnh chữ ký, dấu thời gian, mã băm SHA-256) — KHÔNG thay thế chữ ký số CA cho văn bản phát hành ra ngoài cơ quan.';

export function versionLabel(v) {
  if (v.kind === 'original') return 'Bản gốc';
  if (v.kind === 'final') return 'Bản cuối (có trang xác nhận)';
  return `Sau khi ${v.user_name || 'người ký'} ${v.role === 'initial' ? 'ký nháy' : 'ký'}`;
}
export const fmtHours = (h) => (h === null || h === undefined ? '—' : `${String(h).replace('.', ',')} giờ`);
