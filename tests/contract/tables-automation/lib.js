// Thư viện kiểm thử API: giữ cookie theo người dùng, header X-Requested-With, đếm đạt/lỗi.
const E = require('../lib/env.cjs');
const BASE = E.BASE;
let pass = 0; let fail = 0; const fails = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log(`  ĐẠT  ${name}`); } else { fail++; fails.push(name); console.log(`  LỖI  ${name}${extra !== undefined ? ` -> ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 400)}` : ''}`); }
  return cond;
}
function section(t) { console.log(`\n== ${t}`); }
function summary() { console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`); if (fails.length) console.log('Lỗi:', fails.join(' | ')); process.exitCode = E.report(pass, fail); return { pass, fail }; }
class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { headers = {}, raw = false, noXrw = false, form = null } = {}) {
    const h = { ...headers };
    if (!noXrw) h['X-Requested-With'] = 'qtdh';
    if (this.cookie) h.Cookie = this.cookie;
    let payload;
    if (form) payload = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: 'manual' });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = /qtdh_sid=([^;]*)/.exec(sc); if (m) this.cookie = m[1] ? `qtdh_sid=${m[1]}` : ''; }
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b || {}); }
  put(p, b) { return this.req('PUT', p, b || {}); }
  del(p, b) { return this.req('DELETE', p, b); }
  async login(username, password, newPassword) {
    let r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 && newPassword) { password = newPassword; r = await this.post('/api/auth/login', { username, password: newPassword }); }
    if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi: ${JSON.stringify(r.data)}`);
    const me = await this.get('/api/auth/me');
    if (me.data && (me.data.user || me.data).must_change_password && newPassword) { // Node: {user}, cổng Rust: phẳng
      const c = await this.post('/api/auth/change-password', { old_password: password, new_password: newPassword });
      if (c.status !== 200) throw new Error(`Đổi mật khẩu ${username}: ${JSON.stringify(c.data)}`);
    }
    const d = (await this.get('/api/auth/me')).data;
    this.user = d.user;
    if (!this.user) { // cổng Rust trả dạng phẳng, thiếu phòng ban ⇒ bổ sung từ danh bạ
      const dir = await this.get('/api/directory/users');
      const list = Array.isArray(dir.data) ? dir.data : (dir.data && (dir.data.users || dir.data.items)) || [];
      this.user = { ...(list.find((x) => x.id === d.id) || {}), ...d };
    }
    return this;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { BASE, E, ok, section, summary, Client, sleep };
