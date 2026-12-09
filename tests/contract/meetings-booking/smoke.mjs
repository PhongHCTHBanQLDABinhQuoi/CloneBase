// Khói: danh sách/chi tiết cuộc họp (dữ liệu mẫu seed), thống kê, mẫu, quy định, xem trước đặt lặp lại nhiều tài nguyên.
import { Client, makeTally, E } from './client.mjs';
const t = makeTally();
const U = await E.personas();
await new Client('admin').login('admin', E.env.ADMIN_PW);
const hr = await new Client('hr').login(U.hr.username);
const clerk = await new Client('clerk').login(U.clerk.username);
const list = await hr.get('/meetings?scope=org&limit=5');
t.ok(list.status === 200 && list.data.length, 'list meetings', list.data);
const m = await hr.get(`/meetings/${list.data[0].id}`);
t.ok(m.status === 200 && Array.isArray(m.data.agenda) && m.data.conclusion, 'meeting detail ext', m.data);
for (const p of ['/meetings/stats', '/meetings/templates', '/booking/rules', '/booking/resources', `/meetings/${list.data[0].id}/print-data?doc=invite`]) { const r = await hr.get(p); t.ok(r.status === 200, p, r.data); }
const res = (await clerk.get('/booking/resources')).data;
const d = new Date(Date.now() + 86400000 * 2); const ymd = d.toISOString().slice(0, 10);
const pv = await clerk.post('/booking/bookings/batch/preview', { resources: [{ kind: res[0].kind, id: res[0].id }, { kind: res[1].kind, id: res[1].id }], title: 'Thử', start_at: `${ymd} 08:00`, end_at: `${ymd} 10:00`, destination: 'X', repeat: { freq: 'daily', until: new Date(Date.now() + 86400000 * 9).toISOString().slice(0, 10) } });
t.ok(pv.status === 200, 'batch preview', pv.data);
process.exit(t.report('smoke meetings-booking'));
