// Mã đặt lại mật khẩu đến từ liên kết trong email. Lấy ra NGAY khi nạp trang (trước khi router đọc địa chỉ),
// xóa khỏi thanh địa chỉ và lịch sử, chỉ giữ trong bộ nhớ. Không ghi log, không lưu trữ.
// Giá trị này KHÔNG tin được: máy chủ mới là nơi kiểm mã.
let token = '';

/** Trả true nếu địa chỉ hiện tại là liên kết đặt lại mật khẩu (dạng /ui/reset-password hoặc /ui/#/reset-password). */
export function captureResetToken() {
  const { pathname, search, hash } = window.location;
  let qs;
  if (hash.startsWith('#/reset-password')) qs = hash.split('?')[1] || '';
  else if (/\/reset-password\/?$/.test(pathname)) qs = search.slice(1);
  else return false;
  const raw = new URLSearchParams(qs).get('token') || '';
  if (/^[A-Za-z0-9_-]{1,200}$/.test(raw)) token = raw;
  window.history.replaceState(null, '', `${import.meta.env.BASE_URL}reset-password`);
  return true;
}

/** Đọc một lần rồi quên. */
export function takeResetToken() {
  const t = token;
  token = '';
  return t;
}

captureResetToken();
