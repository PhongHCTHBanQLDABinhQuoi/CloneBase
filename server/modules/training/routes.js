'use strict';
/**
 * API ĐÀO TẠO – BỒI DƯỠNG (mount tại /api/training):
 *  meta, cấu hình, kế hoạch năm (khóa, đối tượng, thời gian, kinh phí, trạng thái), khóa học nội bộ (bài học, bài kiểm tra,
 *  ngân hàng câu hỏi, người chấm), ghi danh (phòng, vị trí, danh sách, tự ghi danh), nhắc, học viên học bài, làm bài kiểm tra
 *  (không lộ đáp án trước khi nộp), chấm tự luận, xác nhận đã đọc, chứng nhận, báo cáo (người, phòng, khóa) xuất Excel.
 */
const crypto = require('crypto');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');

function buildRoutes(r, ctx, svc) {
  const { db, audit, notify, rbac, settings } = ctx;
  const T = () => now();
  for (const p of ['id', 'iid', 'lid', 'qzid', 'qid', 'aid', 'eid']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ người có quyền quản lý đào tạo được thực hiện'); };
  const userName = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || null : null);

  // ------------------------------------------------------------------ META, CẤU HÌNH
  r.get('/meta', (req, res) => {
    const u = req.user;
    res.json({
      perms: { manage: svc.canManage(u), leader: svc.isLeader(u) || rbac.isAdmin(u), grader: svc.graderCourseIds(u.id).length > 0 || svc.canManage(u), manager: (u.managedDeptIds || []).length > 0 },
      plan_status: svc.PLAN_STATUS, item_kinds: svc.ITEM_KINDS, item_status: svc.ITEM_STATUS, course_kinds: svc.COURSE_KINDS, course_status: svc.COURSE_STATUS,
      lesson_kinds: svc.LESSON_KINDS, q_types: svc.Q_TYPES, enr_status: svc.ENR_STATUS, cfg: svc.cfg(), legal_basis: svc.LEGAL_BASIS,
      has_hrm: svc.tableExists('hrm_trainings'), today: today(),
    });
  });
  r.get('/counts', (req, res) => {
    const u = req.user;
    const gids = svc.canManage(u) ? null : svc.graderCourseIds(u.id);
    const grading = gids && !gids.length ? 0 : db.value(`SELECT COUNT(*) FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE a.status = 'pending_grading'
      ${gids ? `AND q.course_id IN (${gids.map(() => '?').join(',')})` : ''}`, ...(gids || []));
    res.json({
      todo: db.value(`SELECT COUNT(*) FROM tr_enrollments e JOIN tr_courses k ON k.id = e.course_id AND k.deleted_at IS NULL AND k.status = 'published' WHERE e.user_id = ? AND e.status = 'active'`, u.id),
      grading,
      plans: svc.isLeader(u) || rbac.isAdmin(u) ? db.value(`SELECT COUNT(*) FROM tr_plans WHERE deleted_at IS NULL AND status = 'submitted'`) : 0,
    });
  });
  r.get('/settings', (req, res) => { needManage(req); res.json({ cfg: svc.cfg(), certificate: svc.certTemplate(), defaults: { cfg: svc.DEFAULT_CFG, certificate: svc.DEFAULT_CERT }, vars: svc.CERT_VARS, legal_basis: svc.LEGAL_BASIS }); });
  r.put('/settings', ah(async (req, res) => {
    needManage(req);
    const b = req.body || {};
    if (b.cfg) {
      const c = validate(b.cfg, {
        remind_days: { type: 'int', min: 0, max: 60, label: 'Số ngày nhắc trước hạn' }, default_due_days: { type: 'int', min: 1, max: 730, label: 'Hạn hoàn thành mặc định' },
        default_pass_percent: { type: 'number', min: 0, max: 100, label: 'Điểm đạt mặc định' }, notify_manager_overdue: { type: 'bool' }, hrm_sync: { type: 'bool' },
        cert_prefix: { type: 'string', max: 10, pattern: /^[A-Za-z0-9-]*$/, label: 'Tiền tố số chứng nhận' },
      }, { partial: true });
      for (const k of ['notify_manager_overdue', 'hrm_sync']) if (c[k] !== undefined) c[k] = !!c[k];
      settings.set('training.config', { ...svc.cfg(), ...c }, req.user.id);
    }
    if (b.certificate) {
      const c = validate(b.certificate, {
        title: { type: 'string', required: true, max: 120, label: 'Tiêu đề' }, subtitle: { type: 'string', max: 300 }, body: { type: 'string', required: true, max: 3000, label: 'Nội dung', trim: false },
        signer_title: { type: 'string', max: 120 }, signer_name: { type: 'string', max: 120 }, place: { type: 'string', max: 120 },
      });
      settings.set('training.certificate', c, req.user.id);
    }
    audit.log(req, 'training.settings', 'training', null, 'Cập nhật cấu hình đào tạo – bồi dưỡng');
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ KẾ HOẠCH ĐÀO TẠO, BỒI DƯỠNG NĂM
  const getPlan = (id) => db.get('SELECT * FROM tr_plans WHERE id = ? AND deleted_at IS NULL', id);
  const planItems = (pid) => db.all(`SELECT i.*, c.title AS course_title, c.status AS course_status FROM tr_plan_items i LEFT JOIN tr_courses c ON c.id = i.course_id AND c.deleted_at IS NULL
                                     WHERE i.plan_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.start_date, i.id`, pid);
  const canSeePlans = (u) => svc.canManage(u) || svc.isLeader(u) || (u.managedDeptIds || []).length > 0;
  r.get('/plans', (req, res) => {
    if (!canSeePlans(req.user)) throw forbidden('Bạn không có quyền xem kế hoạch đào tạo');
    const y = toInt(req.query.year);
    res.json(db.all(`SELECT p.*, u.full_name AS created_by_name,
        (SELECT COUNT(*) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS item_count,
        (SELECT COALESCE(SUM(budget),0) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL AND i.status <> 'cancelled') AS total_budget
      FROM tr_plans p LEFT JOIN users u ON u.id = p.created_by WHERE p.deleted_at IS NULL ${y ? 'AND p.year = ?' : ''} ORDER BY p.year DESC, p.id DESC`, ...(y ? [y] : [])));
  });
  const planSchema = { year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' }, title: { type: 'string', required: true, max: 300, label: 'Tên kế hoạch' }, note: { type: 'string', max: 5000 } };
  r.post('/plans', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, planSchema);
    const id = db.insert('tr_plans', { ...d, status: 'draft', created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'training.plan.create', 'tr_plan', id, `Lập kế hoạch đào tạo, bồi dưỡng: ${d.title}`);
    res.json({ id });
  }));
  const loadPlan = (req) => { if (!canSeePlans(req.user)) throw forbidden('Bạn không có quyền xem kế hoạch đào tạo'); const p = getPlan(toInt(req.params.id)); if (!p) throw notFound('Không tìm thấy kế hoạch'); return p; };
  r.get('/plans/:id', (req, res) => {
    const p = loadPlan(req);
    res.json({
      ...p, created_by_name: userName(p.created_by), submitted_by_name: userName(p.submitted_by), decided_by_name: userName(p.decided_by), items: planItems(p.id),
      can_edit: svc.canManage(req.user) && ['draft', 'rejected'].includes(p.status), can_update_items: svc.canManage(req.user),
      can_decide: p.status === 'submitted' && (svc.isLeader(req.user) || rbac.isAdmin(req.user)),
    });
  });
  const editablePlan = (req) => { needManage(req); const p = loadPlan(req); if (!['draft', 'rejected'].includes(p.status)) throw badRequest('Kế hoạch đã trình hoặc đã duyệt, không sửa được'); return p; };
  r.put('/plans/:id', ah(async (req, res) => {
    const p = editablePlan(req);
    db.update('tr_plans', p.id, { ...validate(req.body, planSchema, { partial: true }), updated_at: T() });
    audit.log(req, 'training.plan.update', 'tr_plan', p.id, `Sửa kế hoạch đào tạo: ${p.title}`);
    res.json({ ok: true });
  }));
  r.delete('/plans/:id', ah(async (req, res) => {
    const p = editablePlan(req);
    db.update('tr_plans', p.id, { deleted_at: T() });
    audit.log(req, 'training.plan.delete', 'tr_plan', p.id, `Xóa kế hoạch đào tạo: ${p.title}`);
    res.json({ ok: true });
  }));
  const itemSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên khóa, lớp' }, kind: { type: 'enum', values: Object.keys(svc.ITEM_KINDS), required: true, label: 'Hình thức' },
    target: { type: 'string', max: 1000, label: 'Đối tượng' }, participants: { type: 'int', min: 0, max: 10000, label: 'Số người dự kiến' },
    start_date: { type: 'date', label: 'Từ ngày' }, end_date: { type: 'date', label: 'Đến ngày' }, time_text: { type: 'string', max: 100, label: 'Thời gian' },
    organizer: { type: 'string', max: 300, label: 'Đơn vị tổ chức' }, budget: { type: 'number', min: 0, max: 1e12, label: 'Kinh phí dự kiến' },
    funding_source: { type: 'string', max: 300 }, actual_cost: { type: 'number', min: 0, max: 1e12, label: 'Kinh phí thực hiện' },
    status: { type: 'enum', values: Object.keys(svc.ITEM_STATUS), label: 'Trạng thái' }, note: { type: 'string', max: 2000 }, sort_order: { type: 'int' },
  };
  const checkItem = (d) => { if (d.start_date && d.end_date && d.end_date < d.start_date) throw badRequest('“Đến ngày” phải sau “Từ ngày”'); return d; };
  r.post('/plans/:id/items', ah(async (req, res) => {
    const p = editablePlan(req);
    const d = checkItem(validate(req.body, itemSchema));
    const id = db.insert('tr_plan_items', { ...d, status: d.status || 'planned', plan_id: p.id, created_at: T(), updated_at: T() });
    audit.log(req, 'training.plan.item', 'tr_plan', p.id, `Thêm khóa ${d.name} vào kế hoạch ${p.title}`);
    res.json({ id });
  }));
  r.put('/plans/:id/items/:iid', ah(async (req, res) => {
    needManage(req);
    const p = loadPlan(req);
    const it = db.get('SELECT * FROM tr_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL', toInt(req.params.iid), p.id);
    if (!it) throw notFound('Không tìm thấy dòng kế hoạch');
    let d = validate(req.body, itemSchema, { partial: true });
    // Kế hoạch đã duyệt: chỉ cập nhật tình hình thực hiện (trạng thái, kinh phí thực hiện, ghi chú)
    if (!['draft', 'rejected'].includes(p.status)) d = Object.fromEntries(Object.entries(d).filter(([k]) => ['status', 'actual_cost', 'note'].includes(k)));
    checkItem({ ...it, ...d });
    db.update('tr_plan_items', it.id, { ...d, updated_at: T() });
    audit.log(req, 'training.plan.item', 'tr_plan', p.id, `Cập nhật khóa ${it.name} trong kế hoạch ${p.title}`);
    res.json({ ok: true });
  }));
  r.delete('/plans/:id/items/:iid', ah(async (req, res) => {
    const p = editablePlan(req);
    const it = db.get('SELECT * FROM tr_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL', toInt(req.params.iid), p.id);
    if (!it) throw notFound('Không tìm thấy dòng kế hoạch');
    db.update('tr_plan_items', it.id, { deleted_at: T() });
    audit.log(req, 'training.plan.item', 'tr_plan', p.id, `Bỏ khóa ${it.name} khỏi kế hoạch ${p.title}`);
    res.json({ ok: true });
  }));
  r.post('/plans/:id/items/:iid/course', ah(async (req, res) => {
    needManage(req);
    const p = loadPlan(req);
    const it = db.get('SELECT * FROM tr_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL', toInt(req.params.iid), p.id);
    if (!it) throw notFound('Không tìm thấy dòng kế hoạch');
    if (it.course_id && svc.getCourse(it.course_id)) throw badRequest('Dòng kế hoạch đã có khóa học nội bộ');
    const cid = db.tx(() => {
      const id = db.insert('tr_courses', { title: it.name, description: it.target ? `Đối tượng: ${it.target}` : null, kind: 'course', status: 'draft', plan_item_id: it.id, created_by: req.user.id, created_at: T(), updated_at: T() });
      db.update('tr_courses', id, { code: `KH-${String(id).padStart(4, '0')}` });
      db.update('tr_plan_items', it.id, { course_id: id, updated_at: T() });
      return id;
    });
    audit.log(req, 'training.course.create', 'tr_course', cid, `Tạo khóa học nội bộ từ kế hoạch: ${it.name}`);
    res.json({ course_id: cid });
  }));
  r.post('/plans/:id/submit', ah(async (req, res) => {
    const p = editablePlan(req);
    if (!planItems(p.id).length) throw badRequest('Kế hoạch chưa có khóa, lớp nào');
    db.update('tr_plans', p.id, { status: 'submitted', submitted_at: T(), submitted_by: req.user.id, decision_note: null, updated_at: T() });
    notify.send([...new Set([rbac.directorId(), ...rbac.usersWithRole('director')].filter(Boolean))], { type: 'training.plan', title: `Trình duyệt kế hoạch đào tạo, bồi dưỡng năm ${p.year}: ${p.title}`, link: `/training/plans/${p.id}`, entity: 'tr_plan', entityId: p.id, actorId: req.user.id });
    audit.log(req, 'training.plan.submit', 'tr_plan', p.id, `Trình duyệt kế hoạch đào tạo ${p.title}`);
    res.json({ ok: true });
  }));
  function decide(approve) {
    return ah(async (req, res) => {
      const p = loadPlan(req);
      if (!(svc.isLeader(req.user) || rbac.isAdmin(req.user))) throw forbidden('Chỉ lãnh đạo Ban được duyệt kế hoạch đào tạo');
      if (p.status !== 'submitted') throw badRequest('Kế hoạch không ở trạng thái chờ duyệt');
      const d = validate(req.body, { note: { type: 'string', max: 2000, required: !approve, label: 'Lý do không duyệt' } });
      db.update('tr_plans', p.id, { status: approve ? 'approved' : 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: d.note || null, updated_at: T() });
      notify.send([p.created_by, p.submitted_by], { type: 'training.plan', title: `${approve ? 'Đã duyệt' : 'Không duyệt'} kế hoạch đào tạo: ${p.title}`, body: d.note || null, link: `/training/plans/${p.id}`, entity: 'tr_plan', entityId: p.id, actorId: req.user.id });
      audit.log(req, approve ? 'training.plan.approve' : 'training.plan.reject', 'tr_plan', p.id, `${approve ? 'Duyệt' : 'Không duyệt'} kế hoạch đào tạo ${p.title}`);
      res.json({ ok: true });
    });
  }
  r.post('/plans/:id/approve', decide(true));
  r.post('/plans/:id/reject', decide(false));
  r.get('/plans/:id/export', (req, res) => {
    const p = loadPlan(req);
    sendCsv(res, `ke-hoach-dao-tao-${p.year}.csv`, [
      { label: 'STT', value: (x) => x.stt }, { label: 'Khóa, lớp', key: 'name' }, { label: 'Hình thức', value: (x) => svc.ITEM_KINDS[x.kind] }, { label: 'Đối tượng', key: 'target' },
      { label: 'Số người', key: 'participants', type: 'number' }, { label: 'Từ ngày', key: 'start_date', type: 'date' }, { label: 'Đến ngày', key: 'end_date', type: 'date' },
      { label: 'Thời gian', key: 'time_text' }, { label: 'Đơn vị tổ chức', key: 'organizer' }, { label: 'Kinh phí dự kiến (đồng)', key: 'budget', type: 'number' },
      { label: 'Nguồn kinh phí', key: 'funding_source' }, { label: 'Kinh phí thực hiện (đồng)', key: 'actual_cost', type: 'number' },
      { label: 'Trạng thái', value: (x) => svc.ITEM_STATUS[x.status] }, { label: 'Ghi chú', key: 'note' },
    ], planItems(p.id).map((x, i) => ({ ...x, stt: i + 1 })));
  });

  // ------------------------------------------------------------------ KHÓA HỌC (quản lý)
  const courseSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên khóa học' }, code: { type: 'string', max: 40 }, description: { type: 'string', max: 10000 },
    category: { type: 'string', max: 200 }, kind: { type: 'enum', values: Object.keys(svc.COURSE_KINDS), label: 'Loại' },
    self_enroll: { type: 'bool' }, default_due_days: { type: 'int', min: 1, max: 730, label: 'Hạn hoàn thành' }, hours: { type: 'number', min: 0, max: 2000, label: 'Số giờ' },
    certificate: { type: 'bool' }, ack_text: { type: 'string', max: 2000 },
  };
  const loadCourse = (req, id = req.params.id) => { const c = svc.getCourse(toInt(id)); if (!c) throw notFound('Không tìm thấy khóa học'); return c; };
  const needStaff = (req, c) => { if (!svc.canGrade(req.user, c.id)) throw forbidden('Chỉ người quản lý đào tạo và người chấm của khóa được xem'); };
  r.get('/courses', (req, res) => {
    const u = req.user;
    const where = ['c.deleted_at IS NULL']; const params = [];
    if (!svc.canManage(u)) {
      const gids = svc.graderCourseIds(u.id);
      where.push(`(${gids.length ? `c.id IN (${gids.map(() => '?').join(',')}) OR ` : ''}(c.status = 'published' AND (c.self_enroll = 1 OR EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ? AND e.status <> 'cancelled'))))`);
      params.push(...gids, u.id);
    }
    if (svc.COURSE_STATUS[req.query.status]) { where.push('c.status = ?'); params.push(req.query.status); }
    if (svc.COURSE_KINDS[req.query.kind]) { where.push('c.kind = ?'); params.push(req.query.kind); }
    if (req.query.q) { where.push('(c.title LIKE ? OR c.code LIKE ? OR c.category LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`); }
    res.json(db.all(`SELECT c.*,
        (SELECT COUNT(*) FROM tr_lessons l WHERE l.course_id = c.id AND l.deleted_at IS NULL) AS lesson_count,
        (SELECT COUNT(*) FROM tr_quizzes q WHERE q.course_id = c.id AND q.deleted_at IS NULL) AS quiz_count,
        (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status <> 'cancelled') AS enrolled,
        (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status = 'completed') AS completed,
        (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status = 'active' AND e.due_date < ?) AS overdue
      FROM tr_courses c WHERE ${where.join(' AND ')} ORDER BY CASE c.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, c.id DESC LIMIT 500`, today(), ...params));
  });
  r.post('/courses', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, courseSchema);
    const id = db.tx(() => {
      const cid = db.insert('tr_courses', { ...d, kind: d.kind || 'course', status: 'draft', created_by: req.user.id, created_at: T(), updated_at: T() });
      if (!d.code) db.update('tr_courses', cid, { code: `${d.kind === 'policy' ? 'QC' : 'KH'}-${String(cid).padStart(4, '0')}` });
      return cid;
    });
    audit.log(req, 'training.course.create', 'tr_course', id, `Tạo ${d.kind === 'policy' ? 'tài liệu cần xác nhận' : 'khóa học'}: ${d.title}`);
    res.json({ id });
  }));
  r.get('/courses/:id', (req, res) => {
    const c = loadCourse(req); needStaff(req, c);
    const qz = svc.quizzes(c.id).map((q) => ({ ...q, question_count: db.value('SELECT COUNT(*) FROM tr_questions WHERE quiz_id = ? AND deleted_at IS NULL AND active = 1', q.id) }));
    const ls = svc.lessons(c.id).map((l) => ({ ...l, file: l.file_id ? db.get('SELECT id, original_name, mime, size FROM files WHERE id = ? AND deleted_at IS NULL', l.file_id) : null }));
    res.json({
      ...c, lessons: ls, quizzes: qz, can_manage: svc.canManage(req.user),
      graders: db.all('SELECT g.user_id, u.full_name FROM tr_course_graders g JOIN users u ON u.id = g.user_id WHERE g.course_id = ? ORDER BY u.full_name', c.id),
      stats: db.get(`SELECT COUNT(*) AS enrolled, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
                       SUM(CASE WHEN status = 'active' AND due_date < ? THEN 1 ELSE 0 END) AS overdue FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'`, today(), c.id),
      plan_item: c.plan_item_id ? db.get('SELECT i.id, i.name, i.plan_id, p.title AS plan_title FROM tr_plan_items i JOIN tr_plans p ON p.id = i.plan_id WHERE i.id = ?', c.plan_item_id) : null,
    });
  });
  r.put('/courses/:id', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    const d = validate(req.body, { ...courseSchema, status: { type: 'enum', values: Object.keys(svc.COURSE_STATUS), label: 'Trạng thái' } }, { partial: true });
    if (d.kind && d.kind !== c.kind && db.value(`SELECT COUNT(*) FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'`, c.id)) throw badRequest('Khóa đã có học viên, không đổi loại được');
    if (d.status === 'published' && c.status !== 'published') {
      if (!svc.lessons(c.id).length && !svc.quizzes(c.id).length && (d.kind || c.kind) !== 'policy') throw badRequest('Khóa học chưa có bài học hoặc bài kiểm tra');
      for (const q of svc.quizzes(c.id)) if (!svc.questions(q.id).length) throw badRequest(`Bài kiểm tra “${q.title}” chưa có câu hỏi`);
      d.published_at = T();
    }
    db.update('tr_courses', c.id, { ...d, updated_at: T() });
    audit.log(req, 'training.course.update', 'tr_course', c.id, `Cập nhật khóa học ${c.title}${d.status ? `: ${svc.COURSE_STATUS[d.status]}` : ''}`);
    res.json({ ok: true });
  }));
  r.delete('/courses/:id', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    if (db.value(`SELECT COUNT(*) FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'`, c.id)) throw badRequest('Khóa học đã có học viên; chuyển sang “Đã lưu trữ” thay vì xóa');
    db.tx(() => { db.update('tr_courses', c.id, { deleted_at: T() }); db.run('UPDATE tr_plan_items SET course_id = NULL WHERE course_id = ?', c.id); });
    audit.log(req, 'training.course.delete', 'tr_course', c.id, `Xóa khóa học ${c.title}`);
    res.json({ ok: true });
  }));
  r.put('/courses/:id/graders', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    const d = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Người chấm' } });
    db.tx(() => {
      db.run('DELETE FROM tr_course_graders WHERE course_id = ?', c.id);
      for (const uid of [...new Set(d.user_ids)]) if (db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, uid)) db.run('INSERT INTO tr_course_graders (course_id, user_id) VALUES (?, ?)', c.id, uid);
    });
    audit.log(req, 'training.course.graders', 'tr_course', c.id, `Cập nhật người chấm tự luận khóa ${c.title}`);
    res.json({ ok: true });
  }));

  // ---- Bài học
  const lessonSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên bài học' }, kind: { type: 'enum', values: Object.keys(svc.LESSON_KINDS), required: true, label: 'Loại bài học' },
    body: { type: 'string', max: 100000, trim: false }, url: { type: 'string', max: 1000, label: 'Liên kết' }, duration_min: { type: 'int', min: 0, max: 1440 },
    required: { type: 'bool' }, sort_order: { type: 'int' }, file_ids: { type: 'array', of: 'int' }, remove_file: { type: 'bool' },
  };
  function checkLesson(d, cur = {}) {
    const kind = d.kind || cur.kind;
    if (d.url) { if (!/^https?:\/\/[^\s<>"]+$/i.test(d.url)) throw badRequest('Liên kết phải bắt đầu bằng http:// hoặc https://'); }
    if (kind === 'link' && !(d.url || cur.url)) throw badRequest('Nhập liên kết');
    if (kind === 'text' && !(d.body !== undefined ? d.body : cur.body)) throw badRequest('Nhập nội dung bài học');
  }
  function attachLessonFile(req, lid, ids) {
    if (!ids || !ids.length) return null;
    const n = ctx.files.attach(req.user, ids, 'tr_lesson', lid);
    if (!n) throw badRequest('Tệp không hợp lệ hoặc đã được dùng');
    const f = db.get(`SELECT id FROM files WHERE entity = 'tr_lesson' AND entity_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, lid);
    return f ? f.id : null;
  }
  r.post('/courses/:id/lessons', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    const d = validate(req.body, lessonSchema);
    checkLesson(d);
    const { file_ids: fileIds, remove_file: _rm, ...row } = d;
    const id = db.tx(() => {
      const sort = d.sort_order ?? ((db.value('SELECT MAX(sort_order) FROM tr_lessons WHERE course_id = ? AND deleted_at IS NULL', c.id) || 0) + 1);
      const lid = db.insert('tr_lessons', { ...row, sort_order: sort, required: d.required === 0 ? 0 : 1, course_id: c.id, created_at: T(), updated_at: T() });
      const fid = attachLessonFile(req, lid, fileIds);
      if (fid) db.update('tr_lessons', lid, { file_id: fid });
      if (['file', 'video'].includes(d.kind) && !fid && !d.url) throw badRequest('Chọn tệp hoặc nhập liên kết cho bài học');
      return lid;
    });
    audit.log(req, 'training.lesson.create', 'tr_course', c.id, `Thêm bài học ${d.title} vào khóa ${c.title}`);
    res.json({ id });
  }));
  const loadLesson = (req) => { const l = db.get('SELECT * FROM tr_lessons WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid)); if (!l) throw notFound('Không tìm thấy bài học'); return l; };
  r.put('/lessons/:lid', ah(async (req, res) => {
    needManage(req);
    const l = loadLesson(req);
    const d = validate(req.body, lessonSchema, { partial: true });
    checkLesson(d, l);
    const { file_ids: fileIds, remove_file: rm, ...row } = d;
    db.tx(() => {
      db.update('tr_lessons', l.id, { ...row, updated_at: T() });
      if (rm && l.file_id) { db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', T(), req.user.id, l.file_id); db.update('tr_lessons', l.id, { file_id: null }); }
      const fid = attachLessonFile(req, l.id, fileIds);
      if (fid) { if (l.file_id && l.file_id !== fid) db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', T(), req.user.id, l.file_id); db.update('tr_lessons', l.id, { file_id: fid }); }
    });
    audit.log(req, 'training.lesson.update', 'tr_course', l.course_id, `Sửa bài học ${l.title}`);
    res.json({ ok: true });
  }));
  r.delete('/lessons/:lid', ah(async (req, res) => {
    needManage(req);
    const l = loadLesson(req);
    db.update('tr_lessons', l.id, { deleted_at: T() });
    db.all(`SELECT id FROM tr_enrollments WHERE course_id = ? AND status = 'active'`, l.course_id).forEach((e) => svc.recompute(e.id));
    audit.log(req, 'training.lesson.delete', 'tr_course', l.course_id, `Xóa bài học ${l.title}`);
    res.json({ ok: true });
  }));
  r.post('/courses/:id/lessons/reorder', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number) : [];
    db.tx(() => ids.forEach((id, i) => db.run('UPDATE tr_lessons SET sort_order = ? WHERE id = ? AND course_id = ?', i + 1, id, c.id)));
    res.json({ ok: true });
  }));

  // ---- Bài kiểm tra, ngân hàng câu hỏi
  const quizSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên bài kiểm tra' }, description: { type: 'string', max: 3000 },
    time_limit_min: { type: 'int', min: 0, max: 600, label: 'Thời gian làm bài' }, max_attempts: { type: 'int', min: 0, max: 100, label: 'Số lần làm' },
    pass_percent: { type: 'number', min: 0, max: 100, label: 'Điểm đạt' }, shuffle_questions: { type: 'bool' }, shuffle_options: { type: 'bool' },
    draw_count: { type: 'int', min: 0, max: 500, label: 'Số câu rút' }, required: { type: 'bool' }, show_answers: { type: 'bool' }, sort_order: { type: 'int' },
  };
  r.post('/courses/:id/quizzes', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    const d = validate(req.body, quizSchema);
    const id = db.insert('tr_quizzes', {
      ...d, pass_percent: d.pass_percent ?? svc.cfg().default_pass_percent, shuffle_questions: d.shuffle_questions === 0 ? 0 : 1, shuffle_options: d.shuffle_options === 0 ? 0 : 1,
      required: d.required === 0 ? 0 : 1, show_answers: d.show_answers === 0 ? 0 : 1, course_id: c.id, created_at: T(), updated_at: T(),
    });
    audit.log(req, 'training.quiz.create', 'tr_course', c.id, `Thêm bài kiểm tra ${d.title} vào khóa ${c.title}`);
    res.json({ id });
  }));
  const loadQuiz = (req) => { const q = svc.getQuiz(toInt(req.params.qzid)); if (!q) throw notFound('Không tìm thấy bài kiểm tra'); return q; };
  r.put('/quizzes/:qzid', ah(async (req, res) => {
    needManage(req);
    const q = loadQuiz(req);
    db.update('tr_quizzes', q.id, { ...validate(req.body, quizSchema, { partial: true }), updated_at: T() });
    audit.log(req, 'training.quiz.update', 'tr_course', q.course_id, `Sửa bài kiểm tra ${q.title}`);
    res.json({ ok: true });
  }));
  r.delete('/quizzes/:qzid', ah(async (req, res) => {
    needManage(req);
    const q = loadQuiz(req);
    db.update('tr_quizzes', q.id, { deleted_at: T() });
    db.all(`SELECT id FROM tr_enrollments WHERE course_id = ? AND status = 'active'`, q.course_id).forEach((e) => svc.recompute(e.id));
    audit.log(req, 'training.quiz.delete', 'tr_course', q.course_id, `Xóa bài kiểm tra ${q.title}`);
    res.json({ ok: true });
  }));
  /** Ngân hàng câu hỏi (có đáp án): chỉ người quản lý đào tạo và người chấm của khóa. */
  r.get('/quizzes/:qzid/questions', (req, res) => {
    const q = loadQuiz(req);
    if (!svc.canGrade(req.user, q.course_id)) throw forbidden('Chỉ người quản lý đào tạo và người chấm của khóa xem ngân hàng câu hỏi');
    res.json({ quiz: q, items: svc.questions(q.id, { activeOnly: false }).map((x) => ({ ...x, options: svc.optionsOf(x), correct: svc.parseJ(x.correct, []) })) });
  });
  const qSchema = {
    type: { type: 'enum', values: Object.keys(svc.Q_TYPES), required: true, label: 'Loại câu hỏi' }, text: { type: 'string', required: true, max: 5000, label: 'Nội dung câu hỏi' },
    options: { type: 'array' }, points: { type: 'number', min: 0.25, max: 100, label: 'Điểm' }, explanation: { type: 'string', max: 3000 },
    answer_hint: { type: 'string', max: 3000 }, sort_order: { type: 'int' }, active: { type: 'bool' }, correct_tf: { type: 'enum', values: ['true', 'false'] },
  };
  function buildQuestion(d, cur) {
    const type = d.type || (cur && cur.type);
    const out = { type };
    if (type === 'truefalse') {
      const v = d.correct_tf || (cur && svc.parseJ(cur.correct, [])[0]);
      if (!['true', 'false'].includes(v)) throw badRequest('Chọn đáp án Đúng hoặc Sai');
      out.options = null; out.correct = JSON.stringify([v]);
    } else if (type === 'short') {
      out.options = null; out.correct = null;
    } else if (d.options !== undefined || !cur || (cur && cur.type !== type)) {
      const raw = (d.options || []).map((o) => ({ id: o && o.id && /^[a-z0-9]{1,12}$/i.test(String(o.id)) ? String(o.id) : crypto.randomBytes(3).toString('hex'), text: String((o && o.text) || '').trim().slice(0, 1000), correct: !!(o && o.correct) })).filter((o) => o.text);
      if (raw.length < 2) throw badRequest('Câu hỏi trắc nghiệm cần ít nhất 2 phương án');
      if (raw.length > 10) throw badRequest('Tối đa 10 phương án');
      const correct = raw.filter((o) => o.correct).map((o) => o.id);
      if (type === 'single' && correct.length !== 1) throw badRequest('Câu một đáp án phải có đúng 1 phương án đúng');
      if (type === 'multi' && correct.length < 1) throw badRequest('Câu nhiều đáp án phải có ít nhất 1 phương án đúng');
      out.options = JSON.stringify(raw.map(({ id, text }) => ({ id, text }))); out.correct = JSON.stringify(correct);
    }
    return out;
  }
  r.post('/quizzes/:qzid/questions', ah(async (req, res) => {
    needManage(req);
    const q = loadQuiz(req);
    const d = validate(req.body, qSchema);
    const built = buildQuestion(d, null);
    const id = db.insert('tr_questions', {
      ...built, text: d.text, points: d.points || 1, explanation: d.explanation || null, answer_hint: d.answer_hint || null,
      sort_order: d.sort_order ?? ((db.value('SELECT MAX(sort_order) FROM tr_questions WHERE quiz_id = ?', q.id) || 0) + 1), active: d.active === 0 ? 0 : 1, quiz_id: q.id, created_at: T(), updated_at: T(),
    });
    audit.log(req, 'training.question.create', 'tr_course', q.course_id, `Thêm câu hỏi vào bài kiểm tra ${q.title}`);
    res.json({ id });
  }));
  const loadQuestion = (req) => { const x = db.get('SELECT * FROM tr_questions WHERE id = ? AND deleted_at IS NULL', toInt(req.params.qid)); if (!x) throw notFound('Không tìm thấy câu hỏi'); return x; };
  r.put('/questions/:qid', ah(async (req, res) => {
    needManage(req);
    const x = loadQuestion(req);
    const d = validate(req.body, qSchema, { partial: true });
    const built = buildQuestion(d, x);
    const upd = { ...built, updated_at: T() };
    for (const k of ['text', 'points', 'explanation', 'answer_hint', 'sort_order', 'active']) if (d[k] !== undefined) upd[k] = d[k];
    db.update('tr_questions', x.id, upd);
    audit.log(req, 'training.question.update', 'tr_question', x.id, 'Sửa câu hỏi bài kiểm tra');
    res.json({ ok: true });
  }));
  r.delete('/questions/:qid', ah(async (req, res) => {
    needManage(req);
    const x = loadQuestion(req);
    db.update('tr_questions', x.id, { deleted_at: T() });
    audit.log(req, 'training.question.delete', 'tr_question', x.id, 'Xóa câu hỏi bài kiểm tra');
    res.json({ ok: true });
  }));

  // ---- Ghi danh, tiến độ học viên
  r.get('/courses/:id/enrollments', (req, res) => {
    const c = loadCourse(req); needStaff(req, c);
    const rows = db.all(`SELECT e.*, u.full_name, u.username, u.title AS user_title, d.name AS department_name, eb.full_name AS enrolled_by_name
                         FROM tr_enrollments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users eb ON eb.id = e.enrolled_by
                         WHERE e.course_id = ? ${req.query.all === '1' ? '' : `AND e.status <> 'cancelled'`} ORDER BY d.sort_order, u.full_name`, c.id)
      .map((e) => ({ ...e, overdue: e.status === 'active' && e.due_date && e.due_date < today() ? 1 : 0 }));
    if (req.query.format) {
      return sendCsv(res, `hoc-vien-${c.code || c.id}.csv`, [
        { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Ngày ghi danh', key: 'enrolled_at', type: 'date' },
        { label: 'Hạn hoàn thành', key: 'due_date', type: 'date' }, { label: 'Tiến độ (%)', key: 'progress_pct', type: 'number' }, { label: 'Điểm cao nhất (%)', key: 'best_percent', type: 'number' },
        { label: 'Trạng thái', value: (e) => (e.overdue ? 'Quá hạn' : svc.ENR_STATUS[e.status]) }, { label: 'Ngày hoàn thành', key: 'completed_at', type: 'date' },
        { label: 'Xác nhận đã đọc', key: 'ack_at', type: 'date' }, { label: 'Số chứng nhận', key: 'certificate_no' },
      ], rows);
    }
    res.json(rows);
  });
  r.post('/courses/:id/enroll', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    if (c.status === 'archived') throw badRequest('Khóa học đã lưu trữ');
    const d = validate(req.body, {
      mode: { type: 'enum', values: ['department', 'position', 'users', 'all'], required: true, label: 'Cách ghi danh' },
      ids: { type: 'array', of: 'int' }, due_date: { type: 'date', label: 'Hạn hoàn thành' },
    });
    if (d.due_date && d.due_date < today()) throw badRequest('Hạn hoàn thành phải từ hôm nay trở đi');
    const uids = svc.usersFor(d.mode, d.ids);
    if (!uids.length) throw badRequest('Không có nhân sự nào phù hợp để ghi danh');
    const out = svc.enroll(c, uids, { by: req.user.id, source: d.mode, dueDate: d.due_date || null });
    if (out.ids.length && c.status === 'published') {
      notify.send(out.ids, { type: 'training.enroll', title: `Bạn được ghi danh ${c.kind === 'policy' ? 'đọc và xác nhận' : 'khóa học'}: ${c.title}`, body: d.due_date ? `Hạn hoàn thành ${svc.fmtD(d.due_date)}` : null, link: `/training/learn/${c.id}`, entity: 'tr_course', entityId: c.id, actorId: req.user.id });
    }
    audit.log(req, 'training.enroll', 'tr_course', c.id, `Ghi danh khóa ${c.title}: thêm ${out.added}, ghi danh lại ${out.reactivated}, đã có ${out.existing}`);
    res.json({ added: out.added, reactivated: out.reactivated, existing: out.existing });
  }));
  r.post('/courses/:id/self-enroll', ah(async (req, res) => {
    const c = loadCourse(req);
    if (c.status !== 'published' || !c.self_enroll) throw forbidden('Khóa học không mở tự ghi danh');
    const out = svc.enroll(c, [req.user.id], { by: req.user.id, source: 'self', dueDate: null });
    audit.log(req, 'training.self_enroll', 'tr_course', c.id, `Tự ghi danh khóa ${c.title}`);
    res.json(out);
  }));
  r.post('/courses/:id/remind', ah(async (req, res) => {
    needManage(req);
    const c = loadCourse(req);
    if (c.status !== 'published') throw badRequest('Khóa học chưa mở');
    const ids = db.all(`SELECT user_id FROM tr_enrollments WHERE course_id = ? AND status = 'active'`, c.id).map((r) => r.user_id);
    const n = notify.send(ids, { type: 'training.remind', title: `Nhắc hoàn thành ${c.kind === 'policy' ? 'đọc và xác nhận' : 'khóa học'}: ${c.title}`, link: `/training/learn/${c.id}`, entity: 'tr_course', entityId: c.id, actorId: req.user.id });
    audit.log(req, 'training.remind', 'tr_course', c.id, `Nhắc ${n} học viên chưa hoàn thành khóa ${c.title}`);
    res.json({ sent: n });
  }));
  const loadEnr = (req) => { const e = db.get('SELECT * FROM tr_enrollments WHERE id = ?', toInt(req.params.eid)); if (!e) throw notFound('Không tìm thấy ghi danh'); return e; };
  r.put('/enrollments/:eid', ah(async (req, res) => {
    needManage(req);
    const e = loadEnr(req);
    const d = validate(req.body, { due_date: { type: 'date', label: 'Hạn hoàn thành' } });
    db.update('tr_enrollments', e.id, { due_date: d.due_date || null, reminded_due: null, overdue_notified: null, updated_at: T() });
    audit.log(req, 'training.enrollment.update', 'tr_course', e.course_id, `Đổi hạn hoàn thành của học viên #${e.user_id}`);
    res.json({ ok: true });
  }));
  r.delete('/enrollments/:eid', ah(async (req, res) => {
    needManage(req);
    const e = loadEnr(req);
    if (e.status === 'completed') throw badRequest('Học viên đã hoàn thành, không hủy ghi danh');
    db.update('tr_enrollments', e.id, { status: 'cancelled', cancelled_at: T(), cancelled_by: req.user.id, updated_at: T() });
    audit.log(req, 'training.enrollment.cancel', 'tr_course', e.course_id, `Hủy ghi danh học viên #${e.user_id}`);
    res.json({ ok: true });
  }));
  r.post('/enrollments/:eid/hrm-sync', ah(async (req, res) => {
    needManage(req);
    const e = loadEnr(req);
    if (e.status !== 'completed') throw badRequest('Học viên chưa hoàn thành khóa');
    if (e.hrm_record_id) throw badRequest('Kết quả đã được ghi vào hồ sơ');
    const id = svc.syncHrm(e, req.user.id);
    if (!id) throw badRequest('Không ghi được vào hồ sơ đào tạo (module Hồ sơ chưa sẵn sàng hoặc đã tắt đồng bộ)');
    audit.log(req, 'training.hrm_sync', 'tr_course', e.course_id, `Ghi kết quả đào tạo vào hồ sơ nhân sự #${e.user_id}`);
    res.json({ hrm_record_id: id });
  }));

  // ------------------------------------------------------------------ HỌC VIÊN
  r.get('/my', (req, res) => {
    const u = req.user;
    const rows = db.all(`SELECT e.*, c.title, c.code, c.kind, c.hours, c.certificate, c.description, c.category FROM tr_enrollments e
                         JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status <> 'draft'
                         WHERE e.user_id = ? AND e.status <> 'cancelled' ORDER BY CASE e.status WHEN 'active' THEN 0 ELSE 1 END, COALESCE(e.due_date, '9999'), e.id DESC`, u.id)
      .map((e) => ({ ...e, overdue: e.status === 'active' && e.due_date && e.due_date < today() ? 1 : 0 }));
    const catalog = db.all(`SELECT c.id, c.title, c.code, c.kind, c.hours, c.description, c.category, c.default_due_days FROM tr_courses c
                            WHERE c.deleted_at IS NULL AND c.status = 'published' AND c.self_enroll = 1
                              AND NOT EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ? AND e.status <> 'cancelled') ORDER BY c.title`, u.id);
    res.json({ items: rows, catalog });
  });
  /** Nội dung khóa cho học viên: bài học, bài kiểm tra (không có câu hỏi), tiến độ của chính mình. */
  r.get('/learn/:id', (req, res) => {
    const c = loadCourse(req);
    const acc = svc.learnerAccess(req.user, c);
    if (c.status === 'draft' && !acc.staff) throw notFound('Không tìm thấy khóa học');
    if (!acc.enrolled && !acc.staff && !(c.status === 'published' && c.self_enroll)) throw forbidden('Bạn chưa được ghi danh khóa học này');
    let e = acc.enrollment && acc.enrollment.status !== 'cancelled' ? acc.enrollment : null;
    if (e) {
      db.all(`SELECT a.* FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE q.course_id = ? AND a.user_id = ? AND a.status = 'in_progress'`, c.id, req.user.id).forEach((a) => svc.expireIfNeeded(a));
      e = svc.recompute(e.id);
    }
    const done = e ? new Set(db.all('SELECT lesson_id FROM tr_lesson_done WHERE enrollment_id = ?', e.id).map((x) => x.lesson_id)) : new Set();
    const showContent = acc.content;
    const prog = e ? svc.progressOf(e) : null;
    res.json({
      course: { id: c.id, code: c.code, title: c.title, description: c.description, category: c.category, kind: c.kind, hours: c.hours, certificate: c.certificate, ack_text: c.ack_text, status: c.status, self_enroll: c.self_enroll },
      enrollment: e, enrolled: acc.enrolled, staff: acc.staff, can_ack: !!e && c.kind === 'policy' && !e.ack_at && prog && prog.beforeAck && c.status === 'published',
      lessons: svc.lessons(c.id).map((l) => ({
        id: l.id, title: l.title, kind: l.kind, required: l.required, duration_min: l.duration_min, done: done.has(l.id),
        body: showContent ? l.body : null, url: showContent ? l.url : null,
        file: showContent && l.file_id ? db.get('SELECT id, original_name, mime, size FROM files WHERE id = ? AND deleted_at IS NULL', l.file_id) : null,
      })),
      quizzes: svc.quizzes(c.id).map((q) => {
        const atts = db.all(`SELECT id, attempt_no, status, percent, passed, submitted_at, started_at, deadline_at FROM tr_attempts WHERE quiz_id = ? AND user_id = ? ORDER BY id`, q.id, req.user.id);
        const used = atts.length;
        return {
          id: q.id, title: q.title, description: q.description, time_limit_min: q.time_limit_min, max_attempts: q.max_attempts, pass_percent: q.pass_percent, required: q.required,
          question_count: q.draw_count && q.draw_count > 0 ? Math.min(q.draw_count, svc.questions(q.id).length) : svc.questions(q.id).length,
          attempts: atts, passed: atts.some((a) => a.passed === 1), in_progress: (atts.find((a) => a.status === 'in_progress') || {}).id || null,
          attempts_left: q.max_attempts ? Math.max(0, q.max_attempts - used) : null,
        };
      }),
    });
  });
  const myEnrollment = (req, c) => {
    const e = svc.enrollmentOf(c.id, req.user.id);
    if (!e || e.status === 'cancelled') throw forbidden('Bạn chưa được ghi danh khóa học này');
    if (c.status !== 'published' && e.status !== 'completed') throw badRequest('Khóa học chưa mở hoặc đã lưu trữ');
    return e;
  };
  r.post('/learn/:id/lessons/:lid/done', ah(async (req, res) => {
    const c = loadCourse(req);
    const e = myEnrollment(req, c);
    const l = db.get('SELECT * FROM tr_lessons WHERE id = ? AND course_id = ? AND deleted_at IS NULL', toInt(req.params.lid), c.id);
    if (!l) throw notFound('Không tìm thấy bài học');
    db.run('INSERT OR IGNORE INTO tr_lesson_done (enrollment_id, lesson_id, done_at) VALUES (?, ?, ?)', e.id, l.id, T());
    const fresh = svc.recompute(e.id);
    res.json({ progress_pct: fresh.progress_pct, status: fresh.status });
  }));
  r.post('/learn/:id/ack', ah(async (req, res) => {
    const c = loadCourse(req);
    if (c.kind !== 'policy') throw badRequest('Khóa học không yêu cầu xác nhận đã đọc');
    const e = myEnrollment(req, c);
    if (e.ack_at) throw badRequest('Bạn đã xác nhận');
    const p = svc.progressOf(e);
    if (!p.beforeAck) throw badRequest('Đọc hết tài liệu bắt buộc và đạt câu hỏi kiểm tra trước khi xác nhận');
    db.update('tr_enrollments', e.id, { ack_at: T(), updated_at: T() });
    const fresh = svc.recompute(e.id);
    audit.log(req, 'training.ack', 'tr_course', c.id, `Xác nhận đã đọc: ${c.title}`);
    res.json({ progress_pct: fresh.progress_pct, status: fresh.status });
  }));

  // ---- Làm bài kiểm tra (đáp án đúng KHÔNG gửi xuống trình duyệt trước khi nộp)
  r.post('/quizzes/:qzid/start', ah(async (req, res) => {
    const q = loadQuiz(req);
    const c = svc.getCourse(q.course_id);
    if (!c) throw notFound('Không tìm thấy khóa học');
    const e = myEnrollment(req, c);
    if (c.status !== 'published') throw badRequest('Khóa học chưa mở hoặc đã lưu trữ');
    const open = db.get(`SELECT * FROM tr_attempts WHERE quiz_id = ? AND user_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1`, q.id, req.user.id);
    if (open && svc.expireIfNeeded(open).status === 'in_progress') return res.json({ id: open.id, resumed: true });
    const used = db.value('SELECT COUNT(*) FROM tr_attempts WHERE quiz_id = ? AND user_id = ?', q.id, req.user.id);
    if (q.max_attempts && used >= q.max_attempts) throw badRequest(`Bạn đã dùng hết ${q.max_attempts} lượt làm bài`);
    const drawn = svc.drawQuestions(q);
    const started = new Date();
    const id = db.insert('tr_attempts', {
      quiz_id: q.id, user_id: req.user.id, enrollment_id: e.id, attempt_no: used + 1, started_at: now(started),
      deadline_at: q.time_limit_min ? now(new Date(started.getTime() + q.time_limit_min * 60000)) : null,
      status: 'in_progress', questions: JSON.stringify(drawn), answers: '{}', created_at: T(), updated_at: T(),
    });
    audit.log(req, 'training.attempt.start', 'tr_course', c.id, `Bắt đầu làm bài ${q.title} (lần ${used + 1})`);
    res.json({ id });
  }));
  const loadAttempt = (req) => { const a = svc.getAttempt(toInt(req.params.aid)); if (!a) throw notFound('Không tìm thấy bài làm'); return a; };
  /** Bài làm của học viên: đang làm thì chỉ có câu hỏi (không đáp án); đã nộp thì có kết quả, đáp án (nếu bài cho phép xem). */
  r.get('/attempts/:aid', (req, res) => {
    let a = loadAttempt(req);
    const q = svc.getQuiz(a.quiz_id) || db.get('SELECT * FROM tr_quizzes WHERE id = ?', a.quiz_id);
    const staff = svc.canGrade(req.user, q.course_id);
    if (a.user_id !== req.user.id && !staff) throw notFound('Không tìm thấy bài làm');
    if (a.user_id === req.user.id) a = svc.expireIfNeeded(a);
    const drawn = svc.parseJ(a.questions, []);
    const answers = svc.parseJ(a.answers, {});
    const course = svc.getCourse(q.course_id) || {};
    const base = {
      id: a.id, quiz: { id: q.id, title: q.title, description: q.description, time_limit_min: q.time_limit_min, pass_percent: q.pass_percent, course_id: q.course_id, course_title: course.title },
      attempt_no: a.attempt_no, status: a.status, started_at: a.started_at, deadline_at: a.deadline_at, submitted_at: a.submitted_at, server_now: T(),
      user_name: a.user_id !== req.user.id ? userName(a.user_id) : null,
    };
    if (a.status === 'in_progress') {
      if (a.user_id !== req.user.id) return res.json({ ...base, questions: [], answers: {} });
      const qs = drawn.map((d) => { const x = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id); return x ? svc.publicQuestion(x, d.opt) : null; }).filter(Boolean);
      return res.json({ ...base, questions: qs, answers });
    }
    const reveal = !!q.show_answers || staff;
    const manual = svc.parseJ(a.manual_scores, {});
    const qs = drawn.map((d) => {
      const x = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id);
      if (!x) return null;
      const pub = svc.publicQuestion(x, d.opt);
      const ans = x.type === 'short' ? (answers[x.id] || '') : svc.normAnswer(x, answers[x.id]);
      const pts = x.type === 'short' ? (manual[x.id] ?? null) : svc.autoScore(x, ans);
      return { ...pub, answer: ans, earned: pts, correct: reveal && x.type !== 'short' ? svc.parseJ(x.correct, []) : undefined, explanation: reveal ? x.explanation : undefined, answer_hint: staff ? x.answer_hint : undefined };
    }).filter(Boolean);
    res.json({ ...base, questions: qs, points: a.points, max_points: a.max_points, percent: a.percent, passed: a.passed, grade_note: a.grade_note, graded_at: a.graded_at, revealed: reveal });
  });
  r.put('/attempts/:aid/answers', ah(async (req, res) => {
    let a = loadAttempt(req);
    if (a.user_id !== req.user.id) throw notFound('Không tìm thấy bài làm');
    a = svc.expireIfNeeded(a);
    if (a.status !== 'in_progress') throw badRequest('Bài làm đã nộp hoặc hết thời gian');
    const drawn = svc.parseJ(a.questions, []);
    const inAns = (req.body || {}).answers || {};
    const answers = svc.parseJ(a.answers, {});
    for (const d of drawn) { if (inAns[d.id] === undefined) continue; const x = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id); if (x) answers[x.id] = svc.normAnswer(x, inAns[d.id]); }
    db.update('tr_attempts', a.id, { answers: JSON.stringify(answers), updated_at: T() });
    res.json({ ok: true, saved_at: T() });
  }));
  r.post('/attempts/:aid/submit', ah(async (req, res) => {
    let a = loadAttempt(req);
    if (a.user_id !== req.user.id) throw notFound('Không tìm thấy bài làm');
    a = svc.expireIfNeeded(a);
    if (a.status !== 'in_progress') return res.json({ status: a.status, percent: a.percent, passed: a.passed, late: true });
    const done = svc.submitAttempt(a, (req.body || {}).answers || {});
    const q = svc.getQuiz(a.quiz_id);
    audit.log(req, 'training.attempt.submit', 'tr_course', q ? q.course_id : null, `Nộp bài ${q ? q.title : ''} (lần ${a.attempt_no})`);
    res.json({ status: done.status, percent: done.percent, passed: done.passed });
  }));

  // ---- Chấm tự luận
  r.get('/grading', (req, res) => {
    const u = req.user;
    const gids = svc.canManage(u) ? null : svc.graderCourseIds(u.id);
    if (gids && !gids.length) return res.json([]);
    const status = req.query.status === 'graded' ? 'graded' : 'pending_grading';
    res.json(db.all(`SELECT a.id, a.status, a.submitted_at, a.attempt_no, a.percent, a.passed, a.graded_at, q.title AS quiz_title, c.id AS course_id, c.title AS course_title,
                       u.full_name AS user_name, d.name AS department_name, g.full_name AS graded_by_name
                     FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id JOIN tr_courses c ON c.id = q.course_id
                     JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users g ON g.id = a.graded_by
                     WHERE a.status = ? ${status === 'graded' ? `AND EXISTS (SELECT 1 FROM tr_questions x WHERE x.quiz_id = q.id AND x.type = 'short')` : ''}
                       ${gids ? `AND c.id IN (${gids.map(() => '?').join(',')})` : ''}
                     ORDER BY a.submitted_at ${status === 'graded' ? 'DESC' : 'ASC'} LIMIT 300`, status, ...(gids || [])));
  });
  r.post('/attempts/:aid/grade', ah(async (req, res) => {
    const a = loadAttempt(req);
    const q = svc.getQuiz(a.quiz_id) || db.get('SELECT * FROM tr_quizzes WHERE id = ?', a.quiz_id);
    if (!svc.canGrade(req.user, q.course_id)) throw forbidden('Bạn không phải người chấm của khóa học này');
    if (a.user_id === req.user.id) throw forbidden('Không tự chấm bài của chính mình');
    if (!['pending_grading', 'graded'].includes(a.status)) throw badRequest('Bài làm chưa nộp');
    const scores = (req.body || {}).scores || {};
    const drawn = svc.parseJ(a.questions, []);
    const manual = svc.parseJ(a.manual_scores, {});
    for (const d of drawn) {
      const x = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id);
      if (!x || x.type !== 'short' || scores[x.id] === undefined || scores[x.id] === null || scores[x.id] === '') continue;
      const v = Number(scores[x.id]);
      if (!Number.isFinite(v) || v < 0 || v > Number(x.points)) throw badRequest(`Điểm câu tự luận phải từ 0 đến ${x.points}`);
      manual[x.id] = Math.round(v * 100) / 100;
    }
    const note = (req.body || {}).note ? String(req.body.note).slice(0, 2000) : null;
    const g = svc.gradeAttempt({ ...a, manual_scores: JSON.stringify(manual) }, q);
    db.update('tr_attempts', a.id, { manual_scores: JSON.stringify(manual), ...g, graded_by: req.user.id, graded_at: g.status === 'graded' ? T() : null, grade_note: note, updated_at: T() });
    if (a.enrollment_id) svc.recompute(a.enrollment_id);
    if (g.status === 'graded') notify.send([a.user_id], { type: 'training.graded', title: `Đã có kết quả bài kiểm tra: ${q.title}`, body: `Điểm ${g.percent}%, ${g.passed ? 'đạt' : 'chưa đạt'}`, link: `/training/attempts/${a.id}`, entity: 'tr_course', entityId: q.course_id, actorId: req.user.id });
    audit.log(req, 'training.attempt.grade', 'tr_course', q.course_id, `Chấm tự luận bài ${q.title} của học viên #${a.user_id}`);
    res.json({ status: g.status, percent: g.percent, passed: g.passed });
  }));

  // ---- Chứng nhận
  r.get('/enrollments/:eid/certificate', (req, res) => {
    const e = loadEnr(req);
    if (e.user_id !== req.user.id && !svc.canManage(req.user)) throw notFound('Không tìm thấy chứng nhận');
    const c = svc.getCourse(e.course_id) || db.get('SELECT * FROM tr_courses WHERE id = ?', e.course_id);
    if (e.status !== 'completed' || !c.certificate || !e.certificate_no) throw badRequest('Chưa có chứng nhận hoàn thành cho khóa học này');
    const u = db.get(`SELECT u.full_name, u.title, d.name AS department_name, p.name AS position_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                      LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?`, e.user_id) || {};
    const tpl = svc.certTemplate();
    if (!tpl.signer_name) tpl.signer_name = userName(rbac.directorId()) || '';
    res.json({
      template: tpl,
      data: {
        ho_ten: u.full_name, chuc_danh: u.title || u.position_name || '', phong: u.department_name || '', khoa_hoc: c.title, so_gio: c.hours ? String(c.hours).replace('.', ',') : '',
        ket_qua: e.best_percent !== null && e.best_percent !== undefined ? `${String(e.best_percent).replace('.', ',')}%, đạt` : 'Hoàn thành',
        ngay_hoan_thanh: svc.fmtD(String(e.completed_at).slice(0, 10)), so_chung_nhan: e.certificate_no, co_quan: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      },
      org: { name: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'), parent: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới') },
      completed_at: e.completed_at, certificate_no: e.certificate_no,
    });
  });

  // ------------------------------------------------------------------ BÁO CÁO (người, phòng, khóa)
  function scope(u, deptId) {
    if (svc.canManage(u)) return deptId ? [...rbac.withDescendants([deptId])] : null;
    const mine = u.managedDeptIds || [];
    if (!mine.length) return 'self';
    if (deptId) { if (!mine.includes(deptId)) throw forbidden('Bạn chỉ xem báo cáo của phòng mình phụ trách'); return [deptId]; }
    return mine;
  }
  r.get('/reports', (req, res) => {
    const u = req.user;
    const by = ['person', 'department', 'course', 'detail'].includes(req.query.by) ? req.query.by : 'course';
    const year = toInt(req.query.year);
    const sc = scope(u, toInt(req.query.department_id));
    const where = [`e.status <> 'cancelled'`, 'c.deleted_at IS NULL', 'uu.deleted_at IS NULL']; const params = [];
    if (year) { where.push('substr(e.enrolled_at, 1, 4) = ?'); params.push(String(year)); }
    if (sc === 'self') { where.push('e.user_id = ?'); params.push(u.id); } else if (sc) { where.push(`uu.department_id IN (${sc.map(() => '?').join(',')})`); params.push(...sc); }
    const cid = toInt(req.query.course_id);
    if (cid) { where.push('c.id = ?'); params.push(cid); }
    const td = today();
    const base = `FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id JOIN users uu ON uu.id = e.user_id LEFT JOIN departments d ON d.id = uu.department_id WHERE ${where.join(' AND ')}`;
    const agg = `COUNT(*) AS enrolled, SUM(CASE WHEN e.status = 'completed' THEN 1 ELSE 0 END) AS completed,
                 SUM(CASE WHEN e.status = 'active' THEN 1 ELSE 0 END) AS in_progress,
                 SUM(CASE WHEN e.status = 'active' AND e.due_date < '${td}' THEN 1 ELSE 0 END) AS overdue,
                 ROUND(AVG(e.best_percent), 1) AS avg_score, SUM(CASE WHEN e.status = 'completed' THEN COALESCE(c.hours, 0) ELSE 0 END) AS hours`;
    let rows; let cols;
    if (by === 'course') {
      rows = db.all(`SELECT c.id, c.code, c.title, c.kind, c.hours AS course_hours, ${agg} ${base} GROUP BY c.id ORDER BY c.title`, ...params);
      cols = [{ label: 'Mã khóa', key: 'code' }, { label: 'Khóa học', key: 'title' }, { label: 'Loại', value: (x) => svc.COURSE_KINDS[x.kind] }, { label: 'Số giờ', key: 'course_hours', type: 'number' }];
    } else if (by === 'department') {
      rows = db.all(`SELECT d.id, COALESCE(d.name, '(Chưa xếp phòng)') AS name, COUNT(DISTINCT e.user_id) AS people, ${agg} ${base} GROUP BY d.id ORDER BY d.sort_order, d.name`, ...params);
      cols = [{ label: 'Phòng', key: 'name' }, { label: 'Số người tham gia', key: 'people', type: 'number' }];
    } else if (by === 'person') {
      rows = db.all(`SELECT uu.id, uu.full_name, d.name AS department_name, ${agg} ${base} GROUP BY uu.id ORDER BY d.sort_order, uu.full_name`, ...params);
      cols = [{ label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }];
    } else {
      rows = db.all(`SELECT e.id, uu.full_name, d.name AS department_name, c.title, c.kind, c.hours, e.enrolled_at, e.due_date, e.status, e.progress_pct, e.best_percent, e.completed_at, e.ack_at, e.certificate_no,
                     CASE WHEN e.status = 'active' AND e.due_date < '${td}' THEN 1 ELSE 0 END AS overdue ${base} ORDER BY d.sort_order, uu.full_name, c.title LIMIT 5000`, ...params);
      cols = [{ label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Khóa học', key: 'title' }, { label: 'Số giờ', key: 'hours', type: 'number' },
        { label: 'Ngày ghi danh', key: 'enrolled_at', type: 'date' }, { label: 'Hạn hoàn thành', key: 'due_date', type: 'date' }, { label: 'Tiến độ (%)', key: 'progress_pct', type: 'number' },
        { label: 'Điểm cao nhất (%)', key: 'best_percent', type: 'number' }, { label: 'Trạng thái', value: (x) => (x.overdue ? 'Quá hạn' : svc.ENR_STATUS[x.status]) },
        { label: 'Ngày hoàn thành', key: 'completed_at', type: 'date' }, { label: 'Xác nhận đã đọc', key: 'ack_at', type: 'date' }, { label: 'Số chứng nhận', key: 'certificate_no' }];
    }
    if (by !== 'detail') {
      rows.forEach((x) => { x.rate = x.enrolled ? Math.round((x.completed / x.enrolled) * 1000) / 10 : null; });
      cols.push({ label: 'Số lượt ghi danh', key: 'enrolled', type: 'number' }, { label: 'Hoàn thành', key: 'completed', type: 'number' }, { label: 'Đang học', key: 'in_progress', type: 'number' },
        { label: 'Quá hạn', key: 'overdue', type: 'number' }, { label: 'Tỷ lệ hoàn thành (%)', key: 'rate', type: 'number' }, { label: 'Điểm trung bình (%)', key: 'avg_score', type: 'number' },
        { label: 'Số giờ đã hoàn thành', key: 'hours', type: 'number' });
    }
    if (req.query.format) return sendCsv(res, `bao-cao-dao-tao-${by}${year ? `-${year}` : ''}.csv`, cols, rows);
    res.json({ by, rows, scope: sc === 'self' ? 'self' : (sc ? 'departments' : 'all') });
  });
}

module.exports = { buildRoutes };
