// Kiểm thử API: Lịch họp (chương trình, chuẩn bị, ghi chú, biểu quyết, kết luận, khách mời, in, mẫu Word, thống kê) và Đặt lịch (lặp lại, nhiều tài nguyên, quy định, đổi tài nguyên, nhận/trả, nhiên liệu)
import { Client, makeTally, otherDeptUser, E } from './client.mjs';
const { createZip } = E.repoRequire(E.repoPath('server/lib/zip.js'));
const { docxText } = E.repoRequire(E.repoPath('server/lib/docx-template.js'));
const t = makeTally();
const isX = (r) => String(r.headers.get('content-type') || '').includes('spreadsheetml');
const pad = (n) => String(n).padStart(2, '0');
const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const U = await E.personas();
const admin = await new Client('admin').login('admin', E.env.ADMIN_PW);
await new Client('dir').login(U.director.username);
const hr = await new Client('hr').login(U.hr.username);
const mgr = await new Client('mgr').login(U.mgr.username);
const staff = await new Client('staff').login(U.staff.username);
const staff2 = await new Client('staff2').login(U.staff2.username);
const clerk = await new Client('clerk').login(U.clerk.username);
// Nhân sự phòng khác (KHTC, tạo mới — tên giả)
const ou = await otherDeptUser(admin, U);
const other = ou.client;
const ids = { staff: U.staff.id, staff2: U.staff2.id, mgr: U.mgr.id, hr: U.hr.id, dir: U.director.id, clerk: U.clerk.id, other: ou.id };
const D = day(9);

// ================= LỊCH HỌP
let r = await staff.post('/meetings', { title: 'Họp triển khai thử', kind: 'topic', start_at: `${D} 09:00`, end_at: `${D} 10:30`, room_id: 2, chair_id: ids.mgr, secretary_id: ids.staff, member_ids: [ids.staff2, ids.hr] });
t.status(r, 200, 'tạo cuộc họp');
const mid = r.data.id;
r = await staff.get(`/meetings/${mid}`); t.ok(r.status === 200 && r.data.conclusion && r.data.perm.agenda, 'chi tiết có phần mở rộng', r.data.perm);
// Chương trình
r = await staff2.post(`/meetings/${mid}/agenda`, { title: 'X' }); t.status(r, 403, 'thành viên không thêm chương trình');
r = await staff.post(`/meetings/${mid}/agenda`, { title: '' }); t.status(r, 400, 'nội dung bắt buộc');
r = await staff.post(`/meetings/${mid}/agenda`, { title: 'Báo cáo tiến độ', presenter_id: ids.staff2, duration_min: 30 }); t.status(r, 200, 'thêm mục 1'); const a1 = r.data.id;
r = await staff.post(`/meetings/${mid}/agenda`, { title: 'Thảo luận', presenter_text: 'Đơn vị tư vấn', duration_min: 40 }); const a2 = r.data.id;
r = await staff.put(`/meetings/agenda/${a1}`, { duration_min: 25 }); t.status(r, 200, 'sửa mục');
r = await staff.post(`/meetings/${mid}/agenda/reorder`, { ids: [a2, a1] }); t.status(r, 200, 'đổi thứ tự');
r = await staff.get(`/meetings/${mid}`); t.ok(r.data.agenda[0].id === a2 && r.data.agenda_minutes === 65, 'thứ tự, tổng thời lượng', r.data.agenda);
// Chuẩn bị
r = await staff.post(`/meetings/${mid}/prep`, { user_id: ids.other, content: 'Chuẩn bị số liệu tài chính', due_at: `${day(8)} 16:00`, agenda_item_id: a1 }); t.status(r, 200, 'giao chuẩn bị (người ngoài thành phần)'); const p1 = r.data.id;
r = await other.get(`/meetings/${mid}`); t.ok(r.status === 200 && r.data.prep.find((x) => x.id === p1).can_done, 'người được giao xem được, nút xác nhận');
r = await staff2.post(`/meetings/prep/${p1}/done`, {}); t.status(r, 403, 'người khác không xác nhận');
r = await other.post(`/meetings/prep/${p1}/done`, { note: 'Đã gửi số liệu' }); t.status(r, 200, 'xác nhận đã chuẩn bị');
r = await other.post(`/meetings/prep/${p1}/done`, {}); t.status(r, 400, 'xác nhận lặp');
r = await other.post(`/meetings/prep/${p1}/undo`); t.status(r, 200, 'bỏ xác nhận');
r = await staff.put(`/meetings/prep/${p1}`, { content: 'Chuẩn bị số liệu tài chính quý IV' }); t.status(r, 200, 'sửa yêu cầu');
r = await staff.post(`/meetings/${mid}/prep`, { user_id: ids.staff2, content: 'Tạm' }); const p2 = r.data.id;
r = await staff.del(`/meetings/prep/${p2}`); t.status(r, 200, 'xóa yêu cầu');
// Ghi chú
r = await staff2.put(`/meetings/${mid}/my-note`, { body: 'Ghi chú riêng của thành viên' }); t.status(r, 200, 'lưu ghi chú riêng');
r = await staff2.get(`/meetings/${mid}`); t.ok(r.data.my_note && r.data.my_note.body === 'Ghi chú riêng của thành viên', 'đọc ghi chú riêng');
r = await staff.get(`/meetings/${mid}`); t.ok(!r.data.my_note, 'người khác không thấy ghi chú riêng');
r = await staff2.post(`/meetings/${mid}/notes`, { body: 'Ghi chú chung 1' }); t.status(r, 200, 'thêm ghi chú chung'); const n1 = r.data.id;
r = await hr.put(`/meetings/notes/${n1}`, { body: 'sửa' }); t.status(r, 403, 'thành viên khác không sửa');
r = await staff.put(`/meetings/notes/${n1}`, { body: 'Người tổ chức sửa' }); t.status(r, 200, 'người tổ chức sửa');
r = await clerk.post(`/meetings/${mid}/notes`, { body: 'x' }); t.ok(r.status === 403, 'ngoài thành phần không ghi chú chung', r.status);
// Biểu quyết
r = await staff.post(`/meetings/${mid}/polls`, { question: 'Thông qua phương án?', options: ['Đồng ý'] }); t.status(r, 400, 'cần ≥ 2 phương án');
r = await staff2.post(`/meetings/${mid}/polls`, { question: 'x', options: ['a', 'b'] }); t.status(r, 403, 'thành viên không tạo biểu quyết');
r = await staff.post(`/meetings/${mid}/polls`, { question: 'Thông qua phương án?', options: ['Đồng ý', 'Không đồng ý'], secret: true }); const pl1 = r.data.id;
r = await staff.post(`/meetings/${mid}/polls`, { question: 'Chọn thời điểm', options: ['Tuần 1', 'Tuần 2', 'Tuần 3'], multi: true }); const pl2 = r.data.id;
r = await staff2.get(`/meetings/${mid}`); let pv = r.data.polls.find((x) => x.id === pl1); t.ok(pv.can_vote && pv.results === null, 'chưa bỏ phiếu thì chưa thấy kết quả', pv);
r = await clerk.post(`/meetings/polls/${pl1}/vote`, { choices: [0] }); t.ok(r.status === 403, 'người không tham dự không bỏ phiếu', r.status);
r = await staff2.post(`/meetings/polls/${pl1}/vote`, { choices: [0, 1] }); t.status(r, 400, 'chỉ 1 phương án');
r = await staff2.post(`/meetings/polls/${pl1}/vote`, { choices: [0] }); t.status(r, 200, 'bỏ phiếu kín');
r = await staff2.post(`/meetings/polls/${pl1}/vote`, { choices: [1] }); t.status(r, 400, 'phiếu kín không sửa');
r = await hr.post(`/meetings/polls/${pl1}/vote`, { choices: [1] }); t.status(r, 200, 'hr bỏ phiếu kín');
r = await staff.get(`/meetings/${mid}`); pv = r.data.polls.find((x) => x.id === pl1); t.ok(pv.results[0] === 1 && pv.results[1] === 1 && pv.by_option === null, 'kết quả kín không lộ người chọn', pv);
r = await staff2.post(`/meetings/polls/${pl2}/vote`, { choices: [0, 2] }); t.status(r, 200, 'bỏ phiếu công khai nhiều lựa chọn');
r = await staff2.post(`/meetings/polls/${pl2}/vote`, { choices: [1] }); t.status(r, 200, 'sửa phiếu công khai');
r = await staff.get(`/meetings/${mid}`); pv = r.data.polls.find((x) => x.id === pl2); t.ok(pv.by_option[1].length === 1 && pv.results[0] === 0, 'công khai thấy người chọn', pv);
r = await staff.post(`/meetings/polls/${pl1}/close`); t.status(r, 200, 'kết thúc biểu quyết');
r = await hr.post(`/meetings/polls/${pl1}/vote`, { choices: [0] }); t.status(r, 400, 'đã kết thúc không bỏ phiếu');
r = await staff.del(`/meetings/polls/${pl1}`); t.status(r, 400, 'đã có phiếu không xóa');
r = await staff.req('GET', `/meetings/polls/${pl1}/export`, undefined, { raw: true }); t.ok(isX(r), 'xuất kết quả biểu quyết');
r = await staff.post(`/meetings/polls/${pl1}/reopen`); t.status(r, 200, 'mở lại biểu quyết');
// Kết luận
r = await staff.post(`/meetings/${mid}/conclusion/submit`); t.status(r, 400, 'chưa có kết luận để trình');
r = await staff.post(`/meetings/${mid}/conclusions`, { content: 'Giao phòng HCTH hoàn thiện hồ sơ', assignee_id: ids.staff2, due_date: day(20), assign: true }); t.status(r, 200, 'thêm kết luận');
r = await staff.put(`/meetings/${mid}/conclusion/settings`, { visibility: 'restricted', recipients: [ids.clerk], notice_no: '15', signer_mode: 'tl' }); t.status(r, 200, 'thiết lập kết luận');
r = await staff2.put(`/meetings/${mid}/conclusion/settings`, { visibility: 'viewers' }); t.status(r, 403, 'thành viên không thiết lập');
r = await hr.get(`/meetings/${mid}`); t.ok(r.data.conclusion_visible === false && r.data.conclusions.length === 0, 'thành viên không xem kết luận hạn chế', r.data.conclusion_visible);
r = await clerk.get(`/meetings/${mid}`); t.ok(r.status === 403 || (r.data.conclusion_visible === true), 'người liên quan', r.status);
r = await staff.post(`/meetings/${mid}/conclusion/submit`); t.status(r, 200, 'thư ký trình chủ trì');
r = await staff.post(`/meetings/${mid}/conclusion/approve`); t.status(r, 403, 'thư ký không phê duyệt');
r = await mgr.post(`/meetings/${mid}/conclusion/return`, {}); t.status(r, 400, 'trả lại phải có ý kiến');
r = await mgr.post(`/meetings/${mid}/conclusion/return`, { note: 'Bổ sung thời hạn' }); t.status(r, 200, 'chủ trì trả lại');
r = await staff.post(`/meetings/${mid}/conclusion/submit`); t.status(r, 200, 'trình lại');
r = await staff.post(`/meetings/${mid}/conclusion/send`); t.status(r, 400, 'chưa duyệt không gửi');
r = await mgr.post(`/meetings/${mid}/conclusion/approve`, { note: 'Đồng ý' }); t.status(r, 200, 'chủ trì phê duyệt');
r = await staff.post(`/meetings/${mid}/conclusion/send`, { include_members: true, recipients: [ids.other] }); t.ok(r.status === 200 && r.data.sent >= 4, 'gửi thông báo kết luận', r.data);
r = await staff.post(`/meetings/${mid}/conclusion/send`, { email_guests: true }); t.status(r, 400, 'chưa cấu hình SMTP không gửi thư khách');
r = await other.get(`/meetings/${mid}/print-data?doc=notice`); t.ok(r.status === 200 && r.data.title === 'THÔNG BÁO' && r.data.number.includes('15/TB-BQLDA'), 'người liên quan in thông báo kết luận', r.data.number);
r = await hr.get(`/meetings/${mid}/print-data?doc=notice`); t.status(r, 403, 'thành viên không có quyền xem kết luận không in');
r = await hr.get(`/meetings/${mid}/print-data?doc=invite`); t.ok(r.status === 200 && r.data.title === 'GIẤY MỜI' && r.data.signer.tl === 'TL. GIÁM ĐỐC', 'in giấy mời', r.data.signer);
r = await hr.get(`/meetings/${mid}/print-data?doc=minutes`); t.ok(r.status === 200 && r.data.agenda.length === 2 && r.data.signer.left, 'in biên bản', r.data.title);
r = await staff.put(`/meetings/conclusions/${(await staff.get(`/meetings/${mid}`)).data.conclusions[0].id}`, { content: 'Giao phòng HCTH hoàn thiện hồ sơ trước ngày 20' }); t.status(r, 200, 'sửa kết luận sau duyệt');
r = await staff.get(`/meetings/${mid}`); t.ok(r.data.conclusion.status === 'draft', 'sửa sau duyệt thì phải duyệt lại', r.data.conclusion.status);
// Khách mời qua thư
r = await staff.post(`/meetings/${mid}/guests`, { items: [{ name: 'Ông A', email: 'sai-dia-chi' }] }); t.status(r, 400, 'địa chỉ thư sai');
r = await staff.post(`/meetings/${mid}/guests`, { items: [{ name: 'Ông A', email: 'a@example.com', org: 'Công ty tư vấn B' }, { name: 'Bà C' }] }); t.ok(r.status === 200 && r.data.added === 2, 'thêm khách mời', r.data);
r = await staff.post(`/meetings/${mid}/guests`, { items: [{ name: 'Ông A', email: 'a@example.com' }] }); t.status(r, 400, 'trùng địa chỉ thư');
r = await staff2.post(`/meetings/${mid}/guests`, { items: [{ name: 'x' }] }); t.status(r, 403, 'thành viên không thêm khách');
r = await staff.post(`/meetings/${mid}/guests/send`); t.status(r, 400, 'chưa cấu hình SMTP');
r = await hr.get(`/meetings/${mid}`); t.ok(r.data.guests_list.length === 0, 'thành viên không thấy địa chỉ thư khách');
r = await staff.get(`/meetings/${mid}`); const gC = r.data.guests_list.find((g) => g.name === 'Bà C'); t.ok(gC && gC.status === 'no_email', 'khách không có thư');
r = await staff.del(`/meetings/guests/${gC.id}`); t.status(r, 200, 'xóa khách mời');
// Mẫu Word (.docx)
const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{{ten_loai}} {{tieu_de}} {{thoi_gian}} {{dia_diem}}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{#chuong_trinh}}{{stt}}. {{noi_dung}}{{/chuong_trinh}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
const docx = createZip([{ name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' }, { name: 'word/document.xml', data: docXml }]);
let up = await hr.upload(docx, 'giay-moi.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); t.status(up, 200, 'tải mẫu docx');
r = await staff.post('/meetings/templates', { doc_type: 'invite', name: 'x', file_id: up.data[0].id }); t.status(r, 403, 'staff không thêm mẫu');
r = await hr.post('/meetings/templates', { doc_type: 'invite', name: 'Giấy mời chuẩn', file_id: up.data[0].id }); t.ok(r.status === 200 && r.data.placeholders.includes('tieu_de'), 'thêm mẫu, đọc biến', r.data);
const tplId = r.data.id;
r = await staff.get('/meetings/templates'); t.ok(r.status === 200 && r.data.rows.length === 1, 'danh sách mẫu');
r = await staff2.req('GET', `/meetings/${mid}/docx?template_id=${tplId}`, undefined, { raw: true }); const buf = Buffer.from(await r.arrayBuffer());
t.ok(r.status === 200 && buf.slice(0, 2).toString() === 'PK', 'xuất Word theo mẫu', r.status);
t.ok(docxText(buf).includes('Họp triển khai thử') && docxText(buf).includes('Thảo luận'), 'Word điền đủ biến, lặp chương trình', docxText(buf).slice(0, 200));
r = await hr.del(`/meetings/templates/${tplId}`); t.status(r, 200, 'xóa mẫu');
// Thống kê
r = await staff.get('/meetings/stats'); t.status(r, 403, 'staff không xem thống kê');
r = await hr.get(`/meetings/stats?from=${day(-30)}&to=${day(30)}`); t.ok(r.status === 200 && r.data.meetings >= 1 && r.data.tasks.total >= 1, 'hr xem thống kê', r.data);
r = await mgr.get(`/meetings/stats?dept_id=${U.depts.KHTC}`); t.status(r, 403, 'trưởng phòng không xem phòng khác');
r = await mgr.get(`/meetings/stats?from=${day(-30)}&to=${day(30)}`); t.ok(r.status === 200 && r.data.scope === 'dept', 'trưởng phòng xem phạm vi phòng', r.data.scope);
r = await hr.get(`/meetings/stats?from=${day(5)}&to=${day(1)}`); t.status(r, 400, 'khoảng ngày sai');
r = await hr.req('GET', `/meetings/stats?from=${day(-30)}&to=${day(30)}&format=xlsx`, undefined, { raw: true }); t.ok(isX(r), 'xuất Excel thống kê');
// Chặn trùng hai chiều với Đặt lịch, chuỗi họp định kỳ vẫn chạy
r = await staff.post('/booking/bookings', { resource_kind: 'room', resource_id: 2, title: 'Đặt phòng trùng', start_at: `${D} 09:30`, end_at: `${D} 10:00` }); t.status(r, 409, 'đặt phòng trùng cuộc họp bị chặn');
r = await staff.post('/booking/bookings', { resource_kind: 'room', resource_id: 1, title: 'Đặt phòng lớn', start_at: `${D} 14:00`, end_at: `${D} 15:00` }); t.status(r, 200, 'đặt phòng lớn');
r = await staff.post('/meetings', { title: 'Họp trùng', kind: 'topic', start_at: `${D} 14:30`, end_at: `${D} 15:30`, room_id: 1, member_ids: [ids.staff2] }); t.status(r, 409, 'cuộc họp trùng lượt đặt bị chặn');
r = await staff.get('/meetings/series'); t.status(r, 200, 'danh sách họp định kỳ');

// ================= ĐẶT LỊCH
r = await staff.put('/booking/resources/vehicle/1/rules', { max_hours: 4 }); t.status(r, 403, 'staff không đặt quy định');
r = await clerk.put('/booking/resources/vehicle/1/rules', { max_per_month: 3, max_hours: 4, buffer_min: 30 }); t.status(r, 200, 'đặt quy định xe');
r = await clerk.put('/booking/resources/room/2/rules', { buffer_min: 15 }); t.status(r, 200, 'đặt quy định phòng họp');
r = await clerk.put('/booking/resources/vehicle/1/rules', { max_hours: -1 }); t.status(r, 400, 'quy định sai');
r = await staff.get('/booking/resources'); t.ok(r.data.find((x) => x.kind === 'vehicle').rules.max_per_month === 3, 'quy định trên danh sách');
const B1 = day(12);
r = await staff.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Đi hiện trường', destination: 'Dự án A', start_at: `${B1} 07:00`, end_at: `${B1} 12:00` }); t.status(r, 400, 'vượt số giờ mỗi lượt');
r = await staff.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Đi hiện trường', destination: 'Dự án A', start_at: `${B1} 08:00`, end_at: `${B1} 10:00` }); t.status(r, 200, 'đặt xe'); const bk1 = r.data.id;
r = await staff2.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Sát giờ', destination: 'B', start_at: `${B1} 10:15`, end_at: `${B1} 11:00` }); t.status(r, 409, 'khoảng đệm 30 phút');
r = await staff2.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Đủ đệm', destination: 'B', start_at: `${B1} 10:30`, end_at: `${B1} 11:30` }); t.status(r, 200, 'đặt sau khoảng đệm');
r = await staff.post('/meetings', { title: 'Họp sát giờ', kind: 'topic', start_at: `${D} 10:35`, end_at: `${D} 11:00`, room_id: 2, member_ids: [ids.staff2] }); t.status(r, 200, 'họp sau họp khác không áp đệm');
// Đặt lặp lại, nhiều tài nguyên
const B2 = day(15); const until = day(28);
const body = { resources: [{ kind: 'equipment', id: 2 }, { kind: 'equipment', id: 3 }], title: 'Tập huấn định kỳ', start_at: `${B2} 13:30`, end_at: `${B2} 16:00`, repeat: { freq: 'weekly', until, weekdays: [((new Date(B2).getDay() + 6) % 7) + 1] } };
r = await staff.post('/booking/bookings/batch/preview', body); t.ok(r.status === 200 && r.data.ok >= 4 && r.data.repeat_text.startsWith('Hằng tuần'), 'xem trước lặp lại 2 tài nguyên', r.data);
r = await staff.post('/booking/bookings/batch/preview', { ...body, repeat: { freq: 'daily' } }); t.status(r, 400, 'thiếu ngày kết thúc');
r = await staff.post('/booking/bookings/batch/preview', { ...body, resources: [] }); t.status(r, 400, 'thiếu tài nguyên');
r = await staff.post('/booking/bookings/batch', body); t.ok(r.status === 200 && r.data.created >= 4 && r.data.group_id, 'đặt lặp lại nhiều tài nguyên', r.data);
const grp = r.data; const g1 = grp.ids[0];
r = await staff2.post('/booking/bookings/batch', { ...body, title: 'Trùng' }); t.status(r, 409, 'trùng toàn bộ thì 409');
r = await staff2.post('/booking/bookings/batch', { ...body, title: 'Trùng', skip_conflicts: true }); t.status(r, 400, 'bỏ qua trùng nhưng không còn lượt nào');
r = await staff.get(`/booking/bookings/${g1}/group`); t.ok(r.status === 200 && r.data.items.length === grp.created, 'xem nhóm');
r = await other.get(`/booking/bookings/${g1}/group`); t.status(r, 403, 'người ngoài không xem nhóm');
r = await clerk.post(`/booking/bookings/${g1}/group/approve`, { note: 'Đồng ý' }); t.ok(r.status === 200 && r.data.approved === grp.created, 'duyệt cả nhóm', r.data);
r = await staff.post(`/booking/bookings/${grp.ids[grp.ids.length - 1]}/group/cancel`, { reason: 'Đổi kế hoạch', from_this: true }); t.ok(r.status === 200 && r.data.cancelled >= 1, 'hủy từ lượt cuối', r.data);
// Giới hạn lượt/tháng
const M = day(40).slice(0, 7);
for (const [i, dd] of [`${M}-03`, `${M}-04`, `${M}-05`].entries()) await staff.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: `Lượt ${i}`, destination: 'X', start_at: `${dd} 08:00`, end_at: `${dd} 09:00` });
r = await staff.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Lượt thứ 4', destination: 'X', start_at: `${M}-06 08:00`, end_at: `${M}-06 09:00` });
t.ok(r.status === 400 && /tối đa 3 lượt/.test(r.data.error), 'vượt số lượt/tháng', r.data);
r = await clerk.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Quản lý đặt thay', destination: 'X', start_at: `${M}-07 08:00`, end_at: `${M}-07 13:00`, requester_id: ids.staff }); t.status(r, 200, 'người quản lý không bị giới hạn');
// Đổi tài nguyên, nhận, trả, nhiên liệu
r = await staff.post(`/booking/bookings/${g1}/change-resource`, { resource_id: 4, reason: '' }); t.status(r, 400, 'thiếu lý do đổi');
r = await staff2.post(`/booking/bookings/${g1}/change-resource`, { resource_id: 4, reason: 'x' }); t.status(r, 403, 'người khác không đổi');
r = await staff.post(`/booking/bookings/${g1}/change-resource`, { resource_id: 1, reason: 'x' }); t.status(r, 404, 'không đổi khác loại');
r = await staff.post(`/booking/bookings/${g1}/change-resource`, { resource_id: 4, reason: 'Máy chiếu hỏng' }); t.ok(r.status === 200 && r.data.status === 'pending', 'đổi tài nguyên, chờ duyệt lại', r.data);
r = await staff.post(`/booking/bookings/${bk1}/pickup`, { km_start: 100 }); t.status(r, 400, 'chưa đến giờ nhận');
const nowB = new Date(Date.now() + 30 * 60000); const st = `${day(0)} ${pad(nowB.getHours())}:${pad(nowB.getMinutes())}`;
const en = new Date(nowB.getTime() + 60 * 60000); const enS = `${en.getFullYear()}-${pad(en.getMonth() + 1)}-${pad(en.getDate())} ${pad(en.getHours())}:${pad(en.getMinutes())}`;
r = await clerk.post('/booking/bookings', { resource_kind: 'vehicle', resource_id: 1, title: 'Đi ngay', destination: 'UBND phường', start_at: st, end_at: enS, requester_id: ids.staff2 }); t.status(r, 200, 'đặt xe sắp đi'); const bk3 = r.data.id;
r = await staff2.get(`/booking/bookings/${bk3}`); t.ok(r.data.can.pickup && r.data.can.change_resource, 'quyền nhận, đổi', r.data.can);
r = await staff2.post(`/booking/bookings/${bk3}/pickup`, {}); t.status(r, 400, 'nhận xe phải có km');
r = await staff2.post(`/booking/bookings/${bk3}/pickup`, { km_start: 1200, fuel_start_pct: 60, note: 'Xe sạch' }); t.status(r, 200, 'nhận xe');
r = await staff2.post(`/booking/bookings/${bk3}/pickup`, { km_start: 1200 }); t.status(r, 400, 'nhận lặp');
r = await staff2.post(`/booking/bookings/${bk3}/change-resource`, { resource_id: 1, reason: 'x' }); t.status(r, 400, 'đã nhận không đổi');
r = await staff2.post(`/booking/bookings/${bk3}/return`, { km_end: 1150 }); t.status(r, 400, 'km cuối nhỏ hơn km nhận');
r = await staff2.post(`/booking/bookings/${bk3}/return`, { km_end: 1235, fuel_end_pct: 40, fuel_liters: 10.5, fuel_cost: 250000, note: 'Đổ xăng tại trạm' }); t.status(r, 200, 'trả xe, nhiên liệu');
r = await staff2.get(`/booking/bookings/${bk3}`); t.ok(r.data.status === 'completed' && r.data.km_start === 1200 && r.data.fuel_liters === 10.5 && r.data.fuel_start_pct === 60, 'lưu km, nhiên liệu', r.data);
r = await clerk.put(`/booking/bookings/${bk3}/log`, { km_start: 1200, km_end: 1240, fuel_cost: 260000 }); t.status(r, 200, 'sửa nhật ký nhiên liệu');
r = await clerk.get(`/booking/report?month=${day(0).slice(0, 7)}`); const car = r.data.rows.find((x) => x.kind === 'vehicle'); t.ok(car && car.fuel_cost === 260000 && car.fuel_liters === 10.5, 'báo cáo nhiên liệu', car);
r = await clerk.req('GET', `/booking/report?month=${day(0).slice(0, 7)}&format=xlsx&detail=1`, undefined, { raw: true }); t.ok(isX(r), 'xuất Excel nhật ký chi tiết');
r = await clerk.req('GET', `/booking/report?month=${day(0).slice(0, 7)}&format=xlsx`, undefined, { raw: true }); t.ok(isX(r), 'xuất Excel báo cáo');

process.exit(t.report('Lịch họp + Đặt lịch'));
