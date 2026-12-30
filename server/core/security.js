'use strict';
/**
 * Tiện ích bảo mật dùng chung (chỉ dùng node:crypto, không thư viện ngoài):
 *  - TOTP theo RFC 6238 (HMAC-SHA1, bước 30 giây, 6 chữ số) + mã hóa base32 (RFC 4648)
 *  - Mã dự phòng dùng một lần (lưu dạng băm scrypt)
 *  - Rút gọn chuỗi User-Agent thành "Chrome 131 trên Windows"
 *  - Giới hạn tần suất theo khóa (IP, tài khoản…) lưu trong CSDL (bảng rate_events)
 *  - Nhận diện loại ảnh theo nội dung thật (magic bytes): jpg / png / webp
 *
 * Giới hạn: khóa bí mật TOTP lưu dạng rõ trong CSDL (bảng users) vì máy chủ cần đọc lại để kiểm mã.
 * Ai có tệp CSDL hoặc bản sao lưu đều đọc được khóa → bảo vệ thư mục data/ và bản sao lưu như mật khẩu.
 */
const crypto = require('crypto');

// ---------------------------------------------------------------- Base32 (RFC 4648, không đệm '=')
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Khóa base32 không hợp lệ');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

// ---------------------------------------------------------------- HOTP / TOTP
const TOTP_STEP = 30;
const TOTP_DIGITS = 6;

function hotp(key, counter, digits = TOTP_DIGITS, algo = 'sha1') {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac(algo, key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
const currentStep = (t = Date.now()) => Math.floor(t / 1000 / TOTP_STEP);
function totp(secretB32, t = Date.now()) { return hotp(base32Decode(secretB32), currentStep(t)); }

/** Khóa bí mật mới: 20 byte ngẫu nhiên (160 bit, khuyến nghị RFC 4226) dạng base32. */
function generateTotpSecret() { return base32Encode(crypto.randomBytes(20)); }

/**
 * Kiểm mã TOTP, chấp nhận lệch ±window bước (mặc định ±1 = ±30 giây).
 * afterStep: bước đã dùng gần nhất — mã ở bước <= afterStep bị từ chối (chống dùng lại).
 * Trả về số bước khớp, hoặc null.
 */
function verifyTotp(secretB32, code, { window = 1, t = Date.now(), afterStep = null } = {}) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secretB32) return null;
  let key;
  try { key = base32Decode(secretB32); } catch { return null; }
  const now = currentStep(t);
  let matched = null;
  for (let w = -window; w <= window; w++) {
    const step = now + w;
    const ok = crypto.timingSafeEqual(Buffer.from(hotp(key, step)), Buffer.from(c));
    if (ok && matched === null) matched = step;
  }
  if (matched === null) return null;
  if (afterStep !== null && afterStep !== undefined && matched <= Number(afterStep)) return null;
  return matched;
}

/** Địa chỉ otpauth:// cho ứng dụng xác thực (Google/Microsoft Authenticator…). */
function otpauthUri({ issuer, account, secret }) {
  const e = encodeURIComponent; // dùng %20 thay cho '+' vì một số ứng dụng không giải mã '+'
  return `otpauth://totp/${e(issuer)}:${e(account)}?secret=${secret}&issuer=${e(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP}`;
}

// ---------------------------------------------------------------- Mã dự phòng
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // bỏ i, l, o, 0, 1 dễ nhầm
function randomCode(len) {
  let s = '';
  while (s.length < len) s += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return s;
}
/** n mã dạng "abcde-fghjk" (10 ký tự, ~49 bit). */
function generateBackupCodes(n = 10) {
  const out = new Set();
  while (out.size < n) { const c = randomCode(10); out.add(`${c.slice(0, 5)}-${c.slice(5)}`); }
  return [...out];
}
const normalizeBackupCode = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const looksLikeBackupCode = (s) => /^[a-z0-9]{10}$/.test(normalizeBackupCode(s));
const SCRYPT_BC = { N: 4096, r: 8, p: 1, keylen: 32 };
function hashBackupCode(code) {
  const salt = crypto.randomBytes(12);
  const h = crypto.scryptSync(normalizeBackupCode(code), salt, SCRYPT_BC.keylen, SCRYPT_BC);
  return `s1$${salt.toString('base64')}$${h.toString('base64')}`;
}
function verifyBackupCode(code, stored) {
  const [v, saltB64, hashB64] = String(stored || '').split('$');
  if (v !== 's1' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(normalizeBackupCode(code), Buffer.from(saltB64, 'base64'), expected.length, SCRYPT_BC);
  return crypto.timingSafeEqual(expected, actual);
}

// ---------------------------------------------------------------- Trình duyệt rút gọn
function shortUA(ua) {
  ua = String(ua || '');
  if (!ua) return 'Không rõ';
  if (/^(curl|Wget|python|node|undici|PowerShell|Go-http|okhttp|Java)/i.test(ua) || /WindowsPowerShell/i.test(ua)) {
    return `Công cụ ${ua.split(/[/\s]/)[0].slice(0, 30)}`;
  }
  const pick = (re) => { const m = ua.match(re); return m ? m[1].split('.')[0] : ''; };
  let b = 'Trình duyệt'; let v = '';
  if (/Zalo/i.test(ua)) { b = 'Zalo'; }
  else if (/coc_coc_browser/i.test(ua)) { b = 'Cốc Cốc'; v = pick(/coc_coc_browser\/([\d.]+)/i); }
  else if (/Edg(A|iOS)?\//.test(ua)) { b = 'Edge'; v = pick(/Edg(?:A|iOS)?\/([\d.]+)/); }
  else if (/OPR\//.test(ua)) { b = 'Opera'; v = pick(/OPR\/([\d.]+)/); }
  else if (/SamsungBrowser\//.test(ua)) { b = 'Samsung Internet'; v = pick(/SamsungBrowser\/([\d.]+)/); }
  else if (/(Firefox|FxiOS)\//.test(ua)) { b = 'Firefox'; v = pick(/(?:Firefox|FxiOS)\/([\d.]+)/); }
  else if (/(Chrome|CriOS)\//.test(ua)) { b = 'Chrome'; v = pick(/(?:Chrome|CriOS)\/([\d.]+)/); }
  else if (/Safari\//.test(ua) && /Version\//.test(ua)) { b = 'Safari'; v = pick(/Version\/([\d.]+)/); }
  let os = '';
  if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua)) os = 'iPad';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  return `${b}${v ? ` ${v}` : ''}${os ? ` trên ${os}` : ''}`.slice(0, 80);
}

// ---------------------------------------------------------------- Giới hạn tần suất (bảng rate_events)
function createRateLimiter(db) {
  /** Trả lại một lượt vừa tính — dùng khi thao tác thành công, để chỉ các lần trượt mới tiêu hạn mức. */
  function refund(key) {
    db.run('DELETE FROM rate_events WHERE rowid = (SELECT rowid FROM rate_events WHERE key = ? ORDER BY at DESC LIMIT 1)', key);
  }
  /** Ghi nhận một lượt cho key; trả về false nếu đã vượt `limit` lượt trong `windowMs`. */
  function hit(key, limit, windowMs) {
    const nowMs = Date.now();
    const n = db.value('SELECT COUNT(*) FROM rate_events WHERE key = ? AND at > ?', key, nowMs - windowMs);
    if (n >= limit) return false;
    db.run('INSERT INTO rate_events (key, at) VALUES (?, ?)', key, nowMs);
    return true;
  }
  function count(key, windowMs) {
    return db.value('SELECT COUNT(*) FROM rate_events WHERE key = ? AND at > ?', key, Date.now() - windowMs);
  }
  function purge(maxAgeMs = 24 * 3600 * 1000) { db.run('DELETE FROM rate_events WHERE at < ?', Date.now() - maxAgeMs); }
  return { hit, refund, count, purge };
}

// ---------------------------------------------------------------- Nhận diện ảnh theo nội dung
/** Trả về { ext, mime } nếu buf là JPEG/PNG/WebP thật; ngược lại null. */
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

module.exports = {
  base32Encode, base32Decode, hotp, totp, currentStep, generateTotpSecret, verifyTotp, otpauthUri, TOTP_STEP,
  generateBackupCodes, hashBackupCode, verifyBackupCode, normalizeBackupCode, looksLikeBackupCode,
  shortUA, createRateLimiter, sniffImage, sha256, randomToken,
};
