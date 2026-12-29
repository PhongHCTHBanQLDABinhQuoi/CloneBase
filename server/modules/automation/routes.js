'use strict';
/**
 * API module LIÊN KẾT TỰ ĐỘNG (mount tại /api/automation; mọi thao tác cần quyền automation.manage):
 *  meta (sự kiện, phép so sánh, hành động, mẫu luật, kênh tin nhắn, bảng dữ liệu), luật (tạo, sửa, bật/tắt, nhân bản, xóa,
 *  chạy thử, chạy thật với dữ liệu mẫu, xem khóa ký webhook), nhật ký thực thi (lọc, chi tiết, chạy lại khi lỗi), dữ liệu mẫu.
 */
const crypto = require('crypto');
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, now, unaccent } = require('../../core/http');
const C = require('./catalog');
const webhookHost = require('./webhook-host');

function buildRoutes(r, ctx, E) {
  const { db, rbac, audit, auth } = ctx;
  const T = () => now();
  const parseJson = (s, def) => { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } };
  r.use(auth.requirePerm(E.PERM));
  for (const p of ['id', 'runId']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));

  // ------------------------------------------------------------------ Chuẩn hóa luật
  const str = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').slice(0, max);
  function normRecipient(x, where) {
    if (!x || typeof x !== 'object' || !E.RECIPIENT_KINDS.includes(x.kind)) throw badRequest(`${where}: loại người nhận không hợp lệ`);
    const out = { kind: x.kind };
    if (x.kind === 'user') {
      out.id = toInt(x.id);
      if (!out.id || !db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', out.id)) throw badRequest(`${where}: cần chọn người dùng`);
    } else if (x.kind === 'dept') {
      out.id = toInt(x.id); out.scope = x.scope === 'head' ? 'head' : 'all';
      if (!out.id || !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', out.id)) throw badRequest(`${where}: cần chọn phòng`);
    } else if (x.kind === 'role') {
      out.code = String(x.code || '');
      if (!db.get('SELECT 1 FROM roles WHERE code = ?', out.code)) throw badRequest(`${where}: vai trò không hợp lệ`);
    } else {
      out.field = str(x.field, 120).trim();
      if (!out.field || /[{}]/.test(out.field)) throw badRequest(`${where}: cần nhập trường chứa người dùng (VD: actor_id, obj.created_by)`);
    }
    return out;
  }
  function normConditions(c) {
    const src = c && typeof c === 'object' ? c : {};
    const groups = Array.isArray(src.groups) ? src.groups : [];
    if (groups.length > 10) throw badRequest('Tối đa 10 nhóm điều kiện');
    return {
      match: src.match === 'any' ? 'any' : 'all',
      groups: groups.map((g, gi) => {
        const items = Array.isArray(g && g.items) ? g.items : [];
        if (items.length > 20) throw badRequest(`Nhóm ${gi + 1}: tối đa 20 điều kiện`);
        return {
          match: g && g.match === 'any' ? 'any' : 'all',
          items: items.map((it, ii) => {
            const field = str(it && it.field, 120).trim().replace(/^obj\./, '');
            if (!field || /[{}]/.test(field)) throw badRequest(`Nhóm ${gi + 1}, điều kiện ${ii + 1}: cần nhập tên trường`);
            const op = String((it && it.op) || '');
            if (!C.OPS[op]) throw badRequest(`Nhóm ${gi + 1}, điều kiện ${ii + 1}: phép so sánh không hợp lệ`);
            const value = ['empty', 'not_empty'].includes(op) ? '' : str(it && it.value, 500);
            if (['contains', 'not_contains', 'gt', 'lt', 'gte', 'lte'].includes(op) && !value.trim()) throw badRequest(`Nhóm ${gi + 1}, điều kiện ${ii + 1}: cần nhập giá trị so sánh`);
            return { source: it && it.source === 'object' ? 'object' : 'payload', field, op, value };
          }),
        };
      }),
    };
  }
  function normActions(list, user, existing = []) {
    if (!Array.isArray(list) || !list.length) throw badRequest('Cần ít nhất một hành động');
    if (list.length > 10) throw badRequest('Tối đa 10 hành động mỗi luật');
    return list.map((a, i) => {
      const where = `Hành động ${i + 1}`;
      const type = a && a.type;
      if (!C.ACTIONS[type]) throw badRequest(`${where}: loại hành động không hợp lệ`);
      const c = (a && a.config) || {};
      const id = a && /^[a-z0-9]{6,16}$/.test(String(a.id || '')) ? String(a.id) : crypto.randomBytes(5).toString('hex');
      let config;
      switch (type) {
        case 'create_task': {
          if (!ctx.tasksService) throw badRequest(`${where}: module Công việc chưa cài đặt`);
          if (!rbac.can(user, 'tasks.create')) throw forbidden(`${where}: bạn không có quyền giao việc nên không tạo được luật giao việc`);
          const title = str(c.title, 500).trim();
          if (!title) throw badRequest(`${where}: cần nhập tiêu đề công việc`);
          const due = c.due && typeof c.due === 'object' ? c.due : {};
          config = {
            title, description: str(c.description, 4000), assignee: normRecipient(c.assignee, `${where} (người chủ trì)`),
            due: due.kind === 'days' ? { kind: 'days', days: Math.max(0, Math.min(365, toInt(due.days) || 0)) } : (due.kind === 'var' && due.field ? { kind: 'var', field: str(due.field, 120).trim() } : { kind: 'none' }),
            priority: E.PRIORITIES.includes(c.priority) ? c.priority : 'normal',
            followers: (Array.isArray(c.followers) ? c.followers : []).slice(0, 20).map((x) => normRecipient(x, `${where} (người theo dõi)`)),
            require_approval: c.require_approval !== false,
          };
          break;
        }
        case 'notify': {
          const recipients = (Array.isArray(c.recipients) ? c.recipients : []).slice(0, 20).map((x) => normRecipient(x, `${where} (người nhận)`));
          if (!recipients.length) throw badRequest(`${where}: cần chọn người nhận`);
          const title = str(c.title, 300).trim();
          if (!title) throw badRequest(`${where}: cần nhập tiêu đề thông báo`);
          const link = str(c.link, 300).trim();
          if (link && !link.startsWith('/') && !link.startsWith('{{')) throw badRequest(`${where}: đường dẫn phải là đường dẫn trong hệ thống, bắt đầu bằng "/"`);
          config = { recipients, title, body: str(c.body, 1000), link };
          break;
        }
        case 'workflow': {
          if (!ctx.workflowService) throw badRequest(`${where}: module Quy trình chưa cài đặt`);
          if (!E.WF_OPS.includes(c.op)) throw badRequest(`${where}: chọn thao tác với phiếu quy trình`);
          config = { op: c.op, job: str(c.job || '{{id}}', 100).trim() || '{{id}}', note: str(c.note, 1000), reason: str(c.reason, 300), assignee: c.assignee && c.assignee.kind ? normRecipient(c.assignee, `${where} (người xử lý bước sau)`) : null };
          if (c.op === 'fail' && !config.reason.trim()) throw badRequest(`${where}: cần nhập lý do thất bại`);
          break;
        }
        case 'create_record': {
          if (!ctx.tablesService) throw badRequest(`${where}: module Bảng dữ liệu chưa cài đặt`);
          const tid = toInt(c.table_id);
          if (!tid || !ctx.tablesService.canEditTable(user, tid)) throw forbidden(`${where}: bạn cần quyền Biên tập trên bảng dữ liệu đã chọn`);
          const cols = ctx.tablesService.columns(tid);
          const values = (Array.isArray(c.values) ? c.values : []).slice(0, 100).map((v) => {
            const col = cols.find((x) => x.id === toInt(v && v.col_id));
            if (!col || col.type === 'formula' || col.type === 'file') throw badRequest(`${where}: cột không hợp lệ`);
            return { col_id: col.id, value: str(v.value, 2000) };
          }).filter((v) => v.value.trim());
          const primary = cols.find((x) => x.is_primary);
          if (primary && !values.some((v) => v.col_id === primary.id)) throw badRequest(`${where}: cần nhập giá trị cho cột "${primary.name}"`);
          config = { table_id: tid, values };
          break;
        }
        case 'chat': {
          if (!ctx.chatService) throw badRequest(`${where}: module Tin nhắn chưa cài đặt`);
          const cid = toInt(c.conversation_id);
          if (!cid || !ctx.chatService.isMember(user, cid)) throw forbidden(`${where}: bạn phải là thành viên của kênh tin nhắn đã chọn`);
          const body = str(c.body, 4000).trim();
          if (!body) throw badRequest(`${where}: cần nhập nội dung tin nhắn`);
          config = { conversation_id: cid, body };
          break;
        }
        case 'webhook': {
          const url = str(c.url, 500).trim();
          if (!E.webhookUrlOk(url)) throw badRequest(`${where}: địa chỉ webhook không hợp lệ (http:// hoặc https://, không kèm tài khoản)`);
          const prev = existing.find((x) => x.id === id && x.type === 'webhook');
          let secret = c.secret ? str(c.secret, 200).trim() : '';
          if (!secret && prev && prev.config && prev.config.secret) secret = prev.config.secret;
          if (!secret) secret = crypto.randomBytes(24).toString('hex');
          if (secret.length < 16) throw badRequest(`${where}: khóa ký tối thiểu 16 ký tự`);
          const fields = (Array.isArray(c.fields) ? c.fields : []).slice(0, 30).map((f) => {
            const k = str(f && f.key, 40).trim();
            if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) throw badRequest(`${where}: tên trường dữ liệu chỉ gồm chữ không dấu, số, dấu gạch dưới`);
            return { key: k, value: str(f.value, 1000) };
          });
          config = { url, secret, fields };
          break;
        }
        default: break;
      }
      return { id, type, config };
    });
  }
  const ruleSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên luật' },
    description: { type: 'string', max: 1000, label: 'Mô tả' },
    event: { type: 'enum', values: C.EVENTS.map((e) => e.name), required: true, label: 'Sự kiện' },
    enabled: { type: 'bool' },
    template_key: { type: 'string', max: 60 },
  };
  function normRule(body, user, existing = null) {
    const d = validate(body, ruleSchema, { partial: false });
    return {
      ...d, conditions: normConditions(body.conditions),
      actions: normActions(body.actions, user, existing ? parseJson(existing.actions, []) : []),
    };
  }
  /** Lúc lưu: máy chủ của mọi hành động webhook phải được phép (bộ máy còn kiểm lại lúc chạy). */
  async function assertHosts(actions) {
    for (const [i, a] of actions.entries()) {
      if (a.type !== 'webhook') continue;
      try { await webhookHost.check(db, a.config.url); } catch (e) { throw badRequest(`Hành động ${i + 1}: ${e.message}`); }
    }
  }
  const maskActions = (list) => (list || []).map((a) => (a.type === 'webhook' ? { ...a, config: { ...a.config, secret: '', secret_set: !!(a.config && a.config.secret) } } : a));
  const ruleOut = (x) => ({
    ...x, enabled: !!x.enabled, conditions: parseJson(x.conditions, { match: 'all', groups: [] }), actions: maskActions(parseJson(x.actions, [])),
    event_label: (C.EVENT_MAP.get(x.event) || {}).label || x.event, run_as_name: x.run_as ? (db.get('SELECT full_name FROM users WHERE id = ?', x.run_as) || {}).full_name : null,
  });
  const loadRule = (req) => {
    const x = db.get('SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!x) throw notFound('Không tìm thấy luật');
    return x;
  };

  // ------------------------------------------------------------------ META
  r.get('/meta', (req, res) => {
    let conversations = [];
    try { if (ctx.chatService) conversations = ctx.chatService.listConversations(req.user).filter((c) => c.kind === 'group').map((c) => ({ id: c.id, name: c.name })); } catch (_) { conversations = []; }
    let tables = [];
    try { if (ctx.tablesService) tables = ctx.tablesService.list(req.user).filter((t) => ctx.tablesService.canEditTable(req.user, t.id)).map((t) => ({ id: t.id, name: t.name })); } catch (_) { tables = []; }
    res.json({
      events: C.EVENTS.map((e) => {
        const o = C.objectFor(e.name);
        return { name: e.name, label: e.label, group: e.group, fields: e.fields, object: o && o.has(ctx) ? { label: o.label, fields: o.fields } : null };
      }),
      ops: C.OPS, actions: C.ACTIONS, max_depth: E.MAX_DEPTH,
      roles: db.all('SELECT code, name FROM roles ORDER BY id'),
      conversations, tables,
      has: { tasks: !!ctx.tasksService, workflow: !!ctx.workflowService, chat: !!ctx.chatService, tables: !!ctx.tablesService, can_task: rbac.can(req.user, 'tasks.create') },
      listen_mode: E.listenMode || 'on',
    });
  });
  r.get('/templates', (req, res) => res.json(C.templates(ctx)));
  r.get('/sample', (req, res) => {
    const ev = String(req.query.event || '');
    if (!C.EVENT_MAP.has(ev)) throw badRequest('Sự kiện không hợp lệ');
    const map = {
      'task.': ['tasks', 'SELECT id, title, assignee_id, assigner_id, department_id, priority, status, due_date FROM tasks WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'request.': ['request', 'SELECT id, code, title, type_id, type_name, requester_id, department_id, status FROM req_requests WHERE deleted_at IS NULL AND status <> \'draft\' ORDER BY id DESC LIMIT 1'],
      'workflow.': ['workflow', 'SELECT id, code, title, template_id, status, created_by, assignee_id FROM wf_jobs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'docs.incoming.': ['doc', 'SELECT id, number, symbol, issuer, summary AS title, urgency FROM doc_incoming WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'docs.outgoing.': ['doc', 'SELECT id, number, symbol, summary AS title FROM doc_outgoing WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'esign.': ['esign', 'SELECT id, code, title FROM esign_docs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'timeoff.': ['timeoff', 'SELECT id, user_id, type_name, from_date, to_date, days FROM to_requests WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'meeting.': ['meeting', 'SELECT id, title, start_at, end_at, chair_id FROM mt_meetings WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1'],
      'tables.record.': ['tables', 'SELECT r.id, r.label AS title, r.table_id, t.name AS table_name, r.source FROM tbl_records r JOIN tbl_tables t ON t.id = r.table_id WHERE r.deleted_at IS NULL ORDER BY r.id DESC LIMIT 1'],
    };
    const k = Object.keys(map).find((p) => ev.startsWith(p));
    let row = null;
    if (k) { try { row = db.get(map[k][1]); } catch (_) { row = null; } }
    const out = { id: row ? row.id : 1, type: ev.split('.').slice(0, -1).join('.'), title: row && row.title ? row.title : 'Dữ liệu mẫu', actor_id: req.user.id, ...(row || {}) };
    if (ev === 'task.status') { out.from = 'doing'; out.to = 'done'; }
    if (ev === 'tables.record.created' && !out.source) out.source = 'app';
    res.json(E.sanitize(out));
  });

  // ------------------------------------------------------------------ LUẬT
  r.get('/rules', (req, res) => {
    const q = unaccent(String(req.query.q || '').trim());
    const rows = db.all('SELECT * FROM auto_rules WHERE deleted_at IS NULL ORDER BY enabled DESC, id DESC').map(ruleOut)
      .filter((x) => (!q || unaccent(`${x.name} ${x.description || ''} ${x.event_label}`).includes(q))
        && (!req.query.event || x.event === req.query.event)
        && (req.query.enabled === undefined || req.query.enabled === '' || String(x.enabled ? 1 : 0) === String(req.query.enabled)));
    res.json(rows);
  });
  r.post('/rules', ah(async (req, res) => {
    const d = normRule(req.body, req.user);
    await assertHosts(d.actions);
    if ((db.value('SELECT COUNT(*) FROM auto_rules WHERE deleted_at IS NULL') || 0) >= 500) throw badRequest('Tối đa 500 luật');
    const t = T();
    const id = db.insert('auto_rules', {
      name: d.name, description: d.description || null, event: d.event, conditions: JSON.stringify(d.conditions), actions: JSON.stringify(d.actions),
      enabled: d.enabled === 0 ? 0 : 1, run_as: req.user.id, template_key: d.template_key || null,
      created_by: req.user.id, updated_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'automation.rule.create', 'automation_rule', id, `Tạo luật tự động: ${d.name}`, { event: d.event, actions: d.actions.map((a) => a.type) });
    res.json({ id });
  }));
  r.get('/rules/:id', (req, res) => {
    const x = loadRule(req);
    const out = ruleOut(x);
    out.created_by_name = x.created_by ? (db.get('SELECT full_name FROM users WHERE id = ?', x.created_by) || {}).full_name : null;
    out.updated_by_name = x.updated_by ? (db.get('SELECT full_name FROM users WHERE id = ?', x.updated_by) || {}).full_name : null;
    const ra = E.runAsUser(x);
    out.run_as_ok = !ra.error; out.run_as_error = ra.error || null;
    res.json(out);
  });
  r.put('/rules/:id', ah(async (req, res) => {
    const x = loadRule(req);
    const d = normRule(req.body, req.user, x);
    await assertHosts(d.actions);
    db.update('auto_rules', x.id, {
      name: d.name, description: d.description || null, event: d.event, conditions: JSON.stringify(d.conditions), actions: JSON.stringify(d.actions),
      enabled: d.enabled === undefined ? undefined : (d.enabled ? 1 : 0), run_as: req.user.id, updated_by: req.user.id, updated_at: T(),
    });
    audit.log(req, 'automation.rule.update', 'automation_rule', x.id, `Sửa luật tự động: ${d.name}${x.run_as !== req.user.id ? ' (đổi người chạy luật)' : ''}`, { event: d.event, actions: d.actions.map((a) => a.type) });
    res.json({ ok: true });
  }));
  r.post('/rules/:id/toggle', ah(async (req, res) => {
    const x = loadRule(req);
    const enabled = req.body && req.body.enabled !== undefined ? !!req.body.enabled : !x.enabled;
    if (enabled) { const ra = E.runAsUser(x); if (ra.error) throw badRequest(`${ra.error}. Hãy mở luật, kiểm tra rồi lưu lại để chạy dưới danh nghĩa của bạn.`); }
    db.run('UPDATE auto_rules SET enabled = ?, updated_at = ? WHERE id = ?', enabled ? 1 : 0, T(), x.id);
    audit.log(req, enabled ? 'automation.rule.enable' : 'automation.rule.disable', 'automation_rule', x.id, `${enabled ? 'Bật' : 'Tắt'} luật tự động: ${x.name}`);
    res.json({ ok: true, enabled });
  }));
  r.post('/rules/:id/duplicate', ah(async (req, res) => {
    const x = loadRule(req);
    // Nhân bản: kiểm lại hành động với quyền của người nhân bản (luật mới chạy dưới danh nghĩa người này), luôn tắt để xem lại
    const actions = normActions(parseJson(x.actions, []).map((a) => ({ ...a, id: undefined, config: a.type === 'webhook' ? { ...a.config } : a.config })), req.user, []);
    await assertHosts(actions);
    const t = T();
    const id = db.insert('auto_rules', {
      name: `${x.name} (bản sao)`.slice(0, 200), description: x.description, event: x.event, conditions: x.conditions, actions: JSON.stringify(actions),
      enabled: 0, run_as: req.user.id, template_key: x.template_key, created_by: req.user.id, updated_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'automation.rule.duplicate', 'automation_rule', id, `Nhân bản luật tự động: ${x.name}`);
    res.json({ id });
  }));
  r.delete('/rules/:id', ah(async (req, res) => {
    const x = loadRule(req);
    db.run('UPDATE auto_rules SET deleted_at = ?, enabled = 0 WHERE id = ?', T(), x.id);
    audit.log(req, 'automation.rule.delete', 'automation_rule', x.id, `Xóa luật tự động: ${x.name}`);
    res.json({ ok: true });
  }));
  r.get('/rules/:id/secret', (req, res) => {
    const x = loadRule(req);
    const a = parseJson(x.actions, []).find((y) => y.id === String(req.query.action || '') && y.type === 'webhook');
    if (!a) throw notFound('Không tìm thấy hành động webhook');
    audit.log(req, 'automation.rule.secret', 'automation_rule', x.id, `Xem khóa ký webhook của luật: ${x.name}`);
    res.json({ secret: a.config.secret });
  });
  // Chạy thử luật chưa lưu (không thực hiện hành động)
  r.post('/test', ah(async (req, res) => {
    const d = normRule(req.body.rule || {}, req.user);
    await assertHosts(d.actions);
    const rule = { id: 0, name: d.name, event: d.event, run_as: req.user.id, conditions: JSON.stringify(d.conditions), actions: JSON.stringify(d.actions) };
    res.json(await E.test(rule, d.event, req.body.payload || {}, req.user));
  }));
  // Chạy thử luật đã lưu; execute = true: chạy thật với dữ liệu mẫu (ghi nhật ký)
  r.post('/rules/:id/test', ah(async (req, res) => {
    const x = loadRule(req);
    const exec = req.body && (req.body.execute === true || req.body.execute === 1);
    const out = await E.test(x, x.event, (req.body && req.body.payload) || {}, req.user, { execute: exec });
    if (exec) audit.log(req, 'automation.rule.run', 'automation_rule', x.id, `Chạy thủ công luật tự động: ${x.name}`);
    res.json(out);
  }));

  // ------------------------------------------------------------------ NHẬT KÝ THỰC THI
  r.get('/runs', (req, res) => {
    const base = ['1=1']; const bp = [];
    if (req.query.rule_id) { base.push('x.rule_id = ?'); bp.push(toInt(req.query.rule_id)); }
    if (req.query.event) { base.push('x.event = ?'); bp.push(String(req.query.event)); }
    if (req.query.from) { base.push('x.started_at >= ?'); bp.push(`${String(req.query.from).slice(0, 10)} 00:00:00`); }
    if (req.query.to) { base.push('x.started_at <= ?'); bp.push(`${String(req.query.to).slice(0, 10)} 23:59:59`); }
    const where = [...base]; const params = [...bp];
    if (req.query.status) { where.push('x.status = ?'); params.push(String(req.query.status)); }
    const { page, size, offset } = paging(req.query, 30, 200);
    const total = db.value(`SELECT COUNT(*) FROM auto_runs x WHERE ${where.join(' AND ')}`, ...params);
    const rows = db.all(`SELECT x.id, x.rule_id, x.rule_name, x.event, x.depth, x.status, x.reason, x.trigger, x.retry_of, x.retried_at, x.started_at, x.finished_at, x.duration_ms,
                         u.full_name AS run_as_name FROM auto_runs x LEFT JOIN users u ON u.id = x.run_as
                         WHERE ${where.join(' AND ')} ORDER BY x.id DESC LIMIT ? OFFSET ?`, ...params, size, offset)
      .map((x) => ({ ...x, event_label: (C.EVENT_MAP.get(x.event) || {}).label || x.event }));
    const counts = Object.fromEntries(db.all(`SELECT status, COUNT(*) AS n FROM auto_runs x WHERE ${base.join(' AND ')} GROUP BY status`, ...bp).map((c) => [c.status, c.n]));
    res.json({ total, page, size, rows, counts });
  });
  r.get('/runs/:runId', (req, res) => {
    const x = db.get(`SELECT x.*, u.full_name AS run_as_name, tb.full_name AS triggered_by_name FROM auto_runs x LEFT JOIN users u ON u.id = x.run_as
                      LEFT JOIN users tb ON tb.id = x.triggered_by WHERE x.id = ?`, toInt(req.params.runId));
    if (!x) throw notFound('Không tìm thấy lần chạy');
    const retries = db.all('SELECT id, status, started_at FROM auto_runs WHERE retry_of = ? ORDER BY id', x.id);
    res.json({
      ...x, payload: parseJson(x.payload, {}), chain: parseJson(x.chain, []), results: parseJson(x.results, []), retries,
      event_label: (C.EVENT_MAP.get(x.event) || {}).label || x.event,
      chain_names: parseJson(x.chain, []).map((id) => (db.get('SELECT name FROM auto_rules WHERE id = ?', id) || {}).name || `#${id}`),
      rule_exists: !!db.get('SELECT 1 FROM auto_rules WHERE id = ? AND deleted_at IS NULL', x.rule_id),
    });
  });
  r.post('/runs/:runId/retry', ah(async (req, res) => {
    const x = db.get('SELECT * FROM auto_runs WHERE id = ?', toInt(req.params.runId));
    if (!x) throw notFound('Không tìm thấy lần chạy');
    const out = await E.retry(x, req.user);
    audit.log(req, 'automation.run.retry', 'automation_rule', x.rule_id, `Chạy lại luật tự động “${x.rule_name}” (lần chạy #${x.id})`);
    res.json(out);
  }));
}

module.exports = { buildRoutes };
