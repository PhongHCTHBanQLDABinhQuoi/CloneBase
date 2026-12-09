'use strict';
/**
 * Module CHẤM CÔNG – PHÂN CA (thay Base Checkin + Base Schedule):
 *  - Danh mục ca làm việc (ca hành chính sáng/chiều, ca bảo vệ ngày/đêm/24 giờ…; ca qua đêm, nghỉ giữa ca, số công, ngưỡng đi muộn)
 *  - Phân ca theo nhóm (lưới nhân sự × ngày, ca mẫu kéo thả, sao chép tuần, xuất bản lịch), đổi ca (đề xuất → quản lý duyệt)
 *  - Chấm công trên web (chỉ từ dải IP mạng cơ quan), nhập dữ liệu máy chấm công từ tệp CSV (gộp trùng lặp, ghép giờ vào/ra theo ca)
 *  - Tự đề xuất chấm công (quên chấm, sai giờ, công tác) → quản lý trực tiếp duyệt
 *  - Bảng công tháng: ca, giờ vào/ra, đi muộn/về sớm, nghỉ phép/công tác (module Nghỉ phép), vắng không lý do, công chuẩn/thực tế,
 *    làm thêm giờ; Phòng HCTH chốt và duyệt; xuất CSV
 *  - Làm thêm giờ (đăng ký → quản lý trực tiếp duyệt; cảnh báo giới hạn NĐ 145/2020/NĐ-CP)
 *  Mặc định mọi người theo ca hành chính các ngày làm việc (ctx.calendar); thành viên nhóm “chỉ theo lịch phân ca” (VD: bảo vệ trực 24/24)
 *  chỉ có ca ở những ngày được phân.
 *  Nhận diện khuôn mặt: KHÔNG làm ở giai đoạn này — thiết bị chấm công khuôn mặt tích hợp qua nhập tệp CSV (hoặc API thiết bị ở giai đoạn sau).
 *
 * Đợt 3: chấm công di động theo vị trí (địa điểm, bán kính; áp dụng theo nhóm/từng người, vẫn giữ dải IP); ca mở (đăng ca trống,
 *  nhân viên đăng ký, người phân ca chấp nhận), khai báo không sẵn sàng, khóa phân ca theo khoảng ngày; làm thêm giờ: hình thức quy đổi
 *  (trả tiền / nghỉ bù / cả hai / người lao động chọn), hệ số theo loại ngày và ban đêm (BLLĐ Điều 98), xác nhận giờ thực tế đối chiếu
 *  chấm công, chuyển giờ nghỉ bù sang quỹ nghỉ bù của module Nghỉ phép; chấm công hộ; giới hạn đề xuất chấm công/tháng; nhân viên xác nhận
 *  bảng công; duyệt bảng công nhiều cấp; mẫu in bảng công; ký hiệu cấu hình được.
 *
 * Dịch vụ cho module Lương: ctx.attendanceService.monthSummary(ym) → { ym, status, rows: [...] } (chỉ bảng “approved” mới dùng để tính lương).
 *
 * Hàm liên module (module Đánh giá KPI — “Đồng bộ vi phạm”):
 *   require('.../attendance').latenessViolations(ctx, userId, from, to)
 *     → [{ date, minutes, kind: 'late'|'early', over30: bool, excused: bool }]
 *   (chỉ ngày đã kết thúc ca; excused = ngày có đơn nghỉ/công tác đã duyệt hoặc đề xuất chấm công đã duyệt)
 */
const { makeService, PERM, SETTING_DEFAULTS } = require('./service');
const { buildRoutes } = require('./routes');
const { buildExtRoutes } = require('./ext-routes');

const SEED_SHIFTS = [
  { code: 'HC', name: 'Ca hành chính', start_time: '07:30', end_time: '17:00', break_start: '11:30', break_end: '13:00', work_units: 1, color: 'blue', is_default: 1,
    note: 'Thứ Hai – Thứ Sáu: sáng 07:30–11:30, chiều 13:00–17:00 (Nội quy cơ quan – QĐ 14/QĐ-BQLDA-HCTH, Điều 3). Ca mặc định cho mọi người vào ngày làm việc.' },
  { code: 'HCS', name: 'Ca hành chính sáng', start_time: '07:30', end_time: '11:30', work_units: 0.5, color: 'cyan', note: 'Nửa ngày buổi sáng.' },
  { code: 'HCC', name: 'Ca hành chính chiều', start_time: '13:00', end_time: '17:00', work_units: 0.5, color: 'cyan', note: 'Nửa ngày buổi chiều.' },
  { code: 'BVN', name: 'Ca bảo vệ ngày', start_time: '06:00', end_time: '18:00', work_units: 1, color: 'green', note: 'Trực bảo vệ ban ngày 12 giờ. Số công của ca do Phòng HCTH xác nhận.' },
  { code: 'BVD', name: 'Ca bảo vệ đêm', start_time: '18:00', end_time: '06:00', work_units: 1, color: 'violet', note: 'Trực bảo vệ ban đêm 12 giờ, kết thúc 06:00 hôm sau. Số công của ca do Phòng HCTH xác nhận.' },
  { code: 'BV24', name: 'Ca bảo vệ 24 giờ', start_time: '06:00', end_time: '06:00', work_units: 2, color: 'orange', note: 'Trực 24/24 giờ, giao ca 06:00 hôm sau. Số công của ca do Phòng HCTH xác nhận.' },
];

/** Các lần đi muộn / về sớm của một người (dùng cho module Đánh giá KPI). */
function latenessViolations(ctx, userId, from, to) {
  const svc = ctx.attendanceService || makeService(ctx);
  return svc.latenessViolations(userId, from, to);
}

module.exports = {
  id: 'attendance',
  name: 'Chấm công – Phân ca',
  icon: 'clock',
  order: 32,
  nav: [{ path: '/attendance', label: 'Chấm công – Phân ca', icon: 'clock', order: 32 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý chấm công: danh mục ca, thiết lập IP, nhập dữ liệu máy chấm công, chốt và duyệt bảng công tháng (Phòng HCTH)' },
    { code: PERM.schedule, name: 'Phân ca làm việc cho nhóm/nhân sự mình phụ trách (VD: lịch trực bảo vệ), duyệt đổi ca' },
    { code: PERM.viewAll, name: 'Xem bảng công toàn cơ quan' },
    { code: PERM.proxy, name: 'Chấm công hộ cho nhân sự mình phụ trách (ghi rõ lý do)' },
  ],
  roleDefaults: {
    director: [PERM.viewAll],
    hr: [PERM.manage, PERM.schedule, PERM.proxy],
    manager: [PERM.schedule, PERM.proxy],
    clerk: [], staff: [],
  },
  latenessViolations,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS att_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,            -- HH:MM; giờ ra ≤ giờ vào → ca qua đêm (bằng nhau: ca 24 giờ)
  break_start TEXT, break_end TEXT, break_minutes INTEGER NOT NULL DEFAULT 0,
  work_units REAL NOT NULL DEFAULT 1,                          -- số công của ca
  late_grace INTEGER NOT NULL DEFAULT 0, early_grace INTEGER NOT NULL DEFAULT 0,
  color TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_shift_code ON att_shifts(code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS att_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  manager_id INTEGER, schedule_only INTEGER NOT NULL DEFAULT 0,  -- 1: thành viên chỉ có ca ở ngày được phân (không mặc định ca hành chính)
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS att_group_members (
  group_id INTEGER NOT NULL REFERENCES att_groups(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0,
  PRIMARY KEY (group_id, user_id));
CREATE INDEX IF NOT EXISTS idx_att_gm_user ON att_group_members(user_id);

CREATE TABLE IF NOT EXISTS att_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, date TEXT NOT NULL, shift_id INTEGER, is_off INTEGER NOT NULL DEFAULT 0,
  group_id INTEGER, status TEXT NOT NULL DEFAULT 'draft',      -- draft | published
  note TEXT, published_at TEXT, published_by INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_sched_user_date ON att_schedules(user_id, date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_att_sched_date ON att_schedules(date);

CREATE TABLE IF NOT EXISTS att_punches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, ts TEXT NOT NULL, kind TEXT,        -- in | out | NULL (máy chấm công không phân biệt)
  source TEXT NOT NULL DEFAULT 'web',                           -- web | device
  ip TEXT, device TEXT, user_agent TEXT, import_id INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_punch_user_ts ON att_punches(user_id, ts) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_att_punch_ts ON att_punches(ts);

CREATE TABLE IF NOT EXISTS att_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, file_name TEXT, total INTEGER, imported INTEGER, duplicates INTEGER, errors INTEGER,
  error_json TEXT, date_from TEXT, date_to TEXT, created_by INTEGER, created_at TEXT);

CREATE TABLE IF NOT EXISTS att_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL,
  kind TEXT NOT NULL,                                            -- forgot | wrong | business | other
  check_in TEXT, check_out TEXT, reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER, decided_by INTEGER, decided_at TEXT, decision_note TEXT, cancelled_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_corr_user ON att_corrections(user_id, date);
CREATE INDEX IF NOT EXISTS idx_att_corr_approver ON att_corrections(approver_id, status);

CREATE TABLE IF NOT EXISTS att_overtime (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, hours REAL NOT NULL,
  reason TEXT, status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER, warnings TEXT,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_ot_user ON att_overtime(user_id, date);
CREATE INDEX IF NOT EXISTS idx_att_ot_approver ON att_overtime(approver_id, status);

CREATE TABLE IF NOT EXISTS att_swaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL, target_id INTEGER NOT NULL, date TEXT NOT NULL, target_date TEXT NOT NULL,
  group_id INTEGER, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_swap_req ON att_swaps(requester_id, status);

CREATE TABLE IF NOT EXISTS att_timesheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open',                           -- open | locked (đã chốt) | approved (đã duyệt)
  locked_by INTEGER, locked_at TEXT, approved_by INTEGER, approved_at TEXT,
  unlocked_by INTEGER, unlocked_at TEXT, unlock_reason TEXT, note TEXT, snapshot TEXT,
  created_at TEXT, updated_at TEXT);

CREATE TABLE IF NOT EXISTS att_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_hist ON att_history(entity, entity_id);
`,
  }, {
    // Đợt 3: chấm công theo vị trí, ca mở, không sẵn sàng, khóa phân ca, làm thêm giờ (quy đổi, hệ số, giờ thực tế),
    // chấm công hộ, xác nhận bảng công, duyệt bảng công nhiều cấp
    id: '002_dot3',
    sql: `
ALTER TABLE att_punches ADD COLUMN lat REAL;
ALTER TABLE att_punches ADD COLUMN lng REAL;
ALTER TABLE att_punches ADD COLUMN accuracy REAL;
ALTER TABLE att_punches ADD COLUMN location_id INTEGER;
ALTER TABLE att_punches ADD COLUMN distance REAL;
ALTER TABLE att_punches ADD COLUMN method TEXT;                -- ip | gps | ip_gps | none | proxy

CREATE TABLE IF NOT EXISTS att_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT, lat REAL NOT NULL, lng REAL NOT NULL,
  radius INTEGER NOT NULL DEFAULT 150, active INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS att_punch_policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, target_id INTEGER NOT NULL,   -- group | user
  mode TEXT NOT NULL, location_ids TEXT, note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_policy ON att_punch_policies(scope, target_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS att_open_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER NOT NULL, date TEXT NOT NULL, shift_id INTEGER NOT NULL,
  slots INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'open',          -- open | filled | cancelled
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_open_date ON att_open_shifts(group_id, date);
CREATE TABLE IF NOT EXISTS att_open_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, open_id INTEGER NOT NULL, user_id INTEGER NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_claim_open ON att_open_claims(open_id, status);
CREATE TABLE IF NOT EXISTS att_unavailability (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
  from_time TEXT, to_time TEXT, reason TEXT, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_unav_user ON att_unavailability(user_id, from_date);
CREATE TABLE IF NOT EXISTS att_schedule_locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER, from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER);

ALTER TABLE att_overtime ADD COLUMN comp_mode TEXT NOT NULL DEFAULT 'pay';   -- pay | comp | both | choice
ALTER TABLE att_overtime ADD COLUMN comp_choice TEXT;                        -- pay | comp (khi người lao động chọn)
ALTER TABLE att_overtime ADD COLUMN day_type TEXT;                           -- normal | weekend | holiday
ALTER TABLE att_overtime ADD COLUMN night_hours REAL;
ALTER TABLE att_overtime ADD COLUMN actual_start TEXT;
ALTER TABLE att_overtime ADD COLUMN actual_end TEXT;
ALTER TABLE att_overtime ADD COLUMN actual_hours REAL;
ALTER TABLE att_overtime ADD COLUMN actual_status TEXT;                      -- NULL | declared | confirmed
ALTER TABLE att_overtime ADD COLUMN actual_note TEXT;
ALTER TABLE att_overtime ADD COLUMN actual_by INTEGER;
ALTER TABLE att_overtime ADD COLUMN actual_at TEXT;
ALTER TABLE att_overtime ADD COLUMN actual_check TEXT;                       -- JSON: đối chiếu dữ liệu chấm công
ALTER TABLE att_overtime ADD COLUMN comp_hours REAL;
ALTER TABLE att_overtime ADD COLUMN comp_grant_id INTEGER;
ALTER TABLE att_overtime ADD COLUMN revoked_reason TEXT;

CREATE TABLE IF NOT EXISTS att_confirmations (
  month TEXT NOT NULL, user_id INTEGER NOT NULL, status TEXT NOT NULL,       -- agree | comment
  comment TEXT, summary TEXT, response TEXT, responded_by INTEGER, responded_at TEXT,
  reminded_at TEXT, remind_count INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT, PRIMARY KEY (month, user_id));
CREATE TABLE IF NOT EXISTS att_confirm_reminders (month TEXT NOT NULL, user_id INTEGER NOT NULL, reminded_at TEXT, remind_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (month, user_id));
ALTER TABLE att_timesheets ADD COLUMN confirm_deadline TEXT;
ALTER TABLE att_timesheets ADD COLUMN confirm_requested_at TEXT;
ALTER TABLE att_timesheets ADD COLUMN confirm_requested_by INTEGER;
ALTER TABLE att_timesheets ADD COLUMN returned_by INTEGER;
ALTER TABLE att_timesheets ADD COLUMN returned_at TEXT;
ALTER TABLE att_timesheets ADD COLUMN return_reason TEXT;
CREATE TABLE IF NOT EXISTS att_sheet_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, level TEXT NOT NULL, department_id INTEGER, user_id INTEGER,
  note TEXT, created_at TEXT, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_sheet_appr ON att_sheet_approvals(month, level);
`,
  }],

  seed(ctx) {
    const { db, settings, rbac } = ctx;
    const t = ctx.now();
    SEED_SHIFTS.forEach((s, i) => {
      if (db.get('SELECT 1 FROM att_shifts WHERE code = ? AND deleted_at IS NULL', s.code)) return;
      db.insert('att_shifts', { break_start: null, break_end: null, break_minutes: 0, late_grace: 0, early_grace: 0, is_default: 0, ...s, active: 1, sort_order: i, created_at: t, updated_at: t });
    });
    for (const [k, v] of Object.entries(SETTING_DEFAULTS)) if (settings.get(k, null) === null) settings.set(k, v);
    // Nhóm “Tổ Bảo vệ” trực 24/24: nhân sự có support_kind = 'guard'
    const guards = db.all(`SELECT id FROM users WHERE support_kind = 'guard' AND status = 'active' AND deleted_at IS NULL ORDER BY sort_order, full_name`).map((r) => r.id);
    if (guards.length && !db.get(`SELECT 1 FROM att_groups WHERE deleted_at IS NULL AND name LIKE 'Tổ Bảo vệ%'`)) {
      const mgr = rbac.directManagerOf(guards[0]) || rbac.deptHeadOf(guards[0]) || null;
      const gid = db.insert('att_groups', {
        name: 'Tổ Bảo vệ (lịch trực 24/24)', manager_id: mgr, schedule_only: 1, created_at: t, updated_at: t,
        description: 'Lịch làm việc Bảo vệ: phân ca ngày/đêm/24 giờ (thay “Lịch làm việc Bảo vệ” trên Base Schedule). Thành viên chỉ có ca ở những ngày được phân.',
      });
      guards.forEach((uid, i) => db.run('INSERT OR IGNORE INTO att_group_members (group_id, user_id, sort_order) VALUES (?, ?, ?)', gid, uid, i));
    }
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.attendanceService = svc;
    const { db, entities } = ctx;
    const corr = (id) => db.get('SELECT * FROM att_corrections WHERE id = ? AND deleted_at IS NULL', id);
    entities.register('attendance_correction', {
      canView: (user, id) => { const c = corr(id); return !!c && (c.user_id === user.id || c.approver_id === user.id || svc.canViewUser(user, c.user_id)); },
      canAttach: (user, id) => { const c = corr(id); return !!c && (c.user_id === user.id || c.approver_id === user.id); },
      title: (id) => { const c = corr(id); return c ? `Đề xuất chấm công ${svc.nameOf(c.user_id)} ngày ${svc.fmtD(c.date)}` : `Đề xuất chấm công #${id}`; },
      link: (id) => `/attendance/requests?type=correction&open=${id}`,
      watchers: (id) => { const c = corr(id); return c ? [c.user_id, c.approver_id] : []; },
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); buildExtRoutes(r, ctx); },

  /**
   * Bàn giao khi nhân sự nghỉ/điều chuyển: chuyển các đề xuất ĐANG CHỜ người `from` duyệt (chấm công, làm thêm giờ, đổi ca)
   * sang người `to` (bỏ qua đề xuất của chính người `to`). dryRun: chỉ đếm.
   */
  async handover(ctx, { from, to, dryRun = false, actor = null } = {}) {
    const { db } = ctx;
    const svc = ctx.attendanceService || makeService(ctx);
    from = Number(from); to = Number(to);
    const label = 'Đề xuất chấm công, làm thêm giờ, đổi ca đang chờ duyệt';
    if (!from || !to || from === to) return { label, count: 0 };
    const corr = db.all(`SELECT id, user_id, date FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ? AND user_id <> ?`, from, to);
    const ot = db.all(`SELECT id, user_id, date FROM att_overtime WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ? AND user_id <> ?`, from, to);
    const sw = db.all(`SELECT id, requester_id AS user_id, date FROM att_swaps WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ? AND requester_id <> ? AND target_id <> ?`, from, to, to);
    const count = corr.length + ot.length + sw.length;
    if (dryRun || !count) return { label, count };
    const actorId = actor && typeof actor === 'object' ? actor.id : (Number(actor) || null);
    const t = ctx.now();
    const text = `chuyển người duyệt từ ${svc.nameOf(from)} sang ${svc.nameOf(to)} (bàn giao công việc)`;
    db.tx(() => {
      for (const [table, entity, rows] of [['att_corrections', 'correction', corr], ['att_overtime', 'overtime', ot], ['att_swaps', 'swap', sw]]) {
        for (const x of rows) { db.run(`UPDATE ${table} SET approver_id = ?, updated_at = ? WHERE id = ?`, to, t, x.id); svc.hist(entity, x.id, actorId, 'handover', text); }
      }
    });
    ctx.notify.send([to], { type: 'attendance.handover', title: `Bàn giao: ${count} đề xuất chấm công, làm thêm, đổi ca chờ bạn duyệt`, body: `Nhận từ ${svc.nameOf(from)}`, link: '/attendance/requests?scope=approve', actorId });
    return { label, count };
  },

  summary(ctx, user) {
    const svc = ctx.attendanceService;
    if (!svc) return null;
    const { db } = ctx;
    const st = svc.currentShiftState(user.id);
    const d = st.day;
    const hm = (ts) => (ts ? ts.slice(11, 16) : '');
    let value; let tone; let label;
    if (d.check_in) {
      value = `Vào ca lúc ${hm(d.check_in)}`;
      tone = d.late_minutes ? 'orange' : 'green';
      label = `Hôm nay${d.shift ? ` — ${d.shift.name}` : ''}${d.late_minutes ? ` (muộn ${d.late_minutes} phút)` : ''}${d.check_out ? `, ra ca ${hm(d.check_out)}` : ''}`;
    } else if (['leave', 'business', 'leave_business'].includes(d.status)) {
      value = svc.DAY_STATUS[d.status]; tone = 'cyan'; label = 'Hôm nay';
    } else if (d.shift) {
      value = 'Chưa chấm công'; tone = d.status === 'ongoing' ? 'red' : 'orange'; label = `Hôm nay — ${d.shift.name} ${d.shift.start_time}–${d.shift.end_time}`;
    } else {
      value = 'Chưa chấm công'; tone = 'cyan'; label = 'Hôm nay — không có ca làm việc';
    }
    const corrN = db.value(`SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?`, user.id);
    const otN = db.value(`SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?`, user.id);
    const swN = db.value(`SELECT COUNT(*) FROM att_swaps WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?`, user.id);
    const cards = [
      { label, value, link: '/attendance', tone, icon: 'clock' },
      { label: 'Đề xuất chấm công chờ tôi duyệt', value: corrN, link: '/attendance/requests?type=correction&scope=approve', tone: corrN ? 'orange' : 'green', icon: 'user-check' },
    ];
    // Giờ làm thêm thực tế chờ tôi xác nhận; bảng công chờ tôi duyệt (cấp hiện tại)
    const actN = db.value(`SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND actual_status = 'declared' AND approver_id = ?`, user.id) || 0;
    if (actN) cards.push({ label: 'Giờ làm thêm thực tế chờ tôi xác nhận', value: actN, link: '/attendance/requests?type=overtime&scope=approve&actual=declared', tone: 'orange', icon: 'clock' });
    try {
      for (const sh of db.all(`SELECT month FROM att_timesheets WHERE status = 'locked' ORDER BY month DESC LIMIT 3`)) {
        const st = svc.approvalState(sh.month, user);
        if (st.can.approve) cards.push({ label: `Bảng công tháng ${sh.month.slice(5, 7)}/${sh.month.slice(0, 4)} chờ tôi duyệt`, value: 1, link: `/attendance/timesheet?month=${sh.month}`, tone: 'red', icon: 'check-square' });
      }
    } catch (e) { console.error('[attendance] summary:', e.message); }
    const lists = [];
    if (corrN + otN + swN) {
      const items = [
        ...db.all(`SELECT c.id, c.date, c.kind, u.full_name FROM att_corrections c JOIN users u ON u.id = c.user_id WHERE c.deleted_at IS NULL AND c.status = 'pending' AND c.approver_id = ? ORDER BY c.id LIMIT 8`, user.id)
          .map((c) => ({ title: `${c.full_name} — đề xuất chấm công ngày ${svc.fmtD(c.date)}`, subtitle: svc.CORR_KINDS[c.kind], link: `/attendance/requests?type=correction&open=${c.id}`, badge: 'Chấm công', badgeColor: 'orange' })),
        ...db.all(`SELECT o.id, o.date, o.hours, u.full_name FROM att_overtime o JOIN users u ON u.id = o.user_id WHERE o.deleted_at IS NULL AND o.status = 'pending' AND o.approver_id = ? ORDER BY o.id LIMIT 8`, user.id)
          .map((o) => ({ title: `${o.full_name} — làm thêm ${svc.fmtN(o.hours)} giờ ngày ${svc.fmtD(o.date)}`, link: `/attendance/requests?type=overtime&open=${o.id}`, badge: 'Làm thêm', badgeColor: 'violet' })),
        ...db.all(`SELECT s.id, s.date, a.full_name, b.full_name AS target_name FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id WHERE s.deleted_at IS NULL AND s.status = 'pending' AND s.approver_id = ? ORDER BY s.id LIMIT 8`, user.id)
          .map((s) => ({ title: `${s.full_name} ↔ ${s.target_name} — đổi ca ngày ${svc.fmtD(s.date)}`, link: `/attendance/requests?type=swap&open=${s.id}`, badge: 'Đổi ca', badgeColor: 'blue' })),
      ];
      lists.push({ title: `Chấm công – Phân ca: chờ tôi duyệt (${corrN + otN + swN})`, link: '/attendance/requests?scope=approve', icon: 'clock', emptyText: 'Không có đề xuất chờ duyệt', items: items.slice(0, 12) });
    }
    return { cards, lists };
  },
};
