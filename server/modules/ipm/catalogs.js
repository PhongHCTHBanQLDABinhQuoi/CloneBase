'use strict';
/**
 * Danh mục, tham số cấu hình được của module DỰ ÁN ĐẦU TƯ (giá trị mặc định + ghi chú căn cứ).
 * Lưu trong settings: 'ipm.catalog.<khóa>' (danh sách { code, name, note?, phase? }) và 'ipm.options'.
 * Quy định pháp luật có thể đã thay đổi: mọi danh mục, ngưỡng, thời hạn đều sửa được ở trang Cấu hình;
 * các điểm có ghi "cần xác nhận" đề nghị Phòng HCTH, Phòng KH-TC, Phòng QLCTXD rà soát theo văn bản hiện hành.
 */

const PERM = { view: 'ipm.view', manage: 'ipm.manage', finance: 'ipm.finance' };

const PHASES = { prepare: 'Chuẩn bị dự án', execute: 'Thực hiện dự án', close: 'Kết thúc xây dựng' };
const STATUSES = { active: 'Đang triển khai', paused: 'Tạm dừng', done: 'Hoàn thành', cancelled: 'Dừng thực hiện' };
const DECISION_KINDS = { policy: 'Quyết định chủ trương đầu tư', approve: 'Quyết định phê duyệt dự án', adjust: 'Quyết định điều chỉnh dự án' };
const LEGAL_STATUS = { todo: 'Chưa thực hiện', doing: 'Đang thực hiện', done: 'Đã hoàn thành', na: 'Không áp dụng' };
const PACKAGE_STATUS = { planned: 'Trong kế hoạch', selecting: 'Đang lựa chọn nhà thầu', awarded: 'Đã có kết quả', cancelled: 'Hủy, không thực hiện' };
const CONTRACT_STATUS = { active: 'Đang thực hiện', accepted: 'Đã nghiệm thu hoàn thành', liquidated: 'Đã thanh lý', terminated: 'Chấm dứt' };
const GUARANTEE_KINDS = { performance: 'Bảo lãnh thực hiện hợp đồng', advance: 'Bảo lãnh tạm ứng', warranty: 'Bảo lãnh bảo hành' };
const GUARANTEE_STATUS = { active: 'Đang hiệu lực', released: 'Đã giải tỏa, hoàn trả' };
const DISB_KINDS = { advance: 'Tạm ứng', payment: 'Thanh toán khối lượng', other: 'Chi khác (bồi thường, quản lý dự án…)' };
const PLAN_KINDS = { initial: 'Giao đầu năm', adjust: 'Điều chỉnh', supplement: 'Bổ sung' };
const MILESTONE_KINDS = { start: 'Khởi công', item: 'Hoàn thành hạng mục', handover: 'Bàn giao đưa vào sử dụng', other: 'Mốc khác' };
const RATINGS = { good: 'Tốt', pass: 'Đạt', fail: 'Không đạt' };
const COST_FIELDS = [
  ['cost_gpmb', 'Bồi thường, hỗ trợ, tái định cư'], ['cost_construction', 'Xây dựng'], ['cost_equipment', 'Thiết bị'],
  ['cost_management', 'Quản lý dự án'], ['cost_consulting', 'Tư vấn đầu tư xây dựng'], ['cost_other', 'Chi phí khác'], ['cost_contingency', 'Dự phòng'],
];

const CATALOGS = {
  groups: {
    label: 'Nhóm dự án',
    basis: 'Luật Đầu tư công số 58/2024/QH15 (phân loại dự án quan trọng quốc gia, nhóm A, B, C theo tính chất và tổng mức đầu tư). Ngưỡng tổng mức từng nhóm cần Phòng KH-TC xác nhận theo văn bản hiện hành.',
    items: [
      { code: 'QTQG', name: 'Dự án quan trọng quốc gia' }, { code: 'A', name: 'Nhóm A' }, { code: 'B', name: 'Nhóm B' }, { code: 'C', name: 'Nhóm C' },
    ],
  },
  work_types: {
    label: 'Loại công trình',
    basis: 'Luật Xây dựng và Nghị định 175/2024/NĐ-CP (phân loại công trình theo công năng sử dụng). Cần Phòng QLCTXD xác nhận.',
    items: [
      { code: 'DD', name: 'Công trình dân dụng' }, { code: 'CN', name: 'Công trình công nghiệp' }, { code: 'HTKT', name: 'Công trình hạ tầng kỹ thuật' },
      { code: 'GT', name: 'Công trình giao thông' }, { code: 'NN', name: 'Công trình nông nghiệp và phát triển nông thôn' }, { code: 'QPAN', name: 'Công trình quốc phòng, an ninh' },
    ],
  },
  work_levels: {
    label: 'Cấp công trình',
    basis: 'Quy định về phân cấp công trình xây dựng của Bộ Xây dựng (cấp đặc biệt, I, II, III, IV). Cần Phòng QLCTXD xác nhận văn bản hiện hành.',
    items: [
      { code: 'DB', name: 'Cấp đặc biệt' }, { code: 'I', name: 'Cấp I' }, { code: 'II', name: 'Cấp II' }, { code: 'III', name: 'Cấp III' }, { code: 'IV', name: 'Cấp IV' },
    ],
  },
  decision_levels: {
    label: 'Cấp quyết định đầu tư',
    basis: 'Luật Đầu tư công 2024 (thẩm quyền quyết định chủ trương, quyết định đầu tư) và phân cấp của Thành phố cho chính quyền phường. Cần HCTH xác nhận.',
    items: [
      { code: 'UBNDTP', name: 'Ủy ban nhân dân Thành phố' }, { code: 'CTUBNDTP', name: 'Chủ tịch Ủy ban nhân dân Thành phố' },
      { code: 'UBNDP', name: 'Ủy ban nhân dân phường' }, { code: 'CTUBNDP', name: 'Chủ tịch Ủy ban nhân dân phường' }, { code: 'KHAC', name: 'Cơ quan khác' },
    ],
  },
  funding_sources: {
    label: 'Nguồn vốn',
    basis: 'Luật Đầu tư công 2024, Luật Ngân sách nhà nước (cơ cấu nguồn vốn đầu tư công). Cần Phòng KH-TC xác nhận cách phân nguồn dùng trong báo cáo.',
    items: [
      { code: 'NSTW', name: 'Ngân sách Trung ương' }, { code: 'NSTP', name: 'Ngân sách Thành phố' }, { code: 'NSP', name: 'Ngân sách phường' },
      { code: 'SDD', name: 'Nguồn thu tiền sử dụng đất' }, { code: 'ODA', name: 'Vốn ODA, vay ưu đãi nước ngoài' }, { code: 'KHAC', name: 'Nguồn vốn hợp pháp khác' },
    ],
  },
  package_fields: {
    label: 'Lĩnh vực gói thầu',
    basis: 'Luật Đấu thầu số 22/2023/QH15.',
    items: [
      { code: 'TV', name: 'Tư vấn' }, { code: 'PTV', name: 'Phi tư vấn' }, { code: 'HH', name: 'Mua sắm hàng hóa' }, { code: 'XL', name: 'Xây lắp' }, { code: 'HON', name: 'Hỗn hợp' },
    ],
  },
  selection_methods: {
    label: 'Hình thức lựa chọn nhà thầu',
    basis: 'Luật Đấu thầu số 22/2023/QH15 (Chương II, các hình thức lựa chọn nhà thầu) và nghị định hướng dẫn hiện hành. Cần Phòng KH-TC xác nhận.',
    items: [
      { code: 'DTRR', name: 'Đấu thầu rộng rãi' }, { code: 'DTHC', name: 'Đấu thầu hạn chế' }, { code: 'CDT', name: 'Chỉ định thầu' },
      { code: 'CDTRG', name: 'Chỉ định thầu rút gọn' }, { code: 'CHCT', name: 'Chào hàng cạnh tranh' }, { code: 'MSTT', name: 'Mua sắm trực tiếp' },
      { code: 'TTH', name: 'Tự thực hiện' }, { code: 'CD', name: 'Tham gia thực hiện của cộng đồng' }, { code: 'DPG', name: 'Đàm phán giá' },
      { code: 'DB', name: 'Lựa chọn nhà thầu trong trường hợp đặc biệt' },
    ],
  },
  procurement_modes: {
    label: 'Phương thức lựa chọn nhà thầu',
    basis: 'Luật Đấu thầu số 22/2023/QH15.',
    items: [
      { code: '1G1T', name: 'Một giai đoạn một túi hồ sơ' }, { code: '1G2T', name: 'Một giai đoạn hai túi hồ sơ' },
      { code: '2G1T', name: 'Hai giai đoạn một túi hồ sơ' }, { code: '2G2T', name: 'Hai giai đoạn hai túi hồ sơ' },
    ],
  },
  contract_types: {
    label: 'Loại hợp đồng',
    basis: 'Luật Đấu thầu số 22/2023/QH15 (các loại hợp đồng) và quy định về hợp đồng xây dựng hiện hành.',
    items: [
      { code: 'TG', name: 'Hợp đồng trọn gói' }, { code: 'DGCD', name: 'Hợp đồng theo đơn giá cố định' }, { code: 'DGDC', name: 'Hợp đồng theo đơn giá điều chỉnh' },
      { code: 'TGIAN', name: 'Hợp đồng theo thời gian' }, { code: 'KQDR', name: 'Hợp đồng theo kết quả đầu ra' }, { code: 'HH', name: 'Hợp đồng hỗn hợp' },
    ],
  },
  legal_steps: {
    label: 'Thủ tục pháp lý mẫu theo giai đoạn',
    basis: 'Luật Đầu tư công 2024, Luật Xây dựng, Nghị định 175/2024/NĐ-CP, Luật Đấu thầu 2023, Luật Đất đai 2024, pháp luật về bảo vệ môi trường, phòng cháy chữa cháy. Danh mục tham khảo — Phòng QLCTXD rà soát, bổ sung theo từng loại dự án.',
    phased: true,
    items: [
      { phase: 'prepare', code: 'CTDT', name: 'Quyết định chủ trương đầu tư', note: 'Luật Đầu tư công 2024' },
      { phase: 'prepare', code: 'KHSDD', name: 'Kế hoạch sử dụng đất, vị trí dự án phù hợp quy hoạch', note: 'Luật Đất đai 2024, pháp luật quy hoạch' },
      { phase: 'prepare', code: 'KS', name: 'Nhiệm vụ và kết quả khảo sát xây dựng', note: 'Luật Xây dựng, NĐ 175/2024/NĐ-CP' },
      { phase: 'prepare', code: 'KHLCNT1', name: 'Kế hoạch lựa chọn nhà thầu giai đoạn chuẩn bị dự án', note: 'Luật Đấu thầu 2023' },
      { phase: 'prepare', code: 'MT', name: 'Thủ tục môi trường (đánh giá tác động môi trường, giấy phép môi trường nếu có)', note: 'Luật Bảo vệ môi trường' },
      { phase: 'prepare', code: 'NCKT', name: 'Báo cáo nghiên cứu khả thi hoặc Báo cáo kinh tế – kỹ thuật', note: 'Luật Xây dựng, NĐ 175/2024/NĐ-CP' },
      { phase: 'prepare', code: 'TDDA', name: 'Thẩm định dự án của cơ quan chuyên môn về xây dựng, người quyết định đầu tư', note: 'Luật Xây dựng, NĐ 175/2024/NĐ-CP' },
      { phase: 'prepare', code: 'PCCC', name: 'Thẩm duyệt thiết kế phòng cháy, chữa cháy (nếu thuộc diện)', note: 'Pháp luật phòng cháy, chữa cháy' },
      { phase: 'prepare', code: 'QDDT', name: 'Quyết định phê duyệt dự án đầu tư', note: 'Luật Đầu tư công 2024, Luật Xây dựng' },
      { phase: 'execute', code: 'TBTHD', name: 'Thông báo thu hồi đất, kiểm đếm', note: 'Luật Đất đai 2024' },
      { phase: 'execute', code: 'PABT', name: 'Phê duyệt phương án bồi thường, hỗ trợ, tái định cư; quyết định thu hồi đất', note: 'Luật Đất đai 2024, NĐ 88/2024/NĐ-CP' },
      { phase: 'execute', code: 'BGMB', name: 'Bàn giao mặt bằng sạch cho thi công', note: 'Phối hợp Phòng BT&PTQĐ' },
      { phase: 'execute', code: 'TKXD', name: 'Thẩm định, phê duyệt thiết kế xây dựng triển khai sau thiết kế cơ sở và dự toán', note: 'Luật Xây dựng, NĐ 175/2024/NĐ-CP' },
      { phase: 'execute', code: 'GPXD', name: 'Giấy phép xây dựng (hoặc thuộc diện miễn giấy phép)', note: 'Luật Xây dựng' },
      { phase: 'execute', code: 'KHLCNT2', name: 'Kế hoạch lựa chọn nhà thầu giai đoạn thực hiện dự án', note: 'Luật Đấu thầu 2023' },
      { phase: 'execute', code: 'TBKC', name: 'Thông báo khởi công xây dựng', note: 'Luật Xây dựng' },
      { phase: 'execute', code: 'NTHT', name: 'Nghiệm thu hoàn thành hạng mục, công trình', note: 'Luật Xây dựng, quy định quản lý chất lượng công trình' },
      { phase: 'execute', code: 'KTNT', name: 'Kiểm tra công tác nghiệm thu của cơ quan chuyên môn (nếu thuộc diện)', note: 'Quy định quản lý chất lượng công trình' },
      { phase: 'close', code: 'BGSD', name: 'Bàn giao công trình đưa vào khai thác, sử dụng', note: 'Luật Xây dựng, NĐ 175/2024/NĐ-CP' },
      { phase: 'close', code: 'QTHD', name: 'Quyết toán, thanh lý hợp đồng', note: 'Quy định về hợp đồng xây dựng' },
      { phase: 'close', code: 'QTDA', name: 'Báo cáo quyết toán vốn đầu tư dự án hoàn thành; thẩm tra, phê duyệt quyết toán', note: 'Quy định về quyết toán dự án hoàn thành sử dụng vốn đầu tư công' },
      { phase: 'close', code: 'BH', name: 'Theo dõi bảo hành công trình, giải tỏa bảo lãnh bảo hành', note: 'Luật Xây dựng' },
      { phase: 'close', code: 'LT', name: 'Lưu trữ hồ sơ dự án', note: 'Pháp luật lưu trữ' },
    ],
  },
};

const OPTIONS_DEFAULT = {
  // Nhắc trước khi bảo lãnh hết hạn (ngày) — mỗi mốc nhắc một lần
  guarantee_remind_days: [30, 7],
  // Chỉ tiêu tỷ lệ giải ngân lũy kế (%) so với kế hoạch vốn năm đến cuối mỗi tháng (T1..T12) — CẦN Phòng KH-TC xác nhận theo chỉ đạo hằng năm
  disburse_targets: [3, 6, 10, 15, 20, 30, 40, 50, 60, 70, 85, 95],
  // Biên độ (điểm %) — thấp hơn chỉ tiêu quá biên độ thì cảnh báo chậm giải ngân
  disburse_tolerance: 5,
  // Nhắc mốc tiến độ sắp đến hạn (ngày)
  milestone_remind_days: 7,
};
const OPTIONS_BASIS = {
  guarantee_remind_days: 'Theo dõi bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng (Luật Đấu thầu 2023; quy định hợp đồng xây dựng). Số ngày nhắc do Phòng KH-TC quyết định.',
  disburse_targets: 'Chỉ tiêu giải ngân theo chỉ đạo của Chính phủ, UBND Thành phố trong từng năm — cần Phòng KH-TC cập nhật hằng năm.',
  disburse_tolerance: 'Biên độ cho phép trước khi gắn cảnh báo chậm giải ngân.',
  milestone_remind_days: 'Số ngày nhắc cán bộ phụ trách trước hạn mốc tiến độ.',
};

/** Cột báo cáo giám sát, đánh giá đầu tư (mẫu cấu hình được: chọn cột, đổi tên cột). */
const MONITOR_COLUMNS = [
  { key: 'code', label: 'Mã dự án' },
  { key: 'name', label: 'Tên dự án' },
  { key: 'group', label: 'Nhóm dự án' },
  { key: 'investor', label: 'Chủ đầu tư' },
  { key: 'location', label: 'Địa điểm xây dựng' },
  { key: 'duration', label: 'Thời gian thực hiện' },
  { key: 'decision', label: 'Quyết định đầu tư (số, ngày)' },
  { key: 'total', label: 'Tổng mức đầu tư', money: true },
  { key: 'sources', label: 'Nguồn vốn' },
  { key: 'capital_prior', label: 'Lũy kế vốn đã bố trí đến hết năm trước', money: true, finance: true },
  { key: 'capital_year', label: 'Kế hoạch vốn năm', money: true, finance: true },
  { key: 'disb_period', label: 'Giải ngân trong kỳ', money: true, finance: true },
  { key: 'disb_year', label: 'Giải ngân lũy kế từ đầu năm đến cuối kỳ', money: true, finance: true },
  { key: 'disb_rate', label: 'Tỷ lệ giải ngân so với kế hoạch năm (%)', finance: true, pct: true },
  { key: 'disb_cum', label: 'Lũy kế giải ngân từ khởi công', money: true, finance: true },
  { key: 'progress', label: 'Khối lượng hoàn thành (%)', pct: true },
  { key: 'phase', label: 'Giai đoạn' },
  { key: 'status', label: 'Tình trạng' },
  { key: 'issues', label: 'Khó khăn, vướng mắc' },
  { key: 'proposals', label: 'Đề xuất, kiến nghị' },
  { key: 'officer', label: 'Cán bộ phụ trách' },
];
const MONITOR_DEFAULT = ['name', 'group', 'location', 'duration', 'decision', 'total', 'capital_year', 'disb_period', 'disb_year', 'disb_rate', 'disb_cum', 'progress', 'issues', 'proposals'];

function makeCatalogs(settings) {
  function get(key) {
    const def = CATALOGS[key];
    if (!def) return [];
    const v = settings.get(`ipm.catalog.${key}`, null);
    return Array.isArray(v) && v.length ? v : def.items;
  }
  const all = () => Object.fromEntries(Object.keys(CATALOGS).map((k) => [k, get(k)]));
  const describe = () => Object.entries(CATALOGS).map(([key, d]) => ({ key, label: d.label, basis: d.basis, phased: !!d.phased, items: get(key), customized: Array.isArray(settings.get(`ipm.catalog.${key}`, null)) }));
  const nameOf = (key, code) => { if (!code) return ''; const it = get(key).find((x) => x.code === code); return it ? it.name : code; };
  function options() {
    const v = settings.get('ipm.options', null) || {};
    const o = { ...OPTIONS_DEFAULT, ...v };
    if (!Array.isArray(o.disburse_targets) || o.disburse_targets.length !== 12) o.disburse_targets = OPTIONS_DEFAULT.disburse_targets;
    if (!Array.isArray(o.guarantee_remind_days)) o.guarantee_remind_days = OPTIONS_DEFAULT.guarantee_remind_days;
    return o;
  }
  function monitorColumns() {
    const cfg = settings.get('ipm.report.monitor_columns', null);
    const keys = cfg && Array.isArray(cfg.keys) && cfg.keys.length ? cfg.keys : MONITOR_DEFAULT;
    const labels = (cfg && cfg.labels) || {};
    return keys.map((k) => MONITOR_COLUMNS.find((c) => c.key === k)).filter(Boolean).map((c) => ({ ...c, label: labels[c.key] || c.label }));
  }
  return { get, all, describe, nameOf, options, monitorColumns };
}

module.exports = {
  PERM, PHASES, STATUSES, DECISION_KINDS, LEGAL_STATUS, PACKAGE_STATUS, CONTRACT_STATUS, GUARANTEE_KINDS, GUARANTEE_STATUS,
  DISB_KINDS, PLAN_KINDS, MILESTONE_KINDS, RATINGS, COST_FIELDS, CATALOGS, OPTIONS_DEFAULT, OPTIONS_BASIS, MONITOR_COLUMNS, MONITOR_DEFAULT, makeCatalogs,
};
