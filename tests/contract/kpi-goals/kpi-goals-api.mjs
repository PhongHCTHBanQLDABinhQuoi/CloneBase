// Kiểm thử API: Đánh giá (so sánh kỳ, đánh giá năm, ma trận 9 ô, sản phẩm công việc) và Mục tiêu (phạm vi xem, khóa cây, đánh giá, bảng điểm, check-in hộ, nhập/xuất Excel)
// Phụ thuộc SQLite: ghi thẳng dữ liệu đánh giá tháng đã phê duyệt vào CSDL thử (DB_PATH).
import { Client, makeTally, otherDeptUser, E } from './client.mjs';
import { DatabaseSync } from 'node:sqlite';
const { buildXlsx } = E.repoRequire(E.repoPath('server/lib/xlsx.js'));
const DB = E.env.DB_PATH;
const t = makeTally();
const isX = (r) => String(r.headers.get('content-type') || '').includes('spreadsheetml');
const U = await E.personas();
const admin = await new Client('admin').login('admin', E.env.ADMIN_PW);
const dir = await new Client('dir').login(U.director.username);
const hr = await new Client('hr').login(U.hr.username);
const mgr = await new Client('mgr').login(U.mgr.username);
const staff = await new Client('staff').login(U.staff.username);
const staff2 = await new Client('staff2').login(U.staff2.username);
// Nhân sự phòng khác (KHTC, tạo mới — tên giả)
const ou = await otherDeptUser(admin, U);
t.ok(ou.created && ou.created.status === 200, 'tạo người dùng phòng khác', ou.created && ou.created.data);
const other = ou.client;
const D_HCTH = U.depts.HCTH; const D_TTD = U.depts.TTD; const D_KHTC = U.depts.KHTC;
const ids = { staff: U.staff.id, staff2: U.staff2.id, mgr: U.mgr.id, hr: U.hr.id, hr2: U.hr2.id, mgrKt: U.mgrKt.id, dir: U.director.id, other: ou.id };

// ---------------- Dữ liệu đánh giá tháng đã phê duyệt (ghi thẳng CSDL thử)
const db = new DatabaseSync(DB);
const now = '2026-07-01 08:00:00';
for (let m = 1; m <= 6; m++) {
  const q = Math.ceil(m / 3); const last = new Date(2026, m, 0).getDate();
  const pid = Number(db.prepare(`INSERT INTO kpi_periods (kind, year, month, quarter, name, from_date, to_date, status, criteria_version, created_at, updated_at) VALUES ('month', 2026, ?, ?, ?, ?, ?, 'locked', 'QD09-2026-v1', ?, ?)`)
    .run(m, q, `Tháng ${String(m).padStart(2, '0')}/2026`, `2026-${String(m).padStart(2, '0')}-01`, `2026-${String(m).padStart(2, '0')}-${last}`, now, now).lastInsertRowid);
  const sc = { [ids.staff]: 80 + m, [ids.staff2]: 92 - m, [ids.mgr]: 88, [ids.hr2]: 60 + m * 2, [ids.mgrKt]: 76 };
  for (const [uid, s] of Object.entries(sc)) {
    const dep = Number(uid) === ids.mgrKt ? D_KHTC : D_HCTH;
    const rk = s >= 90 ? 'HTXS' : s >= 75 ? 'HTT' : s >= 50 ? 'HT' : 'KHT';
    db.prepare(`INSERT INTO kpi_evaluations (period_id, user_id, department_id, form_code, criteria_version, status, official_score, total_score, final_rank, base_rank, result_json, approved_at, created_at, updated_at)
      VALUES (?, ?, ?, '1A_CM', 'QD09-2026-v1', 'approved', ?, ?, ?, ?, '{}', ?, ?, ?)`).run(pid, Number(uid), dep, s, s, rk, rk, now, now, now);
  }
}
// Vi phạm có kỷ luật của staff2 (để kiểm điều kiện năm)
db.prepare(`INSERT INTO kpi_violations (user_id, department_id, date, code, discipline, created_at, updated_at) VALUES (?, ?, '2026-05-10', 'TEST', 1, ?, ?)`).run(ids.staff2, D_HCTH, now, now);

// ================= KPI: cấu hình
let r = await hr.get('/kpi/ext/meta'); t.ok(r.status === 200 && r.data.config.annual.thresholds.HTXS === 90, 'ext meta mặc định', r.data);
r = await staff.put('/kpi/ext/config', { matrix: { perfHigh: 90, perfMid: 75 } }); t.status(r, 403, 'staff không sửa cấu hình');
r = await hr.put('/kpi/ext/config', { annual: { thresholds: { HTXS: 70, HTT: 80, HT: 50 } } }); t.status(r, 400, 'ngưỡng không giảm dần');
r = await hr.put('/kpi/ext/config', { product: { weights: { progress: 40, result: 70 } } }); t.status(r, 400, 'tỷ trọng tổng khác 100');
r = await hr.put('/kpi/ext/config', { matrix: { perfHigh: 90, perfMid: 75 }, annual: { htxsCapPercent: 20 } }); t.status(r, 200, 'hr sửa cấu hình');

// ================= 1. So sánh kỳ
r = await staff.get('/kpi/compare?scope=user&kind=month&from_year=2026&to_year=2026');
t.ok(r.status === 200 && r.data.series[0].points.length === 6 && r.data.series.length === 3, 'staff so sánh cá nhân theo tháng (3 chuỗi)', r.data);
t.ok(r.data.trend.direction === 'up', 'xu hướng tăng', r.data.trend);
r = await staff.get('/kpi/compare?scope=user&kind=quarter&from_year=2026&to_year=2026'); t.ok(r.status === 200 && r.data.series[0].points.length === 2, 'so sánh theo quý', r.data);
r = await staff.get(`/kpi/compare?scope=user&user_id=${ids.staff2}`); t.status(r, 403, 'staff không xem người khác');
r = await staff.get('/kpi/compare?scope=org'); t.status(r, 403, 'staff không xem toàn Ban');
r = await staff.get(`/kpi/compare?scope=dept&dept_id=${D_HCTH}`); t.status(r, 403, 'staff không xem phòng');
r = await mgr.get(`/kpi/compare?scope=dept&dept_id=${D_HCTH}&kind=month&from_year=2026`); t.ok(r.status === 200 && r.data.members.length >= 4, 'trưởng phòng xem phòng mình', r.data);
r = await mgr.get(`/kpi/compare?scope=dept&dept_id=${D_KHTC}`); t.status(r, 403, 'trưởng phòng không xem phòng khác');
r = await mgr.get(`/kpi/compare?scope=user&user_id=${ids.staff}`); t.status(r, 200, 'trưởng phòng xem nhân sự');
r = await hr.get('/kpi/compare?scope=org&kind=quarter&from_year=2026'); t.ok(r.status === 200 && r.data.series[0].points[0].n === 5, 'hr xem toàn Ban', r.data);
r = await hr.get('/kpi/compare?scope=org&from_year=2010'); t.status(r, 400, 'năm không hợp lệ');
r = await hr.req('GET', '/kpi/compare?scope=org&format=xlsx', undefined, { raw: true }); t.ok(r.status === 200 && isX(r), 'xuất Excel so sánh');

// ================= 2. Đánh giá năm
r = await staff.post('/kpi/annual/generate', { year: 2026 }); t.status(r, 403, 'staff không lập phiếu năm');
r = await hr.post('/kpi/annual/generate', { year: 2026 }); t.ok(r.status === 200 && r.data.created >= 20, 'hr lập phiếu năm', r.data);
r = await hr.get('/kpi/annual?year=2026'); t.ok(r.status === 200 && r.data.rows.length >= 20 && r.data.cap, 'danh sách năm (hr)', r.data);
const rowOf = (uid) => r.data.rows.find((x) => x.user_id === uid);
const aStaff = rowOf(ids.staff); const aStaff2 = rowOf(ids.staff2); const aDir = r.data.rows.find((x) => x.is_director);
t.ok(aStaff && aStaff.score === 83.5 && aStaff.computed_rank === 'HTT', 'điểm năm của staff = 83,5 HTT', aStaff);
t.ok(aStaff2 && aStaff2.computed_rank === 'KHT' && aStaff2.reasons.length, 'kỷ luật → KHT', aStaff2);
r = await staff.get('/kpi/annual?year=2026'); t.ok(r.status === 200 && r.data.rows.length === 1 && r.data.cap === null, 'staff chỉ thấy phiếu mình', r.data.rows.length);
r = await staff.get(`/kpi/annual/${aStaff2.id}`); t.status(r, 403, 'staff không xem phiếu người khác');
r = await staff.put(`/kpi/annual/${aStaff.id}/self`, { submit: true }); t.status(r, 400, 'nộp khi chưa có báo cáo');
r = await staff.put(`/kpi/annual/${aStaff.id}/self`, { self_rank: 'XYZ' }); t.status(r, 400, 'xếp loại không hợp lệ');
r = await staff.put(`/kpi/annual/${aStaff.id}/self`, { self_report: 'Hoàn thành tốt nhiệm vụ năm 2026', self_rank: 'HTT' }); t.status(r, 200, 'lưu nháp tự đánh giá');
r = await staff2.put(`/kpi/annual/${aStaff.id}/self`, { self_report: 'x' }); t.status(r, 403, 'người khác không sửa');
r = await mgr.put(`/kpi/annual/${aStaff.id}/review`, { leader_comment: 'Tốt', leader_rank: 'HTT' }); t.status(r, 403, 'chưa nộp thì chưa nhận xét');
r = await staff.put(`/kpi/annual/${aStaff.id}/self`, { submit: true }); t.status(r, 200, 'nộp phiếu năm');
r = await staff2.put(`/kpi/annual/${aStaff.id}/review`, { leader_comment: 'x', leader_rank: 'HTT' }); t.status(r, 403, 'đồng nghiệp không nhận xét');
r = await mgr.put(`/kpi/annual/${aStaff.id}/review`, { leader_comment: '', leader_rank: 'HTT' }); t.status(r, 400, 'nhận xét bắt buộc');
r = await mgr.put(`/kpi/annual/${aStaff.id}/review`, { leader_comment: 'Hoàn thành tốt, chủ động', leader_rank: 'HTT' }); t.status(r, 200, 'trưởng phòng nhận xét');
r = await hr.post(`/kpi/annual/${aStaff.id}/approve`, { final_rank: 'HTT' }); t.status(r, 403, 'HCTH không phê duyệt phiếu nhân viên');
r = await dir.post(`/kpi/annual/${aStaff.id}/approve`, { final_rank: 'HTXS' }); t.status(r, 400, 'khác đề xuất phải nêu căn cứ');
r = await dir.post(`/kpi/annual/${aStaff.id}/return`, { note: 'Bổ sung', to: 'self_submitted' }); t.ok(r.status === 200 && r.data.status === 'self_submitted', 'Giám đốc trả lại lãnh đạo', r.data);
r = await mgr.put(`/kpi/annual/${aStaff.id}/review`, { leader_comment: 'Đã bổ sung', leader_rank: 'HTT' }); t.status(r, 200, 'nhận xét lại');
r = await dir.post(`/kpi/annual/${aStaff.id}/approve`, { final_rank: 'HTT' }); t.status(r, 200, 'Giám đốc phê duyệt');
r = await staff.get(`/kpi/annual/${aStaff.id}`); t.ok(r.status === 200 && r.data.annual.final_rank === 'HTT' && r.data.history.length >= 4, 'xem phiếu đã duyệt', r.data.annual);
r = await dir.post(`/kpi/annual/${aStaff.id}/revoke`, { note: 'Kiểm tra lại' }); t.status(r, 200, 'thu hồi phê duyệt');
r = await dir.post(`/kpi/annual/${aStaff.id}/approve`, { final_rank: 'HTT' }); t.status(r, 200, 'phê duyệt lại');
r = await dir.post('/kpi/annual/bulk-approve', { year: 2026 }); t.status(r, 200, 'phê duyệt hàng loạt');
r = await staff.post('/kpi/annual/bulk-approve', { year: 2026 }); t.status(r, 403, 'staff không phê duyệt hàng loạt');
if (aDir) { r = await dir.get(`/kpi/annual/${aDir.id}`); t.ok(r.status === 200 && r.data.authorityNote, 'phiếu Giám đốc có ghi chú thẩm quyền'); }
r = await hr.req('GET', '/kpi/annual/export?year=2026&format=xlsx', undefined, { raw: true }); t.ok(r.status === 200 && isX(r), 'xuất Excel danh sách năm');
r = await staff.req('GET', '/kpi/annual/export?year=2026&format=xlsx', undefined, { raw: true }); t.ok(r.status === 403, 'staff không xuất danh sách');
r = await hr.post('/kpi/annual/recompute', { year: 2026 }); t.status(r, 200, 'tính lại năm');
r = await dir.get('/kpi/home'); t.status(r, 200, 'kpi home vẫn chạy');
r = await mgr.get('/dashboard/summary'); t.ok(r.status === 200 || r.status === 404, 'tổng quan', r.status);

// ================= 3. Ma trận 9 ô
r = await staff.get('/kpi/matrix'); t.status(r, 403, 'staff không xem ma trận');
r = await hr.get('/kpi/matrix?period=q:2026-1'); t.ok(r.status === 200 && r.data.cells.length === 9 && r.data.people.some((p) => p.score !== null), 'hr xem ma trận quý I', r.data);
r = await mgr.get('/kpi/matrix?period=y:2026'); t.ok(r.status === 200 && r.data.people.every((p) => p.department_id === D_HCTH || p.department_id === D_TTD), 'trưởng phòng chỉ thấy phòng mình', r.data.people.map((p) => p.department_id));
r = await mgr.put('/kpi/matrix/potential', { year: 2026, items: [{ user_id: ids.staff, level: 3, note: 'Có triển vọng' }] }); t.status(r, 200, 'trưởng phòng đánh giá tiềm năng');
r = await mgr.put('/kpi/matrix/potential', { year: 2026, items: [{ user_id: ids.mgr, level: 3 }] }); t.status(r, 403, 'không tự đánh giá tiềm năng');
r = await mgr.put('/kpi/matrix/potential', { year: 2026, items: [{ user_id: ids.mgrKt, level: 2 }] }); t.status(r, 403, 'không đánh giá phòng khác');
r = await mgr.put('/kpi/matrix/potential', { year: 2026, items: [{ user_id: ids.staff, level: 5 }] }); t.status(r, 400, 'mức tiềm năng sai');
r = await dir.put('/kpi/matrix/potential', { year: 2026, items: [{ user_id: ids.mgrKt, level: 2 }, { user_id: ids.staff2, level: 1 }] }); t.status(r, 200, 'Giám đốc đánh giá');
r = await hr.get('/kpi/matrix?period=q:2026-2'); const pst = r.data.people.find((p) => p.user_id === ids.staff);
t.ok(pst && pst.box === '3-2', 'ô của staff (tiềm năng cao, hiệu suất TB)', pst);
r = await mgr.get(`/kpi/matrix/history?user_id=${ids.staff}`); t.ok(r.status === 200 && r.data.items.length >= 3, 'lịch sử ma trận', r.data);
r = await staff.get(`/kpi/matrix/history?user_id=${ids.staff}`); t.status(r, 403, 'staff không xem lịch sử ma trận');

// ================= 4. Sản phẩm công việc chuẩn
r = await staff.post('/kpi/products/catalog', { name: 'X' }); t.status(r, 403, 'staff không thêm danh mục');
r = await hr.post('/kpi/products/catalog', { name: '' }); t.status(r, 400, 'tên bắt buộc');
r = await hr.post('/kpi/products/catalog', { code: 'HC-01', name: 'Soạn thảo văn bản hành chính', output: 'Dự thảo', std_points: 10, difficulty: 110, work_type: 'regular' }); t.status(r, 200, 'thêm danh mục');
const catId = r.data.id;
r = await hr.put(`/kpi/products/catalog/${catId}`, { deadline_days: 3 }); t.status(r, 200, 'sửa danh mục');
r = await hr.req('GET', '/kpi/products/catalog/template', undefined, { raw: true }); t.ok(r.status === 200 && isX(r), 'mẫu nhập danh mục');
const catX = buildXlsx([{ name: 'S', columns: ['Mã', 'Tên', 'KQ', 'TH', 'Ngày', 'Loại', 'Điểm', 'HS', 'Phòng', 'VTVL'].map((l, i) => ({ label: l, key: `c${i}` })),
  rows: [{ c0: 'HC-02', c1: 'Tổng hợp báo cáo tuần', c2: 'Báo cáo', c3: 'Thứ Sáu', c4: 1, c5: 'Thường xuyên', c6: 8, c7: 100, c8: 'Phòng Hành chính - Tổng hợp' }, { c0: 'HC-03', c1: 'Việc đột xuất', c5: 'Đột xuất', c6: 'abc' }] }]);
let up = await hr.upload(catX, 'dm.xlsx'); t.status(up, 200, 'tải tệp danh mục');
r = await hr.post('/kpi/products/catalog/import', { file_id: up.data[0].id, dry_run: true }); t.ok(r.status === 200 && r.data.errors.length === 1, 'kiểm tra nhập danh mục phát hiện lỗi', r.data);
const catX2 = buildXlsx([{ name: 'S', columns: ['Mã', 'Tên', 'KQ', 'TH', 'Ngày', 'Loại', 'Điểm', 'HS', 'Phòng'].map((l, i) => ({ label: l, key: `c${i}` })), rows: [{ c0: 'HC-02', c1: 'Tổng hợp báo cáo tuần', c6: 8, c7: 1.2, c8: 'Phòng Hành chính - Tổng hợp' }] }]);
up = await hr.upload(catX2, 'dm2.xlsx');
r = await staff.post('/kpi/products/catalog/import', { file_id: up.data[0].id }); t.status(r, 403, 'staff không nhập danh mục');
r = await hr.post('/kpi/products/catalog/import', { file_id: up.data[0].id }); t.ok(r.status === 200 && r.data.count === 1, 'nhập danh mục', r.data);
r = await staff.get('/kpi/products/catalog'); t.ok(r.status === 200 && r.data.rows.length === 2 && r.data.rows.some((c) => c.difficulty === 120), 'xem danh mục (hệ số 1,2 thành 120%)', r.data.rows);
r = await hr.req('GET', '/kpi/products/catalog?format=xlsx', undefined, { raw: true }); t.ok(isX(r), 'xuất danh mục');
r = await staff.post('/kpi/products/sheets', { year: 2026, quarter: 4, user_id: ids.staff2 }); t.status(r, 403, 'staff không lập bảng cho người khác');
r = await staff.post('/kpi/products/sheets', { year: 2026, quarter: 4 }); t.status(r, 200, 'lập bảng của tôi');
const sid = r.data.id;
r = await staff.post('/kpi/products/sheets', { year: 2026, quarter: 4 }); t.ok(r.data.existed && r.data.id === sid, 'không lập trùng');
r = await staff.post(`/kpi/products/sheets/${sid}/items`, { catalog_id: catId, due_date: '2026-10-10', done_date: '2026-10-08', result_pct: 100, outstanding: true }); t.status(r, 200, 'thêm việc từ danh mục');
r = await staff.post(`/kpi/products/sheets/${sid}/items`, { name: 'Việc chậm', std_points: 10, difficulty: 100, due_date: '2026-10-12', done_date: '2026-10-15', result_pct: 80 }); t.status(r, 200, 'thêm việc chậm');
const itemLate = r.data.id;
r = await staff.post(`/kpi/products/sheets/${sid}/items`, { name: 'Sai', result_pct: 75 }); t.status(r, 400, 'kết quả % không hợp lệ');
r = await staff.post(`/kpi/products/sheets/${sid}/items`, { std_points: 5 }); t.status(r, 400, 'thiếu tên');
r = await staff2.post(`/kpi/products/sheets/${sid}/items`, { name: 'x' }); t.status(r, 403, 'người khác không thêm việc');
r = await staff.put(`/kpi/products/sheets/${sid}`, { general_score: 28 }); t.status(r, 200, 'nhập điểm tiêu chuẩn chung');
r = await staff.put(`/kpi/products/sheets/${sid}`, { general_score: 40 }); t.status(r, 400, 'điểm tiêu chuẩn chung vượt 30');
r = await staff.get(`/kpi/products/sheets/${sid}`);
const c = r.data.calc; const late = c.items.find((x) => x.id === itemLate);
// Việc 1: 10×1,1=11 tối đa; thực hiện 10; quy đổi 11; vượt yêu cầu. Việc 2: chậm 3 ngày làm việc → 80%; thực hiện 10×(0,3×80+0,7×80)/100 = 8
t.ok(c.A === 21 && late.calc.late === 3 && late.calc.progress === 80 && late.calc.exec === 8, 'tính cột 5–9 (Phụ lục 4)', { A: c.A, B: c.B, late: late.calc });
t.ok(c.exceedCount === 1 && c.kpi === Math.round(((11 + 8) / 21) * 70 * 100) / 100, 'KPI = B/A × 70', c);
t.ok(c.bonus > 0 && c.bonus <= 7 && c.total !== null, 'điểm thưởng, tổng điểm', c);
r = await staff.post(`/kpi/products/sheets/${sid}/import-tasks`); t.status(r, 200, 'lấy từ Công việc');
r = await staff.req('GET', `/kpi/products/sheets/${sid}?format=xlsx`, undefined, { raw: true }); t.ok(isX(r), 'xuất bảng Phụ lục 4');
r = await staff.post(`/kpi/products/sheets/${sid}/confirm`); t.status(r, 403, 'tự xác nhận bị chặn');
r = await staff.post(`/kpi/products/sheets/${sid}/submit`); t.status(r, 200, 'nộp bảng');
r = await staff.put(`/kpi/products/sheets/${sid}/items/${itemLate}`, { result_pct: 100 }); t.status(r, 403, 'đã nộp không sửa');
r = await mgr.post(`/kpi/products/sheets/${sid}/reopen`, {}); t.status(r, 400, 'trả lại phải có lý do');
r = await mgr.post(`/kpi/products/sheets/${sid}/confirm`, { note: 'Đồng ý' }); t.status(r, 200, 'trưởng phòng xác nhận');
r = await other.get(`/kpi/products/sheets/${sid}`); t.status(r, 403, 'phòng khác không xem bảng');
r = await hr.req('GET', '/kpi/products/sheets?year=2026&quarter=4&format=xlsx', undefined, { raw: true }); t.ok(isX(r), 'xuất tổng hợp bảng');
r = await hr.del(`/kpi/products/catalog/${catId}`); t.status(r, 200, 'xóa danh mục');

// ================= MỤC TIÊU
const meta = (await staff.get('/goals/meta')).data;
const pid = meta.current_period_id;
r = await staff.post('/goals', { title: 'Mục tiêu nội bộ phòng', period_id: pid, level: 'personal', visibility: 'dept' }); t.status(r, 200, 'tạo mục tiêu nội bộ phòng');
const gDept = r.data.id;
r = await staff.post('/goals', { title: 'Mục tiêu hạn chế', period_id: pid, level: 'personal', visibility: 'private' }); const gPriv = r.data.id;
r = await staff.post('/goals', { title: 'Sai', period_id: pid, level: 'personal', visibility: 'abc' }); t.status(r, 400, 'phạm vi xem sai');
r = await staff2.get(`/goals/${gDept}`); t.status(r, 200, 'cùng phòng xem được nội bộ phòng');
r = await other.get(`/goals/${gDept}`); t.status(r, 403, 'phòng khác không xem nội bộ phòng');
r = await staff2.get(`/goals/${gPriv}`); t.status(r, 403, 'cùng phòng không xem hạn chế');
r = await mgr.get(`/goals/${gPriv}`); t.status(r, 200, 'trưởng phòng xem hạn chế');
r = await staff2.put(`/goals/${gPriv}/viewers`, { user_ids: [ids.staff2] }); t.status(r, 403, 'người khác không chia sẻ');
r = await staff.put(`/goals/${gPriv}/viewers`, { user_ids: [ids.other] }); t.status(r, 200, 'chia sẻ riêng');
r = await other.get(`/goals/${gPriv}`); t.ok(r.status === 200 && r.data.viewers.includes(ids.other), 'người được chia sẻ xem được', r.status);
r = await staff.post(`/goals/${gDept}/krs`, { title: 'Số hồ sơ', kind: 'number', start_value: 0, target_value: 10 }); t.status(r, 200, 'thêm KR');
const krId = r.data.id;
r = await staff.post(`/goals/${gDept}/review`, {}); t.ok(r.status === 404 || r.status === 405, 'POST review không có', r.status);
r = await staff.put(`/goals/${gDept}/review`, { score: 90 }); t.status(r, 403, 'không tự đánh giá');
r = await staff2.put(`/goals/${gDept}/review`, { score: 90 }); t.status(r, 403, 'đồng nghiệp không đánh giá');
r = await mgr.put(`/goals/${gDept}/review`, { score: 120 }); t.status(r, 400, 'điểm đánh giá > 100');
r = await mgr.put(`/goals/${gDept}/review`, { score: 80, comment: 'Khá' }); t.status(r, 200, 'trưởng phòng đánh giá');
r = await mgr.post(`/goals/${gDept}/checkins`, { confidence: 'on_track', values: { [krId]: 5 } }); t.ok(r.status === 200 && r.data.proxy === true && r.data.progress === 50, 'check-in hộ', r.data);
r = await staff.get(`/goals/${gDept}`); t.ok(r.data.checkins[0].on_behalf_of === ids.staff && r.data.review.score === 80 && r.data.perm.review === false, 'ghi nhận check-in hộ, đánh giá', r.data.checkins[0]);
r = await staff.post(`/goals/${gDept}/checkins`, { confidence: 'on_track', values: { [krId]: 6 } }); t.ok(r.status === 200 && r.data.proxy === false, 'tự check-in không phải hộ', r.data);
r = await staff.get(`/goals/scoreboard?period_id=${pid}&type=personal`); const me = r.data.rows.find((x) => x.key === ids.staff);
t.ok(r.status === 200 && me && me.rank === 1 && me.points !== null, 'bảng điểm cá nhân', r.data.rows);
r = await staff.get(`/goals/scoreboard?period_id=${pid}&type=dept`); t.status(r, 200, 'bảng điểm phòng');
r = await staff.get('/goals/scoreboard'); t.status(r, 400, 'thiếu kỳ');
r = await staff.req('GET', `/goals/scoreboard?period_id=${pid}&format=xlsx`, undefined, { raw: true }); t.ok(isX(r), 'xuất bảng điểm');
r = await staff.put('/goals/ext/config', { unreviewed_score: 50 }); t.status(r, 403, 'staff không cấu hình bảng điểm');
r = await dir.put('/goals/ext/config', { unreviewed_score: 100 }); t.status(r, 200, 'lãnh đạo cấu hình bảng điểm');
// Khóa cây
r = await staff.post(`/goals/periods/${pid}/lock`, { locked: true }); t.status(r, 403, 'staff không khóa cây');
r = await dir.post(`/goals/periods/${pid}/lock`, { locked: true }); t.status(r, 200, 'khóa cây');
r = await staff.post('/goals', { title: 'Sau khóa', period_id: pid, level: 'personal' }); t.status(r, 400, 'khóa: không tạo mục tiêu');
r = await staff.put(`/goals/${gDept}`, { title: 'Đổi tên' }); t.status(r, 400, 'khóa: không sửa');
r = await staff.post(`/goals/${gDept}/krs`, { title: 'KR mới', kind: 'boolean' }); t.status(r, 400, 'khóa: không thêm KR');
r = await staff.del(`/goals/krs/${krId}`); t.status(r, 400, 'khóa: không xóa KR');
r = await staff.post(`/goals/${gDept}/checkins`, { confidence: 'at_risk', values: { [krId]: 7 } }); t.status(r, 200, 'khóa: vẫn check-in');
r = await staff.get(`/goals/${gDept}`); t.ok(r.data.tree_locked && !r.data.perm.edit, 'chi tiết báo khóa');
r = await dir.post(`/goals/periods/${pid}/lock`, { locked: false }); t.status(r, 200, 'mở khóa');
r = await staff.put(`/goals/${gDept}`, { title: 'Mục tiêu nội bộ phòng (sửa)' }); t.status(r, 200, 'mở khóa: sửa được');
// Xuất, nhập Excel
r = await staff.req('GET', `/goals/export?period_id=${pid}`, undefined, { raw: true }); t.ok(r.status === 200 && isX(r), 'xuất Excel mục tiêu');
r = await staff.req('GET', '/goals/import/template', undefined, { raw: true }); t.ok(isX(r), 'mẫu nhập mục tiêu');
const H = ['Mã dòng', 'Loại', 'Thuộc', 'Cấp', 'Phòng', 'Tên', 'Người phụ trách', 'Trọng số', 'Kiểu', 'Đầu', 'Đích', 'Đơn vị', 'Hạn', 'Mô tả', 'Phạm vi'];
const mk = (rows) => buildXlsx([{ name: 'Mục tiêu', columns: H.map((l, i) => ({ label: l, key: `c${i}`, type: [0, 2, 6].includes(i) ? 'text' : undefined })), rows }]);
const bad = mk([{ c0: 'M1', c1: 'Mục tiêu', c3: 'Cấp Ban', c5: 'Mục tiêu Ban', c6: U.staff.username }, { c0: 'K1', c1: 'KR', c2: 'M9', c5: 'KR lạc', c6: U.staff.username, c8: 'Số lượng', c10: 5 }, { c0: 'K2', c1: 'KR', c2: 'M1', c5: 'KR', c6: 'khongco' }]);
up = await staff.upload(bad, 'g.xlsx');
r = await staff.post('/goals/import', { file_id: up.data[0].id, period_id: pid, dry_run: true }); t.ok(r.status === 200 && r.data.errors.length >= 3, 'kiểm tra nhập phát hiện lỗi (quyền cấp Ban, mã lạc, người phụ trách)', r.data.errors);
const good = mk([{ c0: 'M1', c1: 'Mục tiêu', c2: `#${gDept}`, c3: 'Cá nhân', c5: 'Mục tiêu nhập Excel', c6: U.staff.username, c7: 2, c14: 'Nội bộ phòng' },
  { c0: 'K1', c1: 'KR', c2: 'M1', c5: 'Số hồ sơ', c6: U.staff.username, c8: 'Số lượng', c9: 0, c10: 4, c11: 'hồ sơ', c12: '15/12/2026' }, { c0: 'K2', c1: 'KR', c2: 'M1', c5: 'Quyết định', c6: U.staff.username, c8: 'Có/không' }]);
up = await staff.upload(good, 'g2.xlsx');
r = await other.post('/goals/import', { file_id: up.data[0].id, period_id: pid }); t.status(r, 404, 'người khác không dùng tệp của mình');
r = await staff.post('/goals/import', { file_id: up.data[0].id, period_id: pid, dry_run: true }); t.ok(r.status === 200 && r.data.ok && r.data.goals === 1 && r.data.krs === 2, 'kiểm tra nhập hợp lệ', r.data);
r = await staff.post('/goals/import', { file_id: up.data[0].id, period_id: pid }); t.ok(r.status === 200 && r.data.created_goals === 1 && r.data.created_krs === 2, 'nhập mục tiêu', r.data);
r = await staff.get(`/goals?period_id=${pid}`); const imp = r.data.rows.find((g) => g.title === 'Mục tiêu nhập Excel');
t.ok(imp && imp.parent_id === gDept && imp.visibility === 'dept' && imp.krs.length === 2, 'mục tiêu nhập đúng cha, phạm vi, KR', imp);

process.exit(t.report('KPI + Mục tiêu'));
