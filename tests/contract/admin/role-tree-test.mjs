// Vai trò phân cấp: vai trò cha (quyền con ⊆ quyền cha) và phạm vi quản lý theo vai trò.
// Chỉ cổng Rust có; Node không có ⇒ chạy đối chiếu trên Node thì bỏ qua cả tệp.
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const BASE = (process.env.BASE || '').replace(/\/+$/, '');
const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
if (!health || !('sqlite' in health)) {
  console.log('  (bỏ qua: máy chủ không phải cổng Rust)');
  await new Promise((r) => setTimeout(r, 200)); // thoát ngay sau fetch làm Node trên Windows sập (libuv)
  process.exit(E.report(0, 0));
}

const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const admin = await E.rawLogin('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const staff = await E.rawLogin(P.staff.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const db = new DatabaseSync(E.env.DB_PATH);
db.exec('PRAGMA busy_timeout = 5000');

const make = async (code) => (await admin('POST', '/api/admin/roles', { code, name: `Vai trò ${code}` })).data.id;
const put = (id, body) => admin('PUT', `/api/admin/roles/${id}`, body);
const role = async (id) => (await admin('GET', '/api/admin/roles')).data.find((r) => r.id === id);
const me = async () => (await staff('GET', '/api/auth/me')).data;
const dept = async (name, parent_id) => (await admin('POST', '/api/admin/departments', { name, parent_id })).data.id;

const A = 'admin.audit.view'; const B = 'admin.usage.view';
const cha = await make('vt_cha'); const con = await make('vt_con'); const chau = await make('vt_chau');

// Mặc định
let r = await role(cha);
ok(r.parent_role_id === null && r.scope.length === 0 && r.excess_perms.length === 0, 'mặc định: không cha, không phạm vi', r);

// Quyền con ⊆ quyền cha
ok((await put(cha, { perms: [A] })).status === 200, 'gán quyền cho cha');
ok((await put(con, { parent_role_id: cha })).status === 200, 'đặt vai trò cha');
ok((await role(con)).parent_role_id === cha, 'đọc lại vai trò cha');
r = await put(con, { perms: [A, B] });
ok(r.status === 400 && String(r.data.error).includes(B), 'con vượt quyền cha: từ chối, nêu tên quyền', r.data);
ok((await role(con)).perms.length === 0, 'bị từ chối thì không gán gì (không cắt bớt)');
ok((await put(con, { perms: [A] })).status === 200, 'con nằm trong cha: được');
ok((await put(cha, { perms: [B] })).status === 400, 'gỡ ở cha quyền mà con đang giữ: từ chối');
ok((await role(cha)).perms.join() === A, 'quyền cha giữ nguyên sau khi bị từ chối');
ok((await put(chau, { perms: [B] })).status === 200 && (await put(chau, { parent_role_id: con })).status === 400, 'đặt cha cho vai trò đang vượt quyền cha: từ chối');
ok((await role(chau)).parent_role_id === null, 'cha không được đặt');

// Vòng lặp
ok((await put(chau, { perms: [], parent_role_id: con })).status === 200, 'ba cấp');
ok((await put(cha, { parent_role_id: cha })).status === 400, 'tự làm cha mình: từ chối');
ok((await put(cha, { parent_role_id: con })).status === 400, 'vòng hai vai trò: từ chối');
ok((await put(cha, { parent_role_id: chau })).status === 400, 'vòng ba vai trò: từ chối');
ok((await role(cha)).parent_role_id === null, 'cha gốc vẫn không có cha');
ok((await put(cha, { parent_role_id: 999999 })).status === 400, 'cha không tồn tại: từ chối');
const adminRole = (await admin('GET', '/api/admin/roles')).data.find((x) => x.code === 'admin').id;
ok((await put(adminRole, { parent_role_id: cha })).status === 400, 'vai trò quản trị hệ thống không nhận cha');

// Độ sâu: tối đa 10 cấp
let last = chau;
for (let i = 4; i <= 10; i++) {
  const id = await make(`vt_cap${i}`);
  r = await put(id, { parent_role_id: last });
  last = id;
}
ok(r.status === 200, 'cấp thứ 10 được', r.data);
const c11 = await make('vt_cap11');
ok((await put(c11, { parent_role_id: last })).status === 400, 'cấp thứ 11: từ chối');
ok((await admin('POST', '/api/admin/roles', { code: 'vt_cap11b', name: 'x', parent_role_id: last })).status === 400, 'tạo mới ở cấp 11: từ chối');
const tren = await make('vt_tren');
ok((await put(tren, { perms: [A] })).status === 200 && (await put(cha, { parent_role_id: tren })).status === 400, 'chèn thêm cấp trên đầu cây đã đủ 10: từ chối');
ok((await admin('DELETE', `/api/admin/roles/${cha}`)).status === 400, 'xóa vai trò còn con: từ chối');

// Quyền hiệu lực khi bảng quyền bị ghi ngoài API (seed lúc khởi động, Node)
await admin('POST', '/api/admin/users/bulk', { ids: [P.staff.id], action: 'add_role', role: 'vt_con' });
ok((await me()).perms.includes(A), 'người giữ vai trò con có quyền trong phạm vi cha');
db.prepare('INSERT INTO role_permissions (role_id, perm_code) VALUES (?, ?)').run(con, B);
ok(!(await me()).perms.includes(B), 'quyền ghi vượt cha không có hiệu lực');
ok((await staff('GET', '/api/admin/usage')).status === 403, 'và không mở được chức năng');
ok((await role(con)).excess_perms.join() === B, 'quản trị thấy quyền vượt');
db.prepare('DELETE FROM role_permissions WHERE role_id = ? AND perm_code = ?').run(con, B);
ok((await staff('PUT', `/api/admin/roles/${con}`, { parent_role_id: null })).status === 403, 'không có quyền quản lý vai trò: 403');

// Phạm vi quản lý
const ngoai = await dept('Phòng thử phạm vi');
const to = await dept('Tổ thuộc phòng thử', ngoai);
const truoc = (await me()).managedDeptIds;
ok(!truoc.includes(ngoai), 'chưa khai phạm vi: không quản phòng ngoài', truoc);
ok((await put(con, { scope: [{ kind: 'department', id: ngoai }] })).status === 400, 'con rộng hơn cha về phạm vi: từ chối');
ok((await role(con)).scope.length === 0, 'phạm vi không được ghi');
ok((await put(cha, { scope: [{ kind: 'department', id: ngoai }, { kind: 'own_department' }] })).status === 200, 'khai phạm vi cho cha');
ok((await put(con, { scope: [{ kind: 'department', id: to }] })).status === 200, 'con lấy phòng cấp dưới của cha: được');
let m = await me();
ok(m.managedDeptIds.includes(to) && !m.managedDeptIds.includes(ngoai), 'quản đúng tổ, không lan lên phòng cha', m.managedDeptIds);
ok((await put(cha, { scope: [] })).status === 400, 'thu phạm vi cha khi con đang dùng: từ chối');
ok((await put(con, { scope: [{ kind: 'department', id: ngoai }] })).status === 200, 'đổi sang cả phòng');
m = await me();
ok(m.managedDeptIds.includes(ngoai) && m.managedDeptIds.includes(to), 'quản phòng và các tổ trực thuộc', m.managedDeptIds);
ok((await put(con, { scope: [{ kind: 'own_department' }] })).status === 200, 'phạm vi "phòng của mình"');
m = await me();
ok(m.managedDeptIds.includes(m.department_id) && !m.managedDeptIds.includes(ngoai), 'chỉ quản phòng của mình', m.managedDeptIds);
ok((await put(con, { scope: [{ kind: 'user', id: P.staff2.id }] })).status === 400, 'người ngoài phạm vi cha: từ chối');
ok((await put(cha, { scope: [{ kind: 'user', id: P.staff2.id }, { kind: 'own_department' }, { kind: 'department', id: ngoai }] })).status === 200, 'cha thêm người');
ok((await put(con, { scope: [{ kind: 'user', id: P.staff2.id }] })).status === 200, 'con quản đúng một người');
m = await me();
ok(m.directReportIds.includes(P.staff2.id), 'người đó vào danh sách được quản', m.directReportIds);
ok((await put(con, { scope: [{ kind: 'department', id: 999999 }] })).status === 400, 'phòng không tồn tại: từ chối');
ok((await put(con, { scope: [{ kind: 'tat_ca' }] })).status === 400, 'loại phạm vi lạ: từ chối');
ok((await role(con)).scope.length === 1, 'yêu cầu hỏng không làm mất phạm vi cũ');
ok((await put(con, { scope: [] })).status === 200 && !(await me()).directReportIds.includes(P.staff2.id), 'gỡ phạm vi');

// Gỡ cha rồi xóa
ok((await put(chau, { parent_role_id: null })).status === 200 && (await role(chau)).parent_role_id === null, 'gỡ vai trò cha');
ok((await admin('DELETE', `/api/admin/roles/${c11}`)).status === 200, 'xóa vai trò không có con');

process.exit(E.report(pass, fail));
