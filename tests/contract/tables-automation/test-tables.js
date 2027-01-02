// Kiểm thử API module Bảng dữ liệu + biểu mẫu công khai. Chạy qua tests/contract/run.mjs.
// Phần kiểm giới hạn 40.000 dòng chèn thẳng SQLite: chỉ chạy khi có DB_PATH (bỏ qua nếu không).
const path = require('path');
const { ok, section, summary, Client, sleep, E } = require('./lib');
const { buildXlsx } = require(E.repoPath('server/lib/xlsx.js'));
const NEWPW = E.env.TEST_PW;
const ADMINPW = E.env.ADMIN_PW;
const DEFPW = E.env.DEFAULT_PW;
const DB_PATH = process.env.DB_PATH;

(async () => {
  const PS = await E.personas();
  const USERS = [PS.staff.username, PS.mgr.username, PS.mgrKt.username, PS.staff2.username];
  const admin = await new Client('admin').login('admin', ADMINPW, NEWPW);
  const staff = await new Client('staff').login(USERS[0], DEFPW, NEWPW); // nhân viên HCTH
  const mgr = await new Client('mgr').login(USERS[1], DEFPW, NEWPW);     // phụ trách phòng HCTH
  const kh = await new Client('kh').login(USERS[2], DEFPW, NEWPW);       // phụ trách phòng KHTC
  const hcth2 = await new Client('hcth2').login(USERS[3], DEFPW, NEWPW); // nhân viên HCTH
  const anon = new Client('anon');
  const deptHCTH = staff.user.department_id;

  section('Meta, cấu hình');
  let r = await staff.get('/api/tables/meta');
  ok(r.status === 200 && r.data.types.formula === 'Công thức' && r.data.perms.create === true, 'meta trả kiểu cột, quyền tạo', r.data);
  ok(r.data.public_forms_enabled === false, 'biểu mẫu công khai mặc định TẮT');
  r = await staff.get('/api/tables/settings');
  ok(r.status === 403, 'nhân viên không xem được cấu hình quản trị', r.status);
  r = await anon.get('/api/tables');
  ok(r.status === 401, 'chưa đăng nhập bị từ chối', r.status);

  section('Tạo bảng, cột');
  r = await staff.post('/api/tables', { name: '' });
  ok(r.status === 400, 'tên bảng trống bị từ chối', r.data);
  r = await staff.post('/api/tables', { name: 'Danh sách nhà thầu', description: 'Theo dõi nhà thầu tham gia dự án' });
  ok(r.status === 200 && r.data.id, 'tạo bảng', r.data);
  const T1 = r.data.id;
  r = await staff.get(`/api/tables/${T1}`);
  const prim = r.data.columns[0];
  ok(prim && prim.is_primary && prim.name === 'Tên' && prim.required, 'có cột Tên mặc định, bắt buộc', r.data.columns);
  ok(r.data.my_role === 'manager', 'người tạo là quản lý bảng');
  const addCol = async (c, cl = staff, t = T1) => { const x = await cl.post(`/api/tables/${t}/columns`, c); if (x.status !== 200) console.log('   (thêm cột)', c.name, x.status, x.data && x.data.error); return x; };
  const cGT = (await addCol({ name: 'Giá trị hợp đồng', type: 'currency' })).data.id;
  const cSL = (await addCol({ name: 'Số lượng', type: 'number', options: { decimals: 0 } })).data.id;
  const cNgay = (await addCol({ name: 'Ngày ký', type: 'date' })).data.id;
  const cTT = (await addCol({ name: 'Trạng thái', type: 'select', options: { choices: [{ label: 'Đang thực hiện', color: 'blue' }, { label: 'Hoàn thành', color: 'green' }, { label: 'Tạm dừng' }] } })).data.id;
  const cLV = (await addCol({ name: 'Lĩnh vực', type: 'multiselect', options: { choices: ['Xây dựng', 'Tư vấn', 'Thiết bị'] } })).data.id;
  const cTT2 = (await addCol({ name: 'Đã thanh toán', type: 'checkbox' })).data.id;
  const cCB = (await addCol({ name: 'Cán bộ phụ trách', type: 'user' })).data.id;
  const cHS = (await addCol({ name: 'Hồ sơ', type: 'file' })).data.id;
  const cGC = (await addCol({ name: 'Ghi chú', type: 'longtext' })).data.id;
  const cMST = (await addCol({ name: 'Mã số thuế', type: 'text', required: true })).data.id;
  ok([cGT, cSL, cNgay, cTT, cLV, cTT2, cCB, cHS, cGC, cMST].every(Boolean), 'thêm đủ 10 kiểu cột');
  r = await addCol({ name: 'Thành tiền', type: 'formula', options: { formula: '{Giá trị hợp đồng} * {Số lượng}', decimals: 0 } });
  ok(r.status === 200, 'thêm cột công thức', r.data);
  const cTien = r.data.id;
  r = await addCol({ name: 'giá trị HỢP ĐỒNG', type: 'text' });
  ok(r.status === 400, 'trùng tên cột (không phân biệt hoa thường, dấu) bị từ chối', r.data);
  r = await addCol({ name: 'Sai', type: 'formula', options: { formula: '{Giá trị hợp đồng} * * 2' } });
  ok(r.status === 400 && /Công thức sai/.test(r.data.error), 'công thức sai cú pháp bị từ chối', r.data);
  r = await addCol({ name: 'Sai2', type: 'formula', options: { formula: '{Không có} + 1' } });
  ok(r.status === 400 && /Không có cột/.test(r.data.error), 'công thức tham chiếu cột không tồn tại', r.data);
  r = await addCol({ name: 'Sai3', type: 'formula', options: { formula: '{Ghi chú} + 1' } });
  ok(r.status === 400 && /không dùng được/.test(r.data.error), 'công thức tham chiếu cột văn bản bị từ chối', r.data);
  r = await addCol({ name: 'Sai4', type: 'formula', options: { formula: "constructor.constructor('return process')()" } });
  ok(r.status === 400, 'chèn mã JavaScript vào công thức bị từ chối (không eval)', r.data);
  r = await addCol({ name: 'Sai5', type: 'formula', options: { formula: 'require("fs")' } });
  ok(r.status === 400, 'gọi hàm lạ trong công thức bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/formula/check`, { formula: 'ROUND({Thành tiền} / 1000000, 2) + IF({Đã thanh toán}, 0, 1)' });
  ok(r.status === 200 && r.data.ok === true, 'kiểm tra công thức hợp lệ (hàm ROUND, IF)', r.data);
  r = await staff.post(`/api/tables/${T1}/formula/check`, { formula: '1 / (' });
  ok(r.status === 200 && r.data.ok === false, 'kiểm tra công thức thiếu ngoặc báo lỗi', r.data);
  const cA = (await addCol({ name: 'CT A', type: 'formula', options: { formula: '{Thành tiền} + 1' } })).data.id;
  r = await staff.put(`/api/tables/${T1}/columns/${cTien}`, { options: { formula: '{CT A} * 2' } });
  ok(r.status === 400 && /vòng/.test(r.data.error), 'công thức tham chiếu vòng bị từ chối', r.data);
  r = await staff.del(`/api/tables/${T1}/columns/${cTien}`);
  ok(r.status === 400 && /công thức/.test(r.data.error), 'không xóa cột đang được công thức dùng', r.data);
  r = await staff.del(`/api/tables/${T1}/columns/${cA}`);
  ok(r.status === 200, 'xóa cột công thức phụ');
  r = await staff.del(`/api/tables/${T1}/columns/${prim.id}`);
  ok(r.status === 400, 'không xóa được cột Tên', r.data);
  r = await staff.put(`/api/tables/${T1}/columns/${prim.id}`, { type: 'number' });
  ok(r.status === 400, 'không đổi kiểu cột Tên', r.data);
  await staff.put(`/api/tables/${T1}/columns/${prim.id}`, { required: false });
  r = await staff.get(`/api/tables/${T1}`);
  ok(r.data.columns[0].required === true, 'cột Tên luôn bắt buộc');

  section('Bản ghi');
  const k = (id) => `c${id}`;
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(cGT)]: 100 } });
  ok(r.status === 400 && /bắt buộc/.test(r.data.error), 'thiếu cột bắt buộc bị từ chối', r.data);
  const XSS = '<img src=x onerror=alert(1)><script>alert("x")</script>';
  r = await staff.post(`/api/tables/${T1}/records`, { data: {
    [k(prim.id)]: 'Công ty TNHH Xây dựng Bình An', [k(cMST)]: '0312345678', [k(cGT)]: '1.500.000.000', [k(cSL)]: 2, [k(cNgay)]: '08/12/2026',
    [k(cTT)]: 'đang thực hiện', [k(cLV)]: ['Xây dựng', 'Tư vấn'], [k(cTT2)]: true, [k(cCB)]: staff.user.id, [k(cGC)]: XSS,
  } });
  ok(r.status === 200, 'thêm bản ghi đầy đủ kiểu', r.data);
  const R1 = r.data.id; const rec1 = r.data.record;
  ok(rec1 && rec1.data[k(cGT)] === 1500000000 && rec1.data[k(cNgay)] === '2026-12-08' && rec1.data[k(cTT)] === 'Đang thực hiện', 'chuẩn hóa số kiểu Việt Nam, ngày dd/mm/yyyy, lựa chọn không phân biệt hoa thường', rec1 && rec1.data);
  ok(rec1 && rec1.data[k(cTien)] === 3000000000, 'cột công thức tự tính', rec1 && rec1.data[k(cTien)]);
  ok(rec1 && rec1.data[k(cGC)] === XSS, 'nội dung có thẻ HTML lưu nguyên văn (giao diện tự thoát)');
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'X', [k(cMST)]: '1', [k(cTT)]: 'Không có' } });
  ok(r.status === 400 && /không có trong danh sách/.test(r.data.error), 'lựa chọn ngoài danh sách bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'X', [k(cMST)]: '1', [k(cGT)]: 'abc' } });
  ok(r.status === 400 && /phải là số/.test(r.data.error), 'số không hợp lệ bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'X', [k(cMST)]: '1', [k(cNgay)]: '31/02/2026' } });
  ok(r.status === 400, 'ngày không tồn tại bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'X', [k(cMST)]: '1', [k(cCB)]: 999999 } });
  ok(r.status === 400, 'người dùng không tồn tại bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'X', [k(cMST)]: '1', [k(cHS)]: [1] } });
  ok(r.status === 400 && /tệp/.test(r.data.error), 'không gắn được tệp của người khác/tệp lạ', r.data);
  const fd = new FormData();
  fd.append('files', new Blob(['%PDF-1.4 thu nghiem'], { type: 'application/pdf' }), 'ho-so.pdf');
  r = await staff.req('POST', '/api/files', undefined, { form: fd });
  const fileId = r.data && r.data[0] && r.data[0].id;
  ok(r.status === 200 && fileId, 'tải tệp lên', r.data);
  const more = [
    ['Công ty CP Tư vấn Thiết kế Sài Gòn', '0301111111', 250000000, 1, '2026-01-15', 'Hoàn thành', ['Tư vấn'], false],
    ['Công ty TNHH Thiết bị Minh Phát', '0302222222', 800000000, 3, '2026-05-20', 'Tạm dừng', ['Thiết bị'], true],
    ['Nhà thầu Hưng Thịnh', '0303333333', 50000000, 10, '2025-11-01', 'Đang thực hiện', ['Xây dựng'], false],
  ];
  const ids = [R1];
  for (const m of more) {
    r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: m[0], [k(cMST)]: m[1], [k(cGT)]: m[2], [k(cSL)]: m[3], [k(cNgay)]: m[4], [k(cTT)]: m[5], [k(cLV)]: m[6], [k(cTT2)]: m[7], ...(ids.length === 1 ? { [k(cHS)]: [fileId] } : {}) } });
    ids.push(r.data.id);
  }
  ok(ids.length === 4 && ids.every(Boolean), 'thêm thêm 3 bản ghi (một bản ghi có tệp)');
  r = await staff.get(`/api/tables/${T1}/records/${ids[1]}`);
  ok(r.status === 200 && r.data.files && r.data.files[k(cHS)] && r.data.files[k(cHS)][0].original_name === 'ho-so.pdf', 'bản ghi hiển thị thông tin tệp', r.data.files);
  r = await staff.get(`/api/files/${fileId}`);
  ok(r.status === 200, 'người xem bảng tải được tệp của bản ghi');
  const q = (o) => `/api/tables/${T1}/records?${new URLSearchParams(Object.fromEntries(Object.entries(o).map(([a, b]) => [a, typeof b === 'object' ? JSON.stringify(b) : b])))}`;
  r = await staff.get(q({ q: 'thiet bi' }));
  ok(r.data.total === 1 && r.data.records[0].id === ids[2], 'tìm không dấu ("thiet bi")', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cGT), op: 'gte', value: '250000000' }] }));
  ok(r.data.total === 3, 'lọc số lớn hơn hoặc bằng', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cGT), op: 'gte', value: '250000000' }, { col: k(cTT), op: 'eq', value: 'Đang thực hiện' }] }));
  ok(r.data.total === 1 && r.data.records[0].id === R1, 'lọc nhiều điều kiện (VÀ)', r.data.total);
  r = await staff.get(q({ match: 'any', filters: [{ col: k(cTT), op: 'eq', value: 'Hoàn thành' }, { col: k(cTT), op: 'eq', value: 'Tạm dừng' }] }));
  ok(r.data.total === 2, 'lọc nhiều điều kiện (HOẶC)', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(prim.id), op: 'contains', value: 'cong ty' }] }));
  ok(r.data.total === 3, 'lọc "chứa" không dấu', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cLV), op: 'has', value: 'Xây dựng' }] }));
  ok(r.data.total === 2, 'lọc chọn nhiều có giá trị', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cTT2), op: 'checked' }] }));
  ok(r.data.total === 2, 'lọc ô đánh dấu', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cNgay), op: 'lt', value: '2026-01-01' }] }));
  ok(r.data.total === 1, 'lọc ngày trước', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cCB), op: 'eq', value: 'me' }] }));
  ok(r.data.total === 1, 'lọc người dùng = tôi', r.data.total);
  r = await staff.get(q({ filters: [{ col: k(cGT), op: 'gt', value: 'abc' }] }));
  ok(r.status === 400, 'giá trị lọc số sai bị từ chối', r.status);
  r = await staff.get(q({ filters: '{sai' }));
  ok(r.status === 400, 'chuỗi lọc JSON hỏng bị từ chối', r.status);
  r = await staff.get(q({ sort: [{ col: k(cGT), dir: 'desc' }] }));
  ok(r.data.records.map((x) => x.id).join() === [R1, ids[2], ids[1], ids[3]].join(), 'sắp xếp số giảm dần', r.data.records.map((x) => x.id));
  r = await staff.get(q({ sort: [{ col: k(cTT), dir: 'asc' }] }));
  ok(r.data.records[0].data[k(cTT)] === 'Đang thực hiện' && r.data.records[3].data[k(cTT)] === 'Tạm dừng', 'sắp xếp lựa chọn theo thứ tự danh sách', r.data.records.map((x) => x.data[k(cTT)]));
  r = await staff.get(q({ size: 2, page: 2 }));
  ok(r.data.records.length === 2 && r.data.total === 4 && r.data.page === 2, 'phân trang');
  r = await staff.get(q({ filters: [{ col: "c1') OR 1=1 --", op: 'eq', value: 'x' }, { col: k(cGT), op: "eq'; DROP TABLE tbl_records; --", value: '1' }] }));
  ok(r.status === 200 && r.data.total === 4, 'chuỗi chèn SQL trong bộ lọc bị bỏ qua an toàn', r.data);
  r = await staff.get(q({ q: "'; DROP TABLE tbl_records; --" }));
  ok(r.status === 200 && r.data.total === 0, 'chuỗi chèn SQL trong ô tìm được xử lý như văn bản', r.data);

  section('Sửa trực tiếp, nhật ký');
  r = await staff.put(`/api/tables/${T1}/records/${R1}`, { data: { [k(cSL)]: 3 } });
  ok(r.status === 200 && r.data.changed === 1 && r.data.record.data[k(cTien)] === 4500000000, 'sửa một ô, công thức tính lại', r.data);
  r = await staff.put(`/api/tables/${T1}/records/${R1}`, { data: { [k(cMST)]: '' } });
  ok(r.status === 400, 'xóa trống ô bắt buộc bị từ chối', r.data);
  r = await staff.get(`/api/tables/${T1}/records/${R1}`);
  const h = r.data.history || [];
  ok(h.length >= 2 && h[0].action === 'update' && h[0].changes[0].n === 'Số lượng' && h[0].changes[0].f === '2' && h[0].changes[0].t === '3', 'nhật ký sửa từng bản ghi (cột, giá trị cũ, mới)', h[0]);

  section('Phân quyền');
  r = await mgr.get(`/api/tables/${T1}`);
  ok(r.status === 403, 'người ngoài không xem được bảng', r.status);
  r = await mgr.get(`/api/tables/${T1}/options?q=`);
  ok(r.status === 403, 'người ngoài không gọi được options', r.status);
  r = await mgr.get('/api/tables');
  ok(r.status === 200 && !r.data.some((t) => t.id === T1), 'danh sách bảng không lộ bảng không có quyền');
  r = await staff.put(`/api/tables/${T1}/members`, { members: [{ kind: 'user', ref_id: mgr.user.id, role: 'viewer' }] });
  ok(r.status === 200, 'gán vai trò Xem cho người');
  r = await mgr.get(`/api/tables/${T1}/records`);
  ok(r.status === 200 && r.data.total === 4, 'người có vai trò Xem đọc được bản ghi');
  r = await mgr.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'Y', [k(cMST)]: '9' } });
  ok(r.status === 403, 'vai trò Xem không thêm được bản ghi', r.status);
  r = await mgr.put(`/api/tables/${T1}/records/${R1}`, { data: { [k(cSL)]: 9 } });
  ok(r.status === 403, 'vai trò Xem không sửa được', r.status);
  r = await hcth2.get(`/api/tables/${T1}`);
  ok(r.status === 403, 'nhân viên cùng phòng chưa được gán: không xem', r.status);
  await staff.put(`/api/tables/${T1}/members`, { members: [{ kind: 'user', ref_id: mgr.user.id, role: 'viewer' }, { kind: 'dept', ref_id: deptHCTH, role: 'editor' }] });
  r = await hcth2.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'Bản ghi của phòng', [k(cMST)]: '0399' } });
  ok(r.status === 200, 'gán vai trò Biên tập cho phòng: thành viên phòng thêm được bản ghi', r.data);
  const R5 = r.data.id;
  r = await mgr.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: 'Trưởng phòng', [k(cMST)]: '0398' } });
  ok(r.status === 200, 'vai trò cao nhất được áp dụng (cá nhân Xem + phòng Biên tập)', r.status);
  const R6 = r.data.id;
  r = await hcth2.post(`/api/tables/${T1}/columns`, { name: 'Cột mới', type: 'text' });
  ok(r.status === 403, 'Biên tập không sửa được cấu trúc cột', r.status);
  r = await hcth2.put(`/api/tables/${T1}/members`, { members: [] });
  ok(r.status === 403, 'Biên tập không phân quyền được', r.status);
  r = await kh.get(`/api/tables/${T1}`);
  ok(r.status === 403, 'phòng khác không xem được', r.status);
  r = await admin.get(`/api/tables/${T1}`);
  ok(r.status === 403, 'quản trị hệ thống (*) không tự xem được dữ liệu bảng (cần quyền tables.manage_all)', r.status);
  r = await staff.put(`/api/tables/${T1}/members`, { members: [{ kind: 'user', ref_id: 999999, role: 'viewer' }] });
  ok(r.status === 400, 'gán vai trò cho người không tồn tại bị từ chối', r.data);
  r = await staff.put(`/api/tables/${T1}/members`, { members: [{ kind: 'user', ref_id: mgr.user.id, role: 'boss' }] });
  ok(r.status === 400, 'vai trò không hợp lệ bị từ chối', r.data);
  r = await staff.get(`/api/tables/${T1}/members`);
  ok(r.status === 200 && r.data.members.length === 2 && r.data.members.some((m) => m.kind === 'dept' && m.role === 'editor'), 'danh sách thành viên giữ nguyên sau lần lưu lỗi', r.data);

  section('Options cho module khác');
  r = await staff.get(`/api/tables/${T1}/options?q=binh an`);
  ok(r.status === 200 && r.data.length === 1 && r.data[0].id === R1 && r.data[0].label === 'Công ty TNHH Xây dựng Bình An', 'GET options?q= trả [{id,label}] tìm không dấu', r.data);
  r = await staff.get(`/api/tables/${T1}/options`);
  ok(r.status === 200 && r.data.length === 6, 'options không có q trả mọi bản ghi', r.data.length);

  section('Liên kết bảng khác, cột tra cứu');
  r = await staff.post('/api/tables', { name: 'Hợp đồng' });
  const T2 = r.data.id;
  const prim2 = (await staff.get(`/api/tables/${T2}`)).data.columns[0];
  r = await addCol({ name: 'Nhà thầu', type: 'link', options: { table_id: T1, multi: false, lookup_cols: [cMST, cTT] } }, staff, T2);
  ok(r.status === 200, 'thêm cột liên kết có cột tra cứu', r.data);
  const cLink = r.data.id;
  r = await addCol({ name: 'Nhà thầu 2', type: 'link', options: { table_id: 999999 } }, staff, T2);
  ok(r.status === 400, 'liên kết tới bảng không tồn tại bị từ chối', r.data);
  r = await kh.post('/api/tables', { name: 'Bảng của KHTC' });
  const TK = r.data.id;
  r = await addCol({ name: 'Liên kết trộm', type: 'link', options: { table_id: T1 } }, kh, TK);
  ok(r.status === 403, 'không liên kết tới bảng mình không có quyền xem', r.status);
  r = await staff.post(`/api/tables/${T2}/records`, { data: { [k(prim2.id)]: 'HĐ 01/2026', [k(cLink)]: [R1] } });
  ok(r.status === 200, 'tạo bản ghi có liên kết', r.data);
  const L1 = r.data.id;
  r = await staff.post(`/api/tables/${T2}/records`, { data: { [k(prim2.id)]: 'HĐ 02', [k(cLink)]: [R1, ids[1]] } });
  ok(r.status === 400, 'cột liên kết một bản ghi không nhận nhiều', r.data);
  r = await staff.post(`/api/tables/${T2}/records`, { data: { [k(prim2.id)]: 'HĐ 03', [k(cLink)]: [L1] } });
  ok(r.status === 400, 'không liên kết bản ghi của bảng khác', r.data);
  r = await staff.get(`/api/tables/${T2}/records`);
  const lk = r.data.records[0].links[k(cLink)][0];
  ok(lk.label === 'Công ty TNHH Xây dựng Bình An' && lk.lookups.some((x) => x.text === '0312345678'), 'hiển thị nhãn và cột tra cứu', lk);
  await staff.put(`/api/tables/${T2}/members`, { members: [{ kind: 'user', ref_id: kh.user.id, role: 'viewer' }] });
  r = await kh.get(`/api/tables/${T2}/records`);
  ok(r.status === 200 && r.data.records[0].links[k(cLink)][0].hidden === true && !r.data.records[0].links[k(cLink)][0].label, 'người không xem được bảng liên kết: không lộ nhãn, tra cứu', r.data.records && r.data.records[0] && r.data.records[0].links);
  // WAVE 8.7 B-3: nhãn bản ghi nguồn không lộ qua ô tìm và lịch sử khi người xem không xem được bảng nguồn
  r = await kh.get(`/api/tables/${T2}/records?q=${encodeURIComponent('binh an')}`);
  ok(r.status === 200 && r.data.total === 0, 'ô tìm không so khớp trên nhãn bản ghi nguồn bị ẩn', r.data && r.data.total);
  r = await kh.get(`/api/tables/${T2}/records?q=${encodeURIComponent('HĐ 01')}`);
  ok(r.status === 200 && r.data.total === 1, 'ô tìm vẫn khớp trên cột được xem', r.data && r.data.total);
  r = await staff.get(`/api/tables/${T2}/records?q=${encodeURIComponent('binh an')}`);
  ok(r.status === 200 && r.data.total === 1, 'người xem được bảng nguồn vẫn tìm theo nhãn liên kết', r.data && r.data.total);
  await staff.put(`/api/tables/${T2}/records/${L1}`, { data: { [k(cLink)]: [ids[1]] } });
  await staff.put(`/api/tables/${T2}/records/${L1}`, { data: { [k(cLink)]: [R1] } });
  r = await staff.get(`/api/tables/${T2}/records/${L1}`);
  ok(r.status === 200 && JSON.stringify(r.data.history).includes('Bình An'), 'lịch sử: người xem được bảng nguồn thấy nhãn liên kết', r.status);
  r = await kh.get(`/api/tables/${T2}/records/${L1}`);
  ok(r.status === 200 && !JSON.stringify(r.data.history).includes('Bình An') && JSON.stringify(r.data.history).includes('(không có quyền xem)'), 'lịch sử: nhãn bản ghi nguồn bị che với người không xem được bảng nguồn', r.status);
  r = await kh.get('/api/search?q=binh an');
  ok(r.status === 200 && !JSON.stringify(r.data).includes('HĐ 01/2026'), 'tìm kiếm toàn cục không so khớp trên nhãn bản ghi nguồn bị ẩn', r.status);
  r = await staff.del(`/api/tables/${T1}`);
  ok(r.status === 400 && /liên kết/.test(r.data.error), 'xóa bảng đang được liên kết phải xác nhận', r.data);

  section('Chế độ xem đã lưu');
  r = await staff.post(`/api/tables/${T1}/views`, { name: 'Đang thực hiện', config: { mode: 'grid', filters: [{ col: k(cTT), op: 'eq', value: 'Đang thực hiện' }], sort: [{ col: k(cGT), dir: 'desc' }], hidden: [cGC] } });
  ok(r.status === 200, 'lưu chế độ xem cá nhân');
  const V1 = r.data.id;
  r = await staff.post(`/api/tables/${T1}/views`, { name: 'Kanban', shared: true, config: { mode: 'kanban', group_col: cTT } });
  ok(r.status === 200, 'quản lý lưu chế độ xem dùng chung');
  const V2 = r.data.id;
  r = await hcth2.post(`/api/tables/${T1}/views`, { name: 'Chung', shared: true, config: {} });
  ok(r.status === 403, 'Biên tập không lưu chế độ xem dùng chung', r.status);
  r = await hcth2.get(`/api/tables/${T1}/views`);
  ok(r.data.some((v) => v.id === V2) && !r.data.some((v) => v.id === V1), 'người khác thấy chế độ xem dùng chung, không thấy của riêng tôi');
  r = await hcth2.put(`/api/tables/${T1}/views/${V1}`, { name: 'Sửa trộm' });
  ok(r.status === 404 || r.status === 403, 'không sửa chế độ xem của người khác', r.status);
  r = await staff.put(`/api/tables/${T1}/views/${V1}`, { name: 'Đang làm' });
  ok(r.status === 200, 'sửa chế độ xem');
  r = await staff.get(`/api/tables/${T1}/views`);
  ok(r.data.find((v) => v.id === V1).config.filters[0].col === k(cTT), 'cấu hình chế độ xem lưu đúng');
  r = await staff.del(`/api/tables/${T1}/views/${V1}`);
  ok(r.status === 200, 'xóa chế độ xem');

  section('Thùng rác');
  r = await hcth2.del(`/api/tables/${T1}/records/${R5}`);
  ok(r.status === 200, 'Biên tập chuyển bản ghi vào thùng rác');
  r = await staff.get(`/api/tables/${T1}/records?trash=1`);
  ok(r.data.total === 1 && r.data.records[0].id === R5, 'xem thùng rác');
  r = await staff.get(q({ size: 100 }));
  ok(!r.data.records.some((x) => x.id === R5), 'bản ghi đã xóa không hiện trong danh sách');
  r = await hcth2.post(`/api/tables/${T1}/records/${R5}/restore`);
  ok(r.status === 200, 'khôi phục bản ghi');
  r = await staff.post(`/api/tables/${T1}/records/bulk-delete`, { ids: [R5, R6] });
  ok(r.status === 200 && r.data.deleted === 2, 'xóa nhiều bản ghi', r.data);
  r = await hcth2.del(`/api/tables/${T1}/records/${R5}/purge`);
  ok(r.status === 403, 'Biên tập không xóa vĩnh viễn được', r.status);
  r = await staff.del(`/api/tables/${T1}/records/${R5}/purge`);
  ok(r.status === 200, 'quản lý xóa vĩnh viễn');
  r = await staff.post(`/api/tables/${T1}/trash/empty`);
  ok(r.status === 200 && r.data.purged === 1, 'dọn thùng rác', r.data);

  section('Xuất Excel');
  r = await staff.req('GET', `/api/tables/${T1}/export?format=xlsx`, undefined, { raw: true });
  const buf = Buffer.from(await r.arrayBuffer());
  ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')) && buf.slice(0, 2).toString() === 'PK', 'xuất tệp .xlsx thật', r.headers.get('content-type'));
  r = await staff.req('GET', `/api/tables/${T1}/export?filters=${encodeURIComponent(JSON.stringify([{ col: k(cTT), op: 'eq', value: 'Hoàn thành' }]))}`, undefined, { raw: true });
  const csv = await r.text();
  ok(r.status === 200 && csv.includes('Sài Gòn') && !csv.includes('Bình An'), 'xuất theo bộ lọc hiện tại (CSV)');
  r = await kh.get(`/api/tables/${T1}/export`);
  ok(r.status === 403, 'không xuất được bảng không có quyền', r.status);

  section('Nhập Excel, dán dữ liệu');
  const xbuf = buildXlsx([{ name: 'Nhà thầu', columns: [{ label: 'Tên nhà thầu', key: 'a' }, { label: 'MST', key: 'b', type: 'text' }, { label: 'Giá trị', key: 'c', type: 'number' }, { label: 'Ngày ký', key: 'd', type: 'date' }, { label: 'Trạng thái', key: 'e' }, { label: 'Phụ trách', key: 'f' }],
    rows: [
      { a: 'Công ty A', b: '0400000001', c: 120000000, d: '2026-03-01', e: 'Hoàn thành', f: USERS[0] },
      { a: 'Công ty B', b: '0400000002', c: 'không phải số', d: '2026-03-02', e: 'Hoàn thành', f: '' },
      { a: '', b: '0400000003', c: 1, d: '', e: '', f: '' },
      { a: 'Công ty D', b: '0400000004', c: 99, d: '2026-03-04', e: 'Mới', f: staff.user.full_name },
    ] }]);
  r = await staff.post(`/api/tables/${T1}/import/parse`, { file_b64: xbuf.toString('base64') });
  ok(r.status === 200 && r.data.sheets[0].rows.length === 5 && r.data.sheets[0].rows[0][0] === 'Tên nhà thầu', 'đọc tệp Excel (readXlsx)', r.data);
  const rows = r.data.sheets[0].rows.slice(1);
  r = await staff.post(`/api/tables/${T1}/import/parse`, { file_b64: Buffer.from('khong phai excel').toString('base64') });
  ok(r.status === 400, 'tệp không phải Excel bị từ chối', r.data);
  const mapping = [prim.id, cMST, cGT, cNgay, cTT, cCB];
  r = await staff.post(`/api/tables/${T1}/import`, { rows, mapping: [null, cMST], dry_run: true });
  ok(r.status === 400 && /Tên/.test(r.data.error), 'ánh xạ thiếu cột Tên bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/import`, { rows, mapping, dry_run: true });
  ok(r.status === 200 && r.data.valid === 1 && r.data.error_count === 3, 'xem trước: 1 dòng hợp lệ, 3 dòng lỗi (số sai, thiếu tên, lựa chọn mới)', r.data);
  r = await staff.post(`/api/tables/${T1}/import`, { rows, mapping, dry_run: true, add_choices: true });
  ok(r.status === 200 && r.data.valid === 2 && r.data.new_choices && Object.values(r.data.new_choices)[0][0] === 'Mới', 'quản lý cho phép thêm lựa chọn mới khi nhập', r.data);
  r = await staff.post(`/api/tables/${T1}/import`, { rows, mapping });
  ok(r.status === 400, 'nhập khi còn dòng lỗi mà không chọn bỏ qua bị từ chối', r.data);
  r = await staff.post(`/api/tables/${T1}/import`, { rows, mapping, skip_errors: true, add_choices: true, file_name: 'nha-thau.xlsx' });
  ok(r.status === 200 && r.data.created === 2 && r.data.skipped === 2, 'nhập, bỏ qua dòng lỗi', r.data);
  r = await staff.get(q({ filters: [{ col: k(prim.id), op: 'eq', value: 'cong ty d' }] }));
  ok(r.data.total === 1 && r.data.records[0].data[k(cCB)] === staff.user.id && r.data.records[0].data[k(cTT)] === 'Mới', 'nhập đọc người dùng theo họ tên, thêm lựa chọn', r.data.records[0] && r.data.records[0].data);
  const paste = 'Công ty Dán 1\t0500000001\t2.000.000\t15/06/2026\nCông ty Dán 2\t0500000002\t3,5\t16/06/2026';
  const prow = paste.split('\n').map((l) => l.split('\t'));
  r = await staff.post(`/api/tables/${T1}/import`, { rows: prow, mapping: [prim.id, cMST, cGT, cNgay], start_line: 1 });
  ok(r.status === 200 && r.data.created === 2, 'nhập dữ liệu dán từ Excel', r.data);
  r = await staff.get(q({ filters: [{ col: k(prim.id), op: 'eq', value: 'Công ty Dán 1' }] }));
  ok(r.data.records[0].data[k(cGT)] === 2000000, 'số dán "2.000.000" hiểu đúng', r.data.records[0] && r.data.records[0].data[k(cGT)]);
  r = await mgr.post(`/api/tables/${T1}/import`, { rows: prow, mapping: [prim.id, cMST] });
  ok(r.status === 200, 'Biên tập (qua phòng) nhập được dữ liệu');
  r = await kh.post(`/api/tables/${T1}/import`, { rows: prow, mapping: [prim.id, cMST] });
  ok(r.status === 403, 'không có quyền thì không nhập được', r.status);
  r = await staff.post(`/api/tables/${T1}/import`, { rows: new Array(2001).fill(['x', '1']), mapping: [prim.id, cMST] });
  ok(r.status === 400, 'quá 2.000 dòng mỗi lần gửi bị từ chối', r.data);

  section('Đổi kiểu cột, đổi tên lựa chọn');
  const cKV = (await addCol({ name: 'Khu vực', type: 'text' })).data.id;
  await staff.put(`/api/tables/${T1}/records/${R1}`, { data: { [k(cKV)]: 'Khu phố 1' } });
  await staff.put(`/api/tables/${T1}/records/${ids[1]}`, { data: { [k(cKV)]: 'Khu phố 2' } });
  r = await staff.put(`/api/tables/${T1}/columns/${cKV}`, { type: 'select' });
  ok(r.status === 200, 'đổi cột văn bản sang chọn một', r.data);
  r = await staff.get(`/api/tables/${T1}`);
  const kvc = r.data.columns.find((c) => c.id === cKV);
  ok(kvc.type === 'select' && kvc.options.choices.length === 2, 'tự tạo danh sách lựa chọn từ dữ liệu cũ', kvc.options);
  r = await staff.put(`/api/tables/${T1}/columns/${cKV}`, { options: { choices: [{ label: 'Khu phố Một', old: 'Khu phố 1' }] } });
  ok(r.status === 200, 'đổi tên một lựa chọn, bỏ một lựa chọn');
  r = await staff.get(`/api/tables/${T1}/records/${R1}`);
  const r2 = await staff.get(`/api/tables/${T1}/records/${ids[1]}`);
  ok(r.data.data[k(cKV)] === 'Khu phố Một' && r2.data.data[k(cKV)] === undefined, 'dữ liệu cập nhật theo lựa chọn mới', [r.data.data[k(cKV)], r2.data.data[k(cKV)]]);
  r = await staff.put(`/api/tables/${T1}/columns/${cLV}`, { type: 'formula' });
  ok(r.status === 400, 'không đổi kiểu sang công thức', r.data);
  r = await staff.put(`/api/tables/${T1}/columns/${cSL}`, { type: 'text' });
  ok(r.status === 400 && /công thức/.test(r.data.error), 'không đổi kiểu cột đang được công thức dùng', r.data);

  section('Giới hạn 100 cột, 40.000 dòng');
  r = await staff.post('/api/tables', { name: 'Bảng giới hạn' });
  const T3 = r.data.id;
  let lastOk = 0; let lastStatus = 0;
  for (let i = 1; i <= 100; i++) { const x = await staff.post(`/api/tables/${T3}/columns`, { name: `Cột ${i}`, type: 'text' }); if (x.status === 200) lastOk = i; else { lastStatus = x.status; break; } }
  ok(lastOk === 99 && lastStatus === 400, 'tối đa 100 cột (99 cột thêm + cột Tên)', { lastOk, lastStatus });
  if (DB_PATH) {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA busy_timeout = 10000');
    const st = db.prepare("INSERT INTO tbl_records (table_id, seq, data, sdata, search_text, label, source, created_at, updated_at) VALUES (?, ?, '{}', ?, ?, ?, 'test', datetime('now'), datetime('now'))");
    const p3 = (await staff.get(`/api/tables/${T3}`)).data.columns[0];
    db.exec('BEGIN');
    for (let i = 1; i <= 40000; i++) st.run(T3, i, JSON.stringify({ [k(p3.id)]: `dong ${i}` }), `dong ${i}`, `Dòng ${i}`);
    db.exec('COMMIT');
    db.close();
    r = await staff.post(`/api/tables/${T3}/records`, { data: { [k(p3.id)]: 'Dòng 40001' } });
    ok(r.status === 400 && /40\.000/.test(r.data.error), 'tối đa 40.000 bản ghi', r.data);
    let t0 = Date.now();
    r = await staff.get(`/api/tables/${T3}/records?q=dong 39999&size=5`);
    ok(r.status === 200 && r.data.total >= 1, `tìm trong bảng 40.000 dòng (${Date.now() - t0} ms)`, r.status);
    t0 = Date.now();
    r = await staff.get(`/api/tables/${T3}/records?sort=${encodeURIComponent(JSON.stringify([{ col: k(p3.id), dir: 'asc' }]))}&size=50`);
    ok(r.status === 200 && r.data.total === 40000, `sắp xếp bảng 40.000 dòng (${Date.now() - t0} ms)`, r.status);
    r = await staff.del(`/api/tables/${T3}`);
    ok(r.status === 200, 'xóa bảng thử giới hạn');
  }

  section('Biểu mẫu công khai');
  r = await mgr.post('/api/tables', { name: 'Góp ý của người dân' });
  const TF = r.data.id;
  const primF = (await mgr.get(`/api/tables/${TF}`)).data.columns[0];
  const fEmail = (await addCol({ name: 'Thư điện tử', type: 'text' }, mgr, TF)).data.id;
  const fND = (await addCol({ name: 'Nội dung góp ý', type: 'longtext', required: true }, mgr, TF)).data.id;
  const fLV = (await addCol({ name: 'Lĩnh vực', type: 'select', options: { choices: ['Xây dựng', 'Môi trường', 'Khác'] } }, mgr, TF)).data.id;
  const fNgay = (await addCol({ name: 'Ngày phát hiện', type: 'date' }, mgr, TF)).data.id;
  const fTep = (await addCol({ name: 'Tệp kèm theo', type: 'file' }, mgr, TF)).data.id;
  const fUser = (await addCol({ name: 'Cán bộ xử lý', type: 'user' }, mgr, TF)).data.id;
  r = await staff.post(`/api/tables/${T1}/forms`, { name: 'Thử', fields: [{ col_id: prim.id }, { col_id: cMST }] });
  ok(r.status === 403, 'nhân viên chưa có quyền tables.public_forms không tạo được biểu mẫu', r.status);
  r = await mgr.post(`/api/tables/${TF}/forms`, { name: 'Phiếu góp ý', fields: [{ col_id: primF.id, label: 'Họ và tên' }] });
  ok(r.status === 400 && /bắt buộc/.test(r.data.error), 'biểu mẫu thiếu cột bắt buộc của bảng bị từ chối', r.data);
  r = await mgr.post(`/api/tables/${TF}/forms`, { name: 'Phiếu góp ý', fields: [{ col_id: primF.id }, { col_id: fUser }, { col_id: fND }] });
  ok(r.status === 400, 'không đưa cột Người dùng vào biểu mẫu công khai', r.data);
  r = await mgr.post(`/api/tables/${TF}/forms`, {
    name: 'Phiếu góp ý về công trình', intro: 'Mời người dân góp ý.', thanks: 'Cảm ơn ông/bà đã góp ý.',
    fields: [{ col_id: primF.id, label: 'Họ và tên', required: true }, { col_id: fEmail, label: 'Thư điện tử' }, { col_id: fND, required: true }, { col_id: fLV }, { col_id: fNgay }, { col_id: fTep }],
  });
  ok(r.status === 200 && r.data.form.token.length >= 30, 'tạo biểu mẫu, có mã bí mật', r.data);
  const form = r.data.form; const FID = form.id;
  const P = `/api/public/tables/forms/${form.token}`;
  r = await anon.get(P);
  ok(r.status === 404, 'toàn hệ thống đang TẮT: biểu mẫu không truy cập được', r.status);
  // Yêu cầu có header Authorization được cổng Rust chuyển xuống Node: dùng để xem Node có thấy giá trị vừa ghi.
  const node = async () => (await fetch(E.BASE + '/api/tables/settings', { headers: { Cookie: admin.cookie, Authorization: 'Basic node' } })).json();
  await node(); // Node đọc trước để nạp bộ nhớ đệm
  r = await admin.put('/api/tables/settings', { public_rate_ip: 7, 'tables.form_secret': 'khoa-la' });
  E.knownIssue(r.status === 400, 'bản Node lờ khóa ngoài danh sách thay vì từ chối', r.status);
  r = await admin.put('/api/tables/settings', { public_rate_ip: 101 });
  ok(r.status === 400, 'số lần gửi vượt 100: 400', r.status);
  r = await admin.put('/api/tables/settings', { public_rate_form_day: 9 });
  ok(r.status === 400, 'số phản hồi mỗi ngày dưới 10: 400', r.status);
  r = await admin.put('/api/tables/settings', { public_rate_form_day: '600' });
  ok(r.status === 200 && r.data.public_forms_enabled === false, 'ghi một khoá, công tắc giữ nguyên', r.data);
  ok((await node()).public_rate_form_day === 600, 'Node thấy ngay giá trị mới');
  await admin.put('/api/tables/settings', { public_rate_form_day: 500 });
  r = await staff.put('/api/tables/settings', { public_forms_enabled: true });
  ok(r.status === 403, 'nhân viên không bật được chức năng', r.status);
  r = await admin.put('/api/tables/settings', { public_forms_enabled: true, public_rate_ip: 100 });
  ok(r.status === 200 && r.data.public_forms_enabled === true, 'quản trị bật biểu mẫu công khai');
  r = await admin.get('/api/tables/settings');
  ok(r.status === 200 && r.data.secure === false, 'cấu hình báo máy chủ chưa chạy HTTPS', r.data);
  r = await anon.get(P);
  ok(r.status === 200 && r.data.fields.length === 6 && r.data.fields[0].label === 'Họ và tên' && r.data.sig, 'lấy cấu hình biểu mẫu (không cần đăng nhập)', r.data);
  ok(!JSON.stringify(r.data).includes('Bình An') && !JSON.stringify(r.data).includes('owner'), 'cấu hình biểu mẫu không lộ dữ liệu bảng');
  const cfg = r.data;
  r = await anon.get('/api/public/tables/forms/khongtontaikhongtontai1234');
  ok(r.status === 404, 'mã sai: 404', r.status);
  r = await anon.get('/api/public/tables/forms/abc');
  ok(r.status === 404, 'mã sai định dạng: 404', r.status);
  const mk = (vals, files = []) => {
    const f = new FormData();
    for (const [a, b] of Object.entries(vals)) f.append(a, b);
    for (const [name, blob, fname] of files) f.append(name, blob, fname);
    return f;
  };
  const base = { _ts: String(cfg.ts), _sig: cfg.sig, [`f${primF.id}`]: 'Nguyễn Văn Dân', [`f${fND}`]: 'Đề nghị kiểm tra tiến độ công trình đường ABC' };
  r = await anon.req('POST', P, undefined, { form: mk(base), noXrw: true });
  ok(r.status === 403, 'thiếu X-Requested-With: chặn (CSRF)', r.status);
  r = await anon.req('POST', P, undefined, { form: mk(base) });
  ok(r.status === 400 && /nhanh/.test(r.data.error), 'gửi quá nhanh sau khi mở biểu mẫu bị chặn (chống bot)', r.data);
  await sleep(2700);
  r = await anon.req('POST', P, undefined, { form: mk({ ...base, _sig: 'x'.repeat(32) }) });
  ok(r.status === 400 && /Phiên/.test(r.data.error), 'chữ ký thời điểm giả bị chặn', r.data);
  const before = (await mgr.get(`/api/tables/${TF}/records`)).data.total;
  r = await anon.req('POST', P, undefined, { form: mk({ ...base, website: 'http://spam.example' }) });
  const afterHp = (await mgr.get(`/api/tables/${TF}/records`)).data.total;
  ok(r.status === 200 && r.data.ok && afterHp === before, 'điền ô bẫy: trả thành công giả, không lưu', { status: r.status, before, afterHp });
  r = await anon.req('POST', P, undefined, { form: mk({ _ts: String(cfg.ts), _sig: cfg.sig, [`f${primF.id}`]: 'Thiếu nội dung' }) });
  ok(r.status === 400 && /Nội dung góp ý/.test(r.data.error), 'thiếu trường bắt buộc', r.data);
  r = await anon.req('POST', P, undefined, { form: mk({ ...base, [`f${fLV}`]: 'Không có trong danh sách' }) });
  ok(r.status === 400, 'lựa chọn ngoài danh sách bị từ chối', r.data);
  r = await anon.req('POST', P, undefined, { form: mk({ ...base, [`f${fUser}`]: '1', [`f${fNgay}`]: '2026-12-01', [`f${fLV}`]: 'Xây dựng', [`f${primF.id}`]: '<script>alert(1)</script>Nguyễn Văn Dân' }) });
  ok(r.status === 200 && r.data.ok && /Cảm ơn ông\/bà/.test(r.data.thanks) && r.data.code, 'gửi phản hồi hợp lệ, nhận lời cảm ơn và mã tiếp nhận', r.data);
  let recs = (await mgr.get(`/api/tables/${TF}/records`)).data.records;
  const pr = recs[0];
  ok(pr.source === 'form' && pr.data[`c${fUser}`] === undefined && pr.created_by === null, 'bản ghi từ biểu mẫu: nguồn "form", bỏ qua trường không thuộc biểu mẫu', pr);
  ok(pr.label === '<script>alert(1)</script>Nguyễn Văn Dân', 'mã độc lưu dạng văn bản (giao diện thoát ký tự khi hiển thị)');
  r = await mgr.get('/api/notifications');
  const nl = Array.isArray(r.data) ? r.data : (r.data.items || r.data.rows || r.data.notifications || []);
  ok(nl.some((n) => n.type === 'tables.form' && /Phiếu góp ý/.test(n.title)), 'người quản lý bảng nhận thông báo', nl.slice(0, 2));
  const pdf = new Blob([Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1000, 65)])], { type: 'application/pdf' });
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, pdf, 'ban-ve.pdf']]) });
  ok(r.status === 200, 'gửi kèm tệp PDF hợp lệ', r.data);
  recs = (await mgr.get(`/api/tables/${TF}/records`)).data.records;
  const fr = recs[0].files && recs[0].files[`c${fTep}`];
  ok(fr && fr[0] && fr[0].original_name === 'ban-ve.pdf', 'tệp gắn vào bản ghi', recs[0].files);
  if (fr && fr[0]) {
    r = await mgr.get(`/api/files/${fr[0].id}`); ok(r.status === 200, 'người quản lý tải được tệp người dân gửi');
    r = await kh.get(`/api/files/${fr[0].id}`); ok(r.status === 403, 'người ngoài không tải được tệp', r.status);
  }
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['MZ....']), 'virus.exe']]) });
  ok(r.status === 400 && /đuôi/.test(r.data.error), 'chặn tệp .exe', r.data);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['MZ\x90\x00 day la chuong trinh']), 'hoa-don.pdf']]) });
  ok(r.status === 400, 'chặn tệp chạy được đội lốt .pdf', r.data);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['<html><script>alert(1)</script>']), 'trang.html']]) });
  ok(r.status === 400, 'chặn tệp .html', r.data);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['%PDF']), 'a.php.pdf']]) });
  ok(r.status === 400, 'chặn tên tệp kép có đuôi nguy hiểm', r.data);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['<svg onload=alert(1)>']), 'anh.svg']]) });
  ok(r.status === 400, 'chặn tệp .svg', r.data);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, new Blob(['khong phai anh']), 'anh.jpg']]) });
  ok(r.status === 400, 'ảnh giả (không đúng nội dung) bị chặn', r.data);
  const big = new Blob([Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 10, 65)])]);
  r = await anon.req('POST', P, undefined, { form: mk(base, [[`f${fTep}`, big, 'lon.pdf']]) });
  ok(r.status === 413, 'tệp quá 5 MB bị chặn', r.status);
  r = await anon.req('POST', P, undefined, { form: mk(base, [['f99999', pdf, 'x.pdf']]) });
  ok(r.status === 400, 'tệp gửi vào trường không thuộc biểu mẫu bị chặn', r.data);
  r = await anon.req('POST', P, undefined, { form: mk({ ...base, [`f${fND}`]: 'x'.repeat(40000) }) });
  ok(r.status === 400, 'trường quá dài bị chặn (giới hạn kích thước)', r.data);
  await admin.put('/api/tables/settings', { public_rate_ip: 1 });
  r = await anon.req('POST', P, undefined, { form: mk(base) });
  ok(r.status === 429, 'vượt giới hạn tần suất theo IP: 429', r.status);
  r = await anon.get(P);
  ok(r.status === 200, 'xem biểu mẫu vẫn được khi bị giới hạn gửi');
  await admin.put('/api/tables/settings', { public_rate_ip: 100 });
  r = await mgr.put(`/api/tables/${TF}/forms/${FID}`, { enabled: false });
  ok(r.status === 200, 'đóng biểu mẫu');
  r = await anon.get(P);
  ok(r.status === 404, 'biểu mẫu đã đóng: 404', r.status);
  await mgr.put(`/api/tables/${TF}/forms/${FID}`, { enabled: true });
  r = await mgr.post(`/api/tables/${TF}/forms/${FID}/token`);
  ok(r.status === 200 && r.data.form.token !== form.token, 'đổi đường dẫn bí mật');
  const P2 = `/api/public/tables/forms/${r.data.form.token}`;
  r = await anon.get(P);
  ok(r.status === 404, 'đường dẫn cũ hết hiệu lực', r.status);
  r = await anon.get(P2);
  ok(r.status === 200, 'đường dẫn mới hoạt động');
  r = await anon.get(`/form.html?f=${form.token}`);
  ok(r.status === 200 && /public-form\.js/.test(r.data) && !/<script>[^<]/.test(r.data), 'trang /form.html phục vụ tĩnh, không có script nội tuyến', r.status);
  const csp = (await anon.req('GET', '/form.html', undefined, { raw: true })).headers.get('content-security-policy');
  ok(/script-src 'self'/.test(csp || ''), 'trang biểu mẫu có CSP script-src self', csp);
  await admin.put('/api/tables/settings', { public_forms_enabled: false });
  r = await anon.get(P2);
  ok(r.status === 404, 'quản trị tắt lại: mọi biểu mẫu ngừng nhận', r.status);
  r = await mgr.get('/api/tables/meta');
  ok(r.data.public_forms_enabled === false, 'meta phản ánh trạng thái tắt');
  await admin.put('/api/tables/settings', { public_forms_enabled: true });

  section('Sửa, xóa bảng, tìm kiếm toàn cục');
  r = await hcth2.put(`/api/tables/${T1}`, { name: 'Đổi tên trộm' });
  ok(r.status === 403, 'Biên tập không sửa thông tin bảng', r.status);
  r = await staff.put(`/api/tables/${T1}`, { name: 'Danh sách nhà thầu năm 2026', owner_id: 999999 });
  ok(r.status === 400, 'người quản lý không hợp lệ bị từ chối', r.data);
  r = await staff.put(`/api/tables/${T1}`, { name: 'Danh sách nhà thầu năm 2026' });
  ok(r.status === 200, 'đổi tên bảng');
  r = await staff.get('/api/search?q=binh an');
  ok(r.status === 200 && JSON.stringify(r.data).includes('Bình An'), 'tìm kiếm toàn cục thấy bản ghi bảng dữ liệu', r.status);
  r = await kh.get('/api/search?q=binh an');
  ok(!JSON.stringify(r.data).includes('Xây dựng Bình An'), 'tìm kiếm toàn cục không lộ bản ghi không có quyền');
  r = await kh.del(`/api/tables/${TK}`);
  ok(r.status === 200, 'xóa bảng');
  r = await kh.get(`/api/tables/${TK}`);
  ok(r.status === 404, 'bảng đã xóa không truy cập được', r.status);
  // ============= Dòng 627 — CHẾ ĐỘ XEM LỊCH THEO KHOẢNG NGÀY =============
  // Chỉ cổng Rust. Dò bằng chính tuyến lịch; mã khác 404/501 ⇒ phép dò hỏng, báo lỗi.
  {
    const thu = await staff.get(`/api/tables/${T1}/calendar?from=2026-01-01&to=2026-12-31&date_col=${k(cNgay)}`);
    const coLich = thu.status === 200 && Array.isArray(thu.data.records);
    if (!coLich) {
      ok([404, 501].includes(thu.status), 'không phải cổng Rust: bỏ qua phần lịch theo khoảng — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
    } else {
      section('Chế độ xem lịch theo khoảng ngày (dòng 627)');
      // Cột ngày kết thúc để thử khoảng trải dài.
      let r = await staff.post(`/api/tables/${T1}/columns`, { name: 'Ngày hết hạn', type: 'date' });
      ok(r.status === 200, 'thêm cột ngày kết thúc', r.data);
      const cHet = r.data.id;
      // Một bản ghi TRẢI DÀI qua ranh giới tháng: 25/01 → 05/02.
      r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: `Trải dài ${Date.now() % 100000}`, [k(cMST)]: '0312345678', [k(cNgay)]: '25/01/2027', [k(cHet)]: '05/02/2027' } });
      ok(r.status === 200, 'tạo bản ghi trải dài qua hai tháng', r.data);
      const rTrai = r.data.id;
      // Một bản ghi chỉ một ngày, nằm ngoài khoảng sẽ hỏi.
      r = await staff.post(`/api/tables/${T1}/records`, { data: { [k(prim.id)]: `Ngoài khoảng ${Date.now() % 100000}`, [k(cMST)]: '0312345678', [k(cNgay)]: '20/06/2027' } });
      const rNgoai = r.data.id;

      // Hỏi riêng THÁNG 2: bản ghi bắt đầu từ 25/01 vẫn phải có mặt — đây chính là chỗ trước đây mất.
      r = await staff.get(`/api/tables/${T1}/calendar?from=2027-02-01&to=2027-02-28&date_col=${k(cNgay)}&end_col=${k(cHet)}`);
      ok(r.status === 200, 'hỏi lịch theo khoảng', r.data);
      let ids = (r.data.records || []).map((x) => x.id);
      ok(ids.includes(rTrai), 'việc trải dài từ tháng trước VẪN hiện trong tháng này', ids);
      ok(!ids.includes(rNgoai), 'việc ngoài khoảng thì không hiện', ids);
      // Bỏ cột kết thúc đi thì đúng là việc một ngày ⇒ tháng 2 không còn thấy nó nữa.
      r = await staff.get(`/api/tables/${T1}/calendar?from=2027-02-01&to=2027-02-28&date_col=${k(cNgay)}`);
      ids = (r.data.records || []).map((x) => x.id);
      ok(!ids.includes(rTrai), 'không khai cột kết thúc thì coi như việc một ngày', ids);
      // Khoảng chứa đúng ngày bắt đầu thì thấy.
      r = await staff.get(`/api/tables/${T1}/calendar?from=2027-01-01&to=2027-01-31&date_col=${k(cNgay)}&end_col=${k(cHet)}`);
      ok((r.data.records || []).some((x) => x.id === rTrai), 'tháng bắt đầu cũng thấy việc trải dài', r.data.total);

      // Tham số phải đúng dạng, và cột phải là cột ngày.
      ok((await staff.get(`/api/tables/${T1}/calendar?from=2027-02-01&date_col=${k(cNgay)}`)).status === 400, 'thiếu một đầu khoảng: 400');
      ok((await staff.get(`/api/tables/${T1}/calendar?from=hom-qua&to=2027-02-28&date_col=${k(cNgay)}`)).status === 400, 'ngày sai dạng: 400');
      ok((await staff.get(`/api/tables/${T1}/calendar?from=2027-02-28&to=2027-02-01&date_col=${k(cNgay)}`)).status === 400, 'khoảng ngược: 400');
      ok((await staff.get(`/api/tables/${T1}/calendar?from=2027-02-01&to=2027-02-28&date_col=${k(cGT)}`)).status === 400, 'cột không phải kiểu ngày: 400');
      ok((await staff.get(`/api/tables/${T1}/calendar?from=2027-02-01&to=2027-02-28`)).status === 400, 'không chỉ ra cột ngày nào: 400');
      // Người ngoài bảng không hỏi được.
      ok([403, 404].includes((await kh.get(`/api/tables/${T1}/calendar?from=2027-02-01&to=2027-02-28&date_col=${k(cNgay)}`)).status), 'người ngoài bảng không hỏi được lịch');

      await staff.del(`/api/tables/${T1}/records/${rTrai}`);
      await staff.del(`/api/tables/${T1}/records/${rNgoai}`);
    }
  }

  // ============= Dòng 541 — CHIA SẺ CHẾ ĐỘ XEM CHỈ ĐỌC, THU HẸP QUYỀN DỮ LIỆU =============
  // Chỉ cổng Rust. Dò bằng CHÍNH tuyến chia sẻ; mã khác 404/501 ⇒ phép dò hỏng, báo lỗi.
  {
    const thu = await staff.get('/api/tables/shared');
    const coChiaSe = thu.status === 200 && Array.isArray(thu.data.items);
    if (!coChiaSe) {
      ok([404, 501].includes(thu.status), 'không phải cổng Rust: bỏ qua phần chia sẻ chế độ xem — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
    } else {
      section('Chia sẻ chế độ xem chỉ đọc (dòng 541)');
      // `kh` (phụ trách KHTC) KHÔNG có vai trò gì ở bảng T1 — đó mới là điểm của tính năng này.
      let r = await kh.get(`/api/tables/${T1}/records`);
      ok(r.status === 403 || r.status === 404, 'người ngoài không vào được bảng khi chưa chia sẻ', r.status);

      // Chế độ xem RIÊNG thì không chia sẻ được.
      r = await staff.post(`/api/tables/${T1}/views`, { name: 'Riêng để thử', config: { mode: 'grid', cols: [k(cTT)] } });
      const vRieng = r.data.id;
      r = await staff.post(`/api/tables/${T1}/views/${vRieng}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 30 });
      ok(r.status === 403, 'chế độ xem riêng không chia sẻ được', r.data);

      // Chế độ xem dùng chung KHÔNG chọn cột ⇒ từ chối, vì chia sẻ lúc ấy là chia sẻ cả bảng.
      r = await staff.post(`/api/tables/${T1}/views`, { name: 'Chung không cột', shared: true, config: { mode: 'grid' } });
      const vTrong = r.data.id;
      r = await staff.post(`/api/tables/${T1}/views/${vTrong}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 30 });
      ok(r.status === 400 && /chọn cột/.test(r.data.error || ''), 'chế độ xem chưa chọn cột thì không chia sẻ được', r.data);

      // Chế độ xem dùng chung, CHỌN ĐÚNG hai cột, có bộ lọc.
      r = await staff.post(`/api/tables/${T1}/views`, {
        name: 'Gửi phòng KHTC', shared: true,
        config: { mode: 'grid', cols: [k(cTT), k(cGT)], filters: [{ col: k(cTT), op: 'eq', value: 'Đang thực hiện' }] },
      });
      ok(r.status === 200, 'lưu chế độ xem dùng chung để chia sẻ', r.data);
      const vChia = r.data.id;

      // Chỉ NGƯỜI QUẢN LÝ BẢNG mới chia sẻ được.
      r = await hcth2.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 30 });
      ok(r.status === 403, 'người không quản lý bảng thì không chia sẻ được', r.status);
      // Hạn BẮT BUỘC và có trần.
      r = await staff.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 9999 });
      ok(r.status === 400, 'thời hạn quá trần bị từ chối', r.data);
      r = await staff.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'user', ref_id: 99999999, ngay: 30 });
      ok(r.status === 400, 'người nhận không tồn tại', r.data);
      r = await staff.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'cong-khai', ref_id: 1, ngay: 30 });
      ok(r.status === 400, 'không có kiểu người nhận nào khác ngoài người dùng / phòng ban', r.data);

      r = await staff.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 30, note: 'Đối chiếu quý I' });
      ok(r.status === 200 && r.data.expires_at, 'chia sẻ cho phụ trách KHTC', r.data);
      r = await staff.post(`/api/tables/${T1}/views/${vChia}/shares`, { kind: 'user', ref_id: kh.user.id, ngay: 30 });
      ok(r.status === 400, 'không chia sẻ trùng cho cùng một người', r.data);

      // --- người nhận đọc được, và CHỈ ĐÚNG phần được cho ---
      r = await kh.get('/api/tables/shared');
      ok(r.status === 200 && r.data.items.some((x) => x.view_id === vChia), 'người nhận thấy chế độ xem được chia sẻ cho mình', r.data.items);
      r = await kh.get(`/api/tables/shared/${vChia}`);
      ok(r.status === 200 && r.data.chi_doc === true, 'siêu dữ liệu chế độ xem được chia sẻ, đánh dấu chỉ đọc', r.data);
      const cotThay = (r.data.cols || []).map((c) => c.id);
      ok(cotThay.length === 2 && cotThay.includes(cTT) && cotThay.includes(cGT), 'CHỈ thấy đúng các cột chế độ xem chọn', cotThay);
      r = await kh.get(`/api/tables/shared/${vChia}/records`);
      ok(r.status === 200 && r.data.chi_doc === true, 'người nhận đọc được dữ liệu', r.status);
      const ds = r.data.records || [];
      ok(ds.length > 0, 'có dòng để xem', r.data.total);
      // Bộ lọc của chế độ xem BẮT BUỘC áp: không dòng nào ngoài "Đang thực hiện".
      ok(ds.every((x) => x.data[k(cTT)] === 'Đang thực hiện'), 'bộ lọc của chế độ xem được áp, không lọt dòng khác', ds.map((x) => x.data[k(cTT)]));
      // Và KHÔNG lọt cột nào ngoài hai cột đã chọn.
      const coCotLa = ds.some((x) => Object.keys(x.data || {}).some((key) => key !== k(cTT) && key !== k(cGT)));
      ok(!coCotLa, 'không lọt cột nào ngoài các cột được chia sẻ', ds[0] && Object.keys(ds[0].data));
      // Người nhận KHÔNG tự nới được: gửi bộ lọc riêng cũng không đổi phạm vi.
      r = await kh.get(`/api/tables/shared/${vChia}/records?filters=${encodeURIComponent(JSON.stringify([]))}&trash=1`);
      ok(r.status === 200 && (r.data.records || []).every((x) => x.data[k(cTT)] === 'Đang thực hiện'), 'người nhận không nới được phạm vi bằng tham số', r.data.total);
      // Và vẫn KHÔNG vào được bảng bằng đường chính.
      r = await kh.get(`/api/tables/${T1}/records`);
      ok(r.status === 403 || r.status === 404, 'chia sẻ chế độ xem KHÔNG mở quyền vào cả bảng', r.status);
      r = await kh.get(`/api/tables/${T1}`);
      ok(r.status === 403 || r.status === 404, 'chia sẻ chế độ xem KHÔNG mở quyền xem cấu trúc bảng', r.status);
      // Chỉ đọc: không có đường ghi nào.
      r = await kh.post(`/api/tables/${T1}/records`, { data: {} });
      ok(r.status === 403 || r.status === 404, 'người nhận không ghi được', r.status);

      // Người KHÔNG được chia sẻ thì không mở được.
      r = await hcth2.get(`/api/tables/shared/${vChia}`);
      ok(r.status === 404, 'người không được chia sẻ thì không mở được chế độ xem đó', r.status);

      // --- thu hồi ---
      r = await staff.get(`/api/tables/${T1}/views/${vChia}/shares`);
      ok(r.status === 200 && r.data.items.length === 1 && r.data.items[0].con_hieu_luc === true, 'danh sách người được chia sẻ', r.data.items);
      const sid = r.data.items[0].id;
      r = await hcth2.del(`/api/tables/${T1}/views/${vChia}/shares/${sid}`);
      ok(r.status === 403, 'người không quản lý bảng thì không thu hồi được', r.status);
      r = await staff.del(`/api/tables/${T1}/views/${vChia}/shares/${sid}`);
      ok(r.status === 200, 'thu hồi chia sẻ', r.data);
      r = await kh.get(`/api/tables/shared/${vChia}/records`);
      ok(r.status === 404, 'thu hồi xong là hết đọc được ngay', r.status);
      r = await staff.del(`/api/tables/${T1}/views/${vChia}/shares/${sid}`);
      ok(r.status === 404, 'thu hồi lần nữa thì không còn gì để thu hồi', r.status);
    }
  }

  console.log(JSON.stringify({ T1, T2, TF, prim: prim.id }));
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
