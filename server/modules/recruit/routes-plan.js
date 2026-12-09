'use strict';
/**
 * API TUYỂN DỤNG (phần 1): thông tin chung (meta), cấu hình, danh mục lý do loại, kế hoạch tuyển dụng năm,
 * đề nghị tuyển dụng của phòng, báo cáo, thời hạn lưu dữ liệu ứng viên (ẩn danh).
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');

function buildPlanRoutes(r, ctx, svc) {
  const { db, audit, notify, rbac, settings } = ctx;
  const T = () => now();
  const METHOD_KEYS = Object.keys(svc.METHODS);

  const needView = (req) => { if (!svc.canView(req.user)) throw forbidden('Bạn không có quyền xem thông tin tuyển dụng'); };
  const needAdmin = (req) => { if (!svc.canAdmin(req.user)) throw forbidden('Chỉ người có quyền quản lý tuyển dụng được thực hiện'); };
  const needManage = (req) => { if (!svc.hasManage(req.user)) throw forbidden('Chỉ người có quyền quản lý tuyển dụng được thực hiện'); };
  const yearOf = (v) => { const y = toInt(v); return y && y >= 2000 && y <= 2100 ? y : null; };

  // ------------------------------------------------------------------ META
  r.get('/meta', ah(async (req, res) => {
    const u = req.user;
    const reqDepts = svc.requestDeptIds(u);
    res.json({
      perms: {
        view: svc.canView(u), admin: svc.canAdmin(u), manage: svc.hasManage(u), leader: svc.isLeader(u) || rbac.isAdmin(u),
        accounts: rbac.can(u, 'admin.users.manage'), request: reqDepts.length > 0 || svc.canAdmin(u),
      },
      council_campaign_ids: svc.councilCampaignIds(u.id),
      request_dept_ids: svc.canAdmin(u) ? null : reqDepts,
      methods: svc.METHODS, plan_status: svc.PLAN_STATUS, req_status: svc.REQ_STATUS, campaign_status: svc.CAMPAIGN_STATUS,
      council_roles: svc.COUNCIL_ROLES, round_kinds: svc.ROUND_KINDS, scoring: svc.SCORING, results: svc.RESULT,
      priorities: svc.priorities(), cfg: svc.cfg(), legal_basis: svc.LEGAL_BASIS,
      reasons: db.all('SELECT id, name FROM rc_reject_reasons WHERE deleted_at IS NULL AND active = 1 ORDER BY sort_order, id'),
      positions: await svc.hrmPositions(), position_suggestions: svc.positionSuggestions(),
      mail_configured: !!(ctx.mail && ctx.mail.isConfigured()), template_vars: svc.TEMPLATE_VARS,
      has_onboarding: !!ctx.onboardingService, has_hrm: svc.tableExists('hrm_profiles'),
      today: today(),
    });
  }));
  r.get('/counts', (req, res) => {
    const u = req.user;
    const pendingSheets = svc.pendingSheets(u.id, 1000).length;
    const canDecide = svc.isLeader(u) || svc.canAdmin(u);
    res.json({
      sheets: pendingSheets,
      requests: canDecide ? db.value(`SELECT COUNT(*) FROM rc_requests WHERE deleted_at IS NULL AND status = 'pending'`) : 0,
      plans: svc.isLeader(u) || rbac.isAdmin(u) ? db.value(`SELECT COUNT(*) FROM rc_plans WHERE deleted_at IS NULL AND status = 'submitted'`) : 0,
    });
  });

  // ------------------------------------------------------------------ CẤU HÌNH
  r.get('/settings', (req, res) => {
    needAdmin(req);
    res.json({ cfg: svc.cfg(), priorities: svc.priorities(), templates: svc.templates(), defaults: { cfg: svc.DEFAULT_CFG, priorities: svc.DEFAULT_PRIORITIES, templates: svc.DEFAULT_TEMPLATES }, vars: svc.TEMPLATE_VARS, legal_basis: svc.LEGAL_BASIS });
  });
  r.put('/settings', ah(async (req, res) => {
    needAdmin(req);
    const b = req.body || {};
    const changed = [];
    if (b.cfg) {
      const c = validate(b.cfg, {
        pass_score: { type: 'number', min: 0, max: 100, label: 'Điểm tối thiểu vòng cuối' },
        round1_pass_percent: { type: 'number', min: 0, max: 100, label: 'Tỷ lệ đạt vòng 1' },
        priority_for_hdld: { type: 'bool' },
        apply_min_days: { type: 'int', min: 0, max: 365, label: 'Thời hạn nhận hồ sơ tối thiểu' },
        complete_days: { type: 'int', min: 1, max: 365, label: 'Thời hạn hoàn thiện hồ sơ' },
        retention_months: { type: 'int', min: 1, max: 120, label: 'Thời hạn lưu dữ liệu ứng viên' },
        contact_phone: { type: 'string', max: 40, label: 'Điện thoại liên hệ' },
        notes: { type: 'string', max: 2000 },
      }, { partial: true });
      if (c.priority_for_hdld !== undefined) c.priority_for_hdld = !!c.priority_for_hdld;
      settings.set('recruit.config', { ...svc.cfg(), ...c }, req.user.id);
      changed.push('ngưỡng, thời hạn');
    }
    if (b.priorities !== undefined) {
      if (!Array.isArray(b.priorities)) throw badRequest('Danh sách đối tượng ưu tiên không hợp lệ');
      const codes = new Set();
      const list = b.priorities.map((p) => {
        const v = validate(p, { code: { type: 'string', required: true, max: 20, label: 'Mã ưu tiên' }, label: { type: 'string', required: true, max: 1000, label: 'Đối tượng' }, points: { type: 'number', required: true, min: 0, max: 20, label: 'Điểm cộng' } });
        if (codes.has(v.code)) throw badRequest(`Mã ưu tiên ${v.code} bị trùng`);
        codes.add(v.code);
        return v;
      });
      settings.set('recruit.priorities', list, req.user.id);
      changed.push('đối tượng ưu tiên');
    }
    if (b.templates) {
      const cur = svc.templates();
      for (const k of Object.keys(svc.DEFAULT_TEMPLATES)) {
        if (!b.templates[k]) continue;
        cur[k] = validate(b.templates[k], { subject: { type: 'string', required: true, max: 250, label: 'Tiêu đề thư' }, body: { type: 'string', required: true, max: 5000, label: 'Nội dung thư', trim: false } });
      }
      settings.set('recruit.templates', cur, req.user.id);
      changed.push('mẫu thư');
    }
    audit.log(req, 'recruit.settings', 'recruit', null, `Cập nhật cấu hình tuyển dụng: ${changed.join(', ') || 'không thay đổi'}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ DANH MỤC LÝ DO LOẠI
  r.get('/reasons', (req, res) => {
    res.json(db.all('SELECT * FROM rc_reject_reasons WHERE deleted_at IS NULL ORDER BY sort_order, id'));
  });
  const reasonSchema = { name: { type: 'string', required: true, max: 300, label: 'Lý do' }, active: { type: 'bool' }, sort_order: { type: 'int' } };
  r.post('/reasons', ah(async (req, res) => {
    needAdmin(req);
    const d = validate(req.body, reasonSchema);
    const id = db.insert('rc_reject_reasons', { name: d.name, active: d.active === 0 ? 0 : 1, sort_order: d.sort_order || 0, created_at: T(), updated_at: T() });
    audit.log(req, 'recruit.reason.create', 'rc_reason', id, `Thêm lý do loại: ${d.name}`);
    res.json({ id });
  }));
  r.put('/reasons/:rsid', ah(async (req, res) => {
    needAdmin(req);
    const id = toInt(req.params.rsid);
    const cur = db.get('SELECT * FROM rc_reject_reasons WHERE id = ? AND deleted_at IS NULL', id);
    if (!cur) throw notFound('Không tìm thấy lý do');
    const d = validate(req.body, reasonSchema, { partial: true });
    db.update('rc_reject_reasons', id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.reason.update', 'rc_reason', id, `Sửa lý do loại: ${d.name || cur.name}`);
    res.json({ ok: true });
  }));
  r.delete('/reasons/:rsid', ah(async (req, res) => {
    needAdmin(req);
    const id = toInt(req.params.rsid);
    const cur = db.get('SELECT * FROM rc_reject_reasons WHERE id = ? AND deleted_at IS NULL', id);
    if (!cur) throw notFound('Không tìm thấy lý do');
    db.update('rc_reject_reasons', id, { deleted_at: T() });
    audit.log(req, 'recruit.reason.delete', 'rc_reason', id, `Xóa lý do loại: ${cur.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ KẾ HOẠCH TUYỂN DỤNG NĂM
  const planItems = (pid) => db.all(`SELECT i.*, d.name AS department_name FROM rc_plan_items i LEFT JOIN departments d ON d.id = i.department_id
                                     WHERE i.plan_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.id`, pid);
  r.get('/plans', (req, res) => {
    needView(req);
    const y = yearOf(req.query.year);
    const rows = db.all(`SELECT p.*, u.full_name AS created_by_name, dc.full_name AS decided_by_name,
        (SELECT COUNT(*) FROM rc_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS item_count,
        (SELECT COALESCE(SUM(quantity),0) FROM rc_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS total_quantity
      FROM rc_plans p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users dc ON dc.id = p.decided_by
      WHERE p.deleted_at IS NULL ${y ? 'AND p.year = ?' : ''} ORDER BY p.year DESC, p.id DESC`, ...(y ? [y] : []));
    res.json(rows);
  });
  const planSchema = { year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' }, title: { type: 'string', required: true, max: 300, label: 'Tên kế hoạch' }, note: { type: 'string', max: 5000 } };
  r.post('/plans', ah(async (req, res) => {
    needAdmin(req);
    const d = validate(req.body, planSchema);
    const id = db.insert('rc_plans', { ...d, status: 'draft', created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'recruit.plan.create', 'rc_plan', id, `Lập kế hoạch tuyển dụng: ${d.title}`);
    res.json({ id });
  }));
  const loadPlan = (req) => { needView(req); const p = svc.getPlan(toInt(req.params.id)); if (!p) throw notFound('Không tìm thấy kế hoạch'); return p; };
  r.get('/plans/:id', (req, res) => {
    const p = loadPlan(req);
    const u = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name : null);
    res.json({
      ...p, created_by_name: u(p.created_by), decided_by_name: u(p.decided_by), submitted_by_name: u(p.submitted_by),
      items: planItems(p.id), can_edit: svc.canAdmin(req.user) && ['draft', 'rejected'].includes(p.status),
      can_decide: p.status === 'submitted' && (svc.isLeader(req.user) || rbac.isAdmin(req.user)),
      campaigns: db.all('SELECT id, code, title, status FROM rc_campaigns WHERE plan_id = ? AND deleted_at IS NULL ORDER BY id', p.id),
    });
  });
  const editablePlan = (req) => { needAdmin(req); const p = loadPlan(req); if (!['draft', 'rejected'].includes(p.status)) throw badRequest('Kế hoạch đã trình hoặc đã duyệt, không sửa được'); return p; };
  r.put('/plans/:id', ah(async (req, res) => {
    const p = editablePlan(req);
    const d = validate(req.body, planSchema, { partial: true });
    db.update('rc_plans', p.id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.plan.update', 'rc_plan', p.id, `Sửa kế hoạch tuyển dụng: ${p.title}`);
    res.json({ ok: true });
  }));
  r.delete('/plans/:id', ah(async (req, res) => {
    const p = editablePlan(req);
    db.tx(() => {
      db.update('rc_plans', p.id, { deleted_at: T() });
      db.run('UPDATE rc_requests SET plan_id = NULL, plan_item_id = NULL WHERE plan_id = ?', p.id);
    });
    audit.log(req, 'recruit.plan.delete', 'rc_plan', p.id, `Xóa kế hoạch tuyển dụng: ${p.title}`);
    res.json({ ok: true });
  }));
  const itemSchema = {
    position_ref: { type: 'int', label: 'Vị trí việc làm' }, position_name: { type: 'string', max: 300, label: 'Vị trí việc làm' },
    department_id: { type: 'int', label: 'Phòng' }, quantity: { type: 'int', required: true, min: 1, max: 500, label: 'Số lượng' },
    method: { type: 'enum', values: METHOD_KEYS, required: true, label: 'Hình thức' }, requirements: { type: 'string', max: 3000 },
    expected_time: { type: 'string', max: 100, label: 'Thời gian dự kiến' }, note: { type: 'string', max: 2000 }, sort_order: { type: 'int' },
  };
  async function resolvePosition(d, partial = false) {
    if (d.position_ref) {
      const list = await svc.hrmPositions();
      const p = list && list.find((x) => x.id === d.position_ref);
      if (!p) throw badRequest('Vị trí việc làm không tồn tại trong danh mục');
      if (!d.position_name) d.position_name = p.name;
    }
    if (d.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', d.department_id)) throw badRequest('Phòng không tồn tại');
    if (!partial && !d.position_name) throw badRequest('Vị trí việc làm là bắt buộc');
    if (d.position_name === '') throw badRequest('Vị trí việc làm là bắt buộc');
    return d;
  }
  r.post('/plans/:id/items', ah(async (req, res) => {
    const p = editablePlan(req);
    const d = await resolvePosition(validate(req.body, itemSchema));
    const id = db.insert('rc_plan_items', { ...d, plan_id: p.id, created_at: T(), updated_at: T() });
    audit.log(req, 'recruit.plan.item', 'rc_plan', p.id, `Thêm vị trí ${d.position_name} (${d.quantity}) vào kế hoạch ${p.title}`);
    res.json({ id });
  }));
  r.put('/plans/:id/items/:iid', ah(async (req, res) => {
    const p = editablePlan(req);
    const it = db.get('SELECT * FROM rc_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL', toInt(req.params.iid), p.id);
    if (!it) throw notFound('Không tìm thấy dòng kế hoạch');
    const d = await resolvePosition(validate(req.body, itemSchema, { partial: true }), true);
    db.update('rc_plan_items', it.id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.plan.item', 'rc_plan', p.id, `Sửa vị trí ${it.position_name} trong kế hoạch ${p.title}`);
    res.json({ ok: true });
  }));
  r.delete('/plans/:id/items/:iid', ah(async (req, res) => {
    const p = editablePlan(req);
    const it = db.get('SELECT * FROM rc_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL', toInt(req.params.iid), p.id);
    if (!it) throw notFound('Không tìm thấy dòng kế hoạch');
    db.tx(() => {
      db.update('rc_plan_items', it.id, { deleted_at: T() });
      db.run('UPDATE rc_requests SET plan_id = NULL, plan_item_id = NULL WHERE plan_item_id = ?', it.id);
    });
    audit.log(req, 'recruit.plan.item', 'rc_plan', p.id, `Bỏ vị trí ${it.position_name} khỏi kế hoạch ${p.title}`);
    res.json({ ok: true });
  }));
  r.post('/plans/:id/submit', ah(async (req, res) => {
    const p = editablePlan(req);
    if (!planItems(p.id).length) throw badRequest('Kế hoạch chưa có vị trí tuyển dụng nào');
    db.update('rc_plans', p.id, { status: 'submitted', submitted_at: T(), submitted_by: req.user.id, decision_note: null, updated_at: T() });
    const leaders = [...new Set([rbac.directorId(), ...rbac.usersWithRole('director')].filter(Boolean))];
    notify.send(leaders, { type: 'recruit.plan', title: `Trình duyệt kế hoạch tuyển dụng năm ${p.year}: ${p.title}`, link: `/recruit/plans/${p.id}`, entity: 'rc_plan', entityId: p.id, actorId: req.user.id });
    audit.log(req, 'recruit.plan.submit', 'rc_plan', p.id, `Trình duyệt kế hoạch tuyển dụng ${p.title}`);
    res.json({ ok: true });
  }));
  function decidePlan(approve) {
    return ah(async (req, res) => {
      const p = loadPlan(req);
      if (!(svc.isLeader(req.user) || rbac.isAdmin(req.user))) throw forbidden('Chỉ lãnh đạo Ban được duyệt kế hoạch tuyển dụng');
      if (p.status !== 'submitted') throw badRequest('Kế hoạch không ở trạng thái chờ duyệt');
      const d = validate(req.body, { note: { type: 'string', max: 2000, required: !approve, label: 'Lý do không duyệt' }, decision_no: { type: 'string', max: 100, label: 'Số quyết định' } });
      db.update('rc_plans', p.id, { status: approve ? 'approved' : 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: d.note || null, decision_no: d.decision_no || null, updated_at: T() });
      notify.send([p.created_by, p.submitted_by, ...rbac.usersWithPerm(svc.PERM.manage, { exact: true })], {
        type: 'recruit.plan', title: `${approve ? 'Đã duyệt' : 'Không duyệt'} kế hoạch tuyển dụng: ${p.title}`, body: d.note || null,
        link: `/recruit/plans/${p.id}`, entity: 'rc_plan', entityId: p.id, actorId: req.user.id,
      });
      audit.log(req, approve ? 'recruit.plan.approve' : 'recruit.plan.reject', 'rc_plan', p.id, `${approve ? 'Duyệt' : 'Không duyệt'} kế hoạch tuyển dụng ${p.title}`);
      res.json({ ok: true });
    });
  }
  r.post('/plans/:id/approve', decidePlan(true));
  r.post('/plans/:id/reject', decidePlan(false));
  r.get('/plans/:id/export', (req, res) => {
    const p = loadPlan(req);
    sendCsv(res, `ke-hoach-tuyen-dung-${p.year}.csv`, [
      { label: 'STT', value: (x) => x.stt }, { label: 'Vị trí việc làm', key: 'position_name' }, { label: 'Phòng', key: 'department_name' },
      { label: 'Số lượng', key: 'quantity', type: 'number' }, { label: 'Hình thức', value: (x) => svc.METHODS[x.method] },
      { label: 'Yêu cầu, điều kiện', key: 'requirements' }, { label: 'Thời gian dự kiến', key: 'expected_time' }, { label: 'Ghi chú', key: 'note' },
    ], planItems(p.id).map((x, i) => ({ ...x, stt: i + 1 })));
  });

  // ------------------------------------------------------------------ ĐỀ NGHỊ TUYỂN DỤNG CỦA PHÒNG
  const reqSchema = {
    department_id: { type: 'int', required: true, label: 'Phòng' }, position_ref: { type: 'int' }, position_name: { type: 'string', max: 300, label: 'Vị trí việc làm' },
    quantity: { type: 'int', required: true, min: 1, max: 100, label: 'Số lượng' }, method: { type: 'enum', values: METHOD_KEYS, required: true, label: 'Hình thức đề xuất' },
    reason: { type: 'string', required: true, max: 3000, label: 'Lý do, sự cần thiết' }, requirements: { type: 'string', max: 3000 }, needed_by: { type: 'date', label: 'Thời gian cần' },
  };
  const canDecideReq = (u) => svc.isLeader(u) || svc.canAdmin(u);
  const reqRow = (id) => db.get(`SELECT q.*, d.name AS department_name, u.full_name AS requested_by_name, dc.full_name AS decided_by_name, p.title AS plan_title
      FROM rc_requests q LEFT JOIN departments d ON d.id = q.department_id LEFT JOIN users u ON u.id = q.requested_by
      LEFT JOIN users dc ON dc.id = q.decided_by LEFT JOIN rc_plans p ON p.id = q.plan_id WHERE q.id = ? AND q.deleted_at IS NULL`, id);
  const canSeeReq = (u, q) => q.requested_by === u.id || canDecideReq(u) || svc.canView(u) || svc.requestDeptIds(u).includes(q.department_id);
  r.get('/requests', (req, res) => {
    const u = req.user;
    const where = ['q.deleted_at IS NULL']; const params = [];
    const scope = req.query.scope || 'mine';
    if (scope === 'pending') { if (!canDecideReq(u)) throw forbidden(); where.push(`q.status = 'pending'`); } else if (scope === 'all') {
      if (!(canDecideReq(u) || svc.canView(u))) throw forbidden('Bạn không có quyền xem toàn bộ đề nghị');
    } else {
      const depts = svc.requestDeptIds(u);
      where.push(`(q.requested_by = ? ${depts.length ? `OR q.department_id IN (${depts.map(() => '?').join(',')})` : ''})`); params.push(u.id, ...depts);
    }
    if (svc.REQ_STATUS[req.query.status]) { where.push('q.status = ?'); params.push(req.query.status); }
    const y = yearOf(req.query.year);
    if (y) { where.push(`substr(q.created_at, 1, 4) = ?`); params.push(String(y)); }
    if (req.query.q) { where.push('(q.position_name LIKE ? OR q.reason LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    const rows = db.all(`SELECT q.*, d.name AS department_name, u.full_name AS requested_by_name, dc.full_name AS decided_by_name, p.title AS plan_title
      FROM rc_requests q LEFT JOIN departments d ON d.id = q.department_id LEFT JOIN users u ON u.id = q.requested_by
      LEFT JOIN users dc ON dc.id = q.decided_by LEFT JOIN rc_plans p ON p.id = q.plan_id
      WHERE ${where.join(' AND ')} ORDER BY CASE q.status WHEN 'pending' THEN 0 ELSE 1 END, q.id DESC LIMIT 500`, ...params);
    res.json(rows.map((q) => ({ ...q, can_decide: q.status === 'pending' && canDecideReq(u), can_edit: q.status === 'pending' && (q.requested_by === u.id || svc.canAdmin(u)) })));
  });
  r.post('/requests', ah(async (req, res) => {
    const d = await resolvePosition(validate(req.body, reqSchema));
    const u = req.user;
    if (!svc.canAdmin(u) && !svc.requestDeptIds(u).includes(d.department_id)) throw forbidden('Bạn chỉ lập đề nghị tuyển dụng cho phòng mình phụ trách');
    const id = db.insert('rc_requests', { ...d, status: 'pending', requested_by: u.id, created_by: u.id, created_at: T(), updated_at: T() });
    const deciders = [...new Set([...rbac.usersWithPerm(svc.PERM.manage, { exact: true })])];
    notify.send(deciders, { type: 'recruit.request', title: `Đề nghị tuyển dụng: ${d.position_name} (${d.quantity} người)`, body: `Phòng đề nghị: ${(db.get('SELECT name FROM departments WHERE id = ?', d.department_id) || {}).name || ''}`, link: '/recruit/requests?scope=pending', entity: 'rc_request', entityId: id, actorId: u.id });
    audit.log(req, 'recruit.request.create', 'rc_request', id, `Đề nghị tuyển dụng ${d.position_name} (${d.quantity})`);
    res.json({ id });
  }));
  const loadReq = (req) => { const q = reqRow(toInt(req.params.id)); if (!q || !canSeeReq(req.user, q)) throw notFound('Không tìm thấy đề nghị'); return q; };
  r.get('/requests/:id', (req, res) => res.json(loadReq(req)));
  r.put('/requests/:id', ah(async (req, res) => {
    const q = loadReq(req);
    if (q.status !== 'pending') throw badRequest('Đề nghị đã được xử lý, không sửa được');
    if (q.requested_by !== req.user.id && !svc.canAdmin(req.user)) throw forbidden('Chỉ người lập đề nghị được sửa');
    const d = await resolvePosition(validate(req.body, reqSchema, { partial: true }), true);
    if (d.department_id && !svc.canAdmin(req.user) && !svc.requestDeptIds(req.user).includes(d.department_id)) throw forbidden('Bạn chỉ lập đề nghị cho phòng mình phụ trách');
    db.update('rc_requests', q.id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.request.update', 'rc_request', q.id, `Sửa đề nghị tuyển dụng ${q.position_name}`);
    res.json({ ok: true });
  }));
  r.post('/requests/:id/cancel', ah(async (req, res) => {
    const q = loadReq(req);
    if (q.status !== 'pending') throw badRequest('Chỉ hủy được đề nghị đang chờ duyệt');
    if (q.requested_by !== req.user.id && !svc.canAdmin(req.user)) throw forbidden('Chỉ người lập đề nghị được hủy');
    db.update('rc_requests', q.id, { status: 'cancelled', updated_at: T() });
    audit.log(req, 'recruit.request.cancel', 'rc_request', q.id, `Hủy đề nghị tuyển dụng ${q.position_name}`);
    res.json({ ok: true });
  }));
  function decideReq(approve) {
    return ah(async (req, res) => {
      const q = loadReq(req);
      if (!canDecideReq(req.user)) throw forbidden('Bạn không có quyền duyệt đề nghị tuyển dụng');
      if (q.status !== 'pending') throw badRequest('Đề nghị không ở trạng thái chờ duyệt');
      const d = validate(req.body, { note: { type: 'string', max: 2000, required: !approve, label: 'Lý do không duyệt' }, plan_id: { type: 'int' } });
      let planItemId = null; let planId = null;
      db.tx(() => {
        if (approve && d.plan_id) {
          const p = svc.getPlan(d.plan_id);
          if (!p || !['draft', 'rejected'].includes(p.status)) throw badRequest('Chỉ đưa được vào kế hoạch đang soạn');
          if (!svc.canAdmin(req.user)) throw forbidden('Chỉ người quản lý tuyển dụng đưa đề nghị vào kế hoạch');
          planItemId = db.insert('rc_plan_items', {
            plan_id: p.id, position_ref: q.position_ref, position_name: q.position_name, department_id: q.department_id, quantity: q.quantity,
            method: q.method, requirements: q.requirements, expected_time: q.needed_by ? svc.fmtD(q.needed_by) : null, request_id: q.id, created_at: T(), updated_at: T(),
          });
          planId = p.id;
        }
        db.update('rc_requests', q.id, { status: approve ? 'approved' : 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: d.note || null, plan_id: planId, plan_item_id: planItemId, updated_at: T() });
      });
      notify.send([q.requested_by], { type: 'recruit.request', title: `${approve ? 'Đã duyệt' : 'Không duyệt'} đề nghị tuyển dụng: ${q.position_name}`, body: d.note || null, link: '/recruit/requests', entity: 'rc_request', entityId: q.id, actorId: req.user.id });
      audit.log(req, approve ? 'recruit.request.approve' : 'recruit.request.reject', 'rc_request', q.id, `${approve ? 'Duyệt' : 'Không duyệt'} đề nghị tuyển dụng ${q.position_name}`);
      res.json({ ok: true, plan_item_id: planItemId });
    });
  }
  r.post('/requests/:id/approve', decideReq(true));
  r.post('/requests/:id/reject', decideReq(false));
  r.post('/requests/:id/to-plan', ah(async (req, res) => {
    needAdmin(req);
    const q = loadReq(req);
    if (q.status !== 'approved') throw badRequest('Chỉ đưa đề nghị đã duyệt vào kế hoạch');
    if (q.plan_item_id) throw badRequest('Đề nghị đã có trong kế hoạch');
    const d = validate(req.body, { plan_id: { type: 'int', required: true, label: 'Kế hoạch' } });
    const p = svc.getPlan(d.plan_id);
    if (!p || !['draft', 'rejected'].includes(p.status)) throw badRequest('Chỉ đưa được vào kế hoạch đang soạn');
    const iid = db.tx(() => {
      const id = db.insert('rc_plan_items', {
        plan_id: p.id, position_ref: q.position_ref, position_name: q.position_name, department_id: q.department_id, quantity: q.quantity,
        method: q.method, requirements: q.requirements, expected_time: q.needed_by ? svc.fmtD(q.needed_by) : null, request_id: q.id, created_at: T(), updated_at: T(),
      });
      db.update('rc_requests', q.id, { plan_id: p.id, plan_item_id: id, updated_at: T() });
      return id;
    });
    audit.log(req, 'recruit.request.to_plan', 'rc_request', q.id, `Đưa đề nghị ${q.position_name} vào kế hoạch ${p.title}`);
    res.json({ ok: true, plan_item_id: iid });
  }));

  // ------------------------------------------------------------------ BÁO CÁO (chỉ số liệu tổng hợp, không có dữ liệu cá nhân)
  function reportRows(year) {
    const camps = db.all(`SELECT * FROM rc_campaigns WHERE deleted_at IS NULL ${year ? 'AND year = ?' : ''} ORDER BY year DESC, id DESC`, ...(year ? [year] : []));
    return camps.map((c) => {
      const rs = svc.rounds(c.id);
      const total = db.value('SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL', c.id);
      const quota = db.value('SELECT COALESCE(SUM(quota),0) FROM rc_campaign_positions WHERE campaign_id = ? AND deleted_at IS NULL', c.id);
      const reached = rs.map((r) => ({
        seq: r.seq, name: r.name,
        reached: db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND (round_seq > ? OR (round_seq = ? AND (status = 'active' OR rejected_round = ?)))`, c.id, r.seq, r.seq, r.seq),
        passed: db.value(`SELECT COUNT(*) FROM rc_round_results rr JOIN rc_candidates x ON x.id = rr.candidate_id WHERE x.campaign_id = ? AND x.deleted_at IS NULL AND rr.round_id = ? AND rr.passed = 1`, c.id, r.id),
      }));
      const hired = db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'passed'`, c.id);
      const rejected = db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'rejected'`, c.id);
      const start = c.notice_date || c.apply_from || String(c.created_at || '').slice(0, 10);
      const end = String(c.announced_at || c.finalized_at || '').slice(0, 10);
      const days = start && end ? Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000) : null;
      return {
        id: c.id, code: c.code, title: c.title, year: c.year, method: c.method, method_label: svc.METHODS[c.method], status: c.status, status_label: svc.CAMPAIGN_STATUS[c.status],
        quota, total, rejected, hired, rounds: reached,
        hire_rate: total ? Math.round((hired / total) * 1000) / 10 : null, fill_rate: quota ? Math.round((hired / quota) * 1000) / 10 : null,
        competition: quota ? Math.round((total / quota) * 10) / 10 : null, days, start, end: end || null,
      };
    });
  }
  r.get('/reports', (req, res) => {
    needView(req);
    const year = yearOf(req.query.year);
    const rows = reportRows(year);
    if (req.query.format) {
      const maxRounds = rows.reduce((m, x) => Math.max(m, x.rounds.length), 0);
      const cols = [
        { label: 'Mã đợt', key: 'code' }, { label: 'Đợt tuyển dụng', key: 'title' }, { label: 'Năm', key: 'year', type: 'number' }, { label: 'Hình thức', key: 'method_label' },
        { label: 'Trạng thái', key: 'status_label' }, { label: 'Chỉ tiêu', key: 'quota', type: 'number' }, { label: 'Số hồ sơ', key: 'total', type: 'number' },
      ];
      for (let i = 0; i < maxRounds; i++) {
        cols.push({ label: `Vòng ${i + 1}: số dự`, value: (x) => (x.rounds[i] ? x.rounds[i].reached : ''), type: 'number' });
        cols.push({ label: `Vòng ${i + 1}: số đạt`, value: (x) => (x.rounds[i] ? x.rounds[i].passed : ''), type: 'number' });
      }
      cols.push({ label: 'Bị loại', key: 'rejected', type: 'number' }, { label: 'Trúng tuyển', key: 'hired', type: 'number' },
        { label: 'Tỷ lệ trúng tuyển trên hồ sơ (%)', key: 'hire_rate', type: 'number' }, { label: 'Tỷ lệ hoàn thành chỉ tiêu (%)', key: 'fill_rate', type: 'number' },
        { label: 'Tỷ lệ chọi (hồ sơ/chỉ tiêu)', key: 'competition', type: 'number' }, { label: 'Ngày bắt đầu', key: 'start', type: 'date' },
        { label: 'Ngày có kết quả', key: 'end', type: 'date' }, { label: 'Thời gian tuyển (ngày)', key: 'days', type: 'number' });
      return sendCsv(res, `bao-cao-tuyen-dung${year ? `-${year}` : ''}.csv`, cols, rows);
    }
    const done = rows.filter((x) => x.days !== null);
    res.json({
      rows,
      totals: {
        campaigns: rows.length, quota: rows.reduce((s, x) => s + x.quota, 0), total: rows.reduce((s, x) => s + x.total, 0), hired: rows.reduce((s, x) => s + x.hired, 0),
        avg_days: done.length ? Math.round(done.reduce((s, x) => s + x.days, 0) / done.length) : null,
      },
    });
  });

  // ------------------------------------------------------------------ THỜI HẠN LƯU DỮ LIỆU ỨNG VIÊN
  r.get('/retention', (req, res) => {
    needManage(req);
    const due = svc.retentionDue();
    res.json({ months: svc.cfg().retention_months, due: due.length, anonymized: db.value('SELECT COUNT(*) FROM rc_candidates WHERE anonymized_at IS NOT NULL') });
  });
  r.post('/retention/run', ah(async (req, res) => {
    needManage(req);
    const n = svc.anonymize(svc.retentionDue().map((x) => x.id), req.user.id);
    audit.log(req, 'recruit.anonymize', 'rc_candidate', null, `Ẩn danh ${n} hồ sơ ứng viên hết thời hạn lưu (chạy thủ công)`);
    res.json({ anonymized: n });
  }));
}

module.exports = { buildPlanRoutes };
