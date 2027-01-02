#!/usr/bin/env node
// do-tai.mjs — ĐO TẢI THẬT với dữ liệu một năm vận hành.
//
// Vì sao cần: mọi danh sách lớn đã phân trang (gói 14), nhưng CHƯA AI ĐO hệ thống khi cơ sở dữ
// liệu đã có một năm dữ liệu. Phân trang đúng mà thiếu chỉ mục thì mỗi trang vẫn quét cả bảng —
// nhanh lúc rỗng, chậm dần rồi đứng hẳn sau vài tháng, và lúc đó người dùng mới kêu.
//
// Cách chạy (PowerShell, KHÔNG đụng data/app.db thật):
//   node platform-rust/scripts/do-tai.mjs --chuan-bi     → dựng CSDL tạm + bơm dữ liệu một năm
//   node platform-rust/scripts/do-tai.mjs --do --base http://127.0.0.1:4399
//
// Dữ liệu bơm vào là dữ liệu SINH RA để đo tải, nằm trong thư mục tạm, KHÔNG phải dữ liệu giả đưa
// vào sản phẩm: không tên người thật, không PII, và không bao giờ chạm cơ sở dữ liệu đang vận hành.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const THU_MUC = path.join(os.tmpdir(), 'qtdh-do-tai');
const CSDL = path.join(THU_MUC, 'app.db');

// Quy mô "một năm vận hành" của một ban quản lý dự án cấp phường, ước theo nhịp thật:
// ~120 cán bộ, mỗi người ~12 việc/tháng, ~30 thông báo/tháng, văn thư ~40 văn bản/tháng.
const QUY_MO = {
  nguoi: 120, congViec: 17000, tep: 12000, thongBao: 43000,
  phieuQuyTrinh: 6500, deXuat: 4200, vanBan: 5000, dongBang: 52000, binhLuan: 9000,
};

async function chuanBi() {
  fs.rmSync(THU_MUC, { recursive: true, force: true });
  fs.mkdirSync(path.join(THU_MUC, 'uploads'), { recursive: true });
  // Để Node tự chạy migrations trên thư mục tạm: khởi động nền, chờ nó trả /health rồi tắt.
  // Không có chế độ "chỉ migrate" nên đây là cách gọn nhất mà vẫn dùng ĐÚNG lược đồ thật.
  console.log('[1/3] dựng lược đồ bằng chính máy chủ Node (trên thư mục tạm)…');
  const may = spawn(process.execPath, [path.join(REPO, 'server', 'index.js')], {
    cwd: REPO,
    env: { ...process.env, DATA_DIR: THU_MUC, PORT: '4398', HOST: '127.0.0.1', DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', SEED_DEMO: 'true' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    await new Promise((k) => setTimeout(k, 500));
    const xong = await fetch('http://127.0.0.1:4398/health').then((r) => r.ok).catch(() => false);
    if (xong) break;
  }
  may.kill();
  await new Promise((k) => setTimeout(k, 800));
  if (!fs.existsSync(CSDL)) {
    console.error('LỖI: không dựng được CSDL tạm. Chạy tay máy chủ Node với DATA_DIR=' + THU_MUC + ' rồi tắt, sau đó chạy lại.');
    process.exit(2);
  }
  const db = new DatabaseSync(CSDL);
  db.exec('PRAGMA journal_mode = WAL');
  const co = (t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t) !== undefined;
  const cot = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);

  console.log('[2/3] bơm dữ liệu một năm vận hành…');
  db.exec('BEGIN');
  const dem = {};
  // Chỉ bơm vào bảng CÓ THẬT, và chỉ các cột có thật: lược đồ đổi thì công cụ vẫn chạy được.
  const bom = (bang, soLuong, dungDong) => {
    if (!co(bang)) { dem[bang] = 'không có bảng'; return; }
    const cols = new Set(cot(bang));
    let n = 0;
    for (let i = 0; i < soLuong; i++) {
      const d = dungDong(i);
      const k = Object.keys(d).filter((x) => cols.has(x));
      if (!k.length) break;
      try {
        db.prepare(`INSERT INTO ${bang} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => d[x]));
        n++;
      } catch { /* ràng buộc khóa ngoại của bảng này không hợp: bỏ qua, báo số thật ở cuối */ }
    }
    dem[bang] = n;
  };
  const ngay = (i, tong) => {
    const t = new Date(Date.now() - Math.floor((i / tong) * 365) * 86400000);
    return t.toISOString().slice(0, 19).replace('T', ' ');
  };
  const ai = (i) => 1 + (i % QUY_MO.nguoi);

  bom('tasks', QUY_MO.congViec, (i) => ({
    title: `Công việc đo tải số ${i + 1}`, description: 'Bản ghi sinh ra để đo tải, không phải dữ liệu nghiệp vụ.',
    status: ['new', 'doing', 'done', 'done', 'done'][i % 5], assignee_id: ai(i), created_by: ai(i * 7),
    created_at: ngay(i, QUY_MO.congViec), updated_at: ngay(i, QUY_MO.congViec),
    due_date: ngay(i, QUY_MO.congViec).slice(0, 10), priority: ['low', 'normal', 'high'][i % 3],
  }));
  bom('notifications', QUY_MO.thongBao, (i) => ({
    user_id: ai(i), title: `Thông báo đo tải ${i + 1}`, body: 'Bản ghi sinh ra để đo tải.',
    kind: 'task', url: `/tasks/${1 + (i % 500)}`, read_at: i % 3 === 0 ? ngay(i, QUY_MO.thongBao) : null,
    created_at: ngay(i, QUY_MO.thongBao),
  }));
  bom('files', QUY_MO.tep, (i) => ({
    original_name: `tai-lieu-do-tai-${i + 1}.pdf`, stored_path: `do-tai/${i + 1}.pdf`, size: 10000 + (i % 900000),
    mime: 'application/pdf', sha256: String(i).padStart(64, '0'), uploaded_by: ai(i), created_at: ngay(i, QUY_MO.tep),
    entity: ['task', 'request', 'doc'][i % 3], entity_id: 1 + (i % 2000),
  }));
  bom('comments', QUY_MO.binhLuan, (i) => ({
    entity: ['task', 'request'][i % 2], entity_id: 1 + (i % 3000), user_id: ai(i),
    body: 'Ý kiến sinh ra để đo tải.', created_at: ngay(i, QUY_MO.binhLuan), updated_at: ngay(i, QUY_MO.binhLuan),
  }));
  bom('wf_jobs', QUY_MO.phieuQuyTrinh, (i) => ({
    template_id: 1 + (i % 8), code: `DT-${String(i + 1).padStart(6, '0')}`, code_year: 2026, code_seq: i + 1,
    title: `Phiếu quy trình đo tải ${i + 1}`, status: ['running', 'done', 'done'][i % 3],
    assignee_id: ai(i), created_by: ai(i * 3), department_id: 1 + (i % 6),
    created_at: ngay(i, QUY_MO.phieuQuyTrinh), updated_at: ngay(i, QUY_MO.phieuQuyTrinh),
  }));
  db.exec('COMMIT');

  console.log('[3/3] xây lại thống kê chỉ mục (ANALYZE)…');
  db.exec('ANALYZE');
  const kt = db.prepare('PRAGMA integrity_check').get();
  db.close();
  console.log('\nĐÃ BƠM:');
  for (const [k, v] of Object.entries(dem)) console.log(`  ${k.padEnd(18)} ${v}`);
  console.log(`\nCSDL: ${CSDL} (${(fs.statSync(CSDL).size / 1048576).toFixed(1)} MB), integrity_check=${Object.values(kt)[0]}`);
  const duongDanSqlite = `sqlite:${CSDL.replace(/\\/g, '/')}`;
  console.log('\nChạy Rust trên CSDL này rồi đo (PowerShell). DATABASE_URL là biến BẮT BUỘC —');
  console.log('Rust KHÔNG đọc DB_PATH; đặt nhầm thì nó mở data/app.db của kho (đã dính 02/01/2027):');
  console.log(`  $env:DATABASE_URL='${duongDanSqlite}'`);
  console.log(`  $env:DATA_DIR='${THU_MUC}'; $env:UPLOAD_DIR='${path.join(THU_MUC, 'uploads')}'`);
  console.log(`  $env:BIND_ADDR='127.0.0.1:4399'; $env:NODE_UPSTREAM='http://127.0.0.1:4397'`);
  console.log('  $env:PORTED_MODULES=... ; $env:PORTED_CORE=...   (chép từ gate-mod.ps1 dòng 179, 181)');
  console.log('  .\\target\\debug\\platform-web.exe');
  console.log(`  $env:DATABASE_URL='${duongDanSqlite}'; node platform-rust/scripts/do-tai.mjs --do --base http://127.0.0.1:4399`);
}

const TUYEN = [
  '/api/tasks?page=1&per_page=50', '/api/tasks?page=40&per_page=50', '/api/tasks?status=done&page=1&per_page=50',
  '/api/notifications?page=1&per_page=30', '/api/notifications/unread-count',
  // Tên tham số là `entity`, không phải `entity_type`: dùng sai thì được 403/400 chứ không phải
  // số đo — và một tuyến "nhanh" vì bị từ chối trông y như một tuyến nhanh thật.
  '/api/files?entity=task&entity_id=1', '/api/comments?entity=task&entity_id=1',
  '/api/home/summary', '/api/search?q=do%20tai', '/api/directory/users?page=1&per_page=50',
  '/api/requests?page=1&per_page=50', '/api/workflow/jobs?page=1&per_page=50',
  '/api/docs/incoming?page=1&per_page=50', '/api/tables?page=1&per_page=50',
];

async function dangNhap(base) {
  const pw = process.env.QTDH_ADMIN_PW || process.env.ADMIN_PASSWORD;
  if (!pw) { console.error('Cần QTDH_ADMIN_PW (mật khẩu admin của CSDL tạm).'); process.exit(2); }
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'qtdh' },
    body: JSON.stringify({ username: 'admin', password: pw }),
  });
  const ck = (r.headers.getSetCookie?.() || []).find((c) => c.startsWith('qtdh_sid='));
  if (!ck) { console.error(`Không đăng nhập được (${r.status}).`); process.exit(2); }
  return ck.split(';')[0];
}

async function do_() {
  const base = process.argv[process.argv.indexOf('--base') + 1];
  // CHẶN CỨNG: chỉ đo máy chủ chạy trên CSDL tạm. Ngày 02/01/2027 tôi đã đo nhầm vào máy chủ đọc
  // `data/app.db` của kho, vì đặt `DB_PATH` — mà biến Rust thật sự dùng là `DATABASE_URL`. Hậu quả:
  // mấy lần đăng nhập sai làm KHÓA MỀM tài khoản admin của cơ sở dữ liệu đó (tự hết sau 15 phút,
  // mật khẩu không đổi). Nên trước khi gửi bất kỳ yêu cầu nào, phải biết chắc đang đo vào đâu.
  const duongDan = String(process.env.DATABASE_URL || '');
  if (!duongDan.includes('qtdh-do-tai')) {
    console.error('DỪNG: không chắc máy chủ đang dùng CSDL đo tải.');
    console.error(`  DATABASE_URL của công cụ: ${duongDan || '(chưa đặt)'}`);
    console.error('  Đặt DATABASE_URL="sqlite:<thư mục tạm>/app.db" cho CẢ máy chủ lẫn công cụ này.');
    console.error('  Rust BỎ QUA DB_PATH — đó chính là cách tôi đo nhầm vào data/app.db ngày 02/01/2027.');
    process.exit(2);
  }
  const cookie = await dangNhap(base);
  const LAN = Number(process.env.LAN || 12);
  console.log(`Đo ${TUYEN.length} tuyến × ${LAN} lần trên ${base}\n`);
  const xau = [];
  for (const t of TUYEN) {
    const ms = [];
    let ma = 0;
    for (let i = 0; i < LAN; i++) {
      const t0 = performance.now();
      const r = await fetch(base + t, { headers: { cookie, 'x-requested-with': 'qtdh' } });
      await r.arrayBuffer();
      ms.push(performance.now() - t0);
      ma = r.status;
    }
    ms.sort((a, b) => a - b);
    const p50 = ms[Math.floor(LAN * 0.5)], p95 = ms[Math.min(LAN - 1, Math.floor(LAN * 0.95))];
    const canh = p95 > 1000 ? ' ⛔ CHẬM' : p95 > 400 ? ' ⚠️' : '';
    console.log(`${String(ma).padEnd(4)} p50=${p50.toFixed(0).padStart(5)}ms  p95=${p95.toFixed(0).padStart(5)}ms  ${t}${canh}`);
    if (p95 > 400 && ma === 200) xau.push({ t, p95 });
  }
  if (xau.length) {
    console.log(`\n⛔ ${xau.length} tuyến chậm hơn 400 ms ở p95 — cần xem chỉ mục:`);
    for (const x of xau) console.log(`   ${x.p95.toFixed(0)} ms  ${x.t}`);
    process.exit(1);
  }
  console.log('\n✅ Mọi tuyến đo được đều dưới 400 ms ở p95.');
}

if (process.argv.includes('--chuan-bi')) await chuanBi();
else if (process.argv.includes('--do')) await do_();
else console.log('Dùng: --chuan-bi  |  --do --base http://127.0.0.1:4399');
