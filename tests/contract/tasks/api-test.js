// Kiểm thử API phân hệ Công việc (đợt 3). node api-test.js
const { login, ok, summary, BASE, E } = require('./lib');
const { readXlsx } = require(E.repoPath('server/lib/xlsx.js'));
const PW = E.env.DEFAULT_PW; const NPW = E.env.TEST_PW;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const T0 = today();
// Thời điểm "đã qua nhưng vẫn trong hôm nay", theo giờ địa phương giống máy chủ (SQLite 'localtime').
// Không dùng mốc gắn cứng: "hôm nay 00:05" nằm ở TƯƠNG LAI nếu cổng kiểm chạy vào mấy phút đầu ngày,
// còn hôm qua thì lại trước ngày bắt đầu của việc.
function truocDayHaiPhut() {
  const d = new Date(Date.now() - 2 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const moc2p = truocDayHaiPhut();
(async () => {
  const admin = await login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  // Người thử chọn theo vai trò (không gắn tên đăng nhập): quản lý HCTH, 2 nhân viên HCTH, phụ trách KHTC (phòng khác), Giám đốc
  const P0 = await E.personas();
  const N = { mgr: P0.mgr.username, s1: P0.staff.username, s2: P0.staff2.username, kt: P0.mgrKt.username, dir: P0.director.username };
  const users = (await admin.get('/api/directory/users')).data;
  const U = (n) => users.find((u) => u.username === n).id;
  const mgr = await login(N.mgr, PW, NPW);     // Phụ trách phòng HCTH, quản lý trực tiếp của s1, s2
  const s1 = await login(N.s1, PW, NPW);       // nhân viên
  const s2 = await login(N.s2, PW, NPW);       // nhân viên
  const kt = await login(N.kt, PW, NPW);       // phụ trách kế toán (phòng khác)
  const dir = await login(N.dir, PW, NPW);     // Giám đốc
  let r;

  console.log('== Cấu hình chung');
  r = await mgr.get('/api/tasks/config'); ok(r.status === 200 && r.data.code_prefix === 'CV', 'GET config', r.data);
  r = await mgr.put('/api/tasks/config', { require_due: true }); ok(r.status === 403, 'PUT config bị từ chối với người không có quyền', r.status);
  r = await admin.put('/api/tasks/config', { code_prefix: '12' }); ok(r.status === 400, 'PUT config tiền tố sai', r.data);
  r = await admin.put('/api/tasks/config', { hours_per_day: 8, spi_warn: 0.9 }); ok(r.status === 200, 'PUT config hợp lệ', r.data);

  console.log('== Nhãn');
  r = await mgr.post('/api/tasks/labels', { name: 'Hồ sơ GPMB', tone: 'orange' }); ok(r.status === 200, 'Tạo nhãn', r.data); const L1 = r.data.id;
  r = await mgr.post('/api/tasks/labels', { name: 'hồ sơ gpmb' }); ok(r.status === 400, 'Nhãn trùng tên bị chặn');
  r = await s1.post('/api/tasks/labels', { name: 'Văn bản', tone: 'blue' }); ok(r.status === 200, 'Nhân viên tạo nhãn', r.data); const L2 = r.data.id;
  r = await s1.post('/api/tasks/labels', { name: 'X', tone: 'pink' }); ok(r.status === 400, 'Màu nhãn sai bị chặn');
  r = await s1.del(`/api/tasks/labels/${L1}`); ok(r.status === 403, 'Không xóa nhãn của người khác');
  r = await s1.put(`/api/tasks/labels/${L2}`, { name: 'Văn bản đi' }); ok(r.status === 200, 'Sửa nhãn của mình');
  r = await mgr.get('/api/tasks/labels'); ok(r.status === 200 && r.data.length >= 2, 'Danh sách nhãn');

  console.log('== Dự án, tùy chọn, trường tùy chỉnh');
  r = await mgr.post('/api/tasks/projects', { name: 'Dự án thử nghiệm A', members: [U(N.s1), U(N.s2)], start_date: T0, end_date: addDays(T0, 60), sections: ['Chuẩn bị', 'Thực hiện'] });
  ok(r.status === 200, 'Tạo dự án', r.data); const P = r.data.id;
  r = await mgr.get(`/api/tasks/projects/${P}`); ok(r.status === 200 && Array.isArray(r.data.fields) && r.data.can_upload === true, 'Chi tiết dự án có fields, can_upload', r.data);
  const SEC = r.data.sections.map((s) => s.id);
  r = await s1.put(`/api/tasks/projects/${P}/settings`, { lock_result: 1 }); ok(r.status === 403, 'Thành viên không sửa tùy chọn dự án');
  r = await mgr.put(`/api/tasks/projects/${P}/settings`, { dep_mode: 'warn', weight_mode: 'hours' }); ok(r.status === 200, 'Quản lý sửa tùy chọn dự án');
  r = await mgr.put(`/api/tasks/projects/${P}/settings`, { dep_mode: 'xyz' }); ok(r.status === 400, 'Tùy chọn sai bị chặn');
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Loại hồ sơ', type: 'select', options: [] }); ok(r.status === 400, 'Trường chọn thiếu lựa chọn bị chặn');
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Loại hồ sơ', type: 'select', options: ['Thẩm định', 'Phê duyệt'], show_in_list: 1 }); ok(r.status === 200, 'Tạo trường chọn một'); const F_SEL = r.data.id;
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Số tờ trình', type: 'text', required: 1, cond_field_id: F_SEL, cond_values: ['Phê duyệt'] }); ok(r.status === 200, 'Tạo trường có điều kiện + bắt buộc'); const F_TXT = r.data.id;
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Sai', type: 'text', cond_field_id: F_TXT, cond_values: ['x'] }); ok(r.status === 400, 'Điều kiện theo trường không phải kiểu chọn bị chặn');
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Sai2', type: 'text', cond_field_id: F_SEL, cond_values: ['Không có'] }); ok(r.status === 400, 'Giá trị điều kiện không thuộc lựa chọn bị chặn');
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Giá trị (đồng)', type: 'money', show_in_list: 1 }); ok(r.status === 200, 'Tạo trường tiền'); const F_MON = r.data.id;
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Hạng mục', type: 'multiselect', options: ['Đền bù', 'Tái định cư', 'Hỗ trợ'] }); ok(r.status === 200, 'Tạo trường chọn nhiều'); const F_MUL = r.data.id;
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Đã ký', type: 'checkbox' }); ok(r.status === 200, 'Tạo trường ô đánh dấu'); const F_CHK = r.data.id;
  r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name: 'Người thẩm định', type: 'user' }); ok(r.status === 200, 'Tạo trường người dùng'); const F_USR = r.data.id;
  for (const [name, type] of [['Thông tin thêm', 'heading'], ['Số lượng', 'int'], ['Diện tích', 'decimal'], ['Ngày trình', 'date'], ['Giờ họp', 'datetime'], ['Ghi chú dài', 'textarea'], ['Hồ sơ kèm', 'file']]) {
    r = await mgr.post(`/api/tasks/projects/${P}/fields`, { name, type }); ok(r.status === 200, `Tạo trường ${type}`, r.data);
  }
  r = await s1.post(`/api/tasks/projects/${P}/fields`, { name: 'X', type: 'text' }); ok(r.status === 403, 'Thành viên không tạo trường');
  r = await mgr.put(`/api/tasks/fields/${F_TXT}`, { help: 'Ghi số tờ trình đã trình ký' }); ok(r.status === 200, 'Sửa trường');
  r = await mgr.put(`/api/tasks/fields/${F_SEL}`, { cond_field_id: F_TXT, cond_values: ['x'] }); ok(r.status === 400, 'Chặn điều kiện sai');
  r = await mgr.get(`/api/tasks/projects/${P}/fields`); ok(r.status === 200 && r.data.length === 13, 'Danh sách trường', r.data.length);
  const allFields = r.data;
  r = await mgr.post(`/api/tasks/projects/${P}/fields/order`, { ids: allFields.map((f) => f.id).reverse() }); ok(r.status === 200, 'Sắp xếp trường');

  console.log('== Giao việc trong dự án với trường tùy chỉnh');
  r = await mgr.post('/api/tasks', { title: 'Lập hồ sơ thẩm định', assignee_id: U(N.s1), project_id: P, section_id: SEC[0], start_date: T0, due_date: addDays(T0, 5), fields: { [F_SEL]: 'Phê duyệt' } });
  ok(r.status === 400 && /Số tờ trình/.test(r.data.error), 'Thiếu trường bắt buộc (điều kiện thỏa) bị chặn', r.data);
  r = await mgr.post('/api/tasks', { title: 'Lập hồ sơ thẩm định', assignee_id: U(N.s1), project_id: P, section_id: SEC[0], start_date: T0, due_date: addDays(T0, 5), estimated_hours: 16, is_important: 1, labels: [L1],
    fields: { [F_SEL]: 'Phê duyệt', [F_TXT]: 'TTr-01', [F_MON]: '1500000', [F_MUL]: ['Đền bù', 'Hỗ trợ'], [F_CHK]: true, [F_USR]: U(N.s2) } });
  ok(r.status === 200 && /^CV-\d{6}$/.test(r.data.code), 'Giao việc có trường tùy chỉnh, trả mã CV', r.data); const T1 = r.data.id;
  r = await mgr.post('/api/tasks', { title: 'Sai tiền', assignee_id: U(N.s1), project_id: P, fields: { [F_MON]: 'abc' } }); ok(r.status === 400, 'Giá trị tiền sai bị chặn');
  r = await mgr.post('/api/tasks', { title: 'Sai chọn', assignee_id: U(N.s1), project_id: P, fields: { [F_SEL]: 'Không có' } }); ok(r.status === 400, 'Giá trị chọn sai bị chặn');
  r = await mgr.post('/api/tasks', { title: 'Trình phê duyệt', assignee_id: U(N.s2), project_id: P, section_id: SEC[1], start_date: addDays(T0, 6), due_date: addDays(T0, 10), estimated_hours: 8, fields: { [F_SEL]: 'Thẩm định', [F_TXT]: 'bỏ vì ẩn' } });
  ok(r.status === 200, 'Giao việc 2 (trường ẩn theo điều kiện được bỏ)', r.data); const T2 = r.data.id;
  r = await mgr.post('/api/tasks', { title: 'Công bố kết quả', assignee_id: U(N.s1), project_id: P, start_date: addDays(T0, 11), due_date: addDays(T0, 12) }); const T3 = r.data.id;
  ok(r.status === 200, 'Giao việc 3');
  r = await mgr.get(`/api/tasks/${T1}`);
  ok(r.status === 200 && r.data.field_values[F_MON] === 1500000 && r.data.field_values[F_CHK] === true && r.data.field_values[F_MUL].length === 2 && r.data.code, 'Chi tiết có giá trị trường', r.data.field_values);
  ok(r.data.label_ids.includes(L1) && r.data.is_important === 1 && r.data.estimated_hours === 16, 'Chi tiết có nhãn, cờ, định mức');
  r = await mgr.get(`/api/tasks/${T2}`); ok(r.status === 200 && r.data.field_values[F_TXT] === undefined, 'Trường ẩn không lưu giá trị', r.data.field_values);
  r = await mgr.get(`/api/tasks?project_id=${P}&with_fields=1&status=`); ok(r.status === 200 && r.data.find((t) => t.id === T1).cf[F_SEL] === 'Phê duyệt', 'Danh sách dự án có cột trường tùy chỉnh');
  r = await mgr.get(`/api/tasks?project_id=${P}&status=&cf_${F_SEL}=${encodeURIComponent('Phê duyệt')}`); ok(r.status === 200 && r.data.length === 1 && r.data[0].id === T1, 'Lọc theo trường chọn một', r.data.length);
  r = await mgr.get(`/api/tasks?project_id=${P}&status=&cf_${F_MUL}=${encodeURIComponent('Hỗ trợ')}`); ok(r.status === 200 && r.data.length === 1, 'Lọc theo trường chọn nhiều');
  r = await mgr.get(`/api/tasks?project_id=${P}&status=&cf_${F_CHK}=0`); ok(r.status === 200 && r.data.length === 2, 'Lọc ô đánh dấu = không', r.data.length);
  r = await s1.put(`/api/tasks/${T1}/fields`, { fields: { [F_SEL]: 'Phê duyệt', [F_TXT]: '' } }); ok(r.status === 400, 'Người chủ trì xóa trường bắt buộc bị chặn');
  r = await s1.put(`/api/tasks/${T1}/fields`, { fields: { [F_TXT]: 'TTr-02' } }); ok(r.status === 200 && r.data.changed.length === 1, 'Người chủ trì cập nhật trường', r.data);
  r = await s2.put(`/api/tasks/${T1}/fields`, { fields: { [F_TXT]: 'x' } }); ok(r.status === 403, 'Thành viên khác không sửa trường');
  r = await mgr('GET', `/api/tasks?project_id=${P}&status=&format=xlsx`, undefined, { raw: true });
  ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')) && r.buf.length > 1000, 'Xuất Excel danh sách dự án (có trường tùy chỉnh)');
  { const sh = readXlsx(r.buf)[0]; ok(sh.rows[0].includes('Loại hồ sơ') && sh.rows[0].includes('Mã'), 'Tệp xuất có cột trường tùy chỉnh', sh.rows[0]); }

  console.log('== Mã công việc, tìm kiếm');
  const code1 = `CV-${String(T1).padStart(6, '0')}`;
  r = await mgr.get(`/api/tasks?q=${code1}&status=`); ok(r.status === 200 && r.data.length === 1 && r.data[0].id === T1, 'Tìm theo mã CV', r.data.length);
  r = await mgr.get(`/api/tasks?q=%23${T1}&status=`); ok(r.status === 200 && r.data.some((t) => t.id === T1), 'Tìm theo #id');
  r = await mgr.get(`/api/tasks?q=${encodeURIComponent('Hồ sơ GPMB')}&status=`); ok(r.status === 200 && r.data.some((t) => t.id === T1), 'Tìm theo tên nhãn');
  r = await mgr.get(`/api/tasks?label_id=${L1}&status=`); ok(r.status === 200 && r.data.length === 1, 'Lọc theo nhãn');
  r = await mgr.get(`/api/search?q=${code1}`); ok(r.status === 200 && JSON.stringify(r.data).includes(code1), 'Tìm kiếm toàn cục theo mã', JSON.stringify(r.data).slice(0, 200));

  console.log('== Phụ thuộc');
  r = await mgr.post(`/api/tasks/${T2}/deps`, { predecessor_id: T1, type: 'FS', lag_days: 0 }); ok(r.status === 200, 'Thêm phụ thuộc T1 trước T2', r.data); const D1 = r.data.id;
  r = await mgr.post(`/api/tasks/${T2}/deps`, { predecessor_id: T1 }); ok(r.status === 400, 'Phụ thuộc trùng bị chặn');
  r = await mgr.post(`/api/tasks/${T3}/deps`, { predecessor_id: T2, type: 'SS', lag_days: 1 }); ok(r.status === 200, 'Thêm phụ thuộc T2 trước T3 (SS)');
  r = await mgr.post(`/api/tasks/${T1}/deps`, { predecessor_id: T3 }); ok(r.status === 400 && /vòng lặp/.test(r.data.error), 'Phát hiện vòng lặp', r.data);
  r = await mgr.post(`/api/tasks/${T1}/deps`, { predecessor_id: T1 }); ok(r.status === 400, 'Tự phụ thuộc bị chặn');
  r = await mgr.post(`/api/tasks/${T2}/deps`, { predecessor_id: T1, type: 'XX' }); ok(r.status === 400, 'Kiểu phụ thuộc sai bị chặn');
  r = await s2.post(`/api/tasks/${T2}/deps`, { predecessor_id: T3 }); ok(r.status === 403, 'Người chủ trì không thiết lập phụ thuộc');
  r = await mgr.get(`/api/tasks/deps?project_id=${P}`); ok(r.status === 200 && r.data.length === 2, 'Danh sách phụ thuộc dự án');
  r = await mgr.get(`/api/tasks/deps?ids=${T1},${T2},${T3}`); ok(r.status === 200 && r.data.length === 2, 'Phụ thuộc theo danh sách id');
  r = await kt.get(`/api/tasks/deps?project_id=${P}`); ok(r.status === 404, 'Người ngoài dự án không xem phụ thuộc');
  r = await s2.post(`/api/tasks/${T2}/start`); ok(r.status === 200 && r.data.warnings.length === 1, 'Chế độ cảnh báo: bắt đầu sai thứ tự được phép kèm cảnh báo', r.data);
  await mgr.put(`/api/tasks/projects/${P}/settings`, { dep_mode: 'block', dep_auto_shift: 1 });
  r = await s1.post(`/api/tasks/${T3}/start`); ok(r.status === 200, 'SS: T2 đã bắt đầu nên T3 bắt đầu được', r.data);
  r = await s2.post(`/api/tasks/${T2}/submit`, { result: 'Xong' }); ok(r.status === 400 && /phụ thuộc/.test(r.data.error), 'Chế độ chặn: hoàn thành T2 khi T1 chưa xong bị chặn', r.data);
  r = await mgr.put(`/api/tasks/${T1}`, { due_date: addDays(T0, 8) }); ok(r.status === 200 && r.data.shifted.some((x) => x.id === T2), 'Tự dời ngày việc sau khi việc trước đổi hạn', r.data);
  r = await mgr.get(`/api/tasks/${T2}`); ok(r.data.start_date === addDays(T0, 8), 'Ngày bắt đầu T2 đã dời', r.data.start_date);
  ok(r.data.predecessors.length === 1 && r.data.successors.length === 1, 'Chi tiết có việc trước/sau');
  r = await mgr.put(`/api/tasks/deps/${D1}`, { lag_days: 1 }); ok(r.status === 200, 'Sửa số ngày trễ', r.data);
  r = await mgr.get(`/api/tasks/${T2}`); ok(r.data.start_date === addDays(T0, 9), 'Dời thêm theo số ngày trễ', r.data.start_date);

  console.log('== Bắt buộc hạn, mô tả; khóa kết quả; sửa ngày hoàn thành');
  await mgr.put(`/api/tasks/projects/${P}/settings`, { require_due: 1, require_description: 1 });
  r = await mgr.post('/api/tasks', { title: 'Thiếu hạn', assignee_id: U(N.s1), project_id: P, description: 'x' }); ok(r.status === 400 && /hạn/.test(r.data.error), 'Bắt buộc hạn', r.data);
  r = await mgr.post('/api/tasks', { title: 'Thiếu mô tả', assignee_id: U(N.s1), project_id: P, due_date: addDays(T0, 3) }); ok(r.status === 400 && /mô tả/.test(r.data.error), 'Bắt buộc mô tả', r.data);
  r = await mgr.put(`/api/tasks/${T3}`, { due_date: null }); ok(r.status === 400, 'Không xóa hạn khi dự án bắt buộc');
  await mgr.put(`/api/tasks/projects/${P}/settings`, { require_due: 0, require_description: 0, dep_mode: 'warn' });
  r = await mgr.post('/api/tasks', { title: 'Việc tự làm', assignee_id: U(N.mgr), project_id: P, due_date: addDays(T0, 2), require_approval: 0 }); const T4 = r.data.id;
  r = await mgr.post(`/api/tasks/${T4}/submit`, { result: 'Đã xong' }); ok(r.status === 200 && r.data.status === 'done', 'Tự hoàn thành việc của mình', r.data);
  r = await mgr.post(`/api/tasks/${T4}/completed-at`, { completed_at: `${T0} 08:00` }); ok(r.status === 400, 'Sửa ngày hoàn thành thiếu lý do bị chặn');
  r = await s1.post(`/api/tasks/${T4}/completed-at`, { completed_at: `${T0} 08:00`, reason: 'x' }); ok(r.status === 403 || r.status === 404, 'Người khác không sửa ngày hoàn thành', r.status);
  r = await mgr.post(`/api/tasks/${T4}/completed-at`, { completed_at: `${addDays(T0, 3)} 08:00`, reason: 'x' }); ok(r.status === 400, 'Ngày hoàn thành ở tương lai bị chặn');
  r = await mgr.post(`/api/tasks/${T4}/completed-at`, { completed_at: moc2p, reason: 'Hoàn thành lúc nãy, cập nhật trễ' }); ok(r.status === 200, 'Sửa ngày hoàn thành có lý do', r.data);
  r = await mgr.get(`/api/tasks/${T4}`); ok(r.data.completion_edits.length === 1 && r.data.actual_done_at.startsWith(moc2p) && r.data.history.some((h) => h.action === 'completed_at'), 'Lưu lịch sử sửa ngày hoàn thành', r.data.completion_edits);
  r = await mgr.post('/api/tasks', { title: 'Việc giao cho nhân viên 2', assignee_id: U(N.s2), project_id: P, due_date: addDays(T0, 2), require_approval: 0 });
  const T5 = r.data.id;
  await mgr.put(`/api/tasks/projects/${P}/settings`, { lock_result: 1 });
  r = await s2.post(`/api/tasks/${T5}/submit`, { result: 'Xong' }); ok(r.status === 200 && r.data.status === 'done', 'Hoàn thành T5');
  r = await s2.put(`/api/tasks/${T5}/labels`, { labels: [L2] }); ok(r.status === 403, 'Khóa kết quả: người chủ trì không sửa nhãn việc đã xong', r.status);
  r = await s2.get(`/api/tasks/${T5}`); ok(r.data.locked === true && r.data.perm.work === false, 'Chi tiết báo khóa', { l: r.data.locked, p: r.data.perm });
  r = await mgr.post(`/api/tasks/${T5}/reopen`); ok(r.status === 200, 'Quản lý dự án vẫn mở lại được khi khóa', r.data);
  await mgr.put(`/api/tasks/projects/${P}/settings`, { lock_result: 0 });

  console.log('== Nhãn, cờ trên công việc');
  r = await s1.put(`/api/tasks/${T1}/labels`, { labels: [L1, L2] }); ok(r.status === 200 && r.data.labels.length === 2, 'Người chủ trì gắn nhãn');
  r = await s2.put(`/api/tasks/${T1}/flags`, { is_urgent: 1 }); ok(r.status === 403, 'Người ngoài việc không đổi cờ');
  r = await s1.put(`/api/tasks/${T1}/flags`, { is_urgent: 1, is_important: 1 }); ok(r.status === 200, 'Đổi cờ khẩn cấp, quan trọng');
  r = await s1.get('/api/tasks/matrix?scope=mine'); ok(r.status === 200 && r.data.quadrants.do.some((t) => t.id === T1), 'Ma trận Eisenhower: ô Làm ngay', r.data.counts);
  r = await s1.get('/api/tasks/matrix?scope=all'); ok(r.status === 403, 'Ma trận toàn cơ quan bị từ chối với nhân viên');
  r = await mgr.get(`/api/tasks?flag=both&status=`); ok(r.status === 200 && r.data.some((t) => t.id === T1), 'Lọc theo cờ');

  console.log('== Tổng quan, hoạt động, báo cáo tiến độ');
  r = await s2.get(`/api/tasks/projects/${P}/overview`); ok(r.status === 200 && r.data.total >= 5 && r.data.members.length >= 2, 'Tổng quan dự án', r.data && { total: r.data.total, members: r.data.members && r.data.members.length });
  r = await kt.get(`/api/tasks/projects/${P}/overview`); ok(r.status === 404, 'Người ngoài không xem tổng quan');
  r = await mgr.get(`/api/tasks/projects/${P}/activity?limit=5`); ok(r.status === 200 && r.data.items.length === 5 && r.data.more === true, 'Hoạt động dự án có phân trang', r.data.items && r.data.items.length);
  r = await mgr.get(`/api/tasks/projects/${P}/activity?limit=5&before=${encodeURIComponent(r.data.next_before)}`); ok(r.status === 200 && r.data.items.length > 0, 'Hoạt động trang sau');
  r = await mgr.get(`/api/tasks/projects/${P}/activity?kind=project`); ok(r.status === 200 && r.data.items.every((x) => x.kind === 'project') && r.data.items.length > 0, 'Lọc hoạt động theo loại');
  r = await mgr.get(`/api/tasks/projects/${P}/progress?as_of=${addDays(T0, 4)}`);
  ok(r.status === 200 && r.data.summary && typeof r.data.summary.actual_pct === 'number' && r.data.members.length >= 2 && r.data.weight_mode === 'hours', 'Báo cáo tiến độ JSON', r.data.summary);
  ok(r.data.summary && r.data.summary.planned_pct !== null && r.data.summary.planned_end, 'Có % kế hoạch và ngày kết thúc kế hoạch', r.data.summary);
  r = await mgr('GET', `/api/tasks/projects/${P}/progress?format=xlsx`, undefined, { raw: true }); ok(r.status === 200 && r.buf.length > 1000, 'Báo cáo tiến độ xuất Excel');
  { const sh = readXlsx(r.buf); ok(sh.length === 3 && sh[2].rows.length >= 6, 'Excel tiến độ có 3 trang', sh.map((s) => s.name)); }

  console.log('== Thảo luận dự án (bình luận chung)');
  r = await s1.post('/api/comments', { entity: 'task_project', entity_id: P, body: 'Đề nghị các anh chị cập nhật tiến độ' }); ok(r.status === 200, 'Thành viên thảo luận dự án', r.data);
  r = await kt.post('/api/comments', { entity: 'task_project', entity_id: P, body: 'x' }); ok(r.status === 403, 'Người ngoài không thảo luận');
  r = await mgr.get(`/api/comments?entity=task_project&entity_id=${P}`); ok(r.status === 200 && r.data.length === 1, 'Đọc thảo luận');

  console.log('== Tài liệu dự án');
  r = await s1.post(`/api/tasks/projects/${P}/folders`, { name: 'Hồ sơ pháp lý' }); ok(r.status === 200, 'Tạo thư mục'); const FD = r.data.id;
  r = await s1.post(`/api/tasks/projects/${P}/folders`, { name: 'hồ sơ pháp lý' }); ok(r.status === 400, 'Thư mục trùng tên bị chặn');
  r = await kt.post(`/api/tasks/projects/${P}/folders`, { name: 'X' }); ok(r.status === 404, 'Người ngoài không tạo thư mục');
  const fd = new FormData(); fd.append('files', new Blob([Buffer.from('Noi dung tai lieu thu nghiem')], { type: 'text/plain' }), 'tai-lieu.txt');
  const up = await fetch(`${BASE}/api/files`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: s1.cookie() }, body: fd });
  const upj = await up.json(); ok(up.status === 200 && upj[0].id, 'Tải tệp tạm', upj); const FILE = upj[0].id;
  r = await s2.post(`/api/tasks/projects/${P}/docs`, { file_ids: [FILE], folder_id: FD }); ok(r.status === 400, 'Không gắn tệp của người khác');
  r = await s1.post(`/api/tasks/projects/${P}/docs`, { file_ids: [FILE], folder_id: FD }); ok(r.status === 200 && r.data.count === 1, 'Gắn tệp vào tài liệu dự án', r.data);
  r = await s2.get(`/api/tasks/projects/${P}/docs`); ok(r.status === 200 && r.data.files.length === 1 && r.data.files[0].folder_id === FD && r.data.folders[0].file_count === 1, 'Danh sách tài liệu, thư mục', r.data);
  r = await s2('GET', `/api/files/${FILE}`, undefined, { raw: true }); ok(r.status === 200, 'Thành viên tải tài liệu dự án');
  r = await kt('GET', `/api/files/${FILE}`, undefined, { raw: true }); ok(r.status === 403, 'Người ngoài không tải tài liệu dự án');
  r = await mgr.del(`/api/tasks/folders/${FD}`); ok(r.status === 400, 'Không xóa thư mục còn tệp');
  r = await s1.put(`/api/tasks/projects/${P}/docs/${FILE}`, { folder_id: null }); ok(r.status === 200, 'Chuyển tệp ra thư mục gốc');
  r = await s2.put(`/api/tasks/folders/${FD}`, { name: 'Đổi' }); ok(r.status === 403, 'Thành viên khác không đổi tên thư mục người khác');
  r = await s1.put(`/api/tasks/folders/${FD}`, { name: 'Pháp lý' }); ok(r.status === 200, 'Đổi tên thư mục');
  r = await mgr.del(`/api/tasks/folders/${FD}`); ok(r.status === 200, 'Xóa thư mục rỗng');
  r = await s2.del(`/api/files/${FILE}`); ok(r.status === 403, 'Thành viên khác không xóa tài liệu');
  r = await mgr.del(`/api/files/${FILE}`); ok(r.status === 200, 'Quản lý dự án xóa tài liệu', r.data);

  console.log('== Chế độ xem đã lưu');
  r = await s1.post('/api/tasks/views', { name: 'Việc gấp của tôi', config: { filters: { scope: 'mine', flag: 'urgent' }, columns: ['code', 'title', 'due'], group_by: 'status' } }); ok(r.status === 200, 'Lưu chế độ xem'); const V1 = r.data.id;
  r = await s1.post('/api/tasks/views', { name: 'Dự án A', scope: 'project', project_id: P, config: { columns: ['title', `cf_${F_SEL}`] } }); ok(r.status === 200, 'Lưu chế độ xem dự án');
  r = await kt.post('/api/tasks/views', { name: 'X', scope: 'project', project_id: P, config: {} }); ok(r.status === 404, 'Không lưu chế độ xem cho dự án không xem được');
  r = await s1.post('/api/tasks/views', { name: '', config: {} }); ok(r.status === 400, 'Tên chế độ xem bắt buộc');
  r = await s1.post(`/api/tasks/views/${V1}/duplicate`); ok(r.status === 200, 'Nhân bản chế độ xem'); const V2 = r.data.id;
  r = await s1.put(`/api/tasks/views/${V2}`, { name: 'Đổi tên' }); ok(r.status === 200, 'Đổi tên chế độ xem');
  r = await s2.put(`/api/tasks/views/${V2}`, { name: 'Hack' }); ok(r.status === 404, 'Không sửa chế độ xem của người khác');
  r = await s1.get('/api/tasks/views'); ok(r.status === 200 && r.data.length === 2 && r.data[0].config.columns, 'Danh sách chế độ xem của tôi', r.data.length);
  r = await s1.get(`/api/tasks/views?scope=project&project_id=${P}`); ok(r.status === 200 && r.data.length === 1, 'Chế độ xem theo dự án');
  r = await s1.del(`/api/tasks/views/${V2}`); ok(r.status === 200, 'Xóa chế độ xem');

  console.log('== Thao tác hàng loạt');
  const ids = [];
  for (let i = 1; i <= 4; i++) { r = await mgr.post('/api/tasks', { title: `Việc hàng loạt ${i}`, assignee_id: U(N.s1), due_date: addDays(T0, i) }); ids.push(r.data.id); }
  r = await s2.post('/api/tasks', { title: 'Việc riêng của nhân viên 2', assignee_id: U(N.s2), due_date: addDays(T0, 2) }); const OTHER = r.data.id;
  r = await mgr.post('/api/tasks/bulk', { ids: [], action: 'status', status: 'doing' }); ok(r.status === 400, 'Hàng loạt: danh sách rỗng');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'xyz' }); ok(r.status === 400, 'Hàng loạt: thao tác sai');
  r = await s1.post('/api/tasks/bulk', { ids: [...ids, OTHER], action: 'status', status: 'doing' }); ok(r.status === 200 && r.data.ok === 4 && r.data.failed.length === 1, 'Đổi trạng thái hàng loạt, kiểm quyền từng việc', r.data);
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'due', due_mode: 'shift', shift_days: 2 }); ok(r.status === 200 && r.data.ok === 4, 'Dời hạn hàng loạt', r.data);
  r = await mgr.get(`/api/tasks/${ids[0]}`); ok(r.data.due_date.startsWith(addDays(T0, 3)), 'Hạn đã dời 2 ngày', r.data.due_date);
  r = await s1.post('/api/tasks/bulk', { ids, action: 'due', due_mode: 'set', due_date: addDays(T0, 9) }); ok(r.status === 200 && r.data.ok === 0 && r.data.failed.length === 4, 'Người chủ trì không đổi hạn hàng loạt', r.data.ok);
  r = await mgr.post('/api/tasks/bulk', { ids: ids.slice(0, 2), action: 'assignee', assignee_id: U(N.s2) }); ok(r.status === 200 && r.data.ok === 2, 'Đổi người chủ trì hàng loạt');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'followers', user_ids: [U(N.dir)] }); ok(r.status === 200 && r.data.ok === 4, 'Thêm người theo dõi hàng loạt');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'move', project_id: P, section_id: SEC[1] }); ok(r.status === 200 && r.data.ok === 4, 'Chuyển dự án, nhóm việc hàng loạt', r.data);
  r = await mgr.get(`/api/tasks/${ids[0]}`); ok(r.data.project_id === P && r.data.section_id === SEC[1], 'Đã chuyển dự án');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'move', project_id: 999999 }); ok(r.status === 404, 'Dự án đích không tồn tại');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'labels', labels: [L1], label_mode: 'add' }); ok(r.status === 200 && r.data.ok === 4, 'Gắn nhãn hàng loạt');
  r = await mgr.post('/api/tasks/bulk', { ids, action: 'flags', is_urgent: 1 }); ok(r.status === 200 && r.data.ok === 4, 'Gắn cờ hàng loạt');
  r = await mgr.post('/api/tasks/bulk', { ids: [ids[2]], action: 'status', status: 'done', quality: 'dat' }); ok(r.status === 200 && r.data.ok === 1, 'Người giao hoàn thành hàng loạt (duyệt)', r.data);
  r = await mgr.get(`/api/tasks/${ids[2]}`); ok(r.data.status === 'done' && r.data.quality === 'dat', 'Đã hoàn thành, chất lượng Đạt');
  r = await mgr.post('/api/tasks/bulk', { ids: [ids[3]], action: 'status', status: 'cancelled' }); ok(r.status === 400, 'Hủy hàng loạt phải có lý do');
  r = await s1.post('/api/tasks/bulk', { ids: [ids[3]], action: 'delete' }); ok(r.status === 200 && r.data.failed.length === 1, 'Người chủ trì không xóa hàng loạt');
  r = await mgr.post('/api/tasks/bulk', { ids: [ids[3]], action: 'delete' }); ok(r.status === 200 && r.data.ok === 1, 'Xóa hàng loạt');
  r = await mgr.get(`/api/tasks/${ids[3]}`); ok(r.status === 404, 'Việc đã xóa không còn');

  console.log('== Nhập từ Excel');
  r = await mgr('GET', `/api/tasks/import/template?project_id=${P}`, undefined, { raw: true }); ok(r.status === 200 && r.buf.length > 1000, 'Tải tệp mẫu nhập');
  {
    const sh = readXlsx(r.buf); ok(sh.length === 3 && sh[0].rows[0].includes('Loại hồ sơ') && sh[0].rows[0].includes('Việc cha'), 'Tệp mẫu có cột trường tùy chỉnh, việc cha', sh[0].rows[0]);
    r = await mgr.post('/api/tasks/import/preview', { project_id: P, xlsx_base64: r.buf.toString('base64') });
    ok(r.status === 200 && r.data.total === 2 && r.data.valid === 2 && r.data.rows[1].parent_line === r.data.rows[0].line, 'Xem trước tệp mẫu .xlsx (có việc con)', r.data);
  }
  const tsv = [
    ['Tên công việc', 'Việc cha', 'Người chủ trì', 'Hạn hoàn thành', 'Ưu tiên', 'Loại hồ sơ', 'Số tờ trình', 'Nhãn', 'Khẩn cấp', 'Các bước thực hiện'].join('\t'),
    ['Kiểm đếm đất', '', N.s1, '15/12/2026', 'Cao', 'Thẩm định', '', 'Hồ sơ GPMB', 'x', 'Bước 1; Bước 2'].join('\t'),
    ['Lập biên bản', 'Kiểm đếm đất', N.s2, '16/12/2026 10:30', 'Khẩn', '', '', '', '', ''].join('\t'),
    ['Sai người', '', 'khongco', '32/12/2026', 'Rất cao', 'Phê duyệt', '', 'Nhãn lạ', '', ''].join('\t'),
    ['Con của dòng lỗi', 'Sai người', N.s1, '', '', '', '', '', '', ''].join('\t'),
    ['Gắn vào việc có sẵn', code1, N.s1, '', '', '', '', '', '', ''].join('\t'),
  ].join('\n');
  r = await mgr.post('/api/tasks/import/preview', { project_id: P, text: tsv });
  ok(r.status === 200 && r.data.total === 5 && r.data.valid === 3 && r.data.invalid === 2, 'Xem trước dữ liệu dán (báo lỗi từng dòng)', r.data && r.data.rows && r.data.rows.map((x) => [x.line, x.errors]));
  const bad = r.data.rows && r.data.rows.find((x) => x.title === 'Sai người');
  ok(bad && bad.errors.length >= 4, 'Dòng lỗi có nhiều thông báo', bad && bad.errors);
  ok(r.data.rows && r.data.rows.find((x) => x.title === 'Con của dòng lỗi').errors.some((e) => /Việc cha \(dòng/.test(e)), 'Lỗi việc cha lan xuống việc con');
  r = await mgr.post('/api/tasks/import', { project_id: P, text: tsv }); ok(r.status === 400, 'Không nhập khi còn dòng lỗi (chưa chọn bỏ qua)');
  r = await s1.post('/api/tasks/import/preview', { text: 'abc' }); ok(r.status === 400, 'Dữ liệu không có tiêu đề bị từ chối');
  r = await mgr.post('/api/tasks/import', { project_id: P, text: tsv, skip_errors: true }); ok(r.status === 200 && r.data.created === 3 && r.data.skipped === 2, 'Nhập các dòng hợp lệ', r.data);
  const imp = r.data.ids || [];
  r = await mgr.get(`/api/tasks/${imp[1]}`); ok(r.data.parent_id === imp[0] && r.data.due_date === '2026-12-16 10:30:00' && r.data.priority === 'urgent', 'Việc con nhập đúng cha, hạn có giờ, ưu tiên', { p: r.data.parent_id, d: r.data.due_date });
  r = await mgr.get(`/api/tasks/${imp[0]}`); ok(r.data.checklist && r.data.checklist.length === 2 && r.data.is_urgent === 1 && r.data.label_ids.includes(L1) && r.data.field_values[F_SEL] === 'Thẩm định', 'Việc nhập có bước, cờ, nhãn, trường', r.data.field_values);
  r = await mgr.get(`/api/tasks/${imp[2]}`); ok(r.data.parent_id === T1, 'Gắn vào việc cha có sẵn theo mã');
  r = await kt.post('/api/tasks/import/preview', { project_id: P, text: tsv }); ok(r.status === 404, 'Người ngoài dự án không nhập vào dự án');

  console.log('== Nhân viên của tôi');
  r = await mgr.get('/api/tasks/team'); ok(r.status === 200 && r.data.members.some((m) => m.id === U(N.s1) && m.open > 0), 'Danh sách nhân viên của tôi', r.data.members && r.data.members.length);
  r = await s1.get('/api/tasks/team'); ok(r.status === 200 && r.data.members.length === 0, 'Nhân viên không có cấp dưới');
  r = await kt.get(`/api/tasks/${OTHER}`); ok(r.status === 403, 'Trước khi là quản lý trực tiếp: không xem được');
  r = await admin.put(`/api/admin/users/${U(N.s2)}`, { manager_id: U(N.kt) }); ok(r.status === 200, 'Admin đặt quản lý trực tiếp', r.data);
  r = await kt.get(`/api/tasks/${OTHER}`); ok(r.status === 200, 'Quản lý trực tiếp xem được việc của nhân viên', r.status);
  r = await kt.get('/api/tasks?scope=team&status='); ok(r.status === 200 && r.data.some((t) => t.id === OTHER), 'Phạm vi Nhân viên của tôi trong danh sách');
  r = await kt.get('/api/tasks/team'); ok(r.status === 200 && r.data.members.length === 1, 'Phụ trách KHTC có 1 nhân viên');
  await admin.put(`/api/admin/users/${U(N.s2)}`, { manager_id: U(N.mgr) });

  console.log('== Báo cáo thời lượng định mức, xuất Gantt');
  r = await mgr.get(`/api/tasks/hours-report?from=${addDays(T0, -30)}&to=${addDays(T0, 30)}`); ok(r.status === 200 && r.data.rows.some((x) => x.hours_total > 0) && r.data.capacity > 0, 'Báo cáo thời lượng định mức', r.data.rows && r.data.rows.slice(0, 2));
  r = await s1.get('/api/tasks/hours-report?department_id=4'); ok(r.status === 403, 'Báo cáo phòng khác bị từ chối');
  r = await mgr('GET', '/api/tasks/hours-report?format=xlsx', undefined, { raw: true }); ok(r.status === 200 && r.buf.length > 500, 'Xuất Excel thời lượng');
  r = await mgr('GET', `/api/tasks/export/gantt?project_id=${P}&status=`, undefined, { raw: true }); ok(r.status === 200, 'Xuất Gantt Excel');
  { const sh = readXlsx(r.buf); const hdr = sh[0].rows[0]; ok(hdr.includes('Phụ thuộc (công việc trước)') && sh[0].rows.some((x) => String(x[hdr.indexOf('Phụ thuộc (công việc trước)')]).includes('FS')), 'Gantt Excel có cột phụ thuộc', hdr); }
  r = await kt('GET', `/api/tasks/export/gantt?project_id=${P}`, undefined, { raw: true }); ok(r.status === 404, 'Xuất Gantt dự án không có quyền');

  console.log('== Mẫu dự án, nhân bản dự án');
  await mgr.post(`/api/tasks/projects/${P}/milestones`, { name: 'Phê duyệt hồ sơ', date: addDays(T0, 10) });
  r = await s1.post(`/api/tasks/projects/${P}/save-template`, { name: 'Mẫu X' }); ok(r.status === 403, 'Nhân viên không lưu mẫu');
  r = await mgr.post(`/api/tasks/projects/${P}/save-template`, { name: 'Mẫu thẩm định hồ sơ', description: 'Quy trình mẫu' }); ok(r.status === 200, 'Lưu mẫu dự án', r.data); const TPL = r.data.id;
  r = await s1.get('/api/tasks/templates'); ok(r.status === 200 && r.data.some((x) => x.id === TPL), 'Danh sách mẫu');
  r = await s1.get(`/api/tasks/templates/${TPL}`); ok(r.status === 200 && r.data.tasks.length > 3 && r.data.fields.length === 13, 'Chi tiết mẫu', r.data && { t: r.data.tasks && r.data.tasks.length, f: r.data.fields && r.data.fields.length });
  // WAVE 8.7 T-2: mẫu lưu từ dự án riêng chỉ hiện với người tạo hoặc người xem được dự án nguồn
  r = await kt.get('/api/tasks/templates'); ok(r.status === 200 && !r.data.some((x) => x.id === TPL), 'Người ngoài dự án nguồn không thấy mẫu trong danh sách', r.status);
  r = await kt.get(`/api/tasks/templates/${TPL}`); ok(r.status === 404, 'Người ngoài dự án nguồn không xem chi tiết mẫu', r.status);
  r = await kt.post(`/api/tasks/templates/${TPL}/instantiate`, { name: 'X', start_date: addDays(T0, 30) }); ok(r.status === 404 || r.status === 403, 'Người ngoài dự án nguồn không tạo dự án từ mẫu', r.status);
  const NS = addDays(T0, 30);
  r = await mgr.post(`/api/tasks/templates/${TPL}/instantiate`, { name: 'Dự án từ mẫu', start_date: NS, copy_members: 0 }); ok(r.status === 200 && r.data.tasks > 3, 'Tạo dự án từ mẫu', r.data); const P2 = r.data.id;
  r = await mgr.get(`/api/tasks/projects/${P2}`); ok(r.data.fields.length === 13 && r.data.milestones.length === 1 && r.data.milestones[0].date === addDays(NS, 10) && r.data.members.length === 1, 'Dự án mới có trường, mốc dời ngày, chỉ người tạo', { f: r.data.fields && r.data.fields.length, ms: r.data.milestones, m: r.data.members });
  const condF = (r.data.fields || []).find((f) => f.name === 'Số tờ trình'); ok(condF && condF.cond_field_id && condF.cond_field_id !== F_SEL, 'Điều kiện hiển thị được ánh xạ sang trường mới');
  r = await mgr.get(`/api/tasks?project_id=${P2}&status=`); const t1n = r.data.find((t) => t.title === 'Lập hồ sơ thẩm định');
  ok(t1n && t1n.start_date === NS && t1n.assignee_id === U(N.mgr) && t1n.status === 'todo', 'Việc mới: ngày tính lại, giao cho người tạo, trạng thái mới', t1n && { s: t1n.start_date, a: t1n.assignee_id });
  r = await mgr.get(`/api/tasks/deps?project_id=${P2}`); ok(r.status === 200 && r.data.length === 2, 'Phụ thuộc được chép', r.data.length);
  r = await mgr.post(`/api/tasks/projects/${P}/clone`, { name: 'Bản sao dự án A', start_date: NS, copy_members: 1 }); ok(r.status === 200, 'Nhân bản dự án có thành viên', r.data); const P3 = r.data.id;
  r = await mgr.get(`/api/tasks/projects/${P3}`); ok(r.data.members.length === 3, 'Chép thành viên', r.data.members);
  r = await mgr.get(`/api/tasks?project_id=${P3}&status=`); ok(r.data.some((t) => t.assignee_id === U(N.s1)), 'Giữ người chủ trì khi chép thành viên');
  r = await kt.post(`/api/tasks/projects/${P}/clone`, { name: 'X', start_date: NS }); ok(r.status === 404 || r.status === 403, 'Người ngoài không nhân bản dự án', r.status);
  r = await mgr.post(`/api/tasks/projects/${P}/clone`, { name: '', start_date: NS }); ok(r.status === 400, 'Tên dự án mới bắt buộc');
  r = await s1.put(`/api/tasks/templates/${TPL}`, { name: 'x' }); ok(r.status === 403, 'Không sửa mẫu của người khác');
  r = await mgr.put(`/api/tasks/templates/${TPL}`, { name: 'Mẫu thẩm định (sửa)' }); ok(r.status === 200, 'Sửa tên mẫu');
  r = await mgr.del(`/api/tasks/templates/${TPL}`); ok(r.status === 200, 'Xóa mẫu');

  console.log('== Hồi quy chức năng cũ');
  r = await s1.get('/api/tasks/counts'); ok(r.status === 200 && typeof r.data.mine === 'number', 'Đếm theo phạm vi');
  r = await mgr.post('/api/tasks', { title: 'Việc thường (không dự án)', assignee_id: U(N.s1), due_date: addDays(T0, 4), checklist: ['A', 'B'] }); const R1 = r.data.id;
  ok(r.status === 200, 'Giao việc thường');
  r = await s1.post(`/api/tasks/${R1}/move`, { status: 'doing' }); ok(r.status === 200, 'Kanban chuyển trạng thái');
  r = await s1.post(`/api/tasks/${R1}/progress`, { progress: 40, note: 'Đang làm' }); ok(r.status === 200, 'Cập nhật tiến độ');
  r = await s1.post(`/api/tasks/${R1}/extensions`, { new_due: addDays(T0, 7), reason: 'Chờ hồ sơ' }); ok(r.status === 200, 'Đề nghị gia hạn'); const EXT = r.data.id;
  r = await mgr.post(`/api/tasks/extensions/${EXT}/decide`, { approve: true, note: 'Đồng ý' }); ok(r.status === 200, 'Duyệt gia hạn');
  r = await s1.post(`/api/tasks/${R1}/submit`, { result: 'Hoàn thành' }); ok(r.status === 200 && r.data.status === 'review', 'Trình duyệt kết quả');
  r = await mgr.post(`/api/tasks/${R1}/return`, { note: 'Bổ sung' }); ok(r.status === 200, 'Trả lại');
  r = await s1.post(`/api/tasks/${R1}/submit`, { result: 'Đã bổ sung' }); ok(r.status === 200, 'Trình lại');
  r = await mgr.post(`/api/tasks/${R1}/approve`, { quality: 'dat' }); ok(r.status === 200, 'Duyệt hoàn thành');
  r = await mgr.post(`/api/tasks/${R1}/clone`, { start_date: addDays(T0, 1), include_checklist: 1 }); ok(r.status === 200 && r.data.id, 'Nhân bản công việc');
  r = await mgr.get('/api/tasks/milestones'); ok(r.status === 200 && r.data.length >= 1, 'Danh sách mốc');
  r = await mgr.post('/api/tasks/recurring', { title: 'Báo cáo tháng', assignees: [U(N.s1)], frequency: 'monthly', day_of_month: 1 }); ok(r.status === 200, 'Tạo việc lặp lại', r.data);
  // WAVE 8.7 T-5/T-6/T-4: không nhận nhóm việc lệch dự án, không gắn việc lặp lại vào dự án không xem được, CSV không lộ tên trường
  r = await kt.post('/api/tasks', { title: 'Việc dò nhóm việc', assignee_id: U(N.kt), section_id: SEC[0] }); ok(r.status === 400 || r.status === 403, 'Không tạo việc với nhóm việc của dự án khác', r.status);
  r = await kt.post('/api/tasks/recurring', { title: 'Dò dự án', assignees: [U(N.kt)], frequency: 'monthly', day_of_month: 1, project_id: P }); ok(r.status === 403, 'Không tạo việc lặp lại trong dự án không xem được', r.status);
  r = await kt.post('/api/tasks/recurring', { title: 'Việc lặp của KT', assignees: [U(N.kt)], frequency: 'monthly', day_of_month: 1 });
  if (r.status === 200) {
    const RK = r.data.ids[0];
    r = await kt.put(`/api/tasks/recurring/${RK}`, { project_id: P }); ok(r.status === 403, 'Không chuyển việc lặp lại vào dự án không xem được', r.status);
    r = await kt.get('/api/tasks/recurring'); ok(r.status === 200 && !r.data.some((x) => x.id === RK && x.project_name), 'Danh sách việc lặp lại không lộ tên dự án', r.status);
    await kt.del(`/api/tasks/recurring/${RK}`);
  }
  r = await kt('GET', `/api/tasks?format=csv&status=&project_id=${P}`, undefined, { raw: true }); ok(r.status === 200 && !r.buf.toString('utf8').includes('Loại hồ sơ'), 'CSV không lộ tên trường tùy chỉnh của dự án không xem được', r.status);
  r = await mgr.get('/api/tasks/report'); ok(r.status === 200 && r.data.rows.length > 0, 'Thống kê');
  r = await mgr('GET', '/api/tasks?format=csv&status=', undefined, { raw: true }); ok(r.status === 200 && r.buf.toString('utf8').includes('Mã'), 'Xuất CSV danh sách');
  r = await mgr.get('/api/tasks/projects'); ok(r.status === 200 && r.data.length >= 3, 'Danh sách dự án');
  r = await dir.get('/api/tasks?scope=&status=&limit=5'); ok(r.status === 200, 'Giám đốc xem toàn cơ quan');
  r = await s1.get('/api/tasks/99999999'); ok(r.status === 404, 'Công việc không tồn tại');
  r = await mgr.put(`/api/tasks/${T3}`, { project_id: P2 }); ok(r.status === 200, 'Chuyển công việc sang dự án khác qua sửa', r.data);
  r = await mgr.get(`/api/tasks/${T3}`); ok(r.data.project_id === P2 && r.data.predecessors.length === 0, 'Chuyển dự án bỏ phụ thuộc cũ');

  // ── Chấm điểm theo THANG ĐIỂM khi duyệt (chỉ cổng Rust; bản Node bỏ qua sạch) ──
  r = await mgr.get('/api/tasks/config');
  ok(E.LA_RUST !== true || (r.status === 200 && 'quality_scale' in r.data), 'Ở lượt cổng Rust thì khối thang điểm BẮT BUỘC phải chạy', { status: r.status, leg: process.env.CONTRACT_LEG, khoa: Object.keys(r.data || {}).join(',') });
  if (r.status === 200 && 'quality_scale' in r.data) {
    ok(r.data.quality_scale === 0, 'Mặc định chưa bật thang điểm');
    r = await admin.put('/api/tasks/config', { quality_scale: 1 }); ok(r.status === 400, 'Thang điểm 1 bị từ chối', r.data);
    r = await admin.put('/api/tasks/config', { quality_pass: 5 }); ok(r.status === 400, 'Chưa bật thang điểm thì không đặt điểm tối thiểu', r.data);
    r = await admin.put('/api/tasks/config', { quality_scale: 10, quality_pass: 6 }); ok(r.status === 200, 'Bật thang điểm 10, Đạt từ 6');
    r = await admin.put('/api/tasks/config', { quality_pass: 20 }); ok(r.status === 400, 'Điểm tối thiểu không vượt thang điểm', r.data);

    const mkDuyet = async (tieuDe) => {
      let x = await mgr.post('/api/tasks', { title: tieuDe, assignee_id: U(N.s1), due_date: addDays(T0, 4) });
      const tid = x.data.id;
      await s1.post(`/api/tasks/${tid}/submit`, { result: 'xong' });
      return tid;
    };
    const A = await mkDuyet('Việc chấm điểm 1');
    r = await mgr.post(`/api/tasks/${A}/approve`, { quality: 'dat' }); ok(r.status === 400, 'Bật thang điểm thì phải chấm điểm', r.data);
    r = await mgr.post(`/api/tasks/${A}/approve`, { score: 11 }); ok(r.status === 400, 'Điểm vượt thang điểm bị từ chối', r.data);
    r = await mgr.post(`/api/tasks/${A}/approve`, { score: 3, quality: 'dat' }); ok(r.status === 400, 'Điểm 3 mà ghi Đạt thì từ chối, không tự sửa', r.data);
    r = await mgr.post(`/api/tasks/${A}/approve`, { score: 8 }); ok(r.status === 200, 'Duyệt kèm điểm 8');
    r = await mgr.get(`/api/tasks/${A}`);
    ok(r.data.quality_score === 8 && r.data.quality === 'dat', 'Điểm 8 ≥ 6 ⇒ Đạt, báo cáo cũ vẫn đọc được', { s: r.data.quality_score, q: r.data.quality });
    const B = await mkDuyet('Việc chấm điểm 2');
    r = await mgr.post(`/api/tasks/${B}/approve`, { score: 4 }); ok(r.status === 200, 'Duyệt kèm điểm 4');
    r = await mgr.get(`/api/tasks/${B}`); ok(r.data.quality === 'khong_dat', 'Điểm 4 < 6 ⇒ Không đạt');
    r = await mgr.post(`/api/tasks/${B}/reopen`, { note: 'làm lại' });
    if (r.status === 200) { r = await mgr.get(`/api/tasks/${B}`); ok(!r.data.quality_score && !r.data.quality, 'Mở lại việc thì xóa cả điểm lẫn đánh giá', { s: r.data.quality_score, q: r.data.quality }); }

    r = await mgr.get(`/api/tasks/report?from=${T0.slice(0, 8)}01&to=${addDays(T0, 20)}`);
    const dong = (r.data.rows || []).find((x) => x.user_id === U(N.s1) || x.key === U(N.s1));
    if (dong) ok(dong.qualityAvg === null || typeof dong.qualityAvg === 'number', 'Thống kê có điểm trung bình', { tb: dong.qualityAvg, dem: dong.qualityScored });

    r = await admin.put('/api/tasks/config', { quality_scale: 0 }); ok(r.status === 200, 'Tắt thang điểm');
    r = await mgr.get('/api/tasks/config'); ok(r.data.quality_scale === 0 && r.data.quality_pass === 0, 'Tắt thang điểm thì xóa luôn điểm tối thiểu', r.data);
    const C = await mkDuyet('Việc chấm điểm 3');
    r = await mgr.post(`/api/tasks/${C}/approve`, { score: 5 }); ok(r.status === 400, 'Tắt thang điểm thì không nhận điểm', r.data);
    r = await mgr.post(`/api/tasks/${C}/approve`, { quality: 'dat' }); ok(r.status === 200, 'Tắt thang điểm thì duyệt như cũ');
  }

  const res = summary();
  process.exitCode = res.fail ? 1 : 0;
})().catch((e) => { console.error('LOI KICH BAN', e); process.exit(1); });
