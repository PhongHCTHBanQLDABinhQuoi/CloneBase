'use strict';
/**
 * CUỘC HỌP LẶP LẠI (chuỗi họp định kỳ) của module Lịch họp:
 *  - Quy tắc lặp: hằng ngày (chỉ ngày làm việc — ctx.calendar.isWorkingDay), hằng tuần (chọn các thứ, N tuần một lần),
 *    hằng tháng (ngày cố định hoặc thứ … của tuần thứ N / tuần cuối); kết thúc: đến ngày / sau N lần / không kết thúc.
 *  - Sinh sẵn các lần họp trong N ngày tới (mặc định 56 ngày = 8 tuần), tác vụ hằng ngày bổ sung dần.
 *    Không sinh trùng: khóa duy nhất (series_id, series_date); lần đã hủy/xóa giữ series_date nên không bị sinh lại.
 *    Lần bị gỡ do hệ thống (tạm dừng, đổi quy tắc, ngày lễ mới) được xóa mềm và bỏ series_date để có thể sinh lại.
 *  - Mỗi lần là một cuộc họp bình thường (điểm danh, biên bản, kết luận riêng) có series_id.
 *  - Trùng phòng: lần bị trùng vẫn được tạo nhưng "Chưa bố trí phòng", ghi vào mt_series_issues và báo cáo
 *    (không chặn cả chuỗi); tác vụ hằng ngày tự bố trí lại phòng khi phòng trống.
 *  - Sửa "lần này và các lần sau" (cập nhật mẫu của chuỗi + các lần chưa diễn ra), tạm dừng / tiếp tục, kết thúc từ một ngày.
 *  - Lịch họp cố định hằng tuần của cơ quan (Chào cờ, Họp cơ quan, Họp cán bộ quản lý) — tạo không trùng theo tên chuỗi.
 */
const { validate, badRequest, forbidden, notFound, toInt, ah, now, today, unaccent } = require('../../core/http');
const PC = require('../../core/phan-cong');
const { KINDS, PERM, NO_ROOM, uniq } = require('./service');
const { mSchema } = require('./routes');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtDM = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '');
const fmtDT = (s) => (s ? `${s.slice(11, 16)} ${fmtD(s)}` : '');
const isoDow = (d) => d.getDay() || 7;
const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - isoDow(x) + 1); return x; };
const weeksBetween = (a, b) => Math.round((mondayOf(b) - mondayOf(a)) / (7 * 86400000));
const monthsBetween = (a, b) => (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
const daysInMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
const jarr = (v) => {
  if (Array.isArray(v)) return v;
  if (v === null || v === undefined || v === '') return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (_) { return []; }
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const WD_ISO = { 1: 'Thứ Hai', 2: 'Thứ Ba', 3: 'Thứ Tư', 4: 'Thứ Năm', 5: 'Thứ Sáu', 6: 'Thứ Bảy', 7: 'Chủ nhật' };
const FREQ = { daily: 'Hằng ngày (ngày làm việc)', weekly: 'Hằng tuần', monthly: 'Hằng tháng' };
const SERIES_STATUS = { active: 'Đang áp dụng', paused: 'Tạm dừng', ended: 'Đã kết thúc' };
/** Mời theo vai trò (danh sách tính lại mỗi lần sinh lịch → tự cập nhật theo nhân sự). */
const SERIES_ROLES = { director: 'Ban Giám đốc', manager: 'Trưởng/Phó phòng, tổ trưởng', hr: 'Tổ chức – Nhân sự', clerk: 'Văn thư' };
const HORIZON_DAYS = 56; // 8 tuần

const TEMPLATE_KEYS = ['title', 'kind', 'start_time', 'end_time', 'room_id', 'location', 'chair_id', 'chair_text', 'secretary_id', 'department_id',
  'guests', 'agenda', 'participants_text', 'in_week_schedule', 'all_staff'];
const MEMBER_KEYS = ['member_ids', 'member_dept_ids', 'member_roles', 'all_staff', 'chair_id', 'secretary_id'];
const RULE_KEYS = ['freq', 'interval_n', 'weekdays', 'monthly_mode', 'month_day', 'nth', 'nth_weekday', 'start_date', 'end_mode', 'until_date', 'count_limit', 'skip_holidays'];
const JSON_KEYS = ['weekdays', 'member_ids', 'member_dept_ids', 'member_roles'];

/** Lịch họp cố định hằng tuần của cơ quan (khảo sát Base Meeting — thư ký Lê Phương Trâm tạo lặp lại). */
const FIXED_WEEKLY = [
  { title: 'Chào cờ đầu tuần', kind: 'flag_ceremony', start_time: '07:15', end_time: '07:30', all_staff: 1, location: 'Trụ sở Ban QLDA',
    agenda: 'Lễ chào cờ đầu tuần.' },
  { title: 'Họp cơ quan đầu tuần', kind: 'weekly_briefing', start_time: '07:30', end_time: '09:00', all_staff: 1, location: 'Trụ sở Ban QLDA',
    agenda: 'Đánh giá kết quả công tác tuần trước; triển khai nhiệm vụ trọng tâm trong tuần.' },
  { title: 'Họp cán bộ quản lý', kind: 'weekly_briefing', start_time: '09:00', end_time: '10:30', member_roles: ['director', 'manager'], room: 'Phòng họp lớn',
    participants_text: 'Ban Giám đốc; Trưởng phòng, Tổ trưởng (phụ trách) các phòng, tổ',
    agenda: 'Ban Giám đốc họp với cán bộ quản lý: tiến độ công việc, dự án; các vướng mắc cần chỉ đạo.' },
];

/**
 * Các ngày (YYYY-MM-DD) theo quy tắc của chuỗi, từ start_date đến hết `to`
 * (đã áp dụng điều kiện kết thúc "đến ngày"/"sau N lần" và bỏ ngày nghỉ).
 * Ngày nghỉ: hằng ngày → chỉ ngày làm việc; hằng tuần / thứ N trong tháng → bỏ ngày lễ (nếu chọn);
 * ngày cố định trong tháng → bỏ ngày không làm việc (T7, CN, lễ) nếu chọn.
 */
function ruleDates(s, to, { calendar, hs }) {
  const out = [];
  if (!s || !s.start_date || !to) return out;
  const start = parseD(s.start_date);
  let end = parseD(to);
  if (s.end_mode === 'until' && s.until_date) { const u = parseD(s.until_date); if (u < end) end = u; }
  const limit = s.end_mode === 'count' ? Math.max(0, Number(s.count_limit) || 0) : Infinity;
  const interval = Math.max(1, Number(s.interval_n) || 1);
  const wds = jarr(s.weekdays).map(Number);
  const skip = !!Number(s.skip_holidays);
  const d = new Date(start);
  let guard = 0;
  while (d <= end && out.length < limit && guard++ < 40000) {
    const ds = ymd(d);
    const dow = isoDow(d);
    let ok = false;
    if (s.freq === 'daily') ok = calendar.isWorkingDay(ds, hs);
    else if (s.freq === 'weekly') ok = wds.includes(dow) && weeksBetween(start, d) % interval === 0 && !(skip && hs.has(ds));
    else if (s.freq === 'monthly' && monthsBetween(start, d) % interval === 0) {
      const dim = daysInMonth(d);
      if (s.monthly_mode === 'nth') {
        const n = Number(s.nth);
        ok = dow === Number(s.nth_weekday) && (n > 0 ? Math.ceil(d.getDate() / 7) === n : d.getDate() + 7 > dim) && !(skip && hs.has(ds));
      } else {
        ok = d.getDate() === Math.min(Number(s.month_day) || 1, dim) && !(skip && !calendar.isWorkingDay(ds, hs));
      }
    }
    if (ok) out.push(ds);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Mô tả quy tắc lặp bằng tiếng Việt, VD "Thứ Hai hằng tuần, 07:15–07:30". */
function ruleText(s, { withTime = true, withEnd = true } = {}) {
  if (!s) return '';
  const n = Math.max(1, Number(s.interval_n) || 1);
  let t = '';
  if (s.freq === 'daily') t = 'Hằng ngày làm việc';
  else if (s.freq === 'weekly') {
    const days = jarr(s.weekdays).map(Number).sort((a, b) => a - b).map((x) => WD_ISO[x]).filter(Boolean).join(', ');
    t = `${days || '—'} ${n > 1 ? `(${n} tuần một lần)` : 'hằng tuần'}`;
  } else if (s.freq === 'monthly') {
    const every = n > 1 ? `(${n} tháng một lần)` : 'hằng tháng';
    t = s.monthly_mode === 'nth'
      ? `${WD_ISO[s.nth_weekday] || ''} ${Number(s.nth) > 0 ? `tuần thứ ${s.nth}` : 'tuần cuối'} ${every}`
      : `Ngày ${s.month_day} ${every}`;
  }
  if (withTime && s.start_time) t += `, ${s.start_time}–${s.end_time}`;
  if (withEnd) {
    if (s.end_mode === 'until' && s.until_date) t += `, đến ${fmtD(s.until_date)}`;
    else if (s.end_mode === 'count' && s.count_limit) t += `, ${s.count_limit} lần`;
  }
  if (Number(s.skip_holidays) && s.freq !== 'daily') t += ' (bỏ qua ngày lễ)';
  return t;
}

function makeSeriesService(ctx, svc) {
  const { db, rbac, calendar, notify, audit, settings } = ctx;
  const horizonDays = () => Math.max(7, Math.min(366, Number(settings.get('meetings.series_horizon_days', HORIZON_DAYS)) || HORIZON_DAYS));
  const get = (id) => (id ? db.get('SELECT * FROM mt_series WHERE id = ? AND deleted_at IS NULL', id) : null);
  const canManage = (user, s) => !!s && !!user && (rbac.isAdmin(user) || [s.created_by, s.chair_id, s.secretary_id].includes(user.id));
  const canFixed = (user) => rbac.isAdmin(user) || rbac.can(user, PERM.fixed);

  function visibleWhere(user, a = 's') {
    if (rbac.can(user, PERM.viewAll)) return { where: '1=1', params: [] };
    const u = user.id;
    return {
      where: `(${a}.in_week_schedule = 1 OR ${a}.created_by = ? OR ${a}.chair_id = ? OR ${a}.secretary_id = ?
              OR EXISTS (SELECT 1 FROM mt_meetings m2 JOIN mt_members x2 ON x2.meeting_id = m2.id WHERE m2.series_id = ${a}.id AND x2.user_id = ?))`,
      params: [u, u, u, u],
    };
  }
  function canView(user, s) {
    if (!s || !user) return false;
    if (rbac.can(user, PERM.viewAll) || s.in_week_schedule || [s.created_by, s.chair_id, s.secretary_id].includes(user.id)) return true;
    return !!db.get('SELECT 1 FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id WHERE m.series_id = ? AND x.user_id = ? LIMIT 1', s.id, user.id);
  }

  function activeIds(ids) {
    const a = uniq(ids);
    if (!a.length) return [];
    return db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (${a.map(() => '?').join(',')})`, ...a).map((r) => r.id);
  }
  /** Thành phần của chuỗi: chọn riêng + cả phòng + theo vai trò + toàn cơ quan + chủ trì, thư ký (chỉ người đang làm việc). */
  function members(s) {
    const ids = [...jarr(s.member_ids)];
    if (Number(s.all_staff)) ids.push(...svc.allStaff());
    ids.push(...svc.deptMembers(jarr(s.member_dept_ids)));
    for (const role of jarr(s.member_roles)) if (SERIES_ROLES[role]) ids.push(...rbac.usersWithRole(role));
    return activeIds([...ids, s.chair_id, s.secretary_id]);
  }
  const memberRole = (s, uid) => (uid === s.chair_id ? 'chair' : uid === s.secretary_id ? 'secretary' : 'member');
  const placeName = (s) => (s.room_id ? (svc.getRoom(s.room_id) || {}).name || '' : (s.location || ''));
  const notifyS = (s, ids, title, body, actorId) => notify.send(ids, {
    type: 'meeting', title: `${title}: ${s.title}`.slice(0, 300), body: body || null, link: `/meetings/series/${s.id}`,
    entity: 'meeting_series', entityId: s.id, actorId,
  });

  function serialize(o) {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) continue;
      out[k] = JSON_KEYS.includes(k) ? JSON.stringify(jarr(v)) : v;
    }
    return out;
  }

  // ------------------------------------------------------------ Phòng họp & trùng phòng từng lần
  /** Chọn phòng cho một lần họp: { room_id, location, issue } — trùng phòng thì "Chưa bố trí phòng" + issue. */
  function placeFor(s, start, end, excludeId = 0) {
    if (!s.room_id) return { room_id: null, location: s.location || null, issue: null };
    const room = svc.getRoom(s.room_id);
    if (!room || !room.active) {
      const why = room ? `Phòng “${room.name}” đang ngừng sử dụng` : 'Phòng họp của chuỗi đã bị xóa';
      return { room_id: null, location: `${NO_ROOM} (${why.toLowerCase()})`, issue: { kind: 'room_inactive', detail: why, room_name: room ? room.name : '' } };
    }
    const rc = svc.roomConflict(room.id, start, end, excludeId);
    if (!rc) return { room_id: room.id, location: s.location || null, issue: null };
    return {
      room_id: null, location: `${NO_ROOM} – ${room.name} đã có lịch`,
      issue: { kind: 'room_conflict', detail: `Phòng “${room.name}” đã có lịch ${rc.start_at.slice(11, 16)}–${rc.end_at.slice(11, 16)}`, room_name: room.name, conflict: rc },
    };
  }
  function addIssue(s, mid, date, issue, start, end) {
    db.run(`INSERT INTO mt_series_issues (series_id, meeting_id, date, kind, detail, conflict_meeting_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      s.id, mid, date, issue.kind, issue.detail, issue.conflict ? issue.conflict.id : null, now());
    return {
      series_id: s.id, meeting_id: mid, date, start_at: start, end_at: end, kind: issue.kind, detail: issue.detail, room_name: issue.room_name,
      conflict_meeting_id: issue.conflict ? issue.conflict.id : null, conflict_title: issue.conflict ? issue.conflict.title : null,
      conflict_start: issue.conflict ? issue.conflict.start_at : null, conflict_end: issue.conflict ? issue.conflict.end_at : null,
    };
  }
  function resolveIssues(mid, note) {
    return db.run('UPDATE mt_series_issues SET resolved_at = ?, resolved_note = ? WHERE meeting_id = ? AND resolved_at IS NULL', now(), note || null, mid).changes;
  }
  const openIssue = (mid) => db.get('SELECT * FROM mt_series_issues WHERE meeting_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1', mid);

  // ------------------------------------------------------------ Lần họp
  /** Đồng bộ thành viên của một lần họp theo chuỗi; thành viên mới mặc định "Tham dự" (họp định kỳ — ai vắng thì báo từng lần). */
  function syncOccMembers(mid, s, want) {
    const existing = new Map(db.all('SELECT user_id, role, attendance FROM mt_members WHERE meeting_id = ?', mid).map((x) => [x.user_id, x]));
    const set = new Set(want);
    const added = []; const removed = [];
    for (const [uid, row] of existing) {
      if (!set.has(uid) && !row.attendance) { db.run('DELETE FROM mt_members WHERE meeting_id = ? AND user_id = ?', mid, uid); removed.push(uid); }
    }
    for (const uid of set) {
      const role = memberRole(s, uid);
      if (existing.has(uid)) { if (existing.get(uid).role !== role) db.run('UPDATE mt_members SET role = ? WHERE meeting_id = ? AND user_id = ?', role, mid, uid); } else {
        db.run(`INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, ?, 'accept')`, mid, uid, role);
        added.push(uid);
      }
    }
    return { added, removed };
  }

  function createOccurrence(s, date, memberIds, actorId) {
    const start = `${date} ${s.start_time}:00`;
    const end = `${date} ${s.end_time}:00`;
    // Cuộc họp đơn lẻ cùng tên, cùng giờ đã tạo tay trước đây → gắn vào chuỗi thay vì tạo bản trùng
    const same = db.get(`SELECT id FROM mt_meetings WHERE series_id IS NULL AND deleted_at IS NULL AND status = 'scheduled' AND title = ? AND start_at = ? LIMIT 1`, s.title, start);
    if (same) {
      db.run('UPDATE mt_meetings SET series_id = ?, series_date = ?, series_detached = 1, updated_at = ? WHERE id = ?', s.id, date, now(), same.id);
      svc.hist(same.id, actorId, 'series', `gắn vào cuộc họp lặp lại “${s.title}”`);
      return { id: same.id, adopted: true, conflict: null };
    }
    const place = placeFor(s, start, end);
    const t = now();
    const mid = db.insert('mt_meetings', {
      title: s.title, kind: s.kind, start_at: start, end_at: end, room_id: place.room_id, location: place.location,
      chair_id: s.chair_id || null, chair_text: s.chair_text || null, secretary_id: s.secretary_id || null, department_id: s.department_id || null,
      guests: s.guests || null, agenda: s.agenda || null, participants_text: s.participants_text || null,
      in_week_schedule: s.in_week_schedule ? 1 : 0, all_staff: s.all_staff ? 1 : 0, status: 'scheduled',
      series_id: s.id, series_date: date, series_detached: 0, created_by: s.created_by, created_at: t, updated_at: t,
    });
    syncOccMembers(mid, s, memberIds);
    svc.hist(mid, actorId || null, 'create', `tạo tự động từ cuộc họp lặp lại (${ruleText(s, { withEnd: false })})`);
    let conflict = null;
    if (place.issue) {
      conflict = addIssue(s, mid, date, place.issue, start, end);
      svc.hist(mid, actorId || null, 'series', `${place.issue.detail} → lần họp này chưa bố trí phòng`);
    }
    return { id: mid, adopted: false, conflict };
  }

  /** Gỡ một lần họp chưa diễn ra do hệ thống (tạm dừng, đổi quy tắc, ngày lễ): xóa mềm + bỏ series_date để có thể sinh lại. */
  function removeOccurrence(o, reason, actorId) {
    const t = now();
    db.run('UPDATE mt_meetings SET deleted_at = ?, series_date = NULL, updated_at = ? WHERE id = ?', t, t, o.id);
    resolveIssues(o.id, 'gỡ khỏi lịch');
    svc.hist(o.id, actorId || null, 'delete', `gỡ khỏi lịch: ${reason}`);
  }

  const futureOcc = (sid, fromDate, { includeDetached = true } = {}) => db.all(`SELECT * FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL
      AND m.status = 'scheduled' AND m.start_at > ? AND COALESCE(m.series_date, substr(m.start_at, 1, 10)) >= ? ${includeDetached ? '' : 'AND m.series_detached = 0'}
      AND NOT EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance IS NOT NULL) ORDER BY m.start_at`, sid, now(), fromDate || today());

  /**
   * Sinh các lần họp còn thiếu của chuỗi trong khoảng [max(hôm nay, ngày bắt đầu, from), hôm nay + horizon].
   * Không sinh trùng: bỏ qua ngày đã có (kể cả lần đã hủy/xóa); bỏ qua lần đã qua giờ kết thúc.
   */
  function generate(s, { actorId = null, from = null, hs = null } = {}) {
    const res = { created: [], conflicts: [] };
    if (!s || s.deleted_at || s.status !== 'active') return res;
    hs = hs || calendar.holidaySet();
    const td = today();
    const n = now();
    const lo = [td, s.start_date, from].filter(Boolean).sort().pop();
    const to = addDays(td, horizonDays());
    const dates = ruleDates(s, to, { calendar, hs }).filter((d) => d >= lo);
    if (!dates.length) return res;
    const existing = new Set(db.all('SELECT series_date FROM mt_meetings WHERE series_id = ? AND series_date IS NOT NULL', s.id).map((r) => r.series_date));
    let memberIds = null;
    db.tx(() => {
      for (const d of dates) {
        if (existing.has(d)) continue;
        if (`${d} ${s.end_time}:00` <= n) continue;
        if (!memberIds) memberIds = members(s);
        const r = createOccurrence(s, d, memberIds, actorId);
        existing.add(d);
        res.created.push({ id: r.id, date: d, adopted: r.adopted });
        if (r.conflict) res.conflicts.push(r.conflict);
      }
      if (res.created.length) db.run('UPDATE mt_series SET generated_until = ? WHERE id = ? AND (generated_until IS NULL OR generated_until < ?)', dates[dates.length - 1], s.id, dates[dates.length - 1]);
    });
    return res;
  }

  /** Chuỗi đã hết lịch theo điều kiện kết thúc? */
  function isFinished(s, hs) {
    const td = today();
    if (s.end_mode === 'until' && s.until_date && s.until_date < td) return true;
    if (s.end_mode === 'count') {
      const ds = ruleDates(s, addDays(td, horizonDays()), { calendar, hs });
      return ds.length >= Number(s.count_limit) && (!ds.length || ds[ds.length - 1] < td);
    }
    return false;
  }

  /** Lần họp bị "Chưa bố trí phòng" do trùng → phòng đã trống thì tự bố trí lại. */
  function healIssues(s) {
    if (!s.room_id) return [];
    const rows = db.all(`SELECT m.* FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id
                         WHERE i.series_id = ? AND i.resolved_at IS NULL AND m.deleted_at IS NULL AND m.status = 'scheduled'
                           AND m.series_detached = 0 AND m.room_id IS NULL AND m.start_at > ? GROUP BY m.id`, s.id, now());
    const healed = [];
    for (const m of rows) {
      const place = placeFor(s, m.start_at, m.end_at, m.id);
      if (place.issue) continue;
      db.update('mt_meetings', m.id, { room_id: place.room_id, location: place.location, updated_at: now() });
      resolveIssues(m.id, 'phòng đã trống — tự động bố trí lại');
      svc.hist(m.id, null, 'series', `phòng “${placeName(s)}” đã trống — tự động bố trí lại phòng họp`);
      healed.push(m);
    }
    return healed;
  }

  /**
   * TÁC VỤ HẰNG NGÀY: với mọi chuỗi đang áp dụng —
   * gỡ lần chưa diễn ra không còn khớp quy tắc (VD ngày lễ mới khai báo), tự bố trí lại phòng khi đã trống,
   * bổ sung các lần còn thiếu trong 8 tuần tới, đánh dấu kết thúc khi hết lịch.
   */
  function generateAll({ actorId = null } = {}) {
    const hs = calendar.holidaySet();
    const stats = { series: 0, created: 0, removed: 0, healed: 0, ended: 0, conflicts: [], errors: [] };
    for (const s of db.all(`SELECT * FROM mt_series WHERE deleted_at IS NULL AND status = 'active' ORDER BY id`)) {
      try {
        stats.series++;
        const removed = [];
        db.tx(() => {
          const valid = new Set(ruleDates(s, addDays(today(), horizonDays() + 400), { calendar, hs }));
          for (const o of futureOcc(s.id, today(), { includeDetached: false })) {
            if (o.series_date && !valid.has(o.series_date)) {
              removeOccurrence(o, hs.has(o.series_date) ? 'trùng ngày nghỉ lễ' : 'không còn khớp quy tắc lặp lại', actorId);
              removed.push({ o, members: svc.memberIds(o.id) });
            }
          }
        });
        for (const { o, members: ids } of removed) {
          notify.send(ids, {
            type: 'meeting', title: `Không họp ngày ${fmtD(o.start_at)}: ${o.title}`.slice(0, 300),
            body: hs.has(o.series_date || o.start_at.slice(0, 10)) ? 'Trùng ngày nghỉ lễ' : 'Lịch lặp lại đã thay đổi', link: `/meetings/series/${s.id}`, entity: 'meeting_series', entityId: s.id,
          });
        }
        stats.removed += removed.length;
        const healed = db.tx(() => healIssues(s));
        stats.healed += healed.length;
        for (const m of healed) {
          notify.send(svc.memberIds(m.id), {
            type: 'meeting', title: `Đã bố trí phòng ${placeName(s)}: ${m.title}`.slice(0, 300), body: fmtDT(m.start_at), link: `/meetings/${m.id}`, entity: 'meeting', entityId: m.id,
          });
        }
        const g = generate(s, { actorId, hs });
        stats.created += g.created.length;
        stats.conflicts.push(...g.conflicts);
        if (g.conflicts.length) {
          notifyS(s, [s.created_by, s.secretary_id], 'Lịch họp lặp lại bị trùng phòng',
            g.conflicts.map((c) => `${fmtDM(c.date)}: ${c.detail}`).join('; '), null);
        }
        if (isFinished(s, hs)) {
          db.update('mt_series', s.id, { status: 'ended', ended_at: now(), end_reason: 'Hết lịch theo quy tắc lặp lại', updated_at: now() });
          stats.ended++;
        }
      } catch (e) {
        console.error(`[meetings] Lỗi sinh lịch họp lặp lại #${s.id}:`, e.message);
        stats.errors.push({ series_id: s.id, error: e.message });
      }
    }
    return stats;
  }

  // ------------------------------------------------------------ Chuẩn hóa dữ liệu chuỗi
  /** Kiểm tra & chuẩn hóa một chuỗi đầy đủ (mẫu + quy tắc). Ném lỗi 400 khi không hợp lệ. */
  function normalize(x, user, { roomChanged = true } = {}) {
    if (!x.title) throw badRequest('Tiêu đề là bắt buộc');
    if (!KINDS[x.kind]) x.kind = 'topic';
    if (!HHMM.test(x.start_time || '') || !HHMM.test(x.end_time || '')) throw badRequest('Cần nhập giờ bắt đầu và giờ kết thúc');
    if (x.end_time <= x.start_time) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu (mỗi lần họp diễn ra trong một ngày)');
    if (!x.start_date || !/^\d{4}-\d{2}-\d{2}$/.test(x.start_date)) throw badRequest('Cần chọn ngày bắt đầu lặp lại');
    x.interval_n = Math.max(1, Math.min(12, Number(x.interval_n) || 1));
    const sd = parseD(x.start_date);
    if (x.freq === 'daily') {
      Object.assign(x, { interval_n: 1, weekdays: [], monthly_mode: null, month_day: null, nth: null, nth_weekday: null });
    } else if (x.freq === 'weekly') {
      x.weekdays = uniq(jarr(x.weekdays)).filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
      if (!x.weekdays.length) throw badRequest('Chọn ít nhất một thứ trong tuần');
      Object.assign(x, { monthly_mode: null, month_day: null, nth: null, nth_weekday: null });
    } else if (x.freq === 'monthly') {
      x.weekdays = [];
      x.monthly_mode = x.monthly_mode === 'nth' ? 'nth' : 'day';
      if (x.monthly_mode === 'day') {
        x.month_day = Number(x.month_day) || sd.getDate();
        if (x.month_day < 1 || x.month_day > 31) throw badRequest('Ngày trong tháng phải từ 1 đến 31');
        Object.assign(x, { nth: null, nth_weekday: null });
      } else {
        x.nth = Number(x.nth) || Math.ceil(sd.getDate() / 7);
        if (x.nth > 5 || x.nth < -1 || x.nth === 0) throw badRequest('Tuần thứ không hợp lệ');
        x.nth_weekday = Number(x.nth_weekday) || isoDow(sd);
        if (x.nth_weekday < 1 || x.nth_weekday > 7) throw badRequest('Thứ trong tuần không hợp lệ');
        x.month_day = null;
      }
    } else throw badRequest('Chọn kiểu lặp lại: hằng ngày, hằng tuần hoặc hằng tháng');
    x.end_mode = ['until', 'count'].includes(x.end_mode) ? x.end_mode : 'never';
    if (x.end_mode === 'until') {
      if (!x.until_date) throw badRequest('Chọn ngày kết thúc lặp lại');
      if (x.until_date < x.start_date) throw badRequest('Ngày kết thúc lặp lại phải sau ngày bắt đầu');
      x.count_limit = null;
    } else if (x.end_mode === 'count') {
      x.count_limit = Number(x.count_limit) || 0;
      if (x.count_limit < 1 || x.count_limit > 1000) throw badRequest('Số lần họp phải từ 1 đến 1000');
      x.until_date = null;
    } else { x.until_date = null; x.count_limit = null; }
    x.skip_holidays = x.skip_holidays === 0 || x.skip_holidays === false ? 0 : 1;
    x.in_week_schedule = Number(x.in_week_schedule) ? 1 : 0;
    x.all_staff = Number(x.all_staff) ? 1 : 0;
    if (x.room_id && roomChanged) {
      const room = svc.getRoom(x.room_id);
      if (!room) throw badRequest('Phòng họp không tồn tại');
      if (!room.active) throw badRequest(`Phòng “${room.name}” đang ngừng sử dụng`);
    }
    if (!x.room_id) x.room_id = null;
    if (!x.room_id && !x.location) throw badRequest('Cần chọn phòng họp hoặc nhập địa điểm');
    x.member_ids = uniq(jarr(x.member_ids));
    x.member_dept_ids = uniq(jarr(x.member_dept_ids));
    x.member_roles = [...new Set(jarr(x.member_roles).map(String))].filter((r) => SERIES_ROLES[r]);
    if (!x.chair_id && !x.chair_text) x.chair_id = user ? user.id : null;
    if (!members(x).length) throw badRequest('Cần chọn thành phần tham dự');
    return x;
  }
  const seriesObj = (s) => { const o = { ...s }; for (const k of JSON_KEYS) o[k] = jarr(s[k]); return o; };

  // ------------------------------------------------------------ Tạo / sửa / tạm dừng / kết thúc
  function create(req, data, { notifyMembers = true, actorId = null } = {}) {
    const t = now();
    const actor = actorId || (req && req.user ? req.user.id : data.created_by);
    const out = db.tx(() => {
      const sid = db.insert('mt_series', serialize({ ...data, status: 'active', created_by: data.created_by || actor, created_at: t, updated_at: t }));
      return { id: sid, ...generate(get(sid), { actorId: actor }) };
    });
    const s = get(out.id);
    const first = db.get(`SELECT id, start_at FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status = 'scheduled' ORDER BY start_at LIMIT 1`, s.id);
    if (notifyMembers) {
      const who = req && req.user ? req.user.full_name : svc.nameOf(actor);
      notifyS(s, members(s), `${who} mời bạn tham dự cuộc họp lặp lại`,
        `${ruleText(s)} tại ${placeName(s)}${first ? ` — lần đầu: ${fmtDT(first.start_at)}` : ''}`, actor);
    }
    if (req) {
      audit.log(req, 'meeting_series.create', 'meeting_series', s.id, `Tạo cuộc họp lặp lại: ${s.title}`,
        { rule: ruleText(s), created: out.created.length, conflicts: out.conflicts.map((c) => c.date) });
    }
    return { id: s.id, created: out.created.length, meeting_ids: out.created.map((c) => c.id), conflicts: out.conflicts, first_meeting_id: first ? first.id : null };
  }

  /**
   * Cập nhật mẫu/quy tắc của chuỗi và áp dụng cho các lần chưa diễn ra từ ngày fromDate
   * (editMeeting: lần đang sửa theo kiểu "lần này và các lần sau" — áp dụng toàn bộ nội dung cho lần này).
   */
  function update(req, s, patch, { fromDate, editMeeting = null, editDate = null } = {}) {
    const actorId = req.user.id;
    const t = now();
    const res = { updated: 0, removed: 0, created: 0, conflicts: [], removed_dates: [], changed: [] };
    const recips = new Set(); const added = new Set(); const dropped = new Set();
    let fresh;
    db.tx(() => {
      const before = get(s.id);
      const row = serialize(patch);
      db.update('mt_series', s.id, { ...row, updated_at: t });
      fresh = get(s.id);
      const changed = Object.keys(row).filter((k) => String(before[k] ?? '') !== String(fresh[k] ?? ''));
      res.changed = changed;
      const tplChanged = changed.filter((k) => TEMPLATE_KEYS.includes(k));
      const memChanged = changed.some((k) => MEMBER_KEYS.includes(k));
      const timeKeys = changed.includes('start_time') || changed.includes('end_time');
      const placeKeys = changed.includes('room_id') || changed.includes('location');
      const hs = calendar.holidaySet();
      const occ = db.all(`SELECT * FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status = 'scheduled'
                          AND ((COALESCE(series_date, substr(start_at, 1, 10)) >= ? AND start_at > ?) OR id = ?) ORDER BY start_at`,
      s.id, fromDate, t, editMeeting ? editMeeting.id : 0);
      const maxDate = occ.reduce((a, o) => (o.series_date && o.series_date > a ? o.series_date : a), addDays(today(), horizonDays()));
      const valid = new Set(ruleDates(fresh, maxDate, { calendar, hs }));
      const want = memChanged ? members(fresh) : null;
      for (const o of occ) {
        const isEdit = !!editMeeting && o.id === editMeeting.id;
        svc.memberIds(o.id).forEach((u) => recips.add(u));
        if (!isEdit && o.series_date && !valid.has(o.series_date)) {
          removeOccurrence(o, 'không còn khớp quy tắc lặp lại sau khi sửa chuỗi', actorId);
          res.removed++; res.removed_dates.push(o.series_date);
          continue;
        }
        const upd = {};
        for (const k of isEdit ? TEMPLATE_KEYS : tplChanged) if (!['start_time', 'end_time', 'room_id', 'location'].includes(k)) upd[k] = fresh[k];
        const date = isEdit && editDate ? editDate : (o.series_date || o.start_at.slice(0, 10));
        let start = o.start_at; let end = o.end_at;
        if (isEdit || timeKeys) { start = `${date} ${fresh.start_time}:00`; end = `${date} ${fresh.end_time}:00`; }
        const timeChanged = start !== o.start_at || end !== o.end_at;
        if (timeChanged) Object.assign(upd, { start_at: start, end_at: end, reminded_at: null });
        if (isEdit || placeKeys || timeChanged) {
          const place = placeFor(fresh, start, end, o.id);
          if (place.room_id !== o.room_id || (place.location || null) !== (o.location || null)) Object.assign(upd, { room_id: place.room_id, location: place.location });
          resolveIssues(o.id, 'cập nhật theo chuỗi');
          if (place.issue) res.conflicts.push(addIssue(fresh, o.id, date, place.issue, start, end));
        }
        if (isEdit) upd.series_detached = 0;
        for (const k of Object.keys(upd)) if (String(upd[k] ?? '') === String(o[k] ?? '')) delete upd[k];
        if (Object.keys(upd).length) db.update('mt_meetings', o.id, { ...upd, updated_at: t });
        let diff = { added: [], removed: [] };
        if (want) {
          diff = syncOccMembers(o.id, fresh, want);
          diff.added.forEach((u) => added.add(u)); diff.removed.forEach((u) => dropped.add(u));
        }
        if (timeChanged) db.run(`UPDATE mt_members SET response = 'pending', responded_at = NULL WHERE meeting_id = ? AND response = 'decline'`, o.id);
        if (Object.keys(upd).length || diff.added.length || diff.removed.length) {
          svc.hist(o.id, actorId, 'update', `cập nhật theo cuộc họp lặp lại (${isEdit ? 'lần này và các lần sau' : `áp dụng từ ${fmtD(fromDate)}`})${timeChanged ? `: thời gian → ${start.slice(11, 16)}–${end.slice(11, 16)}` : ''}`);
          res.updated++;
        }
      }
      const g = generate(fresh, { actorId, from: fromDate, hs });
      res.created = g.created.length;
      res.conflicts.push(...g.conflicts);
      if (fresh.status === 'active' && isFinished(fresh, hs)) db.update('mt_series', s.id, { status: 'ended', ended_at: t, end_reason: 'Hết lịch theo quy tắc lặp lại' });
      fresh = get(s.id);
    });
    if (res.changed.length) {
      const want = members(fresh);
      const place = placeName(fresh);
      notifyS(fresh, uniq([...recips, ...want]).filter((u) => !added.has(u) && !dropped.has(u)), `${req.user.full_name} thay đổi cuộc họp lặp lại`,
        `Áp dụng từ ${fmtD(fromDate)}: ${ruleText(fresh)} tại ${place}${res.removed_dates.length ? `. Không còn họp các ngày: ${res.removed_dates.map(fmtDM).join(', ')}` : ''}`, actorId);
      notifyS(fresh, [...added], `${req.user.full_name} mời bạn tham dự cuộc họp lặp lại`, `${ruleText(fresh)} tại ${place}`, actorId);
      notifyS(fresh, [...dropped], 'Bạn không còn trong thành phần cuộc họp lặp lại', `Từ ngày ${fmtD(fromDate)}`, actorId);
    }
    audit.log(req, 'meeting_series.update', 'meeting_series', s.id, `Sửa cuộc họp lặp lại${editMeeting ? ' (lần này và các lần sau)' : ''}: ${fresh.title}`,
      { from: fromDate, changed: res.changed, updated: res.updated, removed: res.removed_dates, created: res.created, conflicts: res.conflicts.map((c) => c.date) });
    return res;
  }

  /** Sửa "lần này và các lần sau" từ một lần họp (body theo biểu mẫu cuộc họp). */
  function editFollowing(req, m) {
    const s = get(m.series_id);
    if (!s) throw notFound('Không tìm thấy cuộc họp lặp lại');
    if (!canManage(req.user, s)) throw forbidden('Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được sửa các lần sau');
    if (s.status === 'ended') throw badRequest('Cuộc họp lặp lại đã kết thúc — chỉ sửa được riêng lần này');
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    const data = validate(req.body, mSchema, { partial: true });
    const start = data.start_at || m.start_at;
    const end = data.end_at || m.end_at;
    svc.checkTimes(start, end);
    if (start.slice(0, 10) !== end.slice(0, 10)) throw badRequest('Cuộc họp lặp lại phải bắt đầu và kết thúc trong cùng một ngày');
    if (start.slice(0, 10) !== m.start_at.slice(0, 10)) {
      throw badRequest('Khi sửa “lần này và các lần sau” chỉ đổi được giờ họp; muốn đổi thứ/ngày lặp lại, hãy sửa quy tắc ở thẻ “Cuộc họp lặp lại”');
    }
    const patch = {};
    for (const k of TEMPLATE_KEYS) if (data[k] !== undefined) patch[k] = data[k];
    patch.start_time = start.slice(11, 16);
    patch.end_time = end.slice(11, 16);
    // Địa điểm tự ghi khi trùng phòng ("Chưa bố trí phòng…") → giữ phòng họp của chuỗi
    if (!patch.room_id && String(patch.location || '').startsWith(NO_ROOM)) { delete patch.room_id; delete patch.location; }
    if (patch.room_id) patch.location = null;
    if (req.body.member_ids !== undefined) {
      patch.member_ids = uniq(req.body.member_ids); patch.member_dept_ids = uniq(req.body.member_dept_ids); patch.member_roles = [];
    }
    const merged = normalize({ ...seriesObj(s), ...patch }, req.user, { roomChanged: patch.room_id !== undefined && patch.room_id !== s.room_id });
    const fin = {};
    for (const k of Object.keys(patch)) fin[k] = merged[k];
    return update(req, s, fin, { fromDate: m.series_date || m.start_at.slice(0, 10), editMeeting: m, editDate: start.slice(0, 10) });
  }

  function pause(req, s, reason) {
    const removed = []; const recips = new Set();
    db.tx(() => {
      db.update('mt_series', s.id, { status: 'paused', paused_at: now(), paused_by: req.user.id, pause_reason: reason || null, updated_at: now() });
      for (const o of futureOcc(s.id, today())) {
        svc.memberIds(o.id).forEach((u) => recips.add(u));
        removeOccurrence(o, `tạm dừng cuộc họp lặp lại${reason ? ` (${reason})` : ''}`, req.user.id);
        removed.push(o);
      }
    });
    if (removed.length) {
      notifyS(s, [...recips], `${req.user.full_name} TẠM DỪNG cuộc họp lặp lại`,
        `Các lần họp từ ${fmtD(removed[0].start_at)} tạm hoãn (${removed.length} lần)${reason ? ` — Lý do: ${reason}` : ''}`, req.user.id);
    }
    audit.log(req, 'meeting_series.pause', 'meeting_series', s.id, `Tạm dừng cuộc họp lặp lại: ${s.title}`, { reason, removed: removed.map((o) => o.start_at.slice(0, 10)) });
    return { removed: removed.length };
  }

  function resume(req, s) {
    db.update('mt_series', s.id, { status: 'active', paused_at: null, paused_by: null, pause_reason: null, updated_at: now() });
    const fresh = get(s.id);
    const g = generate(fresh, { actorId: req.user.id });
    const next = db.get(`SELECT start_at FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status = 'scheduled' AND end_at >= ? ORDER BY start_at LIMIT 1`, s.id, now());
    notifyS(fresh, members(fresh), `${req.user.full_name} TIẾP TỤC cuộc họp lặp lại`, `${ruleText(fresh)} tại ${placeName(fresh)}${next ? ` — lần kế tiếp: ${fmtDT(next.start_at)}` : ''}`, req.user.id);
    audit.log(req, 'meeting_series.resume', 'meeting_series', s.id, `Tiếp tục cuộc họp lặp lại: ${s.title}`, { created: g.created.length });
    return { created: g.created.length, conflicts: g.conflicts };
  }

  /** Hủy các lần họp (chưa điểm danh) từ ngày fromDate và kết thúc chuỗi. */
  function endFrom(req, s, fromDate, reason) {
    const t = now();
    const cancelled = []; const recips = new Set();
    let status = s.status;
    db.tx(() => {
      const occ = db.all(`SELECT m.* FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled'
                          AND COALESCE(m.series_date, substr(m.start_at, 1, 10)) >= ?
                          AND NOT EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance IS NOT NULL) ORDER BY m.start_at`, s.id, fromDate);
      for (const o of occ) {
        svc.watchers(o.id).forEach((u) => recips.add(u));
        db.update('mt_meetings', o.id, { status: 'cancelled', cancel_reason: reason, cancelled_by: req.user.id, cancelled_at: t, updated_at: t });
        resolveIssues(o.id, 'đã hủy');
        svc.hist(o.id, req.user.id, 'cancel', `hủy (kết thúc cuộc họp lặp lại từ ngày ${fmtD(fromDate)}): ${reason}`);
        cancelled.push(o);
      }
      const upd = { end_mode: 'until', until_date: addDays(fromDate, -1), count_limit: null, end_reason: reason, updated_at: t };
      if (fromDate <= addDays(today(), horizonDays())) { Object.assign(upd, { status: 'ended', ended_at: t, ended_by: req.user.id }); status = 'ended'; }
      db.update('mt_series', s.id, upd);
    });
    notifyS(s, [...recips, ...members(s)], `${req.user.full_name} đã HỦY cuộc họp lặp lại từ ngày ${fmtD(fromDate)}`,
      `${cancelled.length} lần họp bị hủy — Lý do: ${reason}`, req.user.id);
    audit.log(req, 'meeting_series.end', 'meeting_series', s.id, `Kết thúc cuộc họp lặp lại từ ${fmtD(fromDate)}: ${s.title}`,
      { reason, cancelled: cancelled.map((o) => o.start_at.slice(0, 10)) });
    return { cancelled: cancelled.length, cancelled_ids: cancelled.map((o) => o.id), status };
  }

  /**
   * Lịch họp cố định hằng tuần của cơ quan (thứ Hai): Chào cờ 07:15, Họp cơ quan 07:30, Họp cán bộ quản lý 09:00.
   * Người tạo/thư ký: thư ký lịch họp theo bảng phân công ngoài kho (`data/phan-cong.json` →
   * meetings.thu_ky_lich_hop), không có thì tài khoản admin. Chạy nhiều lần không tạo trùng.
   */
  function ensureFixedWeekly(req, { notifyMembers = true } = {}) {
    const userBy = (u) => db.get(`SELECT id FROM users WHERE username = ? AND status = 'active' AND deleted_at IS NULL`, u);
    const thuKy = PC.one(ctx.config.dataDir, 'meetings', 'thu_ky_lich_hop');
    const sec = (thuKy && userBy(thuKy)) || userBy('admin');
    const secId = sec ? sec.id : (req && req.user ? req.user.id : null);
    const directorId = rbac.directorId();
    const hcth = db.get(`SELECT id FROM departments WHERE code = 'HCTH' AND deleted_at IS NULL`);
    const key = (x) => unaccent(x).replace(/\s+/g, ' ').trim();
    const existing = db.all(`SELECT id, title FROM mt_series WHERE deleted_at IS NULL AND status <> 'ended'`);
    const out = { created: [], skipped: [], errors: [] };
    for (const f of FIXED_WEEKLY) {
      const ex = existing.find((x) => key(x.title) === key(f.title));
      if (ex) { out.skipped.push({ id: ex.id, title: f.title }); continue; }
      let roomId = null;
      if (f.room) {
        const room = db.get(`SELECT id FROM mt_rooms WHERE deleted_at IS NULL AND active = 1 ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END, capacity DESC LIMIT 1`, f.room);
        roomId = room ? room.id : null;
      }
      try {
        const data = normalize({
          title: f.title, kind: f.kind, start_time: f.start_time, end_time: f.end_time, room_id: roomId, location: roomId ? null : (f.location || 'Trụ sở Ban QLDA'),
          chair_id: directorId || null, chair_text: directorId ? null : 'Giám đốc Ban', secretary_id: secId, department_id: hcth ? hcth.id : null,
          agenda: f.agenda || null, participants_text: f.participants_text || null, in_week_schedule: 1, all_staff: f.all_staff ? 1 : 0,
          member_ids: [], member_dept_ids: [], member_roles: f.member_roles || [],
          freq: 'weekly', interval_n: 1, weekdays: [1], start_date: today(), end_mode: 'never', skip_holidays: 1, created_by: secId,
        }, req ? req.user : null, { roomChanged: true });
        const r = create(req, data, { notifyMembers, actorId: secId });
        out.created.push({ id: r.id, title: f.title, meetings: r.created, conflicts: r.conflicts });
      } catch (e) {
        console.error(`[meetings] Không tạo được lịch họp cố định “${f.title}”:`, e.message);
        out.errors.push({ title: f.title, error: e.message });
      }
    }
    if (req) audit.log(req, 'meeting_series.fixed', 'meeting_series', null, 'Tạo lịch họp cố định hằng tuần', { created: out.created.map((x) => x.title), skipped: out.skipped.map((x) => x.title) });
    return out;
  }

  return {
    get, canView, canManage, canFixed, visibleWhere, members, ruleText, ruleDates: (s, to, hs) => ruleDates(s, to, { calendar, hs: hs || calendar.holidaySet() }),
    placeFor, resolveIssues, openIssue, generate, generateAll, normalize, seriesObj, create, update, editFollowing, pause, resume, endFrom,
    ensureFixedWeekly, horizonDays, placeName,
  };
}

// =====================================================================================================
// API /api/meetings/series...
// =====================================================================================================
const ruleSchema = {
  freq: { type: 'enum', values: ['daily', 'weekly', 'monthly'], required: true, label: 'Kiểu lặp lại' },
  interval_n: { type: 'int', min: 1, max: 12, label: 'Chu kỳ lặp' },
  weekdays: { type: 'array', of: 'int', label: 'Các thứ trong tuần' },
  monthly_mode: { type: 'enum', values: ['day', 'nth'], label: 'Kiểu lặp hằng tháng' },
  month_day: { type: 'int', min: 1, max: 31, label: 'Ngày trong tháng' },
  nth: { type: 'int', min: -1, max: 5, label: 'Tuần thứ' },
  nth_weekday: { type: 'int', min: 1, max: 7, label: 'Thứ' },
  end_mode: { type: 'enum', values: ['never', 'until', 'count'], label: 'Điều kiện kết thúc' },
  until_date: { type: 'date', label: 'Ngày kết thúc' },
  count_limit: { type: 'int', min: 1, max: 1000, label: 'Số lần họp' },
  skip_holidays: { type: 'bool' },
};
const tplSchema = {};
for (const k of ['title', 'kind', 'room_id', 'location', 'chair_id', 'chair_text', 'secretary_id', 'department_id', 'guests', 'agenda', 'participants_text', 'in_week_schedule', 'all_staff']) tplSchema[k] = mSchema[k];

function buildSeriesRoutes(r, ctx, svc, ss) {
  const { db, audit } = ctx;
  r.param('sid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const loadS = (req) => {
    const s = ss.get(toInt(req.params.sid));
    if (!s) throw notFound('Không tìm thấy cuộc họp lặp lại');
    if (!ss.canView(req.user, s)) throw forbidden('Bạn không có quyền xem cuộc họp lặp lại này');
    return s;
  };
  const needManage = (req, s) => { if (!ss.canManage(req.user, s)) throw forbidden('Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được thực hiện'); };
  /** Ẩn tiêu đề cuộc họp gây trùng nếu người xem không có quyền xem cuộc họp đó. */
  const shapeConflicts = (req, list) => (list || []).map((c) => ({
    ...c, conflict_title: c.conflict_meeting_id && svc.canView(req.user, svc.get(c.conflict_meeting_id)) ? c.conflict_title : (c.conflict_meeting_id ? 'Đã có lịch' : null),
  }));

  /** Đọc dữ liệu chuỗi từ biểu mẫu: mẫu cuộc họp + quy tắc; giờ lấy từ start_at/end_at (biểu mẫu) hoặc start_time/end_time. */
  function readBody(body, { partial = false } = {}) {
    body = body || {};
    const out = { ...validate(body, tplSchema, { partial }), ...validate(body, ruleSchema, { partial }) };
    if (body.start_at !== undefined || body.end_at !== undefined) {
      const v = validate(body, { start_at: mSchema.start_at, end_at: mSchema.end_at });
      svc.checkTimes(v.start_at, v.end_at);
      if (v.start_at.slice(0, 10) !== v.end_at.slice(0, 10)) throw badRequest('Cuộc họp lặp lại phải bắt đầu và kết thúc trong cùng một ngày');
      out.start_date = v.start_at.slice(0, 10);
      out.start_time = v.start_at.slice(11, 16);
      out.end_time = v.end_at.slice(11, 16);
    } else {
      const v = validate(body, {
        start_date: { type: 'date', required: !partial, label: 'Ngày bắt đầu' },
        start_time: { type: 'string', required: !partial, pattern: HHMM, label: 'Giờ bắt đầu' },
        end_time: { type: 'string', required: !partial, pattern: HHMM, label: 'Giờ kết thúc' },
      }, { partial });
      Object.assign(out, v);
    }
    if (body.member_ids !== undefined) out.member_ids = uniq(body.member_ids);
    if (body.member_dept_ids !== undefined) out.member_dept_ids = uniq(body.member_dept_ids);
    if (body.member_roles !== undefined) out.member_roles = Array.isArray(body.member_roles) ? body.member_roles.map(String) : [];
    if (out.room_id) out.location = null;
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out;
  }

  const SERIES_SQL = (w) => `SELECT s.*, rm.name AS room_name, cu.full_name AS chair_name, su.full_name AS secretary_name, d.name AS department_name,
      (SELECT COUNT(*) FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at < :now) AS held_count,
      (SELECT COUNT(*) FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= :now) AS upcoming_count,
      (SELECT COUNT(*) FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'cancelled') AS cancelled_count,
      (SELECT MIN(m.start_at) FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= :now) AS next_at,
      (SELECT m.id FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= :now ORDER BY m.start_at LIMIT 1) AS next_id,
      (SELECT COUNT(DISTINCT i.meeting_id) FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id WHERE i.series_id = s.id AND i.resolved_at IS NULL
         AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= :now) AS issue_count
    FROM mt_series s LEFT JOIN mt_rooms rm ON rm.id = s.room_id LEFT JOIN users cu ON cu.id = s.chair_id LEFT JOIN users su ON su.id = s.secretary_id
    LEFT JOIN departments d ON d.id = s.department_id WHERE ${w}`;
  const decorateS = (s, user) => ({
    ...ss.seriesObj(s), rule_text: ss.ruleText(s), freq_name: FREQ[s.freq] || s.freq, kind_name: KINDS[s.kind] || s.kind,
    status_name: SERIES_STATUS[s.status] || s.status, place: s.room_name || s.location || '', can_manage: ss.canManage(user, s),
  });

  // ------------------------------------------------------------ Danh sách chuỗi
  r.get('/series', (req, res) => {
    const vis = ss.visibleWhere(req.user, 's');
    const params = { now: now() };
    vis.params.forEach((p, i) => { params[`p${i}`] = p; });
    let k = 0;
    const w = ['s.deleted_at IS NULL', vis.where.replace(/\?/g, () => `:p${k++}`)];
    if (req.query.status && SERIES_STATUS[req.query.status]) { w.push('s.status = :status'); params.status = String(req.query.status); }
    if (req.query.scope === 'mine') { w.push('(s.created_by = :me OR s.chair_id = :me OR s.secretary_id = :me)'); params.me = req.user.id; }
    if (req.query.q) { w.push('s.title LIKE :q'); params.q = `%${req.query.q}%`; }
    const rows = db.all(`${SERIES_SQL(w.join(' AND '))} ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, s.start_time, s.title`, params);
    res.json(rows.map((s) => decorateS(s, req.user)));
  });

  // ------------------------------------------------------------ Xem trước các ngày họp (biểu mẫu)
  r.post('/series/preview', ah(async (req, res) => {
    let x;
    let from = today();
    const base0 = req.body.series_id ? ss.get(toInt(req.body.series_id)) : null;
    const base = base0 && ss.canView(req.user, base0) ? base0 : null;
    try {
      const body = readBody(req.body, { partial: !!base });
      if (base) {
        // Sửa chuỗi: ngày trên biểu mẫu là "áp dụng từ"; chuỗi đã bắt đầu thì giữ ngày bắt đầu gốc
        const fd = body.start_date && body.start_date > today() ? body.start_date : today();
        delete body.start_date;
        if (base.start_date > today() || fd < base.start_date) body.start_date = fd;
        if (fd > from) from = fd;
      }
      x = ss.normalize({ member_ids: [], member_dept_ids: [], member_roles: [], ...(base ? ss.seriesObj(base) : {}), ...body },
        req.user, { roomChanged: !base || (body.room_id !== undefined && body.room_id !== base.room_id) });
    } catch (e) {
      if (e.status === 400) return res.json({ invalid: e.message });
      throw e;
    }
    const hs = ctx.calendar.holidaySet();
    const horizon = ss.horizonDays();
    const to = addDays(today(), horizon);
    if (x.start_date > from) from = x.start_date;
    const n = now();
    const dates = ss.ruleDates(x, to, hs).filter((d) => d >= from && `${d} ${x.end_time}:00` > n);
    const plain = ss.ruleDates({ ...x, skip_holidays: 0 }, to, new Set()).filter((d) => d >= from);
    const hol = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', from, to).map((h) => [h.date, h.name]));
    const skipped = plain.filter((d) => hol.has(d) && !dates.includes(d)).map((d) => ({ date: d, name: hol.get(d) }));
    const conflicts = [];
    if (x.room_id) {
      for (const d of dates) {
        const start = `${d} ${x.start_time}:00`; const end = `${d} ${x.end_time}:00`;
        const rc = db.get(`SELECT m.id, m.title, m.start_at, m.end_at FROM mt_meetings m WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id = ?
                           AND m.start_at < ? AND m.end_at > ? AND (? = 0 OR COALESCE(m.series_id, 0) <> ?) ORDER BY m.start_at LIMIT 1`,
        x.room_id, end, start, base ? base.id : 0, base ? base.id : 0);
        if (rc) conflicts.push({ date: d, start_at: start, end_at: end, conflict_meeting_id: rc.id, conflict_title: rc.title, conflict_start: rc.start_at, conflict_end: rc.end_at });
      }
    }
    const memberCount = ss.members(x).length;
    const room = x.room_id ? svc.getRoom(x.room_id) : null;
    res.json({
      rule_text: ss.ruleText(x), horizon_days: horizon, dates, total: dates.length, skipped_holidays: skipped,
      conflicts: shapeConflicts(req, conflicts), member_count: memberCount,
      capacity_warning: room && room.capacity && memberCount > room.capacity ? `Số thành phần (${memberCount}) vượt sức chứa phòng (${room.capacity})` : null,
    });
  }));

  // ------------------------------------------------------------ Quản trị: lịch họp cố định, chạy tác vụ sinh lịch
  r.post('/series/fixed', ah(async (req, res) => {
    if (!ss.canFixed(req.user)) throw forbidden('Chỉ quản trị hệ thống được tạo lịch họp cố định hằng tuần');
    const out = ss.ensureFixedWeekly(req, { notifyMembers: req.body.notify !== false });
    out.created.forEach((c) => { c.conflicts = shapeConflicts(req, c.conflicts); });
    res.json(out);
  }));
  r.post('/series/generate', ah(async (req, res) => {
    if (!ctx.rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống được chạy tác vụ sinh lịch họp');
    const stats = ss.generateAll({ actorId: req.user.id });
    audit.log(req, 'meeting_series.generate', 'meeting_series', null, 'Chạy tác vụ sinh lịch họp lặp lại',
      { series: stats.series, created: stats.created, removed: stats.removed, healed: stats.healed, ended: stats.ended });
    res.json({ ...stats, conflicts: shapeConflicts(req, stats.conflicts) });
  }));

  // ------------------------------------------------------------ Tạo chuỗi
  r.post('/series', ah(async (req, res) => {
    const body = readBody(req.body);
    if (body.start_date < today()) throw badRequest('Ngày bắt đầu lặp lại không được trước hôm nay');
    if (body.kind === 'flag_ceremony' && req.body.all_staff === undefined) body.all_staff = 1;
    const data = ss.normalize({ member_ids: [], member_dept_ids: [], member_roles: [], ...body }, req.user);
    const out = ss.create(req, { ...data, created_by: req.user.id });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length && out.first_meeting_id) ctx.files.attach(req.user, req.body.file_ids, 'meeting', out.first_meeting_id);
    // Đợt 3: phát sự kiện meeting.created cho từng lần họp được tạo cùng cuộc họp lặp lại
    if (ctx.events) for (const mid of out.meeting_ids || []) { const mm = svc.get(mid); if (mm) ctx.events.emit('meeting.created', { id: mid, type: 'meeting', title: mm.title, actor_id: req.user.id, kind: mm.kind, start_at: mm.start_at, end_at: mm.end_at, room_id: mm.room_id || null, series_id: out.id }); }
    res.json({ ...out, conflicts: shapeConflicts(req, out.conflicts) });
  }));

  // ------------------------------------------------------------ Chi tiết chuỗi
  r.get('/series/:sid', (req, res) => {
    const s0 = loadS(req);
    const s = decorateS(db.get(SERIES_SQL('s.id = :id'), { now: now(), id: s0.id }), req.user);
    s.created_by_name = svc.nameOf(s.created_by);
    s.member_count = ss.members(s0).length;
    s.role_names = s.member_roles.map((x) => SERIES_ROLES[x]).filter(Boolean);
    s.dept_names = s.member_dept_ids.length ? db.all(`SELECT name FROM departments WHERE id IN (${s.member_dept_ids.map(() => '?').join(',')})`, ...s.member_dept_ids).map((d) => d.name) : [];
    const occSql = (w, order, limit) => db.all(`SELECT m.id, m.title, m.start_at, m.end_at, m.status, m.cancel_reason, m.series_date, m.series_detached, m.room_id, m.location,
        m.created_by, m.chair_id, m.secretary_id, m.in_week_schedule, r.name AS room_name,
        CASE WHEN COALESCE(m.minutes, '') <> '' THEN 1 ELSE 0 END AS has_minutes,
        (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id) AS member_count,
        (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'present') AS present_count,
        (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'late') AS late_count,
        (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'absent') AS absent_count,
        (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'decline') AS decline_count,
        (SELECT COUNT(*) FROM mt_conclusions c WHERE c.meeting_id = m.id AND c.deleted_at IS NULL) AS conclusion_count,
        (SELECT COUNT(*) FROM mt_series_issues i WHERE i.meeting_id = m.id AND i.resolved_at IS NULL) AS issue_open
      FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id WHERE m.series_id = ? AND m.deleted_at IS NULL AND ${w} ORDER BY m.start_at ${order} LIMIT ${limit}`, s0.id, now());
    const vis = (m) => svc.canView(req.user, m);
    s.upcoming = occSql('m.end_at >= ?', 'ASC', 500).filter(vis);
    s.past = occSql('m.end_at < ?', 'DESC', 200).filter(vis);
    s.issues = db.all(`SELECT i.*, m.title, m.start_at, m.end_at, m.location, c.title AS conflict_title, c.start_at AS conflict_start, c.end_at AS conflict_end
                       FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id LEFT JOIN mt_meetings c ON c.id = i.conflict_meeting_id
                       WHERE i.series_id = ? AND i.resolved_at IS NULL AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ?
                       ORDER BY m.start_at`, s0.id, now());
    s.issues = shapeConflicts(req, s.issues);
    const manage = ss.canManage(req.user, s0);
    s.perm = { manage, edit: manage && s0.status !== 'ended', pause: manage && s0.status === 'active', resume: manage && s0.status === 'paused', end: manage && s0.status !== 'ended' };
    s.horizon_days = ss.horizonDays();
    res.json(s);
  });

  // ------------------------------------------------------------ Sửa chuỗi (mẫu + quy tắc), áp dụng từ một ngày
  r.put('/series/:sid', ah(async (req, res) => {
    const s = loadS(req);
    needManage(req, s);
    if (s.status === 'ended') throw badRequest('Cuộc họp lặp lại đã kết thúc');
    const body = readBody(req.body, { partial: true });
    let fromDate = String(req.body.from_date || body.start_date || today()).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) throw badRequest('Ngày áp dụng không hợp lệ');
    if (fromDate < today()) fromDate = today();
    // Chuỗi chưa bắt đầu (ngày bắt đầu sau hôm nay): ngày áp dụng là ngày bắt đầu mới; đã bắt đầu: giữ ngày bắt đầu gốc
    // (mốc tính chu kỳ, số lần) — chỉ lùi ngày bắt đầu khi áp dụng từ ngày sớm hơn
    delete body.start_date;
    if (s.start_date > today() || fromDate < s.start_date) { body.start_date = fromDate; if (s.start_date < fromDate) fromDate = s.start_date; }
    if (body.kind === 'flag_ceremony' && req.body.all_staff === undefined) delete body.all_staff;
    const merged = ss.normalize({ ...ss.seriesObj(s), ...body }, req.user, { roomChanged: body.room_id !== undefined && body.room_id !== s.room_id });
    const patch = {};
    for (const k of [...TEMPLATE_KEYS, ...RULE_KEYS, 'member_ids', 'member_dept_ids', 'member_roles']) {
      if (body[k] !== undefined || (RULE_KEYS.includes(k) && body.freq !== undefined)) patch[k] = merged[k];
    }
    const out = ss.update(req, s, patch, { fromDate });
    res.json({ ok: true, ...out, conflicts: shapeConflicts(req, out.conflicts) });
  }));

  r.post('/series/:sid/pause', ah(async (req, res) => {
    const s = loadS(req);
    needManage(req, s);
    if (s.status !== 'active') throw badRequest('Chỉ tạm dừng được cuộc họp lặp lại đang áp dụng');
    const b = validate(req.body, { reason: { type: 'string', max: 1000 } });
    res.json({ ok: true, ...ss.pause(req, s, b.reason) });
  }));
  r.post('/series/:sid/resume', ah(async (req, res) => {
    const s = loadS(req);
    needManage(req, s);
    if (s.status !== 'paused') throw badRequest('Cuộc họp lặp lại không ở trạng thái tạm dừng');
    const out = ss.resume(req, s);
    res.json({ ok: true, ...out, conflicts: shapeConflicts(req, out.conflicts) });
  }));
  r.post('/series/:sid/end', ah(async (req, res) => {
    const s = loadS(req);
    needManage(req, s);
    if (s.status === 'ended') throw badRequest('Cuộc họp lặp lại đã kết thúc');
    const b = validate(req.body, { from_date: { type: 'date', label: 'Từ ngày' }, reason: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    const from = b.from_date || today();
    if (from < today()) throw badRequest('Chỉ hủy được các lần họp từ hôm nay trở đi');
    res.json({ ok: true, ...ss.endFrom(req, s, from, b.reason) });
  }));
}

module.exports = {
  makeSeriesService, buildSeriesRoutes, ruleDates, ruleText, FIXED_WEEKLY, SERIES_STATUS, SERIES_ROLES, FREQ, WD_ISO, HORIZON_DAYS,
};
