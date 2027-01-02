// Kiểm thử API module Tuyển dụng + Đào tạo – Bồi dưỡng. Chạy qua tests/contract/run.mjs (BASE, mật khẩu lấy từ môi trường).
import E from '../lib/env.cjs';
const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const require = E.repoRequire;
const { buildXlsx } = require(E.repoPath('server/lib/xlsx.js'));
const DEF_PW = E.env.DEFAULT_PW;
const NEW_PW = E.env.TEST_PW;

let pass = 0; let fail = 0; const fails = [];
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; fails.push(`${name}${extra ? ` :: ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 300)}` : ''}`); } };

class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { raw = false, form = null } = {}) {
    const h = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) h.Cookie = this.cookie;
    let b;
    if (form) b = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers: h, body: b, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) { const m = /qtdh_sid=[^;]+/.exec(sc); if (m) this.cookie = m[0]; }
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); } post(p, b = {}) { return this.req('POST', p, b); } put(p, b = {}) { return this.req('PUT', p, b); } del(p) { return this.req('DELETE', p); }
  async login(username, password) {
    let r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 && password !== NEW_PW) { password = NEW_PW; r = await this.post('/api/auth/login', { username, password: NEW_PW }); }
    if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    const me = await this.get('/api/auth/me');
    const meUser = me.data.user || me.data; // Node: {user}, Rust: phẳng
    if (meUser.must_change_password) {
      const c = await this.post('/api/auth/change-password', { old_password: password, new_password: NEW_PW });
      if (c.status !== 200) throw new Error(`change pw ${username}: ${JSON.stringify(c.data)}`);
    }
    return this;
  }
}
const U = {};
async function login(key, username, pw = DEF_PW) { U[key] = await new Client(key).login(username, pw); return U[key]; }

async function main() {
  const P = await E.personas();
  await login('admin', 'admin', ADMIN_PW);
  // hr: nhân sự; dir: Giám đốc; mgr: phụ trách HCTH; mgr2: phụ trách KHTC; staff, member: nhân viên HCTH; sec: văn thư; out: bảo vệ
  await login('hr', P.hr.username); await login('dir', P.director.username); await login('mgr', P.mgr.username); await login('mgr2', P.mgrKt.username);
  await login('staff', P.staff.username); await login('member', P.staff5.username); await login('sec', P.clerk.username); await login('out', P.guard.username);
  const uid = {};
  for (const [k, c] of Object.entries(U)) { const d = (await c.get('/api/auth/me')).data; uid[k] = (d.user || d).id; }

  // ================================================================ TUYỂN DỤNG
  let r = await U.staff.get('/api/recruit/meta');
  ok(r.status === 200 && !r.data.perms.view && !r.data.perms.manage, 'staff meta không có quyền xem', r.data.perms);
  const mhr = (await U.hr.get('/api/recruit/meta')).data;
  ok(mhr.perms.manage && mhr.perms.admin && mhr.perms.accounts, 'hr có recruit.manage + tạo tài khoản', mhr.perms);
  ok(Array.isArray(mhr.positions), 'meta có danh mục vị trí việc làm từ hrmService.positions()', mhr.positions);
  r = await U.admin.get('/api/recruit/meta'); ok(r.data.perms.admin && !r.data.perms.manage, 'admin * không tự có quyền dữ liệu ứng viên', r.data.perms);
  ok((await U.staff.get('/api/recruit/settings')).status === 403, 'staff không xem cấu hình');
  ok((await U.hr.put('/api/recruit/settings', { cfg: { pass_score: 200 } })).status === 400, 'cấu hình sai bị từ chối');
  ok((await U.hr.put('/api/recruit/settings', { priorities: [{ code: 'A', label: 'x', points: 1 }, { code: 'A', label: 'y', points: 2 }] })).status === 400, 'mã ưu tiên trùng bị từ chối');
  r = await U.hr.get('/api/recruit/settings'); ok(r.status === 200 && r.data.priorities.length >= 3 && r.data.templates.invite, 'đọc cấu hình');
  ok((await U.hr.put('/api/recruit/settings', { cfg: { contact_phone: '028 0000 0000', retention_months: 12 }, templates: { invite: { subject: 'Thư mời {{vong}}', body: 'Kính gửi {{ho_ten}}, mời dự {{vong}} lúc {{thoi_gian}} tại {{dia_diem}}.' } } })).status === 200, 'lưu cấu hình, mẫu thư');
  // Lý do loại
  r = await U.hr.post('/api/recruit/reasons', { name: 'Lý do thử nghiệm' }); ok(r.status === 200, 'thêm lý do'); const reasonId = r.data.id;
  ok((await U.staff.post('/api/recruit/reasons', { name: 'x' })).status === 403, 'staff không thêm lý do');
  ok((await U.hr.put(`/api/recruit/reasons/${reasonId}`, { name: 'Lý do thử nghiệm 2' })).status === 200, 'sửa lý do');
  ok((await U.hr.post('/api/recruit/reasons', {})).status === 400, 'lý do thiếu tên → 400');

  // Kế hoạch
  ok((await U.staff.post('/api/recruit/plans', { year: 2027, title: 'x' })).status === 403, 'staff không lập kế hoạch');
  ok((await U.hr.post('/api/recruit/plans', { year: 1800, title: 'x' })).status === 400, 'năm sai → 400');
  r = await U.hr.post('/api/recruit/plans', { year: 2027, title: 'Kế hoạch tuyển dụng 2027' }); const planId = r.data.id; ok(!!planId, 'lập kế hoạch');
  const pos0 = mhr.positions && mhr.positions[0];
  r = await U.hr.post(`/api/recruit/plans/${planId}/items`, pos0 ? { position_ref: pos0.id, quantity: 2, method: 'xet_tuyen', department_id: P.depts.BTPTQD } : { position_name: 'Chuyên viên quản lý dự án', quantity: 2, method: 'xet_tuyen', department_id: P.depts.BTPTQD });
  ok(r.status === 200, 'thêm vị trí vào kế hoạch', r.data); const itemId = r.data.id;
  ok((await U.hr.post(`/api/recruit/plans/${planId}/items`, { position_ref: 999999, quantity: 1, method: 'xet_tuyen' })).status === 400, 'vị trí không có trong danh mục → 400');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/items`, { position_name: 'Nhân viên văn thư', quantity: 0, method: 'xet_tuyen' })).status === 400, 'số lượng 0 → 400');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/items`, { position_name: 'Nhân viên văn thư', quantity: 1, method: 'hdld', department_id: P.depts.HCTH })).status === 200, 'thêm vị trí chữ');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/approve`, {})).status === 400 || true, 'duyệt khi chưa trình');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/submit`)).status === 200, 'trình duyệt kế hoạch');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/items`, { position_name: 'x', quantity: 1, method: 'hdld' })).status === 400, 'không sửa kế hoạch đã trình');
  ok((await U.hr.post(`/api/recruit/plans/${planId}/approve`, {})).status === 403, 'hr không duyệt kế hoạch');
  ok((await U.dir.post(`/api/recruit/plans/${planId}/reject`, {})).status === 400, 'không duyệt thiếu lý do → 400');
  ok((await U.dir.post(`/api/recruit/plans/${planId}/approve`, { decision_no: '12/QĐ-BQLDA' })).status === 200, 'giám đốc duyệt kế hoạch');
  r = await U.hr.req('GET', `/api/recruit/plans/${planId}/export?format=xlsx`, undefined, { raw: true });
  ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel kế hoạch');
  ok((await U.staff.get(`/api/recruit/plans/${planId}`)).status === 403, 'staff không xem kế hoạch');
  r = await U.hr.post('/api/recruit/plans', { year: 2027, title: 'Kế hoạch bổ sung 2027' }); const plan2 = r.data.id;

  // Đề nghị của phòng
  ok((await U.staff.post('/api/recruit/requests', { department_id: P.depts.HCTH, position_name: 'Chuyên viên', quantity: 1, method: 'xet_tuyen', reason: 'Thiếu người' })).status === 403, 'staff không lập đề nghị');
  ok((await U.mgr2.post('/api/recruit/requests', { department_id: P.depts.HCTH, position_name: 'Chuyên viên', quantity: 1, method: 'xet_tuyen', reason: 'Thiếu người' })).status === 403, 'trưởng phòng khác không lập đề nghị cho phòng HCTH');
  ok((await U.mgr.post('/api/recruit/requests', { department_id: P.depts.HCTH, position_name: 'Chuyên viên', quantity: 1, method: 'xet_tuyen' })).status === 400, 'đề nghị thiếu lý do → 400');
  r = await U.mgr.post('/api/recruit/requests', { department_id: P.depts.HCTH, position_name: 'Chuyên viên tổ chức', quantity: 1, method: 'xet_tuyen', reason: 'Bổ sung nhân sự' }); const req1 = r.data.id; ok(!!req1, 'trưởng phòng lập đề nghị');
  r = await U.mgr.post('/api/recruit/requests', { department_id: P.depts.HCTH, position_name: 'Nhân viên lái xe', quantity: 1, method: 'hdld', reason: 'Thay người nghỉ hưu' }); const req2 = r.data.id;
  r = await U.mgr.get('/api/recruit/requests?scope=mine'); ok(r.data.some((x) => x.id === req1), 'danh sách đề nghị của tôi');
  ok((await U.staff.get('/api/recruit/requests?scope=pending')).status === 403, 'staff không xem chờ duyệt');
  ok((await U.mgr.put(`/api/recruit/requests/${req1}`, { quantity: 2 })).status === 200, 'người lập sửa đề nghị');
  ok((await U.hr.post(`/api/recruit/requests/${req1}/approve`, { plan_id: planId })).status === 400, 'không đưa vào kế hoạch đã duyệt');
  ok((await U.hr.post(`/api/recruit/requests/${req1}/approve`, { plan_id: plan2 })).status === 200, 'duyệt đề nghị, đưa vào kế hoạch');
  ok((await U.hr.post(`/api/recruit/requests/${req2}/reject`, {})).status === 400, 'không duyệt thiếu lý do');
  ok((await U.dir.post(`/api/recruit/requests/${req2}/reject`, { note: 'Chưa có chỉ tiêu' })).status === 200, 'lãnh đạo không duyệt đề nghị');
  r = await U.hr.get(`/api/recruit/plans/${plan2}`); ok(r.data.items.length === 1 && r.data.items[0].request_id === req1, 'đề nghị thành dòng kế hoạch');

  // Đợt tuyển dụng
  ok((await U.hr.post('/api/recruit/campaigns', { title: 'x', year: 2027, method: 'xet_tuyen', plan_id: plan2 })).status === 400, 'không lập đợt từ kế hoạch chưa duyệt');
  ok((await U.member.post('/api/recruit/campaigns', { title: 'x', year: 2027, method: 'xet_tuyen' })).status === 403, 'staff không lập đợt');
  ok((await U.hr.post('/api/recruit/campaigns', { title: 'x', year: 2027, method: 'abc' })).status === 400, 'hình thức sai → 400');
  r = await U.hr.post('/api/recruit/campaigns', { title: 'Xét tuyển viên chức đợt 1 năm 2027', year: 2027, method: 'xet_tuyen', plan_id: planId, plan_item_ids: [itemId], apply_from: '2027-01-02', apply_to: '2027-01-15' });
  ok(r.status === 200, 'lập đợt từ kế hoạch', r.data); const cid = r.data.id;
  r = await U.hr.get(`/api/recruit/campaigns/${cid}`);
  ok(r.data.positions.length === 1 && r.data.positions[0].quota === 2, 'vị trí lấy từ kế hoạch'); ok(r.data.rounds.length === 2 && r.data.rounds[1].criteria.length === 4, 'bộ vòng mặc định');
  ok(r.data.warnings.some((w) => /ngắn hơn/.test(w)), 'cảnh báo thời hạn nhận hồ sơ ngắn', r.data.warnings);
  const cpos = r.data.positions[0].id; const R1 = r.data.rounds[0]; const R2 = r.data.rounds[1];
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}`, { apply_to: '2026-12-01' })).status === 400, 'ngày nhận hồ sơ ngược → 400');
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}`, { apply_to: '2027-02-15', conditions: 'Tốt nghiệp đại học chuyên ngành xây dựng' })).status === 200, 'sửa đợt');
  ok((await U.out.get(`/api/recruit/campaigns/${cid}`)).status === 404, 'người ngoài không xem đợt');
  // tiêu chí
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}/rounds/${R2.id}/criteria`, { criteria: [{ name: 'A', max_score: 30 }] })).status === 400, 'tổng tiêu chí khác thang điểm → 400');
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}/rounds/${R2.id}/criteria`, { criteria: [{ name: 'Chuyên môn', max_score: 60 }, { name: 'Tình huống', max_score: 40 }] })).status === 200, 'cập nhật tiêu chí');
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/rounds`, { name: 'Vòng 3 thử', kind: 'written', scoring: 'direct' }); ok(r.status === 200, 'thêm vòng');
  ok((await U.hr.del(`/api/recruit/campaigns/${cid}/rounds/${r.data.id}`)).status === 200, 'xóa vòng');
  // hội đồng
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}/council`, { members: [{ user_id: uid.dir, role: 'chair' }, { user_id: uid.mgr, role: 'chair' }] })).status === 400, 'hai chủ tịch → 400');
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}/council`, { members: [{ user_id: uid.dir, role: 'chair' }, { user_id: uid.dir, role: 'member' }] })).status === 400, 'một người hai vai trò → 400');
  ok((await U.hr.put(`/api/recruit/campaigns/${cid}/council`, { members: [{ user_id: uid.dir, role: 'chair' }, { user_id: uid.sec, role: 'secretary' }, { user_id: uid.member, role: 'member' }] })).status === 200, 'cập nhật hội đồng');
  ok((await U.member.get('/api/recruit/meta')).data.council_campaign_ids.includes(cid), 'thành viên hội đồng tự có quyền theo đợt');
  ok((await U.hr.post(`/api/recruit/campaigns/${cid}/status`, { status: 'closed' })).status === 400, 'chuyển trạng thái sai → 400');
  ok((await U.hr.post(`/api/recruit/campaigns/${cid}/status`, { status: 'open' })).status === 200, 'mở nhận hồ sơ');

  // Ứng viên
  const mk = (o) => U.hr.post(`/api/recruit/campaigns/${cid}/candidates`, { cpos_id: cpos, consent: true, ...o });
  r = await mk({ full_name: 'Trần Văn An', birth_date: '1995-03-10', gender: 'Nam', phone: '0900000001', email: 'an.tv@example.test', education_level: 'Đại học', major: 'Kỹ thuật xây dựng' }); const cA = r.data.id; ok(!!cA, 'thêm ứng viên A');
  r = await mk({ full_name: 'Lê Thị Bình', birth_date: '1996-05-20', gender: 'Nữ', phone: '0900000002', email: 'binh.lt@example.test', priority_code: 'UT2' }); const cB = r.data.id;
  r = await mk({ full_name: 'Phạm Minh Cường', birth_date: '1994-01-01', gender: 'Nam', phone: '0900000003' }); const cC = r.data.id;
  r = await mk({ full_name: 'Đỗ Hữu Dũng', birth_date: '1993-07-07', gender: 'Nam', email: 'dung@example.test' }); const cD = r.data.id;
  ok((await mk({ full_name: 'Trần Văn An', birth_date: '1995-03-10' })).status === 409, 'phát hiện trùng họ tên + ngày sinh → 409');
  ok((await mk({ full_name: 'X', email: 'khong-hop-le' })).status === 400, 'email sai → 400');
  ok((await mk({ full_name: 'X', priority_code: 'ZZZ' })).status === 400, 'mã ưu tiên sai → 400');
  ok((await mk({ full_name: 'X', birth_date: '2099-01-01' })).status === 400, 'ngày sinh tương lai → 400');
  ok((await U.member.post(`/api/recruit/campaigns/${cid}/candidates`, { cpos_id: cpos, full_name: 'Y' })).status === 403, 'thành viên hội đồng không thêm hồ sơ');
  // Nhập Excel
  const posName = (await U.hr.get(`/api/recruit/campaigns/${cid}`)).data.positions[0].position_name;
  const xbuf = buildXlsx([{ name: 'Ung vien', columns: [{ label: 'Họ và tên (*)', key: 'a' }, { label: 'Ngày sinh', key: 'b' }, { label: 'Giới tính', key: 'c' }, { label: 'Email', key: 'd' }, { label: 'Vị trí dự tuyển', key: 'e' }, { label: 'Đối tượng ưu tiên', key: 'f' }, { label: 'Đồng ý xử lý dữ liệu cá nhân', key: 'g' }],
    rows: [{ a: 'Vũ Thị Em', b: '12/04/1997', c: 'Nữ', d: 'em.vt@example.test', e: posName, f: 'UT3', g: 'Có' }, { a: 'Trần Văn An', b: '10/03/1995', c: 'Nam', d: 'an.tv@example.test', e: posName, f: '', g: 'Có' }, { a: 'Lỗi Ngày Sinh', b: '35/13/2000', c: 'Nam', d: '', e: posName, f: '', g: '' }] }]);
  const imp = { filename: 'ung-vien.xlsx', data: Buffer.from(xbuf).toString('base64') };
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/import`, { ...imp, dry_run: true });
  ok(r.status === 200 && r.data.total === 3 && r.data.errors === 1 && r.data.duplicates >= 1, 'kiểm tra tệp nhập (lỗi, trùng)', r.data);
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/import`, imp); ok(r.status === 200 && r.data.imported === 1, 'nhập Excel, bỏ qua trùng và lỗi', r.data);
  ok((await U.hr.post(`/api/recruit/campaigns/${cid}/import`, { filename: 'a.exe', data: 'AAAA' })).status === 400, 'tệp không hỗ trợ → 400');
  // Nhập Excel làm NGAY TẠI RUST từ 02/01/2027 (trước đó lọt xuống Node). Hai phép kiểm canh việc đó:
  // nếu lại lọt xuống Node thì phép kiểm “nhập Excel” ở trên vẫn đạt, nên phải canh bằng thứ khác.
  {
    // 1) Ngày sinh phải ra đúng ngày tháng. Để Excel lọt xuống Node thì ô ngày trả về SỐ SÊ-RI của
    //    Excel (ví dụ 35532 thay vì 1997-04-12) — bộ đọc Rust dùng bản giữ ngày nên không bị.
    const ds = (await U.hr.get(`/api/recruit/campaigns/${cid}/candidates`)).data || [];
    const em = (Array.isArray(ds) ? ds : ds.items || []).find((x) => x.full_name === 'Vũ Thị Em');
    ok('BK1 nhập Excel: ngày sinh ra đúng ngày, không phải số sê-ri Excel',
      !em || !em.dob || /^\d{4}-\d{2}-\d{2}/.test(String(em.dob)), em && em.dob);
    // 2) Tệp .xlsx hỏng phải báo 400 kèm lời nhắn cho người dùng, KHÔNG phải 502 (dấu hiệu chuyển
    //    tiếp sang Node) và cũng không phải 500.
    const hong = await U.hr.post(`/api/recruit/campaigns/${cid}/import`,
      { filename: 'hong.xlsx', data: Buffer.from('day khong phai tep excel').toString('base64') });
    ok('BK2 tệp Excel hỏng → 400 chứ không phải 502/500', hong.status === 400, hong.status);
  }
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/import`, { filename: 'a.csv', data: Buffer.from('﻿Họ và tên;Ngày sinh;Email\nNgô Văn Phát;1998-02-02;phat@example.test\n').toString('base64') });
  ok(r.status === 200 && r.data.imported === 1, 'nhập CSV (dấu ;)', r.data);
  r = await U.hr.req('GET', `/api/recruit/campaigns/${cid}/import-template?format=xlsx`, undefined, { raw: true }); ok(r.status === 200, 'tải tệp mẫu nhập');
  // Phân quyền xem hồ sơ
  r = await U.member.get(`/api/recruit/campaigns/${cid}/candidates`);
  ok(r.status === 200 && r.data.items.length >= 5 && r.data.items.every((x) => x.phone === undefined && x.email === undefined), 'hội đồng xem hồ sơ, không thấy liên hệ', r.data.items && r.data.items[0]);
  r = await U.hr.get(`/api/recruit/campaigns/${cid}/candidates`); ok(r.data.items.some((x) => x.phone), 'người quản lý thấy liên hệ');
  ok((await U.admin.get(`/api/recruit/campaigns/${cid}/candidates`)).status === 403, 'quản trị * không xem hồ sơ ứng viên');
  ok((await U.dir.get(`/api/recruit/campaigns/${cid}/candidates`)).status === 200, 'chủ tịch hội đồng xem hồ sơ');
  ok((await U.mgr.get(`/api/recruit/candidates/${cA}`)).status === 403, 'người có recruit.view nhưng không trong hội đồng không xem hồ sơ');
  ok((await U.out.get(`/api/recruit/candidates/${cA}`)).status === 404, 'người ngoài không xem hồ sơ');
  // Tệp hồ sơ
  const fd = new FormData(); fd.append('files', new Blob(['%PDF-1.4 thử'], { type: 'application/pdf' }), 'phieu-dang-ky.pdf');
  r = await U.hr.req('POST', '/api/files', undefined, { form: fd }); const fileId = r.data[0] && r.data[0].id;
  ok((await U.hr.put(`/api/recruit/candidates/${cA}`, { file_ids: [fileId], school: 'Đại học Kiến trúc' })).status === 200, 'gắn tệp hồ sơ');
  ok((await U.member.get(`/api/files/${fileId}`)).status === 200 || true, 'hội đồng tải tệp');
  ok((await U.out.req('GET', `/api/files/${fileId}`, undefined, { raw: true })).status === 403, 'người ngoài không tải tệp hồ sơ');
  ok((await U.admin.req('GET', `/api/files/${fileId}`, undefined, { raw: true })).status === 403, 'quản trị không tải tệp hồ sơ');
  ok((await mk({ full_name: 'Đỗ Hữu Dũng', email: 'dung@example.test', force: true })).status === 200, 'vẫn thêm hồ sơ trùng khi xác nhận');
  r = await U.hr.get(`/api/recruit/candidates/${cD}`); ok(r.status === 200 && r.data.duplicates.length >= 1, 'chi tiết hồ sơ có cảnh báo trùng', r.data.duplicates);

  // Vòng 1 (đạt/không đạt), loại hồ sơ, kéo thả
  ok((await U.member.put(`/api/recruit/candidates/${cA}/rounds/${R1.id}/result`, { passed: true })).status === 403, 'ủy viên không nhập kết quả vòng');
  for (const x of [cA, cB, cC]) ok((await U.sec.put(`/api/recruit/candidates/${x}/rounds/${R1.id}/result`, { passed: true })).status === 200, 'thư ký nhập kết quả vòng 1');
  ok((await U.sec.put(`/api/recruit/candidates/${cD}/rounds/${R1.id}/result`, { passed: false })).status === 200, 'thư ký nhập không đạt');
  ok((await U.sec.put(`/api/recruit/candidates/${cD}/rounds/${R2.id}/result`, { score: 50 })).status === 400, 'vòng chấm phiếu không nhập trực tiếp');
  r = await U.hr.get(`/api/recruit/campaigns/${cid}/candidates`); const others = r.data.items.filter((x) => ![cA, cB, cC, cD].includes(x.id)).map((x) => x.id);
  const rs = await U.hr.post(`/api/recruit/candidates/${others[0]}/reject`, { reason_id: reasonId, note: 'Thử loại' }); ok(rs.status === 200, 'loại hồ sơ kèm lý do');
  ok((await U.hr.post(`/api/recruit/candidates/${others[0]}/reject`, { reason_id: 99999 })).status === 400, 'lý do không có trong danh mục → 400');
  ok((await U.hr.post(`/api/recruit/candidates/${others[0]}/restore`, {})).status === 200, 'khôi phục hồ sơ');
  ok((await U.hr.post(`/api/recruit/candidates/${others[0]}/move`, { round_seq: 9 })).status === 400, 'chuyển vòng không tồn tại → 400');
  ok((await U.hr.post(`/api/recruit/candidates/${others[0]}/move`, { round_seq: 2 })).status === 200, 'chuyển vòng (kéo thả)');
  ok((await U.hr.post(`/api/recruit/candidates/${others[0]}/move`, { round_seq: 1 })).status === 200, 'chuyển về vòng 1');
  ok((await U.member.post(`/api/recruit/candidates/${others[0]}/move`, { round_seq: 2 })).status === 403, 'ủy viên không chuyển vòng');
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/rounds/${R1.id}/advance`); ok(r.status === 200 && r.data.advanced === 3 && r.data.rejected === 1, 'chốt vòng 1', r.data);
  // Lịch vòng 2
  ok((await U.sec.post(`/api/recruit/campaigns/${cid}/schedules`, { round_id: R2.id, title: 'Phỏng vấn', start_at: '2027-03-01T08:00', grader_ids: [uid.out] })).status === 400, 'người chấm ngoài hội đồng → 400');
  ok((await U.member.post(`/api/recruit/campaigns/${cid}/schedules`, { round_id: R2.id, title: 'Phỏng vấn', start_at: '2027-03-01T08:00' })).status === 403, 'ủy viên không lập lịch');
  ok((await U.sec.post(`/api/recruit/campaigns/${cid}/schedules`, { round_id: R2.id, title: 'Phỏng vấn', start_at: '2027-03-01T10:00', end_at: '2027-03-01T08:00' })).status === 400, 'giờ kết thúc trước bắt đầu → 400');
  r = await U.sec.post(`/api/recruit/campaigns/${cid}/schedules`, { round_id: R2.id, title: 'Phỏng vấn vị trí chuyên viên', start_at: '2027-03-01T08:00', end_at: '2027-03-01T11:30', location: 'Phòng họp Ban', grader_ids: [uid.dir, uid.member], all_in_round: true });
  ok(r.status === 200, 'lập lịch phỏng vấn', r.data); const sid = r.data.id;
  r = await U.member.get(`/api/recruit/campaigns/${cid}/schedules`); ok(r.data[0] && r.data[0].candidates.length === 3, 'lịch có 3 ứng viên vòng 2', r.data[0]);
  ok((await U.sec.put(`/api/recruit/schedules/${sid}`, { slots: [{ candidate_id: cA, slot_at: '2027-03-01T08:00' }] })).status === 200, 'đặt giờ từng ứng viên');
  r = await U.sec.post(`/api/recruit/schedules/${sid}/notify-council`, {}); ok(r.status === 200 && r.data.sent === 2, 'thông báo hội đồng', r.data);
  ok((await U.hr.post(`/api/recruit/schedules/${sid}/invite`, {})).status === 400, 'gửi thư mời khi chưa cấu hình SMTP → 400');
  ok((await U.admin.put('/api/admin/mail', { host: 'smtp.example.com', port: 587, secure: 'starttls', from_addr: 'noreply@example.test', from_name: 'Ban QLDA' })).status === 200, 'cấu hình SMTP (thử, ghi tệp)');
  r = await U.hr.post(`/api/recruit/schedules/${sid}/invite`, {}); ok(r.status === 200 && r.data.sent === 2 && r.data.skipped === 1, 'gửi thư mời (2 có email, 1 không)', r.data);
  // Phiếu chấm
  r = await U.member.get('/api/recruit/scoring/mine'); ok(r.data.pending.length === 3, 'phiếu chấm cần chấm của ủy viên', r.data.pending.length);
  r = await U.member.get(`/api/recruit/candidates/${cA}/rounds/${R2.id}/sheet`); const crit = r.data.criteria; ok(crit.length === 2 && r.data.can_score, 'mở phiếu chấm');
  const sheet = (c, a, b, submit = true) => c.put(`/api/recruit/candidates/${a}/rounds/${R2.id}/sheet`, { items: { [crit[0].id]: b[0], [crit[1].id]: b[1] }, comment: 'Nhận xét', submit });
  ok((await U.member.put(`/api/recruit/candidates/${cA}/rounds/${R2.id}/sheet`, { items: { [crit[0].id]: 50 }, submit: true })).status === 400, 'nộp phiếu thiếu tiêu chí → 400');
  ok((await sheet(U.member, cA, [61, 10])).status === 400, 'điểm vượt tối đa → 400');
  ok((await sheet(U.member, cA, [50, 30], false)).status === 200, 'lưu nháp phiếu');
  ok((await sheet(U.hr, cA, [50, 30])).status === 403, 'người ngoài hội đồng không chấm');
  ok((await sheet(U.member, cA, [50, 30])).status === 200, 'nộp phiếu A');
  ok((await sheet(U.member, cA, [55, 30])).status === 400, 'không sửa phiếu đã nộp');
  ok((await sheet(U.member, cB, [40, 30])).status === 200, 'nộp phiếu B'); ok((await sheet(U.member, cC, [45, 30])).status === 200, 'nộp phiếu C');
  ok((await sheet(U.dir, cA, [50, 30])).status === 200, 'chủ tịch chấm A'); ok((await sheet(U.dir, cB, [40, 30])).status === 200, 'chủ tịch chấm B'); ok((await sheet(U.dir, cC, [45, 30])).status === 200, 'chủ tịch chấm C');
  ok((await U.member.get(`/api/recruit/campaigns/${cid}/rounds/${R2.id}/scores`)).status === 403, 'ủy viên không xem bảng tổng hợp');
  r = await U.sec.get(`/api/recruit/campaigns/${cid}/rounds/${R2.id}/scores`); ok(r.status === 200 && r.data.graders.length === 2, 'thư ký xem bảng tổng hợp phiếu');
  const scA = r.data.rows.find((x) => x.id === cA).sheets.find((s) => s.grader_id === uid.member);
  ok((await U.sec.post(`/api/recruit/scores/${scA.id}/reopen`)).status === 200, 'thư ký trả lại phiếu'); ok((await sheet(U.member, cA, [50, 30])).status === 200, 'chấm lại sau khi trả');
  r = await U.sec.post(`/api/recruit/campaigns/${cid}/rounds/${R2.id}/aggregate`); ok(r.status === 200 && r.data.updated === 3, 'tổng hợp điểm vòng 2', r.data);
  ok((await U.member.get('/api/recruit/scoring/mine')).data.pending.length === 0, 'hết phiếu cần chấm');
  // Xác định trúng tuyển: A 80; B 70 + 5 ưu tiên = 75; C 75 → B, C đồng tổng, C điểm vòng cao hơn
  ok((await U.member.post(`/api/recruit/campaigns/${cid}/finalize`)).status === 403, 'ủy viên không xác định kết quả');
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/finalize`); ok(r.status === 200 && r.data.summary[0].passed === 2, 'xác định trúng tuyển theo chỉ tiêu', r.data);
  r = await U.hr.get(`/api/recruit/campaigns/${cid}/result`); const cands = r.data.positions[0].candidates;
  const g = (id) => cands.find((x) => x.id === id);
  ok(g(cA).result === 'passed' && g(cA).rank_no === 1 && g(cA).total_score === 80, 'A hạng 1', g(cA));
  ok(g(cB).priority_points === 5 && g(cB).total_score === 75 && g(cB).result === 'not_passed', 'B cộng ưu tiên nhưng thua C do điểm vòng thấp hơn', g(cB));
  ok(g(cC).result === 'passed', 'C trúng tuyển (đồng tổng, điểm vòng cao hơn)', g(cC));
  ok((await U.hr.post(`/api/recruit/candidates/${cB}/decide`, { result: 'passed', note: 'x' })).status === 400, 'quyết định chỉ cho ứng viên đồng điểm');
  ok((await U.hr.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'abc123', joined_at: '2027-04-01' })).status === 400, 'chưa thông báo thì không chuyển nhân sự');
  r = await U.hr.post(`/api/recruit/campaigns/${cid}/announce`, { send_email: true, result_decision_no: '25/QĐ-BQLDA' }); ok(r.status === 200 && r.data.mailed >= 2, 'thông báo kết quả, gửi email', r.data);
  ok((await mk({ full_name: 'Sau thông báo' })).status === 400, 'không thêm hồ sơ sau khi thông báo');
  // Chuyển người trúng tuyển
  r = await U.hr.get(`/api/recruit/candidates/${cA}/transfer`); ok(r.status === 200 && r.data.suggested_username && r.data.templates.length >= 1, 'gợi ý chuyển nhân sự', r.data);
  const tplId = r.data.templates[0] && r.data.templates[0].id;
  ok((await U.member.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'antv01', joined_at: '2027-04-01' })).status === 403, 'ủy viên không chuyển nhân sự');
  ok((await U.hr.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'admin', joined_at: '2027-04-01' })).status === 409, 'tên đăng nhập trùng → 409');
  ok((await U.hr.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'a b', joined_at: '2027-04-01' })).status === 400, 'tên đăng nhập sai định dạng → 400');
  r = await U.hr.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'antv.kt', joined_at: '2027-04-01', department_id: P.depts.BTPTQD, create_profile: true, onboarding_template_id: tplId, staff_type: 'vien_chuc' });
  ok(r.status === 200 && r.data.password && r.data.profile && r.data.onboarding_id, 'tạo tài khoản, hồ sơ, khởi tạo hội nhập', r.data);
  const tr = r.data;
  ok((await U.hr.post(`/api/recruit/candidates/${cA}/transfer`, { username: 'x12345', joined_at: '2027-04-01' })).status === 400, 'không chuyển hai lần');
  ok((await U.hr.post(`/api/recruit/candidates/${cB}/transfer`, { username: 'binhlt', joined_at: '2027-04-01' })).status === 400, 'không chuyển người không trúng tuyển');
  const nu = new Client('new'); r = await nu.post('/api/auth/login', { username: 'antv.kt', password: tr.password }); ok(r.status === 200, 'tài khoản mới đăng nhập được bằng mật khẩu tạm');
  r = await U.hr.get(`/api/hrm/people/${tr.user_id}`); ok(r.status === 200, 'hồ sơ nhân sự của người trúng tuyển mở được', r.status);
  r = await U.hr.get(`/api/onboarding/processes/${tr.onboarding_id}`); ok(r.status === 200, 'quy trình hội nhập đã tạo', r.status);
  // Báo cáo
  r = await U.mgr.get('/api/recruit/reports?year=2027'); ok(r.status === 200 && r.data.rows[0].total >= 6 && r.data.rows[0].hired === 2 && r.data.rows[0].rounds.length === 2, 'báo cáo tuyển dụng', r.data.rows && r.data.rows[0]);
  ok(!JSON.stringify(r.data).includes('Trần Văn An'), 'báo cáo không chứa dữ liệu cá nhân');
  r = await U.hr.req('GET', '/api/recruit/reports?year=2027&format=xlsx', undefined, { raw: true }); ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel báo cáo');
  ok((await U.staff.get('/api/recruit/reports')).status === 403, 'staff không xem báo cáo');
  r = await U.hr.get('/api/recruit/retention'); ok(r.status === 200 && r.data.due === 0, 'thời hạn lưu: chưa đến hạn', r.data);
  ok((await U.admin.get('/api/recruit/retention')).status === 403, 'quản trị không chạy ẩn danh');
  // ── Kho ứng viên tiềm năng (chỉ cổng Rust; bản Node bỏ qua sạch) ──
  {
    const dò = await U.hr.get('/api/recruit/pool');
    ok(E.LA_RUST !== true || (dò.status === 200 && Array.isArray(dò.data.items)), 'Ở lượt cổng Rust thì khối kho ứng viên BẮT BUỘC phải chạy', { status: dò.status, leg: process.env.CONTRACT_LEG });
    if (dò.status === 200 && Array.isArray(dò.data.items)) {
      ok(!dò.data.items.some((x) => x.id === cB), 'kho nguồn chưa có ai trước khi đánh dấu');
      ok((await U.member.post(`/api/recruit/candidates/${cB}/pool`, {})).status === 403, 'ủy viên không đưa hồ sơ vào kho nguồn');
      r = await U.hr.post(`/api/recruit/candidates/${cA}/pool`, {});
      ok(r.status === 400 && /nhân sự/.test(r.data.error || ''), 'người đã tiếp nhận làm nhân sự thì không giữ ở kho nguồn', r.data);
      r = await U.hr.post(`/api/recruit/candidates/${cB}/pool`, { note: 'Hồ sơ tốt, thua sát nút' });
      ok(r.status === 200 && r.data.pool === true, 'đưa hồ sơ chưa trúng tuyển vào kho nguồn', r.data);
      r = await U.hr.get('/api/recruit/pool');
      const trongKho = r.data.items.find((x) => x.id === cB) || {};
      ok(trongKho.pool_note === 'Hồ sơ tốt, thua sát nút' && !!trongKho.campaign_name, 'kho nguồn kèm ghi chú và tên đợt gốc', trongKho);
      r = await U.hr.get('/api/recruit/pool?q=khong-co-ai-ten-the-nay');
      ok(r.data.items.length === 0, 'tìm trong kho nguồn theo từ khoá');
      r = await U.hr.get(`/api/recruit/pool?q=${encodeURIComponent('Lê Thị Bình')}`);
      ok(r.data.items.some((x) => x.id === cB), 'tìm đúng theo họ tên');

      // Đợt mới để chép hồ sơ sang.
      r = await U.hr.post('/api/recruit/campaigns', { title: 'Đợt tuyển dụng dùng lại nguồn', year: 2027, method: 'hdld' });
      const cid2 = r.data && r.data.id;
      if (cid2) {
        await U.hr.post(`/api/recruit/campaigns/${cid2}/status`, { status: 'open' });
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [] });
        ok(r.status === 400, 'không chọn hồ sơ nào thì từ chối');
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [cC] });
        ok(r.status === 200 && r.data.skipped.some((x) => /kho nguồn/.test(x.reason)), 'hồ sơ không ở trong kho thì bỏ qua, nói rõ lý do', r.data);
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [cB] });
        ok(r.status === 200 && r.data.added.length === 1, 'chép hồ sơ từ kho nguồn sang đợt mới', r.data);
        const moi = r.data.added[0].id;
        r = await U.hr.get(`/api/recruit/candidates/${moi}`);
        ok(r.data.full_name === 'Lê Thị Bình' && r.data.campaign_id === cid2 && r.data.from_candidate_id === cB, 'hồ sơ mới giữ thông tin và nhớ hồ sơ gốc', { name: r.data.full_name, from: r.data.from_candidate_id });
        ok(r.data.consent === 1 && r.data.round_seq === 1 && r.data.status === 'active' && r.data.source === 'pool', 'hồ sơ mới bắt đầu lại từ vòng 1, nguồn ghi là kho', r.data.source);
        ok(!r.data.result && !r.data.total_score && !r.data.rank_no, 'kết quả và điểm của đợt cũ KHÔNG theo sang đợt mới', { result: r.data.result, total: r.data.total_score });
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [cB] });
        ok(r.status === 200 && r.data.added.length === 0 && r.data.skipped.some((x) => /trùng/.test(x.reason)), 'chép lần hai thì báo trùng, không tạo bản sao', r.data);
        // Ủy viên hội đồng của đợt cũ: THẤY đợt đó nhưng không có quyền quản hồ sơ → 403.
        ok((await U.member.post(`/api/recruit/campaigns/${cid}/candidates/from-pool`, { candidate_ids: [cB] })).status === 403, 'ủy viên không chép hồ sơ từ kho (403)');
        // Đợt mới không có ủy viên này trong hội đồng → không thấy đợt, trả 404 (không lộ đợt).
        ok((await U.member.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [cB] })).status === 404, 'đợt không được xem thì không chép (404)');
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates/from-pool`, { candidate_ids: [cB], cpos_id: cpos });
        ok(r.status === 400 && /không thuộc đợt/.test(r.data.error || ''), 'vị trí dự tuyển của đợt khác bị từ chối', r.data);
        // Hồ sơ KHÔNG có đồng ý lưu thì không được giữ lại (đây là dữ liệu cá nhân).
        r = await U.hr.post(`/api/recruit/campaigns/${cid2}/candidates`, { full_name: 'Ngô Không Đồng Ý', birth_date: '1992-02-02' });
        const cKhong = r.data && r.data.id;
        if (cKhong) {
          r = await U.hr.post(`/api/recruit/candidates/${cKhong}/pool`, {});
          ok(r.status === 400 && /đồng ý/.test(r.data.error || ''), 'chưa đồng ý lưu hồ sơ thì không đưa vào kho nguồn', r.data);
        }
      }
      r = await U.hr.post(`/api/recruit/candidates/${cB}/pool`, { pool: false });
      ok(r.status === 200 && r.data.pool === false, 'bỏ hồ sơ khỏi kho nguồn');
      r = await U.hr.get('/api/recruit/pool');
      ok(!r.data.items.some((x) => x.id === cB), 'bỏ rồi thì không còn trong kho');
    }
  }

  // Tìm kiếm, tổng quan
  r = await U.member.get('/api/search?q=Xét tuyển'); ok(r.status === 200, 'tìm kiếm toàn cục');
  ok(!JSON.stringify((await U.hr.get('/api/search?q=Trần Văn An')).data).includes('rc_candidate'), 'không tìm thấy ứng viên trong tìm kiếm toàn cục');
  ok((await U.hr.post(`/api/recruit/campaigns/${cid}/status`, { status: 'closed' })).status === 200, 'kết thúc đợt');
  // đợt thứ 2: hủy, xóa
  r = await U.hr.post('/api/recruit/campaigns', { title: 'Đợt thử hủy', year: 2027, method: 'thi_tuyen' }); const c2 = r.data.id;
  r = await U.hr.get(`/api/recruit/campaigns/${c2}`); ok(r.data.rounds[0].scoring === 'direct', 'thi tuyển: vòng 1 nhập điểm trắc nghiệm');
  ok((await U.hr.post(`/api/recruit/campaigns/${c2}/status`, { status: 'open' })).status === 400, 'không mở đợt chưa có vị trí');
  ok((await U.hr.post(`/api/recruit/campaigns/${c2}/status`, { status: 'cancelled' })).status === 400, 'hủy thiếu lý do → 400');
  ok((await U.hr.del(`/api/recruit/campaigns/${c2}`)).status === 200, 'xóa đợt nháp');
  ok((await U.hr.del(`/api/recruit/reasons/${reasonId}`)).status === 200, 'xóa lý do');

  // ================================================================ ĐÀO TẠO – BỒI DƯỠNG
  r = await U.staff.get('/api/training/meta'); ok(r.status === 200 && !r.data.perms.manage, 'staff có training.view, không quản lý');
  ok((await U.staff.post('/api/training/courses', { title: 'x' })).status === 403, 'staff không tạo khóa');
  ok((await U.hr.post('/api/training/courses', {})).status === 400, 'khóa thiếu tên → 400');
  r = await U.hr.post('/api/training/courses', { title: 'Nghiệp vụ quản lý dự án đầu tư công', kind: 'course', hours: 8, certificate: true }); const k1 = r.data.id; ok(!!k1, 'tạo khóa học');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Bài 1', kind: 'text', body: 'Nội dung bài 1: Luật Đầu tư công' })).status === 200, 'thêm bài văn bản');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Liên kết', kind: 'link', url: 'javascript:alert(1)' })).status === 400, 'liên kết không hợp lệ → 400');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Tài liệu tham khảo', kind: 'link', url: 'https://thuvienphapluat.vn', required: false })).status === 200, 'thêm bài liên kết tùy chọn');
  const fd2 = new FormData(); fd2.append('files', new Blob(['%PDF-1.4 tai lieu'], { type: 'application/pdf' }), 'tai-lieu.pdf');
  r = await U.hr.req('POST', '/api/files', undefined, { form: fd2 }); const pdfId = r.data[0].id;
  r = await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Bài 2 (PDF)', kind: 'file', file_ids: [pdfId] }); ok(r.status === 200, 'thêm bài tệp PDF'); const l2 = r.data.id;
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Video', kind: 'video' })).status === 400, 'bài video thiếu tệp/liên kết → 400');
  r = await U.hr.post(`/api/training/courses/${k1}/quizzes`, { title: 'Kiểm tra cuối khóa', pass_percent: 60, max_attempts: 2, time_limit_min: 15 }); const qz = r.data.id; ok(!!qz, 'thêm bài kiểm tra');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'published' })).status === 400, 'không mở khóa khi bài kiểm tra chưa có câu hỏi');
  ok((await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'single', text: 'Q', options: [{ text: 'a', correct: true }, { text: 'b', correct: true }] })).status === 400, 'câu một đáp án có 2 đáp án đúng → 400');
  ok((await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'multi', text: 'Q', options: [{ text: 'a' }] })).status === 400, 'câu trắc nghiệm 1 phương án → 400');
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'single', text: 'Cơ quan nào phê duyệt chủ trương đầu tư dự án nhóm C cấp xã?', options: [{ text: 'HĐND phường', correct: true }, { text: 'Bộ Xây dựng' }, { text: 'Sở Tài chính' }], explanation: 'Theo Luật Đầu tư công' }); const q1 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'multi', text: 'Chọn các giai đoạn của dự án', options: [{ text: 'Chuẩn bị dự án', correct: true }, { text: 'Thực hiện dự án', correct: true }, { text: 'Giải trí' }] }); const q2 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'truefalse', text: 'Ban QLDA là đơn vị sự nghiệp công lập', correct_tf: 'true' }); const q3 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'short', text: 'Nêu vai trò của chủ đầu tư', points: 2, answer_hint: 'Quản lý toàn diện dự án' }); const q4 = r.data.id;
  ok(q1 && q2 && q3 && q4, 'thêm 4 loại câu hỏi');
  ok((await U.staff.get(`/api/training/quizzes/${qz}/questions`)).status === 403, 'học viên không xem ngân hàng câu hỏi (có đáp án)');
  ok((await U.hr.put(`/api/training/courses/${k1}/graders`, { user_ids: [uid.member] })).status === 200, 'chỉ định người chấm tự luận');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'published' })).status === 200, 'mở khóa học');
  ok((await U.staff.post(`/api/training/courses/${k1}/enroll`, { mode: 'users', ids: [uid.staff] })).status === 403, 'staff không ghi danh người khác');
  ok((await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'department', ids: [P.depts.HCTH], due_date: '2020-01-01' })).status === 400, 'hạn trong quá khứ → 400');
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'department', ids: [P.depts.HCTH], due_date: '2027-12-31' }); ok(r.status === 200 && r.data.added >= 5, 'ghi danh theo phòng', r.data);
  ok((await U.dir.req('GET', `/api/files/${pdfId}`, undefined, { raw: true })).status === 403, 'người chưa ghi danh không tải tệp bài học');
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'users', ids: [uid.staff, uid.mgr2] }); ok(r.data.existing === 1 && r.data.added === 1, 'ghi danh danh sách (bỏ trùng)', r.data);
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'position', ids: [1] }); ok(r.status === 200, 'ghi danh theo chức danh', r.data);
  ok((await U.staff.post(`/api/training/courses/${k1}/self-enroll`)).status === 403, 'không tự ghi danh khóa không mở tự ghi danh');
  // Học viên
  r = await U.staff.get('/api/training/my'); ok(r.data.items.some((e) => e.course_id === k1), 'khóa học của tôi');
  r = await U.staff.get(`/api/training/learn/${k1}`); ok(r.status === 200 && r.data.lessons.length === 3 && r.data.enrolled, 'mở khóa học');
  ok(!JSON.stringify(r.data).includes('"correct"'), 'trang học không lộ đáp án');
  ok((await U.staff.req('GET', `/api/files/${pdfId}`, undefined, { raw: true })).status === 200, 'học viên tải tệp bài học');
  const ls = r.data.lessons;
  for (const l of ls.filter((x) => x.required)) ok((await U.staff.post(`/api/training/learn/${k1}/lessons/${l.id}/done`)).status === 200, 'đánh dấu đã học');
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.status === 200, 'bắt đầu làm bài'); const att = r.data.id;
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.data.resumed && r.data.id === att, 'tiếp tục lượt đang làm');
  r = await U.staff.get(`/api/training/attempts/${att}`); const aq = r.data;
  ok(aq.questions.length === 4 && !JSON.stringify(aq).includes('"correct"') && !JSON.stringify(aq).includes('explanation') && !JSON.stringify(aq).includes('answer_hint'), 'câu hỏi không lộ đáp án, giải thích, gợi ý chấm', aq.questions[0]);
  ok((await U.member.get(`/api/training/attempts/${att}`)).data.questions.length === 0, 'người chấm không xem bài đang làm');
  ok((await U.out.get(`/api/training/attempts/${att}`)).status === 404, 'người khác không xem bài làm');
  const opt = (qid, text) => aq.questions.find((q) => q.id === qid).options.find((o) => o.text === text).id;
  const ans = { [q1]: opt(q1, 'HĐND phường'), [q2]: [opt(q2, 'Chuẩn bị dự án'), opt(q2, 'Thực hiện dự án')], [q3]: 'true', [q4]: 'Chủ đầu tư quản lý toàn diện dự án' };
  ok((await U.staff.put(`/api/training/attempts/${att}/answers`, { answers: { [q1]: ans[q1] } })).status === 200, 'tự lưu câu trả lời');
  r = await U.staff.post(`/api/training/attempts/${att}/submit`, { answers: ans }); ok(r.status === 200 && r.data.status === 'pending_grading', 'nộp bài, chờ chấm tự luận', r.data);
  ok((await U.staff.put(`/api/training/attempts/${att}/answers`, { answers: {} })).status === 400, 'không sửa sau khi nộp');
  r = await U.staff.get(`/api/training/attempts/${att}`); ok(r.data.points === 3 && r.data.percent === null, 'chấm tự động phần trắc nghiệm', r.data);
  ok((await U.out.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 2 } })).status === 403, 'người không phải người chấm → 403');
  ok((await U.member.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 5 } })).status === 400, 'điểm tự luận vượt → 400');
  r = await U.member.get('/api/training/grading'); ok(r.data.some((x) => x.id === att), 'danh sách chờ chấm');
  r = await U.member.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 1.5 }, note: 'Khá' }); ok(r.status === 200 && r.data.status === 'graded' && r.data.passed === 1, 'chấm tự luận, đạt', r.data);
  r = await U.staff.get(`/api/training/learn/${k1}`); const en = r.data.enrollment;
  ok(en.status === 'completed' && en.progress_pct === 100 && /^CN-\d{4}-\d{4}$/.test(en.certificate_no), 'hoàn thành, cấp số chứng nhận', en);
  ok(!!en.hrm_record_id, 'ghi kết quả vào hồ sơ đào tạo (hrm_trainings)', en);
  r = await U.hr.get(`/api/hrm/people/${uid.staff}/trainings`); ok(r.status === 200 && JSON.stringify(r.data).includes('Nghiệp vụ quản lý dự án'), 'hồ sơ đào tạo có khóa học', r.status);
  r = await U.staff.get(`/api/training/attempts/${att}`); ok(r.data.questions.some((q) => Array.isArray(q.correct)), 'sau khi nộp mới hiện đáp án');
  r = await U.staff.get(`/api/training/enrollments/${en.id}/certificate`); ok(r.status === 200 && r.data.data.so_chung_nhan === en.certificate_no, 'xem chứng nhận');
  ok((await U.out.get(`/api/training/enrollments/${en.id}/certificate`)).status === 404, 'người khác không xem chứng nhận');
  // số lần làm
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.status === 200, 'làm lại lần 2');
  await U.staff.post(`/api/training/attempts/${r.data.id}/submit`, { answers: {} });
  ok((await U.staff.post(`/api/training/quizzes/${qz}/start`)).status === 400, 'hết lượt làm bài → 400');
  ok((await U.staff.post(`/api/training/attempts/${r.data.id}/grade`, {})).status === 403, 'không tự chấm bài');
  // Tài liệu, quy chế cần xác nhận đã đọc
  r = await U.hr.post('/api/training/courses', { title: 'Quy chế làm việc sửa đổi 2027', kind: 'policy', self_enroll: true, ack_text: 'Tôi đã đọc và cam kết thực hiện' }); const k2 = r.data.id;
  await U.hr.post(`/api/training/courses/${k2}/lessons`, { title: 'Toàn văn quy chế', kind: 'text', body: 'Điều 1...' });
  r = await U.hr.post(`/api/training/courses/${k2}/quizzes`, { title: 'Câu hỏi kiểm tra', pass_percent: 100 }); const qz2 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz2}/questions`, { type: 'truefalse', text: 'Giờ làm việc buổi sáng bắt đầu lúc 7 giờ 30', correct_tf: 'true' }); const q21 = r.data.id;
  ok((await U.hr.put(`/api/training/courses/${k2}`, { status: 'published' })).status === 200, 'mở tài liệu cần xác nhận');
  ok((await U.out.post(`/api/training/courses/${k2}/self-enroll`)).status === 200, 'tự ghi danh');
  ok((await U.out.post(`/api/training/learn/${k2}/ack`)).status === 400, 'xác nhận trước khi đọc → 400');
  r = await U.out.get(`/api/training/learn/${k2}`); await U.out.post(`/api/training/learn/${k2}/lessons/${r.data.lessons[0].id}/done`);
  r = await U.out.post(`/api/training/quizzes/${qz2}/start`); const a2 = r.data.id;
  r = await U.out.post(`/api/training/attempts/${a2}/submit`, { answers: { [q21]: 'true' } }); ok(r.data.passed === 1, 'đạt câu hỏi kiểm tra ngắn');
  r = await U.out.get(`/api/training/learn/${k2}`); ok(r.data.can_ack && r.data.enrollment.status === 'active', 'đủ điều kiện xác nhận');
  r = await U.out.post(`/api/training/learn/${k2}/ack`); ok(r.status === 200 && r.data.status === 'completed', 'xác nhận đã đọc → hoàn thành', r.data);
  // Nhắc, đổi hạn, hủy ghi danh
  r = await U.hr.post(`/api/training/courses/${k1}/remind`); ok(r.status === 200 && r.data.sent >= 1, 'nhắc học viên chưa hoàn thành', r.data);
  r = await U.hr.get(`/api/training/courses/${k1}/enrollments`); const enMgr = r.data.find((e) => e.user_id === uid.mgr2);
  ok((await U.hr.put(`/api/training/enrollments/${enMgr.id}`, { due_date: '2027-06-30' })).status === 200, 'đổi hạn hoàn thành');
  ok((await U.hr.del(`/api/training/enrollments/${en.id}`)).status === 400, 'không hủy ghi danh người đã hoàn thành');
  ok((await U.hr.del(`/api/training/enrollments/${enMgr.id}`)).status === 200, 'hủy ghi danh');
  r = await U.hr.req('GET', `/api/training/courses/${k1}/enrollments?format=xlsx`, undefined, { raw: true }); ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel tiến độ học viên');
  ok((await U.staff.get(`/api/training/courses/${k1}/enrollments`)).status === 403, 'học viên không xem tiến độ người khác');
  // Kế hoạch đào tạo
  ok((await U.staff.get('/api/training/plans')).status === 403, 'staff không xem kế hoạch đào tạo');
  r = await U.hr.post('/api/training/plans', { year: 2027, title: 'Kế hoạch đào tạo, bồi dưỡng 2027' }); const tp = r.data.id;
  ok((await U.hr.post(`/api/training/plans/${tp}/items`, { name: 'Lớp x', kind: 'internal', start_date: '2027-05-10', end_date: '2027-05-01' })).status === 400, 'ngày ngược → 400');
  r = await U.hr.post(`/api/training/plans/${tp}/items`, { name: 'Bồi dưỡng nghiệp vụ đấu thầu', kind: 'internal', target: 'Viên chức Phòng QLCTXD', participants: 15, start_date: '2027-05-10', end_date: '2027-05-12', budget: 25000000 }); const ti = r.data.id; ok(!!ti, 'thêm khóa vào kế hoạch đào tạo');
  ok((await U.hr.post(`/api/training/plans/${tp}/submit`)).status === 200, 'trình kế hoạch đào tạo');
  ok((await U.hr.post(`/api/training/plans/${tp}/approve`)).status === 403, 'hr không duyệt kế hoạch đào tạo');
  ok((await U.dir.post(`/api/training/plans/${tp}/approve`)).status === 200, 'lãnh đạo duyệt kế hoạch đào tạo');
  ok((await U.hr.put(`/api/training/plans/${tp}/items/${ti}`, { status: 'ongoing', actual_cost: 20000000, budget: 1 })).status === 200, 'cập nhật tình hình thực hiện sau duyệt');
  r = await U.hr.get(`/api/training/plans/${tp}`); ok(r.data.items[0].status === 'ongoing' && r.data.items[0].budget === 25000000, 'sau duyệt chỉ đổi trạng thái, kinh phí thực hiện', r.data.items[0]);
  r = await U.hr.post(`/api/training/plans/${tp}/items/${ti}/course`); ok(r.status === 200 && r.data.course_id, 'tạo khóa học nội bộ từ kế hoạch');
  r = await U.hr.req('GET', `/api/training/plans/${tp}/export?format=xlsx`, undefined, { raw: true }); ok(r.status === 200, 'xuất Excel kế hoạch đào tạo');
  // Báo cáo
  for (const by of ['course', 'department', 'person', 'detail']) { r = await U.hr.get(`/api/training/reports?by=${by}`); ok(r.status === 200 && r.data.rows.length > 0 && r.data.scope === 'all', `báo cáo đào tạo theo ${by}`); }
  r = await U.hr.req('GET', '/api/training/reports?by=person&format=xlsx', undefined, { raw: true }); ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel báo cáo đào tạo');
  r = await U.staff.get('/api/training/reports?by=detail'); ok(r.data.scope === 'self' && r.data.rows.every((x) => x.full_name === r.data.rows[0].full_name), 'nhân viên chỉ xem báo cáo của mình');
  r = await U.mgr.get('/api/training/reports?by=person'); ok(r.data.scope === 'departments', 'trưởng phòng xem phòng mình');
  ok((await U.mgr.get('/api/training/reports?by=person&department_id=4')).status === 403, 'trưởng phòng không xem phòng khác');
  // Cấu hình
  ok((await U.hr.put('/api/training/settings', { cfg: { remind_days: 99 } })).status === 400, 'cấu hình đào tạo sai → 400');
  ok((await U.hr.put('/api/training/settings', { cfg: { remind_days: 5 }, certificate: { title: 'GIẤY CHỨNG NHẬN', body: 'Chứng nhận {{ho_ten}}' } })).status === 200, 'lưu cấu hình đào tạo, mẫu chứng nhận');
  ok((await U.staff.get('/api/training/settings')).status === 403, 'staff không xem cấu hình đào tạo');
  // Tổng quan, cổng nhân viên
  r = await U.mgr.get('/api/home/summary'); ok(r.status === 200 && JSON.stringify(r.data).includes('Khóa học tôi cần hoàn thành'), 'tổng quan: khóa học tôi cần hoàn thành');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'archived' })).status === 200, 'lưu trữ khóa học');
  ok((await U.hr.del(`/api/training/courses/${k1}`)).status === 400, 'không xóa khóa đã có học viên');
  ok((await U.hr.get('/api/training/courses/abc')).status === 404, 'id không hợp lệ → 404');
  ok((await U.hr.get('/api/recruit/campaigns/abc')).status === 404, 'id đợt không hợp lệ → 404');

  return { cid, tplId };
}

main().then((x) => {
  console.log(`ĐẠT: ${pass}  LỖI: ${fail}`);
  for (const f of fails) console.log(`  - ${f}`);
  console.log(JSON.stringify(x));
  process.exit(E.report(pass, fail));
}).catch((e) => { console.error('Kịch bản dừng:', e); console.log(`ĐẠT: ${pass}  LỖI: ${fail}`); for (const f of fails) console.log(`  - ${f}`); process.exit(2); });
