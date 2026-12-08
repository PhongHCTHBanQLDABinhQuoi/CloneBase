'use strict';
/**
 * Module CỔNG NHÂN VIÊN (tương đương Base Me) — đường dẫn /me:
 *  một trang tổng hợp mọi thứ của CHÍNH người dùng: thông tin cá nhân, quản lý trực tiếp, phòng/tổ, thâm niên, hợp đồng
 *  hiện tại, phép năm còn lại, chấm công tháng này, tài sản đang giữ, phiếu lương (chỉ liên kết), KPI gần nhất,
 *  mục tiêu, việc cần làm, văn bản/chính sách cần đọc…
 *
 * HỢP ĐỒNG MÓC NỐI (module khác tự khai báo, không cần sửa module này):
 *   module.exports.portal = (ctx, user) => Block | Block[] | null
 *   Block = {
 *     title: string,                       // tiêu đề khối (bắt buộc)
 *     icon?: string, link?: string,        // biểu tượng (tên trong ui.js), đường dẫn giao diện KHÔNG có '#'
 *     order?: number,                      // thứ tự hiển thị (nhỏ đứng trước, mặc định 100)
 *     items: [{ label, value, link?, tone? }],   // tone: 'red' | 'orange' | 'green' | 'blue' (tùy chọn)
 *     list?: [{ title, subtitle?, link?, badge?, badgeColor? }],   // danh sách ngắn (tùy chọn, tối đa 8 dòng)
 *     note?: string, empty?: string,       // ghi chú cuối khối; chữ hiển thị khi không có items/list
 *     key?: string,                        // mã khối (mặc định: id module, thêm -1, -2… khi trả mảng)
 *   }
 *   - Chỉ trả dữ liệu của chính `user` (cổng không có tham số xem người khác).
 *   - Có thể là hàm async. Lỗi trong một khối chỉ làm khối đó hiện “không tải được”, không ảnh hưởng trang.
 *   - Khi module có `portal`, cổng KHÔNG dùng cách đọc dự phòng của module đó.
 * Module chưa có móc nối: cổng đọc dự phòng trực tiếp bảng dữ liệu (chỉ đọc) nếu bảng tồn tại — xem FALLBACKS.
 */
const crypto = require('crypto');
const { ah, now, today, badRequest, notFound, HttpError } = require('../../core/http');
const fb = require('./fallbacks');
const { createCalendarFeed } = require('./calendar');

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
/** Khoảng ngày hợp lệ cho lịch (tối đa 400 ngày). */
function rangeOf(q) {
  const td = today();
  const from = isDate(q.from) ? q.from : `${td.slice(0, 7)}-01`;
  const lastDay = () => { const [y, m] = from.split('-').map(Number); return `${from.slice(0, 8)}${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
  const to = isDate(q.to) ? q.to : lastDay();
  if (from > to) throw badRequest('Ngày bắt đầu phải trước ngày kết thúc');
  const days = (new Date(to) - new Date(from)) / 86400000;
  if (days > 400) throw badRequest('Khoảng thời gian tối đa 400 ngày');
  return { from, to };
}

module.exports = {
  id: 'portal',
  name: 'Cổng nhân viên',
  icon: 'user',
  order: 2,
  nav: [{ path: '/me', label: 'Cổng nhân viên', icon: 'user', order: 1 }],
  permissions: [],
  roleDefaults: {},
  migrations: [
    {
      // Đường dẫn đăng ký lịch .ics có mã bí mật (chỉ lưu SHA-256; mỗi người một mã còn hiệu lực, thu hồi được)
      id: '001_ical_tokens',
      sql: `
CREATE TABLE IF NOT EXISTS portal_ical_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, prefix TEXT,
  created_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT, last_ip TEXT, use_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_portal_ical_user ON portal_ical_tokens(user_id);
`,
    },
  ],

  init(ctx) {
    ctx.portalCalendar = createCalendarFeed(ctx);
  },

  /** Nguồn đăng ký lịch công khai (ứng dụng lịch trên điện thoại, Outlook…): /api/public/portal/ical/<mã>.ics */
  publicRoutes(r, ctx) {
    r.get('/ical/:token', ah(async (req, res) => {
      const lim = ctx.auth.limiter;
      if (!lim.hit(`ical-ip:${req.ip}`, 120, 60 * 60000)) throw new HttpError(429, 'Truy cập quá nhiều lần, vui lòng thử lại sau');
      const raw = String(req.params.token || '').replace(/\.ics$/i, '');
      if (!/^[A-Za-z0-9_-]{30,80}$/.test(raw)) throw notFound('Không tìm thấy lịch');
      const row = ctx.db.get('SELECT * FROM portal_ical_tokens WHERE token_hash = ? AND revoked_at IS NULL', sha256(raw));
      if (!row) throw notFound('Không tìm thấy lịch hoặc đường dẫn đã bị thu hồi');
      if (!lim.hit(`ical-token:${row.id}`, 60, 60 * 60000)) throw new HttpError(429, 'Truy cập quá nhiều lần, vui lòng thử lại sau');
      const user = ctx.auth.loadUser(row.user_id);
      if (!user || user.status !== 'active' || user.expired || user.is_service) throw notFound('Không tìm thấy lịch');
      if (user.is_guest && !(user.allowedModules || []).includes('portal')) throw notFound('Không tìm thấy lịch');
      ctx.db.run('UPDATE portal_ical_tokens SET last_used_at = ?, last_ip = ?, use_count = use_count + 1 WHERE id = ?', now(), String(req.ip || '').slice(0, 60), row.id);
      const { from, to } = ctx.portalCalendar.feedRange();
      const { items } = ctx.portalCalendar.items(user, from, to);
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=900');
      res.send(ctx.portalCalendar.ics(items, { name: `Lịch công tác, ${user.full_name}` }));
    }));
  },

  routes(r, ctx) {
    // ---------------------------------------------------------- Lịch của tôi (chỉ đọc, dữ liệu của chính người đăng nhập)
    r.get('/calendar', ah(async (req, res) => {
      const { from, to } = rangeOf(req.query);
      const only = req.query.sources ? String(req.query.sources).split(',').filter(Boolean) : null;
      const out = ctx.portalCalendar.items(req.user, from, to, only);
      // Ngày lễ, ngày làm bù trong khoảng (để tô màu lịch)
      const days = ctx.calendar.entriesBetween ? ctx.calendar.entriesBetween(from, to) : [];
      res.json({ from, to, ...out, holidays: days });
    }));
    r.get('/calendar.ics', ah(async (req, res) => {
      const { from, to } = rangeOf(req.query);
      const { items } = ctx.portalCalendar.items(req.user, from, to);
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`lich-cua-toi-${from}-${to}.ics`)}`);
      res.send(ctx.portalCalendar.ics(items, { name: `Lịch công tác, ${req.user.full_name}` }));
    }));
    const icalStatus = (uid) => {
      const row = ctx.db.get('SELECT id, prefix, created_at, last_used_at, use_count FROM portal_ical_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1', uid);
      return row ? { active: true, prefix: row.prefix, created_at: row.created_at, last_used_at: row.last_used_at, use_count: row.use_count } : { active: false };
    };
    r.get('/ical-token', (req, res) => res.json(icalStatus(req.user.id)));
    /** Tạo (hoặc tạo lại) đường dẫn đăng ký lịch: thu hồi mã cũ, trả mã mới MỘT LẦN. */
    r.post('/ical-token', ah(async (req, res) => {
      if (!ctx.auth.limiter.hit(`ical-new:${req.user.id}`, 10, 60 * 60000)) throw new HttpError(429, 'Tạo lại quá nhiều lần, vui lòng đợi');
      const raw = crypto.randomBytes(32).toString('base64url');
      const t = now();
      ctx.db.tx(() => {
        ctx.db.run('UPDATE portal_ical_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', t, req.user.id);
        ctx.db.run('INSERT INTO portal_ical_tokens (user_id, token_hash, prefix, created_at) VALUES (?, ?, ?, ?)', req.user.id, sha256(raw), raw.slice(0, 6), t);
      });
      ctx.audit.log(req, 'portal.ical_token', 'user', req.user.id, 'Tạo đường dẫn đăng ký lịch cá nhân (.ics)');
      const path = `/api/public/portal/ical/${raw}.ics`;
      const base = ctx.mail && ctx.mail.appUrl ? ctx.mail.appUrl() : null;
      res.json({ ...icalStatus(req.user.id), path, url: `${base || `${req.protocol}://${req.get('host')}`}${path}` });
    }));
    r.delete('/ical-token', ah(async (req, res) => {
      const n = ctx.db.run('UPDATE portal_ical_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now(), req.user.id).changes;
      if (n) ctx.audit.log(req, 'portal.ical_revoke', 'user', req.user.id, 'Thu hồi đường dẫn đăng ký lịch cá nhân');
      res.json({ ok: true, revoked: n });
    }));

    /** Cổng của CHÍNH người đăng nhập — mọi tham số (user_id…) đều bị bỏ qua. */
    r.get('/', ah(async (req, res) => {
      const user = req.user;
      const profile = safe(() => fb.profile(ctx, user), null);
      const blocks = [];
      const hooked = new Set();
      for (const m of ctx.modules) {
        if (m.id === 'portal' || typeof m.portal !== 'function') continue;
        if (user.is_guest && !(user.allowedModules || []).includes(m.id)) continue;
        hooked.add(m.id);
        try {
          let out = await m.portal(ctx, user);
          if (!out) continue;
          if (!Array.isArray(out)) out = [out];
          out.filter(Boolean).forEach((b, i) => blocks.push(normalize(b, out.length > 1 ? `${m.id}-${i + 1}` : m.id, m)));
        } catch (e) {
          console.error(`[portal] ${m.id}:`, e.message);
          blocks.push(errorBlock(m.id, m.name, m.icon));
        }
      }
      for (const f of fb.FALLBACKS) {
        if (hooked.has(f.module)) continue;
        if (user.is_guest && f.module && !(user.allowedModules || []).includes(f.module)) continue;
        try {
          if (f.requires && !f.requires.every((t) => fb.tableExists(ctx, t))) continue;
          if (f.when && !f.when(ctx, user)) continue;
          const out = f.build(ctx, user);
          if (!out) continue;
          (Array.isArray(out) ? out : [out]).filter(Boolean).forEach((b, i, arr) => blocks.push(normalize(b, arr.length > 1 ? `${f.key}-${i + 1}` : f.key, modOf(ctx, f.module))));
        } catch (e) {
          console.error(`[portal] dự phòng ${f.key}:`, e.message);
          blocks.push(errorBlock(f.key, f.title, f.icon));
        }
      }
      blocks.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'vi'));
      res.json({ profile, blocks, generated_at: now() });
    }));
  },

  summary(ctx, user) {
    const s = safe(() => fb.seniority(ctx, user), null);
    if (!s || !s.text) return null;
    return { cards: [{ label: 'Thâm niên công tác tại Ban', value: s.text, link: '/me', tone: 'cyan', icon: 'user', kind: 'info' }] };
  },
};

function safe(fn, def) { try { return fn(); } catch (e) { console.error('[portal]', e.message); return def; } }
function modOf(ctx, id) { return ctx.modules.find((m) => m.id === id) || null; }
const TONES = ['red', 'orange', 'green', 'blue'];
const str = (v, max = 300) => (v === null || v === undefined ? '' : String(v).slice(0, max));
/** Chỉ nhận đường dẫn nội bộ của giao diện ('/tasks/1'; chấp nhận cả '#/tasks/1'), bỏ liên kết ngoài. */
const lnk = (v) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/^#/, '');
  return s.startsWith('/') && !s.startsWith('//') ? s.slice(0, 300) : null;
};

/** Chuẩn hóa khối theo hợp đồng móc nối (bỏ trường lạ, giới hạn độ dài). */
function normalize(b, key, mod) {
  const items = Array.isArray(b.items) ? b.items.filter((x) => x && x.label !== undefined).slice(0, 20).map((x) => ({
    label: str(x.label, 200), value: x.value === null || x.value === undefined || x.value === '' ? '—' : str(x.value, 300),
    link: lnk(x.link), tone: TONES.includes(x.tone) ? x.tone : null,
  })) : [];
  const list = Array.isArray(b.list) ? b.list.filter((x) => x && x.title).slice(0, 8).map((x) => ({
    title: str(x.title), subtitle: x.subtitle ? str(x.subtitle) : null, link: lnk(x.link),
    badge: x.badge ? str(x.badge, 60) : null, badgeColor: str(x.badgeColor || 'gray', 20),
  })) : [];
  return {
    key: str(b.key || key, 60), module: mod ? mod.id : null, title: str(b.title || (mod && mod.name) || key, 120),
    icon: str(b.icon || (mod && mod.icon) || 'grid', 40), link: lnk(b.link), order: Number.isFinite(Number(b.order)) ? Number(b.order) : 100,
    items, list, note: b.note ? str(b.note, 500) : null, empty: b.empty ? str(b.empty, 200) : null,
  };
}
function errorBlock(key, title, icon) {
  return { key, module: null, title: title || key, icon: icon || 'alert', link: null, order: 999, items: [], list: [], note: null, empty: null, error: 'Không tải được khối thông tin này' };
}

module.exports._normalize = normalize; // phục vụ kiểm thử
