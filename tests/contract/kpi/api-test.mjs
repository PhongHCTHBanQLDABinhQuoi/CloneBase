// Luồng chính KPI (hộp đen qua HTTP): mở kỳ → sổ vi phạm → tự chấm → trưởng phòng → HCTH → Giám đốc → kiến nghị → quý.
import { Client, makeTally, E } from '../kpi-goals/client.mjs';

const t = makeTally();
const U = await E.personas();
const login = (k) => new Client(k).login(U[k].username);
const admin = await new Client('admin').login('admin', E.env.ADMIN_PW);
const [dir, hr, mgr, staff, staff2] = [await login('director'), await login('hr'), await login('mgr'), await login('staff'), await login('staff2')];
const anon = new Client('anon');
const csv = async (c, p) => { const r = await c.req('GET', p, undefined, { raw: true }); return r.status === 200 && String(r.headers.get('content-type')).includes('csv'); };

const now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const year = Number(now.slice(0, 4)); const month = Number(now.slice(5, 7)); const quarter = Math.ceil(month / 3);

let r;
for (const p of ['/kpi/home', '/kpi/periods', '/kpi/quarter', '/kpi/violations', '/kpi/annual', '/kpi/products/sheets']) t.status(await anon.get(p), 401, `chưa đăng nhập ${p}`);
r = await staff.get('/kpi/meta'); t.ok(r.status === 200 && r.data.perms.manage === false, 'meta');
t.status(await staff.post('/kpi/periods', { kind: 'month', year, month }), 403, 'staff không mở kỳ');
t.status(await hr.post('/kpi/periods', { kind: 'month', year, month: 13 }), 400, 'tháng sai');
r = await hr.post('/kpi/periods', { kind: 'month', year, month, peer_enabled: true }); t.ok(r.status === 200 && r.data.created > 5, 'mở kỳ tháng', r.data);
const pid = r.data.id;
t.status(await hr.post('/kpi/periods', { kind: 'month', year, month }), 409, 'trùng kỳ');
r = await hr.get(`/kpi/periods/${pid}`); t.ok(r.status === 200 && r.data.rows.length > 5, 'chi tiết kỳ', r.data.period);
const evId = (uid) => (r.data.rows.find((x) => x.user_id === uid) || {}).id;
const mine = evId(U.staff.id); const other = evId(U.staff2.id);
t.status(await staff.get(`/kpi/periods/${pid}`), 403, 'staff không xem cả kỳ');
t.status(await staff.get(`/kpi/evaluations/${other}`), 403, 'staff không xem phiếu người khác');

// Sổ vi phạm
t.status(await staff.post('/kpi/violations', { user_id: U.staff2.id, date: now, code: 'tg_muon_duoi30' }), 403, 'staff không ghi sổ');
t.status(await mgr.post('/kpi/violations', { user_id: U.staff.id, date: now, code: 'khong_co' }), 400, 'hành vi lạ');
r = await mgr.post('/kpi/violations', { user_id: U.staff.id, date: now, code: 'tg_muon_duoi30' }); t.status(r, 200, 'trưởng phòng ghi sổ');
const vid = r.data.id;
r = await staff.get(`/kpi/violations?month=${now.slice(0, 7)}`); t.ok(r.status === 200 && r.data.rows.length === 1 && r.data.rows[0].calc && r.data.rows[0].can_edit === false, 'staff xem sổ của mình', r.data);
t.status(await staff2.get(`/kpi/violations/${vid}`), 404, 'người khác không xem vi phạm');
t.status(await mgr.put(`/kpi/violations/${vid}`, { times: 2 }), 200, 'sửa vi phạm');
r = await mgr.get(`/kpi/violations/sync?month=${now.slice(0, 7)}`); t.ok(r.status === 200 && Array.isArray(r.data.items), 'đề xuất đồng bộ', r.data);
t.status(await mgr.post('/kpi/violations/confirm', { items: [] }), 400, 'đồng bộ rỗng');
r = await mgr.post('/kpi/violations/confirm', { items: [{ source: 'la', source_ref: 'x' }] }); t.ok(r.status === 200 && r.data.skipped.length === 1 && !r.data.created.length, 'nguồn lạ bị bỏ qua', r.data);
t.ok(await csv(hr, `/kpi/violations/export-pl2?month=${now.slice(0, 7)}`), 'Phụ lục II');
t.status(await staff.get('/kpi/violations/export-pl2'), 403, 'staff không xuất PL II');

// Minh chứng phải CÓ dữ liệu thật, không chỉ đúng hình dạng. Tuyến /evidence chỉ có ở bản Rust
// (Node không có), nên nhận biết bằng /health rồi mới kiểm.
const laRust = await fetch(E.BASE + '/health').then((x) => x.json()).then((x) => 'sqlite' in x).catch(() => false);
let taskId; let leaveId;
const coMinhChung = async (label, frozen) => {
  const e = await staff.get(`/kpi/evaluations/${mine}/evidence`);
  t.ok(e.status === 200 && e.data.frozen === frozen, `${label}: đọc được minh chứng`, e.data);
  const task = (e.data.tasks?.rows || []).find((x) => x.id === taskId);
  t.ok(task && task.title === 'Việc làm minh chứng KPI' && !task.hidden, `${label}: có công việc đã giao`, e.data.tasks);
  const leave = (e.data.leave?.rows || []).find((x) => x.id === leaveId);
  t.ok(leave && leave.type_name && !leave.hidden, `${label}: có ngày nghỉ đã duyệt`, e.data.leave);

  // MỞ MINH CHỨNG NGAY TỪ DÒNG TIÊU CHÍ: ?criterion=<khóa>. Nguồn của từng tiêu chí lấy từ chính
  // `suggestions.items[].source` của phiếu, nên phép kiểm không tự đoán tiêu chí nào lấy ở đâu.
  const det = await staff.get(`/kpi/evaluations/${mine}`);
  const items = (det.data.suggestions && det.data.suggestions.items) || {};
  const nguon = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.source]));
  const keyOf = (src) => Object.keys(items).find((k) => items[k].source === src);
  const kTask = keyOf('tasks'); const kViol = keyOf('violations');
  t.ok(!!kTask && !!kViol, `${label}: phiếu có cả tiêu chí nguồn Công việc lẫn nguồn sổ vi phạm`, nguon);
  if (kTask) {
    const a = await staff.get(`/kpi/evaluations/${mine}/evidence?criterion=${encodeURIComponent(kTask)}`);
    t.ok(a.status === 200 && a.data.source === 'tasks' && (a.data.tasks?.rows || []).some((x) => x.id === taskId),
      `${label}: tiêu chí nguồn Công việc trả đúng danh sách việc`, a.data);
    // Lọc theo tiêu chí phải BỚT đi, không phải trả nguyên cả bốn danh sách rồi đổi tên.
    t.ok(a.data.leave === undefined && a.data.ideas === undefined && a.data.violations === undefined,
      `${label}: tiêu chí nguồn Công việc không kèm danh sách không liên quan`, Object.keys(a.data));
  }
  if (kViol) {
    const b = await staff.get(`/kpi/evaluations/${mine}/evidence?criterion=${encodeURIComponent(kViol)}`);
    t.ok(b.status === 200 && b.data.source === 'violations' && !!b.data.violations && Array.isArray(b.data.violations.rows) && !!b.data.meetings,
      `${label}: tiêu chí nguồn sổ vi phạm trả sổ vi phạm kèm điểm danh họp`, b.data);
    t.ok((b.data.violations.rows || []).every((v) => v.criterion_key === kViol),
      `${label}: chỉ trả vi phạm của ĐÚNG tiêu chí đó`, b.data.violations);
    t.ok(b.data.tasks === undefined, `${label}: tiêu chí nguồn sổ vi phạm không kèm danh sách việc`, Object.keys(b.data));
  }
  t.status(await staff.get(`/kpi/evaluations/${mine}/evidence?criterion=khong-co-tieu-chi-nay`), 400, `${label}: khóa tiêu chí lạ → 400`);
};
if (laRust) {
  r = await mgr.post('/tasks', { title: 'Việc làm minh chứng KPI', assignee_id: U.staff.id, due_date: now });
  t.status(r, 200, 'giao việc có hạn trong kỳ'); taskId = r.data.id;
  const ct = (await hr.get('/timeoff/types')).data.find((x) => x.code === 'CT');
  // Hôm nay có thể là ngày nghỉ. Dò CẢ THÁNG (không chỉ lùi về đầu tháng): vào mùng 1 mà trúng
  // ngày lễ — đúng 01/01 Tết Dương lịch — thì lùi về chỉ còn đúng một ngày và cả bộ đổ.
  const thangNay = Number(now.slice(8));
  const thuTu = [...Array(31).keys()].map((i) => i + 1).sort((a, b) => Math.abs(a - thangNay) - Math.abs(b - thangNay));
  for (const d of thuTu) {
    if (leaveId) break;
    const day = `${now.slice(0, 8)}${String(d).padStart(2, '0')}`;
    r = await hr.post('/timeoff/requests', { user_id: U.staff.id, type_id: ct.id, from_date: day, to_date: day, reason: 'Đi họp bên ngoài', location: 'Hội trường thử' });
    if (r.status === 200) leaveId = r.data.id;
  }
  t.ok(leaveId, 'lập đơn nghỉ trong kỳ', r.data);
  let duyet = r.data.status === 'approved';
  for (const c of [mgr, dir]) if (!duyet) duyet = (await c.post(`/timeoff/requests/${leaveId}/approve`, {})).status === 200;
  t.ok(duyet, 'duyệt đơn nghỉ');
  await coMinhChung('trước khi duyệt phiếu', false);
}

// Quy trình 4 bước
r = await staff.get(`/kpi/evaluations/${mine}`); t.ok(r.status === 200 && r.data.actions.submit && r.data.peer === null, 'phiếu của tôi', r.data.actions);
const scores = Object.fromEntries(r.data.form.criteria.map((c) => [c.key, c.type === 'level' ? c.levels[0].value : c.max]));
t.status(await staff.put(`/kpi/evaluations/${mine}/scores`, { column: 'final', scores }), 403, 'không tự chấm cột Giám đốc');
// Dòng 516 — TÍNH LẠI GỢI Ý: đặt ở ĐÂY vì `mine` lúc này chắc chắn CÒN NHÁP. Đặt ở cuối bộ kiểm thì
// phải đi tìm một phiếu nháp, không thấy là lặng lẽ bỏ qua mà vẫn báo ĐẠT — tính năng coi như chưa kiểm.
{
  const laR = await fetch(E.BASE + '/health').then((x) => x.json()).then((x) => 'sqlite' in x).catch(() => false);
  if (!laR) t.ok(true, 'không phải cổng Rust: bỏ qua phần tính lại gợi ý (phiếu nháp)');
  if (laR) {
    let g = await staff.post(`/kpi/evaluations/${mine}/suggestions`, {});
    t.ok(g.status === 200 && g.data.frozen === false, 'phiếu nháp: tính lại được gợi ý', g.data);
    t.ok(!!g.data.takenAt, 'kèm thời điểm tính để màn hình nói rõ số liệu chụp lúc nào', g.data.takenAt);
    t.ok(g.data.suggestions && typeof g.data.suggestions === 'object', 'trả về đúng gói gợi ý', Object.keys(g.data.suggestions || {}));
    t.ok([403, 404].includes((await staff2.post(`/kpi/evaluations/${mine}/suggestions`, {})).status), 'người khác không tính lại gợi ý phiếu của tôi');
  }
}
t.status(await staff.post(`/kpi/evaluations/${mine}/submit`, { scores }), 400, 'thiếu báo cáo');
r = await staff.post(`/kpi/evaluations/${mine}/submit`, { scores, report: 'Báo cáo thử' }); t.ok(r.status === 200, 'nộp phiếu', r.data);
if (r.data.status === 'submitted') { r = await mgr.post(`/kpi/evaluations/${mine}/forward`, { comment: 'Đồng ý' }); t.status(r, 200, 'trưởng phòng nhận xét'); }
r = await hr.post(`/kpi/evaluations/${mine}/forward`, {}); t.status(r, 200, 'HCTH tổng hợp');
r = await dir.post(`/kpi/evaluations/${mine}/approve`, {}); t.ok(r.status === 200 && r.data.rank && r.data.official < 100, 'phê duyệt, có trừ điểm', r.data);
t.status(await mgr.put(`/kpi/violations/${vid}`, { times: 3 }), 400, 'sổ khóa sau khi duyệt');
if (laRust) await coMinhChung('ảnh chụp lúc duyệt', true);
r = await staff.post(`/kpi/evaluations/${mine}/appeals`, { content: 'Đề nghị xem lại' }); t.status(r, 200, 'kiến nghị');
t.status(await dir.post(`/kpi/appeals/${r.data.id}/respond`, { response: 'Giữ nguyên', result: 'rejected' }), 200, 'trả lời kiến nghị');

// Đồng nghiệp
r = await staff.get(`/kpi/peer/${pid}`); t.ok(r.status === 200 && r.data.targets.length > 0, 'danh sách đồng nghiệp', r.data.targets && r.data.targets.length);
const peer = r.data.targets.find((x) => x.user_id === U.staff2.id);
const ps = Object.fromEntries(peer.criteria.map((c) => [c.key, c.type === 'level' ? c.levels[0].value : c.max]));
t.status(await staff.put(`/kpi/peer/${pid}/${U.staff2.id}`, { scores: {} }), 400, 'thiếu tiêu chí');
t.status(await staff.put(`/kpi/peer/${pid}/${U.staff2.id}`, { scores: ps, comment: 'Tốt' }), 200, 'đánh giá đồng nghiệp');
r = await hr.get(`/kpi/evaluations/${other}`); t.ok(r.data.peer && r.data.peer.count === 1, 'tổng hợp ý kiến đồng nghiệp', r.data.peer);

// Trang của tôi, xuất, nhắc việc
r = await staff.get('/kpi/home'); t.ok(r.status === 200 && r.data.history.length === 1 && Array.isArray(r.data.inbox), 'trang của tôi', r.data);
t.ok(await csv(hr, `/kpi/periods/${pid}/export`), 'xuất kỳ CSV');
const x = await hr.req('GET', `/kpi/periods/${pid}/export?format=xlsx`, undefined, { raw: true }); t.ok(x.status === 200 && String(x.headers.get('content-type')).includes('spreadsheetml'), 'xuất kỳ Excel');
t.status(await staff.post('/kpi/reminders/run', {}), 403, 'staff không chạy nhắc việc');
r = await hr.post('/kpi/reminders/run', { date: `${year}-03-16` }); t.ok(r.status === 200 && typeof r.data.drafts === 'number', 'nhắc việc', r.data);

// Tổng hợp quý
t.status(await staff.post('/kpi/quarter/close', { year, quarter }), 403, 'staff không chốt quý');
t.status(await dir.post('/kpi/quarter/approve', { year, quarter }), 400, 'chưa chốt');
r = await hr.post('/kpi/quarter/close', { year, quarter }); t.ok(r.status === 200 && r.data.count > 5, 'chốt quý', r.data);
r = await staff.get(`/kpi/quarter?year=${year}&quarter=${quarter}`); t.ok(r.status === 200 && r.data.rows.length === 1 && r.data.rows[0].snapshot, 'staff chỉ thấy dòng mình', r.data.rows);
const rid = r.data.rows[0].id;
t.status(await staff.post(`/kpi/quarter/results/${rid}/appeals`, { content: 'x' }), 400, 'chưa công khai');
t.status(await dir.post('/kpi/quarter/approve', { year, quarter }), 200, 'phê duyệt quý');
t.status(await staff.post(`/kpi/quarter/results/${rid}/appeals`, { content: 'Đề nghị xem lại quý' }), 200, 'kiến nghị quý');
t.status(await staff2.post(`/kpi/quarter/results/${rid}/appeals`, { content: 'x' }), 403, 'không kiến nghị hộ');
t.ok(await csv(hr, `/kpi/quarter/export?year=${year}&quarter=${quarter}`), 'xuất Phụ lục I');
t.status(await hr.post('/kpi/quarter/reopen', { year, quarter, reason: 'x' }), 403, 'HCTH không thu hồi phê duyệt');
t.status(await dir.post('/kpi/quarter/reopen', { year, quarter, reason: 'Điều chỉnh' }), 200, 'thu hồi quý');
t.status(await hr.del(`/kpi/periods/${pid}`), 400, 'kỳ có phiếu đã nộp không xóa');

// ================ Dòng 516 — TÍNH LẠI GỢI Ý KHI PHIẾU CÒN NHÁP ================
// Chỉ cổng Rust (dùng `laRust` đã dò ở trên bằng /health).
if (!laRust) t.ok(true, 'không phải cổng Rust: bỏ qua phần tính lại gợi ý');
if (laRust) {
  // `mine` lúc này đã NỘP/CHỐT ở các phép kiểm trên ⇒ phải từ chối tính lại.
  let r = await staff.post(`/kpi/evaluations/${mine}/suggestions`, {});
  t.ok([400, 403].includes(r.status), 'phiếu đã chốt thì không tính lại gợi ý', r.data);
  t.status(await staff.post('/kpi/evaluations/99999999/suggestions', {}), 404, 'phiếu không có thật: 404');
}
// ================ QUY CHẾ RIÊNG CỦA CƠ QUAN (chỉ cổng Rust) ================
// Bộ tiêu chí trước đây nhúng cứng lúc build theo quy chế của Ban; cơ quan khác không sửa được.
// Phép canh E.LA_RUST: ở lượt cổng Rust khối này BẮT BUỘC phải chạy (xem gate-mod.ps1 CONTRACT_LEG).
if (!laRust) t.ok(true, 'không phải cổng Rust: bỏ qua phần quy chế riêng');
if (laRust) {
  let r = await hr.get('/kpi/quy-che');
  t.ok(r.status === 200 && r.data.soBieuMau > 0 && r.data.soTieuChi > 0 && r.data.soXepLoai > 0,
    'xem quy chế đang dùng', r.data);
  const gocSoTieuChi = r.data.soTieuChi;
  t.status(await staff.get('/kpi/quy-che'), 403, 'nhân viên không xem quy chế');
  t.status(await staff.put('/kpi/quy-che', { forms: {}, catalog: [], ranks: {}, rank_order: [] }), 403, 'nhân viên không nạp quy chế');
  // Quy chế rỗng / thiếu phần: phải bị từ chối, KHÔNG được ghi đè rồi để hệ thống chết lúc khởi động.
  t.status(await hr.put('/kpi/quy-che', {}), 400, 'quy chế rỗng: 400');
  t.status(await hr.put('/kpi/quy-che', { forms: {}, catalog: [], ranks: {}, rank_order: [], current_version: 'x', rules: {} }), 400, 'quy chế thiếu phần: 400');
  // Thứ tự xếp loại nhắc mã không có trong bộ mã: bắt ngay, vì lỗi này làm sai cả bảng xếp loại.
  const mau = {
    current_version: 'kiem-thu-1', rules: {},
    forms: { '1A_CM': { code: '1A_CM', criteria: [] } },
    catalog: [{ code: 'KT1', scope: 'all', label: 'Tiêu chí kiểm thử', points: 0, section: 'A', reference: '' }],
    ranks: { HT: { code: 'HT', label: 'Hoàn thành' } }, rank_order: ['HT', 'KHONG_CO'],
  };
  t.status(await hr.put('/kpi/quy-che', mau), 400, 'thứ tự xếp loại nhắc mã lạ: 400');
  // Chưa nạp gì thì gỡ phải báo lỗi rõ ràng, không im lặng.
  t.status(await hr.del('/kpi/quy-che'), 400, 'chưa nạp quy chế riêng thì không gỡ được');
  // Xem lại: bộ tiêu chí KHÔNG được đổi sau mấy lần nạp hỏng ở trên.
  r = await hr.get('/kpi/quy-che');
  t.ok(r.data.soTieuChi === gocSoTieuChi && r.data.coTepRieng === false,
    'nạp hỏng không làm hỏng quy chế đang dùng', { soTieuChi: r.data.soTieuChi, coTepRieng: r.data.coTepRieng });
  t.ok(E.LA_RUST !== true || r.status === 200, 'Ở lượt cổng Rust thì khối quy chế riêng BẮT BUỘC phải chạy', { laRust, nguon: r.data.nguon });
}

void admin;
process.exit(t.report('KPI'));
