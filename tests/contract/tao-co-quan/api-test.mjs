// Tạo cơ quan mới trong một thao tác (`dinh-tuyen tao`), rồi xoá (`dinh-tuyen xoa`). Bộ này TỰ dựng bộ
// định tuyến trên thư mục tạm; không dùng CSDL của cổng kiểm (--base chỉ để biết đang đo cổng Rust).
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
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = path.join(E.REPO, 'platform-rust', 'target', 'debug', process.platform === 'win32' ? 'dinh-tuyen.exe' : 'dinh-tuyen');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-tao-co-quan-'));
const dir = (n) => path.join(tmp, n);
const CONTROL = dir('danh-ba.db');
const freePort = async () => {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
};
const PORT = await freePort();
const env = {
  ...process.env,
  CONTROL_DB: CONTROL, DINH_TUYEN_BIND: `127.0.0.1:${PORT}`,
  PORTED_MODULES: 'news,tasks,requests,hrm,docs,drive,chat,timeoff,attendance,automation,workflow,kpi,dashboard,portal,onboarding,training,esign,recruit,goals,meetings,assets,tables,delegation,booking,admin,citizen,gpmb,ipm,payroll',
  PORTED_CORE: 'directory,comments,files,search,home,notifications',
  DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', RUST_LOG: 'info',
};
delete env.TRUST_PROXY; delete env.COOKIE_SECURE;

const lenh = (...args) => spawnSync(exe, args, { env, cwd: tmp, encoding: 'utf8', timeout: 240000 });
const viet = (ten, v) => { fs.writeFileSync(dir(ten), JSON.stringify(v)); return dir(ten); };
const tokenIn = (s) => /reset-password\?token=(\S+)/.exec(s || '')?.[1];
const pw = () => `Kt1${crypto.randomBytes(9).toString('hex')}Z`;
const tepTrong = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name)) : []);

/** Gửi yêu cầu với `Host` tùy ý (fetch không cho đặt `Host`). */
const call = (host, method, url, { body, cookie } = {}) => new Promise((resolve) => {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const h = { Host: host, 'X-Requested-With': 'qtdh' };
  if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = data.length; }
  if (cookie) h.Cookie = cookie;
  const req = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: h, setHost: false }, (res) => {
    const parts = [];
    res.on('data', (c) => parts.push(c));
    res.on('end', () => {
      const text = Buffer.concat(parts).toString();
      let d = null; try { d = JSON.parse(text); } catch { /* không phải JSON */ }
      resolve({ status: res.statusCode, data: d, text, cookie: (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ') });
    });
  });
  req.on('error', (e) => resolve({ status: 0, data: null, text: e.message }));
  req.end(data);
});
const up = async (host, sec = 120) => {
  for (let i = 0; i < sec * 4; i++) {
    if ((await call(host, 'GET', '/health')).status === 200) return true;
    await sleep(250);
  }
  return false;
};

/** Mở CSDL cơ quan chỉ-đọc: số dòng từng bảng và mọi ô chữ. */
const soiCsdl = (thuMuc) => {
  const db = new DatabaseSync(path.join(thuMuc, 'app.db'), { readOnly: true });
  const bang = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
    .filter((t) => !/^CREATE VIRTUAL/i.test(t.sql)).map((t) => t.name);
  const dem = {}; const chu = [];
  for (const b of bang) {
    const rows = db.prepare(`SELECT * FROM "${b}"`).all();
    dem[b] = rows.length;
    for (const r of rows) for (const [cot, v] of Object.entries(r)) if (typeof v === 'string') chu.push([b, cot, v]);
  }
  db.close();
  return { dem, chu };
};
const DAU_CO_QUAN_CU = /bình quới|binh ?quoi|bqlda|thạnh mỹ tây|metro|hcth|của Ban(?!\p{L})/iu;

const log = fs.openSync(dir('dinh-tuyen.log'), 'a');
let front;
try {
  // ── Cấu hình thiếu / sai thì không dựng gì ──────────────────────────────────
  const CHUNG = { co_quan_chu_quan: 'Ủy ban nhân dân xã Thử Nghiệm', ten_ngan: 'Ban Thử Nghiệm', dia_danh: 'Thử Nghiệm' };
  const thieu = viet('thieu.json', { ...CHUNG, dia_danh: '  ' });
  let r = lenh('tao', 'thu', 'Cơ quan thử', dir('thu'), 'thu.test', thieu);
  ok(r.status !== 0 && !fs.existsSync(dir('thu')), 'thiếu địa danh: từ chối, không tạo thư mục', r.stderr);
  const sai = viet('sai.json', { ...CHUNG, phong_ban: [{ ten: '' }] });
  r = lenh('tao', 'thu', 'Cơ quan thử', dir('thu'), 'thu.test', sai);
  ok(r.status !== 0 && !fs.existsSync(dir('thu')), 'phòng ban không tên: từ chối', r.stderr);

  // ── Cơ quan cũ, có dữ liệu riêng ────────────────────────────────────────────
  const cu = viet('cu.json', { co_quan_chu_quan: 'Ủy ban nhân dân phường Bình Quới', ten_ngan: 'Ban QLDA Bình Quới', dia_danh: 'Bình Quới' });
  r = lenh('tao', 'cu', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới', dir('cu'), 'cu.test', cu);
  ok(r.status === 0 && tokenIn(r.stdout), 'tạo cơ quan cũ', r.stderr || r.stdout);
  const tokenCu = tokenIn(r.stdout);
  // Cơ quan trắng, không khai phòng ban: mốc đếm từng bảng.
  r = lenh('tao', 'mau', 'Cơ quan Mẫu', dir('mau'), 'mau.test', viet('mau.json', CHUNG));
  ok(r.status === 0, 'tạo cơ quan mốc', r.stderr || r.stdout);
  const demMau = soiCsdl(dir('mau')).dem;
  ok(demMau.pr_templates === 0 && soiCsdl(dir('cu')).dem.pr_templates === 1, 'mẫu bảng lương của Ban chỉ gieo cho chính Ban', demMau.pr_templates);

  front = spawn(exe, [], { env, cwd: tmp, stdio: ['ignore', log, log] });
  ok(await up('cu.test'), 'cơ quan cũ khởi động');
  const matKhauCu = pw();
  r = await call('cu.test', 'POST', '/api/auth/reset', { body: { token: tokenCu, new_password: matKhauCu } });
  ok(r.status === 200, 'admin cũ đặt mật khẩu', r);
  r = await call('cu.test', 'POST', '/api/auth/login', { body: { username: 'admin', password: matKhauCu } });
  const cookieCu = r.cookie;
  r = await call('cu.test', 'POST', '/api/admin/departments', { cookie: cookieCu, body: { name: 'Phòng bí mật Bình Quới' } });
  ok(r.status === 200, 'cơ quan cũ có dữ liệu riêng', r);

  // ── Một thao tác, bộ định tuyến đang chạy ───────────────────────────────────
  const moi = viet('moi.json', {
    ...CHUNG,
    phong_ban: [{ ten: 'Phòng Tổng hợp', ma: 'TH' }, { ten: 'Phòng Kế hoạch' }],
    chuc_danh: [{ ten: 'Giám đốc', ma: 'GD', cap: 1 }],
  });
  r = lenh('tao', 'thu-nghiem', 'Cơ quan Thử Nghiệm', dir('tn'), 'thu-nghiem.test,tn.test', moi);
  const ra = r.stdout || '';
  const token = tokenIn(ra);
  ok(r.status === 0 && token, 'tạo cơ quan Thử Nghiệm bằng một lệnh', r.stderr || ra);
  ok(ra.includes('http://thu-nghiem.test/ui/reset-password?token='), 'liên kết trỏ đúng tên miền đầu', ra);
  ok(!/password\s*[:=]\s*\S/i.test(ra), 'không in mật khẩu nào', ra);
  const tep = tepTrong(dir('tn'));
  ok(tep.length > 0 && !tep.some((f) => /MAT-KHAU/i.test(f)), 'không có tệp mật khẩu', tep);
  ok(!tep.some((f) => fs.readFileSync(f).includes(Buffer.from(token || 'x'))), 'mã trong liên kết không nằm trên đĩa');

  // ── Không một bản ghi nào của cơ quan cũ ────────────────────────────────────
  const moiDb = soiCsdl(dir('tn'));
  ok(Object.keys(moiDb.dem).length > 100, 'soi đủ mọi bảng', Object.keys(moiDb.dem).length);
  const dinhCu = moiDb.chu.filter(([, , v]) => DAU_CO_QUAN_CU.test(v));
  ok(dinhCu.length === 0, 'không ô chữ nào mang tên cơ quan cũ', dinhCu.slice(0, 5));
  const them = { departments: 2, positions: 1 };
  const lech = Object.entries(moiDb.dem).filter(([b, n]) => n !== demMau[b] + (them[b] || 0) && b !== 'settings');
  ok(lech.length === 0 && Object.keys(demMau).length === Object.keys(moiDb.dem).length, 'số dòng TỪNG bảng bằng cơ quan vừa tạo trắng, cộng đúng phần khai', lech.map(([b, n]) => `${b}:${n}/${demMau[b]}`));
  ok(moiDb.dem.users === 1 && moiDb.dem.password_resets === 1 && moiDb.dem.files === 0 && moiDb.dem.audit_logs === demMau.audit_logs, 'chỉ một tài khoản, chưa có tệp', moiDb.dem);
  ok(moiDb.dem.role_permissions > 20 && moiDb.dem.permissions > 50, 'vai trò và quyền đã gieo', [moiDb.dem.permissions, moiDb.dem.role_permissions]);

  ok(moiDb.dem.hrm_job_positions === 0, 'không thừa hưởng danh mục vị trí việc làm', moiDb.dem.hrm_job_positions);

  // ── Đặt mật khẩu bằng liên kết ──────────────────────────────────────────────
  ok(await up('thu-nghiem.test'), 'cơ quan mới dùng được ngay, không khởi động lại');
  r = lenh('lien-ket', 'thu-nghiem');
  const token2 = tokenIn(r.stdout);
  ok(r.status === 0 && token2 && token2 !== token, 'cấp lại liên kết mà không tạo lại cơ quan', r.stderr);
  const matKhau = pw();
  r = await call('thu-nghiem.test', 'POST', '/api/auth/reset', { body: { token, new_password: matKhau } });
  ok(r.status === 400, 'liên kết cũ bị huỷ khi cấp lại', r);
  r = await call('cu.test', 'POST', '/api/auth/reset', { body: { token: token2, new_password: matKhau } });
  ok(r.status === 400, 'liên kết cơ quan này vô giá trị ở cơ quan khác', r);
  r = await call('thu-nghiem.test', 'POST', '/api/auth/reset', { body: { token: token2, new_password: matKhau } });
  ok(r.status === 200, 'đặt mật khẩu bằng liên kết', r);
  r = await call('thu-nghiem.test', 'POST', '/api/auth/reset', { body: { token: token2, new_password: pw() } });
  ok(r.status === 400, 'liên kết chỉ dùng một lần', r);
  r = await call('thu-nghiem.test', 'POST', '/api/auth/login', { body: { username: 'admin', password: matKhau } });
  ok(r.status === 200 && r.data?.user?.must_change_password === false, 'admin đăng nhập, không bị ép đổi lần nữa', r);
  const cookie = r.cookie;
  r = lenh('lien-ket', 'thu-nghiem');
  ok(r.status !== 0 && !tokenIn(r.stdout), 'admin đã đặt mật khẩu: không cấp liên kết nữa', r.stdout);
  r = lenh('lien-ket', 'cu');
  ok(r.status !== 0 && !tokenIn(r.stdout), 'cả với cơ quan cũ', r.stdout);
  const g = (u) => call('thu-nghiem.test', 'GET', u, { cookie });

  // ── Thấy đủ phân hệ, đúng tên cơ quan ───────────────────────────────────────
  r = await g('/api/admin/apps');
  const apps = r.data?.apps || [];
  ok(apps.length === 30 && apps.every((a) => a.enabled), 'đủ 29 phân hệ và lõi, không phân hệ nào bị tắt', apps.filter((a) => !a.enabled));
  const khongQuyen = apps.filter((a) => !a.perms && !['core', 'portal'].includes(a.code)).map((a) => a.code);
  ok(khongQuyen.length === 0, 'phân hệ nào cũng đã gieo quyền', khongQuyen);
  r = await g('/api/meta');
  ok(r.data?.orgName === 'Cơ quan Thử Nghiệm' && r.data?.orgShort === 'Ban Thử Nghiệm' && r.data?.parentOrg === CHUNG.co_quan_chu_quan, 'trang đăng nhập mang tên cơ quan mới', r.data);
  r = await g('/api/directory/departments');
  ok(r.status === 200 && r.text.includes('Phòng Tổng hợp') && r.text.includes('Phòng Kế hoạch') && !DAU_CO_QUAN_CU.test(r.text), 'cơ cấu phòng ban theo khai báo', r.text);
  // Phân hệ bồi thường không cho admin `*` xem ngầm: cấp quyền xem ngay trên CSDL tạm để đọc danh mục.
  const dbTn = new DatabaseSync(path.join(dir('tn'), 'app.db'));
  dbTn.exec('PRAGMA busy_timeout = 5000');
  dbTn.prepare("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, 'gpmb.view' FROM roles WHERE code = 'admin'").run();
  dbTn.close();
  r = await g('/api/gpmb/meta');
  const phuong = (r.data?.catalogs?.wards || []).map((x) => x.name);
  ok(phuong.join() === 'Thử Nghiệm' && (r.data?.catalogs?.quarters || []).length === 0, 'địa bàn theo địa danh cơ quan mới', r.data?.catalogs?.wards ?? r);
  for (const u of ['/api/auth/me', '/api/admin/users', '/api/directory/users', '/api/tasks', '/api/news/posts', '/api/hrm/meta', '/api/docs/meta', '/api/kpi/meta', '/api/assets/meta', '/api/meetings/meta', '/api/citizen/meta']) {
    r = await g(u);
    ok(r.status !== 0 && r.status < 500 && !r.text.includes('Phòng bí mật'), `${u}: không lỗi máy chủ, không dữ liệu cơ quan cũ`, [r.status, r.text.slice(0, 200)]);
  }

  const lai = soiCsdl(dir('tn')).chu.filter(([, , v]) => DAU_CO_QUAN_CU.test(v));
  ok(lai.length === 0, 'sau khi phục vụ (khởi động lại phần gieo) vẫn không có chữ của cơ quan cũ', lai.slice(0, 5));

  // ── Không ghi đè cơ quan hay thư mục sẵn có ─────────────────────────────────
  ok(lenh('tao', 'thu-nghiem', 'Trùng mã', dir('tn2'), 'khac.test', moi).status !== 0 && !fs.existsSync(dir('tn2')), 'trùng mã: từ chối');
  ok(lenh('tao', 'khac', 'Trùng tên miền', dir('tn3'), 'cu.test', moi).status !== 0 && !fs.existsSync(dir('tn3')), 'trùng tên miền: từ chối, không để lại thư mục');
  fs.mkdirSync(dir('san'), { recursive: true }); fs.writeFileSync(path.join(dir('san'), 'quan-trong.txt'), 'x');
  ok(lenh('tao', 'khac', 'Thư mục có sẵn', dir('san'), 'khac.test', moi).status !== 0 && fs.existsSync(path.join(dir('san'), 'quan-trong.txt')), 'thư mục đang có dữ liệu: từ chối, giữ nguyên');
  ok(lenh('tao', 'khac', 'Lồng', path.join(dir('cu'), 'con'), 'khac.test', moi).status !== 0 && !fs.existsSync(path.join(dir('cu'), 'con')), 'thư mục lồng trong cơ quan khác: từ chối');

  // ── Xoá ─────────────────────────────────────────────────────────────────────
  fs.mkdirSync(dir('tay'), { recursive: true }); fs.writeFileSync(path.join(dir('tay'), 'app.db'), '');
  ok(lenh('them', 'tay', 'Ghi tay', dir('tay'), 'tay.test').status === 0, 'ghi tay một thư mục vào danh bạ');
  r = lenh('xoa', 'tay', '--xac-nhan', 'tay');
  ok(r.status !== 0 && fs.existsSync(path.join(dir('tay'), 'app.db')), 'không xoá thư mục không do lệnh tao dựng', r.stderr);
  ok(lenh('xoa', 'thu-nghiem').status !== 0 && lenh('xoa', 'thu-nghiem', '--xac-nhan', 'cu').status !== 0 && fs.existsSync(path.join(dir('tn'), 'app.db')), 'thiếu hoặc sai xác nhận: không xoá');
  r = lenh('xoa', 'thu-nghiem', '--xac-nhan', 'thu-nghiem');
  ok(r.status === 0, 'xoá cơ quan đang chạy', r.stderr || r.stdout);
  ok(!fs.existsSync(dir('tn')) && !fs.readdirSync(tmp).some((n) => n.startsWith('tn.')), 'dữ liệu đi hết', fs.readdirSync(tmp));
  const db = new DatabaseSync(CONTROL, { readOnly: true });
  const con = db.prepare("SELECT (SELECT COUNT(*) FROM co_quan WHERE ma = 'thu-nghiem') a, (SELECT COUNT(*) FROM ten_mien WHERE ma = 'thu-nghiem') b").get();
  db.close();
  ok(con.a === 0 && con.b === 0, 'danh bạ không còn', con);
  ok((await call('thu-nghiem.test', 'GET', '/api/auth/me', { cookie })).status === 421, 'tên miền đã xoá: từ chối');
  ok((await call('cu.test', 'GET', '/api/auth/me', { cookie: cookieCu })).status === 200, 'cơ quan khác không bị ảnh hưởng');
  ok(!fs.readFileSync(dir('dinh-tuyen.log'), 'utf8').includes(token2 || 'x'), 'nhật ký không chứa mã');
} finally {
  front?.kill('SIGKILL');
  fs.closeSync(log);
  if (fail) console.log(`  nhật ký: ${dir('dinh-tuyen.log')}`);
  else { await sleep(1500); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tệp còn khoá trên Windows */ } }
}

const code = E.report(pass, fail);
await new Promise((res) => setTimeout(res, 50));
process.exit(code);
