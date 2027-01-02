// Kiểm thử API nhóm Đề xuất – Quy trình (đợt 3). Chạy: node api-test.mjs [baseUrl]
import E from '../lib/env.cjs';
const require = E.repoRequire;
const { readZip } = require(E.repoPath('server/lib/zip'));
const { readXlsx } = require(E.repoPath('server/lib/xlsx'));
const { docxText } = require(E.repoPath('server/lib/docx-template'));
const QRCode = require('qrcode');
const { PDFDocument } = require('pdf-lib');

const BASE = E.BASE;
// Cổng Rust có khoá `sqlite` trong /health; bản Node thì không. Dùng để phân biệt vì chế độ
// duyệt song song CHỈ cổng Rust làm được: bản Node từ chối thẳng lúc lưu mẫu (cố ý, hỏng-đóng).
const laRust = await fetch(`${E.BASE}/health`).then((r) => r.json()).then((h) => h && 'sqlite' in h).catch(() => false);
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

// =====================================================================================================================
// QUY TRÌNH
// =====================================================================================================================
r = await admin.get('/workflow/meta');
ok(r.status === 200 && r.data.assignKinds && r.data.backModes && r.data.fieldTypes.table, 'meta quy trình có cấu hình mới', r.data);
r = await admin.get('/workflow/templates?all=1&lite=1');
ok(r.status === 200 && r.data.length >= 13, 'vẫn còn 13 quy trình nạp sẵn', r.data.length);
const deptHCTH = staff.me.user ? staff.me.user.department_id : staff.me.department_id;
const tplBody = {
  name: 'Quy trình thử nghiệm đợt 3', code: 'TN3', department_id: deptHCTH, is_active: true,
  options: { lock_general: true, prev_edit: 'manager', back_mode: 'previous', auto_archive_days: 1,
    email_rules: [{ event: 'enter', step_key: '', to: ['assignee'], subject: 'Phiếu {{ma_phieu}} vào bước {{buoc}}', body: 'Đề nghị xử lý phiếu {{tieu_de}}.' }] },
  steps: [
    { step_key: 's1', name: 'Tiếp nhận', assignee_type: 'creator', duration_days: 1, config: { checklist: ['Kiểm tra hồ sơ', 'Gọi điện xác nhận'], checklist_required: true } },
    { step_key: 's2', name: 'Thẩm định', assignee_type: 'user', assignee_user_id: uid.mgr, duration_days: 2,
      config: { assign_rules: [{ cond: { groups: [{ items: [{ kind: 'field', field: 'gia_tri', op: '>', value: '10.000.000' }] }] }, assignee_type: 'user', assignee_user_id: uid.kt }],
        sla_rules: [{ cond: { groups: [{ items: [{ kind: 'tag', op: 'has', value: 'Khẩn' }] }] }, days: 0 }], esign: true,
        jumps: [{ cond: { groups: [{ items: [{ kind: 'field', field: 'loai', op: '=', value: 'Đơn giản' }] }] }, to: 's4' }] } },
    { step_key: 's3', name: 'Phân công', assignee_type: 'user', assignee_user_id: uid.mgr, config: { assign_kind: 'least_busy', pool_users: [uid.staff5, uid.hr] } },
    { step_key: 's4', name: 'Hoàn tất', assignee_type: 'creator', is_final: 1 },
  ],
  fields: [
    { key: 'loai', label: 'Loại hồ sơ', type: 'select', options: ['Đơn giản', 'Phức tạp'], required: true },
    { key: 'gia_tri', label: 'Giá trị', type: 'currency' },
    { key: 'vat', label: 'Thuế GTGT', type: 'formula', formula: 'round(gia_tri * 0.08, 0)', format: 'money' },
    { key: 'mo_ta_dd', label: 'Mô tả định dạng', type: 'richtext' },
    { key: 'du_toan', label: 'Dự toán', type: 'table', columns: [{ key: 'hang_muc', label: 'Hạng mục' }, { key: 'kinh_phi', label: 'Kinh phí', type: 'money' }] },
    { key: 'y_kien_mat', label: 'Ý kiến thẩm định (bảo mật)', type: 'textarea', stage_key: 's2', io: 'output', secure: { users: [], steps: ['s2'] } },
    { key: 'ket_qua', label: 'Kết quả thẩm định', type: 'text', stage_key: 's2', io: 'output' },
  ],
};
r = await staff.post('/workflow/templates', tplBody);
ok(r.status === 403, 'nhân viên không thiết kế quy trình', r.data);
r = await admin.post('/workflow/templates', { ...tplBody, steps: tplBody.steps.map((s, i) => (i === 1 ? { ...s, config: { ...s.config, jumps: [{ cond: s.config.jumps[0].cond, to: 's1' }] } } : s)) });
ok(r.status === 400 && /phía sau/.test(r.data.error), 'tự chuyển bước chỉ về bước sau', r.data);
r = await admin.post('/workflow/templates', { ...tplBody, steps: tplBody.steps.map((s, i) => (i === 2 ? { ...s, config: { assign_kind: 'random' } } : s)) });
ok(r.status === 400, 'giao ngẫu nhiên cần nhóm người', r.data);
r = await admin.post('/workflow/templates', { ...tplBody, options: { ...tplBody.options, email_rules: [{ event: 'xxx', to: ['assignee'], subject: 'x' }] } });
ok(r.status === 400, 'mẫu email sai sự kiện bị từ chối', r.data);
r = await admin.post('/workflow/templates', tplBody);
ok(r.status === 200 && r.data.id, 'tạo quy trình có cấu hình mới', r.data);
const tplId = r.data.id;
r = await admin.get(`/workflow/templates/${tplId}`);
ok(r.data.options.back_mode === 'previous' && r.data.steps[1].config.assign_rules.length === 1 && r.data.fields.find((f) => f.key === 'y_kien_mat').secure, 'lưu tùy chọn, cấu hình bước, bảo mật trường', r.data.options);

// Tạo phiếu
r = await staff.post('/workflow/jobs', { template_id: tplId, title: 'Hồ sơ A', data: { loai: 'Phức tạp', gia_tri: '20.000.000', mo_ta_dd: '<b>đậm</b><img src=x onerror=1>', du_toan: [{ hang_muc: 'Khảo sát', kinh_phi: '1.000.000' }], y_kien_mat: 'lộ' } });
ok(r.status === 403, 'không nhập trường bảo mật khi không thuộc bước chỉ định', r.data);
r = await staff.post('/workflow/jobs', { template_id: tplId, title: 'Hồ sơ A', data: { loai: 'Phức tạp', gia_tri: '20.000.000', mo_ta_dd: '<b>đậm</b><img src=x onerror=1>', du_toan: [{ hang_muc: 'Khảo sát', kinh_phi: '1.000.000' }] } });
ok(r.status === 200 && r.data.id, 'tạo phiếu với bảng, công thức, văn bản định dạng', r.data);
const jobA = r.data.id;
r = await staff.get(`/workflow/jobs/${jobA}`);
let J = r.data;
ok(J.data.vat === 1600000 && J.data.mo_ta_dd === '<b>đậm</b>' && J.data.du_toan[0].kinh_phi === 1000000, 'công thức, làm sạch HTML, bảng', J.data);
ok(J.checklist.length === 2 && J.perm.checklist, 'việc cần làm mặc định tự sinh khi vào bước', J.checklist);
ok(J.next_step.default_assignee_id === uid.kt && J.next_step.assign_how === 'rule', 'giao người theo điều kiện (giá trị > 10 triệu)', J.next_step);
r = await staff.post(`/workflow/jobs/${jobA}/forward`, {});
ok(r.status === 400 && /việc cần làm/.test(r.data.error), 'chưa xong việc cần làm thì không chuyển bước', r.data);
for (const c of J.checklist) await staff.put(`/workflow/jobs/${jobA}/checklist/${c.id}`, { done: true });
r = await staff5.put(`/workflow/jobs/${jobA}/checklist/${J.checklist[0].id}`, { done: false });
ok(r.status === 403 || r.status === 404, 'người khác không tick việc cần làm', r.data);
r = await staff.post(`/workflow/jobs/${jobA}/checklist`, { content: 'Việc bổ sung' });
ok(r.status === 200, 'thêm việc cần làm', r.data);
r = await staff.post(`/workflow/jobs/${jobA}/forward`, {});
ok(r.status === 400, 'việc bổ sung chưa xong vẫn chặn', r.data);
J = (await staff.get(`/workflow/jobs/${jobA}`)).data;
await staff.put(`/workflow/jobs/${jobA}/checklist/${J.checklist.find((c) => !c.done).id}`, { done: true });
r = await staff.post(`/workflow/jobs/${jobA}/forward`, { note: 'Chuyển thẩm định' });
ok(r.status === 200 && r.data.assignee_id === uid.kt, 'chuyển bước, giao theo quy tắc', r.data);
// Khóa thông tin chung từ bước 2
r = await staff.put(`/workflow/jobs/${jobA}`, { title: 'Đổi tên' });
ok(r.status === 403 && /khóa/.test(r.data.error), 'khóa sửa thông tin chung từ bước 2', r.data);
// Trường bảo mật
r = await kt.put(`/workflow/jobs/${jobA}`, { data: { y_kien_mat: 'Nội dung mật', ket_qua: 'Đạt' } });
ok(r.status === 200, 'người xử lý bước chỉ định nhập trường bảo mật', r.data);
r = await kt.get(`/workflow/jobs/${jobA}`);
ok(r.data.data.y_kien_mat === 'Nội dung mật' && !r.data.hidden_fields.length, 'người xử lý bước xem được trường bảo mật', r.data.hidden_fields);
r = await staff.get(`/workflow/jobs/${jobA}`);
ok(r.data.data.y_kien_mat === undefined && r.data.hidden_fields.includes('y_kien_mat') && r.data.data.ket_qua === 'Đạt', 'người tạo không xem được trường bảo mật', r.data.hidden_fields);
r = await admin.get(`/workflow/jobs?q=${encodeURIComponent('Nội dung mật')}&scope=all`);
ok(r.status === 200 && !r.data.some((x) => x.id === jobA), 'tìm kiếm không lộ giá trị trường bảo mật', r.data.length);
r = await staff.req('GET', `/workflow/jobs?template_id=${tplId}&scope=created&format=csv`, undefined, { raw: true });
const csvTxt = await r.text();
ok(!csvTxt.includes('Nội dung mật') && csvTxt.includes('(bảo mật)'), 'xuất CSV ẩn trường bảo mật', csvTxt.slice(0, 200));
// Chặn sửa trường bước trước: mức 'manager'
r = await kt.post(`/workflow/jobs/${jobA}/forward`, {});
ok(r.status === 200 && [uid.staff5, uid.hr].includes(r.data.assignee_id), 'giao người ít việc nhất trong nhóm', r.data);
const s3assignee = r.data.assignee_id;
const s3client = s3assignee === uid.staff5 ? staff5 : hr;
r = await s3client.put(`/workflow/jobs/${jobA}`, { data: { ket_qua: 'Sửa' } });
ok(r.status === 403, 'người xử lý không sửa trường bước trước (mức chỉ quản lý)', r.data);
r = await mgr.put(`/workflow/jobs/${jobA}`, { data: { ket_qua: 'Quản lý sửa' } });
ok(r.status === 200, 'quản lý quy trình (trưởng phòng) sửa được trường bước trước', r.data);
// Kéo ngược: chỉ bước liền trước
J = (await s3client.get(`/workflow/jobs/${jobA}`)).data;
ok(J.prev_steps.length === 1 && J.prev_steps[0].name === 'Thẩm định', 'kéo ngược chỉ về bước liền trước', J.prev_steps);
const s1 = (await admin.get(`/workflow/templates/${tplId}`)).data.steps[0];
r = await s3client.post(`/workflow/jobs/${jobA}/back`, { to_step_id: s1.id, note: 'Về đầu' });
ok(r.status === 400, 'không kéo ngược quá bước liền trước', r.data);
r = await s3client.post(`/workflow/jobs/${jobA}/back`, { note: 'Thẩm định lại' });
ok(r.status === 200, 'kéo ngược về bước trước, giữ dữ liệu', r.data);
r = await kt.get(`/workflow/jobs/${jobA}`);
ok(r.data.data.y_kien_mat === 'Nội dung mật' && r.data.data.ket_qua === 'Quản lý sửa', 'dữ liệu giữ nguyên sau kéo ngược', r.data.data);

// Tự chuyển bước theo điều kiện
r = await staff.post('/workflow/jobs', { template_id: tplId, title: 'Hồ sơ đơn giản', data: { loai: 'Đơn giản', gia_tri: 1000 } });
const jobB = r.data.id;
J = (await staff.get(`/workflow/jobs/${jobB}`)).data;
for (const c of J.checklist) await staff.put(`/workflow/jobs/${jobB}/checklist/${c.id}`, { done: true });
r = await staff.post(`/workflow/jobs/${jobB}/forward`, {});
J = (await staff.get(`/workflow/jobs/${jobB}`)).data;
ok(J.current_step && J.current_step.step_key === 's4' && J.visits.some((v) => v.result === 'auto'), 'tự chuyển bước theo điều kiện', J.current_step);
r = await staff.post(`/workflow/jobs/${jobB}/complete`, { note: 'Xong' });
ok(r.status === 200 && r.data.status === 'done', 'hoàn thành phiếu', r.data);

// Hàng loạt
const many = [];
for (let i = 0; i < 3; i++) many.push((await staff.post('/workflow/jobs', { template_id: tplId, title: `Hồ sơ loạt ${i}`, data: { loai: 'Phức tạp', gia_tri: 100 } })).data.id);
r = await staff.post('/workflow/jobs/bulk', { ids: Array.from({ length: 21 }, (_, i) => i + 1), action: 'forward' });
ok(r.status === 400, 'hàng loạt tối đa 20 phiếu', r.data);
r = await staff.post('/workflow/jobs/bulk', { ids: many, action: 'back' });
ok(r.status === 400, 'kéo ngược hàng loạt cần lý do', r.data);
r = await staff.post('/workflow/jobs/bulk', { ids: many, action: 'forward' });
ok(r.status === 200 && r.data.failed === 3 && /việc cần làm/.test(r.data.results[0].error), 'hàng loạt báo lỗi từng phiếu (việc cần làm)', r.data);
for (const id of many) { const x = (await staff.get(`/workflow/jobs/${id}`)).data; for (const c of x.checklist) await staff.put(`/workflow/jobs/${id}/checklist/${c.id}`, { done: true }); }
r = await staff.post('/workflow/jobs/bulk', { ids: [...many, 999999], action: 'forward', note: 'Chuyển loạt' });
ok(r.status === 200 && r.data.ok === 3 && r.data.failed === 1, 'chuyển bước hàng loạt', r.data);
r = await mgr.post('/workflow/jobs/bulk', { ids: many, action: 'back', note: 'Trả loạt' });
ok(r.status === 200 && r.data.ok === 3, 'kéo ngược hàng loạt (người xử lý)', r.data);

// Tra mã phiếu
const codeA = J.code.replace(/\d+$/, '');
r = await staff.get(`/workflow/jobs/lookup?code=${encodeURIComponent(J.code)}`);
ok(r.status === 200 && r.data[0] && r.data[0].exact && r.data[0].id === jobB, 'tra phiếu theo mã', r.data);
r = await staff5.get(`/workflow/jobs/lookup?code=${encodeURIComponent(J.code)}`);
ok(r.status === 200 && !r.data.some((x) => x.id === jobB), 'tra mã không lộ phiếu không được xem', r.data);
r = await staff.get(`/workflow/jobs/lookup?code=${encodeURIComponent(codeA)}`);
ok(r.data.length >= 2, 'tra theo tiền tố mã', r.data.length);

// Xuất lịch sử bước, báo cáo
res = await mgr.req('GET', `/workflow/templates/${tplId}/visits-export`, undefined, { raw: true });
sheets = readXlsx(Buffer.from(await res.arrayBuffer()));
ok(res.status === 200 && sheets.length === 2 && sheets[0].rows.length > 5 && sheets[0].rows[0].includes('Số lần bị kéo ngược về bước này'), 'xuất lịch sử thời gian từng bước', sheets.map((s) => [s.name, s.rows.length]));
r = await mgr.get(`/workflow/templates/${tplId}/report`);
ok(r.status === 200 && r.data.funnel.length === 4 && r.data.funnel[0].reached >= 5 && r.data.by_step_user.length > 0, 'báo cáo phễu và thời gian theo bước, người', r.data.funnel);
res = await mgr.req('GET', `/workflow/templates/${tplId}/report?format=xlsx`, undefined, { raw: true });
ok(res.status === 200 && readXlsx(Buffer.from(await res.arrayBuffer())).length === 3, 'xuất Excel báo cáo quy trình');

// Thất bại + lý do
r = await mgr.post(`/workflow/jobs/${many[0]}/fail`, { reason: 'Hồ sơ không đủ điều kiện' });
ok(r.status === 200 && r.data.status === 'failed', 'đánh dấu thất bại', r.data);
r = await mgr.get(`/workflow/templates/${tplId}/report`);
ok(r.data.fail_reasons[0] && r.data.fail_reasons[0].count === 1, 'thống kê lý do thất bại', r.data.fail_reasons);

// Mẫu in Word, in kèm thảo luận
await staff.post('/comments', { entity: 'workflow_job', entity_id: jobA, body: 'Thảo luận thử nghiệm' });
res = await admin.req('GET', `/workflow/templates/${tplId}/print-templates/sample`, undefined, { raw: true });
const wsample = Buffer.from(await res.arrayBuffer());
const wf = await admin.upload('mau-phieu.docx', wsample, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
r = await admin.post(`/workflow/templates/${tplId}/print-templates`, { name: 'Phiếu xử lý', file_id: wf.id, include_comments: true });
ok(r.status === 200 && r.data.id, 'thêm mẫu in quy trình', r.data);
const wpt = r.data.id;
res = await staff.req('GET', `/workflow/jobs/${jobA}/print/${wpt}`, undefined, { raw: true });
buf = Buffer.from(await res.arrayBuffer());
const wtxt = docxText(buf);
ok(res.status === 200 && readZip(buf).has('word/media/ma-qr-7f3a.png') && /Thảo luận thử nghiệm/.test(wtxt) && /Khảo sát/.test(wtxt) && /Một triệu sáu trăm nghìn đồng/.test(wtxt), 'in phiếu: QR, thảo luận, bảng, tiền bằng chữ', wtxt.slice(0, 500));
ok(!/Nội dung mật/.test(wtxt), 'in phiếu không lộ trường bảo mật với người không được xem');
res = await kt.req('GET', `/workflow/jobs/${jobA}/print/${wpt}?comments=0`, undefined, { raw: true });
const btxt = docxText(Buffer.from(await res.arrayBuffer()));
ok(/Nội dung mật/.test(btxt) && !/Thảo luận thử nghiệm/.test(btxt), 'người được xem in đủ trường bảo mật; tắt in thảo luận', btxt.slice(0, 300));

// Liên kết phiếu với đề xuất
r = await staff.post(`/workflow/jobs/${jobA}/link-request`, { request_id: reqA, note: 'Phiếu thực hiện đề xuất' });
ok(r.status === 200, 'liên kết phiếu với đề xuất', r.data);
r = await staff.get(`/workflow/jobs/${jobA}`);
ok(r.data.request_links.some((l) => l.request.id === reqA), 'phiếu hiển thị đề xuất liên kết', r.data.request_links);
r = await staff.get(`/requests/${reqA}/links`);
ok(r.data.some((l) => l.target.type === 'workflow_job' && l.target.id === jobA), 'đề xuất hiển thị phiếu liên kết', r.data);

// Ký điện tử ở bước được phép
J = (await kt.get(`/workflow/jobs/${jobA}`)).data;
const fd2 = new FormData(); fd2.append('entity', 'workflow_job'); fd2.append('entity_id', String(jobA)); fd2.append('files', new Blob([pdfBuf], { type: 'application/pdf' }), 'bien-ban.pdf');
const wpdf = (await kt.req('POST', '/files', undefined, { form: fd2 })).data[0];
r = await kt.post(`/workflow/jobs/${jobA}/files/${wpdf.id}/lock`, {});
ok(r.status === 200, 'khóa tệp phiếu', r.data);
if (meta.hasEsign && J.step_esign) {
  r = await kt.post(`/workflow/jobs/${jobA}/esign`, { file_id: wpdf.id, signers: [{ user_id: uid.kt, role: 'sign' }] });
  ok(r.status === 200, 'trình ký tệp phiếu ở bước được phép', r.data);
  const wdoc = r.data.id;
  const png = await QRCode.toBuffer('ky', { type: 'png', width: 120 });
  await kt.post('/esign/signatures', { kind: 'signature', name: 'Chữ ký', data_url: `data:image/png;base64,${png.toString('base64')}` });
  r = await kt.post(`/workflow/jobs/${jobA}/sign-forward`, { esign_doc_id: wdoc, password: NEW_PW, forward: true, note: 'Đã thẩm định' });
  ok(r.status === 200 && r.data.forwarded, 'ký và chuyển bước', r.data);
} else ok(J.step_esign, 'bước thẩm định cho phép ký điện tử', J);
r = await staff.post(`/workflow/jobs/${many[1]}/esign`, { file_id: wpdf.id, signers: [uid.kt] });
ok(r.status === 403 || r.status === 400, 'bước không được phép thì không trình ký', r.data);

// Bảng từ Excel (quy trình), tự lưu trữ
r = await staff.post('/workflow/table-parse', { name: 'du-toan.csv', data: Buffer.from('Hạng mục,Kinh phí\nThiết kế,"2.000.000"\n').toString('base64'), columns: tplBody.fields[4].columns });
ok(r.status === 200 && r.data.rows[0].kinh_phi === 2000000, 'quy trình: đọc bảng từ CSV', r.data);
r = await mgr.post(`/workflow/templates/${tplId}/auto-archive`, {});
ok(r.status === 200 && r.data.count === 0, 'tự lưu trữ: phiếu mới kết thúc chưa lưu trữ', r.data);
r = await staff.post(`/workflow/templates/${tplId}/auto-archive`, {});
ok(r.status === 403, 'nhân viên không chạy tự lưu trữ', r.data);

// Quy trình cũ (Base) vẫn chạy
const oldTpl = (await staff.get('/workflow/templates?lite=1')).data.find((t) => t.can_create && t.name.includes('Sửa chữa'));
if (oldTpl) {
  r = await staff.post('/workflow/jobs', { template_id: oldTpl.id, title: 'Máy in hỏng', data: { loai_yeu_cau: undefined } });
  ok(r.status === 200 || r.status === 400, 'quy trình nạp sẵn vẫn tạo phiếu (hoặc báo thiếu trường bắt buộc)', r.data);
}

// ---- BƯỚC SONG SONG (mở N lượt cùng lúc) ----
// Đo đúng ba điều: (1) vào bước song song thì `holders` có NHIỀU người; (2) phiếu vẫn trỏ
// vào người đầu như cũ nên mã cũ không đổi hành vi; (3) chuyển bước thì ĐÓNG HẾT mọi lượt,
// không sót lượt nào để phiếu còn nằm trong việc của người đã xong.
{
  const tplSS = {
    name: 'Quy trình bước any', code: 'TNANY', department_id: deptHCTH, is_active: true,
    steps: [
      { step_key: 'p1', name: 'Soạn', assignee_type: 'creator' },
      { step_key: 'p2', name: 'Cả phòng xem', assignee_type: 'department', assignee_dept_id: deptHCTH, config: { mode: 'any' } },
      { step_key: 'p3', name: 'Xong', assignee_type: 'creator', is_final: 1 },
    ],
    fields: [],
  };
  let r = await admin.post('/workflow/templates', tplSS);
  // Node KHÔNG được nhận rồi chạy tuần tự: đó là phiếu qua bước chưa đủ người duyệt.
  const tuChoiSS = (res) => res.status === 400 && /song song/.test(JSON.stringify(res.data || {}));
  ok(laRust ? r.status === 200 : tuChoiSS(r),
    laRust ? 'tạo được mẫu có bước `any`' : 'Node TỪ CHỐI mẫu có bước `any` thay vì lặng lẽ chạy tuần tự',
    `${r.status} ${JSON.stringify(r.data)}`);
  const tid = r.data && r.data.id;
  if (laRust) ok(!!tid, 'lấy được id của mẫu quy trình (hỏng thì mọi phép thử dưới đều bị bỏ qua)', r.data);
  if (tid) {
    r = await staff.post('/workflow/jobs', { template_id: tid, title: 'Phiếu thử song song', data: {} });
    const jid = r.data && r.data.id;
    ok(r.status === 200 && jid, 'tạo được phiếu', r.status);
    if (jid) {
      // Bước 1 là `creator` nên người tạo chuyển tiếp được sang bước song song.
      r = await staff.post(`/workflow/jobs/${jid}/forward`, {});
      ok(r.status === 200, 'chuyển sang bước `any`', r.status);
      r = await admin.get(`/workflow/jobs?template_id=${tid}&scope=all`);
      const row = (Array.isArray(r.data) ? r.data : []).find((x) => x.id === jid);
      const holders = row && row.holders ? String(row.holders).split('|').filter(Boolean) : [];
      ok(holders.length > 1, 'bước `any` mở NHIỀU lượt cùng lúc', `holders=${holders.length}`);
      ok(row && holders.includes(String(row.assignee_id)), 'phiếu vẫn trỏ vào một trong những người đang giữ', row && row.assignee_id);
      // Chuyển tiếp lần nữa: mọi lượt phải đóng hết.
      r = await admin.post(`/workflow/jobs/${jid}/forward`, {});
      ok(r.status === 200, 'quản lý chuyển rời bước `any`', r.status);
      r = await admin.get(`/workflow/jobs?template_id=${tid}&scope=all`);
      const row2 = (Array.isArray(r.data) ? r.data : []).find((x) => x.id === jid);
      const h2 = row2 && row2.holders ? String(row2.holders).split('|').filter(Boolean) : [];
      ok(h2.length <= 1, 'rời bước thì đóng HẾT lượt cũ', `holders=${h2.length}`);
    }
  }
}

// ---- BƯỚC `parallel`: PHẢI CHỜ ĐỦ MỌI NGƯỜI ----
// `mgr` là trưởng phòng HCTH (`lib/env.cjs:118`) nên `assignee_type: 'department'` chọn đúng
// `mgr` làm người giữ đầu — phép thử tất định, không phụ thuộc may rủi.
{
  const tplP = {
    name: 'Quy trình chờ đủ', code: 'TNPAR', department_id: deptHCTH, is_active: true,
    steps: [
      { step_key: 'q1', name: 'Soạn', assignee_type: 'creator' },
      { step_key: 'q2', name: 'Cả phòng duyệt', assignee_type: 'department', assignee_dept_id: deptHCTH, config: { mode: 'parallel' } },
      { step_key: 'q3', name: 'Xong', assignee_type: 'creator', is_final: 1 },
    ],
    fields: [],
  };
  let r = await admin.post('/workflow/templates', tplP);
  const tid = r.data && r.data.id;
  // Như bước `any`: trên Node phải TỪ CHỐI, không được nhận rồi chạy tuần tự.
  ok(laRust ? (r.status === 200 && tid) : (r.status === 400 && /song song/.test(JSON.stringify(r.data || {}))),
    laRust ? 'tạo được mẫu có bước `parallel`' : 'Node TỪ CHỐI mẫu có bước `parallel` thay vì lặng lẽ chạy tuần tự',
    r.data);
  if (tid) {
    r = await staff.post('/workflow/jobs', { template_id: tid, title: 'Phiếu chờ đủ', data: {} });
    const jid = r.data && r.data.id;
    ok(r.status === 200 && jid, 'tạo được phiếu chờ đủ', r.data);
    if (jid) {
      r = await staff.post(`/workflow/jobs/${jid}/forward`, {});
      ok(r.status === 200, 'vào bước `parallel`', r.data);
      r = await admin.get(`/workflow/jobs?template_id=${tid}&scope=all`);
      let row = (Array.isArray(r.data) ? r.data : []).find((x) => x.id === jid);
      const truoc = row && row.holders ? String(row.holders).split('|').filter(Boolean).length : 0;
      ok(truoc > 1, 'bước `parallel` mở nhiều lượt', `holders=${truoc}`);
      const buocTruoc = row && row.current_step_id;
      // `mgr` LÀ người giữ → bấm chuyển thì chỉ xong phần của mình, phiếu Ở NGUYÊN bước.
      r = await mgr.post(`/workflow/jobs/${jid}/forward`, {});
      ok(r.status === 200, 'người giữ bấm chuyển ở bước `parallel`', r.data);
      r = await admin.get(`/workflow/jobs?template_id=${tid}&scope=all`);
      row = (Array.isArray(r.data) ? r.data : []).find((x) => x.id === jid);
      const sau = row && row.holders ? String(row.holders).split('|').filter(Boolean).length : 0;
      ok(row && row.current_step_id === buocTruoc, '`parallel` CHỜ ĐỦ: phiếu ở nguyên bước', `${buocTruoc} -> ${row && row.current_step_id}`);
      ok(sau === truoc - 1, 'xong một người thì bớt đúng một lượt', `${truoc} -> ${sau}`);
    }
  }
}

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
  let r = await admin.post('/workflow/templates', {
    name: 'Kiểm số học công thức', code: 'TNSO', department_id: deptHCTH, is_active: true,
    fields: [{ key: 'so', label: 'Số', type: 'number' }, { key: 'gap', label: 'Gấp', type: 'checkbox' }, ...ctFields],
    steps: [
      { step_key: 'n1', name: 'Soạn', assignee_type: 'creator' },
      { step_key: 'n2', name: 'Duyệt', assignee_type: 'user', assignee_user_id: uid.mgr,
        config: { assign_rules: [{ cond: { groups: [{ items: [{ kind: 'expr', expr: 'gap', op: '=', value: '1' }] }] }, assignee_type: 'user', assignee_user_id: uid.kt }] } },
      { step_key: 'n3', name: 'Xong', assignee_type: 'creator', is_final: 1 },
    ],
  });
  ok(r.status === 200 && r.data.id, 'tạo quy trình kiểm số học', r.data);
  r = await staff.post('/workflow/jobs', { template_id: r.data.id, title: 'Số học', data: { so: -1234.5, gap: true } });
  ok(r.status === 200 && r.data.id, 'tạo phiếu kiểm số học', r.data);
  r = await staff.get(`/workflow/jobs/${r.data.id}`);
  for (const [key, , , want, name] of CT) ok(r.data.data && r.data.data[key] === want, `quy trình: ${name}`, r.data.data);
  ok(r.data.next_step && r.data.next_step.default_assignee_id === uid.kt, 'điều kiện công thức đọc ô đánh dấu như Node', r.data.next_step);
}

// ======================= Dòng 551 — BƯỚC KÝ ĐIỆN TỬ NẰM TRONG LUỒNG QUY TRÌNH =======================
// Y như dòng 537 của Đề xuất: vào bước đòi chữ ký là hồ sơ ký đã có sẵn cho người đang xử lý.
// Chỉ cổng Rust: bản Node không có `require_sign` trong cấu hình bước của quy trình.
if (!laRust) ok(true, 'không phải cổng Rust: bỏ qua phần bước ký trong luồng quy trình');
if (laRust && meta.hasEsign) {
  console.log('\n-- Quy trình: bước ký điện tử nằm trong luồng');
  const pdfW = await PDFDocument.create(); pdfW.addPage([595, 842]).drawText('Phieu can ky', { x: 50, y: 780, size: 14 });
  const bufW = Buffer.from(await pdfW.save());
  let r = await admin.post('/workflow/templates', {
    name: 'Quy trình cần ký', code: 'QTK', department_id: deptHCTH, is_active: true,
    steps: [
      { step_key: 'k1', name: 'Ký duyệt', assignee_type: 'user', assignee_user_id: uid.mgr, config: { require_sign: true } },
      { step_key: 'k2', name: 'Hoàn tất', assignee_type: 'creator', is_final: 1 },
    ],
    fields: [{ key: 'ghi_chu', label: 'Ghi chú', type: 'text' }],
  });
  const tplK = r.data && r.data.id;
  ok(r.status === 200 && tplK, 'tạo quy trình có bước yêu cầu ký điện tử', r.data);
  if (tplK) {
    r = await admin.get(`/workflow/templates/${tplK}`);
    ok(r.data.steps[0].config.require_sign === true && r.data.steps[0].config.esign === true, 'bắt buộc ký thì đương nhiên được trình ký', r.data.steps[0].config);

    // (a) Đúng một tệp PDF ⇒ hồ sơ ký dựng sẵn ngay khi phiếu vào bước đầu.
    r = await staff.post('/workflow/jobs', { template_id: tplK, title: 'Phiếu cần ký', data: { ghi_chu: 'x' } });
    const jk = r.data.id;
    ok(r.status === 200 && jk, 'tạo phiếu quy trình cần ký', r.data);
    let fd = new FormData(); fd.append('entity', 'workflow_job'); fd.append('entity_id', String(jk));
    fd.append('files', new Blob([bufW], { type: 'application/pdf' }), 'phieu.pdf');
    r = await staff.req('POST', '/files', undefined, { form: fd });
    ok(r.status === 200, 'đính tệp PDF vào phiếu', r.data);
    // Phiếu đã vào bước k1 lúc tạo (trước khi có tệp) nên giao lại để đi qua lối "vào bước" lần nữa.
    r = await mgr.post(`/workflow/jobs/${jk}/assign`, { user_id: uid.mgr });
    const hs = ((await mgr.get('/esign?role=me')).data.items || []).filter((d) => d.source_type === 'workflow_job' && d.source_id === jk);
    ok(hs.length <= 1, 'không bao giờ dựng hai hồ sơ ký cho một phiếu', { so: hs.length });
    // Chưa ký thì chưa chuyển bước được — chỗ này mới là "nằm trong luồng".
    r = await mgr.post(`/workflow/jobs/${jk}/forward`, {});
    ok(r.status === 400 && /ký điện tử/.test(JSON.stringify(r.data)), 'chưa ký thì chưa chuyển bước', r.data);

    // (b) Phiếu không có tệp PDF ⇒ không dựng, và vẫn chặn chuyển bước.
    r = await staff.post('/workflow/jobs', { template_id: tplK, title: 'Phiếu không tệp', data: { ghi_chu: 'y' } });
    const jk2 = r.data.id;
    const hs2 = ((await mgr.get('/esign?role=me')).data.items || []).filter((d) => d.source_type === 'workflow_job' && d.source_id === jk2);
    ok(hs2.length === 0, 'không có PDF: không tự dựng hồ sơ ký', { so: hs2.length });
    r = await mgr.post(`/workflow/jobs/${jk2}/forward`, {});
    ok(r.status === 400 && /ký điện tử/.test(JSON.stringify(r.data)), 'không có hồ sơ ký thì vẫn chặn chuyển bước', r.data);
  }
}

// ============================ Dòng 482 — BƯỚC SAU DÙNG KẾT QUẢ BƯỚC TRƯỚC ============================
// Chỉ cổng Rust. Dò bằng CHÍNH tuyến biến; mã khác 404/501 ⇒ phép dò hỏng, báo lỗi chứ không bỏ qua.
{
  const thu = await admin.get(`/workflow/templates/${tplId}/variables`);
  const coBien = thu.status === 200 && Array.isArray(thu.data.steps);
  if (!coBien) {
    ok([404, 501].includes(thu.status), 'không phải cổng Rust: bỏ qua phần biến bước trước — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
  } else {
    // --- danh sách biến dùng được, KHÁC NHAU theo từng bước ---
    const buoc = Object.fromEntries(thu.data.steps.map((x) => [x.step_key, x.fields.map((f) => f.key)]));
    ok(thu.data.chung.length > 0 && thu.data.chung.every((f) => !f.stage_key), 'mức phiếu chỉ có trường chung', thu.data.chung);
    ok(buoc.s4.length >= buoc.s1.length, 'bước sau dùng được NHIỀU biến hơn bước đầu', { s1: buoc.s1.length, s4: buoc.s4.length });
    // Trường mật KHÔNG bao giờ nằm trong danh sách biến, ở bất kỳ bước nào.
    ok(Object.values(buoc).every((ks) => !ks.includes('y_kien_mat')) && !thu.data.chung.some((f) => f.key === 'y_kien_mat'), 'trường mật không phải là biến dùng được', buoc);
    ok(thu.data.steps.every((x) => x.fields.every((f) => f.mau === `{{${f.key}}}`)), 'mỗi biến kèm sẵn mẫu {{ma}} để chép');

    // --- việc cần làm mặc định được thay biến khi phiếu VÀO bước ---
    let r = await admin.post('/workflow/templates', {
      name: 'Quy trinh bien buoc truoc', code: 'BBT', department_id: deptHCTH, is_active: true,
      steps: [
        { step_key: 'b1', name: 'Tiếp nhận', assignee_type: 'creator', config: { checklist: ['Gọi cho {{ho_ten}} theo số {{dien_thoai}}'] } },
        { step_key: 'b2', name: 'Thẩm định', assignee_type: 'creator',
          config: { checklist: ['Đối chiếu hồ sơ {{ho_ten}} — {{so_tien}} đ', 'Kết luận đã ghi: {{ket_luan}}'] } },
        { step_key: 'b3', name: 'Hoàn tất', assignee_type: 'creator', is_final: 1 },
      ],
      fields: [
        { key: 'ho_ten', label: 'Họ tên', type: 'text', required: true },
        { key: 'dien_thoai', label: 'Điện thoại', type: 'text' },
        { key: 'so_tien', label: 'Số tiền', type: 'money', stage_key: 'b1', io: 'output' },
        { key: 'ket_luan', label: 'Kết luận', type: 'text', stage_key: 'b2', io: 'output' },
        { key: 'khoa_mat', label: 'Khoá mật', type: 'text', secure: { users: [uid.gd] } },
      ],
    });
    ok(r.status === 200 && r.data.id, 'tạo quy trình để thử biến bước trước', r.data);
    const tBien = r.data.id;
    r = await staff.post('/workflow/jobs', { template_id: tBien, title: 'Hồ sơ biến', data: { ho_ten: 'Trần Văn Bảy', dien_thoai: '0909123456' } });
    ok(r.status === 200, 'tạo phiếu', r.data);
    const jBien = r.data.id;
    let Jb = (await staff.get(`/workflow/jobs/${jBien}`)).data;
    ok(Jb.checklist.length === 1 && Jb.checklist[0].content === 'Gọi cho Trần Văn Bảy theo số 0909123456',
      'việc cần làm của bước ĐẦU đã thay biến của trường chung', Jb.checklist);

    // Rời bước 1, nhập số tiền → việc cần làm của bước 2 phải mang ĐÚNG số tiền vừa nhập.
    r = await staff.post(`/workflow/jobs/${jBien}/forward`, { data: { so_tien: '1.500.000' } });
    ok(r.status === 200, 'chuyển sang bước thẩm định', r.data);
    Jb = (await staff.get(`/workflow/jobs/${jBien}`)).data;
    const nd = Jb.checklist.map((c) => c.content);
    ok(nd.includes('Đối chiếu hồ sơ Trần Văn Bảy — 1.500.000 đ'), 'việc cần làm bước SAU mang kết quả nhập ở bước TRƯỚC', nd);
    // `ket_luan` là đầu RA của chính bước 2 ⇒ lúc vào bước chưa ai nhập ⇒ GIỮ NGUYÊN mã, không ra rỗng.
    ok(nd.some((x) => x.includes('{{ket_luan}}')), 'trường của chính bước (đầu ra) giữ nguyên mã, không hoá thành ô trống', nd);
    ok(!JSON.stringify(nd).includes('undefined') && !JSON.stringify(nd).includes('null'), 'không lọt chữ undefined/null vào việc cần làm', nd);
  }
}

console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
for (const f of fails) console.log(' - LỖI:', f);
process.exit(E.report(pass, fail));
