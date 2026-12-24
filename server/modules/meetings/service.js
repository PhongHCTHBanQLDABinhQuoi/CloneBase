'use strict';
/**
 * Nghiệp vụ dùng chung module Lịch họp: quyền xem/quản lý, thành viên, trùng lịch phòng/thành viên, lịch sử.
 */
const { now, badRequest } = require('../../core/http');

const KINDS = {
  weekly_briefing: 'Giao ban tuần', topic: 'Họp chuyên đề', dept: 'Họp phòng', external: 'Làm việc với đơn vị ngoài',
  citizen: 'Tiếp công dân', flag_ceremony: 'Lễ chào cờ đầu tuần', business_trip: 'Công tác ngoài cơ quan',
};
const KIND_COLOR = { weekly_briefing: '', topic: '', dept: 'green', external: 'orange', citizen: 'green', flag_ceremony: 'red', business_trip: 'gray' };
const RESPONSE = { pending: 'Chưa phản hồi', accept: 'Tham dự', decline: 'Không tham dự' };
const ATTENDANCE = { present: 'Có mặt', late: 'Đến muộn', absent: 'Vắng' };
const PERM = { rooms: 'meetings.rooms.manage', viewAll: 'meetings.view_all', fixed: 'meetings.fixed_schedule' };
const LATE_THRESHOLD = 15; // phút — Hướng dẫn Điều 4 1.a(iii) QĐ 09/QĐ-BQLDA-HCTH
/** Tiền tố địa điểm tự ghi cho lần họp lặp lại bị trùng phòng (chưa bố trí được phòng). */
const NO_ROOM = 'Chưa bố trí phòng';
/**
 * Dòng lịch sử mang nội dung kết luận/giao việc từ kết luận: người không được xem kết luận chỉ thấy nhãn chung.
 * Che lúc XUẤT (không đổi dữ liệu đã ghi) nên các dòng cũ cũng được che.
 */
const HIST_CONCL_LABEL = new Map([['conclusion', 'cập nhật kết luận cuộc họp'], ['assign', 'giao việc từ kết luận cuộc họp']]);
const maskConclHistory = (rows) => (rows || []).map((h) => (HIST_CONCL_LABEL.has(h.action) ? { ...h, text: HIST_CONCL_LABEL.get(h.action) } : h));

const uniq = (a) => [...new Set((a || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];

function makeService(ctx) {
  const { db, rbac } = ctx;
  const get = (id) => (id ? db.get('SELECT * FROM mt_meetings WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getRoom = (id) => (id ? db.get('SELECT * FROM mt_rooms WHERE id = ? AND deleted_at IS NULL', id) : null);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const memberIds = (mid, { excludeDeclined = false } = {}) => db.all(
    `SELECT user_id FROM mt_members WHERE meeting_id = ? ${excludeDeclined ? "AND response <> 'decline'" : ''}`, mid).map((r) => r.user_id);
  const isMember = (mid, uid) => !!db.get('SELECT 1 FROM mt_members WHERE meeting_id = ? AND user_id = ?', mid, uid);

  function visibleWhere(user, a = 'm') {
    if (rbac.can(user, PERM.viewAll)) return { where: '1=1', params: [] };
    const u = user.id;
    return {
      where: `(${a}.in_week_schedule = 1 OR ${a}.created_by = ? OR ${a}.chair_id = ? OR ${a}.secretary_id = ?
              OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = ${a}.id AND x.user_id = ?))`,
      params: [u, u, u, u],
    };
  }
  function canView(user, m) {
    if (!m || !user) return false;
    if (rbac.can(user, PERM.viewAll) || m.in_week_schedule) return true;
    return [m.created_by, m.chair_id, m.secretary_id].includes(user.id) || isMember(m.id, user.id);
  }
  /** Người tổ chức: người tạo, chủ trì, thư ký (và quản trị). */
  const canManage = (user, m) => !!m && (rbac.isAdmin(user) || [m.created_by, m.chair_id, m.secretary_id].includes(user.id));
  const watchers = (mid) => { const m = get(mid); return m ? uniq([m.created_by, m.chair_id, m.secretary_id, ...memberIds(mid)]) : []; };

  function hist(mid, uid, action, text) {
    db.run('INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', mid, uid || null, action, String(text || '').slice(0, 2000), now());
  }
  /** Toàn thể viên chức, người lao động đang làm việc (có phòng ban). */
  const allStaff = () => db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IS NOT NULL`).map((r) => r.id);
  const deptMembers = (deptIds) => {
    const ids = uniq(deptIds);
    if (!ids.length) return [];
    return db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.id);
  };

  /** Phòng họp đã có lịch trùng khoảng thời gian. */
  function roomConflict(roomId, start, end, excludeId = 0) {
    if (!roomId) return null;
    const m = db.get(`SELECT m.id, m.title, m.start_at, m.end_at, u.full_name AS chair_name FROM mt_meetings m LEFT JOIN users u ON u.id = m.chair_id
                   WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id = ? AND m.id <> ? AND m.start_at < ? AND m.end_at > ?
                   ORDER BY m.start_at LIMIT 1`, roomId, excludeId || 0, end, start);
    if (m) return m;
    // Phòng họp còn có thể đã được giữ qua phân hệ Đặt lịch tài nguyên (booking) — chặn trùng hai chiều
    const bk = ctx.bookingService && typeof ctx.bookingService.conflicts === 'function'
      ? ctx.bookingService.conflicts('room', roomId, start, end).bookings[0] : null;
    return bk ? { id: 0, booking_id: bk.id, title: `Lượt đặt phòng “${bk.title}”`, start_at: bk.start_at, end_at: bk.end_at, chair_name: bk.requester_name } : null;
  }
  /** Thành viên bị trùng lịch với cuộc họp khác (chỉ cảnh báo). */
  function memberConflicts(userIds, start, end, excludeId = 0) {
    const ids = uniq(userIds);
    if (!ids.length) return [];
    return db.all(`SELECT x.user_id, u.full_name AS user_name, m.id AS meeting_id, m.title, m.start_at, m.end_at FROM mt_members x
                   JOIN mt_meetings m ON m.id = x.meeting_id JOIN users u ON u.id = x.user_id
                   WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.id <> ? AND m.start_at < ? AND m.end_at > ?
                   AND x.response <> 'decline' AND x.user_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.full_name, m.start_at`,
    excludeId || 0, end, start, ...ids);
  }
  /**
   * Kết quả trùng lịch trả cho người gọi — dùng CHUNG cho /check và warnings[] khi tạo/sửa.
   * Cuộc họp người gọi không được xem: chỉ còn "ai/phòng nào bận từ…đến…" (không tiêu đề, mã cuộc họp, chủ trì).
   */
  function shapeMemberConflicts(user, list) {
    const seen = new Map();
    const vis = (mid) => { if (!seen.has(mid)) seen.set(mid, canView(user, get(mid))); return seen.get(mid); };
    return (list || []).map((x) => (vis(x.meeting_id)
      ? { user_id: x.user_id, user_name: x.user_name, meeting_id: x.meeting_id, title: x.title, start_at: x.start_at, end_at: x.end_at }
      : { user_id: x.user_id, user_name: x.user_name, meeting_id: null, title: 'Lịch khác', start_at: x.start_at, end_at: x.end_at }));
  }
  function shapeRoomConflict(user, rc) {
    if (!rc) return null;
    return rc.booking_id || canView(user, get(rc.id))
      ? { id: rc.id, booking_id: rc.booking_id || null, title: rc.title, start_at: rc.start_at, end_at: rc.end_at, chair_name: rc.chair_name == null ? null : rc.chair_name }
      : { id: null, booking_id: null, title: 'Đã có lịch', start_at: rc.start_at, end_at: rc.end_at, chair_name: null };
  }
  function checkTimes(start, end) {
    if (!start || !end || start.length < 16 || end.length < 16) throw badRequest('Cần nhập đầy đủ ngày giờ bắt đầu và kết thúc');
    if (end <= start) throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    if (end.slice(0, 10) !== start.slice(0, 10) && new Date(end.replace(' ', 'T')) - new Date(start.replace(' ', 'T')) > 31 * 86400000) {
      throw badRequest('Một sự kiện không kéo dài quá 31 ngày');
    }
  }
  /** Nhãn "Thành phần" hiển thị trên lịch công tác tuần. */
  function participantsLabel(m, members) {
    if (m.participants_text) return m.participants_text;
    if (m.all_staff) return 'Toàn thể viên chức, người lao động';
    const names = (members || []).filter((x) => x.role === 'member').map((x) => x.user_name);
    const txt = names.length > 8 ? `${names.slice(0, 8).join(', ')} và ${names.length - 8} người khác` : names.join(', ');
    return [txt, m.guests ? `Khách mời: ${m.guests.replace(/\s*\n\s*/g, '; ')}` : ''].filter(Boolean).join('. ');
  }

  return {
    get, getRoom, nameOf, memberIds, isMember, visibleWhere, canView, canManage, watchers, hist, allStaff, deptMembers,
    roomConflict, memberConflicts, shapeMemberConflicts, shapeRoomConflict, checkTimes, participantsLabel, uniq,
  };
}

module.exports = { makeService, KINDS, KIND_COLOR, RESPONSE, ATTENDANCE, PERM, LATE_THRESHOLD, NO_ROOM, uniq, maskConclHistory };
