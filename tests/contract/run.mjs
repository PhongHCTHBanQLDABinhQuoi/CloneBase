#!/usr/bin/env node
// Runner bộ test hợp đồng API (lưới an toàn khi chuyển phân hệ từ Node sang Rust).
//
//   node tests/contract/run.mjs                       mọi phân hệ, mỗi phân hệ một máy chủ Node MỚI trên dữ liệu tạm trống
//   node tests/contract/run.mjs tasks news            chỉ các phân hệ nêu tên (tên thư mục hoặc mã module)
//   node tests/contract/run.mjs --base http://127.0.0.1:9000 tasks news
//                                                     chạy với máy chủ có sẵn (vd. cổng Rust); cần QTDH_ADMIN_PW, QTDH_DEFAULT_PW,
//                                                     QTDH_TEST_PW trong môi trường; test phụ thuộc SQLite chỉ chạy khi có --db / DB_PATH
// Tùy chọn: --db <app.db>  --data-dir <thư mục dữ liệu>  -j <số phân hệ chạy song song>  --port-from 8300 --port-to 8399
//           --keep (giữ dữ liệu tạm)  --verbose (in toàn bộ đầu ra test)  --list (liệt kê phân hệ)
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

// ---------------------------------------------------------------- Tham số
const argv = process.argv.slice(2);
const opt = { base: process.env.CONTRACT_BASE || '', db: process.env.DB_PATH || '', dataDir: '', jobs: 1, portFrom: 8300, portTo: 8399, keep: false, verbose: false, list: false, names: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const val = () => { const v = argv[++i]; if (v === undefined) { console.error(`Thiếu giá trị cho ${a}`); process.exit(2); } return v; };
  if (a === '--base') opt.base = val();
  else if (a.startsWith('--base=')) opt.base = a.slice(7);
  else if (a === '--db') opt.db = val();
  else if (a === '--data-dir') opt.dataDir = val();
  else if (a === '-j' || a === '--jobs') opt.jobs = Math.max(1, Number(val()) || 1);
  else if (a === '--port-from') opt.portFrom = Number(val());
  else if (a === '--port-to') opt.portTo = Number(val());
  else if (a === '--keep') opt.keep = true;
  else if (a === '--verbose' || a === '-v') opt.verbose = true;
  else if (a === '--list') opt.list = true;
  else if (a === '--chi-ten') opt.chiTen = true;
  else if (a === '--chi-ten-cuc-bo') opt.chiTenCucBo = true;
  else if (a === '--bo') (opt.dirs ||= []).push(val());
  else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  else if (a.startsWith('-')) { console.error(`Tùy chọn không hợp lệ: ${a}`); process.exit(2); }
  else opt.names.push(a);
}
opt.base = opt.base.replace(/\/+$/, '');

// ---------------------------------------------------------------- Danh sách phân hệ (mỗi thư mục con có suite.json)
const suites = fs.readdirSync(HERE, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(HERE, d.name, 'suite.json')))
  .map((d) => ({ dir: d.name, ...JSON.parse(fs.readFileSync(path.join(HERE, d.name, 'suite.json'), 'utf8')) }))
  .sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || a.dir.localeCompare(b.dir));

if (opt.list) {
  for (const s of suites) console.log(`${s.dir.padEnd(20)} ${(s.modules || []).join(', ').padEnd(34)} ${s.title || ''}`);
  process.exit(0);
}
let selected = suites;
// `--bo <thu-muc>`: chon DUNG bo do. Khac voi ten phan he — ten phan he khop ca `dir`
// lan `modules`, nen 'kpi' cung keo theo `kpi-goals` (bo nay khai modules: ['kpi']).
// gate-mod.ps1 dung `--bo` khi da tach ra chay tung bo mot.
if (opt.dirs && opt.dirs.length) {
  const muon = opt.dirs.map((d) => d.toLowerCase());
  selected = suites.filter((s) => muon.includes(s.dir.toLowerCase()));
  const la = muon.filter((d) => !suites.some((s) => s.dir.toLowerCase() === d));
  if (la.length) { console.error(`Không có bộ: ${la.join(', ')}. Dùng --list để xem.`); process.exit(2); }
} else if (opt.names.length) {
  const want = opt.names.map((n) => n.toLowerCase());
  selected = suites.filter((s) => want.some((w) => s.dir === w || (s.modules || []).includes(w)));
  const unknown = want.filter((w) => !suites.some((s) => s.dir === w || (s.modules || []).includes(w)));
  if (unknown.length) { console.error(`Không có phân hệ: ${unknown.join(', ')}. Dùng --list để xem danh sách.`); process.exit(2); }
}

// `--chi-ten`: in ra TÊN THƯ MỤC của những bộ mà tên đã cho nở ra, mỗi dòng một bộ.
// Lọc theo tên phân hệ có thể chọn nhiều bộ (vd `tables` kéo theo `tables-automation`),
// mà ở chế độ --base các bộ dùng chung một CSDL. gate-mod.ps1 dùng cờ này để biết trước
// và chạy từng bộ trên một CSDL sạch riêng.
if (opt.chiTen) {
  for (const s of selected) console.log(s.dir);
  process.exit(0);
}

// `--chi-ten-cuc-bo`: chi in ten nhung bo CO buoc "local". gate-mod.ps1 dung de chay rieng mot
// luot khong `--base` cho chung, vi o che do `--base` chung bi bo qua (xem cho bo qua ben duoi).
if (opt.chiTenCucBo) {
  for (const s of selected) if ((s.steps || []).some((x) => x.local)) console.log(s.dir);
  process.exit(0);
}

// ---------------------------------------------------------------- Tiện ích
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const genPw = (p) => `${p}${crypto.randomBytes(6).toString('hex')}9Z`;
const usedPorts = new Set();
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}
async function allocPort() {
  const span = opt.portTo - opt.portFrom + 1;
  const start = crypto.randomInt(span);
  for (let k = 0; k < span; k++) {
    const p = opt.portFrom + ((start + k) % span);
    if (usedPorts.has(p)) continue;
    if (await portFree(p)) { usedPorts.add(p); return p; }
  }
  throw new Error(`Không còn cổng trống trong khoảng ${opt.portFrom}–${opt.portTo}`);
}
function rmrf(p) {
  for (let k = 0; k < 10; k++) {
    try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch { /* Windows: tệp còn khóa, thử lại */ }
    const until = Date.now() + 500; while (Date.now() < until) { /* chờ */ }
  }
  return false;
}
async function waitReady(base, child, logFile, timeoutMs = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (child && child.exitCode !== null) throw new Error(`Máy chủ thoát sớm (mã ${child.exitCode}). Xem ${logFile}`);
    try {
      const r = await fetch(`${base}/api/meta`, { signal: AbortSignal.timeout(3000) });
      if (r.status === 200) return Date.now() - t0;
    } catch { /* chưa sẵn sàng */ }
    await sleep(300);
  }
  throw new Error(`Máy chủ không sẵn sàng sau ${timeoutMs / 1000}s. Xem ${logFile}`);
}

// Chế độ --base: MỌI bộ dùng chung một máy chủ và một CSDL. Vài bộ khai cùng một tệp kiểm
// (vd `tables/suite.json` trỏ sang `../tables-automation/test-tables.js`), mà lọc theo tên
// phân hệ lại chọn cả hai bộ ⇒ tệp chạy HAI lần trên một CSDL và thấy trạng thái lần đầu để
// lại (test-tables.js bật "biểu mẫu công khai" ở cuối rồi lần sau khẳng định nó đang tắt).
// Mỗi tệp vì vậy chỉ chạy một lần mỗi lượt --base. Tự khởi động máy chủ thì mỗi bộ có CSDL
// riêng nên chạy lại là hợp lệ, không chặn.
const daChayTep = new Set();

const LOG_ROOT = path.join(os.tmpdir(), 'qtdh-contract-logs', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(LOG_ROOT, { recursive: true });

function runStep(suite, step, env, logStream) {
  return new Promise((resolve) => {
    const file = path.join(HERE, suite.dir, step.file);
    const args = (step.args || []).map((a) => String(a).replace('{DB_PATH}', env.DB_PATH || '').replace('{DATA_DIR}', env.DATA_DIR || ''));
    const t0 = Date.now();
    const child = spawn(process.execPath, [file, ...args], { cwd: path.join(HERE, suite.dir), env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const onData = (b) => { const s = b.toString(); out += s; logStream.write(s); if (opt.verbose) process.stdout.write(`[${suite.dir}] ${s}`); };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    const limit = (step.timeout || 900) * 1000;
    const timer = setTimeout(() => { out += `\n[runner] QUÁ THỜI GIAN ${limit / 1000}s — dừng test\n`; child.kill(); }, limit);
    child.on('close', (code) => {
      clearTimeout(timer);
      const m = [...out.matchAll(/^@@CONTRACT (\{.*\})\s*$/gm)].pop();
      let pass = 0; let fail = 0; let parsed = false; let known = [];
      if (m) { try { const j = JSON.parse(m[1]); pass = j.pass || 0; fail = j.fail || 0; known = j.known || []; parsed = true; } catch { /* hỏng */ } }
      const crashed = !parsed || (code !== 0 && fail === 0);
      resolve({ file: step.file, pass, fail, known, crashed, code, ms: Date.now() - t0, tail: out.split('\n').slice(-40).join('\n') });
    });
  });
}

async function runSuite(suite) {
  const res = { suite: suite.dir, title: suite.title || '', pass: 0, fail: 0, steps: [], skipped: [], known: [], error: null, ms: 0 };
  const t0 = Date.now();
  const logFile = path.join(LOG_ROOT, `${suite.dir}.log`);
  const log = fs.createWriteStream(logFile);
  let server = null; let dataDir = null;
  const env = { ...process.env };
  try {
    if (!opt.base) {
      // ---- Máy chủ Node MỚI trên thư mục dữ liệu tạm trống
      const port = await allocPort();
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `qtdh-contract-${suite.dir}-`));
      const adminPw = genPw('Ad@'); const defPw = genPw('Df@'); const testPw = genPw('Kt@');
      const srvEnv = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file',
        STRICT_MODULES: '1', SEED_DEMO: 'true', ADMIN_PASSWORD: adminPw, DEFAULT_PASSWORD: defPw, ...(suite.serverEnv || {}) };
      delete srvEnv.DB_FILE; delete srvEnv.MAIL_OUT_DIR; delete srvEnv.HTTPS_KEY; delete srvEnv.HTTPS_CERT; delete srvEnv.SECURE_COOKIE;
      const srvLog = fs.openSync(path.join(LOG_ROOT, `${suite.dir}.server.log`), 'w');
      server = spawn(process.execPath, [path.join(REPO, 'server', 'index.js')], { cwd: REPO, env: srvEnv, stdio: ['ignore', srvLog, srvLog] });
      const base = `http://127.0.0.1:${port}`;
      const readyMs = await waitReady(base, server, path.join(LOG_ROOT, `${suite.dir}.server.log`));
      log.write(`[runner] máy chủ ${base} sẵn sàng sau ${readyMs} ms, dữ liệu ${dataDir}\n`);
      Object.assign(env, { BASE: base, QTDH_ADMIN_PW: adminPw, QTDH_DEFAULT_PW: defPw, QTDH_TEST_PW: testPw, DATA_DIR: dataDir, DB_PATH: path.join(dataDir, 'app.db') });
    } else {
      env.BASE = opt.base;
      if (opt.db) env.DB_PATH = path.resolve(opt.db); else delete env.DB_PATH;
      if (opt.dataDir) env.DATA_DIR = path.resolve(opt.dataDir);
      else if (env.DB_PATH) env.DATA_DIR = path.dirname(env.DB_PATH);
      else delete env.DATA_DIR;
      for (const k of ['QTDH_ADMIN_PW', 'QTDH_DEFAULT_PW', 'QTDH_TEST_PW']) if (!env[k]) throw new Error(`Chế độ --base cần biến môi trường ${k}`);
      await waitReady(opt.base, null, '(máy chủ có sẵn)', 15000);
      // Bộ chỉ chạy được trên cổng Rust (khai `chiCongRust` trong suite.json): trên bản Node nó
      // KHÔNG kiểm được gì. Trước đây mỗi tệp tự dò `/health` rồi báo 0/0 — nên bảng hiện chữ
      // ĐẠT với 0 phép, TRÔNG NHƯ ĐẠT mà thực ra không kiểm gì. Cùng họ với lỗ bước `local`.
      // Nay khai báo rõ và ghi vào `skipped`, để nó hiện ở khối cảnh báo cuối lượt.
      if (suite.chiCongRust) {
        const h = await fetch(`${opt.base}/health`).then((r) => r.json()).catch(() => null);
        if (!h || !('sqlite' in h)) {
          res.skipped.push(`cả bộ (chỉ chạy được trên cổng Rust; máy chủ này là bản Node)`);
          await new Promise((r) => setTimeout(r, 50));
          return res;
        }
      }
    }
    env.QTDH_PERSONA_CACHE = path.join(LOG_ROOT, `${suite.dir}.personas.json`);
    try { fs.rmSync(env.QTDH_PERSONA_CACHE, { force: true }); } catch { /* */ }
    for (const step of suite.steps) {
      if (step.db && !env.DB_PATH) { res.skipped.push(`${step.file} (cần DB_PATH)`); continue; }
      if (step.local && opt.base) { res.skipped.push(`${step.file} (chỉ chạy khi runner tự khởi động máy chủ)`); continue; }
      // Khoá chống-trùng phải gồm CẢ `args`: cùng một tệp chạy nhiều pha là có chủ đích.
      // `docs-esign` chạy test-events.mjs hai lần — `setup` gieo trạng thái, rồi các bộ khác
      // chạy, rồi `check` kiểm sự kiện đã phát đúng chưa. Khoá chỉ theo đường dẫn thì pha
      // `check` bị bỏ qua -- tức MẤT đúng cái mục đích của thiết kế hai pha đó, mà bảng vẫn ĐẠT.
      const tepTuyetDoi = path.resolve(HERE, suite.dir, step.file)
        + ((step.args || []).length ? ` ${(step.args || []).join(' ')}` : '');
      if (opt.base && daChayTep.has(tepTuyetDoi)) {
        res.skipped.push(`${step.file} (đã chạy ở bộ khác trong lượt này — chung một CSDL)`);
        continue;
      }
      daChayTep.add(tepTuyetDoi);
      log.write(`\n[runner] ===== ${step.file} ${(step.args || []).join(' ')}\n`);
      const r = await runStep(suite, step, env, log);
      res.steps.push(r);
      res.pass += r.pass; res.fail += r.fail; res.known.push(...r.known);
      if (r.crashed) res.error = res.error || `${step.file} dừng bất thường (mã ${r.code})`;
    }
  } catch (e) {
    res.error = e.message;
  } finally {
    if (server && server.exitCode === null) {
      server.kill();
      for (let k = 0; k < 50 && server.exitCode === null; k++) await sleep(100);
    }
    if (dataDir && !opt.keep) { await sleep(200); rmrf(dataDir); }
    else if (dataDir) log.write(`[runner] giữ dữ liệu tạm: ${dataDir}\n`);
    res.ms = Date.now() - t0;
    await new Promise((r) => log.end(r));
    res.log = logFile;
    if (server) {
      // Máy chủ Node ghi "[error] <METHOD> <url>" cho mỗi lỗi 500 — báo để soi (không tính là lỗi hợp đồng)
      try {
        const txt = fs.readFileSync(path.join(LOG_ROOT, `${suite.dir}.server.log`), 'utf8');
        res.server500 = [...new Set([...txt.matchAll(/^\[error\] (\S+ \S+?)(?:\?\S*)?:/gm)].map((x) => x[1]))];
      } catch { res.server500 = []; }
    }
  }
  return res;
}

// ---------------------------------------------------------------- Chạy
console.log(`Bộ test hợp đồng API — ${opt.base ? `máy chủ có sẵn ${opt.base}` : 'mỗi phân hệ một máy chủ Node mới (dữ liệu tạm trống)'}`);
console.log(`Phân hệ: ${selected.map((s) => s.dir).join(', ')}   (nhật ký: ${LOG_ROOT})\n`);
const results = [];
const queue = [...selected];
async function worker() {
  while (queue.length) {
    const s = queue.shift();
    const r = await runSuite(s);
    results.push(r);
    const st = r.error || r.fail ? 'LỖI' : 'ĐẠT';
    console.log(`  ${st.padEnd(4)} ${s.dir.padEnd(20)} ${String(r.pass).padStart(4)} đạt ${String(r.fail).padStart(3)} lỗi  ${(r.ms / 1000).toFixed(1)}s${r.error ? `  — ${r.error}` : ''}`);
    if (r.error || r.fail) {
      for (const st2 of r.steps.filter((x) => x.fail || x.crashed)) {
        console.log(`       ${st2.file}:\n${st2.tail.split('\n').map((l) => `         ${l}`).join('\n')}`);
      }
    }
  }
}
await Promise.all(Array.from({ length: Math.min(opt.jobs, selected.length || 1) }, worker));

results.sort((a, b) => selected.findIndex((s) => s.dir === a.suite) - selected.findIndex((s) => s.dir === b.suite));
console.log('\n┌──────────────────────┬────────┬───────┬──────────┬────────────────────────────────────────');
console.log('│ Phân hệ              │   Đạt  │  Lỗi  │  Kết quả │ Ghi chú');
console.log('├──────────────────────┼────────┼───────┼──────────┼────────────────────────────────────────');
let tp = 0; let tf = 0; let bad = 0;
for (const r of results) {
  tp += r.pass; tf += r.fail;
  const isBad = !!(r.error || r.fail); if (isBad) bad++;
  const note = [r.error, r.known.length ? `${r.known.length} lỗi đã biết của bản Node` : '', r.server500 && r.server500.length ? `máy chủ ghi lỗi 500: ${r.server500.join(', ')}` : '', r.skipped.length ? `bỏ qua: ${r.skipped.join('; ')}` : ''].filter(Boolean).join(' | ');
  console.log(`│ ${r.suite.padEnd(20)} │ ${String(r.pass).padStart(6)} │ ${String(r.fail).padStart(5)} │ ${(isBad ? 'LỖI' : 'ĐẠT').padEnd(8)} │ ${note}`);
}
console.log('├──────────────────────┼────────┼───────┼──────────┼────────────────────────────────────────');
console.log(`│ ${'TỔNG'.padEnd(20)} │ ${String(tp).padStart(6)} │ ${String(tf).padStart(5)} │ ${(bad ? `${bad} LỖI` : 'ĐẠT').padEnd(8)} │ nhật ký: ${LOG_ROOT}`);
console.log('└──────────────────────┴────────┴───────┴──────────┴────────────────────────────────────────');
const allKnown = results.flatMap((r) => r.known.map((k) => `${r.suite}: ${k}`));
if (allKnown.length) { console.log('\nLỗi đã biết của bản Node (ghi nhận, không tính lỗi; CONTRACT_STRICT=1 để tính):'); for (const k of allKnown) console.log(`  - ${k}`); }
// Phep thu BI BO QUA: in thanh khoi rieng sau bang, khong de nap trong cot ghi chu.
// Ly do co that: 7 tep danh dau `local` chua tung chay trong BAT KY luot quet nao (run.mjs:190 bo
// qua khi co --base, ma cong kiem luon truyen --base) -- khoang 167 khang dinh, trong do payroll
// chiem 69. Dong 'bo qua: ...' van in moi luot, nhung nam canh chu DAT mau xanh nen khong ai doc.
// Dang mu nay nguy hiem hon mot loi bi giau: thong tin co san, hien thi deu dan, bi bo qua deu dan.
// Xem platform-rust/docs/song-song/PHEP-THU-KHONG-BAO-GIO-CHAY.md
const nlx = '\n';
const allSkipped = results.flatMap((r) => (r.skipped || []).map((k) => `${r.suite}: ${k}`));
if (allSkipped.length) {
  console.log(`${nlx}⚠️  ${allSkipped.length} TEP PHEP THU KHONG CHAY trong luot nay --`
    + ' so phep o bang tren KHONG bao gom chung:');
  for (const k of allSkipped) console.log(`   - ${k}`);
  console.log('   ("DAT" nghia la nhung phep DA CHAY deu dat, khong phai da kiem het.)');
}

process.exit(bad ? 1 : 0);
