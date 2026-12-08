'use strict';
/**
 * API bổ sung đợt 3 của module Chấm công – Phân ca (gắn cùng /api/attendance):
 *  - Địa điểm chấm công (tọa độ, bán kính) và chính sách chấm công theo nhóm / từng người
 *  - Ca mở (đăng ca trống, nhân viên đăng ký, người phân ca chấp nhận), khai báo không sẵn sàng, khóa phân ca theo khoảng ngày
 *  - Chấm công hộ (nhiều người, kèm lý do)
 *  - Nhân viên xác nhận bảng công tháng; người phụ trách xem tình trạng, nhắc người chưa xác nhận
 *  - Tổng hợp tháng cho module Lương (monthSummary), dữ liệu in bảng công theo thể thức hành chính
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today } = require('../../core/http');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

function buildExtRoutes(r, ctx) {
  const { db, audit, notify, rbac } = ctx;
  const svc = ctx.attendanceService;
  const { E, PERM, fmtD, fmtN } = svc;
  const T = () => now();
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý chấm công) được thực hiện'); };
  const monthLabel = (m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

  // ================================================================ ĐỊA ĐIỂM CHẤM CÔNG
  const locSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên địa điểm' }, address: { type: 'string', max: 500 },
    lat: { type: 'number', required: true, min: -90, max: 90, label: 'Vĩ độ' }, lng: { type: 'number', required: true, min: -180, max: 180, label: 'Kinh độ' },
    radius: { type: 'int', required: true, min: 10, max: 5000, label: 'Bán kính (m)' }, active: { type: 'bool' }, note: { type: 'string', max: 1000 },
  };
  r.get('/locations', (req, res) => res.json(svc.locations(req.query.all !== '1' || !svc.canManage(req.user))));
  r.post('/locations', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, locSchema);
    const id = db.insert('att_locations', { ...d, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'attendance.location.create', 'attendance_location', id, `Thêm địa điểm chấm công “${d.name}” (bán kính ${d.radius} m)`, d);
    res.json({ id });
  }));
  r.put('/locations/:id', ah(async (req, res) => {
    needManage(req);
    const l = db.get('SELECT * FROM att_locations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!l) throw notFound('Không tìm thấy địa điểm');
    const d = validate(req.body, locSchema, { partial: true });
    for (const k of ['name', 'lat', 'lng', 'radius']) if (d[k] === null) throw badRequest(`${locSchema[k].label} là bắt buộc`);
    db.update('att_locations', l.id, { ...d, updated_at: T() });
    audit.log(req, 'attendance.location.update', 'attendance_location', l.id, `Sửa địa điểm chấm công “${d.name || l.name}”`, { before: l, after: d });
    res.json({ ok: true });
  }));
  r.delete('/locations/:id', ah(async (req, res) => {
    needManage(req);
    const l = db.get('SELECT * FROM att_locations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!l) throw notFound('Không tìm thấy địa điểm');
    db.update('att_locations', l.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'attendance.location.delete', 'attendance_location', l.id, `Xóa địa điểm chấm công “${l.name}”`);
    res.json({ ok: true });
  }));

  // ================================================================ CHÍNH SÁCH CHẤM CÔNG (nhóm / từng người)
  const polOut = (p) => ({ ...p, location_ids: p.location_ids ? JSON.parse(p.location_ids) : [], mode_label: svc.PUNCH_MODES[p.mode] || p.mode,
    target_name: p.scope === 'user' ? svc.nameOf(p.target_id) : ((svc.getGroup(p.target_id) || {}).name || `Nhóm #${p.target_id}`) });
  r.get('/policies', (req, res) => {
    needManage(req);
    res.json({ default_mode: svc.setting('attendance.punch_mode'), modes: svc.PUNCH_MODES,
      rows: db.all('SELECT * FROM att_punch_policies WHERE deleted_at IS NULL ORDER BY scope, id').map(polOut) });
  });
  r.get('/policies/me', (req, res) => res.json(svc.policyFor(toInt(req.query.user_id) && svc.canViewUser(req.user, toInt(req.query.user_id)) ? toInt(req.query.user_id) : req.user.id)));
  r.post('/policies', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, {
      scope: { type: 'enum', values: ['group', 'user'], required: true, label: 'Phạm vi áp dụng' }, target_id: { type: 'int', required: true, label: 'Nhóm / nhân sự' },
      mode: { type: 'enum', values: Object.keys(svc.PUNCH_MODES), required: true, label: 'Cách kiểm tra' }, location_ids: { type: 'array', of: 'int' }, note: { type: 'string', max: 500 },
    });
    if (d.scope === 'group' && !svc.getGroup(d.target_id)) throw badRequest('Không tìm thấy nhóm phân ca');
    if (d.scope === 'user' && !svc.userInfo(d.target_id)) throw badRequest('Không tìm thấy nhân sự');
    const locs = (d.location_ids || []).filter((id) => db.get('SELECT 1 FROM att_locations WHERE id = ? AND deleted_at IS NULL', id));
    if (['gps', 'ip_or_gps', 'ip_and_gps'].includes(d.mode) && !svc.locations().length) throw badRequest('Chưa có địa điểm chấm công nào; khai báo địa điểm trước khi áp dụng chấm công theo vị trí');
    const ex = db.get('SELECT * FROM att_punch_policies WHERE deleted_at IS NULL AND scope = ? AND target_id = ?', d.scope, d.target_id);
    let id;
    if (ex) { db.update('att_punch_policies', ex.id, { mode: d.mode, location_ids: JSON.stringify(locs), note: d.note || null, updated_at: T() }); id = ex.id; }
    else id = db.insert('att_punch_policies', { scope: d.scope, target_id: d.target_id, mode: d.mode, location_ids: JSON.stringify(locs), note: d.note || null, created_by: req.user.id, created_at: T(), updated_at: T() });
    const p = polOut(db.get('SELECT * FROM att_punch_policies WHERE id = ?', id));
    audit.log(req, 'attendance.policy.save', 'attendance_policy', id, `Áp dụng chấm công “${p.mode_label}” cho ${d.scope === 'user' ? 'nhân sự' : 'nhóm'} ${p.target_name}`, d);
    res.json({ id });
  }));
  r.delete('/policies/:id', ah(async (req, res) => {
    needManage(req);
    const p = db.get('SELECT * FROM att_punch_policies WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy chính sách');
    db.update('att_punch_policies', p.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'attendance.policy.delete', 'attendance_policy', p.id, `Bỏ chính sách chấm công riêng của ${polOut(p).target_name} (về mặc định)`);
    res.json({ ok: true });
  }));

  // ================================================================ CA MỞ
  const openRow = (id) => db.get(`SELECT o.*, g.name AS group_name, g.manager_id, s.code AS shift_code, s.name AS shift_name, s.start_time, s.end_time
                                  FROM att_open_shifts o JOIN att_groups g ON g.id = o.group_id LEFT JOIN att_shifts s ON s.id = o.shift_id
                                  WHERE o.id = ? AND o.deleted_at IS NULL`, id);
  const claimsOf = (oid) => db.all(`SELECT c.*, u.full_name FROM att_open_claims c JOIN users u ON u.id = c.user_id WHERE c.open_id = ? ORDER BY c.id`, oid);
  const cellOf = (uid, date) => db.get('SELECT * FROM att_schedules WHERE user_id = ? AND date = ? AND deleted_at IS NULL', uid, date);
  /** Danh sách ca mở trong tháng: thành viên thấy ca mở của nhóm mình; người phân ca thấy kèm đăng ký. */
  r.get('/open-shifts', (req, res) => {
    const { from, to } = svc.monthRange(req.query.month);
    const groups = svc.visibleGroups(req.user).filter((g) => !toInt(req.query.group_id) || g.id === toInt(req.query.group_id));
    if (!groups.length) return res.json([]);
    const rows = db.all(`SELECT o.*, g.name AS group_name, s.code AS shift_code, s.name AS shift_name, s.start_time, s.end_time, s.color AS shift_color
                         FROM att_open_shifts o JOIN att_groups g ON g.id = o.group_id LEFT JOIN att_shifts s ON s.id = o.shift_id
                         WHERE o.deleted_at IS NULL AND o.status <> 'cancelled' AND o.date BETWEEN ? AND ? AND o.group_id IN (${groups.map(() => '?').join(',')}) ORDER BY o.date, o.id`,
    from, to, ...groups.map((g) => g.id));
    res.json(rows.map((o) => {
      const g = groups.find((x) => x.id === o.group_id);
      const canSched = svc.canScheduleGroup(req.user, g);
      const claims = claimsOf(o.id);
      const mine = claims.filter((c) => c.user_id === req.user.id).pop() || null;
      const approved = claims.filter((c) => c.status === 'approved').length;
      return { ...o, approved_count: approved, can_schedule: canSched, my_claim: mine ? { id: mine.id, status: mine.status } : null,
        claims: canSched ? claims : claims.filter((c) => c.status === 'approved').map((c) => ({ id: c.id, user_id: c.user_id, full_name: c.full_name, status: c.status })),
        can_claim: o.status === 'open' && o.date >= today() && svc.groupMembers(o.group_id).includes(req.user.id) && (!mine || ['rejected', 'cancelled'].includes(mine.status)) };
    }));
  });
  r.post('/open-shifts', ah(async (req, res) => {
    const d = validate(req.body, {
      group_id: { type: 'int', required: true, label: 'Nhóm' }, date: { type: 'date', required: true, label: 'Ngày' }, shift_id: { type: 'int', required: true, label: 'Ca' },
      slots: { type: 'int', min: 1, max: 50, label: 'Số người cần' }, note: { type: 'string', max: 500 },
    });
    const g = svc.getGroup(d.group_id);
    if (!g) throw notFound('Không tìm thấy nhóm phân ca');
    if (!svc.canScheduleGroup(req.user, g)) throw forbidden('Bạn không phụ trách phân ca nhóm này');
    const s = svc.getShift(d.shift_id);
    if (!s || !s.active) throw badRequest('Ca làm việc không hợp lệ hoặc đã ngừng sử dụng');
    if (d.date < today()) throw badRequest('Chỉ đăng ca mở cho ngày từ hôm nay trở đi');
    svc.assertOpen(d.date, 'đăng ca mở');
    svc.assertScheduleOpen(d.date, g.id, 'đăng ca mở');
    const id = db.insert('att_open_shifts', { group_id: g.id, date: d.date, shift_id: s.id, slots: d.slots || 1, note: d.note || null, status: 'open', created_by: req.user.id, created_at: T(), updated_at: T() });
    svc.hist('open_shift', id, req.user.id, 'create', `đăng ca mở ${s.code} ngày ${fmtD(d.date)} (${d.slots || 1} người)`);
    const mem = svc.groupMembers(g.id).filter((x) => x !== req.user.id);
    if (mem.length) notify.send(mem, { type: 'attendance.open_shift', title: `Ca mở ngày ${fmtD(d.date)}: ${s.name} (${s.start_time}–${s.end_time})`, body: `${g.name}, cần ${d.slots || 1} người. ${d.note || 'Bấm để đăng ký nhận ca.'}`, link: `/attendance/schedule?group_id=${g.id}&month=${d.date.slice(0, 7)}`, actorId: req.user.id });
    audit.log(req, 'attendance.open_shift.create', 'attendance_group', g.id, `Đăng ca mở ${s.code} ngày ${fmtD(d.date)} nhóm “${g.name}” (${d.slots || 1} người)`);
    res.json({ id, notified: mem.length });
  }));
  r.post('/open-shifts/:id/cancel', ah(async (req, res) => {
    const o = openRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy ca mở');
    if (!svc.canScheduleGroup(req.user, svc.getGroup(o.group_id))) throw forbidden('Bạn không phụ trách phân ca nhóm này');
    if (o.status !== 'open') throw badRequest('Ca mở đã kết thúc');
    db.tx(() => {
      db.update('att_open_shifts', o.id, { status: 'cancelled', updated_at: T() });
      db.run(`UPDATE att_open_claims SET status = 'cancelled', updated_at = ? WHERE open_id = ? AND status = 'pending'`, T(), o.id);
    });
    const pend = claimsOf(o.id).filter((c) => c.status === 'cancelled').map((c) => c.user_id);
    if (pend.length) notify.send(pend, { type: 'attendance.open_shift', title: `Ca mở ngày ${fmtD(o.date)} đã hủy`, body: `${o.shift_name}, ${o.group_name}`, link: '/attendance/schedule', actorId: req.user.id });
    audit.log(req, 'attendance.open_shift.cancel', 'attendance_group', o.group_id, `Hủy ca mở ${o.shift_code} ngày ${fmtD(o.date)}`);
    res.json({ ok: true });
  }));
  r.post('/open-shifts/:id/claim', ah(async (req, res) => {
    const o = openRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy ca mở');
    if (o.status !== 'open') throw badRequest('Ca mở đã đủ người hoặc đã hủy');
    if (!svc.groupMembers(o.group_id).includes(req.user.id)) throw forbidden('Chỉ thành viên nhóm được đăng ký ca mở');
    if (o.date < today()) throw badRequest('Ca mở đã qua');
    const { note } = validate(req.body, { note: { type: 'string', max: 500 } });
    svc.assertOpen(o.date, 'đăng ký ca');
    svc.assertScheduleOpen(o.date, o.group_id, 'đăng ký ca');
    if (db.get(`SELECT 1 FROM att_open_claims WHERE open_id = ? AND user_id = ? AND status IN ('pending','approved')`, o.id, req.user.id)) throw conflict('Bạn đã đăng ký ca mở này');
    const cell = cellOf(req.user.id, o.date);
    if (cell && cell.shift_id) throw badRequest(`Bạn đã có ca ngày ${fmtD(o.date)}; không đăng ký thêm ca mở cùng ngày`);
    const un = svc.unavailableIn([req.user.id], o.date, o.date)[0];
    if (un) throw badRequest(`Bạn đã khai báo không sẵn sàng ngày ${fmtD(o.date)}; xóa khai báo trước khi đăng ký ca`);
    const id = db.insert('att_open_claims', { open_id: o.id, user_id: req.user.id, note: note || null, status: 'pending', created_at: T(), updated_at: T() });
    svc.hist('open_shift', o.id, req.user.id, 'claim', `đăng ký nhận ca${note ? `: ${note}` : ''}`);
    const approvers = [o.manager_id, o.created_by].filter((x, i, a) => x && x !== req.user.id && a.indexOf(x) === i);
    if (approvers.length) notify.send(approvers, { type: 'attendance.open_shift', title: `${req.user.full_name} đăng ký ca mở ngày ${fmtD(o.date)}`, body: `${o.shift_name} (${o.start_time}–${o.end_time}), ${o.group_name}`, link: `/attendance/schedule?group_id=${o.group_id}&month=${o.date.slice(0, 7)}`, actorId: req.user.id });
    audit.log(req, 'attendance.open_shift.claim', 'attendance_group', o.group_id, `Đăng ký ca mở ${o.shift_code} ngày ${fmtD(o.date)}`);
    res.json({ id });
  }));
  const claimRow = (id) => db.get('SELECT c.*, u.full_name FROM att_open_claims c JOIN users u ON u.id = c.user_id WHERE c.id = ?', id);
  r.post('/open-claims/:id/approve', ah(async (req, res) => {
    const c = claimRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đăng ký');
    const o = openRow(c.open_id);
    if (!o) throw notFound('Không tìm thấy ca mở');
    if (!svc.canScheduleGroup(req.user, svc.getGroup(o.group_id))) throw forbidden('Chỉ người phụ trách phân ca nhóm được chấp nhận');
    if (c.status !== 'pending') throw badRequest('Đăng ký không ở trạng thái chờ');
    if (o.status !== 'open') throw badRequest('Ca mở đã đủ người hoặc đã hủy');
    const { note } = validate(req.body, { note: { type: 'string', max: 500 } });
    svc.assertOpen(o.date, 'phân ca');
    svc.assertScheduleOpen(o.date, o.group_id, 'phân ca');
    const cell = cellOf(c.user_id, o.date);
    if (cell && cell.shift_id) throw badRequest(`${c.full_name} đã có ca ngày ${fmtD(o.date)}`);
    let filled = false;
    db.tx(() => {
      db.run(`UPDATE att_open_claims SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?`, req.user.id, T(), note || null, T(), c.id);
      if (cell) db.update('att_schedules', cell.id, { shift_id: o.shift_id, is_off: 0, status: 'published', group_id: o.group_id, note: `Ca mở #${o.id}`, published_at: T(), published_by: req.user.id, updated_at: T() });
      else db.insert('att_schedules', { user_id: c.user_id, date: o.date, shift_id: o.shift_id, is_off: 0, group_id: o.group_id, status: 'published', note: `Ca mở #${o.id}`, published_at: T(), published_by: req.user.id, created_by: req.user.id, created_at: T(), updated_at: T() });
      const n = db.value(`SELECT COUNT(*) FROM att_open_claims WHERE open_id = ? AND status = 'approved'`, o.id);
      if (n >= o.slots) {
        filled = true;
        db.update('att_open_shifts', o.id, { status: 'filled', updated_at: T() });
        db.run(`UPDATE att_open_claims SET status = 'rejected', decision_note = 'Ca đã đủ người', decided_by = ?, decided_at = ?, updated_at = ? WHERE open_id = ? AND status = 'pending'`, req.user.id, T(), T(), o.id);
      }
      svc.hist('open_shift', o.id, req.user.id, 'approve', `chấp nhận ${c.full_name} nhận ca${filled ? '; ca đã đủ người' : ''}`);
    });
    notify.send([c.user_id], { type: 'attendance.open_shift', title: `Bạn được nhận ca ${o.shift_code} ngày ${fmtD(o.date)}`, body: `${o.shift_name} (${o.start_time}–${o.end_time}), ${o.group_name}`, link: `/attendance?month=${o.date.slice(0, 7)}`, actorId: req.user.id });
    audit.log(req, 'attendance.open_shift.approve', 'attendance_group', o.group_id, `Chấp nhận ${c.full_name} nhận ca mở ${o.shift_code} ngày ${fmtD(o.date)}`);
    res.json({ ok: true, filled });
  }));
  r.post('/open-claims/:id/reject', ah(async (req, res) => {
    const c = claimRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đăng ký');
    const o = openRow(c.open_id);
    if (!o || !svc.canScheduleGroup(req.user, svc.getGroup(o.group_id))) throw forbidden('Chỉ người phụ trách phân ca nhóm được từ chối');
    if (c.status !== 'pending') throw badRequest('Đăng ký không ở trạng thái chờ');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 500, label: 'Lý do' } });
    db.run(`UPDATE att_open_claims SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?`, req.user.id, T(), reason, T(), c.id);
    svc.hist('open_shift', o.id, req.user.id, 'reject', `không nhận ${c.full_name}: ${reason}`);
    notify.send([c.user_id], { type: 'attendance.open_shift', title: `Đăng ký ca mở ngày ${fmtD(o.date)} không được chấp nhận`, body: reason, link: `/attendance/schedule?group_id=${o.group_id}`, actorId: req.user.id });
    audit.log(req, 'attendance.open_shift.reject', 'attendance_group', o.group_id, `Không chấp nhận ${c.full_name} nhận ca mở ngày ${fmtD(o.date)}: ${reason}`);
    res.json({ ok: true });
  }));
  r.post('/open-claims/:id/cancel', ah(async (req, res) => {
    const c = claimRow(toInt(req.params.id));
    if (!c || c.user_id !== req.user.id) throw forbidden('Chỉ người đăng ký được hủy');
    if (c.status !== 'pending') throw badRequest('Chỉ hủy được đăng ký đang chờ');
    db.run(`UPDATE att_open_claims SET status = 'cancelled', updated_at = ? WHERE id = ?`, T(), c.id);
    svc.hist('open_shift', c.open_id, req.user.id, 'cancel', 'hủy đăng ký nhận ca');
    audit.log(req, 'attendance.open_shift.unclaim', 'attendance_open_claim', c.id, 'Hủy đăng ký ca mở');
    res.json({ ok: true });
  }));

  // ================================================================ KHÔNG SẴN SÀNG
  r.get('/unavailability', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!svc.canViewUser(req.user, uid)) throw forbidden('Bạn không có quyền xem khai báo của người này');
    const from = E.isDate(String(req.query.from || '')) ? String(req.query.from) : E.addDays(today(), -31);
    const to = E.isDate(String(req.query.to || '')) ? String(req.query.to) : E.addDays(today(), 366);
    res.json(svc.unavailableIn([uid], from, to));
  });
  r.post('/unavailability', ah(async (req, res) => {
    const d = validate(req.body, {
      from_date: { type: 'date', required: true, label: 'Từ ngày' }, to_date: { type: 'date', label: 'Đến ngày' },
      from_time: { type: 'string', pattern: HM, label: 'Từ giờ' }, to_time: { type: 'string', pattern: HM, label: 'Đến giờ' }, reason: { type: 'string', max: 500 },
    });
    const to = d.to_date || d.from_date;
    if (to < d.from_date) throw badRequest('Đến ngày phải sau hoặc bằng từ ngày');
    if (d.from_date < today()) throw badRequest('Chỉ khai báo không sẵn sàng từ hôm nay trở đi');
    if ((E.dayIndex(to) - E.dayIndex(d.from_date)) > 92) throw badRequest('Mỗi lần khai báo tối đa 93 ngày');
    if (!!d.from_time !== !!d.to_time) throw badRequest('Nhập đủ từ giờ và đến giờ (hoặc để trống cả hai nếu không sẵn sàng cả ngày)');
    if (d.from_time && d.to_time <= d.from_time) throw badRequest('Đến giờ phải sau từ giờ');
    const id = db.insert('att_unavailability', { user_id: req.user.id, from_date: d.from_date, to_date: to, from_time: d.from_time || null, to_time: d.to_time || null, reason: d.reason || null, created_by: req.user.id, created_at: T() });
    // Báo người phụ trách phân ca các nhóm của mình
    const mgr = db.all(`SELECT DISTINCT g.manager_id FROM att_groups g JOIN att_group_members m ON m.group_id = g.id WHERE m.user_id = ? AND g.deleted_at IS NULL AND g.manager_id IS NOT NULL`, req.user.id)
      .map((x) => x.manager_id).filter((x) => x !== req.user.id);
    if (mgr.length) notify.send(mgr, { type: 'attendance.unavailable', title: `${req.user.full_name} khai báo không sẵn sàng ${d.from_date === to ? `ngày ${fmtD(to)}` : `từ ${fmtD(d.from_date)} đến ${fmtD(to)}`}`, body: d.reason || '', link: '/attendance/schedule', actorId: req.user.id });
    audit.log(req, 'attendance.unavailable.create', 'attendance_unavailability', id, `Khai báo không sẵn sàng ${fmtD(d.from_date)} đến ${fmtD(to)}`);
    res.json({ id });
  }));
  r.delete('/unavailability/:id', ah(async (req, res) => {
    const u = db.get('SELECT * FROM att_unavailability WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!u) throw notFound('Không tìm thấy khai báo');
    if (u.user_id !== req.user.id && !svc.canManage(req.user)) throw forbidden('Chỉ người khai báo được xóa');
    db.update('att_unavailability', u.id, { deleted_at: T() });
    audit.log(req, 'attendance.unavailable.delete', 'attendance_unavailability', u.id, `Xóa khai báo không sẵn sàng ${fmtD(u.from_date)} đến ${fmtD(u.to_date)}`);
    res.json({ ok: true });
  }));

  // ================================================================ KHÓA PHÂN CA THEO KHOẢNG NGÀY
  r.get('/schedule-locks', (req, res) => {
    const gid = toInt(req.query.group_id);
    res.json(db.all(`SELECT l.*, g.name AS group_name, u.full_name AS created_by_name FROM att_schedule_locks l LEFT JOIN att_groups g ON g.id = l.group_id
                     LEFT JOIN users u ON u.id = l.created_by WHERE l.deleted_at IS NULL ${gid ? 'AND (l.group_id IS NULL OR l.group_id = ?)' : ''} ORDER BY l.from_date DESC LIMIT 200`, ...(gid ? [gid] : [])));
  });
  r.post('/schedule-locks', ah(async (req, res) => {
    const d = validate(req.body, { group_id: { type: 'int', label: 'Nhóm' }, from_date: { type: 'date', required: true, label: 'Từ ngày' }, to_date: { type: 'date', required: true, label: 'Đến ngày' }, reason: { type: 'string', max: 500 } });
    if (d.to_date < d.from_date) throw badRequest('Đến ngày phải sau hoặc bằng từ ngày');
    if (d.group_id) { const g = svc.getGroup(d.group_id); if (!g) throw notFound('Không tìm thấy nhóm'); if (!svc.canScheduleGroup(req.user, g)) throw forbidden('Bạn không phụ trách phân ca nhóm này'); } else needManage(req);
    const id = db.insert('att_schedule_locks', { group_id: d.group_id || null, from_date: d.from_date, to_date: d.to_date, reason: d.reason || null, created_by: req.user.id, created_at: T() });
    audit.log(req, 'attendance.schedule.lock', 'attendance_schedule_lock', id, `Khóa phân ca ${d.group_id ? `nhóm “${svc.getGroup(d.group_id).name}”` : 'toàn cơ quan'} từ ${fmtD(d.from_date)} đến ${fmtD(d.to_date)}`);
    res.json({ id });
  }));
  r.delete('/schedule-locks/:id', ah(async (req, res) => {
    const l = db.get('SELECT * FROM att_schedule_locks WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!l) throw notFound('Không tìm thấy khóa phân ca');
    if (l.group_id) { if (!svc.canScheduleGroup(req.user, svc.getGroup(l.group_id))) throw forbidden('Bạn không phụ trách phân ca nhóm này'); } else needManage(req);
    db.update('att_schedule_locks', l.id, { deleted_at: T(), deleted_by: req.user.id });
    audit.log(req, 'attendance.schedule.unlock', 'attendance_schedule_lock', l.id, `Mở khóa phân ca từ ${fmtD(l.from_date)} đến ${fmtD(l.to_date)}`);
    res.json({ ok: true });
  }));

  // ================================================================ CHẤM CÔNG HỘ
  const canProxyFor = (user, uid) => svc.canManage(user) || (svc.can(user, PERM.proxy) && rbac.manages(user, uid) && uid !== user.id);
  /** Người phụ trách thêm dữ liệu chấm công cho nhiều người (giờ vào/ra) kèm lý do; ghi nguồn “chấm công hộ”. */
  r.post('/proxy-punch', ah(async (req, res) => {
    if (!svc.canManage(req.user) && !svc.can(req.user, PERM.proxy)) throw forbidden('Bạn không có quyền chấm công hộ');
    const d = validate(req.body, {
      user_ids: { type: 'array', of: 'int', required: true, label: 'Nhân sự' }, date: { type: 'date', required: true, label: 'Ngày' },
      check_in: { type: 'string', pattern: HM, label: 'Giờ vào' }, check_out: { type: 'string', pattern: HM, label: 'Giờ ra' },
      reason: { type: 'string', required: true, max: 1000, label: 'Lý do chấm công hộ' },
    });
    const ids = [...new Set(d.user_ids)];
    if (!ids.length) throw badRequest('Chưa chọn nhân sự');
    if (ids.length > 200) throw badRequest('Mỗi lần tối đa 200 người');
    if (!d.check_in && !d.check_out) throw badRequest('Nhập giờ vào và/hoặc giờ ra');
    if (d.date > today()) throw badRequest('Chỉ chấm công hộ cho ngày đã qua hoặc hôm nay');
    if (d.date < E.addDays(today(), -62)) throw badRequest('Chỉ chấm công hộ trong vòng 62 ngày gần nhất');
    svc.assertOpen(d.date, 'chấm công hộ');
    const tsIn = d.check_in ? `${d.date} ${d.check_in}:00` : null;
    let tsOut = d.check_out ? `${d.date} ${d.check_out}:00` : null;
    if (tsIn && tsOut && d.check_out <= d.check_in) tsOut = `${E.addDays(d.date, 1)} ${d.check_out}:00`;
    const results = [];
    db.tx(() => {
      for (const uid of ids) {
        const u = svc.userInfo(uid);
        if (!u) { results.push({ user_id: uid, ok: false, error: 'Không tìm thấy nhân sự' }); continue; }
        if (!canProxyFor(req.user, uid)) { results.push({ user_id: uid, full_name: u.full_name, ok: false, error: 'Ngoài phạm vi phụ trách' }); continue; }
        let added = 0;
        for (const [ts, kind] of [[tsIn, 'in'], [tsOut, 'out']]) {
          if (!ts) continue;
          if (db.get('SELECT 1 FROM att_punches WHERE user_id = ? AND ts = ? AND deleted_at IS NULL', uid, ts)) continue;
          db.insert('att_punches', { user_id: uid, ts, kind, source: 'proxy', method: 'proxy', note: `Chấm công hộ: ${d.reason}`, created_by: req.user.id, created_at: T() });
          added++;
        }
        results.push({ user_id: uid, full_name: u.full_name, ok: true, added });
      }
    });
    const okIds = results.filter((x) => x.ok && x.added).map((x) => x.user_id);
    if (okIds.length) notify.send(okIds, { type: 'attendance.proxy', title: `${req.user.full_name} đã chấm công hộ bạn ngày ${fmtD(d.date)}`, body: `${d.check_in ? `Vào ${d.check_in}` : ''}${d.check_in && d.check_out ? ', ' : ''}${d.check_out ? `ra ${d.check_out}` : ''}. Lý do: ${d.reason}`, link: `/attendance?month=${d.date.slice(0, 7)}`, actorId: req.user.id });
    audit.log(req, 'attendance.proxy_punch', 'attendance_punch', null, `Chấm công hộ ngày ${fmtD(d.date)} cho ${okIds.length}/${ids.length} người: ${d.reason}`, { user_ids: okIds, check_in: d.check_in, check_out: d.check_out });
    res.json({ total: ids.length, done: results.filter((x) => x.ok).length, results });
  }));
  r.get('/proxy-punches', (req, res) => {
    if (!svc.canManage(req.user) && !svc.can(req.user, PERM.proxy)) throw forbidden('Bạn không có quyền xem');
    const { from, to } = svc.monthRange(req.query.month);
    const rows = db.all(`SELECT p.id, p.user_id, p.ts, p.kind, p.note, p.created_at, u.full_name, c.full_name AS created_by_name FROM att_punches p
                         JOIN users u ON u.id = p.user_id LEFT JOIN users c ON c.id = p.created_by
                         WHERE p.deleted_at IS NULL AND p.source = 'proxy' AND p.ts >= ? AND p.ts < ? ORDER BY p.ts DESC LIMIT 2000`, `${from} 00:00:00`, `${E.addDays(to, 1)} 00:00:00`);
    res.json(svc.canManage(req.user) ? rows : rows.filter((x) => canProxyFor(req.user, x.user_id)));
  });

  // ================================================================ XÁC NHẬN BẢNG CÔNG
  /** Tình trạng xác nhận của tôi cho tháng. */
  r.get('/confirmation', (req, res) => {
    const { month } = svc.monthRange(req.query.month);
    const sheet = svc.sheetOf(month);
    const mine = db.get('SELECT * FROM att_confirmations WHERE month = ? AND user_id = ?', month, req.user.id) || null;
    res.json({ month, mine, deadline: sheet ? sheet.confirm_deadline : null, requested_at: sheet ? sheet.confirm_requested_at : null,
      can_confirm: (!sheet || sheet.status === 'open') && month <= today().slice(0, 7) });
  });
  r.post('/confirmation', ah(async (req, res) => {
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, status: { type: 'enum', values: ['agree', 'comment'], required: true, label: 'Ý kiến' }, comment: { type: 'string', max: 2000 } });
    if (d.month > today().slice(0, 7)) throw badRequest('Chưa đến tháng này');
    const sheet = svc.sheetOf(d.month);
    if (sheet && sheet.status !== 'open') throw badRequest(`Bảng công tháng ${monthLabel(d.month)} đã chốt, không xác nhận được nữa. Liên hệ Phòng HCTH nếu có ý kiến.`);
    if (d.status === 'comment' && !String(d.comment || '').trim()) throw badRequest('Nhập nội dung ý kiến về bảng công');
    const sum = svc.monthFor(req.user.id, d.month).summary;
    const ex = db.get('SELECT * FROM att_confirmations WHERE month = ? AND user_id = ?', d.month, req.user.id);
    const row = { status: d.status, comment: d.status === 'comment' ? d.comment : (d.comment || null), summary: JSON.stringify({ units_actual: sum.units_actual, units_standard: sum.units_standard, units_leave: sum.units_leave, ot_hours: sum.ot_hours, viol_under30: sum.viol_under30, viol_over30: sum.viol_over30 }), updated_at: T() };
    if (ex) db.run('UPDATE att_confirmations SET status = ?, comment = ?, summary = ?, updated_at = ?, response = NULL, responded_by = NULL, responded_at = NULL WHERE month = ? AND user_id = ?', row.status, row.comment, row.summary, row.updated_at, d.month, req.user.id);
    else db.run('INSERT INTO att_confirmations (month, user_id, status, comment, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', d.month, req.user.id, row.status, row.comment, row.summary, T(), T());
    if (d.status === 'comment') {
      notify.send(rbac.usersWithPerm(PERM.manage, { exact: true }).filter((x) => x !== req.user.id), { type: 'attendance.confirmation', title: `${req.user.full_name} có ý kiến về bảng công tháng ${monthLabel(d.month)}`, body: d.comment, link: `/attendance/timesheet?month=${d.month}&tab=confirm`, actorId: req.user.id });
    }
    audit.log(req, 'attendance.timesheet.confirm', 'attendance_timesheet', null, `${d.status === 'agree' ? 'Đồng ý' : 'Có ý kiến về'} bảng công tháng ${d.month}`);
    res.json({ ok: true });
  }));
  /** Tình trạng xác nhận của những người trong phạm vi xem bảng công. */
  r.get('/confirmations', (req, res) => {
    const { month } = svc.monthRange(req.query.month);
    let users = svc.scopeUsers(req.user);
    if (!users.length) throw forbidden('Bạn không có quyền xem tình trạng xác nhận bảng công');
    const dep = toInt(req.query.department_id);
    if (dep) { const ids = rbac.withDescendants([dep]); users = users.filter((u) => ids.has(u.department_id)); }
    const conf = new Map(db.all('SELECT * FROM att_confirmations WHERE month = ?', month).map((c) => [c.user_id, c]));
    const rem = new Map(db.all('SELECT * FROM att_confirm_reminders WHERE month = ?', month).map((c) => [c.user_id, c]));
    const sheet = svc.sheetOf(month);
    const rows = users.map((u) => {
      const c = conf.get(u.id); const rm = rem.get(u.id);
      return { user_id: u.id, full_name: u.full_name, department_name: u.department_name, status: c ? c.status : 'none', comment: c ? c.comment : null, confirmed_at: c ? c.updated_at : null,
        response: c ? c.response : null, responded_at: c ? c.responded_at : null, reminded_at: rm ? rm.reminded_at : null, remind_count: rm ? rm.remind_count : 0 };
    });
    const st = (s) => rows.filter((x) => x.status === s).length;
    res.json({ month, deadline: sheet ? sheet.confirm_deadline : null, requested_at: sheet ? sheet.confirm_requested_at : null, sheet_status: sheet ? sheet.status : 'open',
      stats: { total: rows.length, agree: st('agree'), comment: st('comment'), none: st('none') }, rows, can_remind: svc.canManage(req.user) });
  });
  /** Gửi đề nghị xác nhận (lần đầu, kèm hạn) hoặc nhắc những người chưa xác nhận. user_ids: chỉ nhắc những người này. */
  r.post('/confirmations/remind', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, deadline: { type: 'date', label: 'Hạn xác nhận' }, user_ids: { type: 'array', of: 'int' }, note: { type: 'string', max: 500 } });
    if (d.month > today().slice(0, 7)) throw badRequest('Chưa đến tháng này');
    let sheet = svc.sheetOf(d.month);
    if (sheet && sheet.status !== 'open') throw badRequest('Bảng công đã chốt, không cần nhắc xác nhận');
    if (!sheet) { db.insert('att_timesheets', { month: d.month, status: 'open', created_at: T(), updated_at: T() }); sheet = svc.sheetOf(d.month); }
    db.update('att_timesheets', sheet.id, { confirm_deadline: d.deadline || sheet.confirm_deadline || null, confirm_requested_at: sheet.confirm_requested_at || T(), confirm_requested_by: sheet.confirm_requested_by || req.user.id, updated_at: T() });
    const done = new Set(db.all('SELECT user_id FROM att_confirmations WHERE month = ?', d.month).map((x) => x.user_id));
    let targets = svc.activeUsers().map((u) => u.id).filter((id) => !done.has(id));
    if (d.user_ids && d.user_ids.length) targets = targets.filter((id) => d.user_ids.includes(id));
    const deadline = d.deadline || sheet.confirm_deadline;
    db.tx(() => {
      for (const uid of targets) {
        db.run(`INSERT INTO att_confirm_reminders (month, user_id, reminded_at, remind_count) VALUES (?, ?, ?, 1)
                ON CONFLICT(month, user_id) DO UPDATE SET reminded_at = excluded.reminded_at, remind_count = att_confirm_reminders.remind_count + 1`, d.month, uid, T());
      }
    });
    if (targets.length) {
      notify.send(targets, {
        type: 'attendance.confirmation', title: `Đề nghị xác nhận bảng công tháng ${monthLabel(d.month)}`,
        body: `${d.note ? `${d.note}. ` : ''}Xem bảng công của bạn và chọn “Đồng ý” hoặc “Có ý kiến”${deadline ? ` trước ngày ${fmtD(deadline)}` : ''}.`,
        link: `/attendance?month=${d.month}`, actorId: req.user.id,
      });
    }
    audit.log(req, 'attendance.timesheet.remind', 'attendance_timesheet', sheet.id, `Nhắc xác nhận bảng công tháng ${d.month}: ${targets.length} người`);
    res.json({ ok: true, reminded: targets.length });
  }));
  /** Phòng HCTH phản hồi ý kiến của nhân viên về bảng công. */
  r.post('/confirmations/:uid/respond', ah(async (req, res) => {
    needManage(req);
    const uid = toInt(req.params.uid);
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, response: { type: 'string', required: true, max: 2000, label: 'Nội dung phản hồi' } });
    const c = db.get('SELECT * FROM att_confirmations WHERE month = ? AND user_id = ?', d.month, uid);
    if (!c) throw notFound('Nhân sự chưa gửi ý kiến cho tháng này');
    db.run('UPDATE att_confirmations SET response = ?, responded_by = ?, responded_at = ? WHERE month = ? AND user_id = ?', d.response, req.user.id, T(), d.month, uid);
    notify.send([uid], { type: 'attendance.confirmation', title: `Phòng HCTH phản hồi ý kiến bảng công tháng ${monthLabel(d.month)}`, body: d.response, link: `/attendance?month=${d.month}`, actorId: req.user.id });
    audit.log(req, 'attendance.timesheet.respond', 'user', uid, `Phản hồi ý kiến bảng công tháng ${d.month} của ${svc.nameOf(uid)}`);
    res.json({ ok: true });
  }));

  // ================================================================ TỔNG HỢP CHO MODULE LƯƠNG, IN BẢNG CÔNG
  /** Số liệu tháng cấp cho module Lương (chỉ bảng “Đã duyệt” mới dùng để tính lương). */
  r.get('/month-summary', (req, res) => {
    if (!svc.canViewAll(req.user)) throw forbidden('Bạn không có quyền xem tổng hợp công toàn cơ quan');
    const { month } = svc.monthRange(req.query.month);
    res.json(svc.monthSummary(month));
  });
  /** Dữ liệu in bảng công tháng theo thể thức hành chính: cơ quan, ký hiệu, người ký theo các cấp duyệt. */
  r.get('/timesheet/print', (req, res) => {
    const users0 = svc.scopeUsers(req.user);
    if (!users0.length) throw forbidden('Bạn không có quyền in bảng công');
    const { month, from, to } = svc.monthRange(req.query.month);
    let users = users0;
    const dep = toInt(req.query.department_id);
    if (dep) { const ids = rbac.withDescendants([dep]); users = users.filter((u) => ids.has(u.department_id)); }
    const rows = svc.timesheet(users, month);
    const S = svc.symbols();
    const plain = { ...S, marks: false };
    const hol = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to).map((h) => [h.date, h.name]));
    const days = E.monthDays(month).map((d) => ({ date: d, dow: E.dow(d), holiday: hol.get(d) || null }));
    const appr = svc.approvalState(month);
    const sheet = svc.sheetOf(month);
    const deptRow = dep ? db.get('SELECT * FROM departments WHERE id = ?', dep) : null;
    const signers = appr.levels.map((l) => {
      let name = null; let at = null;
      if (l.key === 'dept_head') {
        if (deptRow) { const x = (l.departments || []).find((y) => y.id === deptRow.id); name = x ? (x.approved_by || x.head_name) : svc.nameOf(deptRow.head_user_id); at = x ? x.approved_at : null; }
      } else if (l.approvals.length) { name = l.approvals[l.approvals.length - 1].full_name; at = l.approvals[l.approvals.length - 1].created_at; }
      else if (l.key === 'director') name = svc.nameOf(rbac.directorId());
      else if (l.key === 'preparer' && sheet && sheet.locked_by) name = svc.nameOf(sheet.locked_by);
      return { key: l.key, label: l.label, name, at, status: l.status };
    });
    res.json({
      month, from, to, days, org: ctx.settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'), parent: ctx.settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
      department: deptRow ? deptRow.name : null, sheet_status: sheet ? sheet.status : 'open', legend: svc.symbolLegend(), signers,
      rows: rows.map((r0) => ({
        user: { id: r0.user.id, full_name: r0.user.full_name, title: r0.user.title, department_name: r0.user.department_name },
        codes: r0.days.map((d) => E.symbolCode(d, plain)), summary: r0.summary,
      })),
    });
  });
  void notFound; void fmtN;
}

module.exports = { buildExtRoutes };
