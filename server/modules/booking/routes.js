'use strict';
/**
 * API module ĐẶT LỊCH TÀI NGUYÊN (mount tại /api/booking):
 *  meta, tài nguyên (xe công, thiết bị; phòng họp chỉ đọc từ module Lịch họp), cấu hình, lịch tuần theo tài nguyên,
 *  kiểm tra trùng lịch, lượt đặt (đăng ký, sửa, duyệt, từ chối, hủy, trả/nhật ký xe), báo cáo sử dụng theo tháng (CSV).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');
const { PERM, KINDS, STATUS, BUSY, EQUIPMENT_CATEGORIES } = require('./service');

function buildRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify, auth, settings } = ctx;
  const T = () => now();
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const intParam = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };

  const kindsAvailable = () => Object.keys(KINDS).filter((k) => k !== 'room' || svc.hasRooms());
  const fmtBooking = (b) => `${b.title} (${svc.describeRange(b.start_at, b.end_at)})`;

  // ------------------------------------------------------------------ META
  r.get('/meta', (req, res) => {
    res.json({
      kinds: kindsAvailable().map((k) => ({ value: k, label: KINDS[k] })),
      statuses: STATUS,
      categories: EQUIPMENT_CATEGORIES,
      rooms_require_approval: svc.roomsNeedApproval(),
      perms: { manage: rbac.can(req.user, PERM.manage), approver: svc.isAnyApprover(req.user) },
      has_meetings: svc.hasMeetings(),
      features: { batch: true, rules: true, pickup: true, fuel: true }, // đợt 3
    });
  });

  // ------------------------------------------------------------------ TÀI NGUYÊN
  r.get('/resources', (req, res) => {
    const kind = KINDS[req.query.kind] ? req.query.kind : null;
    const all = req.query.all === '1' && rbac.can(req.user, PERM.manage);
    res.json(svc.listResources(kind, { activeOnly: !all }).map((x) => ({ ...x, label: svc.resourceLabel(x), can_approve: svc.isApproverOf(req.user, x), rules: svc.rulesOf ? svc.rulesOf(x.kind, x.id) : null })));
  });
  const resourceSchema = {
    kind: { type: 'enum', values: ['vehicle', 'equipment'], required: true, label: 'Loại tài nguyên' },
    name: { type: 'string', required: true, max: 200, label: 'Tên tài nguyên' },
    code: { type: 'string', max: 40, label: 'Mã' },
    plate_no: { type: 'string', max: 20, label: 'Biển số' },
    seats: { type: 'int', min: 1, max: 100, label: 'Số chỗ' },
    driver_id: { type: 'int', label: 'Lái xe' },
    driver_name: { type: 'string', max: 120, label: 'Lái xe (ngoài danh sách)' },
    category: { type: 'string', max: 100, label: 'Loại thiết bị' },
    location: { type: 'string', max: 200, label: 'Nơi để' },
    description: { type: 'string', max: 2000, label: 'Mô tả' },
    asset_code: { type: 'string', max: 60, label: 'Mã tài sản' },
    manager_id: { type: 'int', label: 'Người quản lý' },
    require_approval: { type: 'bool' },
    odometer: { type: 'int', min: 0, max: 9999999, label: 'Số km hiện tại' },
    active: { type: 'bool' },
    sort_order: { type: 'int' },
  };
  r.post('/resources', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const data = validate(req.body, resourceSchema);
    const t = T();
    const id = db.insert('bk_resources', {
      ...data, require_approval: data.require_approval === 0 ? 0 : 1, active: data.active === 0 ? 0 : 1,
      created_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'booking.resource.create', 'booking_resource', id, `Thêm ${KINDS[data.kind].toLowerCase()}: ${data.name}`);
    res.json({ id });
  }));
  r.put('/resources/:rid', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const rid = intParam(req.params.rid, 'tài nguyên');
    const cur = db.get('SELECT * FROM bk_resources WHERE id = ? AND deleted_at IS NULL', rid);
    if (!cur) throw notFound('Không tìm thấy tài nguyên');
    const data = validate(req.body, resourceSchema, { partial: true });
    delete data.kind; // không đổi loại tài nguyên đã có lượt đặt
    db.update('bk_resources', rid, { ...data, updated_at: T() });
    audit.log(req, 'booking.resource.update', 'booking_resource', rid, `Cập nhật tài nguyên: ${cur.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/resources/:rid', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const rid = intParam(req.params.rid, 'tài nguyên');
    const cur = db.get('SELECT * FROM bk_resources WHERE id = ? AND deleted_at IS NULL', rid);
    if (!cur) throw notFound('Không tìm thấy tài nguyên');
    const upcoming = db.value(`SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ? AND resource_id = ?
                               AND status IN ('pending','approved') AND end_at > ?`, cur.kind, rid, T());
    if (upcoming) throw badRequest(`Tài nguyên còn ${upcoming} lượt đặt chưa diễn ra. Hãy hủy các lượt đặt đó hoặc chuyển sang “Tạm ngừng sử dụng”.`);
    db.update('bk_resources', rid, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'booking.resource.delete', 'booking_resource', rid, `Xóa tài nguyên: ${cur.name}`);
    res.json({ ok: true });
  }));
  /** Nhật ký xe: các chuyến đã trả xe (km đầu, km cuối). */
  r.get('/resources/:rid/log', (req, res) => {
    const rid = intParam(req.params.rid, 'tài nguyên');
    const cur = db.get('SELECT * FROM bk_resources WHERE id = ? AND deleted_at IS NULL', rid);
    if (!cur) throw notFound('Không tìm thấy tài nguyên');
    const rows = db.all(`SELECT b.id, b.title, b.destination, b.start_at, b.end_at, b.km_start, b.km_end, b.returned_at, b.return_note, b.status,
                           u.full_name AS requester_name FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id
                         WHERE b.deleted_at IS NULL AND b.resource_kind = ? AND b.resource_id = ? AND b.status = 'completed'
                         ORDER BY b.start_at DESC LIMIT 100`, cur.kind, rid);
    res.json({ resource: { ...cur, label: svc.resourceLabel(cur) }, rows });
  });

  r.put('/settings', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const data = validate(req.body, { rooms_require_approval: { type: 'bool', required: true, label: 'Duyệt đặt phòng họp' } });
    settings.set('booking.rooms_require_approval', !!data.rooms_require_approval, req.user.id);
    audit.log(req, 'booking.settings', 'booking', null, `Đặt phòng họp ${data.rooms_require_approval ? 'cần duyệt' : 'không cần duyệt'}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ LỊCH TUẦN THEO TÀI NGUYÊN
  r.get('/calendar', (req, res) => {
    const kind = KINDS[req.query.kind] && (req.query.kind !== 'room' || svc.hasRooms()) ? req.query.kind : 'vehicle';
    const start = svc.weekStart(req.query.date);
    const end = svc.addDays(start, 6);
    const days = Array.from({ length: 7 }, (_, i) => svc.addDays(start, i));
    const lo = `${start} 00:00:00`; const hi = `${svc.addDays(end, 1)} 00:00:00`;
    const resources = svc.listResources(kind).map((x) => ({ id: x.id, kind: x.kind, name: x.name, label: svc.resourceLabel(x), seats: x.seats, plate_no: x.plate_no || null, category: x.category || null, location: x.location || null }));
    const items = db.all(`SELECT b.id, b.resource_kind, b.resource_id, b.title, b.start_at, b.end_at, b.status, b.destination, b.requester_id, u.full_name AS requester_name
                          FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id
                          WHERE b.deleted_at IS NULL AND b.resource_kind = ? AND b.status IN (${BUSY.map(() => '?').join(',')})
                            AND b.start_at < ? AND b.end_at > ? ORDER BY b.start_at`, kind, ...BUSY, hi, lo)
      .map((b) => ({ ...b, source: 'booking', link: `/booking/${b.id}`, mine: b.requester_id === req.user.id }));
    if (kind === 'room' && svc.hasMeetings()) {
      const ms = db.all(`SELECT m.id, m.room_id, m.title, m.start_at, m.end_at, m.in_week_schedule, u.full_name AS chair_name FROM mt_meetings m
                         LEFT JOIN users u ON u.id = m.chair_id
                         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id IS NOT NULL AND m.start_at < ? AND m.end_at > ?
                         ORDER BY m.start_at`, hi, lo);
      for (const m of ms) {
        const title = svc.meetingTitleFor(req.user, m);
        const visible = title === m.title;
        items.push({
          id: m.id, resource_kind: 'room', resource_id: m.room_id, title, start_at: m.start_at, end_at: m.end_at, status: 'meeting',
          requester_name: visible ? m.chair_name : null, source: 'meeting', link: visible ? `/meetings/${m.id}` : null,
        });
      }
      items.sort((a, b) => (a.start_at < b.start_at ? -1 : 1));
    }
    res.json({ kind, start, end, days, today: today(), resources, items });
  });

  /** Kiểm tra trùng lịch trước khi đăng ký (giao diện gọi khi đổi tài nguyên / thời gian). */
  r.get('/conflicts', (req, res) => {
    const kind = req.query.kind;
    const rid = toInt(req.query.resource_id);
    const v = validate(req.query, { start_at: { type: 'datetime' }, end_at: { type: 'datetime' } });
    if (!KINDS[kind] || !rid || !v.start_at || !v.end_at || v.end_at <= v.start_at) return res.json({ any: false, items: [] });
    const c = svc.conflicts(kind, rid, v.start_at, v.end_at, toInt(req.query.exclude) || 0);
    res.json({
      any: c.any,
      items: [
        ...c.bookings.map((b) => ({ type: 'booking', id: b.id, title: b.title, start_at: b.start_at, end_at: b.end_at, status: STATUS[b.status], by: b.requester_name })),
        ...c.meetings.map((m) => ({ type: 'meeting', id: m.id, title: svc.meetingTitleFor(req.user, m), start_at: m.start_at, end_at: m.end_at, status: 'Cuộc họp' })),
      ],
    });
  });

  // ------------------------------------------------------------------ DANH SÁCH
  function listQuery(user, q) {
    const where = ['b.deleted_at IS NULL']; const params = [];
    const uid = user.id;
    switch (q.scope) {
      case 'approve': {
        const a = svc.approverWhere(user);
        where.push(a.where, "b.status = 'pending'"); params.push(...a.params);
        break;
      }
      case 'all': break;
      default:
        where.push(`(b.requester_id = ? OR b.created_by = ? OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ?)
                     OR (b.resource_kind = 'vehicle' AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = b.resource_id AND x.driver_id = ?)))`);
        params.push(uid, uid, uid, uid);
    }
    if (KINDS[q.kind]) { where.push('b.resource_kind = ?'); params.push(q.kind); }
    if (q.resource_id) { where.push('b.resource_id = ?'); params.push(toInt(q.resource_id)); }
    if (q.status === 'open') where.push(`b.status IN ('pending','approved')`);
    else if (STATUS[q.status]) { where.push('b.status = ?'); params.push(q.status); }
    if (q.when === 'upcoming') { where.push('b.end_at >= ?'); params.push(T()); }
    if (q.from) { where.push('b.end_at >= ?'); params.push(`${String(q.from).slice(0, 10)} 00:00:00`); }
    if (q.to) { where.push('b.start_at <= ?'); params.push(`${String(q.to).slice(0, 10)} 23:59:59`); }
    if (q.q) { where.push('(b.title LIKE ? OR b.destination LIKE ? OR u.full_name LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT b.*, u.full_name AS requester_name, d.name AS department_name, dc.full_name AS decided_by_name
      FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id LEFT JOIN departments d ON d.id = b.department_id
      LEFT JOIN users dc ON dc.id = b.decided_by WHERE ${where}`;
  const resCache = () => { const m = new Map(); return (k, id) => { const key = `${k}:${id}`; if (!m.has(key)) m.set(key, svc.getResource(k, id)); return m.get(key); }; };
  function decorate(rows, user) {
    const res = resCache();
    return rows.map((b) => {
      const x = res(b.resource_kind, b.resource_id);
      return { ...b, resource_label: x ? svc.resourceLabel(x) : '(đã xóa)', can_approve: b.status === 'pending' && svc.isApproverOf(user, x) };
    });
  }

  r.get('/bookings', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const order = req.query.scope === 'approve' ? 'b.start_at ASC' : 'b.start_at DESC';
    const limit = Math.min(1000, toInt(req.query.limit) || 300);
    res.json(decorate(db.all(`${LIST_SQL(where)} ORDER BY ${order} LIMIT ${limit}`, ...params), req.user));
  });
  r.get('/counts', (req, res) => {
    const c = (scope, extra = {}) => { const { where, params } = listQuery(req.user, { scope, ...extra }); return db.value(`SELECT COUNT(*) FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id WHERE ${where}`, ...params); };
    res.json({ mine: c('mine', { status: 'open', when: 'upcoming' }), approve: svc.isAnyApprover(req.user) ? c('approve') : 0 });
  });

  // ------------------------------------------------------------------ ĐĂNG KÝ
  const bookingSchema = {
    resource_kind: { type: 'enum', values: Object.keys(KINDS), required: true, label: 'Loại tài nguyên' },
    resource_id: { type: 'int', required: true, label: 'Tài nguyên' },
    title: { type: 'string', required: true, max: 300, label: 'Mục đích sử dụng' },
    start_at: { type: 'datetime', required: true, label: 'Thời gian bắt đầu' },
    end_at: { type: 'datetime', required: true, label: 'Thời gian kết thúc' },
    destination: { type: 'string', max: 300, label: 'Điểm đến' },
    pickup: { type: 'string', max: 300, label: 'Điểm đón' },
    passengers: { type: 'int', min: 1, max: 100, label: 'Số người' },
    participants: { type: 'array', of: 'int', label: 'Người tham gia, đi cùng' },
    participants_text: { type: 'string', max: 1000, label: 'Khách, người ngoài cơ quan' },
    note: { type: 'string', max: 3000, label: 'Ghi chú' },
    requester_id: { type: 'int', label: 'Người sử dụng' },
  };
  function checkSeats(res, data) {
    if (res.kind !== 'vehicle' || !res.seats) return;
    const n = data.passengers || (svc.uniq(data.participants).filter((x) => x !== data.requester_id).length + 1);
    if (n > res.seats) throw badRequest(`Số người đi (${n}) vượt quá số chỗ của xe (${res.seats} chỗ)`);
  }

  r.post('/bookings', ah(async (req, res) => {
    const data = validate(req.body, bookingSchema);
    svc.checkTimes(data.start_at, data.end_at);
    const resource = svc.getResource(data.resource_kind, data.resource_id);
    if (!resource) throw notFound('Không tìm thấy tài nguyên');
    if (!resource.active) throw badRequest('Tài nguyên đang tạm ngừng sử dụng');
    const isApprover = svc.isApproverOf(req.user, resource);
    // Đăng ký thay người khác: chỉ người quản lý tài nguyên
    const requesterId = data.requester_id && data.requester_id !== req.user.id ? (isApprover ? data.requester_id : null) : req.user.id;
    if (!requesterId) throw forbidden('Chỉ người quản lý tài nguyên được đăng ký thay người khác');
    const requester = db.get(`SELECT id, full_name, department_id FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, requesterId);
    if (!requester) throw badRequest('Người sử dụng không hợp lệ');
    if (!isApprover && data.start_at < now(new Date(Date.now() - 15 * 60000))) throw badRequest('Không đăng ký lùi thời gian đã qua. Liên hệ người quản lý tài nguyên để ghi nhận bổ sung.');
    if (data.resource_kind === 'vehicle' && !data.destination) throw badRequest('Cần nhập điểm đến khi đặt xe');
    data.requester_id = requesterId;
    checkSeats(resource, data);
    const ruleErr = svc.ruleProblem ? svc.ruleProblem(resource, data.start_at, data.end_at, requesterId, { isApprover }) : null;
    if (ruleErr) throw badRequest(ruleErr);
    const autoApprove = !resource.require_approval || isApprover;
    const t = T();
    const id = db.tx(() => {
      const c = svc.conflicts(data.resource_kind, data.resource_id, data.start_at, data.end_at);
      if (c.any) throw conflict(svc.conflictMessage(req.user, c));
      const bid = db.insert('bk_bookings', {
        resource_kind: data.resource_kind, resource_id: data.resource_id, title: data.title, start_at: data.start_at, end_at: data.end_at,
        destination: data.destination || null, pickup: data.pickup || null, passengers: data.passengers || null,
        participants_text: data.participants_text || null, note: data.note || null,
        requester_id: requesterId, department_id: requester.department_id || null,
        status: autoApprove ? 'approved' : 'pending',
        decided_by: autoApprove ? req.user.id : null, decided_at: autoApprove ? t : null,
        decision_note: autoApprove ? (resource.require_approval ? 'Người quản lý tài nguyên tự đăng ký' : 'Tài nguyên không cần duyệt') : null,
        created_by: req.user.id, created_at: t, updated_at: t,
      });
      svc.setParticipants(bid, (data.participants || []).filter((x) => x !== requesterId));
      svc.hist(bid, req.user.id, 'create', `đăng ký ${KINDS[data.resource_kind].toLowerCase()} ${svc.resourceLabel(resource)}${autoApprove ? ' (tự động duyệt)' : ''}`);
      if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) ctx.files.attach(req.user, req.body.file_ids, 'booking', bid);
      return bid;
    });
    const b = svc.get(id);
    const label = svc.resourceLabel(resource);
    if (autoApprove) {
      notify.send([requesterId, resource.driver_id, ...svc.participantIds(id)], {
        type: 'booking.approved', title: `Lịch ${KINDS[resource.kind].toLowerCase()} đã được xác nhận: ${label}`,
        body: fmtBooking(b), link: `/booking/${id}`, entity: 'booking', entityId: id, actorId: req.user.id,
      });
    } else {
      notify.send(svc.approverIds(resource), {
        type: 'booking.pending', title: `${req.user.full_name} đăng ký ${KINDS[resource.kind].toLowerCase()}: ${label}`,
        body: fmtBooking(b), link: `/booking/${id}`, entity: 'booking', entityId: id, actorId: req.user.id,
      });
    }
    audit.log(req, 'booking.create', 'booking', id, `Đặt ${label}: ${data.title}`, { start_at: data.start_at, end_at: data.end_at, status: b.status });
    res.json({ id, status: b.status });
  }));

  const load = (req) => {
    const b = svc.get(toInt(req.params.id));
    if (!b) throw notFound('Không tìm thấy lượt đặt');
    return b;
  };

  r.get('/bookings/:id', (req, res) => {
    const b = load(req);
    const me = req.user;
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    const involved = svc.isInvolved(me, b);
    const isApprover = svc.isApproverOf(me, resource);
    const out = db.get(LIST_SQL('b.id = ?'), b.id);
    out.resource = resource ? { ...resource, label: svc.resourceLabel(resource), driver_user_name: resource.driver_id ? svc.nameOf(resource.driver_id) : null, manager_name: resource.manager_id ? svc.nameOf(resource.manager_id) : null } : null;
    out.kind_label = KINDS[b.resource_kind];
    out.participants = svc.participantIds(b.id);
    out.history = involved ? db.all(`SELECT h.*, u.full_name AS user_name FROM bk_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.booking_id = ? ORDER BY h.id DESC`, b.id) : [];
    out.returned_by_name = b.returned_by ? svc.nameOf(b.returned_by) : null;
    out.picked_up_by_name = b.picked_up_by ? svc.nameOf(b.picked_up_by) : null;
    out.rules = svc.rulesOf ? svc.rulesOf(b.resource_kind, b.resource_id) : null;
    out.group_count = b.group_id ? db.value('SELECT COUNT(*) FROM bk_bookings WHERE group_id = ? AND deleted_at IS NULL', b.group_id) : 0;
    out.cancelled_by_name = b.cancelled_by ? svc.nameOf(b.cancelled_by) : null;
    const open = ['pending', 'approved'].includes(b.status);
    const isOwner = [b.requester_id, b.created_by].includes(me.id);
    const isDriver = resource && resource.driver_id === me.id;
    out.conflicts = b.status === 'pending' ? (() => { const c = svc.conflicts(b.resource_kind, b.resource_id, b.start_at, b.end_at, b.id); return c.any ? svc.conflictMessage(me, c) : null; })() : null;
    out.can = {
      involved,
      approve: b.status === 'pending' && isApprover,
      edit: (b.status === 'pending' && (isOwner || isApprover)) || (b.status === 'approved' && isApprover),
      cancel: open && (isApprover || (isOwner && b.end_at > T())),
      return: b.status === 'approved' && (isOwner || isDriver || isApprover) && b.start_at <= T(),
      edit_log: b.status === 'completed' && isApprover,
      pickup: b.status === 'approved' && !b.picked_up_at && (isOwner || isDriver || isApprover || out.participants.includes(me.id)) && b.start_at <= now(new Date(Date.now() + 2 * 3600000)),
      change_resource: open && !b.picked_up_at && (isApprover || (isOwner && b.end_at > T())),
      group_cancel: !!b.group_id && (isOwner || isApprover),
    };
    out.can.return = out.can.return || (b.status === 'approved' && !!b.picked_up_at && (isOwner || isDriver || isApprover));
    res.json(out);
  });

  r.put('/bookings/:id', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    const isApprover = svc.isApproverOf(req.user, resource);
    const isOwner = [b.requester_id, b.created_by].includes(req.user.id);
    if (!((b.status === 'pending' && (isOwner || isApprover)) || (b.status === 'approved' && isApprover))) throw forbidden('Chỉ sửa được lượt đặt đang chờ duyệt (người đăng ký) hoặc do người quản lý tài nguyên sửa');
    const data = validate(req.body, bookingSchema, { partial: true });
    delete data.requester_id;
    // Đổi tài nguyên: chỉ trong cùng loại
    const kind = b.resource_kind;
    const rid = data.resource_id || b.resource_id;
    const target = rid === b.resource_id ? resource : svc.getResource(kind, rid);
    if (!target) throw notFound('Không tìm thấy tài nguyên');
    if (rid !== b.resource_id && !target.active) throw badRequest('Tài nguyên đang tạm ngừng sử dụng');
    const start = data.start_at || b.start_at; const end = data.end_at || b.end_at;
    svc.checkTimes(start, end);
    const merged = { ...b, ...data, requester_id: b.requester_id, participants: data.participants || svc.participantIds(b.id) };
    checkSeats(target, merged);
    if (svc.ruleProblem && (start !== b.start_at || end !== b.end_at || rid !== b.resource_id)) {
      const ruleErr = svc.ruleProblem(target, start, end, b.requester_id, { isApprover: svc.isApproverOf(req.user, target), excludeId: b.id });
      if (ruleErr) throw badRequest(ruleErr);
    }
    if (kind === 'vehicle' && data.destination !== undefined && !data.destination) throw badRequest('Cần nhập điểm đến khi đặt xe');
    // Đổi sang tài nguyên người sửa không duyệt được → lượt đặt quay về chờ duyệt
    const backToPending = b.status === 'approved' && !svc.isApproverOf(req.user, target);
    db.tx(() => {
      const c = svc.conflicts(kind, rid, start, end, b.id);
      if (c.any) throw conflict(svc.conflictMessage(req.user, c));
      const upd = { updated_at: T() };
      for (const k of ['resource_id', 'title', 'start_at', 'end_at', 'destination', 'pickup', 'passengers', 'participants_text', 'note']) if (data[k] !== undefined) upd[k] = data[k];
      if (start !== b.start_at || end !== b.end_at) upd.reminded_at = null;
      if (backToPending) Object.assign(upd, { status: 'pending', decided_by: null, decided_at: null, decision_note: null });
      db.update('bk_bookings', b.id, upd);
      if (data.participants) svc.setParticipants(b.id, data.participants.filter((x) => x !== b.requester_id));
      svc.hist(b.id, req.user.id, 'update', `cập nhật lượt đặt: ${svc.describeRange(start, end)}${rid !== b.resource_id ? `, đổi sang ${svc.resourceLabel(target)}` : ''}`);
    });
    if (!isOwner) notify.send([b.requester_id], { type: 'booking.updated', title: `${req.user.full_name} cập nhật lượt đặt: ${b.title}`, body: svc.describeRange(start, end), link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id });
    audit.log(req, 'booking.update', 'booking', b.id, `Sửa lượt đặt: ${b.title}`, data);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ DUYỆT / TỪ CHỐI / HỦY / TRẢ
  r.post('/bookings/:id/approve', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    if (!svc.isApproverOf(req.user, resource)) throw forbidden('Chỉ người quản lý tài nguyên được duyệt');
    if (b.status !== 'pending') throw badRequest('Lượt đặt không ở trạng thái chờ duyệt');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.tx(() => {
      // Kiểm tra lại: cuộc họp có thể đã đặt phòng sau khi lượt đặt được đăng ký
      const c = svc.conflicts(b.resource_kind, b.resource_id, b.start_at, b.end_at, b.id);
      if (c.any) throw conflict(`${svc.conflictMessage(req.user, c)}. Không thể duyệt — hãy từ chối hoặc đổi thời gian.`);
      db.update('bk_bookings', b.id, { status: 'approved', decided_by: req.user.id, decided_at: T(), decision_note: note || null, updated_at: T() });
      svc.hist(b.id, req.user.id, 'approve', `duyệt lượt đặt${note ? `: ${note}` : ''}`);
    });
    notify.send([b.requester_id, b.created_by, resource && resource.driver_id, ...svc.participantIds(b.id)], {
      type: 'booking.approved', title: `Đã duyệt lịch ${KINDS[b.resource_kind].toLowerCase()}: ${svc.resourceLabel(resource)}`,
      body: `${fmtBooking(b)}${note ? `. ${note}` : ''}`, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id,
    });
    audit.log(req, 'booking.approve', 'booking', b.id, `Duyệt lượt đặt: ${b.title}`);
    res.json({ ok: true });
  }));

  r.post('/bookings/:id/reject', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    if (!svc.isApproverOf(req.user, resource)) throw forbidden('Chỉ người quản lý tài nguyên được từ chối');
    if (b.status !== 'pending') throw badRequest('Lượt đặt không ở trạng thái chờ duyệt');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do từ chối' } });
    db.update('bk_bookings', b.id, { status: 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: note, updated_at: T() });
    svc.hist(b.id, req.user.id, 'reject', `từ chối: ${note}`);
    notify.send([b.requester_id, b.created_by], {
      type: 'booking.rejected', title: `Không duyệt lượt đặt: ${b.title}`, body: `${svc.resourceLabel(resource)}, ${svc.describeRange(b.start_at, b.end_at)}. Lý do: ${note}`,
      link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id,
    });
    audit.log(req, 'booking.reject', 'booking', b.id, `Từ chối lượt đặt: ${b.title}`, { note });
    res.json({ ok: true });
  }));

  r.post('/bookings/:id/cancel', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    const isApprover = svc.isApproverOf(req.user, resource);
    const isOwner = [b.requester_id, b.created_by].includes(req.user.id);
    if (!['pending', 'approved'].includes(b.status)) throw badRequest('Lượt đặt đã kết thúc hoặc đã hủy');
    if (!isApprover && !(isOwner && b.end_at > T())) throw forbidden('Chỉ người đăng ký (trước khi kết thúc) hoặc người quản lý tài nguyên được hủy');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } });
    db.update('bk_bookings', b.id, { status: 'cancelled', cancelled_by: req.user.id, cancelled_at: T(), cancel_reason: reason, updated_at: T() });
    svc.hist(b.id, req.user.id, 'cancel', `hủy lượt đặt: ${reason}`);
    const to = b.status === 'approved'
      ? [b.requester_id, b.created_by, resource && resource.driver_id, ...svc.participantIds(b.id), ...(isOwner ? svc.approverIds(resource) : [])]
      : (isOwner ? svc.approverIds(resource) : [b.requester_id, b.created_by]);
    notify.send(to, {
      type: 'booking.cancelled', title: `${req.user.full_name} đã hủy lượt đặt: ${b.title}`, body: `${svc.resourceLabel(resource)}, ${svc.describeRange(b.start_at, b.end_at)}. Lý do: ${reason}`,
      link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id,
    });
    audit.log(req, 'booking.cancel', 'booking', b.id, `Hủy lượt đặt: ${b.title}`, { reason });
    res.json({ ok: true });
  }));

  /** Trả xe / trả thiết bị — với xe: ghi nhật ký (km đầu, km cuối, ghi chú). */
  const returnSchema = {
    fuel_end_pct: { type: 'int', min: 0, max: 100, label: 'Mức nhiên liệu khi trả (%)' }, fuel_liters: { type: 'number', min: 0, max: 10000, label: 'Số lít nhiên liệu đổ thêm' },
    fuel_cost: { type: 'int', min: 0, max: 1000000000, label: 'Chi phí nhiên liệu (đồng)' }, fuel_start_pct: { type: 'int', min: 0, max: 100, label: 'Mức nhiên liệu khi nhận (%)' },
    km_start: { type: 'int', min: 0, max: 9999999, label: 'Số km đầu' },
    km_end: { type: 'int', min: 0, max: 9999999, label: 'Số km cuối' },
    returned_at: { type: 'datetime', label: 'Thời gian trả' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  function checkKm(kind, data) {
    if (kind !== 'vehicle') return;
    if (data.km_start === undefined || data.km_start === null || data.km_end === undefined || data.km_end === null) throw badRequest('Cần nhập số km đầu và số km cuối của chuyến xe');
    if (data.km_end < data.km_start) throw badRequest('Số km cuối phải lớn hơn hoặc bằng số km đầu');
    if (data.km_end - data.km_start > 10000) throw badRequest('Quãng đường vượt quá 10.000 km, kiểm tra lại số km');
  }
  r.post('/bookings/:id/return', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    const isApprover = svc.isApproverOf(req.user, resource);
    const isOwner = [b.requester_id, b.created_by].includes(req.user.id);
    const isDriver = resource && resource.driver_id === req.user.id;
    if (b.status !== 'approved') throw badRequest('Chỉ ghi nhận trả với lượt đặt đã duyệt');
    if (!isOwner && !isDriver && !isApprover) throw forbidden('Chỉ người đăng ký, lái xe hoặc người quản lý tài nguyên được ghi nhận trả');
    if (b.start_at > T() && !b.picked_up_at) throw badRequest('Chưa đến thời gian sử dụng'); // đã nhận sớm (trong 02 giờ trước) thì được trả
    const data = validate(req.body, returnSchema);
    if ((data.km_start === undefined || data.km_start === null) && b.km_start !== null && b.km_start !== undefined) data.km_start = b.km_start; // đã ghi khi nhận xe
    checkKm(b.resource_kind, data);
    const t = T();
    const car = b.resource_kind === 'vehicle';
    db.tx(() => {
      db.update('bk_bookings', b.id, {
        status: 'completed', km_start: car ? data.km_start : null, km_end: car ? data.km_end : null,
        returned_at: data.returned_at || t, return_note: data.note || null, returned_by: req.user.id, updated_at: t,
        fuel_start_pct: car ? (data.fuel_start_pct ?? b.fuel_start_pct ?? null) : null, fuel_end_pct: car ? (data.fuel_end_pct ?? null) : null,
        fuel_liters: car ? (data.fuel_liters ?? null) : null, fuel_cost: car ? (data.fuel_cost ?? null) : null, picked_up_at: b.picked_up_at || (b.start_at <= t ? b.start_at : t),
      });
      if (b.resource_kind === 'vehicle' && resource && (resource.odometer || 0) < data.km_end) db.update('bk_resources', resource.id, { odometer: data.km_end, updated_at: t });
      svc.hist(b.id, req.user.id, 'return', b.resource_kind === 'vehicle' ? `trả xe, km ${data.km_start} – ${data.km_end} (${data.km_end - data.km_start} km)${data.note ? `: ${data.note}` : ''}` : `ghi nhận đã trả${data.note ? `: ${data.note}` : ''}`);
    });
    if (!isApprover) notify.send(svc.approverIds(resource), { type: 'booking.returned', title: `${req.user.full_name} đã trả ${KINDS[b.resource_kind].toLowerCase()}: ${svc.resourceLabel(resource)}`, body: data.note || null, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id });
    audit.log(req, 'booking.return', 'booking', b.id, `Trả tài nguyên: ${b.title}`, data);
    res.json({ ok: true });
  }));
  /** Người quản lý sửa nhật ký xe đã ghi. */
  r.put('/bookings/:id/log', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    if (!svc.isApproverOf(req.user, resource)) throw forbidden('Chỉ người quản lý tài nguyên được sửa nhật ký');
    if (b.status !== 'completed') throw badRequest('Lượt đặt chưa ghi nhận trả');
    const data = validate(req.body, returnSchema);
    checkKm(b.resource_kind, data);
    const car = b.resource_kind === 'vehicle';
    db.update('bk_bookings', b.id, {
      km_start: car ? data.km_start : null, km_end: car ? data.km_end : null,
      returned_at: data.returned_at || b.returned_at, return_note: data.note ?? b.return_note, updated_at: T(),
      fuel_start_pct: car ? (data.fuel_start_pct ?? b.fuel_start_pct ?? null) : null, fuel_end_pct: car ? (data.fuel_end_pct ?? b.fuel_end_pct ?? null) : null,
      fuel_liters: car ? (data.fuel_liters ?? b.fuel_liters ?? null) : null, fuel_cost: car ? (data.fuel_cost ?? b.fuel_cost ?? null) : null,
    });
    svc.hist(b.id, req.user.id, 'log', b.resource_kind === 'vehicle' ? `sửa nhật ký xe: km ${data.km_start} – ${data.km_end}` : 'sửa ghi chú trả');
    audit.log(req, 'booking.log', 'booking', b.id, `Sửa nhật ký: ${b.title}`, data);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ BÁO CÁO SỬ DỤNG THEO THÁNG
  function monthBounds(month) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) month = today().slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    return { month, lo: `${month}-01 00:00:00`, hi: `${next}-01 00:00:00` };
  }
  r.get('/report', auth.requirePerm(PERM.manage), (req, res) => {
    const { month, lo, hi } = monthBounds(req.query.month);
    const kind = KINDS[req.query.kind] ? req.query.kind : null;
    const kinds = kind ? [kind] : kindsAvailable();
    const rows = [];
    for (const k of kinds) {
      for (const x of svc.listResources(k, { activeOnly: false })) {
        const bs = db.all(`SELECT start_at, end_at, status, km_start, km_end, requester_id, fuel_liters, fuel_cost FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ? AND resource_id = ?
                           AND status IN ('approved','completed') AND start_at >= ? AND start_at < ?`, k, x.id, lo, hi);
        let meetings = [];
        if (k === 'room' && svc.hasMeetings()) {
          meetings = db.all(`SELECT start_at, end_at FROM mt_meetings WHERE deleted_at IS NULL AND status <> 'cancelled' AND room_id = ? AND start_at >= ? AND start_at < ?`, x.id, lo, hi);
        }
        const hours = bs.reduce((s, b) => s + svc.hoursBetween(b.start_at, b.end_at), 0);
        const km = bs.reduce((s, b) => s + (b.km_end !== null && b.km_start !== null ? b.km_end - b.km_start : 0), 0);
        const mh = meetings.reduce((s, m) => s + svc.hoursBetween(m.start_at, m.end_at), 0);
        if (!x.active && !bs.length && !meetings.length) continue;
        rows.push({
          kind: k, kind_label: KINDS[k], resource_id: x.id, name: svc.resourceLabel(x), code: x.code || x.plate_no || '',
          count: bs.length, completed: bs.filter((b) => b.status === 'completed').length, hours: Math.round(hours * 10) / 10,
          km: k === 'vehicle' ? km : null, users: new Set(bs.map((b) => b.requester_id)).size,
          meetings: k === 'room' ? meetings.length : null, meeting_hours: k === 'room' ? Math.round(mh * 10) / 10 : null,
          not_returned: k !== 'room' ? bs.filter((b) => b.status === 'approved' && b.end_at < T()).length : null,
          fuel_liters: k === 'vehicle' ? Math.round(bs.reduce((s, b) => s + (Number(b.fuel_liters) || 0), 0) * 10) / 10 : null,
          fuel_cost: k === 'vehicle' ? bs.reduce((s, b) => s + (Number(b.fuel_cost) || 0), 0) : null,
        });
      }
    }
    if (['csv', 'xlsx'].includes(req.query.format) && req.query.detail === '1') {
      const detail = db.all(`${LIST_SQL(`b.deleted_at IS NULL AND b.status IN ('approved','completed') AND b.start_at >= ? AND b.start_at < ? ${kind ? 'AND b.resource_kind = ?' : ''}`)} ORDER BY b.resource_kind, b.resource_id, b.start_at`,
        lo, hi, ...(kind ? [kind] : []));
      const dec = decorate(detail, req.user);
      return sendCsv(res, `nhat-ky-su-dung-tai-nguyen-${month}.csv`, [
        { label: 'Loại', value: (b) => KINDS[b.resource_kind] }, { label: 'Tài nguyên', key: 'resource_label' }, { label: 'Mục đích', key: 'title' },
        { label: 'Bắt đầu', key: 'start_at' }, { label: 'Kết thúc', key: 'end_at' }, { label: 'Số giờ', value: (b) => Math.round(svc.hoursBetween(b.start_at, b.end_at) * 10) / 10 },
        { label: 'Người sử dụng', key: 'requester_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Điểm đến', key: 'destination' },
        { label: 'Km đầu', key: 'km_start' }, { label: 'Km cuối', key: 'km_end' }, { label: 'Số km', value: (b) => (b.km_end !== null && b.km_start !== null ? b.km_end - b.km_start : '') },
        { label: 'Nhận lúc', key: 'picked_up_at' }, { label: 'Nhiên liệu khi nhận (%)', key: 'fuel_start_pct' }, { label: 'Nhiên liệu khi trả (%)', key: 'fuel_end_pct' },
        { label: 'Số lít đổ thêm', key: 'fuel_liters' }, { label: 'Chi phí nhiên liệu (đồng)', key: 'fuel_cost' },
        { label: 'Trạng thái', value: (b) => STATUS[b.status] }, { label: 'Ghi chú khi trả', key: 'return_note' },
      ], dec);
    }
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `bao-cao-su-dung-tai-nguyen-${month}.csv`, [
        { label: 'Loại', key: 'kind_label' }, { label: 'Tài nguyên', key: 'name' }, { label: 'Mã, biển số', key: 'code' },
        { label: 'Số lượt đặt', key: 'count' }, { label: 'Đã hoàn thành', key: 'completed' }, { label: 'Số giờ sử dụng', key: 'hours' },
        { label: 'Số km', key: 'km' }, { label: 'Số lít nhiên liệu', key: 'fuel_liters' }, { label: 'Chi phí nhiên liệu (đồng)', key: 'fuel_cost' },
        { label: 'Số người sử dụng', key: 'users' }, { label: 'Chưa ghi nhận trả', key: 'not_returned' },
        { label: 'Cuộc họp đặt phòng', key: 'meetings' }, { label: 'Số giờ họp', key: 'meeting_hours' },
      ], rows);
    }
    const total = (k) => rows.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    res.json({ month, rows, totals: { count: total('count'), hours: Math.round(total('hours') * 10) / 10, km: total('km'), meetings: total('meetings'), fuel_liters: Math.round(total('fuel_liters') * 10) / 10, fuel_cost: total('fuel_cost') } });
  });
}

module.exports = { buildRoutes };
