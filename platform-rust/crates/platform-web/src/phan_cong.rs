//! Đọc bảng phân công nhân sự của đơn vị triển khai: `<thư mục dữ liệu>/phan-cong.json`.
//!
//! Vì sao tách ra khỏi mã nguồn: kho này CÔNG KHAI, nên phần định danh cán bộ thật (tên đăng nhập,
//! ai phụ trách phòng nào, ai xử lý bước nào) không nằm trong Git. Tệp nằm trong `data/`
//! (đã .gitignore); mẫu đã commit là `data/phan-cong.mau.json`.
//!
//! KHỚP bản Node `server/core/phan-cong.js` — hai bên phải đọc CÙNG một tệp thì cổng đối chiếu
//! Node↔Rust mới ra kết quả giống nhau.
//!
//! NGUYÊN TẮC: thiếu tệp / tệp hỏng / thiếu khóa đều BỎ QUA ÊM — không lỗi, không gán ai cả.
//! Bước quy trình không tra được người sẽ rơi về PHÒNG DỰ PHÒNG như cũ.

use serde_json::Value;
use std::path::PathBuf;
use std::sync::OnceLock;

/// Đường dẫn tệp: ưu tiên `PHAN_CONG_FILE`, sau đó thư mục chứa CSDL theo `DATABASE_URL`,
/// cuối cùng là `data/phan-cong.json` cạnh tiến trình.
fn file_path() -> PathBuf {
    if let Ok(p) = std::env::var("PHAN_CONG_FILE") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    if let Ok(url) = std::env::var("DATABASE_URL") {
        let path = url.strip_prefix("sqlite://").or_else(|| url.strip_prefix("sqlite:")).unwrap_or(&url).to_string();
        if let Some(parent) = std::path::Path::new(&path).parent() {
            if !parent.as_os_str().is_empty() {
                return parent.join("phan-cong.json");
            }
        }
    }
    PathBuf::from("data").join("phan-cong.json")
}

/// Nội dung tệp, đọc một lần cho mỗi tiến trình. Không đọc được ⇒ `Value::Null` (coi như không có tệp).
fn cfg() -> &'static Value {
    static CFG: OnceLock<Value> = OnceLock::new();
    CFG.get_or_init(|| {
        let p = file_path();
        match std::fs::read_to_string(&p) {
            Ok(s) => match serde_json::from_str::<Value>(&s) {
                Ok(v) => {
                    tracing::info!("[phan-cong] Đã đọc bảng phân công: {}", p.display());
                    v
                }
                Err(e) => {
                    tracing::warn!("[phan-cong] Bỏ qua {} (JSON hỏng): {e}", p.display());
                    Value::Null
                }
            },
            Err(_) => Value::Null,
        }
    })
}

/// Chuẩn hóa một tên đăng nhập; rỗng ⇒ None.
fn as_user(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim().to_lowercase();
    (!s.is_empty()).then_some(s)
}

/// Một tên đăng nhập theo `<mục>.<khóa>` (VD `workflow.tong_dat`).
pub fn one(section: &str, key: &str) -> Option<String> {
    as_user(cfg().get(section)?.get(key)?)
}

/// Danh sách tên đăng nhập theo `<mục>.<khóa>`. Nhận cả mảng lẫn chuỗi "a b c"; bỏ trùng, giữ thứ tự.
pub fn list(section: &str, key: &str) -> Vec<String> {
    let Some(v) = cfg().get(section).and_then(|s| s.get(key)) else {
        return vec![];
    };
    let raw: Vec<String> = match v {
        Value::Array(a) => a.iter().filter_map(as_user).collect(),
        Value::String(s) => s.split_whitespace().map(|x| x.to_lowercase()).collect(),
        _ => vec![],
    };
    let mut out: Vec<String> = Vec::with_capacity(raw.len());
    for x in raw {
        if !x.is_empty() && !out.contains(&x) {
            out.push(x);
        }
    }
    out
}
