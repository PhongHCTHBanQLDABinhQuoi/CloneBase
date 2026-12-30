// Tên miền nào → cơ quan nào. Bộ này TỰ dựng bộ định tuyến `dinh-tuyen` với hai cơ quan trên thư mục
// tạm trống (không dùng máy chủ của cổng kiểm, chỉ dùng --base để biết đang đo cổng Rust).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const BASE = (process.env.BASE || '').replace(/\/+$/, '');
const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
if (!health || !('sqlite' in health)) {
  console.log('  (bỏ qua: máy chủ không phải cổng Rust)');
  const ma = E.report(0, 0);
  await new Promise((r) => setTimeout(r, 50));
  process.exit(ma);
}

let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = (n) => path.join(E.REPO, 'platform-rust', 'target', 'debug', process.platform === 'win32' ? `${n}.exe` : n);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-dinh-tuyen-'));
const dir = (n) => path.join(tmp, n);
const CONTROL = dir('danh-ba.db');
const newOrg = (n) => { fs.mkdirSync(dir(n), { recursive: true }); fs.writeFileSync(path.join(dir(n), 'app.db'), ''); return dir(n); };

/** Máy chủ giả đóng vai Node: ghi lại mọi yêu cầu nhận được. */
const fakeNode = async (name) => {
  const seen = [];
  const s = http.createServer((q, r) => { seen.push(q.url); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ node: name })); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}`, seen, close: () => s.close() };
};
const freePort = async () => {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
};

const nodeA = await fakeNode('a');
const trap = await fakeNode('bay'); // nằm trong môi trường của bộ định tuyến: không cơ quan nào được chạm tới
const PORT = await freePort();
const env = {
  ...process.env,
  CONTROL_DB: CONTROL, DINH_TUYEN_BIND: `127.0.0.1:${PORT}`,
  PORTED_MODULES: 'news,tasks,drive,admin', PORTED_CORE: 'files,directory', DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', RUST_LOG: 'info',
  // Các biến dưới đây KHÔNG được lọt xuống tiến trình cơ quan.
  DATABASE_URL: `sqlite:${dir('bay.db').replaceAll('\\', '/')}`, NODE_UPSTREAM: trap.url, UPLOAD_DIR: dir('bay-tep'), BACKUP_DIR: dir('bay-sao-luu'),
  DEFAULT_PASSWORD: 'Bay1matKhauChung', INTERNAL_EVENT_SECRET: 'bay-khoa-su-kien',
};
delete env.TRUST_PROXY;

const them = (...args) => spawnSync(exe('dinh-tuyen'), ['them', ...args], { env, cwd: tmp, encoding: 'utf8' });
const dirA = newOrg('a'); const dirB = newOrg('b');
let r = them('a', 'Cơ quan A', dirA, 'a.test,bi-danh.a.test', nodeA.url);
ok(r.status === 0, 'danh bạ: thêm cơ quan A', r.stderr || r.stdout || r.error?.message);
r = them('b', 'Cơ quan B', dirB, 'b.test');
ok(r.status === 0, 'danh bạ: thêm cơ quan B', r.stderr || r.stdout);
newOrg('c'); newOrg('d');
ok(them('c', 'C', dir('c'), 'A.TEST:443').status !== 0, 'danh bạ: tên miền của cơ quan khác bị từ chối');
ok(them('c', 'C', path.join(dirA, '.'), 'c.test').status !== 0, 'danh bạ: trùng thư mục bị từ chối');
fs.mkdirSync(path.join(dirA, 'uploads'), { recursive: true }); fs.writeFileSync(path.join(dirA, 'uploads', 'app.db'), '');
ok(them('c', 'C', path.join(dirA, 'uploads'), 'c.test').status !== 0, 'danh bạ: thư mục lồng trong cơ quan khác bị từ chối');
fs.rmSync(path.join(dirA, 'uploads', 'app.db'));
ok(them('c', 'C', dir('c'), 'c.test', `${nodeA.url}/`).status !== 0, 'danh bạ: dùng chung Node bị từ chối');
ok(them('c', 'C', tmp, 'c.test').status !== 0, 'danh bạ: thư mục không có app.db bị từ chối');
const count = () => { const db = new DatabaseSync(CONTROL); const n = db.prepare('SELECT (SELECT COUNT(*) FROM co_quan) a, (SELECT COUNT(*) FROM ten_mien) b').get(); db.close(); return `${n.a}/${n.b}`; };
ok(count() === '2/3', 'danh bạ: lệnh bị từ chối không để lại dòng nào', count());

const log = fs.openSync(dir('dinh-tuyen.log'), 'a');
const front = spawn(exe('dinh-tuyen'), [], { env, cwd: tmp, stdio: ['ignore', log, log] });

/** Gửi yêu cầu với `Host` tùy ý (fetch không cho đặt `Host`). */
const call = (host, method, url, { body, cookie, headers = {}, raw } = {}) => new Promise((resolve) => {
  const data = raw ?? (body === undefined ? null : Buffer.from(JSON.stringify(body)));
  const h = { ...(host === null ? {} : { Host: host }), 'X-Requested-With': 'qtdh', ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (data) h['Content-Length'] = data.length;
  if (cookie) h.Cookie = cookie;
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: h, setHost: false }, (res) => {
    const parts = [];
    res.on('data', (c) => parts.push(c));
    res.on('end', () => {
      const buf = Buffer.concat(parts);
      let d = null; try { d = JSON.parse(buf.toString()); } catch { /* không phải JSON */ }
      resolve({ status: res.statusCode, data: d, buf, cookie: (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ') });
    });
  });
  req.on('error', (e) => resolve({ status: 0, data: null, error: e.message }));
  req.end(data);
});
const up = async (host, sec = 120) => {
  for (let i = 0; i < sec * 4; i++) {
    const h = await call(host, 'GET', '/health');
    if (h.status === 200) return true;
    await sleep(250);
  }
  return false;
};

try {
  ok(await up('a.test') && await up('b.test'), 'hai cơ quan khởi động được');

  // Admin từng cơ quan đặt mật khẩu qua liên kết một lần; không tệp nào chứa mật khẩu.
  const pw = () => `Kt1${crypto.randomBytes(9).toString('hex')}Z`;
  const signIn = async (host, ma, d) => {
    ok(!fs.existsSync(path.join(d, 'data', 'MAT-KHAU-ADMIN-LAN-DAU.txt')), `${ma}: không có tệp mật khẩu`);
    const out = spawnSync(exe('dinh-tuyen'), ['lien-ket', ma], { env, cwd: tmp, encoding: 'utf8' });
    const token = /reset-password\?token=(\S+)/.exec(out.stdout || '')?.[1];
    const password = pw();
    await call(host, 'POST', '/api/auth/reset', { body: { token, new_password: password } });
    const s = await call(host, 'POST', '/api/auth/login', { body: { username: 'admin', password } });
    return { token, password, cookie: s.cookie, status: s.status };
  };
  const A = await signIn('a.test', 'a', dirA);
  const B = await signIn('b.test', 'b', dirB);
  ok(A.status === 200 && B.status === 200 && A.token !== B.token, 'mỗi cơ quan một admin riêng', [A.status, B.status]);
  const a = (m, u, o = {}) => call('a.test', m, u, { cookie: A.cookie, ...o });
  const b = (m, u, o = {}) => call('b.test', m, u, { cookie: B.cookie, ...o });
  const me = await a('GET', '/api/auth/me');
  ok(me.status === 200, 'admin A đăng nhập được ở tên miền A', me);
  ok((await call('bi-danh.a.test', 'GET', '/api/auth/me', { cookie: A.cookie })).status === 200, 'tên miền phụ của A vào đúng A');
  ok((await call('A.TEST:8443', 'GET', '/api/auth/me', { cookie: A.cookie })).status === 200, 'Host khác hoa thường, có cổng vẫn đúng cơ quan');

  // ── Admin A không vào được B ────────────────────────────────────────────────
  r = await call('b.test', 'GET', '/api/auth/me', { cookie: A.cookie });
  ok(r.status === 401, 'phiên của admin A vô giá trị ở tên miền B', r);
  r = await call('b.test', 'GET', '/api/admin/users', { cookie: A.cookie });
  ok(r.status === 401, 'admin A không xem được người dùng của B', r);
  r = await call('b.test', 'POST', '/api/auth/login', { body: { username: 'admin', password: A.password } });
  ok(r.status === 401, 'mật khẩu admin A không đăng nhập được ở B', r);

  // ── Dữ liệu nghiệp vụ ───────────────────────────────────────────────────────
  const secret = `Phong-rieng-cua-A-${crypto.randomBytes(4).toString('hex')}`;
  const dept = await a('POST', '/api/admin/departments', { body: { name: secret } });
  ok(dept.status === 200 && dept.data?.id > 0, 'A tạo phòng ban', dept);
  ok((await a('GET', '/api/directory/departments')).buf.includes(secret), 'A thấy phòng ban của mình');
  r = await b('GET', '/api/directory/departments');
  ok(r.status === 200 && !r.buf.includes(secret), 'B không thấy phòng ban của A', r);

  const content = `noi-dung-tep-cua-A-${crypto.randomBytes(8).toString('hex')}`;
  const boundary = 'ranhgioi';
  const form = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="rieng-a.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`);
  r = await a('POST', '/api/files', { raw: form, headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` } });
  const fileId = r.data?.files?.[0]?.id ?? r.data?.items?.[0]?.id ?? r.data?.[0]?.id;
  ok(r.status === 200 && fileId > 0, 'A tải tệp lên', r);
  r = await a('GET', `/api/files/${fileId}`);
  ok(r.status === 200 && r.buf.toString() === content, 'A tải lại đúng nội dung', r.status);
  r = await b('GET', `/api/files/${fileId}`);
  ok(r.status === 404 && !r.buf.includes(content), 'B không tải được tệp của A dù đoán đúng mã', r.status);
  const files = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length : 0);
  ok(files(path.join(dirA, 'uploads')) === 1 && files(path.join(dirB, 'uploads')) === 0, 'tệp nằm trong thư mục của A, không sang B');

  // ── Sao lưu: chỗ dùng chung nguy hiểm nhất nếu chạy chung tiến trình ────────
  const bk = await a('POST', '/api/admin/backups', { body: { note: 'thu' } });
  ok(bk.status === 200 && bk.data?.name, 'A tạo bản sao lưu', bk);
  r = await b('GET', '/api/admin/backups');
  ok(r.status === 200 && r.data.items.length === 0, 'B không thấy bản sao lưu của A', r);
  r = await b('GET', `/api/admin/backups/${bk.data?.name}/download`);
  ok(r.status === 404, 'B không tải được bản sao lưu của A', r.status);
  ok(fs.existsSync(path.join(dirA, 'backups', bk.data?.name || 'x', 'app.db')), 'bản sao lưu nằm trong thư mục của A');

  // ── Node: chỉ cơ quan khai Node mới được chuyển sang ────────────────────────
  r = await a('GET', '/api/khong-co-o-rust');
  ok(r.status === 200 && r.data?.node === 'a', 'A: tuyến chưa port sang đúng Node của A', r);
  const seenA = nodeA.seen.length;
  for (const u of ['/api/khong-co-o-rust', '/api/hrm/meta', '/']) await b('GET', u);
  r = await b('GET', '/api/khong-co-o-rust');
  ok(r.status === 502, 'B không khai Node: tuyến chưa port báo lỗi', r);
  r = await b('GET', '/api/tasks/counts', { headers: { Authorization: 'Bearer ma-gia' } });
  ok(r.status === 502, 'B: yêu cầu mang mã API cũng không sang Node của ai', r);
  ok(nodeA.seen.length === seenA, 'không yêu cầu nào của B tới Node của A', nodeA.seen.slice(seenA));
  ok(trap.seen.length === 0 && !fs.existsSync(dir('bay.db')) && !fs.existsSync(dir('bay-tep')) && !fs.existsSync(dir('bay-sao-luu')), 'biến môi trường của bộ định tuyến không lọt xuống cơ quan', trap.seen);

  // ── Tên miền lạ: từ chối, không rơi về cơ quan nào ──────────────────────────
  for (const [host, label] of [['la.test', 'lạ'], [`127.0.0.1:${PORT}`, 'địa chỉ IP'], ['a.test.la.test', 'ghép đuôi'], ['xa.test', 'ghép đầu'], ['', 'rỗng'], ['a.test, b.test', 'hai tên trong một header']]) {
    r = await call(host, 'GET', '/api/auth/me', { cookie: A.cookie });
    ok(r.status === 421 || r.status === 400, `tên miền ${label}: từ chối`, r.status);
  }
  r = await call('la.test', 'POST', '/api/auth/login', { body: { username: 'admin', password: A.password } });
  ok(r.status === 421 && !r.cookie, 'tên miền lạ: không đăng nhập được', r);
  r = await call('la.test', 'GET', '/api/auth/me', { cookie: A.cookie, headers: { 'X-Forwarded-Host': 'a.test', Forwarded: 'host=a.test' } });
  ok(r.status === 421, 'X-Forwarded-Host không đổi được cơ quan', r.status);
  r = await call('b.test', 'GET', '/api/auth/me', { cookie: A.cookie, headers: { 'X-Forwarded-Host': 'a.test' } });
  ok(r.status === 401, 'X-Forwarded-Host không kéo được B sang A', r.status);
  r = await call('a.test', 'GET', 'http://b.test/api/auth/me', { cookie: A.cookie });
  ok(r.status === 421, 'địa chỉ tuyệt đối trái với Host: từ chối', r.status);

  // ── Địa chỉ khách do bộ định tuyến ghi ──────────────────────────────────────
  await call('a.test', 'POST', '/api/auth/login', { body: { username: 'admin', password: A.password }, headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Real-IP': '203.0.113.9' } });
  const dbA = new DatabaseSync(path.join(dirA, 'app.db'), { readOnly: true });
  const ips = dbA.prepare('SELECT ip FROM login_history').all().map((x) => x.ip);
  dbA.close();
  ok(ips.length >= 2 && !ips.includes('203.0.113.9') && ips.at(-1) === '127.0.0.1', 'khách không tự khai được địa chỉ IP', ips);

  // ── Thêm, ngừng cơ quan khi đang chạy ───────────────────────────────────────
  ok((await call('d.test', 'GET', '/health')).status === 421, 'trước khi thêm: từ chối');
  ok(them('d', 'Cơ quan D', dir('d'), 'd.test').status === 0 && await up('d.test'), 'thêm cơ quan khi đang chạy: dùng được, không sửa mã, không khởi động lại');
  const db = new DatabaseSync(CONTROL);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("UPDATE co_quan SET hoat_dong = 0 WHERE ma = 'b'").run();
  r = await b('GET', '/api/auth/me');
  ok(r.status === 421, 'ngừng cơ quan B: từ chối ngay', r.status);
  ok((await a('GET', '/api/auth/me')).status === 200, 'ngừng B không ảnh hưởng A');
  db.prepare("UPDATE co_quan SET hoat_dong = 1, thu_muc = (SELECT thu_muc FROM co_quan WHERE ma = 'd') || '/.' WHERE ma = 'b'").run();
  r = await b('GET', '/api/auth/me');
  ok(r.status === 421 && (await call('d.test', 'GET', '/health')).status === 421, 'danh bạ sửa tay thành chung thư mục: cả hai bị từ chối', r.status);
  db.close();

  // ── Tắt bộ định tuyến thì tiến trình cơ quan cũng tắt ───────────────────────
  const ports = [...fs.readFileSync(dir('dinh-tuyen.log'), 'utf8').matchAll(/cổng nội bộ[^0-9]*(\d+)/g)].map((m) => Number(m[1]));
  const alive = async (p) => fetch(`http://127.0.0.1:${p}/health`).then(() => true, () => false);
  front.kill('SIGKILL');
  await sleep(2500);
  const left = [];
  for (const p of ports) if (await alive(p)) left.push(p);
  ok(ports.length >= 3 && left.length === 0, 'không còn tiến trình cơ quan mồ côi', { ports, left });
} finally {
  front.kill('SIGKILL');
  nodeA.close(); trap.close();
  fs.closeSync(log);
  if (fail) console.log(`  nhật ký: ${dir('dinh-tuyen.log')}`);
  else { await sleep(500); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tệp còn khoá trên Windows */ } }
}

const code = E.report(pass, fail);
await new Promise((res) => setTimeout(res, 50));
process.exit(code);
