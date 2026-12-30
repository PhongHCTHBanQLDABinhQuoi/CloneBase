'use strict';
/**
 * API lõi: xác thực (kể cả xác thực hai lớp, quên mật khẩu), thông tin cá nhân (bảo mật, phiên, lịch sử đăng nhập,
 * ảnh đại diện, nhận thông báo qua email), danh bạ, thông báo, tệp, bình luận, tìm kiếm, trang tổng quan.
 */
const express = require('express');
const QRCode = require('qrcode');
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, unaccent, HttpError } = require('./http');
const sec = require('./security');

const FORGOT_MSG = 'Nếu thông tin bạn nhập khớp với một tài khoản có email, hướng dẫn đặt lại mật khẩu đã được gửi tới email đó. Liên kết có hiệu lực trong 30 phút.';
const AVATAR_MAX = 2 * 1024 * 1024;

/** Module tài khoản khách được dùng (đã loại module bị chặn); null nếu không phải khách. */
const guestModules = (user) => (user && user.is_guest ? (user.allowedModules || []) : null);
/** Module có được hiển thị/gọi với người dùng này không (khách: chỉ module được phép). */
function moduleAllowed(user, moduleId) {
  const g = guestModules(user);
  return !g || g.includes(moduleId);
}

function navFor(ctx, user) {
  const items = [];
  const g = guestModules(user);
  for (const m of ctx.modules) {
    for (const n of m.nav || []) {
      if (n.perm && !ctx.rbac.can(user, n.perm)) continue;
      // Khách: chỉ trang Tổng quan và module được phép (không danh bạ, sơ đồ tổ chức, quản trị)
      if (g && !(n.path === '/' || g.includes(m.id))) continue;
      items.push({ module: m.id, path: n.path, label: n.label, icon: n.icon || m.icon || 'grid', group: n.group || m.navGroup || 'main', order: n.order ?? m.order ?? 100 });
    }
  }
  return items.sort((a, b) => a.order - b.order);
}

/** Đường dẫn ảnh đại diện (có tham số phiên bản để trình duyệt lưu đệm), null nếu chưa có ảnh. */
function avatarUrl(u) {
  return u && u.avatar_path ? `/api/avatars/${u.id}?v=${encodeURIComponent(u.avatar_updated_at || '1')}` : null;
}

function publicUser(u) {
  return {
    id: u.id, username: u.username, full_name: u.full_name, email: u.email, phone: u.phone,
    department_id: u.department_id, department_name: u.department_name, position_id: u.position_id,
    position_name: u.position_name, title: u.title, is_manager: !!u.is_manager, job_group: u.job_group,
    avatar_color: u.avatar_color, roles: u.roles, roleNames: u.roleNames, perms: [...u.perms],
    managedDeptIds: u.managedDeptIds, manager_id: u.manager_id || null, directReportIds: u.directReportIds || [], must_change_password: !!u.must_change_password, last_login_at: u.last_login_at,
    avatar_url: avatarUrl(u), hide_phone: !!u.hide_phone, hide_email: !!u.hide_email,
    twofa_enabled: !!u.totp_enabled, twofa_required: !!u.twofa_required, must_setup_2fa: !!u.must_setup_2fa,
    birth_date: u.birth_date || null, hide_birth_date: u.hide_birth_date === undefined ? true : !!u.hide_birth_date,
    account_type: u.account_type || 'staff', is_guest: !!u.is_guest, guest_org: u.guest_org || null, expires_at: u.expires_at || null,
    allowed_modules: u.is_guest ? (u.allowedModules || []) : null, inherited_roles: u.inheritedRoles || [],
  };
}

function coreRoutes(app, ctx) {
  const { db, auth, rbac, notify, files, comments, audit, entities, settings, mail } = ctx;
  const r = express.Router({ caseSensitive: true, strict: true });
  const tooMany = (msg) => new HttpError(429, msg || 'Bạn đã thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.');
  const orgShort = () => settings.get('org.short_name', 'Ban QLDA Bình Quới');

  // ---- Thông tin công khai cho trang đăng nhập
  r.get('/meta', (req, res) => {
    const logo = settings.get('org.logo_path', null);
    res.json({
      appName: settings.get('org.app_name', 'Hệ thống Quản trị – Điều hành'),
      orgName: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      orgShort: settings.get('org.short_name', 'Ban QLDA Bình Quới'),
      parentOrg: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
      mailEnabled: mail.isConfigured(),
      logoUrl: logo ? `/api/meta/logo?v=${encodeURIComponent(settings.get('org.logo_updated_at', '1') || '1')}` : null,
    });
  });
  // Biểu trưng đơn vị (công khai: trang đăng nhập cần hiển thị trước khi đăng nhập)
  r.get('/meta/logo', ah(async (req, res) => {
    const rel = settings.get('org.logo_path', null);
    if (!rel) throw notFound('Chưa đặt biểu trưng riêng');
    files.sendStoredImage(res, rel, { cache: 'public, max-age=86400' });
  }));

  // ---- Xác thực
  r.post('/auth/login', ah(async (req, res) => {
    const { username, password, remember } = req.body || {};
    if (!username || !password) throw badRequest('Vui lòng nhập tên đăng nhập và mật khẩu');
    try {
      const result = auth.login(req, res, username, password, !!remember);
      if (result.challenge) {
        // Đúng mật khẩu, tài khoản bật xác thực hai lớp: chưa tạo phiên, chờ bước 2
        return res.json({ twofa_required: true, challenge: result.challenge });
      }
      const user = result.user;
      req.user = user;
      audit.log(req, 'auth.login', 'user', user.id, 'Đăng nhập');
      res.json({ user: publicUser(user), nav: navFor(ctx, user) });
    } catch (e) {
      audit.log({ ip: req.ip }, 'auth.login_failed', 'user', null, `Đăng nhập thất bại: ${String(username).slice(0, 50)}`);
      throw e;
    }
  }));
  // Bước 2 của đăng nhập: mã 6 số từ ứng dụng xác thực hoặc mã dự phòng
  r.post('/auth/login/2fa', ah(async (req, res) => {
    if (!auth.limiter.hit(`2fa:ip:${req.ip}`, 30, 15 * 60000)) throw tooMany();
    const { challenge, code } = req.body || {};
    if (!code) throw badRequest('Vui lòng nhập mã xác thực');
    try {
      const out = auth.verifySecondFactor(req, res, challenge, code);
      req.user = out.user;
      audit.log(req, 'auth.login', 'user', out.user.id, out.method === 'backup_code' ? 'Đăng nhập (dùng mã dự phòng)' : 'Đăng nhập (xác thực hai lớp)');
      res.json({ user: publicUser(out.user), nav: navFor(ctx, out.user), backup_remaining: out.method === 'backup_code' ? out.backupRemaining : undefined });
    } catch (e) {
      audit.log({ ip: req.ip }, 'auth.login_failed', 'user', null, `Bước xác thực hai lớp thất bại: ${String(e.message).slice(0, 120)}`);
      throw e;
    }
  }));
  // Quên mật khẩu: luôn trả cùng một thông điệp dù tài khoản/email có tồn tại hay không
  r.post('/auth/forgot', ah(async (req, res) => {
    if (!mail.isConfigured()) throw badRequest('Chức năng quên mật khẩu qua email chưa được bật. Liên hệ quản trị hệ thống để được cấp lại.');
    const login = String((req.body || {}).login || '').trim().toLowerCase().slice(0, 120);
    if (!login) throw badRequest('Vui lòng nhập tên đăng nhập hoặc email');
    if (!auth.limiter.hit(`forgot:ip:${req.ip}`, 5, 15 * 60000)) throw tooMany('Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.');
    const users = db.all(`SELECT id, username, full_name, email FROM users WHERE deleted_at IS NULL AND status = 'active'
                          AND email IS NOT NULL AND email <> '' AND (lower(username) = ? OR lower(email) = ?) ORDER BY id LIMIT 3`, login, login);
    for (const u of users) {
      if (!auth.limiter.hit(`forgot:user:${u.id}`, 3, 60 * 60000)) continue; // vượt giới hạn: lặng lẽ bỏ qua
      const { token, minutes } = auth.createPasswordReset(u.id, req);
      const link = mail.linkFor(`/reset-password?token=${token}`);
      const body = mail.layout({
        title: 'Đặt lại mật khẩu',
        lines: [
          `Chào ${u.full_name}, hệ thống vừa nhận yêu cầu đặt lại mật khẩu cho tài khoản ${u.username}.`,
          link ? `Bấm nút bên dưới để đặt mật khẩu mới. Liên kết có hiệu lực trong ${minutes} phút và chỉ dùng được một lần.`
            : `Mở hệ thống, chọn "Quên mật khẩu", rồi "Đã có mã đặt lại" và dán mã sau (hiệu lực ${minutes} phút, dùng một lần): ${token}`,
          'Nếu bạn không yêu cầu, hãy bỏ qua thư này; mật khẩu hiện tại vẫn giữ nguyên.',
        ],
        button: link ? { label: 'Đặt lại mật khẩu', url: link } : null,
      });
      mail.enqueue({ to: u.email, userId: u.id, subject: `[${orgShort()}] Đặt lại mật khẩu`, text: body.text, html: body.html, kind: 'password_reset', priority: 10 });
      audit.log({ ip: req.ip }, 'auth.password_reset_request', 'user', u.id, `Gửi email đặt lại mật khẩu cho ${u.username}`);
    }
    res.json({ ok: true, message: FORGOT_MSG });
  }));
  r.post('/auth/reset', ah(async (req, res) => {
    if (!auth.limiter.hit(`reset:ip:${req.ip}`, 10, 15 * 60000)) throw tooMany();
    const { token, new_password } = req.body || {};
    const u = auth.resetPasswordWithToken(token, new_password);
    // Cả cơ quan thường chung một địa chỉ mạng: người đặt thành công không được ăn hạn mức của người sau.
    auth.limiter.refund(`reset:ip:${req.ip}`);
    audit.log({ ip: req.ip, user: { id: u.id } }, 'auth.password_reset', 'user', u.id, `Đặt lại mật khẩu qua email: ${u.username}`);
    if (u.email && mail.isConfigured()) {
      const body = mail.layout({
        title: 'Mật khẩu của bạn vừa được đặt lại',
        lines: [`Mật khẩu tài khoản ${u.username} đã được đặt lại lúc ${ctx.now().slice(11, 16)} ngày ${ctx.now().slice(0, 10).split('-').reverse().join('/')}. Mọi phiên đăng nhập cũ đã bị đăng xuất.`,
          'Nếu không phải bạn thực hiện, hãy liên hệ ngay quản trị hệ thống.'],
      });
      mail.enqueue({ to: u.email, userId: u.id, subject: `[${orgShort()}] Mật khẩu đã được đặt lại`, text: body.text, html: body.html, kind: 'security', priority: 5 });
    }
    res.json({ ok: true });
  }));
  r.post('/auth/logout', (req, res) => {
    if (req.user) audit.log(req, 'auth.logout', 'user', req.user.id, 'Đăng xuất');
    auth.logout(req, res);
    res.json({ ok: true });
  });
  r.get('/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Chưa đăng nhập' });
    res.json({ user: publicUser(req.user), nav: navFor(ctx, req.user) });
  });
  r.post('/auth/change-password', auth.requireAuth, ah(async (req, res) => {
    const { old_password, new_password } = req.body || {};
    auth.changePassword(req.user.id, old_password, new_password);
    // Hủy các phiên khác của người dùng
    db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, req.sessionId);
    audit.log(req, 'auth.change_password', 'user', req.user.id, 'Đổi mật khẩu');
    res.json({ ok: true });
  }));

  // Từ đây trở xuống cần đăng nhập. Route công khai của module (/api/public/<id>/…) đi thẳng qua, không bị chặn ở đây.
  r.use((req, res, next) => (req.path.startsWith('/public/') ? next('router') : auth.requireAuth(req, res, next)));

  // ---- Quyền riêng tư thông tin cá nhân: chọn công khai / riêng tư từng trường; quản trị có thể khóa tự sửa ngày sinh, điện thoại
  const profileLocks = () => ({
    phone: !!settings.get('profile.lock_phone', false), birth_date: !!settings.get('profile.lock_birth_date', false),
  });
  r.get('/me/privacy', (req, res) => {
    const u = db.get('SELECT phone, email, birth_date, hide_phone, hide_email, hide_birth_date FROM users WHERE id = ?', req.user.id) || {};
    res.json({
      fields: {
        phone: { value: u.phone || null, public: !u.hide_phone },
        email: { value: u.email || null, public: !u.hide_email },
        birth_date: { value: u.birth_date || null, public: !u.hide_birth_date },
      },
      locks: profileLocks(),
    });
  });
  r.put('/me/profile', ah(async (req, res) => {
    const data = validate(req.body, {
      email: { type: 'string', max: 120 }, phone: { type: 'string', max: 30 }, avatar_color: { type: 'string', max: 20 },
      hide_phone: { type: 'bool' }, hide_email: { type: 'bool' }, hide_birth_date: { type: 'bool' }, birth_date: { type: 'date' },
    }, { partial: true });
    // Cột hide_* là NOT NULL: null lọt qua validate() sẽ làm CSDL ném lỗi (500). Cổng Rust cũng trả 400.
    const rong = ['hide_phone', 'hide_email', 'hide_birth_date'].filter((k) => data[k] === null);
    if (rong.length) throw badRequest(`${rong[0]} không hợp lệ`, Object.fromEntries(rong.map((k) => [k, `${k} không hợp lệ`])));
    if (data.email && !mail.EMAIL_RE.test(data.email)) throw badRequest('Email không đúng định dạng');
    if (data.phone && !/^[0-9+().\s-]{6,30}$/.test(data.phone)) throw badRequest('Số điện thoại không đúng định dạng');
    const locks = profileLocks();
    const cur = db.get('SELECT phone, birth_date FROM users WHERE id = ?', req.user.id) || {};
    if (data.phone !== undefined && locks.phone && (data.phone || null) !== (cur.phone || null)) throw forbidden('Quản trị đã khóa việc tự sửa số điện thoại. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.');
    if (data.birth_date !== undefined && locks.birth_date && (data.birth_date || null) !== (cur.birth_date || null)) throw forbidden('Quản trị đã khóa việc tự sửa ngày sinh. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.');
    if (data.birth_date && (data.birth_date > ctx.today() || data.birth_date < '1930-01-01')) throw badRequest('Ngày sinh không hợp lệ');
    db.update('users', req.user.id, { ...data, updated_at: ctx.now() });
    audit.log(req, 'user.profile', 'user', req.user.id, 'Cập nhật thông tin cá nhân', { fields: Object.keys(data) });
    res.json({ user: publicUser(auth.loadUser(req.user.id)) });
  }));

  // ---- Bảo mật cá nhân: xác thực hai lớp
  r.get('/me/security', (req, res) => {
    res.json({ twofa: auth.twofaStatus(req.user.id), mailEnabled: mail.isConfigured(), email: req.user.email || null });
  });
  r.post('/me/2fa/setup', ah(async (req, res) => {
    if (!auth.limiter.hit(`2fa-setup:user:${req.user.id}`, 10, 15 * 60000)) throw tooMany();
    const secret = auth.beginTotpSetup(req.user.id);
    const otpauth = sec.otpauthUri({ issuer: orgShort(), account: req.user.username, secret });
    const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 232, errorCorrectionLevel: 'M' });
    audit.log(req, 'auth.2fa_setup', 'user', req.user.id, 'Bắt đầu thiết lập xác thực hai lớp');
    res.json({ secret, secret_display: secret.replace(/(.{4})/g, '$1 ').trim(), otpauth, qr, issuer: orgShort(), account: req.user.username });
  }));
  r.post('/me/2fa/enable', ah(async (req, res) => {
    if (!auth.limiter.hit(`2fa-enable:user:${req.user.id}`, 10, 15 * 60000)) throw tooMany();
    const codes = auth.enableTotp(req.user.id, String((req.body || {}).code || ''));
    audit.log(req, 'auth.2fa_enable', 'user', req.user.id, 'Bật xác thực hai lớp');
    res.json({ ok: true, backup_codes: codes });
  }));
  r.post('/me/2fa/disable', ah(async (req, res) => {
    if (req.user.twofa_required) throw forbidden('Vai trò của bạn bắt buộc dùng xác thực hai lớp nên không thể tắt. Liên hệ quản trị nếu mất thiết bị.');
    if (!auth.limiter.hit(`2fa-confirm:user:${req.user.id}`, 10, 15 * 60000)) throw tooMany();
    const { password, code } = req.body || {};
    auth.confirmSensitive(req.user.id, password, code);
    auth.disableTotp(req.user.id);
    audit.log(req, 'auth.2fa_disable', 'user', req.user.id, 'Tắt xác thực hai lớp');
    res.json({ ok: true });
  }));
  r.post('/me/2fa/backup-codes', ah(async (req, res) => {
    if (!req.user.totp_enabled) throw badRequest('Chưa bật xác thực hai lớp');
    if (!auth.limiter.hit(`2fa-confirm:user:${req.user.id}`, 10, 15 * 60000)) throw tooMany();
    const { password, code } = req.body || {};
    auth.confirmSensitive(req.user.id, password, code);
    const codes = auth.newBackupCodes(req.user.id);
    audit.log(req, 'auth.2fa_backup_codes', 'user', req.user.id, 'Tạo lại mã dự phòng xác thực hai lớp');
    res.json({ ok: true, backup_codes: codes });
  }));

  // ---- Phiên đăng nhập của chính mình
  r.get('/me/sessions', (req, res) => {
    const rows = db.all(`SELECT id, created_at, last_seen_at, expires_at, ip, user_agent, remember FROM sessions
                         WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC`, req.user.id, ctx.now());
    res.json(rows.map((s) => ({
      id: s.id.slice(0, 16), created_at: s.created_at, last_seen_at: s.last_seen_at, expires_at: s.expires_at,
      ip: s.ip, browser: sec.shortUA(s.user_agent), remember: !!s.remember, current: s.id === req.sessionId,
    })));
  });
  r.post('/me/sessions/revoke-others', (req, res) => {
    const n = db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, req.sessionId).changes;
    audit.log(req, 'session.revoke_others', 'user', req.user.id, `Đăng xuất khỏi ${n} thiết bị khác`);
    res.json({ ok: true, revoked: n });
  });
  r.delete('/me/sessions/:prefix', ah(async (req, res) => {
    const prefix = String(req.params.prefix);
    if (!/^[a-f0-9]{16}$/.test(prefix)) throw badRequest();
    const n = db.run('DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ?', req.user.id, prefix).changes;
    if (!n) throw notFound('Không tìm thấy phiên đăng nhập');
    audit.log(req, 'session.revoke', 'user', req.user.id, 'Đăng xuất một thiết bị');
    res.json({ ok: true });
  }));
  r.get('/me/login-history', (req, res) => {
    const { limit, offset, page, size } = paging(req.query, 20, 100);
    const total = db.value('SELECT COUNT(*) FROM login_history WHERE user_id = ?', req.user.id);
    const items = db.all(`SELECT id, created_at, success, method, reason, ip, browser FROM login_history
                          WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`, req.user.id, limit, offset);
    res.json({ total, page, size, items });
  });

  // ---- Ảnh đại diện
  r.post('/me/avatar', files.imageUpload(AVATAR_MAX, 'Ảnh đại diện'), ah(async (req, res) => {
    const saved = files.storeImage(req.file, 'avatars', `u${req.user.id}`);
    const old = db.get('SELECT avatar_path FROM users WHERE id = ?', req.user.id);
    db.run('UPDATE users SET avatar_path = ?, avatar_updated_at = ?, updated_at = ? WHERE id = ?', saved.rel, ctx.now(), ctx.now(), req.user.id);
    if (old && old.avatar_path && old.avatar_path !== saved.rel) files.removeStored(old.avatar_path);
    audit.log(req, 'user.avatar', 'user', req.user.id, 'Cập nhật ảnh đại diện', { size: saved.size, mime: saved.mime });
    res.json({ user: publicUser(auth.loadUser(req.user.id)) });
  }));
  r.delete('/me/avatar', ah(async (req, res) => {
    const old = db.get('SELECT avatar_path FROM users WHERE id = ?', req.user.id);
    db.run('UPDATE users SET avatar_path = NULL, avatar_updated_at = ?, updated_at = ? WHERE id = ?', ctx.now(), ctx.now(), req.user.id);
    if (old && old.avatar_path) files.removeStored(old.avatar_path);
    audit.log(req, 'user.avatar_remove', 'user', req.user.id, 'Xóa ảnh đại diện');
    res.json({ user: publicUser(auth.loadUser(req.user.id)) });
  }));
  r.get('/avatars/:id', ah(async (req, res) => {
    const u = db.get('SELECT avatar_path FROM users WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!u || !u.avatar_path) throw notFound('Chưa có ảnh đại diện');
    files.sendStoredImage(res, u.avatar_path);
  }));

  // ---- Nhận thông báo qua email (chỉ khi đã cấu hình máy chủ thư)
  const userModuleIds = (user) => [...new Set(navFor(ctx, user).map((n) => n.module))];
  r.get('/me/notify-prefs', (req, res) => {
    const row = db.get('SELECT email, email_notify FROM users WHERE id = ?', req.user.id) || {};
    res.json({
      enabled: mail.isConfigured(), email: row.email || null,
      categories: mail.categories(userModuleIds(req.user)), selected: mail.prefsOf(row.email_notify),
    });
  });
  r.put('/me/notify-prefs', ah(async (req, res) => {
    if (!mail.isConfigured()) throw badRequest('Hệ thống chưa cấu hình máy chủ thư');
    const allowed = new Set(mail.categories(userModuleIds(req.user)).map((c) => c.key));
    const list = Array.isArray((req.body || {}).categories) ? req.body.categories.map(String).filter((k) => allowed.has(k)) : null;
    if (!list) throw badRequest('Danh sách nhóm thông báo không hợp lệ');
    const uniq = [...new Set(list)];
    db.run('UPDATE users SET email_notify = ?, updated_at = ? WHERE id = ?', JSON.stringify(uniq), ctx.now(), req.user.id);
    audit.log(req, 'user.notify_prefs', 'user', req.user.id, `Chọn nhận ${uniq.length} nhóm thông báo qua email`, { categories: uniq });
    res.json({ ok: true, selected: uniq });
  }));

  r.get('/events', (req, res) => notify.sseHandler(req, res));

  // ---- Danh bạ (mọi người dùng xem được thông tin cơ bản; điện thoại, email, ngày sinh theo lựa chọn công khai/riêng tư của từng người)
  // Tài khoản khách chỉ thấy người trong phạm vi (rbac.guestScopeIds); tài khoản dịch vụ không hiện trong danh bạ.
  r.get('/directory/users', (req, res) => {
    const rows = db.all(`SELECT u.id, u.username, u.full_name, u.email, u.phone, u.title, u.department_id, u.position_id,
                           u.is_manager, u.job_group, u.support_kind, u.manager_id, u.avatar_color, u.status, d.name AS department_name, p.name AS position_name,
                           u.avatar_path, u.avatar_updated_at, u.hide_phone, u.hide_email, u.hide_birth_date, u.birth_date,
                           u.account_type, u.guest_org
                         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id
                         WHERE u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'service' ${req.query.all === '1' ? '' : "AND u.status = 'active'"}
                         ORDER BY COALESCE(p.level, 9), u.sort_order, u.full_name`);
    const seeAll = rbac.can(req.user, 'admin.users.view') && !req.user.is_guest;
    const scope = req.user.is_guest ? rbac.guestScopeIds(req.user) : null;
    const out = [];
    for (const u of rows) {
      if (scope && !scope.has(u.id)) continue;
      u.avatar_url = avatarUrl(u);
      const self = u.id === req.user.id;
      if (u.hide_phone && !self && !seeAll) { u.phone = null; u.phone_hidden = true; }
      if (u.hide_email && !self && !seeAll) { u.email = null; u.email_hidden = true; }
      if (u.hide_birth_date && !self && !seeAll) { u.birth_date = null; if (u.hide_birth_date) u.birth_hidden = true; }
      u.is_guest = u.account_type === 'guest';
      if (!u.is_guest) delete u.guest_org;
      delete u.avatar_path; delete u.avatar_updated_at; delete u.hide_phone; delete u.hide_email; delete u.hide_birth_date;
      out.push(u);
    }
    res.json(out);
  });
  r.get('/directory/departments', (req, res) => {
    let rows = db.all(`SELECT d.*, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id AND u.deleted_at IS NULL AND u.status='active') AS member_count
                     FROM departments d WHERE d.deleted_at IS NULL ORDER BY d.sort_order, d.name`);
    if (req.user.is_guest) {
      // Khách không xem sơ đồ tổ chức: chỉ tên các phòng của người trong phạm vi
      const scope = [...rbac.guestScopeIds(req.user)];
      const ids = new Set(scope.length ? db.all(`SELECT DISTINCT department_id FROM users WHERE id IN (${scope.map(() => '?').join(',')})`, ...scope).map((x) => x.department_id) : []);
      rows = rows.filter((d) => ids.has(d.id)).map((d) => ({ id: d.id, name: d.name, code: d.code, kind: d.kind, parent_id: null, sort_order: d.sort_order }));
    }
    res.json(rows);
  });
  r.get('/directory/positions', (req, res) => {
    res.json(db.all('SELECT * FROM positions WHERE deleted_at IS NULL ORDER BY level, sort_order, name'));
  });

  // ---- Thông báo
  // Lọc: unread=1 (chưa đọc), tab=action (cần xử lý) | mention (nhắc tới tôi) | unread, module=<nhóm module theo mail.categoryOf>
  const MENTION_SQL = `(n.type = 'mention' OR n.type LIKE '%.mention' OR n.type LIKE 'mention.%')`;
  /** Nhóm module của các loại thông báo người dùng đang có → { key: [type…] }. */
  function notifTypeGroups(userId) {
    const out = new Map();
    for (const r0 of db.all('SELECT type, COUNT(*) AS n, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread FROM notifications WHERE user_id = ? GROUP BY type', userId)) {
      const key = mail.categoryOf(r0.type);
      const g = out.get(key) || { key, types: [], count: 0, unread: 0 };
      g.types.push(r0.type || 'info'); g.count += r0.n; g.unread += r0.unread || 0;
      out.set(key, g);
    }
    return out;
  }
  function notifWhere(req, q = req.query) {
    const where = ['n.user_id = ?']; const params = [req.user.id];
    const tab = String(q.tab || (q.unread === '1' ? 'unread' : ''));
    if (tab === 'unread' || q.unread === '1') where.push('n.is_read = 0');
    if (tab === 'action') where.push('n.action = 1');
    if (tab === 'mention') where.push(MENTION_SQL);
    if (q.module) {
      const g = notifTypeGroups(req.user.id).get(String(q.module));
      const types = g ? g.types : [];
      if (!types.length) where.push('0 = 1');
      else { where.push(`COALESCE(n.type, 'info') IN (${types.map(() => '?').join(',')})`); params.push(...types); }
    }
    return { sql: where.join(' AND '), params };
  }
  r.get('/notifications', (req, res) => {
    const { limit, offset } = paging(req.query, 30, 100);
    const w = notifWhere(req);
    const rows = db.all(`SELECT n.*, u.full_name AS actor_name, u.avatar_color AS actor_color FROM notifications n
                         LEFT JOIN users u ON u.id = n.actor_id
                         WHERE ${w.sql} ORDER BY n.id DESC LIMIT ? OFFSET ?`, ...w.params, limit, offset);
    const unread = db.value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', req.user.id);
    const total = db.value(`SELECT COUNT(*) FROM notifications n WHERE ${w.sql}`, ...w.params);
    const counts = {
      action: db.value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND action = 1 AND is_read = 0', req.user.id),
      mention: db.value(`SELECT COUNT(*) FROM notifications n WHERE n.user_id = ? AND n.is_read = 0 AND ${MENTION_SQL}`, req.user.id),
    };
    res.json({ items: rows, unread, total, counts });
  });
  /** Nhóm module có thông báo của người dùng (bộ lọc theo module). */
  r.get('/notifications/modules', (req, res) => {
    const labels = new Map(mail.categories().map((c) => [c.key, c.label]));
    const list = [...notifTypeGroups(req.user.id).values()].map((g) => ({ key: g.key, label: labels.get(g.key) || g.key, count: g.count, unread: g.unread }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
    res.json(list);
  });
  /** Đánh dấu đã đọc theo bộ lọc hiện tại (tab/module). */
  r.post('/notifications/read-filtered', (req, res) => {
    const w = notifWhere(req, { ...req.query, ...(req.body || {}) });
    const n = db.run(`UPDATE notifications SET is_read = 1 WHERE id IN (SELECT n.id FROM notifications n WHERE ${w.sql} AND n.is_read = 0)`, ...w.params).changes;
    res.json({ ok: true, updated: n });
  });
  r.get('/notifications/count', (req, res) => {
    res.json({ unread: db.value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', req.user.id) });
  });
  r.post('/notifications/read-all', (req, res) => {
    db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', req.user.id);
    res.json({ ok: true });
  });
  r.post('/notifications/:id/read', (req, res) => {
    db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', toInt(req.params.id), req.user.id);
    res.json({ ok: true });
  });

  // ---- Tệp tin
  r.post('/files', files.upload.array('files', 20), ah(async (req, res) => {
    const out = [];
    let entity = null; let entityId = null;
    if (req.body && req.body.entity && req.body.entity_id) {
      entity = String(req.body.entity); entityId = toInt(req.body.entity_id);
      if (!entities.canAttach(req.user, entity, entityId)) throw forbidden('Bạn không có quyền đính kèm tệp vào mục này');
    }
    for (const f of req.files || []) out.push(await files.register(req.user, f, entity, entityId));
    // Nhật ký KHÔNG ghi tên tệp (tên tệp thường chứa họ tên, số CCCD của người dân/nhân sự) — chỉ ghi mã tệp.
    if (entity) audit.log(req, 'file.upload', entity, entityId, `Tải lên ${out.length} tệp (${out.map((f) => `#${f.id}`).join(', ')})`);
    res.json(out);
  }));
  r.get('/files', (req, res) => {
    const entity = String(req.query.entity || ''); const id = toInt(req.query.entity_id);
    if (!entities.canView(req.user, entity, id) || !files.canViewFilesOf(req.user, entity, id)) return res.status(403).json({ error: 'Không có quyền' });
    res.json(files.listFor(entity, id));
  });
  r.get('/files/:id', ah(async (req, res) => files.sendFile(req, res, toInt(req.params.id))));
  r.delete('/files/:id', ah(async (req, res) => {
    const f = files.softDelete(req.user, toInt(req.params.id));
    audit.log(req, 'file.delete', f.entity, f.entity_id, `Xóa tệp #${f.id}`);
    res.json({ ok: true });
  }));

  // ---- Bình luận
  r.get('/comments', (req, res) => {
    res.json(comments.list(req.user, String(req.query.entity || ''), toInt(req.query.entity_id)));
  });
  r.post('/comments', ah(async (req, res) => {
    const { entity, entity_id, body, file_ids } = req.body || {};
    res.json(comments.add(req, String(entity || ''), toInt(entity_id), body, (file_ids || []).map(Number)));
  }));
  r.put('/comments/:id', ah(async (req, res) => { comments.update(req, toInt(req.params.id), (req.body || {}).body); res.json({ ok: true }); }));
  r.delete('/comments/:id', ah(async (req, res) => { comments.remove(req, toInt(req.params.id)); res.json({ ok: true }); }));

  // ---- Tìm kiếm toàn cục
  r.get('/search', ah(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const results = [];
    // Người dùng
    const nq = unaccent(q);
    // Khách: chỉ người trong phạm vi; không ai thấy tài khoản dịch vụ
    const scope = req.user.is_guest ? rbac.guestScopeIds(req.user) : null;
    for (const u of db.all(`SELECT u.id, u.full_name, u.username, d.name AS dept FROM users u LEFT JOIN departments d ON d.id = u.department_id
                            WHERE u.deleted_at IS NULL AND u.status = 'active' AND COALESCE(u.account_type, 'staff') <> 'service'`)) {
      if (scope && !scope.has(u.id)) continue;
      if (unaccent(u.full_name).includes(nq) || u.username.toLowerCase().includes(nq)) {
        results.push({ type: 'Nhân sự', title: u.full_name, subtitle: u.dept || '', link: `/directory?user=${u.id}` });
      }
    }
    // Nhóm người dùng
    for (const g of ctx.groups.list(req.user, { q })) results.push({ type: 'Nhóm', title: g.name, subtitle: `${g.kind_label}, ${g.member_count} thành viên`, link: `/directory?tab=groups&group=${g.id}` });
    for (const m of ctx.modules) {
      if (typeof m.search !== 'function' || !moduleAllowed(req.user, m.id)) continue;
      try {
        const items = await m.search(ctx, req.user, q);
        for (const it of (items || []).slice(0, 10)) results.push({ type: it.type || m.name, ...it });
      } catch (e) { console.error(`[search] ${m.id}:`, e.message); }
    }
    res.json(results.slice(0, 60));
  }));

  // ---- Trang tổng quan: gom dữ liệu từ các module
  r.get('/home/summary', ah(async (req, res) => {
    res.json(await homeSummary(ctx, req.user));
  }));

  // ---- Nhóm người dùng ngoài phòng ban (tổ công tác, ban chỉ đạo, hội đồng…)
  require('./groups').groupRoutes(r, ctx);

  ctx.coreRouter = r; // phục vụ trang tài liệu API (liệt kê endpoint)
  app.use('/api', r);
}

/** Gom summary của các module cho một người dùng (khách: chỉ module được phép). Dùng cho Tổng quan, bảng điều hành tùy chỉnh. */
async function homeSummary(ctx, user) {
  const blocks = [];
  for (const m of ctx.modules) {
    if (typeof m.summary !== 'function' || !moduleAllowed(user, m.id)) continue;
    try {
      const s = await m.summary(ctx, user);
      if (s) blocks.push({ module: m.id, name: m.name, icon: m.icon, ...s });
    } catch (e) { console.error(`[summary] ${m.id}:`, e.message); }
  }
  return blocks;
}

module.exports = { coreRoutes, publicUser, navFor, avatarUrl, homeSummary, moduleAllowed };
