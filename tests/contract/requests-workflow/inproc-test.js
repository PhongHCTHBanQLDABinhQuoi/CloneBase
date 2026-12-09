// Kiểm thử trong tiến trình: sự kiện request.* / workflow.*, dịch vụ công khai ctx.workflowService, hook bàn giao, tự lưu trữ, email theo bước.
// PHỤ THUỘC SQLite + nạp mã server trong tiến trình: chạy trên BẢN SAO của DB_PATH (VACUUM INTO vào thư mục tạm),
// không đụng máy chủ đang chạy. Cần chạy SAU api-test.mjs (dùng quy trình mã TN3 do api-test tạo).
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/env.cjs');
const { DatabaseSync } = require('node:sqlite');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-contract-rw-inproc-'));
{
  const src = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
  src.exec(`VACUUM INTO '${path.join(WORK, 'app.db').replace(/\\/g, '/').replace(/'/g, "''")}'`);
  src.close();
}
Object.assign(process.env, { DATA_DIR: WORK, DISABLE_JOBS: 'true', MAIL_TRANSPORT: 'file', PORT: '0', HOST: '127.0.0.1' });
delete process.env.DB_FILE;
const { bootstrap, createApp } = require(E.repoPath('server', 'index.js'));
let pass = 0; let fail = 0; const fails = [];
const ok = (c, name, extra) => { if (c) pass++; else { fail++; fails.push(`${name}${extra !== undefined ? ` — ${JSON.stringify(extra).slice(0, 300)}` : ''}`); } };

(async () => {
  const ctx = bootstrap();
  createApp(ctx);
  const { db } = ctx;
  const events = [];
  for (const n of ['request.created', 'request.approved', 'request.rejected', 'request.returned', 'workflow.created', 'workflow.stage', 'workflow.done', 'workflow.failed']) {
    ctx.events.on(n, (p) => events.push({ n, p, inTx: db.txDepth }));
  }
  const P = await E.personas();
  const U = (username) => ctx.rbac.loadUser(db.get('SELECT id FROM users WHERE username = ?', username).id);
  // staff = nhân viên HCTH, mgr = phụ trách HCTH (quản lý trực tiếp), kt = phụ trách kế toán, staff5 = nhân viên HCTH khác
  const staff = U(P.staff.username); const mgr = U(P.mgr.username); const kt = U(P.mgrKt.username); const staff5 = U(P.staff5.username);
  const rs = ctx.requestsService;

  // ---------------------------------------------------------------- Sự kiện đề xuất
  const type = db.get(`SELECT id FROM req_types WHERE name = 'Đề xuất trực tiếp'`);
  const mk = (title) => db.insert('req_requests', { type_id: type.id, type_name: 'Đề xuất trực tiếp', fields: '[]', title, data: JSON.stringify({ ve_viec: 'x', noi_dung: 'y' }),
    approver_choices: JSON.stringify({ [rs.getType(type.id).steps[0].key]: [mgr.id] }), requester_id: staff.id, department_id: staff.department_id, status: 'draft', round: 0,
    created_by: staff.id, created_at: ctx.now(), updated_at: ctx.now() });
  const r1 = mk('Sự kiện 1'); const r2 = mk('Sự kiện 2'); const r3 = mk('Sự kiện 3');
  for (const id of [r1, r2, r3]) rs.tx(() => rs.submit(staff, rs.get(id)));
  ok(events.filter((e) => e.n === 'request.created').length === 3, 'phát request.created khi gửi', events.map((e) => e.n));
  ok(events.every((e) => e.inTx === 0), 'sự kiện phát sau khi giao dịch hoàn tất');
  const pc = events.find((e) => e.n === 'request.created').p;
  ok(pc.type === 'request' && pc.id && pc.title && pc.actor_id === staff.id && pc.data === undefined, 'payload tối thiểu, không có dữ liệu biểu mẫu', pc);
  rs.tx(() => rs.approve(mgr, rs.get(r1), 'ok'));
  ok(events.some((e) => e.n === 'request.approved' && e.p.id === r1 && e.p.status === 'approved'), 'phát request.approved', events.slice(-1));
  rs.tx(() => rs.reject(mgr, rs.get(r2), 'Không đồng ý'));
  ok(events.some((e) => e.n === 'request.rejected' && e.p.id === r2), 'phát request.rejected');
  rs.tx(() => rs.giveBack(mgr, rs.get(r3), 'Bổ sung'));
  ok(events.some((e) => e.n === 'request.returned' && e.p.id === r3), 'phát request.returned');
  const before = events.length;
  try { rs.tx(() => { rs.submit(staff, rs.get(r3)); throw new Error('rollback'); }); } catch (_) { /* mong đợi */ }
  ok(events.length === before && rs.get(r3).status === 'returned', 'giao dịch lỗi không phát sự kiện');

  // ---------------------------------------------------------------- Hook bàn giao (đề xuất)
  const rq = ctx.modules.find((m) => m.id === 'requests');
  rs.tx(() => rs.submit(staff, rs.get(r3)));
  db.run('INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)', r3, kt.id);
  let h = await rq.handover(ctx, { from: mgr.id, to: staff5.id, dryRun: true, actor: U('admin') });
  ok(h.count >= 1 && /Đề xuất/.test(h.label), 'bàn giao đề xuất (thử): đếm đúng', h);
  ok(rs.pendingApprovers(rs.get(r3).current_step_id).includes(mgr.id), 'chạy thử không thay đổi dữ liệu');
  h = await rq.handover(ctx, { from: mgr.id, to: staff5.id, dryRun: false, actor: U('admin') });
  ok(rs.pendingApprovers(rs.get(r3).current_step_id).includes(staff5.id), 'bàn giao: lượt duyệt chuyển sang người nhận', h);
  h = await rq.handover(ctx, { from: kt.id, to: staff5.id, dryRun: false, actor: U('admin').id });
  ok(rs.followerIds(r3).includes(staff5.id) && !rs.followerIds(r3).includes(kt.id), 'bàn giao: người theo dõi đề xuất mở', rs.followerIds(r3));

  // ---------------------------------------------------------------- Dịch vụ công khai ctx.workflowService
  const ws = ctx.workflowService;
  ok(['get', 'create', 'advance', 'fail', 'rollback'].every((k) => typeof ws[k] === 'function'), 'ctx.workflowService có get/create/advance/fail/rollback');
  const tpl = db.get(`SELECT id FROM wf_templates WHERE code = 'TN3'`) || db.get(`SELECT id FROM wf_templates ORDER BY id LIMIT 1`);
  // Cấu hình email (chế độ ghi tệp) + địa chỉ email người dùng
  ctx.mail.saveConfig({ host: 'smtp.example.test', from_addr: 'he-thong@example.test', app_url: 'http://127.0.0.1:8208' }, null);
  for (const u of [staff, mgr, kt, staff5]) db.run('UPDATE users SET email = ? WHERE id = ?', `nguoi-thu-${u.id}@example.test`, u.id);
  const mail0 = db.value(`SELECT COUNT(*) FROM email_queue WHERE kind LIKE 'workflow:%'`);
  let j = ws.create(staff.id, { template_id: tpl.id, title: 'Phiếu từ dịch vụ', data: { loai: 'Phức tạp', gia_tri: 5000 } });
  ok(j && j.id && j.status === 'active', 'create(user id, …) tạo phiếu', j);
  ok(events.some((e) => e.n === 'workflow.created' && e.p.id === j.id && e.p.type === 'workflow_job'), 'phát workflow.created');
  ok(db.value(`SELECT COUNT(*) FROM email_queue WHERE kind = 'workflow:enter'`) > mail0, 'email theo sự kiện vào bước (đã cấu hình SMTP)');
  const em = db.get(`SELECT subject, body_text FROM email_queue WHERE kind = 'workflow:enter' ORDER BY id DESC LIMIT 1`);
  ok(em && em.subject.includes(j.code) && !/5000|5\.000/.test(em.body_text), 'email có biến phiếu, không chứa dữ liệu trường', em);
  try { ws.advance(staff5, j.id, {}); ok(false, 'advance không có quyền phải bị chặn'); } catch (e) { ok(e.status === 403, 'advance: người không xử lý bị chặn', e.message); }
  try { ws.advance(staff, j.id, {}); ok(false, 'chưa xong việc cần làm phải chặn'); } catch (e) { ok(/việc cần làm/.test(e.message), 'advance tôn trọng việc cần làm bắt buộc', e.message); }
  db.run('UPDATE wf_checklist SET done = 1 WHERE job_id = ?', j.id);
  j = ws.advance(staff, j.id, { note: 'Chuyển qua dịch vụ' });
  ok(j.current_step_id && events.some((e) => e.n === 'workflow.stage' && e.p.id === j.id && e.p.direction === 'forward'), 'advance chuyển bước, phát workflow.stage', j);
  j = ws.rollback(staff5, j.id, { note: 'Kéo ngược qua dịch vụ' }, { force: true });
  ok(events.some((e) => e.n === 'workflow.stage' && e.p.direction === 'back'), 'rollback (force) kéo ngược, phát workflow.stage', j.current_step_id);
  try { ws.rollback(staff, j.id, {}); ok(false, 'rollback thiếu lý do'); } catch (e) { ok(e.status === 400, 'rollback cần lý do', e.message); }
  j = ws.fail(staff, j.id, { reason: 'Không đủ hồ sơ' });
  ok(j.status === 'failed' && events.some((e) => e.n === 'workflow.failed' && e.p.id === j.id), 'fail đánh dấu thất bại, phát workflow.failed', j.status);
  // Hoàn thành qua advance ở bước cuối
  let j2 = ws.create(staff, { template_id: tpl.id, title: 'Phiếu đơn giản', data: { loai: 'Đơn giản', gia_tri: 1 } });
  db.run('UPDATE wf_checklist SET done = 1 WHERE job_id = ?', j2.id);
  j2 = ws.advance(staff, j2.id, {});
  ok(ws.getStep(j2.current_step_id).step_key === 's4', 'advance + tự chuyển bước theo điều kiện', ws.getStep(j2.current_step_id));
  j2 = ws.advance(staff, j2.id, { note: 'Xong' });
  ok(j2.status === 'done' && events.some((e) => e.n === 'workflow.done' && e.p.id === j2.id), 'advance ở bước cuối hoàn thành phiếu, phát workflow.done', j2.status);
  try { ws.create(staff5, { template_id: 999999, title: 'x' }); ok(false, 'quy trình sai'); } catch (e) { ok(e.status === 400, 'create: quy trình không tồn tại', e.message); }
  ok(ws.get(j2.id).id === j2.id && ws.get(9999999) === null, 'get trả phiếu hoặc null');

  // ---------------------------------------------------------------- Tự lưu trữ sau N ngày
  db.run(`UPDATE wf_jobs SET completed_at = '2020-01-01 08:00:00' WHERE id = ?`, j2.id);
  const n = ws.tx(() => ws.autoArchive(null));
  ok(n >= 1 && ws.get(j2.id).archived_at, 'tự lưu trữ phiếu kết thúc quá N ngày', n);

  // ---------------------------------------------------------------- Hook bàn giao (quy trình)
  const wm = ctx.modules.find((m) => m.id === 'workflow');
  const j3 = ws.create(mgr, { template_id: tpl.id, title: 'Phiếu bàn giao', data: { loai: 'Phức tạp' } });
  h = await wm.handover(ctx, { from: mgr.id, to: staff5.id, dryRun: true, actor: U('admin') });
  ok(h.count >= 1 && /Quy trình/.test(h.label), 'bàn giao quy trình (thử)', h);
  h = await wm.handover(ctx, { from: mgr.id, to: staff5.id, dryRun: false, actor: U('admin') });
  ok(ws.get(j3.id).assignee_id === staff5.id, 'bàn giao: phiếu đang xử lý chuyển người nhận', ws.get(j3.id).assignee_id);
  ok(db.value(`SELECT COUNT(*) FROM wf_checklist WHERE job_id = ? AND visit_id = ?`, j3.id, ws.get(j3.id).current_visit_id) === 2, 'bàn giao giữ danh sách việc cần làm');

  console.log(`\nKẾT QUẢ TRONG TIẾN TRÌNH: ${pass} đạt, ${fail} lỗi`);
  for (const f of fails) console.log(' - LỖI:', f);
  const code = E.report(pass, fail);
  try { db.close(); } catch { /* */ }
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* */ }
  process.exit(code);
})().catch((e) => { console.error(e); process.exit(2); });
