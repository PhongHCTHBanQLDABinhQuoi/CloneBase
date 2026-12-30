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

// ── Đường ghi: chỉ khoá admin tổng ───────────────────────────────────────────
const KEY = process.env.PLATFORM_ADMIN_KEY || '';
ok(KEY.length >= 32, 'cổng kiểm phải đặt PLATFORM_ADMIN_KEY (gate-mod.ps1)');
const write = async (body, { key = KEY, csrf = true, session = null } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (csrf) headers['X-Requested-With'] = 'qtdh';
  if (key !== null) headers['X-Platform-Key'] = key;
  if (session) headers.Cookie = session;
  const res = await fetch(`${BASE}/api/admin/apps`, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const logs = () => db.prepare("SELECT user_id, summary, data FROM audit_logs WHERE action = 'settings.apps' ORDER BY id").all();
const stored = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
const info = async (code) => (await admin('GET', '/api/admin/apps')).data.apps.find((a) => a.code === code);
const block = { allow: [], block: ['tasks'] };

config(null, null);
const logsBefore = logs().length;
ok((await write(block, { key: null })).status === 403, 'ghi: thiếu khoá bị từ chối');
ok((await write(block, { key: `${KEY}x` })).status === 403, 'ghi: sai khoá bị từ chối');
ok((await write(block, { csrf: false })).status === 403, 'ghi: thiếu header chống giả mạo bị từ chối');
r = await admin('PUT', '/api/admin/apps', block);
ok(r.status === 403, 'ghi: quản trị cơ quan không có khoá thì bị từ chối', r);
for (const code of ['core', 'admin', 'dashboard', 'delegation']) {
  r = await write({ allow: [], block: [code] });
  ok(r.status === 400, `ghi: từ chối tắt phân hệ nền ${code}`, r);
}
ok((await write({ allow: ['khong-co'], block: [] })).status === 400, 'ghi: mã lạ bị từ chối');
ok((await write({ block: ['tasks'] })).status === 422, 'ghi: thiếu một danh sách bị từ chối');
ok(stored(BLOCK) === null && logs().length === logsBefore, 'ghi bị từ chối: không đổi cấu hình, không ghi nhật ký');

r = await write({ allow: [], block: ['tasks', 'tasks'] });
ok(r.status === 200 && JSON.stringify(r.data.disabled) === '["tasks"]', 'ghi: admin tổng tắt được, không cần tài khoản cơ quan', r);
ok(stored(BLOCK) === '["tasks"]' && stored(ALLOW) === null, 'ghi: lưu đã bỏ trùng, danh sách rỗng thì bỏ khoá');
ok(off(await staff('GET', '/api/tasks/counts')), 'ghi: có hiệu lực ngay');
let last = logs().at(-1);
ok(logs().length === logsBefore + 1 && last.user_id === null && last.summary.includes('Công việc'), 'nhật ký: ghi phân hệ bị tắt', last);
r = await info('tasks');
ok(r.blocked === true && r.not_allowed === false, 'đọc: lý do là danh sách chặn', r);

r = await write({ allow: ['hrm'], block: [] });
ok(r.status === 200 && r.data.enabled.length === 0 && r.data.disabled.includes('news') && !r.data.disabled.includes('tasks'), 'ghi: nhật ký chỉ tính phân hệ đổi trạng thái', r);
r = await info('tasks');
ok(r.blocked === false && r.not_allowed === true && r.enabled === false, 'đọc: lý do là ngoài danh sách cho phép', r);
r = await info('admin');
ok(r.enabled === true && r.not_allowed === false, 'đọc: phân hệ nền không bị tính là ngoài danh sách', r);
await write({ allow: ['hrm'], block: ['tasks'] });
r = await info('tasks');
ok(r.blocked === true && r.not_allowed === true, 'đọc: hai lý do cùng đúng thì báo cả hai', r);
r = (await admin('GET', '/api/admin/apps')).data;
ok(r.writable === true && r.broken === false && r.allow.join() === 'hrm' && r.block.join() === 'tasks', 'đọc: trả hai danh sách', r);

// Có phiên thì nhật ký ghi tên người đó
const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' },
  body: JSON.stringify({ username: P.staff.username, password: E.env.TEST_PW }),
});
const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
r = await write({ allow: [], block: [] }, { session: cookie });
last = logs().at(-1);
const staffId = db.prepare('SELECT id FROM users WHERE username = ?').get(P.staff.username).id;
ok(r.status === 200 && last.user_id === staffId, 'nhật ký: ghi người đang đăng nhập', { status: loginRes.status, last });
ok(r.data.enabled.includes('tasks') && JSON.parse(last.data).enabled.includes('tasks'), 'nhật ký: ghi phân hệ bật lại', r);
ok(stored(ALLOW) === null && stored(BLOCK) === null, 'ghi rỗng: trở về mặc định');
ok((await staff('GET', '/api/tasks/counts')).status === 200, 'ghi rỗng: dùng lại được');

db.close();
process.exit(E.report(pass, fail));
