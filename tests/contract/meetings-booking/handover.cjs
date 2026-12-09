'use strict';
// Kiểm thử TRONG TIẾN TRÌNH hook bàn giao (handover) của module meetings, booking trên BẢN SAO CSDL thử (VACUUM INTO từ DB_PATH).
// Phụ thuộc SQLite + mã nguồn Node (server/modules/*); chạy SAU meetings-booking-api.mjs (cần cuộc họp sắp tới có staff làm thư ký).
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/env.cjs');
const { Database } = require(E.repoPath('server/core/db.js'));
const M = require(E.repoPath('server/modules/meetings/index.js'));
const B = require(E.repoPath('server/modules/booking/index.js'));
const { makeService } = require(E.repoPath('server/modules/meetings/service.js'));
const { DatabaseSync } = require('node:sqlite');

let pass = 0; let fail = 0;
const ok = (c, l, x) => { if (c) pass++; else { fail++; console.log('FAIL', l, JSON.stringify(x)); } };
(async () => {
  const U = await E.personas();
  const copy = path.join(os.tmpdir(), `qtdh-handover-${process.pid}.db`);
  for (const f of [copy, `${copy}-wal`, `${copy}-shm`]) { try { fs.unlinkSync(f); } catch { /* */ } }
  const tmp = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
  tmp.exec(`VACUUM INTO '${copy.split(path.sep).join('/').replace(/'/g, "''")}'`); tmp.close();
  const db = new Database(copy);
  const sent = [];
  const ctx = { db, notify: { send: (ids, o) => sent.push([ids, o.title]) }, rbac: { can: () => false, isAdmin: () => false } };
  ctx.meetingsService = makeService(ctx);
  const FROM = U.staff.id; const TO = U.staff2.id; const ACTOR = { id: U.admin.id };
  // Meetings: staff là chủ trì/thư ký cuộc họp sắp tới → chuyển cho staff2
  const q = `SELECT COUNT(*) FROM mt_meetings WHERE deleted_at IS NULL AND status = 'scheduled' AND start_at >= datetime('now','localtime') AND (chair_id = ? OR secretary_id = ?)`;
  const before = db.value(q, FROM, FROM);
  let r = await M.handover(ctx, { from: FROM, to: TO, dryRun: true, actor: ACTOR });
  ok(r.count >= before && before > 0 && /Lịch họp/.test(r.label), 'meetings dryRun đếm', { r, before });
  ok(db.value(q, FROM, FROM) === before, 'dryRun không đổi dữ liệu');
  r = await M.handover(ctx, { from: FROM, to: TO, dryRun: false, actor: ACTOR });
  ok(db.value(q, FROM, FROM) === 0, 'meetings đã chuyển', r);
  ok(db.value(`SELECT COUNT(*) FROM mt_members x JOIN mt_meetings m ON m.id = x.meeting_id WHERE x.user_id = ? AND x.role IN ('secretary','chair') AND m.start_at >= datetime('now','localtime')`, TO) >= 1, 'người nhận có vai trò');
  ok(sent.length >= 1, 'thông báo người nhận');
  r = await M.handover(ctx, { from: FROM, to: TO, dryRun: true });
  ok(r.count === 0, 'lần 2 không còn mục', r);
  // Booking: tài nguyên 2, 3 do văn thư duyệt riêng → chuyển cho trưởng phòng
  const BF = U.clerk.id; const BT = U.mgr.id;
  db.run('UPDATE bk_resources SET manager_id = ? WHERE id IN (2, 3)', BF);
  const pend = db.value(`SELECT COUNT(*) FROM bk_bookings WHERE status = 'pending' AND resource_kind <> 'room' AND resource_id IN (2,3) AND deleted_at IS NULL`);
  r = await B.handover(ctx, { from: BF, to: BT, dryRun: true });
  ok(r.count === 2 + pend && /chờ duyệt/.test(r.label), 'booking dryRun', { r, pend });
  r = await B.handover(ctx, { from: BF, to: BT, dryRun: false, actor: ACTOR });
  ok(db.value('SELECT COUNT(*) FROM bk_resources WHERE manager_id = ?', BT) === 2, 'booking chuyển người duyệt', r);
  r = await B.handover(ctx, { from: BF, to: BT, dryRun: true });
  ok(r.count === 0, 'booking lần 2', r);
  db.close();
  for (const f of [copy, `${copy}-wal`, `${copy}-shm`]) { try { fs.unlinkSync(f); } catch { /* */ } }
  console.log(`\nBàn giao: ĐẠT ${pass}, LỖI ${fail}`);
  process.exit(E.report(pass, fail));
})().catch((e) => { console.error(e); process.exit(2); });
