// Vòng đời BẢN MẪU RIÊNG cho bộ kiểm thử đầu-cuối.
//
// Dựng bản mẫu bằng chính hai script của dự án — platform-rust/scripts/ban-mau.mjs (khởi động Node nền +
// gateway Rust trên data-demo/) và ban-mau-nap.mjs (gán vai trò + trưởng đơn vị) — ở MỘT CỔNG RIÊNG, rồi
// "kích hoạt" 16 tài khoản giả (đổi mật khẩu bắt-buộc-lần-đầu sang một mật khẩu CHUNG tạm thời).
//
// KHÔNG gọi 8080/8081 (hệ thống thật). Tự dọn tiến trình + thư mục data-demo của chính mình khi xong.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');              // CloneBase-e2e/
const SCRIPTS = path.join(REPO, 'platform-rust', 'scripts');
const DATA = path.join(REPO, 'data-demo');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 16 tài khoản giả của bản mẫu (xem ban-mau.mjs) — để "kích hoạt" mật khẩu.
const FAKE_USERS = ['gd.mau', 'pgd.mau', 'tp.hcth', 'vanthu.mau', 'tccb.mau', 'cntt.mau', 'cv1.hcth',
  'td.mau', 'tp.khtc', 'kt.mau', 'tp.qlct', 'cv1.qlct', 'tp.bt', 'tt.bt1', 'cv1.bt', 'bv.mau'];

function log(m) { process.stdout.write(`[harness] ${m}\n`); }

async function waitMeta(base, timeoutMs, child, logPath) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (child && child.exitCode !== null && child.exitCode !== undefined)
      throw new Error(`ban-mau.mjs thoát sớm (mã ${child.exitCode}). Xem ${logPath}`);
    try { const r = await fetch(`${base}/api/meta`, { signal: AbortSignal.timeout(3000) }); if (r.status === 200) return Date.now() - t0; } catch { /* chưa lên */ }
    await sleep(500);
  }
  throw new Error(`Bản mẫu không sẵn sàng sau ${timeoutMs / 1000}s ở ${base}`);
}

// HTTP tối thiểu (cookie-jar) để kích hoạt mật khẩu + đọc ngữ cảnh.
function raw(base) {
  let cookie = '';
  return async (method, p, body) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(base + (p.startsWith('/api') ? p : '/api' + p), { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json().catch(() => null) : await res.text() };
  };
}
const mustChange = (d) => !!((d && (d.user || d)).must_change_password);

/** Kích hoạt một tài khoản về mật khẩu CHUNG `target`, xử lý "bắt đổi mật khẩu lần đầu". */
async function activate(base, username, candidates, target) {
  for (const pw of candidates) {
    const call = raw(base);
    const r = await call('POST', '/auth/login', { username, password: pw });
    if (r.status !== 200) continue;
    if (pw === target && !mustChange(r.data)) return 'already';
    const c = await call('POST', '/auth/change-password', { old_password: pw, current_password: pw, new_password: target });
    if (c.status === 200) return 'changed';
    // Đã là target nhưng phải đổi lại (không thể trùng cũ) — chấp nhận dùng target hiện có.
    if (pw === target) return 'already';
  }
  throw new Error(`không kích hoạt được tài khoản ${username} (thử ${candidates.length} mật khẩu)`);
}

export async function startSample({ port = 8190, exe = '', keep = false } = {}) {
  const R = port, N = port + 1;
  const base = `http://127.0.0.1:${R}`;
  // Thư mục dữ liệu phải TRỐNG để bản mẫu seed lại từ đầu (trừ khi --keep để chạy tiếp).
  if (!keep && fs.existsSync(DATA)) { log(`dọn data-demo cũ: ${DATA}`); rmrf(DATA); }

  if (!exe) {
    // Ưu tiên: biến BAN_MAU_EXE; rồi target của worktree này; rồi bản dựng sẵn ở kho chính (chỉ-đọc).
    const cands = [process.env.BAN_MAU_EXE,
      path.join(REPO, 'platform-rust', 'target', 'release', 'platform-web.exe'),
      path.join(REPO, 'platform-rust', 'target', 'debug', 'platform-web.exe'),
      'D:/code banqlda/CloneBase/platform-rust/target/release/platform-web.exe',
      'D:/code banqlda/CloneBase/platform-rust/target/debug/platform-web.exe',
      'D:/code banqlda/CloneBase/platform-rust/target/mau/platform-web.exe'];
    exe = cands.find((p) => p && fs.existsSync(p)) || '';
  }
  if (!exe) throw new Error('Không thấy platform-web.exe — build trước (platform-rust: .\\build.ps1 b -p platform-web) hoặc đặt BAN_MAU_EXE.');
  log(`dùng gateway: ${exe}`);

  fs.mkdirSync(DATA, { recursive: true });
  const logPath = path.join(DATA, 'ban-mau.harness.log');
  const out = fs.openSync(logPath, 'w');
  const child = spawn(process.execPath, [path.join(SCRIPTS, 'ban-mau.mjs')], {
    cwd: REPO, stdio: ['ignore', out, out],
    env: { ...process.env, BAN_MAU_PORT: String(R), BAN_MAU_EXE: exe },
  });
  child.on('exit', (code) => { if (code) log(`ban-mau.mjs đã thoát (mã ${code}) — xem ${logPath}`); });
  log(`khởi động bản mẫu ở cổng ${R} (Node nền ${N}) — PID ${child.pid}`);
  await waitMeta(base, 240000, child, logPath);
  log('bản mẫu đã sẵn sàng; gán vai trò (ban-mau-nap.mjs vai-tro)…');

  // Gán vai trò + trưởng đơn vị bằng chính ban-mau-nap.mjs (chỉ phase 'vai-tro' — chỉ dùng tài khoản admin).
  const nap = spawnSync(process.execPath, [path.join(SCRIPTS, 'ban-mau-nap.mjs'), 'vai-tro'],
    { cwd: REPO, encoding: 'utf8', env: { ...process.env } });
  fs.appendFileSync(logPath, `\n== ban-mau-nap vai-tro ==\n${nap.stdout || ''}${nap.stderr || ''}`);
  if (nap.status !== 0) log(`CẢNH BÁO: ban-mau-nap vai-tro trả mã ${nap.status} (xem ${logPath}) — tiếp tục, sẽ gán bù nếu thiếu`);

  // Đọc mật khẩu bản mẫu (đã sinh ngẫu nhiên, ngoài Git).
  const state = JSON.parse(fs.readFileSync(path.join(DATA, 'ban-mau.json'), 'utf8'));
  const adminPw = state.adminPw, defaultPw = state.defaultPw, userPw = state.userPw;
  const target = `E2e@${crypto.randomBytes(7).toString('hex')}9Z`;         // mật khẩu CHUNG tạm thời (không commit)

  // Kích hoạt admin (vai-tro đã đổi nếu phải) rồi 16 tài khoản giả về mật khẩu CHUNG.
  let adminTargetPw = adminPw;
  // admin: thử mật khẩu hiện có; nếu còn must_change thì đổi sang target.
  {
    const call = raw(base);
    const r = await call('POST', '/auth/login', { username: 'admin', password: adminPw });
    if (r.status === 200 && mustChange(r.data)) {
      const c = await call('POST', '/auth/change-password', { old_password: adminPw, current_password: adminPw, new_password: target });
      if (c.status === 200) adminTargetPw = target;
    }
  }
  const acts = {};
  for (const un of FAKE_USERS) {
    acts[un] = await activate(base, un, [userPw, defaultPw, target], target);
  }
  log(`kích hoạt tài khoản: ${Object.entries(acts).map(([k, v]) => `${k}:${v}`).join(' ')}`);

  // Xây E2E_CTX từ danh bạ thật của máy chủ (admin đọc /api/admin/users + /api/directory/departments).
  const admin = raw(base);
  const al = await admin('POST', '/auth/login', { username: 'admin', password: adminTargetPw });
  if (al.status !== 200) throw new Error(`đăng nhập admin để đọc ngữ cảnh thất bại: ${al.status}`);
  const ur = await admin('GET', '/admin/users');
  const dr = await admin('GET', '/directory/departments');
  const users = {}; const depts = {};
  for (const u of (Array.isArray(ur.data) ? ur.data : (ur.data.rows || ur.data.items || [])))
    users[u.username] = { id: u.id, department_id: u.department_id, full_name: u.full_name, roles: u.roles || [] };
  for (const x of (Array.isArray(dr.data) ? dr.data : (dr.data.rows || dr.data.items || [])))
    depts[x.code] = x.id;

  // Gán bù vai trò nếu vai-tro thiếu (phòng khi script lỗi) — để các mạch có đúng quyền.
  await ensureRoles(admin, users);

  const ctx = { users, depts };
  const dbPath = path.join(DATA, 'app.db');
  return {
    base, dbPath, userPw: target, adminPw: adminTargetPw, ctx,
    pid: child.pid,
    async stop() {
      if (keep) { log(`giữ bản mẫu đang chạy (--keep) ở ${base}; thư mục ${DATA}`); return; }
      log('dừng bản mẫu + dọn thư mục tạm…');
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* */ }
      // Dọn tiến trình còn sót theo cổng (an toàn: chỉ cổng riêng của mình).
      killByPort(R); killByPort(N);
      await sleep(800);
      try { fs.closeSync(out); } catch { /* */ }
      rmrf(DATA);
    },
  };
}

// Vai trò tối thiểu cho các mạch (khớp ROLE_PLAN của ban-mau-nap). Chỉ gán khi còn thiếu.
const WANT_ROLES = {
  'gd.mau': ['staff', 'director'], 'pgd.mau': ['staff', 'director'],
  'tp.hcth': ['staff', 'manager', 'asset_manager'], 'tp.khtc': ['staff', 'manager', 'ipm_finance'],
  'tp.qlct': ['staff', 'manager', 'ipm_manager'], 'tp.bt': ['staff', 'manager', 'gpmb_officer'],
  'tt.bt1': ['staff', 'manager', 'gpmb_officer'], 'vanthu.mau': ['staff', 'clerk'],
  'tccb.mau': ['staff', 'hr'], 'cntt.mau': ['staff', 'admin'], 'td.mau': ['staff', 'citizen_officer'],
  'cv1.hcth': ['staff', 'asset_manager'], 'cv1.qlct': ['staff', 'ipm_manager'],
  'cv1.bt': ['staff', 'gpmb_officer'], 'kt.mau': ['staff', 'ipm_finance'], 'bv.mau': ['staff'],
};
async function ensureRoles(admin, users) {
  for (const [un, want] of Object.entries(WANT_ROLES)) {
    const u = users[un]; if (!u) continue;
    const have = new Set(u.roles || []);
    if (want.every((r) => have.has(r))) continue;
    const r = await admin('PUT', `/admin/users/${u.id}`, { roles: want });
    if (r.status < 400) u.roles = want;
  }
}

function killByPort(port) {
  try {
    const r = spawnSync('cmd', ['/c', `for /f "tokens=5" %a in ('netstat -ano ^| findstr :${port} ^| findstr LISTENING') do taskkill /PID %a /F`], { stdio: 'ignore' });
    return r.status;
  } catch { return -1; }
}
function rmrf(p) {
  for (let k = 0; k < 12; k++) {
    try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch { /* Windows: còn khóa, thử lại */ }
    const until = Date.now() + 400; while (Date.now() < until) { /* chờ */ }
  }
  return false;
}
