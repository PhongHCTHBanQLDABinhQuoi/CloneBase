//! Tuyến mở rộng (trước đây chuyển Node): cấu hình `meta`, xem trước luồng, nạp mẫu Base, mẫu in Word,
//! xuất Excel theo nhóm, đọc/tra bảng, trình ký điện tử, tạo công việc từ đề xuất.

use super::docx;
use super::fields::{self, DataOpts};
use super::flow::{self, STATUS, WRITE_LOCK};
use super::http_req::load;
use super::util::*;
use super::{PERM_INVALIDATE, PERM_TYPES, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Out = R<axum::response::Response>;
type Qm = HashMap<String, String>;

const APPROVER_STATUS: [(&str, &str); 8] = [("pending", "Chờ duyệt"), ("queued", "Chờ đến lượt"), ("approved", "Đồng ý"), ("rejected", "Từ chối"),
    ("returned", "Trả lại"), ("forwarded", "Đã chuyển tiếp"), ("transferred", "Đã giao bước cho người khác"), ("skipped", "Không cần duyệt")];
const COUNTER_DEFAULT: &str = "{counter}/{day}-{month}-{year}";
const OLD_SAMPLE_NAMES: [&str; 7] = ["Đề xuất chung", "Đề xuất mua sắm", "Đề nghị thanh toán / tạm ứng", "Đăng ký sử dụng xe công",
    "Đề nghị cấp văn phòng phẩm, thiết bị", "Xin ý kiến lãnh đạo", "Đề nghị sửa chữa tài sản, trang thiết bị"];
const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn pairs(list: &[(&str, &str)]) -> Value {
    Value::Object(list.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
/// Tên tệp: bỏ dấu, ký tự lạ → '-'.
fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in unaccent(s).chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out
}
fn attachment(mime: &str, name: &str, bytes: Vec<u8>) -> axum::response::Response {
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    (
        [(header::CONTENT_TYPE, mime.to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}")), (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string())],
        bytes,
    )
        .into_response()
}
async fn org(db: &sqlx::SqlitePool, key: &str, def: &str) -> String {
    setting(db, key).await.and_then(|v| v.as_str().map(String::from)).filter(|s| !s.is_empty()).unwrap_or_else(|| def.into())
}
async fn org_names(db: &sqlx::SqlitePool) -> (String, String) {
    (org(db, "org.parent", "Ủy ban nhân dân phường Bình Quới").await, org(db, "org.name", "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới").await)
}
async fn get_type(db: &sqlx::SqlitePool, tid: i64) -> R<Value> {
    flow::get_type(db, tid).await.ok_or_else(|| nf("Không tìm thấy loại đề xuất"))
}

// ── cấu hình ─────────────────────────────────────────────────────────────────
pub(super) async fn meta(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    let db = &st.pg;
    let tables: Vec<Value> = all(db, "SELECT id, name FROM tbl_tables WHERE deleted_at IS NULL ORDER BY name", &[])
        .await
        .iter()
        .map(|t| json!({ "id": vi(t, "id").to_string(), "name": vs(t, "name") }))
        .collect();
    ok(json!({
        "approverTypes": pairs(&[("direct_manager", "Quản lý trực tiếp của người đề xuất"), ("dept_head", "Trưởng phòng của người đề xuất"),
            ("dept_leader", "Lãnh đạo Ban phụ trách phòng"), ("director", "Giám đốc"), ("user", "Người cụ thể"), ("users", "Nhiều người cụ thể (cố định)"),
            ("role", "Người có vai trò"), ("flexible", "Người đề xuất tự chọn (từ danh sách cho trước)")]),
        "fieldTypes": pairs(&[("text", "Văn bản ngắn"), ("textarea", "Đoạn văn bản"), ("richtext", "Văn bản có định dạng"), ("number", "Số"),
            ("money", "Số tiền (đồng, kèm bằng chữ)"), ("formula", "Công thức (tự tính)"), ("date", "Ngày"), ("datetime", "Ngày giờ"), ("select", "Danh sách chọn"),
            ("checkbox", "Ô đánh dấu (có/không)"), ("user", "Chọn một người"), ("users", "Chọn nhiều người"), ("table", "Bảng (nhiều dòng)"),
            ("files", "Nhiều tệp đính kèm"), ("table_ref", "Từ bảng dữ liệu"), ("title", "Tiêu đề nhóm (không nhập)")]),
        "ops": pairs(&[(">", "lớn hơn"), (">=", "từ"), ("<", "nhỏ hơn"), ("<=", "không quá"), ("=", "bằng"), ("!=", "khác")]),
        "condTypes": ["number", "money", "select", "checkbox", "formula"],
        "statuses": pairs(&STATUS),
        "stepStatuses": pairs(&[("waiting", "Chưa đến lượt"), ("pending", "Đang chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Từ chối"),
            ("returned", "Trả lại"), ("skipped", "Bỏ qua"), ("cancelled", "Không thực hiện")]),
        "stepModes": pairs(&[("sequential", "Tuần tự – lần lượt từng người"), ("parallel", "Song song – tất cả cùng nhận, phải đồng ý hết"), ("any", "Một người bất kỳ đồng ý là đủ")]),
        "deptOps": pairs(&[("in", "thuộc"), ("not_in", "không thuộc")]),
        "counterDefault": COUNTER_DEFAULT,
        "roles": all(db, "SELECT code, name FROM roles ORDER BY id", &[]).await,
        "canManageTypes": u.can(PERM_TYPES), "canViewAll": u.can(PERM_VIEW_ALL), "canInvalidate": u.can(PERM_INVALIDATE),
        "canCreateTask": u.can("tasks.create"), "hasDelegation": true, "delegatedFrom": principals_of(db, u.id).await,
        "directorId": director_id(db).await,
        "colTypes": pairs(&[("text", "Chữ"), ("number", "Số"), ("money", "Số tiền (đồng)"), ("date", "Ngày"), ("select", "Danh sách chọn")]),
        "condOps": pairs(&[(">", "lớn hơn"), (">=", "từ"), ("<", "nhỏ hơn"), ("<=", "không quá"), ("=", "bằng"), ("!=", "khác"), ("contains", "có chứa")]),
        "approverStatuses": pairs(&APPROVER_STATUS),
        "hasTables": true, "tables": tables, "hasEsign": u.can("esign.use"),
    }))
}

pub(super) async fn flow_preview(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let t = get_type(db, to_int(&b["type_id"]).unwrap_or(0)).await?;
    let mut requester = u.id;
    if let Some(x) = match to_int(&b["request_id"]) {
        Some(id) => flow::get_req(db, id).await,
        None => None,
    } {
        if vi(&x, "requester_id") == u.id || u.is_admin {
            requester = vi(&x, "requester_id");
        }
    }
    let data = fields::validate_data(db, &jarr(&t, "fields"), &b["data"], DataOpts { draft: true, ..Default::default() }).await.unwrap_or_default();
    let choices = flow::norm_choices(db, &t, &b["approver_choices"], requester, true).await?;
    let sla = if truthy(&t["sla_editable"]) { flow::norm_sla_overrides(&t, &b["sla_overrides"]).unwrap_or_else(|_| json!({})) } else { json!({}) };
    let mut plan = flow::build_plan(db, &t, &data, requester, &choices, false, &sla).await?;
    for p in plan.iter_mut() {
        let mut n = Vec::new();
        for id in uniq_ints(&p["approvers"]) {
            n.push(name_of(db, id).await);
        }
        p["approver_names"] = json!(n);
        if let Some(o) = p.as_object_mut() {
            o.remove("cond_json");
        }
    }
    ok(Value::Array(plan))
}

// ── nạp mẫu loại đề xuất theo Base ───────────────────────────────────────────
struct Lookup {
    users: HashMap<String, i64>,
    depts: HashMap<String, i64>,
    dept_names: Vec<String>,
}
impl Lookup {
    /// `@u:<tên đăng nhập>` | `@d:<mã phòng>` | `@k:<khóa nghiệp vụ>` (tra bảng phân công ngoài kho).
    fn id(&self, v: &Value) -> Option<i64> {
        let s = v.as_str()?;
        if let Some(k) = s.strip_prefix("@k:") {
            let u = crate::phan_cong::one("request", k)?;
            return self.users.get(&u).copied();
        }
        match s.strip_prefix("@u:") {
            Some(u) => self.users.get(&u.to_lowercase()).copied(),
            None => self.depts.get(s.strip_prefix("@d:")?).copied(),
        }
    }
    /// Nhận mảng ký hiệu, hoặc một chuỗi `@k:<khóa>` trỏ tới DANH SÁCH người trong bảng phân công.
    fn ids(&self, v: &Value) -> Vec<i64> {
        if let Some(k) = v.as_str().and_then(|s| s.strip_prefix("@k:")) {
            return crate::phan_cong::list("request", k).iter().filter_map(|u| self.users.get(u).copied()).collect();
        }
        v.as_array().into_iter().flatten().filter_map(|x| self.id(x)).collect()
    }
    /// Thay ký hiệu tài khoản/phòng bằng id; None ⇒ bỏ bước (thiếu tài khoản/phòng).
    fn step(&self, s: &Value) -> Option<Value> {
        if s.is_null() {
            return None;
        }
        let mut s = s.clone();
        if s.get("user_id").is_some() {
            s["user_id"] = json!(self.id(&s["user_id"])?);
        }
        for k in ["user_ids", "candidates"] {
            if s.get(k).is_some() {
                let l = self.ids(&s[k]);
                if l.is_empty() {
                    return None;
                }
                s[k] = json!(l);
            }
        }
        if s.get("dept_condition").is_some() {
            let l = self.ids(&s["dept_condition"]["ids"]);
            if l.is_empty() {
                return None;
            }
            s["dept_condition"]["ids"] = json!(l);
        }
        Some(s)
    }
}

pub(super) async fn load_base(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_TYPES) {
        return Err(forbid("Bạn không có quyền quản lý loại đề xuất"));
    }
    let deactivate = b.is_some_and(|Json(b)| as_bool(&b["deactivate_old"]));
    let db = &st.pg;
    let mut lk = Lookup { users: HashMap::new(), depts: HashMap::new(), dept_names: Vec::new() };
    for r in all(db, "SELECT id, lower(username) AS k FROM users WHERE deleted_at IS NULL", &[]).await {
        lk.users.insert(vs(&r, "k"), vi(&r, "id"));
    }
    for r in all(db, "SELECT id, code, name, kind FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name", &[]).await {
        lk.depts.insert(vs(&r, "code"), vi(&r, "id"));
        if vs(&r, "kind") != "board" && !vs(&r, "kind").is_empty() {
            lk.dept_names.push(vs(&r, "name"));
        }
    }
    if lk.dept_names.is_empty() {
        lk.dept_names = ["Phòng Hành chính - Tổng hợp", "Phòng Kế hoạch - Tài chính", "Phòng Quản lý công trình xây dựng", "Phòng Bồi thường và Phát triển quỹ đất"]
            .map(String::from)
            .to_vec();
    }
    let defs: Vec<Value> = serde_json::from_str(include_str!("base_types.json")).map_err(|_| bad("Tệp mẫu loại đề xuất hỏng"))?;
    let _g = WRITE_LOCK.lock().await;
    let (mut created, mut skipped, mut deactivated, mut warnings) = (Vec::new(), Vec::new(), Vec::new(), Vec::<String>::new());
    let existing: HashSet<String> = all(db, "SELECT name FROM req_types WHERE deleted_at IS NULL", &[]).await.iter().map(|r| vs(r, "name").to_lowercase()).collect();
    for (i, d) in defs.iter().enumerate() {
        let name = vs(d, "name");
        if existing.contains(&name.to_lowercase()) {
            skipped.push(name);
            continue;
        }
        let total = jarr(d, "steps").len();
        let mut steps: Vec<Value> = jarr(d, "steps").iter().filter_map(|s| lk.step(s)).collect();
        if steps.len() < total {
            warnings.push(format!("{name}: bỏ {} bước do không tìm thấy tài khoản/phòng", total - steps.len()));
        }
        if steps.is_empty() {
            steps.push(json!({ "name": "Giám đốc", "approver_type": "director" }));
        }
        let mut fl = jarr(d, "fields");
        for f in fl.iter_mut() {
            if f["options"] == json!(["@depts"]) {
                f["options"] = json!(lk.dept_names);
            }
        }
        let built = match fields::norm_fields(&Value::Array(fl)) {
            Ok(f) => flow::norm_steps(db, &Value::Array(steps), &f).await.map(|s| (f, s)),
            Err(e) => Err(e),
        };
        let Ok((fl, steps)) = built else {
            warnings.push(format!("{name}: cấu hình không hợp lệ"));
            continue;
        };
        let counter = truthy(&d["counter_enabled"]);
        insert(
            db,
            "INSERT INTO req_types (name, group_name, description, fields, steps, default_followers, is_active, sort_order, counter_enabled, counter_pattern, \
             counter_start, counter_value, attach_label, attach_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '[]', 1, ?, ?, ?, 1, 0, ?, ?, ?, ?)",
            &[ps(name.clone()), ps(vs(d, "group")), ps(vs(d, "description")), ps(Value::Array(fl).to_string()), ps(Value::Array(steps).to_string()), P::I(i as i64 + 1),
              P::I(counter as i64), popt(counter.then_some(COUNTER_DEFAULT)), popt(d["attach_label"].as_str()), P::I(truthy(&d["attach_required"]) as i64), ps(now_ts()), ps(now_ts())],
        )
        .await?;
        created.push(name);
    }
    if deactivate {
        for name in OLD_SAMPLE_NAMES {
            let n = exec(db, "UPDATE req_types SET is_active = 0, updated_at = ? WHERE name = ? AND deleted_at IS NULL AND is_active = 1", &[ps(now_ts()), ps(name)]).await?;
            if n > 0 {
                deactivated.push(name.to_string());
            }
        }
    }
    let stopped = if deactivated.is_empty() { String::new() } else { format!(", ngừng {} loại mẫu cũ", deactivated.len()) };
    let out = json!({ "created": created, "skipped": skipped, "deactivated": deactivated, "warnings": warnings });
    audit(db, &u, "request_type.load_base", "request_type", None, &format!("Nạp mẫu loại đề xuất theo Base: thêm {}, đã có {}{stopped}", created.len(), skipped.len()), Some(out.clone())).await;
    if !created.is_empty() || !deactivated.is_empty() {
        let to = ids(db, "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
                          WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &[ps(PERM_TYPES)]).await;
        let who = name_of(db, u.id).await;
        let mut body = created.join(", ");
        if !deactivated.is_empty() {
            body = format!("{body} — Ngừng sử dụng: {}", deactivated.join(", "));
        }
        notify(db, &to, Note { kind: "request_type", title: format!("{who} đã nạp {} loại đề xuất theo cấu hình Base", created.len()), body: Some(body),
            link: "/requests/types".into(), entity_id: None, actor: Some(u.id) }).await;
    }
    ok(out)
}

// ── mẫu in Word ──────────────────────────────────────────────────────────────
fn money_like(f: &Value) -> bool {
    vs(f, "type") == "money" || (vs(f, "type") == "formula" && vs(f, "format") == "money")
}
fn print_vars(t: &Value) -> Vec<Value> {
    let common = [("ma", "Mã đề xuất"), ("so_phieu", "Số phiếu (bộ đếm)"), ("ma_tra_cuu", "Mã tra cứu"), ("tieu_de", "Tiêu đề"), ("loai", "Loại đề xuất"),
        ("nhom", "Nhóm đề xuất"), ("trang_thai", "Trạng thái"), ("khan", "Mức độ khẩn"), ("nguoi_tao", "Người đề xuất"), ("chuc_danh_nguoi_tao", "Chức danh người đề xuất"),
        ("phong", "Phòng/tổ người đề xuất"), ("ngay_lap", "Ngày lập"), ("ngay_gui", "Ngày gửi"), ("ngay_ket_thuc", "Ngày kết thúc (duyệt / từ chối)"),
        ("y_kien_ket_luan", "Ý kiến kết luận (từ chối / trả lại)"), ("nguoi_duyet_cuoi", "Người phê duyệt cuối"), ("chuc_danh_nguoi_duyet_cuoi", "Chức danh người phê duyệt cuối"),
        ("lien_ket", "Đường dẫn tới đề xuất"), ("ma_qr", "Ảnh mã QR dẫn tới đề xuất (đặt trong một ô riêng)"), ("ngay_in", "Ngày giờ in"),
        ("ngay", "Ngày (số)"), ("thang", "Tháng"), ("nam", "Năm"), ("co_quan", "Tên cơ quan"), ("co_quan_cap_tren", "Cơ quan cấp trên"),
        ("#luong_duyet", "Lặp dòng luồng duyệt: {{buoc}} {{ten_buoc}} {{nguoi_duyet}} {{chuc_danh}} {{ket_qua}} {{y_kien}} {{thoi_gian}}")];
    let var = |v: String, l: String, g: &str| json!({ "var": v, "label": l, "group": g });
    let mut out: Vec<Value> = common.iter().map(|(v, l)| var(v.to_string(), l.to_string(), "Chung")).collect();
    for f in jarr(t, "fields") {
        let (ty, key, label) = (vs(&f, "type"), vs(&f, "key"), vs(&f, "label"));
        if ty == "title" {
            continue;
        }
        let g = if truthy(&f["approver_step"]) { "Trường người duyệt" } else { "Trường biểu mẫu" };
        if ty == "table" {
            let cols = jarr(&f, "columns");
            let list: Vec<String> = cols.iter().map(|c| format!("{{{{{}}}}}", vs(c, "key"))).collect();
            out.push(var(format!("#{key}"), format!("{label} (lặp dòng: {})", list.join(" ")), g));
            out.push(var(format!("{key}_so_dong"), format!("{label}: số dòng"), g));
            for c in cols.iter().filter(|c| matches!(vs(c, "type").as_str(), "number" | "money")) {
                out.push(var(format!("{key}_tong_{}", vs(c, "key")), format!("{label}: tổng cột {}", vs(c, "label")), g));
            }
            continue;
        }
        out.push(var(key.clone(), label.clone(), g));
        if money_like(&f) {
            out.push(var(format!("{key}_bang_chu"), format!("{label} (bằng chữ)"), g));
        }
    }
    out
}

pub(super) async fn print_templates(State(st): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>) -> Out {
    let t = get_type(&st.pg, tid).await?;
    let mut rows = all(&st.pg, "SELECT p.*, f.original_name, f.size FROM req_print_templates p LEFT JOIN files f ON f.id = p.file_id \
                                WHERE p.type_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id", &[P::I(tid)]).await;
    if !u.can(PERM_TYPES) {
        rows.retain(|r| truthy(&r["is_active"]));
    }
    ok(json!({ "templates": rows, "vars": print_vars(&t), "print_approved_only": truthy(&t["print_approved_only"]) }))
}

pub(super) async fn print_sample(State(st): State<AppState>, AuthUser(_u): AuthUser, Path(tid): Path<i64>) -> Out {
    let t = get_type(&st.pg, tid).await?;
    let fl: Vec<Value> = jarr(&t, "fields").into_iter().filter(|f| vs(f, "type") != "title").collect();
    let row = |a: &str, b: &str| (a.to_string(), b.to_string());
    let mut rows = vec![row("Số phiếu", "{{so_phieu}}"), row("Mã đề xuất", "{{ma}}"), row("Tiêu đề", "{{tieu_de}}"),
        row("Người đề xuất", "{{nguoi_tao}}, {{chuc_danh_nguoi_tao}}, {{phong}}"), row("Ngày gửi", "{{ngay_gui}}")];
    let mut loops = Vec::new();
    for f in &fl {
        let (key, label) = (vs(f, "key"), vs(f, "label"));
        if vs(f, "type") == "table" {
            let cols = jarr(f, "columns");
            loops.push(docx::Loop {
                title: label,
                name: key.clone(),
                columns: cols.iter().map(|c| (vs(c, "label"), vs(c, "key"))).collect(),
                totals: cols.iter().filter(|c| matches!(vs(c, "type").as_str(), "number" | "money")).map(|c| (vs(c, "key"), format!("{{{{{key}_tong_{}}}}}", vs(c, "key")))).collect(),
            });
            continue;
        }
        rows.push((label.clone(), format!("{{{{{key}}}}}")));
        if money_like(f) {
            rows.push((format!("{label} (bằng chữ)"), format!("{{{{{key}_bang_chu}}}}")));
        }
    }
    rows.push(row("Trạng thái", "{{trang_thai}} {{ngay_ket_thuc}}"));
    rows.push(row("Mã QR tra cứu", "{{ma_qr}}"));
    loops.push(docx::Loop {
        title: "Ý kiến xử lý, phê duyệt".into(),
        name: "luong_duyet".into(),
        columns: [("Bước", "ten_buoc"), ("Người duyệt", "nguoi_duyet"), ("Kết quả", "ket_qua"), ("Ý kiến", "y_kien"), ("Thời gian", "thoi_gian")].map(|(a, b)| row(a, b)).to_vec(),
        totals: vec![],
    });
    let (parent, name) = org_names(&st.pg).await;
    let note = "Mẫu gợi ý do hệ thống tạo. Có thể sửa định dạng, thêm bớt biến (tên biến đặt trong cặp ngoặc nhọn kép) theo danh sách biến; dòng bảng có biến bắt đầu bằng dấu # được lặp cho từng dòng dữ liệu.";
    let buf = docx::sample(&parent, &name, "PHIẾU ĐỀ XUẤT", &vs(&t, "name"), &rows, &loops, note);
    Ok(attachment(DOCX_MIME, &format!("mau-in-{}.docx", slug(&vs(&t, "name"))), buf))
}

/// Đọc nội dung tệp đính kèm trên đĩa.
fn read_upload(stored: &str) -> Option<Vec<u8>> {
    let dir = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    std::fs::read(std::path::Path::new(&dir).join(stored)).ok()
}
/// Kiểm tệp mẫu vừa tải lên → (id tệp, danh sách biến).
async fn read_template(db: &sqlx::SqlitePool, u: &User, fid: i64) -> R<(i64, Vec<String>)> {
    let f = one(db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)]).await.ok_or_else(|| bad("Không tìm thấy tệp mẫu"))?;
    let entity = vs(&f, "entity");
    if !entity.is_empty() && entity != "request_print_tpl" {
        return Err(bad("Tệp mẫu không hợp lệ"));
    }
    if entity.is_empty() && vi(&f, "uploaded_by") != u.id {
        return Err(forbid("Tệp mẫu không do bạn tải lên"));
    }
    if !vs(&f, "original_name").to_lowercase().ends_with(".docx") {
        return Err(bad("Mẫu in phải là tệp Word .docx"));
    }
    let buf = read_upload(&vs(&f, "stored_path")).ok_or_else(|| bad("Tệp mẫu đã bị mất trên máy chủ"))?;
    Ok((fid, docx::placeholders(&buf).map_err(bad)?))
}
fn manager(u: &User, what: &str) -> R<()> {
    if u.can(PERM_TYPES) {
        Ok(())
    } else {
        Err(forbid(format!("Chỉ người quản lý loại đề xuất được {what} mẫu in")))
    }
}
async fn bind_template(db: &sqlx::SqlitePool, pid: i64, fid: i64) -> R<()> {
    exec(db, "UPDATE files SET entity = 'request_print_tpl', entity_id = ? WHERE id = ?", &[P::I(pid), P::I(fid)]).await?;
    Ok(())
}

pub(super) async fn create_print(State(st): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    manager(&u, "thêm")?;
    let db = &st.pg;
    let t = get_type(db, tid).await?;
    let name = req_str(&b, "name", 200, "Tên mẫu in")?;
    let desc = opt_str(&b, "description", 1000, "Mô tả")?;
    let fid = req_int(&b, "file_id", "Tệp mẫu .docx")?;
    let _g = WRITE_LOCK.lock().await;
    let (fid, vars) = read_template(db, &u, fid).await?;
    let mut known: HashSet<String> = print_vars(&t).iter().map(|v| vs(v, "var")).collect();
    known.extend(["stt", "buoc", "ten_buoc", "nguoi_duyet", "chuc_danh", "ket_qua", "y_kien", "thoi_gian"].map(String::from));
    known.extend(jarr(&t, "fields").iter().flat_map(|f| jarr(f, "columns")).map(|c| vs(&c, "key")));
    let unknown: Vec<&String> = vars.iter().filter(|v| !known.contains(*v)).collect();
    let sort = value_i(db, "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_print_templates WHERE type_id = ?", &[P::I(tid)]).await;
    let pid = insert(db, "INSERT INTO req_print_templates (type_id, name, description, file_id, is_active, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)",
        &[P::I(tid), ps(name.clone()), popt(desc.as_deref()), P::I(fid), P::I(sort), P::I(u.id), ps(now_ts()), ps(now_ts())]).await?;
    bind_template(db, pid, fid).await?;
    audit(db, &u, "request_type.print_template", "request_type", Some(tid), &format!("Thêm mẫu in “{name}” cho loại đề xuất {}", vs(&t, "name")), None).await;
    ok(json!({ "id": pid, "vars": vars, "unknown": unknown }))
}

async fn template_row(db: &sqlx::SqlitePool, pid: i64) -> R<Value> {
    one(db, "SELECT * FROM req_print_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(pid)]).await.ok_or_else(|| nf("Không tìm thấy mẫu in"))
}

pub(super) async fn update_print(State(st): State<AppState>, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    manager(&u, "sửa")?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let p = template_row(db, pid).await?;
    let name = opt_str(&b, "name", 200, "Tên mẫu in")?.filter(|s| !s.is_empty());
    let desc = opt_str(&b, "description", 1000, "Mô tả")?;
    let mut vars = Value::Null;
    if let Some(fid) = to_int(&b["file_id"]).filter(|f| *f > 0 && *f != vi(&p, "file_id")) {
        let (fid, v) = read_template(db, &u, fid).await?;
        vars = json!(v);
        bind_template(db, pid, fid).await?;
        exec(db, "UPDATE files SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(vi(&p, "file_id"))]).await?;
        exec(db, "UPDATE req_print_templates SET file_id = ? WHERE id = ?", &[P::I(fid), P::I(pid)]).await?;
    }
    exec(db, "UPDATE req_print_templates SET updated_at = ?, name = COALESCE(?, name), description = COALESCE(?, description), is_active = COALESCE(?, is_active), sort_order = COALESCE(?, sort_order) WHERE id = ?",
        &[ps(now_ts()), popt(name.as_deref()), desc.clone().map_or(P::N, ps), pint((!b["is_active"].is_null()).then(|| as_bool(&b["is_active"]) as i64)), pint(to_int(&b["sort_order"])), P::I(pid)]).await?;
    audit(db, &u, "request_type.print_template_update", "request_type", Some(vi(&p, "type_id")), &format!("Sửa mẫu in “{}”", name.unwrap_or_else(|| vs(&p, "name"))), None).await;
    ok(json!({ "ok": true, "vars": vars }))
}

pub(super) async fn delete_print(State(st): State<AppState>, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    manager(&u, "xóa")?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let p = template_row(db, pid).await?;
    exec(db, "UPDATE req_print_templates SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(pid)]).await?;
    audit(db, &u, "request_type.print_template_delete", "request_type", Some(vi(&p, "type_id")), &format!("Xóa mẫu in “{}”", vs(&p, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── dữ liệu in ───────────────────────────────────────────────────────────────
fn fmt_d(s: &str) -> String {
    match (s.get(8..10), s.get(5..7), s.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => String::new(),
    }
}
fn fmt_dt(s: &str) -> String {
    s.get(11..16).map_or_else(String::new, |t| format!("{t} {}", fmt_d(s)))
}
fn cell_text(c: &Value, v: &Value) -> String {
    if fields::empty_value(v) {
        return String::new();
    }
    let num = || v.as_f64().or_else(|| as_str(v).parse().ok()).unwrap_or(0.0);
    match vs(c, "type").as_str() {
        "money" => fields::fmt_num(num(), 3),
        "number" => fields::fmt_num(num(), 4),
        "date" => fields::date_text(&as_str(v)),
        _ => as_str(v),
    }
}

async fn print_data(db: &sqlx::SqlitePool, r: &Value, t: &Value, link: &str) -> Map<String, Value> {
    let rid = vi(r, "id");
    let who = one(db, "SELECT u.full_name, u.title, p.name AS position_name, d.name AS dept FROM users u LEFT JOIN positions p ON p.id = u.position_id \
                       LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?", &[P::I(vi(r, "requester_id"))]).await.unwrap_or_else(|| json!({}));
    let steps = all(db, "SELECT * FROM req_steps WHERE request_id = ? AND round = ? ORDER BY step_no", &[P::I(rid), P::I(vi(r, "round"))]).await;
    let appr = all(db, "SELECT a.*, u.full_name, u.title, p.name AS position_name, ab.full_name AS acted_name FROM req_approvers a \
                        LEFT JOIN users u ON u.id = a.user_id LEFT JOIN positions p ON p.id = u.position_id LEFT JOIN users ab ON ab.id = a.acted_by \
                        WHERE a.request_id = ? ORDER BY a.id", &[P::I(rid)]).await;
    let title = |x: &Value| if vs(x, "title").is_empty() { vs(x, "position_name") } else { vs(x, "title") };
    let actor = |a: &Value| {
        if vi(a, "acted_by") != 0 && vi(a, "acted_by") != vi(a, "user_id") {
            format!("{} (thay mặt {})", vs(a, "acted_name"), vs(a, "full_name"))
        } else {
            vs(a, "full_name")
        }
    };
    let mut flow_rows = Vec::new();
    for s in steps.iter().filter(|s| vs(s, "status") != "skipped") {
        for a in appr.iter().filter(|a| vi(a, "step_id") == vi(s, "id") && vs(a, "status") != "skipped") {
            let st = vs(a, "status");
            let result = APPROVER_STATUS.iter().find(|x| x.0 == st).map_or(st.clone(), |x| x.1.to_string());
            flow_rows.push(json!({ "buoc": s["step_no"], "ten_buoc": s["name"], "nguoi_duyet": actor(a), "chuc_danh": title(a), "ket_qua": result, "y_kien": vs(a, "note"), "thoi_gian": fmt_dt(&vs(a, "acted_at")) }));
        }
    }
    let last = appr.iter().rev().find(|a| vs(a, "status") == "approved");
    let (code, counter, status, now) = (vs(r, "code"), vs(r, "counter_label"), vs(r, "status"), now_ts());
    let mut lookup = if code.is_empty() { format!("ĐX#{rid}") } else { code.clone() };
    if !counter.is_empty() {
        lookup = format!("{lookup} (số {counter})");
    }
    let (parent, org_name) = org_names(db).await;
    let out = json!({
        "ma": code, "so_phieu": counter, "ma_tra_cuu": lookup, "tieu_de": vs(r, "title"), "loai": vs(r, "type_name"), "nhom": vs(t, "group_name"),
        "trang_thai": STATUS.iter().find(|x| x.0 == status).map_or(status.clone(), |x| x.1.to_string()), "khan": if truthy(&r["urgent"]) { "Khẩn" } else { "" },
        "nguoi_tao": vs(&who, "full_name"), "chuc_danh_nguoi_tao": title(&who), "phong": vs(&who, "dept"),
        "ngay_lap": fmt_d(&vs(r, "created_at")), "ngay_gui": fmt_dt(&vs(r, "submitted_at")), "ngay_ket_thuc": fmt_dt(&vs(r, "decided_at")), "y_kien_ket_luan": vs(r, "decided_note"),
        "nguoi_duyet_cuoi": last.map_or_else(String::new, actor), "chuc_danh_nguoi_duyet_cuoi": last.map_or_else(String::new, title),
        "luong_duyet": flow_rows, "lien_ket": link, "ngay_in": fmt_dt(&now), "ngay": now.get(8..10), "thang": now.get(5..7), "nam": now.get(0..4),
        "co_quan": org_name, "co_quan_cap_tren": parent,
    });
    let mut out = out.as_object().cloned().unwrap_or_default();
    let data = jobj(r, "data");
    for f in jarr(r, "fields") {
        let (ty, key) = (vs(&f, "type"), vs(&f, "key"));
        if ty == "title" {
            continue;
        }
        let v = data.get(&key).cloned().unwrap_or(Value::Null);
        if ty == "table" {
            let cols = jarr(&f, "columns");
            let rows: Vec<Value> = v.as_array().into_iter().flatten()
                .map(|row| Value::Object(cols.iter().map(|c| (vs(c, "key"), json!(cell_text(c, &row[vs(c, "key").as_str()])))).collect()))
                .collect();
            out.insert(format!("{key}_so_dong"), json!(rows.len()));
            let totals = fields::table_totals(&f, Some(&v));
            for c in &cols {
                if let Some(n) = totals.get(&vs(c, "key")) {
                    out.insert(format!("{key}_tong_{}", vs(c, "key")), json!(cell_text(c, &json!(n))));
                }
            }
            out.insert(key, Value::Array(rows));
            continue;
        }
        if money_like(&f) {
            let words = if fields::empty_value(&v) { String::new() } else { v.as_f64().map_or_else(String::new, money_words) };
            out.insert(format!("{key}_bang_chu"), json!(words));
        }
        out.insert(key, json!(fields::format_value(db, &f, &v).await));
    }
    out
}

/// Đọc số tiền bằng chữ: "Năm mươi triệu đồng".
fn money_words(n: f64) -> String {
    const D: [&str; 10] = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
    const UNITS: [&str; 6] = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];
    let neg = n < 0.0;
    let mut v = n.abs().round() as u64;
    if v >= 1_000_000_000_000_000_000 {
        return format!("{v} đồng");
    }
    let mut groups = Vec::new();
    while v > 0 {
        groups.push((v % 1000) as usize);
        v /= 1000;
    }
    let mut parts: Vec<&str> = Vec::new();
    if neg {
        parts.push("âm");
    }
    for (i, &g) in groups.iter().enumerate().rev() {
        if g == 0 {
            continue;
        }
        let (h, t, u) = (g / 100, g % 100 / 10, g % 10);
        let full = i + 1 != groups.len();
        if full || h > 0 {
            parts.extend([D[h], "trăm"]);
        }
        match t {
            0 => {
                if u > 0 {
                    if full || h > 0 {
                        parts.push("linh");
                    }
                    parts.push(D[u]);
                }
            }
            1 => {
                parts.push("mười");
                if u == 5 {
                    parts.push("lăm");
                } else if u > 0 {
                    parts.push(D[u]);
                }
            }
            _ => {
                parts.extend([D[t], "mươi"]);
                match u {
                    0 => {}
                    1 => parts.push("mốt"),
                    4 => parts.push("tư"),
                    5 => parts.push("lăm"),
                    _ => parts.push(D[u]),
                }
            }
        }
        if !UNITS[i].is_empty() {
            parts.push(UNITS[i]);
        }
    }
    let s = if parts.is_empty() { "không".to_string() } else { parts.join(" ") };
    let mut c = s.chars();
    let first: String = c.next().map(|x| x.to_uppercase().collect()).unwrap_or_default();
    format!("{first}{} đồng", c.as_str())
}

pub(super) async fn print(State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, pid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    let db = &st.pg;
    let x = load(&st, &u, id).await?;
    if vs(&x, "status") == "draft" {
        return Err(bad("Đề xuất chưa gửi — chưa in được"));
    }
    let t = flow::get_type(db, vi(&x, "type_id")).await.unwrap_or_else(|| json!({}));
    if truthy(&t["print_approved_only"]) && vs(&x, "status") != "approved" {
        return Err(forbid("Loại đề xuất này chỉ cho in sau khi đề xuất được phê duyệt"));
    }
    let p = one(db, "SELECT * FROM req_print_templates WHERE id = ? AND type_id = ? AND deleted_at IS NULL", &[P::I(pid), P::I(vi(&x, "type_id"))])
        .await
        .ok_or_else(|| nf("Không tìm thấy mẫu in của loại đề xuất này"))?;
    let f = one(db, "SELECT stored_path FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(vi(&p, "file_id"))]).await.ok_or_else(|| nf("Tệp mẫu in đã bị xóa"))?;
    let buf = read_upload(&vs(&f, "stored_path")).ok_or_else(|| nf("Tệp mẫu in đã bị xóa"))?;
    let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok());
    let link = format!("{}://{}/#/requests/{id}", head("x-forwarded-proto").unwrap_or("http"), head("host").unwrap_or(""));
    let data = print_data(db, &x, &t, &link).await;
    let lookup = data.get("ma_tra_cuu").map(as_str).unwrap_or_default();
    let out = docx::render_with_qr(&buf, &data, &link, &lookup).map_err(|e| bad(format!("Không điền được mẫu in: {e}")))?;
    let code = vs(&x, "code");
    let base = if code.is_empty() { format!("de-xuat-{id}") } else { code.replace(|c: char| !(c.is_alphanumeric() || c == '_' || c == '-'), "-") };
    audit(db, &u, "request.print_docx", "request", Some(id), &format!("In đề xuất {code} theo mẫu “{}”", vs(&p, "name")), None).await;
    Ok(attachment(DOCX_MIME, &format!("{base}-{}.docx", slug(&vs(&p, "name"))), out))
}

// ── xuất Excel theo nhóm (mỗi trạng thái một sheet) ──────────────────────────
pub(super) async fn export_group(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<Qm>) -> Out {
    let db = &st.pg;
    let category = q.get("category").cloned().unwrap_or_default();
    let mut m = Qm::new();
    for k in ["scope", "category", "label_id"] {
        if let Some(v) = q.get(k) {
            m.insert(k.into(), v.clone());
        }
    }
    for k in ["from", "to"] {
        if let Some(v) = q.get(k).filter(|v| v.len() == 10 && v.chars().all(|c| c.is_ascii_digit() || c == '-')) {
            m.insert(k.into(), v.clone());
        }
    }
    let (w, p) = super::http_list::list_query(&st, &u, &m).await?;
    let rows = all(db, &format!(
        "SELECT r.*, u.full_name AS requester_name, d.name AS department_name, s.name AS step_name, \
         (SELECT group_concat(l.name, ', ') FROM req_request_labels rl JOIN req_labels l ON l.id = rl.label_id WHERE rl.request_id = r.id AND l.deleted_at IS NULL) AS labels \
         FROM req_requests r LEFT JOIN users u ON u.id = r.requester_id LEFT JOIN departments d ON d.id = r.department_id \
         LEFT JOIN req_steps s ON s.id = r.current_step_id WHERE {w} AND r.status <> 'draft' ORDER BY COALESCE(r.submitted_at, r.created_at) DESC LIMIT 20000"), &p).await;
    let types = if category.is_empty() {
        all(db, "SELECT fields FROM req_types WHERE deleted_at IS NULL", &[]).await
    } else {
        all(db, "SELECT fields FROM req_types WHERE deleted_at IS NULL AND group_name = ?", &[ps(category.clone())]).await
    };
    let mut cols: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    for f in types.iter().flat_map(|t| jarr(t, "fields")) {
        if vs(&f, "type") != "title" && seen.insert(unaccent(&vs(&f, "label"))) {
            cols.push(vs(&f, "label"));
        }
    }
    let mut head = vec!["Mã đề xuất", "Số phiếu", "Loại đề xuất", "Tiêu đề", "Người đề xuất", "Phòng", "Ngày gửi", "Bước hiện tại", "Ngày kết thúc", "Ý kiến / lý do", "Khẩn", "Nhãn"]
        .into_iter().map(String::from).collect::<Vec<_>>();
    head.extend(cols.iter().cloned());
    let mut lines: Vec<(String, Vec<String>)> = Vec::new();
    for x in &rows {
        let mut line = vec![vs(x, "code"), vs(x, "counter_label"), vs(x, "type_name"), vs(x, "title"), vs(x, "requester_name"), vs(x, "department_name"),
            fmt_d(&vs(x, "submitted_at")), if vs(x, "status") == "pending" { vs(x, "step_name") } else { String::new() }, fmt_d(&vs(x, "decided_at")),
            vs(x, "decided_note"), if truthy(&x["urgent"]) { "Có".into() } else { String::new() }, vs(x, "labels")];
        let (own, data) = (jarr(x, "fields"), jobj(x, "data"));
        for c in &cols {
            line.push(match own.iter().find(|f| unaccent(&vs(f, "label")) == unaccent(c)) {
                Some(f) => fields::format_value(db, f, data.get(&vs(f, "key")).unwrap_or(&Value::Null)).await,
                None => String::new(),
            });
        }
        lines.push((vs(x, "status"), line));
    }
    let buf = workbook(&head, &lines).map_err(|_| bad("Không dựng được tệp Excel"))?;
    let part = if category.is_empty() { "tat-ca".to_string() } else { slug(&category) };
    let shown = if category.is_empty() { "tất cả" } else { category.as_str() };
    audit(db, &u, "request.export_group", "request", None, &format!("Xuất Excel đề xuất nhóm “{shown}” ({} đề xuất)", rows.len()), None).await;
    Ok(attachment(XLSX_MIME, &format!("de-xuat-{part}-{}.xlsx", cut(&now_ts(), 10)), buf))
}
/// Chuỗi ghi bằng `write_string` nên không bị hiểu là công thức.
fn workbook(head: &[String], lines: &[(String, Vec<String>)]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = rust_xlsxwriter::Workbook::new();
    let bold = rust_xlsxwriter::Format::new().set_bold();
    for (status, label) in STATUS.iter().filter(|s| s.0 != "draft") {
        let ws = wb.add_worksheet();
        ws.set_name(*label)?;
        for (c, h) in head.iter().enumerate() {
            ws.write_string_with_format(0, c as u16, h, &bold)?;
        }
        for (r, (_, line)) in lines.iter().filter(|l| l.0 == *status).enumerate() {
            for (c, v) in line.iter().enumerate() {
                ws.write_string(r as u32 + 1, c as u16, cut(v, 32000))?;
            }
        }
    }
    wb.save_to_buffer()
}

// ── trường bảng ──────────────────────────────────────────────────────────────
fn csv_matrix(text: &str) -> Vec<Vec<String>> {
    let first = text.lines().next().unwrap_or("");
    let mut delim = ';';
    for d in ['\t', ','] {
        if first.matches(d).count() > first.matches(delim).count() {
            delim = d;
        }
    }
    let (mut matrix, mut row, mut cur, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        if quoted {
            if c == '"' && it.peek() == Some(&'"') {
                cur.push('"');
                it.next();
            } else if c == '"' {
                quoted = false;
            } else {
                cur.push(c);
            }
        } else if c == '"' && cur.is_empty() {
            quoted = true;
        } else if c == delim {
            row.push(std::mem::take(&mut cur));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && it.peek() == Some(&'\n') {
                it.next();
            }
            row.push(std::mem::take(&mut cur));
            matrix.push(std::mem::take(&mut row));
        } else {
            cur.push(c);
        }
    }
    row.push(cur);
    matrix.push(row);
    matrix
}

pub(super) async fn table_parse(AuthUser(_u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    use base64::Engine;
    csrf(&h)?;
    let name = opt_str(&b, "name", 255, "Tên tệp")?.unwrap_or_default();
    let data = req_str(&b, "data", 4_500_000, "Nội dung tệp")?;
    let lower = name.to_lowercase();
    if ![".xlsx", ".csv", ".txt"].iter().any(|e| lower.ends_with(e)) {
        return Err(bad("Chỉ nhận tệp Excel (.xlsx) hoặc CSV"));
    }
    let cols = fields::norm_columns(&parse_json(&b["columns"]), "Bảng")?;
    let buf = base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(|_| bad("Nội dung tệp không hợp lệ"))?;
    let mut matrix = if lower.ends_with(".xlsx") || buf.starts_with(b"PK") {
        crate::docgen::read_xlsx(&buf).map_err(|e| bad(format!("Không đọc được tệp Excel: {e}")))?
    } else {
        csv_matrix(String::from_utf8_lossy(&buf).trim_start_matches('\u{feff}'))
    };
    matrix.retain(|r| r.iter().any(|x| !x.trim().is_empty()));
    if matrix.is_empty() {
        return Err(bad("Tệp không có dữ liệu"));
    }
    let norm = |s: &str| unaccent(s).split(|c: char| !c.is_ascii_alphanumeric()).filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ");
    // Dòng tiêu đề: trong 10 dòng đầu, dòng khớp nhiều tên cột nhất.
    let mut best: (usize, usize, Vec<Option<String>>) = (0, 0, Vec::new());
    for (i, r) in matrix.iter().take(10).enumerate() {
        let map: Vec<Option<String>> = r.iter()
            .map(|x| cols.iter().find(|c| norm(&vs(c, "label")) == norm(x) || vs(c, "key") == x.trim().to_lowercase()).map(|c| vs(c, "key")))
            .collect();
        let score = map.iter().flatten().count();
        if score > best.1 {
            best = (i, score, map);
        }
    }
    let mut warnings = Vec::new();
    let (start, map) = if best.1 == 0 {
        warnings.push("Không tìm thấy dòng tiêu đề khớp tên cột — dữ liệu được ghép theo thứ tự cột.".to_string());
        (0, cols.iter().map(|c| Some(vs(c, "key"))).collect())
    } else {
        let missing: Vec<String> = cols.iter().filter(|c| !best.2.contains(&Some(vs(c, "key")))).map(|c| vs(c, "label")).collect();
        if !missing.is_empty() {
            warnings.push(format!("Không có cột: {}", missing.join(", ")));
        }
        (best.0 + 1, best.2)
    };
    let mut rows = Vec::new();
    for r in matrix.iter().skip(start) {
        let mut o = Map::new();
        let mut first = None;
        for (i, k) in map.iter().enumerate() {
            let Some(k) = k else { continue };
            let v = r.get(i);
            first.get_or_insert_with(|| norm(v.map_or("", String::as_str)));
            o.insert(k.clone(), v.map_or(Value::Null, |s| json!(s)));
        }
        if !matches!(first.as_deref(), Some("tong" | "tong cong" | "cong")) {
            rows.push(Value::Object(o));
        }
    }
    if rows.len() > 500 {
        return Err(bad("Tệp có quá 500 dòng dữ liệu"));
    }
    let rows = fields::clean_table(&json!({ "label": "Bảng", "columns": cols, "max_rows": 500 }), &Value::Array(rows), true)?;
    let total = rows.as_array().map_or(0, Vec::len);
    ok(json!({ "rows": rows, "warnings": warnings, "total": total }))
}

/// Tra bản ghi của bảng dữ liệu (quyền xem do phân hệ Bảng kiểm).
pub(super) async fn table_options(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<Qm>) -> Out {
    let tid = q.get("table_id").map(String::as_str).unwrap_or("");
    if tid.is_empty() {
        return Err(bad("Thiếu bảng dữ liệu"));
    }
    let tid: i64 = tid.parse().map_err(|_| bad("Không tra được bảng dữ liệu"))?;
    let inner = Qm::from([("q".to_string(), cut(q.get("q").map_or("", String::as_str), 100)), ("limit".to_string(), "50".to_string())]);
    let res = crate::tables_http::options_get(Extension(crate::tables_http::TblDb(st.pg.clone())), AuthUser(u), Path(tid), Query(inner))
        .await
        .map_err(|_| bad("Không tra được bảng dữ liệu: bạn không có quyền xem"))?;
    let bytes = axum::body::to_bytes(res.into_body(), 1 << 20).await.map_err(|_| bad("Không tra được bảng dữ liệu"))?;
    let list: Vec<Value> = serde_json::from_slice(&bytes).unwrap_or_default();
    ok(Value::Array(list.iter().map(|x| {
        let id = as_str(&x["id"]);
        let label = if x["label"].is_null() { id.clone() } else { as_str(&x["label"]) };
        json!({ "id": id, "label": label })
    }).collect()))
}

// ── trình ký điện tử ─────────────────────────────────────────────────────────
pub(super) async fn esign(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let x = load(&st, &u, id).await?;
    if matches!(vs(&x, "status").as_str(), "draft" | "cancelled" | "invalidated") {
        return Err(bad("Chỉ trình ký tệp của đề xuất đã gửi"));
    }
    if !(vi(&x, "requester_id") == u.id || u.is_admin || flow::is_approver_any(db, id, u.id).await) {
        return Err(forbid("Chỉ người đề xuất hoặc người duyệt được trình ký tệp của đề xuất"));
    }
    let fid = req_int(&b, "file_id", "Tệp trình ký")?;
    let signers = b["signers"].as_array().map_or(0, Vec::len);
    if signers == 0 {
        return Err(bad("Người ký là bắt buộc"));
    }
    let f = one(db, "SELECT entity, entity_id, original_name FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)])
        .await
        .filter(|f| vs(f, "entity") == "request" && vi(f, "entity_id") == id)
        .ok_or_else(|| bad("Tệp không thuộc đề xuất này"))?;
    if one(db, "SELECT 1 AS x FROM req_locked_files WHERE file_id = ?", &[P::I(fid)]).await.is_none() {
        return Err(bad("Chỉ trình ký tệp đã khóa — hãy khóa tệp trước khi trình ký"));
    }
    let code = if vs(&x, "code").is_empty() { "Đề xuất".to_string() } else { vs(&x, "code") };
    let mut body = b.clone();
    if opt_str(&b, "title", 300, "Tiêu đề")?.is_none_or(|t| t.is_empty()) {
        body["title"] = json!(cut(&format!("{code}: {}", vs(&x, "title")), 300));
    }
    body["source_type"] = json!("request");
    body["source_id"] = json!(id);
    let uid = u.id;
    let core = crate::esign::Core { entities: st.entities.clone(), events: Some(st.events.clone()) };
    let res = crate::esign::create(Extension(st.esign.clone()), AuthUser(u), core, h, Json(body)).await?;
    if res.status().is_success() {
        flow::hist(db, id, Some(uid), "esign", &format!("trình ký điện tử tệp “{}” ({signers} người ký)", vs(&f, "original_name")), None).await;
    }
    Ok(res)
}

// ── tạo công việc từ đề xuất đã duyệt ────────────────────────────────────────
pub(super) async fn create_task(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let x = load(&st, &u, id).await?;
    if !u.can("tasks.create") {
        return Err(forbid("Bạn không có quyền giao việc"));
    }
    if vs(&x, "status") != "approved" {
        return Err(bad("Chỉ tạo công việc từ đề xuất đã được phê duyệt"));
    }
    let title = req_str(&b, "title", 500, "Tên công việc")?;
    let assignee = req_int(&b, "assignee_id", "Người chủ trì")?;
    if !active_user(db, assignee).await {
        return Err(bad("Người chủ trì không tồn tại hoặc đã ngừng hoạt động"));
    }
    let (code, counter) = (vs(&x, "code"), vs(&x, "counter_label"));
    let number = if counter.is_empty() { String::new() } else { format!(" (số {counter})") };
    let description = opt_str(&b, "description", 20000, "Mô tả")?.filter(|s| !s.is_empty()).unwrap_or_else(|| format!("Thực hiện theo đề xuất {code}{number}: {}", vs(&x, "title")));
    let task = crate::tasks::NewTask {
        title: title.clone(),
        assignee_id: assignee,
        description: Some(description),
        due_date: opt_str(&b, "due_date", 25, "Hạn")?.filter(|s| !s.is_empty()),
        source_type: Some("request".into()),
        source_id: Some(id),
        collaborators: uniq_ints(&b["collaborators"]),
        followers: uniq_ints(&b["followers"]),
        ..Default::default()
    };
    let tid = st.tasks.create(&u, task).await.map_err(|(c, m)| {
        crate::auth::err(axum::http::StatusCode::from_u16(c).unwrap_or(axum::http::StatusCode::BAD_REQUEST), &m)
    })?;
    let _g = WRITE_LOCK.lock().await;
    exec(db, "INSERT OR IGNORE INTO req_task_links (request_id, task_id, created_by, created_at) VALUES (?, ?, ?, ?)", &[P::I(id), P::I(tid), P::I(u.id), ps(now_ts())]).await?;
    flow::hist(db, id, Some(u.id), "task", &format!("tạo công việc “{title}” giao {} chủ trì", name_of(db, assignee).await), None).await;
    let requester = vi(&x, "requester_id");
    if requester != u.id {
        let who = name_of(db, u.id).await;
        flow::notify_req(db, &x, &[requester], &format!("{who} tạo công việc từ đề xuất"), Some(&title), Some(u.id), "request").await;
    }
    audit(db, &u, "task.create", "task", Some(tid), &format!("Tạo công việc từ đề xuất {code}: {title}"), Some(json!({ "request_id": id }))).await;
    ok(json!({ "id": tid }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn money_in_words() {
        assert_eq!(money_words(50_000_000.0), "Năm mươi triệu đồng");
        assert_eq!(money_words(1_005_021.0), "Một triệu không trăm linh năm nghìn không trăm hai mươi mốt đồng");
    }
}
