// Bảng dữ liệu cho người dùng tự đặt cột, nên đây là đường rò dữ liệu cá nhân dễ nhất.
// Đây là lời NHẮC khi đang gõ, không chặn lưu: quyết định vẫn là của người quản lý bảng.
const PATTERNS = [
  ['căn cước công dân', /\b(cccd|cmnd|cmt|can cuoc|chung minh (nhan dan|thu)|dinh danh ca nhan|ho chieu|passport)\b/],
  ['số tài khoản ngân hàng', /\b(so tai khoan|stk|tai khoan ngan hang|so the ngan hang)\b/],
  ['số điện thoại', /\b(so dien thoai|sdt|dien thoai|di dong)\b/],
  ['thông tin người dân', /\b(nguoi dan|cong dan|ho dan|chu ho|ho khau|thuong tru|tam tru|ho ten dan|dia chi nha)\b/],
  ['thông tin cá nhân nhạy cảm', /\b(ngay sinh|nam sinh|dan toc|ton giao|benh|suc khoe|thu nhap|ma so thue ca nhan|bhxh|bao hiem xa hoi)\b/]
];

const plain = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

/** Trả về danh sách loại dữ liệu cá nhân mà đoạn chữ có vẻ đang nói tới. */
export function piiHits(...texts) {
  const t = plain(texts.flat().join(' | '));
  return PATTERNS.filter(([, re]) => re.test(t)).map(([label]) => label);
}
