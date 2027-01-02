'use strict';
/**
 * API module MỤC TIÊU — gắn tại /api/goals.
 *  GET    /meta                      kỳ mục tiêu, kỳ hiện tại, quyền của người dùng
 *  GET    /periods                   danh sách kỳ (kèm số mục tiêu)
 *  POST   /periods                   tạo kỳ (lãnh đạo Ban, goals.manage)
 *  PUT    /periods/:pid              sửa kỳ;  POST /periods/:pid/status {status: open|closed};  DELETE /periods/:pid
 *  GET    /?period_id=               danh sách mục tiêu của kỳ (phẳng, giao diện dựng cây), kèm KR
 *  POST   /                          tạo mục tiêu
 *  GET    /:id                       chi tiết: KR, công việc liên kết, mục tiêu con, đường căn chỉnh, lịch sử check-in
 *  PUT    /:id                       sửa (kể cả trạng thái, mục tiêu cha);  DELETE /:id (xóa mềm, không còn mục tiêu con)
 *  POST   /:id/krs                   thêm KR;  PUT /krs/:kid;  DELETE /krs/:kid
 *  POST   /:id/checkins              check-in mục tiêu {confidence, note, values: {krId: giá trị}}
 *  POST   /krs/:kid/checkins         check-in nhanh một KR {value, confidence, note}
 *  POST   /krs/:kid/tasks {task_id}  liên kết công việc;  DELETE /krs/:kid/tasks/:tid
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');
const S = require('./service');

function buildRoutes(r, ctx) {
  const { db, audit, notify } = ctx;
  const svc = ctx.goalsService;
  const T = () => now();
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  // ------------------------------------------------------------------ KỲ MỤC TIÊU
  function currentPeriodId() {
    const td = today();
    const open = db.all(`SELECT * FROM gl_periods WHERE deleted_at IS NULL AND status = 'open' ORDER BY start_date DESC`);
    const cur = open.filter((p) => p.start_date <= td && p.end_date >= td);
    const pref = { quarter: 0, year: 1, month: 2 };
    cur.sort((a, b) => (pref[a.kind] ?? 9) - (pref[b.kind] ?? 9));
    return (cur[0] || open[0] || db.get('SELECT id FROM gl_periods WHERE deleted_at IS NULL ORDER BY start_date DESC LIMIT 1') || {}).id || null;
  }
  const periodsList = () => db.all(`SELECT p.*, (SELECT COUNT(*) FROM gl_goals g WHERE g.period_id = p.id AND g.deleted_at IS NULL) AS goal_count
                                    FROM gl_periods p WHERE p.deleted_at IS NULL ORDER BY p.start_date DESC, p.kind`);

  r.get('/meta', (req, res) => {
    const u = req.user;
    res.json({
      periods: periodsList(), current_period_id: currentPeriodId(),
      perms: {
        manage: svc.canManage(u), manage_periods: svc.canManagePeriods(u), is_director: svc.isDirector(u),
        create_org: svc.canCreate(u, { level: 'org' }),
        create_dept_ids: svc.canManage(u) || svc.isDirector(u) ? 'all' : (u.managedDeptIds || []),
      },
      levels: S.LEVEL, kinds: S.KIND, confidence: S.CONFIDENCE, freq: S.FREQ, statuses: S.GOAL_STATUS, progress_modes: S.PROGRESS_MODE,
    });
  });
  r.get('/periods', (req, res) => res.json(periodsList()));

  const periodSchema = {
    kind: { type: 'enum', values: Object.keys(S.PERIOD_KIND), required: true, label: 'Loại kỳ' },
    year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' },
    quarter: { type: 'int', min: 1, max: 4, label: 'Quý' }, month: { type: 'int', min: 1, max: 12, label: 'Tháng' },
    name: { type: 'string', max: 120, label: 'Tên kỳ' }, note: { type: 'string', max: 1000 },
    start_date: { type: 'date', label: 'Ngày bắt đầu' }, end_date: { type: 'date', label: 'Ngày kết thúc' },
  };
  const requirePeriodAdmin = (req) => { if (!svc.canManagePeriods(req.user)) throw forbidden('Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được quản lý kỳ mục tiêu'); };
  function periodPayload(data) {
    const rng = S.periodRange(data.kind, data.year, data.quarter, data.month);
    const start = data.start_date || rng.start; const end = data.end_date || rng.end;
    if (end < start) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
    return {
      kind: data.kind, year: data.year, quarter: data.kind === 'quarter' ? data.quarter : null, month: data.kind === 'month' ? data.month : null,
      name: data.name || rng.name, start_date: start, end_date: end, note: data.note || null,
    };
  }
  r.post('/periods', ah(async (req, res) => {
    requirePeriodAdmin(req);
    const p = periodPayload(validate(req.body, periodSchema));
    if (db.get('SELECT 1 FROM gl_periods WHERE deleted_at IS NULL AND kind = ? AND start_date = ? AND end_date = ?', p.kind, p.start_date, p.end_date)) {
      throw badRequest(`Kỳ "${p.name}" đã có`);
    }
    const id = db.insert('gl_periods', { ...p, status: 'open', created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'goal_period.create', 'goal_period', id, `Tạo kỳ mục tiêu ${p.name}`);
    res.json({ id });
  }));
  const loadPeriod = (req) => {
    const p = svc.getPeriod(toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy kỳ mục tiêu');
    return p;
  };
  r.put('/periods/:pid', ah(async (req, res) => {
    requirePeriodAdmin(req);
    const p = loadPeriod(req);
    const data = validate({ kind: p.kind, year: p.year, quarter: p.quarter, month: p.month, ...req.body }, periodSchema);
    const upd = periodPayload(data);
    db.update('gl_periods', p.id, { ...upd, updated_at: T() });
    audit.log(req, 'goal_period.update', 'goal_period', p.id, `Sửa kỳ mục tiêu ${upd.name}`, upd);
    res.json({ ok: true });
  }));
  r.post('/periods/:pid/status', ah(async (req, res) => {
    requirePeriodAdmin(req);
    const p = loadPeriod(req);
    const { status } = validate(req.body, { status: { type: 'enum', values: ['open', 'closed'], required: true, label: 'Trạng thái' } });
    db.update('gl_periods', p.id, { status, updated_at: T() });
    audit.log(req, `goal_period.${status}`, 'goal_period', p.id, `${status === 'closed' ? 'Đóng' : 'Mở lại'} kỳ mục tiêu ${p.name}`);
    res.json({ ok: true });
  }));
  r.delete('/periods/:pid', ah(async (req, res) => {
    requirePeriodAdmin(req);
    const p = loadPeriod(req);
    const n = db.value('SELECT COUNT(*) FROM gl_goals WHERE period_id = ? AND deleted_at IS NULL', p.id);
    if (n) throw badRequest(`Kỳ còn ${n} mục tiêu. Hãy đóng kỳ thay vì xóa.`);
    db.update('gl_periods', p.id, { deleted_at: T() });
    audit.log(req, 'goal_period.delete', 'goal_period', p.id, `Xóa kỳ mục tiêu ${p.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ DANH SÁCH MỤC TIÊU
  const GOAL_SQL = `SELECT g.*, d.name AS department_name, u.full_name AS owner_name, p.name AS period_name, p.status AS period_status,
      (SELECT COUNT(*) FROM gl_goals c WHERE c.parent_id = g.id AND c.deleted_at IS NULL) AS child_count
    FROM gl_goals g JOIN gl_periods p ON p.id = g.period_id LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id`;

  function decorateGoal(g, user, period) {
    g.can_edit = svc.canEdit(user, g);
    g.can_checkin = svc.canCheckin(user, g) && (g.period_status === 'open' || svc.canManage(user));
    g.next_checkin = svc.nextCheckinDue(g);
    g.needs_checkin = svc.needsCheckin(g, period);
    return g;
  }
  function krLite(k, user, g) {
    return {
      id: k.id, goal_id: k.goal_id, title: k.title, kind: k.kind, start_value: k.start_value, target_value: k.target_value,
      current_value: k.current_value, unit: k.unit, weight: k.weight, owner_id: k.owner_id, auto_tasks: k.auto_tasks,
      progress: k.progress, due_date: k.due_date, last_checkin_at: k.last_checkin_at, sort_order: k.sort_order,
      can_update: !!g.can_edit || k.owner_id === user.id,
    };
  }

  r.get('/', (req, res) => {
    const periodId = req.query.period_id === 'all' ? null : (toInt(req.query.period_id) || currentPeriodId());
    const where = ['g.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (periodId) { where.push('g.period_id = ?'); params.push(periodId); } else where.push(`p.status = 'open'`);
    if (req.query.owner_id) { where.push('g.owner_id = ?'); params.push(toInt(req.query.owner_id)); }
    if (req.query.department_id) { where.push('g.department_id = ?'); params.push(toInt(req.query.department_id)); }
    if (req.query.level && S.LEVEL[req.query.level]) { where.push('g.level = ?'); params.push(String(req.query.level)); }
    if (req.query.q) { where.push('(g.title LIKE ? OR g.description LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    const rows = db.all(`${GOAL_SQL} WHERE ${where.join(' AND ')} ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.sort_order, g.id`, ...params)
      .filter((g) => svc.canView(req.user, g));
    const periods = new Map();
    const ids = rows.map((g) => g.id);
    const krs = ids.length ? db.all(`SELECT * FROM gl_key_results WHERE deleted_at IS NULL AND goal_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort_order, id`, ...ids) : [];
    for (const g of rows) {
      if (!periods.has(g.period_id)) periods.set(g.period_id, svc.getPeriod(g.period_id));
      decorateGoal(g, req.user, periods.get(g.period_id));
      g.krs = krs.filter((k) => k.goal_id === g.id).map((k) => krLite(k, req.user, g));
      g.kr_count = g.krs.length;
      g.mine = g.owner_id === req.user.id || g.krs.some((k) => k.owner_id === req.user.id);
    }
    res.json({ period_id: periodId, rows });
  });

  // ------------------------------------------------------------------ TẠO / SỬA / XÓA MỤC TIÊU
  const goalSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên mục tiêu' },
    description: { type: 'string', max: 5000 },
    period_id: { type: 'int', required: true, label: 'Kỳ mục tiêu' },
    level: { type: 'enum', values: Object.keys(S.LEVEL), required: true, label: 'Cấp mục tiêu' },
    department_id: { type: 'int' }, owner_id: { type: 'int' }, parent_id: { type: 'int' },
    weight: { type: 'number', min: 0, max: 1000, label: 'Trọng số' },
    progress_mode: { type: 'enum', values: Object.keys(S.PROGRESS_MODE), label: 'Cách tính tiến độ' },
    checkin_freq: { type: 'enum', values: Object.keys(S.FREQ), label: 'Chu kỳ check-in' },
    visibility: { type: 'enum', values: Object.keys(S.VISIBILITY), label: 'Phạm vi xem' },
    sort_order: { type: 'int' },
  };
  /** Chuẩn hóa cấp – phòng – người phụ trách. */
  function normalizeScope(level, deptId, ownerId) {
    if (level === 'personal') return { department_id: svc.deptOf(ownerId), owner_id: ownerId };
    if (level === 'dept') {
      if (!deptId) throw badRequest('Cần chọn phòng cho mục tiêu cấp phòng');
      if (!db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', deptId)) throw notFound('Không tìm thấy phòng');
      return { department_id: deptId, owner_id: ownerId };
    }
    return { department_id: null, owner_id: ownerId };
  }

  r.post('/', ah(async (req, res) => {
    const u = req.user;
    const data = validate(req.body, goalSchema);
    const period = svc.getPeriod(data.period_id);
    if (!period) throw notFound('Không tìm thấy kỳ mục tiêu');
    if (period.status !== 'open' && !svc.canManage(u)) throw badRequest('Kỳ mục tiêu đã đóng, không thể thêm mục tiêu');
    svc.assertUnlocked(period.id);
    const ownerId = data.owner_id || u.id;
    if (!svc.userActive(ownerId)) throw badRequest('Người phụ trách không hợp lệ');
    const scope = normalizeScope(data.level, data.department_id, ownerId);
    if (!svc.canCreate(u, { level: data.level, ...scope })) throw svc.createError(data.level);
    svc.checkParent(u, data.level, data.parent_id, null);
    const id = db.tx(() => {
      const gid = db.insert('gl_goals', {
        period_id: period.id, parent_id: data.parent_id || null, level: data.level, ...scope,
        title: data.title, description: data.description || null, weight: data.weight ?? 1,
        progress_mode: data.progress_mode || 'auto', progress: 0, status: 'active', visibility: data.visibility || 'public',
        checkin_freq: data.checkin_freq || 'weekly', sort_order: data.sort_order || 0,
        created_by: u.id, created_at: T(), updated_at: T(),
      });
      if (data.parent_id) svc.recalcGoal(data.parent_id);
      return gid;
    });
    if (ownerId !== u.id) {
      notify.send([ownerId], { type: 'goal.assigned', title: `${u.full_name} giao mục tiêu cho bạn: ${data.title}`, body: period.name, link: `/goals/${id}`, entity: 'goal', entityId: id, actorId: u.id });
    }
    if (data.parent_id) {
      const p = svc.getGoal(data.parent_id);
      if (p && p.owner_id !== u.id) notify.send([p.owner_id], { type: 'goal.aligned', title: `Mục tiêu mới căn chỉnh vào "${p.title}"`, body: data.title, link: `/goals/${id}`, entity: 'goal', entityId: id, actorId: u.id });
    }
    audit.log(req, 'goal.create', 'goal', id, `Tạo mục tiêu ${S.LEVEL[data.level].toLowerCase()}: ${data.title}`);
    res.json({ id });
  }));

  const loadGoal = (req) => {
    const g = svc.getGoal(toInt(req.params.id));
    if (!g) throw notFound('Không tìm thấy mục tiêu');
    if (!svc.canView(req.user, g)) throw forbidden('Bạn không có quyền xem mục tiêu này');
    return g;
  };

  r.get('/:id', (req, res) => {
    const g0 = loadGoal(req);
    const u = req.user;
    // KR tự động theo công việc: tính lại ngay khi xem (bắt cả trường hợp việc bị xóa, hủy)
    for (const k of svc.krsOf(g0.id)) if (k.auto_tasks) svc.recalcKr(k.id, { propagate: false });
    svc.recalcGoal(g0.id);
    const g = db.get(`${GOAL_SQL} WHERE g.id = ?`, g0.id);
    const period = svc.getPeriod(g.period_id);
    decorateGoal(g, u, period);
    g.period = period;
    g.creator_name = svc.nameOf(g.created_by);
    g.ancestors = svc.ancestors(g.id).filter((a) => svc.canView(u, a)).map((a) => ({ id: a.id, title: a.title, level: a.level, progress: a.progress }));
    const nowStr = T();
    const taskRows = svc.tasksReady() ? db.all(`SELECT k.kr_id, t.id, t.title, t.status, t.assignee_id, t.due_date, t.progress, t.deleted_at
                                               FROM gl_kr_tasks k JOIN tasks t ON t.id = k.task_id
                                               JOIN gl_key_results r ON r.id = k.kr_id AND r.goal_id = ? AND r.deleted_at IS NULL
                                               ORDER BY t.due_date IS NULL, t.due_date, t.id`, g.id) : [];
    const ts = ctx.tasksService;
    g.krs = svc.krsOf(g.id).map((k) => {
      const lite = krLite(k, u, g);
      lite.owner_name = svc.nameOf(k.owner_id);
      lite.tasks = taskRows.filter((t) => t.kr_id === k.id && !t.deleted_at).map((t) => {
        const visible = !ts || ts.canView(u, ts.get(t.id));
        return {
          id: t.id, title: visible ? t.title : 'Công việc (không có quyền xem)', status: t.status, assignee_id: t.assignee_id, due_date: t.due_date,
          progress: t.progress, can_view: visible, overdue: !!(t.due_date && ['todo', 'doing'].includes(t.status) && t.due_date < nowStr),
        };
      });
      const st = svc.krTaskStats(k.id);
      lite.task_total = st.total; lite.task_done = st.done;
      return lite;
    });
    // Con mà người sửa được mục tiêu cha KHÔNG được xem: vẫn cho thấy nó tồn tại (để gỡ căn chỉnh qua
    // PUT /:id {detach_children}), chỉ gồm thứ thuộc về quan hệ căn chỉnh — không lộ tiêu đề/nội dung/tiến độ.
    g.children = db.all(`${GOAL_SQL} WHERE g.parent_id = ? AND g.deleted_at IS NULL ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.id`, g.id)
      .map((c) => {
        if (svc.canView(u, c)) return { id: c.id, title: c.title, level: c.level, owner_id: c.owner_id, owner_name: c.owner_name, department_name: c.department_name, progress: c.progress, confidence: c.confidence, status: c.status, weight: c.weight, period_name: c.period_name };
        return g.can_edit ? { id: c.id, title: S.HIDDEN_CHILD_TITLE, hidden: true, owner_name: c.owner_name, weight: c.weight, period_name: c.period_name } : null;
      })
      .filter(Boolean);
    const checkins = db.all(`SELECT c.*, u.full_name AS user_name, ob.full_name AS on_behalf_name FROM gl_checkins c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN users ob ON ob.id = c.on_behalf_of
                             WHERE c.goal_id = ? AND c.deleted_at IS NULL ORDER BY c.id DESC LIMIT 100`, g.id);
    const vals = checkins.length ? db.all(`SELECT v.*, k.title AS kr_title, k.unit, k.kind FROM gl_checkin_values v JOIN gl_key_results k ON k.id = v.kr_id
                                           WHERE v.checkin_id IN (${checkins.map(() => '?').join(',')})`, ...checkins.map((c) => c.id)) : [];
    // Dòng 597 — số bình luận gắn vào chính lần check-in này, để màn hình biết có gì để mở ra mà
    // không phải hỏi thêm một lượt cho từng dòng.
    const demBl = (id) => db.get("SELECT COUNT(*) AS n FROM comments WHERE entity = 'goal_checkin' AND entity_id = ? AND deleted_at IS NULL", id);
    g.checkins = checkins.map((c) => ({ ...c, values: vals.filter((v) => v.checkin_id === c.id), comment_count: (demBl(c.id) || {}).n || 0 }));
    // Ai cũng căn chỉnh được mục tiêu cá nhân của mình vào một mục tiêu đang thực hiện
    const locked = !!(period && period.tree_locked);
    g.review = db.get('SELECT r.*, u.full_name AS reviewer_name FROM gl_goal_reviews r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.goal_id = ?', g.id) || null;
    g.viewers = svc.viewerIds(g.id);
    g.tree_locked = locked;
    g.perm = {
      edit: g.can_edit && !locked, checkin: g.can_checkin, delete: g.can_edit && !g.child_count && !locked, manage: svc.canManage(u),
      add_child: !locked && g.status !== 'cancelled' && (period ? period.status === 'open' : false), create_task: ctx.rbac.can(u, 'tasks.create') && !!ts,
      review: svc.canReview(u, g), proxy_checkin: g.can_checkin && svc.isProxyCheckin(u, g), share: g.can_edit,
    };
    res.json(g);
  });

  r.put('/:id', ah(async (req, res) => {
    const g = loadGoal(req);
    const u = req.user;
    if (!svc.canEdit(u, g)) throw forbidden('Bạn không có quyền sửa mục tiêu này');
    svc.assertUnlocked(g.period_id);
    const data = validate(req.body, {
      ...goalSchema, status: { type: 'enum', values: Object.keys(S.GOAL_STATUS), label: 'Trạng thái' },
      detach_children: { type: 'array', of: 'int', label: 'Mục tiêu con cần gỡ' },
    }, { partial: true });
    const upd = { updated_at: T() };
    for (const k of ['title', 'description', 'weight', 'progress_mode', 'checkin_freq', 'visibility', 'status', 'sort_order']) {
      if (data[k] !== undefined && data[k] !== g[k]) upd[k] = data[k];
    }
    if (upd.title === '' || upd.title === null) throw badRequest('Tên mục tiêu là bắt buộc');
    // Đổi cấp / phòng / người phụ trách → kiểm tra lại quyền tạo theo cấu hình mới
    const level = data.level || g.level;
    const ownerId = data.owner_id || g.owner_id;
    const deptId = data.department_id !== undefined ? data.department_id : g.department_id;
    if (level !== g.level || ownerId !== g.owner_id || (level === 'dept' && deptId !== g.department_id)) {
      if (!svc.userActive(ownerId)) throw badRequest('Người phụ trách không hợp lệ');
      const scope = normalizeScope(level, deptId, ownerId);
      if (!svc.canCreate(u, { level, ...scope })) throw svc.createError(level);
      const minChild = db.get(`SELECT level FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL ORDER BY CASE level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END LIMIT 1`, g.id);
      if (minChild && S.LEVEL_RANK[minChild.level] < S.LEVEL_RANK[level]) throw badRequest(`Mục tiêu có mục tiêu con ${S.LEVEL[minChild.level].toLowerCase()}, không thể chuyển xuống ${S.LEVEL[level].toLowerCase()}`);
      Object.assign(upd, { level, ...scope });
    }
    if (data.period_id !== undefined && data.period_id !== g.period_id) {
      const p = svc.getPeriod(data.period_id);
      if (!p) throw notFound('Không tìm thấy kỳ mục tiêu');
      if (p.status !== 'open' && !svc.canManage(u)) throw badRequest('Kỳ mục tiêu đã đóng');
      svc.assertUnlocked(p.id);
      upd.period_id = p.id;
    }
    const oldParent = g.parent_id;
    if (data.parent_id !== undefined && (data.parent_id || null) !== g.parent_id) {
      svc.checkParent(u, level, data.parent_id, g.id);
      upd.parent_id = data.parent_id || null;
    } else if (upd.level && g.parent_id) svc.checkParent(null, level, g.parent_id, g.id); // cha đang có, không đổi: không kiểm lại quyền xem
    // Gỡ căn chỉnh mục tiêu con: quyền xét trên mục tiêu CHA (người gọi đã qua canEdit ở trên), nên chủ mục tiêu cha
    // gỡ được cả con mà mình không xem/không sửa được (con ẩn kéo tiến độ, chặn xóa mục tiêu cha).
    const detach = [...new Set(data.detach_children || [])].filter((x) => x > 0).slice(0, 200).map((cid) => svc.getGoal(cid));
    if (detach.some((c) => !c || c.parent_id !== g.id)) throw badRequest('Mục tiêu con cần gỡ không hợp lệ (không căn chỉnh trực tiếp vào mục tiêu này)');
    db.tx(() => {
      db.update('gl_goals', g.id, upd);
      for (const c of detach) db.run('UPDATE gl_goals SET parent_id = NULL, updated_at = ? WHERE id = ? AND parent_id = ?', T(), c.id, g.id);
      svc.recalcGoal(g.id);
      if (oldParent && Object.prototype.hasOwnProperty.call(upd, 'parent_id') && upd.parent_id !== oldParent) svc.recalcGoal(oldParent);
    });
    if (upd.owner_id && upd.owner_id !== g.owner_id && upd.owner_id !== u.id) {
      notify.send([upd.owner_id], { type: 'goal.assigned', title: `${u.full_name} giao mục tiêu cho bạn: ${upd.title || g.title}`, link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: u.id });
    }
    audit.log(req, upd.status && upd.status !== g.status ? `goal.${upd.status}` : 'goal.update', 'goal', g.id, `Cập nhật mục tiêu: ${g.title}`, upd);
    for (const c of detach) {
      // Không kèm tiêu đề mục tiêu cha (chủ mục tiêu con có thể không được xem mục tiêu cha) lẫn tiêu đề con trong nhật ký.
      notify.send([c.owner_id], { type: 'goal.unaligned', title: `${u.full_name} đã gỡ căn chỉnh một mục tiêu của bạn khỏi mục tiêu cha`, body: c.title, link: `/goals/${c.id}`, entity: 'goal', entityId: c.id, actorId: u.id });
      audit.log(req, 'goal.detach_child', 'goal', g.id, `Gỡ căn chỉnh mục tiêu con #${c.id} khỏi mục tiêu: ${g.title}`);
    }
    res.json({ ok: true });
  }));

  r.delete('/:id', ah(async (req, res) => {
    const g = loadGoal(req);
    if (!svc.canEdit(req.user, g)) throw forbidden('Bạn không có quyền xóa mục tiêu này');
    svc.assertUnlocked(g.period_id);
    const kids = db.value('SELECT COUNT(*) FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL', g.id);
    if (kids) throw badRequest(`Mục tiêu còn ${kids} mục tiêu con căn chỉnh vào. Hãy chuyển hoặc gỡ căn chỉnh các mục tiêu con trước.`);
    db.tx(() => {
      db.run('UPDATE gl_goals SET deleted_at = ? WHERE id = ?', T(), g.id);
      db.run('UPDATE gl_key_results SET deleted_at = ? WHERE goal_id = ? AND deleted_at IS NULL', T(), g.id);
      if (g.parent_id) svc.recalcGoal(g.parent_id);
    });
    audit.log(req, 'goal.delete', 'goal', g.id, `Xóa mục tiêu: ${g.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ KẾT QUẢ THEN CHỐT (KR)
  const krSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên kết quả then chốt' },
    kind: { type: 'enum', values: Object.keys(S.KIND), required: true, label: 'Kiểu chỉ số' },
    start_value: { type: 'number', label: 'Giá trị đầu' }, target_value: { type: 'number', label: 'Giá trị đích' },
    current_value: { type: 'number', label: 'Giá trị hiện tại' },
    unit: { type: 'string', max: 30, label: 'Đơn vị' }, weight: { type: 'number', min: 0, max: 1000, label: 'Trọng số' },
    owner_id: { type: 'int' }, auto_tasks: { type: 'bool' }, due_date: { type: 'date', label: 'Hạn' }, sort_order: { type: 'int' },
  };
  /** Chuẩn hóa giá trị theo kiểu chỉ số. */
  function normalizeKr(d, base = {}) {
    const kind = d.kind || base.kind;
    const out = {};
    if (kind === 'boolean') {
      Object.assign(out, { start_value: 0, target_value: 1, unit: null });
      if (d.current_value !== undefined) out.current_value = Number(d.current_value) >= 1 ? 1 : 0;
    } else {
      const start = d.start_value ?? base.start_value ?? 0;
      let target = d.target_value ?? base.target_value;
      if (target === undefined || target === null) {
        if (kind === 'percent') target = 100; else throw badRequest('Giá trị đích là bắt buộc');
      }
      if (Number(target) === Number(start)) throw badRequest('Giá trị đích phải khác giá trị đầu');
      Object.assign(out, { start_value: start, target_value: target });
      if (d.unit !== undefined) out.unit = d.unit || (kind === 'percent' ? '%' : null);
      else if (!base.id) out.unit = kind === 'percent' ? '%' : null;
      if (d.current_value !== undefined && d.current_value !== null) out.current_value = d.current_value;
      else if (!base.id) out.current_value = start;
    }
    return out;
  }
  const loadKr = (req) => {
    const k = svc.getKr(toInt(req.params.kid));
    if (!k) throw notFound('Không tìm thấy kết quả then chốt');
    const g = svc.getGoal(k.goal_id);
    if (!g || !svc.canView(req.user, g)) throw forbidden('Bạn không có quyền xem mục tiêu này');
    return { k, g };
  };

  r.post('/:id/krs', ah(async (req, res) => {
    const g = loadGoal(req);
    const u = req.user;
    if (!svc.canEdit(u, g)) throw forbidden('Bạn không có quyền thêm kết quả then chốt cho mục tiêu này');
    svc.assertUnlocked(g.period_id);
    const d = validate(req.body, krSchema);
    // KR tự tính theo công việc: chỉ số phần trăm 0–100
    if (d.auto_tasks) Object.assign(d, { kind: 'percent', start_value: 0, target_value: 100, unit: '%', current_value: 0 });
    const ownerId = d.owner_id || g.owner_id;
    if (!svc.userActive(ownerId)) throw badRequest('Người phụ trách KR không hợp lệ');
    const norm = normalizeKr(d);
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM gl_key_results WHERE goal_id = ?', g.id);
    const id = db.tx(() => {
      const kid = db.insert('gl_key_results', {
        goal_id: g.id, title: d.title, kind: d.kind, ...norm, weight: d.weight ?? 1, owner_id: ownerId,
        auto_tasks: d.auto_tasks ? 1 : 0, progress: 0, due_date: d.due_date || null, sort_order: d.sort_order ?? max + 1,
        created_by: u.id, created_at: T(), updated_at: T(),
      });
      svc.recalcKr(kid);
      return kid;
    });
    if (ownerId !== u.id) notify.send([ownerId], { type: 'goal.kr', title: `Bạn phụ trách kết quả then chốt: ${d.title}`, body: `Mục tiêu: ${g.title}`, link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: u.id });
    audit.log(req, 'goal_kr.create', 'goal', g.id, `Thêm KR "${d.title}" cho mục tiêu ${g.title}`);
    res.json({ id });
  }));

  r.put('/krs/:kid', ah(async (req, res) => {
    const { k, g } = loadKr(req);
    const u = req.user;
    if (!svc.canEdit(u, g)) throw forbidden('Bạn không có quyền sửa kết quả then chốt này');
    svc.assertUnlocked(g.period_id);
    const schema = { ...krSchema }; delete schema.current_value; // giá trị hiện tại cập nhật qua check-in
    const d = validate(req.body, schema, { partial: true });
    if (d.title !== undefined && !d.title) throw badRequest('Tên kết quả then chốt là bắt buộc');
    const autoNow = d.auto_tasks !== undefined ? !!d.auto_tasks : !!k.auto_tasks;
    if (autoNow) Object.assign(d, { kind: 'percent', start_value: 0, target_value: 100, unit: '%' });
    const upd = { updated_at: T() };
    for (const f of ['title', 'kind', 'weight', 'due_date', 'sort_order']) if (d[f] !== undefined) upd[f] = d[f];
    if (d.auto_tasks !== undefined) upd.auto_tasks = d.auto_tasks ? 1 : 0;
    if (d.owner_id !== undefined && d.owner_id !== k.owner_id) {
      if (!d.owner_id || !svc.userActive(d.owner_id)) throw badRequest('Người phụ trách KR không hợp lệ');
      upd.owner_id = d.owner_id;
    }
    if (d.kind !== undefined || d.start_value !== undefined || d.target_value !== undefined || d.unit !== undefined) {
      const norm = normalizeKr({ ...d, kind: d.kind || k.kind, current_value: (d.kind || k.kind) === 'boolean' && k.kind !== 'boolean' ? 0 : undefined }, k);
      Object.assign(upd, norm);
    }
    db.tx(() => { db.update('gl_key_results', k.id, upd); svc.recalcKr(k.id); });
    if (upd.owner_id && upd.owner_id !== u.id) notify.send([upd.owner_id], { type: 'goal.kr', title: `Bạn phụ trách kết quả then chốt: ${upd.title || k.title}`, body: `Mục tiêu: ${g.title}`, link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: u.id });
    audit.log(req, 'goal_kr.update', 'goal', g.id, `Sửa KR "${k.title}"`, upd);
    res.json({ ok: true });
  }));

  r.delete('/krs/:kid', ah(async (req, res) => {
    const { k, g } = loadKr(req);
    if (!svc.canEdit(req.user, g)) throw forbidden('Bạn không có quyền xóa kết quả then chốt này');
    svc.assertUnlocked(g.period_id);
    db.tx(() => { db.update('gl_key_results', k.id, { deleted_at: T() }); svc.recalcGoal(g.id); });
    audit.log(req, 'goal_kr.delete', 'goal', g.id, `Xóa KR "${k.title}" của mục tiêu ${g.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ CHECK-IN
  function doCheckin(req, g, { confidence, note, values }) {
    const u = req.user;
    if (!svc.canCheckin(u, g)) throw forbidden('Chỉ người phụ trách mục tiêu hoặc người phụ trách KR được check-in');
    const period = svc.getPeriod(g.period_id);
    if ((!period || period.status !== 'open') && !svc.canManage(u)) throw badRequest('Kỳ mục tiêu đã đóng, không thể check-in');
    if (g.status === 'cancelled') throw badRequest('Mục tiêu đã hủy');
    const editAll = svc.canEdit(u, g);
    const krs = new Map(svc.krsOf(g.id).map((k) => [k.id, k]));
    const changes = [];
    for (const [rawId, rawVal] of Object.entries(values || {})) {
      const k = krs.get(Number(rawId));
      if (!k) throw badRequest('Kết quả then chốt không thuộc mục tiêu này');
      if (!editAll && k.owner_id !== u.id) throw forbidden(`Bạn không phụ trách kết quả then chốt "${k.title}"`);
      if (k.auto_tasks || rawVal === null || rawVal === undefined || rawVal === '') continue;
      let v;
      if (k.kind === 'boolean') v = rawVal === true || rawVal === 1 || rawVal === '1' || rawVal === 'true' ? 1 : 0;
      else { v = Number(rawVal); if (!Number.isFinite(v)) throw badRequest(`Giá trị của "${k.title}" phải là số`); }
      if (v !== Number(k.current_value)) changes.push({ k, v });
    }
    const t = T();
    const proxy = svc.isProxyCheckin(u, g); // check-in hộ (người quản lý cập nhật thay người phụ trách)
    const id = db.tx(() => {
      const before = svc.getGoal(g.id).progress;
      const cid = db.insert('gl_checkins', { goal_id: g.id, user_id: u.id, confidence, note: note || null, progress_before: before, created_at: t, on_behalf_of: proxy ? g.owner_id : null });
      for (const { k, v } of changes) {
        db.update('gl_key_results', k.id, { current_value: v, last_checkin_at: t, updated_at: t });
        const p = svc.recalcKr(k.id, { propagate: false });
        db.run('INSERT INTO gl_checkin_values (checkin_id, kr_id, value_before, value_after, progress_before, progress_after) VALUES (?, ?, ?, ?, ?, ?)',
          cid, k.id, k.current_value, v, k.progress, p);
      }
      svc.recalcGoal(g.id);
      const after = svc.getGoal(g.id).progress;
      db.update('gl_checkins', cid, { progress_after: after });
      db.update('gl_goals', g.id, { confidence, last_checkin_at: t, updated_at: t });
      return cid;
    });
    const fresh = svc.getGoal(g.id);
    const label = S.CONFIDENCE[confidence];
    notify.send(svc.watchers(g.id), {
      type: 'goal.checkin', title: `${u.full_name} ${proxy ? 'check-in hộ' : 'check-in'} mục tiêu: ${g.title}`,
      body: `Tiến độ ${fresh.progress}%, mức tự tin: ${label}${note ? `. ${note.slice(0, 150)}` : ''}`,
      link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: u.id,
    });
    if (confidence === 'off_track' && g.parent_id) {
      const p = svc.getGoal(g.parent_id);
      if (p) notify.send([p.owner_id], { type: 'goal.off_track', title: `Mục tiêu con chệch hướng: ${g.title}`, body: `Căn chỉnh vào "${p.title}"`, link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: u.id });
    }
    audit.log(req, proxy ? 'goal.checkin_proxy' : 'goal.checkin', 'goal', g.id, `${proxy ? 'Check-in hộ' : 'Check-in'} mục tiêu ${g.title}: ${fresh.progress}%, ${label}`, { changes: changes.map((c) => ({ kr: c.k.id, from: c.k.current_value, to: c.v })) });
    return { id, progress: fresh.progress, proxy };
  }
  const checkinSchema = {
    confidence: { type: 'enum', values: Object.keys(S.CONFIDENCE), required: true, label: 'Mức tự tin' },
    note: { type: 'string', max: 5000 }, values: { type: 'json' },
  };
  r.post('/:id/checkins', ah(async (req, res) => {
    const g = loadGoal(req);
    const d = validate(req.body, checkinSchema);
    if (d.values && (typeof d.values !== 'object' || Array.isArray(d.values))) throw badRequest('Giá trị check-in không hợp lệ');
    res.json(doCheckin(req, g, d));
  }));
  r.post('/krs/:kid/checkins', ah(async (req, res) => {
    const { k, g } = loadKr(req);
    const d = validate(req.body, { ...checkinSchema, value: { type: 'string', max: 40 } });
    res.json(doCheckin(req, g, { confidence: d.confidence, note: d.note, values: { [k.id]: d.value } }));
  }));

  // ------------------------------------------------------------------ CÔNG VIỆC LIÊN KẾT
  const canLink = (u, k, g) => svc.canEdit(u, g) || k.owner_id === u.id;
  r.post('/krs/:kid/tasks', ah(async (req, res) => {
    const { k, g } = loadKr(req);
    if (!canLink(req.user, k, g)) throw forbidden('Bạn không có quyền liên kết công việc với kết quả then chốt này');
    const ts = ctx.tasksService;
    if (!ts) throw badRequest('Phân hệ Công việc chưa được cài đặt');
    const { task_id: taskId } = validate(req.body, { task_id: { type: 'int', required: true, label: 'Công việc' } });
    const t = ts.get(taskId);
    if (!t) throw notFound('Không tìm thấy công việc');
    if (!ts.canView(req.user, t)) throw forbidden('Bạn không có quyền xem công việc này');
    const r0 = db.run('INSERT OR IGNORE INTO gl_kr_tasks (kr_id, task_id, created_by, created_at) VALUES (?, ?, ?, ?)', k.id, t.id, req.user.id, T());
    svc.recalcKr(k.id);
    if (r0.changes) audit.log(req, 'goal_kr.link_task', 'goal', g.id, `Liên kết công việc #${t.id} "${t.title}" với KR "${k.title}"`);
    res.json({ ok: true, linked: !!r0.changes });
  }));
  r.delete('/krs/:kid/tasks/:tid', ah(async (req, res) => {
    const { k, g } = loadKr(req);
    if (!canLink(req.user, k, g)) throw forbidden('Bạn không có quyền gỡ liên kết công việc');
    const tid = toInt(req.params.tid);
    const r0 = db.run('DELETE FROM gl_kr_tasks WHERE kr_id = ? AND task_id = ?', k.id, tid);
    svc.recalcKr(k.id);
    if (r0.changes) audit.log(req, 'goal_kr.unlink_task', 'goal', g.id, `Gỡ liên kết công việc #${tid} khỏi KR "${k.title}"`);
    res.json({ ok: true });
  }));
}

module.exports = { buildRoutes };
