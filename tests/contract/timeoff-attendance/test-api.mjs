// Kiểm thử API nhóm Nghỉ phép – Chấm công (đợt 3). Chạy trên CSDL mới (dữ liệu seed tối thiểu), qua tests/contract/run.mjs.
import { login, client, ok, summary, stats, BASE, E } from './tlib.mjs';
const T = (d) => d; const td = new Date(); const pad = (n) => String(n).padStart(2, '0');
const TODAY = `${td.getFullYear()}-${pad(td.getMonth() + 1)}-${pad(td.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
// Ngày làm việc phải KHỚP định nghĩa của máy chủ (calendar.isWorkingDay / timeoff plan): không phải thứ Bảy,
// Chủ nhật VÀ không phải ngày lễ. Trước đây isWk chỉ loại cuối tuần nên khi chạy sát ngày lễ (vd. 25/12 →
// nextWork lần 5 rơi đúng 01/01 Tết Dương lịch) đã chọn nhầm ngày lễ, và máy chủ từ chối nghỉ theo giờ ngày đó.
// HOLIDAYS được nạp từ /api/admin/holidays sau khi đăng nhập admin, trước khi tính các mốc ngày.
const HOLIDAYS = new Set();
const isWk = (s) => { const w = new Date(s + 'T00:00:00').getDay(); return w !== 0 && w !== 6 && !HOLIDAYS.has(s); };
const nextWork = (s, n) => { let d = s; let k = 0; while (k < n) { d = addDays(d, 1); if (isWk(d)) k++; } return d; };
const prevSat = (s) => { let d = addDays(s, -1); while (new Date(d + 'T00:00:00').getDay() !== 6) d = addDays(d, -1); return d; };
const prevWork = (s) => { let d = addDays(s, -1); while (!isWk(d)) d = addDays(d, -1); return d; };
const MONTH = TODAY.slice(0, 7);
const prevMonth = (m, n = 1) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 - n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

const admin = await login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
// Nạp danh sách ngày lễ của máy chủ để isWk/nextWork chọn đúng ngày làm việc (tránh rơi vào ngày lễ seed).
for (const h of ((await admin.get('/api/admin/holidays')).data || [])) if (h && h.date) HOLIDAYS.add(h.date);
// Người thử chọn theo vai trò (không gắn tên đăng nhập): HCNS, phụ trách HCTH, nhân viên HCTH, Giám đốc, phụ trách KHTC, 2 bảo vệ
const U = await E.personas();
const hr = await login(U.hr.username); const boss = await login(U.mgr.username); const st = await login(U.staff2.username); const dir = await login(U.director.username);
const bich = await login(U.mgrKt.username); const guard = await login(U.guard.username); const guard2 = await login(U.guard2.username);
// Nhân viên phòng Kế hoạch - Tài chính (ngoài phạm vi phụ trách của phụ trách HCTH)
let cu = await admin.post('/api/admin/users', { username: 'kt.nhanvien', full_name: 'Nhân viên Kiểm thử', department_id: U.depts.KHTC, manager_id: U.mgrKt.id, password: E.env.DEFAULT_PW });
if (cu.status !== 200) console.log('Tạo người dùng kiểm thử:', cu.status, cu.data);
const other = await login('kt.nhanvien');

// ======================================================================= NGHỈ PHÉP
console.log('\n== Nghỉ phép: loại nghỉ, cấu hình');
let r = await st.get('/api/timeoff/types');
const types = r.data; const PN = types.find((t) => t.code === 'PN'); const NB = types.find((t) => t.code === 'NB'); const KL = types.find((t) => t.code === 'KL'); const CT = types.find((t) => t.code === 'CT');
ok(PN.fund_mode === 'pool' && PN.allow_hourly === 1 && NB.fund_mode === 'comp', 'Loại PN trừ quỹ phép, cho nghỉ theo giờ; NB trừ quỹ nghỉ bù');
r = await st.post('/api/timeoff/types', { code: 'VS', name: 'x' }); ok(r.status === 403, 'Nhân viên không thêm được loại nghỉ (403)');
r = await hr.post('/api/timeoff/types', { code: 'VS', name: 'Việc riêng ngắn', kind: 'leave', paid: 1, fund_mode: 'none', allow_hourly: 1, max_per_month: 1, late_policy: 'warn', advance_days: 2, approver_rule: 'dept_head' });
ok(r.status === 200, 'Phòng HCTH thêm loại nghỉ có giới hạn đơn/tháng, nộp muộn chỉ cảnh báo', r.data);
const VS = (await hr.get('/api/timeoff/types')).data.find((t) => t.code === 'VS');
r = await hr.post('/api/timeoff/types', { code: 'VX', name: 'x', late_policy: 'abc' }); ok(r.status === 400, 'Dữ liệu sai (late_policy không hợp lệ) bị từ chối');
r = await hr.get('/api/timeoff/settings'); ok(r.data.hours_per_day === 8 && r.data.hour_rounding === 30 && Array.isArray(r.data.deduct_order), 'Cấu hình mặc định: 8 giờ/ngày, làm tròn 30 phút, thứ tự trừ quỹ');
r = await hr.put('/api/timeoff/settings', { hour_rounding: 7 }); ok(r.status === 400, 'Bước làm tròn 7 phút bị từ chối');
r = await hr.put('/api/timeoff/settings', { work_start: '12:00' }); ok(r.status === 400, 'Khung giờ làm việc sai bị từ chối');
r = await st.put('/api/timeoff/settings', { hours_per_day: 7 }); ok(r.status === 403, 'Nhân viên không sửa được cấu hình (403)');

console.log('\n== Nghỉ theo giờ');
const D1 = nextWork(TODAY, 5);
r = await st.get(`/api/timeoff/preview?type_id=${PN.id}&unit=hour&from_date=${D1}&from_time=08:00&to_time=09:10`);
ok(r.data.ok && r.data.hours === 1.5 && r.data.days === 0.1875, 'Nghỉ 08:00–09:10 làm tròn 30 phút = 1,5 giờ = 0,1875 ngày', r.data);
await hr.put('/api/timeoff/settings', { hour_rounding: 15 });
r = await st.get(`/api/timeoff/preview?type_id=${PN.id}&unit=hour&from_date=${D1}&from_time=08:00&to_time=09:10`);
ok(r.data.ok && r.data.hours === 1.25, 'Đổi làm tròn 15 phút: 1,25 giờ', r.data);
await hr.put('/api/timeoff/settings', { hour_rounding: 30 });
r = await st.get(`/api/timeoff/preview?type_id=${PN.id}&unit=hour&from_date=${D1}&from_time=10:00&to_time=14:00`);
ok(r.data.ok && r.data.hours === 2.5, 'Nghỉ 10:00–14:00 trừ nghỉ trưa = 2,5 giờ', r.data);
r = await st.get(`/api/timeoff/preview?type_id=${PN.id}&unit=hour&from_date=${D1}&from_time=06:00&to_time=08:00`);
ok(!r.data.ok && /giờ làm việc/.test(r.data.error), 'Giờ ngoài khung làm việc bị từ chối', r.data);
r = await st.get(`/api/timeoff/preview?type_id=${KL.id}&unit=hour&from_date=${D1}&from_time=08:00&to_time=09:00`);
ok(!r.data.ok && /theo giờ/.test(r.data.error), 'Loại không cho nghỉ theo giờ bị từ chối', r.data);
r = await st.post('/api/timeoff/requests', { type_id: PN.id, unit: 'hour', from_date: D1, from_time: '08:00', to_time: '10:00', reason: 'Việc gia đình' });
ok(r.status === 200 && r.data.hours === 2 && r.data.allocation[0].fund === 'annual', 'Tạo đơn nghỉ theo giờ, trừ phép năm', r.data);
const H1 = r.data.id;
r = await st.post('/api/timeoff/requests', { type_id: PN.id, unit: 'hour', from_date: D1, from_time: '09:30', to_time: '10:30', reason: 'Trùng' });
ok(r.status === 409, 'Đơn theo giờ trùng khung giờ bị từ chối (409)');
r = await st.post('/api/timeoff/requests', { type_id: PN.id, unit: 'hour', from_date: D1, from_time: '14:00', to_time: '15:00', reason: 'Khác giờ' });
ok(r.status === 200, 'Đơn theo giờ khác khung giờ cùng ngày được tạo');
r = await st.post('/api/timeoff/requests', { type_id: PN.id, from_date: D1, to_date: D1, reason: 'Cả ngày' });
ok(r.status === 409, 'Đơn cả ngày trùng ngày có nghỉ theo giờ bị từ chối');
r = await st.get(`/api/timeoff/requests/${H1}`);
ok(r.data.unit === 'hour' && r.data.day_list[0].from_time === '08:00' && /Phép năm/.test(r.data.allocation_text), 'Chi tiết đơn: giờ nghỉ và quỹ bị trừ', r.data.allocation_text);

console.log('\n== Giới hạn theo loại, nộp muộn');
const D2 = nextWork(TODAY, 1);
r = await st.post('/api/timeoff/requests', { type_id: VS.id, from_date: D2, to_date: D2, from_part: 'am', to_part: 'am', reason: 'Muộn' });
ok(r.status === 200 && r.data.warnings.some((w) => /NỘP MUỘN|nộp/i.test(w)), 'Nộp muộn với loại “chỉ cảnh báo”: tạo được, có cảnh báo', r.data);
const VS1 = r.data.id;
r = await st.get(`/api/timeoff/requests/${VS1}`); ok(r.data.is_late === 1, 'Đơn được đánh dấu nộp muộn');
// Giới hạn "tối đa 1 đơn mỗi tháng" chỉ kích hoạt khi CẢ HAI đơn nằm trong CÙNG MỘT tháng. Mốc thứ
// hai trước đây là nextWork(D2, 2) cố định, nên vào những ngày cuối tháng nó rơi sang tháng sau và
// máy chủ trả 200 thay vì 400 — hỏng trên CẢ Node lẫn Rust, tái diễn mỗi tháng một lần (bắt được
// 29/12/2026: D2 = 30/12, nextWork(D2,2) = 04/01 vì 01/01 là lễ). Nay chọn ngày làm việc kế tiếp
// còn NẰM TRONG tháng của D2; chỉ khi D2 đã là ngày làm việc cuối tháng mới lùi về trước.
const inSameMonth = (a, b) => a.slice(0, 7) === b.slice(0, 7);
let D2b = nextWork(D2, 2);
if (!inSameMonth(D2b, D2)) { const n1 = nextWork(D2, 1); D2b = inSameMonth(n1, D2) ? n1 : prevWork(D2); }
r = await st.post('/api/timeoff/requests', { type_id: VS.id, from_date: D2b, to_date: D2b, reason: 'Lần 2' });
ok(r.status === 400 && /tối đa 1 đơn/.test(r.data.error), 'Vượt số đơn tối đa mỗi tháng bị chặn', r.data);
r = await st.post('/api/timeoff/requests', { type_id: KL.id, from_date: TODAY, to_date: TODAY, from_part: 'pm', to_part: 'pm', reason: 'Muộn chặn' });
ok(r.status === 400, 'Loại “chặn nộp muộn” không cho nộp muộn');

console.log('\n== Quỹ nghỉ bù, thứ tự trừ quỹ');
r = await st.post('/api/timeoff/comp', { user_id: st.user.id, hours: 8, work_date: TODAY, note: 'x' }); ok(r.status === 403, 'Nhân viên không tự cộng nghỉ bù (403)');
r = await hr.post('/api/timeoff/comp', { user_id: st.user.id, hours: 8, work_date: TODAY, note: 'Trực ngày nghỉ theo chỉ đạo' });
ok(r.status === 200 && r.data.days === 1, 'Phòng HCTH cộng 8 giờ nghỉ bù = 1 ngày', r.data);
r = await st.get('/api/timeoff/comp'); ok(r.data.available === 1 && r.data.available_hours === 8, 'Quỹ nghỉ bù còn 1 ngày (8 giờ)', r.data);
await hr.put('/api/timeoff/settings', { deduct_order: ['comp', 'carried', 'annual'] });
const D3 = nextWork(TODAY, 6);
r = await st.post('/api/timeoff/requests', { type_id: PN.id, from_date: D3, to_date: D3, reason: 'Nghỉ phép' });
ok(r.status === 200 && r.data.allocation.length === 1 && r.data.allocation[0].fund === 'comp', 'Thứ tự trừ: nghỉ bù trước', r.data.allocation);
const P1 = r.data.id;
const D4 = nextWork(TODAY, 7);
r = await st.post('/api/timeoff/requests', { type_id: PN.id, from_date: D4, to_date: D4, reason: 'Nghỉ tiếp' });
ok(r.status === 200 && r.data.allocation[0].fund === 'annual', 'Nghỉ bù đã giữ chỗ hết, đơn sau trừ phép năm', r.data.allocation);
const P2 = r.data.id;
r = await st.get(`/api/timeoff/preview?type_id=${NB.id}&unit=hour&from_date=${D4}&from_time=14:00&to_time=15:00`);
ok(!r.data.ok, 'Loại Nghỉ bù: quỹ nghỉ bù đã hết thì không đăng ký được', r.data.error);
await hr.put('/api/timeoff/settings', { deduct_order: ['carried', 'annual', 'comp'] });
r = await st.post(`/api/timeoff/requests/${P1}/cancel`, { reason: 'Đổi kế hoạch' }); ok(r.status === 200 && r.data.refunded === 0, 'Hủy đơn chờ duyệt (không phát sinh hoàn quỹ)');
r = await st.post('/api/timeoff/requests', { type_id: NB.id, unit: 'hour', from_date: nextWork(TODAY, 8), from_time: '13:00', to_time: '17:00', reason: 'Nghỉ bù' });
ok(r.status === 200 && r.data.allocation[0].fund === 'comp' && r.data.hours === 4, 'Đơn nghỉ bù theo giờ trừ quỹ nghỉ bù', r.data);
const NB1 = r.data.id;
r = await st.get('/api/timeoff/comp'); ok(r.data.pending === 0.5 && r.data.available === 0.5, 'Quỹ nghỉ bù: giữ chỗ 0,5 ngày, còn 0,5 ngày', r.data);

console.log('\n== Duyệt, hủy, hoàn đúng quỹ, nhật ký biến động');
r = await dir.post(`/api/timeoff/requests/${P2}/approve`, { note: 'Đồng ý' }); ok(r.status === 200, 'Giám đốc duyệt đơn 1 ngày', r.data);
r = await st.post(`/api/timeoff/requests/${P2}/approve`, {}); ok(r.status === 400 || r.status === 403, 'Người nộp không tự duyệt đơn');
let led = (await st.get('/api/timeoff/ledger')).data.rows;
ok(led.some((x) => x.kind === 'deduct' && x.request_id === P2 && x.days === -1), 'Nhật ký ghi trừ 1 ngày phép năm khi duyệt');
r = await boss.post(`/api/timeoff/requests/${NB1}/approve`, {}); ok(r.status === 200, 'Phụ trách phòng duyệt đơn nghỉ bù nửa buổi', r.data);
r = await hr.post(`/api/timeoff/requests/${NB1}/cancel`, { reason: 'Sai sót' }); ok(r.status === 200 && /Nghỉ bù/.test(r.data.refund_text), 'Phòng HCTH hủy đơn đã duyệt: hoàn đúng quỹ nghỉ bù', r.data);
led = (await st.get('/api/timeoff/ledger')).data.rows;
ok(led.some((x) => x.kind === 'refund' && x.request_id === NB1 && x.fund === 'comp' && x.days === 0.5), 'Nhật ký ghi hoàn 0,5 ngày nghỉ bù');
r = await st.get(`/api/timeoff/ledger?user_id=${other.user.id}`); ok(r.status === 403, 'Nhân viên không xem nhật ký của người khác (403)');
r = await hr.get(`/api/timeoff/ledger?user_id=${st.user.id}`); ok(r.status === 200 && r.data.rows.length >= 3, 'Phòng HCTH xem nhật ký của nhân viên');
r = await hr.get(`/api/timeoff/ledger/report?year=${TODAY.slice(0, 4)}`); ok(r.status === 200 && r.data.summary.length > 0, 'Báo cáo biến động (JSON) có tổng hợp');
let raw = await hr('GET', `/api/timeoff/ledger/report?year=${TODAY.slice(0, 4)}&format=xlsx`, undefined, { raw: true });
ok(raw.status === 200 && raw.buf.slice(0, 2).toString() === 'PK', 'Xuất Excel báo cáo biến động (.xlsx)');
r = await st.get('/api/timeoff/ledger/report'); ok(r.status === 403, 'Nhân viên không xem báo cáo biến động toàn cơ quan (403)');

console.log('\n== Chính sách quỹ phép: cộng dồn, điều chỉnh, kết chuyển có trần');
r = await hr.put(`/api/timeoff/balances/${st.user.id}`, { year: Number(TODAY.slice(0, 4)), adjustment: 1.5, note: 'Bù phép' });
ok(r.status === 200 && r.data.adjustment === 1.5, 'Điều chỉnh quỹ phép');
led = (await st.get('/api/timeoff/ledger')).data.rows; ok(led.some((x) => x.kind === 'adjust' && x.days === 1.5), 'Điều chỉnh được ghi nhật ký');
r = await hr.put('/api/timeoff/settings', { accrual_mode: 'monthly' }); ok(r.status === 200 && r.data.accrual, 'Đổi sang cộng dồn hằng tháng, chạy đồng bộ', r.data.accrual);
r = await st.get('/api/timeoff/balances'); ok(r.data.accrual_mode === 'monthly' && r.data.annual <= r.data.annual_full, 'Quỹ phép theo cộng dồn (đã cộng không vượt phép năm)', { annual: r.data.annual, full: r.data.annual_full });
r = await hr.post('/api/timeoff/balances/accrue'); ok(r.status === 200 && r.data.mode === 'monthly', 'Chạy cộng dồn thủ công', r.data);
r = await st.post('/api/timeoff/balances/accrue'); ok(r.status === 403, 'Nhân viên không chạy cộng dồn (403)');
await hr.put('/api/timeoff/settings', { accrual_mode: 'annual', carry_max: 5 });
r = await hr.post('/api/timeoff/balances/carry-over', { from_year: Number(TODAY.slice(0, 4)) });
ok(r.status === 200 && r.data.max_days === 5 && r.data.capped > 0, 'Kết chuyển phép tồn theo trần cấu hình 5 ngày', r.data);
r = await st.get(`/api/timeoff/balances?year=${Number(TODAY.slice(0, 4)) + 1}`); ok(r.data.carried_over === 5, 'Năm sau nhận đúng 5 ngày phép tồn', r.data.carried_over);
await hr.put('/api/timeoff/settings', { carry_max: null });

// ── Phép thâm niên: nhiều cách tính (chỉ cổng Rust; bản Node bỏ qua sạch) ──
{
  const cfg = (await hr.get('/api/timeoff/settings')).data;
  ok(E.LA_RUST !== true || 'seniority_mode' in cfg, 'Ở lượt cổng Rust thì khối phép thâm niên BẮT BUỘC phải chạy', { leg: process.env.CONTRACT_LEG });
  if ('seniority_mode' in cfg) {
    ok(cfg.seniority_mode === 'step', 'Mặc định tính thâm niên theo "cứ đủ N năm thêm 01 ngày" (Điều 114)');
    r = await hr.put('/api/timeoff/settings', { seniority_mode: 'xyz' }); ok(r.status === 400, 'Cách tính thâm niên lạ bị từ chối', r.data);
    r = await hr.put('/api/timeoff/settings', { seniority_mode: 'table' }); ok(r.status === 400, 'Chọn bảng bậc mà chưa nhập bậc nào thì từ chối', r.data);
    r = await hr.put('/api/timeoff/settings', { seniority_table: [{ years: 3, days: 40 }] }); ok(r.status === 400, 'Số ngày cộng thêm vượt trần bị từ chối', r.data);
    r = await hr.put('/api/timeoff/settings', { seniority_table: [{ years: 3, days: 1 }, { years: 3, days: 2 }] }); ok(r.status === 400, 'Trùng mốc năm bị từ chối', r.data);
    r = await hr.put('/api/timeoff/settings', { seniority_table: [{ years: 5, days: 2 }, { years: 3, days: 1 }, { years: 10, days: 4 }] });
    ok(r.status === 200, 'Nhập bảng bậc thâm niên');
    const sap = (await hr.get('/api/timeoff/settings')).data.seniority_table;
    ok(Array.isArray(sap) && sap.map((x) => x.years).join(',') === '3,5,10', 'Bảng bậc được sắp theo mốc năm tăng dần', sap);

    // So hai cách tính TRÊN CÙNG MỘT NGƯỜI — phải có ngày vào làm thì mới có thâm niên để so.
    const ent = async () => (await st.get('/api/timeoff/balances')).data;
    const namNay = Number(TODAY.slice(0, 4));
    const vaoLam = `${namNay - 7}-01-10`;
    r = await admin.put(`/api/admin/users/${st.user.id}`, { joined_at: vaoLam });
    ok(r.status === 200, 'Đặt ngày vào làm 7 năm trước để tính thâm niên', r.data);
    let b = await ent();
    const namLam = b.service_years ?? b.serviceYears;
    ok(namLam === 7, 'Quỹ phép tính ra đúng 7 năm công tác', { namLam, joined_at: b.joined_at });
    if (typeof namLam === 'number') {
      await hr.put('/api/timeoff/settings', { seniority_mode: 'step', seniority_step_years: 5 });
      const theoStep = (await ent()).seniority;
      ok(theoStep === Math.floor(namLam / 5), `Cách "cứ đủ 5 năm": ${namLam} năm làm ⇒ ${Math.floor(namLam / 5)} ngày`, { seniority: theoStep, namLam });
      await hr.put('/api/timeoff/settings', { seniority_mode: 'table' });
      const mong = namLam >= 10 ? 4 : namLam >= 5 ? 2 : namLam >= 3 ? 1 : 0;
      const theoBang = (await ent()).seniority;
      ok(theoBang === mong, `Cách "bảng bậc": ${namLam} năm làm ⇒ ${mong} ngày`, { seniority: theoBang, namLam });
      await hr.put('/api/timeoff/settings', { seniority_max: 1 });
      ok((await ent()).seniority === Math.min(mong, 1), 'Trần ngày phép thâm niên chặn đúng', (await ent()).seniority);
      await hr.put('/api/timeoff/settings', { seniority_max: null, seniority_mode: 'off' });
      ok((await ent()).seniority === 0, 'Tắt thâm niên thì không cộng ngày nào');
    }
    await hr.put('/api/timeoff/settings', { seniority_mode: 'step', seniority_table: [] });
  }
}

// ── Trường khai báo riêng từng loại nghỉ (chỉ cổng Rust; bản Node bỏ qua sạch) ──
{
  // ── Luồng duyệt NHIỀU BƯỚC theo loại nghỉ (dòng 544; chỉ cổng Rust) ──────────────────
  {
    const rLoai = await hr.post('/api/timeoff/types', { code: 'B3', name: 'Nghỉ duyệt nhiều bước', kind: 'leave', paid: 1, fund_mode: 'none', approver_rule: 'steps' });
    const B3 = (await hr.get('/api/timeoff/types')).data.find((t) => t.code === 'B3') || {};
    const dòB = B3.id ? await hr.get(`/api/timeoff/types/${B3.id}/steps`) : { status: 0 };
    ok(E.LA_RUST !== true || (dòB.status === 200 && Array.isArray(dòB.data)), 'Ở lượt cổng Rust thì khối luồng duyệt nhiều bước BẮT BUỘC phải chạy', { status: dòB.status, leg: process.env.CONTRACT_LEG });
    if (dòB.status === 200 && Array.isArray(dòB.data)) {
      ok(rLoai.status === 200 && dòB.data.length === 0, 'Loại nghỉ nhiều bước: mới tạo thì chưa có bước nào', { tao: rLoai.status, so: dòB.data.length });
      ok((await st.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 1, level: 'head' })).status === 403, 'Nhân viên không đặt bước duyệt (403)');
      ok((await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 1, level: 'khong-co-cap-nay' })).status === 400, 'Cấp duyệt lạ bị từ chối');
      ok((await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 0, level: 'head' })).status === 400, 'Thứ tự bước ngoài khoảng bị từ chối');
      ok((await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 1, level: 'user' })).status === 400, 'Bước giao người chỉ định mà không chọn người bị từ chối');
      r = await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 1, level: 'head', note: 'Phòng xem xét trước' });
      ok(r.status === 200, 'Đặt bước 1: Phụ trách phòng', r.data);
      const b1 = r.data.id;
      ok((await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 1, level: 'director' })).status === 400, 'Trùng thứ tự bước bị từ chối');
      r = await hr.post(`/api/timeoff/types/${B3.id}/steps`, { seq: 2, level: 'director', min_days: 2 });
      ok(r.status === 200, 'Đặt bước 2: Giám đốc, chỉ áp dụng từ 2 ngày trở lên', r.data);
      r = await hr.get(`/api/timeoff/types/${B3.id}/steps`);
      ok(r.data.length === 2 && r.data[0].seq === 1 && r.data[0].note === 'Phòng xem xét trước' && r.data[1].min_days === 2, 'Danh sách bước đúng thứ tự, kèm ngưỡng ngày', r.data);

      // Đơn NGẮN (1 ngày): ngưỡng 2 ngày của bước 2 chưa chạm, nên chỉ một bước.
      const Dn = nextWork(TODAY, 14);
      r = await st.post('/api/timeoff/requests', { type_id: B3.id, from_date: Dn, to_date: Dn, reason: 'Việc nhà' });
      ok(r.status === 200 && r.data.approver_id === boss.user.id, 'Đơn 1 ngày: bước đầu là Phụ trách phòng', { ap: r.data.approver_id, boss: boss.user.id });
      const Rn = r.data.id;
      r = await boss.post(`/api/timeoff/requests/${Rn}/approve`, { note: 'Đồng ý' });
      ok(r.status === 200 && r.data.approved !== false, 'Đơn ngắn: bước 1 duyệt là xong, không chuyển tiếp', r.data);
      ok((await st.get(`/api/timeoff/requests/${Rn}`)).data.status === 'approved', 'Đơn ngắn đã duyệt hẳn');

      // Đơn DÀI (3 ngày làm việc): qua đủ hai bước.
      const Dd = nextWork(TODAY, 15); const Dd2 = nextWork(Dd, 2);
      r = await st.post('/api/timeoff/requests', { type_id: B3.id, from_date: Dd, to_date: Dd2, reason: 'Việc gia đình dài ngày' });
      ok(r.status === 200 && r.data.days === 3 && r.data.approver_id === boss.user.id, 'Đơn 3 ngày: vẫn bắt đầu ở Phụ trách phòng', { ngay: r.data.days, ap: r.data.approver_id });
      const Rd = r.data.id;
      ok((await hr.post(`/api/timeoff/requests/${Rd}/approve`, {})).status === 403, 'Người không ở bước hiện tại thì không duyệt được');
      r = await boss.post(`/api/timeoff/requests/${Rd}/approve`, { note: 'Phòng đồng ý' });
      ok(r.status === 200 && r.data.approved === false && r.data.step === 2 && r.data.next_approver === dir.user.id, 'Duyệt bước 1 thì CHUYỂN sang Giám đốc, chưa duyệt hẳn', r.data);
      r = await st.get(`/api/timeoff/requests/${Rd}`);
      ok(r.data.status === 'pending' && r.data.approver_id === dir.user.id && r.data.step_seq === 2, 'Đơn vẫn chờ duyệt, người duyệt đã đổi sang Giám đốc', { tt: r.data.status, ap: r.data.approver_id, b: r.data.step_seq });
      ok(r.data.steps.length === 2 && r.data.steps[0].decision === 'approve' && r.data.steps[0].note === 'Phòng đồng ý' && !r.data.steps[1].decision, 'Chi tiết đơn ghi rõ bước nào đã duyệt, bước nào đang chờ', r.data.steps);
      r = await dir.post(`/api/timeoff/requests/${Rd}/approve`, { note: 'Giám đốc đồng ý' });
      ok(r.status === 200 && r.data.approved !== false, 'Giám đốc duyệt bước cuối', r.data);
      r = await st.get(`/api/timeoff/requests/${Rd}`);
      ok(r.data.status === 'approved' && r.data.steps.every((x) => x.decision === 'approve'), 'Hết chuỗi bước thì đơn mới được duyệt hẳn', r.data.steps);

      // Từ chối ở bước đầu: đơn hỏng luôn, không đi tiếp.
      const Dt = nextWork(TODAY, 18); const Dt2 = nextWork(Dt, 2);
      r = await st.post('/api/timeoff/requests', { type_id: B3.id, from_date: Dt, to_date: Dt2, reason: 'Thử từ chối' });
      const Rt = r.data.id;
      r = await boss.post(`/api/timeoff/requests/${Rt}/reject`, { reason: 'Phòng đang thiếu người' });
      ok(r.status === 200, 'Từ chối ở bước 1', r.data);
      r = await st.get(`/api/timeoff/requests/${Rt}`);
      ok(r.data.status === 'rejected' && r.data.steps[0].decision === 'reject' && r.data.steps.length === 1, 'Từ chối một bước là hỏng cả đơn, không chuyển tiếp', r.data.steps);

      // Gỡ bước: xóa mềm nên đơn cũ vẫn đọc lại được chuỗi bước đã đi.
      ok((await hr.del(`/api/timeoff/steps/${b1}`)).status === 200, 'Gỡ bước duyệt');
      ok((await hr.get(`/api/timeoff/types/${B3.id}/steps`)).data.length === 1, 'Gỡ rồi thì bước không còn trong cấu hình');
      ok((await st.get(`/api/timeoff/requests/${Rd}`)).data.steps.length === 2, 'Đơn cũ vẫn tra lại được chuỗi bước đã đi qua');
    }
  }

  // Loại nghỉ RIÊNG cho khối này: loại VS ở trên bị giới hạn 1 đơn/tháng nên đơn thứ hai bị từ
  // chối vì lý do khác, làm phép kiểm phần khai thêm trông như đạt/hỏng nhầm chỗ.
  const rKT = await hr.post('/api/timeoff/types', { code: 'KT', name: 'Việc riêng có khai thêm', kind: 'leave', paid: 1, fund_mode: 'none' });
  const VS = (await hr.get('/api/timeoff/types')).data.find((t) => t.code === 'KT') || {};
  const dò = VS.id ? await hr.get(`/api/timeoff/types/${VS.id}/fields`) : { status: 0 };
  ok(E.LA_RUST !== true || (dò.status === 200 && Array.isArray(dò.data)), 'Ở lượt cổng Rust thì khối trường khai báo riêng BẮT BUỘC phải chạy', { status: dò.status, leg: process.env.CONTRACT_LEG });
  if (dò.status === 200 && Array.isArray(dò.data)) {
    ok(rKT.status === 200, 'Thêm loại nghỉ riêng để kiểm phần khai thêm', rKT.data);
    ok(dò.data.length === 0, 'Loại nghỉ mới chưa có trường khai báo nào');
    r = await st.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'Quan hệ thân nhân' });
    ok(r.status === 403, 'Nhân viên không khai báo được trường (403)');
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: '' });
    ok(r.status === 400, 'Thiếu tên trường bị từ chối');
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'x', type: 'file' });
    ok(r.status === 400, 'Kiểu trường lạ bị từ chối', r.data);
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'x', type: 'select', options: '' });
    ok(r.status === 400, 'Danh sách chọn rỗng bị từ chối', r.data);
    r = await hr.post('/api/timeoff/types/999999/fields', { label: 'x' });
    ok(r.status === 404, 'Loại nghỉ không có thì không khai báo trường');

    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'Quan hệ thân nhân', type: 'select', options: 'Cha mẹ\nVợ chồng\nCon', required: true, sort_order: 1 });
    ok(r.status === 200 && r.data.id, 'Khai báo trường bắt buộc dạng danh sách chọn', r.data);
    const fQH = r.data.id;
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'Số điện thoại liên hệ', type: 'text', sort_order: 2 });
    const fSDT = r.data.id;
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'Ngày giỗ', type: 'date', sort_order: 3 });
    const fNgay = r.data.id;
    r = await hr.post(`/api/timeoff/types/${VS.id}/fields`, { label: 'Số người đi cùng', type: 'number', sort_order: 4 });
    const fSo = r.data.id;
    r = await st.get(`/api/timeoff/types/${VS.id}/fields`);
    ok(r.data.length === 4 && r.data[0].label === 'Quan hệ thân nhân' && r.data[0].required === 1, 'Nhân viên xem được danh sách trường phải khai, đúng thứ tự', r.data.map((x) => x.label));
    r = await hr.get(`/api/timeoff/types/${PN.id}/fields`);
    ok(r.data.length === 0, 'Trường khai báo RIÊNG từng loại: loại nghỉ phép năm không bị dính');

    // Ngày RIÊNG cho khối này: nextWork(TODAY, 9) đã bị phần bàn giao ở dưới dùng, trùng ngày thì
    // đơn bên đó bị từ chối vì chồng lịch và hỏng phép kiểm KHÔNG liên quan.
    const D9 = nextWork(TODAY, 12);
    const donVS = (body) => st.post('/api/timeoff/requests', { type_id: VS.id, from_date: D9, to_date: D9, reason: 'Việc gia đình', ...body });
    r = await donVS({});
    ok(r.status === 400 && /Quan hệ thân nhân/.test(r.data.error || ''), 'Không khai trường bắt buộc thì không nộp được đơn', r.data);
    r = await donVS({ fields: { [fQH]: 'Anh em họ' } });
    ok(r.status === 400 && /danh sách/.test(r.data.error || ''), 'Giá trị ngoài danh sách chọn bị từ chối', r.data);
    r = await donVS({ fields: { [fQH]: 'Cha mẹ', [fNgay]: '31/12/2026' } });
    ok(r.status === 400 && /YYYY-MM-DD/.test(r.data.error || ''), 'Ngày sai dạng bị từ chối', r.data);
    r = await donVS({ fields: { [fQH]: 'Cha mẹ', [fSo]: 'hai người' } });
    ok(r.status === 400 && /phải là số/.test(r.data.error || ''), 'Số không hợp lệ bị từ chối', r.data);
    r = await donVS({ fields: { [fQH]: 'Cha mẹ', 999999: 'x' } });
    ok(r.status === 400 && /không thuộc/.test(r.data.error || ''), 'Trường không thuộc loại nghỉ này bị từ chối', r.data);
    r = await donVS({ fields: 'Cha mẹ' });
    ok(r.status === 400, 'Phần khai thêm không phải đối tượng bị từ chối', r.data);

    r = await donVS({ fields: { [fQH]: 'Vợ chồng', [fSDT]: '0909000111', [fSo]: 2 } });
    ok(r.status === 200, 'Nộp đơn kèm phần khai thêm', r.data);
    const donId = r.data.id;
    r = await st.get(`/api/timeoff/requests/${donId}`);
    const khai = r.data.fields || [];
    ok(khai.length === 3 && khai[0].label === 'Quan hệ thân nhân' && khai[0].value === 'Vợ chồng', 'Chi tiết đơn trả đúng phần khai thêm, đúng thứ tự', khai);
    ok(khai.some((x) => x.label === 'Số người đi cùng' && x.value === '2'), 'Giá trị số được ghi lại', khai);
    r = await bich.get(`/api/timeoff/requests/${donId}`);
    ok(r.status === 403, 'Người ngoài không xem được đơn, nên cũng không thấy phần khai thêm', r.status);

    r = await st.put(`/api/timeoff/fields/${fSDT}`, { label: 'x' });
    ok(r.status === 403, 'Nhân viên không sửa được trường (403)');
    r = await hr.put(`/api/timeoff/fields/${fSDT}`, { label: 'Số điện thoại khi cần', type: 'text', sort_order: 2 });
    ok(r.status === 200, 'Sửa tên trường');
    r = await hr.del(`/api/timeoff/fields/${fNgay}`);
    ok(r.status === 200, 'Xóa trường không còn hỏi nữa');
    r = await hr.get(`/api/timeoff/types/${VS.id}/fields`);
    ok(r.data.length === 3 && !r.data.some((x) => x.id === fNgay), 'Trường đã xóa không hỏi ở đơn mới');
    r = await st.get(`/api/timeoff/requests/${donId}`);
    ok((r.data.fields || []).length === 3, 'Đơn cũ vẫn tra lại được giá trị đã khai (xóa mềm)', r.data.fields);
    r = await hr.del(`/api/timeoff/fields/${fNgay}`);
    ok(r.status === 404, 'Xóa trường đã xóa thì báo không tìm thấy');
  }
}

console.log('\n== Khóa đơn theo kỳ chốt công');
const LM = prevMonth(MONTH, 2); const LD = `${LM}-15`; const LDw = isWk(LD) ? LD : nextWork(LD, 1);
r = await hr.post('/api/timeoff/requests', { user_id: st.user.id, type_id: PN.id, from_date: LDw, to_date: LDw, reason: 'Bổ sung', relax_deadline: true });
ok(r.status === 200, 'Phòng HCTH tạo hộ đơn tháng cũ', r.data); const LQ = r.data.id;
r = await hr.post('/api/attendance/timesheet/lock', { month: LM }); ok(r.status === 200, `Chốt bảng công tháng ${LM}`, r.data);
r = await st.post(`/api/timeoff/requests/${LQ}/cancel`, {}); ok(r.status === 400 && /chốt/.test(r.data.error), 'Nhân viên không hủy được đơn thuộc tháng đã chốt (thông báo rõ lý do)', r.data);
r = await dir.post(`/api/timeoff/requests/${LQ}/approve`, {}); ok(r.status === 400 && /chốt/.test(r.data.error), 'Người duyệt không duyệt được đơn thuộc tháng đã chốt');
r = await st.post('/api/timeoff/requests', { type_id: PN.id, from_date: LDw, to_date: LDw, is_urgent: true, reason: 'x' }); ok(r.status === 400, 'Không tạo được đơn mới vào tháng đã chốt');
r = await st.get(`/api/timeoff/requests/${LQ}`); ok(r.data.period && r.data.perm.cancel === false, 'Chi tiết đơn báo kỳ đã chốt, ẩn thao tác');
r = await hr.post(`/api/timeoff/requests/${LQ}/cancel`, { reason: 'Điều chỉnh sau chốt' }); ok(r.status === 200, 'Người có quyền mở khóa kỳ (Phòng HCTH) vẫn hủy được');
await hr.post('/api/attendance/timesheet/unlock', { month: LM, reason: 'Kiểm thử' });

console.log('\n== Lịch tổng quan, mẫu in .docx');
r = await st.get(`/api/timeoff/overview?from=${MONTH}-01`); ok(r.status === 200 && r.data.users.length > 10 && r.data.can_create === false, 'Lịch tổng quan: nhân viên xem được, không tạo hộ');
ok(!r.data.items.some((x) => 'reason' in x), 'Lịch tổng quan không trả lý do nghỉ');
r = await hr.get(`/api/timeoff/overview?from=${MONTH}-01&department_id=${U.depts.HCTH}`); ok(r.data.can_create === true && r.data.users.every((u) => u.department_id === U.depts.HCTH || u.department_id === U.depts.TTD), 'Lọc theo phòng; Phòng HCTH được tạo hộ');
r = await st.get('/api/timeoff/templates/variables'); ok(r.data.variables.some((v) => v.key === 'ho_ten') && r.data.variables.some((v) => v.key === 'nguoi_duyet'), 'Danh sách biến mẫu in');
raw = await st('GET', '/api/timeoff/templates/sample', undefined, { raw: true }); ok(raw.status === 200 && raw.buf.slice(0, 2).toString() === 'PK', 'Tải mẫu gợi ý .docx');
const fd = new FormData(); fd.append('files', new Blob([raw.buf]), 'mau-don.docx');
const up = await hr('POST', '/api/files', fd); ok(up.status === 200, 'Tải tệp mẫu lên');
r = await st.post('/api/timeoff/templates', { name: 'Mẫu thử', file_id: up.data[0].id }); ok(r.status === 403, 'Nhân viên không thêm mẫu (403)');
r = await hr.post('/api/timeoff/templates', { name: 'Mẫu đơn nghỉ phép', file_id: up.data[0].id, type_codes: ['PN'], is_default: true });
ok(r.status === 200 && r.data.placeholders.includes('ho_ten'), 'Phòng HCTH thêm mẫu Word (đọc được biến)', r.data);
const TPL = r.data.id;
const fd2 = new FormData(); fd2.append('files', new Blob([Buffer.from('khong phai docx')]), 'sai.docx');
const up2 = await hr('POST', '/api/files', fd2);
r = await hr.post('/api/timeoff/templates', { name: 'Sai', file_id: up2.data[0].id }); ok(r.status === 400, 'Tệp không phải .docx hợp lệ bị từ chối', r.data);
raw = await st('GET', `/api/timeoff/requests/${H1}/docx`, undefined, { raw: true });
ok(raw.status === 200 && raw.buf.slice(0, 2).toString() === 'PK', 'In đơn ra .docx theo mẫu');
raw = await other('GET', `/api/timeoff/requests/${H1}/docx`, undefined, { raw: true }); ok(raw.status === 403, 'Người không có quyền xem đơn không in được (403)');
r = await hr.put(`/api/timeoff/templates/${TPL}`, { name: 'Mẫu đơn nghỉ phép năm', active: true }); ok(r.status === 200, 'Sửa mẫu');
r = await hr.del(`/api/timeoff/templates/${TPL}`); ok(r.status === 200, 'Xóa mẫu');

// ======================================================================= CHẤM CÔNG
console.log('\n== Chấm công theo vị trí');
r = await st.post('/api/attendance/locations', { name: 'x', lat: 10, lng: 106, radius: 100 }); ok(r.status === 403, 'Nhân viên không khai báo địa điểm (403)');
r = await hr.post('/api/attendance/locations', { name: 'Trụ sở', lat: 100, lng: 106, radius: 100 }); ok(r.status === 400, 'Vĩ độ sai bị từ chối');
r = await hr.post('/api/attendance/locations', { name: 'Trụ sở Ban', address: 'Phường Bình Quới', lat: 10.8231, lng: 106.7297, radius: 200 }); ok(r.status === 200, 'Khai báo địa điểm chấm công'); const LOC = r.data.id;
r = await hr.put(`/api/attendance/locations/${LOC}`, { radius: 250 }); ok(r.status === 200, 'Sửa bán kính địa điểm');
const groups = (await hr.get('/api/attendance/groups')).data; const G = groups[0];
r = await hr.post('/api/attendance/policies', { scope: 'group', target_id: G.id, mode: 'gps', location_ids: [LOC] }); ok(r.status === 200, 'Áp dụng chấm công theo vị trí cho nhóm Bảo vệ');
r = await guard.get('/api/attendance/today'); ok(r.data.needs_gps === true && r.data.policy.source === 'group', 'Bảo vệ: cần vị trí, chính sách theo nhóm');
r = await guard.post('/api/attendance/punch', { kind: 'in' }); ok(r.status === 403 && /vị trí/.test(r.data.error), 'Không gửi vị trí: bị từ chối, thông báo dễ hiểu', r.data);
r = await guard.post('/api/attendance/punch', { kind: 'in', lat: 10.86, lng: 106.76, accuracy: 15 }); ok(r.status === 403 && /cách/.test(r.data.error), 'Ngoài bán kính: bị từ chối, báo khoảng cách');
r = await guard.post('/api/attendance/punch', { kind: 'in', lat: 10.8232, lng: 106.7298, accuracy: 500 }); ok(r.status === 403 && /sai số/.test(r.data.error), 'Sai số vị trí quá lớn bị từ chối');
r = await guard.post('/api/attendance/punch', { kind: 'in', lat: 10.8232, lng: 106.7298, accuracy: 15 }); ok(r.status === 200, 'Trong bán kính: chấm công thành công', r.data.error);
r = await hr.get(`/api/attendance/punches?user_id=${guard.user.id}`); ok(r.data.length && r.data[0].ip, 'Lần chấm được lưu');
r = await hr.post('/api/attendance/policies', { scope: 'user', target_id: guard2.user.id, mode: 'none' }); ok(r.status === 200, 'Áp dụng riêng từng người (không giới hạn)');
r = await guard2.get('/api/attendance/today'); ok(r.data.policy.source === 'user' && r.data.needs_gps === false, 'Chính sách riêng người ưu tiên hơn nhóm');
r = await st.post('/api/attendance/punch', { kind: 'in' }); ok(r.status === 200, 'Mặc định theo dải IP (chưa giới hạn): chấm công được');
r = await hr.get('/api/attendance/policies'); ok(r.data.rows.length === 2, 'Danh sách áp dụng riêng');
r = await hr.del(`/api/attendance/policies/${r.data.rows.find((x) => x.scope === 'user').id}`); ok(r.status === 200, 'Bỏ áp dụng riêng');

console.log('\n== Làm thêm giờ: quy đổi, hệ số, giờ thực tế, nghỉ bù');
const SAT = prevSat(TODAY);
r = await st.get(`/api/attendance/overtime/preview?date=${SAT}&start_time=18:00&end_time=23:30&comp_choice=pay`);
ok(r.status === 200 && r.data.day_type === 'weekend' && r.data.compute.split.night.weekend === 1.5 && r.data.compute.weighted === 12.05, 'Thứ Bảy 18:00–23:30: 4 giờ × 200% + 1,5 giờ đêm × 270% = 12,05 giờ quy đổi', r.data.compute);
r = await st.post('/api/attendance/overtime', { date: SAT, start_time: '18:00', end_time: '23:30', reason: 'Trực hồ sơ', comp_choice: 'comp' }); ok(r.status === 200, 'Đăng ký làm thêm chọn nghỉ bù'); const OT1 = r.data.id;
r = await st.post(`/api/attendance/overtime/${OT1}/approve`, {}); ok(r.status === 403, 'Người đăng ký không tự duyệt');
r = await boss.post(`/api/attendance/overtime/${OT1}/approve`, {}); ok(r.status === 200 && r.data.comp && r.data.comp.hours === 5.5, 'Duyệt: chuyển 5,5 giờ sang quỹ nghỉ bù', r.data);
r = await st.get('/api/timeoff/comp'); const compBefore = r.data.available; ok(r.data.grants.some((g) => g.source_type === 'overtime' && g.source_id === OT1), 'Quỹ nghỉ bù có khoản từ làm thêm giờ');
r = await st.post(`/api/attendance/overtime/${OT1}/confirm-actual`, {}); ok(r.status === 403, 'Người làm thêm không tự xác nhận giờ thực tế');
r = await st.post(`/api/attendance/overtime/${OT1}/actual`, { start_time: '18:00', end_time: '22:00' }); ok(r.status === 200 && r.data.punch_check, 'Khai giờ thực tế, có đối chiếu chấm công', r.data.punch_check && r.data.punch_check.findings);
r = await boss.get(`/api/attendance/overtime?scope=approve&actual=declared`); ok(r.data.some((x) => x.id === OT1), 'Danh sách chờ xác nhận giờ thực tế của người duyệt');
r = await boss.post(`/api/attendance/overtime/${OT1}/confirm-actual`, { start_time: '18:00', end_time: '22:00' }); ok(r.status === 200 && r.data.comp.hours === 4, 'Xác nhận giờ thực tế 4 giờ: nghỉ bù cập nhật', r.data);
r = await st.get('/api/timeoff/comp'); ok(Math.abs(compBefore - r.data.available - 0.1875) < 1e-6, 'Quỹ nghỉ bù giảm 1,5 giờ theo giờ thực tế', { before: compBefore, after: r.data.available });
const WD = prevWork(TODAY);
r = await st.post('/api/attendance/overtime', { date: WD, start_time: '17:30', end_time: '23:00', reason: 'Hoàn thiện báo cáo', comp_choice: 'pay' }); const OT2 = r.data.id;
r = await boss.post(`/api/attendance/overtime/${OT2}/approve`, {}); ok(r.status === 200 && !r.data.comp, 'Duyệt làm thêm trả tiền (không cộng nghỉ bù)');
r = await hr.get(`/api/attendance/month-summary?month=${WD.slice(0, 7)}`);
let row = r.data.rows.find((x) => x.user_id === st.user.id);
ok(r.status === 200 && ['open', 'locked', 'approved'].includes(r.data.status) && r.data.ym === WD.slice(0, 7), 'monthSummary(ym) trả { ym, status, rows }', { ym: r.data.ym, status: r.data.status });
const keys = ['user_id', 'standard_days', 'work_days', 'paid_leave_days', 'unpaid_leave_days', 'ot_hours', 'ot_hours_weighted', 'late_count', 'late_minutes'];
ok(row && keys.every((k) => k in row) && ['normal', 'weekend', 'holiday', 'night'].every((k) => k in row.ot_hours), 'Dòng monthSummary đủ trường theo chữ ký nhóm Lương', row);
if (SAT.slice(0, 7) === WD.slice(0, 7)) ok(row.ot_hours.normal === 4.5 && row.ot_hours.night === 1 && row.ot_hours_weighted === 8.85, 'Ngày thường 17:30–23:00 trả tiền: 4,5 giờ × 150% + 1 giờ đêm × 210% = 8,85', row.ot_hours);
else ok(row.ot_hours.normal >= 4.5, 'Giờ làm thêm ngày thường được tính', row.ot_hours);
// --- Làm việc THEO GIỜ: giờ công chuẩn theo lịch ca + giờ công thực tế (dòng 576/616; chỉ cổng Rust)
// Nhận biết cổng Rust bằng một tuyến Rust-only KHÔNG liên quan (trường khai riêng của loại nghỉ,
// dòng 631) — lấy chính thứ cần kiểm ra dò thì khi nó hỏng lại tưởng "đang chạy vào Node" rồi bỏ qua êm.
{
  const laRust = (await hr.get(`/api/timeoff/types/${VS.id}/fields`)).status === 200;
  if (laRust) {
    // CANH ĐIỀU KIỆN DÒ: đã là cổng Rust thì dòng tổng hợp BẮT BUỘC có ba trường giờ công.
    const gio = ['standard_hours', 'work_hours', 'paid_leave_hours'];
    ok(gio.every((k) => k in row), 'Cổng Rust: dòng tổng hợp có giờ công (trượt là khối dưới bị bỏ qua)', row && Object.keys(row));
    if (gio.every((k) => k in row)) {
      ok(Number(row.standard_hours) > 0, 'Giờ công chuẩn của tháng lấy theo lịch ca', row.standard_hours);
      // Giờ công chuẩn phải khớp ngày công chuẩn × số giờ một ca (ca hành chính 8 giờ/ngày).
      const moiCa = Number(row.standard_hours) / Number(row.standard_days);
      ok(moiCa >= 4 && moiCa <= 12, 'Giờ công chuẩn tương ứng số ca trong tháng', { gio: row.standard_hours, ngay: row.standard_days, moiCa });
      ok(Number(row.work_hours) >= 0 && Number(row.work_hours) <= Number(row.standard_hours) + 0.01, 'Giờ công thực tế không vượt giờ công chuẩn', { lam: row.work_hours, chuan: row.standard_hours });
      ok(Number(row.paid_leave_hours) >= 0, 'Có giờ nghỉ có hưởng lương', row.paid_leave_hours);

      // Ngày công và giờ công phải cùng kể một câu chuyện: nghỉ cả tháng thì giờ làm cũng bằng 0.
      const cả = r.data.rows.filter((x) => Number(x.standard_days) > 0);
      ok(cả.every((x) => !(Number(x.work_days) === 0 && Number(x.work_hours) > Number(x.paid_leave_hours) + 0.01)), 'Không ai có 0 ngày công mà vẫn có giờ làm', cả.filter((x) => Number(x.work_days) === 0).map((x) => [x.user_id, x.work_hours]));

      // Dòng 616: bảng lương phải LẤY ĐƯỢC mấy nguồn giờ công này.
      const ds = (await hr.get('/api/payroll/sources')).data;
      if (ds && ds.groups) {
        const att = (ds.groups.find((g) => g.key === 'att') || {}).items || [];
        ok(['att.standard_hours', 'att.work_hours', 'att.paid_leave_hours'].every((k) => att.some((i) => i.key === k)), 'Bảng lương có nguồn dữ liệu theo giờ', att.map((i) => i.key));
        ok(['att.ot_comp_hours', 'att.business_days', 'att.absent_days'].every((k) => att.some((i) => i.key === k)), 'Bảng lương có thêm nguồn nghỉ bù, công tác, nghỉ không phép', att.map((i) => i.key));
      }
    }
  }
}

r = await st.get('/api/attendance/month-summary'); ok(r.status === 403, 'Nhân viên không xem tổng hợp lương toàn cơ quan (403)');
await hr.put('/api/attendance/settings', { ot_limit_block: true });
r = await st.post('/api/attendance/overtime', { date: WD, start_time: '06:00', end_time: '07:00', reason: 'Vượt', comp_choice: 'pay' });
r = await st.post('/api/attendance/overtime', { date: WD, start_time: '00:00', end_time: '05:00', reason: 'Vượt ngày', comp_choice: 'pay' });
ok(r.status === 400 && /Vượt giới hạn/.test(r.data.error), 'Cấu hình chặn: vượt giới hạn giờ/ngày không đăng ký được', r.data);
await hr.put('/api/attendance/settings', { ot_limit_block: false });
r = await hr.post(`/api/attendance/overtime/${OT1}/revoke`, { reason: 'Sai sót' }); ok(r.status === 200, 'Phòng HCTH thu hồi làm thêm đã duyệt');
r = await st.get('/api/timeoff/comp'); ok(r.data.grants.find((g) => g.source_id === OT1).status === 'revoked', 'Khoản nghỉ bù tương ứng bị thu hồi');
r = await hr.put('/api/attendance/settings', { ot_rate_normal: 50 }); ok(r.status === 400, 'Hệ số ngoài khoảng bị từ chối');

console.log('\n== Đề xuất chấm công: giới hạn mỗi tháng; chấm công hộ');
await hr.put('/api/attendance/settings', { correction_month_limit: 2 });
const c1 = await other.post('/api/attendance/corrections', { date: prevWork(TODAY), kind: 'forgot', check_in: '07:30', reason: 'Quên' });
const c2 = await other.post('/api/attendance/corrections', { date: prevWork(prevWork(TODAY)), kind: 'forgot', check_in: '07:30', reason: 'Quên' });
r = await other.post('/api/attendance/corrections', { date: prevWork(prevWork(prevWork(TODAY))), kind: 'forgot', check_in: '07:30', reason: 'Quên' });
const sameMonth = [prevWork(TODAY), prevWork(prevWork(TODAY)), prevWork(prevWork(prevWork(TODAY)))].every((d) => d.slice(0, 7) === MONTH);
ok(c1.status === 200 && c2.status === 200 && (!sameMonth || (r.status === 400 && /tối đa 2/.test(r.data.error))), 'Vượt số lần tự đề xuất chấm công trong tháng bị chặn', r.data);
await hr.put('/api/attendance/settings', { correction_month_limit: 3 });
r = await st.post('/api/attendance/proxy-punch', { user_ids: [other.user.id], date: TODAY, check_in: '07:30', reason: 'x' }); ok(r.status === 403, 'Nhân viên không chấm công hộ (403)');
r = await boss.post('/api/attendance/proxy-punch', { user_ids: [st.user.id, other.user.id], date: prevWork(TODAY), check_in: '07:28', check_out: '17:05', reason: 'Máy chấm công hỏng' });
ok(r.status === 200 && r.data.results.find((x) => x.user_id === st.user.id).ok && !r.data.results.find((x) => x.user_id === other.user.id).ok, 'Trưởng phòng chấm công hộ người mình phụ trách; người ngoài phạm vi bị từ chối', r.data.results);
r = await boss.post('/api/attendance/proxy-punch', { user_ids: [st.user.id], date: addDays(TODAY, 2), check_in: '07:30', reason: 'x' }); ok(r.status === 400, 'Không chấm công hộ cho ngày tương lai');
r = await boss.post('/api/attendance/proxy-punch', { user_ids: [st.user.id], date: TODAY, reason: 'thiếu giờ' }); ok(r.status === 400, 'Thiếu giờ vào/ra bị từ chối');
r = await hr.get(`/api/attendance/proxy-punches?month=${prevWork(TODAY).slice(0, 7)}`); ok(r.data.some((p) => p.user_id === st.user.id && /Máy chấm công hỏng/.test(p.note)), 'Danh sách chấm công hộ có lý do');

console.log('\n== Ca mở, không sẵn sàng, khóa phân ca');
const SH = (await hr.get('/api/attendance/shifts')).data.find((s) => s.code === 'BVN');
const OD = addDays(TODAY, 3);
r = await st.post('/api/attendance/open-shifts', { group_id: G.id, date: OD, shift_id: SH.id, slots: 1 }); ok(r.status === 403, 'Người không phụ trách phân ca không đăng ca mở (403)');
r = await boss.post('/api/attendance/open-shifts', { group_id: G.id, date: OD, shift_id: SH.id, slots: 1, note: 'Thiếu người' }); ok(r.status === 200 && r.data.notified >= 1, 'Người phụ trách đăng ca mở, thông báo thành viên', r.data); const OS = r.data.id;
r = await guard2.post('/api/attendance/unavailability', { from_date: OD, reason: 'Việc gia đình' }); ok(r.status === 200, 'Khai báo không sẵn sàng'); const UN = r.data.id;
r = await guard2.post(`/api/attendance/open-shifts/${OS}/claim`, {}); ok(r.status === 400 && /không sẵn sàng/.test(r.data.error), 'Đã khai không sẵn sàng thì không đăng ký ca mở ngày đó');
r = await st.post(`/api/attendance/open-shifts/${OS}/claim`, {}); ok(r.status === 403, 'Người ngoài nhóm không đăng ký ca mở (403)');
r = await guard.post(`/api/attendance/open-shifts/${OS}/claim`, { note: 'Tôi nhận' }); ok(r.status === 200, 'Thành viên đăng ký nhận ca'); const CLM = r.data.id;
r = await guard.get(`/api/attendance/open-shifts?group_id=${G.id}&month=${OD.slice(0, 7)}`); ok(r.data.find((x) => x.id === OS).my_claim.status === 'pending', 'Ca mở hiện trạng thái đăng ký của tôi');
r = await guard.post(`/api/attendance/open-claims/${CLM}/approve`, {}); ok(r.status === 403, 'Người đăng ký không tự chấp nhận');
r = await boss.post(`/api/attendance/open-claims/${CLM}/approve`, {}); ok(r.status === 200 && r.data.filled, 'Người phân ca chấp nhận; ca đủ người');
r = await boss.get(`/api/attendance/schedule?group_id=${G.id}&month=${OD.slice(0, 7)}`);
ok(r.data.cells.some((c) => c.user_id === guard.user.id && c.date === OD && c.shift_id === SH.id && c.status === 'published'), 'Lịch được ghi ca (đã xuất bản)');
ok(r.data.unavailable.some((u) => u.user_id === guard2.user.id && u.reason), 'Người phân ca thấy khai báo không sẵn sàng (kèm lý do)');
r = await boss.put('/api/attendance/schedule', { group_id: G.id, items: [{ user_id: guard2.user.id, date: OD, shift_id: SH.id }] });
ok(r.status === 200 && r.data.warnings.length === 1, 'Phân ca vào ngày không sẵn sàng: có cảnh báo', r.data);
const LK1 = addDays(TODAY, 10); const LK2 = addDays(TODAY, 12);
r = await boss.post('/api/attendance/schedule-locks', { group_id: G.id, from_date: LK1, to_date: LK2, reason: 'Đã chốt lịch trực' }); ok(r.status === 200, 'Khóa phân ca theo khoảng ngày'); const LK = r.data.id;
r = await boss.put('/api/attendance/schedule', { group_id: G.id, items: [{ user_id: guard.user.id, date: addDays(TODAY, 11), shift_id: SH.id }] }); ok(r.status === 400 && /khóa/.test(r.data.error), 'Không phân ca được trong khoảng đã khóa');
r = await boss.post('/api/attendance/open-shifts', { group_id: G.id, date: addDays(TODAY, 11), shift_id: SH.id }); ok(r.status === 400, 'Không đăng ca mở trong khoảng đã khóa');
r = await st.post('/api/attendance/schedule-locks', { from_date: LK1, to_date: LK2 }); ok(r.status === 403, 'Khóa toàn cơ quan chỉ Phòng HCTH (403)');
r = await boss.del(`/api/attendance/schedule-locks/${LK}`); ok(r.status === 200, 'Mở khóa phân ca');
r = await st.del(`/api/attendance/unavailability/${UN}`); ok(r.status === 403, 'Không xóa khai báo của người khác (403)');
r = await guard2.del(`/api/attendance/unavailability/${UN}`); ok(r.status === 200, 'Xóa khai báo không sẵn sàng');

console.log('\n== Xác nhận bảng công');
r = await st.post('/api/attendance/confirmation', { month: MONTH, status: 'comment' }); ok(r.status === 400, 'Có ý kiến mà không ghi nội dung bị từ chối');
r = await st.post('/api/attendance/confirmation', { month: MONTH, status: 'comment', comment: 'Ngày 01 tôi đi công tác' }); ok(r.status === 200, 'Nhân viên gửi ý kiến về bảng công');
r = await other.post('/api/attendance/confirmation', { month: MONTH, status: 'agree' }); ok(r.status === 200, 'Nhân viên đồng ý bảng công');
r = await st.get(`/api/attendance/confirmation?month=${MONTH}`); ok(r.data.mine.status === 'comment' && r.data.can_confirm, 'Tình trạng xác nhận của tôi');
r = await st.get(`/api/attendance/confirmations?month=${MONTH}`); ok(r.status === 403, 'Nhân viên không xem tình trạng xác nhận của người khác (403)');
r = await hr.get(`/api/attendance/confirmations?month=${MONTH}`); ok(r.data.stats.comment === 1 && r.data.stats.agree === 1, 'Phòng HCTH xem tình trạng xác nhận', r.data.stats);
r = await hr.post('/api/attendance/confirmations/remind', { month: MONTH, deadline: addDays(TODAY, 3) }); ok(r.status === 200 && r.data.reminded > 10, 'Nhắc người chưa xác nhận', r.data);
r = await hr.post(`/api/attendance/confirmations/${st.user.id}/respond`, { month: MONTH, response: 'Đã ghi nhận, đề nghị tự đề xuất chấm công' }); ok(r.status === 200, 'Phản hồi ý kiến');
r = await boss.post('/api/attendance/confirmations/remind', { month: MONTH }); ok(r.status === 403, 'Nhắc xác nhận chỉ Phòng HCTH (403)');

console.log('\n== Duyệt bảng công nhiều cấp');
const AM = prevMonth(MONTH, 1);
r = await st.post('/api/attendance/timesheet/lock', { month: AM }); ok(r.status === 403, 'Nhân viên không chốt bảng công (403)');
r = await hr.post('/api/attendance/timesheet/lock', { month: AM, note: 'Chốt' }); ok(r.status === 200, 'Phòng HCTH chốt bảng công (tự ký cấp người lập)');
r = await hr.get(`/api/attendance/timesheet/approvals?month=${AM}`);
ok(r.data.levels[0].status === 'done' && r.data.current === 'dept_head', 'Cấp người lập xong, chuyển trưởng phòng', r.data.levels.map((l) => `${l.key}:${l.status}`));
r = await other.post('/api/attendance/timesheet/approve', { month: AM }); ok(r.status === 403, 'Nhân viên không duyệt bảng công (403)');
r = await hr.get(`/api/attendance/month-summary?month=${AM}`); ok(r.data.status === 'locked', 'monthSummary trả trạng thái locked khi chưa duyệt xong');
for (const c of [boss, bich, dir, hr]) {
  const a = await c.get(`/api/attendance/timesheet/approvals?month=${AM}`);
  if (a.data.current !== 'dept_head') break;
  if (a.data.can.approve) { const x = await c.post('/api/attendance/timesheet/approve', { month: AM, note: 'Đồng ý' }); ok(x.status === 200, `${c.who} duyệt phần phòng mình`, x.data); }
}
// Trưởng các phòng còn lại (CSDL dùng thử nhiều phòng) đăng nhập duyệt phần của mình
r = await hr.get(`/api/attendance/timesheet/approvals?month=${AM}`);
if (r.data.current === 'dept_head') {
  const dirU = (await admin.get('/api/directory/users')).data;
  const heads = [...new Set(r.data.levels.find((l) => l.key === 'dept_head').departments.filter((d) => !d.approved_at && d.head_id).map((d) => d.head_id))];
  for (const hid of heads) {
    const u = dirU.find((x) => x.id === hid); if (!u) continue;
    try { const c = await login(u.username); const x = await c.post('/api/attendance/timesheet/approve', { month: AM }); ok(x.status === 200, `${u.username} duyệt phần phòng mình`, x.data); } catch (e) { console.log('  (bỏ qua)', u.username, e.message); }
  }
  const a = await hr.get(`/api/attendance/timesheet/approvals?month=${AM}`);
  if (a.data.can.approve && a.data.current === 'dept_head') await hr.post('/api/attendance/timesheet/approve', { month: AM });
}
r = await hr.get(`/api/attendance/timesheet/approvals?month=${AM}`); ok(r.data.current === 'hcth', 'Trưởng các phòng duyệt xong, chuyển Phòng HCTH', r.data.current);
r = await dir.post('/api/attendance/timesheet/approve', { month: AM }); ok(r.status === 403, 'Giám đốc chưa đến lượt (403)');
r = await hr.post('/api/attendance/timesheet/approve', { month: AM }); ok(r.status === 200 && r.data.current === 'director', 'Phòng HCTH duyệt, chuyển Giám đốc');
r = await dir.post('/api/attendance/timesheet/approve', { month: AM }); ok(r.status === 200 && r.data.approved, 'Giám đốc duyệt cuối: bảng công “Đã duyệt”');
r = await hr.get(`/api/attendance/month-summary?month=${AM}`); ok(r.data.status === 'approved' && r.data.rows.length > 10, 'monthSummary: approved, số liệu từ bản chốt', r.data.status);
r = await hr.get(`/api/attendance/timesheet/print?month=${AM}&department_id=${U.depts.HCTH}`); ok(r.status === 200 && r.data.signers.length === 4 && r.data.signers.every((s) => s.name), 'Mẫu in bảng công có đủ người ký theo các cấp', r.data.signers);
const RM = prevMonth(MONTH, 3);
await hr.post('/api/attendance/timesheet/lock', { month: RM });
r = await boss.post('/api/attendance/timesheet/reject', { month: RM, reason: 'Sai công ngày 05' }); ok(r.status === 200, 'Trưởng phòng trả lại bảng công');
r = await hr.get(`/api/attendance/timesheet/approvals?month=${RM}`); ok(r.data.status === 'open', 'Bảng bị trả lại được mở lại');

console.log('\n== Ký hiệu bảng công, xuất Excel');
r = await hr.put('/api/attendance/settings', { symbols: { codes: { work: '' }, types: {}, priority: {} } }); ok(r.status === 400, 'Ký hiệu làm việc để trống bị từ chối');
r = await hr.put('/api/attendance/settings', { symbols: { codes: { work: '+', half: '+/2', holiday: 'L', absent: 'V', incomplete: 'T', extra: 'NN', business: 'CT', leave: 'P', ongoing: '…' }, types: { PN: 'P' }, priority: { L: 1, '+': 10 }, marks: false } });
ok(r.status === 200, 'Lưu ký hiệu tùy chỉnh');
r = await hr.get(`/api/attendance/timesheet?month=${AM}`); ok(r.data.legend.some((x) => x.code === '+'), 'Chú giải dùng ký hiệu mới');
raw = await hr('GET', `/api/attendance/timesheet?month=${AM}&format=xlsx`, undefined, { raw: true }); ok(raw.status === 200 && raw.buf.slice(0, 2).toString() === 'PK', 'Xuất Excel bảng công tháng');
await hr.put('/api/attendance/settings', { symbols: { codes: { work: 'x', half: 'x/2', holiday: 'L', absent: 'V', incomplete: 'T', extra: 'NN', business: 'CT', leave: 'P', ongoing: '…' }, types: { PN: 'P', OM: 'Ô', TS: 'TS', KL: 'K', CT: 'CT', NB: 'NB', VR: 'R', HT: 'H' }, priority: { L: 1, TS: 2, 'Ô': 3, K: 4, P: 5, NB: 6, R: 7, H: 8, CT: 9, x: 10 }, marks: true } });

console.log('\n== Tương thích chức năng cũ, KPI, bàn giao');
r = await st.get('/api/attendance/my'); ok(r.status === 200 && r.data.days.length > 27 && r.data.today, 'Chấm công của tôi');
r = await st.get('/api/attendance/violations'); ok(r.status === 200 && Array.isArray(r.data.items), 'Sổ vi phạm cấp cho KPI vẫn hoạt động');
r = await boss.post(`/api/attendance/corrections/${c1.data.id}/approve`, {}); ok(r.status === 403 || r.status === 200, 'Duyệt đề xuất chấm công vẫn hoạt động (theo người duyệt)');
r = await st.get('/api/timeoff/summary'); ok(r.status === 200 && 'actualWorkingDays' in r.data, 'Tổng hợp nghỉ cho KPI vẫn hoạt động');
// Bàn giao: tạo đơn chờ phụ trách phòng duyệt rồi chuyển cho người khác
r = await st.post('/api/timeoff/requests', { type_id: PN.id, unit: 'hour', from_date: nextWork(TODAY, 9), from_time: '08:00', to_time: '09:00', reason: 'Bàn giao' });
const HV = r.data.id; ok(r.data.approver_id === boss.user.id, 'Đơn chờ phụ trách phòng duyệt');
r = await admin.post('/api/admin/handover/preview', { from_user_id: boss.user.id, to_user_id: hr.user.id });
const pv = (r.data.results || []).filter((x) => ['timeoff', 'attendance'].includes(x.module));
ok(r.status === 200 && pv.find((x) => x.module === 'timeoff').count >= 1, 'Xem trước bàn giao đếm đơn chờ duyệt', pv);
r = await admin.post('/api/admin/handover', { from_user_id: boss.user.id, to_user_id: hr.user.id, modules: ['timeoff', 'attendance'] });
ok(r.status === 200 && r.data.results.every((x) => !x.error), 'Thực hiện bàn giao (Nghỉ phép, Chấm công)', r.data.results);
r = await hr.get(`/api/timeoff/requests/${HV}`); ok(r.data.approver_id === hr.user.id && r.data.perm.decide, 'Đơn chuyển sang người nhận bàn giao duyệt');
r = await hr.post(`/api/timeoff/requests/${HV}/approve`, {}); ok(r.status === 200, 'Người nhận bàn giao duyệt được');

console.log('\n== Quyền đọc');
r = await st.get(`/api/timeoff/comp?user_id=${other.user.id}`); ok(r.status === 403, 'Không xem quỹ nghỉ bù người khác (403)');
r = await st.get('/api/attendance/policies'); ok(r.status === 403, 'Không xem danh sách chính sách chấm công (403)');
r = await client('anon')('GET', '/api/timeoff/overview'); ok(r.status === 401, 'Chưa đăng nhập bị từ chối (401)');
summary();
process.exit(stats.fail ? 1 : 0);
