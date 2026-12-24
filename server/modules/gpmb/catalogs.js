'use strict';
/**
 * Danh mục, tham số cấu hình được của module BỒI THƯỜNG – GPMB (giá trị mặc định + ghi chú căn cứ).
 * Lưu trong settings: 'gpmb.catalog.<khóa>' và 'gpmb.options'.
 * Khung tiến trình mặc định theo quy trình công tác bồi thường 21 bước đang dùng trên Base Workflow
 * (docs/06-KHAO-SAT-THUC-TE-BASE.md, Phòng BT&PTQĐ). Bước “0. Hồ sơ vướng mắc” thể hiện bằng trạng thái “Vướng mắc”.
 */

const PERM = { view: 'gpmb.view', manage: 'gpmb.manage', finance: 'gpmb.finance' };

const CASE_KINDS = { household: 'Hộ gia đình, cá nhân', organization: 'Tổ chức' };
const CASE_STATUS = { open: 'Đang thực hiện', blocked: 'Vướng mắc', done: 'Hoàn thành', stopped: 'Dừng, bảo lưu' };
const RECOVER_KINDS = { full: 'Thu hồi toàn phần', partial: 'Thu hồi một phần' };
const MILESTONES = {
  notice: 'Đã có thông báo thu hồi đất', kiem_dem: 'Đã kiểm đếm', niem_yet: 'Đã niêm yết dự thảo phương án',
  phe_duyet: 'Đã phê duyệt phương án', chi_tra: 'Đã chi trả', thu_hoi: 'Đã có quyết định thu hồi đất', ban_giao: 'Đã bàn giao mặt bằng',
};

/**
 * Lược bỏ theo quyền ở trang chi tiết hồ sơ (khớp CASE_OPEN_COLS / CASE_MONEY_COLS bản Rust, gpmb/cases.rs).
 * CASE_OPEN_COLS = DANH SÁCH CHO PHÉP: cột của gpmb_cases mà người KHÔNG được xem thông tin người dân của hồ sơ (chỉ gpmb.view,
 * chỉ gpmb.finance, cán bộ ngoài phạm vi Tổ) vẫn được đọc. Cột không có ở đây trả null — cột thêm sau này mặc định bị che.
 * Cố ý KHÔNG có: house_no, street (địa chỉ) và mọi ô ghi chú tự do (note, assets_note, issue_note, handover_note, enforce_note,
 * tdc_note, tdc_wish1..3) — nơi cán bộ hay gõ tên, CCCD, điện thoại người dân.
 * QUYẾT ĐỊNH CÓ CHỦ Ý: quarter, ward (khu phố, phường) là đơn vị hành chính, không định danh được hộ dân → vẫn trả.
 */
const CASE_OPEN_COLS = [
  'id', 'project_id', 'code', 'kind', 'quarter', 'ward',
  'map_sheet', 'parcel_no', 'land_type', 'parcel_area', 'recover_kind', 'recover_area', 'legal_status', 'assets',
  'team_dept_id', 'officer_id', 'workflow_job_id', 'status', 'issue_type',
  'plan_decision_no', 'plan_decision_date',
  'tdc_form', 'tdc_status', 'tdc_decision_no', 'tdc_decision_date', 'tdc_handover_date',
  'handover_status', 'handover_date', 'handover_record_no', 'handover_area',
  'enforce', 'enforce_decision_no', 'enforce_decision_date', 'enforce_date',
  'created_by', 'created_at', 'updated_at', 'deleted_at',
];
/** Cột tiền của hồ sơ: chỉ trả khi canMoney. plan_note (ghi chú phương án) hay chứa số tiền nên đi cùng nhóm này. */
const CASE_MONEY_COLS = ['comp_land', 'comp_assets', 'comp_support', 'comp_bonus', 'plan_note'];

const CATALOGS = {
  steps: {
    label: 'Các bước tiến trình hồ sơ',
    basis: 'Khung quy trình công tác bồi thường 21 bước của Phòng BT&PTQĐ (Base Workflow, dự án BQ-TĐ); trình tự theo Luật Đất đai 2024 và Nghị định 88/2024/NĐ-CP. “Mốc báo cáo” dùng để tổng hợp tiến độ GPMB. Phòng BT&PTQĐ rà soát.',
    stepList: true,
    items: [
      { code: 's01', no: '1', name: 'Ban hành thông báo thu hồi đất', milestone: 'notice' },
      { code: 's02', no: '2', name: 'Xác minh, kiểm đếm', milestone: 'kiem_dem' },
      { code: 's03', no: '3', name: 'Số hóa hồ sơ pháp lý' },
      { code: 's04', no: '4', name: 'Kiểm tra bản vẽ' },
      { code: 's05', no: '5', name: 'Nhận định hồ sơ pháp lý' },
      { code: 's0711', no: '7.1.1', name: 'Tổ Pháp chế kiểm tra nhận định' },
      { code: 's071', no: '7.1', name: 'Phòng KTHT&ĐT yêu cầu xác minh' },
      { code: 's072', no: '7.2', name: 'Tổ công tác thống nhất nhận định' },
      { code: 's08', no: '8', name: 'Phòng KTHT&ĐT tham mưu UBND phường ký giấy xác nhận' },
      { code: 's09', no: '9', name: 'Dự thảo phương án bồi thường chi tiết' },
      { code: 's10', no: '10', name: 'Tổ Pháp chế kiểm tra dự thảo phương án BT, HT, TĐC' },
      { code: 's11', no: '11', name: 'Phòng KTHT&ĐT thẩm định dự thảo' },
      { code: 's12', no: '12', name: 'Niêm yết dự thảo phương án', milestone: 'niem_yet' },
      { code: 's13', no: '13', name: 'Lấy ý kiến về dự thảo phương án' },
      { code: 's13b', no: '', name: 'Hoàn chỉnh phương án bồi thường' },
      { code: 's14', no: '14', name: 'Phòng KTHT&ĐT thẩm định phương án bồi thường' },
      { code: 's15', no: '15', name: 'Quyết định phê duyệt phương án bồi thường', milestone: 'phe_duyet' },
      { code: 's16', no: '16', name: 'Phổ biến, niêm yết quyết định' },
      { code: 's17', no: '17', name: 'Gửi phương án bồi thường' },
      { code: 's18', no: '18', name: 'Thực hiện bồi thường, hỗ trợ, tái định cư', milestone: 'chi_tra' },
      { code: 's19', no: '19', name: 'Chủ tịch UBND ban hành quyết định thu hồi đất', milestone: 'thu_hoi' },
      { code: 's20', no: '20', name: 'Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư', milestone: 'ban_giao' },
    ],
  },
  land_types: {
    label: 'Loại đất',
    basis: 'Luật Đất đai 2024 (phân loại đất). Danh sách theo quy trình bồi thường đang dùng — Phòng BT&PTQĐ rà soát.',
    items: [
      { code: 'ODT', name: 'Đất ở' }, { code: 'CLN', name: 'Đất trồng cây lâu năm' }, { code: 'HNK', name: 'Đất trồng cây hằng năm' },
      { code: 'NTS', name: 'Đất nuôi trồng thủy sản' }, { code: 'NKH', name: 'Đất nông nghiệp khác' }, { code: 'TMD', name: 'Đất thương mại, dịch vụ' },
      { code: 'SKC', name: 'Đất cơ sở sản xuất phi nông nghiệp' }, { code: 'KHAC', name: 'Đất chưa sử dụng, đất khác' },
    ],
  },
  legal_statuses: {
    label: 'Tình trạng pháp lý',
    basis: 'Luật Đất đai 2024 (điều kiện được bồi thường về đất). Phòng BT&PTQĐ, Tổ Pháp chế rà soát.',
    items: [
      { code: 'GCN', name: 'Có giấy chứng nhận quyền sử dụng đất' }, { code: 'GTHL', name: 'Giấy tờ hợp lệ khác về đất' }, { code: 'GTAY', name: 'Giấy tay mua bán' },
      { code: 'KGT', name: 'Không có giấy tờ' }, { code: 'LC', name: 'Đất lấn chiếm' }, { code: 'DC', name: 'Đất công' },
      { code: 'TC', name: 'Đang tranh chấp' }, { code: 'TCH', name: 'Đang thế chấp' },
    ],
  },
  asset_types: {
    label: 'Tài sản trên đất',
    basis: 'Theo quy trình bồi thường đang dùng (kiểm đếm tài sản).',
    items: [
      { code: 'NHA', name: 'Nhà ở' }, { code: 'CTP', name: 'Công trình phụ' }, { code: 'VKT', name: 'Vật kiến trúc' }, { code: 'CAY', name: 'Cây trồng' },
      { code: 'VN', name: 'Vật nuôi' }, { code: 'MM', name: 'Mồ mả' }, { code: 'TSKD', name: 'Tài sản kinh doanh' }, { code: 'KTS', name: 'Không có tài sản' },
    ],
  },
  owner_roles: {
    label: 'Vai trò người sử dụng đất',
    basis: 'Thông tin chủ sử dụng trên hồ sơ bồi thường.',
    items: [
      { code: 'owner', name: 'Chủ sử dụng' }, { code: 'co_owner', name: 'Đồng sử dụng' }, { code: 'rep', name: 'Người đại diện' }, { code: 'auth', name: 'Người được ủy quyền' },
    ],
  },
  tdc_forms: {
    label: 'Hình thức tái định cư',
    basis: 'Luật Đất đai 2024, Nghị định 88/2024/NĐ-CP và quy định của Thành phố về bố trí tái định cư.',
    items: [{ code: 'CH', name: 'Căn hộ chung cư' }, { code: 'ND', name: 'Nền đất' }, { code: 'NOXH', name: 'Nhà ở xã hội' }, { code: 'TL', name: 'Tự lo chỗ ở' }],
  },
  tdc_statuses: {
    label: 'Trạng thái tái định cư',
    basis: 'Theo quy trình bồi thường đang dùng.',
    items: [{ code: 'CHUA', name: 'Chưa bố trí' }, { code: 'XET', name: 'Đang xét bố trí' }, { code: 'DA', name: 'Đã bố trí' }, { code: 'KDK', name: 'Không đủ điều kiện bố trí' }],
  },
  handover_statuses: {
    label: 'Trạng thái bàn giao mặt bằng',
    basis: 'Theo quy trình bồi thường đang dùng.',
    items: [{ code: 'CHUA', name: 'Chưa bàn giao' }, { code: 'MP', name: 'Đã bàn giao một phần' }, { code: 'TB', name: 'Đã bàn giao toàn bộ' }, { code: 'CC', name: 'Cưỡng chế thu hồi' }],
  },
  issue_types: {
    label: 'Loại vướng mắc',
    basis: 'Phân loại để tổng hợp báo cáo vướng mắc — Phòng BT&PTQĐ bổ sung.',
    items: [
      { code: 'GIA', name: 'Chưa đồng thuận đơn giá, giá trị bồi thường' }, { code: 'NGUON', name: 'Chưa xác định nguồn gốc, pháp lý đất' },
      { code: 'TRANH', name: 'Tranh chấp, thừa kế' }, { code: 'VANG', name: 'Vắng chủ, chưa liên hệ được' }, { code: 'KN', name: 'Khiếu nại, kiến nghị' },
      { code: 'TDC', name: 'Vướng mắc tái định cư' }, { code: 'KHAC', name: 'Vướng mắc khác' },
    ],
  },
  quarters: {
    label: 'Khu phố',
    basis: 'Địa bàn phường Bình Quới (theo quy trình bồi thường dự án BQ-TĐ). Cập nhật khi thay đổi địa giới.',
    items: [{ code: 'KP17', name: 'Khu phố 17' }, { code: 'KP18', name: 'Khu phố 18' }, { code: 'KP19', name: 'Khu phố 19' }],
  },
  wards: {
    label: 'Phường',
    basis: 'Địa bàn các dự án (dự án Metro 2 có phường Thạnh Mỹ Tây).',
    items: [{ code: 'BQ', name: 'Bình Quới' }, { code: 'TMT', name: 'Thạnh Mỹ Tây' }],
  },
};

const OPTIONS_DEFAULT = {
  restrict_team: true,          // cán bộ thuộc Tổ bồi thường chỉ cập nhật, xem thông tin cá nhân của hồ sơ thuộc Tổ mình
  team_dept_ids: null,          // null → các phòng có mã TOBT1..TOBT4
  payment_days: 30,             // chi trả trong N ngày kể từ ngày phê duyệt phương án (cảnh báo quá hạn chi trả)
  listing_days: 30,             // thời gian niêm yết dự thảo phương án
  notice_days_agri: 90,         // thông báo thu hồi đất nông nghiệp trước N ngày
  notice_days_nonagri: 180,     // thông báo thu hồi đất phi nông nghiệp trước N ngày
};
const OPTIONS_BASIS = {
  restrict_team: 'Phân công theo Tổ nghiệp vụ Bồi thường (QĐ 08/QĐ-BQLDA-HCTH, cơ cấu thực tế 4 Tổ). Cán bộ Phòng, Tổ Pháp chế, lãnh đạo không bị giới hạn.',
  payment_days: 'Luật Đất đai 2024: chi trả tiền bồi thường, hỗ trợ trong thời hạn 30 ngày kể từ ngày quyết định thu hồi đất có hiệu lực — cần HCTH, Tổ Pháp chế xác nhận cách tính mốc.',
  listing_days: 'Luật Đất đai 2024: niêm yết công khai dự thảo phương án bồi thường, hỗ trợ, tái định cư ít nhất 30 ngày — cần xác nhận.',
  notice_days_agri: 'Luật Đất đai 2024: thông báo thu hồi đất nông nghiệp chậm nhất 90 ngày trước khi có quyết định thu hồi — cần xác nhận.',
  notice_days_nonagri: 'Luật Đất đai 2024: thông báo thu hồi đất phi nông nghiệp chậm nhất 180 ngày trước khi có quyết định thu hồi — cần xác nhận.',
};

function makeCatalogs(settings) {
  function get(key) {
    const def = CATALOGS[key];
    if (!def) return [];
    const v = settings.get(`gpmb.catalog.${key}`, null);
    return Array.isArray(v) && v.length ? v : def.items;
  }
  const all = () => Object.fromEntries(Object.keys(CATALOGS).map((k) => [k, get(k)]));
  const describe = () => Object.entries(CATALOGS).map(([key, d]) => ({ key, label: d.label, basis: d.basis, stepList: !!d.stepList, items: get(key), customized: Array.isArray(settings.get(`gpmb.catalog.${key}`, null)) }));
  const nameOf = (key, code) => { if (!code) return ''; const it = get(key).find((x) => x.code === code); return it ? it.name : code; };
  const options = () => ({ ...OPTIONS_DEFAULT, ...(settings.get('gpmb.options', null) || {}) });
  return { get, all, describe, nameOf, options };
}

module.exports = { PERM, CASE_KINDS, CASE_STATUS, RECOVER_KINDS, MILESTONES, CASE_OPEN_COLS, CASE_MONEY_COLS, CATALOGS, OPTIONS_DEFAULT, OPTIONS_BASIS, makeCatalogs };
