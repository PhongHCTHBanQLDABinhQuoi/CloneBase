'use strict';
/**
 * Bộ nạp module: tự động nạp server/modules/<id>/index.js.
 * Mỗi module khai báo (xem docs/03-QUY-UOC-PHAT-TRIEN.md):
 *  { id, name, icon, order, nav:[{path,label,icon,perm?}], permissions:[{code,name}],
 *    roleDefaults:{ roleCode:[permCode] }, migrations:[{id,sql|up}], seed(ctx), init(ctx),
 *    routes(router, ctx), summary(ctx,user), search(ctx,user,q) }
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const { now } = require('./http');

function loadModules(ctx) {
  const dir = path.join(__dirname, '..', 'modules');
  const mods = [];
  for (const name of fs.readdirSync(dir)) {
    const f = path.join(dir, name, 'index.js');
    if (!fs.existsSync(f)) continue;
    try {
      const m = require(f);
      if (!m.id) m.id = name;
      if (m.enabled === false) continue;
      mods.push(m);
    } catch (e) {
      console.error(`[modules] Không nạp được module ${name}:`, e);
    }
  }
  mods.sort((a, b) => (a.order || 100) - (b.order || 100));
  return mods;
}

function syncPermissions(ctx, m) {
  const { db } = ctx;
  let i = 0;
  for (const p of m.permissions || []) {
    const existed = db.get('SELECT code FROM permissions WHERE code = ?', p.code);
    db.run(`INSERT INTO permissions (code, module, name, description, sort_order) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(code) DO UPDATE SET module = excluded.module, name = excluded.name,
            description = excluded.description, sort_order = excluded.sort_order`,
    p.code, m.id, p.name, p.description || null, i++);
    if (!existed) {
      // Quyền mới xuất hiện: cấp mặc định cho các vai trò khai báo trong roleDefaults
      for (const [roleCode, codes] of Object.entries(m.roleDefaults || {})) {
        if (!codes.includes(p.code)) continue;
        const role = db.get('SELECT id FROM roles WHERE code = ?', roleCode);
        if (role) db.run('INSERT OR IGNORE INTO role_permissions (role_id, perm_code) VALUES (?, ?)', role.id, p.code);
      }
    }
  }
}

function setupModules(app, ctx) {
  const mods = loadModules(ctx);
  ctx.modules = mods;
  ctx.apiRouters = { modules: {}, public: {} };
  const failed = [];
  for (const m of mods) {
    try {
      ctx.db.migrate(m.id, m.migrations || []);
      syncPermissions(ctx, m);
      const seeded = ctx.db.get(`SELECT 1 FROM schema_migrations WHERE module = ? AND id = '__seed'`, m.id);
      if (!seeded && typeof m.seed === 'function') {
        ctx.db.tx(() => {
          m.seed(ctx);
          ctx.db.run(`INSERT INTO schema_migrations (module, id, applied_at) VALUES (?, '__seed', ?)`, m.id, now());
        });
        console.log(`[modules] Đã khởi tạo dữ liệu mẫu cho module ${m.id}`);
      }
      if (typeof m.init === 'function') m.init(ctx);
      // Route công khai (không cần đăng nhập), ví dụ biểu mẫu công khai: /api/public/<id>/...
      // Module tự chịu trách nhiệm giới hạn tần suất (ctx.auth.limiter) và chỉ trả dữ liệu được phép công khai.
      if (typeof m.publicRoutes === 'function') {
        const pub = express.Router({ caseSensitive: true, strict: true });
        m.publicRoutes(pub, ctx);
        app.use(`/api/public/${m.id}`, pub);
        ctx.apiRouters.public[m.id] = pub;
      }
      if (typeof m.routes === 'function') {
        const router = express.Router({ caseSensitive: true, strict: true });
        router.use(ctx.auth.requireAuth);
        m.routes(router, ctx);
        app.use(`/api/${m.id}`, router);
        ctx.apiRouters.modules[m.id] = router; // trang tài liệu API đọc danh sách endpoint từ đây
      }
      console.log(`[modules] ✓ ${m.id} — ${m.name || ''}`);
    } catch (e) {
      console.error(`[modules] Lỗi khởi tạo module ${m.id}:`, e);
      // Mặc định: bỏ qua module lỗi để các phân hệ khác vẫn chạy (giống module không nạp được mã).
      // Đặt STRICT_MODULES=1 để dừng khởi động khi có module lỗi (dùng khi kiểm thử trước triển khai).
      if (process.env.STRICT_MODULES === '1') throw e;
      failed.push(m.id);
    }
  }
  if (failed.length) {
    console.error(`[modules] BỎ QUA ${failed.length} module khởi tạo lỗi: ${failed.join(', ')}`);
    ctx.modules = mods.filter((m) => !failed.includes(m.id));
    ctx.failedModules = failed;
  }
  return ctx.modules;
}

module.exports = { setupModules };
