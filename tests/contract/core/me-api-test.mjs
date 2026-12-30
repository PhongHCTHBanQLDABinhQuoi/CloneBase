// Hồ sơ cá nhân (nhóm `me`, đợt 3): 6 tuyến /api/me/{privacy,profile,security,login-history,notify-prefs}.
// Đặt NODE_BASE (địa chỉ máy chủ Node phía sau cổng Rust) để kiểm thêm "Node đọc ra đúng tùy chọn Rust vừa ghi".
import E from '../lib/env.cjs';

const BASE = E.BASE;
const NODE_BASE = (process.env.NODE_BASE || '').replace(/\/+$/, '');
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const P = await E.personas();
const admin = await E.rawLogin('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const staff = await E.rawLogin(P.staff3.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);

console.log('\n== 1. Chưa đăng nhập → 401');
const anon = async (method, path, base = BASE) => {
  const res = await fetch(base + path, { method, headers: { 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
  return res.status;
};
for (const [m, p] of [['GET', 'privacy'], ['PUT', 'profile'], ['GET', 'security'], ['GET', 'login-history'], ['GET', 'notify-prefs'], ['PUT', 'notify-prefs']]) {
  ok(await anon(m, `/api/me/${p}`) === 401, `${m} /api/me/${p} chưa đăng nhập: 401`);
}

console.log('\n== 2. Danh sách trắng của hồ sơ');
const me = async () => { const d = (await staff('GET', '/api/auth/me')).data; return d.user || d; };
const before = await me();
let r = await staff('PUT', '/api/me/profile', { full_name: 'Tên Giả', department_id: P.depts.BGD, position_id: 1, title: 'Giám đốc', roles: ['admin'], is_manager: true, username: 'doi.ten', status: 'disabled', manager_id: 1 });
ok(r.status === 200, 'trường ngoài danh sách trắng bị bỏ qua', r.data);
const u = r.data.user || {};
ok(u.full_name === before.full_name && u.username === before.username && u.title === before.title, 'họ tên, tên đăng nhập, chức danh không đổi', u);
ok(!(u.roles || []).includes('admin') && !(u.perms || []).includes('*'), 'không tự nâng quyền', u.roles);
ok(u.department_id !== P.depts.BGD && u.is_manager === false, 'phòng ban, cờ trưởng phòng không đổi', u);
r = await staff('PUT', '/api/me/profile', { phone: '0900000003', email: 'me.thu@example.test', hide_phone: true, hide_email: false });
ok(r.status === 200 && r.data.user.phone === '0900000003' && r.data.user.hide_phone === true, 'ghi trường hợp lệ', r.data);
r = await staff('GET', '/api/me/privacy');
ok(r.data.fields.phone.value === '0900000003' && r.data.fields.phone.public === false && r.data.fields.email.public === true, 'đọc lại đúng', r.data);
r = await staff('PUT', '/api/me/profile', { hide_phone: null });
ok(r.status === 400 && r.data.details && r.data.details.hide_phone && (await staff('GET', '/api/me/privacy')).data.fields.phone.public === false, 'hide_phone null không biến số điện thoại thành công khai', r.data);
r = await staff('PUT', '/api/me/profile', { phone: 'abc' }); ok(r.status === 400, 'điện thoại sai: 400', r.data);
r = await staff('PUT', '/api/me/profile', { birth_date: '17/05/1990' }); ok(r.status === 400 && r.data.details && r.data.details.birth_date, 'lỗi kiểu có details', r.data);

console.log('\n== 3. Bảo mật, lịch sử đăng nhập');
r = await staff('GET', '/api/me/security');
ok(r.status === 200 && r.data.twofa.enabled === false && r.data.twofa.backup_remaining === 0 && typeof r.data.mailEnabled === 'boolean', 'trạng thái bảo mật', r.data);
r = await staff('GET', '/api/me/login-history?size=0');
ok(r.status === 200 && r.data.size === 20 && r.data.page === 1, 'size=0 → mặc định 20', r.data);
r = await staff('GET', '/api/me/login-history?size=1');
ok(r.status === 200 && r.data.items.length === 1 && r.data.total >= 1, 'phân trang', r.data);
ok(Object.keys(r.data.items[0]).sort().join() === 'browser,created_at,id,ip,method,reason,success', 'đúng 7 trường', Object.keys(r.data.items[0]));

console.log('\n== 4. Nhóm thông báo qua email');
r = await admin('PUT', '/api/admin/mail', { host: 'smtp.example.test', from_addr: 'no-reply@example.test' });
ok(r.status === 200, 'cấu hình thư thử', r.data);
try {
  r = await staff('GET', '/api/me/notify-prefs');
  const keys = (r.data.categories || []).map((c) => c.key);
  ok(r.status === 200 && r.data.enabled === true && keys.includes('tasks') && keys.slice(-2).join() === 'comment,other' && !keys.includes('admin'), 'danh sách nhóm', r.data);
  const listed = r.data.categories;
  r = await staff('PUT', '/api/me/notify-prefs', { categories: ['tasks', 'comment', 'tasks', 'admin', 'khong-co', 5] });
  ok(r.status === 200 && r.data.selected.join() === 'tasks,comment', 'lọc nhóm lạ + trùng', r.data);
  r = await staff('GET', '/api/me/notify-prefs');
  ok(r.data.selected.join() === 'tasks,comment', 'đọc lại đúng cái vừa ghi', r.data);
  r = await staff('PUT', '/api/me/notify-prefs', { categories: 'tasks' });
  ok(r.status === 400, 'không phải danh sách: 400', r.data);
  if (NODE_BASE) {
    const res = await fetch(`${NODE_BASE}/api/auth/login`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: P.staff3.username, password: E.env.TEST_PW }) });
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const n = await (await fetch(`${NODE_BASE}/api/me/notify-prefs`, { headers: { Cookie: cookie } })).json();
    ok(n.selected && n.selected.join() === 'tasks,comment', 'bản Node đọc ra đúng tùy chọn vừa ghi', n);
    ok(JSON.stringify(n.categories) === JSON.stringify(listed), 'danh sách nhóm trùng Node (cả thứ tự, tên)', { rust: listed, node: n.categories });
  }
} finally {
  await admin('PUT', '/api/admin/mail', { host: '', from_addr: '' });
}
r = await staff('PUT', '/api/me/notify-prefs', { categories: [] });
ok(r.status === 400, 'chưa cấu hình thư: 400', r.data);

process.exit(E.report(pass, fail));
