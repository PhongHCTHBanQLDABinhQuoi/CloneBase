'use strict';
/**
 * Hook bàn giao khi nhân sự nghỉ việc / điều chuyển (hợp đồng liên module):
 *   handover(ctx, { from, to, dryRun, actor }) → { label, count, details }
 * Chuyển các mục ĐANG MỞ của người `from` sang người `to`:
 *  - công việc đang mở (Chưa thực hiện, Đang thực hiện, Chờ duyệt) mà `from` là người chủ trì, người giao,
 *    người phối hợp hoặc người theo dõi;
 *  - công việc lặp lại đang chạy mà `from` là người chủ trì hoặc người tạo (người giao) hoặc có tên trong danh sách phối hợp/theo dõi.
 * dryRun = true: chỉ đếm, không ghi.
 */
const { now, badRequest } = require('../../core/http');

const OPEN = "('todo','doing','review')";

async function handover(ctx, { from, to, dryRun = false, actor = null } = {}) {
  const { db } = ctx;
  const fromId = Number(from && typeof from === 'object' ? from.id : from);
  const toId = Number(to && typeof to === 'object' ? to.id : to);
  const label = 'Công việc';
  if (!Number.isInteger(fromId) || !fromId) return { label, count: 0, details: {} };
  if (!dryRun && (!Number.isInteger(toId) || !toId || toId === fromId)) throw badRequest('Người nhận bàn giao không hợp lệ');
  const actorId = actor && typeof actor === 'object' ? actor.id : (Number(actor) || null);

  const asAssignee = db.all(`SELECT id, title FROM tasks WHERE deleted_at IS NULL AND status IN ${OPEN} AND assignee_id = ?`, fromId);
  const asAssigner = db.all(`SELECT id, title FROM tasks WHERE deleted_at IS NULL AND status IN ${OPEN} AND assigner_id = ?`, fromId);
  const asParticipant = db.all(`SELECT p.task_id, p.role FROM task_participants p JOIN tasks t ON t.id = p.task_id
                                WHERE t.deleted_at IS NULL AND t.status IN ${OPEN} AND p.user_id = ?`, fromId);
  const recAll = db.all(`SELECT * FROM task_recurrences WHERE deleted_at IS NULL AND active = 1`);
  const inList = (s) => { try { return (JSON.parse(s || '[]') || []).map(Number).includes(fromId); } catch { return false; } };
  const recs = recAll.filter((r) => r.assignee_id === fromId || r.created_by === fromId || inList(r.collaborators) || inList(r.followers));

  const taskIds = new Set([...asAssignee.map((t) => t.id), ...asAssigner.map((t) => t.id), ...asParticipant.map((p) => p.task_id)]);
  const details = {
    assignee: asAssignee.length, assigner: asAssigner.length,
    collaborator: asParticipant.filter((p) => p.role === 'collaborator').length,
    follower: asParticipant.filter((p) => p.role === 'follower').length,
    recurring: recs.length,
  };
  const count = taskIds.size + recs.length;
  if (dryRun || !count) return { label, count, details };

  const fromName = (db.get('SELECT full_name FROM users WHERE id = ?', fromId) || {}).full_name || `#${fromId}`;
  const toUser = db.get('SELECT id, full_name, department_id FROM users WHERE id = ? AND deleted_at IS NULL', toId);
  if (!toUser) throw badRequest('Không tìm thấy người nhận bàn giao');
  const t = now();
  const hist = (taskId, text) => db.run('INSERT INTO task_history (task_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', taskId, actorId, 'handover', text, t);
  const swapList = (s) => {
    let arr = [];
    try { arr = (JSON.parse(s || '[]') || []).map(Number); } catch { arr = []; }
    return JSON.stringify([...new Set(arr.map((x) => (x === fromId ? toId : x)))]);
  };

  db.tx(() => {
    for (const x of asAssignee) {
      db.run('UPDATE tasks SET assignee_id = ?, department_id = ?, updated_at = ? WHERE id = ?', toId, toUser.department_id || null, t, x.id);
      // Người nhận không còn đồng thời là người phối hợp của chính việc đó
      db.run(`DELETE FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'`, x.id, toId);
      hist(x.id, `bàn giao chủ trì từ ${fromName} sang ${toUser.full_name}`);
    }
    for (const x of asAssigner) {
      db.run('UPDATE tasks SET assigner_id = ?, updated_at = ? WHERE id = ?', toId, t, x.id);
      hist(x.id, `bàn giao vai trò người giao việc từ ${fromName} sang ${toUser.full_name}`);
    }
    for (const p of asParticipant) {
      const task = db.get('SELECT assignee_id FROM tasks WHERE id = ?', p.task_id);
      db.run('DELETE FROM task_participants WHERE task_id = ? AND user_id = ? AND role = ?', p.task_id, fromId, p.role);
      if (!(p.role === 'collaborator' && task && task.assignee_id === toId)) {
        db.run('INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, ?)', p.task_id, toId, p.role);
      }
      hist(p.task_id, `bàn giao vai trò ${p.role === 'collaborator' ? 'phối hợp' : 'theo dõi'} từ ${fromName} sang ${toUser.full_name}`);
    }
    for (const r of recs) {
      db.run(`UPDATE task_recurrences SET assignee_id = ?, created_by = ?, collaborators = ?, followers = ?, updated_at = ? WHERE id = ?`,
        r.assignee_id === fromId ? toId : r.assignee_id, r.created_by === fromId ? toId : r.created_by,
        swapList(r.collaborators), swapList(r.followers), t, r.id);
    }
  });

  ctx.notify.send([toId], {
    type: 'task.handover', title: `Bạn được bàn giao ${count} mục công việc của ${fromName}`,
    body: `Chủ trì ${details.assignee}, giao việc ${details.assigner}, phối hợp ${details.collaborator}, theo dõi ${details.follower}, việc lặp lại ${details.recurring}`,
    link: '/tasks?scope=mine', actorId,
  });
  if (ctx.audit) {
    ctx.audit.log({ user: actor && typeof actor === 'object' ? actor : (actorId ? { id: actorId } : null) }, 'task.handover', 'user', fromId,
      `Bàn giao ${count} mục công việc từ ${fromName} sang ${toUser.full_name}`, details);
  }
  return { label, count, details };
}

module.exports = { handover };
