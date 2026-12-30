// Hợp đồng tệp dùng chung /api/files — tải lên, liệt kê, tải xuống, xóa; chạy được vào Node và cổng Rust (PORTED_CORE=files).
// Cờ can_delete / locked_for_signing chỉ cổng Rust có: đặt CONTRACT_FILES_FLAGS=1 để kiểm.
// Khối "đang trình ký" cần DB_PATH (ghi thẳng khóa trình ký vào CSDL thử).
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const BASE = E.BASE;
const DEF_PW = E.env.DEFAULT_PW;
const NEWPW = E.env.TEST_PW;
const FLAGS = process.env.CONTRACT_FILES_FLAGS === '1';
const DB_FILE = process.env.DB_PATH || '';
let pass = 0; let fail = 0;
const ok = (c, msg, extra) => { if (c) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const section = (t) => console.log(`\n== ${t}`);

function client() {
  let cookie = '';
  const call = async (method, p, { json, form, headers = {}, csrf = true } = {}) => {
    const h = { ...(csrf ? { 'X-Requested-With': 'qtdh' } : {}), ...headers };
    if (cookie) h.Cookie = cookie;
    let body = form;
    if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    const res = await fetch(BASE + p, { method, headers: h, body });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const buf = Buffer.from(await res.arrayBuffer());
    let data = buf;
    if ((res.headers.get('content-type') || '').includes('application/json') && !res.headers.get('content-disposition')) data = JSON.parse(buf.toString('utf8'));
    return { status: res.status, data, headers: res.headers, buf };
  };
  return {
    call,
    get: (p, o) => call('GET', p, o),
    post: (p, json) => call('POST', p, { json: json || {} }),
    put: (p, json) => call('PUT', p, { json: json || {} }),
    del: (p, o) => call('DELETE', p, o),
    upload(files, fields = {}, field = 'files') {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
      for (const f of files) fd.append(field, new Blob([f.data], { type: f.type || 'application/octet-stream' }), f.name);
      return call('POST', '/api/files', { form: fd });
    },
  };
}
async function login(username, password) {
  const c = client();
  let r = await c.post('/api/auth/login', { username, password });
  if (r.status !== 200 && password !== NEWPW) r = await c.post('/api/auth/login', { username, password: NEWPW });
  if (r.status !== 200) throw new Error(`login ${username}: ${r.buf}`);
  if ((r.data.user || r.data).must_change_password) {
    const x = await c.post('/api/auth/change-password', { old_password: password, new_password: NEWPW });
    if (x.status !== 200) throw new Error(`đổi mật khẩu ${username}: ${x.buf}`);
    await c.post('/api/auth/login', { username, password: NEWPW });
  }
  c.id = (r.data.user || r.data).id;
  return c;
}
const txt = (name, body = 'noi dung thu') => ({ name, data: Buffer.from(body), type: 'text/plain' });

const P = await E.personas();
const admin = await login('admin', E.env.ADMIN_PW);
const staff = await login(P.staff2.username, DEF_PW);
const other = await login(P.clerk.username, DEF_PW);
const handler = await login(P.staff.username, DEF_PW);
const officerUser = P.staff4 || P.staff3;
const detail = (await admin.get(`/api/admin/users/${officerUser.id}`)).data;
const roles = (detail.roles || []).map((r) => r.code || r);
ok((await admin.put(`/api/admin/users/${officerUser.id}`, { roles: [...new Set([...roles, 'staff', 'citizen_officer'])] })).status === 200, 'Gán vai trò cán bộ tiếp dân');
const officer = await login(officerUser.username, DEF_PW);
const anon = client();

section('Đăng nhập, CSRF, id lạ');
ok((await anon.get('/api/files?entity=task&entity_id=1')).status === 401, 'Liệt kê: chưa đăng nhập → 401');
ok((await anon.get('/api/files/1')).status === 401, 'Tải: chưa đăng nhập → 401');
ok((await anon.del('/api/files/1')).status === 401, 'Xóa: chưa đăng nhập → 401');
ok((await anon.upload([txt('a.txt')])).status === 401, 'Tải lên: chưa đăng nhập → 401');
ok((await anon.upload([{ name: 'to.bin', data: Buffer.alloc(8 * 1024 * 1024) }])).status === 401, 'Từ chối sớm một thân lớn vẫn trả được 401');
ok((await staff.call('POST', '/api/files', { form: (() => { const f = new FormData(); f.append('files', new Blob([Buffer.alloc(8 * 1024 * 1024)]), 'to.bin'); return f; })(), csrf: false })).status === 403, 'Thiếu CSRF với thân lớn → 403');
ok((await staff.del('/api/files/1', { csrf: false })).status === 403, 'Xóa thiếu CSRF → 403');
for (const id of ['999999', 'abc', '-1']) {
  const r = await staff.get(`/api/files/${id}`);
  ok(r.status === 404 && r.data.error === 'Tệp không tồn tại', `Tải id ${id} → 404`, r.status);
  ok((await staff.del(`/api/files/${id}`)).status === 404, `Xóa id ${id} → 404`);
}
for (const q of ['', '?entity=khong_co&entity_id=1', '?entity=task&entity_id=999999', '?entity=task']) {
  const r = await admin.get(`/api/files${q}`);
  ok(r.status === 403 && r.data.error === 'Không có quyền', `Liệt kê ${q || '(không tham số)'} → 403`, r.status);
}

section('Tải lên, tải xuống');
const viName = "Tờ trình số 1 (bản 'đẹp').txt";
let r = await staff.upload([txt(viName, 'xin chào'), { name: 'anh.png', data: Buffer.from([137, 80, 78, 71]), type: 'image/png' }]);
ok(r.status === 200 && r.data.length === 2, 'Tải lên 2 tệp', r.data);
const [f1, f2] = r.data;
ok(f1.original_name === viName && f1.mime === 'text/plain' && f1.size === 9 && f1.entity === null && f1.entity_id === null && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(f1.created_at), 'Trường trả về đúng', f1);
r = await staff.get(`/api/files/${f1.id}`);
ok(r.status === 200 && r.buf.toString() === 'xin chào', 'Nội dung tải về nguyên vẹn');
ok(r.headers.get('content-type') === 'text/plain' && r.headers.get('content-length') === '9', 'Content-Type, Content-Length', [r.headers.get('content-type'), r.headers.get('content-length')]);
ok(r.headers.get('content-disposition') === `attachment; filename*=UTF-8''${encodeURIComponent(viName)}`, 'Content-Disposition tên tiếng Việt', r.headers.get('content-disposition'));
ok(r.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(r.headers.get('content-security-policy')), 'nosniff + CSP sandbox', r.headers.get('content-security-policy'));
r = await staff.get(`/api/files/${f2.id}?inline=1`);
ok(/^inline;/.test(r.headers.get('content-disposition')), 'inline=1 với ảnh');
r = await staff.upload([{ name: 'a.pdf', data: Buffer.from('%PDF-1.4'), type: 'application/pdf' }]);
const pdf = r.data[0];
r = await staff.get(`/api/files/${pdf.id}?inline=1`);
ok(r.headers.get('content-security-policy') === "frame-ancestors 'self'", 'PDF mở trong trang: chỉ giới hạn khung', r.headers.get('content-security-policy'));
ok((await other.get(`/api/files/${f1.id}`)).status === 403, 'Tệp chưa gắn: người khác → 403');
ok((await admin.get(`/api/files/${f1.id}`)).status === 200, 'Tệp chưa gắn: quản trị xem được');
ok((await other.del(`/api/files/${f1.id}`)).status === 403, 'Tệp chưa gắn: người khác không xóa được');
ok((await staff.del(`/api/files/${f1.id}`)).status === 200, 'Người tải xóa được tệp của mình');
ok((await staff.get(`/api/files/${f1.id}`)).status === 404, 'Xóa mềm → 404');
r = await staff.upload([txt('x.EXE')]);
ok(r.status === 400 && r.data.error === 'Không cho phép tải lên tệp có đuôi .exe', 'Chặn đuôi .exe', r.data);
ok((await staff.upload([txt('.exe')])).status === 200, 'Tên chỉ là ".exe" không có đuôi (như path.extname)');
// Lỗi của người gửi phải là 400; KHÔNG nới thành ">= 400" — nới như vậy là 500 lại lọt cổng.
const SAI_TEP = 'Tệp gửi lên sai tên trường hoặc quá số tệp cho phép';
r = await staff.upload([txt('a.txt')], {}, 'file');
ok(r.status === 400 && r.data.error === SAI_TEP, 'Sai tên trường → 400', [r.status, r.data]);
r = await staff.upload(Array.from({ length: 21 }, (_, i) => txt(`${i}.txt`)));
ok(r.status === 400 && r.data.error === SAI_TEP, '21 tệp → 400', [r.status, r.data]);
r = await staff.post('/api/files', {});
ok(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, 'Không phải multipart → []', r.data);

section('Giới hạn dung lượng (UPLOAD_MAX_MB = 50)');
const MB = 1024 * 1024;
for (const [size, status] of [[1 * MB, 200], [4 * MB, 200], [6 * MB, 200], [50 * MB, 200], [50 * MB + 1, 413]]) {
  r = await staff.upload([{ name: 'lon.bin', data: Buffer.alloc(size, 7) }]);
  ok(r.status === status, `${size} byte → ${status}`, r.status);
  if (r.status === 200) {
    ok(r.data[0].size === size, `${size} byte: size đúng`);
    const d = await staff.get(`/api/files/${r.data[0].id}`);
    ok(d.buf.length === size, `${size} byte: tải về đủ`, d.buf.length);
    await staff.del(`/api/files/${r.data[0].id}`);
  } else ok(r.data.error === 'Tệp vượt quá dung lượng cho phép (50 MB)', 'Thông điệp 413', r.data);
}

section('Đính kèm vào công việc');
r = await staff.post('/api/tasks', { title: 'Việc kiểm thử tệp', assignee_id: staff.id });
ok(r.status === 200, 'Tạo công việc', r.data);
const taskId = r.data.id;
ok((await other.upload([txt('a.txt')], { entity: 'task', entity_id: taskId })).status === 403, 'Người ngoài không đính kèm được');
r = await staff.upload([txt('a.txt')], { entity: 'task', entity_id: taskId });
ok(r.status === 200 && r.data[0].entity === 'task' && r.data[0].entity_id === taskId, 'Đính kèm vào công việc', r.data);
const tf = r.data[0].id;
r = await staff.get(`/api/files?entity=task&entity_id=${taskId}`);
ok(r.status === 200 && r.data.length === 1 && r.data[0].uploaded_by === staff.id && r.data[0].uploaded_by_name, 'Liệt kê đủ trường', r.data);
if (FLAGS) ok(r.data[0].can_delete === true && r.data[0].locked_for_signing === false, 'Cờ can_delete cho người tải', r.data[0]);
ok((await other.get(`/api/files?entity=task&entity_id=${taskId}`)).status === 403, 'Người ngoài không liệt kê');
ok((await other.get(`/api/files/${tf}`)).status === 403, 'Người ngoài không tải');
ok((await other.del(`/api/files/${tf}`)).status === 403, 'Người ngoài không xóa');

section('Hồ sơ công dân giữ bí mật');
const day = new Date().toLocaleDateString('sv');
r = await officer.post('/api/citizen/petitions', { received_date: day, source: 'mailbox', category: 'to_cao', petitioners: [{ full_name: 'Người Tố Giác Giả Lập', address: '9 Hẻm Thử' }], summary: 'Đơn tố cáo giả lập để kiểm thử quyền tệp', authority: 'ban', conditions: {} });
ok(r.status === 200, 'Vào sổ đơn tố cáo', r.data);
const pid = r.data.id;
ok((await officer.post(`/api/citizen/petitions/${pid}/assign`, { handler_id: handler.id, create_task: false })).status === 200, 'Giao người xử lý không có quyền xem danh tính');
ok((await handler.get(`/api/citizen/petitions/${pid}`)).status === 200, 'Người xử lý xem được đơn');
const fd = new FormData();
fd.append('files', new Blob(['ban quet don'], { type: 'text/plain' }), 'don-quet.txt');
r = await officer.call('POST', `/api/citizen/petitions/${pid}/files`, { form: fd });
ok(r.status === 200 && r.data[0], 'Đính bản quét đơn', r.data);
const cf = r.data[0].id;
ok((await officer.get(`/api/files/${cf}`)).status === 200, 'Người vào sổ tải được');
ok((await handler.get(`/api/files/${cf}`)).status === 403, 'BẮT BUỘC: không được xem danh tính → không tải được tệp');
ok((await handler.get(`/api/files?entity=citizen_petition&entity_id=${pid}`)).status === 403, 'Không được xem danh tính → không liệt kê được');
ok((await admin.get(`/api/files/${cf}`)).status === 403, 'Quản trị không tải được tệp đơn');
ok((await admin.get(`/api/files?entity=citizen_petition&entity_id=${pid}`)).status === 403, 'Quản trị không liệt kê được tệp đơn');
r = await admin.del(`/api/files/${cf}`);
ok(r.status === 403 && r.data.error === 'Bạn không có quyền xóa tệp này', 'BẮT BUỘC: quản trị * không xóa được tệp công dân', r.data);
ok((await officer.del(`/api/files/${cf}`)).status === 403, 'Người vào sổ cũng không xóa qua đường chung');
ok((await officer.upload([txt('a.txt')], { entity: 'citizen_petition', entity_id: pid })).status === 403, 'Không đính kèm qua đường chung');
r = await officer.get(`/api/files?entity=citizen_petition&entity_id=${pid}`);
ok(r.status === 200 && r.data.length === 1, 'Người vào sổ liệt kê được');
if (FLAGS) ok(r.data[0].can_delete === false, 'can_delete = false với tệp công dân', r.data[0]);

section('Tệp đang trình ký');
if (DB_FILE) {
  r = await staff.post('/api/docs/outgoing', { summary: 'Công văn kiểm thử khóa tệp', type_code: 'CV', dept_id: P.depts.HCTH, signer_id: P.director.id, sign_mode: 'gd' });
  ok(r.status === 200 && r.data.id, 'Lập dự thảo văn bản đi', r.data);
  const doc = r.data.id;
  r = await staff.upload([txt('du-thao.txt')], { entity: 'doc_outgoing', entity_id: doc });
  ok(r.status === 200, 'Người soạn đính tệp dự thảo', r.data);
  const sf = r.data[0].id;
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA busy_timeout = 5000');
  const cols = db.prepare('PRAGMA table_info(esign_docs)').all();
  const row = { source_type: 'doc_outgoing', source_id: doc, source_file_id: sf, status: 'pending' };
  for (const c of cols) if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in row)) row[c.name] = /INT/i.test(c.type) ? staff.id : `kiem-thu-${sf}`;
  const keys = Object.keys(row);
  const esign = db.prepare(`INSERT INTO esign_docs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])).lastInsertRowid;
  r = await admin.del(`/api/files/${sf}`);
  ok(r.status === 403 && r.data.error === 'Tệp đã khóa để trình ký, không xóa được', 'BẮT BUỘC: quản trị không xóa được tệp đang trình ký', r.data);
  r = await staff.del(`/api/files/${sf}`);
  ok(r.status === 403 && r.data.error === 'Tệp đã khóa để trình ký, không xóa được', 'Người soạn cũng không xóa được', r.data);
  if (FLAGS) {
    r = await staff.get(`/api/files?entity=doc_outgoing&entity_id=${doc}`);
    const x = r.data.find((f) => f.id === sf);
    ok(x && x.locked_for_signing === true && x.can_delete === false, 'Cờ khóa trình ký', x);
  }
  db.prepare('DELETE FROM esign_docs WHERE id = ?').run(esign);
  ok((await staff.del(`/api/files/${sf}`)).status === 200, 'Hết trình ký thì người soạn xóa được');
  db.close();
} else console.log('  (bỏ qua: cần DB_PATH)');

process.exit(E.report(pass, fail));
