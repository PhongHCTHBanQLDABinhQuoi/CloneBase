// Kiểm thử API module Ký điện tử (đợt 3) — chạy qua tests/contract/run.mjs (BASE, mật khẩu lấy từ môi trường).
// Riêng phần "lượt ký quá hạn (SLA)" phải lùi hạn trực tiếp trong SQLite: chỉ chạy khi có DB_PATH.
import { DatabaseSync } from 'node:sqlite';
import { E, BASE, HAS_DB, Client, ok, section, summary, makePdf, pdfText, sigPng, sha, require, ADMIN_PW } from './lib.mjs';

const dbw = () => new DatabaseSync(E.env.DB_PATH);
const { PDFDocument } = require('pdf-lib');
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// Người thử chọn theo vai trò (không gắn cứng tên đăng nhập): văn thư, giám đốc, nhân viên HCTH, phụ trách HCTH, phụ trách KHTC
const U = await E.personas();
const admin = await new Client('admin').login('admin', ADMIN_PW);
const clerk = await new Client('clerk').login(U.clerk.username);
const director = await new Client('director').login(U.director.username);
const staff = await new Client('staff').login(U.staff.username);
const head = await new Client('head').login(U.mgr.username);
const other = await new Client('other').login(U.mgrKt.username);
const ids = { clerk: clerk.user.id, director: director.user.id, staff: staff.user.id, head: head.user.id, other: other.user.id };
const hcth = U.depts.HCTH;
const mkSig = async (c, kind = 'signature') => (await c.post('/api/esign/signatures', { data_url: await sigPng(`${c.username}-${kind}`), kind, name: kind === 'initial' ? 'Ký nháy' : 'Chữ ký chính', is_default: true })).data;
for (const c of [director, staff, head, clerk, other]) await mkSig(c);
await mkSig(head, 'initial');
const newDoc = async (c, title, signers, extra = {}) => {
  const up = await c.upload(await makePdf(title, 2), `${title}.pdf`);
  return c.post('/api/esign', { file_id: up.data[0].id, title, signers, ...extra });
};
const docOf = async (c, id) => (await c.get(`/api/esign/${id}`)).data;
const fileBytes = async (c, fid) => (await c.get(`/api/files/${fid}`)).data;

// ------------------------------------------------------------------ Meta, nhà cung cấp
section('Danh mục, nhà cung cấp chữ ký');
let r = await staff.get('/api/esign/meta');
ok(r.status === 200 && r.data.roles.number && r.data.slaHours === 24 && r.data.providers.length === 2, 'meta có vai trò cấp số, SLA mặc định 24 giờ, 2 hình thức ký', [r.data.slaHours, r.data.providers]);
ok(r.data.providers.find((p) => p.code === 'ca').configured === false && r.data.providers.find((p) => p.code === 'internal').configured, 'Chữ ký số qua nhà cung cấp: chưa cấu hình (không giả lập)');
ok(r.data.numberUsers.includes(ids.clerk) && !r.data.numberUsers.includes(ids.staff), 'Danh sách văn thư được làm bước cấp số');
r = await newDoc(staff, 'Thu nha cung cap', [ids.head], { provider: 'ca' });
ok(r.status === 400 && /chưa được cấu hình/.test(r.data.error), 'Trình ký bằng nhà cung cấp chưa cấu hình → 400');
r = await newDoc(staff, 'Thu sla sai', [ids.head], { sla_hours: 0.5 });
ok(r.status === 400, 'Thời hạn mỗi lượt không hợp lệ → 400');

// ------------------------------------------------------------------ Bước cấp số của văn thư (số mới theo sổ)
section('Văn thư điền số, ngày ban hành sau khi lãnh đạo ký');
r = await newDoc(staff, 'Quyet dinh trinh ky', [{ user_id: ids.director, role: 'sign' }, { user_id: ids.staff, role: 'number' }]);
ok(r.status === 400 && /văn thư/.test(r.data.error), 'Giao bước cấp số cho người không phải văn thư → 400');
r = await newDoc(staff, 'Quyet dinh trinh ky', [{ user_id: ids.clerk, role: 'number' }]);
ok(r.status === 400, 'Bước cấp số không có người ký trước → 400');
r = await newDoc(staff, 'Quyet dinh trinh ky', [{ user_id: ids.clerk, role: 'number' }, { user_id: ids.director, role: 'sign' }], { sla_hours: 8 });
ok(r.status === 200, 'Trình ký: lãnh đạo ký, văn thư cấp số (đặt sai thứ tự vẫn được đưa về cuối)', r.data);
const dA = r.data.id;
let d = await docOf(staff, dA);
const numS = d.signers.find((s) => s.role === 'number');
ok(d.signers[d.signers.length - 1].role === 'number' && numS.status === 'waiting' && numS.placements.length === 2 && d.sla_hours === 8, 'Bước cấp số là bước cuối, có 2 ô mặc định (Số, Ngày), SLA 8 giờ');
ok(d.signers[0].sla_due_at && d.signers[0].status === 'pending', 'Lượt đang chờ có hạn lượt (SLA)');
r = await clerk.post(`/api/esign/${dA}/number`, { password: clerk.pw, type_code: 'QD', dept_id: hcth });
ok(r.status === 403, 'Văn thư chưa đến lượt (lãnh đạo chưa ký) → 403');
r = await director.post(`/api/esign/${dA}/sign`, { password: director.pw });
ok(r.status === 200 && r.data.status === 'pending', 'Giám đốc ký');
r = await clerk.post(`/api/esign/${dA}/sign`, { password: clerk.pw });
ok(r.status === 400, 'Văn thư không dùng chức năng Ký cho bước cấp số → 400');
r = await clerk.post(`/api/esign/${dA}/number`, { password: 'sai-mat-khau', type_code: 'QD', dept_id: hcth });
ok(r.status === 400 && /Mật khẩu/.test(r.data.error), 'Sai mật khẩu → 400');
r = await clerk.post(`/api/esign/${dA}/number`, { password: clerk.pw });
ok(r.status === 400, 'Không chọn nguồn số → 400');
r = await clerk.post(`/api/esign/${dA}/number`, { password: clerk.pw, type_code: 'QD', dept_id: hcth, issued_date: '2099-01-01' });
ok(r.status === 400, 'Ngày ban hành tương lai → 400');
r = await clerk.post(`/api/esign/${dA}/number`, { password: clerk.pw, type_code: 'QD', dept_id: hcth, issued_date: today });
ok(r.status === 200 && /QĐ-BQLDA-HCTH/.test(r.data.symbol) && r.data.status === 'completed', 'Văn thư cấp số mới theo sổ, điền vào PDF, hồ sơ hoàn thành', r.data);
const symA = r.data.symbol;
d = await docOf(clerk, dA);
ok(d.number_text === symA && d.number_date === today && d.final_file_id, 'Hồ sơ lưu số, ngày ban hành, bản cuối');
let txt = (await pdfText(await fileBytes(clerk, d.final_file_id))).text;
const [y0, m0, d0] = today.split('-').map(Number);
const ntn = `ngày ${String(d0).padStart(2, '0')} tháng ${m0 <= 2 ? String(m0).padStart(2, '0') : m0} năm ${y0}`;
ok(txt.includes(`Số: ${symA}`) && txt.includes(`Bình Quới, ${ntn}`), 'PDF bản cuối có “Số: …” và “Bình Quới, ngày … tháng … năm …”', txt.slice(0, 300));
ok(/Đã điền số, ngày ban hành/.test(txt), 'Trang xác nhận ghi kết quả bước cấp số');
r = await clerk.get(`/api/docs/numbers?scope=all`);
ok(r.data.some((x) => x.symbol === symA && x.status === 'used' && x.source_module === 'esign'), 'Số cấp trong luồng ký được ghi vào sổ giữ số (đã dùng, nguồn ký điện tử)');

// ------------------------------------------------------------------ Bước cấp số với nguồn là văn bản đi
section('Cấp số văn bản đi nguồn trong luồng ký');
let up = await staff.upload(await makePdf('Du thao CV'), 'du-thao-cv.pdf');
const out1 = (await staff.post('/api/docs/outgoing', { type_code: 'CV', dept_id: hcth, summary: 'Công văn trình ký điện tử', sign_mode: 'gd', signer_id: ids.director, file_ids: [up.data[0].id] })).data.id;
await staff.post(`/api/docs/outgoing/${out1}/submit`);
let o = (await staff.get(`/api/docs/outgoing/${out1}`)).data;
if (o.status === 'reviewing') { await head.post(`/api/docs/outgoing/${out1}/review`, {}); }
r = await staff.post('/api/esign', { file_id: up.data[0].id, title: 'Công văn trình ký điện tử', signers: [{ user_id: ids.director, role: 'sign' }, { user_id: ids.clerk, role: 'number', placements: [{ page: 1, x: 0.1, y: 0.1, w: 0.3, h: 0.03 }, { page: 1, x: 0.5, y: 0.1, w: 0.4, h: 0.03 }] }], source_type: 'doc_outgoing', source_id: out1 });
ok(r.status === 200, 'Trình ký điện tử từ tệp của văn bản đi', r.data);
const dB = r.data.id;
await director.post(`/api/esign/${dB}/sign`, { password: director.pw });
r = await clerk.post(`/api/esign/${dB}/number`, { password: clerk.pw, issued_date: today });
ok(r.status === 200 && r.data.status === 'completed', 'Văn thư điền số của văn bản đi', r.data);
o = (await clerk.get(`/api/docs/outgoing/${out1}`)).data;
ok(o.symbol === r.data.symbol && o.issued_date === today && o.status !== 'issued', 'Văn bản đi được cấp số (liên kết cấp số của Văn bản), chưa phát hành', [o.symbol, o.status]);

// ------------------------------------------------------------------ Ký hàng loạt
section('Ký hàng loạt');
const batchIds = [];
for (let i = 1; i <= 3; i++) batchIds.push((await newDoc(head, `Ho so ky hang loat ${i}`, [{ user_id: ids.staff, role: 'sign', placements: [{ page: 2, x: 0.5, y: 0.7, w: 0.3, h: 0.1 }] }])).data.id);
const apprId = (await newDoc(head, 'Ho so xac nhan', [{ user_id: ids.staff, role: 'approve' }])).data.id;
r = await staff.get('/api/esign?box=my_turn');
ok(r.data.items.filter((x) => batchIds.includes(x.id)).length === 3 && r.data.items.every((x) => x.sla_due_at), 'Hộp “Đến lượt tôi ký” có các hồ sơ, kèm hạn lượt');
r = await staff.post('/api/esign/batch-sign', { ids: batchIds, password: 'sai' });
ok(r.status === 400, 'Ký hàng loạt sai mật khẩu → 400');
r = await staff.post('/api/esign/batch-sign', { ids: [], password: staff.pw });
ok(r.status === 400, 'Không chọn hồ sơ → 400');
r = await staff.post('/api/esign/batch-sign', { ids: [...batchIds, apprId, 999999], password: staff.pw });
ok(r.status === 200 && r.data.signed === 3 && r.data.results.filter((x) => !x.ok).length === 2, 'Ký hàng loạt: 3 hồ sơ ký thành công, hồ sơ xác nhận và hồ sơ không tồn tại báo lỗi riêng', r.data);
d = await docOf(head, batchIds[0]);
ok(d.status === 'completed' && d.signers[0].status === 'signed', 'Hồ sơ trong lô hoàn thành');
txt = (await pdfText(await fileBytes(head, d.final_file_id))).text;
ok(txt.includes(`Đã ký: ${U.staff.full_name}`), 'Chữ ký đóng đúng vị trí đã đặt, có dòng “Đã ký: Họ tên”');

// ------------------------------------------------------------------ Mẫu hiển thị chữ ký
section('Mẫu hiển thị chữ ký (toàn hệ thống và cá nhân)');
r = await head.get('/api/esign/appearance');
ok(r.status === 200 && r.data.global.show_image && r.data.sample.includes(`Đã ký: ${U.mgr.full_name}`), 'Đọc mẫu hiển thị, câu mẫu', r.data.sample);
r = await head.put('/api/esign/appearance/me', { show_image: false, show_name: false });
ok(r.status === 400, 'Tắt cả ảnh và họ tên → 400');
r = await head.put('/api/esign/appearance/me', { show_image: false, show_title: false, date_format: 'long', color: 'black' });
ok(r.status === 200 && /lúc \d\d:\d\d ngày/.test(r.data.sample), 'Lưu mẫu cá nhân: không ảnh, định dạng ngày đầy đủ', r.data.sample);
const apDoc = (await newDoc(staff, 'Thu mau hien thi', [{ user_id: ids.head, role: 'sign' }])).data.id;
r = await head.post(`/api/esign/${apDoc}/sign`, { password: head.pw });
ok(r.status === 200, 'Ký với mẫu cá nhân không có ảnh');
d = await docOf(head, apDoc);
txt = (await pdfText(await fileBytes(head, d.final_file_id))).text;
ok(txt.includes(`Đã ký: ${U.mgr.full_name} – lúc `) && /– lúc \d\d:\d\d ngày \d\d tháng \d\d năm \d{4}/.test(txt), 'PDF dùng định dạng ngày đầy đủ, không có chức vụ', txt.slice(0, 200));
r = await staff.put('/api/esign/settings', { sla_hours: 10 });
ok(r.status === 403, 'Nhân viên không sửa thiết lập (403)');
// Yêu cầu có header Authorization được cổng Rust chuyển xuống Node: dùng để xem Node có thấy giá trị vừa ghi.
const nodeSettings = async () => (await (await fetch(BASE + '/api/esign/meta', { headers: { Cookie: admin.cookie, Authorization: 'Basic node' } })).json()).settings;
const before = await nodeSettings(); // Node đọc trước để nạp bộ nhớ đệm
r = await admin.put('/api/esign/settings', { place_name: 'x', font_bold_path: 'khoa-la' });
E.knownIssue(r.status === 400, 'bản Node lờ khóa ngoài danh sách thay vì từ chối', r.status);
r = await admin.put('/api/esign/settings', { base_url: 'ftp://a' });
ok(r.status === 400, 'Địa chỉ hệ thống sai → 400', r.status);
r = await admin.put('/api/esign/settings', { sla_hours: 721 });
ok(r.status === 400, 'Thời hạn ký vượt 720 giờ → 400', r.status);
r = await admin.put('/api/esign/settings', { sla_remind_hours: 73 });
ok(r.status === 400, 'Số giờ nhắc vượt 72 → 400', r.status);
r = await admin.put('/api/esign/settings', { place_name: ' Nơi thử ', base_url: 'https://ky.example.test//', sla_hours: '' });
ok(r.status === 200 && r.data.font && typeof r.data.font.ok === 'boolean', 'Ghi thiết lập, trả tình trạng phông', r.data);
let seen = await nodeSettings();
ok(seen.place_name === 'Nơi thử' && seen.base_url === 'https://ky.example.test' && seen.sla_hours === before.sla_hours, 'Node thấy ngay giá trị mới, trường để trống giữ nguyên', seen);
await admin.put('/api/esign/settings', { place_name: before.place_name, base_url: before.base_url });
r = await admin.put('/api/esign/settings', { appearance: { allow_personal: false, date_format: 'dd/MM/yyyy' } });
ok(r.status === 200, 'Quản trị đặt mẫu chung, không cho chỉnh cá nhân');
r = await head.put('/api/esign/appearance/me', { show_title: true });
ok(r.status === 403, 'Không cho chỉnh mẫu cá nhân khi quản trị khóa (403)');
r = await head.get('/api/esign/appearance');
ok(r.data.effective.date_format === 'dd/MM/yyyy' && r.data.effective.show_image === true, 'Mẫu hiệu lực theo cấu hình chung khi khóa');
r = await admin.put('/api/esign/settings', { appearance: { allow_personal: true } });
r = await head.del('/api/esign/appearance/me');
ok(r.status === 200, 'Dùng lại mẫu chung');

// ------------------------------------------------------------------ Thay thế hồ sơ
section('Hồ sơ ký thay thế');
const dC = (await newDoc(staff, 'Ho so sai can thay', [ids.head, ids.director])).data.id;
const dCd = await docOf(staff, dC);
up = await staff.upload(await makePdf('Ho so moi'), 'moi.pdf');
r = await other.post('/api/esign', { file_id: up.data[0].id, title: 'Thay the', signers: [ids.head], replaces_id: dC });
ok(r.status === 404 || r.status === 403, 'Người không liên quan không thay thế được', r.status);
r = await staff.post('/api/esign', { file_id: up.data[0].id, title: 'Ho so da sua', signers: [ids.head, ids.director], replaces_id: dC });
ok(r.status === 200, 'Tạo hồ sơ thay thế');
const dD = r.data.id;
d = await docOf(staff, dC);
ok(d.status === 'voided' && d.replaced_by && d.replaced_by.id === dD && /thay thế bởi/.test(d.void_reason), 'Hồ sơ cũ bị vô hiệu, có liên kết “được thay thế bởi”', [d.status, d.void_reason]);
d = await docOf(staff, dD);
ok(d.replaces && d.replaces.id === dC && d.perm.replace === true, 'Hồ sơ mới mang nhãn “Thay thế cho”');
r = await staff.get('/api/esign?box=created');
ok(r.data.items.find((x) => x.id === dD).replaces_id === dC, 'Danh sách có cờ hồ sơ thay thế');
up = await staff.upload(await makePdf('Ho so moi 2'), 'moi2.pdf');
r = await staff.post('/api/esign', { file_id: up.data[0].id, title: 'Lan 2', signers: [ids.head], replaces_id: dC });
ok(r.status === 400, 'Hồ sơ đã được thay thế không thay thế lần nữa → 400');
// Thay thế hồ sơ đã hoàn thành → xác minh bản cuối cũ không còn giá trị
const finA = (await docOf(staff, dA)).final_file_id;
const finBytes = await fileBytes(clerk, finA);
up = await staff.upload(await makePdf('QD sua'), 'qd-sua.pdf');
r = await staff.post('/api/esign', { file_id: up.data[0].id, title: 'Quyết định sửa', signers: [ids.director], replaces_id: dA });
ok(r.status === 200, 'Thay thế hồ sơ đã hoàn thành');
r = await staff.req('POST', '/api/esign/verify', { form: new Blob([finBytes], { type: 'application/pdf' }) });
ok(r.status === 200 && r.data.valid === false && /vô hiệu/.test(r.data.message), 'Xác minh bản cuối của hồ sơ đã bị thay thế → không còn giá trị', r.data.message);
r = await staff.req('POST', '/api/esign/verify', { form: new Blob([await fileBytes(head, (await docOf(head, batchIds[1])).final_file_id)], { type: 'application/pdf' }) });
ok(r.data.valid === true, 'Xác minh bản cuối còn hiệu lực → hợp lệ (chức năng cũ giữ nguyên)');

// ------------------------------------------------------------------ SLA, báo cáo
section('SLA ký, nhắc, quá hạn, báo cáo');
r = await admin.put('/api/esign/settings', { work_hours: 'abc' });
ok(r.status === 400, 'Giờ làm việc sai định dạng → 400');
r = await admin.put('/api/esign/settings', { sla_hours: 16, sla_remind_hours: 2, work_hours: '07:30-11:30, 13:00-17:00', place_name: 'Bình Quới' });
ok(r.status === 200, 'Quản trị cấu hình SLA 16 giờ làm việc');
const dS = (await newDoc(staff, 'Kiem tra SLA', [ids.other])).data.id;
d = await docOf(staff, dS);
ok(d.sla_hours === 16 && d.signers[0].sla_due_at > d.created_at, 'Hạn lượt tính theo giờ làm việc', d.signers[0].sla_due_at);
// Lùi hạn lượt ký trong CSDL để tạo lượt quá hạn: cần SQLite (DB_PATH); không có thì bỏ các phép kiểm quá hạn.
if (HAS_DB) {
  const w = dbw();
  w.prepare(`UPDATE esign_signers SET sla_due_at = '2020-01-01 08:00:00' WHERE doc_id = ?`).run(dS);
  w.close();
} else console.log('  (bỏ qua phần lượt ký quá hạn: không có DB_PATH)');
r = await staff.post('/api/esign/sla/run');
ok(r.status === 403, 'Nhân viên không chạy kiểm tra thời hạn (403)');
if (HAS_DB) {
  r = await admin.post('/api/esign/sla/run');
  ok(r.status === 200 && r.data.overdue >= 1, 'Chạy kiểm tra: phát hiện lượt quá hạn', r.data);
  r = await admin.post('/api/esign/sla/run');
  ok(r.data.overdue === 0, 'Không báo quá hạn lặp lại');
  r = await other.get('/api/notifications');
  const notes = Array.isArray(r.data) ? r.data : (r.data.items || []);
  ok(notes.some((n) => n.type === 'esign.sla_overdue'), 'Người ký nhận thông báo quá thời hạn ký');
} else {
  r = await admin.post('/api/esign/sla/run');
  ok(r.status === 200 && typeof r.data.overdue === 'number', 'Chạy kiểm tra thời hạn (quản trị)', r.data);
}
r = await staff.get('/api/esign/report');
ok(r.status === 403, 'Nhân viên không xem báo cáo ký (403)');
r = await director.get(`/api/esign/report?from=${today}&to=${today}`);
ok(r.status === 200 && r.data.people.some((p) => p.user_id === ids.staff && p.signed >= 3) && (!HAS_DB || (r.data.pending_overdue >= 1 && r.data.overdue.some((x) => x.doc_id === dS))), 'Báo cáo: số lượt ký theo người, lượt quá hạn', { people: r.data.people.length, po: r.data.pending_overdue });
ok(r.data.people.every((p) => p.avg_hours === null || typeof p.avg_hours === 'number') && r.data.docs.completed >= 4, 'Báo cáo có thời gian ký trung bình, số hồ sơ theo trạng thái');
r = await director.get(`/api/esign/report?from=${today}&to=${today}&format=xlsx`);
ok(r.status === 200 && String(r.headers.get('content-type')).includes('spreadsheet'), 'Xuất Excel báo cáo ký');
r = await director.get('/api/esign/report?from=2026-12-31&to=2026-01-01');
ok(r.status === 400, 'Khoảng thời gian sai → 400');

// ------------------------------------------------------------------ Biên bản ký
section('Biên bản ký (HTML in, PDF)');
r = await clerk.get(`/api/esign/${dA}/record`);
ok(r.status === 200 && r.data.steps.length === 2 && r.data.steps.every((s) => s.ip) && r.data.versions.length >= 4 && r.data.events.length >= 3, 'Biên bản: các bước, IP, mã băm, nhật ký', { steps: r.data.steps, v: r.data.versions.length });
r = await clerk.get(`/api/esign/${dA}/record.pdf`);
ok(r.status === 200 && String(r.headers.get('content-type')).includes('pdf'), 'Tải biên bản PDF');
const rec = await PDFDocument.load(r.data, { updateMetadata: false });
txt = (await pdfText(r.data)).text;
ok(rec.getPageCount() >= 1 && txt.includes('BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ') && txt.includes(symA) && /[0-9a-f]{64}/.test(txt.replace(/\s+/g, '')), 'Mở lại biên bản bằng pdf-lib, pdf.js: tiếng Việt, số văn bản, SHA-256');
r = await other.get(`/api/esign/${dA}/record`);
ok(r.status === 403, 'Người không liên quan không xem biên bản (403)');

// ------------------------------------------------------------------ Bàn giao
section('Bàn giao người ký đang chờ');
const dH = (await newDoc(head, 'Ho so ban giao', [ids.other, ids.director])).data.id;
const dH2 = (await newDoc(head, 'Ho so ban giao 2', [ids.director, ids.other])).data.id;
r = await admin.post('/api/admin/handover/preview', { from_user_id: ids.other, to_user_id: ids.staff });
const eh = r.status === 200 ? r.data.results.find((x) => x.module === 'esign') : null;
ok(eh && eh.count >= 3, 'Xem trước bàn giao: đếm lượt ký đang chờ, chưa đến lượt', r.data && r.data.results);
r = await admin.post('/api/admin/handover', { from_user_id: ids.other, to_user_id: ids.staff, modules: ['esign'] });
ok(r.status === 200, 'Thực hiện bàn giao module Ký điện tử');
d = await docOf(staff, dH);
ok(d.signers[0].user_id === ids.staff && d.signers[0].status === 'pending' && d.signers[0].delegated_from === ids.other, 'Lượt đang chờ chuyển sang người nhận');
d = await docOf(staff, dH2);
ok(d.signers[1].user_id === ids.staff && d.signers[1].status === 'waiting', 'Lượt chưa đến cũng chuyển');
d = await docOf(staff, dS);
ok(d.signers[0].user_id === ids.staff, 'Hồ sơ SLA cũng được bàn giao');
d = await docOf(head, batchIds[2]);
ok(d.signers[0].user_id === ids.staff && d.signers[0].status === 'signed', 'Lượt đã ký giữ nguyên người ký');

// ------------------------------------------------------------------ Quyền quản trị với hồ sơ của người khác, xác minh theo mã
section('Quản trị không quản hồ sơ ký của người khác; xác minh theo mã không lộ nội dung');
const dP = (await newDoc(staff, 'Ho so quyen quan tri', [ids.head])).data.id;
r = await admin.get(`/api/esign/${dP}`);
ok(r.status === 200 && r.data.perm.watchers === false && r.data.perm.remind === false && r.data.perm.replace === false && r.data.perm.void === true,
  'Quản trị xem được hồ sơ thường nhưng không có quyền sửa người theo dõi, nhắc ký, thay thế (chỉ thu hồi)', r.data && r.data.perm);
r = await admin.put(`/api/esign/${dP}/watchers`, { watchers: [admin.user.id] });
ok(r.status === 403, 'Quản trị không tự thêm mình làm người theo dõi hồ sơ của người khác (403)', r.status);
ok(!(await docOf(staff, dP)).watchers.includes(admin.user.id), 'Danh sách người theo dõi không đổi');
r = await admin.post(`/api/esign/${dP}/remind`);
ok(r.status === 403, 'Quản trị không nhắc ký hồ sơ của người khác (403)', r.status);
up = await admin.upload(await makePdf('Quan tri thay the'), 'qt-thay.pdf');
r = await admin.post('/api/esign', { file_id: up.data[0].id, title: 'Quan tri thay the', signers: [ids.head], replaces_id: dP });
ok(r.status === 403 && (await docOf(staff, dP)).status === 'pending', 'Quản trị không thay thế hồ sơ ký của người khác (403)', r.status);
r = await staff.put(`/api/esign/${dP}/watchers`, { watchers: [ids.clerk] });
ok(r.status === 200 && (await docOf(staff, dP)).watchers.includes(ids.clerk), 'Người trình ký sửa người theo dõi');
d = await docOf(staff, dP);
r = await other.get(`/api/esign/verify/${d.verify_token}`);
ok(r.status === 200 && r.data.can_view === false && r.data.code === d.code && r.data.title === '' && r.data.id === null && r.data.signers.length === 0 && r.data.creator_name === undefined,
  'Xác minh theo mã: người không được xem hồ sơ chỉ nhận mã và trạng thái (không tiêu đề, người trình, người ký)', r.data);
r = await staff.get(`/api/esign/verify/${d.verify_token}`);
ok(r.status === 200 && r.data.can_view === true && r.data.title === d.title && r.data.signers.length === 1 && r.data.creator_name, 'Xác minh theo mã: người được xem nhận đủ thông tin');
r = await admin.post(`/api/esign/${dP}/void`, { reason: 'Quản trị thu hồi hộ' });
ok(r.status === 200 && (await docOf(staff, dP)).status === 'voided', 'Quản trị vẫn thu hồi được hồ sơ (lối thoát, có ghi nhật ký)', r.status);

// ------------------------------------------------------------------ Nguồn là văn bản mật
section('Hồ sơ ký có nguồn là văn bản MẬT: quyền xem toàn bộ không áp dụng');
r = await staff.post('/api/docs/outgoing', { type_code: 'CV', dept_id: hcth, summary: 'Công văn mật trình ký điện tử', sign_mode: 'gd', signer_id: ids.director, secrecy: 'secret' });
const outM = r.data.id;
ok(r.status === 200 && outM, 'Tạo dự thảo văn bản đi mật', r.data);
r = await admin.get(`/api/docs/outgoing/${outM}`);
ok(r.status === 403, 'Quản trị không xem được văn bản đi mật (403)', r.status);
up = await staff.upload(await makePdf('Du thao cong van mat'), 'du-thao-mat.pdf');
r = await staff.post('/api/esign', { file_id: up.data[0].id, title: 'Trình ký công văn mật', signers: [{ user_id: ids.head, role: 'sign' }], source_type: 'doc_outgoing', source_id: outM });
ok(r.status === 200, 'Người soạn vẫn trình ký được từ văn bản đi mật', r.data);
const dM = r.data.id;
d = await docOf(staff, dM);
ok(d.id === dM && d.source && d.source.id === outM, 'Người trình xem được hồ sơ ký nguồn mật');
r = await admin.get(`/api/esign/${dM}`);
ok(r.status === 403, 'Quản trị (quyền *) không xem được hồ sơ ký nguồn mật (403)', r.status);
r = await admin.get(`/api/esign/${dM}/record`);
ok(r.status === 403, 'Quản trị không xem được biên bản ký của hồ sơ nguồn mật (403)', r.status);
r = await admin.get(`/api/files/${d.original_file_id}`);
ok(r.status === 403, 'Quản trị không tải được tệp PDF của hồ sơ nguồn mật (403)', r.status);
r = await admin.get('/api/esign?size=200');
ok(r.status === 200 && !r.data.items.some((x) => x.id === dM), 'Danh sách của quản trị không có hồ sơ nguồn mật');
r = await admin.get(`/api/esign?q=${encodeURIComponent('công văn mật')}`);
ok(r.status === 200 && !r.data.items.some((x) => x.id === dM), 'Tìm trong danh sách cũng không thấy');
r = await admin.get(`/api/esign/by-source?source_type=doc_outgoing&source_id=${outM}`);
ok(r.status === 200 && r.data.length === 0, 'Tra theo nguồn: quản trị nhận danh sách rỗng', r.data);
r = await admin.get(`/api/esign/verify/${d.verify_token}`);
ok(r.status === 200 && r.data.can_view === false && r.data.title === '' && r.data.signers.length === 0, 'Xác minh theo mã: quản trị không nhận tiêu đề, người ký của hồ sơ nguồn mật', r.data);
r = await head.get(`/api/esign/${dM}`);
ok(r.status === 200 && r.data.perm.sign === true, 'Người ký được giao xem và ký được');
r = await staff.get(`/api/esign/by-source?source_type=doc_outgoing&source_id=${outM}`);
ok(r.status === 200 && r.data.length === 1 && r.data[0].id === dM, 'Tra theo nguồn: người trình thấy hồ sơ của mình');
r = await staff.get(`/api/files/${d.original_file_id}`);
ok(r.status === 200, 'Người trình tải được tệp của hồ sơ');
r = await staff.post(`/api/esign/${dM}/void`, { reason: 'Kết thúc kiểm thử nguồn mật' });
ok(r.status === 200, 'Người trình thu hồi hồ sơ nguồn mật');

// ------------------------------------------------------------------ Chức năng cũ
section('Chức năng cũ: từ chối, thu hồi, xác nhận');
const dR = (await newDoc(staff, 'Ho so tu choi', [ids.head])).data.id;
r = await head.post(`/api/esign/${dR}/reject`, { reason: 'Sai số liệu' });
ok(r.status === 200 && (await docOf(staff, dR)).status === 'rejected', 'Từ chối ký');
const dV = (await newDoc(staff, 'Ho so thu hoi', [ids.head])).data.id;
r = await staff.post(`/api/esign/${dV}/void`, { reason: 'Không cần nữa' });
ok(r.status === 200 && (await docOf(staff, dV)).status === 'voided', 'Thu hồi hồ sơ');
r = await staff.post(`/api/esign/${apprId}/approve`, { password: staff.pw });
ok(r.status === 200 && r.data.status === 'completed', 'Xác nhận tài liệu');

// ============ Dòng 590 — KHUNG MÃ QR / NGÀY KÝ ĐẶT Ở VỊ TRÍ TÙY CHỌN ============
// Đo thật: đặt khung QR ở trang 2 góc dưới phải, khung ngày ở trang 1, rồi kiểm BẢN CUỐI.
section('Khung mã QR / ngày ký ở vị trí tùy chọn (dòng 590)');
{
  // CHỈ CỔNG RUST: Node không biết `marks`. Dò bằng chính hành vi — Node nhận hồ sơ có `marks` mà
  // KHÔNG báo lỗi và cũng không đóng khung, nên không thể dò bằng mã trả về; dùng /health như các bộ khác.
  const laRust = await fetch(`${BASE}/health`).then((x) => x.json()).then((x) => 'sqlite' in x).catch(() => false);
  const marks = {
    qr: { page: 2, x: 0.72, y: 0.80, w: 0.18, h: 0.12 },
    date: { page: 1, x: 0.55, y: 0.12, w: 0.35, h: 0.06 },
  };
  let q = laRust ? await newDoc(staff, 'Ho so co khung QR', [ids.head], { marks }) : { status: 0 };
  if (!laRust) {
    ok(true, 'Không phải cổng Rust: bỏ qua phần khung mã QR (Node chưa có tính năng này)');
  } else if (q.status !== 200) {
    ok(false, 'Tạo hồ sơ có khung QR', q.data);
  } else {
    const qid = q.data.id;
    ok(true, 'Tạo hồ sơ có đặt khung mã QR và khung ngày ký');
    const dd = await docOf(staff, qid);
    // `marks` phải ra ĐỐI TƯỢNG, không phải chuỗi JSON: mỗi màn hình tự tháo chuỗi một kiểu là mỗi nơi vẽ khung một chỗ.
    ok(dd.marks && typeof dd.marks === 'object' && dd.marks.qr && dd.marks.qr.page === 2 && dd.marks.date.page === 1,
      'Hồ sơ giữ đúng vị trí khung QR và khung ngày đã đặt (trả về dạng đối tượng)', dd.marks);
    r = await head.post(`/api/esign/${qid}/sign`, { password: head.pw });
    ok(r.status === 200 && r.data.status === 'completed', 'Ký xong hồ sơ có khung QR', r.data);
    const fin = (await docOf(staff, qid)).final_file_id;
    ok(fin > 0, 'Có bản cuối', fin);
    const buf = await fileBytes(staff, fin);
    const pdf = Buffer.isBuffer(buf) ? buf : Buffer.from(typeof buf === 'string' ? buf : []);
    // Mã QR vẽ bằng ô vuông vector ⇒ bản cuối phải NẶNG HƠN hẳn bản không có khung.
    const q2 = await newDoc(staff, 'Ho so khong khung', [ids.head]);
    await head.post(`/api/esign/${q2.data.id}/sign`, { password: head.pw });
    const fin2 = (await docOf(staff, q2.data.id)).final_file_id;
    const buf2 = await fileBytes(staff, fin2);
    const pdf2 = Buffer.isBuffer(buf2) ? buf2 : Buffer.from(typeof buf2 === 'string' ? buf2 : []);
    ok(pdf.length > pdf2.length, 'Bản cuối có khung QR nặng hơn bản không đặt khung (QR thật sự được vẽ vào)', [pdf.length, pdf2.length]);
    // Toạ độ ngoài khổ giấy phải bị chặn ngay lúc tạo.
    ok((await newDoc(staff, 'QR sai toa do', [ids.head], { marks: { qr: { page: 1, x: 1.5, y: 0.1, w: 0.1, h: 0.1 } } })).status === 400, 'Khung QR ngoài khổ giấy: 400');
    ok((await newDoc(staff, 'QR khung be', [ids.head], { marks: { qr: { page: 1, x: 0.1, y: 0.1, w: 0.005, h: 0.005 } } })).status === 400, 'Khung QR bé đến mức không quét được: 400');
    ok((await newDoc(staff, 'QR thieu trang', [ids.head], { marks: { qr: { page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.1 } } })).status === 400, 'Khung QR không nói trang nào: 400');
    // Lưu ý đã ĐO: khi KHÔNG đếm được số trang của tệp (page_count = 0), máy chủ cố ý nới lên 5000 trang
    // nên "trang 99" KHÔNG bị chặn — đó là thiết kế, không phải lỗi; vì vậy không kiểm điều đó ở đây.
    // Ràng buộc đang có: chưa dùng được cùng bước cấp số (cấp số do Node giữ — esign.rs:1630).
    const cs = await newDoc(staff, 'QR kem cap so', [{ user_id: ids.director, role: 'sign' }, { user_id: ids.clerk, role: 'number' }], { marks });
    ok(cs.status === 400 && /cấp số/.test(JSON.stringify(cs.data)), 'Khung QR cùng bước cấp số bị từ chối rõ ràng (chưa hỗ trợ), không âm thầm mất khung', cs.data);
  }
}

const res = summary();
process.exit(res.fail ? 1 : 0);
