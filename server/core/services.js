'use strict';
/**
 * Dịch vụ lõi dùng chung cho mọi module:
 *  - settings  : cấu hình hệ thống dạng khóa/giá trị JSON
 *  - audit     : nhật ký hoạt động
 *  - entities  : sổ đăng ký thực thể (quyền xem/bình luận, tiêu đề, đường dẫn) dùng cho tệp & bình luận
 *  - notify    : thông báo trong hệ thống + đẩy thời gian thực qua SSE
 *  - comments  : bình luận chung cho mọi thực thể
 *  - calendar  : ngày làm việc (trừ T7, CN, ngày lễ)
 */
const { now, HttpError } = require('./http');

function createSettings(db) {
  const cache = new Map();
  return {
    get(key, def = null) {
      if (cache.has(key)) return cache.get(key);
      const r = db.get('SELECT value FROM settings WHERE key = ?', key);
      let v = def;
      if (r) { try { v = JSON.parse(r.value); } catch { v = r.value; } }
      cache.set(key, v);
      return v;
    },
    set(key, value, userId = null) {
      db.run(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      key, JSON.stringify(value), now(), userId);
      cache.set(key, value);
    },
    all(prefix = '') {
      const out = {};
      for (const r of db.all('SELECT key, value FROM settings WHERE key LIKE ?', prefix + '%')) {
        try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
      }
      return out;
    },
    clearCache() { cache.clear(); },
  };
}

function createAudit(db) {
  /** Ghi nhật ký. req có thể là request Express hoặc { user, ip }. */
  function log(req, action, entity, entityId, summary, data) {
    try {
      db.run(`INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, ip, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      req && req.user ? req.user.id : null, action, entity || null, entityId || null,
      summary ? String(summary).slice(0, 500) : null, data ? JSON.stringify(data).slice(0, 20000) : null,
      req && req.ip ? req.ip : null, now());
    } catch (e) { console.error('[audit]', e.message); }
  }
  return { log };
}

function createEntities() {
  const reg = new Map();
  return {
    /**
     * Đăng ký loại thực thể:
     * { canView(user, id) -> bool, canComment?(user,id) -> bool, canAttach?(user,id) -> bool,
     *   title?(id) -> string, link?(id) -> string, onComment?(user, id, comment), watchers?(id) -> [userId] }
     */
    register(type, def) { reg.set(type, def); },
    get(type) { return reg.get(type); },
    types() { return [...reg.keys()]; },
    canView(user, type, id) {
      const d = reg.get(type);
      if (!d) return false;
      try { return !!d.canView(user, id); } catch { return false; }
    },
    canComment(user, type, id) {
      const d = reg.get(type);
      if (!d) return false;
      return d.canComment ? !!d.canComment(user, id) : !!d.canView(user, id);
    },
    canAttach(user, type, id) {
      const d = reg.get(type);
      if (!d) return false;
      if (d.canAttach) return !!d.canAttach(user, id);
      return d.canComment ? !!d.canComment(user, id) : !!d.canView(user, id);
    },
  };
}

/** Loại thông báo đòi người nhận xử lý (đoán theo đuôi type) — dùng cho thẻ "Cần xử lý". */
const ACTION_SUFFIX = /\.(assigned|pending|remind|overdue|due_soon|review|appeal|handover|correction|swap|overtime|inquiry|advance|participant|peer|sign|to_sign|approve|step|internal_remind|loan_overdue|returned|contract_expiring|raise_due|event_remind)$/;
const isActionType = (type) => ACTION_SUFFIX.test(String(type || ''));
/** Loại thông báo "nhắc tới tôi" (@tên trong bình luận, trò chuyện…). */
const isMentionType = (type) => /(^|\.)mention$/.test(String(type || ''));

/**
 * hooks.afterSend(userIds, opts): gọi sau khi lưu thông báo (VD: xếp email vào hàng đợi) — lỗi không ảnh hưởng nơi gọi.
 */
const SSE_SWEEP_JOB = 'core.notify_sse';
const SSE_SWEEP_KEY = 'notify.sse_swept_id';

function createNotify(db, hooks = {}, settings = null) {
  const clients = new Map(); // userId -> Set(res)

  function push(userId, event, payload) {
    const set = clients.get(userId);
    if (!set) return;
    const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) { try { res.write(data); } catch (_) { /* bỏ qua */ } }
  }

  /**
   * Gửi thông báo tới danh sách người dùng.
   * opts: { type, title, body, link, entity, entityId, actorId, includeActor, action? }
   *  - action: true/false — thông báo cần người nhận xử lý (thẻ "Cần xử lý"); bỏ trống thì đoán theo đuôi của type
   *    (.assigned, .pending, .remind, .overdue, .review, .sign…).
   */
  function send(userIds, opts) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(Number))]
      .filter((id) => opts.includeActor || id !== opts.actorId);
    const created = now();
    const action = opts.action !== undefined ? (opts.action ? 1 : 0) : (isActionType(opts.type) ? 1 : 0);
    for (const uid of ids) {
      const r = db.run(`INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      uid, opts.type || 'info', String(opts.title || '').slice(0, 300), opts.body ? String(opts.body).slice(0, 1000) : null,
      opts.link || null, opts.entity || null, opts.entityId || null, opts.actorId || null, created, action);
      push(uid, 'notification', { id: r.id, title: opts.title, body: opts.body, link: opts.link, type: opts.type, created_at: created, action: !!action });
    }
    if (ids.length && typeof hooks.afterSend === 'function') {
      try { hooks.afterSend(ids, opts); } catch (e) { console.error('[notify] afterSend:', e.message); }
    }
    return ids.length;
  }

  /** Endpoint SSE: giữ kết nối, gửi nhịp 25 giây/lần. */
  function sseHandler(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: hello\ndata: {}\n\n`);
    const uid = req.user.id;
    if (!clients.has(uid)) clients.set(uid, new Set());
    clients.get(uid).add(res);
    const timer = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) { /* bỏ qua */ } }, 25000);
    req.on('close', () => {
      clearInterval(timer);
      const set = clients.get(uid);
      if (set) { set.delete(res); if (!set.size) clients.delete(uid); }
    });
  }

  const onlineUserIds = () => [...clients.keys()];

  /**
   * QUÉT BẢNG `notifications` rồi đẩy SSE cho người đang mở trình duyệt.
   *
   * **Vì sao phải quét.** `send()` ở trên vừa ghi bảng vừa `push` SSE, nhưng từ WAVE 8 bản Rust
   * phục vụ 100% HTTP và ghi THẲNG vào bảng `notifications` (36 chỗ trong mã Rust) — không đi qua
   * `send()`. Hậu quả: thông báo có trong bảng, có cả email (tác vụ nền `core.notify_mail` đã quét
   * bảng để gửi thư), nhưng **chuông trên giao diện im lặng** cho tới khi người dùng tải lại trang.
   * Đây đúng lớp lỗi mà cổng kiểm hợp đồng KHÔNG thấy, vì cổng chỉ so thân JSON của lời gọi.
   *
   * Quét bảng bắt được CẢ HAI nguồn bằng MỘT chỗ, thay vì sửa 36 chỗ rồi vẫn sót chỗ thứ 37.
   * Mốc riêng (`notify.sse_swept_id`), không dùng chung với mốc của thư, để một bên hỏng không kéo
   * bên kia theo. Mốc chỉ tiến nên không đẩy trùng; lần chạy đầu trên CSDL đã có dữ liệu thì **chỉ
   * đặt mốc**, không dội lại cả lịch sử vào mặt người dùng.
   *
   * Người đang không mở trình duyệt thì bỏ qua: họ sẽ thấy khi tải trang, và giữ lại cũng vô ích.
   */
  function sweepSse(limit = 500) {
    try {
      if (!settings) return 0;
      // Phân biệt CHƯA QUÉT BAO GIỜ (chưa có khóa) với ĐÃ QUÉT TỚI 0 (bảng trống lúc đặt mốc).
      const moc = settings.get(SSE_SWEEP_KEY, null);
      if (moc === null || moc === undefined || moc === '') {
        settings.set(SSE_SWEEP_KEY, Number(db.value('SELECT COALESCE(MAX(id), 0) FROM notifications')) || 0);
        return 0;
      }
      if (!clients.size) return 0; // Không ai đang mở: để mốc nguyên, đẩy ở vòng sau.
      const last = Number(moc) || 0;
      const rows = db.all(
        'SELECT id, user_id, type, title, body, link, created_at, action FROM notifications WHERE id > ? ORDER BY id LIMIT ?',
        last, limit
      );
      if (!rows.length) return 0;
      let n = 0;
      for (const r of rows) {
        if (!clients.has(Number(r.user_id))) continue;
        push(r.user_id, 'notification', {
          id: r.id, title: r.title, body: r.body, link: r.link, type: r.type,
          created_at: r.created_at, action: !!Number(r.action)
        });
        n += 1;
      }
      settings.set(SSE_SWEEP_KEY, rows[rows.length - 1].id);
      return n;
    } catch (e) { console.error('[notify] sweepSse:', e.message); return 0; }
  }
  /**
   * Đẩy sự kiện thời gian thực cho giao diện module (không lưu thông báo):
   * trình duyệt nhận window event 'qtdh:<module>' với detail = { module, type, data }.
   */
  function emit(userIds, module, type, data) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(Number))];
    for (const uid of ids) push(uid, 'module', { module, type, data });
  }
  return { send, push, emit, sseHandler, onlineUserIds, sweepSse, SSE_SWEEP_JOB, SSE_SWEEP_KEY, isOnline: (uid) => clients.has(Number(uid)), broadcast: (event, payload) => { for (const uid of clients.keys()) push(uid, event, payload); } };
}

function createComments(db, entities, notify, audit, loadUser = null) {
  function list(user, type, id) {
    if (!entities.canView(user, type, id)) throw new HttpError(403, 'Bạn không có quyền xem nội dung này');
    const rows = db.all(`SELECT c.*, u.full_name AS user_name, u.avatar_color
                         FROM comments c JOIN users u ON u.id = c.user_id
                         WHERE c.entity = ? AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, type, id);
    const files = db.all(`SELECT id, original_name, mime, size, entity_id FROM files
                          WHERE entity = 'comment' AND deleted_at IS NULL AND entity_id IN (
                            SELECT id FROM comments WHERE entity = ? AND entity_id = ?)`, type, id);
    for (const r of rows) r.files = files.filter((f) => f.entity_id === r.id);
    return rows;
  }
  function add(req, type, id, body, fileIds = []) {
    const user = req.user;
    if (!entities.canComment(user, type, id)) throw new HttpError(403, 'Bạn không có quyền bình luận');
    body = String(body || '').trim();
    if (!body && !fileIds.length) throw new HttpError(400, 'Nội dung bình luận trống');
    if (body.length > 10000) throw new HttpError(400, 'Bình luận quá dài');
    const t = now();
    const cid = db.run(`INSERT INTO comments (entity, entity_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)`,
      type, id, user.id, body, t).id;
    if (fileIds.length) {
      db.run(`UPDATE files SET entity = 'comment', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND id IN (${fileIds.map(() => '?').join(',')})`,
        cid, user.id, ...fileIds);
    }
    const comment = db.get('SELECT * FROM comments WHERE id = ?', cid);
    notifyAdded(user, comment);
    // Nhật ký chỉ ghi mã bình luận: nội dung thuộc về đối tượng (có thể là văn bản mật, bảng riêng…) mà người đọc
    // nhật ký chưa chắc được xem.
    audit.log(req, 'comment', type, id, `Bình luận #${comment.id}`);
    return comment;
  }
  /** Thông báo cho một bình luận vừa ghi. Cổng Rust ghi bình luận rồi gọi qua `/_internal/events`. */
  function notifyAdded(user, comment) {
    const { entity: type, entity_id: id } = comment;
    const body = comment.body || '';
    const def = entities.get(type);
    // Thông báo cho người liên quan (+ người được nhắc @username)
    try {
      // Người theo dõi cũng chỉ được báo khi họ xem được đối tượng (như người được nhắc tên bên dưới): trích đoạn
      // bình luận đi kèm thông báo, nên "cán bộ phụ trách" không có quyền phân hệ không được nhận.
      const canSee = (uid) => {
        if (!loadUser) return true;
        const u = loadUser(Number(uid));
        try { return !!u && entities.canView(u, type, id); } catch (_) { return false; }
      };
      const watchers = (def && def.watchers ? def.watchers(id) || [] : []).filter(canSee);
      const mentions = [...body.matchAll(/@([a-z0-9_.]+)/gi)].map((m) => m[1].toLowerCase());
      // Chỉ báo cho người được nhắc nếu họ xem được đối tượng (không lộ tiêu đề kênh riêng, hồ sơ mật…)
      const mentionIds = (mentions.length
        ? db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND lower(username) IN (${mentions.map(() => '?').join(',')})`, ...mentions).map((r) => r.id)
        : []).filter((uid) => {
        if (!loadUser) return true;
        const u = loadUser(uid);
        try { return !!u && entities.canView(u, type, id); } catch (_) { return false; }
      });
      const title = def && def.title ? def.title(id) : type;
      const link = def && def.link ? def.link(id) : null;
      // Người được nhắc tên nhận thông báo loại comment.mention (thẻ "Nhắc tới tôi"); người theo dõi còn lại nhận 'comment'
      const mentionSet = new Set(mentionIds.map(Number));
      notify.send((watchers || []).filter((w) => !mentionSet.has(Number(w))), {
        type: 'comment', title: `${user.full_name} bình luận: ${title}`, body: body.slice(0, 200),
        link, entity: type, entityId: id, actorId: user.id,
      });
      if (mentionSet.size) {
        notify.send([...mentionSet], {
          type: 'comment.mention', title: `${user.full_name} nhắc tới bạn: ${title}`, body: body.slice(0, 200),
          link, entity: type, entityId: id, actorId: user.id,
        });
      }
      if (def && def.onComment) def.onComment(user, id, comment);
    } catch (e) { console.error('[comments]', e.message); }
  }
  /** Người dùng còn xem được đối tượng của bình luận không (thực thể không đăng ký ⇒ theo `entities.canView`). */
  const canSeeEntity = (user, c) => { try { return !!entities.canView(user, c.entity, c.entity_id); } catch (_) { return false; } };
  function remove(req, cid) {
    const c = db.get('SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL', cid);
    if (!c) throw new HttpError(404, 'Không tìm thấy bình luận');
    // Quản trị (`*`) chỉ dọn được bình luận trên đối tượng mình XEM được — không với tay vào văn bản mật, bảng riêng…
    const asAdmin = req.user.perms.has('*') && canSeeEntity(req.user, c);
    if (c.user_id !== req.user.id && !asAdmin) throw new HttpError(403, 'Chỉ người viết mới được xóa bình luận');
    db.run('UPDATE comments SET deleted_at = ? WHERE id = ?', now(), cid);
    audit.log(req, 'comment.delete', c.entity, c.entity_id, `Xóa bình luận #${c.id}`);
  }
  function update(req, cid, body) {
    const c = db.get('SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL', cid);
    if (!c) throw new HttpError(404, 'Không tìm thấy bình luận');
    if (c.user_id !== req.user.id) throw new HttpError(403, 'Chỉ người viết mới được sửa bình luận');
    // Đã mất quyền xem đối tượng (bị gỡ khỏi kênh, hồ sơ chuyển mật…) thì không ghi tiếp vào đó được nữa.
    if (!canSeeEntity(req.user, c)) throw new HttpError(403, 'Bạn không còn quyền với nội dung này');
    db.run('UPDATE comments SET body = ?, updated_at = ? WHERE id = ?', String(body || '').trim(), now(), cid);
  }
  const count = (type, id) => db.value('SELECT COUNT(*) FROM comments WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL', type, id);
  return { list, add, remove, update, count, notifyAdded };
}

/**
 * Lịch làm việc: tính ngày làm việc (bỏ T7, CN và ngày lễ trong bảng holidays).
 * Bảng holidays (khai báo được cho nhiều năm): date, name, part ('full' | 'morning' | 'afternoon' = buổi được nghỉ),
 * kind ('holiday' = nghỉ lễ, nghỉ bù | 'makeup' = ngày ĐI LÀM BÙ, kể cả thứ Bảy, Chủ nhật).
 * Tương thích cũ: holidaySet() vẫn là Set các ngày nghỉ CẢ NGÀY; isWorkingDay(d, hs) trả true cho ngày nghỉ nửa ngày
 * (vẫn có buổi làm việc) và cho ngày làm bù. Hàm mới: workingFraction, dayInfo, offPart, isMakeupDay, entriesBetween,
 * workingDaysBetween(from, to, { fractional: true }) tính cả nửa ngày (0,5).
 */
function createCalendar(db, settings) {
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  /** Set ngày nghỉ cả ngày; kèm hs.half (Map ngày → buổi nghỉ), hs.makeup (Set ngày làm bù), hs.names (Map ngày → tên). */
  function holidaySet() {
    const rows = db.all('SELECT date, name, part, kind FROM holidays');
    const hs = new Set();
    hs.half = new Map(); hs.makeup = new Set(); hs.names = new Map();
    for (const r of rows) {
      hs.names.set(r.date, r.name);
      if (r.kind === 'makeup') hs.makeup.add(r.date);
      else if (r.part === 'morning' || r.part === 'afternoon') hs.half.set(r.date, r.part);
      else hs.add(r.date);
    }
    return hs;
  }
  const isMakeupDay = (dateStr, hs = holidaySet()) => !!(hs.makeup && hs.makeup.has(String(dateStr).slice(0, 10)));
  function isWorkingDay(dateStr, hs = holidaySet()) {
    const d = parse(dateStr);
    const key = ymd(d);
    if (hs.makeup && hs.makeup.has(key)) return true;
    const workSat = settings.get('work.saturday', false);
    const dow = d.getDay();
    if (dow === 0) return false;
    if (dow === 6 && !workSat) return false;
    return !hs.has(key);
  }
  /** Buổi được nghỉ trong một ngày làm việc: null | 'morning' | 'afternoon'; ngày không làm việc trả 'full'. */
  function offPart(dateStr, hs = holidaySet()) {
    if (!isWorkingDay(dateStr, hs)) return 'full';
    const key = String(dateStr).slice(0, 10);
    return (hs.half && hs.half.get(key)) || null;
  }
  /** Phần ngày làm việc: 1 (cả ngày), 0,5 (nghỉ lễ nửa ngày), 0 (nghỉ). */
  function workingFraction(dateStr, hs = holidaySet()) {
    const p = offPart(dateStr, hs);
    return p === 'full' ? 0 : p ? 0.5 : 1;
  }
  /** Thông tin một ngày: { date, working, fraction, off_part, holiday (tên), makeup, weekend }. */
  function dayInfo(dateStr, hs = holidaySet()) {
    const key = ymd(parse(dateStr));
    const dow = parse(key).getDay();
    return {
      date: key, working: isWorkingDay(key, hs), fraction: workingFraction(key, hs), off_part: offPart(key, hs),
      holiday: hs.names ? hs.names.get(key) || null : null, makeup: isMakeupDay(key, hs), weekend: dow === 0 || dow === 6,
    };
  }
  /** Số ngày làm việc trong khoảng [from, to] (bao gồm hai đầu). { fractional: true } → ngày nghỉ nửa ngày tính 0,5. */
  function workingDaysBetween(from, to, { fractional = false } = {}) {
    const hs = holidaySet();
    let d = parse(from); const end = parse(to); let n = 0;
    while (d <= end) {
      const key = ymd(d);
      n += fractional ? workingFraction(key, hs) : (isWorkingDay(key, hs) ? 1 : 0);
      d.setDate(d.getDate() + 1);
    }
    return n;
  }
  /** Cộng n ngày làm việc vào một ngày. */
  function addWorkingDays(from, n) {
    const hs = holidaySet();
    const d = parse(from); let added = 0;
    while (added < n) { d.setDate(d.getDate() + 1); if (isWorkingDay(ymd(d), hs)) added++; }
    return ymd(d);
  }
  /** Các dòng khai báo (nghỉ lễ, nghỉ nửa ngày, làm bù) trong khoảng [from, to]. */
  const entriesBetween = (from, to) => db.all('SELECT id, date, name, part, kind FROM holidays WHERE date BETWEEN ? AND ? ORDER BY date', String(from).slice(0, 10), String(to).slice(0, 10));
  // holidaySet(): truyền vào isWorkingDay(d, hs) / workingFraction(d, hs) khi gọi nhiều lần để tránh truy vấn lặp
  return { isWorkingDay, workingDaysBetween, addWorkingDays, holidaySet, ymd, parse, isMakeupDay, offPart, workingFraction, dayInfo, entriesBetween };
}

module.exports = { createSettings, createAudit, createEntities, createNotify, createComments, createCalendar, isActionType, isMentionType };
