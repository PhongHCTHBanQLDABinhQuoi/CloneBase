// Kiểm thử hợp đồng API phân hệ Mục tiêu: kỳ, mục tiêu, KR, check-in, tiến độ lan lên cha, kiểm quyền 2 lớp,
// khóa cây, chia sẻ, đánh giá, bảng điểm. Chạy được trên bản Node và trên cổng Rust (không đụng SQLite).
import { Client, makeTally, E } from '../kpi-goals/client.mjs';

const t = makeTally();
const U = await E.personas();
const login = (k, u, pw) => new Client(k).login(u, pw);
const admin = await login('admin', 'admin', E.env.ADMIN_PW);
const dir = await login('dir', U.director.username);
const hr = await login('hr', U.hr.username);
const mgr = await login('mgr', U.mgr.username);
const staff = await login('staff', U.staff.username);
const staff2 = await login('staff2', U.staff2.username);
const out = await login('out', U.mgrKt.username);
const HCTH = U.depts.HCTH;
const tag = `HD${Date.now() % 1000000}`;

// ---- meta + kỳ
let r = await staff.get('/goals/meta');
t.status(r, 200, 'meta');
t.ok(Array.isArray(r.data.periods) && r.data.perms.manage === false && r.data.levels.org === 'Cấp Ban', 'meta: cấu trúc', r.data.perms);
t.status(await staff.post('/goals/periods', { kind: 'month', year: 2031, month: 3 }), 403, 'nhân viên không tạo kỳ');
r = await dir.post('/goals/periods', { kind: 'month', year: 2031, month: 3, name: `Kỳ ${tag}` });
t.status(r, 200, 'lãnh đạo tạo kỳ');
const pid = r.data.id;
t.status(await dir.post('/goals/periods', { kind: 'month', year: 2031, month: 3 }), 400, 'kỳ trùng');
t.status(await dir.post('/goals/periods', { kind: 'quarter', year: 2031, quarter: 9 }), 400, 'quý sai');
t.status(await dir.put(`/goals/periods/${pid}`, { name: `Kỳ ${tag} sửa` }), 200, 'sửa kỳ');
r = await staff.get('/goals/periods');
t.ok(r.data.some((p) => p.id === pid && p.name === `Kỳ ${tag} sửa` && p.end_date === '2031-03-31'), 'danh sách kỳ');

// ---- tạo mục tiêu theo cấp
const mk = (c, body) => c.post('/goals', { period_id: pid, ...body });
t.status(await mk(staff, { title: 'x', level: 'org' }), 403, 'nhân viên không tạo mục tiêu cấp Ban');
t.status(await mk(staff, { title: 'x', level: 'dept', department_id: HCTH }), 403, 'nhân viên không tạo mục tiêu phòng');
t.status(await mk(staff, { title: 'x', level: 'personal', owner_id: U.staff2.id }), 403, 'không tạo hộ đồng nghiệp');
t.status(await mk(staff, { title: '', level: 'personal' }), 400, 'thiếu tên');
r = await mk(dir, { title: `Ban ${tag}`, level: 'org' });
t.status(r, 200, 'mục tiêu cấp Ban'); const gOrg = r.data.id;
r = await mk(mgr, { title: `Phòng ${tag}`, level: 'dept', department_id: HCTH, parent_id: gOrg });
t.status(r, 200, 'mục tiêu phòng'); const gDept = r.data.id;
r = await mk(staff, { title: `Cá nhân ${tag}`, level: 'personal', parent_id: gDept, visibility: 'private' });
t.status(r, 200, 'mục tiêu cá nhân hạn chế'); const g = r.data.id;
t.status(await dir.put(`/goals/${gOrg}`, { parent_id: g }), 400, 'không tạo vòng / cha cấp thấp');

// ---- phạm vi xem, kiểm quyền theo đối tượng
t.status(await staff2.get(`/goals/${g}`), 403, 'đồng nghiệp không xem mục tiêu hạn chế');
t.status(await out.get(`/goals/${g}`), 403, 'phòng khác không xem mục tiêu hạn chế');
r = await staff2.get(`/goals?period_id=${pid}`);
t.ok(r.status === 200 && !r.data.rows.some((x) => x.id === g) && r.data.rows.some((x) => x.id === gOrg), 'danh sách lọc theo quyền xem');
t.status(await mgr.get(`/goals/${g}`), 200, 'trưởng phòng xem được');
t.status(await staff2.put(`/goals/${gDept}`, { title: 'sửa trộm' }), 403, 'người ngoài không sửa');
t.status(await staff2.del(`/goals/${gDept}`), 403, 'người ngoài không xóa');
t.status(await hr.put(`/goals/${gOrg}`, { title: 'hr sửa' }), 403, 'vai trò hr không tự có quyền quản trị Mục tiêu');

// ---- KR + check-in + tiến độ
t.status(await staff2.post(`/goals/${g}/krs`, { title: 'x', kind: 'number', target_value: 10 }), 403, 'người ngoài không thêm KR');
t.status(await staff.post(`/goals/${g}/krs`, { title: 'x', kind: 'number' }), 400, 'KR số thiếu giá trị đích');
r = await staff.post(`/goals/${g}/krs`, { title: 'KR số', kind: 'number', start_value: 0, target_value: 10, unit: 'hồ sơ' });
t.status(r, 200, 'thêm KR'); const kr = r.data.id;
t.status(await staff.put(`/goals/krs/${kr}`, { title: 'KR số sửa', weight: 1 }), 200, 'sửa KR');
t.status(await staff2.put(`/goals/krs/${kr}`, { title: 'x' }), 403, 'người ngoài không sửa KR');
t.status(await staff2.post(`/goals/${g}/checkins`, { confidence: 'on_track' }), 403, 'người ngoài không check-in');
t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'sai' }), 400, 'mức tự tin sai');
r = await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track', note: 'đợt 1', values: { [kr]: 5 } });
t.status(r, 200, 'check-in'); t.ok(r.data.progress === 50 && r.data.proxy === false, 'tiến độ sau check-in', r.data);
r = await mgr.post(`/goals/krs/${kr}/checkins`, { confidence: 'at_risk', value: '8' });
t.status(r, 200, 'check-in hộ một KR'); t.ok(r.data.proxy === true && r.data.progress === 80, 'check-in hộ', r.data);
r = await dir.get(`/goals/${gOrg}`);
t.ok(r.status === 200 && r.data.progress === 80, 'tiến độ lan lên cấp Ban', r.data.progress);
r = await staff.get(`/goals/${g}`);
t.ok(r.data.krs.length === 1 && r.data.checkins.length === 2 && r.data.perm.edit === true && r.data.ancestors.length === 2, 'chi tiết', r.data.perm);

// ---- mức tự tin RIÊNG TỪNG KR (chỉ cổng Rust; bản Node bỏ qua sạch)
{
  const det = await staff.get(`/goals/${g}`);
  const coRieng = det.status === 200 && Array.isArray(det.data.krs) && det.data.krs[0] && 'confidence' in det.data.krs[0];
  if (coRieng) {
    const krOf = async () => (await staff.get(`/goals/${g}`)).data.krs.find((x) => x.id === kr);
    t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track', confidences: { [kr]: 'sai' } }), 400, 'mức tự tin riêng của KR sai thì từ chối');
    t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track', confidences: { [kr + 99999]: 'at_risk' } }), 400, 'không đặt mức tự tin cho KR của mục tiêu khác');
    t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track', confidences: 'x' }), 400, 'mức tự tin riêng phải là đối tượng');
    const truoc = await krOf();
    r = await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track', confidences: { [kr]: 'at_risk' } });
    t.status(r, 200, 'check-in chỉ đổi mức tự tin của KR, không đổi con số');
    const sau = await krOf();
    t.ok(sau.confidence === 'at_risk' && sau.current_value === truoc.current_value, 'KR có mức tự tin riêng, con số giữ nguyên', { conf: sau.confidence, truoc: truoc.current_value, sau: sau.current_value });
    const ds = (await staff.get(`/goals/${g}`)).data;
    t.ok(ds.goal ? ds.goal.confidence === 'on_track' : ds.confidence === 'on_track', 'mục tiêu vẫn giữ mức tự tin chung riêng của nó', ds.confidence || (ds.goal || {}).confidence);
    r = await mgr.post(`/goals/krs/${kr}/checkins`, { confidence: 'off_track', value: '8' });
    t.status(r, 200, 'check-in một KR');
    t.ok((await krOf()).confidence === 'off_track', 'check-in một KR ghi mức tự tin vào chính KR đó');
    t.status(await staff2.post(`/goals/${g}/checkins`, { confidence: 'on_track', confidences: { [kr]: 'at_risk' } }), 403, 'người ngoài không đặt mức tự tin cho KR');
  }
}

// ---- thông báo tới người liên quan
r = await staff.get('/notifications');
const notes = Array.isArray(r.data) ? r.data : r.data.rows || r.data.items || [];
t.ok(notes.some((n) => n.entity === 'goal' && n.entity_id === g), 'người phụ trách nhận thông báo check-in hộ', r.status);

// ---- chia sẻ, đánh giá, bảng điểm
t.status(await staff.put(`/goals/${g}/viewers`, { user_ids: [U.staff2.id] }), 200, 'chia sẻ');
t.status(await staff2.get(`/goals/${g}`), 200, 'người được chia sẻ xem được');
t.status(await staff.put(`/goals/${g}/review`, { score: 100 }), 403, 'không tự đánh giá');
t.status(await mgr.put(`/goals/${g}/review`, { score: 90, comment: 'tốt' }), 200, 'trưởng phòng đánh giá');
r = await dir.get(`/goals/scoreboard?period_id=${pid}&type=personal`);
t.status(r, 200, 'bảng điểm');
t.ok(r.data.rows.some((x) => x.key === U.staff.id && x.points === 72), 'điểm = tiến độ × đánh giá', r.data.rows);
t.status(await staff.get('/goals/ext/config'), 200, 'cấu hình bảng điểm');

// ---- khóa cây, đóng kỳ
t.status(await staff.post(`/goals/periods/${pid}/lock`, { locked: true }), 403, 'nhân viên không khóa cây');
t.status(await dir.post(`/goals/periods/${pid}/lock`, { locked: true }), 200, 'khóa cây');
t.status(await staff.put(`/goals/${g}`, { title: 'khi khóa' }), 400, 'khóa: không sửa');
t.status(await staff.del(`/goals/krs/${kr}`), 400, 'khóa: không xóa KR');
t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track' }), 200, 'khóa: vẫn check-in');
t.status(await dir.post(`/goals/periods/${pid}/lock`, { locked: false }), 200, 'mở khóa');
t.status(await dir.post(`/goals/periods/${pid}/status`, { status: 'closed' }), 200, 'đóng kỳ');
t.status(await mk(staff, { title: 'x', level: 'personal' }), 400, 'kỳ đóng: không thêm');
t.status(await staff.post(`/goals/${g}/checkins`, { confidence: 'on_track' }), 400, 'kỳ đóng: không check-in');
t.status(await dir.post(`/goals/periods/${pid}/status`, { status: 'open' }), 200, 'mở lại kỳ');

// ---- sửa, xóa
t.status(await staff.put(`/goals/${g}`, { title: `Cá nhân ${tag} sửa`, status: 'done' }), 200, 'sửa mục tiêu');
t.status(await dir.del(`/goals/periods/${pid}`), 400, 'kỳ còn mục tiêu không xóa');
t.status(await dir.del(`/goals/${gOrg}`), 400, 'còn mục tiêu con không xóa');
t.status(await staff.del(`/goals/krs/${kr}`), 200, 'xóa KR');
for (const [c, id] of [[staff, g], [mgr, gDept], [dir, gOrg]]) t.status(await c.del(`/goals/${id}`), 200, `xóa mục tiêu ${id}`);
t.status(await staff.get(`/goals/${g}`), 404, 'đã xóa');
t.status(await dir.del(`/goals/periods/${pid}`), 200, 'xóa kỳ trống');
t.status(await admin.get('/goals/meta'), 200, 'admin meta');

process.exit(t.report('goals'));
