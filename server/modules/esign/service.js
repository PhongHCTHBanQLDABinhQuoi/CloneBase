'use strict';
/**
 * Nghiệp vụ Ký điện tử nội bộ: tạo hồ sơ trình ký, chuyển lượt (tuần tự / song song), ký – ký nháy – xác nhận
 * (xác thực lại bằng mật khẩu đăng nhập), từ chối, thu hồi, hoàn thành (trang xác nhận + QR), xác minh mã băm.
 * Mỗi lần ký tạo một PHIÊN BẢN PDF mới (lưu tệp riêng, giữ lịch sử, SHA-256).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { HttpError, badRequest, forbidden, notFound, conflict, now, toInt } = require('../../core/http');
const diaDanh = require('../../lib/dia-danh');
const P = require('./pdf');
const { makeSla, DEFAULT_WORK } = require('./sla');

const PERM = { use: 'esign.use', viewAll: 'esign.view_all' };
const STATUS = { pending: 'Chờ ký', completed: 'Hoàn thành', rejected: 'Đã từ chối', voided: 'Đã vô hiệu' };
const ROLE = { sign: 'Ký', initial: 'Ký nháy', approve: 'Xác nhận', number: 'Cấp số, ngày ban hành' };
/** Mẫu hiển thị chữ ký mặc định (cấu hình toàn hệ thống: esign.appearance; cá nhân: esign_user_prefs). */
const APPEARANCE_DEFAULT = {
  show_image: true, show_label: true, show_name: true, show_title: true, show_time: true,
  date_format: 'HH:mm dd/MM/yyyy', color: 'blue', allow_personal: true,
};
const DATE_FORMATS = {
  'HH:mm dd/MM/yyyy': 'Giờ:phút ngày/tháng/năm (09:30 08/12/2026)',
  'dd/MM/yyyy HH:mm': 'Ngày/tháng/năm giờ:phút (08/12/2026 09:30)',
  'HH:mm:ss dd/MM/yyyy': 'Có giây (09:30:15 08/12/2026)',
  'dd/MM/yyyy': 'Chỉ ngày (08/12/2026)',
  long: 'Đầy đủ (lúc 09:30 ngày 08 tháng 12 năm 2026)',
};
/** Thời hạn ký mặc định cho mỗi lượt: 24 giờ làm việc (cấu hình esign.sla_hours). */
const SLA_DEFAULT_HOURS = 24;
const SIGNER_STATUS = {
  waiting: 'Chưa đến lượt', pending: 'Đến lượt', signed: 'Đã ký', approved: 'Đã xác nhận', rejected: 'Từ chối', skipped: 'Không thực hiện',
};
/** Loại tệp nguồn được phép trình ký (thực thể đã đăng ký ở module khác). */
const SOURCE_TYPES = {
  request: 'Đề xuất', workflow_job: 'Quy trình', doc_outgoing: 'Văn bản đi', doc_incoming: 'Văn bản đến', doc_outgoing_signed: 'Văn bản đi',
};
/** Nhóm "nơi ký" dùng cho bộ lọc danh sách. */
const SOURCE_GROUP = { esign: 'Ký điện tử', request: 'Đề xuất', workflow: 'Quy trình', docs: 'Văn bản' };
const GROUP_TYPES = { request: ['request'], workflow: ['workflow_job'], docs: ['doc_outgoing', 'doc_incoming', 'doc_outgoing_signed'] };
const groupOf = (type) => (!type ? 'esign' : Object.keys(GROUP_TYPES).find((g) => GROUP_TYPES[g].includes(type)) || 'esign');

const pad = (n) => String(n).padStart(2, '0');
/** Định dạng thời điểm 'YYYY-MM-DD HH:MM:SS' theo mẫu hiển thị chữ ký. */
function fmtBy(t, fmt) {
  if (!t) return '';
  const [Y, M, D, h, m, sec] = [t.slice(0, 4), t.slice(5, 7), t.slice(8, 10), t.slice(11, 13), t.slice(14, 16), t.slice(17, 19)];
  switch (fmt) {
    case 'dd/MM/yyyy HH:mm': return `${D}/${M}/${Y} ${h}:${m}`;
    case 'HH:mm:ss dd/MM/yyyy': return `${h}:${m}:${sec} ${D}/${M}/${Y}`;
    case 'dd/MM/yyyy': return `${D}/${M}/${Y}`;
    case 'long': return `lúc ${h}:${m} ngày ${D} tháng ${M} năm ${Y}`;
    default: return `${h}:${m} ${D}/${M}/${Y}`;
  }
}
/** “ngày 08 tháng 12 năm 2026” (ngày < 10 và tháng 1, 2 ghi thêm số 0 — Phụ lục I NĐ 30/2020/NĐ-CP). */
function ngayThangNam(ymd) {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return `ngày ${pad(d)} tháng ${m <= 2 ? pad(m) : m} năm ${y}`;
}
/** 'YYYY-MM-DD HH:MM:SS' → 'HH:MM dd/mm/yyyy' */
const fmtStamp = (t) => (t ? `${t.slice(11, 16)} ${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}` : '');
const fmtFull = (t) => (t ? `${t.slice(11, 19)} ${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}` : '');
const uniqInts = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];

function disclaimerText(settings) {
  const org = settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  return `Đây là chữ ký điện tử NỘI BỘ của ${org}, được xác thực bằng mật khẩu đăng nhập hệ thống, ảnh chữ ký, dấu thời gian của máy chủ và mã băm SHA-256; chỉ có giá trị ghi nhận ý kiến, phê duyệt trong nội bộ cơ quan. Chữ ký điện tử nội bộ KHÔNG thay thế chữ ký số sử dụng chứng thư số do tổ chức cung cấp dịch vụ chứng thực chữ ký số (CA) cấp (như MISA eSign) đối với văn bản phát hành ra bên ngoài cơ quan.`;
}

/** Hạn ký: chỉ có ngày → 17:00 cùng ngày. */
function normDue(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 17:00:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  throw badRequest('Hạn ký không hợp lệ');
}

function makeService(ctx) {
  const { db, rbac, entities, notify, audit, settings, files, config } = ctx;

  // ---------------------------------------------------------------- Khóa theo hồ sơ (ký song song không ghi đè nhau)
  const locks = new Map();
  async function withLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    const chain = prev.then(() => mine);
    locks.set(key, chain);
    await prev;
    try { return await fn(); } finally {
      release();
      if (locks.get(key) === chain) locks.delete(key);
    }
  }

  // ---------------------------------------------------------------- Truy vấn cơ bản
  const get = (id) => db.get('SELECT * FROM esign_docs WHERE id = ? AND deleted_at IS NULL', id);
  const signerRows = (docId) => db.all('SELECT * FROM esign_signers WHERE doc_id = ? ORDER BY step, id', docId);
  const mySigner = (docId, uid) => db.get('SELECT * FROM esign_signers WHERE doc_id = ? AND user_id = ?', docId, uid);
  const watcherIds = (docId) => db.all('SELECT user_id FROM esign_watchers WHERE doc_id = ?', docId).map((r) => r.user_id);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const emit = (name, payload) => { try { if (ctx.events) ctx.events.emit(name, payload); } catch (_) { /* bỏ qua */ } };

  // ---------------------------------------------------------------- SLA (giờ làm việc)
  const sla = () => makeSla(ctx.calendar, settings.get('esign.work_hours', DEFAULT_WORK));
  const slaHoursDefault = () => { const v = Number(settings.get('esign.sla_hours', SLA_DEFAULT_HOURS)); return v > 0 ? v : SLA_DEFAULT_HOURS; };
  const slaHoursOf = (d) => (d && Number(d.sla_hours) > 0 ? Number(d.sla_hours) : slaHoursDefault());
  const slaDue = (d, from = now()) => now(sla().addMinutes(from, slaHoursOf(d) * 60));

  // ---------------------------------------------------------------- Nhà cung cấp chữ ký (chỗ cắm mở rộng)
  /**
   * internal: chữ ký điện tử nội bộ (mặc định). ca: chữ ký số qua nhà cung cấp dịch vụ chứng thực — CHƯA cấu hình,
   * không giả lập. Module/tích hợp sau đăng ký bằng ctx.esignService.registerProvider(code, {
   *   name, isConfigured: () => bool, sign: async ({ doc, signer, user, pdfBytes, placements, req }) => ({ pdfBytes, certificate? })
   * }).
   */
  const providers = new Map([
    ['internal', { code: 'internal', name: 'Chữ ký điện tử nội bộ', builtin: true, isConfigured: () => true }],
    ['ca', { code: 'ca', name: 'Chữ ký số qua nhà cung cấp (CA)', builtin: false, isConfigured: () => false, note: 'Chưa cấu hình — cần hợp đồng và tích hợp với tổ chức cung cấp dịch vụ chứng thực chữ ký số' }],
  ]);
  function registerProvider(code, def) {
    const c = String(code || '').trim();
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(c) || c === 'internal') throw new Error('Mã nhà cung cấp không hợp lệ');
    if (!def || typeof def.sign !== 'function') throw new Error('Nhà cung cấp cần hàm sign()');
    providers.set(c, { code: c, name: def.name || c, builtin: false, isConfigured: def.isConfigured || (() => true), sign: def.sign, note: def.note || null });
  }
  const providerList = () => [...providers.values()].map((p) => ({ code: p.code, name: p.name, configured: !!p.isConfigured(), note: p.note || null, builtin: !!p.builtin }));

  // ---------------------------------------------------------------- Mẫu hiển thị chữ ký
  const AP_KEYS = ['show_image', 'show_label', 'show_name', 'show_title', 'show_time', 'date_format', 'color'];
  function normAppearance(v, base = APPEARANCE_DEFAULT) {
    const o = { ...base };
    if (v && typeof v === 'object') {
      for (const k of ['show_image', 'show_label', 'show_name', 'show_title', 'show_time', 'allow_personal']) if (v[k] !== undefined) o[k] = !!v[k];
      if (v.date_format !== undefined && DATE_FORMATS[v.date_format]) o.date_format = v.date_format;
      if (v.color !== undefined && ['blue', 'black'].includes(v.color)) o.color = v.color;
    }
    return o;
  }
  const globalAppearance = () => normAppearance(settings.get('esign.appearance', null));
  function personalAppearance(uid) {
    const r = db.get('SELECT appearance FROM esign_user_prefs WHERE user_id = ?', uid);
    if (!r || !r.appearance) return null;
    try { const v = JSON.parse(r.appearance); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
  }
  function effectiveAppearance(uid) {
    const g = globalAppearance();
    const mine = g.allow_personal ? personalAppearance(uid) : null;
    if (!mine) return g;
    const pick = {}; for (const k of AP_KEYS) if (mine[k] !== undefined) pick[k] = mine[k];
    return normAppearance(pick, g);
  }
  /** Dòng chữ kèm chữ ký theo mẫu hiển thị. */
  function signText(ap, role, name, title, t) {
    const verb = role === 'initial' ? 'Đã ký nháy' : 'Đã ký';
    const parts = [ap.show_name ? name : null, ap.show_title && title ? title : null, ap.show_time ? fmtBy(t, ap.date_format) : null].filter(Boolean);
    if (!parts.length) return ap.show_label ? verb : '';
    return `${ap.show_label ? `${verb}: ` : ''}${parts.join(' – ')}`;
  }

  // ---------------------------------------------------------------- Nguồn là văn bản MẬT
  /**
   * Hồ sơ ký lấy nguồn từ văn bản đến/đi có độ mật khác `normal`: quy tắc "văn bản mật" của văn thư phải giữ nguyên
   * trên bản sao trình ký — `esign.view_all` (kể cả quyền `*` của quản trị) KHÔNG áp dụng; chỉ người trình, người
   * ký/xác nhận được giao và người theo dõi xem được hồ sơ cùng tệp của nó. Khóa: loại nguồn → bảng có cột `secrecy`.
   */
  const SECRET_SRC = { doc_incoming: 'doc_incoming', doc_outgoing: 'doc_outgoing', doc_outgoing_signed: 'doc_outgoing' };
  const srcTables = new Set();
  /** Bảng văn bản có thể chưa có (chưa cài module Văn bản) — khi đó không có nguồn mật nào. */
  function hasSrcTable(t) {
    if (srcTables.has(t)) return true;
    const okT = !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, t);
    if (okT) srcTables.add(t);
    return okT;
  }
  const isSecrecy = (v) => v !== null && v !== undefined && v !== '' && v !== 'normal';
  function sourceSecret(d) {
    const t = d && d.source_type ? SECRET_SRC[d.source_type] : null;
    if (!t || !d.source_id || !hasSrcTable(t)) return false;
    const r = db.get(`SELECT secrecy FROM ${t} WHERE id = ?`, d.source_id);
    return !!r && isSecrecy(r.secrecy);
  }
  /** Điều kiện SQL "nguồn của hồ sơ ký là văn bản mật" (null: chưa có bảng văn bản nào). */
  function secretSrcSql(a) {
    const one = (t, types, x) => `(COALESCE(${a}.source_type, '') IN (${types}) AND EXISTS (SELECT 1 FROM ${t} ${x} WHERE ${x}.id = ${a}.source_id AND COALESCE(${x}.secrecy, 'normal') NOT IN ('', 'normal')))`;
    const parts = [];
    if (hasSrcTable('doc_incoming')) parts.push(one('doc_incoming', `'doc_incoming'`, 'si0'));
    if (hasSrcTable('doc_outgoing')) parts.push(one('doc_outgoing', `'doc_outgoing', 'doc_outgoing_signed'`, 'so0'));
    return parts.length ? `(${parts.join(' OR ')})` : null;
  }

  function canView(user, d) {
    if (!d || !user) return false;
    if (rbac.can(user, PERM.viewAll) && !sourceSecret(d)) return true;
    if (d.created_by === user.id) return true;
    if (db.get('SELECT 1 FROM esign_signers WHERE doc_id = ? AND user_id = ?', d.id, user.id)) return true;
    return !!db.get('SELECT 1 FROM esign_watchers WHERE doc_id = ? AND user_id = ?', d.id, user.id);
  }
  function visibleWhere(user, a = 'd') {
    const mine = `(${a}.created_by = ? OR EXISTS (SELECT 1 FROM esign_signers s0 WHERE s0.doc_id = ${a}.id AND s0.user_id = ?)
               OR EXISTS (SELECT 1 FROM esign_watchers w0 WHERE w0.doc_id = ${a}.id AND w0.user_id = ?))`;
    const params = [user.id, user.id, user.id];
    if (rbac.can(user, PERM.viewAll)) {
      // Xem toàn bộ — TRỪ hồ sơ có nguồn là văn bản mật (chỉ người liên quan)
      const sec = secretSrcSql(a);
      return sec ? { where: `(NOT ${sec} OR ${mine})`, params } : { where: '1=1', params: [] };
    }
    return { where: mine, params };
  }
  /** Mọi người liên quan: người tạo, người ký, người theo dõi. */
  function involved(docId) {
    const d = db.get('SELECT created_by FROM esign_docs WHERE id = ?', docId);
    return [...new Set([d && d.created_by, ...signerRows(docId).map((s) => s.user_id), ...watcherIds(docId)].filter(Boolean))];
  }
  function hist(docId, userId, action, text, ip) {
    db.run('INSERT INTO esign_history (doc_id, user_id, action, text, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      docId, userId || null, action, text, ip || null, now());
  }
  const docLabel = (d) => `${d.code} – ${d.title}`;
  function notifyDoc(d, userIds, type, title, body, actorId) {
    notify.send(userIds, { type, title: `${title}: ${d.title}`.slice(0, 300), body, link: `/esign/${d.id}`, entity: 'esign_doc', entityId: d.id, actorId });
  }
  const emitChanged = (docId) => { try { notify.emit(involved(docId), 'esign', 'changed', { id: docId }); } catch (_) { /* bỏ qua */ } };

  // ---------------------------------------------------------------- Tệp
  function fileRow(id) {
    const f = db.get('SELECT * FROM files WHERE id = ?', id);
    if (!f || f.deleted_at) throw conflict('Tệp của hồ sơ ký không còn trên hệ thống');
    return f;
  }
  function readBytes(f) {
    const p = files.absPath(f);
    if (!fs.existsSync(p)) throw conflict('Tệp của hồ sơ ký đã bị mất trên máy chủ. Liên hệ quản trị hệ thống.');
    return fs.readFileSync(p);
  }
  /** Ghi bytes thành tệp mới trong uploads/YYYY/MM và đăng ký vào bảng files. */
  async function saveBytes(user, bytes, name, mime, entity = null, entityId = null) {
    const d = new Date();
    const dir = path.join(config.uploadDir, String(d.getFullYear()), pad(d.getMonth() + 1));
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`);
    const buf = Buffer.from(bytes);
    fs.writeFileSync(p, buf);
    const row = await files.register(user, { path: p, originalname: name.slice(0, 250), mimetype: mime, size: buf.length }, entity, entityId);
    return { id: row.id, sha256: P.sha256(buf), size: buf.length };
  }
  function discardFile(id) {
    try {
      const f = db.get('SELECT * FROM files WHERE id = ?', id);
      if (f) { db.run('UPDATE files SET deleted_at = ? WHERE id = ?', now(), id); try { fs.unlinkSync(files.absPath(f)); } catch (_) { /* bỏ qua */ } }
    } catch (_) { /* bỏ qua */ }
  }
  const baseName = (n) => String(n || 'tai-lieu.pdf').replace(/\.pdf$/i, '').slice(0, 150);

  // ---------------------------------------------------------------- Xác thực bằng mật khẩu (chống dò)
  const fails = new Map(); // userId -> [thời điểm sai]
  function checkPassword(req, password, docId) {
    const uid = req.user.id;
    const max = config.maxLoginFails || 5; const mins = config.lockMinutes || 15;
    const arr = (fails.get(uid) || []).filter((t) => Date.now() - t < mins * 60000);
    if (arr.length >= max) throw new HttpError(429, `Bạn đã nhập sai mật khẩu xác thực ${max} lần. Vui lòng thử lại sau ${mins} phút.`);
    if (!password) throw badRequest('Vui lòng nhập mật khẩu đăng nhập để xác thực');
    const row = db.get('SELECT password_hash FROM users WHERE id = ?', uid);
    let ok = false;
    try { ok = !!row && ctx.auth.verifyPassword(String(password), row.password_hash); } catch (_) { ok = false; }
    if (!ok) {
      arr.push(Date.now()); fails.set(uid, arr);
      audit.log(req, 'esign.auth_failed', 'esign_doc', docId, 'Xác thực ký điện tử thất bại (sai mật khẩu)');
      const left = max - arr.length;
      // KHÔNG dùng mã 401 (giao diện sẽ hiểu là hết phiên đăng nhập)
      throw new HttpError(400, left > 0 ? `Mật khẩu xác thực không đúng (còn ${left} lần thử)` : `Mật khẩu xác thực không đúng. Chức năng ký tạm khóa ${mins} phút.`, { code: 'ESIGN_BAD_PASSWORD' });
    }
    fails.delete(uid);
  }

  // ---------------------------------------------------------------- Mẫu chữ ký
  function pickSignature(user, role, sigId) {
    if (sigId) {
      const s = db.get('SELECT * FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL', toInt(sigId), user.id);
      if (!s) throw badRequest('Mẫu chữ ký không hợp lệ');
      return s;
    }
    const kind = role === 'initial' ? 'initial' : 'signature';
    const s = db.get(`SELECT * FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL
                      ORDER BY (kind = ?) DESC, is_default DESC, id DESC LIMIT 1`, user.id, kind);
    if (!s) throw badRequest('Bạn chưa có mẫu chữ ký. Vào “Chữ ký của tôi” để vẽ hoặc tải ảnh chữ ký.');
    return s;
  }

  // ---------------------------------------------------------------- Chuẩn hóa người ký / vị trí
  function normPlacements(arr, pageCount, who) {
    if (arr === undefined || arr === null) return [];
    if (!Array.isArray(arr)) throw badRequest(`Vị trí chữ ký của ${who} không hợp lệ`);
    if (arr.length > 50) throw badRequest(`Tối đa 50 vị trí chữ ký cho mỗi người (${who})`);
    const r4 = (v) => Math.round(v * 10000) / 10000;
    return arr.map((p) => {
      const page = toInt(p && p.page);
      if (!page || page < 1 || page > pageCount) throw badRequest(`Vị trí chữ ký của ${who} nằm ngoài số trang tài liệu (${pageCount} trang)`);
      const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => Number(p[k]));
      if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w < 0.02 || h < 0.015 || w > 1 || h > 1 || x + w > 1.001 || y + h > 1.001) {
        throw badRequest(`Vị trí chữ ký của ${who} không hợp lệ`);
      }
      return { page, x: r4(x), y: r4(y), w: r4(w), h: r4(h) };
    });
  }
  /** Vị trí mặc định ô Số (trái) và ô Địa danh, ngày tháng năm (phải) ở trang đầu — theo bố cục thể thức NĐ 30. */
  const numberAutoPlacements = () => [{ page: 1, x: 0.07, y: 0.118, w: 0.34, h: 0.026 }, { page: 1, x: 0.47, y: 0.118, w: 0.47, h: 0.026 }];
  /** Người được làm bước "Cấp số, ngày ban hành": văn thư có quyền cấp số văn bản đi hoặc văn bản nội bộ. */
  function canNumberUser(uid) {
    try {
      const a = new Set([...rbac.usersWithPerm('docs.outgoing.issue', { exact: true }), ...rbac.usersWithPerm('docs.internal.issue', { exact: true })]);
      return a.has(uid);
    } catch (_) { return false; }
  }
  /** Vị trí tự động (người ký chưa được đặt vị trí): cuối trang cuối, xếp 2 cột từ dưới lên. */
  function autoPlacement(pageCount, role, k) {
    const w = role === 'initial' ? 0.16 : 0.3; const h = role === 'initial' ? 0.06 : 0.09;
    const col = k % 2; const row = Math.floor(k / 2);
    return { page: pageCount, x: col ? 0.6 : 0.08, y: Math.max(0.04, 0.82 - row * 0.11), w, h };
  }
  function normSigners(list, pageCount, order) {
    if (!Array.isArray(list) || !list.length) throw badRequest('Cần chọn ít nhất một người ký / xác nhận');
    if (list.length > 30) throw badRequest('Tối đa 30 người ký trong một hồ sơ');
    const seen = new Set();
    const out = list.map((s, i) => {
      if (typeof s !== 'object' || s === null) s = { user_id: s };
      const uid = toInt(s.user_id);
      const u = uid ? db.get('SELECT id, full_name, status FROM users WHERE id = ? AND deleted_at IS NULL', uid) : null;
      if (!u || u.status !== 'active') throw badRequest(`Người ký thứ ${i + 1} không hợp lệ hoặc đã ngừng hoạt động`);
      if (seen.has(uid)) throw badRequest(`${u.full_name} được chọn trùng trong danh sách người ký`);
      seen.add(uid);
      const role = ROLE[s.role] ? s.role : 'sign';
      if (role === 'number' && !canNumberUser(uid)) throw badRequest(`${u.full_name} không phải văn thư (không có quyền cấp số) — không giao bước “Cấp số, ngày ban hành”`);
      const pl = role === 'approve' ? [] : normPlacements(s.placements, pageCount, u.full_name);
      if (role === 'number' && pl.length > 2) throw badRequest('Bước cấp số chỉ đặt tối đa 2 ô: ô Số và ô Ngày ban hành');
      return { user_id: uid, role, step: order === 'parallel' ? 1 : i + 1, placements: pl, auto: 0 };
    });
    const nums = out.filter((s) => s.role === 'number');
    if (nums.length > 1) throw badRequest('Mỗi hồ sơ chỉ có một bước “Cấp số, ngày ban hành”');
    if (nums.length && !out.some((s) => s.role === 'sign')) throw badRequest('Bước cấp số phải sau ít nhất một người ký');
    if (nums.length) {
      // Văn thư điền số SAU KHI lãnh đạo ký: luôn là bước cuối
      const n = nums[0];
      const others = out.filter((s) => s !== n);
      n.step = Math.max(...others.map((s) => s.step)) + 1;
      out.splice(out.indexOf(n), 1); out.push(n);
      if (!n.placements.length) { n.placements = numberAutoPlacements(); n.auto = 1; }
    }
    let k = 0;
    for (const s of out) if (s.role !== 'approve' && s.role !== 'number' && !s.placements.length) { s.placements = [autoPlacement(pageCount, s.role, k++)]; s.auto = 1; }
    return out;
  }

  function nextCode() {
    const y = now().slice(0, 4);
    const n = db.value(`SELECT COUNT(*) FROM esign_docs WHERE substr(created_at, 1, 4) = ?`, y) + 1;
    return `KĐT-${y}-${String(n).padStart(4, '0')}`;
  }

  // ---------------------------------------------------------------- Chuyển lượt
  /** Kích hoạt nhóm người ký kế tiếp (bước nhỏ nhất còn chờ). Trả về danh sách vừa kích hoạt. */
  function activateNext(docId) {
    const rows = signerRows(docId);
    const remaining = rows.filter((r) => r.status === 'waiting' || r.status === 'pending');
    if (!remaining.length || remaining.some((r) => r.status === 'pending')) return [];
    const step = Math.min(...remaining.map((r) => r.step));
    const next = remaining.filter((r) => r.step === step);
    const t = now();
    const d = db.get('SELECT * FROM esign_docs WHERE id = ?', docId);
    let due = null;
    try { due = slaDue(d, t); } catch (_) { due = null; }
    for (const r of next) db.run(`UPDATE esign_signers SET status = 'pending', activated_at = ?, sla_due_at = ?, sla_reminded_at = NULL, sla_overdue_at = NULL WHERE id = ?`, t, due, r.id);
    return next;
  }
  function notifyTurn(d, rows, actorId) {
    const sign = rows.filter((r) => r.role !== 'approve').map((r) => r.user_id);
    const appr = rows.filter((r) => r.role === 'approve').map((r) => r.user_id);
    const due = d.due_date ? `Hạn ký: ${fmtStamp(d.due_date)}` : null;
    if (sign.length) notifyDoc(d, sign, 'esign.turn', 'Đến lượt bạn ký điện tử', due || `Mã hồ sơ ${d.code}`, actorId);
    if (appr.length) notifyDoc(d, appr, 'esign.turn', 'Đến lượt bạn xác nhận tài liệu', due || `Mã hồ sơ ${d.code}`, actorId);
  }

  // ---------------------------------------------------------------- Tạo hồ sơ trình ký
  /**
   * reqLike: request Express hoặc { user, ip, headers }.
   * data: { file_id, title, description, sign_order, signers:[{user_id, role, placements}], watchers, due_date, source_type, source_id }
   */
  async function create(reqLike, data) {
    const user = reqLike.user;
    if (!rbac.can(user, PERM.use)) throw forbidden('Bạn không có quyền sử dụng chức năng Ký điện tử');
    data = data || {};
    const title = String(data.title || '').trim().replace(/\s+/g, ' ');
    if (!title) throw badRequest('Vui lòng nhập tiêu đề tài liệu trình ký');
    if (title.length > 300) throw badRequest('Tiêu đề tối đa 300 ký tự');
    const description = data.description ? String(data.description).slice(0, 5000) : null;
    const order = data.sign_order === 'parallel' ? 'parallel' : 'sequential';
    const fileId = toInt(data.file_id);
    const f = fileId ? db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId) : null;
    if (!f) throw notFound('Không tìm thấy tệp PDF cần trình ký');

    // Quyền với tệp & nguồn (module khác)
    let srcType = data.source_type ? String(data.source_type) : null;
    let srcId = data.source_id ? toInt(data.source_id) : null;
    if (srcType && !SOURCE_TYPES[srcType]) throw badRequest('Nơi ký (nguồn) không hợp lệ');
    if (srcType && !srcId) throw badRequest('Thiếu mã mục nguồn');
    if (!f.entity) {
      if (f.uploaded_by !== user.id) throw forbidden('Bạn không có quyền sử dụng tệp này');
    } else {
      if (!SOURCE_TYPES[f.entity]) throw badRequest('Chỉ trình ký tệp PDF tải lên mới hoặc tệp đính kèm của đề xuất, phiếu quy trình, văn bản');
      if (!entities.canView(user, f.entity, f.entity_id)) throw forbidden(`Bạn không có quyền xem tệp này (${SOURCE_TYPES[f.entity]} #${f.entity_id})`);
      if (srcType) {
        const same = (f.entity === srcType && f.entity_id === srcId) || (f.entity === 'doc_outgoing_signed' && srcType === 'doc_outgoing' && f.entity_id === srcId);
        if (!same) throw badRequest('Tệp không thuộc mục nguồn đã chọn');
      } else { srcType = f.entity === 'doc_outgoing_signed' ? 'doc_outgoing' : f.entity; srcId = f.entity_id; }
    }
    if (srcType && !entities.canView(user, srcType, srcId)) throw forbidden(`Bạn không có quyền xem ${SOURCE_TYPES[srcType].toLowerCase()} #${srcId}`);
    // Đề xuất: xem được (theo dõi, quản trị) chưa đủ để trình ký — cùng luật với tuyến /requests/:id/esign.
    if (srcType === 'request' && !db.get(`SELECT 1 FROM req_requests WHERE id = ? AND requester_id = ?
        UNION ALL SELECT 1 FROM req_approvers WHERE request_id = ? AND user_id = ?`, srcId, user.id, srcId, user.id))
      throw forbidden('Chỉ người đề xuất hoặc người duyệt được trình ký tệp của đề xuất');
    if (!(f.mime === 'application/pdf' || /\.pdf$/i.test(f.original_name))) throw badRequest('Chỉ hỗ trợ trình ký tệp PDF');

    const bytes = readBytes(f);
    let info;
    try { info = await P.inspectPdf(bytes); } catch (e) { throw badRequest(e.message); }
    const signers = normSigners(data.signers, info.pageCount, order);
    const watchers = uniqInts(data.watchers).filter((id) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, id));
    const due = normDue(data.due_date);
    if (due && due < now()) throw badRequest('Hạn ký phải sau thời điểm hiện tại');
    const provider = data.provider ? String(data.provider) : 'internal';
    const pv = providers.get(provider);
    if (!pv) throw badRequest('Hình thức ký không hợp lệ');
    if (!pv.isConfigured()) throw badRequest(`${pv.name}: chưa được cấu hình — hiện chỉ dùng được chữ ký điện tử nội bộ`);
    let slaHours = null;
    if (data.sla_hours !== undefined && data.sla_hours !== null && data.sla_hours !== '') {
      slaHours = Number(data.sla_hours);
      if (!(slaHours >= 1 && slaHours <= 720)) throw badRequest('Thời hạn ký mỗi lượt phải từ 1 đến 720 giờ làm việc');
    }
    let old = null;
    if (data.replaces_id) {
      old = get(toInt(data.replaces_id));
      if (!old || !canView(user, old)) throw notFound('Không tìm thấy hồ sơ ký cần thay thế');
      // Thay thế là việc của người trình — quản trị không thay hồ sơ ký của người khác
      if (old.created_by !== user.id) throw forbidden('Chỉ người trình hồ sơ cũ được tạo hồ sơ thay thế');
      if (old.replaced_by_id) throw badRequest('Hồ sơ cũ đã được thay thế bởi hồ sơ khác');
    }

    // Tệp từ module khác → sao chép thành bản gốc riêng của hồ sơ ký (không đụng tệp của module nguồn)
    let origId = f.id;
    if (f.entity) origId = (await saveBytes(user, bytes, f.original_name, 'application/pdf')).id;
    const sha = P.sha256(bytes);
    const t = now();
    const ip = reqLike.ip || null;
    let id; let first = [];
    try {
      id = db.tx(() => {
        const docId = db.insert('esign_docs', {
          code: nextCode(), title, description, sign_order: order, status: 'pending',
          original_file_id: origId, current_file_id: origId, original_sha256: sha, page_count: info.pageCount,
          source_type: srcType, source_id: srcId, source_file_id: f.entity ? f.id : null,
          due_date: due, verify_token: crypto.randomBytes(16).toString('base64url'),
          provider, sla_hours: slaHours, replaces_id: old ? old.id : null,
          created_by: user.id, created_at: t, updated_at: t,
        });
        db.run(`UPDATE files SET entity = 'esign_doc', entity_id = ? WHERE id = ?`, docId, origId);
        db.insert('esign_versions', { doc_id: docId, version: 1, file_id: origId, sha256: sha, kind: 'original', user_id: user.id, created_at: t });
        for (const s of signers) {
          db.insert('esign_signers', { doc_id: docId, user_id: s.user_id, step: s.step, role: s.role, status: 'waiting', placements: JSON.stringify(s.placements), auto_placed: s.auto });
        }
        for (const w of watchers) db.run('INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)', docId, w);
        hist(docId, user.id, 'create', `trình ký ${signers.length} người (${order === 'parallel' ? 'song song' : 'tuần tự'})${srcType ? ` từ ${SOURCE_TYPES[srcType].toLowerCase()} #${srcId}` : ''}${old ? `, thay thế cho hồ sơ ${old.code}` : ''}`, ip);
        if (old) {
          const code = db.value('SELECT code FROM esign_docs WHERE id = ?', docId);
          db.update('esign_docs', old.id, { replaced_by_id: docId, updated_at: t });
          if (old.status !== 'voided') {
            db.run(`UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')`, old.id);
            db.update('esign_docs', old.id, { status: 'voided', voided_at: t, voided_by: user.id, void_reason: `Được thay thế bởi hồ sơ ${code}` });
          }
          hist(old.id, user.id, 'replaced', `bị vô hiệu, thay thế bởi hồ sơ ${code}`, ip);
        }
        first = activateNext(docId);
        return docId;
      });
    } catch (e) { if (origId !== f.id) discardFile(origId); throw e; }
    const d = get(id);
    notifyTurn(d, first, user.id);
    notifyDoc(d, watchers, 'esign.follow', 'Bạn được thêm theo dõi trình ký', `Mã hồ sơ ${d.code}`, user.id);
    if (old) {
      notifyDoc(old, involved(old.id), 'esign.voided', `${user.full_name} đã thay thế hồ sơ ký`, `Hồ sơ mới: ${d.code}`, user.id);
      emitChanged(old.id);
      emit('esign.voided', { id: old.id, type: 'esign_doc', title: old.title, actor_id: user.id, code: old.code, replaced_by_id: id, source_type: old.source_type, source_id: old.source_id });
    }
    audit.log(reqLike, 'esign.create', 'esign_doc', id, `Trình ký điện tử ${d.code}`, {
      code: d.code, sha256: sha, pages: info.pageCount, order, source: srcType ? { type: srcType, id: srcId, file_id: f.id } : null, provider, sla_hours: slaHours, replaces: old ? old.code : null,
      signers: signers.map((s) => ({ user_id: s.user_id, role: s.role, step: s.step, placements: s.placements.length, auto: !!s.auto })), watchers,
    });
    emitChanged(id);
    return id;
  }

  // ---------------------------------------------------------------- Ký / ký nháy
  async function sign(req, docId, body, opts = {}) {
    const user = req.user;
    return withLock(docId, async () => {
      const d = get(docId);
      if (!d || !canView(user, d)) throw notFound('Không tìm thấy hồ sơ ký');
      if (d.status !== 'pending') throw badRequest(`Hồ sơ ký đang ở trạng thái “${STATUS[d.status]}”, không thể ký`);
      const s = mySigner(d.id, user.id);
      if (!s) throw forbidden('Bạn không có tên trong danh sách người ký của hồ sơ này');
      if (s.role === 'approve') throw badRequest('Bạn là người xác nhận — dùng chức năng “Xác nhận”');
      if (s.role === 'number') throw badRequest('Bước của bạn là cấp số, ngày ban hành — dùng chức năng “Điền số, ngày ban hành”');
      if (s.status === 'waiting') throw forbidden('Chưa đến lượt bạn ký (hồ sơ ký theo thứ tự)');
      if (s.status !== 'pending') throw badRequest(`Bạn đã thực hiện (${SIGNER_STATUS[s.status]})`);
      const pv = providers.get(d.provider || 'internal');
      if (!pv || !pv.isConfigured()) throw badRequest(`${pv ? pv.name : 'Nhà cung cấp chữ ký'}: chưa được cấu hình — không ký được hồ sơ này`);
      if (!opts.verified) checkPassword(req, body.password, d.id);
      const ap = effectiveAppearance(user.id);
      const sig = ap.show_image || body.signature_id ? pickSignature(user, s.role, body.signature_id) : null;
      const note = body.note ? String(body.note).trim().slice(0, 1000) : null;

      // Toàn vẹn: tệp hiện tại phải trùng mã băm phiên bản đã lưu
      const cur = fileRow(d.current_file_id);
      const bytes = readBytes(cur);
      const lastVer = db.get('SELECT * FROM esign_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1', d.id);
      if (lastVer && P.sha256(bytes) !== lastVer.sha256) throw conflict('Tệp phiên bản hiện tại không khớp mã băm đã lưu (có thể bị thay đổi ngoài hệ thống) — không thể ký. Liên hệ quản trị.');
      const image = sig && ap.show_image ? readBytes(fileRow(sig.file_id)) : null;
      const fonts = P.resolveFonts(settings);
      const t = now();
      const signerTitle = user.title || user.position_name || '';
      const text = signText(ap, s.role, user.full_name, signerTitle, t);
      if (!image && !text) throw badRequest('Mẫu hiển thị chữ ký đang tắt cả ảnh và chữ — vào “Chữ ký của tôi” để chỉnh');
      let placements = [];
      try { placements = JSON.parse(s.placements || '[]'); } catch (_) { placements = []; }
      if (!placements.length) placements = [autoPlacement(d.page_count || 1, s.role, 0)];
      let out;
      if (pv.code !== 'internal') {
        // Nhà cung cấp chữ ký số (khi đã tích hợp) tự đóng chữ ký và chứng thư
        const r0 = await pv.sign({ doc: d, signer: s, user, pdfBytes: bytes, placements, req });
        if (!r0 || !r0.pdfBytes) throw badRequest(`${pv.name}: không trả về tệp đã ký`);
        out = r0.pdfBytes;
      } else {
        try { out = await P.stampSignature(bytes, { placements, image, text, fonts, color: ap.color }); } catch (e) {
          console.error('[esign] stamp', e);
          throw badRequest(`Không đóng được chữ ký vào PDF: ${e.message}`);
        }
      }
      const version = (lastVer ? lastVer.version : 0) + 1;
      const orig = fileRow(d.original_file_id);
      const saved = await saveBytes(user, out, `${baseName(orig.original_name)} (v${version}).pdf`, 'application/pdf', 'esign_doc', d.id);
      const ip = req.ip || null;
      try {
        db.tx(() => {
          const vid = db.insert('esign_versions', { doc_id: d.id, version, file_id: saved.id, sha256: saved.sha256, kind: 'signed', signer_id: s.id, user_id: user.id, created_at: t });
          db.update('esign_signers', s.id, {
            status: 'signed', acted_at: t, ip, user_agent: String(req.headers && req.headers['user-agent'] || '').slice(0, 300), signature_id: sig ? sig.id : null,
            version_id: vid, signer_name: user.full_name, signer_title: signerTitle || null, note,
            work_minutes: s.activated_at ? sla().between(s.activated_at, t) : null,
          });
          db.update('esign_docs', d.id, { current_file_id: saved.id, updated_at: t });
          hist(d.id, user.id, s.role === 'initial' ? 'initial' : 'sign', `${s.role === 'initial' ? 'ký nháy' : 'ký'} (phiên bản ${version}, SHA-256 ${saved.sha256.slice(0, 16)}…)${note ? `: ${note}` : ''}`, ip);
        });
      } catch (e) { discardFile(saved.id); throw e; }
      audit.log(req, s.role === 'initial' ? 'esign.initial' : 'esign.sign', 'esign_doc', d.id,
        `${s.role === 'initial' ? 'Ký nháy' : 'Ký'} điện tử ${d.code}`,
        { signer_id: s.id, user_id: user.id, name: user.full_name, ip, version, sha256: saved.sha256, file_id: saved.id, signature_id: sig ? sig.id : null, placements: placements.length, batch: !!opts.verified, provider: pv.code });
      const result = await advance(req, d.id);
      emitChanged(d.id);
      return { ok: true, version, sha256: saved.sha256, status: result.status, warning: [fonts.warning, result.error].filter(Boolean).join(' ') || null };
    });
  }

  // ---------------------------------------------------------------- Xác nhận (đọc và xác nhận, không đặt chữ ký)
  async function approve(req, docId, body) {
    const user = req.user;
    return withLock(docId, async () => {
      const d = get(docId);
      if (!d || !canView(user, d)) throw notFound('Không tìm thấy hồ sơ ký');
      if (d.status !== 'pending') throw badRequest(`Hồ sơ ký đang ở trạng thái “${STATUS[d.status]}”`);
      const s = mySigner(d.id, user.id);
      if (!s) throw forbidden('Bạn không có tên trong danh sách xác nhận của hồ sơ này');
      if (s.role !== 'approve') throw badRequest('Bạn là người ký — dùng chức năng “Ký”');
      if (s.status === 'waiting') throw forbidden('Chưa đến lượt bạn xác nhận (hồ sơ ký theo thứ tự)');
      if (s.status !== 'pending') throw badRequest(`Bạn đã thực hiện (${SIGNER_STATUS[s.status]})`);
      checkPassword(req, body.password, d.id);
      const note = body.note ? String(body.note).trim().slice(0, 1000) : null;
      const t = now(); const ip = req.ip || null;
      const cur = db.get('SELECT * FROM esign_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1', d.id);
      db.tx(() => {
        db.update('esign_signers', s.id, {
          status: 'approved', acted_at: t, ip, user_agent: String(req.headers && req.headers['user-agent'] || '').slice(0, 300),
          version_id: cur ? cur.id : null, signer_name: user.full_name, signer_title: user.title || user.position_name || null, note,
          work_minutes: s.activated_at ? sla().between(s.activated_at, t) : null,
        });
        db.update('esign_docs', d.id, { updated_at: t });
        hist(d.id, user.id, 'approve', `xác nhận đã đọc (phiên bản ${cur ? cur.version : 1})${note ? `: ${note}` : ''}`, ip);
      });
      audit.log(req, 'esign.approve', 'esign_doc', d.id, `Xác nhận tài liệu ${d.code}`,
        { signer_id: s.id, user_id: user.id, ip, version: cur ? cur.version : null, sha256: cur ? cur.sha256 : null });
      const result = await advance(req, d.id);
      emitChanged(d.id);
      return { ok: true, status: result.status, warning: result.error || null };
    });
  }

  /** Sau mỗi lượt: kích hoạt lượt kế tiếp hoặc hoàn thành. Gọi bên trong khóa. */
  async function advance(req, docId) {
    const rows = signerRows(docId);
    if (rows.every((r) => r.status === 'signed' || r.status === 'approved')) {
      try {
        await complete(req, get(docId));
        return { status: 'completed' };
      } catch (e) {
        // Lượt ký đã được ghi nhận; bản cuối tạo lại được bằng "Hoàn tất lại" (finalize)
        console.error('[esign] Không tạo được bản cuối:', e);
        audit.log(req, 'esign.complete_failed', 'esign_doc', docId, `Lỗi tạo bản cuối hồ sơ ký: ${e.message}`.slice(0, 500));
        return { status: 'pending', error: `Đã ghi nhận nhưng chưa tạo được bản cuối (${e.message}). Người trình ký dùng “Hoàn tất lại”.` };
      }
    }
    const next = db.tx(() => activateNext(docId));
    if (next.length) notifyTurn(get(docId), next, req.user.id);
    return { status: 'pending' };
  }
  /** Tạo lại bản cuối khi mọi người đã ký xong (gọi bên trong khóa). */
  async function finalize(req, docId) {
    const d = await complete(req, get(docId));
    emitChanged(docId);
    return { ok: true, status: 'completed', sha256: d.final_sha256 };
  }

  function baseUrl(req) {
    const s = String(settings.get('esign.base_url', '') || '').trim().replace(/\/+$/, '');
    if (s) return s;
    if (req && typeof req.get === 'function' && req.get('host')) return `${req.protocol}://${req.get('host')}`;
    return `http://localhost:${config.port}`;
  }
  const verifyUrl = (req, d) => `${baseUrl(req)}/#/esign/verify?code=${encodeURIComponent(d.verify_token)}`;

  /** Hoàn thành: thêm trang xác nhận cuối, lưu bản cuối + mã băm. */
  async function complete(req, d) {
    const user = req.user;
    const cur = fileRow(d.current_file_id);
    const bytes = readBytes(cur);
    const fonts = P.resolveFonts(settings);
    const t = now();
    const creator = db.get('SELECT u.full_name, u.title, p.name AS position_name FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?', d.created_by) || {};
    const rows = db.all(`SELECT s.*, u.full_name, u.title AS user_title FROM esign_signers s JOIN users u ON u.id = s.user_id
                         WHERE s.doc_id = ? ORDER BY s.step, COALESCE(s.acted_at, '9999'), s.id`, d.id);
    const versions = db.all(`SELECT v.*, u.full_name AS user_name, s.role FROM esign_versions v LEFT JOIN users u ON u.id = v.user_id
                             LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version`, d.id);
    let sourceText = null;
    if (d.source_type) {
      const def = entities.get(d.source_type);
      let t2 = null; try { t2 = def && def.title ? def.title(d.source_id) : null; } catch (_) { t2 = null; }
      sourceText = `${SOURCE_TYPES[d.source_type]} #${d.source_id}${t2 ? ` – ${t2}` : ''}`;
    }
    const info = {
      orgParent: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
      orgName: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      code: d.code, title: d.title,
      creator: `${creator.full_name || ''}${creator.title || creator.position_name ? ` – ${creator.title || creator.position_name}` : ''}`,
      createdAt: fmtFull(d.created_at), completedAt: fmtFull(t),
      signOrder: d.sign_order === 'parallel' ? 'Song song (ký đồng thời)' : 'Tuần tự (lần lượt theo thứ tự)',
      pageCount: d.page_count, source: sourceText || 'Ký điện tử (tải lên trực tiếp)',
      signers: rows.map((s) => ({
        name: s.signer_name || s.full_name, title: s.signer_title || s.user_title || '', role: ROLE[s.role],
        time: fmtFull(s.acted_at), ip: s.ip, result: s.role === 'number' && s.status === 'signed' ? 'Đã điền số, ngày ban hành' : SIGNER_STATUS[s.status], note: s.note,
      })),
      versions: versions.map((v) => ({
        label: v.kind === 'original' ? `Phiên bản ${v.version} – bản gốc (trình ký lúc ${fmtFull(v.created_at)})`
          : `Phiên bản ${v.version} – sau khi ${v.user_name} ${v.role === 'initial' ? 'ký nháy' : v.role === 'number' ? 'điền số, ngày ban hành' : 'ký'} lúc ${fmtFull(v.created_at)}`,
        sha256: v.sha256,
      })),
      verifyUrl: verifyUrl(req, d), token: d.verify_token, generatedAt: fmtFull(t),
      disclaimer: disclaimerText(settings), fontWarning: !fonts.unicode,
    };
    const out = await P.appendCertificate(bytes, info, fonts);
    const orig = fileRow(d.original_file_id);
    const version = (versions.length ? versions[versions.length - 1].version : 0) + 1;
    const saved = await saveBytes(user, out, `${baseName(orig.original_name)} (đã ký).pdf`, 'application/pdf', 'esign_doc', d.id);
    try {
      db.tx(() => {
        db.insert('esign_versions', { doc_id: d.id, version, file_id: saved.id, sha256: saved.sha256, kind: 'final', user_id: user.id, created_at: t });
        db.update('esign_docs', d.id, { status: 'completed', current_file_id: saved.id, final_file_id: saved.id, final_sha256: saved.sha256, completed_at: t, updated_at: t });
        hist(d.id, null, 'complete', `hoàn thành ký — tạo bản cuối kèm trang xác nhận (phiên bản ${version}, SHA-256 ${saved.sha256})`, null);
      });
    } catch (e) { discardFile(saved.id); throw e; }
    audit.log(req, 'esign.complete', 'esign_doc', d.id, `Hoàn thành ký điện tử ${d.code}`,
      { version, sha256: saved.sha256, file_id: saved.id, pages: d.page_count + 1 });
    const done = get(d.id);
    notifyDoc(done, [d.created_by, ...watcherIds(d.id), ...rows.map((r) => r.user_id)], 'esign.completed', 'Đã hoàn thành ký', `Mã hồ sơ ${d.code}. Bản cuối có trang xác nhận và mã QR xác minh.`, user.id);
    emit('esign.completed', {
      id: d.id, type: 'esign_doc', title: d.title, actor_id: user.id, code: d.code, source_type: d.source_type, source_id: d.source_id,
      final_file_id: saved.id, final_sha256: saved.sha256, completed_at: t, number_text: done.number_text || null, number_date: done.number_date || null,
    });
    return done;
  }

  // ---------------------------------------------------------------- Từ chối / thu hồi
  async function reject(req, docId, body) {
    const user = req.user;
    return withLock(docId, async () => {
      const d = get(docId);
      if (!d || !canView(user, d)) throw notFound('Không tìm thấy hồ sơ ký');
      if (d.status !== 'pending') throw badRequest(`Hồ sơ ký đang ở trạng thái “${STATUS[d.status]}”`);
      const s = mySigner(d.id, user.id);
      if (!s) throw forbidden('Bạn không có tên trong danh sách người ký của hồ sơ này');
      if (s.status !== 'pending') throw forbidden(s.status === 'waiting' ? 'Chưa đến lượt bạn' : 'Bạn đã thực hiện xong lượt của mình');
      const reason = String((body && body.reason) || '').trim();
      if (!reason) throw badRequest('Vui lòng nhập lý do từ chối');
      if (reason.length > 2000) throw badRequest('Lý do tối đa 2000 ký tự');
      const t = now(); const ip = req.ip || null;
      db.tx(() => {
        db.update('esign_signers', s.id, { status: 'rejected', acted_at: t, ip, note: reason, signer_name: user.full_name, signer_title: user.title || user.position_name || null });
        db.run(`UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')`, d.id);
        db.update('esign_docs', d.id, { status: 'rejected', rejected_at: t, rejected_by: user.id, reject_reason: reason, updated_at: t });
        hist(d.id, user.id, 'reject', `từ chối ${s.role === 'approve' ? 'xác nhận' : 'ký'}: ${reason}`, ip);
      });
      audit.log(req, 'esign.reject', 'esign_doc', d.id, `Từ chối ký ${d.code}`, { reason, ip, signer_id: s.id });
      notifyDoc(d, involved(d.id), 'esign.rejected', `${user.full_name} đã từ chối ký`, reason.slice(0, 300), user.id);
      emitChanged(d.id);
      emit('esign.rejected', { id: d.id, type: 'esign_doc', title: d.title, actor_id: user.id, code: d.code, source_type: d.source_type, source_id: d.source_id });
      return { ok: true };
    });
  }

  async function voidDoc(req, docId, body) {
    const user = req.user;
    return withLock(docId, async () => {
      const d = get(docId);
      if (!d || !canView(user, d)) throw notFound('Không tìm thấy hồ sơ ký');
      // Quản trị được thu hồi hồ sơ của người khác như LỐI THOÁT (có ghi nhật ký esign.void bên dưới); các thao tác
      // quản lý khác (người theo dõi, nhắc ký, thay thế) chỉ người trình ký được làm.
      if (d.created_by !== user.id && !rbac.isAdmin(user)) throw forbidden('Chỉ người trình ký được thu hồi hồ sơ');
      if (d.status !== 'pending') throw badRequest('Chỉ thu hồi được hồ sơ đang chờ ký (chưa hoàn thành)');
      const reason = String((body && body.reason) || '').trim();
      if (!reason) throw badRequest('Vui lòng nhập lý do thu hồi');
      if (reason.length > 2000) throw badRequest('Lý do tối đa 2000 ký tự');
      const t = now(); const ip = req.ip || null;
      db.tx(() => {
        db.run(`UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')`, d.id);
        db.update('esign_docs', d.id, { status: 'voided', voided_at: t, voided_by: user.id, void_reason: reason, updated_at: t });
        hist(d.id, user.id, 'void', `thu hồi, vô hiệu hồ sơ ký: ${reason}`, ip);
      });
      audit.log(req, 'esign.void', 'esign_doc', d.id, `Thu hồi/vô hiệu hồ sơ ký ${d.code}`, { reason, ip });
      notifyDoc(d, involved(d.id), 'esign.voided', `${user.full_name} đã thu hồi hồ sơ ký`, reason.slice(0, 300), user.id);
      emitChanged(d.id);
      emit('esign.voided', { id: d.id, type: 'esign_doc', title: d.title, actor_id: user.id, code: d.code, source_type: d.source_type, source_id: d.source_id });
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------- Xác minh mã băm
  /** Tóm tắt cho màn xác minh. Người giữ mã nhưng KHÔNG được xem hồ sơ chỉ nhận mã hồ sơ và trạng thái — không tiêu đề, người trình, người ký. */
  function docBrief(user, d) {
    const can = canView(user, d);
    const out = { can_view: can, code: d.code, status: d.status, status_label: STATUS[d.status], title: '', id: null, signers: [] };
    if (!can) return out;
    const rows = db.all(`SELECT s.role, s.status, s.acted_at, COALESCE(s.signer_name, u.full_name) AS name, COALESCE(s.signer_title, u.title) AS title
                         FROM esign_signers s JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id);
    return {
      ...out, id: d.id, title: d.title,
      signers: rows.map((r) => ({ name: r.name, title: r.title, role: ROLE[r.role], status: SIGNER_STATUS[r.status], acted_at: r.acted_at })),
      created_at: d.created_at, completed_at: d.completed_at, page_count: d.page_count, final_sha256: d.final_sha256,
      creator_name: nameOf(d.created_by),
    };
  }
  function verifyHash(user, hash, code) {
    const target = code ? db.get('SELECT * FROM esign_docs WHERE verify_token = ? AND deleted_at IS NULL', String(code)) : null;
    if (code && !target) return { valid: false, sha256: hash, level: 'error', message: 'Mã xác minh không tồn tại trong hệ thống.' };
    const v = db.get(`SELECT v.* FROM esign_versions v JOIN esign_docs d ON d.id = v.doc_id
                      WHERE v.sha256 = ? AND d.deleted_at IS NULL ${target ? 'AND v.doc_id = ?' : ''}
                      ORDER BY (v.kind = 'final') DESC, v.id DESC LIMIT 1`, ...(target ? [hash, target.id] : [hash]));
    if (!v) {
      return {
        valid: false, sha256: hash, level: 'error', doc: target ? docBrief(user, target) : null,
        message: target
          ? `KHÔNG HỢP LỆ: tệp không trùng khớp với bản cuối của hồ sơ ${target.code}${target.status !== 'completed' ? ' (hồ sơ chưa hoàn thành ký)' : ''} — tệp đã bị thay đổi hoặc không phải bản đã ký.`
          : 'KHÔNG HỢP LỆ: không có tài liệu nào trong hệ thống có mã băm này — tệp không phải bản ký điện tử của hệ thống hoặc đã bị chỉnh sửa.',
      };
    }
    const d = get(v.doc_id);
    if (d.status === 'voided') {
      const nd = d.replaced_by_id ? get(d.replaced_by_id) : null;
      return { valid: false, sha256: hash, level: 'error', version: v.version, doc: docBrief(user, d),
        message: `KHÔNG CÒN GIÁ TRỊ: tệp trùng khớp với phiên bản ${v.version} của hồ sơ ${d.code} nhưng hồ sơ đã bị vô hiệu${nd ? `, thay thế bởi hồ sơ ${nd.code}` : ''}.` };
    }
    if (v.kind === 'final') {
      return { valid: true, sha256: hash, level: 'success', version: v.version, doc: docBrief(user, d),
        message: `HỢP LỆ: tệp trùng khớp hoàn toàn với bản cuối đã ký của hồ sơ ${d.code} (hoàn thành lúc ${fmtFull(d.completed_at)}).` };
    }
    return { valid: false, sha256: hash, level: 'warning', version: v.version, doc: docBrief(user, d),
      message: `Tệp trùng khớp với phiên bản ${v.version} (${v.kind === 'original' ? 'bản gốc chưa ký' : 'bản trung gian'}) của hồ sơ ${d.code} — CHƯA phải bản cuối đã hoàn thành ký.` };
  }

  // ---------------------------------------------------------------- Văn thư điền số, ngày ban hành (sau khi lãnh đạo ký)
  /**
   * body: { password, issued_date, reservation_id?, number_label?: bool (in kèm "Số:"), date_place?: bool (in kèm địa danh),
   *         kind?: 'out'|'internal', type_code?, dept_id?, book_id? (khi xin số mới theo sổ), manual_number? }
   * Nguồn số: (1) văn bản đi nguồn (doc_outgoing) → cấp số của Văn bản; (2) số đã giữ (reservation_id);
   * (3) xin số mới theo sổ ngay (docsService.reserveNumber, cấp ngay vì người làm là văn thư); (4) chỉ khi không có module Văn bản: nhập tay.
   */
  async function numberStep(req, docId, body = {}) {
    const user = req.user;
    return withLock(docId, async () => {
      const d = get(docId);
      if (!d || !canView(user, d)) throw notFound('Không tìm thấy hồ sơ ký');
      if (d.status !== 'pending') throw badRequest(`Hồ sơ ký đang ở trạng thái “${STATUS[d.status]}”`);
      const s = mySigner(d.id, user.id);
      if (!s || s.role !== 'number') throw forbidden('Bạn không được giao bước cấp số, ngày ban hành của hồ sơ này');
      if (s.status === 'waiting') throw forbidden('Chưa đến lượt — lãnh đạo chưa ký xong');
      if (s.status !== 'pending') throw badRequest(`Bạn đã thực hiện (${SIGNER_STATUS[s.status]})`);
      const issuedDate = String(body.issued_date || now().slice(0, 10)).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedDate)) throw badRequest('Ngày ban hành không hợp lệ');
      if (issuedDate > now().slice(0, 10)) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
      checkPassword(req, body.password, d.id);
      const docs = ctx.docsService;
      let symbol = null; let numberSource = null; let resId = null;
      if (d.source_type === 'doc_outgoing' && docs && docs.numberOutgoing) {
        const r0 = docs.numberOutgoing(user, d.source_id, issuedDate);
        symbol = r0.symbol; numberSource = `cấp số văn bản đi #${d.source_id}`;
      } else if (body.reservation_id && docs && docs.getReservation) {
        const x = docs.getReservation(toInt(body.reservation_id));
        if (!x) throw badRequest('Số đã giữ không tồn tại');
        if (x.status !== 'approved') throw badRequest('Số đã giữ chưa được duyệt cấp hoặc đã dùng');
        if (Number(issuedDate.slice(0, 4)) !== x.year) throw badRequest(`Số ${x.symbol} được giữ cho năm ${x.year}`);
        symbol = x.symbol; resId = x.id; numberSource = `số đã giữ #${x.id}`;
      } else if (body.type_code && docs && docs.reserveNumber) {
        const x = docs.reserveNumber(user, {
          kind: body.kind === 'internal' ? 'internal' : 'out', type_code: body.type_code, dept_id: body.dept_id, book_id: body.book_id,
          summary: d.title, expected_date: issuedDate, immediate: true, source_module: 'esign', source_type: 'esign_doc', source_id: d.id,
        });
        if (x.status !== 'approved') throw forbidden('Bạn không có quyền cấp số theo sổ đã chọn');
        symbol = x.symbol; resId = x.id; numberSource = `cấp số mới theo sổ (#${x.id})`;
      } else if (!docs && body.manual_number) {
        symbol = String(body.manual_number).trim().slice(0, 80); numberSource = 'nhập tay';
      } else {
        throw badRequest('Chọn số đã giữ hoặc loại văn bản, đơn vị soạn thảo để cấp số theo sổ');
      }
      const place = diaDanh(settings, settings.get('docs.place_name', '') || settings.get('esign.place_name', ''));
      const numberText = body.number_label === false ? symbol : `Số: ${symbol}`;
      const dateText = body.date_place === false ? ngayThangNam(issuedDate) : `${place}, ${ngayThangNam(issuedDate)}`;
      let placements = [];
      try { placements = JSON.parse(s.placements || '[]'); } catch (_) { placements = []; }
      if (!placements.length) placements = numberAutoPlacements();
      const items = [{ placement: placements[0], text: numberText }];
      if (placements[1]) items.push({ placement: placements[1], text: dateText, italic: true, align: 'center' });
      const cur = fileRow(d.current_file_id);
      const bytes = readBytes(cur);
      const lastVer = db.get('SELECT * FROM esign_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1', d.id);
      if (lastVer && P.sha256(bytes) !== lastVer.sha256) throw conflict('Tệp phiên bản hiện tại không khớp mã băm đã lưu — không thể điền số.');
      const fonts = P.resolveFonts(settings);
      let out;
      try { out = await P.stampText(bytes, items, fonts); } catch (e) { throw badRequest(`Không điền được số vào PDF: ${e.message}`); }
      const t = now();
      const version = (lastVer ? lastVer.version : 0) + 1;
      const orig = fileRow(d.original_file_id);
      const saved = await saveBytes(user, out, `${baseName(orig.original_name)} (v${version}).pdf`, 'application/pdf', 'esign_doc', d.id);
      const ip = req.ip || null;
      try {
        db.tx(() => {
          const vid = db.insert('esign_versions', { doc_id: d.id, version, file_id: saved.id, sha256: saved.sha256, kind: 'signed', signer_id: s.id, user_id: user.id, created_at: t });
          db.update('esign_signers', s.id, {
            status: 'signed', acted_at: t, ip, user_agent: String(req.headers && req.headers['user-agent'] || '').slice(0, 300), version_id: vid,
            signer_name: user.full_name, signer_title: user.title || user.position_name || null, note: `${numberText}; ${dateText}`,
            work_minutes: s.activated_at ? sla().between(s.activated_at, t) : null,
          });
          db.update('esign_docs', d.id, { current_file_id: saved.id, number_text: symbol, number_date: issuedDate, reservation_id: resId, updated_at: t });
          hist(d.id, user.id, 'number', `điền số ${symbol}, ${ngayThangNam(issuedDate)} (${numberSource}; phiên bản ${version}, SHA-256 ${saved.sha256.slice(0, 16)}…)`, ip);
        });
      } catch (e) { discardFile(saved.id); throw e; }
      if (resId && docs && docs.markReservationUsed) { try { docs.markReservationUsed(resId, { source_type: 'esign_doc', source_id: d.id }); } catch (_) { /* đã dùng */ } }
      audit.log(req, 'esign.number', 'esign_doc', d.id, `Điền số ${symbol} ngày ${issuedDate} vào hồ sơ ký ${d.code}`.slice(0, 500), { version, sha256: saved.sha256, source: numberSource });
      const result = await advance(req, d.id);
      emitChanged(d.id);
      return { ok: true, symbol, issued_date: issuedDate, version, status: result.status, warning: [fonts.warning, result.error].filter(Boolean).join(' ') || null };
    });
  }

  // ---------------------------------------------------------------- Ký hàng loạt (nhập mật khẩu một lần)
  async function batchSign(req, ids, body = {}) {
    const list = uniqInts(ids);
    if (!list.length) throw badRequest('Chọn ít nhất một hồ sơ để ký');
    if (list.length > 30) throw badRequest('Ký hàng loạt tối đa 30 hồ sơ mỗi lần');
    checkPassword(req, body.password, null);
    const results = [];
    for (const id of list) {
      const d = get(id);
      if (!d || !canView(req.user, d)) { results.push({ id, ok: false, error: 'Không tìm thấy hồ sơ ký' }); continue; }
      try {
        const r0 = await sign(req, id, { signature_id: body.signature_id, note: body.note }, { verified: true });
        results.push({ id, code: d.code, title: d.title, ok: true, status: r0.status, version: r0.version, warning: r0.warning });
      } catch (e) { results.push({ id, code: d.code, title: d.title, ok: false, error: e.message }); }
    }
    audit.log(req, 'esign.batch_sign', 'esign_doc', null, `Ký hàng loạt ${results.filter((x) => x.ok).length}/${list.length} hồ sơ`, { ids: list, ok: results.filter((x) => x.ok).map((x) => x.id) });
    return { ok: true, total: list.length, signed: results.filter((x) => x.ok).length, results };
  }

  // ---------------------------------------------------------------- SLA: nhắc sắp hết hạn, báo quá hạn
  function slaCheck() {
    const n = now();
    const before = Math.max(0, Number(settings.get('esign.sla_remind_hours', 4)) || 0) * 60;
    const S = sla();
    const rows = db.all(`SELECT s.*, d.code, d.title, d.created_by FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id
                         WHERE s.status = 'pending' AND d.status = 'pending' AND d.deleted_at IS NULL AND s.sla_due_at IS NOT NULL`);
    let reminded = 0; let overdue = 0;
    for (const r of rows) {
      const d = get(r.doc_id);
      if (r.sla_due_at <= n) {
        if (r.sla_overdue_at) continue;
        notifyDoc(d, [r.user_id], 'esign.sla_overdue', 'Quá thời hạn ký', `Thời hạn lượt của bạn: ${fmtStamp(r.sla_due_at)} (${slaHoursOf(d)} giờ làm việc). Đề nghị ký/xác nhận hoặc từ chối.`, null);
        notifyDoc(d, [r.created_by], 'esign.sla_overdue', `${nameOf(r.user_id)} quá thời hạn ký`, `Thời hạn: ${fmtStamp(r.sla_due_at)}`, null);
        db.run('UPDATE esign_signers SET sla_overdue_at = ? WHERE id = ?', n, r.id);
        hist(r.doc_id, null, 'sla_overdue', `${nameOf(r.user_id)} quá thời hạn ký (${fmtStamp(r.sla_due_at)})`, null);
        overdue++;
      } else if (!r.sla_reminded_at && before > 0 && S.between(n, r.sla_due_at) <= before) {
        notifyDoc(d, [r.user_id], 'esign.sla_remind', 'Sắp hết thời hạn ký', `Hạn lượt của bạn: ${fmtStamp(r.sla_due_at)}`, null);
        db.run('UPDATE esign_signers SET sla_reminded_at = ? WHERE id = ?', n, r.id);
        reminded++;
      }
    }
    return { reminded, overdue };
  }

  // ---------------------------------------------------------------- Báo cáo ký
  function report({ from, to }) {
    const n = now();
    const a = `${from} 00:00:00`; const b = `${to} 23:59:59`;
    const acts = db.all(`SELECT s.*, u.full_name, dp.name AS dept_name FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id AND d.deleted_at IS NULL
                         JOIN users u ON u.id = s.user_id LEFT JOIN departments dp ON dp.id = u.department_id
                         WHERE s.acted_at BETWEEN ? AND ? AND s.status IN ('signed','approved','rejected')`, a, b);
    const pend = db.all(`SELECT s.*, u.full_name, dp.name AS dept_name FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id AND d.deleted_at IS NULL AND d.status = 'pending'
                         JOIN users u ON u.id = s.user_id LEFT JOIN departments dp ON dp.id = u.department_id WHERE s.status = 'pending'`);
    const S = sla();
    const by = new Map();
    const row = (x) => {
      if (!by.has(x.user_id)) by.set(x.user_id, { user_id: x.user_id, name: x.full_name, dept: x.dept_name || '', signed: 0, initial: 0, approved: 0, numbered: 0, rejected: 0, total: 0, minutes: 0, timed: 0, late: 0, pending: 0, pending_overdue: 0 });
      return by.get(x.user_id);
    };
    for (const x of acts) {
      const r0 = row(x);
      r0.total++;
      if (x.status === 'rejected') r0.rejected++;
      else if (x.role === 'approve') r0.approved++;
      else if (x.role === 'number') r0.numbered++;
      else if (x.role === 'initial') r0.initial++;
      else r0.signed++;
      const mins = x.work_minutes !== null && x.work_minutes !== undefined ? x.work_minutes : (x.activated_at ? S.between(x.activated_at, x.acted_at) : null);
      if (mins !== null) { r0.minutes += mins; r0.timed++; }
      if (x.sla_due_at && x.acted_at > x.sla_due_at) r0.late++;
    }
    for (const x of pend) { const r0 = row(x); r0.pending++; if (x.sla_due_at && x.sla_due_at < n) r0.pending_overdue++; }
    const people = [...by.values()].map((r0) => ({ ...r0, avg_hours: r0.timed ? Math.round((r0.minutes / r0.timed / 60) * 10) / 10 : null }))
      .sort((x, y) => y.total - x.total || y.pending - x.pending || String(x.name).localeCompare(String(y.name), 'vi'));
    const docs = db.all(`SELECT status, COUNT(*) AS n FROM esign_docs WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ? GROUP BY status`, a, b);
    const done = db.all(`SELECT created_at, completed_at FROM esign_docs WHERE deleted_at IS NULL AND status = 'completed' AND completed_at BETWEEN ? AND ?`, a, b);
    const avgDoc = done.length ? Math.round((done.reduce((sum, x) => sum + S.between(x.created_at, x.completed_at), 0) / done.length / 60) * 10) / 10 : null;
    const overdueList = pend.filter((x) => x.sla_due_at && x.sla_due_at < n).map((x) => {
      const d = get(x.doc_id);
      return { doc_id: x.doc_id, code: d ? d.code : '', title: d ? d.title : '', user_id: x.user_id, name: x.full_name, role: x.role, activated_at: x.activated_at, sla_due_at: x.sla_due_at, late_hours: Math.round((S.between(x.sla_due_at, n) / 60) * 10) / 10 };
    }).sort((x, y) => (x.sla_due_at < y.sla_due_at ? -1 : 1));
    return {
      from, to, sla_hours: slaHoursDefault(), work_hours: settings.get('esign.work_hours', DEFAULT_WORK),
      docs: Object.fromEntries(Object.keys(STATUS).map((k) => [k, (docs.find((x) => x.status === k) || {}).n || 0])),
      docs_total: docs.reduce((sum, x) => sum + x.n, 0), avg_doc_hours: avgDoc, completed: done.length,
      actions: acts.length, pending: pend.length, pending_overdue: overdueList.length,
      avg_action_hours: (() => { const tm = people.reduce((s0, x) => s0 + x.minutes, 0); const c = people.reduce((s0, x) => s0 + x.timed, 0); return c ? Math.round((tm / c / 60) * 10) / 10 : null; })(),
      people, overdue: overdueList,
    };
  }

  // ---------------------------------------------------------------- Biên bản ký
  const durText = (mins) => (mins === null || mins === undefined ? '' : mins < 60 ? `${mins} phút làm việc` : `${Math.round((mins / 60) * 10) / 10} giờ làm việc`);
  function recordInfo(req, d) {
    const rows = db.all(`SELECT s.*, u.full_name, u.title AS user_title FROM esign_signers s JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id);
    const versions = db.all(`SELECT v.*, u.full_name AS user_name, s.role FROM esign_versions v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version`, d.id);
    const events = db.all(`SELECT h.*, u.full_name AS user_name FROM esign_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.doc_id = ? ORDER BY h.id`, d.id);
    const creator = db.get('SELECT u.full_name, u.title FROM users u WHERE u.id = ?', d.created_by) || {};
    const S = sla();
    let sourceText = null;
    if (d.source_type) {
      const def = entities.get(d.source_type);
      let t2 = null; try { t2 = def && def.title && entities.canView(req.user, d.source_type, d.source_id) ? def.title(d.source_id) : null; } catch (_) { t2 = null; }
      sourceText = `${SOURCE_TYPES[d.source_type] || d.source_type} #${d.source_id}${t2 ? ` – ${t2}` : ''}`;
    }
    const rep0 = d.replaces_id ? get(d.replaces_id) : null; const repBy = d.replaced_by_id ? get(d.replaced_by_id) : null;
    // Hồ sơ liên kết mà người xem không được xem: chỉ ghi mã, không ghi tiêu đề
    const linkText = (x) => (x ? (canView(req.user, x) ? `${x.code} – ${x.title}` : x.code) : null);
    return {
      orgParent: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'), orgName: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      code: d.code, title: d.title, status: STATUS[d.status], status_code: d.status,
      creator: `${creator.full_name || ''}${creator.title ? ` – ${creator.title}` : ''}`, createdAt: fmtFull(d.created_at), completedAt: fmtFull(d.completed_at),
      signOrder: d.sign_order === 'parallel' ? 'Song song' : 'Tuần tự', source: sourceText || 'Ký điện tử (tải lên trực tiếp)',
      replaces: linkText(rep0), replacedBy: linkText(repBy),
      provider: (providers.get(d.provider || 'internal') || {}).name || d.provider,
      number_text: d.number_text || null, number_date: d.number_date || null, sla_hours: slaHoursOf(d),
      verifyUrl: verifyUrl(req, d),
      steps: rows.map((s) => {
        const mins = s.work_minutes !== null && s.work_minutes !== undefined ? s.work_minutes : (s.activated_at && s.acted_at ? S.between(s.activated_at, s.acted_at) : null);
        return {
          name: s.signer_name || s.full_name, title: s.signer_title || s.user_title || '', role: ROLE[s.role] || s.role, activated: fmtFull(s.activated_at), acted: fmtFull(s.acted_at),
          duration: s.acted_at ? durText(mins) : '', ip: s.ip, result: s.role === 'number' && s.status === 'signed' ? 'Đã điền số, ngày ban hành' : SIGNER_STATUS[s.status],
          note: s.note, sla_due: fmtFull(s.sla_due_at), late: !!(s.sla_due_at && ((s.acted_at && s.acted_at > s.sla_due_at) || (!s.acted_at && s.status === 'pending' && s.sla_due_at < now()))),
        };
      }),
      versions: versions.map((v) => ({
        label: v.kind === 'original' ? `Phiên bản ${v.version} – bản gốc (${fmtFull(v.created_at)})` : v.kind === 'final' ? `Phiên bản ${v.version} – bản cuối có trang xác nhận (${fmtFull(v.created_at)})`
          : `Phiên bản ${v.version} – sau khi ${v.user_name} ${v.role === 'initial' ? 'ký nháy' : v.role === 'number' ? 'điền số, ngày ban hành' : 'ký'} (${fmtFull(v.created_at)})`,
        sha256: v.sha256,
      })),
      events: events.map((h) => ({ time: fmtFull(h.created_at), user: h.user_name || '', text: h.text, ip: h.ip })),
      generatedAt: fmtFull(now()), generatedBy: req.user ? req.user.full_name : '', disclaimer: disclaimerText(settings),
    };
  }

  // ---------------------------------------------------------------- Bàn giao (người ký đang chờ, chỉ khi CHƯA ký)
  function handover({ from, to, dryRun, actorId }) {
    const toUser = db.get(`SELECT id, full_name FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, to);
    if (!toUser) throw badRequest('Người nhận bàn giao không hợp lệ');
    const rows = db.all(`SELECT s.*, d.code, d.title FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id
                         WHERE s.user_id = ? AND s.status IN ('waiting','pending') AND d.status = 'pending' AND d.deleted_at IS NULL`, from);
    const movable = rows.filter((r) => !db.get('SELECT 1 FROM esign_signers WHERE doc_id = ? AND user_id = ?', r.doc_id, to) && (r.role !== 'number' || canNumberUser(to)));
    const label = `Ký điện tử: ${movable.length} lượt ký/xác nhận đang chờ${rows.length > movable.length ? ` (${rows.length - movable.length} lượt không chuyển được vì người nhận đã có tên trong hồ sơ hoặc không phải văn thư)` : ''}`;
    if (dryRun || !movable.length) return { label, count: movable.length };
    const t = now(); const fromName = nameOf(from);
    db.tx(() => {
      for (const r of movable) {
        const upd = { user_id: to, delegated_from: from };
        if (r.status === 'pending') Object.assign(upd, { activated_at: t, sla_due_at: slaDue(get(r.doc_id), t), sla_reminded_at: null, sla_overdue_at: null });
        db.update('esign_signers', r.id, upd);
        hist(r.doc_id, actorId || null, 'handover', `bàn giao lượt ${ROLE[r.role].toLowerCase()} từ ${fromName} sang ${toUser.full_name}`, null);
      }
    });
    const pendingNow = movable.filter((r) => r.status === 'pending');
    for (const r of pendingNow) { const d = get(r.doc_id); notifyTurn(d, [{ ...r, user_id: to }], actorId || null); }
    for (const r of movable) emitChanged(r.doc_id);
    return { label, count: movable.length };
  }

  // ---------------------------------------------------------------- Dịch vụ cho module khác
  /** Trạng thái hồ sơ ký (module Đề xuất – Quy trình đọc để cập nhật luồng của mình). */
  function getStatus(id) {
    const d = get(toInt(id));
    if (!d) return null;
    const rows = db.all(`SELECT s.*, u.full_name FROM esign_signers s JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id);
    return {
      id: d.id, code: d.code, title: d.title, status: d.status, status_label: STATUS[d.status], sign_order: d.sign_order, provider: d.provider || 'internal',
      source_type: d.source_type, source_id: d.source_id, created_by: d.created_by, created_at: d.created_at, due_date: d.due_date,
      completed_at: d.completed_at, rejected_at: d.rejected_at, reject_reason: d.reject_reason, voided_at: d.voided_at, void_reason: d.void_reason,
      current_file_id: d.current_file_id, final_file_id: d.final_file_id, final_sha256: d.final_sha256,
      replaces_id: d.replaces_id || null, replaced_by_id: d.replaced_by_id || null, number_text: d.number_text || null, number_date: d.number_date || null,
      signers: rows.map((s) => ({ user_id: s.user_id, name: s.signer_name || s.full_name, role: s.role, role_label: ROLE[s.role], step: s.step, status: s.status, status_label: SIGNER_STATUS[s.status], acted_at: s.acted_at, sla_due_at: s.sla_due_at })),
      waiting_for: rows.filter((s) => s.status === 'pending').map((s) => s.user_id),
      link: `/esign/${d.id}`,
    };
  }
  const listBySource = (type, id) => db.all('SELECT id FROM esign_docs WHERE source_type = ? AND source_id = ? AND deleted_at IS NULL ORDER BY id', String(type), toInt(id)).map((r) => getStatus(r.id));
  /** Đăng ký thêm loại nguồn trình ký (thực thể đã đăng ký ở module khác), VD registerSourceType('proposal', 'Đề xuất', 'request'). */
  function registerSourceType(type, label, group = null) {
    const t = String(type || '').trim();
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(t)) throw new Error('Loại nguồn không hợp lệ');
    SOURCE_TYPES[t] = String(label || t);
    if (group && GROUP_TYPES[group] && !GROUP_TYPES[group].includes(t)) GROUP_TYPES[group].push(t);
  }

  return {
    PERM, STATUS, ROLE, SIGNER_STATUS, SOURCE_TYPES, SOURCE_GROUP, GROUP_TYPES, groupOf,
    get, signerRows, mySigner, watcherIds, canView, visibleWhere, involved, hist, nameOf, docLabel, notifyDoc, emitChanged,
    fileRow, readBytes, saveBytes, discardFile, checkPassword, pickSignature,
    create, sign, approve, reject, voidDoc, finalize, verifyHash, docBrief, verifyUrl, normDue, withLock,
    disclaimer: () => disclaimerText(settings), fmtStamp, fmtFull, uniqInts,
    // Đợt 3
    numberStep, batchSign, slaCheck, report, recordInfo, handover, getStatus, listBySource, registerSourceType,
    registerProvider, providerList, globalAppearance, personalAppearance, effectiveAppearance, normAppearance, signText, fmtBy,
    slaHoursDefault, slaHoursOf, canNumberUser, numberAutoPlacements, ngayThangNam,
    APPEARANCE_DEFAULT, DATE_FORMATS,
  };
}

module.exports = { makeService, PERM, STATUS, ROLE, SIGNER_STATUS, SOURCE_TYPES, SOURCE_GROUP, GROUP_TYPES, APPEARANCE_DEFAULT, DATE_FORMATS };
