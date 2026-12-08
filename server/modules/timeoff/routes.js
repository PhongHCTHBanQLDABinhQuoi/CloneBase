'use strict';
/** API module Nghỉ phép – Công tác, gắn tại /api/timeoff. */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

function buildRoutes(r, ctx) {
  const { db, rbac, audit, notify, files, settings } = ctx;
  const svc = ctx.timeoffService;
  const { PERM, PARTS, STATUS, fmtD, fmtN, round2 } = svc;
  const T = () => now();

  // :id chỉ nhận số — đường dẫn tĩnh chuyển sang route tiếp theo
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý nghỉ phép) được thực hiện'); };
  const yearOf = (v) => { const y = toInt(v); return y && y > 2000 && y < 2200 ? y : Number(today().slice(0, 4)); };
  const loadReq = (req) => {
    const x = svc.get(toInt(req.params.id));
    if (!x) throw notFound('Không tìm thấy đơn');
    if (!svc.canView(req.user, x)) throw forbidden('Bạn không có quyền xem đơn này');
    return x;
  };
  const notifyReq = (x, ids, title, body, actorId, type = 'timeoff') => notify.send(ids, {
    type, title, body, link: `/timeoff/${x.id}`, entity: 'timeoff_request', entityId: x.id, actorId,
  });

  // ================================================================ LOẠI NGHỈ / VẮNG
  r.get('/types', (req, res) => {
    const all = req.query.all === '1';
    const rows = db.all(`SELECT t.*, u.full_name AS approver_user_name FROM to_types t LEFT JOIN users u ON u.id = t.approver_user_id
                         WHERE t.deleted_at IS NULL ${all ? '' : 'AND t.active = 1'} ORDER BY t.sort_order, t.id`);
    res.json(rows);
  });
  const typeSchema = {
    code: { type: 'string', required: true, max: 20, pattern: /^[A-Za-z0-9_.-]+$/, label: 'Mã loại' },
    name: { type: 'string', required: true, max: 200, label: 'Tên loại' },
    description: { type: 'string', max: 3000 }, note: { type: 'string', max: 3000 },
    kind: { type: 'enum', values: ['leave', 'business'], label: 'Nhóm' },
    paid: { type: 'bool' }, deduct_annual: { type: 'bool' }, counts_as_working: { type: 'bool' }, require_attachment: { type: 'bool' },
    allow_urgent: { type: 'bool' }, active: { type: 'bool' },
    advance_days: { type: 'int', min: 0, max: 60, label: 'Số ngày làm việc phải nộp trước' },
    approver_rule: { type: 'enum', values: Object.keys(svc.RULES), label: 'Người duyệt' },
    approver_user_id: { type: 'int' }, max_days: { type: 'number', min: 0, max: 400 },
    color: { type: 'enum', values: ['blue', 'green', 'orange', 'red', 'gray', 'violet', 'cyan'] }, sort_order: { type: 'int' },
    allow_hourly: { type: 'bool' }, fund_mode: { type: 'enum', values: Object.keys(svc.FUND_MODES), label: 'Cách trừ quỹ phép' },
    max_per_month: { type: 'int', min: 1, max: 100, label: 'Số đơn tối đa mỗi tháng' },
    late_policy: { type: 'enum', values: ['block', 'warn'], label: 'Xử lý nộp muộn' },
  };
  /** Đồng bộ cờ deduct_annual (tương thích module khác) với cách trừ quỹ. */
  function normFund(data, cur = null) {
    if (data.fund_mode) data.deduct_annual = data.fund_mode === 'pool' ? 1 : 0;
    else if (data.deduct_annual !== undefined && data.deduct_annual !== null) {
      data.fund_mode = data.deduct_annual ? 'pool' : (cur && cur.fund_mode === 'comp' ? 'comp' : 'none');
    }
    if (data.late_policy === null) data.late_policy = 'block';
    return data;
  }
  r.post('/types', ah(async (req, res) => {
    needManage(req);
    const data = normFund(validate(req.body, typeSchema));
    if (data.approver_rule === 'user' && !data.approver_user_id) throw badRequest('Chọn người duyệt chỉ định');
    data.code = data.code.toUpperCase();
    if (db.get('SELECT 1 FROM to_types WHERE code = ?', data.code)) throw badRequest('Mã loại đã tồn tại');
    const id = db.insert('to_types', { kind: 'leave', approver_rule: 'duration', advance_days: 0, ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'timeoff_type.create', 'timeoff_type', id, `Thêm loại nghỉ ${data.code} – ${data.name}`, data);
    res.json({ id });
  }));
  r.put('/types/:tid', ah(async (req, res) => {
    needManage(req);
    const t = db.get('SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại nghỉ');
    const data = normFund(validate(req.body, typeSchema, { partial: true }), t);
    if (data.code) {
      data.code = data.code.toUpperCase();
      if (data.code !== t.code && db.get('SELECT 1 FROM to_requests WHERE type_id = ?', t.id)) throw badRequest('Loại đã có đơn sử dụng, không đổi mã được');
      if (data.code !== t.code && db.get('SELECT 1 FROM to_types WHERE code = ? AND id <> ?', data.code, t.id)) throw badRequest('Mã loại đã tồn tại');
    }
    if ((data.approver_rule || t.approver_rule) === 'user' && !(data.approver_user_id || t.approver_user_id)) throw badRequest('Chọn người duyệt chỉ định');
    db.update('to_types', t.id, { ...data, updated_at: T() });
    audit.log(req, 'timeoff_type.update', 'timeoff_type', t.id, `Sửa loại nghỉ ${t.code} – ${t.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/types/:tid', ah(async (req, res) => {
    needManage(req);
    const t = db.get('SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại nghỉ');
    const used = db.get('SELECT 1 FROM to_requests WHERE type_id = ? AND deleted_at IS NULL', t.id);
    if (used) db.update('to_types', t.id, { active: 0, updated_at: T() });
    else db.update('to_types', t.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, used ? 'timeoff_type.deactivate' : 'timeoff_type.delete', 'timeoff_type', t.id, `${used ? 'Ngừng sử dụng' : 'Xóa'} loại nghỉ ${t.code} – ${t.name}`);
    res.json({ ok: true, deactivated: !!used });
  }));

  // ================================================================ CẤU HÌNH
  // carry_expiry: hạn dùng phép tồn năm trước 'DD/MM' (VD '31/03'), để trống = không giới hạn
  const SETTING_KEYS = svc.SETTING_DEFAULTS;
  r.get('/settings', (req, res) => {
    const out = {};
    for (const k of Object.keys(SETTING_KEYS)) out[k] = svc.cfg(k);
    out.funds = svc.FUNDS;
    res.json(out);
  });
  r.put('/settings', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, {
      annual_base: { type: 'number', min: 0, max: 30, label: 'Số ngày phép năm cơ bản' },
      seniority_step_years: { type: 'int', min: 0, max: 20, label: 'Số năm để tăng 01 ngày phép' },
      urgent_late_days: { type: 'int', min: 0, max: 30, label: 'Hạn nộp bổ sung đơn nghỉ đột xuất' },
      carry_expiry: { type: 'string', max: 10, label: 'Hạn dùng phép tồn năm trước' },
      hours_per_day: { type: 'number', min: 1, max: 24, label: 'Số giờ chuẩn mỗi ngày' },
      hour_rounding: { type: 'int', min: 0, max: 60, label: 'Bước làm tròn nghỉ theo giờ (phút)' },
      work_start: { type: 'string', pattern: HM, label: 'Giờ bắt đầu làm việc' }, work_end: { type: 'string', pattern: HM, label: 'Giờ kết thúc làm việc' },
      break_start: { type: 'string', pattern: HM, label: 'Bắt đầu nghỉ trưa' }, break_end: { type: 'string', pattern: HM, label: 'Kết thúc nghỉ trưa' },
      accrual_mode: { type: 'enum', values: ['annual', 'monthly'], label: 'Chính sách cấp phép năm' },
      carry_max: { type: 'number', min: 0, max: 60, label: 'Trần phép tồn chuyển sang năm sau' },
      deduct_order: { type: 'array', label: 'Thứ tự trừ quỹ' },
      comp_expiry_months: { type: 'int', min: 0, max: 60, label: 'Hạn dùng nghỉ bù (tháng)' },
    }, { partial: true });
    if (data.hour_rounding !== undefined && data.hour_rounding !== null && ![0, 5, 10, 15, 20, 30, 60].includes(data.hour_rounding)) throw badRequest('Bước làm tròn nghỉ theo giờ chọn 15 hoặc 30 phút (hoặc 0, 5, 10, 20, 60)');
    if (data.deduct_order !== undefined) {
      const list = (data.deduct_order || []).map(String).filter((k) => svc.FUNDS[k]);
      if (!list.length) throw badRequest('Thứ tự trừ quỹ phải có ít nhất một quỹ');
      data.deduct_order = [...new Set(list)];
    }
    const ws = data.work_start || svc.cfg('work_start'); const we = data.work_end || svc.cfg('work_end');
    const bs = data.break_start || svc.cfg('break_start'); const be = data.break_end || svc.cfg('break_end');
    if (!(ws < bs && bs < be && be < we)) throw badRequest('Khung giờ làm việc không hợp lệ: giờ bắt đầu < nghỉ trưa từ < nghỉ trưa đến < giờ kết thúc');
    const modeChanged = data.accrual_mode && data.accrual_mode !== svc.cfg('accrual_mode');
    if (data.carry_expiry !== undefined && data.carry_expiry !== null && data.carry_expiry !== '') {
      const e = svc.parseExpiry(data.carry_expiry);
      if (!e) throw badRequest('Hạn dùng phép tồn năm trước nhập dạng ngày/tháng, ví dụ 31/03 (để trống nếu không giới hạn)');
      data.carry_expiry = `${String(e.d).padStart(2, '0')}/${String(e.m).padStart(2, '0')}`;
    }
    if (data.carry_expiry === null) data.carry_expiry = '';
    for (const [k, v] of Object.entries(data)) if (v !== null || k === 'carry_max') settings.set(`timeoff.${k}`, v, req.user.id);
    let accrual = null;
    if (modeChanged) accrual = svc.runAccrual(req.user.id);
    audit.log(req, 'timeoff.settings', 'settings', null, 'Cập nhật cấu hình nghỉ phép', data);
    res.json({ ok: true, accrual });
  }));

  // ================================================================ ĐƠN: XEM TRƯỚC / TẠO / DANH SÁCH
  const reqSchema = {
    type_id: { type: 'int', required: true, label: 'Loại nghỉ / vắng mặt' },
    unit: { type: 'enum', values: ['day', 'hour'], label: 'Đơn vị nghỉ' },
    from_date: { type: 'date', required: true, label: 'Từ ngày' }, from_part: { type: 'enum', values: Object.keys(PARTS), label: 'Buổi bắt đầu' },
    to_date: { type: 'date', label: 'Đến ngày' }, to_part: { type: 'enum', values: Object.keys(PARTS), label: 'Buổi kết thúc' },
    from_time: { type: 'string', pattern: HM, label: 'Từ giờ' }, to_time: { type: 'string', pattern: HM, label: 'Đến giờ' },
    is_urgent: { type: 'bool' },
    reason: { type: 'string', required: true, max: 3000, label: 'Lý do / nội dung' },
    location: { type: 'string', max: 500 }, handover_user_id: { type: 'int' }, handover_note: { type: 'string', max: 2000 },
    file_ids: { type: 'array', of: 'int' },
  };
  const approverInfo = (p) => ({
    approver_id: p.approver.approverId, approver_name: svc.nameOf(p.approver.approverId),
    approver_level: p.approver.level, approver_basis: p.approver.basis, self_approve: p.approver.selfApprove,
  });
  const dayDates = (days) => days.map((d) => d.date);
  /** Sự kiện liên module sau khi đơn được duyệt (không chứa lý do nghỉ). */
  const emitApproved = (x, actorId) => {
    if (!ctx.events) return;
    ctx.events.emit('timeoff.approved', {
      id: x.id, type: 'timeoff_request', title: `${svc.nameOf(x.user_id)} – ${x.type_name}`, actor_id: actorId, user_id: x.user_id,
      department_id: x.department_id, type_code: x.type_code, kind: x.kind, unit: x.unit || 'day', from_date: x.from_date, to_date: x.to_date,
      from_part: x.from_part, to_part: x.to_part, from_time: x.from_time || null, to_time: x.to_time || null, days: x.days, hours: x.hours ?? null,
      counts_as_working: x.counts_as_working, paid: x.paid, self_registered: x.self_registered,
    });
  };

  /** Xem trước: số ngày, người duyệt, phân bổ quỹ, cảnh báo / lỗi (không lưu). */
  r.get('/preview', (req, res) => {
    const q = req.query;
    const input = {
      type_id: toInt(q.type_id), unit: q.unit === 'hour' ? 'hour' : 'day', from_date: q.from_date, to_date: q.to_date || q.from_date, from_part: q.from_part, to_part: q.to_part,
      from_time: q.from_time || null, to_time: q.to_time || null,
      is_urgent: q.is_urgent === '1' || q.is_urgent === 'true', location: q.location || 'x', handover_user_id: toInt(q.handover_user_id),
      file_ids: q.has_files === '1' ? [0] : [],
    };
    const excludeId = toInt(q.exclude_id) || 0;
    // user_id: xem trước đơn tạo hộ (quyền quản lý nghỉ phép)
    let uid = req.user.id;
    if (q.user_id && toInt(q.user_id) !== req.user.id) {
      if (!svc.canManage(req.user)) return res.json({ ok: false, error: 'Chỉ Phòng Hành chính - Tổng hợp được tạo hộ đơn' });
      uid = toInt(q.user_id);
    }
    if (excludeId) {
      const ex = svc.get(excludeId);
      if (!ex || ex.user_id !== uid) return res.json({ ok: false, error: 'Không tìm thấy đơn đang sửa' });
    }
    try {
      const p = svc.plan(uid, input, { excludeId, hasFiles: q.has_files === '1', relax: uid !== req.user.id && q.relax !== '0' });
      const periodWarn = svc.assertPeriod(req.user, dayDates(p.days), excludeId ? 'sửa' : 'tạo');
      const bal = p.fundMode === 'pool' ? Object.keys(p.perYear).map((y) => svc.balance(uid, Number(y), { excludeId })) : [];
      res.json({
        ok: true, days: p.total, day_list: p.days, return_date: p.returnDate, urgent_deadline: p.deadline, warnings: [...p.warnings, ...(periodWarn ? [periodWarn] : [])],
        ...approverInfo(p), balances: bal, unit: p.unit, hours: p.hours, raw_minutes: p.span ? p.span.raw_minutes : null, is_late: p.isLate,
        fund_mode: p.fundMode, allocation: p.allocation, allocation_text: svc.allocationText(p.allocation),
        comp: p.fundMode === 'comp' || (p.fundMode === 'pool' && svc.fundOrder('pool').includes('comp')) ? svc.compBalance(uid, { excludeId }) : null,
      });
    } catch (e) {
      if (!e.status || e.status >= 500) throw e;
      res.json({ ok: false, error: e.message });
    }
  });

  /**
   * Tạo đơn cho người dùng target (chính mình, hoặc Phòng HCTH tạo hộ). Gửi thông báo, ghi nhật ký, phân bổ quỹ phép.
   * Trả về { id, x, p }.
   */
  function createRequest(req, target, data, { relax = false } = {}) {
    const me = req.user;
    const onBehalf = target.id !== me.id;
    const p = svc.plan(target.id, data, { relax });
    const periodWarn = svc.assertPeriod(me, dayDates(p.days), 'tạo');
    if (periodWarn) p.warnings.push(periodWarn);
    const t = T();
    const self = p.approver.selfApprove;
    const id = db.tx(() => {
      const rid = db.insert('to_requests', {
        user_id: target.id, department_id: target.department_id || null, type_id: p.type.id, type_code: p.type.code, type_name: p.type.name, kind: p.type.kind,
        paid: p.type.paid, deduct_annual: p.fundMode === 'pool' ? 1 : 0, counts_as_working: p.type.counts_as_working, fund_mode: p.fundMode,
        unit: p.unit, from_time: p.fromTime, to_time: p.toTime, hours: p.hours, is_late: p.isLate ? 1 : 0,
        from_date: p.from, from_part: p.fromPart, to_date: p.to, to_part: p.toPart, days: p.total, return_date: p.returnDate,
        is_urgent: p.urgent ? 1 : 0, urgent_deadline: p.deadline, reason: data.reason, location: data.location || null,
        handover_user_id: data.handover_user_id || null, handover_note: data.handover_note || null,
        status: self ? 'approved' : 'pending', approver_id: p.approver.approverId, approver_level: p.approver.level, approver_basis: p.approver.basis,
        decided_by: self ? target.id : null, decided_at: self ? t : null,
        decision_note: self ? 'Giám đốc tự đăng ký; ghi nhận, Phòng HCTH tổng hợp báo cáo UBND phường Bình Quới' : null,
        self_registered: self ? 1 : 0, created_by: me.id, created_at: t, updated_at: t,
      });
      svc.saveDays(rid, target.id, p.days);
      svc.saveAllocations(rid, target.id, p.allocation);
      if (data.file_ids && data.file_ids.length) files.attach(me, data.file_ids, 'timeoff_request', rid);
      const alloc = p.allocation.length ? `; trừ ${svc.allocationText(p.allocation)}` : '';
      svc.hist(rid, me.id, 'create', `${onBehalf ? `tạo hộ đơn cho ${target.full_name}: ` : 'nộp đơn '}${p.type.name}${p.urgent ? ' (nghỉ đột xuất, nộp bổ sung)' : ''}${p.isLate ? ' (nộp muộn)' : ''}, ${p.unit === 'hour' ? `${svc.fmtH(p.hours)} = ` : ''}${fmtN(p.total)} ngày; người duyệt: ${svc.nameOf(p.approver.approverId)}${alloc}`);
      if (self) {
        svc.hist(rid, me.id, 'self', 'Giám đốc tự đăng ký, hệ thống ghi nhận đã duyệt');
        svc.ledgerForRequest({ id: rid, user_id: target.id, type_name: p.type.name }, 'deduct', me.id);
      }
      return rid;
    });
    const x = svc.get(id);
    const desc = svc.describe(x);
    const who = onBehalf ? `${me.full_name} (tạo hộ cho ${target.full_name})` : me.full_name;
    if (self) {
      notifyReq(x, [...svc.hrIds(), x.handover_user_id], `Giám đốc ${target.full_name} đăng ký ${p.type.name.toLowerCase()}`, `${desc}. Đề nghị Phòng HCTH tổng hợp báo cáo UBND phường.`, me.id, 'timeoff.self');
      emitApproved(x, me.id);
    } else {
      svc.notifyApprover(x, p.approver.approverId, `${who} gửi đơn ${p.type.name.toLowerCase()} chờ bạn duyệt`, `${desc}${p.urgent ? ', NGHỈ ĐỘT XUẤT' : ''}${p.isLate ? ', NỘP MUỘN' : ''}`, me.id, 'timeoff.submit');
      if (p.urgent) notifyReq(x, svc.hrIds(), `Nghỉ đột xuất: ${target.full_name}`, desc, me.id, 'timeoff.urgent');
      if (x.handover_user_id) notifyReq(x, [x.handover_user_id], `${target.full_name} đề nghị bạn nhận bàn giao công việc`, `${desc} (chờ duyệt)`, me.id, 'timeoff.handover');
    }
    if (onBehalf) notifyReq(x, [target.id], `${me.full_name} đã tạo hộ đơn ${p.type.name.toLowerCase()} cho bạn`, desc, me.id, 'timeoff.on_behalf');
    audit.log(req, onBehalf ? 'timeoff.create_on_behalf' : 'timeoff.create', 'timeoff_request', id, `${onBehalf ? `Tạo hộ đơn cho ${target.full_name}` : 'Nộp đơn'}: ${desc}`,
      { status: x.status, approver_id: x.approver_id, urgent: p.urgent, user_id: target.id, relax, late: p.isLate, period_override: !!periodWarn });
    return { id, x, p };
  }
  const targetUser = (uid) => {
    const u = db.get(`SELECT id, full_name, department_id, status FROM users WHERE id = ? AND deleted_at IS NULL`, uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    if (u.status !== 'active') throw badRequest(`${u.full_name} không còn hoạt động`);
    return u;
  };

  // user_id: tạo hộ cho người khác (quyền quản lý nghỉ phép); relax_deadline: bỏ kiểm tra thời hạn nộp (chỉ khi tạo hộ)
  r.post('/requests', ah(async (req, res) => {
    const data = validate(req.body, { ...reqSchema, user_id: { type: 'int' }, relax_deadline: { type: 'bool' } });
    const me = req.user;
    let target = me;
    if (data.user_id && data.user_id !== me.id) { needManage(req); target = targetUser(data.user_id); }
    const relax = target.id !== me.id && data.relax_deadline !== 0;
    const { id, x, p } = createRequest(req, target, data, { relax });
    res.json({ id, status: x.status, days: p.total, hours: p.hours, approver_id: x.approver_id, approver_name: svc.nameOf(x.approver_id), warnings: p.warnings, user_id: target.id, allocation: p.allocation });
  }));

  /** Tạo hộ đơn hàng loạt cho nhiều người (quyền quản lý nghỉ phép) — từng người kiểm tra riêng, báo kết quả từng người. */
  r.post('/requests/bulk', ah(async (req, res) => {
    needManage(req);
    const schema = { ...reqSchema, user_ids: { type: 'array', of: 'int', required: true, label: 'Danh sách nhân sự' }, relax_deadline: { type: 'bool' } };
    delete schema.file_ids;
    const data = validate(req.body, schema);
    const ids = [...new Set(data.user_ids)];
    if (!ids.length) throw badRequest('Chưa chọn nhân sự');
    if (ids.length > 300) throw badRequest('Mỗi lần tạo tối đa 300 đơn');
    const results = [];
    for (const uid of ids) {
      let name = svc.nameOf(uid);
      try {
        const target = targetUser(uid);
        name = target.full_name;
        const input = { ...data, handover_user_id: data.handover_user_id === uid ? null : data.handover_user_id };
        const { id, x, p } = createRequest(req, target, input, { relax: target.id !== req.user.id && data.relax_deadline !== 0 });
        results.push({ user_id: uid, name, ok: true, id, status: x.status, days: p.total, approver_name: svc.nameOf(x.approver_id), warnings: p.warnings });
      } catch (e) {
        if (!e.status || e.status >= 500) console.error('[timeoff] bulk', uid, e);
        results.push({ user_id: uid, name, ok: false, error: e.status && e.status < 500 ? e.message : 'Lỗi hệ thống' });
      }
    }
    const created = results.filter((x) => x.ok).length;
    audit.log(req, 'timeoff.bulk_create', 'timeoff_request', null, `Tạo hộ đơn hàng loạt: ${created}/${results.length} người`, { created, failed: results.length - created });
    res.json({ total: results.length, created, failed: results.length - created, results });
  }));

  function listQuery(user, q) {
    const where = ['r.deleted_at IS NULL']; const params = [];
    const scope = q.scope || '';
    if (scope === 'all') {
      if (!svc.canViewAll(user)) throw forbidden('Bạn không có quyền xem toàn bộ đơn của cơ quan');
    } else {
      const vis = svc.visibleWhere(user);
      where.push(vis.where); params.push(...vis.params);
    }
    switch (scope) {
      case 'mine': where.push('r.user_id = ?'); params.push(user.id); break;
      case 'approve': {
        // Đơn tôi duyệt + đơn đang chờ người đã ủy quyền cho tôi duyệt (ctx.delegation), trừ đơn của chính tôi
        const ps = svc.principalsOf(user.id);
        where.push(`(r.approver_id = ? OR r.decided_by = ?${ps.length ? ` OR (r.status = 'pending' AND r.user_id <> ? AND r.approver_id IN (${ps.map(() => '?').join(',')}))` : ''})`);
        params.push(user.id, user.id, ...(ps.length ? [user.id, ...ps] : []));
        break;
      }
      case 'dept':
        if (!user.managedDeptIds.length) where.push('0');
        else { where.push(`r.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`); params.push(...user.managedDeptIds); }
        break;
      default: break;
    }
    if (q.status) { where.push('r.status = ?'); params.push(String(q.status)); }
    if (q.type_id) { where.push('r.type_id = ?'); params.push(toInt(q.type_id)); }
    if (q.kind) { where.push('r.kind = ?'); params.push(String(q.kind)); }
    if (q.unit === 'hour' || q.unit === 'day') { where.push('r.unit = ?'); params.push(q.unit); }
    if (q.user_id) { where.push('r.user_id = ?'); params.push(toInt(q.user_id)); }
    if (q.department_id) { where.push('r.department_id = ?'); params.push(toInt(q.department_id)); }
    if (q.from) { where.push('r.to_date >= ?'); params.push(String(q.from)); }
    if (q.to) { where.push('r.from_date <= ?'); params.push(String(q.to)); }
    if (q.year) { where.push('(substr(r.from_date,1,4) = ? OR substr(r.to_date,1,4) = ?)'); params.push(String(q.year), String(q.year)); }
    if (q.q) { where.push('(u.full_name LIKE ? OR r.reason LIKE ? OR r.location LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT r.*, u.full_name AS user_name, u.avatar_color, d.name AS department_name, a.full_name AS approver_name,
      h.full_name AS handover_name,
      CASE WHEN r.decided_on_behalf_of IS NOT NULL AND dc.full_name IS NOT NULL THEN dc.full_name || ' (thay mặt ' || COALESCE(dob.full_name, '') || ')' ELSE dc.full_name END AS decided_by_name,
      t.color AS type_color, cb.full_name AS created_by_name,
      (SELECT COUNT(*) FROM files f WHERE f.entity = 'timeoff_request' AND f.entity_id = r.id AND f.deleted_at IS NULL) AS file_count
    FROM to_requests r JOIN users u ON u.id = r.user_id LEFT JOIN departments d ON d.id = r.department_id
    LEFT JOIN users a ON a.id = r.approver_id LEFT JOIN users h ON h.id = r.handover_user_id LEFT JOIN users dc ON dc.id = r.decided_by
    LEFT JOIN users dob ON dob.id = r.decided_on_behalf_of LEFT JOIN users cb ON cb.id = r.created_by
    LEFT JOIN to_types t ON t.id = r.type_id WHERE ${where}`;

  r.get('/requests', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const limit = Math.min(3000, toInt(req.query.limit) || 1000);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.from_date DESC, r.id DESC LIMIT ${limit}`, ...params);
    // Đơn tôi được duyệt thay theo ủy quyền
    const ps = new Set(svc.principalsOf(req.user.id));
    for (const x of rows) x.on_behalf_of = x.status === 'pending' && x.approver_id !== req.user.id && x.user_id !== req.user.id && ps.has(x.approver_id) ? x.approver_id : null;
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, 'danh-sach-don-nghi-phep-cong-tac.csv', [
        { label: 'Số đơn', key: 'id' }, { label: 'Họ và tên', key: 'user_name' }, { label: 'Phòng', key: 'department_name' },
        { label: 'Loại', key: 'type_name' },
        { label: 'Từ ngày', value: (x) => (x.unit === 'hour' ? `${fmtD(x.from_date)} ${x.from_time}` : `${fmtD(x.from_date)} ${PARTS[x.from_part]}`) },
        { label: 'Đến ngày', value: (x) => (x.unit === 'hour' ? `${fmtD(x.to_date)} ${x.to_time}` : `${fmtD(x.to_date)} ${PARTS[x.to_part]}`) },
        { label: 'Số giờ', value: (x) => (x.unit === 'hour' ? fmtN(x.hours) : '') }, { label: 'Số ngày', value: (x) => fmtN(x.days) },
        { label: 'Tính ngày làm việc thực tế', value: (x) => (x.counts_as_working ? 'Có' : 'Không') },
        { label: 'Nghỉ đột xuất', value: (x) => (x.is_urgent ? 'Có' : '') }, { label: 'Nộp muộn', value: (x) => (x.is_late ? 'Có' : '') },
        { label: 'Lý do / nội dung', key: 'reason' }, { label: 'Địa điểm', key: 'location' },
        { label: 'Người nhận bàn giao', key: 'handover_name' }, { label: 'Người duyệt', key: 'approver_name' },
        { label: 'Trạng thái', value: (x) => STATUS[x.status] }, { label: 'Ngày duyệt', key: 'decided_at' }, { label: 'Ý kiến người duyệt', key: 'decision_note' },
        { label: 'Ngày nộp', key: 'created_at' },
      ], rows);
    }
    res.json(rows);
  });

  r.get('/requests/counts', (req, res) => {
    const u = req.user;
    const c = (sql, ...p) => db.value(sql, ...p) || 0;
    const ps = svc.principalsOf(u.id);
    const out = {
      mine: c(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND user_id = ? AND status = 'pending'`, u.id),
      approve: c(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending'
                  AND (approver_id = ?${ps.length ? ` OR (user_id <> ? AND approver_id IN (${ps.map(() => '?').join(',')}))` : ''})`, u.id, ...(ps.length ? [u.id, ...ps] : [])),
      dept: u.managedDeptIds.length ? c(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND department_id IN (${u.managedDeptIds.map(() => '?').join(',')})`, ...u.managedDeptIds) : 0,
      all: svc.canViewAll(u) ? c(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending'`) : null,
    };
    res.json(out);
  });

  r.get('/requests/:id', (req, res) => {
    const x0 = loadReq(req);
    const x = db.get(LIST_SQL('r.id = ?'), x0.id);
    const me = req.user;
    x.day_list = db.all('SELECT date, part, portion, from_time, to_time, hours FROM to_request_days WHERE request_id = ? ORDER BY date', x.id);
    // Lịch sử: duyệt theo ủy quyền hiển thị “B (thay mặt A)”
    x.history = db.all(`SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL
                            THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name
                        FROM to_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of
                        WHERE h.request_id = ? ORDER BY h.id DESC`, x.id);
    x.type = svc.getType(x.type_id);
    const td = today();
    const isOwner = x.user_id === me.id || x.created_by === me.id;
    const mode = svc.decideMode(me, x);
    const locked = svc.lockedMonths(x.day_list.map((d) => d.date));
    const periodBlocked = locked.length > 0 && !svc.canOverridePeriod(me);
    x.period = locked.length ? { months: locked.map((l) => l.month), status: locked.map((l) => l.sheet.status), override: svc.canOverridePeriod(me) } : null;
    x.perm = {
      decide: svc.canDecide(me, x) && !periodBlocked,
      decide_mode: mode,
      on_behalf_name: mode === 'delegate' ? svc.nameOf(x.approver_id) : null,
      edit: isOwner && x.status === 'pending' && !periodBlocked,
      cancel: ((isOwner && (x.status === 'pending' || (x.status === 'approved' && x.from_date > td)))
        || (svc.canManage(me) && ['pending', 'approved'].includes(x.status))) && !periodBlocked,
      attach: isOwner || x.approver_id === me.id || svc.canManage(me) || svc.isDelegateFor(me, x),
      manage: svc.canManage(me),
    };
    x.created_on_behalf = x.created_by && x.created_by !== x.user_id;
    x.allocations = svc.allocationsOf(x.id);
    x.allocation_text = svc.allocationText(x.allocations);
    if (x.fund_mode === 'pool') {
      const y = Number(x.from_date.slice(0, 4));
      x.balance = svc.balance(x.user_id, y, { detail: true });
      x.allocation = (x.balance.allocation || {})[x.id] || null;
      delete x.balance.allocation;
    }
    if (x.fund_mode === 'comp' || x.allocations.some((a) => a.fund === 'comp')) x.comp = svc.compBalance(x.user_id);
    res.json(x);
  });

  // ---------------------------------------------------------------- Sửa đơn (người nộp, khi chưa duyệt)
  r.put('/requests/:id', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.user_id !== req.user.id && x.created_by !== req.user.id) throw forbidden('Chỉ người nộp đơn được sửa');
    if (x.status !== 'pending') throw badRequest('Chỉ sửa được đơn đang chờ duyệt');
    const data = validate({ ...req.body, type_id: req.body.type_id ?? x.type_id }, reqSchema);
    const hasFiles = !!db.value(`SELECT COUNT(*) FROM files WHERE entity = 'timeoff_request' AND entity_id = ? AND deleted_at IS NULL`, x.id);
    const oldDates = db.all('SELECT date FROM to_request_days WHERE request_id = ?', x.id).map((d) => d.date);
    svc.assertPeriod(req.user, oldDates, 'sửa');
    const p = svc.plan(x.user_id, data, { excludeId: x.id, hasFiles, relax: x.user_id !== req.user.id && svc.canManage(req.user) });
    svc.assertPeriod(req.user, dayDates(p.days), 'sửa');
    if (p.approver.selfApprove) throw badRequest('Đơn của Giám đốc được ghi nhận ngay, không sửa được; hãy hủy và đăng ký lại');
    db.tx(() => {
      db.update('to_requests', x.id, {
        type_id: p.type.id, type_code: p.type.code, type_name: p.type.name, kind: p.type.kind, paid: p.type.paid,
        deduct_annual: p.fundMode === 'pool' ? 1 : 0, counts_as_working: p.type.counts_as_working, fund_mode: p.fundMode,
        unit: p.unit, from_time: p.fromTime, to_time: p.toTime, hours: p.hours, is_late: p.isLate ? 1 : 0,
        from_date: p.from, from_part: p.fromPart, to_date: p.to, to_part: p.toPart, days: p.total, return_date: p.returnDate,
        is_urgent: p.urgent ? 1 : 0, urgent_deadline: p.deadline, reason: data.reason, location: data.location || null,
        handover_user_id: data.handover_user_id || null, handover_note: data.handover_note || null,
        approver_id: p.approver.approverId, approver_level: p.approver.level, approver_basis: p.approver.basis, updated_at: T(),
      });
      svc.saveDays(x.id, x.user_id, p.days);
      svc.saveAllocations(x.id, x.user_id, p.allocation);
      if (data.file_ids && data.file_ids.length) files.attach(req.user, data.file_ids, 'timeoff_request', x.id);
      svc.hist(x.id, req.user.id, 'update', `sửa đơn: ${fmtN(p.total)} ngày; người duyệt: ${svc.nameOf(p.approver.approverId)}${p.allocation.length ? `; trừ ${svc.allocationText(p.allocation)}` : ''}`);
    });
    const y = svc.get(x.id);
    svc.notifyApprover(y, y.approver_id, `${req.user.full_name} cập nhật đơn ${y.type_name.toLowerCase()}`, svc.describe(y), req.user.id, 'timeoff.update');
    if (x.approver_id !== y.approver_id) notifyReq(y, [x.approver_id], `Đơn của ${svc.nameOf(y.user_id)} đã chuyển người duyệt khác`, svc.describe(y), req.user.id, 'timeoff.update');
    audit.log(req, 'timeoff.update', 'timeoff_request', x.id, `Sửa đơn: ${svc.describe(y)}`, { before: svc.describe(x) });
    res.json({ ok: true, approver_id: y.approver_id, days: y.days, warnings: p.warnings });
  }));

  // ---------------------------------------------------------------- Duyệt / không duyệt
  r.post('/requests/:id/approve', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.status !== 'pending') throw badRequest('Đơn không ở trạng thái chờ duyệt');
    if (!svc.canDecide(req.user, x)) throw forbidden('Bạn không phải người có thẩm quyền duyệt đơn này');
    const mode = svc.decideMode(req.user, x);
    const onBehalf = mode === 'delegate' ? x.approver_id : null;
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    const days = db.all('SELECT date, portion FROM to_request_days WHERE request_id = ? ORDER BY date', x.id);
    const periodWarn = svc.assertPeriod(req.user, days.map((d) => d.date), 'duyệt');
    let alloc = null;
    if (x.fund_mode && x.fund_mode !== 'none') {
      // Phân bổ lại khi duyệt: chỉ tính các đơn đã duyệt khác (đơn chờ duyệt khác không chặn)
      alloc = svc.allocate(x.user_id, days, { excludeId: x.id, mode: x.fund_mode, approvedOnly: true });
      if (!alloc.ok) throw badRequest(`Không duyệt được: ${alloc.message}`);
    }
    const who = onBehalf ? `${req.user.full_name} (thay mặt ${svc.nameOf(onBehalf)})` : req.user.full_name;
    db.tx(() => {
      db.update('to_requests', x.id, { status: 'approved', decided_by: req.user.id, decided_on_behalf_of: onBehalf, decided_at: T(), decision_note: note || null, updated_at: T() });
      if (alloc) {
        svc.saveAllocations(x.id, x.user_id, alloc.allocations);
        svc.ledgerForRequest(x, 'deduct', req.user.id);
      }
      svc.hist(x.id, req.user.id, 'approve', `duyệt đơn${mode === 'director' ? ' (Giám đốc duyệt thay)' : ''}${alloc && alloc.allocations.length ? `; trừ ${svc.allocationText(alloc.allocations)}` : ''}${note ? `: ${note}` : ''}`, onBehalf);
    });
    const y = svc.get(x.id);
    const desc = svc.describe(y);
    notifyReq(y, [y.user_id], `${who} đã duyệt đơn ${y.type_name.toLowerCase()} của bạn`, `${desc}${note ? `. ${note}` : ''}`, req.user.id, 'timeoff.approved');
    if (y.handover_user_id) notifyReq(y, [y.handover_user_id], `Bạn nhận bàn giao công việc của ${svc.nameOf(y.user_id)}`, desc, req.user.id, 'timeoff.handover');
    notifyReq(y, svc.hrIds().filter((id) => id !== y.user_id), `Đã duyệt: ${svc.nameOf(y.user_id)} – ${y.type_name}`, desc, req.user.id, 'timeoff.approved');
    if (mode === 'director') notifyReq(y, [y.approver_id], `Giám đốc đã duyệt thay đơn của ${svc.nameOf(y.user_id)}`, desc, req.user.id, 'timeoff.approved');
    if (mode === 'delegate') notifyReq(y, [y.approver_id], `${req.user.full_name} (được bạn ủy quyền) đã duyệt đơn của ${svc.nameOf(y.user_id)}`, desc, req.user.id, 'timeoff.approved');
    audit.log(req, 'timeoff.approve', 'timeoff_request', x.id, `Duyệt đơn: ${svc.nameOf(x.user_id)} – ${desc}${onBehalf ? `, thay mặt ${svc.nameOf(onBehalf)}` : ''}`, { note, mode, on_behalf_of: onBehalf, period_override: !!periodWarn });
    emitApproved(y, req.user.id);
    res.json({ ok: true, warning: periodWarn, allocation: alloc ? alloc.allocations : [] });
  }));

  r.post('/requests/:id/reject', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.status !== 'pending') throw badRequest('Đơn không ở trạng thái chờ duyệt');
    if (!svc.canDecide(req.user, x)) throw forbidden('Bạn không phải người có thẩm quyền duyệt đơn này');
    const mode = svc.decideMode(req.user, x);
    const onBehalf = mode === 'delegate' ? x.approver_id : null;
    const who = onBehalf ? `${req.user.full_name} (thay mặt ${svc.nameOf(onBehalf)})` : req.user.full_name;
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do không duyệt' } });
    svc.assertPeriod(req.user, db.all('SELECT date FROM to_request_days WHERE request_id = ?', x.id).map((d) => d.date), 'không duyệt');
    db.tx(() => {
      db.update('to_requests', x.id, { status: 'rejected', decided_by: req.user.id, decided_on_behalf_of: onBehalf, decided_at: T(), decision_note: reason, updated_at: T() });
      svc.hist(x.id, req.user.id, 'reject', `không duyệt: ${reason}`, onBehalf);
    });
    notifyReq(x, [x.user_id], `${who} không duyệt đơn ${x.type_name.toLowerCase()} của bạn`, reason, req.user.id, 'timeoff.rejected');
    if (mode === 'director') notifyReq(x, [x.approver_id], `Giám đốc đã cho ý kiến không duyệt đơn của ${svc.nameOf(x.user_id)}`, reason, req.user.id, 'timeoff.rejected');
    if (mode === 'delegate') notifyReq(x, [x.approver_id], `${req.user.full_name} (được bạn ủy quyền) đã không duyệt đơn của ${svc.nameOf(x.user_id)}`, reason, req.user.id, 'timeoff.rejected');
    if (x.handover_user_id) notifyReq(x, [x.handover_user_id], `Đơn của ${svc.nameOf(x.user_id)} không được duyệt, không cần nhận bàn giao`, svc.describe(x), req.user.id, 'timeoff.rejected');
    audit.log(req, 'timeoff.reject', 'timeoff_request', x.id, `Không duyệt đơn: ${svc.nameOf(x.user_id)} – ${svc.describe(x)}${onBehalf ? `, thay mặt ${svc.nameOf(onBehalf)}` : ''}`, { reason, mode, on_behalf_of: onBehalf });
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Hủy đơn (hoàn đúng quỹ đã trừ)
  r.post('/requests/:id/cancel', ah(async (req, res) => {
    const x = loadReq(req);
    const me = req.user;
    const isOwner = x.user_id === me.id || x.created_by === me.id;
    const manage = svc.canManage(me);
    if (!['pending', 'approved'].includes(x.status)) throw badRequest('Đơn đã kết thúc, không hủy được');
    const td = today();
    if (!manage) {
      if (!isOwner) throw forbidden('Chỉ người nộp đơn được hủy');
      if (x.status === 'approved' && x.from_date <= td) throw badRequest('Đơn đã duyệt và đã tới ngày nghỉ, không tự hủy được. Liên hệ Phòng HCTH nếu có sai sót.');
    }
    const { reason } = validate(req.body, { reason: { type: 'string', max: 2000, required: !isOwner, label: 'Lý do hủy' } });
    svc.assertPeriod(me, db.all('SELECT date FROM to_request_days WHERE request_id = ?', x.id).map((d) => d.date), 'hủy');
    const wasApproved = x.status === 'approved';
    const allocs = svc.allocationsOf(x.id);
    const refund = wasApproved ? svc.rd(allocs.reduce((a, b) => a + b.days, 0)) : 0;
    const refundText = wasApproved && allocs.length ? svc.allocationText(allocs) : '';
    db.tx(() => {
      db.update('to_requests', x.id, { status: 'cancelled', cancelled_by: me.id, cancelled_at: T(), cancel_reason: reason || null, updated_at: T() });
      if (wasApproved && allocs.length) svc.ledgerForRequest(x, 'refund', me.id, `Hủy đơn #${x.id}: ${x.type_name}${reason ? `, ${reason}` : ''}`);
      svc.hist(x.id, me.id, 'cancel', `hủy đơn${wasApproved ? ' đã duyệt' : ''}${refundText ? `; hoàn ${refundText}` : ''}${reason ? `: ${reason}` : ''}`);
    });
    const desc = svc.describe(x);
    const who = isOwner ? me.full_name : `${me.full_name} (Phòng HCTH)`;
    notifyReq(x, [x.approver_id, x.user_id, ...(wasApproved ? [x.handover_user_id, ...svc.hrIds()] : [])], `${who} đã hủy đơn ${x.type_name.toLowerCase()} của ${svc.nameOf(x.user_id)}`, `${desc}${reason ? `. ${reason}` : ''}`, me.id, 'timeoff.cancelled');
    audit.log(req, 'timeoff.cancel', 'timeoff_request', x.id, `Hủy đơn: ${svc.nameOf(x.user_id)} – ${desc}${refundText ? ` (hoàn ${refundText})` : ''}`, { reason, refund });
    res.json({ ok: true, refunded: refund, refund_text: refundText });
  }));

  // ================================================================ LỊCH VẮNG MẶT
  r.get('/calendar', (req, res) => {
    const from = svc.validDate(req.query.from) ? req.query.from : today();
    const to = svc.validDate(req.query.to) ? req.query.to : from;
    if (to < from) throw badRequest('Khoảng ngày không hợp lệ');
    if ((ctx.calendar.parse(to) - ctx.calendar.parse(from)) / 86400000 > 62) throw badRequest('Tối đa 62 ngày mỗi lần xem');
    const where = ['r.deleted_at IS NULL', `r.status IN ('approved','pending')`, 'd.date BETWEEN ? AND ?'];
    const params = [from, to];
    if (req.query.department_id) { where.push('r.department_id = ?'); params.push(toInt(req.query.department_id)); }
    if (req.query.kind) { where.push('r.kind = ?'); params.push(String(req.query.kind)); }
    const rows = db.all(`SELECT d.date, d.part, d.portion, d.from_time, d.to_time, d.hours, r.id AS request_id, r.user_id, r.department_id, r.type_code, r.type_name, r.kind, r.status,
                           r.location, r.approver_id, r.created_by, r.handover_user_id, r.decided_by, u.full_name, u.avatar_color, dp.name AS department_name, t.color
                         FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id
                         LEFT JOIN departments dp ON dp.id = r.department_id LEFT JOIN to_types t ON t.id = r.type_id
                         WHERE ${where.join(' AND ')} ORDER BY d.date, dp.sort_order, u.sort_order, u.full_name`, ...params);
    const me = req.user;
    const showPending = req.query.pending !== '0';
    const out = rows.filter((x) => x.status === 'approved' || (showPending && svc.canView(me, { ...x, id: x.request_id })))
      .map((x) => {
        const visible = svc.canView(me, { ...x, id: x.request_id });
        return {
          date: x.date, part: x.part, portion: x.portion, from_time: x.from_time, to_time: x.to_time, hours: x.hours, request_id: x.request_id, user_id: x.user_id, full_name: x.full_name, avatar_color: x.avatar_color,
          department_id: x.department_id, department_name: x.department_name, type_code: x.type_code, type_name: x.type_name, kind: x.kind,
          status: x.status, color: x.color, location: x.kind === 'business' ? x.location : null, can_open: visible,
        };
      });
    res.json({ from, to, items: out, holidays: db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to) });
  });

  r.get('/today', (req, res) => {
    const td = svc.validDate(req.query.date) ? req.query.date : today();
    const rows = db.all(`SELECT r.id, r.user_id, r.type_name, r.type_code, r.kind, r.location, r.to_date, r.to_part, r.return_date, d.part, d.from_time, d.to_time, d.hours,
                           u.full_name, u.avatar_color, dp.name AS department_name, t.color
                         FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id
                         LEFT JOIN departments dp ON dp.id = r.department_id LEFT JOIN to_types t ON t.id = r.type_id
                         WHERE d.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL ORDER BY dp.sort_order, u.sort_order, u.full_name`, td);
    res.json({ date: td, items: rows.map((x) => ({ ...x, location: x.kind === 'business' ? x.location : null, can_open: svc.canView(req.user, svc.get(x.id)) })) });
  });

  // ================================================================ QUỸ PHÉP NĂM
  /** Ghi nhật ký biến động khi Phòng HCTH điều chỉnh / nhập quỹ phép (so trước và sau). */
  function ledgerAdjust(uid, year, before, after, actorId, note) {
    const bo = (v) => (v === null || v === undefined ? null : Number(v));
    if (bo(before.base_override) !== bo(after.base_override)) {
      const ent = svc.entitlement(uid, year).annual;
      const a = bo(before.base_override) ?? ent; const b = bo(after.base_override) ?? ent;
      if (Math.abs(a - b) > 1e-9) svc.ledger({ userId: uid, year, fund: 'annual', kind: 'adjust', days: svc.rd(b - a), actorId, note: `Ấn định phép năm ${year}: ${fmtN(a)} thành ${fmtN(b)} ngày; ${note}` });
    }
    const dc = svc.rd(Number(after.carried_over || 0) - Number(before.carried_over || 0));
    if (Math.abs(dc) > 1e-9) svc.ledger({ userId: uid, year, fund: 'carried', kind: 'adjust', days: dc, actorId, note: `Phép tồn năm trước: ${fmtN(before.carried_over || 0)} thành ${fmtN(after.carried_over || 0)} ngày; ${note}` });
    const da = svc.rd(Number(after.adjustment || 0) - Number(before.adjustment || 0));
    if (Math.abs(da) > 1e-9) svc.ledger({ userId: uid, year, fund: 'annual', kind: 'adjust', days: da, actorId, note: `Điều chỉnh: ${fmtN(before.adjustment || 0)} thành ${fmtN(after.adjustment || 0)} ngày; ${note}` });
  }
  const canSeeUser = (user, uid) => uid === user.id || svc.canViewAll(user) || rbac.manages(user, uid);

  r.get('/balances', (req, res) => {
    const year = yearOf(req.query.year);
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!canSeeUser(req.user, uid)) throw forbidden('Bạn không có quyền xem quỹ phép của người này');
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const b = svc.balance(uid, year, { detail: true });
    b.full_name = u.full_name;
    b.requests = db.all(`SELECT r.id, r.type_name, r.type_code, r.unit, r.from_date, r.from_part, r.to_date, r.to_part, r.from_time, r.to_time, r.hours, r.status, r.fund_mode,
                           (SELECT SUM(portion) FROM to_request_days d WHERE d.request_id = r.id AND substr(d.date,1,4) = ?) AS days_in_year
                         FROM to_requests r WHERE r.user_id = ? AND r.deleted_at IS NULL AND r.status IN ('approved','pending')
                           AND (r.fund_mode <> 'none' OR r.deduct_annual = 1)
                           AND EXISTS (SELECT 1 FROM to_request_days d WHERE d.request_id = r.id AND substr(d.date,1,4) = ?)
                         ORDER BY r.from_date`, String(year), uid, String(year));
    // Phân bổ trừ quỹ theo từng đơn (lưu khi tạo/duyệt đơn)
    for (const x of b.requests) {
      const a = (b.allocation || {})[x.id] || { carried: 0, regular: 0, comp: 0 };
      x.from_carried = a.carried; x.from_regular = a.regular; x.from_comp = a.comp;
      x.allocation_text = svc.allocationText(svc.allocationsOf(x.id));
    }
    delete b.allocation;
    b.comp = svc.compBalance(uid);
    b.deduct_order = svc.fundOrder('pool');
    b.by_type = db.all(`SELECT r.type_code, r.type_name, SUM(d.portion) AS days FROM to_request_days d JOIN to_requests r ON r.id = d.request_id
                        WHERE r.user_id = ? AND r.status = 'approved' AND r.deleted_at IS NULL AND substr(d.date,1,4) = ? GROUP BY r.type_code, r.type_name ORDER BY r.type_code`, uid, String(year));
    res.json(b);
  });

  r.get('/balances/all', (req, res) => {
    const year = yearOf(req.query.year);
    const all = svc.canViewAll(req.user);
    if (!all && !req.user.managedDeptIds.length) throw forbidden('Bạn không có quyền xem quỹ phép của người khác');
    const where = [`u.deleted_at IS NULL`, `u.status = 'active'`, `u.username <> 'admin'`]; const params = [];
    if (!all) { where.push(`u.department_id IN (${req.user.managedDeptIds.map(() => '?').join(',')})`); params.push(...req.user.managedDeptIds); }
    if (req.query.department_id) { where.push('u.department_id = ?'); params.push(toInt(req.query.department_id)); }
    const users = db.all(`SELECT u.id, u.username, u.full_name, u.joined_at, u.department_id, d.name AS department_name FROM users u
                          LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id
                          WHERE ${where.join(' AND ')} ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name`, ...params);
    const rows = users.map((u) => {
      const cb = svc.compBalance(u.id);
      return { ...svc.balance(u.id, year), full_name: u.full_name, username: u.username, department_name: u.department_name, department_id: u.department_id, comp_available: cb.available, comp_available_hours: cb.available_hours };
    });
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `quy-phep-nam-${year}.csv`, [
        { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Ngày vào làm', value: (x) => fmtD(x.joined_at) },
        { label: 'Phép cơ bản', value: (x) => fmtN(x.base) }, { label: 'Thâm niên (+ngày)', value: (x) => fmtN(x.seniority) },
        { label: 'Phép năm được hưởng', value: (x) => fmtN(x.annual) }, { label: 'Phép năm trước chuyển sang', value: (x) => fmtN(x.carried_over) },
        { label: 'Điều chỉnh', value: (x) => fmtN(x.adjustment) }, { label: 'Tổng', value: (x) => fmtN(x.total) },
        { label: 'Đã nghỉ', value: (x) => fmtN(x.used) }, { label: 'Chờ duyệt', value: (x) => fmtN(x.pending) },
        { label: 'Còn lại', value: (x) => fmtN(x.remaining) }, { label: 'Ghi chú', key: 'note' },
        { label: 'Tên đăng nhập', key: 'username' },
        { label: 'Phép tồn đã dùng', value: (x) => fmtN(x.carried_used) }, { label: 'Phép tồn hết hạn', value: (x) => fmtN(x.carried_expired) },
        { label: 'Hạn dùng phép tồn', value: (x) => fmtD(x.carry_expiry) },
        { label: 'Nghỉ bù còn (ngày)', value: (x) => fmtN(x.comp_available) },
      ], rows);
    }
    res.json({ year, rows, can_edit: svc.canManage(req.user), carry_expiry: svc.carryExpiry(year), accrual_mode: svc.accrualMode() });
  });

  /**
   * Nhập / điều chỉnh quỹ phép bằng văn bản dán từ Excel (các cột tách bằng phím Tab):
   *  - Có dòng tiêu đề: nhận các cột “Tên đăng nhập”, “Họ và tên” (đối chiếu), “Phép năm (ấn định)”, “Phép tồn năm trước”, “Điều chỉnh”, “Ghi chú”.
   *  - Không có tiêu đề: cột 1 = tên đăng nhập, cột 2 = số ngày (ghi vào trường target), cột 3 = ghi chú.
   * mode: 'set' (ghi đè, mặc định) | 'add' (cộng thêm vào giá trị hiện có). apply = false → chỉ xem trước.
   */
  r.post('/balances/import', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, {
      year: { type: 'int', required: true, min: 2000, max: 2199, label: 'Năm' },
      text: { type: 'string', required: true, max: 500000, trim: false, label: 'Dữ liệu dán từ Excel' },
      target: { type: 'enum', values: ['carried_over', 'adjustment', 'base_override'], label: 'Cột số ngày' },
      mode: { type: 'enum', values: ['set', 'add'], label: 'Cách cập nhật' },
      apply: { type: 'bool' },
    });
    const target = data.target || 'carried_over';
    const mode = data.mode || 'set';
    const lines = String(data.text).replace(/^﻿/, '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    if (!lines.length) throw badRequest('Không có dữ liệu');
    if (lines.length > 2000) throw badRequest('Tối đa 2.000 dòng mỗi lần');
    const split = (l) => (l.includes('\t') ? l.split('\t') : l.split(/\s*;\s*/)).map((c) => c.trim());
    const norm = (s) => ctx.http.unaccent(s).replace(/[^a-z0-9]+/g, ' ').trim();
    const HEAD = {
      username: ['ten dang nhap', 'username', 'tai khoan', 'ten tai khoan'], full_name: ['ho va ten', 'ho ten', 'ten'],
      base_override: ['phep nam', 'phep nam an dinh', 'so ngay phep nam', 'an dinh', 'so ngay phep'],
      carried_over: ['phep ton', 'phep ton nam truoc', 'phep nam truoc', 'phep nam truoc chuyen sang', 'chuyen sang'],
      adjustment: ['dieu chinh', 'so ngay dieu chinh'], note: ['ghi chu', 'can cu', 'ly do'],
    };
    const first = split(lines[0]);
    const num = (s) => {
      const v = String(s ?? '').trim().replace(/\s/g, '');
      if (v === '') return undefined;
      const n = Number(/^-?\d+(,\d+)?$/.test(v) ? v.replace(',', '.') : v);
      return Number.isFinite(n) ? n : NaN;
    };
    let cols = null;
    const isHeader = first.length > 1 && Number.isNaN(Number(String(first[1]).replace(',', '.'))) && first.some((c) => HEAD.username.includes(norm(c)));
    if (isHeader) {
      cols = {};
      first.forEach((c, i) => { const n = norm(c); for (const [k, words] of Object.entries(HEAD)) if (words.includes(n) && cols[k] === undefined) cols[k] = i; });
      if (cols.username === undefined) throw badRequest('Không tìm thấy cột “Tên đăng nhập” trong dòng tiêu đề');
    }
    const body = isHeader ? lines.slice(1) : lines;
    const byUser = new Map(db.all(`SELECT id, username, full_name, status FROM users WHERE deleted_at IS NULL`).map((u) => [u.username.toLowerCase(), u]));
    const rows = []; const seen = new Set();
    body.forEach((l, i) => {
      const c = split(l);
      const line = i + (isHeader ? 2 : 1);
      const username = String(c[isHeader ? cols.username : 0] || '').trim();
      const out = { line, username, ok: false };
      const u = byUser.get(username.toLowerCase());
      if (!username) { out.error = 'Thiếu tên đăng nhập'; rows.push(out); return; }
      if (!u) { out.error = 'Không tìm thấy tài khoản'; rows.push(out); return; }
      out.user_id = u.id; out.full_name = u.full_name;
      if (seen.has(u.id)) { out.error = 'Trùng tài khoản với dòng trên'; rows.push(out); return; }
      seen.add(u.id);
      const vals = {};
      if (isHeader) {
        for (const k of ['base_override', 'carried_over', 'adjustment']) if (cols[k] !== undefined) vals[k] = num(c[cols[k]]);
        if (cols.note !== undefined && c[cols.note]) vals.note = String(c[cols.note]).slice(0, 1000);
        if (cols.full_name !== undefined && c[cols.full_name] && norm(c[cols.full_name]) !== norm(u.full_name)) out.warning = `Họ tên trong tệp “${c[cols.full_name]}” khác họ tên tài khoản`;
      } else {
        vals[target] = num(c[1]);
        if (c[2]) vals.note = String(c[2]).slice(0, 1000);
      }
      const bad = Object.entries(vals).find(([k, v]) => k !== 'note' && Number.isNaN(v));
      if (bad) { out.error = 'Số ngày không hợp lệ'; rows.push(out); return; }
      if (!['base_override', 'carried_over', 'adjustment'].some((k) => vals[k] !== undefined) && vals.note === undefined) { out.error = 'Không có số ngày để cập nhật'; rows.push(out); return; }
      const cur = db.get('SELECT * FROM to_balances WHERE user_id = ? AND year = ?', u.id, data.year) || {};
      const before = svc.balance(u.id, data.year);
      const next = {
        base_override: cur.base_override ?? null, carried_over: Number(cur.carried_over || 0), adjustment: Number(cur.adjustment || 0), note: cur.note || null,
      };
      for (const k of ['base_override', 'carried_over', 'adjustment']) {
        if (vals[k] === undefined) continue;
        next[k] = mode === 'add' && k !== 'base_override' ? round2(next[k] + vals[k]) : round2(vals[k]);
      }
      if (vals.note !== undefined) next.note = vals.note;
      if (next.base_override !== null && (next.base_override < 0 || next.base_override > 60)) { out.error = 'Số ngày phép năm phải từ 0 đến 60'; rows.push(out); return; }
      if (next.carried_over < 0 || next.carried_over > 60) { out.error = 'Phép tồn năm trước phải từ 0 đến 60'; rows.push(out); return; }
      if (next.adjustment < -60 || next.adjustment > 60) { out.error = 'Điều chỉnh phải từ -60 đến 60'; rows.push(out); return; }
      Object.assign(out, { ok: true, before: { base_override: before.base_override, carried_over: before.carried_over, adjustment: before.adjustment, total: before.total, annual: before.annual_full },
        after: next, after_total: round2((next.base_override !== null ? next.base_override : before.annual) + next.carried_over + next.adjustment) });
      if (u.status !== 'active') out.warning = [out.warning, 'Tài khoản đã ngừng hoạt động'].filter(Boolean).join('; ');
      rows.push(out);
    });
    const valid = rows.filter((x) => x.ok);
    if (data.apply) {
      if (!valid.length) throw badRequest('Không có dòng hợp lệ để cập nhật');
      db.tx(() => {
        for (const x of valid) {
          db.run(`INSERT INTO to_balances (user_id, year, base_override, carried_over, adjustment, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(user_id, year) DO UPDATE SET base_override = excluded.base_override, carried_over = excluded.carried_over,
                  adjustment = excluded.adjustment, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          x.user_id, data.year, x.after.base_override, x.after.carried_over, x.after.adjustment, x.after.note, req.user.id, T());
          ledgerAdjust(x.user_id, data.year, x.before, x.after, req.user.id, `Nhập quỹ phép từ Excel${x.after.note ? `: ${x.after.note}` : ''}`);
        }
      });
      for (const x of valid) {
        const after = svc.balance(x.user_id, data.year);
        notify.send([x.user_id], { type: 'timeoff.balance', title: `Phòng HCTH cập nhật quỹ phép năm ${data.year} của bạn`, body: `Tổng: ${fmtN(after.total)} ngày, còn lại ${fmtN(after.remaining)} ngày`, link: '/timeoff/balances', actorId: req.user.id });
      }
      audit.log(req, 'timeoff.balance_import', 'settings', null, `Nhập quỹ phép năm ${data.year} từ Excel: ${valid.length}/${rows.length} dòng (${isHeader ? 'theo tiêu đề cột' : `cột số ngày: ${target}`}, ${mode === 'add' ? 'cộng thêm' : 'ghi đè'})`,
        { year: data.year, target, mode, users: valid.map((x) => x.user_id) });
    }
    res.json({ applied: !!data.apply, header: isHeader, columns: cols, target, mode, total: rows.length, valid: valid.length, invalid: rows.length - valid.length, rows });
  }));

  r.put('/balances/:uid', ah(async (req, res) => {
    needManage(req);
    const uid = toInt(req.params.uid);
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const data = validate(req.body, {
      year: { type: 'int', required: true, min: 2000, max: 2199, label: 'Năm' },
      base_override: { type: 'number', min: 0, max: 60, label: 'Số ngày phép năm (ghi đè)' },
      carried_over: { type: 'number', min: 0, max: 60, label: 'Phép năm trước chuyển sang' },
      adjustment: { type: 'number', min: -60, max: 60, label: 'Điều chỉnh' },
      note: { type: 'string', max: 1000 },
    }, { partial: true });
    if (!data.year) throw badRequest('Thiếu năm');
    const before = svc.balance(uid, data.year);
    const cur = db.get('SELECT * FROM to_balances WHERE user_id = ? AND year = ?', uid, data.year);
    const row = {
      base_override: data.base_override !== undefined ? data.base_override : (cur ? cur.base_override : null),
      carried_over: data.carried_over !== undefined ? (data.carried_over || 0) : (cur ? cur.carried_over : 0),
      adjustment: data.adjustment !== undefined ? (data.adjustment || 0) : (cur ? cur.adjustment : 0),
      note: data.note !== undefined ? data.note : (cur ? cur.note : null),
    };
    db.run(`INSERT INTO to_balances (user_id, year, base_override, carried_over, adjustment, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, year) DO UPDATE SET base_override = excluded.base_override, carried_over = excluded.carried_over,
            adjustment = excluded.adjustment, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    uid, data.year, row.base_override, row.carried_over, row.adjustment, row.note, req.user.id, T());
    ledgerAdjust(uid, data.year, { base_override: before.base_override, carried_over: before.carried_over, adjustment: before.adjustment, annual: before.annual_full }, row, req.user.id, row.note || 'Phòng HCTH điều chỉnh');
    const after = svc.balance(uid, data.year);
    audit.log(req, 'timeoff.balance', 'user', uid, `Điều chỉnh quỹ phép ${data.year} của ${u.full_name}: tổng ${fmtN(before.total)} → ${fmtN(after.total)}`, row);
    notify.send([uid], { type: 'timeoff.balance', title: `Phòng HCTH cập nhật quỹ phép năm ${data.year} của bạn`, body: `Tổng: ${fmtN(after.total)} ngày, còn lại ${fmtN(after.remaining)} ngày`, link: '/timeoff/balances', actorId: req.user.id });
    res.json(after);
  }));

  /** Chuyển phép còn lại của năm trước sang năm sau (ghi vào “phép năm trước chuyển sang”). */
  r.post('/balances/carry-over', ah(async (req, res) => {
    needManage(req);
    const body = validate(req.body, {
      from_year: { type: 'int', required: true, min: 2000, max: 2198, label: 'Năm chuyển' }, max_days: { type: 'number', min: 0, max: 60 },
    });
    const fy = body.from_year;
    // Trần phép tồn: theo yêu cầu (max_days) hoặc cấu hình 'Trần phép tồn chuyển sang năm sau' (để trống: không giới hạn)
    const cfgMax = svc.cfg('carry_max');
    const maxDays = body.max_days !== undefined && body.max_days !== null ? body.max_days : (cfgMax === null || cfgMax === '' || cfgMax === undefined ? null : Number(cfgMax));
    const users = db.all(`SELECT id, full_name FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin'`);
    let n = 0; let capped = 0;
    db.tx(() => {
      for (const u of users) {
        const b = svc.balance(u.id, fy);
        const remain = Math.max(0, b.remaining);
        let carry = remain;
        if (maxDays !== null) carry = Math.min(carry, maxDays);
        if (carry < remain) capped++;
        const prev = Number((db.get('SELECT carried_over FROM to_balances WHERE user_id = ? AND year = ?', u.id, fy + 1) || {}).carried_over || 0);
        db.run(`INSERT INTO to_balances (user_id, year, carried_over, adjustment, updated_by, updated_at) VALUES (?, ?, ?, 0, ?, ?)
                ON CONFLICT(user_id, year) DO UPDATE SET carried_over = excluded.carried_over, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        u.id, fy + 1, svc.rd(carry), req.user.id, T());
        if (Math.abs(carry - prev) > 1e-9) {
          svc.ledger({ userId: u.id, year: fy + 1, fund: 'carried', kind: 'carry', days: svc.rd(carry - prev), actorId: req.user.id,
            note: `Kết chuyển phép còn lại năm ${fy}: còn ${fmtN(remain)} ngày${maxDays !== null ? `, trần ${fmtN(maxDays)} ngày` : ''}, chuyển ${fmtN(carry)} ngày${prev ? ` (thay ${fmtN(prev)} ngày đã ghi trước)` : ''}` });
        }
        n++;
      }
    });
    audit.log(req, 'timeoff.carry_over', 'settings', null, `Chuyển phép còn lại năm ${fy} sang năm ${fy + 1} cho ${n} người${maxDays !== null ? ` (trần ${fmtN(maxDays)} ngày, ${capped} người bị cắt theo trần)` : ''}`, { max_days: maxDays });
    res.json({ ok: true, count: n, max_days: maxDays, capped });
  }));

  // ================================================================ BÁO CÁO
  r.get('/report', (req, res) => {
    const year = yearOf(req.query.year);
    const month = toInt(req.query.month);
    const from = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`;
    const to = month ? ctx.calendar.ymd(new Date(year, month, 0)) : `${year}-12-31`;
    const all = svc.canViewAll(req.user);
    let deptIds = all ? null : req.user.managedDeptIds;
    if (req.query.department_id) {
      const d = toInt(req.query.department_id);
      if (!all && !deptIds.includes(d)) throw forbidden('Bạn không có quyền xem báo cáo phòng này');
      deptIds = [d];
    }
    const userWhere = deptIds ? (deptIds.length ? `AND u.department_id IN (${deptIds.map(() => '?').join(',')})` : 'AND u.id = ?') : '';
    const userParams = deptIds ? (deptIds.length ? deptIds : [req.user.id]) : [];
    const users = db.all(`SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                          LEFT JOIN positions p ON p.id = u.position_id
                          WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' ${userWhere}
                          ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name`, ...userParams);
    const ids = users.map((u) => u.id);
    const agg = ids.length ? db.all(`SELECT r.user_id, substr(d.date, 1, 7) AS ym, r.type_code, r.type_name, r.counts_as_working, SUM(d.portion) AS days
                                     FROM to_request_days d JOIN to_requests r ON r.id = d.request_id
                                     WHERE r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ?
                                       AND r.user_id IN (${ids.map(() => '?').join(',')})
                                     GROUP BY r.user_id, ym, r.type_code, r.type_name, r.counts_as_working ORDER BY ym`, from, to, ...ids) : [];
    const types = db.all('SELECT code, name, counts_as_working, color FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id');
    const out = users.map((u) => {
      const mine = agg.filter((a) => a.user_id === u.id);
      const byType = {}; const byMonth = {}; let nonWorking = 0; let business = 0;
      for (const a of mine) {
        byType[a.type_code] = svc.rd((byType[a.type_code] || 0) + a.days);
        byMonth[a.ym.slice(5, 7)] = svc.rd((byMonth[a.ym.slice(5, 7)] || 0) + a.days);
        if (a.counts_as_working) business += a.days; else nonWorking += a.days;
      }
      return { ...u, byType, byMonth, total: svc.rd(nonWorking + business), nonWorking: svc.rd(nonWorking), business: svc.rd(business) };
    });
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      const uMap = new Map(users.map((u) => [u.id, u]));
      return sendCsv(res, `bao-cao-nghi-phep-cong-tac-${month ? `${String(month).padStart(2, '0')}-` : ''}${year}.csv`, [
        { label: 'Họ và tên', value: (a) => uMap.get(a.user_id).full_name }, { label: 'Phòng', value: (a) => uMap.get(a.user_id).department_name },
        { label: 'Tháng', value: (a) => `${a.ym.slice(5, 7)}/${a.ym.slice(0, 4)}` }, { label: 'Mã loại', key: 'type_code' }, { label: 'Loại nghỉ / vắng mặt', key: 'type_name' },
        { label: 'Số ngày', value: (a) => fmtN(a.days) }, { label: 'Tính ngày làm việc thực tế', value: (a) => (a.counts_as_working ? 'Có' : 'Không') },
      ], agg);
    }
    res.json({ year, month: month || null, from, to, types, rows: out, calendar_working_days: ctx.calendar.workingDaysBetween(from, to) });
  });

  /** Tổng hợp nghỉ / vắng theo khoảng ngày (API cho module khác, giao diện KPI). */
  r.get('/summary', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!canSeeUser(req.user, uid)) throw forbidden();
    const from = svc.validDate(req.query.from) ? req.query.from : `${today().slice(0, 7)}-01`;
    const to = svc.validDate(req.query.to) ? req.query.to : today();
    res.json({ user_id: uid, from, to, ...svc.leaveSummary(uid, from, to) });
  });
}

module.exports = { buildRoutes };
