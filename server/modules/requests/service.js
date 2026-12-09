'use strict';
/**
 * Nghiệp vụ Đề xuất – Phê duyệt: quyền xem/xử lý, lập kế hoạch luồng duyệt, gửi, duyệt, từ chối, trả lại,
 * chuyển tiếp / bổ sung người duyệt, hủy. Mọi hàm thay đổi dữ liệu được gọi trong db.tx từ routes.
 *
 * Luồng duyệt (theo Base Request):
 *  - Loại người duyệt: quản lý trực tiếp, trưởng phòng, lãnh đạo phụ trách, Giám đốc, người cụ thể, nhiều người cố định,
 *    vai trò, người đề xuất tự chọn (từ danh sách cho trước, bắt buộc/tùy chọn, số lượng tối đa).
 *  - Điều kiện áp dụng bước: theo giá trị trường (custom_x greater / not_greater) và/hoặc theo phòng/tổ của người đề xuất
 *    (creator_department in / not in, tính cả phòng con).
 *  - Chế độ khi bước có nhiều người duyệt: tuần tự (lần lượt), song song (tất cả cùng nhận, phải đồng ý hết), một người bất kỳ.
 *  - SLA từng bước (giờ làm việc): quá hạn → đánh dấu và nhắc người duyệt (mỗi người một lần).
 *  - Bộ đếm số phiếu theo loại: mẫu {counter}/{day}-{month}-{year}, cấp trong giao dịch khi gửi.
 */
const crypto = require('crypto');
const { badRequest, forbidden, now } = require('../../core/http');
const F = require('./fields');
const K = require('./fieldkit');

const PERM = { types: 'requests.types.manage', viewAll: 'requests.view_all', invalidate: 'requests.invalidate' };
const STATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', returned: 'Trả lại bổ sung', cancelled: 'Đã hủy', invalidated: 'Đã vô hiệu' };
/** Phạm vi ủy quyền dùng cho module này (ctx.delegation). */
const DL_SCOPE = 'requests';
const STEP_STATUS = { waiting: 'Chưa đến lượt', pending: 'Đang chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', returned: 'Trả lại', skipped: 'Bỏ qua', cancelled: 'Không thực hiện' };
/** Trạng thái lượt duyệt của từng người. */
const APPROVER_STATUS = { pending: 'Chờ duyệt', queued: 'Chờ đến lượt', approved: 'Đồng ý', rejected: 'Từ chối', returned: 'Trả lại', forwarded: 'Đã chuyển tiếp', transferred: 'Đã giao bước cho người khác', skipped: 'Không cần duyệt' };
const APPROVER_TYPES = {
  direct_manager: 'Quản lý trực tiếp của người đề xuất',
  dept_head: 'Trưởng phòng của người đề xuất',
  dept_leader: 'Lãnh đạo Ban phụ trách phòng',
  director: 'Giám đốc',
  user: 'Người cụ thể',
  users: 'Nhiều người cụ thể (cố định)',
  role: 'Người có vai trò',
  flexible: 'Người đề xuất tự chọn (từ danh sách cho trước)',
};
const STEP_MODES = {
  sequential: 'Tuần tự – lần lượt từng người',
  parallel: 'Song song – tất cả cùng nhận, phải đồng ý hết',
  any: 'Một người bất kỳ đồng ý là đủ',
};
const DEPT_OPS = { in: 'thuộc', not_in: 'không thuộc' };
const COUNTER_DEFAULT = '{counter}/{day}-{month}-{year}';
const MAX_PICK = 20;

function parseJson(s, def) { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } }
const uniqInts = (v) => [...new Set((Array.isArray(v) ? v : (v === null || v === undefined || v === '' ? [] : [v]))
  .map(Number).filter((n) => Number.isInteger(n) && n > 0))];
/** Chế độ duyệt của bước (bước cũ chưa khai báo: vai trò → một người bất kỳ; còn lại → tuần tự). */
const stepMode = (s) => (s && STEP_MODES[s.mode] ? s.mode : (s && s.approver_type === 'role' ? 'any' : 'sequential'));
/** Mã ổn định của bước (bước cũ chưa có mã → theo thứ tự). */
const stepKey = (s, i) => (s && s.key) || `idx${i + 1}`;
const pad2 = (n) => String(n).padStart(2, '0');

function makeService(ctx) {
  const { db, rbac, notify, calendar, settings } = ctx;

  // ------------------------------------------------------------------ Tiện ích
  const userExists = (id) => !!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id);
  const deptExists = (id) => !!db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || `#${uid}` : '');
  const deptName = (id) => (db.get('SELECT name FROM departments WHERE id = ?', id) || {}).name || `#${id}`;
  const isActiveUser = (uid) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, uid);
  const requesterDept = (uid) => (db.get('SELECT department_id FROM users WHERE id = ?', uid) || {}).department_id || null;

  // ------------------------------------------------------------------ Ủy quyền (module Ủy quyền, có thể không được nạp)
  /** Người đang ủy quyền duyệt đề xuất cho uid. */
  const principalsOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.principalsOf(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[requests] delegation:', e.message); return []; }
  };
  /** Người đang được uid ủy quyền duyệt đề xuất. */
  const delegatesOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.activeFor(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[requests] delegation:', e.message); return []; }
  };
  /** Tên người thực hiện, kèm “thay mặt …” khi xử lý theo ủy quyền. */
  const actorName = (user, onBehalf) => (onBehalf ? `${user.full_name} (thay mặt ${nameOf(onBehalf)})` : user.full_name);

  // ------------------------------------------------------------------ Loại đề xuất
  function decodeType(t) {
    if (!t) return t;
    return {
      ...t, fields: parseJson(t.fields, []), steps: parseJson(t.steps, []), default_followers: parseJson(t.default_followers, []),
      counter_enabled: t.counter_enabled ? 1 : 0, attach_required: t.attach_required ? 1 : 0,
      allow_users: parseJson(t.allow_users, []), allow_depts: parseJson(t.allow_depts, []), allow_roles: parseJson(t.allow_roles, []),
      sla_editable: t.sla_editable ? 1 : 0, print_approved_only: t.print_approved_only ? 1 : 0, cond_followers: parseJson(t.cond_followers, []),
    };
  }
  const getType = (id) => decodeType(db.get('SELECT * FROM req_types WHERE id = ? AND deleted_at IS NULL', id));
  /** Loại đề xuất có giới hạn người / phòng / vai trò được sử dụng. */
  const isRestricted = (t) => !!t && ((t.allow_users || []).length + (t.allow_depts || []).length + (t.allow_roles || []).length) > 0;
  /** Người dùng được lập đề xuất theo loại này (không giới hạn, hoặc thuộc danh sách người / phòng (kể cả phòng con) / vai trò; quản trị luôn được). */
  function canUseType(user, t) {
    if (!t || !user) return false;
    if (!isRestricted(t)) return true;
    if (rbac.isAdmin(user)) return true;
    if ((t.allow_users || []).map(Number).includes(Number(user.id))) return true;
    if ((t.allow_roles || []).length && (user.roles || []).some((r) => t.allow_roles.includes(r))) return true;
    if ((t.allow_depts || []).length && user.department_id && rbac.withDescendants(t.allow_depts.map(Number)).has(user.department_id)) return true;
    return false;
  }
  function scopeText(t) {
    if (!isRestricted(t)) return 'Mọi người';
    const parts = [];
    if ((t.allow_users || []).length) parts.push(`người: ${t.allow_users.map(nameOf).join(', ')}`);
    if ((t.allow_depts || []).length) parts.push(`phòng/tổ: ${t.allow_depts.map(deptName).join(', ')}`);
    if ((t.allow_roles || []).length) {
      const names = t.allow_roles.map((c) => (db.get('SELECT name FROM roles WHERE code = ?', c) || {}).name || c);
      parts.push(`vai trò: ${names.join(', ')}`);
    }
    return parts.join('; ');
  }

  function normDeptCondition(dc, stepName) {
    if (!dc || typeof dc !== 'object') return null;
    const raw = uniqInts(dc.ids);
    if (!raw.length) return null;
    const ids = raw.filter(deptExists);
    if (!ids.length) throw badRequest(`Điều kiện phòng/tổ của bước "${stepName}": phòng/tổ không tồn tại`);
    return { op: DEPT_OPS[dc.op] ? dc.op : 'in', ids };
  }

  function normSteps(list, fields) {
    if (typeof list === 'string') list = parseJson(list, null);
    if (!Array.isArray(list) || !list.length) throw badRequest('Luồng duyệt cần ít nhất một bước');
    if (list.length > 15) throw badRequest('Luồng duyệt tối đa 15 bước');
    const keys = new Set();
    return list.map((s, i) => {
      s = s || {};
      const name = String(s.name || '').trim().slice(0, 200);
      if (!name) throw badRequest(`Bước duyệt thứ ${i + 1} chưa có tên`);
      const type = String(s.approver_type || '');
      if (!APPROVER_TYPES[type]) throw badRequest(`Bước "${name}": loại người duyệt không hợp lệ`);
      let key = String(s.key || '').trim();
      if (!/^[a-z0-9_]{1,40}$/i.test(key) || keys.has(key)) {
        do key = `b${crypto.randomBytes(4).toString('hex')}`; while (keys.has(key));
      }
      keys.add(key);
      const out = { key, name, approver_type: type };
      if (type === 'user') {
        const uid = Number(s.user_id);
        if (!Number.isInteger(uid) || !userExists(uid)) throw badRequest(`Bước "${name}": cần chọn người duyệt`);
        out.user_id = uid;
      }
      if (type === 'users') {
        const ids = uniqInts(s.user_ids).filter(userExists);
        if (!ids.length) throw badRequest(`Bước "${name}": cần chọn ít nhất một người duyệt`);
        if (ids.length > MAX_PICK) throw badRequest(`Bước "${name}": tối đa ${MAX_PICK} người duyệt`);
        out.user_ids = ids;
      }
      if (type === 'role') {
        const role = String(s.role || '');
        if (!db.get('SELECT 1 FROM roles WHERE code = ?', role)) throw badRequest(`Bước "${name}": cần chọn vai trò`);
        out.role = role;
      }
      if (type === 'flexible') {
        out.candidates_all = !!s.candidates_all;
        if (!out.candidates_all) {
          const ids = uniqInts(s.candidates).filter(userExists);
          if (!ids.length) throw badRequest(`Bước "${name}": cần chọn danh sách người duyệt để người đề xuất lựa chọn (hoặc chọn “toàn bộ nhân sự”)`);
          if (ids.length > 200) throw badRequest(`Bước "${name}": danh sách lựa chọn tối đa 200 người`);
          out.candidates = ids;
        }
        out.required = !!s.required;
        const max = s.max === undefined || s.max === null || s.max === '' ? 1 : Number(s.max);
        if (!Number.isInteger(max) || max < 1 || max > MAX_PICK) throw badRequest(`Bước "${name}": số người được chọn tối đa phải từ 1 đến ${MAX_PICK}`);
        out.max = max;
      }
      out.mode = stepMode({ ...s, approver_type: type });
      if (s.sla_hours !== undefined && s.sla_hours !== null && String(s.sla_hours).trim() !== '') {
        const h = Number(String(s.sla_hours).replace(',', '.'));
        if (!Number.isFinite(h) || h < 0 || h > 2000) throw badRequest(`Bước "${name}": SLA phải là số giờ từ 0 đến 2000`);
        if (h > 0) out.sla_hours = Math.round(h * 100) / 100;
      }
      const cond = F.normCondition(s.condition, fields, name);
      if (cond) out.condition = cond;
      const dc = normDeptCondition(s.dept_condition, name);
      if (dc) out.dept_condition = dc;
      // Điều kiện kết hợp AND/OR theo nhóm (trường, công thức, phòng/tổ người đề xuất)
      const ct = K.normCondTree(s.cond, fields, { where: `Điều kiện của bước "${name}"`, kinds: ['field', 'expr', 'dept'], deptExists });
      if (ct) out.cond = ct;
      if (s.note) out.note = String(s.note).trim().slice(0, 500);
      return out;
    });
  }
  /** Người theo dõi theo điều kiện của loại đề xuất: [{ cond, user_ids }]. */
  function normCondFollowers(list, fields) {
    if (list === undefined || list === null) return [];
    if (typeof list === 'string') list = parseJson(list, []);
    if (!Array.isArray(list)) throw badRequest('Người theo dõi theo điều kiện không hợp lệ');
    if (list.length > 20) throw badRequest('Tối đa 20 quy tắc người theo dõi theo điều kiện');
    return list.map((x, i) => {
      const ids = uniqInts(x && x.user_ids).filter(userExists).slice(0, 50);
      if (!ids.length) throw badRequest(`Quy tắc người theo dõi thứ ${i + 1}: cần chọn người theo dõi`);
      const cond = K.normCondTree(x.cond, fields, { where: `Quy tắc người theo dõi thứ ${i + 1}`, kinds: ['field', 'expr', 'dept'], deptExists });
      return { cond, user_ids: ids };
    });
  }

  function deptCondText(dc) {
    if (!dc || !dc.ids || !dc.ids.length) return '';
    return `Người đề xuất ${DEPT_OPS[dc.op] || 'thuộc'} ${dc.ids.map(deptName).join(', ')} (kể cả phòng/tổ trực thuộc)`;
  }
  const stepCondText = (s, fields) => [deptCondText(s.dept_condition), F.condText(s.condition, fields),
    K.condTreeText(s.cond, fields, { deptName })].filter(Boolean).join('; ');
  function deptMatch(dc, deptId, tree) {
    const set = rbac.withDescendants(dc.ids, tree);
    const inside = !!deptId && set.has(deptId);
    return dc.op === 'not_in' ? !inside : inside;
  }
  /** Bước có điều kiện tham chiếu trường dành cho người duyệt (trực tiếp hoặc qua công thức)? */
  function condUsesApproverFields(s, fields) {
    const ap = new Set(fields.filter((f) => f.approver_step).map((f) => f.key));
    if (!ap.size) return false;
    // Trường công thức phụ thuộc trường người duyệt cũng tính là trường người duyệt
    for (let i = 0; i < 5; i++) {
      for (const f of fields) {
        if (f.type !== 'formula' || ap.has(f.key)) continue;
        try { if (K.formulaRefs(K.parseFormula(f.formula)).some((x) => ap.has(x.split('.')[0]))) ap.add(f.key); } catch (_) { /* bỏ qua */ }
      }
    }
    if (s.condition && ap.has(s.condition.field)) return true;
    for (const g of (s.cond && s.cond.groups) || []) {
      for (const it of g.items || []) {
        if (it.kind === 'field' && ap.has(it.field)) return true;
        if (it.kind === 'expr') { try { if (K.formulaRefs(K.parseFormula(it.expr)).some((x) => ap.has(x.split('.')[0]))) return true; } catch (_) { /* bỏ qua */ } }
      }
    }
    return false;
  }
  /** Đánh giá toàn bộ điều kiện của một bước (phòng người đề xuất, điều kiện đơn, điều kiện nhóm AND/OR). */
  function stepMatches(s, fields, data, reqDept, tree = rbac.deptTree()) {
    if (s.dept_condition && !deptMatch(s.dept_condition, reqDept, tree)) return false;
    if (s.condition && !F.evalCondition(s.condition, fields, data)) return false;
    if (s.cond && !K.evalCondTree(s.cond, { fields, data, deptMatch: (ids) => !!reqDept && rbac.withDescendants(ids, tree).has(reqDept) })) return false;
    return true;
  }

  /**
   * Chuẩn hóa lựa chọn người duyệt của người đề xuất cho các bước "tự chọn": { [mã bước]: [userId] }.
   * lenient = true (xem trước): bỏ lựa chọn không hợp lệ thay vì báo lỗi.
   */
  function normChoices(type, input, requesterId, { lenient = false } = {}) {
    input = parseJson(input, {});
    if (!input || typeof input !== 'object' || Array.isArray(input)) input = {};
    const out = {};
    (type.steps || []).forEach((s, i) => {
      if (s.approver_type !== 'flexible') return;
      const key = stepKey(s, i);
      let ids = uniqInts(input[key]);
      if (!ids.length) return;
      const allowed = s.candidates_all ? null : new Set(s.candidates || []);
      const ok = [];
      for (const id of ids) {
        let err = null;
        if (id === requesterId) err = `Bước “${s.name}”: không thể chọn chính người đề xuất`;
        else if (allowed && !allowed.has(id)) err = `Bước “${s.name}”: ${nameOf(id)} không thuộc danh sách được chọn`;
        else if (!isActiveUser(id)) err = `Bước “${s.name}”: ${nameOf(id)} không còn hoạt động`;
        if (err) { if (lenient) continue; throw badRequest(err); }
        ok.push(id);
      }
      ids = ok;
      const max = s.max || 1;
      if (ids.length > max) {
        if (!lenient) throw badRequest(`Bước “${s.name}”: chỉ được chọn tối đa ${max} người`);
        ids = ids.slice(0, max);
      }
      if (ids.length) out[key] = ids;
    });
    return out;
  }

  // ------------------------------------------------------------------ Đề xuất
  const get = (id) => db.get('SELECT * FROM req_requests WHERE id = ? AND deleted_at IS NULL', id);
  const followerIds = (rid) => db.all('SELECT user_id FROM req_followers WHERE request_id = ?', rid).map((r) => r.user_id);
  const isFollower = (rid, uid) => !!db.get('SELECT 1 FROM req_followers WHERE request_id = ? AND user_id = ?', rid, uid);
  const isApproverAny = (rid, uid) => !!db.get('SELECT 1 FROM req_approvers WHERE request_id = ? AND user_id = ?', rid, uid);
  const isStarred = (rid, uid) => !!db.get('SELECT 1 FROM req_stars WHERE request_id = ? AND user_id = ?', rid, uid);
  const currentStep = (r) => (r && r.current_step_id ? db.get('SELECT * FROM req_steps WHERE id = ?', r.current_step_id) : null);
  const myPendingRow = (r, uid) => {
    if (!r || r.status !== 'pending' || !r.current_step_id) return null;
    return db.get(`SELECT a.* FROM req_approvers a JOIN req_steps s ON s.id = a.step_id
                   WHERE a.step_id = ? AND a.user_id = ? AND a.status = 'pending' AND s.status = 'pending'`, r.current_step_id, uid);
  };
  const pendingApprovers = (stepId) => db.all(`SELECT user_id FROM req_approvers WHERE step_id = ? AND status = 'pending'`, stepId).map((x) => x.user_id);
  const countFiles = (rid) => db.value(`SELECT COUNT(*) FROM files WHERE entity = 'request' AND entity_id = ? AND deleted_at IS NULL`, rid) || 0;
  const hasActedOn = (rid, uid) => !!db.get('SELECT 1 FROM req_approvers WHERE request_id = ? AND acted_by = ?', rid, uid);

  /**
   * Lượt duyệt người dùng được xử lý ở bước hiện tại: của chính mình, hoặc (theo ủy quyền) của người đã ủy quyền cho mình.
   * Không xử lý thay trên đề xuất do chính mình lập. Trả về { row, onBehalf } hoặc null.
   */
  function actorRow(r, uid) {
    const own = myPendingRow(r, uid);
    if (own) return { row: own, onBehalf: null };
    if (!r || r.status !== 'pending' || !r.current_step_id || r.requester_id === uid) return null;
    const ps = principalsOf(uid);
    if (!ps.length) return null;
    const row = db.get(`SELECT a.* FROM req_approvers a JOIN req_steps s ON s.id = a.step_id
                        WHERE a.step_id = ? AND a.status = 'pending' AND s.status = 'pending' AND a.user_id IN (${ps.map(() => '?').join(',')})
                        ORDER BY a.grp, a.id LIMIT 1`, r.current_step_id, ...ps);
    return row ? { row, onBehalf: row.user_id } : null;
  }

  function canView(user, r) {
    if (!r || !user) return false;
    if (r.requester_id === user.id || r.created_by === user.id) return true;
    if (r.status === 'draft') return rbac.isAdmin(user);
    if (rbac.can(user, PERM.viewAll)) return true;
    if (isFollower(r.id, user.id) || isApproverAny(r.id, user.id)) return true;
    if (r.department_id && user.managedDeptIds.includes(r.department_id)) return true;
    // Ủy quyền: đề xuất đang chờ người ủy quyền duyệt, hoặc đã từng xử lý thay
    if (hasActedOn(r.id, user.id)) return true;
    if (r.status === 'pending' && actorRow(r, user.id)) return true;
    return false;
  }

  /** Điều kiện SQL các đề xuất người dùng được xem (bí danh bảng r). */
  function visibleWhere(user, alias = 'r') {
    if (rbac.can(user, PERM.viewAll)) return { where: `(${alias}.status <> 'draft' OR ${alias}.requester_id = ?)`, params: [user.id] };
    const params = [user.id, user.id, user.id, user.id];
    let where = `(${alias}.requester_id = ? OR (${alias}.status <> 'draft' AND (
        EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = ${alias}.id AND f.user_id = ?)
        OR EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = ${alias}.id AND (a.user_id = ? OR a.acted_by = ?))`;
    if (user.managedDeptIds.length) {
      where += ` OR ${alias}.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`;
      params.push(...user.managedDeptIds);
    }
    const ps = principalsOf(user.id);
    if (ps.length) {
      where += ` OR (${alias}.status = 'pending' AND ${alias}.requester_id <> ? AND EXISTS (SELECT 1 FROM req_approvers ad
                  WHERE ad.step_id = ${alias}.current_step_id AND ad.status = 'pending' AND ad.user_id IN (${ps.map(() => '?').join(',')})))`;
      params.push(user.id, ...ps);
    }
    where += ')))';
    return { where, params };
  }

  function watchers(rid) {
    const r = get(rid);
    if (!r) return [];
    const appr = db.all(`SELECT DISTINCT a.user_id FROM req_approvers a JOIN req_steps s ON s.id = a.step_id
                         WHERE a.request_id = ? AND s.round = ? AND s.status <> 'waiting' AND a.status NOT IN ('skipped','queued')`, rid, r.round).map((x) => x.user_id);
    return [r.requester_id, ...followerIds(rid), ...appr];
  }

  /** Ghi lịch sử; onBehalf = người ủy quyền khi thao tác theo ủy quyền (hiển thị “B (thay mặt A)”). */
  function hist(rid, uid, action, text, onBehalf = null) {
    db.run('INSERT INTO req_history (request_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)',
      rid, uid, action, String(text || '').slice(0, 4000), now(), onBehalf || null);
  }
  function setFollowers(rid, ids, requesterId) {
    db.run('DELETE FROM req_followers WHERE request_id = ?', rid);
    for (const id of [...new Set((ids || []).map(Number).filter(Number.isInteger))]) {
      if (id === requesterId) continue;
      if (!userExists(id)) continue;
      db.run('INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)', rid, id);
    }
  }
  const link = (r) => `/requests/${r.id}`;
  const label = (r) => `${r.code ? `${r.code} ` : ''}${r.counter_label ? `(số ${r.counter_label}) ` : ''}${r.title}`;
  function notifyReq(r, userIds, title, body, actorId, type = 'request') {
    return notify.send(userIds, { type, title: `${title}: ${label(r)}`, body: body || null, link: link(r), entity: 'request', entityId: r.id, actorId });
  }
  /** Thông báo người duyệt + người đang được họ ủy quyền (trừ người đề xuất). */
  function notifyApprovers(r, ids, title, body, actorId, type = 'request.approve') {
    const list = [...new Set((ids || []).map(Number))];
    notifyReq(r, list, title, body, actorId, type);
    for (const a of list) {
      const ds = delegatesOf(a).filter((d) => d !== r.requester_id && !list.includes(d));
      if (ds.length) notifyReq(r, ds, `${title} (thay mặt ${nameOf(a)}, theo ủy quyền)`, body, actorId, type);
    }
  }
  /** Báo người ủy quyền biết người được ủy quyền đã xử lý thay. */
  function notifyPrincipal(r, onBehalf, user, what, note) {
    if (onBehalf) notifyReq(r, [onBehalf], `${user.full_name} (được bạn ủy quyền) đã ${what}`, note || null, user.id);
  }

  // ------------------------------------------------------------------ SLA theo giờ làm việc
  const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function workIntervals() {
    const g = (k, d) => settings.get(k, d) || d;
    return [[g('work.morning_start', '07:30'), g('work.morning_end', '11:30')], [g('work.afternoon_start', '13:00'), g('work.afternoon_end', '17:00')]]
      .map(([a, b]) => [toMin(a), toMin(b)]).filter(([a, b]) => a !== null && b !== null && b > a);
  }
  /** Cộng số giờ làm việc (theo giờ hành chính & lịch nghỉ) vào thời điểm 'YYYY-MM-DD HH:MM:SS'. */
  function addWorkingHours(start, hours) {
    let remaining = Math.max(1, Math.round(Number(hours) * 60));
    const intervals = workIntervals();
    const d = calendar.parse(start);
    let m = (toMin(String(start).slice(11, 16)) || 0);
    if (!intervals.length) {
      const x = new Date(d.getTime() + (m + remaining) * 60000);
      return now(x);
    }
    const hs = calendar.holidaySet();
    for (let guard = 0; guard < 3700; guard++) {
      const ds = calendar.ymd(d);
      if (calendar.isWorkingDay(ds, hs)) {
        for (const [a, b] of intervals) {
          const from = Math.max(a, m);
          if (from >= b) continue;
          const avail = b - from;
          if (remaining <= avail) { const t = from + remaining; return `${ds} ${pad2(Math.floor(t / 60))}:${pad2(t % 60)}:00`; }
          remaining -= avail;
        }
      }
      d.setDate(d.getDate() + 1); m = 0;
    }
    return null;
  }
  const isOverdueStep = (s, t = now()) => !!(s && s.status === 'pending' && s.due_at && s.due_at < t);

  // ------------------------------------------------------------------ Lập luồng duyệt
  function resolveStep(step, idx, requesterId, choices) {
    let ids = [];
    switch (step.approver_type) {
      case 'direct_manager': { const h = rbac.directManagerOf(requesterId); if (h) ids = [h]; break; }
      case 'dept_head': { const h = rbac.deptHeadOf(requesterId); if (h) ids = [h]; break; }
      case 'dept_leader': { const h = rbac.deptLeaderOf(requesterId); if (h) ids = [h]; break; }
      case 'director': { const d = rbac.directorId(); if (d) ids = [d]; break; }
      case 'user': if (step.user_id) ids = [step.user_id]; break;
      case 'users': ids = step.user_ids || []; break;
      case 'role': ids = rbac.usersWithRole(step.role); break;
      case 'flexible': ids = (choices && choices[stepKey(step, idx)]) || []; break;
      default: break;
    }
    return [...new Set(ids.map(Number))].filter(isActiveUser);
  }

  /**
   * Tính người duyệt từng bước: bỏ bước có điều kiện (trường / phòng người đề xuất) không thỏa, bỏ người duyệt trùng người đề xuất,
   * bước tự chọn tùy chọn mà không chọn ai → bỏ qua; bước tự chọn bắt buộc chưa chọn → strict: báo lỗi;
   * không xác định được người duyệt (bước tự động) → chuyển Giám đốc; gộp bước liên tiếp trùng người duyệt.
   */
  function buildPlan(type, data, requesterId, { choices = {}, strict = false, slaOverrides = {} } = {}) {
    const plan = [];
    let prevKey = null;
    const reqDept = requesterDept(requesterId);
    const tree = rbac.deptTree();
    type.steps.forEach((s, i) => {
      const key = stepKey(s, i);
      // Người đề xuất sửa SLA (loại đề xuất cho phép)
      const ov = type.sla_editable && slaOverrides && slaOverrides[key] !== undefined ? slaOverrides[key] : undefined;
      const item = {
        step_no: i + 1, key, name: s.name, approver_type: s.approver_type, mode: stepMode(s), sla_hours: ov !== undefined ? (ov || null) : (s.sla_hours || null),
        sla_default: s.sla_hours || null,
        condition_text: stepCondText(s, type.fields) || null, approvers: [], status: 'waiting', skip_reason: null, note: null,
        flexible: s.approver_type === 'flexible' ? { required: !!s.required, max: s.max || 1, candidates_all: !!s.candidates_all } : null,
        missing: false, cond_skipped: false,
        cond_json: s.condition || s.cond || s.dept_condition ? JSON.stringify({ condition: s.condition || null, cond: s.cond || null, dept_condition: s.dept_condition || null }) : null,
      };
      // Điều kiện dựa trên trường do người duyệt điền (VD số tiền chốt) → chưa xét lúc gửi, xét lại khi phiếu đến bước
      const deferred = condUsesApproverFields(s, type.fields);
      const condFail = deferred ? false : !stepMatches(s, type.fields, data, reqDept, tree);
      if (deferred) item.condition_text = `${item.condition_text} (xét khi đến bước, theo thông tin người duyệt điền)`;
      if (condFail) {
        item.status = 'skipped'; item.cond_skipped = true; item.skip_reason = `Không áp dụng (điều kiện: ${item.condition_text})`;
        plan.push(item); return;
      }
      let ids = resolveStep(s, i, requesterId, choices);
      if (s.approver_type === 'flexible') {
        ids = ids.filter((id) => id !== requesterId);
        if (!ids.length) {
          if (s.required) {
            if (strict) throw badRequest(`Bước “${s.name}”: cần chọn người duyệt`);
            item.missing = true; item.note = 'Chưa chọn người duyệt (bắt buộc)';
            plan.push(item); return;
          }
          item.status = 'skipped'; item.skip_reason = 'Người đề xuất không chọn người duyệt (bước tùy chọn)';
          plan.push(item); return;
        }
      } else if (!ids.length) {
        const d = rbac.directorId();
        ids = d && isActiveUser(d) ? [d] : [];
        item.note = 'Không xác định được người duyệt theo cấu hình – chuyển Giám đốc';
      }
      const hadSelf = ids.includes(requesterId);
      ids = ids.filter((id) => id !== requesterId);
      if (!ids.length) {
        item.status = 'skipped';
        item.skip_reason = hadSelf ? 'Người duyệt trùng người đề xuất' : 'Không xác định được người duyệt';
        plan.push(item); return;
      }
      const apprKey = [...ids].sort((a, b) => a - b).join(',');
      item.approvers = ids;
      if (apprKey === prevKey) {
        item.status = 'skipped'; item.skip_reason = 'Trùng người duyệt bước trước';
        plan.push(item); return;
      }
      prevKey = apprKey;
      plan.push(item);
    });
    return plan;
  }

  function nextCode() {
    const year = Number(now().slice(0, 4));
    const seq = (db.value('SELECT COALESCE(MAX(code_seq), 0) FROM req_requests WHERE code_year = ?', year) || 0) + 1;
    return { code: `ĐX-${year}-${String(seq).padStart(4, '0')}`, code_year: year, code_seq: seq };
  }

  function formatCounter(pattern, n, at) {
    const [y, mo, d] = String(at).slice(0, 10).split('-');
    return String(pattern || COUNTER_DEFAULT)
      .replace(/\{counter\}/g, String(n)).replace(/\{day\}/g, d).replace(/\{month\}/g, mo).replace(/\{year\}/g, y);
  }
  /** Cấp số bộ đếm của loại đề xuất (gọi trong giao dịch). */
  function issueCounter(typeId, at) {
    const row = db.get('SELECT counter_value, counter_start, counter_pattern FROM req_types WHERE id = ?', typeId);
    const n = Math.max((row.counter_value || 0) + 1, row.counter_start || 1);
    db.run('UPDATE req_types SET counter_value = ? WHERE id = ?', n, typeId);
    return { counter_no: n, counter_label: formatCounter(row.counter_pattern, n, at) };
  }

  function insertApprovers(stepId, rid, ids, mode, t) {
    ids.forEach((uid, i) => db.insert('req_approvers', {
      step_id: stepId, request_id: rid, user_id: uid, grp: mode === 'any' ? 1 : i + 1, kind: 'auto',
      status: mode === 'sequential' && i > 0 ? 'queued' : 'pending', created_at: t,
    }));
  }

  /** Tuần tự: chuyển lượt cho người kế tiếp đang chờ (bỏ qua người không còn hoạt động). Trả về id người được chuyển lượt. */
  function promoteQueued(r, step, actorId, { silent = false } = {}) {
    const t = now();
    for (;;) {
      const q = db.get(`SELECT * FROM req_approvers WHERE step_id = ? AND status = 'queued' ORDER BY grp, id LIMIT 1`, step.id);
      if (!q) return null;
      if (!isActiveUser(q.user_id)) { db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE id = ?`, t, q.id); continue; }
      db.run(`UPDATE req_approvers SET status = 'pending' WHERE id = ?`, q.id);
      if (!silent) {
        hist(r.id, null, 'turn', `bước “${step.name}”: đến lượt ${nameOf(q.user_id)} duyệt`);
        notifyApprovers(r, [q.user_id], 'Đến lượt bạn duyệt đề xuất', `Bước ${step.step_no}: ${step.name} — người đề xuất: ${nameOf(r.requester_id)}`, actorId, 'request.approve');
      }
      return q.user_id;
    }
  }

  /** Kích hoạt bước chờ kế tiếp trong vòng duyệt; không còn bước → đề xuất được duyệt. Trả về bước mới hoặc null. */
  function activateNext(r, actorId, afterStepNo = 0) {
    const t = now();
    const next = db.get(`SELECT * FROM req_steps WHERE request_id = ? AND round = ? AND status = 'waiting' AND step_no > ?
                         ORDER BY step_no LIMIT 1`, r.id, r.round, afterStepNo);
    if (!next) {
      db.update('req_requests', r.id, { status: 'approved', current_step_id: null, decided_at: t, updated_at: t });
      return null;
    }
    // Đánh giá lại điều kiện của bước theo dữ liệu hiện tại (VD: trường người duyệt điền ở bước trước — số tiền chốt)
    if (next.cond_json && afterStepNo > 0) {
      const c = parseJson(next.cond_json, null);
      const cur = get(r.id);
      const fields = parseJson(cur.fields, []);
      if (c && !stepMatches(c, fields, parseJson(cur.data, {}), cur.department_id || requesterDept(cur.requester_id))) {
        db.update('req_steps', next.id, { status: 'skipped', skip_reason: 'Không áp dụng (điều kiện không còn thỏa theo thông tin người duyệt đã điền)' });
        db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND status IN ('pending','queued')`, t, next.id);
        hist(r.id, null, 'skip', `bỏ qua bước “${next.name}” do điều kiện không còn thỏa`);
        return activateNext(r, actorId, next.step_no);
      }
    }
    // Người duyệt đã nghỉ việc / bị khóa tài khoản kể từ lúc gửi → bỏ qua; không còn ai → chuyển Giám đốc (hoặc bỏ bước)
    for (const a of db.all(`SELECT id, user_id FROM req_approvers WHERE step_id = ? AND status IN ('pending','queued')`, next.id)) {
      if (!isActiveUser(a.user_id)) db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE id = ?`, t, a.id);
    }
    if (!pendingApprovers(next.id).length) promoteQueued(r, next, actorId, { silent: true });
    if (!pendingApprovers(next.id).length) {
      const d = rbac.directorId();
      if (d && isActiveUser(d) && d !== r.requester_id) {
        db.insert('req_approvers', { step_id: next.id, request_id: r.id, user_id: d, grp: 1, kind: 'auto', status: 'pending', created_at: t });
        hist(r.id, null, 'fallback', `bước “${next.name}”: người duyệt không còn hoạt động – chuyển Giám đốc duyệt`);
      } else {
        db.update('req_steps', next.id, { status: 'skipped', skip_reason: 'Người duyệt không còn hoạt động' });
        return activateNext(r, actorId, next.step_no);
      }
    }
    const due = next.sla_hours ? addWorkingHours(t, next.sla_hours) : null;
    db.update('req_steps', next.id, { status: 'pending', activated_at: t, due_at: due });
    db.update('req_requests', r.id, { status: 'pending', current_step_id: next.id, updated_at: t });
    const ids = pendingApprovers(next.id);
    notifyApprovers(r, ids, 'Đề xuất cần bạn duyệt', `Bước ${next.step_no}: ${next.name} — người đề xuất: ${nameOf(r.requester_id)}${due ? ` — hạn xử lý ${due.slice(11, 16)} ${due.slice(8, 10)}/${due.slice(5, 7)}/${due.slice(0, 4)}` : ''}`, actorId, 'request.approve');
    return next;
  }

  /** Gửi đề xuất (lần đầu hoặc gửi lại sau khi bị trả lại) → tạo vòng duyệt mới. */
  function submit(user, r) {
    if (r.requester_id !== user.id && !rbac.isAdmin(user)) throw forbidden('Chỉ người đề xuất được gửi đề xuất');
    if (!['draft', 'returned'].includes(r.status)) throw badRequest('Đề xuất không ở trạng thái nháp / trả lại');
    const type = getType(r.type_id);
    if (!type) throw badRequest('Loại đề xuất đã bị xóa — không thể gửi');
    if (!type.is_active) throw badRequest('Loại đề xuất đã ngừng sử dụng — không thể gửi');
    if (isRestricted(type)) {
      const requester = r.requester_id === user.id ? user : rbac.loadUser(r.requester_id);
      if (!canUseType(requester, type)) throw forbidden(`Người đề xuất không thuộc phạm vi được sử dụng loại đề xuất “${type.name}” (${scopeText(type)})`);
    }
    const old = parseJson(r.data, {});
    const data = F.validateData(type.fields, old, db, { base: old, tables: ctx.tablesService, checkFiles: fileChecker(user, r.id) });
    const choices = normChoices(type, r.approver_choices, r.requester_id);
    const slaOverrides = type.sla_editable ? normSlaOverrides(type, r.sla_overrides) : {};
    if (type.attach_required && !countFiles(r.id)) throw badRequest(`Cần đính kèm: ${type.attach_label || 'tài liệu'}`);
    const plan = buildPlan(type, data, r.requester_id, { choices, strict: true, slaOverrides });
    const t = now();
    const round = (r.round || 0) + 1;
    const upd = {
      fields: JSON.stringify(type.fields), type_name: type.name, data: JSON.stringify(data), approver_choices: JSON.stringify(choices),
      sla_overrides: JSON.stringify(slaOverrides), round, submitted_at: t, updated_at: t, decided_at: null, decided_note: null,
    };
    if (!r.code) Object.assign(upd, nextCode());
    if (type.counter_enabled && !r.counter_no) Object.assign(upd, issueCounter(type.id, t));
    db.update('req_requests', r.id, upd);
    for (const p of plan) {
      const sid = db.insert('req_steps', {
        request_id: r.id, round, step_no: p.step_no, name: p.name, approver_type: p.approver_type, condition_text: p.condition_text,
        status: p.status, skip_reason: p.skip_reason || p.note || null, step_key: p.key, mode: p.mode, sla_hours: p.sla_hours || null,
        cond_json: p.status === 'waiting' ? p.cond_json : null,
      });
      if (p.status === 'waiting') insertApprovers(sid, r.id, p.approvers, p.mode, t);
    }
    // Người theo dõi theo điều kiện của loại đề xuất
    const condF = condFollowersFor(type, data, r.requester_id).filter((id) => !isFollower(r.id, id) && id !== r.requester_id);
    for (const id of condF) db.run('INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)', r.id, id);
    if (condF.length) hist(r.id, null, 'followers', `thêm người theo dõi theo điều kiện: ${condF.map(nameOf).join(', ')}`);
    const fresh = get(r.id);
    hist(r.id, user.id, r.status === 'returned' ? 'resubmit' : 'submit',
      `${r.status === 'returned' ? `gửi lại đề xuất (vòng duyệt ${round})` : 'gửi đề xuất'}${upd.counter_label ? ` — số ${upd.counter_label}` : ''}`);
    const first = activateNext(fresh, user.id, 0);
    const after = get(r.id);
    if (!first) hist(r.id, null, 'auto_approve', 'đề xuất được duyệt tự động (không có bước duyệt nào áp dụng)');
    notifyReq(after, followerIds(r.id), `${user.full_name} ${r.status === 'returned' ? 'gửi lại' : 'gửi'} đề xuất`, null, user.id);
    if (round === 1) queueEvent('request.created', after, user.id);
    if (!first) queueEvent('request.approved', after, user.id, { auto: true });
    return after;
  }

  /** SLA người đề xuất đặt lại cho từng bước: { mã bước: số giờ (0 = không giới hạn) }. */
  function normSlaOverrides(type, input) {
    input = parseJson(input, {});
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    const out = {};
    (type.steps || []).forEach((s, i) => {
      const k = stepKey(s, i);
      if (input[k] === undefined || input[k] === null || String(input[k]).trim() === '') return;
      const h = Number(String(input[k]).replace(',', '.'));
      if (!Number.isFinite(h) || h < 0 || h > 2000) throw badRequest(`Bước “${s.name}”: SLA phải là số giờ từ 0 đến 2000`);
      out[k] = Math.round(h * 100) / 100;
    });
    return out;
  }
  /** Người theo dõi thêm theo điều kiện (đánh giá trên dữ liệu đề xuất). */
  function condFollowersFor(type, data, requesterId) {
    const rules = type.cond_followers || [];
    if (!rules.length) return [];
    const reqDept = requesterDept(requesterId);
    const tree = rbac.deptTree();
    const ids = new Set();
    for (const r of rules) {
      const ok = !r.cond || K.evalCondTree(r.cond, { fields: type.fields, data, deptMatch: (x) => !!reqDept && rbac.withDescendants(x, tree).has(reqDept) });
      if (ok) for (const id of r.user_ids || []) if (isActiveUser(id)) ids.add(Number(id));
    }
    return [...ids];
  }
  /** Kiểm tra tệp của trường "nhiều tệp": đã gắn vào đề xuất này hoặc do chính người dùng vừa tải lên (chưa gắn). */
  function fileChecker(user, rid) {
    return (ids, f) => {
      for (const id of ids) {
        const x = db.get('SELECT id, entity, entity_id, uploaded_by, deleted_at FROM files WHERE id = ?', id);
        const ok = x && !x.deleted_at && ((x.entity === 'request' && rid && x.entity_id === rid) || (!x.entity && user && x.uploaded_by === user.id));
        if (!ok) throw badRequest(`${f.label}: tệp #${id} không hợp lệ (không tồn tại hoặc không do bạn tải lên)`);
      }
    };
  }
  /** Gắn các tệp của trường "nhiều tệp" vào đề xuất. */
  function attachFieldFiles(user, fields, rid, data) {
    const ids = [];
    for (const f of fields || []) if (f.type === 'files' && Array.isArray(data[f.key])) ids.push(...data[f.key]);
    if (ids.length) ctx.files.attach(user, ids, 'request', rid);
  }

  // ------------------------------------------------------------------ Sự kiện liên module (phát SAU khi giao dịch thành công)
  const outbox = [];
  function queueEvent(name, r, actorId, extra = {}) {
    if (!r) return;
    outbox.push([name, {
      id: r.id, type: 'request', title: r.title, code: r.code || null, counter_label: r.counter_label || null,
      type_id: r.type_id, type_name: r.type_name || null, status: r.status, requester_id: r.requester_id, department_id: r.department_id || null,
      actor_id: actorId || null, ...extra,
    }]);
  }
  /** Chạy fn trong giao dịch; phát các sự kiện đã xếp hàng khi giao dịch ngoài cùng hoàn tất. */
  function tx(fn) {
    const mark = outbox.length;
    let out;
    try { out = db.tx(fn); } catch (e) { outbox.length = mark; throw e; }
    if (!db.txDepth) {
      const evs = outbox.splice(0);
      if (ctx.events) for (const [n, p] of evs) { try { ctx.events.emit(n, p); } catch (e) { console.error('[requests] event', n, e.message); } }
    }
    return out;
  }

  /** Kiểm tra quyền xử lý bước hiện tại (của mình hoặc theo ủy quyền qua ctx.delegation). */
  function requireActor(user, r) {
    if (r.status !== 'pending') throw badRequest('Đề xuất không ở trạng thái chờ duyệt');
    const a = actorRow(r, user.id);
    if (!a) throw forbidden('Bạn không phải người duyệt ở bước hiện tại (hoặc chưa đến lượt bạn)');
    return { row: a.row, step: currentStep(r), onBehalf: a.onBehalf };
  }

  /** Các trường dành cho người duyệt ở bước (theo mã bước). */
  function approverFieldsOf(r, step) {
    if (!step || !step.step_key) return [];
    return parseJson(r.fields, []).filter((f) => f.approver_step === step.step_key && !F.NO_INPUT.includes(f.type));
  }
  /** Lưu thông tin người duyệt điền ở bước hiện tại (bắt buộc theo cấu hình), tính lại công thức. */
  function saveApproverData(user, r, step, input, { draft = false } = {}) {
    const afs = approverFieldsOf(r, step);
    if (!afs.length) return [];
    const fields = parseJson(r.fields, []);
    const old = parseJson(r.data, {});
    const keys = new Set(afs.map((f) => f.key));
    const data = F.validateData(fields, input || {}, db, { draft, base: old, only: (f) => keys.has(f.key), tables: ctx.tablesService, checkFiles: fileChecker(user, r.id) });
    const merged = { ...old, ...data };
    K.computeFormulas(fields, merged);
    db.update('req_requests', r.id, { data: JSON.stringify(merged), updated_at: now() });
    attachFieldFiles(user, afs, r.id, merged);
    const changed = afs.filter((f) => JSON.stringify(merged[f.key] ?? null) !== JSON.stringify(old[f.key] ?? null)).map((f) => f.label);
    return changed;
  }

  function approve(user, r, note, input = null) {
    const { row, step, onBehalf } = requireActor(user, r);
    const t = now();
    const filled = saveApproverData(user, r, step, input);
    if (filled.length) hist(r.id, user.id, 'approver_data', `điền thông tin bước “${step.name}”: ${filled.join(', ')}`, onBehalf);
    db.update('req_approvers', row.id, { status: 'approved', note: note || null, acted_at: t, acted_by: user.id });
    // Nhóm của người này đã đạt → những người cùng nhóm (chế độ "một người bất kỳ") không cần duyệt nữa
    db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND grp = ? AND status = 'pending'`, t, step.id, row.grp);
    hist(r.id, user.id, 'approve', `duyệt bước ${step.step_no} “${step.name}”${note ? `: ${note}` : ''}`, onBehalf);
    notifyPrincipal(r, onBehalf, user, `duyệt thay bạn bước “${step.name}”`, note);
    const remaining = db.value(`SELECT COUNT(*) FROM req_approvers WHERE step_id = ? AND status = 'pending'`, step.id);
    if (remaining) return { stepDone: false, onBehalf };
    // Tuần tự: chuyển lượt cho người kế tiếp trong bước
    const nextUser = promoteQueued(r, step, user.id);
    if (nextUser) return { stepDone: false, nextApprover: nextUser, onBehalf };
    db.update('req_steps', step.id, { status: 'approved', decided_at: t });
    const next = activateNext(r, user.id, step.step_no);
    const after = get(r.id);
    if (!next) {
      hist(r.id, null, 'approved', 'đề xuất đã được phê duyệt');
      notifyReq(after, [r.requester_id, ...followerIds(r.id)], `${actorName(user, onBehalf)} đã phê duyệt đề xuất`, note, user.id, 'request.approved');
      queueEvent('request.approved', after, user.id);
    } else {
      notifyReq(after, [r.requester_id], `Bước “${step.name}” đã được duyệt`, `Chuyển bước ${next.step_no}: ${next.name}`, user.id);
    }
    return { stepDone: true, final: !next, onBehalf };
  }

  function closeRound(r, stepStatus, step, t) {
    db.update('req_steps', step.id, { status: stepStatus, decided_at: t });
    db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND status IN ('pending','queued')`, t, step.id);
    db.run(`UPDATE req_steps SET status = 'cancelled' WHERE request_id = ? AND round = ? AND status = 'waiting'`, r.id, r.round);
  }

  function reject(user, r, note) {
    const { row, step, onBehalf } = requireActor(user, r);
    const t = now();
    db.update('req_approvers', row.id, { status: 'rejected', note, acted_at: t, acted_by: user.id });
    closeRound(r, 'rejected', step, t);
    db.update('req_requests', r.id, { status: 'rejected', current_step_id: null, decided_at: t, decided_note: note, updated_at: t });
    hist(r.id, user.id, 'reject', `từ chối tại bước ${step.step_no} “${step.name}”: ${note}`, onBehalf);
    notifyReq(r, [r.requester_id, ...followerIds(r.id)], `${actorName(user, onBehalf)} từ chối đề xuất`, note, user.id, 'request.rejected');
    notifyPrincipal(r, onBehalf, user, `từ chối thay bạn đề xuất ở bước “${step.name}”`, note);
    queueEvent('request.rejected', get(r.id), user.id, { step_name: step.name });
    return { onBehalf };
  }

  function giveBack(user, r, note) {
    const { row, step, onBehalf } = requireActor(user, r);
    const t = now();
    db.update('req_approvers', row.id, { status: 'returned', note, acted_at: t, acted_by: user.id });
    closeRound(r, 'returned', step, t);
    db.update('req_requests', r.id, { status: 'returned', current_step_id: null, decided_note: note, updated_at: t });
    hist(r.id, user.id, 'return', `trả lại yêu cầu bổ sung tại bước ${step.step_no} “${step.name}”: ${note}`, onBehalf);
    notifyReq(r, [r.requester_id, ...followerIds(r.id)], `${actorName(user, onBehalf)} trả lại đề xuất để bổ sung`, note, user.id, 'request.returned');
    notifyPrincipal(r, onBehalf, user, `trả lại thay bạn đề xuất ở bước “${step.name}”`, note);
    queueEvent('request.returned', get(r.id), user.id, { step_name: step.name });
    return { onBehalf };
  }

  /**
   * Chuyển quyền duyệt (giao hẳn bước) cho người khác: mọi lượt đang chờ / chờ đến lượt của bước hiện tại chuyển sang trạng thái
   * “đã giao bước”, người nhận trở thành người duyệt duy nhất của bước. Người thực hiện: người duyệt đang đến lượt (kể cả theo ủy quyền)
   * hoặc người quản lý loại đề xuất. Gọi trong giao dịch.
   */
  function transferStep(user, r, toId, note) {
    if (r.status !== 'pending') throw badRequest('Đề xuất không ở trạng thái chờ duyệt');
    const step = currentStep(r);
    if (!step || step.status !== 'pending') throw badRequest('Đề xuất không có bước đang chờ duyệt');
    const a = actorRow(r, user.id);
    const manager = rbac.can(user, PERM.types);
    if (!a && !manager) throw forbidden('Chỉ người duyệt đang đến lượt hoặc người quản lý loại đề xuất được giao bước cho người khác');
    if (!toId || !isActiveUser(toId)) throw badRequest('Người nhận không tồn tại hoặc đã ngừng hoạt động');
    if (toId === r.requester_id) throw badRequest('Không thể giao bước cho người đề xuất duyệt');
    if (toId === user.id && a) throw badRequest('Bạn đang là người duyệt của bước này');
    const t = now();
    const olds = db.all(`SELECT * FROM req_approvers WHERE step_id = ? AND status IN ('pending','queued')`, step.id);
    if (olds.length === 1 && olds[0].user_id === toId) throw badRequest(`${nameOf(toId)} đã là người duyệt duy nhất của bước`);
    db.run(`UPDATE req_approvers SET status = 'transferred', note = ?, acted_at = ?, acted_by = ? WHERE step_id = ? AND status IN ('pending','queued')`,
      note || null, t, user.id, step.id);
    db.insert('req_approvers', { step_id: step.id, request_id: r.id, user_id: toId, grp: 1, kind: 'transferred', status: 'pending', added_by: user.id, created_at: t });
    db.update('req_steps', step.id, { mode: 'sequential' });
    const onBehalf = a ? a.onBehalf : null;
    hist(r.id, user.id, 'transfer_step', `giao hẳn bước “${step.name}” cho ${nameOf(toId)} duyệt${olds.length ? ` (thay ${[...new Set(olds.map((x) => x.user_id))].map(nameOf).join(', ')})` : ''}${note ? `: ${note}` : ''}`, onBehalf);
    notifyApprovers(r, [toId], `${actorName(user, onBehalf)} giao bạn duyệt đề xuất`, note || `Bước ${step.step_no}: ${step.name}`, user.id, 'request.approve');
    const others = [...new Set(olds.map((x) => x.user_id))].filter((id) => id !== user.id && id !== toId);
    if (others.length) notifyReq(r, others, `Bước “${step.name}” đã được giao cho ${nameOf(toId)} duyệt`, note, user.id);
    notifyReq(r, [r.requester_id], `Bước “${step.name}” được giao cho ${nameOf(toId)} duyệt`, note, user.id);
    return { onBehalf, replaced: others };
  }

  const alreadyInStep = (stepId, uid) => !!db.get(`SELECT 1 FROM req_approvers WHERE step_id = ? AND user_id = ? AND status IN ('pending','queued','approved')`, stepId, uid);

  function forward(user, r, toId, note) {
    const { row, step, onBehalf } = requireActor(user, r);
    if (toId === user.id) throw badRequest('Không thể chuyển tiếp cho chính mình');
    if (onBehalf && toId === onBehalf) throw badRequest('Không thể chuyển tiếp cho chính người đã ủy quyền');
    if (toId === r.requester_id) throw badRequest('Không thể chuyển cho người đề xuất duyệt');
    if (!isActiveUser(toId)) throw badRequest('Người nhận không tồn tại hoặc đã ngừng hoạt động');
    if (alreadyInStep(step.id, toId)) throw badRequest(`${nameOf(toId)} đã là người duyệt của bước này`);
    const t = now();
    db.update('req_approvers', row.id, { status: 'forwarded', note: note || null, acted_at: t, acted_by: user.id });
    db.insert('req_approvers', { step_id: step.id, request_id: r.id, user_id: toId, grp: row.grp, kind: 'forwarded', status: 'pending', added_by: user.id, created_at: t });
    hist(r.id, user.id, 'forward', `chuyển tiếp bước “${step.name}” cho ${nameOf(toId)}${note ? `: ${note}` : ''}`, onBehalf);
    notifyApprovers(r, [toId], `${actorName(user, onBehalf)} chuyển đề xuất cho bạn duyệt`, note || `Bước ${step.step_no}: ${step.name}`, user.id, 'request.approve');
    notifyReq(r, [r.requester_id], `Đề xuất được chuyển tiếp cho ${nameOf(toId)}`, note, user.id);
    notifyPrincipal(r, onBehalf, user, `chuyển tiếp thay bạn cho ${nameOf(toId)} duyệt bước “${step.name}”`, note);
    return { onBehalf };
  }

  function addApprovers(user, r, ids, note) {
    const { step, onBehalf } = requireActor(user, r);
    const t = now();
    const added = [];
    let grp = db.value('SELECT COALESCE(MAX(grp), 0) FROM req_approvers WHERE step_id = ?', step.id);
    for (const id of [...new Set(ids)]) {
      if (id === r.requester_id || !isActiveUser(id)) continue;
      if (alreadyInStep(step.id, id)) continue;
      grp += 1;
      db.insert('req_approvers', { step_id: step.id, request_id: r.id, user_id: id, grp, kind: 'added', status: 'pending', added_by: user.id, created_at: t });
      added.push(id);
    }
    if (!added.length) throw badRequest('Không có người duyệt hợp lệ để bổ sung (trùng người duyệt hoặc người đề xuất)');
    hist(r.id, user.id, 'add_approver', `bổ sung người duyệt bước “${step.name}”: ${added.map(nameOf).join(', ')}${note ? ` — ${note}` : ''}`, onBehalf);
    notifyApprovers(r, added, `${actorName(user, onBehalf)} mời bạn cùng duyệt đề xuất`, note || `Bước ${step.step_no}: ${step.name}`, user.id, 'request.approve');
    return added;
  }

  /** Vô hiệu hóa đề xuất đã duyệt (quyền riêng, bắt buộc lý do). */
  function invalidate(user, r, reason) {
    if (r.status !== 'approved') throw badRequest('Chỉ vô hiệu hóa được đề xuất đã duyệt');
    if (!rbac.can(user, PERM.invalidate)) throw forbidden('Bạn không có quyền vô hiệu hóa đề xuất');
    const t = now();
    db.update('req_requests', r.id, { status: 'invalidated', invalidated_at: t, invalidated_by: user.id, invalidate_reason: reason, updated_at: t });
    hist(r.id, user.id, 'invalidate', `vô hiệu hóa đề xuất đã duyệt: ${reason}`);
    const appr = db.all(`SELECT DISTINCT user_id FROM req_approvers WHERE request_id = ? AND status = 'approved'`, r.id).map((x) => x.user_id);
    notifyReq(r, [r.requester_id, ...followerIds(r.id), ...appr], `${user.full_name} đã vô hiệu hóa đề xuất`, reason, user.id, 'request.invalidated');
  }

  /**
   * Thay thế người duyệt hàng loạt (nhân sự nghỉ việc, chuyển công tác): mọi lượt duyệt đang chờ / chưa đến lượt của fromId
   * trên các đề xuất đang chờ duyệt chuyển sang toId. Trùng người duyệt trong bước → bỏ lượt của fromId; bước không còn ai chờ
   * → chuyển lượt / chuyển bước như khi duyệt. toId là người đề xuất → bỏ qua đề xuất đó.
   * Trả về { requests: [{id, code, title, rows}], skipped: [{id, code, title, reason}] } — gọi trong db.tx.
   */
  function replaceApprover(user, fromId, toId, note) {
    if (fromId === toId) throw badRequest('Người thay thế phải khác người được thay');
    if (!isActiveUser(toId)) throw badRequest('Người thay thế không tồn tại hoặc đã ngừng hoạt động');
    const rows = db.all(`SELECT a.*, s.status AS step_status FROM req_approvers a JOIN req_steps s ON s.id = a.step_id
                         JOIN req_requests r ON r.id = a.request_id
                         WHERE a.user_id = ? AND a.status IN ('pending','queued') AND r.status = 'pending' AND r.deleted_at IS NULL
                           AND s.status IN ('pending','waiting') AND s.round = r.round ORDER BY a.request_id, a.id`, fromId);
    const byReq = new Map();
    for (const a of rows) { if (!byReq.has(a.request_id)) byReq.set(a.request_id, []); byReq.get(a.request_id).push(a); }
    const done = []; const skipped = [];
    const t = now();
    for (const [rid, list] of byReq) {
      const r = get(rid);
      if (r.requester_id === toId) { skipped.push({ id: r.id, code: r.code, title: r.title, reason: `${nameOf(toId)} là người đề xuất` }); continue; }
      const touchedSteps = new Set();
      for (const a of list) {
        if (alreadyInStep(a.step_id, toId)) {
          db.run(`UPDATE req_approvers SET status = 'skipped', acted_at = ?, note = ? WHERE id = ?`, t, `Thay thế người duyệt: ${nameOf(toId)} đã là người duyệt của bước`, a.id);
        } else {
          db.run(`UPDATE req_approvers SET user_id = ?, replaced_from = ?, added_by = ?, sla_reminded_at = NULL WHERE id = ?`, toId, fromId, user.id, a.id);
        }
        touchedSteps.add(a.step_id);
      }
      hist(r.id, user.id, 'replace_approver', `thay thế người duyệt ${nameOf(fromId)} bằng ${nameOf(toId)}${note ? `: ${note}` : ''}`);
      // Bước hiện tại: thông báo người mới; nếu không còn ai chờ → chuyển lượt / chuyển bước
      const cur = currentStep(r);
      if (cur && touchedSteps.has(cur.id) && cur.status === 'pending') {
        if (pendingApprovers(cur.id).includes(toId)) {
          notifyApprovers(r, [toId], `${user.full_name} chuyển đề xuất cho bạn duyệt (thay ${nameOf(fromId)})`, note || `Bước ${cur.step_no}: ${cur.name}`, user.id, 'request.approve');
        } else if (!pendingApprovers(cur.id).length) {
          const nextUser = promoteQueued(r, cur, user.id);
          if (!nextUser) {
            db.update('req_steps', cur.id, { status: 'approved', decided_at: t });
            const next = activateNext(r, user.id, cur.step_no);
            if (!next) {
              hist(r.id, null, 'approved', 'đề xuất đã được phê duyệt');
              notifyReq(get(r.id), [r.requester_id, ...followerIds(r.id)], 'Đề xuất đã được phê duyệt', null, user.id, 'request.approved');
              queueEvent('request.approved', get(r.id), user.id);
            }
          }
        }
      }
      done.push({ id: r.id, code: r.code, title: r.title, rows: list.length });
    }
    return { requests: done, skipped };
  }

  /** Thay người duyệt cố định trong cấu hình luồng duyệt các loại đề xuất. Trả về tên loại đã sửa. */
  function replaceInTypes(fromId, toId) {
    const changed = [];
    for (const t0 of db.all('SELECT * FROM req_types WHERE deleted_at IS NULL')) {
      const steps = parseJson(t0.steps, []);
      let touched = false;
      const swap = (list) => [...new Set((list || []).map((x) => (Number(x) === fromId ? toId : Number(x))))];
      for (const s of steps) {
        if (Number(s.user_id) === fromId) { s.user_id = toId; touched = true; }
        if (Array.isArray(s.user_ids) && s.user_ids.map(Number).includes(fromId)) { s.user_ids = swap(s.user_ids); touched = true; }
        if (Array.isArray(s.candidates) && s.candidates.map(Number).includes(fromId)) { s.candidates = swap(s.candidates); touched = true; }
      }
      if (touched) { db.update('req_types', t0.id, { steps: JSON.stringify(steps), updated_at: now() }); changed.push(t0.name); }
    }
    return changed;
  }
  /** Loại đề xuất có người duyệt cố định là uid. */
  function typesUsing(uid) {
    return db.all('SELECT id, name, steps FROM req_types WHERE deleted_at IS NULL').filter((t0) => parseJson(t0.steps, []).some((s) => Number(s.user_id) === uid
      || (s.user_ids || []).map(Number).includes(uid) || (s.candidates || []).map(Number).includes(uid))).map((t0) => ({ id: t0.id, name: t0.name }));
  }

  function cancel(user, r, reason) {
    if (r.requester_id !== user.id && !rbac.isAdmin(user)) throw forbidden('Chỉ người đề xuất được hủy đề xuất');
    if (!['pending', 'returned'].includes(r.status)) throw badRequest('Chỉ hủy được đề xuất đang chờ duyệt hoặc bị trả lại');
    const t = now();
    const step = currentStep(r);
    const notifyIds = step ? pendingApprovers(step.id) : [];
    if (step && step.status === 'pending') closeRound(r, 'cancelled', step, t);
    db.run(`UPDATE req_steps SET status = 'cancelled' WHERE request_id = ? AND round = ? AND status = 'waiting'`, r.id, r.round);
    db.update('req_requests', r.id, { status: 'cancelled', current_step_id: null, decided_at: t, decided_note: reason || null, updated_at: t });
    hist(r.id, user.id, 'cancel', `hủy đề xuất${reason ? `: ${reason}` : ''}`);
    notifyReq(r, [...notifyIds, ...followerIds(r.id), r.requester_id], `${user.full_name} đã hủy đề xuất`, reason, user.id, 'request.cancelled');
  }

  /**
   * Kiểm tra SLA: bước đang chờ quá hạn → đánh dấu quá hạn (một lần) và nhắc từng người duyệt đang đến lượt (mỗi người một lần).
   */
  function checkSla() {
    const t = now();
    const rows = db.all(`SELECT s.id AS step_id, s.name AS step_name, s.step_no, s.due_at, s.overdue_at, s.sla_hours, r.*
                         FROM req_steps s JOIN req_requests r ON r.id = s.request_id AND r.current_step_id = s.id
                         WHERE s.status = 'pending' AND r.status = 'pending' AND r.deleted_at IS NULL AND s.due_at IS NOT NULL AND s.due_at < ?`, t);
    let marked = 0; let reminded = 0;
    for (const x of rows) {
      db.tx(() => {
        const due = `${x.due_at.slice(11, 16)} ${x.due_at.slice(8, 10)}/${x.due_at.slice(5, 7)}/${x.due_at.slice(0, 4)}`;
        if (!x.overdue_at) {
          db.run('UPDATE req_steps SET overdue_at = ? WHERE id = ?', t, x.step_id);
          hist(x.id, null, 'overdue', `bước ${x.step_no} “${x.step_name}” quá hạn xử lý (SLA ${x.sla_hours} giờ làm việc, hạn ${due})`);
          marked++;
        }
        const appr = db.all(`SELECT id, user_id FROM req_approvers WHERE step_id = ? AND status = 'pending' AND sla_reminded_at IS NULL`, x.step_id);
        if (appr.length) {
          notify.send(appr.map((a) => a.user_id), {
            type: 'request.overdue', title: `Đề xuất quá hạn duyệt: ${label(x)}`,
            body: `Bước “${x.step_name}” đã quá hạn xử lý (hạn ${due}). Đề nghị xem xét, cho ý kiến.`,
            link: link(x), entity: 'request', entityId: x.id,
          });
          for (const a of appr) db.run('UPDATE req_approvers SET sla_reminded_at = ? WHERE id = ?', t, a.id);
          reminded += appr.length;
          // Người đang được ủy quyền duyệt thay cũng nhận nhắc
          for (const a of appr) {
            const ds = delegatesOf(a.user_id).filter((d) => d !== x.requester_id);
            if (ds.length) {
              notify.send(ds, {
                type: 'request.overdue', title: `Đề xuất quá hạn duyệt (thay mặt ${nameOf(a.user_id)}): ${label(x)}`,
                body: `Bước “${x.step_name}” đã quá hạn xử lý (hạn ${due}).`, link: link(x), entity: 'request', entityId: x.id,
              });
            }
          }
        }
      });
    }
    return { overdue: rows.length, marked, reminded };
  }

  /**
   * Bàn giao khi nhân sự nghỉ / điều chuyển: lượt duyệt đang chờ / chưa đến lượt của `from` trên đề xuất đang chờ duyệt chuyển cho `to`;
   * `from` đang theo dõi đề xuất còn mở (chờ duyệt, trả lại) → `to` theo dõi thay. dryRun: chỉ đếm.
   */
  function handover(actor, from, to, dryRun) {
    from = Number(from); to = Number(to);
    const appr = db.all(`SELECT DISTINCT a.request_id FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id
                         WHERE a.user_id = ? AND a.status IN ('pending','queued') AND r.status = 'pending' AND r.deleted_at IS NULL
                           AND s.status IN ('pending','waiting') AND s.round = r.round`, from).map((x) => x.request_id);
    const fol = db.all(`SELECT f.request_id FROM req_followers f JOIN req_requests r ON r.id = f.request_id
                        WHERE f.user_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','returned')`, from).map((x) => x.request_id);
    if (dryRun) return { approvals: appr.length, follows: fol.length, count: new Set([...appr, ...fol]).size };
    if (!isActiveUser(to)) throw badRequest('Người nhận bàn giao không tồn tại hoặc đã ngừng hoạt động');
    const out = replaceApprover(actor, from, to, 'Bàn giao công việc khi nhân sự nghỉ / điều chuyển');
    let follows = 0;
    for (const rid of fol) {
      const r = get(rid);
      db.run('DELETE FROM req_followers WHERE request_id = ? AND user_id = ?', rid, from);
      if (r && r.requester_id !== to && db.run('INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)', rid, to).changes) follows++;
      hist(rid, actor.id || null, 'followers', `bàn giao theo dõi từ ${nameOf(from)} cho ${nameOf(to)}`);
    }
    return { approvals: out.requests.length, follows, skipped: out.skipped.length, count: new Set([...out.requests.map((x) => x.id), ...fol]).size };
  }

  return {
    PERM, STATUS, STEP_STATUS, APPROVER_STATUS, APPROVER_TYPES, STEP_MODES, DEPT_OPS, COUNTER_DEFAULT, parseJson,
    getType, decodeType, normSteps, normChoices, normCondFollowers, normSlaOverrides, deptCondText, get, followerIds, isFollower, isApproverAny, isStarred, currentStep, myPendingRow,
    pendingApprovers, nameOf, countFiles, canView, visibleWhere, watchers, hist, setFollowers, notifyReq, buildPlan, submit, approve, reject,
    giveBack, forward, addApprovers, cancel, checkSla, addWorkingHours, formatCounter, isOverdueStep,
    // Mở rộng: ủy quyền, phạm vi sử dụng loại, vô hiệu hóa, thay thế người duyệt
    principalsOf, delegatesOf, actorRow, notifyApprovers, isRestricted, canUseType, scopeText, invalidate, replaceApprover, replaceInTypes, typesUsing,
    // Đợt 3: trường người duyệt, giao hẳn bước, sự kiện, tệp trường, bàn giao
    approverFieldsOf, saveApproverData, transferStep, fileChecker, attachFieldFiles, condFollowersFor, stepMatches, queueEvent, tx, handover, requireActor,
  };
}

module.exports = { makeService, PERM, STATUS, STEP_STATUS, APPROVER_TYPES, STEP_MODES, DEPT_OPS, COUNTER_DEFAULT, parseJson, stepKey, stepMode, DL_SCOPE };
