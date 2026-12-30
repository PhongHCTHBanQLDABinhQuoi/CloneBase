// Mật khẩu admin đầu tiên: không còn tệp mật khẩu, và tệp bản cũ để lại chỉ bị xoá khi chắc đã hết hiệu lực.
// Bộ này TỰ dựng Node và cổng Rust trên thư mục tạm; không đụng CSDL của cổng kiểm.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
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
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pw = () => `Kt1${crypto.randomBytes(9).toString('hex')}Z`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-mat-khau-'));
const TEN = 'MAT-KHAU-ADMIN-LAN-DAU.txt';
const mauNode = (p) => `Tài khoản: admin\r\nMật khẩu lần đầu: ${p}\r\n\r\nĐăng nhập xong hệ thống sẽ yêu cầu đổi mật khẩu. Hãy XÓA tệp này sau khi đổi.\r\n`;
const mauRust = (p) => `username: admin\npassword: ${p}\n\nĐổi mật khẩu NGAY sau khi đăng nhập lần đầu, rồi xoá file này.\n`;
const exe = path.join(E.REPO, 'platform-rust', 'target', 'debug', process.platform === 'win32' ? 'platform-web.exe' : 'platform-web');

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
  return { ...e, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', HOST: '127.0.0.1' };
};

let soMayChu = 0;
/** Dựng một máy chủ, chờ sống, trả hàm gọi + nhật ký + hàm tắt. */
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
        const r = await fetch(goc + url, { method, headers: h, body: body && JSON.stringify(body) }).catch((e) => ({ status: 0, text: async () => e.message, headers: new Headers() }));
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
const nodeEnv = (data, them) => ({ ...envSach(), DATA_DIR: data, SEED_DEMO: 'false', ...them });
const dungNode = async (data, them = {}) => {
  const port = await freePort();
  return dung(process.execPath, ['server/index.js'], nodeEnv(data, { PORT: String(port), ...them }), E.REPO, port, '/api/meta');
};
const dangNhap = (m, p) => m.call('POST', '/api/auth/login', { body: { username: 'admin', password: p } });
const doiMatKhau = async (m, cu, moi) => {
  const l = await dangNhap(m, cu);
  return m.call('POST', '/api/auth/change-password', { cookie: l.cookie, body: { old_password: cu, new_password: moi } });
};

let mayChu;
try {
  // ── Node, CSDL mới, không đặt ADMIN_PASSWORD ────────────────────────────────
  const d1 = path.join(tmp, 'moi');
  mayChu = await dungNode(d1);
  const tepTrong = () => fs.readdirSync(d1, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));
  ok(!tepTrong().some((f) => /MAT-KHAU/i.test(path.basename(f))), 'Node: dựng CSDL mới không ghi tệp mật khẩu', tepTrong());
  ok(!/token=|mật khẩu lần đầu/i.test(mayChu.nhatKy()) && mayChu.nhatKy().includes('lien-ket-admin'), 'Node: nhật ký khởi động chỉ chỉ cách lấy liên kết', mayChu.nhatKy());
  const capLienKet = () => spawnSync(process.execPath, ['server/lien-ket-admin.js', 'http://vi-du.test/'], { env: nodeEnv(d1), cwd: E.REPO, encoding: 'utf8' });
  const tokenIn = (s) => /^http:\/\/vi-du\.test\/#\/reset-password\?token=(\S+)$/m.exec(s || '')?.[1];
  let r = capLienKet();
  const tokenCu = tokenIn(r.stdout);
  ok(r.status === 0 && tokenCu, 'Node: lệnh cấp liên kết', r.stderr || r.stdout);
  const token = tokenIn(capLienKet().stdout);
  ok(token && !tepTrong().some((f) => fs.readFileSync(f).includes(Buffer.from(token))), 'Node: mã trong liên kết không nằm trên đĩa');
  const moi = pw();
  r = await mayChu.call('POST', '/api/auth/reset', { body: { token: tokenCu, new_password: moi } });
  ok(r.status === 400, 'Node: cấp lại thì liên kết cũ bị huỷ', r);
  r = await mayChu.call('POST', '/api/auth/reset', { body: { token, new_password: moi } });
  ok(r.status === 200, 'Node: đặt mật khẩu bằng liên kết', r);
  r = await dangNhap(mayChu, moi);
  ok(r.status === 200 && r.data?.user?.must_change_password === false, 'Node: admin đăng nhập được', r);
  r = capLienKet();
  ok(r.status !== 0 && !tokenIn(r.stdout), 'Node: admin đã đặt mật khẩu thì không cấp liên kết', r.stdout);
  await mayChu.tat(); mayChu = null;

  // ── Node, tệp do bản cũ để lại ──────────────────────────────────────────────
  const d2 = path.join(tmp, 'cu');
  const tep = path.join(d2, TEN);
  const con = () => fs.existsSync(tep);
  const P = pw(); const Q = pw(); const S = pw();
  mayChu = await dungNode(d2, { ADMIN_PASSWORD: P });
  await mayChu.tat();
  fs.writeFileSync(tep, mauNode(P));
  mayChu = await dungNode(d2);
  ok(con(), 'Node: admin chưa đổi mật khẩu thì giữ tệp');
  fs.writeFileSync(tep + '.bak', mauNode(P));
  r = await doiMatKhau(mayChu, P, Q);
  ok(r.status === 200 && !con(), 'Node: đổi mật khẩu xong thì tệp bị xoá', r);
  ok(fs.existsSync(tep + '.bak'), 'Node: không đụng tệp khác tên');
  await mayChu.tat();
  const thuGiu = async (noiDung, ten) => {
    fs.writeFileSync(tep, noiDung);
    mayChu = await dungNode(d2);
    ok(con() && fs.readFileSync(tep, 'utf8') === noiDung, ten);
    await mayChu.tat(); mayChu = null;
  };
  await thuGiu(mauNode(P) + 'Ghi chú của người vận hành\r\n', 'Node: tệp đã bị sửa thêm thì giữ');
  await thuGiu(mauNode(Q), 'Node: mật khẩu trong tệp còn đăng nhập được thì giữ');
  await thuGiu('khoá két: xem sổ\r\n', 'Node: tệp cùng tên nhưng nội dung khác thì giữ');
  fs.writeFileSync(tep, mauNode(P));
  mayChu = await dungNode(d2);
  ok(!con(), 'Node: khởi động gặp tệp đã hết hiệu lực thì xoá');
  await mayChu.tat(); mayChu = null;

  // ── Cổng Rust: chỉ xoá tệp nằm cạnh CSDL ────────────────────────────────────
  const d3 = path.join(tmp, 'rust');
  const cwd = path.join(tmp, 'thu-muc-chay');
  const tep3 = path.join(d3, TEN);
  const tepNgoai = path.join(cwd, 'data', TEN);
  fs.mkdirSync(path.dirname(tepNgoai), { recursive: true });
  mayChu = await dungNode(d3, { ADMIN_PASSWORD: P });
  await mayChu.tat();
  fs.writeFileSync(tep3, mauRust(P));
  fs.writeFileSync(tepNgoai, mauRust(P));
  const port = await freePort();
  mayChu = await dung(exe, [], {
    ...envSach(), BIND_ADDR: `127.0.0.1:${port}`, DATABASE_URL: `sqlite:${path.join(d3, 'app.db').replace(/\\/g, '/')}`,
    UPLOAD_DIR: path.join(d3, 'uploads'), NODE_UPSTREAM: 'http://127.0.0.1:1', PORTED_MODULES: '', PORTED_CORE: '', RUST_LOG: 'info',
  }, cwd, port, '/health');
  ok(fs.existsSync(tep3), 'Rust: admin chưa đổi mật khẩu thì giữ tệp');
  r = await doiMatKhau(mayChu, P, S);
  ok(r.status === 200 && !fs.existsSync(tep3), 'Rust: đổi mật khẩu xong thì tệp bị xoá', r);
  ok(fs.existsSync(tepNgoai), 'Rust: tệp ở thư mục đang chạy (không cạnh CSDL) thì giữ');
  ok(![P, S].some((x) => mayChu.nhatKy().includes(x)), 'Rust: nhật ký không chứa mật khẩu');
  await mayChu.tat(); mayChu = null;
} catch (e) {
  fail++; console.log('  ✗', e.message);
} finally {
  await mayChu?.tat().catch(() => {});
  if (fail) console.log(`  nhật ký: ${tmp}`);
  else { await sleep(1000); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tệp còn khoá trên Windows */ } }
}

const code = E.report(pass, fail);
await new Promise((res) => setTimeout(res, 50));
process.exit(code);
