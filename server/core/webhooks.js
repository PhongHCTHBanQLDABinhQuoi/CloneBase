'use strict';
/**
 * WEBHOOK RA: gửi sự kiện nghiệp vụ (ctx.events) tới hệ thống khác qua HTTP POST JSON.
 *  - Mỗi webhook: URL (http/https), danh sách sự kiện, khóa bí mật, bật/tắt.
 *  - Nội dung gửi (chỉ các trường an toàn, KHÔNG có dữ liệu nhạy cảm):
 *      { event, id, type, title?, actor_id, occurred_at, url, delivery_id }
 *  - Ký: header X-QTDH-Signature: sha256=<HMAC-SHA256(khóa bí mật, thân JSON gốc) dạng hex>;
 *    kèm X-QTDH-Event, X-QTDH-Delivery, X-QTDH-Timestamp, User-Agent: QTDH-Webhook/1.0.
 *  - Hàng đợi trong CSDL (webhook_deliveries); thử lại lũy thừa (30 giây × 2^(n-1)), tối đa 8 lần rồi đánh dấu thất bại;
 *    nhật ký mã HTTP, thời gian, lỗi; gửi lại thủ công.
 *  - Chặn địa chỉ liên kết cục bộ 169.254.0.0/16 (và fe80::/10) — kiểm cả sau khi phân giải tên miền, kết nối đúng IP đã kiểm.
 */
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const { now } = require('./http');

const MAX_ATTEMPTS = 8;
const BASE_DELAY_MS = 30 * 1000;
const TIMEOUT_MS = 10 * 1000;

/** Danh mục sự kiện chuẩn (hợp đồng liên module, đợt 3). */
const STANDARD_EVENTS = [
  { name: 'task.created', label: 'Công việc: tạo mới' },
  { name: 'task.status', label: 'Công việc: đổi trạng thái' },
  { name: 'task.done', label: 'Công việc: hoàn thành' },
  { name: 'request.created', label: 'Đề xuất: gửi mới' },
  { name: 'request.approved', label: 'Đề xuất: được duyệt' },
  { name: 'request.rejected', label: 'Đề xuất: bị từ chối' },
  { name: 'request.returned', label: 'Đề xuất: trả lại bổ sung' },
  { name: 'workflow.created', label: 'Quy trình: tạo phiếu' },
  { name: 'workflow.stage', label: 'Quy trình: chuyển bước' },
  { name: 'workflow.done', label: 'Quy trình: hoàn thành' },
  { name: 'workflow.failed', label: 'Quy trình: thất bại' },
  { name: 'docs.incoming.created', label: 'Văn bản đến: vào sổ' },
  { name: 'docs.outgoing.issued', label: 'Văn bản đi: phát hành' },
  { name: 'esign.completed', label: 'Ký điện tử: hoàn tất' },
  { name: 'timeoff.approved', label: 'Nghỉ phép, công tác: được duyệt' },
  { name: 'meeting.created', label: 'Lịch họp: tạo mới' },
  { name: 'citizen.petition.created', label: 'Tiếp công dân: đơn mới' },
  { name: 'gpmb.case.updated', label: 'Giải phóng mặt bằng: cập nhật hồ sơ' },
  { name: 'tables.record.created', label: 'Bảng dữ liệu: thêm bản ghi' },
  // Them 02/01/2027 - cung luc voi Tu dong hoa (xem automation/catalog.js): nam su kien nay may chu
  // von da phat, webhook van nhan duoc neu dang ky `*`, nhung khong chon rieng duoc.
  { name: 'recruit.hired', label: 'Tuyển dụng: tiếp nhận người trúng tuyển thành nhân sự' },
  { name: 'training.completed', label: 'Đào tạo: học viên hoàn thành khóa' },
  { name: 'request.updated', label: 'Đề xuất: được sửa' },
  { name: 'request.deleted', label: 'Đề xuất: bị xóa' },
  { name: 'workflow.updated', label: 'Quy trình: sửa phiếu (đổi người xử lý, sửa thông tin)' },
];
const PING = 'webhook.ping';

/** Đường dẫn giao diện mặc định theo loại sự kiện (khi payload không có link). */
const LINKS = [
  [/^task\./, (id) => `/tasks/${id}`], [/^request\./, (id) => `/requests/${id}`], [/^workflow\./, (id) => `/workflow/jobs/${id}`],
  [/^docs\.incoming\./, (id) => `/docs/incoming/${id}`], [/^docs\.outgoing\./, (id) => `/docs/outgoing/${id}`],
  [/^esign\./, (id) => `/esign/${id}`], [/^timeoff\./, (id) => `/timeoff/${id}`], [/^meeting\./, (id) => `/meetings/${id}`],
  [/^citizen\./, (id) => `/citizen/${id}`], [/^gpmb\./, (id) => `/gpmb/${id}`],
];

/** Địa chỉ IP bị chặn: liên kết cục bộ (dịch vụ siêu dữ liệu máy chủ đám mây…) và địa chỉ không định tuyến được. */
function blockedIp(ip) {
  let a = String(ip || '').toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return (x === 169 && y === 254) || x === 0;
  }
  if (net.isIPv6(a)) return /^fe[89ab][0-9a-f]:/.test(a) || a === '::';
  return false;
}

function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return { error: 'Địa chỉ URL không hợp lệ' }; }
  if (!['http:', 'https:'].includes(u.protocol)) return { error: 'URL phải bắt đầu bằng http:// hoặc https://' };
  if (u.username || u.password) return { error: 'URL không được chứa tên đăng nhập, mật khẩu' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && blockedIp(host)) return { error: 'Không cho phép gửi tới địa chỉ liên kết cục bộ (169.254.x.x)' };
  if (String(raw).length > 500) return { error: 'URL quá dài' };
  return { url: u };
}

function createWebhooks({ db, mail }) {
  let kickTimer = null;
  let running = false;

  const str = (v, max) => (v === null || v === undefined ? undefined : String(v).slice(0, max));
  const linkOf = (event, id, payload) => {
    if (payload && typeof payload.link === 'string' && payload.link.startsWith('/') && !payload.link.startsWith('//')) return payload.link.slice(0, 300);
    if (id === undefined || id === null) return null;
    const m = LINKS.find(([re]) => re.test(event));
    return m ? m[1](id) : null;
  };
  /** Chỉ lấy trường an toàn từ payload sự kiện; hỗ trợ dạng cũ { task, from, to, user } của task.status. */
  function buildPayload(event, payload = {}) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const obj = p.task || p.request || p.job || p.doc || p.record || p.meeting || p.item || null;
    const id = p.id !== undefined ? p.id : (obj && obj.id);
    const out = {
      event,
      id: id === undefined ? null : id,
      type: str(p.type, 60) || event.split('.').slice(0, -1).join('.') || event,
      actor_id: p.actor_id !== undefined ? p.actor_id : (p.user && p.user.id) || p.actorId || null,
      occurred_at: now(),
    };
    const title = p.title !== undefined ? p.title : (obj && (obj.title || obj.name));
    if (title && !p.sensitive) out.title = str(title, 200);
    if (p.to !== undefined && typeof p.to === 'string') out.status = str(p.to, 40);
    else if (p.status !== undefined && typeof p.status === 'string') out.status = str(p.status, 40);
    const link = linkOf(event, out.id, p);
    out.url = link ? (mail && mail.linkFor(link)) || link : null;
    return out;
  }

  const parseEvents = (raw) => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  function subscribers(event) {
    return db.all('SELECT * FROM webhooks WHERE deleted_at IS NULL AND enabled = 1').filter((w) => {
      const ev = parseEvents(w.events);
      return ev.includes('*') || ev.includes(event);
    });
  }

  /** Nghe mọi sự kiện (gắn qua ctx.events.onAny): xếp hàng gửi cho webhook đã đăng ký. */
  function onEvent(event, payload) {
    if (!event || event === 'error') return 0;
    let subs;
    try { subs = subscribers(event); } catch (e) { return 0; }
    if (!subs.length) return 0;
    const body = buildPayload(event, payload);
    const t = now();
    for (const w of subs) {
      db.run(`INSERT INTO webhook_deliveries (webhook_id, event, payload, status, attempts, next_attempt_at, created_at, updated_at)
              VALUES (?, ?, ?, 'pending', 0, ?, ?, ?)`, w.id, event, JSON.stringify(body), t, t, t);
    }
    kick();
    return subs.length;
  }

  /** Phân giải tên miền rồi kiểm IP (chặn 169.254.*); trả về hàm lookup cố định IP đã kiểm (chống đổi DNS giữa chừng). */
  function safeLookup(hostname) {
    return new Promise((resolve, reject) => {
      const h = hostname.replace(/^\[|\]$/g, '');
      if (net.isIP(h)) {
        if (blockedIp(h)) return reject(new Error('Địa chỉ đích bị chặn (liên kết cục bộ 169.254.x.x)'));
        return resolve({ address: h, family: net.isIP(h) });
      }
      dns.lookup(h, { all: true }, (err, addrs) => {
        if (err) return reject(new Error(`Không phân giải được tên miền ${h}`));
        if (!addrs.length) return reject(new Error(`Không phân giải được tên miền ${h}`));
        if (addrs.some((a) => blockedIp(a.address))) return reject(new Error('Tên miền trỏ tới địa chỉ bị chặn (liên kết cục bộ 169.254.x.x)'));
        resolve(addrs[0]);
      });
    });
  }

  async function post(w, delivery) {
    const chk = checkUrl(w.url);
    if (chk.error) throw new Error(chk.error);
    const u = chk.url;
    const addr = await safeLookup(u.hostname);
    const body = delivery.payload;
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', w.secret).update(body).digest('hex');
    const lib = u.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const req = lib.request({
        protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: `${u.pathname}${u.search}`, method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'QTDH-Webhook/1.0', 'X-QTDH-Event': delivery.event, 'X-QTDH-Delivery': String(delivery.id),
          'X-QTDH-Timestamp': ts, 'X-QTDH-Signature': `sha256=${sig}`,
        },
        timeout: TIMEOUT_MS,
        lookup: (host, opts, cb) => {
          if (opts && opts.all) return cb(null, [{ address: addr.address, family: addr.family }]);
          return cb(null, addr.address, addr.family);
        },
      }, (res) => {
        let n = 0;
        res.on('data', (c) => { n += c.length; if (n > 64 * 1024) res.destroy(); });
        res.on('end', () => resolve(res.statusCode));
        res.on('error', () => resolve(res.statusCode));
      });
      req.on('timeout', () => req.destroy(new Error(`Hết thời gian chờ ${TIMEOUT_MS / 1000} giây`)));
      req.on('error', (e) => reject(e));
      req.end(body);
    });
  }

  /** Gửi một lượt; cập nhật trạng thái, lịch thử lại. */
  async function deliver(id) {
    const d = db.get('SELECT * FROM webhook_deliveries WHERE id = ?', id);
    if (!d || d.status !== 'pending') return d;
    const w = db.get('SELECT * FROM webhooks WHERE id = ?', d.webhook_id);
    const t0 = Date.now();
    let status = null; let error = null;
    if (!w || w.deleted_at) error = 'Webhook đã bị xóa';
    else {
      try {
        status = await post(w, d);
        if (status < 200 || status >= 300) error = `Máy nhận trả mã HTTP ${status}`;
      } catch (e) { error = String((e && e.message) || e).slice(0, 300); }
    }
    const ms = Date.now() - t0;
    const attempts = d.attempts + 1;
    const t = now();
    if (!error) {
      db.run(`UPDATE webhook_deliveries SET status = 'success', attempts = ?, http_status = ?, duration_ms = ?, last_error = NULL,
              delivered_at = ?, next_attempt_at = NULL, updated_at = ? WHERE id = ?`, attempts, status, ms, t, t, id);
    } else {
      const dead = attempts >= MAX_ATTEMPTS || !w || w.deleted_at;
      const next = dead ? null : now(new Date(Date.now() + BASE_DELAY_MS * 2 ** (attempts - 1)));
      db.run(`UPDATE webhook_deliveries SET status = ?, attempts = ?, http_status = ?, duration_ms = ?, last_error = ?, next_attempt_at = ?, updated_at = ?
              WHERE id = ?`, dead ? 'failed' : 'pending', attempts, status, ms, error, next, t, id);
    }
    if (w) db.run('UPDATE webhooks SET last_status = ?, last_delivery_at = ? WHERE id = ?', error ? `Lỗi: ${error}`.slice(0, 300) : `HTTP ${status}`, t, w.id);
    return db.get('SELECT * FROM webhook_deliveries WHERE id = ?', id);
  }

  /** Xử lý các lượt đến hạn (gọi định kỳ và ngay sau khi có sự kiện). */
  async function processQueue(limit = 30) {
    if (running) return 0;
    running = true;
    let n = 0;
    try {
      const due = db.all(`SELECT id FROM webhook_deliveries WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
                          ORDER BY id LIMIT ?`, now(), limit);
      for (const r of due) { await deliver(r.id); n++; }
    } catch (e) { console.error('[webhooks] processQueue:', e.message); } finally { running = false; }
    return n;
  }
  /** Gửi sớm sau khi có sự kiện (không chặn yêu cầu đang xử lý). Thử lại về sau do tác vụ định kỳ đảm nhận. */
  function kick() {
    if (kickTimer) return;
    kickTimer = setTimeout(() => { kickTimer = null; processQueue(); }, 300);
    if (kickTimer.unref) kickTimer.unref();
  }

  /** Gửi lại thủ công: tạo lại lượt gửi với cùng nội dung, gửi ngay. */
  async function resend(deliveryId) {
    const d = db.get('SELECT * FROM webhook_deliveries WHERE id = ?', deliveryId);
    if (!d) return null;
    const t = now();
    const id = db.run(`INSERT INTO webhook_deliveries (webhook_id, event, payload, status, attempts, next_attempt_at, manual, created_at, updated_at)
                       VALUES (?, ?, ?, 'pending', 0, ?, 1, ?, ?)`, d.webhook_id, d.event, d.payload, t, t, t).id;
    return deliver(id);
  }
  /** Gửi thử sự kiện webhook.ping. */
  async function ping(webhookId, actorId) {
    const w = db.get('SELECT * FROM webhooks WHERE id = ? AND deleted_at IS NULL', webhookId);
    if (!w) return null;
    const t = now();
    const body = { event: PING, id: w.id, type: 'webhook', title: 'Gửi thử từ Hệ thống Quản trị – Điều hành', actor_id: actorId || null, occurred_at: t, url: null };
    const id = db.run(`INSERT INTO webhook_deliveries (webhook_id, event, payload, status, attempts, next_attempt_at, manual, created_at, updated_at)
                       VALUES (?, ?, ?, 'pending', 0, ?, 1, ?, ?)`, w.id, PING, JSON.stringify(body), t, t, t).id;
    return deliver(id);
  }
  const newSecret = () => crypto.randomBytes(24).toString('hex');
  function purge(days = 90) {
    db.run(`DELETE FROM webhook_deliveries WHERE status <> 'pending' AND created_at < ?`, now(new Date(Date.now() - days * 86400000)));
  }

  return {
    STANDARD_EVENTS, PING, MAX_ATTEMPTS, checkUrl, blockedIp, buildPayload, onEvent, deliver, processQueue, kick, resend, ping, newSecret, purge, parseEvents,
  };
}

module.exports = { createWebhooks, STANDARD_EVENTS, blockedIp, checkUrl };
