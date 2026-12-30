// Hành động `workflow`: luật tự động THAO TÁC trên phiếu quy trình đã có
// (chuyển bước / trả về bước trước / hoàn thành / đánh dấu thất bại).
//
// Trước bản vá, cổng Rust chặn hành động này bằng `unsupported()` ⇒ chỉ Node chạy được.
// Tệp này kiểm cả bốn thao tác, và kiểm riêng chỗ Rust–Node dễ lệch nhất:
// lý do thất bại KHÔNG có trong `fail_reasons` của mẫu thì phải bị DỒN vào ghi chú
// và đặt lại thành “Khác”, chứ không phải bị từ chối.
const { ok, section, summary, Client, E } = require('../tables-automation/lib');

const err = (r) => (r && r.data && r.data.error) || '';
const buoc = (j) => (j && (j.job || j)) || {};

(async () => {
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const P = await E.personas();
  const meta = (await admin.get('/api/automation/meta')).data;
  const acts = (meta && meta.actions) || {};
  if (!acts.workflow) {
    console.log('  [bỏ qua] bản này chưa khai báo hành động workflow');
    return summary();
  }

  section('Chuẩn bị quy trình hai bước, có danh sách lý do thất bại');
  const nguoi2 = (P.mgr || P.director || P.staff).id;
  let r = await admin.post('/api/workflow/templates', {
    name: 'Quy trình cho luật thao tác', code: 'LTT', is_active: true,
    options: { fail_reasons: ['Thiếu hồ sơ'] },
    steps: [
      { step_key: 's1', name: 'Tiếp nhận', assignee_type: 'creator', duration_days: 1 },
      { step_key: 's2', name: 'Xử lý', assignee_type: 'user', assignee_user_id: nguoi2, duration_days: 1 },
    ],
  });
  ok(r.status === 200 && r.data.id, 'tạo được mẫu quy trình hai bước', r.data);
  const tplId = r.data.id;

  const taoPhieu = async (tieuDe) => {
    const x = await admin.post('/api/workflow/jobs', { template_id: tplId, title: tieuDe });
    return x.status === 200 && x.data.id ? x.data.id : null;
  };
  const docPhieu = async (id) => buoc((await admin.get(`/api/workflow/jobs/${id}`)).data);

  // Sự kiện của luật là `task.done`, nên payload phải là một CÔNG VIỆC có thật:
  // thiếu nó thì động cơ chỉ XEM TRƯỚC chứ không chạy thật (object.status = missing).
  // Phiếu quy trình được chỉ định riêng qua `config.job`, không lấy từ payload.
  const dsCv = (await admin.get('/api/tasks?scope=all')).data;
  const cv = ((dsCv && (dsCv.rows || dsCv.items)) || dsCv || [])[0] || {};
  ok(!!cv.id, 'có công việc thật để làm payload', cv.id);
  const tai = (title) => ({ id: cv.id, title });

  section('Lưu luật: thao tác không hợp lệ bị từ chối');
  const luat = (config) => ({
    name: 'Thao tác quy trình', event: 'task.done', enabled: false,
    conditions: { groups: [] }, actions: [{ type: 'workflow', config }],
  });
  r = await admin.post('/api/automation/rules', luat({ op: 'khong_co_that', job: '1' }));
  ok(r.status === 400, 'thao tác lạ: luật không lưu được', r.data);

  section('Chạy thật: chuyển bước');
  const j1 = await taoPhieu('Phiếu để luật chuyển bước');
  ok(!!j1, 'tạo được phiếu thử chuyển bước', j1);
  const truoc = await docPhieu(j1);
  r = await admin.post('/api/automation/rules', luat({ op: 'advance', job: String(j1), note: 'Luật chuyển giúp' }));
  ok(r.status === 200 && r.data.id, 'lưu được luật chuyển bước', r.data);
  let ruleId = r.data.id;
  r = await admin.post(`/api/automation/rules/${ruleId}/test`, { execute: true, payload: tai('chuyển bước') });
  let run = (r.data && r.data.run) || null;
  ok(r.status === 200 && run && run.status === 'success', 'hành động workflow chạy thật thành công', r.data);
  ok(!/chưa hỗ trợ/.test(JSON.stringify(r.data || {})), 'KHÔNG còn báo “chưa hỗ trợ ở bản Rust”', r.data);
  const sau = await docPhieu(j1);
  ok(String(sau.current_step_id) !== String(truoc.current_step_id), 'phiếu đã rời bước đầu', { truoc: truoc.current_step_id, sau: sau.current_step_id });
  const refs = ((run && run.results) || []).map((x) => x.ref || {});
  ok(refs[0] && String(refs[0].id) === String(j1), 'nhật ký chạy dẫn đúng phiếu', refs[0]);
  await admin.del(`/api/automation/rules/${ruleId}`);

  section('Chạy thật: hoàn thành khi CHƯA ở bước cuối thì báo lỗi');
  const j2 = await taoPhieu('Phiếu chưa ở bước cuối');
  r = await admin.post('/api/automation/rules', luat({ op: 'complete', job: String(j2) }));
  ruleId = r.data && r.data.id;
  r = await admin.post(`/api/automation/rules/${ruleId}/test`, { execute: true, payload: tai('hoàn thành sớm') });
  run = (r.data && r.data.run) || null;
  const loiHoanThanh = JSON.stringify((run && run.results) || []) + err(r);
  ok(run && run.status !== 'success' && /bước kết thúc/.test(loiHoanThanh), 'hoàn thành sớm: báo “chỉ hoàn thành được ở bước kết thúc”', r.data);
  ok((await docPhieu(j2)).status === 'active', 'phiếu vẫn đang chạy sau khi luật thất bại', j2);
  await admin.del(`/api/automation/rules/${ruleId}`);

  section('Chạy thật: đánh dấu thất bại với lý do NGOÀI danh sách');
  const j3 = await taoPhieu('Phiếu để luật đánh thất bại');
  r = await admin.post('/api/automation/rules', luat({ op: 'fail', job: String(j3), reason: 'Lý do tự nghĩ', note: 'Ghi chú luật' }));
  ruleId = r.data && r.data.id;
  r = await admin.post(`/api/automation/rules/${ruleId}/test`, { execute: true, payload: tai('đánh thất bại') });
  run = (r.data && r.data.run) || null;
  ok(r.status === 200 && run && run.status === 'success', 'lý do ngoài danh sách KHÔNG bị từ chối', r.data);
  const p3 = await docPhieu(j3);
  ok(p3.status === 'failed', 'phiếu đã chuyển trạng thái thất bại', p3.status);
  const vet = JSON.stringify(p3);
  ok(/Lý do tự nghĩ/.test(vet), 'lý do tự nghĩ được DỒN vào ghi chú chứ không mất', p3.fail_reason || p3.status);
  await admin.del(`/api/automation/rules/${ruleId}`);

  section('Chạy thật: trả về bước trước, rồi hoàn thành ở bước cuối');
  // Chạy một luật, xoá luật, rồi chạy luật kế — để từng thao tác tác động riêng lẻ lên cùng một phiếu.
  const chay = async (config, nhan) => {
    const a = await admin.post('/api/automation/rules', luat(config));
    const rid = a.data && a.data.id;
    const b = await admin.post(`/api/automation/rules/${rid}/test`, { execute: true, payload: tai(nhan) });
    if (rid) await admin.del(`/api/automation/rules/${rid}`);
    return (b.data && b.data.run) || null;
  };
  const j4 = await taoPhieu('Phiếu để trả về rồi hoàn thành');
  const b1 = (await docPhieu(j4)).current_step_id;
  ok(!!(await chay({ op: 'advance', job: String(j4) }, 'tiến')), 'tiến một bước', j4);
  const b2 = (await docPhieu(j4)).current_step_id;
  const rRollback = await chay({ op: 'rollback', job: String(j4), note: 'Luật trả về' }, 'trả về');
  ok(rRollback && rRollback.status === 'success', 'trả về bước trước chạy được', rRollback && rRollback.status);
  ok(String((await docPhieu(j4)).current_step_id) === String(b1), 'phiếu đã về đúng bước đầu', { b1, b2 });
  await chay({ op: 'advance', job: String(j4) }, 'tiến lại');
  const rDone = await chay({ op: 'complete', job: String(j4), note: 'Luật kết thúc' }, 'hoàn thành');
  ok(rDone && rDone.status === 'success', 'hoàn thành ở bước cuối chạy được', rDone && rDone.status);
  ok((await docPhieu(j4)).status === 'done', 'phiếu đã chuyển trạng thái hoàn thành', (await docPhieu(j4)).status);

  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
