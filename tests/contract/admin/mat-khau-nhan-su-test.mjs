// Tài khoản nhân sự không có mật khẩu chung: nhập xong chỉ có liên kết đặt mật khẩu riêng từng người.
// Bộ này TỰ dựng Node (và cổng Rust) trên thư mục tạm, không đặt DEFAULT_PASSWORD; không đụng CSDL của cổng kiểm.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import E from '../lib/env.cjs';

let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pw = () => `Kt1${crypto.randomBytes(9).toString('hex')}Z`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-nhan-su-'));
const Database = E.repoRequire('./server/core/db').Database;
const exe = path.join(E.REPO, 'platform-rust', 'target', 'debug', process.platform === 'win32' ? 'platform-web.exe' : 'platform-web');
// Giá trị dự phòng từng viết cứng trong mã: đọc từ đúng bản cũ trong lịch sử Git, không chép lại vào kho.
const cu = execFileSync('git', ['show', 'b1248f8:server/config.js'], { cwd: E.REPO, encoding: 'utf8' });
const MAT_KHAU_CU = /'DEFAULT_PASSWORD', 'defaultPassword', '([^']+)'/.exec(cu)?.[1];

const freePort = async () => {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
};
const envSach = () => {
  const e = { ...process.env };
  for (const k of ['ADMIN_PASSWORD', 'DEFAULT_PASSWORD', 'DB_FILE', 'UPLOAD_DIR', 'DATA_DIR', 'DATABASE_URL', 'HTTPS_KEY', 'HTTPS_CERT', 'SECURE_COOKIE', 'COOKIE_SECURE', 'REDIS_URL', 'TRUST_PROXY']) delete e[k];
  return { ...e, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', HOST: '127.0.0.1', SEED_DEMO: 'false' };
};

let soMayChu = 0; let mayChu;
const dung = async (lenh, args, env, cwd, port, duongSong) => {
  const nhatKy = path.join(tmp, `may-chu-${++soMayChu}.log`);
  const fd = fs.openSync(nhatKy, 'a');
  const p = spawn(lenh, args, { env, cwd, stdio: ['ignore', fd, fd] });
  const xong = new Promise((r) => p.once('exit', r));
  const goc = `http://127.0.0.1:${port}`;
  const tat = async () => { p.kill('SIGKILL'); await xong; fs.closeSync(fd); };
  for (let i = 0; i < 480 && p.exitCode === null; i++) {
    if ((await fetch(goc + duongSong).catch(() => null))?.ok) {
      const call = async (method, url, { body, cookie } = {}) => {
        const h = { 'X-Requested-With': 'qtdh' };
        if (body) h['Content-Type'] = 'application/json';
        if (cookie) h.Cookie = cookie;
        const r = await fetch(goc + url, { method, headers: h, body: body && JSON.stringify(body) });
        const text = await r.text();
        let d = null; try { d = JSON.parse(text); } catch { /* không phải JSON */ }
        return { status: r.status, data: d, text, cookie: (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') };
      };
      return { call, tat, nhatKy: () => fs.readFileSync(nhatKy, 'utf8') };
    }
    await sleep(250);
  }
  await tat();
  throw new Error(`máy chủ không lên: ${fs.readFileSync(nhatKy, 'utf8').slice(-600)}`);
};
const dungNode = async (data, them) => {
  const port = await freePort();
  return dung(process.execPath, ['server/index.js'], { ...envSach(), DATA_DIR: data, PORT: String(port), ...them }, E.REPO, port, '/api/meta');
};
const dungRust = async (data, them) => {
  const port = await freePort();
  return dung(exe, [], {
    ...envSach(), BIND_ADDR: `127.0.0.1:${port}`, DATABASE_URL: `sqlite:${path.join(data, 'app.db').replace(/\\/g, '/')}`,
    UPLOAD_DIR: path.join(data, 'uploads'), NODE_UPSTREAM: 'http://127.0.0.1:1', PORTED_MODULES: 'admin', PORTED_CORE: '', ...them,
  }, path.join(E.REPO, 'platform-rust'), port, '/health');
};

const dangNhap = (username, password) => mayChu.call('POST', '/api/auth/login', { body: { username, password } });
const datMatKhau = (token, moi, them = {}) => mayChu.call('POST', '/api/auth/reset', { body: { token, new_password: moi, ...them } });
/** Đăng nhập rồi đổi mật khẩu bắt buộc lần đầu; trả cookie dùng được. */
const phien = async (username, password) => {
  let r = await dangNhap(username, password);
  if (r.data?.user?.must_change_password ?? r.data?.must_change_password) {
    const moi = pw();
    await mayChu.call('POST', '/api/auth/change-password', { cookie: r.cookie, body: { old_password: password, new_password: moi } });
    r = await dangNhap(username, moi);
  }
  return r.cookie;
};
const tepChua = (dir, s) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .some((e) => fs.readFileSync(path.join(e.parentPath ?? e.path, e.name)).includes(Buffer.from(s)));
const sql = (data, cau, ...tham) => { const db = new Database(path.join(data, 'app.db')); try { return db.get(cau, ...tham); } finally { db.close(); } };
const sua = (data, cau, ...tham) => { const db = new Database(path.join(data, 'app.db')); try { db.run(cau, ...tham); } finally { db.close(); } };

async function kiem(ten, dungMayChu) {
  const data = path.join(tmp, ten);
  const adminPw = pw();
  // CSDL luôn do Node dựng trước (đúng tình trạng máy đang chạy), rồi mới bật máy chủ cần kiểm.
  await (await dungNode(data, { ADMIN_PASSWORD: adminPw })).tat();
  mayChu = await dungMayChu(data);
  const admin = await phien('admin', adminPw);
  const goi = (method, url, body, cookie = admin) => mayChu.call(method, url, { body, cookie });
  const nhap = (ds, cookie) => goi('POST', '/api/admin/users/import', { rows: ds.map((u) => ({ username: u, full_name: `Người Thử ${u}` })) }, cookie);
  const capLai = (ids, cookie) => goi('POST', '/api/admin/users/bulk', { action: 'password_link', ids }, cookie);

  const ds = Array.from({ length: 12 }, (_, i) => `ns${String(i + 1).padStart(2, '0')}`);
  let r = await nhap(ds);
  const lk = Object.fromEntries((r.data?.links || []).map((l) => [l.username, l]));
  ok(r.status === 200 && r.data.created === 12 && ds.every((u) => lk[u]?.token), `${ten}: nhập không cần DEFAULT_PASSWORD, mỗi người một liên kết`, r.data || r.text);
  ok(new Set(ds.map((u) => lk[u].token)).size === 12, `${ten}: liên kết không trùng nhau`);
  ok(!tepChua(data, lk.ns01.token) && !mayChu.nhatKy().includes(lk.ns01.token), `${ten}: mã không nằm trên đĩa hay trong nhật ký`);

  for (const [mk, nhan] of [[MAT_KHAU_CU, 'mật khẩu mặc định cũ'], ['ns01', 'tên đăng nhập'], ['!chua-dat', 'chuỗi đánh dấu trong CSDL'], ['', 'mật khẩu rỗng']]) {
    r = await dangNhap('ns01', mk);
    ok(r.status >= 400 && r.status < 500 && !r.cookie.includes('qtdh_sid='), `${ten}: chưa đặt mật khẩu thì không đăng nhập được bằng ${nhan}`, r.status);
  }

  // Liên kết của A: kèm thêm định danh của B vẫn chỉ đặt cho A.
  const moiA = pw();
  r = await datMatKhau(lk.ns02.token, moiA, { user_id: lk.ns03.id, id: lk.ns03.id, username: 'ns03' });
  ok(r.status === 200, `${ten}: đặt mật khẩu bằng liên kết`, r.data || r.text);
  ok((await dangNhap('ns02', moiA)).status === 200, `${ten}: chủ liên kết đăng nhập được`);
  ok((await dangNhap('ns03', moiA)).status === 401, `${ten}: liên kết của A không đặt được mật khẩu cho B`);
  const lan2 = pw();
  ok((await datMatKhau(lk.ns02.token, lan2)).status === 400, `${ten}: liên kết dùng lần hai thì trượt`);
  ok((await dangNhap('ns02', lan2)).status === 401, `${ten}: lần dùng thứ hai không đổi mật khẩu`);

  // Cả cơ quan chung một địa chỉ mạng: đặt thành công không ăn hạn mức chống đoán mã (10 lượt / 15 phút).
  const kq = [];
  for (const u of ds.slice(3)) kq.push((await datMatKhau(lk[u].token, pw())).status);
  ok(kq.length === 9 && kq.every((s) => s === 200) && (await datMatKhau(lk.ns01.token, moiA)).status === 200,
    `${ten}: hơn mười người đặt liên tiếp đều được`, kq);

  // Cấp lại: chỉ cho người chưa dùng; mã cũ chết.
  r = await capLai([lk.ns02.id, lk.ns03.id]);
  const moiC = r.data?.links?.[0];
  ok(r.status === 200 && r.data.links.length === 1 && moiC.id === lk.ns03.id && r.data.skipped.length === 1, `${ten}: cấp lại chỉ cho người chưa từng đặt mật khẩu`, r.data || r.text);
  ok((await datMatKhau(lk.ns03.token, pw())).status === 400, `${ten}: cấp lại thì liên kết cũ bị huỷ`);
  ok((await dangNhap('ns02', moiA)).status === 200, `${ten}: người đã đặt mật khẩu không bị ảnh hưởng`);
  sua(data, "UPDATE password_resets SET expires_at = datetime('now','localtime','-1 minutes') WHERE user_id = ? AND used_at IS NULL", lk.ns03.id);
  ok((await datMatKhau(moiC.token, pw())).status === 400, `${ten}: liên kết quá hạn thì trượt`);
  const han = sql(data, "SELECT (julianday(expires_at) - julianday(created_at)) * 24 AS gio FROM password_resets WHERE user_id = ? ORDER BY id DESC LIMIT 1", lk.ns02.id);
  ok(Math.abs(han.gio - 24) < 0.01, `${ten}: hạn liên kết là 24 giờ`, han);

  // Tạo lẻ từng người.
  r = await goi('POST', '/api/admin/users', { username: 'le.mot', full_name: 'Người Thử Lẻ' });
  ok(r.status === 200 && r.data.links?.length === 1 && (await dangNhap('le.mot', MAT_KHAU_CU)).status === 401, `${ten}: tạo lẻ không mật khẩu cũng chỉ có liên kết`, r.data || r.text);

  // Quyền theo từng tài khoản.
  const hrPw = pw();
  await goi('POST', '/api/admin/users', { username: 'hr.thu', full_name: 'Nhân Sự Thử', password: hrPw, roles: ['staff', 'hr'] });
  r = await goi('POST', '/api/admin/users', { username: 'qt.phu', full_name: 'Quản Trị Phụ', roles: ['staff', 'admin'] });
  const qtPhu = r.data?.id;
  const hr = await phien('hr.thu', hrPw);
  r = await capLai([qtPhu], hr);
  ok(r.status === 200 && r.data.links.length === 0 && r.data.skipped.length === 1, `${ten}: người không phải quản trị hệ thống không lấy được liên kết của quản trị`, r.data || r.text);
  const nv = await phien('ns02', moiA);
  ok((await capLai([lk.ns03.id], nv)).status === 403, `${ten}: nhân viên thường không cấp được liên kết`);
  await mayChu.tat(); mayChu = null;

  // Máy đang đặt DEFAULT_PASSWORD: quy trình cũ giữ nguyên, và vẫn đóng được từng tài khoản chưa dùng.
  const chung = pw();
  mayChu = await dungMayChu(data, { DEFAULT_PASSWORD: chung });
  // Quản trị phụ (tạo ở trên, chưa có mật khẩu): cho mượn băm mật khẩu của ns02 trên CSDL tạm.
  sua(data, "UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE username = 'ns02'), must_change_password = 0 WHERE username = 'qt.phu'");
  const quanTri = (await dangNhap('qt.phu', moiA)).cookie;
  r = await nhap(['cu01', 'cu02'], quanTri);
  ok(r.status === 200 && r.data.created === 2 && r.data.links.length === 0, `${ten}: có DEFAULT_PASSWORD thì nhập như cũ`, r.data || r.text);
  ok((await dangNhap('cu01', chung)).status === 200, `${ten}: có DEFAULT_PASSWORD thì đăng nhập bằng mật khẩu chung`);
  const idCu = sql(data, "SELECT id FROM users WHERE username = 'cu02'").id;
  r = await capLai([idCu], quanTri);
  ok(r.data?.links?.length === 1 && (await dangNhap('cu02', chung)).status === 401, `${ten}: cấp liên kết thì mật khẩu chung hết hiệu lực với người đó`, r.data || r.text);
  await mayChu.tat(); mayChu = null;
}

try {
  ok(!!MAT_KHAU_CU, 'đọc được giá trị cũ từ lịch sử Git (cần bản đủ lịch sử)');
  await kiem('Node', (data, them = {}) => dungNode(data, them));
  const health = await fetch(`${(process.env.BASE || '').replace(/\/+$/, '')}/health`).then((x) => x.json()).catch(() => null);
  if (health && 'sqlite' in health) await kiem('Rust', (data, them = {}) => dungRust(data, them));
  else console.log('  (không kiểm cổng Rust: máy chủ của lượt này là Node)');
} catch (e) {
  fail++; console.log('  ✗', e.stack || e.message);
} finally {
  await mayChu?.tat().catch(() => {});
  if (fail) console.log(`  nhật ký: ${tmp}`);
  else { await sleep(1000); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tệp còn khoá trên Windows */ } }
}

const code = E.report(pass, fail);
await new Promise((res) => setTimeout(res, 50));
process.exit(code);
