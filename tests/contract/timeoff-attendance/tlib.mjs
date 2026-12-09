// Thư viện kiểm thử API: giữ cookie, header X-Requested-With, đếm đạt/lỗi — địa chỉ, mật khẩu lấy từ môi trường (../lib/env.cjs).
import E from '../lib/env.cjs';
export { E };
export const BASE = E.BASE;
export const stats = { pass: 0, fail: 0, fails: [] };
export function ok(cond, msg, extra) {
  if (cond) { stats.pass++; console.log('  OK ', msg); } else { stats.fail++; stats.fails.push(msg); console.log('  LOI', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); }
  return cond;
}
export function client(name) {
  let cookie = '';
  const call = async (method, p, body, { raw = false } = {}) => {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + p, { method, headers, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  call.get = (p) => call('GET', p);
  call.post = (p, b) => call('POST', p, b || {});
  call.put = (p, b) => call('PUT', p, b || {});
  call.del = (p, b) => call('DELETE', p, b);
  call.who = name;
  return call;
}
export async function login(username, password = E.env.DEFAULT_PW, newPassword = E.env.TEST_PW) {
  const c = client(username);
  let r = await c.post('/api/auth/login', { username, password });
  if (r.status !== 200) { password = newPassword; r = await c.post('/api/auth/login', { username, password: newPassword }); }
  if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi: ${JSON.stringify(r.data)}`);
  if (r.data.user.must_change_password) {
    const r2 = await c.post('/api/auth/change-password', { old_password: password, new_password: newPassword });
    if (r2.status !== 200) throw new Error(`Đổi mật khẩu ${username} lỗi: ${JSON.stringify(r2.data)}`);
  }
  c.user = r.data.user;
  return c;
}
export function summary() {
  console.log(`\nTONG KET: dat ${stats.pass}, loi ${stats.fail}`);
  if (stats.fails.length) console.log('Cac muc loi:\n - ' + stats.fails.join('\n - '));
  E.report(stats.pass, stats.fail);
}
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d); x.setDate(x.getDate() + n); return ymd(x); }
export function nextWorkday(s, n = 1) { let d = s; let k = 0; while (k < n) { d = addDays(d, 1); const w = new Date(d).getDay(); if (w !== 0 && w !== 6) k++; } return d; }
