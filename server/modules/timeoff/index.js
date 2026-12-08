'use strict';
/**
 * Module NGHỈ PHÉP – CÔNG TÁC (thay Base Timeoff):
 *  loại nghỉ/vắng cấu hình được; đơn nghỉ theo buổi, tự tính số ngày làm việc; kiểm tra thời hạn nộp trước,
 *  nghỉ đột xuất (nộp sau ≤ 03 ngày làm việc kể từ ngày trở lại), trùng đơn, quỹ phép năm; luồng duyệt theo
 *  thời lượng (QĐ 09/QĐ-BQLDA-HCTH); quỹ phép năm (BLLĐ Điều 113–114); lịch vắng mặt; báo cáo người × tháng × loại.
 *
 * Đợt 3: nghỉ theo giờ; chính sách quỹ phép (cấp đầu năm / cộng dồn hằng tháng, trần phép tồn); thứ tự trừ quỹ cấu hình được
 *  (phép tồn còn hạn, phép năm, nghỉ bù) lưu phân bổ theo đơn; quỹ nghỉ bù (từ làm thêm giờ — module Chấm công gọi
 *  ctx.timeoffService.upsertCompGrant / revokeCompGrant); nhật ký biến động phép; khóa đơn theo kỳ chốt công;
 *  lịch tổng quan nhân sự; mẫu in đơn .docx; giới hạn theo loại; sự kiện timeoff.approved; hook bàn giao (handover).
 *
 * Hàm liên module (module Đánh giá KPI dùng):
 *   require('.../timeoff').leaveSummary(ctx, userId, from, to)
 *     → { byType: { [code]: days }, nonWorkingDays, businessDays, calendarWorkingDays, actualWorkingDays }
 *   (chỉ đơn đã duyệt, cắt theo khoảng from..to dạng YYYY-MM-DD, đơn vị ngày, 0,5 cho nửa buổi)
 */
const { makeService, PERM } = require('./service');
const { buildRoutes } = require('./routes');
const { buildExtRoutes } = require('./ext-routes');

const NOTE_PN = 'Mâu thuẫn quy định: Nội quy cơ quan (QĐ 14/QĐ-BQLDA-HCTH, Điều 5 khoản 1) yêu cầu nộp đơn trước ít nhất 03 ngày làm việc; '
  + 'Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii)) ghi phê duyệt trước ít nhất 01 ngày làm việc. '
  + 'Hệ thống đang áp dụng 03 ngày (mức chặt hơn). Phòng HCTH điều chỉnh “Số ngày làm việc phải nộp trước” khi Ban Giám đốc thống nhất.';

const SEED_TYPES = [
  { code: 'PN', name: 'Nghỉ phép năm', kind: 'leave', paid: 1, deduct_annual: 1, fund_mode: 'pool', allow_hourly: 1, counts_as_working: 0, require_attachment: 0, advance_days: 3,
    approver_rule: 'duration', allow_urgent: 1, color: 'green', note: NOTE_PN,
    description: 'Trừ vào quỹ phép năm (BLLĐ 2019 Điều 113–114). Không tính là ngày làm việc thực tế (QĐ 09, Quy chế Điều 9 khoản 2.a).' },
  { code: 'VR', name: 'Nghỉ việc riêng hưởng lương', kind: 'leave', paid: 1, deduct_annual: 0, counts_as_working: 0, require_attachment: 1, advance_days: 1,
    approver_rule: 'duration', allow_urgent: 1, max_days: 3, color: 'cyan',
    description: 'BLLĐ 2019 Điều 115 khoản 1: kết hôn 03 ngày; con đẻ, con nuôi kết hôn 01 ngày; cha, mẹ (đẻ, nuôi) của mình hoặc của vợ/chồng chết, vợ/chồng chết, con chết 03 ngày. Nộp đơn kèm giấy tờ liên quan (Nội quy Điều 5 khoản 3).',
    note: 'Không tính là ngày làm việc thực tế (Quy chế QĐ 09, Điều 9 khoản 2.a).' },
  { code: 'KL', name: 'Nghỉ không hưởng lương', kind: 'leave', paid: 0, deduct_annual: 0, counts_as_working: 0, require_attachment: 0, advance_days: 1,
    approver_rule: 'director', allow_urgent: 0, color: 'gray',
    description: 'Chỉ xem xét trong trường hợp đặc biệt; đơn nêu rõ lý do và được Giám đốc phê duyệt bằng văn bản (Nội quy cơ quan, Điều 5 khoản 4).' },
  { code: 'OM', name: 'Nghỉ ốm đau (hưởng chế độ BHXH)', kind: 'leave', paid: 0, deduct_annual: 0, counts_as_working: 0, require_attachment: 1, advance_days: 0,
    approver_rule: 'duration', allow_urgent: 1, color: 'orange',
    description: 'Thông báo lãnh đạo trực tiếp và Phòng HCTH ngay trong ngày đầu nghỉ; nộp giấy tờ của cơ sở y tế khi trở lại làm việc (Nội quy Điều 5 khoản 2). Không tính là ngày làm việc thực tế (Điều 9 khoản 2.d).' },
  { code: 'TS', name: 'Nghỉ thai sản', kind: 'leave', paid: 0, deduct_annual: 0, counts_as_working: 0, require_attachment: 1, advance_days: 0,
    approver_rule: 'duration', allow_urgent: 1, color: 'violet',
    description: 'Hưởng chế độ thai sản theo Luật BHXH. Không tính là ngày làm việc thực tế (Quy chế QĐ 09, Điều 9 khoản 2.c).' },
  { code: 'HT', name: 'Đi học tập trung (không được phân công)', kind: 'leave', paid: 1, deduct_annual: 0, counts_as_working: 0, require_attachment: 1, advance_days: 3,
    approver_rule: 'director', allow_urgent: 0, color: 'gray',
    description: 'Tham gia chương trình học hệ tập trung, không được cấp có thẩm quyền phân công, đã bàn giao nhiệm vụ: KHÔNG tính ngày làm việc thực tế (Điều 9 khoản 2.b). Được cử đi học theo phân công → dùng loại “Đi họp, công tác”.' },
  { code: 'CT', name: 'Đi họp, công tác bên ngoài cơ quan', kind: 'business', paid: 1, deduct_annual: 0, counts_as_working: 1, require_attachment: 0, advance_days: 0,
    approver_rule: 'dept_head', allow_urgent: 1, color: 'blue',
    description: 'Thực hiện nhiệm vụ ngoài trụ sở theo Lịch công tác tuần, văn bản phân công hoặc chỉ đạo; đăng ký và được Phụ trách phòng phê duyệt thì không bị trừ điểm (QĐ 09, Điều 4 khoản 1.a(iv)); thông báo Phòng HCTH theo dõi (Nội quy Điều 4 khoản 3). TÍNH là ngày làm việc thực tế.' },
  { code: 'NB', name: 'Nghỉ bù', kind: 'leave', paid: 1, deduct_annual: 0, fund_mode: 'comp', allow_hourly: 1, counts_as_working: 0, require_attachment: 0, advance_days: 1,
    approver_rule: 'duration', allow_urgent: 1, color: 'orange',
    description: 'Nghỉ bù thời gian làm thêm giờ / làm việc ngày nghỉ theo chỉ đạo; trừ quỹ nghỉ bù (cộng từ giờ làm thêm đã duyệt chọn hình thức nghỉ bù, module Chấm công).',
    note: 'Quy chế QĐ 09 Điều 9 chưa nêu rõ nghỉ bù; mặc định KHÔNG tính ngày làm việc thực tế — Phòng HCTH xác nhận và điều chỉnh nếu cần.' },
];

/** Tổng hợp nghỉ/vắng đã duyệt (dùng cho module Đánh giá KPI). */
function leaveSummary(ctx, userId, from, to) {
  const svc = ctx.timeoffService || makeService(ctx);
  return svc.leaveSummary(userId, from, to);
}
/** Quỹ phép năm của một người (dùng cho module Hồ sơ nhân sự). */
function balanceOf(ctx, userId, year) {
  const svc = ctx.timeoffService || makeService(ctx);
  return svc.balance(userId, year);
}

module.exports = {
  id: 'timeoff',
  name: 'Nghỉ phép – Công tác',
  icon: 'umbrella',
  order: 30,
  nav: [{ path: '/timeoff', label: 'Nghỉ phép – Công tác', icon: 'umbrella', order: 30 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý nghỉ phép: loại nghỉ, quỹ phép toàn cơ quan, hủy đơn sai sót (Phòng HCTH)' },
    { code: PERM.viewAll, name: 'Xem toàn bộ đơn nghỉ phép – công tác và báo cáo toàn cơ quan' },
    { code: PERM.period, name: 'Tạo, sửa, duyệt, hủy đơn thuộc tháng đã chốt bảng công (mở khóa kỳ chốt công)' },
  ],
  roleDefaults: {
    director: [PERM.viewAll],
    hr: [PERM.manage, PERM.viewAll, PERM.period],
    manager: [], clerk: [], staff: [],
  },
  leaveSummary,
  balanceOf,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS to_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT, note TEXT,
  kind TEXT NOT NULL DEFAULT 'leave',
  paid INTEGER NOT NULL DEFAULT 1,
  deduct_annual INTEGER NOT NULL DEFAULT 0,
  counts_as_working INTEGER NOT NULL DEFAULT 0,
  require_attachment INTEGER NOT NULL DEFAULT 0,
  advance_days INTEGER NOT NULL DEFAULT 0,
  approver_rule TEXT NOT NULL DEFAULT 'duration',
  approver_user_id INTEGER,
  allow_urgent INTEGER NOT NULL DEFAULT 1,
  max_days REAL,
  color TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS to_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER,
  type_id INTEGER NOT NULL, type_code TEXT NOT NULL, type_name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'leave',
  paid INTEGER NOT NULL DEFAULT 1, deduct_annual INTEGER NOT NULL DEFAULT 0, counts_as_working INTEGER NOT NULL DEFAULT 0,
  from_date TEXT NOT NULL, from_part TEXT NOT NULL DEFAULT 'full', to_date TEXT NOT NULL, to_part TEXT NOT NULL DEFAULT 'full',
  days REAL NOT NULL DEFAULT 0, return_date TEXT,
  is_urgent INTEGER NOT NULL DEFAULT 0, urgent_deadline TEXT,
  reason TEXT, location TEXT, handover_user_id INTEGER, handover_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  approver_id INTEGER, approver_level TEXT, approver_basis TEXT,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT, self_registered INTEGER NOT NULL DEFAULT 0,
  cancelled_by INTEGER, cancelled_at TEXT, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_req_user ON to_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_to_req_approver ON to_requests(approver_id, status);
CREATE INDEX IF NOT EXISTS idx_to_req_dates ON to_requests(from_date, to_date);

CREATE TABLE IF NOT EXISTS to_request_days (
  request_id INTEGER NOT NULL REFERENCES to_requests(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, date TEXT NOT NULL, part TEXT NOT NULL DEFAULT 'full', portion REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (request_id, date));
CREATE INDEX IF NOT EXISTS idx_to_days_user ON to_request_days(user_id, date);
CREATE INDEX IF NOT EXISTS idx_to_days_date ON to_request_days(date);

CREATE TABLE IF NOT EXISTS to_balances (
  user_id INTEGER NOT NULL, year INTEGER NOT NULL,
  base_override REAL, carried_over REAL NOT NULL DEFAULT 0, adjustment REAL NOT NULL DEFAULT 0, note TEXT,
  updated_by INTEGER, updated_at TEXT, PRIMARY KEY (user_id, year));

CREATE TABLE IF NOT EXISTS to_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_hist ON to_history(request_id);
`,
  }, {
    // Ủy quyền duyệt đơn (lịch sử “thay mặt”, người được ủy quyền đã duyệt thay)
    id: '002_uy_quyen',
    sql: `
ALTER TABLE to_history ADD COLUMN on_behalf_of INTEGER;
ALTER TABLE to_requests ADD COLUMN decided_on_behalf_of INTEGER;
`,
  }, {
    // Đợt 3: nghỉ theo giờ, quỹ phép nhiều nguồn (phân bổ theo đơn), nghỉ bù, nhật ký biến động, mẫu in .docx, giới hạn theo loại
    id: '003_quy_phep_dot3',
    sql: `
ALTER TABLE to_types ADD COLUMN allow_hourly INTEGER NOT NULL DEFAULT 0;
ALTER TABLE to_types ADD COLUMN fund_mode TEXT NOT NULL DEFAULT 'none';      -- none | pool (theo thứ tự trừ) | comp (chỉ nghỉ bù)
ALTER TABLE to_types ADD COLUMN max_per_month INTEGER;                       -- số đơn tối đa mỗi tháng (NULL: không giới hạn)
ALTER TABLE to_types ADD COLUMN late_policy TEXT NOT NULL DEFAULT 'block';   -- nộp muộn: block (chặn) | warn (chỉ cảnh báo)
ALTER TABLE to_requests ADD COLUMN unit TEXT NOT NULL DEFAULT 'day';         -- day | hour
ALTER TABLE to_requests ADD COLUMN from_time TEXT;
ALTER TABLE to_requests ADD COLUMN to_time TEXT;
ALTER TABLE to_requests ADD COLUMN hours REAL;
ALTER TABLE to_requests ADD COLUMN fund_mode TEXT NOT NULL DEFAULT 'none';
ALTER TABLE to_requests ADD COLUMN is_late INTEGER NOT NULL DEFAULT 0;
ALTER TABLE to_request_days ADD COLUMN from_time TEXT;
ALTER TABLE to_request_days ADD COLUMN to_time TEXT;
ALTER TABLE to_request_days ADD COLUMN hours REAL;
UPDATE to_types SET fund_mode = 'pool' WHERE deduct_annual = 1;
UPDATE to_types SET fund_mode = 'comp', deduct_annual = 0, allow_hourly = 1 WHERE code = 'NB';
UPDATE to_types SET allow_hourly = 1 WHERE code = 'PN';
UPDATE to_requests SET fund_mode = 'pool' WHERE deduct_annual = 1;
UPDATE to_types SET note = substr(note, instr(note, 'Mâu thuẫn')) WHERE note LIKE '%Mâu thuẫn quy định%' AND instr(note, 'Mâu thuẫn') > 1;

CREATE TABLE IF NOT EXISTS to_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  fund TEXT NOT NULL,                     -- carried | annual | comp
  ref_year INTEGER, grant_id INTEGER, days REAL NOT NULL DEFAULT 0, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_alloc_req ON to_allocations(request_id);
CREATE INDEX IF NOT EXISTS idx_to_alloc_user ON to_allocations(user_id, fund, ref_year);

CREATE TABLE IF NOT EXISTS to_comp_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  source_type TEXT NOT NULL, source_id INTEGER, work_date TEXT NOT NULL,
  hours REAL NOT NULL DEFAULT 0, days REAL NOT NULL DEFAULT 0, expires_on TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'active',  -- active | revoked
  revoked_at TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_comp_user ON to_comp_grants(user_id, status);
CREATE INDEX IF NOT EXISTS idx_to_comp_src ON to_comp_grants(source_type, source_id);

CREATE TABLE IF NOT EXISTS to_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, year INTEGER, fund TEXT NOT NULL, kind TEXT NOT NULL,
  days REAL NOT NULL DEFAULT 0, hours REAL, request_id INTEGER, grant_id INTEGER, period TEXT, note TEXT,
  actor_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_ledger_user ON to_ledger(user_id, year);
CREATE INDEX IF NOT EXISTS idx_to_ledger_kind ON to_ledger(kind, year);

CREATE TABLE IF NOT EXISTS to_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  type_codes TEXT,                        -- JSON: mã loại áp dụng (rỗng: mọi loại)
  file_id INTEGER NOT NULL, placeholders TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
`,
  }],

  seed(ctx) {
    const t = ctx.now();
    SEED_TYPES.forEach((x, i) => {
      if (ctx.db.get('SELECT 1 FROM to_types WHERE code = ?', x.code)) return;
      ctx.db.insert('to_types', { max_days: null, note: null, ...x, active: 1, sort_order: i, created_at: t, updated_at: t });
    });
    if (ctx.settings.get('timeoff.annual_base', null) === null) ctx.settings.set('timeoff.annual_base', 12);
    if (ctx.settings.get('timeoff.seniority_step_years', null) === null) ctx.settings.set('timeoff.seniority_step_years', 5);
    if (ctx.settings.get('timeoff.urgent_late_days', null) === null) ctx.settings.set('timeoff.urgent_late_days', 3);
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.timeoffService = svc;
    ctx.entities.register('timeoff_request', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canView(user, svc.get(id)),
      canAttach: (user, id) => {
        const r = svc.get(id);
        return !!r && (r.user_id === user.id || r.created_by === user.id || r.approver_id === user.id || svc.canManage(user) || svc.isDelegateFor(user, r));
      },
      canDeleteFile: (user, id) => svc.canManage(user),
      title: (id) => { const r = svc.get(id); return r ? `${svc.nameOf(r.user_id)} – ${r.type_name}` : `Đơn #${id}`; },
      link: (id) => `/timeoff/${id}`,
      watchers: (id) => { const r = svc.get(id); return r ? [r.user_id, r.approver_id, r.handover_user_id].filter(Boolean) : []; },
    });
    // Mẫu in đơn .docx: mọi người dùng tải được mẫu đang dùng; chỉ Phòng HCTH quản lý
    ctx.entities.register('timeoff_template', {
      canView: () => true,
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => { const t = ctx.db.get('SELECT name FROM to_templates WHERE id = ?', id); return t ? `Mẫu in đơn: ${t.name}` : `Mẫu in đơn #${id}`; },
      link: () => '/timeoff/templates',
      watchers: () => [],
    });

    // Lập phân bổ quỹ cho đơn cũ; đồng bộ cấp/cộng dồn phép năm (nhật ký biến động) khi khởi động
    try { const n = svc.ensureAllocations(); if (n) console.log(`[timeoff] Đã lập phân bổ quỹ phép cho ${n} đơn cũ`); } catch (e) { console.error('[timeoff] Phân bổ đơn cũ:', e.message); }
    try { svc.runAccrual(); } catch (e) { console.error('[timeoff] Đồng bộ cấp phép năm:', e.message); }
    // Tác vụ hằng ngày (00:15): ngày 01 hằng tháng cộng dồn phép (chính sách cộng dồn), ghi nhận phép tồn/nghỉ bù hết hạn
    ctx.scheduler.daily('timeoff.accrual', '00:15', () => {
      const r = svc.runAccrual();
      const x = svc.logExpirations();
      if (r.changed || x) console.log(`[timeoff] Cấp/cộng dồn phép năm ${r.year} (${r.mode}): ${r.changed} người; hết hạn: ${x} khoản`);
    });

    // Nhắc người duyệt các đơn còn chờ duyệt sắp đến ngày bắt đầu (08:05 các ngày làm việc)
    ctx.scheduler.daily('timeoff.pending_reminder', '08:05', () => {
      const td = ctx.today();
      if (!ctx.calendar.isWorkingDay(td)) return;
      const limit = ctx.calendar.addWorkingDays(td, 1);
      const rows = ctx.db.all(`SELECT r.*, u.full_name FROM to_requests r JOIN users u ON u.id = r.user_id
                               WHERE r.deleted_at IS NULL AND r.status = 'pending' AND r.from_date <= ?`, limit);
      for (const r of rows) {
        // Người duyệt + người đang được người duyệt ủy quyền
        svc.notifyApprover(r, r.approver_id, `Nhắc duyệt đơn: ${r.full_name} – ${r.type_name}`, `${svc.describe(r)} — đơn đang chờ bạn duyệt`, null, 'timeoff.remind');
      }
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx); buildExtRoutes(r, ctx); },

  /**
   * Bàn giao khi nhân sự nghỉ/điều chuyển: chuyển các đơn ĐANG CHỜ người `from` duyệt sang người `to`
   * (bỏ qua đơn của chính người `to` — tránh tự duyệt đơn của mình). dryRun: chỉ đếm.
   */
  async handover(ctx, { from, to, dryRun = false, actor = null } = {}) {
    const { db } = ctx;
    const svc = ctx.timeoffService || makeService(ctx);
    from = Number(from); to = Number(to);
    const label = 'Đơn nghỉ phép – công tác đang chờ duyệt';
    if (!from || !to || from === to) return { label, count: 0 };
    const rows = db.all(`SELECT * FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ? AND user_id <> ?`, from, to);
    if (dryRun) return { label, count: rows.length };
    const actorId = actor && typeof actor === 'object' ? actor.id : (Number(actor) || null);
    const t = ctx.now();
    db.tx(() => {
      for (const x of rows) {
        db.update('to_requests', x.id, {
          approver_id: to, approver_level: 'user', updated_at: t,
          approver_basis: `${x.approver_basis || ''}; bàn giao người duyệt từ ${svc.nameOf(from)} sang ${svc.nameOf(to)} ngày ${svc.fmtD(t.slice(0, 10))}`.replace(/^; /, ''),
        });
        svc.hist(x.id, actorId, 'handover', `chuyển người duyệt từ ${svc.nameOf(from)} sang ${svc.nameOf(to)} (bàn giao công việc)`);
      }
    });
    for (const x of rows) svc.notifyApprover({ ...x, approver_id: to }, to, `Bàn giao: đơn ${x.type_name.toLowerCase()} của ${svc.nameOf(x.user_id)} chờ bạn duyệt`, svc.describe(x), actorId, 'timeoff.handover');
    return { label, count: rows.length };
  },

  summary(ctx, user) {
    const svc = ctx.timeoffService;
    const { db } = ctx;
    const td = ctx.today();
    const ps = svc.principalsOf(user.id);
    const toApprove = db.value(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending'
                                AND (approver_id = ?${ps.length ? ` OR (user_id <> ? AND approver_id IN (${ps.map(() => '?').join(',')}))` : ''})`,
    user.id, ...(ps.length ? [user.id, ...ps] : []));
    const bal = svc.balance(user.id, Number(td.slice(0, 4)));
    const absent = db.all(`SELECT r.id, r.user_id, r.type_name, r.kind, r.location, d.part, u.full_name, dp.name AS department_name
                           FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id
                           LEFT JOIN departments dp ON dp.id = r.department_id
                           WHERE d.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL ORDER BY dp.sort_order, u.sort_order, u.full_name`, td);
    return {
      cards: [
        { label: 'Đơn nghỉ/công tác chờ tôi duyệt', value: toApprove, link: '/timeoff?scope=approve', tone: toApprove ? 'orange' : 'green', icon: 'umbrella' },
        { label: 'Phép năm còn lại của tôi', value: svc.fmtN(bal.remaining), link: '/timeoff/balances', tone: 'cyan', icon: 'calendar', kind: 'info' },
      ],
      lists: [{
        title: `Vắng mặt hôm nay (${absent.length})`, link: '/timeoff/calendar', icon: 'umbrella', emptyText: 'Hôm nay không có ai vắng mặt',
        items: absent.slice(0, 12).map((a) => ({
          title: a.full_name, link: svc.canView(user, svc.get(a.id)) ? `/timeoff/${a.id}` : '/timeoff/calendar',
          subtitle: `${a.department_name || ''}, ${a.type_name}${a.kind === 'business' && a.location ? ` – ${a.location}` : ''}`,
          badge: svc.PARTS[a.part], badgeColor: a.kind === 'business' ? 'blue' : 'orange',
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.timeoffService;
    const vis = svc.visibleWhere(user);
    return ctx.db.all(`SELECT r.*, u.full_name FROM to_requests r JOIN users u ON u.id = r.user_id
                       WHERE r.deleted_at IS NULL AND ${vis.where} AND (u.full_name LIKE ? OR r.reason LIKE ? OR r.location LIKE ? OR r.type_name LIKE ?)
                       ORDER BY r.id DESC LIMIT 10`, ...vis.params, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      .map((r) => ({ type: 'Nghỉ phép – Công tác', title: `${r.full_name} – ${r.type_name}`, subtitle: `${svc.describe(r)}, ${svc.STATUS[r.status]}`, link: `/timeoff/${r.id}` }));
  },
};
