//! hrm/tpl.rs — WAVE 8.4: port SINH VĂN BẢN TỪ MẪU WORD (.docx) + NHẬP HỒ SƠ TỪ EXCEL.
//! Sao y `server/modules/hrm/templates.js` (mẫu công văn) và phần nhập Excel của `routes.js`.
//! Trước 8.4 các tuyến này còn rơi proxy sang Node — nay phục vụ native Rust để bỏ phụ thuộc Node.
//!
//! - `GET /templates/variables` — danh sách biến hợp lệ (+ trường tùy chỉnh) + loops + kinds.
//! - `GET|POST /templates`, `GET|PUT|DELETE /templates/{rid}` — quản lý mẫu.
//! - `POST /templates/{rid}/generate` — sinh .docx qua `crate::docx_template::render_docx` (1 người → .docx; nhiều → .zip).
//! - `GET /import/template` — tải mẫu nhập Excel (.xlsx qua `crate::docgen::xlsx_bytes`).
//! - `POST /import` — nhập hồ sơ từ Excel (đọc qua `crate::docgen::read_xlsx`; kiểm trùng CCCD/BHXH).
//!
//! Biến nhạy cảm (CCCD, BHXH, MST, tài khoản) chỉ điền khi người tạo có ĐÚNG quyền `hrm.manage`.
use super::*;
use axum::http::{header, StatusCode};
use axum::response::IntoResponse;
use regex::Regex;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write as _};
use std::path::PathBuf;
use std::sync::OnceLock;

fn sha256_hex(b: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(b);
    h.finalize().iter().map(|x| format!("{x:02x}")).collect()
}
fn rand_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    let _ = getrandom::fill(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/// Loại văn bản mẫu (khớp `TPL_KINDS` của Node).
const TPL_KINDS: &[(&str, &str)] = &[
    ("hdlv", "Hợp đồng làm việc"),
    ("hdld", "Hợp đồng lao động"),
    ("quyet_dinh", "Quyết định"),
    ("xac_nhan", "Giấy xác nhận"),
    ("khac", "Văn bản khác"),
];
const TPL_KIND_KEYS: &[&str] = &["hdlv", "hdld", "quyet_dinh", "xac_nhan", "khac"];

/// `[biến, mô tả, nhóm, nhạy cảm]` — khớp `VARS` của `templates.js`.
const VARS: &[(&str, &str, &str, bool)] = &[
    ("ho_ten", "Họ và tên", "Cá nhân", false),
    ("ho_ten_hoa", "Họ và tên (chữ in hoa)", "Cá nhân", false),
    ("ma_nv", "Mã nhân sự (mã nhân viên hoặc tên đăng nhập)", "Cá nhân", false),
    ("ngay_sinh", "Ngày sinh (dd/mm/yyyy)", "Cá nhân", false),
    ("gioi_tinh", "Giới tính", "Cá nhân", false),
    ("ong_ba", "Ông / Bà (theo giới tính)", "Cá nhân", false),
    ("noi_sinh", "Nơi sinh", "Cá nhân", false),
    ("que_quan", "Quê quán", "Cá nhân", false),
    ("dan_toc", "Dân tộc", "Cá nhân", false),
    ("ton_giao", "Tôn giáo", "Cá nhân", false),
    ("dia_chi", "Nơi thường trú", "Cá nhân", false),
    ("cho_o", "Chỗ ở hiện nay", "Cá nhân", false),
    ("dien_thoai", "Điện thoại", "Cá nhân", false),
    ("email", "Thư điện tử", "Cá nhân", false),
    ("cccd", "Số CCCD", "Giấy tờ (nhạy cảm)", true),
    ("ngay_cap", "Ngày cấp CCCD", "Giấy tờ (nhạy cảm)", true),
    ("noi_cap", "Nơi cấp CCCD", "Giấy tờ (nhạy cảm)", true),
    ("so_bhxh", "Mã số BHXH", "Giấy tờ (nhạy cảm)", true),
    ("mst", "Mã số thuế cá nhân", "Giấy tờ (nhạy cảm)", true),
    ("so_tai_khoan", "Số tài khoản ngân hàng", "Giấy tờ (nhạy cảm)", true),
    ("ngan_hang", "Ngân hàng, chi nhánh", "Giấy tờ (nhạy cảm)", true),
    ("phong", "Phòng", "Công việc", false),
    ("chuc_vu", "Chức vụ", "Công việc", false),
    ("chuc_danh", "Chức danh", "Công việc", false),
    ("vi_tri", "Vị trí việc làm", "Công việc", false),
    ("ma_vi_tri", "Mã vị trí việc làm", "Công việc", false),
    ("loai_nhan_su", "Loại nhân sự", "Công việc", false),
    ("chuc_danh_nghe_nghiep", "Chức danh nghề nghiệp / ngạch", "Công việc", false),
    ("hang", "Hạng chức danh nghề nghiệp (theo vị trí)", "Công việc", false),
    ("ma_ngach", "Mã ngạch / mã CDNN", "Công việc", false),
    ("bac", "Bậc lương", "Công việc", false),
    ("he_so", "Hệ số lương", "Công việc", false),
    ("ngay_huong_bac", "Ngày hưởng bậc hiện tại", "Công việc", false),
    ("phu_cap_chuc_vu", "Phụ cấp chức vụ (hệ số)", "Công việc", false),
    ("tnvk", "Phụ cấp thâm niên vượt khung (%)", "Công việc", false),
    ("trinh_do", "Trình độ chuyên môn", "Công việc", false),
    ("chuyen_nganh", "Chuyên ngành", "Công việc", false),
    ("ngay_tuyen_dung", "Ngày tuyển dụng", "Công việc", false),
    ("ngay_vao_lam", "Ngày vào làm", "Công việc", false),
    ("so_hop_dong", "Số hợp đồng hiện hành", "Hợp đồng", false),
    ("loai_hop_dong", "Loại hợp đồng hiện hành", "Hợp đồng", false),
    ("hd_tu_ngay", "Hợp đồng từ ngày", "Hợp đồng", false),
    ("hd_den_ngay", "Hợp đồng đến ngày", "Hợp đồng", false),
    ("so_quyet_dinh", "Số quyết định (nhập khi tạo hoặc lấy từ quyết định)", "Văn bản", false),
    ("ngay_ky", "Ngày ký", "Văn bản", false),
    ("ngay_hieu_luc", "Ngày hiệu lực", "Văn bản", false),
    ("den_ngay", "Đến ngày", "Văn bản", false),
    ("noi_dung", "Nội dung", "Văn bản", false),
    ("loai_quyet_dinh", "Loại quyết định", "Văn bản", false),
    ("phong_moi", "Phòng mới (theo quyết định)", "Văn bản", false),
    ("chuc_vu_moi", "Chức vụ mới", "Văn bản", false),
    ("vi_tri_moi", "Vị trí việc làm mới", "Văn bản", false),
    ("bac_moi", "Bậc lương mới", "Văn bản", false),
    ("he_so_moi", "Hệ số lương mới", "Văn bản", false),
    ("tnvk_moi", "% thâm niên vượt khung mới", "Văn bản", false),
    ("hinh_thuc", "Hình thức khen thưởng / kỷ luật", "Văn bản", false),
    ("ly_do", "Lý do / thành tích", "Văn bản", false),
    ("co_quan", "Tên cơ quan", "Chung", false),
    ("co_quan_cap_tren", "Cơ quan cấp trên", "Chung", false),
    ("dia_chi_co_quan", "Địa chỉ cơ quan", "Chung", false),
    ("dien_thoai_co_quan", "Điện thoại cơ quan", "Chung", false),
    ("giam_doc", "Họ tên Giám đốc", "Chung", false),
    ("ngay_hom_nay", "Ngày lập văn bản (dd/mm/yyyy)", "Chung", false),
    ("ngay", "Ngày (số)", "Chung", false),
    ("thang", "Tháng (số)", "Chung", false),
    ("nam", "Năm", "Chung", false),
];
const LOOPS: &[(&str, &str)] = &[
    ("nguoi_phu_thuoc", "Bảng người phụ thuộc: {{stt}}, {{ho_ten}}, {{quan_he}}, {{ngay_sinh}}, {{giam_tru}}"),
    ("qua_trinh", "Bảng quá trình công tác: {{stt}}, {{tu_ngay}}, {{den_ngay}}, {{don_vi}}, {{chuc_vu}}, {{so_quyet_dinh}}"),
    ("dien_bien_luong", "Bảng diễn biến lương: {{stt}}, {{ngay_huong}}, {{ngach}}, {{bac}}, {{he_so}}, {{so_quyet_dinh}}"),
];
const LOOP_KEYS: &[(&str, &[&str])] = &[
    ("nguoi_phu_thuoc", &["stt", "ho_ten", "quan_he", "ngay_sinh", "giam_tru"]),
    ("qua_trinh", &["stt", "tu_ngay", "den_ngay", "don_vi", "chuc_vu", "so_quyet_dinh"]),
    ("dien_bien_luong", &["stt", "ngay_huong", "ngach", "bac", "he_so", "so_quyet_dinh"]),
];
/// Nhãn loại quyết định (khớp `DECISION_KINDS` của `decisions.js`) — cho biến `loai_quyet_dinh`.
const DEC_LABELS: &[(&str, &str)] = &[
    ("tuyen_dung", "Tuyển dụng, tiếp nhận"),
    ("bo_nhiem", "Bổ nhiệm"),
    ("dieu_dong", "Điều động, luân chuyển"),
    ("nang_luong", "Nâng bậc lương thường xuyên"),
    ("nang_luong_truoc_han", "Nâng bậc lương trước thời hạn"),
    ("tnvk", "Phụ cấp thâm niên vượt khung"),
    ("khen_thuong", "Khen thưởng"),
    ("ky_luat", "Kỷ luật"),
    ("thoi_viec", "Thôi việc"),
    ("nghi_huu", "Nghỉ hưu"),
    ("tam_hoan", "Tạm hoãn, nghỉ không lương"),
    ("thai_san", "Nghỉ thai sản"),
];

fn kind_label(k: &str) -> String {
    TPL_KINDS.iter().find(|(c, _)| *c == k).map(|(_, l)| l.to_string()).unwrap_or_else(|| k.to_string())
}
fn tpl_kinds_obj() -> Value {
    Value::Object(TPL_KINDS.iter().map(|(k, l)| (k.to_string(), json!(l))).collect())
}
fn sensitive_var(k: &str) -> bool {
    VARS.iter().any(|(c, _, _, s)| *c == k && *s)
}
fn srv(m: &str) -> (StatusCode, String) {
    tracing::error!("hrm/tpl: {m}");
    (StatusCode::INTERNAL_SERVER_ERROR, "Lỗi xử lý tệp trên máy chủ".to_string())
}
fn file_response(mime: &str, name: &str, body: Vec<u8>) -> Response {
    (
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", urlencode(name))),
        ],
        body,
    )
        .into_response()
}
fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

// ── Định dạng số kiểu vi-VN (khớp Number().toLocaleString('vi-VN', {min:0, max:d})) ──────────────
fn group_thousands(int_part: &str) -> String {
    let bytes = int_part.as_bytes();
    let n = bytes.len();
    let mut out = String::new();
    for (i, b) in bytes.iter().enumerate() {
        if i > 0 && (n - i) % 3 == 0 {
            out.push('.');
        }
        out.push(*b as char);
    }
    out
}
/// Định dạng số: phân nhóm hàng nghìn `.`, phần thập phân `,`, tối đa `d` chữ số thập phân, bỏ số 0 thừa.
fn fmt_num(n: f64, d: usize) -> String {
    if !n.is_finite() {
        return String::new();
    }
    let neg = n < 0.0;
    let s = format!("{:.*}", d, n.abs());
    let (ip, fp) = match s.split_once('.') {
        Some((a, b)) => (a.to_string(), b.trim_end_matches('0').to_string()),
        None => (s, String::new()),
    };
    let grouped = group_thousands(&ip);
    let mut out = String::new();
    if neg && (grouped != "0" || !fp.is_empty()) {
        out.push('-');
    }
    out.push_str(&grouped);
    if !fp.is_empty() {
        out.push(',');
        out.push_str(&fp);
    }
    out
}
/// `fmtNum(v, d)` của Node: null/undefined/'' → ''; ngược lại định dạng số.
fn fmt_num_v(v: &Value, d: usize) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) if s.is_empty() => String::new(),
        Value::Number(n) => fmt_num(n.as_f64().unwrap_or(0.0), d),
        Value::String(s) => s.trim().parse::<f64>().map(|x| fmt_num(x, d)).unwrap_or_default(),
        _ => String::new(),
    }
}
/// `String(v)` kiểu JS cho số/chuỗi (số nguyên không `.0`).
fn js_scalar(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(n) => match n.as_i64() {
            Some(i) => i.to_string(),
            None => n.as_f64().map(|f| f.to_string()).unwrap_or_default(),
        },
        Value::Bool(b) => b.to_string(),
        o => o.to_string(),
    }
}

// ── slug tên tệp (khớp `slug` của templates.js) ──────────────────────────────────────────────────
fn slug(s: &str) -> String {
    let un = crate::docs::unaccent(s); // NFD-strip + đ→d + lowercase (khớp unaccent Node)
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"[^a-z0-9]+").unwrap());
    re.split(&un)
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut c = w.chars();
            match c.next() {
                Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join("_")
}

fn code_of(u: &Value) -> String {
    let c = vs(u, "employee_code");
    if !c.is_empty() {
        c
    } else {
        vs(u, "username")
    }
}
fn vs_m(m: &Map<String, Value>, k: &str) -> String {
    m.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

// ── Biến hợp lệ + dữ liệu điền mẫu ───────────────────────────────────────────────────────────────
impl HrmService {
    async fn valid_keys(&self) -> R<BTreeSet<String>> {
        let mut s: BTreeSet<String> = VARS.iter().map(|(k, _, _, _)| k.to_string()).collect();
        for f in self.custom_fields(true).await? {
            s.insert(format!("tt_{}", vi(&f, "id").unwrap_or(0)));
        }
        for (loop_k, keys) in LOOP_KEYS {
            s.insert(format!("#{loop_k}"));
            for k in *keys {
                s.insert((*k).to_string());
            }
        }
        Ok(s)
    }
    async fn unknown_vars(&self, placeholders: &[Value]) -> R<Vec<String>> {
        let ok = self.valid_keys().await?;
        Ok(placeholders.iter().filter_map(Value::as_str).filter(|k| !ok.contains(*k)).map(String::from).collect())
    }

    fn upload_dir() -> PathBuf {
        PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
    }
    /// Lưu tệp do máy chủ sinh vào một thực thể (người gọi tự kiểm quyền). Trả id `files`.
    pub(crate) async fn store_generated(&self, uid: i64, buf: &[u8], name: &str, mime: &str, entity: &str, entity_id: i64) -> R<i64> {
        Ok(self.store_buffer(Some(uid), buf, name, mime, Some(entity), Some(entity_id)).await?.0)
    }
    /// Tên + nội dung các tệp đang đính vào một thực thể (người gọi tự kiểm quyền); quá `max` byte thì từ chối.
    pub(crate) async fn entity_files(&self, entity: &str, id: i64, max: usize) -> R<Vec<(String, Vec<u8>)>> {
        let rows = self.rows("SELECT original_name, stored_path, size FROM files WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL ORDER BY id", &[json!(entity), json!(id)]).await?;
        if rows.iter().map(|f| vi(f, "size").unwrap_or(0).max(0) as usize).sum::<usize>() > max {
            return Err(conflict(&format!("Tệp đính kèm vượt {} MB, không gửi kèm thư được", max / 1024 / 1024)));
        }
        rows.iter()
            .map(|f| std::fs::read(Self::upload_dir().join(vs(f, "stored_path"))).map(|b| (vs(f, "original_name"), b)).map_err(|_| conflict("Tệp đính kèm đã bị mất trên máy chủ")))
            .collect()
    }
    /// Đọc dòng `files` + bytes trên đĩa theo id.
    async fn file_buf(&self, id: i64) -> R<(Value, Vec<u8>)> {
        let f = self.row("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await?.ok_or_else(|| not_found("Không tìm thấy tệp mẫu"))?;
        let p = Self::upload_dir().join(vs(&f, "stored_path"));
        let buf = std::fs::read(&p).map_err(|_| conflict("Tệp mẫu đã bị mất trên máy chủ"))?;
        Ok((f, buf))
    }
    /// Ghi bytes làm tệp mới (`uploads/YYYY/MM/<ms>-<hex>`) + đăng ký `files`. Trả (id, original_name, size).
    async fn store_buffer(&self, uid: Option<i64>, buf: &[u8], name: &str, mime: &str, entity: Option<&str>, entity_id: Option<i64>) -> R<(i64, String, usize)> {
        let t = now_str();
        let (y, m) = (t[..4].to_string(), t[5..7].to_string());
        let dir = Self::upload_dir().join(&y).join(&m);
        std::fs::create_dir_all(&dir).map_err(|e| srv(&format!("tạo thư mục lưu: {e}")))?;
        let fname = format!("{}-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0), rand_hex(8));
        std::fs::write(dir.join(&fname), buf).map_err(|e| srv(&format!("ghi tệp: {e}")))?;
        let rel = format!("{y}/{m}/{fname}");
        let sha = sha256_hex(buf);
        let oname: String = name.chars().take(255).collect();
        let res = sqlx::query("INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&oname).bind(&rel).bind(mime).bind(buf.len() as i64).bind(&sha).bind(uid).bind(entity).bind(entity_id).bind(&t)
            .execute(&self.db).await.map_err(db_err)?;
        Ok((res.last_insert_rowid(), oname, buf.len()))
    }

    async fn setting_str(&self, key: &str) -> String {
        match self.setting(key).await {
            Some(Value::String(s)) => s,
            Some(Value::Null) | None => String::new(),
            Some(o) => js_scalar(&o),
        }
    }
    /// Giám đốc: `settings['org.director_user_id']`, mặc định người có vai trò `director` đầu tiên.
    async fn director_id(&self) -> Option<i64> {
        if let Some(v) = self.setting("org.director_user_id").await {
            if let Some(n) = v.as_i64().filter(|n| *n != 0) {
                return Some(n);
            }
        }
        sqlx::query_scalar(
            "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1",
        )
        .fetch_optional(&self.db)
        .await
        .ok()
        .flatten()
    }

    /// Dữ liệu điền mẫu cho một nhân sự (khớp `buildData` của templates.js). Trả (data, user_row).
    async fn template_data(&self, uid: i64, with_sensitive: bool, dec: Option<&Value>, extra: &Value) -> R<(Value, Value)> {
        let u = self.user_row(uid).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự"))?;
        let p = self.profile_row(uid).await?;
        let jp = match vi(&p, "job_position_id") {
            Some(id) => self.job_position(id).await?,
            None => None,
        };
        let c = self.current_contract(uid).await?;
        let td = today_str();
        let d = |v: &Value, k: &str| fmt_d_vn(v.get(k).and_then(Value::as_str).unwrap_or(""));

        let gender = vs(&u, "gender");
        let ong_ba = if gender == "Nữ" { "Bà" } else if gender == "Nam" { "Ông" } else { "Ông/Bà" };
        let jp_name = jp.as_ref().map(|j| vs(j, "name"));
        let jp_code = jp.as_ref().map(|j| vs(j, "code")).unwrap_or_default();
        let rank_title = {
            let v = vs(&p, "rank_title");
            if !v.is_empty() { v } else { jp.as_ref().map(|j| vs(j, "rank_title")).unwrap_or_default() }
        };
        let rank_code = {
            let v = vs(&p, "rank_code");
            if !v.is_empty() { v } else { jp.as_ref().map(|j| vs(j, "rank_code")).unwrap_or_default() }
        };

        let mut data = Map::new();
        data.insert("ho_ten".into(), json!(vs(&u, "full_name")));
        data.insert("ho_ten_hoa".into(), json!(vs(&u, "full_name").to_uppercase()));
        data.insert("ma_nv".into(), json!(code_of(&u)));
        data.insert("ngay_sinh".into(), json!(d(&u, "birth_date")));
        data.insert("gioi_tinh".into(), json!(gender));
        data.insert("ong_ba".into(), json!(ong_ba));
        data.insert("noi_sinh".into(), json!(vs(&p, "birth_place")));
        data.insert("que_quan".into(), json!(vs(&p, "hometown")));
        data.insert("dan_toc".into(), json!(vs(&p, "ethnicity")));
        data.insert("ton_giao".into(), json!(vs(&p, "religion")));
        data.insert("dia_chi".into(), json!(vs(&p, "permanent_address")));
        data.insert("cho_o".into(), json!(vs(&p, "current_address")));
        data.insert("dien_thoai".into(), json!(vs(&u, "phone")));
        data.insert("email".into(), json!(vs(&u, "email")));
        data.insert("phong".into(), json!(vs(&u, "department_name")));
        data.insert("chuc_vu".into(), json!(vs(&u, "title")));
        data.insert("chuc_danh".into(), json!(vs(&u, "position_name")));
        data.insert("vi_tri".into(), json!(jp_name.clone().unwrap_or_else(|| vs(&p, "job_position"))));
        data.insert("ma_vi_tri".into(), json!(jp_code));
        data.insert("loai_nhan_su".into(), json!(label_of(STAFF_TYPES, &vs(&p, "staff_type"))));
        data.insert("chuc_danh_nghe_nghiep".into(), json!(rank_title));
        data.insert("hang".into(), json!(jp.as_ref().map(|j| vs(j, "rank_grade")).unwrap_or_default()));
        data.insert("ma_ngach".into(), json!(rank_code));
        data.insert("bac".into(), json!(vi(&p, "salary_step").map(|x| x.to_string()).unwrap_or_default()));
        data.insert("he_so".into(), json!(fmt_num_v(&p["salary_coef"], 2)));
        data.insert("ngay_huong_bac".into(), json!(d(&p, "step_date")));
        data.insert("phu_cap_chuc_vu".into(), json!(fmt_num_v(&p["position_allowance"], 2)));
        data.insert("tnvk".into(), json!(if vf(&p, "seniority_pct").unwrap_or(0.0) != 0.0 { fmt_num_v(&p["seniority_pct"], 0) } else { String::new() }));
        data.insert("trinh_do".into(), json!(vs(&p, "education_level")));
        data.insert("chuyen_nganh".into(), json!(vs(&p, "major")));
        data.insert("ngay_tuyen_dung".into(), json!(d(&p, "recruited_at")));
        data.insert("ngay_vao_lam".into(), json!(d(&u, "joined_at")));
        data.insert("so_hop_dong".into(), json!(c.as_ref().map(|c| vs(c, "contract_no")).unwrap_or_default()));
        data.insert("loai_hop_dong".into(), json!(c.as_ref().map(|c| vs(c, "contract_type")).unwrap_or_default()));
        data.insert("hd_tu_ngay".into(), json!(c.as_ref().map(|c| d(c, "start_date")).unwrap_or_default()));
        data.insert("hd_den_ngay".into(), json!(c.as_ref().map(|c| d(c, "end_date")).unwrap_or_default()));
        data.insert("co_quan".into(), json!(self.setting_str("org.name").await));
        data.insert("co_quan_cap_tren".into(), json!(self.setting_str("org.parent").await));
        data.insert("dia_chi_co_quan".into(), json!(self.setting_str("org.address").await));
        data.insert("dien_thoai_co_quan".into(), json!(self.setting_str("org.phone").await));
        let giam_doc = match self.director_id().await {
            Some(g) => self.row("SELECT full_name FROM users WHERE id = ?", &[json!(g)]).await?.map(|x| vs(&x, "full_name")).unwrap_or_default(),
            None => String::new(),
        };
        data.insert("giam_doc".into(), json!(giam_doc));
        data.insert("ngay_hom_nay".into(), json!(fmt_d_vn(&td)));
        data.insert("ngay".into(), json!(td.get(8..10).unwrap_or("")));
        data.insert("thang".into(), json!(td.get(5..7).unwrap_or("")));
        data.insert("nam".into(), json!(td.get(0..4).unwrap_or("")));
        for k in ["so_quyet_dinh", "ngay_ky", "ngay_hieu_luc", "den_ngay", "noi_dung", "loai_quyet_dinh", "phong_moi", "chuc_vu_moi", "vi_tri_moi", "bac_moi", "he_so_moi", "tnvk_moi", "hinh_thuc", "ly_do"] {
            data.insert(k.to_string(), json!(""));
        }
        for (k, _, _, s) in VARS {
            if *s {
                data.insert((*k).to_string(), json!(""));
            }
        }
        if with_sensitive {
            data.insert("cccd".into(), json!(vs(&p, "id_number")));
            data.insert("ngay_cap".into(), json!(d(&p, "id_issue_date")));
            data.insert("noi_cap".into(), json!(vs(&p, "id_issue_place")));
            data.insert("so_bhxh".into(), json!(vs(&p, "social_insurance_no")));
            data.insert("mst".into(), json!(vs(&p, "tax_code")));
            data.insert("so_tai_khoan".into(), json!(vs(&p, "bank_account")));
            data.insert("ngan_hang".into(), json!(vs(&p, "bank_name")));
        }
        // Bảng lặp
        let work = self.rows("SELECT * FROM hrm_work_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY from_date, id", &[json!(uid)]).await?;
        data.insert("qua_trinh".into(), json!(work.iter().map(|w| json!({
            "tu_ngay": d(w, "from_date"),
            "den_ngay": if vs(w, "to_date").is_empty() { "nay".to_string() } else { d(w, "to_date") },
            "don_vi": w["unit"].clone(), "chuc_vu": w["position"].clone(), "so_quyet_dinh": w["decision_no"].clone(),
        })).collect::<Vec<_>>()));
        let salary = self.rows("SELECT * FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY effective_date, id", &[json!(uid)]).await?;
        data.insert("dien_bien_luong".into(), json!(salary.iter().map(|s| json!({
            "ngay_huong": d(s, "effective_date"), "ngach": s["rank_title"].clone(),
            "bac": s["step"].clone(), "he_so": fmt_num_v(&s["coef"], 2), "so_quyet_dinh": s["decision_no"].clone(),
        })).collect::<Vec<_>>()));
        // Thông tin gia đình là dữ liệu nhạy cảm: chỉ nạp khi người tạo văn bản có ĐÚNG quyền hrm.manage (như 7 biến nhạy cảm ở trên).
        let deps = if with_sensitive {
            self.rows("SELECT * FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL ORDER BY dob, id", &[json!(uid)]).await?
        } else {
            vec![]
        };
        data.insert("nguoi_phu_thuoc".into(), json!(deps.iter().map(|x| json!({
            "ho_ten": x["full_name"].clone(), "quan_he": x["relation"].clone(), "ngay_sinh": d(x, "dob"),
            "giam_tru": if vi(x, "is_tax_dependent").unwrap_or(0) != 0 { "Có" } else { "Không" },
        })).collect::<Vec<_>>()));

        // Trường tùy chỉnh: {{tt_<id>}}
        for f in self.custom_values(uid, with_sensitive).await? {
            let fid = vi(&f, "id").unwrap_or(0);
            let v = &f["value"];
            let s = if let Some(arr) = v.as_array() {
                arr.iter().map(js_scalar).collect::<Vec<_>>().join(", ")
            } else {
                match vs(&f, "field_type").as_str() {
                    "bool" => match v.as_i64() { Some(1) => "Có", Some(0) => "Không", _ => "" }.to_string(),
                    "date" => fmt_d_vn(v.as_str().unwrap_or("")),
                    _ => js_scalar(v),
                }
            };
            data.insert(format!("tt_{fid}"), json!(s));
        }

        // Quyết định (nếu sinh từ quyết định)
        if let Some(dec) = dec {
            let ch = parse_json(dec["changes"].as_str(), json!({}));
            data.insert("so_quyet_dinh".into(), json!(vs(dec, "decision_no")));
            data.insert("ngay_ky".into(), json!(d(dec, "signed_date")));
            data.insert("ngay_hieu_luc".into(), json!(d(dec, "effective_date")));
            data.insert("den_ngay".into(), json!(d(dec, "end_date")));
            data.insert("noi_dung".into(), json!(vs(dec, "content")));
            data.insert("loai_quyet_dinh".into(), json!(DEC_LABELS.iter().find(|(c, _)| *c == vs(dec, "kind")).map(|(_, l)| l.to_string()).unwrap_or_default()));
            let phong_moi = match ch.get("department_id").and_then(Value::as_i64) {
                Some(id) => self.row("SELECT name FROM departments WHERE id = ?", &[json!(id)]).await?.map(|x| vs(&x, "name")).unwrap_or_default(),
                None => String::new(),
            };
            data.insert("phong_moi".into(), json!(phong_moi));
            let chuc_vu_moi = if let Some(t) = ch.get("title").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                t.to_string()
            } else {
                match ch.get("position_id").and_then(Value::as_i64) {
                    Some(id) => self.row("SELECT name FROM positions WHERE id = ?", &[json!(id)]).await?.map(|x| vs(&x, "name")).unwrap_or_default(),
                    None => String::new(),
                }
            };
            data.insert("chuc_vu_moi".into(), json!(chuc_vu_moi));
            let vi_tri_moi = match ch.get("job_position_id").and_then(Value::as_i64) {
                Some(id) => self.job_position(id).await?.map(|x| vs(&x, "name")).unwrap_or_default(),
                None => String::new(),
            };
            data.insert("vi_tri_moi".into(), json!(vi_tri_moi));
            data.insert("bac_moi".into(), json!(ch.get("salary_step").map(js_scalar).unwrap_or_default()));
            data.insert("he_so_moi".into(), json!(fmt_num_v(ch.get("salary_coef").unwrap_or(&Value::Null), 2)));
            data.insert("tnvk_moi".into(), json!(if ch.get("seniority_pct").is_some() { fmt_num_v(&ch["seniority_pct"], 0) } else { String::new() }));
            data.insert("hinh_thuc".into(), json!(ch.get("reward_form").map(js_scalar).unwrap_or_default()));
            data.insert("ly_do".into(), json!(ch.get("reward_reason").map(js_scalar).unwrap_or_default()));
        }

        // Biến nhập tay (extra)
        if let Some(m) = extra.as_object() {
            static KEY_RE: OnceLock<Regex> = OnceLock::new();
            static DATE_RE: OnceLock<Regex> = OnceLock::new();
            let kre = KEY_RE.get_or_init(|| Regex::new(r"^[a-z_][a-z0-9_]{0,40}$").unwrap());
            let dre = DATE_RE.get_or_init(|| Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap());
            for (k, v) in m {
                if !kre.is_match(k) || sensitive_var(k) || data.get(k).map_or(false, Value::is_array) {
                    continue;
                }
                if v.is_null() || v.as_str() == Some("") {
                    continue;
                }
                let sv = js_scalar(v);
                let out = if dre.is_match(&sv) { fmt_d_vn(&sv) } else { sv.chars().take(2000).collect::<String>() };
                data.insert(k.clone(), json!(out));
            }
        }
        Ok((Value::Object(data), u))
    }
}

/// Kiểm tệp mẫu là .docx hợp lệ (zip + có `word/document.xml`) → danh sách placeholder.
fn check_docx(buf: &[u8]) -> R<Vec<String>> {
    let mut ar = zip::ZipArchive::new(Cursor::new(buf)).map_err(|_| bad("Tệp không phải tài liệu Word (.docx) hợp lệ"))?;
    if ar.by_name("word/document.xml").is_err() {
        return Err(bad("Tệp không phải tài liệu Word (.docx) hợp lệ"));
    }
    crate::docx_template::list_placeholders(buf).map_err(|_| bad("Tệp không phải tài liệu Word (.docx) hợp lệ"))
}
fn create_zip(files: &[(String, Vec<u8>)]) -> R<Vec<u8>> {
    let mut zw = zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
    let opts: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in files {
        zw.start_file(name, opts).map_err(|e| srv(&format!("zip: {e}")))?;
        zw.write_all(data).map_err(|e| srv(&format!("zip: {e}")))?;
    }
    Ok(zw.finish().map_err(|e| srv(&format!("zip: {e}")))?.into_inner())
}

/// Trình bày một mẫu văn bản (khớp `present` của Node).
async fn present(svc: &HrmService, t: &Value) -> R<Value> {
    let ph = parse_json(t["placeholders"].as_str(), json!([]));
    let ph_arr = ph.as_array().cloned().unwrap_or_default();
    let unknown = svc.unknown_vars(&ph_arr).await?;
    let file = match vi(t, "file_id") {
        Some(fid) => svc.row("SELECT id, original_name, size FROM files WHERE id = ? AND deleted_at IS NULL", &[json!(fid)]).await?,
        None => None,
    };
    let mut o = t.as_object().cloned().unwrap_or_default();
    o.insert("placeholders".into(), ph);
    o.insert("unknown".into(), json!(unknown));
    o.insert("kind_label".into(), json!(kind_label(&vs(t, "kind"))));
    o.insert("file".into(), file.unwrap_or(Value::Null));
    Ok(Value::Object(o))
}
async fn get_tpl(svc: &HrmService, id: i64) -> R<Option<Value>> {
    svc.row("SELECT * FROM hrm_doc_templates WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
}

// ── Handlers: biến ───────────────────────────────────────────────────────────────────────────────
pub(super) async fn tpl_variables(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let mut vars: Vec<Value> = VARS.iter().map(|(k, l, g, s)| json!({ "key": k, "label": l, "group": g, "sensitive": s })).collect();
    for f in e(svc.custom_fields(false).await)? {
        vars.push(json!({ "key": format!("tt_{}", vi(&f, "id").unwrap_or(0)), "label": vs(&f, "label"), "group": "Trường tùy chỉnh", "sensitive": vi(&f, "sensitive").unwrap_or(0) != 0 }));
    }
    ok(json!({
        "vars": vars,
        "loops": LOOPS.iter().map(|(k, l)| json!({ "key": k, "label": l })).collect::<Vec<_>>(),
        "kinds": tpl_kinds_obj(),
        "syntax": "Gõ {{ten_bien}} vào mẫu Word. Bảng lặp: đặt {{#nguoi_phu_thuoc}} ở ô đầu và {{/nguoi_phu_thuoc}} ở ô cuối của MỘT dòng bảng.",
    }))
}

// ── Handlers: CRUD mẫu ─────────────────────────────────────────────────────────────────────────
pub(super) async fn tpl_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need_manage(&u)?;
    let all = q.get("all").map(String::as_str) == Some("1");
    let rows = e(svc.rows(&format!("SELECT * FROM hrm_doc_templates WHERE deleted_at IS NULL {} ORDER BY kind, name", if all { "" } else { "AND active = 1" }), &[]).await)?;
    let mut out = vec![];
    for t in &rows {
        out.push(e(present(&svc, t).await)?);
    }
    ok(json!(out))
}
pub(super) async fn tpl_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let t = e(get_tpl(&svc, rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu văn bản")))?;
    ok(e(present(&svc, &t).await)?)
}

/// Kiểm trường mẫu (khớp SCHEMA templates.js). `partial` = sửa.
fn validate_tpl(body: &Value, partial: bool, file_required: bool) -> Result<Map<String, Value>, Response> {
    let mut out = Map::new();
    let b = body.as_object().cloned().unwrap_or_default();
    // name
    match b.get("name") {
        Some(v) if !v.is_null() && v.as_str() != Some("") => {
            let s = js_scalar(v).trim().to_string();
            if s.is_empty() {
                return Err(into_resp(bad("Tên mẫu là bắt buộc")));
            }
            if s.chars().count() > 200 {
                return Err(into_resp(bad("Tên mẫu tối đa 200 ký tự")));
            }
            out.insert("name".into(), json!(s));
        }
        Some(_) => return Err(into_resp(bad("Tên mẫu là bắt buộc"))),
        None if !partial => return Err(into_resp(bad("Tên mẫu là bắt buộc"))),
        None => {}
    }
    // kind
    match b.get("kind") {
        Some(v) if !v.is_null() && v.as_str() != Some("") => {
            let k = v.as_str().unwrap_or("");
            if !TPL_KIND_KEYS.contains(&k) {
                return Err(into_resp(bad("Loại văn bản không hợp lệ")));
            }
            out.insert("kind".into(), json!(k));
        }
        Some(_) => return Err(into_resp(bad("Loại văn bản là bắt buộc"))),
        None if !partial => return Err(into_resp(bad("Loại văn bản là bắt buộc"))),
        None => {}
    }
    // description
    if let Some(v) = b.get("description") {
        if v.is_null() || v.as_str() == Some("") {
            out.insert("description".into(), Value::Null);
        } else {
            let s = js_scalar(v).trim().to_string();
            if s.chars().count() > 2000 {
                return Err(into_resp(bad("Mô tả tối đa 2000 ký tự")));
            }
            out.insert("description".into(), json!(s));
        }
    }
    // file_id
    match b.get("file_id") {
        Some(v) if !v.is_null() && v.as_str() != Some("") => {
            let n = v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).ok_or_else(|| into_resp(bad("Tệp mẫu .docx phải là số nguyên")))?;
            if n < 1 {
                return Err(into_resp(bad("Tệp mẫu .docx tối thiểu 1")));
            }
            out.insert("file_id".into(), json!(n));
        }
        Some(_) => {
            if file_required {
                return Err(into_resp(bad("Tệp mẫu .docx là bắt buộc")));
            }
            out.insert("file_id".into(), Value::Null);
        }
        None if file_required => return Err(into_resp(bad("Tệp mẫu .docx là bắt buộc"))),
        None => {}
    }
    // active
    if let Some(v) = b.get("active") {
        let truthy = matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on"));
        out.insert("active".into(), json!(if truthy { 1 } else { 0 }));
    }
    Ok(out)
}

pub(super) async fn tpl_create(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let d = validate_tpl(&body, false, true)?;
    let fid = d["file_id"].as_i64().unwrap_or(0);
    let (f, buf) = e(svc.file_buf(fid).await)?;
    if vi(&f, "uploaded_by") != Some(me.id) || f.get("entity").map_or(false, |x| !x.is_null()) {
        return Err(into_resp(bad("Tệp mẫu không hợp lệ (hãy tải tệp lên lại)")));
    }
    let ph = e(check_docx(&buf))?;
    let t = now_str();
    let active = d.get("active").and_then(Value::as_i64).map(|x| if x == 0 { 0 } else { 1 }).unwrap_or(1);
    let id = sqlx::query(
        "INSERT INTO hrm_doc_templates (name, kind, description, file_id, placeholders, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(vs_m(&d, "name")).bind(vs_m(&d, "kind")).bind(d.get("description").and_then(Value::as_str))
    .bind(f["id"].as_i64()).bind(serde_json::to_string(&ph).unwrap_or_default()).bind(active).bind(me.id).bind(&t).bind(&t)
    .execute(&svc.db).await.map_err(|x| into_resp(db_err(x)))?
    .last_insert_rowid();
    e(svc.attach_own(me.id, &[fid], "hrm_template", id).await)?;
    svc.audit(Some(me.id), "hrm.template.create", "hrm_template", Some(id), &format!("Thêm mẫu văn bản: {}", vs_m(&d, "name")), None).await;
    let unknown = e(svc.unknown_vars(&ph.iter().map(|s| json!(s)).collect::<Vec<_>>()).await)?;
    ok(json!({ "id": id, "placeholders": ph, "unknown": unknown }))
}

pub(super) async fn tpl_update(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let rid = id_param(&rid)?;
    let t = e(get_tpl(&svc, rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu văn bản")))?;
    let d = validate_tpl(&body, true, false)?;
    let now = now_str();
    let mut sets: Vec<String> = vec![];
    let mut binds: Vec<Value> = vec![];
    for k in ["name", "kind", "description", "active"] {
        if let Some(v) = d.get(k) {
            sets.push(format!("{k} = ?"));
            binds.push(v.clone());
        }
    }
    let new_fid = d.get("file_id").and_then(Value::as_i64);
    if let Some(fid) = new_fid.filter(|n| Some(*n) != vi(&t, "file_id")) {
        let (f, buf) = e(svc.file_buf(fid).await)?;
        if vi(&f, "uploaded_by") != Some(me.id) || f.get("entity").map_or(false, |x| !x.is_null()) {
            return Err(into_resp(bad("Tệp mẫu không hợp lệ (hãy tải tệp lên lại)")));
        }
        let ph = e(check_docx(&buf))?;
        sets.push("placeholders = ?".into());
        binds.push(json!(serde_json::to_string(&ph).unwrap_or_default()));
        sets.push("file_id = ?".into());
        binds.push(json!(fid));
        if let Some(old) = vi(&t, "file_id") {
            e(svc.exec("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ? AND entity = 'hrm_template'", &[json!(now), json!(me.id), json!(old)]).await)?;
        }
        e(svc.attach_own(me.id, &[fid], "hrm_template", rid).await)?;
    }
    sets.push("updated_at = ?".into());
    binds.push(json!(now));
    binds.push(json!(rid));
    e(svc.exec(&format!("UPDATE hrm_doc_templates SET {} WHERE id = ?", sets.join(", ")), &binds).await)?;
    let name = d.get("name").and_then(Value::as_str).map(String::from).unwrap_or_else(|| vs(&t, "name"));
    svc.audit(Some(me.id), "hrm.template.update", "hrm_template", Some(rid), &format!("Sửa mẫu văn bản: {name}"), None).await;
    ok(json!({ "ok": true }))
}

pub(super) async fn tpl_delete(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let rid = id_param(&rid)?;
    let t = e(get_tpl(&svc, rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu văn bản")))?;
    let now = now_str();
    e(svc.exec("UPDATE hrm_doc_templates SET deleted_at = ?, updated_at = ? WHERE id = ?", &[json!(now), json!(now), json!(rid)]).await)?;
    svc.audit(Some(me.id), "hrm.template.delete", "hrm_template", Some(rid), &format!("Xóa mẫu văn bản: {}", vs(&t, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── Handler: sinh văn bản ─────────────────────────────────────────────────────────────────────
pub(super) async fn tpl_generate(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let rid = id_param(&rid)?;
    let t = e(get_tpl(&svc, rid).await)?.filter(|t| vi(t, "active").unwrap_or(0) != 0).ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu văn bản đang dùng")))?;
    let mut ids: Vec<i64> = body.get("user_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_i64().or_else(|| v.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64))).collect()).unwrap_or_default();
    let mut dec: Option<Value> = None;
    if let Some(did) = body.get("decision_id").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).filter(|n| *n >= 1) {
        let d = e(svc.row("SELECT * FROM hrm_decisions WHERE id = ? AND deleted_at IS NULL", &[json!(did)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quyết định")))?;
        ids = vec![vi(&d, "user_id").unwrap_or(0)];
        dec = Some(d);
    }
    let mut seen_id = BTreeSet::new();
    ids.retain(|x| seen_id.insert(*x));
    if ids.is_empty() {
        return Err(into_resp(bad("Chưa chọn nhân sự")));
    }
    if ids.len() > 200 {
        return Err(into_resp(bad("Tối đa 200 người mỗi lần")));
    }
    let marks = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let binds: Vec<Value> = ids.iter().map(|i| json!(i)).collect();
    let valid = e(svc.rows(&format!("SELECT id FROM users WHERE deleted_at IS NULL AND id IN ({marks})"), &binds).await)?;
    if valid.len() != ids.len() {
        return Err(into_resp(bad("Có nhân sự không tồn tại")));
    }
    let (_, tpl_buf) = e(svc.file_buf(vi(&t, "file_id").unwrap_or(0)).await)?;
    let with_sensitive = HrmService::has_sensitive(&me);
    let extra = body.get("extra").cloned().filter(Value::is_object).unwrap_or_else(|| json!({}));
    let tpl_name = vs(&t, "name");
    let mut outs: Vec<(i64, String, Vec<u8>)> = vec![];
    let mut used: BTreeSet<String> = BTreeSet::new();
    for uid in &ids {
        let (data, user) = e(svc.template_data(*uid, with_sensitive, dec.as_ref(), &extra).await)?;
        let doc = crate::docx_template::render_docx(&tpl_buf, &data).map_err(|err| into_resp(bad(format!("Không tạo được văn bản từ mẫu: {err}"))))?;
        let code = slug(&code_of(&user));
        let c = if code.is_empty() { uid.to_string() } else { code };
        let base = format!("{}_{}_{}.docx", c, slug(&vs(&user, "full_name")), slug(&tpl_name));
        let mut name = base.clone();
        let mut n = 2;
        while used.contains(&name) {
            name = base.replacen(".docx", &format!("_{n}.docx"), 1);
            n += 1;
        }
        used.insert(name.clone());
        outs.push((*uid, name, doc));
    }
    let save = body.get("save").map(|v| matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on"))).unwrap_or(false);
    let mut saved = 0i64;
    if save {
        for (uid, name, buf) in &outs {
            e(svc.store_buffer(Some(me.id), buf, name, DOCX_MIME, Some("hrm_profile"), Some(*uid)).await)?;
            saved += 1;
        }
    }
    let result = if outs.len() == 1 {
        let (_, name, buf) = &outs[0];
        let (fid, oname, _) = e(svc.store_buffer(Some(me.id), buf, name, DOCX_MIME, None, None).await)?;
        json!({ "file_id": fid, "name": oname, "count": 1 })
    } else {
        let zfiles: Vec<(String, Vec<u8>)> = outs.iter().map(|(_, n, b)| (n.clone(), b.clone())).collect();
        let zip = e(create_zip(&zfiles))?;
        let zname = format!("{}_{}_{}_nguoi.zip", slug(&tpl_name), today_str(), outs.len());
        let (fid, _, _) = e(svc.store_buffer(Some(me.id), &zip, &zname, "application/zip", None, None).await)?;
        json!({ "file_id": fid, "name": zname, "count": outs.len() })
    };
    svc.audit(Some(me.id), "hrm.template.generate", "hrm_template", Some(rid), &format!("Tạo văn bản từ mẫu “{}” cho {} người{}{}", tpl_name, outs.len(), if saved > 0 { ", lưu vào hồ sơ" } else { "" }, dec.as_ref().map(|d| format!(" (quyết định #{})", vi(d, "id").unwrap_or(0))).unwrap_or_default()), Some(json!({ "user_ids": ids }))).await;
    let mut r = result.as_object().cloned().unwrap_or_default();
    r.insert("saved".into(), json!(saved));
    ok(Value::Object(r))
}

// ── Nhập hồ sơ từ Excel ───────────────────────────────────────────────────────────────────────
const ID_HEADS: &[&str] = &["ma nhan su", "ma nv", "ma nhan vien", "ten dang nhap", "username", "employee code"];
fn norm_head(s: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"[^a-z0-9]+").unwrap());
    re.replace_all(crate::docs::unaccent(s).trim(), " ").trim().to_string()
}
/// Chuyển ô ngày: số serial Excel → YYYY-MM-DD; dd/mm/yyyy → YYYY-MM-DD; còn lại giữ nguyên (trim).
fn cell_date(v: &str) -> String {
    let t = v.trim();
    static SERIAL: OnceLock<Regex> = OnceLock::new();
    static DMY: OnceLock<Regex> = OnceLock::new();
    let serial = SERIAL.get_or_init(|| Regex::new(r"^\d{4,6}(\.\d+)?$").unwrap());
    if serial.is_match(t) {
        if let Ok(n) = t.parse::<f64>() {
            return excel_serial_to_ymd(n);
        }
    }
    let dmy = DMY.get_or_init(|| Regex::new(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$").unwrap());
    if let Some(c) = dmy.captures(t) {
        return format!("{}-{:0>2}-{:0>2}", &c[3], &c[2], &c[1]);
    }
    t.to_string()
}
/// Số serial Excel (gốc 1899-12-30) → YYYY-MM-DD. Khớp `excelSerialToYmd` của Node.
fn excel_serial_to_ymd(n: f64) -> String {
    let days = n.trunc() as i64;
    let base = time::Date::from_calendar_date(1899, time::Month::December, 30).unwrap();
    match base.checked_add(time::Duration::days(days)) {
        Some(d) => ymd(d),
        None => n.to_string(),
    }
}

pub(super) async fn import_template(Extension(svc): Svc, AuthUser(u): AuthUser) -> Response {
    match import_template_inner(svc, u).await {
        Ok(r) | Err(r) => r,
    }
}
async fn import_template_inner(svc: HrmService, u: User) -> Out {
    if !HrmService::has_sensitive(&u) {
        return Err(into_resp(forbidden("Thao tác có dữ liệu nhạy cảm: chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự thực hiện")));
    }
    let mut headers: Vec<String> = vec!["Mã nhân sự".into()];
    for uf in USER_FIELDS {
        headers.push(uf.label.to_string());
    }
    for f in FIELDS {
        if f.key != "job_position_id" && f.key != "leave_reason_id" {
            headers.push(f.label.to_string());
        }
    }
    headers.push("Mã vị trí việc làm".into());
    for f in e(svc.custom_fields(false).await)? {
        headers.push(vs(&f, "label"));
    }
    let hdr: Vec<&str> = headers.iter().map(String::as_str).collect();
    let buf = crate::docgen::xlsx_bytes("Hồ sơ nhân sự", &hdr, &[]).map_err(|err| into_resp(bad(format!("Không tạo được tệp mẫu: {err}"))))?;
    Ok(file_response(XLSX_MIME, "mau-nhap-ho-so-nhan-su.xlsx", buf))
}

pub(super) async fn import_run(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !HrmService::has_sensitive(&me) {
        return Err(into_resp(forbidden("Thao tác có dữ liệu nhạy cảm: chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự thực hiện")));
    }
    let fid = body.get("file_id").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).filter(|n| *n >= 1).ok_or_else(|| into_resp(bad("Tệp Excel là bắt buộc")))?;
    let dry_run = body.get("dry_run").map(|v| matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on"))).unwrap_or(false);
    let f = e(svc.row("SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND deleted_at IS NULL", &[json!(fid), json!(me.id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tệp đã tải lên")))?;
    let p = HrmService::upload_dir().join(vs(&f, "stored_path"));
    let bytes = std::fs::read(&p).map_err(|_| into_resp(conflict("Tệp đã bị mất trên máy chủ")))?;
    let rows = crate::docgen::read_xlsx(&bytes).map_err(|_| into_resp(bad("Tệp không phải Excel .xlsx hợp lệ")))?;
    if rows.len() < 2 {
        return Err(into_resp(bad("Tệp cần có dòng tiêu đề và ít nhất một dòng dữ liệu")));
    }
    if rows.len() > 2001 {
        return Err(into_resp(bad("Tối đa 2.000 dòng mỗi lần nhập")));
    }
    #[derive(Clone)]
    enum Dest {
        Key(&'static str),
        JpCode,
        Custom(i64),
    }
    let mut cmap: HashMap<String, Dest> = HashMap::new();
    for f0 in FIELDS {
        cmap.insert(norm_head(f0.label), Dest::Key(f0.key));
        cmap.insert(norm_head(f0.key), Dest::Key(f0.key));
    }
    for uf in USER_FIELDS {
        cmap.insert(norm_head(uf.label), Dest::Key(uf.key));
        cmap.insert(norm_head(uf.key), Dest::Key(uf.key));
    }
    cmap.insert(norm_head("Mã vị trí việc làm"), Dest::JpCode);
    for f0 in e(svc.custom_fields(false).await)? {
        cmap.insert(norm_head(&vs(&f0, "label")), Dest::Custom(vi(&f0, "id").unwrap_or(0)));
    }
    let head: Vec<String> = rows[0].iter().map(|h| norm_head(h)).collect();
    let Some(id_col) = head.iter().position(|h| ID_HEADS.contains(&h.as_str())) else {
        return Err(into_resp(bad("Thiếu cột “Mã nhân sự” (mã nhân viên hoặc tên đăng nhập)")));
    };
    let col_dest: Vec<Option<Dest>> = head.iter().enumerate().map(|(i, h)| if i == id_col { None } else { cmap.get(h).cloned() }).collect();
    let unknown_cols: Vec<String> = rows[0].iter().enumerate().filter(|(i, h)| *i != id_col && !h.trim().is_empty() && col_dest.get(*i).map_or(true, Option::is_none)).map(|(_, h)| h.clone()).collect();

    let users = e(svc.rows("SELECT id, username, employee_code, full_name FROM users WHERE deleted_at IS NULL", &[]).await)?;
    let mut by_code: HashMap<String, Value> = HashMap::new();
    for u in &users {
        by_code.insert(vs(u, "username").to_uppercase(), u.clone());
        let ec = vs(u, "employee_code");
        if !ec.is_empty() {
            by_code.insert(ec.to_uppercase(), u.clone());
        }
    }
    let mut seen_id: HashMap<String, i64> = HashMap::new();
    let mut seen_bh: HashMap<String, i64> = HashMap::new();
    let mut out: Vec<Value> = vec![];
    let mut bodies: Vec<Option<Value>> = vec![];
    for (i, row) in rows.iter().enumerate().skip(1) {
        if !row.iter().any(|c| !c.trim().is_empty()) {
            continue;
        }
        let code = row.get(id_col).map(|s| s.trim().to_string()).unwrap_or_default();
        let Some(u) = by_code.get(&code.to_uppercase()).cloned() else {
            out.push(json!({ "row": i + 1, "code": code, "user_id": Value::Null, "full_name": Value::Null, "errors": [format!("Không tìm thấy nhân sự mã {}", if code.is_empty() { "(trống)".to_string() } else { code.clone() })], "fields": 0 }));
            bodies.push(None);
            continue;
        };
        let uid = vi(&u, "id").unwrap_or(0);
        let mut b = Map::new();
        let mut custom = Map::new();
        let mut errors: Vec<String> = vec![];
        for (j, dest) in col_dest.iter().enumerate() {
            let Some(dest) = dest else { continue };
            let raw = row.get(j).map(String::as_str).unwrap_or("");
            if raw.trim().is_empty() {
                continue;
            }
            match dest {
                Dest::Custom(id) => {
                    custom.insert(id.to_string(), json!(raw.trim()));
                }
                Dest::JpCode => match e(svc.row("SELECT id FROM hrm_job_positions WHERE upper(code) = upper(?) AND deleted_at IS NULL", &[json!(raw.trim())]).await)? {
                    Some(jp) => {
                        b.insert("job_position_id".into(), jp["id"].clone());
                    }
                    None => errors.push(format!("Mã vị trí việc làm {raw} không có trong danh mục")),
                },
                Dest::Key(key) => {
                    let ty = fld(key).map(|f| f.ty).or_else(|| ufld(key).map(|f| f.ty));
                    let mut v = raw.trim().to_string();
                    if matches!(ty, Some(Ty::Date)) {
                        v = cell_date(raw);
                    } else if *key == "staff_type" {
                        v = ST_KEYS.iter().find(|k| **k == v || label_of(STAFF_TYPES, k) == v).map(|k| k.to_string()).unwrap_or(v);
                    } else if *key == "work_status" {
                        v = WS_KEYS.iter().find(|k| **k == v || label_of(WORK_STATUS, k) == v).map(|k| k.to_string()).unwrap_or(v);
                    } else if *key == "grade_group" {
                        v = GG_KEYS.iter().find(|k| **k == v).map(|k| k.to_string()).unwrap_or(v);
                    }
                    if matches!(*key, "id_number" | "social_insurance_no" | "tax_code" | "bank_account") {
                        v = v.split_whitespace().collect();
                    }
                    b.insert((*key).to_string(), json!(v));
                }
            }
        }
        if !custom.is_empty() {
            b.insert("custom".into(), Value::Object(custom.clone()));
        }
        let fields = b.len() + custom.len() - if b.contains_key("custom") { 1 } else { 0 };
        for (k, label) in [("id_number", "Số CCCD"), ("social_insurance_no", "Mã số BHXH")] {
            let Some(val) = b.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()) else { continue };
            let n = norm_no(val);
            let seen = if k == "id_number" { &mut seen_id } else { &mut seen_bh };
            if seen.get(&n).map_or(false, |prev| *prev != uid) {
                errors.push(format!("{label} trùng với dòng khác trong tệp"));
            }
            seen.insert(n, uid);
        }
        let dup_map: Map<String, Value> = ["id_number", "social_insurance_no"].iter().filter_map(|k| b.get(*k).map(|v| (k.to_string(), v.clone()))).collect();
        for (label, _uid2, name, left) in e(svc.find_duplicates(uid, &dup_map).await)? {
            errors.push(format!("{label} đã có trong hồ sơ của {name}{}", if left { " (đã nghỉ việc hoặc tài khoản đã khóa)" } else { "" }));
        }
        if errors.is_empty() {
            let mut pb = b.clone();
            pb.remove("id_number");
            pb.remove("social_insurance_no");
            if let Err((_, msg)) = svc.precheck_profile(uid, &Value::Object(pb)).await {
                errors.push(msg);
            }
        }
        out.push(json!({ "row": i + 1, "code": code, "user_id": uid, "full_name": vs(&u, "full_name"), "errors": errors, "fields": fields }));
        bodies.push(Some(Value::Object(b)));
    }
    let mut applied = 0i64;
    if !dry_run {
        for (k, item) in out.iter_mut().enumerate() {
            let errs = item["errors"].as_array().map(|a| a.len()).unwrap_or(0);
            if errs != 0 || vi(item, "fields").unwrap_or(0) == 0 {
                continue;
            }
            let Some(Some(b)) = bodies.get(k) else { continue };
            let uid = vi(item, "user_id").unwrap_or(0);
            match svc.apply_profile(Some(me.id), uid, b, true, false).await {
                Ok(_) => {
                    applied += 1;
                    item["applied"] = json!(true);
                }
                Err((_, msg)) => {
                    if let Some(arr) = item["errors"].as_array_mut() {
                        arr.push(json!(msg));
                    }
                }
            }
        }
        svc.audit(Some(me.id), "hrm.import", "user", None, &format!("Nhập hồ sơ nhân sự từ Excel: {applied}/{} dòng", out.len()), None).await;
    }
    let valid = out.iter().filter(|x| x["errors"].as_array().map(|a| a.is_empty()).unwrap_or(false) && vi(x, "fields").unwrap_or(0) > 0).count();
    ok(json!({ "rows": out, "total": out.len(), "valid": valid, "applied": applied, "unknown_columns": unknown_cols }))
}
