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

// ---- KR lấy số từ Bảng dữ liệu (chỉ cổng Rust; bản Node bỏ qua sạch)
{
  const bang = await staff.post('/tables', { name: `Hồ sơ nghiệm thu ${tag}` });
  // Mục tiêu RIÊNG cho phần này: các KR thêm vào đây sẽ đổi tiến độ, mà phần bảng điểm bên dưới đo tiến độ của `g`.
  const rB = await mk(staff, { title: `Nguồn bảng ${tag}`, level: 'personal', visibility: 'private' });
  t.status(rB, 200, 'mục tiêu riêng để kiểm nguồn Bảng dữ liệu');
  const gB = rB.data.id;
  const det0 = await staff.get(`/goals/${g}`);
  const coNguon = bang.status === 200 && det0.status === 200 && Array.isArray(det0.data.krs) && det0.data.krs[0] && 'src_table_id' in det0.data.krs[0];
  t.ok(det0.status === 200 && Array.isArray(det0.data.krs) && det0.data.krs.length > 0, 'mục tiêu dò có KR để kiểm được cột nguồn (nếu không thì cả khối dưới bị bỏ qua âm thầm)', det0.data.krs && det0.data.krs.length);
  if (coNguon) {
    const T = bang.data.id;
    const tbl = (await staff.get(`/tables/${T}`)).data;
    const prim = tbl.columns[0];
    const cTien = (await staff.post(`/tables/${T}/columns`, { name: 'Giá trị', type: 'number', options: { decimals: 0 } })).data.id;
    const them = (ten, tien) => staff.post(`/tables/${T}/records`, { data: { [`c${prim.id}`]: ten, [`c${cTien}`]: tien } });
    await them('Hồ sơ A', 10);
    await them('Hồ sơ B', 25);

    // Cấu hình sai bị chặn ngay lúc lưu, không đợi tới lúc xem mới báo.
    t.status(await staff.post(`/goals/${gB}/krs`, { title: 'KR nguồn thiếu ô', kind: 'number', target_value: 10, src_table_id: T }), 400, 'thiếu ô tổng hợp bị từ chối');
    t.status(await staff.post(`/goals/${gB}/krs`, { title: 'KR ô lạ', kind: 'number', target_value: 10, src_table_id: T, src_field: 'tong_hop' }), 400, 'ô tổng hợp sai dạng bị từ chối');
    t.status(await staff.post(`/goals/${gB}/krs`, { title: 'KR cột lạ', kind: 'number', target_value: 10, src_table_id: T, src_field: 'c999999:sum' }), 400, 'cột không có bị từ chối');
    t.status(await staff.post(`/goals/${gB}/krs`, { title: 'KR bảng lạ', kind: 'number', target_value: 10, src_table_id: 999999, src_field: 'count' }), 400, 'bảng không có (hoặc không được xem) bị từ chối');
    t.status(await staff.post(`/goals/${gB}/krs`, { title: 'KR hai nguồn', kind: 'number', target_value: 10, auto_tasks: true, src_table_id: T, src_field: 'count' }), 400, 'một KR không lấy số từ hai nguồn cùng lúc');
    // Người ngoài không được mượn mục tiêu để soi bảng của người khác.
    t.status(await staff2.post(`/goals/${gDept}/krs`, { title: 'KR soi bảng', kind: 'number', target_value: 10, src_table_id: T, src_field: 'count' }), 403, 'người ngoài không gắn nguồn vào mục tiêu không phải của mình');

    r = await staff.post(`/goals/${gB}/krs`, { title: 'Số hồ sơ nghiệm thu', kind: 'number', start_value: 0, target_value: 4, src_table_id: T, src_field: 'count' });
    t.status(r, 200, 'thêm KR lấy số từ Bảng dữ liệu');
    const krB = r.data.id;
    const lay = async (id) => (await staff.get(`/goals/${gB}`)).data.krs.find((x) => x.id === id) || {};
    let kb = await lay(krB);
    t.ok(kb.current_value === 2 && !kb.src_error, 'số lấy đúng: đếm 2 dòng', { current_value: kb.current_value, src_error: kb.src_error });
    t.ok(kb.progress === 50, 'tiến độ KR theo số lấy về (2/4 = 50%)', kb.progress);

    await them('Hồ sơ C', 5);
    kb = await lay(krB);
    t.ok(kb.current_value === 3, 'thêm dòng thì số tự cập nhật khi xem lại', kb.current_value);

    // Không cho ghi đè bằng tay: số do bảng quyết, không thì hai nguồn đá nhau.
    r = await staff.post(`/goals/krs/${krB}/checkins`, { confidence: 'on_track', value: 99 });
    t.ok(r.status >= 400 || (await lay(krB)).current_value === 3, 'check-in tay không ghi đè được số lấy từ bảng', { status: r.status });

    r = await staff.post(`/goals/${gB}/krs`, { title: 'Tổng giá trị', kind: 'number', start_value: 0, target_value: 100, src_table_id: T, src_field: `c${cTien}:sum` });
    t.status(r, 200, 'thêm KR tổng một cột số');
    t.ok((await lay(r.data.id)).current_value === 40, 'tổng cột số đúng (10+25+5)', (await lay(r.data.id)).current_value);

    // Gỡ nguồn thì KR trở lại nhập tay.
    t.status(await staff.put(`/goals/krs/${krB}`, { src_table_id: null, src_field: null }), 200, 'gỡ nguồn Bảng dữ liệu khỏi KR');
    t.ok((await lay(krB)).src_table_id == null, 'KR đã gỡ nguồn');
    t.status(await staff.post(`/goals/krs/${krB}/checkins`, { confidence: 'on_track', value: 1 }), 200, 'gỡ nguồn xong thì check-in tay lại được');
  }
  // Dọn mục tiêu riêng này, không thì bảng điểm và phép xóa kỳ ở dưới đếm nhầm.
  if (gB) await staff.del(`/goals/${gB}`);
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

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Dòng 594 — BỘ CHỈ SỐ, NHÓM CHỈ SỐ và KR theo CÔNG THỨC (chỉ cổng Rust)
// Dò bằng chính tuyến mới: Node chưa có `/goals/metrics` nên trả 404. Đây KHÔNG phải tính năng
// đang thử (tính năng là KR công thức), nên không tự xác nhận lấy mình.
{
  const thu = await dir.get('/goals/metrics');
  const laRust = thu.status === 200 && Array.isArray(thu.data && thu.data.data);
  // CANH ĐIỀU KIỆN DÒ: không phải Rust thì PHẢI là 404/501 vì tuyến chưa có. Mã khác (500, 403)
  // nghĩa là phép dò hỏng và cả khối dưới đang bị bỏ qua nhầm.
  if (!laRust) t.ok([404, 501].includes(thu.status), 'không phải cổng Rust: tuyến bộ chỉ số chưa có (mã khác 404 ⇒ phép dò hỏng)', thu.status);
  if (laRust) {
    const pid2 = (await dir.post('/goals/periods', { kind: 'month', year: 2032, month: 5, name: `Kỳ CS ${tag}` })).data.id;
    const gCS = (await dir.post('/goals', { period_id: pid2, title: `Chỉ số ${tag}`, level: 'org' })).data.id;

    // --- nhóm chỉ số
    t.status(await staff.post('/goals/metric-groups', { name: 'Nhóm lén' }), 403, 'nhân viên không sửa bộ chỉ số dùng chung');
    let rg = await dir.post('/goals/metric-groups', { name: `Hồ sơ ${tag}`, sort_order: 1 });
    t.status(rg, 200, 'tạo nhóm chỉ số');
    const nhom = rg.data.id;
    t.status(await dir.post('/goals/metric-groups', { name: '' }), 400, 'nhóm chỉ số thiếu tên');
    t.ok((await staff.get('/goals/metric-groups')).data.data.some((x) => x.id === nhom), 'nhân viên đọc được danh mục nhóm');

    // --- chỉ số
    t.status(await dir.post('/goals/metrics', { code: 'Hồ Sơ', name: 'x' }), 400, 'mã chỉ số có dấu bị từ chối');
    t.status(await dir.post('/goals/metrics', { code: '1abc', name: 'x' }), 400, 'mã chỉ số bắt đầu bằng số bị từ chối');
    t.status(await dir.post('/goals/metrics', { code: 'm_x', name: 'x', kind: 'sai' }), 400, 'kiểu chỉ số sai bị từ chối');
    t.status(await dir.post('/goals/metrics', { code: 'm_x', name: 'x', direction: 'ngang' }), 400, 'chiều tốt sai bị từ chối');
    t.status(await dir.post('/goals/metrics', { code: 'm_x', name: 'x', group_id: 999999 }), 400, 'nhóm chỉ số không tồn tại bị từ chối');
    const mcode = `tl_dung_han_${Date.now() % 100000}`;
    let rm = await dir.post('/goals/metrics', { code: mcode, name: 'Tỷ lệ hồ sơ đúng hạn', kind: 'percent', direction: 'up', group_id: nhom });
    t.status(rm, 200, 'tạo chỉ số phần trăm');
    const cs = rm.data.id;
    t.ok(rm.data.unit === '%', 'chỉ số phần trăm tự lấy đơn vị %', rm.data.unit);
    t.status(await dir.post('/goals/metrics', { code: mcode, name: 'Trùng mã' }), 400, 'trùng mã chỉ số bị từ chối');
    t.status(await dir.put(`/goals/metrics/${cs}`, { code: 'doi_ma' }), 400, 'không đổi được mã chỉ số');
    t.status(await dir.put(`/goals/metrics/${cs}`, { name: 'Tỷ lệ hồ sơ đúng hạn (sửa)' }), 200, 'sửa tên chỉ số');
    t.status(await dir.del(`/goals/metric-groups/${nhom}`), 400, 'nhóm còn chỉ số thì không xóa');

    // --- KR trỏ vào chỉ số: thừa hưởng kiểu và đơn vị
    let rk = await dir.post(`/goals/${gCS}/krs`, { title: 'Đúng hạn', metric_id: cs, target_value: 95, code: 'dung_han' });
    t.status(rk, 200, 'thêm KR gắn chỉ số');
    const kDH = rk.data.id;
    let xem = (await dir.get(`/goals/${gCS}`)).data;
    const oKR = (id) => xem.krs.find((x) => x.id === id) || {};
    t.ok(oKR(kDH).kind === 'percent' && oKR(kDH).unit === '%', 'KR thừa hưởng kiểu và đơn vị của chỉ số', [oKR(kDH).kind, oKR(kDH).unit]);
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'x', metric_id: 999999, target_value: 1 }), 400, 'chỉ số không tồn tại bị từ chối');
    t.status(await dir.del(`/goals/metrics/${cs}`), 400, 'chỉ số đang dùng thì không xóa, chỉ ngừng dùng');

    // --- mã KR: tự sinh, hợp lệ, không trùng
    rk = await dir.post(`/goals/${gCS}/krs`, { title: 'Tiếp nhận', kind: 'number', target_value: 200, code: 'tiep_nhan' });
    t.status(rk, 200, 'thêm KR mẫu số');
    const kTN = rk.data.id;
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'x', kind: 'number', target_value: 1, code: 'tiep_nhan' }), 400, 'mã KR trùng trong cùng mục tiêu bị từ chối');
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'x', kind: 'number', target_value: 1, code: 'Mã Sai' }), 400, 'mã KR có dấu bị từ chối');
    rk = await dir.post(`/goals/${gCS}/krs`, { title: 'Không khai mã', kind: 'number', target_value: 1 });
    t.status(rk, 200, 'thêm KR không khai mã');
    const kTuSinh = rk.data.id;
    xem = (await dir.get(`/goals/${gCS}`)).data;
    t.ok(/^kr\d+$/.test(oKR(kTuSinh).code || ''), 'mã KR tự sinh dạng kr<N>', oKR(kTuSinh).code);
    t.status(await dir.del(`/goals/krs/${kTuSinh}`), 200, 'xóa KR tự sinh');

    // --- KR công thức
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'Thiếu công thức', kind: 'formula', target_value: 100 }), 400, 'KR công thức thiếu công thức bị từ chối');
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'Sai mã', kind: 'formula', formula: 'khong_co * 2', target_value: 100 }), 400, 'công thức gọi mã không có bị từ chối');
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'Tự gọi', kind: 'formula', code: 'tu_goi', formula: 'tu_goi + 1', target_value: 100 }), 400, 'công thức tự tham chiếu bị từ chối');
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'Không phải công thức', kind: 'number', target_value: 10, formula: 'tiep_nhan * 2' }), 400, 'KR không phải kiểu công thức thì không nhận công thức');
    rk = await dir.post(`/goals/${gCS}/krs`, { title: 'Tỷ lệ tính ra', kind: 'formula', code: 'ty_le', formula: 'dung_han / tiep_nhan * 100', start_value: 0, target_value: 100, unit: '%' });
    t.status(rk, 200, 'thêm KR tính theo công thức');
    const kTL = rk.data.id;
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'Vòng', kind: 'formula', code: 'vong', formula: 'ty_le + 1', target_value: 1 }), 200, 'công thức chồng công thức được phép');
    t.status(await dir.put(`/goals/krs/${kTL}`, { formula: 'vong * 2' }), 400, 'công thức vòng tròn bị từ chối');

    // --- check-in vào KR nguồn thì KR công thức tự đổi theo
    t.status(await dir.post(`/goals/krs/${kDH}/checkins`, { confidence: 'on_track', value: 90 }), 200, 'check-in KR tử số');
    t.status(await dir.post(`/goals/krs/${kTN}/checkins`, { confidence: 'on_track', value: 200 }), 200, 'check-in KR mẫu số');
    xem = (await dir.get(`/goals/${gCS}`)).data;
    t.ok(Math.abs((oKR(kTL).current_value || 0) - 45) < 0.01, 'KR công thức tính ra 90/200*100 = 45', xem.krs.map((x) => [x.code, x.kind, x.current_value, x.formula]));
    t.ok(Math.abs((oKR(kTL).progress || 0) - 45) < 0.01, 'tiến độ KR công thức theo giá trị tính ra', oKR(kTL).progress);
    t.status(await dir.post(`/goals/krs/${kTN}/checkins`, { confidence: 'on_track', value: 100 }), 200, 'check-in lại KR mẫu số');
    xem = (await dir.get(`/goals/${gCS}`)).data;
    t.ok(Math.abs((oKR(kTL).current_value || 0) - 90) < 0.01, 'đổi mẫu số thì KR công thức tính lại ngay', oKR(kTL).current_value);
    t.ok(!xem.krs.some((x) => x.id === kTL && x.current_value === 45), 'không giữ lại giá trị công thức của lượt trước');

    // --- công thức không lấy số từ hai nguồn
    t.status(await dir.put(`/goals/krs/${kTL}`, { auto_tasks: true }), 400, 'KR công thức không đồng thời theo việc liên kết');

    // --- ngừng dùng chỉ số thì không gắn mới được nữa
    t.status(await dir.put(`/goals/metrics/${cs}`, { is_active: false }), 200, 'ngừng dùng chỉ số');
    t.status(await dir.post(`/goals/${gCS}/krs`, { title: 'x', metric_id: cs, target_value: 1 }), 400, 'không gắn chỉ số đã ngừng dùng');
    t.ok(!(await dir.get('/goals/metrics')).data.data.some((x) => x.id === cs), 'danh sách mặc định bỏ chỉ số đã ngừng dùng');
    t.ok((await dir.get('/goals/metrics?all=1')).data.data.some((x) => x.id === cs), 'xem cả chỉ số đã ngừng dùng bằng ?all=1');

    await dir.del(`/goals/${gCS}`);
    await dir.del(`/goals/periods/${pid2}`);
  }
}

// ======================= Dòng 597 — BÌNH LUẬN GẮN TỪNG LẦN CHECK-IN =======================
// Chạy trên CẢ HAI bản: `goal_checkin` được đăng ký ở cả `goals/ext.rs` (Rust) và
// `server/modules/goals/index.js` (Node) — khi cầu nối sự kiện tắt thì chính Node ghi bình luận, nên
// thiếu một bên là tính năng chết lặng ở đúng cấu hình đang chạy thật.
{
    // KỲ và MỤC TIÊU riêng của khối này: kỳ ở trên đã bị các phép kiểm trước xoá/đóng, và mục tiêu
    // ở trên đã bị đổi trạng thái. Đặt ở cuối bộ kiểm thì phải tự dựng lấy dữ liệu nền của mình.
    let r = await dir.post('/goals/periods', { kind: 'month', year: 2032, month: 7, name: `Kỳ BL ${tag}` });
    const pBl = r.data.id;
    t.ok(r.status === 200 && pBl, 'tạo kỳ riêng cho phần bình luận check-in', r.data);
    r = await staff.post('/goals', { period_id: pBl, title: `Bình luận check-in ${tag}`, level: 'personal', visibility: 'private' });
    const gBl = r.data.id;
    t.ok(r.status === 200 && gBl, 'tạo mục tiêu riêng để thử bình luận check-in', r.data);
    r = await staff.post(`/goals/${gBl}/krs`, { title: 'Chỉ tiêu', kind: 'number', target_value: 10 });
    t.ok(r.status === 200, 'thêm KR cho mục tiêu đó', r.data);
    r = await staff.post(`/goals/${gBl}/checkins`, { confidence: 'on_track', note: 'lần đầu' });
    t.ok(r.status === 200, 'check-in lần đầu', r.data);
    r = await staff.post(`/goals/${gBl}/checkins`, { confidence: 'at_risk', note: 'lần hai' });
    t.ok(r.status === 200, 'check-in lần hai', r.data);
    r = await staff.get(`/goals/${gBl}`);
    const ck = (r.data.checkins || [])[0];
    t.ok(!!ck && ck.comment_count === 0, 'mỗi lần check-in có sẵn số đếm bình luận', { so: (r.data.checkins || []).length, ck });
    const cid = ck && ck.id;
    // Bình luận gắn vào CHÍNH lần check-in đó, không phải vào mục tiêu.
    r = await staff.post('/comments', { entity: 'goal_checkin', entity_id: cid, body: 'Tháng này tụt vì chậm hồ sơ' });
    t.ok(r.status === 200, 'bình luận được vào một lần check-in', r.data);
    r = await staff.get(`/comments?entity=goal_checkin&entity_id=${cid}`);
    t.ok(r.status === 200 && JSON.stringify(r.data).includes('chậm hồ sơ'), 'đọc lại bình luận của lần check-in đó', r.data);
    r = await staff.get(`/goals/${gBl}`);
    const lai = (r.data.checkins || []).find((x) => x.id === cid);
    t.ok(lai && lai.comment_count === 1, 'số đếm bình luận tăng đúng ở đúng dòng', r.data.checkins);
    t.ok((r.data.checkins || []).filter((x) => x.id !== cid).every((x) => x.comment_count === 0), 'các lần check-in khác không bị tính lây');
    // Quyền MƯỢN NGUYÊN của mục tiêu: người ngoài không xem, không bình luận.
    t.ok([403, 404].includes((await staff2.get(`/comments?entity=goal_checkin&entity_id=${cid}`)).status), 'người ngoài không đọc được bình luận của lần check-in');
    t.ok([403, 404].includes((await staff2.post('/comments', { entity: 'goal_checkin', entity_id: cid, body: 'x' })).status), 'người ngoài không bình luận được');
    // Lần check-in không có thật thì không mở đường vòng.
    t.ok([403, 404].includes((await staff.post('/comments', { entity: 'goal_checkin', entity_id: 99999999, body: 'x' })).status), 'lần check-in không có thì không bình luận được');
    // Không đính tệp vào một lần check-in — tệp vẫn thuộc về chính mục tiêu.
    t.ok([400, 403, 404].includes((await staff.get('/files?entity=goal_checkin&entity_id=' + cid)).status) || ((await staff.get('/files?entity=goal_checkin&entity_id=' + cid)).data || []).length === 0, 'không treo tệp vào một lần check-in');
}

// ======================= Dòng 593 — LIÊN KẾT CHÉO GIỮA CÁC MỤC TIÊU =======================
// Chỉ cổng Rust (Node chưa có tuyến này). Dò bằng CHÍNH tuyến liên kết, trên một mục tiêu người dò
// CHẮC CHẮN xem được — hỏi id bất kỳ thì Node trả 403 vì không có quyền, và phép dò hiểu nhầm là Rust.
// Nếu mã trả về không phải 404/501 thì phép dò hỏng ⇒ báo lỗi chứ không lặng lẽ bỏ qua.
{
  {
    let r = await dir.post('/goals/periods', { kind: 'month', year: 2032, month: 9, name: `Kỳ LK ${tag}` });
    const pLk = r.data.id;
    t.ok(r.status === 200 && pLk, 'tạo kỳ riêng cho phần liên kết chéo', r.data);
    const mkLk = (c, b) => c.post('/goals', { period_id: pLk, ...b });
    r = await mkLk(dir, { title: `LK Ban ${tag}`, level: 'org' });
    const lkBan = r.data.id;
    r = await mkLk(mgr, { title: `LK Phòng ${tag}`, level: 'dept', department_id: HCTH });
    const lkPhong = r.data.id;
    r = await mkLk(staff, { title: `LK Cá nhân ${tag}`, level: 'personal' });
    const lkCn = r.data.id;
    r = await mkLk(staff, { title: `LK Kín ${tag}`, level: 'personal', visibility: 'private' });
    const lkKin = r.data.id;
    r = await mkLk(staff2, { title: `LK Người khác ${tag}`, level: 'personal', visibility: 'private' });
    const lkNgoai = r.data.id;
    t.ok([lkBan, lkPhong, lkCn, lkKin, lkNgoai].every(Boolean), 'dựng đủ mục tiêu để thử liên kết', { lkBan, lkPhong, lkCn, lkKin, lkNgoai });

    const thu = await staff.get(`/goals/${lkCn}/links`);
    const laRust = thu.status === 200 && Array.isArray(thu.data.kinds);
    if (!laRust) {
      t.ok([404, 501].includes(thu.status), 'không phải cổng Rust: bỏ qua phần liên kết chéo — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
    } else {

    // --- loại liên kết và ràng buộc ---
    t.ok(thu.data.kinds.length === 4, 'có 4 loại liên kết để chọn');
    t.status(await staff.post(`/goals/${lkCn}/links`, { target_id: lkCn }), 400, 'không liên kết với chính nó');
    t.status(await staff.post(`/goals/${lkCn}/links`, { target_id: lkBan, kind: 'bay-dau' }), 400, 'loại liên kết lạ bị từ chối');
    t.status(await staff.post(`/goals/${lkCn}/links`, {}), 400, 'thiếu mục tiêu cần liên kết');
    // Mục tiêu KÍN của người khác: trả 400 "không tìm thấy", KHÔNG nói là có tồn tại.
    r = await staff.post(`/goals/${lkCn}/links`, { target_id: lkNgoai });
    t.ok(r.status === 400 && !JSON.stringify(r.data).includes('Người khác'), 'không liên kết tới mục tiêu mình không xem được, và không lộ tên', r.data);
    t.status(await staff.post(`/goals/${lkCn}/links`, { target_id: 99999999 }), 400, 'mục tiêu không có thật');

    // --- thêm liên kết thật ---
    r = await staff.post(`/goals/${lkCn}/links`, { target_id: lkBan, kind: 'align', note: 'góp phần vào chỉ tiêu Ban' });
    t.ok(r.status === 200 && r.data.items.length === 1 && r.data.items[0].goal_id === lkBan && r.data.items[0].kind === 'align', 'thêm liên kết góp phần', r.data);
    t.status(await staff.post(`/goals/${lkCn}/links`, { target_id: lkBan, kind: 'relate' }), 400, 'không liên kết trùng hai lần');
    // Chiều ngược: từ đầu kia nhìn sang phải thấy ĐÚNG quan hệ ngược, không thấy y nguyên.
    r = await dir.get(`/goals/${lkBan}/links`);
    const nguoc = r.data.items.find((x) => x.goal_id === lkCn);
    t.ok(nguoc && nguoc.incoming === true && nguoc.kind === 'aligned_by', 'đầu kia thấy quan hệ CHIỀU NGƯỢC', r.data.items);
    r = await staff.post(`/goals/${lkCn}/links`, { target_id: lkPhong, kind: 'blocked_by' });
    t.ok(r.status === 200 && r.data.items.length === 2, 'thêm được nhiều liên kết — quan hệ nhiều–nhiều', r.data.items && r.data.items.length);
    r = await mgr.get(`/goals/${lkPhong}/links`);
    t.ok((r.data.items.find((x) => x.goal_id === lkCn) || {}).kind === 'blocks', 'chặn ↔ bị chặn đổi đúng chiều', r.data.items);

    // --- quyền ---
    t.status(await staff2.post(`/goals/${lkBan}/links`, { target_id: lkPhong }), 403, 'người không sửa được mục tiêu thì không thêm liên kết');
    t.status(await staff2.del(`/goals/${lkCn}/links/${lkBan}`), 403, 'người ngoài không gỡ liên kết');
    // Liên kết KHÔNG phải cách chia sẻ: mục tiêu kín vẫn kín với người không được xem.
    r = await staff.post(`/goals/${lkKin}/links`, { target_id: lkBan, kind: 'relate' });
    t.ok(r.status === 200, 'liên kết mục tiêu kín vào mục tiêu Ban', r.data);
    r = await staff2.get(`/goals/${lkBan}/links`);
    t.ok(!r.data.items.some((x) => x.goal_id === lkKin), 'người không xem được mục tiêu kín thì KHÔNG thấy nó trong danh sách liên kết', r.data.items);
    t.ok(r.data.items.some((x) => x.goal_id === lkCn), 'nhưng vẫn thấy liên kết tới mục tiêu mình xem được', r.data.items);

    // --- đã là cha–con trong cây thì thôi ---
    r = await mkLk(staff, { title: `LK Con ${tag}`, level: 'personal', parent_id: lkPhong });
    const lkCon = r.data.id;
    t.status(await staff.post(`/goals/${lkCon}/links`, { target_id: lkPhong }), 400, 'cha–con trong cây thì không thêm liên kết chéo nữa');

    // --- tiến độ KHÔNG lan theo liên kết chéo ---
    const truoc = (await dir.get(`/goals/${lkBan}`)).data.progress;
    r = await staff.post(`/goals/${lkCn}/krs`, { title: 'Chỉ tiêu lan', kind: 'number', target_value: 10 });
    await staff.post(`/goals/krs/${r.data.id}/checkins`, { confidence: 'on_track', value: '10' });
    const sau = (await dir.get(`/goals/${lkBan}`)).data.progress;
    t.ok(truoc === sau, 'tiến độ KHÔNG lan theo liên kết chéo (chỉ lan theo cây)', { truoc, sau });

    // --- chi tiết mục tiêu kèm sẵn liên kết ---
    r = await staff.get(`/goals/${lkCn}`);
    t.ok(Array.isArray(r.data.links) && r.data.links.length === 2, 'chi tiết mục tiêu kèm sẵn danh sách liên kết', r.data.links);
    t.ok(r.data.links.every((x) => x.title && x.kind_label), 'mỗi liên kết có tên và nhãn quan hệ đọc được', r.data.links);

    // --- gỡ từ bất kỳ đầu nào ---
    r = await dir.del(`/goals/${lkBan}/links/${lkCn}`);
    t.ok(r.status === 200 && !r.data.items.some((x) => x.goal_id === lkCn), 'gỡ được liên kết từ ĐẦU KIA của nó', r.data.items);
    t.status(await dir.del(`/goals/${lkBan}/links/${lkCn}`), 404, 'gỡ lần nữa thì không còn gì để gỡ');
    r = await staff.get(`/goals/${lkCn}/links`);
    t.ok(r.data.items.length === 1, 'gỡ đúng một liên kết, các liên kết khác còn nguyên', r.data.items);
    }
  }
}

process.exit(t.report('goals'));
