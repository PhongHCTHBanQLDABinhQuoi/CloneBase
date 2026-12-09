'use strict';
/**
 * Module LƯƠNG (tương đương Base Payroll):
 *  mẫu bảng lương (cột nhập tay / cột công thức, hằng số), kỳ lương theo tháng (nháp, chờ duyệt, đã duyệt, đã gửi phiếu),
 *  nhập dữ liệu dán từ Excel / CSV, sửa từng ô, tổng theo phòng và toàn Ban, xuất CSV, duyệt, gửi phiếu lương,
 *  "Phiếu lương của tôi" (in phiếu, gửi thắc mắc riêng), đề xuất ứng lương.
 * Đợt 3: công thức IF/AND/OR/NOT/SUM/so sánh/THUE_TNCN; cột "Hệ thống" (Hồ sơ nhân sự, Chấm công, Ứng lương, tham số cấu hình,
 *  cộng từ kỳ nguồn) và nút "Cập nhật dữ liệu nguồn"; tham số lương – bảo hiểm – thuế có lịch sử theo ngày áp dụng; mẫu viên chức dựng sẵn;
 *  xác nhận phiếu lương; in bảng lương (số tiền bằng chữ, khối chữ ký), in phiếu hàng loạt; tệp chuyển khoản; kỳ "Tổng hợp";
 *  quyết toán thuế TNCN năm (bảng hỗ trợ 05-1/BK-QTT-TNCN); "Thu nhập năm của tôi".
 *
 * BẢO MẬT: quyền payroll.* được kiểm tra trực tiếp trên tập quyền của người dùng; tài khoản quản trị hệ thống (quyền '*')
 * KHÔNG tự động xem được số liệu lương. Không đưa số liệu lương vào thông báo, tìm kiếm hay nhật ký.
 */
const S = require('./service');
const { buildRoutes } = require('./routes');
const { buildExtraRoutes } = require('./routes-extra');
const { makeTax } = require('./tax');
const P = require('./presets');
const { now, unaccent } = require('../../core/http');

const { PERM, STATUS, ADV_STATUS, canManage, canApprove, canRead, monthLabel } = S;

const MIGRATION_001 = `
CREATE TABLE IF NOT EXISTS pr_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS pr_columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES pr_templates(id),
  code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'money',          -- number | money | text | coef
  grp TEXT NOT NULL DEFAULT 'income',          -- info | income | deduction | total
  formula TEXT, show_on_slip INTEGER NOT NULL DEFAULT 1, note TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_columns_tpl ON pr_columns(template_id);
CREATE TABLE IF NOT EXISTS pr_constants (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES pr_templates(id),
  code TEXT NOT NULL, name TEXT NOT NULL, value REAL NOT NULL DEFAULT 0, note TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_constants_tpl ON pr_constants(template_id);
CREATE TABLE IF NOT EXISTS pr_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER, name TEXT NOT NULL,
  month INTEGER NOT NULL, year INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',        -- draft | pending | approved | sent
  note TEXT, def_json TEXT NOT NULL DEFAULT '{}',  -- ảnh chụp cột + hằng số của kỳ
  submitted_by INTEGER, submitted_at TEXT, approved_by INTEGER, approved_at TEXT, approve_note TEXT,
  sent_by INTEGER, sent_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_periods_status ON pr_periods(status);
CREATE INDEX IF NOT EXISTS idx_pr_periods_ym ON pr_periods(year, month);
CREATE TABLE IF NOT EXISTS pr_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL REFERENCES pr_periods(id), user_id INTEGER NOT NULL,
  username TEXT, full_name TEXT, title TEXT, department_id INTEGER, department_name TEXT,
  data TEXT NOT NULL DEFAULT '{}', calc TEXT NOT NULL DEFAULT '{}', errors TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_rows_period ON pr_rows(period_id);
CREATE INDEX IF NOT EXISTS idx_pr_rows_user ON pr_rows(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_rows_live ON pr_rows(period_id, user_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS pr_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_logs_period ON pr_logs(period_id);
CREATE TABLE IF NOT EXISTS pr_slip_views (
  period_id INTEGER NOT NULL, user_id INTEGER NOT NULL, viewed_at TEXT, PRIMARY KEY (period_id, user_id));
CREATE TABLE IF NOT EXISTS pr_inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',         -- open | answered | closed
  last_from TEXT, last_message_at TEXT, closed_by INTEGER, closed_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_inquiries_live ON pr_inquiries(period_id, user_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS pr_inquiry_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, inquiry_id INTEGER NOT NULL REFERENCES pr_inquiries(id), user_id INTEGER NOT NULL,
  body TEXT NOT NULL, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_inq_msg ON pr_inquiry_messages(inquiry_id);
CREATE TABLE IF NOT EXISTS pr_advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount REAL NOT NULL, reason TEXT, needed_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending',      -- pending | approved | rejected | cancelled
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_adv_user ON pr_advances(user_id, status);
CREATE INDEX IF NOT EXISTS idx_pr_adv_status ON pr_advances(status);
`;

/**
 * 002: cột hệ thống (nguồn dữ liệu), vai trò cột, nhóm "Đơn vị đóng"; kỳ "Tổng hợp"; nhật ký lấy dữ liệu nguồn;
 * dòng thiếu dữ liệu; xác nhận phiếu lương; gắn khoản ứng lương vào kỳ khấu trừ; ủy quyền quyết toán thuế TNCN năm.
 */
const MIGRATION_002 = `
ALTER TABLE pr_columns ADD COLUMN source TEXT;
ALTER TABLE pr_columns ADD COLUMN role TEXT;
ALTER TABLE pr_constants ADD COLUMN source TEXT;
ALTER TABLE pr_periods ADD COLUMN kind TEXT NOT NULL DEFAULT 'monthly';
ALTER TABLE pr_periods ADD COLUMN sources_json TEXT;
ALTER TABLE pr_periods ADD COLUMN sync_json TEXT;
ALTER TABLE pr_rows ADD COLUMN warnings TEXT;
ALTER TABLE pr_slip_views ADD COLUMN confirmed_at TEXT;
ALTER TABLE pr_slip_views ADD COLUMN confirm_note TEXT;
ALTER TABLE pr_advances ADD COLUMN deduct_ym TEXT;
ALTER TABLE pr_advances ADD COLUMN deducted_period_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_pr_adv_deduct ON pr_advances(deducted_period_id);
CREATE INDEX IF NOT EXISTS idx_pr_periods_kind ON pr_periods(kind);
CREATE TABLE IF NOT EXISTS pr_tax_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, user_id INTEGER NOT NULL,
  authorized INTEGER NOT NULL DEFAULT 0, authorized_by INTEGER, authorized_at TEXT, self_registered INTEGER NOT NULL DEFAULT 0,
  note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_tax_settlements ON pr_tax_settlements(year, user_id);
`;

/** Mẫu bảng lương minh họa (KHÔNG có số liệu lương của người thật). */
function seed(ctx) {
  const { db } = ctx;
  const t = now();
  const tid = db.insert('pr_templates', {
    name: 'Mẫu bảng lương minh họa',
    description: 'Mẫu ví dụ để tham khảo cách khai báo cột nhập tay, cột công thức và hằng số. Các hằng số là giá trị mẫu, phải kiểm tra mức hiện hành theo quy định trước khi sử dụng.',
    created_at: t, updated_at: t,
  });
  const CHECK = 'Giá trị mẫu, kiểm tra mức hiện hành theo quy định trước khi sử dụng';
  const constants = [
    ['LCS', 'Lương cơ sở', 2340000, `${CHECK}.`],
    ['NGAY_CHUAN', 'Số ngày công chuẩn của tháng', 22, 'Sửa theo số ngày làm việc thực tế của từng tháng (sửa được ở từng kỳ lương).'],
    ['TL_BHXH', 'Tỷ lệ BHXH người lao động đóng', 0.08, `${CHECK}.`],
    ['TL_BHYT', 'Tỷ lệ BHYT người lao động đóng', 0.015, `${CHECK}.`],
    ['TL_BHTN', 'Tỷ lệ BHTN người lao động đóng', 0.01, `${CHECK}.`],
  ];
  constants.forEach(([code, name, value, note], i) => db.insert('pr_constants', { template_id: tid, code, name, value, note, sort_order: i, created_at: t, updated_at: t }));
  const cols = [
    ['HSL', 'Hệ số lương', 'coef', 'info', null],
    ['HS_PCCV', 'Hệ số phụ cấp chức vụ', 'coef', 'info', null],
    ['NGAY_CONG', 'Ngày công thực tế', 'number', 'info', null],
    ['LUONG_HS', 'Lương theo hệ số', 'money', 'income', 'ROUND(HSL * LCS, 0)'],
    ['PC_CV', 'Phụ cấp chức vụ', 'money', 'income', 'ROUND(HS_PCCV * LCS, 0)'],
    ['LUONG_CONG', 'Lương theo ngày công', 'money', 'income', 'ROUND((LUONG_HS + PC_CV) * NGAY_CONG / NGAY_CHUAN, 0)'],
    ['PC_KHAC', 'Phụ cấp, thu nhập khác', 'money', 'income', null],
    ['BHXH', 'Bảo hiểm xã hội', 'money', 'deduction', 'ROUND((LUONG_HS + PC_CV) * TL_BHXH, 0)'],
    ['BHYT', 'Bảo hiểm y tế', 'money', 'deduction', 'ROUND((LUONG_HS + PC_CV) * TL_BHYT, 0)'],
    ['BHTN', 'Bảo hiểm thất nghiệp', 'money', 'deduction', 'ROUND((LUONG_HS + PC_CV) * TL_BHTN, 0)'],
    ['TAM_UNG', 'Tạm ứng trong tháng', 'money', 'deduction', null],
    ['KT_KHAC', 'Khấu trừ khác', 'money', 'deduction', null],
    ['TONG_THU_NHAP', 'Tổng thu nhập', 'money', 'total', 'LUONG_CONG + PC_KHAC'],
    ['TONG_KHAU_TRU', 'Tổng khấu trừ', 'money', 'total', 'BHXH + BHYT + BHTN + TAM_UNG + KT_KHAC'],
    ['THUC_LINH', 'Thực lĩnh', 'money', 'total', 'TONG_THU_NHAP - TONG_KHAU_TRU'],
    ['GHI_CHU', 'Ghi chú', 'text', 'info', null],
  ];
  cols.forEach(([code, name, kind, grp, formula], i) => db.insert('pr_columns', {
    template_id: tid, code, name, kind, grp, formula, show_on_slip: 1, sort_order: i, created_at: t, updated_at: t,
  }));
}

/** Số phiếu lương đã gửi cho người dùng: chưa xem, đã xem nhưng chưa xác nhận. */
function mySlipCounts(db, uid) {
  const r = db.get(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN v.viewed_at IS NULL THEN 1 ELSE 0 END) AS fresh,
      SUM(CASE WHEN v.confirmed_at IS NULL THEN 1 ELSE 0 END) AS unconfirmed
    FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL
    LEFT JOIN pr_slip_views v ON v.period_id = p.id AND v.user_id = ?
    WHERE p.deleted_at IS NULL AND p.status = 'sent'`, uid, uid) || {};
  return { total: r.total || 0, fresh: r.fresh || 0, unconfirmed: r.unconfirmed || 0 };
}

module.exports = {
  id: 'payroll',
  name: 'Lương',
  icon: 'briefcase',
  order: 82,
  nav: [{ path: '/payroll', label: 'Lương', icon: 'briefcase', order: 82 }],
  permissions: [
    { code: PERM.manage, name: 'Lập bảng lương (mẫu, kỳ lương, nhập dữ liệu, gửi phiếu, trả lời thắc mắc)' },
    { code: PERM.approve, name: 'Duyệt bảng lương và đề xuất ứng lương' },
    { code: PERM.viewAll, name: 'Xem toàn bộ bảng lương của Ban' },
  ],
  roleDefaults: {
    director: [PERM.approve, PERM.viewAll],
    hr: [PERM.manage, PERM.viewAll],
    manager: [],
    clerk: [],
    staff: [],
  },
  migrations: [
    { id: '001_init', sql: MIGRATION_001 },
    {
      id: '002_nguon_he_thong',
      sql: MIGRATION_002,
      // Mẫu bảng lương viên chức dựng sẵn (thêm một lần; các mẫu đang có giữ nguyên)
      up(db) {
        if (!db.get('SELECT 1 FROM pr_templates WHERE name = ? AND deleted_at IS NULL', P.VIEN_CHUC.name)) P.insertPreset(db, P.VIEN_CHUC, { t: now() });
      },
    },
  ],
  seed,

  init(ctx) {
    const svc = S.makeService(ctx);
    svc.tax = makeTax(ctx, svc);
    ctx.payrollService = svc;
  },

  routes(r, ctx) {
    buildExtraRoutes(r, ctx); // đường dẫn tĩnh mới (khai báo trước các route có tham số)
    buildRoutes(r, ctx);
  },

  summary(ctx, user) {
    const { db } = ctx;
    const cards = [];
    if (canApprove(user)) {
      cards.push({ label: 'Bảng lương chờ duyệt', value: db.value(`SELECT COUNT(*) FROM pr_periods WHERE deleted_at IS NULL AND status = 'pending'`), link: '/payroll?tab=periods&status=pending', tone: 'orange', icon: 'briefcase' });
      cards.push({ label: 'Đề xuất ứng lương chờ duyệt', value: db.value(`SELECT COUNT(*) FROM pr_advances WHERE deleted_at IS NULL AND status = 'pending' AND user_id <> ?`, user.id), link: '/payroll?tab=advances&scope=pending', tone: 'orange', icon: 'briefcase' });
    }
    if (canManage(user)) {
      cards.push({ label: 'Bảng lương đã duyệt chờ gửi phiếu', value: db.value(`SELECT COUNT(*) FROM pr_periods WHERE deleted_at IS NULL AND status = 'approved'`), link: '/payroll?tab=periods&status=approved', tone: 'blue', icon: 'briefcase' });
      cards.push({ label: 'Thắc mắc phiếu lương chờ phản hồi', value: db.value(`SELECT COUNT(*) FROM pr_inquiries WHERE deleted_at IS NULL AND status = 'open'`), link: '/payroll?tab=inquiries', tone: 'violet', icon: 'message' });
    }
    const { fresh, unconfirmed } = mySlipCounts(db, user.id);
    if (fresh) cards.push({ label: 'Phiếu lương mới', value: fresh, link: '/payroll?tab=slips', tone: 'green', icon: 'briefcase', kind: 'info' });
    if (unconfirmed) cards.push({ label: 'Phiếu lương chưa xác nhận', value: unconfirmed, link: '/payroll?tab=slips', tone: 'blue', icon: 'file-text' });
    return cards.length ? { cards } : null;
  },

  /** Cổng nhân viên: chỉ số lượng phiếu và liên kết, KHÔNG có số liệu lương. */
  portal(ctx, user) {
    const { fresh, unconfirmed, total } = mySlipCounts(ctx.db, user.id);
    return {
      key: 'payroll', title: 'Phiếu lương', icon: 'file-text', link: '/payroll?tab=slips', order: 45,
      items: [
        { label: 'Phiếu lương mới', value: fresh, link: '/payroll?tab=slips', tone: fresh ? 'green' : undefined },
        { label: 'Chưa xác nhận', value: unconfirmed, link: '/payroll?tab=slips', tone: unconfirmed ? 'orange' : undefined },
        { label: 'Thu nhập năm của tôi', value: 'Xem', link: '/payroll?tab=income' },
      ],
      note: total ? 'Số liệu lương chỉ hiển thị trong module Lương, chỉ bạn xem được.' : 'Chưa có phiếu lương nào được gửi cho bạn.',
    };
  },

  /** Tìm kiếm: chỉ trả kết quả người đó được xem; không có số liệu lương. */
  search(ctx, user, q) {
    const { db } = ctx;
    const nq = unaccent(q).trim();
    if (!nq) return [];
    const hit = (s) => unaccent(s).includes(nq);
    const out = [];
    if (canRead(user)) {
      for (const p of db.all(`SELECT p.id, p.name, p.month, p.year, p.status, (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL) AS n
                              FROM pr_periods p WHERE p.deleted_at IS NULL ORDER BY p.year DESC, p.month DESC, p.id DESC LIMIT 300`)) {
        if (hit(`${p.name} bang luong thang ${monthLabel(p)} ${p.month}/${p.year}`)) {
          out.push({ type: 'Bảng lương', title: p.name, subtitle: `${STATUS[p.status]}, ${p.n} người`, link: `/payroll/periods/${p.id}` });
        }
        if (out.length >= 5) break;
      }
      for (const a of db.all(`SELECT a.id, a.status, a.created_at, u.full_name FROM pr_advances a JOIN users u ON u.id = a.user_id
                              WHERE a.deleted_at IS NULL ORDER BY a.id DESC LIMIT 300`)) {
        if (hit(`de xuat ung luong ${a.full_name}`)) {
          out.push({ type: 'Ứng lương', title: `Đề xuất ứng lương: ${a.full_name}`, subtitle: `${ADV_STATUS[a.status]}, ${a.created_at.slice(8, 10)}/${a.created_at.slice(5, 7)}/${a.created_at.slice(0, 4)}`, link: '/payroll?tab=advances&scope=all' });
        }
        if (out.length >= 8) break;
      }
    }
    for (const p of db.all(`SELECT p.id, p.name, p.month, p.year FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL
                            WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC, p.month DESC LIMIT 60`, user.id)) {
      if (hit(`phieu luong ${p.name} thang ${monthLabel(p)} ${p.month}/${p.year}`)) {
        out.push({ type: 'Phiếu lương', title: `Phiếu lương: ${p.name}`, subtitle: 'Phiếu lương của tôi', link: `/payroll/slips/${p.id}` });
      }
      if (out.length >= 10) break;
    }
    if (hit('ung luong') || hit('tam ung')) {
      const mine = db.value(`SELECT COUNT(*) FROM pr_advances WHERE deleted_at IS NULL AND user_id = ?`, user.id);
      if (mine) out.push({ type: 'Ứng lương', title: 'Đề xuất ứng lương của tôi', subtitle: `${mine} đề xuất`, link: '/payroll?tab=advances' });
    }
    return out.slice(0, 10);
  },
};
