// Hợp đồng 6 tuyến thông báo (/api/notifications*): quyền theo chủ sở hữu, đếm, lọc, đánh dấu đã đọc.
// Chạy vào Node hoặc cổng Rust. Qua cổng: bình luận (Node) GHI thông báo, tuyến đọc (Rust) phải thấy ngay.
// Con số được đối chiếu thẳng với CSDL (bước "db": true) — đúng điều kiện Node đếm. Dữ liệu giả.
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const login = (u) => E.rawLogin(u, [E.env.DEFAULT_PW, E.env.TEST_PW]);
const admin = await E.rawLogin('admin', [E.env.ADMIN_PW, E.env.TEST_PW]);
const me = await login(P.staff3.username);
const other = await login(P.staff4.username);

const db = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
const value = (sql, ...a) => db.prepare(sql).get(...a).n;
const unreadOf = (uid) => value('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', uid);
const snapshot = (uid) => JSON.stringify(db.prepare('SELECT id, is_read FROM notifications WHERE user_id = ? ORDER BY id').all(uid));
const count = async (c) => (await c('GET', '/api/notifications/count')).data.unread;

/** Chờ tới khi `uid` có đúng `n` thông báo chưa đọc. */
const choUnread = async (uid, n, han = 3000) => {
  const het = Date.now() + han;
  while (unreadOf(uid) !== n && Date.now() < het) await new Promise((r) => setTimeout(r, 25));
};

/** Sinh một thông báo nhắc tên qua đường Node (bình luận).
 *  Chờ thông báo hiện ra rồi mới trả về: POST /api/comments có thể trả lời trước khi thông báo
 *  được ghi xong, và đo ngay lúc đó là đua — đã làm `core` ra 402/2 một lượt rồi 404/0 lượt sau. */
const mention = async (target) => {
  const truoc = unreadOf(target.id);
  const r = await admin('POST', '/api/comments', { entity: 'user', entity_id: target.id, body: `Nhờ @${target.username} xem thử` });
  ok(r.status === 200, 'tạo bình luận nhắc tên', r.status);
  await choUnread(target.id, truoc + 1);
};

// ---- chưa đăng nhập / thiếu CSRF
const GETS = ['', '/modules', '/count'];
const POSTS = ['/read-filtered', '/read-all', '/1/read'];
for (const p of GETS) {
  const r = await fetch(`${E.BASE}/api/notifications${p}`);
  ok(r.status === 401, `chưa đăng nhập GET ${p}: 401`, r.status);
}
for (const p of POSTS) {
  const r = await fetch(`${E.BASE}/api/notifications${p}`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh' } });
  ok(r.status === 401, `chưa đăng nhập POST ${p}: 401`, r.status);
  const c = await fetch(`${E.BASE}/api/notifications${p}`, { method: 'POST' });
  ok(c.status === 403 && /CSRF/.test((await c.json()).error), `thiếu X-Requested-With POST ${p}: 403`, c.status);
}

// ---- Node ghi → đọc thấy ngay
await me('POST', '/api/notifications/read-all');
ok(await count(me) === 0, 'sau read-all: 0');
await mention(P.staff3);
ok(await count(me) === 1 && unreadOf(P.staff3.id) === 1, 'thông báo Node vừa ghi được đếm ngay');
let r = await me('GET', '/api/notifications?tab=mention');
const item = r.data.items[0];
ok(r.status === 200 && item && item.is_read === 0 && item.type === 'comment.mention' && item.actor_name, 'đọc thấy bản ghi mới, đủ trường', item);
const cols = db.prepare('PRAGMA table_info(notifications)').all().map((c) => c.name);
ok(JSON.stringify(Object.keys(item).sort()) === JSON.stringify([...cols, 'actor_name', 'actor_color'].sort()), 'trả đúng mọi cột + actor_name/actor_color', Object.keys(item));
ok(r.data.unread === 1 && r.data.total === value("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type LIKE '%.mention'", P.staff3.id) && r.data.counts.mention === 1, 'unread/total/counts', r.data.counts);

// ---- người khác, kể cả quản trị: không đánh dấu hộ, CSDL không đổi (Node trả 200 {ok:true})
const before = snapshot(P.staff3.id);
for (const [c, who] of [[other, 'người khác'], [admin, 'quản trị']]) {
  r = await c('POST', `/api/notifications/${item.id}/read`);
  ok(r.status === 200 && r.data.ok === true, `${who} đánh dấu hộ: trả như Node`, r.status);
  ok(snapshot(P.staff3.id) === before, `${who} đánh dấu hộ: CSDL không đổi`);
  const l = await c('GET', '/api/notifications?size=100');
  ok(!l.data.items.some((n) => n.id === item.id), `${who} không đọc được thông báo của tôi`);
}
await other('POST', '/api/notifications/read-all');
await other('POST', '/api/notifications/read-filtered', {});
await admin('POST', '/api/notifications/read-filtered', {});
ok(snapshot(P.staff3.id) === before, 'read-all/read-filtered của người khác không đụng của tôi');
for (const id of ['abc', '999999999']) {
  r = await me('POST', `/api/notifications/${id}/read`);
  ok(r.status === 200 && snapshot(P.staff3.id) === before, `id ${id}: ok, không đổi`, r.status);
}
r = await me('POST', `/api/notifications/${item.id}/read`);
ok(r.status === 200 && await count(me) === 0, 'chủ nhân đánh dấu: count về 0');

// ---- phân hệ
await mention(P.staff3);
r = await me('GET', '/api/notifications/modules');
const comment = r.data.find((m) => m.key === 'comment');
ok(comment && comment.label === 'Bình luận và nhắc tên' && comment.unread === 1 && comment.count >= 2, 'nhóm Bình luận và số lượng', r.data);
ok(r.data.reduce((s, m) => s + m.count, 0) === value('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?', P.staff3.id), 'tổng các nhóm = số bản ghi');
ok(r.data.every((m, i) => !i || r.data[i - 1].label.localeCompare(m.label, 'vi') <= 0), 'nhóm xếp theo nhãn');

// ---- read-filtered
r = await me('POST', '/api/notifications/read-filtered', { module: 'khongco' });
ok(r.data.ok === true && r.data.updated === 0 && unreadOf(P.staff3.id) === 1, 'phân hệ không tồn tại: không đánh dấu gì', r.data);
r = await me('POST', '/api/notifications/read-filtered', { module: 'comment' });
ok(r.data.updated === 1 && await count(me) === 0, 'một phân hệ', r.data);
await mention(P.staff3);
r = await me('POST', '/api/notifications/read-filtered?module=khongco', { module: 'comment' });
ok(r.data.updated === 1, 'thân yêu cầu ghi đè tham số URL', r.data);
await mention(P.staff3);
r = await me('POST', '/api/notifications/read-filtered', {});
ok(r.data.updated === 1 && await count(me) === 0, 'bộ lọc rỗng: đánh dấu hết', r.data);

// ---- count trước/sau read-all
await mention(P.staff3);
await mention(P.staff3);
ok(await count(me) === 2 && unreadOf(P.staff3.id) === 2, 'trước read-all');
r = await me('POST', '/api/notifications/read-all');
ok(r.status === 200 && JSON.stringify(r.data) === '{"ok":true}', 'read-all trả {ok:true}', r.data);
ok(await count(me) === 0 && unreadOf(P.staff3.id) === 0, 'sau read-all');
r = await me('GET', '/api/notifications?page=2&size=1');
ok(r.status === 200 && r.data.items.length === 1 && r.data.total >= 2, 'phân trang', r.data.total);

db.close();
process.exit(E.report(pass, fail));
