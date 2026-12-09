'use strict';
/**
 * Nghiệp vụ module HỒ SƠ NHÂN SỰ: định nghĩa trường hồ sơ, phân quyền xem/sửa (trường nhạy cảm),
 * ngày nâng bậc lương dự kiến, nhắc hợp đồng sắp hết hạn (theo loại hợp đồng) / nâng lương sắp đến (không gửi trùng),
 * kiểm tra trùng CCCD – mã số BHXH, chính sách tự cập nhật thông tin, trường tùy chỉnh, vị trí việc làm.
 *
 * Dữ liệu nhạy cảm (CCCD, BHXH, MST, tài khoản ngân hàng, số giấy tờ của người phụ thuộc, trường tùy chỉnh gắn cờ nhạy cảm):
 * chỉ chính chủ và người được cấp ĐÚNG quyền hrm.manage (kiểm user.perms.has trực tiếp) — quản trị hệ thống '*' không tự xem.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { now, today, badRequest, conflict } = require('../../core/http');

const PERM = { manage: 'hrm.manage', viewAll: 'hrm.view_all' };

const STAFF_TYPES = { vien_chuc: 'Viên chức', hdld: 'Hợp đồng lao động', hd111: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' };
const GRADE_GROUPS = {
  high: 'Chuyên viên / ngạch trình độ đại học trở lên (chu kỳ 3 năm)',
  low: 'Nhân viên / ngạch dưới đại học (chu kỳ 2 năm)',
  none: 'Lương thỏa thuận – không nâng bậc định kỳ',
};
const WORK_STATUS = { working: 'Đang làm việc', leave: 'Đang tạm nghỉ', resigned: 'Đã thôi việc', retired: 'Đã nghỉ hưu' };
const JP_GROUPS = { leader: 'Lãnh đạo, quản lý', professional: 'Chuyên môn, nghiệp vụ', support: 'Hỗ trợ, phục vụ' };
const CF_TYPES = { text: 'Văn bản', number: 'Số', date: 'Ngày', select: 'Chọn một', multiselect: 'Chọn nhiều', bool: 'Có/không' };
const POLICY = { direct: 'Sửa thẳng', approval: 'Phải duyệt', none: 'Không được tự sửa' };

/**
 * Trường hồ sơ mở rộng (bảng hrm_profiles). group:
 *  personal  – cá nhân/liên hệ
 *  sensitive – nhạy cảm: chỉ chính chủ, người có đúng quyền hrm.manage XEM và SỬA
 *  qualification, employment – HR (hrm.manage) sửa; nhân viên tự đề xuất theo cấu hình
 */
const FIELDS = [
  { key: 'birth_place', label: 'Nơi sinh', group: 'personal' },
  { key: 'ethnicity', label: 'Dân tộc', group: 'personal' },
  { key: 'religion', label: 'Tôn giáo', group: 'personal' },
  { key: 'hometown', label: 'Quê quán', group: 'personal' },
  { key: 'permanent_address', label: 'Nơi thường trú', group: 'personal', max: 500 },
  { key: 'current_address', label: 'Chỗ ở hiện nay', group: 'personal', max: 500 },
  { key: 'emergency_name', label: 'Người liên hệ khẩn cấp', group: 'personal' },
  { key: 'emergency_relation', label: 'Quan hệ với người liên hệ khẩn cấp', group: 'personal' },
  { key: 'emergency_phone', label: 'Điện thoại liên hệ khẩn cấp', group: 'personal', max: 30 },
  { key: 'unions', label: 'Đoàn thể (Công đoàn, Đoàn TN…)', group: 'personal' },

  { key: 'id_number', label: 'Số CCCD', group: 'sensitive', max: 20 },
  { key: 'id_issue_date', label: 'Ngày cấp CCCD', group: 'sensitive', type: 'date' },
  { key: 'id_issue_place', label: 'Nơi cấp CCCD', group: 'sensitive' },
  { key: 'social_insurance_no', label: 'Mã số BHXH', group: 'sensitive', max: 20 },
  { key: 'tax_code', label: 'Mã số thuế cá nhân', group: 'sensitive', max: 20 },
  { key: 'bank_account', label: 'Số tài khoản ngân hàng', group: 'sensitive', max: 40 },
  { key: 'bank_name', label: 'Ngân hàng, chi nhánh', group: 'sensitive' },

  { key: 'education_level', label: 'Trình độ chuyên môn', group: 'qualification' },
  { key: 'major', label: 'Chuyên ngành', group: 'qualification' },
  { key: 'political_theory', label: 'Lý luận chính trị', group: 'qualification' },
  { key: 'state_mgmt', label: 'Quản lý nhà nước', group: 'qualification' },
  { key: 'it_level', label: 'Tin học', group: 'qualification' },
  { key: 'foreign_language', label: 'Ngoại ngữ', group: 'qualification' },
  { key: 'party_date', label: 'Ngày vào Đảng', group: 'qualification', type: 'date' },

  { key: 'staff_type', label: 'Loại nhân sự', group: 'employment', type: 'enum', values: Object.keys(STAFF_TYPES) },
  { key: 'rank_title', label: 'Chức danh nghề nghiệp / ngạch', group: 'employment' },
  { key: 'rank_code', label: 'Mã ngạch / mã chức danh nghề nghiệp', group: 'employment', max: 30 },
  { key: 'salary_step', label: 'Bậc lương', group: 'employment', type: 'int', min: 0, max: 30 },
  { key: 'salary_coef', label: 'Hệ số lương', group: 'employment', type: 'number', min: 0, max: 20 },
  { key: 'step_date', label: 'Ngày hưởng bậc hiện tại', group: 'employment', type: 'date' },
  { key: 'grade_group', label: 'Nhóm chu kỳ nâng bậc', group: 'employment', type: 'enum', values: Object.keys(GRADE_GROUPS) },
  { key: 'raise_cycle_months', label: 'Chu kỳ nâng bậc riêng (tháng)', group: 'employment', type: 'int', min: 0, max: 120 },
  { key: 'raise_delay_months', label: 'Kéo dài thời hạn nâng bậc (tháng)', group: 'employment', type: 'int', min: 0, max: 60 },
  { key: 'position_allowance', label: 'Phụ cấp chức vụ (hệ số)', group: 'employment', type: 'number', min: 0, max: 5 },
  { key: 'seniority_pct', label: 'Phụ cấp thâm niên vượt khung (%)', group: 'employment', type: 'number', min: 0, max: 100 },
  { key: 'other_allowance', label: 'Phụ cấp khác', group: 'employment' },
  { key: 'job_position_id', label: 'Vị trí việc làm (danh mục)', group: 'employment', type: 'int', min: 1 },
  { key: 'job_position', label: 'Vị trí việc làm', group: 'employment' },
  { key: 'recruited_at', label: 'Ngày tuyển dụng', group: 'employment', type: 'date' },
  { key: 'work_status', label: 'Tình trạng làm việc', group: 'employment', type: 'enum', values: Object.keys(WORK_STATUS) },
  { key: 'left_at', label: 'Ngày nghỉ việc', group: 'employment', type: 'date' },
  { key: 'leave_reason_id', label: 'Lý do nghỉ việc', group: 'employment', type: 'int', min: 1 },
  { key: 'left_note', label: 'Ghi chú nghỉ việc', group: 'employment', max: 1000 },
  { key: 'note', label: 'Ghi chú', group: 'employment', max: 3000 },
];
const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f]));
const SENSITIVE = FIELDS.filter((f) => f.group === 'sensitive').map((f) => f.key);
const SELF_EDITABLE = FIELDS.filter((f) => f.group === 'personal').map((f) => f.key);
/** Trường thuộc bảng users (lõi) do HR cập nhật qua hồ sơ — chỉ ghi dữ liệu, không đổi cấu trúc bảng. */
const USER_FIELDS = { gender: { type: 'enum', values: ['Nam', 'Nữ'], label: 'Giới tính' }, birth_date: { type: 'date', label: 'Ngày sinh' }, joined_at: { type: 'date', label: 'Ngày vào làm' } };
/** Mặc định chính sách tự cập nhật (cấu hình tại Danh mục, Quy định tự cập nhật). */
const DEFAULT_POLICY_BY_GROUP = { personal: 'direct', sensitive: 'approval', qualification: 'approval', employment: 'none' };
const DEFAULT_POLICY_USER = { gender: 'approval', birth_date: 'approval', joined_at: 'none' };

function schemaFor(keys) {
  const s = {};
  for (const f of FIELDS) {
    if (!keys.includes(f.key)) continue;
    const rule = { label: f.label, type: f.type || 'string' };
    if (rule.type === 'string') rule.max = f.max || 200;
    if (f.values) rule.values = f.values;
    if (f.min !== undefined) rule.min = f.min;
    if (f.max !== undefined && rule.type !== 'string') rule.max = f.max;
    s[f.key] = rule;
  }
  return s;
}

const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
/** Chuẩn hóa số giấy tờ để so trùng: bỏ khoảng trắng, dấu chấm, gạch; chữ hoa. */
const normNo = (s) => String(s || '').replace(/[\s.\-_/]/g, '').toUpperCase();
const inList = (arr) => arr.map(() => '?').join(',');

function makeService(ctx) {
  const { db, rbac, settings, calendar } = ctx;

  const canManage = (user) => rbac.can(user, PERM.manage);
  const canViewAll = (user) => rbac.can(user, PERM.viewAll) || canManage(user);
  /** Quyền dữ liệu nhạy cảm: ĐÚNG quyền hrm.manage (không tính '*' của quản trị). */
  const hasSensitive = (user) => !!user && !!user.perms && user.perms.has(PERM.manage);
  /** Xem hồ sơ (phần không nhạy cảm): chính chủ, HR, hrm.view_all, người quản lý phòng của người đó. */
  const canViewProfile = (user, uid) => !!user && (user.id === uid || canViewAll(user) || rbac.manages(user, uid));
  /** Xem trường nhạy cảm: chỉ chính chủ và người có đúng quyền hrm.manage. */
  const canViewSensitive = (user, uid) => !!user && (user.id === uid || hasSensitive(user));
  /** Người dùng được xem danh sách hồ sơ những ai (null = tất cả). */
  const scopeDeptIds = (user) => (canViewAll(user) ? null : user.managedDeptIds);

  const userRow = (uid) => db.get(`SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at,
                                      u.department_id, u.position_id, u.title, u.is_manager, u.job_group, u.support_kind, u.status, u.avatar_color, u.manager_id,
                                      d.name AS department_name, p.name AS position_name, p.code AS position_code
                                    FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id
                                    WHERE u.id = ? AND u.deleted_at IS NULL`, uid);
  const profileRow = (uid) => db.get('SELECT * FROM hrm_profiles WHERE user_id = ?', uid) || { user_id: uid };
  const ensureProfile = (uid) => db.run('INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)', uid, now(), now());
  const codeOf = (u) => (u && (u.employee_code || u.username)) || '';

  /** Bỏ hẳn các khóa nhạy cảm khỏi đối tượng (không trả về cả tên trường). */
  function stripSensitive(p) {
    const out = { ...p };
    for (const k of SENSITIVE) delete out[k];
    return out;
  }

  const addMonths = (s, m) => {
    const d = calendar.parse(s); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + m);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return calendar.ymd(d);
  };
  const addDays = (s, n) => { const d = calendar.parse(s); d.setDate(d.getDate() + n); return calendar.ymd(d); };
  const daysBetween = (a, b) => Math.round((calendar.parse(b) - calendar.parse(a)) / 86400000);
  function defaultGroup(u) {
    if (!u) return 'high';
    if (u.job_group === 'support') return 'none';
    if (/nhân viên/i.test(u.position_name || '')) return 'low';
    return 'high';
  }
  /**
   * Ngày nâng bậc lương dự kiến. Chu kỳ: chuyên viên / ngạch trình độ đại học trở lên 36 tháng, nhân viên / ngạch thấp hơn
   * 24 tháng (cấu hình hrm.raise_cycle_high / hrm.raise_cycle_low); HĐ theo NĐ 111 áp dụng QĐ 03/QĐ-BQLDA-HCTH Điều 4
   * (đủ 36 tháng — hrm.raise_cycle_hd111); có thể đặt chu kỳ riêng và số tháng kéo dài do kỷ luật cho từng người.
   */
  function nextRaise(p, u) {
    const group = p.grade_group || defaultGroup(u);
    if (group === 'none') return { date: null, group, months: null, basis: GRADE_GROUPS.none };
    let months; let basis;
    if (p.raise_cycle_months) { months = p.raise_cycle_months; basis = `Chu kỳ riêng ${months} tháng`; }
    else if (p.staff_type === 'hd111') { months = Number(settings.get('hrm.raise_cycle_hd111', 36)); basis = `HĐ theo NĐ 111: đủ ${months} tháng (QĐ 03/QĐ-BQLDA-HCTH, Điều 4 khoản 1)`; }
    else if (group === 'low') { months = Number(settings.get('hrm.raise_cycle_low', 24)); basis = `Nhân viên / ngạch dưới đại học: ${months} tháng`; }
    else { months = Number(settings.get('hrm.raise_cycle_high', 36)); basis = `Chuyên viên / ngạch đại học trở lên: ${months} tháng`; }
    if (p.raise_delay_months) { months += p.raise_delay_months; basis += `, kéo dài ${p.raise_delay_months} tháng`; }
    if (!p.step_date) return { date: null, group, months, basis: `${basis} — chưa có ngày hưởng bậc hiện tại` };
    return { date: addMonths(p.step_date, months), group, months, basis };
  }

  /** Hợp đồng hiện hành (mới nhất theo ngày bắt đầu). */
  const currentContract = (uid) => db.get(`SELECT * FROM hrm_contracts WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC LIMIT 1`, uid);

  /** Người có đúng quyền hrm.manage qua vai trò (không gồm tài khoản quản trị '*'). */
  const hrIds = () => db.all(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
                              JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL`, PERM.manage).map((r) => r.user_id);

  // ------------------------------------------------------------------ Loại hợp đồng
  const contractTypes = ({ all = false } = {}) => db.all(`SELECT * FROM hrm_contract_types WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY sort_order, id`);
  const contractType = (id) => (id ? db.get('SELECT * FROM hrm_contract_types WHERE id = ? AND deleted_at IS NULL', id) : null);
  /** Số ngày nhắc trước của một hợp đồng: theo loại hợp đồng; không có loại → cấu hình chung. */
  function remindDaysOf(c, fallback) {
    let t = c.contract_type_id ? contractType(c.contract_type_id) : null;
    if (!t && c.contract_type) t = db.get('SELECT * FROM hrm_contract_types WHERE name = ? AND deleted_at IS NULL', c.contract_type);
    if (t && Number(t.remind_days) > 0) return Number(t.remind_days);
    return fallback;
  }

  /**
   * Hợp đồng sắp hết hạn (mới nhất của mỗi người, chưa có HĐ kế tiếp) trong [today - pastDays, today + days].
   * perType: true → mỗi hợp đồng dùng số ngày nhắc của loại hợp đồng (days là mặc định khi loại chưa cấu hình).
   */
  function expiringContracts(days, { pastDays = 0, deptIds = null, perType = false } = {}) {
    const td = today();
    const maxType = perType ? Number(db.value('SELECT COALESCE(MAX(remind_days), 0) FROM hrm_contract_types WHERE deleted_at IS NULL AND active = 1')) || 0 : 0;
    const span = Math.max(days, maxType);
    const lo = pastDays ? addDays(td, -pastDays) : td;
    const hi = addDays(td, span);
    const params = [lo, hi];
    let deptWhere = '';
    if (deptIds) { deptWhere = deptIds.length ? `AND u.department_id IN (${inList(deptIds)})` : 'AND 0'; params.push(...deptIds); }
    const rows = db.all(`SELECT c.*, u.full_name, u.department_id, d.name AS department_name FROM hrm_contracts c
                   JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id
                   WHERE c.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status = 'active' AND c.end_date IS NOT NULL
                     AND c.end_date BETWEEN ? AND ? ${deptWhere}
                     AND NOT EXISTS (SELECT 1 FROM hrm_contracts c2 WHERE c2.user_id = c.user_id AND c2.deleted_at IS NULL AND c2.id <> c.id
                                     AND (c2.start_date > c.start_date OR (c2.start_date = c.start_date AND c2.id > c.id)))
                   ORDER BY c.end_date`, ...params).map((c) => ({ ...c, days_left: daysBetween(td, c.end_date), remind_days: remindDaysOf(c, days) }));
    return perType ? rows.filter((c) => c.days_left <= c.remind_days) : rows.filter((c) => c.days_left <= days);
  }

  /** Người sắp đến kỳ nâng bậc (kể cả đã đến hạn chưa nâng trong 365 ngày qua). */
  function upcomingRaises(days, { deptIds = null, includeOverdue = true } = {}) {
    const td = today();
    const hi = addDays(td, days);
    const params = [];
    let deptWhere = '';
    if (deptIds) { deptWhere = deptIds.length ? `AND u.department_id IN (${inList(deptIds)})` : 'AND 0'; params.push(...deptIds); }
    const rows = db.all(`SELECT u.id AS user_id, u.full_name, u.job_group, u.department_id, d.name AS department_name, ps.name AS position_name, p.*
                         FROM users u JOIN hrm_profiles p ON p.user_id = u.id LEFT JOIN departments d ON d.id = u.department_id
                         LEFT JOIN positions ps ON ps.id = u.position_id
                         WHERE u.deleted_at IS NULL AND u.status = 'active' AND p.step_date IS NOT NULL
                           AND COALESCE(p.work_status, 'working') IN ('working', 'leave') ${deptWhere}`, ...params);
    const out = [];
    for (const r of rows) {
      const nr = nextRaise(r, r);
      if (!nr.date || nr.date > hi) continue;
      const overdue = nr.date < td;
      if (overdue && !includeOverdue) continue;
      out.push({
        user_id: r.user_id, full_name: r.full_name, department_name: r.department_name, rank_title: r.rank_title, rank_code: r.rank_code,
        salary_step: r.salary_step, salary_coef: r.salary_coef, step_date: r.step_date, next_date: nr.date, months: nr.months, basis: nr.basis,
        overdue, days_left: daysBetween(td, nr.date),
      });
    }
    return out.sort((a, b) => (a.next_date < b.next_date ? -1 : 1));
  }

  /** Gửi nhắc: hợp đồng sắp hết hạn (HR + trưởng phòng, theo số ngày của loại hợp đồng), nâng lương sắp đến (HR). Không gửi trùng. */
  function runReminders() {
    const contractDays = Number(settings.get('hrm.contract_remind_days', 30));
    const raiseDays = Number(settings.get('hrm.raise_remind_days', 60));
    const hr = hrIds();
    const t = now();
    let contracts = 0; let raises = 0;
    for (const c of expiringContracts(contractDays, { perType: true })) {
      const ins = db.run('INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?)', 'contract', c.id, c.end_date, c.user_id, t);
      if (!ins.changes) continue;
      const head = rbac.deptHeadOf(c.user_id);
      ctx.notify.send([...hr, head].filter((id) => id && id !== c.user_id), {
        type: 'hrm.contract_expiring', title: `Hợp đồng sắp hết hạn: ${c.full_name}`,
        body: `${c.contract_type || 'Hợp đồng'}${c.contract_no ? ` số ${c.contract_no}` : ''} hết hạn ngày ${fmtD(c.end_date)} (còn ${c.days_left} ngày). Đề nghị rà soát, tham mưu gia hạn / ký tiếp.`,
        link: `/hrm/${c.user_id}?tab=contracts`, entity: 'hrm_contract', entityId: c.id,
      });
      contracts++;
    }
    for (const x of upcomingRaises(raiseDays, { includeOverdue: false })) {
      const ins = db.run('INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?)', 'raise', x.user_id, x.next_date, x.user_id, t);
      if (!ins.changes) continue;
      ctx.notify.send(hr.filter((id) => id !== x.user_id), {
        type: 'hrm.raise_due', title: `Sắp đến kỳ nâng bậc lương: ${x.full_name}`,
        body: `Dự kiến nâng bậc ngày ${fmtD(x.next_date)} (${x.basis}). Đề nghị rà soát điều kiện, trình Hội đồng xét nâng lương.`,
        link: `/hrm/${x.user_id}?tab=salary`, entity: 'user', entityId: x.user_id,
      });
      raises++;
    }
    return { contracts, raises };
  }

  // ------------------------------------------------------------------ Trùng CCCD, mã số BHXH (kể cả người đã nghỉ)
  const DUP_FIELDS = { id_number: 'Số CCCD', social_insurance_no: 'Mã số BHXH' };
  /** Tìm hồ sơ khác (kể cả tài khoản đã khóa, đã nghỉ việc, đã xóa) có cùng số CCCD / mã số BHXH. */
  function findDuplicates(uid, data) {
    const out = [];
    for (const [k, label] of Object.entries(DUP_FIELDS)) {
      const v = normNo(data[k]);
      if (!v) continue;
      const rows = db.all(`SELECT p.user_id, p.${k} AS v, u.full_name, u.status, u.deleted_at, p.work_status FROM hrm_profiles p
                           LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id <> ? AND p.${k} IS NOT NULL AND p.${k} <> ''`, uid || 0);
      for (const r of rows) {
        if (normNo(r.v) !== v) continue;
        const left = r.deleted_at || r.status !== 'active' || ['resigned', 'retired'].includes(r.work_status);
        out.push({ field: k, label, user_id: r.user_id, full_name: r.full_name || `#${r.user_id}`, left: !!left });
      }
    }
    return out;
  }
  /** Ném lỗi 409 nếu trùng. reveal = true (HR) → nêu tên người trùng; nhân viên tự khai chỉ nhận thông báo chung. */
  function assertNoDuplicates(uid, data, { reveal = false } = {}) {
    const d = findDuplicates(uid, data);
    if (!d.length) return;
    const first = d[0];
    if (reveal) throw conflict(`${first.label} đã có trong hồ sơ của ${first.full_name}${first.left ? ' (đã nghỉ việc hoặc tài khoản đã khóa)' : ''}. Kiểm tra lại trước khi lưu.`);
    throw conflict(`${first.label} trùng với một hồ sơ khác trong hệ thống. Đề nghị liên hệ Phòng Hành chính - Tổng hợp.`);
  }

  // ------------------------------------------------------------------ Trường tùy chỉnh
  const parseJson = (s, def) => { if (s === null || s === undefined || s === '') return def; try { return JSON.parse(s); } catch { return def; } };
  function customFields({ all = false } = {}) {
    return db.all(`SELECT * FROM hrm_custom_fields WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY group_name, sort_order, id`)
      .map((f) => ({ ...f, options: parseJson(f.options, []) }));
  }
  const customField = (id) => { const f = db.get('SELECT * FROM hrm_custom_fields WHERE id = ? AND deleted_at IS NULL', id); return f ? { ...f, options: parseJson(f.options, []) } : null; };
  const decodeCustom = (f, raw) => {
    if (raw === null || raw === undefined) return null;
    if (f.field_type === 'multiselect') return parseJson(raw, []);
    if (f.field_type === 'number') return raw === '' ? null : Number(raw);
    if (f.field_type === 'bool') return raw === '1' ? 1 : raw === '0' ? 0 : null;
    return raw;
  };
  /** Giá trị trường tùy chỉnh của một người. withSensitive = false → bỏ hẳn trường nhạy cảm. */
  function customValues(uid, { withSensitive = false, all = false } = {}) {
    const vals = new Map(db.all('SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?', uid).map((r) => [r.field_id, r.value]));
    return customFields({ all }).filter((f) => withSensitive || !f.sensitive).map((f) => ({ ...f, value: decodeCustom(f, vals.get(f.id)) }));
  }
  /** Kiểm tra giá trị nhập cho trường tùy chỉnh → Map(fieldId → chuỗi lưu). */
  function validateCustom(input, { checkRequired = false } = {}) {
    const out = new Map();
    if (!input || typeof input !== 'object') return out;
    const defs = new Map(customFields({ all: true }).map((f) => [String(f.id), f]));
    for (const [k, v0] of Object.entries(input)) {
      const f = defs.get(String(k).replace(/^cf_/, ''));
      if (!f) throw badRequest(`Trường tùy chỉnh #${k} không tồn tại`);
      let v = v0;
      const emptyV = v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
      if (emptyV) {
        if (checkRequired && f.required && f.active) throw badRequest(`${f.label} là bắt buộc`);
        out.set(f.id, null); continue;
      }
      switch (f.field_type) {
        case 'number': { const n = Number(v); if (!Number.isFinite(n)) throw badRequest(`${f.label} phải là số`); v = String(n); break; }
        case 'date': v = String(v).slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`${f.label} không phải ngày hợp lệ`); break;
        case 'select': v = String(v); if (f.options.length && !f.options.includes(v)) throw badRequest(`${f.label}: giá trị không thuộc danh sách`); break;
        case 'multiselect': {
          const arr = (Array.isArray(v) ? v : [v]).map(String);
          if (f.options.length && arr.some((x) => !f.options.includes(x))) throw badRequest(`${f.label}: giá trị không thuộc danh sách`);
          v = JSON.stringify(arr); break;
        }
        case 'bool': v = (v === true || v === 1 || v === '1' || v === 'true') ? '1' : '0'; break;
        default: v = String(v).trim(); if (v.length > 2000) throw badRequest(`${f.label} tối đa 2000 ký tự`);
      }
      out.set(f.id, v);
    }
    return out;
  }
  function saveCustom(uid, map, by) {
    for (const [fid, v] of map) {
      if (v === null) db.run('DELETE FROM hrm_custom_values WHERE user_id = ? AND field_id = ?', uid, fid);
      else db.run(`INSERT INTO hrm_custom_values (user_id, field_id, value, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, field_id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, uid, fid, v, by, now());
    }
  }
  const customLabel = (fid) => (customField(fid) || { label: `Trường #${fid}` }).label;
  const isSensitiveCustom = (fid) => !!(customField(fid) || {}).sensitive;

  // ------------------------------------------------------------------ Chính sách tự cập nhật
  /** Cấu hình: { khóa trường → 'direct' | 'approval' | 'none' }. Khóa: trường hồ sơ, gender/birth_date/joined_at, cf_<id>. */
  function policy() {
    const saved = settings.get('hrm.self_edit_policy', {}) || {};
    const out = {};
    for (const f of FIELDS) out[f.key] = saved[f.key] || DEFAULT_POLICY_BY_GROUP[f.group];
    for (const k of Object.keys(USER_FIELDS)) out[k] = saved[k] || DEFAULT_POLICY_USER[k];
    for (const f of customFields({ all: true })) out[`cf_${f.id}`] = saved[`cf_${f.id}`] || 'approval';
    // Nhóm công việc – tiền lương không cho "sửa thẳng"
    for (const f of FIELDS) if (f.group === 'employment' && out[f.key] === 'direct') out[f.key] = 'approval';
    if (out.joined_at === 'direct') out.joined_at = 'approval';
    return out;
  }
  const fieldLabel = (k) => (FIELD_MAP[k] ? FIELD_MAP[k].label : USER_FIELDS[k] ? USER_FIELDS[k].label : /^cf_\d+$/.test(k) ? customLabel(Number(k.slice(3))) : k);
  const isSensitiveKey = (k) => SENSITIVE.includes(k) || (/^cf_\d+$/.test(k) && isSensitiveCustom(Number(k.slice(3))));

  // ------------------------------------------------------------------ Vị trí việc làm, định biên
  /** Phòng cấp cao nhất (dùng để tính định biên theo phòng: tổ thuộc phòng được cộng về phòng). */
  function topDeptMap() {
    const tree = db.all('SELECT id, parent_id, name, sort_order FROM departments WHERE deleted_at IS NULL');
    const byId = new Map(tree.map((d) => [d.id, d]));
    const top = new Map();
    for (const d of tree) {
      let x = d; let guard = 0;
      while (x && x.parent_id && byId.has(x.parent_id) && guard++ < 20) x = byId.get(x.parent_id);
      top.set(d.id, x ? x.id : d.id);
    }
    return { top, byId, roots: tree.filter((d) => !d.parent_id || !byId.has(d.parent_id)).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.id - b.id) };
  }
  /** Danh sách vị trí việc làm (mặc định chỉ vị trí đang dùng) kèm định biên, số hiện có theo phòng. */
  function positions({ all = false } = {}) {
    const rows = db.all(`SELECT * FROM hrm_job_positions WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY CASE group_kind WHEN 'leader' THEN 0 WHEN 'professional' THEN 1 ELSE 2 END, sort_order, id`);
    if (!rows.length) return [];
    const { top, byId } = topDeptMap();
    const quotas = db.all('SELECT * FROM hrm_job_position_quotas');
    const people = db.all(`SELECT p.job_position_id, u.department_id FROM hrm_profiles p JOIN users u ON u.id = p.user_id
                           WHERE p.job_position_id IS NOT NULL AND u.deleted_at IS NULL AND u.status = 'active'
                             AND COALESCE(p.work_status, 'working') IN ('working', 'leave')`);
    return rows.map((r) => {
      const byDept = new Map();
      for (const q of quotas.filter((x) => x.position_id === r.id)) byDept.set(q.department_id, { department_id: q.department_id, quota: q.quota, current: 0, note: q.note });
      for (const p of people.filter((x) => x.job_position_id === r.id)) {
        const d = p.department_id ? top.get(p.department_id) || p.department_id : 0;
        if (!byDept.has(d)) byDept.set(d, { department_id: d || null, quota: null, current: 0 });
        byDept.get(d).current += 1;
      }
      const list = [...byDept.values()].map((x) => ({ ...x, department_name: x.department_id ? (byId.get(x.department_id) || {}).name || `#${x.department_id}` : 'Chưa xác định phòng' }));
      const quotaTotal = list.reduce((s, x) => s + (Number(x.quota) || 0), 0);
      const currentTotal = list.reduce((s, x) => s + x.current, 0);
      return { ...r, group_name: JP_GROUPS[r.group_kind] || r.group_kind, quotas: list, quota_total: quotaTotal, current_total: currentTotal, diff: currentTotal - quotaTotal };
    });
  }
  const jobPosition = (id) => (id ? db.get('SELECT * FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL', id) : null);

  // ------------------------------------------------------------------ Lưu tệp sinh ra (Word, ZIP) vào kho tệp chung
  function storeBuffer(user, buf, name, mime, entity = null, entityId = null) {
    const d = new Date();
    const dir = path.join(ctx.config.uploadDir, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`);
    fs.writeFileSync(file, buf);
    const rel = path.relative(ctx.config.uploadDir, file).split(path.sep).join('/');
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const id = db.run(`INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      String(name).slice(0, 255), rel, mime, buf.length, sha, user ? user.id : null, entity, entityId, now()).id;
    return { id, original_name: String(name).slice(0, 255), size: buf.length, mime };
  }
  /** Chuyển tệp đã gắn với thực thể này sang thực thể khác (VD: tệp của đề xuất → giấy tờ sau khi duyệt). */
  const moveFiles = (fromEntity, fromId, toEntity, toId) => db.run('UPDATE files SET entity = ?, entity_id = ? WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL', toEntity, toId, fromEntity, fromId).changes;
  /** Gắn tệp người dùng vừa tải lên (chưa gắn) vào thực thể. */
  const attachOwn = (user, fileIds, entity, entityId) => ctx.files.attach(user, fileIds || [], entity, entityId);

  const workStatusOf = (p) => (p && p.work_status) || 'working';

  /**
   * Số tài khoản, ngân hàng của danh sách người (module Tiền lương gọi; NGƯỜI GỌI tự kiểm quyền nghiệp vụ, không đưa vào thông báo/nhật ký).
   * bankAccounts([id…]) → Map(user_id → { bank_account, bank_name })
   */
  function bankAccounts(userIds) {
    const out = new Map();
    const ids = [...new Set((userIds || []).map(Number).filter(Boolean))];
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      for (const r of db.all(`SELECT user_id, bank_account, bank_name FROM hrm_profiles WHERE user_id IN (${inList(chunk)})`, ...chunk)) {
        out.set(r.user_id, { bank_account: r.bank_account ? String(r.bank_account).trim() : '', bank_name: r.bank_name ? String(r.bank_name).trim() : '' });
      }
    }
    return out;
  }

  return {
    PERM, FIELDS, FIELD_MAP, SENSITIVE, SELF_EDITABLE, USER_FIELDS, STAFF_TYPES, GRADE_GROUPS, WORK_STATUS, JP_GROUPS, CF_TYPES, POLICY, schemaFor, fmtD, normNo,
    canManage, canViewAll, hasSensitive, canViewProfile, canViewSensitive, scopeDeptIds, userRow, profileRow, ensureProfile, codeOf, stripSensitive,
    nextRaise, defaultGroup, addMonths, addDays, daysBetween, currentContract, hrIds, expiringContracts, upcomingRaises, runReminders,
    contractTypes, contractType, remindDaysOf,
    findDuplicates, assertNoDuplicates,
    parseJson, customFields, customField, customValues, validateCustom, saveCustom, customLabel, isSensitiveCustom,
    policy, fieldLabel, isSensitiveKey,
    topDeptMap, positions, jobPosition,
    storeBuffer, moveFiles, attachOwn, workStatusOf, bankAccounts,
  };
}

module.exports = { makeService, PERM, FIELDS, SENSITIVE, SELF_EDITABLE, STAFF_TYPES, GRADE_GROUPS, WORK_STATUS, JP_GROUPS, normNo, fmtD, inList };
