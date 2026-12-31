// Hành động `goal_checkin`: luật tự động ghi giá trị cho một kết quả then chốt (KR) của Mục tiêu.
// Đây là nửa còn lại của "check-in tự động từ nguồn ngoài": nửa NHẬN webhook đã có sẵn
// (POST /api/public/automation/hooks/{id}), nửa này là chỗ GHI con số vào KR.
// Chỉ cổng Rust mới có hành động này — chạy trên bản Node thì bỏ qua sạch (0 đạt, 0 lỗi).
const { ok, section, summary, Client, E } = require('../tables-automation/lib');

(async () => {
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const meta = await admin.get('/api/automation/meta');
  const co = !!(meta.data.actions || {}).goal_checkin; // meta.actions là đối tượng mã → nhãn
  if (!co) { summary(); return; }

  section('Tự động check-in kết quả then chốt');
  // Kỳ + mục tiêu + KR do chính admin phụ trách, để luật chạy dưới quyền admin là hợp lệ.
  let r = await admin.post('/api/goals/periods', { kind: 'month', year: 2032, month: 5, name: 'Kỳ tự động hóa' });
  ok(r.status === 200, 'tạo kỳ mục tiêu', r.data);
  const pid = r.data.id;
  r = await admin.post('/api/goals', { period_id: pid, title: 'Mục tiêu tự động', level: 'personal', owner_id: admin.user.id });
  ok(r.status === 200, 'tạo mục tiêu', r.data);
  const gid = r.data.id;
  r = await admin.post(`/api/goals/${gid}/krs`, { title: 'Số hồ sơ nhận qua webhook', kind: 'number', start_value: 0, target_value: 20 });
  ok(r.status === 200, 'tạo kết quả then chốt', r.data);
  const kid = r.data.id;
  r = await admin.post(`/api/goals/${gid}/krs`, { title: 'KR tự tính theo công việc', kind: 'number', start_value: 0, target_value: 5, auto_tasks: true });
  const kidAuto = r.status === 200 ? r.data.id : 0;

  const mk = (config, name) => admin.post('/api/automation/rules', { name, event: 'task.done', enabled: false, conditions: { groups: [] }, actions: [{ type: 'goal_checkin', config }] });

  // Kiểm ngay lúc LƯU luật, đừng để đến lúc chạy mới hỏng.
  r = await mk({ value: '5' }, 'Thiếu KR');
  ok(r.status === 400, 'lưu luật mà chưa chọn kết quả then chốt thì từ chối', r.data);
  r = await mk({ kr_id: kid + 999999, value: '5' }, 'KR không có');
  ok(r.status === 400, 'kết quả then chốt không tồn tại thì từ chối', r.data);
  r = await mk({ kr_id: kid, value: '5', confidence: 'sai' }, 'Mức tự tin sai');
  ok(r.status === 400, 'mức tự tin không hợp lệ thì từ chối', r.data);
  if (kidAuto) {
    r = await mk({ kr_id: kidAuto, value: '5' }, 'KR tự tính');
    ok(r.status === 400, 'KR đang tự tính theo công việc thì không nhận giá trị từ ngoài', r.data);
  }

  r = await mk({ kr_id: kid, value: '{{so_ho_so}}', confidence: 'at_risk', note: 'Từ hệ thống ngoài' }, 'Check-in tự động');
  ok(r.status === 200, 'lưu được luật check-in', r.data);
  const rid = r.data.id;

  // Giá trị lấy từ biến của sự kiện.
  r = await admin.post(`/api/automation/rules/${rid}/test`, { execute: true, payload: { id: 1, title: 'thử', so_ho_so: 12 } });
  const run = r.data && r.data.run;
  ok(r.status === 200 && run && run.status === 'success', 'chạy luật thành công', r.data);
  let g = (await admin.get(`/api/goals/${gid}`)).data;
  let k = (g.krs || []).find((x) => x.id === kid) || {};
  // Mục tiêu có 2 KR (cái thứ hai tự tính theo công việc, đang 0%) nên tiến độ chung = trung bình.
  ok(k.current_value === 12 && k.progress === 60, 'KR nhận đúng con số từ biến và tự tính ra tiến độ', { v: k.current_value, p: k.progress });
  ok(g.progress === (kidAuto ? 30 : 60), 'tiến độ mục tiêu tính lại theo KR vừa check-in', { goal: g.progress, soKR: (g.krs || []).length });
  ok(k.confidence === 'at_risk', 'mức tự tin của KR được đặt theo luật', k.confidence);
  ok((g.checkins || []).some((c) => (c.note || '').includes('Từ hệ thống ngoài')), 'lượt check-in có ghi chú của luật', (g.checkins || [])[0]);

  // Biến không ra số thì phải báo lỗi rõ, không âm thầm ghi 0.
  r = await admin.post(`/api/automation/rules/${rid}/test`, { execute: true, payload: { id: 1, title: 'thử', so_ho_so: 'mười hai' } });
  const run2 = r.data && r.data.run;
  ok(run2 && run2.status !== 'success', 'giá trị không phải số thì luật báo lỗi', run2 && run2.results);
  g = (await admin.get(`/api/goals/${gid}`)).data;
  k = (g.krs || []).find((x) => x.id === kid) || {};
  ok(k.current_value === 12, 'giá trị cũ giữ nguyên khi luật lỗi', k.current_value);

  // Biến có tên nghe như dữ liệu nhạy cảm (lương, số tài khoản…) thì KHÔNG được thay — giữ nguyên
  // nguyên tắc chặn rò rỉ, dù ở đây hậu quả chỉ là luật báo lỗi.
  r = await mk({ kr_id: kid, value: '{{so_luong}}' }, 'Biến nhạy cảm');
  const rid2 = r.status === 200 ? r.data.id : 0;
  if (rid2) {
    r = await admin.post(`/api/automation/rules/${rid2}/test`, { execute: true, payload: { id: 1, so_luong: 99 } });
    const run3 = r.data && r.data.run;
    ok(run3 && run3.status !== 'success', 'biến tên nhạy cảm không được thay vào giá trị check-in', run3 && run3.results);
    ok((await admin.get(`/api/goals/${gid}`)).data.krs.find((x) => x.id === kid).current_value === 12, 'KR không bị biến nhạy cảm ghi đè');
    await admin.del(`/api/automation/rules/${rid2}`);
  }

  ok((await admin.del(`/api/automation/rules/${rid}`)).status === 200, 'xóa luật thử');
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
