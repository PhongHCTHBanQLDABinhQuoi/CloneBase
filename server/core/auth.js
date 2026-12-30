'use strict';
/**
 * Xác thực: băm mật khẩu (scrypt), phiên đăng nhập (cookie httpOnly, token băm SHA-256 lưu CSDL),
 * khóa tài khoản khi đăng nhập sai nhiều lần, middleware requireAuth / requirePerm.
 * Bổ sung: xác thực hai lớp TOTP (RFC 6238) + mã dự phòng, lịch sử đăng nhập, đặt lại mật khẩu qua email,
 * bắt buộc 2FA theo vai trò (settings 'security.require_2fa_roles').
 */
const crypto = require('crypto');
const { HttpError, now } = require('./http');
const sec = require('./security');
const { donTepMatKhauCu, huyLienKet } = require('./mat-khau-admin');

const COOKIE = 'qtdh_sid';
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const CHALLENGE_MINUTES = 5;      // thời hạn bước 2 sau khi nhập đúng mật khẩu
const CHALLENGE_MAX_TRIES = 5;    // số lần nhập mã tối đa trong một bước 2
const PENDING_TOTP_MINUTES = 15;  // thời hạn khóa TOTP đang chờ xác nhận khi bật 2FA
const RESET_MINUTES = 30;         // thời hạn liên kết đặt lại mật khẩu

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
/**
 * Băm Argon2id dạng PHC (`$argon2id$v=19$m=..,t=..,p=..$salt$hash`) do cổng Rust tạo khi người dùng đăng nhập/đổi mật
 * khẩu qua đó. Node vẫn phải kiểm được (xác nhận mật khẩu khi tắt 2FA, tạo mã dự phòng…) — dùng crypto.argon2Sync
 * có sẵn từ Node 24.7; bản Node cũ hơn không có hàm này thì coi như sai mật khẩu (đóng khi hỏng).
 */
function verifyArgon2(password, stored) {
  const m = /^\$(argon2id|argon2i|argon2d)\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored);
  if (!m || typeof crypto.argon2Sync !== 'function') return false;
  try {
    const expected = Buffer.from(m[6], 'base64');
    const actual = crypto.argon2Sync(m[1], {
      message: Buffer.from(String(password)), nonce: Buffer.from(m[5], 'base64'),
      parallelism: Number(m[4]), tagLength: expected.length, memory: Number(m[2]), passes: Number(m[3]),
    });
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (_) { return false; }
}
function verifyPassword(password, stored) {
  if (stored && stored.startsWith('$argon2')) return verifyArgon2(password, stored);
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, N, r, p, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(expected, actual);
}
/** Chính sách mật khẩu: ≥ 8 ký tự, có chữ và số. */
function checkPasswordPolicy(pw) {
  pw = String(pw || '');
  if (pw.length < 8) return 'Mật khẩu phải có ít nhất 8 ký tự';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Mật khẩu phải gồm cả chữ và số';
  return null;
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { /* bỏ qua cookie hỏng */ }
  }
  return out;
}

function createAuth({ db, config, rbac, settings }) {
  const fmt = (d) => now(d);
  const limiter = sec.createRateLimiter(db);
  // Gắn sau khi khởi tạo (server/index.js): dịch vụ mã truy cập API và danh sách id module (chặn khách, phạm vi mã)
  let apiTokens = null;
  let moduleIds = () => [];
  const useApiTokens = (svc) => { apiTokens = svc; };
  const setModuleResolver = (fn) => { if (typeof fn === 'function') moduleIds = fn; };
  /** Đoạn đường dẫn đầu tiên sau /api: '/api/tasks/1' → 'tasks'. */
  const apiSegment = (full) => String(full || '').split('?')[0].split('/')[2] || '';
  /** Đường dẫn lõi tài khoản khách luôn dùng được (danh bạ, nhóm, tìm kiếm, tổng quan đã tự lọc theo phạm vi khách). */
  const GUEST_CORE = new Set(['auth', 'me', 'events', 'directory', 'notifications', 'files', 'comments', 'search', 'home', 'avatars', 'groups', 'meta']);
  /** Đường dẫn lõi mã truy cập API dùng được: 'directory' (danh bạ, nhóm) nếu mã có quyền 'directory'. */
  const TOKEN_CORE = { directory: 'directory', groups: 'directory' };
  /** Tài khoản hết hạn → chuyển sang vô hiệu hóa, hủy phiên. */
  function expireAccount(u) {
    try {
      db.run(`UPDATE users SET status = 'disabled', updated_at = ? WHERE id = ? AND status = 'active'`, fmt(new Date()), u.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
    } catch (e) { console.error('[auth] expireAccount:', e.message); }
  }

  // ---------------------------------------------------------------- Người dùng + cờ 2FA
  function required2faRoles() {
    const v = settings ? settings.get('security.require_2fa_roles', []) : [];
    return Array.isArray(v) ? v.map(String) : [];
  }
  /** Gắn cờ twofa_required / must_setup_2fa theo cấu hình vai trò bắt buộc 2FA (tài khoản dịch vụ không đăng nhập nên miễn). */
  function decorate(user) {
    if (!user) return user;
    const req2 = required2faRoles();
    user.twofa_required = !user.is_service && req2.some((r) => (user.roles || []).includes(r));
    user.must_setup_2fa = user.twofa_required && !user.totp_enabled;
    return user;
  }
  const loadUser = (id) => decorate(rbac.loadUser(id));

  // ---------------------------------------------------------------- Phiên
  function createSession(userId, req, remember) {
    const token = crypto.randomBytes(32).toString('base64url');
    const hours = remember ? config.rememberDays * 24 : config.sessionHours;
    const expires = new Date(Date.now() + hours * 3600 * 1000);
    db.run(`INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent, remember)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      sha256(token), userId, fmt(new Date()), fmt(expires), fmt(new Date()),
      req.ip || '', String(req.headers['user-agent'] || '').slice(0, 300), remember ? 1 : 0);
    return { token, expires, hours };
  }

  function setCookie(res, token, expires) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (expires) parts.push(`Expires=${expires.toUTCString()}`);
    if (config.secureCookie) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }
  function clearCookie(res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  }

  /**
   * Xác thực bằng mã truy cập API: "Authorization: Bearer qtdh_…" (chỉ cho /api/). Mã sai → 401 ngay, không dùng cookie.
   * Gắn req.user (tài khoản dịch vụ) và req.apiToken = { id, scope, modules }; ghi lần dùng, nhật ký, giới hạn tần suất.
   */
  function bearerAuth(req, res, next) {
    const raw = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const fail = (status, msg) => next(new HttpError(status, msg));
    if (!apiTokens) return fail(401, 'Hệ thống chưa bật xác thực bằng mã truy cập API');
    if (!limiter.hit(`api-ip:${req.ip}`, 600, 60000)) return fail(429, 'Gọi API quá nhiều lần, vui lòng thử lại sau');
    const t = apiTokens.authenticate(raw);
    if (!t) return fail(401, 'Mã truy cập API không hợp lệ, đã bị thu hồi hoặc đã hết hạn');
    const user = loadUser(t.user_id);
    if (!user || user.status !== 'active' || user.expired || !user.is_service) return fail(401, 'Tài khoản dịch vụ gắn với mã truy cập đã bị vô hiệu hóa');
    const t0 = Date.now();
    res.on('finish', () => apiTokens.log(t.id, req, res.statusCode, Date.now() - t0));
    if (!limiter.hit(`api:${t.id}`, apiTokens.ratePerMinute(), 60000)) {
      res.setHeader('Retry-After', '60');
      return fail(429, `Vượt giới hạn ${apiTokens.ratePerMinute()} lượt gọi mỗi phút của mã truy cập`);
    }
    apiTokens.touch(t.id, req.ip);
    req.user = user;
    req.apiToken = { id: t.id, name: t.name, scope: t.scope, modules: t.modules };
    return next();
  }

  /** Đọc phiên từ cookie, gắn req.user nếu hợp lệ (gia hạn trượt). */
  function sessionMiddleware(req, res, next) {
    if (req.headers.authorization && /^Bearer\s/i.test(req.headers.authorization) && req.path.startsWith('/api/')) return bearerAuth(req, res, next);
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return next();
    const sid = sha256(token);
    const s = db.get('SELECT * FROM sessions WHERE id = ?', sid);
    if (!s || s.expires_at < fmt(new Date())) {
      if (s) db.run('DELETE FROM sessions WHERE id = ?', sid);
      clearCookie(res);
      return next();
    }
    const user = loadUser(s.user_id);
    if (user && user.expired && user.status === 'active') expireAccount(user);
    if (!user || user.status !== 'active' || user.expired || user.is_service) {
      db.run('DELETE FROM sessions WHERE id = ?', sid);
      clearCookie(res);
      return next();
    }
    // Gia hạn trượt: mỗi lần dùng gia hạn thêm, tối đa 1 lần/5 phút để giảm ghi CSDL
    const lastSeen = new Date(s.last_seen_at.replace(' ', 'T'));
    if (Date.now() - lastSeen.getTime() > 5 * 60 * 1000) {
      const hours = s.remember ? config.rememberDays * 24 : config.sessionHours;
      const exp = new Date(Date.now() + hours * 3600 * 1000);
      db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', fmt(new Date()), fmt(exp), sid);
      setCookie(res, token, s.remember ? exp : null);
    }
    req.user = user;
    req.sessionId = sid;
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return next(new HttpError(401, 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'));
    const full = `${req.baseUrl || ''}${req.path}`;
    const seg = apiSegment(full);
    // Gọi bằng mã truy cập API: kiểm phạm vi đọc/ghi và danh sách module của mã
    if (req.apiToken) {
      if (req.apiToken.scope !== 'write' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next(new HttpError(403, 'Mã truy cập API này chỉ có quyền đọc'));
      }
      const need = moduleIds().includes(seg) ? seg : TOKEN_CORE[seg];
      if (!need || !req.apiToken.modules.includes(need)) {
        return next(new HttpError(403, 'Mã truy cập API không được phép gọi chức năng này'));
      }
      return next();
    }
    // Tài khoản khách: chỉ module được phép; lõi chỉ các đường dẫn cần thiết (đã tự lọc dữ liệu theo phạm vi khách)
    if (req.user.is_guest && full.startsWith('/api/')) {
      const isModule = moduleIds().includes(seg);
      const ok = isModule ? (req.user.allowedModules || []).includes(seg) : GUEST_CORE.has(seg);
      if (!ok) return next(new HttpError(403, 'Tài khoản khách không được dùng chức năng này', { code: 'GUEST_FORBIDDEN' }));
    }
    if (req.user.must_change_password && !full.startsWith('/api/auth/')) {
      return next(new HttpError(403, 'Bạn cần đổi mật khẩu trước khi sử dụng hệ thống', { code: 'MUST_CHANGE_PASSWORD' }));
    }
    if (req.user.must_setup_2fa && !full.startsWith('/api/auth/') && !full.startsWith('/api/me/2fa/') && full !== '/api/me/security') {
      return next(new HttpError(403, 'Vai trò của bạn bắt buộc bật xác thực hai lớp trước khi sử dụng hệ thống', { code: 'MUST_SETUP_2FA' }));
    }
    next();
  }

  /** Chống CSRF: yêu cầu thay đổi dữ liệu phải có header X-Requested-With (fetch nội bộ mới đặt được). */
  function csrfGuard(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    // Gọi bằng mã truy cập API (header Authorization, không dùng cookie) → không có nguy cơ CSRF
    if (req.apiToken) return next();
    if (req.headers['x-requested-with'] !== 'qtdh') {
      return next(new HttpError(403, 'Yêu cầu không hợp lệ (CSRF)'));
    }
    next();
  }

  // ---------------------------------------------------------------- Lịch sử đăng nhập
  function recordLogin(req, { userId = null, username = '', success, method = 'password', reason = null }) {
    try {
      const ua = String((req.headers && req.headers['user-agent']) || '').slice(0, 300);
      db.run(`INSERT INTO login_history (user_id, username, success, method, reason, ip, browser, user_agent, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, String(username || '').slice(0, 60), success ? 1 : 0, method, reason, req.ip || '', sec.shortUA(ua), ua, fmt(new Date()));
    } catch (e) { console.error('[auth] recordLogin:', e.message); }
  }

  /** Tăng đếm lần sai (mật khẩu hoặc mã hai lớp, dùng chung) → khóa tạm khi đến ngưỡng. */
  function registerFailure(u) {
    const fails = (u.failed_logins || 0) + 1;
    let lockedUntil = null;
    if (fails >= config.maxLoginFails) lockedUntil = fmt(new Date(Date.now() + config.lockMinutes * 60000));
    db.run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', lockedUntil ? 0 : fails, lockedUntil, u.id);
    return { locked: !!lockedUntil, left: config.maxLoginFails - fails };
  }
  function assertUsable(req, u, method) {
    const nowStr = fmt(new Date());
    if (u.account_type === 'service') {
      recordLogin(req, { userId: u.id, username: u.username, success: false, method, reason: 'Tài khoản dịch vụ không đăng nhập bằng mật khẩu' });
      throw new HttpError(403, 'Tài khoản dịch vụ chỉ dùng mã truy cập API, không đăng nhập vào giao diện.');
    }
    if (u.status === 'active' && u.expires_at && String(u.expires_at).slice(0, 10) < nowStr.slice(0, 10)) {
      expireAccount(u);
      recordLogin(req, { userId: u.id, username: u.username, success: false, method, reason: 'Tài khoản đã hết hạn sử dụng' });
      throw new HttpError(403, 'Tài khoản đã hết hạn sử dụng. Liên hệ quản trị hệ thống nếu cần gia hạn.');
    }
    if (u.status !== 'active') {
      recordLogin(req, { userId: u.id, username: u.username, success: false, method, reason: 'Tài khoản bị vô hiệu hóa' });
      throw new HttpError(403, 'Tài khoản đã bị vô hiệu hóa. Liên hệ quản trị hệ thống.');
    }
    if (u.locked_until && u.locked_until > nowStr) {
      recordLogin(req, { userId: u.id, username: u.username, success: false, method, reason: 'Tài khoản đang tạm khóa' });
      throw new HttpError(423, `Tài khoản tạm khóa do đăng nhập sai nhiều lần. Thử lại sau ${u.locked_until.slice(11, 16)}.`);
    }
  }
  function completeLogin(req, res, u, remember, method) {
    db.run('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', fmt(new Date()), u.id);
    const { token, expires } = createSession(u.id, req, remember);
    setCookie(res, token, remember ? expires : null);
    recordLogin(req, { userId: u.id, username: u.username, success: true, method });
    return loadUser(u.id);
  }

  /**
   * Bước 1: kiểm mật khẩu. Không bật 2FA → tạo phiên, trả { user } (như cũ).
   * Đã bật 2FA → KHÔNG tạo phiên, trả { challenge } (mã bước 2, hạn 5 phút) để gọi verifySecondFactor.
   */
  function login(req, res, username, password, remember) {
    username = String(username || '').trim().toLowerCase();
    const u = db.get('SELECT * FROM users WHERE lower(username) = ? AND deleted_at IS NULL', username);
    if (!u) {
      recordLogin(req, { username, success: false, reason: 'Tài khoản không tồn tại' });
      throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng');
    }
    assertUsable(req, u, 'password');
    if (!verifyPassword(password, u.password_hash)) {
      const r = registerFailure(u);
      recordLogin(req, { userId: u.id, username: u.username, success: false, reason: r.locked ? 'Sai mật khẩu, tạm khóa tài khoản' : 'Sai mật khẩu' });
      if (r.locked) throw new HttpError(423, `Đăng nhập sai ${config.maxLoginFails} lần. Tài khoản bị tạm khóa ${config.lockMinutes} phút.`);
      throw new HttpError(401, `Tên đăng nhập hoặc mật khẩu không đúng (còn ${r.left} lần thử)`);
    }
    if (u.totp_secret) {
      const token = sec.randomToken(32);
      const t = new Date();
      db.run('DELETE FROM login_challenges WHERE expires_at < ?', fmt(t));
      db.run(`INSERT INTO login_challenges (id, user_id, remember, attempts, ip, created_at, expires_at) VALUES (?, ?, ?, 0, ?, ?, ?)`,
        sha256(token), u.id, remember ? 1 : 0, req.ip || '', fmt(t), fmt(new Date(t.getTime() + CHALLENGE_MINUTES * 60000)));
      return { challenge: token, userId: u.id };
    }
    return { user: completeLogin(req, res, u, remember, 'password') };
  }

  /** Kiểm mã hai lớp của một người (TOTP 6 số hoặc mã dự phòng). Trả 'totp' | 'backup_code' | null. */
  function checkSecondFactor(u, code) {
    const raw = String(code || '').trim();
    if (!u || !u.totp_secret || !raw) return null;
    if (/^\d{6}$/.test(raw.replace(/\s/g, ''))) {
      const step = sec.verifyTotp(u.totp_secret, raw, { window: 1, afterStep: u.totp_last_step });
      if (step === null) return null;
      db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id);
      return 'totp';
    }
    if (sec.looksLikeBackupCode(raw)) {
      const codes = db.all('SELECT id, code_hash FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL', u.id);
      const hit = codes.find((c) => sec.verifyBackupCode(raw, c.code_hash));
      if (hit && db.run('UPDATE user_backup_codes SET used_at = ? WHERE id = ? AND used_at IS NULL', fmt(new Date()), hit.id).changes) return 'backup_code';
    }
    return null;
  }

  /** Bước 2: kiểm mã hai lớp theo challenge; đúng → tạo phiên. */
  function verifySecondFactor(req, res, challengeToken, code) {
    const nowStr = fmt(new Date());
    const cid = challengeToken ? sha256(String(challengeToken)) : null;
    const ch = cid ? db.get('SELECT * FROM login_challenges WHERE id = ?', cid) : null;
    const expired = () => new HttpError(401, 'Bước xác thực đã hết hạn, vui lòng đăng nhập lại', { code: 'CHALLENGE_EXPIRED' });
    if (!ch || ch.expires_at < nowStr) { if (ch) db.run('DELETE FROM login_challenges WHERE id = ?', ch.id); throw expired(); }
    const u = db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', ch.user_id);
    if (!u || !u.totp_secret) { db.run('DELETE FROM login_challenges WHERE id = ?', ch.id); throw expired(); }
    try { assertUsable(req, u, 'totp'); } catch (e) { db.run('DELETE FROM login_challenges WHERE id = ?', ch.id); throw e; }
    const method = checkSecondFactor(u, code);
    if (!method) {
      const attempts = ch.attempts + 1;
      const r = registerFailure(u);
      recordLogin(req, { userId: u.id, username: u.username, success: false, method: 'totp', reason: r.locked ? 'Sai mã xác thực hai lớp, tạm khóa tài khoản' : 'Sai mã xác thực hai lớp' });
      if (r.locked || attempts >= CHALLENGE_MAX_TRIES) db.run('DELETE FROM login_challenges WHERE id = ?', ch.id);
      else db.run('UPDATE login_challenges SET attempts = ? WHERE id = ?', attempts, ch.id);
      if (r.locked) throw new HttpError(423, `Nhập sai nhiều lần. Tài khoản bị tạm khóa ${config.lockMinutes} phút.`);
      if (attempts >= CHALLENGE_MAX_TRIES) throw new HttpError(401, 'Nhập sai mã quá số lần cho phép, vui lòng đăng nhập lại', { code: 'CHALLENGE_EXPIRED' });
      throw new HttpError(401, 'Mã xác thực không đúng hoặc đã hết hạn');
    }
    db.run('DELETE FROM login_challenges WHERE id = ?', ch.id);
    const user = completeLogin(req, res, u, !!ch.remember, method);
    const backupRemaining = db.value('SELECT COUNT(*) FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL', u.id);
    return { user, method, backupRemaining };
  }

  function logout(req, res) {
    if (req.sessionId) db.run('DELETE FROM sessions WHERE id = ?', req.sessionId);
    clearCookie(res);
  }

  function changePassword(userId, oldPw, newPw, { force = false } = {}) {
    const u = db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!u) throw new HttpError(404, 'Không tìm thấy tài khoản');
    if (!force && !verifyPassword(oldPw, u.password_hash)) throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
    const err = checkPasswordPolicy(newPw);
    if (err) throw new HttpError(400, err);
    if (!force && verifyPassword(newPw, u.password_hash)) throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu cũ');
    db.run('UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ? WHERE id = ?',
      hashPassword(newPw), fmt(new Date()), userId);
    huyLienKet(db, userId);
    donTepMatKhauCu(db, config.dataDir, verifyPassword);
  }

  function purgeExpiredSessions() {
    const t = fmt(new Date());
    db.run('DELETE FROM sessions WHERE expires_at < ?', t);
    db.run('DELETE FROM login_challenges WHERE expires_at < ?', t);
    db.run('DELETE FROM password_resets WHERE expires_at < ?', fmt(new Date(Date.now() - 7 * 86400000)));
    limiter.purge();
  }

  // ---------------------------------------------------------------- Xác thực hai lớp: quản lý
  function twofaStatus(userId) {
    const u = db.get('SELECT totp_secret, totp_enabled_at FROM users WHERE id = ?', userId) || {};
    const user = loadUser(userId);
    return {
      enabled: !!u.totp_secret, enabled_at: u.totp_enabled_at || null,
      backup_remaining: u.totp_secret ? db.value('SELECT COUNT(*) FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL', userId) : 0,
      required: !!(user && user.twofa_required),
    };
  }
  /** Tạo khóa TOTP chờ xác nhận (chưa có hiệu lực cho tới khi enableTotp nhận đúng mã). */
  function beginTotpSetup(userId) {
    const u = db.get('SELECT totp_secret FROM users WHERE id = ?', userId);
    if (!u) throw new HttpError(404, 'Không tìm thấy tài khoản');
    if (u.totp_secret) throw new HttpError(400, 'Xác thực hai lớp đang bật. Tắt trước khi thiết lập lại.');
    const secret = sec.generateTotpSecret();
    db.run('UPDATE users SET totp_pending_secret = ?, totp_pending_at = ? WHERE id = ?', secret, fmt(new Date()), userId);
    return secret;
  }
  function newBackupCodes(userId) {
    const codes = sec.generateBackupCodes(10);
    const t = fmt(new Date());
    db.tx(() => {
      db.run('DELETE FROM user_backup_codes WHERE user_id = ?', userId);
      for (const c of codes) db.run('INSERT INTO user_backup_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)', userId, sec.hashBackupCode(c), t);
    });
    return codes;
  }
  /** Xác nhận mã từ ứng dụng → bật 2FA, trả về 10 mã dự phòng (chỉ hiển thị một lần). */
  function enableTotp(userId, code) {
    const u = db.get('SELECT totp_secret, totp_pending_secret, totp_pending_at FROM users WHERE id = ?', userId);
    if (!u) throw new HttpError(404, 'Không tìm thấy tài khoản');
    if (u.totp_secret) throw new HttpError(400, 'Xác thực hai lớp đã được bật');
    if (!u.totp_pending_secret || !u.totp_pending_at || u.totp_pending_at < fmt(new Date(Date.now() - PENDING_TOTP_MINUTES * 60000))) {
      throw new HttpError(400, 'Phiên thiết lập đã hết hạn, vui lòng bắt đầu lại');
    }
    const step = sec.verifyTotp(u.totp_pending_secret, code, { window: 1 });
    if (step === null) throw new HttpError(400, 'Mã xác nhận không đúng. Kiểm tra giờ trên điện thoại và thử lại.');
    db.run(`UPDATE users SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_pending_at = NULL,
            totp_enabled_at = ?, totp_last_step = ? WHERE id = ?`, fmt(new Date()), step, userId);
    return newBackupCodes(userId);
  }
  /** Yêu cầu mật khẩu + mã hai lớp hiện tại (dùng trước khi tắt 2FA / tạo lại mã dự phòng). */
  function confirmSensitive(userId, password, code) {
    const u = db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!u) throw new HttpError(404, 'Không tìm thấy tài khoản');
    if (!verifyPassword(password, u.password_hash)) throw new HttpError(400, 'Mật khẩu không đúng');
    if (u.totp_secret && !checkSecondFactor(u, code)) throw new HttpError(400, 'Mã xác thực không đúng');
    return u;
  }
  function disableTotp(userId) {
    db.run(`UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_pending_at = NULL, totp_enabled_at = NULL,
            totp_last_step = NULL WHERE id = ?`, userId);
    db.run('DELETE FROM user_backup_codes WHERE user_id = ?', userId);
    db.run('DELETE FROM login_challenges WHERE user_id = ?', userId);
  }

  // ---------------------------------------------------------------- Đặt lại mật khẩu qua email
  /** Tạo mã đặt lại (ngẫu nhiên 256 bit, lưu băm SHA-256, hạn 30 phút, dùng một lần). Mã cũ chưa dùng bị vô hiệu. */
  function createPasswordReset(userId, req) {
    const token = sec.randomToken(32);
    const t = new Date();
    db.run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', fmt(t), userId);
    db.run('INSERT INTO password_resets (user_id, token_hash, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      userId, sha256(token), (req && req.ip) || '', fmt(t), fmt(new Date(t.getTime() + RESET_MINUTES * 60000)));
    return { token, minutes: RESET_MINUTES };
  }
  /** Đổi mật khẩu bằng mã đặt lại; hủy mọi phiên. Trả về dòng users. */
  function resetPasswordWithToken(token, newPw) {
    const bad = () => new HttpError(400, 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn');
    if (!token || String(token).length > 200) throw bad();
    const r = db.get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(String(token)));
    if (!r || r.used_at || r.expires_at < fmt(new Date())) throw bad();
    const u = db.get(`SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, r.user_id);
    if (!u) throw bad();
    const err = checkPasswordPolicy(newPw);
    if (err) throw new HttpError(400, err);
    const t = fmt(new Date());
    // Đánh dấu đã dùng trước (chống dùng hai lần đồng thời)
    if (!db.run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', t, r.id).changes) throw bad();
    db.run(`UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ?, failed_logins = 0,
            locked_until = NULL, updated_at = ? WHERE id = ?`, hashPassword(newPw), t, t, u.id);
    db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
    db.run('DELETE FROM login_challenges WHERE user_id = ?', u.id);
    donTepMatKhauCu(db, config.dataDir, verifyPassword);
    return u;
  }

  return {
    COOKIE, hashPassword, verifyPassword, checkPasswordPolicy, limiter, loadUser, decorate, required2faRoles,
    sessionMiddleware, requireAuth, csrfGuard, login, verifySecondFactor, logout, changePassword, purgeExpiredSessions,
    recordLogin, twofaStatus, beginTotpSetup, enableTotp, confirmSensitive, disableTotp, newBackupCodes,
    createPasswordReset, resetPasswordWithToken, useApiTokens, setModuleResolver, expireAccount, apiSegment,
    requirePerm: (...perms) => (req, res, next) => {
      if (!req.user) return next(new HttpError(401, 'Chưa đăng nhập'));
      if (perms.some((p) => rbac.can(req.user, p))) return next();
      next(new HttpError(403, 'Bạn không có quyền truy cập chức năng này'));
    },
  };
}

module.exports = { createAuth, hashPassword, verifyPassword, checkPasswordPolicy };
