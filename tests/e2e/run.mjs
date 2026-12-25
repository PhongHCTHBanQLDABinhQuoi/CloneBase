#!/usr/bin/env node
// Runner bộ kiểm thử ĐẦU-CUỐI xuyên phân hệ (chạy qua HTTP trên BẢN MẪU RIÊNG).
//
//   node tests/e2e/run.mjs                 dựng bản mẫu (cổng 8190) → gán vai trò → chạy 7 mạch → dọn
//   node tests/e2e/run.mjs 01 04           chỉ chạy các mạch có số/khóa nêu tên (lọc theo tên tệp)
//   node tests/e2e/run.mjs --port 8190     đổi cổng bản mẫu (Node nền = cổng + 1)
//   node tests/e2e/run.mjs --keep          giữ bản mẫu + data-demo sau khi chạy (để soi)
//   node tests/e2e/run.mjs --exe <path>    chỉ định platform-web.exe (mặc định tự dò, có thể dùng BAN_MAU_EXE)
//   node tests/e2e/run.mjs --base <url>    chạy vào máy chủ có sẵn (cần E2E_PW, E2E_ADMIN_PW trong môi trường)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startSample } from './lib/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CIRCUITS = path.join(HERE, 'circuits');

const argv = process.argv.slice(2);
const opt = { port: 8190, keep: false, exe: '', base: '', names: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--port') opt.port = Number(argv[++i]);
  else if (a === '--keep') opt.keep = true;
  else if (a === '--exe') opt.exe = argv[++i];
  else if (a === '--base') opt.base = (argv[++i] || '').replace(/\/+$/, '');
  else if (a.startsWith('-')) { console.error(`Tùy chọn không hợp lệ: ${a}`); process.exit(2); }
  else opt.names.push(a.toLowerCase());
}

const files = fs.readdirSync(CIRCUITS).filter((f) => f.endsWith('.test.mjs'))
  .filter((f) => !opt.names.length || opt.names.some((n) => f.toLowerCase().includes(n)))
  .sort().map((f) => path.join(CIRCUITS, f));
if (!files.length) { console.error('Không có tệp mạch nào khớp.'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ctxFromBase(base) {
  // Chế độ --base: đọc ngữ cảnh từ máy chủ có sẵn (cần E2E_ADMIN_PW).
  const adminPw = process.env.E2E_ADMIN_PW;
  if (!adminPw) throw new Error('Chế độ --base cần E2E_ADMIN_PW (và E2E_PW) trong môi trường.');
  let cookie = '';
  const call = async (m, p, b) => {
    const h = { 'X-Requested-With': 'qtdh' }; if (cookie) h.Cookie = cookie;
    if (b !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(base + p, { method: m, headers: h, body: b !== undefined ? JSON.stringify(b) : undefined });
    for (const c of r.headers.getSetCookie()) { const mm = /^(qtdh_sid=[^;]*)/.exec(c); if (mm) cookie = mm[1]; }
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  await call('POST', '/api/auth/login', { username: 'admin', password: adminPw });
  const ur = await call('GET', '/api/admin/users'); const dr = await call('GET', '/api/directory/departments');
  const users = {}; const depts = {};
  for (const u of (Array.isArray(ur.data) ? ur.data : (ur.data.rows || []))) users[u.username] = { id: u.id, department_id: u.department_id, full_name: u.full_name, roles: u.roles || [] };
  for (const x of (Array.isArray(dr.data) ? dr.data : (dr.data.rows || []))) depts[x.code] = x.id;
  return { users, depts };
}

let sample = null;
let env = { ...process.env };
try {
  if (opt.base) {
    const ctx = await ctxFromBase(opt.base);
    env.E2E_BASE = opt.base; env.E2E_CTX = JSON.stringify(ctx);
    env.E2E_DB = process.env.E2E_DB || '';
    console.log(`[run] dùng máy chủ có sẵn ${opt.base} (${Object.keys(ctx.users).length} tài khoản)`);
  } else {
    sample = await startSample({ port: opt.port, exe: opt.exe, keep: opt.keep });
    env.E2E_BASE = sample.base;
    env.E2E_DB = sample.dbPath;
    env.E2E_PW = sample.userPw;
    env.E2E_ADMIN_PW = sample.adminPw;
    env.E2E_CTX = JSON.stringify(sample.ctx);
    console.log(`[run] bản mẫu: ${sample.base}  ·  CSDL: ${sample.dbPath}`);
  }

  console.log(`[run] chạy ${files.length} mạch (tuần tự):\n  ${files.map((f) => path.basename(f)).join('\n  ')}\n`);
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', ...files],
      { cwd: HERE, env, stdio: 'inherit' });
    child.on('exit', (c) => resolve(c ?? 1));
  });
  process.exitCode = code;
  console.log(`\n[run] node --test kết thúc với mã ${code}`);
} catch (e) {
  console.error(`[run] LỖI dựng/chạy: ${e && e.stack || e}`);
  process.exitCode = 1;
} finally {
  if (sample) { try { await sample.stop(); } catch (e) { console.error('[run] lỗi khi dọn:', e.message); } }
  await sleep(100);
}
