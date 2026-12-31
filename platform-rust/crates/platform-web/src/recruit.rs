//! recruit — module TUYỂN DỤNG. Port từ `server/modules/recruit/` (`service.js`, `routes-plan.js`, `routes-campaign.js`).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node: bảng `rc_*` (migration `0028_recruit.sql`). Đọc ngoài module: `users`,
//! `departments`, `settings`, `files`, `hrm_job_positions`, `ob_templates`; ghi `hrm_profiles`, `users` (chuyển người trúng
//! tuyển), `email_queue` (Node gửi nền).
//!
//! Kiểm quyền 2 lớp. Hồ sơ ứng viên là dữ liệu cá nhân (NĐ 13/2023): chỉ người có ĐÚNG quyền `recruit.manage` (quản trị
//! `*` KHÔNG tự có) và thành viên hội đồng của đợt xem được; thành viên hội đồng không thấy thông tin liên hệ.
//! Thực thể per-object: `rc_candidate`, `rc_campaign`, `rc_plan`.
//!
//! Chuyển tiếp sang Node: nhập tệp `.xlsx`, chuyển người trúng tuyển kèm khởi tạo hội nhập. Tác vụ ẩn danh hằng ngày
//! (`recruit.retention`) và các hook summary/search/portal/handover vẫn do Node chạy trên cùng CSDL.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod approval;             // gói 3: giám đốc phê duyệt kết quả tuyển dụng
mod campaign;
mod plan;

use async_trait::async_trait;
use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::{Row, SqliteConnection, SqlitePool};
use std::collections::HashSet;
use std::sync::Arc;

use crate::auth::err;
use crate::meetings::{fmt_dt, local_now, norm_datetime, now_str};
use crate::tables_svc::{all, count, one, pi, ps_, vi, vs, P};

pub(crate) type R<T> = Result<T, Response>;

pub const PERM_VIEW: &str = "recruit.view";
pub const PERM_MANAGE: &str = "recruit.manage";

type Table = &'static [(&'static str, &'static str)];
pub(crate) const METHODS: Table = &[("xet_tuyen", "Xét tuyển viên chức"), ("thi_tuyen", "Thi tuyển viên chức"), ("hdld", "Ký hợp đồng lao động")];
pub(crate) const PLAN_STATUS: Table = &[("draft", "Đang soạn"), ("submitted", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Không duyệt")];
pub(crate) const REQ_STATUS: Table = &[("pending", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Không duyệt"), ("cancelled", "Đã hủy")];
pub(crate) const CAMPAIGN_STATUS: Table = &[
    ("draft", "Đang chuẩn bị"), ("open", "Đang nhận hồ sơ"), ("in_progress", "Đang tổ chức xét chọn"), ("finalized", "Đã xác định kết quả"),
    ("announced", "Đã thông báo kết quả"), ("closed", "Đã kết thúc"), ("cancelled", "Đã hủy"),
];
pub(crate) const COUNCIL_ROLES: Table = &[("chair", "Chủ tịch hội đồng"), ("vice_chair", "Phó Chủ tịch hội đồng"), ("secretary", "Ủy viên kiêm thư ký"), ("member", "Ủy viên")];
pub(crate) const ROUND_KINDS: Table = &[
    ("screening", "Kiểm tra điều kiện, tiêu chuẩn"), ("mcq", "Thi trắc nghiệm kiến thức chung"), ("interview", "Phỏng vấn"),
    ("written", "Thi viết"), ("practical", "Thực hành"),
];
pub(crate) const SCORING: Table = &[("sheet", "Phiếu chấm của hội đồng theo tiêu chí"), ("direct", "Nhập điểm trực tiếp"), ("pass_fail", "Đạt hoặc không đạt")];
pub(crate) const RESULT: Table = &[("passed", "Trúng tuyển"), ("not_passed", "Không trúng tuyển"), ("tie", "Đồng điểm, chờ người đứng đầu quyết định")];
pub(crate) const GENDERS: &[&str] = &["Nam", "Nữ"];
pub(crate) const TEMPLATE_VARS: Table = &[
    ("ho_ten", "Họ và tên ứng viên"), ("dot_tuyen_dung", "Tên đợt tuyển dụng"), ("vi_tri", "Vị trí dự tuyển"), ("vong", "Tên vòng"), ("thoi_gian", "Thời gian (lịch)"),
    ("dia_diem", "Địa điểm (lịch)"), ("co_quan", "Tên cơ quan"), ("dien_thoai", "Điện thoại liên hệ"), ("tong_diem", "Tổng điểm (đã cộng ưu tiên)"),
    ("han_hoan_thien", "Số ngày hoàn thiện hồ sơ"), ("thoi_han_luu", "Số tháng lưu hồ sơ ứng viên không trúng tuyển"), ("ngay_thong_bao", "Ngày gửi thư"),
];
pub(crate) const LEGAL_BASIS: &str = "Luật Viên chức số 129/2025/QH15 (hiệu lực 01/7/2026); Nghị định 259/2026/NĐ-CP về tuyển dụng, sử dụng và quản lý viên chức (thay thế Nghị định 115/2020/NĐ-CP và Nghị định 85/2023/NĐ-CP); Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân. Đợt tuyển dụng theo kế hoạch được duyệt trước 01/7/2026 có thể áp dụng quy định cũ theo điều khoản chuyển tiếp.";
pub(crate) const DEFAULT_REASONS: &[&str] = &[
    "Không đáp ứng điều kiện, tiêu chuẩn dự tuyển", "Hồ sơ không đầy đủ, không đúng thời hạn", "Không có mặt tại buổi kiểm tra, phỏng vấn",
    "Kết quả vòng không đạt yêu cầu", "Ứng viên rút hồ sơ", "Lý do khác",
];

pub(crate) fn lookup(t: Table, k: &str) -> &'static str {
    t.iter().find(|(c, _)| *c == k).map_or("", |(_, v)| *v)
}
pub(crate) fn map_of(t: Table) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
pub(crate) fn keys(t: Table) -> Vec<&'static str> {
    t.iter().map(|(k, _)| *k).collect()
}

pub(crate) fn default_cfg() -> Value {
    json!({
        "pass_score": 50, "round1_pass_percent": 50, "priority_for_hdld": false, "apply_min_days": 30, "complete_days": 30, "retention_months": 12,
        "contact_phone": "028 222222 55",
        "notes": "Ngưỡng điểm, đối tượng ưu tiên và thời hạn mặc định lấy theo Nghị định 259/2026/NĐ-CP (kế thừa Nghị định 115/2020, 85/2023). HCTH đối chiếu văn bản gốc trước khi áp dụng.",
    })
}
pub(crate) fn default_priorities() -> Value {
    json!([
        { "code": "UT1", "points": 7.5, "label": "Anh hùng Lực lượng vũ trang nhân dân, Anh hùng Lao động, thương binh, người hưởng chính sách như thương binh, thương binh loại B" },
        { "code": "UT2", "points": 5, "label": "Người dân tộc thiểu số; sĩ quan, quân nhân chuyên nghiệp phục viên, sĩ quan và hạ sĩ quan Công an nhân dân xuất ngũ; người làm công tác cơ yếu chuyển ngành; sĩ quan dự bị; con liệt sĩ, con thương binh, con bệnh binh, con của người hưởng chính sách như thương binh, con của thương binh loại B, con đẻ của người hoạt động kháng chiến bị nhiễm chất độc hóa học, con Anh hùng Lực lượng vũ trang nhân dân, con Anh hùng Lao động" },
        { "code": "UT3", "points": 2.5, "label": "Người hoàn thành nghĩa vụ quân sự, nghĩa vụ tham gia Công an nhân dân; công nhân, viên chức quốc phòng thôi việc; đội viên thanh niên xung phong, trí thức trẻ tình nguyện" },
        { "code": "UT4", "points": 1.5, "label": "Cán bộ công đoàn trưởng thành từ cơ sở, trong phong trào công nhân" },
    ])
}
pub(crate) fn default_templates() -> Value {
    json!({
        "invite": {
            "subject": "Thư mời dự {{vong}}, {{dot_tuyen_dung}}",
            "body": "Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} trân trọng mời Anh/Chị tham dự {{vong}} của {{dot_tuyen_dung}}, vị trí dự tuyển: {{vi_tri}}.\n\nThời gian: {{thoi_gian}}\nĐịa điểm: {{dia_diem}}\n\nĐề nghị Anh/Chị có mặt trước giờ bắt đầu 15 phút và mang theo giấy tờ tùy thân có ảnh để đối chiếu.\nMọi thắc mắc xin liên hệ Phòng Hành chính – Tổng hợp, điện thoại {{dien_thoai}}.",
        },
        "result_pass": {
            "subject": "Thông báo kết quả tuyển dụng, {{dot_tuyen_dung}}",
            "body": "Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} thông báo Anh/Chị đã trúng tuyển vị trí {{vi_tri}} trong {{dot_tuyen_dung}}, tổng điểm {{tong_diem}}.\n\nĐề nghị Anh/Chị liên hệ Phòng Hành chính – Tổng hợp để hoàn thiện hồ sơ tuyển dụng trong thời hạn {{han_hoan_thien}} ngày kể từ ngày nhận được thông báo này.\nĐiện thoại liên hệ: {{dien_thoai}}.",
        },
        "result_fail": {
            "subject": "Thông báo kết quả tuyển dụng, {{dot_tuyen_dung}}",
            "body": "Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} trân trọng cảm ơn Anh/Chị đã quan tâm dự tuyển vị trí {{vi_tri}} trong {{dot_tuyen_dung}}. Kết quả: Anh/Chị chưa trúng tuyển trong đợt này.\n\nTheo quy định về bảo vệ dữ liệu cá nhân, thông tin của Anh/Chị được lưu {{thoi_han_luu}} tháng kể từ ngày thông báo kết quả, sau đó được xóa thông tin nhận dạng.\nĐiện thoại liên hệ: {{dien_thoai}}.",
        },
    })
}
/// Vòng mặc định theo hình thức tuyển dụng (sửa được trong từng đợt).
pub(crate) fn default_rounds(method: &str, cfg: &Value) -> Vec<Value> {
    let criteria = json!([
        { "name": "Kiến thức chuyên môn, nghiệp vụ theo vị trí việc làm", "max_score": 40 },
        { "name": "Kỹ năng phân tích, giải quyết tình huống", "max_score": 30 },
        { "name": "Hiểu biết về chức năng, nhiệm vụ của Ban và vị trí dự tuyển", "max_score": 20 },
        { "name": "Kỹ năng giao tiếp, trình bày", "max_score": 10 },
    ]);
    let v2 = |name: &str| json!({ "name": name, "kind": "interview", "scoring": "sheet", "max_score": 100, "pass_score": cfg["pass_score"], "is_final": 1, "criteria": criteria });
    match method {
        "thi_tuyen" => vec![
            json!({ "name": "Vòng 1: Thi trắc nghiệm kiến thức chung", "kind": "mcq", "scoring": "direct", "max_score": 100, "pass_score": cfg["round1_pass_percent"], "is_final": 0, "description": "Nhập tỷ lệ phần trăm số câu trả lời đúng; đạt khi từ ngưỡng cấu hình trở lên ở mỗi phần thi." }),
            v2("Vòng 2: Thi môn nghiệp vụ chuyên ngành"),
        ],
        "hdld" => vec![
            json!({ "name": "Vòng 1: Sơ tuyển hồ sơ", "kind": "screening", "scoring": "pass_fail", "max_score": 100, "pass_score": 0, "is_final": 0 }),
            v2("Vòng 2: Phỏng vấn"),
        ],
        _ => vec![
            json!({ "name": "Vòng 1: Kiểm tra điều kiện, tiêu chuẩn theo Phiếu đăng ký dự tuyển", "kind": "screening", "scoring": "pass_fail", "max_score": 100, "pass_score": 0, "is_final": 0 }),
            v2("Vòng 2: Kiểm tra nghiệp vụ chuyên ngành (phỏng vấn)"),
        ],
    }
}

// ── lỗi, giá trị ──────────────────────────────────────────────────────────────────────────────
pub(crate) fn bad(m: impl AsRef<str>) -> Response {
    err(StatusCode::BAD_REQUEST, m.as_ref())
}
pub(crate) fn forbidden(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
pub(crate) fn not_found(m: &str) -> Response {
    err(StatusCode::NOT_FOUND, m)
}
pub(crate) fn conflict(m: &str) -> Response {
    err(StatusCode::CONFLICT, m)
}
fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("recruit: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
pub(crate) fn pid(s: &str) -> R<i64> {
    s.parse().map_err(|_| not_found("Không tìm thấy"))
}
pub(crate) fn vo(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
pub(crate) fn vf(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0)
}
pub(crate) fn vof(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
pub(crate) fn s(v: impl Into<String>) -> P {
    P::S(v.into())
}
pub(crate) fn t() -> P {
    P::S(now_str())
}
pub(crate) fn jp(v: &Value) -> P {
    match v {
        Value::Null => P::N,
        Value::Bool(b) => P::I(*b as i64),
        Value::Number(n) => n.as_i64().map(P::I).unwrap_or_else(|| P::R(n.as_f64().unwrap_or(0.0))),
        Value::String(x) => P::S(x.clone()),
        other => P::S(other.to_string()),
    }
}
pub(crate) fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}
/// Số hiển thị gọn: 100.0 → "100", 7.5 → "7.5".
pub(crate) fn num(n: f64) -> String {
    if n.fract() == 0.0 { format!("{}", n as i64) } else { n.to_string() }
}
pub(crate) fn fmt_d(x: &str) -> String {
    match (x.get(8..10), x.get(5..7), x.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => String::new(),
    }
}
pub(crate) fn fmt_dtv(x: &str) -> String {
    if x.is_empty() { String::new() } else { format!("{} ngày {}", x.get(11..16).unwrap_or(""), fmt_d(x)) }
}
pub(crate) fn parse_date(x: &str) -> Option<time::Date> {
    let x = x.get(..10)?;
    time::Date::from_calendar_date(x.get(0..4)?.parse().ok()?, time::Month::try_from(x.get(5..7)?.parse::<u8>().ok()?).ok()?, x.get(8..10)?.parse().ok()?).ok()
}
pub(crate) fn email_ok(e: &str) -> bool {
    let bad_char = |c: char| c.is_whitespace() || "<>(),;:\"".contains(c);
    let mut it = e.split('@');
    match (it.next(), it.next(), it.next()) {
        (Some(a), Some(b), None) => !a.is_empty() && !e.chars().any(bad_char) && b.split_once('.').is_some_and(|(x, y)| !x.is_empty() && !y.is_empty()),
        _ => false,
    }
}
/// Mảng số nguyên từ JSON (bỏ phần tử không phải số).
pub(crate) fn int_list(v: Option<&Value>) -> Vec<i64> {
    v.and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).collect()).unwrap_or_default()
}

// ── kiểm dữ liệu vào (tương đương validate() của Node) ─────────────────────────────────────────
#[derive(Clone, Copy)]
pub(crate) enum T {
    Str(usize),
    Int(i64, i64),
    Num(f64, f64),
    Bool,
    Date,
    DateTime,
    Enum(Table),
    OneOf(&'static [&'static str]),
}
/// (khóa, kiểu, bắt buộc, nhãn)
pub(crate) type Field = (&'static str, T, bool, &'static str);

pub(crate) struct Data(pub Vec<(&'static str, P)>);
impl Data {
    pub fn get(&self, k: &str) -> Option<&P> {
        self.0.iter().find(|(c, _)| *c == k).map(|(_, v)| v)
    }
    pub fn s(&self, k: &str) -> Option<String> {
        match self.get(k) {
            Some(P::S(x)) => Some(x.clone()),
            _ => None,
        }
    }
    pub fn i(&self, k: &str) -> Option<i64> {
        match self.get(k) {
            Some(P::I(x)) => Some(*x),
            _ => None,
        }
    }
    pub fn f(&self, k: &str) -> Option<f64> {
        match self.get(k) {
            Some(P::R(x)) => Some(*x),
            Some(P::I(x)) => Some(*x as f64),
            _ => None,
        }
    }
    pub fn set(&mut self, k: &'static str, v: P) {
        self.0.retain(|(c, _)| *c != k);
        self.0.push((k, v));
    }
}

fn parse_fields(body: &Value, schema: &[Field], partial: bool) -> Result<Data, String> {
    let mut out = Vec::new();
    for &field in schema {
        out.extend(validate_message(body, field, partial)?);
    }
    Ok(Data(out))
}

/// Kiểm một trường: `None` = không gửi, giữ nguyên; `Err` = câu báo lỗi của trường.
pub(crate) fn validate_message(body: &Value, (key, ty, required, label): Field, partial: bool) -> Result<Option<(&'static str, P)>, String> {
    let label = if label.is_empty() { key } else { label };
    let need = || format!("{label} là bắt buộc");
    let Some(v) = body.get(key) else {
        if !partial && required {
            return Err(need());
        }
        return Ok(None);
    };
    if v.is_null() || (!matches!(ty, T::Str(_)) && v.as_str() == Some("")) {
        if required {
            return Err(need());
        }
        return Ok(Some((key, P::N)));
    }
    let text = match v {
        Value::String(x) => x.clone(),
        other => other.to_string(),
    };
    let number = || v.as_f64().or_else(|| text.trim().parse::<f64>().ok()).filter(|n| n.is_finite());
    let p = match ty {
        T::Str(max) => {
            let x = text.trim().to_string();
            if required && x.is_empty() {
                return Err(need());
            }
            if x.chars().count() > max {
                return Err(format!("{label} tối đa {max} ký tự"));
            }
            P::S(x)
        }
        T::Int(lo, hi) => {
            let n = number().filter(|n| n.fract() == 0.0).ok_or_else(|| format!("{label} phải là số nguyên"))? as i64;
            if n < lo {
                return Err(format!("{label} tối thiểu {lo}"));
            }
            if n > hi {
                return Err(format!("{label} tối đa {hi}"));
            }
            P::I(n)
        }
        T::Num(lo, hi) => {
            let n = number().ok_or_else(|| format!("{label} phải là số"))?;
            if n < lo {
                return Err(format!("{label} tối thiểu {lo}"));
            }
            if n > hi {
                return Err(format!("{label} tối đa {hi}"));
            }
            P::R(n)
        }
        T::Bool => P::I((v.as_bool() == Some(true) || ["1", "true", "on"].contains(&text.as_str())) as i64),
        T::Date => {
            let d: String = text.chars().take(10).collect();
            if parse_date(&d).is_none() || d.len() != 10 {
                return Err(format!("{label} không phải ngày hợp lệ"));
            }
            P::S(d)
        }
        T::DateTime => P::S(norm_datetime(&text).map_err(|e| e.to_string())?),
        T::Enum(tbl) => {
            if !tbl.iter().any(|(c, _)| *c == text) {
                return Err(format!("{label} không hợp lệ"));
            }
            P::S(text)
        }
        T::OneOf(list) => {
            if !list.contains(&text.as_str()) {
                return Err(format!("{label} không hợp lệ"));
            }
            P::S(text)
        }
    };
    Ok(Some((key, p)))
}

/// Lỗi 400 kèm `details` theo từng trường (cùng dạng `validate` của Node).
pub(crate) fn validate(body: &Value, schema: &[Field], partial: bool) -> R<Data> {
    parse_fields(body, schema, partial).map_err(|first| {
        let details: serde_json::Map<String, Value> = schema.iter().filter_map(|f| parse_fields(body, std::slice::from_ref(f), partial).err().map(|m| (f.0.to_string(), json!(m)))).collect();
        (StatusCode::BAD_REQUEST, axum::Json(json!({ "error": first, "details": details }))).into_response()
    })
}

// ── SQL: tham số, ghi trong giao dịch ─────────────────────────────────────────────────────────
type Q<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>;
fn bind<'q>(mut q: Q<'q>, ps: &[P]) -> Q<'q> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::R(r) => q.bind(*r),
            P::S(x) => q.bind(x.clone()),
            P::N => q.bind(Option::<i64>::None),
        };
    }
    q
}
pub(crate) async fn exec(db: &SqlitePool, sql: &str, ps: &[P]) -> R<u64> {
    bind(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(db).await.map(|r| r.rows_affected()).map_err(db_err)
}
pub(crate) async fn tx_exec(c: &mut SqliteConnection, sql: &str, ps: &[P]) -> R<u64> {
    bind(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(c).await.map(|r| r.rows_affected()).map_err(db_err)
}
fn insert_sql(table: &str, cols: &[(&str, P)]) -> (String, Vec<P>) {
    let names = cols.iter().map(|(k, _)| *k).collect::<Vec<_>>().join(", ");
    let marks = vec!["?"; cols.len()].join(",");
    (format!("INSERT INTO {table} ({names}) VALUES ({marks})"), cols.iter().map(|(_, v)| v.clone()).collect())
}
pub(crate) async fn tx_insert(c: &mut SqliteConnection, table: &str, cols: &[(&str, P)]) -> R<i64> {
    let (sql, ps) = insert_sql(table, cols);
    let row = bind(sqlx::query(sqlx::AssertSqlSafe(format!("{sql} RETURNING id"))), &ps).fetch_one(c).await.map_err(db_err)?;
    Ok(row.try_get::<i64, _>(0).unwrap_or(0))
}
pub(crate) async fn insert(db: &SqlitePool, table: &str, cols: &[(&str, P)]) -> R<i64> {
    let mut c = db.acquire().await.map_err(db_err)?;
    tx_insert(&mut c, table, cols).await
}
fn update_sql(table: &str, id: i64, cols: &[(&str, P)]) -> (String, Vec<P>) {
    let sets = cols.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", ");
    let mut ps: Vec<P> = cols.iter().map(|(_, v)| v.clone()).collect();
    ps.push(P::I(id));
    (format!("UPDATE {table} SET {sets} WHERE id = ?"), ps)
}
pub(crate) async fn update(db: &SqlitePool, table: &str, id: i64, cols: &[(&str, P)]) -> R<()> {
    let (sql, ps) = update_sql(table, id, cols);
    exec(db, &sql, &ps).await.map(|_| ())
}
pub(crate) async fn tx_update(c: &mut SqliteConnection, table: &str, id: i64, cols: &[(&str, P)]) -> R<()> {
    let (sql, ps) = update_sql(table, id, cols);
    tx_exec(c, &sql, &ps).await.map(|_| ())
}
pub(crate) async fn begin(db: &SqlitePool) -> R<sqlx::Transaction<'static, sqlx::Sqlite>> {
    db.begin().await.map_err(db_err)
}
pub(crate) async fn commit(tx: sqlx::Transaction<'static, sqlx::Sqlite>) -> R<()> {
    tx.commit().await.map_err(db_err)
}

// ── dịch vụ ───────────────────────────────────────────────────────────────────────────────────
pub(crate) struct Access {
    pub role: Option<String>,
    pub view: bool,
    pub config: bool,
    pub candidates: bool,
    pub manage_candidates: bool,
    pub secretary: bool,
    pub all_sheets: bool,
    pub score: bool,
}
/// Thay họ tên ứng viên bằng mã trong một kết quả JSON (chấm điểm ẩn danh). Đối tượng có `id`/`candidate_id`
/// khớp được gắn đúng mã kể cả khi trùng tên; chuỗi tự do chứa tên chỉ còn “Thí sinh”.
pub(crate) fn mask_names(v: &mut Value, names: &[(i64, String)]) {
    match v {
        Value::Object(o) => {
            let id = o.get("candidate_id").or_else(|| o.get("id")).and_then(Value::as_i64);
            if let Some((id, name)) = names.iter().find(|(i, n)| Some(*i) == id && o.get("full_name").and_then(Value::as_str) == Some(n)) {
                let _ = name;
                o.insert("full_name".into(), json!(format!("Thí sinh {id:04}")));
                for k in ["birth_date", "gender", "address", "school", "major", "qualification", "note", "phone", "email", "cccd"] {
                    if o.contains_key(k) {
                        o.insert(k.into(), Value::Null);
                    }
                }
            }
            o.values_mut().for_each(|x| mask_names(x, names));
        }
        Value::Array(a) => a.iter_mut().for_each(|x| mask_names(x, names)),
        Value::String(s) => {
            for (_, n) in names.iter().filter(|(_, n)| !n.is_empty()) {
                if s.contains(n.as_str()) {
                    *s = s.replace(n.as_str(), "Thí sinh");
                }
            }
        }
        _ => {}
    }
}
impl RecruitService {
    /// Danh sách (mã, họ tên) phải che với người này: đợt bật chấm ẩn danh, người xem không quản lý hồ sơ,
    /// và còn vòng chấm phiếu chưa chốt.
    pub(crate) async fn hidden_names(&self, u: &User, cid: i64) -> Option<Vec<(i64, String)>> {
        if self.has_manage(u) {
            return None;
        }
        let open = count(&self.db, "SELECT 1 FROM rc_campaigns k WHERE k.id = ? AND k.anonymous_scoring = 1 AND EXISTS (SELECT 1 FROM rc_rounds r WHERE r.campaign_id = k.id AND r.deleted_at IS NULL AND r.scoring = 'sheet' AND r.locked_at IS NULL)", &[P::I(cid)]).await;
        if open == 0 {
            return None;
        }
        Some(all(&self.db, "SELECT id, full_name FROM rc_candidates WHERE campaign_id = ?", &[P::I(cid)]).await.iter().map(|r| (r["id"].as_i64().unwrap_or(0), r["full_name"].as_str().unwrap_or("").to_string())).collect())
    }
    pub(crate) async fn masked(&self, u: &User, cid: i64, mut v: Value) -> Value {
        if let Some(n) = self.hidden_names(u, cid).await {
            mask_names(&mut v, &n);
        }
        v
    }
}
/// Cột chốt vòng / chấm ẩn danh chưa dùng thì không xuất hiện trong phản hồi (giữ hình dạng cũ).
pub(crate) fn without_unused(mut v: Value) -> Value {
    if let Some(o) = v.as_object_mut() {
        // Thông tin phê duyệt trả riêng trong khối `approval` (chỉ khi bật tính năng).
        o.remove("approved_at");
        o.remove("approved_by");
        for k in ["locked_at", "locked_by", "anonymous_scoring"] {
            if o.get(k).is_some_and(|x| x.is_null() || x.as_i64() == Some(0)) {
                o.remove(k);
            }
        }
    }
    v
}
impl Access {
    pub fn json(&self) -> Value {
        json!({ "role": self.role, "view": self.view, "config": self.config, "candidates": self.candidates, "manageCandidates": self.manage_candidates,
                "secretary": self.secretary, "allSheets": self.all_sheets, "score": self.score })
    }
}

#[derive(Clone)]
pub struct RecruitService {
    pub(crate) db: SqlitePool,
}

impl RecruitService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    // ── cấu hình ──
    pub(crate) async fn setting(&self, key: &str) -> Option<Value> {
        let r = one(&self.db, "SELECT value FROM settings WHERE key = ?", &[s(key)]).await?;
        let raw = vs(&r, "value");
        serde_json::from_str(&raw).ok().or(Some(Value::String(raw)))
    }
    pub(crate) async fn setting_str(&self, key: &str) -> String {
        match self.setting(key).await {
            Some(Value::String(x)) => x,
            _ => String::new(),
        }
    }
    pub(crate) async fn set_setting(&self, key: &str, v: &Value, uid: i64) -> R<()> {
        exec(&self.db, "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[s(key), s(v.to_string()), t(), P::I(uid)]).await.map(|_| ())
    }
    pub(crate) async fn cfg(&self) -> Value {
        let mut out = default_cfg();
        if let (Some(Value::Object(x)), Value::Object(o)) = (self.setting("recruit.config").await, &mut out) {
            o.extend(x);
        }
        out
    }
    pub(crate) async fn priorities(&self) -> Vec<Value> {
        match self.setting("recruit.priorities").await {
            Some(Value::Array(a)) if !a.is_empty() => a,
            _ => default_priorities().as_array().cloned().unwrap_or_default(),
        }
    }
    pub(crate) async fn templates(&self) -> Value {
        let saved = self.setting("recruit.templates").await.unwrap_or(Value::Null);
        let mut out = Map::new();
        for (k, def) in default_templates().as_object().cloned().unwrap_or_default() {
            let mut m = def.as_object().cloned().unwrap_or_default();
            if let Some(o) = saved.get(&k).and_then(|x| x.as_object()) {
                m.extend(o.clone());
            }
            out.insert(k, Value::Object(m));
        }
        Value::Object(out)
    }
    pub(crate) async fn table_exists(&self, name: &str) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[s(name)]).await > 0
    }

    // ── quyền ──
    /// Quyền dữ liệu ứng viên: kiểm ĐÚNG mã quyền, quản trị hệ thống `*` không tự có.
    pub(crate) fn has_manage(&self, u: &User) -> bool {
        u.perms.iter().any(|p| p == PERM_MANAGE)
    }
    pub(crate) fn can_admin(&self, u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub(crate) async fn director_id(&self) -> Option<i64> {
        if let Some(v) = self.setting("org.director_user_id").await {
            if let Some(i) = v.as_i64().or_else(|| v.as_str().and_then(|x| x.parse().ok())).filter(|i| *i != 0) {
                return Some(i);
            }
        }
        one(&self.db, "SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' AND u.deleted_at IS NULL ORDER BY u.id LIMIT 1", &[]).await.map(|r| vi(&r, "id"))
    }
    pub(crate) async fn is_leader(&self, u: &User) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'director'", &[P::I(u.id)]).await > 0
            || self.director_id().await == Some(u.id)
    }
    pub(crate) async fn can_view(&self, u: &User) -> bool {
        u.can(PERM_VIEW) || self.can_admin(u) || self.is_leader(u).await
    }
    pub(crate) async fn council_role(&self, uid: i64, cid: i64) -> Option<String> {
        one(&self.db, "SELECT role FROM rc_council WHERE campaign_id = ? AND user_id = ?", &[P::I(cid), P::I(uid)]).await.map(|r| vs(&r, "role"))
    }
    pub(crate) async fn council_campaign_ids(&self, uid: i64) -> Vec<i64> {
        all(&self.db, "SELECT c.campaign_id FROM rc_council c JOIN rc_campaigns k ON k.id = c.campaign_id WHERE c.user_id = ? AND k.deleted_at IS NULL", &[P::I(uid)])
            .await.iter().map(|r| vi(r, "campaign_id")).collect()
    }
    pub(crate) async fn access(&self, u: &User, cid: i64) -> Access {
        let role = self.council_role(u.id, cid).await;
        let manage = self.has_manage(u);
        let r = role.as_deref();
        Access {
            view: self.can_view(u).await || r.is_some(),
            config: self.can_admin(u),
            candidates: manage || r.is_some(),
            manage_candidates: manage,
            secretary: manage || r == Some("secretary"),
            all_sheets: manage || matches!(r, Some("chair" | "vice_chair" | "secretary")),
            score: r.is_some(),
            role,
        }
    }
    pub(crate) fn request_dept_ids(&self, u: &User) -> Vec<i64> {
        let mut v = u.managed_dept_ids.clone();
        if u.is_manager {
            v.extend(u.department_id);
        }
        v.sort();
        v.dedup();
        v
    }
    /// Người có đúng quyền `recruit.manage` qua vai trò (không gồm admin '*').
    pub(crate) async fn managers(&self) -> Vec<i64> {
        all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &[s(PERM_MANAGE)])
            .await.iter().map(|r| vi(r, "id")).collect()
    }

    // ── đọc ──
    async fn row(&self, table: &str, id: i64) -> Option<Value> {
        one(&self.db, &format!("SELECT * FROM {table} WHERE id = ? AND deleted_at IS NULL"), &[P::I(id)]).await.map(without_unused)
    }
    pub(crate) async fn plan(&self, id: i64) -> Option<Value> {
        self.row("rc_plans", id).await
    }
    pub(crate) async fn campaign(&self, id: i64) -> Option<Value> {
        self.row("rc_campaigns", id).await
    }
    pub(crate) async fn candidate(&self, id: i64) -> Option<Value> {
        self.row("rc_candidates", id).await
    }
    pub(crate) async fn round(&self, id: i64) -> Option<Value> {
        self.row("rc_rounds", id).await
    }
    pub(crate) async fn rounds(&self, cid: i64) -> Vec<Value> {
        all(&self.db, "SELECT * FROM rc_rounds WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY seq, id", &[P::I(cid)]).await.into_iter().map(without_unused).collect()
    }
    pub(crate) async fn criteria(&self, rid: i64) -> Vec<Value> {
        all(&self.db, "SELECT * FROM rc_criteria WHERE round_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(rid)]).await
    }
    pub(crate) async fn positions_of(&self, cid: i64) -> Vec<Value> {
        all(&self.db, "SELECT p.*, d.name AS department_name, (SELECT COUNT(*) FROM rc_candidates x WHERE x.cpos_id = p.id AND x.deleted_at IS NULL) AS candidate_count FROM rc_campaign_positions p LEFT JOIN departments d ON d.id = p.department_id WHERE p.campaign_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id", &[P::I(cid)]).await
    }
    pub(crate) async fn council(&self, cid: i64) -> Vec<Value> {
        all(&self.db, "SELECT c.user_id, c.role, c.note, u.full_name, u.title, d.name AS department_name FROM rc_council c JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id WHERE c.campaign_id = ? ORDER BY CASE c.role WHEN 'chair' THEN 0 WHEN 'vice_chair' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.full_name", &[P::I(cid)]).await
    }
    pub(crate) async fn final_round(&self, cid: i64) -> Option<Value> {
        let rs = self.rounds(cid).await;
        rs.iter().find(|r| vi(r, "is_final") != 0).or_else(|| rs.last()).cloned()
    }
    pub(crate) async fn result_of(&self, cand: i64, rid: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM rc_round_results WHERE candidate_id = ? AND round_id = ?", &[P::I(cand), P::I(rid)]).await
    }
    pub(crate) async fn name_of(&self, id: Option<i64>) -> Option<String> {
        let i = id.filter(|i| *i != 0)?;
        one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "full_name"))
    }

    // ── ghi phụ: lịch sử, nhật ký, thông báo ──
    pub(crate) async fn hist(&self, campaign: Option<i64>, cand: Option<i64>, uid: i64, action: &str, text: &str) {
        let _ = exec(&self.db, "INSERT INTO rc_history (campaign_id, candidate_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[pi(campaign), pi(cand), P::I(uid), s(action), s(text.chars().take(500).collect::<String>()), t()]).await;
    }
    pub(crate) async fn audit(&self, uid: i64, action: &str, entity: &str, eid: Option<i64>, summary: &str) {
        let _ = exec(&self.db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(uid), s(action), s(entity), pi(eid), s(summary.chars().take(500).collect::<String>()), t()]).await;
    }
    pub(crate) async fn notify(&self, to: &[i64], kind: &str, title: &str, body: Option<&str>, link: &str, entity: &str, eid: i64, actor: i64, include_actor: bool) -> usize {
        let mut seen = HashSet::new();
        let mut n = 0;
        for &u in to {
            if u == 0 || (u == actor && !include_actor) || !seen.insert(u) {
                continue;
            }
            let ok = exec(&self.db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)",
                &[P::I(u), s(kind), s(title.chars().take(300).collect::<String>()), ps_(body.map(|b| b.chars().take(1000).collect::<String>()).as_deref()), s(link), s(entity), P::I(eid), P::I(actor), t()]).await;
            n += ok.is_ok() as usize;
        }
        n
    }

    // ── tổng hợp điểm, xét trúng tuyển ──
    /// Điểm vòng = trung bình cộng tổng điểm các phiếu đã nộp.
    pub(crate) async fn aggregate_round(&self, round: &Value, uid: i64) -> R<i64> {
        if vs(round, "scoring") != "sheet" {
            return Ok(0);
        }
        let rid = vi(round, "id");
        let cands = all(&self.db, "SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq >= ?", &[P::I(vi(round, "campaign_id")), P::I(vi(round, "seq"))]).await;
        let mut updated = 0;
        for c in cands {
            let cid = vi(&c, "id");
            let sheets = all(&self.db, "SELECT total FROM rc_scores WHERE candidate_id = ? AND round_id = ? AND status = 'submitted'", &[P::I(cid), P::I(rid)]).await;
            if sheets.is_empty() {
                continue;
            }
            let avg = round2(sheets.iter().map(|x| vf(x, "total")).sum::<f64>() / sheets.len() as f64);
            let passed = avg >= vf(round, "pass_score");
            exec(&self.db, "INSERT INTO rc_round_results (candidate_id, round_id, score, passed, sheets, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(candidate_id, round_id) DO UPDATE SET score = excluded.score, passed = excluded.passed, sheets = excluded.sheets, decided_by = excluded.decided_by, decided_at = excluded.decided_at",
                &[P::I(cid), P::I(rid), P::R(avg), P::I(passed as i64), P::I(sheets.len() as i64), P::I(uid), t()]).await?;
            updated += 1;
        }
        Ok(updated)
    }
    /// Đạt thì sang vòng kế tiếp, không đạt thì loại.
    pub(crate) async fn advance_round(&self, round: &Value, uid: i64) -> R<Value> {
        let (camp, rid, seq, rname) = (vi(round, "campaign_id"), vi(round, "id"), vi(round, "seq"), vs(round, "name"));
        let next = self.rounds(camp).await.into_iter().find(|r| vi(r, "seq") > seq);
        let reason = one(&self.db, "SELECT id FROM rc_reject_reasons WHERE name = 'Kết quả vòng không đạt yêu cầu' AND deleted_at IS NULL", &[]).await.map(|r| vi(&r, "id"));
        let cands = all(&self.db, "SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq = ?", &[P::I(camp), P::I(seq)]).await;
        let mut plan = Vec::new();
        let (mut advanced, mut rejected, mut pending) = (0, 0, 0);
        for c in cands {
            let id = vi(&c, "id");
            match self.result_of(id, rid).await.and_then(|r| vo(&r, "passed")) {
                None => pending += 1,
                Some(p) => plan.push((id, p != 0)),
            }
        }
        let mut tx = begin(&self.db).await?;
        let mut logs = Vec::new();
        for (id, passed) in plan {
            if passed {
                if let Some(n) = &next {
                    tx_update(&mut tx, "rc_candidates", id, &[("round_seq", P::I(vi(n, "seq"))), ("updated_at", t())]).await?;
                    logs.push((id, "advance", format!("chuyển sang {}", vs(n, "name"))));
                    advanced += 1;
                }
            } else {
                tx_update(&mut tx, "rc_candidates", id, &[("status", s("rejected")), ("reject_reason_id", pi(reason)), ("reject_note", s(format!("Không đạt {rname}"))), ("rejected_round", P::I(seq)), ("rejected_at", t()), ("rejected_by", P::I(uid)), ("updated_at", t())]).await?;
                logs.push((id, "reject", format!("không đạt {rname}")));
                rejected += 1;
            }
        }
        commit(tx).await?;
        for (id, action, text) in logs {
            self.hist(Some(camp), Some(id), uid, action, &text).await;
        }
        Ok(json!({ "advanced": advanced, "rejected": rejected, "pending": pending }))
    }
    /// Điểm vòng cuối + điểm ưu tiên, xếp theo chỉ tiêu từng vị trí; đồng điểm ở chỉ tiêu cuối → `tie`.
    pub(crate) async fn finalize(&self, campaign: &Value, uid: i64) -> R<Vec<Value>> {
        let camp = vi(campaign, "id");
        let fr = self.final_round(camp).await.ok_or_else(|| bad("Đợt tuyển dụng chưa có vòng xét chọn"))?;
        self.aggregate_round(&fr, uid).await?;
        let use_priority = vs(campaign, "method") != "hdld" || self.cfg().await["priority_for_hdld"].as_bool() == Some(true);
        let prios = self.priorities().await;
        let mut ops: Vec<(i64, Vec<(&'static str, P)>)> = Vec::new();
        let mut summary = Vec::new();
        for pos in self.positions_of(camp).await {
            let list = all(&self.db, "SELECT * FROM rc_candidates WHERE campaign_id = ? AND cpos_id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(camp), P::I(vi(&pos, "id"))]).await;
            let mut scored: Vec<(i64, f64, f64)> = Vec::new(); // (id, điểm, tổng)
            for cand in list {
                let res = if vi(&cand, "round_seq") >= vi(&fr, "seq") { self.result_of(vi(&cand, "id"), vi(&fr, "id")).await } else { None };
                let score = res.as_ref().and_then(|r| vof(r, "score"));
                let code = vs(&cand, "priority_code");
                let pts = if use_priority { prios.iter().find(|p| vs(p, "code") == code).map_or(0.0, |p| vf(p, "points")) } else { 0.0 };
                let eligible = score.is_some_and(|x| if vs(&fr, "scoring") == "pass_fail" { res.as_ref().and_then(|r| vo(r, "passed")) == Some(1) } else { x >= vf(&fr, "pass_score") });
                let total = score.map(|x| round2(x + pts));
                let note = if eligible { P::N } else if score.is_none() { s("Chưa có kết quả vòng cuối") } else { s("Điểm vòng cuối dưới mức tối thiểu") };
                ops.push((vi(&cand, "id"), vec![("final_score", score.map_or(P::N, P::R)), ("priority_points", P::R(pts)), ("total_score", total.map_or(P::N, P::R)), ("result", s("not_passed")), ("result_note", note)]));
                if eligible {
                    scored.push((vi(&cand, "id"), score.unwrap_or(0.0), total.unwrap_or(0.0)));
                }
            }
            scored.sort_by(|a, b| b.2.total_cmp(&a.2).then(b.1.total_cmp(&a.1)));
            for (i, x) in scored.iter().enumerate() {
                ops.push((x.0, vec![("rank_no", P::I(i as i64 + 1))]));
            }
            let quota = vi(&pos, "quota");
            let (mut passed, mut ties) = (0i64, 0i64);
            if quota > 0 && !scored.is_empty() {
                let cut = scored[(quota as usize).min(scored.len()) - 1];
                let above: Vec<_> = scored.iter().filter(|x| x.2 > cut.2 || (x.2 == cut.2 && x.1 > cut.1)).collect();
                let tied: Vec<_> = scored.iter().filter(|x| x.2 == cut.2 && x.1 == cut.1).collect();
                for x in &above {
                    ops.push((x.0, vec![("result", s("passed"))]));
                    passed += 1;
                }
                if (above.len() + tied.len()) as i64 <= quota {
                    for x in &tied {
                        ops.push((x.0, vec![("result", s("passed"))]));
                        passed += 1;
                    }
                } else {
                    for x in &tied {
                        ops.push((x.0, vec![("result", s("tie")), ("result_note", s(format!("Đồng tổng điểm và điểm vòng cuối; còn {} chỉ tiêu cho {} người", quota - above.len() as i64, tied.len())))]));
                        ties += 1;
                    }
                }
            }
            summary.push(json!({ "position": vs(&pos, "position_name"), "quota": quota, "eligible": scored.len(), "passed": passed, "ties": ties }));
        }
        let mut tx = begin(&self.db).await?;
        tx_exec(&mut tx, "UPDATE rc_candidates SET final_score = NULL, priority_points = NULL, total_score = NULL, rank_no = NULL, result = NULL, result_note = NULL WHERE campaign_id = ? AND deleted_at IS NULL", &[P::I(camp)]).await?;
        for (id, cols) in &ops {
            tx_update(&mut tx, "rc_candidates", *id, cols).await?;
        }
        tx_update(&mut tx, "rc_campaigns", camp, &[("status", s("finalized")), ("finalized_at", t()), ("finalized_by", P::I(uid)), ("updated_at", t())]).await?;
        commit(tx).await?;
        let text = summary.iter().map(|x| {
            let ties = vi(x, "ties");
            format!("{} {}/{}{}", vs(x, "position"), vi(x, "passed"), vi(x, "quota"), if ties > 0 { format!(", {ties} đồng điểm") } else { String::new() })
        }).collect::<Vec<_>>().join("; ");
        self.hist(Some(camp), None, uid, "finalize", &format!("xác định kết quả: {text}")).await;
        Ok(summary)
    }

    // ── trùng hồ sơ ──
    pub(crate) async fn find_duplicates(&self, camp: i64, full_name: &str, birth: &str, phone: &str, email: &str, exclude: i64) -> Vec<Value> {
        let norm = |x: &str| crate::tables_svc::unaccent(x).split_whitespace().collect::<Vec<_>>().join(" ");
        let digits = |x: &str| x.chars().filter(char::is_ascii_digit).collect::<String>();
        let name = norm(full_name);
        let ph = digits(phone);
        let tail = if ph.len() >= 8 { ph[ph.len() - 8..].to_string() } else { String::new() };
        let email = email.trim().to_lowercase();
        let rows = all(&self.db, "SELECT x.id, x.campaign_id, x.full_name, x.birth_date, x.phone, x.email, k.title AS campaign_title FROM rc_candidates x JOIN rc_campaigns k ON k.id = x.campaign_id WHERE x.deleted_at IS NULL AND x.anonymized_at IS NULL AND x.id <> ? AND (lower(x.email) = ? OR x.birth_date = ? OR x.phone LIKE ?)",
            &[P::I(exclude), if email.is_empty() { P::N } else { s(email.clone()) }, if birth.is_empty() { P::N } else { s(birth) }, if tail.is_empty() { P::N } else { s(format!("%{tail}%")) }]).await;
        rows.iter().filter_map(|x| {
            let mut reasons = Vec::new();
            if !email.is_empty() && vs(x, "email").to_lowercase() == email {
                reasons.push("trùng email");
            }
            if !tail.is_empty() && digits(&vs(x, "phone")).ends_with(&tail) {
                reasons.push("trùng số điện thoại");
            }
            if !birth.is_empty() && vs(x, "birth_date") == birth && norm(&vs(x, "full_name")) == name {
                reasons.push("trùng họ tên và ngày sinh");
            }
            (!reasons.is_empty()).then(|| json!({ "id": x["id"], "campaign_id": x["campaign_id"], "campaign_title": x["campaign_title"], "full_name": x["full_name"], "same_campaign": vi(x, "campaign_id") == camp, "reasons": reasons }))
        }).collect()
    }
    pub(crate) async fn duplicates_of(&self, x: &Value) -> Vec<Value> {
        self.find_duplicates(vi(x, "campaign_id"), &vs(x, "full_name"), &vs(x, "birth_date"), &vs(x, "phone"), &vs(x, "email"), vi(x, "id")).await
    }

    // ── thư điện tử (xếp hàng đợi; Node gửi nền) ──
    pub(crate) async fn mail_configured(&self) -> bool {
        let from = self.setting_str("mail.from_addr").await;
        let from = if from.is_empty() { Some(self.setting_str("mail.user").await).filter(|x| email_ok(x)).unwrap_or_default() } else { from };
        !self.setting_str("mail.host").await.is_empty() && !from.is_empty()
    }
    pub(crate) async fn mail_candidate(&self, kind: &str, campaign: &Value, cand: &Value, extra: &[(&str, String)]) -> bool {
        let to = vs(cand, "email").trim().to_string();
        if !self.mail_configured().await || !email_ok(&to) || to.len() > 200 || !vs(cand, "anonymized_at").is_empty() {
            return false;
        }
        let cfg = self.cfg().await;
        let pos = one(&self.db, "SELECT position_name FROM rc_campaign_positions WHERE id = ?", &[pi(vo(cand, "cpos_id"))]).await;
        let org = self.setting_str("org.name").await;
        let text_of = |v: &Value| match v { Value::String(x) => x.clone(), Value::Number(n) => num(n.as_f64().unwrap_or(0.0)), _ => String::new() };
        let mut vars: Vec<(&str, String)> = vec![
            ("ho_ten", vs(cand, "full_name")), ("dot_tuyen_dung", vs(campaign, "title")), ("vi_tri", pos.map(|p| vs(&p, "position_name")).unwrap_or_default()),
            ("co_quan", if org.is_empty() { platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH.into() } else { org }),
            ("dien_thoai", text_of(&cfg["contact_phone"])), ("han_hoan_thien", text_of(&cfg["complete_days"])), ("thoi_han_luu", text_of(&cfg["retention_months"])),
            ("ngay_thong_bao", fmt_d(&now_str())), ("tong_diem", vof(cand, "total_score").map(|x| num(x).replace('.', ",")).unwrap_or_default()),
        ];
        vars.extend(extra.iter().map(|(k, v)| (*k, v.clone())));
        let tpl = self.templates().await;
        let fill = |x: String| vars.iter().fold(x, |acc, (k, v)| acc.replace(&format!("{{{{{k}}}}}"), v));
        let subject: String = fill(vs(&tpl[kind], "subject")).replace(['\r', '\n'], " ").chars().take(250).collect();
        let body = fill(vs(&tpl[kind], "body"));
        let esc = |x: &str| x.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
        let html = body.split("\n\n").map(|p| format!("<p>{}</p>", esc(p).replace('\n', "<br>"))).collect::<String>();
        exec(&self.db, "INSERT INTO email_queue (to_addr, user_id, kind, priority, subject, body_text, body_html, status, attempts, created_at) VALUES (?, NULL, ?, 0, ?, ?, ?, 'pending', 0, ?)",
            &[s(to), s(format!("recruit.{kind}")), s(subject), s(body), s(html), t()]).await.is_ok()
    }

    // ── ẩn danh khi hết hạn lưu ──
    pub(crate) async fn retention_due(&self) -> Vec<i64> {
        let months = self.cfg().await["retention_months"].as_i64().filter(|m| *m > 0).unwrap_or(12);
        let now = local_now();
        let total = now.year() as i64 * 12 + now.month() as i64 - 1 - months;
        let month = time::Month::try_from((total.rem_euclid(12) + 1) as u8).unwrap_or(time::Month::January);
        let year = total.div_euclid(12) as i32;
        let cut = now.replace_day(1).and_then(|d| d.replace_year(year)).and_then(|d| d.replace_month(month))
            .and_then(|d| d.replace_day(now.day().min(month.length(year)))).unwrap_or(now);
        all(&self.db, "SELECT x.id FROM rc_candidates x JOIN rc_campaigns k ON k.id = x.campaign_id WHERE x.deleted_at IS NULL AND x.anonymized_at IS NULL AND x.hired_user_id IS NULL AND (x.result IS NULL OR x.result <> 'passed') AND COALESCE(k.announced_at, k.cancelled_at, k.closed_at) IS NOT NULL AND COALESCE(k.announced_at, k.cancelled_at, k.closed_at) < ?", &[s(fmt_dt(cut))])
            .await.iter().map(|r| vi(r, "id")).collect()
    }
    pub(crate) async fn anonymize(&self, ids: &[i64], uid: i64) -> R<usize> {
        let upload = std::path::PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()));
        for &id in ids {
            let files = all(&self.db, "SELECT id, stored_path FROM files WHERE entity = 'rc_candidate' AND entity_id = ? AND deleted_at IS NULL", &[P::I(id)]).await;
            let mut tx = begin(&self.db).await?;
            for f in &files {
                tx_exec(&mut tx, "UPDATE files SET deleted_at = ?, deleted_by = ?, original_name = 'tep-da-xoa' WHERE id = ?", &[t(), P::I(uid), P::I(vi(f, "id"))]).await?;
            }
            tx_exec(&mut tx, "UPDATE rc_candidates SET full_name = ?, birth_date = NULL, phone = NULL, email = NULL, address = NULL, school = NULL, note = NULL, reject_note = NULL, result_note = NULL, anonymized_at = ?, updated_at = ? WHERE id = ?", &[s(format!("Ứng viên ẩn danh #{id}")), t(), t(), P::I(id)]).await?;
            tx_exec(&mut tx, "UPDATE rc_scores SET comment = NULL WHERE candidate_id = ?", &[P::I(id)]).await?;
            tx_exec(&mut tx, "UPDATE rc_history SET text = '(đã ẩn danh)' WHERE candidate_id = ?", &[P::I(id)]).await?;
            commit(tx).await?;
            for f in &files {
                let rel = vs(f, "stored_path");
                if !rel.is_empty() && !rel.contains("..") {
                    let _ = tokio::fs::remove_file(upload.join(rel)).await;
                }
            }
        }
        Ok(ids.len())
    }

    // ── phiếu chấm cần chấm ──
    pub(crate) async fn pending_sheets(&self, uid: i64, limit: i64) -> Vec<Value> {
        all(&self.db, "SELECT DISTINCT x.id AS candidate_id, x.full_name, s.round_id, r.name AS round_name, k.id AS campaign_id, k.title AS campaign_title, s.start_at, s.id AS schedule_id FROM rc_schedule_graders g JOIN rc_schedules s ON s.id = g.schedule_id AND s.deleted_at IS NULL JOIN rc_rounds r ON r.id = s.round_id AND r.deleted_at IS NULL AND r.scoring = 'sheet' JOIN rc_campaigns k ON k.id = s.campaign_id AND k.deleted_at IS NULL AND k.status IN ('open','in_progress') JOIN rc_schedule_candidates sc ON sc.schedule_id = s.id JOIN rc_candidates x ON x.id = sc.candidate_id AND x.deleted_at IS NULL AND x.status = 'active' AND x.round_seq = r.seq WHERE g.user_id = ? AND EXISTS (SELECT 1 FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = g.user_id) AND NOT EXISTS (SELECT 1 FROM rc_scores sc2 WHERE sc2.candidate_id = x.id AND sc2.round_id = r.id AND sc2.grader_id = g.user_id AND sc2.status = 'submitted') ORDER BY s.start_at, x.full_name LIMIT ?",
            &[P::I(uid), P::I(limit)]).await
    }

    // ── gieo quyền, danh mục ──
    pub async fn seed(&self) -> Result<(), sqlx::Error> {
        for (code, name) in [
            (PERM_VIEW, "Xem kế hoạch, đợt tuyển dụng và báo cáo tổng hợp (không gồm hồ sơ ứng viên)"),
            (PERM_MANAGE, "Quản lý tuyển dụng: kế hoạch, đợt, hội đồng, hồ sơ ứng viên, kết quả, chuyển người trúng tuyển (Phòng HCTH)"),
        ] {
            sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'recruit', ?)").bind(code).bind(name).execute(&self.db).await?;
        }
        for (role, perms) in [("director", vec![PERM_VIEW]), ("manager", vec![PERM_VIEW]), ("hr", vec![PERM_VIEW, PERM_MANAGE])] {
            for p in perms {
                sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(&self.db).await?;
            }
        }
        let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM rc_reject_reasons").fetch_one(&self.db).await?;
        if n == 0 {
            for (i, name) in DEFAULT_REASONS.iter().enumerate() {
                sqlx::query("INSERT INTO rc_reject_reasons (name, active, sort_order, created_at, updated_at) VALUES (?, 1, ?, ?, ?)")
                    .bind(*name).bind(i as i64).bind(now_str()).bind(now_str()).execute(&self.db).await?;
            }
        }
        Ok(())
    }
}

pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    RecruitService::new(db.clone()).seed().await
}

// ── thực thể per-object ───────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy)]
enum Kind {
    Candidate,
    Campaign,
    Plan,
}
struct Entity {
    svc: RecruitService,
    kind: Kind,
}
impl Entity {
    async fn campaign_of(&self, id: i64) -> Option<Value> {
        let cid = match self.kind {
            Kind::Candidate => vi(&self.svc.candidate(id).await?, "campaign_id"),
            _ => id,
        };
        self.svc.campaign(cid).await
    }
}
#[async_trait]
impl EntityAccess for Entity {
    async fn can_view(&self, u: &User, id: i64) -> bool {
        if let Kind::Plan = self.kind {
            return self.svc.can_view(u).await;
        }
        let Some(c) = self.campaign_of(id).await else { return false };
        let a = self.svc.access(u, vi(&c, "id")).await;
        match self.kind {
            // Tệp hồ sơ lộ danh tính: chặn khi đang chấm ẩn danh.
            Kind::Candidate => a.candidates && self.svc.hidden_names(u, vi(&c, "id")).await.is_none(),
            _ => a.view,
        }
    }
    async fn can_comment(&self, u: &User, id: i64) -> bool {
        match self.kind {
            Kind::Campaign => self.svc.campaign(id).await.is_some() && (self.svc.can_admin(u) || self.svc.council_role(u.id, id).await.is_some()),
            _ => false,
        }
    }
    async fn can_attach(&self, u: &User, id: i64) -> bool {
        match self.kind {
            Kind::Candidate => self.campaign_of(id).await.is_some_and(|c| self.svc.has_manage(u) && !["closed", "cancelled"].contains(&vs(&c, "status").as_str())),
            Kind::Campaign => self.svc.campaign(id).await.is_some() && self.svc.can_admin(u),
            Kind::Plan => self.svc.can_admin(u),
        }
    }
}
pub fn entities(svc: RecruitService) -> Vec<(&'static str, Arc<dyn EntityAccess>)> {
    [("rc_candidate", Kind::Candidate), ("rc_campaign", Kind::Campaign), ("rc_plan", Kind::Plan)]
        .into_iter()
        .map(|(n, kind)| (n, Arc::new(Entity { svc: svc.clone(), kind }) as Arc<dyn EntityAccess>))
        .collect()
}

pub fn routes_with(svc: RecruitService) -> Router<crate::AppState> {
    use campaign as c;
    use plan as p;
    Router::new()
        .route("/api/recruit/meta", get(p::meta))
        .route("/api/recruit/counts", get(p::counts))
        .route("/api/recruit/settings", get(p::get_settings).put(p::put_settings))
        .route("/api/recruit/reasons", get(p::reasons).post(p::create_reason))
        .route("/api/recruit/reasons/{id}", put(p::update_reason).delete(p::delete_reason))
        .route("/api/recruit/plans", get(p::list_plans).post(p::create_plan))
        .route("/api/recruit/plans/{id}", get(p::get_plan).put(p::update_plan).delete(p::delete_plan))
        .route("/api/recruit/plans/{id}/items", post(p::add_item))
        .route("/api/recruit/plans/{id}/items/{iid}", put(p::update_item).delete(p::delete_item))
        .route("/api/recruit/plans/{id}/submit", post(p::submit_plan))
        .route("/api/recruit/plans/{id}/approve", post(p::approve_plan))
        .route("/api/recruit/plans/{id}/reject", post(p::reject_plan))
        .route("/api/recruit/plans/{id}/export", get(p::export_plan))
        .route("/api/recruit/requests", get(p::list_requests).post(p::create_request))
        .route("/api/recruit/requests/{id}", get(p::get_request).put(p::update_request))
        .route("/api/recruit/requests/{id}/cancel", post(p::cancel_request))
        .route("/api/recruit/requests/{id}/approve", post(p::approve_request))
        .route("/api/recruit/requests/{id}/reject", post(p::reject_request))
        .route("/api/recruit/requests/{id}/to-plan", post(p::request_to_plan))
        .route("/api/recruit/reports", get(p::reports))
        .route("/api/recruit/retention", get(p::retention))
        .route("/api/recruit/retention/run", post(p::retention_run))
        .route("/api/recruit/campaigns", get(c::list_campaigns).post(c::create_campaign))
        .route("/api/recruit/campaigns/{id}", get(c::get_campaign).put(c::update_campaign).delete(c::delete_campaign))
        .route("/api/recruit/campaigns/{id}/status", post(c::set_status))
        .route("/api/recruit/campaigns/{id}/positions", post(c::add_position))
        .route("/api/recruit/campaigns/{id}/positions/{pid}", put(c::update_position).delete(c::delete_position))
        .route("/api/recruit/campaigns/{id}/council", put(c::set_council))
        .route("/api/recruit/campaigns/{id}/rounds", post(c::add_round))
        .route("/api/recruit/campaigns/{id}/rounds/defaults", post(c::default_round_set))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}", put(c::update_round).delete(c::delete_round))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}/criteria", put(c::set_criteria))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}/scores", get(c::round_scores))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}/aggregate", post(c::aggregate))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}/advance", post(c::advance))
        .route("/api/recruit/campaigns/{id}/rounds/{rid}/lock", post(c::lock_round))
        .route("/api/recruit/campaigns/{id}/candidates", get(c::list_candidates).post(c::create_candidate))
        .route("/api/recruit/campaigns/{id}/import-template", get(c::import_template))
        .route("/api/recruit/campaigns/{id}/import", post(c::import).layer(DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/recruit/campaigns/{id}/schedules", get(c::list_schedules).post(c::create_schedule))
        .route("/api/recruit/campaigns/{id}/finalize", post(c::finalize))
        .route("/api/recruit/campaigns/{id}/result", get(c::result))
        .route("/api/recruit/campaigns/{id}/announce", post(c::announce))
        .route("/api/recruit/campaigns/{id}/approve-result", post(approval::approve))
        .route("/api/recruit/approval", get(approval::get_setting).put(approval::put_setting))
        .route("/api/recruit/candidates/{cid}", get(c::get_candidate).put(c::update_candidate).delete(c::delete_candidate))
        .route("/api/recruit/candidates/{cid}/move", post(c::move_candidate))
        .route("/api/recruit/candidates/{cid}/reject", post(c::reject_candidate))
        .route("/api/recruit/candidates/{cid}/pool", post(c::pool_mark))
        .route("/api/recruit/pool", get(c::pool_list))
        .route("/api/recruit/campaigns/{id}/candidates/from-pool", post(c::pool_import))
        .route("/api/recruit/candidates/{cid}/restore", post(c::restore_candidate))
        .route("/api/recruit/candidates/{cid}/rounds/{rid}/result", put(c::round_result))
        .route("/api/recruit/candidates/{cid}/rounds/{rid}/sheet", get(c::get_sheet).put(c::put_sheet))
        .route("/api/recruit/candidates/{cid}/decide", post(c::decide))
        .route("/api/recruit/candidates/{cid}/transfer", get(c::transfer_info).post(c::transfer))
        .route("/api/recruit/scores/{scid}/reopen", post(c::reopen_score))
        .route("/api/recruit/schedules/{sid}", get(c::get_schedule).put(c::update_schedule).delete(c::delete_schedule))
        .route("/api/recruit/schedules/{sid}/notify-council", post(c::notify_council))
        .route("/api/recruit/schedules/{sid}/invite", post(c::invite))
        .route("/api/recruit/scoring/mine", get(c::my_scoring))
        .route("/api/recruit/onboarding-templates", get(c::onboarding_templates))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cham_an_danh_che_ho_ten() {
        let names = vec![(5, "Người Mẫu".to_string()), (6, "Người Mẫu".to_string())];
        let mut v = json!({ "rows": [{ "id": 6, "full_name": "Người Mẫu", "school": "Trường X" }], "log": "nộp phiếu cho Người Mẫu", "graders": [{ "id": 5, "full_name": "Giám khảo" }] });
        mask_names(&mut v, &names);
        assert_eq!(v["rows"][0]["full_name"], "Thí sinh 0006", "trùng tên vẫn đúng mã");
        assert!(v["rows"][0]["school"].is_null());
        assert_eq!(v["log"], "nộp phiếu cho Thí sinh");
        assert_eq!(v["graders"][0]["full_name"], "Giám khảo", "người chấm không bị đổi tên");
    }

    fn user(id: i64, perms: &[&str]) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|p| p.to_string()).collect(), is_admin: perms.contains(&"*"), department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    /// Hồ sơ ứng viên: admin `*` KHÔNG vượt quyền; chỉ `recruit.manage` hoặc hội đồng của đúng đợt.
    #[tokio::test]
    async fn candidate_entity_denies_admin_allows_council() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO rc_campaigns (id, title, year, status) VALUES (1, 'đợt thử', 2026, 'open'), (2, 'đợt khác', 2026, 'open')",
            "INSERT INTO rc_candidates (id, campaign_id, full_name) VALUES (1, 1, 'ứng viên thử')",
            "INSERT INTO rc_council (campaign_id, user_id, role) VALUES (1, 7, 'member'), (2, 8, 'chair')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        let svc = RecruitService::new(db);
        let list = entities(svc.clone());
        let cand = &list.iter().find(|(n, _)| *n == "rc_candidate").unwrap().1;
        assert!(!cand.can_view(&user(1, &["*"]), 1).await);
        assert!(!cand.can_attach(&user(1, &["*"]), 1).await);
        assert!(cand.can_view(&user(7, &[]), 1).await);
        assert!(!cand.can_attach(&user(7, &[]), 1).await);
        assert!(!cand.can_view(&user(8, &[]), 1).await, "hội đồng đợt khác không được xem");
        assert!(cand.can_view(&user(2, &[PERM_MANAGE]), 1).await);
        let a = svc.access(&user(7, &[]), 1).await;
        assert!(a.candidates && !a.manage_candidates && !a.all_sheets);
    }
}
