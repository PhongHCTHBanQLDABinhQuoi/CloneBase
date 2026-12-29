// Hai hành động TẠO (nối phân hệ): `create_workflow_job` tạo phiếu quy trình, `create_request` tạo đề xuất.
// Bản Node chưa có hai hành động này ⇒ tệp tự bỏ qua (0 đạt / 0 lỗi) khi `/automation/meta` không khai báo chúng.
const { ok, section, summary, Client, E } = require('../tables-automation/lib');

const err = (r) => (r && r.data && r.data.error) || '';

(async () => {
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const P = await E.personas();
  const meta = (await admin.get('/api/automation/meta')).data;
  const acts = (meta && meta.actions) || {};
  if (!acts.create_workflow_job || !acts.create_request) {
    console.log('  [bỏ qua] bản này chưa có hành động create_workflow_job / create_request');
    return summary();
  }
  ok(acts.create_workflow_job === 'Tạo phiếu quy trình' && acts.create_request === 'Tạo đề xuất', 'meta khai báo hai hành động tạo', acts);

  section('Chuẩn bị quy trình + loại đề xuất');
  const tr = await admin.get('/api/workflow/templates?lite=1');
  const tpls = Array.isArray(tr.data) ? tr.data : (tr.data.rows || tr.data.items || []);
  let tplId = null;
  for (const t of tpls) {
    const x = await admin.post('/api/workflow/jobs', { template_id: t.id, title: 'Phiếu dò quyền tạo' });
    if (x.status === 200) { tplId = t.id; break; }
  }
  ok(!!tplId, 'có quy trình tạo được phiếu', tpls.length);
  let r = await admin.post('/api/requests/types', {
    name: 'Loại đề xuất do luật tự động tạo', is_active: true,
    fields: [{ key: 'ly_do', label: 'Lý do', type: 'text' }, { key: 'tong', label: 'Tổng', type: 'formula', formula: '1 + 1' }],
    // Người duyệt KHÁC người lưu luật, để đề xuất thật sự vào vòng chờ duyệt (người duyệt trùng
    // người đề xuất thì luồng tự duyệt xong ngay, không kiểm được trạng thái chờ).
    steps: [{ key: 'b1', name: 'Duyệt', approver_type: 'user', user_id: (P.mgr || P.director || P.staff).id }],
  });
  ok(r.status === 200 && r.data.id, 'tạo loại đề xuất thử', r.data);
  const typeId = r.data.id;

  section('Kiểm giá trị đầu vào khi lưu luật');
  const rule = (actions) => ({ name: 'Nối phân hệ', event: 'task.done', enabled: false, conditions: { groups: [] }, actions });
  r = await admin.post('/api/automation/rules', rule([{ type: 'create_workflow_job', config: { template_id: 0, title: 'x' } }]));
  ok(r.status === 400 && /chọn quy trình/.test(err(r)), 'thiếu quy trình: báo lỗi tiếng Việt', r.data);
  r = await admin.post('/api/automation/rules', rule([{ type: 'create_workflow_job', config: { template_id: tplId, title: '  ' } }]));
  ok(r.status === 400 && /tiêu đề phiếu quy trình/.test(err(r)), 'thiếu tiêu đề phiếu: báo lỗi tiếng Việt', r.data);
  r = await admin.post('/api/automation/rules', rule([{ type: 'create_request', config: { type_id: 0, title: 'x' } }]));
  ok(r.status === 400 && /chọn loại đề xuất/.test(err(r)), 'thiếu loại đề xuất: báo lỗi tiếng Việt', r.data);
  r = await admin.post('/api/automation/rules', rule([{ type: 'create_request', config: { type_id: typeId, title: 'x', values: [{ key: 'khong_co_truong', value: 'a' }] } }]));
  ok(r.status === 400 && /không có trường/.test(err(r)), 'trường lạ bị từ chối', r.data);
  r = await admin.post('/api/automation/rules', rule([{ type: 'create_request', config: { type_id: typeId, title: 'x', values: [{ key: 'tong', value: 'a' }] } }]));
  ok(r.status === 400 && /không nhận được giá trị/.test(err(r)), 'trường công thức không nhận giá trị từ luật', r.data);

  section('Chạy thật: tạo phiếu quy trình + tạo đề xuất');
  r = await admin.post('/api/automation/rules', rule([
    { type: 'create_workflow_job', config: { template_id: tplId, title: 'Phiếu từ luật: {{title}}', description: 'Sinh từ sự kiện “{{title}}”' } },
    { type: 'create_request', config: { type_id: typeId, title: 'Đề xuất từ luật: {{title}}', values: [{ key: 'ly_do', value: 'Theo {{title}}' }] } },
  ]));
  ok(r.status === 200 && r.data.id, 'lưu luật hai hành động tạo', r.data);
  const id = r.data.id;
  r = await admin.post(`/api/automation/rules/${id}/test`, { execute: true, payload: { id: 1, title: 'thử nối app' } });
  const run = (r.data && r.data.run) || null;
  ok(r.status === 200 && run && run.status === 'success' && run.results.length === 2, 'cả hai hành động chạy thật thành công', r.data);
  const refs = ((run && run.results) || []).map((x) => x.ref || {});
  const job = refs[0] && refs[0].id ? (await admin.get(`/api/workflow/jobs/${refs[0].id}`)).data : {};
  const jobRow = job.job || job;
  ok(jobRow.title === 'Phiếu từ luật: thử nối app' && !!jobRow.code, 'phiếu quy trình: tiêu đề đã thay biến, có mã phiếu', jobRow);
  ok(refs[0] && refs[0].link === `/workflow/jobs/${refs[0].id}`, 'nhật ký chạy dẫn tới phiếu vừa tạo', refs[0]);
  const req = refs[1] && refs[1].id ? (await admin.get(`/api/requests/${refs[1].id}`)).data : {};
  const reqRow = req.request || req;
  ok(reqRow.title === 'Đề xuất từ luật: thử nối app' && reqRow.status === 'pending', 'đề xuất được tạo và đã gửi duyệt', reqRow);
  ok(/Theo thử nối app/.test(JSON.stringify(reqRow.data || {})), 'dữ liệu biểu mẫu của đề xuất đã thay biến', reqRow.data);

  section('Xem trước: thay biến nhưng không tạo thật');
  r = await admin.post(`/api/automation/rules/${id}/test`, { payload: { id: 1, title: 'xem trước' } });
  const pv = (r.data && r.data.preview) || [];
  ok(r.status === 200 && pv.length === 2 && pv[0].title === 'Phiếu từ luật: xem trước' && pv[1].send === true, 'xem trước hai hành động tạo', pv);
  const after = (await admin.get('/api/requests?q=' + encodeURIComponent('Đề xuất từ luật: xem trước'))).data;
  const rows = (after && (after.rows || after.items)) || [];
  ok(!rows.some((x) => x.title === 'Đề xuất từ luật: xem trước'), 'xem trước KHÔNG tạo đề xuất thật', rows.length);

  section('Chạy lại / chặn trước: hai hành động này KHÔNG còn bị chặn "chưa hỗ trợ ở bản Rust"');
  r = await admin.post(`/api/automation/rules/${id}/test`, { execute: true, payload: { id: 2, title: 'chạy lần hai' } });
  ok(r.status === 200 && !/chưa hỗ trợ/.test(err(r)), 'chạy thật không báo "chưa hỗ trợ ở bản Rust"', r.data);

  await admin.del(`/api/automation/rules/${id}`);
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
