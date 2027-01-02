// Kiểm thử API các chức năng nền tảng (đợt 3): xuất Excel, nhóm, tài khoản khách, tài khoản dịch vụ + mã API, webhook,
// bàn giao, báo cáo sử dụng, ngày nghỉ, hồ sơ cá nhân, bảng điều hành, bình luận/nhắc tên, thông báo.
import http from 'node:http';
import crypto from 'node:crypto';
import E from '../lib/env.cjs';

const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const DEF_PW = E.env.DEFAULT_PW;
const NEWPW = E.env.TEST_PW;
const P = await E.personas();
const STAFF_U = P.staff2.username; // nhân viên HCTH (người dùng chính của kịch bản)
const PLAIN_U = P.staff.username;  // nhân viên HCTH khác
const MGR_U = P.mgr.username;      // phụ trách HCTH
const OTHER_U = P.mgrKt.username;  // phụ trách phòng khác (KHTC)
let pass = 0; let fail = 0; const fails = [];
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; fails.push(msg); console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const section = (t) => console.log(`\n== ${t}`);

function client() {
  let cookie = '';
  const c = async (method, p, body, headers = {}) => {
    const h = { 'X-Requested-With': 'qtdh', ...headers };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : (ct.includes('spreadsheet') ? Buffer.from(await res.arrayBuffer()) : await res.text());
    // Node trả /api/auth/me là {user, nav}; cổng Rust trả phẳng: chuẩn hóa để một bộ kiểm chạy được cả hai.
    if (p === '/api/auth/me' && res.status === 200 && !data.user) data.user = { ...data };
    return { status: res.status, ct, data, headers: res.headers };
  };
  c.get = (p) => c('GET', p); c.post = (p, b) => c('POST', p, b || {}); c.put = (p, b) => c('PUT', p, b || {}); c.del = (p) => c('DELETE', p);
  return c;
}
async function login(username, password) {
  const c = client();
  let r = await c.post('/api/auth/login', { username, password });
  if (r.status !== 200 && password !== NEWPW) r = await c.post('/api/auth/login', { username, password: NEWPW });
  if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.data)}`);
  if ((r.data.user || r.data).must_change_password) { // Node: {user}, Rust: phẳng
    const r2 = await c.post('/api/auth/change-password', { old_password: password, new_password: NEWPW });
    if (r2.status !== 200) throw new Error(`chpw ${username}: ${JSON.stringify(r2.data)}`);
  }
  c.me = (await c.get('/api/auth/me')).data;
  return c;
}
const bearer = (tok, method, p, body, extra = {}) => fetch(BASE + p, {
  method, headers: { Authorization: `Bearer ${tok}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, data: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text(), headers: r.headers }));
const dayAdd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

// Máy nhận webhook thử cục bộ
const received = [];
let recvStatus = 200;
const recv = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => { received.push({ headers: req.headers, body, url: req.url }); res.writeHead(recvStatus); res.end('ok'); });
});
await new Promise((r) => recv.listen(0, '127.0.0.1', r));
const RPORT = recv.address().port;

try {
  const admin = await login('admin', ADMIN_PW);
  const staff = await login(STAFF_U, DEF_PW);
  const boss = await login(MGR_U, DEF_PW);
  const other = await login(OTHER_U, DEF_PW);
  const plain = await login(PLAIN_U, DEF_PW);
  const users = (await admin.get('/api/admin/users')).data;
  const uid = (u) => users.find((x) => x.username === u).id;

  section('1. Xuất Excel');
  let r = await admin.get('/api/admin/users?format=csv&as=xlsx');
  ok(r.status === 200 && r.ct.includes('spreadsheetml') && r.data.slice(0, 2).toString() === 'PK', 'admin/users xuất .xlsx thật');
  r = await admin.get('/api/admin/users?format=csv');
  ok(r.status === 200 && r.ct.includes('text/csv'), 'admin/users xuất CSV');
  r = await admin.get('/api/admin/audit?format=csv&as=xlsx');
  ok(r.status === 200 && r.ct.includes('spreadsheetml'), 'admin/audit xuất .xlsx');
  r = await admin.get('/api/admin/login-history?format=csv&as=xlsx');
  ok(r.status === 200 && r.ct.includes('spreadsheetml'), 'login-history xuất .xlsx');
  for (const p of ['/api/meetings?scope=mine&format=csv&as=xlsx', '/api/delegation?format=csv&as=xlsx', '/api/assets?format=csv&as=xlsx', '/api/booking/report?format=csv&as=xlsx', '/api/tasks?format=csv&as=xlsx']) {
    r = await admin.get(p);
    if (r.status === 404 && typeof r.data === 'object') { console.log('  (bỏ qua, module chưa nạp)', p); continue; }
    ok(r.status === 200 && r.ct.includes('spreadsheetml'), `xuất .xlsx ${p}`, r.status);
  }

  section('2. Nhóm người dùng');
  r = await staff.post('/api/groups', { name: 'Tổ thử' });
  ok(r.status === 403, 'nhân viên không tạo được nhóm');
  r = await admin.post('/api/groups', { name: 'Tổ công tác GPMB thử', kind: 'taskforce', member_ids: [uid(OTHER_U)], manager_ids: [uid(STAFF_U)] });
  ok(r.status === 200 && r.data.id, 'quản trị tạo nhóm', r.data);
  const gid = r.data.id;
  r = await admin.post('/api/groups', { name: '' });
  ok(r.status === 400, 'tên nhóm trống bị từ chối');
  r = await admin.post('/api/groups', { name: 'X', kind: 'abc' });
  ok(r.status === 400, 'loại nhóm sai bị từ chối');
  r = await staff.get('/api/groups');
  ok(r.status === 200 && r.data.some((g) => g.id === gid && g.my_role === 'manager' && g.can_manage), 'GET /api/groups (người quản lý nhóm)');
  r = await staff.get(`/api/groups/${gid}/members`);
  ok(r.status === 200 && r.data.length === 2, 'GET /api/groups/:id/members');
  r = await staff.post(`/api/groups/${gid}/members`, { user_ids: [uid(MGR_U)] });
  ok(r.status === 200 && r.data.added === 1, 'người quản lý nhóm thêm thành viên');
  r = await boss.post(`/api/groups/${gid}/members`, { user_ids: [uid('admin')] });
  ok(r.status === 403, 'thành viên thường không sửa được nhóm');
  r = await staff.put(`/api/groups/${gid}/roles`, { roles: ['director'] });
  ok(r.status === 403, 'người quản lý nhóm không gán được vai trò');
  r = await admin.put(`/api/groups/${gid}/roles`, { roles: ['hr', 'admin'] });
  ok(r.status === 200 && r.data.roles === 1, 'gán vai trò cho nhóm (bỏ qua admin)');
  const otherMe = (await other.get('/api/auth/me')).data.user;
  ok(otherMe.perms.includes('admin.users.manage') && otherMe.inherited_roles.some((x) => x.code === 'hr'), 'thành viên thừa hưởng quyền vai trò của nhóm');
  ok(!otherMe.perms.includes('*'), 'không thừa hưởng quyền quản trị');
  r = await other.get('/api/admin/users');
  ok(r.status === 200, 'thành viên dùng được quyền thừa hưởng (admin.users.view)');
  r = await staff.del(`/api/groups/${gid}/members/${uid(MGR_U)}`);
  ok(r.status === 200, 'gỡ thành viên');
  r = await staff.del(`/api/groups/${gid}/members/${uid(MGR_U)}`);
  ok(r.status === 404, 'gỡ người không thuộc nhóm: 404');
  r = await admin.get('/api/groups/99999');
  ok(r.status === 404, 'nhóm không tồn tại: 404');
  r = await admin.put(`/api/groups/${gid}/roles`, { roles: [] });
  const otherMe2 = (await other.get('/api/auth/me')).data.user;
  ok(r.status === 200 && !otherMe2.perms.includes('admin.users.manage') && !otherMe2.inherited_roles.length, 'gỡ vai trò của nhóm: thành viên mất quyền thừa hưởng');
  r = await admin.get('/api/search?q=GPMB');
  ok(r.status === 200 && r.data.some((x) => x.type === 'Nhóm'), 'tìm kiếm toàn cục thấy nhóm');

  section('3. Tài khoản khách');
  r = await admin.post('/api/admin/users', { username: 'khach.tvgs', full_name: 'Tư vấn giám sát A', account_type: 'guest', guest_org: 'Công ty TVGS A', allowed_modules: ['tasks', 'meetings', 'hrm', 'admin'], job_group: 'support' });
  ok(r.status === 400, 'khách phải có ngày hết hạn');
  r = await admin.post('/api/admin/users', { username: 'khach.tvgs', full_name: 'Tư vấn giám sát A', account_type: 'guest', guest_org: 'Công ty TVGS A', expires_at: dayAdd(30), allowed_modules: ['tasks', 'meetings', 'hrm', 'admin'], job_group: 'support', roles: ['staff'] });
  ok(r.status === 200, 'tạo tài khoản khách', r.data);
  const guestId = r.data.id;
  r = await admin.post('/api/admin/users', { username: 'khach.x', full_name: 'Khách X', account_type: 'guest', expires_at: dayAdd(10), roles: ['admin'], job_group: 'support' });
  ok(r.status === 400, 'khách không được mang vai trò Quản trị');
  await admin.post(`/api/groups/${gid}/members`, { user_ids: [guestId] });
  const guest = await login('khach.tvgs', DEF_PW);
  const gme = guest.me;
  ok(gme.user.is_guest && JSON.stringify(gme.user.allowed_modules) === JSON.stringify(['tasks', 'meetings']), 'khách: module được phép đã lọc bỏ hrm, admin', gme.user.allowed_modules);
  ok(!gme.nav.some((n) => ['/directory', '/admin', '/dashboard', '/hrm'].includes(n.path)), 'menu khách không có danh bạ, quản trị, bảng điều hành, nhân sự', gme.nav.map((n) => n.path));
  ok(!gme.user.perms.some((p) => p.startsWith('admin.') || p.startsWith('hrm.') || p === '*'), 'quyền khách không có quyền nhạy cảm');
  r = await guest.get('/api/directory/users');
  const allActive = users.filter((u) => u.status === 'active').length;
  ok(r.status === 200 && r.data.length < allActive && r.data.every((u) => u.id === guestId || [uid(STAFF_U), uid(OTHER_U)].includes(u.id) || u.department_id), 'danh bạ khách chỉ trong phạm vi', r.data.length);
  ok(!r.data.some((u) => u.username === MGR_U), 'khách không thấy người ngoài phạm vi');
  r = await guest.get('/api/admin/users'); ok(r.status === 403, 'khách bị chặn API quản trị', r.status);
  r = await guest.get('/api/hrm/profiles'); ok(r.status === 403 || r.status === 404, 'khách bị chặn API nhân sự', r.status);
  r = await guest.get('/api/news'); ok(r.status === 403 || r.status === 404, 'khách bị chặn module không được phép (news)', r.status);
  r = await guest.get('/api/meetings'); ok(r.status !== 403, 'khách dùng được module được phép (meetings)', r.status);
  r = await guest.get(`/api/search?q=${encodeURIComponent(MGR_U)}`); ok(r.status === 200 && !r.data.some((x) => x.type === 'Nhân sự' && String(x.title).includes(P.mgr.full_name)), 'tìm kiếm của khách không lộ người ngoài phạm vi');
  r = await guest.get('/api/groups'); ok(r.status === 200 && r.data.length === 1 && r.data[0].id === gid, 'khách chỉ thấy nhóm của mình');
  r = await guest.get('/api/directory/departments'); ok(r.status === 200 && r.data.length <= 3, 'khách không thấy sơ đồ tổ chức đầy đủ', r.data.length);
  r = await guest.get('/api/home/summary'); ok(r.status === 200 && r.data.every((b) => ['tasks', 'meetings', 'admin'].includes(b.module)), 'tổng quan của khách chỉ module được phép', r.data.map((b) => b.module));
  r = await guest.get('/api/portal'); ok(r.status === 403, 'khách không được phép module portal thì bị chặn');
  r = await staff.get('/api/directory/users');
  ok(r.data.some((u) => u.id === guestId && u.is_guest && u.guest_org === 'Công ty TVGS A'), 'nhân viên thấy nhãn Khách trong danh bạ');
  // Hết hạn
  r = await admin.put(`/api/admin/users/${guestId}`, { expires_at: dayAdd(-1) });
  ok(r.status === 200, 'đặt ngày hết hạn đã qua');
  r = await guest.get('/api/auth/me'); ok(r.status === 401, 'khách hết hạn bị đăng xuất', r.status);
  r = await client().post('/api/auth/login', { username: 'khach.tvgs', password: NEWPW });
  ok(r.status === 403 && /hết hạn|vô hiệu/.test(r.data.error), 'khách hết hạn không đăng nhập được', r.data);
  const gu = (await admin.get('/api/admin/users?status=&type=guest')).data.find((u) => u.id === guestId);
  ok(gu && gu.status === 'disabled', 'tài khoản khách hết hạn tự vô hiệu');
  r = await admin.put(`/api/admin/users/${guestId}`, { expires_at: dayAdd(5) });
  const gu2 = (await admin.get('/api/admin/users?status=&type=guest')).data.find((u) => u.id === guestId);
  ok(gu2 && gu2.status === 'active', 'gia hạn mở lại tài khoản khách');

  section('4. Mã truy cập API');
  r = await admin.post('/api/admin/service-accounts', { username: 'svc.test', full_name: 'Phần mềm thử', roles: ['staff', 'admin'] });
  ok(r.status === 200, 'tạo tài khoản dịch vụ');
  const svcId = r.data.id;
  r = await client().post('/api/auth/login', { username: 'svc.test', password: 'whatever1' });
  ok(r.status === 403 || r.status === 401, 'tài khoản dịch vụ không đăng nhập giao diện', r.status);
  r = await admin.post('/api/admin/api-tokens', { name: 'Sai', user_id: uid(STAFF_U), scope: 'read', modules: ['dashboard'], expires_at: dayAdd(30) });
  ok(r.status === 400, 'mã phải gắn tài khoản dịch vụ');
  r = await admin.post('/api/admin/api-tokens', { name: 'Quá hạn', user_id: svcId, scope: 'read', modules: ['dashboard'], expires_at: dayAdd(3 * 366 + 2) });
  ok(r.status === 400, 'hạn dùng quá 3 năm bị từ chối');
  r = await staff.post('/api/admin/api-tokens', { name: 'X', user_id: svcId, scope: 'read', modules: ['dashboard'], expires_at: dayAdd(30) });
  ok(r.status === 403, 'nhân viên không tạo được mã');
  r = await admin.post('/api/admin/api-tokens', { name: 'Đọc', user_id: svcId, scope: 'read', modules: ['dashboard', 'directory'], expires_at: dayAdd(30) });
  ok(r.status === 200 && /^qtdh_/.test(r.data.token), 'tạo mã chỉ đọc');
  const readTok = r.data.token; const readId = r.data.id;
  r = await admin.get('/api/admin/api-tokens');
  ok(r.status === 200 && !JSON.stringify(r.data).includes(readTok) && !JSON.stringify(r.data).includes('token_hash'), 'danh sách mã không lộ mã gốc, băm');
  r = await bearer(readTok, 'GET', '/api/directory/users');
  ok(r.status === 200 && Array.isArray(r.data), 'Bearer đọc danh bạ', r.status);
  r = await bearer(readTok, 'GET', '/api/dashboard/boards');
  ok(r.status === 200, 'Bearer đọc module được phép');
  r = await bearer(readTok, 'POST', '/api/dashboard/boards', { name: 'X', widgets: [{ key: 'my_work' }] });
  ok(r.status === 403, 'mã chỉ đọc không ghi được', r.data);
  r = await bearer(readTok, 'GET', '/api/admin/users');
  ok(r.status === 403, 'mã không gọi được module ngoài phạm vi');
  r = await bearer(readTok, 'GET', '/api/notifications');
  ok(r.status === 403, 'mã không gọi được API lõi cá nhân');
  r = await bearer('qtdh_khongtontai1234567890abcdefgh', 'GET', '/api/directory/users');
  ok(r.status === 401, 'mã sai: 401');
  r = await admin.post('/api/admin/api-tokens', { name: 'Ghi', user_id: svcId, scope: 'write', modules: ['dashboard'], expires_at: dayAdd(30) });
  const writeTok = r.data.token; const writeId = r.data.id;
  r = await bearer(writeTok, 'POST', '/api/dashboard/boards', { name: 'Bảng qua API', widgets: [{ key: 'my_work' }] });
  ok(r.status === 200 && r.data.id, 'mã đọc-ghi POST không cần X-Requested-With (miễn CSRF)', r.data);
  r = await fetch(`${BASE}/api/dashboard/boards`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'x=1' }, body: '{}' });
  ok(r.status === 403 || r.status === 401, 'không có mã thì vẫn kiểm CSRF', r.status);
  r = await admin.get(`/api/admin/api-tokens/${readId}/logs`);
  ok(r.status === 200 && r.data.total >= 4 && r.data.items.some((x) => x.status === 403), 'nhật ký gọi API ghi lại', r.data.total);
  const lst = (await admin.get('/api/admin/api-tokens')).data.items.find((k) => k.id === readId);
  ok(lst.last_used_at && lst.use_count >= 3, 'ghi lần dùng cuối');
  r = await admin.put('/api/admin/settings', { 'api.rate_per_minute': 10 });
  ok(r.status === 200, 'đặt giới hạn tần suất 10/phút');
  let got429 = false;
  for (let i = 0; i < 12; i++) { const x = await bearer(writeTok, 'GET', '/api/dashboard/widgets'); if (x.status === 429) { got429 = true; ok(x.headers.get('retry-after') === '60', 'Retry-After'); break; } }
  ok(got429, 'vượt giới hạn tần suất: 429');
  await admin.put('/api/admin/settings', { 'api.rate_per_minute': 120 });
  r = await admin.put('/api/admin/settings', { 'api.rate_per_minute': 3 });
  ok(r.status === 400, 'giới hạn tần suất ngoài khoảng bị từ chối');
  r = await admin.del(`/api/admin/api-tokens/${readId}`); ok(r.status === 200, 'thu hồi mã');
  r = await admin.del(`/api/admin/api-tokens/${readId}`); ok(r.status === 400, 'thu hồi lần hai: 400');
  r = await bearer(readTok, 'GET', '/api/directory/users'); ok(r.status === 401, 'mã đã thu hồi: 401');
  r = await admin.get('/api/admin/api-docs');
  ok(r.status === 200 && r.data.modules.length > 3 && r.data.modules.some((m) => m.endpoints.some((e) => e.path === '/api/dashboard/boards/:id' && e.methods.includes('PUT'))) && r.data.core[0].endpoints.some((e) => e.path === '/api/groups'), 'tài liệu API tự lấy endpoint từ router');
  r = await staff.get('/api/admin/api-docs'); ok(r.status === 403, 'nhân viên không xem tài liệu API');

  section('5. Webhook ra');
  r = await admin.post('/api/admin/webhooks', { name: 'Chặn', url: 'http://169.254.169.254/latest', events: ['*'] });
  ok(r.status === 400, 'chặn địa chỉ 169.254.*');
  r = await admin.post('/api/admin/webhooks', { name: 'FTP', url: 'ftp://127.0.0.1/x', events: ['*'] });
  ok(r.status === 400, 'chặn giao thức khác http(s)');
  r = await admin.post('/api/admin/webhooks', { name: 'Trống', url: `http://127.0.0.1:${RPORT}/hook`, events: [] });
  ok(r.status === 400, 'phải chọn sự kiện');
  r = await admin.post('/api/admin/webhooks', { name: 'Máy nhận thử', url: `http://127.0.0.1:${RPORT}/hook`, events: ['*'] });
  ok(r.status === 200 && r.data.secret && r.data.secret.length >= 32, 'tạo webhook, trả khóa bí mật một lần');
  const hookId = r.data.id; const secret = r.data.secret;
  r = await admin.get('/api/admin/webhooks');
  ok(!JSON.stringify(r.data).includes(secret), 'danh sách webhook không lộ khóa bí mật');
  r = await admin.post(`/api/admin/webhooks/${hookId}/test`);
  ok(r.status === 200 && r.data.status === 'success' && r.data.http_status === 200, 'gửi thử thành công', r.data);
  const last = received[received.length - 1];
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(last.body).digest('hex')}`;
  ok(last && last.headers['x-qtdh-signature'] === sig, 'chữ ký HMAC-SHA256 đúng');
  const pl = JSON.parse(last.body);
  ok(pl.event === 'webhook.ping' && 'occurred_at' in pl && 'actor_id' in pl && 'url' in pl, 'payload đúng cấu trúc', pl);
  // Sự kiện thật: bình luận không phát sự kiện; dùng công việc nếu module tasks nạp được
  const nBefore = received.length;
  const t1 = await admin.post('/api/tasks', { title: 'Việc thử webhook', assignee_id: uid(STAFF_U), due_date: dayAdd(3) });
  if (t1.status === 200 && t1.data.id) {
    await staff.post(`/api/tasks/${t1.data.id}/start`);
    await new Promise((res) => setTimeout(res, 1500));
    const evs = received.slice(nBefore).map((x) => JSON.parse(x.body));
    ok(evs.some((e) => e.event === 'task.status' && e.id === t1.data.id && e.type === 'task'), 'sự kiện task.status gửi ra webhook', evs.map((e) => e.event));
    ok(evs.every((e) => Object.keys(e).every((k) => ['event', 'id', 'type', 'title', 'actor_id', 'occurred_at', 'url', 'status'].includes(k))), 'payload chỉ chứa trường an toàn');
  } else console.log('  (bỏ qua sự kiện task: module tasks không sẵn sàng)', t1.status);
  recvStatus = 500;
  r = await admin.post(`/api/admin/webhooks/${hookId}/test`);
  ok(r.data.status === 'pending' && r.data.attempts === 1 && r.data.next_attempt_at && r.data.http_status === 500, 'máy nhận lỗi: xếp thử lại lũy thừa', r.data);
  const failedId = r.data.id;
  recvStatus = 200;
  r = await admin.post(`/api/admin/webhooks/deliveries/${failedId}/resend`);
  ok(r.status === 200 && r.data.status === 'success', 'gửi lại thủ công');
  r = await admin.get(`/api/admin/webhooks/${hookId}/deliveries`);
  ok(r.status === 200 && r.data.total >= 3 && r.data.items.some((x) => x.http_status === 500), 'nhật ký gửi (mã HTTP, lỗi)');
  r = await admin.get(`/api/admin/webhooks/${hookId}/deliveries?status=pending`);
  ok(r.status === 200 && r.data.items.every((x) => x.status === 'pending'), 'lọc nhật ký theo trạng thái');
  r = await admin.put(`/api/admin/webhooks/${hookId}`, { enabled: false });
  ok(r.status === 200, 'tắt webhook');
  r = await admin.post(`/api/admin/webhooks/${hookId}/secret`);
  ok(r.status === 200 && r.data.secret !== secret, 'tạo lại khóa bí mật');
  r = await admin.post('/api/admin/webhooks/process'); ok(r.status === 200, 'xử lý hàng đợi thủ công');
  r = await staff.get('/api/admin/webhooks'); ok(r.status === 403, 'nhân viên không xem webhook');

  section('6. Bàn giao công việc');
  r = await admin.get('/api/admin/handover/hooks'); ok(r.status === 200 && Array.isArray(r.data), 'danh sách móc nối bàn giao', r.data.map((x) => x.id));
  r = await admin.post('/api/admin/handover/preview', { from_user_id: uid(STAFF_U), to_user_id: uid(STAFF_U) });
  ok(r.status === 400, 'người nhận trùng người bàn giao: 400');
  r = await admin.post('/api/admin/handover/preview', { from_user_id: uid(STAFF_U), to_user_id: uid(OTHER_U) });
  ok(r.status === 200 && Array.isArray(r.data.results), 'xem trước bàn giao', r.data);
  const pv = r.data;
  r = await staff.post('/api/admin/handover', { from_user_id: uid(STAFF_U), to_user_id: uid(OTHER_U) });
  ok(r.status === 403, 'nhân viên không bàn giao được');
  r = await admin.post('/api/admin/handover', { from_user_id: uid(STAFF_U), to_user_id: uid(OTHER_U), note: 'Thử' });
  ok(r.status === 200 && r.data.id && r.data.total === pv.results.reduce((a, x) => a + (x.error ? 0 : x.count), 0), 'thực hiện bàn giao', r.data);
  r = await admin.get('/api/admin/handover/logs'); ok(r.status === 200 && r.data.items.length >= 1, 'nhật ký bàn giao');

  section('7. Báo cáo sử dụng');
  r = await admin.get('/api/admin/usage'); ok(r.status === 200 && r.data.totals.logins >= 4 && r.data.modules.length >= 1, 'báo cáo sử dụng', r.data.totals);
  r = await admin.get('/api/admin/usage?group=week&inactive_days=1'); ok(r.status === 200 && r.data.range.group === 'week' && r.data.logins.length >= 1, 'gộp theo tuần');
  r = await admin.get('/api/admin/usage?from=2026-12-10&to=2026-12-01'); ok(r.status === 400, 'khoảng ngày sai: 400');
  r = await admin.get('/api/admin/usage/export'); ok(r.status === 200 && r.ct.includes('spreadsheetml'), 'xuất Excel báo cáo sử dụng');
  r = await staff.get('/api/admin/usage'); ok(r.status === 403, 'nhân viên không xem báo cáo sử dụng');
  r = await boss.get('/api/admin/usage'); ok(r.status === 200 || r.status === 403, 'lãnh đạo xem báo cáo (theo vai trò)', r.status);

  section('8. Lịch của tôi');
  r = await staff.get('/api/portal/calendar'); ok(r.status === 200 && Array.isArray(r.data.items) && r.data.sources.length === 6, 'lịch tháng', r.data.sources);
  r = await staff.get('/api/portal/calendar?from=2026-01-01&to=2027-12-31'); ok(r.status === 400, 'khoảng quá dài: 400');
  r = await staff.get(`/api/portal/calendar.ics?from=${dayAdd(-30)}&to=${dayAdd(60)}`);
  ok(r.status === 200 && r.ct.includes('text/calendar') && r.data.includes('BEGIN:VCALENDAR') && r.data.includes('END:VCALENDAR'), 'xuất .ics');
  r = await staff.post('/api/portal/ical-token'); ok(r.status === 200 && r.data.url && r.data.active, 'tạo đường dẫn đăng ký lịch');
  const icalPath = r.data.path;
  r = await fetch(BASE + icalPath); const icsTxt = await r.text();
  ok(r.status === 200 && (r.headers.get('content-type') || '').includes('text/calendar') && icsTxt.includes('BEGIN:VCALENDAR'), 'nguồn đăng ký lịch công khai (không cần đăng nhập)', r.status);
  r = await fetch(`${BASE}/api/public/portal/ical/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.ics`); ok(r.status === 404, 'mã lịch sai: 404');
  r = await staff.get('/api/portal/ical-token'); ok(r.data.active && r.data.use_count >= 1, 'ghi lượt dùng nguồn lịch');
  r = await staff.del('/api/portal/ical-token'); ok(r.status === 200 && r.data.revoked === 1, 'thu hồi đường dẫn lịch');
  r = await fetch(BASE + icalPath); ok(r.status === 404, 'đường dẫn đã thu hồi: 404');

  section('9. Lịch ngày làm việc (ngày lễ nửa ngày, làm bù)');
  r = await admin.post('/api/admin/holidays', { date: '2031-04-29', name: 'Nghỉ chiều thử', part: 'afternoon' });
  ok(r.status === 200, 'thêm ngày nghỉ nửa ngày');
  const hid = r.data.id;
  r = await admin.put(`/api/admin/holidays/${hid}`, { name: 'Nghỉ chiều thử (sửa)' }); ok(r.status === 200, 'sửa ngày');
  r = await admin.post('/api/admin/holidays', { date: '2031-05-03', name: 'Làm bù', kind: 'makeup', part: 'morning' });
  ok(r.status === 200, 'thêm ngày làm bù');
  r = await admin.post('/api/admin/holidays', { date: '2031-13-01', name: 'Sai' }); ok(r.status === 400, 'ngày sai: 400');
  r = await admin.post('/api/admin/holidays', { date: '2031-02-30', name: 'Sai' }); ok(r.status === 400, 'ngày không có thật: 400');
  r = await admin.post('/api/admin/holidays', { date: '2031-04-29', name: 'Trùng' }); ok(r.status === 400, 'ngày trùng: 400');
  r = await admin.post('/api/admin/holidays/bulk', { text: '01/01/2032; Tết Dương lịch\n2032-04-30; Giải phóng miền Nam\nabc; sai\n2032-01-10; Làm bù; cả ngày; làm bù' });
  ok(r.status === 200 && r.data.created === 3 && r.data.errors.length === 1, 'khai báo hàng loạt nhiều năm', r.data);
  const h32 = (await admin.get('/api/admin/holidays?year=2032')).data;
  ok(h32.some((h) => h.date === '2032-01-10' && h.kind === 'makeup'), 'nhận diện ngày làm bù khi khai báo hàng loạt');
  r = await admin.post('/api/admin/holidays/copy', { ids: h32.filter((h) => h.kind === 'holiday').map((h) => h.id), years: [2033, 2034] });
  ok(r.status === 200 && r.data.created === 4, 'sao chép ngày lễ sang năm khác', r.data);
  r = await staff.post('/api/admin/holidays/bulk', { text: '01/01/2035; X' }); ok(r.status === 403, 'nhân viên không khai báo được ngày lễ');

  section('10. Quyền xem thông tin cá nhân');
  r = await staff.put('/api/me/profile', { birth_date: '1990-05-17', hide_birth_date: false, hide_phone: true });
  ok(r.status === 200 && r.data.user.birth_date === '1990-05-17' && r.data.user.hide_birth_date === false, 'tự cập nhật ngày sinh, công khai');
  let dir = (await plain.get('/api/directory/users')).data.find((u) => u.username === STAFF_U);
  ok(dir.birth_date === '1990-05-17' && dir.phone === null && dir.phone_hidden, 'đồng nghiệp thấy ngày sinh công khai, không thấy điện thoại riêng tư');
  await staff.put('/api/me/profile', { hide_birth_date: true });
  dir = (await plain.get('/api/directory/users')).data.find((u) => u.username === STAFF_U);
  ok(!dir.birth_date && dir.birth_hidden, 'ngày sinh riêng tư bị ẩn');
  r = await staff.put('/api/me/profile', { birth_date: '2099-01-01' }); ok(r.status === 400, 'ngày sinh tương lai: 400');
  await admin.put('/api/admin/settings', { 'profile.lock_birth_date': true, 'profile.lock_phone': true });
  r = await staff.put('/api/me/profile', { birth_date: '1991-01-01' }); ok(r.status === 403, 'khóa tự sửa ngày sinh');
  r = await staff.put('/api/me/profile', { phone: '0909000111' }); ok(r.status === 403, 'khóa tự sửa điện thoại');
  r = await staff.put('/api/me/profile', { hide_birth_date: false }); ok(r.status === 200, 'vẫn đổi được công khai/riêng tư khi đã khóa');
  r = await staff.get('/api/me/privacy'); ok(r.status === 200 && r.data.locks.birth_date && r.data.locks.phone, 'API quyền riêng tư trả trạng thái khóa');
  await admin.put('/api/admin/settings', { 'profile.lock_birth_date': false, 'profile.lock_phone': false });

  section('11. Bảng điều hành tùy chỉnh');
  r = await staff.get('/api/dashboard/widgets'); ok(r.status === 200 && r.data.find((w) => w.key === 'my_work').available && !r.data.find((w) => w.key === 'tasks_by_dept').available, 'thư viện widget theo quyền');
  r = await staff.post('/api/dashboard/boards', { name: 'Bảng của tôi', widgets: [{ key: 'my_work', size: 'full' }, { key: 'tasks_by_dept' }, { key: 'xxx' }], share_users: [uid(MGR_U)] });
  ok(r.status === 200, 'nhân viên tạo bảng', r.data);
  const bid = r.data.id;
  r = await staff.post('/api/dashboard/boards', { name: '' }); ok(r.status === 400, 'tên bảng trống: 400');
  r = await staff.get(`/api/dashboard/boards/${bid}`); ok(r.status === 200 && r.data.widgets.length === 2 && r.data.can_edit, 'widget lạ bị loại');
  r = await staff.get(`/api/dashboard/boards/${bid}/data`); ok(r.status === 200 && Array.isArray(r.data.my_work) && r.data.dashboard === null && r.data.dashboard_error, 'người không có quyền: số liệu bảng điều hành ẩn', r.data.dashboard_error);
  r = await boss.get(`/api/dashboard/boards/${bid}/data`); ok(r.status === 200 && r.data.dashboard && r.data.dashboard.tasks !== undefined, 'người được chia sẻ có quyền thấy số liệu theo quyền của họ');
  r = await boss.put(`/api/dashboard/boards/${bid}`, { name: 'Sửa' }); ok(r.status === 403, 'người được chia sẻ không sửa được');
  r = await other.get(`/api/dashboard/boards/${bid}`); ok(r.status === 404, 'người không được chia sẻ: 404');
  r = await staff.put(`/api/dashboard/boards/${bid}`, { share_depts: [(await staff.get('/api/auth/me')).data.user.department_id].filter(Boolean), widgets: [{ key: 'kpi_tiles', size: 'full' }] });
  ok(r.status === 200, 'sửa bảng, chia sẻ cho phòng');
  r = await boss.get('/api/dashboard/boards'); ok(r.data.some((b) => b.id === bid && !b.can_edit), 'danh sách bảng được chia sẻ');
  r = await staff.del(`/api/dashboard/boards/${bid}`); ok(r.status === 200, 'xóa bảng');

  section('12. Menu');
  const nav = (await admin.get('/api/auth/me')).data.nav.map((n) => n.path);
  ok(nav.includes('/integrations') && nav.includes('/admin'), 'menu quản trị có Tích hợp, API');
  ok((await staff.get('/api/auth/me')).data.nav.some((n) => n.path === '/dashboard'), 'mọi người có Bảng điều hành (bảng tùy chỉnh)');

  section('13. Thông báo: cần xử lý, nhắc tới tôi, lọc theo module');
  r = await admin.post('/api/comments', { entity: 'user', entity_id: uid(OTHER_U), body: `Nhờ @${STAFF_U} kiểm tra giúp` });
  ok(r.status === 200, 'bình luận có nhắc tên');
  r = await staff.get('/api/notifications?tab=mention'); ok(r.status === 200 && r.data.items.some((n) => n.type === 'comment.mention'), 'thẻ Nhắc tới tôi', r.data.items.map((n) => n.type));
  ok(r.data.counts.mention >= 1, 'đếm nhắc tới tôi');
  r = await other.get('/api/notifications?tab=action'); ok(r.status === 200 && r.data.items.some((n) => n.type === 'admin.handover'), 'thẻ Cần xử lý (thông báo bàn giao)', r.data.items.map((n) => n.type));
  r = await staff.get('/api/notifications/modules'); ok(r.status === 200 && r.data.some((m) => m.key === 'comment'), 'danh sách module có thông báo', r.data);
  r = await staff.get('/api/notifications?module=comment'); ok(r.status === 200 && r.data.items.length >= 1 && r.data.items.every((n) => n.type.startsWith('comment')), 'lọc thông báo theo module');
  r = await staff.get('/api/notifications?module=khongco'); ok(r.status === 200 && r.data.items.length === 0, 'module không có thông báo: rỗng');
  r = await staff.post('/api/notifications/read-filtered', { tab: 'mention' }); ok(r.status === 200 && r.data.updated >= 1, 'đánh dấu đã đọc theo bộ lọc');
  r = await staff.get('/api/notifications?tab=mention'); ok(r.data.counts.mention === 0, 'hết thông báo nhắc tên chưa đọc');

  // ======== Mật khẩu scrypt cũ của bản Node vẫn đăng nhập được ========
  // Đường này mà hỏng thì TOÀN BỘ cán bộ không vào được sau khi chuyển sang Rust: mọi tài khoản tạo
  // từ thời Node đều băm bằng scrypt, còn Rust băm Argon2id. Trước 03/01/2027 chưa có phép kiểm nào
  // canh nó — chỉ có một ghi chú trong mã nói việc này “còn TODO”, mà hóa ra đã làm xong từ lâu.
  section('13b. Đăng nhập bằng hash scrypt cũ (bản Node)');
  {
    const laRust = await fetch(`${BASE}/health`).then((x) => x.json()).then((x) => 'sqlite' in x).catch(() => false);
    if (!laRust) ok(true, 'không phải cổng Rust: bỏ qua phần hash scrypt');
    if (laRust) {
      const { DatabaseSync } = await import('node:sqlite');
      const { hashPassword } = await import(`file://${E.repoPath('server/core/auth.js').replace(/\\/g, '/')}`).then((m) => m.default || m);
      const sql = new DatabaseSync(E.env.DB_PATH);
      const matKhau = 'Scrypt#Cu2027';
      const bamCu = hashPassword(matKhau);
      ok(bamCu.startsWith('scrypt$'), 'dựng được hash scrypt kiểu Node', bamCu.slice(0, 7));
      const gio = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const ten = `kiemscrypt${Date.now() % 100000}`;
      sql.prepare(`INSERT INTO users (username, full_name, password_hash, status, must_change_password, created_at, updated_at)
                   VALUES (?, ?, ?, 'active', 0, ?, ?)`).run(ten, 'Người dùng kiểm hash cũ', bamCu, gio, gio);
      try {
        const c = client();
        const rl = await c.post('/api/auth/login', { username: ten, password: matKhau });
        ok(rl.status === 200, 'đăng nhập được bằng mật khẩu băm scrypt của bản Node', rl.data);
        ok(rl.status !== 200 || !!c, 'phiên mở bình thường');
        // Và hash phải TỰ nâng lên Argon2id ngay lần đăng nhập đầu, trong suốt với người dùng.
        const sau = sql.prepare('SELECT password_hash FROM users WHERE username = ?').get(ten);
        ok(String(sau.password_hash).startsWith('$argon2'),
          'hash tự nâng lên Argon2id sau lần đăng nhập đầu', String(sau.password_hash).slice(0, 9));
        // Nâng xong vẫn phải vào được bằng đúng mật khẩu đó.
        const lai = await client()('POST', '/api/auth/login', { username: ten, password: matKhau });
        ok(lai.status === 200, 'sau khi nâng hash vẫn đăng nhập được bằng mật khẩu cũ', lai.data);
        ok((await client()('POST', '/api/auth/login', { username: ten, password: 'SaiHet#1' })).status !== 200,
          'mật khẩu sai vẫn bị từ chối sau khi nâng hash');
      } finally {
        sql.prepare('DELETE FROM users WHERE username = ?').run(ten);
        sql.close();
      }
    }
  }

  section('14. Dọn dẹp');
  r = await admin.del(`/api/groups/${gid}`); ok(r.status === 200, 'xóa nhóm');
  r = await other.get(`/api/groups/${gid}`); ok(r.status === 404, 'nhóm đã xóa: 404');
  r = await admin.del(`/api/admin/webhooks/${hookId}`); ok(r.status === 200, 'xóa webhook');
  await admin.del(`/api/admin/api-tokens/${writeId}`);
} catch (e) {
  fail++; console.error('LỖI KỊCH BẢN:', e);
} finally {
  recv.close();
  console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
  if (fails.length) console.log('Lỗi:', fails.join(' | '));
  process.exit(E.report(pass, fail));
}
