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

// Quy trình 4 bước
r = await staff.get(`/kpi/evaluations/${mine}`); t.ok(r.status === 200 && r.data.actions.submit && r.data.peer === null, 'phiếu của tôi', r.data.actions);
const scores = Object.fromEntries(r.data.form.criteria.map((c) => [c.key, c.type === 'level' ? c.levels[0].value : c.max]));
t.status(await staff.put(`/kpi/evaluations/${mine}/scores`, { column: 'final', scores }), 403, 'không tự chấm cột Giám đốc');
t.status(await staff.post(`/kpi/evaluations/${mine}/submit`, { scores }), 400, 'thiếu báo cáo');
r = await staff.post(`/kpi/evaluations/${mine}/submit`, { scores, report: 'Báo cáo thử' }); t.ok(r.status === 200, 'nộp phiếu', r.data);
if (r.data.status === 'submitted') { r = await mgr.post(`/kpi/evaluations/${mine}/forward`, { comment: 'Đồng ý' }); t.status(r, 200, 'trưởng phòng nhận xét'); }
r = await hr.post(`/kpi/evaluations/${mine}/forward`, {}); t.status(r, 200, 'HCTH tổng hợp');
r = await dir.post(`/kpi/evaluations/${mine}/approve`, {}); t.ok(r.status === 200 && r.data.rank && r.data.official < 100, 'phê duyệt, có trừ điểm', r.data);
t.status(await mgr.put(`/kpi/violations/${vid}`, { times: 3 }), 400, 'sổ khóa sau khi duyệt');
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
void admin;
process.exit(t.report('KPI'));
