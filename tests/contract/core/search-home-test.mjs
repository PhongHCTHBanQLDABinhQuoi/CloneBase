// Hợp đồng GET /api/search + GET /api/home/summary (đợt 3, w6). Chạy được vào Node lẫn cổng Rust.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../lib/env.cjs');

const BASE = E.BASE;
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

async function login(username, passwords) {
  let cookie = '';
  const call = async (method, p, body) => {
    const h = { 'X-Requested-With': 'qtdh' };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
  };
  for (const pw of passwords) {
    const r = await call('POST', '/api/auth/login', { username, password: pw });
    if (r.status !== 200) continue;
    if ((r.data.user || r.data).must_change_password) await call('POST', '/api/auth/change-password', { old_password: pw, new_password: E.env.TEST_PW });
    return call;
  }
  throw new Error(`không đăng nhập được ${username}`);
}

const P = await E.personas();
const admin = await login('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const owner = await login(P.staff.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const other = await login(P.staff2.username, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const search = (c, q) => c('GET', `/api/search?q=${encodeURIComponent(q)}`);

console.log('== Chưa đăng nhập');
for (const p of ['/api/search?q=an', '/api/home/summary']) {
  const r = await fetch(BASE + p);
  ok(r.status === 401, `${p} → 401`, r.status);
}

console.log('== Chuỗi rỗng, 1 ký tự, ký tự đặc biệt');
for (const q of ['', ' ', 'a', ' a ']) {
  const r = await search(owner, q);
  ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, `q=${JSON.stringify(q)} → []`, r);
}
for (const q of ['%%', '__', "''", "a' OR '1'='1", '%_', '\\\\']) {
  const r = await search(owner, q);
  ok(r.status === 200 && Array.isArray(r.data) && r.data.length <= 60, `q=${JSON.stringify(q)} không lỗi`, r.status);
}
let r = await owner('GET', '/api/search');
ok(r.status === 200 && r.data.length === 0, 'thiếu q → []', r);

console.log('== Bản ghi riêng tư không lọt vào tìm kiếm của người khác');
const MARK = `bimat${Date.now().toString(36)}`;
const made = [];
const tryMake = async (label, fn) => {
  const res = await fn();
  if (res.status >= 200 && res.status < 300) made.push(label);
  else console.log(`  (không tạo được ${label}: ${res.status} ${JSON.stringify(res.data).slice(0, 160)})`);
};
await tryMake('công việc', () => owner('POST', '/api/tasks', { title: `${MARK} việc riêng`, assignee_id: P.staff.id }));
await tryMake('thư mục', () => owner('POST', '/api/drive/folders', { name: `${MARK} thư mục riêng` }));
await tryMake('bảng dữ liệu', () => owner('POST', '/api/tables', { name: `${MARK} bảng riêng` }));
ok(made.length >= 2, 'tạo được ít nhất 2 loại bản ghi riêng tư để thử', made);
r = await search(owner, MARK);
ok(r.status === 200 && r.data.length >= made.length, 'chủ sở hữu tìm thấy bản ghi của mình', r.data);
r = await search(other, MARK);
ok(r.status === 200 && r.data.length === 0, 'người không liên quan KHÔNG thấy', r.data);

console.log('== Tổng quan theo người gọi');
const shape = (blocks) => blocks.every((b) => typeof b.module === 'string' && typeof b.name === 'string' && typeof b.icon === 'string'
  && (b.cards === undefined || b.cards.every((c) => typeof c.label === 'string' && c.value !== undefined && typeof c.link === 'string'))
  && (b.lists === undefined || b.lists.every((l) => Array.isArray(l.items))));
const card = (blocks, module, label) => blocks.find((b) => b.module === module)?.cards.find((c) => c.label === label)?.value;
const sums = {};
for (const [k, c] of [['admin', admin], ['owner', owner], ['other', other]]) {
  r = await c('GET', '/api/home/summary');
  ok(r.status === 200 && Array.isArray(r.data) && shape(r.data), `${k}: tổng quan đúng cấu trúc`, r.status);
  sums[k] = r.data;
}
ok(card(sums.admin, 'admin', 'Nhân sự đang hoạt động') > 0, 'người quản trị có khối quản trị');
ok(!sums.other.some((b) => b.module === 'admin'), 'nhân viên không có khối quản trị');
const before = card(sums.other, 'tasks', 'Việc tôi chủ trì đang thực hiện');
await owner('POST', '/api/tasks', { title: `${MARK} việc riêng thứ hai`, assignee_id: P.staff.id });
const after = await other('GET', '/api/home/summary');
ok(card(after.data, 'tasks', 'Việc tôi chủ trì đang thực hiện') === before, 'số việc của người khác không đổi khi chủ sở hữu thêm việc');
ok(!JSON.stringify(after.data).includes(MARK), 'tổng quan của người khác không chứa tên bản ghi riêng tư');

process.exitCode = E.report(pass, fail);
