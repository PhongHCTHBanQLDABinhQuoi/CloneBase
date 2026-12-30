'use strict';
/**
 * Cấp liên kết đặt mật khẩu cho tài khoản 'admin' chưa từng đăng nhập, rồi thoát.
 * Cách dùng: node server/lien-ket-admin.js <địa chỉ, ví dụ http://localhost:8080>
 */
const fs = require('fs');
const config = require('./config');
const { Database } = require('./core/db');
const { capLienKetAdmin, GIO_LIEN_KET } = require('./core/mat-khau-admin');

const goc = String(process.argv[2] || '').replace(/\/+$/, '');
if (!/^https?:\/\/\S+$/.test(goc)) {
  console.error('Cách dùng: node server/lien-ket-admin.js <địa chỉ, ví dụ http://localhost:8080>');
  process.exit(2);
}
if (!fs.existsSync(config.dbFile)) {
  console.error(`Chưa có CSDL tại ${config.dbFile} — chạy máy chủ một lần trước.`);
  process.exit(1);
}
const db = new Database(config.dbFile);
const token = capLienKetAdmin(db);
db.close();
if (!token) {
  console.error('Admin đã đặt mật khẩu hoặc đã đăng nhập — không cấp liên kết nữa.');
  process.exit(1);
}
console.log(`Liên kết đặt mật khẩu cho tài khoản 'admin' (dùng một lần, hạn ${GIO_LIEN_KET} giờ).`);
console.log('Đừng lưu vào tệp hay nhóm chat:');
console.log(`${goc}/#/reset-password?token=${token}`);
