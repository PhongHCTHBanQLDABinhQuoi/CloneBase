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
// ================= Dòng 480 — MÁY CHẤM CÔNG TỰ ĐẨY LÊN (chỉ cổng Rust) =================
// Dò bằng chính tuyến khai báo máy; mã khác 404/501 ⇒ phép dò hỏng, báo lỗi chứ không lặng lẽ bỏ qua.
{
  const thu = await hr.get(`${B}/devices`);
  const coTb = thu.status === 200 && Array.isArray(thu.data);
  if (!coTb) {
    ok([404, 501].includes(thu.status), 'Không phải cổng Rust: bỏ qua phần máy tự đẩy — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
  } else {
    // Gửi gói đẩy: máy chấm công KHÔNG có phiên đăng nhập, xác thực bằng header X-Device-Key.
    const day = async (serial, key, body) => {
      const h = { 'Content-Type': 'application/json' };
      if (key !== null) h['X-Device-Key'] = key;
      const res = await fetch(`${E.BASE}${B}/devices/${encodeURIComponent(serial)}/punches`, { method: 'POST', headers: h, body: JSON.stringify(body) });
      const ct = res.headers.get('content-type') || '';
      return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
    };

    // Dùng NGÀY LÀM VIỆC TRƯỚC chứ không phải hôm nay: giờ chiều của hôm nay vẫn là "tương lai" khi
    // bộ kiểm chạy buổi sáng, và máy chủ (đúng) từ chối lần chấm ở tương lai.
    const PD = prevWork(TODAY);
    const SN = `KT-${Date.now() % 1000000}`;
    let r = await hr.post(`${B}/devices`, { serial: SN, name: 'Máy cửa chính' });
    ok(r.status === 200 && typeof r.data.key === 'string' && r.data.key.length >= 32, 'Khai báo máy, khóa hiện một lần', { ...r.data, key: '(ẩn)' });
    const id = r.data.id; const KEY = r.data.key;
    ok((await hr.post(`${B}/devices`, { serial: SN })).status === 400, 'Trùng số máy bị chặn');
    ok((await hr.post(`${B}/devices`, { name: 'Thiếu serial' })).status === 400, 'Thiếu số máy: 400');
    ok((await st.post(`${B}/devices`, { serial: `${SN}-x` })).status === 403, 'Nhân viên không khai báo được máy');
    ok((await st.get(`${B}/devices`)).status === 403, 'Nhân viên không xem được danh sách máy');
    // Băm khóa KHÔNG được lọt ra ngoài: lộ băm là lộ thứ để dò khóa ngoại tuyến.
    const ds = await hr.get(`${B}/devices`);
    const d0 = (ds.data || []).find((x) => x.id === id);
    ok(d0 && d0.key_hash === undefined && d0.key_prefix === KEY.slice(0, 6), 'Danh sách máy không trả băm khóa', Object.keys(d0 || {}));

    // --- xác thực
    ok((await day(SN, null, { punches: [] })).status === 403, 'Không gửi khóa: 403');
    ok((await day(SN, 'sai-khoa', { punches: [{ user: U.staff2.username, ts: `${PD} 07:45` }] })).status === 403, 'Khóa sai: 403');
    ok((await day(`${SN}-khong-co`, KEY, { punches: [] })).status === 403, 'Số máy không có thật cũng trả 403 (không để dò ra máy nào có thật)');

    // --- nhận dữ liệu
    r = await day(SN, KEY, { punches: [{ user: U.staff2.username, ts: `${PD} 07:45:10` }, { user: U.staff2.username, ts: `${PD}T17:05` }] });
    ok(r.status === 200 && r.data.saved === 2 && r.data.duplicates === 0, 'Máy đẩy lên 2 lần chấm, lưu cả 2', r.data);
    // Đẩy LẠI y hệt: an toàn, bỏ qua trùng chứ không nhân đôi công.
    r = await day(SN, KEY, { punches: [{ user: U.staff2.username, ts: `${PD} 07:45:10` }] });
    ok(r.status === 200 && r.data.saved === 0 && r.data.duplicates === 1, 'Đẩy lại lần nữa thì bỏ qua trùng', r.data);
    // Lần chấm vừa nhận phải thấy trong nhật ký, nguồn ghi rõ là máy đẩy.
    r = await hr.get(`${B}/punches?user_id=${U.staff2.id}&from=${PD}&to=${PD}`);
    const rows = r.data.rows || r.data.items || r.data;
    ok(Array.isArray(rows) && rows.some((x) => x.source === 'device_push' && x.device === SN), 'Nhật ký ghi nguồn device_push kèm số máy', r.status);

    // --- dòng hỏng thì bỏ riêng dòng đó, không đổ cả gói
    r = await day(SN, KEY, { punches: [
      { user: 'khong-co-nguoi-nay', ts: `${PD} 08:00` },
      { user: U.staff2.username, ts: 'giờ gì đây' },
      { user: U.staff2.username, ts: `${addDays(TODAY, 30)} 08:00` },
    ] });
    ok(r.status === 200 && r.data.saved === 0 && r.data.skipped === 3, 'Dòng hỏng bị bỏ riêng, không đổ cả gói', r.data);
    ok((r.data.skipped_detail || []).some((x) => /tương lai/.test(x.reason)), 'Nói rõ lý do từng dòng bị bỏ', r.data.skipped_detail);
    ok((await day(SN, KEY, {})).status === 400, 'Gói rỗng: 400');

    // --- dải IP
    ok((await hr.put(`${B}/devices/${id}`, { ip_allow: 'linh tinh' })).status === 400, 'Dải IP sai cú pháp bị chặn ngay lúc đặt');
    ok((await hr.put(`${B}/devices/${id}`, { ip_allow: '203.0.113.0/24' })).status === 200, 'Đặt dải IP cho máy');
    ok((await day(SN, KEY, { punches: [{ user: U.staff2.username, ts: `${PD} 12:00` }] })).status === 403, 'Đẩy từ IP ngoài dải bị chặn');
    ok((await hr.put(`${B}/devices/${id}`, { ip_allow: '' })).status === 200, 'Bỏ dải IP');

    // --- tắt máy, cấp lại khóa
    ok((await hr.put(`${B}/devices/${id}`, { is_active: false })).status === 200, 'Tắt máy');
    ok((await day(SN, KEY, { punches: [{ user: U.staff2.username, ts: `${PD} 12:30` }] })).status === 403, 'Máy đang tắt thì không nhận');
    ok((await hr.put(`${B}/devices/${id}`, { is_active: true })).status === 200, 'Bật lại máy');
    r = await hr.post(`${B}/devices/${id}/rotate-key`);
    ok(r.status === 200 && r.data.key && r.data.key !== KEY, 'Cấp lại khóa', { ...r.data, key: '(ẩn)' });
    const KEY2 = r.data.key;
    ok((await day(SN, KEY, { punches: [{ user: U.staff2.username, ts: `${PD} 13:00` }] })).status === 403, 'Khóa cũ hết hiệu lực ngay');
    r = await day(SN, KEY2, { punches: [{ user: U.staff2.username, ts: `${PD} 13:00` }] });
    ok(r.status === 200 && r.data.saved === 1, 'Khóa mới dùng được', r.data);
    ok((await st.post(`${B}/devices/${id}/rotate-key`)).status === 403, 'Nhân viên không cấp lại khóa được');

    // --- gỡ máy: các lần chấm đã nhận thì GIỮ NGUYÊN (gỡ máy không phải xóa công của người ta)
    ok((await hr.del(`${B}/devices/${id}`)).status === 200, 'Gỡ máy');
    ok((await day(SN, KEY2, { punches: [{ user: U.staff2.username, ts: `${PD} 14:00` }] })).status === 403, 'Máy đã gỡ thì không nhận nữa');
    r = await hr.get(`${B}/punches?user_id=${U.staff2.id}&from=${PD}&to=${PD}`);
    const rows2 = r.data.rows || r.data.items || r.data;
    ok(Array.isArray(rows2) && rows2.some((x) => x.source === 'device_push'), 'Gỡ máy KHÔNG xóa các lần chấm đã nhận', r.status);
    ok((await hr.del(`${B}/devices/${id}`)).status === 403, 'Gỡ hai lần: không còn thấy máy');
  }
}

void nextWorkday;
summary();
