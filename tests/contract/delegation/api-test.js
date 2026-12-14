// Kiểm thử API Ủy quyền: tạo, trùng, vòng tròn, phạm vi xem, hủy, xuất CSV. node api-test.js
const { client, login, ok, summary, E } = require('./lib');
const PW = E.env.DEFAULT_PW; const NPW = E.env.TEST_PW;
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
(async () => {
  const admin = await login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const P = await E.personas();
  const a = await login(P.staff.username, PW, NPW);
  const b = await login(P.staff2.username, PW, NPW);
  const c = await login(P.staff3.username, PW, NPW);
  const A = P.staff.id; const B = P.staff2.id; const C = P.staff3.id;
  let r;

  // Cổng chung: tài khoản chưa đổi mật khẩu và tài khoản khách không dùng được phân hệ (tài khoản tự tạo, dữ liệu giả).
  const stamp = Date.now() % 1e7;
  const signIn = async (username) => { const x = client(); const l = await x.post('/api/auth/login', { username, password: PW }); ok(l.status === 200, `đăng nhập ${username}`, l.data); return x; };
  r = await admin.post('/api/admin/users', { username: `dl.moi${stamp}`, full_name: 'Người thử mới' }); ok(r.status === 200, 'tạo tài khoản mới', r.data);
  const fresh = await signIn(`dl.moi${stamp}`);
  r = await fresh.get('/api/delegation/meta'); ok(r.status === 403 && r.data.details && r.data.details.code === 'MUST_CHANGE_PASSWORD', 'chưa đổi mật khẩu bị chặn', r.data);
  r = await admin.post('/api/admin/users', { username: `dl.khach${stamp}`, full_name: 'Khách thử', account_type: 'guest', expires_at: day(30), allowed_modules: ['delegation'] }); ok(r.status === 200, 'tạo tài khoản khách', r.data);
  const guest = await login(`dl.khach${stamp}`, PW, NPW);
  r = await guest.get('/api/delegation'); ok(r.status === 403, 'khách không xem được', r.data);
  r = await guest.post('/api/delegation', { delegate_id: B, end_at: day(3), scopes: ['requests'] }); ok(r.status === 403, 'khách không tạo được', r.data);

  r = await a.get('/api/delegation/meta'); ok(r.status === 200 && r.data.canManage === false && r.data.scopes.requests && r.data.statuses.active, 'meta', r.data);
  r = await admin.get('/api/delegation/meta'); ok(r.data.canManage === true, 'meta quản trị', r.data);

  r = await a.post('/api/delegation', { end_at: day(3), scopes: ['requests'] }); ok(r.status === 400, 'Thiếu người nhận', r.data);
  r = await a.post('/api/delegation', { delegate_id: A, end_at: day(3), scopes: ['requests'] }); ok(r.status === 400, 'Ủy quyền cho chính mình', r.data);
  r = await a.post('/api/delegation', { delegate_id: B, end_at: day(3), scopes: ['xyz'] }); ok(r.status === 400, 'Phạm vi không hợp lệ', r.data);
  r = await a.post('/api/delegation', { delegate_id: B, end_at: day(-2), scopes: ['requests'] }); ok(r.status === 400, 'Kết thúc trong quá khứ', r.data);
  r = await a.post('/api/delegation', { delegate_id: B, end_at: day(500), scopes: ['requests'] }); ok(r.status === 400, 'Quá 01 năm', r.data);
  r = await a.post('/api/delegation', { delegate_id: 999999, end_at: day(3), scopes: ['requests'] }); ok(r.status === 400, 'Người nhận không tồn tại', r.data);
  r = await a.post('/api/delegation', { principal_id: C, delegate_id: B, end_at: day(3), scopes: ['requests'] }); ok(r.status === 403, 'Không được tạo hộ', r.data);

  r = await a.post('/api/delegation', { delegate_id: B, end_at: day(5), scopes: ['requests', 'timeoff', 'requests'], note: 'Đi công tác' });
  ok(r.status === 200 && r.data.state === 'active' && Array.isArray(r.data.warnings) && r.data.warnings.length === 0, 'Tạo ủy quyền', r.data); const D1 = r.data.id;
  r = await a.post('/api/delegation', { delegate_id: B, end_at: day(4), scopes: ['timeoff'] }); ok(r.status === 409, 'Trùng thời gian, phạm vi', r.data);
  r = await b.post('/api/delegation', { delegate_id: A, end_at: day(4), scopes: ['requests'] }); ok(r.status === 409, 'Vòng tròn', r.data);
  r = await c.post('/api/delegation', { delegate_id: A, end_at: day(4), scopes: ['requests'] }); ok(r.status === 200 && r.data.warnings.length === 1, 'Cảnh báo người nhận đang ủy quyền', r.data); const D2 = r.data.id;
  r = await a.post('/api/delegation', { delegate_id: C, start_at: day(20), end_at: day(25), scopes: ['workflow'] }); ok(r.status === 200 && r.data.state === 'upcoming', 'Đặt trước', r.data); const D3 = r.data.id;

  r = await a.get(`/api/delegation/${D1}`);
  ok(r.status === 200 && r.data.state === 'active' && r.data.can_cancel === true && r.data.scopes.length === 2 && r.data.principal_name && r.data.delegate_name && r.data.end_at.endsWith('23:59:59'), 'Chi tiết', r.data);
  r = await c.get(`/api/delegation/${D1}`); ok(r.status === 403, 'Người ngoài không xem được', r.data);
  r = await a.get('/api/delegation/999999'); ok(r.status === 404, 'Không tồn tại', r.data);
  r = await c.get('/api/delegation?scope=all'); ok(r.status === 403, 'Xem toàn bộ cần quyền', r.data);
  r = await admin.get('/api/delegation?scope=all'); ok(r.status === 200 && [D1, D2, D3].every((i) => r.data.some((d) => d.id === i)), 'Quản trị xem toàn bộ', r.data);
  r = await b.get('/api/delegation?scope=mine'); ok(r.status === 200 && r.data.length === 0, 'mine của người nhận rỗng', r.data);
  r = await b.get('/api/delegation?scope=received'); ok(r.data.length === 1 && r.data[0].id === D1, 'received', r.data);
  r = await a.get('/api/delegation?status=upcoming'); ok(r.data.length === 1 && r.data[0].id === D3, 'lọc sắp hiệu lực', r.data);
  r = await a.get('/api/delegation?scope_code=workflow'); ok(r.data.length === 1 && r.data[0].id === D3, 'lọc phạm vi', r.data);
  r = await a.get('/api/delegation?q=c%C3%B4ng%20t%C3%A1c'); ok(r.data.length === 1 && r.data[0].id === D1, 'tìm theo ghi chú', r.data);
  r = await a.get('/api/delegation/current'); ok(r.status === 200 && r.data.given.length === 2 && r.data.received.length === 1, 'current', r.data);
  const csv = await a('GET', '/api/delegation?format=csv', undefined, { raw: true }); ok(csv.status === 200 && csv.buf.toString('utf8').includes('Đi công tác'), 'Xuất CSV', csv.status);

  r = await b.get('/api/notifications'); ok(r.status === 200 && JSON.stringify(r.data).includes('delegation'), 'Người nhận có thông báo', r.data);
  r = await c.post(`/api/delegation/${D1}/cancel`, {}); ok(r.status === 403, 'Người ngoài không hủy được', r.data);
  r = await b.post(`/api/delegation/${D1}/cancel`, { reason: 'Đã về' }); ok(r.status === 200 && r.data.ok, 'Người nhận hủy', r.data);
  r = await a.post(`/api/delegation/${D1}/cancel`, {}); ok(r.status === 400, 'Không hủy lần hai', r.data);
  r = await a.get(`/api/delegation/${D1}`); ok(r.data.state === 'cancelled' && r.data.can_cancel === false && r.data.cancel_reason === 'Đã về' && r.data.cancelled_by === B, 'Sau hủy', r.data);
  r = await admin.post('/api/delegation', { principal_id: B, delegate_id: C, end_at: day(2), scopes: ['requests'] }); ok(r.status === 200, 'Quản trị tạo hộ', r.data);
  summary();
})().catch((e) => { console.error(e); process.exit(1); });
