// Quyền dùng ứng dụng theo cơ quan: khoá `org.apps_use_allow` / `org.apps_use_block` trong `settings`.
// Chốt nằm ở cổng Rust; Node không có ⇒ chạy đối chiếu trên Node thì bỏ qua cả bộ.
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const BASE = (process.env.BASE || '').replace(/\/+$/, '');
const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
if (!health || !('sqlite' in health)) {
  console.log('  (bỏ qua: máy chủ không phải cổng Rust)');
  // `fetch` ở trên để lại socket keep-alive của undici. Thoát ngay lúc đó thì libuv sập
  // (thấy khi chạy bộ này trên bản Node đối chứng). Nhường một vòng cho nó đóng lại.
  const ma = E.report(0, 0);
  await new Promise((r) => setTimeout(r, 50));
  process.exit(ma);
}

const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const admin = await E.rawLogin('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const staff = await E.rawLogin(P.staff.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);

const db = new DatabaseSync(E.env.DB_PATH);
db.exec('PRAGMA busy_timeout = 5000');
const ALLOW = 'org.apps_use_allow'; const BLOCK = 'org.apps_use_block';
const put = (key, value) => {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  if (value !== null) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, typeof value === 'string' ? value : JSON.stringify(value));
};
const config = (allow, block) => { put(ALLOW, allow); put(BLOCK, block); };
const off = (r) => r.status === 403 && r.data?.details?.code === 'APP_DISABLED';

const nav = async () => (await admin('GET', '/api/auth/me')).data.nav.map((n) => n.module);
const home = async () => (await admin('GET', '/api/home/summary')).data.map((b) => b.module);
const apps = async () => Object.fromEntries((await admin('GET', '/api/admin/apps')).data.apps.map((a) => [a.code, a.enabled]));
const publicPage = async () => { const r = await fetch(`${BASE}/api/public/citizen/`); return { status: r.status, data: r.status === 403 ? await r.json() : null }; };
const bearer = async (p) => { const r = await fetch(BASE + p, { headers: { Authorization: 'Bearer ma-gia' } }); return { status: r.status, data: await r.json().catch(() => null) }; };

// Để trống = bật tất cả
config(null, null);
const navGoc = await nav();
ok((await staff('GET', '/api/tasks/counts')).status === 200, 'trống: công việc dùng được');
ok((await staff('GET', '/api/hrm/meta')).status === 200, 'trống: nhân sự dùng được');
ok(navGoc.includes('tasks') && navGoc.includes('news'), 'trống: menu đủ', navGoc);
ok((await home()).includes('tasks'), 'trống: trang chủ có thẻ công việc');
ok(Object.values(await apps()).every((v) => v === true), 'trống: mọi ứng dụng đang bật');
ok((await publicPage()).status === 200, 'trống: trang tra cứu công khai mở');

// Chặn đúng một ứng dụng
config(null, ['tasks']);
let r = await staff('GET', '/api/tasks/counts');
ok(off(r), 'chặn: nhân viên bị từ chối', r);
r = await admin('GET', '/api/tasks/counts');
ok(off(r), 'chặn: quản trị cũng bị từ chối', r);
r = await admin('POST', '/api/tasks', { title: 'Việc thử' });
ok(off(r), 'chặn: lệnh ghi bị từ chối', r);
r = await admin('GET', '/api/tasks/khong-co-tuyen-nay');
ok(off(r), 'chặn: tuyến chuyển tiếp sang Node cũng bị chốt', r);
r = await bearer('/api/tasks/counts');
ok(off(r), 'chặn: yêu cầu mang mã API cũng bị chốt', r);
ok((await staff('GET', '/api/hrm/meta')).status === 200, 'chặn một: ứng dụng khác không ảnh hưởng');
ok(!(await nav()).includes('tasks'), 'chặn: menu ẩn công việc');
ok(!(await home()).includes('tasks'), 'chặn: trang chủ bỏ thẻ công việc');
ok((await apps()).tasks === false && (await apps()).hrm === true, 'chặn: danh sách ứng dụng báo đúng');

// Quản trị cơ quan không tự mở lại được (Y3)
await admin('PUT', '/api/admin/settings', { [BLOCK]: [], [ALLOW]: [] });
ok(off(await admin('GET', '/api/tasks/counts')), 'quản trị cơ quan không ghi được cấu hình ứng dụng');

// Bật lại thì qua
config(null, []);
ok((await staff('GET', '/api/tasks/counts')).status === 200, 'bật lại: dùng được ngay, không cần khởi động lại');

// Chặn thắng cho phép; ứng dụng nền luôn bật
config(['tasks', 'hrm'], ['tasks', 'admin', 'delegation']);
ok(off(await staff('GET', '/api/tasks/counts')), 'vừa cho phép vừa chặn: chặn thắng');
ok((await staff('GET', '/api/hrm/meta')).status === 200, 'chỉ cho phép: dùng được');
ok(off(await staff('GET', '/api/news')), 'ngoài danh sách cho phép: bị từ chối');
ok((await admin('GET', '/api/admin/users')).status === 200, 'ứng dụng nền quản trị không tắt được');
ok((await admin('GET', '/api/delegation/meta')).status === 200, 'ứng dụng nền uỷ quyền không tắt được');
ok((await admin('GET', '/api/auth/me')).status === 200, 'tuyến lõi không bị chốt');

// Trang công khai
config(null, ['citizen']);
r = await publicPage();
ok(off(r), 'chặn: trang công khai của ứng dụng cũng đóng', r);

// Cấu hình hỏng ⇒ đóng
config(null, 'khong-phai-json');
ok(off(await staff('GET', '/api/tasks/counts')), 'cấu hình hỏng: đóng');
ok((await admin('GET', '/api/admin/users')).status === 200, 'cấu hình hỏng: quản trị vẫn vào được');

// Xoá cấu hình ⇒ y như cũ
config(null, null);
ok((await staff('GET', '/api/tasks/counts')).status === 200, 'xoá cấu hình: công việc dùng lại được');
ok(JSON.stringify(await nav()) === JSON.stringify(navGoc), 'xoá cấu hình: menu y như cũ');
ok((await publicPage()).status === 200, 'xoá cấu hình: trang công khai mở lại');

db.close();
process.exit(E.report(pass, fail));
