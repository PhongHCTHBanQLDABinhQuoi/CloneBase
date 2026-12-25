'use strict';
/**
 * Module ỦY QUYỀN KHI VẮNG MẶT:
 *  người dùng ủy quyền cho người khác xử lý thay (duyệt đề xuất, duyệt đơn nghỉ phép, xử lý phiếu quy trình) trong một khoảng thời gian;
 *  hủy trước hạn; quản trị (delegation.manage) xem toàn bộ và tạo hộ. Không cho ủy quyền vòng tròn, không ủy quyền cho chính mình.
 *
 * Dịch vụ liên module gắn vào ctx.delegation (module khác luôn kiểm tra ctx.delegation tồn tại trước khi dùng):
 *   activeFor(userId, scope, at?)        → [delegateIds]   người đang được userId ủy quyền trong phạm vi scope
 *   principalsOf(delegateId, scope, at?) → [userIds]       người đang ủy quyền cho delegateId trong phạm vi scope
 *   canActFor(actorId, principalId, scope, at?) → bool     actor đang được principal ủy quyền (actor = principal → false)
 *   scopes: { requests, timeoff, workflow }
 *  scope: 'requests' | 'timeoff' | 'workflow'; at: 'YYYY-MM-DD HH:MM:SS' (mặc định thời điểm hiện tại).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, sendCsv } = require('../../core/http');

const PERM = { manage: 'delegation.manage' };
const SCOPES = { requests: 'Đề xuất – Phê duyệt', timeoff: 'Nghỉ phép – Công tác', workflow: 'Quy trình' };
const STATUS = { upcoming: 'Chưa đến hiệu lực', active: 'Đang hiệu lực', expired: 'Đã hết hạn', cancelled: 'Đã hủy' };

const fmtDT = (s) => (s ? `${String(s).slice(11, 16)} ${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');

function makeService(ctx) {
  const { db } = ctx;
  const parseScopes = (s) => {
    let a = [];
    try { a = Array.isArray(s) ? s : JSON.parse(s || '[]'); } catch { a = []; }
    return [...new Set((Array.isArray(a) ? a : []).filter((x) => SCOPES[x]))];
  };
  const statusOf = (d, at = now()) => {
    if (d.status === 'cancelled') return 'cancelled';
    if (at < d.start_at) return 'upcoming';
    if (at > d.end_at) return 'expired';
    return 'active';
  };
  const decode = (d, at = now()) => (d ? { ...d, scopes: parseScopes(d.scopes), state: statusOf(d, at) } : d);
  const get = (id) => decode(db.get('SELECT * FROM dl_delegations WHERE id = ? AND deleted_at IS NULL', id));
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || `#${uid}` : '');
  const isActiveUser = (uid) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, uid);
  // Phạm vi lưu dạng mảng JSON mã cố định (requests/timeoff/workflow) → so khớp bằng LIKE với tham số
  const scopeLike = (scope) => `%"${scope}"%`;

  /** Người đang được userId ủy quyền trong phạm vi scope (chỉ người nhận còn hoạt động). */
  function activeFor(userId, scope, at = now()) {
    if (!SCOPES[scope] || !userId) return [];
    return db.all(`SELECT DISTINCT d.delegate_id FROM dl_delegations d
                   JOIN users u ON u.id = d.delegate_id AND u.deleted_at IS NULL AND u.status = 'active'
                   WHERE d.principal_id = ? AND d.status = 'active' AND d.deleted_at IS NULL
                     AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?`, Number(userId), at, at, scopeLike(scope))
      .map((r) => r.delegate_id).filter((id) => id !== Number(userId));
  }
  /** Người đang ủy quyền cho delegateId trong phạm vi scope. */
  function principalsOf(delegateId, scope, at = now()) {
    if (!SCOPES[scope] || !delegateId) return [];
    return db.all(`SELECT DISTINCT d.principal_id FROM dl_delegations d
                   WHERE d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL
                     AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?`, Number(delegateId), at, at, scopeLike(scope))
      .map((r) => r.principal_id).filter((id) => id !== Number(delegateId));
  }
  /** actor đang được principal ủy quyền trong phạm vi scope (actor trùng principal → false). */
  function canActFor(actorId, principalId, scope, at = now()) {
    if (!actorId || !principalId || Number(actorId) === Number(principalId) || !SCOPES[scope]) return false;
    return !!db.get(`SELECT 1 FROM dl_delegations d
                     WHERE d.principal_id = ? AND d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL
                       AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?`, Number(principalId), Number(actorId), at, at, scopeLike(scope));
  }

  /** Ủy quyền chưa hủy, chưa hết hạn, giao nhau về thời gian và phạm vi với khoảng [start, end]. */
  function overlapping(principalId, delegateId, start, end, scopes, excludeId = 0) {
    const t = now();
    return db.all(`SELECT * FROM dl_delegations WHERE principal_id = ? AND delegate_id = ? AND status = 'active' AND deleted_at IS NULL
                     AND end_at >= ? AND start_at <= ? AND end_at >= ? AND id <> ?`, principalId, delegateId, t, end, start, excludeId)
      .map((d) => decode(d)).filter((d) => d.scopes.some((s) => scopes.includes(s)));
  }

  return { SCOPES, STATUS, parseScopes, statusOf, decode, get, nameOf, isActiveUser, activeFor, principalsOf, canActFor, overlapping };
}

module.exports = {
  id: 'delegation',
  name: 'Ủy quyền',
  icon: 'user-check',
  order: 38,
  nav: [{ path: '/delegation', label: 'Ủy quyền', icon: 'user-check', order: 38 }],
  permissions: [{ code: PERM.manage, name: 'Quản lý ủy quyền: xem toàn bộ, tạo hộ, hủy hộ ủy quyền' }],
  roleDefaults: { director: [PERM.manage], hr: [PERM.manage], manager: [], clerk: [], staff: [] },
  SCOPES,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS dl_delegations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  principal_id INTEGER NOT NULL, delegate_id INTEGER NOT NULL,
  start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]', note TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  start_notified_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_dl_principal ON dl_delegations(principal_id, status, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_dl_delegate ON dl_delegations(delegate_id, status, start_at, end_at);
`,
  }],

  init(ctx) {
    const svc = makeService(ctx);
    ctx.delegationService = svc;
    // Dịch vụ dùng chung cho các module Đề xuất, Nghỉ phép, Quy trình
    ctx.delegation = {
      scopes: { ...SCOPES },
      activeFor: (userId, scope, at) => svc.activeFor(userId, scope, at || now()),
      principalsOf: (delegateId, scope, at) => svc.principalsOf(delegateId, scope, at || now()),
      canActFor: (actorId, principalId, scope, at) => svc.canActFor(actorId, principalId, scope, at || now()),
    };

    // Ủy quyền đặt trước bắt đầu có hiệu lực → nhắc người nhận ủy quyền (5 phút/lần)
    ctx.scheduler.every('delegation.start_notice', 5 * 60 * 1000, () => {
      const t = now();
      const rows = ctx.db.all(`SELECT * FROM dl_delegations WHERE status = 'active' AND deleted_at IS NULL AND start_notified_at IS NULL
                               AND start_at <= ? AND end_at >= ?`, t, t);
      for (const d0 of rows) {
        const d = svc.decode(d0);
        ctx.db.run('UPDATE dl_delegations SET start_notified_at = ? WHERE id = ?', t, d.id);
        ctx.notify.send([d.delegate_id], {
          type: 'delegation.start', title: `Ủy quyền của ${svc.nameOf(d.principal_id)} bắt đầu có hiệu lực`,
          body: `Bạn xử lý thay ${d.scopes.map((s) => SCOPES[s].toLowerCase()).join(', ')} đến ${fmtDT(d.end_at)}`,
          link: '/delegation?scope=received', entity: 'delegation', entityId: d.id,
        });
      }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  summary(ctx, user) {
    const svc = ctx.delegationService;
    const t = now();
    const received = ctx.db.all(`SELECT * FROM dl_delegations WHERE delegate_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?`, user.id, t, t).map((d) => svc.decode(d));
    const given = ctx.db.all(`SELECT * FROM dl_delegations WHERE principal_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?`, user.id, t, t).map((d) => svc.decode(d));
    const cards = [];
    if (received.length) {
      cards.push({ label: `Đang xử lý thay ${[...new Set(received.map((d) => svc.nameOf(d.principal_id)))].join(', ')}`, value: received.length, link: '/delegation?scope=received', tone: 'violet', icon: 'user-check', kind: 'info' });
    }
    if (given.length) {
      cards.push({ label: `Đang ủy quyền cho ${[...new Set(given.map((d) => svc.nameOf(d.delegate_id)))].join(', ')}`, value: given.length, link: '/delegation?scope=mine', tone: 'cyan', icon: 'user-check', kind: 'info' });
    }
    return { cards, lists: [] };
  },
};

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, notify } = ctx;
  const svc = ctx.delegationService;
  const T = () => now();
  r.param('id', (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));

  const canManage = (user) => rbac.can(user, PERM.manage);
  const canSee = (user, d) => canManage(user) || [d.principal_id, d.delegate_id, d.created_by].includes(user.id);
  const canCancel = (user, d) => ['upcoming', 'active'].includes(d.state) && (canManage(user) || [d.principal_id, d.delegate_id, d.created_by].includes(user.id));
  const scopeText = (scopes) => scopes.map((s) => SCOPES[s]).join(', ');

  const OUT_SQL = `SELECT d.*, p.full_name AS principal_name, p.department_id AS principal_department_id, pd.name AS principal_department_name,
      g.full_name AS delegate_name, gd.name AS delegate_department_name, c.full_name AS created_by_name, x.full_name AS cancelled_by_name
    FROM dl_delegations d LEFT JOIN users p ON p.id = d.principal_id LEFT JOIN departments pd ON pd.id = p.department_id
    LEFT JOIN users g ON g.id = d.delegate_id LEFT JOIN departments gd ON gd.id = g.department_id
    LEFT JOIN users c ON c.id = d.created_by LEFT JOIN users x ON x.id = d.cancelled_by`;
  const out = (user) => { const t = T(); return (row) => { const d = svc.decode(row, t); d.can_cancel = canCancel(user, d); return d; }; };

  r.get('/meta', (req, res) => {
    res.json({ scopes: SCOPES, statuses: STATUS, canManage: canManage(req.user) });
  });

  /** Ủy quyền đang hiệu lực / sắp hiệu lực liên quan đến tôi. */
  r.get('/current', (req, res) => {
    const t = T();
    const rows = db.all(`${OUT_SQL} WHERE d.deleted_at IS NULL AND d.status = 'active' AND d.end_at >= ? AND (d.principal_id = ? OR d.delegate_id = ?)
                         ORDER BY d.start_at`, t, req.user.id, req.user.id).map(out(req.user));
    res.json({
      given: rows.filter((d) => d.principal_id === req.user.id),
      received: rows.filter((d) => d.delegate_id === req.user.id),
    });
  });

  r.get('/', (req, res) => {
    const q = req.query;
    const me = req.user;
    const where = ['d.deleted_at IS NULL']; const params = [];
    const scope = q.scope || 'related';
    switch (scope) {
      case 'mine': where.push('d.principal_id = ?'); params.push(me.id); break;
      case 'received': where.push('d.delegate_id = ?'); params.push(me.id); break;
      case 'all': if (!canManage(me)) throw forbidden('Bạn không có quyền xem toàn bộ ủy quyền'); break;
      default: where.push('(d.principal_id = ? OR d.delegate_id = ? OR d.created_by = ?)'); params.push(me.id, me.id, me.id);
    }
    const t = T();
    switch (q.status) {
      case 'upcoming': where.push(`d.status = 'active' AND d.start_at > ?`); params.push(t); break;
      case 'active': where.push(`d.status = 'active' AND d.start_at <= ? AND d.end_at >= ?`); params.push(t, t); break;
      case 'expired': where.push(`d.status = 'active' AND d.end_at < ?`); params.push(t); break;
      case 'cancelled': where.push(`d.status = 'cancelled'`); break;
      case 'open': where.push(`d.status = 'active' AND d.end_at >= ?`); params.push(t); break;
      default: break;
    }
    if (q.user_id) { const u = toInt(q.user_id); where.push('(d.principal_id = ? OR d.delegate_id = ?)'); params.push(u, u); }
    if (q.scope_code && SCOPES[q.scope_code]) { where.push('d.scopes LIKE ?'); params.push(`%"${q.scope_code}"%`); }
    if (q.q) { where.push('(p.full_name LIKE ? OR g.full_name LIKE ? OR d.note LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`${OUT_SQL} WHERE ${where.join(' AND ')}
                         ORDER BY CASE WHEN d.status = 'active' AND d.end_at >= ? THEN 0 ELSE 1 END, d.start_at DESC, d.id DESC LIMIT 2000`, ...params, t)
      .map(out(me));
    if (q.format === 'csv' || q.format === 'xlsx') { // sendCsv tự xuất .xlsx khi format=xlsx
      return sendCsv(res, 'danh-sach-uy-quyen.csv', [
        { label: 'Người ủy quyền', key: 'principal_name' }, { label: 'Phòng', key: 'principal_department_name' },
        { label: 'Người nhận ủy quyền', key: 'delegate_name' }, { label: 'Từ', value: (d) => fmtDT(d.start_at) }, { label: 'Đến', value: (d) => fmtDT(d.end_at) },
        { label: 'Phạm vi', value: (d) => scopeText(d.scopes) }, { label: 'Trạng thái', value: (d) => STATUS[d.state] },
        { label: 'Ghi chú', key: 'note' }, { label: 'Người tạo', key: 'created_by_name' }, { label: 'Lý do hủy', key: 'cancel_reason' },
      ], rows);
    }
    res.json(rows);
  });

  r.get('/:id', (req, res) => {
    const row = db.get(`${OUT_SQL} WHERE d.id = ? AND d.deleted_at IS NULL`, toInt(req.params.id));
    if (!row) throw notFound('Không tìm thấy ủy quyền');
    const d = out(req.user)(row);
    if (!canSee(req.user, d)) throw forbidden('Bạn không có quyền xem ủy quyền này');
    res.json(d);
  });

  const normStart = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v} 00:00:00` : v);
  const normEnd = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v} 23:59:59` : v);

  r.post('/', ah(async (req, res) => {
    const me = req.user;
    const data = validate(req.body, {
      principal_id: { type: 'int', label: 'Người ủy quyền' },
      delegate_id: { type: 'int', required: true, label: 'Người nhận ủy quyền' },
      start_at: { type: 'datetime', label: 'Thời điểm bắt đầu' },
      end_at: { type: 'datetime', required: true, label: 'Thời điểm kết thúc' },
      scopes: { type: 'array', required: true, label: 'Phạm vi ủy quyền' },
      note: { type: 'string', max: 2000 },
    });
    const principalId = data.principal_id || me.id;
    if (principalId !== me.id && !canManage(me)) throw forbidden('Chỉ người có quyền quản lý ủy quyền được tạo hộ cho người khác');
    if (!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', principalId)) throw badRequest('Người ủy quyền không tồn tại');
    const delegateId = data.delegate_id;
    if (delegateId === principalId) throw badRequest('Không thể ủy quyền cho chính mình');
    if (!svc.isActiveUser(delegateId)) throw badRequest('Người nhận ủy quyền không tồn tại hoặc đã ngừng hoạt động');
    const scopes = svc.parseScopes(data.scopes);
    if (!scopes.length) throw badRequest('Cần chọn ít nhất một phạm vi ủy quyền (đề xuất, nghỉ phép, quy trình)');
    const t = T();
    let start = normStart(data.start_at) || t;
    const end = normEnd(data.end_at);
    if (start < t) start = t; // không ủy quyền lùi về quá khứ
    if (!end || end <= start) throw badRequest('Thời điểm kết thúc phải sau thời điểm bắt đầu và sau thời điểm hiện tại');
    if (end.slice(0, 10) > `${Number(t.slice(0, 4)) + 1}${t.slice(4, 10)}`) throw badRequest('Mỗi lần ủy quyền tối đa 01 năm');

    // Không cho ủy quyền vòng tròn: người nhận đang (sẽ) ủy quyền ngược lại cho người ủy quyền trong cùng thời gian, cùng phạm vi
    const circular = svc.overlapping(delegateId, principalId, start, end, scopes);
    if (circular.length) {
      const c = circular[0];
      throw conflict(`Không thể ủy quyền vòng tròn: ${svc.nameOf(delegateId)} đang ủy quyền cho ${svc.nameOf(principalId)} `
        + `(${scopeText(c.scopes.filter((s) => scopes.includes(s)))}) từ ${fmtDT(c.start_at)} đến ${fmtDT(c.end_at)}`);
    }
    const dup = svc.overlapping(principalId, delegateId, start, end, scopes);
    if (dup.length) {
      const c = dup[0];
      throw conflict(`Đã có ủy quyền cho ${svc.nameOf(delegateId)} (${scopeText(c.scopes.filter((s) => scopes.includes(s)))}) từ ${fmtDT(c.start_at)} đến ${fmtDT(c.end_at)}. Hãy hủy ủy quyền cũ trước khi tạo mới.`);
    }
    // Cảnh báo (không chặn): người nhận cũng đang vắng, đã ủy quyền cho người khác trong thời gian này
    const warnings = [];
    const away = db.all(`SELECT * FROM dl_delegations WHERE principal_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?`, delegateId, end, start)
      .map((d) => svc.decode(d)).filter((d) => d.scopes.some((s) => scopes.includes(s)));
    if (away.length) warnings.push(`${svc.nameOf(delegateId)} cũng đã ủy quyền cho ${svc.nameOf(away[0].delegate_id)} trong thời gian này (ủy quyền không chuyển tiếp).`);

    const id = db.insert('dl_delegations', {
      principal_id: principalId, delegate_id: delegateId, start_at: start, end_at: end, scopes: JSON.stringify(scopes), note: data.note || null,
      status: 'active', start_notified_at: start <= t ? t : null, created_by: me.id, created_at: t, updated_at: t,
    });
    const d = svc.get(id);
    const body = `Phạm vi: ${scopeText(scopes)}; từ ${fmtDT(start)} đến ${fmtDT(end)}${data.note ? `. Ghi chú: ${data.note}` : ''}`;
    notify.send([delegateId], {
      type: 'delegation.received', title: `${svc.nameOf(principalId)} ủy quyền cho bạn xử lý thay${principalId !== me.id ? ` (do ${me.full_name} tạo hộ)` : ''}`,
      body, link: '/delegation?scope=received', entity: 'delegation', entityId: id, actorId: me.id,
    });
    if (principalId !== me.id) {
      notify.send([principalId], {
        type: 'delegation.created', title: `${me.full_name} tạo hộ ủy quyền: bạn ủy quyền cho ${svc.nameOf(delegateId)}`,
        body, link: '/delegation?scope=mine', entity: 'delegation', entityId: id, actorId: me.id,
      });
    }
    audit.log(req, 'delegation.create', 'delegation', id, `Ủy quyền: ${svc.nameOf(principalId)} cho ${svc.nameOf(delegateId)} (${scopeText(scopes)}) từ ${fmtDT(start)} đến ${fmtDT(end)}`,
      { principal_id: principalId, delegate_id: delegateId, start_at: start, end_at: end, scopes });
    res.json({ id, state: d.state, warnings });
  }));

  r.post('/:id/cancel', ah(async (req, res) => {
    const d = svc.get(toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy ủy quyền');
    if (!canSee(req.user, d)) throw forbidden('Bạn không có quyền với ủy quyền này');
    if (!['upcoming', 'active'].includes(d.state)) throw badRequest('Ủy quyền đã kết thúc hoặc đã hủy');
    if (!canCancel(req.user, d)) throw forbidden('Chỉ người ủy quyền, người nhận ủy quyền, người tạo hoặc người quản lý ủy quyền được hủy');
    const { reason } = validate(req.body, { reason: { type: 'string', max: 2000 } });
    const t = T();
    db.update('dl_delegations', d.id, { status: 'cancelled', cancelled_at: t, cancelled_by: req.user.id, cancel_reason: reason || null, updated_at: t });
    const others = [d.principal_id, d.delegate_id].filter((x) => x !== req.user.id);
    notify.send(others, {
      type: 'delegation.cancelled', title: `${req.user.full_name} đã hủy ủy quyền: ${svc.nameOf(d.principal_id)} cho ${svc.nameOf(d.delegate_id)}`,
      body: `Phạm vi: ${scopeText(d.scopes)}${reason ? `. Lý do: ${reason}` : ''}`, link: '/delegation', entity: 'delegation', entityId: d.id, actorId: req.user.id,
    });
    audit.log(req, 'delegation.cancel', 'delegation', d.id, `Hủy ủy quyền: ${svc.nameOf(d.principal_id)} cho ${svc.nameOf(d.delegate_id)}${d.state === 'active' ? ' (trước hạn)' : ''}`, { reason });
    res.json({ ok: true });
  }));
}
