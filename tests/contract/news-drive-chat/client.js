'use strict';
// Khách kiểm thử API: tự giữ cookie, header X-Requested-With, đổi mật khẩu lần đầu.
// Địa chỉ máy chủ, mật khẩu lấy từ môi trường (../lib/env.cjs)
const E = require('../lib/env.cjs');
const BASE = E.BASE;
const NEW_PW = E.env.TEST_PW;
class Client {
  constructor(name) { this.cookie = ''; this.name = name; }
  async req(method, p, body, { raw = false, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined && !(body instanceof FormData)) h['Content-Type'] = 'application/json';
    if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET' && h['X-Requested-With'] === undefined) h['X-Requested-With'] = 'qtdh';
    const opts = { method, headers: h, body: body === undefined ? undefined : (body instanceof FormData ? body : JSON.stringify(body)) };
    let res;
    try { res = await fetch(BASE + p, opts); } catch (e) { await new Promise((r) => setTimeout(r, 300)); res = await fetch(BASE + p, opts); }
    for (const c of res.headers.getSetCookie()) { const m = c.match(/^qtdh_sid=([^;]*)/); if (m) this.cookie = `qtdh_sid=${m[1]}`; }
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json().catch(() => null) : await res.text() };
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b || {}); }
  put(p, b) { return this.req('PUT', p, b || {}); }
  del(p, b) { return this.req('DELETE', p, b); }
  async login(u, pw) {
    const first = pw || E.env.DEFAULT_PW;
    let used = NEW_PW;
    let r = await this.req('POST', '/api/auth/login', { username: u, password: NEW_PW });
    if (r.status !== 200) {
      used = first;
      r = await this.req('POST', '/api/auth/login', { username: u, password: first });
      if (r.status !== 200) throw new Error(`Đăng nhập ${u} lỗi: ${JSON.stringify(r.data)}`);
    }
    const me = await this.get('/api/auth/me');
    this.user = me.data.user || me.data; // cổng Rust trả hồ sơ phẳng (không bọc "user")
    if (this.user && this.user.must_change_password) {
      await this.post('/api/auth/change-password', { old_password: used, current_password: used, new_password: NEW_PW });
      const d = (await this.get('/api/auth/me')).data; this.user = d.user || d;
    }
    return this;
  }
  async upload(name, buf, mime) {
    const fd = new FormData();
    fd.append('files', new Blob([buf], { type: mime || 'application/octet-stream' }), name);
    const r = await this.req('POST', '/api/files', fd);
    if (r.status !== 200) throw new Error(`Tải lên lỗi ${r.status} ${JSON.stringify(r.data)}`);
    return r.data[0];
  }
}
const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? 'ĐẠT' : 'LỖI'}  ${name}${!cond && extra !== undefined ? `  => ${JSON.stringify(extra).slice(0, 400)}` : ''}`);
}
function summary() {
  const fail = results.filter((x) => !x.ok);
  console.log(`\nTỔNG: ${results.length} kiểm tra, ${results.length - fail.length} đạt, ${fail.length} lỗi`);
  if (fail.length) console.log('Lỗi:', fail.map((x) => x.name).join(' | '));
  E.report(results.length - fail.length, fail.length);
  return fail.length;
}
module.exports = { Client, check, summary, BASE, E };
