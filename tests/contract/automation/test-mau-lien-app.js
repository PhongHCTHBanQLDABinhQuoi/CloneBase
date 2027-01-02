// Dòng 534 — bộ kịch bản LIÊN ỨNG DỤNG dựng sẵn (`/api/automation/templates-apps`).
// Chỉ cổng Rust: bản Node không có tuyến này ⇒ tệp tự bỏ qua khi tuyến trả 404/501.
const { ok, section, summary, Client, E } = require('../tables-automation/lib');

(async () => {
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const thu = await admin.get('/api/automation/templates-apps');
  if (!(thu.status === 200 && Array.isArray(thu.data))) {
    if (![404, 501].includes(thu.status)) {
      ok(false, 'phép dò hỏng: tuyến mẫu liên ứng dụng trả mã lạ', thu.status);
      return summary();
    }
    console.log('  [bỏ qua] bản này chưa có mẫu liên ứng dụng dựng sẵn');
    return summary();
  }

  section('Mẫu kịch bản liên ứng dụng dựng sẵn (dòng 534)');
  const mau = thu.data;
  ok(mau.length >= 8, 'có đủ bộ mẫu liên ứng dụng', mau.length);

  const meta = (await admin.get('/api/automation/meta')).data;
  const suKien = new Set((meta.events || []).map((e) => e.name));
  const hanhDong = meta.actions || {};

  // Mẫu phải dùng sự kiện và hành động mà CHÍNH máy chủ này khai báo — nếu không, bấm "dùng mẫu" là lỗi.
  for (const t of mau) {
    ok(!!t.key && !!t.title && !!t.description, `mẫu ${t.key || '(không tên)'} có đủ tên và mô tả`);
    ok(suKien.has(t.rule.event), `mẫu ${t.key} dùng sự kiện máy chủ có khai báo: ${t.rule.event}`);
    for (const a of t.rule.actions) ok(!!hanhDong[a.type], `mẫu ${t.key} dùng hành động có thật: ${a.type}`);
    // Mẫu dựng sẵn KHÔNG được tự mở đường gửi dữ liệu ra ngoài.
    ok(!t.rule.actions.some((a) => a.type === 'webhook'), `mẫu ${t.key} không tự mở đường gửi ra ngoài`);
  }

  // Mẫu phải TẠO ĐƯỢC LUẬT THẬT, không chỉ đẹp trên giấy.
  const t0 = mau.find((x) => x.rule.event === 'esign.completed') || mau[0];
  let r = await admin.post('/api/automation/rules', { ...t0.rule, name: `${t0.rule.name} (kiểm thử ${Date.now() % 100000})` });
  ok(r.status === 200 && r.data.id > 0, 'tạo được luật thật từ mẫu dựng sẵn', r.data);
  if (r.data && r.data.id) {
    const rid = r.data.id;
    const d = await admin.get(`/api/automation/rules/${rid}`);
    ok(d.status === 200 && d.data.event === t0.rule.event, 'luật vừa tạo giữ đúng sự kiện của mẫu', d.data && d.data.event);
    ok((await admin.del(`/api/automation/rules/${rid}`)).status === 200, 'dọn luật kiểm thử');
  }

  // Không trùng khóa với hai danh sách mẫu cũ: trùng thì giao diện hiện hai thẻ giống hệt nhau.
  const cu = [...((await admin.get('/api/automation/templates')).data || []), ...((await admin.get('/api/automation/templates-more')).data || [])];
  const khoaCu = new Set(cu.map((x) => x.key));
  ok(!mau.some((x) => khoaCu.has(x.key)), 'không mẫu nào trùng khóa với hai danh sách mẫu cũ');

  return summary();
})();
