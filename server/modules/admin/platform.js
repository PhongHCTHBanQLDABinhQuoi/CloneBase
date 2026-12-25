'use strict';
/**
 * QUẢN TRỊ — các chức năng nền tảng đợt 3 (gắn vào router /api/admin của module admin):
 *  - Danh mục module (cho tài khoản khách, mã API), tài khoản dịch vụ.
 *  - Mã truy cập API: tạo (chỉ hiện mã một lần), thu hồi, nhật ký gọi; tài liệu API tự lấy từ router.
 *  - Webhook ra: cấu hình, khóa bí mật, gửi thử, nhật ký gửi, gửi lại.
 *  - Bàn giao công việc: gọi móc nối handover(ctx, { from, to, dryRun, actor }) của các module.
 *  - Báo cáo sử dụng: đăng nhập theo ngày/tuần, người dùng hoạt động theo module, tài khoản không hoạt động, dung lượng tệp.
 *  - Ngày lễ: khai báo hàng loạt nhiều năm, sao chép ngày lễ dương lịch cố định sang năm khác.
 */
const fs = require('fs');
const path = require('path');
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, unaccent } = require('../../core/http');
const { GUEST_BLOCKED_MODULES } = require('../../core/rbac');
const { buildXlsx } = require('../../lib/xlsx');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const mondayOf = (s) => { const d = parseD(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const EVENT_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,3}$/;
const KIND_LABEL = { staff: 'Viên chức, người lao động', guest: 'Khách', service: 'Tài khoản dịch vụ' };

/** Liệt kê endpoint của một router Express (đi cả router lồng nhau). */
function routesOf(router, prefix = '') {
  const out = [];
  for (const layer of (router && router.stack) || []) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((m) => layer.route.methods[m] && m !== '_all').map((m) => m.toUpperCase());
      for (const p of paths) {
        const ps = typeof p === 'string' ? p : String(p);
        out.push({ methods, path: `${prefix}${ps === '/' ? '' : ps}` || '/' });
      }
    } else if (layer.handle && Array.isArray(layer.handle.stack)) {
      const raw = typeof layer.rawPath === 'string' ? layer.rawPath : '';
      out.push(...routesOf(layer.handle, `${prefix}${raw === '/' ? '' : raw}`));
    }
  }
  return out;
}

function platformRoutes(r, ctx, { P, need }) {
  const { db, auth, rbac, audit, settings, notify } = ctx;
  const t = () => ctx.now();
  const modName = (id) => (ctx.modules.find((m) => m.id === id) || {}).name || id;

  // ============================================================ DANH MỤC MODULE
  r.get('/modules', need(P.usersView), (req, res) => {
    res.json(ctx.modules.map((m) => ({
      id: m.id, name: m.name || m.id, icon: m.icon || 'grid', guest_allowed: !GUEST_BLOCKED_MODULES.includes(m.id),
      handover: typeof m.handover === 'function', api: !!(ctx.apiRouters && ctx.apiRouters.modules[m.id]),
    })));
  });

  // ============================================================ TÀI KHOẢN DỊCH VỤ
  r.get('/service-accounts', need(P.api), (req, res) => {
    res.json(db.all(`SELECT u.id, u.username, u.full_name, u.status, u.created_at,
                       (SELECT group_concat(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles,
                       (SELECT COUNT(*) FROM api_tokens k WHERE k.user_id = u.id AND k.revoked_at IS NULL) AS tokens
                     FROM users u WHERE u.account_type = 'service' AND u.deleted_at IS NULL ORDER BY u.full_name`)
      .map((u) => ({ ...u, roles: u.roles ? u.roles.split(',') : [] })));
  });
  r.post('/service-accounts', need(P.api), ah(async (req, res) => {
    if (!rbac.can(req.user, P.usersManage)) throw forbidden('Cần quyền quản lý tài khoản để tạo tài khoản dịch vụ');
    const data = validate(req.body, {
      username: { type: 'string', label: 'Tên đăng nhập', required: true, max: 50, pattern: /^[a-zA-Z0-9_.-]{3,50}$/ },
      full_name: { type: 'string', label: 'Tên hiển thị', required: true, max: 120 },
      note: { type: 'string', max: 500 },
    });
    const roles = (Array.isArray(req.body.roles) ? req.body.roles : ['staff']).map(String).filter((c) => c !== 'admin');
    if (roles.length && !rbac.can(req.user, P.roles)) throw forbidden('Bạn không có quyền phân vai trò');
    const crypto = require('crypto');
    const id = db.tx(() => {
      const uid = db.insert('users', {
        username: data.username, full_name: data.full_name, note: data.note || null, account_type: 'service', status: 'active',
        password_hash: auth.hashPassword(`Sv@${crypto.randomBytes(24).toString('base64url')}1`), must_change_password: 0,
        job_group: 'support', created_at: t(), updated_at: t(),
      });
      for (const c of roles) {
        const role = db.get('SELECT id FROM roles WHERE code = ?', c);
        if (role) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', uid, role.id);
      }
      return uid;
    });
    audit.log(req, 'user.create', 'user', id, `Tạo tài khoản dịch vụ ${data.username}`, { roles });
    res.json({ id });
  }));

  // ============================================================ MÃ TRUY CẬP API
  const apiModuleList = () => [
    ...ctx.modules.filter((m) => ctx.apiRouters && ctx.apiRouters.modules[m.id] && m.id !== 'admin').map((m) => ({ id: m.id, name: m.name || m.id })),
    { id: 'directory', name: 'Danh bạ, nhóm người dùng (lõi)' },
  ];
  r.get('/api-tokens', need(P.api), (req, res) => {
    res.json({
      items: ctx.apiTokens.list(), modules: apiModuleList(), rate_per_minute: ctx.apiTokens.ratePerMinute(),
      service_accounts: db.all(`SELECT id, username, full_name, status FROM users WHERE account_type = 'service' AND deleted_at IS NULL ORDER BY full_name`),
    });
  });
  r.post('/api-tokens', need(P.api), ah(async (req, res) => {
    const data = validate(req.body, {
      name: { type: 'string', label: 'Tên mã', required: true, max: 120 },
      user_id: { type: 'int', label: 'Tài khoản dịch vụ', required: true },
      scope: { type: 'enum', values: ['read', 'write'], label: 'Phạm vi', required: true },
      modules: { type: 'array', label: 'Chức năng được gọi', required: true },
      expires_at: { type: 'date', label: 'Hạn dùng', required: true },
      note: { type: 'string', max: 500 },
    });
    const u = db.get(`SELECT id, username, status, account_type FROM users WHERE id = ? AND deleted_at IS NULL`, data.user_id);
    if (!u || u.account_type !== 'service') throw badRequest('Mã truy cập phải gắn với một tài khoản dịch vụ');
    if (u.status !== 'active') throw badRequest('Tài khoản dịch vụ đang bị vô hiệu hóa');
    const valid = new Set(apiModuleList().map((m) => m.id));
    const mods = [...new Set(data.modules.map(String))].filter((m) => valid.has(m));
    if (!mods.length) throw badRequest('Chọn ít nhất một chức năng được gọi');
    if (data.expires_at < ctx.today()) throw badRequest('Hạn dùng phải từ hôm nay trở đi');
    const maxDays = 3 * 365;
    if ((parseD(data.expires_at) - parseD(ctx.today())) / 86400000 > maxDays) throw badRequest('Hạn dùng tối đa 3 năm');
    const out = ctx.apiTokens.create({ ...data, modules: mods, created_by: req.user.id });
    audit.log(req, 'api_token.create', 'api_token', out.id, `Tạo mã truy cập API "${data.name}" (${data.scope === 'write' ? 'đọc-ghi' : 'chỉ đọc'}) cho ${u.username}`, { modules: mods, expires_at: data.expires_at, prefix: out.prefix });
    res.json({ id: out.id, token: out.token, prefix: out.prefix });
  }));
  r.delete('/api-tokens/:id', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    const k = ctx.apiTokens.get(id);
    if (!k) throw notFound('Không tìm thấy mã truy cập');
    if (!ctx.apiTokens.revoke(id, req.user.id)) throw badRequest('Mã này đã bị thu hồi');
    audit.log(req, 'api_token.revoke', 'api_token', id, `Thu hồi mã truy cập API "${k.name}" (${k.prefix}…)`);
    res.json({ ok: true });
  }));
  r.get('/api-tokens/:id/logs', need(P.api), (req, res) => {
    const id = toInt(req.params.id);
    if (!ctx.apiTokens.get(id)) throw notFound('Không tìm thấy mã truy cập');
    const { limit, offset } = paging(req.query, 50, 200);
    res.json(ctx.apiTokens.logs(id, { limit, offset }));
  });

  // ============================================================ TÀI LIỆU API (tự lấy từ router)
  r.get('/api-docs', need(P.api), (req, res) => {
    const mods = ctx.modules.filter((m) => ctx.apiRouters && ctx.apiRouters.modules[m.id]).map((m) => ({
      id: m.id, name: m.name || m.id, token_allowed: m.id !== 'admin',
      endpoints: routesOf(ctx.apiRouters.modules[m.id]).map((e) => ({ ...e, path: `/api/${m.id}${e.path === '/' ? '' : e.path}` })),
    }));
    const core = routesOf(ctx.coreRouter).filter((e) => /^\/(directory|groups)/.test(e.path)).map((e) => ({ ...e, path: `/api${e.path}` }));
    const pub = Object.entries((ctx.apiRouters && ctx.apiRouters.public) || {}).map(([id, rt]) => ({
      id, name: modName(id), endpoints: routesOf(rt).map((e) => ({ ...e, path: `/api/public/${id}${e.path === '/' ? '' : e.path}` })),
    }));
    res.json({
      base_url: `${req.protocol}://${req.get('host')}`, rate_per_minute: ctx.apiTokens.ratePerMinute(),
      events: ctx.webhooks.STANDARD_EVENTS, modules: mods, core: [{ id: 'directory', name: 'Danh bạ, nhóm người dùng (lõi)', endpoints: core }], public: pub,
    });
  });

  // ============================================================ WEBHOOK RA
  const hookOut = (w) => {
    const st = db.get(`SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
                         SUM(CASE WHEN status = 'success' AND delivered_at >= ? THEN 1 ELSE 0 END) AS ok24h
                       FROM webhook_deliveries WHERE webhook_id = ?`, ctx.now(new Date(Date.now() - 86400000)), w.id) || {};
    return {
      id: w.id, name: w.name, url: w.url, events: ctx.webhooks.parseEvents(w.events), enabled: !!w.enabled, last_status: w.last_status,
      last_delivery_at: w.last_delivery_at, created_at: w.created_at, stats: { pending: st.pending || 0, failed: st.failed || 0, ok24h: st.ok24h || 0 },
      secret_hint: `${String(w.secret).slice(0, 4)}…`,
    };
  };
  const hookSchema = {
    name: { type: 'string', label: 'Tên webhook', required: true, max: 120 },
    url: { type: 'string', label: 'Địa chỉ nhận (URL)', required: true, max: 500 },
    events: { type: 'array', label: 'Sự kiện', required: true },
    enabled: { type: 'bool' },
  };
  function cleanHook(data) {
    if (data.url !== undefined) {
      const chk = ctx.webhooks.checkUrl(data.url);
      if (chk.error) throw badRequest(chk.error);
      data.url = chk.url.toString();
    }
    if (data.events !== undefined) {
      const ev = [...new Set(data.events.map(String))].filter((e) => e === '*' || EVENT_RE.test(e));
      if (!ev.length) throw badRequest('Chọn ít nhất một sự kiện');
      data.events = JSON.stringify(ev);
    }
    return data;
  }
  const getHook = (id) => db.get('SELECT * FROM webhooks WHERE id = ? AND deleted_at IS NULL', id);
  r.get('/webhooks', need(P.api), (req, res) => {
    res.json({
      items: db.all('SELECT * FROM webhooks WHERE deleted_at IS NULL ORDER BY id DESC').map(hookOut),
      events: ctx.webhooks.STANDARD_EVENTS, max_attempts: ctx.webhooks.MAX_ATTEMPTS,
    });
  });
  r.post('/webhooks', need(P.api), ah(async (req, res) => {
    const data = cleanHook(validate(req.body, hookSchema));
    const secret = ctx.webhooks.newSecret();
    const id = db.insert('webhooks', { ...data, enabled: data.enabled === undefined ? 1 : data.enabled, secret, created_by: req.user.id, created_at: t(), updated_at: t() });
    audit.log(req, 'webhook.create', 'webhook', id, `Tạo webhook "${data.name}" tới ${new URL(data.url).host}`, { events: JSON.parse(data.events) });
    res.json({ id, secret });
  }));
  r.post('/webhooks/process', need(P.api), ah(async (req, res) => {
    const n = await ctx.webhooks.processQueue(100);
    res.json({ ok: true, processed: n });
  }));
  r.post('/webhooks/deliveries/:id/resend', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    const d = db.get('SELECT d.*, w.name FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = ? AND w.deleted_at IS NULL', id);
    if (!d) throw notFound('Không tìm thấy lượt gửi');
    const out = await ctx.webhooks.resend(id);
    audit.log(req, 'webhook.resend', 'webhook', d.webhook_id, `Gửi lại sự kiện ${d.event} (lượt #${id}) tới webhook "${d.name}"`);
    res.json(out);
  }));
  r.put('/webhooks/:id', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    const w = getHook(id);
    if (!w) throw notFound('Không tìm thấy webhook');
    const data = cleanHook(validate(req.body, hookSchema, { partial: true }));
    db.update('webhooks', id, { ...data, updated_at: t() });
    audit.log(req, 'webhook.update', 'webhook', id, `Cập nhật webhook "${w.name}"`, { ...data, events: data.events ? JSON.parse(data.events) : undefined });
    res.json({ ok: true });
  }));
  r.delete('/webhooks/:id', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    const w = getHook(id);
    if (!w) throw notFound('Không tìm thấy webhook');
    db.run('UPDATE webhooks SET deleted_at = ?, enabled = 0 WHERE id = ?', t(), id);
    db.run(`UPDATE webhook_deliveries SET status = 'failed', last_error = 'Webhook đã bị xóa', next_attempt_at = NULL WHERE webhook_id = ? AND status = 'pending'`, id);
    audit.log(req, 'webhook.delete', 'webhook', id, `Xóa webhook "${w.name}"`);
    res.json({ ok: true });
  }));
  r.post('/webhooks/:id/secret', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    const w = getHook(id);
    if (!w) throw notFound('Không tìm thấy webhook');
    const secret = ctx.webhooks.newSecret();
    db.run('UPDATE webhooks SET secret = ?, updated_at = ? WHERE id = ?', secret, t(), id);
    audit.log(req, 'webhook.secret', 'webhook', id, `Tạo lại khóa bí mật của webhook "${w.name}"`);
    res.json({ secret });
  }));
  r.post('/webhooks/:id/test', need(P.api), ah(async (req, res) => {
    const id = toInt(req.params.id);
    if (!getHook(id)) throw notFound('Không tìm thấy webhook');
    if (!auth.limiter.hit(`webhook-test:${req.user.id}`, 20, 10 * 60000)) throw badRequest('Gửi thử quá nhiều lần, vui lòng đợi ít phút');
    const out = await ctx.webhooks.ping(id, req.user.id);
    audit.log(req, 'webhook.test', 'webhook', id, `Gửi thử webhook: ${out && out.status === 'success' ? `HTTP ${out.http_status}` : `lỗi ${out && out.last_error}`}`);
    res.json(out);
  }));
  r.get('/webhooks/:id/deliveries', need(P.api), (req, res) => {
    const id = toInt(req.params.id);
    if (!db.get('SELECT 1 FROM webhooks WHERE id = ?', id)) throw notFound('Không tìm thấy webhook');
    const { limit, offset } = paging(req.query, 30, 200);
    const where = ['webhook_id = ?']; const params = [id];
    if (['pending', 'success', 'failed'].includes(req.query.status)) { where.push('status = ?'); params.push(req.query.status); }
    res.json({
      total: db.value(`SELECT COUNT(*) FROM webhook_deliveries WHERE ${where.join(' AND ')}`, ...params),
      items: db.all(`SELECT id, event, payload, status, attempts, next_attempt_at, http_status, duration_ms, last_error, manual, created_at, delivered_at, updated_at
                     FROM webhook_deliveries WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, limit, offset),
    });
  });

  // ============================================================ BÀN GIAO CÔNG VIỆC
  const hooks = () => ctx.modules.filter((m) => typeof m.handover === 'function');
  const userOf = (id) => db.get(`SELECT id, username, full_name, status, account_type FROM users WHERE id = ? AND deleted_at IS NULL`, id);
  function handoverInput(body) {
    const from = toInt(body.from_user_id); const to = toInt(body.to_user_id);
    const fu = from ? userOf(from) : null; const tu = to ? userOf(to) : null;
    if (!fu) throw badRequest('Chọn người bàn giao');
    if (!tu) throw badRequest('Chọn người nhận bàn giao');
    if (from === to) throw badRequest('Người nhận phải khác người bàn giao');
    if (tu.status !== 'active') throw badRequest('Người nhận bàn giao đang bị vô hiệu hóa');
    if (tu.account_type === 'service') throw badRequest('Không bàn giao cho tài khoản dịch vụ');
    return { fu, tu };
  }
  /** Gọi móc nối của các module; mỗi module lỗi riêng không ảnh hưởng module khác. */
  async function runHooks(req, fu, tu, dryRun, only) {
    const out = [];
    for (const m of hooks()) {
      if (only && !only.includes(m.id)) continue;
      try {
        let r0 = await m.handover(ctx, { from: fu.id, to: tu.id, dryRun, actor: req.user });
        if (!Array.isArray(r0)) r0 = [r0];
        for (const x of r0.filter(Boolean)) out.push({ module: m.id, module_name: m.name || m.id, label: String(x.label || m.name || m.id).slice(0, 200), count: Number(x.count) || 0 });
        if (!r0.filter(Boolean).length) out.push({ module: m.id, module_name: m.name || m.id, label: m.name || m.id, count: 0 });
      } catch (e) {
        console.error(`[handover] ${m.id}:`, e);
        out.push({ module: m.id, module_name: m.name || m.id, label: m.name || m.id, count: 0, error: String(e.message || e).slice(0, 300) });
      }
    }
    return out;
  }
  r.get('/handover/hooks', need(P.handover), (req, res) => res.json(hooks().map((m) => ({ id: m.id, name: m.name || m.id }))));
  r.post('/handover/preview', need(P.handover), ah(async (req, res) => {
    const { fu, tu } = handoverInput(req.body || {});
    const results = await runHooks(req, fu, tu, true, null);
    res.json({ from: fu, to: tu, results, total: results.reduce((a, x) => a + x.count, 0) });
  }));
  r.post('/handover', need(P.handover), ah(async (req, res) => {
    const body = req.body || {};
    const { fu, tu } = handoverInput(body);
    const only = Array.isArray(body.modules) ? body.modules.map(String) : null;
    if (body.disable_account && fu.id === req.user.id) throw badRequest('Không thể tự vô hiệu hóa tài khoản của chính mình');
    const results = await runHooks(req, fu, tu, false, only);
    const total = results.reduce((a, x) => a + (x.error ? 0 : x.count), 0);
    let disabled = false;
    if (body.disable_account && fu.status === 'active') {
      const isAdminAcc = db.get(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'admin'`, fu.id);
      if (isAdminAcc && !rbac.isAdmin(req.user)) throw forbidden('Chỉ quản trị hệ thống được vô hiệu hóa tài khoản quản trị');
      db.run(`UPDATE users SET status = 'disabled', updated_at = ? WHERE id = ?`, t(), fu.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', fu.id);
      audit.log(req, 'user.disable', 'user', fu.id, `Vô hiệu hóa tài khoản ${fu.username} sau bàn giao công việc`);
      disabled = true;
    }
    const note = String(body.note || '').slice(0, 1000) || null;
    const id = db.insert('handover_logs', { from_user_id: fu.id, to_user_id: tu.id, actor_id: req.user.id, results: JSON.stringify(results), total, disabled_account: disabled ? 1 : 0, note, created_at: t() });
    audit.log(req, 'handover.execute', 'user', fu.id, `Bàn giao ${total} mục công việc của ${fu.full_name} cho ${tu.full_name}`, { log_id: id, results: results.map((x) => ({ module: x.module, label: x.label, count: x.count, error: x.error })) });
    if (total > 0) {
      notify.send([tu.id], {
        type: 'admin.handover', title: `Bạn nhận bàn giao ${total} mục công việc của ${fu.full_name}`,
        body: results.filter((x) => x.count && !x.error).map((x) => `${x.label}: ${x.count}`).join('; ').slice(0, 900),
        link: '/me', entity: 'user', entityId: fu.id, actorId: req.user.id, action: true,
      });
    }
    res.json({ id, results, total, disabled_account: disabled });
  }));
  r.get('/handover/logs', need(P.handover), (req, res) => {
    const { limit, offset } = paging(req.query, 30, 200);
    res.json({
      total: db.value('SELECT COUNT(*) FROM handover_logs'),
      items: db.all(`SELECT h.*, f.full_name AS from_name, o.full_name AS to_name, a.full_name AS actor_name FROM handover_logs h
                     LEFT JOIN users f ON f.id = h.from_user_id LEFT JOIN users o ON o.id = h.to_user_id LEFT JOIN users a ON a.id = h.actor_id
                     ORDER BY h.id DESC LIMIT ? OFFSET ?`, limit, offset).map((h) => ({ ...h, results: JSON.parse(h.results || '[]') })),
    });
  });

  // ============================================================ BÁO CÁO SỬ DỤNG HỆ THỐNG
  /** Ánh xạ tiền tố hành động nhật ký (task.create → task) sang module. */
  function moduleOfPrefix(p) {
    const ids = ctx.modules.map((m) => m.id);
    const alias = { auth: 'core', session: 'core', file: 'core', comment: 'core', settings: 'admin', user: 'admin', role: 'admin', department: 'admin', position: 'admin', holiday: 'admin', backup: 'admin', login_history: 'admin', group: 'admin', api_token: 'admin', webhook: 'admin', handover: 'admin', doc: 'docs' };
    if (alias[p] && (alias[p] === 'core' || ids.includes(alias[p]))) return alias[p];
    if (ids.includes(p)) return p;
    if (ids.includes(`${p}s`)) return `${p}s`;
    return ids.find((id) => id.startsWith(p) || p.startsWith(id)) || 'core';
  }
  const labelOf = (k) => (k === 'core' ? 'Lõi hệ thống (đăng nhập, tệp, bình luận)' : modName(k));
  function usage(q) {
    const td = ctx.today();
    const to = isDate(q.to) ? q.to : td;
    const from = isDate(q.from) ? q.from : ymd(new Date(parseD(to).getTime() - 29 * 86400000));
    if (from > to) throw badRequest('Ngày bắt đầu phải trước ngày kết thúc');
    const group = q.group === 'week' ? 'week' : 'day';
    const inactiveDays = Math.max(1, Math.min(3650, toInt(q.inactive_days) || 60));
    const R = [`${from} 00:00:00`, `${to} 23:59:59`];
    // Đăng nhập theo ngày / tuần
    const daily = db.all(`SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n, COUNT(DISTINCT user_id) AS users,
                            SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed
                          FROM login_history WHERE created_at BETWEEN ? AND ? GROUP BY d ORDER BY d`, ...R);
    const userDays = db.all(`SELECT DISTINCT substr(created_at, 1, 10) AS d, user_id FROM login_history WHERE success = 1 AND user_id IS NOT NULL AND created_at BETWEEN ? AND ?`, ...R);
    const buckets = new Map();
    const keyOf = (d) => (group === 'week' ? mondayOf(d) : d);
    for (let d = parseD(group === 'week' ? mondayOf(from) : from); ymd(d) <= to; d.setDate(d.getDate() + (group === 'week' ? 7 : 1))) {
      buckets.set(ymd(d), { period: ymd(d), logins: 0, failed: 0, users: new Set() });
    }
    for (const r0 of daily) { const b = buckets.get(keyOf(r0.d)); if (b) { b.logins += r0.n - (r0.failed || 0); b.failed += r0.failed || 0; } }
    for (const r0 of userDays) { const b = buckets.get(keyOf(r0.d)); if (b) b.users.add(r0.user_id); }
    const logins = [...buckets.values()].map((b) => ({ period: b.period, period_end: group === 'week' ? ymd(new Date(parseD(b.period).getTime() + 6 * 86400000)) : b.period, logins: b.logins, failed: b.failed, users: b.users.size }));
    const activeUsers = db.value(`SELECT COUNT(DISTINCT user_id) FROM login_history WHERE success = 1 AND created_at BETWEEN ? AND ?`, ...R);
    const totalUsers = db.value(`SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND status = 'active' AND COALESCE(account_type, 'staff') <> 'service'`);
    // Người dùng hoạt động theo module (từ nhật ký hoạt động)
    const acts = db.all(`SELECT CASE WHEN instr(action, '.') > 0 THEN substr(action, 1, instr(action, '.') - 1) ELSE action END AS p,
                           COUNT(*) AS n, user_id FROM audit_logs WHERE created_at BETWEEN ? AND ? AND user_id IS NOT NULL GROUP BY p, user_id`, ...R);
    const mods = new Map();
    for (const a of acts) {
      const k = moduleOfPrefix(a.p);
      const m = mods.get(k) || { key: k, label: labelOf(k), actions: 0, users: new Set() };
      m.actions += a.n; m.users.add(a.user_id);
      mods.set(k, m);
    }
    const modules = [...mods.values()].map((m) => ({ key: m.key, label: m.label, actions: m.actions, users: m.users.size })).sort((a, b) => b.users - a.users || b.actions - a.actions);
    // Tài khoản không hoạt động quá N ngày (chưa đăng nhập lần nào tính từ ngày tạo)
    const cutoff = ctx.now(new Date(Date.now() - inactiveDays * 86400000));
    const inactive = db.all(`SELECT u.id, u.username, u.full_name, u.last_login_at, u.created_at, COALESCE(u.account_type, 'staff') AS account_type, u.expires_at,
                               d.name AS department_name
                             FROM users u LEFT JOIN departments d ON d.id = u.department_id
                             WHERE u.deleted_at IS NULL AND u.status = 'active' AND COALESCE(u.account_type, 'staff') <> 'service' AND u.username <> 'admin'
                               AND COALESCE(u.last_login_at, u.created_at, '2000-01-01') < ?
                             ORDER BY COALESCE(u.last_login_at, '0'), u.full_name`, cutoff)
      .map((u) => ({ ...u, days: u.last_login_at ? Math.floor((Date.now() - new Date(u.last_login_at.replace(' ', 'T')).getTime()) / 86400000) : null }));
    // Dung lượng tệp
    const fileTotal = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NULL') || { n: 0, size: 0 };
    const deletedTotal = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NOT NULL') || { n: 0, size: 0 };
    const byEntity = db.all(`SELECT COALESCE(entity, '(chưa gắn)') AS entity, COUNT(*) AS n, COALESCE(SUM(size), 0) AS size FROM files WHERE deleted_at IS NULL GROUP BY entity`);
    const sm = new Map();
    for (const e of byEntity) {
      const k = e.entity === '(chưa gắn)' ? 'core' : moduleOfPrefix(String(e.entity).split(/[._:]/)[0]);
      const x = sm.get(k) || { key: k, label: k === 'core' ? 'Lõi (bình luận, tệp chưa gắn, ảnh)' : modName(k), files: 0, size: 0 };
      x.files += e.n; x.size += e.size; sm.set(k, x);
    }
    const storageModules = [...sm.values()].sort((a, b) => b.size - a.size);
    const topUploaders = db.all(`SELECT f.uploaded_by AS user_id, u.full_name, COUNT(*) AS files, COALESCE(SUM(f.size), 0) AS size
                                 FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.deleted_at IS NULL
                                 GROUP BY f.uploaded_by ORDER BY size DESC LIMIT 10`);
    const fsize = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
    let backupSize = 0;
    try {
      const walk = (dir) => { for (const n of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, n.name); if (n.isDirectory()) walk(p); else backupSize += fsize(p); } };
      walk(ctx.config.backupDir);
    } catch { /* bỏ qua */ }
    const dbSize = fsize(ctx.config.dbFile) + fsize(`${ctx.config.dbFile}-wal`);
    return {
      range: { from, to, group, inactive_days: inactiveDays },
      totals: { logins: logins.reduce((a, x) => a + x.logins, 0), failed: logins.reduce((a, x) => a + x.failed, 0), active_users: activeUsers, total_users: totalUsers, inactive: inactive.length },
      logins, modules, inactive,
      storage: { files: fileTotal.n, size: fileTotal.size, deleted_files: deletedTotal.n, deleted_size: deletedTotal.size, db_size: dbSize, backup_size: backupSize, by_module: storageModules, top_uploaders: topUploaders },
    };
  }
  r.get('/usage', need(P.usage), (req, res) => res.json(usage(req.query)));
  r.get('/usage/export', need(P.usage), (req, res) => {
    const u = usage(req.query);
    const mb = (b) => Math.round((Number(b) / 1048576) * 100) / 100;
    const sheets = [
      { name: u.range.group === 'week' ? 'Dang nhap theo tuan' : 'Dang nhap theo ngay', columns: [
        { label: u.range.group === 'week' ? 'Tuần từ ngày' : 'Ngày', key: 'period', type: 'date' }, { label: 'Đến ngày', key: 'period_end', type: 'date' },
        { label: 'Lượt đăng nhập thành công', key: 'logins', type: 'number' }, { label: 'Lượt thất bại', key: 'failed', type: 'number' },
        { label: 'Số người đăng nhập', key: 'users', type: 'number' }], rows: u.logins },
      { name: 'Hoat dong theo module', columns: [{ label: 'Phân hệ', key: 'label', width: 40 }, { label: 'Số người hoạt động', key: 'users', type: 'number' }, { label: 'Số thao tác', key: 'actions', type: 'number' }], rows: u.modules },
      { name: 'Khong hoat dong', columns: [
        { label: 'Tên đăng nhập', key: 'username' }, { label: 'Họ và tên', key: 'full_name', width: 28 }, { label: 'Phòng ban', key: 'department_name', width: 30 },
        { label: 'Loại tài khoản', value: (x) => KIND_LABEL[x.account_type] || x.account_type }, { label: 'Đăng nhập gần nhất', key: 'last_login_at' },
        { label: 'Số ngày không đăng nhập', key: 'days', type: 'number' }], rows: u.inactive },
      { name: 'Dung luong tep', columns: [{ label: 'Phân hệ', key: 'label', width: 40 }, { label: 'Số tệp', key: 'files', type: 'number' }, { label: 'Dung lượng (MB)', value: (x) => mb(x.size), type: 'number' }],
        rows: [...u.storage.by_module, { label: 'Tổng cộng tệp đang dùng', files: u.storage.files, size: u.storage.size },
          { label: 'Tệp đã xóa (chờ dọn)', files: u.storage.deleted_files, size: u.storage.deleted_size },
          { label: 'Cơ sở dữ liệu', files: null, size: u.storage.db_size }, { label: 'Bản sao lưu', files: null, size: u.storage.backup_size }] },
    ];
    audit.log(req, 'usage.export', 'usage', null, `Xuất báo cáo sử dụng hệ thống ${u.range.from} đến ${u.range.to}`);
    const buf = buildXlsx(sheets);
    const name = `bao-cao-su-dung-${u.range.from}-${u.range.to}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(buf);
  });

  // ============================================================ NGÀY LỄ: khai báo nhiều năm
  const PARTS = ['full', 'morning', 'afternoon']; const KINDS = ['holiday', 'makeup'];
  function upsertHoliday(h) {
    const cur = db.get('SELECT id FROM holidays WHERE date = ?', h.date);
    if (cur) { db.run('UPDATE holidays SET name = ?, part = ?, kind = ? WHERE id = ?', h.name, h.part, h.kind, cur.id); return 'updated'; }
    db.run('INSERT INTO holidays (date, name, part, kind) VALUES (?, ?, ?, ?)', h.date, h.name, h.part, h.kind);
    return 'created';
  }
  /** Khai báo hàng loạt: items [{date, name, part?, kind?}] hoặc text "YYYY-MM-DD; Tên; full|morning|afternoon; holiday|makeup" mỗi dòng. */
  r.post('/holidays/bulk', need(P.settings), ah(async (req, res) => {
    let items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length && typeof req.body.text === 'string') {
      items = req.body.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
        const [date, name, part, kind] = l.split(/[;\t|]/).map((x) => (x || '').trim());
        let d = date;
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date || '');
        if (m) d = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`; // dd/mm/yyyy
        const nn = unaccent(part || '');
        const kk = unaccent(kind || '');
        return { date: d, name, part: /sang|morning/.test(nn) ? 'morning' : /chieu|afternoon/.test(nn) ? 'afternoon' : 'full', kind: /makeup|lam bu|di lam/.test(kk) ? 'makeup' : 'holiday' };
      });
    }
    if (!items.length) throw badRequest('Chưa có dòng khai báo nào');
    if (items.length > 400) throw badRequest('Tối đa 400 dòng mỗi lần');
    const result = { created: 0, updated: 0, errors: [] };
    db.tx(() => {
      items.forEach((it, i) => {
        const date = String(it.date || '').slice(0, 10);
        const name = String(it.name || '').trim().slice(0, 200);
        // Ngày phải CÓ THẬT: 2040-02-30 khớp định dạng và parseD không trả NaN (JS cuộn sang 01/03),
        // nên thêm phép kiểm khứ hồi ymd(parseD(date)) === date (giống /holidays/copy) để loại ngày giả.
        if (!isDate(date) || isNaN(parseD(date)) || ymd(parseD(date)) !== date) { result.errors.push(`Dòng ${i + 1}: ngày không hợp lệ`); return; }
        if (!name) { result.errors.push(`Dòng ${i + 1}: thiếu tên ngày`); return; }
        const kind = KINDS.includes(it.kind) ? it.kind : 'holiday';
        const part = kind === 'makeup' ? 'full' : (PARTS.includes(it.part) ? it.part : 'full');
        result[upsertHoliday({ date, name, part, kind })]++;
      });
    });
    audit.log(req, 'holiday.bulk', 'holiday', null, `Khai báo hàng loạt ngày lễ: thêm ${result.created}, cập nhật ${result.updated}`);
    res.json(result);
  }));
  /** Sao chép các ngày đã chọn (giữ ngày, tháng) sang các năm khác — dùng cho ngày lễ dương lịch cố định. */
  r.post('/holidays/copy', need(P.settings), ah(async (req, res) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
    const years = [...new Set((Array.isArray(req.body.years) ? req.body.years : []).map(Number).filter((y) => y >= 2000 && y <= 2100))];
    if (!ids.length) throw badRequest('Chọn ít nhất một ngày để sao chép');
    if (!years.length) throw badRequest('Chọn năm cần sao chép tới');
    const src = db.all(`SELECT * FROM holidays WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
    const result = { created: 0, updated: 0, skipped: [] };
    db.tx(() => {
      for (const h of src) {
        for (const y of years) {
          const date = `${y}${h.date.slice(4)}`;
          if (date === h.date) continue;
          if (isNaN(parseD(date)) || ymd(parseD(date)) !== date) { result.skipped.push(`${h.name} (${y})`); continue; }
          result[upsertHoliday({ date, name: h.name, part: h.part || 'full', kind: h.kind || 'holiday' })]++;
        }
      }
    });
    audit.log(req, 'holiday.copy', 'holiday', null, `Sao chép ${src.length} ngày lễ sang năm ${years.join(', ')}: thêm ${result.created}, cập nhật ${result.updated}`);
    res.json(result);
  }));
}

module.exports = { platformRoutes, GUEST_BLOCKED_MODULES, routesOf };
