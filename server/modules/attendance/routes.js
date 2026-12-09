'use strict';
/** API module Chấm công – Phân ca, gắn tại /api/attendance. */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLORS = ['blue', 'green', 'orange', 'red', 'gray', 'violet', 'cyan'];

function buildRoutes(r, ctx) {
  const { db, audit, notify, files, rbac, settings } = ctx;
  const svc = ctx.attendanceService;
  const { E, PERM, fmtD, fmtN } = svc;
  const T = () => now();

  // :id chỉ nhận số — đường dẫn tĩnh chuyển sang route tiếp theo
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý chấm công) được thực hiện'); };
  const clientIp = (req) => E.normIp(req.ip || (req.socket && req.socket.remoteAddress) || '');
  const hm = (ts) => (ts ? String(ts).slice(11, 16) : '');
  const isPastOrToday = (d) => d <= today();
  const linkOf = (type, id) => `/attendance/requests?type=${type}&open=${id}`;
  const decide = (x, user) => !!x && x.status === 'pending' && (x.approver_id === user.id || rbac.isAdmin(user));

  // ================================================================ THÔNG TIN CHUNG
  r.get('/meta', (req, res) => {
    const u = req.user;
    const ip = clientIp(req);
    const allowed = String(svc.setting('attendance.allowed_ips') || '');
    res.json({
      today: today(), now: T(), ip, ip_allowed: E.ipAllowed(ip, allowed), ip_restricted: !!allowed.trim(),
      perms: { manage: svc.canManage(u), schedule: svc.canSchedule(u), view_all: svc.canViewAll(u), timesheet: svc.scopeUsers(u).length > 0, proxy: svc.can(u, PERM.proxy) || svc.canManage(u) },
      policy: svc.policyFor(u.id), punch_modes: svc.PUNCH_MODES, ot_comp: svc.OT_COMP, ot_comp_policy: svc.setting('attendance.ot_comp_policy'),
      ot_rates: svc.otRates(), approval_levels: svc.approvalLevels().map((k) => ({ key: k, label: svc.APPROVAL_LEVELS[k] })),
      correction_month_limit: svc.num('attendance.correction_month_limit'), symbols: svc.symbolLegend(), has_timeoff: !!ctx.timeoffService,
      shifts: svc.allShifts().map(svc.decorateShift),
      groups: svc.visibleGroups(u).map((g) => ({ id: g.id, name: g.name, schedule_only: g.schedule_only, manager_id: g.manager_id, member_ids: svc.groupMembers(g.id), can_schedule: svc.canScheduleGroup(u, g) })),
      limits: { ot_month: Number(svc.setting('attendance.ot_month_limit')), ot_year: Number(svc.setting('attendance.ot_year_limit')), ot_day: Number(svc.setting('attendance.ot_day_limit')), ot_block: !!svc.setting('attendance.ot_limit_block') },
      corr_kinds: svc.CORR_KINDS, day_status: svc.DAY_STATUS, req_status: svc.REQ_STATUS,
    });
  });

  r.get('/counts', (req, res) => {
    const uid = req.user.id;
    const c = (t, where, ...p) => db.value(`SELECT COUNT(*) FROM ${t} WHERE deleted_at IS NULL AND status = 'pending' AND ${where}`, ...p);
    res.json({
      corrections_approve: c('att_corrections', 'approver_id = ?', uid), overtime_approve: c('att_overtime', 'approver_id = ?', uid), swaps_approve: c('att_swaps', 'approver_id = ?', uid),
      corrections_mine: c('att_corrections', 'user_id = ?', uid), overtime_mine: c('att_overtime', 'user_id = ?', uid), swaps_mine: c('att_swaps', '(requester_id = ? OR target_id = ?)', uid, uid),
      overtime_actual: db.value(`SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND actual_status = 'declared' AND approver_id = ?`, uid) || 0,
      claims_approve: svc.visibleGroups(req.user).filter((g) => svc.canScheduleGroup(req.user, g)).reduce((a, g) => a + (db.value(`SELECT COUNT(*) FROM att_open_claims c JOIN att_open_shifts o ON o.id = c.open_id
                        WHERE c.status = 'pending' AND o.deleted_at IS NULL AND o.status = 'open' AND o.group_id = ?`, g.id) || 0), 0),
    });
  });

  // ================================================================ CHẤM CÔNG TRÊN WEB
  function todayPayload(req) {
    const st = svc.currentShiftState(req.user.id);
    const d = st.day;
    const ip = clientIp(req);
    const allowed = String(svc.setting('attendance.allowed_ips') || '');
    const pol = svc.policyFor(req.user.id);
    const ipOk = E.ipAllowed(ip, allowed);
    return {
      now: st.now, ip, ip_allowed: ipOk, ip_restricted: !!allowed.trim(), day: d,
      can_in: !d.check_in || d.in_source === 'correction' ? !['leave', 'business', 'leave_business'].includes(d.status) : false,
      can_out: true, locked: svc.isLocked(d.date.slice(0, 7)),
      // Chính sách chấm công: cần vị trí khi chế độ có kiểm tra vị trí (trừ “IP hoặc vị trí” mà IP đã hợp lệ)
      policy: pol, needs_gps: ['gps', 'ip_and_gps'].includes(pol.mode) || (pol.mode === 'ip_or_gps' && !ipOk),
      ip_required: ['ip', 'ip_and_gps'].includes(pol.mode),
    };
  }
  r.get('/today', (req, res) => res.json(todayPayload(req)));

  r.post('/punch', ah(async (req, res) => {
    const { kind, note, lat, lng, accuracy } = validate(req.body, {
      kind: { type: 'enum', values: ['in', 'out'], required: true, label: 'Loại chấm công' }, note: { type: 'string', max: 300 },
      lat: { type: 'number', min: -90, max: 90, label: 'Vĩ độ' }, lng: { type: 'number', min: -180, max: 180, label: 'Kinh độ' }, accuracy: { type: 'number', min: 0, max: 100000 },
    });
    const ip = clientIp(req);
    const chk = svc.checkPunch(req.user.id, ip, lat !== undefined && lat !== null && lng !== undefined && lng !== null ? { lat, lng, accuracy } : null);
    if (!chk.ok) {
      audit.log(req, 'attendance.punch_denied', 'user', req.user.id, `Từ chối chấm công (${chk.policy.mode_label}) từ IP ${ip}${chk.gps ? `, cách địa điểm ${chk.gps.distance} m, sai số ${Math.round(chk.gps.accuracy)} m` : ''}`);
      throw forbidden(chk.message);
    }
    const st = svc.currentShiftState(req.user.id);
    const d = st.day;
    svc.assertOpen(d.date, 'chấm công');
    if (kind === 'in' && d.check_in && d.in_source !== 'correction') throw conflict(`Bạn đã chấm công vào ca lúc ${hm(d.check_in)} ngày ${fmtD(d.check_in.slice(0, 10))}`);
    const ts = T();
    const dedupe = Number(svc.setting('attendance.punch_dedupe_seconds')) || 0;
    if (dedupe > 0) {
      const lo = E.absToTs(E.tsToAbs(ts) - dedupe);
      const dup = db.get(`SELECT ts, kind FROM att_punches WHERE user_id = ? AND deleted_at IS NULL AND ts >= ? AND ts <= ? AND (kind IS NULL OR kind = ?)`, req.user.id, lo, ts, kind);
      if (dup) throw conflict(`Bạn vừa chấm công lúc ${hm(dup.ts)} — không cần chấm lại`);
    }
    const g = chk.gps;
    const id = db.insert('att_punches', {
      user_id: req.user.id, ts, kind, source: 'web', ip, user_agent: String(req.headers['user-agent'] || '').slice(0, 300), note: note || null,
      lat: g ? g.lat : null, lng: g ? g.lng : null, accuracy: g ? g.accuracy : null, location_id: g && g.location ? g.location.id : null, distance: g ? g.distance : null,
      method: chk.method, created_by: req.user.id, created_at: ts,
    });
    audit.log(req, 'attendance.punch', 'attendance_punch', id, `Chấm công ${kind === 'in' ? 'vào' : 'ra'} ca trên web lúc ${hm(ts)} (IP ${ip}${g && g.ok ? `, vị trí: ${g.location.name}, cách ${g.distance} m` : ''})`, { ip, kind, method: chk.method });
    const p = todayPayload(req);
    const inShift = p.day.punches.some((x) => x.ts === ts);
    const msg = !p.day.shift || !inShift
      ? `Đã ghi nhận chấm công ${kind === 'in' ? 'vào' : 'ra'} lúc ${hm(ts)} — ngoài khung giờ ca làm việc${p.day.shift ? ` (${p.day.shift.name} ${p.day.shift.start_time}–${p.day.shift.end_time})` : ''}; làm thêm giờ cần có đăng ký được duyệt`
      : kind === 'in'
        ? `Đã chấm công vào ca lúc ${hm(ts)}${p.day.late_minutes ? ` — đi muộn ${p.day.late_minutes} phút` : ''}`
        : `Đã chấm công ra ca lúc ${hm(ts)}${!p.day.check_in ? ' — chưa có giờ vào ca, hãy “Tự đề xuất chấm công” nếu quên chấm' : ''}`;
    res.json({ ok: true, id, ts, ip, message: msg, ...p });
  }));

  // ================================================================ CA LÀM VIỆC
  r.get('/shifts', (req, res) => res.json(svc.allShifts(req.query.all !== '1').map(svc.decorateShift)));
  const shiftSchema = {
    code: { type: 'string', required: true, max: 20, pattern: /^[A-Za-z0-9_.-]+$/, label: 'Mã ca' },
    name: { type: 'string', required: true, max: 120, label: 'Tên ca' },
    start_time: { type: 'string', required: true, pattern: HM, label: 'Giờ vào ca' },
    end_time: { type: 'string', required: true, pattern: HM, label: 'Giờ ra ca' },
    break_start: { type: 'string', pattern: HM, label: 'Bắt đầu nghỉ giữa ca' }, break_end: { type: 'string', pattern: HM, label: 'Kết thúc nghỉ giữa ca' },
    break_minutes: { type: 'int', min: 0, max: 720, label: 'Số phút nghỉ giữa ca' },
    work_units: { type: 'number', min: 0, max: 5, label: 'Số công' },
    late_grace: { type: 'int', min: 0, max: 240, label: 'Ngưỡng đi muộn được phép (phút)' },
    early_grace: { type: 'int', min: 0, max: 240, label: 'Ngưỡng về sớm được phép (phút)' },
    color: { type: 'enum', values: COLORS }, is_default: { type: 'bool' }, active: { type: 'bool' }, sort_order: { type: 'int' }, note: { type: 'string', max: 2000 },
  };
  /** Trường số/cờ bắt buộc: null (ô để trống) → giá trị mặc định. */
  function normShift(d) {
    for (const [k, v] of [['break_minutes', 0], ['late_grace', 0], ['early_grace', 0], ['work_units', 1], ['is_default', 0], ['active', 1]]) if (d[k] === null) d[k] = v;
    return d;
  }
  function checkShift(x) {
    if (!!x.break_start !== !!x.break_end) throw badRequest('Nhập đủ giờ bắt đầu và kết thúc nghỉ giữa ca (hoặc để trống cả hai)');
    if (x.break_start) {
      const g = E.shiftGeometry(x, '2026-01-05');
      if (g.bStart === null) throw badRequest('Giờ nghỉ giữa ca phải nằm trong khoảng giờ vào – giờ ra ca');
    }
  }
  r.post('/shifts', ah(async (req, res) => {
    needManage(req);
    const d = normShift(validate(req.body, shiftSchema));
    d.code = d.code.toUpperCase();
    d.break_start = d.break_start || null; d.break_end = d.break_end || null;
    checkShift(d);
    if (db.get('SELECT 1 FROM att_shifts WHERE code = ? AND deleted_at IS NULL', d.code)) throw conflict('Mã ca đã tồn tại');
    const id = db.tx(() => {
      if (d.is_default) db.run('UPDATE att_shifts SET is_default = 0 WHERE is_default = 1');
      return db.insert('att_shifts', { break_minutes: 0, work_units: 1, late_grace: 0, early_grace: 0, ...d, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    });
    audit.log(req, 'attendance.shift.create', 'attendance_shift', id, `Thêm ca ${d.code} – ${d.name} (${E.shiftLabel(d)})`, d);
    res.json({ id });
  }));
  r.put('/shifts/:id', ah(async (req, res) => {
    needManage(req);
    const s = svc.getShift(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy ca');
    const d = normShift(validate(req.body, shiftSchema, { partial: true }));
    if (d.code) {
      d.code = d.code.toUpperCase();
      if (db.get('SELECT 1 FROM att_shifts WHERE code = ? AND id <> ? AND deleted_at IS NULL', d.code, s.id)) throw conflict('Mã ca đã tồn tại');
    }
    if (d.break_start === '') d.break_start = null;
    if (d.break_end === '') d.break_end = null;
    const merged = { ...s, ...d };
    checkShift(merged);
    if (s.is_default && d.active === 0) throw badRequest('Không thể ngừng sử dụng ca mặc định — chọn ca mặc định khác trước');
    db.tx(() => {
      if (d.is_default) db.run('UPDATE att_shifts SET is_default = 0 WHERE is_default = 1 AND id <> ?', s.id);
      db.update('att_shifts', s.id, { ...d, updated_at: T() });
    });
    audit.log(req, 'attendance.shift.update', 'attendance_shift', s.id, `Sửa ca ${merged.code} – ${merged.name} (${E.shiftLabel(merged)})`, { before: s, after: d });
    res.json({ ok: true });
  }));
  r.delete('/shifts/:id', ah(async (req, res) => {
    needManage(req);
    const s = svc.getShift(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy ca');
    if (s.is_default) throw badRequest('Không thể xóa ca mặc định');
    const used = db.value('SELECT COUNT(*) FROM att_schedules WHERE shift_id = ? AND deleted_at IS NULL', s.id);
    if (used) throw badRequest(`Ca đã được phân trong ${used} ô lịch làm việc — chỉ có thể chuyển sang “Ngừng sử dụng”`);
    db.update('att_shifts', s.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'attendance.shift.delete', 'attendance_shift', s.id, `Xóa ca ${s.code} – ${s.name}`);
    res.json({ ok: true });
  }));

  // ================================================================ THIẾT LẬP
  r.get('/settings', (req, res) => {
    needManage(req);
    const out = {};
    for (const k of Object.keys(svc.SETTING_DEFAULTS)) out[k.replace('attendance.', '')] = svc.setting(k);
    out.symbols = svc.symbols();
    let types = [];
    try { types = db.all('SELECT code, name FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id'); } catch (_) { types = []; }
    res.json({
      ...out, my_ip: clientIp(req), punch_modes: svc.PUNCH_MODES, ot_comp: svc.OT_COMP, approval_level_labels: svc.APPROVAL_LEVELS, symbol_labels: svc.SYMBOL_LABELS,
      leave_types: types, night_factors: ['normal', 'weekend', 'holiday'].map((t) => ({ type: t, factor: svc.nightFactor(svc.otRates(), t) })),
    });
  });
  r.put('/settings', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, {
      allowed_ips: { type: 'string', max: 3000, label: 'Dải IP được phép' },
      ot_month_limit: { type: 'int', min: 0, max: 300, label: 'Giới hạn làm thêm/tháng' },
      ot_year_limit: { type: 'int', min: 0, max: 1000, label: 'Giới hạn làm thêm/năm' },
      ot_day_limit: { type: 'int', min: 0, max: 24, label: 'Giới hạn giờ làm/ngày' },
      punch_dedupe_seconds: { type: 'int', min: 0, max: 3600, label: 'Khoảng gộp lần chấm trùng (giây)' },
      window_before: { type: 'int', min: 0, max: 720, label: 'Chấm vào sớm tối đa trước ca (phút)' },
      window_after: { type: 'int', min: 0, max: 720, label: 'Chấm ra muộn tối đa sau ca (phút)' },
      leave_excuses_whole_day: { type: 'bool' },
      punch_mode: { type: 'enum', values: Object.keys(svc.PUNCH_MODES), label: 'Cách kiểm tra chấm công' },
      gps_max_accuracy: { type: 'int', min: 0, max: 5000, label: 'Sai số vị trí tối đa (m)' },
      ot_comp_policy: { type: 'enum', values: Object.keys(svc.OT_COMP), label: 'Hình thức quy đổi làm thêm giờ' },
      ot_both_comp_percent: { type: 'number', min: 0, max: 100, label: 'Tỷ lệ nghỉ bù khi áp dụng cả hai (%)' },
      ot_comp_hour_ratio: { type: 'number', min: 0, max: 5, label: 'Số giờ nghỉ bù cho 1 giờ làm thêm' },
      ot_rate_normal: { type: 'number', min: 100, max: 1000, label: 'Hệ số ngày thường (%)' },
      ot_rate_weekend: { type: 'number', min: 100, max: 1000, label: 'Hệ số ngày nghỉ hằng tuần (%)' },
      ot_rate_holiday: { type: 'number', min: 100, max: 1000, label: 'Hệ số ngày lễ, Tết (%)' },
      ot_night_bonus: { type: 'number', min: 0, max: 200, label: 'Phụ cấp làm việc ban đêm (%)' },
      ot_night_day_extra: { type: 'number', min: 0, max: 200, label: 'Trả thêm khi làm thêm ban đêm (% đơn giá ban ngày)' },
      night_start: { type: 'string', pattern: HM, label: 'Giờ bắt đầu ban đêm' }, night_end: { type: 'string', pattern: HM, label: 'Giờ kết thúc ban đêm' },
      ot_limit_block: { type: 'bool' }, ot_require_actual: { type: 'bool' },
      ot_actual_tolerance: { type: 'int', min: 0, max: 240, label: 'Ngưỡng lệch giờ thực tế (phút)' },
      correction_month_limit: { type: 'int', min: 0, max: 31, label: 'Số lần tự đề xuất chấm công tối đa mỗi tháng' },
      approval_levels: { type: 'array', label: 'Các cấp duyệt bảng công' },
      symbols: { type: 'json', label: 'Ký hiệu bảng công' },
    }, { partial: true });
    if (d.approval_levels !== undefined) {
      const order = Object.keys(svc.APPROVAL_LEVELS);
      d.approval_levels = [...new Set((d.approval_levels || []).map(String).filter((k) => svc.APPROVAL_LEVELS[k]))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    if (d.symbols !== undefined && d.symbols !== null) {
      const x = d.symbols || {};
      const clean = (o, max = 8) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [String(k).slice(0, 30), String(v ?? '').trim().slice(0, max)]));
      const codes = clean(x.codes); const types = clean(x.types);
      for (const k of Object.keys(codes)) if (!svc.SYMBOL_LABELS[k]) delete codes[k];
      if (!codes.work) throw badRequest('Ký hiệu “Làm việc đủ công” không được để trống');
      const priority = {};
      for (const [k, v] of Object.entries(x.priority || {})) { const n = Number(v); if (String(k).trim() && Number.isFinite(n)) priority[String(k).trim().slice(0, 8)] = Math.max(0, Math.min(999, Math.round(n))); }
      d.symbols = { codes, types, priority, marks: !!x.marks, shift_code: !!x.shift_code };
    }
    if (d.allowed_ips !== undefined) {
      const p = E.parseIpRules(d.allowed_ips);
      if (p.errors.length) throw badRequest(`Dải IP không hợp lệ: ${p.errors.join(', ')}`);
      d.allowed_ips = p.rules.map((x) => x.raw).join('\n');
      const ip = clientIp(req);
      if (p.rules.length && !E.ipAllowed(ip, d.allowed_ips)) res.setHeader('X-Warning', 'ip-outside');
    }
    for (const [k, v] of Object.entries(d)) settings.set(`attendance.${k}`, ['leave_excuses_whole_day', 'ot_limit_block', 'ot_require_actual'].includes(k) ? !!v : v, req.user.id);
    audit.log(req, 'attendance.settings', 'settings', null, 'Cập nhật thiết lập chấm công', d);
    res.json({ ok: true, warning: d.allowed_ips && !E.ipAllowed(clientIp(req), d.allowed_ips) ? `IP hiện tại của bạn (${clientIp(req)}) nằm ngoài dải vừa lưu.` : null });
  }));

  // ================================================================ NHÓM PHÂN CA
  const groupSchema = {
    name: { type: 'string', required: true, max: 120, label: 'Tên nhóm' }, description: { type: 'string', max: 2000 },
    manager_id: { type: 'int', label: 'Người phụ trách phân ca' }, schedule_only: { type: 'bool' },
    member_ids: { type: 'array', of: 'int', label: 'Thành viên' },
  };
  const groupOut = (g, u) => {
    const ids = svc.groupMembers(g.id);
    return { ...g, member_ids: ids, members: ids.map((id) => ({ id, full_name: svc.nameOf(id) })), manager_name: svc.nameOf(g.manager_id), can_schedule: svc.canScheduleGroup(u, g) };
  };
  function checkMembers(req, ids) {
    for (const id of ids) {
      if (!svc.userInfo(id)) throw badRequest(`Không tìm thấy nhân sự #${id}`);
      if (!svc.canManage(req.user) && !rbac.manages(req.user, id)) throw forbidden(`Bạn chỉ phân ca cho nhân sự do mình quản lý (${svc.nameOf(id)} không thuộc phạm vi)`);
    }
  }
  function saveMembers(gid, ids) {
    db.run('DELETE FROM att_group_members WHERE group_id = ?', gid);
    ids.forEach((uid, i) => db.run('INSERT OR IGNORE INTO att_group_members (group_id, user_id, sort_order) VALUES (?, ?, ?)', gid, uid, i));
  }
  r.get('/groups', (req, res) => res.json(svc.visibleGroups(req.user).map((g) => groupOut(g, req.user))));
  r.post('/groups', ah(async (req, res) => {
    if (!svc.canSchedule(req.user)) throw forbidden('Bạn không có quyền phân ca');
    const d = validate(req.body, groupSchema);
    const ids = [...new Set(d.member_ids || [])];
    checkMembers(req, ids);
    const id = db.tx(() => {
      const gid = db.insert('att_groups', { name: d.name, description: d.description || null, manager_id: d.manager_id || req.user.id, schedule_only: d.schedule_only ? 1 : 0, created_by: req.user.id, created_at: T(), updated_at: T() });
      saveMembers(gid, ids);
      return gid;
    });
    audit.log(req, 'attendance.group.create', 'attendance_group', id, `Tạo nhóm phân ca “${d.name}” (${ids.length} người)`);
    res.json({ id });
  }));
  r.put('/groups/:id', ah(async (req, res) => {
    const g = svc.getGroup(toInt(req.params.id));
    if (!g) throw notFound('Không tìm thấy nhóm');
    if (!svc.canScheduleGroup(req.user, g)) throw forbidden('Bạn không phụ trách phân ca nhóm này');
    const d = validate(req.body, groupSchema, { partial: true });
    let ids = null;
    if (d.member_ids) { ids = [...new Set(d.member_ids)]; checkMembers(req, ids.filter((x) => !svc.groupMembers(g.id).includes(x))); }
    db.tx(() => {
      const { member_ids, ...rest } = d; void member_ids;
      if (rest.schedule_only !== undefined) rest.schedule_only = rest.schedule_only ? 1 : 0;
      db.update('att_groups', g.id, { ...rest, updated_at: T() });
      if (ids) saveMembers(g.id, ids);
    });
    audit.log(req, 'attendance.group.update', 'attendance_group', g.id, `Sửa nhóm phân ca “${d.name || g.name}”`, d);
    res.json({ ok: true });
  }));
  r.delete('/groups/:id', ah(async (req, res) => {
    const g = svc.getGroup(toInt(req.params.id));
    if (!g) throw notFound('Không tìm thấy nhóm');
    if (!svc.canScheduleGroup(req.user, g)) throw forbidden('Bạn không phụ trách phân ca nhóm này');
    db.update('att_groups', g.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'attendance.group.delete', 'attendance_group', g.id, `Xóa nhóm phân ca “${g.name}” (giữ nguyên lịch đã phân)`);
    res.json({ ok: true });
  }));

  // ================================================================ PHÂN CA (lưới nhân sự × ngày)
  const loadGroup = (req, gid, { edit = false } = {}) => {
    const g = svc.getGroup(toInt(gid));
    if (!g) throw notFound('Không tìm thấy nhóm phân ca');
    if (edit ? !svc.canScheduleGroup(req.user, g) : !svc.canViewGroup(req.user, g)) throw forbidden(edit ? 'Bạn không có quyền phân ca cho nhóm này' : 'Bạn không có quyền xem lịch của nhóm này');
    return g;
  };
  const cellOf = (uid, date) => db.get('SELECT * FROM att_schedules WHERE user_id = ? AND date = ? AND deleted_at IS NULL', uid, date);
  /** Ghi một ô lịch: shift_id → phân ca; is_off → “Nghỉ”; cả hai trống → xóa ô (về mặc định). */
  function writeCell(uid, date, shiftId, isOff, { groupId = null, userId, status = 'draft', note } = {}) {
    const ex = cellOf(uid, date);
    if (!shiftId && !isOff) {
      if (ex) { db.update('att_schedules', ex.id, { deleted_at: T(), updated_at: T() }); return 1; }
      return 0;
    }
    const row = { shift_id: shiftId || null, is_off: isOff && !shiftId ? 1 : 0 };
    if (ex) {
      if (ex.shift_id === row.shift_id && ex.is_off === row.is_off && ex.status === status) return 0;
      db.update('att_schedules', ex.id, { ...row, status, group_id: groupId || ex.group_id, note: note === undefined ? ex.note : note, updated_at: T() });
      return 1;
    }
    db.insert('att_schedules', { user_id: uid, date, ...row, status, group_id: groupId, note: note || null, created_by: userId, created_at: T(), updated_at: T() });
    return 1;
  }

  r.get('/schedule', (req, res) => {
    const g = loadGroup(req, req.query.group_id);
    const { month, from, to } = svc.monthRange(req.query.month);
    const canEdit = svc.canScheduleGroup(req.user, g);
    const ids = svc.groupMembers(g.id);
    const members = ids.map((id) => svc.userInfo(id)).filter(Boolean).map((u) => ({ id: u.id, full_name: u.full_name, username: u.username, title: u.title, department_name: u.department_name }));
    const cells = ids.length ? db.all(`SELECT id, user_id, date, shift_id, is_off, status, note FROM att_schedules WHERE deleted_at IS NULL AND date BETWEEN ? AND ?
                                        AND user_id IN (${ids.map(() => '?').join(',')}) ${canEdit ? '' : "AND status = 'published'"}`, from, to, ...ids) : [];
    const hol = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to).map((h) => [h.date, h.name]));
    const hs = ctx.calendar.holidaySet();
    const days = E.monthDays(month).map((d) => ({ date: d, dow: E.dow(d), holiday: hol.get(d) || null, working: ctx.calendar.isWorkingDay(d, hs) }));
    const swaps = ids.length ? db.all(`SELECT s.*, a.full_name AS requester_name, b.full_name AS target_name FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id
                                       WHERE s.deleted_at IS NULL AND s.status = 'pending' AND (s.requester_id IN (${ids.map(() => '?').join(',')}))
                                       AND (s.date BETWEEN ? AND ? OR s.target_date BETWEEN ? AND ?)`, ...ids, from, to, from, to) : [];
    const unavailable = svc.unavailableIn(ids, from, to).map((x) => ({ id: x.id, user_id: x.user_id, from_date: x.from_date, to_date: x.to_date, from_time: x.from_time, to_time: x.to_time, reason: canEdit || x.user_id === req.user.id ? x.reason : null }));
    const locks = db.all(`SELECT l.*, u.full_name AS created_by_name FROM att_schedule_locks l LEFT JOIN users u ON u.id = l.created_by
                          WHERE l.deleted_at IS NULL AND (l.group_id IS NULL OR l.group_id = ?) AND l.from_date <= ? AND l.to_date >= ? ORDER BY l.from_date`, g.id, to, from);
    const open = db.all(`SELECT o.*, s.code AS shift_code, s.name AS shift_name, s.color AS shift_color,
                           (SELECT COUNT(*) FROM att_open_claims c WHERE c.open_id = o.id AND c.status = 'approved') AS approved_count,
                           (SELECT COUNT(*) FROM att_open_claims c WHERE c.open_id = o.id AND c.status = 'pending') AS pending_count,
                           (SELECT c.status FROM att_open_claims c WHERE c.open_id = o.id AND c.user_id = ? ORDER BY c.id DESC LIMIT 1) AS my_claim
                         FROM att_open_shifts o LEFT JOIN att_shifts s ON s.id = o.shift_id
                         WHERE o.deleted_at IS NULL AND o.group_id = ? AND o.date BETWEEN ? AND ? AND o.status <> 'cancelled' ORDER BY o.date`, req.user.id, g.id, from, to);
    res.json({
      month, from, to, group: groupOut(g, req.user), members, days, cells, can_edit: canEdit, locked: svc.isLocked(month),
      drafts: cells.filter((c) => c.status !== 'published').length, shifts: svc.allShifts().map(svc.decorateShift), swaps,
      unavailable, schedule_locks: locks, open_shifts: open, is_member: ids.includes(req.user.id),
    });
  });

  r.put('/schedule', ah(async (req, res) => {
    const d = validate(req.body, { group_id: { type: 'int', required: true, label: 'Nhóm' }, items: { type: 'array', required: true, label: 'Danh sách ô' } });
    const g = loadGroup(req, d.group_id, { edit: true });
    if (!d.items.length) throw badRequest('Chưa có ô lịch nào');
    if (d.items.length > 2000) throw badRequest('Tối đa 2.000 ô mỗi lần lưu');
    const mem = new Set(svc.groupMembers(g.id));
    const shifts = new Map(svc.allShifts().map((s) => [s.id, s]));
    const items = d.items.map((it) => {
      const uid = toInt(it.user_id); const date = String(it.date || ''); const sid = it.shift_id ? toInt(it.shift_id) : null;
      if (!mem.has(uid)) throw badRequest(`Nhân sự #${it.user_id} không thuộc nhóm “${g.name}”`);
      if (!E.isDate(date)) throw badRequest(`Ngày không hợp lệ: ${date}`);
      if (sid && (!shifts.get(sid) || !shifts.get(sid).active)) throw badRequest('Ca làm việc không hợp lệ hoặc đã ngừng sử dụng');
      svc.assertOpen(date, 'phân ca');
      svc.assertScheduleOpen(date, g.id, 'phân ca');
      return { uid, date, sid, off: !!it.is_off };
    });
    // Cảnh báo phân ca vào ngày nhân sự đã khai báo không sẵn sàng
    const warnings = [];
    if (items.some((it) => it.sid)) {
      const dates = items.filter((it) => it.sid).map((it) => it.date).sort();
      const un = svc.unavailableIn([...new Set(items.map((it) => it.uid))], dates[0], dates[dates.length - 1]);
      for (const it of items.filter((x) => x.sid)) {
        const u = un.find((x) => x.user_id === it.uid && x.from_date <= it.date && x.to_date >= it.date);
        if (u) warnings.push(`${svc.nameOf(it.uid)} đã khai báo không sẵn sàng ngày ${fmtD(it.date)}${u.from_time ? ` (${u.from_time}–${u.to_time})` : ''}${u.reason ? `: ${u.reason}` : ''}`);
      }
    }
    let changed = 0;
    db.tx(() => { for (const it of items) changed += writeCell(it.uid, it.date, it.sid, it.off, { groupId: g.id, userId: req.user.id }); });
    if (changed) {
      const desc = items.length === 1 ? `${svc.nameOf(items[0].uid)} ngày ${fmtD(items[0].date)}: ${items[0].sid ? shifts.get(items[0].sid).code : items[0].off ? 'Nghỉ' : 'xóa ca'}` : `${changed} ô`;
      audit.log(req, 'attendance.schedule.update', 'attendance_group', g.id, `Phân ca nhóm “${g.name}”: ${desc}`, { items: items.slice(0, 50) });
    }
    res.json({ ok: true, changed, warnings });
  }));

  r.post('/schedule/copy-week', ah(async (req, res) => {
    const d = validate(req.body, {
      group_id: { type: 'int', required: true, label: 'Nhóm' }, source_start: { type: 'date', required: true, label: 'Tuần nguồn' },
      target_start: { type: 'date', required: true, label: 'Tuần đích' }, weeks: { type: 'int', min: 1, max: 8, default: 1, label: 'Số tuần' },
    });
    const g = loadGroup(req, d.group_id, { edit: true });
    const monday = (s) => E.addDays(s, -((E.dow(s) + 6) % 7));
    const src = monday(d.source_start); const dst = monday(d.target_start);
    if (src === dst) throw badRequest('Tuần đích phải khác tuần nguồn');
    const ids = svc.groupMembers(g.id);
    for (let w = 0; w < d.weeks; w++) for (let i = 0; i < 7; i++) { svc.assertOpen(E.addDays(dst, w * 7 + i), 'sao chép lịch'); svc.assertScheduleOpen(E.addDays(dst, w * 7 + i), g.id, 'sao chép lịch'); }
    let changed = 0;
    db.tx(() => {
      for (const uid of ids) {
        for (let i = 0; i < 7; i++) {
          const c = cellOf(uid, E.addDays(src, i));
          for (let w = 0; w < d.weeks; w++) changed += writeCell(uid, E.addDays(dst, w * 7 + i), c ? c.shift_id : null, c ? !!c.is_off : false, { groupId: g.id, userId: req.user.id });
        }
      }
    });
    audit.log(req, 'attendance.schedule.copy', 'attendance_group', g.id, `Sao chép lịch tuần ${fmtD(src)} → ${d.weeks} tuần từ ${fmtD(dst)} (nhóm “${g.name}”, ${changed} ô)`);
    res.json({ ok: true, changed, source_start: src, target_start: dst });
  }));

  r.post('/schedule/publish', ah(async (req, res) => {
    const d = validate(req.body, { group_id: { type: 'int', required: true }, month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' } });
    const g = loadGroup(req, d.group_id, { edit: true });
    const { month, from, to } = svc.monthRange(d.month);
    const ids = svc.groupMembers(g.id);
    if (!ids.length) throw badRequest('Nhóm chưa có thành viên');
    const drafts = db.all(`SELECT * FROM att_schedules WHERE deleted_at IS NULL AND status <> 'published' AND date BETWEEN ? AND ? AND user_id IN (${ids.map(() => '?').join(',')})`, from, to, ...ids);
    if (!drafts.length) throw badRequest('Không có thay đổi nào chưa xuất bản trong tháng này');
    db.tx(() => { for (const c of drafts) db.update('att_schedules', c.id, { status: 'published', published_at: T(), published_by: req.user.id, updated_at: T() }); });
    const byUser = new Map();
    for (const c of drafts) byUser.set(c.user_id, (byUser.get(c.user_id) || 0) + 1);
    const label = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
    for (const [uid, n] of byUser) {
      const total = db.value(`SELECT COUNT(*) FROM att_schedules WHERE deleted_at IS NULL AND user_id = ? AND date BETWEEN ? AND ? AND shift_id IS NOT NULL`, uid, from, to);
      notify.send([uid], {
        type: 'attendance.schedule', title: `Lịch làm việc tháng ${label} (${g.name}) đã được xuất bản`,
        body: `${n} ô lịch mới/cập nhật; tổng ${total} ca trong tháng. Xem chi tiết tại “Chấm công của tôi”.`, link: `/attendance?month=${month}`, actorId: req.user.id,
      });
    }
    audit.log(req, 'attendance.schedule.publish', 'attendance_group', g.id, `Xuất bản lịch tháng ${label} nhóm “${g.name}” (${drafts.length} ô, ${byUser.size} người)`);
    res.json({ ok: true, published: drafts.length, notified: byUser.size });
  }));

  // ================================================================ ĐỔI CA
  const swapRow = (id) => db.get(`SELECT s.*, a.full_name AS requester_name, b.full_name AS target_name, ap.full_name AS approver_name
                                  FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id LEFT JOIN users ap ON ap.id = s.approver_id
                                  WHERE s.id = ? AND s.deleted_at IS NULL`, id);
  const cellLabel = (c) => { if (!c) return 'Không phân ca'; if (c.is_off || !c.shift_id) return 'Nghỉ'; const s = svc.getShift(c.shift_id) || db.get('SELECT * FROM att_shifts WHERE id = ?', c.shift_id); return s ? `${s.code} – ${s.name}` : 'Ca đã xóa'; };
  function canDecideSwap(user, s) {
    if (!s || s.status !== 'pending') return false;
    if (s.approver_id === user.id || svc.canManage(user)) return true;
    const g = s.group_id ? svc.getGroup(s.group_id) : null;
    return !!g && svc.canScheduleGroup(user, g) && user.id !== s.requester_id && user.id !== s.target_id;
  }
  const canSeeSwap = (user, s) => !!s && ([s.requester_id, s.target_id, s.approver_id, s.decided_by].includes(user.id) || canDecideSwap(user, s) || svc.canViewAll(user) || svc.canViewUser(user, s.requester_id));
  const swapDates = (s) => [...new Set([s.date, s.target_date])];
  const decorateSwap = (s, user) => ({
    ...s, status_label: svc.REQ_STATUS[s.status],
    cells: swapDates(s).map((d) => ({ date: d, requester: cellLabel(cellOf(s.requester_id, d)), target: cellLabel(cellOf(s.target_id, d)) })),
    can: { decide: canDecideSwap(user, s), cancel: s.status === 'pending' && s.requester_id === user.id },
  });

  r.get('/swaps', (req, res) => {
    const scope = String(req.query.scope || 'mine');
    const u = req.user;
    let where = 's.deleted_at IS NULL'; const p = [];
    if (scope === 'approve') { where += ` AND s.status = 'pending'`; } else if (scope === 'all') {
      if (!svc.canViewAll(u) && !svc.canSchedule(u)) throw forbidden('Bạn không có quyền xem toàn bộ đề xuất đổi ca');
    } else { where += ' AND (s.requester_id = ? OR s.target_id = ?)'; p.push(u.id, u.id); }
    if (req.query.status && svc.REQ_STATUS[req.query.status]) { where += ' AND s.status = ?'; p.push(String(req.query.status)); }
    let rows = db.all(`SELECT s.*, a.full_name AS requester_name, b.full_name AS target_name, ap.full_name AS approver_name FROM att_swaps s
                       JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id LEFT JOIN users ap ON ap.id = s.approver_id
                       WHERE ${where} ORDER BY s.id DESC LIMIT 500`, ...p);
    if (scope === 'approve') rows = rows.filter((s) => canDecideSwap(u, s));
    if (scope === 'all') rows = rows.filter((s) => canSeeSwap(u, s));
    res.json(rows.map((s) => decorateSwap(s, u)));
  });
  r.get('/swaps/:id', (req, res) => {
    const s = swapRow(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy đề xuất đổi ca');
    if (!canSeeSwap(req.user, s)) throw forbidden('Bạn không có quyền xem đề xuất này');
    res.json({ ...decorateSwap(s, req.user), history: svc.historyOf('swap', s.id) });
  });
  r.post('/swaps', ah(async (req, res) => {
    const d = validate(req.body, {
      target_user_id: { type: 'int', required: true, label: 'Người đổi ca' }, date: { type: 'date', required: true, label: 'Ngày đổi ca' },
      target_date: { type: 'date', label: 'Ngày trả ca' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do' },
    });
    const me = req.user.id;
    const tdate = d.target_date || d.date;
    if (d.target_user_id === me) throw badRequest('Không thể đổi ca với chính mình');
    if (!svc.isActive(d.target_user_id)) throw badRequest('Người đổi ca không hợp lệ');
    if (d.date < today() || tdate < today()) throw badRequest('Chỉ đổi ca cho ngày từ hôm nay trở đi');
    for (const x of swapDates({ date: d.date, target_date: tdate })) { svc.assertOpen(x, 'đổi ca'); svc.assertScheduleOpen(x, null, 'đổi ca'); }
    const mine = cellOf(me, d.date);
    if (!mine || !mine.shift_id) throw badRequest(`Bạn không có ca được phân ngày ${fmtD(d.date)} để đổi`);
    const differs = swapDates({ date: d.date, target_date: tdate }).some((x) => {
      const a = cellOf(me, x); const b = cellOf(d.target_user_id, x);
      return (a ? `${a.shift_id}|${a.is_off}` : '') !== (b ? `${b.shift_id}|${b.is_off}` : '');
    });
    if (!differs) throw badRequest('Lịch của hai người trong (các) ngày đã chọn giống nhau — không có gì để đổi');
    if (db.get(`SELECT 1 FROM att_swaps WHERE deleted_at IS NULL AND status = 'pending' AND requester_id = ? AND date = ?`, me, d.date)) throw conflict('Bạn đã có đề xuất đổi ca ngày này đang chờ duyệt');
    const grp = db.get(`SELECT g.* FROM att_groups g JOIN att_group_members a ON a.group_id = g.id AND a.user_id = ? JOIN att_group_members b ON b.group_id = g.id AND b.user_id = ?
                        WHERE g.deleted_at IS NULL ORDER BY g.id LIMIT 1`, me, d.target_user_id);
    let approver = grp && grp.manager_id && grp.manager_id !== me && grp.manager_id !== d.target_user_id && svc.isActive(grp.manager_id) ? grp.manager_id : svc.approverFor(me);
    if (approver === d.target_user_id) approver = svc.approverFor(d.target_user_id);
    if (!approver) throw badRequest('Chưa xác định được người duyệt (quản lý trực tiếp). Liên hệ Phòng HCTH.');
    const id = db.insert('att_swaps', {
      requester_id: me, target_id: d.target_user_id, date: d.date, target_date: tdate, group_id: grp ? grp.id : null, reason: d.reason,
      status: 'pending', approver_id: approver, created_by: me, created_at: T(), updated_at: T(),
    });
    svc.hist('swap', id, me, 'create', `đề xuất đổi ca với ${svc.nameOf(d.target_user_id)} ngày ${fmtD(d.date)}${tdate !== d.date ? `, trả ca ngày ${fmtD(tdate)}` : ''}`);
    const title = `${req.user.full_name} đề xuất đổi ca ngày ${fmtD(d.date)}`;
    notify.send([approver], { type: 'attendance.swap', title, body: `Đổi với ${svc.nameOf(d.target_user_id)} — ${d.reason}`, link: linkOf('swap', id), actorId: me });
    notify.send([d.target_user_id], { type: 'attendance.swap', title: `${req.user.full_name} đề xuất đổi ca với bạn ngày ${fmtD(d.date)}`, body: `${d.reason}. Người duyệt: ${svc.nameOf(approver)}.`, link: linkOf('swap', id), actorId: me });
    audit.log(req, 'attendance.swap.create', 'attendance_swap', id, `Đề xuất đổi ca với ${svc.nameOf(d.target_user_id)} ngày ${fmtD(d.date)}`);
    res.json({ id, approver_id: approver });
  }));
  r.post('/swaps/:id/approve', ah(async (req, res) => {
    const s = swapRow(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy đề xuất đổi ca');
    if (!canDecideSwap(req.user, s)) throw forbidden('Bạn không có thẩm quyền duyệt đề xuất đổi ca này');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    for (const x of swapDates(s)) { svc.assertOpen(x, 'đổi ca'); svc.assertScheduleOpen(x, s.group_id, 'đổi ca'); }
    db.tx(() => {
      for (const x of swapDates(s)) {
        const a = cellOf(s.requester_id, x); const b = cellOf(s.target_id, x);
        writeCell(s.requester_id, x, b ? b.shift_id : null, b ? !!b.is_off : false, { groupId: s.group_id, userId: req.user.id, status: 'published', note: `Đổi ca #${s.id}` });
        writeCell(s.target_id, x, a ? a.shift_id : null, a ? !!a.is_off : false, { groupId: s.group_id, userId: req.user.id, status: 'published', note: `Đổi ca #${s.id}` });
      }
      db.update('att_swaps', s.id, { status: 'approved', decided_by: req.user.id, decided_at: T(), decision_note: note || null, updated_at: T() });
      svc.hist('swap', s.id, req.user.id, 'approve', `duyệt đổi ca${note ? `: ${note}` : ''}`);
    });
    notify.send([s.requester_id, s.target_id], { type: 'attendance.swap', title: `Đã duyệt đổi ca ngày ${fmtD(s.date)}: ${s.requester_name} ↔ ${s.target_name}`, body: note || 'Lịch làm việc đã được cập nhật.', link: linkOf('swap', s.id), actorId: req.user.id });
    audit.log(req, 'attendance.swap.approve', 'attendance_swap', s.id, `Duyệt đổi ca ${s.requester_name} ↔ ${s.target_name} ngày ${fmtD(s.date)}`);
    res.json({ ok: true });
  }));
  r.post('/swaps/:id/reject', ah(async (req, res) => {
    const s = swapRow(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy đề xuất đổi ca');
    const isTarget = s.status === 'pending' && s.target_id === req.user.id;
    if (!canDecideSwap(req.user, s) && !isTarget) throw forbidden('Bạn không có thẩm quyền từ chối đề xuất đổi ca này');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    db.update('att_swaps', s.id, { status: 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: reason, updated_at: T() });
    svc.hist('swap', s.id, req.user.id, 'reject', `${isTarget && !canDecideSwap(req.user, s) ? 'không đồng ý đổi ca' : 'không duyệt'}: ${reason}`);
    notify.send([s.requester_id, s.target_id, s.approver_id], { type: 'attendance.swap', title: `Đề xuất đổi ca ngày ${fmtD(s.date)} không được chấp thuận`, body: reason, link: linkOf('swap', s.id), actorId: req.user.id });
    audit.log(req, 'attendance.swap.reject', 'attendance_swap', s.id, `Từ chối đổi ca ${s.requester_name} ↔ ${s.target_name}: ${reason}`);
    res.json({ ok: true });
  }));
  r.post('/swaps/:id/cancel', ah(async (req, res) => {
    const s = swapRow(toInt(req.params.id));
    if (!s) throw notFound('Không tìm thấy đề xuất đổi ca');
    if (s.requester_id !== req.user.id || s.status !== 'pending') throw forbidden('Chỉ người đề xuất được hủy đề xuất đang chờ duyệt');
    db.update('att_swaps', s.id, { status: 'cancelled', updated_at: T() });
    svc.hist('swap', s.id, req.user.id, 'cancel', 'hủy đề xuất');
    audit.log(req, 'attendance.swap.cancel', 'attendance_swap', s.id, 'Hủy đề xuất đổi ca');
    res.json({ ok: true });
  }));

  // ================================================================ TỰ ĐỀ XUẤT CHẤM CÔNG
  const corrRow = (id) => db.get(`SELECT c.*, u.full_name, u.username, d.name AS department_name, ap.full_name AS approver_name, dc.full_name AS decided_name
                                  FROM att_corrections c JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = c.department_id
                                  LEFT JOIN users ap ON ap.id = c.approver_id LEFT JOIN users dc ON dc.id = c.decided_by WHERE c.id = ? AND c.deleted_at IS NULL`, id);
  const canSeeCorr = (user, c) => !!c && (c.user_id === user.id || c.approver_id === user.id || c.decided_by === user.id || svc.canViewUser(user, c.user_id));
  function listScope(req, alias) {
    const u = req.user; const scope = String(req.query.scope || 'mine');
    if (scope === 'approve') return { where: `${alias}.approver_id = ? AND ${alias}.status = 'pending'`, params: [u.id] };
    if (scope === 'all' || scope === 'team') {
      if (svc.canViewAll(u)) return { where: '1=1', params: [] };
      const ids = svc.scopeUsers(u).map((x) => x.id);
      if (!ids.length) throw forbidden('Bạn không có quyền xem đề xuất của người khác');
      return { where: `(${alias}.user_id IN (${ids.map(() => '?').join(',')}) OR ${alias}.approver_id = ?)`, params: [...ids, u.id] };
    }
    return { where: `${alias}.user_id = ?`, params: [u.id] };
  }

  r.get('/corrections', (req, res) => {
    const sc = listScope(req, 'c');
    const where = ['c.deleted_at IS NULL', sc.where]; const p = [...sc.params];
    if (req.query.status && svc.REQ_STATUS[req.query.status]) { where.push('c.status = ?'); p.push(String(req.query.status)); }
    if (/^\d{4}-\d{2}$/.test(String(req.query.month || ''))) { where.push('substr(c.date, 1, 7) = ?'); p.push(String(req.query.month)); }
    if (toInt(req.query.user_id)) { where.push('c.user_id = ?'); p.push(toInt(req.query.user_id)); }
    res.json(db.all(`SELECT c.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name FROM att_corrections c JOIN users u ON u.id = c.user_id
                     LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN users ap ON ap.id = c.approver_id
                     WHERE ${where.join(' AND ')} ORDER BY c.id DESC LIMIT 1000`, ...p));
  });
  r.get('/corrections/:id', (req, res) => {
    const c = corrRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đề xuất chấm công');
    if (!canSeeCorr(req.user, c)) throw forbidden('Bạn không có quyền xem đề xuất này');
    const day = (svc.computeRange([c.user_id], c.date, c.date).get(c.user_id) || { days: [] }).days[0] || null;
    res.json({ ...c, kind_label: svc.CORR_KINDS[c.kind], day, history: svc.historyOf('correction', c.id), files: files.listFor('attendance_correction', c.id),
      can: { decide: decide(c, req.user), cancel: c.status === 'pending' && c.user_id === req.user.id } });
  });
  r.post('/corrections', ah(async (req, res) => {
    const d = validate(req.body, {
      date: { type: 'date', required: true, label: 'Ngày' }, kind: { type: 'enum', values: Object.keys(svc.CORR_KINDS), required: true, label: 'Loại đề xuất' },
      check_in: { type: 'string', pattern: HM, label: 'Giờ vào' }, check_out: { type: 'string', pattern: HM, label: 'Giờ ra' },
      reason: { type: 'string', required: true, max: 2000, label: 'Lý do / giải trình' }, file_ids: { type: 'array', of: 'int' },
    });
    const u = req.user;
    if (!isPastOrToday(d.date)) throw badRequest('Chỉ đề xuất chấm công cho ngày đã qua hoặc hôm nay');
    if (d.date < E.addDays(today(), -62)) throw badRequest('Chỉ đề xuất chấm công trong vòng 62 ngày gần nhất');
    svc.assertOpen(d.date, 'tự đề xuất chấm công');
    d.check_in = d.check_in || null; d.check_out = d.check_out || null;
    if (['forgot', 'wrong'].includes(d.kind) && !d.check_in && !d.check_out) throw badRequest('Nhập giờ vào và/hoặc giờ ra thực tế cần ghi nhận');
    if (db.get(`SELECT 1 FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND user_id = ? AND date = ?`, u.id, d.date)) throw conflict(`Bạn đã có đề xuất chấm công ngày ${fmtD(d.date)} đang chờ duyệt`);
    // Giới hạn số lần đề xuất chấm công mỗi tháng (tính đề xuất chờ duyệt và đã duyệt, theo tháng của ngày đề xuất)
    const lim = svc.num('attendance.correction_month_limit');
    if (lim > 0) {
      const used = db.value(`SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status IN ('pending','approved') AND user_id = ? AND substr(date, 1, 7) = ?`, u.id, d.date.slice(0, 7)) || 0;
      if (used >= lim) throw badRequest(`Mỗi tháng chỉ được tự đề xuất chấm công tối đa ${lim} lần; tháng ${d.date.slice(5, 7)}/${d.date.slice(0, 4)} bạn đã có ${used} đề xuất (chờ duyệt hoặc đã duyệt). Liên hệ người phụ trách chấm công để được chấm công hộ nếu có lý do chính đáng.`);
    }
    const approver = svc.approverFor(u.id);
    if (!approver) throw badRequest('Chưa xác định được quản lý trực tiếp để duyệt. Liên hệ Phòng HCTH.');
    const id = db.tx(() => {
      const cid = db.insert('att_corrections', {
        user_id: u.id, department_id: u.department_id || null, date: d.date, kind: d.kind, check_in: d.check_in, check_out: d.check_out, reason: d.reason,
        status: 'pending', approver_id: approver, created_by: u.id, created_at: T(), updated_at: T(),
      });
      svc.hist('correction', cid, u.id, 'create', `tự đề xuất chấm công ngày ${fmtD(d.date)} (${svc.CORR_KINDS[d.kind]})`);
      if (d.file_ids && d.file_ids.length) files.attach(u, d.file_ids, 'attendance_correction', cid);
      return cid;
    });
    const times = [d.check_in ? `vào ${d.check_in}` : '', d.check_out ? `ra ${d.check_out}` : ''].filter(Boolean).join(', ');
    notify.send([approver], {
      type: 'attendance.correction', title: `${u.full_name} tự đề xuất chấm công ngày ${fmtD(d.date)}`,
      body: `${svc.CORR_KINDS[d.kind]}${times ? ` (${times})` : ''} — ${d.reason}`, link: linkOf('correction', id), entity: 'attendance_correction', entityId: id, actorId: u.id,
    });
    audit.log(req, 'attendance.correction.create', 'attendance_correction', id, `Tự đề xuất chấm công ngày ${fmtD(d.date)}: ${svc.CORR_KINDS[d.kind]}${times ? ` (${times})` : ''}`);
    res.json({ id, approver_id: approver, approver_name: svc.nameOf(approver) });
  }));
  r.post('/corrections/:id/approve', ah(async (req, res) => {
    const c = corrRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đề xuất chấm công');
    if (!decide(c, req.user)) throw forbidden(c.status !== 'pending' ? 'Đề xuất không ở trạng thái chờ duyệt' : 'Chỉ quản lý trực tiếp được phân công mới duyệt được đề xuất này');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    svc.assertOpen(c.date, 'duyệt đề xuất chấm công');
    db.tx(() => {
      db.update('att_corrections', c.id, { status: 'approved', decided_by: req.user.id, decided_at: T(), decision_note: note || null, updated_at: T() });
      svc.hist('correction', c.id, req.user.id, 'approve', `duyệt đề xuất${note ? `: ${note}` : ''}`);
    });
    notify.send([c.user_id], { type: 'attendance.correction', title: `Đề xuất chấm công ngày ${fmtD(c.date)} đã được duyệt`, body: note || svc.CORR_KINDS[c.kind], link: linkOf('correction', c.id), entity: 'attendance_correction', entityId: c.id, actorId: req.user.id });
    audit.log(req, 'attendance.correction.approve', 'attendance_correction', c.id, `Duyệt đề xuất chấm công của ${c.full_name} ngày ${fmtD(c.date)}`);
    res.json({ ok: true });
  }));
  r.post('/corrections/:id/reject', ah(async (req, res) => {
    const c = corrRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đề xuất chấm công');
    if (!decide(c, req.user)) throw forbidden(c.status !== 'pending' ? 'Đề xuất không ở trạng thái chờ duyệt' : 'Chỉ quản lý trực tiếp được phân công mới duyệt được đề xuất này');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do không duyệt' } });
    db.update('att_corrections', c.id, { status: 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: reason, updated_at: T() });
    svc.hist('correction', c.id, req.user.id, 'reject', `không duyệt: ${reason}`);
    notify.send([c.user_id], { type: 'attendance.correction', title: `Đề xuất chấm công ngày ${fmtD(c.date)} không được duyệt`, body: reason, link: linkOf('correction', c.id), entity: 'attendance_correction', entityId: c.id, actorId: req.user.id });
    audit.log(req, 'attendance.correction.reject', 'attendance_correction', c.id, `Không duyệt đề xuất chấm công của ${c.full_name} ngày ${fmtD(c.date)}: ${reason}`);
    res.json({ ok: true });
  }));
  r.post('/corrections/:id/cancel', ah(async (req, res) => {
    const c = corrRow(toInt(req.params.id));
    if (!c) throw notFound('Không tìm thấy đề xuất chấm công');
    if (c.user_id !== req.user.id || c.status !== 'pending') throw forbidden('Chỉ người đề xuất được hủy đề xuất đang chờ duyệt');
    db.update('att_corrections', c.id, { status: 'cancelled', cancelled_at: T(), updated_at: T() });
    svc.hist('correction', c.id, req.user.id, 'cancel', 'hủy đề xuất');
    audit.log(req, 'attendance.correction.cancel', 'attendance_correction', c.id, `Hủy đề xuất chấm công ngày ${fmtD(c.date)}`);
    res.json({ ok: true });
  }));

  // ================================================================ LÀM THÊM GIỜ
  const otRow = (id) => db.get(`SELECT o.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name, ab.full_name AS actual_by_name FROM att_overtime o JOIN users u ON u.id = o.user_id
                                LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users ap ON ap.id = o.approver_id LEFT JOIN users ab ON ab.id = o.actual_by
                                WHERE o.id = ? AND o.deleted_at IS NULL`, id);
  const canSeeOt = (user, o) => !!o && (o.user_id === user.id || o.created_by === user.id || o.approver_id === user.id || svc.canViewUser(user, o.user_id));
  const otSchema = {
    user_id: { type: 'int', label: 'Người làm thêm' }, date: { type: 'date', required: true, label: 'Ngày làm thêm' },
    start_time: { type: 'string', required: true, pattern: HM, label: 'Từ giờ' }, end_time: { type: 'string', required: true, pattern: HM, label: 'Đến giờ' },
    reason: { type: 'string', required: true, max: 2000, label: 'Lý do, nội dung công việc' },
    comp_choice: { type: 'enum', values: ['pay', 'comp'], label: 'Hình thức quy đổi' },
  };
  /** Hình thức quy đổi theo cấu hình: pay | comp | both | choice (người lao động chọn pay/comp khi đăng ký). */
  const compPolicy = () => { const p = String(svc.setting('attendance.ot_comp_policy') || 'pay'); return svc.OT_COMP[p] ? p : 'pay'; };
  function otPlan(req, d, excludeId = 0) {
    const uid = d.user_id || req.user.id;
    if (uid !== req.user.id && !svc.canManage(req.user) && !rbac.manages(req.user, uid)) throw forbidden('Bạn chỉ đăng ký làm thêm giờ cho bản thân hoặc nhân sự do mình quản lý');
    if (!svc.userInfo(uid)) throw badRequest('Không tìm thấy nhân sự');
    const hours = svc.otHours(d.start_time, d.end_time);
    if (hours <= 0 || hours > 16) throw badRequest('Khung giờ làm thêm không hợp lệ (tối đa 16 giờ một lần đăng ký)');
    const s = E.hmToMin(d.start_time); const e = s + hours * 60;
    for (const o of db.all(`SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status IN ('pending','approved') AND user_id = ? AND date = ? AND id <> ?`, uid, d.date, excludeId)) {
      const os = E.hmToMin(o.start_time); const oe = os + Number(o.hours) * 60;
      if (s < oe && os < e) throw conflict(`Trùng khung giờ với đăng ký làm thêm #${o.id} (${o.start_time}–${o.end_time})`);
    }
    const policy = compPolicy();
    const choice = policy === 'choice' ? (d.comp_choice || 'pay') : null;
    const c = svc.otCompute({ date: d.date, start_time: d.start_time, end_time: d.end_time, hours, comp_mode: policy, comp_choice: choice });
    const w = svc.otWarnings(uid, d.date, hours, { excludeId });
    return { uid, hours, policy, choice, compute: c, day_type: svc.dayTypeOf(d.date), ...w };
  }
  const otOut = (o, user) => {
    const c = svc.otCompute(o);
    return {
      ...o, warnings: o.warnings ? JSON.parse(o.warnings) : [], actual_check: o.actual_check ? JSON.parse(o.actual_check) : null, compute: c,
      comp_mode_label: svc.OT_COMP[o.comp_mode] || o.comp_mode, day_type: o.day_type || svc.dayTypeOf(o.date),
      ...(user ? { can: {
        decide: decide(o, user), cancel: o.status === 'pending' && (o.user_id === user.id || o.created_by === user.id),
        declare: o.status === 'approved' && o.actual_status !== 'confirmed' && (o.user_id === user.id || o.created_by === user.id) && o.date <= today() && !svc.isLocked(o.date.slice(0, 7)),
        confirm: o.status === 'approved' && o.actual_status !== 'confirmed' && (o.approver_id === user.id || svc.canManage(user)) && o.date <= today() && !svc.isLocked(o.date.slice(0, 7)),
        revoke: o.status === 'approved' && svc.canManage(user) && !svc.isLocked(o.date.slice(0, 7)),
      } } : {}),
    };
  };
  /**
   * Đối chiếu giờ làm thêm với dữ liệu chấm công của ngày (và sáng hôm sau nếu qua đêm): lần chấm sớm nhất / muộn nhất trong khung
   * [bắt đầu − 2 giờ, kết thúc + 2 giờ]; lệch quá ngưỡng (phút, cấu hình) thì cảnh báo.
   */
  function punchCheck(o, start, end) {
    const tol = svc.num('attendance.ot_actual_tolerance') || 15;
    const base = E.dayIndex(o.date) * E.DAY;
    const s = base + E.hmToMin(start) * 60; let e = base + E.hmToMin(end) * 60;
    if (e <= s) e += E.DAY;
    const lo = E.absToTs(s - 7200); const hi = E.absToTs(e + 7200);
    const ps = db.all(`SELECT ts, kind, source FROM att_punches WHERE deleted_at IS NULL AND user_id = ? AND ts BETWEEN ? AND ? ORDER BY ts`, o.user_id, lo, hi);
    const first = ps.length ? E.tsToAbs(ps[0].ts) : null; const last = ps.length ? E.tsToAbs(ps[ps.length - 1].ts) : null;
    const day = (svc.computeRange([o.user_id], o.date, o.date).get(o.user_id) || { days: [] }).days[0];
    // Làm thêm nối tiếp ca (bắt đầu trong/ngay sau ca): không cần lần chấm lúc bắt đầu
    const afterShift = day && day.shift && day.expected_end && Math.abs(s - E.tsToAbs(day.expected_end)) <= 3600;
    const findings = [];
    if (!ps.length) findings.push({ ok: false, text: 'Không có dữ liệu chấm công trong khung giờ làm thêm' });
    else {
      if (!afterShift) {
        const dIn = Math.round((first - s) / 60);
        findings.push({ ok: dIn <= tol, text: dIn <= tol ? `Có lần chấm lúc ${E.hmOfAbs(first)}, phù hợp giờ bắt đầu ${start}` : `Lần chấm sớm nhất lúc ${E.hmOfAbs(first)}, muộn ${dIn} phút so với giờ bắt đầu ${start}` });
      } else findings.push({ ok: true, text: `Làm thêm nối tiếp ca làm việc (${day.shift.name}), không yêu cầu lần chấm lúc bắt đầu` });
      const dOut = Math.round((e - last) / 60);
      findings.push({ ok: dOut <= tol, text: dOut <= tol ? `Có lần chấm lúc ${E.hmOfAbs(last)}, phù hợp giờ kết thúc ${end}` : `Lần chấm muộn nhất lúc ${E.hmOfAbs(last)}, sớm ${dOut} phút so với giờ kết thúc ${end}` });
    }
    return { ok: findings.every((f) => f.ok), tolerance: tol, punches: ps.map((p) => ({ ts: p.ts, kind: p.kind, source: p.source })), findings,
      punch_start: first !== null ? E.hmOfAbs(first) : null, punch_end: last !== null ? E.hmOfAbs(last) : null };
  }

  r.get('/overtime', (req, res) => {
    // “Chờ tôi xác nhận giờ thực tế”: đăng ký đã duyệt do tôi duyệt, người làm thêm đã khai giờ
    const sc = req.query.actual === 'declared' && String(req.query.scope) === 'approve' ? { where: 'o.approver_id = ?', params: [req.user.id] } : listScope(req, 'o');
    const where = ['o.deleted_at IS NULL', sc.where]; const p = [...sc.params];
    if (req.query.status && svc.REQ_STATUS[req.query.status]) { where.push('o.status = ?'); p.push(String(req.query.status)); }
    if (req.query.actual === 'declared') where.push(`o.status = 'approved' AND o.actual_status = 'declared'`);
    if (req.query.actual === 'none') where.push(`o.status = 'approved' AND o.actual_status IS NULL`);
    if (/^\d{4}-\d{2}$/.test(String(req.query.month || ''))) { where.push('substr(o.date, 1, 7) = ?'); p.push(String(req.query.month)); }
    if (toInt(req.query.user_id)) { where.push('o.user_id = ?'); p.push(toInt(req.query.user_id)); }
    const rows = db.all(`SELECT o.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name FROM att_overtime o JOIN users u ON u.id = o.user_id
                         LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users ap ON ap.id = o.approver_id
                         WHERE ${where.join(' AND ')} ORDER BY o.date DESC, o.id DESC LIMIT 1000`, ...p);
    const dt = svc.dayTypeFn();
    const out = rows.map((o) => ({ ...o, warnings: o.warnings ? JSON.parse(o.warnings) : [], actual_check: undefined, compute: svc.otCompute(o, dt), comp_mode_label: svc.OT_COMP[o.comp_mode] || o.comp_mode }));
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      const DT = { normal: 'Ngày thường', weekend: 'Ngày nghỉ hằng tuần', holiday: 'Ngày lễ, Tết' };
      return sendCsv(res, 'lam-them-gio.csv', [
        { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Ngày', value: (o) => fmtD(o.date) },
        { label: 'Loại ngày', value: (o) => DT[o.day_type || dt(o.date)] }, { label: 'Khung giờ đăng ký', value: (o) => `${o.start_time}–${o.end_time}` },
        { label: 'Giờ thực tế đã xác nhận', value: (o) => (o.actual_status === 'confirmed' ? `${o.actual_start}–${o.actual_end}` : '') },
        { label: 'Số giờ', value: (o) => fmtN(o.compute.hours) }, { label: 'Giờ ban đêm', value: (o) => fmtN(o.compute.split.night_total) },
        { label: 'Hình thức', value: (o) => `${o.comp_mode_label}${o.comp_mode === 'choice' ? `: ${o.comp_choice === 'comp' ? 'nghỉ bù' : 'trả tiền'}` : ''}` },
        { label: 'Giờ trả tiền quy đổi theo hệ số', value: (o) => fmtN(o.compute.weighted) }, { label: 'Giờ nghỉ bù', value: (o) => fmtN(o.compute.comp_hours) },
        { label: 'Nội dung', key: 'reason' }, { label: 'Người duyệt', key: 'approver_name' }, { label: 'Trạng thái', value: (o) => svc.REQ_STATUS[o.status] },
      ], out);
    }
    res.json(out);
  });
  r.get('/overtime/preview', ah(async (req, res) => {
    const { reason, ...schema } = otSchema; void reason;
    const d = validate(req.query, schema);
    const pl = otPlan(req, { ...d, user_id: toInt(req.query.user_id) });
    res.json({ ...pl, rates: svc.otRates(), block: !!svc.setting('attendance.ot_limit_block') });
  }));
  r.get('/overtime/:id', (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (!canSeeOt(req.user, o)) throw forbidden('Bạn không có quyền xem đăng ký này');
    const live = o.status === 'pending' ? svc.otWarnings(o.user_id, o.date, Number(o.hours), { excludeId: o.id }) : null;
    const check = o.status === 'approved' && o.date <= today() ? punchCheck(o, o.actual_start || o.start_time, o.actual_end || o.end_time) : null;
    res.json({ ...otOut(o, req.user), live, punch_check: check, history: svc.historyOf('overtime', o.id), rates: svc.otRates() });
  });
  r.post('/overtime', ah(async (req, res) => {
    const d = validate(req.body, otSchema);
    svc.assertOpen(d.date, 'đăng ký làm thêm giờ');
    if (d.date < E.addDays(today(), -62)) throw badRequest('Chỉ đăng ký làm thêm giờ trong vòng 62 ngày gần nhất');
    const pl = otPlan(req, d);
    if (pl.warnings.length && svc.setting('attendance.ot_limit_block')) throw badRequest(`Vượt giới hạn làm thêm giờ, không đăng ký được: ${pl.warnings.join(' ')}`);
    const approver = svc.approverFor(pl.uid);
    if (!approver) throw badRequest('Chưa xác định được quản lý trực tiếp để duyệt. Liên hệ Phòng HCTH.');
    const u = svc.userInfo(pl.uid);
    const id = db.tx(() => {
      const oid = db.insert('att_overtime', {
        user_id: pl.uid, department_id: u.department_id || null, date: d.date, start_time: d.start_time, end_time: d.end_time, hours: pl.hours, reason: d.reason,
        status: 'pending', approver_id: approver, warnings: pl.warnings.length ? JSON.stringify(pl.warnings) : null,
        comp_mode: pl.policy, comp_choice: pl.choice, day_type: pl.day_type, night_hours: pl.compute.split.night_total,
        created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      svc.hist('overtime', oid, req.user.id, 'create', `đăng ký làm thêm ${fmtN(pl.hours)} giờ ngày ${fmtD(d.date)} (${d.start_time}–${d.end_time})${pl.uid !== req.user.id ? ` cho ${u.full_name}` : ''}; hình thức: ${svc.OT_COMP[pl.policy]}${pl.choice ? ` (${pl.choice === 'comp' ? 'chọn nghỉ bù' : 'chọn trả tiền'})` : ''}`);
      return oid;
    });
    notify.send([approver, pl.uid], {
      type: 'attendance.overtime', title: `Đăng ký làm thêm giờ: ${u.full_name}, ${fmtD(d.date)} (${fmtN(pl.hours)} giờ)`,
      body: `${d.start_time}–${d.end_time}: ${d.reason}${pl.warnings.length ? `. Cảnh báo: ${pl.warnings.join(' ')}` : ''}`, link: linkOf('overtime', id), actorId: req.user.id,
    });
    audit.log(req, 'attendance.overtime.create', 'attendance_overtime', id, `Đăng ký làm thêm giờ ${u.full_name} ngày ${fmtD(d.date)} ${d.start_time}–${d.end_time} (${fmtN(pl.hours)} giờ)${pl.warnings.length ? ', có cảnh báo vượt giới hạn' : ''}`);
    res.json({ id, hours: pl.hours, warnings: pl.warnings, totals: { month: pl.month, year: pl.year, day: pl.day }, limits: pl.limits, approver_id: approver, compute: pl.compute });
  }));
  r.post('/overtime/:id/approve', ah(async (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (!decide(o, req.user)) throw forbidden(o.status !== 'pending' ? 'Đăng ký không ở trạng thái chờ duyệt' : 'Chỉ quản lý trực tiếp được phân công mới duyệt được');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    svc.assertOpen(o.date, 'duyệt làm thêm giờ');
    const w = svc.otWarnings(o.user_id, o.date, Number(o.hours), { excludeId: o.id });
    if (w.warnings.length && svc.setting('attendance.ot_limit_block')) throw badRequest(`Vượt giới hạn làm thêm giờ, không duyệt được: ${w.warnings.join(' ')}`);
    let grant = null;
    db.tx(() => {
      db.update('att_overtime', o.id, { status: 'approved', decided_by: req.user.id, decided_at: T(), decision_note: note || null, warnings: w.warnings.length ? JSON.stringify(w.warnings) : null, updated_at: T() });
      grant = svc.syncComp({ ...o, status: 'approved' }, req.user.id);
      svc.hist('overtime', o.id, req.user.id, 'approve', `duyệt làm thêm giờ${w.warnings.length ? ' (đã được cảnh báo vượt giới hạn)' : ''}${grant ? `; cộng ${fmtN(grant.hours)} giờ vào quỹ nghỉ bù` : ''}${note ? `: ${note}` : ''}`);
    });
    notify.send([o.user_id, o.created_by], { type: 'attendance.overtime', title: `Đã duyệt làm thêm giờ ngày ${fmtD(o.date)} (${fmtN(o.hours)} giờ)`, body: `${note || o.reason}${grant ? `. Đã cộng ${fmtN(grant.hours)} giờ nghỉ bù${grant.expires_on ? `, hạn dùng đến ${fmtD(grant.expires_on)}` : ''}` : ''}`, link: linkOf('overtime', o.id), actorId: req.user.id });
    audit.log(req, 'attendance.overtime.approve', 'attendance_overtime', o.id, `Duyệt làm thêm giờ ${o.full_name} ngày ${fmtD(o.date)} (${fmtN(o.hours)} giờ)${grant ? `, nghỉ bù ${fmtN(grant.hours)} giờ` : ''}`, { warnings: w.warnings });
    res.json({ ok: true, warnings: w.warnings, comp: grant });
  }));
  r.post('/overtime/:id/reject', ah(async (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (!decide(o, req.user)) throw forbidden(o.status !== 'pending' ? 'Đăng ký không ở trạng thái chờ duyệt' : 'Chỉ quản lý trực tiếp được phân công mới duyệt được');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do không duyệt' } });
    db.update('att_overtime', o.id, { status: 'rejected', decided_by: req.user.id, decided_at: T(), decision_note: reason, updated_at: T() });
    svc.hist('overtime', o.id, req.user.id, 'reject', `không duyệt: ${reason}`);
    notify.send([o.user_id, o.created_by], { type: 'attendance.overtime', title: `Không duyệt làm thêm giờ ngày ${fmtD(o.date)}`, body: reason, link: linkOf('overtime', o.id), actorId: req.user.id });
    audit.log(req, 'attendance.overtime.reject', 'attendance_overtime', o.id, `Không duyệt làm thêm giờ ${o.full_name} ngày ${fmtD(o.date)}: ${reason}`);
    res.json({ ok: true });
  }));
  r.post('/overtime/:id/cancel', ah(async (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (o.status !== 'pending' || (o.user_id !== req.user.id && o.created_by !== req.user.id)) throw forbidden('Chỉ người đăng ký được hủy đăng ký đang chờ duyệt');
    db.update('att_overtime', o.id, { status: 'cancelled', updated_at: T() });
    svc.hist('overtime', o.id, req.user.id, 'cancel', 'hủy đăng ký');
    audit.log(req, 'attendance.overtime.cancel', 'attendance_overtime', o.id, `Hủy đăng ký làm thêm giờ ngày ${fmtD(o.date)}`);
    res.json({ ok: true });
  }));
  /** Phòng HCTH thu hồi đăng ký làm thêm đã duyệt (sai sót): giờ nghỉ bù chưa dùng bị thu hồi. */
  r.post('/overtime/:id/revoke', ah(async (req, res) => {
    needManage(req);
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (o.status !== 'approved') throw badRequest('Chỉ thu hồi được đăng ký đã duyệt');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do thu hồi' } });
    svc.assertOpen(o.date, 'thu hồi làm thêm giờ');
    db.tx(() => {
      db.update('att_overtime', o.id, { status: 'cancelled', revoked_reason: reason, updated_at: T() });
      svc.syncComp({ ...o, status: 'cancelled' }, req.user.id);
      svc.hist('overtime', o.id, req.user.id, 'revoke', `Phòng HCTH thu hồi đăng ký đã duyệt: ${reason}`);
    });
    notify.send([o.user_id, o.approver_id], { type: 'attendance.overtime', title: `Đăng ký làm thêm giờ ngày ${fmtD(o.date)} đã bị thu hồi`, body: reason, link: linkOf('overtime', o.id), actorId: req.user.id });
    audit.log(req, 'attendance.overtime.revoke', 'attendance_overtime', o.id, `Thu hồi làm thêm giờ ${o.full_name} ngày ${fmtD(o.date)}: ${reason}`);
    res.json({ ok: true });
  }));
  /** Người làm thêm khai giờ thực tế sau khi làm (chờ người duyệt xác nhận). */
  r.post('/overtime/:id/actual', ah(async (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (o.user_id !== req.user.id && o.created_by !== req.user.id) throw forbidden('Chỉ người làm thêm (hoặc người đăng ký hộ) khai giờ thực tế');
    if (o.status !== 'approved') throw badRequest('Chỉ khai giờ thực tế cho đăng ký đã duyệt');
    if (o.actual_status === 'confirmed') throw badRequest('Giờ thực tế đã được xác nhận');
    if (o.date > today()) throw badRequest('Chưa đến ngày làm thêm');
    svc.assertOpen(o.date, 'khai giờ làm thêm thực tế');
    const d = validate(req.body, { start_time: { type: 'string', required: true, pattern: HM, label: 'Giờ bắt đầu thực tế' }, end_time: { type: 'string', required: true, pattern: HM, label: 'Giờ kết thúc thực tế' }, note: { type: 'string', max: 1000 } });
    const hours = svc.otHours(d.start_time, d.end_time);
    if (hours <= 0 || hours > 16) throw badRequest('Khung giờ thực tế không hợp lệ');
    const chk = punchCheck(o, d.start_time, d.end_time);
    db.tx(() => {
      db.update('att_overtime', o.id, { actual_start: d.start_time, actual_end: d.end_time, actual_hours: hours, actual_status: 'declared', actual_note: d.note || null, actual_by: req.user.id, actual_at: T(), actual_check: JSON.stringify(chk), updated_at: T() });
      svc.hist('overtime', o.id, req.user.id, 'declare', `khai giờ thực tế ${d.start_time}–${d.end_time} (${fmtN(hours)} giờ)${chk.ok ? '' : '; chưa khớp dữ liệu chấm công'}`);
    });
    notify.send([o.approver_id], { type: 'attendance.overtime', title: `${o.full_name} khai giờ làm thêm thực tế ngày ${fmtD(o.date)}, chờ bạn xác nhận`, body: `${d.start_time}–${d.end_time} (${fmtN(hours)} giờ)${chk.ok ? '' : `. ${chk.findings.filter((f) => !f.ok).map((f) => f.text).join('; ')}`}`, link: linkOf('overtime', o.id), actorId: req.user.id });
    audit.log(req, 'attendance.overtime.declare', 'attendance_overtime', o.id, `Khai giờ làm thêm thực tế ngày ${fmtD(o.date)}: ${d.start_time}–${d.end_time}`);
    res.json({ ok: true, hours, punch_check: chk });
  }));
  /** Người duyệt (hoặc Phòng HCTH) xác nhận giờ làm thêm thực tế; quỹ nghỉ bù cập nhật theo giờ đã xác nhận. */
  r.post('/overtime/:id/confirm-actual', ah(async (req, res) => {
    const o = otRow(toInt(req.params.id));
    if (!o) throw notFound('Không tìm thấy đăng ký làm thêm giờ');
    if (o.approver_id !== req.user.id && !svc.canManage(req.user)) throw forbidden('Chỉ người duyệt đăng ký hoặc Phòng HCTH xác nhận giờ thực tế');
    if (o.status !== 'approved') throw badRequest('Chỉ xác nhận cho đăng ký đã duyệt');
    if (o.actual_status === 'confirmed') throw badRequest('Giờ thực tế đã được xác nhận');
    if (o.date > today()) throw badRequest('Chưa đến ngày làm thêm');
    svc.assertOpen(o.date, 'xác nhận giờ làm thêm thực tế');
    const d = validate(req.body, { start_time: { type: 'string', pattern: HM, label: 'Giờ bắt đầu thực tế' }, end_time: { type: 'string', pattern: HM, label: 'Giờ kết thúc thực tế' }, note: { type: 'string', max: 1000 } });
    const st = d.start_time || o.actual_start || o.start_time; const en = d.end_time || o.actual_end || o.end_time;
    const hours = svc.otHours(st, en);
    if (hours <= 0 || hours > 16) throw badRequest('Khung giờ thực tế không hợp lệ');
    const chk = punchCheck(o, st, en);
    let grant = null;
    db.tx(() => {
      db.update('att_overtime', o.id, { actual_start: st, actual_end: en, actual_hours: hours, actual_status: 'confirmed', actual_note: d.note || o.actual_note || null, actual_by: req.user.id, actual_at: T(), actual_check: JSON.stringify(chk), updated_at: T() });
      grant = svc.syncComp(db.get('SELECT * FROM att_overtime WHERE id = ?', o.id), req.user.id);
      svc.hist('overtime', o.id, req.user.id, 'confirm', `xác nhận giờ thực tế ${st}–${en} (${fmtN(hours)} giờ)${chk.ok ? ', khớp dữ liệu chấm công' : ', chưa khớp dữ liệu chấm công'}${grant ? `; nghỉ bù ${fmtN(grant.hours)} giờ` : ''}`);
    });
    notify.send([o.user_id], { type: 'attendance.overtime', title: `Giờ làm thêm thực tế ngày ${fmtD(o.date)} đã được xác nhận`, body: `${st}–${en} (${fmtN(hours)} giờ)`, link: linkOf('overtime', o.id), actorId: req.user.id });
    audit.log(req, 'attendance.overtime.confirm', 'attendance_overtime', o.id, `Xác nhận giờ làm thêm thực tế ${o.full_name} ngày ${fmtD(o.date)}: ${st}–${en}`);
    res.json({ ok: true, hours, punch_check: chk, comp: grant });
  }));

  // ================================================================ NHẬP DỮ LIỆU MÁY CHẤM CÔNG (CSV)
  r.post('/import', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { content: { type: 'string', required: true, max: 4 * 1024 * 1024, trim: false, label: 'Nội dung tệp' }, file_name: { type: 'string', max: 255 }, dry_run: { type: 'bool' } });
    const parsed = E.parseDeviceCsv(d.content);
    if (!parsed.rows.length && !parsed.errors.length) throw badRequest('Tệp không có dòng dữ liệu nào');
    if (parsed.rows.length > 50000) throw badRequest('Tệp quá lớn (tối đa 50.000 dòng mỗi lần nhập)');
    const map = new Map();
    for (const u of db.all('SELECT id, username, employee_code FROM users WHERE deleted_at IS NULL')) {
      map.set(String(u.username).toLowerCase(), u.id);
      if (u.employee_code) map.set(String(u.employee_code).trim().toLowerCase(), u.id);
    }
    const errors = [...parsed.errors];
    const dedupe = Number(svc.setting('attendance.punch_dedupe_seconds')) || 0;
    const nowAbs = E.tsToAbs(T());
    const lockedCache = new Map();
    const locked = (m) => { if (!lockedCache.has(m)) lockedCache.set(m, svc.isLocked(m)); return lockedCache.get(m); };
    const cand = [];
    for (const row of parsed.rows) {
      const uid = map.get(row.user.toLowerCase());
      if (!uid) { errors.push({ line: row.line, reason: `Không tìm thấy nhân sự “${row.user.slice(0, 40)}” (theo tên đăng nhập hoặc mã nhân viên)` }); continue; }
      const abs = E.tsToAbs(row.ts);
      if (abs > nowAbs + 300) { errors.push({ line: row.line, reason: `Thời điểm ${row.ts} ở tương lai` }); continue; }
      if (locked(row.ts.slice(0, 7))) { errors.push({ line: row.line, reason: `Bảng công tháng ${row.ts.slice(5, 7)}/${row.ts.slice(0, 4)} đã chốt` }); continue; }
      cand.push({ ...row, uid, abs });
    }
    cand.sort((a, b) => a.uid - b.uid || a.abs - b.abs);
    // Trùng lặp: đã có trong CSDL (cùng thời điểm hoặc cách nhau ≤ khoảng gộp) hoặc lặp lại trong chính tệp
    const existing = new Map();
    if (cand.length) {
      const uids = [...new Set(cand.map((x) => x.uid))];
      const lo = E.absToTs(Math.min(...cand.map((x) => x.abs)) - dedupe); const hi = E.absToTs(Math.max(...cand.map((x) => x.abs)) + dedupe);
      for (const p of db.all(`SELECT user_id, ts FROM att_punches WHERE deleted_at IS NULL AND ts BETWEEN ? AND ? AND user_id IN (${uids.map(() => '?').join(',')})`, lo, hi, ...uids)) {
        if (!existing.has(p.user_id)) existing.set(p.user_id, []);
        existing.get(p.user_id).push(E.tsToAbs(p.ts));
      }
    }
    const accepted = []; let duplicates = 0; const lastKept = new Map();
    for (const x of cand) {
      const ex = existing.get(x.uid) || [];
      const last = lastKept.get(x.uid);
      if (ex.some((a) => Math.abs(a - x.abs) <= dedupe) || (last !== undefined && x.abs - last <= dedupe)) { duplicates++; continue; }
      accepted.push(x); lastKept.set(x.uid, x.abs);
    }
    const dates = accepted.map((x) => x.ts.slice(0, 10)).sort();
    const out = {
      file_name: d.file_name || null, total: parsed.rows.length + parsed.errors.length, valid: accepted.length, duplicates, error_count: errors.length,
      errors: errors.sort((a, b) => a.line - b.line).slice(0, 300), users: new Set(accepted.map((x) => x.uid)).size,
      date_from: dates[0] || null, date_to: dates[dates.length - 1] || null, delimiter: parsed.delimiter === '\t' ? 'Tab' : parsed.delimiter,
      preview: accepted.slice(0, 20).map((x) => ({ line: x.line, user: x.user, full_name: svc.nameOf(x.uid), ts: x.ts, kind: x.kind, device: x.device })),
      dry_run: !!d.dry_run, import_id: null,
    };
    if (!d.dry_run && accepted.length) {
      out.import_id = db.tx(() => {
        const iid = db.insert('att_imports', {
          file_name: out.file_name, total: out.total, imported: accepted.length, duplicates, errors: errors.length,
          error_json: errors.length ? JSON.stringify(out.errors.slice(0, 100)) : null, date_from: out.date_from, date_to: out.date_to, created_by: req.user.id, created_at: T(),
        });
        for (const x of accepted) {
          db.insert('att_punches', { user_id: x.uid, ts: x.ts, kind: x.kind, source: 'device', device: x.device, import_id: iid, created_by: req.user.id, created_at: T() });
        }
        return iid;
      });
      audit.log(req, 'attendance.import', 'attendance_import', out.import_id, `Nhập dữ liệu máy chấm công “${out.file_name || 'CSV'}”: ${accepted.length} lần chấm, bỏ ${duplicates} trùng, ${errors.length} lỗi`);
    } else if (!d.dry_run) {
      out.message = 'Không có dòng hợp lệ mới để nhập';
    }
    res.json(out);
  }));
  r.get('/imports', (req, res) => {
    needManage(req);
    res.json(db.all(`SELECT i.*, u.full_name AS created_by_name FROM att_imports i LEFT JOIN users u ON u.id = i.created_by ORDER BY i.id DESC LIMIT 200`)
      .map((i) => ({ ...i, error_json: undefined, errors_list: i.error_json ? JSON.parse(i.error_json) : [] })));
  });

  // ================================================================ NHẬT KÝ CHẤM CÔNG
  r.get('/punches', (req, res) => {
    const uid = toInt(req.query.user_id);
    if (uid ? !svc.canViewUser(req.user, uid) : !svc.canViewAll(req.user)) throw forbidden('Bạn không có quyền xem nhật ký chấm công này');
    const from = E.isDate(String(req.query.from || '')) ? String(req.query.from) : E.addDays(today(), -30);
    const to = E.isDate(String(req.query.to || '')) ? String(req.query.to) : today();
    const where = ['p.deleted_at IS NULL', 'p.ts >= ?', 'p.ts < ?']; const p = [`${from} 00:00:00`, `${E.addDays(to, 1)} 00:00:00`];
    if (uid) { where.push('p.user_id = ?'); p.push(uid); }
    if (['web', 'device'].includes(String(req.query.source))) { where.push('p.source = ?'); p.push(String(req.query.source)); }
    res.json(db.all(`SELECT p.id, p.user_id, p.ts, p.kind, p.source, p.ip, p.device, p.import_id, p.note, u.full_name, d.name AS department_name
                     FROM att_punches p JOIN users u ON u.id = p.user_id LEFT JOIN departments d ON d.id = u.department_id
                     WHERE ${where.join(' AND ')} ORDER BY p.ts DESC LIMIT 3000`, ...p));
  });
  r.delete('/punches/:id', ah(async (req, res) => {
    needManage(req);
    const p = db.get('SELECT * FROM att_punches WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy lần chấm công');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 500, label: 'Lý do xóa' } });
    svc.assertOpen(p.ts.slice(0, 10), 'xóa dữ liệu chấm công');
    db.update('att_punches', p.id, { deleted_at: T(), deleted_by: req.user.id, note: `${p.note ? `${p.note}; ` : ''}Xóa: ${reason}` });
    audit.log(req, 'attendance.punch.delete', 'attendance_punch', p.id, `Xóa lần chấm công ${svc.nameOf(p.user_id)} lúc ${p.ts}: ${reason}`, p);
    res.json({ ok: true });
  }));

  // ================================================================ CHẤM CÔNG CỦA TÔI / CỦA MỘT NGƯỜI
  r.get('/my', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!svc.canViewUser(req.user, uid)) throw forbidden('Bạn không có quyền xem bảng công của người này');
    const u = svc.userInfo(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const { month, from, to } = svc.monthRange(req.query.month);
    const m = svc.monthFor(uid, month);
    const sheet = svc.sheetOf(month);
    res.json({
      user: { id: u.id, full_name: u.full_name, username: u.username, department_name: u.department_name, title: u.title }, month, from, to,
      days: m.days, summary: m.summary, sheet: sheet ? { status: sheet.status, locked_at: sheet.locked_at, approved_at: sheet.approved_at } : null, locked: svc.isLocked(month),
      today: uid === req.user.id ? todayPayload(req) : null,
    });
  });

  r.get('/violations', (req, res) => {
    const uid = toInt(req.query.user_id) || req.user.id;
    if (!svc.canViewUser(req.user, uid)) throw forbidden('Bạn không có quyền xem dữ liệu này');
    let { from, to } = svc.monthRange(req.query.month);
    if (E.isDate(String(req.query.from || '')) && E.isDate(String(req.query.to || ''))) { from = String(req.query.from); to = String(req.query.to); }
    res.json({ user_id: uid, from, to, items: svc.latenessViolations(uid, from, to) });
  });

  // ================================================================ BẢNG CÔNG THÁNG
  function sheetUsers(req) {
    const users = svc.scopeUsers(req.user);
    if (!users.length) throw forbidden('Bạn chỉ xem được bảng công của bản thân tại mục “Chấm công của tôi”');
    let list = users;
    const dep = toInt(req.query.department_id);
    if (dep) { const ids = rbac.withDescendants([dep]); list = list.filter((u) => ids.has(u.department_id)); }
    const gid = toInt(req.query.group_id);
    if (gid) { const g = svc.getGroup(gid); if (!g || !svc.canViewGroup(req.user, g)) throw forbidden('Không xem được nhóm này'); const mem = new Set(svc.groupMembers(gid)); list = list.filter((u) => mem.has(u.id)); }
    const q = E.unaccent(String(req.query.q || '').trim());
    if (q) list = list.filter((u) => E.unaccent(`${u.full_name} ${u.username}`).includes(q));
    return list;
  }
  const sheetInfo = (month) => {
    const s = svc.sheetOf(month);
    return s ? { ...s, snapshot: undefined, locked_by_name: svc.nameOf(s.locked_by), approved_by_name: svc.nameOf(s.approved_by), unlocked_by_name: svc.nameOf(s.unlocked_by), returned_by_name: svc.nameOf(s.returned_by) } : { month, status: 'open' };
  };
  const SUM_COLS = [
    { key: 'units_standard', label: 'Công chuẩn' }, { key: 'units_actual', label: 'Công thực tế' }, { key: 'units_leave', label: 'Nghỉ phép/chế độ (công)' },
    { key: 'units_leave_unpaid', label: 'Trong đó nghỉ không hưởng lương (công)' },
    { key: 'units_business', label: 'Công tác (công)' }, { key: 'absent_days', label: 'Vắng không lý do (ngày)' }, { key: 'incomplete', label: 'Thiếu giờ vào/ra (ngày)' },
    { key: 'viol_under30', label: 'Đi muộn/về sớm < 30 phút (lần)' }, { key: 'viol_over30', label: 'Đi muộn/về sớm ≥ 30 phút (lần)' },
    { key: 'late_minutes', label: 'Tổng phút đi muộn' }, { key: 'early_minutes', label: 'Tổng phút về sớm' }, { key: 'excused_count', label: 'Đã giải trình/được duyệt (lần)' },
    { key: 'ot_hours', label: 'Giờ làm thêm đã duyệt' },
  ];
  /** Ảnh chụp số liệu khi chốt/duyệt: mã ngày, tổng hợp, số liệu cho module Lương. */
  function makeSnapshot(month) {
    const users = svc.activeUsers();
    const rows = svc.timesheet(users, month);
    const pay = new Map(svc.payrollRows(users, month).map((p) => [p.user_id, p]));
    return JSON.stringify(rows.map((r0) => ({ user_id: r0.user.id, codes: r0.days.map((x) => x.code), summary: r0.summary, payroll: pay.get(r0.user.id) })));
  }
  const confirmStats = (month, ids) => {
    const rows = ids.length ? db.all(`SELECT status, COUNT(*) AS n FROM att_confirmations WHERE month = ? AND user_id IN (${ids.map(() => '?').join(',')}) GROUP BY status`, month, ...ids) : [];
    const agree = (rows.find((x) => x.status === 'agree') || {}).n || 0; const comment = (rows.find((x) => x.status === 'comment') || {}).n || 0;
    return { total: ids.length, agree, comment, none: ids.length - agree - comment };
  };

  r.get('/timesheet', (req, res) => {
    const users = sheetUsers(req);
    const { month, from, to } = svc.monthRange(req.query.month);
    const rows = svc.timesheet(users, month);
    const hol = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to).map((h) => [h.date, h.name]));
    const days = E.monthDays(month).map((d) => ({ date: d, dow: E.dow(d), holiday: hol.get(d) || null }));
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      const cols = [
        { label: 'STT', value: (r0) => r0.no }, { label: 'Họ và tên', value: (r0) => r0.user.full_name }, { label: 'Tên đăng nhập', value: (r0) => r0.user.username },
        { label: 'Phòng/Tổ', value: (r0) => r0.user.department_name || '' },
        ...days.map((d, i) => ({ label: `${d.date.slice(8, 10)}`, value: (r0) => r0.days[i].code })),
        ...SUM_COLS.map((c) => ({ label: c.label, type: req.query.format === 'xlsx' ? 'number' : undefined, value: (r0) => (req.query.format === 'xlsx' ? r0.summary[c.key] : String(r0.summary[c.key]).replace('.', ',')) })),
        { label: 'Ghi chú', value: (r0) => (r0.summary.demote_flag ? `Đi muộn/về sớm từ 30 phút ${r0.summary.viol_over30} lần, căn cứ hạ 01 bậc xếp loại (QĐ 09, HD Điều 4.1.a(i))` : '') },
      ];
      audit.log(req, 'attendance.timesheet.export', 'attendance_timesheet', null, `Xuất bảng công tháng ${month} (${rows.length} người)`);
      return sendCsv(res, `bang-cong-${month}.csv`, cols, rows.map((r0, i) => ({ ...r0, no: i + 1 })));
    }
    const m = svc.canManage(req.user);
    const st = sheetInfo(month);
    const appr = svc.approvalState(month, req.user);
    res.json({
      month, from, to, days, sheet: st, approval: appr, legend: svc.symbolLegend(),
      confirm: m || svc.canViewAll(req.user) ? confirmStats(month, users.map((u) => u.id)) : null,
      can: { lock: m && st.status === 'open', approve: !!appr.can.approve, reject: !!appr.can.reject, unlock: m && st.status !== 'open', confirm_request: m && st.status === 'open', remind: m },
      rows: rows.map((r0) => ({
        user: { id: r0.user.id, full_name: r0.user.full_name, username: r0.user.username, department_id: r0.user.department_id, department_name: r0.user.department_name, title: r0.user.title },
        days: r0.days.map((d) => ({ code: d.code, status: d.status, late: d.late_minutes, early: d.early_minutes, excused: d.excused, shift: d.shift ? d.shift.code : null, pending: !!d.pending_correction_id })),
        summary: r0.summary,
      })),
    });
  });
  r.post('/timesheet/lock', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, note: { type: 'string', max: 2000 } });
    const s = svc.sheetOf(d.month);
    if (s && s.status !== 'open') throw badRequest('Bảng công tháng này đã được chốt');
    if (d.month > today().slice(0, 7)) throw badRequest('Không thể chốt bảng công của tháng chưa đến');
    const users = svc.activeUsers();
    const pending = db.value(`SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND substr(date, 1, 7) = ?`, d.month)
      + db.value(`SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'pending' AND substr(date, 1, 7) = ?`, d.month);
    const conf = confirmStats(d.month, users.map((u) => u.id));
    const snapshot = makeSnapshot(d.month);
    const levels = svc.approvalLevels();
    let sid;
    db.tx(() => {
      db.run('UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL', T(), d.month);
      if (s) { db.update('att_timesheets', s.id, { status: 'locked', locked_by: req.user.id, locked_at: T(), note: d.note || null, snapshot, approved_by: null, approved_at: null, updated_at: T() }); sid = s.id; }
      else sid = db.insert('att_timesheets', { month: d.month, status: 'locked', locked_by: req.user.id, locked_at: T(), note: d.note || null, snapshot, created_at: T(), updated_at: T() });
      // Người chốt là người lập bảng: tự ký cấp “Người lập”
      if (levels[0] === 'preparer') db.run('INSERT INTO att_sheet_approvals (month, level, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)', d.month, 'preparer', req.user.id, 'Lập và chốt bảng công', T());
      if (!levels.length) db.update('att_timesheets', sid, { status: 'locked' });
    });
    const next = svc.approversOf(d.month).filter((x) => x !== req.user.id);
    if (next.length) notify.send(next, { type: 'attendance.timesheet', title: `Bảng công tháng ${d.month.slice(5, 7)}/${d.month.slice(0, 4)} chờ bạn duyệt`, body: `${req.user.full_name} đã chốt bảng công (${users.length} người)`, link: `/attendance/timesheet?month=${d.month}`, actorId: req.user.id });
    audit.log(req, 'attendance.timesheet.lock', 'attendance_timesheet', sid, `Chốt bảng công tháng ${d.month} (${users.length} người)${pending ? `, còn ${pending} đề xuất chờ duyệt` : ''}${conf.none ? `, ${conf.none} người chưa xác nhận` : ''}`);
    res.json({ ok: true, users: users.length, pending_requests: pending, unconfirmed: conf.none, comments: conf.comment });
  }));
  r.get('/timesheet/approvals', (req, res) => {
    const { month } = svc.monthRange(req.query.month);
    res.json({ ...svc.approvalState(month, req.user), sheet: sheetInfo(month) });
  });
  /**
   * Duyệt bảng công theo cấp hiện tại (cấu hình: người lập, trưởng phòng, Phòng HCTH, Giám đốc). Cấp trưởng phòng duyệt theo từng phòng
   * (department_ids: các phòng muốn duyệt, mặc định mọi phòng mình được duyệt). Duyệt xong cấp cuối → “Đã duyệt” (cấp cho module Lương).
   */
  r.post('/timesheet/approve', ah(async (req, res) => {
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, note: { type: 'string', max: 2000 }, department_ids: { type: 'array', of: 'int' } });
    const s = svc.sheetOf(d.month);
    if (!s || s.status !== 'locked') throw badRequest(s && s.status === 'approved' ? 'Bảng công tháng này đã được duyệt' : 'Cần chốt bảng công trước khi duyệt');
    const levels = svc.approvalLevels();
    if (!levels.length) {
      needManage(req);
    } else {
      const st = svc.approvalState(d.month, req.user);
      if (!st.can.approve) throw forbidden(`Bảng công đang chờ cấp “${svc.APPROVAL_LEVELS[st.current] || ''}” duyệt; bạn không thuộc cấp này hoặc đã duyệt phần của mình`);
      db.tx(() => {
        if (st.current === 'dept_head') {
          const ids = d.department_ids && d.department_ids.length ? st.can.departments.filter((x) => d.department_ids.includes(x)) : st.can.departments;
          if (!ids.length) throw badRequest('Không có phòng nào bạn được duyệt');
          for (const id of ids) db.run('INSERT INTO att_sheet_approvals (month, level, department_id, user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', d.month, 'dept_head', id, req.user.id, d.note || null, T());
        } else db.run('INSERT INTO att_sheet_approvals (month, level, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)', d.month, st.current, req.user.id, d.note || null, T());
      });
    }
    const after = svc.approvalState(d.month);
    const done = !levels.length || after.levels.every((x) => x.status === 'done');
    const label = `${d.month.slice(5, 7)}/${d.month.slice(0, 4)}`;
    if (done) {
      db.update('att_timesheets', s.id, { status: 'approved', approved_by: req.user.id, approved_at: T(), note: d.note || s.note, snapshot: makeSnapshot(d.month), updated_at: T() });
      notify.send([...rbac.usersWithPerm(PERM.manage, { exact: true }), s.locked_by].filter(Boolean), { type: 'attendance.timesheet', title: `Bảng công tháng ${label} đã được duyệt`, body: `Duyệt cuối: ${req.user.full_name}. Số liệu sẵn sàng cho tính lương.`, link: `/attendance/timesheet?month=${d.month}`, actorId: req.user.id });
      if (ctx.events) ctx.events.emit('attendance.timesheet.approved', { id: s.id, type: 'attendance_timesheet', title: `Bảng công tháng ${label}`, actor_id: req.user.id, month: d.month });
    } else {
      const next = svc.approversOf(d.month).filter((x) => x !== req.user.id);
      if (next.length) notify.send(next, { type: 'attendance.timesheet', title: `Bảng công tháng ${label} chờ bạn duyệt`, body: `Cấp hiện tại: ${svc.APPROVAL_LEVELS[after.current] || ''}`, link: `/attendance/timesheet?month=${d.month}`, actorId: req.user.id });
    }
    audit.log(req, 'attendance.timesheet.approve', 'attendance_timesheet', s.id, `Duyệt bảng công tháng ${d.month}${done ? ' (duyệt cuối)' : ''}`, { level: after.current });
    res.json({ ok: true, approved: done, current: done ? null : after.current });
  }));
  /** Người duyệt ở cấp hiện tại trả lại bảng công (mở lại để điều chỉnh); các cấp đã duyệt bị hủy. */
  r.post('/timesheet/reject', ah(async (req, res) => {
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do trả lại' } });
    const s = svc.sheetOf(d.month);
    if (!s || s.status !== 'locked') throw badRequest('Bảng công không ở trạng thái chờ duyệt');
    const st = svc.approvalState(d.month, req.user);
    if (!st.can.reject && !svc.canManage(req.user)) throw forbidden('Chỉ người duyệt ở cấp hiện tại được trả lại bảng công');
    db.tx(() => {
      db.update('att_timesheets', s.id, { status: 'open', returned_by: req.user.id, returned_at: T(), return_reason: d.reason, unlock_reason: `Trả lại: ${d.reason}`, unlocked_by: req.user.id, unlocked_at: T(), updated_at: T() });
      db.run('UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL', T(), d.month);
    });
    notify.send([...rbac.usersWithPerm(PERM.manage, { exact: true }), s.locked_by].filter(Boolean), { type: 'attendance.timesheet', title: `Bảng công tháng ${d.month.slice(5, 7)}/${d.month.slice(0, 4)} bị trả lại`, body: `${req.user.full_name}: ${d.reason}`, link: `/attendance/timesheet?month=${d.month}`, actorId: req.user.id });
    audit.log(req, 'attendance.timesheet.reject', 'attendance_timesheet', s.id, `Trả lại bảng công tháng ${d.month}: ${d.reason}`);
    res.json({ ok: true });
  }));
  r.post('/timesheet/unlock', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { month: { type: 'string', required: true, pattern: /^\d{4}-\d{2}$/, label: 'Tháng' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do mở lại' } });
    const s = svc.sheetOf(d.month);
    if (!s || s.status === 'open') throw badRequest('Bảng công tháng này chưa chốt');
    db.tx(() => {
      db.update('att_timesheets', s.id, { status: 'open', unlocked_by: req.user.id, unlocked_at: T(), unlock_reason: d.reason, updated_at: T() });
      db.run('UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL', T(), d.month);
    });
    audit.log(req, 'attendance.timesheet.unlock', 'attendance_timesheet', s.id, `Mở lại bảng công tháng ${d.month}: ${d.reason}`);
    res.json({ ok: true });
  }));
}

module.exports = { buildRoutes };
