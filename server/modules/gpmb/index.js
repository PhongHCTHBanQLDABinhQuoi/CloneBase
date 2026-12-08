'use strict';
/**
 * Module BỒI THƯỜNG – GIẢI PHÓNG MẶT BẰNG (hồ sơ hộ gia đình, cá nhân, tổ chức bị ảnh hưởng theo dự án).
 *
 * Căn cứ (ghi chú — cần Phòng HCTH, Tổ Pháp chế xác nhận văn bản hiện hành): Luật Đất đai 2024; Nghị định 88/2024/NĐ-CP
 * (bồi thường, hỗ trợ, tái định cư khi Nhà nước thu hồi đất); quy định của UBND Thành phố; QĐ 08/QĐ-BQLDA-HCTH (Phòng BT&PTQĐ:
 * kiểm đếm, lập phương án BT, HT, TĐC, chi trả phối hợp Phòng KH-TC, bàn giao mặt bằng sạch); quy trình công tác bồi thường
 * 21 bước đang dùng (docs/06-KHAO-SAT-THUC-TE-BASE.md).
 *
 * Chức năng: hồ sơ theo dự án (chọn dự án từ module Dự án đầu tư): mã hồ sơ, nhiều chủ sử dụng (CCCD, điện thoại là thông tin
 * nhạy cảm), địa chỉ giải tỏa, tờ, thửa, loại đất, diện tích thu hồi toàn phần/một phần, pháp lý, tài sản trên đất, Tổ phụ trách;
 * tiến trình theo bước (danh mục cấu hình được) + liên kết phiếu quy trình bồi thường (ctx.workflowService); phương án bồi thường
 * (đất, tài sản, hỗ trợ, thưởng tiến độ, tổng), quyết định phê duyệt, chi trả từng lần, tái định cư, bàn giao mặt bằng, cưỡng chế;
 * nhập danh sách từ Excel (xem trước, kiểm trùng tờ/thửa); báo cáo tiến độ GPMB theo dự án (xuất Excel, bảng tổng hợp trực quan).
 *
 * Quyền (kiểm trực tiếp user.perms.has — quản trị hệ thống không tự xem được thông tin người dân):
 *   gpmb.view (xem danh sách, tiến độ), gpmb.manage (cán bộ Phòng BT&PTQĐ, các Tổ: cập nhật trong phạm vi Tổ, xem CCCD/điện thoại),
 *   gpmb.finance (số tiền phương án, chi trả trong báo cáo tổng hợp).
 * Liên module: phát sự kiện 'gpmb.case.updated' (chỉ mã hồ sơ); ctx.gpmbService (thống kê theo dự án, không có thông tin người dân);
 * hook handover (hồ sơ đang phụ trách). Không tham gia tìm kiếm toàn cục.
 */
const C = require('./catalogs');
const { makeService } = require('./service');
const { buildRoutes } = require('./routes');
const { now } = require('../../core/http');

const P = C.PERM;

module.exports = {
  id: 'gpmb',
  name: 'Bồi thường – GPMB',
  icon: 'map-pin',
  order: 45,
  nav: [{ path: '/gpmb', label: 'Bồi thường – GPMB', icon: 'map-pin', order: 45, perm: P.view }],
  permissions: [
    { code: P.view, name: 'Xem hồ sơ bồi thường, GPMB và báo cáo tiến độ (không kèm CCCD, điện thoại, số tiền)' },
    { code: P.manage, name: 'Cán bộ bồi thường (Phòng BT&PTQĐ, các Tổ): thêm, cập nhật hồ sơ trong phạm vi Tổ phụ trách; xem CCCD, điện thoại người dân; nhập Excel' },
    { code: P.finance, name: 'Số liệu tài chính bồi thường: giá trị phương án, chi trả (Phòng KH-TC, Ban Giám đốc)' },
  ],
  roleDefaults: {
    director: [P.view, P.finance],
    gpmb_officer: [P.view, P.manage],
    ipm_finance: [P.view, P.finance],
    manager: [], hr: [], clerk: [], staff: [],
  },
  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS gpmb_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'household',
  house_no TEXT, street TEXT, quarter TEXT, ward TEXT,
  map_sheet TEXT, parcel_no TEXT, land_type TEXT, parcel_area REAL, recover_kind TEXT, recover_area REAL,
  legal_status TEXT, assets TEXT NOT NULL DEFAULT '[]', assets_note TEXT,
  team_dept_id INTEGER, officer_id INTEGER, workflow_job_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open', issue_type TEXT, issue_note TEXT, note TEXT,
  comp_land INTEGER, comp_assets INTEGER, comp_support INTEGER, comp_bonus INTEGER,
  plan_decision_no TEXT, plan_decision_date TEXT, plan_note TEXT,
  tdc_form TEXT, tdc_wish1 TEXT, tdc_wish2 TEXT, tdc_wish3 TEXT, tdc_status TEXT, tdc_decision_no TEXT, tdc_decision_date TEXT,
  tdc_handover_date TEXT, tdc_note TEXT,
  handover_status TEXT, handover_date TEXT, handover_record_no TEXT, handover_area REAL, handover_note TEXT,
  enforce INTEGER NOT NULL DEFAULT 0, enforce_decision_no TEXT, enforce_decision_date TEXT, enforce_date TEXT, enforce_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gpmb_case_code ON gpmb_cases(project_id, code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_gpmb_case_parcel ON gpmb_cases(project_id, map_sheet, parcel_no);
CREATE INDEX IF NOT EXISTS idx_gpmb_case_team ON gpmb_cases(team_dept_id, status);
CREATE INDEX IF NOT EXISTS idx_gpmb_case_officer ON gpmb_cases(officer_id, status);

CREATE TABLE IF NOT EXISTS gpmb_owners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL, full_name TEXT NOT NULL, role TEXT,
  id_number TEXT, phone TEXT, address TEXT, sort_order INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_gpmb_owner_case ON gpmb_owners(case_id);

CREATE TABLE IF NOT EXISTS gpmb_case_steps (
  case_id INTEGER NOT NULL, step_key TEXT NOT NULL, done_date TEXT, note TEXT, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (case_id, step_key));

CREATE TABLE IF NOT EXISTS gpmb_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL, pay_date TEXT NOT NULL, amount INTEGER NOT NULL,
  voucher_no TEXT, content TEXT, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gpmb_pay_case ON gpmb_payments(case_id);
`,
  }, {
    id: '002_roles',
    up(db) {
      for (const [code, name, desc] of [
        ['gpmb_officer', 'Cán bộ bồi thường, GPMB (Phòng BT&PTQĐ, các Tổ)', 'Phòng Bồi thường và Phát triển quỹ đất, các Tổ nghiệp vụ Bồi thường, Tổ Pháp chế: hồ sơ hộ dân, tiến trình, phương án, chi trả, bàn giao mặt bằng.'],
        ['ipm_finance', 'Kế hoạch – Tài chính dự án (Phòng KH-TC)', 'Phòng Kế hoạch – Tài chính: kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; số liệu chi trả bồi thường.'],
      ]) db.run('INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(code) DO NOTHING', code, name, desc, now());
    },
  }],

  /** Lần khởi tạo đầu: gán vai trò cán bộ bồi thường cho nhân sự Phòng BT&PTQĐ và các Tổ trực thuộc. */
  seed(ctx) {
    const { db, rbac } = ctx;
    const role = db.get("SELECT id FROM roles WHERE code = 'gpmb_officer'");
    const root = db.get("SELECT id FROM departments WHERE code = 'BTPTQD' AND deleted_at IS NULL");
    if (!role || !root) return;
    const depts = [...rbac.withDescendants([root.id])];
    const users = db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN (${depts.map(() => '?').join(',')})`, ...depts);
    for (const u of users) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', u.id, role.id);
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.gpmbModule = svc;
    ctx.gpmbService = svc.publicService;
    // Tệp hồ sơ (giấy tờ người dân): chỉ cán bộ trong phạm vi Tổ hoặc người có quyền tài chính xem, tải;
    // gắn tệp qua /api/gpmb/cases/:id/files (không qua đường tải lên chung để nhật ký không ghi tên tệp).
    ctx.entities.register('gpmb_case', {
      canView: (user, id) => { const c = svc.getCase(id); return !!c && (svc.canPII(user, c) || svc.has(user, P.finance)); },
      canComment: () => false,
      canAttach: () => false,
      canDeleteFile: (user, id) => { const c = svc.getCase(id); return !!c && svc.canEdit(user, c); },
      title: (id) => { const c = svc.getCase(id); return c ? `Hồ sơ GPMB ${c.code}` : `Hồ sơ GPMB #${id}`; },
      link: (id) => `/gpmb/cases/${id}`,
    });
  },

  routes(r, ctx) {
    const ID = /^\d+$/;
    for (const name of ['id', 'pid', 'fid']) r.param(name, (req, res, next, v) => (ID.test(v) ? next() : next('route')));
    buildRoutes(r, ctx, ctx.gpmbModule);
  },

  /** Tổng quan: chỉ số lượng và mã hồ sơ — không kèm tên, CCCD, điện thoại người dân. */
  summary(ctx, user) {
    const svc = ctx.gpmbModule;
    if (!svc || !svc.canView(user)) return null;
    const { db } = ctx;
    const cards = []; const lists = [];
    const mine = db.all("SELECT * FROM gpmb_cases WHERE deleted_at IS NULL AND officer_id = ? AND status IN ('open','blocked') ORDER BY updated_at DESC", user.id);
    if (mine.length) {
      const blocked = mine.filter((c) => c.status === 'blocked');
      cards.push({ label: 'Hồ sơ bồi thường tôi phụ trách đang thực hiện', value: mine.length, link: '/gpmb?officer=me', tone: 'cyan', icon: 'map-pin', kind: 'info' });
      if (blocked.length) cards.push({ label: 'Hồ sơ bồi thường vướng mắc (tôi phụ trách)', value: blocked.length, link: '/gpmb?officer=me&status=blocked', tone: 'orange', icon: 'alert' });
      const pm = svc.paidMap(mine.map((c) => c.id));
      const overdue = mine.filter((c) => svc.paymentOverdue(c, (pm.get(c.id) || {}).amount || 0));
      if (overdue.length) cards.push({ label: 'Hồ sơ đã duyệt phương án quá hạn chi trả', value: overdue.length, link: '/gpmb?officer=me&overdue=1', tone: 'red', icon: 'clock' });
      const sm = svc.stepMap(mine.map((c) => c.id));
      lists.push({
        title: 'Hồ sơ bồi thường tôi phụ trách', link: '/gpmb?officer=me', icon: 'map-pin', emptyText: 'Không có hồ sơ',
        items: mine.slice(0, 6).map((c) => {
          const pr = svc.progressOf(c, sm.get(c.id) || {});
          return { title: `Hồ sơ ${c.code}`, subtitle: pr.next_step ? `Bước tiếp theo: ${pr.next_step.no ? `${pr.next_step.no} ` : ''}${pr.next_step.name}` : 'Đã qua các bước', link: `/gpmb/cases/${c.id}`, badge: C.CASE_STATUS[c.status], badgeColor: c.status === 'blocked' ? 'orange' : 'blue' };
        }),
      });
    } else if (svc.has(user, P.finance)) {
      const s = svc.stats();
      if (s.overdue_payment) cards.push({ label: 'Hồ sơ bồi thường quá hạn chi trả', value: s.overdue_payment, link: '/gpmb?overdue=1', tone: 'red', icon: 'clock' });
    }
    return cards.length || lists.length ? { cards, lists } : null;
  },

  /** Bàn giao khi nhân sự nghỉ, điều chuyển: hồ sơ đang thực hiện/vướng mắc do người “from” phụ trách. */
  handover: async (ctx, { from, to, dryRun, actor }) => {
    const { db } = ctx;
    const rows = db.all("SELECT id, code FROM gpmb_cases WHERE deleted_at IS NULL AND officer_id = ? AND status IN ('open','blocked')", from);
    if (!dryRun && rows.length && to) {
      db.tx(() => { for (const c of rows) db.run('UPDATE gpmb_cases SET officer_id = ?, updated_at = ? WHERE id = ?', to, now(), c.id); });
      const who = actor && typeof actor === 'object' ? actor : (actor ? { id: Number(actor) } : null);
      ctx.audit.log({ user: who }, 'gpmb.handover', 'gpmb', null, `Bàn giao ${rows.length} hồ sơ bồi thường đang phụ trách sang người nhận`, { from, to, cases: rows.map((c) => c.code) });
      for (const c of rows) ctx.events.emit('gpmb.case.updated', { id: c.id, type: 'gpmb.case', title: c.code, code: c.code, action: 'handover', actor_id: who ? who.id : null });
    }
    return { label: 'Hồ sơ bồi thường, GPMB đang phụ trách', count: rows.length };
  },
};
