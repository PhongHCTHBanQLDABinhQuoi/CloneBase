'use strict';
/**
 * LỊCH CỦA TÔI (Cổng nhân viên): hợp nhất các mốc thời gian của CHÍNH người dùng từ nhiều phân hệ — chỉ ĐỌC.
 *  - Hạn công việc (tasks), cuộc họp (meetings), nghỉ phép/công tác (timeoff), đặt xe/thiết bị (booking),
 *    sự kiện bảng tin (news), hạn ký điện tử (esign).
 *  - Mỗi nguồn: kiểm module có nạp, bảng tồn tại, tài khoản khách được phép dùng module; lỗi nguồn nào bỏ qua nguồn đó.
 *  - Xuất tệp .ics (RFC 5545, múi giờ Asia/Ho_Chi_Minh) và nguồn đăng ký lịch bằng đường dẫn có mã bí mật.
 */
const { now, today } = require('../../core/http');

const IDENT = /^[a-z_][a-z0-9_]*$/i;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };

const SOURCES = [
  { key: 'tasks', module: 'tasks', label: 'Hạn công việc', tables: ['tasks'] },
  { key: 'meetings', module: 'meetings', label: 'Cuộc họp', tables: ['mt_meetings', 'mt_members'] },
  { key: 'timeoff', module: 'timeoff', label: 'Nghỉ phép, công tác', tables: ['to_requests'] },
  { key: 'booking', module: 'booking', label: 'Đặt xe, thiết bị', tables: ['bk_bookings'] },
  { key: 'news', module: 'news', label: 'Sự kiện bảng tin', tables: ['news_events', 'news_posts'] },
  { key: 'esign', module: 'esign', label: 'Hạn ký điện tử', tables: ['esign_docs', 'esign_signers'] },
];

function createCalendarFeed(ctx) {
  const { db } = ctx;
  const tableExists = (n) => IDENT.test(n) && !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, n);
  const cols = (t) => (IDENT.test(t) ? new Set(db.all(`PRAGMA table_info(${t})`).map((c) => c.name)) : new Set());
  const hasModule = (id) => ctx.modules.some((m) => m.id === id);
  const allowed = (user, mod) => !user.is_guest || (user.allowedModules || []).includes(mod);
  const hasTime = (s) => String(s || '').length > 10 && !/ 00:00(:00)?$/.test(String(s));

  const builders = {
    tasks(user, from, to) {
      const c = cols('tasks');
      const part = tableExists('task_participants') ? ' OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ?)' : '';
      const params = [`${from}`, `${to} 23:59:59`, user.id];
      if (part) params.push(user.id);
      const rows = db.all(`SELECT t.id, t.title, t.status, t.priority, t.due_date ${c.has('start_date') ? ', t.start_date' : ''} FROM tasks t
                           WHERE t.deleted_at IS NULL AND t.status IN ('todo','doing','review') AND t.due_date IS NOT NULL
                             AND t.due_date BETWEEN ? AND ? AND (t.assignee_id = ?${part})
                           ORDER BY t.due_date LIMIT 500`, ...params);
      return rows.map((t) => ({
        uid: `task-${t.id}`, source: 'tasks', title: `Hạn: ${t.title}`, start: t.due_date, end: t.due_date, all_day: !hasTime(t.due_date),
        link: `/tasks/${t.id}`, badge: t.priority === 'urgent' || t.priority === 'high' ? 'Ưu tiên cao' : null,
      }));
    },
    meetings(user, from, to) {
      const ms = ctx.meetingsService;
      const allStaff = user.is_guest ? '' : ' OR m.all_staff = 1';
      const rows = db.all(`SELECT m.* FROM mt_meetings m
                           WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.start_at <= ? AND m.end_at >= ?
                             AND (EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ?) OR m.chair_id = ? OR m.secretary_id = ? OR m.created_by = ?${allStaff})
                           ORDER BY m.start_at LIMIT 500`, `${to} 23:59:59`, `${from} 00:00:00`, user.id, user.id, user.id, user.id);
      const rooms = tableExists('mt_rooms') ? new Map(db.all('SELECT id, name FROM mt_rooms').map((r) => [r.id, r.name])) : new Map();
      return rows.filter((m) => !ms || typeof ms.canView !== 'function' || ms.canView(user, m)).map((m) => ({
        uid: `meeting-${m.id}`, source: 'meetings', title: m.title, start: m.start_at, end: m.end_at, all_day: false,
        location: rooms.get(m.room_id) || m.location || null, link: `/meetings/${m.id}`,
      }));
    },
    timeoff(user, from, to) {
      const rows = db.all(`SELECT id, type_name, kind, from_date, from_part, to_date, to_part, status, location FROM to_requests
                           WHERE user_id = ? AND deleted_at IS NULL AND status IN ('approved','pending') AND from_date <= ? AND to_date >= ?
                           ORDER BY from_date LIMIT 300`, user.id, to, from);
      const partTxt = (p) => (p === 'morning' ? ' (buổi sáng)' : p === 'afternoon' ? ' (buổi chiều)' : '');
      return rows.map((r) => ({
        uid: `timeoff-${r.id}`, source: 'timeoff', title: `${r.type_name}${r.from_date === r.to_date ? partTxt(r.from_part) : ''}${r.status === 'pending' ? ' (chờ duyệt)' : ''}`,
        start: r.from_date, end: r.to_date, all_day: true, location: r.kind === 'business' ? r.location || null : null, link: `/timeoff/${r.id}`,
        badge: r.status === 'pending' ? 'Chờ duyệt' : null,
      }));
    },
    booking(user, from, to) {
      const part = tableExists('bk_participants') ? ' OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ?)' : '';
      const params = [`${to} 23:59:59`, `${from} 00:00:00`, user.id];
      if (part) params.push(user.id);
      const resJoin = tableExists('bk_resources') ? 'LEFT JOIN bk_resources r ON r.id = b.resource_id' : '';
      const rows = db.all(`SELECT b.id, b.title, b.start_at, b.end_at, b.status, b.destination, b.resource_kind${resJoin ? ', r.name AS resource_name' : ''}
                           FROM bk_bookings b ${resJoin}
                           WHERE b.deleted_at IS NULL AND b.status IN ('pending','approved') AND b.start_at <= ? AND b.end_at >= ?
                             AND (b.requester_id = ?${part}) ORDER BY b.start_at LIMIT 300`, ...params);
      return rows.map((b) => ({
        uid: `booking-${b.id}`, source: 'booking', title: `${b.resource_kind === 'vehicle' ? 'Đi xe' : 'Mượn thiết bị'}${b.resource_name ? ` ${b.resource_name}` : ''}: ${b.title}${b.status === 'pending' ? ' (chờ duyệt)' : ''}`,
        start: b.start_at, end: b.end_at, all_day: false, location: b.destination || null, link: `/booking/${b.id}`, badge: b.status === 'pending' ? 'Chờ duyệt' : null,
      }));
    },
    news(user, from, to) {
      const svc = ctx.newsService;
      let vis = { where: `p.status = 'published' AND p.audience = 'all'`, params: [] };
      if (svc && typeof svc.visibleWhere === 'function') vis = svc.visibleWhere(user, now());
      const rows = db.all(`SELECT e.post_id, e.start_at, e.end_at, e.location, p.title FROM news_events e JOIN news_posts p ON p.id = e.post_id
                           WHERE e.deleted_at IS NULL AND e.cancelled_at IS NULL AND p.deleted_at IS NULL AND e.start_at BETWEEN ? AND ? AND ${vis.where}
                           ORDER BY e.start_at LIMIT 300`, `${from} 00:00:00`, `${to} 23:59:59`, ...vis.params);
      return rows.map((e) => ({
        uid: `news-${e.post_id}`, source: 'news', title: e.title, start: e.start_at, end: e.end_at || e.start_at, all_day: !hasTime(e.start_at),
        location: e.location || null, link: `/news/${e.post_id}`,
      }));
    },
    esign(user, from, to) {
      const rows = db.all(`SELECT d.id, d.title, d.due_date, s.status FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id
                           WHERE s.user_id = ? AND s.status IN ('pending','waiting') AND d.status = 'pending' AND d.deleted_at IS NULL
                             AND d.due_date IS NOT NULL AND d.due_date BETWEEN ? AND ? ORDER BY d.due_date LIMIT 300`, user.id, from, `${to} 23:59:59`);
      return rows.map((d) => ({
        uid: `esign-${d.id}`, source: 'esign', title: `Hạn ký: ${d.title}`, start: d.due_date, end: d.due_date, all_day: !hasTime(d.due_date),
        link: `/esign/${d.id}`, badge: d.status === 'pending' ? 'Đến lượt ký' : null,
      }));
    },
  };

  /** Các mục lịch của người dùng trong [from, to]; only: danh sách key nguồn cần lấy (null = tất cả). */
  function items(user, from, to, only = null) {
    const out = []; const sources = [];
    for (const s of SOURCES) {
      const available = hasModule(s.module) && allowed(user, s.module) && s.tables.every(tableExists);
      const info = { key: s.key, label: s.label, available, count: 0 };
      sources.push(info);
      if (!available || (only && !only.includes(s.key))) continue;
      try {
        const list = builders[s.key](user, from, to);
        info.count = list.length;
        out.push(...list);
      } catch (e) {
        console.error(`[portal/calendar] ${s.key}:`, e.message);
        info.error = 'Không đọc được dữ liệu của phân hệ này';
      }
    }
    out.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    return { items: out, sources };
  }

  // ------------------------------------------------------------ Tệp iCalendar (.ics)
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  /** Gấp dòng dài hơn 75 byte (RFC 5545 mục 3.1). */
  function fold(line) {
    const buf = Buffer.from(line, 'utf8');
    if (buf.length <= 75) return line;
    const parts = []; let cur = ''; let len = 0;
    for (const ch of line) {
      const b = Buffer.byteLength(ch, 'utf8');
      if (len + b > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; len = 0; }
      cur += ch; len += b;
    }
    parts.push(cur);
    return parts.join('\r\n ');
  }
  const dt = (s) => String(s).replace(/[-:]/g, '').replace(' ', 'T').slice(0, 15).padEnd(15, '0');
  const dOnly = (s) => String(s).slice(0, 10).replace(/-/g, '');
  const utcStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  function ics(list, { name = 'Lịch của tôi' } = {}) {
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ban QLDA DTXD phuong Binh Quoi//He thong Quan tri Dieu hanh//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
      'BEGIN:VTIMEZONE', 'TZID:Asia/Ho_Chi_Minh', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'TZNAME:ICT', 'END:STANDARD', 'END:VTIMEZONE'];
    const stamp = utcStamp();
    for (const it of list) {
      L.push('BEGIN:VEVENT', `UID:${it.uid}@qtdh-binhquoi`, `DTSTAMP:${stamp}`);
      if (it.all_day) {
        L.push(`DTSTART;VALUE=DATE:${dOnly(it.start)}`, `DTEND;VALUE=DATE:${dOnly(addDays(String(it.end || it.start).slice(0, 10), 1))}`);
      } else {
        const end = it.end && String(it.end) > String(it.start) ? it.end : it.start;
        L.push(`DTSTART;TZID=Asia/Ho_Chi_Minh:${dt(it.start)}`, `DTEND;TZID=Asia/Ho_Chi_Minh:${dt(end)}`);
      }
      L.push(`SUMMARY:${esc(it.title)}`);
      if (it.location) L.push(`LOCATION:${esc(it.location)}`);
      const url = it.link && ctx.mail ? ctx.mail.linkFor(it.link) : null;
      if (url) L.push(`URL:${esc(url)}`);
      L.push(`CATEGORIES:${esc((SOURCES.find((s) => s.key === it.source) || {}).label || it.source)}`);
      L.push('END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return `${L.map(fold).join('\r\n')}\r\n`;
  }

  /** Khoảng mặc định cho nguồn đăng ký lịch: 60 ngày trước đến 365 ngày sau. */
  const feedRange = () => ({ from: addDays(today(), -60), to: addDays(today(), 365) });
  return { SOURCES, items, ics, feedRange };
}

module.exports = { createCalendarFeed, CALENDAR_SOURCES: SOURCES };
