'use strict';
/**
 * Bộ tính CHẤM CÔNG thuần (không truy cập CSDL):
 *  - quy đổi thời gian 'YYYY-MM-DD HH:MM:SS' ↔ số giây tuyệt đối (theo ngày địa phương, không lệ thuộc múi giờ máy)
 *  - hình học ca làm việc (ca qua đêm, ca 24 giờ, nghỉ giữa ca)
 *  - ghép các lần chấm công vào ca theo cửa sổ thời gian
 *  - đánh giá từng ngày: giờ vào/ra, đi muộn/về sớm, nghỉ phép/công tác theo buổi, đề xuất chấm công, công chuẩn/thực tế
 *  - kiểm tra IP theo dải mạng cơ quan; khoảng cách vị trí (chấm công di động); đọc tệp CSV máy chấm công
 *  - ký hiệu bảng công cấu hình được (thứ tự ưu tiên khi trùng); tách giờ làm thêm theo loại ngày / ban đêm (BLLĐ Điều 98)
 */
const DAY = 86400;
const pad = (n) => String(n).padStart(2, '0');

function dayIndex(date) {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}
function dateOfIndex(i) {
  const d = new Date(i * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const addDays = (date, n) => dateOfIndex(dayIndex(date) + n);
const dow = (date) => new Date(dayIndex(date) * 86400000).getUTCDay();
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dateOfIndex(dayIndex(s)) === s;
const isHM = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
function hmToMin(s) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function tsToAbs(ts) {
  const s = String(ts);
  const [h, mi, se] = s.slice(11, 19).split(':').map(Number);
  return dayIndex(s.slice(0, 10)) * DAY + (h || 0) * 3600 + (mi || 0) * 60 + (se || 0);
}
function absToTs(a) {
  const di = Math.floor(a / DAY);
  let r = a - di * DAY;
  const h = Math.floor(r / 3600); r -= h * 3600;
  const m = Math.floor(r / 60); const s = r - m * 60;
  return `${dateOfIndex(di)} ${pad(h)}:${pad(m)}:${pad(s)}`;
}
const hmOfAbs = (a) => absToTs(a).slice(11, 16);
/** Các ngày trong tháng 'YYYY-MM'. */
function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= last; d++) out.push(`${y}-${pad(m)}-${pad(d)}`);
  return out;
}
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ------------------------------------------------------------------ Ca làm việc
/**
 * Hình học ca tại một ngày: start/end (giây tuyệt đối; giờ ra ≤ giờ vào → sang ngày hôm sau, bằng nhau → ca 24 giờ),
 * nghỉ giữa ca cố định (break_start/break_end) hoặc số phút nghỉ (break_minutes), số giờ làm.
 */
function shiftGeometry(shift, date) {
  const base = dayIndex(date) * DAY;
  const s = hmToMin(shift.start_time) * 60;
  let e = hmToMin(shift.end_time) * 60;
  if (e <= s) e += DAY;
  let bStart = null; let bEnd = null;
  if (shift.break_start && shift.break_end) {
    let bs = hmToMin(shift.break_start) * 60; let be = hmToMin(shift.break_end) * 60;
    if (bs < s) bs += DAY;
    if (be <= bs) be += DAY;
    if (bs > s && be < e) { bStart = base + bs; bEnd = base + be; }
  }
  const breakSec = bStart !== null ? bEnd - bStart : Math.max(0, Number(shift.break_minutes) || 0) * 60;
  return { start: base + s, end: base + e, bStart, bEnd, hours: round2((e - s - breakSec) / 3600), overnight: e > DAY };
}
/** Mô tả giờ ca: “07:30–17:00 (nghỉ 11:30–13:00)”, “18:00–06:00 hôm sau”. */
function shiftLabel(shift) {
  const s = hmToMin(shift.start_time); const e = hmToMin(shift.end_time);
  let t = `${shift.start_time}–${shift.end_time}`;
  if (e === s) t += ' (24 giờ)';
  else if (e < s) t += ' hôm sau';
  if (shift.break_start && shift.break_end) t += ` (nghỉ ${shift.break_start}–${shift.break_end})`;
  else if (Number(shift.break_minutes) > 0) t += ` (nghỉ ${shift.break_minutes} phút)`;
  return t;
}

// ------------------------------------------------------------------ Ghép lần chấm công vào ca
/**
 * slots: [{ key, start, end }] — mỗi ca dự kiến (giây tuyệt đối); punches: [{ abs, kind: 'in'|'out'|null, ... }].
 * Lần chấm thuộc ca có cửa sổ [start − before, end + after] chứa nó; nhiều ca → chọn ca có mốc gần nhất
 * (lần chấm “vào” so với giờ vào, “ra” so với giờ ra). Trả về { byKey: Map, unassigned: [] }.
 */
function assignPunches(slots, punches, { before = 180 * 60, after = 360 * 60 } = {}) {
  const byKey = new Map(slots.map((s) => [s.key, []]));
  const unassigned = [];
  // Lần chấm “vào” sau giờ kết thúc ca, hoặc “ra” trước giờ bắt đầu ca, không thuộc ca đó
  const fits = (p, s) => (p.kind === 'in' ? p.abs >= s.start - before && p.abs < s.end
    : p.kind === 'out' ? p.abs > s.start && p.abs <= s.end + after
      : p.abs >= s.start - before && p.abs <= s.end + after);
  for (const p of punches) {
    const cands = slots.filter((s) => fits(p, s));
    if (!cands.length) { unassigned.push(p); continue; }
    let best = cands[0];
    if (cands.length > 1) {
      const dist = (s) => (p.kind === 'in' ? Math.abs(p.abs - s.start) : p.kind === 'out' ? Math.abs(p.abs - s.end)
        : Math.min(Math.abs(p.abs - s.start), Math.abs(p.abs - s.end)));
      best = cands.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    }
    byKey.get(best.key).push(p);
  }
  for (const arr of byKey.values()) arr.sort((a, b) => a.abs - b.abs);
  return { byKey, unassigned };
}

/** Chọn mốc HH:MM gần nhất với mốc tham chiếu (cùng ngày, hôm trước hoặc hôm sau) — dùng cho giờ trong đề xuất chấm công. */
function nearAbs(date, hm, ref) {
  const base = dayIndex(date) * DAY + hmToMin(hm) * 60;
  return [base - DAY, base, base + DAY].reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
}

// ------------------------------------------------------------------ Đánh giá một ngày
/**
 * input: {
 *   date, shift (ca dự kiến hoặc null), source ('schedule'|'default'), isOff (lịch ghi “Nghỉ”), holiday (tên ngày lễ | null),
 *   leaves: [{ part: 'full'|'am'|'pm', kind: 'leave'|'business', type_code, type_name, request_id, paid, from_time?, to_time?, hours? }]
 *     (from_time/to_time: nghỉ theo giờ — chỉ trừ phần giờ trùng ca, dời giờ phải vào/ra nếu nghỉ đầu/cuối ca),
 *   correction: đề xuất chấm công ĐÃ DUYỆT { id, kind, check_in, check_out } | null,
 *   punches: [{ abs, kind, source, ip }] đã ghép vào ca, nowAbs, wholeDayExcuse (bool)
 * }
 * Trả về bản ghi ngày (xem các trường bên dưới).
 */
function evaluateDay(input) {
  const { date, shift = null, leaves = [], correction = null, punches = [], nowAbs, wholeDayExcuse = true } = input;
  const rec = {
    date, dow: dow(date), holiday: input.holiday || null, source: shift ? (input.source || 'default') : null, is_off: !!input.isOff,
    shift: null, expected_start: null, expected_end: null, leaves, correction_id: correction ? correction.id : null,
    check_in: null, check_out: null, in_source: null, out_source: null, punches: punches.map((p) => ({ ts: absToTs(p.abs), kind: p.kind || null, source: p.source || null })),
    late_minutes: 0, early_minutes: 0, status: 'off', excused: false, excuse_reason: null, finalized: false,
    units_expected: 0, units_actual: 0, units_leave: 0, units_leave_unpaid: 0, units_business: 0, units_absent: 0, hours_expected: 0, hours_leave: 0,
  };
  if (!shift) {
    // Không có ca: ngày nghỉ / ngày lễ; có chấm công → làm ngày nghỉ
    rec.status = input.holiday ? 'holiday' : 'off';
    if (punches.length) {
      rec.status = 'extra';
      rec.check_in = absToTs(punches[0].abs);
      if (punches.length > 1) rec.check_out = absToTs(punches[punches.length - 1].abs);
    }
    rec.finalized = nowAbs > (dayIndex(date) + 1) * DAY;
    return rec;
  }
  const g = shiftGeometry(shift, date);
  const units = Number(shift.work_units) || 0;
  rec.shift = { id: shift.id, code: shift.code, name: shift.name, start_time: shift.start_time, end_time: shift.end_time, color: shift.color || null, work_units: units, hours: g.hours };
  rec.units_expected = units;
  rec.hours_expected = g.hours;
  rec.finalized = nowAbs > g.end;

  // Tỷ lệ buổi sáng/chiều theo giờ nghỉ giữa ca (không có nghỉ cố định → mỗi nửa 50%)
  let amFrac = 0.5;
  const hasBreak = g.bStart !== null;
  if (hasBreak) { const am = g.bStart - g.start; const pm = g.end - g.bEnd; amFrac = am + pm > 0 ? am / (am + pm) : 0.5; }
  const frac = { am: amFrac, pm: 1 - amFrac };
  const cover = { am: null, pm: null }; const coverItem = { am: null, pm: null };
  const hourly = leaves.filter((l) => l.from_time && l.to_time);
  for (const l of leaves) {
    if (l.from_time && l.to_time) continue;
    for (const half of ['am', 'pm']) {
      if (!(l.part === 'full' || l.part === half)) continue;
      // Nghỉ ưu tiên hơn công tác khi trùng buổi
      if (!cover[half] || (cover[half] === 'business' && l.kind === 'leave')) { cover[half] = l.kind; coverItem[half] = l; }
    }
  }
  for (const half of ['am', 'pm']) {
    if (cover[half] === 'leave') { rec.units_leave += units * frac[half]; if (coverItem[half] && coverItem[half].paid === 0) rec.units_leave_unpaid += units * frac[half]; }
    if (cover[half] === 'business') rec.units_business += units * frac[half];
  }
  const fullCovered = !!(cover.am && cover.pm);
  let coveredFrac = (cover.am ? frac.am : 0) + (cover.pm ? frac.pm : 0);
  let expStart = g.start; let expEnd = g.end;
  if (!fullCovered && hasBreak) { if (cover.am) expStart = g.bEnd; if (cover.pm) expEnd = g.bStart; }
  // Nghỉ theo giờ: phần giờ trùng ca (trừ nghỉ giữa ca) tính là nghỉ; nghỉ đầu ca/cuối ca thì dời giờ phải vào/ra
  if (!fullCovered && hourly.length && g.hours > 0) {
    const base = dayIndex(date) * DAY;
    const workSec = (a, b) => Math.max(0, Math.min(b, g.end) - Math.max(a, g.start)) - (hasBreak ? Math.max(0, Math.min(b, g.bEnd) - Math.max(a, g.bStart)) : 0);
    for (const l of [...hourly].sort((a, b) => hmToMin(a.from_time) - hmToMin(b.from_time))) {
      const a = base + hmToMin(l.from_time) * 60; const b = base + hmToMin(l.to_time) * 60;
      const sec = Math.max(0, workSec(a, b));
      if (!sec) continue;
      const f = Math.min(1 - coveredFrac, sec / (g.hours * 3600));
      coveredFrac += f;
      rec.hours_leave = round2(rec.hours_leave + sec / 3600);
      if (l.kind === 'business') rec.units_business += units * f;
      else { rec.units_leave += units * f; if (l.paid === 0) rec.units_leave_unpaid += units * f; }
      if (a <= expStart && b > expStart) expStart = hasBreak && b >= g.bStart && b < g.bEnd ? g.bEnd : b;
      if (b >= expEnd && a < expEnd) expEnd = hasBreak && a > g.bStart && a <= g.bEnd ? g.bStart : a;
    }
    if (expEnd <= expStart) { expStart = g.start; expEnd = g.end; }
  }
  rec.expected_start = absToTs(expStart);
  rec.expected_end = absToTs(expEnd);

  if (fullCovered) {
    rec.status = cover.am === 'business' && cover.pm === 'business' ? 'business' : (cover.am === 'business' || cover.pm === 'business' ? 'leave_business' : 'leave');
    rec.excused = true; rec.excuse_reason = 'leave';
    rec.units_actual = rec.finalized ? rec.units_business : 0;
    rec.units_leave = round2(rec.units_leave); rec.units_business = round2(rec.units_business); rec.units_leave_unpaid = round2(rec.units_leave_unpaid);
    if (punches.length) { rec.check_in = absToTs(punches[0].abs); if (punches.length > 1) rec.check_out = absToTs(punches[punches.length - 1].abs); }
    return rec;
  }

  // Giờ vào = lần chấm “vào”/không rõ sớm nhất; giờ ra = lần chấm “ra”/không rõ muộn nhất
  const ins = punches.filter((p) => p.kind !== 'out');
  const outs = punches.filter((p) => p.kind !== 'in');
  let cin = ins.length ? ins[0] : null;
  let cout = outs.length ? outs[outs.length - 1] : null;
  if (cin && cout && cout.abs <= cin.abs) {
    if (cout === cin) {
      if (Math.abs(cin.abs - expStart) <= Math.abs(cin.abs - expEnd)) cout = null; else cin = null;
    } else cout = null;
  }
  let inAbs = cin ? cin.abs : null; let outAbs = cout ? cout.abs : null;
  rec.in_source = cin ? cin.source || null : null;
  rec.out_source = cout ? cout.source || null : null;
  if (correction) {
    if (correction.check_in) { inAbs = nearAbs(date, correction.check_in, expStart); rec.in_source = 'correction'; }
    if (correction.check_out) { outAbs = nearAbs(date, correction.check_out, expEnd); rec.out_source = 'correction'; }
    rec.excused = true; rec.excuse_reason = 'correction';
  }
  if (inAbs !== null && outAbs !== null && outAbs <= inAbs) { outAbs = null; rec.out_source = null; }
  rec.check_in = inAbs !== null ? absToTs(inAbs) : null;
  rec.check_out = outAbs !== null ? absToTs(outAbs) : null;
  if (!rec.excused && (cover.am || cover.pm || rec.hours_leave > 0)) {
    if (wholeDayExcuse) { rec.excused = true; rec.excuse_reason = 'leave'; } else if (!hasBreak) { rec.excused = true; rec.excuse_reason = 'leave'; }
  }

  const started = nowAbs >= expStart;
  const ended = nowAbs > expEnd;
  if (inAbs !== null) {
    const late = Math.floor((inAbs - expStart) / 60);
    if (late > (Number(shift.late_grace) || 0)) rec.late_minutes = late;
  }
  if (outAbs !== null && ended) {
    const early = Math.floor((expEnd - outAbs) / 60);
    if (early > (Number(shift.early_grace) || 0)) rec.early_minutes = early;
  }
  const worked = units * (1 - coveredFrac);
  if (!started && inAbs === null && outAbs === null) rec.status = 'future';
  else if (!ended) rec.status = 'ongoing';
  else if (inAbs === null && outAbs === null) rec.status = correction ? 'present' : 'absent';
  else if (inAbs === null || outAbs === null) rec.status = 'incomplete';
  else if (rec.late_minutes && rec.early_minutes) rec.status = 'late_early';
  else if (rec.late_minutes) rec.status = 'late';
  else if (rec.early_minutes) rec.status = 'early';
  else rec.status = 'present';
  if (rec.finalized) {
    if (['present', 'late', 'early', 'late_early'].includes(rec.status)) rec.units_actual = worked + rec.units_business;
    else rec.units_actual = rec.units_business;
    if (rec.status === 'absent') rec.units_absent = worked;
  }
  rec.units_actual = round2(rec.units_actual); rec.units_leave = round2(rec.units_leave); rec.units_leave_unpaid = round2(rec.units_leave_unpaid);
  rec.units_business = round2(rec.units_business); rec.units_absent = round2(rec.units_absent);
  return rec;
}

/** Các lần đi muộn / về sớm của danh sách ngày (chỉ ngày đã kết thúc ca). */
function latenessOf(days) {
  const out = [];
  for (const d of days) {
    if (!d.shift || !d.finalized) continue;
    if (d.late_minutes > 0) out.push({ date: d.date, minutes: d.late_minutes, kind: 'late', over30: d.late_minutes >= 30, excused: !!d.excused });
    if (d.early_minutes > 0) out.push({ date: d.date, minutes: d.early_minutes, kind: 'early', over30: d.early_minutes >= 30, excused: !!d.excused });
  }
  return out;
}

/** Tổng hợp tháng từ các bản ghi ngày. */
function summarize(days, { otApproved = 0, otPending = 0, demoteTimes = 5 } = {}) {
  const s = {
    units_standard: 0, units_actual: 0, units_leave: 0, units_leave_unpaid: 0, units_business: 0, units_absent: 0, absent_days: 0,
    days_worked: 0, incomplete: 0, extra_days: 0, corrected: 0,
    late_under30: 0, late_over30: 0, early_under30: 0, early_over30: 0, viol_under30: 0, viol_over30: 0, excused_count: 0,
    late_minutes: 0, early_minutes: 0, ot_hours: round2(otApproved), ot_hours_pending: round2(otPending),
  };
  for (const d of days) {
    s.units_standard += d.units_expected || 0;
    s.units_leave += d.units_leave || 0;
    s.units_leave_unpaid += d.units_leave_unpaid || 0;
    s.units_business += d.units_business || 0;
    if (!d.finalized) continue;
    s.units_actual += d.units_actual || 0;
    s.units_absent += d.units_absent || 0;
    if (d.status === 'absent') s.absent_days++;
    if (d.status === 'incomplete') s.incomplete++;
    if (d.status === 'extra') s.extra_days++;
    if (d.correction_id) s.corrected++;
    if (['present', 'late', 'early', 'late_early'].includes(d.status)) s.days_worked++;
  }
  for (const v of latenessOf(days)) {
    if (v.excused) { s.excused_count++; continue; }
    if (v.kind === 'late') { s.late_minutes += v.minutes; if (v.over30) s.late_over30++; else s.late_under30++; } else { s.early_minutes += v.minutes; if (v.over30) s.early_over30++; else s.early_under30++; }
    if (v.over30) s.viol_over30++; else s.viol_under30++;
  }
  for (const k of ['units_standard', 'units_actual', 'units_leave', 'units_leave_unpaid', 'units_business', 'units_absent']) s[k] = round2(s[k]);
  s.demote_flag = s.viol_over30 >= demoteTimes;
  return s;
}

/** Ký hiệu ngắn của một ngày trên bảng công. */
function dayCode(d) {
  const lv = (part) => (d.leaves.find((l) => l.part === part || l.part === 'full') || {});
  const leaveCode = (l) => (l.kind === 'business' ? 'CT' : (l.type_code || 'P'));
  switch (d.status) {
    case 'off': return '';
    case 'holiday': return 'L';
    case 'extra': return 'NN';
    case 'leave': case 'business': case 'leave_business': {
      const a = leaveCode(lv('am')); const b = leaveCode(lv('pm'));
      return a === b ? a : `${a}/${b}`;
    }
    case 'future': return '';
    case 'ongoing': return '…';
    case 'absent': return 'V';
    case 'incomplete': return 'T';
    default: {
      let c = d.shift && d.source === 'schedule' ? d.shift.code : 'X';
      const half = d.leaves.find((l) => l.part !== 'full');
      if (half) c = half.part === 'am' ? `${leaveCode(half)}/${c}` : `${c}/${leaveCode(half)}`;
      if (d.late_minutes) c += ` M${d.late_minutes}`;
      if (d.early_minutes) c += ` S${d.early_minutes}`;
      if (d.correction_id) c += '*';
      return c;
    }
  }
}

// ------------------------------------------------------------------ Ký hiệu bảng công cấu hình được
/**
 * Ký hiệu của một ngày theo cấu hình S = { codes: { work, half, holiday, absent, incomplete, extra, business, leave, ongoing },
 *   types: { PN: 'P', OM: 'Ô', … }, priority: { 'L': 1, … } (số nhỏ ưu tiên khi trùng), marks: bool (M/S/* đi muộn, về sớm, đã điều chỉnh),
 *   shift_code: bool (ngày theo lịch phân ca ghi mã ca thay cho ký hiệu làm việc) }.
 * Mỗi buổi (sáng/chiều) chọn ký hiệu ưu tiên cao nhất trong các ứng viên (ngày lễ, đơn nghỉ/công tác, trạng thái chấm công);
 * hai buổi giống nhau → một ký hiệu (ca nửa ngày làm đủ → ký hiệu nửa công), khác nhau → “sáng/chiều”.
 */
function symbolCode(d, S) {
  const codes = (S && S.codes) || {}; const types = (S && S.types) || {}; const pri = (S && S.priority) || {};
  const C = (k) => (codes[k] === undefined || codes[k] === null ? '' : String(codes[k]));
  const P = (c) => (pri[c] === undefined ? 50 : Number(pri[c]));
  const leaveSym = (l) => (types[l.type_code] !== undefined && types[l.type_code] !== '' ? String(types[l.type_code]) : (l.kind === 'business' ? C('business') : C('leave')));
  const best = (list) => list.filter((c) => c !== '').reduce((a, b) => (a === null || P(b) < P(a) ? b : a), null) || '';
  const leaves = d.leaves || [];
  const full = leaves.filter((l) => !(l.from_time && l.to_time));
  if (!d.shift) {
    const c = [];
    if (d.holiday) c.push(C('holiday'));
    if (d.status === 'extra') c.push(C('extra'));
    for (const l of full) c.push(leaveSym(l));
    return best(c);
  }
  const statusSym = { present: 'work', late: 'work', early: 'work', late_early: 'work', absent: 'absent', incomplete: 'incomplete', ongoing: 'ongoing' }[d.status];
  const half = (h) => {
    const c = [];
    if (d.holiday) c.push(C('holiday'));
    for (const l of full) if (l.part === 'full' || l.part === h) c.push(leaveSym(l));
    if (statusSym && !c.length) c.push(statusSym === 'work' && S && S.shift_code && d.source === 'schedule' && d.shift.code ? d.shift.code : C(statusSym));
    else if (statusSym) c.push(statusSym === 'work' ? C('work') : C(statusSym));
    return best(c);
  };
  const am = half('am'); const pm = half('pm');
  let out;
  if (am === pm) out = am === C('work') && Number(d.shift.work_units) > 0 && Number(d.shift.work_units) < 1 ? C('half') : am;
  else if (!am || !pm) out = am || pm;
  else out = `${am}/${pm}`;
  if (S && S.marks && out) {
    for (const l of leaves.filter((x) => x.from_time && x.to_time)) out += ` ${leaveSym(l)}${String(round2(l.hours || 0)).replace('.', ',')}g`;
    if (d.late_minutes) out += ` M${d.late_minutes}`;
    if (d.early_minutes) out += ` S${d.early_minutes}`;
    if (d.correction_id) out += '*';
  }
  return out;
}

// ------------------------------------------------------------------ Vị trí (chấm công di động)
/** Khoảng cách (mét) giữa hai tọa độ theo công thức haversine. */
function geoDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000; const rad = (x) => (Number(x) * Math.PI) / 180;
  const dLat = rad(lat2 - lat1); const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ------------------------------------------------------------------ Làm thêm giờ: tách theo loại ngày, ban đêm
/**
 * Tách khung làm thêm [start, end) của ngày date (end ≤ start: sang ngày hôm sau) theo loại ngày (dayTypeOf(date) → normal|weekend|holiday)
 * và giờ ban đêm (mặc định 22:00–06:00, BLLĐ 2019 Điều 106). Trả về { hours, day: {normal,weekend,holiday}, night: {...}, night_total }.
 */
function otSplit(date, start, end, dayTypeOf, { nightStart = '22:00', nightEnd = '06:00' } = {}) {
  const s = hmToMin(start); let e = hmToMin(end);
  if (e <= s) e += 1440;
  const ns = hmToMin(nightStart); const ne = hmToMin(nightEnd);
  const nights = ns > ne ? [[ns - 1440, ne], [ns, 1440 + ne], [1440 + ns, 2880 + ne]] : [[ns, ne], [1440 + ns, 1440 + ne]];
  const ov = (a, b, c, d2) => Math.max(0, Math.min(b, d2) - Math.max(a, c));
  const out = { hours: round2((e - s) / 60), day: { normal: 0, weekend: 0, holiday: 0 }, night: { normal: 0, weekend: 0, holiday: 0 }, night_total: 0 };
  for (const [a, b, dt] of [[s, Math.min(e, 1440), date], [1440, e, addDays(date, 1)]]) {
    if (b <= a) continue;
    const t = dayTypeOf(dt) || 'normal';
    const nm = nights.reduce((acc, [c, d2]) => acc + ov(a, b, c, d2), 0);
    out.day[t] += (b - a - nm) / 60; out.night[t] += nm / 60;
  }
  for (const k of ['normal', 'weekend', 'holiday']) { out.day[k] = round2(out.day[k]); out.night[k] = round2(out.night[k]); }
  out.night_total = round2(out.night.normal + out.night.weekend + out.night.holiday);
  return out;
}

// ------------------------------------------------------------------ IP mạng cơ quan
function ipv4ToInt(s) {
  const p = String(s).split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) { if (!/^\d{1,3}$/.test(x) || Number(x) > 255) return null; n = n * 256 + Number(x); }
  return n;
}
function normIp(ip) {
  let s = String(ip || '').trim().toLowerCase();
  if (s.startsWith('::ffff:') && s.includes('.')) s = s.slice(7);
  if (s === '::1') s = '127.0.0.1';
  return s;
}
/** Phân tích danh sách dải IP: “192.168.1.0/24”, “10.0.0.*”, “10.0.0.5-10.0.0.50”, IP đơn (IPv4/IPv6). */
function parseIpRules(text) {
  const rules = []; const errors = [];
  for (const raw of String(text || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) {
    const t = raw.toLowerCase();
    let m;
    if ((m = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(t))) {
      const base = ipv4ToInt(m[1]); const bits = Number(m[2]);
      if (base === null || bits > 32) { errors.push(raw); continue; }
      const size = 2 ** (32 - bits); const lo = Math.floor(base / size) * size;
      rules.push({ raw, lo, hi: lo + size - 1 });
    } else if (/^[\d.*]+$/.test(t) && t.includes('*')) {
      const parts = t.split('.');
      if (parts.length !== 4 || parts.some((x) => x !== '*' && (!/^\d{1,3}$/.test(x) || Number(x) > 255))) { errors.push(raw); continue; }
      const lo = ipv4ToInt(parts.map((x) => (x === '*' ? '0' : x)).join('.'));
      const hi = ipv4ToInt(parts.map((x) => (x === '*' ? '255' : x)).join('.'));
      rules.push({ raw, lo, hi });
    } else if ((m = /^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/.exec(t))) {
      const lo = ipv4ToInt(m[1]); const hi = ipv4ToInt(m[2]);
      if (lo === null || hi === null || hi < lo) { errors.push(raw); continue; }
      rules.push({ raw, lo, hi });
    } else if (ipv4ToInt(t) !== null) {
      const n = ipv4ToInt(t); rules.push({ raw, lo: n, hi: n });
    } else if (/^[0-9a-f:]+$/.test(t) && t.includes(':')) {
      rules.push({ raw, exact: normIp(t) });
    } else errors.push(raw);
  }
  return { rules, errors };
}
function ipAllowed(ip, text) {
  const { rules } = parseIpRules(text);
  if (!rules.length) return true;
  const s = normIp(ip);
  const n = ipv4ToInt(s);
  return rules.some((r) => (r.exact ? r.exact === s : n !== null && n >= r.lo && n <= r.hi));
}

// ------------------------------------------------------------------ CSV máy chấm công
function unaccent(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}
function splitCsvLine(line, delim) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}
const HEAD = {
  user: ['username', 'tendangnhap', 'taikhoan', 'manv', 'manhanvien', 'mavienchuc', 'employeecode', 'employeeid', 'empcode', 'userid', 'enrollnumber', 'enrollno', 'acno', 'ma', 'id', 'code', 'nhanvien'],
  datetime: ['thoidiem', 'thoigian', 'thoigiancham', 'thoigianchamcong', 'ngaygio', 'datetime', 'timestamp', 'checktime', 'punchtime', 'logtime'],
  date: ['ngay', 'ngaycham', 'date'],
  time: ['gio', 'giocham', 'time'],
  kind: ['loai', 'kieu', 'type', 'checktype', 'inout', 'trangthai', 'status', 'vaora'],
  device: ['may', 'maychamcong', 'thietbi', 'device', 'sn', 'machine', 'terminal'],
};
const normHead = (h) => unaccent(h).replace(/[^a-z0-9]/g, '');
/** Đọc thời điểm: YYYY-MM-DD HH:MM[:SS], DD/MM/YYYY HH:MM[:SS] (có thể kèm SA/CH, AM/PM). */
function parseDateTime(s, timePart) {
  let str = String(s || '').trim();
  if (timePart !== undefined && timePart !== null && String(timePart).trim()) str = `${str} ${String(timePart).trim()}`;
  str = str.replace('T', ' ').replace(/\s+/g, ' ');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]m|sa|ch)?$/i.exec(str);
  let y; let mo; let d;
  if (m) { [y, mo, d] = [m[1], m[2], m[3]]; } else {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[ ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]m|sa|ch)?$/i.exec(str);
    if (!m) return null;
    [d, mo, y] = [m[1], m[2], m[3]];
  }
  let h = Number(m[4]); const mi = Number(m[5]); const se = Number(m[6] || 0);
  const ap = (m[7] || '').toLowerCase();
  if (ap === 'pm' || ap === 'ch') { if (h < 12) h += 12; } else if ((ap === 'am' || ap === 'sa') && h === 12) h = 0;
  const date = `${y}-${pad(Number(mo))}-${pad(Number(d))}`;
  if (!isDate(date) || h > 23 || mi > 59 || se > 59) return null;
  return `${date} ${pad(h)}:${pad(mi)}:${pad(se)}`;
}
function parseKind(v) {
  const t = unaccent(v).replace(/[^a-z0-9]/g, '');
  if (!t) return null;
  if (['in', 'i', 'vao', 'checkin', 'c', '0', 'vaoca', 'den'].includes(t)) return 'in';
  if (['out', 'o', 'ra', 'checkout', '1', 'raca', 've'].includes(t)) return 'out';
  return null;
}
/**
 * Đọc nội dung CSV máy chấm công → { rows: [{ line, user, ts, kind, device }], errors: [{ line, reason }], columns }.
 * Tự nhận dấu phân cách (, ; tab) và tiêu đề cột (mã nhân viên/tên đăng nhập, thời điểm hoặc ngày + giờ, loại vào/ra, máy).
 */
function parseDeviceCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const first = lines.find((l) => l.trim()) || '';
  const delim = [',', ';', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; const errors = [];
  let col = null; let start = 0;
  const firstIdx = lines.findIndex((l) => l.trim());
  if (firstIdx >= 0) {
    const head = splitCsvLine(lines[firstIdx], delim).map(normHead);
    const find = (keys) => head.findIndex((h) => keys.includes(h));
    const c = { user: find(HEAD.user), datetime: find(HEAD.datetime), date: find(HEAD.date), time: find(HEAD.time), kind: find(HEAD.kind), device: find(HEAD.device) };
    if (c.user >= 0 && (c.datetime >= 0 || c.date >= 0)) { col = c; start = firstIdx + 1; } else { col = { user: 0, datetime: 1, date: -1, time: -1, kind: 2, device: 3 }; start = firstIdx; }
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const c = splitCsvLine(line, delim);
    const user = (c[col.user] || '').trim();
    let ts = null;
    if (col.datetime >= 0) ts = parseDateTime(c[col.datetime], col.time >= 0 && !/\d:\d/.test(c[col.datetime] || '') ? c[col.time] : undefined);
    else ts = parseDateTime(c[col.date], col.time >= 0 ? c[col.time] : undefined);
    // Không có cột riêng: thử ghép cột 2 + 3 (ngày, giờ)
    if (!ts && col.datetime === 1 && col.date < 0 && c.length >= 3) { const t2 = parseDateTime(c[1], c[2]); if (t2) { ts = t2; } }
    if (!user) { errors.push({ line: i + 1, reason: 'Thiếu mã nhân viên / tên đăng nhập' }); continue; }
    if (!ts) { errors.push({ line: i + 1, reason: `Thời điểm không hợp lệ: “${(c[col.datetime >= 0 ? col.datetime : col.date] || '').slice(0, 40)}”` }); continue; }
    rows.push({ line: i + 1, user, ts, kind: col.kind >= 0 ? parseKind(c[col.kind]) : null, device: col.device >= 0 ? (c[col.device] || '').slice(0, 60) || null : null });
  }
  return { rows, errors, delimiter: delim, columns: col };
}

module.exports = {
  DAY, pad, round2, dayIndex, dateOfIndex, addDays, dow, isDate, isHM, hmToMin, tsToAbs, absToTs, hmOfAbs, monthDays,
  shiftGeometry, shiftLabel, assignPunches, nearAbs, evaluateDay, latenessOf, summarize, dayCode, symbolCode, geoDistance, otSplit,
  ipv4ToInt, normIp, parseIpRules, ipAllowed, unaccent, parseDeviceCsv, parseDateTime, parseKind,
};
