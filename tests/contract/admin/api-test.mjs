// Hợp đồng API phân hệ admin (tuyến quản trị cốt lõi). Dữ liệu giả, tài khoản do test tự tạo.
import E from '../lib/env.cjs';

const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const admin = await E.rawLogin('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const hr = await E.rawLogin(P.hr.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const staff = await E.rawLogin(P.staff.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const users = async () => (await admin('GET', '/api/admin/users')).data;
const byName = async (n) => (await users()).find((u) => u.username === n);
const adminId = (await byName('admin')).id;

// Phân quyền
ok((await staff('GET', '/api/admin/users')).status === 403, 'nhân viên không xem danh sách tài khoản');
ok((await staff('POST', '/api/admin/users/bulk', { ids: [adminId], action: 'disable' })).status === 403, 'nhân viên không thao tác hàng loạt');
ok((await staff('POST', '/api/admin/users/import', { rows: [] })).status === 403, 'nhân viên không nhập tài khoản');
ok((await staff('GET', '/api/admin/audit')).status === 403, 'nhân viên không xem nhật ký');

// Phòng ban, chức danh
let r = await admin('POST', '/api/admin/departments', { name: 'Tổ thử hợp đồng', code: 'THD', kind: 'team' });
ok(r.status === 200 && r.data.id, 'tạo phòng ban', r.data);
const d1 = r.data.id;
const d2 = (await admin('POST', '/api/admin/departments', { name: 'Tổ con', parent_id: d1 })).data.id;
ok((await admin('PUT', `/api/admin/departments/${d1}`, { parent_id: d2 })).status === 400, 'chặn vòng lặp phòng ban');
ok((await admin('DELETE', `/api/admin/departments/${d1}`)).status === 400, 'còn đơn vị trực thuộc: 400');
ok((await admin('DELETE', `/api/admin/departments/${d2}`)).status === 200, 'xóa phòng con');
ok((await admin('POST', '/api/admin/positions', { name: 'CD', level: 99 })).status === 400, 'cấp chức danh ngoài 1..9');
const pos = (await admin('POST', '/api/admin/positions', { name: 'Chức danh thử', code: 'CDT', level: 3 })).data.id;
ok(pos > 0, 'tạo chức danh');

// Nhập tài khoản
r = await admin('POST', '/api/admin/users/import', { rows: [
  { username: 'hd.mot', full_name: 'Người Thử Một', department: 'THD', position: 'CDT', manager: 'hd.hai' },
  { username: 'hd.hai', full_name: 'Người Thử Hai' },
  { username: 'hd.ba', full_name: 'Người Thử Ba', department: 'KHONGCO' },
  { username: 'x', full_name: 'Sai tên' },
] });
ok(r.status === 200 && r.data.created === 2 && r.data.managers === 1 && r.data.errors.length === 2, 'nhập tài khoản', r.data);
r = await admin('POST', '/api/admin/users/import', { rows: [{ username: 'hd.mot', full_name: 'Đổi Tên' }] });
ok(r.data.skipped.length === 1, 'bỏ qua tài khoản đã có', r.data);
r = await admin('POST', '/api/admin/users/import', { update_existing: true, rows: [{ username: 'hd.mot', full_name: 'Đổi Tên' }] });
ok(r.data.updated === 1 && (await byName('hd.mot')).full_name === 'Đổi Tên', 'cập nhật tài khoản đã có', r.data);
const u1 = (await byName('hd.mot')).id; const u2 = (await byName('hd.hai')).id;

// Hàng loạt
ok((await admin('POST', '/api/admin/users/bulk', { ids: [], action: 'disable' })).status === 400, 'chưa chọn: 400');
ok((await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'zzz' })).status === 400, 'thao tác lạ: 400');
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1, u2, adminId, 999999], action: 'disable' });
ok(r.status === 200 && r.data.done === 2 && r.data.skipped.length === 2, 'khóa hàng loạt, không tự khóa mình', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1, u2], action: 'enable' });
ok(r.data.done === 2, 'mở hàng loạt', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'reset_password' });
ok(r.data.done === 1 && r.data.passwords[0].password.length >= 8, 'đặt lại mật khẩu hàng loạt', r.data.skipped);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'set_department', department_id: d1 });
ok(r.data.done === 1 && (await byName('hd.mot')).department_id === d1, 'chuyển phòng', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'add_role', role: 'clerk' });
ok(r.data.done === 1 && (await byName('hd.mot')).roles.includes('clerk'), 'gán vai trò', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'add_role', role: 'clerk' });
ok(r.data.done === 0 && r.data.skipped.length === 1, 'gán trùng: bỏ qua', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [u1], action: 'remove_role', role: 'clerk' });
ok(r.data.done === 1, 'gỡ vai trò', r.data);
r = await admin('POST', '/api/admin/users/bulk', { ids: [adminId], action: 'remove_role', role: 'admin' });
ok(r.data.done === 0, 'không tự gỡ vai trò quản trị', r.data);

// Ràng buộc tài khoản quản trị
ok((await hr('POST', `/api/admin/users/${adminId}/reset-password`, {})).status === 403, 'hr không đặt lại mật khẩu quản trị');
ok((await hr('DELETE', `/api/admin/users/${u2}`)).status === 403, 'hr không xóa tài khoản');
r = await hr('POST', '/api/admin/users/bulk', { ids: [adminId], action: 'disable' });
ok(r.status === 200 && r.data.done === 0, 'hr không khóa được quản trị', r.data);
r = await hr('PUT', `/api/admin/users/${adminId}`, { email: 'khac@example.test' });
E.knownIssue(r.status === 403, 'hr đổi được email tài khoản quản trị', r.status);
ok((await admin('POST', `/api/admin/users/${u1}/reset-2fa`, {})).status === 400, 'chưa bật 2FA: 400');
ok((await admin('POST', '/api/admin/users/999999/reset-2fa', {})).status === 404, 'reset 2FA người không tồn tại: 404');
ok((await admin('DELETE', `/api/admin/users/${u2}`)).status === 200 && !(await byName('hd.hai')), 'xóa mềm tài khoản');

// Vai trò
r = await admin('POST', '/api/admin/roles', { code: 'thu_hd', name: 'Vai trò thử' });
ok(r.status === 200, 'tạo vai trò', r.data);
const rid = r.data.id;
ok((await admin('POST', '/api/admin/roles', { code: 'Sai Mã', name: 'x' })).status === 400, 'mã vai trò sai: 400');
ok((await admin('PUT', `/api/admin/roles/${rid}`, { perms: ['admin.users.view', 'khong.co'] })).status === 200, 'đặt quyền');
let roles = (await admin('GET', '/api/admin/roles')).data;
ok(JSON.stringify(roles.find((x) => x.id === rid).perms) === '["admin.users.view"]', 'bỏ quyền không tồn tại');
const sys = roles.find((x) => x.code === 'admin');
await admin('PUT', `/api/admin/roles/${sys.id}`, { perms: [] });
roles = (await admin('GET', '/api/admin/roles')).data;
ok(roles.find((x) => x.code === 'admin').perms.length === sys.perms.length, 'không sửa được quyền của admin');
ok((await admin('DELETE', `/api/admin/roles/${sys.id}`)).status === 400, 'không xóa vai trò hệ thống');
ok((await admin('DELETE', `/api/admin/roles/${rid}`)).status === 200, 'xóa vai trò');
const perms = (await admin('GET', '/api/admin/permissions')).data;
ok(perms.some((p) => p.code === 'admin.users.view' && p.module_name), 'danh sách quyền có tên phân hệ');

// Cấu hình, ngày lễ
r = await admin('GET', '/api/admin/settings');
ok(r.status === 200 && 'org.name' in r.data && !('mail.pass' in r.data), 'đọc cấu hình');
r = await admin('POST', '/api/admin/holidays/bulk', { items: [{ date: '2040-01-01', name: 'A' }, { date: '2040-02-30', name: 'B' }] });
ok(r.data.created >= 1, 'khai báo nhiều ngày', r.data);
E.knownIssue(r.data.errors.length === 1, 'khai báo hàng loạt nhận ngày không có thật', r.data);
r = await admin('POST', '/api/admin/holidays/bulk', { text: '1/1/2040; A sửa' });
ok(r.data.updated === 1, 'trùng ngày thì cập nhật', r.data);
const h = (await admin('GET', '/api/admin/holidays?year=2040')).data[0];
r = await admin('POST', '/api/admin/holidays/copy', { ids: [h.id], years: [2040, 2041, 1999] });
ok(r.data.created === 1, 'sao chép sang năm khác', r.data);
ok((await admin('POST', '/api/admin/holidays/copy', { ids: [], years: [2041] })).status === 400, 'không chọn ngày: 400');
ok((await admin('DELETE', `/api/admin/holidays/${h.id}`)).status === 200, 'xóa ngày lễ');

// Giám sát
r = await admin('GET', '/api/admin/audit?action=user.&size=5');
ok(r.status === 200 && r.data.items.length === 5 && r.data.total >= 5, 'nhật ký phân trang', r.data.total);
ok((await admin('GET', `/api/admin/audit/${r.data.items[0].id}`)).status === 200, 'chi tiết nhật ký');
ok((await admin('GET', '/api/admin/audit/999999999')).status === 404, 'nhật ký không tồn tại: 404');
r = await admin('GET', '/api/admin/login-history?success=1');
ok(r.status === 200 && r.data.total >= 1, 'lịch sử đăng nhập', r.data.total);
r = await admin('GET', '/api/admin/sessions');
ok(r.status === 200 && r.data.some((s) => s.current) && r.data.every((s) => s.id.length === 16), 'phiên đăng nhập');
ok((await admin('DELETE', '/api/admin/sessions/sai')).status === 400, 'mã phiên sai: 400');

process.exit(E.report(pass, fail));
