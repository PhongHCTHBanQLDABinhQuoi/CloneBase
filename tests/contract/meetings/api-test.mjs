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

// WAVE 8.7: cuộc họp kín và nội dung kết luận không lộ cho người không được xem
// (cảnh báo trùng lịch khi tạo/sửa, /check, lịch sử, danh sách, lịch tuần).
const has = (v, s) => JSON.stringify(v ?? null).includes(s);
const DK = day(45);
const room = ((await staff.get('/meetings/rooms?active=1')).data || [])[0];
const kin = { title: 'Họp kín thử che', kind: 'topic', start_at: `${DK} 05:00`, end_at: `${DK} 05:45`, member_ids: [U.staff2.id] };
r = room ? await staff.post('/meetings', { ...kin, room_id: room.id }) : { status: 0 };
const kinRoom = r.status === 200; // phòng trống thì kiểm thêm phần trùng phòng
if (!kinRoom) r = await staff.post('/meetings', { ...kin, location: 'Phòng thử' });
t.status(r, 200, 'tạo họp kín');
const kid = r.data.id;
const probe = { start_at: `${DK} 05:15`, end_at: `${DK} 05:30`, member_ids: [U.staff2.id] };
r = await other.post('/meetings/check', { ...probe, room_id: kinRoom ? room.id : undefined });
t.ok(r.status === 200 && r.data.member_conflicts.length >= 1 && !has(r.data, 'Họp kín thử che'), '/check không lộ tiêu đề họp kín', r.data);
t.ok(r.status === 200 && r.data.member_conflicts.every((x) => x.meeting_id !== kid) && r.data.member_conflicts.some((x) => x.title === 'Lịch khác' && x.meeting_id === null && x.start_at),
  '/check: trùng lịch thành viên chỉ còn giờ bận', r.data.member_conflicts);
if (kinRoom) {
  const rc = r.data.room_conflict;
  t.ok(rc && rc.title === 'Đã có lịch' && rc.id === null && rc.chair_name === null && !!rc.start_at && !!rc.end_at, '/check: phòng bận không kèm mã cuộc họp, chủ trì', rc);
}
r = await staff.post('/meetings/check', probe);
t.ok(r.status === 200 && r.data.member_conflicts.some((x) => x.meeting_id === kid && x.title === 'Họp kín thử che'), 'người tổ chức vẫn thấy tên cuộc họp trùng', r.data.member_conflicts);
r = await other.post('/meetings', { title: 'Họp thăm dò thử', kind: 'topic', location: 'Phòng thử', ...probe });
t.ok(r.status === 200 && Array.isArray(r.data.warnings) && r.data.warnings.length >= 1, 'tạo họp trùng lịch thành viên có cảnh báo', r.data);
t.ok(!has(r.data, 'Họp kín thử che') && r.data.warnings.every((x) => x.meeting_id !== kid), 'cảnh báo khi tạo không lộ họp kín', r.data.warnings);
const pid = r.data.id;
r = await other.put(`/meetings/${pid}`, { agenda: 'Thăm dò' });
t.ok(r.status === 200 && r.data.warnings.length >= 1 && !has(r.data, 'Họp kín thử che') && r.data.warnings.every((x) => x.meeting_id !== kid), 'cảnh báo khi sửa không lộ họp kín', r.data);
r = await other.del(`/meetings/${pid}`); t.status(r, 200, 'xóa họp thăm dò');
r = await staff.del(`/meetings/${kid}`); t.status(r, 200, 'xóa họp kín');

// Kết luận hạn chế người xem: lịch cơ quan ai cũng xem được, nhưng nội dung kết luận thì không
r = await staff.post('/meetings', { title: 'Họp thử che kết luận', kind: 'topic', start_at: `${DK} 06:00`, end_at: `${DK} 06:30`, location: 'Phòng thử', in_week_schedule: true, member_ids: [U.staff2.id] });
t.status(r, 200, 'tạo họp lịch cơ quan');
const wid = r.data.id;
r = await staff.post(`/meetings/${wid}/conclusions`, { content: 'Kết luận mật thử' }); t.status(r, 200, 'ghi kết luận mật');
r = await staff.put(`/meetings/${wid}/minutes`, { conclusion_notice: 'Thông báo mật thử' }); t.status(r, 200, 'soạn thông báo kết luận');
r = await staff.put(`/meetings/${wid}/conclusion/settings`, { visibility: 'restricted' }); t.status(r, 200, 'hạn chế người xem kết luận');
r = await other.get(`/meetings/${wid}`);
t.ok(r.status === 200 && r.data.conclusion_visible === false && !has(r.data, 'mật thử'), 'chi tiết không lộ nội dung kết luận (kể cả lịch sử)', r.data.history);
t.ok(r.status === 200 && r.data.history.some((h) => h.action === 'conclusion' && h.text === 'cập nhật kết luận cuộc họp'), 'lịch sử kết luận chỉ còn nhãn chung', r.data.history);
r = await other.get('/meetings?limit=200&q=' + encodeURIComponent('thử che kết luận'));
let wrow = Array.isArray(r.data) ? r.data.find((x) => x.id === wid) : null;
t.ok(wrow && wrow.conclusion_notice === null && !has(wrow, 'mật thử'), 'danh sách không lộ thông báo kết luận', wrow);
r = await other.get(`/meetings/week?date=${DK}`);
wrow = r.data && r.data.items ? r.data.items.find((x) => x.id === wid) : null;
t.ok(wrow && wrow.conclusion_notice === null && !has(wrow, 'mật thử'), 'lịch tuần không lộ thông báo kết luận', wrow);
r = await staff.get('/meetings?scope=mine&limit=200&q=' + encodeURIComponent('thử che kết luận'));
wrow = Array.isArray(r.data) ? r.data.find((x) => x.id === wid) : null;
t.ok(wrow && wrow.conclusion_notice === 'Thông báo mật thử', 'người tổ chức vẫn thấy thông báo kết luận ở danh sách', wrow);
r = await staff.get(`/meetings/${wid}`);
t.ok(r.status === 200 && r.data.history.some((h) => h.text === 'thêm kết luận: Kết luận mật thử'), 'người tổ chức vẫn thấy lịch sử kết luận', r.data.history);
r = await staff.del(`/meetings/${wid}`); t.status(r, 200, 'xóa họp thử che kết luận');

// ── Dòng 607: LỊCH HỢP NHẤT ngày / tuần / tháng trên CÙNG MỘT TUYẾN ──
// Bản Node chỉ có lịch tuần nên bỏ qua `span`; khi đó `span` không vọng lại và tệp tự bỏ qua phần này.
r = await staff.get(`/meetings/week?date=${DK}&span=week`);
if (r.status === 200 && r.data.span === 'week') {
  t.ok(r.data.days.length === 7 && r.data.start <= DK && DK <= r.data.end, 'lịch tuần: đúng 7 ngày, chứa ngày đã chọn', { s: r.data.start, e: r.data.end });
  const tuan = r.data;

  r = await staff.get(`/meetings/week?date=${DK}&span=day`);
  t.ok(r.status === 200 && r.data.span === 'day' && r.data.days.length === 1 && r.data.days[0] === DK, 'lịch ngày: đúng một ngày', r.data.days);
  t.ok(r.data.start === DK && r.data.end === DK, 'lịch ngày: khoảng bắt đầu và kết thúc đều là ngày đó', { s: r.data.start, e: r.data.end });
  const ngay = r.data;

  r = await staff.get(`/meetings/week?date=${DK}&span=month`);
  const thang = r.data;
  t.ok(r.status === 200 && thang.span === 'month' && thang.start === `${DK.slice(0, 7)}-01`, 'lịch tháng: bắt đầu từ ngày 1', thang.start);
  t.ok(thang.end.slice(0, 7) === DK.slice(0, 7) && thang.days.length >= 28 && thang.days.length <= 31, 'lịch tháng: kết thúc đúng cuối tháng', { e: thang.end, n: thang.days.length });
  // Ngày cuối + 1 phải sang tháng khác: đây là chỗ dễ sai nhất (tháng 2, năm nhuận, tháng 30/31 ngày).
  const sau = new Date(`${thang.end}T00:00:00Z`); sau.setUTCDate(sau.getUTCDate() + 1);
  t.ok(sau.toISOString().slice(0, 7) !== DK.slice(0, 7), 'lịch tháng: không thừa ngày sang tháng sau', thang.end);
  t.ok(thang.days[0] === thang.start && thang.days[thang.days.length - 1] === thang.end, 'lịch tháng: danh sách ngày liền mạch từ đầu tới cuối', [thang.days[0], thang.days.at(-1)]);

  // Một sự kiện thấy ở lịch ngày thì phải thấy ở lịch tuần và lịch tháng chứa ngày đó — nếu không,
  // ba chế độ đang nói ba chuyện khác nhau về cùng một cuốn lịch.
  const idNgay = new Set((ngay.items || []).map((x) => x.id));
  const idTuan = new Set((tuan.items || []).map((x) => x.id));
  const idThang = new Set((thang.items || []).map((x) => x.id));
  t.ok([...idNgay].every((i) => idTuan.has(i) && idThang.has(i)), 'sự kiện của ngày cũng nằm trong tuần và tháng chứa ngày đó', { ngay: idNgay.size, tuan: idTuan.size, thang: idThang.size });
  t.ok([...idTuan].filter((i) => !idThang.has(i)).every((i) => !idNgay.has(i)), 'không sự kiện nào của ngày bị tháng bỏ sót', idTuan.size);

  r = await staff.get(`/meetings/week?date=${DK}&span=linh-tinh`);
  t.ok(r.status === 200 && r.data.span === 'week', 'khoảng hiển thị lạ thì về lịch tuần, không báo lỗi', r.data.span);
}

process.exit(t.report('meetings'));
