const { ok, login, summary, E } = require('./lib');
(async () => {
  const hr = await login((await E.personas()).hr.username);
  let r = await hr.get('/payroll/templates'); ok(r.status === 200 && r.data.length === 2, 'templates', r.data);
  r = await hr.get('/payroll/sources'); ok(r.status === 200, 'sources', r.data);
  console.log(JSON.stringify(r.data.groups.map(g => [g.key, g.items.map(i => i.key + (i.available ? '' : '(x)'))])));
  r = await hr.get('/payroll/config'); ok(r.status === 200, 'config', r.data); console.log(JSON.stringify(r.data.current.values));
  const tpl = (await hr.get('/payroll/templates')).data.find(t => /viên chức/.test(t.name));
  r = await hr.get(`/payroll/templates/${tpl.id}`); ok(r.status === 200 && !r.data.errors.length, 'tpl vc no errors', r.data.errors);
  r = await hr.post('/payroll/periods', { template_id: tpl.id, month: 3, year: 2026, add_all: true }); ok(r.status === 200, 'create period', r.data);
  console.log(JSON.stringify(r.data.sync).slice(0, 800));
  const pid = r.data.id;
  r = await hr.get(`/payroll/periods/${pid}`); ok(r.status === 200, 'get period', r.data);
  console.log(r.data.rows.length, JSON.stringify(r.data.rows[0]).slice(0, 600), JSON.stringify(r.data.sync).slice(0, 400));
  process.exit(summary('SMOKE'));
})().catch((e) => { console.error(e); process.exit(1); });
