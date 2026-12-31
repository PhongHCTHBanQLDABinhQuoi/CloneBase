'use strict';
/**
 * Thư điện tử (nodemailer):
 *  - Cấu hình SMTP lưu trong settings (khóa mail.*). Mật khẩu SMTP KHÔNG bao giờ trả về giao diện,
 *    chỉ báo "đã đặt" (pass_set).
 *  - Hàng đợi email trong CSDL (bảng email_queue), gửi nền bằng ctx.scheduler (tác vụ core.mail_queue),
 *    thử lại tối đa 5 lần (chờ 1, 5, 15, 60 phút), không chặn yêu cầu HTTP.
 *  - Gửi email theo thông báo: ctx.notify.send(...) → nếu người nhận có email và đã bật nhận email
 *    cho nhóm thông báo đó (users.email_notify) thì xếp thư vào hàng đợi.
 *
 * Kiểm thử không gửi thư thật: đặt biến môi trường MAIL_TRANSPORT=file → thư được ghi ra
 * <DATA_DIR>/mail-out/*.eml (hoặc thư mục MAIL_OUT_DIR) thay vì gửi qua SMTP.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { now, HttpError } = require('./http');

const K = {
  host: 'mail.host', port: 'mail.port', secure: 'mail.secure', user: 'mail.user', pass: 'mail.pass',
  from_addr: 'mail.from_addr', from_name: 'mail.from_name', app_url: 'mail.app_url',
};
const JOB = 'core.mail_queue';
const SWEEP_JOB = 'core.notify_mail';
/** Mốc đã quét của `sweepNotifyMail` — id thông báo cuối cùng đã xét. */
const SWEEP_KEY = 'mail.notify_swept_id';
/** Thông báo cũ hơn mốc này thì bỏ qua: sau một đợt ngừng máy, đừng dội cả tồn đọng vào hộp thư. */
const SWEEP_MAX_AGE_H = 24;
const MAX_ATTEMPTS = 5;
const BACKOFF_MIN = [1, 5, 15, 60];
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function createMail({ db, config, settings, scheduler, getModules = () => [] }) {
  const fileMode = String(process.env.MAIL_TRANSPORT || '').toLowerCase() === 'file';
  const outDir = process.env.MAIL_OUT_DIR ? path.resolve(process.env.MAIL_OUT_DIR) : path.join(config.dataDir, 'mail-out');

  // ---------------------------------------------------------------- Cấu hình
  function getConfig() {
    const user = String(settings.get(K.user, '') || '');
    return {
      host: String(settings.get(K.host, '') || ''),
      port: Number(settings.get(K.port, 587)) || 587,
      secure: String(settings.get(K.secure, 'starttls') || 'starttls'),
      user,
      from_addr: String(settings.get(K.from_addr, '') || ''),
      from_name: String(settings.get(K.from_name, '') || ''),
      app_url: String(settings.get(K.app_url, '') || '').replace(/\/+$/, ''),
      pass_set: !!settings.get(K.pass, ''),
      transport: fileMode ? 'file' : 'smtp',
    };
  }
  const fromAddr = (c) => c.from_addr || (EMAIL_RE.test(c.user) ? c.user : '');
  function isConfigured() { const c = getConfig(); return !!(c.host && fromAddr(c)); }
  const appUrl = () => getConfig().app_url;
  const orgShort = () => settings.get('org.short_name', 'Ban QLDA Bình Quới');
  const orgName = () => settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  const appName = () => settings.get('org.app_name', 'Hệ thống Quản trị – Điều hành');

  /** Lưu cấu hình (data đã kiểm tra). pass: chuỗi rỗng/undefined = giữ nguyên; clear_pass = xóa. */
  function saveConfig(data, userId) {
    for (const k of ['host', 'port', 'secure', 'user', 'from_addr', 'from_name', 'app_url']) {
      if (data[k] !== undefined) settings.set(K[k], data[k] === null ? '' : data[k], userId);
    }
    if (data.clear_pass) settings.set(K.pass, '', userId);
    else if (data.pass) settings.set(K.pass, String(data.pass), userId);
  }

  // ---------------------------------------------------------------- Gửi
  function transportFor(c) {
    if (fileMode) return nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
    return nodemailer.createTransport({
      host: c.host, port: c.port,
      secure: c.secure === 'tls', requireTLS: c.secure === 'starttls', ignoreTLS: c.secure === 'none',
      auth: c.user ? { user: c.user, pass: String(settings.get(K.pass, '') || '') } : undefined,
      connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 30000,
    });
  }
  async function deliver(transport, c, msg) {
    const addr = fromAddr(c);
    const info = await transport.sendMail({
      from: c.from_name ? { name: c.from_name, address: addr } : addr,
      to: msg.to, subject: msg.subject, text: msg.text || '', html: msg.html || undefined,
      attachments: msg.attachments,
    });
    if (fileMode && info && info.message) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.eml`), info.message);
    }
    return info;
  }
  /** Gửi ngay (dùng cho thư thử của quản trị). Ném lỗi nếu thất bại. */
  async function sendNow(msg) {
    if (!isConfigured()) throw new HttpError(400, 'Chưa cấu hình máy chủ thư (SMTP)');
    const c = getConfig();
    const t = transportFor(c);
    try { return await deliver(t, c, msg); } finally { try { t.close(); } catch (_) { /* bỏ qua */ } }
  }

  /** Xếp thư vào hàng đợi; trả về id hoặc null nếu địa chỉ không hợp lệ. */
  function enqueue({ to, userId = null, subject, text = '', html = null, kind = 'notify', priority = 0 }) {
    to = String(to || '').trim();
    if (!EMAIL_RE.test(to) || to.length > 200) return null;
    const id = db.run(`INSERT INTO email_queue (to_addr, user_id, kind, priority, subject, body_text, body_html, status, attempts, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
    to, userId, kind, priority, String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 300), text, html, now()).id;
    kick();
    return id;
  }
  // Đánh thức tác vụ nền của scheduler sớm (không chờ chu kỳ 1 phút); vẫn chạy ngoài yêu cầu HTTP.
  let kickTimer = null;
  function kick() {
    if (config.disableJobs || kickTimer || !scheduler) return;
    kickTimer = setTimeout(() => { kickTimer = null; scheduler.runNow(JOB); }, 1500);
    if (kickTimer.unref) kickTimer.unref();
  }

  // Thư đặt lại mật khẩu chứa mã bí mật → xóa nội dung sau khi gửi xong / thất bại hẳn
  const scrub = (id) => db.run(`UPDATE email_queue SET body_text = '[đã xóa sau khi gửi]', body_html = NULL WHERE id = ?`, id);

  let running = false;
  async function processQueue() {
    if (running) return 0;
    running = true;
    let sent = 0;
    try {
      if (!isConfigured()) return 0;
      const rows = db.all(`SELECT * FROM email_queue WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
                           ORDER BY priority DESC, id LIMIT 25`, now());
      if (!rows.length) return 0;
      const c = getConfig();
      const t = transportFor(c);
      try {
        for (const m of rows) {
          if (m.kind === 'password_reset' && m.created_at < now(new Date(Date.now() - 30 * 60000))) {
            db.run(`UPDATE email_queue SET status = 'failed', last_error = 'Hết hạn trước khi gửi được' WHERE id = ?`, m.id);
            scrub(m.id);
            continue;
          }
          try {
            const attachments = db.all('SELECT name, content FROM email_attachments WHERE mail_id = ? ORDER BY id', m.id)
              .map((a) => ({ filename: a.name, content: Buffer.from(a.content) }));
            await deliver(t, c, { to: m.to_addr, subject: m.subject, text: m.body_text, html: m.body_html, attachments });
            // Không giữ thêm một bản hồ sơ trong CSDL sau khi đã gửi.
            db.run('DELETE FROM email_attachments WHERE mail_id = ?', m.id);
            db.run(`UPDATE email_queue SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?`, now(), m.id);
            if (m.kind === 'password_reset') scrub(m.id);
            sent++;
          } catch (e) {
            const attempts = (m.attempts || 0) + 1;
            const err = String((e && e.message) || e).slice(0, 500);
            if (attempts >= MAX_ATTEMPTS) {
              db.run(`UPDATE email_queue SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?`, attempts, err, m.id);
              if (m.kind === 'password_reset') scrub(m.id);
            } else {
              const wait = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)];
              db.run(`UPDATE email_queue SET attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?`,
                attempts, err, now(new Date(Date.now() + wait * 60000)), m.id);
            }
            console.error(`[mail] Gửi thư #${m.id} lỗi (lần ${attempts}):`, err);
          }
        }
      } finally { try { t.close(); } catch (_) { /* bỏ qua */ } }
    } finally { running = false; }
    return sent;
  }

  function stats() {
    const r = db.get(`SELECT
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN status = 'sent' AND sent_at >= ? THEN 1 ELSE 0 END) AS sent24h
      FROM email_queue`, now(new Date(Date.now() - 86400000))) || {};
    const lastErr = db.get(`SELECT last_error, created_at FROM email_queue WHERE status IN ('failed','pending') AND last_error IS NOT NULL ORDER BY id DESC LIMIT 1`);
    return { pending: r.pending || 0, failed: r.failed || 0, sent24h: r.sent24h || 0, last_error: lastErr ? lastErr.last_error : null };
  }
  function retryFailed() {
    const n = db.run(`UPDATE email_queue SET status = 'pending', attempts = 0, next_attempt_at = NULL
                      WHERE status = 'failed' AND (kind IS NULL OR kind <> 'password_reset')`).changes;
    if (n) kick();
    return n;
  }
  function purge() {
    db.run(`DELETE FROM email_queue WHERE status = 'sent' AND sent_at < ?`, now(new Date(Date.now() - 30 * 86400000)));
    db.run(`DELETE FROM email_queue WHERE status = 'failed' AND created_at < ?`, now(new Date(Date.now() - 90 * 86400000)));
    db.run('DELETE FROM email_attachments WHERE mail_id NOT IN (SELECT id FROM email_queue)');
  }

  // ---------------------------------------------------------------- Mẫu thư
  function layout({ title, lines = [], button, footer }) {
    const text = [title, '', ...lines, ...(button ? ['', `${button.label}: ${button.url}`] : []), '', '--', `${appName()}, ${orgName()}`, ...(footer ? [footer] : [])].join('\n');
    const html = `<!DOCTYPE html><html lang="vi"><body style="margin:0;padding:24px;background:#f6f9fe;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dfe7f1;border-radius:6px">
<tr><td style="padding:14px 22px;background:#1557b0;color:#ffffff;font-size:15px;font-weight:bold;border-radius:6px 6px 0 0">${esc(orgShort())}</td></tr>
<tr><td style="padding:22px">
<h1 style="margin:0 0 12px;font-size:18px;line-height:1.35">${esc(title)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.55">${esc(l).replace(/\n/g, '<br>')}</p>`).join('')}
${button ? `<p style="margin:18px 0 6px"><a href="${esc(button.url)}" style="display:inline-block;padding:10px 18px;background:#1557b0;color:#ffffff;text-decoration:none;border-radius:4px;font-weight:bold">${esc(button.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:14px 22px;border-top:1px solid #dfe7f1;font-size:12.5px;color:#475569">${esc(appName())}, ${esc(orgName())}${footer ? `<br>${esc(footer)}` : ''}</td></tr>
</table></body></html>`;
    return { text, html };
  }
  const linkFor = (p) => {
    const base = appUrl();
    if (!base || !p) return null;
    return `${base}/#${String(p).startsWith('/') ? p : `/${p}`}`;
  };

  // ---------------------------------------------------------------- Thông báo qua email
  const moduleList = () => (getModules() || []).filter((m) => m && m.id && m.id !== 'admin');
  /** Nhóm thông báo của một loại (type) thông báo: 'tasks', 'docs', 'comment', 'other'… */
  function categoryOf(type) {
    const t = String(type || '').toLowerCase();
    if (!t || t === 'info') return 'other';
    if (t === 'comment' || t.startsWith('comment.')) return 'comment';
    const p = t.split(/[._:\-/]/)[0];
    const ids = moduleList().map((m) => m.id);
    if (ids.includes(p)) return p;
    if (ids.includes(`${p}s`)) return `${p}s`;
    const near = ids.find((id) => id.startsWith(p) || p.startsWith(id));
    return near || 'other';
  }
  /** Danh sách nhóm thông báo; truyền moduleIds để lọc theo module người dùng được dùng. */
  function categories(moduleIds = null) {
    const list = moduleList()
      .filter((m) => !moduleIds || moduleIds.includes(m.id))
      .map((m) => ({ key: m.id, label: m.name || m.id }));
    list.push({ key: 'comment', label: 'Bình luận và nhắc tên' }, { key: 'other', label: 'Thông báo khác của hệ thống' });
    return list;
  }
  function prefsOf(raw) {
    try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
  }
  /** Gọi sau ctx.notify.send — xếp email cho người đã bật nhận email nhóm này. Không ném lỗi. */
  function onNotify(userIds, opts) {
    try {
      if (!userIds || !userIds.length || !isConfigured()) return 0;
      const cat = categoryOf(opts.type);
      const label = (categories().find((c) => c.key === cat) || {}).label || 'Thông báo';
      let n = 0;
      for (const uid of userIds) {
        const u = db.get(`SELECT id, email, email_notify, status FROM users WHERE id = ? AND deleted_at IS NULL`, uid);
        if (!u || u.status !== 'active' || !u.email || !EMAIL_RE.test(u.email)) continue;
        if (!prefsOf(u.email_notify).includes(cat)) continue;
        const subject = `[${orgShort()}] ${String(opts.title || 'Thông báo').slice(0, 200)}`;
        // Gộp: cùng tiêu đề đang chờ gửi cho cùng người → bỏ qua
        if (db.get(`SELECT 1 FROM email_queue WHERE user_id = ? AND status = 'pending' AND subject = ?`, u.id, subject)) continue;
        const url = linkFor(opts.link);
        const body = layout({
          title: String(opts.title || 'Thông báo'),
          lines: opts.body ? [String(opts.body).slice(0, 1000)] : [],
          button: url ? { label: 'Mở trong hệ thống', url } : null,
          footer: `Bạn nhận thư này vì đã chọn nhận "${label}" qua email. Thay đổi tại trang Thông tin cá nhân.`,
        });
        if (enqueue({ to: u.email, userId: u.id, subject, text: body.text, html: body.html, kind: `notify:${cat}` })) n++;
      }
      return n;
    } catch (e) { console.error('[mail] onNotify:', e.message); return 0; }
  }

  /**
   * Quét bảng `notifications` rồi xếp email cho người đã bật nhận nhóm thông báo đó.
   *
   * **Vì sao quét bảng chứ không gắn vào chỗ gửi.** Từ WAVE 8, **bản Rust phục vụ 100% HTTP**, nên
   * gần như mọi thông báo sinh từ thao tác người dùng đều do Rust ghi THẲNG vào bảng
   * `notifications` (36 chỗ trong mã Rust), không còn đi qua `createNotify` của Node — hook
   * `afterSend` vì thế chỉ còn bắt được số ít thông báo do chính tiến trình nền Node sinh ra.
   * Hậu quả đã xảy ra: người dùng bật "nhận email nhóm X" ở trang Thông tin cá nhân (trang này do
   * Rust phục vụ, `account.rs prefs_put`) mà **không nhận được thư nào**. Quét bảng bắt được CẢ HAI
   * nguồn bằng MỘT chỗ, thay vì phải sửa 36 chỗ rồi vẫn sót chỗ thứ 37 về sau.
   *
   * Chạy an toàn khi gọi lại: mốc `mail.notify_swept_id` chỉ tiến, nên không gửi trùng.
   * Lần chạy đầu trên một CSDL đã có sẵn dữ liệu thì **chỉ đặt mốc**, không gửi lại cả lịch sử.
   */
  function sweepNotifyMail(limit = 500) {
    try {
      if (!isConfigured()) return 0;
      // Phân biệt CHƯA QUÉT BAO GIỜ (chưa có khóa) với ĐÃ QUÉT TỚI 0 (bảng còn trống lúc đặt mốc).
      // Nếu chỉ xét giá trị rỗng/0 thì một CSDL mới dựng sẽ kẹt mãi ở nhánh "lần đầu" và không bao
      // giờ gửi thư nào — đúng lỗi đã mắc khi viết hàm này.
      const moc = settings.get(SWEEP_KEY, null);
      if (moc === null || moc === undefined || moc === '') {
        settings.set(SWEEP_KEY, Number(db.value('SELECT COALESCE(MAX(id), 0) FROM notifications')) || 0);
        return 0;
      }
      const last = Number(moc) || 0;
      const rows = db.all('SELECT id, user_id, type, title, body, link, created_at FROM notifications WHERE id > ? ORDER BY id LIMIT ?', last, limit);
      if (!rows.length) return 0;
      const cutoff = now(new Date(Date.now() - SWEEP_MAX_AGE_H * 3600 * 1000));
      let n = 0;
      for (const r of rows) {
        // Mốc vẫn tiến qua cả dòng bị bỏ vì quá cũ, nếu không sẽ kẹt mãi ở đó.
        if (String(r.created_at || '') >= cutoff) n += onNotify([r.user_id], { type: r.type, title: r.title, body: r.body, link: r.link });
      }
      settings.set(SWEEP_KEY, rows[rows.length - 1].id);
      return n;
    } catch (e) { console.error('[mail] sweepNotifyMail:', e.message); return 0; }
  }

  return {
    JOB, SWEEP_JOB, isConfigured, getConfig, saveConfig, appUrl, sendNow, enqueue, processQueue, kick, stats, retryFailed, purge,
    layout, linkFor, categoryOf, categories, prefsOf, onNotify, sweepNotifyMail, fileMode, EMAIL_RE,
  };
}

module.exports = { createMail };
