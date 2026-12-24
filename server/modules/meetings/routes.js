'use strict';
/**
 * API LỊCH HỌP & LỊCH CÔNG TÁC TUẦN: phòng họp, cuộc họp/sự kiện (chặn trùng phòng, cảnh báo trùng lịch thành viên),
 * phản hồi tham dự, điểm danh, biên bản – kết luận (giao việc), lịch công tác tuần.
 * Cuộc họp lặp lại: API /series… ở series.js; tại đây xử lý sửa/hủy "chỉ lần này" hoặc "lần này và các lần sau".
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');
const { KINDS, RESPONSE, ATTENDANCE, PERM, LATE_THRESHOLD, NO_ROOM, uniq } = require('./service');

const pad = (n) => String(n).padStart(2, '0');
const fmtDT = (s) => (s ? `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
/** Thứ Hai của tuần chứa ngày cho trước. */
function mondayOf(s) {
  const d = parseD(s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s : today());
  const dow = d.getDay() || 7;
  d.setDate(d.getDate() - dow + 1);
  return ymd(d);
}
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

const mSchema = {
  title: { type: 'string', required: true, max: 300, label: 'Tiêu đề' },
  kind: { type: 'enum', values: Object.keys(KINDS), required: true, label: 'Loại cuộc họp' },
  start_at: { type: 'datetime', required: true, label: 'Thời gian bắt đầu' },
  end_at: { type: 'datetime', required: true, label: 'Thời gian kết thúc' },
  room_id: { type: 'int', label: 'Phòng họp' }, location: { type: 'string', max: 300, label: 'Địa điểm' },
  chair_id: { type: 'int', label: 'Chủ trì' }, chair_text: { type: 'string', max: 200 },
  secretary_id: { type: 'int', label: 'Thư ký' }, department_id: { type: 'int' },
  guests: { type: 'string', max: 3000 }, agenda: { type: 'string', max: 20000 },
  participants_text: { type: 'string', max: 1000 },
  in_week_schedule: { type: 'bool' }, all_staff: { type: 'bool' },
};
const roomSchema = {
  name: { type: 'string', required: true, max: 120, label: 'Tên phòng' }, capacity: { type: 'int', min: 0, max: 10000, label: 'Sức chứa' },
  location: { type: 'string', max: 300 }, equipment: { type: 'string', max: 1000 }, active: { type: 'bool' }, sort_order: { type: 'int' },
};

function buildRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify, files, auth } = ctx;
  const T = () => now();
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('rid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('cid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const load = (req) => {
    const m = svc.get(toInt(req.params.id));
    if (!m) throw notFound('Không tìm thấy cuộc họp');
    if (!svc.canView(req.user, m)) throw forbidden('Bạn không có quyền xem cuộc họp này');
    return m;
  };
  const where = (m) => (m.room_id ? (svc.getRoom(m.room_id) || {}).name || '' : (m.location || ''));
  const notifyM = (m, ids, title, body, actorId) => notify.send(ids, {
    type: 'meeting', title: `${title}: ${m.title}`.slice(0, 300), body, link: `/meetings/${m.id}`, entity: 'meeting', entityId: m.id, actorId,
  });

  // ------------------------------------------------------------ Danh mục, cấu hình
  r.get('/meta', (req, res) => {
    res.json({
      kinds: KINDS, responses: RESPONSE, attendance: ATTENDANCE, lateThreshold: LATE_THRESHOLD,
      remindMinutes: Number(ctx.settings.get('meetings.remind_minutes', 30)) || 30,
      rooms: db.all('SELECT * FROM mt_rooms WHERE deleted_at IS NULL ORDER BY active DESC, sort_order, name'),
      perms: {
        rooms: rbac.can(req.user, PERM.rooms), viewAll: rbac.can(req.user, PERM.viewAll),
        fixed: rbac.isAdmin(req.user) || rbac.can(req.user, PERM.fixed), admin: rbac.isAdmin(req.user),
        stats: rbac.can(req.user, PERM.viewAll) || rbac.can(req.user, 'meetings.stats') || (req.user.managedDeptIds || []).length > 0, templates: rbac.can(req.user, 'meetings.templates'),
      },
      series: ctx.meetingsSeries ? {
        horizonDays: ctx.meetingsSeries.horizonDays(),
        roles: require('./series').SERIES_ROLES, statuses: require('./series').SERIES_STATUS, freqs: require('./series').FREQ,
      } : null,
      workHours: {
        morning: [ctx.settings.get('work.morning_start', '07:30'), ctx.settings.get('work.morning_end', '11:30')],
        afternoon: [ctx.settings.get('work.afternoon_start', '13:00'), ctx.settings.get('work.afternoon_end', '17:00')],
      },
      orgName: ctx.settings.get('org.name', ''), parentOrg: ctx.settings.get('org.parent', ''),
    });
  });

  // ------------------------------------------------------------ Phòng họp
  r.get('/rooms', (req, res) => {
    const rows = db.all(`SELECT r.*, (SELECT COUNT(*) FROM mt_meetings m WHERE m.room_id = r.id AND m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.end_at >= ?) AS upcoming
                         FROM mt_rooms r WHERE r.deleted_at IS NULL ${req.query.active === '1' ? 'AND r.active = 1' : ''} ORDER BY r.active DESC, r.sort_order, r.name`, T());
    res.json(rows);
  });
  r.get('/rooms/schedule', (req, res) => {
    const from = String(req.query.from || today()).slice(0, 10);
    const to = String(req.query.to || addDays(from, 6)).slice(0, 10);
    const rows = db.all(`SELECT m.id, m.title, m.kind, m.start_at, m.end_at, m.room_id, m.chair_id, m.created_by, m.in_week_schedule, u.full_name AS chair_name
                         FROM mt_meetings m LEFT JOIN users u ON u.id = m.chair_id
                         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id IS NOT NULL AND m.start_at < ? AND m.end_at > ?
                         ORDER BY m.start_at`, `${to} 23:59:59`, `${from} 00:00:00`);
    // Lịch phòng là thông tin công khai (ai cũng cần biết phòng bận); tiêu đề chỉ hiện với người được xem
    res.json({ from, to, items: rows.map((m) => (svc.canView(req.user, m) ? { ...m, can_view: true } : { id: m.id, room_id: m.room_id, start_at: m.start_at, end_at: m.end_at, title: 'Đã có lịch', can_view: false })) });
  });
  r.post('/rooms', auth.requirePerm(PERM.rooms), ah(async (req, res) => {
    const data = validate(req.body, roomSchema);
    const id = db.insert('mt_rooms', { ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'meeting_room.create', 'meeting_room', id, `Thêm phòng họp ${data.name}`);
    res.json({ id });
  }));
  r.put('/rooms/:rid', auth.requirePerm(PERM.rooms), ah(async (req, res) => {
    const room = svc.getRoom(toInt(req.params.rid));
    if (!room) throw notFound('Không tìm thấy phòng họp');
    const data = validate(req.body, roomSchema, { partial: true });
    db.update('mt_rooms', room.id, { ...data, updated_at: T() });
    audit.log(req, 'meeting_room.update', 'meeting_room', room.id, `Sửa phòng họp ${room.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/rooms/:rid', auth.requirePerm(PERM.rooms), ah(async (req, res) => {
    const room = svc.getRoom(toInt(req.params.rid));
    if (!room) throw notFound('Không tìm thấy phòng họp');
    const future = db.value(`SELECT COUNT(*) FROM mt_meetings WHERE room_id = ? AND deleted_at IS NULL AND status <> 'cancelled' AND end_at >= ?`, room.id, T());
    if (future) throw badRequest(`Phòng còn ${future} lịch họp sắp tới — hãy chuyển lịch hoặc ngừng sử dụng phòng thay vì xóa`);
    db.update('mt_rooms', room.id, { deleted_at: T() });
    audit.log(req, 'meeting_room.delete', 'meeting_room', room.id, `Xóa phòng họp ${room.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Kiểm tra trùng lịch
  function expandMembers(body, data) {
    const ids = uniq(body.member_ids);
    if (data.all_staff) ids.push(...svc.allStaff());
    ids.push(...svc.deptMembers(body.member_dept_ids));
    return uniq([...ids, data.chair_id, data.secretary_id]);
  }
  r.post('/check', ah(async (req, res) => {
    const v = validate(req.body, { start_at: mSchema.start_at, end_at: mSchema.end_at, room_id: mSchema.room_id, chair_id: mSchema.chair_id, secretary_id: mSchema.secretary_id, all_staff: mSchema.all_staff });
    if (!v.end_at || v.end_at <= v.start_at) return res.json({ room_conflict: null, member_conflicts: [], invalid: true });
    const members = expandMembers(req.body, v);
    const room = v.room_id ? svc.getRoom(v.room_id) : null;
    const rc = svc.roomConflict(v.room_id, v.start_at, v.end_at, toInt(req.body.exclude_id));
    res.json({
      room_conflict: svc.shapeRoomConflict(req.user, rc),
      member_conflicts: svc.shapeMemberConflicts(req.user, svc.memberConflicts(members, v.start_at, v.end_at, toInt(req.body.exclude_id))),
      capacity_warning: room && room.capacity && members.length > room.capacity ? `Số thành phần (${members.length}) vượt sức chứa phòng (${room.capacity})` : null,
      member_count: members.length,
    });
  }));

  // ------------------------------------------------------------ Danh sách
  function listQuery(user, q) {
    const w = ['m.deleted_at IS NULL']; const p = [];
    const vis = svc.visibleWhere(user, 'm');
    w.push(vis.where); p.push(...vis.params);
    const u = user.id;
    switch (q.scope) {
      case 'mine': w.push(`(m.created_by = ? OR m.chair_id = ? OR m.secretary_id = ? OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ?))`); p.push(u, u, u, u); break;
      case 'invites': w.push(`EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ? AND x.response = 'pending') AND m.status = 'scheduled' AND m.end_at >= ?`); p.push(u, T()); break;
      case 'created': w.push('(m.created_by = ? OR m.chair_id = ? OR m.secretary_id = ?)'); p.push(u, u, u); break;
      case 'org': w.push('m.in_week_schedule = 1'); break;
      default: break;
    }
    if (q.from) { w.push('m.end_at >= ?'); p.push(`${String(q.from).slice(0, 10)} 00:00:00`); }
    if (q.to) { w.push('m.start_at <= ?'); p.push(`${String(q.to).slice(0, 10)} 23:59:59`); }
    if (q.when === 'upcoming') { w.push('m.end_at >= ?'); p.push(T()); }
    if (q.when === 'past') { w.push('m.end_at < ?'); p.push(T()); }
    if (q.kind) { w.push('m.kind = ?'); p.push(String(q.kind)); }
    if (q.room_id) { w.push('m.room_id = ?'); p.push(toInt(q.room_id)); }
    if (q.status) { w.push('m.status = ?'); p.push(String(q.status)); }
    if (q.dept_id) {
      w.push(`(m.department_id = ? OR EXISTS (SELECT 1 FROM mt_members x JOIN users xu ON xu.id = x.user_id WHERE x.meeting_id = m.id AND xu.department_id = ?))`);
      p.push(toInt(q.dept_id), toInt(q.dept_id));
    }
    if (q.q) { w.push('(m.title LIKE ? OR m.agenda LIKE ? OR m.location LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    return { where: w.join(' AND '), params: p };
  }
  const LIST_SQL = (w) => `SELECT m.*, r.name AS room_name, cu.full_name AS chair_name, su.full_name AS secretary_name, d.name AS department_name,
      (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id) AS member_count,
      (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'accept') AS accept_count,
      (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'decline') AS decline_count
    FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id LEFT JOIN users cu ON cu.id = m.chair_id
    LEFT JOIN users su ON su.id = m.secretary_id LEFT JOIN departments d ON d.id = m.department_id WHERE ${w}`;
  function decorate(m, uid) {
    const me = uid ? db.get('SELECT response, response_note, attendance, late_minutes, excused FROM mt_members WHERE meeting_id = ? AND user_id = ?', m.id, uid) : null;
    m.my_response = me ? me.response : null;
    m.my_attendance = me ? me.attendance : null;
    m.my_late_minutes = me ? me.late_minutes : null;
    m.my_excused = me ? me.excused : 0;
    m.place = m.room_name || m.location || '';
    m.kind_name = KINDS[m.kind] || m.kind;
    return m;
  }
  /** Hàng danh sách/lịch tuần: nội dung kết luận chỉ trả khi người xem có quyền như ở trang chi tiết (ext.js). */
  const guardRow = (m, user) => (ctx.meetingsExt ? ctx.meetingsExt.guardListRow(m, user) : m);
  const membersOf = (mid) => db.all(`SELECT x.*, u.full_name AS user_name, u.department_id, d.name AS department_name FROM mt_members x
      JOIN users u ON u.id = x.user_id LEFT JOIN departments d ON d.id = u.department_id WHERE x.meeting_id = ?
      ORDER BY CASE x.role WHEN 'chair' THEN 0 WHEN 'secretary' THEN 1 ELSE 2 END, d.sort_order, u.sort_order, u.full_name`, mid);
  const csvCols = [
    { label: 'Ngày', value: (m) => fmtD(m.start_at) }, { label: 'Bắt đầu', value: (m) => m.start_at.slice(11, 16) }, { label: 'Kết thúc', value: (m) => fmtDT(m.end_at) },
    { label: 'Nội dung', key: 'title' }, { label: 'Loại', key: 'kind_name' }, { label: 'Địa điểm', key: 'place' },
    { label: 'Chủ trì', value: (m) => m.chair_name || m.chair_text || '' }, { label: 'Thư ký', key: 'secretary_name' },
    { label: 'Thành phần', key: 'participants_label' }, { label: 'Lịch công tác tuần', value: (m) => (m.in_week_schedule ? 'Có' : '') },
    { label: 'Trạng thái', value: (m) => (m.status === 'cancelled' ? 'Đã hủy' : 'Theo lịch') },
  ];

  r.get('/', (req, res) => {
    const { where: w, params } = listQuery(req.user, req.query);
    const order = req.query.when === 'past' ? 'm.start_at DESC' : 'm.start_at';
    const limit = Math.min(3000, toInt(req.query.limit) || 500);
    const rows = db.all(`${LIST_SQL(w)} ORDER BY ${order} LIMIT ${limit}`, ...params).map((m) => guardRow(decorate(m, req.user.id), req.user));
    if (req.query.format === 'csv') {
      rows.forEach((m) => { m.participants_label = svc.participantsLabel(m, membersOf(m.id)); });
      return sendCsv(res, 'danh-sach-cuoc-hop.csv', csvCols, rows);
    }
    res.json(rows);
  });

  r.get('/counts', (req, res) => {
    const out = {};
    for (const scope of ['mine', 'invites', 'created']) {
      const { where: w, params } = listQuery(req.user, { scope, when: 'upcoming', status: 'scheduled' });
      out[scope] = db.value(`SELECT COUNT(*) FROM mt_meetings m WHERE ${w}`, ...params);
    }
    res.json(out);
  });

  // ------------------------------------------------------------ Lịch công tác tuần
  r.get('/week', (req, res) => {
    const start = mondayOf(String(req.query.date || today()));
    const end = addDays(start, 6);
    const scope = ['org', 'mine', 'dept', 'all'].includes(req.query.scope) ? req.query.scope : 'org';
    const q = { scope: scope === 'all' || scope === 'dept' ? '' : scope, from: start, to: end };
    if (scope === 'dept') q.dept_id = req.query.dept_id || req.user.department_id || 0;
    if (req.query.include_cancelled !== '1') q.status = 'scheduled';
    const { where: w, params } = listQuery(req.user, q);
    const rows = db.all(`${LIST_SQL(w)} ORDER BY m.start_at, m.end_at`, ...params).map((m) => {
      guardRow(decorate(m, req.user.id), req.user);
      const members = membersOf(m.id);
      m.member_ids = members.map((x) => x.user_id);
      m.participants_label = svc.participantsLabel(m, members);
      return m;
    });
    if (req.query.format === 'csv') {
      return sendCsv(res, `lich-cong-tac-tuan-${start}.csv`, [
        { label: 'Thứ, ngày', value: (m) => `${WD[parseD(m.start_at).getDay()]}, ${fmtD(m.start_at)}` },
        { label: 'Buổi', value: (m) => (m.start_at.slice(11, 13) < '12' ? 'Sáng' : 'Chiều') }, ...csvCols.slice(1),
      ], rows);
    }
    res.json({ start, end, scope, days: [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(start, i)), items: rows });
  });

  // ------------------------------------------------------------ Tạo cuộc họp
  function validateMeeting(req, data, excludeId) {
    svc.checkTimes(data.start_at, data.end_at);
    if (data.room_id) {
      const room = svc.getRoom(data.room_id);
      if (!room) throw badRequest('Phòng họp không tồn tại');
      if (!room.active) throw badRequest(`Phòng “${room.name}” đang ngừng sử dụng`);
    }
    if (!data.room_id && !data.location) throw badRequest('Cần chọn phòng họp hoặc nhập địa điểm');
    if (data.room_id) {
      const rc = svc.roomConflict(data.room_id, data.start_at, data.end_at, excludeId);
      if (rc) {
        const vis = rc.booking_id || svc.canView(req.user, svc.get(rc.id));
        throw conflict(`Phòng họp đã có lịch từ ${rc.start_at.slice(11, 16)} đến ${fmtDT(rc.end_at)}${vis ? `: “${rc.title}”` : ''} — vui lòng chọn phòng hoặc thời gian khác`);
      }
    }
  }
  function syncMembers(mid, memberIdsAll, data, creatorId) {
    const existing = new Map(db.all('SELECT user_id, role, attendance FROM mt_members WHERE meeting_id = ?', mid).map((x) => [x.user_id, x]));
    const want = new Set(memberIdsAll);
    const added = []; const removed = [];
    for (const [uid, row] of existing) {
      if (!want.has(uid)) {
        if (row.attendance) continue; // đã điểm danh thì giữ lại
        db.run('DELETE FROM mt_members WHERE meeting_id = ? AND user_id = ?', mid, uid);
        removed.push(uid);
      }
    }
    for (const uid of want) {
      const role = uid === data.chair_id ? 'chair' : uid === data.secretary_id ? 'secretary' : 'member';
      if (existing.has(uid)) db.run('UPDATE mt_members SET role = ? WHERE meeting_id = ? AND user_id = ?', role, mid, uid);
      else {
        db.run(`INSERT INTO mt_members (meeting_id, user_id, role, response, responded_at) VALUES (?, ?, ?, ?, ?)`,
          mid, uid, role, uid === creatorId ? 'accept' : 'pending', uid === creatorId ? T() : null);
        added.push(uid);
      }
    }
    return { added, removed };
  }

  r.post('/', ah(async (req, res) => {
    const data = validate(req.body, mSchema);
    data.in_week_schedule = data.in_week_schedule ? 1 : 0;
    data.all_staff = data.all_staff ? 1 : 0;
    if (data.kind === 'flag_ceremony' && req.body.all_staff === undefined) data.all_staff = 1;
    if (!data.chair_id && !data.chair_text) data.chair_id = req.user.id;
    validateMeeting(req, data, 0);
    const members = expandMembers(req.body, data);
    if (!members.length) throw badRequest('Cần chọn thành phần tham dự');
    const t = T();
    const id = db.tx(() => {
      const mid = db.insert('mt_meetings', { ...data, status: 'scheduled', created_by: req.user.id, created_at: t, updated_at: t });
      syncMembers(mid, members, data, req.user.id);
      files.attach(req.user, req.body.file_ids || [], 'meeting', mid);
      svc.hist(mid, req.user.id, 'create', `tạo lịch: ${fmtDT(data.start_at)} – ${data.end_at.slice(11, 16)}`);
      return mid;
    });
    const m = svc.get(id);
    notifyM(m, members, `${req.user.full_name} mời bạn tham dự`, `${fmtDT(m.start_at)} tại ${where(m)}`, req.user.id);
    const warnings = svc.shapeMemberConflicts(req.user, svc.memberConflicts(members, data.start_at, data.end_at, id));
    audit.log(req, 'meeting.create', 'meeting', id, `Tạo cuộc họp: ${data.title}`, { start: data.start_at, room: data.room_id });
    if (ctx.events) ctx.events.emit('meeting.created', { id, type: 'meeting', title: m.title, actor_id: req.user.id, kind: m.kind, start_at: m.start_at, end_at: m.end_at, room_id: m.room_id || null, series_id: null });
    res.json({ id, warnings });
  }));

  // ------------------------------------------------------------ Chi tiết
  r.get('/:id', (req, res) => {
    const m = load(req);
    const me = req.user;
    const full = decorate(db.get(LIST_SQL('m.id = ?'), m.id), me.id);
    full.members = membersOf(m.id);
    full.participants_label = svc.participantsLabel(m, full.members);
    full.conclusions = db.all(`SELECT c.*, u.full_name AS assignee_name ${ctx.tasksService ? ', t.status AS task_status, t.progress AS task_progress, t.due_date AS task_due, t.completed_at AS task_completed_at' : ''}
                               FROM mt_conclusions c LEFT JOIN users u ON u.id = c.assignee_id ${ctx.tasksService ? 'LEFT JOIN tasks t ON t.id = c.task_id AND t.deleted_at IS NULL' : ''}
                               WHERE c.meeting_id = ? AND c.deleted_at IS NULL ORDER BY c.sort_order, c.id`, m.id);
    full.history = db.all(`SELECT h.*, u.full_name AS user_name FROM mt_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.meeting_id = ? ORDER BY h.id DESC`, m.id);
    full.minutes_by_name = svc.nameOf(m.minutes_by);
    full.created_by_name = svc.nameOf(m.created_by);
    const manage = svc.canManage(me, m);
    const started = m.start_at <= now(new Date(Date.now() + 30 * 60000));
    full.perm = {
      manage, edit: manage && m.status === 'scheduled', cancel: manage && m.status === 'scheduled',
      remove: manage && !db.get('SELECT 1 FROM mt_members WHERE meeting_id = ? AND attendance IS NOT NULL', m.id),
      respond: m.status === 'scheduled' && svc.isMember(m.id, me.id) && m.end_at >= T(),
      attendance: manage && m.status === 'scheduled' && started,
      minutes: manage, conclusions: manage, assign: manage && !!ctx.tasksService,
      upload: manage || svc.isMember(m.id, me.id),
    };
    full.has_tasks = !!ctx.tasksService;
    if (ctx.meetingsExt) ctx.meetingsExt.decorateDetail(full, me, m); // đợt 3: chương trình, chuẩn bị, ghi chú, biểu quyết, kết luận, khách mời
    // Thuộc chuỗi lặp lại
    const ss = ctx.meetingsSeries;
    const series = m.series_id && ss ? ss.get(m.series_id) : null;
    full.series = series ? {
      id: series.id, title: series.title, rule_text: ss.ruleText(series), status: series.status,
      can_manage: ss.canManage(me, series), detached: !!m.series_detached,
    } : null;
    const issue = series ? ss.openIssue(m.id) : null;
    if (issue) {
      const c = issue.conflict_meeting_id ? svc.get(issue.conflict_meeting_id) : null;
      full.series_issue = { ...issue, conflict_title: c ? (svc.canView(me, c) ? c.title : 'Đã có lịch') : null };
    } else full.series_issue = null;
    // Gợi ý điểm danh: thành viên có đơn nghỉ/công tác đã duyệt trong ngày họp (module Nghỉ phép – nếu có)
    const timeoff = (ctx.modules || []).find((x) => x.id === 'timeoff');
    if (full.perm.attendance && timeoff && typeof timeoff.leaveSummary === 'function') {
      const day = m.start_at.slice(0, 10);
      for (const x of full.members) {
        try {
          const s = timeoff.leaveSummary(ctx, x.user_id, day, day) || {};
          x.on_leave = Object.values(s.byType || {}).reduce((a, b) => a + (Number(b) || 0), 0) > 0;
        } catch (_) { x.on_leave = false; }
      }
    }
    res.json(full);
  });

  // ------------------------------------------------------------ Sửa
  r.put('/:id', ah(async (req, res) => {
    const m = load(req);
    // Cuộc họp lặp lại: "lần này và các lần sau" → cập nhật chuỗi + các lần chưa diễn ra (series.js)
    if (req.body.scope === 'following') {
      if (!m.series_id || !ctx.meetingsSeries) throw badRequest('Cuộc họp này không thuộc chuỗi lặp lại');
      const out = ctx.meetingsSeries.editFollowing(req, m);
      return res.json({
        ok: true, series_id: m.series_id, ...out,
        conflicts: out.conflicts.map((c) => ({ ...c, conflict_title: c.conflict_meeting_id && svc.canView(req.user, svc.get(c.conflict_meeting_id)) ? c.conflict_title : (c.conflict_meeting_id ? 'Đã có lịch' : null) })),
      });
    }
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ người tạo, chủ trì hoặc thư ký được sửa cuộc họp');
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    const data = validate(req.body, mSchema, { partial: true });
    const merged = { ...m, ...data };
    if (data.in_week_schedule !== undefined) merged.in_week_schedule = data.in_week_schedule ? 1 : 0;
    if (data.all_staff !== undefined) merged.all_staff = data.all_staff ? 1 : 0;
    if (data.room_id === null && !merged.location) throw badRequest('Cần chọn phòng họp hoặc nhập địa điểm');
    validateMeeting(req, merged, m.id);
    const timeChanged = merged.start_at !== m.start_at || merged.end_at !== m.end_at;
    const placeChanged = merged.room_id !== m.room_id || merged.location !== m.location;
    const upd = { ...data, updated_at: T() };
    if (data.in_week_schedule !== undefined) upd.in_week_schedule = merged.in_week_schedule;
    if (data.all_staff !== undefined) upd.all_staff = merged.all_staff;
    if (timeChanged) upd.reminded_at = null;
    if (m.series_id) upd.series_detached = 1; // "chỉ lần này": lần họp đã sửa riêng, giữ nguyên khi tác vụ sinh lịch chạy
    let diff = { added: [], removed: [] };
    const touchMembers = req.body.member_ids !== undefined || req.body.member_dept_ids !== undefined || data.all_staff !== undefined || data.chair_id !== undefined || data.secretary_id !== undefined;
    db.tx(() => {
      db.update('mt_meetings', m.id, upd);
      if (touchMembers) {
        const current = req.body.member_ids !== undefined ? [] : svc.memberIds(m.id);
        const members = uniq([...current, ...expandMembers(req.body, merged)]);
        if (!members.length) throw badRequest('Cần chọn thành phần tham dự');
        diff = syncMembers(m.id, members, merged, m.created_by);
      }
      if (timeChanged) db.run(`UPDATE mt_members SET response = 'pending', responded_at = NULL WHERE meeting_id = ? AND response = 'decline'`, m.id);
      const chg = [timeChanged ? `thời gian → ${fmtDT(merged.start_at)} – ${merged.end_at.slice(11, 16)}` : '', placeChanged ? 'địa điểm' : '',
        diff.added.length ? `thêm ${diff.added.length} thành viên` : '', diff.removed.length ? `bớt ${diff.removed.length} thành viên` : ''].filter(Boolean);
      svc.hist(m.id, req.user.id, 'update', `cập nhật${chg.length ? `: ${chg.join(', ')}` : ' thông tin'}`);
    });
    const fresh = svc.get(m.id);
    if (m.series_id && ctx.meetingsSeries && (fresh.room_id || !String(fresh.location || '').startsWith(NO_ROOM))) {
      ctx.meetingsSeries.resolveIssues(m.id, 'đã sửa riêng lần họp (chọn phòng/địa điểm khác)');
    }
    const allIds = svc.memberIds(m.id).filter((x) => !diff.added.includes(x));
    notifyM(fresh, allIds, `${req.user.full_name} thay đổi lịch`, `${fmtDT(fresh.start_at)} tại ${where(fresh)}`, req.user.id);
    notifyM(fresh, diff.added, `${req.user.full_name} mời bạn tham dự`, `${fmtDT(fresh.start_at)} tại ${where(fresh)}`, req.user.id);
    notifyM(fresh, diff.removed, 'Bạn không còn trong thành phần cuộc họp', null, req.user.id);
    const warnings = svc.shapeMemberConflicts(req.user, svc.memberConflicts(svc.memberIds(m.id), fresh.start_at, fresh.end_at, m.id));
    audit.log(req, 'meeting.update', 'meeting', m.id, `Sửa cuộc họp: ${fresh.title}`, upd);
    res.json({ ok: true, warnings });
  }));

  r.post('/:id/cancel', ah(async (req, res) => {
    const m = load(req);
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } });
    // Cuộc họp lặp lại: hủy lần này và mọi lần sau (kết thúc chuỗi từ ngày của lần này)
    if (req.body.scope === 'following') {
      const ss = ctx.meetingsSeries;
      const s = m.series_id && ss ? ss.get(m.series_id) : null;
      if (!s) throw badRequest('Cuộc họp này không thuộc chuỗi lặp lại');
      if (!ss.canManage(req.user, s)) throw forbidden('Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được hủy các lần sau');
      if (s.status === 'ended') throw badRequest('Cuộc họp lặp lại đã kết thúc');
      const from = m.series_date || m.start_at.slice(0, 10);
      return res.json({ ok: true, series_id: s.id, ...ss.endFrom(req, s, from < today() ? today() : from, reason) });
    }
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ người tạo, chủ trì hoặc thư ký được hủy cuộc họp');
    db.tx(() => {
      db.update('mt_meetings', m.id, { status: 'cancelled', cancel_reason: reason, cancelled_by: req.user.id, cancelled_at: T(), updated_at: T() });
      svc.hist(m.id, req.user.id, 'cancel', `hủy cuộc họp: ${reason}`);
      if (m.series_id && ctx.meetingsSeries) ctx.meetingsSeries.resolveIssues(m.id, 'đã hủy');
    });
    notifyM(m, svc.watchers(m.id), `${req.user.full_name} đã HỦY cuộc họp`, `${fmtDT(m.start_at)} — Lý do: ${reason}`, req.user.id);
    audit.log(req, 'meeting.cancel', 'meeting', m.id, `Hủy cuộc họp: ${m.title}`, { reason });
    res.json({ ok: true });
  }));

  r.delete('/:id', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m)) throw forbidden();
    if (db.get('SELECT 1 FROM mt_members WHERE meeting_id = ? AND attendance IS NOT NULL', m.id)) throw badRequest('Cuộc họp đã điểm danh — không thể xóa (dữ liệu dùng cho đánh giá xếp loại)');
    db.update('mt_meetings', m.id, { deleted_at: T() }); // lần họp lặp lại giữ series_date → không bị sinh lại
    svc.hist(m.id, req.user.id, 'delete', 'xóa cuộc họp');
    if (m.series_id && ctx.meetingsSeries) ctx.meetingsSeries.resolveIssues(m.id, 'đã xóa');
    if (m.status === 'scheduled' && m.end_at >= T()) notifyM(m, svc.watchers(m.id), `${req.user.full_name} đã HỦY cuộc họp`, fmtDT(m.start_at), req.user.id);
    audit.log(req, 'meeting.delete', 'meeting', m.id, `Xóa cuộc họp: ${m.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Phản hồi tham dự
  r.post('/:id/respond', ah(async (req, res) => {
    const m = load(req);
    if (!svc.isMember(m.id, req.user.id)) throw forbidden('Bạn không có trong thành phần cuộc họp');
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    const b = validate(req.body, { response: { type: 'enum', values: ['accept', 'decline'], required: true, label: 'Phản hồi' }, note: { type: 'string', max: 1000 } });
    if (b.response === 'decline' && !b.note) throw badRequest('Vui lòng nêu lý do không tham dự');
    db.tx(() => {
      db.run('UPDATE mt_members SET response = ?, response_note = ?, responded_at = ? WHERE meeting_id = ? AND user_id = ?', b.response, b.note || null, T(), m.id, req.user.id);
      svc.hist(m.id, req.user.id, 'respond', b.response === 'accept' ? 'xác nhận tham dự' : `báo không tham dự: ${b.note}`);
    });
    if (b.response === 'decline') notifyM(m, [m.chair_id, m.secretary_id, m.created_by], `${req.user.full_name} báo không tham dự`, b.note, req.user.id);
    audit.log(req, 'meeting.respond', 'meeting', m.id, `${b.response === 'accept' ? 'Tham dự' : 'Không tham dự'}: ${m.title}`, b);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Điểm danh
  r.put('/:id/attendance', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ chủ trì, thư ký hoặc người tạo được điểm danh');
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    if (m.start_at > now(new Date(Date.now() + 30 * 60000))) throw badRequest('Chỉ điểm danh khi cuộc họp sắp bắt đầu (trước 30 phút) hoặc đã diễn ra');
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) throw badRequest('Không có dữ liệu điểm danh');
    const members = new Set(svc.memberIds(m.id));
    const summary = { present: 0, late: 0, absent: 0 };
    db.tx(() => {
      for (const raw of items) {
        const it = validate(raw, {
          user_id: { type: 'int', required: true }, status: { type: 'enum', values: [...Object.keys(ATTENDANCE), 'absent_excused', 'absent_unexcused'], label: 'Trạng thái điểm danh' },
          late_minutes: { type: 'int', min: 0, max: 1440, label: 'Số phút đến muộn' }, excused: { type: 'bool' }, note: { type: 'string', max: 500 },
        });
        if (!members.has(it.user_id)) throw badRequest(`${svc.nameOf(it.user_id) || 'Người dùng'} không có trong thành phần cuộc họp`);
        if (!it.status) { db.run('UPDATE mt_members SET attendance = NULL, late_minutes = NULL, excused = 0, attendance_note = NULL, checked_by = NULL, checked_at = NULL WHERE meeting_id = ? AND user_id = ?', m.id, it.user_id); continue; }
        let status = it.status; let excused = it.excused ? 1 : 0;
        if (status === 'absent_excused') { status = 'absent'; excused = 1; }
        if (status === 'absent_unexcused') { status = 'absent'; excused = 0; }
        if (status === 'present') excused = 0;
        const late = status === 'late' ? (it.late_minutes || 0) : null;
        if (status === 'late' && !late) throw badRequest(`Nhập số phút đến muộn của ${svc.nameOf(it.user_id)}`);
        db.run(`UPDATE mt_members SET attendance = ?, late_minutes = ?, excused = ?, attendance_note = ?, checked_by = ?, checked_at = ? WHERE meeting_id = ? AND user_id = ?`,
          status, late, excused, it.note || null, req.user.id, T(), m.id, it.user_id);
        summary[status]++;
      }
      svc.hist(m.id, req.user.id, 'attendance', `điểm danh: ${summary.present} có mặt, ${summary.late} đến muộn, ${summary.absent} vắng`);
    });
    audit.log(req, 'meeting.attendance', 'meeting', m.id, `Điểm danh cuộc họp: ${m.title}`, summary);
    res.json({ ok: true, summary });
  }));

  // ------------------------------------------------------------ Biên bản, thông báo kết luận
  r.put('/:id/minutes', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ thư ký, chủ trì hoặc người tạo được ghi biên bản');
    const b = validate(req.body, { minutes: { type: 'string', max: 100000 }, conclusion_notice: { type: 'string', max: 50000 } }, { partial: true });
    db.tx(() => {
      if (b.conclusion_notice !== undefined && b.conclusion_notice !== m.conclusion_notice && ctx.meetingsExt) ctx.meetingsExt.conclusionChanged(m, req.user.id);
      db.update('mt_meetings', m.id, { ...b, minutes_by: req.user.id, minutes_at: T(), updated_at: T() });
      if (req.body.file_ids) files.attach(req.user, req.body.file_ids, 'meeting_minutes', m.id);
      svc.hist(m.id, req.user.id, 'minutes', b.conclusion_notice !== undefined && b.minutes === undefined ? 'cập nhật nội dung thông báo kết luận' : 'cập nhật biên bản cuộc họp');
    });
    if (req.body.notify) notifyM(m, svc.watchers(m.id), `${req.user.full_name} đã cập nhật biên bản/kết luận`, null, req.user.id);
    audit.log(req, 'meeting.minutes', 'meeting', m.id, `Biên bản cuộc họp: ${m.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Kết luận / nhiệm vụ
  const cSchema = { content: { type: 'string', required: true, max: 5000, label: 'Nội dung kết luận' }, assignee_id: { type: 'int' }, due_date: { type: 'date', label: 'Hạn' }, sort_order: { type: 'int' } };
  const loadC = (req) => {
    const c = db.get('SELECT * FROM mt_conclusions WHERE id = ? AND deleted_at IS NULL', toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy kết luận');
    const m = svc.get(c.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ chủ trì, thư ký hoặc người tạo được cập nhật kết luận');
    return { c, m };
  };
  function assignTask(req, m, c, b) {
    if (!ctx.tasksService) throw badRequest('Hệ thống chưa có module Công việc');
    if (c.task_id) throw badRequest('Kết luận này đã được giao việc');
    const assignee = b.assignee_id || c.assignee_id;
    if (!assignee) throw badRequest('Cần chọn người chủ trì thực hiện');
    const due = b.due_date || c.due_date;
    const taskId = ctx.tasksService.create(req.user, {
      title: c.content.split('\n')[0].slice(0, 480),
      description: `Kết luận tại cuộc họp “${m.title}” ngày ${fmtD(m.start_at)}${m.chair_id ? ` do ${svc.nameOf(m.chair_id)} chủ trì` : ''}:\n${c.content}\nXem cuộc họp: /#/meetings/${m.id}`,
      assignee_id: assignee, collaborators: uniq(b.collaborators), due_date: due || null,
      expected_output: b.expected_output || null, source_type: 'meeting', source_id: m.id,
    });
    db.update('mt_conclusions', c.id, { task_id: taskId, assignee_id: assignee, due_date: due || null, updated_at: T() });
    svc.hist(m.id, req.user.id, 'assign', `giao việc #${taskId} cho ${svc.nameOf(assignee)}: ${c.content.slice(0, 200)}`);
    return taskId;
  }
  r.post('/:id/conclusions', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m)) throw forbidden('Chỉ chủ trì, thư ký hoặc người tạo được ghi kết luận');
    const b = validate(req.body, cSchema);
    let taskId = null;
    const id = db.tx(() => {
      const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM mt_conclusions WHERE meeting_id = ?', m.id);
      const cid = db.insert('mt_conclusions', { meeting_id: m.id, content: b.content, assignee_id: b.assignee_id || null, due_date: b.due_date || null, sort_order: b.sort_order ?? max + 1, created_by: req.user.id, created_at: T(), updated_at: T() });
      svc.hist(m.id, req.user.id, 'conclusion', `thêm kết luận: ${b.content.slice(0, 200)}`);
      if (ctx.meetingsExt) ctx.meetingsExt.conclusionChanged(m, req.user.id);
      if (req.body.assign) taskId = assignTask(req, m, db.get('SELECT * FROM mt_conclusions WHERE id = ?', cid), { ...b, collaborators: req.body.collaborators, expected_output: req.body.expected_output });
      return cid;
    });
    audit.log(req, 'meeting.conclusion', 'meeting', m.id, `Thêm kết luận: ${b.content.slice(0, 200)}`, { taskId });
    res.json({ id, task_id: taskId });
  }));
  r.put('/conclusions/:cid', ah(async (req, res) => {
    const { c, m } = loadC(req);
    const b = validate(req.body, cSchema, { partial: true });
    db.tx(() => {
      db.update('mt_conclusions', c.id, { ...b, updated_at: T() });
      svc.hist(m.id, req.user.id, 'conclusion', `sửa kết luận: ${(b.content || c.content).slice(0, 200)}`);
      if (ctx.meetingsExt && b.content !== undefined && b.content !== c.content) ctx.meetingsExt.conclusionChanged(m, req.user.id);
    });
    audit.log(req, 'meeting.conclusion.update', 'meeting', m.id, `Sửa kết luận #${c.id}`, b);
    res.json({ ok: true });
  }));
  r.delete('/conclusions/:cid', ah(async (req, res) => {
    const { c, m } = loadC(req);
    if (c.task_id) throw badRequest('Kết luận đã giao việc — hãy hủy công việc liên kết trước');
    db.update('mt_conclusions', c.id, { deleted_at: T() });
    svc.hist(m.id, req.user.id, 'conclusion', `xóa kết luận: ${c.content.slice(0, 200)}`);
    if (ctx.meetingsExt) ctx.meetingsExt.conclusionChanged(m, req.user.id);
    audit.log(req, 'meeting.conclusion.delete', 'meeting', m.id, `Xóa kết luận #${c.id}`);
    res.json({ ok: true });
  }));
  r.post('/conclusions/:cid/assign', ah(async (req, res) => {
    const { c, m } = loadC(req);
    const b = validate(req.body, { assignee_id: { type: 'int' }, due_date: { type: 'date' }, collaborators: { type: 'array', of: 'int' }, expected_output: { type: 'string', max: 2000 } });
    const taskId = db.tx(() => assignTask(req, m, c, b));
    audit.log(req, 'meeting.conclusion.assign', 'meeting', m.id, `Giao việc từ kết luận #${c.id}`, { taskId });
    res.json({ ok: true, task_id: taskId });
  }));
}

module.exports = { buildRoutes, mSchema, mondayOf, addDays, fmtDT, fmtD };
