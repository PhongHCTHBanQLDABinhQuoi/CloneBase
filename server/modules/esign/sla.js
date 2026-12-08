'use strict';
/**
 * Tính thời gian theo GIỜ LÀM VIỆC cho SLA ký điện tử.
 * Giờ làm việc mặc định theo Nội quy cơ quan: sáng 07:30–11:30, chiều 13:00–17:00 (8 giờ/ngày), Thứ Hai – Thứ Sáu,
 * trừ ngày lễ (ctx.calendar). Cấu hình: settings esign.work_hours = "07:30-11:30,13:00-17:00".
 */
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DEFAULT_WORK = '07:30-11:30,13:00-17:00';

/** "07:30-11:30,13:00-17:00" → [[450, 690], [780, 1020]] (phút trong ngày). */
function parseWork(spec) {
  const out = [];
  for (const part of String(spec || DEFAULT_WORK).split(',')) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]) * 60 + Number(m[2]); const b = Number(m[3]) * 60 + Number(m[4]);
    if (a < b && b <= 24 * 60) out.push([a, b]);
  }
  out.sort((x, y) => x[0] - y[0]);
  return out.length ? out : parseWork(DEFAULT_WORK);
}
const toDate = (s) => (s instanceof Date ? new Date(s.getTime()) : new Date(String(s).replace(' ', 'T')));
const dayStart = (d) => { const x = new Date(d.getTime()); x.setHours(0, 0, 0, 0); return x; };

function makeSla(calendar, spec) {
  const ranges = parseWork(spec);
  const perDay = ranges.reduce((s, [a, b]) => s + (b - a), 0);
  let hs = null; let hsAt = 0;
  const holidays = () => { if (!hs || Date.now() - hsAt > 60000) { try { hs = calendar.holidaySet(); } catch (_) { hs = new Set(); } hsAt = Date.now(); } return hs; };
  const isWork = (d) => { try { return calendar.isWorkingDay(ymd(d), holidays()); } catch (_) { const w = d.getDay(); return w !== 0 && w !== 6; } };

  /** Cộng số phút làm việc vào thời điểm bắt đầu → Date. */
  function addMinutes(start, minutes) {
    let left = Math.max(0, Math.round(minutes));
    let cur = toDate(start);
    for (let guard = 0; guard < 800; guard++) {
      if (isWork(cur)) {
        const base = dayStart(cur);
        const m = cur.getHours() * 60 + cur.getMinutes() + cur.getSeconds() / 60;
        for (const [a, b] of ranges) {
          if (m >= b) continue;
          const from = Math.max(m, a);
          const avail = b - from;
          if (left <= avail) return new Date(base.getTime() + (from + left) * 60000);
          left -= avail;
        }
      }
      cur = dayStart(cur); cur.setDate(cur.getDate() + 1);
    }
    return cur;
  }
  /** Số phút làm việc giữa hai thời điểm (a ≤ b). */
  function between(a, b) {
    let x = toDate(a); const y = toDate(b);
    if (!(x < y)) return 0;
    let total = 0;
    for (let guard = 0; guard < 4000 && x < y; guard++) {
      const base = dayStart(x);
      if (isWork(x)) {
        const m0 = x.getHours() * 60 + x.getMinutes() + x.getSeconds() / 60;
        const sameDay = ymd(x) === ymd(y);
        const m1 = sameDay ? y.getHours() * 60 + y.getMinutes() + y.getSeconds() / 60 : 24 * 60;
        for (const [a2, b2] of ranges) total += Math.max(0, Math.min(b2, m1) - Math.max(a2, m0));
      }
      x = base; x.setDate(x.getDate() + 1);
    }
    return Math.round(total);
  }
  return { addMinutes, between, perDay, ranges };
}

module.exports = { makeSla, parseWork, DEFAULT_WORK };
