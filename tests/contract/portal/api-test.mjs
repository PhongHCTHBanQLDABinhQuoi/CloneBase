// Kiểm thử hợp đồng API Cổng nhân viên (/api/portal/*): dữ liệu của chính mình, lịch, .ics, mã đăng ký lịch, tài khoản khách.
import E from '../lib/env.cjs';

const BASE = E.BASE;
const P = await E.personas();
const NEWPW = E.env.TEST_PW;
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

function client() {
  let cookie = '';
  return async (method, p, body, { csrf = true } = {}) => {
    const h = csrf ? { 'X-Requested-With': 'qtdh' } : {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, ct, data: ct.includes('json') ? await res.json() : await res.text() };
  };
}
async function login(username, password) {
  const c = client();
  let used = password;
  let r = await c('POST', '/api/auth/login', { username, password });
  if (r.status !== 200) { used = NEWPW; r = await c('POST', '/api/auth/login', { username, password: NEWPW }); }
  if (r.status !== 200) throw new Error(`login ${username}: ${r.status}`);
  const me = (await c('GET', '/api/auth/me')).data;
  if (used !== NEWPW && (me.user || me).must_change_password) await c('POST', '/api/auth/change-password', { old_password: used, new_password: NEWPW });
  return c;
}
const dayAdd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const anon = client();
for (const p of ['/api/portal', '/api/portal/calendar', '/api/portal/calendar.ics', '/api/portal/ical-token']) {
  const r = await anon('GET', p); ok(r.status === 401, `chưa đăng nhập: 401 ${p}`, r.status);
}

const staff = await login(P.staff.username, E.env.DEFAULT_PW);
let r = await staff('GET', '/api/portal');
ok(r.status === 200 && r.data.profile && r.data.profile.id === P.staff.id && Array.isArray(r.data.blocks) && r.data.generated_at, 'cổng của chính mình', r.data);
ok(r.data.blocks?.every((b) => !b.error), 'không khối nào lỗi', r.data.blocks?.filter((b) => b.error));
ok(r.data.blocks?.every((b) => b.key && b.title && Array.isArray(b.items) && Array.isArray(b.list)), 'khối đúng hợp đồng');
ok(r.data.blocks?.every((b, i, a) => !i || a[i - 1].order <= b.order), 'khối xếp theo thứ tự');
r = await staff('GET', `/api/portal?user_id=${P.mgr.id}`);
ok(r.status === 200 && r.data.profile.id === P.staff.id, 'tham số user_id bị bỏ qua');

r = await staff('GET', '/api/portal/calendar');
ok(r.status === 200 && Array.isArray(r.data.items) && r.data.sources.length === 6 && Array.isArray(r.data.holidays), 'lịch tháng', r.data);
ok(r.data.sources.every((s) => !s.error), 'không nguồn lịch nào lỗi', r.data.sources);
r = await staff('GET', '/api/portal/calendar?from=2026-02-01&to=2026-01-01'); ok(r.status === 400, 'khoảng ngược: 400', r.status);
r = await staff('GET', '/api/portal/calendar?from=2026-01-01&to=2027-12-31'); ok(r.status === 400, 'khoảng quá dài: 400', r.status);
r = await staff('GET', `/api/portal/calendar.ics?from=${dayAdd(-30)}&to=${dayAdd(60)}`);
ok(r.status === 200 && r.ct.includes('text/calendar') && r.data.includes('BEGIN:VCALENDAR') && r.data.includes('END:VCALENDAR'), 'xuất .ics', r.status);

r = await staff('POST', '/api/portal/ical-token', {}, { csrf: false }); ok(r.status === 403, 'thiếu header CSRF: 403', r.status);
r = await staff('POST', '/api/portal/ical-token', {});
ok(r.status === 200 && r.data.active && r.data.url && r.data.url.endsWith(r.data.path) && /^https?:\/\//.test(r.data.url), 'tạo đường dẫn đăng ký lịch', r.data);
const first = r.data.path;
r = await anon('GET', first); ok(r.status === 200 && r.ct.includes('text/calendar'), 'nguồn lịch công khai', r.status);
r = await staff('GET', '/api/portal/ical-token'); ok(r.data.active && r.data.use_count === 1 && !('token_hash' in r.data) && !('path' in r.data), 'trạng thái không lộ mã', r.data);
const second = (await staff('POST', '/api/portal/ical-token', {})).data.path;
r = await anon('GET', first); ok(r.status === 404, 'mã cũ bị thu hồi: 404', r.status);
r = await anon('GET', '/api/public/portal/ical/' + 'a'.repeat(43) + '.ics'); ok(r.status === 404, 'mã sai: 404', r.status);
r = await staff('DELETE', '/api/portal/ical-token', undefined, { csrf: false }); ok(r.status === 403, 'thu hồi thiếu CSRF: 403', r.status);
r = await staff('DELETE', '/api/portal/ical-token'); ok(r.status === 200 && r.data.revoked === 1, 'thu hồi', r.data);
r = await anon('GET', second); ok(r.status === 404, 'đã thu hồi: 404', r.status);

// Tài khoản khách chưa được cấp phân hệ portal
const admin = await login('admin', E.env.ADMIN_PW);
const guestName = `khach.portal${Date.now() % 100000}`;
r = await admin('POST', '/api/admin/users', { username: guestName, full_name: 'Khách Thử Cổng', account_type: 'guest', allowed_modules: ['tasks'], expires_at: dayAdd(5), job_group: 'support' });
ok(r.status === 200 || r.status === 201, 'tạo tài khoản khách', r.data);
const guest = await login(guestName, E.env.DEFAULT_PW);
for (const p of ['/api/portal', '/api/portal/calendar', '/api/portal/ical-token']) {
  r = await guest('GET', p); ok(r.status === 403, `khách không được cấp portal: 403 ${p}`, r.status);
}

process.exit(E.report(pass, fail));
