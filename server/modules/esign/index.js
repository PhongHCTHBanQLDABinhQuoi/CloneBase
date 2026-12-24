'use strict';
/**
 * Module KÝ ĐIỆN TỬ NỘI BỘ (tương đương Base Sign):
 *  - Chữ ký của tôi: vẽ / tải ảnh PNG, nhiều mẫu (chữ ký, ký nháy), chọn mặc định — ảnh lưu như tệp riêng tư.
 *  - Trình ký: PDF tải lên hoặc tệp PDF đính kèm ở đề xuất / phiếu quy trình / văn bản (kiểm quyền xem),
 *    người ký tuần tự hoặc song song, vai trò Ký / Ký nháy / Xác nhận, vị trí chữ ký trên trang, người theo dõi, hạn ký.
 *  - Ký: xác thực lại bằng mật khẩu đăng nhập → đóng ảnh chữ ký + "Đã ký: Họ tên – Chức danh – HH:MM dd/mm/yyyy"
 *    → phiên bản PDF mới (SHA-256), từ chối (bắt buộc lý do), xác nhận, thu hồi/vô hiệu.
 *  - Hoàn thành: trang xác nhận cuối (người ký, thời điểm, IP, mã băm, QR) → bản cuối; Xác minh tệp theo SHA-256.
 * LƯU Ý PHÁP LÝ: chữ ký điện tử NỘI BỘ, KHÔNG thay thế chữ ký số CA (MISA eSign) cho văn bản phát hành ra ngoài.
 * Tích hợp: ctx.esignService.createFromFile(user, { fileId, title, signers, source_type, source_id, ... }).
 * Đợt 3: hồ sơ ký thay thế (vô hiệu hồ sơ cũ); bước "Cấp số, ngày ban hành" của văn thư sau khi lãnh đạo ký (liên kết cấp số
 * của module Văn bản); mẫu hiển thị chữ ký (toàn hệ thống + cá nhân); ký hàng loạt; SLA ký theo giờ làm việc, nhắc, báo cáo;
 * biên bản ký (PDF, HTML in); sự kiện esign.completed; bàn giao người ký đang chờ; chỗ cắm nhà cung cấp chữ ký số (chưa cấu hình).
 */
const express = require('express');
const { ah, badRequest, forbidden, notFound, toInt, paging, now, today, sendCsv } = require('../../core/http');
const { makeService, PERM, STATUS, ROLE, SIGNER_STATUS, SOURCE_TYPES, SOURCE_GROUP, GROUP_TYPES, DATE_FORMATS } = require('./service');
const { DEFAULT_WORK, parseWork } = require('./sla');
const P = require('./pdf');

const MIGRATION_001 = `
CREATE TABLE IF NOT EXISTS esign_signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'signature',   -- signature | initial (ký nháy/ký tắt)
  name TEXT, file_id INTEGER, width INTEGER, height INTEGER,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_sig_user ON esign_signatures(user_id);

CREATE TABLE IF NOT EXISTS esign_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT,
  sign_order TEXT NOT NULL DEFAULT 'sequential',                       -- sequential | parallel
  status TEXT NOT NULL DEFAULT 'pending',                              -- pending | completed | rejected | voided
  original_file_id INTEGER NOT NULL, current_file_id INTEGER NOT NULL, final_file_id INTEGER,
  original_sha256 TEXT, final_sha256 TEXT, page_count INTEGER,
  source_type TEXT, source_id INTEGER, source_file_id INTEGER,
  due_date TEXT, verify_token TEXT NOT NULL UNIQUE,
  completed_at TEXT, rejected_at TEXT, rejected_by INTEGER, reject_reason TEXT,
  voided_at TEXT, voided_by INTEGER, void_reason TEXT,
  reminded_at TEXT, overdue_notified_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_docs_status ON esign_docs(status);
CREATE INDEX IF NOT EXISTS idx_esign_docs_creator ON esign_docs(created_by);
CREATE INDEX IF NOT EXISTS idx_esign_docs_source ON esign_docs(source_type, source_id);

CREATE TABLE IF NOT EXISTS esign_signers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), user_id INTEGER NOT NULL,
  step INTEGER NOT NULL DEFAULT 1, role TEXT NOT NULL DEFAULT 'sign',  -- sign | initial | approve
  status TEXT NOT NULL DEFAULT 'waiting',                              -- waiting | pending | signed | approved | rejected | skipped
  placements TEXT, auto_placed INTEGER NOT NULL DEFAULT 0,             -- JSON [{page,x,y,w,h}] tọa độ tương đối 0..1
  activated_at TEXT, acted_at TEXT, note TEXT, ip TEXT, user_agent TEXT,
  signature_id INTEGER, version_id INTEGER, signer_name TEXT, signer_title TEXT, reminded_at TEXT,
  UNIQUE (doc_id, user_id));
CREATE INDEX IF NOT EXISTS idx_esign_signers_user ON esign_signers(user_id, status);

CREATE TABLE IF NOT EXISTS esign_watchers (
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), user_id INTEGER NOT NULL, PRIMARY KEY (doc_id, user_id));
CREATE INDEX IF NOT EXISTS idx_esign_watchers_user ON esign_watchers(user_id);

CREATE TABLE IF NOT EXISTS esign_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), version INTEGER NOT NULL,
  file_id INTEGER NOT NULL, sha256 TEXT NOT NULL,
  kind TEXT NOT NULL,                                                  -- original | signed | final
  signer_id INTEGER, user_id INTEGER, created_at TEXT,
  UNIQUE (doc_id, version));
CREATE INDEX IF NOT EXISTS idx_esign_versions_sha ON esign_versions(sha256);

CREATE TABLE IF NOT EXISTS esign_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, ip TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_hist ON esign_history(doc_id);
`;

module.exports = {
  id: 'esign',
  name: 'Ký điện tử',
  icon: 'edit',
  order: 27,
  nav: [{ path: '/esign', label: 'Ký điện tử', icon: 'edit', order: 27, perm: PERM.use }],
  permissions: [
    { code: PERM.use, name: 'Sử dụng ký điện tử nội bộ (trình ký, ký, chữ ký của tôi)' },
    { code: PERM.viewAll, name: 'Xem toàn bộ hồ sơ ký điện tử' },
  ],
  roleDefaults: {
    director: [PERM.use, PERM.viewAll], manager: [PERM.use], hr: [PERM.use], clerk: [PERM.use], staff: [PERM.use],
  },
  migrations: [{ id: '001_init', sql: MIGRATION_001 }, {
    // Đợt 3: thay thế hồ sơ, nhà cung cấp chữ ký, SLA theo lượt, cấp số trong luồng ký, mẫu hiển thị chữ ký cá nhân, bàn giao
    id: '002_dot3',
    sql: `
ALTER TABLE esign_docs ADD COLUMN replaces_id INTEGER;
ALTER TABLE esign_docs ADD COLUMN replaced_by_id INTEGER;
ALTER TABLE esign_docs ADD COLUMN provider TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE esign_docs ADD COLUMN sla_hours REAL;
ALTER TABLE esign_docs ADD COLUMN number_text TEXT;
ALTER TABLE esign_docs ADD COLUMN number_date TEXT;
ALTER TABLE esign_docs ADD COLUMN reservation_id INTEGER;
ALTER TABLE esign_signers ADD COLUMN sla_due_at TEXT;
ALTER TABLE esign_signers ADD COLUMN sla_reminded_at TEXT;
ALTER TABLE esign_signers ADD COLUMN sla_overdue_at TEXT;
ALTER TABLE esign_signers ADD COLUMN work_minutes INTEGER;
ALTER TABLE esign_signers ADD COLUMN delegated_from INTEGER;
CREATE INDEX IF NOT EXISTS idx_esign_signers_sla ON esign_signers(status, sla_due_at);
CREATE INDEX IF NOT EXISTS idx_esign_docs_replaces ON esign_docs(replaces_id);
CREATE TABLE IF NOT EXISTS esign_user_prefs (user_id INTEGER PRIMARY KEY, appearance TEXT, updated_at TEXT);
`,
  }],

  init(ctx) {
    const { db, entities, scheduler, calendar } = ctx;
    const svc = makeService(ctx);
    ctx.esignService = {
      ...svc,
      /**
       * Tạo hồ sơ trình ký từ một tệp PDF (dùng cho module khác). Trả về Promise<id>.
       * signers: [userId] hoặc [{ user_id, role: 'sign'|'initial'|'approve', placements:[{page,x,y,w,h}] }]
       */
      createFromFile(user, { fileId, file_id, title, signers, source_type, source_id, sourceType, sourceId, watchers, due_date, sign_order, description, sla_hours, replaces_id, provider } = {}, req = null) {
        return svc.create(req && req.user ? req : { user, ip: req && req.ip ? req.ip : null, headers: {} }, {
          file_id: fileId || file_id, title, signers, watchers, due_date, sign_order, description,
          source_type: source_type || sourceType, source_id: source_id || sourceId, sla_hours, replaces_id, provider,
        });
      },
      /** Thu hồi hồ sơ ký do module mình tạo (người gọi tự kiểm quyền): cancel(user, id, reason) → Promise<{ok}>. */
      cancel(user, id, reason, req = null) {
        const d = svc.get(id);
        if (!d) return Promise.reject(new Error('Không tìm thấy hồ sơ ký'));
        return svc.voidDoc(req && req.user ? req : { user: { ...user, perms: user.perms || new Set() }, ip: null, headers: {} }, d.id, { reason });
      },
    };

    // canView cũng quyết định quyền mở TỆP của hồ sơ (core/files.js) và tìm kiếm/bình luận. Hồ sơ có nguồn là văn bản
    // MẬT: `esign.view_all` (kể cả `*`) không áp dụng — chỉ người trình, người ký được giao, người theo dõi (svc.canView).
    entities.register('esign_doc', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canView(user, svc.get(id)),
      canAttach: () => false,               // tệp phiên bản do hệ thống tạo, không tải lên trực tiếp
      canDeleteFile: () => false,           // giữ nguyên lịch sử phiên bản
      title: (id) => { const d = svc.get(id); return d ? svc.docLabel(d) : 'Hồ sơ ký điện tử'; },
      link: (id) => `/esign/${id}`,
      watchers: (id) => svc.involved(id),
    });
    // Ảnh chữ ký: tệp riêng tư — chỉ chủ sở hữu xem được (kể cả quản trị cũng không xem qua API tệp)
    entities.register('esign_signature', {
      canView: (user, id) => !!db.get('SELECT 1 FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL', id, user.id),
      canComment: () => false,
      canAttach: () => false,
      canDeleteFile: () => false,
      title: () => 'Chữ ký',
      link: () => '/esign/signatures',
      watchers: () => [],
    });

    // Nhắc sắp đến hạn ký (trong 24 giờ) — 30 phút/lần, mỗi hồ sơ một lần
    scheduler.every('esign.due_soon', 30 * 60 * 1000, () => {
      const limit = now(new Date(Date.now() + 24 * 3600 * 1000));
      const rows = db.all(`SELECT * FROM esign_docs WHERE deleted_at IS NULL AND status = 'pending' AND due_date IS NOT NULL
                           AND due_date > ? AND due_date <= ? AND reminded_at IS NULL`, now(), limit);
      for (const d of rows) {
        const ids = db.all(`SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'`, d.id).map((r) => r.user_id);
        svc.notifyDoc(d, ids, 'esign.due_soon', 'Sắp đến hạn ký', `Hạn ký: ${svc.fmtStamp(d.due_date)} — mã hồ sơ ${d.code}`, null);
        db.run('UPDATE esign_docs SET reminded_at = ? WHERE id = ?', now(), d.id);
      }
    });
    // SLA từng lượt ký (giờ làm việc): nhắc trước hạn, báo quá hạn — 30 phút/lần
    scheduler.every('esign.sla', 30 * 60 * 1000, () => { try { svc.slaCheck(); } catch (e) { console.error('[esign] sla', e.message); } });
    // Quá hạn ký — 08:00 mỗi ngày làm việc: nhắc người đang đến lượt + người trình ký
    scheduler.daily('esign.overdue', '08:00', () => {
      if (!calendar.isWorkingDay(today())) return;
      const rows = db.all(`SELECT * FROM esign_docs WHERE deleted_at IS NULL AND status = 'pending' AND due_date IS NOT NULL AND due_date < ?`, now());
      for (const d of rows) {
        const ids = db.all(`SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'`, d.id).map((r) => r.user_id);
        svc.notifyDoc(d, [...ids, d.created_by], 'esign.overdue', 'Quá hạn ký', `Hạn ký ${svc.fmtStamp(d.due_date)} — đề nghị khẩn trương ký/xác nhận hoặc từ chối`, null);
        db.run('UPDATE esign_docs SET overdue_notified_at = ? WHERE id = ?', now(), d.id);
      }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  /** Bàn giao: chuyển lượt ký / xác nhận ĐANG CHỜ (chưa ký) của người nghỉ, điều chuyển sang người nhận. */
  handover: async (ctx, { from, to, dryRun, actor } = {}) => ctx.esignService.handover({
    from: Number(from), to: Number(to), dryRun: !!dryRun, actorId: actor && actor.id ? actor.id : (Number(actor) || null),
  }),

  summary(ctx, user) {
    if (!ctx.rbac.can(user, PERM.use)) return null;
    const { db } = ctx;
    const myTurn = db.all(`SELECT d.id, d.code, d.title, d.due_date, s.role FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id
                           WHERE s.user_id = ? AND s.status = 'pending' AND d.status = 'pending' AND d.deleted_at IS NULL ORDER BY COALESCE(d.due_date, '9999'), d.id LIMIT 8`, user.id);
    const nSign = db.value(`SELECT COUNT(*) FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id WHERE s.user_id = ? AND s.status = 'pending' AND s.role <> 'approve' AND d.status = 'pending' AND d.deleted_at IS NULL`, user.id);
    const nConfirm = db.value(`SELECT COUNT(*) FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id WHERE s.user_id = ? AND s.status = 'pending' AND s.role = 'approve' AND d.status = 'pending' AND d.deleted_at IS NULL`, user.id);
    const nMine = db.value(`SELECT COUNT(*) FROM esign_docs WHERE created_by = ? AND status = 'pending' AND deleted_at IS NULL`, user.id);
    if (!nSign && !nConfirm && !nMine) return null;
    const n = now();
    return {
      cards: [
        { label: 'Đến lượt tôi ký điện tử', value: nSign, link: '/esign?box=my_turn', tone: nSign ? 'violet' : 'green', icon: 'edit' },
        { label: 'Chờ tôi xác nhận tài liệu', value: nConfirm, link: '/esign?box=my_confirm', tone: 'cyan', icon: 'check-square' },
        { label: 'Hồ sơ tôi trình đang chờ ký', value: nMine, link: '/esign?box=created&status=pending', tone: 'blue', icon: 'send' },
      ],
      lists: myTurn.length ? [{
        title: 'Tài liệu chờ tôi ký / xác nhận', link: '/esign?box=my_turn', icon: 'edit', emptyText: 'Không có',
        items: myTurn.map((d) => ({
          title: d.title, link: `/esign/${d.id}`, subtitle: `${d.code}${d.due_date ? `, Hạn ${ctx.esignService.fmtStamp(d.due_date)}` : ''}`,
          badge: d.due_date && d.due_date < n ? 'Quá hạn' : ROLE[d.role], badgeColor: d.due_date && d.due_date < n ? 'red' : 'violet',
        })),
      }] : [],
    };
  },

  search(ctx, user, q) {
    if (!ctx.rbac.can(user, PERM.use)) return [];
    const svc = ctx.esignService;
    const { where, params } = svc.visibleWhere(user, 'd');
    return ctx.db.all(`SELECT d.id, d.code, d.title, d.status FROM esign_docs d WHERE d.deleted_at IS NULL AND ${where}
                       AND (d.title LIKE ? OR d.code LIKE ?) ORDER BY d.id DESC LIMIT 10`, ...params, `%${q}%`, `%${q}%`)
      .map((d) => ({ type: 'Ký điện tử', title: d.title, subtitle: `${d.code}, ${STATUS[d.status]}`, link: `/esign/${d.id}` }));
  },
};

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, auth, entities, settings, config } = ctx;
  const svc = ctx.esignService;
  r.use(auth.requirePerm(PERM.use));
  // Chỉ khớp :id / :sid là số; đường dẫn khác chuyển sang route tiếp theo
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('sid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const loadDoc = (req) => {
    const d = svc.get(toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy hồ sơ ký');
    if (!svc.canView(req.user, d)) throw forbidden('Bạn không có quyền xem hồ sơ ký này');
    return d;
  };

  // ------------------------------------------------------------ Danh mục, cấu hình
  r.get('/meta', (req, res) => {
    const fonts = P.resolveFonts(settings);
    const admin = rbac.can(req.user, 'admin.settings.manage');
    res.json({
      statuses: STATUS, roles: ROLE, signerStatuses: SIGNER_STATUS, sources: SOURCE_GROUP, sourceTypes: SOURCE_TYPES,
      disclaimer: svc.disclaimer(),
      font: { ok: fonts.unicode, path: fonts.path, warning: fonts.warning },
      perms: { viewAll: rbac.can(req.user, PERM.viewAll), settings: admin, number: svc.canNumberUser(req.user.id), report: rbac.can(req.user, PERM.viewAll) || admin },
      settings: admin ? {
        font_path: settings.get('esign.font_path', ''), base_url: settings.get('esign.base_url', ''),
        sla_hours: svc.slaHoursDefault(), work_hours: settings.get('esign.work_hours', DEFAULT_WORK), sla_remind_hours: Number(settings.get('esign.sla_remind_hours', 4)),
        place_name: settings.get('esign.place_name', ''), appearance: svc.globalAppearance(),
      } : null,
      slaHours: svc.slaHoursDefault(), providers: svc.providerList(), dateFormats: DATE_FORMATS,
      appearance: svc.effectiveAppearance(req.user.id), hasDocs: !!ctx.docsService,
      numberUsers: (() => { try { return [...new Set([...rbac.usersWithPerm('docs.outgoing.issue', { exact: true }), ...rbac.usersWithPerm('docs.internal.issue', { exact: true })])]; } catch (_) { return []; } })(),
      uploadMaxMb: config.uploadMaxMb,
    });
  });
  r.put('/settings', auth.requirePerm('admin.settings.manage'), ah(async (req, res) => {
    const b = req.body || {};
    const out = {};
    if (b.font_path !== undefined) { out.font_path = String(b.font_path || '').trim().slice(0, 300); settings.set('esign.font_path', out.font_path, req.user.id); }
    if (b.base_url !== undefined) {
      const u = String(b.base_url || '').trim().replace(/\/+$/, '');
      if (u && !/^https?:\/\/[^\s]+$/i.test(u)) throw badRequest('Địa chỉ hệ thống phải bắt đầu bằng http:// hoặc https://');
      out.base_url = u; settings.set('esign.base_url', u, req.user.id);
    }
    if (b.sla_hours !== undefined && b.sla_hours !== null && b.sla_hours !== '') {
      const h = Number(b.sla_hours);
      if (!(h >= 1 && h <= 720)) throw badRequest('Thời hạn ký mỗi lượt phải từ 1 đến 720 giờ làm việc');
      out.sla_hours = h; settings.set('esign.sla_hours', h, req.user.id);
    }
    if (b.sla_remind_hours !== undefined && b.sla_remind_hours !== null && b.sla_remind_hours !== '') {
      const h = Number(b.sla_remind_hours);
      if (!(h >= 0 && h <= 72)) throw badRequest('Số giờ nhắc trước hạn phải từ 0 đến 72');
      out.sla_remind_hours = h; settings.set('esign.sla_remind_hours', h, req.user.id);
    }
    if (b.work_hours !== undefined) {
      const w = String(b.work_hours || '').trim() || DEFAULT_WORK;
      if (!/^\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*(,\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*)*$/.test(w)) throw badRequest('Giờ làm việc dạng 07:30-11:30,13:00-17:00');
      const rs = parseWork(w);
      out.work_hours = rs.map(([a, c]) => `${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}-${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`).join(',');
      settings.set('esign.work_hours', out.work_hours, req.user.id);
    }
    if (b.place_name !== undefined) { out.place_name = String(b.place_name || '').trim().slice(0, 60); settings.set('esign.place_name', out.place_name, req.user.id); }
    if (b.appearance !== undefined) { out.appearance = svc.normAppearance(b.appearance); settings.set('esign.appearance', out.appearance, req.user.id); }
    audit.log(req, 'esign.settings', 'setting', null, 'Cập nhật cấu hình Ký điện tử', out);
    const fonts = P.resolveFonts(settings);
    res.json({ ok: true, font: { ok: fonts.unicode, path: fonts.path, warning: fonts.warning } });
  }));

  // ------------------------------------------------------------ Mẫu hiển thị chữ ký (cá nhân)
  const apSample = (u, ap, role = 'sign') => svc.signText(ap, role, u.full_name, u.title || u.position_name || '', now());
  r.get('/appearance', (req, res) => {
    const g = svc.globalAppearance();
    const eff = svc.effectiveAppearance(req.user.id);
    res.json({ global: g, mine: svc.personalAppearance(req.user.id), effective: eff, formats: DATE_FORMATS, sample: apSample(req.user, eff), sample_initial: apSample(req.user, eff, 'initial') });
  });
  r.put('/appearance/me', ah(async (req, res) => {
    const g = svc.globalAppearance();
    if (!g.allow_personal) throw forbidden('Quản trị hệ thống đang dùng một mẫu hiển thị chung, không cho đổi mẫu cá nhân');
    const v = svc.normAppearance(req.body || {}, g);
    if (!v.show_image && !v.show_name) throw badRequest('Cần hiển thị ít nhất ảnh chữ ký hoặc họ tên');
    const mine = {}; for (const k of ['show_image', 'show_label', 'show_name', 'show_title', 'show_time', 'date_format', 'color']) mine[k] = v[k];
    db.run(`INSERT INTO esign_user_prefs (user_id, appearance, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET appearance = excluded.appearance, updated_at = excluded.updated_at`, req.user.id, JSON.stringify(mine), now());
    audit.log(req, 'esign.appearance', 'esign_user_prefs', req.user.id, 'Cập nhật mẫu hiển thị chữ ký cá nhân', mine);
    res.json({ ok: true, effective: svc.effectiveAppearance(req.user.id), sample: apSample(req.user, svc.effectiveAppearance(req.user.id)) });
  }));
  r.delete('/appearance/me', ah(async (req, res) => {
    db.run('DELETE FROM esign_user_prefs WHERE user_id = ?', req.user.id);
    audit.log(req, 'esign.appearance', 'esign_user_prefs', req.user.id, 'Dùng lại mẫu hiển thị chữ ký chung');
    res.json({ ok: true });
  }));
  r.get('/providers', (req, res) => res.json(svc.providerList()));

  // ------------------------------------------------------------ Ký hàng loạt
  r.post('/batch-sign', ah(async (req, res) => {
    const b = req.body || {};
    res.json(await svc.batchSign(req, b.ids, { password: b.password, signature_id: b.signature_id, note: b.note }));
  }));

  // ------------------------------------------------------------ Báo cáo ký, SLA
  const canReport = (u) => rbac.can(u, PERM.viewAll) || rbac.can(u, 'admin.settings.manage');
  r.get('/report', (req, res) => {
    if (!canReport(req.user)) throw forbidden('Chỉ lãnh đạo hoặc quản trị được xem báo cáo ký');
    const y = today().slice(0, 4);
    const from = String(req.query.from || `${y}-01-01`).slice(0, 10); const to = String(req.query.to || today()).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw badRequest('Khoảng thời gian không hợp lệ');
    const rep = svc.report({ from, to });
    // Tiêu đề hồ sơ quá hạn chỉ hiện cho người được xem hồ sơ (VD nguồn là văn bản mật: chỉ người liên quan)
    for (const o of rep.overdue) { const d = svc.get(o.doc_id); if (!d || !svc.canView(req.user, d)) o.title = ''; }
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, `bao-cao-ky-dien-tu-${from}-${to}.csv`, [
        { label: 'Họ và tên', key: 'name' }, { label: 'Phòng', key: 'dept' }, { label: 'Tổng lượt đã xử lý', key: 'total' },
        { label: 'Ký', key: 'signed' }, { label: 'Ký nháy', key: 'initial' }, { label: 'Xác nhận', key: 'approved' }, { label: 'Cấp số', key: 'numbered' },
        { label: 'Từ chối', key: 'rejected' }, { label: 'Thời gian xử lý trung bình (giờ làm việc)', key: 'avg_hours', type: 'number' },
        { label: 'Lượt xử lý quá hạn', key: 'late' }, { label: 'Đang chờ', key: 'pending' }, { label: 'Đang chờ, quá hạn', key: 'pending_overdue' },
      ], rep.people);
    }
    res.json(rep);
  });
  r.post('/sla/run', auth.requirePerm('admin.settings.manage'), ah(async (req, res) => {
    const out = svc.slaCheck();
    audit.log(req, 'esign.sla_run', 'setting', null, `Chạy kiểm tra thời hạn ký: nhắc ${out.reminded}, quá hạn ${out.overdue}`);
    res.json(out);
  }));

  // ------------------------------------------------------------ Chữ ký của tôi
  const sigList = (uid) => db.all(`SELECT id, kind, name, file_id, width, height, is_default, created_at FROM esign_signatures
                                   WHERE user_id = ? AND deleted_at IS NULL ORDER BY kind DESC, is_default DESC, id DESC`, uid);
  r.get('/signatures', (req, res) => res.json(sigList(req.user.id)));
  r.post('/signatures', ah(async (req, res) => {
    const b = req.body || {};
    const kind = b.kind === 'initial' ? 'initial' : 'signature';
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(b.data_url || ''));
    if (!m) throw badRequest('Ảnh chữ ký không hợp lệ (cần ảnh PNG hoặc JPG)');
    const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (bytes.length > 1.5 * 1024 * 1024) throw badRequest('Ảnh chữ ký tối đa 1,5 MB');
    let img;
    try { img = await P.checkImage(bytes); } catch (e) { throw badRequest(e.message); }
    if (db.value('SELECT COUNT(*) FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL', req.user.id) >= 20) throw badRequest('Tối đa 20 mẫu chữ ký');
    const name = String(b.name || '').trim().slice(0, 100) || (kind === 'initial' ? 'Ký nháy' : 'Chữ ký');
    const t = now();
    const hasDefault = db.value('SELECT COUNT(*) FROM esign_signatures WHERE user_id = ? AND kind = ? AND is_default = 1 AND deleted_at IS NULL', req.user.id, kind);
    const isDefault = b.is_default || !hasDefault ? 1 : 0;
    const sid = db.insert('esign_signatures', { user_id: req.user.id, kind, name, width: img.width, height: img.height, is_default: 0, created_at: t, updated_at: t });
    let saved;
    try {
      saved = await svc.saveBytes(req.user, bytes, `chu-ky-${sid}.${img.type === 'png' ? 'png' : 'jpg'}`, img.type === 'png' ? 'image/png' : 'image/jpeg', 'esign_signature', sid);
    } catch (e) { db.run('DELETE FROM esign_signatures WHERE id = ?', sid); throw e; }
    db.tx(() => {
      if (isDefault) db.run('UPDATE esign_signatures SET is_default = 0 WHERE user_id = ? AND kind = ?', req.user.id, kind);
      db.update('esign_signatures', sid, { file_id: saved.id, is_default: isDefault });
    });
    audit.log(req, 'esign.signature.create', 'esign_signature', sid, `Thêm mẫu ${kind === 'initial' ? 'ký nháy' : 'chữ ký'}: ${name}`, { sha256: saved.sha256, width: img.width, height: img.height });
    res.json({ id: sid, file_id: saved.id });
  }));
  const loadSig = (req) => {
    const s = db.get('SELECT * FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL', toInt(req.params.sid), req.user.id);
    if (!s) throw notFound('Không tìm thấy mẫu chữ ký');
    return s;
  };
  r.put('/signatures/:sid', ah(async (req, res) => {
    const s = loadSig(req);
    const b = req.body || {};
    db.tx(() => {
      const upd = { updated_at: now() };
      if (b.name !== undefined) upd.name = String(b.name || '').trim().slice(0, 100) || s.name;
      if (b.is_default) { db.run('UPDATE esign_signatures SET is_default = 0 WHERE user_id = ? AND kind = ?', req.user.id, s.kind); upd.is_default = 1; }
      db.update('esign_signatures', s.id, upd);
    });
    audit.log(req, 'esign.signature.update', 'esign_signature', s.id, `Cập nhật mẫu chữ ký: ${s.name}${b.is_default ? ' (đặt mặc định)' : ''}`);
    res.json({ ok: true });
  }));
  r.delete('/signatures/:sid', ah(async (req, res) => {
    const s = loadSig(req);
    db.tx(() => {
      db.update('esign_signatures', s.id, { deleted_at: now(), is_default: 0 });
      if (s.is_default) {
        const nx = db.get('SELECT id FROM esign_signatures WHERE user_id = ? AND kind = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', req.user.id, s.kind);
        if (nx) db.update('esign_signatures', nx.id, { is_default: 1 });
      }
    });
    // Ảnh vẫn được giữ (ẩn) để đối chiếu các tài liệu đã ký bằng mẫu này
    audit.log(req, 'esign.signature.delete', 'esign_signature', s.id, `Xóa mẫu chữ ký: ${s.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Tệp PDF nguồn ở module khác (có kiểm quyền xem)
  r.get('/source-files', (req, res) => {
    const type = req.query.source_type ? String(req.query.source_type) : '';
    const id = toInt(req.query.source_id);
    const pdf = `(f.mime = 'application/pdf' OR lower(f.original_name) LIKE '%.pdf')`;
    const SEL = `SELECT f.id, f.original_name, f.size, f.mime, f.created_at, f.entity, f.entity_id, u.full_name AS uploaded_by_name
                 FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.deleted_at IS NULL AND ${pdf}`;
    let rows;
    const cache = new Map();
    const can = (e, eid) => { const k = `${e}:${eid}`; if (!cache.has(k)) cache.set(k, entities.canView(req.user, e, eid)); return cache.get(k); };
    if (type) {
      if (!SOURCE_TYPES[type]) throw badRequest('Loại nguồn không hợp lệ');
      if (!id) throw badRequest('Thiếu mã mục nguồn');
      if (!entities.canView(req.user, type, id)) throw forbidden('Bạn không có quyền xem mục này');
      const types = type === 'doc_outgoing' ? ['doc_outgoing', 'doc_outgoing_signed'] : [type];
      rows = db.all(`${SEL} AND f.entity IN (${types.map(() => '?').join(',')}) AND f.entity_id = ? ORDER BY f.id DESC`, ...types, id);
    } else {
      const types = Object.keys(SOURCE_TYPES);
      const group = req.query.group && GROUP_TYPES[req.query.group] ? GROUP_TYPES[req.query.group] : types;
      rows = db.all(`${SEL} AND f.entity IN (${group.map(() => '?').join(',')}) ORDER BY f.id DESC LIMIT 400`, ...group)
        .filter((f) => can(f.entity, f.entity_id)).slice(0, 60);
    }
    const titles = new Map();
    res.json(rows.map((f) => {
      const k = `${f.entity}:${f.entity_id}`;
      if (!titles.has(k)) { const def = entities.get(f.entity); let t = null; try { t = def && def.title ? def.title(f.entity_id) : null; } catch (_) { t = null; } titles.set(k, t); }
      const def = entities.get(f.entity);
      return {
        ...f, source_type: f.entity === 'doc_outgoing_signed' ? 'doc_outgoing' : f.entity, source_id: f.entity_id,
        source_label: SOURCE_TYPES[f.entity], source_title: titles.get(k), source_link: def && def.link ? def.link(f.entity_id) : null,
      };
    }));
  });

  // ------------------------------------------------------------ Danh sách theo vai trò
  const BOXES = ['created', 'my_turn', 'my_confirm', 'waiting', 'signed', 'rejected', 'voided', 'following', 'all'];
  function listWhere(user, q) {
    const uid = user.id;
    const where = ['d.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user, 'd');
    where.push(vis.where); params.push(...vis.params);
    const mine = `EXISTS (SELECT 1 FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?`;
    const involvedSql = `(d.created_by = ? OR EXISTS (SELECT 1 FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) OR EXISTS (SELECT 1 FROM esign_watchers w WHERE w.doc_id = d.id AND w.user_id = ?))`;
    switch (BOXES.includes(q.box) ? q.box : 'all') {
      case 'created': where.push('d.created_by = ?'); params.push(uid); break;
      case 'my_turn': where.push(`d.status = 'pending' AND ${mine} AND s.status = 'pending' AND s.role <> 'approve')`); params.push(uid); break;
      case 'my_confirm': where.push(`d.status = 'pending' AND ${mine} AND s.status = 'pending' AND s.role = 'approve')`); params.push(uid); break;
      case 'waiting': where.push(`d.status = 'pending' AND ${mine} AND s.status = 'waiting')`); params.push(uid); break;
      case 'signed': where.push(`${mine} AND s.status IN ('signed','approved'))`); params.push(uid); break;
      case 'rejected': where.push(`d.status = 'rejected' AND ${involvedSql}`); params.push(uid, uid, uid); break;
      case 'voided': where.push(`d.status = 'voided' AND ${involvedSql}`); params.push(uid, uid, uid); break;
      case 'following': where.push('EXISTS (SELECT 1 FROM esign_watchers w WHERE w.doc_id = d.id AND w.user_id = ?)'); params.push(uid); break;
      default: break;
    }
    if (q.status && STATUS[q.status]) { where.push('d.status = ?'); params.push(q.status); }
    if (q.source && SOURCE_GROUP[q.source]) {
      if (q.source === 'esign') where.push('d.source_type IS NULL');
      else { const ts = GROUP_TYPES[q.source]; where.push(`d.source_type IN (${ts.map(() => '?').join(',')})`); params.push(...ts); }
    }
    if (q.source_type && q.source_id) { where.push('d.source_type = ? AND d.source_id = ?'); params.push(String(q.source_type), toInt(q.source_id)); }
    if (q.q) { where.push('(d.title LIKE ? OR d.code LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`); }
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT d.id, d.code, d.title, d.status, d.sign_order, d.source_type, d.source_id, d.due_date, d.page_count,
      d.created_by, d.created_at, d.updated_at, d.completed_at, d.final_file_id, d.current_file_id, u.full_name AS creator_name,
      (SELECT COUNT(*) FROM esign_signers s WHERE s.doc_id = d.id) AS signer_count,
      (SELECT COUNT(*) FROM esign_signers s WHERE s.doc_id = d.id AND s.status IN ('signed','approved')) AS done_count,
      (SELECT group_concat(s.user_id) FROM (SELECT user_id FROM esign_signers WHERE doc_id = d.id ORDER BY step, id) s) AS signer_ids,
      (SELECT group_concat(s.user_id) FROM esign_signers s WHERE s.doc_id = d.id AND s.status = 'pending') AS pending_ids,
      (SELECT s.status FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) AS my_status,
      (SELECT s.role FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) AS my_role,
      (SELECT MIN(s.sla_due_at) FROM esign_signers s WHERE s.doc_id = d.id AND s.status = 'pending') AS sla_due_at,
      d.replaces_id, d.replaced_by_id, d.provider
    FROM esign_docs d LEFT JOIN users u ON u.id = d.created_by WHERE ${where}`;
  const ids = (s) => (s ? String(s).split(',').map(Number) : []);
  const decorate = (d, n) => ({
    ...d, signer_ids: ids(d.signer_ids), pending_ids: ids(d.pending_ids), source_group: svc.groupOf(d.source_type),
    overdue: d.status === 'pending' && !!d.due_date && d.due_date < n,
    sla_overdue: d.status === 'pending' && !!d.sla_due_at && d.sla_due_at < n,
  });

  r.get('/', (req, res) => {
    const { where, params } = listWhere(req.user, req.query);
    const { limit, offset, page, size } = paging(req.query, 30, 200);
    const total = db.value(`SELECT COUNT(*) FROM esign_docs d WHERE ${where}`, ...params);
    const n = now();
    const items = db.all(`${LIST_SQL(where)} ORDER BY d.id DESC LIMIT ? OFFSET ?`, req.user.id, req.user.id, ...params, limit, offset).map((d) => decorate(d, n));
    res.json({ items, total, page, size });
  });
  r.get('/counts', (req, res) => {
    const out = {};
    for (const box of ['created', 'my_turn', 'my_confirm', 'waiting', 'signed', 'rejected', 'voided', 'following']) {
      const q = box === 'created' || box === 'following' ? { box, status: 'pending' } : { box };
      const { where, params } = listWhere(req.user, q);
      out[box] = db.value(`SELECT COUNT(*) FROM esign_docs d WHERE ${where}`, ...params);
    }
    res.json(out);
  });
  /** Hồ sơ ký gắn với một mục của module khác (VD: văn bản đi) — chỉ trả về hồ sơ người dùng được xem. */
  r.get('/by-source', (req, res) => {
    const type = String(req.query.source_type || ''); const id = toInt(req.query.source_id);
    if (!SOURCE_TYPES[type] || !id) throw badRequest('Thiếu nguồn');
    const { where, params } = listWhere(req.user, { source_type: type, source_id: id });
    const n = now();
    res.json(db.all(`${LIST_SQL(where)} ORDER BY d.id DESC LIMIT 50`, req.user.id, req.user.id, ...params).map((d) => decorate(d, n)));
  });

  // ------------------------------------------------------------ Xác minh
  r.post('/verify', express.raw({ type: () => true, limit: `${config.uploadMaxMb}mb` }), ah(async (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw badRequest('Vui lòng chọn tệp PDF cần xác minh');
    if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) throw badRequest('Tệp không phải định dạng PDF');
    const hash = P.sha256(buf);
    const result = svc.verifyHash(req.user, hash, req.query.code ? String(req.query.code) : null);
    audit.log(req, 'esign.verify', 'esign_doc', result.doc && result.doc.id ? result.doc.id : null,
      `Xác minh tệp PDF (${buf.length} byte): ${result.valid ? 'hợp lệ' : 'không hợp lệ'}`, { sha256: hash, code: req.query.code || null, version: result.version || null });
    res.json(result);
  }));
  r.get('/verify/:code', (req, res) => {
    const d = db.get('SELECT * FROM esign_docs WHERE verify_token = ? AND deleted_at IS NULL', String(req.params.code));
    if (!d) throw notFound('Mã xác minh không tồn tại trong hệ thống');
    res.json(svc.docBrief(req.user, d));
  });

  // ------------------------------------------------------------ Tạo hồ sơ trình ký
  r.post('/', ah(async (req, res) => {
    const id = await svc.create(req, req.body || {});
    const d = svc.get(id);
    res.json({ id, code: d.code });
  }));

  // ------------------------------------------------------------ Chi tiết
  r.get('/:id', (req, res) => {
    const d = loadDoc(req);
    const me = req.user;
    const signers = db.all(`SELECT s.*, u.full_name, u.title AS user_title, u.avatar_color, p.name AS position_name
                            FROM esign_signers s JOIN users u ON u.id = s.user_id LEFT JOIN positions p ON p.id = u.position_id
                            WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id).map((s) => {
      let placements = []; try { placements = JSON.parse(s.placements || '[]'); } catch (_) { placements = []; }
      delete s.user_agent;
      return { ...s, placements };
    });
    const versions = db.all(`SELECT v.id, v.version, v.file_id, v.sha256, v.kind, v.user_id, v.created_at, u.full_name AS user_name, f.original_name, f.size, s.role
                             FROM esign_versions v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN files f ON f.id = v.file_id
                             LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version`, d.id);
    const history = db.all(`SELECT h.*, u.full_name AS user_name FROM esign_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.doc_id = ? ORDER BY h.id DESC`, d.id);
    let source = null;
    if (d.source_type) {
      const def = entities.get(d.source_type);
      const can = entities.canView(me, d.source_type, d.source_id);
      let title = null; try { title = can && def && def.title ? def.title(d.source_id) : null; } catch (_) { title = null; }
      source = { type: d.source_type, id: d.source_id, label: SOURCE_TYPES[d.source_type], group: svc.groupOf(d.source_type), can_view: can, title, link: can && def && def.link ? def.link(d.source_id) : null };
    }
    const mine = signers.find((s) => s.user_id === me.id) || null;
    // Người trình ký tự quản hồ sơ (người theo dõi, nhắc ký, thay thế). Quản trị chỉ còn lối thoát: thu hồi, hoàn tất lại.
    const creator = d.created_by === me.id;
    const owner = creator || rbac.isAdmin(me);
    // Người không được xem hồ sơ liên kết không nhận tiêu đề
    const ref = (id) => { const x = id ? svc.get(id) : null; if (!x) return null; const can = svc.canView(me, x); return { id: x.id, code: x.code, title: can ? x.title : '', status: x.status, can_view: can }; };
    const prov = svc.providerList().find((p) => p.code === (d.provider || 'internal'));
    const allDone = signers.length && signers.every((s) => ['signed', 'approved'].includes(s.status));
    const n = now();
    res.json({
      ...d, creator_name: svc.nameOf(d.created_by), rejected_by_name: svc.nameOf(d.rejected_by), voided_by_name: svc.nameOf(d.voided_by),
      overdue: d.status === 'pending' && !!d.due_date && d.due_date < n,
      signers, versions, history, watchers: svc.watcherIds(d.id), source, me: mine, source_group: svc.groupOf(d.source_type),
      verify_url: svc.verifyUrl(req, d), disclaimer: svc.disclaimer(),
      replaces: ref(d.replaces_id), replaced_by: ref(d.replaced_by_id), provider_name: prov ? prov.name : d.provider, sla_hours: svc.slaHoursOf(d),
      perm: {
        sign: d.status === 'pending' && !!mine && mine.status === 'pending' && !['approve', 'number'].includes(mine.role),
        number: d.status === 'pending' && !!mine && mine.status === 'pending' && mine.role === 'number',
        replace: creator && !d.replaced_by_id && ['pending', 'rejected', 'completed', 'voided'].includes(d.status),
        approve: d.status === 'pending' && !!mine && mine.status === 'pending' && mine.role === 'approve',
        reject: d.status === 'pending' && !!mine && mine.status === 'pending',
        void: d.status === 'pending' && owner,
        remind: d.status === 'pending' && creator,
        watchers: creator && ['pending', 'completed'].includes(d.status),
        finalize: d.status === 'pending' && owner && !!allDone,
      },
    });
  });

  // ------------------------------------------------------------ Thao tác ký
  r.post('/:id/sign', ah(async (req, res) => { loadDoc(req); res.json(await svc.sign(req, toInt(req.params.id), req.body || {})); }));
  r.post('/:id/number', ah(async (req, res) => { loadDoc(req); res.json(await svc.numberStep(req, toInt(req.params.id), req.body || {})); }));
  /** Biên bản ký: JSON (bản in HTML trên giao diện) và PDF. */
  r.get('/:id/record', (req, res) => {
    const d = loadDoc(req);
    res.json(svc.recordInfo(req, d));
  });
  r.get('/:id/record.pdf', ah(async (req, res) => {
    const d = loadDoc(req);
    const info = svc.recordInfo(req, d);
    const out = Buffer.from(await P.buildRecord(info, P.resolveFonts(settings)));
    audit.log(req, 'esign.record', 'esign_doc', d.id, `Tải biên bản ký ${d.code}`, { sha256: P.sha256(out) });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`bien-ban-ky-${d.code}.pdf`)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(out);
  }));
  r.post('/:id/approve', ah(async (req, res) => { loadDoc(req); res.json(await svc.approve(req, toInt(req.params.id), req.body || {})); }));
  r.post('/:id/reject', ah(async (req, res) => { loadDoc(req); res.json(await svc.reject(req, toInt(req.params.id), req.body || {})); }));
  r.post('/:id/void', ah(async (req, res) => { loadDoc(req); res.json(await svc.voidDoc(req, toInt(req.params.id), req.body || {})); }));
  /** Hoàn tất lại (khi mọi người đã ký nhưng tạo bản cuối bị lỗi trước đó). */
  r.post('/:id/finalize', ah(async (req, res) => {
    const d0 = loadDoc(req);
    if (d0.created_by !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người trình ký được thực hiện');
    const out = await svc.withLock(d0.id, async () => {
      const d = svc.get(d0.id);
      if (d.status !== 'pending') throw badRequest('Hồ sơ không ở trạng thái chờ ký');
      const rows = svc.signerRows(d.id);
      if (!rows.every((s) => ['signed', 'approved'].includes(s.status))) throw badRequest('Còn người chưa ký / xác nhận');
      return svc.finalize(req, d.id);
    });
    res.json(out);
  }));
  const lastRemind = new Map();
  r.post('/:id/remind', ah(async (req, res) => {
    const d = loadDoc(req);
    if (d.created_by !== req.user.id) throw forbidden('Chỉ người trình ký được nhắc ký');
    if (d.status !== 'pending') throw badRequest('Hồ sơ không ở trạng thái chờ ký');
    const last = lastRemind.get(d.id) || 0;
    if (Date.now() - last < 5 * 60 * 1000) throw badRequest('Vừa gửi nhắc ký, vui lòng thử lại sau ít phút');
    lastRemind.set(d.id, Date.now());
    const pending = db.all(`SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'`, d.id).map((x) => x.user_id);
    svc.notifyDoc(d, pending, 'esign.remind', `${req.user.full_name} nhắc bạn ký/xác nhận`, d.due_date ? `Hạn ký: ${svc.fmtStamp(d.due_date)}` : `Mã hồ sơ ${d.code}`, req.user.id);
    svc.hist(d.id, req.user.id, 'remind', `nhắc ký: ${pending.map(svc.nameOf).join(', ')}`, req.ip);
    audit.log(req, 'esign.remind', 'esign_doc', d.id, `Nhắc ký ${d.code}: ${pending.map(svc.nameOf).join(', ')}`.slice(0, 500));
    res.json({ ok: true, count: pending.length });
  }));
  r.put('/:id/watchers', ah(async (req, res) => {
    const d = loadDoc(req);
    // Quản trị không tự thêm mình (hay ai khác) làm người theo dõi hồ sơ của người khác — đó là đường đọc hồ sơ
    if (d.created_by !== req.user.id) throw forbidden('Chỉ người trình ký được sửa người theo dõi');
    const list = svc.uniqInts((req.body || {}).watchers).filter((id) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, id));
    const before = new Set(svc.watcherIds(d.id));
    db.tx(() => {
      db.run('DELETE FROM esign_watchers WHERE doc_id = ?', d.id);
      for (const u of list) db.run('INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)', d.id, u);
      svc.hist(d.id, req.user.id, 'watchers', `cập nhật người theo dõi: ${list.map(svc.nameOf).join(', ') || '(không có)'}`, req.ip);
    });
    const added = list.filter((x) => !before.has(x));
    svc.notifyDoc(d, added, 'esign.follow', 'Bạn được thêm theo dõi trình ký', `Mã hồ sơ ${d.code}`, req.user.id);
    audit.log(req, 'esign.watchers', 'esign_doc', d.id, `Cập nhật người theo dõi hồ sơ ký ${d.code}`, { watchers: list });
    res.json({ ok: true });
  }));
}
