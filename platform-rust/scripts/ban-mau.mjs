// BẢN DỮ LIỆU MẪU — chạy RIÊNG, không đụng `data/` (CSDL thật).
//   node platform-rust/scripts/ban-mau.mjs            → Node (8181) + cổng Rust (8180) trên thư mục `data-demo/`
// Mọi tài khoản/nhân sự ở đây là GIẢ ("… Mẫu"). `data-demo/` đã nằm trong .gitignore.
// Biến tuỳ chọn: BAN_MAU_EXE (đường dẫn platform-web.exe), BAN_MAU_UI_DIST (thư mục web/dist muốn phục vụ ở /ui),
//                BAN_MAU_PORT (cổng Rust, mặc định 8180; Node = cổng + 1),
//                BAN_MAU_PORTED (danh sách phân hệ chạy Rust, dùng khi worktree không có platform-rust/.env).
// Mật khẩu sinh ngẫu nhiên lần đầu, lưu ở data-demo/ban-mau.json — KHÔNG in ra màn hình.
// Nạp dữ liệu nghiệp vụ mẫu: node platform-rust/scripts/ban-mau-nap.mjs (sau khi bản mẫu đã chạy).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const R = Number(process.env.BAN_MAU_PORT || 8180), N = R + 1;
const DATA = process.env.BAN_MAU_DATA || path.join(REPO, 'data-demo'); // BAN_MAU_DATA: nhiều bản mẫu song song trong một worktree
const RUST = path.join(REPO, 'platform-rust');
const exe = [process.env.BAN_MAU_EXE, path.join(RUST, 'target', 'mau', 'platform-web.exe'), path.join(RUST, 'target', 'release', 'platform-web.exe'), path.join(RUST, 'target', 'debug', 'platform-web.exe')]
  .find((p) => p && fs.existsSync(p));
if (!exe) { console.error('Không thấy platform-web.exe. Build trước (.\\build.ps1 build -p platform-web) hoặc đặt BAN_MAU_EXE.'); process.exit(2); }
const uiDist = process.env.BAN_MAU_UI_DIST || path.join(RUST, 'web', 'dist');

// Danh sách phân hệ đã chuyển sang Rust: lấy đúng MỘT dòng PORTED_MODULES trong platform-rust/.env (không đọc khoá nào khác).
const envLine = fs.existsSync(path.join(RUST, '.env'))
  ? (fs.readFileSync(path.join(RUST, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('PORTED_MODULES=')) || '') : '';
const ported = process.env.BAN_MAU_PORTED || envLine.replace('PORTED_MODULES=', '').trim().replace(/^"|"$/g, '');
if (!ported) { console.error('Thiếu PORTED_MODULES trong platform-rust/.env'); process.exit(2); }

fs.mkdirSync(path.join(DATA, 'import'), { recursive: true });
const stateFile = path.join(DATA, 'ban-mau.json');
const pw = (p) => p + crypto.randomBytes(6).toString('hex') + '9Z';
let state;
if (fs.existsSync(stateFile)) state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
else { state = { adminPw: pw('Ad@'), defaultPw: pw('Df@'), userPw: pw('Mau@'), port: R }; fs.writeFileSync(stateFile, JSON.stringify(state, null, 2)); }

// Nhân sự GIẢ — để seed của Node KHÔNG dùng bộ tên thật mặc định.
const csv = path.join(DATA, 'import', 'nhan-su-tu-base.csv');
if (!fs.existsSync(csv)) {
  const rows = [
    ['gd.mau', 'Giám Đốc Mẫu', 'Giám đốc', 'GD', 'BGD', '', 'leader', ''],
    ['pgd.mau', 'Phó Giám Đốc Mẫu', 'Phó Giám đốc', 'PGD', 'BGD', 'gd.mau', 'leader', ''],
    ['tp.hcth', 'Trưởng Phòng Hành Chính Mẫu', 'Trưởng phòng Hành chính - Tổng hợp', 'TP', 'HCTH', 'gd.mau', 'leader', ''],
    ['vanthu.mau', 'Văn Thư Mẫu', 'Nhân viên Văn thư', 'NV', 'HCTH', 'tp.hcth', 'professional', ''],
    ['tccb.mau', 'Tổ Chức Cán Bộ Mẫu', 'Nhân viên Tổ chức cán bộ', 'NV', 'HCTH', 'tp.hcth', 'professional', ''],
    ['cntt.mau', 'Công Nghệ Thông Tin Mẫu', 'Nhân viên CNTT', 'NV', 'HCTH', 'tp.hcth', 'professional', ''],
    ['cv1.hcth', 'Chuyên Viên Một Mẫu', 'Chuyên viên Hành chính', 'CV', 'HCTH', 'tp.hcth', 'professional', ''],
    ['td.mau', 'Tiếp Dân Mẫu', 'Chuyên viên Tiếp công dân', 'CV', 'TTD', 'tp.hcth', 'professional', ''],
    ['tp.khtc', 'Trưởng Phòng Kế Hoạch Mẫu', 'Trưởng phòng Kế hoạch - Tài chính', 'TP', 'KHTC', 'gd.mau', 'leader', ''],
    ['kt.mau', 'Kế Toán Mẫu', 'Kế toán viên', 'KT', 'KHTC', 'tp.khtc', 'professional', ''],
    ['tp.qlct', 'Trưởng Phòng Công Trình Mẫu', 'Trưởng phòng Quản lý công trình xây dựng', 'TP', 'QLCTXD', 'pgd.mau', 'leader', ''],
    ['cv1.qlct', 'Chuyên Viên Công Trình Mẫu', 'Chuyên viên Quản lý công trình', 'CV', 'QLCTXD', 'tp.qlct', 'professional', ''],
    ['tp.bt', 'Trưởng Phòng Bồi Thường Mẫu', 'Trưởng phòng Bồi thường và Phát triển quỹ đất', 'TP', 'BTPTQD', 'pgd.mau', 'leader', ''],
    ['tt.bt1', 'Tổ Trưởng Bồi Thường Mẫu', 'Tổ trưởng Tổ nghiệp vụ Bồi thường 1', 'TT', 'TOBT1', 'tp.bt', 'leader', ''],
    ['cv1.bt', 'Chuyên Viên Bồi Thường Mẫu', 'Chuyên viên Bồi thường', 'CV', 'TOBT1', 'tt.bt1', 'professional', ''],
    ['bv.mau', 'Bảo Vệ Mẫu', 'Bảo vệ', 'BV', 'HCTH', 'tp.hcth', 'support', 'guard'],
  ];
  fs.writeFileSync(csv, '\uFEFFusername,full_name,title,position,department,manager,job_group,support_kind\r\n' + rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (u) => { for (let i = 0; i < 300; i++) { try { const r = await fetch(u); if (r.status === 200) return true; } catch { /* chưa lên */ } await sleep(300); } return false; };
const busy = async (p) => { try { await fetch(`http://127.0.0.1:${p}/health`); return true; } catch { return false; } };
if (await busy(R) || await busy(N)) { console.error(`Cổng ${R} hoặc ${N} đang có tiến trình khác (có thể bản mẫu đã chạy).`); process.exit(3); }

const secret = crypto.randomBytes(16).toString('hex');
const kids = [];
const start = (cmd, args, o, name) => { const f = fs.openSync(path.join(DATA, name), 'w'); const c = spawn(cmd, args, { ...o, stdio: ['ignore', f, f] }); kids.push(c); return c; };
const stop = () => { for (const k of kids) { try { k.kill(); } catch { /* đã dừng */ } } };
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });

const nenv = { ...process.env, PORT: String(N), HOST: '127.0.0.1', DATA_DIR: DATA, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', SEED_DEMO: 'true', ADMIN_PASSWORD: state.adminPw, DEFAULT_PASSWORD: state.defaultPw, INTERNAL_EVENT_SECRET: secret };
for (const k of ['DB_FILE', 'MAIL_OUT_DIR', 'HTTPS_KEY', 'HTTPS_CERT', 'SECURE_COOKIE']) delete nenv[k];
const node = start(process.execPath, [path.join(REPO, 'server', 'index.js')], { cwd: REPO, env: nenv }, 'node.log');
if (!(await wait(`http://127.0.0.1:${N}/api/meta`))) { console.error('Node không sẵn sàng — xem data-demo/node.log'); stop(); process.exit(1); }
const db = path.join(DATA, 'app.db');
const rust = start(exe, [], { cwd: DATA, env: { ...process.env, DATABASE_URL: 'sqlite:' + db.replaceAll('\\', '/'), BIND_ADDR: '127.0.0.1:' + R, NODE_UPSTREAM: `http://127.0.0.1:${N}`, PORTED_MODULES: ported, COOKIE_SECURE: 'false', UPLOAD_DIR: path.join(DATA, 'uploads'), UI_DIST_DIR: uiDist, INTERNAL_EVENT_SECRET: secret, REDIS_URL: '' } }, 'rust.log');
if (!(await wait(`http://127.0.0.1:${R}/api/meta`))) { console.error('Cổng Rust không sẵn sàng — xem data-demo/rust.log'); stop(); process.exit(1); }

console.log(`BẢN MẪU đã chạy: http://127.0.0.1:${R}/ui/  (Node nền: ${N})`);
console.log(`Dữ liệu: ${DATA}  ·  /ui phục vụ từ: ${uiDist}`);
console.log(`Tài khoản mẫu: xem ${path.join(DATA, 'TAI-KHOAN-MAU.txt')} (có sau khi chạy ban-mau-nap.mjs). Ctrl+C để dừng.`);
const dead = (name) => (code) => { console.error(`${name} đã dừng (mã ${code}) — dừng bản mẫu.`); stop(); process.exit(1); };
node.on('exit', dead('Node')); rust.on('exit', dead('Rust'));
