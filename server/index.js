'use strict';
/**
 * Điểm khởi động máy chủ — Hệ thống Quản trị – Điều hành Ban QLDA ĐTXD phường Bình Quới.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');

const config = require('./config');
const { Database } = require('./core/db');
const httpUtil = require('./core/http');
const { createRbac } = require('./core/rbac');
const { createAuth, verifyPassword } = require('./core/auth');
const { donTepMatKhauCu } = require('./core/mat-khau-admin');
const svc = require('./core/services');
const { createFiles } = require('./core/files');
const { createBackup } = require('./core/backup');
const { createScheduler } = require('./core/scheduler');
const { createMail } = require('./core/mail');
const { setupModules } = require('./core/modules');
const { coreRoutes } = require('./core/routes');
const { createInternalEventsRoute, createInternalJobsRoute, createInternalOnlineRoute } = require('./core/internal-events');
const { createGroups } = require('./core/groups');
const { createApiTokens } = require('./core/apitokens');
const { createWebhooks } = require('./core/webhooks');
const coreSchema = require('./core/schema');

const SYSTEM_ROLES = [
  { code: 'admin', name: 'Quản trị hệ thống', description: 'Toàn quyền cấu hình và quản trị hệ thống' },
  { code: 'director', name: 'Ban Giám đốc', description: 'Giám đốc, Phó Giám đốc: xem toàn bộ, phê duyệt' },
  { code: 'manager', name: 'Trưởng/Phó phòng', description: 'Quản lý dữ liệu và nhân sự của phòng phụ trách' },
  { code: 'hr', name: 'Tổ chức – Nhân sự', description: 'Quản lý hồ sơ nhân sự, đánh giá xếp loại, nghỉ phép' },
  { code: 'clerk', name: 'Văn thư', description: 'Đăng ký, cấp số, phát hành văn bản' },
  { code: 'staff', name: 'Viên chức – Người lao động', description: 'Quyền sử dụng cơ bản' },
];

function bootstrap() {
  const db = new Database(config.dbFile);
  db.migrate('core', coreSchema);
  for (const r of SYSTEM_ROLES) {
    db.run(`INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 1, ?)
            ON CONFLICT(code) DO NOTHING`, r.code, r.name, r.description, httpUtil.now());
  }
  const admin = db.get(`SELECT id FROM roles WHERE code = 'admin'`);
  db.run(`INSERT OR IGNORE INTO role_permissions (role_id, perm_code) VALUES (?, '*')`, admin.id);

  const settings = svc.createSettings(db);
  const rbac = createRbac({ db });
  const auth = createAuth({ db, config, rbac, settings });
  const audit = svc.createAudit(db);
  const entities = svc.createEntities();
  const scheduler = createScheduler({ db });
  let ctx = null;
  // Thư điện tử: hàng đợi gửi nền; thông báo → email theo lựa chọn của người nhận
  const mail = createMail({ db, config, settings, scheduler, getModules: () => (ctx ? ctx.modules : []) });
  // CỐ Ý KHÔNG gắn `afterSend` ở đây: việc xếp email cho thông báo do tác vụ nền `core.notify_mail`
  // QUÉT BẢNG `notifications` đảm nhiệm (xem `mail.sweepNotifyMail`). Lý do: bản Rust phục vụ 100%
  // HTTP nên phần lớn thông báo được ghi thẳng vào bảng, không qua `createNotify` — gắn ở đây thì
  // chỉ bắt được số ít thông báo do chính Node sinh, mà lại gửi TRÙNG với tác vụ quét.
  const notify = svc.createNotify(db, {}, settings);
  const comments = svc.createComments(db, entities, notify, audit, (id) => auth.loadUser(id));
  const calendar = svc.createCalendar(db, settings);
  const files = createFiles({ db, config, entities });
  const backup = createBackup({ db, config, settings });

  // Kênh sự kiện liên module: ctx.events.on('task.status', ({ task, from, to, user }) => ...)
  // ctx.events.onAny(fn(name, payload)) nghe MỌI sự kiện (Liên kết tự động, webhook ra); trả về hàm hủy đăng ký.
  const events = new (require('events'))();
  events.setMaxListeners(50);
  const emit = events.emit.bind(events);
  const anyListeners = [];
  let emitDepth = 0;
  events.emit = (name, payload) => {
    let r = false;
    try { r = emit(name, payload); } catch (e) { console.error(`[events] ${name}:`, e.message); }
    // Chống vòng lặp vô hạn (listener phát lại sự kiện): tối đa 5 tầng lồng nhau cho onAny
    if (emitDepth >= 5) { console.warn(`[events] Bỏ qua onAny cho ${name}: lồng quá 5 tầng`); return r; }
    emitDepth++;
    try {
      for (const fn of anyListeners.slice()) {
        try { fn(name, payload); } catch (e) { console.error(`[events] onAny ${name}:`, e.message); }
      }
    } finally { emitDepth--; }
    return r;
  };
  events.onAny = (fn) => {
    if (typeof fn !== 'function') throw new TypeError('onAny cần một hàm');
    anyListeners.push(fn);
    return () => { const i = anyListeners.indexOf(fn); if (i >= 0) anyListeners.splice(i, 1); };
  };
  events.offAny = (fn) => { const i = anyListeners.indexOf(fn); if (i >= 0) anyListeners.splice(i, 1); };

  // Nhóm người dùng, mã truy cập API, webhook ra
  const groups = createGroups({ db, rbac });
  const apiTokens = createApiTokens({ db, settings });
  auth.useApiTokens(apiTokens);
  const webhooks = createWebhooks({ db, mail });
  events.STANDARD = webhooks.STANDARD_EVENTS; // danh mục tên sự kiện chuẩn [{ name, label }]
  events.onAny((name, payload) => webhooks.onEvent(name, payload));

  ctx = {
    config, db, settings, rbac, auth, audit, entities, notify, comments, calendar, files, backup, scheduler, events, mail,
    groups, apiTokens, webhooks,
    http: httpUtil, now: httpUtil.now, today: httpUtil.today, modules: [],
  };
  auth.setModuleResolver(() => ctx.modules.map((m) => m.id));
  return ctx;
}

function createApp(ctx) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.config.trustProxy) app.set('trust proxy', true);
  // So khớp tuyến CHẶT (phân biệt hoa/thường; các router API cũng bật strict — xem core/modules.js, core/routes.js):
  // cổng Rust so khớp chính xác từng ký tự, nên biến thể như `/api/gpmb/Cases` hay `/api/gpmb/cases/` rơi xuống đây.
  // Nếu bản Node so khớp lỏng thì biến thể ấy đi vòng qua luật che dữ liệu của cổng ⇒ biến thể phải là 404.
  app.set('case sensitive routing', true);
  app.use((req, res, next) => {
    const p = req.path;
    // Trang công khai (`/api/public/<phân hệ>/`) có địa chỉ chuẩn kết thúc bằng "/" và không nằm sau lớp kiểm quyền
    // nào, nên được giữ dấu "/" cuối; mọi biến thể khác vẫn bị chặn.
    const slashEnd = p.length > 4 && p.endsWith('/') && !p.startsWith('/api/public/');
    if (/^\/api(\/|$)/i.test(p) && (!p.startsWith('/api') || slashEnd || p.includes('//') || /\/\.{1,2}(\/|$)/.test(p))) {
      return res.status(404).json({ error: 'API không tồn tại' });
    }
    next();
  });

  // Tiêu đề bảo mật
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (!req.path.startsWith('/api/files/')) {
      res.setHeader('Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // A3 — Cầu nối sự kiện nội bộ Rust → Node (loopback + INTERNAL_EVENT_SECRET). Đặt TRƯỚC
  // session/CSRF và ngoài '/api' (máy-tới-máy). Chi tiết + kiểm thử: server/core/internal-events.js.
  app.post('/_internal/events', createInternalEventsRoute(ctx));
  app.get('/_internal/jobs', createInternalJobsRoute(ctx));
  app.get('/_internal/online', createInternalOnlineRoute(ctx));

  app.use(ctx.auth.sessionMiddleware);
  app.use('/api', ctx.auth.csrfGuard);
  app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  coreRoutes(app, ctx);
  setupModules(app, ctx);

  app.use('/api', (req, res) => res.status(404).json({ error: 'API không tồn tại' }));

  // Thư viện hiển thị PDF (pdf.js) phục vụ ký điện tử, xem trước tài liệu
  app.use('/vendor/pdfjs', express.static(path.join(ctx.config.root, 'node_modules', 'pdfjs-dist', 'build'), { maxAge: '7d' }));

  // Giao diện (SPA)
  app.use(express.static(ctx.config.publicDir, {
    index: false,
    setHeaders(res, p) {
      if (/\.(js|css|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
      // Service worker (PWA): phạm vi toàn trang, luôn kiểm tra bản mới
      if (path.resolve(p) === path.join(ctx.config.publicDir, 'sw.js')) res.setHeader('Service-Worker-Allowed', '/');
    },
  }));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(ctx.config.publicDir, 'index.html')));

  // Xử lý lỗi tập trung
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message || 'Lỗi hệ thống';
    if (err.code === 'LIMIT_FILE_SIZE') { status = 413; message = `Tệp vượt quá dung lượng cho phép (${ctx.config.uploadMaxMb} MB)`; }
    // multer không gắn mã HTTP cho lỗi của người gửi → nếu để nguyên sẽ thành 500.
    if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') { status = 400; message = 'Tệp gửi lên sai tên trường hoặc quá số tệp cho phép'; }
    if (err.type === 'entity.parse.failed') { status = 400; message = 'Dữ liệu gửi lên không đúng định dạng JSON'; }
    if (/UNIQUE constraint failed/.test(message)) { status = 409; message = 'Dữ liệu bị trùng (đã tồn tại)'; }
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
      message = 'Lỗi hệ thống. Vui lòng thử lại hoặc liên hệ quản trị.';
    }
    res.status(status).json({ error: message, details: err.details });
  });
  return app;
}

function start() {
  const ctx = bootstrap();
  const app = createApp(ctx);
  donTepMatKhauCu(ctx.db, config.dataDir, verifyPassword);

  // Tác vụ nền lõi
  ctx.scheduler.every('core.purge_sessions', 60 * 60 * 1000, () => ctx.auth.purgeExpiredSessions());
  // Hàng đợi email: gửi nền mỗi phút (và được đánh thức sớm khi có thư mới), thử lại có giới hạn
  ctx.scheduler.every(ctx.mail.JOB, 60 * 1000, () => ctx.mail.processQueue());
  ctx.scheduler.every(ctx.mail.SWEEP_JOB, 60 * 1000, () => ctx.mail.sweepNotifyMail());
  // Chuông trên giao diện: thông báo do bản Rust ghi thẳng vào bảng không đi qua `notify.send` nên
  // không có lượt đẩy SSE nào — quét bảng mỗi 10 giây và đẩy cho người đang mở trình duyệt.
  ctx.scheduler.every(ctx.notify.SSE_SWEEP_JOB, 10 * 1000, () => ctx.notify.sweepSse());
  ctx.scheduler.daily('core.purge_security_logs', '03:10', () => {
    const days = Math.max(30, Number(ctx.settings.get('security.login_history_days', 365)) || 365);
    ctx.db.run('DELETE FROM login_history WHERE created_at < ?', ctx.now(new Date(Date.now() - days * 86400000)));
    ctx.mail.purge();
  });
  ctx.scheduler.daily('core.purge_orphan_files', '02:30', () => ctx.files.purgeOrphans());
  // Webhook ra: gửi các lượt đến hạn (thử lại lũy thừa); dọn nhật ký gửi, nhật ký mã truy cập API cũ
  ctx.scheduler.every('core.webhooks', 30 * 1000, () => ctx.webhooks.processQueue());
  ctx.scheduler.daily('core.purge_integration_logs', '03:20', () => { ctx.webhooks.purge(90); ctx.apiTokens.purgeLogs(); });
  // Tài khoản có ngày hết hạn (khách tư vấn, nhà thầu): quá hạn → tự vô hiệu hóa, đăng xuất
  ctx.scheduler.daily('core.expire_accounts', '00:05', () => {
    const rows = ctx.db.all(`SELECT id, username FROM users WHERE status = 'active' AND deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at < ?`, ctx.today());
    for (const u of rows) {
      ctx.auth.expireAccount(u);
      ctx.audit.log({ ip: null }, 'user.expire', 'user', u.id, `Tự vô hiệu hóa tài khoản hết hạn ${u.username}`);
    }
  });
  ctx.scheduler.daily('core.auto_backup', ctx.settings.get('backup.time', '23:30'), () => {
    if (ctx.settings.get('backup.auto', true)) { ctx.backup.create('auto'); ctx.backup.rotate(); }
  });
  if (!ctx.config.disableJobs) ctx.scheduler.start();

  let server;
  if (ctx.config.httpsKey && ctx.config.httpsCert) {
    server = https.createServer({ key: fs.readFileSync(ctx.config.httpsKey), cert: fs.readFileSync(ctx.config.httpsCert) }, app);
  } else {
    server = http.createServer(app);
  }
  server.listen(ctx.config.port, ctx.config.host, () => {
    const proto = ctx.config.httpsKey ? 'https' : 'http';
    console.log(`\n=== Hệ thống Quản trị – Điều hành đang chạy tại ${proto}://localhost:${ctx.config.port} ===`);
    console.log(`    Dữ liệu: ${ctx.config.dataDir}\n`);
  });
  const shutdown = () => {
    console.log('Đang dừng máy chủ...');
    ctx.scheduler.stop();
    server.close(() => { ctx.db.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { app, server, ctx };
}

if (require.main === module) start();
module.exports = { start, bootstrap, createApp };
