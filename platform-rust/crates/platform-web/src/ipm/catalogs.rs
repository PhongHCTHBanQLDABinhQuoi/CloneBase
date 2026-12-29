//! Danh mục mặc định, hằng số của module Dự án đầu tư — khớp `server/modules/ipm/catalogs.js`.
//! Danh mục sửa được lưu ở bảng `settings` (`ipm.catalog.<khóa>`, `ipm.options`, `ipm.report.monitor_columns`).

use serde_json::{json, Value};

pub(crate) type Table = &'static [(&'static str, &'static str)];

pub(crate) const PERM_VIEW: &str = "ipm.view";
pub(crate) const PERM_MANAGE: &str = "ipm.manage";
pub(crate) const PERM_FINANCE: &str = "ipm.finance";

pub(crate) const PHASES: Table = &[("prepare", "Chuẩn bị dự án"), ("execute", "Thực hiện dự án"), ("close", "Kết thúc xây dựng")];
pub(crate) const STATUSES: Table = &[("active", "Đang triển khai"), ("paused", "Tạm dừng"), ("done", "Hoàn thành"), ("cancelled", "Dừng thực hiện")];
pub(crate) const DECISION_KINDS: Table = &[("policy", "Quyết định chủ trương đầu tư"), ("approve", "Quyết định phê duyệt dự án"), ("adjust", "Quyết định điều chỉnh dự án")];
pub(crate) const LEGAL_STATUS: Table = &[("todo", "Chưa thực hiện"), ("doing", "Đang thực hiện"), ("done", "Đã hoàn thành"), ("na", "Không áp dụng")];
pub(crate) const PACKAGE_STATUS: Table = &[("planned", "Trong kế hoạch"), ("selecting", "Đang lựa chọn nhà thầu"), ("awarded", "Đã có kết quả"), ("cancelled", "Hủy, không thực hiện")];
pub(crate) const CONTRACT_STATUS: Table = &[("active", "Đang thực hiện"), ("accepted", "Đã nghiệm thu hoàn thành"), ("liquidated", "Đã thanh lý"), ("terminated", "Chấm dứt")];
pub(crate) const GUARANTEE_KINDS: Table = &[("performance", "Bảo lãnh thực hiện hợp đồng"), ("advance", "Bảo lãnh tạm ứng"), ("warranty", "Bảo lãnh bảo hành")];
pub(crate) const GUARANTEE_STATUS: Table = &[("active", "Đang hiệu lực"), ("released", "Đã giải tỏa, hoàn trả")];
pub(crate) const DISB_KINDS: Table = &[("advance", "Tạm ứng"), ("payment", "Thanh toán khối lượng"), ("other", "Chi khác (bồi thường, quản lý dự án…)")];
pub(crate) const PLAN_KINDS: Table = &[("initial", "Giao đầu năm"), ("adjust", "Điều chỉnh"), ("supplement", "Bổ sung")];
pub(crate) const MILESTONE_KINDS: Table = &[("start", "Khởi công"), ("item", "Hoàn thành hạng mục"), ("handover", "Bàn giao đưa vào sử dụng"), ("other", "Mốc khác")];
pub(crate) const RATINGS: Table = &[("good", "Tốt"), ("pass", "Đạt"), ("fail", "Không đạt")];
pub(crate) const COST_FIELDS: Table = &[
    ("cost_gpmb", "Bồi thường, hỗ trợ, tái định cư"), ("cost_construction", "Xây dựng"), ("cost_equipment", "Thiết bị"),
    ("cost_management", "Quản lý dự án"), ("cost_consulting", "Tư vấn đầu tư xây dựng"), ("cost_other", "Chi phí khác"), ("cost_contingency", "Dự phòng"),
];
/// Khóa số tiền: bị xóa khỏi đối tượng khi người dùng không có quyền xem giá trị (`stripValues`).
pub(crate) const MONEY_KEYS: &[&str] = &[
    "total", "price", "award_price", "value", "value_change", "settlement_value", "current_value",
    "cost_gpmb", "cost_construction", "cost_equipment", "cost_management", "cost_consulting", "cost_other", "cost_contingency",
];

/// (khóa, nhãn, căn cứ, có giai đoạn?)
pub(crate) const CATALOGS: &[(&str, &str, &str, bool)] = &[
    ("groups", "Nhóm dự án", "Luật Đầu tư công số 58/2024/QH15 (phân loại dự án quan trọng quốc gia, nhóm A, B, C theo tính chất và tổng mức đầu tư). Ngưỡng tổng mức từng nhóm cần bộ phận kế hoạch – tài chính xác nhận theo văn bản hiện hành.", false),
    ("work_types", "Loại công trình", "Luật Xây dựng và Nghị định 175/2024/NĐ-CP (phân loại công trình theo công năng sử dụng). Cần bộ phận quản lý dự án xác nhận.", false),
    ("work_levels", "Cấp công trình", "Quy định về phân cấp công trình xây dựng của Bộ Xây dựng (cấp đặc biệt, I, II, III, IV). Cần bộ phận quản lý dự án xác nhận văn bản hiện hành.", false),
    ("decision_levels", "Cấp quyết định đầu tư", "Luật Đầu tư công 2024 (thẩm quyền quyết định chủ trương, quyết định đầu tư) và phân cấp của Thành phố cho chính quyền phường. Cần HCTH xác nhận.", false),
    ("funding_sources", "Nguồn vốn", "Luật Đầu tư công 2024, Luật Ngân sách nhà nước (cơ cấu nguồn vốn đầu tư công). Cần bộ phận kế hoạch – tài chính xác nhận cách phân nguồn dùng trong báo cáo.", false),
    ("package_fields", "Lĩnh vực gói thầu", "Luật Đấu thầu số 22/2023/QH15.", false),
    ("selection_methods", "Hình thức lựa chọn nhà thầu", "Luật Đấu thầu số 22/2023/QH15 (Chương II, các hình thức lựa chọn nhà thầu) và nghị định hướng dẫn hiện hành. Cần bộ phận kế hoạch – tài chính xác nhận.", false),
    ("procurement_modes", "Phương thức lựa chọn nhà thầu", "Luật Đấu thầu số 22/2023/QH15.", false),
    ("contract_types", "Loại hợp đồng", "Luật Đấu thầu số 22/2023/QH15 (các loại hợp đồng) và quy định về hợp đồng xây dựng hiện hành.", false),
    ("legal_steps", "Thủ tục pháp lý mẫu theo giai đoạn", "Luật Đầu tư công 2024, Luật Xây dựng, Nghị định 175/2024/NĐ-CP, Luật Đấu thầu 2023, Luật Đất đai 2024, pháp luật về bảo vệ môi trường, phòng cháy chữa cháy. Danh mục tham khảo — bộ phận quản lý dự án rà soát, bổ sung theo từng loại dự án.", true),
];

const GROUPS: Table = &[("QTQG", "Dự án quan trọng quốc gia"), ("A", "Nhóm A"), ("B", "Nhóm B"), ("C", "Nhóm C")];
const WORK_TYPES: Table = &[
    ("DD", "Công trình dân dụng"), ("CN", "Công trình công nghiệp"), ("HTKT", "Công trình hạ tầng kỹ thuật"), ("GT", "Công trình giao thông"),
    ("NN", "Công trình nông nghiệp và phát triển nông thôn"), ("QPAN", "Công trình quốc phòng, an ninh"),
];
const WORK_LEVELS: Table = &[("DB", "Cấp đặc biệt"), ("I", "Cấp I"), ("II", "Cấp II"), ("III", "Cấp III"), ("IV", "Cấp IV")];
const DECISION_LEVELS: Table = &[
    ("UBNDTP", "Ủy ban nhân dân Thành phố"), ("CTUBNDTP", "Chủ tịch Ủy ban nhân dân Thành phố"), ("UBNDP", "Ủy ban nhân dân phường"),
    ("CTUBNDP", "Chủ tịch Ủy ban nhân dân phường"), ("KHAC", "Cơ quan khác"),
];
const FUNDING_SOURCES: Table = &[
    ("NSTW", "Ngân sách Trung ương"), ("NSTP", "Ngân sách Thành phố"), ("NSP", "Ngân sách phường"), ("SDD", "Nguồn thu tiền sử dụng đất"),
    ("ODA", "Vốn ODA, vay ưu đãi nước ngoài"), ("KHAC", "Nguồn vốn hợp pháp khác"),
];
const PACKAGE_FIELDS: Table = &[("TV", "Tư vấn"), ("PTV", "Phi tư vấn"), ("HH", "Mua sắm hàng hóa"), ("XL", "Xây lắp"), ("HON", "Hỗn hợp")];
const SELECTION_METHODS: Table = &[
    ("DTRR", "Đấu thầu rộng rãi"), ("DTHC", "Đấu thầu hạn chế"), ("CDT", "Chỉ định thầu"), ("CDTRG", "Chỉ định thầu rút gọn"), ("CHCT", "Chào hàng cạnh tranh"),
    ("MSTT", "Mua sắm trực tiếp"), ("TTH", "Tự thực hiện"), ("CD", "Tham gia thực hiện của cộng đồng"), ("DPG", "Đàm phán giá"),
    ("DB", "Lựa chọn nhà thầu trong trường hợp đặc biệt"),
];
const PROCUREMENT_MODES: Table = &[
    ("1G1T", "Một giai đoạn một túi hồ sơ"), ("1G2T", "Một giai đoạn hai túi hồ sơ"), ("2G1T", "Hai giai đoạn một túi hồ sơ"), ("2G2T", "Hai giai đoạn hai túi hồ sơ"),
];
const CONTRACT_TYPES: Table = &[
    ("TG", "Hợp đồng trọn gói"), ("DGCD", "Hợp đồng theo đơn giá cố định"), ("DGDC", "Hợp đồng theo đơn giá điều chỉnh"),
    ("TGIAN", "Hợp đồng theo thời gian"), ("KQDR", "Hợp đồng theo kết quả đầu ra"), ("HH", "Hợp đồng hỗn hợp"),
];
/// (giai đoạn, mã, tên, căn cứ)
const LEGAL_STEPS: &[(&str, &str, &str, &str)] = &[
    ("prepare", "CTDT", "Quyết định chủ trương đầu tư", "Luật Đầu tư công 2024"),
    ("prepare", "KHSDD", "Kế hoạch sử dụng đất, vị trí dự án phù hợp quy hoạch", "Luật Đất đai 2024, pháp luật quy hoạch"),
    ("prepare", "KS", "Nhiệm vụ và kết quả khảo sát xây dựng", "Luật Xây dựng, NĐ 175/2024/NĐ-CP"),
    ("prepare", "KHLCNT1", "Kế hoạch lựa chọn nhà thầu giai đoạn chuẩn bị dự án", "Luật Đấu thầu 2023"),
    ("prepare", "MT", "Thủ tục môi trường (đánh giá tác động môi trường, giấy phép môi trường nếu có)", "Luật Bảo vệ môi trường"),
    ("prepare", "NCKT", "Báo cáo nghiên cứu khả thi hoặc Báo cáo kinh tế – kỹ thuật", "Luật Xây dựng, NĐ 175/2024/NĐ-CP"),
    ("prepare", "TDDA", "Thẩm định dự án của cơ quan chuyên môn về xây dựng, người quyết định đầu tư", "Luật Xây dựng, NĐ 175/2024/NĐ-CP"),
    ("prepare", "PCCC", "Thẩm duyệt thiết kế phòng cháy, chữa cháy (nếu thuộc diện)", "Pháp luật phòng cháy, chữa cháy"),
    ("prepare", "QDDT", "Quyết định phê duyệt dự án đầu tư", "Luật Đầu tư công 2024, Luật Xây dựng"),
    ("execute", "TBTHD", "Thông báo thu hồi đất, kiểm đếm", "Luật Đất đai 2024"),
    ("execute", "PABT", "Phê duyệt phương án bồi thường, hỗ trợ, tái định cư; quyết định thu hồi đất", "Luật Đất đai 2024, NĐ 88/2024/NĐ-CP"),
    ("execute", "BGMB", "Bàn giao mặt bằng sạch cho thi công", "Phối hợp bộ phận bồi thường"),
    ("execute", "TKXD", "Thẩm định, phê duyệt thiết kế xây dựng triển khai sau thiết kế cơ sở và dự toán", "Luật Xây dựng, NĐ 175/2024/NĐ-CP"),
    ("execute", "GPXD", "Giấy phép xây dựng (hoặc thuộc diện miễn giấy phép)", "Luật Xây dựng"),
    ("execute", "KHLCNT2", "Kế hoạch lựa chọn nhà thầu giai đoạn thực hiện dự án", "Luật Đấu thầu 2023"),
    ("execute", "TBKC", "Thông báo khởi công xây dựng", "Luật Xây dựng"),
    ("execute", "NTHT", "Nghiệm thu hoàn thành hạng mục, công trình", "Luật Xây dựng, quy định quản lý chất lượng công trình"),
    ("execute", "KTNT", "Kiểm tra công tác nghiệm thu của cơ quan chuyên môn (nếu thuộc diện)", "Quy định quản lý chất lượng công trình"),
    ("close", "BGSD", "Bàn giao công trình đưa vào khai thác, sử dụng", "Luật Xây dựng, NĐ 175/2024/NĐ-CP"),
    ("close", "QTHD", "Quyết toán, thanh lý hợp đồng", "Quy định về hợp đồng xây dựng"),
    ("close", "QTDA", "Báo cáo quyết toán vốn đầu tư dự án hoàn thành; thẩm tra, phê duyệt quyết toán", "Quy định về quyết toán dự án hoàn thành sử dụng vốn đầu tư công"),
    ("close", "BH", "Theo dõi bảo hành công trình, giải tỏa bảo lãnh bảo hành", "Luật Xây dựng"),
    ("close", "LT", "Lưu trữ hồ sơ dự án", "Pháp luật lưu trữ"),
];

pub(crate) fn lookup_name(t: Table, k: &str) -> &'static str {
    t.iter().find(|(c, _)| *c == k).map_or("", |(_, v)| *v)
}
pub(crate) fn is_catalog(key: &str) -> bool {
    CATALOGS.iter().any(|c| c.0 == key)
}
/// Danh mục mặc định: `[{code, name, note?, phase?}]`.
pub(crate) fn default_items(key: &str) -> Vec<Value> {
    let plain = |t: Table| t.iter().map(|(c, n)| json!({ "code": c, "name": n })).collect::<Vec<_>>();
    match key {
        "groups" => plain(GROUPS),
        "work_types" => plain(WORK_TYPES),
        "work_levels" => plain(WORK_LEVELS),
        "decision_levels" => plain(DECISION_LEVELS),
        "funding_sources" => plain(FUNDING_SOURCES),
        "package_fields" => plain(PACKAGE_FIELDS),
        "selection_methods" => plain(SELECTION_METHODS),
        "procurement_modes" => plain(PROCUREMENT_MODES),
        "contract_types" => plain(CONTRACT_TYPES),
        "legal_steps" => LEGAL_STEPS.iter().map(|(p, c, n, note)| json!({ "phase": p, "code": c, "name": n, "note": note })).collect(),
        _ => vec![],
    }
}

pub(crate) fn options_default() -> Value {
    json!({
        "guarantee_remind_days": [30, 7],
        "disburse_targets": [3, 6, 10, 15, 20, 30, 40, 50, 60, 70, 85, 95],
        "disburse_tolerance": 5,
        "milestone_remind_days": 7,
    })
}
pub(crate) fn options_basis() -> Value {
    json!({
        "guarantee_remind_days": "Theo dõi bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng (Luật Đấu thầu 2023; quy định hợp đồng xây dựng). Số ngày nhắc do bộ phận kế hoạch – tài chính quyết định.",
        "disburse_targets": "Chỉ tiêu giải ngân theo chỉ đạo của Chính phủ, UBND Thành phố trong từng năm — cần bộ phận kế hoạch – tài chính cập nhật hằng năm.",
        "disburse_tolerance": "Biên độ cho phép trước khi gắn cảnh báo chậm giải ngân.",
        "milestone_remind_days": "Số ngày nhắc cán bộ phụ trách trước hạn mốc tiến độ.",
    })
}

/// Cột báo cáo giám sát, đánh giá đầu tư: (khóa, nhãn, tiền?, tài chính?, %?)
pub(crate) const MONITOR_COLUMNS: &[(&str, &str, bool, bool, bool)] = &[
    ("code", "Mã dự án", false, false, false),
    ("name", "Tên dự án", false, false, false),
    ("group", "Nhóm dự án", false, false, false),
    ("investor", "Chủ đầu tư", false, false, false),
    ("location", "Địa điểm xây dựng", false, false, false),
    ("duration", "Thời gian thực hiện", false, false, false),
    ("decision", "Quyết định đầu tư (số, ngày)", false, false, false),
    ("total", "Tổng mức đầu tư", true, false, false),
    ("sources", "Nguồn vốn", false, false, false),
    ("capital_prior", "Lũy kế vốn đã bố trí đến hết năm trước", true, true, false),
    ("capital_year", "Kế hoạch vốn năm", true, true, false),
    ("disb_period", "Giải ngân trong kỳ", true, true, false),
    ("disb_year", "Giải ngân lũy kế từ đầu năm đến cuối kỳ", true, true, false),
    ("disb_rate", "Tỷ lệ giải ngân so với kế hoạch năm (%)", false, true, true),
    ("disb_cum", "Lũy kế giải ngân từ khởi công", true, true, false),
    ("progress", "Khối lượng hoàn thành (%)", false, false, true),
    ("phase", "Giai đoạn", false, false, false),
    ("status", "Tình trạng", false, false, false),
    ("issues", "Khó khăn, vướng mắc", false, false, false),
    ("proposals", "Đề xuất, kiến nghị", false, false, false),
    ("officer", "Cán bộ phụ trách", false, false, false),
];
pub(crate) const MONITOR_DEFAULT: &[&str] = &[
    "name", "group", "location", "duration", "decision", "total", "capital_year", "disb_period", "disb_year", "disb_rate", "disb_cum", "progress", "issues", "proposals",
];
pub(crate) fn monitor_all_json() -> Value {
    Value::Array(MONITOR_COLUMNS.iter().map(|(k, l, m, f, p)| {
        let mut o = json!({ "key": k, "label": l });
        if *m { o["money"] = json!(true); }
        if *f { o["finance"] = json!(true); }
        if *p { o["pct"] = json!(true); }
        o
    }).collect())
}
