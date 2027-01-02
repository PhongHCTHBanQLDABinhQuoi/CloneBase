// Hợp đồng /api/comments (xuyên module): quyền theo thực thể chứa bình luận, ai được sửa/xóa, mã lỗi.
// Chạy được vào Node lẫn cổng Rust (PORTED_CORE=comments). Cờ can_delete/can_edit chỉ cổng Rust có.
import { createRequire } from 'node:module';
import E from '../lib/env.cjs';

const P = await E.personas();
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

async function login(username, password) {
  let cookie = '';
  const c = async (method, p, body, headers = { 'X-Requested-With': 'qtdh' }) => {
    const h = { ...headers };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(E.BASE + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const sc = res.headers.getSetCookie().find((x) => x.startsWith('qtdh_sid=')); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  let pw = password;
  let r = await c('POST', '/api/auth/login', { username, password: pw });
  if (r.status !== 200) { pw = E.env.TEST_PW; r = await c('POST', '/api/auth/login', { username, password: pw }); }
  if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.data)}`);
  if ((r.data.user || r.data).must_change_password) {
    const r2 = await c('POST', '/api/auth/change-password', { old_password: pw, new_password: E.env.TEST_PW });
    if (r2.status !== 200) throw new Error(`chpw ${username}: ${JSON.stringify(r2.data)}`);
  }
  const me = (await c('GET', '/api/auth/me')).data;
  c.id = (me.user || me).id;
  c.username = username;
  return c;
}

const admin = await login('admin', E.env.ADMIN_PW);
const a = await login(P.staff.username, E.env.DEFAULT_PW);
const b = await login(P.staff2.username, E.env.DEFAULT_PW);
const anon = async (method, p, body, headers = { 'X-Requested-With': 'qtdh' }) => {
  const res = await fetch(E.BASE + p, { method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const url = (entity, id) => `/api/comments?entity=${entity}&entity_id=${id}`;

// --- chưa đăng nhập, CSRF, thân hỏng
ok((await anon('GET', url('user', a.id))).status === 401, 'chưa đăng nhập GET → 401');
ok((await anon('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x' })).status === 401, 'chưa đăng nhập POST → 401');
ok((await anon('DELETE', '/api/comments/1')).status === 401, 'chưa đăng nhập DELETE → 401');
ok((await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x' }, {})).status === 403, 'POST thiếu X-Requested-With → 403');
ok((await a('POST', '/api/comments', '{hỏng', { 'X-Requested-With': 'qtdh' })).status === 400, 'JSON hỏng → 400');

// --- thiếu / sai dữ liệu
let r = await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: '   ' });
ok(r.status === 400 && r.data.error === 'Nội dung bình luận trống', 'nội dung trống → 400', r.data);
r = await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x'.repeat(10001) });
ok(r.status === 400 && r.data.error === 'Bình luận quá dài', 'quá 10000 ký tự → 400', r.data);

// --- thực thể không xem được / không tồn tại
for (const [e, id] of [['khong_co_loai', 1], ['pr_period', 1], ['pr_row', 1], ['task', 999999], ['citizen_petition', 999999], ['hrm_profile', b.id]]) {
  const who = e === 'hrm_profile' ? a : admin;
  ok((await who('GET', url(e, id))).status === 403, `GET ${e}#${id} → 403`);
  ok((await who('POST', '/api/comments', { entity: e, entity_id: id, body: 'x' })).status === 403, `POST ${e}#${id} → 403`);
}
ok((await admin('GET', url('hrm_profile', a.id))).status === 403, 'quản trị * không xem bình luận hồ sơ nhạy cảm của người khác');

// --- thêm, xem, sửa, xóa
r = await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: `  Ghi chú thử @${b.username}  `, file_ids: [] });
ok(r.status === 200 && r.data.body === `Ghi chú thử @${b.username}` && r.data.user_id === a.id && r.data.entity === 'user', 'thêm bình luận', r.data);
ok(['id', 'entity', 'entity_id', 'user_id', 'body', 'created_at', 'updated_at', 'deleted_at'].every((k) => k in r.data), 'đủ cột của bản ghi', Object.keys(r.data));
const cid = r.data.id;
const row = async (who) => (await who('GET', url('user', a.id))).data.find((x) => x.id === cid);
const mine = await row(a);
ok(!!mine && !!mine.user_name && 'avatar_color' in mine && Array.isArray(mine.files), 'danh sách có user_name, avatar_color, files[]', mine);
for (const [who, del, edit, label] of [[a, true, true, 'người viết'], [b, false, false, 'người khác'], [admin, true, false, 'quản trị']]) {
  const c = await row(who);
  if (c.can_delete === undefined) continue; // bản Node chưa trả cờ
  ok(c.can_delete === del && c.can_edit === edit, `cờ can_delete/can_edit của ${label}`, [c.can_delete, c.can_edit]);
}
// Người được nhắc tên nhận thông báo (đường đi: cổng Rust → Node).
let mention = false;
for (let i = 0; i < 20 && !mention; i++) {
  const n = (await b('GET', '/api/notifications?size=30')).data;
  mention = (n.items || n).some((x) => x.type === 'comment.mention' && x.entity === 'user' && Number(x.entity_id) === a.id);
  if (!mention) await new Promise((s) => setTimeout(s, 150));
}
ok(mention, 'người được @nhắc tên nhận thông báo comment.mention');

r = await b('PUT', `/api/comments/${cid}`, { body: 'sửa trộm' });
ok(r.status === 403 && r.data.error === 'Chỉ người viết mới được sửa bình luận', 'người khác sửa → 403', r.data);
ok((await admin('PUT', `/api/comments/${cid}`, { body: 'sửa trộm' })).status === 403, 'quản trị sửa → 403');
r = await b('DELETE', `/api/comments/${cid}`);
ok(r.status === 403 && r.data.error === 'Chỉ người viết mới được xóa bình luận', 'người khác xóa → 403', r.data);
ok((await a('PUT', `/api/comments/${cid}`, { body: ' đã sửa ' })).status === 200, 'người viết sửa');
const after = await row(a);
ok(after.body === 'đã sửa' && !!after.updated_at, 'nội dung và updated_at đổi', after);
ok((await admin('DELETE', `/api/comments/${cid}`)).status === 200, 'quản trị xóa bình luận trên thực thể xem được');
ok((await a('DELETE', `/api/comments/${cid}`)).status === 404, 'xóa lần hai → 404');
ok((await a('PUT', '/api/comments/999999', { body: 'x' })).status === 404, 'sửa id không có → 404');
ok((await a('PUT', '/api/comments/abc', { body: 'x' })).status === 404, 'id không phải số → 404');

// --- Gắn bình luận vào TỪNG ĐOẠN + trạng thái đã giải quyết (dòng 584; chỉ cổng Rust) ------------
// Cách dò: cổng Rust trả lại `anchor` đúng như gửi lên; bản Node bỏ qua trường này.
{
  let rA = await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'Đoạn này sai số liệu', anchor: 'p12', anchor_text: 'Tổng mức đầu tư 12 tỷ' });
  const coDoan = rA.status === 200 && rA.data && rA.data.anchor === 'p12';
  // CANH ĐIỀU KIỆN DÒ: nếu máy chủ có cờ can_delete (tức là cổng Rust) thì BẮT BUỘC phải
  // gắn được đoạn — không để khối này bị bỏ qua âm thầm rồi vẫn báo ĐẠT.
  const laRust = ((await a('GET', url('user', a.id))).data[0] || {}).can_delete !== undefined;
  ok(!laRust || coDoan, 'cổng Rust phải gắn được bình luận vào đoạn (nếu trượt là khối dưới bị bỏ qua)', rA.data);
  if (coDoan) {
    const goc = rA.data.id;
    ok(rA.data.anchor_text === 'Tổng mức đầu tư 12 tỷ' && rA.data.resolved_at === null, 'lưu trích đoạn, mặc định chưa giải quyết', rA.data);
    ok((await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x', anchor: 'p'.repeat(201) })).status === 400, 'mã đoạn quá 200 ký tự → 400');
    ok((await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x', anchor_text: 'x'.repeat(2001) })).status === 400, 'trích đoạn quá 2000 ký tự → 400');

    // Trả lời trong cùng mạch: theo đúng đoạn của bình luận gốc, không tự đặt đoạn khác.
    rA = await b('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'Đã kiểm, đúng là nhầm', parent_id: goc, anchor: 'p99' });
    ok(rA.status === 200 && rA.data.parent_id === goc && rA.data.anchor === 'p12', 'trả lời theo đúng đoạn của bình luận gốc', rA.data);
    const tloi = rA.data.id;
    ok((await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x', parent_id: tloi })).status === 400, 'không trả lời một bình luận trả lời → 400');
    ok((await a('POST', '/api/comments', { entity: 'user', entity_id: a.id, body: 'x', parent_id: 999999 })).status === 400, 'trả lời bình luận không có → 400');
    rA = await a('POST', '/api/comments', { entity: 'user', entity_id: b.id, body: 'x', parent_id: goc });
    ok(rA.status === 400 && /không thuộc nội dung này/.test(rA.data.error || ''), 'trả lời lệch thực thể → 400', rA.data);

    // Lọc theo đoạn.
    const theoDoan = (await a('GET', `${url('user', a.id)}&anchor=p12`)).data;
    ok(theoDoan.length === 2 && theoDoan.every((x) => x.anchor === 'p12'), 'lọc bình luận theo đoạn', theoDoan.map((x) => x.id));
    ok((await a('GET', `${url('user', a.id)}&anchor=khong-co`)).data.length === 0, 'đoạn không có bình luận → danh sách rỗng');

    // Đánh dấu đã giải quyết: cả mạch theo cùng.
    rA = await a('POST', `/api/comments/${goc}/resolve`, {});
    ok(rA.status === 200 && !!rA.data.resolved_at && rA.data.resolved_by === a.id, 'người nêu góp ý đánh dấu đã giải quyết', rA.data);
    let ds = (await a('GET', url('user', a.id))).data;
    const xem = (id) => ds.find((x) => x.id === id) || {};
    ok(!!xem(tloi).resolved_at && xem(tloi).resolved_by === a.id, 'cả mạch trả lời theo cùng trạng thái', xem(tloi));
    const meA = (await a('GET', '/api/auth/me')).data;
    ok(xem(goc).resolved_by_name === (meA.user || meA).full_name, 'danh sách kèm tên người đánh dấu', xem(goc).resolved_by_name);
    ok((await a('GET', `${url('user', a.id)}&resolved=1`)).data.length === 2, 'lọc riêng phần đã giải quyết');
    ok((await a('GET', `${url('user', a.id)}&resolved=0`)).data.every((x) => x.resolved_at === null), 'lọc riêng phần còn mở');

    // Đánh dấu trên một trả lời cũng tính cho cả mạch (không tách trạng thái).
    ok((await a('POST', `/api/comments/${tloi}/resolve`, { resolved: false })).status === 200, 'mở lại từ một trả lời');
    ds = (await a('GET', url('user', a.id))).data;
    ok(xem(goc).resolved_at === null && xem(tloi).resolved_at === null, 'mở lại thì cả mạch cùng mở', [xem(goc).resolved_at, xem(tloi).resolved_at]);

    // Người ngoài không đánh dấu được. Hồ sơ nhạy cảm của người khác thì ngay cả quản trị * cũng không.
    const rNg = await admin('POST', `/api/comments/${goc}/resolve`, {});
    ok(rNg.status === 200, 'quản trị trên thực thể xem được vẫn đánh dấu được', rNg.data);
    await a('POST', `/api/comments/${goc}/resolve`, { resolved: false });
    ok((await a('POST', '/api/comments/999999/resolve', {})).status === 404, 'đánh dấu id không có → 404');
    ok((await a('POST', `/api/comments/${goc}/resolve`, {}, {})).status === 403, 'đánh dấu thiếu X-Requested-With → 403');

    await a('DELETE', `/api/comments/${goc}`);
    await b('DELETE', `/api/comments/${tloi}`);
  }
}

// --- quản trị * KHÔNG xóa được bình luận trên thực thể mình không xem được (cần đặt dữ liệu thẳng vào CSDL thử)
if (process.env.DB_PATH) {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(process.env.DB_PATH);
  db.exec('PRAGMA busy_timeout = 5000');
  for (const [entity, id] of [['citizen_petition', 999999], ['chat_conversation', 999999], ['hrm_profile', b.id]]) {
    const x = Number(db.prepare("INSERT INTO comments (entity, entity_id, user_id, body, created_at) VALUES (?, ?, ?, 'thử', datetime('now','localtime'))").run(entity, id, b.id).lastInsertRowid);
    ok((await admin('DELETE', `/api/comments/${x}`)).status === 403, `quản trị * xóa bình luận trên ${entity} → 403`);
    ok(db.prepare('SELECT deleted_at FROM comments WHERE id = ?').get(x).deleted_at === null, `bình luận ${entity} vẫn còn`);
    db.prepare('DELETE FROM comments WHERE id = ?').run(x);
  }
  db.close();
}

process.exit(E.report(pass, fail));
