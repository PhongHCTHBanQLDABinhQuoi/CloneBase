//! Danh sách phân hệ được dùng (`nav`) của `GET /api/auth/me` — khớp `navFor` trong `server/core/routes.js`.
//!
//! Bảng dưới chép từ `nav[]` của `server/modules/<phân hệ>/index.js`, đã xếp sẵn theo `order` đúng thứ tự Node trả.
//! Thêm/đổi mục ở bên Node thì sửa cả ở đây (phép thử `bang_khop_voi_node` bắt lệch).
//! Đây chỉ là cờ hiển thị menu; quyền thật vẫn do từng tuyến kiểm.

use serde_json::{json, Value};

struct Item {
    module: &'static str,
    path: &'static str,
    label: &'static str,
    icon: &'static str,
    group: &'static str,
    order: i64,
    perm: Option<&'static str>,
}

macro_rules! item {
    ($m:literal, $p:literal, $l:literal, $i:literal, $o:literal) => {
        item!($m, $p, $l, $i, $o, "main", None)
    };
    ($m:literal, $p:literal, $l:literal, $i:literal, $o:literal, $g:literal, $perm:expr) => {
        Item { module: $m, path: $p, label: $l, icon: $i, group: $g, order: $o, perm: $perm }
    };
}

const ITEMS: &[Item] = &[
    item!("admin", "/", "Tổng quan", "home", 0),
    item!("portal", "/me", "Cổng nhân viên", "user", 1),
    item!("chat", "/chat", "Tin nhắn", "message", 3),
    item!("dashboard", "/dashboard", "Bảng điều hành", "pie-chart", 4),
    item!("news", "/news", "Bảng tin", "rss", 5),
    item!("tasks", "/tasks", "Công việc", "check-square", 10),
    item!("goals", "/goals", "Mục tiêu", "target", 12),
    item!("docs", "/docs", "Văn bản", "file-text", 15),
    item!("requests", "/requests", "Đề xuất – Phê duyệt", "send", 20),
    item!("workflow", "/workflow", "Quy trình", "workflow", 25),
    item!("esign", "/esign", "Ký điện tử", "edit", 27, "main", Some("esign.use")),
    item!("timeoff", "/timeoff", "Nghỉ phép – Công tác", "umbrella", 30),
    item!("attendance", "/attendance", "Chấm công – Phân ca", "clock", 32),
    item!("meetings", "/meetings", "Lịch họp – Lịch tuần", "calendar", 35),
    item!("booking", "/booking", "Đặt xe, thiết bị, phòng", "car", 36),
    item!("delegation", "/delegation", "Ủy quyền", "user-check", 38),
    item!("ipm", "/ipm", "Dự án đầu tư", "layers", 44, "main", Some("ipm.view")),
    item!("citizen", "/citizen", "Tiếp công dân – Đơn thư", "users", 45),
    item!("gpmb", "/gpmb", "Bồi thường – GPMB", "map-pin", 45, "main", Some("gpmb.view")),
    item!("drive", "/drive", "Tài liệu", "folder", 60),
    item!("tables", "/tables", "Bảng dữ liệu", "database", 60),
    item!("assets", "/assets", "Tài sản", "archive", 65),
    item!("kpi", "/kpi", "Đánh giá xếp loại", "award", 70),
    item!("hrm", "/hrm", "Hồ sơ nhân sự", "user-check", 80),
    item!("onboarding", "/onboarding", "Hội nhập – nghỉ việc", "clipboard", 82),
    item!("payroll", "/payroll", "Lương", "briefcase", 82),
    item!("recruit", "/recruit", "Tuyển dụng", "user-check", 83),
    item!("training", "/training", "Đào tạo – Bồi dưỡng", "book", 84, "main", Some("training.view")),
    item!("admin", "/directory", "Danh bạ & Tổ chức", "users", 90),
    item!("automation", "/automation", "Liên kết tự động", "git-merge", 990, "admin", Some("automation.manage")),
    item!("admin", "/admin", "Quản trị hệ thống", "settings", 999, "admin", Some("admin.users.view")),
    item!("admin", "/integrations", "Tích hợp, API", "link", 1000, "admin", Some("admin.api.manage")),
];

/// `guest`: `Some(danh sách phân hệ được phép)` với tài khoản khách, `None` với người còn lại.
pub(crate) fn nav_for(can: impl Fn(&str) -> bool, guest: Option<&[String]>) -> Vec<Value> {
    ITEMS
        .iter()
        .filter(|i| i.perm.is_none_or(&can))
        // Khách: chỉ trang Tổng quan và phân hệ được phép.
        .filter(|i| guest.is_none_or(|g| i.path == "/" || g.iter().any(|m| m == i.module)))
        .map(|i| json!({ "module": i.module, "path": i.path, "label": i.label, "icon": i.icon, "group": i.group, "order": i.order }))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(v: &[Value]) -> Vec<&str> {
        v.iter().filter_map(|x| x["path"].as_str()).collect()
    }

    #[test]
    fn khach_chi_thay_tong_quan_va_phan_he_duoc_phep() {
        let allowed = vec!["tasks".to_string(), "esign".to_string()];
        // Khách không có quyền `esign.use` thì không thấy Ký điện tử dù phân hệ được phép.
        assert_eq!(paths(&nav_for(|_| false, Some(&allowed))), vec!["/", "/tasks"]);
        assert_eq!(paths(&nav_for(|_| true, Some(&allowed))), vec!["/", "/tasks", "/esign"]);
        assert_eq!(paths(&nav_for(|_| true, Some(&[]))), vec!["/"]);
    }

    #[test]
    fn muc_co_quyen_bi_an_khi_thieu_quyen() {
        let none = nav_for(|_| false, None);
        assert!(!paths(&none).contains(&"/admin") && !paths(&none).contains(&"/gpmb"));
        assert_eq!(nav_for(|_| true, None).len(), ITEMS.len());
    }

    #[test]
    fn bang_khop_voi_node() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../server/modules");
        for i in ITEMS {
            let src = std::fs::read_to_string(dir.join(i.module).join("index.js")).expect(i.module);
            let line = src.lines().find(|l| l.contains(&format!("path: '{}', label:", i.path))).unwrap_or_else(|| panic!("thiếu {}", i.path));
            for want in [format!("label: '{}'", i.label), format!("icon: '{}'", i.icon), format!("order: {}", i.order)] {
                assert!(line.contains(&want), "{}: thiếu {want}", i.path);
            }
        }
    }
}
