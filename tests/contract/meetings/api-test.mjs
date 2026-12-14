// Phần bổ sung cho bộ meetings-booking: kiểm quyền theo từng đối tượng, thông báo trong ứng dụng,
// và thao tác "lần này và các lần sau" của cuộc họp lặp lại. Chạy được trên Node và qua cổng Rust.
import { Client, makeTally, otherDeptUser, E } from '../meetings-booking/client.mjs';
const t = makeTally();
const pad = (n) => String(n).padStart(2, '0');
const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const U = await E.personas();
const admin = await new Client('admin').login('admin', E.env.ADMIN_PW);
const staff = await new Client('staff').login(U.staff.username);
const staff2 = await new Client('staff2').login(U.staff2.username);
const mgr = await new Client('mgr').login(U.mgr.username);
const other = (await otherDeptUser(admin, U)).client;

// Số thông báo cuộc họp của một người có tiêu đề chứa chuỗi cho trước
const notes = async (c, mid, part) => {
  const r = await c.get('/notifications?limit=100');
  const rows = Array.isArray(r.data) ? r.data : (r.data.items || r.data.rows || []);
  return rows.filter((n) => n.entity === 'meeting' && n.entity_id === mid && n.title.includes(part)).length;
};

const D = day(12);
let r = await staff.post('/meetings', { title: 'Họp kiểm quyền', kind: 'topic', start_at: `${D} 13:30`, end_at: `${D} 14:30`, location: 'Phòng thử', chair_id: U.mgr.id, member_ids: [U.staff2.id] });
t.status(r, 200, 'tạo cuộc họp');
const mid = r.data.id;
t.ok(await notes(staff2, mid, 'mời bạn tham dự') === 1, 'thành viên nhận lời mời');
t.ok(await notes(staff, mid, 'mời bạn tham dự') === 0, 'người tạo không tự nhận thông báo');

// Quyền theo đối tượng
r = await other.get(`/meetings/${mid}`); t.status(r, 403, 'người ngoài không xem');
r = await other.put(`/meetings/${mid}`, { title: 'X' }); t.status(r, 403, 'người ngoài không sửa');
r = await other.del(`/meetings/${mid}`); t.status(r, 403, 'người ngoài không xóa');
r = await other.put(`/meetings/${mid}`, { scope: 'following', title: 'X' }); t.status(r, 403, 'người ngoài không sửa các lần sau');
r = await staff2.put(`/meetings/${mid}`, { title: 'X' }); t.status(r, 403, 'thành viên thường không sửa');

r = await staff.put(`/meetings/${mid}`, { start_at: `${D} 15:00`, end_at: `${D} 16:00` }); t.status(r, 200, 'đổi giờ');
t.ok(await notes(staff2, mid, 'thay đổi lịch') === 1, 'báo đổi lịch');
r = await staff2.post(`/meetings/${mid}/respond`, { response: 'decline', note: 'Bận công tác' }); t.status(r, 200, 'báo vắng');
t.ok(await notes(mgr, mid, 'báo không tham dự') === 1, 'chủ trì được báo vắng');
r = await staff.post(`/meetings/${mid}/agenda`, { title: 'Nội dung A', presenter_id: U.staff2.id }); t.status(r, 200, 'thêm chương trình');
t.ok(await notes(staff2, mid, 'phân công trình bày') === 1, 'báo người trình bày');
r = await staff.post(`/meetings/${mid}/prep`, { user_id: U.staff2.id, content: 'Chuẩn bị số liệu' }); t.status(r, 200, 'giao chuẩn bị');
t.ok(await notes(staff2, mid, 'Yêu cầu chuẩn bị') === 1, 'báo người chuẩn bị');
r = await staff2.post(`/meetings/prep/${r.data.id}/done`, {}); t.status(r, 200, 'xác nhận chuẩn bị');
t.ok(await notes(mgr, mid, 'đã chuẩn bị xong') === 1, 'chủ trì biết đã chuẩn bị');
r = await staff.post(`/meetings/${mid}/conclusions`, { content: 'Kết luận thử' }); t.status(r, 200, 'ghi kết luận');
r = await staff.post(`/meetings/${mid}/conclusion/submit`, {}); t.status(r, 200, 'trình kết luận');
t.ok(await notes(mgr, mid, 'trình phê duyệt') === 1, 'chủ trì nhận tờ trình');
r = await mgr.post(`/meetings/${mid}/conclusion/return`, { note: 'Bổ sung' }); t.status(r, 200, 'trả lại');
r = await staff.post(`/meetings/${mid}/conclusion/submit`, {}); t.status(r, 200, 'trình lại');
r = await mgr.post(`/meetings/${mid}/conclusion/approve`, {}); t.status(r, 200, 'phê duyệt');
t.ok(await notes(staff, mid, 'đã phê duyệt kết luận') === 1, 'người tổng hợp biết đã duyệt');
r = await staff.post(`/meetings/${mid}/cancel`, { reason: 'Hoãn' }); t.status(r, 200, 'hủy');
t.ok(await notes(staff2, mid, 'HỦY') === 1, 'báo hủy');
r = await staff.del(`/meetings/${mid}`); t.status(r, 200, 'xóa');
r = await staff.get(`/meetings/${mid}`); t.status(r, 404, 'đã xóa thì không còn');

// Chuỗi lặp lại: sửa/hủy "lần này và các lần sau"
r = await staff.post('/meetings/series', { title: 'Họp định kỳ thử', kind: 'topic', start_at: `${day(2)} 07:00`, end_at: `${day(2)} 07:30`, location: 'Phòng thử', freq: 'daily', end_mode: 'count', count_limit: 6, member_ids: [U.staff2.id] });
t.status(r, 200, 'tạo chuỗi');
const occ = r.data.meeting_ids || [];
t.ok(occ.length >= 4, 'chuỗi sinh nhiều lần', r.data);
r = await staff.put(`/meetings/${occ[1]}`, { scope: 'following', title: 'Họp định kỳ đổi tên' }); t.status(r, 200, 'sửa các lần sau');
r = await staff.get('/meetings?scope=mine&limit=100&q=' + encodeURIComponent('đổi tên'));
t.ok(r.status === 200 && r.data.length >= 2, 'các lần sau đã đổi tên', r.data);
const later = r.data[r.data.length - 1].id;
r = await staff.post(`/meetings/${later}/cancel`, { scope: 'following', reason: 'Kết thúc chuỗi' });
t.ok(r.status === 200 && r.data.series_id, 'hủy các lần sau', r.data);

process.exit(t.report('meetings'));
