'use strict';
/**
 * Kiểm thử nhanh toàn hệ thống: khởi động máy chủ trên dữ liệu tạm, đăng nhập,
 * gọi các API lõi + Tổng quan/Tìm kiếm của mọi module, kiểm tra luồng giao việc cơ bản.
 * Chạy: npm run smoke
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8199;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-smoke-'));
let pass = 0; let fail = 0;
// Mật khẩu chung của tài khoản mẫu chỉ sống trong lượt chạy này.
const DEF = `Sm9${require('crypto').randomBytes(9).toString('hex')}`;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

function client() {
  let cookie = '';
  return async function call(method, p, body) {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (cookie) headers.Cookie = cookie;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
}
async function login(username, password, newPassword) {
  const c = client();
  let r = await c('POST', '/api/auth/login', { username, password });
  if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi: ${JSON.stringify(r.data)}`);
  if (r.data.user.must_change_password) {
    r = await c('POST', '/api/auth/change-password', { old_password: password, new_password: newPassword });
    if (r.status !== 200) throw new Error(`Đổi mật khẩu ${username} lỗi: ${JSON.stringify(r.data)}`);
  }
  return c;
}

(async () => {
  const srv = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: 'Admin@12345', DEFAULT_PASSWORD: DEF, DISABLE_JOBS: 'true' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (d) => { log += d; });
  srv.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 480; i++) {
      try { const r = await fetch(`${BASE}/api/meta`); if (r.ok) break; } catch (_) { /* chờ */ }
      await new Promise((r) => setTimeout(r, 250));
    }
    console.log('Lõi hệ thống');
    const admin = await login('admin', 'Admin@12345', 'Smoke2026abc');
    const me = await admin('GET', '/api/auth/me');
    ok(me.status === 200 && me.data.user.perms.includes('*'), 'Đăng nhập admin, toàn quyền');
    const modules = [...new Set(me.data.nav.map((n) => n.module))];
    console.log('  Module có trên menu:', modules.join(', '));
    for (const m of modules) {
      const r = await fetch(`${BASE}/js/modules/${m}.js`);
      ok(r.ok, `Tệp giao diện module ${m}`);
    }
    ok((await admin('GET', '/api/directory/users')).data.length > 10, 'Danh bạ có dữ liệu khởi tạo');
    ok((await admin('GET', '/api/admin/roles')).data.length >= 6, 'Có 6 vai trò hệ thống');
    const sum = await admin('GET', '/api/home/summary');
    ok(sum.status === 200, `Trang Tổng quan gom ${sum.data.length} khối dữ liệu`);
    ok((await admin('GET', '/api/search?q=van')).status === 200, 'Tìm kiếm toàn cục');
    ok((await admin('GET', '/api/admin/audit')).data.total > 0, 'Nhật ký hoạt động ghi nhận');
    const bk = await admin('POST', '/api/admin/backups', { note: 'smoke' });
    ok(bk.status === 200 && bk.data.name, 'Tạo bản sao lưu');

    console.log('Công việc');
    const staff = await login('nv05', DEF, 'Smoke2026abc');
    const boss = await login('nv01', DEF, 'Smoke2026abc');
    const outsider = await login('kt01', DEF, 'Smoke2026abc');
    const staffId = (await staff('GET', '/api/auth/me')).data.user.id;
    const t = await boss('POST', '/api/tasks', { title: 'Kiểm thử giao việc', assignee_id: staffId, due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    ok(t.status === 200 && t.data.id, 'Trưởng phòng giao việc');
    ok((await outsider('GET', `/api/tasks/${t.data.id}`)).status === 403, 'Người ngoài không xem được công việc');
    ok((await staff('POST', `/api/tasks/${t.data.id}/submit`, { result: 'Đã xong' })).data.status === 'review', 'Người chủ trì báo cáo kết quả → chờ duyệt');
    ok((await boss('POST', `/api/tasks/${t.data.id}/approve`, { quality: 'dat' })).status === 200, 'Người giao duyệt hoàn thành');
    const rep = await boss('GET', '/api/tasks/report?from=2000-01-01&to=2099-12-31');
    ok(rep.status === 200 && rep.data.rows.some((r) => r.id === staffId && r.completed === 1), 'Thống kê công việc ghi nhận hoàn thành');
    ok((await staff('GET', '/api/home/summary')).status === 200, 'Tổng quan của nhân viên');
  } catch (e) {
    fail++; console.error('LỖI:', e.message);
  } finally {
    srv.kill();
    await new Promise((r) => setTimeout(r, 500));
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) { /* bỏ qua */ }
    if (/Lỗi|Error/.test(log) && fail) console.log('\n--- Nhật ký máy chủ ---\n' + log.slice(-3000));
    console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
    process.exit(fail ? 1 : 0);
  }
})();
