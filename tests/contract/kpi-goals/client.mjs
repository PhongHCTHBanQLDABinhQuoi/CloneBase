// Khách API kiểm thử: giữ cookie, header X-Requested-With, tự đổi mật khẩu lần đầu.
// Địa chỉ máy chủ, mật khẩu lấy từ môi trường qua ../lib/env.cjs (không gắn cứng trong tệp).
import E from '../lib/env.cjs';

export { E };
export const BASE = E.BASE;
export const NEWPW = E.env.TEST_PW;
export class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { raw = false } = {}) {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + (path.startsWith('/api') ? path : '/api' + path), { method, headers, body: payload, redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) this.cookie = m[1]; }
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  put(p, b = {}) { return this.req('PUT', p, b); }
  del(p, b) { return this.req('DELETE', p, b); }
  async upload(buf, filename, mime = 'application/octet-stream') {
    const fd = new FormData();
    fd.append('files', new Blob([buf], { type: mime }), filename);
    const res = await fetch(BASE + '/api/files', { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: this.cookie }, body: fd });
    return { status: res.status, data: await res.json() };
  }
  /** Đăng nhập: thử mật khẩu truyền vào, mật khẩu đã đổi (QTDH_TEST_PW), mật khẩu mặc định seed (QTDH_DEFAULT_PW). */
  async login(username, password) {
    for (const pw of [password, NEWPW, E.env.DEFAULT_PW]) {
      if (!pw) continue;
      const r = await this.post('/auth/login', { username, password: pw });
      if (r.status === 200) {
        this.user = r.data.user;
        const probe = await this.get('/directory/departments');
        if (probe.status === 403 && probe.data && probe.data.details && probe.data.details.code === 'MUST_CHANGE_PASSWORD') {
          const c = await this.post('/auth/change-password', { old_password: pw, new_password: NEWPW });
          if (c.status !== 200) throw new Error(`đổi mật khẩu ${username}: ${JSON.stringify(c.data)}`);
        }
        return this;
      }
    }
    throw new Error('Không đăng nhập được ' + username);
  }
}
export function makeTally() {
  const t = { pass: 0, fail: 0, fails: [] };
  t.ok = (cond, label, extra) => { if (cond) t.pass++; else { t.fail++; t.fails.push(label + (extra !== undefined ? ` => ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 400)}` : '')); console.log('  FAIL', label, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
  t.status = (r, code, label) => t.ok(r.status === code, `${label} [${code}]`, { got: r.status, data: r.data });
  t.report = (name) => { console.log(`\n${name}: ĐẠT ${t.pass}, LỖI ${t.fail}`); for (const f of t.fails) console.log(' -', f); return E.report(t.pass, t.fail); };
  return t;
}

/** Người dùng phòng khác (KHTC) do test tự tạo — tên giả, mật khẩu lấy từ môi trường. Dùng lại nếu đã có. */
export async function otherDeptUser(admin, U, username = 'kt.thu') {
  const list = (await admin.get('/admin/users')).data;
  let u = Array.isArray(list) ? list.find((x) => x.username === username) : null;
  let created = null;
  if (!u) {
    created = await admin.post('/admin/users', { username, full_name: 'Kế Toán Thử', department_id: U.depts.KHTC, password: E.env.DEFAULT_PW });
    u = { id: created.data.id, username };
  }
  const c = await new Client('other').login(username, E.env.DEFAULT_PW);
  return { client: c, id: u.id, created };
}
