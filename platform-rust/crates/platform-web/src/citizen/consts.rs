//! Hằng số, nhãn, cấu hình mặc định — khớp `server/modules/citizen/constants.js`.
//! Căn cứ: Luật Tiếp công dân, Luật Khiếu nại, Luật Tố cáo (sđbs 2025); TT 05/2021/TT-TTCP. Mọi thời hạn CẤU HÌNH ĐƯỢC.

use serde_json::{json, Value};
use std::sync::LazyLock;

pub const VIEW: &str = "citizen.view";
pub const RECEIVE: &str = "citizen.receive";
pub const HANDLE: &str = "citizen.handle";
pub const MANAGE: &str = "citizen.manage";
pub const SECRET_PERM: &str = "citizen.denunciation";

pub const OPEN_STATUS: [&str; 3] = ["new", "processing", "suspended"];

pub static CATEGORY: LazyLock<Value> = LazyLock::new(|| json!({ "khieu_nai": "Khiếu nại", "to_cao": "Tố cáo", "kien_nghi": "Kiến nghị", "phan_anh": "Phản ánh" }));
pub static RECEPTION_CATEGORY: LazyLock<Value> = LazyLock::new(|| {
    json!({ "khieu_nai": "Khiếu nại", "to_cao": "Tố cáo", "kien_nghi": "Kiến nghị", "phan_anh": "Phản ánh", "khac": "Hỏi, đề nghị hướng dẫn, nội dung khác" })
});
pub static SOURCE: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "direct": "Trực tiếp (nộp tại Ban, qua buổi tiếp công dân)", "post": "Qua dịch vụ bưu chính",
        "transfer": "Cơ quan, tổ chức khác chuyển đến", "mailbox": "Hộp thư góp ý của Ban",
        "portal": "Cổng thông tin điện tử, thư điện tử", "other": "Hình thức khác"
    })
});
pub static PETITIONER_KIND: LazyLock<Value> = LazyLock::new(|| json!({ "individual": "Cá nhân", "group": "Nhiều người (đơn tập thể)", "organization": "Cơ quan, tổ chức" }));
pub static RECEPTION_KIND: LazyLock<Value> = LazyLock::new(|| {
    json!({ "regular": "Tiếp thường xuyên (Tổ Tiếp dân)", "periodic": "Tiếp định kỳ của lãnh đạo Ban", "adhoc": "Tiếp đột xuất" })
});
pub static SCHEDULE_STATUS: LazyLock<Value> = LazyLock::new(|| json!({ "planned": "Theo kế hoạch", "done": "Đã tiếp", "cancelled": "Hủy, hoãn" }));
pub static RECEPTION_RESULT: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "guided": "Hướng dẫn, giải thích", "answered": "Trả lời trực tiếp", "petition": "Tiếp nhận đơn, vào sổ đơn thư",
        "forwarded": "Hướng dẫn đến cơ quan có thẩm quyền", "report": "Báo cáo lãnh đạo xin ý kiến chỉ đạo", "refused": "Từ chối tiếp"
    })
});
pub static REFUSE_REASON: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "resolved_case": "Vụ việc đã được giải quyết đúng pháp luật, đã thông báo hợp lệ nhưng vẫn cố tình khiếu nại, tố cáo kéo dài",
        "no_id": "Không xuất trình được căn cước, giấy tờ tùy thân khi được yêu cầu",
        "incapacity": "Say do dùng chất kích thích, mắc bệnh làm mất khả năng nhận thức, điều khiển hành vi",
        "disorder": "Đe dọa, xúc phạm người tiếp công dân, vi phạm nội quy nơi tiếp công dân",
        "other": "Trường hợp khác theo quy định của pháp luật"
    })
});
pub static STATUS: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "new": "Chờ xử lý ban đầu", "processing": "Đang giải quyết", "suspended": "Tạm đình chỉ", "resolved": "Đã giải quyết",
        "not_accepted": "Không thụ lý", "guided": "Đã hướng dẫn", "forwarded": "Đã chuyển đơn", "returned": "Đã trả đơn",
        "filed": "Lưu đơn", "withdrawn": "Đã rút đơn", "terminated": "Đình chỉ giải quyết"
    })
});
pub static CONDITIONS: LazyLock<Value> = LazyLock::new(|| {
    json!([
        { "key": "signed", "label": "Có chữ ký gốc hoặc điểm chỉ của người viết đơn (không nhận chữ ký sao chụp)" },
        { "key": "identified", "label": "Ghi rõ họ tên, địa chỉ người viết đơn" },
        { "key": "dated", "label": "Ghi ngày, tháng, năm viết đơn" },
        { "key": "vietnamese", "label": "Viết bằng tiếng Việt (hoặc kèm bản dịch có công chứng)" },
        { "key": "single_target", "label": "Không đồng thời gửi nhiều nơi trong đó có cơ quan có thẩm quyền giải quyết" },
        { "key": "not_guided_before", "label": "Chưa được hướng dẫn, trả lời theo quy định (cùng nội dung)" },
        { "key": "in_time", "label": "Còn thời hiệu khiếu nại (chỉ áp dụng cho đơn khiếu nại)", "only": "khieu_nai" }
    ])
});
pub static NOT_ACCEPT_REASON: LazyLock<Value> = LazyLock::new(|| {
    json!([
        "Quyết định hành chính, hành vi hành chính mang tính nội bộ để chỉ đạo, tổ chức thực hiện nhiệm vụ, công vụ",
        "Không liên quan trực tiếp đến quyền, lợi ích hợp pháp của người khiếu nại",
        "Người khiếu nại không có năng lực hành vi dân sự đầy đủ mà không có người đại diện hợp pháp",
        "Người đại diện không hợp pháp thực hiện khiếu nại",
        "Đơn không có chữ ký hoặc điểm chỉ của người khiếu nại",
        "Thời hiệu, thời hạn khiếu nại đã hết mà không có lý do chính đáng",
        "Khiếu nại đã có quyết định giải quyết khiếu nại lần hai",
        "Có văn bản thông báo đình chỉ giải quyết mà sau 30 ngày người khiếu nại không tiếp tục khiếu nại",
        "Việc khiếu nại đã được Tòa án thụ lý hoặc đã được giải quyết bằng bản án, quyết định của Tòa án",
        "Không đủ điều kiện thụ lý tố cáo (Điều 29 Luật Tố cáo)",
        "Không thuộc thẩm quyền giải quyết của Ban"
    ])
});
pub static FILE_REASON: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "duplicate": "Đơn trùng nội dung đã được hướng dẫn, trả lời hoặc đang xử lý", "anonymous": "Đơn nặc danh, mạo danh, không rõ họ tên, địa chỉ",
        "unclear": "Nội dung không rõ ràng, không cụ thể", "multi_sent": "Đơn gửi đồng thời nhiều nơi, trong đó có cơ quan có thẩm quyền giải quyết",
        "no_signature": "Đơn không có chữ ký gốc hoặc điểm chỉ", "other": "Lý do khác"
    })
});
pub static RESULT: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "correct": "Đúng toàn bộ", "partly": "Đúng một phần", "incorrect": "Sai toàn bộ", "accepted": "Tiếp thu, giải quyết",
        "explained": "Giải thích, trả lời", "other": "Kết quả khác"
    })
});
pub static RESULT_FOR: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "khieu_nai": ["correct", "partly", "incorrect", "other"], "to_cao": ["correct", "partly", "incorrect", "other"],
        "kien_nghi": ["accepted", "explained", "other"], "phan_anh": ["accepted", "explained", "other"]
    })
});
pub static DELIVERY_METHOD: LazyLock<Value> = LazyLock::new(|| {
    json!({ "direct": "Trực tiếp (biên bản giao nhận)", "post": "Qua bưu điện (phiếu báo phát)", "posting": "Niêm yết (biên bản niêm yết)" })
});
pub static DELIVERY_STATUS: LazyLock<Value> = LazyLock::new(|| json!({ "pending": "Đang tống đạt", "done": "Đã tống đạt", "returned": "Bị chuyển hoàn, không giao được" }));
pub static DOC_KIND: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "guide": "Phiếu hướng dẫn", "forward": "Phiếu chuyển đơn", "accept": "Thông báo thụ lý", "reject": "Thông báo không thụ lý",
        "extend": "Văn bản gia hạn giải quyết", "suspend": "Quyết định tạm đình chỉ", "terminate": "Quyết định đình chỉ",
        "answer": "Văn bản trả lời", "decision": "Quyết định giải quyết, kết luận", "returned": "Văn bản trả đơn", "other": "Văn bản khác"
    })
});
pub static FOLLOWUP_KIND: LazyLock<Value> = LazyLock::new(|| {
    json!({ "complaint2": "Khiếu nại lần hai, khiếu nại tiếp", "denounce_again": "Tố cáo tiếp", "lawsuit": "Khởi kiện vụ án hành chính", "other": "Theo dõi khác" })
});
pub static TEMPLATE_KIND: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "guide": "Phiếu hướng dẫn (Mẫu số 02, 05 Thông tư 05/2021/TT-TTCP)", "forward": "Phiếu chuyển đơn (Mẫu số 03, 04 Thông tư 05/2021/TT-TTCP)",
        "accept": "Thông báo thụ lý giải quyết", "reject": "Thông báo không thụ lý giải quyết"
    })
});
pub static ACTION_LABEL: LazyLock<Value> = LazyLock::new(|| {
    json!({
        "create": "vào sổ", "update": "cập nhật thông tin", "accept": "thụ lý", "reject": "không thụ lý", "guide": "hướng dẫn", "forward": "chuyển đơn",
        "return": "trả đơn", "file": "lưu đơn", "withdraw": "rút đơn", "suspend": "tạm đình chỉ", "resume": "tiếp tục giải quyết", "terminate": "đình chỉ",
        "extend": "gia hạn", "extend_initial": "kéo dài thời hạn xử lý ban đầu", "resolve": "ghi kết quả giải quyết", "reopen": "mở lại",
        "followup": "theo dõi sau giải quyết", "note": "ghi chú", "assign": "giao xử lý", "delivery": "tống đạt", "workflow": "tạo phiếu quy trình",
        "set_due": "điều chỉnh hạn"
    })
});

/// Nhãn tra cứu: `LABEL(&CATEGORY, "to_cao")`.
pub fn lab(m: &Value, k: &str) -> String {
    m.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string()
}
pub fn has_key(m: &Value, k: &str) -> bool {
    m.get(k).is_some()
}
pub fn keys(m: &Value) -> Vec<String> {
    m.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}

/// Cấu hình mặc định (đã gộp theo `cfg()` khi đọc).
pub(crate) fn nhan_cap_tren(thu_truong: &str) -> String {
    format!("Thuộc thẩm quyền {thu_truong} (Ban tham mưu hoặc chuyển đơn)")
}

pub fn default_config() -> Value {
    json!({
        "types": {
            "khieu_nai": { "label": "Khiếu nại lần đầu", "initial_days": 7, "initial_unit": "work", "initial_max_days": 7, "resolve_days": 30, "resolve_unit": "cal", "complex_days": 45, "ext_days": 0, "ext_max": 0,
                "basis": "Thụ lý: 07 ngày làm việc (Điều 27 Luật Khiếu nại, sđbs bởi Luật 136/2025/QH15). Giải quyết lần đầu: không quá 30 ngày kể từ ngày thụ lý, vụ việc phức tạp không quá 45 ngày (Điều 28)." },
            "khieu_nai_2": { "label": "Khiếu nại lần hai", "initial_days": 7, "initial_unit": "work", "initial_max_days": 7, "resolve_days": 45, "resolve_unit": "cal", "complex_days": 60, "ext_days": 0, "ext_max": 0,
                "basis": "Thụ lý: 07 ngày làm việc (Điều 36 Luật Khiếu nại, sđbs 2025). Giải quyết lần hai: không quá 45 ngày, phức tạp không quá 60 ngày (Điều 37). Lưu ý mô hình 2 cấp: lần hai đối với quyết định của Chủ tịch UBND cấp xã do Chủ tịch UBND cấp tỉnh giải quyết (khoản 2 Điều 21)." },
            "to_cao": { "label": "Tố cáo", "initial_days": 7, "initial_unit": "work", "initial_max_days": 10, "resolve_days": 30, "resolve_unit": "cal", "complex_days": 0, "ext_days": 30, "ext_max": 2,
                "basis": "Xử lý ban đầu: 07 ngày làm việc, kéo dài không quá 10 ngày làm việc (Điều 24 Luật Tố cáo); chuyển đơn không thuộc thẩm quyền: 05 ngày làm việc. Giải quyết: không quá 30 ngày kể từ ngày thụ lý; phức tạp gia hạn 01 lần, đặc biệt phức tạp 02 lần, mỗi lần không quá 30 ngày (Điều 30)." },
            "kien_nghi": { "label": "Kiến nghị", "initial_days": 10, "initial_unit": "work", "initial_max_days": 10, "resolve_days": 30, "resolve_unit": "cal", "complex_days": 0, "ext_days": 15, "ext_max": 1,
                "basis": "Xử lý ban đầu: 10 ngày (Điều 28 Luật Tiếp công dân; Thông tư 05/2021/TT-TTCP) — cần đối chiếu bản hợp nhất về cách tính ngày. Thời hạn giải quyết kiến nghị chưa có quy định chung: Ban tự quy định, HCTH xác nhận." },
            "phan_anh": { "label": "Phản ánh", "initial_days": 10, "initial_unit": "work", "initial_max_days": 10, "resolve_days": 30, "resolve_unit": "cal", "complex_days": 0, "ext_days": 15, "ext_max": 1,
                "basis": "Như kiến nghị: xử lý ban đầu 10 ngày (Điều 28 Luật Tiếp công dân); thời hạn giải quyết do Ban quy định, HCTH xác nhận." }
        },
        "remind_days": 3, "shift_holiday": true, "limitation_days": 90, "appeal_days": 30, "forward_days": 5, "report_period": "calendar",
        "public_lookup": false, "lookup_limit": 10, "lookup_window_min": 15, "create_task_default": true,
        "place": platform_core::cau_hinh::DIA_DANH_MAC_DINH, "signer_title": "GIÁM ĐỐC", "signer_name": "", "doc_symbol": "BQLDA-HCTH",
        "authorities": [
            { "value": "ban", "label": "Thuộc thẩm quyền giải quyết của Giám đốc Ban QLDA" },
            { "value": "ubnd_phuong", "label": nhan_cap_tren(&format!("{} {}", platform_core::cau_hinh::THU_TRUONG_CAP_TREN_MAC_DINH, platform_core::cau_hinh::DIA_DANH_MAC_DINH)) },
            { "value": "ubnd_tp", "label": "Thuộc thẩm quyền UBND Thành phố, sở, ngành Thành phố" },
            { "value": "court", "label": "Thuộc thẩm quyền Tòa án, cơ quan tiến hành tố tụng" },
            { "value": "other", "label": "Thuộc thẩm quyền cơ quan, tổ chức khác" }
        ],
        "fields": ["Bồi thường, hỗ trợ, tái định cư", "Đất đai", "Đầu tư xây dựng, chất lượng công trình", "Trật tự xây dựng, môi trường",
            "Chế độ, chính sách", "Cán bộ, viên chức, người lao động", "Lĩnh vực khác"]
    })
}
