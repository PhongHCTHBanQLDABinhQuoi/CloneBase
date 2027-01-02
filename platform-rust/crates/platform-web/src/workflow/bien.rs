//! Dòng 482 — **bước sau dùng kết quả bước trước**.
//!
//! Mỗi trường của biểu mẫu động có `stage_key` (thuộc bước nào) và `io` (`input` = nhập khi VÀO bước,
//! `output` = nhập khi RỜI bước). Công thức và điều kiện rẽ nhánh vốn đã đọc được trường của bước
//! khác. Còn thiếu là phần **văn bản**: nội dung việc cần làm, hướng dẫn bước, tiêu đề tự đặt — vẫn
//! là chữ chết, người soạn mẫu phải viết chung chung cho mọi phiếu.
//!
//! Ở đây `{{ma_truong}}` trong văn bản của bước được thay bằng giá trị đã nhập, kể cả giá trị nhập từ
//! các bước TRƯỚC.
//!
//! Hai điều cố ý:
//!
//! * **Trường mật (`secure`) không bao giờ bị thay** — trả lại đúng `{{ma}}` như cũ. Trường mật chỉ
//!   vài người xem được; thay nó vào một dòng việc cần làm mà cả phiếu đọc được thì coi như hết mật.
//! * **Chỉ biến của bước TRƯỚC và trường chung** mới dùng được ở một bước. Trường của bước sau lúc ấy
//!   chưa ai nhập, thay vào chỉ ra chuỗi rỗng và người đọc tưởng là bỏ trống.

use super::kit::{self, list, st, text_of, truthy};
use super::*;
use std::collections::HashMap;

/// Mọi `{{ma}}` trong `src`, không phân biệt có trường hay không.
fn cac_ma(src: &str) -> Vec<String> {
    let mut out = vec![];
    let b = src.as_bytes();
    let mut i = 0;
    while i + 3 < b.len() {
        if b[i] == b'{' && b[i + 1] == b'{' {
            if let Some(j) = src[i + 2..].find("}}") {
                let ma = src[i + 2..i + 2 + j].trim().to_string();
                if !ma.is_empty() && !out.contains(&ma) {
                    out.push(ma);
                }
                i += 2 + j + 2;
                continue;
            }
        }
        i += 1;
    }
    out
}

/// Giá trị một trường, viết ra cho người đọc (không phải JSON).
fn doc_duoc(f: &Value, v: &Value, ten_nguoi: &HashMap<i64, String>) -> String {
    match st(f, "type") {
        "checkbox" => if truthy(Some(v)) { "Có".into() } else { "Không".into() },
        "date" => {
            let t = text_of(v);
            // yyyy-mm-dd → dd/mm/yyyy, như mọi chỗ khác trong hệ thống.
            match (t.len() >= 10).then(|| (&t[0..4], &t[5..7], &t[8..10])) {
                Some((y, m, d)) if y.bytes().all(|c| c.is_ascii_digit()) => format!("{d}/{m}/{y}"),
                _ => t,
            }
        }
        "money" | "currency" => {
            let x = kit::money(v).or_else(|| kit::vi_number(v)).unwrap_or(0.0);
            let nguyen = x.abs().trunc() as i64;
            let mut s = nguyen.to_string();
            let mut i = s.len() as i64 - 3;
            while i > 0 {
                s.insert(i as usize, '.');
                i -= 3;
            }
            if x < 0.0 {
                s.insert(0, '-');
            }
            s
        }
        "users" => ids_of(v).iter().filter_map(|id| ten_nguoi.get(id).cloned()).collect::<Vec<_>>().join(", "),
        "select_multi" => v.as_array().map(|a| a.iter().map(text_of).filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ")).unwrap_or_default(),
        "table" | "file" => String::new(),
        _ => match v {
            Value::Null => String::new(),
            Value::String(s) => s.clone(),
            Value::Number(x) => {
                let f = x.as_f64().unwrap_or(0.0);
                if f.fract() == 0.0 { format!("{}", f as i64) } else { format!("{f}") }
            }
            _ => text_of(v),
        },
    }
}

/// Các trường **dùng được** ở bước `step_key`: trường chung + trường của các bước trước, trừ trường mật.
///
/// `steps` phải đã theo đúng thứ tự chạy. `step_key` rỗng = soạn ở mức phiếu ⇒ chỉ trường chung.
pub fn truong_dung_duoc<'a>(tpl: &'a Value, steps: &[Value], step_key: &str) -> Vec<&'a Value> {
    let truoc: Vec<String> = match steps.iter().position(|x| st(x, "step_key") == step_key) {
        Some(i) => steps[..=i].iter().map(|x| s(x, "step_key")).collect(),
        None => vec![],
    };
    list(tpl, "fields")
        .into_iter()
        .filter(|f| f.get("secure").filter(|x| x.is_object()).is_none())
        .filter(|f| {
            let sk = st(f, "stage_key");
            if sk.is_empty() {
                return true;
            }
            if !truoc.iter().any(|k| k == sk) {
                return false;
            }
            // Ở CHÍNH bước này thì chỉ dùng được trường `input` (nhập lúc vào bước); trường `output`
            // phải rời bước mới có, lúc dựng việc cần làm thì còn trống.
            sk != step_key || st(f, "io") == "input"
        })
        .collect()
}

/// Thay `{{ma}}` trong `src` bằng giá trị trường đã nhập. Mã không khớp trường dùng được thì **giữ
/// nguyên** — người soạn mẫu gõ sai sẽ thấy ngay, còn hơn mất chữ mà không hiểu vì sao.
pub fn thay(src: &str, tpl: &Value, steps: &[Value], step_key: &str, data: &Map<String, Value>, ten_nguoi: &HashMap<i64, String>) -> String {
    if !src.contains("{{") {
        return src.to_string();
    }
    let dung = truong_dung_duoc(tpl, steps, step_key);
    let mut out = src.to_string();
    for ma in cac_ma(src) {
        let Some(f) = dung.iter().find(|f| st(f, "key") == ma) else { continue };
        let v = data.get(&ma).cloned().unwrap_or(Value::Null);
        out = out.replace(&format!("{{{{{ma}}}}}"), &doc_duoc(f, &v, ten_nguoi));
    }
    out
}

/// Tên người cho mọi trường `users` có trong `data` — một lượt hỏi, không hỏi từng trường.
pub async fn ten_nguoi(db: &mut Db, tpl: &Value, data: &Map<String, Value>) -> R<HashMap<i64, String>> {
    let mut ids: Vec<i64> = vec![];
    for f in list(tpl, "fields").iter().filter(|f| st(f, "type") == "users") {
        if let Some(v) = data.get(st(f, "key")) {
            for id in ids_of(v) {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
    }
    let mut out = HashMap::new();
    if ids.is_empty() {
        return Ok(out);
    }
    let binds: Vec<Value> = ids.iter().map(|x| json!(x)).collect();
    let rows = db.rows(&format!("SELECT id, full_name FROM users WHERE id IN ({})", marks(ids.len())), &binds).await?;
    for r in rows {
        out.insert(n(&r, "id").unwrap_or(0), s(&r, "full_name"));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn mau() -> Value {
        json!({ "fields": [
            { "key": "ho_ten", "label": "Họ tên", "type": "text", "stage_key": "", "io": "" },
            { "key": "so_tien", "label": "Số tiền", "type": "money", "stage_key": "tiep_nhan", "io": "output" },
            { "key": "ngay_hen", "label": "Ngày hẹn", "type": "date", "stage_key": "tiep_nhan", "io": "output" },
            { "key": "ghi_chu_tham_dinh", "label": "Ghi chú", "type": "text", "stage_key": "tham_dinh", "io": "input" },
            { "key": "ket_luan", "label": "Kết luận", "type": "text", "stage_key": "tham_dinh", "io": "output" },
            { "key": "mat_khau", "label": "Mật khẩu", "type": "text", "stage_key": "", "io": "", "secure": { "users": [9] } }
        ] })
    }
    fn cac_buoc() -> Vec<Value> {
        vec![json!({ "step_key": "tiep_nhan" }), json!({ "step_key": "tham_dinh" }), json!({ "step_key": "duyet" })]
    }

    #[test]
    fn buoc_sau_dung_duoc_ket_qua_buoc_truoc() {
        let (t, b) = (mau(), cac_buoc());
        let d: Map<String, Value> = serde_json::from_value(json!({ "ho_ten": "Trần Văn A", "so_tien": 1500000, "ngay_hen": "2027-03-05" })).unwrap();
        let r = thay("Đối chiếu hồ sơ {{ho_ten}} — {{so_tien}} đ, hẹn {{ngay_hen}}", &t, &b, "tham_dinh", &d, &HashMap::new());
        assert_eq!(r, "Đối chiếu hồ sơ Trần Văn A — 1.500.000 đ, hẹn 05/03/2027");
    }

    #[test]
    fn khong_dung_duoc_truong_cua_buoc_sau() {
        let (t, b) = (mau(), cac_buoc());
        let d: Map<String, Value> = serde_json::from_value(json!({ "ket_luan": "đồng ý" })).unwrap();
        // Ở bước tiếp nhận, `ket_luan` của bước thẩm định chưa ai nhập ⇒ giữ nguyên mã, không ra rỗng.
        assert_eq!(thay("Kết luận: {{ket_luan}}", &t, &b, "tiep_nhan", &d, &HashMap::new()), "Kết luận: {{ket_luan}}");
        // Và ngay tại bước thẩm định, `ket_luan` là đầu RA nên lúc vào bước vẫn chưa có.
        assert_eq!(thay("Kết luận: {{ket_luan}}", &t, &b, "tham_dinh", &d, &HashMap::new()), "Kết luận: {{ket_luan}}");
        // Còn `ghi_chu_tham_dinh` là đầu VÀO của chính bước ấy ⇒ dùng được.
        let d2: Map<String, Value> = serde_json::from_value(json!({ "ghi_chu_tham_dinh": "thiếu sổ đỏ" })).unwrap();
        assert_eq!(thay("Lưu ý: {{ghi_chu_tham_dinh}}", &t, &b, "tham_dinh", &d2, &HashMap::new()), "Lưu ý: thiếu sổ đỏ");
    }

    #[test]
    fn truong_mat_khong_bao_gio_bi_thay() {
        let (t, b) = (mau(), cac_buoc());
        let d: Map<String, Value> = serde_json::from_value(json!({ "mat_khau": "bi-mat-that" })).unwrap();
        let r = thay("Khoá: {{mat_khau}}", &t, &b, "tham_dinh", &d, &HashMap::new());
        assert_eq!(r, "Khoá: {{mat_khau}}");
        assert!(!r.contains("bi-mat-that"));
    }

    #[test]
    fn ma_la_va_van_ban_khong_co_bien_thi_giu_nguyen() {
        let (t, b) = (mau(), cac_buoc());
        let d: Map<String, Value> = serde_json::from_value(json!({ "ho_ten": "A" })).unwrap();
        assert_eq!(thay("Không có biến nào", &t, &b, "tham_dinh", &d, &HashMap::new()), "Không có biến nào");
        assert_eq!(thay("{{khong_ton_tai}}", &t, &b, "tham_dinh", &d, &HashMap::new()), "{{khong_ton_tai}}");
        assert_eq!(thay("{{ mở mà không đóng", &t, &b, "tham_dinh", &d, &HashMap::new()), "{{ mở mà không đóng");
    }

    #[test]
    fn danh_sach_bien_dung_duoc_theo_tung_buoc() {
        let (t, b) = (mau(), cac_buoc());
        let k = |s: &str| truong_dung_duoc(&t, &b, s).iter().map(|f| st(f, "key").to_string()).collect::<Vec<_>>();
        assert_eq!(k("tiep_nhan"), vec!["ho_ten"]);
        assert_eq!(k("tham_dinh"), vec!["ho_ten", "so_tien", "ngay_hen", "ghi_chu_tham_dinh"]);
        assert_eq!(k("duyet"), vec!["ho_ten", "so_tien", "ngay_hen", "ghi_chu_tham_dinh", "ket_luan"]);
        // Mức phiếu (không thuộc bước nào) chỉ có trường chung.
        assert_eq!(k(""), vec!["ho_ten"]);
        // Không bước nào chứa trường mật.
        assert!(!k("duyet").contains(&"mat_khau".to_string()));
    }
}
