// Hợp đồng danh bạ (/api/directory/*), ảnh đại diện (/api/avatars/:id) và cờ quyền /api/hrm/meta.
// Chạy được vào cả Node lẫn cổng Rust. Người thử lấy từ personas(); tài khoản khách/dịch vụ là tài khoản giả do test tạo.
import E from '../lib/env.cjs';

const BASE = E.BASE;
const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

async function login(username, password) {
  let cookie = '';
  const c = async (method, p, body) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    const form = body instanceof FormData;
    if (body !== undefined && !form) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : (form ? body : JSON.stringify(body)) });
    for (const s of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(s); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  let used = password;
  let r = await c('POST', '/api/auth/login', { username, password });
  if (r.status !== 200) { used = E.env.TEST_PW; r = await c('POST', '/api/auth/login', { username, password: used }); }
  if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.data)}`);
  if ((r.data.user || r.data).must_change_password) {
    const ch = await c('POST', '/api/auth/change-password', { old_password: used, new_password: E.env.TEST_PW });
    if (ch.status !== 200) throw new Error(`đổi mật khẩu ${username}: ${JSON.stringify(ch.data)}`);
  }
  return c;
}

const anon = async (p) => (await fetch(BASE + p)).status;
for (const p of ['/api/directory/users', '/api/directory/departments', '/api/directory/positions', '/api/avatars/1']) {
  ok((await anon(p)) === 401, `chưa đăng nhập: 401 ${p}`);
}

const admin = await login('admin', E.env.ADMIN_PW);
const staff = await login(P.staff.username, E.env.DEFAULT_PW);
const plain = await login(P.staff2.username, E.env.DEFAULT_PW);

// ---- danh sách trường, thứ tự
const BASE_KEYS = ['id', 'username', 'full_name', 'email', 'phone', 'title', 'department_id', 'position_id', 'is_manager', 'job_group',
  'support_kind', 'manager_id', 'avatar_color', 'status', 'department_name', 'position_name', 'birth_date', 'account_type', 'avatar_url', 'is_guest'];
const EXTRA = new Set(['phone_hidden', 'email_hidden', 'birth_hidden', 'guest_org']);
let r = await plain('GET', '/api/directory/users');
ok(r.status === 200 && Array.isArray(r.data) && r.data.length > 3, 'danh bạ trả mảng', r.status);
const bad = r.data.find((u) => BASE_KEYS.some((k) => !(k in u)) || Object.keys(u).some((k) => !BASE_KEYS.includes(k) && !EXTRA.has(k)));
ok(!bad, 'mỗi mục đúng bộ trường, không lộ cột nội bộ', bad && Object.keys(bad));
ok(r.data.every((u) => u.status === 'active' && u.account_type !== 'service'), 'mặc định chỉ người đang hoạt động, không có tài khoản dịch vụ');
const activeCount = r.data.length;
const order = r.data.map((u) => u.id).join();
ok((await plain('GET', '/api/directory/users?all=0')).data.map((u) => u.id).join() === order, 'all=0 như mặc định, thứ tự ổn định');

// ---- all=1, tài khoản dịch vụ, khách
const svc = await admin('POST', '/api/admin/service-accounts', { username: 'svc.danhba', full_name: 'Phần mềm thử danh bạ', roles: ['staff'] });
ok(svc.status === 200, 'tạo tài khoản dịch vụ thử', svc.data);
const day = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
const g = await admin('POST', '/api/admin/users', { username: 'khach.danhba', full_name: 'Khách Thử Danh Bạ', account_type: 'guest', guest_org: 'Đơn vị thử', expires_at: day, allowed_modules: ['tasks'], job_group: 'support', roles: ['staff'] });
ok(g.status === 200, 'tạo tài khoản khách thử', g.data);
r = await plain('GET', '/api/directory/users?all=1');
ok(r.status === 200 && r.data.length >= activeCount + 1 && !r.data.some((u) => u.username === 'svc.danhba'), 'all=1 không gồm tài khoản dịch vụ', r.data.length);
const gRow = r.data.find((u) => u.username === 'khach.danhba');
ok(gRow && gRow.is_guest === true && gRow.guest_org === 'Đơn vị thử', 'khách có nhãn và đơn vị', gRow);
ok(r.data.filter((u) => !u.is_guest).every((u) => !('guest_org' in u)), 'người thường không có guest_org');

const guest = await login('khach.danhba', E.env.DEFAULT_PW);
r = await guest('GET', '/api/directory/users');
ok(r.status === 200 && r.data.length === 1 && r.data[0].id === g.data.id, 'khách không thuộc nhóm/phòng chỉ thấy mình', r.data.length);
r = await guest('GET', '/api/directory/departments');
ok(r.status === 200 && r.data.length === 0, 'khách không có phòng trong phạm vi: rỗng', r.data);

// ---- riêng tư
const meStaff = async (who) => (await who('GET', '/api/directory/users')).data.find((u) => u.id === P.staff.id);
r = await staff('PUT', '/api/me/profile', { hide_phone: true, hide_email: true });
ok(r.status === 200, 'bật ẩn điện thoại, thư', r.data);
let row = await meStaff(plain);
ok(row.phone === null && row.phone_hidden === true && row.email === null && row.email_hidden === true, 'người khác không thấy', row);
ok(!('phone_hidden' in (await meStaff(staff))), 'chính chủ thấy đủ');
ok(!('phone_hidden' in (await meStaff(admin))), 'người có quyền xem tài khoản thấy đủ');
await staff('PUT', '/api/me/profile', { hide_phone: false, hide_email: false });

// ---- phòng ban, chức vụ
r = await plain('GET', '/api/directory/departments');
ok(r.status === 200 && r.data.length > 0 && r.data.every((d) => 'member_count' in d && 'sort_order' in d && d.deleted_at === null), 'phòng ban có member_count', r.data[0]);
r = await plain('GET', '/api/directory/positions');
ok(r.status === 200 && r.data.length > 0 && r.data.every((x, i, a) => !i || (a[i - 1].level ?? -1) <= (x.level ?? -1)), 'chức vụ xếp theo cấp', r.data.length);
ok((await plain('POST', '/api/directory/users', {})).status === 404, 'POST vào danh bạ: 404');

// ---- ảnh đại diện
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUQQAAAABJRU5ErkJggg==', 'base64');
const fd = new FormData(); fd.append('file', new Blob([png], { type: 'image/png' }), 'a.png');
r = await staff('POST', '/api/me/avatar', fd);
ok(r.status === 200, 'tải ảnh đại diện', r.data);
row = await meStaff(plain);
ok(new RegExp(`^/api/avatars/${P.staff.id}\\?v=\\d{4}-\\d\\d-\\d\\d%20\\d\\d%3A\\d\\d%3A\\d\\d$`).test(row.avatar_url || ''), 'avatar_url có phiên bản đã mã hóa', row.avatar_url);
r = await plain('GET', row.avatar_url);
ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && png.equals(r.data), 'ảnh đúng nội dung và kiểu', r.status);
ok(r.headers.get('x-content-type-options') === 'nosniff', 'nosniff');
// Cổng Rust đang ghi đè Cache-Control của mọi /api/* thành no-store (main.rs, có từ trước) — Node trả max-age=86400.
E.knownIssue(/max-age=86400/.test(r.headers.get('cache-control') || ''), 'ảnh đại diện qua cổng Rust mất Cache-Control: private, max-age=86400', r.headers.get('cache-control'));
r = await plain('GET', '/api/avatars/999999');
ok(r.status === 404 && r.data.error === 'Chưa có ảnh đại diện', 'id không tồn tại: 404', r.data);
ok((await plain('GET', '/api/avatars/abc')).status === 404, 'id không phải số: 404');
r = await staff('DELETE', '/api/me/avatar');
ok(r.status === 200 && (await plain('GET', `/api/avatars/${P.staff.id}`)).status === 404, 'xóa ảnh xong: 404');

// ---- cờ quyền HRM (chỉ có ở cổng Rust khi bật phân hệ hrm; Node không có tuyến này)
r = await staff('GET', '/api/hrm/meta');
if (r.status === 404) console.log('  (bỏ qua /api/hrm/meta: máy chủ không có tuyến này)');
else {
  ok(r.status === 200 && r.data.can_manage === false && r.data.can_view_all === false && r.data.can_review === false, 'nhân viên: mọi cờ tắt', r.data);
  const hr = await login(P.hr.username, E.env.DEFAULT_PW);
  r = await hr('GET', '/api/hrm/meta');
  ok(r.status === 200 && r.data.can_manage === true && r.data.can_view_all === true && r.data.can_review === true, 'cán bộ nhân sự: mọi cờ bật', r.data);
  r = await admin('GET', '/api/hrm/meta');
  ok(r.status === 200 && r.data.can_manage === true && r.data.can_review === false, 'quản trị * không tự có quyền trường nhạy cảm', r.data);
  ok((await anon('/api/hrm/meta')) === 401, 'hrm/meta chưa đăng nhập: 401');
  ok((await guest('GET', '/api/hrm/meta')).status === 403, 'khách: 403');
}

process.exit(E.report(pass, fail));
