// Kiểm thử API module Hồ sơ nhân sự + Hội nhập (đợt 3) — chạy qua tests/contract/run.mjs (máy chủ: BASE).
// Phần kiểm thử trong tiến trình (dịch vụ, hook bàn giao) nằm ở inproc.mjs; mã hồ sơ cần cho phần đó ghi vào
// <DATA_DIR>/hrm-contract-state.json (chỉ khi có DATA_DIR).
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const E = require('../lib/env.cjs');
const { createZip, readZip } = require(E.repoPath('server/lib/zip.js'));
const { docxText } = require(E.repoPath('server/lib/docx-template.js'));
const { buildXlsx, readXlsx } = require(E.repoPath('server/lib/xlsx.js'));

const BASE = E.BASE;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOff = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const TODAY = dayOff(0);
const dmy = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

let pass = 0; let fail = 0; const failures = [];
function ok(name, cond, detail) { if (cond) pass++; else { fail++; failures.push(`${name}${detail !== undefined ? ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}` : ''}`); } }

/**
 * Người thử theo vai trò (không gắn tên đăng nhập): hr/hr2 = nhân sự vai trò hr; mgr = phụ trách HCTH; director = Giám đốc;
 * staff, staff3, staff4, staff5 = nhân viên HCTH thứ 1..4; staff2 = nhân viên HCTH thứ 5 (thay "nhân viên phòng khác"
 * của kịch bản gốc — bộ seed tối thiểu không có nhân viên thường ở phòng khác).
 */
async function pickUsers() {
  const P = await E.personas();
  const U = { hr: P.hr, hr2: P.hr2, mgr: P.mgr, director: P.director, admin: P.admin, staff: P.staff, staff3: P.staff2, staff4: P.staff3, staff5: P.staff4, staff2: P.staff5 };
  for (const [k, v] of Object.entries(U)) if (!v) throw new Error(`Thiếu người thử vai trò ${k}`);
  return U;
}
async function loadDepts() {
  const a = await login('admin');
  const r = await a.get('/directory/departments');
  if (r.status !== 200) throw new Error(`Không đọc được phòng ban: ${r.status}`);
  return r.data.map((d) => ({ id: d.id, name: d.name, code: d.code, parent_id: d.parent_id }));
}

// ---------------------------------------------------------------- HTTP
async function login(username) {
  const post = (password) => fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify({ username, password }) });
  const tries = username === 'admin' ? [E.env.ADMIN_PW, E.env.TEST_PW] : [E.env.DEFAULT_PW, E.env.TEST_PW];
  let r; let body; let used;
  for (const pw of tries) { r = await post(pw); body = await r.json().catch(() => ({})); used = pw; if (r.ok) break; }
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; ');
  if (!r.ok || !cookie) throw new Error(`Đăng nhập ${username} lỗi: ${r.status} ${JSON.stringify(body)}`);
  const c = client(cookie);
  if ((body.user || body).must_change_password && used !== E.env.TEST_PW) {
    const x = await c.post('/auth/change-password', { old_password: used, new_password: E.env.TEST_PW });
    if (x.status !== 200) throw new Error(`Đổi mật khẩu ${username} lỗi: ${JSON.stringify(x.data)}`);
  }
  return c;
}
function client(cookie) {
  const call = async (method, url, body, { raw = false } = {}) => {
    const headers = { Cookie: cookie, 'X-Requested-With': 'qtdh' };
    let b;
    if (body instanceof FormData) b = body; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const r = await fetch(`${BASE}/api${url}`, { method, headers, body: b });
    if (raw) return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data };
  };
  return {
    get: (u, q) => call('GET', q ? `${u}?${new URLSearchParams(q)}` : u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b || {}), del: (u, b) => call('DELETE', u, b),
    raw: (u) => call('GET', u, undefined, { raw: true }),
    upload: async (files, extra = {}) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(extra)) fd.append(k, String(v));
      for (const f of files) fd.append('files', new Blob([f.data]), f.name);
      return call('POST', '/files', fd);
    },
  };
}
const st = (r, code) => r && r.status === code;

// ---------------------------------------------------------------- Mẫu Word thử
function makeDocx() {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
    ${p('HỢP ĐỒNG LÀM VIỆC số {{so_quyet_dinh}}')}
    <w:p><w:r><w:t>Họ tên: {{ho_</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>ten}}</w:t></w:r></w:p>
    ${p('Mã: {{ma_nv}}, sinh ngày {{ngay_sinh}}, CCCD {{cccd}}, phòng {{phong}}, vị trí {{vi_tri}}')}
    ${p('Hệ số mới {{he_so_moi}}, hiệu lực {{ngay_hieu_luc}}, biến lạ {{khong_co}}')}
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{#nguoi_phu_thuoc}}{{stt}}</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>{{ho_ten}} – {{quan_he}}{{/nguoi_phu_thuoc}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    ${p('Ngày {{ngay}} tháng {{thang}} năm {{nam}}')}
  </w:body></w:document>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}

// ---------------------------------------------------------------- Kịch bản
async function run(U, depts) {
  const C = {};
  for (const k of ['hr', 'hr2', 'mgr', 'director', 'admin', 'staff', 'staff2', 'staff3', 'staff4']) C[k] = await login(U[k].username);
  const { hr, hr2, mgr, director, admin, staff, staff2, staff3, staff4 } = C;
  ok('đăng nhập đủ vai trò', Object.keys(C).length === 9);
  const roots = depts.filter((d) => !d.parent_id);
  const HCTH = depts.find((d) => d.code === 'HCTH');
  const TEAM = depts.find((d) => d.parent_id);
  const OTHER = roots.find((d) => d.code === 'KHTC') || roots.find((d) => d.id !== HCTH.id);
  let r;

  // ---------- A. Hồ sơ cơ bản, phạm vi xem
  r = await hr.get('/hrm/people'); ok('A1 HR xem danh sách', st(r, 200) && r.data.length > 5, r.status);
  ok('A2 danh sách không có trường nhạy cảm', r.data.every((x) => !('id_number' in x)));
  r = await staff.get('/hrm/people'); ok('A3 nhân viên chỉ thấy mình', st(r, 200) && r.data.length === 1 && r.data[0].id === U.staff.id, r.data.length);
  r = await staff.get(`/hrm/people/${U.staff2.id}`); ok('A4 nhân viên không xem hồ sơ người khác', st(r, 403), r.status);
  r = await mgr.get(`/hrm/people/${U.staff.id}`); ok('A5 trưởng phòng xem hồ sơ trong phòng', st(r, 200) && !('id_number' in r.data.profile) && r.data.perm.family === false, r.status);
  r = await staff.get(`/hrm/people/${U.staff.id}`); ok('A6 chính chủ xem hồ sơ có policy', st(r, 200) && r.data.policy && r.data.perm.sensitive === true);

  // ---------- B. Vị trí việc làm
  r = await staff.get('/hrm/positions'); ok('B1 mọi người xem danh mục vị trí', st(r, 200) && r.data.rows.length >= 17, r.data.rows && r.data.rows.length);
  r = await staff.post('/hrm/positions', { code: 'X1', name: 'x', group_kind: 'support' }); ok('B2 nhân viên không thêm vị trí', st(r, 403), r.status);
  r = await hr.post('/hrm/positions', { code: 't-kt01', name: 'Kế toán thử', group_kind: 'professional', description: 'Mô tả', competency: 'Năng lực', rank_title: 'Kế toán viên', rank_grade: 'III' });
  ok('B3 HR thêm vị trí', st(r, 200) && r.data.id, r.data); const JP = r.data.id;
  r = await hr.post('/hrm/positions', { code: 'T-KT01', name: 'Trùng', group_kind: 'professional' }); ok('B4 trùng mã', st(r, 400), r.status);
  r = await hr.post('/hrm/positions', { code: 'T-X', name: 'Sai nhóm', group_kind: 'abc' }); ok('B5 sai nhóm', st(r, 400), r.status);
  r = await hr.put(`/hrm/positions/${JP}/quotas`, { quotas: [{ department_id: TEAM.id, quota: 1 }] }); ok('B6 định biên phòng không hợp lệ (tổ)', st(r, 400), r.status);
  r = await hr.put(`/hrm/positions/${JP}/quotas`, { quotas: [{ department_id: HCTH.id, quota: 3 }, { department_id: OTHER.id, quota: 1 }] }); ok('B7 lưu định biên', st(r, 200), r.data);
  r = await hr.post(`/hrm/positions/${JP}/assign`, { user_ids: [U.staff.id, U.staff2.id] }); ok('B8 gán vị trí', st(r, 200) && r.data.assigned === 2, r.data);
  r = await hr.get('/hrm/positions'); const jp = r.data.rows.find((x) => x.id === JP);
  ok('B9 số hiện có tự đếm', jp && jp.current_total === 2 && jp.quota_total === 4, jp);
  r = await hr.get('/hrm/positions/report'); ok('B10 báo cáo định biên', st(r, 200) && r.data.rows.some((x) => x.position_id === JP && x.department_id === HCTH.id && x.diff === x.current - 3), r.data.rows && r.data.rows.filter((x) => x.position_id === JP));
  r = await hr.raw('/hrm/positions/report?format=xlsx'); ok('B11 xuất Excel định biên', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK' && readXlsx(r.buf).length === 2);
  r = await hr.raw('/hrm/positions/export?format=xlsx'); ok('B12 xuất danh mục', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');
  r = await hr.get(`/hrm/positions/${JP}`); ok('B13 chi tiết vị trí có người', st(r, 200) && r.data.people.length === 2);
  r = await hr.del(`/hrm/positions/${JP}`); ok('B14 không xóa vị trí đang dùng', st(r, 400), r.status);
  r = await hr.get(`/hrm/people/${U.staff.id}`); ok('B15 giữ trường chữ cũ + liên kết', r.data.profile.job_position === 'Kế toán thử' && r.data.profile.job_position_id === JP);
  r = await hr.put(`/hrm/positions/${JP}`, { active: 0 }); ok('B16 vô hiệu hóa', st(r, 200));
  r = await staff.get('/hrm/positions'); ok('B17 vị trí vô hiệu không hiện', !r.data.rows.some((x) => x.id === JP));
  r = await hr.get('/hrm/positions', { all: '1' }); ok('B18 HR xem cả vị trí vô hiệu', r.data.rows.some((x) => x.id === JP && !x.active));
  await hr.put(`/hrm/positions/${JP}`, { active: 1 });
  r = await hr.post('/hrm/positions', { code: 'T-DEL', name: 'Xóa được', group_kind: 'support' }); r = await hr.del(`/hrm/positions/${r.data.id}`); ok('B19 xóa vị trí chưa dùng', st(r, 200));

  // ---------- C. Trường tùy chỉnh
  r = await staff.post('/hrm/custom-fields', { label: 'x', field_type: 'text' }); ok('C1 nhân viên không định nghĩa trường', st(r, 403));
  const cf = {};
  r = await hr.post('/hrm/custom-fields', { label: 'Biển số xe', field_type: 'text', group_name: 'Thông tin bổ sung' }); cf.text = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Nhóm máu', field_type: 'select' }); ok('C2 kiểu chọn thiếu lựa chọn', st(r, 400));
  r = await hr.post('/hrm/custom-fields', { label: 'Nhóm máu', field_type: 'select', options: ['A', 'B', 'O', 'AB'], required: 1 }); cf.sel = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Kỹ năng', field_type: 'multiselect', options: ['AutoCAD', 'Dự toán', 'GIS'] }); cf.multi = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Có chứng chỉ an toàn lao động', field_type: 'bool' }); cf.bool = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Ngày khám sức khỏe', field_type: 'date' }); cf.date = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Số hộ chiếu cũ', field_type: 'text', sensitive: 1 }); cf.sens = r.data.id;
  r = await hr.post('/hrm/custom-fields', { label: 'Sai kiểu', field_type: 'xyz' }); ok('C3 sai kiểu', st(r, 400));
  ok('C4 tạo đủ 6 trường', Object.values(cf).every(Boolean), cf);
  r = await hr.put(`/hrm/people/${U.staff.id}`, { custom: { [cf.text]: '59A-12345', [cf.sel]: 'O', [cf.multi]: ['AutoCAD', 'GIS'], [cf.bool]: 1, [cf.date]: '2026-06-01', [cf.sens]: 'B1234567' } });
  ok('C5 HR ghi giá trị trường tùy chỉnh', st(r, 200) && r.data.changed.length === 6, r.data);
  r = await hr.put(`/hrm/people/${U.staff.id}`, { custom: { [cf.sel]: 'Z' } }); ok('C6 giá trị ngoài danh sách', st(r, 400));
  r = await hr.put(`/hrm/people/${U.staff.id}`, { custom: { [cf.multi]: ['Lạ'] } }); ok('C7 nhiều chọn ngoài danh sách', st(r, 400));
  r = await hr.put(`/hrm/people/${U.staff2.id}`, { custom: { [cf.sel]: '' }, check_required: true }); ok('C8 trường bắt buộc', st(r, 400), r.data);
  r = await staff.get(`/hrm/people/${U.staff.id}`); ok('C9 chính chủ thấy trường nhạy cảm', r.data.custom.some((f) => f.id === cf.sens && f.value === 'B1234567'));
  r = await mgr.get(`/hrm/people/${U.staff.id}`); ok('C10 trưởng phòng không thấy trường nhạy cảm', !r.data.custom.some((f) => f.id === cf.sens) && r.data.custom.some((f) => f.id === cf.text));
  r = await admin.get(`/hrm/people/${U.staff.id}`); ok('C11 quản trị * không thấy trường nhạy cảm, CCCD', st(r, 200) && !r.data.custom.some((f) => f.id === cf.sens) && !('id_number' in r.data.profile), r.status);
  r = await hr.get('/hrm/people', { cf: cf.sel, cfv: 'O' }); ok('C12 lọc theo trường chọn', r.data.length === 1 && r.data[0].id === U.staff.id, r.data.length);
  r = await hr.get('/hrm/people', { cf: cf.multi, cfv: 'GIS' }); ok('C13 lọc trường nhiều chọn', r.data.some((x) => x.id === U.staff.id) && r.data.length === 1);
  r = await mgr.get('/hrm/people', { cf: cf.sens, cfv: 'B1234567' }); ok('C14 trưởng phòng không lọc được bằng trường nhạy cảm', r.data.length > 1, r.data.length);
  r = await hr.raw('/hrm/export?format=xlsx'); let hdr = readXlsx(r.buf)[0].rows[0];
  ok('C15 xuất trích ngang (HR) có trường tùy chỉnh + nhạy cảm', hdr.includes('Biển số xe') && hdr.includes('Số hộ chiếu cũ') && hdr.includes('Số CCCD'), hdr.slice(-10));
  r = await director.raw('/hrm/export?format=xlsx'); hdr = readXlsx(r.buf)[0].rows[0];
  ok('C16 xuất trích ngang (Giám đốc) không có nhạy cảm', hdr.includes('Biển số xe') && !hdr.includes('Số hộ chiếu cũ') && !hdr.includes('Số CCCD'));
  r = await admin.raw('/hrm/export?format=xlsx'); hdr = readXlsx(r.buf)[0].rows[0]; ok('C17 quản trị * xuất không có CCCD', !hdr.includes('Số CCCD'));
  r = await hr.raw('/hrm/export'); ok('C18 xuất CSV (tương thích)', r.status === 200 && r.buf.slice(0, 3).toString('hex') === 'efbbbf');
  const rowsX = readXlsx((await hr.raw('/hrm/export?format=xlsx')).buf)[0].rows; ok('C19 STT tăng đúng trong Excel', rowsX[1][0] === '1' || rowsX[1][0] === 1, rowsX[1][0]);

  // ---------- D. Quy định tự cập nhật, đề xuất cập nhật
  r = await staff.get('/hrm/edit-policy'); ok('D1 xem quy định', st(r, 200) && r.data.items.length > 30);
  r = await staff.put('/hrm/edit-policy', { hometown: 'direct' }); ok('D2 nhân viên không sửa quy định', st(r, 403));
  r = await hr.put('/hrm/edit-policy', { ethnicity: 'approval', hometown: 'direct', [`cf_${cf.text}`]: 'direct', salary_coef: 'direct' });
  ok('D3 lưu quy định; nhóm lương không sửa thẳng', st(r, 200) && r.data.policy.ethnicity === 'approval' && r.data.policy.salary_coef === 'approval' && r.data.policy[`cf_${cf.text}`] === 'direct', r.data.policy && r.data.policy.salary_coef);
  r = await hr.put('/hrm/edit-policy', { hometown: 'sai' }); ok('D4 giá trị quy định sai', st(r, 400));
  r = await staff.put(`/hrm/people/${U.staff.id}`, { hometown: 'Bình Quới', ethnicity: 'Kinh', id_number: '079000000001', custom: { [cf.text]: '59B-99999' } });
  ok('D5 tự cập nhật: sửa thẳng + gửi duyệt', st(r, 200) && r.data.changed.includes('Quê quán') && r.data.changed.includes('Biển số xe') && r.data.pending.includes('Số CCCD') && r.data.pending.includes('Dân tộc') && r.data.request_id, r.data);
  const CR1 = r.data.request_id;
  r = await staff.put(`/hrm/people/${U.staff.id}`, { staff_type: 'hdld' }); ok('D6 trường không được tự sửa', st(r, 403), r.status);
  r = await staff.get('/hrm/changes'); ok('D7 nhân viên xem đề xuất của mình', st(r, 200) && r.data.rows.some((x) => x.id === CR1) && r.data.can_review === false);
  r = await staff2.get(`/hrm/changes/${CR1}`); ok('D8 người khác không xem đề xuất', st(r, 403), r.status);
  r = await admin.get(`/hrm/changes/${CR1}`); ok('D9 quản trị * thấy đề xuất nhưng che CCCD', st(r, 200) && r.data.lines.find((l) => l.key === 'id_number').after === '***' && r.data.payload === null, r.data.lines);
  r = await admin.post(`/hrm/changes/${CR1}/approve`, {}); ok('D10 quản trị * không duyệt được', st(r, 403));
  r = await hr.get(`/hrm/changes/${CR1}`); ok('D11 HR thấy giá trị', r.data.lines.find((l) => l.key === 'id_number').after === '079000000001' && r.data.can.decide);
  r = await hr.post(`/hrm/changes/${CR1}/reject`, {}); ok('D12 từ chối cần lý do', st(r, 400));
  r = await hr.post(`/hrm/changes/${CR1}/approve`, { note: 'Đúng' }); ok('D13 duyệt', st(r, 200), r.data);
  r = await staff.get(`/hrm/people/${U.staff.id}`); ok('D14 hồ sơ cập nhật sau duyệt', r.data.profile.id_number === '079000000001' && r.data.profile.ethnicity === 'Kinh' && r.data.profile.hometown === 'Bình Quới');
  r = await hr.post(`/hrm/changes/${CR1}/approve`, {}); ok('D15 không duyệt lại', st(r, 400));
  r = await staff.put(`/hrm/people/${U.staff.id}`, { major: 'Kế toán' }); const CR2 = r.data.request_id; ok('D16 tạo đề xuất trình độ', !!CR2);
  r = await staff.post(`/hrm/changes/${CR2}/cancel`, {}); ok('D17 tự hủy đề xuất', st(r, 200));
  r = await staff.post(`/hrm/changes/${CR2}/cancel`, {}); ok('D18 không hủy lại', st(r, 400));
  r = await staff.put(`/hrm/people/${U.staff.id}`, { major: 'Xây dựng dân dụng' }); const CR3 = r.data.request_id;
  r = await staff2.put(`/hrm/people/${U.staff2.id}`, { education_level: 'Đại học' }); const CR4 = r.data.request_id;
  r = await hr.post('/hrm/changes/bulk', { ids: [CR3, CR4], action: 'reject' }); ok('D19 từ chối hàng loạt cần lý do', st(r, 400));
  r = await hr.post('/hrm/changes/bulk', { ids: [CR3, CR4, 999999], action: 'approve' }); ok('D20 duyệt hàng loạt', st(r, 200) && r.data.done === 2 && r.data.failed === 1, r.data);
  r = await staff2.put(`/hrm/people/${U.staff2.id}`, { id_number: '079000000001' });
  ok('D21 nhân viên khai CCCD trùng: báo chung, không lộ tên', st(r, 409) && !String(r.data.error).includes(U.staff.full_name), r.data);
  r = await hr.get('/hrm/changes', { status: 'approved' }); ok('D22 lọc đã duyệt', r.data.total >= 3, r.data.total);
  r = await hr.raw('/hrm/changes?format=xlsx&status=approved'); ok('D23 xuất Excel đề xuất', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');
  r = await staff.post(`/hrm/changes/${CR3}/approve`, {}); ok('D24 nhân viên không duyệt', st(r, 403));

  // ---------- E. Trùng CCCD, BHXH; nhập Excel
  r = await hr.put(`/hrm/people/${U.staff2.id}`, { id_number: '0790 0000 0001' }); ok('E1 HR nhập CCCD trùng (có khoảng trắng): nêu tên', st(r, 409) && String(r.data.error).includes(U.staff.full_name), r.data);
  r = await hr.put(`/hrm/people/${U.staff3.id}`, { social_insurance_no: '7912345678', id_number: '079000000004' }); ok('E2 ghi BHXH người sắp nghỉ', st(r, 200), r.data);
  r = await staff.post('/hrm/import', { file_id: 1 }); ok('E3 nhân viên không nhập Excel', st(r, 403));
  r = await hr.raw('/hrm/import/template'); ok('E4 tải mẫu nhập', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');
  const xbuf = buildXlsx([{ name: 'S', columns: [{ label: 'Mã nhân sự' }, { label: 'Số CCCD', type: 'text' }, { label: 'Mã số BHXH', type: 'text' }, { label: 'Dân tộc' }, { label: 'Ngày sinh' }, { label: 'Cột lạ' }, { label: 'Mã vị trí việc làm' }],
    rows: [[U.staff2.username, '079000000001', '', 'Kinh', '', '', ''], [U.staff4.username, '079000000002', '', 'Tày', '01/02/1995', 'x', 'T-KT01'], ['khong-ton-tai', '1', '', '', '', '', ''],
      [U.hr2.username, '079000000003', '', 'Kinh', '', '', ''], [U.mgr.username, '079000000003', '', '', '', '', '']] }]);
  r = await hr.upload([{ name: 'nhap.xlsx', data: xbuf }]); const XF = r.data[0].id;
  r = await hr.post('/hrm/import', { file_id: XF, dry_run: true });
  ok('E5 kiểm tra nhập: trùng hồ sơ, trùng trong tệp, mã sai', st(r, 200) && r.data.total === 5 && r.data.valid === 2 && r.data.unknown_columns.includes('Cột lạ'), r.data);
  ok('E6 lỗi trùng nêu rõ', r.data.rows[0].errors.join().includes(U.staff.full_name) && r.data.rows[4].errors.join().includes('trùng với dòng khác'), r.data.rows.map((x) => x.errors));
  r = await hr.post('/hrm/import', { file_id: XF, dry_run: false }); ok('E7 ghi nhập', st(r, 200) && r.data.applied === 2, r.data);
  r = await hr.get(`/hrm/people/${U.staff4.id}`); ok('E8 dữ liệu nhập đúng (ngày, vị trí)', r.data.user.birth_date === '1995-02-01' && r.data.profile.ethnicity === 'Tày' && r.data.profile.job_position_id === JP, [r.data.user.birth_date, r.data.profile.job_position_id]);

  // ---------- F. Giấy tờ
  r = await staff.get('/hrm/doc-types'); const types = r.data; const T = (c) => types.find((x) => x.code === c);
  ok('F1 có loại Chứng chỉ hành nghề hoạt động xây dựng', T('CCHN') && T('CCHN').name === 'Chứng chỉ hành nghề hoạt động xây dựng' && T('CCHN').has_expiry === 1);
  r = await staff.post('/hrm/doc-types', { code: 'X', name: 'x' }); ok('F2 nhân viên không thêm loại', st(r, 403));
  r = await hr.post('/hrm/doc-types', { code: 'test1', name: 'Giấy tờ thử', has_expiry: 1, remind_days: 15 }); ok('F3 HR thêm loại', st(r, 200)); const TT = r.data.id;
  r = await hr.post('/hrm/doc-types', { code: 'TEST1', name: 'Trùng' }); ok('F4 trùng mã loại', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/documents`, { type_id: T('CCHN').id, doc_no: 'CCHN-001', issue_date: dayOff(-1000), issue_place: 'Sở Xây dựng', expiry_date: dayOff(10) }); ok('F5 thêm CCHN', st(r, 200)); const D1 = r.data.id;
  r = await hr.post(`/hrm/people/${U.staff.id}/documents`, { type_id: T('CCHN').id }); ok('F6 loại có hạn thiếu ngày hết hạn', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/documents`, { type_id: TT, issue_date: dayOff(5), expiry_date: dayOff(1) }); ok('F7 hết hạn trước ngày cấp', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/documents`, { type_id: T('SYLL').id, hidden_from_self: 1 }); const D2 = r.data.id;
  r = await hr.post(`/hrm/people/${U.staff.id}/documents`, { type_id: TT, expiry_date: dayOff(-3) }); const D3 = r.data.id;
  r = await staff.get(`/hrm/people/${U.staff.id}/documents`); ok('F8 nhân viên không thấy giấy tờ ẩn', r.data.rows.some((x) => x.id === D1) && !r.data.rows.some((x) => x.id === D2));
  r = await hr.get(`/hrm/people/${U.staff.id}/documents`); ok('F9 HR thấy cả giấy tờ ẩn', r.data.rows.some((x) => x.id === D2) && r.data.rows.find((x) => x.id === D1).status === 'expiring');
  r = await mgr.get(`/hrm/people/${U.staff.id}/documents`); ok('F10 trưởng phòng không xem giấy tờ', st(r, 403));
  r = await admin.get(`/hrm/people/${U.staff.id}/documents`); ok('F11 quản trị * không xem giấy tờ', st(r, 403));
  r = await staff.get(`/hrm/documents/${D2}`); ok('F12 nhân viên không mở giấy tờ ẩn', st(r, 404));
  r = await staff.upload([{ name: 'gksk.pdf', data: Buffer.from('%PDF-1.4 thu') }]); const GF = r.data[0].id;
  r = await staff.post(`/hrm/people/${U.staff.id}/documents`, { type_id: T('GKSK').id, issue_date: dayOff(-10), expiry_date: dayOff(200), file_ids: [GF] }); ok('F13 nhân viên bổ sung giấy tờ → đề xuất', st(r, 200) && r.data.request_id, r.data); const CRD = r.data.request_id;
  r = await hr.get(`/hrm/changes/${CRD}`); ok('F14 đề xuất có tệp', r.data.files.length === 1);
  r = await hr.post(`/hrm/changes/${CRD}/approve`, {}); ok('F15 duyệt giấy tờ', st(r, 200) && r.data.result_id, r.data);
  r = await staff.get(`/hrm/documents/${r.data.result_id}`); ok('F16 tệp chuyển sang giấy tờ', st(r, 200) && r.data.files.length === 1, r.data);
  r = await staff.get('/hrm/documents'); ok('F17 nhân viên không xem trang tổng hợp', st(r, 403));
  r = await hr.get('/hrm/documents', { status: 'expiring' }); ok('F18 lọc sắp hết hạn', r.data.rows.some((x) => x.id === D1) && r.data.counts.expiring >= 1 && r.data.counts.expired >= 1, r.data.counts);
  r = await hr.get('/hrm/documents', { status: 'expired' }); ok('F19 lọc đã hết hạn', r.data.rows.some((x) => x.id === D3));
  r = await hr.raw('/hrm/documents?format=xlsx&status=expiring'); ok('F20 xuất Excel giấy tờ', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');
  r = await hr.post('/hrm/documents/reminders/run', {}); ok('F21 nhắc giấy tờ', st(r, 200) && r.data.sent >= 2, r.data);
  r = await hr.post('/hrm/documents/reminders/run', {}); ok('F22 không nhắc trùng', r.data.sent === 0, r.data);
  r = await staff.get('/notifications', { limit: 50 }); const nl = r.data.rows || r.data.items || r.data;
  const dn = (Array.isArray(nl) ? nl : []).filter((n) => String(n.title).includes('Giấy tờ của bạn'));
  ok('F23 chính chủ nhận nhắc, không lộ số hiệu', dn.length >= 1 && dn.every((n) => !String(n.body || '').includes('CCHN-001') && !String(n.title).includes('CCHN-001')), dn.map((n) => n.title));
  r = await staff.put(`/hrm/documents/${D1}`, { issue_place: 'Bộ Xây dựng' }); ok('F24 nhân viên sửa giấy tờ → đề xuất', st(r, 200) && r.data.request_id);
  r = await staff.del(`/hrm/documents/${D1}`); ok('F25 nhân viên không xóa giấy tờ', st(r, 403));
  r = await hr.put(`/hrm/documents/${D1}`, { issue_place: 'Sở Xây dựng TP.HCM' }); ok('F26 HR sửa giấy tờ', st(r, 200));
  const bl = [`${U.staff.username}_CCHN.pdf`, `${U.staff.username}_CCCD_1.jpg`, `${U.staff.username}_CCCD_2.jpg`, 'khongco_CCCD.pdf', 'sai.pdf', `${U.staff2.username}_XYZ.pdf`];
  r = await hr.upload(bl.map((n) => ({ name: n, data: Buffer.from(`noi dung ${n}`) }))); const bids = r.data.map((f) => f.id);
  r = await staff.post('/hrm/documents/bulk', { file_ids: bids, dry_run: true }); ok('F27 nhân viên không tải hàng loạt', st(r, 403));
  r = await hr.post('/hrm/documents/bulk', { file_ids: bids, dry_run: true }); ok('F28 nhận diện tên tệp', st(r, 200) && r.data.matched === 3 && r.data.failed === 3, r.data);
  r = await hr.post('/hrm/documents/bulk', { file_ids: bids }); ok('F29 lưu hàng loạt, gộp cùng loại', st(r, 200) && r.data.created.length === 2 && r.data.created.find((x) => x.files === 2), r.data.created);
  r = await hr.post('/hrm/documents/bulk', { file_ids: bids, dry_run: true }); ok('F30 tệp đã gắn không dùng lại', r.data.matched === 0);
  r = await hr.del(`/hrm/doc-types/${T('CCHN').id}`); ok('F31 không xóa loại đang dùng', st(r, 400));

  // ---------- G. Người phụ thuộc
  r = await staff.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'Nguyễn Con A', relation: 'Con', dob: '2015-05-01', id_number: '079000000005', is_tax_dependent: 1, from_date: '2026-01-01' });
  ok('G1 nhân viên khai → đề xuất', st(r, 200) && r.data.request_id && !r.data.id, r.data); const CRP = r.data.request_id;
  r = await hr.post(`/hrm/changes/${CRP}/approve`, {}); ok('G2 duyệt người phụ thuộc', st(r, 200) && r.data.result_id); const DEP1 = r.data.result_id;
  r = await hr.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'Trần Mẹ B', relation: 'Mẹ đẻ', dob: '1960-01-01', tax_code: '8001234567', is_tax_dependent: 1, from_date: '2026-03-01' }); ok('G3 HR thêm trực tiếp', st(r, 200) && r.data.id); const DEP2 = r.data.id;
  r = await hr.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'X', relation: 'Con', is_tax_dependent: 1 }); ok('G4 giảm trừ thiếu từ ngày', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'X', relation: 'Con', is_tax_dependent: 1, from_date: '2026-05-01', to_date: '2026-01-01' }); ok('G5 đến ngày trước từ ngày', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'X', relation: 'Con', dob: dayOff(30) }); ok('G6 ngày sinh tương lai', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/dependents`, { relation: 'Con' }); ok('G7 thiếu họ tên', st(r, 400));
  r = await mgr.get(`/hrm/people/${U.staff.id}/dependents`); ok('G8 trưởng phòng không xem gia đình', st(r, 403));
  r = await admin.get(`/hrm/people/${U.staff.id}/dependents`); ok('G9 quản trị * không xem gia đình', st(r, 403));
  r = await staff2.get(`/hrm/people/${U.staff.id}/dependents`); ok('G10 người khác không xem', st(r, 403));
  r = await staff.get(`/hrm/people/${U.staff.id}/dependents`); ok('G11 chính chủ xem có số định danh', r.data.rows.length === 2 && r.data.rows.find((x) => x.id === DEP1).id_number === '079000000005' && r.data.rows.find((x) => x.id === DEP1).active);
  r = await staff.put(`/hrm/dependents/${DEP1}`, { note: 'Đang học' }); ok('G12 nhân viên sửa → đề xuất', st(r, 200) && r.data.request_id);
  r = await staff.del(`/hrm/dependents/${DEP2}`); ok('G13 nhân viên xóa → đề xuất', st(r, 200) && r.data.request_id); const CRDEL = r.data.request_id;
  r = await staff2.post(`/hrm/people/${U.staff.id}/dependents`, { full_name: 'X', relation: 'Con' }); ok('G14 không khai thay người khác', st(r, 403));
  r = await hr.put(`/hrm/dependents/${DEP1}`, { tax_code: '8009999999' }); ok('G15 HR sửa', st(r, 200));
  r = await hr.get(`/hrm/changes/${CRDEL}`); ok('G16 đề xuất xóa hiện dòng cũ', r.data.lines.some((l) => l.key === 'full_name' && l.before === 'Trần Mẹ B'));
  r = await hr.raw('/hrm/dependents/export?format=xlsx'); let xs = readXlsx(r.buf)[0];
  ok('G17 xuất mẫu 07/ĐK-NPT-TNCN', r.status === 200 && xs.rows[0].includes('Mã số thuế của người nộp thuế') && xs.rows[0].includes('Thời gian tính giảm trừ: Từ tháng') && xs.rows[0].length === 17, xs.rows[0]);
  ok('G18 dòng có người phụ thuộc, tháng giảm trừ', xs.rows.some((row) => row.includes('Nguyễn Con A') && row.includes('01/2026') && row.includes('Việt Nam')), xs.rows.slice(1, 4));
  r = await director.get('/hrm/dependents/export'); ok('G19 Giám đốc không xuất', st(r, 403));
  r = await admin.get('/hrm/dependents/export'); ok('G20 quản trị * không xuất', st(r, 403));
  r = await hr.post(`/hrm/changes/${CRDEL}/approve`, {}); ok('G21 duyệt xóa', st(r, 200));
  r = await hr.get(`/hrm/people/${U.staff.id}/dependents`); ok('G22 đã xóa mềm', r.data.rows.length === 1);

  // ---------- H. Quyết định nhân sự
  r = await hr.get('/hrm/decisions/meta'); ok('H1 danh mục loại quyết định', st(r, 200) && Object.keys(r.data.kinds).length === 12, Object.keys(r.data.kinds || {}));
  r = await staff.post('/hrm/decisions', { user_id: U.staff.id, kind: 'khen_thuong', effective_date: TODAY, changes: { reward_form: 'x' } }); ok('H2 nhân viên không lập', st(r, 403));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'bo_nhiem', decision_no: '01/QĐ-BQLDA', effective_date: dayOff(1), changes: { title: 'Phó Trưởng phòng thử', job_position_id: JP } });
  ok('H3 lập bổ nhiệm hiệu lực ngày mai: chờ', st(r, 200) && r.data.applied === false, r.data); const DEC_T = r.data.id;
  r = await hr.get('/hrm/decisions', { status: 'pending' }); ok('H4 danh sách chờ hiệu lực', r.data.rows.some((x) => x.id === DEC_T) && r.data.counts.pending >= 1);
  r = await hr.post(`/hrm/decisions/${DEC_T}/apply`, {}); ok('H5 chưa đến ngày không áp dụng', st(r, 400));
  r = await hr.put(`/hrm/decisions/${DEC_T}`, { decision_no: '01b/QĐ-BQLDA' }); ok('H6 sửa quyết định chờ', st(r, 200), r.data);
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'nang_luong', effective_date: TODAY, changes: {} }); ok('H7 nâng lương thiếu bậc/hệ số', st(r, 400));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'nang_luong', decision_no: '02/QĐ-BQLDA', signed_date: dayOff(-2), effective_date: TODAY, changes: { rank_title: 'Chuyên viên', rank_code: '01.003', salary_step: 3, salary_coef: 3.0 } });
  ok('H8 nâng lương hiệu lực hôm nay: áp dụng ngay', st(r, 200) && r.data.applied && r.data.log.includes('ghi diễn biến lương'), r.data); const DEC_NL = r.data.id;
  r = await hr.get(`/hrm/people/${U.staff.id}`);
  ok('H9 hồ sơ, diễn biến lương cập nhật', r.data.profile.salary_coef === 3 && r.data.profile.salary_step === 3 && r.data.profile.step_date === TODAY && r.data.salary.some((s) => s.decision_id === DEC_NL), [r.data.profile.salary_coef, r.data.profile.step_date]);
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'tnvk', effective_date: TODAY, changes: {} }); ok('H10 TNVK thiếu %', st(r, 400));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'tnvk', effective_date: TODAY, changes: { seniority_pct: 5 } }); ok('H11 TNVK áp dụng', st(r, 200) && r.data.applied);
  r = await hr.get(`/hrm/people/${U.staff.id}`); ok('H12 % TNVK vào hồ sơ, giữ ngày hưởng bậc', r.data.profile.seniority_pct === 5 && r.data.profile.step_date === TODAY && r.data.salary.some((s) => s.kind === 'tnvk'));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'khen_thuong', effective_date: TODAY, changes: {} }); ok('H13 khen thưởng thiếu hình thức', st(r, 400));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'khen_thuong', decision_no: '03/QĐ', effective_date: TODAY, changes: { reward_form: 'Giấy khen', reward_reason: 'Hoàn thành xuất sắc' } }); ok('H14 khen thưởng', st(r, 200) && r.data.applied);
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'ky_luat', effective_date: TODAY, changes: { reward_form: 'Khiển trách', raise_delay_months: 6 } }); ok('H15 kỷ luật kéo dài nâng lương', st(r, 200));
  r = await hr.get(`/hrm/people/${U.staff.id}`); ok('H16 khen thưởng, kỷ luật ghi nhận', r.data.rewards.length >= 2 && r.data.profile.raise_delay_months === 6);
  r = await hr.post('/hrm/decisions', { user_id: U.staff2.id, kind: 'dieu_dong', decision_no: '04/QĐ', effective_date: TODAY, changes: { department_id: HCTH.id, title: 'Chuyên viên điều động' } });
  ok('H17 điều động áp dụng', st(r, 200) && r.data.applied);
  r = await hr.get(`/hrm/people/${U.staff2.id}`); ok('H18 điều động: phòng, chức vụ, quá trình công tác', r.data.user.department_id === HCTH.id && r.data.user.title === 'Chuyên viên điều động' && r.data.work.some((w) => w.decision_no === '04/QĐ' && !w.to_date));
  r = await hr.post('/hrm/decisions', { user_id: U.staff2.id, kind: 'thai_san', effective_date: dayOff(-1) }); ok('H19 thai sản thiếu ngày trở lại', st(r, 400));
  r = await hr.post('/hrm/decisions', { user_id: U.staff2.id, kind: 'thai_san', effective_date: dayOff(-1), end_date: dayOff(170) }); ok('H20 thai sản áp dụng', st(r, 200) && r.data.applied);
  r = await hr.get(`/hrm/people/${U.staff2.id}`); ok('H21 tình trạng đang tạm nghỉ', r.data.profile.work_status === 'leave' && r.data.active_leave && r.data.active_leave.kind === 'thai_san');
  r = await hr.post('/hrm/decisions', { user_id: U.staff3.id, kind: 'thoi_viec', decision_no: '05/QĐ', effective_date: dayOff(-1), changes: {} }); ok('H22 thôi việc', st(r, 200) && r.data.applied);
  r = await hr.get(`/hrm/people/${U.staff3.id}`); ok('H23 đã thôi việc, có ngày, lý do', r.data.profile.work_status === 'resigned' && r.data.profile.left_at === dayOff(-1) && r.data.leave_reason);
  r = await hr.post('/hrm/decisions', { user_id: U.staff4.id, kind: 'bo_nhiem', effective_date: TODAY, apply_now: false, changes: { position_allowance: 0.2, job_position_id: JP } }); const DEC_RUN = r.data.id;
  ok('H24 lưu không áp dụng ngay', st(r, 200) && r.data.applied === false);
  r = await hr.post('/hrm/decisions/run', {}); ok('H25 tác vụ áp dụng đến hạn', st(r, 200) && r.data.applied >= 1, r.data);
  r = await hr.get(`/hrm/decisions/${DEC_RUN}`); ok('H26 đã áp dụng', r.data.status === 'applied');
  r = await hr.post(`/hrm/decisions/${DEC_T}/cancel`, {}); ok('H27 hủy cần lý do', st(r, 400));
  r = await hr.post(`/hrm/decisions/${DEC_T}/cancel`, { reason: 'Thay đổi phương án' }); ok('H28 hủy quyết định chờ', st(r, 200));
  r = await hr.post(`/hrm/decisions/${DEC_T}/apply`, {}); ok('H29 không áp dụng quyết định đã hủy', st(r, 400));
  r = await hr.del(`/hrm/decisions/${DEC_NL}`); ok('H30 không xóa quyết định đã áp dụng', st(r, 400));
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'xyz', effective_date: TODAY }); ok('H31 loại sai', st(r, 400));
  r = await staff.get('/hrm/decisions'); ok('H32 nhân viên chỉ thấy quyết định của mình', st(r, 200) && r.data.rows.length > 0 && r.data.rows.every((x) => x.user_id === U.staff.id));
  r = await director.get('/hrm/decisions', { status: 'applied' }); ok('H33 Giám đốc xem', st(r, 200) && r.data.rows.length >= 5);
  r = await hr.raw('/hrm/decisions?format=xlsx'); ok('H34 xuất Excel quyết định', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');
  r = await hr.upload([{ name: 'qd.pdf', data: Buffer.from('%PDF qd') }]);
  r = await hr.post('/hrm/decisions', { user_id: U.staff.id, kind: 'khen_thuong', effective_date: dayOff(5), changes: { reward_form: 'Bằng khen' }, file_ids: [r.data[0].id] });
  r = await hr.get(`/hrm/decisions/${r.data.id}`); ok('H35 quyết định kèm tệp', r.data.files.length === 1);
  r = await hr.get(`/hrm/people/${U.staff.id}/decisions`); ok('H36 quyết định theo người', r.data.length >= 6);

  // ---------- E (tiếp). Trùng với người đã nghỉ
  r = await hr.put(`/hrm/people/${U.staff2.id}`, { social_insurance_no: '79-1234-5678' }); ok('E9 trùng BHXH với người đã nghỉ việc', st(r, 409) && String(r.data.error).includes('đã nghỉ việc'), r.data);

  // ---------- I. Tạm nghỉ
  r = await staff.post(`/hrm/people/${U.staff.id}/leaves`, { kind: 'khong_luong', start_date: dayOff(30), expected_end: dayOff(60) }); ok('I1 nhân viên không ghi tạm nghỉ', st(r, 403));
  r = await hr.post(`/hrm/people/${U.staff.id}/leaves`, { kind: 'khong_luong', start_date: dayOff(30), expected_end: dayOff(60) }); ok('I2 ghi tạm nghỉ tương lai', st(r, 200)); const LV1 = r.data.id;
  r = await hr.post(`/hrm/people/${U.staff.id}/leaves`, { kind: 'om_dai', start_date: dayOff(40), expected_end: dayOff(50) }); ok('I3 trùng thời gian', st(r, 400));
  r = await hr.post(`/hrm/people/${U.staff.id}/leaves`, { kind: 'om_dai', start_date: dayOff(90), expected_end: dayOff(80) }); ok('I4 ngày trở lại trước ngày bắt đầu', st(r, 400));
  r = await hr.get('/hrm/leaves'); const lvs = r.data.rows;
  ok('I5 danh sách tạm nghỉ', lvs.some((x) => x.id === LV1 && x.status === 'scheduled') && lvs.some((x) => x.user_id === U.staff2.id && x.status === 'on_leave'));
  const LVTS = lvs.find((x) => x.user_id === U.staff2.id && x.status === 'on_leave').id;
  r = await hr.post(`/hrm/leaves/${LVTS}/return`, { return_date: TODAY }); ok('I6 trở lại làm việc', st(r, 200));
  r = await hr.get(`/hrm/people/${U.staff2.id}`); ok('I7 tình trạng về đang làm việc', r.data.profile.work_status === 'working' && !r.data.active_leave);
  r = await hr.post(`/hrm/leaves/${LV1}/cancel`, {}); ok('I8 hủy kỳ tạm nghỉ', st(r, 200));
  r = await hr.post(`/hrm/people/${U.staff4.id}/leaves`, { kind: 'om_dai', start_date: dayOff(-10), expected_end: dayOff(5) }); ok('I9 tạm nghỉ đang diễn ra', st(r, 200));
  r = await hr.get(`/hrm/people/${U.staff4.id}`); ok('I10 tự chuyển đang tạm nghỉ', r.data.profile.work_status === 'leave');
  r = await hr.raw('/hrm/leaves?format=xlsx&status=all'); ok('I11 xuất Excel tạm nghỉ', r.status === 200 && r.buf.slice(0, 2).toString() === 'PK');

  // ---------- J. Loại hợp đồng, nhắc hết hạn theo loại
  r = await hr.get('/hrm/contract-types'); const cts = r.data; const HDLD = cts.find((x) => x.code === 'HDLD_XDTH');
  ok('J1 danh mục loại hợp đồng', cts.length >= 9 && HDLD);
  r = await staff.post('/hrm/contract-types', { name: 'x' }); ok('J2 nhân viên không sửa danh mục', st(r, 403));
  r = await hr.put(`/hrm/contract-types/${HDLD.id}`, { remind_days: 45 }); ok('J3 đặt số ngày nhắc riêng', st(r, 200));
  r = await hr.post(`/hrm/people/${U.staff.id}/contracts`, { contract_no: 'HĐ-01', contract_type_id: HDLD.id, start_date: dayOff(-300), end_date: dayOff(40) }); ok('J4 hợp đồng theo loại', st(r, 200), r.data);
  r = await hr.get(`/hrm/people/${U.staff.id}`); ok('J5 giữ tên loại (trường chữ cũ)', r.data.contracts[0].contract_type === HDLD.name && r.data.contracts[0].contract_type_id === HDLD.id);
  r = await hr.post(`/hrm/people/${U.staff2.id}/contracts`, { contract_type: 'Hợp đồng khoán việc', start_date: dayOff(-10), end_date: dayOff(100) }); ok('J6 hợp đồng ghi chữ (tương thích)', st(r, 200));
  r = await hr.get('/hrm/reports', { days: 30 }); ok('J7 báo cáo 30 ngày không gồm HĐ 40 ngày', !r.data.contracts_expiring.some((c) => c.contract_no === 'HĐ-01'));
  r = await hr.post('/hrm/reminders/run', {}); ok('J8 nhắc theo số ngày của loại (45)', st(r, 200) && r.data.contracts >= 1 && r.data.leaves >= 1, r.data);
  r = await hr.del(`/hrm/contract-types/${HDLD.id}`); ok('J9 không xóa loại đang dùng', st(r, 400));
  r = await hr.post('/hrm/contract-types', { code: 'TMP', name: 'Loại tạm', has_term: 1, remind_days: 10 }); r = await hr.del(`/hrm/contract-types/${r.data.id}`); ok('J10 xóa loại chưa dùng', st(r, 200));

  // ---------- K. Lý do nghỉ việc, biến động
  r = await hr.get('/hrm/leave-reasons'); ok('K1 danh mục lý do', r.data.length >= 10);
  const used = r.data.find((x) => x.used > 0);
  r = await hr.del(`/hrm/leave-reasons/${used.id}`); ok('K2 không xóa lý do đang dùng', st(r, 400));
  r = await hr.post('/hrm/leave-reasons', { name: 'Lý do thử', category: 'other' }); r = await hr.del(`/hrm/leave-reasons/${r.data.id}`); ok('K3 thêm, xóa lý do', st(r, 200));
  r = await hr.post('/hrm/leave-reasons', { name: 'x', category: 'sai' }); ok('K4 nhóm lý do sai', st(r, 400));
  // Lấy NĂM theo đúng ngày nghỉ việc đã ghi, không theo năm hiện tại: ngày 01/01 thì ngày nghỉ
  // việc rơi vào tháng 12 NĂM TRƯỚC, hỏi báo cáo của năm nay sẽ ra tháng 12 ở tương lai (left = 0).
  const ngayNghi = dayOff(-1);
  const year = Number(ngayNghi.slice(0, 4)); const mon = Number(ngayNghi.slice(5, 7));
  r = await hr.get('/hrm/reports/movement', { year });
  ok('K5 biến động theo tháng', st(r, 200) && r.data.months.length === 12 && r.data.months[mon - 1].left >= 1 && r.data.by_seniority.length >= 6 && r.data.by_age.length >= 5, r.data.months && r.data.months[mon - 1]);
  r = await hr.raw(`/hrm/reports/movement?year=${year}&format=xlsx`); ok('K6 xuất Excel biến động', r.status === 200 && readXlsx(r.buf).length === 5);
  r = await staff.get('/hrm/reports/movement'); ok('K7 nhân viên không xem báo cáo', st(r, 403));
  r = await mgr.get('/hrm/reports/movement'); ok('K8 trưởng phòng xem phạm vi phòng', st(r, 200));

  // ---------- L. Mẫu văn bản Word
  r = await staff.get('/hrm/templates'); ok('L1 nhân viên không xem mẫu', st(r, 403));
  r = await hr.upload([{ name: 'khong-phai.docx', data: Buffer.from('xin chào') }]); r = await hr.post('/hrm/templates', { name: 'Sai', kind: 'hdlv', file_id: r.data[0].id }); ok('L2 tệp không phải docx', st(r, 400));
  r = await hr.upload([{ name: 'mau-hdlv.docx', data: makeDocx() }]); const TF = r.data[0].id;
  r = await hr.post('/hrm/templates', { name: 'Hợp đồng làm việc thử', kind: 'hdlv', file_id: TF }); ok('L3 thêm mẫu, cảnh báo biến lạ', st(r, 200) && r.data.unknown.length === 1 && r.data.unknown[0] === 'khong_co' && r.data.placeholders.includes('ho_ten'), r.data); const TPL = r.data.id;
  r = await hr.get('/hrm/templates/variables'); ok('L4 danh sách biến', r.data.vars.some((v) => v.key === 'cccd' && v.sensitive) && r.data.loops.length === 3);
  r = await hr.post(`/hrm/templates/${TPL}/generate`, { user_ids: [U.staff.id], extra: { so_quyet_dinh: '15/HĐLV', ngay_hieu_luc: TODAY }, save: true });
  ok('L5 tạo văn bản một người', st(r, 200) && r.data.count === 1 && r.data.saved === 1 && /\.docx$/.test(r.data.name) && r.data.name.startsWith(U.staff.username.replace(/[^a-z0-9]/gi, '_').split('_')[0].slice(0, 1).toUpperCase() ? '' : ''), r.data);
  let f = await hr.raw(`/files/${r.data.file_id}`); let txt = docxText(f.buf);
  ok('L6 mở lại docx: họ tên (biến tách run), CCCD, số, người phụ thuộc, ngày', txt.includes(U.staff.full_name) && txt.includes('079000000001') && txt.includes('15/HĐLV') && txt.includes('Nguyễn Con A – Con') && txt.includes(dmy(TODAY)) && txt.includes('Kế toán thử'), txt.slice(0, 400));
  ok('L7 tên tệp theo mã và tên', r.data.name.includes('_') && /^[A-Za-z0-9_]+\.docx$/.test(r.data.name), r.data.name);
  r = await staff.get('/files', { entity: 'hrm_profile', entity_id: U.staff.id }); ok('L8 văn bản lưu vào hồ sơ chính chủ', st(r, 200) && r.data.some((x) => /\.docx$/.test(x.original_name)));
  r = await hr.post(`/hrm/templates/${TPL}/generate`, { user_ids: [U.staff.id, U.staff2.id, U.mgr.id] });
  ok('L9 tạo hàng loạt → zip', st(r, 200) && r.data.count === 3 && /\.zip$/.test(r.data.name), r.data);
  f = await hr.raw(`/files/${r.data.file_id}`); const z = readZip(f.buf); const names = [...z.keys()];
  ok('L10 zip có 3 docx đọc được', names.length === 3 && names.every((n) => /\.docx$/.test(n)) && names.every((n) => docxText(z.get(n)).includes('Họ tên:')), names);
  ok('L11 mỗi tệp đúng người', [U.staff, U.staff2, U.mgr].every((u) => names.some((n) => docxText(z.get(n)).includes(u.full_name))));
  r2 = await staff.raw(`/files/${r.data.file_id}`); ok('L12 người khác không tải gói zip', r2.status === 403, r2.status);
  r = await admin.post(`/hrm/templates/${TPL}/generate`, { user_ids: [U.staff.id] }); f = await admin.raw(`/files/${r.data.file_id}`);
  ok('L13 quản trị * tạo: không điền CCCD', st(r, 200) && !docxText(f.buf).includes('079000000001') && docxText(f.buf).includes(U.staff.full_name));
  r = await hr.post(`/hrm/templates/${TPL}/generate`, { decision_id: DEC_NL }); f = await hr.raw(`/files/${r.data.file_id}`); txt = docxText(f.buf);
  ok('L14 tạo từ quyết định: hệ số mới, ngày hiệu lực', st(r, 200) && txt.includes('Hệ số mới 3') && txt.includes(dmy(TODAY)), txt.slice(0, 300));
  r = await staff.post(`/hrm/templates/${TPL}/generate`, { user_ids: [U.staff.id] }); ok('L15 nhân viên không tạo', st(r, 403));
  r = await hr.post(`/hrm/templates/${TPL}/generate`, { user_ids: [] }); ok('L16 thiếu nhân sự', st(r, 400));
  r = await hr.put(`/hrm/templates/${TPL}`, { active: 0 }); r = await hr.post(`/hrm/templates/${TPL}/generate`, { user_ids: [U.staff.id] }); ok('L17 mẫu ngừng dùng', st(r, 404));
  await hr.put(`/hrm/templates/${TPL}`, { active: 1 });

  // ---------- M. Hội nhập
  r = await hr.get('/onboarding/meta'); ok('M1 meta hội nhập', st(r, 200) && r.data.item_kinds.read_ack && r.data.profile_fields.some((f) => f.key === 'id_number') && r.data.has_hrm);
  r = await hr.get('/onboarding/templates', { kind: 'onboard' }); const OT = r.data[0];
  r = await hr.get(`/onboarding/templates/${OT.id}`); ok('M2 mẫu có bước đọc, biểu mẫu', r.data.items.some((i) => i.item_kind === 'read_ack') && r.data.items.some((i) => i.item_kind === 'form' && i.form_fields.includes('id_number')));
  r = await hr.post(`/onboarding/templates/${OT.id}/items`, { title: 'Đọc Quy chế chi tiêu nội bộ', item_kind: 'read_ack', doc_url: 'abc', owner_type: 'role', owner_role: 'hr' }); ok('M3 đường dẫn tài liệu sai', st(r, 400));
  r = await hr.post(`/onboarding/templates/${OT.id}/items`, { title: 'Đọc Quy chế chi tiêu nội bộ', item_kind: 'read_ack', doc_url: '/news/1', owner_type: 'role', owner_role: 'hr', due_days: 2 }); ok('M4 thêm bước đọc', st(r, 200)); const TI = r.data.id;
  r = await hr.get(`/onboarding/templates/${OT.id}`); ok('M5 bước tự thực hiện do chính người mới', r.data.items.find((i) => i.id === TI).owner_type === 'employee');
  r = await hr.upload([{ name: 'quy-che.pdf', data: Buffer.from('%PDF quy che') }], { entity: 'ob_template_item', entity_id: TI }); ok('M6 đính kèm tài liệu vào bước', st(r, 200), r.data);
  r = await staff.upload([{ name: 'x.pdf', data: Buffer.from('x') }], { entity: 'ob_template_item', entity_id: TI }); ok('M7 nhân viên không đính kèm', st(r, 403));
  r = await hr.post('/onboarding/processes', { template_id: OT.id, employee_id: U.staff4.id, start_date: TODAY, probation_end: dayOff(5) }); ok('M8 khởi tạo hội nhập', st(r, 200) && r.data.id, r.data); const PID = r.data.id;
  r = await hr.post('/onboarding/processes', { template_id: OT.id, employee_id: U.staff4.id, start_date: TODAY }); ok('M9 không khởi tạo trùng', st(r, 409));
  r = await staff4.get(`/onboarding/processes/${PID}`); const items = r.data.items;
  const readIt = items.find((i) => i.template_item_id === TI); const formIt = items.find((i) => i.item_kind === 'form');
  ok('M10 bước tự thực hiện: Đang chờ, có tài liệu, không giao công việc', readIt && readIt.status === 'pending' && readIt.can.start && readIt.docs.length === 1 && !readIt.task_id && formIt.status === 'pending', readIt);
  r = await staff4.raw(`/files/${readIt.docs[0].id}`); ok('M11 người mới tải tài liệu', r.status === 200);
  r = await staff.raw(`/files/${readIt.docs[0].id}`); ok('M12 người ngoài không tải tài liệu', r.status === 403);
  r = await staff4.post(`/onboarding/items/${readIt.id}/start`, {}); ok('M13 bắt đầu → Đang thực hiện', st(r, 200));
  r = await staff.post(`/onboarding/items/${readIt.id}/ack`, {}); ok('M14 người khác không xác nhận', st(r, 403) || st(r, 404), r.status);
  r = await staff4.post(`/onboarding/items/${readIt.id}/ack`, {}); ok('M15 xác nhận đã đọc', st(r, 200));
  r = await staff4.post(`/onboarding/items/${formIt.id}/done`, {}); ok('M16 người mới không tự đánh dấu hoàn thành biểu mẫu', st(r, 403));
  r = await staff4.get(`/onboarding/items/${formIt.id}/form`); ok('M17 biểu mẫu có trường hồ sơ', st(r, 200) && r.data.fields.some((x) => x.key === 'id_number') && r.data.fields.find((x) => x.key === 'ethnicity').value === 'Tày');
  r = await staff4.post(`/onboarding/items/${formIt.id}/form`, { values: { id_number: '079000000001' } }); ok('M18 biểu mẫu trùng CCCD', st(r, 409));
  r = await staff4.post(`/onboarding/items/${formIt.id}/form`, { values: { id_number: '079000000006', bank_account: '0123 456 789', ethnicity: 'Tày' } }); ok('M19 gửi biểu mẫu → đề xuất', st(r, 200) && r.data.request_id && !r.data.done, r.data); const OCR = r.data.request_id;
  r = await staff4.post(`/onboarding/items/${formIt.id}/form`, { values: { id_number: '079000000007' } }); ok('M20 không gửi lại khi đang chờ duyệt', st(r, 400));
  r = await hr.post(`/hrm/changes/${OCR}/reject`, { note: 'Sai số tài khoản' }); ok('M21 HR trả lại', st(r, 200));
  r = await staff4.get(`/onboarding/processes/${PID}`); let fi = r.data.items.find((i) => i.id === formIt.id);
  ok('M22 đầu mục mở lại, có ghi chú trả lại', fi.status === 'open' && String(fi.note).includes('Sai số tài khoản') && fi.can.form, fi);
  r = await staff4.post(`/onboarding/items/${formIt.id}/form`, { values: { id_number: '079000000006', bank_account: '0123456780' } }); const OCR2 = r.data.request_id;
  r = await hr.post(`/hrm/changes/${OCR2}/approve`, {}); ok('M23 HR duyệt', st(r, 200));
  r = await staff4.get(`/onboarding/processes/${PID}`); fi = r.data.items.find((i) => i.id === formIt.id);
  ok('M24 duyệt → đầu mục Hoàn thành', fi.status === 'done' && r.data.progress.done >= 2, [fi.status, r.data.progress]);
  r = await hr.get(`/hrm/people/${U.staff4.id}`); ok('M25 hồ sơ nhận thông tin từ hội nhập', r.data.profile.id_number === '079000000006' && r.data.profile.bank_account === '0123456780');
  r = await hr.post('/onboarding/probation/run', {}); ok('M26 nhắc hết thử việc', st(r, 200) && r.data.sent >= 1, r.data);
  r = await hr.post('/onboarding/probation/run', {}); ok('M27 không nhắc trùng', r.data.sent === 0);
  r = await hr.put(`/onboarding/processes/${PID}`, { probation_end: dayOff(-30) }); ok('M28 ngày hết thử việc trước ngày bắt đầu', st(r, 400));
  r = await staff.put('/onboarding/settings', { probation_remind_days: 10 }); ok('M29 nhân viên không cấu hình', st(r, 403));
  r = await hr.put('/onboarding/settings', { probation_remind_days: 10, default_onboard_template_id: OT.id }); ok('M30 cấu hình hội nhập', st(r, 200));
  r = await hr.get('/onboarding/settings'); ok('M31 đọc cấu hình', r.data.probation_remind_days === 10);
  r = await hr.post(`/onboarding/templates/${OT.id}/copy`, {}); r = await hr.get(`/onboarding/templates/${r.data.id}`); ok('M32 sao chép mẫu giữ loại bước', r.data.items.some((i) => i.item_kind === 'read_ack') && r.data.items.some((i) => i.item_kind === 'form'));
  r = await hr.get('/onboarding/processes', { scope: 'me' }); ok('M33 danh sách quy trình', st(r, 200));
  r = await staff4.get('/onboarding/counts'); ok('M34 đếm', st(r, 200));
  r = await hr.raw('/onboarding/processes?format=csv'); ok('M35 xuất CSV quy trình', r.status === 200);

  // ---------- N. Tương thích chức năng cũ
  for (const [sub, body] of [['work', { from_date: '2020-01-01', unit: 'UBND phường', position: 'Cán sự' }], ['rewards', { kind: 'reward', date: TODAY, form: 'Giấy khen' }], ['trainings', { course: 'Bồi dưỡng QLNN' }], ['salary', { effective_date: '2023-01-01', step: 1, coef: 2.34, apply_to_profile: false }]]) {
    r = await hr.post(`/hrm/people/${U.staff5.id}/${sub}`, body); ok(`N1 thêm ${sub}`, st(r, 200), r.data); const id = r.data.id;
    r = await hr.put(`/hrm/${sub}/${id}`, { note: 'sửa' }); ok(`N2 sửa ${sub}`, st(r, 200), r.data);
    r = await staff.post(`/hrm/people/${U.staff5.id}/${sub}`, body); ok(`N3 nhân viên không thêm ${sub}`, st(r, 403));
    r = await hr.del(`/hrm/${sub}/${id}`); ok(`N4 xóa ${sub}`, st(r, 200));
  }
  r = await hr.get('/hrm/reports'); ok('N5 báo cáo cơ cấu', st(r, 200) && r.data.total > 0 && Array.isArray(r.data.by_job_position));
  r = await hr.get('/hrm/settings'); ok('N6 cấu hình', st(r, 200) && r.data.leave_return_remind_days === 7);
  r = await hr.put('/hrm/settings', { change_reviewer_id: U.staff.id }); ok('N7 người duyệt phải là HR', st(r, 400));
  r = await hr.put('/hrm/settings', { change_reviewer_id: U.hr2.id, dependent_nationality: 'Việt Nam' }); ok('N8 đặt người duyệt', st(r, 200));
  r = await staff.put(`/hrm/people/${U.staff.id}`, { political_theory: 'Sơ cấp' }); ok('N9 đề xuất giao người duyệt', st(r, 200) && r.data.request_id); const CRH = r.data.request_id;
  r = await hr.get('/home/summary'); ok('N10 trang tổng quan', st(r, 200));
  r = await hr.get('/search', { q: U.staff.full_name.split(' ').pop() }); ok('N11 tìm kiếm', st(r, 200));
  r = await staff.put(`/hrm/people/${U.staff.id}`, { birth_place: 'TP.HCM' }); ok('N12 tự sửa trường cá nhân (tương thích)', st(r, 200) && r.data.changed.includes('Nơi sinh'));
  r = await hr.put(`/hrm/people/${U.staff5.id}`, { gender: 'Nam', birth_date: '1990-01-01', education_level: 'Đại học', id_number: '079000000008' }); ok('N13 HR sửa hồ sơ (tương thích)', st(r, 200) && r.data.changed.length === 4, r.data);
  r = await admin.put(`/hrm/people/${U.staff5.id}`, { id_number: '079000000009' }); ok('N14 quản trị * không sửa trường nhạy cảm', st(r, 403));
  r = await admin.put(`/hrm/people/${U.staff5.id}`, { major: 'Luật' }); ok('N15 quản trị * sửa trường thường', st(r, 200));
  // ===================== Dòng 600 — NỘI QUY LAO ĐỘNG (chỉ cổng Rust) =====================
  // Dò bằng chính tuyến danh mục; mã khác 404/501 ⇒ phép dò hỏng, báo lỗi chứ không bỏ qua.
  {
    const thu = await hr.get('/hrm/rule-catalog');
    const coNoiQuy = thu.status === 200 && Array.isArray(thu.data.groups);
    if (!coNoiQuy) {
      ok('NQ0 không phải cổng Rust: bỏ qua phần nội quy', [404, 501].includes(thu.status), thu.status);
    } else {
      ok('NQ1 danh mục có bảng hình thức xử lý', Array.isArray(thu.data.forms) && thu.data.forms.some((f) => f.code === 'khien_trach'), thu.data.forms);

      // --- nhóm quy định
      let r = await hr.post('/hrm/rule-groups', { name: `Giờ giấc làm việc ${Date.now() % 100000}`, description: 'Nội quy về thời giờ làm việc' });
      ok('NQ2 nhân sự thêm được nhóm quy định', st(r, 200) && r.data.id > 0, r.data);
      const gid = r.data.id;
      const tenNhom = (await hr.get('/hrm/rule-catalog')).data.groups.find((g) => g.id === gid)?.name;
      ok('NQ3 nhóm vừa thêm có trong danh mục', !!tenNhom);
      ok('NQ4 trùng tên nhóm bị chặn', st(await hr.post('/hrm/rule-groups', { name: tenNhom }), 409));
      ok('NQ5 thiếu tên nhóm: 400', st(await hr.post('/hrm/rule-groups', { description: 'x' }), 400));
      ok('NQ6 nhân viên không đặt được danh mục', st(await staff.post('/hrm/rule-groups', { name: 'Tự đặt' }), 403));

      // --- điều khoản
      r = await hr.post('/hrm/rules', { group_id: gid, code: '1.1', content: 'Đi làm muộn quá 15 phút không có lý do chính đáng', default_form: 'nhac_nho' });
      ok('NQ7 thêm điều khoản', st(r, 200) && r.data.id > 0, r.data);
      const rid = r.data.id;
      ok('NQ8 trùng số điều trong cùng nhóm bị chặn', st(await hr.post('/hrm/rules', { group_id: gid, code: '1.1', content: 'Khác' }), 409));
      ok('NQ9 hình thức lạ bị chặn', st(await hr.post('/hrm/rules', { group_id: gid, code: '1.2', content: 'x', default_form: 'treo_gio' }), 400));
      ok('NQ10 nhóm không có thật bị chặn', st(await hr.post('/hrm/rules', { group_id: 99999999, code: '9.9', content: 'x' }), 400));
      const dieu = (await hr.get('/hrm/rule-catalog')).data.groups.find((g) => g.id === gid)?.rules?.find((x) => x.id === rid);
      ok('NQ11 điều khoản nằm trong nhóm, kèm tên hình thức', dieu && dieu.default_form_label === 'Nhắc nhở', dieu);
      ok('NQ12 nhân viên cũng ĐỌC được nội quy', st(await staff.get('/hrm/rule-catalog'), 200));

      // --- sổ vi phạm
      r = await hr.post('/hrm/rule-violations', { user_id: U.staff.id, rule_id: rid, date: TODAY, description: 'Muộn 25 phút', form: 'nhac_nho' });
      ok('NQ13 ghi được một lần vi phạm', st(r, 200) && r.data.id > 0, r.data);
      const vid = r.data.id;
      ok('NQ14 ngày tương lai bị chặn', st(await hr.post('/hrm/rule-violations', { user_id: U.staff.id, rule_id: rid, date: dayOff(3) }), 400));
      ok('NQ15 điều khoản không có thật bị chặn', st(await hr.post('/hrm/rule-violations', { user_id: U.staff.id, rule_id: 99999999, date: TODAY }), 400));
      ok('NQ16 biên bản chỉ có số mà thiếu ngày bị chặn',
        st(await hr.post('/hrm/rule-violations', { user_id: U.staff.id, rule_id: rid, date: TODAY, minutes_no: '01/BB-NQ' }), 400));
      r = await hr.put(`/hrm/rule-violations/${vid}`, { minutes_no: '01/BB-NQ', minutes_date: TODAY, form: 'khien_trach' });
      ok('NQ17 ghi số + ngày biên bản', st(r, 200));
      r = await hr.get('/hrm/rule-violations', { user_id: String(U.staff.id) });
      const d = (r.data.rows || []).find((x) => x.id === vid);
      ok('NQ18 sổ trả đủ điều khoản, nhóm và hình thức',
        st(r, 200) && d && d.rule_code === '1.1' && d.group_name === tenNhom && d.form_label === 'Khiển trách', d);

      // Người bị ghi XEM ĐƯỢC của chính mình, nhưng KHÔNG xem được của người khác.
      r = await staff.get('/hrm/rule-violations');
      ok('NQ19 người bị ghi xem được sổ của chính mình', st(r, 200) && (r.data.rows || []).some((x) => x.id === vid), r.data.total);
      ok('NQ20 không xem được sổ của người khác', st(await staff.get('/hrm/rule-violations', { user_id: String(U.staff2.id) }), 403));
      ok('NQ21 nhân viên không ghi được sổ', st(await staff.post('/hrm/rule-violations', { user_id: U.staff2.id, rule_id: rid, date: TODAY }), 403));

      // Đã có vi phạm ghi theo điều khoản ⇒ KHÔNG xóa điều khoản (sổ cũ phải còn đọc được).
      ok('NQ22 điều khoản đã dùng thì không xóa', st(await hr.del(`/hrm/rules/${rid}`), 400));
      ok('NQ23 nhóm còn điều khoản thì không xóa', st(await hr.del(`/hrm/rule-groups/${gid}`), 400));

      // Tắt điều khoản rồi thì không ghi vi phạm mới theo nó nữa.
      ok('NQ24 tắt được điều khoản', st(await hr.put(`/hrm/rules/${rid}`, { is_active: false }), 200));
      ok('NQ25 điều khoản đã tắt thì không ghi vi phạm mới',
        st(await hr.post('/hrm/rule-violations', { user_id: U.staff2.id, rule_id: rid, date: TODAY }), 400));
      ok('NQ26 danh mục mặc định giấu mục đã tắt',
        !((await hr.get('/hrm/rule-catalog')).data.groups.find((g) => g.id === gid)?.rules || []).some((x) => x.id === rid));
      ok('NQ27 ?all=1 vẫn thấy mục đã tắt',
        (((await hr.get('/hrm/rule-catalog', { all: '1' })).data.groups.find((g) => g.id === gid)?.rules) || []).some((x) => x.id === rid));

      // Đánh dấu đã xử lý: chỉ một lần.
      ok('NQ28 đánh dấu đã xử lý', st(await hr.post(`/hrm/rule-violations/${vid}/handle`, { note: 'Đã nhắc nhở trực tiếp' }), 200));
      ok('NQ29 đã xử lý rồi thì không đánh dấu lại', st(await hr.post(`/hrm/rule-violations/${vid}/handle`, {}), 404));

      ok('NQ30 xóa lần vi phạm', st(await hr.del(`/hrm/rule-violations/${vid}`), 200));
      ok('NQ31 xóa điều khoản sau khi sổ đã sạch', st(await hr.del(`/hrm/rules/${rid}`), 200));
      ok('NQ32 xóa nhóm sau khi hết điều khoản', st(await hr.del(`/hrm/rule-groups/${gid}`), 200));
    }
  }

  // ======== BÀN GIAO CÔNG TÁC: bốn nhóm thêm 02/01/2027 ========
  // Bản Node bàn giao bốn nhóm này, bản Rust thì không — sót nghĩa là cán bộ đã chuyển công tác mà
  // luật tự động vẫn chạy DƯỚI QUYỀN của họ, hội đồng tuyển dụng thiếu người, cuộc họp không chủ trì,
  // bài kiểm tra không ai chấm.
  //
  // Danh mục bàn giao CHỈ hiện nhóm đang có việc (count > 0), nên phải tạo dữ liệu thật trước rồi
  // mới kiểm — kiểm suông sẽ luôn “đạt” mà chẳng chứng minh gì. Dữ liệu tạo thẳng vào CSDL vì các
  // tuyến tạo luật tự động, cuộc họp, hội đồng đòi quyền mà người chạy bộ kiểm này không có.
  // Chỉ cổng Rust: tuyến /api/hrm/handover/{uid} không có ở bản Node.
  {
    const laRust = await fetch(`${BASE}/health`).then((x) => x.json()).then((x) => 'sqlite' in x).catch(() => false);
    if (!laRust) ok('BG0 không phải cổng Rust: bỏ qua phần bàn giao', true);
    if (laRust) {
      const sql = new DatabaseSync(E.env.DB_PATH);
      const di = U.staff3.id; const nhan = U.staff4.id; const gio = new Date().toISOString().slice(0, 19).replace('T', ' ');
      try {
        sql.prepare(`INSERT INTO auto_rules (name, event, conditions, actions, enabled, run_as, created_by, created_at, updated_at)
                     VALUES (?, 'task.created', '[]', '[]', 1, ?, ?, ?, ?)`)
           .run('Luật kiểm thử bàn giao', di, di, gio, gio);
        sql.prepare(`INSERT INTO mt_meetings (title, start_at, end_at, status, chair_id, secretary_id, created_by, created_at, updated_at)
                     VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?)`)
           .run('Cuộc họp kiểm thử bàn giao', `${gio.slice(0, 10)} 09:00:00`, `${gio.slice(0, 10)} 10:00:00`, di, di, di, gio, gio);
      } catch (e) {
        ok('BG-setup tạo được dữ liệu bàn giao', false, e.message);
      }

      const xem = await C.hr.get(`/hrm/handover/${di}`);
      ok('BG1 xem trước bàn giao', xem.status === 200 && Array.isArray(xem.data.categories), xem.data);
      const khoa = (xem.data.categories || []).map((c) => c.key);
      ok('BG2 nhóm “automation” hiện khi có luật chạy dưới danh nghĩa mình', khoa.includes('automation'), khoa.join(','));
      ok('BG3 nhóm “meetings_chair” hiện khi đang chủ trì cuộc họp chưa xong', khoa.includes('meetings_chair'), khoa.join(','));
      const hong = (xem.data.categories || []).filter((c) => !c.label || typeof c.count !== 'number');
      ok('BG4 nhóm nào cũng có nhãn và số đếm', hong.length === 0, hong);
      ok('BG5 nhân viên thường không xem được bàn giao của người khác',
        (await C.staff.get(`/hrm/handover/${di}`)).status === 403);
      ok('BG6 người không có thật: 404', (await C.hr.get('/hrm/handover/99999999')).status === 404);

      // Bàn giao thật, rồi soi CSDL: đây mới là phép kiểm chứng minh tính năng chạy.
      const lam = await C.hr.post(`/hrm/handover/${di}`, { to_user_id: nhan, categories: ['automation', 'meetings_chair'] });
      ok('BG7 thực hiện bàn giao', lam.status === 200, lam.data);
      const luat = sql.prepare('SELECT run_as FROM auto_rules WHERE name = ?').get('Luật kiểm thử bàn giao');
      ok('BG8 luật tự động đã đổi sang người nhận', luat && Number(luat.run_as) === nhan, luat);
      const hop = sql.prepare('SELECT chair_id, secretary_id FROM mt_meetings WHERE title = ?').get('Cuộc họp kiểm thử bàn giao');
      ok('BG9 cuộc họp đã đổi chủ trì và thư ký', hop && Number(hop.chair_id) === nhan && Number(hop.secretary_id) === nhan, hop);

      // Dọn để không ảnh hưởng phép kiểm khác.
      sql.prepare('DELETE FROM auto_rules WHERE name = ?').run('Luật kiểm thử bàn giao');
      sql.prepare('DELETE FROM mt_meetings WHERE title = ?').run('Cuộc họp kiểm thử bàn giao');
      sql.close();
    }
  }

  return { CRH, PID, JP };
}
let r2;

// ---------------------------------------------------------------- Chạy
(async () => {
  try {
    const U = await pickUsers();
    const depts = await loadDepts();
    const ids = await run(U, depts);
    if (ids && process.env.DATA_DIR) {
      try { fs.writeFileSync(path.join(process.env.DATA_DIR, 'hrm-contract-state.json'), JSON.stringify({ U, ids })); } catch { /* chế độ máy chủ có sẵn: bỏ qua */ }
    }
  } catch (e) { fail++; failures.push(`Lỗi kịch bản: ${e.stack}`); }
  console.log(`\nKẾT QUẢ (API Hồ sơ – Hội nhập): ${pass} đạt, ${fail} lỗi`);
  for (const f of failures) console.log(' - ' + f);
  process.exit(E.report(pass, fail));
})();
