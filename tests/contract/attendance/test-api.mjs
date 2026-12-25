// Hợp đồng phân hệ Chấm công: chạy được cả với máy chủ Node mới lẫn cổng Rust (--base). Dữ liệu tổng hợp, người thử chọn theo vai trò.
import { login, client, ok, summary, E, addDays, nextWorkday, ymd } from '../timeoff-attendance/tlib.mjs';

const TODAY = ymd(new Date());
const prevWork = (s) => { let d = addDays(s, -1); while ([0, 6].includes(new Date(`${d}T00:00:00`).getDay())) d = addDays(d, -1); return d; };
const MONTH = TODAY.slice(0, 7);

const U = await E.personas();
const hr = await login(U.hr.username); const boss = await login(U.mgr.username);
const st = await login(U.staff2.username); const other = await login(U.mgrKt.username); const guard = await login(U.guard.username);
const anon = client('anon');
const B = '/api/attendance';

// --- Lớp 1: phải đăng nhập
for (const p of ['/meta', '/today', '/timesheet', '/corrections', '/locations']) {
  const r = await anon.get(B + p);
  ok(r.status === 401, `Chưa đăng nhập: GET ${p} trả 401`, r.status);
}

// --- Mọi tuyến đọc trả 200 với người quản lý chấm công (không 404/405/500)
for (const p of ['/meta', '/counts', '/today', '/shifts', '/settings', '/groups', '/swaps', '/corrections', '/overtime', '/imports', '/punches', '/my',
  '/violations', '/timesheet', `/timesheet/approvals?month=${MONTH}`, '/locations', '/policies', '/policies/me', '/open-shifts', '/unavailability',
  '/schedule-locks', '/proxy-punches', '/confirmation', '/confirmations', '/month-summary']) {
  const r = await hr.get(B + p);
  ok(r.status === 200, `GET ${p} trả 200`, [r.status, r.data]);
}

// --- Lớp 1: thiếu quyền quản lý
let r = await st.post(`${B}/shifts`, { code: 'X', name: 'X', start_time: '08:00', end_time: '12:00' });
ok(r.status === 403, 'Nhân viên không tạo ca (403)', r.status);
r = await st.put(`${B}/settings`, { ot_rate_normal: 150 });
ok(r.status === 403, 'Nhân viên không sửa thiết lập (403)', r.status);
r = await st.get(`${B}/month-summary`);
ok(r.status === 403, 'Nhân viên không xem tổng hợp công toàn cơ quan (403)', r.status);

// --- Lớp 2: đề xuất chấm công chỉ người liên quan xem/duyệt
const d1 = prevWork(TODAY);
r = await st.post(`${B}/corrections`, { date: d1, kind: 'forgot', check_in: '07:30', reason: 'Kiểm thử hợp đồng' });
ok(r.status === 200 && r.data.id, 'Nhân viên đề xuất chấm công', r.data);
const C = r.data.id;
r = await guard.get(`${B}/corrections/${C}`);
ok(r.status === 403, 'Người ngoài không xem đề xuất của người khác (403)', r.status);
r = await guard.post(`${B}/corrections/${C}/approve`, {});
ok(r.status === 403, 'Người ngoài không duyệt được (403)', r.status);
r = await st.post(`${B}/corrections/${C}/approve`, {});
ok(r.status === 403, 'Người đề xuất không tự duyệt (403)', r.status);
const adm = await login('admin', E.env.ADMIN_PW);
r = await adm.get(`${B}/corrections/${C}`);
ok(r.status === 200 && r.data.can.decide === false, 'Admin không phải người duyệt: can.decide = false', r.data && r.data.can);
r = await adm.post(`${B}/corrections/${C}/approve`, {});
ok(r.status === 403, 'Admin không phải người duyệt không duyệt thay được (403)', r.status);
r = await adm.post(`${B}/corrections/${C}/reject`, { reason: 'Kiểm thử hợp đồng' });
ok(r.status === 403, 'Admin không phải người duyệt không từ chối thay được (403)', r.status);
r = await boss.post(`${B}/corrections/${C}/approve`, {});
ok(r.status === 200, 'Người phụ trách duyệt đề xuất', r.data);
r = await guard.get(`${B}/punches?user_id=${st.user.id}`);
ok(r.status === 403 || (r.status === 200 && !r.data.some((p) => p.user_id === st.user.id)), 'Không đọc được dữ liệu chấm công của người ngoài phạm vi', r.status);

// --- Xuất CSV (làm thêm, bảng công)
r = await hr.get(`${B}/overtime?format=csv`, undefined);
ok(r.status === 200 && typeof r.data === 'string' && r.data.includes('Họ và tên') && r.data.includes('Trạng thái'), 'Xuất CSV làm thêm giờ', String(r.data).slice(0, 120));
r = await hr('GET', `${B}/timesheet?month=${MONTH}&format=csv`, undefined, { raw: true });
const csv = r.buf.toString('utf8');
ok(r.status === 200 && /text\/csv/.test(r.headers.get('content-type') || ''), 'Bảng công trả text/csv', r.headers.get('content-type'));
ok(/bang-cong-/.test(r.headers.get('content-disposition') || ''), 'Tên tệp bảng công', r.headers.get('content-disposition'));
ok(csv.includes('Công chuẩn') && csv.includes('Giờ làm thêm đã duyệt'), 'Đủ cột tổng hợp bảng công', csv.slice(0, 200));

// --- Chốt / duyệt / mở lại bảng công
const [y, m] = MONTH.split('-').map(Number);
const prev = new Date(y, m - 3, 1);
const PM = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
r = await st.post(`${B}/timesheet/lock`, { month: PM });
ok(r.status === 403, 'Nhân viên không chốt bảng công (403)', r.status);
r = await hr.post(`${B}/timesheet/lock`, { month: PM, note: 'Kiểm thử' });
ok(r.status === 200, 'Chốt bảng công', r.data);
r = await other.post(`${B}/timesheet/approve`, { month: PM });
ok(r.status === 403 || r.status === 200, 'Duyệt bảng công trả mã theo cấp duyệt', r.status);
r = await hr.post(`${B}/timesheet/unlock`, { month: PM, reason: 'Kiểm thử' });
ok(r.status === 200, 'Mở lại bảng công', r.data);
void nextWorkday;
summary();
