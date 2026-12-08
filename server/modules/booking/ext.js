'use strict';
/**
 * Mở rộng module ĐẶT LỊCH TÀI NGUYÊN (đợt 3):
 *  - Đặt lặp lại (hằng ngày, hằng tuần, đến ngày) và đặt nhiều tài nguyên một lần (chung mã nhóm group_id);
 *  - Quy định theo tài nguyên: số lượt tối đa mỗi tháng của mỗi người, số giờ tối đa mỗi lượt, khoảng đệm giữa các lượt (phút);
 *    áp dụng cả phòng họp (bảng bk_resource_rules theo loại + mã tài nguyên, không sửa bảng phòng họp);
 *  - Đổi tài nguyên đã đặt (cùng loại), ghi nhận nhận (check-in) và trả, nhiên liệu xe (mức nhiên liệu, số lít, chi phí);
 *  - Bàn giao khi nhân sự nghỉ/điều chuyển: tài nguyên do người A duyệt và các lượt đặt đang chờ duyệt chuyển sang B.
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today } = require('../../core/http');
const { KINDS, STATUS, BUSY } = require('./service');

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS bk_resource_rules (
  kind TEXT NOT NULL, resource_id INTEGER NOT NULL, max_per_month INTEGER, max_hours REAL, buffer_min INTEGER,
  updated_by INTEGER, updated_at TEXT, PRIMARY KEY (kind, resource_id));
ALTER TABLE bk_bookings ADD COLUMN group_id TEXT;
ALTER TABLE bk_bookings ADD COLUMN repeat_text TEXT;
ALTER TABLE bk_bookings ADD COLUMN picked_up_at TEXT;
ALTER TABLE bk_bookings ADD COLUMN picked_up_by INTEGER;
ALTER TABLE bk_bookings ADD COLUMN pickup_note TEXT;
ALTER TABLE bk_bookings ADD COLUMN fuel_start_pct INTEGER;
ALTER TABLE bk_bookings ADD COLUMN fuel_end_pct INTEGER;
ALTER TABLE bk_bookings ADD COLUMN fuel_liters REAL;
ALTER TABLE bk_bookings ADD COLUMN fuel_cost INTEGER;
CREATE INDEX IF NOT EXISTS idx_bk_book_group ON bk_bookings(group_id);
`;

const pad = (n) => String(n).padStart(2, '0');
const fmtLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const toDate = (s) => new Date(String(s).replace(' ', 'T'));
const shiftMin = (s, min) => fmtLocal(new Date(toDate(s).getTime() + min * 60000));
const MAX_OCC = 120;
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Bổ sung vào dịch vụ đặt lịch: quy định tài nguyên, kiểm tra trùng có khoảng đệm. */
function extendService(ctx, svc) {
  const { db } = ctx;
  function rulesOf(kind, rid) {
    const r = db.get('SELECT * FROM bk_resource_rules WHERE kind = ? AND resource_id = ?', kind, Number(rid));
    return { max_per_month: r ? r.max_per_month : null, max_hours: r ? r.max_hours : null, buffer_min: r ? r.buffer_min || 0 : 0 };
  }
  const baseConflicts = svc.conflicts;
  /** Trùng lịch có tính khoảng đệm giữa các lượt của tài nguyên (áp dụng hai chiều với Lịch họp vì Lịch họp gọi hàm này). */
  svc.conflicts = function conflicts(kind, rid, start, end, excludeId = 0) {
    const buf = Number(rulesOf(kind, rid).buffer_min) || 0;
    if (!buf) return baseConflicts(kind, rid, start, end, excludeId);
    const c = baseConflicts(kind, rid, shiftMin(start, -buf), shiftMin(end, buf), excludeId);
    c.buffer_min = buf;
    return c;
  };
  const baseMsg = svc.conflictMessage;
  svc.conflictMessage = function conflictMessage(user, c) {
    return `${baseMsg(user, c)}${c.buffer_min ? ` (tính cả khoảng đệm ${c.buffer_min} phút giữa các lượt)` : ''}`;
  };
  /** Đếm lượt đặt của một người với tài nguyên trong tháng của thời điểm start. */
  function monthCount(kind, rid, userId, start, excludeId = 0) {
    const ym = String(start).slice(0, 7);
    return db.value(`SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ? AND resource_id = ? AND requester_id = ? AND id <> ?
                     AND status IN (${BUSY.map(() => '?').join(',')}) AND substr(start_at, 1, 7) = ?`, kind, Number(rid), userId, excludeId || 0, ...BUSY, ym);
  }
  /**
   * Kiểm tra quy định của tài nguyên cho một lượt (hoặc nhiều lượt cùng tháng: extra = số lượt khác trong cùng yêu cầu).
   * Người quản lý tài nguyên không bị giới hạn (ghi nhận bổ sung, đặt thay).
   */
  function ruleProblem(res, start, end, userId, { isApprover = false, excludeId = 0, extra = 0 } = {}) {
    if (isApprover) return null;
    const r = rulesOf(res.kind, res.id);
    const h = svc.hoursBetween(start, end);
    if (r.max_hours && h > Number(r.max_hours) + 1e-9) return `Mỗi lượt đặt ${svc.resourceLabel(res)} tối đa ${String(r.max_hours).replace('.', ',')} giờ (lượt này ${String(Math.round(h * 10) / 10).replace('.', ',')} giờ)`;
    if (r.max_per_month) {
      const n = monthCount(res.kind, res.id, userId, start, excludeId) + extra;
      if (n >= Number(r.max_per_month)) return `Đã đạt số lượt tối đa ${r.max_per_month} lượt/tháng đối với ${svc.resourceLabel(res)} trong tháng ${String(start).slice(5, 7)}/${String(start).slice(0, 4)}`;
    }
    return null;
  }
  Object.assign(svc, { rulesOf, monthCount, ruleProblem });
  return svc;
}

/** Sinh các lần lặp lại (giữ giờ bắt đầu, kết thúc, độ dài). */
function occurrences(ctx, start, end, rep) {
  if (!rep || !rep.freq || rep.freq === 'none') return [{ start_at: start, end_at: end }];
  const until = String(rep.until || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) throw badRequest('Cần chọn ngày kết thúc lặp lại');
  if (until < start.slice(0, 10)) throw badRequest('Ngày kết thúc lặp lại phải sau ngày bắt đầu');
  const durMin = Math.round((toDate(end) - toDate(start)) / 60000);
  const hs = ctx.calendar.holidaySet();
  const days = [];
  const d = ctx.calendar.parse(start.slice(0, 10));
  const stop = ctx.calendar.parse(until);
  const interval = Math.max(1, Math.min(8, Number(rep.interval) || 1));
  const weekdays = (Array.isArray(rep.weekdays) && rep.weekdays.length ? rep.weekdays.map(Number) : [((d.getDay() + 6) % 7) + 1]);
  const startMonday = new Date(d); startMonday.setDate(startMonday.getDate() - ((startMonday.getDay() + 6) % 7));
  let guard = 0;
  while (d <= stop && guard++ < 800) {
    const ymd = ctx.calendar.ymd(d);
    const iso = ((d.getDay() + 6) % 7) + 1;
    let take = false;
    if (rep.freq === 'daily') take = rep.working_days_only === false || rep.working_days_only === 0 ? true : ctx.calendar.isWorkingDay(ymd, hs);
    else if (rep.freq === 'weekly') {
      const wk = Math.floor((d - startMonday) / (7 * 86400000));
      take = weekdays.includes(iso) && wk % interval === 0;
      if (take && rep.skip_holidays && hs.has(ymd)) take = false; // bỏ ngày nghỉ lễ
    } else throw badRequest('Kiểu lặp lại không hợp lệ');
    if (take) days.push(ymd);
    d.setDate(d.getDate() + 1);
  }
  if (!days.length) throw badRequest('Không có ngày nào khớp quy tắc lặp lại');
  if (days.length > MAX_OCC) throw badRequest(`Quá nhiều lần lặp (${days.length}); tối đa ${MAX_OCC} lần mỗi yêu cầu`);
  const t0 = start.slice(11);
  return days.map((ymd) => { const s = `${ymd} ${t0}`; return { start_at: s, end_at: shiftMin(s, durMin) }; });
}
function repeatText(rep) {
  if (!rep || !rep.freq || rep.freq === 'none') return null;
  const until = rep.until ? `${rep.until.slice(8, 10)}/${rep.until.slice(5, 7)}/${rep.until.slice(0, 4)}` : '';
  if (rep.freq === 'daily') return `Hằng ngày${rep.working_days_only === false || rep.working_days_only === 0 ? '' : ' (ngày làm việc)'} đến ngày ${until}`;
  const wd = (rep.weekdays || []).map(Number).sort().map((i) => WD[i % 7]).join(', ');
  return `Hằng tuần${Number(rep.interval) > 1 ? ` (${rep.interval} tuần một lần)` : ''}${wd ? ` vào ${wd}` : ''} đến ngày ${until}`;
}

function buildBookingExtRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify } = ctx;
  const T = () => now();
  r.param('rid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const fmtBooking = (b) => `${b.title} (${svc.describeRange(b.start_at, b.end_at)})`;

  // ---------------------------------------------------------------- Quy định theo tài nguyên
  r.get('/rules', (req, res) => {
    res.json(db.all('SELECT * FROM bk_resource_rules ORDER BY kind, resource_id'));
  });
  r.put('/resources/:kind/:rid/rules', ah(async (req, res) => {
    const kind = String(req.params.kind);
    if (!KINDS[kind]) throw notFound('Loại tài nguyên không hợp lệ');
    const resource = svc.getResource(kind, toInt(req.params.rid));
    if (!resource) throw notFound('Không tìm thấy tài nguyên');
    if (!rbac.can(req.user, svc.PERM.manage) && !(resource.manager_id && resource.manager_id === req.user.id)) throw forbidden('Chỉ người quản lý tài nguyên được đặt quy định');
    const d = validate(req.body, {
      max_per_month: { type: 'int', min: 1, max: 1000, label: 'Số lượt tối đa mỗi tháng' }, max_hours: { type: 'number', min: 0.25, max: 744, label: 'Số giờ tối đa mỗi lượt' },
      buffer_min: { type: 'int', min: 0, max: 1440, label: 'Khoảng đệm (phút)' },
    });
    db.run(`INSERT INTO bk_resource_rules (kind, resource_id, max_per_month, max_hours, buffer_min, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(kind, resource_id) DO UPDATE SET max_per_month = excluded.max_per_month, max_hours = excluded.max_hours, buffer_min = excluded.buffer_min,
            updated_by = excluded.updated_by, updated_at = excluded.updated_at`, kind, resource.id, d.max_per_month || null, d.max_hours || null, d.buffer_min || 0, req.user.id, T());
    audit.log(req, 'booking.resource.rules', 'booking_resource', resource.id, `Quy định đặt ${svc.resourceLabel(resource)}`, d);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Đặt lặp lại, nhiều tài nguyên
  const batchSchema = {
    resources: { type: 'array', required: true, label: 'Tài nguyên' },
    title: { type: 'string', required: true, max: 300, label: 'Mục đích sử dụng' },
    start_at: { type: 'datetime', required: true, label: 'Thời gian bắt đầu' }, end_at: { type: 'datetime', required: true, label: 'Thời gian kết thúc' },
    repeat: { type: 'json', label: 'Lặp lại' }, destination: { type: 'string', max: 300 }, pickup: { type: 'string', max: 300 }, passengers: { type: 'int', min: 1, max: 100 },
    participants: { type: 'array', of: 'int' }, participants_text: { type: 'string', max: 1000 }, note: { type: 'string', max: 3000 },
    requester_id: { type: 'int' }, skip_conflicts: { type: 'bool' },
  };
  function plan(req) {
    const data = validate(req.body, batchSchema);
    svc.checkTimes(data.start_at, data.end_at);
    if (data.start_at.slice(0, 10) !== data.end_at.slice(0, 10) && data.repeat && data.repeat.freq && data.repeat.freq !== 'none') throw badRequest('Đặt lặp lại chỉ áp dụng cho lượt trong cùng một ngày');
    const list = (data.resources || []).map((x) => ({ kind: String(x && x.kind), id: toInt(x && x.id) })).filter((x) => KINDS[x.kind] && x.id);
    const uniqKey = new Set(); const resources = [];
    for (const x of list) { const k = `${x.kind}:${x.id}`; if (uniqKey.has(k)) continue; uniqKey.add(k); const res0 = svc.getResource(x.kind, x.id); if (!res0) throw notFound('Không tìm thấy tài nguyên'); resources.push(res0); }
    if (!resources.length) throw badRequest('Chọn ít nhất một tài nguyên');
    if (resources.length > 10) throw badRequest('Tối đa 10 tài nguyên mỗi lần đặt');
    const occ = occurrences(ctx, data.start_at, data.end_at, data.repeat);
    if (occ.length * resources.length > 300) throw badRequest('Quá nhiều lượt đặt trong một yêu cầu (tối đa 300)');
    const anyApprover = resources.some((x) => svc.isApproverOf(req.user, x));
    const requesterId = data.requester_id && data.requester_id !== req.user.id ? (resources.every((x) => svc.isApproverOf(req.user, x)) ? data.requester_id : null) : req.user.id;
    if (!requesterId) throw forbidden('Chỉ người quản lý (của tất cả tài nguyên đã chọn) được đăng ký thay người khác');
    const requester = db.get(`SELECT id, full_name, department_id FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, requesterId);
    if (!requester) throw badRequest('Người sử dụng không hợp lệ');
    if (resources.some((x) => x.kind === 'vehicle') && !data.destination) throw badRequest('Cần nhập điểm đến khi đặt xe');
    const items = []; const perMonth = new Map();
    for (const res0 of resources) {
      const isApprover = svc.isApproverOf(req.user, res0);
      for (const o of occ) {
        let reason = null;
        if (!res0.active) reason = 'Tài nguyên đang tạm ngừng sử dụng';
        else if (!isApprover && o.start_at < now(new Date(Date.now() - 15 * 60000))) reason = 'Thời gian đã qua';
        else if (res0.kind === 'vehicle' && res0.seats) {
          const n = data.passengers || (svc.uniq(data.participants).filter((u) => u !== requesterId).length + 1);
          if (n > res0.seats) reason = `Số người đi (${n}) vượt quá số chỗ của xe (${res0.seats} chỗ)`;
        }
        const mk = `${res0.kind}:${res0.id}:${o.start_at.slice(0, 7)}`;
        if (!reason) reason = svc.ruleProblem(res0, o.start_at, o.end_at, requesterId, { isApprover, extra: perMonth.get(mk) || 0 });
        if (!reason) { const c = svc.conflicts(res0.kind, res0.id, o.start_at, o.end_at); if (c.any) reason = svc.conflictMessage(req.user, c); }
        if (!reason) perMonth.set(mk, (perMonth.get(mk) || 0) + 1);
        items.push({ resource_kind: res0.kind, resource_id: res0.id, resource_label: svc.resourceLabel(res0), start_at: o.start_at, end_at: o.end_at, ok: !reason, reason,
          auto_approve: !res0.require_approval || isApprover });
      }
    }
    return { data, resources, items, requester, anyApprover, repeat_text: repeatText(data.repeat) };
  }
  r.post('/bookings/batch/preview', ah(async (req, res) => {
    const p = plan(req);
    res.json({ items: p.items, ok: p.items.filter((x) => x.ok).length, problems: p.items.filter((x) => !x.ok).length, repeat_text: p.repeat_text });
  }));
  r.post('/bookings/batch', ah(async (req, res) => {
    const p = plan(req);
    const bad = p.items.filter((x) => !x.ok);
    if (bad.length && !p.data.skip_conflicts) throw conflict(`${bad.length} lượt không đặt được: ${bad.slice(0, 3).map((x) => `${x.resource_label} ${svc.describeRange(x.start_at, x.end_at)} (${x.reason})`).join('; ')}${bad.length > 3 ? '…' : ''}. Chọn “Bỏ qua các lượt bị trùng” để đặt các lượt còn lại.`);
    const good = p.items.filter((x) => x.ok);
    if (!good.length) throw badRequest('Không có lượt nào đặt được');
    const group = `G${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
    const t = T(); const ids = [];
    const d = p.data;
    db.tx(() => {
      for (const it of good) {
        const c = svc.conflicts(it.resource_kind, it.resource_id, it.start_at, it.end_at);
        if (c.any) throw conflict(svc.conflictMessage(req.user, c));
        const res0 = p.resources.find((x) => x.kind === it.resource_kind && x.id === it.resource_id);
        const bid = db.insert('bk_bookings', {
          resource_kind: it.resource_kind, resource_id: it.resource_id, title: d.title, start_at: it.start_at, end_at: it.end_at,
          destination: it.resource_kind === 'vehicle' ? d.destination || null : null, pickup: it.resource_kind === 'vehicle' ? d.pickup || null : null,
          passengers: it.resource_kind === 'vehicle' ? d.passengers || null : null, participants_text: d.participants_text || null, note: d.note || null,
          requester_id: p.requester.id, department_id: p.requester.department_id || null,
          status: it.auto_approve ? 'approved' : 'pending', decided_by: it.auto_approve ? req.user.id : null, decided_at: it.auto_approve ? t : null,
          decision_note: it.auto_approve ? (res0.require_approval ? 'Người quản lý tài nguyên tự đăng ký' : 'Tài nguyên không cần duyệt') : null,
          group_id: group, repeat_text: p.repeat_text, created_by: req.user.id, created_at: t, updated_at: t,
        });
        svc.setParticipants(bid, (d.participants || []).filter((u) => u !== p.requester.id));
        svc.hist(bid, req.user.id, 'create', `đăng ký ${KINDS[it.resource_kind].toLowerCase()} ${it.resource_label}${p.repeat_text ? ` (${p.repeat_text})` : ''}${good.length > 1 ? `, nhóm ${good.length} lượt` : ''}${it.auto_approve ? ' (tự động duyệt)' : ''}`);
        ids.push(bid);
      }
    });
    // Thông báo gộp theo người duyệt
    const pend = good.filter((x) => !x.auto_approve);
    const byApprover = new Map();
    for (const it of pend) { const res0 = p.resources.find((x) => x.kind === it.resource_kind && x.id === it.resource_id); for (const a of svc.approverIds(res0)) byApprover.set(a, (byApprover.get(a) || 0) + 1); }
    const first = ids[0];
    for (const [a, n] of byApprover) notify.send([a], { type: 'booking.pending', title: `${req.user.full_name} đăng ký ${n} lượt: ${d.title}`.slice(0, 300), body: p.repeat_text || svc.describeRange(d.start_at, d.end_at), link: `/booking/${first}`, entity: 'booking', entityId: first, actorId: req.user.id });
    if (p.requester.id !== req.user.id) notify.send([p.requester.id], { type: 'booking.approved', title: `${req.user.full_name} đăng ký ${ids.length} lượt cho bạn: ${d.title}`.slice(0, 300), link: `/booking/${first}`, entity: 'booking', entityId: first, actorId: req.user.id });
    audit.log(req, 'booking.batch', 'booking', first, `Đặt ${ids.length} lượt (${p.resources.length} tài nguyên)${p.repeat_text ? `, ${p.repeat_text}` : ''}: ${d.title}`, { group, skipped: bad.length });
    res.json({ ok: true, group_id: group, ids, created: ids.length, skipped: bad.length, pending: pend.length });
  }));
  const load = (req) => { const b = svc.get(toInt(req.params.id)); if (!b) throw notFound('Không tìm thấy lượt đặt'); return b; };
  r.get('/bookings/:id/group', (req, res) => {
    const b = load(req);
    if (!svc.isInvolved(req.user, b)) throw forbidden();
    if (!b.group_id) return res.json({ group_id: null, items: [] });
    const rows = db.all(`SELECT id, resource_kind, resource_id, start_at, end_at, status FROM bk_bookings WHERE group_id = ? AND deleted_at IS NULL ORDER BY start_at, resource_kind, resource_id`, b.group_id);
    res.json({ group_id: b.group_id, repeat_text: b.repeat_text, items: rows.map((x) => ({ ...x, resource_label: svc.resourceLabel(svc.getResource(x.resource_kind, x.resource_id)), status_label: STATUS[x.status], can_approve: x.status === 'pending' && svc.isApproverOf(req.user, svc.getResource(x.resource_kind, x.resource_id)) })) });
  });
  r.post('/bookings/:id/group/cancel', ah(async (req, res) => {
    const b = load(req);
    if (!b.group_id) throw badRequest('Lượt đặt không thuộc nhóm');
    const { reason, from_this: fromThis } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' }, from_this: { type: 'bool' } });
    const t = T(); let n = 0;
    const rows = db.all(`SELECT * FROM bk_bookings WHERE group_id = ? AND deleted_at IS NULL AND status IN ('pending','approved') AND end_at > ? ${fromThis ? 'AND start_at >= ?' : ''} ORDER BY start_at`, b.group_id, t, ...(fromThis ? [b.start_at] : []));
    db.tx(() => {
      for (const x of rows) {
        const res0 = svc.getResource(x.resource_kind, x.resource_id);
        if (!svc.isApproverOf(req.user, res0) && ![x.requester_id, x.created_by].includes(req.user.id)) continue;
        db.update('bk_bookings', x.id, { status: 'cancelled', cancelled_by: req.user.id, cancelled_at: t, cancel_reason: reason, updated_at: t });
        svc.hist(x.id, req.user.id, 'cancel', `hủy theo nhóm: ${reason}`);
        n++;
      }
    });
    if (!n) throw forbidden('Không có lượt nào bạn được hủy');
    notify.send([b.requester_id, b.created_by], { type: 'booking.cancelled', title: `${req.user.full_name} đã hủy ${n} lượt đặt: ${b.title}`.slice(0, 300), body: `Lý do: ${reason}`, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id });
    audit.log(req, 'booking.group.cancel', 'booking', b.id, `Hủy ${n} lượt đặt trong nhóm ${b.group_id}`, { reason });
    res.json({ ok: true, cancelled: n });
  }));
  r.post('/bookings/:id/group/approve', ah(async (req, res) => {
    const b = load(req);
    if (!b.group_id) throw badRequest('Lượt đặt không thuộc nhóm');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    const t = T(); let n = 0; const fails = [];
    for (const x of db.all(`SELECT * FROM bk_bookings WHERE group_id = ? AND deleted_at IS NULL AND status = 'pending' ORDER BY start_at`, b.group_id)) {
      const res0 = svc.getResource(x.resource_kind, x.resource_id);
      if (!svc.isApproverOf(req.user, res0)) continue;
      const c = svc.conflicts(x.resource_kind, x.resource_id, x.start_at, x.end_at, x.id);
      if (c.any) { fails.push(svc.describeRange(x.start_at, x.end_at)); continue; }
      db.update('bk_bookings', x.id, { status: 'approved', decided_by: req.user.id, decided_at: t, decision_note: note || null, updated_at: t });
      svc.hist(x.id, req.user.id, 'approve', `duyệt theo nhóm${note ? `: ${note}` : ''}`);
      n++;
    }
    if (!n && !fails.length) throw forbidden('Không có lượt chờ duyệt nào bạn được duyệt');
    notify.send([b.requester_id, b.created_by], { type: 'booking.approved', title: `Đã duyệt ${n} lượt đặt: ${b.title}`.slice(0, 300), body: fails.length ? `${fails.length} lượt bị trùng lịch, chưa duyệt` : null, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id });
    audit.log(req, 'booking.group.approve', 'booking', b.id, `Duyệt ${n} lượt đặt trong nhóm ${b.group_id}`);
    res.json({ ok: true, approved: n, conflicts: fails });
  }));

  // ---------------------------------------------------------------- Đổi tài nguyên đã đặt
  r.post('/bookings/:id/change-resource', ah(async (req, res) => {
    const b = load(req);
    const cur = svc.getResource(b.resource_kind, b.resource_id);
    const isOwner = [b.requester_id, b.created_by].includes(req.user.id);
    const isApprover = svc.isApproverOf(req.user, cur);
    if (!['pending', 'approved'].includes(b.status)) throw badRequest('Chỉ đổi tài nguyên của lượt đặt đang chờ duyệt hoặc đã duyệt');
    if (!isOwner && !isApprover) throw forbidden('Chỉ người đăng ký hoặc người quản lý tài nguyên được đổi tài nguyên');
    if (b.picked_up_at) throw badRequest('Đã nhận tài nguyên — không đổi được, hãy trả rồi đặt lượt mới');
    if (!isApprover && b.end_at <= T()) throw badRequest('Lượt đặt đã kết thúc');
    const d = validate(req.body, { resource_id: { type: 'int', required: true, label: 'Tài nguyên mới' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do đổi' } });
    if (d.resource_id === b.resource_id) throw badRequest('Chọn tài nguyên khác tài nguyên đang đặt');
    const target = svc.getResource(b.resource_kind, d.resource_id);
    if (!target) throw notFound('Không tìm thấy tài nguyên mới (chỉ đổi trong cùng loại)');
    if (!target.active) throw badRequest('Tài nguyên mới đang tạm ngừng sử dụng');
    if (target.kind === 'vehicle' && target.seats) {
      const n = b.passengers || (svc.participantIds(b.id).filter((u) => u !== b.requester_id).length + 1);
      if (n > target.seats) throw badRequest(`Số người đi (${n}) vượt quá số chỗ của xe (${target.seats} chỗ)`);
    }
    const targetApprover = svc.isApproverOf(req.user, target);
    const problem = svc.ruleProblem(target, b.start_at, b.end_at, b.requester_id, { isApprover: targetApprover });
    if (problem) throw badRequest(problem);
    const newStatus = !target.require_approval || targetApprover ? 'approved' : 'pending';
    const t = T();
    db.tx(() => {
      const c = svc.conflicts(b.resource_kind, target.id, b.start_at, b.end_at, b.id);
      if (c.any) throw conflict(svc.conflictMessage(req.user, c));
      db.update('bk_bookings', b.id, {
        resource_id: target.id, status: newStatus, decided_by: newStatus === 'approved' ? req.user.id : null, decided_at: newStatus === 'approved' ? t : null,
        decision_note: newStatus === 'approved' ? (target.require_approval ? 'Người quản lý tài nguyên đổi tài nguyên' : 'Tài nguyên không cần duyệt') : null, reminded_at: null, updated_at: t,
      });
      svc.hist(b.id, req.user.id, 'change_resource', `đổi ${svc.resourceLabel(cur)} sang ${svc.resourceLabel(target)}: ${d.reason}${newStatus === 'pending' ? ' (chờ duyệt lại)' : ''}`);
    });
    const label = `${svc.resourceLabel(cur)} sang ${svc.resourceLabel(target)}`;
    notify.send([b.requester_id, b.created_by, cur && cur.driver_id, target.driver_id, ...svc.participantIds(b.id)].filter(Boolean), {
      type: 'booking.updated', title: `Đổi tài nguyên lượt đặt: ${b.title}`.slice(0, 300), body: `${label}. Lý do: ${d.reason}`, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id,
    });
    if (newStatus === 'pending') notify.send(svc.approverIds(target), { type: 'booking.pending', title: `${req.user.full_name} đổi sang ${svc.resourceLabel(target)}: ${b.title}`.slice(0, 300), body: fmtBooking(b), link: `/booking/${b.id}`, entity: 'booking', entityId: b.id, actorId: req.user.id });
    audit.log(req, 'booking.change_resource', 'booking', b.id, `Đổi tài nguyên: ${label}`, { reason: d.reason });
    res.json({ ok: true, status: newStatus });
  }));

  // ---------------------------------------------------------------- Nhận (check-in)
  r.post('/bookings/:id/pickup', ah(async (req, res) => {
    const b = load(req);
    const resource = svc.getResource(b.resource_kind, b.resource_id);
    const isApprover = svc.isApproverOf(req.user, resource);
    const isOwner = [b.requester_id, b.created_by].includes(req.user.id);
    const isDriver = resource && resource.driver_id === req.user.id;
    if (!isOwner && !isDriver && !isApprover && !svc.participantIds(b.id).includes(req.user.id)) throw forbidden('Chỉ người sử dụng, lái xe hoặc người quản lý tài nguyên ghi nhận nhận');
    if (b.status !== 'approved') throw badRequest('Chỉ nhận tài nguyên với lượt đặt đã duyệt');
    if (b.picked_up_at) throw badRequest('Đã ghi nhận nhận trước đó');
    if (b.start_at > now(new Date(Date.now() + 2 * 3600000))) throw badRequest('Chỉ nhận tài nguyên trong vòng 02 giờ trước giờ sử dụng');
    const d = validate(req.body, { km_start: { type: 'int', min: 0, max: 9999999, label: 'Số km khi nhận' }, fuel_start_pct: { type: 'int', min: 0, max: 100, label: 'Mức nhiên liệu khi nhận (%)' },
      note: { type: 'string', max: 2000 }, at: { type: 'datetime', label: 'Thời gian nhận' } });
    if (b.resource_kind === 'vehicle' && (d.km_start === undefined || d.km_start === null)) throw badRequest('Cần nhập số km đồng hồ khi nhận xe');
    const t = T();
    db.update('bk_bookings', b.id, { picked_up_at: d.at || t, picked_up_by: req.user.id, pickup_note: d.note || null, km_start: b.resource_kind === 'vehicle' ? d.km_start : b.km_start,
      fuel_start_pct: b.resource_kind === 'vehicle' ? (d.fuel_start_pct ?? null) : null, updated_at: t });
    svc.hist(b.id, req.user.id, 'pickup', `nhận ${KINDS[b.resource_kind].toLowerCase()}${b.resource_kind === 'vehicle' ? `, km ${d.km_start}${d.fuel_start_pct !== undefined && d.fuel_start_pct !== null ? `, nhiên liệu ${d.fuel_start_pct}%` : ''}` : ''}${d.note ? `: ${d.note}` : ''}`);
    const warn = b.resource_kind === 'vehicle' && resource && resource.odometer && d.km_start < resource.odometer ? `Số km nhận (${d.km_start}) nhỏ hơn số km đã ghi của xe (${resource.odometer})` : null;
    audit.log(req, 'booking.pickup', 'booking', b.id, `Nhận tài nguyên: ${b.title}`, d);
    res.json({ ok: true, warning: warn });
  }));
}

/**
 * Bàn giao (lượt chờ duyệt): tài nguyên do người A được giao duyệt riêng (manager_id) chuyển sang B,
 * kèm toàn bộ lượt đặt đang chờ duyệt của các tài nguyên đó. dryRun: chỉ đếm.
 */
async function handover(ctx, { from, to, dryRun = false, actor = null } = {}) {
  const { db } = ctx;
  const fromId = Number(from); const toId = Number(to);
  const res = db.all('SELECT id, kind, name FROM bk_resources WHERE deleted_at IS NULL AND manager_id = ?', fromId);
  const ids = res.map((x) => x.id);
  const pending = ids.length ? db.value(`SELECT COUNT(*) FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'pending' AND b.resource_kind <> 'room'
                                         AND b.resource_id IN (${ids.map(() => '?').join(',')}) AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = b.resource_id AND x.kind = b.resource_kind)`, ...ids) : 0;
  const label = `Đặt lịch tài nguyên: ${res.length} tài nguyên do người này duyệt, ${pending} lượt đặt chờ duyệt`;
  const count = res.length + pending;
  if (dryRun || !res.length || !toId || toId === fromId) return { label, count };
  const t = now();
  db.tx(() => { for (const x of res) db.update('bk_resources', x.id, { manager_id: toId, updated_at: t }); });
  if (ctx.notify) ctx.notify.send([toId], { type: 'booking.pending', title: `Bạn nhận bàn giao duyệt ${res.length} tài nguyên (${pending} lượt chờ duyệt)`, link: '/booking/list?scope=approve', actorId: actor && actor.id ? actor.id : null });
  return { label, count };
}

module.exports = { MIGRATION_SQL, extendService, buildBookingExtRoutes, handover, occurrences, repeatText };
