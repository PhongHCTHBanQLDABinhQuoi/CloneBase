// Kiểm thử trong tiến trình module Hồ sơ nhân sự + Hội nhập: dịch vụ ctx.hrmService/ctx.onboardingService, hook bàn giao,
// tác vụ hằng ngày, không lộ CCCD/tài khoản trong thông báo và nhật ký.
// PHỤ THUỘC SQLite + mã nguồn Node: chạy sau test-api.mjs trên BẢN SAO app.db (DB_PATH) — nạp server/index.js trong tiến trình.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const E = require('../lib/env.cjs');
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOff = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const TODAY = dayOff(0);
let pass = 0; let fail = 0; const failures = [];
function ok(name, cond, detail) { if (cond) pass++; else { fail++; failures.push(`${name}${detail !== undefined ? ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}` : ''}`); } }

let COPY = null;
// ---------------------------------------------------------------- Kiểm thử trong tiến trình (dịch vụ, hook bàn giao)
async function inProcess(U, ids) {
  Object.assign(process.env, { DATA_DIR: COPY, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file' });
  const { bootstrap, createApp } = require(E.repoPath('server/index.js'));
  const origLog = console.log; console.log = () => {};
  const ctx = bootstrap(); createApp(ctx);
  console.log = origLog;
  const h = ctx.hrmService; const ob = ctx.onboardingService; const db = ctx.db;
  const cols = db.all('PRAGMA table_info(hrm_dependents)').map((c) => c.name).join(',');
  ok('P1 bảng hrm_dependents đúng cột', cols === 'id,user_id,full_name,relation,dob,id_number,tax_code,is_tax_dependent,from_date,to_date,note,created_at,updated_at,deleted_at', cols);
  const pos = await h.positions();
  ok('P2 hrmService.positions() vị trí đang dùng', Array.isArray(pos) && pos.length >= 17 && pos.every((p) => p.active === 1 && p.id && p.name) && pos.some((p) => p.id === ids.JP), pos.length);
  let err = null; try { h.upsertProfile(U.staff5.id, { id_number: '079000000001' }, { by: U.hr.id }); } catch (e) { err = e; }
  ok('P3 upsertProfile kiểm trùng CCCD', err && err.status === 409, err && err.message);
  const up = h.upsertProfile(U.staff5.id, { job_position: 'Kế toán thử', staff_type: 'hdld', recruited_at: '2026-01-05', khong_ton_tai: 'x' }, { by: U.hr.id });
  ok('P4 upsertProfile gắn vị trí theo tên', db.value('SELECT job_position_id FROM hrm_profiles WHERE user_id = ?', U.staff5.id) === ids.JP && up.labels.length >= 3, up.labels);
  const bank = h.bankAccounts([U.staff4.id, U.staff.id]);
  ok('P5 bankAccounts', bank instanceof Map && bank.get(U.staff4.id).bank_account === '0123456780');
  ok('P6 taxDependentsAt', h.taxDependentsAt(U.staff.id, '2026-12-01').length === 1);
  ok('P7 findDuplicates', h.findDuplicates(U.staff5.id, { id_number: '079-000-000-001' }).length === 1);
  const hrUser = ctx.auth.loadUser(U.hr.id);
  const s1 = ob.start(hrUser, { employee_id: U.staff5.id, start_date: dayOff(3) });
  ok('P8 onboardingService.start (mẫu mặc định)', s1 && s1.id && s1.items > 5, s1);
  err = null; try { ob.start(hrUser, { employee_id: U.staff5.id, start_date: dayOff(3) }); } catch (e) { err = e; }
  ok('P9 start trùng → 409', err && err.status === 409);
  const s2 = ob.start(U.hr.id, { employee_id: U.mgr.id, start_date: TODAY, template_id: db.value(`SELECT id FROM ob_templates WHERE kind = 'offboard' LIMIT 1`) });
  ok('P10 start với id người khởi tạo, mẫu nghỉ việc', s2 && s2.id);
  ok('P11 alias startProcess', typeof ob.startProcess === 'function');
  // Hook bàn giao
  const hm = ctx.modules.find((m) => m.id === 'hrm'); const om = ctx.modules.find((m) => m.id === 'onboarding');
  let hv = await hm.handover(ctx, { from: U.hr2.id, to: U.hr.id, dryRun: true, actor: hrUser });
  ok('P12 handover hrm đếm (dry run)', hv.count >= 2 && db.value(`SELECT assigned_to FROM hrm_change_requests WHERE id = ?`, ids.CRH) === U.hr2.id, hv);
  hv = await hm.handover(ctx, { from: U.hr2.id, to: U.hr.id, dryRun: false, actor: hrUser });
  ok('P13 handover hrm chuyển', db.value(`SELECT assigned_to FROM hrm_change_requests WHERE id = ?`, ids.CRH) === U.hr.id && Number(ctx.settings.get('hrm.change_reviewer_id')) === U.hr.id);
  const owned = db.value(`SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id = ? AND p.employee_id <> ? AND i.item_kind = 'task'`, U.hr.id, U.hr.id);
  let ov = await om.handover(ctx, { from: U.hr.id, to: U.hr2.id, dryRun: true, actor: hrUser });
  ok('P14 handover hội nhập đếm', ov.count >= owned && owned >= 1, [ov, owned]);
  ov = await om.handover(ctx, { from: U.hr.id, to: U.hr2.id, dryRun: false, actor: hrUser });
  ok('P15 handover hội nhập chuyển', db.value(`SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id = ? AND p.employee_id <> ? AND i.item_kind = 'task'`, U.hr.id, U.hr.id) === 0);
  ok('P16 bước tự thực hiện không bị chuyển', db.value(`SELECT COUNT(*) FROM ob_items WHERE item_kind IN ('read_ack','form') AND owner_id = ?`, U.hr2.id) === 0);
  // Tác vụ hằng ngày chạy được
  const j1 = h.runDecisionJob(); const j2 = h.runReminders(); const j3 = h.runDocReminders(); const j4 = ob.runProbationReminders(); const j5 = h.runLeaveReminders();
  ok('P17 tác vụ hằng ngày chạy không lỗi', j1 && j2 && j3 && j4 && j5);
  const nb = db.all(`SELECT title, body FROM notifications WHERE type LIKE 'hrm.%' OR type LIKE 'onboarding.%'`);
  ok('P18 thông báo không chứa CCCD, tài khoản', nb.every((n) => !/079000000001|0123456780|079000000006/.test(`${n.title} ${n.body}`)), nb.length);
  const al = db.all(`SELECT summary, data FROM audit_logs WHERE action LIKE 'hrm.%'`);
  ok('P19 nhật ký không chứa CCCD, tài khoản', al.every((a) => !/079000000001|0123456780|079000000006|079000000004/.test(`${a.summary} ${a.data}`)), al.filter((a) => /0790000000|0123456780/.test(`${a.summary} ${a.data}`)).slice(0, 3));
  const ev = []; ctx.events.on('hrm.decision.applied', (p) => ev.push(p));
  ctx.db.close();
}

(async () => {
  const stateFile = path.join(E.env.DATA_DIR, 'hrm-contract-state.json');
  if (!fs.existsSync(stateFile)) { console.log('Thiếu kết quả test-api.mjs (hrm-contract-state.json) — chạy test-api.mjs trước.'); process.exit(E.report(0, 1)); }
  const { U, ids } = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  // Bản sao nhất quán của CSDL đang chạy (không đụng máy chủ đang phục vụ)
  COPY = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-hrm-inproc-'));
  const { DatabaseSync } = require('node:sqlite');
  const s = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
  s.exec(`VACUUM INTO '${path.join(COPY, 'app.db').replace(/\\/g, '/').replace(/'/g, "''")}'`); s.close();
  try { await inProcess(U, ids); } catch (e) { fail++; failures.push(`Lỗi trong tiến trình: ${e.stack}`); }
  try { fs.rmSync(COPY, { recursive: true, force: true }); } catch { /* Windows: tệp còn khóa */ }
  console.log(`\nKẾT QUẢ (trong tiến trình Hồ sơ – Hội nhập): ${pass} đạt, ${fail} lỗi`);
  for (const f of failures) console.log(' - ' + f);
  process.exit(E.report(pass, fail));
})();
