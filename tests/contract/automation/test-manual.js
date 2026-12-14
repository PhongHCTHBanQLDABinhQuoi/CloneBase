// Chạy thật bằng tay (POST /rules/{id}/test {execute:true}): giao việc, ghi bản ghi, nhắn kênh, thông báo.
const { ok, section, summary, Client, E } = require('../tables-automation/lib');

(async () => {
  const P = await E.personas();
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);

  section('Chạy thật bằng tay');
  const t = await admin.post('/api/tables', { name: 'Bảng chạy tay' });
  const tbl = (await admin.get(`/api/tables/${t.data.id}`)).data;
  const conv = (await admin.get('/api/automation/meta')).data.conversations[0];
  const actions = [
    { type: 'create_task', config: { title: 'Chạy tay: {{title}}', assignee: { kind: 'user', id: admin.user.id }, due: { kind: 'days', days: 2 } } },
    { type: 'create_record', config: { table_id: tbl.id, values: [{ col_id: tbl.columns[0].id, value: 'Ghi tay {{title}}' }] } },
    { type: 'notify', config: { recipients: [{ kind: 'user', id: P.staff.id || admin.user.id }], title: 'Chạy tay {{title}}' } },
  ];
  if (conv) actions.push({ type: 'chat', config: { conversation_id: conv.id, body: 'Chạy tay {{title}}' } });
  let r = await admin.post('/api/automation/rules', { name: 'Chạy tay', event: 'task.done', enabled: false, conditions: { groups: [] }, actions });
  ok(r.status === 200, 'tạo luật', r.data);
  const id = r.data.id;
  r = await admin.post(`/api/automation/rules/${id}/test`, { execute: true, payload: { id: 1, title: 'thử' } });
  const run = r.data && r.data.run;
  ok(r.status === 200 && run && run.status === 'success' && run.results.length === actions.length, 'đủ hành động thành công', r.data);
  const ref = run && run.results[0] && run.results[0].ref;
  const task = ref ? (await admin.get(`/api/tasks/${ref.id}`)).data : {};
  ok(task.title === 'Chạy tay: thử' && task.source_type === 'automation' && !!task.due_date, 'công việc đúng tiêu đề, nguồn, hạn', task);
  const recs = (await admin.get(`/api/tables/${tbl.id}/records`)).data;
  ok((recs.records || []).some((x) => x.label === 'Ghi tay thử' && x.source === 'automation'), 'bản ghi được tạo', recs);
  r = await admin.del(`/api/automation/rules/${id}`);
  ok(r.status === 200, 'xóa luật thử');
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); });
