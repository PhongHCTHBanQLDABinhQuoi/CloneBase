'use strict';
/**
 * Bộ máy LIÊN KẾT TỰ ĐỘNG: nghe sự kiện liên module → lọc luật theo điều kiện → chạy hành động dưới danh nghĩa người lưu luật.
 *
 *  - Nghe: ctx.events.onAny(fn(name, payload)) nếu lõi có; nếu chưa có thì ctx.events.on cho từng tên sự kiện chuẩn.
 *  - Chống vòng lặp: chuỗi luật đang chạy được giữ trong AsyncLocalStorage; sự kiện phát sinh từ hành động của luật
 *    mang theo độ sâu + danh sách luật trong chuỗi. Độ sâu tối đa 3; luật không bị kích hoạt lại bởi chính hành động của nó.
 *  - Không vượt quyền: người chạy là người lưu luật gần nhất (run_as); kiểm lại còn hoạt động, còn quyền automation.manage,
 *    xem được đối tượng của sự kiện (nếu không: bỏ qua, chỉ đếm); từng hành động gọi dịch vụ với quyền của người đó.
 *  - Nhật ký thực thi: thành công / lỗi / một phần / bỏ qua, lý do, payload rút gọn; chạy lại các hành động lỗi.
 */
const crypto = require('crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { badRequest, forbidden, notFound, now, today, unaccent } = require('../../core/http');
const C = require('./catalog');
const webhookHost = require('./webhook-host');

const PERM = 'automation.manage';
const MAX_DEPTH = 3;
const MAX_PAYLOAD = 8000;
const RECIPIENT_KINDS = ['user', 'dept', 'role', 'var', 'var_head', 'var_leader', 'var_dept'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const WF_OPS = ['advance', 'rollback', 'fail', 'complete'];

class ActionError extends Error {}

const isPrim = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const trunc = (s, n) => (typeof s === 'string' && s.length > n ? `${s.slice(0, n - 1)}…` : s);
const parseJson = (s, def) => { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } };

/** Làm sạch payload sự kiện: chỉ giữ giá trị đơn giản, làm phẳng một cấp đối tượng lồng, bỏ khóa nhạy cảm và đối tượng người dùng. */
function sanitize(p) {
  const out = {};
  if (!p || typeof p !== 'object') return out;
  for (const [k, v] of Object.entries(p)) {
    if (C.SENSITIVE.test(k)) continue;
    if (isPrim(v)) { out[k] = trunc(v, 1000); continue; }
    if (Array.isArray(v)) { out[k] = v.filter(isPrim).slice(0, 50).map((x) => trunc(x, 200)); continue; }
    if (v instanceof Date) { out[k] = v.toISOString(); continue; }
    if (typeof v === 'object') {
      const isUser = v.perms instanceof Set || k === 'user' || k === 'actor';
      if (isUser) {
        if (v.id && out.actor_id === undefined) out.actor_id = v.id;
        if (v.full_name && out.actor_name === undefined) out.actor_name = trunc(String(v.full_name), 120);
        continue;
      }
      for (const [k2, v2] of Object.entries(v)) {
        if (C.SENSITIVE.test(k2) || !isPrim(v2)) continue;
        if (['data', 'fields', 'description', 'minutes', 'agenda', 'search_text'].includes(k2)) continue;
        out[`${k}.${k2}`] = trunc(v2, 500);
      }
    }
  }
  // Payload kiểu cũ { task, from, to, user }: suy ra id, title từ đối tượng lồng đầu tiên
  if (out.id === undefined) { const k = Object.keys(out).find((x) => /^[a-z_]+\.id$/.test(x)); if (k) out.id = out[k]; }
  if (out.title === undefined) { const k = Object.keys(out).find((x) => /^[a-z_]+\.title$/.test(x)); if (k) out.title = out[k]; }
  let s = JSON.stringify(out);
  if (s.length > MAX_PAYLOAD) {
    for (const k of Object.keys(out)) if (typeof out[k] === 'string' && out[k].length > 120) out[k] = trunc(out[k], 120);
    s = JSON.stringify(out);
    while (s.length > MAX_PAYLOAD) { const ks = Object.keys(out); delete out[ks[ks.length - 1]]; s = JSON.stringify(out); }
  }
  return out;
}

/** Làm phẳng hàng CSDL của đối tượng: giá trị đơn giản, data.* (trường động), values.* (bảng dữ liệu); bỏ khóa nhạy cảm. */
function flattenObject(row) {
  const out = {};
  if (!row || typeof row !== 'object') return out;
  for (const [k, v] of Object.entries(row)) {
    if (C.SENSITIVE.test(k)) continue;
    if (k === 'data' || k === 'values') {
      const d = typeof v === 'string' ? parseJson(v, null) : v;
      if (d && typeof d === 'object' && !Array.isArray(d)) {
        for (const [k2, v2] of Object.entries(d)) {
          if (C.SENSITIVE.test(k2)) continue;
          if (isPrim(v2)) out[`${k}.${k2}`] = trunc(v2, 1000);
          else if (Array.isArray(v2)) out[`${k}.${k2}`] = v2.filter(isPrim).slice(0, 50);
          else if (v2 && typeof v2 === 'object' && v2.label !== undefined) out[`${k}.${k2}`] = trunc(String(v2.label), 500);
        }
      }
      continue;
    }
    if (k === 'raw' || k === 'fields') continue;
    if (isPrim(v)) out[k] = trunc(v, 1000);
    else if (Array.isArray(v)) out[k] = v.filter(isPrim).slice(0, 50);
  }
  return out;
}

const getPath = (o, path) => {
  if (!o) return undefined;
  if (Object.prototype.hasOwnProperty.call(o, path)) return o[path];
  let cur = o;
  for (const part of String(path).split('.')) { if (cur === null || cur === undefined || typeof cur !== 'object') return undefined; cur = cur[part]; }
  return cur;
};
const norm = (v) => unaccent(String(v ?? '')).replace(/\s+/g, ' ').trim();
const toNum = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null));
const isEmptyV = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

function compare(op, actual, expected) {
  if (op === 'empty') return isEmptyV(actual);
  if (op === 'not_empty') return !isEmptyV(actual);
  if (Array.isArray(actual)) {
    const has = (fn) => actual.some(fn);
    if (op === 'eq') return has((a) => compare('eq', a, expected));
    if (op === 'neq') return !has((a) => compare('eq', a, expected));
    if (op === 'contains') return has((a) => compare('contains', a, expected));
    if (op === 'not_contains') return !has((a) => compare('contains', a, expected));
    return false;
  }
  const a = toNum(actual); const e = toNum(expected);
  switch (op) {
    case 'eq': return a !== null && e !== null ? a === e : norm(actual) === norm(expected);
    case 'neq': return a !== null && e !== null ? a !== e : norm(actual) !== norm(expected);
    case 'contains': return norm(expected) !== '' && norm(actual).includes(norm(expected));
    case 'not_contains': return !(norm(expected) !== '' && norm(actual).includes(norm(expected)));
    case 'gt': case 'lt': case 'gte': case 'lte': {
      let x; let y;
      if (a !== null && e !== null) { x = a; y = e; } else if (/^\d{4}-\d{2}-\d{2}/.test(String(actual || '')) && /^\d{4}-\d{2}-\d{2}/.test(String(expected || ''))) { x = String(actual); y = String(expected); } else return false;
      return op === 'gt' ? x > y : op === 'lt' ? x < y : op === 'gte' ? x >= y : x <= y;
    }
    default: return false;
  }
}

function makeEngine(ctx) {
  const { db, rbac, notify } = ctx;
  const als = new AsyncLocalStorage();
  const T = () => now();
  let throttle = { at: Date.now(), n: 0 };

  const userName = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || '' : '');
  const activeUserIds = (ids) => {
    const list = [...new Set(ids.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 1000);
    if (!list.length) return [];
    return db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (${list.map(() => '?').join(',')})`, ...list).map((r) => r.id);
  };

  // ---------------------------------------------------------------- Đối tượng, phạm vi biến
  function loadObject(eventName, payload, user) {
    const def = C.objectFor(eventName);
    if (!def || !def.has(ctx) || payload.id === undefined || payload.id === null) return { status: 'none', def, obj: null };
    let row = null;
    try { row = def.load(ctx, payload); } catch (_) { row = null; }
    if (!row) return { status: 'missing', def, obj: null };
    let ok = false;
    try { ok = !!def.canView(ctx, user, row); } catch (_) { ok = false; }
    if (!ok) return { status: 'denied', def, obj: null };
    let flat = flattenObject(row);
    if (def.pick) flat = Object.fromEntries(Object.entries(flat).filter(([k]) => def.pick.includes(k)));
    return { status: 'ok', def, obj: flat, link: def.link(row, payload) };
  }
  function buildScope(rule, eventName, payload, objInfo) {
    const ev = C.EVENT_MAP.get(eventName);
    const def = objInfo.def;
    let link = objInfo.link || '';
    if (!link && def && payload.id && def.prefix !== 'tables.record.') { try { link = def.link({ id: payload.id, table_id: payload.table_id }, payload); } catch (_) { link = ''; } }
    if (!link && def && def.prefix === 'tables.record.' && payload.table_id) link = `/tables/${payload.table_id}?record=${payload.id}`;
    return {
      payload, obj: objInfo.obj, objStatus: objInfo.status, event: eventName, event_label: ev ? ev.label : eventName,
      rule_id: rule.id, rule_name: rule.name, link, today: today(), now: T(),
      actor_name: payload.actor_name || userName(payload.actor_id),
    };
  }
  function valueOf(scope, field) {
    const f = String(field || '').trim();
    if (f.startsWith('obj.')) return scope.obj ? getPath(scope.obj, f.slice(4)) : undefined;
    if (['event', 'event_label', 'rule_id', 'rule_name', 'link', 'today', 'now', 'actor_name'].includes(f)) return scope[f];
    return getPath(scope.payload, f);
  }
  const fmtDate = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || '')); return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : String(s ?? ''); };
  /** Thay biến mẫu {{truong}}, {{obj.truong}}, bộ lọc |name (tên người theo id), |date (ngày/tháng/năm). */
  function render(tpl, scope, max = 4000) {
    return String(tpl ?? '').replace(/\{\{\s*([^{}|\s]+)\s*(?:\|\s*([a-z]+)\s*)?\}\}/g, (m, field, filter) => {
      let v = valueOf(scope, field);
      if (v === undefined || v === null) return '';
      if (filter === 'name') v = (Array.isArray(v) ? v : [v]).map((x) => userName(Number(x)) || x).join(', ');
      else if (filter === 'date') v = fmtDate(v);
      else if (Array.isArray(v)) v = v.join(', ');
      return String(v);
    }).slice(0, max);
  }

  // ---------------------------------------------------------------- Điều kiện
  function evalConditions(cond, scope) {
    const c = cond && typeof cond === 'object' ? cond : { match: 'all', groups: [] };
    const groups = Array.isArray(c.groups) ? c.groups : [];
    const details = [];
    const gres = groups.map((g, gi) => {
      const items = Array.isArray(g.items) ? g.items : [];
      const r = items.map((it, ii) => {
        let ok; let actual;
        if (it.source === 'object' && !scope.obj) { ok = false; actual = '(không đọc được đối tượng)'; } else {
          actual = valueOf(scope, it.source === 'object' ? `obj.${it.field}` : it.field);
          ok = compare(it.op, actual, it.value);
        }
        details.push({ group: gi, item: ii, source: it.source, field: it.field, op: it.op, value: it.value, actual: Array.isArray(actual) ? actual.join(', ') : trunc(actual === undefined ? '' : String(actual ?? ''), 200), ok });
        return ok;
      });
      if (!items.length) return true;
      return g.match === 'any' ? r.some(Boolean) : r.every(Boolean);
    });
    const matched = !groups.length ? true : (c.match === 'any' ? gres.some(Boolean) : gres.every(Boolean));
    return { matched, details, groups: gres };
  }

  // ---------------------------------------------------------------- Người nhận / người được giao
  function resolveUsers(list, scope) {
    const out = [];
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || !RECIPIENT_KINDS.includes(r.kind)) continue;
      const vals = () => { const v = valueOf(scope, r.field); return (Array.isArray(v) ? v : [v]).map(Number).filter((x) => Number.isInteger(x) && x > 0); };
      switch (r.kind) {
        case 'user': if (r.id) out.push(Number(r.id)); break;
        case 'dept': {
          const d = db.get('SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL', r.id);
          if (!d) break;
          if (r.scope === 'head') { const h = d.head_user_id || d.deputy_user_id || d.leader_user_id; if (h) out.push(h); } else {
            const ids = [...rbac.withDescendants([d.id])];
            out.push(...db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN (${ids.map(() => '?').join(',')})`, ...ids).map((u) => u.id));
          }
          break;
        }
        case 'role': out.push(...rbac.usersWithRole(String(r.code || ''))); break;
        case 'var': out.push(...vals()); break;
        case 'var_head': for (const u of vals()) { const h = rbac.deptHeadOf(u); if (h) out.push(h); } break;
        case 'var_leader': for (const u of vals()) { const h = rbac.deptLeaderOf(u); if (h && h !== u) out.push(h); } break;
        case 'var_dept': for (const d of vals()) { const x = db.get('SELECT head_user_id, deputy_user_id FROM departments WHERE id = ?', d); if (x && (x.head_user_id || x.deputy_user_id)) out.push(x.head_user_id || x.deputy_user_id); } break;
        default: break;
      }
    }
    return activeUserIds(out).slice(0, 500);
  }

  // ---------------------------------------------------------------- Hành động
  const OTHER_REASON = 'Khác';
  async function doAction(rule, user, scope, action, ctxRun) {
    const cfg = action.config || {};
    switch (action.type) {
      case 'create_task': {
        if (!ctx.tasksService) throw new ActionError('Module Công việc chưa sẵn sàng');
        if (!rbac.can(user, 'tasks.create')) throw new ActionError(`${user.full_name} không có quyền giao việc (tasks.create)`);
        const title = render(cfg.title, scope, 500).trim();
        if (!title) throw new ActionError('Tiêu đề công việc trống sau khi thay biến');
        const assignee = resolveUsers([cfg.assignee], scope)[0];
        if (!assignee) throw new ActionError('Không xác định được người chủ trì công việc (người/phòng/biến đã chọn không có người đang hoạt động)');
        let due = null;
        const dueCfg = cfg.due || {};
        if (dueCfg.kind === 'days' && Number(dueCfg.days) >= 0) due = ctx.calendar.addWorkingDays(today(), Math.min(365, Number(dueCfg.days) || 0));
        if (dueCfg.kind === 'var') {
          const v = String(valueOf(scope, dueCfg.field) || '');
          const m = /^(\d{4}-\d{2}-\d{2})/.exec(v) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
          if (m) due = m.length === 4 ? `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` : m[1];
        }
        const followers = resolveUsers(cfg.followers || [], scope).filter((x) => x !== assignee);
        const id = db.tx(() => ctx.tasksService.create(user, {
          title, description: render(cfg.description, scope, 4000) || null, assignee_id: assignee, due_date: due,
          priority: PRIORITIES.includes(cfg.priority) ? cfg.priority : 'normal', followers, require_approval: cfg.require_approval === false ? 0 : 1,
          source_type: 'automation', source_id: rule.id,
        }));
        return { message: `Đã tạo công việc #${id} giao ${userName(assignee)}${due ? `, hạn ${fmtDate(due)}` : ''}`, ref: { type: 'task', id, link: `/tasks/${id}` } };
      }
      case 'notify': {
        const ids = resolveUsers(cfg.recipients, scope);
        if (!ids.length) throw new ActionError('Không xác định được người nhận thông báo');
        const title = render(cfg.title, scope, 300).trim();
        if (!title) throw new ActionError('Tiêu đề thông báo trống sau khi thay biến');
        let link = render(cfg.link, scope, 300).trim() || scope.link || null;
        if (link && !link.startsWith('/')) link = scope.link || null;
        const n = notify.send(ids, {
          type: 'automation.notify', title, body: render(cfg.body, scope, 1000) || null, link,
          entity: scope.obj && C.objectFor(scope.event) ? C.objectFor(scope.event).entity : null, entityId: scope.payload.id || null,
          actorId: user.id, includeActor: true,
        });
        return { message: `Đã gửi thông báo tới ${n} người` };
      }
      case 'workflow': {
        const ws = ctx.workflowService;
        if (!ws || typeof ws.get !== 'function') throw new ActionError('Module Quy trình chưa sẵn sàng');
        const jobId = Number(render(cfg.job || '{{id}}', scope, 30));
        const job = Number.isInteger(jobId) && jobId > 0 ? ws.get(jobId) : null;
        if (!job) throw new ActionError(`Không tìm thấy phiếu quy trình #${jobId || ''}`);
        if (typeof ws.canView === 'function' && !ws.canView(user, job)) throw new ActionError(`${user.full_name} không có quyền xem phiếu ${job.code || `#${job.id}`}`);
        const note = render(cfg.note, scope, 1000) || `Tự động theo luật “${rule.name}”`;
        const assigneeId = cfg.assignee ? resolveUsers([cfg.assignee], scope)[0] || null : null;
        let after;
        if (cfg.op === 'advance') {
          const fn = typeof ws.advance === 'function' ? ws.advance : ws.forward;
          if (typeof fn !== 'function') throw new ActionError('Dịch vụ quy trình chưa có hàm chuyển bước');
          after = db.tx(() => fn(user, job, { note, assignee_id: assigneeId || undefined }));
        } else if (cfg.op === 'rollback') {
          const fn = typeof ws.rollback === 'function' ? ws.rollback : ws.back;
          if (typeof fn !== 'function') throw new ActionError('Dịch vụ quy trình chưa có hàm trả về bước trước');
          after = db.tx(() => fn(user, job, { note }));
        } else if (cfg.op === 'complete') {
          if (typeof ws.advance === 'function') {
            if (typeof ws.nextStepOf === 'function' && ws.nextStepOf(job)) throw new ActionError(`Phiếu ${job.code || `#${job.id}`} chưa ở bước kết thúc nên chưa hoàn thành được`);
            after = db.tx(() => ws.advance(user, job, { note, complete_if_last: true }));
          } else if (typeof ws.complete === 'function') after = db.tx(() => ws.complete(user, job, { note }));
          else throw new ActionError('Dịch vụ quy trình chưa có hàm hoàn thành');
        } else if (cfg.op === 'fail') {
          if (typeof ws.fail !== 'function') throw new ActionError('Dịch vụ quy trình chưa có hàm đánh dấu thất bại');
          let reason = render(cfg.reason, scope, 300).trim() || OTHER_REASON;
          let failNote = note;
          try {
            const tpl = typeof ws.getTplAny === 'function' ? ws.getTplAny(job.template_id) : null;
            const reasons = (tpl && tpl.fail_reasons) || [];
            if (reasons.length && !reasons.includes(reason) && reason !== OTHER_REASON) { failNote = `${reason}. ${note}`; reason = OTHER_REASON; }
          } catch (_) { /* dùng nguyên lý do */ }
          after = db.tx(() => ws.fail(user, job, { reason, note: failNote }));
        } else throw new ActionError('Thao tác quy trình không hợp lệ');
        const label = { advance: 'chuyển bước', rollback: 'trả về bước trước', complete: 'hoàn thành', fail: 'đánh dấu thất bại' }[cfg.op];
        return { message: `Đã ${label} phiếu ${job.code || `#${job.id}`}${after && after.status ? ` (trạng thái: ${after.status})` : ''}`, ref: { type: 'workflow_job', id: job.id, link: `/workflow/jobs/${job.id}` } };
      }
      case 'create_record': {
        if (!ctx.tablesService) throw new ActionError('Module Bảng dữ liệu chưa sẵn sàng');
        const values = {};
        for (const v of Array.isArray(cfg.values) ? cfg.values : []) {
          const val = render(v.value, scope, 20000);
          if (val !== '') values[`c${Number(v.col_id)}`] = val;
        }
        const id = ctx.tablesService.createRecord(Number(cfg.table_id), values, user, { source: 'automation', note: `Tạo bởi luật tự động “${rule.name}”` });
        return { message: `Đã tạo bản ghi #${id} trong bảng dữ liệu`, ref: { type: 'tables_record', id, link: `/tables/${cfg.table_id}?record=${id}` } };
      }
      case 'chat': {
        if (!ctx.chatService || typeof ctx.chatService.sendMessage !== 'function') throw new ActionError('Module Tin nhắn chưa sẵn sàng');
        const body = render(cfg.body, scope, 4000).trim();
        if (!body) throw new ActionError('Nội dung tin nhắn trống sau khi thay biến');
        const msg = ctx.chatService.sendMessage(user, Number(cfg.conversation_id), { body });
        return { message: 'Đã gửi tin vào kênh', ref: { type: 'chat', id: msg && msg.id, link: `/chat/${Number(cfg.conversation_id)}` } };
      }
      case 'webhook': return callWebhook(rule, scope, cfg, ctxRun);
      default: throw new ActionError('Loại hành động không hợp lệ');
    }
  }

  function webhookUrlOk(u) {
    let url;
    try { url = new URL(String(u)); } catch { return null; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url;
  }
  async function callWebhook(rule, scope, cfg, ctxRun) {
    const url = webhookUrlOk(cfg.url);
    if (!url) throw new ActionError('Địa chỉ webhook không hợp lệ (chỉ nhận http/https, không kèm tài khoản)');
    if (!cfg.secret) throw new ActionError('Webhook chưa có khóa ký');
    let pinned;
    try { pinned = await webhookHost.check(ctx.db, url); } catch (e) { throw new ActionError(e.message); }
    const data = {};
    for (const f of Array.isArray(cfg.fields) ? cfg.fields : []) if (f && f.key) data[f.key] = render(f.value, scope, 2000);
    const delivery = `${ctxRun.runId || 0}-${ctxRun.index}-${crypto.randomBytes(4).toString('hex')}`;
    const body = JSON.stringify({
      event: scope.event, event_label: scope.event_label, rule: { id: rule.id, name: rule.name }, run_id: ctxRun.runId || null,
      delivery, sent_at: new Date().toISOString(), payload: scope.payload, data,
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', String(cfg.secret)).update(`${ts}.${body}`).digest('hex');
    const delays = [0, 1000, 3000];
    let last = null;
    for (let i = 0; i < delays.length; i++) {
      if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
      try {
        const headers = {
          'Content-Type': 'application/json; charset=utf-8', 'User-Agent': 'QTDH-Automation/1.0',
          'X-QTDH-Event': scope.event, 'X-QTDH-Delivery': delivery, 'X-QTDH-Timestamp': ts, 'X-QTDH-Signature': `sha256=${sig}`,
        };
        let res;
        let text = '';
        if (pinned) { // có danh sách: kết nối đúng địa chỉ đã kiểm
          res = await webhookHost.postPinned(url, pinned, headers, body);
          text = res.text;
        } else {
          res = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), headers, body });
          try { text = (await res.text()).slice(0, 300); } catch (_) { /* bỏ qua */ }
        }
        if (res.status >= 200 && res.status < 300) return { message: `Webhook nhận ${res.status}${i ? ` (lần thử ${i + 1})` : ''}`, ref: { type: 'webhook', status: res.status } };
        last = `Webhook trả mã ${res.status}${text ? `: ${text.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
        if (res.status < 500 && res.status !== 429) break; // lỗi phía yêu cầu: không thử lại
      } catch (e) {
        last = `Không gọi được webhook: ${e.name === 'TimeoutError' ? 'quá 10 giây không phản hồi' : (e.cause && e.cause.code) || e.message}`;
      }
    }
    throw new ActionError(last || 'Gọi webhook thất bại');
  }

  // ---------------------------------------------------------------- Thực thi, nhật ký
  function runAsUser(rule) {
    const u = rule.run_as ? ctx.auth.loadUser(rule.run_as) : null;
    if (!u || u.status !== 'active') return { error: 'Tài khoản chạy luật (người lưu luật) không còn hoạt động' };
    if (!rbac.can(u, PERM)) return { error: `${u.full_name} không còn quyền quản lý liên kết tự động (automation.manage)` };
    return { user: u };
  }
  function insertRun(rule, eventName, payload, depth, chain, extra = {}) {
    return db.insert('auto_runs', {
      rule_id: rule.id, rule_name: rule.name, event: eventName, payload: JSON.stringify(payload).slice(0, MAX_PAYLOAD + 200),
      depth, chain: JSON.stringify(chain), status: extra.status || 'running', reason: extra.reason || null, results: extra.results ? JSON.stringify(extra.results) : null,
      run_as: extra.run_as || rule.run_as || null, trigger: extra.trigger || 'event', retry_of: extra.retry_of || null, triggered_by: extra.triggered_by || null,
      started_at: T(), finished_at: extra.status && extra.status !== 'running' ? T() : null, duration_ms: extra.status && extra.status !== 'running' ? 0 : null,
    });
  }
  function notifyFailure(rule, runId, message) {
    try {
      const to = new Set([...rbac.usersWithPerm(PERM, { exact: true }), ...rbac.usersWithRole('admin'), rule.run_as].filter(Boolean));
      const pending = new Set(db.all(`SELECT user_id FROM notifications WHERE type = 'automation.failed' AND entity = 'automation_rule' AND entity_id = ? AND is_read = 0`, rule.id).map((r) => r.user_id));
      const ids = activeUserIds([...to]).filter((id) => !pending.has(id));
      if (ids.length) {
        notify.send(ids, {
          type: 'automation.failed', title: `Luật tự động “${rule.name}” chạy lỗi`, body: trunc(String(message || ''), 300),
          link: `/automation/runs/${runId}`, entity: 'automation_rule', entityId: rule.id,
        });
      }
    } catch (e) { console.error('[automation] báo lỗi:', e.message); }
  }
  function finishRule(rule, status) {
    if (status === 'skipped') { db.run('UPDATE auto_rules SET loop_skip_count = loop_skip_count + 1, last_run_at = ?, last_status = ? WHERE id = ?', T(), status, rule.id); return; }
    const col = status === 'success' ? 'success_count' : 'fail_count';
    db.run(`UPDATE auto_rules SET run_count = run_count + 1, ${col} = ${col} + 1, last_run_at = ?, last_status = ? WHERE id = ?`, T(), status, rule.id);
  }
  function logSkip(rule, eventName, payload, depth, chain, reason, extra = {}) {
    const id = insertRun(rule, eventName, payload, depth, chain, { status: 'skipped', reason, ...extra });
    finishRule(rule, 'skipped');
    return { runId: id, status: 'skipped', reason };
  }

  /**
   * Chạy luật đã khớp (hoặc chạy thủ công / chạy lại). opts: { trigger, retryOf, onlyIdx:Set, triggeredBy, prevResults }.
   */
  async function execute(rule, eventName, payload, depth, chain, objInfo, ra, opts = {}) {
    const started = Date.now();
    const runId = insertRun(rule, eventName, payload, depth, chain, { run_as: ra.user.id, trigger: opts.trigger || 'event', retry_of: opts.retryOf, triggered_by: opts.triggeredBy });
    const scope = buildScope(rule, eventName, payload, objInfo);
    const actions = parseJson(rule.actions, []);
    const results = [];
    await als.run({ depth, chain: [...chain, rule.id], runId }, async () => {
      for (let i = 0; i < actions.length; i++) {
        const a = actions[i];
        if (opts.onlyIdx && !opts.onlyIdx.has(i)) {
          const prev = (opts.prevResults || []).find((x) => x.index === i);
          results.push({ index: i, type: a.type, ok: true, skipped: true, message: prev && prev.ok ? `Đã thành công ở lần chạy trước: ${prev.message || ''}` : 'Không chạy lại' });
          continue;
        }
        // Dòng 579 — ghi THỜI LƯỢNG và THỜI ĐIỂM của từng bước, để nhật ký nói được bước nào chậm và
        // chậm vào lúc nào. Cổng Rust đọc lại đúng các trường này, nên phải ghi ở cả hai nơi chạy luật.
        const batDau = now();
        const dongHo = Date.now();
        try {
          const r = await doAction(rule, ra.user, scope, a, { runId, index: i });
          results.push({ index: i, type: a.type, ok: true, message: trunc(r.message || 'Thành công', 500), ref: r.ref || null, ms: Date.now() - dongHo, at: batDau });
        } catch (e) {
          const known = e instanceof ActionError || (e.status && e.status < 500);
          if (!known) console.error(`[automation] luật ${rule.id} hành động ${i}:`, e);
          results.push({ index: i, type: a.type, ok: false, message: trunc(known ? e.message : `Lỗi hệ thống: ${e.message}`, 500), ms: Date.now() - dongHo, at: batDau });
        }
      }
    });
    const ran = results.filter((r) => !r.skipped);
    const okN = ran.filter((r) => r.ok).length;
    const status = !ran.length || okN === ran.length ? 'success' : (okN === 0 ? 'failed' : 'partial');
    const reason = status === 'success' ? null : ran.filter((r) => !r.ok).map((r) => `${C.ACTIONS[r.type] || r.type}: ${r.message}`).join(' | ').slice(0, 1000);
    db.run('UPDATE auto_runs SET status = ?, reason = ?, results = ?, finished_at = ?, duration_ms = ? WHERE id = ?',
      status, reason, JSON.stringify(results), T(), Date.now() - started, runId);
    finishRule(rule, status);
    if (status !== 'success') notifyFailure(rule, runId, reason);
    return { runId, status, results, reason };
  }

  /** Xử lý một luật với một sự kiện. */
  async function handleRule(rule, eventName, payload, depth, chain) {
    // Lý do chống vòng lặp: chỉ ghi nhật ký khi điều kiện của luật thực sự khớp (tránh nhật ký rác)
    const loopReason = chain.includes(rule.id) ? 'Sự kiện phát sinh từ hành động của chính luật này nên không kích hoạt lại (chống vòng lặp)'
      : (depth >= MAX_DEPTH ? `Vượt độ sâu chuỗi tự động tối đa (${MAX_DEPTH} cấp): dừng để chống vòng lặp` : null);
    const ra = runAsUser(rule);
    if (ra.error) {
      if (loopReason) return { status: 'skipped' };
      const id = insertRun(rule, eventName, payload, depth, chain, { status: 'failed', reason: ra.error });
      finishRule(rule, 'failed');
      notifyFailure(rule, id, ra.error);
      return { runId: id, status: 'failed', reason: ra.error };
    }
    const objInfo = loadObject(eventName, payload, ra.user);
    if (objInfo.status === 'denied') {
      db.run('UPDATE auto_rules SET denied_count = denied_count + 1, last_event_at = ? WHERE id = ?', T(), rule.id);
      return { status: 'denied' };
    }
    const scope = buildScope(rule, eventName, payload, objInfo);
    const ev = evalConditions(parseJson(rule.conditions, {}), scope);
    if (!ev.matched) {
      db.run('UPDATE auto_rules SET nomatch_count = nomatch_count + 1, last_event_at = ? WHERE id = ?', T(), rule.id);
      return { status: 'nomatch' };
    }
    db.run('UPDATE auto_rules SET last_event_at = ? WHERE id = ?', T(), rule.id);
    if (loopReason) return logSkip(rule, eventName, payload, depth, chain, loopReason, { run_as: ra.user.id });
    return execute(rule, eventName, payload, depth, chain, objInfo, ra);
  }

  async function processEvent(eventName, payload, depth, chain) {
    const rules = db.all('SELECT * FROM auto_rules WHERE event = ? AND enabled = 1 AND deleted_at IS NULL ORDER BY id', eventName);
    for (const rule of rules) {
      try { await handleRule(rule, eventName, payload, depth, chain); } catch (e) { console.error(`[automation] luật ${rule.id}:`, e); }
    }
  }

  /** Điểm vào từ kênh sự kiện (đồng bộ, không ném lỗi): ghi nhận chuỗi hiện tại rồi xử lý ở lượt sau. */
  function dispatch(eventName, raw) {
    try {
      if (!C.EVENT_MAP.has(eventName)) return;
      const t = Date.now();
      if (t - throttle.at > 60000) throttle = { at: t, n: 0 };
      if (++throttle.n > 600) { if (throttle.n === 601) console.error('[automation] quá 600 sự kiện/phút: tạm bỏ qua để bảo vệ hệ thống'); return; }
      const store = als.getStore();
      const depth = store ? store.depth + 1 : 0;
      const chain = store ? [...store.chain] : [];
      const payload = sanitize(raw);
      setImmediate(() => { processEvent(eventName, payload, depth, chain).catch((e) => console.error('[automation]', e)); });
    } catch (e) { console.error('[automation] dispatch:', e.message); }
  }

  /** Chạy lại các hành động lỗi của một lần chạy (dưới danh nghĩa người lưu luật hiện tại). */
  async function retry(run, byUser) {
    const rule = db.get('SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL', run.rule_id);
    if (!rule) throw notFound('Luật không còn tồn tại');
    if (!['failed', 'partial'].includes(run.status)) throw badRequest('Chỉ chạy lại được lần chạy bị lỗi');
    if (run.retried_at) throw badRequest('Lần chạy này đã được chạy lại');
    const prev = parseJson(run.results, []);
    const payload = parseJson(run.payload, {});
    const chain = parseJson(run.chain, []);
    const ra = runAsUser(rule);
    if (ra.error) throw forbidden(ra.error);
    const objInfo = loadObject(run.event, payload, ra.user);
    if (objInfo.status === 'denied') throw forbidden('Người lưu luật không có quyền xem đối tượng của sự kiện');
    const failedIdx = prev.length ? new Set(prev.filter((r) => !r.ok).map((r) => r.index)) : null;
    db.run('UPDATE auto_runs SET retried_at = ? WHERE id = ?', T(), run.id);
    return execute(rule, run.event, payload, run.depth || 0, chain, objInfo, ra, { trigger: 'retry', retryOf: run.id, onlyIdx: failedIdx, triggeredBy: byUser.id, prevResults: prev });
  }

  /** Chạy thử: đánh giá điều kiện, xem trước hành động (không thực hiện) — hoặc chạy thật khi execute. */
  async function test(rule, eventName, rawPayload, byUser, { execute: doExec = false } = {}) {
    const payload = sanitize(rawPayload || {});
    const user = rule.run_as && rule.id ? (runAsUser(rule).user || null) : byUser;
    if (!user) throw forbidden(runAsUser(rule).error);
    const objInfo = loadObject(eventName, payload, user);
    const scope = buildScope(rule, eventName, payload, objInfo);
    const ev = evalConditions(parseJson(rule.conditions, {}), scope);
    const actions = parseJson(rule.actions, []);
    const preview = actions.map((a) => {
      const c = a.config || {};
      const p = { type: a.type, label: C.ACTIONS[a.type] };
      try {
        if (a.type === 'create_task') { p.title = render(c.title, scope, 500); p.assignee = userName(resolveUsers([c.assignee], scope)[0]) || '(chưa xác định)'; }
        if (a.type === 'notify') { p.title = render(c.title, scope, 300); p.body = render(c.body, scope, 1000); p.recipients = resolveUsers(c.recipients, scope).map(userName); }
        if (a.type === 'workflow') p.title = `Phiếu #${render(c.job || '{{id}}', scope, 30)}: ${c.op}`;
        if (a.type === 'create_record') p.values = (c.values || []).map((v) => render(v.value, scope, 500));
        if (a.type === 'chat') p.body = render(c.body, scope, 4000);
        if (a.type === 'webhook') { p.url = c.url; p.data = Object.fromEntries((c.fields || []).map((f) => [f.key, render(f.value, scope, 500)])); }
      } catch (e) { p.error = e.message; }
      return p;
    });
    const out = {
      matched: ev.matched, conditions: ev.details, object: { status: objInfo.status, label: objInfo.def ? objInfo.def.label : null, fields: objInfo.obj || null },
      payload, preview, run_as: user.full_name,
    };
    if (doExec) {
      if (objInfo.status === 'denied') throw forbidden('Người lưu luật không có quyền xem đối tượng của sự kiện');
      const ra = runAsUser(rule);
      if (ra.error) throw forbidden(ra.error);
      out.run = await execute(rule, eventName, payload, 0, [], objInfo, ra, { trigger: 'manual', triggeredBy: byUser.id });
    }
    return out;
  }

  function attach() {
    const ev = ctx.events;
    if (!ev) return 'none';
    if (typeof ev.onAny === 'function') { ev.onAny((name, payload) => dispatch(name, payload)); return 'onAny'; }
    for (const e of C.EVENTS) ev.on(e.name, (payload) => dispatch(e.name, payload));
    return 'on';
  }

  return {
    PERM, MAX_DEPTH, RECIPIENT_KINDS, PRIORITIES, WF_OPS, sanitize, flattenObject, compare, evalConditions, render, resolveUsers,
    dispatch, processEvent, handleRule, execute, retry, test, attach, runAsUser, loadObject, webhookUrlOk, als,
  };
}

module.exports = { makeEngine, sanitize, compare, PERM, MAX_DEPTH, RECIPIENT_KINDS, PRIORITIES, WF_OPS };
