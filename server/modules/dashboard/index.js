'use strict';
/**
 * Module BẢNG ĐIỀU HÀNH (tương đương biểu đồ tổng hợp toàn Ban của Base):
 *  chỉ ĐỌC số liệu từ bảng của các module có sẵn (kiểm tra bảng tồn tại qua sqlite_master trước khi truy vấn), không có bảng riêng.
 *  - Công việc theo phòng: đang thực hiện, hoàn thành trong kỳ, đúng hạn, quá hạn; xu hướng hoàn thành 12 tuần.
 *  - Đề xuất chờ duyệt, quá hạn SLA; phiếu quy trình theo bước, quá hạn bước; văn bản đến quá hạn xử lý;
 *    lịch họp tuần này; nghỉ phép, công tác hôm nay.
 * Phạm vi: dashboard.view_all → toàn Ban; còn lại (dashboard.view) → chỉ các phòng mình phụ trách (managedDeptIds).
 *
 * BẢNG ĐIỀU HÀNH TÙY CHỈNH (đợt 3): mọi người dùng tạo bảng riêng từ thư viện widget (số liệu sẵn có ở trên + "Việc cần tôi xử lý"),
 * sắp xếp, chia sẻ cho người/phòng. Người xem luôn thấy số liệu theo QUYỀN CỦA CHÍNH HỌ (máy chủ tính lại theo req.user;
 * widget cần quyền bảng điều hành mà người xem không có thì hiện "Bạn chưa có quyền xem số liệu này").
 */
const { ah, badRequest, forbidden, notFound, toInt, now, today, validate } = require('../../core/http');

/** Thư viện widget cho bảng tùy chỉnh. scope 'dashboard' cần quyền dashboard.view / view_all; 'personal' ai cũng dùng được. */
const WIDGETS = [
  { key: 'my_work', label: 'Việc cần tôi xử lý', description: 'Số việc đang chờ người xem ở từng phân hệ', scope: 'personal' },
  { key: 'kpi_tiles', label: 'Chỉ số tổng hợp', description: 'Công việc, đề xuất, quy trình, văn bản, lịch họp, nghỉ phép', scope: 'dashboard' },
  { key: 'tasks_by_dept', label: 'Công việc theo phòng', description: 'Đang thực hiện, hoàn thành trong kỳ, đúng hạn, quá hạn', scope: 'dashboard', section: 'tasks' },
  { key: 'tasks_trend', label: 'Xu hướng hoàn thành 12 tuần', description: 'Số việc hoàn thành và đúng hạn theo tuần', scope: 'dashboard', section: 'tasks' },
  { key: 'requests', label: 'Đề xuất – phê duyệt', description: 'Chờ duyệt, quá hạn xử lý, theo loại', scope: 'dashboard', section: 'requests' },
  { key: 'workflow', label: 'Phiếu quy trình theo bước', description: 'Phiếu đang xử lý, quá hạn bước', scope: 'dashboard', section: 'workflow' },
  { key: 'docs', label: 'Văn bản đến quá hạn xử lý', description: 'Quá hạn, sắp đến hạn, đang xử lý', scope: 'dashboard', section: 'docs' },
  { key: 'meetings', label: 'Lịch họp tuần này', description: 'Các cuộc họp trong tuần', scope: 'dashboard', section: 'meetings' },
  { key: 'timeoff', label: 'Nghỉ phép, công tác hôm nay', description: 'Người vắng mặt hôm nay', scope: 'dashboard', section: 'timeoff' },
];
const WKEYS = WIDGETS.map((w) => w.key);
const MAX_WIDGETS = 24;

const PERM = { view: 'dashboard.view', viewAll: 'dashboard.view_all' };
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (s) => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Phạm vi phòng được xem. deptIds = null → toàn Ban. */
function scopeOf(ctx, user, deptParam) {
  const { rbac, db } = ctx;
  const all = rbac.can(user, PERM.viewAll);
  const managed = user.managedDeptIds || [];
  if (!all && !managed.length) throw forbidden('Bạn chưa được phân công phụ trách phòng nào nên chưa có số liệu để xem');
  const depts = db.all('SELECT id, name, code, parent_id, sort_order FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name');
  const allowed = all ? depts : depts.filter((d) => managed.includes(d.id));
  let deptIds = all ? null : allowed.map((d) => d.id);
  let selected = null;
  if (deptParam) {
    const id = toInt(deptParam);
    if (!allowed.some((d) => d.id === id)) throw forbidden('Bạn chỉ được xem số liệu của phòng mình phụ trách');
    deptIds = [id]; selected = id;
  }
  const label = selected ? allowed.find((d) => d.id === selected).name : all ? 'Toàn Ban' : allowed.map((d) => d.name).join(', ');
  return { all, deptIds, selected, label, departments: allowed };
}

function buildDashboard(ctx, user, q) {
  const { db, rbac } = ctx;
  const td = today(); const nowS = now();
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const from = isDate(q.from) ? q.from : `${td.slice(0, 7)}-01`;
  const to = isDate(q.to) ? q.to : td;
  if (from > to) throw badRequest('Ngày bắt đầu phải trước ngày kết thúc');
  const sc = scopeOf(ctx, user, q.department_id);
  const tables = new Set(db.all(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((r) => r.name));
  const has = (...names) => names.every((n) => tables.has(n));
  const colCache = new Map();
  /** Cột có trong bảng (tên bảng là hằng trong mã, không lấy từ người dùng). */
  const hasCol = (table, col) => {
    if (!colCache.has(table)) colCache.set(table, new Set(db.all(`PRAGMA table_info(${table})`).map((c) => c.name)));
    return colCache.get(table).has(col);
  };
  const inD = (col) => (sc.deptIds ? { sql: ` AND ${col} IN (${sc.deptIds.map(() => '?').join(',')})`, p: sc.deptIds } : { sql: '', p: [] });
  const scopedDepts = sc.deptIds ? sc.departments.filter((d) => sc.deptIds.includes(d.id)) : sc.departments;
  const safe = (name, fn) => {
    try { return fn(); } catch (e) { console.error(`[dashboard] ${name}:`, e.message); return { error: 'Không đọc được số liệu của phân hệ này' }; }
  };

  // ------------------------------------------------------------ CÔNG VIỆC
  const tasks = safe('tasks', () => {
    if (!has('tasks')) return null;
    const d = inD('t.department_id');
    const taskScope = rbac.can(user, 'tasks.view_all') ? 'all' : 'dept';
    const link = (extra) => `/tasks${qs({ scope: taskScope, view: 'list', ...extra })}`;
    const rows = db.all(`SELECT t.department_id AS id,
        SUM(CASE WHEN t.status IN ('todo','doing','review') THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN t.status = 'doing' THEN 1 ELSE 0 END) AS doing,
        SUM(CASE WHEN t.status = 'review' THEN 1 ELSE 0 END) AS review,
        SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ? AND ? THEN 1 ELSE 0 END) AS done,
        SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ? AND ? AND t.due_date IS NOT NULL THEN 1 ELSE 0 END) AS done_due,
        SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ? AND ? AND t.due_date IS NOT NULL
                 AND COALESCE(t.submitted_at, t.completed_at) <= t.due_date THEN 1 ELSE 0 END) AS on_time
      FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL${d.sql} GROUP BY t.department_id`,
    nowS, from, to, from, to, from, to, ...d.p);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const zero = { open: 0, doing: 0, review: 0, overdue: 0, done: 0, done_due: 0, on_time: 0 };
    const out = scopedDepts.map((dp) => {
      const r = { ...zero, ...(byId.get(dp.id) || {}) };
      return {
        ...r, id: dp.id, name: dp.name, code: dp.code, parent_id: dp.parent_id, on_time_rate: rate(r.on_time, r.done_due),
        links: {
          open: link({ department_id: dp.id, status: 'open' }), overdue: link({ department_id: dp.id, status: 'open', overdue: '1' }),
          done: link({ department_id: dp.id, status: 'done', done_from: from, done_to: to }),
        },
      };
    });
    if (!sc.deptIds && byId.has(null)) {
      const r = { ...zero, ...byId.get(null) };
      out.push({ ...r, id: null, name: 'Chưa xác định phòng', code: 'Khác', on_time_rate: rate(r.on_time, r.done_due), links: {} });
    }
    const sum = (k) => out.reduce((a, r) => a + (r[k] || 0), 0);
    const totals = { open: sum('open'), doing: sum('doing'), review: sum('review'), overdue: sum('overdue'), done: sum('done'), done_due: sum('done_due'), on_time: sum('on_time') };
    totals.on_time_rate = rate(totals.on_time, totals.done_due);
    const dq = sc.selected ? { department_id: sc.selected } : {};
    // Xu hướng 12 tuần, kết thúc ở tuần chứa ngày "đến"
    const firstMon = addDays(mondayOf(to), -77);
    const lastSun = addDays(mondayOf(to), 6);
    const done = db.all(`SELECT substr(t.completed_at, 1, 10) AS d, t.due_date, COALESCE(t.submitted_at, t.completed_at) AS fin
                         FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status = 'done'
                           AND substr(t.completed_at, 1, 10) BETWEEN ? AND ?${d.sql}`, firstMon, lastSun, ...d.p);
    const trend = [];
    for (let i = 0; i < 12; i++) {
      const wf = addDays(firstMon, i * 7); const wt = addDays(wf, 6);
      const inW = done.filter((x) => x.d >= wf && x.d <= wt);
      trend.push({
        from: wf, to: wt, done: inW.length, on_time: inW.filter((x) => x.due_date && x.fin <= x.due_date).length,
        link: link({ ...dq, status: 'done', done_from: wf, done_to: wt }),
      });
    }
    return {
      rows: out, totals, trend,
      links: { open: link({ ...dq, status: 'open' }), overdue: link({ ...dq, status: 'open', overdue: '1' }), done: link({ ...dq, status: 'done', done_from: from, done_to: to }) },
    };
  });

  // ------------------------------------------------------------ ĐỀ XUẤT
  const requests = safe('requests', () => {
    if (!has('req_requests')) return null;
    const d = inD('r.department_id');
    const reqScope = rbac.can(user, 'requests.view_all') ? 'all' : ((user.managedDeptIds || []).length ? 'dept' : 'mine');
    const slaOk = has('req_steps') && hasCol('req_steps', 'due_at');
    const count = (cond, ...p) => db.value(`SELECT COUNT(*) FROM req_requests r WHERE r.deleted_at IS NULL AND ${cond}${d.sql}`, ...p, ...d.p);
    const rangeCond = `COALESCE(r.submitted_at, r.created_at) BETWEEN ? AND ?`;
    const R = [`${from} 00:00:00`, `${to} 23:59:59`];
    const overdueCond = `r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps s WHERE s.id = r.current_step_id AND s.status = 'pending' AND s.due_at IS NOT NULL AND s.due_at < ?)`;
    const totals = {
      pending: count(`r.status = 'pending'`), overdue: slaOk ? count(overdueCond, nowS) : 0, returned: count(`r.status = 'returned'`),
      submitted: count(`r.status <> 'draft' AND ${rangeCond}`, ...R),
      approved: count(`r.status = 'approved' AND ${rangeCond}`, ...R), rejected: count(`r.status = 'rejected' AND ${rangeCond}`, ...R),
    };
    const byType = db.all(`SELECT COALESCE(r.type_name, 'Khác') AS name, r.type_id, COUNT(*) AS n FROM req_requests r
                           WHERE r.deleted_at IS NULL AND r.status = 'pending'${d.sql} GROUP BY r.type_id ORDER BY n DESC LIMIT 6`, ...d.p)
      .map((x) => ({ ...x, link: `/requests${qs({ scope: reqScope, status: 'pending', type_id: x.type_id })}` }));
    let oldest = [];
    if (has('req_steps')) {
      const rs = ctx.requestsService;
      oldest = db.all(`SELECT r.id, r.code, r.title, r.type_name, r.requester_id, r.department_id, r.urgent, u.full_name AS requester_name,
                         s.name AS step_name, s.activated_at${slaOk ? ', s.due_at' : ''}
                       FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id LEFT JOIN users u ON u.id = r.requester_id
                       WHERE r.deleted_at IS NULL AND r.status = 'pending'${d.sql} ORDER BY s.activated_at LIMIT 20`, ...d.p)
        .filter((x) => !rs || !rs.canView || rs.canView(user, rs.get(x.id))).slice(0, 6)
        .map((x) => ({ ...x, overdue: !!(x.due_at && x.due_at < nowS), link: `/requests/${x.id}` }));
    }
    return {
      totals, by_type: byType, oldest,
      links: {
        pending: `/requests${qs({ scope: reqScope, status: 'pending', department_id: sc.selected })}`, overdue: '/requests?scope=overdue',
        returned: `/requests${qs({ scope: reqScope, status: 'returned', department_id: sc.selected })}`,
        approved: `/requests${qs({ scope: reqScope, status: 'approved', from, to, department_id: sc.selected })}`,
      },
    };
  });

  // ------------------------------------------------------------ QUY TRÌNH
  const workflow = safe('workflow', () => {
    if (!has('wf_jobs', 'wf_templates')) return null;
    const d = inD('j.department_id');
    const stepJoin = has('wf_steps') ? 'LEFT JOIN wf_steps s ON s.id = j.current_step_id' : '';
    const rows = db.all(`SELECT j.template_id, t.name AS template_name, j.current_step_id AS step_id,
        ${stepJoin ? 's.name AS step_name, s.step_no' : 'NULL AS step_name, NULL AS step_no'},
        COUNT(*) AS n, SUM(CASE WHEN j.step_due_at IS NOT NULL AND j.step_due_at < ? THEN 1 ELSE 0 END) AS overdue
      FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id ${stepJoin}
      WHERE j.deleted_at IS NULL AND j.status = 'active'${d.sql}
      GROUP BY j.template_id, j.current_step_id ORDER BY t.name, step_no`, nowS, ...d.p);
    const tpls = new Map();
    for (const r of rows) {
      if (!tpls.has(r.template_id)) tpls.set(r.template_id, { id: r.template_id, name: r.template_name, active: 0, overdue: 0, steps: [], link: `/workflow/templates/${r.template_id}` });
      const t = tpls.get(r.template_id);
      t.active += r.n; t.overdue += r.overdue || 0;
      t.steps.push({ id: r.step_id, name: r.step_name || 'Chưa xác định bước', step_no: r.step_no, n: r.n, overdue: r.overdue || 0 });
    }
    const cnt = (cond, ...p) => db.value(`SELECT COUNT(*) FROM wf_jobs j WHERE j.deleted_at IS NULL AND ${cond}${d.sql}`, ...p, ...d.p);
    const templates = [...tpls.values()].sort((a, b) => b.active - a.active);
    return {
      totals: {
        active: templates.reduce((a, t) => a + t.active, 0), overdue: templates.reduce((a, t) => a + t.overdue, 0),
        done: hasCol('wf_jobs', 'completed_at') ? cnt(`j.status = 'done' AND substr(j.completed_at, 1, 10) BETWEEN ? AND ?`, from, to) : 0,
        failed: hasCol('wf_jobs', 'failed_at') ? cnt(`j.status = 'failed' AND substr(j.failed_at, 1, 10) BETWEEN ? AND ?`, from, to) : 0,
      },
      templates,
      links: { active: '/workflow?scope=visible&tab=active', overdue: '/workflow?scope=visible&tab=overdue', done: '/workflow?scope=visible&tab=done' },
    };
  });

  // ------------------------------------------------------------ VĂN BẢN ĐẾN
  const docs = safe('docs', () => {
    if (!has('doc_incoming')) return null;
    const d = inD('i.main_dept_id');
    const OPEN = `i.status IN ('registered','pending_direction','processing')`;
    const cnt = (cond, ...p) => db.value(`SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND ${cond}${d.sql}`, ...p, ...d.p);
    const ds = ctx.docsService;
    const list = db.all(`SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.due_date, i.secrecy, i.status, i.main_user_id, i.main_dept_id,
                           u.full_name AS main_user_name, dp.name AS main_dept_name
                         FROM doc_incoming i LEFT JOIN users u ON u.id = i.main_user_id LEFT JOIN departments dp ON dp.id = i.main_dept_id
                         WHERE i.deleted_at IS NULL AND ${OPEN} AND i.due_date IS NOT NULL AND i.due_date < ?${d.sql}
                         ORDER BY i.due_date LIMIT 40`, td, ...d.p)
      .filter((x) => x.secrecy === 'normal' && (!ds || !ds.canViewIn || ds.canViewIn(user, ds.getIn(x.id)))).slice(0, 8)
      .map((x) => ({ ...x, days_late: Math.round((parse(td) - parse(x.due_date)) / 86400000), link: `/docs/incoming/${x.id}` }));
    return {
      totals: {
        open: cnt(OPEN), overdue: cnt(`${OPEN} AND i.due_date IS NOT NULL AND i.due_date < ?`, td),
        due_soon: cnt(`${OPEN} AND i.due_date IS NOT NULL AND i.due_date BETWEEN ? AND ?`, td, addDays(td, 3)),
        received: cnt('i.received_date BETWEEN ? AND ?', from, to),
      },
      overdue_list: list,
      links: { overdue: '/docs/incoming?overdue=1&year=', open: '/docs/incoming?year=' },
    };
  });

  // ------------------------------------------------------------ LỊCH HỌP TUẦN NÀY
  const meetings = safe('meetings', () => {
    if (!has('mt_meetings')) return null;
    const mon = mondayOf(td); const sun = addDays(mon, 6);
    const roomJoin = has('mt_rooms') ? 'LEFT JOIN mt_rooms rm ON rm.id = m.room_id' : '';
    const deptCond = sc.deptIds ? ` AND (m.department_id IN (${sc.deptIds.map(() => '?').join(',')}) OR m.in_week_schedule = 1 OR m.all_staff = 1)` : '';
    const ms = ctx.meetingsService;
    const rows = db.all(`SELECT m.id, m.title, m.kind, m.start_at, m.end_at, m.location, m.room_id, m.chair_id, m.chair_text, m.department_id,
                           m.in_week_schedule, m.all_staff, m.status, m.created_by, m.secretary_id, ${roomJoin ? 'rm.name' : 'NULL'} AS room_name,
                           u.full_name AS chair_name, dp.name AS department_name
                         FROM mt_meetings m ${roomJoin} LEFT JOIN users u ON u.id = m.chair_id LEFT JOIN departments dp ON dp.id = m.department_id
                         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.start_at BETWEEN ? AND ?${deptCond}
                         ORDER BY m.start_at`, `${mon} 00:00:00`, `${sun} 23:59:59`, ...(sc.deptIds || []))
      .filter((m) => !ms || !ms.canView || ms.canView(user, m))
      .map((m) => ({
        id: m.id, title: m.title, start_at: m.start_at, end_at: m.end_at, place: m.room_name || m.location || '',
        chair: m.chair_name || m.chair_text || '', department_name: m.department_name, link: `/meetings/${m.id}`,
      }));
    const days = [];
    for (let i = 0; i < 7; i++) { const dd = addDays(mon, i); days.push({ date: dd, n: rows.filter((m) => m.start_at.slice(0, 10) === dd).length }); }
    return { from: mon, to: sun, total: rows.length, today: rows.filter((m) => m.start_at.slice(0, 10) === td).length, days, items: rows.slice(0, 40), link: '/meetings' };
  });

  // ------------------------------------------------------------ NGHỈ PHÉP, CÔNG TÁC HÔM NAY
  const timeoff = safe('timeoff', () => {
    if (!has('to_requests', 'to_request_days')) return null;
    const d = inD('r.department_id');
    const rows = db.all(`SELECT r.id, r.user_id, u.full_name, r.department_id, dp.name AS department_name, r.type_name, r.kind, x.part, r.from_date, r.to_date
                         FROM to_request_days x JOIN to_requests r ON r.id = x.request_id JOIN users u ON u.id = r.user_id
                         LEFT JOIN departments dp ON dp.id = r.department_id
                         WHERE x.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL${d.sql}
                         ORDER BY dp.sort_order, u.full_name`, td, ...d.p);
    const ud = inD('u.department_id');
    const headcount = db.value(`SELECT COUNT(*) FROM users u WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' AND u.department_id IS NOT NULL${ud.sql}`, ...ud.p);
    const pending = db.value(`SELECT COUNT(*) FROM to_requests r WHERE r.deleted_at IS NULL AND r.status = 'pending'${d.sql}`, ...d.p);
    return {
      date: td, total: new Set(rows.map((r) => r.user_id)).size, headcount, pending,
      items: rows.map((r) => ({ ...r, link: '/timeoff/calendar' })), link: '/timeoff/calendar',
    };
  });

  return {
    generated_at: nowS, range: { from, to },
    scope: { all: sc.all, department_id: sc.selected, label: sc.label, departments: sc.departments.map((x) => ({ id: x.id, name: x.name, code: x.code, parent_id: x.parent_id })) },
    tasks, requests, workflow, docs, meetings, timeoff,
  };
}

// ====================================================================== BẢNG TÙY CHỈNH
function boardRoutes(r, ctx) {
  const { db, audit, rbac } = ctx;
  const canDash = (user) => rbac.can(user, PERM.view) || rbac.can(user, PERM.viewAll);
  const parseW = (raw) => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const shares = (id) => db.all('SELECT kind, target_id FROM dash_board_shares WHERE board_id = ?', id);
  function canView(user, b) {
    if (!b || b.deleted_at) return false;
    if (b.owner_id === user.id) return true;
    return shares(b.id).some((s) => (s.kind === 'user' && s.target_id === user.id) || (s.kind === 'dept' && user.department_id && s.target_id === user.department_id));
  }
  const out = (b, user) => {
    const sh = shares(b.id);
    return {
      id: b.id, name: b.name, description: b.description, owner_id: b.owner_id, preset: b.preset || 'month',
      owner_name: db.value('SELECT full_name FROM users WHERE id = ?', b.owner_id),
      widgets: parseW(b.widgets), can_edit: b.owner_id === user.id, created_at: b.created_at, updated_at: b.updated_at,
      share_users: sh.filter((s) => s.kind === 'user').map((s) => s.target_id), share_depts: sh.filter((s) => s.kind === 'dept').map((s) => s.target_id),
    };
  };
  function cleanWidgets(list) {
    if (!Array.isArray(list)) throw badRequest('Danh sách widget không hợp lệ');
    const ws = list.filter((w) => w && WKEYS.includes(String(w.key))).map((w) => ({ key: String(w.key), size: w.size === 'full' ? 'full' : 'half' }));
    if (ws.length > MAX_WIDGETS) throw badRequest(`Mỗi bảng tối đa ${MAX_WIDGETS} widget`);
    return ws;
  }
  function setShares(id, users, depts) {
    db.run('DELETE FROM dash_board_shares WHERE board_id = ?', id);
    const validU = new Set(db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND COALESCE(account_type, 'staff') = 'staff'`).map((x) => x.id));
    const validD = new Set(db.all('SELECT id FROM departments WHERE deleted_at IS NULL').map((x) => x.id));
    for (const u of [...new Set((users || []).map(Number))]) if (validU.has(u)) db.run('INSERT OR IGNORE INTO dash_board_shares (board_id, kind, target_id) VALUES (?, ?, ?)', id, 'user', u);
    for (const d of [...new Set((depts || []).map(Number))]) if (validD.has(d)) db.run('INSERT OR IGNORE INTO dash_board_shares (board_id, kind, target_id) VALUES (?, ?, ?)', id, 'dept', d);
  }
  const schema = {
    name: { type: 'string', label: 'Tên bảng', required: true, max: 120 }, description: { type: 'string', max: 500 },
    preset: { type: 'enum', values: ['month', 'last_month', 'quarter', 'year', 'd30', 'd90'] },
  };
  const getBoard = (req) => {
    const b = db.get('SELECT * FROM dash_boards WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!b || !canView(req.user, b)) throw notFound('Không tìm thấy bảng điều hành');
    return b;
  };

  r.get('/widgets', (req, res) => res.json(WIDGETS.map((w) => ({ ...w, available: w.scope === 'personal' || canDash(req.user) }))));
  r.get('/boards', (req, res) => {
    const u = req.user;
    const rows = db.all(`SELECT b.* FROM dash_boards b WHERE b.deleted_at IS NULL AND (b.owner_id = ? OR EXISTS (
                           SELECT 1 FROM dash_board_shares s WHERE s.board_id = b.id AND ((s.kind = 'user' AND s.target_id = ?) OR (s.kind = 'dept' AND s.target_id = ?))))
                         ORDER BY b.owner_id = ? DESC, b.name`, u.id, u.id, u.department_id || -1, u.id);
    res.json(rows.map((b) => out(b, u)));
  });
  r.post('/boards', ah(async (req, res) => {
    const data = validate(req.body, schema);
    const widgets = cleanWidgets(req.body.widgets || [{ key: 'my_work', size: 'full' }]);
    if (db.value('SELECT COUNT(*) FROM dash_boards WHERE owner_id = ? AND deleted_at IS NULL', req.user.id) >= 30) throw badRequest('Mỗi người tối đa 30 bảng');
    const t = now();
    const id = db.tx(() => {
      const bid = db.insert('dash_boards', { ...data, owner_id: req.user.id, widgets: JSON.stringify(widgets), created_at: t, updated_at: t });
      setShares(bid, req.body.share_users, req.body.share_depts);
      return bid;
    });
    audit.log(req, 'dashboard.board_create', 'dash_board', id, `Tạo bảng điều hành "${data.name}"`);
    res.json({ id });
  }));
  r.get('/boards/:id', (req, res) => res.json(out(getBoard(req), req.user)));
  r.put('/boards/:id', ah(async (req, res) => {
    const b = getBoard(req);
    if (b.owner_id !== req.user.id) throw forbidden('Chỉ người tạo bảng được sửa');
    const data = validate(req.body, schema, { partial: true });
    const upd = { ...data, updated_at: now() };
    if (req.body.widgets !== undefined) upd.widgets = JSON.stringify(cleanWidgets(req.body.widgets));
    db.tx(() => {
      db.update('dash_boards', b.id, upd);
      if (req.body.share_users !== undefined || req.body.share_depts !== undefined) {
        const cur = shares(b.id);
        setShares(b.id, req.body.share_users !== undefined ? req.body.share_users : cur.filter((s) => s.kind === 'user').map((s) => s.target_id),
          req.body.share_depts !== undefined ? req.body.share_depts : cur.filter((s) => s.kind === 'dept').map((s) => s.target_id));
      }
    });
    audit.log(req, 'dashboard.board_update', 'dash_board', b.id, `Cập nhật bảng điều hành "${b.name}"`, { fields: Object.keys(req.body || {}) });
    res.json({ ok: true });
  }));
  r.delete('/boards/:id', ah(async (req, res) => {
    const b = getBoard(req);
    if (b.owner_id !== req.user.id) throw forbidden('Chỉ người tạo bảng được xóa');
    db.run('UPDATE dash_boards SET deleted_at = ? WHERE id = ?', now(), b.id);
    audit.log(req, 'dashboard.board_delete', 'dash_board', b.id, `Xóa bảng điều hành "${b.name}"`);
    res.json({ ok: true });
  }));
  /** Số liệu của bảng — tính theo quyền của NGƯỜI XEM (không phải người tạo bảng). */
  r.get('/boards/:id/data', ah(async (req, res) => {
    const b = getBoard(req);
    const widgets = parseW(b.widgets);
    const need = widgets.some((w) => (WIDGETS.find((x) => x.key === w.key) || {}).scope === 'dashboard');
    let dash = null; let dashError = null;
    if (need) {
      if (!canDash(req.user)) dashError = 'Bạn chưa có quyền xem số liệu bảng điều hành';
      else {
        try { dash = buildDashboard(ctx, req.user, req.query); } catch (e) { dashError = e.status && e.status < 500 ? e.message : 'Không tính được số liệu'; if (!e.status || e.status >= 500) console.error('[dashboard] board data:', e); }
      }
    }
    let myWork = null;
    if (widgets.some((w) => w.key === 'my_work')) {
      const { homeSummary } = require('../../core/routes');
      const blocks = await homeSummary(ctx, req.user);
      myWork = blocks.flatMap((x) => (x.cards || []).filter((c) => c.kind !== 'info').map((c) => ({ ...c, icon: c.icon || x.icon, module: x.module })));
    }
    res.json({
      board: out(b, req.user), range: dash ? dash.range : null, scope: dash ? dash.scope : null, generated_at: now(),
      dashboard: dash, dashboard_error: dashError, my_work: myWork,
    });
  }));
}

module.exports = {
  id: 'dashboard',
  name: 'Bảng điều hành',
  icon: 'pie-chart',
  order: 4,
  // Mọi người dùng vào được để tạo bảng tùy chỉnh; bảng điều hành chung vẫn kiểm quyền dashboard.view / view_all
  nav: [{ path: '/dashboard', label: 'Bảng điều hành', icon: 'pie-chart', order: 4 }],
  permissions: [
    { code: PERM.view, name: 'Xem bảng điều hành (số liệu các phòng mình phụ trách)' },
    { code: PERM.viewAll, name: 'Xem bảng điều hành toàn Ban (mọi phòng)' },
  ],
  roleDefaults: { director: [PERM.view, PERM.viewAll], manager: [PERM.view], hr: [], clerk: [], staff: [] },
  migrations: [
    {
      id: '001_boards',
      sql: `
CREATE TABLE IF NOT EXISTS dash_boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT,
  owner_id INTEGER NOT NULL,
  widgets TEXT NOT NULL DEFAULT '[]',              -- JSON [{ key, size: 'half'|'full' }] theo thứ tự hiển thị
  preset TEXT,                                     -- kỳ mặc định: month | last_month | quarter | year | d30 | d90
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_dash_boards_owner ON dash_boards(owner_id);
CREATE TABLE IF NOT EXISTS dash_board_shares (
  board_id INTEGER NOT NULL REFERENCES dash_boards(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                              -- user | dept
  target_id INTEGER NOT NULL,
  PRIMARY KEY (board_id, kind, target_id));
CREATE INDEX IF NOT EXISTS idx_dash_shares_target ON dash_board_shares(kind, target_id);
`,
    },
  ],

  routes(r, ctx) {
    r.get('/', ctx.auth.requirePerm(PERM.view, PERM.viewAll), ah(async (req, res) => {
      res.json(buildDashboard(ctx, req.user, req.query));
    }));
    boardRoutes(r, ctx);
  },
  WIDGETS,
  buildDashboard,
};
