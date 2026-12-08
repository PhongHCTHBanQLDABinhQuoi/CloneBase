'use strict';
/**
 * Module LỊCH HỌP & LỊCH CÔNG TÁC TUẦN:
 *  phòng họp (chặn trùng lịch), cuộc họp/sự kiện lịch công tác (giao ban, chuyên đề, họp phòng, làm việc với đơn vị ngoài,
 *  tiếp công dân, Lễ chào cờ đầu tuần, công tác ngoài cơ quan), mời – phản hồi tham dự, nhắc trước 30 phút,
 *  điểm danh (dữ liệu chấm điểm KPI theo Hướng dẫn Điều 4 1.a(iii) QĐ 09/QĐ-BQLDA-HCTH), biên bản, kết luận → giao việc,
 *  lịch công tác tuần của Ban (xem, in, xuất CSV); cuộc họp lặp lại (chuỗi họp định kỳ — xem series.js).
 */
const { makeService, KINDS, PERM, LATE_THRESHOLD } = require('./service');
const { buildRoutes, fmtDT } = require('./routes');
const { makeSeriesService, buildSeriesRoutes } = require('./series');
const { now, today } = require('../../core/http');
const EXT = require('./ext');

/**
 * Hàm liên module (dùng cho module Đánh giá KPI):
 * các lượt đến muộn ≥ 15 phút hoặc vắng KHÔNG có lý do (excused = false) của một người trong khoảng ngày [from, to].
 * kind = 'flag_ceremony' đối với Lễ chào cờ đầu tuần (trừ 1,0 điểm/lần vắng); họp khác: muộn ≥15' trừ 0,5đ, vắng trừ 1,0đ.
 * opts.includeExcused = true để lấy cả các lượt có lý do (excused = true) phục vụ hiển thị.
 */
function attendanceViolations(ctx, userId, from, to, opts = {}) {
  const rows = ctx.db.all(`SELECT m.id AS meeting_id, substr(m.start_at, 1, 10) AS date, m.title, m.kind, x.attendance AS status,
                             x.late_minutes, x.excused, x.attendance_note AS note
                           FROM mt_members x JOIN mt_meetings m ON m.id = x.meeting_id
                           WHERE x.user_id = ? AND m.deleted_at IS NULL AND m.status <> 'cancelled'
                             AND substr(m.start_at, 1, 10) BETWEEN ? AND ?
                             AND ((x.attendance = 'late' AND COALESCE(x.late_minutes, 0) >= ?) OR x.attendance = 'absent')
                             ${opts.includeExcused ? '' : 'AND COALESCE(x.excused, 0) = 0'}
                           ORDER BY m.start_at`, userId, String(from).slice(0, 10), String(to).slice(0, 10), LATE_THRESHOLD);
  return rows.map((r) => ({
    meeting_id: r.meeting_id, date: r.date, title: r.title, kind: r.kind, status: r.status,
    late_minutes: r.status === 'late' ? r.late_minutes : null, excused: !!r.excused, note: r.note || null,
  }));
}

module.exports = {
  id: 'meetings',
  name: 'Lịch họp – Lịch công tác',
  icon: 'calendar',
  order: 35,
  nav: [{ path: '/meetings', label: 'Lịch họp – Lịch tuần', icon: 'calendar', order: 35 }],
  permissions: [
    { code: PERM.rooms, name: 'Quản lý danh mục phòng họp' },
    { code: PERM.viewAll, name: 'Xem toàn bộ lịch họp của cơ quan' },
    { code: PERM.fixed, name: 'Tạo lịch họp cố định hằng tuần của cơ quan' },
    { code: EXT.PERM_X.templates, name: 'Quản lý mẫu Word giấy mời, biên bản, thông báo kết luận cuộc họp' },
    { code: EXT.PERM_X.stats, name: 'Xem thống kê họp toàn cơ quan (số cuộc, giờ họp, tỷ lệ tham dự, việc sau họp)' },
  ],
  roleDefaults: {
    director: [PERM.viewAll, EXT.PERM_X.stats],
    manager: [PERM.rooms],
    clerk: [PERM.rooms, EXT.PERM_X.templates],
    hr: [EXT.PERM_X.stats, EXT.PERM_X.templates], staff: [],
  },
  KINDS,
  attendanceViolations,
  /** Bàn giao khi nhân sự nghỉ/điều chuyển: cuộc họp sắp tới do người A chủ trì/thư ký, chuỗi họp định kỳ, yêu cầu chuẩn bị. */
  handover: EXT.handover,
  /** Tác vụ sinh lần họp của các cuộc họp lặp lại (giống tác vụ hằng ngày) — gọi trực tiếp: module.generateSeries(ctx). */
  generateSeries: (ctx, opts) => ctx.meetingsSeries.generateAll(opts),

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS mt_rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, capacity INTEGER, location TEXT, equipment TEXT,
  active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS mt_meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'topic',
  start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  room_id INTEGER, location TEXT,
  chair_id INTEGER, chair_text TEXT, secretary_id INTEGER, department_id INTEGER,
  guests TEXT, agenda TEXT, participants_text TEXT,
  in_week_schedule INTEGER NOT NULL DEFAULT 0, all_staff INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled', cancel_reason TEXT, cancelled_by INTEGER, cancelled_at TEXT,
  minutes TEXT, minutes_by INTEGER, minutes_at TEXT, conclusion_notice TEXT,
  reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_time ON mt_meetings(start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_mt_room ON mt_meetings(room_id, start_at);
CREATE TABLE IF NOT EXISTS mt_members (
  meeting_id INTEGER NOT NULL REFERENCES mt_meetings(id), user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  response TEXT NOT NULL DEFAULT 'pending', response_note TEXT, responded_at TEXT,
  attendance TEXT, late_minutes INTEGER, excused INTEGER NOT NULL DEFAULT 0, attendance_note TEXT, checked_by INTEGER, checked_at TEXT,
  PRIMARY KEY (meeting_id, user_id));
CREATE INDEX IF NOT EXISTS idx_mt_members_user ON mt_members(user_id);
CREATE TABLE IF NOT EXISTS mt_conclusions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL REFERENCES mt_meetings(id),
  content TEXT NOT NULL, assignee_id INTEGER, due_date TEXT, task_id INTEGER, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_concl ON mt_conclusions(meeting_id);
CREATE TABLE IF NOT EXISTS mt_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_hist ON mt_history(meeting_id);
`,
  }, {
    // Cuộc họp lặp lại: chuỗi (mẫu + quy tắc), lần họp gắn series_id/series_date (khóa duy nhất chống sinh trùng),
    // các lần bị trùng phòng (báo cáo, không chặn cả chuỗi)
    id: '002_series',
    sql: `
CREATE TABLE IF NOT EXISTS mt_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'topic',
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  room_id INTEGER, location TEXT,
  chair_id INTEGER, chair_text TEXT, secretary_id INTEGER, department_id INTEGER,
  guests TEXT, agenda TEXT, participants_text TEXT,
  in_week_schedule INTEGER NOT NULL DEFAULT 0, all_staff INTEGER NOT NULL DEFAULT 0,
  member_ids TEXT, member_dept_ids TEXT, member_roles TEXT,
  freq TEXT NOT NULL, interval_n INTEGER NOT NULL DEFAULT 1, weekdays TEXT,
  monthly_mode TEXT, month_day INTEGER, nth INTEGER, nth_weekday INTEGER,
  start_date TEXT NOT NULL, end_mode TEXT NOT NULL DEFAULT 'never', until_date TEXT, count_limit INTEGER,
  skip_holidays INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active', generated_until TEXT,
  paused_at TEXT, paused_by INTEGER, pause_reason TEXT,
  ended_at TEXT, ended_by INTEGER, end_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_series_status ON mt_series(status);
ALTER TABLE mt_meetings ADD COLUMN series_id INTEGER;
ALTER TABLE mt_meetings ADD COLUMN series_date TEXT;
ALTER TABLE mt_meetings ADD COLUMN series_detached INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS ux_mt_series_occ ON mt_meetings(series_id, series_date);
CREATE TABLE IF NOT EXISTS mt_series_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, series_id INTEGER NOT NULL, meeting_id INTEGER NOT NULL, date TEXT,
  kind TEXT NOT NULL DEFAULT 'room_conflict', detail TEXT, conflict_meeting_id INTEGER,
  created_at TEXT, resolved_at TEXT, resolved_note TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_series_issues ON mt_series_issues(series_id, resolved_at);
CREATE INDEX IF NOT EXISTS idx_mt_series_issues_m ON mt_series_issues(meeting_id);
`,
  }, {
    // Đợt 3: chương trình họp, chuẩn bị trước, ghi chú, biểu quyết, quy trình kết luận, khách mời qua thư, mẫu .docx
    id: '003_agenda_polls_conclusion',
    sql: EXT.MIGRATION_SQL,
  }],

  seed(ctx) {
    const t = now();
    if (ctx.db.value('SELECT COUNT(*) FROM mt_rooms') > 0) return;
    [
      ['Phòng họp lớn', 30, 'Trụ sở Ban QLDA', 'Máy chiếu, màn chiếu, âm thanh, thiết bị họp trực tuyến'],
      ['Phòng họp nhỏ', 12, 'Trụ sở Ban QLDA', 'Tivi trình chiếu'],
      ['Phòng tiếp công dân', 8, 'Tầng trệt, trụ sở Ban QLDA', 'Bàn tiếp dân, sổ tiếp công dân'],
    ].forEach(([name, capacity, location, equipment], i) => {
      ctx.db.insert('mt_rooms', { name, capacity, location, equipment, active: 1, sort_order: i, created_at: t, updated_at: t });
    });
    if (ctx.settings.get('meetings.remind_minutes', null) === null) ctx.settings.set('meetings.remind_minutes', 30);
    // Lịch họp cố định hằng tuần (thứ Hai): Chào cờ 07:15, Họp cơ quan 07:30, Họp cán bộ quản lý 09:00 — cài đặt mới
    const r = makeSeriesService(ctx, makeService(ctx)).ensureFixedWeekly(null, { notifyMembers: false });
    if (r.created.length) console.log(`[meetings] Đã tạo lịch họp cố định hằng tuần: ${r.created.map((x) => `${x.title} (${x.meetings} lần)`).join(', ')}`);
  },

  init(ctx) {
    const { db, entities, scheduler, notify } = ctx;
    const svc = makeService(ctx);
    ctx.meetingsService = svc;
    const series = makeSeriesService(ctx, svc);
    ctx.meetingsSeries = series;
    const reg = (type, extra = {}) => entities.register(type, {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      title: (id) => (svc.get(id) || {}).title || 'Cuộc họp',
      link: (id) => `/meetings/${id}`,
      watchers: (id) => svc.watchers(id),
      ...extra,
    });
    reg('meeting', {
      canComment: (user, id) => { const m = svc.get(id); return !!m && (svc.canManage(user, m) || svc.isMember(id, user.id)); },
      canAttach: (user, id) => { const m = svc.get(id); return !!m && (svc.canManage(user, m) || svc.isMember(id, user.id)); },
      canDeleteFile: (user, id) => svc.canManage(user, svc.get(id)),
    });
    // Mẫu Word (.docx) giấy mời, biên bản, thông báo kết luận: ai đăng nhập cũng tải được mẫu; chỉ người có quyền quản lý mẫu được xóa
    entities.register('meeting_template', {
      canView: () => true, canComment: () => false, canAttach: () => false,
      canDeleteFile: (user) => ctx.rbac.can(user, EXT.PERM_X.templates),
      title: (id) => (ctx.db.get('SELECT name FROM mt_doc_templates WHERE id = ?', id) || {}).name || 'Mẫu văn bản cuộc họp',
      link: () => '/meetings?tab=stats', watchers: () => [],
    });
    reg('meeting_minutes', {
      canComment: () => false,
      canAttach: (user, id) => svc.canManage(user, svc.get(id)),
      canDeleteFile: (user, id) => svc.canManage(user, svc.get(id)),
    });

    // Nhắc họp trước N phút (mặc định 30) — kiểm tra mỗi 5 phút, đánh dấu reminded_at để không gửi trùng
    scheduler.every('meetings.remind', 5 * 60 * 1000, () => {
      const mins = Number(ctx.settings.get('meetings.remind_minutes', 30)) || 30;
      const n = now();
      const lim = now(new Date(Date.now() + mins * 60000));
      const rows = db.all(`SELECT m.*, r.name AS room_name FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id
                           WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND m.reminded_at IS NULL AND m.start_at > ? AND m.start_at <= ?`, n, lim);
      for (const m of rows) {
        const ch = db.run('UPDATE mt_meetings SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL', now(), m.id).changes;
        if (!ch) continue;
        notify.send(svc.memberIds(m.id, { excludeDeclined: true }), {
          type: 'meeting.remind', title: `Nhắc họp lúc ${m.start_at.slice(11, 16)}: ${m.title}`.slice(0, 300),
          body: `${KINDS[m.kind] || ''}, ${m.room_name || m.location || ''}`, link: `/meetings/${m.id}`, entity: 'meeting', entityId: m.id,
        });
      }
    });

    // Cuộc họp lặp lại: mỗi ngày bổ sung các lần họp trong 8 tuần tới, gỡ lần trùng ngày lễ mới, bố trí lại phòng khi trống
    scheduler.daily('meetings.series_generate', '00:20', () => {
      const st = series.generateAll();
      if (st.created || st.removed || st.healed || st.ended) {
        console.log(`[meetings] Họp lặp lại: +${st.created} lần, gỡ ${st.removed}, bố trí lại phòng ${st.healed}, kết thúc ${st.ended} chuỗi, trùng phòng ${st.conflicts.length}`);
      }
    });
  },

  routes(r, ctx) {
    buildSeriesRoutes(r, ctx, ctx.meetingsService, ctx.meetingsSeries); // khai báo trước /:id
    EXT.buildExtRoutes(r, ctx, ctx.meetingsService); // đợt 3: thống kê, mẫu, chương trình, chuẩn bị, ghi chú, biểu quyết, kết luận, khách mời
    buildRoutes(r, ctx, ctx.meetingsService);
  },

  summary(ctx, user) {
    const { db } = ctx;
    const svc = ctx.meetingsService;
    const td = today();
    const n = now();
    const todayCount = db.value(`SELECT COUNT(*) FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ?
                                 WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline'
                                 AND substr(m.start_at, 1, 10) <= ? AND substr(m.end_at, 1, 10) >= ?`, user.id, td, td);
    const invites = db.value(`SELECT COUNT(*) FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ?
                              WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response = 'pending' AND m.end_at >= ?`, user.id, n);
    const limit = now(new Date(Date.now() + 7 * 86400000));
    const { where, params } = svc.visibleWhere(user, 'm');
    const upcoming = db.all(`SELECT m.*, r.name AS room_name FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id
                             WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ? AND m.start_at <= ? AND ${where}
                             AND (m.in_week_schedule = 1 OR m.created_by = ? OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ? AND x.response <> 'decline'))
                             ORDER BY m.start_at LIMIT 8`, n, limit, ...params, user.id, user.id);
    let prepOpen = 0; let conclPending = 0;
    try {
      prepOpen = db.value(`SELECT COUNT(*) FROM mt_prep_items p JOIN mt_meetings m ON m.id = p.meeting_id WHERE p.deleted_at IS NULL AND p.status <> 'done' AND p.user_id = ?
                            AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ?`, user.id, n);
      conclPending = db.value(`SELECT COUNT(*) FROM mt_meetings m WHERE m.deleted_at IS NULL AND m.concl_status = 'submitted' AND COALESCE(m.chair_id, m.created_by) = ?`, user.id);
    } catch (_) { /* bảng đợt 3 chưa có */ }
    return {
      cards: [
        { label: 'Cuộc họp hôm nay của tôi', value: todayCount, link: '/meetings?tab=mine', tone: 'cyan', icon: 'calendar' },
        ...(invites ? [{ label: 'Lời mời họp chờ phản hồi', value: invites, link: '/meetings?tab=mine', tone: 'orange', icon: 'bell' }] : []),
        ...(prepOpen ? [{ label: 'Nội dung cần chuẩn bị trước cuộc họp', value: prepOpen, link: '/meetings?tab=mine', tone: 'orange', icon: 'clipboard' }] : []),
        ...(conclPending ? [{ label: 'Kết luận cuộc họp chờ tôi phê duyệt', value: conclPending, link: '/meetings?tab=mine', tone: 'violet', icon: 'check-square' }] : []),
      ],
      lists: [{
        title: 'Lịch họp sắp tới', link: '/meetings', icon: 'calendar', emptyText: 'Không có lịch họp trong 7 ngày tới',
        items: upcoming.map((m) => ({
          title: m.title, link: `/meetings/${m.id}`,
          subtitle: `${fmtDT(m.start_at)}, ${m.room_name || m.location || ''}`,
          badge: m.start_at.slice(0, 10) === td ? 'Hôm nay' : KINDS[m.kind], badgeColor: m.start_at.slice(0, 10) === td ? 'red' : (m.kind === 'flag_ceremony' ? 'red' : 'blue'),
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.meetingsService;
    const { where, params } = svc.visibleWhere(user, 'm');
    return ctx.db.all(`SELECT m.id, m.title, m.start_at, m.kind, m.status FROM mt_meetings m WHERE m.deleted_at IS NULL AND ${where}
                       AND (m.title LIKE ? OR m.agenda LIKE ? OR m.location LIKE ?) ORDER BY m.start_at DESC LIMIT 10`,
    ...params, `%${q}%`, `%${q}%`, `%${q}%`)
      .map((m) => ({ type: 'Cuộc họp', title: m.title, subtitle: `${fmtDT(m.start_at)}, ${KINDS[m.kind] || ''}${m.status === 'cancelled' ? ', Đã hủy' : ''}`, link: `/meetings/${m.id}` }));
  },
};
