// Kiểm thử API module Văn bản (đợt 3) — chạy qua tests/contract/run.mjs (BASE, mật khẩu lấy từ môi trường).
// Riêng phần "thư gửi văn bản có liên kết tải" đọc hàng đợi email trong SQLite: chỉ chạy khi có DB_PATH.
import { DatabaseSync } from 'node:sqlite';
import { E, HAS_DB, Client, ok, section, summary, makePdf, pdfText, PNG_1, require, ADMIN_PW } from './lib.mjs';

const dbr = () => new DatabaseSync(E.env.DB_PATH, { readOnly: true });
const { buildXlsx, readXlsx } = require('./server/lib/xlsx.js');
const { docxText, renderDocx } = require('./server/lib/docx-template.js');
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const Y = Number(today.slice(0, 4));
// Ngày nhập sổ phải thỏa HAI điều cùng lúc: KHÔNG ở tương lai (máy chủ từ chối) và ĐÚNG NĂM
// hiện tại (số đến, số đi đánh theo năm). Ngày duy nhất luôn thỏa cả hai là chính hôm nay —
// gắn cứng tháng 01 thì sang 01/01 là ngày tương lai, mà lùi vài ngày thì rơi sang năm trước.
const dmyNay = () => { const [y, m, d] = today.split('-'); return `${d}/${m}/${y}`; };
const addDays = (n) => { const d = new Date(`${today}T00:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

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

// ------------------------------------------------------------------ Meta
section('Danh mục, quyền');
let r = await clerk.get('/api/docs/meta');
ok(r.status === 200 && r.data.relTypes && r.data.resStatus && r.data.tags.length >= 5 && r.data.perms.setup && r.data.perms.secretOriginal, 'meta có danh mục đợt 3, quyền văn thư', r.data.perms);
r = await admin.get('/api/docs/meta');
ok(r.status === 200 && r.data.perms.secretOriginal === false, 'Quản trị (*) KHÔNG tự có quyền tải bản gốc văn bản mật');
ok(r.data.secretTermYears.confidential === 10 && r.data.secretTermYears.top_secret === 30, 'Thời hạn bảo vệ BMNN mặc định 10/20/30 năm');

// ------------------------------------------------------------------ Nhãn
section('Nhãn');
r = await staff.post('/api/docs/tags', { name: 'Nhãn thử' });
ok(r.status === 403, 'Nhân viên không tạo được nhãn (403)');
r = await clerk.post('/api/docs/tags', { name: 'Văn bản quy phạm', color: 'violet' });
ok(r.status === 200 && r.data.id, 'Văn thư tạo nhãn');
const tagId = r.data.id;
r = await clerk.post('/api/docs/tags', { name: 'Văn bản quy phạm' });
ok(r.status === 409, 'Trùng tên nhãn → 409');
r = await clerk.post('/api/docs/tags', { name: '' });
ok(r.status === 400, 'Thiếu tên nhãn → 400');
r = await clerk.put(`/api/docs/tags/${tagId}`, { color: 'green' });
ok(r.status === 200, 'Sửa nhãn');
const t2 = (await clerk.post('/api/docs/tags', { name: 'Nhãn sẽ xóa' })).data.id;
r = await clerk.del(`/api/docs/tags/${t2}`);
ok(r.status === 200, 'Xóa nhãn');
r = await staff.get('/api/docs/tags');
ok(r.status === 200 && r.data.some((t) => t.id === tagId) && !r.data.some((t) => t.id === t2), 'Danh sách nhãn');

// ------------------------------------------------------------------ Trường tùy chỉnh
section('Trường tùy chỉnh theo loại văn bản');
r = await staff.post('/api/docs/custom-fields', { kind: 'in', label: 'Lĩnh vực', field_type: 'text' });
ok(r.status === 403, 'Nhân viên không tạo được trường (403)');
r = await clerk.post('/api/docs/custom-fields', { kind: 'in', label: 'Lĩnh vực', field_type: 'select', options: ['Đầu tư', 'Bồi thường', 'Tài chính'] });
ok(r.status === 200 && r.data.code, 'Tạo trường chọn cho văn bản đến (mọi loại)', r.data);
const cfIn = r.data.code;
r = await clerk.post('/api/docs/custom-fields', { kind: 'in', type_code: 'QD', label: 'Số tiền phê duyệt', field_type: 'number' });
ok(r.status === 200, 'Tạo trường số chỉ cho Quyết định');
r = await clerk.post('/api/docs/custom-fields', { kind: 'out', label: 'Mã dự án', field_type: 'text', required: true });
ok(r.status === 200, 'Tạo trường bắt buộc cho văn bản đi');
const cfOut = r.data.code;
const cfOutId = r.data.id;
r = await clerk.post('/api/docs/custom-fields', { kind: 'in', label: 'X', field_type: 'select', options: [] });
ok(r.status === 400, 'Danh sách chọn rỗng → 400');
r = await clerk.post('/api/docs/custom-fields', { kind: 'zz', label: 'X', field_type: 'text' });
ok(r.status === 400, 'Sổ không hợp lệ → 400');
r = await staff.get('/api/docs/custom-fields?kind=in&type_code=CV');
ok(r.status === 200 && r.data.length === 1 && r.data[0].code === cfIn, 'Trường theo loại CV chỉ có trường dùng chung');
r = await staff.get('/api/docs/custom-fields?kind=in&type_code=QD');
ok(r.data.length === 2, 'Loại QĐ có thêm trường riêng');

// ------------------------------------------------------------------ Văn bản đến thường: sự kiện, tùy chỉnh, nhãn, tìm nâng cao
section('Văn bản đến: trường tùy chỉnh, nhãn, tìm kiếm nâng cao');
const pdf1 = await makePdf('Van ban den thuong');
let up = await clerk.upload(pdf1, 'vb-den.pdf');
r = await clerk.post('/api/docs/incoming', {
  received_date: today, symbol: '88/UBND-KT', doc_date: today, issuer: 'Ủy ban nhân dân phường Bình Quới', type_code: 'CV',
  summary: 'V/v kiểm tra tiến độ dự án trường học', urgency: 'urgent', secrecy: 'normal', file_ids: [up.data[0].id],
  custom: { [cfIn]: 'Đầu tư' }, tag_ids: [tagId], effective_date: today,
});
ok(r.status === 200 && r.data.id, 'Vào sổ văn bản đến có trường tùy chỉnh, nhãn', r.data);
const in1 = r.data.id;
r = await clerk.post('/api/docs/incoming', { received_date: today, issuer: 'X', summary: 'Y', type_code: 'CV', custom: { [cfIn]: 'Không có' } });
ok(r.status === 400, 'Giá trị ngoài danh sách chọn → 400');
r = await clerk.post('/api/docs/incoming', { received_date: today, issuer: 'X', summary: 'Y', effective_date: today, expiry_date: today });
ok(r.status === 400, 'Ngày hết hiệu lực không sau ngày hiệu lực → 400');
r = await clerk.get(`/api/docs/incoming?tag=${tagId}`);
ok(r.status === 200 && r.data.length === 1 && r.data[0].id === in1 && r.data[0].tags.includes('Văn bản quy phạm'), 'Lọc theo nhãn');
r = await clerk.get(`/api/docs/incoming?cf_${cfIn}=${encodeURIComponent('Đầu tư')}`);
ok(r.data.length === 1 && r.data[0].custom[cfIn] === 'Đầu tư', 'Lọc theo trường tùy chỉnh');
r = await clerk.get(`/api/docs/incoming?issuer=${encodeURIComponent('Bình Quới')}&doc_from=${today}&doc_to=${today}`);
ok(r.data.some((x) => x.id === in1), 'Lọc theo cơ quan ban hành, khoảng ngày văn bản');
r = await clerk.get(`/api/docs/incoming?q=${encodeURIComponent('van ban quy pham')}`);
ok(r.data.some((x) => x.id === in1), 'Tìm toàn văn gồm cả tên nhãn (không dấu)');
r = await clerk.get(`/api/docs/incoming?validity=active`);
ok(r.data.some((x) => x.id === in1 && x.validity === 'active'), 'Lọc còn hiệu lực');
r = await clerk.get('/api/docs/incoming?format=xlsx');
ok(r.status === 200 && String(r.headers.get('content-type')).includes('spreadsheet'), 'Xuất Excel danh sách văn bản đến');
const xs = Buffer.isBuffer(r.data) ? readXlsx(r.data)[0] : { rows: [[]] };
ok(xs.rows[0].includes('Nhãn') && xs.rows[0].includes('Lĩnh vực'), 'Xuất Excel có cột nhãn và trường tùy chỉnh');
r = await clerk.put(`/api/docs/tags-of/in/${in1}`, { tag_ids: [] });
ok(r.status === 200 && r.data.tags.length === 0, 'Gỡ nhãn khỏi văn bản');
r = await staff.put(`/api/docs/tags-of/in/${in1}`, { tag_ids: [tagId] });
ok(r.status === 403 || r.status === 404, 'Nhân viên không liên quan không gắn nhãn được', r.status);
r = await clerk.put(`/api/docs/custom/in/${in1}`, { custom: { [cfIn]: 'Tài chính' } });
ok(r.status === 200 && r.data.custom[cfIn] === 'Tài chính', 'Sửa trường tùy chỉnh');

// ------------------------------------------------------------------ Văn bản mật: chỉ xem, dấu chìm
section('Văn bản mật: chế độ chỉ xem, dấu chìm');
const pdfS = await makePdf('Van ban mat', 2);
up = await clerk.upload(pdfS, 'vb-mat.pdf');
const secretFileId = up.data[0].id;
r = await clerk.post('/api/docs/incoming', {
  received_date: today, symbol: '05/CA-PV', doc_date: today, issuer: 'Công an phường Bình Quới', type_code: 'CV', summary: 'Nội dung mật thử nghiệm',
  urgency: 'flash', secrecy: 'confidential', file_ids: [secretFileId], viewer_ids: [ids.head], leader_id: ids.director, secret_marks: ['recall'],
});
ok(r.status === 200, 'Vào sổ văn bản mật (độ khẩn Hỏa tốc)');
const inS = r.data.id;
r = await clerk.get(`/api/docs/incoming/${inS}`);
const expUntil = `${Y + 10}${today.slice(4)}`;
ok(r.data.secret_until === expUntil && r.data.secret_marks.includes('recall'), 'Thời hạn bảo vệ mặc định +10 năm, dấu Tài liệu thu hồi', [r.data.secret_until, r.data.secret_marks]);
r = await clerk.get(`/api/files?entity=doc_incoming&entity_id=${inS}`);
ok(r.status === 200 && r.data.length === 0, 'Tệp văn bản mật không còn trong thực thể thường');
r = await clerk.get(`/api/files/${secretFileId}`);
ok(r.status === 403, 'Văn thư KHÔNG tải gốc qua API tệp chung (403)');
r = await admin.get(`/api/files/${secretFileId}`);
ok(r.status === 403, 'Quản trị KHÔNG tải gốc qua API tệp chung (403)');
r = await head.get(`/api/docs/secure/in/${inS}/files`);
ok(r.status === 200 && r.data.files.length === 1 && r.data.can_original === false && r.data.font_ok === true, 'Người được chỉ định xem thấy danh sách tệp, không có quyền bản gốc', r.data);
r = await head.get(`/api/docs/secure/file/${secretFileId}`);
ok(r.status === 200 && String(r.headers.get('content-type')).includes('pdf') && String(r.headers.get('content-disposition')).startsWith('inline'), 'Xem bản có dấu chìm (inline)');
const wm = await pdfText(r.data);
ok(wm.pages === 2 && wm.text.includes(U.mgr.username) && wm.text.includes(U.mgr.full_name) && /Văn bản mật/.test(wm.text) && wm.text.includes('IP'), 'Mở lại bằng pdf.js: dấu chìm có họ tên tiếng Việt, tên đăng nhập, IP, nhãn độ mật', wm.text.slice(0, 300));
const { PDFDocument } = require('pdf-lib');
const re = await PDFDocument.load(r.data, { updateMetadata: false });
ok(re.getPageCount() === 2 && /dau chim/.test(re.getProducer() || ''), 'Mở lại bằng pdf-lib: đủ trang, có dấu hiệu tệp dấu chìm');
r = await head.get(`/api/docs/secure/file/${secretFileId}?download=1`);
ok(r.status === 200 && String(r.headers.get('content-disposition')).startsWith('attachment'), 'Tải bản có dấu chìm');
r = await head.get(`/api/docs/secure/file/${secretFileId}/original`);
ok(r.status === 403, 'Người được xem không tải được bản gốc (403)');
r = await clerk.get(`/api/docs/secure/file/${secretFileId}/original`);
ok(r.status === 200 && Buffer.compare(r.data, pdfS) === 0, 'Văn thư (quyền docs.secret.original) tải bản gốc, đúng nội dung');
r = await admin.get(`/api/docs/secure/file/${secretFileId}/original`);
ok(r.status === 403, 'Quản trị không tải được bản gốc văn bản mật');
r = await other.get(`/api/docs/secure/file/${secretFileId}`);
ok(r.status === 403, 'Người không liên quan không xem được (403)');
r = await other.get(`/api/docs/secure/in/${inS}/files`);
ok(r.status === 403, 'Người không liên quan không xem danh sách tệp mật (403)');
up = await clerk.upload(pdfS, 'them.pdf', 'application/pdf', { entity: 'doc_incoming', entity_id: inS });
ok(up.status === 403, 'Không đính kèm vào thực thể thường của văn bản mật (403)');
up = await clerk.upload(PNG_1, 'scan.png', 'image/png', { entity: 'doc_incoming_mat', entity_id: inS });
ok(up.status === 200, 'Đính kèm ảnh scan vào thực thể mật');
r = await director.get(`/api/docs/secure/file/${up.data[0].id}`);
ok(r.status === 200 && (await pdfText(r.data)).text.includes(U.director.username), 'Ảnh scan được chuyển PDF và đóng dấu chìm (lãnh đạo được trình)');
r = await clerk.get(`/api/docs/incoming/${inS}`);
ok(r.data.file_count === undefined || r.data.file_count === 2, 'Đếm tệp gồm tệp mật', r.data.file_count);
r = await clerk.get(`/api/docs/incoming?secrecy=secret`);
ok(r.data.some((x) => x.id === inS) && !r.data.some((x) => x.id === in1), 'Lọc văn bản mật');
// Đổi về thường → tệp trở lại thực thể thường
r = await clerk.put(`/api/docs/incoming/${inS}`, { secrecy: 'normal' });
ok(r.status === 200, 'Hạ độ mật về Thường');
r = await clerk.get(`/api/files?entity=doc_incoming&entity_id=${inS}`);
ok(r.status === 200 && r.data.length === 2, 'Tệp trở lại thực thể thường khi hết mật');
r = await clerk.put(`/api/docs/incoming/${inS}`, { secrecy: 'secret' });
r = await clerk.get(`/api/files?entity=doc_incoming&entity_id=${inS}`);
ok(r.data.length === 0, 'Nâng độ mật lại → tệp chuyển sang thực thể mật');

// ------------------------------------------------------------------ Hiệu lực, liên kết
section('Hiệu lực, liên kết thay thế, sửa đổi, bãi bỏ');
const mkIn = async (summary, extra = {}) => (await clerk.post('/api/docs/incoming', { received_date: today, issuer: 'Ủy ban nhân dân Thành phố', type_code: 'QD', summary, ...extra })).data.id;
const oldIn = await mkIn('Quyết định cũ về định mức', { effective_date: addDays(-30) });
const newIn = await mkIn('Quyết định mới thay thế định mức', { effective_date: today });
r = await clerk.get('/api/docs/links/options?q=' + encodeURIComponent('định mức'));
ok(r.status === 200 && r.data.some((x) => x.kind === 'in' && x.id === oldIn), 'Danh sách chọn văn bản để liên kết');
r = await staff.post(`/api/docs/links/in/${newIn}`, { to_kind: 'in', to_id: oldIn, rel_type: 'replace' });
ok(r.status === 403 || r.status === 404, 'Nhân viên không tạo liên kết (403/404)', r.status);
r = await clerk.post(`/api/docs/links/in/${newIn}`, { to_kind: 'in', to_id: oldIn, rel_type: 'replace' });
ok(r.status === 200 && r.data.expiry_applied === today, 'Văn bản mới thay thế văn bản cũ → áp dụng hết hiệu lực', r.data);
const relId = r.data.id;
r = await clerk.post(`/api/docs/links/in/${newIn}`, { to_kind: 'in', to_id: oldIn, rel_type: 'replace' });
ok(r.status === 409, 'Trùng liên kết → 409');
r = await clerk.post(`/api/docs/links/in/${oldIn}`, { to_kind: 'in', to_id: newIn, rel_type: 'amend' });
ok(r.status === 400, 'Liên kết ngược chiều → 400');
r = await clerk.post(`/api/docs/links/in/${newIn}`, { to_kind: 'in', to_id: newIn, rel_type: 'amend' });
ok(r.status === 400, 'Liên kết với chính nó → 400');
r = await clerk.get(`/api/docs/links/in/${oldIn}`);
ok(r.data.validity === 'expired' && r.data.relations[0].label === 'Bị thay thế bởi' && /Bị thay thế bởi/.test(r.data.validity_note), 'Văn bản cũ tự đánh dấu hết hiệu lực, hiển thị “Bị thay thế bởi”', r.data);
r = await clerk.get(`/api/docs/links/in/${newIn}`);
ok(r.data.validity === 'active' && r.data.relations[0].label === 'Thay thế', 'Văn bản mới hiển thị “Thay thế”');
r = await clerk.get('/api/docs/incoming?validity=active');
ok(!r.data.some((x) => x.id === oldIn) && r.data.some((x) => x.id === newIn), 'Lọc “còn hiệu lực” loại văn bản bị thay thế');
r = await clerk.get('/api/docs/incoming?validity=expired');
ok(r.data.some((x) => x.id === oldIn), 'Lọc “hết hiệu lực”');
r = await clerk.del(`/api/docs/links/in/${newIn}/${relId}`);
ok(r.status === 200, 'Gỡ liên kết');
r = await clerk.get(`/api/docs/links/in/${oldIn}`);
ok(r.data.validity === 'active' && !r.data.expiry_date, 'Gỡ liên kết → khôi phục hiệu lực văn bản cũ');
r = await clerk.post(`/api/docs/links/in/${newIn}`, { to_kind: 'in', to_id: oldIn, rel_type: 'amend', note: 'Sửa Điều 3' });
ok(r.status === 200 && !r.data.expiry_applied, 'Sửa đổi, bổ sung không làm hết hiệu lực');
r = await clerk.put(`/api/docs/links/in/${oldIn}/validity`, { effective_date: addDays(5), expiry_date: addDays(2) });
ok(r.status === 400, 'Ngày hết hiệu lực trước ngày hiệu lực → 400');
r = await clerk.put(`/api/docs/links/in/${oldIn}/validity`, { effective_date: addDays(5) });
ok(r.status === 200 && r.data.validity === 'pending', 'Ngày hiệu lực tương lai → chưa có hiệu lực');
r = await clerk.get('/api/docs/incoming?validity=pending');
ok(r.data.some((x) => x.id === oldIn), 'Lọc “chưa có hiệu lực”');
r = await clerk.get('/api/docs/links/zz/1');
ok(r.status === 404, 'Loại văn bản sai → 404');

// ------------------------------------------------------------------ Giữ số – duyệt cấp số
section('Giữ số, duyệt cấp số, tạo văn bản từ số đã cấp');
r = await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'QD', dept_id: hcth, summary: 'Quyết định thành lập tổ công tác', expected_date: today });
ok(r.status === 200 && r.data.status === 'pending' && !r.data.number, 'Người soạn yêu cầu giữ số (chờ duyệt)', r.data);
const res1 = r.data.id;
r = await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'QD', dept_id: hcth, summary: '' });
ok(r.status === 400, 'Thiếu trích yếu → 400');
r = await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'LUAT', dept_id: hcth, summary: 'x' });
ok(r.status === 400, 'Loại văn bản chỉ dùng cho văn bản đến → 400');
r = await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'QD', dept_id: hcth, summary: 'Cấp ngay', immediate: true });
ok(r.status === 200 && r.data.status === 'pending', 'Nhân viên đặt immediate vẫn chờ văn thư duyệt');
const res2 = r.data.id;
r = await staff.post(`/api/docs/numbers/${res1}/approve`, {});
ok(r.status === 403, 'Nhân viên không duyệt cấp số (403)');
r = await other.get(`/api/docs/numbers/${res1}`);
ok(r.status === 403, 'Người khác không xem yêu cầu giữ số (403)');
r = await clerk.get('/api/docs/numbers/counts');
ok(r.data.pending >= 2, 'Đếm yêu cầu chờ duyệt cho văn thư');
r = await clerk.get('/api/docs/numbers?scope=pending');
ok(r.data.some((x) => x.id === res1 && x.can_decide), 'Văn thư thấy yêu cầu chờ duyệt');
r = await clerk.get(`/api/docs/numbers/${res1}`);
ok(r.data.suggest && r.data.suggest.number >= 1 && r.data.suggest.symbol.includes('/QĐ-BQLDA-HCTH'), 'Gợi ý số kế tiếp và ký hiệu', r.data.suggest);
const sugg = r.data.suggest.number;
r = await clerk.get(`/api/docs/numbers/suggest?kind=out&type_code=QD&dept_id=${hcth}&number=${sugg}`);
ok(r.status === 200 && r.data.check.ok === true, 'Kiểm trùng số gợi ý: chưa dùng');
r = await clerk.post(`/api/docs/numbers/${res1}/approve`, {});
ok(r.status === 200 && r.data.status === 'approved' && r.data.number === sugg, 'Văn thư duyệt cấp số gợi ý', r.data);
const sym1 = r.data.symbol;
r = await clerk.get(`/api/docs/numbers/suggest?kind=out&type_code=QD&dept_id=${hcth}&number=${sugg}`);
ok(r.data.check.ok === false && /giữ/.test(r.data.check.reason), 'Kiểm trùng: số đã giữ', r.data.check);
r = await clerk.post(`/api/docs/numbers/${res2}/approve`, { number: sugg });
ok(r.status === 409, 'Duyệt với số đã dùng → 409 (kiểm trùng)');
r = await clerk.post(`/api/docs/numbers/${res2}/approve`, { number: sugg + 5 });
ok(r.status === 200 && r.data.number === sugg + 5, 'Văn thư chọn số khác gợi ý');
r = await clerk.get(`/api/docs/numbers/suggest?kind=out&type_code=CV&dept_id=${hcth}`);
ok(r.data.number === sugg + 6, 'Số gợi ý tiếp theo vượt qua số đã giữ (dãy chung)', r.data);
r = await clerk.post(`/api/docs/numbers/${res2}/reject`, { reason: 'x' });
ok(r.status === 400, 'Từ chối yêu cầu đã duyệt → 400');
// Tạo văn bản đi từ số đã giữ
const outBase = { type_code: 'QD', dept_id: hcth, summary: 'Quyết định thành lập tổ công tác', sign_mode: 'gd', signer_id: ids.director, custom: { [cfOut]: 'DA-01' } };
r = await staff.post('/api/docs/outgoing', { ...outBase, type_code: 'TB', reservation_id: res1 });
ok(r.status === 400, 'Tạo văn bản sai loại so với số đã giữ → 400');
r = await staff.post('/api/docs/outgoing', { ...outBase, reservation_id: res1, custom: {} });
ok(r.status === 400, 'Thiếu trường tùy chỉnh bắt buộc → 400');
r = await other.post('/api/docs/outgoing', { ...outBase, reservation_id: res1 });
ok(r.status === 403, 'Người khác không dùng số đã giữ của người yêu cầu (403)');
up = await staff.upload(await makePdf('Du thao QD'), 'du-thao.pdf');
r = await staff.post('/api/docs/outgoing', { ...outBase, reservation_id: res1, file_ids: [up.data[0].id], tag_ids: [tagId] });
ok(r.status === 200, 'Tạo văn bản đi từ số đã giữ', r.data);
const outR = r.data.id;
r = await staff.get(`/api/docs/outgoing/${outR}`);
ok(r.data.symbol === sym1 && r.data.reservation_id === res1 && !r.data.issued_date && r.data.perm.remove, 'Văn bản có số giữ trước, chưa có ngày ban hành, xóa được để trả số', r.data.symbol);
r = await staff.get(`/api/docs/numbers/${res1}`);
ok(r.data.status === 'used' && r.data.used && r.data.used.id === outR, 'Yêu cầu giữ số chuyển “Đã dùng”');
r = await staff.post('/api/docs/outgoing', { ...outBase, reservation_id: res1 });
ok(r.status === 400, 'Số đã dùng không dùng lại được → 400');
r = await staff.put(`/api/docs/outgoing/${outR}`, { type_code: 'TB' });
ok(r.status === 400, 'Không đổi loại văn bản đã có số giữ → 400');
r = await staff.del(`/api/docs/outgoing/${outR}`);
ok(r.status === 200, 'Xóa dự thảo dùng số giữ');
r = await staff.get(`/api/docs/numbers/${res1}`);
ok(r.data.status === 'approved' && !r.data.used_id, 'Số được trả lại trạng thái đã cấp, chưa dùng');
r = await staff.post('/api/docs/outgoing', { ...outBase, reservation_id: res1, file_ids: [(await staff.upload(await makePdf('Du thao 2'), 'du-thao-2.pdf')).data[0].id] });
ok(r.status === 200, 'Tạo lại văn bản từ số đã trả');
const outR2 = r.data.id;
r = await staff.post(`/api/docs/outgoing/${outR2}/submit`);
ok(r.status === 200, 'Trình văn bản');
let st = (await staff.get(`/api/docs/outgoing/${outR2}`)).data.status;
if (st === 'reviewing') {
  // WAVE 8.7 (DOC-4): ký nháy là việc đích danh của người ký nháy — quản trị (*) không ký thay, không trả lại thay
  r = await admin.post(`/api/docs/outgoing/${outR2}/review`, {});
  ok(r.status === 403, 'Quản trị (*) KHÔNG ký nháy thay người ký nháy (403)', r.status);
  r = await admin.get(`/api/docs/outgoing/${outR2}`);
  ok(r.status === 200 && r.data.status === 'reviewing' && !r.data.perm.review, 'Quản trị vẫn đọc được văn bản thường nhưng không có quyền ký nháy', r.data.perm);
  r = await head.post(`/api/docs/outgoing/${outR2}/review`, {}); ok(r.status === 200, 'Ký nháy');
}
r = await director.post(`/api/docs/outgoing/${outR2}/sign`, {});
ok(r.status === 200, 'Giám đốc ký');
up = await clerk.upload(await makePdf('Ban da ky'), 'ban-da-ky.pdf');
r = await clerk.post(`/api/docs/outgoing/${outR2}/issue`, { issued_date: today, file_ids: [up.data[0].id] });
ok(r.status === 200 && r.data.symbol === sym1, 'Phát hành giữ nguyên số đã giữ', r.data);
r = await clerk.get(`/api/docs/outgoing/${outR2}`);
ok(r.data.issued_date === today && r.data.status === 'issued', 'Ngày ban hành được ghi khi phát hành', [r.data.issued_date, r.data.status]);
r = await clerk.get(`/api/docs/registers/outgoing?from=${today}&to=${today}`);
ok(r.data.rows.some((x) => x.symbol === sym1) && r.data.rows.some((x) => x.res_id === res2 && /Số giữ trước/.test(x.note)), 'Sổ đăng ký đi có văn bản và dòng “số giữ trước, chưa có văn bản”');
r = await staff.post(`/api/docs/numbers/${res2}/cancel`, { reason: 'Không dùng' });
ok(r.status === 403, 'Người yêu cầu không tự hủy số đã cấp (403)');
r = await clerk.post(`/api/docs/numbers/${res2}/cancel`, { reason: 'Không dùng' });
ok(r.status === 200, 'Văn thư hủy số đã cấp chưa dùng');
const res3 = (await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'CV', dept_id: hcth, summary: 'Huỷ thử' })).data.id;
r = await staff.post(`/api/docs/numbers/${res3}/cancel`, {});
ok(r.status === 200, 'Người yêu cầu hủy yêu cầu đang chờ');
const res4 = (await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'CV', dept_id: hcth, summary: 'Từ chối thử' })).data.id;
r = await clerk.post(`/api/docs/numbers/${res4}/reject`, {});
ok(r.status === 400, 'Từ chối thiếu lý do → 400');
r = await clerk.post(`/api/docs/numbers/${res4}/reject`, { reason: 'Không đủ căn cứ' });
ok(r.status === 200, 'Văn thư từ chối yêu cầu');
// WAVE 8.7 (DOC-5): phiếu giữ số của văn bản MẬT — quyền `*` không mở được; danh sách che trích yếu
const resSec = (await staff.post('/api/docs/numbers', { kind: 'out', type_code: 'CV', dept_id: hcth, summary: 'Trích yếu kín của phiếu giữ số', secrecy: 'confidential' })).data.id;
r = await admin.get(`/api/docs/numbers/${resSec}`);
ok(r.status === 403, 'Quản trị (*) KHÔNG xem được phiếu giữ số của văn bản mật (403)', r.status);
r = await admin.post(`/api/docs/numbers/${resSec}/approve`, {});
ok(r.status === 403, 'Quản trị (*) KHÔNG duyệt được phiếu giữ số của văn bản mật (403)', r.status);
r = await admin.get('/api/docs/numbers?kind=out');
const rowSec = (r.data || []).find((x) => x.id === resSec);
ok(r.status === 200 && rowSec && rowSec.summary === '(Văn bản mật)' && !rowSec.can_decide && !JSON.stringify(r.data).includes('Trích yếu kín'), 'Danh sách giữ số che trích yếu phiếu mật với quản trị', rowSec);
r = await clerk.get(`/api/docs/numbers/${resSec}`);
ok(r.status === 200 && r.data.summary === 'Trích yếu kín của phiếu giữ số' && r.data.can_decide, 'Văn thư có đúng quyền cấp số vẫn xem, duyệt được phiếu mật', r.data);
r = await staff.post(`/api/docs/numbers/${resSec}/cancel`, {});
ok(r.status === 200, 'Người yêu cầu hủy phiếu giữ số mật đang chờ');
// Nội bộ
const meta = (await clerk.get('/api/docs/meta')).data;
const bookTB = meta.books.find((b) => b.code === 'TBNB');
r = await staff.post('/api/docs/numbers', { kind: 'internal', book_id: bookTB.id, type_code: 'QD', dept_id: hcth, summary: 'Sai sổ' });
ok(r.status === 400, 'Loại không thuộc sổ nội bộ → 400');
r = await clerk.post('/api/docs/numbers', { kind: 'internal', book_id: bookTB.id, type_code: 'TB', dept_id: hcth, summary: 'Thông báo lịch họp nội bộ', immediate: true });
ok(r.status === 200 && r.data.status === 'approved' && /TB-BQLDA-HCTH-NB/.test(r.data.symbol), 'Văn thư cấp số nội bộ ngay', r.data);
const resInt = r.data.id;
r = await clerk.post('/api/docs/internal', { book_id: bookTB.id, type_code: 'TB', dept_id: hcth, summary: 'Thông báo lịch họp nội bộ', content: 'Nội dung', recipient_dept_ids: [hcth], reservation_id: resInt });
ok(r.status === 200, 'Tạo văn bản nội bộ từ số đã giữ');
const intR = r.data.id;
r = await clerk.post(`/api/docs/internal/${intR}/issue`, { issued_date: today });
ok(r.status === 200 && r.data.symbol === (await clerk.get(`/api/docs/numbers/${resInt}`)).data.symbol, 'Ban hành văn bản nội bộ giữ số đã giữ', r.data);

// ------------------------------------------------------------------ Liên kết văn bản đi (áp dụng khi ban hành)
section('Liên kết văn bản đi: hiệu lực áp dụng khi ban hành');
const mkOut = async (summary, extra = {}) => {
  const f = (await clerk.upload(await makePdf(summary), 'f.pdf')).data[0].id;
  const id = (await clerk.post('/api/docs/outgoing', { type_code: 'QC', dept_id: hcth, summary, sign_mode: 'gd', signer_id: ids.director, reviewer_id: null, file_ids: [f], custom: { [cfOut]: 'DA-02' }, ...extra })).data.id;
  return id;
};
const issueOut = async (id) => {
  await clerk.post(`/api/docs/outgoing/${id}/submit`);
  const s0 = (await clerk.get(`/api/docs/outgoing/${id}`)).data.status;
  if (s0 === 'reviewing') await head.post(`/api/docs/outgoing/${id}/review`, {});
  await director.post(`/api/docs/outgoing/${id}/sign`, {});
  const f = (await clerk.upload(await makePdf('signed'), 'signed.pdf')).data[0].id;
  return clerk.post(`/api/docs/outgoing/${id}/issue`, { issued_date: today, file_ids: [f] });
};
const oldOut = await mkOut('Quy chế cũ', { effective_date: addDays(-100) });
r = await issueOut(oldOut);
ok(r.status === 200, 'Phát hành quy chế cũ', r.data);
const newOut = await mkOut('Quy chế mới', { effective_date: addDays(10) });
r = await clerk.post(`/api/docs/links/out/${newOut}`, { to_kind: 'out', to_id: oldOut, rel_type: 'replace' });
ok(r.status === 200 && !r.data.expiry_applied, 'Dự thảo thay thế: chưa áp dụng khi chưa ban hành');
r = await issueOut(newOut);
ok(r.status === 200, 'Phát hành quy chế mới');
r = await clerk.get(`/api/docs/links/out/${oldOut}`);
ok(r.data.expiry_date === addDays(10) && r.data.validity === 'active', 'Ban hành văn bản mới → văn bản cũ hết hiệu lực từ ngày văn bản mới có hiệu lực', r.data);
r = await clerk.get(`/api/docs/outgoing?validity=pending`);
ok(r.data.some((x) => x.id === newOut), 'Văn bản mới “chưa có hiệu lực”');

// ------------------------------------------------------------------ Gửi văn bản qua thư điện tử
section('Danh bạ nơi nhận, gửi thư điện tử, liên kết tải có thời hạn');
r = await staff.post('/api/docs/contacts', { name: 'Sở Xây dựng', email: 'sxd@example.test' });
ok(r.status === 403, 'Nhân viên không sửa danh bạ (403)');
r = await clerk.post('/api/docs/contacts', { name: 'Sở Xây dựng', email: 'sai-email' });
ok(r.status === 400, 'Email sai → 400');
r = await clerk.post('/api/docs/contacts', { name: 'Sở Xây dựng Thành phố', email: 'sxd@example.test', group_name: 'Sở, ngành' });
ok(r.status === 200, 'Thêm nơi nhận vào danh bạ');
const c1 = r.data.id;
const c2 = (await clerk.post('/api/docs/contacts', { name: 'Đơn vị chưa có email' })).data.id;
r = await clerk.put(`/api/docs/contacts/${c2}`, { phone: '028 0000 0055' });
ok(r.status === 200, 'Sửa nơi nhận');
r = await clerk.get('/api/docs/contacts?q=' + encodeURIComponent('Sở'));
ok(r.data.some((x) => x.id === c1), 'Tìm danh bạ');
r = await clerk.post(`/api/docs/outgoing/${oldOut}/send`, { contact_ids: [c1] });
ok(r.status === 400 && /SMTP/.test(r.data.error), 'Chưa cấu hình SMTP → 400', r.data);
r = await admin.put('/api/admin/mail', { host: 'smtp.example.test', port: 587, secure: 'starttls', from_addr: 'vanthu@example.test', app_url: E.BASE });
ok(r.status === 200, 'Quản trị cấu hình SMTP (chế độ ghi tệp)');
r = await staff.post(`/api/docs/outgoing/${oldOut}/send`, { contact_ids: [c1] });
ok(r.status === 403 || r.status === 404, 'Nhân viên không gửi được', r.status);
r = await clerk.post(`/api/docs/outgoing/${oldOut}/send`, { contact_ids: [c2] });
ok(r.status === 400, 'Nơi nhận chưa có email → 400');
r = await clerk.post(`/api/docs/outgoing/${oldOut}/send`, { emails: 'abc' });
ok(r.status === 400, 'Email nhập tay sai → 400');
r = await clerk.post(`/api/docs/outgoing/${newOut + 1000}/send`, { contact_ids: [c1] });
ok(r.status === 404, 'Văn bản không tồn tại → 404');
const draftOut = await mkOut('Dự thảo chưa phát hành');
r = await clerk.post(`/api/docs/outgoing/${draftOut}/send`, { contact_ids: [c1] });
ok(r.status === 400, 'Chưa phát hành → 400');
r = await clerk.post(`/api/docs/outgoing/${oldOut}/send`, { contact_ids: [c1], emails: 'ubnd@example.test; SXD@example.test', days: 3, message: 'Kính gửi để biết' });
ok(r.status === 200 && r.data.count === 2, 'Gửi tới 2 nơi nhận (gộp email trùng)', r.data);
r = await clerk.get(`/api/docs/outgoing/${oldOut}/sends`);
ok(r.data.items.length === 2 && r.data.items.every((x) => x.state === 'queued' && !x.token_hash), 'Nhật ký gửi của văn bản (không lộ mã băm)');
// Liên kết tải chỉ có trong nội dung thư (hàng đợi email trong SQLite): cần DB_PATH; không có thì chỉ kiểm thu hồi qua API.
if (HAS_DB) {
  const q = dbr().prepare(`SELECT id, body_text, to_addr FROM email_queue WHERE kind = 'doc_send' ORDER BY id`).all();
  ok(q.length === 2 && q.every((x) => /\/api\/public\/docs\/d\//.test(x.body_text)), 'Thư được xếp hàng đợi có liên kết tải');
  const url = /(http:\/\/\S+\/api\/public\/docs\/d\/[A-Za-z0-9_-]+)/.exec(q[0].body_text)[1];
  let pr = await fetch(url);
  ok(pr.status === 200 && String(pr.headers.get('content-disposition')).includes('attachment'), 'Nơi nhận tải được văn bản bằng liên kết (không đăng nhập)');
  pr = await fetch(url.replace(/d\/[A-Za-z0-9_-]+$/, 'd/khongtontaimabimatnaodau123'));
  ok(pr.status === 404, 'Mã sai → 404');
  r = await clerk.get(`/api/docs/outgoing/${oldOut}/sends`);
  ok(r.data.items.some((x) => x.download_count === 1 && x.state === 'downloaded'), 'Ghi nhận lượt tải');
  const sid = r.data.items.find((x) => x.download_count === 1).id;
  r = await staff.post(`/api/docs/sends/${sid}/revoke`);
  ok(r.status === 403, 'Nhân viên không thu hồi liên kết (403)');
  r = await clerk.post(`/api/docs/sends/${sid}/revoke`);
  ok(r.status === 200, 'Văn thư thu hồi liên kết');
  pr = await fetch(url);
  ok(pr.status === 410, 'Liên kết đã thu hồi → 410');
} else {
  console.log('  (bỏ qua phần tải bằng liên kết trong thư: không có DB_PATH)');
  const sid = r.data.items[0].id;
  r = await staff.post(`/api/docs/sends/${sid}/revoke`);
  ok(r.status === 403, 'Nhân viên không thu hồi liên kết (403)');
  r = await clerk.post(`/api/docs/sends/${sid}/revoke`);
  ok(r.status === 200, 'Văn thư thu hồi liên kết');
}
r = await clerk.get('/api/docs/sends?format=xlsx');
ok(r.status === 200 && String(r.headers.get('content-type')).includes('spreadsheet'), 'Xuất nhật ký gửi Excel');
r = await staff.get('/api/docs/sends');
ok(r.status === 403, 'Nhân viên không xem nhật ký gửi toàn cơ quan (403)');
// Văn bản mật không gửi qua email
const secOut = await mkOut('Văn bản đi mật', { secrecy: 'secret' });
await issueOut(secOut);
r = await clerk.post(`/api/docs/outgoing/${secOut}/send`, { contact_ids: [c1] });
ok(r.status === 400 && /mật/.test(r.data.error), 'Không gửi văn bản mật qua thư điện tử → 400');
r = await clerk.get(`/api/docs/outgoing/${secOut}`);
ok(r.data.status === 'issued' && r.data.series === 'MAT' && r.data.signed_count === 1, 'Văn bản đi mật: dãy số riêng, đếm bản đã ký gồm tệp mật', [r.data.series, r.data.signed_count]);
r = await clerk.del(`/api/docs/contacts/${c2}`);
ok(r.status === 200, 'Xóa nơi nhận');

// ------------------------------------------------------------------ Mẫu in .docx
section('Mẫu in Word (.docx)');
r = await clerk.get('/api/docs/print/templates');
ok(r.status === 200 && r.data.length === 5, 'Danh sách 5 mẫu in');
r = await clerk.get('/api/docs/print/templates/phieu_trinh/default.docx');
ok(r.status === 200 && docxText(r.data).includes('PHIẾU TRÌNH'), 'Tải mẫu mặc định phiếu trình');
const tplDefault = r.data;
r = await clerk.get(`/api/docs/incoming/${in1}/print.docx`);
let tx = docxText(r.data);
ok(r.status === 200 && tx.includes('PHIẾU GIẢI QUYẾT VĂN BẢN ĐẾN') && tx.includes('kiểm tra tiến độ dự án trường học') && tx.includes('Bình Quới, ngày'), 'In phiếu giải quyết văn bản đến (.docx)', tx.slice(0, 200));
r = await clerk.get(`/api/docs/incoming/${inS}/print.docx`);
ok(r.status === 200 && docxText(r.data).includes('(văn bản mật)') && !docxText(r.data).includes('Nội dung mật thử nghiệm'), 'Phiếu của văn bản mật che trích yếu');
r = await other.get(`/api/docs/incoming/${inS}/print.docx`);
ok(r.status === 404, 'Người không có quyền xem không in được (404)');
r = await clerk.get(`/api/docs/outgoing/${outR2}/print.docx`);
tx = docxText(r.data);
ok(r.status === 200 && tx.includes('PHIẾU TRÌNH') && tx.includes(sym1), 'In phiếu trình văn bản đi (.docx)');
// Mã QR tra cứu trên bản in (tuyến riêng của bản Rust; Node in chữ thay ảnh ⇒ tự bỏ qua)
// Khóa đúng hai điều: (1) mẫu mặc định CÓ ô {{ma_qr}}; (2) bản in thật có ảnh PNG kèm khai báo quan hệ.
{
  const dsTpl = await clerk.get('/api/docs/print/templates');
  const coMaQr = (dsTpl.data || []).some((x) => (x.vars || []).includes('ma_qr'));
  if (!coMaQr) {
    console.log('  [bỏ qua] bản này chưa gắn biến ma_qr vào mẫu in');
  } else {
    const pr = await clerk.get(`/api/docs/incoming/${in1}/print.docx`);
    const buf = Buffer.isBuffer(pr.data) ? pr.data : Buffer.from(pr.data);
    const zip = buf.toString('latin1');
    ok(pr.status === 200 && zip.includes('word/media/ma-qr-7f3a.png'), 'Bản in văn bản đến có ảnh mã QR trong tệp', { status: pr.status });
    ok(zip.includes('rIdMaQr7f3a') && /Extension="png"/i.test(zip), 'Ảnh QR được khai báo quan hệ và kiểu nội dung', {});
    // Không dừng ở "có tên tệp ảnh": phải đúng là ảnh PNG thật, đủ lớn. (docx do máy chủ sinh ra
    // lưu KHÔNG NÉN nên ruột ảnh nằm nguyên trong tệp.)
    const at = buf.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    ok(at > 0 && buf.length - at > 300 && buf.includes(Buffer.from('IEND')), 'Ruột ảnh QR là PNG thật (có chữ ký PNG và khối IEND)', { at, con_lai: buf.length - at });
    ok(!docxText(buf).includes('QRCODEMARK7F3A'), 'Không còn dấu đánh chỗ đặt QR trong phần chữ', {});
    const pr2 = await clerk.get(`/api/docs/outgoing/${outR2}/print.docx`);
    const z2 = (Buffer.isBuffer(pr2.data) ? pr2.data : Buffer.from(pr2.data)).toString('latin1');
    ok(pr2.status === 200 && z2.includes('word/media/ma-qr-7f3a.png'), 'Bản in văn bản đi cũng có ảnh mã QR', { status: pr2.status });
    // Sổ đăng ký KHÔNG có QR: một quyển sổ không có mục nào để tra.
    const so = await clerk.get(`/api/docs/registers/incoming/print.docx?from=${today}&to=${today}`);
    const z3 = (Buffer.isBuffer(so.data) ? so.data : Buffer.from(so.data)).toString('latin1');
    ok(so.status === 200 && !z3.includes('ma-qr-7f3a.png'), 'Sổ đăng ký không chèn mã QR', { status: so.status });
  }
}
r = await clerk.get(`/api/docs/registers/incoming/print.docx?from=${today}&to=${today}`);
tx = docxText(r.data);
ok(r.status === 200 && tx.includes('SỔ ĐĂNG KÝ VĂN BẢN ĐẾN') && tx.includes('88/UBND-KT'), 'In sổ đăng ký văn bản đến (.docx) có dòng lặp');
r = await clerk.get(`/api/docs/registers/outgoing/print.docx?from=${today}&to=${today}`);
ok(r.status === 200 && docxText(r.data).includes(sym1), 'In sổ đăng ký văn bản đi (.docx)');
r = await clerk.get(`/api/docs/registers/internal/print.docx?from=${today}&to=${today}`);
ok(r.status === 200 && docxText(r.data).includes('SỔ ĐĂNG KÝ VĂN BẢN NỘI BỘ'), 'In sổ đăng ký văn bản nội bộ (.docx)');
r = await staff.get(`/api/docs/registers/incoming/print.docx`);
ok(r.status === 403, 'Nhân viên không in sổ (403)');
// Mẫu riêng
const custom = renderDocx(tplDefault, {}); // mẫu đã điền rỗng → không còn biến
up = await clerk.upload(custom, 'mau-rong.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
r = await clerk.post('/api/docs/print/templates/phieu_trinh', { file_id: up.data[0].id });
ok(r.status === 400, 'Mẫu không có biến → 400');
up = await clerk.upload(tplDefault, 'mau-rieng.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
r = await staff.post('/api/docs/print/templates/phieu_trinh', { file_id: up.data[0].id });
ok(r.status === 403, 'Nhân viên không thay mẫu (403)');
r = await clerk.post('/api/docs/print/templates/phieu_trinh', { file_id: up.data[0].id });
ok(r.status === 200 && r.data.placeholders.includes('trich_yeu'), 'Văn thư thay mẫu riêng');
up = await clerk.upload(Buffer.from('abc'), 'sai.txt', 'text/plain');
r = await clerk.post('/api/docs/print/templates/phieu_trinh', { file_id: up.data[0].id });
ok(r.status === 400, 'Tệp không phải .docx → 400');
r = await clerk.get('/api/docs/print/templates');
ok(r.data.find((t) => t.key === 'phieu_trinh').custom, 'Mẫu phiếu trình đang dùng mẫu riêng');
r = await clerk.get('/api/docs/print/templates/phieu_trinh/current.docx');
ok(r.status === 200, 'Tải mẫu đang dùng');
r = await clerk.del('/api/docs/print/templates/phieu_trinh');
ok(r.status === 200, 'Dùng lại mẫu mặc định');
r = await clerk.get('/api/docs/print/templates/zzz/default.docx');
ok(r.status === 404, 'Mẫu không tồn tại → 404');

// ------------------------------------------------------------------ Nhập từ Excel
section('Nhập văn bản hàng loạt từ Excel');
r = await clerk.get('/api/docs/import/template.xlsx?kind=in');
ok(r.status === 200 && readXlsx(r.data)[0].rows[0].includes('Cơ quan ban hành'), 'Tải mẫu nhập văn bản đến');
const inRows = [
  { a: '', b: dmyNay(), c: '01/BXD', d: dmyNay(), e: 'Bộ Xây dựng', f: 'Thông tư', g: 'Hướng dẫn quản lý chi phí', h: 'Thường', i: 'Thường', j: 3, k: 'Lưu' },
  { a: '', b: dmyNay(), c: '02/BXD', d: dmyNay(), e: 'Bộ Xây dựng', f: 'Công văn', g: 'Về việc báo cáo', h: 'Khẩn', i: 'Thường', j: 1, k: 'Đã xử lý' },
  { a: '', b: dmyNay(), c: '02/BXD', d: dmyNay(), e: 'Bộ Xây dựng', f: 'Công văn', g: 'Về việc báo cáo (trùng)', h: 'Thường', i: 'Thường', j: 1, k: '' },
  { a: '', b: `31/02/${Y}`, c: '03/BXD', d: '', e: '', f: 'Công văn', g: '', h: 'Rất khẩn', i: '', j: '', k: '' },
  { a: '1', b: dmyNay(), c: '04/BXD', d: '', e: 'Sở Tài chính', f: 'Công văn', g: 'Trùng số đến', h: '', i: '', j: '', k: '' },
];
const inX = buildXlsx([{ name: 'VB den', columns: [['Số đến', 'a'], ['Ngày đến', 'b'], ['Số, ký hiệu', 'c'], ['Ngày văn bản', 'd'], ['Cơ quan ban hành', 'e'], ['Loại văn bản', 'f'], ['Trích yếu', 'g'], ['Độ khẩn', 'h'], ['Độ mật', 'i'], ['Số trang', 'j'], ['Tình trạng', 'k']].map(([label, key]) => ({ label, key })), rows: inRows }]);
up = await clerk.upload(inX, 'nhap-den.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
const xId = up.data[0].id;
r = await staff.post('/api/docs/import/preview', { kind: 'in', file_id: xId });
ok(r.status === 403, 'Nhân viên không nhập được (403)');
r = await clerk.post('/api/docs/import/preview', { kind: 'in', file_id: xId });
ok(r.status === 200 && r.data.total === 5 && r.data.ok === 3 && r.data.errors === 2 && r.data.duplicates >= 2, 'Xem trước: 5 dòng, 2 lỗi, phát hiện trùng', { total: r.data.total, ok: r.data.ok, err: r.data.errors, dup: r.data.duplicates, rows: r.data.rows.map((x) => [x.row, x.errors, x.warnings]) });
ok(r.data.rows[3].errors.some((e) => /Ngày đến/.test(e)) && r.data.rows[3].errors.some((e) => /Độ khẩn/.test(e)), 'Báo lỗi ngày sai, độ khẩn sai');
ok(r.data.rows[4].errors.some((e) => /Trùng số đến/.test(e)), 'Báo trùng số đến đã có trong sổ');
ok(r.data.rows[2].warnings.some((e) => /Trùng văn bản ở dòng/.test(e)), 'Báo trùng trong tệp');
r = await clerk.post('/api/docs/import/commit', { kind: 'in', file_id: xId });
ok(r.status === 200 && r.data.created === 2 && r.data.skipped === 3, 'Ghi: tạo 2, bỏ qua 3 (lỗi, nghi trùng)', r.data);
r = await clerk.post('/api/docs/import/commit', { kind: 'in', file_id: xId });
ok(r.status === 404, 'Tệp đã nhập không dùng lại (404)');
r = await clerk.get(`/api/docs/incoming?q=${encodeURIComponent('quan ly chi phi')}&year=`);
ok(r.data.some((x) => x.symbol === '01/BXD' && x.status === 'archived' && x.type_code === 'TT'), 'Văn bản nhập vào sổ, trạng thái Lưu, nhận đúng loại');
const outX = buildXlsx([{ name: 'VB di', columns: [['Số, ký hiệu', 'a'], ['Ngày ban hành', 'b'], ['Loại văn bản', 'c'], ['Trích yếu', 'd'], ['Phòng soạn thảo', 'e'], ['Người ký', 'f'], ['Nơi nhận', 'g'], ['Số bản', 'h']].map(([label, key]) => ({ label, key })), rows: [
  { a: `500/QĐ-BQLDA`, b: dmyNay(), c: 'Quyết định', d: 'QĐ cũ chuyển đổi', e: 'HCTH', f: U.director.full_name, g: 'Như trên', h: 3 },
  { a: sym1, b: dmyNay(), c: 'Quyết định', d: 'Trùng ký hiệu', e: 'HCTH', f: '', g: '', h: '' },
  { a: 'ABC', b: dmyNay(), c: 'Công văn', d: 'Ký hiệu sai', e: 'Phòng không có', f: 'Người lạ', g: '', h: '' },
] }]);
up = await clerk.upload(outX, 'nhap-di.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
r = await clerk.post('/api/docs/import/preview', { kind: 'out', file_id: up.data[0].id });
ok(r.status === 200 && r.data.ok === 1 && r.data.errors === 2, 'Xem trước văn bản đi: 1 hợp lệ, 2 lỗi (trùng ký hiệu, ký hiệu sai)', r.data.rows && r.data.rows.map((x) => x.errors));
r = await clerk.post('/api/docs/import/commit', { kind: 'out', file_id: up.data[0].id });
ok(r.status === 200 && r.data.created === 1, 'Nhập 1 văn bản đi cũ');
r = await clerk.get(`/api/docs/numbers/suggest?kind=out&type_code=QD&dept_id=${hcth}`);
ok(r.data.number === 501, 'Dãy số tiếp tục sau số đã nhập (501)', r.data);
r = await clerk.post('/api/docs/import/preview', { kind: 'in', file_id: 999999 });
ok(r.status === 404, 'Tệp không tồn tại → 404');

// ------------------------------------------------------------------ Bàn giao (qua trang quản trị của nhóm Nền tảng)
section('Bàn giao công việc');
const inH = await mkIn('Văn bản giao xử lý để bàn giao');
await clerk.post(`/api/docs/incoming/${inH}/submit`, { leader_id: ids.director });
r = await director.post(`/api/docs/incoming/${inH}/direct`, { direction: 'Giao xử lý', mode: 'assign', main_user_id: ids.staff, due_date: addDays(5) });
ok(r.status === 200, 'Giao nhân viên chủ trì xử lý');
const drH = (await staff.post('/api/docs/outgoing', { type_code: 'CV', dept_id: hcth, summary: 'Dự thảo bàn giao', sign_mode: 'gd', signer_id: ids.director, custom: { [cfOut]: 'X' } })).data.id;
r = await admin.post('/api/admin/handover/preview', { from_user_id: ids.staff, to_user_id: ids.head });
const dh = r.status === 200 ? r.data.results.find((x) => x.module === 'docs') : null;
ok(dh && dh.count >= 2, 'Xem trước bàn giao: module Văn bản đếm mục đang mở', r.data);
r = await admin.post('/api/admin/handover', { from_user_id: ids.staff, to_user_id: ids.head, modules: ['docs'] });
ok(r.status === 200, 'Thực hiện bàn giao (module Văn bản)', r.data);
r = await head.get(`/api/docs/incoming/${inH}`);
ok(r.status === 200 && r.data.main_user_id === ids.head, 'Văn bản đến đang xử lý chuyển chủ trì sang người nhận');
r = await head.get(`/api/docs/outgoing/${drH}`);
ok(r.status === 200 && r.data.drafter_id === ids.head, 'Dự thảo chuyển người soạn');

// ------------------------------------------------------------------ Dọn: xóa trường
r = await clerk.del(`/api/docs/custom-fields/${cfOutId}`);
ok(r.status === 200, 'Xóa trường tùy chỉnh (dữ liệu cũ giữ nguyên)');
r = await clerk.get(`/api/docs/custom-fields?kind=out`);
ok(!r.data.some((f) => f.id === cfOutId), 'Trường đã xóa không còn trong danh sách');

const res = summary();
process.exit(res.fail ? 1 : 0);
