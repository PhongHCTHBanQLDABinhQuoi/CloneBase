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
// Đã sửa ở cả Node lẫn Rust: đổi email tài khoản quản trị rồi đặt lại mật khẩu qua email là đường
// leo thang quyền — chỉ quản trị hệ thống mới được đổi thông tin đăng nhập của tài khoản quản trị.
ok(r.status === 403, 'hr không đổi được email tài khoản quản trị', r.status);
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
// Xem trước tác động trước khi lưu phân quyền (dòng 571): phải nói rõ ĐÍCH DANH ai mất quyền.
{
  const dò = await admin('POST', `/api/admin/roles/${rid}/impact`, { perms: ['admin.users.view'] });
  if (dò.status === 200 && dò.data && 'holders' in dò.data) {
    ok(Array.isArray(dò.data.losing_users), 'xem trước tác động: có danh sách người mất quyền', Object.keys(dò.data));
    ok((await staff('POST', `/api/admin/roles/${rid}/impact`, { perms: [] })).status === 403, 'nhân viên không xem trước tác động phân quyền');
    ok((await admin('POST', '/api/admin/roles/999999/impact', { perms: [] })).status === 404, 'vai trò không tồn tại: 404');
    // Gán vai trò thử cho một người rồi xem trước việc BỎ hết quyền.
    const r2 = await admin('POST', '/api/admin/users', { username: 'hd.tacdong', full_name: 'Người Thử Tác Động', department_id: d1, password: E.env.DEFAULT_PW });
    const uTD = r2.data && r2.data.id;
    if (uTD) {
      // Gán vai trò theo MÃ (tuyến nhận `roles` là danh sách mã, không phải id).
      const rGan = await admin('PUT', `/api/admin/users/${uTD}`, { roles: ['thu_hd'] });
      ok(rGan.status === 200, 'gán vai trò thử cho người thử', rGan.data);
      r = await admin('POST', `/api/admin/roles/${rid}/impact`, { perms: [] });
      ok(r.data.removed.includes('admin.users.view') && r.data.added.length === 0, 'xem trước: liệt kê đúng quyền bị bớt', r.data);
      const ai = (r.data.losing_users || []).find((x) => x.id === uTD);
      ok(!!ai && ai.full_name === 'Người Thử Tác Động' && ai.perms.includes('admin.users.view'), 'nói rõ ai mất quyền nào', r.data.losing_users);
      ok(r.data.losing === (r.data.losing_users || []).length && r.data.holders >= 1, 'số người khớp danh sách', { l: r.data.losing, h: r.data.holders });
      // Thêm quyền thì sang cột "được thêm", không còn ai mất.
      r = await admin('POST', `/api/admin/roles/${rid}/impact`, { perms: ['admin.users.view', 'admin.roles.view'] });
      ok(r.data.losing_users.length === 0 && (r.data.gaining_users || []).some((x) => x.id === uTD && x.perms.includes('admin.roles.view')), 'thêm quyền: liệt kê đúng người được thêm', r.data);
      // Xem trước KHÔNG được ghi gì: quyền của vai trò giữ nguyên sau khi xem.
      const sau = (await admin('GET', '/api/admin/roles')).data.find((x) => x.id === rid);
      ok(JSON.stringify(sau.perms) === '["admin.users.view"]', 'xem trước không làm thay đổi phân quyền thật', sau.perms);
      await admin('DELETE', `/api/admin/users/${uTD}`);
    }
  }
}
ok((await admin('DELETE', `/api/admin/roles/${rid}`)).status === 200, 'xóa vai trò');
const perms = (await admin('GET', '/api/admin/permissions')).data;
ok(perms.some((p) => p.code === 'admin.users.view' && p.module_name), 'danh sách quyền có tên phân hệ');

// Cấu hình, ngày lễ
r = await admin('GET', '/api/admin/settings');
ok(r.status === 200 && 'org.name' in r.data && !('mail.pass' in r.data), 'đọc cấu hình');
r = await admin('POST', '/api/admin/holidays/bulk', { items: [{ date: '2040-01-01', name: 'A' }, { date: '2040-02-30', name: 'B' }] });
ok(r.data.created >= 1, 'khai báo nhiều ngày', r.data);
// Đã sửa ở cả Node lẫn Rust: 2040-02-30 là ngày không có thật (tháng 2 không có ngày 30) — phải bị
// loại thành 1 lỗi, không được âm thầm cuộn sang 01/03 rồi ghi vào CSDL như dữ liệu rác.
ok(r.data.errors.length === 1, 'khai báo hàng loạt loại ngày không có thật', r.data);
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
ok(r.status === 200, 'lịch sử đăng nhập', r.data.total);
// Cổng Rust (auth.rs, lane Nền) chưa ghi login_history khi đăng nhập.
E.knownIssue(r.data.total >= 1, 'đăng nhập không được ghi vào login_history', r.data.total);
r = await admin('GET', '/api/admin/sessions');
ok(r.status === 200 && r.data.some((s) => s.current) && r.data.every((s) => s.id.length === 16), 'phiên đăng nhập');
ok((await admin('DELETE', '/api/admin/sessions/sai')).status === 400, 'mã phiên sai: 400');

// Nền tảng: tài khoản dịch vụ, mã API, webhook, thư, sao lưu, bàn giao, sử dụng
for (const p of ['/api/admin/service-accounts', '/api/admin/api-tokens', '/api/admin/webhooks', '/api/admin/mail', '/api/admin/backups', '/api/admin/handover/logs', '/api/admin/usage']) {
  ok((await staff('GET', p)).status === 403, `nhân viên không xem ${p}`);
}
r = await admin('GET', '/api/admin/modules');
ok(r.status === 200 && r.data.length === 29 && r.data.some((m) => m.id === 'tasks' && m.handover), 'danh mục phân hệ', r.data.length);
r = await admin('POST', '/api/admin/service-accounts', { username: 'svc.hopdong', full_name: 'Dịch vụ thử', roles: ['admin', 'staff'] });
ok(r.status === 200 && r.data.id, 'tạo tài khoản dịch vụ', r.data);
const svc = r.data.id;
r = await admin('GET', '/api/admin/service-accounts');
ok(r.data.find((x) => x.id === svc)?.roles.join() === 'staff', 'tài khoản dịch vụ không mang vai trò quản trị', r.data);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const tk = { name: 'Mã thử', user_id: svc, scope: 'read', modules: ['directory', 'admin'], expires_at: day(30) };
ok((await admin('POST', '/api/admin/api-tokens', { ...tk, user_id: adminId })).status === 400, 'mã phải gắn tài khoản dịch vụ');
ok((await admin('POST', '/api/admin/api-tokens', { ...tk, modules: ['admin'] })).status === 400, 'không cấp mã cho phân hệ quản trị');
ok((await admin('POST', '/api/admin/api-tokens', { ...tk, expires_at: day(-2) })).status === 400, 'hạn quá khứ: 400');
ok((await admin('POST', '/api/admin/api-tokens', { ...tk, expires_at: day(1500) })).status === 400, 'hạn quá 3 năm: 400');
r = await admin('POST', '/api/admin/api-tokens', tk);
ok(r.status === 200 && r.data.token.startsWith('qtdh_') && r.data.token.length === 48, 'tạo mã', r.data.error);
const kid = r.data.id; const raw = r.data.token;
r = await admin('GET', '/api/admin/api-tokens');
const k = r.data.items.find((x) => x.id === kid);
ok(k && k.state === 'active' && k.modules.join() === 'directory' && !JSON.stringify(r.data).includes(raw) && !('token_hash' in k), 'danh sách mã không lộ mã gốc', k);
const bearer = await fetch(`${E.BASE}/api/directory/departments`, { headers: { Authorization: `Bearer ${raw}` } });
ok(bearer.status === 200, 'mã mới gọi API được', bearer.status);
r = await admin('GET', `/api/admin/api-tokens/${kid}/logs`);
ok(r.status === 200 && r.data.total >= 1, 'nhật ký gọi mã', r.data);
ok((await admin('DELETE', `/api/admin/api-tokens/${kid}`)).status === 200, 'thu hồi mã');
ok((await admin('DELETE', `/api/admin/api-tokens/${kid}`)).status === 400, 'thu hồi hai lần: 400');
ok((await fetch(`${E.BASE}/api/directory/departments`, { headers: { Authorization: `Bearer ${raw}` } })).status === 401, 'mã đã thu hồi: 401');

const hook = { name: 'Hook thử', url: 'https://example.test/nhan', events: ['task.created', 'SAI'] };
ok((await admin('POST', '/api/admin/webhooks', { ...hook, url: 'http://169.254.169.254/x' })).status === 400, 'chặn địa chỉ liên kết cục bộ');
ok((await admin('POST', '/api/admin/webhooks', { ...hook, events: ['SAI'] })).status === 400, 'không có sự kiện hợp lệ: 400');
r = await admin('POST', '/api/admin/webhooks', hook);
ok(r.status === 200 && r.data.secret.length === 48, 'tạo webhook', r.data.error);
const wid = r.data.id; const sec = r.data.secret;
// Danh mục sự kiện webhook phải KHỚP danh mục Tự động hóa: sự kiện chọn được ở một nơi mà không
// chọn được ở nơi kia là lỗ âm thầm (02/01/2027 thêm 5 sự kiện máy chủ vốn đã phát từ lâu).
{
  const dm = await admin('GET', '/api/admin/webhooks');
  const ten = (dm.data.events || []).map((e) => e.name);
  const thieu = ['recruit.hired', 'training.completed', 'request.updated', 'request.deleted', 'workflow.updated'].filter((n) => !ten.includes(n));
  ok(thieu.length === 0, 'danh mục sự kiện webhook có đủ 5 sự kiện mới', { thieu, so: ten.length });
}
r = await admin('GET', '/api/admin/webhooks');
const w = r.data.items.find((x) => x.id === wid);
ok(w && w.enabled && w.events.join() === 'task.created' && !JSON.stringify(r.data).includes(sec), 'danh sách webhook không lộ khóa', w);
ok((await admin('PUT', `/api/admin/webhooks/${wid}`, { enabled: false })).status === 200, 'tắt webhook');
ok((await admin('PUT', `/api/admin/webhooks/${wid}`, { name: '' })).status === 400, 'tên trống: 400');
r = await admin('POST', `/api/admin/webhooks/${wid}/secret`);
ok(r.status === 200 && r.data.secret !== sec, 'đổi khóa');
r = await admin('GET', `/api/admin/webhooks/${wid}/deliveries`);
ok(r.status === 200 && r.data.total === 0, 'nhật ký gửi', r.data);
ok((await admin('DELETE', `/api/admin/webhooks/${wid}`)).status === 200 && (await admin('PUT', `/api/admin/webhooks/${wid}`, { enabled: true })).status === 404, 'xóa webhook');

// ---------------- Ghi cấu hình và SMTP
// `?format=json` khiến cổng Rust chuyển yêu cầu đọc xuống Node: dùng để xem Node có thấy giá trị vừa ghi.
const nodeView = async (p) => (await admin('GET', `${p}?format=json`)).data;
const rows = async (action) => (await admin('GET', `/api/admin/audit?action=${action}&size=100`)).data.items.filter((x) => x.action === action);
ok((await staff('PUT', '/api/admin/settings', { 'org.name': 'x' })).status === 403, 'nhân viên không ghi được cấu hình');
ok((await hr('PUT', '/api/admin/settings', { 'security.require_2fa_roles': [] })).status === 403, 'hr không ghi được cấu hình bảo mật');
ok((await staff('PUT', '/api/admin/mail', { host: 'smtp.example.test' })).status === 403, 'nhân viên không ghi được cấu hình thư');
ok((await hr('PUT', '/api/admin/mail', { clear_pass: true })).status === 403, 'hr không xóa được mật khẩu SMTP');

const before = (await admin('GET', '/api/admin/settings')).data;
await nodeView('/api/admin/settings'); // Node đọc trước để nạp bộ nhớ đệm
r = await admin('PUT', '/api/admin/settings', { 'mail.pass': 'khoa-la', 'org.logo_path': 'khoa-la' });
E.knownIssue(r.status === 400, 'bản Node lờ khóa ngoài danh sách thay vì từ chối', r.status);
ok(!(await admin('GET', '/api/admin/mail')).data.pass_set, 'không đặt được mật khẩu SMTP qua tuyến cấu hình');
ok((await admin('PUT', '/api/admin/settings', { 'security.login_history_days': 29 })).status === 400, 'số ngày lưu dưới ngưỡng: 400');
ok((await admin('PUT', '/api/admin/settings', { 'security.require_2fa_roles': 'admin' })).status === 400, 'vai trò bắt buộc 2FA không phải danh sách: 400');
const audits = (await rows('settings.update')).length;
r = await admin('PUT', '/api/admin/settings', { 'org.name': 'Cơ quan Hợp đồng', 'security.require_2fa_roles': ['khong_co'], 'api.log_days': '45', 'profile.lock_phone': 0 });
ok(r.status === 200, 'ghi cấu hình', r.data);
let s = (await admin('GET', '/api/admin/settings')).data;
ok(s['org.name'] === 'Cơ quan Hợp đồng' && s['api.log_days'] === 45 && s['profile.lock_phone'] === false
  && JSON.stringify(s['security.require_2fa_roles']) === '[]', 'đọc lại đúng giá trị đã chuẩn hóa', s);
ok((await nodeView('/api/admin/settings'))['org.name'] === 'Cơ quan Hợp đồng', 'Node thấy ngay giá trị mới');
let log = await rows('settings.update');
ok(log.length === audits + 1, 'mỗi lần lưu đúng một dòng nhật ký', [audits, log.length]);
await admin('PUT', '/api/admin/settings', { 'org.name': before['org.name'] });

// Tên bộ phận hành chính PHẢI đặt được từ tuyến cấu hình. Thiếu khóa này thì cơ quan khác cài
// phần mềm sẽ thấy tên rơi về “Phòng HCTH” — tên phòng của MỘT cơ quan cụ thể — và không sửa
// được từ giao diện quản trị hay API, vì khóa không nằm trong danh sách cho phép ghi.
// Chạy trên CẢ HAI cổng nên kiểm luôn việc hai bản danh sách khóa (Node và Rust) khớp nhau:
// hai cổng ghi vào CHUNG một `data/app.db`, một bên cho ghi còn bên kia chặn thì với người
// dùng là phần mềm lúc nhớ lúc quên.
// ĐẶT ĐÚNG CHỖ NÀY — sau phép đếm nhật ký và sau lệnh khôi phục. Mỗi `PUT /settings` sinh MỘT
// dòng `settings.update`, nên chèn vào giữa `const audits` và phép kiểm nhật ký sẽ làm phép thử
// ĐÓ hỏng (đo 31/12: báo [0,2] thay vì [0,1]), và chèn vào giữa một cặp `let x` / `ok(x…)` thì
// hỏng kiểu khác: dùng biến trước khi khai báo, mà `node --check` KHÔNG bắt được.
const tenBoPhan = 'Phòng Hành chính - Kế hoạch';
ok((await admin('PUT', '/api/admin/settings', { 'org.office_name': tenBoPhan })).status === 200,
  'đặt được tên bộ phận hành chính qua tuyến cấu hình');
ok((await admin('GET', '/api/admin/settings')).data['org.office_name'] === tenBoPhan,
  'đọc lại đúng tên bộ phận vừa đặt');

ok((await admin('PUT', '/api/admin/mail', { host: 'sai host' })).status === 400, 'máy chủ SMTP sai: 400');
ok((await admin('PUT', '/api/admin/mail', { from_addr: 'khong-phai-email' })).status === 400, 'người gửi sai: 400');
ok((await admin('PUT', '/api/admin/mail', { app_url: 'ftp://a' })).status === 400, 'địa chỉ truy cập sai: 400');
ok((await admin('PUT', '/api/admin/mail', { port: 70000 })).status === 400, 'cổng ngoài khoảng: 400');
ok((await admin('PUT', '/api/admin/mail', { host: 'smtp.example.test' })).status === 400, 'có máy chủ mà thiếu người gửi: 400');
await nodeView('/api/admin/mail');
const mailAudits = (await rows('settings.mail')).length;
r = await admin('PUT', '/api/admin/mail', { host: 'mx.example.test', port: '2525', secure: 'tls', from_addr: 'b@example.test', pass: 'mat-khau-gia-2', app_url: 'https://qlda.example.test//' });
ok(r.status === 200 && r.data.port === 2525 && r.data.app_url === 'https://qlda.example.test' && r.data.pass_set
  && !JSON.stringify(r.data).includes('mat-khau-gia-2'), 'ghi cấu hình thư, phản hồi không chứa mật khẩu', r.data);
ok((await nodeView('/api/admin/mail')).host === 'mx.example.test', 'Node thấy ngay máy chủ thư mới');
r = await admin('PUT', '/api/admin/mail', { from_name: 'Thử', pass: '' });
ok(r.data.pass_set && r.data.host === 'mx.example.test', 'mật khẩu để trống là giữ nguyên', r.data);
// Danh sách không kèm `data`: đọc chi tiết từng dòng.
log = await Promise.all((await rows('settings.mail')).map(async (x) => (await admin('GET', `/api/admin/audit/${x.id}`)).data));
ok(log.length === mailAudits + 2 && !JSON.stringify(log).includes('mat-khau-gia') && JSON.stringify(log).includes('pass_changed'),
  'nhật ký thư không chứa mật khẩu', log.length);
r = await admin('PUT', '/api/admin/mail', { clear_pass: true });
ok(r.status === 200 && !r.data.pass_set, 'xóa mật khẩu đã lưu', r.data);

r = await admin('PUT', '/api/admin/mail', { host: 'smtp.example.test', from_addr: 'a@example.test', pass: 'mat-khau-gia-1' });
ok(r.status === 200, 'lưu cấu hình thư', r.data);
r = await admin('GET', '/api/admin/mail');
ok(r.status === 200 && r.data.pass_set && r.data.configured && !JSON.stringify(r.data).includes('mat-khau-gia-1'), 'đọc cấu hình thư, không lộ mật khẩu', r.data);
r = await admin('POST', '/api/admin/mail/retry');
ok(r.status === 200 && r.data.retried === 0, 'gửi lại thư lỗi', r.data);

r = await admin('POST', '/api/admin/backups', { note: 'thử' });
ok(r.status === 200 && r.data.size > 0, 'tạo sao lưu', r.data);
const bk = r.data.name;
r = await admin('GET', '/api/admin/backups');
ok(r.data.items.some((x) => x.name === bk && x.note === 'thử') && Array.isArray(r.data.jobs), 'liệt kê sao lưu', r.data);
// HỆ QUẢ BÊN LỀ — chuông thông báo. Bản Rust ghi thẳng vào bảng `notifications` nên không có lượt
// đẩy SSE nào; tác vụ nền `core.notify_sse` quét bảng và đẩy cho người đang mở trình duyệt. Nếu ai
// đó gỡ tác vụ nền này thì chuông lại im lặng mà cổng kiểm hợp đồng không thấy — nên canh ở đây,
// ngay danh sách tác vụ nền mà trang Quản trị vẫn đọc.
{
  const ten = (r.data.jobs || []).map((j) => j.name);
  ok(ten.includes('core.notify_sse'), 'tác vụ nền đẩy chuông thông báo còn được đăng ký', ten);
  ok(ten.includes('core.notify_mail'), 'tác vụ nền xếp email cho thông báo còn được đăng ký', ten);
  const sse = (r.data.jobs || []).find((j) => j.name === 'core.notify_sse');
  ok(sse && Number(sse.ms) > 0 && Number(sse.ms) <= 30000, 'chuông quét ít nhất 30 giây một lần', sse);
}
r = await admin('GET', `/api/admin/backups/${bk}/download`);
ok(r.status === 200 && String(r.data).startsWith('SQLite format 3'), 'tải sao lưu', r.status);
ok((await admin('DELETE', '/api/admin/backups/khac')).status === 400, 'tên sao lưu lạ: 400');
ok((await admin('DELETE', `/api/admin/backups/${bk}`)).status === 200, 'xóa sao lưu');
ok((await admin('DELETE', `/api/admin/backups/${bk}`)).status === 404, 'xóa lại: 404');

r = await admin('GET', '/api/admin/handover/logs');
ok(r.status === 200 && Array.isArray(r.data.items), 'nhật ký bàn giao', r.data);
r = await admin('GET', '/api/admin/usage?group=week');
ok(r.status === 200 && r.data.totals.total_users > 0 && r.data.modules.some((m) => m.key === 'admin') && r.data.storage.db_size > 0, 'báo cáo sử dụng', r.data.totals);
ok((await admin('GET', '/api/admin/usage?from=2030-02-01&to=2030-01-01')).status === 400, 'khoảng ngày ngược: 400');
r = await admin('GET', '/api/admin/usage/export?format=xlsx');
ok(r.status === 200 && String(r.data).startsWith('PK'), 'xuất Excel báo cáo', r.status);

// ── Nhật ký thao tác nhạy cảm KÈM KẾT QUẢ (chỉ cổng Rust; bản Node bỏ qua sạch) ──
r = await admin('GET', '/api/admin/security-log?size=5');
ok(E.LA_RUST !== true || (r.status === 200 && r.data && Array.isArray(r.data.items)), 'Ở lượt cổng Rust thì khối nhật ký thao tác nhạy cảm BẮT BUỘC phải chạy', { status: r.status, leg: process.env.CONTRACT_LEG });
if (r.status === 200 && r.data && Array.isArray(r.data.items)) {
  ok((await staff('GET', '/api/admin/security-log')).status === 403, 'nhân viên không xem được nhật ký thao tác nhạy cảm');
  const soTruoc = r.data.total;
  // Một lần BỊ TỪ CHỐI phải để lại dấu vết — đây mới là thứ nhật ký này sinh ra để ghi.
  const bo = await staff('GET', '/api/admin/users');
  ok(bo.status === 403, 'nhân viên bị từ chối khi gọi tuyến quản trị');
  r = await admin('GET', '/api/admin/security-log?size=50');
  const tuChoi = r.data.items.find((x) => x.status === 403 && String(x.path).includes('/api/admin/'));
  ok(!!tuChoi, 'lượt bị từ chối 403 được ghi lại kèm đường dẫn', r.data.items.slice(0, 3));
  ok(typeof tuChoi.user_id === 'number' && !!tuChoi.method && !!tuChoi.created_at, 'bản ghi có đủ ai, làm gì, lúc nào', tuChoi);
  ok(r.data.total > soTruoc, 'số bản ghi tăng lên sau thao tác bị từ chối', { truoc: soTruoc, sau: r.data.total });
  // Thao tác ghi THÀNH CÔNG ở khu quản trị cũng được ghi, kèm kết quả 2xx.
  const p2 = await admin('POST', '/api/admin/positions', { name: `Chức danh nhật ký ${Date.now() % 100000}` });
  if (p2.status === 200) {
    r = await admin('GET', '/api/admin/security-log?size=50');
    ok(r.data.items.some((x) => x.status >= 200 && x.status < 300 && String(x.path).includes('/api/admin/positions') && x.method === 'POST'),
      'lệnh ghi thành công ở khu quản trị cũng được ghi kèm kết quả 2xx', r.data.items.slice(0, 3));
    await admin('DELETE', `/api/admin/positions/${p2.data.id}`);
    r = await admin('GET', '/api/admin/security-log?size=50');
    ok(r.data.items.some((x) => x.method === 'DELETE' && String(x.path).includes('/api/admin/positions')), 'lệnh xóa được ghi');
  }
  // Đọc thường thì KHÔNG ghi — nếu ghi tất thì nhật ký loãng, mất tác dụng.
  const truocDoc = (await admin('GET', '/api/admin/security-log?size=1')).data.total;
  await admin('GET', '/api/admin/departments');
  const sauDoc = (await admin('GET', '/api/admin/security-log?size=1')).data.total;
  ok(sauDoc === truocDoc, 'xem danh sách phòng ban (đọc thường) không làm phình nhật ký', { truoc: truocDoc, sau: sauDoc });
}

// ================== Dòng 569 — DẢI IP ĐƯỢC PHÉP ĐĂNG NHẬP HỆ THỐNG ==================
// Chỉ cổng Rust. Dò bằng chính khoá cấu hình: bản Node lờ khoá lạ (đã ghi ở E.knownIssue trên), còn
// cổng Rust nhận nó. Đặt dải HỢP LỆ mà máy đang chạy phép kiểm KHÔNG thuộc ⇒ phải bị TỪ CHỐI, vì lưu
// xong là không ai vào được nữa. Phép kiểm CỐ Ý không bao giờ đặt thành công một dải loại trừ chính
// nó: làm thế là tự khoá luôn các phép kiểm sau.
{
  const thu = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': 'khong-phai-ip' });
  const coIp = thu.status === 400;
  if (!coIp) {
    ok(thu.status === 200, 'không phải cổng Rust: bỏ qua phần dải IP đăng nhập', thu.status);
  } else {
    ok(/IP/i.test(thu.data.error || ''), 'dải IP sai cú pháp bị từ chối, nói rõ là IP', thu.data);
    let r = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': '10.0.0.0/33' });
    ok(r.status === 400, 'mặt nạ mạng quá 32 bị từ chối', r.data);
    r = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': '192.168.1.10 ; 1.2.3.sai' });
    ok(r.status === 400, 'một dòng sai thì TỪ CHỐI cả lệnh ghi, không lặng lẽ bỏ qua', r.data);
    // Dải hợp lệ nhưng loại trừ chính máy đang gọi ⇒ chặn tự khoá mình.
    r = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': '203.0.113.0/24' });
    ok(r.status === 400 && /không nằm trong dải/.test(r.data.error || ''), 'từ chối dải loại trừ chính máy đang đặt (chống tự khoá)', r.data);
    // Dải CÓ chứa máy đang gọi (gồm cả loopback và mọi địa chỉ nội bộ hay dùng) ⇒ lưu được.
    r = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': '0.0.0.0/0' });
    ok(r.status === 200, 'dải có chứa máy đang đặt thì lưu được', r.data);
    let s2 = (await admin('GET', '/api/admin/settings')).data;
    ok(s2['security.login_ip_allow'] === '0.0.0.0/0', 'đọc lại đúng dải đã đặt', s2['security.login_ip_allow']);
    // Máy nằm trong dải thì khâu chặn IP KHÔNG xen vào: gõ sai mật khẩu phải ra 401 (sai mật khẩu),
    // không phải 403 (chặn địa chỉ mạng). Cố ý không thử mật khẩu đúng — bộ kiểm này có đổi mật khẩu
    // quản trị ở phần trước, nên một lần 401 vì lý do khác sẽ làm phép kiểm nói dối.
    r = await fetch(`${E.BASE}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'qtdh' },
      body: JSON.stringify({ username: 'admin', password: 'chac-chan-sai-mat-khau-nay' }),
    });
    ok(r.status === 401, 'máy trong dải: sai mật khẩu ra 401, không bị chặn vì địa chỉ mạng', r.status);
    // Xoá giới hạn: rỗng = không giới hạn, và phải xoá được (nếu không thì không gỡ ra được nữa).
    r = await admin('PUT', '/api/admin/settings', { 'security.login_ip_allow': '' });
    ok(r.status === 200, 'xoá được giới hạn bằng giá trị rỗng', r.data);
    s2 = (await admin('GET', '/api/admin/settings')).data;
    ok(!s2['security.login_ip_allow'], 'đọc lại thấy đã gỡ giới hạn', s2['security.login_ip_allow']);
    ok((await hr('PUT', '/api/admin/settings', { 'security.login_ip_allow': '' })).status === 403, 'người không có quyền cấu hình thì không đặt được dải IP');
  }
}

process.exit(E.report(pass, fail));
