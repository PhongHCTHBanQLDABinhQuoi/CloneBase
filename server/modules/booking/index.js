'use strict';
/**
 * Module ĐẶT LỊCH TÀI NGUYÊN (tương đương Base Booking):
 *  - Tài nguyên: xe công (biển số, số chỗ, lái xe, số km), thiết bị (máy chiếu, máy ảnh, thiết bị đo…), phòng họp
 *    (KHÔNG có bảng riêng — đọc mt_rooms của module Lịch họp; lịch phòng hiển thị cả cuộc họp đã đặt phòng).
 *  - Đăng ký: tài nguyên, thời gian, mục đích, người tham gia/đi cùng, điểm đến (xe); kiểm tra trùng lịch phía máy chủ
 *    trong giao dịch (trùng lượt đặt khác và trùng cuộc họp đã đặt phòng); duyệt/từ chối bởi người quản lý tài nguyên
 *    (booking.manage hoặc người quản lý riêng của tài nguyên); hủy; thông báo; nhắc trước giờ sử dụng.
 *  - Lịch tuần theo tài nguyên, danh sách “Của tôi / Chờ tôi duyệt / Tất cả”, nhật ký xe (km đầu, km cuối) khi trả xe,
 *    báo cáo sử dụng theo tháng (số lượt, số giờ, km) xuất CSV.
 *
 * Móc nối Cổng nhân viên: portal(ctx, user) → khối “Đặt lịch tài nguyên” (xem docs/03, mục Cổng nhân viên).
 */
const { makeService, PERM, KINDS, STATUS, describeRange } = require('./service');
const { buildRoutes } = require('./routes');
const EXT = require('./ext');
const { now } = require('../../core/http');

module.exports = {
  id: 'booking',
  name: 'Đặt lịch tài nguyên',
  icon: 'key',
  order: 36,
  nav: [{ path: '/booking', label: 'Đặt xe, thiết bị, phòng', icon: 'car', order: 36 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý tài nguyên dùng chung (xe công, thiết bị), duyệt lượt đặt, xem báo cáo sử dụng' },
  ],
  roleDefaults: {
    clerk: [PERM.manage],
    hr: [PERM.manage],
    director: [], manager: [], staff: [],
  },
  KINDS,
  STATUS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS bk_resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                               -- vehicle | equipment (phòng họp: bảng mt_rooms của module Lịch họp)
  name TEXT NOT NULL, code TEXT,
  plate_no TEXT, seats INTEGER, driver_id INTEGER, driver_name TEXT, odometer INTEGER,
  category TEXT, location TEXT, description TEXT, asset_code TEXT,
  manager_id INTEGER,                               -- người quản lý riêng (duyệt); NULL = người có quyền booking.manage
  require_approval INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_res_kind ON bk_resources(kind, active);

CREATE TABLE IF NOT EXISTS bk_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_kind TEXT NOT NULL, resource_id INTEGER NOT NULL,
  title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  destination TEXT, pickup TEXT, passengers INTEGER, participants_text TEXT, note TEXT,
  requester_id INTEGER NOT NULL, department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',           -- pending | approved | rejected | cancelled | completed
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  cancelled_by INTEGER, cancelled_at TEXT, cancel_reason TEXT,
  km_start INTEGER, km_end INTEGER, returned_at TEXT, returned_by INTEGER, return_note TEXT,
  reminded_at TEXT, return_reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_book_res ON bk_bookings(resource_kind, resource_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bk_book_req ON bk_bookings(requester_id, status);
CREATE INDEX IF NOT EXISTS idx_bk_book_time ON bk_bookings(start_at);

CREATE TABLE IF NOT EXISTS bk_participants (
  booking_id INTEGER NOT NULL REFERENCES bk_bookings(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  PRIMARY KEY (booking_id, user_id));
CREATE INDEX IF NOT EXISTS idx_bk_part_user ON bk_participants(user_id);

CREATE TABLE IF NOT EXISTS bk_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_hist ON bk_history(booking_id);
`,
  }, {
    // Đợt 3: quy định theo tài nguyên (lượt/tháng, giờ/lượt, khoảng đệm), đặt lặp lại và nhiều tài nguyên (nhóm), nhận/trả, nhiên liệu xe
    id: '002_rules_groups_fuel',
    sql: EXT.MIGRATION_SQL,
  }],

  seed(ctx) {
    const { db } = ctx;
    if (db.value('SELECT COUNT(*) FROM bk_resources') > 0) return;
    const t = now();
    const driver = db.get(`SELECT u.id FROM users u LEFT JOIN positions p ON p.id = u.position_id
                           WHERE u.deleted_at IS NULL AND u.status = 'active' AND (u.support_kind = 'driver' OR p.code = 'LX') ORDER BY u.id LIMIT 1`);
    [
      { kind: 'vehicle', name: 'Xe ô tô 7 chỗ', code: 'XE-01', plate_no: null, seats: 7, driver_id: driver ? driver.id : null, description: 'Xe phục vụ công tác chung của Ban (đi kiểm tra hiện trường, làm việc với đơn vị ngoài). Cập nhật biển số, lái xe tại mục Tài nguyên.' },
      { kind: 'equipment', name: 'Máy chiếu di động', code: 'TB-01', category: 'Máy chiếu', location: 'Phòng Hành chính – Tổng hợp' },
      { kind: 'equipment', name: 'Máy ảnh kỹ thuật số', code: 'TB-02', category: 'Máy ảnh', location: 'Phòng Hành chính – Tổng hợp', description: 'Chụp ảnh hiện trường, sự kiện của Ban.' },
      { kind: 'equipment', name: 'Máy đo khoảng cách laser', code: 'TB-03', category: 'Thiết bị đo đạc', location: 'Phòng Quản lý công trình xây dựng' },
    ].forEach((r, i) => db.insert('bk_resources', { require_approval: 1, active: 1, sort_order: i, ...r, created_at: t, updated_at: t }));
    if (ctx.settings.get('booking.rooms_require_approval', null) === null) ctx.settings.set('booking.rooms_require_approval', true);
  },

  init(ctx) {
    const { db, entities, scheduler, notify } = ctx;
    const svc = EXT.extendService(ctx, makeService(ctx)); // đợt 3: quy định tài nguyên, khoảng đệm khi kiểm tra trùng
    ctx.bookingService = svc;
    entities.register('booking', {
      canView: (user, id) => svc.isInvolved(user, svc.get(id)),
      canComment: (user, id) => svc.isInvolved(user, svc.get(id)),
      canAttach: (user, id) => svc.isInvolved(user, svc.get(id)),
      canDeleteFile: (user, id) => { const b = svc.get(id); return !!b && svc.isApproverOf(user, svc.getResource(b.resource_kind, b.resource_id)); },
      title: (id) => { const b = svc.get(id); return b ? `Lượt đặt: ${b.title}` : `Lượt đặt #${id}`; },
      link: (id) => `/booking/${id}`,
      watchers: (id) => svc.watchers(id),
    });

    // Nhắc trước giờ sử dụng 60 phút (lượt đã duyệt) — kiểm tra 10 phút/lần, đánh dấu để không gửi trùng
    scheduler.every('booking.remind', 10 * 60 * 1000, () => {
      const n = now();
      const lim = now(new Date(Date.now() + 60 * 60000));
      const rows = db.all(`SELECT * FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND reminded_at IS NULL AND start_at > ? AND start_at <= ?`, n, lim);
      for (const b of rows) {
        if (!db.run('UPDATE bk_bookings SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL', now(), b.id).changes) continue;
        const res = svc.getResource(b.resource_kind, b.resource_id);
        notify.send([b.requester_id, res && res.driver_id, ...svc.participantIds(b.id)], {
          type: 'booking.remind', title: `Nhắc lịch ${KINDS[b.resource_kind].toLowerCase()} lúc ${b.start_at.slice(11, 16)}: ${svc.resourceLabel(res)}`,
          body: `${b.title}${b.destination ? `, đến ${b.destination}` : ''}`, link: `/booking/${b.id}`, entity: 'booking', entityId: b.id,
        });
      }
    });
    // Nhắc ghi nhật ký trả xe / trả thiết bị: lượt đã kết thúc quá 2 giờ mà chưa ghi nhận trả (mỗi lượt nhắc một lần)
    scheduler.every('booking.return_remind', 30 * 60 * 1000, () => {
      const lim = now(new Date(Date.now() - 2 * 3600000));
      const rows = db.all(`SELECT * FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND resource_kind <> 'room'
                           AND return_reminded_at IS NULL AND end_at <= ?`, lim);
      for (const b of rows) {
        if (!db.run('UPDATE bk_bookings SET return_reminded_at = ? WHERE id = ? AND return_reminded_at IS NULL', now(), b.id).changes) continue;
        const res = svc.getResource(b.resource_kind, b.resource_id);
        notify.send([b.requester_id, res && res.driver_id], {
          type: 'booking.return', title: `Chưa ghi nhận trả ${KINDS[b.resource_kind].toLowerCase()}: ${svc.resourceLabel(res)}`,
          body: b.resource_kind === 'vehicle' ? 'Đề nghị nhập nhật ký xe (km đầu, km cuối) và xác nhận trả xe.' : 'Đề nghị xác nhận đã trả thiết bị.',
          link: `/booking/${b.id}`, entity: 'booking', entityId: b.id,
        });
      }
    });
  },

  routes(r, ctx) {
    EXT.buildBookingExtRoutes(r, ctx, ctx.bookingService); // đặt lặp lại, nhiều tài nguyên, quy định, đổi tài nguyên, nhận (ext.js)
    buildRoutes(r, ctx, ctx.bookingService);
  },

  /** Bàn giao khi nhân sự nghỉ/điều chuyển: tài nguyên do người này duyệt và các lượt đặt chờ duyệt. */
  handover: EXT.handover,

  summary(ctx, user) {
    const svc = ctx.bookingService;
    if (!svc) return null;
    const { db } = ctx;
    const n = now();
    const cards = [];
    if (svc.isAnyApprover(user)) {
      const a = svc.approverWhere(user);
      const pending = db.value(`SELECT COUNT(*) FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'pending' AND ${a.where}`, ...a.params);
      cards.push({ label: 'Lượt đặt xe, thiết bị, phòng chờ tôi duyệt', value: pending, link: '/booking/list?scope=approve', tone: pending ? 'orange' : 'green', icon: 'key' });
    }
    const upcoming = db.all(`SELECT b.* FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status IN ('pending','approved') AND b.end_at >= ?
                             AND (b.requester_id = ? OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ?))
                             ORDER BY b.start_at LIMIT 6`, n, user.id, user.id);
    const notReturned = db.value(`SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND resource_kind <> 'room' AND requester_id = ? AND end_at < ?`, user.id, n);
    if (notReturned) cards.push({ label: 'Xe, thiết bị đã dùng chưa ghi nhận trả', value: notReturned, link: '/booking/list?scope=mine&status=approved', tone: 'red', icon: 'key' });
    if (upcoming.length) cards.push({ label: 'Lượt đặt tài nguyên sắp tới của tôi', value: upcoming.length, link: '/booking/list?scope=mine', tone: 'cyan', icon: 'key', kind: 'info' });
    const lists = upcoming.length ? [{
      title: 'Lịch xe, thiết bị, phòng của tôi', link: '/booking/list?scope=mine', icon: 'key', emptyText: 'Không có lượt đặt sắp tới',
      items: upcoming.map((b) => {
        const res = svc.getResource(b.resource_kind, b.resource_id);
        return {
          title: `${svc.resourceLabel(res)}: ${b.title}`, subtitle: describeRange(b.start_at, b.end_at), link: `/booking/${b.id}`,
          badge: STATUS[b.status], badgeColor: b.status === 'pending' ? 'orange' : 'blue',
        };
      }),
    }] : [];
    if (!cards.length && !lists.length) return null;
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.bookingService;
    return ctx.db.all(`SELECT b.id, b.title, b.start_at, b.end_at, b.status, b.resource_kind, b.resource_id, u.full_name AS requester_name
                       FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id
                       WHERE b.deleted_at IS NULL AND (b.title LIKE ? OR b.destination LIKE ?) ORDER BY b.start_at DESC LIMIT 10`, `%${q}%`, `%${q}%`)
      .map((b) => ({
        type: 'Đặt lịch tài nguyên', title: `${svc.resourceLabel(svc.getResource(b.resource_kind, b.resource_id))}: ${b.title}`,
        subtitle: `${describeRange(b.start_at, b.end_at)}, ${b.requester_name || ''}, ${STATUS[b.status]}`, link: `/booking/${b.id}`,
      }));
  },

  /** Móc nối Cổng nhân viên (hợp đồng: docs/03 — Cổng nhân viên). */
  portal(ctx, user) {
    const svc = ctx.bookingService;
    if (!svc) return null;
    const { db } = ctx;
    const n = now();
    const mine = db.all(`SELECT * FROM bk_bookings WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','approved') AND end_at >= ? ORDER BY start_at LIMIT 5`, user.id, n);
    const pending = mine.filter((b) => b.status === 'pending').length;
    const notReturned = db.value(`SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND resource_kind <> 'room' AND requester_id = ? AND end_at < ?`, user.id, n);
    const items = [{ label: 'Lượt đặt sắp tới', value: mine.length, link: '/booking/list?scope=mine' }];
    if (pending) items.push({ label: 'Đang chờ duyệt', value: pending, link: '/booking/list?scope=mine&status=pending', tone: 'orange' });
    if (notReturned) items.push({ label: 'Chưa ghi nhận trả', value: notReturned, link: '/booking/list?scope=mine&status=approved', tone: 'red' });
    return {
      title: 'Đặt xe, thiết bị, phòng', icon: 'key', link: '/booking', order: 70, items,
      list: mine.map((b) => ({
        title: `${svc.resourceLabel(svc.getResource(b.resource_kind, b.resource_id))}: ${b.title}`, subtitle: describeRange(b.start_at, b.end_at),
        link: `/booking/${b.id}`, badge: STATUS[b.status], badgeColor: b.status === 'pending' ? 'orange' : 'blue',
      })),
      empty: 'Không có lượt đặt sắp tới',
    };
  },
};
