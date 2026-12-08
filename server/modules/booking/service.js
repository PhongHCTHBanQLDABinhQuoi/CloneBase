'use strict';
/**
 * Nghiệp vụ module ĐẶT LỊCH TÀI NGUYÊN: tài nguyên (xe công, thiết bị ở bảng bk_resources; phòng họp đọc từ mt_rooms
 * của module Lịch họp — không tạo bảng phòng riêng), quyền duyệt, kiểm tra trùng lịch (lượt đặt + cuộc họp đã đặt phòng).
 */
const { now, badRequest } = require('../../core/http');

const PERM = { manage: 'booking.manage' };
const KINDS = { vehicle: 'Xe công', equipment: 'Thiết bị', room: 'Phòng họp' };
const STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', cancelled: 'Đã hủy', completed: 'Đã hoàn thành' };
/** Trạng thái chiếm lịch tài nguyên (đang giữ chỗ hoặc đã dùng). */
const BUSY = ['pending', 'approved', 'completed'];
const EQUIPMENT_CATEGORIES = ['Máy chiếu', 'Máy ảnh', 'Máy quay phim', 'Thiết bị đo đạc', 'Máy tính xách tay', 'Thiết bị âm thanh', 'Khác'];
const MAX_DAYS = 31;

const uniq = (a) => [...new Set((a || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
const pad = (n) => String(n).padStart(2, '0');
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const hm = (s) => (s ? String(s).slice(11, 16) : '');
/** “08:00–11:30 ngày 07/12/2026” hoặc “08:00 07/12 – 17:00 09/12/2026”. */
function describeRange(start, end) {
  if (!start || !end) return '';
  if (start.slice(0, 10) === end.slice(0, 10)) return `${hm(start)}–${hm(end)} ngày ${fmtD(start)}`;
  return `${hm(start)} ${fmtD(start)} đến ${hm(end)} ${fmtD(end)}`;
}
const toDate = (s) => new Date(String(s).replace(' ', 'T'));
const hoursBetween = (a, b) => Math.max(0, (toDate(b) - toDate(a)) / 3600000);

function makeService(ctx) {
  const { db, rbac, settings } = ctx;

  const tableExists = (name) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);
  const hasRooms = () => tableExists('mt_rooms');
  const hasMeetings = () => tableExists('mt_meetings');
  const roomsNeedApproval = () => !!settings.get('booking.rooms_require_approval', true);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');

  // ------------------------------------------------------------------ Tài nguyên
  function normRoom(r) {
    if (!r) return null;
    return {
      kind: 'room', id: r.id, name: r.name, code: null, seats: r.capacity || null, location: r.location || null,
      description: r.equipment || null, active: r.active ? 1 : 0, manager_id: null, require_approval: roomsNeedApproval() ? 1 : 0,
    };
  }
  function getResource(kind, id) {
    id = Number(id);
    if (!id) return null;
    if (kind === 'room') {
      if (!hasRooms()) return null;
      return normRoom(db.get('SELECT * FROM mt_rooms WHERE id = ? AND deleted_at IS NULL', id));
    }
    if (!KINDS[kind]) return null;
    return db.get('SELECT * FROM bk_resources WHERE id = ? AND kind = ? AND deleted_at IS NULL', id, kind) || null;
  }
  function listResources(kind, { activeOnly = true } = {}) {
    const out = [];
    if (!kind || kind !== 'room') {
      out.push(...db.all(`SELECT r.*, m.full_name AS manager_name, d.full_name AS driver_user_name FROM bk_resources r
                          LEFT JOIN users m ON m.id = r.manager_id LEFT JOIN users d ON d.id = r.driver_id
                          WHERE r.deleted_at IS NULL ${kind ? 'AND r.kind = ?' : ''} ${activeOnly ? 'AND r.active = 1' : ''}
                          ORDER BY r.kind DESC, r.active DESC, r.sort_order, r.name`, ...(kind ? [kind] : [])));
    }
    if ((!kind || kind === 'room') && hasRooms()) {
      out.push(...db.all(`SELECT * FROM mt_rooms WHERE deleted_at IS NULL ${activeOnly ? 'AND active = 1' : ''} ORDER BY active DESC, sort_order, name`).map(normRoom));
    }
    return out;
  }
  const resourceLabel = (r) => {
    if (!r) return '';
    if (r.kind === 'vehicle') return `${r.name}${r.plate_no ? ` (${r.plate_no})` : ''}`;
    return r.name;
  };

  // ------------------------------------------------------------------ Lượt đặt
  const get = (id) => (id ? db.get('SELECT * FROM bk_bookings WHERE id = ? AND deleted_at IS NULL', id) : null);
  const participantIds = (bid) => db.all('SELECT user_id FROM bk_participants WHERE booking_id = ?', bid).map((r) => r.user_id);
  function setParticipants(bid, ids) {
    db.run('DELETE FROM bk_participants WHERE booking_id = ?', bid);
    for (const uid of uniq(ids)) db.run('INSERT OR IGNORE INTO bk_participants (booking_id, user_id) VALUES (?, ?)', bid, uid);
  }
  function hist(bid, uid, action, text) {
    db.run('INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', bid, uid || null, action, String(text || '').slice(0, 2000), now());
  }

  /** Người quản lý tài nguyên: người được giao riêng (manager_id) hoặc người có quyền booking.manage. */
  const isApproverOf = (user, res) => !!user && !!res && (rbac.can(user, PERM.manage) || (res.manager_id && res.manager_id === user.id));
  function approverIds(res) {
    if (res && res.manager_id) return [res.manager_id];
    const ids = rbac.usersWithPerm(PERM.manage, { exact: true });
    return ids.length ? ids : rbac.usersWithPerm(PERM.manage);
  }
  /** Người dùng có duyệt được ít nhất một tài nguyên (để hiện thẻ “Chờ tôi duyệt”). */
  const isAnyApprover = (user) => rbac.can(user, PERM.manage) || !!db.get('SELECT 1 FROM bk_resources WHERE manager_id = ? AND deleted_at IS NULL', user.id);
  /** Điều kiện SQL: lượt đặt thuộc tài nguyên người dùng được duyệt. */
  function approverWhere(user, a = 'b') {
    if (rbac.can(user, PERM.manage)) return { where: '1=1', params: [] };
    return { where: `(${a}.resource_kind <> 'room' AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = ${a}.resource_id AND x.kind = ${a}.resource_kind AND x.manager_id = ?))`, params: [user.id] };
  }

  /** Người liên quan: người đăng ký, người tạo, người đi cùng/tham gia, lái xe, người duyệt. */
  function isInvolved(user, b) {
    if (!b || !user) return false;
    if ([b.requester_id, b.created_by].includes(user.id)) return true;
    if (db.get('SELECT 1 FROM bk_participants WHERE booking_id = ? AND user_id = ?', b.id, user.id)) return true;
    const res = getResource(b.resource_kind, b.resource_id);
    if (res && res.driver_id === user.id) return true;
    return isApproverOf(user, res);
  }
  function watchers(bid) {
    const b = get(bid);
    if (!b) return [];
    const res = getResource(b.resource_kind, b.resource_id);
    return uniq([b.requester_id, b.created_by, res && res.driver_id, ...participantIds(bid), ...(res && res.manager_id ? [res.manager_id] : [])]);
  }

  /**
   * Lịch trùng của tài nguyên trong khoảng [start, end): lượt đặt đang giữ chỗ/đã dùng và — với phòng họp —
   * các cuộc họp chưa hủy đã đặt phòng đó (bảng mt_meetings của module Lịch họp).
   */
  function conflicts(kind, rid, start, end, excludeId = 0) {
    const bookings = db.all(`SELECT b.id, b.title, b.start_at, b.end_at, b.status, u.full_name AS requester_name FROM bk_bookings b
                             LEFT JOIN users u ON u.id = b.requester_id
                             WHERE b.deleted_at IS NULL AND b.resource_kind = ? AND b.resource_id = ? AND b.id <> ?
                               AND b.status IN (${BUSY.map(() => '?').join(',')}) AND b.start_at < ? AND b.end_at > ?
                             ORDER BY b.start_at LIMIT 5`, kind, rid, excludeId || 0, ...BUSY, end, start);
    let meetings = [];
    if (kind === 'room' && hasMeetings()) {
      meetings = db.all(`SELECT id, title, start_at, end_at, in_week_schedule FROM mt_meetings
                         WHERE deleted_at IS NULL AND status <> 'cancelled' AND room_id = ? AND start_at < ? AND end_at > ?
                         ORDER BY start_at LIMIT 5`, rid, end, start);
    }
    return { bookings, meetings, any: bookings.length + meetings.length > 0 };
  }
  /** Tiêu đề cuộc họp được phép hiển thị cho người dùng (không lộ cuộc họp người đó không được xem). */
  function meetingTitleFor(user, m) {
    const msvc = ctx.meetingsService;
    try {
      if (msvc && typeof msvc.canView === 'function' && msvc.canView(user, msvc.get(m.id))) return m.title;
    } catch (_) { /* bỏ qua */ }
    return m.in_week_schedule ? m.title : 'Cuộc họp (đã đặt phòng)';
  }
  function conflictMessage(user, c) {
    const parts = [];
    for (const b of c.bookings) parts.push(`lượt đặt “${b.title}” (${describeRange(b.start_at, b.end_at)}, ${STATUS[b.status].toLowerCase()})`);
    for (const m of c.meetings) {
      const title = meetingTitleFor(user, m);
      parts.push(title === m.title ? `cuộc họp “${title}” (${describeRange(m.start_at, m.end_at)})` : `một cuộc họp đã đặt phòng (${describeRange(m.start_at, m.end_at)})`);
    }
    return `Tài nguyên đã có lịch trùng thời gian: ${parts.join('; ')}`;
  }

  function checkTimes(start, end) {
    if (!start || !end || String(start).length < 16 || String(end).length < 16) throw badRequest('Cần nhập đầy đủ ngày giờ bắt đầu và kết thúc');
    if (end <= start) throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    if (hoursBetween(start, end) > MAX_DAYS * 24) throw badRequest(`Một lượt đặt không kéo dài quá ${MAX_DAYS} ngày`);
  }

  /** Thứ Hai của tuần chứa ngày d (YYYY-MM-DD). */
  function weekStart(d) {
    const x = /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? ctx.calendar.parse(d) : new Date();
    const dow = (x.getDay() + 6) % 7;
    x.setDate(x.getDate() - dow);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }
  function addDays(d, n) {
    const x = ctx.calendar.parse(d);
    x.setDate(x.getDate() + n);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }

  return {
    PERM, KINDS, STATUS, BUSY, EQUIPMENT_CATEGORIES, tableExists, hasRooms, hasMeetings, roomsNeedApproval, nameOf,
    getResource, listResources, resourceLabel, get, participantIds, setParticipants, hist,
    isApproverOf, approverIds, isAnyApprover, approverWhere, isInvolved, watchers, conflicts, meetingTitleFor, conflictMessage,
    checkTimes, weekStart, addDays, describeRange, hoursBetween, fmtD, hm, uniq,
  };
}

module.exports = { makeService, PERM, KINDS, STATUS, BUSY, EQUIPMENT_CATEGORIES, describeRange, hoursBetween, fmtD, uniq };
