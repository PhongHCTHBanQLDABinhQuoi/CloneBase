'use strict';
/**
 * Nghiệp vụ Quy trình (tương đương Base Workflow):
 *  - Mẫu quy trình: các bước (người phụ trách mặc định, thời hạn theo ngày làm việc, người theo dõi bước theo người/phòng),
 *    trường dữ liệu chung + theo bước (đầu vào/đầu ra), lý do thất bại, chuyển tiếp sang quy trình khác, bộ đếm số phiếu,
 *    phòng được tạo phiếu / được xem phiếu, người quản lý quy trình.
 *  - Phiếu: tạo, chuyển bước (kiểm tra trường bắt buộc), trả về, giao lại, hoàn thành, hủy, thất bại, mở lại, chuyển tiếp.
 *  Mỗi lần phiếu dừng ở một bước được ghi một "lượt" (wf_visits) để tính thời gian xử lý từng bước.
 */
const { badRequest, forbidden, now, today } = require('../../core/http');
const F = require('./fields');
const K = require('../requests/fieldkit');

const PERM = { templates: 'workflow.templates.manage', viewAll: 'workflow.view_all' };
const JOB_STATUS = { active: 'Đang xử lý', done: 'Hoàn thành', failed: 'Thất bại', cancelled: 'Đã hủy' };
const ASSIGNEE_TYPES = {
  creator: 'Người tạo phiếu', direct_manager: 'Quản lý trực tiếp của người tạo phiếu', dept_head: 'Trưởng phòng của người tạo phiếu',
  dept_leader: 'Lãnh đạo Ban phụ trách phòng người tạo', director: 'Giám đốc', user: 'Người cụ thể', role: 'Người có vai trò',
  department: 'Trưởng phòng của phòng chỉ định',
};
const VISIT_RESULT = { forward: 'Chuyển bước', back: 'Trả về', complete: 'Hoàn thành', cancel: 'Hủy phiếu', reassign: 'Giao lại', fail: 'Thất bại', auto: 'Tự chuyển bước' };
/** Kiểu giao người xử lý khi phiếu vào bước. */
const ASSIGN_KINDS = {
  default: 'Theo người phụ trách mặc định của bước', owner_decides: 'Người phụ trách bước nhận phiếu rồi phân công',
  random: 'Ngẫu nhiên trong nhóm người được chọn', least_busy: 'Người đang có ít phiếu nhất trong nhóm',
};
/** Mức chặn sửa trường của các bước trước. */
const PREV_EDIT = { locked: 'Khóa hoàn toàn (không ai sửa)', manager: 'Chỉ quản lý quy trình được sửa', open: 'Người đang xử lý và quản lý quy trình được sửa' };
/** Mức cho phép kéo ngược (trả về) phiếu. */
const BACK_MODES = { any: 'Về bất kỳ bước trước', previous: 'Chỉ về bước liền trước (quản lý được về bất kỳ bước)', manager: 'Chỉ quản lý quy trình được kéo ngược', disabled: 'Không cho kéo ngược' };
const EMAIL_EVENTS = { enter: 'Phiếu vào bước', done: 'Phiếu hoàn thành', failed: 'Phiếu thất bại', overdue: 'Phiếu quá hạn bước' };
const EMAIL_TO = { assignee: 'Người xử lý', creator: 'Người tạo phiếu', followers: 'Người theo dõi', managers: 'Quản lý quy trình' };
const EMAIL_VARS = ['ma_phieu', 'so_phieu', 'tieu_de', 'quy_trinh', 'buoc', 'nguoi_xu_ly', 'han_buoc', 'nguoi_tao', 'lien_ket'];
const COUNTER_RESET = { none: 'Đánh số liên tục', year: 'Đặt lại mỗi năm', month: 'Đặt lại mỗi tháng', day: 'Đặt lại mỗi ngày' };
const DEFAULT_COUNTER_PATTERN = '{counter}/{day}-{month}-{year}';
const OTHER_REASON = 'Khác';

function parseJson(s, def) { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } }
const intList = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];

/** Phạm vi ủy quyền dùng cho module này (ctx.delegation). */
const DL_SCOPE = 'workflow';

function makeService(ctx) {
  const { db, rbac, notify, calendar } = ctx;

  // ------------------------------------------------------------------ Ủy quyền (module Ủy quyền, có thể không được nạp)
  const principalsOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.principalsOf(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[workflow] delegation:', e.message); return []; }
  };
  const delegatesOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.activeFor(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[workflow] delegation:', e.message); return []; }
  };
  const canActFor = (actorId, principalId) => {
    if (!ctx.delegation || !actorId || !principalId) return false;
    try { return !!ctx.delegation.canActFor(actorId, principalId, DL_SCOPE); } catch (e) { console.error('[workflow] delegation:', e.message); return false; }
  };
  /** Người đang xử lý phiếu, hoặc người được người xử lý ủy quyền (phiếu đang xử lý). */
  const isHandler = (user, job) => !!user && !!job && (job.assignee_id === user.id || (job.status === 'active' && canActFor(user.id, job.assignee_id)));
  /** Người ủy quyền khi thao tác theo ủy quyền (không phải người đang xử lý). */
  const onBehalfOf = (user, job) => (job && job.status === 'active' && job.assignee_id !== user.id && canActFor(user.id, job.assignee_id) ? job.assignee_id : null);

  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || `#${uid}` : '');
  const isActiveUser = (uid) => !!uid && !!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, uid);
  const fileName = (id) => (db.get('SELECT original_name FROM files WHERE id = ? AND deleted_at IS NULL', id) || {}).original_name || '';

  // ------------------------------------------------------------------ Mẫu quy trình
  function decodeTpl(t) {
    if (!t) return t;
    return {
      ...t,
      fields: parseJson(t.fields, []).map(F.withDefaults), default_followers: parseJson(t.default_followers, []),
      fail_reasons: parseJson(t.fail_reasons, []), forwards: parseJson(t.forwards, []),
      create_depts: parseJson(t.create_depts, []), view_depts: parseJson(t.view_depts, []), managers: parseJson(t.managers, []),
      counter_pattern: t.counter_pattern || DEFAULT_COUNTER_PATTERN, counter_reset: t.counter_reset || 'none',
      options: tplOptions(t.options),
    };
  }
  /** Tùy chọn của mẫu quy trình (khóa thông tin chung, chặn sửa bước trước, kéo ngược, tự lưu trữ, email theo sự kiện). */
  function tplOptions(raw) {
    const o = parseJson(raw, {}) || {};
    return {
      lock_general: !!o.lock_general, prev_edit: PREV_EDIT[o.prev_edit] ? o.prev_edit : 'locked', back_mode: BACK_MODES[o.back_mode] ? o.back_mode : 'any',
      auto_archive_days: Number.isInteger(o.auto_archive_days) && o.auto_archive_days > 0 ? o.auto_archive_days : 0,
      email_rules: Array.isArray(o.email_rules) ? o.email_rules : [],
    };
  }
  const decodeStep = (s) => (s ? { ...s, followers: parseJson(s.followers, []), follower_depts: parseJson(s.follower_depts, []), config: parseJson(s.config, {}) || {} } : s);
  const getTpl = (id) => decodeTpl(db.get('SELECT * FROM wf_templates WHERE id = ? AND deleted_at IS NULL', id));
  /** Mẫu kể cả đã xóa mềm (phiếu cũ vẫn mở được). */
  const getTplAny = (id) => decodeTpl(db.get('SELECT * FROM wf_templates WHERE id = ?', id));
  const stepsOf = (tid) => db.all('SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL ORDER BY step_no, id', tid).map(decodeStep);
  const getStep = (id) => decodeStep(db.get('SELECT * FROM wf_steps WHERE id = ?', id));
  const startStepOf = (tpl, steps = stepsOf(tpl.id)) => (tpl.start_step_key && steps.find((s) => s.step_key === tpl.start_step_key)) || steps[0] || null;

  const genKey = (used) => { let k; do { k = `b${Math.random().toString(36).slice(2, 8)}`; } while (used.has(k)); return k; };
  function normSteps(list) {
    if (typeof list === 'string') list = parseJson(list, null);
    if (!Array.isArray(list) || !list.length) throw badRequest('Quy trình cần ít nhất một bước');
    if (list.length > 40) throw badRequest('Quy trình tối đa 40 bước');
    const used = new Set();
    return list.map((s, i) => {
      s = s || {};
      const name = String(s.name || '').trim().slice(0, 200);
      if (!name) throw badRequest(`Bước thứ ${i + 1} chưa có tên`);
      const type = String(s.assignee_type || 'creator');
      if (!ASSIGNEE_TYPES[type]) throw badRequest(`Bước "${name}": cách xác định người phụ trách không hợp lệ`);
      let key = String(s.step_key || '').trim();
      if (!/^[a-z0-9_]{1,40}$/.test(key) || used.has(key)) key = genKey(used);
      used.add(key);
      const out = {
        id: Number.isInteger(Number(s.id)) && Number(s.id) > 0 ? Number(s.id) : null, name, step_key: key,
        description: s.description ? String(s.description).trim().slice(0, 2000) : null, assignee_type: type,
        assignee_user_id: null, assignee_role: null, assignee_dept_id: null,
        duration_days: s.duration_days === '' || s.duration_days === null || s.duration_days === undefined ? null : Number(s.duration_days),
        is_final: s.is_final ? 1 : 0,
        followers: intList(s.followers).filter((id) => db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id)).slice(0, 200),
        follower_depts: intList(s.follower_depts).filter((id) => db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id)),
        config: s.config && typeof s.config === 'object' && !Array.isArray(s.config) ? s.config : {}, // chuẩn hóa sau khi có biểu mẫu (normStepConfig)
      };
      if (out.duration_days !== null && (!Number.isInteger(out.duration_days) || out.duration_days < 0 || out.duration_days > 365)) {
        throw badRequest(`Bước "${name}": thời hạn phải là số ngày làm việc từ 0 đến 365`);
      }
      if (type === 'user') {
        const uid = Number(s.assignee_user_id);
        if (!Number.isInteger(uid) || !db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', uid)) throw badRequest(`Bước "${name}": cần chọn người phụ trách`);
        out.assignee_user_id = uid;
      }
      if (type === 'role') {
        const role = String(s.assignee_role || '');
        if (!db.get('SELECT 1 FROM roles WHERE code = ?', role)) throw badRequest(`Bước "${name}": cần chọn vai trò`);
        out.assignee_role = role;
      }
      if (type === 'department') {
        const d = Number(s.assignee_dept_id);
        if (!Number.isInteger(d) || !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', d)) throw badRequest(`Bước "${name}": cần chọn phòng`);
        out.assignee_dept_id = d;
      }
      return out;
    });
  }

  /** Người phụ trách mặc định của một bước đối với phiếu do creatorId tạo (null = cần chọn khi chuyển bước). */
  function defaultAssignee(step, creatorId) {
    let id = null;
    switch (step.assignee_type) {
      case 'creator': id = creatorId; break;
      case 'direct_manager': id = rbac.directManagerOf(creatorId); break;
      case 'user': id = step.assignee_user_id; break;
      case 'dept_head': id = rbac.deptHeadOf(creatorId); break;
      case 'dept_leader': id = rbac.deptLeaderOf(creatorId); break;
      case 'director': id = rbac.directorId(); break;
      case 'role': {
        const ids = rbac.usersWithRole(step.assignee_role);
        const cdept = (db.get('SELECT department_id FROM users WHERE id = ?', creatorId) || {}).department_id;
        const same = ids.find((u) => (db.get('SELECT department_id FROM users WHERE id = ?', u) || {}).department_id === cdept);
        id = same || ids[0] || null;
        break;
      }
      case 'department': {
        const d = db.get('SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL', step.assignee_dept_id);
        if (d) {
          id = [d.head_user_id, d.deputy_user_id].find(isActiveUser) || null;
          if (!id) {
            const m = db.get(`SELECT u.id FROM users u LEFT JOIN positions p ON p.id = u.position_id
                              WHERE u.department_id = ? AND u.deleted_at IS NULL AND u.status = 'active'
                              ORDER BY COALESCE(p.level, 9), u.sort_order, u.id LIMIT 1`, d.id);
            id = m ? m.id : null;
          }
        }
        break;
      }
      default: break;
    }
    return isActiveUser(id) ? Number(id) : null;
  }

  // ------------------------------------------------------------------ Cấu hình bước mở rộng (đợt 3)
  const userOk = (id) => !!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id);
  const deptOk = (id) => !!db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id);
  const condOpts = (where) => ({ where, kinds: ['field', 'expr', 'tag'] });
  /**
   * Chuẩn hóa cấu hình bước: giao người theo điều kiện, kiểu giao (phụ trách quyết định / ngẫu nhiên / ít việc nhất),
   * tự nhảy bước theo điều kiện, SLA theo điều kiện, việc cần làm mặc định, cho phép trình ký điện tử.
   */
  function normStepConfig(cfg, fields, stepKeys, name, stepNo, keyOrder) {
    cfg = cfg && typeof cfg === 'object' ? cfg : {};
    const out = {};
    // HỎNG-ĐÓNG cho chế độ duyệt song song. Hàm này dựng `out` từ đầu và KHÔNG chép `mode`
    // sang, nên trước đây Node LẶNG LẼ VỨT BỎ cài đặt đó: người ta cấu hình “chờ đủ mọi
    // người”, Node báo lưu thành công, rồi phiếu chạy tuần tự — một người duyệt là đi tiếp.
    // Trong quy trình duyệt, đó là phiếu qua bước mà CHƯA ĐỦ NGƯỜI DUYỆT, tức vượt thẩm quyền.
    // Bản Node chỉ có MỘT người giữ mỗi bước (defaultAssignee trả một id, không có bảng
    // người-giữ), nên làm đúng chế độ này là đổi cả lược đồ. Thà từ chối lúc lưu còn hơn
    // nhận rồi chạy khác điều người ta đặt. Cổng Rust CÓ làm đúng chế độ này.
    // ĐÃ KIỂM phạm vi nổ (31/12): hàm này chỉ chạy qua `tplPayload()` ở `index.js`, mà
    // `tplPayload` chỉ được gọi từ `POST /templates` và `PUT /templates/:tid` — hai đường GHI.
    // `GET /templates/:tid` KHÔNG gọi nó, nên chặn này không làm hỏng việc ĐỌC một mẫu đã lưu.
    // Quan trọng vì cổng Rust CÓ lưu `mode` thật vào cùng `data/app.db`: nếu chặn nằm ở đường đọc
    // thì Node sẽ từ chối đọc chính những mẫu do Rust tạo. Kiểm lại bằng: grep tplPayload index.js
    if (cfg.mode === 'any' || cfg.mode === 'parallel') {
      throw badRequest(`Bước “${name || stepNo}”: bản Node chưa làm được chế độ duyệt song song `
        + `“${cfg.mode}” nên sẽ chạy tuần tự khác với điều bạn đặt. Hãy dùng cổng Rust cho `
        + `quy trình này.`);
    }
    const kind = ASSIGN_KINDS[cfg.assign_kind] ? cfg.assign_kind : 'default';
    if (kind !== 'default') out.assign_kind = kind;
    const pu = intList(cfg.pool_users).filter(userOk).slice(0, 200);
    const pd = intList(cfg.pool_depts).filter(deptOk).slice(0, 50);
    if (['random', 'least_busy'].includes(kind) && !pu.length && !pd.length) throw badRequest(`Bước "${name}": kiểu giao ${ASSIGN_KINDS[kind].toLowerCase()} cần chọn người hoặc phòng trong nhóm`);
    if (pu.length) out.pool_users = pu;
    if (pd.length) out.pool_depts = pd;
    const rules = Array.isArray(cfg.assign_rules) ? cfg.assign_rules.slice(0, 20) : [];
    const ar = [];
    rules.forEach((r0, i) => {
      const where = `Bước "${name}", quy tắc giao người thứ ${i + 1}`;
      const cond = K.normCondTree(r0 && r0.cond, fields, condOpts(where));
      if (!cond) throw badRequest(`${where}: cần ít nhất một điều kiện`);
      const type = ASSIGNEE_TYPES[r0.assignee_type] ? r0.assignee_type : 'user';
      const rr = { cond, assignee_type: type };
      if (type === 'user') { const u = Number(r0.assignee_user_id); if (!Number.isInteger(u) || !userOk(u)) throw badRequest(`${where}: cần chọn người xử lý`); rr.assignee_user_id = u; }
      if (type === 'role') { if (!db.get('SELECT 1 FROM roles WHERE code = ?', String(r0.assignee_role || ''))) throw badRequest(`${where}: cần chọn vai trò`); rr.assignee_role = String(r0.assignee_role); }
      if (type === 'department') { const d = Number(r0.assignee_dept_id); if (!Number.isInteger(d) || !deptOk(d)) throw badRequest(`${where}: cần chọn phòng`); rr.assignee_dept_id = d; }
      ar.push(rr);
    });
    if (ar.length) out.assign_rules = ar;
    const jumps = [];
    (Array.isArray(cfg.jumps) ? cfg.jumps.slice(0, 10) : []).forEach((j, i) => {
      const where = `Bước "${name}", quy tắc tự chuyển bước thứ ${i + 1}`;
      const cond = K.normCondTree(j && j.cond, fields, condOpts(where));
      if (!cond) throw badRequest(`${where}: cần ít nhất một điều kiện`);
      const to = String(j.to || '');
      if (!stepKeys.has(to)) throw badRequest(`${where}: bước đến không hợp lệ`);
      if ((keyOrder.get(to) || 0) <= stepNo) throw badRequest(`${where}: chỉ tự chuyển tới bước phía sau`);
      jumps.push({ cond, to });
    });
    if (jumps.length) out.jumps = jumps;
    const sla = [];
    (Array.isArray(cfg.sla_rules) ? cfg.sla_rules.slice(0, 10) : []).forEach((x, i) => {
      const where = `Bước "${name}", thời hạn theo điều kiện thứ ${i + 1}`;
      const cond = K.normCondTree(x && x.cond, fields, condOpts(where));
      if (!cond) throw badRequest(`${where}: cần ít nhất một điều kiện`);
      const days = Number(x.days);
      if (!Number.isInteger(days) || days < 0 || days > 365) throw badRequest(`${where}: thời hạn phải là số ngày làm việc từ 0 đến 365`);
      sla.push({ cond, days });
    });
    if (sla.length) out.sla_rules = sla;
    const cl = (Array.isArray(cfg.checklist) ? cfg.checklist : String(cfg.checklist || '').split(/\r?\n/)).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 30);
    if (cl.length) { out.checklist = cl; if (cfg.checklist_required) out.checklist_required = true; }
    if (cfg.esign) out.esign = true;
    return out;
  }
  /** Chuẩn hóa tùy chọn mẫu (đầu vào từ biểu mẫu thiết kế). */
  function normOptions(o, stepKeys) {
    o = o && typeof o === 'object' ? o : {};
    const out = {};
    if (o.lock_general) out.lock_general = true;
    if (PREV_EDIT[o.prev_edit] && o.prev_edit !== 'locked') out.prev_edit = o.prev_edit;
    if (BACK_MODES[o.back_mode] && o.back_mode !== 'any') out.back_mode = o.back_mode;
    const n = Number(o.auto_archive_days);
    if (o.auto_archive_days !== undefined && o.auto_archive_days !== null && o.auto_archive_days !== '') {
      if (!Number.isInteger(n) || n < 0 || n > 3650) throw badRequest('Số ngày tự lưu trữ phải từ 0 đến 3650');
      if (n > 0) out.auto_archive_days = n;
    }
    const rules = [];
    (Array.isArray(o.email_rules) ? o.email_rules.slice(0, 20) : []).forEach((r0, i) => {
      if (!r0 || !EMAIL_EVENTS[r0.event]) throw badRequest(`Mẫu email thứ ${i + 1}: sự kiện không hợp lệ`);
      const to = [...new Set((Array.isArray(r0.to) ? r0.to : []).filter((x) => EMAIL_TO[x]))];
      if (!to.length) throw badRequest(`Mẫu email thứ ${i + 1}: cần chọn người nhận`);
      const subject = String(r0.subject || '').trim().slice(0, 200);
      const body = String(r0.body || '').trim().slice(0, 4000);
      if (!subject) throw badRequest(`Mẫu email thứ ${i + 1}: cần nhập tiêu đề thư`);
      const step = r0.step_key && stepKeys.has(String(r0.step_key)) ? String(r0.step_key) : '';
      rules.push({ event: r0.event, step_key: step, to, subject, body, active: r0.active === false ? false : true });
    });
    if (rules.length) out.email_rules = rules;
    return out;
  }
  const jobTags = (jid) => db.all('SELECT tag FROM wf_job_tags WHERE job_id = ?', jid).map((x) => x.tag);
  const condEnv = (tpl, data, jid) => ({ fields: tpl.fields, data, tags: jid ? jobTags(jid) : [] });
  /** Nhóm người (người + thành viên phòng) cho kiểu giao ngẫu nhiên / ít việc nhất. */
  function poolOf(cfg) {
    const ids = new Set(intList(cfg.pool_users));
    const depts = intList(cfg.pool_depts);
    if (depts.length) {
      const all = [...rbac.withDescendants(depts)];
      db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN (${all.map(() => '?').join(',')})`, ...all).forEach((r) => ids.add(r.id));
    }
    return [...ids].filter(isActiveUser);
  }
  /**
   * Người xử lý khi phiếu vào bước: quy tắc giao theo điều kiện (trường, nhãn) → kiểu giao (ngẫu nhiên / ít việc nhất) → mặc định.
   * Trả về { id, how } (how: 'rule'|'random'|'least_busy'|'owner_decides'|'default').
   */
  function resolveAssignee(step, tpl, creatorId, data, jid = null) {
    const cfg = step.config || {};
    for (const r0 of cfg.assign_rules || []) {
      if (K.evalCondTree(r0.cond, condEnv(tpl, data, jid))) {
        const id = defaultAssignee({ ...step, ...r0 }, creatorId);
        if (id) return { id, how: 'rule' };
      }
    }
    if (cfg.assign_kind === 'random' || cfg.assign_kind === 'least_busy') {
      const pool = poolOf(cfg);
      if (pool.length) {
        if (cfg.assign_kind === 'random') return { id: pool[Math.floor(Math.random() * pool.length)], how: 'random' };
        const load = new Map(db.all(`SELECT assignee_id, COUNT(*) AS n FROM wf_jobs WHERE status = 'active' AND deleted_at IS NULL AND assignee_id IN (${pool.map(() => '?').join(',')}) GROUP BY assignee_id`, ...pool).map((x) => [x.assignee_id, x.n]));
        const best = [...pool].sort((a, b) => (load.get(a) || 0) - (load.get(b) || 0) || a - b)[0];
        return { id: best, how: 'least_busy' };
      }
    }
    const id = defaultAssignee(step, creatorId);
    return { id, how: cfg.assign_kind === 'owner_decides' ? 'owner_decides' : 'default' };
  }
  /** Thời hạn bước: SLA theo điều kiện (quy tắc đầu tiên thỏa) hoặc thời hạn mặc định của bước. */
  function dueForData(step, tpl, data, jid = null) {
    const cfg = step.config || {};
    let days = step.duration_days;
    for (const r0 of cfg.sla_rules || []) if (K.evalCondTree(r0.cond, condEnv(tpl, data, jid))) { days = r0.days; break; }
    if (!days) return null;
    return `${calendar.addWorkingDays(today(), days)} 17:00:00`;
  }
  /** Tạo danh sách việc cần làm mặc định khi phiếu vào bước. */
  function createChecklist(job, step, visitId) {
    const items = (step.config && step.config.checklist) || [];
    items.forEach((c, i) => db.insert('wf_checklist', { job_id: job.id, step_id: step.id, visit_id: visitId, content: c, sort_order: i, done: 0, created_at: now() }));
    return items.length;
  }
  const checklistOf = (visitId) => (visitId ? db.all('SELECT * FROM wf_checklist WHERE visit_id = ? ORDER BY sort_order, id', visitId) : []);
  function requireChecklist(job, step) {
    if (!step || !step.config || !step.config.checklist_required) return;
    const left = checklistOf(job.current_visit_id).filter((c) => !c.done);
    if (left.length) throw badRequest(`Còn ${left.length} việc cần làm của bước “${step.name}” chưa hoàn thành: ${left.slice(0, 5).map((c) => c.content).join(', ')}`);
  }

  // ------------------------------------------------------------------ Bảo mật trường (dữ liệu tách riêng cột secure_data)
  const secureKeys = (tpl) => (tpl.fields || []).filter((f) => f.secure).map((f) => f.key);
  /** Dữ liệu đầy đủ của phiếu (kể cả trường bảo mật) — chỉ dùng phía máy chủ. */
  const fullData = (job) => ({ ...parseJson(job.data, {}), ...parseJson(job.secure_data, {}) });
  function splitData(tpl, merged) {
    const sk = new Set(secureKeys(tpl));
    const data = {}; const secure = {};
    for (const [k, v] of Object.entries(merged || {})) (sk.has(k) ? secure : data)[k] = v;
    return { data, secure };
  }
  /** Bối cảnh xem trường bảo mật của người dùng trên một phiếu. */
  function secureCtx(user, job) {
    const steps = new Set(db.all(`SELECT DISTINCT s.step_key FROM wf_visits v JOIN wf_steps s ON s.id = v.step_id
                                  WHERE v.job_id = ? AND (v.assignee_id = ? OR v.ended_by = ?)`, job.id, user.id, user.id).map((x) => x.step_key));
    if (job.status === 'active' && isHandler(user, job)) { const cur = getStep(job.current_step_id); if (cur) steps.add(cur.step_key); }
    return { uid: user.id, steps };
  }
  const canSeeField = (f, sc) => !f.secure || (f.secure.users || []).includes(sc.uid) || (f.secure.steps || []).some((k) => sc.steps.has(k));
  /** Dữ liệu người dùng được xem: { data, hidden: [mã trường bị ẩn] }. */
  function visibleData(user, job, tpl) {
    const all = fullData(job);
    const sk = secureKeys(tpl);
    if (!sk.length) return { data: all, hidden: [], sc: null };
    const sc = secureCtx(user, job);
    const hidden = [];
    for (const f of tpl.fields) if (f.secure && !canSeeField(f, sc)) { delete all[f.key]; hidden.push(f.key); }
    return { data: all, hidden, sc };
  }

  // ------------------------------------------------------------------ Sự kiện liên module, email theo sự kiện bước
  const outbox = [];
  function queueEvent(name, job, actorId, extra = {}) {
    if (!job) return;
    outbox.push([name, { id: job.id, type: 'workflow_job', title: job.title, code: job.code, counter_no: job.counter_no || null, template_id: job.template_id,
      status: job.status, step_id: job.current_step_id || null, assignee_id: job.assignee_id || null, created_by: job.created_by, actor_id: actorId || null, ...extra }]);
  }
  function tx(fn) {
    const mark = outbox.length;
    let out;
    try { out = db.tx(fn); } catch (e) { outbox.length = mark; throw e; }
    if (!db.txDepth) {
      const evs = outbox.splice(0);
      if (ctx.events) for (const [n, p] of evs) { try { ctx.events.emit(n, p); } catch (e) { console.error('[workflow] event', n, e.message); } }
    }
    return out;
  }
  /** Gửi email theo mẫu của quy trình (chỉ khi đã cấu hình SMTP); nội dung chỉ gồm thông tin chung của phiếu, không gồm dữ liệu trường. */
  function sendEmails(job, event, stepKey = '') {
    try {
      if (!ctx.mail || !ctx.mail.isConfigured || !ctx.mail.isConfigured()) return 0;
      const tpl = getTplAny(job.template_id);
      const rules = ((tpl.options || {}).email_rules || []).filter((r0) => r0.active !== false && r0.event === event && (!r0.step_key || r0.step_key === stepKey));
      if (!rules.length) return 0;
      const step = getStep(job.current_step_id);
      const vars = {
        ma_phieu: job.code, so_phieu: job.counter_no || '', tieu_de: job.title, quy_trinh: tpl.name, buoc: step ? step.name : '', nguoi_xu_ly: nameOf(job.assignee_id),
        han_buoc: job.step_due_at ? `${job.step_due_at.slice(8, 10)}/${job.step_due_at.slice(5, 7)}/${job.step_due_at.slice(0, 4)}` : '', nguoi_tao: nameOf(job.created_by),
        lien_ket: (ctx.mail.linkFor && ctx.mail.linkFor(`/workflow/jobs/${job.id}`)) || '',
      };
      const fill = (s) => String(s || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (EMAIL_VARS.includes(k) ? String(vars[k] ?? '') : m));
      let n = 0;
      for (const r0 of rules) {
        const ids = new Set();
        if (r0.to.includes('assignee') && job.assignee_id) ids.add(job.assignee_id);
        if (r0.to.includes('creator')) ids.add(job.created_by);
        if (r0.to.includes('followers')) followerIds(job.id).forEach((x) => ids.add(x));
        if (r0.to.includes('managers')) (tpl.managers || []).forEach((x) => ids.add(Number(x)));
        const body = ctx.mail.layout({ title: fill(r0.subject), lines: fill(r0.body).split(/\r?\n\r?\n/).filter(Boolean), button: vars.lien_ket ? { label: 'Mở phiếu', url: vars.lien_ket } : null });
        for (const uid of ids) {
          const u = db.get(`SELECT id, email FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, uid);
          if (!u || !u.email) continue;
          if (ctx.mail.enqueue({ to: u.email, userId: u.id, subject: fill(r0.subject), text: body.text, html: body.html, kind: `workflow:${event}` })) n++;
        }
      }
      return n;
    } catch (e) { console.error('[workflow] email:', e.message); return 0; }
  }
  const nextStepOf = (job) => {
    const cur = getStep(job.current_step_id);
    if (!cur) return null;
    return decodeStep(db.get(`SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no > ? ORDER BY step_no, id LIMIT 1`, job.template_id, cur.step_no));
  };
  const prevStepsOf = (job) => {
    const cur = getStep(job.current_step_id);
    if (!cur) return [];
    return db.all(`SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no < ? ORDER BY step_no DESC, id DESC`, job.template_id, cur.step_no).map(decodeStep);
  };
  const laterStepsOf = (job) => {
    const cur = getStep(job.current_step_id);
    if (!cur) return [];
    return db.all(`SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no > ? ORDER BY step_no, id`, job.template_id, cur.step_no).map(decodeStep);
  };
  const isLastStep = (job) => !nextStepOf(job);
  const canCompleteAt = (job) => { const s = getStep(job.current_step_id); return !!s && (s.is_final === 1 || isLastStep(job)); };
  /** Người xử lý gần nhất của một bước trong phiếu (dùng khi trả về / mở lại). */
  const lastHandlerOf = (jobId, stepId) => {
    const v = db.get('SELECT assignee_id FROM wf_visits WHERE job_id = ? AND step_id = ? ORDER BY id DESC LIMIT 1', jobId, stepId);
    return v && isActiveUser(v.assignee_id) ? v.assignee_id : null;
  };

  // ------------------------------------------------------------------ Quyền
  const get = (id) => db.get('SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL', id);
  const followerIds = (jid) => db.all('SELECT user_id FROM wf_job_followers WHERE job_id = ?', jid).map((r) => r.user_id);
  const isFollower = (jid, uid) => !!db.get('SELECT 1 FROM wf_job_followers WHERE job_id = ? AND user_id = ?', jid, uid);
  const hasHandled = (jid, uid) => !!db.get('SELECT 1 FROM wf_visits WHERE job_id = ? AND assignee_id = ?', jid, uid);
  const listOf = (t, k) => (Array.isArray(t[k]) ? t[k] : parseJson(t[k], []));
  /** Người dùng thuộc một trong các phòng (kể cả phòng con). */
  function inDepts(user, deptIds) {
    if (!user || !user.department_id || !deptIds || !deptIds.length) return false;
    return rbac.withDescendants(deptIds).has(user.department_id);
  }
  const rawTpl = (tid) => db.get('SELECT id, department_id, managers, view_depts, create_depts FROM wf_templates WHERE id = ?', tid);

  /** Quản lý quy trình: quản trị, người quản lý phòng phụ trách quy trình, hoặc người được chỉ định quản lý quy trình. */
  function canManage(user, job, tpl = null) {
    if (!user || !job) return false;
    if (rbac.isAdmin(user)) return true;
    const t = tpl || rawTpl(job.template_id);
    if (!t) return false;
    if (t.department_id && user.managedDeptIds.includes(t.department_id)) return true;
    return listOf(t, 'managers').map(Number).includes(user.id);
  }
  const canManageTpl = (user, tpl) => canManage(user, { template_id: tpl.id }, tpl);
  /** Được xem mọi phiếu của quy trình (quyền xem toàn bộ, quản lý quy trình, thuộc phòng được xem). */
  function canViewTplJobs(user, tpl) {
    if (rbac.can(user, PERM.viewAll) || canManageTpl(user, tpl)) return true;
    return inDepts(user, listOf(tpl, 'view_depts'));
  }
  /** Được tạo phiếu: không giới hạn phòng, hoặc thuộc phòng được tạo, hoặc quản lý quy trình. */
  function canCreate(user, tpl) {
    if (!tpl) return false;
    const depts = listOf(tpl, 'create_depts');
    return !depts.length || canManageTpl(user, tpl) || inDepts(user, depts);
  }
  function canView(user, job) {
    if (!user || !job) return false;
    const t = rawTpl(job.template_id);
    if (t && canViewTplJobs(user, t)) return true;
    if (job.created_by === user.id || job.assignee_id === user.id) return true;
    if (hasHandled(job.id, user.id) || isFollower(job.id, user.id)) return true;
    // Ủy quyền: phiếu đang chờ người ủy quyền xử lý, hoặc đã từng xử lý thay
    if (db.get('SELECT 1 FROM wf_visits WHERE job_id = ? AND ended_by = ?', job.id, user.id)) return true;
    return isHandler(user, job);
  }
  /** Người được xử lý phiếu ở bước hiện tại (chuyển bước, trả về, giao lại, hoàn thành, thất bại): người xử lý, người được ủy quyền, quản lý. */
  const canHandle = (user, job) => !!job && job.status === 'active' && (isHandler(user, job) || canManage(user, job));

  /** Điều kiện SQL các phiếu người dùng được xem. */
  function visibleWhere(user, alias = 'j') {
    if (rbac.can(user, PERM.viewAll)) return { where: '1=1', params: [] };
    const params = [user.id, user.id, user.id, user.id, user.id];
    let where = `(${alias}.created_by = ? OR ${alias}.assignee_id = ?
      OR EXISTS (SELECT 1 FROM wf_visits v WHERE v.job_id = ${alias}.id AND (v.assignee_id = ? OR v.ended_by = ?))
      OR EXISTS (SELECT 1 FROM wf_job_followers f WHERE f.job_id = ${alias}.id AND f.user_id = ?)`;
    const tids = db.all('SELECT id, department_id, managers, view_depts FROM wf_templates').filter((t) => canViewTplJobs(user, t)).map((t) => t.id);
    if (tids.length) { where += ` OR ${alias}.template_id IN (${tids.map(() => '?').join(',')})`; params.push(...tids); }
    const ps = principalsOf(user.id);
    if (ps.length) { where += ` OR (${alias}.status = 'active' AND ${alias}.assignee_id IN (${ps.map(() => '?').join(',')}))`; params.push(...ps); }
    where += ')';
    return { where, params };
  }

  function watchers(jid) {
    const j = get(jid);
    if (!j) return [];
    return [j.created_by, j.assignee_id, ...followerIds(jid)];
  }
  /** Ghi nhật ký phiếu; onBehalf = người ủy quyền khi thao tác theo ủy quyền (hiển thị “B (thay mặt A)”). */
  function hist(jid, uid, action, text, onBehalf = null) {
    db.run('INSERT INTO wf_history (job_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)', jid, uid, action, String(text || '').slice(0, 4000), now(), onBehalf || null);
  }
  function setFollowers(jid, ids) {
    db.run('DELETE FROM wf_job_followers WHERE job_id = ?', jid);
    for (const id of [...new Set((ids || []).map(Number).filter(Number.isInteger))]) {
      if (db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id)) db.run('INSERT OR IGNORE INTO wf_job_followers (job_id, user_id) VALUES (?, ?)', jid, id);
    }
  }
  /** Người theo dõi của bước (người + thành viên phòng chỉ định) được thêm vào phiếu khi phiếu vào bước. Trả về id mới thêm. */
  function addStepFollowers(jid, step) {
    if (!step) return [];
    const ids = new Set(intList(step.followers));
    const depts = intList(step.follower_depts);
    if (depts.length) {
      const all = [...rbac.withDescendants(depts)];
      db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN (${all.map(() => '?').join(',')})`, ...all).forEach((r) => ids.add(r.id));
    }
    const added = [];
    for (const id of ids) {
      if (!isActiveUser(id)) continue;
      if (db.run('INSERT OR IGNORE INTO wf_job_followers (job_id, user_id) VALUES (?, ?)', jid, id).changes) added.push(id);
    }
    return added;
  }
  const label = (j) => `${j.counter_no ? `[${j.counter_no}] ` : ''}${j.code} ${j.title}`;
  function notifyJob(j, ids, title, body, actorId, type = 'workflow') {
    return notify.send(ids, { type, title: `${title}: ${label(j)}`, body: body || null, link: `/workflow/jobs/${j.id}`, entity: 'workflow_job', entityId: j.id, actorId });
  }
  /** Thông báo người xử lý + người đang được người xử lý ủy quyền (ctx.delegation). */
  function notifyAssignee(j, assigneeId, title, body, actorId, type = 'workflow.assigned') {
    if (!assigneeId) return;
    notifyJob(j, [assigneeId], title, body, actorId, type);
    const ds = delegatesOf(assigneeId);
    if (ds.length) notifyJob(j, ds, `${title} (thay mặt ${nameOf(assigneeId)}, theo ủy quyền)`, body, actorId, type);
  }
  /** Báo người ủy quyền biết người được ủy quyền đã xử lý thay. */
  function notifyPrincipal(j, onBehalf, user, what, note) {
    if (onBehalf) notifyJob(j, [onBehalf], `${user.full_name} (được bạn ủy quyền) đã ${what}`, note || null, user.id);
  }
  const actorName = (user, onBehalf) => (onBehalf ? `${user.full_name} (thay mặt ${nameOf(onBehalf)})` : user.full_name);
  const fmtDue = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
  function dueFor(step) {
    if (!step.duration_days) return null;
    return `${calendar.addWorkingDays(today(), step.duration_days)} 17:00:00`;
  }
  function nextCode(tpl) {
    const prefix = String(tpl.code || 'QT').toUpperCase();
    const year = Number(now().slice(0, 4));
    const seq = (db.value('SELECT COALESCE(MAX(code_seq), 0) FROM wf_jobs WHERE code_prefix = ? AND code_year = ?', prefix, year) || 0) + 1;
    return { code: `${prefix}-${year}-${String(seq).padStart(4, '0')}`, code_prefix: prefix, code_year: year, code_seq: seq };
  }

  // ------------------------------------------------------------------ Bộ đếm số phiếu
  const periodKey = (reset, d = today()) => ({ year: d.slice(0, 4), month: d.slice(0, 7), day: d }[reset] || '');
  function formatCounter(pattern, n, d = today()) {
    return String(pattern || DEFAULT_COUNTER_PATTERN)
      .replace(/\{counter\}/g, String(n)).replace(/\{day\}/g, d.slice(8, 10)).replace(/\{month\}/g, d.slice(5, 7))
      .replace(/\{year\}/g, d.slice(0, 4)).replace(/\{yy\}/g, d.slice(2, 4));
  }
  /** Số tiếp theo sẽ cấp (để hiển thị). */
  function counterNext(t) {
    const p = periodKey(t.counter_reset || 'none');
    return ((t.counter_period || '') === p ? (t.counter_value || 0) : 0) + 1;
  }
  /** Cấp số phiếu — gọi trong giao dịch (db.tx) để không trùng số. */
  function takeCounter(tplId) {
    const t = db.get('SELECT counter_enabled, counter_pattern, counter_reset, counter_value, counter_period FROM wf_templates WHERE id = ?', tplId);
    if (!t || !t.counter_enabled) return { counter_no: null, counter_seq: null };
    const d = today();
    const n = counterNext(t);
    db.run('UPDATE wf_templates SET counter_value = ?, counter_period = ? WHERE id = ?', n, periodKey(t.counter_reset || 'none', d), tplId);
    return { counter_no: formatCounter(t.counter_pattern, n, d).slice(0, 60), counter_seq: n };
  }

  // ------------------------------------------------------------------ Dữ liệu phiếu theo bước
  const aliveFiles = (ids) => {
    const arr = intList(ids);
    if (!arr.length) return [];
    const ok = new Set(db.all(`SELECT id FROM files WHERE deleted_at IS NULL AND id IN (${arr.map(() => '?').join(',')})`, ...arr).map((r) => r.id));
    return arr.filter((id) => ok.has(id));
  };
  /** Kiểm tra tệp của trường tệp: đã gắn vào phiếu này, hoặc do chính người dùng vừa tải lên (chưa gắn). */
  function checkFileIds(user, ids, jobId) {
    for (const id of ids) {
      const f = db.get('SELECT id, entity, entity_id, uploaded_by, deleted_at, original_name FROM files WHERE id = ?', id);
      const ok = f && !f.deleted_at && ((f.entity === 'workflow_job' && jobId && f.entity_id === jobId) || (!f.entity && f.uploaded_by === user.id));
      if (!ok) throw badRequest(`Tệp #${id} không hợp lệ (không tồn tại hoặc không do bạn tải lên)`);
    }
  }
  /** Làm sạch dữ liệu nhập + kiểm tra tệp. Trả về đối tượng { khóa: giá trị } đã chuẩn hóa. */
  function prepareData(user, tpl, jobId, input, opts = {}) {
    const out = F.validateData(tpl.fields, input, db, { tables: ctx.tablesService, ...opts });
    for (const f of tpl.fields) if (f.type === 'file' && Array.isArray(out[f.key])) checkFileIds(user, out[f.key], jobId);
    return out;
  }
  /** Kiểm tra người dùng có được ghi các trường bảo mật trong input (phải xem được trường). */
  function checkSecureInput(user, tpl, job, input) {
    if (!input || typeof input !== 'object') return;
    const sf = tpl.fields.filter((f) => f.secure && Object.prototype.hasOwnProperty.call(input, f.key));
    if (!sf.length) return;
    const sc = job ? secureCtx(user, job) : { uid: user.id, steps: new Set() };
    // Khi tạo phiếu: người tạo xử lý bước bắt đầu → coi như thuộc bước bắt đầu
    if (!job) { const st = startStepOf(tpl); if (st) sc.steps.add(st.step_key); }
    const bad = sf.find((f) => !canSeeField(f, sc));
    if (bad) throw forbidden(`Bạn không được xem / nhập trường bảo mật “${bad.label}”`);
  }
  /** Gắn các tệp của trường tệp vào phiếu (ctx.files.attach). */
  function attachFieldFiles(user, tpl, jobId, data) {
    const ids = [];
    for (const f of tpl.fields) if (f.type === 'file' && Array.isArray(data[f.key])) ids.push(...data[f.key]);
    if (ids.length) ctx.files.attach(user, ids, 'workflow_job', jobId);
  }
  const stepLabel = (s) => (s ? `Bước “${s.name}”` : '');
  /** Danh sách trường bắt buộc còn thiếu (theo nhóm) trước khi rời bước cur để vào bước target (null = kết thúc phiếu). */
  function missingForLeave(tpl, data, cur, target) {
    const groups = [];
    const push = (title, list) => { if (list.length) groups.push({ title, fields: list.map((f) => ({ key: f.key, label: f.label, stage_key: f.stage_key, io: f.io })) }); };
    const opt = { fileAlive: aliveFiles };
    push('Thông tin chung', F.missingRequired(tpl.fields, data, { ...opt, only: (f) => !f.stage_key }));
    if (cur) push(`${stepLabel(cur)} — đầu ra`, F.missingRequired(tpl.fields, data, { ...opt, only: (f) => f.stage_key === cur.step_key && f.io === 'output' }));
    if (target) push(`${stepLabel(target)} — đầu vào`, F.missingRequired(tpl.fields, data, { ...opt, only: (f) => f.stage_key === target.step_key && f.io === 'input' }));
    return groups;
  }
  function throwMissing(groups, action) {
    const text = groups.map((g) => `${g.title}: ${g.fields.map((f) => f.label).join(', ')}`).join(', ');
    throw badRequest(`Chưa nhập đủ trường bắt buộc để ${action} — ${text}`, { missing: groups });
  }

  /** Bắt đầu một lượt xử lý tại bước; cập nhật phiếu. enter = phiếu mới vào bước (sinh việc cần làm mặc định). */
  function startVisit(job, step, assigneeId, due, { enter = true } = {}) {
    const t = now();
    const vid = db.insert('wf_visits', { job_id: job.id, step_id: step.id, step_no: step.step_no, step_name: step.name, assignee_id: assigneeId, started_at: t, due_at: due });
    db.update('wf_jobs', job.id, { current_step_id: step.id, current_visit_id: vid, assignee_id: assigneeId, step_started_at: t, step_due_at: due, overdue_notified_at: null, updated_at: t });
    if (enter) createChecklist(job, step, vid);
    else if (job.current_visit_id) db.run('UPDATE wf_checklist SET visit_id = ? WHERE visit_id = ?', vid, job.current_visit_id); // giao lại: giữ danh sách việc
    return vid;
  }
  /** Lưu dữ liệu đầy đủ (tính công thức, tách trường bảo mật). */
  function storeData(tpl, jobId, merged) {
    K.computeFormulas(tpl.fields, merged);
    const { data, secure } = splitData(tpl, merged);
    db.update('wf_jobs', jobId, { data: JSON.stringify(data), secure_data: JSON.stringify(secure), updated_at: now() });
    return merged;
  }
  /**
   * Tự chuyển bước theo điều kiện khi phiếu vừa vào bước (lặp tối đa 10 lần). Trả về số lần tự chuyển.
   */
  function autoJump(user, jobId, { notify: doNotify = true } = {}) {
    let hops = 0;
    for (; hops < 10; hops++) {
      const job = get(jobId);
      if (!job || job.status !== 'active') break;
      const cur = getStep(job.current_step_id);
      const tpl = getTplAny(job.template_id);
      const jumps = (cur && cur.config && cur.config.jumps) || [];
      const data = fullData(job);
      const rule = jumps.find((j) => K.evalCondTree(j.cond, condEnv(tpl, data, job.id)));
      if (!rule) break;
      const target = stepsOf(tpl.id).find((s) => s.step_key === rule.to);
      if (!target || target.step_no <= cur.step_no) break;
      const a = resolveAssignee(target, tpl, job.created_by, data, job.id);
      const assignee = a.id || job.created_by;
      endVisit(job, 'auto', `Tự chuyển bước theo điều kiện: ${K.condTreeText(rule.cond, tpl.fields)}`, user ? user.id : null);
      startVisit(job, target, assignee, dueForData(target, tpl, data, job.id));
      addStepFollowers(job.id, target);
      hist(job.id, null, 'auto', `tự chuyển từ bước “${cur.name}” sang “${target.name}” theo điều kiện (${K.condTreeText(rule.cond, tpl.fields)}), giao ${nameOf(assignee)}`);
      const after = get(job.id);
      if (doNotify) notifyAssignee(after, assignee, `Phiếu tự chuyển đến bạn xử lý (bước “${target.name}”)`, null, user ? user.id : null, 'workflow.assigned');
      queueEvent('workflow.stage', after, user ? user.id : null, { from_step: cur.name, to_step: target.name, direction: 'auto' });
      sendEmails(after, 'enter', target.step_key);
    }
    return hops;
  }
  function endVisit(job, result, note, actorId, onBehalf = null) {
    if (!job.current_visit_id) return;
    db.update('wf_visits', job.current_visit_id, { ended_at: now(), result, note: note || null, ended_by: actorId, ended_on_behalf_of: onBehalf || null });
  }
  function notifyStepFollowers(job, added, step, actorId) {
    if (added.length) notifyJob(job, added, `Bạn được thêm theo dõi phiếu ở bước “${step.name}”`, null, actorId);
  }

  // ------------------------------------------------------------------ Thao tác phiếu
  /**
   * Tạo phiếu. data đã được làm sạch (prepareData). Tùy chọn:
   *  start_step_id: bắt đầu ở bước chỉ định (nhập CSV); owner_id: người tạo phiếu (nhập CSV); silent: không gửi thông báo.
   */
  function create(user, tpl, { title, description, data, urgent, followers, assignee_id: chosen, start_step_id: startId, owner_id: ownerId, silent = false }) {
    const steps = stepsOf(tpl.id);
    if (!steps.length) throw badRequest('Quy trình chưa có bước nào');
    const first = startId ? steps.find((s) => s.id === Number(startId)) : startStepOf(tpl, steps);
    if (!first) throw badRequest('Bước bắt đầu không hợp lệ');
    const owner = ownerId && isActiveUser(ownerId) ? Number(ownerId) : user.id;
    const merged = K.computeFormulas(tpl.fields, { ...(data || {}) });
    const auto = resolveAssignee(first, tpl, owner, merged);
    let assignee = chosen && isActiveUser(chosen) ? Number(chosen) : auto.id;
    if (!assignee) assignee = owner;
    const t = now();
    const split = splitData(tpl, merged);
    const id = db.insert('wf_jobs', {
      template_id: tpl.id, ...nextCode(tpl), ...takeCounter(tpl.id), title, description: description || null, data: JSON.stringify(split.data), secure_data: JSON.stringify(split.secure),
      urgent: urgent ? 1 : 0, status: 'active', department_id: (db.get('SELECT department_id FROM users WHERE id = ?', owner) || {}).department_id || null,
      created_by: owner, created_at: t, updated_at: t,
    });
    setFollowers(id, [...(tpl.default_followers || []), ...(followers || [])]);
    attachFieldFiles(user, tpl, id, merged);
    const job = get(id);
    startVisit(job, first, assignee, dueForData(first, tpl, merged));
    const addedStep = addStepFollowers(id, first);
    hist(id, user.id, 'create', `tạo phiếu theo quy trình “${tpl.name}”${job.counter_no ? ` (số ${job.counter_no})` : ''}; bước “${first.name}” giao ${nameOf(assignee)} xử lý${owner !== user.id ? ` (người tạo: ${nameOf(owner)})` : ''}${!chosen && auto.how !== 'default' ? ` (${{ rule: 'theo quy tắc giao người', random: 'giao ngẫu nhiên', least_busy: 'người ít việc nhất', owner_decides: 'người phụ trách bước phân công' }[auto.how]})` : ''}`);
    const after = get(id);
    if (!silent) {
      notifyAssignee(after, assignee, `${user.full_name} giao bạn xử lý phiếu`, `Bước: ${first.name}${after.step_due_at ? ` — hạn ${fmtDue(after.step_due_at)}` : ''}${auto.how === 'owner_decides' && !chosen ? ' — đề nghị phân công người xử lý' : ''}`, user.id, 'workflow.assigned');
      notifyJob(after, followerIds(id).filter((x) => !addedStep.includes(x)), `${user.full_name} thêm bạn theo dõi phiếu`, null, user.id);
      notifyStepFollowers(after, addedStep, first, user.id);
    }
    queueEvent('workflow.created', after, user.id, { template_name: tpl.name, step_name: first.name });
    if (!silent) sendEmails(after, 'enter', first.step_key);
    autoJump(user, id, { notify: !silent });
    return get(id);
  }

  /** Ghi dữ liệu (đã làm sạch, đầy đủ) vào phiếu, gắn tệp. */
  function saveData(user, tpl, job, merged) {
    storeData(tpl, job.id, merged);
    attachFieldFiles(user, tpl, job.id, merged);
  }

  /**
   * Chuyển bước. Có thể kèm data (trường bước hiện tại + trường đầu vào bước đến) — được lưu trước khi kiểm tra.
   * to_step_id: bước đến (mặc định bước kế tiếp; chuyển vượt bước chỉ dành cho quản lý quy trình).
   */
  function forward(user, job, { assignee_id: chosen, note, data: input, to_step_id: toId }, { force = false } = {}) {
    if (!force && !canHandle(user, job)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được chuyển bước');
    const tpl = getTplAny(job.template_id);
    const cur = getStep(job.current_step_id);
    let next = nextStepOf(job);
    if (toId) {
      const target = laterStepsOf(job).find((s) => s.id === Number(toId));
      if (!target) throw badRequest('Bước chuyển đến không hợp lệ (chỉ chuyển sang các bước sau)');
      if (!next || target.id !== next.id) {
        if (!force && !canManage(user, job, tpl)) throw forbidden('Chỉ quản lý quy trình được chuyển vượt bước');
      }
      next = target;
    }
    if (!next) throw badRequest('Phiếu đang ở bước cuối — hãy chọn “Hoàn thành”');
    let data = fullData(job);
    if (input && typeof input === 'object') {
      checkSecureInput(user, tpl, job, input);
      const upd = prepareData(user, tpl, job.id, input, {
        draft: true, partial: true,
        only: (f) => !f.stage_key || (cur && f.stage_key === cur.step_key) || (f.stage_key === next.step_key && f.io === 'input'),
      });
      data = K.computeFormulas(tpl.fields, { ...data, ...upd });
    }
    const miss = missingForLeave(tpl, data, cur, next);
    if (miss.length) throwMissing(miss, `chuyển sang bước “${next.name}”`);
    requireChecklist(job, cur);
    const auto = resolveAssignee(next, tpl, job.created_by, data, job.id);
    const assignee = chosen ? Number(chosen) : auto.id;
    if (!assignee) throw badRequest(`Cần chọn người xử lý bước “${next.name}”`);
    if (!isActiveUser(assignee)) throw badRequest('Người xử lý không tồn tại hoặc đã ngừng hoạt động');
    if (input) saveData(user, tpl, job, data);
    const ob = onBehalfOf(user, job);
    endVisit(job, 'forward', note, user.id, ob);
    startVisit(job, next, assignee, dueForData(next, tpl, data, job.id));
    const added = addStepFollowers(job.id, next);
    hist(job.id, user.id, 'forward', `chuyển bước “${cur ? cur.name : ''}” → “${next.name}”, giao ${nameOf(assignee)} xử lý${note ? `: ${note}` : ''}`, ob);
    const after = get(job.id);
    notifyAssignee(after, assignee, `Phiếu chuyển đến bạn xử lý (bước “${next.name}”)`, note || (after.step_due_at ? `Hạn bước: ${fmtDue(after.step_due_at)}` : null), user.id, 'workflow.assigned');
    notifyStepFollowers(after, added.filter((x) => x !== assignee), next, user.id);
    notifyPrincipal(after, ob, user, `chuyển bước thay bạn sang “${next.name}”`, note);
    queueEvent('workflow.stage', after, user.id, { from_step: cur ? cur.name : null, to_step: next.name, direction: 'forward' });
    sendEmails(after, 'enter', next.step_key);
    autoJump(user, job.id);
    return get(job.id);
  }

  /** Các bước được kéo ngược về theo mức cho phép của quy trình (mới nhất trước). */
  function backTargets(user, job, tpl = getTplAny(job.template_id)) {
    const prevs = prevStepsOf(job);
    const mode = (tpl.options || {}).back_mode || 'any';
    const manage = canManage(user, job, tpl);
    if (mode === 'disabled') return [];
    if (mode === 'manager') return manage ? prevs : [];
    if (mode === 'previous' && !manage) return prevs.slice(0, 1);
    return prevs;
  }

  function back(user, job, { to_step_id: toId, note }, { force = false } = {}) {
    if (!force && !canHandle(user, job)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được trả về');
    const tpl = getTplAny(job.template_id);
    const cur = getStep(job.current_step_id);
    const all = prevStepsOf(job);
    if (!all.length) throw badRequest('Phiếu đang ở bước đầu tiên, không thể trả về');
    const prevs = force ? all : backTargets(user, job, tpl);
    if (!prevs.length) throw forbidden(`Quy trình không cho phép kéo ngược phiếu (${BACK_MODES[(tpl.options || {}).back_mode || 'any'].toLowerCase()})`);
    const target = toId ? prevs.find((s) => s.id === Number(toId)) : prevs[0];
    if (!target) throw badRequest('Bước trả về không hợp lệ (chỉ trả về các bước trước, theo mức quy trình cho phép)');
    const assignee = lastHandlerOf(job.id, target.id) || defaultAssignee(target, job.created_by) || job.created_by;
    const ob = onBehalfOf(user, job);
    endVisit(job, 'back', note, user.id, ob);
    startVisit(job, target, assignee, dueForData(target, tpl, fullData(job), job.id));
    addStepFollowers(job.id, target);
    hist(job.id, user.id, 'back', `trả về bước “${target.name}” (từ “${cur ? cur.name : ''}”), giao ${nameOf(assignee)}: ${note}`, ob);
    const after = get(job.id);
    notifyAssignee(after, assignee, `${actorName(user, ob)} trả phiếu về bước “${target.name}”`, note, user.id, 'workflow.returned');
    if (job.created_by !== assignee) notifyJob(after, [job.created_by], `Phiếu bị trả về bước “${target.name}”`, note, user.id, 'workflow.returned');
    notifyPrincipal(after, ob, user, `trả phiếu về bước “${target.name}” thay bạn`, note);
    queueEvent('workflow.stage', after, user.id, { from_step: cur ? cur.name : null, to_step: target.name, direction: 'back' });
    sendEmails(after, 'enter', target.step_key);
    return after;
  }

  function reassign(user, job, { assignee_id: to, note }) {
    if (!canHandle(user, job)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được giao lại');
    if (!isActiveUser(to)) throw badRequest('Người xử lý không tồn tại hoặc đã ngừng hoạt động');
    if (to === job.assignee_id) throw badRequest('Người này đang xử lý phiếu');
    const cur = getStep(job.current_step_id);
    const old = job.assignee_id;
    const ob = onBehalfOf(user, job);
    endVisit(job, 'reassign', note, user.id, ob);
    startVisit(job, cur, to, job.step_due_at, { enter: false });
    hist(job.id, user.id, 'reassign', `giao lại bước “${cur.name}”: ${nameOf(old)} → ${nameOf(to)}${note ? ` (${note})` : ''}`, ob);
    const after = get(job.id);
    notifyAssignee(after, to, `${actorName(user, ob)} giao bạn xử lý phiếu (bước “${cur.name}”)`, note, user.id, 'workflow.assigned');
    if (old && old !== user.id) notifyJob(after, [old], ob ? `${user.full_name} (được bạn ủy quyền) đã giao phiếu cho ${nameOf(to)} xử lý` : 'Phiếu đã được giao cho người khác xử lý', note, user.id);
    return after;
  }

  function complete(user, job, { note, data: input }, { force = false } = {}) {
    if (!force && !canHandle(user, job)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được hoàn thành phiếu');
    if (!canCompleteAt(job)) throw badRequest('Chỉ hoàn thành được ở bước kết thúc của quy trình');
    const ob = onBehalfOf(user, job);
    const tpl = getTplAny(job.template_id);
    const cur = getStep(job.current_step_id);
    let data = fullData(job);
    if (input && typeof input === 'object') {
      checkSecureInput(user, tpl, job, input);
      data = K.computeFormulas(tpl.fields, { ...data, ...prepareData(user, tpl, job.id, input, { draft: true, partial: true, only: (f) => !f.stage_key || f.stage_key === cur.step_key }) });
    }
    const miss = missingForLeave(tpl, data, cur, null);
    if (miss.length) throwMissing(miss, 'hoàn thành phiếu');
    requireChecklist(job, cur);
    if (input) saveData(user, tpl, job, data);
    const t = now();
    endVisit(job, 'complete', note, user.id, ob);
    db.update('wf_jobs', job.id, { status: 'done', completed_at: t, step_due_at: null, updated_at: t });
    hist(job.id, user.id, 'complete', `hoàn thành phiếu tại bước “${cur.name}”${note ? `: ${note}` : ''}`, ob);
    const after = get(job.id);
    notifyJob(after, [job.created_by, ...followerIds(job.id)], `${actorName(user, ob)} đã hoàn thành phiếu`, note, user.id, 'workflow.done');
    notifyPrincipal(after, ob, user, 'hoàn thành phiếu thay bạn', note);
    queueEvent('workflow.done', after, user.id, { step_name: cur.name });
    sendEmails(after, 'done', cur.step_key);
    return after;
  }

  function cancel(user, job, { reason }) {
    if (job.status !== 'active') throw badRequest('Phiếu không còn đang xử lý');
    if (job.created_by !== user.id && !canManage(user, job)) throw forbidden('Chỉ người tạo phiếu hoặc quản lý quy trình được hủy phiếu');
    const t = now();
    endVisit(job, 'cancel', reason, user.id);
    db.update('wf_jobs', job.id, { status: 'cancelled', cancelled_at: t, cancel_reason: reason, step_due_at: null, updated_at: t });
    hist(job.id, user.id, 'cancel', `hủy phiếu: ${reason}`);
    const after = get(job.id);
    notifyJob(after, [job.created_by, job.assignee_id, ...followerIds(job.id)], `${user.full_name} đã hủy phiếu`, reason, user.id, 'workflow.cancelled');
    return after;
  }

  /** Đánh dấu thất bại (khác Hủy): chọn lý do theo cấu hình mẫu + ghi chú. */
  function fail(user, job, { reason, note }, { force = false } = {}) {
    if (!force && !canHandle(user, job)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được đánh dấu thất bại');
    const tpl = getTplAny(job.template_id);
    reason = String(reason || '').trim();
    note = note ? String(note).trim() : '';
    if (!reason) throw badRequest('Cần chọn lý do thất bại');
    const reasons = tpl.fail_reasons || [];
    if (reasons.length && !reasons.includes(reason) && reason !== OTHER_REASON) throw badRequest('Lý do thất bại không có trong danh sách cấu hình của quy trình');
    if (reason === OTHER_REASON && !note) throw badRequest('Lý do “Khác”: cần ghi rõ nội dung');
    const cur = getStep(job.current_step_id);
    const t = now();
    const ob = onBehalfOf(user, job);
    endVisit(job, 'fail', `${reason}${note ? `: ${note}` : ''}`, user.id, ob);
    db.update('wf_jobs', job.id, { status: 'failed', failed_at: t, failed_by: user.id, fail_reason: reason.slice(0, 300), fail_note: note.slice(0, 4000) || null, step_due_at: null, updated_at: t });
    hist(job.id, user.id, 'fail', `đánh dấu THẤT BẠI tại bước “${cur ? cur.name : ''}” — lý do: ${reason}${note ? ` (${note})` : ''}`, ob);
    const after = get(job.id);
    notifyJob(after, [job.created_by, job.assignee_id, ...followerIds(job.id)], `${actorName(user, ob)} đánh dấu phiếu thất bại`, `${reason}${note ? `: ${note}` : ''}`, user.id, 'workflow.failed');
    queueEvent('workflow.failed', after, user.id, { step_name: cur ? cur.name : null, reason: reason.slice(0, 300) });
    sendEmails(after, 'failed', cur ? cur.step_key : '');
    return after;
  }
  /** Quyền mở lại: phiếu thất bại → quản lý, người đánh dấu thất bại, người tạo; phiếu hoàn thành / đã hủy → quản lý quy trình. */
  function canReopen(user, job) {
    if (!job || job.status === 'active') return false;
    if (canManage(user, job)) return true;
    return job.status === 'failed' && (job.failed_by === user.id || job.created_by === user.id);
  }
  function reopen(user, job, { assignee_id: chosen, note }) {
    if (job.status === 'active') throw badRequest('Phiếu đang xử lý');
    if (!canReopen(user, job)) throw forbidden(job.status === 'failed' ? 'Chỉ quản lý quy trình, người tạo phiếu hoặc người đánh dấu thất bại được mở lại' : 'Chỉ quản lý quy trình được mở lại phiếu đã kết thúc');
    const tpl = getTplAny(job.template_id);
    let step = getStep(job.current_step_id);
    if (!step || step.deleted_at) step = startStepOf(tpl);
    if (!step) throw badRequest('Quy trình không còn bước nào để mở lại phiếu');
    const assignee = chosen && isActiveUser(chosen) ? Number(chosen) : (lastHandlerOf(job.id, step.id) || defaultAssignee(step, job.created_by) || job.created_by);
    const from = JOB_STATUS[job.status];
    const t = now();
    db.update('wf_jobs', job.id, { status: 'active', failed_at: null, failed_by: null, fail_reason: null, fail_note: null, completed_at: null, cancelled_at: null, cancel_reason: null, reopened_at: t, updated_at: t, archived_at: null, archived_by: null });
    const j2 = get(job.id);
    startVisit(j2, step, assignee, dueForData(step, tpl, fullData(j2), job.id));
    hist(job.id, user.id, 'reopen', `mở lại phiếu (${from}) tại bước “${step.name}”, giao ${nameOf(assignee)} xử lý${note ? `: ${note}` : ''}`);
    const after = get(job.id);
    notifyJob(after, [job.created_by].filter((x) => x !== assignee), `${user.full_name} đã mở lại phiếu`, note, user.id, 'workflow.assigned');
    notifyAssignee(after, assignee, `${user.full_name} đã mở lại phiếu`, note, user.id, 'workflow.assigned');
    return after;
  }

  /** Nhân bản bản ghi tệp (cùng tệp vật lý) để gắn vào phiếu đích khi chuyển tiếp. */
  function duplicateFiles(ids, jobId) {
    const out = [];
    for (const id of aliveFiles(ids)) {
      const f = db.get('SELECT * FROM files WHERE id = ?', id);
      out.push(db.insert('files', {
        original_name: f.original_name, stored_path: f.stored_path, mime: f.mime, size: f.size, sha256: f.sha256,
        uploaded_by: f.uploaded_by, entity: 'workflow_job', entity_id: jobId, created_at: now(),
      }));
    }
    return out;
  }
  const canTransfer = (user, job, tpl) => job.status !== 'cancelled' && (tpl.forwards || []).length > 0
    && (isHandler(user, job) || job.created_by === user.id || canManage(user, job, tpl));

  /** Chuyển tiếp: tạo phiếu mới ở quy trình đích, sao chép trường cùng mã hoặc cùng tên, lưu liên kết hai chiều. */
  function transfer(user, job, { template_id: tid, title, note, assignee_id: chosen }) {
    const tpl = getTplAny(job.template_id);
    if (job.status === 'cancelled') throw badRequest('Phiếu đã hủy, không chuyển tiếp được');
    if (!canTransfer(user, job, tpl)) throw forbidden('Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được chuyển tiếp phiếu');
    if (!(tpl.forwards || []).map(Number).includes(Number(tid))) throw badRequest('Quy trình này không được cấu hình chuyển tiếp sang quy trình đã chọn');
    const target = getTpl(Number(tid));
    if (!target || !target.is_active) throw badRequest('Quy trình đích không tồn tại hoặc đã ngừng sử dụng');
    const src = visibleData(user, job, tpl).data; // trường bảo mật chỉ sao chép khi người chuyển tiếp được xem
    const data = {}; const copied = []; const fileMap = [];
    for (const dst of target.fields) {
      if (dst.type === 'title') continue;
      const sf = F.findSource(tpl.fields, dst);
      if (!sf) continue;
      const v = src[sf.key];
      if (dst.type === 'file' && sf.type === 'file') { if (aliveFiles(v).length) { fileMap.push([dst.key, v]); copied.push(dst.label); } continue; }
      const cv = F.copyValue(sf, dst, v, nameOf);
      if (cv === undefined) continue;
      try { data[dst.key] = F.cleanValue(dst, cv, db); copied.push(dst.label); } catch { /* bỏ qua giá trị không hợp lệ ở quy trình đích */ }
    }
    const newJob = create(user, target, {
      title: String(title || job.title).trim().slice(0, 500) || job.title,
      description: `Chuyển tiếp từ phiếu ${job.code}${job.counter_no ? ` (số ${job.counter_no})` : ''} — ${tpl.name}${note ? `\n${note}` : ''}`,
      data, urgent: job.urgent, assignee_id: chosen, followers: [],
    });
    if (fileMap.length) {
      const d2 = fullData(newJob);
      for (const [k, ids] of fileMap) d2[k] = duplicateFiles(ids, newJob.id);
      storeData(target, newJob.id, d2);
    }
    db.insert('wf_links', { from_job_id: job.id, to_job_id: newJob.id, kind: 'forward', note: note || null, created_by: user.id, created_at: now() });
    hist(job.id, user.id, 'transfer', `chuyển tiếp sang quy trình “${target.name}” → phiếu ${newJob.code}${copied.length ? `; sao chép: ${copied.join(', ')}` : ''}`);
    hist(newJob.id, user.id, 'transfer', `được chuyển tiếp từ phiếu ${job.code} (${tpl.name})`);
    db.update('wf_jobs', job.id, { updated_at: now() });
    return { job: get(newJob.id), copied };
  }
  function linksOf(user, jobId) {
    const rows = db.all(`SELECT l.*, CASE WHEN l.from_job_id = ? THEN 'to' ELSE 'from' END AS direction FROM wf_links l
                         WHERE l.from_job_id = ? OR l.to_job_id = ? ORDER BY l.id`, jobId, jobId, jobId);
    return rows.map((l) => {
      const otherId = l.direction === 'to' ? l.to_job_id : l.from_job_id;
      const o = db.get(`SELECT j.id, j.code, j.counter_no, j.title, j.status, j.template_id, j.created_by, j.assignee_id, j.deleted_at, t.name AS template_name
                        FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id WHERE j.id = ?`, otherId);
      if (!o || o.deleted_at) return null;
      const can = canView(user, o);
      return {
        id: l.id, direction: l.direction, kind: l.kind, note: l.note, created_at: l.created_at, created_by_name: nameOf(l.created_by),
        job: can ? { id: o.id, code: o.code, counter_no: o.counter_no, title: o.title, status: o.status, template_name: o.template_name } : { id: o.id, code: o.code, hidden: true, template_name: o.template_name },
      };
    }).filter(Boolean);
  }

  /** Tự lưu trữ phiếu đã kết thúc (hoàn thành, thất bại, đã hủy) quá N ngày theo cấu hình từng quy trình. Trả về số phiếu. */
  function autoArchive(userId = null, onlyTplId = null) {
    let n = 0;
    for (const t of db.all(`SELECT id, options FROM wf_templates WHERE deleted_at IS NULL ${onlyTplId ? 'AND id = ?' : ''}`, ...(onlyTplId ? [onlyTplId] : []))) {
      const days = tplOptions(t.options).auto_archive_days;
      if (!days) continue;
      const cutoff = now(new Date(Date.now() - days * 86400000));
      const ids = db.all(`SELECT id FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL AND archived_at IS NULL AND status IN ('done','failed','cancelled')
                          AND COALESCE(completed_at, failed_at, cancelled_at, updated_at) < ?`, t.id, cutoff).map((x) => x.id);
      for (const id of ids) {
        db.update('wf_jobs', id, { archived_at: now(), archived_by: userId });
        hist(id, userId, 'archive', `tự động lưu trữ sau ${days} ngày kết thúc`);
        n++;
      }
    }
    return n;
  }
  /** Bàn giao: phiếu đang xử lý của `from` giao cho `to`; `from` đang theo dõi phiếu còn mở → `to` theo dõi thay. */
  function handover(actor, from, to, dryRun) {
    from = Number(from); to = Number(to);
    const jobs = db.all(`SELECT * FROM wf_jobs WHERE deleted_at IS NULL AND status = 'active' AND assignee_id = ?`, from);
    const fol = db.all(`SELECT f.job_id FROM wf_job_followers f JOIN wf_jobs j ON j.id = f.job_id WHERE f.user_id = ? AND j.status = 'active' AND j.deleted_at IS NULL`, from).map((x) => x.job_id);
    const count = new Set([...jobs.map((j) => j.id), ...fol]).size;
    if (dryRun) return { jobs: jobs.length, follows: fol.length, count };
    if (!isActiveUser(to)) throw badRequest('Người nhận bàn giao không tồn tại hoặc đã ngừng hoạt động');
    if (from === to) throw badRequest('Người nhận bàn giao phải khác người bàn giao');
    const aid = actor && actor.id ? actor.id : null;
    for (const j of jobs) {
      const cur = getStep(j.current_step_id);
      endVisit(j, 'reassign', `Bàn giao khi nhân sự nghỉ / điều chuyển: ${nameOf(from)} cho ${nameOf(to)}`, aid);
      if (cur) startVisit(j, cur, to, j.step_due_at, { enter: false });
      hist(j.id, aid, 'reassign', `bàn giao phiếu: ${nameOf(from)} cho ${nameOf(to)} xử lý bước “${cur ? cur.name : ''}”`);
      notifyAssignee(get(j.id), to, 'Bạn được bàn giao xử lý phiếu', `Bước: ${cur ? cur.name : ''} (thay ${nameOf(from)})`, aid, 'workflow.assigned');
    }
    for (const jid of fol) {
      db.run('DELETE FROM wf_job_followers WHERE job_id = ? AND user_id = ?', jid, from);
      db.run('INSERT OR IGNORE INTO wf_job_followers (job_id, user_id) VALUES (?, ?)', jid, to);
    }
    return { jobs: jobs.length, follows: fol.length, count };
  }

  return {
    // Đợt 3: cấu hình bước, bảo mật trường, sự kiện, email, việc cần làm, kéo ngược theo mức, tự lưu trữ, bàn giao
    ASSIGN_KINDS, PREV_EDIT, BACK_MODES, EMAIL_EVENTS, EMAIL_TO, EMAIL_VARS, tplOptions, normStepConfig, normOptions, resolveAssignee, dueForData,
    checklistOf, requireChecklist, fullData, splitData, secureKeys, secureCtx, canSeeField, visibleData, checkSecureInput, storeData, autoJump,
    queueEvent, tx, sendEmails, backTargets, autoArchive, handover, jobTags,
    PERM, JOB_STATUS, ASSIGNEE_TYPES, VISIT_RESULT, COUNTER_RESET, DEFAULT_COUNTER_PATTERN, OTHER_REASON, parseJson, nameOf, fileName, isActiveUser,
    decodeTpl, decodeStep, getTpl, getTplAny, stepsOf, getStep, startStepOf, normSteps, defaultAssignee, nextStepOf, prevStepsOf, laterStepsOf,
    canCompleteAt, lastHandlerOf, get, followerIds, inDepts, canManage, canManageTpl, canViewTplJobs, canCreate, canView, canHandle, canReopen, canTransfer,
    visibleWhere, watchers, hist, setFollowers, addStepFollowers, notifyJob, periodKey, formatCounter, counterNext,
    aliveFiles, prepareData, saveData, missingForLeave,
    create, forward, back, reassign, complete, cancel, fail, reopen, transfer, linksOf,
    // Mở rộng: ủy quyền
    principalsOf, delegatesOf, canActFor, isHandler, onBehalfOf, notifyAssignee, actorName,
  };
}

module.exports = { makeService, PERM, JOB_STATUS, ASSIGNEE_TYPES, VISIT_RESULT, COUNTER_RESET, DEFAULT_COUNTER_PATTERN, parseJson, DL_SCOPE };
