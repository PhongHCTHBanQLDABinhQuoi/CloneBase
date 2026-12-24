// Thư viện kiểm thử API phân hệ Công việc: giữ cookie, header X-Requested-With — địa chỉ, mật khẩu lấy từ môi trường (../lib/env.cjs)
const E = require('../lib/env.cjs');
const BASE = E.BASE;
let pass = 0; let fail = 0; const fails = [];
function ok(cond, msg, extra) { if (cond) { pass++; } else { fail++; fails.push(msg); console.log('  FAIL', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); } }
function client() {
  let cookie = '';
  const call = async (method, p, body, { raw = false } = {}) => {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  call.get = (p) => call('GET', p); call.post = (p, b) => call('POST', p, b || {}); call.put = (p, b) => call('PUT', p, b || {}); call.del = (p) => call('DELETE', p);
  call.cookie = () => cookie;
  return call;
}
/** Đăng nhập: thử `password` (mặc định: mật khẩu seed), rồi mật khẩu kiểm thử; hệ thống bắt đổi lần đầu → đổi sang mật khẩu kiểm thử. */
async function login(username, password = E.env.DEFAULT_PW, newPassword = E.env.TEST_PW) {
  const c = client();
  let used = password;
  let r = await c('POST', '/api/auth/login', { username, password });
  if (r.status !== 200 && newPassword) { used = newPassword; r = await c('POST', '/api/auth/login', { username, password: newPassword }); }
  if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi: ${JSON.stringify(r.data)}`);
  if ((r.data.user || r.data).must_change_password) { // Node: {user}, cổng Rust: phẳng
    const r2 = await c('POST', '/api/auth/change-password', { old_password: used, new_password: newPassword });
    if (r2.status !== 200) throw new Error(`Đổi mật khẩu ${username} lỗi: ${JSON.stringify(r2.data)}`);
  }
  return c;
}
function summary() { console.log(`\nKET QUA: dat ${pass}, loi ${fail}`); if (fails.length) console.log('Loi:\n - ' + fails.join('\n - ')); E.report(pass, fail); return { pass, fail }; }
module.exports = { client, login, ok, summary, BASE, E };
