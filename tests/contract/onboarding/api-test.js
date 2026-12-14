'use strict';
// Hợp đồng API phân hệ Hội nhập – nghỉ việc. Chạy trên thư mục dữ liệu trống: node tests/contract/run.mjs onboarding
const { Client, check, summary, E } = require('../news-drive-chat/client');

(async () => {
  const U = await E.personas();
  const hr = await new Client().login(U.hr.username);
  const staff = await new Client().login(U.staff.username);   // nhân sự của quy trình thử
  const other = await new Client().login(U.mgrKt.username);   // phòng khác, ngoài phạm vi
  const anon = new Client();
  let r;
  const B = '/api/onboarding';

  console.log('\n--- Quyền cơ bản');
  check('Chưa đăng nhập: 401', (await anon.get(`${B}/templates`)).status === 401);
  r = await staff.get(`${B}/meta`);
  check('Meta: nhân viên không có quyền quản lý', r.status === 200 && r.data.perms.manage === false && !!r.data.kinds.onboard, r.data);
  r = await hr.get(`${B}/meta`);
  check('Meta: HR có quyền quản lý', r.data.perms.manage === true && r.data.default_form_fields.length > 5, r.data.perms);
  check('Nhân viên không tạo mẫu (403)', (await staff.post(`${B}/templates`, { kind: 'onboard', name: 'x' })).status === 403);
  check('Nhân viên không chạy nhắc thử việc (403)', (await staff.post(`${B}/probation/run`)).status === 403);

  console.log('\n--- Mẫu quy trình');
  check('Thiếu tên mẫu: 400', (await hr.post(`${B}/templates`, { kind: 'onboard' })).status === 400);
  r = await hr.post(`${B}/templates`, { kind: 'onboard', name: 'Mẫu thử hợp đồng', description: 'thử' });
  check('Tạo mẫu', r.status === 200 && r.data.id, r.data);
  const tid = r.data.id;
  r = await hr.put(`${B}/templates/${tid}`, { active: false });
  check('Tắt mẫu', r.status === 200, r.data);
  r = await staff.get(`${B}/templates/${tid}`);
  check('Mẫu đã tắt: nhân viên không thấy (404)', r.status === 404, r.status);
  await hr.put(`${B}/templates/${tid}`, { active: true });
  r = await hr.get(`${B}/templates/${tid}`);
  check('Bật lại mẫu, giữ nguyên tên và mô tả', !!r.data.active && r.data.name === 'Mẫu thử hợp đồng' && r.data.description === 'thử', r.data);
  r = await hr.post(`${B}/templates/${tid}/items`, { title: 'Đầu mục cho quản lý', owner_type: 'user', owner_user_id: U.hr.id, due_days: 2 });
  check('Thêm đầu mục người cụ thể', r.status === 200 && r.data.id, r.data);
  const i1 = r.data.id;
  r = await hr.post(`${B}/templates/${tid}/items`, { title: 'Đọc nội quy', owner_type: 'employee', item_kind: 'read_ack' });
  check('Thêm đầu mục đọc tài liệu', r.status === 200, r.data);
  const i2 = r.data.id;
  check('Đường dẫn tài liệu sai: 400', (await hr.post(`${B}/templates/${tid}/items`, { title: 'x', owner_type: 'employee', doc_url: 'javascript:alert(1)' })).status === 400);
  check('Đổi thứ tự đầu mục', (await hr.post(`${B}/templates/${tid}/reorder`, { ids: [i2, i1] })).status === 200);
  r = await hr.get(`${B}/templates/${tid}`);
  check('Thứ tự mới được lưu', r.data.items.map((x) => x.id).join() === `${i2},${i1}`, r.data.items.map((x) => x.id));
  r = await hr.post(`${B}/templates/${tid}/copy`);
  check('Sao chép mẫu', r.status === 200 && r.data.id !== tid, r.data);
  check('Xóa mẫu bản sao', (await hr.del(`${B}/templates/${r.data.id}`)).status === 200);
  r = await hr.get(`${B}/templates/${tid}/preview?employee_id=${U.staff.id}&start_date=2026-12-14`);
  check('Xem trước: 2 đầu mục, hạn tính theo ngày làm việc', r.status === 200 && r.data.items.length === 2 && r.data.items.some((x) => x.due_date === '2026-12-16'), r.data.items);

  console.log('\n--- Quy trình');
  r = await hr.post(`${B}/processes`, { template_id: tid, employee_id: U.staff.id, start_date: '2026-12-14' });
  check('Khởi tạo quy trình', r.status === 200 && r.data.items === 2, r.data);
  const pid = r.data.id;
  check('Trùng quy trình đang chạy: 409', (await hr.post(`${B}/processes`, { template_id: tid, employee_id: U.staff.id, start_date: '2026-12-14' })).status === 409);
  r = await staff.get(`${B}/processes/${pid}`);
  check('Nhân sự xem quy trình của mình', r.status === 200 && r.data.items.length === 2 && r.data.can.manage === false, r.data);
  const ack = r.data.items.find((x) => x.item_kind === 'read_ack');
  const task = r.data.items.find((x) => x.item_kind !== 'read_ack');
  check('Người ngoài phạm vi không xem được (403)', (await other.get(`${B}/processes/${pid}`)).status === 403);
  r = await hr.put(`${B}/processes/${pid}`, { probation_end: '2027-02-14' });
  check('Đặt ngày hết thử việc', r.status === 200, r.data);
  await hr.put(`${B}/processes/${pid}`, { note: 'ghi chú thử' });
  r = await hr.get(`${B}/processes/${pid}`);
  check('Sửa ghi chú không làm mất ngày hết thử việc', r.data.probation_end === '2027-02-14' && r.data.note === 'ghi chú thử', [r.data.probation_end, r.data.note]);
  r = await hr.get(`${B}/processes?format=csv&q=`);
  check('Xuất CSV', r.status === 200 && typeof r.data === 'string' && r.data.includes('Tiến độ (%)'), String(r.data).slice(0, 120));
  r = await hr.get(`${B}/counts`);
  check('Số đếm quy trình', r.status === 200 && r.data.all >= 1, r.data);

  console.log('\n--- Đầu mục');
  check('Người khác không xác nhận thay (403)', (await hr.post(`${B}/items/${ack.id}/ack`)).status === 403);
  check('Nhân sự bắt đầu đầu mục đọc', (await staff.post(`${B}/items/${ack.id}/start`)).status === 200);
  check('Nhân sự xác nhận đã đọc', (await staff.post(`${B}/items/${ack.id}/ack`)).status === 200);
  check('Đổi hạn sai định dạng: 400', (await hr.put(`${B}/items/${task.id}`, { due_date: 'mai' })).status === 400);
  r = await hr.post(`${B}/processes/${pid}/items`, { title: 'Phát sinh', due_date: '2026-12-31' });
  check('Thêm đầu mục phát sinh', r.status === 200 && r.data.id, r.data);
  const extra = r.data.id;
  check('Bỏ qua thiếu lý do: 400', (await hr.post(`${B}/items/${extra}/skip`)).status === 400);
  check('Bỏ qua đầu mục', (await hr.post(`${B}/items/${extra}/skip`, { reason: 'không cần' })).status === 200);
  check('Mở lại đầu mục', (await hr.post(`${B}/items/${extra}/reopen`)).status === 200);
  check('Hoàn thành đầu mục chưa giao việc', (await hr.post(`${B}/items/${extra}/done`, { note: 'xong' })).status === 200);
  r = await hr.get(`${B}/processes/${pid}`);
  check('Tiến độ 2/3 = 67%', r.data.pct === 67, [r.data.pct, r.data.progress]);
  check('Hủy thiếu lý do: 400', (await hr.post(`${B}/processes/${pid}/cancel`)).status === 400);
  check('Hủy quy trình', (await hr.post(`${B}/processes/${pid}/cancel`, { reason: 'thử xong' })).status === 200);
  check('Hủy lần hai: 400', (await hr.post(`${B}/processes/${pid}/cancel`, { reason: 'x' })).status === 400);

  console.log('\n--- Cấu hình');
  r = await hr.put(`${B}/settings`, { probation_remind_days: 10 });
  check('Lưu cấu hình', r.status === 200, r.data);
  r = await hr.get(`${B}/settings`);
  check('Đọc lại cấu hình', r.data.probation_remind_days === 10, r.data);
  r = await hr.post(`${B}/probation/run`);
  check('Chạy nhắc hết thử việc', r.status === 200 && typeof r.data.sent === 'number', r.data);

  process.exit(summary() ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
