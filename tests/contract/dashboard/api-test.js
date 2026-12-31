'use strict';
// Hợp đồng API phân hệ Bảng điều hành. Chạy trên thư mục dữ liệu trống: node tests/contract/run.mjs dashboard
const { Client, check, summary, E } = require('../news-drive-chat/client');

(async () => {
  const U = await E.personas();
  const director = await new Client().login(U.director.username);
  const mgr = await new Client().login(U.mgr.username);
  const staff = await new Client().login(U.staff.username);
  const staff2 = await new Client().login(U.staff2.username);
  const admin = await new Client().login('admin', E.env.ADMIN_PW);
  const anon = new Client();
  let r;

  console.log('\n--- Xác thực và phân quyền');
  for (const p of ['/api/dashboard', '/api/dashboard/widgets', '/api/dashboard/boards']) {
    r = await anon.get(p);
    check(`Chưa đăng nhập ${p}: 401`, r.status === 401, r.status);
  }
  r = await staff.get('/api/dashboard');
  check('Nhân viên không có quyền bảng điều hành: 403', r.status === 403, r.status);
  r = await staff.get('/api/dashboard/widgets');
  check('Thư viện widget theo quyền', r.status === 200 && r.data.length === 9 && r.data.find((w) => w.key === 'my_work').available && !r.data.find((w) => w.key === 'docs').available, r.data);

  console.log('\n--- Số liệu tổng hợp');
  r = await director.get('/api/dashboard');
  check('Ban Giám đốc xem toàn Ban', r.status === 200 && r.data.scope.all === true && r.data.scope.label === 'Toàn Ban', r.data);
  const d = r.data;
  for (const k of ['tasks', 'requests', 'workflow', 'docs', 'meetings', 'timeoff']) {
    check(`Phần "${k}" có số liệu, không lỗi`, d[k] && !d[k].error, d[k]);
  }
  check('Công việc: tổng, 12 tuần, liên kết', d.tasks.totals.open >= 0 && d.tasks.trend.length === 12 && d.tasks.trend[0].link.startsWith('/tasks?') && d.tasks.links.open.includes('status=open'), d.tasks);
  check('Đề xuất: đủ tổng và liên kết', ['pending', 'overdue', 'returned', 'submitted', 'approved', 'rejected'].every((k) => typeof d.requests.totals[k] === 'number') && d.requests.links.overdue === '/requests?scope=overdue', d.requests);
  check('Quy trình: tổng và mẫu', ['active', 'overdue', 'done', 'failed'].every((k) => typeof d.workflow.totals[k] === 'number') && Array.isArray(d.workflow.templates), d.workflow);
  check('Văn bản: tổng và liên kết', typeof d.docs.totals.due_soon === 'number' && d.docs.links.overdue.startsWith('/docs/incoming'), d.docs);
  check('Lịch họp: 7 ngày', d.meetings.days.length === 7 && d.meetings.link === '/meetings', d.meetings);
  check('Nghỉ phép: quân số và liên kết', d.timeoff.headcount > 0 && d.timeoff.link === '/timeoff/calendar', d.timeoff);
  r = await director.get('/api/dashboard?from=2026-05-01&to=2026-04-01');
  check('Ngày bắt đầu sau ngày kết thúc: 400', r.status === 400, r.data);
  r = await director.get(`/api/dashboard?department_id=${U.depts.HCTH}`);
  check('Lọc theo một phòng', r.status === 200 && r.data.scope.department_id === U.depts.HCTH && r.data.tasks.rows.length === 1, r.data.scope);
  r = await mgr.get('/api/dashboard');
  check('Trưởng phòng chỉ xem phòng mình', r.status === 200 && r.data.scope.all === false && r.data.scope.departments.some((x) => x.id === U.depts.HCTH), r.data.scope);
  r = await mgr.get(`/api/dashboard?department_id=${U.depts.KHTC}`);
  check('Trưởng phòng xem phòng khác: 403', r.status === 403, r.status);

  console.log('\n--- Bảng tùy chỉnh');
  r = await staff.post('/api/dashboard/boards', { name: 'Bảng thử hợp đồng', widgets: [{ key: 'my_work', size: 'full' }, { key: 'tasks_by_dept' }, { key: 'xxx' }], share_users: [director.user.id] });
  check('Nhân viên tạo bảng', r.status === 200 && r.data.id, r.data);
  const bid = r.data.id;
  r = await staff.post('/api/dashboard/boards', { name: '' });
  check('Tên bảng trống: 400', r.status === 400, r.status);
  r = await staff.post('/api/dashboard/boards', { name: 'x', preset: 'sai' });
  check('Kỳ mặc định không hợp lệ: 400', r.status === 400, r.status);
  r = await staff.post('/api/dashboard/boards', { name: 'x', widgets: 'sai' });
  check('Danh sách widget sai kiểu: 400', r.status === 400, r.status);
  r = await staff.req('POST', '/api/dashboard/boards', { name: 'x' }, { headers: { 'X-Requested-With': '' } });
  check('Thiếu header chống CSRF: 403', r.status === 403, r.status);
  r = await staff.get(`/api/dashboard/boards/${bid}`);
  check('Widget lạ bị loại, chủ bảng được sửa', r.status === 200 && r.data.widgets.length === 2 && r.data.can_edit && r.data.preset === 'month', r.data);
  r = await staff.get(`/api/dashboard/boards/${bid}/data`);
  check('Không có quyền số liệu: ẩn số, vẫn có việc cần xử lý', r.status === 200 && Array.isArray(r.data.my_work) && !r.data.my_work_error && r.data.dashboard === null && r.data.dashboard_error, r.data);
  // "Việc cần tôi xử lý" phải là ĐÚNG các thẻ không phải thẻ thông tin của /api/home/summary,
  // theo quyền của chính người xem. Buộc hai đường (tính tại chỗ / hỏi Node) không được lệch nhau.
  const work = r.data.my_work;
  const hs = await staff.get('/api/home/summary');
  const mongDoi = [];
  for (const kh of (Array.isArray(hs.data) ? hs.data : [])) {
    for (const c of (kh.cards || [])) {
      if (c.kind === 'info') continue;
      mongDoi.push({ module: kh.module, label: c.label, value: c.value, icon: c.icon || kh.icon });
    }
  }
  const gon = (x) => JSON.stringify(x.map((c) => ({ module: c.module, label: c.label, value: c.value, icon: c.icon })));
  check('Việc cần tôi xử lý khớp đúng thẻ của trang chủ', hs.status === 200 && work.length > 0 && gon(work) === gon(mongDoi), { soThe: work.length, work, mongDoi });
  r = await director.get(`/api/dashboard/boards/${bid}/data`);
  check('Người được chia sẻ thấy số liệu theo quyền của mình', r.status === 200 && r.data.dashboard && r.data.dashboard.scope.all === true, r.data.dashboard_error);
  r = await director.put(`/api/dashboard/boards/${bid}`, { name: 'Sửa' });
  check('Người được chia sẻ không sửa được: 403', r.status === 403, r.status);
  r = await director.del(`/api/dashboard/boards/${bid}`);
  check('Người được chia sẻ không xóa được: 403', r.status === 403, r.status);
  r = await staff2.get(`/api/dashboard/boards/${bid}`);
  check('Người không được chia sẻ: 404', r.status === 404, r.status);
  r = await admin.get(`/api/dashboard/boards/${bid}`);
  check('Quản trị không vượt quyền bảng của người khác: 404', r.status === 404, r.status);
  r = await staff.put(`/api/dashboard/boards/${bid}`, { share_depts: [U.depts.HCTH], widgets: [{ key: 'kpi_tiles', size: 'full' }], description: 'Mô tả' });
  check('Sửa bảng, chia sẻ cho phòng', r.status === 200, r.data);
  r = await staff2.get('/api/dashboard/boards');
  check('Người cùng phòng thấy bảng, không sửa được', r.data.some((b) => b.id === bid && !b.can_edit && b.name === 'Bảng thử hợp đồng' && b.description === 'Mô tả'), r.data);
  r = await staff.del(`/api/dashboard/boards/${bid}`);
  check('Xóa bảng', r.status === 200, r.data);
  r = await staff.get(`/api/dashboard/boards/${bid}`);
  check('Bảng đã xóa: 404', r.status === 404, r.status);

  process.exit(summary() ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
