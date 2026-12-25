'use strict';
/**
 * API module Hồ sơ nhân sự, gắn tại /api/hrm.
 * Tệp này: danh sách, chi tiết, cập nhật hồ sơ (HR sửa thẳng; nhân viên tự cập nhật theo chính sách sửa thẳng / phải duyệt),
 * các thẻ con (hợp đồng, quá trình công tác, diễn biến lương, khen thưởng – kỷ luật, đào tạo), báo cáo cơ cấu,
 * xuất “Danh sách trích ngang”, nhắc việc, cấu hình. Các nghiệp vụ khác nằm ở tệp riêng cùng thư mục và được gắn tại đây.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { inList } = require('./service');

/** Các thẻ con dạng danh sách (CRUD do HR thực hiện). */
const SUBS = {
  contracts: {
    table: 'hrm_contracts', label: 'hợp đồng', order: 'start_date DESC, id DESC',
    schema: {
      contract_no: { type: 'string', max: 60, label: 'Số hợp đồng' }, contract_type: { type: 'string', required: true, max: 150, label: 'Loại hợp đồng' },
      contract_type_id: { type: 'int', min: 1, label: 'Loại hợp đồng (danh mục)' },
      signed_date: { type: 'date', label: 'Ngày ký' }, start_date: { type: 'date', required: true, label: 'Hiệu lực từ ngày' },
      end_date: { type: 'date', label: 'Đến ngày' }, note: { type: 'string', max: 2000 },
    },
    check: (d) => { if (d.end_date && d.start_date && d.end_date < d.start_date) throw badRequest('Ngày kết thúc hợp đồng phải sau ngày hiệu lực'); },
    describe: (d) => `${d.contract_type || 'Hợp đồng'}${d.contract_no ? ` số ${d.contract_no}` : ''}`,
  },
  work: {
    table: 'hrm_work_history', label: 'quá trình công tác', order: 'from_date DESC, id DESC',
    schema: {
      from_date: { type: 'date', required: true, label: 'Từ ngày' }, to_date: { type: 'date', label: 'Đến ngày' },
      unit: { type: 'string', required: true, max: 300, label: 'Cơ quan, đơn vị' }, position: { type: 'string', max: 200, label: 'Chức vụ, chức danh' },
      decision_no: { type: 'string', max: 100, label: 'Số quyết định' }, note: { type: 'string', max: 2000 },
    },
    check: (d) => { if (d.to_date && d.from_date && d.to_date < d.from_date) throw badRequest('“Đến ngày” phải sau “Từ ngày”'); },
    describe: (d) => `${d.position || ''} ${d.unit || ''}`.trim(),
  },
  salary: {
    table: 'hrm_salary_history', label: 'diễn biến lương', order: 'effective_date DESC, id DESC',
    schema: {
      effective_date: { type: 'date', required: true, label: 'Ngày hưởng' }, rank_title: { type: 'string', max: 200, label: 'Ngạch / chức danh nghề nghiệp' },
      rank_code: { type: 'string', max: 30, label: 'Mã ngạch' }, step: { type: 'int', min: 0, max: 30, label: 'Bậc' },
      coef: { type: 'number', min: 0, max: 20, label: 'Hệ số' }, seniority_pct: { type: 'number', min: 0, max: 100, label: 'Thâm niên vượt khung (%)' },
      decision_no: { type: 'string', max: 100, label: 'Số quyết định' }, note: { type: 'string', max: 2000 },
    },
    describe: (d) => `Diễn biến lương từ ngày ${d.effective_date || ''}`,
  },
  rewards: {
    table: 'hrm_rewards', label: 'khen thưởng – kỷ luật', order: 'date DESC, id DESC',
    schema: {
      kind: { type: 'enum', values: ['reward', 'discipline'], required: true, label: 'Loại' }, date: { type: 'date', required: true, label: 'Ngày quyết định' },
      decision_no: { type: 'string', max: 100, label: 'Số quyết định' }, form: { type: 'string', required: true, max: 300, label: 'Hình thức' },
      reason: { type: 'string', max: 2000, label: 'Lý do / thành tích' }, level: { type: 'string', max: 200, label: 'Cấp quyết định' },
    },
    describe: (d) => `${d.kind === 'discipline' ? 'Kỷ luật' : 'Khen thưởng'}: ${d.form || ''}`,
  },
  trainings: {
    table: 'hrm_trainings', label: 'đào tạo – bồi dưỡng', order: 'from_date DESC, id DESC',
    schema: {
      course: { type: 'string', required: true, max: 300, label: 'Tên khóa học' }, institution: { type: 'string', max: 300, label: 'Cơ sở đào tạo' },
      from_date: { type: 'date', label: 'Từ ngày' }, to_date: { type: 'date', label: 'Đến ngày' },
      certificate: { type: 'string', max: 300, label: 'Văn bằng, chứng chỉ' }, note: { type: 'string', max: 2000 },
    },
    check: (d) => { if (d.to_date && d.from_date && d.to_date < d.from_date) throw badRequest('“Đến ngày” phải sau “Từ ngày”'); },
    describe: (d) => d.course || '',
  },
};

/** Tiện ích dùng chung cho các tệp route của module. */
function helpers(ctx) {
  const svc = ctx.hrmService;
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ cán bộ tổ chức – nhân sự (quyền quản lý hồ sơ) được thực hiện'); };
  /** Thao tác có dữ liệu nhạy cảm: phải có ĐÚNG quyền hrm.manage (quản trị '*' không tự có). */
  const needSensitive = (req) => { if (!svc.hasSensitive(req.user)) throw forbidden('Thao tác có dữ liệu nhạy cảm: chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự thực hiện'); };
  const loadUser = (req, uid) => {
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    if (!svc.canViewProfile(req.user, uid)) throw forbidden('Bạn không có quyền xem hồ sơ của người này');
    return u;
  };
  const listParams = (q) => ({ page: Math.max(1, toInt(q.page) || 1), size: Math.min(500, Math.max(1, toInt(q.size) || 50)) });
  return { svc, needManage, needSensitive, loadUser, listParams, T: () => now() };
}

function buildRoutes(r, ctx) {
  const { db, audit, notify, settings } = ctx;
  const svc = ctx.hrmService;
  const H = helpers(ctx);
  const { needManage, loadUser, T } = H;

  r.param('uid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('rid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const timeoffMod = () => ctx.modules.find((m) => m.id === 'timeoff' && typeof m.balanceOf === 'function');

  // ================================================================ ÁP DỤNG THAY ĐỔI HỒ SƠ (dùng chung: HR sửa, duyệt đề xuất, nhập Excel)
  /**
   * Ghi thay đổi hồ sơ cho người uid. body: trường hồ sơ, gender/birth_date/joined_at, custom: { idTrường: giá trị }.
   * Kiểm tra trùng CCCD / mã số BHXH (kể cả người đã nghỉ) khi giá trị thay đổi. Trả về nhãn trường đã đổi và dữ liệu nhật ký (đã che trường nhạy cảm).
   */
  function applyProfile(actor, uid, body, { reveal = true, checkRequired = false } = {}) {
    body = body || {};
    const keys = svc.FIELDS.map((f) => f.key).filter((k) => body[k] !== undefined);
    const data = validate(body, svc.schemaFor(keys), { partial: true });
    const userKeys = Object.keys(svc.USER_FIELDS).filter((k) => body[k] !== undefined);
    const userSchema = Object.fromEntries(userKeys.map((k) => [k, svc.USER_FIELDS[k]]));
    const userData = validate(body, userSchema, { partial: true });
    const customMap = svc.validateCustom(body.custom, { checkRequired });
    if (data.job_position_id) {
      const jp = svc.jobPosition(data.job_position_id);
      if (!jp) throw badRequest('Vị trí việc làm không tồn tại');
      if (data.job_position === undefined) data.job_position = jp.name;
    }
    if (data.leave_reason_id && !db.get('SELECT 1 FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL', data.leave_reason_id)) throw badRequest('Lý do nghỉ việc không tồn tại');
    for (const k of ['id_number', 'social_insurance_no', 'tax_code', 'bank_account']) if (typeof data[k] === 'string') data[k] = data[k].replace(/\s+/g, '') || null;
    const before = svc.profileRow(uid);
    const userBefore = svc.userRow(uid) || {};
    const changed = Object.keys(data).filter((k) => (data[k] ?? null) !== (before[k] ?? null));
    const userChanged = Object.keys(userData).filter((k) => (userData[k] ?? null) !== (userBefore[k] ?? null));
    const dupCheck = {};
    for (const k of ['id_number', 'social_insurance_no']) if (changed.includes(k)) dupCheck[k] = data[k];
    if (Object.keys(dupCheck).length) svc.assertNoDuplicates(uid, dupCheck, { reveal });
    const oldCustom = new Map(db.all('SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?', uid).map((x) => [x.field_id, x.value]));
    const customChanged = [...customMap.entries()].filter(([fid, v]) => (oldCustom.get(fid) ?? null) !== (v ?? null)).map(([fid]) => fid);
    db.tx(() => {
      svc.ensureProfile(uid);
      if (changed.length) {
        const upd = Object.fromEntries(changed.map((k) => [k, data[k]]));
        db.run(`UPDATE hrm_profiles SET ${changed.map((k) => `${k} = :${k}`).join(', ')}, updated_by = :__by, updated_at = :__at WHERE user_id = :__uid`,
          { ...upd, __by: actor ? actor.id : null, __at: T(), __uid: uid });
      }
      if (userChanged.length) db.update('users', uid, { ...Object.fromEntries(userChanged.map((k) => [k, userData[k]])), updated_at: T() });
      if (customChanged.length) svc.saveCustom(uid, new Map(customChanged.map((fid) => [fid, customMap.get(fid)])), actor ? actor.id : null);
    });
    const labels = [...changed.map((k) => svc.fieldLabel(k)), ...userChanged.map((k) => svc.USER_FIELDS[k].label), ...customChanged.map((fid) => svc.customLabel(fid))];
    const logData = {};
    for (const k of changed) logData[k] = svc.SENSITIVE.includes(k) ? '***' : data[k];
    for (const k of userChanged) logData[k] = userData[k];
    for (const fid of customChanged) logData[`cf_${fid}`] = svc.isSensitiveCustom(fid) ? '***' : customMap.get(fid);
    return { labels, logData, changedKeys: [...changed, ...userChanged, ...customChanged.map((f) => `cf_${f}`)] };
  }
  svc.applyProfile = applyProfile;

  /**
   * Tách dữ liệu nhân viên tự gửi theo chính sách: direct (ghi ngay), approval (tạo đề xuất), denied (không được tự sửa).
   * Chỉ giữ trường có giá trị khác hiện tại.
   */
  function splitSelf(uid, body) {
    const pol = svc.policy();
    const before = svc.profileRow(uid);
    const userBefore = svc.userRow(uid) || {};
    const curCustom = new Map(db.all('SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?', uid).map((x) => [x.field_id, x.value]));
    const out = { direct: {}, approval: {}, denied: [] };
    const norm = (v) => (v === '' || v === undefined ? null : v);
    for (const [k, v] of Object.entries(body || {})) {
      if (k === 'custom') continue;
      if (!svc.FIELD_MAP[k] && !svc.USER_FIELDS[k]) continue;
      const cur = svc.FIELD_MAP[k] ? before[k] : userBefore[k];
      if (String(norm(v) ?? '') === String(norm(cur) ?? '')) continue;
      const p = pol[k] || 'none';
      if (p === 'direct') out.direct[k] = v; else if (p === 'approval') out.approval[k] = v; else out.denied.push(svc.fieldLabel(k));
    }
    for (const [fid0, v] of Object.entries((body && body.custom) || {})) {
      const fid = Number(String(fid0).replace(/^cf_/, ''));
      const f = svc.customField(fid);
      if (!f || !f.active) continue;
      const curRaw = curCustom.get(fid);
      const nv = Array.isArray(v) ? JSON.stringify(v.map(String)) : (v === true ? '1' : v === false ? '0' : v);
      if (String(norm(nv) ?? '') === String(norm(curRaw) ?? '')) continue;
      const p = pol[`cf_${fid}`] || 'approval';
      const bucket = p === 'direct' ? out.direct : p === 'approval' ? out.approval : null;
      if (!bucket) { out.denied.push(f.label); continue; }
      bucket.custom = bucket.custom || {};
      bucket.custom[fid] = v;
    }
    return out;
  }
  svc.splitSelf = splitSelf;

  /** Kiểm tra trước giá trị đề xuất (không ghi): định dạng, danh sách chọn, trùng CCCD/BHXH. */
  function precheckProfile(uid, body) {
    const keys = svc.FIELDS.map((f) => f.key).filter((k) => body[k] !== undefined);
    validate(body, svc.schemaFor(keys), { partial: true });
    const userKeys = Object.keys(svc.USER_FIELDS).filter((k) => body[k] !== undefined);
    validate(body, Object.fromEntries(userKeys.map((k) => [k, svc.USER_FIELDS[k]])), { partial: true });
    svc.validateCustom(body.custom);
    const dup = {};
    for (const k of ['id_number', 'social_insurance_no']) if (body[k]) dup[k] = body[k];
    if (Object.keys(dup).length) svc.assertNoDuplicates(uid, dup, { reveal: false });
  }
  svc.precheckProfile = precheckProfile;

  // ================================================================ DANH SÁCH
  function peopleRows(user, q) {
    const deptIds = svc.scopeDeptIds(user);
    const where = ['u.deleted_at IS NULL', `u.username <> 'admin'`]; const params = [];
    if (deptIds) {
      // Người thường: chỉ chính mình; trưởng phòng: phòng mình phụ trách (+ chính mình)
      if (deptIds.length) { where.push(`(u.department_id IN (${inList(deptIds)}) OR u.id = ?)`); params.push(...deptIds, user.id); }
      else { where.push('u.id = ?'); params.push(user.id); }
    }
    if (q.status !== 'all') where.push(`u.status = 'active'`);
    if (q.department_id) {
      const ids = [...ctx.rbac.withDescendants([toInt(q.department_id)])];
      where.push(`u.department_id IN (${inList(ids)})`); params.push(...ids);
    }
    if (q.staff_type) { where.push('p.staff_type = ?'); params.push(String(q.staff_type)); }
    if (q.job_position_id) { where.push('p.job_position_id = ?'); params.push(toInt(q.job_position_id)); }
    if (q.work_status) {
      if (q.work_status === 'working') where.push(`COALESCE(p.work_status, 'working') = 'working'`);
      else { where.push('p.work_status = ?'); params.push(String(q.work_status)); }
    }
    if (q.q) { where.push('(u.full_name LIKE ? OR u.username LIKE ? OR u.employee_code LIKE ? OR p.job_position LIKE ? OR p.rank_title LIKE ?)'); const s = `%${q.q}%`; params.push(s, s, s, s, s); }
    if (q.cf && q.cfv !== undefined && q.cfv !== '') {
      const f = svc.customField(toInt(q.cf));
      if (f && (!f.sensitive || svc.hasSensitive(user))) {
        if (f.field_type === 'multiselect' || f.field_type === 'text') { where.push('EXISTS (SELECT 1 FROM hrm_custom_values cv WHERE cv.user_id = u.id AND cv.field_id = ? AND cv.value LIKE ?)'); params.push(f.id, `%${q.cfv}%`); }
        else { where.push('EXISTS (SELECT 1 FROM hrm_custom_values cv WHERE cv.user_id = u.id AND cv.field_id = ? AND cv.value = ?)'); params.push(f.id, String(q.cfv)); }
      }
    }
    const rows = db.all(`SELECT u.id, u.username, u.full_name, u.email, u.phone, u.gender, u.birth_date, u.joined_at, u.department_id, u.title, u.job_group,
                           u.status, u.avatar_color, u.employee_code, d.name AS department_name, ps.name AS position_name, p.*, jp.name AS job_position_name, jp.code AS job_position_code
                         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions ps ON ps.id = u.position_id
                         LEFT JOIN hrm_profiles p ON p.user_id = u.id LEFT JOIN hrm_job_positions jp ON jp.id = p.job_position_id
                         WHERE ${where.join(' AND ')} ORDER BY d.sort_order, COALESCE(ps.level, 9), u.sort_order, u.full_name`, ...params);
    return rows.map((x) => {
      x.id = x.id || x.user_id;
      x.user_id = x.id;
      const c = svc.currentContract(x.id);
      x.contract_end = c ? c.end_date : null;
      x.contract_type = c ? c.contract_type : null;
      x.next_raise = svc.nextRaise(x, x).date;
      return x;
    });
  }
  svc.peopleRows = peopleRows;

  // Co quyen cap phan he cho giao dien (an/hien the Danh muc, Giay to, nut quan ly vi tri...).
  // CHI tra co quyen cua chinh nguoi goi — khong danh sach nguoi, khong du lieu ca nhan.
  // Gia tri lay dung tu cac ham quyen dang dung de chan tuyen, nen co khong bao gio rong hon
  // quyen that: `can_manage` = svc.canManage (nhu GET /api/hrm/decisions),
  // `can_review` = DUNG quyen hrm.manage cap truc tiep (svc.hasSensitive, nhu GET /api/hrm/changes).
  r.get('/meta', (req, res) => {
    res.json({ can_manage: svc.canManage(req.user), can_view_all: svc.canViewAll(req.user), can_review: svc.hasSensitive(req.user) });
  });

  r.get('/people', (req, res) => {
    // Danh sách chỉ trả trường không nhạy cảm (kể cả với HR) — trường nhạy cảm xem trong chi tiết từng hồ sơ
    res.json(peopleRows(req.user, req.query).map((x) => svc.stripSensitive(x)));
  });

  // ================================================================ CHI TIẾT HỒ SƠ
  r.get('/people/:uid', (req, res) => {
    const uid = toInt(req.params.uid);
    const u = loadUser(req, uid);
    const me = req.user;
    const sensitive = svc.canViewSensitive(me, uid);
    const manage = svc.canManage(me);
    const hrSensitive = svc.hasSensitive(me);
    const p0 = svc.profileRow(uid);
    const profile = sensitive ? p0 : svc.stripSensitive(p0);
    const list = (sub) => db.all(`SELECT * FROM ${SUBS[sub].table} WHERE user_id = ? AND deleted_at IS NULL ORDER BY ${SUBS[sub].order}`, uid);
    const contracts = list('contracts').map((c) => ({
      ...c, file_count: db.value(`SELECT COUNT(*) FROM files WHERE entity = 'hrm_contract' AND entity_id = ? AND deleted_at IS NULL`, c.id),
    }));
    const jp = svc.jobPosition(p0.job_position_id);
    const reason = p0.leave_reason_id ? db.get('SELECT name FROM hrm_leave_reasons WHERE id = ?', p0.leave_reason_id) : null;
    const isSelf = uid === me.id;
    const out = {
      user: u, profile,
      perm: {
        sensitive, manage, edit_self: isSelf, files: sensitive, hr_sensitive: hrSensitive,
        family: sensitive, documents: hrSensitive || isSelf, changes: hrSensitive || isSelf,
      },
      job_position: jp ? { id: jp.id, code: jp.code, name: jp.name, group_kind: jp.group_kind, rank_title: jp.rank_title, rank_grade: jp.rank_grade } : null,
      leave_reason: reason ? reason.name : null,
      next_raise: svc.nextRaise(p0, u), default_group: svc.defaultGroup(u),
      contracts, current_contract: svc.currentContract(uid) || null,
      work: list('work'), salary: list('salary'), rewards: list('rewards'), trainings: list('trainings'),
      custom: svc.customValues(uid, { withSensitive: sensitive }),
      counts: {
        dependents: sensitive ? db.value('SELECT COUNT(*) FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL', uid) : null,
        documents: hrSensitive || isSelf ? db.value(`SELECT COUNT(*) FROM hrm_documents WHERE user_id = ? AND deleted_at IS NULL ${hrSensitive ? '' : 'AND hidden_from_self = 0 AND type_id NOT IN (SELECT id FROM hrm_doc_types WHERE hidden_from_self = 1)'}`, uid) : null,
        decisions: db.value('SELECT COUNT(*) FROM hrm_decisions WHERE user_id = ? AND deleted_at IS NULL', uid),
        changes_pending: hrSensitive || isSelf ? db.value(`SELECT COUNT(*) FROM hrm_change_requests WHERE user_id = ? AND status = 'pending' AND deleted_at IS NULL`, uid) : null,
      },
      active_leave: db.get(`SELECT * FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL AND status IN ('scheduled','on_leave') ORDER BY start_date LIMIT 1`, uid) || null,
      policy: isSelf ? svc.policy() : null,
      leave: null,
    };
    const to = timeoffMod();
    if (to) {
      try {
        const y = Number(today().slice(0, 4));
        out.leave = { year: y, ...to.balanceOf(ctx, uid, y) };
      } catch (e) { out.leave = null; }
    }
    res.json(out);
  });

  r.put('/people/:uid', ah(async (req, res) => {
    const uid = toInt(req.params.uid);
    const u = loadUser(req, uid);
    const me = req.user;
    const manage = svc.canManage(me);
    const isSelf = uid === me.id;
    if (!manage && !isSelf) throw forbidden('Bạn chỉ được cập nhật hồ sơ của chính mình');
    const body = req.body || {};
    if (manage) {
      // Trường nhạy cảm (kể cả trường tùy chỉnh gắn cờ nhạy cảm): chỉ người có ĐÚNG quyền hrm.manage
      if (!svc.hasSensitive(me)) {
        const bad = [...svc.SENSITIVE.filter((k) => body[k] !== undefined), ...Object.keys(body.custom || {}).filter((k) => svc.isSensitiveCustom(Number(String(k).replace(/^cf_/, ''))))];
        if (bad.length) throw forbidden('Trường nhạy cảm chỉ do cán bộ được cấp quyền quản lý hồ sơ nhân sự cập nhật');
      }
      const r1 = applyProfile(me, uid, body, { reveal: true, checkRequired: body.check_required === true });
      audit.log(req, 'hrm.profile.update', 'user', uid, `Cập nhật hồ sơ nhân sự ${u.full_name}: ${r1.labels.join(', ') || 'không thay đổi'}`, r1.logData);
      if (!isSelf && r1.labels.length) {
        notify.send([uid], { type: 'hrm.update', title: 'Phòng HCTH cập nhật hồ sơ nhân sự của bạn', body: r1.labels.join(', '), link: `/hrm/${uid}`, actorId: me.id });
      }
      return res.json({ ok: true, changed: r1.labels, pending: [], request_id: null });
    }
    // Chính chủ: tách theo chính sách tự cập nhật
    const parts = splitSelf(uid, body);
    if (parts.denied.length) throw forbidden(`Bạn không được tự sửa: ${parts.denied.join(', ')}. Liên hệ Phòng HCTH.`);
    if (Object.keys(parts.approval).length) precheckProfile(uid, parts.approval);
    let changed = [];
    if (Object.keys(parts.direct).length) {
      const r1 = applyProfile(me, uid, parts.direct, { reveal: false });
      changed = r1.labels;
      if (changed.length) {
        audit.log(req, 'hrm.profile.self_update', 'user', uid, `Tự cập nhật thông tin cá nhân: ${changed.join(', ')}`, r1.logData);
        notify.send(svc.hrIds(), { type: 'hrm.self_update', title: `${me.full_name} cập nhật thông tin cá nhân trong hồ sơ`, body: changed.join(', '), link: `/hrm/${uid}`, actorId: me.id });
      }
    }
    let requestId = null; let pending = [];
    if (Object.keys(parts.approval).length) {
      const cr = svc.createChangeRequest(req, uid, { kind: 'profile', action: 'update', payload: parts.approval, note: body.request_note || null });
      requestId = cr.id; pending = cr.labels;
    }
    res.json({ ok: true, changed, pending, request_id: requestId });
  }));

  // ================================================================ THẺ CON (CRUD)
  /** Đồng bộ ngạch/bậc/hệ số/ngày hưởng bậc, % TNVK trong hồ sơ theo diễn biến lương mới nhất. */
  function syncSalary(uid, by) {
    const last = db.get(`SELECT * FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL AND COALESCE(kind, '') <> 'tnvk' ORDER BY effective_date DESC, id DESC LIMIT 1`, uid);
    const lastPct = db.get(`SELECT seniority_pct FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL AND seniority_pct IS NOT NULL ORDER BY effective_date DESC, id DESC LIMIT 1`, uid);
    if (!last && !lastPct) return;
    svc.ensureProfile(uid);
    const upd = {};
    if (last) {
      upd.step_date = last.effective_date;
      if (last.rank_title) upd.rank_title = last.rank_title;
      if (last.rank_code) upd.rank_code = last.rank_code;
      if (last.step !== null && last.step !== undefined) upd.salary_step = last.step;
      if (last.coef !== null && last.coef !== undefined) upd.salary_coef = last.coef;
    }
    if (lastPct) upd.seniority_pct = lastPct.seniority_pct;
    db.run(`UPDATE hrm_profiles SET ${Object.keys(upd).map((k) => `${k} = :${k}`).join(', ')}, updated_by = :__by, updated_at = :__at WHERE user_id = :__uid`,
      { ...upd, __by: by, __at: T(), __uid: uid });
  }
  svc.syncSalary = syncSalary;

  /** Loại hợp đồng chọn từ danh mục → điền tên loại (giữ trường chữ cũ để tương thích). */
  function fillContractType(body) {
    const b = { ...(body || {}) };
    const tid = toInt(b.contract_type_id);
    if (tid) {
      const t = svc.contractType(tid);
      if (!t) throw badRequest('Loại hợp đồng không tồn tại');
      b.contract_type = t.name;
    }
    return b;
  }

  for (const [key, def] of Object.entries(SUBS)) {
    r.get(`/people/:uid/${key}`, (req, res) => {
      const uid = toInt(req.params.uid);
      loadUser(req, uid);
      res.json(db.all(`SELECT * FROM ${def.table} WHERE user_id = ? AND deleted_at IS NULL ORDER BY ${def.order}`, uid));
    });
    r.post(`/people/:uid/${key}`, ah(async (req, res) => {
      needManage(req);
      const uid = toInt(req.params.uid);
      const u = loadUser(req, uid);
      const body = key === 'contracts' ? fillContractType(req.body) : req.body;
      const data = validate(body, def.schema);
      if (def.check) def.check(data);
      const id = db.tx(() => {
        const nid = db.insert(def.table, { ...data, user_id: uid, created_by: req.user.id, created_at: T(), updated_at: T() });
        if (key === 'salary' && req.body.apply_to_profile !== false) syncSalary(uid, req.user.id);
        return nid;
      });
      if (key === 'contracts' && Array.isArray(req.body.file_ids) && req.body.file_ids.length) ctx.files.attach(req.user, req.body.file_ids, 'hrm_contract', id);
      audit.log(req, `hrm.${key}.create`, 'user', uid, `Thêm ${def.label} cho ${u.full_name}: ${def.describe(data)}`, key === 'salary' ? null : data);
      res.json({ id });
    }));
    r.put(`/${key}/:rid`, ah(async (req, res) => {
      needManage(req);
      const row = db.get(`SELECT * FROM ${def.table} WHERE id = ? AND deleted_at IS NULL`, toInt(req.params.rid));
      if (!row) throw notFound(`Không tìm thấy ${def.label}`);
      const body = key === 'contracts' ? fillContractType(req.body) : req.body;
      const data = validate(body, def.schema, { partial: true });
      if (def.check) def.check({ ...row, ...data });
      db.tx(() => {
        db.update(def.table, row.id, { ...data, updated_at: T() });
        if (key === 'salary' && req.body.apply_to_profile !== false) syncSalary(row.user_id, req.user.id);
      });
      // Gia hạn / sửa ngày hết hạn hợp đồng → nhắc lại theo hạn mới (bản ghi nhắc theo khóa ngày hết hạn)
      audit.log(req, `hrm.${key}.update`, 'user', row.user_id, `Sửa ${def.label} của ${(svc.userRow(row.user_id) || {}).full_name}: ${def.describe({ ...row, ...data })}`, key === 'salary' ? null : data);
      res.json({ ok: true });
    }));
    r.delete(`/${key}/:rid`, ah(async (req, res) => {
      needManage(req);
      const row = db.get(`SELECT * FROM ${def.table} WHERE id = ? AND deleted_at IS NULL`, toInt(req.params.rid));
      if (!row) throw notFound(`Không tìm thấy ${def.label}`);
      db.tx(() => {
        db.update(def.table, row.id, { deleted_at: T() });
        if (key === 'salary') syncSalary(row.user_id, req.user.id);
      });
      audit.log(req, `hrm.${key}.delete`, 'user', row.user_id, `Xóa ${def.label} của ${(svc.userRow(row.user_id) || {}).full_name}: ${def.describe(row)}`);
      res.json({ ok: true });
    }));
  }

  // ================================================================ BÁO CÁO
  function reportScope(req) {
    const deptIds = svc.scopeDeptIds(req.user);
    if (deptIds && !deptIds.length) throw forbidden('Bạn không có quyền xem báo cáo nhân sự');
    if (req.query.department_id) {
      const d = toInt(req.query.department_id);
      if (deptIds && !deptIds.includes(d)) throw forbidden('Bạn không có quyền xem báo cáo phòng này');
      return [...ctx.rbac.withDescendants([d])];
    }
    return deptIds;
  }
  svc.reportScope = reportScope;

  r.get('/reports', (req, res) => {
    const deptIds = reportScope(req);
    const rows = peopleRows(req.user, {})
      .filter((x) => x.status === 'active' && (!deptIds || deptIds.includes(x.department_id)) && ['working', 'leave'].includes(x.work_status || 'working'));
    const td = today();
    const count = (fn) => {
      const m = new Map();
      for (const x of rows) { const k = fn(x) || 'Chưa cập nhật'; m.set(k, (m.get(k) || 0) + 1); }
      return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    };
    const age = (x) => {
      if (!x.birth_date) return null;
      const b = String(x.birth_date).slice(0, 10);
      let a = Number(td.slice(0, 4)) - Number(b.slice(0, 4));
      if (td.slice(5) < b.slice(5)) a--;
      return a < 30 ? 'Dưới 30 tuổi' : a < 40 ? 'Từ 30 đến 39 tuổi' : a < 50 ? 'Từ 40 đến 49 tuổi' : a < 60 ? 'Từ 50 đến 59 tuổi' : 'Từ 60 tuổi trở lên';
    };
    const AGE_ORDER = ['Dưới 30 tuổi', 'Từ 30 đến 39 tuổi', 'Từ 40 đến 49 tuổi', 'Từ 50 đến 59 tuổi', 'Từ 60 tuổi trở lên', 'Chưa cập nhật'];
    const days = Math.min(365, toInt(req.query.days) || Number(settings.get('hrm.contract_remind_days', 30)));
    const raiseDays = Math.min(365, toInt(req.query.raise_days) || Number(settings.get('hrm.raise_remind_days', 60)));
    res.json({
      total: rows.length,
      by_department: count((x) => x.department_name),
      by_position: count((x) => x.position_name),
      by_job_position: count((x) => x.job_position_name || x.job_position),
      by_gender: count((x) => x.gender),
      by_age: count(age).sort((a, b) => AGE_ORDER.indexOf(a.label) - AGE_ORDER.indexOf(b.label)),
      by_education: count((x) => x.education_level),
      by_political: count((x) => x.political_theory),
      by_staff_type: count((x) => svc.STAFF_TYPES[x.staff_type]),
      contracts_expiring: svc.expiringContracts(days, { pastDays: 30, deptIds }),
      upcoming_raises: svc.upcomingRaises(raiseDays, { deptIds }),
      days, raise_days: raiseDays,
    });
  });

  /** Xuất “Danh sách trích ngang”. Trường nhạy cảm chỉ xuất cho người có ĐÚNG quyền hrm.manage. */
  r.get('/export', (req, res) => {
    const deptIds = reportScope(req);
    const sens = svc.hasSensitive(req.user);
    const rows = peopleRows(req.user, { department_id: req.query.department_id || '', staff_type: req.query.staff_type || '', job_position_id: req.query.job_position_id || '', work_status: req.query.work_status || '', q: req.query.q || '', cf: req.query.cf, cfv: req.query.cfv })
      .filter((x) => x.status === 'active' && (!deptIds || deptIds.includes(x.department_id)));
    rows.forEach((x, i) => { x._stt = i + 1; });
    const cols = [
      { label: 'STT', key: '_stt' }, { label: 'Mã nhân sự', value: (x) => x.employee_code || x.username }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Ngày sinh', value: (x) => svc.fmtD(x.birth_date) },
      { label: 'Giới tính', key: 'gender' }, { label: 'Phòng', key: 'department_name' }, { label: 'Chức vụ / chức danh', value: (x) => x.title || x.position_name },
      { label: 'Loại nhân sự', value: (x) => svc.STAFF_TYPES[x.staff_type] || '' }, { label: 'Vị trí việc làm', value: (x) => x.job_position_name || x.job_position || '' },
      { label: 'Mã vị trí việc làm', key: 'job_position_code' }, { label: 'Tình trạng', value: (x) => svc.WORK_STATUS[x.work_status || 'working'] },
      { label: 'Chức danh nghề nghiệp / ngạch', key: 'rank_title' }, { label: 'Mã ngạch', key: 'rank_code' }, { label: 'Bậc', key: 'salary_step' },
      { label: 'Hệ số lương', key: 'salary_coef' }, { label: 'Ngày hưởng bậc', value: (x) => svc.fmtD(x.step_date) },
      { label: 'Nâng bậc dự kiến', value: (x) => svc.fmtD(x.next_raise) }, { label: 'Phụ cấp chức vụ', key: 'position_allowance' }, { label: 'Thâm niên vượt khung (%)', key: 'seniority_pct' }, { label: 'Phụ cấp khác', key: 'other_allowance' },
      { label: 'Ngày tuyển dụng', value: (x) => svc.fmtD(x.recruited_at) }, { label: 'Ngày vào làm', value: (x) => svc.fmtD(x.joined_at) },
      { label: 'Hợp đồng hiện hành', key: 'contract_type' }, { label: 'Hợp đồng đến ngày', value: (x) => svc.fmtD(x.contract_end) },
      { label: 'Trình độ chuyên môn', key: 'education_level' }, { label: 'Chuyên ngành', key: 'major' }, { label: 'Lý luận chính trị', key: 'political_theory' },
      { label: 'Quản lý nhà nước', key: 'state_mgmt' }, { label: 'Tin học', key: 'it_level' }, { label: 'Ngoại ngữ', key: 'foreign_language' },
      { label: 'Ngày vào Đảng', value: (x) => svc.fmtD(x.party_date) }, { label: 'Đoàn thể', key: 'unions' }, { label: 'Dân tộc', key: 'ethnicity' },
      { label: 'Tôn giáo', key: 'religion' }, { label: 'Quê quán', key: 'hometown' }, { label: 'Nơi thường trú', key: 'permanent_address' },
      { label: 'Chỗ ở hiện nay', key: 'current_address' }, { label: 'Điện thoại', key: 'phone', type: 'text' }, { label: 'Email', key: 'email' },
    ];
    if (sens) {
      cols.push({ label: 'Số CCCD', key: 'id_number', type: 'text' }, { label: 'Ngày cấp', value: (x) => svc.fmtD(x.id_issue_date) }, { label: 'Nơi cấp', key: 'id_issue_place' },
        { label: 'Mã số BHXH', key: 'social_insurance_no', type: 'text' }, { label: 'Mã số thuế', key: 'tax_code', type: 'text' }, { label: 'Số tài khoản', key: 'bank_account', type: 'text' }, { label: 'Ngân hàng', key: 'bank_name' });
    }
    // Trường tùy chỉnh (trường nhạy cảm chỉ xuất cho HR có quyền)
    const cfs = svc.customFields().filter((f) => sens || !f.sensitive);
    if (cfs.length) {
      const vals = db.all(`SELECT user_id, field_id, value FROM hrm_custom_values WHERE field_id IN (${inList(cfs)})`, ...cfs.map((f) => f.id));
      const vm = new Map(vals.map((v) => [`${v.user_id}:${v.field_id}`, v.value]));
      for (const f of cfs) {
        cols.push({
          label: f.label, type: f.field_type === 'number' ? undefined : 'text',
          value: (x) => {
            const raw = vm.get(`${x.id}:${f.id}`);
            if (raw === undefined || raw === null) return '';
            if (f.field_type === 'multiselect') return svc.parseJson(raw, []).join('; ');
            if (f.field_type === 'bool') return raw === '1' ? 'Có' : 'Không';
            if (f.field_type === 'date') return svc.fmtD(raw);
            return raw;
          },
        });
      }
    }
    audit.log(req, 'hrm.export', 'user', null, `Xuất danh sách trích ngang (${rows.length} người${sens ? ', gồm trường nhạy cảm' : ''})`);
    sendCsv(res, `danh-sach-trich-ngang-${today()}.csv`, cols, sens ? rows : rows.map((x) => svc.stripSensitive(x)));
  });

  // ================================================================ NHẮC VIỆC & CẤU HÌNH
  r.post('/reminders/run', ah(async (req, res) => {
    needManage(req);
    const out = svc.runReminders();
    const docs = typeof svc.runDocReminders === 'function' ? svc.runDocReminders() : { sent: 0 };
    const leaves = typeof svc.runLeaveReminders === 'function' ? svc.runLeaveReminders() : { sent: 0 };
    audit.log(req, 'hrm.reminders.run', 'settings', null, `Chạy nhắc: ${out.contracts} hợp đồng, ${out.raises} nâng lương, ${docs.sent} giấy tờ, ${leaves.sent} tạm nghỉ`);
    res.json({ ...out, documents: docs.sent, leaves: leaves.sent });
  }));

  const SETTING_KEYS = { raise_cycle_high: 36, raise_cycle_low: 24, raise_cycle_hd111: 36, contract_remind_days: 30, raise_remind_days: 60, leave_return_remind_days: 7 };
  r.get('/settings', (req, res) => {
    const out = {};
    for (const [k, def] of Object.entries(SETTING_KEYS)) out[k] = settings.get(`hrm.${k}`, def);
    out.dependent_nationality = settings.get('hrm.dependent_nationality', 'Việt Nam');
    out.change_reviewer_id = settings.get('hrm.change_reviewer_id', null);
    res.json(out);
  });
  r.put('/settings', ah(async (req, res) => {
    needManage(req);
    const sch = {};
    for (const k of Object.keys(SETTING_KEYS)) sch[k] = { type: 'int', min: 1, max: 365, label: k };
    sch.dependent_nationality = { type: 'string', max: 60, label: 'Quốc tịch mặc định của người phụ thuộc' };
    sch.change_reviewer_id = { type: 'int', min: 1, label: 'Người duyệt đề xuất cập nhật' };
    const data = validate(req.body, sch, { partial: true });
    if (data.change_reviewer_id) {
      const rv = ctx.auth.loadUser(data.change_reviewer_id);
      if (!rv || !svc.hasSensitive(rv)) throw badRequest('Người duyệt phải có quyền quản lý hồ sơ nhân sự');
    }
    for (const [k, v] of Object.entries(data)) {
      if (k === 'change_reviewer_id') { settings.set('hrm.change_reviewer_id', v || null, req.user.id); continue; }
      if (v !== null && v !== '') settings.set(`hrm.${k}`, v, req.user.id);
    }
    audit.log(req, 'hrm.settings', 'settings', null, 'Cập nhật cấu hình hồ sơ nhân sự (chu kỳ nâng bậc, thời hạn nhắc)', data);
    res.json({ ok: true });
  }));

  /**
   * Ghi hồ sơ từ module khác (VD Tuyển dụng chuyển người trúng tuyển thành nhân sự): chỉ nhận trường hồ sơ hợp lệ,
   * vị trí việc làm ghi bằng chữ được gắn liên kết nếu trùng tên/mã trong danh mục; kiểm tra trùng CCCD, mã số BHXH.
   */
  svc.upsertProfile = (uid, data, { by = null } = {}) => {
    const body = {};
    for (const [k, v] of Object.entries(data || {})) if ((svc.FIELD_MAP[k] || svc.USER_FIELDS[k]) && v !== undefined && v !== null && v !== '') body[k] = v;
    if (body.job_position && !body.job_position_id) {
      const jp = db.get('SELECT id FROM hrm_job_positions WHERE deleted_at IS NULL AND active = 1 AND (lower(name) = lower(?) OR upper(code) = upper(?))', String(body.job_position), String(body.job_position));
      if (jp) body.job_position_id = jp.id;
    }
    const r1 = applyProfile(by ? { id: by } : null, uid, body, { reveal: true });
    audit.log({ user: by ? { id: by } : null }, 'hrm.profile.upsert', 'user', uid, `Lập/cập nhật hồ sơ nhân sự từ module khác: ${r1.labels.join(', ') || 'không thay đổi'}`, r1.logData);
    return r1;
  };

  // ================================================================ NHẬP HỒ SƠ TỪ EXCEL (kiểm tra trùng CCCD, mã số BHXH kể cả người đã nghỉ)
  const { readXlsx, excelSerialToYmd, buildXlsx } = require('../../lib/xlsx');
  const normHead = (s) => require('../../core/http').unaccent(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();
  const ID_HEADS = new Set(['ma nhan su', 'ma nv', 'ma nhan vien', 'ten dang nhap', 'username', 'employee code']);
  function importColumns() {
    const map = new Map();
    for (const f of svc.FIELDS) { map.set(normHead(f.label), { key: f.key }); map.set(normHead(f.key), { key: f.key }); }
    for (const [k, f] of Object.entries(svc.USER_FIELDS)) { map.set(normHead(f.label), { key: k }); map.set(normHead(k), { key: k }); }
    map.set(normHead('Mã vị trí việc làm'), { key: '__jp_code' });
    for (const f of svc.customFields()) map.set(normHead(f.label), { custom: f.id });
    return map;
  }
  const cellDate = (v) => {
    if (v === '' || v === null || v === undefined) return v;
    if (typeof v === 'number' || /^\d{4,6}(\.\d+)?$/.test(String(v))) return excelSerialToYmd(v);
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(v).trim());
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return String(v).trim();
  };
  r.get('/import/template', (req, res) => {
    H.needSensitive(req);
    const cols = [{ label: 'Mã nhân sự' }, ...Object.values(svc.USER_FIELDS).map((f) => ({ label: f.label })), ...svc.FIELDS.filter((f) => !['job_position_id', 'leave_reason_id'].includes(f.key)).map((f) => ({ label: f.label })), { label: 'Mã vị trí việc làm' }, ...svc.customFields().map((f) => ({ label: f.label }))];
    const buf = buildXlsx([{ name: 'Hồ sơ nhân sự', columns: cols.map((c) => ({ ...c, type: 'text' })), rows: [] }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('mau-nhap-ho-so-nhan-su.xlsx')}`);
    res.send(buf);
  });
  r.post('/import', ah(async (req, res) => {
    H.needSensitive(req);
    const d = validate(req.body, { file_id: { type: 'int', required: true, min: 1, label: 'Tệp Excel' }, dry_run: { type: 'bool' } });
    const f = db.get('SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND deleted_at IS NULL', d.file_id, req.user.id);
    if (!f) throw notFound('Không tìm thấy tệp đã tải lên');
    let sheets;
    try { sheets = readXlsx(require('fs').readFileSync(ctx.files.absPath(f))); } catch (e) { throw badRequest('Tệp không phải Excel .xlsx hợp lệ'); }
    const rows = (sheets[0] && sheets[0].rows) || [];
    if (rows.length < 2) throw badRequest('Tệp cần có dòng tiêu đề và ít nhất một dòng dữ liệu');
    if (rows.length > 2001) throw badRequest('Tối đa 2.000 dòng mỗi lần nhập');
    const cmap = importColumns();
    const head = rows[0].map((h) => normHead(h));
    const idCol = head.findIndex((h) => ID_HEADS.has(h));
    if (idCol < 0) throw badRequest('Thiếu cột “Mã nhân sự” (mã nhân viên hoặc tên đăng nhập)');
    const cols = head.map((h, i) => (i === idCol ? null : cmap.get(h) || null));
    const unknownCols = rows[0].filter((h, i) => i !== idCol && h && !cols[i]);
    const users = db.all('SELECT id, username, employee_code, full_name FROM users WHERE deleted_at IS NULL');
    const byCode = new Map();
    for (const u of users) { byCode.set(String(u.username).toUpperCase(), u); if (u.employee_code) byCode.set(String(u.employee_code).toUpperCase(), u); }
    const seen = { id_number: new Map(), social_insurance_no: new Map() };
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row.some((c) => String(c ?? '').trim())) continue;
      const code = String(row[idCol] ?? '').trim();
      const u = byCode.get(code.toUpperCase());
      const item = { row: i + 1, code, user_id: u ? u.id : null, full_name: u ? u.full_name : null, errors: [], fields: 0 };
      if (!u) { item.errors.push(`Không tìm thấy nhân sự mã ${code || '(trống)'}`); out.push(item); continue; }
      const body = {}; const custom = {};
      cols.forEach((c, j) => {
        if (!c) return;
        let v = row[j];
        if (v === undefined || v === null || String(v).trim() === '') return;
        if (c.custom) { custom[c.custom] = String(v).trim(); return; }
        if (c.key === '__jp_code') { const jp = db.get('SELECT id FROM hrm_job_positions WHERE upper(code) = upper(?) AND deleted_at IS NULL', String(v).trim()); if (jp) body.job_position_id = jp.id; else item.errors.push(`Mã vị trí việc làm ${v} không có trong danh mục`); return; }
        const fd = svc.FIELD_MAP[c.key] || svc.USER_FIELDS[c.key];
        if (fd.type === 'date') v = cellDate(v);
        else if (fd.type === 'enum' && c.key === 'staff_type') { const k = Object.entries(svc.STAFF_TYPES).find(([key, lbl]) => key === v || lbl === String(v).trim()); v = k ? k[0] : v; }
        else if (fd.type === 'enum' && c.key === 'work_status') { const k = Object.entries(svc.WORK_STATUS).find(([key, lbl]) => key === v || lbl === String(v).trim()); v = k ? k[0] : v; }
        else if (fd.type === 'enum' && c.key === 'grade_group') { const k = Object.keys(svc.GRADE_GROUPS).find((key) => key === v); v = k || v; }
        else if (typeof v === 'string') v = v.trim();
        body[c.key] = ['id_number', 'social_insurance_no', 'tax_code', 'bank_account'].includes(c.key) ? String(v).replace(/\s+/g, '') : v;
      });
      if (Object.keys(custom).length) body.custom = custom;
      item.fields = Object.keys(body).length + Object.keys(custom).length - (body.custom ? 1 : 0);
      // Trùng trong tệp và trùng với hồ sơ khác (kể cả người đã nghỉ)
      for (const k of ['id_number', 'social_insurance_no']) {
        if (!body[k]) continue;
        const n = svc.normNo(body[k]);
        if (seen[k].has(n) && seen[k].get(n) !== u.id) item.errors.push(`${k === 'id_number' ? 'Số CCCD' : 'Mã số BHXH'} trùng với dòng khác trong tệp`);
        seen[k].set(n, u.id);
      }
      for (const dp of svc.findDuplicates(u.id, { id_number: body.id_number, social_insurance_no: body.social_insurance_no })) {
        item.errors.push(`${dp.label} đã có trong hồ sơ của ${dp.full_name}${dp.left ? ' (đã nghỉ việc hoặc tài khoản đã khóa)' : ''}`);
      }
      if (!item.errors.length) {
        try { precheckProfile(u.id, { ...body, id_number: undefined, social_insurance_no: undefined }); } catch (e) { item.errors.push(e.message); }
      }
      item.body = body;
      out.push(item);
    }
    const okRows = out.filter((x) => !x.errors.length && x.fields);
    let applied = 0;
    if (!d.dry_run) {
      for (const it of okRows) {
        try { applyProfile(req.user, it.user_id, it.body, { reveal: true }); applied++; it.applied = true; } catch (e) { it.errors.push(e.message); }
      }
      audit.log(req, 'hrm.import', 'user', null, `Nhập hồ sơ nhân sự từ Excel: ${applied}/${out.length} dòng`);
    }
    res.json({ rows: out.map(({ body, ...x }) => x), total: out.length, valid: okRows.length, applied, unknown_columns: unknownCols });
  }));

  // ================================================================ NGHIỆP VỤ MỞ RỘNG (đợt 3)
  for (const m of ['./positions', './customfields', './documents', './dependents', './changes', './decisions', './templates', './catalogs', './movement']) {
    require(m).routes(r, ctx, H);
  }
}

module.exports = { buildRoutes, SUBS, helpers };
