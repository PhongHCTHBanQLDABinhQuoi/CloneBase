'use strict';
/**
 * MẪU BẢNG LƯƠNG DỰNG SẴN (người lập bảng lương chọn khi "Tạo mẫu"; mẫu viên chức được thêm sẵn qua migration 002).
 * Công thức chỉ là gợi ý theo quy định chung — Phòng HCTH / Kế toán rà soát, sửa theo Quy chế chi tiêu nội bộ trước khi dùng.
 */

const COL = (code, name, kind, grp, extra = {}) => ({ code, name, kind, grp, formula: null, source: null, role: null, show_on_slip: 1, note: null, ...extra });
const KONG_DONG = 'NGAY_KHONG_LUONG >= NGAY_KHONG_DONG_BH';

const VIEN_CHUC = {
  key: 'vien_chuc',
  name: 'Bảng lương viên chức (hệ số × lương cơ sở)',
  description: 'Lương theo hệ số ngạch, bậc × lương cơ sở; phụ cấp chức vụ, thâm niên vượt khung, phụ cấp khác theo hệ số; '
    + 'trừ bảo hiểm bắt buộc (trần 20 lần lương cơ sở; không đóng khi nghỉ không lương từ 14 ngày làm việc), tạm ứng, thuế TNCN theo biểu lũy tiến; '
    + 'phần đơn vị đóng. Căn cứ: NĐ 204/2004/NĐ-CP (sửa đổi bởi NĐ 07/2026/NĐ-CP), Quy chế chi tiêu nội bộ 2026 của Ban (QĐ 01/QĐ-BQLDA), '
    + 'Luật BHXH 2024, Luật Thuế TNCN 2025. Kiểm tra lại trước khi dùng.',
  constants: [
    { code: 'LCS', name: 'Mức lương cơ sở', value: 2340000, source: 'cfg.luong_co_so', note: 'Lấy theo cấu hình hệ thống tại tháng của kỳ lương' },
    { code: 'GT_BAN_THAN', name: 'Giảm trừ bản thân', value: 15500000, source: 'cfg.giam_tru_ban_than', note: 'Lấy theo cấu hình hệ thống' },
    { code: 'GT_NPT', name: 'Giảm trừ mỗi người phụ thuộc', value: 6200000, source: 'cfg.giam_tru_npt', note: 'Lấy theo cấu hình hệ thống' },
    { code: 'TL_BHXH', name: 'Tỷ lệ BHXH người lao động', value: 0.08, source: 'cfg.bhxh_nld' },
    { code: 'TL_BHYT', name: 'Tỷ lệ BHYT người lao động', value: 0.015, source: 'cfg.bhyt_nld' },
    { code: 'TL_BHTN', name: 'Tỷ lệ BHTN người lao động', value: 0.01, source: 'cfg.bhtn_nld' },
    { code: 'TL_BHXH_DV', name: 'Tỷ lệ BHXH đơn vị', value: 0.175, source: 'cfg.bhxh_dv' },
    { code: 'TL_BHYT_DV', name: 'Tỷ lệ BHYT đơn vị', value: 0.03, source: 'cfg.bhyt_dv' },
    { code: 'TL_BHTN_DV', name: 'Tỷ lệ BHTN đơn vị', value: 0.01, source: 'cfg.bhtn_dv' },
    { code: 'TL_KPCD_DV', name: 'Tỷ lệ kinh phí công đoàn đơn vị', value: 0.02, source: 'cfg.kpcd_dv' },
    { code: 'HS_TRAN_BH', name: 'Trần lương đóng bảo hiểm (số lần lương cơ sở)', value: 20, source: 'cfg.tran_bh_he_so' },
    { code: 'AN_TRUA', name: 'Phụ cấp ăn trưa khoán', value: 730000, source: null, note: 'Quy chế chi tiêu nội bộ 2026, mục 4.3.6 (không tính đóng bảo hiểm, không tính thuế TNCN trong mức quy định)' },
    { code: 'NGAY_KHONG_DONG_BH', name: 'Số ngày nghỉ không lương trong tháng thì không đóng bảo hiểm', value: 14, source: null, note: 'Không làm việc và không hưởng lương từ 14 ngày làm việc trở lên trong tháng thì không đóng BHXH, BHYT, BHTN tháng đó' },
  ],
  columns: [
    COL('HSL', 'Hệ số lương', 'coef', 'info', { source: 'hrm.salary_coef' }),
    COL('HS_PCCV', 'Hệ số phụ cấp chức vụ', 'coef', 'info', { source: 'hrm.position_allowance' }),
    COL('TNVK_PT', 'Thâm niên vượt khung (%)', 'number', 'info', { source: 'hrm.tnvk' }),
    COL('HS_PC_KHAC', 'Hệ số phụ cấp khác', 'coef', 'info', { note: 'Trách nhiệm kế toán, độc hại ngành lưu trữ, hướng dẫn tập sự… theo QCCTNB (nhập tay)' }),
    COL('NGAY_CHUAN', 'Ngày công chuẩn', 'number', 'info', { source: 'att.standard_days' }),
    COL('NGAY_KHONG_LUONG', 'Ngày nghỉ không lương', 'number', 'info', { source: 'att.unpaid_leave_days' }),
    COL('SO_NPT', 'Số người phụ thuộc', 'number', 'info', { source: 'hrm.dependents', role: 'npt' }),
    COL('LUONG_NGACH', 'Lương ngạch, bậc', 'money', 'income', { formula: 'ROUND(HSL * LCS, 0)' }),
    COL('PC_CHUC_VU', 'Phụ cấp chức vụ', 'money', 'income', { formula: 'ROUND(HS_PCCV * LCS, 0)' }),
    COL('PC_TNVK', 'Phụ cấp thâm niên vượt khung', 'money', 'income', { formula: 'ROUND((HSL + HS_PCCV) * TNVK_PT / 100 * LCS, 0)' }),
    COL('PC_KHAC', 'Phụ cấp khác', 'money', 'income', { formula: 'ROUND(HS_PC_KHAC * LCS, 0)' }),
    COL('TIEN_AN_TRUA', 'Phụ cấp ăn trưa', 'money', 'income', { formula: 'AN_TRUA' }),
    COL('THU_NHAP_KHAC', 'Thu nhập khác', 'money', 'income', { note: 'Khoản chịu thuế khác (nhập tay)' }),
    COL('TRU_NGHI_KHONG_LUONG', 'Trừ ngày nghỉ không lương', 'money', 'income', { formula: 'IF(NGAY_CHUAN > 0, -ROUND((LUONG_NGACH + PC_CHUC_VU + PC_TNVK + PC_KHAC) * NGAY_KHONG_LUONG / NGAY_CHUAN, 0), 0)' }),
    COL('TONG_THU_NHAP', 'Tổng thu nhập', 'money', 'total', { formula: 'LUONG_NGACH + PC_CHUC_VU + PC_TNVK + PC_KHAC + TIEN_AN_TRUA + THU_NHAP_KHAC + TRU_NGHI_KHONG_LUONG', role: 'gross' }),
    COL('LUONG_DONG_BH', 'Tiền lương đóng bảo hiểm', 'money', 'info', { formula: 'MIN(LUONG_NGACH + PC_CHUC_VU + PC_TNVK, HS_TRAN_BH * LCS)', show_on_slip: 0 }),
    COL('BHXH', 'Bảo hiểm xã hội (8%)', 'money', 'deduction', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHXH, 0))` }),
    COL('BHYT', 'Bảo hiểm y tế (1,5%)', 'money', 'deduction', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHYT, 0))` }),
    COL('BHTN', 'Bảo hiểm thất nghiệp (1%)', 'money', 'deduction', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHTN, 0))` }),
    COL('TAM_UNG', 'Tạm ứng lương', 'money', 'deduction', { source: 'adv.total' }),
    COL('KT_KHAC', 'Khấu trừ khác', 'money', 'deduction'),
    COL('BH_BAT_BUOC', 'Cộng bảo hiểm bắt buộc', 'money', 'info', { formula: 'BHXH + BHYT + BHTN', role: 'insurance', show_on_slip: 0 }),
    COL('TN_CHIU_THUE', 'Thu nhập chịu thuế', 'money', 'info', { formula: 'MAX(0, TONG_THU_NHAP - TIEN_AN_TRUA)', role: 'taxable' }),
    COL('GIAM_TRU_GC', 'Giảm trừ gia cảnh', 'money', 'info', { formula: 'GT_BAN_THAN + SO_NPT * GT_NPT', role: 'family' }),
    COL('TN_TINH_THUE', 'Thu nhập tính thuế', 'money', 'info', { formula: 'MAX(0, TN_CHIU_THUE - BH_BAT_BUOC - GIAM_TRU_GC)', role: 'assessable' }),
    COL('THUE', 'Thuế TNCN khấu trừ', 'money', 'deduction', { formula: 'ROUND(THUE_TNCN(TN_TINH_THUE), 0)', role: 'tax' }),
    COL('TONG_KHAU_TRU', 'Tổng khấu trừ', 'money', 'total', { formula: 'BHXH + BHYT + BHTN + THUE + TAM_UNG + KT_KHAC' }),
    COL('THUC_LINH', 'Thực lĩnh', 'money', 'total', { formula: 'TONG_THU_NHAP - TONG_KHAU_TRU', role: 'net' }),
    COL('BHXH_DV', 'BHXH đơn vị đóng', 'money', 'employer', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHXH_DV, 0))`, show_on_slip: 0 }),
    COL('BHYT_DV', 'BHYT đơn vị đóng', 'money', 'employer', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHYT_DV, 0))`, show_on_slip: 0 }),
    COL('BHTN_DV', 'BHTN đơn vị đóng', 'money', 'employer', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_BHTN_DV, 0))`, show_on_slip: 0 }),
    COL('KPCD_DV', 'Kinh phí công đoàn', 'money', 'employer', { formula: `IF(${KONG_DONG}, 0, ROUND(LUONG_DONG_BH * TL_KPCD_DV, 0))`, show_on_slip: 0 }),
    COL('GHI_CHU', 'Ghi chú', 'text', 'info'),
  ],
};

const TONG_HOP = {
  key: 'tong_hop',
  name: 'Bảng tổng hợp nhiều kỳ (lương tháng 13, thu nhập tăng thêm)',
  description: 'Dùng cho kỳ lương loại "Tổng hợp": cộng cột Tổng thu nhập của các kỳ nguồn đã duyệt, tính bình quân tháng, '
    + 'mức chi theo tỷ lệ nhập tay. Thuế TNCN của khoản chi thêm nhập tay (khấu trừ cùng kỳ chi trả). Công thức tham khảo, sửa theo quyết định chi của Giám đốc.',
  constants: [
    { code: 'SO_THANG_NAM', name: 'Số tháng của năm', value: 12, source: null },
  ],
  columns: [
    COL('SO_KY', 'Số kỳ có tên', 'number', 'info', { source: 'src.months' }),
    COL('TONG_TN_KY_NGUON', 'Tổng thu nhập các kỳ nguồn', 'money', 'info', { source: 'sum:TONG_THU_NHAP' }),
    COL('BINH_QUAN', 'Thu nhập bình quân tháng', 'money', 'info', { formula: 'IF(SO_KY > 0, ROUND(TONG_TN_KY_NGUON / SO_KY, 0), 0)' }),
    COL('TY_LE_CHI', 'Tỷ lệ chi (%)', 'number', 'info', { note: 'Nhập tay, ví dụ 100' }),
    COL('MUC_CHI', 'Mức chi', 'money', 'income', { formula: 'ROUND(BINH_QUAN * SO_KY / SO_THANG_NAM * TY_LE_CHI / 100, 0)', role: 'gross' }),
    COL('TN_CHIU_THUE', 'Thu nhập chịu thuế', 'money', 'info', { formula: 'MUC_CHI', role: 'taxable', show_on_slip: 0 }),
    COL('THUE', 'Thuế TNCN khấu trừ', 'money', 'deduction', { role: 'tax', note: 'Nhập tay theo số khấu trừ thực tế' }),
    COL('THUC_LINH', 'Thực lĩnh', 'money', 'total', { formula: 'MUC_CHI - THUE', role: 'net' }),
    COL('GHI_CHU', 'Ghi chú', 'text', 'info'),
  ],
};

const PRESETS = [VIEN_CHUC, TONG_HOP];
const PRESET_BY_KEY = Object.fromEntries(PRESETS.map((p) => [p.key, p]));

/** Ghi một mẫu dựng sẵn vào CSDL (db là ctx.db hoặc Database trong migration). Trả về id mẫu. */
function insertPreset(db, preset, { name, description, userId = null, t } = {}) {
  const tid = db.insert('pr_templates', {
    name: name || preset.name, description: description === undefined ? preset.description : description,
    created_by: userId, created_at: t, updated_at: t,
  });
  preset.columns.forEach((c, i) => db.insert('pr_columns', {
    template_id: tid, code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula || null, source: c.source || null, role: c.role || null,
    show_on_slip: c.show_on_slip ? 1 : 0, note: c.note || null, sort_order: i, created_at: t, updated_at: t,
  }));
  preset.constants.forEach((c, i) => db.insert('pr_constants', {
    template_id: tid, code: c.code, name: c.name, value: c.value, source: c.source || null, note: c.note || null, sort_order: i, created_at: t, updated_at: t,
  }));
  return tid;
}

module.exports = { PRESETS, PRESET_BY_KEY, insertPreset, VIEN_CHUC, TONG_HOP };
