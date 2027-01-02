// Hợp đồng API phân hệ Đề xuất (chạy được trên Node và qua cổng Rust). Phần đề xuất tách từ requests-workflow.
import E from '../lib/env.cjs';
const require = E.repoRequire;
const { readZip } = require(E.repoPath('server/lib/zip'));
const { readXlsx } = require(E.repoPath('server/lib/xlsx'));
const { docxText } = require(E.repoPath('server/lib/docx-template'));
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');

const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const NEW_PW = E.env.TEST_PW;
let pass = 0; let fail = 0; const fails = [];
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; fails.push(`${name}${extra ? ` — ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 300)}` : ''}`); } };

class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { raw = false, form = null } = {}) {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(`${BASE}/api${path}`, { method, headers, body: payload, redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const kv = c.split(';')[0]; if (kv.startsWith('qtdh_sid=')) this.cookie = kv; }
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b || {}); }
  put(p, b) { return this.req('PUT', p, b || {}); }
  del(p) { return this.req('DELETE', p); }
  async login(username, password) {
    let r = await this.post('/auth/login', { username, password });
    if (r.status !== 200 && password !== NEW_PW) r = await this.post('/auth/login', { username, password: NEW_PW });
    if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi: ${JSON.stringify(r.data)}`);
    const me = await this.get('/auth/me');
    if (me.data && (me.data.must_change_password || (me.data.user && me.data.user.must_change_password))) {
      await this.post('/auth/change-password', { old_password: password, new_password: NEW_PW });
      await this.post('/auth/login', { username, password: NEW_PW });
    }
    this.me = (await this.get('/auth/me')).data;
    return this;
  }
  async upload(name, buf, mime) {
    const fd = new FormData();
    fd.append('files', new Blob([buf], { type: mime }), name);
    const r = await this.req('POST', '/files', undefined, { form: fd });
    if (r.status !== 200) throw new Error(`Tải tệp lỗi: ${JSON.stringify(r.data)}`);
    return r.data[0];
  }
}

const admin = await new Client('admin').login('admin', ADMIN_PW);
const U = await E.personas();
// Người thử theo vai trò: mgr = phụ trách HCTH (quản lý trực tiếp của staff), staff, staff5 = nhân viên HCTH,
// gd = Giám đốc, kt = phụ trách kế toán (phòng KHTC), hr = nhân sự
const users = {};
for (const k of ['mgr', 'staff', 'gd', 'kt', 'staff5', 'hr']) {
  const p = U[{ gd: 'director', kt: 'mgrKt' }[k] || k];
  users[k] = await new Client(k).login(p.username, E.env.DEFAULT_PW);
}
const { mgr, staff, gd, kt, staff5, hr } = users;
const uid = {};
for (const [k, c] of Object.entries(users)) uid[k] = (c.me.user || c.me).id;
console.log('Người dùng:', uid);

// =====================================================================================================================
// ĐỀ XUẤT
// =====================================================================================================================
let r = await admin.get('/requests/meta');
ok(r.status === 200 && r.data.fieldTypes.table && r.data.fieldTypes.formula && r.data.colTypes, 'meta có kiểu trường mới', r.data);
const meta = r.data;
r = await admin.get('/requests/types');
ok(r.status === 200 && r.data.length >= 12, 'vẫn còn 12 loại đề xuất nạp sẵn', r.data.length);
const oldType = r.data.find((t) => t.name === 'Phiếu trình');

const typeBody = {
  name: 'Đề nghị mua sắm thử nghiệm', group_name: 'Nhóm thử nghiệm', description: 'Loại đề xuất kiểm thử đợt 3', is_active: true,
  sla_editable: true, print_approved_only: false,
  fields: [
    { key: 'tieu_de_nhom_1', label: 'Thông tin mua sắm', type: 'title' },
    { key: 'noi_dung', label: 'Nội dung', type: 'richtext', required: true },
    { key: 'hang_hoa', label: 'Danh mục hàng hóa', type: 'table', required: true, columns: [
      { key: 'ten', label: 'Tên hàng', type: 'text', required: true }, { key: 'so_luong', label: 'Số lượng', type: 'number' },
      { key: 'don_gia', label: 'Đơn giá', type: 'money' }, { key: 'thanh_tien', label: 'Thành tiền', type: 'money' }] },
    { key: 'chi_phi_khac', label: 'Chi phí khác', type: 'money' },
    { key: 'tong_du_toan', label: 'Tổng dự toán', type: 'formula', formula: 'sum(hang_hoa.thanh_tien) + chi_phi_khac', format: 'money' },
    { key: 'ho_so', label: 'Hồ sơ kèm theo', type: 'files' },
    { key: 'so_tien_chot', label: 'Số tiền chốt', type: 'money', required: true, approver_step: 'b_duyet' },
  ],
  steps: [
    { key: 'b1', name: 'Quản lý trực tiếp', approver_type: 'direct_manager', sla_hours: 8 },
    { key: 'b_duyet', name: 'Kế toán duyệt', approver_type: 'user', user_id: uid.kt,
      cond: { match: 'any', groups: [{ match: 'all', items: [{ kind: 'field', field: 'tong_du_toan', op: '>', value: '1.000.000' }] }, { items: [{ kind: 'expr', expr: 'chi_phi_khac / 1000', op: '>=', value: '5000' }] }] } },
    { key: 'b_gd', name: 'Giám đốc', approver_type: 'director', cond: { match: 'all', groups: [{ items: [{ kind: 'field', field: 'so_tien_chot', op: '>', value: '10000000' }] }] } },
  ],
  cond_followers: [{ cond: { groups: [{ items: [{ kind: 'field', field: 'tong_du_toan', op: '>', value: '5000000' }] }] }, user_ids: [uid.hr] }],
};
r = await staff.post('/requests/types', typeBody);
ok(r.status === 403, 'nhân viên không tạo được loại đề xuất', r);
r = await admin.post('/requests/types', { ...typeBody, fields: [...typeBody.fields, { key: 'xx', label: 'XX', type: 'formula', formula: 'khong_co + 1' }] });
ok(r.status === 400 && /không có trong biểu mẫu/.test(r.data.error), 'công thức tham chiếu sai bị từ chối', r.data);
r = await admin.post('/requests/types', { ...typeBody, fields: [...typeBody.fields, { key: 'a1', label: 'A1', type: 'formula', formula: 'a2+1' }, { key: 'a2', label: 'A2', type: 'formula', formula: 'a1+1' }] });
ok(r.status === 400 && /vòng tròn/.test(r.data.error), 'công thức vòng tròn bị từ chối', r.data);
r = await admin.post('/requests/types', { ...typeBody, fields: [...typeBody.fields.slice(0, -1), { key: 'so_tien_chot', label: 'Số tiền chốt', type: 'money', approver_step: 'khong_co' }] });
ok(r.status === 400, 'trường người duyệt gắn bước không tồn tại bị từ chối', r.data);
r = await admin.post('/requests/types', { ...typeBody, fields: [...typeBody.fields, { key: 'bad_tbl', label: 'Bảng lỗi', type: 'table', columns: [] }] });
ok(r.status === 400, 'bảng không có cột bị từ chối', r.data);
r = await admin.post('/requests/types', typeBody);
ok(r.status === 200 && r.data.id, 'tạo loại đề xuất có trường mới', r.data);
const typeId = r.data.id;
r = await admin.get(`/requests/types/${typeId}`);
ok(r.data.steps[1].cond && r.data.steps[1].cond.match === 'any' && r.data.cond_followers.length === 1 && r.data.sla_editable === 1, 'lưu điều kiện AND/OR và người theo dõi theo điều kiện', r.data.steps[1]);

// Xem trước luồng duyệt (công thức + điều kiện)
const rows3 = [{ ten: 'Máy in', so_luong: 2, don_gia: '3.000.000', thanh_tien: '6.000.000' }, { ten: 'Mực in', so_luong: '5', don_gia: 200000, thanh_tien: 1000000 }];
r = await staff.post('/requests/flow-preview', { type_id: typeId, data: { hang_hoa: rows3, chi_phi_khac: 500000 }, sla_overrides: { b1: 4 } });
ok(r.status === 200 && r.data[1].status === 'waiting' && r.data[0].sla_hours === 4, 'xem trước: bước kế toán áp dụng, SLA người đề xuất sửa', r.data);
r = await staff.post('/requests/flow-preview', { type_id: typeId, data: { hang_hoa: [{ ten: 'Bút', thanh_tien: 10000 }], chi_phi_khac: 0 } });
ok(r.status === 200 && r.data[1].status === 'skipped', 'xem trước: điều kiện nhóm không thỏa thì bỏ bước', r.data[1]);

// Tạo đề xuất: dữ liệu sai
r = await staff.post('/requests', { type_id: typeId, title: 'Sai', data: { hang_hoa: [{ ten: 'A', so_luong: 'abc' }] } });
ok(r.status === 400 && /phải là số/.test(r.data.error), 'ô số trong bảng sai kiểu bị từ chối', r.data);
r = await staff.post('/requests', { type_id: typeId, title: 'Thiếu', submit: true, data: { noi_dung: '<p>x</p>', hang_hoa: [] } });
ok(r.status === 400, 'gửi thiếu bảng bắt buộc bị từ chối', r.data);
const fileTxt = await staff.upload('bao-gia.txt', Buffer.from('Báo giá thử nghiệm'), 'text/plain');
const otherFile = await staff5.upload('khac.txt', Buffer.from('x'), 'text/plain');
r = await staff.post('/requests', { type_id: typeId, title: 'Tệp người khác', data: { ho_so: [otherFile.id] } });
ok(r.status === 400, 'trường nhiều tệp: không dùng tệp của người khác', r.data);
r = await staff.post('/requests', {
  type_id: typeId, title: 'Mua máy in phòng HCTH', submit: true, sla_overrides: { b1: 4, b_duyet: 6 },
  data: { noi_dung: '<p onclick="x()">Đề nghị <b>mua</b> máy in<script>alert(1)</script><a href="javascript:alert(1)">x</a></p>', hang_hoa: rows3, chi_phi_khac: '500.000', ho_so: [fileTxt.id], so_tien_chot: 999 },
});
ok(r.status === 200 && r.data.status === 'pending', 'gửi đề xuất có bảng, công thức, nhiều tệp', r.data);
const reqA = r.data.id;
r = await staff.get(`/requests/${reqA}`);
const A = r.data;
ok(A.data.tong_du_toan === 7500000, 'công thức tính đúng tổng dự toán', A.data.tong_du_toan);
ok(!/script|onclick|javascript/i.test(A.data.noi_dung) && /<b>mua<\/b>/.test(A.data.noi_dung), 'làm sạch HTML phía máy chủ', A.data.noi_dung);
ok(A.data.so_tien_chot === undefined || A.data.so_tien_chot === null, 'người đề xuất không điền được trường của người duyệt', A.data.so_tien_chot);
ok(A.files_meta && A.files_meta[fileTxt.id], 'trường nhiều tệp gắn tệp vào đề xuất', A.files_meta);
ok(A.followers.includes(uid.hr), 'người theo dõi theo điều kiện được thêm', A.followers);
ok(A.steps.find((s) => s.step_key === 'b1').sla_hours === 4, 'SLA người đề xuất đặt được áp dụng', A.steps);
ok(A.perm && A.perm.link && A.perm.convert === true, 'quyền liên kết / chuyển loại', A.perm);

// Duyệt bước 1 (quản lý trực tiếp = mgr)
r = await mgr.post(`/requests/${reqA}/approve`, { note: 'Đồng ý' });
ok(r.status === 200 && r.data.stepDone, 'quản lý trực tiếp duyệt bước 1', r.data);
r = await kt.get(`/requests/${reqA}`);
ok(r.data.approver_fields && r.data.approver_fields.includes('so_tien_chot'), 'người duyệt bước chỉ định thấy trường cần điền', r.data.approver_fields);
r = await kt.post(`/requests/${reqA}/approve`, { note: 'Đồng ý' });
ok(r.status === 400 && /Số tiền chốt/.test(r.data.error), 'duyệt thiếu trường người duyệt bắt buộc bị chặn', r.data);
r = await kt.post(`/requests/${reqA}/approve`, { note: 'Chốt', data: { so_tien_chot: '20.000.000' } });
ok(r.status === 200 && r.data.stepDone && !r.data.final, 'người duyệt điền số tiền chốt và duyệt (chuyển Giám đốc)', r.data);
r = await gd.get(`/requests/${reqA}`);
ok(r.data.data.so_tien_chot === 20000000 && r.data.perm.approve, 'số tiền chốt lưu, đến lượt Giám đốc', r.data.data.so_tien_chot);

// Đề xuất B: số tiền chốt nhỏ → bước Giám đốc bị bỏ qua khi đánh giá lại điều kiện
r = await staff.post('/requests', { type_id: typeId, title: 'Mua mực in', submit: true, data: { noi_dung: '<p>Mực</p>', hang_hoa: rows3, chi_phi_khac: 0 } });
const reqB = r.data.id;
await mgr.post(`/requests/${reqB}/approve`, {});
r = await kt.post(`/requests/${reqB}/approve`, { data: { so_tien_chot: 5000000 } });
ok(r.status === 200 && r.data.final === true, 'đánh giá lại điều kiện: bỏ bước Giám đốc, đề xuất được duyệt', r.data);
r = await staff.get(`/requests/${reqB}`);
ok(r.data.status === 'approved' && r.data.steps.some((s) => s.step_key === 'b_gd' && s.status === 'skipped'), 'bước Giám đốc ghi nhận bỏ qua', r.data.steps.map((s) => [s.step_key, s.status]));

// Giao hẳn bước
r = await staff.post('/requests', { type_id: typeId, title: 'Mua giấy', submit: true, data: { noi_dung: '<p>Giấy</p>', hang_hoa: rows3 } });
const reqC = r.data.id;
r = await staff.post(`/requests/${reqC}/transfer-step`, { user_id: uid.staff5 });
ok(r.status === 403, 'người đề xuất không giao bước được', r.data);
r = await mgr.post(`/requests/${reqC}/transfer-step`, { user_id: uid.staff });
ok(r.status === 400, 'không giao bước cho người đề xuất', r.data);
r = await mgr.post(`/requests/${reqC}/transfer-step`, { user_id: uid.staff5, note: 'Đồng nghiệp xử lý thay' });
ok(r.status === 200, 'giao hẳn bước cho người khác', r.data);
r = await mgr.post(`/requests/${reqC}/approve`, {});
ok(r.status === 403, 'người đã giao bước không duyệt được nữa', r.data);
r = await staff5.post(`/requests/${reqC}/approve`, {});
ok(r.status === 200 && r.data.stepDone, 'người nhận bước duyệt được', r.data);
r = await staff.get(`/requests/${reqC}`);
ok(r.data.steps[0].approvers.some((a) => a.status === 'transferred' && a.user_id === uid.mgr), 'lượt duyệt cũ ghi trạng thái đã giao bước', r.data.steps[0].approvers);

// Liên kết
r = await staff.post(`/requests/${reqA}/links`, { target_type: 'request', target_id: reqB, note: 'Cùng đợt mua sắm' });
ok(r.status === 200, 'liên kết đề xuất với đề xuất', r.data);
const linkAB = r.data.id;
r = await staff.post(`/requests/${reqB}/links`, { target_type: 'request', target_id: reqA });
ok(r.status === 400, 'không tạo trùng liên kết hai chiều', r.data);
r = await staff.get(`/requests/${reqB}/links`);
ok(r.data.some((l) => l.dir === 'in' && l.target.id === reqA), 'liên kết hiển thị ở đề xuất bên kia', r.data);
r = await staff.post(`/requests/${reqA}/links`, { target_type: 'request', target_id: reqA });
ok(r.status === 400, 'không liên kết với chính nó', r.data);
r = await staff5.post(`/requests/${reqB}/links`, { target_type: 'request', target_id: reqA });
ok(r.status === 403, 'người không xem được đề xuất không liên kết được', r.data);
r = await staff.get('/requests/link-search?type=request&q=Mua');
ok(r.status === 200 && r.data.length >= 2, 'tìm đề xuất để liên kết', r.data);

// Nhãn theo nhóm
r = await staff.post('/requests/labels', { group_name: 'Nhóm thử nghiệm', name: 'Ưu tiên' });
ok(r.status === 403, 'nhân viên không tạo nhãn', r.data);
r = await admin.post('/requests/labels', { group_name: 'Nhóm thử nghiệm', name: 'Ưu tiên', color: 'red' });
ok(r.status === 200, 'tạo nhãn theo nhóm', r.data);
const labelId = r.data.id;
r = await admin.post('/requests/labels', { group_name: 'Ban QLDA', name: 'Nhãn nhóm khác' });
const otherLabel = r.data.id;
r = await admin.post('/requests/labels', { group_name: 'Nhóm thử nghiệm', name: 'ưu tiên' });
ok(r.status === 400, 'không trùng tên nhãn trong nhóm', r.data);
r = await staff.put(`/requests/${reqA}/labels`, { label_ids: [otherLabel] });
ok(r.status === 400, 'không gắn nhãn của nhóm khác', r.data);
r = await staff.put(`/requests/${reqA}/labels`, { label_ids: [labelId] });
ok(r.status === 200, 'gắn nhãn đề xuất', r.data);
r = await staff.get(`/requests?scope=mine&label_id=${labelId}`);
ok(r.data.length === 1 && r.data[0].id === reqA && r.data[0].label_ids.includes(labelId), 'lọc danh sách theo nhãn', r.data.map((x) => x.id));
r = await staff5.put(`/requests/${reqA}/labels`, { label_ids: [] });
ok(r.status === 403, 'người không liên quan không gắn nhãn', r.data);

// Xuất Excel theo nhóm, mỗi trạng thái một sheet
let res = await admin.req('GET', `/requests/export-group?category=${encodeURIComponent('Nhóm thử nghiệm')}`, undefined, { raw: true });
let buf = Buffer.from(await res.arrayBuffer());
let sheets = readXlsx(buf);
ok(res.status === 200 && sheets.length === 6 && sheets.find((s) => s.name === 'Chờ duyệt').rows.length >= 3 && sheets.find((s) => s.name === 'Đã duyệt').rows.length === 2, 'xuất Excel nhóm: mỗi trạng thái một sheet', sheets.map((s) => [s.name, s.rows.length]));
ok(sheets[0].rows[0].includes('Tổng dự toán') && sheets[0].rows[0].includes('Nhãn'), 'xuất Excel có cột trường biểu mẫu và nhãn', sheets[0].rows[0]);

// Báo cáo SLA theo nhóm, theo người duyệt
r = await admin.get('/requests/report/sla');
ok(r.status === 200 && Array.isArray(r.data.by_group) && r.data.by_group.some((g) => g.group_name === 'Nhóm thử nghiệm') && 'late_pct' in r.data.by_approver[0], 'báo cáo SLA có theo nhóm và người duyệt so với SLA', r.data.by_group);
res = await admin.req('GET', '/requests/report/sla?format=xlsx&by=group', undefined, { raw: true });
ok(res.status === 200 && /spreadsheet/.test(res.headers.get('content-type')), 'xuất Excel báo cáo theo nhóm');

// Bảng: nhập từ Excel/CSV
const csv = 'Tên hàng;Số lượng;Đơn giá;Thành tiền\nBút bi;10;5.000;50.000\nGiấy A4;2;80.000;160.000\nTổng cộng;;;210.000\n';
r = await staff.post('/requests/table-parse', { name: 'hang.csv', data: Buffer.from(csv).toString('base64'), columns: typeBody.fields[2].columns });
ok(r.status === 200 && r.data.rows.length === 2 && r.data.rows[1].thanh_tien === 160000, 'đọc bảng từ CSV (bỏ dòng tổng)', r.data);
r = await staff.post('/requests/table-parse', { name: 'hang.exe', data: 'AAAA', columns: typeBody.fields[2].columns });
ok(r.status === 400, 'từ chối tệp không phải Excel/CSV', r.data);
r = await staff.get('/requests/table-options?table_id=1');
ok(r.status === 200 || r.status === 400, 'tra bảng dữ liệu (có hoặc không có dịch vụ)', r);

// Mẫu in Word
res = await admin.req('GET', `/requests/types/${typeId}/print-templates/sample`, undefined, { raw: true });
const sample = Buffer.from(await res.arrayBuffer());
ok(res.status === 200 && readZip(sample).has('word/document.xml'), 'tải mẫu in gợi ý .docx');
const sf = await admin.upload('mau-in.docx', sample, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
r = await staff.post(`/requests/types/${typeId}/print-templates`, { name: 'Mẫu thử', file_id: sf.id });
ok(r.status === 403, 'nhân viên không thêm mẫu in', r.data);
const badDoc = await admin.upload('khong-phai.docx', Buffer.from('abc'), 'application/octet-stream');
r = await admin.post(`/requests/types/${typeId}/print-templates`, { name: 'Lỗi', file_id: badDoc.id });
ok(r.status === 400, 'tệp mẫu không phải .docx hợp lệ bị từ chối', r.data);
r = await admin.post(`/requests/types/${typeId}/print-templates`, { name: 'Phiếu đề xuất mua sắm', file_id: sf.id });
ok(r.status === 200 && r.data.id && r.data.unknown.length === 0, 'thêm mẫu in .docx', r.data.unknown);
const ptpl = r.data.id;
r = await staff.get(`/requests/types/${typeId}/print-templates`);
ok(r.data.templates.length === 1 && r.data.vars.some((v) => v.var === '#hang_hoa') && r.data.vars.some((v) => v.var === 'tong_du_toan_bang_chu'), 'danh sách mẫu in và biến', r.data.vars.length);
res = await staff.req('GET', `/requests/${reqA}/print/${ptpl}`, undefined, { raw: true });
buf = Buffer.from(await res.arrayBuffer());
const txt = docxText(buf);
const zf = readZip(buf);
ok(res.status === 200 && zf.has('word/media/ma-qr-7f3a.png'), 'in đề xuất ra .docx có ảnh QR', res.status);
ok(/Máy in/.test(txt) && /Mực in/.test(txt) && /Bảy triệu năm trăm nghìn đồng/.test(txt) && /Kế toán duyệt/.test(txt), 'mẫu in: bảng lặp dòng, tiền bằng chữ, luồng duyệt', txt.slice(0, 600));
r = await staff5.req('GET', `/requests/${reqA}/print/${ptpl}`, undefined, { raw: true });
ok(r.status === 403, 'người không xem được đề xuất không in được');
await admin.put(`/requests/types/${typeId}`, { print_approved_only: true });
r = await staff.req('GET', `/requests/${reqA}/print/${ptpl}`, undefined, { raw: true });
ok(r.status === 403, 'tùy chọn chỉ in sau khi duyệt: đề xuất đang chờ không in được', r.status);
r = await staff.req('GET', `/requests/${reqB}/print/${ptpl}`, undefined, { raw: true });
ok(r.status === 200, 'đề xuất đã duyệt in được', r.status);
r = await staff.get(`/requests/${reqA}`);
ok(r.data.perm.print === false && r.data.print_approved_only, 'quyền in phản ánh tùy chọn', r.data.perm.print);
await admin.put(`/requests/types/${typeId}`, { print_approved_only: false });

// Chuyển loại đề xuất
r = await staff.post('/requests', { type_id: typeId, title: 'Nháp chuyển loại', data: { noi_dung: '<p>Về việc mua <i>giấy</i></p>', chi_phi_khac: 300000 } });
const draftId = r.data.id;
const directType = (await staff.get('/requests/types?usable=1')).data.find((t) => t.name === 'Đề xuất trực tiếp');
r = await staff.get(`/requests/${draftId}/convert-preview?type_id=${directType.id}`);
ok(r.status === 200 && r.data.mode === 'inplace', 'xem trước chuyển loại', r.data);
r = await staff.post(`/requests/${draftId}/convert`, { type_id: directType.id, mapping: { ve_viec: null, noi_dung: 'noi_dung' } });
ok(r.status === 200 && r.data.mode === 'inplace', 'chuyển loại nháp tại chỗ', r.data);
r = await staff.get(`/requests/${draftId}`);
ok(r.data.type_id === directType.id && /Về việc mua giấy/.test(r.data.data.noi_dung) && !/</.test(r.data.data.noi_dung), 'ánh xạ trường có định dạng sang đoạn văn bản', r.data.data);
r = await staff.post(`/requests/${reqA}/convert`, { type_id: directType.id });
ok(r.status === 200 && r.data.mode === 'copy', 'chuyển loại đề xuất đã gửi: tạo bản nháp mới', r.data);
r = await staff.get(`/requests/${r.data.id}/links`);
ok(r.data.some((l) => l.target.id === reqA), 'bản chuyển loại liên kết với đề xuất gốc', r.data);
r = await mgr.post(`/requests/${reqA}/convert`, { type_id: directType.id });
ok(r.status === 403, 'người khác không chuyển loại đề xuất', r.data);

// Khóa tệp, ký điện tử, ký và chấp thuận
const pdf = await PDFDocument.create(); pdf.addPage([595, 842]).drawText('Tai lieu trinh ky thu nghiem', { x: 50, y: 780, size: 14 });
const pdfBuf = Buffer.from(await pdf.save());
r = await staff.post('/requests', { type_id: typeId, title: 'Trình ký hợp đồng', submit: true, data: { noi_dung: '<p>Ký</p>', hang_hoa: rows3 } });
const reqE = r.data.id;
const fd = new FormData(); fd.append('entity', 'request'); fd.append('entity_id', String(reqE)); fd.append('files', new Blob([pdfBuf], { type: 'application/pdf' }), 'hop-dong.pdf');
r = await staff.req('POST', '/files', undefined, { form: fd });
const pdfFile = r.data[0];
r = await staff.post(`/requests/${reqE}/esign`, { file_id: pdfFile.id, signers: [{ user_id: uid.mgr, role: 'sign' }] });
ok(r.status === 400 && /đã khóa/.test(r.data.error), 'chỉ ký tệp đã khóa', r.data);
r = await staff5.post(`/requests/${reqE}/files/${pdfFile.id}/lock`, {});
ok(r.status === 403 || r.status === 404, 'người không liên quan không khóa tệp', r.data);
r = await staff.post(`/requests/${reqE}/files/${pdfFile.id}/lock`, {});
ok(r.status === 200 && r.data.locked, 'khóa tệp trình ký', r.data);
r = await staff.del(`/files/${pdfFile.id}`);
ok(r.status === 403, 'tệp đã khóa không xóa được', r.data);
if (meta.hasEsign) {
  r = await admin.get(`/requests/${reqE}`);
  ok(r.status === 200 && r.data.perm.esign === false, 'admin ngoài đề xuất: perm.esign = false', r.data.perm);
  r = await admin.post(`/requests/${reqE}/esign`, { file_id: pdfFile.id, signers: [{ user_id: uid.mgr, role: 'sign' }] });
  ok(r.status === 403, 'admin ngoài đề xuất không trình ký được tệp', r.data);
  r = await admin.post('/esign', { title: 'Thu trinh ky', file_id: pdfFile.id, signers: [{ user_id: uid.mgr, role: 'sign' }] });
  ok(r.status === 403, 'admin ngoài đề xuất không trình ký được qua đường ký điện tử chung', r.data);
  r = await staff.post(`/requests/${reqE}/esign`, { file_id: pdfFile.id, signers: [{ user_id: uid.mgr, role: 'sign' }] });
  ok(r.status === 200 && r.data.id, 'tạo hồ sơ ký từ tệp đề xuất', r.data);
  const docId = r.data.id;
  const png = await QRCode.toBuffer('chu-ky', { type: 'png', width: 120 });
  r = await mgr.post('/esign/signatures', { kind: 'signature', name: 'Chữ ký', data_url: `data:image/png;base64,${png.toString('base64')}` });
  ok(r.status === 200, 'tạo mẫu chữ ký cho người duyệt', r.data);
  r = await staff.get(`/requests/${reqE}`);
  ok(r.data.esign_docs.length === 1 && r.data.esign_docs[0].status === 'pending', 'đề xuất hiển thị trạng thái hồ sơ ký', r.data.esign_docs);
  r = await mgr.post(`/requests/${reqE}/sign-approve`, { esign_doc_id: docId, password: 'sai-mat-khau', note: 'Đồng ý' });
  ok(r.status === 400, 'ký và chấp thuận: sai mật khẩu bị từ chối', r.data);
  r = await staff5.post(`/requests/${reqE}/sign-approve`, { esign_doc_id: docId, password: NEW_PW });
  ok(r.status === 403, 'ký và chấp thuận: không phải người duyệt', r.data);
  r = await mgr.post(`/requests/${reqE}/sign-approve`, { esign_doc_id: docId, password: NEW_PW, note: 'Đồng ý, đã ký' });
  ok(r.status === 200 && r.data.stepDone, 'ký và chấp thuận cùng lúc', r.data);
  r = await staff.get(`/requests/${reqE}`);
  ok(r.data.esign_docs[0].status === 'completed' && r.data.steps[0].status === 'approved', 'hồ sơ ký hoàn thành, bước duyệt xong', r.data.esign_docs[0]);
  r = await staff.post(`/requests/${reqE}/files/${pdfFile.id}/lock`, { locked: false });
  ok(r.status === 200, 'mở khóa tệp sau khi ký xong', r.data);
} else ok(true, 'bỏ qua ký điện tử (dịch vụ chưa có)');

// Trả lại / từ chối vẫn hoạt động
r = await kt.post(`/requests/${reqC}/return`, { note: 'Bổ sung báo giá' });
ok(r.status === 200, 'trả lại đề xuất', r.data);
r = await staff.put(`/requests/${reqC}`, { data: { noi_dung: '<p>Giấy</p>', hang_hoa: rows3, chi_phi_khac: 1 }, submit: true });
ok(r.status === 200 && r.data.status === 'pending', 'gửi lại sau khi bổ sung', r.data);

// Đề xuất cũ (Phiếu trình) vẫn chạy
r = await staff.post('/requests', { type_id: oldType.id, title: 'Phiếu trình cũ', submit: true, data: { ve_viec: 'Thử', tom_tat: 'Tóm tắt' } });
ok(r.status === 200 && r.data.status === 'pending' && r.data.counter_label, 'loại đề xuất nạp sẵn vẫn gửi được, có bộ đếm', r.data);
r = await mgr.get('/requests?scope=todo');
ok(r.status === 200 && r.data.some((x) => x.title === 'Phiếu trình cũ'), 'danh sách cần tôi duyệt', r.data.length);
r = await mgr.post('/requests/bulk-approve', { ids: [r.data.find((x) => x.title === 'Phiếu trình cũ').id] });
ok(r.status === 200 && r.data.approved === 1, 'duyệt hàng loạt vẫn hoạt động', r.data);


// ---------------- Sửa / xóa / sao / người theo dõi / hủy / vô hiệu / bổ sung người duyệt
r = await staff.post('/requests', { type_id: typeId, title: 'Nháp sẽ sửa', data: {} });
const d1 = r.data.id;
r = await staff.put(`/requests/${d1}`, { title: 'Đã sửa tiêu đề', urgent: true });
ok(r.status === 200 && r.data.status === 'draft', 'sửa nháp', r.data);
r = await staff5.put(`/requests/${d1}`, { title: 'x' });
ok(r.status === 403, 'người khác không sửa nháp', r.data);
r = await staff5.del(`/requests/${d1}`);
ok(r.status === 403, 'người khác không xóa nháp', r.data);
// Duyệt hàng loạt: id không xem được (nháp của người khác) và id không tồn tại → cùng một kết quả trung tính, không lộ mã / tiêu đề
r = await staff5.post('/requests/bulk-approve', { ids: [d1, 99999999] });
ok(r.status === 200 && r.data.failed === 2 && r.data.results.every((x) => x.ok === false && x.code === null && x.title === null && x.error === 'Không tìm thấy đề xuất')
  && !JSON.stringify(r.data).includes('Đã sửa tiêu đề'), 'duyệt hàng loạt không lộ mã / tiêu đề đề xuất không xem được', r.data);
r = await staff.del(`/requests/${d1}`);
ok(r.status === 200, 'xóa nháp', r.data);
r = await staff.get(`/requests/${d1}`);
ok(r.status === 404, 'nháp đã xóa không còn', r.data);
r = await staff.post('/requests', { type_id: typeId, title: 'Để hủy', submit: true, data: { noi_dung: '<p>h</p>', hang_hoa: rows3 } });
const d2 = r.data.id;
r = await staff.del(`/requests/${d2}`);
ok(r.status === 400, 'đã gửi thì không xóa được', r.data);
r = await staff.post(`/requests/${d2}/star`, {});
ok(r.status === 200 && r.data.starred === true, 'đánh dấu sao', r.data);
r = await staff.get('/requests?scope=starred');
ok(r.data.some((x) => x.id === d2 && x.starred), 'danh sách đã đánh dấu', r.data);
r = await staff.put(`/requests/${d2}/followers`, { user_ids: [uid.staff5] });
ok(r.status === 200, 'đổi người theo dõi', r.data);
r = await mgr.post(`/requests/${d2}/forward`, { user_id: uid.staff });
ok(r.status === 400, 'không chuyển tiếp cho người đề xuất', r.data);
r = await mgr.post(`/requests/${d2}/add-approvers`, { user_ids: [uid.gd] });
ok(r.status === 200 && r.data.added.length === 1, 'bổ sung người duyệt', r.data);
r = await admin.get(`/requests/replace-approver/preview?from_user_id=${uid.gd}`);
ok(r.status === 200 && r.data.requests.some((x) => x.id === d2), 'xem trước thay người duyệt', r.data);
r = await staff.post('/requests/replace-approver', { from_user_id: uid.gd, to_user_id: uid.hr });
ok(r.status === 403, 'nhân viên không thay người duyệt', r.data);
r = await admin.post('/requests/replace-approver', { from_user_id: uid.gd, to_user_id: uid.hr });
ok(r.status === 200 && r.data.requests.length >= 1, 'thay người duyệt hàng loạt', r.data);
r = await staff5.post(`/requests/${d2}/cancel`, {});
ok(r.status === 403, 'người khác không hủy', r.data);
r = await staff.post(`/requests/${d2}/cancel`, { reason: 'Không cần nữa' });
ok(r.status === 200, 'hủy đề xuất', r.data);
r = await staff.post(`/requests/${reqB}/invalidate`, { reason: 'x' });
ok(r.status === 403, 'nhân viên không vô hiệu hóa', r.data);
r = await gd.post(`/requests/${reqB}/invalidate`, { reason: 'Sai số liệu' });
ok(r.status === 200, 'vô hiệu hóa đề xuất đã duyệt', r.data);
r = await admin.get('/requests/report');
ok(r.status === 200 && r.data.totals.total > 0 && r.data.totals.invalidated >= 1, 'thống kê đề xuất', r.data.totals);
res = await admin.req('GET', '/requests?format=csv', undefined, { raw: true });
ok(res.status === 200 && /csv/.test(res.headers.get('content-type')), 'xuất CSV danh sách');
r = await staff.get('/requests/counts');
ok(r.status === 200 && ['todo', 'mine', 'follow', 'dept', 'overdue', 'starred', 'draft'].every((k) => typeof r.data[k] === 'number'), 'bộ đếm', r.data);
r = await staff.get('/requests?scope=all');
ok(r.status === 403, 'phạm vi toàn bộ cần quyền', r.data);
r = await admin.post('/requests/sla/check', {});
ok(r.status === 200 && typeof r.data.overdue === 'number', 'kiểm quá hạn', r.data);
r = await staff.del(`/requests/${reqA}/links/${linkAB}`);
ok(r.status === 200, 'bỏ liên kết', r.data);
r = await admin.put(`/requests/labels/${labelId}`, { name: 'Ưu tiên cao' });
ok(r.status === 200, 'sửa nhãn', r.data);
r = await admin.del(`/requests/labels/${labelId}`);
ok(r.status === 200, 'xóa nhãn', r.data);
r = await admin.del(`/requests/types/${typeId}`);
ok(r.status === 400, 'không xóa loại còn đề xuất đang xử lý', r.data);

// Số học công thức ở ca biên: Node là chuẩn
{
  const CT = [
    ['f1', 'round(0-2.5)', {}, -2, 'ROUND số âm: phần nửa làm tròn lên như Node'],
    ['f2', 'so', { format: 'money' }, -1234, 'định dạng tiền làm tròn số âm như Node'],
    ['f3', 'round(so / 10000, 2)', {}, -0.12, 'ROUND có chữ số lẻ với số âm'],
    ['f4', 'min(1 / 0, 5)', {}, null, 'MIN gặp chia cho 0 thì để trống'],
    ['f5', 'max(1 / 0, 5)', {}, null, 'MAX gặp chia cho 0 thì để trống'],
    ['f6', '1 ^ (1 / 0)', {}, null, 'lũy thừa với số mũ không xác định thì để trống'],
  ];
  const ctFields = CT.map(([key, formula, extra]) => ({ key, label: key, type: 'formula', formula, ...extra }));
  let r = await admin.post('/requests/types', {
    name: 'Kiểm số học công thức', is_active: true,
    fields: [{ key: 'so', label: 'Số', type: 'number' }, ...ctFields],
    steps: [{ key: 'b1', name: 'Duyệt', approver_type: 'user', user_id: uid.kt }],
  });
  ok(r.status === 200 && r.data.id, 'tạo loại đề xuất kiểm số học', r.data);
  r = await staff.post('/requests', { type_id: r.data.id, title: 'Số học', data: { so: -1234.5 } });
  ok(r.status === 200 && r.data.id, 'lưu nháp đề xuất kiểm số học', r.data);
  r = await staff.get(`/requests/${r.data.id}`);
  for (const [key, , , want, name] of CT) ok(r.data.data && r.data.data[key] === want, `đề xuất: ${name}`, r.data.data);
  r = await admin.post('/requests/types', {
    name: 'Kiểm hàm rỗng', fields: [{ key: 'f', label: 'F', type: 'formula', formula: 'avg()' }],
    steps: [{ key: 'b1', name: 'Duyệt', approver_type: 'user', user_id: uid.kt }],
  });
  ok(r.status === 400 && /tham số/.test(r.data.error), 'đề xuất: AVG() không tham số bị từ chối khi thiết kế', r.data);
}

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Luồng duyệt RẼ NHÁNH dạng cây (dòng 624/636; chỉ cổng Rust)
// Trước đây điều kiện chỉ BỎ QUA một bước. Nay một bước trỏ được sang bước đích khác nhau tùy điều
// kiện, hai đường rồi nhập lại. Nhận biết cổng Rust bằng chính việc MẪU có nhận định nghĩa nhánh
// hay không — Node bỏ qua trường lạ nên lưu được mà không có tác dụng, vì vậy phải dò bằng HÀNH VI:
// gửi một nhánh trỏ ngược lại, cổng Rust PHẢI từ chối.
{
  const mucTien = (v) => ({ match: 'all', groups: [{ items: [{ kind: 'field', field: 'muc_tien', op: v[0], value: v[1] }] }] });
  const than = {
    name: 'Thanh toán rẽ nhánh', is_active: true,
    fields: [{ key: 'muc_tien', label: 'Mức tiền', type: 'money', required: true }],
    steps: [
      { key: 'n_tp', name: 'Trưởng phòng', approver_type: 'user', user_id: uid.kt,
        branches: [{ cond: mucTien(['>=', '20.000.000']), goto: 'n_ktt' }], goto_else: 'n_xong' },
      { key: 'n_ktt', name: 'Kế toán trưởng', approver_type: 'user', user_id: uid.hr },
      { key: 'n_gd', name: 'Giám đốc', approver_type: 'director' },
      { key: 'n_xong', name: 'Văn thư vào sổ', approver_type: 'user', user_id: uid.kt },
    ],
  };
  // DÒ BẰNG HÀNH VI: nhánh trỏ ngược lại thì cổng Rust từ chối, Node thì không biết mà nhận.
  let r = await admin.post('/requests/types', {
    ...than, name: 'Nhánh quay ngược',
    steps: [than.steps[0], { ...than.steps[1], branches: [{ cond: mucTien(['>', '0']), goto: 'n_tp' }] }, than.steps[2], than.steps[3]],
  });
  const laRust = r.status === 400 && /ĐỨNG SAU|đứng sau/.test(r.data.error || '');
  // CANH ĐIỀU KIỆN DÒ: không phải cổng Rust thì mẫu đó PHẢI lưu được (Node bỏ qua trường lạ). Nếu
  // nó bị từ chối vì lý do KHÁC thì phép dò đã hỏng và cả khối dưới đang bị bỏ qua nhầm.
  if (!laRust) ok(r.status === 200, 'không phải cổng Rust: mẫu có nhánh vẫn lưu được (400 vì lý do khác ⇒ phép dò hỏng)', r.data);
  if (laRust) {
    ok(true, 'nhánh trỏ ngược lại bị từ chối (luồng không chạy vòng)', r.data.error);
    r = await admin.post('/requests/types', { ...than, name: 'Nhánh trỏ bước không có', steps: [{ ...than.steps[0], branches: [{ cond: mucTien(['>', '0']), goto: 'khong_co' }] }, ...than.steps.slice(1)] });
    ok(r.status === 400 && /không có trong luồng/.test(r.data.error || ''), 'nhánh trỏ bước không tồn tại bị từ chối', r.data);
    r = await admin.post('/requests/types', { ...than, name: 'Nhánh thiếu điều kiện', steps: [{ ...than.steps[0], branches: [{ goto: 'n_ktt' }] }, ...than.steps.slice(1)] });
    ok(r.status === 400 && /chưa có điều kiện/.test(r.data.error || ''), 'nhánh không có điều kiện bị từ chối', r.data);

    r = await admin.post('/requests/types', than);
    const tid = r.data && r.data.id;
    ok(r.status === 200 && tid, 'tạo loại đề xuất có luồng rẽ nhánh', r.data);

    // Nhánh 1 — từ 20 triệu trở lên: Trưởng phòng → Kế toán trưởng → Giám đốc → Văn thư.
    r = await staff.post('/requests', { type_id: tid, title: 'Thanh toán lớn', submit: true, data: { muc_tien: '25.000.000' } });
    const rLon = r.data && r.data.id;
    ok(r.status === 200 && rLon, 'gửi đề xuất mức tiền lớn', r.data);
    ok((await kt.post(`/requests/${rLon}/approve`, {})).status === 200, 'nhánh lớn: trưởng phòng duyệt');
    let xem = (await staff.get(`/requests/${rLon}`)).data;
    const dangCho = (x) => (x.steps.find((s) => s.status === 'pending') || {}).step_key;
    ok(dangCho(xem) === 'n_ktt', 'nhánh lớn: đi tiếp Kế toán trưởng', xem.steps.map((s) => [s.step_key, s.status]));
    ok((await hr.post(`/requests/${rLon}/approve`, {})).status === 200, 'nhánh lớn: kế toán trưởng duyệt');
    xem = (await staff.get(`/requests/${rLon}`)).data;
    ok(dangCho(xem) === 'n_gd', 'nhánh lớn: đi tiếp Giám đốc', xem.steps.map((s) => [s.step_key, s.status]));
    ok((await gd.post(`/requests/${rLon}/approve`, {})).status === 200, 'nhánh lớn: giám đốc duyệt');
    xem = (await staff.get(`/requests/${rLon}`)).data;
    ok(dangCho(xem) === 'n_xong', 'nhánh lớn: hai nhánh nhập lại ở bước văn thư', xem.steps.map((s) => [s.step_key, s.status]));
    ok((await kt.post(`/requests/${rLon}/approve`, {})).status === 200, 'nhánh lớn: văn thư vào sổ');
    ok((await staff.get(`/requests/${rLon}`)).data.status === 'approved', 'nhánh lớn: duyệt xong');

    // Nhánh 2 — dưới 20 triệu: Trưởng phòng → thẳng Văn thư, bỏ qua Kế toán trưởng và Giám đốc.
    r = await staff.post('/requests', { type_id: tid, title: 'Thanh toán nhỏ', submit: true, data: { muc_tien: '5.000.000' } });
    const rNho = r.data && r.data.id;
    ok(r.status === 200 && rNho, 'gửi đề xuất mức tiền nhỏ', r.data);
    ok((await kt.post(`/requests/${rNho}/approve`, {})).status === 200, 'nhánh nhỏ: trưởng phòng duyệt');
    xem = (await staff.get(`/requests/${rNho}`)).data;
    ok(dangCho(xem) === 'n_xong', 'nhánh nhỏ: nhảy thẳng tới bước văn thư', xem.steps.map((s) => [s.step_key, s.status]));
    const bo = xem.steps.filter((x) => ['n_ktt', 'n_gd'].includes(x.step_key));
    ok(bo.length === 2 && bo.every((x) => x.status === 'skipped' && /nhánh/.test(x.skip_reason || '')), 'nhánh nhỏ: hai bước giữa ghi rõ không đi nhánh này', bo.map((x) => [x.step_key, x.status, x.skip_reason]));
    ok((await hr.post(`/requests/${rNho}/approve`, {})).status >= 400, 'nhánh nhỏ: người của nhánh kia không duyệt chen vào được');
    ok((await kt.post(`/requests/${rNho}/approve`, {})).status === 200, 'nhánh nhỏ: văn thư vào sổ');
    ok((await staff.get(`/requests/${rNho}`)).data.status === 'approved', 'nhánh nhỏ: duyệt xong, không qua Kế toán trưởng và Giám đốc');
  }
}

// ======================= Dòng 537 — BƯỚC KÝ ĐIỆN TỬ NẰM TRONG LUỒNG =======================
// Trước đây một bước có thể *đòi* chữ ký, nhưng người duyệt phải tự sang phân hệ Ký điện tử ráp hồ
// sơ. Nay vừa tới bước ấy là hồ sơ ký đã có sẵn, đúng người, đúng tệp.
// Chỉ cổng Rust. Dò bằng `/api/auth/sso/providers` — tuyến Rust-only KHÔNG liên quan gì tới bước ký,
// nên phép dò không tự xác nhận lấy mình.
const laRustKy = await fetch(`${E.BASE}/api/auth/sso/providers`).then((x) => x.status === 200).catch(() => false);
if (!laRustKy) ok(true, 'không phải cổng Rust: bỏ qua phần bước ký nằm trong luồng');
if (laRustKy && meta.hasEsign) {
  console.log('\n-- Bước ký điện tử nằm trong luồng');
  const pdfK = await PDFDocument.create(); pdfK.addPage([595, 842]).drawText('To trinh can ky', { x: 50, y: 780, size: 14 });
  const bufK = Buffer.from(await pdfK.save());
  let r = await admin.post('/requests/types', {
    name: 'Tờ trình cần ký', is_active: true,
    fields: [{ key: 'noi_dung', label: 'Nội dung', type: 'richtext' }],
    steps: [{ key: 'b1', name: 'Ký duyệt', approver_type: 'user', user_id: uid.mgr, require_sign: true }],
  });
  const loaiKy = r.data && r.data.id;
  ok(r.status === 200 && loaiKy, 'tạo loại đề xuất có bước yêu cầu ký điện tử', r.data);
  // Phép dò: bản Rust chấp nhận require_sign trên bước. Không phải thì khối này vô nghĩa.
  const coBuocKy = r.status === 200;
  if (!coBuocKy) ok(r.status === 400, 'không nhận bước yêu cầu ký: mã 400 (khác ⇒ phép dò hỏng)', r.data);

  if (coBuocKy) {
    // (a) Đúng một tệp PDF ⇒ hồ sơ ký phải được dựng SẴN khi phiếu vào bước.
    r = await staff.post('/requests', { type_id: loaiKy, title: 'Tờ trình A', data: { noi_dung: '<p>A</p>' } });
    const rk = r.data.id;
    let fd = new FormData(); fd.append('entity', 'request'); fd.append('entity_id', String(rk));
    fd.append('files', new Blob([bufK], { type: 'application/pdf' }), 'to-trinh.pdf');
    await staff.req('POST', '/files', undefined, { form: fd });
    r = await staff.post(`/requests/${rk}/submit`, {});
    ok(r.status === 200, 'gửi tờ trình có một tệp PDF', r.data);
    r = await mgr.get('/esign?role=me');
    const hs = (r.data.items || r.data || []).filter((d) => d.source_type === 'request' && d.source_id === rk);
    ok(hs.length === 1, 'vào bước yêu cầu ký: hồ sơ ký được dựng sẵn, đúng MỘT hồ sơ', { so: hs.length, ma: r.status });
    const maHs = hs[0] && hs[0].code;
    r = await staff.get(`/requests/${rk}`);
    const lsu = JSON.stringify(r.data.history || r.data.timeline || []);
    ok(maHs ? lsu.includes(maHs) : false, 'lịch sử phiếu ghi mã hồ sơ ký vừa dựng', lsu.slice(0, 300));
    ok(lsu.includes('khóa') || lsu.includes('khoá'), 'tệp đính kèm bị khóa khi vào bước ký');
    // Người ký là chính người đang chờ duyệt, KHÔNG phải ai khác.
    if (hs[0]) {
      r = await mgr.get(`/esign/${hs[0].id}`);
      const ky = (r.data.signers || []).map((x) => x.user_id);
      ok(ky.length === 1 && ky[0] === uid.mgr, 'người ký đúng là người đang chờ duyệt ở bước đó', ky);
      ok((r.data.signers || []).every((x) => x.role === 'sign'), 'vai người ký là "ký", máy chủ không tự cấp vai khác', r.data.signers);
    }
    // Chưa ký thì chưa duyệt được — đây mới là chỗ "bước ký nằm TRONG luồng".
    r = await mgr.post(`/requests/${rk}/approve`, { note: 'ok' });
    ok(r.status === 400 && /ký điện tử/.test(JSON.stringify(r.data)), 'chưa ký thì chưa duyệt được bước', r.data);

    // (b) Hai tệp PDF ⇒ KHÔNG tự dựng: máy chủ không đoán thay người ta ký bản nào.
    r = await staff.post('/requests', { type_id: loaiKy, title: 'Tờ trình B', data: { noi_dung: '<p>B</p>' } });
    const rk2 = r.data.id;
    for (const ten of ['mot.pdf', 'hai.pdf']) {
      fd = new FormData(); fd.append('entity', 'request'); fd.append('entity_id', String(rk2));
      fd.append('files', new Blob([bufK], { type: 'application/pdf' }), ten);
      await staff.req('POST', '/files', undefined, { form: fd });
    }
    await staff.post(`/requests/${rk2}/submit`, {});
    r = await mgr.get('/esign?role=me');
    ok((r.data.items || r.data || []).filter((d) => d.source_type === 'request' && d.source_id === rk2).length === 0, 'hai tệp PDF: không tự dựng hồ sơ ký', r.data);

    // (c) Không có tệp PDF nào ⇒ cũng không dựng, và vẫn chặn duyệt.
    r = await staff.post('/requests', { type_id: loaiKy, title: 'Tờ trình C', data: { noi_dung: '<p>C</p>' } });
    const rk3 = r.data.id;
    await staff.post(`/requests/${rk3}/submit`, {});
    r = await mgr.get('/esign?role=me');
    ok((r.data.items || r.data || []).filter((d) => d.source_type === 'request' && d.source_id === rk3).length === 0, 'không có PDF: không tự dựng hồ sơ ký');
    r = await mgr.post(`/requests/${rk3}/approve`, { note: 'ok' });
    ok(r.status === 400 && /ký điện tử/.test(JSON.stringify(r.data)), 'không có hồ sơ ký thì vẫn chặn duyệt, không cho đi vòng', r.data);
  }
}

console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
for (const f of fails) console.log(' - LỖI:', f);
process.exit(E.report(pass, fail));
