'use strict';
/**
 * Mật khẩu admin đầu tiên: KHÔNG ghi ra tệp, không in lúc khởi động, không vào nhật ký.
 * Admin được tạo với mật khẩu ngẫu nhiên bỏ ngay; người vận hành lấy liên kết đặt mật khẩu dùng một lần
 * bằng `node server/lien-ket-admin.js <địa chỉ>`. Cùng quy tắc với cổng Rust (platform-core/bootstrap.rs).
 */
const fs = require('fs');
const path = require('path');
const sec = require('./security');
const { now } = require('./http');

const GIO_LIEN_KET = 24;
/** Giá trị cột băm của tài khoản CHƯA đặt mật khẩu: không đúng định dạng băm nào nên không mật khẩu nào khớp. */
const CHUA_DAT = '!chua-dat';
const TEN_TEP = 'MAT-KHAU-ADMIN-LAN-DAU.txt';
/** Toàn bộ nội dung tệp mà các bản cũ sinh ra (bản Node, bản Rust) — phần đầu và phần đuôi quanh mật khẩu. */
const MAU_TEP = [
  ['Tài khoản: admin\r\nMật khẩu lần đầu: ', '\r\n\r\nĐăng nhập xong hệ thống sẽ yêu cầu đổi mật khẩu. Hãy XÓA tệp này sau khi đổi.\r\n'],
  ['username: admin\npassword: ', '\n\nĐổi mật khẩu NGAY sau khi đăng nhập lần đầu, rồi xoá file này.\n'],
];

/** Vô hiệu mọi mã đặt mật khẩu chưa dùng của một tài khoản. */
function huyLienKet(db, userId) {
  db.run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(new Date()), userId);
}

/** Mã đặt mật khẩu dùng một lần cho ĐÚNG một tài khoản (CSDL chỉ giữ bản băm); mã cũ bị huỷ. */
function capLienKet(db, userId) {
  const token = sec.randomToken(32);
  const t = new Date();
  huyLienKet(db, userId);
  db.run('INSERT INTO password_resets (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
    userId, sec.sha256(token), now(t), now(new Date(t.getTime() + GIO_LIEN_KET * 3600000)));
  return token;
}

/** Mã đặt mật khẩu cho admin CHƯA TỪNG đặt mật khẩu và chưa đăng nhập; mã cũ bị huỷ. `null` nếu không đủ điều kiện. */
function capLienKetAdmin(db) {
  const u = db.get(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
                    WHERE r.code = 'admin' AND u.username = 'admin' AND u.status = 'active' AND u.deleted_at IS NULL
                      AND u.password_changed_at IS NULL AND u.last_login_at IS NULL LIMIT 1`);
  return u ? capLienKet(db, u.id) : null;
}

/** Mật khẩu trong tệp, chỉ khi TOÀN BỘ nội dung đúng mẫu máy sinh (người vận hành sửa thêm gì ⇒ null). */
function matKhauTrongTep(noiDung) {
  for (const [dau, duoi] of MAU_TEP) {
    if (noiDung.length > dau.length + duoi.length && noiDung.startsWith(dau) && noiDung.endsWith(duoi)) {
      const pw = noiDung.slice(dau.length, noiDung.length - duoi.length);
      return /\s/.test(pw) ? null : pw;
    }
  }
  return null;
}

/**
 * Xoá tệp mật khẩu do bản cũ để lại — CHỈ đúng tệp `<dataDir>/MAT-KHAU-ADMIN-LAN-DAU.txt`, và chỉ khi chắc
 * mật khẩu trong tệp đã hết hiệu lực: admin đã tự đặt mật khẩu và mật khẩu trong tệp không còn khớp.
 * Mọi trường hợp còn lại giữ nguyên tệp và cảnh báo.
 * @returns 'khong-co' | 'da-xoa' | 'giu-lai'
 */
function donTepMatKhauCu(db, dataDir, verifyPassword) {
  const f = path.join(dataDir, TEN_TEP);
  try {
    let st;
    try { st = fs.lstatSync(f); } catch (e) { if (e.code === 'ENOENT') return 'khong-co'; throw e; }
    const giu = (lyDo) => { console.warn(`[mật khẩu] Còn tệp ${f} do bản cũ để lại (${lyDo}).`); return 'giu-lai'; };
    if (!st.isFile() || st.size > 1024) return giu('không phải tệp thường của hệ thống; hãy tự kiểm tra');
    const pw = matKhauTrongTep(fs.readFileSync(f, 'utf8'));
    if (pw === null) return giu('nội dung khác mẫu máy sinh, không tự xoá; hãy tự xoá sau khi kiểm tra');
    const u = db.get(`SELECT password_hash FROM users WHERE username = 'admin' AND status = 'active' AND deleted_at IS NULL
                      AND password_changed_at IS NOT NULL AND must_change_password = 0`);
    if (!u) return giu('admin chưa đặt mật khẩu mới; tệp sẽ được xoá sau khi đặt');
    // Chỉ kết luận "không còn khớp" khi bản Node này thật sự kiểm được định dạng băm đang lưu.
    const h = String(u.password_hash || '');
    const kiemDuoc = h.startsWith('scrypt$') || (h.startsWith('$argon2') && typeof require('crypto').argon2Sync === 'function');
    if (!kiemDuoc) return giu('không kiểm được mật khẩu đang lưu; hãy tự xoá');
    if (verifyPassword(pw, h)) return giu('mật khẩu trong tệp VẪN đăng nhập được; hãy đổi mật khẩu admin');
    fs.unlinkSync(f);
    console.log(`[mật khẩu] Đã xoá tệp ${f}: admin đã đặt mật khẩu mới.`);
    return 'da-xoa';
  } catch (e) {
    console.warn(`[mật khẩu] Không dọn được tệp ${f}: ${e.message}`);
    return 'giu-lai';
  }
}

module.exports = { capLienKet, huyLienKet, capLienKetAdmin, donTepMatKhauCu, GIO_LIEN_KET, CHUA_DAT };
