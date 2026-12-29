// Danh sách máy chủ webhook được phép (settings 'automation.webhook_hosts'): kiểm lúc lưu và lúc chạy.
// Hai đường chạy: bấm "chạy thật" (cổng đang giữ /api/automation) và sự kiện bảng dữ liệu (bộ nghe sự kiện của Node).
const http = require('http');
const { DatabaseSync } = require('node:sqlite');
const { ok, section, summary, Client, sleep, E } = require('../tables-automation/lib');

const KEY = 'automation.webhook_hosts';
const db = new DatabaseSync(E.env.DB_PATH);
db.exec('PRAGMA busy_timeout = 8000');
const allow = (list) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(list));
const unset = () => db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);

(async () => {
  let hits = 0;
  const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => { hits++; res.writeHead(200); res.end('ok'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const admin = await new Client('admin').login('admin', E.env.ADMIN_PW, E.env.TEST_PW);
  const t = await admin.post('/api/tables', { name: 'Bảng thử máy chủ webhook' });
  const tbl = (await admin.get(`/api/tables/${t.data.id}`)).data;
  const hook = (url) => [{ type: 'webhook', config: { url } }];
  const rule = (url) => ({
    name: 'Máy chủ webhook', event: 'tables.record.created', actions: hook(url),
    conditions: { groups: [{ items: [{ field: 'table_id', op: 'eq', value: String(tbl.id) }] }] },
  });
  const byIp = `http://127.0.0.1:${port}/nhan`;
  const byName = `http://localhost:${port}/nhan`;
  let id = 0;
  const manual = async () => {
    const r = await admin.post(`/api/automation/rules/${id}/test`, { execute: true, payload: { id: 1, table_id: tbl.id, title: 'thử' } });
    const run = (r.data && r.data.run) || {};
    return { status: run.status, message: ((run.results || [])[0] || {}).message || JSON.stringify(r.data) };
  };
  let seen = 0;
  const byEvent = async () => {
    await admin.post(`/api/tables/${tbl.id}/records`, { data: { [`c${tbl.columns[0].id}`]: 'bản ghi thử' } });
    for (let i = 0; i < 40; i++) {
      const rows = ((await admin.get(`/api/automation/runs?rule_id=${id}&size=100`)).data.rows || []).filter((x) => x.trigger === 'event' && x.status !== 'running');
      if (rows.length > seen) { seen = rows.length; return rows[0]; }
      await sleep(300);
    }
    return {};
  };
  const denied = (r, re) => r.status === 400 && re.test(r.data.error || '');
  const NOT_LISTED = /không có trong danh sách/;

  section('Danh sách để trống: không giới hạn');
  allow([]);
  let r = await admin.post('/api/automation/rules', rule(byIp));
  ok(r.status === 200, 'để trống: lưu được luật', r.data);
  id = r.data.id;
  let m = await manual();
  ok(m.status === 'success' && hits === 1, 'để trống: chạy thật gọi được', m);

  section('Máy chủ ngoài danh sách');
  allow(['hooks.example.vn']);
  r = await admin.post('/api/automation/rules', rule(byIp));
  ok(denied(r, NOT_LISTED), 'ngoài danh sách: không tạo được luật', r.data);
  r = await admin.put(`/api/automation/rules/${id}`, rule(byIp));
  ok(denied(r, NOT_LISTED), 'ngoài danh sách: không sửa được luật', r.data);
  r = await admin.post('/api/automation/test', { rule: rule(byIp), payload: {} });
  ok(denied(r, NOT_LISTED), 'ngoài danh sách: luật chưa lưu bị từ chối', r.data);
  r = await admin.post(`/api/automation/rules/${id}/duplicate`);
  ok(denied(r, NOT_LISTED), 'ngoài danh sách: không nhân bản được', r.data);
  m = await manual();
  ok(m.status === 'failed' && NOT_LISTED.test(m.message) && hits === 1, 'luật đã lưu từ trước: chạy thật bị chặn, không có gì được gửi', m);
  let run = await byEvent();
  ok(run.status === 'failed' && NOT_LISTED.test(run.reason || '') && hits === 1, 'luật đã lưu từ trước: chạy theo sự kiện bị chặn, không có gì được gửi', run);

  section('Máy chủ trong danh sách');
  allow(['127.0.0.1']);
  r = await admin.put(`/api/automation/rules/${id}`, rule(byIp));
  ok(r.status === 200, 'trong danh sách: lưu được', r.data);
  m = await manual();
  ok(m.status === 'success' && hits === 2, 'trong danh sách: chạy thật gọi được', m);
  run = await byEvent();
  ok(run.status === 'success' && hits === 3, 'trong danh sách: chạy theo sự kiện gọi được', run);

  section('Kiểm địa chỉ sau khi phân giải tên miền');
  allow(['localhost']);
  r = await admin.post('/api/automation/rules', rule(byName));
  ok(denied(r, /địa chỉ nội bộ/), 'tên có trong danh sách nhưng trỏ vào địa chỉ nội bộ chưa liệt kê: từ chối', r.data);
  allow(['localhost', '127.0.0.1', '::1']);
  r = await admin.put(`/api/automation/rules/${id}`, rule(byName));
  ok(r.status === 200, 'liệt kê cả địa chỉ nội bộ: lưu được', r.data);
  m = await manual();
  ok(m.status === 'success' && hits === 4, 'gọi theo tên: chạy thật gọi được', m);
  run = await byEvent();
  ok(run.status === 'success' && hits === 5, 'gọi theo tên: chạy theo sự kiện gọi được', run);
  allow(['localhost']);
  m = await manual();
  ok(m.status === 'failed' && /địa chỉ nội bộ/.test(m.message) && hits === 5, 'bỏ địa chỉ khỏi danh sách: lúc chạy chặn lại', m);

  section('HTTPS');
  unset();
  r = await admin.put(`/api/automation/rules/${id}`, rule(`https://127.0.0.1:${port}/nhan`));
  ok(r.status === 200, 'lưu được luật https', r.data);
  m = await manual();
  ok(m.status === 'failed' && /Không gọi được webhook/.test(m.message) && hits === 5, 'https tới máy không nói TLS: báo không gọi được (đã thử bắt tay TLS)', m);

  await admin.del(`/api/automation/rules/${id}`);
  srv.close();
  summary();
})().catch((e) => { console.error(e); summary(); process.exit(1); }).finally(() => { unset(); db.close(); });
