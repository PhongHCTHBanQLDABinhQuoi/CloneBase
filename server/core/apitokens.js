'use strict';
/**
 * MÃ TRUY CẬP API (cho hệ thống khác gọi vào): quản trị tạo mã gắn với một TÀI KHOẢN DỊCH VỤ (users.account_type = 'service').
 *  - Mã có dạng "qtdh_<43 ký tự>", chỉ hiển thị MỘT LẦN khi tạo; CSDL chỉ lưu SHA-256 và 12 ký tự đầu để nhận diện.
 *  - Phạm vi: 'read' (chỉ GET) hoặc 'write' (GET/POST/PUT/PATCH/DELETE); danh sách module được gọi (id module, thêm
 *    'directory' cho /api/directory/* và /api/groups*). Quyền thực tế = quyền vai trò của tài khoản dịch vụ ∩ phạm vi mã.
 *  - Gọi API: header "Authorization: Bearer <mã>" — không cần cookie, không cần header X-Requested-With (miễn kiểm CSRF).
 *  - Giới hạn tần suất theo mã (cấu hình 'api.rate_per_minute', mặc định 120 lượt/phút), ghi lần dùng cuối, nhật ký từng lượt gọi
 *    (bảng api_token_logs, giữ 'api.log_days' ngày, mặc định 90).
 */
const crypto = require('crypto');
const { now, today } = require('./http');

const PREFIX = 'qtdh_';
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const parseList = (raw) => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

function createApiTokens({ db, settings }) {
  const ratePerMinute = () => Math.max(10, Math.min(5000, Number(settings.get('api.rate_per_minute', 120)) || 120));

  function create({ name, user_id, scope, modules, expires_at, note, created_by }) {
    const raw = PREFIX + crypto.randomBytes(32).toString('base64url');
    const id = db.insert('api_tokens', {
      name: String(name).slice(0, 120), prefix: raw.slice(0, 12), token_hash: sha256(raw), user_id,
      scope: scope === 'write' ? 'write' : 'read', modules: JSON.stringify([...new Set((modules || []).map(String))]),
      expires_at: expires_at || null, note: note || null, created_by, created_at: now(),
    });
    return { id, token: raw, prefix: raw.slice(0, 12) };
  }

  function list() {
    const t = today();
    return db.all(`SELECT k.id, k.name, k.prefix, k.user_id, k.scope, k.modules, k.expires_at, k.last_used_at, k.last_used_ip, k.use_count,
                     k.revoked_at, k.note, k.created_at, k.created_by, u.username, u.full_name AS user_name, u.status AS user_status,
                     c.full_name AS created_by_name
                   FROM api_tokens k JOIN users u ON u.id = k.user_id LEFT JOIN users c ON c.id = k.created_by
                   ORDER BY k.revoked_at IS NOT NULL, k.id DESC`).map((k) => ({
      ...k, modules: parseList(k.modules),
      state: k.revoked_at ? 'revoked' : (k.expires_at && k.expires_at < t ? 'expired' : (k.user_status !== 'active' ? 'disabled' : 'active')),
    }));
  }
  const get = (id) => db.get('SELECT * FROM api_tokens WHERE id = ?', id);

  /** Trả dòng mã còn hiệu lực ứng với chuỗi mã gốc, hoặc null. */
  function authenticate(raw) {
    raw = String(raw || '').trim();
    if (!raw.startsWith(PREFIX) || raw.length < 20 || raw.length > 200) return null;
    const row = db.get('SELECT * FROM api_tokens WHERE token_hash = ?', sha256(raw));
    if (!row || row.revoked_at) return null;
    if (row.expires_at && row.expires_at < today()) return null;
    return { ...row, modules: parseList(row.modules) };
  }
  function touch(id, ip) {
    try { db.run('UPDATE api_tokens SET last_used_at = ?, last_used_ip = ?, use_count = use_count + 1 WHERE id = ?', now(), String(ip || '').slice(0, 60), id); } catch (_) { /* bỏ qua */ }
  }
  function log(tokenId, req, status, ms) {
    try {
      db.run('INSERT INTO api_token_logs (token_id, method, path, status, ip, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        tokenId, req.method, String(req.originalUrl || req.url || '').split('?')[0].slice(0, 300), status, String(req.ip || '').slice(0, 60), ms, now());
    } catch (e) { console.error('[api-token] log:', e.message); }
  }
  function logs(tokenId, { limit = 100, offset = 0 } = {}) {
    return {
      total: db.value('SELECT COUNT(*) FROM api_token_logs WHERE token_id = ?', tokenId),
      items: db.all('SELECT id, method, path, status, ip, ms, created_at FROM api_token_logs WHERE token_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', tokenId, limit, offset),
    };
  }
  function revoke(id, by) {
    return db.run('UPDATE api_tokens SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL', now(), by, id).changes;
  }
  function purgeLogs() {
    const days = Math.max(7, Number(settings.get('api.log_days', 90)) || 90);
    db.run('DELETE FROM api_token_logs WHERE created_at < ?', now(new Date(Date.now() - days * 86400000)));
  }

  return { PREFIX, create, list, get, authenticate, touch, log, logs, revoke, purgeLogs, ratePerMinute };
}

module.exports = { createApiTokens, API_TOKEN_PREFIX: PREFIX };
