'use strict';
/**
 * A3 — Cầu nối sự kiện nội bộ Rust → Node.
 *
 * Gateway Rust (tiến trình riêng, dùng chung app.db) đẩy sự kiện sang `ctx.events.emit(name, payload)`
 * của Node qua tuyến `POST /_internal/events` để kích hoạt thông báo / Liên kết tự động / KPI… trong
 * tiến trình Node. BẢO VỆ 2 lớp:
 *   (1) chỉ nhận từ LOOPBACK (127.0.0.1 / ::1) — chặn truy cập từ xa dù Node bind 0.0.0.0;
 *   (2) khớp secret chung `INTERNAL_EVENT_SECRET` (so sánh thời gian cố định `timingSafeEqual`).
 * Không cookie/CSRF (máy-tới-máy). Secret rỗng ⇒ TẮT (từ chối tất cả). Gateway Rust tự chặn
 * `/_internal/*` đến từ client ngoài (proxy.rs) nên không thể đi vòng qua cổng.
 *
 * Tách riêng khỏi index.js để kiểm thử đơn vị được mà không cần dựng cả app (xem
 * scripts/test-internal-events.js).
 */
const crypto = require('crypto');

function isLoopbackAddr(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/** So sánh chuỗi theo thời gian cố định, an toàn khi khác độ dài. */
function secretMatches(given, secret) {
  if (!secret || given.length !== secret.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  } catch {
    return false;
  }
}

/**
 * Tạo handler Express cho tuyến phát sự kiện nội bộ.
 * @param {{events: {emit: Function}}} ctx - ngữ cảnh ứng dụng (cần ctx.events.emit)
 */
function createInternalEventsRoute(ctx) {
  return function internalEventsHandler(req, res) {
    const ip = (req.socket && req.socket.remoteAddress) || '';
    const secret = process.env.INTERNAL_EVENT_SECRET || '';
    const given = String((req.get && req.get('x-internal-event-secret')) || '');
    if (!isLoopbackAddr(ip) || !secretMatches(given, secret)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name : '';
    if (!name) return res.status(400).json({ error: 'name required' });
    try {
      // Việc nội bộ của lõi: KHÔNG đưa lên kênh sự kiện (webhook '*' và Liên kết tự động sẽ nghe thấy).
      // Rust vừa ghi bảng settings: chỉ xoá bộ nhớ đệm để lần đọc sau lấy lại từ CSDL.
      if (name === 'core.settings.changed') ctx.settings.clearCache();
      else if (name === 'core.comment.added') {
        const c = ctx.db.get('SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL', Number(body.payload && body.payload.id));
        const user = c && ctx.auth.loadUser(c.user_id);
        if (user) ctx.comments.notifyAdded(user, c);
      } else ctx.events.emit(name, body.payload);
    } catch (e) {
      console.error('[_internal/events]', name, e && e.message);
    }
    return res.status(204).end();
  };
}

/**
 * Tuyến nội bộ `GET /_internal/jobs` — danh sách TÁC VỤ NỀN đang chạy trong tiến trình Node.
 *
 * Vì sao cần: từ WAVE 8, bản Rust phục vụ 100% HTTP nên trang Quản trị đọc danh sách tác vụ nền
 * từ Rust, mà Rust chỉ biết tác vụ nền của chính nó (`core.backup`). Node vẫn là **worker nền**
 * (hàng đợi thư, quét chuông thông báo, webhook ra, dọn phiên, hết hạn tài khoản…) nên người quản
 * trị nhìn vào trang đó thấy **một** tác vụ nền trong khi hệ thống đang chạy cả chục — và nếu một
 * tác vụ nền chết thì không chỗ nào hiện ra.
 *
 * Cùng hai lớp bảo vệ như tuyến sự kiện: chỉ loopback + đúng secret chung. Chỉ ĐỌC, không đổi gì.
 */
function createInternalJobsRoute(ctx) {
  return function internalJobsHandler(req, res) {
    const ip = (req.socket && req.socket.remoteAddress) || '';
    const secret = process.env.INTERNAL_EVENT_SECRET || '';
    const given = String((req.get && req.get('x-internal-event-secret')) || '');
    if (!isLoopbackAddr(ip) || !secretMatches(given, secret)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    try {
      const jobs = (ctx.scheduler.list() || []).map((j) => ({ ...j, where: 'node' }));
      return res.status(200).json({ jobs });
    } catch (e) {
      console.error('[_internal/jobs]', e && e.message);
      return res.status(200).json({ jobs: [] });
    }
  };
}

// `GET /_internal/online` — ai đang MỞ trang (giữ kết nối SSE).
//
// Chỉ tiến trình Node biết điều này, vì Node là nơi giữ các kết nối SSE (xem "Node thành worker
// nền"). Bản Rust hỏi sang đây để chấm xanh "đang trực tuyến" trong trò chuyện đúng thật, thay vì
// luôn báo ngoại tuyến. Cùng hai lớp canh như hai tuyến trên: chỉ gọi từ máy này + khóa chung.
function createInternalOnlineRoute(ctx) {
  return function internalOnlineHandler(req, res) {
    const ip = (req.socket && req.socket.remoteAddress) || '';
    const secret = process.env.INTERNAL_EVENT_SECRET || '';
    const given = String((req.get && req.get('x-internal-event-secret')) || '');
    if (!isLoopbackAddr(ip) || !secretMatches(given, secret)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    try {
      return res.status(200).json({ online: ctx.notify.onlineUserIds() });
    } catch (e) {
      console.error('[_internal/online]', e && e.message);
      return res.status(200).json({ online: [] });
    }
  };
}

module.exports = { createInternalEventsRoute, createInternalJobsRoute, createInternalOnlineRoute, isLoopbackAddr, secretMatches };
