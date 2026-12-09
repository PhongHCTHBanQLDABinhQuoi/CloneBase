// Khói: các endpoint mở rộng KPI/Mục tiêu trả 200 trên dữ liệu mới.
import { Client, makeTally, E } from './client.mjs';
const t = makeTally();
const U = await E.personas();
await new Client('admin').login('admin', E.env.ADMIN_PW);
const hr = await new Client('hr').login(U.hr.username);
const staff = await new Client('staff').login(U.staff.username);
for (const [c, p] of [[hr, '/kpi/ext/meta'], [hr, '/kpi/compare?scope=org'], [staff, '/kpi/compare'], [hr, '/kpi/annual'], [hr, '/kpi/matrix'], [hr, '/kpi/products/catalog'], [staff, '/kpi/products/sheets'], [staff, '/goals/ext/config'], [staff, '/goals/scoreboard?period_id=1']]) {
  const r = await c.get(p); t.ok(r.status === 200, p, r.data);
}
process.exit(t.report('smoke kpi-goals'));
