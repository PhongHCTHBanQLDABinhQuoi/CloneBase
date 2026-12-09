'use strict';
/**
 * GỬI VĂN BẢN ĐI QUA THƯ ĐIỆN TỬ cho nơi nhận bên ngoài:
 *  - danh bạ cơ quan nhận (tên, thư điện tử, địa chỉ);
 *  - ctx.mail chưa hỗ trợ tệp đính kèm → gửi LIÊN KẾT TẢI có thời hạn: /api/public/docs/d/<mã bí mật>
 *    (lưu băm SHA-256 của mã, hết hạn cấu hình được, giới hạn tần suất theo IP và theo mã);
 *  - chỉ gửi văn bản đã phát hành, KHÔNG gửi văn bản mật qua thư điện tử (Luật Bảo vệ bí mật nhà nước 2018);
 *  - nhật ký gửi và lượt tải.
 */
const fs = require('fs');
const crypto = require('crypto');
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, sendCsv, HttpError } = require('../../core/http');
const { createZip } = require('../../lib/zip');
const { fmtD } = require('./routes-incoming');

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const linkDays = (settings) => Math.max(1, Math.min(60, Number(settings.get('docs.send_link_days', 7)) || 7));

function buildSendRoutes(r, ctx, svc) {
  const { db, rbac, audit, settings, mail } = ctx;
  const P = C.PERM;
  r.param('cid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('sid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const requireSetup = (req) => { if (!svc.canSetup(req.user)) throw forbidden('Chỉ văn thư hoặc quản trị được quản lý danh bạ'); };

  // ------------------------------------------------------------ Danh bạ cơ quan nhận
  r.get('/contacts', (req, res) => {
    const q = String(req.query.q || '').trim();
    const all = req.query.all === '1';
    const rows = db.all(`SELECT * FROM doc_contacts WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'}
                         ${q ? 'AND (name LIKE ? OR email LIKE ? OR group_name LIKE ?)' : ''} ORDER BY COALESCE(group_name, ''), name LIMIT 1000`,
    ...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []));
    res.json(rows);
  });
  const cSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên cơ quan, tổ chức nhận' },
    email: { type: 'string', max: 200, label: 'Thư điện tử' }, address: { type: 'string', max: 500 }, phone: { type: 'string', max: 50 },
    group_name: { type: 'string', max: 100 }, note: { type: 'string', max: 1000 }, active: { type: 'bool' },
  };
  const checkEmail = (e) => { if (e && !EMAIL_RE.test(e)) throw badRequest('Địa chỉ thư điện tử không hợp lệ'); };
  r.post('/contacts', ah(async (req, res) => {
    requireSetup(req);
    const b = validate(req.body, cSchema);
    checkEmail(b.email);
    const t = now();
    const id = db.insert('doc_contacts', { ...b, email: b.email || null, active: b.active === false ? 0 : 1, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'doc.contact.create', 'doc_contact', id, `Thêm nơi nhận: ${b.name}`);
    res.json({ id });
  }));
  r.put('/contacts/:cid', ah(async (req, res) => {
    requireSetup(req);
    const c = db.get('SELECT * FROM doc_contacts WHERE id = ? AND deleted_at IS NULL', toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy nơi nhận');
    const b = validate(req.body, cSchema, { partial: true });
    if (b.email !== undefined) checkEmail(b.email);
    if (b.active !== undefined) b.active = b.active ? 1 : 0;
    db.update('doc_contacts', c.id, { ...b, updated_at: now() });
    audit.log(req, 'doc.contact.update', 'doc_contact', c.id, `Sửa nơi nhận: ${c.name}`, b);
    res.json({ ok: true });
  }));
  r.delete('/contacts/:cid', ah(async (req, res) => {
    requireSetup(req);
    const c = db.get('SELECT * FROM doc_contacts WHERE id = ? AND deleted_at IS NULL', toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy nơi nhận');
    db.update('doc_contacts', c.id, { deleted_at: now() });
    audit.log(req, 'doc.contact.delete', 'doc_contact', c.id, `Xóa nơi nhận: ${c.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Gửi văn bản đi
  const SEND_SQL = `SELECT s.*, u.full_name AS sent_by_name FROM doc_sends s LEFT JOIN users u ON u.id = s.sent_by`;
  const sendRow = (s) => {
    const n = now();
    const st = s.revoked_at ? 'revoked' : s.expires_at < n ? 'expired' : s.download_count ? 'downloaded' : (s.status === 'queued' ? 'queued' : s.status);
    let mailStatus = null;
    if (s.mail_id) { const m = db.get('SELECT status, last_error FROM email_queue WHERE id = ?', s.mail_id); mailStatus = m ? m.status : null; }
    return { ...s, token_hash: undefined, state: st, mail_status: mailStatus };
  };
  r.get('/outgoing/:id/sends', (req, res) => {
    const d = svc.getOut(toInt(req.params.id));
    if (!d || !svc.canViewOut(req.user, d)) throw notFound('Không tìm thấy văn bản đi');
    res.json({
      items: db.all(`${SEND_SQL} WHERE s.doc_kind = 'out' AND s.doc_id = ? ORDER BY s.id DESC`, d.id).map(sendRow),
      mail_configured: mail.isConfigured(), can_send: rbac.can(req.user, P.outIssue) && d.status === 'issued' && !svc.isSecret(d),
      link_days: linkDays(settings), signed_count: svc.countFiles('doc_outgoing_signed', d.id),
    });
  });
  r.post('/outgoing/:id/send', ah(async (req, res) => {
    const d = svc.getOut(toInt(req.params.id));
    if (!d || !svc.canViewOut(req.user, d)) throw notFound('Không tìm thấy văn bản đi');
    if (!rbac.can(req.user, P.outIssue)) throw forbidden('Chỉ văn thư được gửi văn bản ra ngoài');
    if (d.status !== 'issued') throw badRequest('Chỉ gửi văn bản đã phát hành');
    if (svc.isSecret(d)) throw badRequest('Không gửi văn bản mật qua thư điện tử (Luật Bảo vệ bí mật nhà nước 2018) — phát hành theo đường bưu chính, giao trực tiếp');
    if (!mail.isConfigured()) throw badRequest('Chưa cấu hình máy chủ thư (SMTP) — quản trị hệ thống cần cấu hình trước khi gửi');
    if (!svc.countFiles('doc_outgoing_signed', d.id)) throw badRequest('Văn bản chưa có bản đã ký để gửi');
    const b = validate(req.body, {
      contact_ids: { type: 'array', of: 'int' }, emails: { type: 'string', max: 5000 },
      days: { type: 'int', min: 1, max: 60, label: 'Số ngày hiệu lực liên kết' }, message: { type: 'string', max: 3000 },
    });
    const targets = [];
    for (const cid of svc.uniq(b.contact_ids)) {
      const c = db.get('SELECT * FROM doc_contacts WHERE id = ? AND deleted_at IS NULL', cid);
      if (!c) throw badRequest('Nơi nhận không hợp lệ');
      if (!c.email || !EMAIL_RE.test(c.email)) throw badRequest(`${c.name} chưa có địa chỉ thư điện tử hợp lệ`);
      targets.push({ contact_id: c.id, name: c.name, email: c.email.trim() });
    }
    for (const e of String(b.emails || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) {
      if (!EMAIL_RE.test(e)) throw badRequest(`Địa chỉ thư điện tử không hợp lệ: ${e}`);
      targets.push({ contact_id: null, name: null, email: e });
    }
    const seen = new Set();
    const list = targets.filter((x) => { const k = x.email.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    if (!list.length) throw badRequest('Chọn nơi nhận trong danh bạ hoặc nhập địa chỉ thư điện tử');
    if (list.length > 100) throw badRequest('Tối đa 100 nơi nhận mỗi lần gửi');
    const days = b.days || linkDays(settings);
    const exp = now(new Date(Date.now() + days * 86400000));
    const base = (mail.appUrl() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const orgName = settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
    const t = now();
    const out = [];
    for (const x of list) {
      const token = crypto.randomBytes(24).toString('base64url');
      const url = `${base}/api/public/docs/d/${token}`;
      const lines = [
        `${orgName} gửi văn bản số ${d.symbol} ngày ${fmtD(d.issued_date)}${d.summary ? `: ${d.summary}` : ''}.`,
        b.message ? b.message : null,
        `Liên kết tải văn bản có hiệu lực đến ${exp.slice(11, 16)} ngày ${fmtD(exp.slice(0, 10))}. Vui lòng không chuyển tiếp liên kết cho người khác.`,
      ].filter(Boolean);
      const lay = mail.layout({ title: `Văn bản số ${d.symbol}`, lines, button: { label: 'Tải văn bản', url }, footer: 'Thư gửi tự động từ hệ thống quản lý văn bản, vui lòng không trả lời thư này.' });
      const sid = db.insert('doc_sends', {
        doc_kind: 'out', doc_id: d.id, contact_id: x.contact_id, name: x.name, email: x.email, token_hash: sha(token), expires_at: exp,
        message: b.message || null, status: 'queued', sent_by: req.user.id, sent_at: t, created_at: t,
      });
      const mid = mail.enqueue({ to: x.email, subject: `[${settings.get('org.short_name', 'Ban QLDA Bình Quới')}] Văn bản số ${d.symbol}`, text: lay.text, html: lay.html, kind: 'doc_send', priority: 1 });
      db.update('doc_sends', sid, { mail_id: mid || null, status: mid ? 'queued' : 'failed' });
      out.push({ id: sid, email: x.email, queued: !!mid });
    }
    svc.hist('out', d.id, req.user.id, 'send', `gửi qua thư điện tử tới ${list.length} nơi nhận: ${list.map((x) => x.name || x.email).join('; ')} (liên kết tải hiệu lực ${days} ngày)`.slice(0, 2000));
    audit.log(req, 'doc_outgoing.email', 'doc_outgoing', d.id, `Gửi văn bản ${d.symbol} qua thư điện tử tới ${list.length} nơi nhận`, { emails: list.map((x) => x.email), days });
    res.json({ ok: true, count: out.length, items: out, expires_at: exp });
  }));
  r.post('/sends/:sid/revoke', ah(async (req, res) => {
    if (!rbac.can(req.user, P.outIssue)) throw forbidden('Chỉ văn thư được thu hồi liên kết');
    const s = db.get('SELECT * FROM doc_sends WHERE id = ?', toInt(req.params.sid));
    if (!s) throw notFound('Không tìm thấy lượt gửi');
    if (s.revoked_at) throw badRequest('Liên kết đã bị thu hồi');
    db.update('doc_sends', s.id, { revoked_at: now(), revoked_by: req.user.id });
    svc.hist('out', s.doc_id, req.user.id, 'send_revoke', `thu hồi liên kết tải đã gửi ${s.email}`);
    audit.log(req, 'doc_outgoing.email_revoke', 'doc_outgoing', s.doc_id, `Thu hồi liên kết tải gửi ${s.email}`);
    res.json({ ok: true });
  }));
  /** Nhật ký gửi văn bản qua thư điện tử (toàn cơ quan). */
  r.get('/sends', (req, res) => {
    if (!rbac.can(req.user, P.outIssue) && !rbac.can(req.user, P.viewAll)) throw forbidden('Chỉ văn thư, lãnh đạo được xem nhật ký gửi');
    const from = String(req.query.from || '0000').slice(0, 10); const to = String(req.query.to || '9999').slice(0, 10);
    const rows = db.all(`${SEND_SQL} WHERE substr(s.sent_at, 1, 10) BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 2000`, from, to).map((s) => {
      const d = svc.getOut(s.doc_id);
      return { ...sendRow(s), symbol: d ? d.symbol : '', summary: d ? d.summary : '' };
    });
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, 'nhat-ky-gui-van-ban.csv', [
        { label: 'Thời điểm gửi', key: 'sent_at' }, { label: 'Số, ký hiệu', key: 'symbol' }, { label: 'Trích yếu', key: 'summary' },
        { label: 'Nơi nhận', value: (x) => x.name || '' }, { label: 'Thư điện tử', key: 'email' }, { label: 'Người gửi', key: 'sent_by_name' },
        { label: 'Hết hạn liên kết', key: 'expires_at' }, { label: 'Lượt tải', key: 'download_count' }, { label: 'Tải lần đầu', key: 'first_download_at' },
        { label: 'Trạng thái', value: (x) => ({ queued: 'Đã xếp hàng gửi', downloaded: 'Đã tải', expired: 'Hết hạn', revoked: 'Đã thu hồi', failed: 'Lỗi' }[x.state] || x.state) },
      ], rows);
    }
    res.json(rows);
  });
  void HttpError;
}

/** Route công khai: tải văn bản bằng mã bí mật (không cần đăng nhập). */
function buildPublicSendRoutes(r, ctx, svc) {
  const { db, auth, files } = ctx;
  const tooMany = () => new HttpError(429, 'Quá nhiều lượt truy cập. Vui lòng thử lại sau ít phút.');
  const page = (res, status, title, msg) => {
    res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'no-store');
    const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    res.end(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title></head>
<body style="font-family:Arial,sans-serif;max-width:560px;margin:60px auto;padding:0 18px;color:#1f2937"><h1 style="font-size:20px">${e(title)}</h1><p>${e(msg)}</p></body></html>`);
  };
  r.get('/d/:token', ah(async (req, res) => {
    const ip = req.ip || '';
    if (!auth.limiter.hit(`docs-dl:ip:${ip}`, 30, 10 * 60000)) throw tooMany();
    const token = String(req.params.token || '');
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return page(res, 404, 'Liên kết không hợp lệ', 'Liên kết tải văn bản không đúng hoặc đã bị thay đổi.');
    const s = db.get('SELECT * FROM doc_sends WHERE token_hash = ?', sha(token));
    if (!s) return page(res, 404, 'Liên kết không hợp lệ', 'Liên kết tải văn bản không đúng hoặc đã bị thay đổi.');
    if (!auth.limiter.hit(`docs-dl:send:${s.id}`, 20, 60 * 60000)) throw tooMany();
    const log = (ok) => db.run('INSERT INTO doc_send_hits (send_id, at, ip, user_agent, ok) VALUES (?, ?, ?, ?, ?)', s.id, now(), ip.slice(0, 64), String(req.headers['user-agent'] || '').slice(0, 200), ok ? 1 : 0);
    if (s.revoked_at) { log(false); return page(res, 410, 'Liên kết đã bị thu hồi', 'Cơ quan gửi đã thu hồi liên kết này. Vui lòng liên hệ văn thư cơ quan gửi.'); }
    if (s.expires_at < now()) { log(false); return page(res, 410, 'Liên kết đã hết hạn', 'Liên kết tải văn bản đã hết thời hạn. Vui lòng liên hệ văn thư cơ quan gửi để được gửi lại.'); }
    const d = svc.getOut(s.doc_id);
    if (!d || d.status !== 'issued' || svc.isSecret(d)) { log(false); return page(res, 404, 'Văn bản không còn được cung cấp', 'Văn bản không còn được cung cấp qua liên kết này.'); }
    const list = db.all(`SELECT * FROM files WHERE entity = 'doc_outgoing_signed' AND entity_id = ? AND deleted_at IS NULL ORDER BY id`, d.id)
      .filter((f) => { try { return fs.existsSync(files.absPath(f)); } catch (_) { return false; } });
    if (!list.length) { log(false); return page(res, 404, 'Chưa có tệp văn bản', 'Văn bản chưa có tệp để tải. Vui lòng liên hệ văn thư cơ quan gửi.'); }
    log(true);
    db.run('UPDATE doc_sends SET download_count = download_count + 1, first_download_at = COALESCE(first_download_at, ?), last_download_at = ?, last_ip = ?, status = ? WHERE id = ?', now(), now(), ip.slice(0, 64), 'downloaded', s.id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    if (list.length === 1) {
      const f = list[0];
      res.setHeader('Content-Type', f.mime || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
      return fs.createReadStream(files.absPath(f)).pipe(res);
    }
    const used = new Set();
    const zip = createZip(list.map((f) => {
      let n = f.original_name; let i = 1;
      while (used.has(n)) n = f.original_name.replace(/(\.[^.]+)?$/, `-${++i}$1`);
      used.add(n);
      return { name: n, data: fs.readFileSync(files.absPath(f)) };
    }));
    const zipName = `van-ban-${String(d.symbol || d.id).replace(/[^\w.-]+/g, '-')}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`);
    res.end(zip);
  }));
}

module.exports = { buildSendRoutes, buildPublicSendRoutes };
