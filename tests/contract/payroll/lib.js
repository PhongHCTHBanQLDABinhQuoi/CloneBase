// Tiện ích gọi API (giữ cookie, header X-Requested-With) — địa chỉ, mật khẩu lấy từ môi trường (../lib/env.cjs)
const E = require('../lib/env.cjs');
const BASE = `${E.BASE}/api`;
const NEWPW = E.env.TEST_PW;
let pass = 0; let fail = 0; const fails = [];
const ok = (cond, msg, extra) => {
  if (cond) { pass++; if (process.env.VERBOSE) console.log(`PASS  ${msg}`); }
  else { fail++; fails.push(msg); console.log(`FAIL  ${msg}`, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); }
};
async function call(cookie, method, path, body, raw) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh', Cookie: cookie || '' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  let data;
  if (raw || !ct.includes('json')) data = Buffer.from(await r.arrayBuffer()); else data = await r.json();
  return { status: r.status, data, headers: r.headers, ct };
}
async function login(u, pw = E.env.DEFAULT_PW) {
  const post = (pwd) => fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify({ username: u, password: pwd }) });
  let r = await post(pw);
  if (r.status === 401 || r.status === 400) { pw = NEWPW; r = await post(NEWPW); }
  const j = await r.json();
  if (!r.ok) throw new Error(`login ${u}: ${j.error}`);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  if (j.user.must_change_password) {
    const c = await call(cookie, 'POST', '/auth/change-password', { old_password: pw, new_password: NEWPW });
    if (c.status !== 200) throw new Error(`đổi mật khẩu ${u}: ${JSON.stringify(c.data)}`);
  }
  const api = (m, p, b, raw) => call(cookie, m, p, b, raw);
  return { cookie, user: j.user, get: (p, raw) => api('GET', p, undefined, raw), post: (p, b) => api('POST', p, b || {}), put: (p, b) => api('PUT', p, b || {}), del: (p, b) => api('DELETE', p, b) };
}
const summary = (label) => { console.log(`\n${label}: ${pass} đạt, ${fail} lỗi`); if (fails.length) console.log('Lỗi:', fails.join(' | ')); E.report(pass, fail); return fail; };
module.exports = { ok, call, login, summary, BASE, NEWPW, E };
