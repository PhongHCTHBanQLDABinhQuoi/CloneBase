// Kiểm thử API module Liên kết tự động: luật, điều kiện, hành động, chống vòng lặp, không vượt quyền, nhật ký, chạy lại, webhook.
// Chạy sau test-tables.js. Cấp/thu quyền automation.manage cho vai trò manager qua API quản trị (PUT /api/admin/roles/:id).
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { ok, section, summary, Client, sleep, E } = require('./lib');
const NEWPW = E.env.TEST_PW;
const ADMINPW = E.env.ADMIN_PW;
let HOOK_PORT = 0;

(async () => {
  // Máy nhận webhook cục bộ: kiểm chữ ký HMAC-SHA256
  const hooks = [];
  const SECRET = 'khoa-ky-thu-nghiem-0123456789';
  let failNext = 0;
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const ts = req.headers['x-qtdh-timestamp'];
      const sig = String(req.headers['x-qtdh-signature'] || '');
      const expect = `sha256=${crypto.createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('hex')}`;
      hooks.push({ path: req.url, valid: sig === expect, event: req.headers['x-qtdh-event'], body: JSON.parse(body || '{}') });
      if (failNext > 0) { failNext--; res.writeHead(500); res.end('loi thu'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  HOOK_PORT = srv.address().port;

  const P = await E.personas();
  const login = (u, p = E.env.DEFAULT_PW) => new Client(u).login(u, p, NEWPW);
  const admin = await new Client('admin').login('admin', ADMINPW, NEWPW);
  const staff = await login(P.staff.username); // nhân viên HCTH
  const mgr = await login(P.mgr.username);     // phụ trách phòng HCTH (vai trò manager)
  const kh = await login(P.mgrKt.username);    // phụ trách phòng KHTC (vai trò manager)
  // Cấp/thu quyền automation.manage cho vai trò manager qua API quản trị
  const setMgrPerm = async (on) => {
    const role = (await admin.get('/api/admin/roles')).data.find((x) => x.code === 'manager');
    const perms = role.perms.filter((x) => x !== 'automation.manage');
    if (on) perms.push('automation.manage');
    const x = await admin.put(`/api/admin/roles/${role.id}`, { perms });
    if (x.status !== 200) throw new Error(`Không đổi được quyền vai trò manager: ${JSON.stringify(x.data)}`);
  };
  const waitRuns = async (ruleId, n, ms = 8000) => {
    const t0 = Date.now(); let r;
    while (Date.now() - t0 < ms) { r = await admin.get(`/api/automation/runs?rule_id=${ruleId}`); if (r.data.rows && r.data.rows.filter((x) => x.status !== 'running').length >= n) return r.data.rows; await sleep(300); }
    return (r && r.data.rows) || [];
  };

  section('Quyền truy cập');
  let r = await staff.get('/api/automation/rules');
  ok(r.status === 403, 'người không có automation.manage bị từ chối', r.status);
  r = await mgr.get('/api/automation/meta');
  ok(r.status === 403, 'trưởng phòng mặc định chưa có quyền', r.status);
  r = await admin.get('/api/automation/meta');
  // Số 24 = 19 sự kiện cũ + 5 sự kiện máy chủ vốn đã phát nhưng trước đây không chọn được (thêm
  // 02/01/2027). Phép kiểm soi CẢ SỐ LƯỢNG lẫn tên, để không ai lỡ bỏ một sự kiện mà vẫn ĐẠT.
  const phaiCo = ['tables.record.created', 'recruit.hired', 'training.completed', 'request.updated', 'request.deleted', 'workflow.updated'];
  const thieu = phaiCo.filter((n) => !r.data.events.some((e) => e.name === n));
  ok(r.status === 200 && r.data.events.length === 24 && thieu.length === 0, 'meta: 24 sự kiện chuẩn, có đủ 5 sự kiện mới', { so: r.data.events && r.data.events.length, thieu });
  ok(r.data.listen_mode === 'onAny', 'nghe sự kiện qua ctx.events.onAny', r.data.listen_mode);
  r = await admin.get('/api/automation/templates');
  ok(r.status === 200 && r.data.length >= 5 && r.data[0].rule.actions[0].config.assignee.kind === 'dept', 'mẫu luật dựng sẵn (Mua sắm giao Phòng KH-TC)', r.data[0]);
  r = await admin.get('/api/automation/sample?event=task.status');
  ok(r.status === 200 && r.data.from === 'doing', 'dữ liệu mẫu cho chạy thử');

  // Cấp quyền automation.manage cho vai trò trưởng phòng (chỉ trên CSDL thử)
  await setMgrPerm(true);
  r = await mgr.get('/api/automation/meta');
  ok(r.status === 200 && r.data.conversations.length > 0, 'sau khi cấp quyền: trưởng phòng dùng được', r.status);
  const conv = r.data.conversations.find((c) => /Hành chính/.test(c.name)) || r.data.conversations[0];

  section('Chuẩn bị bảng dữ liệu');
  const mkTable = async (cl, name) => { const x = await cl.post('/api/tables', { name }); const t = (await cl.get(`/api/tables/${x.data.id}`)).data; return { id: t.id, prim: t.columns[0].id }; };
  const X = await mkTable(mgr, 'Luật X'); const Y = await mkTable(mgr, 'Luật Y');
  const C1 = await mkTable(mgr, 'Chuỗi 1'); const C2 = await mkTable(mgr, 'Chuỗi 2'); const C3 = await mkTable(mgr, 'Chuỗi 3'); const C4 = await mkTable(mgr, 'Chuỗi 4'); const C5 = await mkTable(mgr, 'Chuỗi 5');
  const S = await mkTable(staff, 'Bảng của nhân viên');
  const PRIV = await mkTable(staff, 'Bảng riêng nhân viên');
  await staff.put(`/api/tables/${S.id}/members`, { members: [{ kind: 'user', ref_id: mgr.user.id, role: 'editor' }] });
  const addRec = (cl, t, name) => cl.post(`/api/tables/${t.id}/records`, { data: { [`c${t.prim}`]: name } });
  ok(X.id && Y.id && S.id, 'tạo các bảng thử');

  section('Kiểm tra dữ liệu luật');
  const ruleBody = (over) => ({ name: 'Luật thử', event: 'tables.record.created', conditions: { match: 'all', groups: [] }, actions: [], ...over });
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [] }));
  ok(r.status === 400 && /ít nhất một hành động/.test(r.data.error), 'luật không có hành động bị từ chối', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ event: 'su.kien.la', actions: [{ type: 'notify', config: { recipients: [{ kind: 'user', id: staff.user.id }], title: 'x' } }] }));
  ok(r.status === 400, 'sự kiện ngoài danh mục bị từ chối', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ conditions: { groups: [{ items: [{ field: 'title', op: 'regex', value: 'x' }] }] }, actions: [{ type: 'notify', config: { recipients: [{ kind: 'user', id: staff.user.id }], title: 'x' } }] }));
  ok(r.status === 400 && /phép so sánh/.test(r.data.error), 'phép so sánh không hợp lệ bị từ chối', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [{ type: 'create_record', config: { table_id: PRIV.id, values: [{ col_id: PRIV.prim, value: 'x' }] } }] }));
  ok(r.status === 403, 'không tạo luật ghi vào bảng mình không có quyền (không vượt quyền)', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [{ type: 'chat', config: { conversation_id: 999999, body: 'x' } }] }));
  ok(r.status === 403, 'không gửi tin vào kênh mình không là thành viên', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [{ type: 'webhook', config: { url: 'ftp://x' } }] }));
  ok(r.status === 400, 'địa chỉ webhook sai giao thức bị từ chối', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [{ type: 'webhook', config: { url: 'http://user:pass@127.0.0.1/' } }] }));
  ok(r.status === 400, 'webhook kèm tài khoản trong URL bị từ chối', r.data);
  r = await mgr.post('/api/automation/rules', ruleBody({ actions: [{ type: 'notify', config: { recipients: [], title: 'x' } }] }));
  ok(r.status === 400, 'thông báo không có người nhận bị từ chối', r.data);

  section('Luật nhiều hành động chạy đúng');
  r = await mgr.post('/api/automation/rules', ruleBody({
    name: 'X: giao việc, báo, ghi Y, nhắn kênh, webhook',
    conditions: { match: 'all', groups: [{ match: 'all', items: [{ source: 'payload', field: 'table_id', op: 'eq', value: String(X.id) }, { source: 'object', field: 'label', op: 'contains', value: 'hop dong' }] }] },
    actions: [
      { type: 'create_task', config: { title: 'Xử lý: {{title}}', description: 'Từ bảng {{table_name}}, {{link}}', assignee: { kind: 'user', id: staff.user.id }, due: { kind: 'days', days: 3 }, priority: 'high', followers: [{ kind: 'var', field: 'actor_id' }] } },
      { type: 'notify', config: { recipients: [{ kind: 'user', id: staff.user.id }, { kind: 'var_head', field: 'obj.created_by' }], title: 'Bản ghi mới: {{title}}', body: 'Người tạo {{actor_id|name}}, ngày {{today|date}}' } },
      { type: 'create_record', config: { table_id: Y.id, values: [{ col_id: Y.prim, value: 'Từ X: {{title}}' }] } },
      { type: 'chat', config: { conversation_id: conv.id, body: 'Tự động: có bản ghi {{title}}' } },
      { type: 'webhook', config: { url: `http://127.0.0.1:${HOOK_PORT}/nhan`, secret: SECRET, fields: [{ key: 'ten', value: '{{title}}' }, { key: 'bang', value: '{{obj.table_name}}' }] } },
    ],
  }));
  ok(r.status === 200, 'tạo luật 5 hành động', r.data);
  const RA = r.data.id;
  r = await mgr.get(`/api/automation/rules/${RA}`);
  ok(r.data.run_as === mgr.user.id && r.data.actions[4].config.secret === '' && r.data.actions[4].config.secret_set === true, 'luật chạy dưới danh nghĩa người lưu; khóa webhook được che', r.data.actions && r.data.actions[4]);
  r = await mgr.get(`/api/automation/rules/${RA}/secret?action=${r.data.actions[4].id}`);
  ok(r.status === 200 && r.data.secret === SECRET, 'xem khóa ký webhook (có ghi nhật ký)');
  r = await addRec(mgr, X, 'Không khớp điều kiện');
  await sleep(1200);
  r = await admin.get(`/api/automation/runs?rule_id=${RA}`);
  ok(r.data.total === 0, 'điều kiện không khớp: không chạy');
  r = await addRec(mgr, X, 'Hợp đồng thi công số 15');
  const rows = await waitRuns(RA, 1);
  const run = rows[0];
  ok(run && run.status === 'success', 'luật chạy thành công', run);
  r = await admin.get(`/api/automation/runs/${run.id}`);
  const det = r.data;
  ok(det.results.length === 5 && det.results.every((x) => x.ok), 'đủ 5 hành động thành công', det.results);
  ok(det.payload.title === 'Hợp đồng thi công số 15' && det.payload.table_id === X.id, 'nhật ký có payload rút gọn', det.payload);

  // ── Dòng 579: NHẬT KÝ TỪNG BƯỚC phải đọc được, không chỉ là mảng thô ──
  // Chỉ cổng Rust mới có phần này; bản Node trả nhật ký cũ nên tự bỏ qua.
  if (det.steps_summary) {
    // Bước BỎ QUA (đã thành công ở lần chạy trước) không tốn thời gian nên không có thời lượng — đúng vậy.
    const daChay = det.results.filter((x) => !x.skipped);
    ok(daChay.length > 0 && daChay.every((x) => typeof x.ms === 'number'), 'mỗi bước đã chạy có thời lượng', det.results.map((x) => x.ms));
    ok(daChay.every((x) => typeof x.at === 'string' && x.at.length >= 10), 'mỗi bước đã chạy có thời điểm bắt đầu', det.results.map((x) => x.at));
    ok(det.results.every((x) => !!x.type_label && x.type_label !== x.type), 'mỗi bước có nhãn tiếng Việt', det.results.map((x) => x.type_label));
    ok(det.results.every((x, i) => x.step_no === i + 1), 'bước đánh số từ 1 cho người đọc', det.results.map((x) => x.step_no));
    const ss = det.steps_summary;
    ok(ss.steps === det.results.length && ss.failed === 0, 'tóm tắt đếm đúng số bước và số lỗi', ss);
    ok(ss.slowest_step >= 1 && ss.slowest_step <= det.results.length, 'tóm tắt chỉ ra bước chậm nhất', ss);
    // Tổng thời lượng các bước không được vượt thời lượng cả lần chạy: vượt là đo sai chỗ nào đó.
    ok(ss.sum_ms <= (det.duration_ms || 0) + 50, 'tổng thời lượng các bước nằm trong thời lượng cả lần chạy', { sum: ss.sum_ms, all: det.duration_ms });
    ok(ss.slowest_ms === Math.max(...daChay.map((x) => x.ms)), 'thời lượng bước chậm nhất khớp số đo từng bước', ss);
  }
  const taskRef = det.results[0].ref;
  r = await staff.get(`/api/tasks/${taskRef.id}`);
  ok(r.status === 200 && r.data.title === 'Xử lý: Hợp đồng thi công số 15' && r.data.assignee_id === staff.user.id && r.data.assigner_id === mgr.user.id && r.data.priority === 'high', 'tạo công việc đúng tiêu đề, người, người giao = người lưu luật', r.data && { t: r.data.title, a: r.data.assignee_id, g: r.data.assigner_id });
  ok(r.data.source_type === 'automation' && !!r.data.due_date, 'công việc có hạn, nguồn automation');
  r = await staff.get('/api/notifications');
  const nl = Array.isArray(r.data) ? r.data : (r.data.items || r.data.rows || r.data.notifications || []);
  ok(nl.some((n) => n.type === 'automation.notify' && n.title === 'Bản ghi mới: Hợp đồng thi công số 15'), 'gửi thông báo trong hệ thống (biến mẫu thay đúng)', nl.slice(0, 2));
  r = await mgr.get(`/api/tables/${Y.id}/records`);
  ok(r.data.records.some((x) => x.label === 'Từ X: Hợp đồng thi công số 15' && x.source === 'automation'), 'tạo bản ghi bảng Y');
  const hk = hooks.find((x) => x.path === '/nhan');
  ok(hk && hk.valid && hk.event === 'tables.record.created' && hk.body.data.ten === 'Hợp đồng thi công số 15' && hk.body.data.bang === 'Luật X', 'webhook nhận dữ liệu, chữ ký HMAC-SHA256 hợp lệ', hk);
  ok(hk && !JSON.stringify(hk.body).includes('perms') && !('password_hash' in hk.body.payload), 'payload webhook không chứa dữ liệu nhạy cảm');
  r = await mgr.get(`/api/chat/conversations/${conv.id}/messages`);
  const msgs = Array.isArray(r.data) ? r.data : (r.data.messages || r.data.items || []);
  ok(det.results[3].ok, 'gửi tin vào kênh Tin nhắn', det.results[3]);

  section('Chống vòng lặp');
  // Luật B: bản ghi mới ở Y → ghi lại vào X (X → Y → X: luật A không được kích hoạt lại)
  r = await mgr.post('/api/automation/rules', ruleBody({
    name: 'Y ghi về X', conditions: { groups: [{ items: [{ field: 'table_id', op: 'eq', value: String(Y.id) }] }] },
    actions: [{ type: 'create_record', config: { table_id: X.id, values: [{ col_id: X.prim, value: 'Vòng: {{title}} hợp đồng' }] } }],
  }));
  const RB = r.data.id;
  const beforeA = (await admin.get(`/api/automation/runs?rule_id=${RA}`)).data.total;
  await addRec(mgr, X, 'Hợp đồng vòng lặp');
  await waitRuns(RB, 1);
  await sleep(1500);
  const runsA = (await admin.get(`/api/automation/runs?rule_id=${RA}`)).data.rows;
  ok(runsA.length === beforeA + 2 && runsA[0].status === 'skipped' && /chống vòng lặp/.test(runsA[0].reason), 'luật A không tự kích hoạt lại qua chuỗi A, B (ghi nhật ký bỏ qua)', runsA.slice(0, 2));
  r = await mgr.get(`/api/tables/${X.id}/records`);
  ok(r.data.total === 4, 'không sinh bản ghi vô hạn (4 bản ghi: 3 tạo tay + 1 do luật B)', r.data.total);
  await mgr.post(`/api/automation/rules/${RB}/toggle`, { enabled: false });
  // Chuỗi 4 cấp: C1 → C2 → C3 → C4 → C5; cấp thứ 4 bị dừng (độ sâu tối đa 3)
  const chainIds = [];
  for (const [a, b] of [[C1, C2], [C2, C3], [C3, C4], [C4, C5]]) {
    r = await mgr.post('/api/automation/rules', ruleBody({ name: `Chuỗi ${a.id}`, conditions: { groups: [{ items: [{ field: 'table_id', op: 'eq', value: String(a.id) }] }] }, actions: [{ type: 'create_record', config: { table_id: b.id, values: [{ col_id: b.prim, value: '{{title}}+' }] } }] }));
    chainIds.push(r.data.id);
  }
  await addRec(mgr, C1, 'Gốc');
  await waitRuns(chainIds[3], 1);
  const last = (await admin.get(`/api/automation/runs?rule_id=${chainIds[3]}`)).data.rows[0];
  ok(last && last.status === 'skipped' && /độ sâu/.test(last.reason) && last.depth === 3, 'chuỗi vượt độ sâu 3 bị dừng', last);
  r = await mgr.get(`/api/tables/${C4.id}/records`);
  const r5 = await mgr.get(`/api/tables/${C5.id}/records`);
  ok(r.data.total === 1 && r5.data.total === 0, 'bản ghi tạo đến cấp 3, không sang cấp 4', [r.data.total, r5.data.total]);
  for (const id of chainIds) await mgr.post(`/api/automation/rules/${id}/toggle`, { enabled: false });

  section('Không vượt quyền, nhật ký lỗi, chạy lại');
  r = await mgr.post('/api/automation/rules', ruleBody({
    name: 'Ghi vào bảng nhân viên', conditions: { groups: [{ items: [{ field: 'table_id', op: 'eq', value: String(X.id) }, { field: 'title', op: 'contains', value: 'quyen' }] }] },
    actions: [{ type: 'create_record', config: { table_id: S.id, values: [{ col_id: S.prim, value: '{{title}}' }] } }, { type: 'notify', config: { recipients: [{ kind: 'user', id: kh.user.id }], title: 'Đã chạy {{title}}' } }],
  }));
  ok(r.status === 200, 'tạo luật ghi vào bảng được cấp quyền Biên tập');
  const RP = r.data.id;
  await staff.put(`/api/tables/${S.id}/members`, { members: [] }); // thu hồi quyền
  await addRec(mgr, X, 'Kiểm quyền hợp đồng');
  const pr = (await waitRuns(RP, 1))[0];
  ok(pr && pr.status === 'partial' && /không có quyền/.test(pr.reason), 'người lưu luật mất quyền: hành động bị từ chối, ghi lý do', pr);
  r = await admin.get('/api/notifications');
  const an = Array.isArray(r.data) ? r.data : (r.data.items || r.data.rows || r.data.notifications || []);
  ok(an.some((n) => n.type === 'automation.failed'), 'quản trị nhận thông báo khi luật lỗi', an.slice(0, 2));
  await staff.put(`/api/tables/${S.id}/members`, { members: [{ kind: 'user', ref_id: mgr.user.id, role: 'editor' }] });
  r = await mgr.post(`/api/automation/runs/${pr.id}/retry`);
  ok(r.status === 200 && r.data.status === 'success' && r.data.results[1].skipped, 'chạy lại chỉ hành động lỗi, thành công', r.data);
  r = await mgr.post(`/api/automation/runs/${pr.id}/retry`);
  ok(r.status === 400, 'không chạy lại lần thứ hai', r.data);
  r = await staff.get(`/api/tables/${S.id}/records`);
  ok(r.data.records.some((x) => x.label === 'Kiểm quyền hợp đồng'), 'bản ghi được tạo sau khi chạy lại');
  // Đối tượng người lưu luật không xem được: không chạy, chỉ đếm
  r = await mgr.post('/api/automation/rules', ruleBody({ name: 'Mọi bản ghi', actions: [{ type: 'notify', config: { recipients: [{ kind: 'user', id: mgr.user.id }], title: 'Có bản ghi: {{title}}' } }] }));
  const RD = r.data.id;
  await addRec(staff, PRIV, 'Bí mật của nhân viên');
  await sleep(1500);
  r = await mgr.get(`/api/automation/rules/${RD}`);
  const rdRuns = (await admin.get(`/api/automation/runs?rule_id=${RD}`)).data.total;
  ok(r.data.denied_count >= 1 && rdRuns === 0, 'sự kiện của bảng người lưu luật không xem được: không chạy (không lộ tiêu đề)', { denied: r.data.denied_count, rdRuns });
  await mgr.post(`/api/automation/rules/${RD}/toggle`, { enabled: false });
  // Người lưu luật mất quyền automation.manage
  await setMgrPerm(false);
  await addRec(mgr, X, 'Hợp đồng sau thu hồi');
  await sleep(1500);
  const ra2 = (await admin.get(`/api/automation/runs?rule_id=${RA}`)).data.rows[0];
  ok(ra2.status === 'failed' && /automation\.manage/.test(ra2.reason), 'người lưu luật mất quyền automation.manage: luật không chạy, báo lỗi', ra2);
  r = await mgr.get('/api/automation/rules');
  ok(r.status === 403, 'mất quyền: không vào được module', r.status);
  await setMgrPerm(true);

  section('Webhook lỗi, tự thử lại, chạy lại');
  r = await mgr.post('/api/automation/rules', ruleBody({ name: 'Webhook hỏng', conditions: { groups: [{ items: [{ field: 'title', op: 'contains', value: 'webhook' }] }] }, actions: [{ type: 'webhook', config: { url: `http://127.0.0.1:${HOOK_PORT}/loi`, secret: SECRET } }] }));
  const RW = r.data.id;
  failNext = 1;
  await addRec(mgr, X, 'webhook thử lại');
  const w1 = (await waitRuns(RW, 1))[0];
  ok(w1 && w1.status === 'success' && hooks.filter((x) => x.path === '/loi').length === 2, 'webhook trả 500 lần đầu: tự thử lại và thành công', { w1, n: hooks.filter((x) => x.path === '/loi').length });
  failNext = 5;
  await addRec(mgr, X, 'webhook lỗi hẳn');
  const w2 = (await waitRuns(RW, 2, 15000))[0];
  ok(w2 && w2.status === 'failed' && /500/.test(w2.reason), 'webhook lỗi sau 3 lần thử: ghi lỗi', w2);
  failNext = 0;
  r = await mgr.post(`/api/automation/runs/${w2.id}/retry`);
  ok(r.status === 200 && r.data.status === 'success', 'chạy lại webhook khi máy nhận đã hoạt động', r.data);
  await mgr.put(`/api/automation/rules/${RW}`, { name: 'Webhook cổng đóng', event: 'tables.record.created', conditions: { groups: [{ items: [{ field: 'title', op: 'contains', value: 'cong dong' }] }] }, actions: [{ type: 'webhook', config: { url: 'http://127.0.0.1:9/' } }] });
  await addRec(mgr, X, 'webhook cong dong');
  const w3 = (await waitRuns(RW, 4, 30000))[0];
  ok(w3 && w3.status === 'failed' && /Không gọi được/.test(w3.reason), 'webhook tới cổng đóng: báo không gọi được', w3);

  section('Chạy thử, điều kiện VÀ/HOẶC');
  const cond = { match: 'any', groups: [
    { match: 'all', items: [{ field: 'type_name', op: 'contains', value: 'mua sam' }, { field: 'amount', op: 'gt', value: '50000000' }] },
    { match: 'all', items: [{ field: 'urgent', op: 'eq', value: '1' }] },
  ] };
  const tb = (payload) => mgr.post('/api/automation/test', { rule: { name: 't', event: 'request.approved', conditions: cond, actions: [{ type: 'notify', config: { recipients: [{ kind: 'var', field: 'requester_id' }], title: 'Đề xuất {{code}} của {{requester_id|name}}' } }] }, payload });
  r = await tb({ id: 1, type_name: 'Mua sắm', amount: 60000000, requester_id: staff.user.id, code: 'ĐX-1' });
  ok(r.status === 200 && r.data.matched === true && r.data.preview[0].title === `Đề xuất ĐX-1 của ${staff.user.full_name}`, 'chạy thử: khớp nhóm 1 (VÀ), xem trước nội dung', r.data);
  r = await tb({ id: 1, type_name: 'Mua sắm', amount: 10000000 });
  ok(r.data.matched === false, 'chạy thử: số nhỏ hơn ngưỡng không khớp');
  r = await tb({ id: 1, type_name: 'Văn phòng phẩm', urgent: 1 });
  ok(r.data.matched === true, 'chạy thử: khớp nhóm 2 (HOẶC)');
  r = await tb({ id: 1, type_name: 'Văn phòng phẩm', urgent: 0, amount: 'abc' });
  ok(r.data.matched === false && r.data.conditions.length === 3, 'chạy thử trả chi tiết từng điều kiện');
  r = await mgr.post(`/api/automation/rules/${RA}/test`, { payload: { id: 99999, table_id: X.id, title: 'Không tồn tại' } });
  ok(r.status === 200 && r.data.matched === false && r.data.object.status === 'missing', 'chạy thử với đối tượng không tồn tại: điều kiện đối tượng không khớp', r.data.object);

  section('Bật/tắt, nhân bản, sửa, xóa');
  r = await mgr.post(`/api/automation/rules/${RA}/duplicate`);
  ok(r.status === 200, 'nhân bản luật');
  const RC = r.data.id;
  r = await mgr.get(`/api/automation/rules/${RC}`);
  ok(r.data.enabled === false && /bản sao/.test(r.data.name) && r.data.actions.length === 5 && r.data.actions[4].config.secret_set, 'bản sao tắt sẵn, giữ hành động, giữ khóa webhook', r.data);
  r = await mgr.post(`/api/automation/rules/${RA}/toggle`, { enabled: false });
  ok(r.status === 200 && r.data.enabled === false, 'tắt luật');
  const nBefore = (await admin.get(`/api/automation/runs?rule_id=${RA}`)).data.total;
  await addRec(mgr, X, 'Hợp đồng khi tắt');
  await sleep(1200);
  ok((await admin.get(`/api/automation/runs?rule_id=${RA}`)).data.total === nBefore, 'luật tắt không chạy');
  r = await staff.get(`/api/automation/rules/${RA}`);
  ok(r.status === 403, 'người khác không có quyền không xem luật', r.status);
  r = await admin.put(`/api/automation/rules/${RC}`, { name: 'Sửa bởi quản trị', event: 'task.done', conditions: { groups: [] }, actions: [{ type: 'notify', config: { recipients: [{ kind: 'role', code: 'director' }], title: 'Việc {{title}} xong' } }] });
  ok(r.status === 200, 'người khác sửa luật');
  r = await admin.get(`/api/automation/rules/${RC}`);
  ok(r.data.run_as === admin.user.id, 'người sửa trở thành người chạy luật (không mượn quyền người tạo cũ)', r.data.run_as);
  r = await admin.del(`/api/automation/rules/${RC}`);
  ok(r.status === 200, 'xóa luật');
  r = await admin.get(`/api/automation/rules/${RC}`);
  ok(r.status === 404, 'luật đã xóa không còn');
  r = await admin.get('/api/automation/runs?status=failed');
  ok(r.status === 200 && r.data.rows.every((x) => x.status === 'failed') && r.data.counts.success > 0, 'lọc nhật ký theo trạng thái, có thống kê', r.data.counts);

  section('Chuyển bước, đánh dấu thất bại phiếu quy trình');
  r = await mgr.get('/api/workflow/templates?lite=1');
  const tpls = Array.isArray(r.data) ? r.data : (r.data.rows || r.data.items || []);
  let job = null;
  for (const t of tpls) { const x = await mgr.post('/api/workflow/jobs', { template_id: t.id, title: 'Phiếu thử liên kết tự động' }); if (x.status === 200) { job = x.data; break; } }
  ok(!!job, 'tạo phiếu quy trình thử', tpls.length);
  if (job) {
    const before = (await mgr.get(`/api/workflow/jobs/${job.id}`)).data;
    r = await mgr.post('/api/automation/rules', ruleBody({ name: 'Chuyển bước phiếu', conditions: { groups: [{ items: [{ field: 'title', op: 'eq', value: 'chuyen buoc' }] }] }, actions: [{ type: 'workflow', config: { op: 'advance', job: String(job.id), note: 'Tự động chuyển bước' } }] }));
    ok(r.status === 200, 'tạo luật chuyển bước');
    const RWF = r.data.id;
    await addRec(mgr, X, 'chuyển bước');
    const wr = (await waitRuns(RWF, 1))[0];
    const after = (await mgr.get(`/api/workflow/jobs/${job.id}`)).data;
    ok(wr && (wr.status === 'success' ? after.current_step_id !== before.current_step_id || after.status !== 'active' : /quyền|Chỉ|Cần|bước/.test(wr.reason || '')), 'chuyển bước phiếu (hoặc báo lý do đúng theo quyền xử lý)', { wr, before: before.current_step_id, after: after.current_step_id });
    r = await mgr.post('/api/automation/rules', ruleBody({ name: 'Phiếu thất bại', conditions: { groups: [{ items: [{ field: 'title', op: 'eq', value: 'that bai' }] }] }, actions: [{ type: 'workflow', config: { op: 'fail', job: String(job.id), reason: 'Hồ sơ không đủ điều kiện' } }] }));
    const RF = r.data.id;
    await admin.post(`/api/automation/rules/${RWF}/toggle`, { enabled: false });
    await addRec(mgr, X, 'thất bại');
    const fr = (await waitRuns(RF, 1))[0];
    const j2 = (await mgr.get(`/api/workflow/jobs/${job.id}`)).data;
    ok(fr && ((fr.status === 'success' && j2.status === 'failed') || (fr.status !== 'success' && /quyền|Chỉ|xử lý/.test(fr.reason || ''))), 'đánh dấu thất bại phiếu (hoặc từ chối nếu không có quyền xử lý)', { fr, status: j2.status });
  }
  srv.close();
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
