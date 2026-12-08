'use strict';
/**
 * API module HỘI NHẬP – NGHỈ VIỆC (mount tại /api/onboarding):
 *  meta; mẫu quy trình và đầu mục (onboarding.manage); xem trước; khởi tạo quy trình cho nhân sự (giao công việc
 *  cho từng người phụ trách); xem/theo dõi tiến độ; thêm đầu mục, giao lại, hoàn thành/bỏ qua đầu mục không có
 *  công việc đang mở; hủy quy trình.
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');
const { PERM, KINDS, OWNER_TYPES, ITEM_STATUS, PROC_STATUS, ITEM_KINDS, SELF_KINDS, OPEN_ITEM, DEFAULT_FORM_FIELDS } = require('./service');
const parseArr = (s) => { if (!s) return []; try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };

function buildRoutes(r, ctx, svc) {
  const { db, audit, notify, auth } = ctx;
  const T = () => now();
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const intParam = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };
  const manageOnly = auth.requirePerm(PERM.manage);

  r.get('/meta', (req, res) => {
    const h = ctx.hrmService;
    res.json({
      kinds: KINDS, owner_types: OWNER_TYPES, item_status: ITEM_STATUS, proc_status: PROC_STATUS, item_kinds: ITEM_KINDS,
      roles: svc.roles(), perms: { manage: svc.canManage(req.user) }, has_tasks: !!ctx.tasksService, has_hrm: !!(h && typeof h.createChangeRequest === 'function'),
      profile_fields: h && Array.isArray(h.FIELDS) ? [...Object.entries(h.USER_FIELDS || {}).map(([key, f]) => ({ key, label: f.label, group: 'Thông tin chung' })),
        ...h.FIELDS.filter((f) => ['personal', 'sensitive', 'qualification'].includes(f.group)).map((f) => ({ key: f.key, label: f.label, group: f.group }))] : [],
      default_form_fields: DEFAULT_FORM_FIELDS,
    });
  });

  // ------------------------------------------------------------------ MẪU QUY TRÌNH
  r.get('/templates', (req, res) => {
    const all = req.query.all === '1' && svc.canManage(req.user);
    const where = ['t.deleted_at IS NULL']; const params = [];
    if (!all) where.push('t.active = 1');
    if (KINDS[req.query.kind]) { where.push('t.kind = ?'); params.push(req.query.kind); }
    res.json(db.all(`SELECT t.*, (SELECT COUNT(*) FROM ob_template_items i WHERE i.template_id = t.id AND i.deleted_at IS NULL) AS item_count,
                       (SELECT COUNT(*) FROM ob_processes p WHERE p.template_id = t.id AND p.deleted_at IS NULL) AS used_count
                     FROM ob_templates t WHERE ${where.join(' AND ')} ORDER BY t.kind DESC, t.active DESC, t.id`, ...params));
  });
  const tplSchema = {
    kind: { type: 'enum', values: Object.keys(KINDS), required: true, label: 'Loại quy trình' },
    name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' },
    description: { type: 'string', max: 3000, label: 'Mô tả' },
    active: { type: 'bool' },
  };
  r.post('/templates', manageOnly, ah(async (req, res) => {
    const data = validate(req.body, tplSchema);
    const id = db.insert('ob_templates', { ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'onboarding.template.create', 'ob_template', id, `Tạo mẫu quy trình: ${data.name}`);
    res.json({ id });
  }));
  const loadTpl = (req) => {
    const t = svc.getTemplate(intParam(req.params.tid, 'mẫu quy trình'));
    if (!t) throw notFound('Không tìm thấy mẫu quy trình');
    return t;
  };
  r.get('/templates/:tid', (req, res) => {
    const t = loadTpl(req);
    if (!t.active && !svc.canManage(req.user)) throw notFound('Không tìm thấy mẫu quy trình');
    res.json({ ...t, items: svc.templateItems(t.id).map((i) => ({ ...i, form_fields: parseArr(i.form_fields), owner_role_name: i.owner_role ? svc.roleName(i.owner_role) : null, doc_count: db.value(`SELECT COUNT(*) FROM files WHERE entity = 'ob_template_item' AND entity_id = ? AND deleted_at IS NULL`, i.id) })) });
  });
  r.put('/templates/:tid', manageOnly, ah(async (req, res) => {
    const t = loadTpl(req);
    const data = validate(req.body, tplSchema, { partial: true });
    db.update('ob_templates', t.id, { ...data, updated_at: T() });
    audit.log(req, 'onboarding.template.update', 'ob_template', t.id, `Cập nhật mẫu quy trình: ${t.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/templates/:tid', manageOnly, ah(async (req, res) => {
    const t = loadTpl(req);
    db.update('ob_templates', t.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'onboarding.template.delete', 'ob_template', t.id, `Xóa mẫu quy trình: ${t.name}`);
    res.json({ ok: true });
  }));
  r.post('/templates/:tid/copy', manageOnly, ah(async (req, res) => {
    const t = loadTpl(req);
    const id = db.tx(() => {
      const nid = db.insert('ob_templates', { kind: t.kind, name: `${t.name} (bản sao)`.slice(0, 200), description: t.description, active: 0, created_by: req.user.id, created_at: T(), updated_at: T() });
      for (const i of svc.templateItems(t.id)) {
        db.insert('ob_template_items', {
          template_id: nid, sort_order: i.sort_order, title: i.title, description: i.description, owner_type: i.owner_type, owner_role: i.owner_role,
          owner_user_id: i.owner_user_id, due_days: i.due_days, require_approval: i.require_approval, item_kind: i.item_kind || 'task', doc_url: i.doc_url || null,
          form_fields: i.form_fields || null, created_at: T(), updated_at: T(),
        });
      }
      return nid;
    });
    audit.log(req, 'onboarding.template.copy', 'ob_template', id, `Sao chép mẫu quy trình: ${t.name}`);
    res.json({ id });
  }));

  const itemSchema = {
    title: { type: 'string', required: true, max: 400, label: 'Nội dung đầu mục' },
    description: { type: 'string', max: 3000, label: 'Hướng dẫn' },
    owner_type: { type: 'enum', values: Object.keys(OWNER_TYPES), required: true, label: 'Người phụ trách' },
    owner_role: { type: 'string', max: 40, label: 'Vai trò' },
    owner_user_id: { type: 'int', label: 'Người phụ trách cụ thể' },
    due_days: { type: 'int', min: 0, max: 365, label: 'Hạn (số ngày làm việc)' },
    require_approval: { type: 'bool' },
    item_kind: { type: 'enum', values: Object.keys(ITEM_KINDS), label: 'Loại đầu mục' },
    doc_url: { type: 'string', max: 500, label: 'Đường dẫn tài liệu' },
    form_fields: { type: 'array', label: 'Trường cần khai báo' },
  };
  /** Chuẩn hóa loại đầu mục: đầu mục tự thực hiện luôn do chính nhân sự phụ trách; biểu mẫu cần danh sách trường hợp lệ. */
  function normKind(d, prev = {}) {
    const kind = d.item_kind || prev.item_kind || 'task';
    if (SELF_KINDS.includes(kind)) { d.owner_type = 'employee'; d.owner_role = null; d.owner_user_id = null; }
    if (d.doc_url && !/^(https?:\/\/|\/)/i.test(d.doc_url)) throw badRequest('Đường dẫn tài liệu phải bắt đầu bằng http(s):// hoặc / (trang trong hệ thống)');
    if (d.form_fields !== undefined) {
      const h = ctx.hrmService;
      const allowed = new Set(h && h.FIELDS ? [...h.FIELDS.map((f) => f.key), ...Object.keys(h.USER_FIELDS || {})] : DEFAULT_FORM_FIELDS);
      const list = [...new Set((d.form_fields || []).map(String))].filter((k) => allowed.has(k));
      d.form_fields = list.length ? JSON.stringify(list) : null;
    }
    if (kind === 'form' && !d.form_fields && !prev.form_fields) d.form_fields = JSON.stringify(DEFAULT_FORM_FIELDS);
    if (kind !== 'form' && d.item_kind) d.form_fields = null;
  }
  function checkOwner(d) {
    if (d.owner_type === 'role') {
      if (!d.owner_role || !db.get('SELECT 1 FROM roles WHERE code = ?', d.owner_role)) throw badRequest('Cần chọn vai trò phụ trách');
      d.owner_user_id = null;
    } else if (d.owner_type === 'user') {
      if (!svc.isActiveUser(d.owner_user_id)) throw badRequest('Cần chọn người phụ trách đang làm việc');
      d.owner_role = null;
    } else { d.owner_role = null; d.owner_user_id = null; }
  }
  r.post('/templates/:tid/items', manageOnly, ah(async (req, res) => {
    const t = loadTpl(req);
    const data = validate(req.body, itemSchema);
    normKind(data);
    checkOwner(data);
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM ob_template_items WHERE template_id = ? AND deleted_at IS NULL', t.id);
    const id = db.insert('ob_template_items', { ...data, due_days: data.due_days || 0, require_approval: data.require_approval ? 1 : 0, template_id: t.id, sort_order: max + 1, created_at: T(), updated_at: T() });
    audit.log(req, 'onboarding.template.item', 'ob_template', t.id, `Thêm đầu mục mẫu: ${data.title}`);
    res.json({ id });
  }));
  const loadTplItem = (req) => {
    const i = db.get('SELECT * FROM ob_template_items WHERE id = ? AND deleted_at IS NULL', intParam(req.params.iid, 'đầu mục'));
    if (!i || !svc.getTemplate(i.template_id)) throw notFound('Không tìm thấy đầu mục');
    return i;
  };
  r.put('/template-items/:iid', manageOnly, ah(async (req, res) => {
    const i = loadTplItem(req);
    const data = validate(req.body, itemSchema, { partial: true });
    normKind(data, i);
    const merged = { ...i, ...data };
    checkOwner(merged);
    db.update('ob_template_items', i.id, { ...data, owner_type: merged.owner_type, owner_role: merged.owner_role, owner_user_id: merged.owner_user_id, updated_at: T() });
    audit.log(req, 'onboarding.template.item', 'ob_template', i.template_id, `Sửa đầu mục mẫu: ${merged.title}`, data);
    res.json({ ok: true });
  }));
  r.delete('/template-items/:iid', manageOnly, ah(async (req, res) => {
    const i = loadTplItem(req);
    db.update('ob_template_items', i.id, { deleted_at: T() });
    audit.log(req, 'onboarding.template.item', 'ob_template', i.template_id, `Xóa đầu mục mẫu: ${i.title}`);
    res.json({ ok: true });
  }));
  r.post('/templates/:tid/reorder', manageOnly, ah(async (req, res) => {
    const t = loadTpl(req);
    const { ids } = validate(req.body, { ids: { type: 'array', of: 'int', required: true, label: 'Thứ tự' } });
    db.tx(() => ids.forEach((id, idx) => db.run('UPDATE ob_template_items SET sort_order = ? WHERE id = ? AND template_id = ?', idx + 1, id, t.id)));
    res.json({ ok: true });
  }));

  /** Xem trước đầu mục sẽ tạo cho nhân sự (người phụ trách, hạn). */
  r.get('/templates/:tid/preview', manageOnly, (req, res) => {
    const t = loadTpl(req);
    const emp = svc.userRow(toInt(req.query.employee_id));
    if (!emp) throw badRequest('Cần chọn nhân sự');
    const start = String(req.query.start_date || today()).slice(0, 10);
    svc.checkStart(start);
    res.json({ employee: emp, start_date: start, manager_id: ctx.rbac.directManagerOf(emp.id), items: svc.preview(t, emp.id, start) });
  });

  // ------------------------------------------------------------------ QUY TRÌNH
  function listQuery(user, q) {
    const where = ['p.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user);
    where.push(vis.where); params.push(...vis.params);
    const uid = user.id;
    switch (q.scope) {
      case 'mine': where.push(`EXISTS (SELECT 1 FROM ob_items x WHERE x.process_id = p.id AND x.owner_id = ? AND x.status IN ('open','pending'))`); params.push(uid); break;
      case 'me': where.push('p.employee_id = ?'); params.push(uid); break;
      case 'team': where.push('(p.manager_id = ? OR EXISTS (SELECT 1 FROM users eu WHERE eu.id = p.employee_id AND eu.manager_id = ?))'); params.push(uid, uid); break;
      default: break;
    }
    if (KINDS[q.kind]) { where.push('p.kind = ?'); params.push(q.kind); }
    if (PROC_STATUS[q.status]) { where.push('p.status = ?'); params.push(q.status); }
    if (q.q) { where.push('(e.full_name LIKE ? OR p.template_name LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`); }
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT p.*, e.full_name AS employee_name, e.avatar_color AS employee_color, d.name AS department_name,
      m.full_name AS manager_name, c.full_name AS created_by_name,
      (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id) AS item_total,
      (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status = 'done') AS item_done,
      (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status = 'skipped') AS item_skipped,
      (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status IN ('open','pending') AND i.due_date < ?) AS item_overdue
    FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = p.department_id
    LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN users c ON c.id = p.created_by WHERE ${where}`;
  const pct = (p) => { const base = p.item_total - p.item_skipped; return base > 0 ? Math.round((p.item_done / base) * 100) : (p.item_total ? 100 : 0); };

  r.get('/processes', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, p.start_date DESC, p.id DESC LIMIT 500`, today(), ...params)
      .map((p) => ({ ...p, pct: pct(p) }));
    if (req.query.format === 'csv') {
      return sendCsv(res, 'hoi-nhap-nghi-viec.csv', [
        { label: 'Mã', key: 'id' }, { label: 'Loại', value: (p) => KINDS[p.kind] }, { label: 'Nhân sự', key: 'employee_name' }, { label: 'Phòng', key: 'department_name' },
        { label: 'Mẫu quy trình', key: 'template_name' }, { label: 'Ngày bắt đầu', key: 'start_date' }, { label: 'Hạn dự kiến', key: 'end_date' },
        { label: 'Số đầu mục', key: 'item_total' }, { label: 'Hoàn thành', key: 'item_done' }, { label: 'Bỏ qua', key: 'item_skipped' },
        { label: 'Quá hạn', key: 'item_overdue' }, { label: 'Tiến độ (%)', key: 'pct' }, { label: 'Trạng thái', value: (p) => PROC_STATUS[p.status] },
        { label: 'Ngày hoàn thành', key: 'completed_at' }, { label: 'Hết thử việc', key: 'probation_end' },
      ], rows);
    }
    res.json(rows);
  });
  r.get('/counts', (req, res) => {
    const c = (scope) => { const { where, params } = listQuery(req.user, { scope, status: 'active' }); return db.value(`SELECT COUNT(*) FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id WHERE ${where}`, ...params); };
    res.json({ all: c(''), mine: c('mine'), me: c('me'), team: c('team') });
  });

  const procSchema = {
    template_id: { type: 'int', required: true, label: 'Mẫu quy trình' },
    employee_id: { type: 'int', required: true, label: 'Nhân sự' },
    start_date: { type: 'date', required: true, label: 'Ngày bắt đầu' },
    note: { type: 'string', max: 3000, label: 'Ghi chú' },
    owners: { type: 'json', label: 'Người phụ trách' },
    probation_end: { type: 'date', label: 'Ngày hết thử việc' },
  };
  r.post('/processes', manageOnly, ah(async (req, res) => {
    const data = validate(req.body, procSchema);
    const out = svc.start(req.user, data);
    res.json(out);
  }));

  const loadProcess = (req) => {
    const p = svc.getProcess(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy quy trình');
    if (!svc.canView(req.user, p)) throw forbidden('Bạn không có quyền xem quy trình này');
    return p;
  };

  r.get('/processes/:id', (req, res) => {
    let p = loadProcess(req);
    svc.reconcile(p.id);
    p = svc.getProcess(p.id);
    const out = db.get(LIST_SQL('p.id = ?'), today(), p.id);
    out.pct = pct(out);
    out.progress = svc.progress(p.id);
    const canManage = svc.canManageProcess(req.user, p);
    out.items = svc.processItems(p.id).map((i) => {
      const activeTask = !!(i.task_id && !i.task_deleted_at && ['todo', 'doing', 'review'].includes(i.task_status));
      const isOwner = i.owner_id === req.user.id;
      const isOpen = OPEN_ITEM.includes(i.status);
      const self = SELF_KINDS.includes(i.item_kind);
      const isEmp = p.employee_id === req.user.id;
      const cr = i.change_request_id ? db.get('SELECT id, status, review_note, created_at FROM hrm_change_requests WHERE id = ?', i.change_request_id) : null;
      return {
        ...i, form_fields: parseArr(i.form_fields), active_task: activeTask, overdue: isOpen && i.due_date < today(),
        docs: i.item_kind === 'read_ack' && i.template_item_id ? ctx.files.listFor('ob_template_item', i.template_item_id) : [],
        change_request: cr,
        can: {
          done: isOpen && !activeTask && p.status === 'active' && (canManage || (isOwner && !self)),
          skip: isOpen && !activeTask && p.status === 'active' && canManage,
          reopen: !isOpen && !activeTask && p.status !== 'cancelled' && canManage && !(i.task_id && i.task_status === 'done' && !i.task_deleted_at),
          assign: isOpen && !activeTask && p.status === 'active' && canManage && !self,
          note: isOwner || canManage,
          start: self && isEmp && i.status === 'pending' && p.status === 'active',
          ack: i.item_kind === 'read_ack' && isEmp && isOpen && p.status === 'active',
          form: i.item_kind === 'form' && isEmp && isOpen && p.status === 'active' && !(cr && cr.status === 'pending'),
        },
      };
    });
    out.employee = svc.userRow(p.employee_id);
    out.history = db.all(`SELECT h.*, u.full_name AS user_name FROM ob_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.process_id = ? ORDER BY h.id DESC LIMIT 200`, p.id);
    out.can = { manage: canManage && p.status !== 'cancelled', cancel: canManage && p.status === 'active', attach: canManage || p.employee_id === req.user.id };
    out.waiting = p.status === 'active' && p.start_date > today();
    out.has_tasks = !!ctx.tasksService;
    res.json(out);
  });

  r.put('/processes/:id', ah(async (req, res) => {
    const p = loadProcess(req);
    if (!svc.canManageProcess(req.user, p)) throw forbidden('Chỉ người quản lý quy trình được sửa');
    const data = validate(req.body, { note: { type: 'string', max: 3000, label: 'Ghi chú' }, probation_end: { type: 'date', label: 'Ngày hết thử việc' } }, { partial: true });
    if (data.probation_end && data.probation_end < p.start_date) throw badRequest('Ngày hết thử việc phải sau ngày bắt đầu');
    db.update('ob_processes', p.id, { ...data, updated_at: T() });
    svc.hist(p.id, req.user.id, 'update', [data.note !== undefined ? 'cập nhật ghi chú quy trình' : null, data.probation_end !== undefined ? `đặt ngày hết thử việc ${svc.fmtD(data.probation_end) || '(bỏ trống)'}` : null].filter(Boolean).join(', ') || 'cập nhật quy trình');
    audit.log(req, 'onboarding.process.update', 'ob_process', p.id, `Cập nhật quy trình #${p.id}`, data);
    res.json({ ok: true });
  }));

  r.post('/processes/:id/cancel', ah(async (req, res) => {
    const p = loadProcess(req);
    if (!svc.canManageProcess(req.user, p)) throw forbidden('Chỉ người quản lý quy trình được hủy');
    if (p.status !== 'active') throw badRequest('Quy trình không còn đang thực hiện');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } });
    db.update('ob_processes', p.id, { status: 'cancelled', cancelled_at: T(), cancelled_by: req.user.id, cancel_reason: reason, updated_at: T() });
    svc.hist(p.id, req.user.id, 'cancel', `hủy quy trình: ${reason}`);
    const openIds = db.all(`SELECT task_id FROM ob_items WHERE process_id = ? AND status IN ('open','pending') AND task_id IS NOT NULL`, p.id).map((x) => x.task_id);
    let cancelledTasks = 0;
    if (ctx.tasksService && typeof ctx.tasksService.cancel === 'function') {
      for (const tid of openIds) if (ctx.tasksService.cancel(req.user, tid, `Hủy quy trình hội nhập – nghỉ việc #${p.id}: ${reason}`)) cancelledTasks += 1;
    }
    const openTasks = openIds.length - cancelledTasks;
    notify.send(svc.watchers(p.id), {
      type: 'onboarding.cancel', title: `Đã hủy quy trình ${KINDS[p.kind].toLowerCase()}: ${svc.nameOf(p.employee_id)}`, body: reason,
      link: `/onboarding/${p.id}`, entity: 'ob_process', entityId: p.id, actorId: req.user.id,
    });
    audit.log(req, 'onboarding.process.cancel', 'ob_process', p.id, `Hủy quy trình #${p.id}`, { reason });
    res.json({ ok: true, open_tasks: openTasks, cancelled_tasks: cancelledTasks });
  }));

  /** Thêm đầu mục phát sinh vào quy trình đang chạy (giao công việc ngay nếu có người phụ trách). */
  r.post('/processes/:id/items', ah(async (req, res) => {
    const p = loadProcess(req);
    if (!svc.canManageProcess(req.user, p) || p.status !== 'active') throw forbidden('Chỉ người quản lý quy trình đang thực hiện được thêm đầu mục');
    const data = validate(req.body, {
      title: { type: 'string', required: true, max: 400, label: 'Nội dung đầu mục' }, description: { type: 'string', max: 3000 },
      owner_id: { type: 'int', label: 'Người phụ trách' }, due_date: { type: 'date', required: true, label: 'Hạn' }, require_approval: { type: 'bool' },
    });
    if (data.owner_id && !svc.isActiveUser(data.owner_id)) throw badRequest('Người phụ trách không hợp lệ');
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM ob_items WHERE process_id = ?', p.id);
    const iid = db.tx(() => {
      const id = db.insert('ob_items', {
        process_id: p.id, sort_order: max + 1, title: data.title, description: data.description || null, owner_type: 'user',
        owner_id: data.owner_id || null, due_date: data.due_date, require_approval: data.require_approval ? 1 : 0, status: 'open',
        note: data.owner_id ? null : 'Chưa xác định người phụ trách', created_at: T(), updated_at: T(),
      });
      const taskId = svc.createTask(req.user, p, svc.getItem(id));
      if (taskId) db.update('ob_items', id, { task_id: taskId });
      if (data.due_date > (p.end_date || '')) db.update('ob_processes', p.id, { end_date: data.due_date, updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.add', `thêm đầu mục “${data.title}”${data.owner_id ? `, giao ${svc.nameOf(data.owner_id)}` : ''}`);
      return id;
    });
    audit.log(req, 'onboarding.item.add', 'ob_process', p.id, `Thêm đầu mục: ${data.title}`);
    res.json({ id: iid });
  }));

  // ------------------------------------------------------------------ ĐẦU MỤC
  const loadItem = (req) => {
    const i = svc.getItem(intParam(req.params.iid, 'đầu mục'));
    if (!i) throw notFound('Không tìm thấy đầu mục');
    const p = svc.getProcess(i.process_id);
    if (!p || !svc.canView(req.user, p)) throw notFound('Không tìm thấy đầu mục');
    return { i, p };
  };
  /** Giao lại / đổi hạn / ghi chú. Đổi người phụ trách chỉ khi không còn công việc đang mở (tạo công việc mới). */
  r.put('/items/:iid', ah(async (req, res) => {
    const { i, p } = loadItem(req);
    const canManage = svc.canManageProcess(req.user, p);
    const data = validate(req.body, { owner_id: { type: 'int', label: 'Người phụ trách' }, due_date: { type: 'date', label: 'Hạn' }, note: { type: 'string', max: 2000, label: 'Ghi chú' } }, { partial: true });
    if (!canManage && (data.owner_id !== undefined || data.due_date !== undefined)) throw forbidden('Chỉ người quản lý quy trình được giao lại hoặc đổi hạn');
    if (!canManage && i.owner_id !== req.user.id) throw forbidden('Chỉ người phụ trách đầu mục được ghi chú');
    const activeTask = svc.hasActiveTask(i);
    // Giao lại: đổi người phụ trách, hoặc chọn người cho đầu mục chưa có công việc (tạo công việc mới)
    const reassign = data.owner_id !== undefined && (data.owner_id !== i.owner_id || (!activeTask && !!data.owner_id));
    if ((reassign || (data.due_date && data.due_date !== i.due_date)) && activeTask) {
      throw badRequest('Đầu mục đang có công việc mở. Đổi người chủ trì hoặc hạn ngay trong công việc liên kết (module Công việc).');
    }
    if (reassign && (p.status !== 'active' || !OPEN_ITEM.includes(i.status))) throw badRequest('Chỉ giao lại đầu mục đang thực hiện của quy trình đang chạy');
    if (reassign && SELF_KINDS.includes(i.item_kind)) throw badRequest('Đầu mục dành cho chính người mới: không giao cho người khác');
    if (reassign && data.owner_id && !svc.isActiveUser(data.owner_id)) throw badRequest('Người phụ trách không hợp lệ');
    let taskId = null;
    db.tx(() => {
      const upd = { updated_at: T() };
      if (data.note !== undefined) upd.note = data.note || null;
      if (data.due_date) upd.due_date = data.due_date;
      if (reassign) { upd.owner_id = data.owner_id || null; upd.task_id = null; if (data.note === undefined) upd.note = null; }
      db.update('ob_items', i.id, upd);
      if (reassign && data.owner_id) {
        taskId = svc.createTask(req.user, p, svc.getItem(i.id));
        if (taskId) db.update('ob_items', i.id, { task_id: taskId });
      }
      const parts = [];
      if (reassign) parts.push(`giao ${data.owner_id ? svc.nameOf(data.owner_id) : 'chưa xác định'}`);
      if (data.due_date && data.due_date !== i.due_date) parts.push(`hạn ${svc.fmtD(data.due_date)}`);
      if (data.note !== undefined) parts.push('ghi chú');
      if (parts.length) svc.hist(p.id, req.user.id, 'item.update', `cập nhật đầu mục “${i.title}”: ${parts.join(', ')}`);
    });
    audit.log(req, 'onboarding.item.update', 'ob_process', p.id, `Cập nhật đầu mục: ${i.title}`, data);
    res.json({ ok: true, task_id: taskId });
  }));

  r.post('/items/:iid/done', ah(async (req, res) => {
    const { i, p } = loadItem(req);
    if (p.status !== 'active') throw badRequest('Quy trình không còn đang thực hiện');
    if (!OPEN_ITEM.includes(i.status)) throw badRequest('Đầu mục không ở trạng thái đang thực hiện');
    if (!svc.canManageProcess(req.user, p) && (i.owner_id !== req.user.id || SELF_KINDS.includes(i.item_kind))) throw forbidden(SELF_KINDS.includes(i.item_kind) ? 'Đầu mục này hoàn thành khi người mới xác nhận đã đọc hoặc khi Phòng HCTH duyệt thông tin khai báo' : 'Chỉ người phụ trách hoặc người quản lý quy trình được xác nhận hoàn thành');
    if (svc.hasActiveTask(i)) throw badRequest('Đầu mục có công việc liên kết đang mở: báo cáo kết quả công việc để đầu mục tự hoàn thành.');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.tx(() => {
      db.update('ob_items', i.id, { status: 'done', done_at: T(), done_by: req.user.id, note: note || i.note, updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.done', `xác nhận hoàn thành đầu mục “${i.title}”${note ? `: ${note}` : ''}`);
      svc.refreshProcess(p.id, req.user.id);
    });
    audit.log(req, 'onboarding.item.done', 'ob_process', p.id, `Hoàn thành đầu mục: ${i.title}`);
    res.json({ ok: true });
  }));

  r.post('/items/:iid/skip', ah(async (req, res) => {
    const { i, p } = loadItem(req);
    if (!svc.canManageProcess(req.user, p)) throw forbidden('Chỉ người quản lý quy trình được bỏ qua đầu mục');
    if (p.status !== 'active' || !OPEN_ITEM.includes(i.status)) throw badRequest('Chỉ bỏ qua đầu mục đang thực hiện');
    if (svc.hasActiveTask(i)) throw badRequest('Đầu mục có công việc liên kết đang mở: hủy công việc đó trong module Công việc, đầu mục sẽ tự chuyển sang “Bỏ qua”.');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    db.tx(() => {
      db.update('ob_items', i.id, { status: 'skipped', done_by: req.user.id, done_at: null, note: reason, updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.skip', `bỏ qua đầu mục “${i.title}”: ${reason}`);
      svc.refreshProcess(p.id, req.user.id);
    });
    audit.log(req, 'onboarding.item.skip', 'ob_process', p.id, `Bỏ qua đầu mục: ${i.title}`, { reason });
    res.json({ ok: true });
  }));

  r.post('/items/:iid/reopen', ah(async (req, res) => {
    const { i, p } = loadItem(req);
    if (!svc.canManageProcess(req.user, p)) throw forbidden('Chỉ người quản lý quy trình được mở lại đầu mục');
    if (p.status === 'cancelled') throw badRequest('Quy trình đã hủy');
    if (OPEN_ITEM.includes(i.status)) throw badRequest('Đầu mục đang thực hiện');
    if (i.task_id && svc.hasTasksTable()) {
      const t = db.get('SELECT status, deleted_at FROM tasks WHERE id = ?', i.task_id);
      if (t && !t.deleted_at && t.status === 'done') throw badRequest('Đầu mục hoàn thành theo công việc liên kết: mở lại công việc trong module Công việc.');
    }
    db.tx(() => {
      // Công việc cũ (đã hủy/xóa) không còn gắn với đầu mục; giao lại để tạo công việc mới
      db.update('ob_items', i.id, { status: SELF_KINDS.includes(i.item_kind) ? 'pending' : 'open', done_at: null, done_by: null, task_id: null, change_request_id: null, updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.reopen', `mở lại đầu mục “${i.title}”`);
      svc.refreshProcess(p.id, req.user.id);
    });
    audit.log(req, 'onboarding.item.reopen', 'ob_process', p.id, `Mở lại đầu mục: ${i.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ ĐẦU MỤC DÀNH CHO CHÍNH NGƯỜI MỚI
  const loadSelfItem = (req) => {
    const { i, p } = loadItem(req);
    if (p.employee_id !== req.user.id) throw forbidden('Đầu mục này dành cho chính nhân sự của quy trình');
    if (!SELF_KINDS.includes(i.item_kind)) throw badRequest('Đầu mục không phải bước tự thực hiện');
    if (p.status !== 'active') throw badRequest('Quy trình không còn đang thực hiện');
    return { i, p };
  };
  /** Người mới mở đầu mục: Đang chờ → Đang thực hiện. */
  r.post('/items/:iid/start', ah(async (req, res) => {
    const { i, p } = loadSelfItem(req);
    if (i.status === 'pending') {
      db.update('ob_items', i.id, { status: 'open', started_at: T(), updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.start', `bắt đầu thực hiện đầu mục “${i.title}”`);
    }
    res.json({ ok: true });
  }));
  /** Người mới xác nhận đã đọc tài liệu → Hoàn thành. */
  r.post('/items/:iid/ack', ah(async (req, res) => {
    const { i, p } = loadSelfItem(req);
    if (i.item_kind !== 'read_ack') throw badRequest('Đầu mục không phải bước đọc tài liệu');
    if (!OPEN_ITEM.includes(i.status)) throw badRequest('Đầu mục đã hoàn thành hoặc bỏ qua');
    const { note } = validate(req.body, { note: { type: 'string', max: 1000 } });
    db.tx(() => {
      db.update('ob_items', i.id, { status: 'done', started_at: i.started_at || T(), done_at: T(), done_by: req.user.id, note: note || 'Đã đọc và xác nhận', updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.ack', `xác nhận đã đọc, nắm nội dung: “${i.title}”`);
      svc.refreshProcess(p.id, req.user.id);
    });
    audit.log(req, 'onboarding.item.ack', 'ob_process', p.id, `Xác nhận đã đọc: ${i.title}`);
    res.json({ ok: true });
  }));
  /** Biểu mẫu thông tin cá nhân: các trường cần khai báo và giá trị hiện có trong hồ sơ (chỉ chính chủ). */
  r.get('/items/:iid/form', (req, res) => {
    const { i } = loadSelfItem(req);
    if (i.item_kind !== 'form') throw badRequest('Đầu mục không phải biểu mẫu');
    const h = ctx.hrmService;
    if (!h || typeof h.createChangeRequest !== 'function') throw badRequest('Module Hồ sơ nhân sự chưa sẵn sàng');
    const keys = parseArr(i.form_fields).length ? parseArr(i.form_fields) : DEFAULT_FORM_FIELDS;
    const prof = h.profileRow(req.user.id); const u = h.userRow(req.user.id) || {};
    const fields = keys.filter((k) => h.FIELD_MAP[k] || h.USER_FIELDS[k]).map((k) => {
      const f = h.FIELD_MAP[k] || { key: k, ...h.USER_FIELDS[k], group: 'user' };
      return { key: k, label: f.label, type: f.type || 'string', values: f.values || null, group: f.group, sensitive: (h.SENSITIVE || []).includes(k), value: h.FIELD_MAP[k] ? prof[k] ?? null : u[k] ?? null };
    });
    const cr = i.change_request_id ? db.get('SELECT id, status, review_note FROM hrm_change_requests WHERE id = ?', i.change_request_id) : null;
    res.json({ item: { id: i.id, title: i.title, description: i.description, status: i.status, note: i.note }, fields, change_request: cr });
  });
  /** Gửi biểu mẫu → tạo đề xuất cập nhật hồ sơ (Phòng HCTH duyệt); đầu mục Đang thực hiện, hoàn thành khi được duyệt. */
  r.post('/items/:iid/form', ah(async (req, res) => {
    const { i, p } = loadSelfItem(req);
    if (i.item_kind !== 'form') throw badRequest('Đầu mục không phải biểu mẫu');
    if (!OPEN_ITEM.includes(i.status)) throw badRequest('Đầu mục đã hoàn thành hoặc bỏ qua');
    const h = ctx.hrmService;
    if (!h || typeof h.createChangeRequest !== 'function') throw badRequest('Module Hồ sơ nhân sự chưa sẵn sàng');
    const keys = parseArr(i.form_fields).length ? parseArr(i.form_fields) : DEFAULT_FORM_FIELDS;
    const body = (req.body && req.body.values) || {};
    const prof = h.profileRow(req.user.id); const u = h.userRow(req.user.id) || {};
    const changed = {};
    for (const k of keys) {
      if (body[k] === undefined) continue;
      const cur = h.FIELD_MAP[k] ? prof[k] : u[k];
      const v = body[k] === '' ? null : body[k];
      if (String(v ?? '') !== String(cur ?? '')) changed[k] = v;
    }
    if (i.change_request_id) {
      const old = db.get('SELECT * FROM hrm_change_requests WHERE id = ?', i.change_request_id);
      if (old && old.status === 'pending') throw badRequest('Thông tin đã gửi đang chờ Phòng HCTH duyệt');
    }
    if (!Object.keys(changed).length) {
      // Hồ sơ đã đầy đủ, không có thay đổi → xác nhận hoàn thành
      db.tx(() => {
        db.update('ob_items', i.id, { status: 'done', started_at: i.started_at || T(), done_at: T(), done_by: req.user.id, note: 'Xác nhận thông tin trong hồ sơ đã đúng', updated_at: T() });
        svc.hist(p.id, req.user.id, 'item.done', `xác nhận thông tin cá nhân trong hồ sơ đã đúng (“${i.title}”)`);
        svc.refreshProcess(p.id, req.user.id);
      });
      return res.json({ ok: true, request_id: null, done: true });
    }
    h.precheckProfile(req.user.id, changed);
    const cr = h.createChangeRequest(req, req.user.id, { kind: 'profile', action: 'update', payload: changed, note: `Khai báo khi hội nhập: ${i.title}`, source: 'onboarding', source_id: i.id });
    db.tx(() => {
      db.update('ob_items', i.id, { status: 'open', started_at: i.started_at || T(), change_request_id: cr.id, note: 'Đã gửi thông tin, chờ Phòng HCTH duyệt', updated_at: T() });
      svc.hist(p.id, req.user.id, 'item.form', `gửi thông tin cá nhân (${cr.labels.length} trường) cho đầu mục “${i.title}”, chờ duyệt`);
    });
    res.json({ ok: true, request_id: cr.id, done: false });
  }));

  // ------------------------------------------------------------------ CẤU HÌNH, NHẮC THỬ VIỆC
  r.get('/settings', (req, res) => {
    res.json({
      probation_remind_days: Number(ctx.settings.get('onboarding.probation_remind_days', 7)) || 7,
      default_onboard_template_id: svc.defaultTemplateId('onboard'),
    });
  });
  r.put('/settings', manageOnly, ah(async (req, res) => {
    const d = validate(req.body, { probation_remind_days: { type: 'int', min: 1, max: 90, label: 'Số ngày nhắc trước khi hết thử việc' }, default_onboard_template_id: { type: 'int', min: 1, label: 'Mẫu hội nhập mặc định' } }, { partial: true });
    if (d.default_onboard_template_id) {
      const t = svc.getTemplate(d.default_onboard_template_id);
      if (!t || t.kind !== 'onboard') throw badRequest('Mẫu hội nhập mặc định không hợp lệ');
      ctx.settings.set('onboarding.default_onboard_template_id', d.default_onboard_template_id, req.user.id);
    }
    if (d.probation_remind_days) ctx.settings.set('onboarding.probation_remind_days', d.probation_remind_days, req.user.id);
    audit.log(req, 'onboarding.settings', 'settings', null, 'Cập nhật cấu hình hội nhập (nhắc hết thử việc, mẫu mặc định)', d);
    res.json({ ok: true });
  }));
  r.post('/probation/run', manageOnly, ah(async (req, res) => {
    const out = svc.runProbationReminders();
    audit.log(req, 'onboarding.probation.run', 'settings', null, `Chạy nhắc hết thử việc: ${out.sent} quy trình`);
    res.json(out);
  }));
}

module.exports = { buildRoutes };
