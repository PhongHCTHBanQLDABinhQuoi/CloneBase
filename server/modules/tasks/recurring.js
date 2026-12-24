'use strict';
/**
 * CÔNG VIỆC LẶP LẠI (định kỳ): tự tạo công việc theo tuần / tháng / quý / năm.
 * Dùng cho phân công nhiệm vụ thường xuyên theo vị trí việc làm (VD: Phụ trách phòng giao các đầu việc
 * hằng tháng cho từng nhân sự, bắt đầu ngày 01, hạn cuối tháng) — tương đương "CV lặp lại" của Base Wework.
 *
 * Mỗi kỳ chỉ tạo đúng 1 công việc (bảng task_recurrence_runs, khóa recurrence_id + period_key).
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');

const FREQ = { weekly: 'Hằng tuần', monthly: 'Hằng tháng', quarterly: 'Hằng quý', yearly: 'Hằng năm' };
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const ROMAN = ['', 'I', 'II', 'III', 'IV'];

const MIGRATION = {
  id: '002_recurring',
  sql: `
CREATE TABLE IF NOT EXISTS task_recurrences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT, expected_output TEXT,
  assignee_id INTEGER NOT NULL, collaborators TEXT, followers TEXT, checklist TEXT,
  project_id INTEGER, section_id INTEGER, priority TEXT NOT NULL DEFAULT 'normal', require_approval INTEGER NOT NULL DEFAULT 1,
  frequency TEXT NOT NULL,                 -- weekly | monthly | quarterly | yearly
  weekday INTEGER, day_of_month INTEGER, month_of_year INTEGER,
  due_rule TEXT NOT NULL DEFAULT 'period_end', due_days INTEGER,  -- period_end | days_after (ngày làm việc)
  create_days_before INTEGER NOT NULL DEFAULT 0,
  title_suffix INTEGER NOT NULL DEFAULT 1,  -- gắn "(Tháng 12/2026)" vào tên công việc
  start_date TEXT NOT NULL, end_date TEXT,
  active INTEGER NOT NULL DEFAULT 1, next_run TEXT, last_run_at TEXT, run_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_rec_next ON task_recurrences(active, next_run);
CREATE TABLE IF NOT EXISTS task_recurrence_runs (
  recurrence_id INTEGER NOT NULL, period_key TEXT NOT NULL, task_id INTEGER, created_at TEXT,
  PRIMARY KEY (recurrence_id, period_key));
`,
};

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const lastDay = (y, m) => new Date(y, m + 1, 0).getDate(); // m: 0-11

/** Kỳ chứa ngày `d` (hoặc kỳ kế tiếp nếu ngày bắt đầu kỳ đã qua và after=true): { key, start, end, label } */
function periodOf(rec, base) {
  const d = parse(base);
  if (rec.frequency === 'weekly') {
    const dow = (d.getDay() + 6) % 7; // 0 = Thứ Hai
    const monday = new Date(d); monday.setDate(d.getDate() - dow);
    const start = new Date(monday); start.setDate(monday.getDate() + (((rec.weekday ?? 1) + 6) % 7));
    const end = new Date(monday); end.setDate(monday.getDate() + 6);
    const onejan = new Date(monday.getFullYear(), 0, 1);
    const week = Math.ceil(((monday - onejan) / 86400000 + ((onejan.getDay() + 6) % 7) + 1) / 7);
    return { key: `W${monday.getFullYear()}-${pad(week)}`, start: ymd(start), end: ymd(end), label: `Tuần ${pad(monday.getDate())}/${pad(monday.getMonth() + 1)}–${pad(end.getDate())}/${pad(end.getMonth() + 1)}/${end.getFullYear()}` };
  }
  if (rec.frequency === 'monthly') {
    const y = d.getFullYear(); const m = d.getMonth();
    const day = Math.min(rec.day_of_month || 1, lastDay(y, m));
    return { key: `M${y}-${pad(m + 1)}`, start: ymd(new Date(y, m, day)), end: ymd(new Date(y, m, lastDay(y, m))), label: `Tháng ${pad(m + 1)}/${y}` };
  }
  if (rec.frequency === 'quarterly') {
    const y = d.getFullYear(); const q = Math.floor(d.getMonth() / 3);
    const day = Math.min(rec.day_of_month || 1, lastDay(y, q * 3));
    return { key: `Q${y}-${q + 1}`, start: ymd(new Date(y, q * 3, day)), end: ymd(new Date(y, q * 3 + 2, lastDay(y, q * 3 + 2))), label: `Quý ${ROMAN[q + 1]}/${y}` };
  }
  const y = d.getFullYear(); const m = (rec.month_of_year || 1) - 1;
  return { key: `Y${y}`, start: ymd(new Date(y, m, Math.min(rec.day_of_month || 1, lastDay(y, m)))), end: `${y}-12-31`, label: `Năm ${y}` };
}
/** Kỳ kế tiếp sau một kỳ. */
function nextPeriod(rec, period) {
  const e = parse(period.end); e.setDate(e.getDate() + 1);
  return periodOf(rec, ymd(e));
}
function describe(rec) {
  const base = FREQ[rec.frequency] || rec.frequency;
  if (rec.frequency === 'weekly') return `${base}, ${WEEKDAY[rec.weekday ?? 1]}`;
  if (rec.frequency === 'monthly') return `${base}, ngày ${rec.day_of_month || 1}`;
  if (rec.frequency === 'quarterly') return `${base}, ngày ${rec.day_of_month || 1} tháng đầu quý`;
  return `${base}, ngày ${rec.day_of_month || 1}/${rec.month_of_year || 1}`;
}

function setupRecurring(ctx) {
  const { db, rbac, calendar, notify } = ctx;
  const svc = ctx.tasksService;

  /** Ngày tạo của kỳ = ngày bắt đầu kỳ − số ngày tạo trước. */
  const runDateOf = (rec, period) => { const s = parse(period.start); s.setDate(s.getDate() - (rec.create_days_before || 0)); return ymd(s); };
  function dueOf(rec, period) {
    let due = period.end;
    if (rec.due_rule === 'days_after' && rec.due_days) due = calendar.addWorkingDays(period.start, rec.due_days);
    // Hạn rơi vào ngày nghỉ → lùi về ngày làm việc gần nhất trước đó (không trước ngày bắt đầu)
    const hs = calendar.holidaySet();
    let d = parse(due);
    while (!calendar.isWorkingDay(ymd(d), hs) && ymd(d) > period.start) d.setDate(d.getDate() - 1);
    return `${ymd(d)} 17:00:00`;
  }
  /** Kỳ đầu tiên chưa kết thúc tính từ ngày bắt đầu hiệu lực. */
  function firstPeriod(rec) {
    let p = periodOf(rec, rec.start_date);
    if (p.start < rec.start_date) p = nextPeriod(rec, p);
    const td = today();
    while (p.end < td) p = nextPeriod(rec, p);
    return p;
  }
  function computeNextRun(rec, fromPeriod) {
    let p = fromPeriod || firstPeriod(rec);
    // bỏ qua kỳ đã tạo
    for (let i = 0; i < 60 && db.get('SELECT 1 FROM task_recurrence_runs WHERE recurrence_id = ? AND period_key = ?', rec.id, p.key); i++) p = nextPeriod(rec, p);
    if (rec.end_date && p.start > rec.end_date) return null;
    return runDateOf(rec, p);
  }

  /** Nhóm việc của mẫu chỉ dùng khi còn thuộc đúng dự án của mẫu (mẫu cũ có thể ghi nhóm việc lệch dự án). */
  const sectionOf = (rec) => (rec.project_id && rec.section_id && db.get('SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?', rec.section_id, rec.project_id)
    ? rec.section_id : null);
  /** Tạo công việc cho kỳ `period` (nếu chưa tạo). Trả id công việc hoặc null. */
  function generate(rec, period) {
    if (db.get('SELECT 1 FROM task_recurrence_runs WHERE recurrence_id = ? AND period_key = ?', rec.id, period.key)) return null;
    const assigner = rbac.loadUser(rec.created_by);
    const assignee = db.get(`SELECT id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, rec.assignee_id);
    if (!assigner || assigner.status !== 'active' || !assignee) return null;
    const parseList = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
    const id = db.tx(() => {
      const tid = svc.create(assigner, {
        title: rec.title_suffix ? `${rec.title} (${period.label})` : rec.title,
        description: rec.description, expected_output: rec.expected_output, assignee_id: rec.assignee_id,
        collaborators: parseList(rec.collaborators), followers: parseList(rec.followers), priority: rec.priority,
        start_date: period.start, due_date: dueOf(rec, period), project_id: rec.project_id || null, section_id: sectionOf(rec),
        require_approval: rec.require_approval ? 1 : 0, source_type: 'recurring', source_id: rec.id,
      }, { checklist: parseList(rec.checklist) });
      db.run('INSERT INTO task_recurrence_runs (recurrence_id, period_key, task_id, created_at) VALUES (?, ?, ?, ?)', rec.id, period.key, tid, now());
      svc.hist(tid, rec.created_by, 'recurring', `tạo tự động từ công việc lặp lại (${describe(rec)})`);
      return tid;
    });
    db.run('UPDATE task_recurrences SET last_run_at = ?, run_count = run_count + 1 WHERE id = ?', now(), rec.id);
    return id;
  }

  /** Chạy các mẫu đến hạn (scheduler & khi tạo/sửa). */
  function runDue(onlyId = null) {
    const td = today();
    const rows = db.all(`SELECT * FROM task_recurrences WHERE deleted_at IS NULL AND active = 1 AND next_run IS NOT NULL AND next_run <= ?
                         ${onlyId ? 'AND id = ?' : ''}`, td, ...(onlyId ? [onlyId] : []));
    let created = 0;
    for (const rec of rows) {
      let p = firstPeriod(rec);
      for (let i = 0; i < 12 && runDateOf(rec, p) <= td && (!rec.end_date || p.start <= rec.end_date); i++) {
        try { if (generate(rec, p)) created++; } catch (e) { console.error('[recurring]', rec.id, e.message); break; }
        p = nextPeriod(rec, p);
      }
      db.run('UPDATE task_recurrences SET next_run = ? WHERE id = ?', computeNextRun(rec, p), rec.id);
    }
    return created;
  }

  ctx.scheduler.daily('tasks.recurring', '06:00', () => runDue());
  ctx.scheduler.every('tasks.recurring.catchup', 60 * 60 * 1000, () => runDue());
  void notify;
  return { periodOf, nextPeriod, describe, firstPeriod, computeNextRun, generate, runDue, dueOf, runDateOf };
}

function recurringRoutes(r, ctx) {
  const { db, rbac, audit } = ctx;
  const T = () => now();
  const rec = ctx.tasksRecurring;
  const svc = ctx.tasksService;
  /** Dự án gắn vào việc lặp lại phải là dự án người thao tác xem được; nhóm việc phải thuộc đúng dự án đó. */
  const checkPlace = (user, projectId, sectionId, checkProject) => {
    if (checkProject && projectId) {
      const p = svc.getProject(projectId);
      if (!p || !svc.canViewProject(user, p)) throw forbidden('Bạn không thuộc dự án này');
    }
    if (sectionId && (!projectId || !db.get('SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?', sectionId, projectId))) throw badRequest('Nhóm việc không thuộc dự án của công việc');
  };
  const schema = {
    title: { type: 'string', required: true, max: 500, label: 'Tên công việc' },
    description: { type: 'string', max: 20000 }, expected_output: { type: 'string', max: 2000 },
    collaborators: { type: 'array', of: 'int' }, followers: { type: 'array', of: 'int' }, checklist: { type: 'array' },
    project_id: { type: 'int' }, section_id: { type: 'int' }, priority: { type: 'enum', values: ['low', 'normal', 'high', 'urgent'] },
    require_approval: { type: 'bool' }, frequency: { type: 'enum', values: Object.keys(FREQ), required: true, label: 'Chu kỳ' },
    weekday: { type: 'int', min: 0, max: 6 }, day_of_month: { type: 'int', min: 1, max: 31 }, month_of_year: { type: 'int', min: 1, max: 12 },
    due_rule: { type: 'enum', values: ['period_end', 'days_after'] }, due_days: { type: 'int', min: 1, max: 365 },
    create_days_before: { type: 'int', min: 0, max: 30 }, title_suffix: { type: 'bool' },
    start_date: { type: 'date' }, end_date: { type: 'date' },
  };
  const canManage = (user, row) => !!row && (row.created_by === user.id || rbac.isAdmin(user));
  const canView = (user, row) => !!row && (canManage(user, row) || row.assignee_id === user.id || rbac.manages(user, row.assignee_id) || rbac.can(user, 'tasks.view_all'));
  const enrich = (row) => {
    const p = row.frequency ? rec.firstPeriod(row) : null;
    return {
      ...row, rule_text: rec.describe(row),
      collaborators: JSON.parse(row.collaborators || '[]'), followers: JSON.parse(row.followers || '[]'), checklist: JSON.parse(row.checklist || '[]'),
      current_period: p ? p.label : null,
      last_task_id: db.value('SELECT task_id FROM task_recurrence_runs WHERE recurrence_id = ? ORDER BY created_at DESC LIMIT 1', row.id) || null,
    };
  };

  r.get('/recurring', (req, res) => {
    const rows = db.all(`SELECT tr.*, a.full_name AS assignee_name, c.full_name AS creator_name, p.name AS project_name
                         FROM task_recurrences tr LEFT JOIN users a ON a.id = tr.assignee_id LEFT JOIN users c ON c.id = tr.created_by
                         LEFT JOIN task_projects p ON p.id = tr.project_id WHERE tr.deleted_at IS NULL ORDER BY tr.active DESC, c.full_name, tr.title`);
    // Tên dự án chỉ trả cho người xem được dự án đó (dự án đã xóa mềm vẫn xét theo quyền cũ).
    const seen = new Map();
    const projectSeen = (pid) => {
      if (!seen.has(pid)) seen.set(pid, svc.canViewProject(req.user, db.get('SELECT * FROM task_projects WHERE id = ?', pid)));
      return seen.get(pid);
    };
    res.json(rows.filter((row) => canView(req.user, row)).map((row) => ({
      ...enrich(row), project_name: row.project_id && projectSeen(row.project_id) ? row.project_name : null, can_manage: canManage(req.user, row),
    })));
  });

  // Tạo: có thể chọn nhiều người chủ trì → tạo một mẫu lặp lại cho từng người
  r.post('/recurring', auth(ctx), ah(async (req, res) => {
    const data = validate(req.body, schema);
    const assignees = [...new Set((req.body.assignees || [req.body.assignee_id]).map(Number).filter(Boolean))];
    if (!assignees.length) throw badRequest('Cần chọn người chủ trì');
    checkPlace(req.user, data.project_id, data.section_id, true);
    if (data.frequency === 'weekly' && data.weekday === undefined) data.weekday = 1;
    const ids = db.tx(() => assignees.map((aid) => {
      const id = db.insert('task_recurrences', {
        ...data, assignee_id: aid, collaborators: JSON.stringify((data.collaborators || []).filter((x) => x !== aid)),
        followers: JSON.stringify(data.followers || []), checklist: JSON.stringify((data.checklist || []).map(String).filter(Boolean)),
        priority: data.priority || 'normal', require_approval: data.require_approval === 0 ? 0 : 1,
        due_rule: data.due_rule || 'period_end', create_days_before: data.create_days_before || 0, title_suffix: data.title_suffix === 0 ? 0 : 1,
        start_date: data.start_date || today(), active: 1, created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      const row = db.get('SELECT * FROM task_recurrences WHERE id = ?', id);
      db.run('UPDATE task_recurrences SET next_run = ? WHERE id = ?', rec.computeNextRun(row), id);
      return id;
    }));
    let created = 0;
    for (const id of ids) created += rec.runDue(id);
    audit.log(req, 'task_recurring.create', 'task_recurrence', ids[0], `Tạo việc lặp lại "${data.title}" cho ${ids.length} người`);
    res.json({ ids, created });
  }));

  const load = (req) => {
    const row = db.get('SELECT * FROM task_recurrences WHERE id = ? AND deleted_at IS NULL', toInt(req.params.rid));
    if (!row) throw notFound('Không tìm thấy công việc lặp lại');
    if (!canManage(req.user, row)) throw forbidden('Chỉ người tạo được thay đổi công việc lặp lại');
    return row;
  };
  r.put('/recurring/:rid', ah(async (req, res) => {
    const row = load(req);
    const data = validate(req.body, { ...schema, assignee_id: { type: 'int' } }, { partial: true });
    // Đổi dự án: phải xem được dự án mới; nhóm việc phải thuộc dự án sau khi sửa (đổi dự án mà không gửi nhóm việc → bỏ nhóm việc cũ).
    const projectChanged = data.project_id !== undefined && (data.project_id || null) !== (row.project_id || null);
    checkPlace(req.user, data.project_id !== undefined ? data.project_id : row.project_id, data.section_id, projectChanged);
    const upd = { ...data, updated_at: T() };
    if (projectChanged && data.section_id === undefined) upd.section_id = null;
    for (const k of ['collaborators', 'followers', 'checklist']) if (data[k]) upd[k] = JSON.stringify(data[k]);
    db.update('task_recurrences', row.id, upd);
    const fresh = db.get('SELECT * FROM task_recurrences WHERE id = ?', row.id);
    db.run('UPDATE task_recurrences SET next_run = ? WHERE id = ?', rec.computeNextRun(fresh), row.id);
    audit.log(req, 'task_recurring.update', 'task_recurrence', row.id, `Sửa việc lặp lại "${row.title}"`, data);
    res.json({ ok: true, created: rec.runDue(row.id) });
  }));
  r.post('/recurring/:rid/toggle', ah(async (req, res) => {
    const row = load(req);
    const active = row.active ? 0 : 1;
    db.update('task_recurrences', row.id, { active, updated_at: T() });
    if (active) db.run('UPDATE task_recurrences SET next_run = ? WHERE id = ?', rec.computeNextRun({ ...row, active }), row.id);
    audit.log(req, active ? 'task_recurring.resume' : 'task_recurring.pause', 'task_recurrence', row.id, `${active ? 'Tiếp tục' : 'Tạm dừng'} việc lặp lại "${row.title}"`);
    res.json({ ok: true, active, created: active ? rec.runDue(row.id) : 0 });
  }));
  // Tạo ngay công việc của kỳ hiện tại (nếu chưa có)
  r.post('/recurring/:rid/run', ah(async (req, res) => {
    const row = load(req);
    const id = rec.generate(row, rec.firstPeriod(row));
    db.run('UPDATE task_recurrences SET next_run = ? WHERE id = ?', rec.computeNextRun(row), row.id);
    audit.log(req, 'task_recurring.run', 'task_recurrence', row.id, `Tạo ngay kỳ hiện tại của "${row.title}"`);
    res.json({ task_id: id, message: id ? 'Đã tạo công việc kỳ hiện tại' : 'Kỳ hiện tại đã có công việc' });
  }));
  r.delete('/recurring/:rid', ah(async (req, res) => {
    const row = load(req);
    db.update('task_recurrences', row.id, { deleted_at: T(), active: 0 });
    audit.log(req, 'task_recurring.delete', 'task_recurrence', row.id, `Xóa việc lặp lại "${row.title}" (giữ các công việc đã tạo)`);
    res.json({ ok: true });
  }));
}

/** Quyền tạo việc lặp lại = quyền giao việc. */
function auth(ctx) { return ctx.auth.requirePerm('tasks.create'); }

module.exports = { MIGRATION, setupRecurring, recurringRoutes, periodOf, FREQ };
