//! Danh mục + tham số cấu hình được của module Bồi thường – GPMB (giá trị mặc định + ghi chú căn cứ). Khớp `catalogs.js`.
//! Lưu trong bảng `settings`: `gpmb.catalog.<khóa>` (mảng) và `gpmb.options` (đối tượng). Không chứa dữ liệu người dân.

use serde_json::{json, Value};
use std::collections::HashMap;

pub(crate) struct CatDef {
    pub key: &'static str,
    pub label: &'static str,
    pub basis: &'static str,
    pub step_list: bool,
}

pub(crate) const CATS: &[CatDef] = &[
    CatDef { key: "steps", label: "Các bước tiến trình hồ sơ", step_list: true,
        basis: "Khung quy trình công tác bồi thường 21 bước của bộ phận bồi thường (Base Workflow, dự án BQ-TĐ); trình tự theo Luật Đất đai 2024 và Nghị định 88/2024/NĐ-CP. “Mốc báo cáo” dùng để tổng hợp tiến độ GPMB. bộ phận bồi thường rà soát." },
    CatDef { key: "land_types", label: "Loại đất", step_list: false,
        basis: "Luật Đất đai 2024 (phân loại đất). Danh sách theo quy trình bồi thường đang dùng — bộ phận bồi thường rà soát." },
    CatDef { key: "legal_statuses", label: "Tình trạng pháp lý", step_list: false,
        basis: "Luật Đất đai 2024 (điều kiện được bồi thường về đất). bộ phận bồi thường, Tổ Pháp chế rà soát." },
    CatDef { key: "asset_types", label: "Tài sản trên đất", step_list: false, basis: "Theo quy trình bồi thường đang dùng (kiểm đếm tài sản)." },
    CatDef { key: "owner_roles", label: "Vai trò người sử dụng đất", step_list: false, basis: "Thông tin chủ sử dụng trên hồ sơ bồi thường." },
    CatDef { key: "tdc_forms", label: "Hình thức tái định cư", step_list: false,
        basis: "Luật Đất đai 2024, Nghị định 88/2024/NĐ-CP và quy định của Thành phố về bố trí tái định cư." },
    CatDef { key: "tdc_statuses", label: "Trạng thái tái định cư", step_list: false, basis: "Theo quy trình bồi thường đang dùng." },
    CatDef { key: "handover_statuses", label: "Trạng thái bàn giao mặt bằng", step_list: false, basis: "Theo quy trình bồi thường đang dùng." },
    CatDef { key: "issue_types", label: "Loại vướng mắc", step_list: false, basis: "Phân loại để tổng hợp báo cáo vướng mắc — bộ phận bồi thường bổ sung." },
    CatDef { key: "quarters", label: "Khu phố", step_list: false, basis: "Địa bàn quản lý của cơ quan. Cập nhật khi thay đổi địa giới." },
    CatDef { key: "wards", label: "Phường", step_list: false, basis: "Địa bàn các dự án (dự án Metro 2 có phường Thạnh Mỹ Tây)." },
];

/// Căn cứ của danh mục để hiển thị. Cơ quan mặc định ghi rõ địa bàn và dự án của mình.
pub(crate) fn can_cu(d: &CatDef, dia_danh: &str) -> String {
    let mac_dinh = platform_core::cau_hinh::DIA_DANH_MAC_DINH;
    if d.key == "quarters" && dia_danh == mac_dinh {
        return format!("Địa bàn phường {mac_dinh} (theo quy trình bồi thường dự án BQ-TĐ). Cập nhật khi thay đổi địa giới.");
    }
    d.basis.to_string()
}

fn it(code: &str, name: &str) -> Value {
    json!({ "code": code, "name": name })
}
fn step(code: &str, no: &str, name: &str, milestone: Option<&str>) -> Value {
    match milestone {
        Some(m) => json!({ "code": code, "no": no, "name": name, "milestone": m }),
        None => json!({ "code": code, "no": no, "name": name }),
    }
}

pub(crate) fn default_items(key: &str) -> Vec<Value> {
    match key {
        "steps" => vec![
            step("s01", "1", "Ban hành thông báo thu hồi đất", Some("notice")),
            step("s02", "2", "Xác minh, kiểm đếm", Some("kiem_dem")),
            step("s03", "3", "Số hóa hồ sơ pháp lý", None),
            step("s04", "4", "Kiểm tra bản vẽ", None),
            step("s05", "5", "Nhận định hồ sơ pháp lý", None),
            step("s0711", "7.1.1", "Tổ Pháp chế kiểm tra nhận định", None),
            step("s071", "7.1", "Phòng KTHT&ĐT yêu cầu xác minh", None),
            step("s072", "7.2", "Tổ công tác thống nhất nhận định", None),
            step("s08", "8", "Phòng KTHT&ĐT tham mưu UBND phường ký giấy xác nhận", None),
            step("s09", "9", "Dự thảo phương án bồi thường chi tiết", None),
            step("s10", "10", "Tổ Pháp chế kiểm tra dự thảo phương án BT, HT, TĐC", None),
            step("s11", "11", "Phòng KTHT&ĐT thẩm định dự thảo", None),
            step("s12", "12", "Niêm yết dự thảo phương án", Some("niem_yet")),
            step("s13", "13", "Lấy ý kiến về dự thảo phương án", None),
            step("s13b", "", "Hoàn chỉnh phương án bồi thường", None),
            step("s14", "14", "Phòng KTHT&ĐT thẩm định phương án bồi thường", None),
            step("s15", "15", "Quyết định phê duyệt phương án bồi thường", Some("phe_duyet")),
            step("s16", "16", "Phổ biến, niêm yết quyết định", None),
            step("s17", "17", "Gửi phương án bồi thường", None),
            step("s18", "18", "Thực hiện bồi thường, hỗ trợ, tái định cư", Some("chi_tra")),
            step("s19", "19", "Chủ tịch UBND ban hành quyết định thu hồi đất", Some("thu_hoi")),
            step("s20", "20", "Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư", Some("ban_giao")),
        ],
        "land_types" => vec![
            it("ODT", "Đất ở"), it("CLN", "Đất trồng cây lâu năm"), it("HNK", "Đất trồng cây hằng năm"), it("NTS", "Đất nuôi trồng thủy sản"),
            it("NKH", "Đất nông nghiệp khác"), it("TMD", "Đất thương mại, dịch vụ"), it("SKC", "Đất cơ sở sản xuất phi nông nghiệp"), it("KHAC", "Đất chưa sử dụng, đất khác"),
        ],
        "legal_statuses" => vec![
            it("GCN", "Có giấy chứng nhận quyền sử dụng đất"), it("GTHL", "Giấy tờ hợp lệ khác về đất"), it("GTAY", "Giấy tay mua bán"), it("KGT", "Không có giấy tờ"),
            it("LC", "Đất lấn chiếm"), it("DC", "Đất công"), it("TC", "Đang tranh chấp"), it("TCH", "Đang thế chấp"),
        ],
        "asset_types" => vec![
            it("NHA", "Nhà ở"), it("CTP", "Công trình phụ"), it("VKT", "Vật kiến trúc"), it("CAY", "Cây trồng"),
            it("VN", "Vật nuôi"), it("MM", "Mồ mả"), it("TSKD", "Tài sản kinh doanh"), it("KTS", "Không có tài sản"),
        ],
        "owner_roles" => vec![it("owner", "Chủ sử dụng"), it("co_owner", "Đồng sử dụng"), it("rep", "Người đại diện"), it("auth", "Người được ủy quyền")],
        "tdc_forms" => vec![it("CH", "Căn hộ chung cư"), it("ND", "Nền đất"), it("NOXH", "Nhà ở xã hội"), it("TL", "Tự lo chỗ ở")],
        "tdc_statuses" => vec![it("CHUA", "Chưa bố trí"), it("XET", "Đang xét bố trí"), it("DA", "Đã bố trí"), it("KDK", "Không đủ điều kiện bố trí")],
        "handover_statuses" => vec![it("CHUA", "Chưa bàn giao"), it("MP", "Đã bàn giao một phần"), it("TB", "Đã bàn giao toàn bộ"), it("CC", "Cưỡng chế thu hồi")],
        "issue_types" => vec![
            it("GIA", "Chưa đồng thuận đơn giá, giá trị bồi thường"), it("NGUON", "Chưa xác định nguồn gốc, pháp lý đất"), it("TRANH", "Tranh chấp, thừa kế"),
            it("VANG", "Vắng chủ, chưa liên hệ được"), it("KN", "Khiếu nại, kiến nghị"), it("TDC", "Vướng mắc tái định cư"), it("KHAC", "Vướng mắc khác"),
        ],
        "quarters" => vec![it("KP17", "Khu phố 17"), it("KP18", "Khu phố 18"), it("KP19", "Khu phố 19")],
        "wards" => vec![it("BQ", "Bình Quới"), it("TMT", "Thạnh Mỹ Tây")],
        _ => vec![],
    }
}

/// Tham số mặc định (`OPTIONS_DEFAULT`).
pub(crate) fn options_default() -> Value {
    json!({ "restrict_team": true, "team_dept_ids": null, "payment_days": 30, "listing_days": 30, "notice_days_agri": 90, "notice_days_nonagri": 180 })
}

pub(crate) fn options_basis() -> Value {
    json!({
        "restrict_team": "Phân công theo Tổ nghiệp vụ Bồi thường (QĐ 08/QĐ-BQLDA-HCTH, cơ cấu thực tế 4 Tổ). Cán bộ Phòng, Tổ Pháp chế, lãnh đạo không bị giới hạn.",
        "payment_days": "Luật Đất đai 2024: chi trả tiền bồi thường, hỗ trợ trong thời hạn 30 ngày kể từ ngày quyết định thu hồi đất có hiệu lực — cần HCTH, Tổ Pháp chế xác nhận cách tính mốc.",
        "listing_days": "Luật Đất đai 2024: niêm yết công khai dự thảo phương án bồi thường, hỗ trợ, tái định cư ít nhất 30 ngày — cần xác nhận.",
        "notice_days_agri": "Luật Đất đai 2024: thông báo thu hồi đất nông nghiệp chậm nhất 90 ngày trước khi có quyết định thu hồi — cần xác nhận.",
        "notice_days_nonagri": "Luật Đất đai 2024: thông báo thu hồi đất phi nông nghiệp chậm nhất 180 ngày trước khi có quyết định thu hồi — cần xác nhận.",
    })
}

/// Danh mục đã nạp (bản tùy chỉnh trong `settings` nếu có, không thì mặc định).
pub(crate) struct Cats {
    custom: HashMap<&'static str, Option<Vec<Value>>>,
}
impl Cats {
    pub fn new(custom: HashMap<&'static str, Option<Vec<Value>>>) -> Self {
        Self { custom }
    }
    pub fn get(&self, key: &str) -> Vec<Value> {
        match self.custom.get(key) {
            Some(Some(v)) => v.clone(),
            _ => default_items(key),
        }
    }
    pub fn all(&self) -> Value {
        Value::Object(CATS.iter().map(|d| (d.key.to_string(), Value::Array(self.get(d.key)))).collect())
    }
    pub fn name_of(&self, key: &str, code: &str) -> String {
        if code.is_empty() {
            return String::new();
        }
        self.get(key).iter().find(|x| x.get("code").and_then(Value::as_str) == Some(code)).and_then(|x| x.get("name").and_then(Value::as_str)).unwrap_or(code).to_string()
    }
    pub fn customized(&self, key: &str) -> bool {
        matches!(self.custom.get(key), Some(Some(_)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn can_cu_khu_pho_theo_dia_danh() {
        let kp = CATS.iter().find(|d| d.key == "quarters").unwrap();
        assert_eq!(can_cu(kp, platform_core::cau_hinh::DIA_DANH_MAC_DINH), "Địa bàn phường Bình Quới (theo quy trình bồi thường dự án BQ-TĐ). Cập nhật khi thay đổi địa giới.");
        assert_eq!(can_cu(kp, "Địa Danh Thử"), "Địa bàn quản lý của cơ quan. Cập nhật khi thay đổi địa giới.");
    }

    #[test]
    fn defaults_match_node() {
        assert_eq!(default_items("steps").len(), 22);
        assert_eq!(default_items("land_types").len(), 8);
        assert_eq!(CATS.len(), 11);
        let c = Cats::new(HashMap::new());
        assert_eq!(c.name_of("quarters", "KP17"), "Khu phố 17");
        assert_eq!(c.name_of("quarters", "KPX"), "KPX");
        assert_eq!(c.name_of("quarters", ""), "");
        assert_eq!(c.all().as_object().unwrap().len(), 11);
    }
}
