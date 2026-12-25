'use strict';
/**
 * API dự án: danh mục dự án, quyết định (chủ trương, phê duyệt, điều chỉnh), hồ sơ pháp lý theo giai đoạn,
 * tiến độ (mốc kế hoạch/thực tế, % khối lượng).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today } = require('../../core/http');
const C = require('./catalogs');

const MONEY = { type: 'int', min: 0, max: 1e15 };

function projectRoutes(r, ctx, svc) {
  const { db, audit } = ctx;
  const need = (ok, msg) => { if (!ok) throw forbidden(msg); };
  const idOf = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };
  const projectOr404 = (id) => { const p = svc.getProject(id); if (!p) throw notFound('Không tìm thấy dự án'); return p; };

  // ================================================================== DỰ ÁN
  const projectSchema = {
    code: { type: 'string', required: true, max: 40, label: 'Mã dự án' },
    name: { type: 'string', required: true, max: 500, label: 'Tên dự án' },
    group_code: { type: 'string', max: 30, label: 'Nhóm dự án' },
    work_type: { type: 'string', max: 30, label: 'Loại công trình' },
    work_level: { type: 'string', max: 30, label: 'Cấp công trình' },
    location: { type: 'string', max: 500, label: 'Địa điểm' },
    scale: { type: 'string', max: 3000, label: 'Quy mô' },
    investor: { type: 'string', max: 300, label: 'Chủ đầu tư' },
    decision_level: { type: 'string', max: 30, label: 'Cấp quyết định đầu tư' },
    funding_sources: { type: 'array', label: 'Nguồn vốn' },
    start_year: { type: 'int', min: 2000, max: 2100, label: 'Năm bắt đầu' },
    end_year: { type: 'int', min: 2000, max: 2100, label: 'Năm hoàn thành' },
    phase: { type: 'enum', values: Object.keys(C.PHASES), label: 'Giai đoạn' },
    status: { type: 'enum', values: Object.keys(C.STATUSES), label: 'Trạng thái' },
    department_id: { type: 'int', label: 'Phòng phụ trách' },
    officer_id: { type: 'int', label: 'Cán bộ phụ trách' },
    task_project_id: { type: 'int', label: 'Dự án bên Công việc' },
    description: { type: 'string', max: 4000, label: 'Ghi chú' },
  };
  function cleanProject(data) {
    if (data.funding_sources !== undefined) data.funding_sources = JSON.stringify([...new Set((data.funding_sources || []).map(String).filter(Boolean))].slice(0, 20));
    if (data.start_year && data.end_year && data.end_year < data.start_year) throw badRequest('Năm hoàn thành phải từ năm bắt đầu trở đi');
    if (data.officer_id && !db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', data.officer_id)) throw badRequest('Cán bộ phụ trách không tồn tại');
    if (data.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', data.department_id)) throw badRequest('Phòng phụ trách không tồn tại');
    if (data.task_project_id) {
      const ok = ctx.tasksService && ctx.tasksService.getProject ? ctx.tasksService.getProject(data.task_project_id) : db.get('SELECT 1 FROM task_projects WHERE id = ? AND deleted_at IS NULL', data.task_project_id);
      if (!ok) throw badRequest('Dự án bên Công việc không tồn tại');
    }
    return data;
  }
  const codeTaken = (code, exceptId = 0) => db.all('SELECT code FROM ipm_projects WHERE deleted_at IS NULL AND id <> ?', exceptId)
    .some((x) => String(x.code).trim().toLowerCase() === String(code).trim().toLowerCase());

  r.get('/projects', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem danh mục dự án');
    const q = req.query; const where = ['p.deleted_at IS NULL']; const params = [];
    if (C.PHASES[q.phase]) { where.push('p.phase = ?'); params.push(q.phase); }
    if (q.status === 'open') where.push("p.status IN ('active','paused')");
    else if (C.STATUSES[q.status]) { where.push('p.status = ?'); params.push(q.status); }
    if (q.group) { where.push('p.group_code = ?'); params.push(String(q.group)); }
    if (q.source) { where.push('p.funding_sources LIKE ?'); params.push(`%"${String(q.source).replace(/[%_"]/g, '')}"%`); }
    if (toInt(q.officer)) { where.push('p.officer_id = ?'); params.push(toInt(q.officer)); }
    if (q.mine === '1') { where.push('p.officer_id = ?'); params.push(req.user.id); }
    if (q.q) { where.push('(p.code LIKE ? OR p.name LIKE ? OR p.location LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`SELECT p.* FROM ipm_projects p WHERE ${where.join(' AND ')} ORDER BY p.code`, ...params);
    const dm = svc.decisionsMap(rows.map((p) => p.id));
    const out = rows.map((p) => svc.decorateProject(p, req.user, dm.get(p.id) || []));
    if (svc.canFinance(req.user)) {
      const year = toInt(q.year) || Number(today().slice(0, 4));
      const cap = svc.capitalSummary(year);
      for (const p of out) {
        const rs = cap.filter((x) => x.project_id === p.id);
        const plan = svc.sum(rs, 'plan'); const disb = svc.sum(rs, 'disbursed');
        Object.assign(p, { year_plan: plan, year_disbursed: disb }, svc.lateFlag(year, plan, disb));
      }
    }
    res.json(out);
  });

  r.post('/projects', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Chỉ Phòng Quản lý công trình xây dựng (quyền ipm.manage) được thêm dự án');
    const data = cleanProject(validate(req.body, projectSchema));
    if (codeTaken(data.code)) throw conflict(`Mã dự án ${data.code} đã tồn tại`);
    const t = now();
    const id = db.insert('ipm_projects', {
      investor: 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới', phase: 'prepare', status: 'active', funding_sources: '[]',
      ...data, created_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'ipm.project.create', 'ipm_project', id, `Thêm dự án ${data.code}: ${data.name}`);
    if (data.officer_id && data.officer_id !== req.user.id) {
      ctx.notify.send([data.officer_id], { type: 'ipm.assigned', title: `Bạn được giao phụ trách dự án ${data.code}: ${data.name}`, link: `/ipm/projects/${id}`, entity: 'ipm_project', entityId: id, actorId: req.user.id });
    }
    res.json({ id });
  }));

  r.get('/projects/:id', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem dự án');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const decs = svc.decisionsOf(p.id);
    const out = svc.decorateProject(p, req.user, decs);
    out.decisions = decs.map((d) => svc.stripValues({ ...d, kind_name: C.DECISION_KINDS[d.kind] || d.kind }, req.user));
    out.counts = {
      legal: db.value("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status <> 'na'", p.id),
      legal_done: db.value("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status = 'done'", p.id),
      legal_overdue: db.value("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status IN ('todo','doing') AND due_date < ?", p.id, today()),
      packages: db.value('SELECT COUNT(*) FROM ipm_packages WHERE project_id = ? AND deleted_at IS NULL', p.id),
      contracts: db.value('SELECT COUNT(*) FROM ipm_contracts WHERE project_id = ? AND deleted_at IS NULL', p.id),
      milestones: db.value('SELECT COUNT(*) FROM ipm_milestones WHERE project_id = ? AND deleted_at IS NULL', p.id),
    };
    if (p.task_project_id) {
      const tp = db.get('SELECT id, name, status FROM task_projects WHERE id = ? AND deleted_at IS NULL', p.task_project_id);
      // Tên, trạng thái dự án bên Công việc chỉ trả khi người xem qua được kiểm quyền per-object của phân hệ Công việc
      // (thực thể 'task_project' = canViewProject — đúng luật của GET /api/tasks/projects/:id). Không xem được → chỉ { id }.
      // Khớp `task_project_out` của bản Rust (ipm/projects.rs).
      const canSee = !!tp && ctx.entities.canView(req.user, 'task_project', tp.id);
      out.task_project = tp ? (canSee ? { id: tp.id, name: tp.name, status: tp.status } : { id: tp.id }) : null;
    }
    if (svc.canFinance(req.user)) {
      const year = toInt(req.query.year) || Number(today().slice(0, 4));
      out.finance = { year, ...svc.monthly(year, { projectId: p.id }), cumulative: svc.disbCumulative(p.id, '9999-12-31') };
      delete out.finance.months;
    }
    if (ctx.gpmbService && typeof ctx.gpmbService.projectStats === 'function') {
      try { out.gpmb = ctx.gpmbService.projectStats(p.id); } catch (e) { out.gpmb = null; }
    }
    // Co quyen PER-OBJECT cua chinh ban ghi nay (thuc the `ipm_project`): giao dien can biet co duoc
    // mo tab "Trao doi & tep" hay khong. Hoi THANG tang kiem quyen dang chan /api/files va
    // /api/comments (khong chep lai luat) -> co luon dung bang quyen that; quan tri `*` khong vuot.
    out.perms = {
      ...svc.permsOf(req.user),
      files: ctx.entities.canView(req.user, 'ipm_project', p.id),
      comment: ctx.entities.canComment(req.user, 'ipm_project', p.id),
      attach: ctx.entities.canAttach(req.user, 'ipm_project', p.id),
    };
    res.json(out);
  });

  r.put('/projects/:id', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền sửa dự án');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const data = cleanProject(validate(req.body, projectSchema, { partial: true }));
    if (data.code && codeTaken(data.code, p.id)) throw conflict(`Mã dự án ${data.code} đã tồn tại`);
    if (data.start_year === undefined && data.end_year && p.start_year && data.end_year < p.start_year) throw badRequest('Năm hoàn thành phải từ năm bắt đầu trở đi');
    db.update('ipm_projects', p.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.project.update', 'ipm_project', p.id, `Cập nhật dự án ${data.code || p.code}`, { fields: Object.keys(data) });
    if (data.officer_id && data.officer_id !== p.officer_id && data.officer_id !== req.user.id) {
      ctx.notify.send([data.officer_id], { type: 'ipm.assigned', title: `Bạn được giao phụ trách dự án ${data.code || p.code}: ${data.name || p.name}`, link: `/ipm/projects/${p.id}`, entity: 'ipm_project', entityId: p.id, actorId: req.user.id });
    }
    res.json({ ok: true });
  }));

  r.delete('/projects/:id', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền xóa dự án');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const used = db.value('SELECT COUNT(*) FROM ipm_contracts WHERE project_id = ? AND deleted_at IS NULL', p.id)
      + db.value('SELECT COUNT(*) FROM ipm_disbursements WHERE project_id = ? AND deleted_at IS NULL', p.id)
      + db.value('SELECT COUNT(*) FROM ipm_capital_plans WHERE project_id = ? AND deleted_at IS NULL', p.id);
    if (used) throw badRequest('Dự án đã có hợp đồng, kế hoạch vốn hoặc giải ngân — không xóa được. Chuyển trạng thái sang “Dừng thực hiện” nếu cần.');
    if (ctx.gpmbService && ctx.gpmbService.countByProject && ctx.gpmbService.countByProject(p.id)) throw badRequest('Dự án đang có hồ sơ bồi thường, GPMB — không xóa được.');
    db.update('ipm_projects', p.id, { deleted_at: now(), updated_at: now() });
    audit.log(req, 'ipm.project.delete', 'ipm_project', p.id, `Xóa dự án ${p.code}`);
    res.json({ ok: true });
  }));

  // ================================================================== QUYẾT ĐỊNH (chủ trương, phê duyệt, điều chỉnh)
  const decisionSchema = {
    kind: { type: 'enum', values: Object.keys(C.DECISION_KINDS), required: true, label: 'Loại quyết định' },
    number: { type: 'string', required: true, max: 100, label: 'Số quyết định' },
    date: { type: 'date', required: true, label: 'Ngày quyết định' },
    authority: { type: 'string', max: 200, label: 'Cơ quan ban hành' },
    total: { ...MONEY, label: 'Tổng mức đầu tư' },
    ...Object.fromEntries(C.COST_FIELDS.map(([k, l]) => [k, { ...MONEY, label: `Chi phí ${l.toLowerCase()}` }])),
    content: { type: 'string', max: 3000, label: 'Nội dung' },
  };
  function cleanDecision(user, data) {
    if (!svc.canValues(user)) { delete data.total; C.COST_FIELDS.forEach(([k]) => delete data[k]); }
    const parts = C.COST_FIELDS.map(([k]) => data[k]).filter((v) => v !== undefined && v !== null);
    if (parts.length && (data.total === undefined || data.total === null)) data.total = parts.reduce((t, v) => t + v, 0);
    return data;
  }
  r.post('/projects/:id/decisions', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật quyết định của dự án');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const data = cleanDecision(req.user, validate(req.body, decisionSchema));
    if (data.kind === 'adjust' && !db.get("SELECT 1 FROM ipm_decisions WHERE project_id = ? AND kind = 'approve' AND deleted_at IS NULL", p.id)) {
      throw badRequest('Cần nhập quyết định phê duyệt dự án trước khi nhập quyết định điều chỉnh');
    }
    const t = now();
    const id = db.insert('ipm_decisions', { ...data, project_id: p.id, created_by: req.user.id, created_at: t, updated_at: t });
    db.update('ipm_projects', p.id, { updated_at: t });
    audit.log(req, 'ipm.decision.create', 'ipm_project', p.id, `${C.DECISION_KINDS[data.kind]} số ${data.number} (dự án ${p.code})`);
    res.json({ id });
  }));
  r.put('/decisions/:did', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền sửa quyết định');
    const d = db.get('SELECT * FROM ipm_decisions WHERE id = ? AND deleted_at IS NULL', idOf(req.params.did, 'quyết định'));
    if (!d) throw notFound('Không tìm thấy quyết định');
    const data = cleanDecision(req.user, validate(req.body, decisionSchema, { partial: true }));
    db.update('ipm_decisions', d.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.decision.update', 'ipm_project', d.project_id, `Sửa quyết định số ${data.number || d.number}`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  r.delete('/decisions/:did', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền xóa quyết định');
    const d = db.get('SELECT * FROM ipm_decisions WHERE id = ? AND deleted_at IS NULL', idOf(req.params.did, 'quyết định'));
    if (!d) throw notFound('Không tìm thấy quyết định');
    db.update('ipm_decisions', d.id, { deleted_at: now() });
    audit.log(req, 'ipm.decision.delete', 'ipm_project', d.project_id, `Xóa quyết định số ${d.number}`);
    res.json({ ok: true });
  }));

  // ================================================================== HỒ SƠ PHÁP LÝ THEO GIAI ĐOẠN
  const legalSchema = {
    phase: { type: 'enum', values: Object.keys(C.PHASES), required: true, label: 'Giai đoạn' },
    name: { type: 'string', required: true, max: 500, label: 'Tên thủ tục, hồ sơ' },
    basis: { type: 'string', max: 500, label: 'Căn cứ' },
    status: { type: 'enum', values: Object.keys(C.LEGAL_STATUS), label: 'Trạng thái' },
    doc_no: { type: 'string', max: 100, label: 'Số văn bản' },
    doc_date: { type: 'date', label: 'Ngày văn bản' },
    issuer: { type: 'string', max: 200, label: 'Cơ quan ban hành' },
    due_date: { type: 'date', label: 'Hạn hoàn thành' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
    sort_order: { type: 'int', min: 0, max: 100000 },
  };
  const PHASE_ORDER = { prepare: 1, execute: 2, close: 3 };
  r.get('/projects/:id/legal', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem hồ sơ pháp lý');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const rows = db.all(`SELECT l.*, (SELECT COUNT(*) FROM files f WHERE f.entity = 'ipm_legal' AND f.entity_id = l.id AND f.deleted_at IS NULL) AS file_count
                         FROM ipm_legal_items l WHERE l.project_id = ? AND l.deleted_at IS NULL ORDER BY l.sort_order, l.id`, p.id);
    const t = today();
    res.json(rows.map((l) => ({ ...l, phase_name: C.PHASES[l.phase], status_name: C.LEGAL_STATUS[l.status] || l.status, overdue: ['todo', 'doing'].includes(l.status) && l.due_date && l.due_date < t }))
      .sort((a, b) => (PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase]) || (a.sort_order - b.sort_order) || (a.id - b.id)));
  });
  r.post('/projects/:id/legal', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật hồ sơ pháp lý');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const data = validate(req.body, legalSchema);
    const t = now();
    const sort = data.sort_order ?? ((db.value('SELECT MAX(sort_order) FROM ipm_legal_items WHERE project_id = ?', p.id) || 0) + 10);
    const id = db.insert('ipm_legal_items', { status: 'todo', ...data, sort_order: sort, project_id: p.id, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'ipm.legal.create', 'ipm_project', p.id, `Thêm hồ sơ pháp lý “${data.name}” (dự án ${p.code})`);
    res.json({ id });
  }));
  /** Nạp danh mục thủ tục mẫu (bỏ qua thủ tục đã có cùng tên). */
  r.post('/projects/:id/legal/template', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật hồ sơ pháp lý');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const phase = C.PHASES[(req.body || {}).phase] ? req.body.phase : null;
    const existing = new Set(db.all('SELECT lower(name) n FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL', p.id).map((x) => x.n));
    const items = svc.cat.get('legal_steps').filter((x) => C.PHASES[x.phase] && (!phase || x.phase === phase) && !existing.has(String(x.name).toLowerCase()));
    const t = now();
    let sort = (db.value('SELECT MAX(sort_order) FROM ipm_legal_items WHERE project_id = ?', p.id) || 0);
    db.tx(() => {
      for (const it of items) {
        sort += 10;
        db.insert('ipm_legal_items', { project_id: p.id, phase: it.phase, name: it.name, basis: it.note || null, status: 'todo', sort_order: sort, created_by: req.user.id, created_at: t, updated_at: t });
      }
    });
    audit.log(req, 'ipm.legal.template', 'ipm_project', p.id, `Nạp ${items.length} thủ tục mẫu (dự án ${p.code})`);
    res.json({ added: items.length });
  }));
  const legalOr404 = (id) => { const l = db.get('SELECT * FROM ipm_legal_items WHERE id = ? AND deleted_at IS NULL', id); if (!l) throw notFound('Không tìm thấy hồ sơ pháp lý'); return l; };
  r.put('/legal/:lid', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật hồ sơ pháp lý');
    const l = legalOr404(idOf(req.params.lid, 'hồ sơ pháp lý'));
    const data = validate(req.body, legalSchema, { partial: true });
    db.update('ipm_legal_items', l.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.legal.update', 'ipm_project', l.project_id, `Cập nhật hồ sơ pháp lý “${data.name || l.name}”${data.status ? `: ${C.LEGAL_STATUS[data.status]}` : ''}`);
    res.json({ ok: true });
  }));
  r.delete('/legal/:lid', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền xóa hồ sơ pháp lý');
    const l = legalOr404(idOf(req.params.lid, 'hồ sơ pháp lý'));
    db.update('ipm_legal_items', l.id, { deleted_at: now() });
    audit.log(req, 'ipm.legal.delete', 'ipm_project', l.project_id, `Xóa hồ sơ pháp lý “${l.name}”`);
    res.json({ ok: true });
  }));

  // ================================================================== TIẾN ĐỘ
  const msSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên mốc' },
    kind: { type: 'enum', values: Object.keys(C.MILESTONE_KINDS), label: 'Loại mốc' },
    planned_date: { type: 'date', label: 'Ngày kế hoạch' },
    actual_date: { type: 'date', label: 'Ngày thực tế' },
    percent: { type: 'number', min: 0, max: 100, label: 'Khối lượng hoàn thành (%)' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
    sort_order: { type: 'int', min: 0, max: 100000 },
  };
  r.get('/projects/:id/progress', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem tiến độ');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const t = today();
    const milestones = db.all('SELECT * FROM ipm_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY COALESCE(planned_date, actual_date, \'9999\'), sort_order, id', p.id)
      .map((m) => {
        const late = m.planned_date && (m.actual_date ? m.actual_date > m.planned_date : m.planned_date < t);
        const delay = m.planned_date ? Math.round(((m.actual_date ? Date.parse(m.actual_date) : Date.parse(t)) - Date.parse(m.planned_date)) / 86400000) : null;
        return { ...m, kind_name: C.MILESTONE_KINDS[m.kind] || m.kind, late: !!late, delay_days: late ? delay : 0 };
      });
    const log = db.all(`SELECT g.*, u.full_name AS user_name FROM ipm_progress_log g LEFT JOIN users u ON u.id = g.created_by
                        WHERE g.project_id = ? ORDER BY g.log_date DESC, g.id DESC LIMIT 100`, p.id);
    res.json({ progress_pct: p.progress_pct, progress_date: p.progress_date, milestones, log });
  });
  r.post('/projects/:id/milestones', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật tiến độ');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const data = validate(req.body, msSchema);
    const t = now();
    const id = db.insert('ipm_milestones', { kind: 'other', ...data, project_id: p.id, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'ipm.milestone.create', 'ipm_project', p.id, `Thêm mốc tiến độ “${data.name}” (dự án ${p.code})`);
    res.json({ id });
  }));
  const msOr404 = (id) => { const m = db.get('SELECT * FROM ipm_milestones WHERE id = ? AND deleted_at IS NULL', id); if (!m) throw notFound('Không tìm thấy mốc tiến độ'); return m; };
  r.put('/milestones/:mid', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật tiến độ');
    const m = msOr404(idOf(req.params.mid, 'mốc tiến độ'));
    const data = validate(req.body, msSchema, { partial: true });
    const patch = { ...data, updated_at: now() };
    if (data.planned_date !== undefined && data.planned_date !== m.planned_date) patch.reminded_at = null;
    db.update('ipm_milestones', m.id, patch);
    audit.log(req, 'ipm.milestone.update', 'ipm_project', m.project_id, `Cập nhật mốc tiến độ “${data.name || m.name}”`);
    res.json({ ok: true });
  }));
  r.delete('/milestones/:mid', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền xóa mốc tiến độ');
    const m = msOr404(idOf(req.params.mid, 'mốc tiến độ'));
    db.update('ipm_milestones', m.id, { deleted_at: now() });
    audit.log(req, 'ipm.milestone.delete', 'ipm_project', m.project_id, `Xóa mốc tiến độ “${m.name}”`);
    res.json({ ok: true });
  }));
  /** Cập nhật % khối lượng hoàn thành của dự án (ghi nhật ký tiến độ). */
  r.post('/projects/:id/progress', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật tiến độ');
    const p = projectOr404(idOf(req.params.id, 'dự án'));
    const data = validate(req.body, {
      log_date: { type: 'date', required: true, label: 'Ngày cập nhật' },
      percent: { type: 'number', required: true, min: 0, max: 100, label: 'Khối lượng hoàn thành (%)' },
      note: { type: 'string', max: 2000, label: 'Ghi chú' },
    });
    if (data.log_date > today()) throw badRequest('Ngày cập nhật không được sau ngày hôm nay');
    db.tx(() => {
      db.insert('ipm_progress_log', { project_id: p.id, ...data, created_by: req.user.id, created_at: now() });
      const latest = db.get('SELECT log_date, percent FROM ipm_progress_log WHERE project_id = ? ORDER BY log_date DESC, id DESC LIMIT 1', p.id);
      db.update('ipm_projects', p.id, { progress_pct: latest.percent, progress_date: latest.log_date, updated_at: now() });
    });
    audit.log(req, 'ipm.progress', 'ipm_project', p.id, `Cập nhật khối lượng hoàn thành ${data.percent}% (dự án ${p.code})`);
    res.json({ ok: true });
  }));
}

module.exports = { projectRoutes };
