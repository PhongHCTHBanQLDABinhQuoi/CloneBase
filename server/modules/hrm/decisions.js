'use strict';
/**
 * QUYẾT ĐỊNH NHÂN SỰ CÓ HIỆU LỰC và TẠM NGHỈ:
 *  - Quyết định: tuyển dụng, bổ nhiệm, điều động, nâng lương thường xuyên / trước hạn, phụ cấp thâm niên vượt khung, khen thưởng,
 *    kỷ luật, thôi việc, nghỉ hưu, tạm hoãn / nghỉ không lương, thai sản; số QĐ, ngày ký, ngày hiệu lực, nội dung thay đổi có cấu trúc.
 *  - Tác vụ 07:00 hằng ngày: áp dụng quyết định đến ngày hiệu lực → cập nhật hồ sơ, ghi quá trình công tác, diễn biến lương,
 *    khen thưởng – kỷ luật, tình trạng làm việc; tạo kỳ tạm nghỉ. Danh sách chờ hiệu lực.
 *  - Tạm nghỉ (thai sản, ốm dài ngày, không lương, tạm hoãn): ngày bắt đầu, ngày dự kiến trở lại, tự chuyển trạng thái; quay lại làm việc.
 * Thông báo, nhật ký, sự kiện KHÔNG kèm hệ số lương.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { inList } = require('./service');

const KINDS = {
  tuyen_dung: { label: 'Tuyển dụng, tiếp nhận', fields: ['department_id', 'title', 'position_id', 'job_position_id', 'staff_type', 'rank_title', 'rank_code', 'salary_step', 'salary_coef'], work: true, salary: true, hire: true },
  bo_nhiem: { label: 'Bổ nhiệm', fields: ['department_id', 'title', 'position_id', 'job_position_id', 'position_allowance'], work: true },
  dieu_dong: { label: 'Điều động, luân chuyển', fields: ['department_id', 'title', 'position_id', 'job_position_id'], work: true },
  nang_luong: { label: 'Nâng bậc lương thường xuyên', fields: ['rank_title', 'rank_code', 'salary_step', 'salary_coef'], salary: true },
  nang_luong_truoc_han: { label: 'Nâng bậc lương trước thời hạn', fields: ['rank_title', 'rank_code', 'salary_step', 'salary_coef'], salary: true },
  tnvk: { label: 'Phụ cấp thâm niên vượt khung', fields: ['seniority_pct'], salary: 'tnvk' },
  khen_thuong: { label: 'Khen thưởng', fields: ['reward_form', 'reward_level', 'reward_reason'], reward: 'reward' },
  ky_luat: { label: 'Kỷ luật', fields: ['reward_form', 'reward_level', 'reward_reason', 'raise_delay_months'], reward: 'discipline' },
  thoi_viec: { label: 'Thôi việc', fields: ['leave_reason_id'], terminate: 'resigned' },
  nghi_huu: { label: 'Nghỉ hưu', fields: ['leave_reason_id'], terminate: 'retired' },
  tam_hoan: { label: 'Tạm hoãn, nghỉ không lương', fields: ['leave_kind'], leave: true },
  thai_san: { label: 'Nghỉ thai sản', fields: [], leave: 'thai_san' },
};
const DEC_STATUS = { pending: 'Chờ hiệu lực', applied: 'Đã áp dụng', cancelled: 'Đã hủy' };
const LEAVE_KINDS = { thai_san: 'Nghỉ thai sản', om_dai: 'Nghỉ ốm dài ngày', khong_luong: 'Nghỉ không lương', tam_hoan: 'Tạm hoãn hợp đồng', khac: 'Tạm nghỉ khác' };
const LEAVE_STATUS = { scheduled: 'Sắp nghỉ', on_leave: 'Đang nghỉ', returned: 'Đã trở lại làm việc', cancelled: 'Đã hủy' };

const CHANGE_SCHEMA = {
  department_id: { type: 'int', min: 1, label: 'Phòng' }, title: { type: 'string', max: 200, label: 'Chức vụ' },
  position_id: { type: 'int', min: 1, label: 'Chức danh' }, job_position_id: { type: 'int', min: 1, label: 'Vị trí việc làm' },
  staff_type: { type: 'enum', values: ['vien_chuc', 'hdld', 'hd111'], label: 'Loại nhân sự' },
  rank_title: { type: 'string', max: 200, label: 'Chức danh nghề nghiệp / ngạch' }, rank_code: { type: 'string', max: 30, label: 'Mã ngạch' },
  salary_step: { type: 'int', min: 0, max: 30, label: 'Bậc' }, salary_coef: { type: 'number', min: 0, max: 20, label: 'Hệ số lương' },
  position_allowance: { type: 'number', min: 0, max: 5, label: 'Phụ cấp chức vụ' }, seniority_pct: { type: 'number', min: 0, max: 100, label: '% thâm niên vượt khung' },
  reward_form: { type: 'string', max: 300, label: 'Hình thức' }, reward_level: { type: 'string', max: 200, label: 'Cấp quyết định' },
  reward_reason: { type: 'string', max: 2000, label: 'Thành tích / lý do' }, raise_delay_months: { type: 'int', min: 0, max: 60, label: 'Kéo dài thời hạn nâng lương (tháng)' },
  leave_reason_id: { type: 'int', min: 1, label: 'Lý do nghỉ việc' }, leave_kind: { type: 'enum', values: Object.keys(LEAVE_KINDS), label: 'Hình thức tạm nghỉ' },
};
const DEC_SCHEMA = {
  user_id: { type: 'int', required: true, min: 1, label: 'Nhân sự' },
  kind: { type: 'enum', values: Object.keys(KINDS), required: true, label: 'Loại quyết định' },
  decision_no: { type: 'string', max: 100, label: 'Số quyết định' },
  signed_date: { type: 'date', label: 'Ngày ký' },
  effective_date: { type: 'date', required: true, label: 'Ngày hiệu lực' },
  end_date: { type: 'date', label: 'Đến ngày' },
  signer: { type: 'string', max: 200, label: 'Người ký' },
  content: { type: 'string', max: 5000, label: 'Nội dung' },
  changes: { type: 'json', label: 'Nội dung thay đổi' },
};

function extend(ctx, svc) {
  const { db, notify } = ctx;
  const T = () => now();

  /** Chuẩn hóa nội dung thay đổi theo loại quyết định (chỉ giữ trường của loại đó) và kiểm tra hợp lệ. */
  function normalize(d) {
    const k = KINDS[d.kind];
    const raw = d.changes && typeof d.changes === 'object' ? d.changes : {};
    const pick = {};
    for (const f of k.fields) if (raw[f] !== undefined && raw[f] !== '' && raw[f] !== null) pick[f] = raw[f];
    const ch = validate(pick, Object.fromEntries(k.fields.map((f) => [f, CHANGE_SCHEMA[f]])), { partial: true });
    if (ch.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', ch.department_id)) throw badRequest('Phòng không tồn tại');
    if (ch.position_id && !db.get('SELECT 1 FROM positions WHERE id = ? AND deleted_at IS NULL', ch.position_id)) throw badRequest('Chức danh không tồn tại');
    if (ch.job_position_id) { const jp = svc.jobPosition(ch.job_position_id); if (!jp || !jp.active) throw badRequest('Vị trí việc làm không tồn tại hoặc đã vô hiệu hóa'); }
    if (ch.leave_reason_id && !db.get('SELECT 1 FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL', ch.leave_reason_id)) throw badRequest('Lý do nghỉ việc không tồn tại');
    if (k.salary === true && ch.salary_coef === undefined && ch.salary_step === undefined && !ch.rank_title && d.kind !== 'tuyen_dung') throw badRequest('Cần nhập bậc hoặc hệ số lương mới');
    if (k.salary === 'tnvk' && ch.seniority_pct === undefined) throw badRequest('Cần nhập % phụ cấp thâm niên vượt khung');
    if (k.reward && !ch.reward_form) throw badRequest('Cần nhập hình thức khen thưởng / kỷ luật');
    if ((d.kind === 'bo_nhiem' || d.kind === 'dieu_dong') && !Object.keys(ch).length) throw badRequest('Cần nhập ít nhất một nội dung thay đổi (phòng, chức vụ, chức danh, vị trí việc làm)');
    if (k.leave && !d.end_date) throw badRequest('Cần nhập ngày dự kiến trở lại làm việc (“Đến ngày”)');
    if (d.end_date && d.end_date < d.effective_date) throw badRequest('“Đến ngày” phải sau ngày hiệu lực');
    if (d.signed_date && d.signed_date > d.effective_date && !k.reward) {
      // Cho phép, nhưng ngày ký sau ngày hiệu lực thường là sai sót nhập liệu
    }
    return ch;
  }

  /** Áp dụng một quyết định vào hồ sơ (trong giao dịch). actor có thể null (tác vụ tự động). */
  function applyDecision(dec, actor) {
    const k = KINDS[dec.kind];
    const ch = svc.parseJson(dec.changes, {});
    const uid = dec.user_id; const eff = dec.effective_date;
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự của quyết định');
    const log = [];
    db.tx(() => {
      svc.ensureProfile(uid);
      const cur = svc.profileRow(uid);
      const profUpd = {}; const userUpd = {};
      if (ch.department_id) userUpd.department_id = ch.department_id;
      if (ch.title) userUpd.title = ch.title;
      if (ch.position_id) userUpd.position_id = ch.position_id;
      if (ch.job_position_id) { const jp = svc.jobPosition(ch.job_position_id); profUpd.job_position_id = ch.job_position_id; profUpd.job_position = jp ? jp.name : cur.job_position; }
      if (ch.staff_type) profUpd.staff_type = ch.staff_type;
      if (ch.position_allowance !== undefined) profUpd.position_allowance = ch.position_allowance;
      if (k.hire) {
        if (!cur.recruited_at) profUpd.recruited_at = eff;
        if (!u.joined_at) userUpd.joined_at = eff;
        if (cur.work_status && cur.work_status !== 'working') { profUpd.work_status = 'working'; profUpd.left_at = null; profUpd.leave_reason_id = null; }
      }
      if (k.work || k.terminate) {
        const closeTo = k.terminate ? eff : svc.addDays(eff, -1);
        const c = db.run(`UPDATE hrm_work_history SET to_date = ?, updated_at = ? WHERE user_id = ? AND to_date IS NULL AND deleted_at IS NULL AND from_date <= ?`, closeTo, T(), uid, closeTo);
        if (c.changes) log.push('kết thúc quá trình công tác trước đó');
      }
      if (k.work) {
        const deptId = ch.department_id || u.department_id;
        const dept = deptId ? db.get('SELECT name FROM departments WHERE id = ?', deptId) : null;
        const org = ctx.settings.get('org.short_name', '') || ctx.settings.get('org.name', '');
        const posName = ch.title || (ch.position_id ? (db.get('SELECT name FROM positions WHERE id = ?', ch.position_id) || {}).name : null) || u.title || u.position_name || '';
        const jpName = ch.job_position_id ? (svc.jobPosition(ch.job_position_id) || {}).name : null;
        db.insert('hrm_work_history', {
          user_id: uid, from_date: eff, to_date: null, unit: [dept ? dept.name : null, org].filter(Boolean).join(', ') || 'Cơ quan', position: [posName, jpName && jpName !== posName ? `vị trí ${jpName}` : null].filter(Boolean).join(', ') || null,
          decision_no: dec.decision_no || null, note: `${k.label} theo quyết định`, decision_id: dec.id, created_by: actor ? actor.id : null, created_at: T(), updated_at: T(),
        });
        log.push('ghi quá trình công tác');
      }
      if (k.salary === true && (ch.salary_coef !== undefined || ch.salary_step !== undefined || ch.rank_title)) {
        db.insert('hrm_salary_history', {
          user_id: uid, effective_date: eff, rank_title: ch.rank_title || cur.rank_title || null, rank_code: ch.rank_code || cur.rank_code || null,
          step: ch.salary_step !== undefined ? ch.salary_step : cur.salary_step, coef: ch.salary_coef !== undefined ? ch.salary_coef : cur.salary_coef,
          decision_no: dec.decision_no || null, note: k.label, kind: dec.kind, decision_id: dec.id, created_by: actor ? actor.id : null, created_at: T(), updated_at: T(),
        });
        log.push('ghi diễn biến lương');
      }
      if (k.salary === 'tnvk') {
        db.insert('hrm_salary_history', {
          user_id: uid, effective_date: eff, rank_title: cur.rank_title || null, rank_code: cur.rank_code || null, step: cur.salary_step, coef: cur.salary_coef,
          seniority_pct: ch.seniority_pct, decision_no: dec.decision_no || null, note: `${k.label} ${ch.seniority_pct}%`, kind: 'tnvk', decision_id: dec.id,
          created_by: actor ? actor.id : null, created_at: T(), updated_at: T(),
        });
        log.push('ghi diễn biến lương (thâm niên vượt khung)');
      }
      if (k.reward) {
        db.insert('hrm_rewards', {
          user_id: uid, kind: k.reward, date: dec.signed_date || eff, decision_no: dec.decision_no || null, form: ch.reward_form, reason: ch.reward_reason || dec.content || null,
          level: ch.reward_level || dec.signer || null, decision_id: dec.id, created_by: actor ? actor.id : null, created_at: T(), updated_at: T(),
        });
        if (k.reward === 'discipline' && ch.raise_delay_months) profUpd.raise_delay_months = (Number(cur.raise_delay_months) || 0) + ch.raise_delay_months;
        log.push(k.reward === 'reward' ? 'ghi khen thưởng' : 'ghi kỷ luật');
      }
      if (k.terminate) {
        profUpd.work_status = k.terminate; profUpd.left_at = eff;
        profUpd.leave_reason_id = ch.leave_reason_id || (db.get('SELECT id FROM hrm_leave_reasons WHERE code = ? AND deleted_at IS NULL', k.terminate === 'retired' ? 'NGHIHUU' : 'NGUYENVONG') || {}).id || null;
        log.push(k.terminate === 'retired' ? 'chuyển tình trạng: nghỉ hưu' : 'chuyển tình trạng: thôi việc');
      }
      if (k.leave) {
        const kind = k.leave === true ? (ch.leave_kind || 'khong_luong') : k.leave;
        const onLeave = eff <= today();
        db.insert('hrm_leaves', {
          user_id: uid, kind, start_date: eff, expected_end: dec.end_date || null, status: onLeave ? 'on_leave' : 'scheduled', decision_id: dec.id,
          note: dec.content || null, created_by: actor ? actor.id : null, created_at: T(), updated_at: T(),
        });
        if (onLeave) profUpd.work_status = 'leave';
        log.push(`tạo kỳ ${LEAVE_KINDS[kind].toLowerCase()}`);
      }
      if (Object.keys(profUpd).length) db.run(`UPDATE hrm_profiles SET ${Object.keys(profUpd).map((x) => `${x} = :${x}`).join(', ')}, updated_by = :__by, updated_at = :__at WHERE user_id = :__uid`, { ...profUpd, __by: actor ? actor.id : null, __at: T(), __uid: uid });
      if (Object.keys(userUpd).length) { db.update('users', uid, { ...userUpd, updated_at: T() }); log.push('cập nhật phòng, chức vụ, chức danh'); }
      if (k.salary) svc.syncSalary(uid, actor ? actor.id : null);
      if (Object.keys(profUpd).length) log.push('cập nhật hồ sơ');
      db.update('hrm_decisions', dec.id, { status: 'applied', applied_at: T(), applied_by: actor ? actor.id : null, apply_log: [...new Set(log)].join('; '), updated_at: T() });
    });
    notify.send([uid], {
      type: 'hrm.decision', title: `Quyết định ${k.label.toLowerCase()} có hiệu lực từ ${svc.fmtD(eff)}`,
      body: `${dec.decision_no ? `Số ${dec.decision_no}. ` : ''}Hồ sơ nhân sự của bạn đã được cập nhật theo quyết định.`, link: `/hrm/${uid}?tab=decisions`, entity: 'hrm_decision', entityId: dec.id, actorId: actor ? actor.id : null,
    });
    ctx.events.emit('hrm.decision.applied', { id: dec.id, type: 'hrm.decision', title: k.label, kind: dec.kind, user_id: uid, effective_date: eff, actor_id: actor ? actor.id : null });
    return [...new Set(log)];
  }

  /** Áp dụng các quyết định đến ngày hiệu lực; cập nhật trạng thái tạm nghỉ. Gọi bởi tác vụ 07:00. */
  function runDecisionJob() {
    const td = today();
    const due = db.all(`SELECT * FROM hrm_decisions WHERE status = 'pending' AND deleted_at IS NULL AND effective_date <= ? ORDER BY effective_date, id`, td);
    let applied = 0; const errors = [];
    for (const d of due) {
      try { applyDecision(d, null); applied++; } catch (e) { errors.push({ id: d.id, error: e.message }); console.error('[hrm] Áp dụng quyết định', d.id, e.message); }
    }
    const lv = refreshLeaves();
    if (applied) {
      notify.send(svc.hrIds(), { type: 'hrm.decision', title: `Đã tự cập nhật hồ sơ theo ${applied} quyết định nhân sự có hiệu lực`, link: '/hrm/decisions?status=applied' });
    }
    return { applied, errors, leaves_started: lv.started };
  }

  /** Kỳ tạm nghỉ đến ngày bắt đầu → Đang nghỉ (tình trạng hồ sơ: đang tạm nghỉ). */
  function refreshLeaves() {
    const td = today();
    const rows = db.all(`SELECT * FROM hrm_leaves WHERE status = 'scheduled' AND deleted_at IS NULL AND start_date <= ?`, td);
    for (const l of rows) {
      db.tx(() => {
        db.update('hrm_leaves', l.id, { status: 'on_leave', updated_at: T() });
        svc.ensureProfile(l.user_id);
        db.run(`UPDATE hrm_profiles SET work_status = 'leave', updated_at = ? WHERE user_id = ? AND COALESCE(work_status, 'working') = 'working'`, T(), l.user_id);
      });
    }
    return { started: rows.length };
  }

  /** Trở lại làm việc: kết thúc kỳ tạm nghỉ, tình trạng hồ sơ về “Đang làm việc” nếu không còn kỳ nghỉ khác. */
  function returnFromLeave(leave, date, note, actor) {
    db.tx(() => {
      db.update('hrm_leaves', leave.id, { status: 'returned', actual_end: date, return_note: note || null, updated_at: T() });
      const other = db.get(`SELECT 1 FROM hrm_leaves WHERE user_id = ? AND id <> ? AND status = 'on_leave' AND deleted_at IS NULL`, leave.user_id, leave.id);
      if (!other) db.run(`UPDATE hrm_profiles SET work_status = 'working', updated_by = ?, updated_at = ? WHERE user_id = ? AND work_status = 'leave'`, actor ? actor.id : null, T(), leave.user_id);
    });
  }

  /** Nhắc HR, quản lý trực tiếp trước ngày dự kiến trở lại (hrm.leave_return_remind_days, mặc định 7 ngày). */
  function runLeaveReminders() {
    const days = Number(ctx.settings.get('hrm.leave_return_remind_days', 7)) || 7;
    const td = today();
    const rows = db.all(`SELECT l.*, u.full_name FROM hrm_leaves l JOIN users u ON u.id = l.user_id WHERE l.status = 'on_leave' AND l.deleted_at IS NULL
                         AND l.expected_end IS NOT NULL AND l.expected_end >= ? AND l.expected_end <= ?`, td, svc.addDays(td, days));
    let sent = 0;
    for (const l of rows) {
      const ins = db.run('INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?)', 'leave_return', l.id, l.expected_end, l.user_id, T());
      if (!ins.changes) continue;
      const mgr = ctx.rbac.directManagerOf(l.user_id);
      notify.send([...svc.hrIds(), mgr].filter((x) => x && x !== l.user_id), {
        type: 'hrm.leave_return', title: `Sắp hết thời gian tạm nghỉ: ${l.full_name}`,
        body: `${LEAVE_KINDS[l.kind] || 'Tạm nghỉ'} dự kiến kết thúc ngày ${svc.fmtD(l.expected_end)}. Chuẩn bị bố trí công việc khi trở lại.`, link: `/hrm/leaves`,
      });
      sent++;
    }
    return { sent };
  }

  const getDecision = (id) => (id ? db.get('SELECT * FROM hrm_decisions WHERE id = ? AND deleted_at IS NULL', id) : null);
  Object.assign(svc, { DECISION_KINDS: KINDS, LEAVE_KINDS, normalizeDecision: normalize, applyDecision, runDecisionJob, refreshLeaves, returnFromLeave, runLeaveReminders, getDecision });
}

function routes(r, ctx, H) {
  const { db, audit, notify } = ctx;
  const { svc, needManage, T } = H;

  const canSee = (req, uid) => svc.canViewProfile(req.user, uid);
  const present = (d) => {
    const ch = svc.parseJson(d.changes, {});
    const k = KINDS[d.kind] || { label: d.kind };
    const names = {};
    if (ch.department_id) names.department = (db.get('SELECT name FROM departments WHERE id = ?', ch.department_id) || {}).name;
    if (ch.position_id) names.position = (db.get('SELECT name FROM positions WHERE id = ?', ch.position_id) || {}).name;
    if (ch.job_position_id) names.job_position = (svc.jobPosition(ch.job_position_id) || {}).name;
    if (ch.leave_reason_id) names.leave_reason = (db.get('SELECT name FROM hrm_leave_reasons WHERE id = ?', ch.leave_reason_id) || {}).name;
    return { ...d, changes: ch, names, kind_label: k.label, status_label: DEC_STATUS[d.status], due: d.status === 'pending' && d.effective_date <= today() };
  };
  const META = () => ({
    kinds: Object.fromEntries(Object.entries(KINDS).map(([key, k]) => [key, { label: k.label, fields: k.fields, needs_end: !!k.leave }])),
    status: DEC_STATUS, leave_kinds: LEAVE_KINDS, leave_status: LEAVE_STATUS,
  });

  r.get('/decisions/meta', (req, res) => res.json(META()));

  function listWhere(req) {
    const where = ['x.deleted_at IS NULL', 'u.deleted_at IS NULL']; const params = [];
    const deptIds = svc.scopeDeptIds(req.user);
    if (deptIds) {
      if (deptIds.length) { where.push(`(u.department_id IN (${inList(deptIds)}) OR x.user_id = ?)`); params.push(...deptIds, req.user.id); }
      else { where.push('x.user_id = ?'); params.push(req.user.id); }
    }
    return { where, params };
  }

  r.get('/decisions', (req, res) => {
    const { where, params } = listWhere(req);
    const q = req.query;
    if (DEC_STATUS[q.status]) { where.push('x.status = ?'); params.push(q.status); }
    if (KINDS[q.kind]) { where.push('x.kind = ?'); params.push(q.kind); }
    if (toInt(q.user_id)) { where.push('x.user_id = ?'); params.push(toInt(q.user_id)); }
    if (q.from) { where.push('x.effective_date >= ?'); params.push(String(q.from).slice(0, 10)); }
    if (q.to) { where.push('x.effective_date <= ?'); params.push(String(q.to).slice(0, 10)); }
    if (q.q) { where.push('(u.full_name LIKE ? OR x.decision_no LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`SELECT x.*, u.full_name AS user_name, d.name AS department_name FROM hrm_decisions x JOIN users u ON u.id = x.user_id
                         LEFT JOIN departments d ON d.id = u.department_id WHERE ${where.join(' AND ')}
                         ORDER BY CASE x.status WHEN 'pending' THEN 0 ELSE 1 END, CASE x.status WHEN 'pending' THEN x.effective_date END, x.effective_date DESC, x.id DESC LIMIT 1000`, ...params).map(present);
    if (q.format === 'xlsx' || q.format === 'csv') {
      return sendCsv(res, `quyet-dinh-nhan-su-${today()}.csv`, [
        { label: 'Nhân sự', key: 'user_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Loại quyết định', key: 'kind_label' }, { label: 'Số quyết định', key: 'decision_no', type: 'text' },
        { label: 'Ngày ký', key: 'signed_date', type: 'date' }, { label: 'Ngày hiệu lực', key: 'effective_date', type: 'date' }, { label: 'Đến ngày', key: 'end_date', type: 'date' },
        { label: 'Người ký', key: 'signer' }, { label: 'Trạng thái', key: 'status_label' }, { label: 'Kết quả áp dụng', key: 'apply_log' }, { label: 'Nội dung', key: 'content' },
      ], rows);
    }
    const counts = Object.fromEntries(Object.keys(DEC_STATUS).map((s) => [s, 0]));
    const { where: w2, params: p2 } = listWhere(req);
    for (const c of db.all(`SELECT x.status, COUNT(*) AS n FROM hrm_decisions x JOIN users u ON u.id = x.user_id WHERE ${w2.join(' AND ')} GROUP BY x.status`, ...p2)) counts[c.status] = c.n;
    res.json({ rows, counts, can_manage: svc.canManage(req.user), ...META() });
  });

  r.get('/people/:uid/decisions', (req, res) => {
    const uid = toInt(req.params.uid);
    H.loadUser(req, uid);
    res.json(db.all('SELECT * FROM hrm_decisions WHERE user_id = ? AND deleted_at IS NULL ORDER BY effective_date DESC, id DESC', uid).map(present));
  });

  r.get('/decisions/:rid', (req, res) => {
    const d = svc.getDecision(toInt(req.params.rid));
    if (!d || !canSee(req, d.user_id)) throw notFound('Không tìm thấy quyết định');
    // Chỉ trả tập trường tối thiểu của nhân sự (không điện thoại, thư, ngày sinh, tên đăng nhập, quản lý trực tiếp).
    const u = svc.userRow(d.user_id);
    const user = u ? { id: u.id, full_name: u.full_name, department_id: u.department_id, department_name: u.department_name, title: u.title } : undefined;
    res.json({ ...present(d), user, files: ctx.files.listFor('hrm_decision', d.id), can_manage: svc.canManage(req.user) });
  });

  r.post('/decisions', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, DEC_SCHEMA);
    const u = svc.userRow(d.user_id);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const ch = svc.normalizeDecision(d);
    const id = db.insert('hrm_decisions', {
      user_id: d.user_id, kind: d.kind, decision_no: d.decision_no || null, signed_date: d.signed_date || null, effective_date: d.effective_date, end_date: d.end_date || null,
      signer: d.signer || null, content: d.content || null, changes: JSON.stringify(ch), status: 'pending', created_by: req.user.id, created_at: T(), updated_at: T(),
    });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) svc.attachOwn(req.user, req.body.file_ids, 'hrm_decision', id);
    audit.log(req, 'hrm.decision.create', 'hrm_decision', id, `Lập quyết định ${KINDS[d.kind].label.toLowerCase()} cho ${u.full_name}${d.decision_no ? ` (số ${d.decision_no})` : ''}, hiệu lực ${svc.fmtD(d.effective_date)}`);
    let applied = null;
    if (d.effective_date <= today() && req.body.apply_now !== false) applied = svc.applyDecision(svc.getDecision(id), req.user);
    res.json({ id, applied: !!applied, log: applied });
  }));

  r.put('/decisions/:rid', ah(async (req, res) => {
    needManage(req);
    const dec = svc.getDecision(toInt(req.params.rid));
    if (!dec) throw notFound('Không tìm thấy quyết định');
    if (dec.status !== 'pending') throw badRequest('Chỉ sửa được quyết định chưa có hiệu lực');
    const body = { ...req.body, user_id: dec.user_id, kind: req.body.kind || dec.kind };
    const merged = validate({ ...dec, changes: svc.parseJson(dec.changes, {}), ...body }, DEC_SCHEMA);
    const ch = svc.normalizeDecision(merged);
    db.update('hrm_decisions', dec.id, {
      kind: merged.kind, decision_no: merged.decision_no || null, signed_date: merged.signed_date || null, effective_date: merged.effective_date, end_date: merged.end_date || null,
      signer: merged.signer || null, content: merged.content || null, changes: JSON.stringify(ch), updated_at: T(),
    });
    audit.log(req, 'hrm.decision.update', 'hrm_decision', dec.id, `Sửa quyết định #${dec.id}`);
    res.json({ ok: true });
  }));

  r.post('/decisions/:rid/apply', ah(async (req, res) => {
    needManage(req);
    const dec = svc.getDecision(toInt(req.params.rid));
    if (!dec) throw notFound('Không tìm thấy quyết định');
    if (dec.status !== 'pending') throw badRequest('Quyết định đã được áp dụng hoặc đã hủy');
    if (dec.effective_date > today()) throw badRequest(`Quyết định có hiệu lực từ ${svc.fmtD(dec.effective_date)}: hệ thống tự áp dụng lúc 07:00 ngày hiệu lực`);
    const log = svc.applyDecision(dec, req.user);
    audit.log(req, 'hrm.decision.apply', 'hrm_decision', dec.id, `Áp dụng quyết định #${dec.id}: ${log.join('; ')}`);
    res.json({ ok: true, log });
  }));

  r.post('/decisions/:rid/cancel', ah(async (req, res) => {
    needManage(req);
    const dec = svc.getDecision(toInt(req.params.rid));
    if (!dec) throw notFound('Không tìm thấy quyết định');
    if (dec.status !== 'pending') throw badRequest('Chỉ hủy được quyết định chưa có hiệu lực. Quyết định đã áp dụng: lập quyết định khác để điều chỉnh.');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do hủy' } });
    db.update('hrm_decisions', dec.id, { status: 'cancelled', cancelled_at: T(), cancel_reason: reason, updated_at: T() });
    audit.log(req, 'hrm.decision.cancel', 'hrm_decision', dec.id, `Hủy quyết định #${dec.id}: ${reason}`);
    res.json({ ok: true });
  }));

  r.delete('/decisions/:rid', ah(async (req, res) => {
    needManage(req);
    const dec = svc.getDecision(toInt(req.params.rid));
    if (!dec) throw notFound('Không tìm thấy quyết định');
    if (dec.status === 'applied') throw badRequest('Quyết định đã áp dụng không xóa được');
    db.update('hrm_decisions', dec.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'hrm.decision.delete', 'hrm_decision', dec.id, `Xóa quyết định #${dec.id}`);
    res.json({ ok: true });
  }));

  /** Chạy ngay tác vụ áp dụng quyết định đến hạn (bình thường chạy tự động 07:00). */
  r.post('/decisions/run', ah(async (req, res) => {
    needManage(req);
    const out = svc.runDecisionJob();
    audit.log(req, 'hrm.decision.run', 'settings', null, `Chạy áp dụng quyết định đến hạn: ${out.applied} quyết định`);
    res.json(out);
  }));

  // ------------------------------------------------------------------ TẠM NGHỈ
  const LEAVE_SCHEMA = {
    kind: { type: 'enum', values: Object.keys(LEAVE_KINDS), required: true, label: 'Hình thức tạm nghỉ' },
    start_date: { type: 'date', required: true, label: 'Ngày bắt đầu' },
    expected_end: { type: 'date', required: true, label: 'Ngày dự kiến trở lại' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  const presentLeave = (l) => {
    const td = today();
    return { ...l, kind_label: LEAVE_KINDS[l.kind], status_label: LEAVE_STATUS[l.status], overdue: l.status === 'on_leave' && l.expected_end && l.expected_end < td, days_left: l.expected_end ? svc.daysBetween(td, l.expected_end) : null };
  };
  r.get('/leaves', (req, res) => {
    svc.refreshLeaves();
    const { where, params } = listWhere(req);
    const q = req.query;
    if (LEAVE_STATUS[q.status]) { where.push('x.status = ?'); params.push(q.status); } else if (q.status !== 'all') where.push(`x.status IN ('scheduled','on_leave')`);
    if (LEAVE_KINDS[q.kind]) { where.push('x.kind = ?'); params.push(q.kind); }
    if (toInt(q.user_id)) { where.push('x.user_id = ?'); params.push(toInt(q.user_id)); }
    if (q.q) { where.push('u.full_name LIKE ?'); params.push(`%${q.q}%`); }
    const rows = db.all(`SELECT x.*, u.full_name AS user_name, d.name AS department_name, dc.decision_no FROM hrm_leaves x JOIN users u ON u.id = x.user_id
                         LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN hrm_decisions dc ON dc.id = x.decision_id
                         WHERE ${where.join(' AND ')} ORDER BY CASE x.status WHEN 'on_leave' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, x.expected_end, x.id DESC LIMIT 1000`, ...params).map(presentLeave);
    if (q.format === 'xlsx' || q.format === 'csv') {
      return sendCsv(res, `tam-nghi-${today()}.csv`, [
        { label: 'Nhân sự', key: 'user_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Hình thức', key: 'kind_label' }, { label: 'Từ ngày', key: 'start_date', type: 'date' },
        { label: 'Dự kiến trở lại', key: 'expected_end', type: 'date' }, { label: 'Ngày trở lại', key: 'actual_end', type: 'date' }, { label: 'Trạng thái', key: 'status_label' },
        { label: 'Quyết định', key: 'decision_no', type: 'text' }, { label: 'Ghi chú', key: 'note' },
      ], rows);
    }
    res.json({ rows, can_manage: svc.canManage(req.user), kinds: LEAVE_KINDS, status: LEAVE_STATUS });
  });
  r.get('/people/:uid/leaves', (req, res) => {
    const uid = toInt(req.params.uid);
    H.loadUser(req, uid);
    svc.refreshLeaves();
    res.json(db.all('SELECT * FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC', uid).map(presentLeave));
  });
  r.post('/people/:uid/leaves', ah(async (req, res) => {
    needManage(req);
    const uid = toInt(req.params.uid);
    const u = H.loadUser(req, uid);
    const d = validate(req.body, LEAVE_SCHEMA);
    if (d.expected_end < d.start_date) throw badRequest('Ngày dự kiến trở lại phải sau ngày bắt đầu');
    if (db.get(`SELECT 1 FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL AND status IN ('scheduled','on_leave') AND start_date <= ? AND COALESCE(expected_end, '9999-12-31') >= ?`, uid, d.expected_end, d.start_date)) {
      throw badRequest('Nhân sự đã có kỳ tạm nghỉ trùng thời gian');
    }
    const onLeave = d.start_date <= today();
    const id = db.tx(() => {
      const nid = db.insert('hrm_leaves', { ...d, user_id: uid, status: onLeave ? 'on_leave' : 'scheduled', created_by: req.user.id, created_at: T(), updated_at: T() });
      if (onLeave) { svc.ensureProfile(uid); db.run(`UPDATE hrm_profiles SET work_status = 'leave', updated_at = ? WHERE user_id = ? AND COALESCE(work_status, 'working') = 'working'`, T(), uid); }
      return nid;
    });
    audit.log(req, 'hrm.leave.create', 'user', uid, `Ghi nhận ${LEAVE_KINDS[d.kind].toLowerCase()} cho ${u.full_name} từ ${svc.fmtD(d.start_date)} đến ${svc.fmtD(d.expected_end)}`);
    res.json({ id });
  }));
  const loadLeave = (req) => {
    const l = db.get('SELECT * FROM hrm_leaves WHERE id = ? AND deleted_at IS NULL', toInt(req.params.rid));
    if (!l || !canSee(req, l.user_id)) throw notFound('Không tìm thấy kỳ tạm nghỉ');
    return l;
  };
  r.put('/leaves/:rid', ah(async (req, res) => {
    needManage(req);
    const l = loadLeave(req);
    if (!['scheduled', 'on_leave'].includes(l.status)) throw badRequest('Kỳ tạm nghỉ đã kết thúc');
    const d = validate(req.body, LEAVE_SCHEMA, { partial: true });
    const m = { ...l, ...d };
    if (m.expected_end && m.expected_end < m.start_date) throw badRequest('Ngày dự kiến trở lại phải sau ngày bắt đầu');
    db.update('hrm_leaves', l.id, { ...d, updated_at: T() });
    audit.log(req, 'hrm.leave.update', 'user', l.user_id, `Sửa kỳ tạm nghỉ #${l.id}`);
    res.json({ ok: true });
  }));
  r.post('/leaves/:rid/return', ah(async (req, res) => {
    needManage(req);
    const l = loadLeave(req);
    if (l.status !== 'on_leave' && l.status !== 'scheduled') throw badRequest('Kỳ tạm nghỉ không còn hiệu lực');
    const d = validate(req.body, { return_date: { type: 'date', required: true, label: 'Ngày trở lại làm việc' }, note: { type: 'string', max: 2000 } });
    if (d.return_date < l.start_date) throw badRequest('Ngày trở lại phải sau ngày bắt đầu tạm nghỉ');
    svc.returnFromLeave(l, d.return_date, d.note, req.user);
    const u = svc.userRow(l.user_id) || {};
    audit.log(req, 'hrm.leave.return', 'user', l.user_id, `${u.full_name} trở lại làm việc từ ${svc.fmtD(d.return_date)}`);
    notify.send([ctx.rbac.directManagerOf(l.user_id), ...svc.hrIds()].filter((x) => x && x !== l.user_id), {
      type: 'hrm.leave_return', title: `${u.full_name} trở lại làm việc từ ${svc.fmtD(d.return_date)}`, link: `/hrm/${l.user_id}`, actorId: req.user.id,
    });
    res.json({ ok: true });
  }));
  r.post('/leaves/:rid/cancel', ah(async (req, res) => {
    needManage(req);
    const l = loadLeave(req);
    if (l.status === 'returned' || l.status === 'cancelled') throw badRequest('Kỳ tạm nghỉ đã kết thúc');
    db.tx(() => {
      db.update('hrm_leaves', l.id, { status: 'cancelled', updated_at: T() });
      const other = db.get(`SELECT 1 FROM hrm_leaves WHERE user_id = ? AND id <> ? AND status = 'on_leave' AND deleted_at IS NULL`, l.user_id, l.id);
      if (!other) db.run(`UPDATE hrm_profiles SET work_status = 'working', updated_at = ? WHERE user_id = ? AND work_status = 'leave'`, T(), l.user_id);
    });
    audit.log(req, 'hrm.leave.cancel', 'user', l.user_id, `Hủy kỳ tạm nghỉ #${l.id}`);
    res.json({ ok: true });
  }));

  void forbidden;
}

module.exports = { extend, routes, KINDS, LEAVE_KINDS, LEAVE_STATUS };
