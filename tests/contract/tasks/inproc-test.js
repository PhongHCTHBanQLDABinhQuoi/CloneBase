// Kiểm thử trong tiến trình (phụ thuộc SQLite, chỉ chạy khi runner tự khởi động máy chủ): sự kiện task.created / task.done
// và hook bàn giao (handover). Chạy trên BẢN SAO CSDL (VACUUM INTO từ DB_PATH vào thư mục tạm) để không đụng máy chủ đang chạy.
// Cần chạy SAU api-test.js (người thử "staff" phải còn việc đang mở).
const path = require('path');
const fs = require('fs');
const os = require('os');
const E = require('../lib/env.cjs');
const src = E.env.DB_PATH;
const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-contract-tasks-inproc-'));
const { DatabaseSync } = require('node:sqlite');
const s = new DatabaseSync(src, { readOnly: true });
s.exec(`VACUUM INTO '${path.join(dst, 'app.db').split(path.sep).join('/').replace(/'/g, "''")}'`);
s.close();
Object.assign(process.env, { DATA_DIR: dst, DISABLE_JOBS: '1', MAIL_TRANSPORT: 'file' });
delete process.env.DB_FILE;
const { bootstrap, createApp } = require(E.repoPath('server', 'index.js'));
let pass = 0; let fail = 0;
const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log('  FAIL', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : ''); } };
(async () => {
  const ctx = bootstrap();
  createApp(ctx);
  const { db } = ctx;
  const mod = ctx.modules.find((m) => m.id === 'tasks');
  ok(typeof mod.handover === 'function', 'Module tasks xuất hook handover');
  const evs = [];
  for (const n of ['task.created', 'task.done', 'task.status']) ctx.events.on(n, (p) => evs.push([n, p]));
  const P0 = await E.personas();
  const mgr = ctx.rbac.loadUser(P0.mgr.id);
  const A = P0.staff.id; const B = P0.staff2.id;
  // 1) task.created phát sau khi ghi; không phát khi giao dịch bị hủy
  const id1 = db.tx(() => ctx.tasksService.create(mgr, { title: 'Sự kiện thử', assignee_id: A, require_approval: 0 }));
  try { db.tx(() => { ctx.tasksService.create(mgr, { title: 'Bị hủy', assignee_id: A }); throw new Error('rollback'); }); } catch (_) { /* dự kiến */ }
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setTimeout(r, 20));
  const created = evs.filter(([n]) => n === 'task.created');
  ok(created.length === 1 && created[0][1].id === id1, 'task.created phát đúng 1 lần (giao dịch hủy không phát)', created.map((x) => x[1].title));
  const p = created[0] && created[0][1];
  ok(p && p.type === 'task' && p.actor_id === mgr.id && p.title === 'Sự kiện thử' && /^CV-/.test(p.code) && !('description' in p) && !('result' in p), 'Payload tối thiểu, không chứa nội dung', p);
  // 2) task.done qua HTTP nội bộ: chạy app trên cổng riêng
  // Gọi trực tiếp tuyến xử lý: dùng svc + cập nhật như route submit (tự duyệt)
  const t = ctx.tasksService.get(id1);
  db.update('tasks', t.id, { status: 'done', completed_at: ctx.now(), progress: 100 });
  ctx.tasksExt.emitLater('task.done', t.id, A, (x) => x.status === 'done');
  ctx.tasksExt.emitLater('task.done', t.id, A, (x) => x.status === 'cancelled');
  await new Promise((r) => setTimeout(r, 20));
  const done = evs.filter(([n]) => n === 'task.done');
  ok(done.length === 1 && done[0][1].id === id1 && done[0][1].status === 'done', 'task.done phát khi đã hoàn thành, kiểm tra điều kiện', done.length);
  // 3) Handover: dryRun chỉ đếm
  const before = db.value(`SELECT COUNT(*) FROM tasks WHERE assignee_id = ? AND status IN ('todo','doing','review') AND deleted_at IS NULL`, A);
  const asAssigner = db.value(`SELECT COUNT(*) FROM tasks WHERE assigner_id = ? AND status IN ('todo','doing','review') AND deleted_at IS NULL`, A);
  const recA = db.value(`SELECT COUNT(*) FROM task_recurrences WHERE assignee_id = ? AND active = 1 AND deleted_at IS NULL`, A);
  const dry = await mod.handover(ctx, { from: A, to: B, dryRun: true, actor: mgr });
  ok(dry.label === 'Công việc' && dry.count > 0 && dry.details.assignee === before && dry.details.recurring >= recA, 'dryRun đếm đúng', { dry, before, recA });
  const after0 = db.value(`SELECT COUNT(*) FROM tasks WHERE assignee_id = ? AND status IN ('todo','doing','review') AND deleted_at IS NULL`, A);
  ok(after0 === before, 'dryRun không thay đổi dữ liệu');
  let threw = false; try { await mod.handover(ctx, { from: A, to: A, dryRun: false, actor: mgr }); } catch (_) { threw = true; }
  ok(threw, 'Bàn giao cho chính mình bị từ chối');
  // Thêm A làm phối hợp, theo dõi một việc của B để kiểm tra chuyển vai trò
  const id2 = db.tx(() => ctx.tasksService.create(mgr, { title: 'Việc có A phối hợp', assignee_id: P0.hr2.id, collaborators: [A], followers: [A] }));
  const real = await mod.handover(ctx, { from: A, to: B, dryRun: false, actor: mgr });
  ok(real.count >= dry.count + 1, 'Bàn giao thật trả số mục', { real, dry });
  ok(db.value(`SELECT COUNT(*) FROM tasks WHERE assignee_id = ? AND status IN ('todo','doing','review') AND deleted_at IS NULL`, A) === 0, 'Không còn việc mở do A chủ trì');
  ok(db.value(`SELECT COUNT(*) FROM tasks WHERE assigner_id = ? AND status IN ('todo','doing','review') AND deleted_at IS NULL`, A) === 0 || asAssigner === 0, 'Không còn việc mở do A giao');
  ok(db.get(`SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'`, id2, B) && !db.get('SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ?', id2, A), 'Chuyển vai trò phối hợp, theo dõi');
  ok(db.value(`SELECT COUNT(*) FROM task_recurrences WHERE assignee_id = ? AND active = 1 AND deleted_at IS NULL`, A) === 0, 'Chuyển việc lặp lại');
  ok(db.get(`SELECT 1 FROM task_history WHERE task_id = ? AND action = 'handover'`, id2), 'Ghi lịch sử bàn giao');
  ok(db.get(`SELECT 1 FROM notifications WHERE user_id = ? AND type = 'task.handover'`, B), 'Thông báo người nhận');
  ok(db.get(`SELECT 1 FROM audit_logs WHERE action = 'task.handover'`), 'Ghi nhật ký bàn giao');
  // Việc đã hoàn thành không bị chuyển
  ok(ctx.tasksService.get(id1).assignee_id === A, 'Việc đã hoàn thành giữ nguyên người chủ trì');
  console.log(`\nKET QUA TRONG TIEN TRINH: dat ${pass}, loi ${fail}`);
  E.report(pass, fail);
  try { ctx.db.close(); } catch (_) { /* */ }
  try { fs.rmSync(dst, { recursive: true, force: true }); } catch (_) { /* */ }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
