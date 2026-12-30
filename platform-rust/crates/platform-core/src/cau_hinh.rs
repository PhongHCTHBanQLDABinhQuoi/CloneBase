//! Khuôn cấu hình dùng chung: **mặc định trong mã + ghi đè qua bảng `settings`**.
//!
//! Để trống khoá = dùng mặc định, nên phân hệ nhận khuôn này không đổi hành vi.

use crate::PgPool;
use serde_json::Value;

/// Địa danh ghi trên văn bản khi cơ quan chưa đặt `settings['org.place']`.
pub const DIA_DANH_MAC_DINH: &str = "Bình Quới";
/// Tên cơ quan khi chưa đặt `settings['org.name']`.
pub const TEN_CO_QUAN_MAC_DINH: &str = "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới";
/// Cơ quan chủ quản khi chưa đặt `settings['org.parent']`.
pub const CO_QUAN_CHU_QUAN_MAC_DINH: &str = "Ủy ban nhân dân phường Bình Quới";
/// Tên ngắn khi chưa đặt `settings['org.short_name']`.
pub const TEN_NGAN_MAC_DINH: &str = "Ban QLDA Bình Quới";
/// Người đứng đầu cấp trên, cách ghi ngắn khi chưa đặt gì.
pub const THU_TRUONG_CAP_TREN_MAC_DINH: &str = "Chủ tịch UBND phường";
/// Mã phòng ký thừa lệnh khi chưa đặt `settings['docs.tl_dept_code']`.
pub const MA_PHONG_TL_MAC_DINH: &str = "HCTH";

/// Tập thể lãnh đạo cơ quan khi chưa đặt `settings['org.leadership']`.
pub const BAN_LANH_DAO_MAC_DINH: &str = "Ban Giám đốc";

/// Bộ phận hành chính trong thông báo khi cơ quan chưa đặt gì.
pub const PHONG_HC_MAC_DINH: &str = "Phòng HCTH";
/// Cách gọi cho cơ quan khác chưa đặt `settings['org.office_name']` (khớp `co_quan_moi`).
pub const PHONG_HC_CHUNG: &str = "Bộ phận hành chính";

/// Gộp sâu `over` lên `base` — khớp `deepMerge` của `server/modules/kpi/ext.js`.
///
/// - Đối tượng: gộp từng khoá, **chỉ giữ khoá có trong mặc định** (khoá lạ bị bỏ).
/// - Mảng: **thay nguyên**, không nối; ghi đè không phải mảng thì giữ mặc định.
/// - Giá trị đơn: `null` hoặc thiếu = giữ mặc định. Node khác đúng ở đây (`null` đè được lên giá
///   trị đơn); Rust giữ mặc định để một ô bỏ trống không làm mất ngưỡng.
///
/// Phân hệ cần giữ khoá lạ (như `citizen.config`) thì **không** dùng hàm này.
pub fn gop(base: &Value, over: &Value) -> Value {
    match base {
        Value::Object(b) => Value::Object(b.iter().map(|(k, v)| (k.clone(), gop(v, over.get(k).unwrap_or(&Value::Null)))).collect()),
        Value::Array(_) => if over.is_array() { over.clone() } else { base.clone() },
        _ => if over.is_null() { base.clone() } else { over.clone() },
    }
}

async fn tho(db: &PgPool, khoa: &str) -> Option<String> {
    sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(khoa).fetch_optional(db).await.ok().flatten()
}

/// Giá trị JSON của `settings[khoa]`; `Null` khi thiếu hoặc không phải JSON.
pub async fn doc_khoa(db: &PgPool, khoa: &str) -> Value {
    tho(db, khoa).await.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// Giá trị chữ của `settings[khoa]`; `None` khi thiếu hoặc trống.
/// Chuỗi trần (không bọc JSON) vẫn nhận, như `settings.get` của Node.
pub async fn chuoi(db: &PgPool, khoa: &str) -> Option<String> {
    let t = tho(db, khoa).await.map(|t| match serde_json::from_str::<Value>(&t) {
        Ok(v) => v.as_str().unwrap_or("").to_string(),
        Err(_) => t,
    });
    t.map(|c| c.trim().to_string()).filter(|c| !c.is_empty())
}

/// Như [`chuoi`] nhưng coi giá trị trùng mặc định là chưa đổi.
pub async fn da_doi(db: &PgPool, khoa: &str, mac_dinh: &str) -> Option<String> {
    chuoi(db, khoa).await.filter(|v| v != mac_dinh)
}

/// Tên ngắn người quản trị đã đặt: `org.short_name`, không có thì `org.name` của cơ quan khác.
/// `None` = dùng mặc định của nơi gọi.
pub async fn ten_ngan_rieng(db: &PgPool) -> Option<String> {
    match chuoi(db, "org.short_name").await {
        Some(s) => Some(s),
        None => da_doi(db, "org.name", TEN_CO_QUAN_MAC_DINH).await,
    }
}

/// Tên bộ phận hành chính – nhân sự ghi trong thông báo gửi người dùng.
/// `org.office_name` → cơ quan khác (đã đổi `org.name`) thì tên chung → chữ cũ.
pub async fn phong_hc(db: &PgPool) -> String {
    if let Some(t) = chuoi(db, "org.office_name").await {
        return t;
    }
    match da_doi(db, "org.name", TEN_CO_QUAN_MAC_DINH).await {
        Some(_) => PHONG_HC_CHUNG.to_string(),
        None => PHONG_HC_MAC_DINH.to_string(),
    }
}

pub async fn ban_lanh_dao(db: &PgPool) -> String {
    chuoi(db, "org.leadership").await.unwrap_or_else(|| BAN_LANH_DAO_MAC_DINH.to_string())
}

/// Cơ quan chủ quản cách ghi ngắn ("UBND …"). `None` = chưa đặt khác mặc định.
pub async fn chu_quan_ngan_rieng(db: &PgPool) -> Option<String> {
    da_doi(db, "org.parent", CO_QUAN_CHU_QUAN_MAC_DINH).await.map(|p| p.replacen("Ủy ban nhân dân", "UBND", 1))
}

/// Người đứng đầu cơ quan chủ quản. `None` = chưa đặt khác mặc định.
pub async fn thu_truong_cap_tren_rieng(db: &PgPool) -> Option<String> {
    chu_quan_ngan_rieng(db).await.map(|p| if p.starts_with("UBND") { format!("Chủ tịch {p}") } else { format!("Thủ trưởng {p}") })
}

/// Địa danh theo thứ tự: giá trị riêng của phân hệ → `org.place` → [`DIA_DANH_MAC_DINH`].
pub async fn dia_danh(db: &PgPool, rieng: Option<&str>) -> String {
    if let Some(r) = rieng.map(str::trim).filter(|r| !r.is_empty()) {
        return r.to_string();
    }
    chuoi(db, "org.place").await.unwrap_or_else(|| DIA_DANH_MAC_DINH.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn gop_theo_tung_ca_bien() {
        let base = json!({"a": {"x": 1, "y": 2}, "m": [1, 2], "s": "cu"});
        assert_eq!(gop(&base, &Value::Null), base);
        assert_eq!(
            gop(&base, &json!({"a": {"y": 9}, "m": [3], "s": null, "la": 1})),
            json!({"a": {"x": 1, "y": 9}, "m": [3], "s": "cu"})
        );
        // Sai kiểu ở đối tượng hoặc mảng thì giữ mặc định.
        assert_eq!(gop(&base, &json!({"a": 5, "m": "x"})), base);
    }

    #[tokio::test]
    async fn ten_ngan_theo_thu_tu_uu_tien() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let dat = |k: &'static str, v: &'static str| sqlx::query("INSERT OR REPLACE INTO settings VALUES (?, ?)").bind(k).bind(v).execute(&db);
        assert_eq!(ten_ngan_rieng(&db).await, None);
        dat("org.name", TEN_CO_QUAN_MAC_DINH).await.unwrap();
        assert_eq!(ten_ngan_rieng(&db).await, None, "tên đầy đủ mặc định không được thay tên ngắn");
        dat("org.name", "\"Cơ quan Thử\"").await.unwrap();
        assert_eq!(ten_ngan_rieng(&db).await.as_deref(), Some("Cơ quan Thử"));
        dat("org.short_name", "\"CQT\"").await.unwrap();
        assert_eq!(ten_ngan_rieng(&db).await.as_deref(), Some("CQT"));
    }

    /// Chỗ cố ý còn chữ "Phòng HCTH": (tệp, đoạn nhận ra dòng, lý do). Mục không còn khớp dòng nào thì báo.
    const GIU: &[(&str, &str, &str)] = &[
        ("platform-core/src/cau_hinh.rs", "const PHONG_HC_MAC_DINH", "nơi khai chữ mặc định"),
        ("platform-core/src/co_quan_moi.rs", "(\"roles\", \"description\"", "luật đổi tên cho cơ quan mới"),
        ("platform-core/src/co_quan_moi.rs", "(\"permissions\", \"name\"", "luật đổi tên cho cơ quan mới"),
        // Tên quyền gieo một lần (INSERT OR IGNORE); cơ quan mới được `go_noi_dung_rieng` đổi lại.
        ("platform-web/src/attendance.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/hrm.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/kpi.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/recruit.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/timeoff.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/training.rs", "(Phòng HCTH)\"),", "tên quyền, co_quan_moi đổi"),
        ("platform-web/src/docs/meta.rs", "Trưởng phòng HCTH ký thừa lệnh", "sign_label thay bằng mã phòng đang cấu hình"),
        // Dữ liệu khởi tạo mà bản Rust KHÔNG gieo khi chạy (hàm chỉ phép thử gọi hoặc chưa ai gọi).
        // Nối vào lúc khởi động thì phải đổi chữ trước.
        ("platform-web/src/attendance.rs", "Số công của ca do Phòng HCTH xác nhận.", "seed_data chưa được gọi"),
        ("platform-web/src/onboarding.rs", "Khai báo thông tin cá nhân cho hồ sơ nhân sự", "seed_templates chưa được gọi"),
        ("platform-web/src/timeoff.rs", "const NOTE_PN", "seed_types chưa được gọi"),
        ("platform-web/src/timeoff.rs", "(\"OM\", ", "seed_types chưa được gọi"),
        ("platform-web/src/timeoff.rs", "(\"CT\", ", "seed_types chưa được gọi"),
        ("platform-web/src/timeoff.rs", "(\"NB\", ", "seed_types chưa được gọi"),
    ];

    /// Bắt cả chữ nằm giữa câu. Chỉ tìm "phòng HCTH" (mọi kiểu hoa thường); "HCTH" đứng không có
    /// chữ "phòng" và số hiệu `…-HCTH` nằm ngoài phạm vi.
    #[test]
    fn khong_dong_cung_phong_hcth_giua_cau() {
        fn quet(p: &std::path::Path, goc: &std::path::Path, dung: &mut [bool], loi: &mut Vec<String>) {
            if p.is_dir() {
                for e in std::fs::read_dir(p).unwrap() {
                    quet(&e.unwrap().path(), goc, dung, loi);
                }
                return;
            }
            if p.extension().is_none_or(|x| x != "rs") || p.file_name().is_some_and(|n| n == "tests.rs") {
                return;
            }
            let ten = p.strip_prefix(goc).unwrap().to_string_lossy().replace('\\', "/");
            let s = std::fs::read_to_string(p).unwrap().replace('\r', "");
            let dong: Vec<&str> = s.lines().collect();
            for (i, d) in dong.iter().enumerate() {
                if d.trim() == "#[cfg(test)]" && dong.get(i + 1).is_some_and(|k| k.contains("mod ") && k.contains('{')) {
                    break;
                }
                if d.trim_start().starts_with("//") || !d.to_lowercase().contains("phòng hcth") {
                    continue;
                }
                match GIU.iter().position(|(t, doan, _)| *t == ten && d.contains(doan)) {
                    Some(k) => dung[k] = true,
                    None => loi.push(format!("{ten}:{}", i + 1)),
                }
            }
        }
        let goc = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let (mut dung, mut loi) = (vec![false; GIU.len()], vec![]);
        for d in ["platform-core/src", "platform-web/src"] {
            quet(&goc.join(d), &goc, &mut dung, &mut loi);
        }
        assert!(loi.is_empty(), "còn đóng cứng tên phòng giữa câu: {loi:#?}");
        let thua: Vec<_> = GIU.iter().zip(&dung).filter(|(_, d)| !**d).map(|(g, _)| g).collect();
        assert!(thua.is_empty(), "ngoại lệ không còn khớp dòng nào, bỏ đi: {thua:#?}");
    }

    #[tokio::test]
    async fn phong_hc_theo_cau_hinh() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let dat = |k: &'static str, v: &'static str| sqlx::query("INSERT OR REPLACE INTO settings VALUES (?, ?)").bind(k).bind(v).execute(&db);
        assert_eq!(phong_hc(&db).await, "Phòng HCTH");
        dat("org.name", TEN_CO_QUAN_MAC_DINH).await.unwrap();
        assert_eq!(phong_hc(&db).await, "Phòng HCTH");
        dat("org.name", "Cơ quan Thử").await.unwrap();
        assert_eq!(phong_hc(&db).await, "Bộ phận hành chính");
        dat("org.office_name", "Văn phòng Sở").await.unwrap();
        assert_eq!(phong_hc(&db).await, "Văn phòng Sở");
    }

    /// Phân hệ đã gỡ đóng cứng: mã sản phẩm không được viết lại tên cơ quan (đợt sau thì thêm vào danh sách).
    ///
    /// Phạm vi HẸP: với mã phòng chỉ bắt chuỗi đứng một mình (`"HCTH"`). Chữ nằm giữa câu, ví dụ
    /// `"Liên hệ Phòng HCTH."`, phép thử này KHÔNG bắt, nên nó xanh không có nghĩa là đã sạch.
    #[test]
    fn khong_dong_cung_ten_co_quan_dang_chuoi_doc_lap() {
        fn quet(p: &std::path::Path, loi: &mut Vec<String>) {
            if p.is_dir() {
                for e in std::fs::read_dir(p).unwrap() {
                    quet(&e.unwrap().path(), loi);
                }
                return;
            }
            if p.extension().is_none_or(|x| x != "rs") || p.file_name().is_some_and(|n| n == "tests.rs") {
                return;
            }
            let s = std::fs::read_to_string(p).unwrap().replace('\r', "");
            let dong: Vec<&str> = s.lines().collect();
            for (i, d) in dong.iter().enumerate() {
                // Khối kiểm thử luôn nằm cuối tệp.
                if d.trim() == "#[cfg(test)]" && dong.get(i + 1).is_some_and(|k| k.contains("mod ") && k.contains('{')) {
                    break;
                }
                let t = d.trim_start();
                // "Chủ tịch UBND cấp xã/tỉnh" là câu chữ của luật, không phải tên cơ quan.
                let mut t2 = t.replace("Chủ tịch UBND cấp", "");
                // Cố ý giữ, lý do ghi ở docs/song-song/KIEM-KE-DONG-CUNG-TEN.md.
                if p.ends_with("gpmb/config.rs") {
                    // Tên bước theo thẩm quyền luật định; danh mục phường là dữ liệu mà hồ sơ hộ dân tham chiếu.
                    for giu in ["\"Chủ tịch UBND ban hành quyết định thu hồi đất\"", "it(\"BQ\", \"Bình Quới\")"] {
                        t2 = t2.replace(giu, "");
                    }
                }
                if !t.starts_with("//") && ["Bình Quới", "BÌNH QUỚI", "Chủ tịch UBND", "\"HCTH\""].iter().any(|c| t2.contains(c)) {
                    loi.push(format!("{}:{}", p.display(), i + 1));
                }
            }
        }
        let goc = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../platform-web/src");
        let mut loi = vec![];
        for m in [
            "docs", "esign", "kpi", "meetings", "timeoff", "account", "citizen",
            "gpmb", "workflow", "training", "payroll", "recruit", "attendance",
            "assets_http", "automation", "tables_http", "ipm", "news", "requests",
        ] {
            let ds: Vec<_> = [goc.join(m), goc.join(format!("{m}.rs"))].into_iter().filter(|p| p.exists()).collect();
            assert!(!ds.is_empty(), "không thấy mã của phân hệ {m}");
            ds.iter().for_each(|p| quet(p, &mut loi));
        }
        assert!(loi.is_empty(), "còn đóng cứng tên cơ quan: {loi:#?}");
    }

    #[tokio::test]
    async fn cap_tren_va_ban_lanh_dao_theo_cau_hinh() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let dat = |k: &'static str, v: &'static str| sqlx::query("INSERT OR REPLACE INTO settings VALUES (?, ?)").bind(k).bind(v).execute(&db);
        dat("org.parent", CO_QUAN_CHU_QUAN_MAC_DINH).await.unwrap();
        assert_eq!((chu_quan_ngan_rieng(&db).await, thu_truong_cap_tren_rieng(&db).await), (None, None));
        assert_eq!(ban_lanh_dao(&db).await, "Ban Giám đốc");
        dat("org.parent", "Ủy ban nhân dân xã Thử").await.unwrap();
        assert_eq!(thu_truong_cap_tren_rieng(&db).await.as_deref(), Some("Chủ tịch UBND xã Thử"));
        dat("org.parent", "Sở Thử").await.unwrap();
        assert_eq!(thu_truong_cap_tren_rieng(&db).await.as_deref(), Some("Thủ trưởng Sở Thử"));
        dat("org.leadership", "Ban Lãnh đạo Sở").await.unwrap();
        assert_eq!(ban_lanh_dao(&db).await, "Ban Lãnh đạo Sở");
    }

    #[tokio::test]
    async fn dia_danh_theo_thu_tu_uu_tien() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert_eq!(dia_danh(&db, None).await, DIA_DANH_MAC_DINH);
        for (luu, mong) in [("\"Địa Danh Thử\"", "Địa Danh Thử"), ("Chuỗi trần", "Chuỗi trần"), ("\"  \"", DIA_DANH_MAC_DINH), ("null", DIA_DANH_MAC_DINH)] {
            sqlx::query("INSERT OR REPLACE INTO settings VALUES ('org.place', ?)").bind(luu).execute(&db).await.unwrap();
            assert_eq!(dia_danh(&db, None).await, mong, "{luu}");
            assert_eq!(dia_danh(&db, Some("  ")).await, mong, "{luu}");
            assert_eq!(dia_danh(&db, Some("Riêng")).await, "Riêng");
        }
    }
}
