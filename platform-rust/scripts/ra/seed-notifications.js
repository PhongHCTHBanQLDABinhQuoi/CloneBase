// Chèn thông báo GIẢ vào DB seed của harness (chạy sau seed-db.ps1, trước `ra-check.ps1 core-notifications`).
// Seed gốc không có thông báo nào ⇒ đối chiếu chỉ so mảng rỗng. Chạy lại được: xóa rồi chèn đúng id 9001–9013.
// Chỉ đụng scripts/ra/seed/app.db của checkout này; không nhận đường dẫn khác.
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(path.join(__dirname, 'seed', 'app.db'));
const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
const other = db.prepare('SELECT id FROM users WHERE id <> ? ORDER BY id LIMIT 1').get(admin).id;

// [id, người nhận, type, action, đã đọc, actor]
const rows = [
  [9001, admin, null, 0, 0, null],
  [9002, admin, 'info', 0, 1, other],
  [9003, admin, '', 0, 0, 999999],
  [9004, admin, 'comment', 0, 0, other],
  [9005, admin, 'comment.mention', 0, 0, other],
  [9006, admin, 'mention', 0, 1, other],
  [9007, admin, 'task.assigned', 1, 0, other],
  [9008, admin, 'tasks.remind', 1, 1, null],
  [9009, admin, 'doc_sign', 1, 0, other],
  [9010, admin, 'admin.handover', 1, 0, other],
  [9011, admin, 'zzz.khong_ro', 0, 0, null],
  [9012, other, 'task.assigned', 1, 0, admin],
  [9013, other, 'comment.mention', 0, 0, admin],
];
db.exec('DELETE FROM notifications WHERE id BETWEEN 9001 AND 9013');
const insert = db.prepare(`INSERT INTO notifications (id, user_id, type, action, is_read, actor_id, title, body, link, entity, entity_id, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-01-05 08:00:00')`);
for (const [id, user, type, action, read, actor] of rows) {
  insert.run(id, user, type, action, read, actor, `Thông báo thử ${id}`, id % 2 ? 'Nội dung giả' : null, id % 2 ? '/tasks' : null, id % 3 ? 'task' : null, id % 3 ? id : null);
}
db.close();
console.log(`[seed-notifications] chèn ${rows.length} thông báo giả`);
