// Kiểm thử API module Tiếp công dân – Đơn thư.
// Phần cuối (quét rò rỉ thông tin công dân trong nhật ký, thông báo, công việc… của CSDL) chỉ chạy khi có DB_PATH (SQLite).
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';
const MODE = 'fresh';
const DB_FILE = process.env.DB_PATH || '';
const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const DEF_PW = E.env.DEFAULT_PW;
const PW = E.env.TEST_PW;
let pass = 0; let fail = 0; const fails = [];
const ok = (c, msg, extra) => { if (c) pass++; else { fail++; fails.push(`${msg} ${extra ? JSON.stringify(extra).slice(0, 300) : ''}`); console.log('  ✗', msg, extra ? JSON.stringify(extra).slice(0, 300) : ''); } };

function client() {
  let cookie = '';
  const call = async (method, path, body, { raw = false, headers = {}, form = null } = {}) => {
    const h = { 'X-Requested-With': 'qtdh', ...headers };
    if (cookie) h.Cookie = cookie;
    let b;
    if (form) b = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers: h, body: b });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b, o) => call('POST', p, b ?? {}, o), put: (p, b) => call('PUT', p, b), del: (p, b) => call('DELETE', p, b), raw: (m, p, b, o) => call(m, p, b, { ...o, raw: true }), call };
}
async function login(username, password) {
  const c = client();
  let r = await c.post('/api/auth/login', { username, password });
  if (r.status !== 200 && password !== PW) r = await c.post('/api/auth/login', { username, password: PW });
  if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.data)}`);
  if (r.data.user && r.data.user.must_change_password) {
    const x = await c.post('/api/auth/change-password', { current_password: password, new_password: PW, old_password: password });
    if (x.status !== 200) throw new Error(`đổi mật khẩu ${username}: ${JSON.stringify(x.data)}`);
    await c.post('/api/auth/login', { username, password: PW });
  }
  c.user = r.data.user;
  return c;
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addCal = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const TODAY = ymd(new Date());

const admin = await login('admin', ADMIN_PW);
const users = (await admin.get('/api/admin/users?size=500')).data;
const list = Array.isArray(users) ? users : (users.items || users.users || []);
const byName = (u) => list.find((x) => x.username === u);
// Chọn người thử theo vai trò (lib/env.cjs): cán bộ tiếp dân (nhân viên HCTH được gán thêm vai trò), người xử lý không có quyền,
// người không liên quan (văn thư), lãnh đạo (Giám đốc)
const P = await E.personas();
const officerU = (P.staff4 || P.staff3).username;
const handlerU = P.staff.username;
const otherU = P.clerk.username;
const leaderU = P.director.username;
console.log('Người thử:', { officerU, handlerU, otherU, leaderU });
// Gán vai trò cán bộ tiếp dân
const off = byName(officerU);
const detail = (await admin.get(`/api/admin/users/${off.id}`)).data;
const curRoles = (detail.roles || off.roles || []).map((r) => r.code || r);
const ur = await admin.put(`/api/admin/users/${off.id}`, { roles: [...new Set([...curRoles, 'staff', 'citizen_officer'])] });
ok(ur.status === 200, 'Gán vai trò citizen_officer', ur.data);
// Ngày lễ thử: thứ Tư tuần sau
const nd = new Date(); nd.setDate(nd.getDate() + ((3 - nd.getDay() + 7) % 7 || 7));
const HOLIDAY = ymd(nd);
const hol = await admin.post('/api/admin/holidays', { date: HOLIDAY, name: 'Ngày nghỉ kiểm thử' });
ok(hol.status === 200 || hol.status === 409, 'Thêm ngày nghỉ thử', hol.data);

const officer = await login(officerU, DEF_PW);
const handler = await login(handlerU, DEF_PW);
const other = await login(otherU, DEF_PW);
const leader = await login(leaderU, DEF_PW);

// ---------------- META, quyền
const mo = (await officer.get('/api/citizen/meta')).data;
ok(mo.perms.receive && mo.perms.manage && mo.perms.secret, 'Cán bộ tiếp dân có đủ quyền', mo.perms);
const ma = (await admin.get('/api/citizen/meta')).data;
ok(!ma.perms.see_all && !ma.perms.secret && ma.perms.config, 'Quản trị (*) không tự xem dữ liệu công dân nhưng được cấu hình', ma.perms);
const ml = (await leader.get('/api/citizen/meta')).data;
ok(ml.perms.view && ml.perms.handle && ml.perms.secret && !ml.perms.receive, 'Lãnh đạo: xem, xử lý, xem danh tính người tố cáo', ml.perms);
ok((await other.get('/api/citizen/meta')).data.perms.see_all === false, 'Nhân viên thường không xem sổ');
ok(Array.isArray(mo.authorities) && mo.authorities.some((a) => a.value === 'ban'), 'Danh sách thẩm quyền');

// ---------------- Tính hạn theo ngày làm việc (ctx.calendar, có ngày nghỉ)
const HOLS = new Set((await admin.get('/api/admin/holidays')).data.map((h) => h.date)); HOLS.add(HOLIDAY);
const isOff = (d) => d.getDay() === 0 || d.getDay() === 6 || HOLS.has(ymd(d));
const workAdd = (from, n) => { const d = new Date(`${from}T00:00:00`); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); if (!isOff(d)) k++; } return ymd(d); };
const shiftWork = (s) => { const d = new Date(`${s}T00:00:00`); while (isOff(d)) d.setDate(d.getDate() + 1); return ymd(d); };
const dp = (await officer.get(`/api/citizen/deadline-preview?category=khieu_nai&from=${TODAY}&accepted=${TODAY}`)).data;
ok(dp.initial_due === workAdd(TODAY, 7), 'Hạn thụ lý khiếu nại = 7 ngày làm việc (bỏ T7, CN, ngày nghỉ)', { got: dp.initial_due, exp: workAdd(TODAY, 7) });
ok(dp.resolve_due === shiftWork(addCal(TODAY, 30)), 'Hạn giải quyết lần đầu = 30 ngày lịch (dời khỏi ngày nghỉ)', { got: dp.resolve_due, exp: shiftWork(addCal(TODAY, 30)) });
const dp2 = (await officer.get(`/api/citizen/deadline-preview?category=khieu_nai&round=2&from=${TODAY}&accepted=${TODAY}`)).data;
ok(dp2.type === 'khieu_nai_2' && dp2.resolve_due === shiftWork(addCal(TODAY, 45)), 'Khiếu nại lần hai 45 ngày', dp2);
const dpk = (await officer.get(`/api/citizen/deadline-preview?category=kien_nghi&from=${TODAY}`)).data;
ok(dpk.initial_due === workAdd(TODAY, 10), 'Kiến nghị xử lý ban đầu 10 ngày làm việc', dpk);

// ---------------- LỊCH TIẾP
const month = TODAY.slice(0, 7);
let r = await officer.post('/api/citizen/schedules', { kind: 'periodic', title: 'Giám đốc tiếp công dân định kỳ', date: TODAY, start_time: '07:30', end_time: '11:30', location: 'Phòng tiếp dân', host_id: leader.user.id, member_ids: [officer.user.id] });
ok(r.status === 200 && r.data.id, 'Thêm lịch tiếp', r.data);
const sid = r.data.id;
ok((await officer.post('/api/citizen/schedules', { kind: 'periodic', date: TODAY, start_time: '11:30', end_time: '07:30' })).status === 400, 'Lịch: giờ kết thúc trước giờ bắt đầu bị từ chối');
ok((await other.post('/api/citizen/schedules', { kind: 'adhoc', date: TODAY, start_time: '08:00', end_time: '09:00' })).status === 403, 'Nhân viên thường không lập lịch');
r = await officer.post('/api/citizen/schedules/generate', { kind: 'periodic', rule: 'monthly_weekday', weekday: 4, nth: 2, from: TODAY, to: addCal(TODAY, 180), start_time: '07:30', end_time: '11:30', host_id: leader.user.id });
ok(r.status === 200 && r.data.created >= 5, 'Tạo lịch lặp hằng tháng (thứ Năm tuần 2)', r.data);
r = await officer.post('/api/citizen/schedules/generate', { kind: 'regular', rule: 'daily', from: addCal(TODAY, 1), to: addCal(TODAY, 14), start_time: '07:30', end_time: '17:00', member_ids: [officer.user.id] });
ok(r.status === 200 && r.data.created >= 8 && r.data.created <= 10, 'Lịch trực thường xuyên mọi ngày làm việc (bỏ ngày nghỉ)', r.data);
ok((await officer.post('/api/citizen/schedules/generate', { kind: 'regular', rule: 'weekly', from: TODAY, to: addCal(TODAY, 10), start_time: '07:30', end_time: '17:00' })).status === 400, 'Lịch hằng tuần thiếu thứ bị từ chối');
const sl = (await other.get(`/api/citizen/schedules?from=${TODAY}&to=${addCal(TODAY, 200)}`)).data;
ok(sl.items.length >= 10 && sl.can_edit === false, 'Mọi người xem được lịch tiếp (thông tin niêm yết)', { n: sl.items.length });
ok(!sl.items.some((s) => sl.items.filter((x) => x.date === HOLIDAY && x.kind === 'regular').length), 'Không có lịch trực vào ngày nghỉ');
const ser = sl.items.find((s) => s.series_id && s.kind === 'periodic');
ok((await officer.put(`/api/citizen/schedules/${sid}`, { status: 'done', note: 'Đã tiếp' })).status === 200, 'Sửa lịch');
r = await officer.del(`/api/citizen/schedules/${ser.id}?series=1`);
ok(r.status === 200 && r.data.deleted >= 5, 'Xóa chuỗi lịch', r.data);
ok((await officer.del('/api/citizen/schedules/abc')).status === 404, 'Id không phải số trả 404');

// ---------------- SỔ TIẾP CÔNG DÂN
const CIT = { full_name: 'Nguyễn Văn Kiểm Thử', id_number: '079000006789', address: '12 Đường Thử, khu phố 3, phường Bình Quới', phone: '0900000111' };
r = await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 08:15`, kind: 'periodic', schedule_id: sid, host_id: leader.user.id, ...CIT, category: 'kien_nghi', content: 'Kiến nghị về tiến độ chi trả tiền bồi thường dự án đường ven sông', result: 'guided', result_note: 'Đã giải thích quy trình' });
ok(r.status === 200 && /^TD-\d{4}-\d{4}$/.test(r.data.code), 'Vào sổ tiếp công dân', r.data);
const rec1 = r.data.id;
r = await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 09:00`, kind: 'adhoc', host_id: leader.user.id, full_name: 'Trần Thị Trưởng Đoàn', is_group: true, group_size: 12, representatives: Array.from({ length: 6 }, (_, i) => ({ full_name: `Đại diện ${i + 1}`, id_number: `07900000000${i}` })), category: 'khieu_nai', content: 'Khiếu nại đơn giá bồi thường đất ở', result: 'petition' });
ok(r.status === 200 && r.data.warnings.length === 1, 'Đoàn đông người: cảnh báo quá 5 đại diện', r.data);
const rec2 = r.data.id;
r = await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 10:00`, kind: 'regular', full_name: 'Lê Văn Tố Giác', id_number: '079000004321', address: '9 Hẻm Bí Mật', category: 'to_cao', content: 'Tố cáo cán bộ nhận tiền', result: 'report' });
ok(r.status === 200, 'Vào sổ lượt tiếp tố cáo');
const rec3 = r.data.id;
ok((await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 10:00`, kind: 'regular', category: 'khac', content: 'x', result: 'refused' })).status === 400, 'Từ chối tiếp thiếu lý do bị từ chối');
ok((await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 10:00`, kind: 'regular', category: 'khac', content: 'x', result: 'refused', refuse_reason: 'disorder' })).status === 200, 'Từ chối tiếp có lý do');
ok((await officer.post('/api/citizen/receptions', { received_at: `${TODAY} 10:00`, kind: 'x', category: 'khac', content: 'x', result: 'guided', full_name: 'A' })).status === 400, 'Hình thức tiếp sai bị từ chối');
ok((await other.post('/api/citizen/receptions', { received_at: `${TODAY} 10:00`, kind: 'regular', category: 'khac', content: 'x', result: 'guided', full_name: 'A' })).status === 403, 'Nhân viên thường không vào sổ tiếp');
let x = (await leader.get(`/api/citizen/receptions/${rec1}`)).data;
ok(x.full_name === CIT.full_name && x.id_number === '********6789', 'Lãnh đạo xem lượt tiếp, CCCD bị che', x.id_number);
x = (await officer.get(`/api/citizen/receptions/${rec1}`)).data;
ok(x.id_number === CIT.id_number && x.schedule && x.schedule.id === sid, 'Cán bộ tiếp dân xem đủ CCCD, gắn lịch');
ok((await other.get(`/api/citizen/receptions/${rec1}`)).status === 403, 'Nhân viên thường không xem lượt tiếp');
ok((await admin.get(`/api/citizen/receptions/${rec1}`)).status === 403, 'Quản trị không xem lượt tiếp');
x = (await officer.get(`/api/citizen/receptions/${rec3}`)).data;
ok(x.confidential && x.full_name === 'Lê Văn Tố Giác', 'Người tiếp nhận xem được danh tính tố cáo mình vào sổ');
let rl = (await officer.get('/api/citizen/receptions?q=Kiểm Thử')).data;
ok(rl.total === 1, 'Tìm lượt tiếp theo họ tên', rl.total);
rl = (await officer.get('/api/citizen/receptions?group=1')).data;
ok(rl.total === 1 && rl.items[0].is_group, 'Lọc đoàn đông người');
ok((await officer.put(`/api/citizen/receptions/${rec1}`, { result_note: 'Đã hướng dẫn thêm' })).status === 200, 'Sửa lượt tiếp');
let ex = await officer.raw('GET', '/api/citizen/receptions/export?format=xlsx');
const exBuf = Buffer.from(await ex.arrayBuffer());
ok(ex.status === 200 && exBuf.slice(0, 2).toString() === 'PK', 'Xuất Excel sổ tiếp công dân');
ok((await handler.get('/api/citizen/receptions/export?format=xlsx')).status === 403, 'Không có quyền không xuất được sổ tiếp');

// ---------------- SỔ ĐƠN THƯ
const KN = { received_date: TODAY, source: 'post', category: 'khieu_nai', petitioners: [CIT], summary: 'Khiếu nại quyết định phê duyệt phương án bồi thường dự án đường ven sông, đơn giá đất ở thấp', field: 'Bồi thường, hỗ trợ, tái định cư', conditions: { signed: true, identified: true, dated: true, vietnamese: true, single_target: true, not_guided_before: true, in_time: true }, authority: 'ban' };
r = await officer.post('/api/citizen/petitions', KN);
ok(r.status === 200 && /^DT-\d{4}-\d{4}$/.test(r.data.code) && /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(r.data.lookup_code) && r.data.times_sent === 1, 'Vào sổ đơn khiếu nại', r.data);
const p1 = r.data.id; const lookup1 = r.data.lookup_code;
const dups = (await officer.post('/api/citizen/petitions/check-duplicates', { petitioners: [CIT], summary: 'khiếu nại phương án bồi thường đường ven sông đơn giá đất', category: 'khieu_nai' })).data;
ok(dups.length && dups[0].id === p1 && dups[0].same_person, 'Phát hiện đơn trùng (cùng người, nội dung tương tự)', dups);
r = await officer.post('/api/citizen/petitions', { ...KN, source: 'direct', summary: 'Tiếp tục khiếu nại phương án bồi thường dự án đường ven sông, đơn giá đất ở thấp' });
ok(r.status === 200 && r.data.times_sent === 2 && r.data.duplicate_of === p1, 'Đơn gửi lần hai được đánh dấu trùng, số lần gửi', r.data);
const p1b = r.data.id;
r = await officer.post('/api/citizen/petitions', { received_date: TODAY, source: 'transfer', source_org: 'UBND phường Bình Quới', source_doc_no: '123/UBND', category: 'to_cao', petitioners: [{ full_name: 'Lê Văn Tố Giác', id_number: '079000004321', address: '9 Hẻm Bí Mật' }], summary: 'Tố cáo cán bộ nhận tiền của hộ dân', conditions: {}, authority: 'ban', confidential: false });
ok(r.status === 200, 'Vào sổ đơn tố cáo (chuyển đến)', r.data);
const p2 = r.data.id;
r = await officer.post(`/api/citizen/receptions/${rec2}/petition`, { category: 'khieu_nai', summary: 'Khiếu nại tập thể đơn giá bồi thường đất ở', petitioner_kind: 'group', group_size: 12 });
ok(r.status === 200, 'Vào sổ đơn từ lượt tiếp (đơn tập thể)', r.data);
const p3 = r.data.id;
ok((await officer.post(`/api/citizen/receptions/${rec2}/petition`, {})).status === 400, 'Không vào sổ đơn hai lần từ một lượt tiếp');
r = await officer.post('/api/citizen/petitions', { received_date: TODAY, source: 'mailbox', category: 'kien_nghi', is_multi: true, categories: ['kien_nghi', 'phan_anh'], petitioners: [{ full_name: 'Phạm Thị Kiến Nghị', address: '5 Đường Lá' }], summary: 'Kiến nghị sửa đường và phản ánh rác thải', authority: 'ubnd_phuong', authority_org: 'UBND phường Bình Quới', conditions: { signed: true, identified: true, dated: true, vietnamese: true, single_target: true, not_guided_before: true } });
ok(r.status === 200, 'Vào sổ đơn kiến nghị nhiều nội dung');
const p4 = r.data.id;
const pk = []; for (let i = 0; i < 5; i++) { const y = await officer.post('/api/citizen/petitions', { received_date: TODAY, source: 'portal', category: i % 2 ? 'phan_anh' : 'kien_nghi', petitioners: [{ full_name: `Người Phản Ánh ${i}`, address: `${i} Đường Thử` }], summary: `Nội dung riêng số ${i} về chiếu sáng công cộng hẻm ${i * 7}`, conditions: {} }); pk.push(y.data.id); }
ok(pk.every(Boolean), 'Vào sổ 5 đơn kiến nghị, phản ánh');
ok((await officer.post('/api/citizen/petitions', { ...KN, category: 'xyz' })).status === 400, 'Phân loại sai bị từ chối');
ok((await officer.post('/api/citizen/petitions', { ...KN, petitioners: [] })).status === 400, 'Thiếu người đứng đơn bị từ chối');
ok((await officer.post('/api/citizen/petitions', { ...KN, received_date: addCal(TODAY, 3) })).status === 400, 'Ngày nhận trong tương lai bị từ chối');
ok((await officer.post('/api/citizen/petitions', { ...KN, authority: 'khong-co' })).status === 400, 'Thẩm quyền sai bị từ chối');
ok((await officer.post('/api/citizen/petitions', { ...KN, project_ref: 'ipm:999999' })).status === 400, 'Dự án không tồn tại bị từ chối');
ok((await other.post('/api/citizen/petitions', KN)).status === 403, 'Nhân viên thường không vào sổ đơn');
ok((await admin.post('/api/citizen/petitions', KN)).status === 403, 'Quản trị không vào sổ đơn');
const proj = (await officer.get('/api/citizen/projects')).data;
ok(typeof proj.available === 'boolean', 'Danh sách dự án (ipm nếu có)', proj.available);
if (proj.items && proj.items.length) {
  r = await officer.post('/api/citizen/petitions', { ...KN, summary: 'Đơn gắn dự án', project_ref: proj.items[0].ref, petitioners: [{ full_name: 'Người Gắn Dự Án' }] });
  ok(r.status === 200 && (await officer.get(`/api/citizen/petitions/${r.data.id}`)).data.project_name === proj.items[0].label, 'Gắn dự án từ module Dự án');
}

// Che danh tính, quyền xem
let p = (await officer.get(`/api/citizen/petitions/${p2}`)).data;
ok(p.confidential === 1 && p.petitioners[0].full_name === 'Lê Văn Tố Giác', 'Đơn tố cáo luôn giữ bí mật; người vào sổ xem được');
p = (await leader.get(`/api/citizen/petitions/${p2}`)).data;
ok(p.petitioners[0].full_name === 'Lê Văn Tố Giác' && p.petitioners[0].id_number === '********4321', 'Lãnh đạo (quyền đặc biệt) xem danh tính, CCCD che');
ok((await handler.get(`/api/citizen/petitions/${p2}`)).status === 403, 'Người chưa được giao không xem đơn');
ok((await other.get(`/api/citizen/petitions/${p1}`)).status === 403, 'Nhân viên thường không xem đơn');
ok((await admin.get(`/api/citizen/petitions/${p1}`)).status === 403, 'Quản trị không xem đơn');
ok((await admin.get('/api/citizen/petitions')).data.total === 0, 'Quản trị: danh sách đơn rỗng');
// giao xử lý đơn tố cáo cho người không có quyền đặc biệt
r = await leader.post(`/api/citizen/petitions/${p2}/assign`, { handler_id: handler.user.id, create_task: true, note: 'Xác minh nội dung' });
ok(r.status === 200 && r.data.task_id, 'Giao xử lý, tạo công việc', r.data);
const task2 = r.data.task_id;
p = (await handler.get(`/api/citizen/petitions/${p2}`)).data;
ok(p.identity_hidden && p.petitioners[0].full_name === '(Được giữ bí mật)' && !p.petitioners[0].address && !p.petitioners[0].id_number, 'Người xử lý không có quyền đặc biệt: danh tính người tố cáo bị che', p.petitioners);
ok(p.petitioner.includes('bí mật'), 'Nhãn người tố cáo bị che');
let hl = (await handler.get('/api/citizen/petitions?q=Tố Giác')).data;
ok(hl.total === 0, 'Tìm theo tên người tố cáo không trả kết quả cho người không có quyền', hl.total);
hl = (await handler.get('/api/citizen/petitions?q=079000004321')).data;
ok(hl.total === 0, 'Tìm theo CCCD người tố cáo không trả kết quả');
hl = (await leader.get('/api/citizen/petitions?q=Tố Giác')).data;
ok(hl.total === 1, 'Người có quyền đặc biệt tìm được');
ok((await handler.put(`/api/citizen/petitions/${p2}`, { petitioners: [{ full_name: 'Đổi Tên' }] })).status === 403, 'Người xử lý không có quyền xử lý không sửa đơn');
const tk = (await handler.get(`/api/tasks/${task2}`)).data;
ok(tk && tk.title && !tk.title.includes('Tố Giác') && tk.title.includes('Đơn DT-'), 'Công việc không chứa thông tin công dân', tk.title);
r = await handler.post(`/api/citizen/petitions/${p2}/action/accept`, {});
ok(r.status === 403, 'Người được giao (không có quyền xử lý) không thụ lý được');
ok((await handler.post(`/api/citizen/petitions/${p2}/action/note`, { text: 'Đã xác minh bước 1' })).status === 200, 'Người được giao ghi chú tiến độ');
// Docdata che danh tính
let dd = (await handler.get(`/api/citizen/petitions/${p2}/docdata/accept`)).data;
ok(dd.vars.nguoi_dung_don === '(Được giữ bí mật)' && dd.vars._secret, 'Văn bản mẫu che danh tính người tố cáo', dd.vars.nguoi_dung_don);
dd = (await officer.get(`/api/citizen/petitions/${p1}/docdata/accept?doc_no=15/TB-BQLDA`)).data;
ok(dd.vars.nguoi_dung_don === CIT.full_name && dd.vars.so_van_ban === '15/TB-BQLDA' && !JSON.stringify(dd.vars).includes(CIT.id_number), 'Biến văn bản: có tên, không có CCCD');

// ---------------- XỬ LÝ ĐƠN: khiếu nại
r = await officer.post(`/api/citizen/petitions/${p1}/action/accept`, { accepted_date: addCal(TODAY, 2) });
ok(r.status === 400, 'Thụ lý ngày tương lai bị từ chối');
r = await officer.post(`/api/citizen/petitions/${p1}/action/accept`, { accepted_date: TODAY, doc_no: '01/TB-BQLDA', doc_date: TODAY });
ok(r.status === 200 && r.data.status === 'processing' && r.data.due === shiftWork(addCal(TODAY, 30)), 'Thụ lý khiếu nại, hạn 30 ngày', r.data);
ok((await officer.post(`/api/citizen/petitions/${p1}/action/accept`, {})).status === 400, 'Không thụ lý lại');
r = await officer.post(`/api/citizen/petitions/${p1}/action/extend`, { reason: 'Vụ việc phức tạp' });
ok(r.status === 200 && r.data.due === shiftWork(addCal(TODAY, 45)), 'Gia hạn vụ việc phức tạp 45 ngày', r.data);
ok((await officer.post(`/api/citizen/petitions/${p1}/action/extend`, { reason: 'x' })).status === 400, 'Khiếu nại không gia hạn thêm');
ok((await officer.post(`/api/citizen/petitions/${p1}/action/suspend`, { reason: 'Chờ kết quả đo đạc', date: TODAY })).status === 200, 'Tạm đình chỉ');
p = (await officer.get(`/api/citizen/petitions/${p1}`)).data;
ok(p.status === 'suspended' && p.due === null, 'Tạm đình chỉ: không tính hạn');
r = await officer.post(`/api/citizen/petitions/${p1}/action/resume`, { date: TODAY });
ok(r.status === 200 && r.data.status === 'processing', 'Tiếp tục giải quyết', r.data);
ok((await officer.post(`/api/citizen/petitions/${p1}/action/resolve`, { result_kind: 'accepted' })).status === 400, 'Kết quả không phù hợp loại đơn bị từ chối');
ok((await officer.post(`/api/citizen/petitions/${p1}/action/resolve`, { result_kind: 'partly' })).status === 400, 'Khiếu nại thiếu số quyết định bị từ chối');
r = await officer.post(`/api/citizen/petitions/${p1}/action/resolve`, { result_kind: 'partly', doc_no: '25/QĐ-BQLDA', doc_date: TODAY, summary: 'Chấp nhận một phần' });
ok(r.status === 200 && r.data.status === 'resolved', 'Ghi kết quả: đúng một phần', r.data);
p = (await officer.get(`/api/citizen/petitions/${p1}`)).data;
ok(p.on_time === true && p.result_doc_no === '25/QĐ-BQLDA', 'Kết thúc đúng hạn, lưu số quyết định');
// tống đạt
r = await officer.post(`/api/citizen/petitions/${p1}/deliveries`, { doc_kind: 'decision', doc_no: '25/QĐ-BQLDA', doc_date: TODAY, method: 'post', status: 'pending', tracking_no: 'EB123VN' });
ok(r.status === 200, 'Ghi nhận tống đạt qua bưu điện');
const did = r.data.id;
ok((await officer.put(`/api/citizen/deliveries/${did}`, { status: 'returned' })).status === 200, 'Cập nhật bị chuyển hoàn');
ok((await officer.put(`/api/citizen/deliveries/${did}`, { status: 'done' })).status === 400, 'Đã tống đạt thiếu ngày bị từ chối');
r = await officer.post(`/api/citizen/petitions/${p1}/deliveries`, { doc_kind: 'decision', method: 'posting', status: 'done', delivered_date: TODAY, note: 'Niêm yết tại UBND phường' });
ok(r.status === 200, 'Tống đạt niêm yết');
ok((await officer.del(`/api/citizen/deliveries/${did}`)).status === 200, 'Xóa bản ghi tống đạt');
ok((await other.post(`/api/citizen/petitions/${p1}/deliveries`, { doc_kind: 'decision', method: 'direct', status: 'pending' })).status === 403, 'Người ngoài không ghi tống đạt');
// khiếu nại tiếp + khởi kiện
r = await officer.post(`/api/citizen/petitions/${p1}/followups`, { kind: 'complaint2', date: TODAY, org: 'Chủ tịch UBND Thành phố', create_new: true });
ok(r.status === 200 && r.data.next && r.data.next.id, 'Khiếu nại lần hai: vào sổ đơn mới', r.data);
const p1n = r.data.next.id;
p = (await officer.get(`/api/citizen/petitions/${p1n}`)).data;
ok(p.complaint_round === 2 && p.prev && p.prev.id === p1 && p.type_key === 'khieu_nai_2', 'Đơn lần hai liên kết đơn lần đầu');
ok((await officer.post(`/api/citizen/petitions/${p1}/followups`, { kind: 'lawsuit', date: TODAY, org: 'TAND TP.HCM' })).status === 200, 'Ghi nhận khởi kiện');
ok((await officer.post(`/api/citizen/petitions/${p1}/followups`, { kind: 'xx', date: TODAY })).status === 400, 'Loại theo dõi sai bị từ chối');

// ---------------- tố cáo: gia hạn 2 lần
ok((await leader.post(`/api/citizen/petitions/${p2}/action/extend_initial`, { reason: 'Xác minh nhiều địa điểm' })).status === 200, 'Kéo dài hạn xử lý ban đầu tố cáo (10 ngày làm việc)');
p = (await leader.get(`/api/citizen/petitions/${p2}`)).data;
ok(p.initial_due === workAdd(TODAY, 10), 'Hạn xử lý ban đầu tố cáo = 10 ngày làm việc', p.initial_due);
ok((await leader.post(`/api/citizen/petitions/${p2}/action/accept`, {})).status === 200, 'Thụ lý tố cáo');
ok((await leader.post(`/api/citizen/petitions/${p2}/action/extend`, { reason: 'Phức tạp' })).status === 200, 'Gia hạn tố cáo lần 1');
r = await leader.post(`/api/citizen/petitions/${p2}/action/extend`, { reason: 'Đặc biệt phức tạp' });
ok(r.status === 200, 'Gia hạn tố cáo lần 2');
ok((await leader.post(`/api/citizen/petitions/${p2}/action/extend`, { reason: 'x' })).status === 400, 'Gia hạn lần 3 bị từ chối');
ok((await handler.post(`/api/citizen/petitions/${p2}/action/resolve`, { result_kind: 'incorrect', doc_no: '02/KL-BQLDA' })).status === 200, 'Người được giao ghi kết quả (tố cáo sai)');
ok((await handler.post(`/api/citizen/petitions/${p2}/workflow`, { template: '3A' })).status === 403, 'Người được giao không tạo phiếu quy trình');

// ---------------- kiến nghị: các thao tác kết thúc
ok((await officer.post(`/api/citizen/petitions/${p4}/action/accept`, {})).status === 400, 'Không thụ lý đơn không thuộc thẩm quyền Ban');
r = await officer.post(`/api/citizen/petitions/${p4}/action/guide`, { to_org: 'UBND phường Bình Quới', doc_no: '03/PHD-BQLDA' });
ok(r.status === 200 && r.data.status === 'guided', 'Hướng dẫn đơn', r.data);
ok((await officer.post(`/api/citizen/petitions/${p4}/action/reopen`, { reason: 'Nhập nhầm' })).status === 200, 'Mở lại đơn (quản lý)');
ok((await handler.post(`/api/citizen/petitions/${p4}/action/reopen`, { reason: 'x' })).status === 403, 'Người khác không mở lại đơn');
r = await officer.post(`/api/citizen/petitions/${p4}/action/forward`, { to_org: 'UBND phường Bình Quới' });
ok(r.status === 200 && r.data.status === 'forwarded', 'Chuyển đơn');
ok((await officer.post(`/api/citizen/petitions/${pk[0]}/action/file`, { reason_code: 'unclear' })).status === 200, 'Lưu đơn');
ok((await officer.post(`/api/citizen/petitions/${pk[1]}/action/reject`, { reason: 'Không thuộc thẩm quyền giải quyết của Ban' })).status === 200, 'Không thụ lý');
ok((await officer.post(`/api/citizen/petitions/${pk[1]}/action/reject`, {})).status === 400, 'Không thụ lý thiếu lý do');
ok((await officer.post(`/api/citizen/petitions/${pk[2]}/action/return`, { reason: 'Trả lại giấy tờ gốc' })).status === 200, 'Trả đơn');
ok((await officer.post(`/api/citizen/petitions/${pk[3]}/action/withdraw`, { partial: true, note: 'Rút nội dung 2' })).status === 200, 'Rút một phần');
p = (await officer.get(`/api/citizen/petitions/${pk[3]}`)).data;
ok(p.status === 'new', 'Rút một phần: đơn vẫn mở');
ok((await officer.post(`/api/citizen/petitions/${pk[3]}/action/withdraw`, { note: 'Rút toàn bộ' })).status === 200, 'Rút toàn bộ');
ok((await officer.post(`/api/citizen/petitions/${pk[4]}/action/accept`, {})).status === 200, 'Thụ lý kiến nghị');
ok((await officer.post(`/api/citizen/petitions/${pk[4]}/action/terminate`, { reason: 'Không còn đối tượng' })).status === 200, 'Đình chỉ');
ok((await officer.post(`/api/citizen/petitions/${p3}/action/xyz`, {})).status === 404, 'Thao tác không tồn tại 404');
// điều chỉnh hạn để kiểm quá hạn
ok((await officer.post(`/api/citizen/petitions/${p3}/action/set_due`, { due: addCal(TODAY, -2), reason: 'Kiểm thử quá hạn' })).status === 200, 'Điều chỉnh hạn (quản lý)');
ok((await officer.post(`/api/citizen/petitions/${p3}/assign`, { handler_id: handler.user.id, create_task: false })).status === 200, 'Giao xử lý không tạo công việc');
ok((await officer.post(`/api/citizen/petitions/${p1b}/assign`, { handler_id: handler.user.id, create_task: true })).status === 200, 'Giao xử lý đơn 2');
ok((await officer.post(`/api/citizen/petitions/${p1b}/action/set_due`, { due: addCal(TODAY, 1), reason: 'Kiểm thử sắp đến hạn' })).status === 200, 'Hạn gần');
let job = (await officer.post('/api/citizen/jobs/deadlines', {})).data;
ok(job.overdue >= 1 && job.reminded >= 1, 'Tác vụ hằng ngày: báo quá hạn, nhắc trước hạn', job);
job = (await officer.post('/api/citizen/jobs/deadlines', {})).data;
ok(job.overdue === 0 && job.reminded === 0, 'Không báo trùng lần hai', job);
ok((await other.post('/api/citizen/jobs/deadlines', {})).status === 403, 'Nhân viên thường không chạy tác vụ');
const notes = (await handler.get('/api/notifications?size=50')).data;
const nl = Array.isArray(notes) ? notes : (notes.items || []);
ok(nl.some((n) => /quá hạn/.test(n.title)) && nl.some((n) => /sắp đến hạn/.test(n.title)), 'Người xử lý nhận thông báo quá hạn, sắp đến hạn');
// Tổng quan
const sum = (await handler.get('/api/home/summary')).data;
const cb = sum.find((b) => b.module === 'citizen');
ok(cb && cb.cards.some((c) => /quá hạn/.test(c.label)) && cb.lists[0].items.length >= 2, 'Tổng quan: đơn quá hạn, sắp đến hạn của tôi', cb);
ok(cb && !JSON.stringify(cb).includes('Trưởng Đoàn') && !JSON.stringify(cb).includes('Kiểm Thử'), 'Tổng quan không chứa thông tin công dân');
const ov = (await officer.get('/api/citizen/overview')).data;
ok(ov.counts.overdue >= 1 && ov.counts.receptions_month >= 3, 'Trang tổng quan module', ov.counts);
// Danh sách
let pl = (await officer.get('/api/citizen/petitions?status=open')).data;
ok(pl.total >= 3, 'Lọc đơn đang mở', pl.total);
pl = (await officer.get('/api/citizen/petitions?due=overdue')).data;
ok(pl.items.some((x) => x.id === p3), 'Lọc đơn quá hạn');
pl = (await officer.get('/api/citizen/petitions?dup=1')).data;
ok(pl.items.some((x) => x.id === p1b), 'Lọc đơn trùng');
pl = (await handler.get('/api/citizen/petitions')).data;
ok(pl.total === 3 && !pl.see_all, 'Người được giao chỉ thấy đơn được giao', pl.total);
pl = (await officer.get(`/api/citizen/petitions?q=${lookup1}`)).data;
ok(pl.total === 1, 'Tìm theo mã tra cứu');
pl = (await officer.get('/api/citizen/petitions?page=1&size=2')).data;
ok(pl.items.length === 2 && pl.total > 2, 'Phân trang');
ex = await officer.raw('GET', '/api/citizen/petitions/export?format=xlsx');
ok(ex.status === 200 && Buffer.from(await ex.arrayBuffer()).slice(0, 2).toString() === 'PK', 'Xuất Excel sổ đơn thư');
ok((await handler.get('/api/citizen/petitions/export')).status === 403, 'Không có quyền không xuất sổ đơn');

// ---------------- Phiếu quy trình 3A/3B
const mm = (await officer.get('/api/citizen/meta')).data;
if (mm.has_workflow) {
  r = await officer.post(`/api/citizen/petitions/${pk[4]}/workflow`, { template: '3B' });
  // đơn đã đình chỉ vẫn tạo được? chọn đơn mở khác
  const y = await officer.post('/api/citizen/petitions', { received_date: TODAY, source: 'direct', category: 'phan_anh', petitioners: [{ full_name: 'Người Quy Trình', address: 'A' }], summary: 'Phản ánh tiếng ồn công trình', conditions: {} });
  r = await officer.post(`/api/citizen/petitions/${y.data.id}/workflow`, { template: '3B' });
  ok(r.status === 200 && r.data.job_id, 'Tạo phiếu quy trình 3B', r.data);
  if (r.status === 200) {
    const j = (await officer.get(`/api/workflow/jobs/${r.data.job_id}`)).data;
    ok(!JSON.stringify(j).includes('Người Quy Trình'), 'Phiếu quy trình không chứa họ tên công dân');
  }
  ok((await officer.post(`/api/citizen/petitions/${y.data.id}/workflow`, { template: '3B' })).status === 400, 'Không tạo phiếu hai lần');
  ok((await leader.post(`/api/citizen/petitions/${p2}/workflow`, { template: '3A' })).status === 400, 'Không tạo phiếu cho đơn tố cáo');
} else ok(true, 'Bỏ qua quy trình (không có mẫu 3A/3B)');

// ---------------- Tệp đính kèm
let fd = new FormData(); fd.append('files', new Blob(['ban quet don']), 'don-quet.pdf');
r = await officer.call('POST', `/api/citizen/petitions/${p1}/files`, undefined, { form: fd });
ok(r.status === 200 && r.data.length === 1, 'Tải tệp đính kèm đơn', r.data);
const fid = r.data[0].id;
ok((await officer.raw('GET', `/api/files/${fid}`)).status === 200, 'Tải tệp về (người có quyền)');
ok((await other.raw('GET', `/api/files/${fid}`)).status === 403, 'Người ngoài không tải được tệp đơn');
ok((await admin.raw('GET', `/api/files/${fid}`)).status === 403, 'Quản trị không tải được tệp đơn');
fd = new FormData(); fd.append('files', new Blob(['x']), 'a.pdf');
ok((await other.call('POST', `/api/citizen/petitions/${p1}/files`, undefined, { form: fd })).status === 403, 'Người ngoài không đính kèm được');
fd = new FormData(); fd.append('files', new Blob(['bien ban']), 'bien-ban.pdf');
ok((await officer.call('POST', `/api/citizen/receptions/${rec1}/files`, undefined, { form: fd })).status === 200, 'Đính kèm biên bản lượt tiếp');
ok((await other.del(`/api/citizen/files/${fid}`)).status === 403, 'Người ngoài không xóa tệp');
ok((await officer.del(`/api/citizen/files/${fid}`)).status === 200, 'Xóa tệp');

// ---------------- Mẫu văn bản
const defRes = await officer.raw('GET', '/api/citizen/templates/default/accept');
const defBuf = Buffer.from(await defRes.arrayBuffer());
ok(defRes.status === 200 && defBuf.slice(0, 2).toString() === 'PK', 'Tải mẫu .docx gốc');
ok((await officer.get('/api/citizen/templates/default/xx')).status === 404, 'Mẫu gốc loại sai 404');
const vars = (await officer.get('/api/citizen/templates/vars')).data;
ok(vars.length > 30 && vars.some((v) => v.key === 'ma_tra_cuu'), 'Trang liệt kê biến');
fd = new FormData(); fd.append('code', 'accept'); fd.append('file', new Blob([defBuf]), 'mau-thu-ly.docx');
r = await officer.call('POST', '/api/citizen/templates', undefined, { form: fd });
ok(r.status === 200 && r.data.vars.includes('nguoi_dung_don'), 'Tải mẫu Word lên', r.data);
const tplId = r.data.id;
fd = new FormData(); fd.append('code', 'accept'); fd.append('file', new Blob(['khong phai docx']), 'x.txt');
ok((await officer.call('POST', '/api/citizen/templates', undefined, { form: fd })).status === 400, 'Tệp không phải .docx bị từ chối');
fd = new FormData(); fd.append('code', 'accept'); fd.append('file', new Blob([defBuf]), 'm.docx');
ok((await other.call('POST', '/api/citizen/templates', undefined, { form: fd })).status === 403, 'Nhân viên thường không tải mẫu');
const tl = (await officer.get('/api/citizen/templates')).data;
ok(tl.items.length === 1 && tl.items[0].unknown.length === 0, 'Danh sách mẫu, không có biến lạ', tl.items);
const dx = await officer.raw('GET', `/api/citizen/petitions/${p1b}/docx/accept?doc_no=09/TB-BQLDA`);
const dxBuf = Buffer.from(await dx.arrayBuffer());
ok(dx.status === 200 && dxBuf.slice(0, 2).toString() === 'PK', 'Điền mẫu Word cho đơn');
const { docxText } = E.repoRequire(E.repoPath('server/lib/docx-template.js'));
const txt = docxText(dxBuf);
ok(txt.includes(CIT.full_name) && txt.includes('09/TB-BQLDA') && !txt.includes('{{'), 'Văn bản Word đã điền đủ biến', txt.slice(0, 200));
const dx2 = await handler.raw('GET', `/api/citizen/petitions/${p2}/docx/accept`);
const t2 = docxText(Buffer.from(await dx2.arrayBuffer()));
ok(dx2.status === 200 && t2.includes('Được giữ bí mật') && !t2.includes('Tố Giác'), 'Mẫu Word che danh tính người tố cáo');
ok((await officer.get(`/api/citizen/petitions/${p1}/docx/guide`)).status === 404, 'Chưa có mẫu Word: 404');
ok((await other.get(`/api/citizen/petitions/${p1}/docdata/accept`)).status === 403, 'Người ngoài không lập văn bản');
ok((await officer.raw('GET', `/api/citizen/templates/${tplId}/download`)).status === 200, 'Tải mẫu đang dùng');
ok((await officer.del(`/api/citizen/templates/${tplId}`)).status === 200, 'Xóa mẫu Word');

// ---------------- Báo cáo
for (const q of ['period=month', 'period=quarter&n=4', 'period=half&n=2', 'period=year', `period=custom&from=${TODAY}&to=${TODAY}`]) {
  const rp = await officer.get(`/api/citizen/reports?${q}&year=${TODAY.slice(0, 4)}&n=${Number(TODAY.slice(5, 7))}`);
  ok(rp.status === 200 && rp.data.rows.length > 30 && rp.data.byType.length === 4, `Báo cáo ${q}`, rp.data.range);
}
const rpm = (await officer.get(`/api/citizen/reports?period=month&year=${TODAY.slice(0, 4)}&n=${Number(TODAY.slice(5, 7))}`)).data;
ok(rpm.totals.receptions === 4 && rpm.totals.petitions >= 10, 'Số liệu báo cáo tháng', rpm.totals);
const rv = (k) => (rpm.rows.find((x) => x.label === k) || {}).value;
ok(rv('Khiếu nại, tố cáo đúng một phần') === 1 && rv('Khiếu nại, tố cáo sai toàn bộ') === 1, 'Báo cáo: kết quả đúng/sai/đúng một phần');
ok(rv('Khiếu nại lần hai, khiếu nại tiếp') === 1 && rv('Khởi kiện vụ án hành chính') === 1, 'Báo cáo: khiếu nại tiếp, khởi kiện');
ok(!JSON.stringify(rpm).includes(CIT.full_name), 'Báo cáo không có thông tin cá nhân');
ex = await officer.raw('GET', `/api/citizen/reports/export?period=quarter&n=4&year=${TODAY.slice(0, 4)}`);
ok(ex.status === 200 && Buffer.from(await ex.arrayBuffer()).slice(0, 2).toString() === 'PK', 'Xuất Excel báo cáo');
ok((await handler.get('/api/citizen/reports')).status === 403, 'Không có quyền không xem báo cáo');

// ---------------- Cấu hình
ok((await admin.get('/api/citizen/config')).status === 200, 'Quản trị xem cấu hình');
ok((await other.get('/api/citizen/config')).status === 403, 'Nhân viên thường không xem cấu hình');
ok((await officer.put('/api/citizen/config', { types: { kien_nghi: { resolve_days: 0 } } })).status === 400, 'Cấu hình sai bị từ chối');
ok((await officer.put('/api/citizen/config', { authorities: [{ value: 'x', label: 'X' }] })).status === 400, 'Thẩm quyền thiếu "ban" bị từ chối');
r = await officer.put('/api/citizen/config', { types: { kien_nghi: { resolve_days: 20, resolve_unit: 'work' } }, remind_days: 2 });
ok(r.status === 200 && r.data.config.types.kien_nghi.resolve_days === 20, 'Sửa thời hạn kiến nghị: 20 ngày làm việc');
const dk = (await officer.get(`/api/citizen/deadline-preview?category=kien_nghi&from=${TODAY}&accepted=${TODAY}`)).data;
ok(dk.resolve_due === workAdd(TODAY, 20), 'Hạn theo cấu hình mới (ngày làm việc)', dk);
ok((await other.put('/api/citizen/config', { remind_days: 1 })).status === 403, 'Nhân viên thường không sửa cấu hình');

// ---------------- Tra cứu công khai
const anon = client();
ok((await anon.post('/api/public/citizen/lookup', { code: lookup1 })).status === 404, 'Tra cứu: mặc định tắt (404)');
const page = await anon.raw('GET', '/api/public/citizen/');
const ph = await page.text();
ok(page.status === 200 && ph.includes('chưa được mở') && !/<script>/.test(ph), 'Trang tra cứu khi tắt');
ok((await admin.put('/api/citizen/config', { public_lookup: true, lookup_limit: 4, lookup_window_min: 15 })).status === 200, 'Bật tra cứu công khai');
const anon2 = client();
r = await anon2.post('/api/public/citizen/lookup', { code: lookup1.toLowerCase().replace('-', '') });
ok(r.status === 200 && r.data.status && Array.isArray(r.data.steps), 'Tra cứu bằng mã (không phân biệt hoa thường, gạch)', r.data);
const pubTxt = JSON.stringify(r.data);
ok(!pubTxt.includes(CIT.full_name) && !pubTxt.includes('bồi thường') && !pubTxt.includes('DT-') && !('summary' in r.data), 'Kết quả tra cứu chỉ có trạng thái, ngày', r.data);
ok((await anon2.post('/api/public/citizen/lookup', { code: 'AAAAA-BBBBB' })).status === 404, 'Mã sai: 404');
const noHdr = await fetch(`${BASE}/api/public/citizen/lookup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: lookup1 }) });
ok(noHdr.status === 403, 'Thiếu header chống CSRF bị chặn');
await anon2.post('/api/public/citizen/lookup', { code: 'x' });
await anon2.post('/api/public/citizen/lookup', { code: lookup1 });
ok((await anon2.post('/api/public/citizen/lookup', { code: lookup1 })).status === 429, 'Giới hạn tần suất tra cứu (429)');
const js = await anon.raw('GET', '/api/public/citizen/tra-cuu.js');
ok(js.status === 200 && (js.headers.get('content-type') || '').includes('javascript'), 'Tệp mã trang tra cứu');
const page2 = await (await anon.raw('GET', '/api/public/citizen/')).text();
ok(page2.includes('id="ct-lookup"'), 'Trang tra cứu khi bật');
ok((await admin.put('/api/citizen/config', { public_lookup: false })).status === 200, 'Tắt lại tra cứu');

// ---------------- Bàn giao
const prev = await admin.post('/api/admin/handover/preview', { from_user_id: handler.user.id, to_user_id: other.user.id });
const hc = prev.data.results && prev.data.results.find((x) => x.module === 'citizen');
ok(prev.status === 200 && hc && hc.count >= 2, 'Bàn giao (xem trước): đếm đơn đang xử lý', prev.data.results);
const hv = await admin.post('/api/admin/handover', { from_user_id: handler.user.id, to_user_id: other.user.id, modules: ['citizen'] });
ok(hv.status === 200 && hv.data.results[0].count === hc.count, 'Bàn giao thực hiện', hv.data);
pl = (await other.get('/api/citizen/petitions')).data;
ok(pl.total >= 2, 'Người nhận bàn giao thấy đơn được giao', pl.total);

// ---------------- Xóa
ok((await officer.del(`/api/citizen/petitions/${pk[0]}`, {})).status === 400, 'Xóa đơn thiếu lý do bị từ chối');
ok((await leader.del(`/api/citizen/petitions/${pk[0]}`, { reason: 'x' })).status === 403, 'Không có quyền quản lý không xóa đơn');
ok((await officer.del(`/api/citizen/petitions/${pk[0]}`, { reason: 'Vào sổ nhầm' })).status === 200, 'Xóa đơn (mềm)');
ok((await officer.get(`/api/citizen/petitions/${pk[0]}`)).status === 404, 'Đơn đã xóa không còn');
ok((await officer.del(`/api/citizen/receptions/${rec3}`, { reason: 'Nhầm' })).status === 200, 'Xóa lượt tiếp');

// ---------------- Rò rỉ dữ liệu: nhật ký, thông báo, công việc, tìm kiếm toàn cục
const gs = (await officer.get('/api/search?q=Kiểm Thử')).data;
ok(!JSON.stringify(gs).includes('Kiểm Thử'), 'Tìm kiếm toàn cục không có thông tin công dân');
const gs2 = (await officer.get(`/api/search?q=${encodeURIComponent('bồi thường dự án đường ven sông')}`)).data;
ok(!JSON.stringify(gs2).includes('đơn giá đất ở'), 'Tìm kiếm toàn cục không có nội dung đơn');
if (DB_FILE) {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const secrets = [CIT.full_name, CIT.id_number, CIT.address, 'Tố Giác', '079000004321', 'Trưởng Đoàn', 'Kiến Nghị', 'Hẻm Bí Mật', 'Khiếu nại quyết định phê duyệt'];
  const scan = (sql, label) => { const rows = db.prepare(sql).all(); const t = JSON.stringify(rows); const leak = secrets.filter((s) => t.includes(s)); ok(!leak.length, `Không lộ thông tin công dân trong ${label}`, leak); };
  scan(`SELECT summary, data FROM audit_logs`, 'nhật ký hệ thống');
  scan(`SELECT title, body FROM notifications`, 'thông báo');
  scan(`SELECT title, description FROM tasks`, 'công việc');
  try { scan(`SELECT title, data, description FROM wf_jobs`, 'phiếu quy trình'); } catch (_) { /* không có */ }
  try { scan(`SELECT * FROM mail_queue`, 'hàng đợi email'); } catch (_) { /* không có */ }
  db.close();
}

console.log(`\nKết quả API (${MODE}): ${pass} đạt, ${fail} lỗi`);
if (fails.length) console.log(fails.join('\n'));
process.exit(E.report(pass, fail));
