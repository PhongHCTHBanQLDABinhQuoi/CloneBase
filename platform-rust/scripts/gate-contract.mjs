// Chạy bộ kiểm thử hợp đồng XUYÊN QUA CỔNG RUST: mỗi phân hệ một thư mục dữ liệu trống, Node (worker) + Rust (cổng) dùng chung app.db.
//   node gate-contract.mjs <REPO> <EXE> <suite...>
// Mật khẩu/secret sinh ngẫu nhiên mỗi lượt, không in ra. Chỉ dừng tiến trình do chính script này khởi động.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
const [REPO, EXE, ...suites] = process.argv.slice(2);
const N = 8391, R = 8392;
const envFile = fs.readFileSync(process.env.GATE_ENV_FILE || path.join(REPO, 'platform-rust', '.env'), 'utf8');
const ported = (envFile.split(/\r?\n/).find((l) => l.startsWith('PORTED_MODULES=')) || '').replace('PORTED_MODULES=', '').trim().replace(/^"|"$/g, '');
const pw = (p) => p + crypto.randomBytes(6).toString('hex') + '9Z';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (u) => { for (let i = 0; i < 300; i++) { try { const r = await fetch(u); if (r.status === 200) return true; } catch { /* */ } await sleep(300); } return false; };
const portFree = async (p) => { for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${p}/health`); await sleep(300); } catch { return; } } };
let bad = 0;
for (const suite of suites) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), `gate-${suite}-`));
  const [a, d, t] = [pw('Ad@'), pw('Df@'), pw('Kt@')];
  const secret = crypto.randomBytes(16).toString('hex');
  const kids = [];
  const start = (cmd, args, o, n) => { const f = fs.openSync(path.join(data, n), 'w'); const c = spawn(cmd, args, { ...o, stdio: ['ignore', f, f] }); kids.push(c); return c; };
  try {
    await portFree(N); await portFree(R);
    const nenv = { ...process.env, PORT: String(N), HOST: '127.0.0.1', DATA_DIR: data, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', STRICT_MODULES: '1', SEED_DEMO: 'true', ADMIN_PASSWORD: a, DEFAULT_PASSWORD: d, INTERNAL_EVENT_SECRET: secret };
    for (const k of ['DB_FILE', 'MAIL_OUT_DIR', 'HTTPS_KEY', 'HTTPS_CERT', 'SECURE_COOKIE']) delete nenv[k];
    start(process.execPath, [path.join(REPO, 'server/index.js')], { cwd: REPO, env: nenv }, 'node.log');
    if (!(await wait(`http://127.0.0.1:${N}/api/meta`))) throw new Error('Node không sẵn sàng');
    const db = path.join(data, 'app.db');
    start(EXE, [], { cwd: data, env: { ...process.env, DATABASE_URL: 'sqlite:' + db.replaceAll('\\', '/'), BIND_ADDR: '127.0.0.1:' + R, NODE_UPSTREAM: `http://127.0.0.1:${N}`, PORTED_MODULES: ported, COOKIE_SECURE: 'false', DEFAULT_PASSWORD: d, UPLOAD_DIR: path.join(data, 'uploads'), UI_DIST_DIR: path.join(REPO, 'platform-rust', 'web', 'dist'), INTERNAL_EVENT_SECRET: secret, REDIS_URL: '' } }, 'rust.log');
    if (!(await wait(`http://127.0.0.1:${R}/api/meta`))) throw new Error('Rust không sẵn sàng: ' + fs.readFileSync(path.join(data, 'rust.log'), 'utf8').slice(-600));
    const run = spawn(process.execPath, [path.join(REPO, 'tests/contract/run.mjs'), '--base', `http://127.0.0.1:${R}`, '--db', db, suite], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, QTDH_ADMIN_PW: a, QTDH_DEFAULT_PW: d, QTDH_TEST_PW: t } });
    let out = ''; run.stdout.on('data', (b) => { out += b; }); run.stderr.on('data', (b) => { out += b; });
    const code = await new Promise((r) => run.on('close', r));
    const rl = fs.readFileSync(path.join(data, 'rust.log'), 'utf8').split('\n').filter((l) => /ERROR|panic/.test(l));
    const line = out.split('\n').find((l) => l.includes('│ ' + suite)) || out.split('\n').slice(-6).join(' | ');
    console.log(`${code === 0 ? 'ĐẠT' : 'LỖI'} ${suite}: ${line.trim()}  [rust ERROR/panic: ${rl.length}]`);
    if (code !== 0) { bad++; console.log(out.split('\n').filter((l) => /✗|FAIL|LỖI|KHÔNG|lỗi|fail/i.test(l)).slice(0, 40).join('\n')); }
    if (rl.length) console.log(rl.slice(0, 5).map((l) => l.slice(0, 300)).join('\n'));
  } catch (e) { bad++; console.log(`LỖI ${suite}: ${e.message}`); }
  finally { kids.forEach((k) => k.kill()); await sleep(800); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* */ } }
}
process.exit(bad ? 1 : 0);
