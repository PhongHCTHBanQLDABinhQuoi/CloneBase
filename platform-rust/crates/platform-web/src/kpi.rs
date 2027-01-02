//! kpi — module ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG THEO HIỆU QUẢ CÔNG VIỆC (KPI), port từ Node `server/modules/kpi/`
//! (QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026). Dialect SQLite.
//!
//! Bộ tiêu chí (Mẫu 1A/1B) + danh mục hành vi vi phạm được xuất NGUYÊN VĂN từ `criteria.js` ra `kpi_data.json`
//! (nhúng lúc build) — không chép tay để khỏi lệch số liệu quy chế.
//!
//! Đã port đủ bề mặt API Node: kỳ/phiếu/vi phạm/kiến nghị (tệp này), tổng hợp quý, đồng nghiệp, trang "của tôi",
//! nhắc việc, đồng bộ vi phạm (`kpi/quarter.rs`), đánh giá năm + ma trận 9 ô (`kpi/annual.rs`), sản phẩm công việc
//! (`kpi/products.rs`). Kiểm quyền 2 lớp: per-request (`kpi.*`) + per-object (thực thể `kpi_evaluation`,
//! `kpi_violation`; admin KHÔNG xem phiếu của người khác nếu không có quyền xem/quản lý).
//! Còn chuyển tiếp Node: nhập danh mục sản phẩm từ Excel. Tác vụ nhắc 08:00 vẫn do Node chạy trên cùng app.db.
//! Mọi thay đổi dữ liệu phát sự kiện `kpi.*` qua cầu A3.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::auth::AuthUser;
use crate::meetings::series::Calendar;
use crate::AppState;
use crate::meetings::{add_days, bad, conflict, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out, R};
use async_trait::async_trait;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use platform_core::cau_hinh;
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sqlx::sqlite::SqliteRow;
use sqlx::{Column, Row, SqlitePool};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

pub const PERM_MANAGE: &str = "kpi.manage";
pub const PERM_APPROVE: &str = "kpi.approve";
pub const PERM_VIEW_ALL: &str = "kpi.view_all";
pub const PERM_RECORD: &str = "kpi.violations.record";

const STEPS: [&str; 5] = ["draft", "submitted", "dept_reviewed", "hr_reviewed", "approved"];
/// Người có thẩm quyền đánh giá phiếu của Giám đốc.
pub(crate) struct ThamQuyen {
    /// Cách ghi ngắn trong câu thông báo.
    pub chu_tich: String,
    /// Ghi chú trên phiếu (mặc định khớp `AUTHORITY_NOTE_DIRECTOR` của Node).
    pub ghi_chu: String,
}
const ROMAN: [&str; 5] = ["", "I", "II", "III", "IV"];

pub fn status_label(s: &str, phong: &str) -> String {
    let chu = match s {
        "draft" => "Chưa nộp — cá nhân tự đánh giá",
        "submitted" => "Chờ trưởng phòng nhận xét",
        "dept_reviewed" => return format!("Chờ {phong} rà soát, tổng hợp"),
        "hr_reviewed" => "Chờ Giám đốc phê duyệt",
        "approved" => "Đã phê duyệt, công bố",
        _ => "",
    };
    chu.to_string()
}

// ═══ Dữ liệu quy chế (từ kpi_data.json) ═══════════════════════════════════════════════════════
#[derive(Deserialize, Clone, Debug)]
pub struct Level {
    pub value: f64,
    #[serde(default)]
    pub min: f64,
}
#[derive(Deserialize, Clone, Debug)]
pub struct Crit {
    pub key: String,
    pub group: String,
    #[serde(default)]
    pub no: String,
    pub max: f64,
    #[serde(rename = "type", default)]
    pub ctype: String,
    #[serde(default)]
    pub levels: Vec<Level>,
    #[serde(default)]
    pub auto: Option<String>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct Form {
    pub code: String,
    pub criteria: Vec<Crit>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct CatItem {
    pub code: String,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(rename = "target1B", default)]
    pub target_1b: Option<String>,
    #[serde(default)]
    pub points: Value,
    #[serde(rename = "p1B", default)]
    pub p_1b: Option<f64>,
    #[serde(default)]
    pub min: bool,
    #[serde(default)]
    pub choose: Option<Value>,
    #[serde(default)]
    pub counter: Option<String>,
    #[serde(rename = "counterWeight", default)]
    pub counter_weight: Option<f64>,
    #[serde(default)]
    pub criticism: bool,
    #[serde(default)]
    pub reminder: bool,
    #[serde(default)]
    pub discipline: bool,
    #[serde(rename = "noCriterion", default)]
    pub no_criterion: bool,
    #[serde(default)]
    pub section: String,
    #[serde(rename = "ref", default)]
    pub reference: String,
}
#[derive(Deserialize, Clone, Debug)]
pub struct RankDef {
    pub min: f64,
    pub tntt: i64,
}
#[derive(Deserialize, Clone, Debug)]
pub struct Rules {
    #[serde(rename = "extraDeductionCapPerMonth")]
    pub extra_cap: f64,
    #[serde(rename = "demoteLate30Times")]
    pub demote_late30: f64,
    #[serde(rename = "demoteUnpaidDays")]
    pub demote_unpaid: f64,
    #[serde(rename = "demoteFlagAbsences")]
    pub demote_flag: f64,
    #[serde(rename = "appealWorkingDays")]
    pub appeal_days: i64,
}
#[derive(Deserialize)]
pub struct Data {
    pub current_version: String,
    pub forms: HashMap<String, Form>,
    pub catalog: Vec<CatItem>,
    pub ranks: HashMap<String, RankDef>,
    pub rank_order: Vec<String>,
    pub rules: Rules,
}
static DATA: OnceLock<Data> = OnceLock::new();
static NGUON: OnceLock<String> = OnceLock::new();
static RAW: &str = include_str!("kpi_data.json");

/// Tệp quy chế RIÊNG của cơ quan, nếu cơ quan đã nạp: `<DATA_DIR>/kpi-quy-che.json`.
///
/// Vì sao lại là tệp chứ không phải một khóa trong `settings`: bộ tiêu chí là hàng trăm KB và được
/// đọc ở 22 chỗ trong mã dưới dạng `&'static` — đọc CSDL ở mỗi chỗ sẽ phải sửa cả 22 chỗ và làm
/// chậm mọi phiếu. Mỗi cơ quan chạy MỘT TIẾN TRÌNH riêng (quyết 31/12/2026), nên nạp tệp rồi khởi
/// động lại tiến trình của cơ quan đó là cách gọn và an toàn hơn đổi nóng giữa chừng: không có
/// phiếu nào đang chấm dở bị đổi thang điểm dưới chân.
pub(crate) fn tep_quy_che() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("DATA_DIR").unwrap_or_else(|_| "../data".to_string()))
        .join("kpi-quy-che.json")
}
/// Quy chế đang dùng: của cơ quan nếu nạp được, nếu không thì bản mặc định nhúng lúc build.
///
/// Tệp hỏng thì KHÔNG để hệ thống chết: quay về bản mặc định và ghi rõ lý do vào `nguon_quy_che()`,
/// để người quản trị thấy ngay trên màn hình cấu hình thay vì đoán.
pub fn data() -> &'static Data {
    DATA.get_or_init(|| {
        let tep = tep_quy_che();
        match std::fs::read_to_string(&tep) {
            Ok(noi_dung) => match serde_json::from_str::<Data>(&noi_dung) {
                Ok(d) => {
                    let _ = NGUON.set(format!("cơ quan ({})", tep.display()));
                    return d;
                }
                Err(e) => {
                    let _ = NGUON.set(format!("mặc định — tệp quy chế của cơ quan KHÔNG đọc được: {e}"));
                    tracing::error!("kpi: tệp quy chế {} không hợp lệ ({e}) — dùng bản mặc định", tep.display());
                }
            },
            Err(_) => {
                let _ = NGUON.set("mặc định".to_string());
            }
        }
        serde_json::from_str(RAW).expect("kpi_data.json hợp lệ")
    })
}
/// Nguồn của quy chế đang dùng, để hiện trên màn hình cấu hình.
pub fn nguon_quy_che() -> String {
    data();
    NGUON.get().cloned().unwrap_or_else(|| "mặc định".to_string())
}
fn raw_json() -> Value {
    serde_json::from_str(RAW).unwrap_or(Value::Null)
}
pub fn get_form(code: &str) -> Option<&'static Form> {
    data().forms.get(code)
}
fn cat_item(code: &str) -> Option<&'static CatItem> {
    data().catalog.iter().find(|c| c.code == code)
}
pub fn is_form_1b(code: &str) -> bool {
    code.starts_with("1B")
}
pub fn form_code_for(job_group: Option<&str>, support_kind: Option<&str>) -> &'static str {
    match job_group {
        Some("leader") => "1A_LD",
        Some("support") => match support_kind {
            Some("driver") => "1B_LX",
            Some("guard") => "1B_BV",
            Some("janitor") => "1B_TV",
            _ => "1B_KHAC",
        },
        _ => "1A_CM",
    }
}
pub fn catalog_applies(item: &CatItem, form_code: &str) -> bool {
    match item.scope.as_str() {
        "common" | "all" => true,
        "1A" => !is_form_1b(form_code),
        "LD" => form_code == "1A_LD",
        "CM" => form_code == "1A_CM",
        "1B" => is_form_1b(form_code),
        _ => false,
    }
}
pub struct Resolved {
    pub criterion_key: Option<String>,
    pub points: f64,
}
/// Xác định tiêu chí bị trừ + mức trừ/lần của một hành vi đối với một mẫu phiếu (Err = thông điệp 400).
pub fn resolve_violation(code: &str, form_code: &str, crit_key: Option<&str>, points: Option<f64>) -> Result<Resolved, String> {
    let item = cat_item(code).ok_or("Hành vi vi phạm không có trong danh mục")?;
    if !catalog_applies(item, form_code) {
        return Err("Hành vi này không áp dụng cho mẫu phiếu của người bị ghi nhận".into());
    }
    let f = get_form(form_code).ok_or("Không xác định được mẫu phiếu")?;
    if item.no_criterion {
        return Ok(Resolved { criterion_key: None, points: 0.0 });
    }
    let key: Option<String> = if let Some(ch) = &item.choose {
        let k = crit_key.unwrap_or("");
        let c = f.criteria.iter().find(|x| x.key == k);
        let want = ch.as_str().unwrap_or("*");
        match c {
            Some(c) if want == "*" || c.group == want => Some(k.to_string()),
            _ => return Err("Cần chọn tiêu chí bị trừ điểm phù hợp với hành vi".into()),
        }
    } else if is_form_1b(form_code) {
        item.target_1b.clone()
    } else {
        item.target.clone()
    };
    let crit = key.as_deref().and_then(|k| f.criteria.iter().find(|x| x.key == k)).ok_or("Tiêu chí bị trừ không có trong mẫu phiếu của người này")?;
    let mut pts = if is_form_1b(form_code) && item.p_1b.is_some() {
        item.p_1b.unwrap_or(0.0)
    } else if item.points.as_str() == Some("full") {
        crit.max
    } else {
        item.points.as_f64().unwrap_or(0.0)
    };
    if item.min || item.code == "khac" {
        match points {
            Some(p) => {
                if p < pts {
                    return Err(format!("Mức trừ tối thiểu của hành vi này là {} điểm/lần", fmt_num(pts)));
                }
                if p > crit.max {
                    return Err(format!("Mức trừ không vượt quá điểm tối đa của tiêu chí ({})", fmt_num(crit.max)));
                }
                pts = p;
            }
            None if item.code == "khac" => return Err("Cần nhập mức điểm trừ/lần cho hành vi khác".into()),
            None => {}
        }
    }
    if !is_half_step(pts) {
        return Err("Mức điểm trừ phải là bội số của 0,5".into());
    }
    Ok(Resolved { criterion_key: key, points: pts })
}

// ═══ Tính điểm THUẦN (khớp scoring.js) ════════════════════════════════════════════════════════
pub fn round2(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    // Khắc phục sai số dấu phẩy động như Node: toPrecision(12) rồi làm tròn 2 chữ số.
    let p: f64 = format!("{:.11e}", x * 100.0).parse().unwrap_or(x * 100.0);
    p.round() / 100.0
}
pub fn is_half_step(v: f64) -> bool {
    v.is_finite() && (v * 2.0 - (v * 2.0).round()).abs() < 1e-9
}
pub fn fmt_num(n: f64) -> String {
    let s = format!("{}", round2(n));
    s.replace('.', ",")
}
pub fn rank_from_score(score: f64) -> &'static str {
    let r = &data().ranks;
    if score >= r["HTXS"].min {
        "HTXS"
    } else if score >= r["HTT"].min {
        "HTT"
    } else if score >= r["HT"].min {
        "HT"
    } else {
        "KHT"
    }
}
fn rank_index(r: &str) -> usize {
    data().rank_order.iter().position(|x| x == r).unwrap_or(0)
}
pub fn lower_rank(r: &str) -> String {
    data().rank_order[rank_index(r).saturating_sub(1)].clone()
}
pub fn tntt_rate(r: &str) -> i64 {
    data().ranks.get(r).map(|x| x.tntt).unwrap_or(0)
}
pub fn rank_label(r: &str) -> &'static str {
    match r {
        "HTXS" => "Hoàn thành xuất sắc nhiệm vụ",
        "HTT" => "Hoàn thành tốt nhiệm vụ",
        "HT" => "Hoàn thành nhiệm vụ",
        "KHT" => "Không hoàn thành nhiệm vụ",
        _ => "",
    }
}
/// Kiểm tra điểm nhập cho một tiêu chí. None = hợp lệ.
pub fn check_score(c: &Crit, v: f64) -> Option<String> {
    if !v.is_finite() {
        return Some(format!("Tiêu chí {}: điểm không hợp lệ", c.no));
    }
    if c.ctype == "level" {
        if !c.levels.iter().any(|l| (l.value - v).abs() < 1e-9) {
            let vals: Vec<String> = c.levels.iter().map(|l| fmt_num(l.value)).collect();
            return Some(format!("Tiêu chí {}: chỉ được chọn 01 mức ({} điểm)", c.no, vals.join(" / ")));
        }
        return None;
    }
    if v < 0.0 || v > c.max {
        return Some(format!("Tiêu chí {}: điểm phải từ 0 đến {}", c.no, fmt_num(c.max)));
    }
    if !is_half_step(v) {
        return Some(format!("Tiêu chí {}: chỉ được chấm điểm lẻ đến 0,5", c.no));
    }
    None
}

#[derive(Clone, Debug)]
pub struct ViolIn {
    pub id: i64,
    pub date: String,
    pub criterion_key: Option<String>,
    pub points: f64,
    pub times: f64,
    pub excused: bool,
}
pub struct Deductions {
    pub by_criterion: HashMap<String, f64>,
    pub extra_raw: f64,
    pub extra: f64,
    pub discarded: f64,
    pub per_violation: Vec<Value>,
}
/// Áp trừ điểm của MỘT người trong MỘT tháng (HD Điều 3). Phần vượt nhóm I → trừ bổ sung (≤ cap/tháng).
pub fn apply_deductions(criteria: &[Crit], violations: &[ViolIn]) -> Deductions {
    let cap = data().rules.extra_cap;
    let mut used: HashMap<String, f64> = criteria.iter().map(|c| (c.key.clone(), 0.0)).collect();
    let mut list: Vec<&ViolIn> = violations.iter().filter(|v| !v.excused && v.criterion_key.is_some()).collect();
    list.sort_by(|a, b| a.date.cmp(&b.date).then(a.id.cmp(&b.id)));
    let (mut extra_raw, mut extra, mut discarded) = (0.0, 0.0, 0.0);
    let mut per = vec![];
    for v in list {
        let Some(c) = criteria.iter().find(|c| Some(&c.key) == v.criterion_key.as_ref()) else { continue };
        let amount = round2(v.points.max(0.0) * v.times.max(0.0));
        let u = used[&c.key];
        let room = round2((c.max - u).max(0.0));
        let applied = round2(amount.min(room));
        used.insert(c.key.clone(), round2(u + applied));
        let over = round2(amount - applied);
        let mut ex = 0.0;
        if over > 0.0 {
            if c.group == "I" {
                extra_raw = round2(extra_raw + over);
                ex = round2(over.min(cap - extra).max(0.0));
                extra = round2(extra + ex);
            } else {
                discarded = round2(discarded + over);
            }
        }
        per.push(json!({"id": v.id, "criterion_key": c.key, "group": c.group, "amount": amount, "applied": applied, "overflow": over, "extra": ex}));
    }
    Deductions { by_criterion: used, extra_raw, extra, discarded, per_violation: per }
}

#[derive(Clone, Debug)]
pub struct FlagIn {
    pub code: String,
    pub times: f64,
    pub excused: bool,
    pub criticism: bool,
    pub reminder: bool,
    pub discipline: bool,
    pub demote: bool,
    pub label: String,
    pub date: String,
}
#[derive(Debug, Clone)]
pub struct Flags {
    pub late30: f64,
    pub unpaid: f64,
    pub flag: f64,
    pub criticisms: i64,
    pub reminders: i64,
    pub discipline: bool,
    pub demote: bool,
    pub demote_reasons: Vec<String>,
    pub demote_late30: bool,
}
impl Flags {
    pub fn to_json(&self) -> Value {
        json!({"late30": self.late30, "unpaid": self.unpaid, "flag": self.flag, "criticisms": self.criticisms, "reminders": self.reminders,
               "discipline": self.discipline, "demote": self.demote, "demoteReasons": self.demote_reasons, "demoteLate30": self.demote_late30})
    }
}
/// Căn cứ điều chỉnh xếp loại trong THÁNG (hạ bậc không cộng dồn — HD Điều 4.1.a).
pub fn month_flags(violations: &[FlagIn]) -> Flags {
    let (mut late30, mut unpaid, mut flag, mut crit, mut rem, mut disc) = (0.0, 0.0, 0.0, 0i64, 0i64, false);
    let mut manual: Vec<&FlagIn> = vec![];
    for v in violations.iter().filter(|v| !v.excused) {
        let item = cat_item(&v.code);
        let counter = item.and_then(|i| i.counter.as_deref()).unwrap_or("");
        match counter {
            "late30" => late30 += v.times,
            "unpaid" => unpaid = round2(unpaid + v.times * item.and_then(|i| i.counter_weight).unwrap_or(1.0)),
            "flag" => flag += v.times,
            _ => {}
        }
        if v.criticism {
            crit += (v.times as i64).max(1);
        }
        if v.reminder {
            rem += (v.times as i64).max(1);
        }
        disc |= v.discipline;
        if v.demote {
            manual.push(v);
        }
    }
    let r = &data().rules;
    let mut reasons = vec![];
    let demote_late30 = late30 >= r.demote_late30;
    if demote_late30 {
        reasons.push(format!("Đi muộn/về sớm từ 30 phút trở lên {} lần trong tháng (từ 05 lần) — HD Điều 4.1.a(i)", late30));
    }
    if unpaid >= r.demote_unpaid {
        reasons.push(format!("Nghỉ không phép {} ngày làm việc trong tháng (từ 05 ngày) — HD Điều 4.1.a(ii)", fmt_num(unpaid)));
    }
    if flag >= r.demote_flag {
        reasons.push(format!("Vắng Lễ chào cờ đầu tuần {} lần trong tháng (từ 03 lần) — HD Điều 4.1.a(iii)", flag));
    }
    for v in manual {
        let lb = if v.label.is_empty() { &v.code } else { &v.label };
        reasons.push(format!("Giám đốc quyết định hạ 01 bậc: {lb}{}", if v.date.is_empty() { String::new() } else { format!(" (ngày {})", v.date) }));
    }
    Flags { late30, unpaid, flag, criticisms: crit, reminders: rem, discipline: disc, demote: !reasons.is_empty(), demote_reasons: reasons, demote_late30 }
}

pub struct ColCalc {
    pub items: Map<String, Value>,
    pub groups: [f64; 3],
    pub total: f64,
    pub extra: f64,
    pub official: f64,
    pub complete: bool,
    pub missing: Vec<String>,
}
fn gidx(g: &str) -> usize {
    match g {
        "I" => 0,
        "II" => 1,
        _ => 2,
    }
}
/// Điểm từng tiêu chí = min(điểm nhập, tối đa − đã trừ theo sổ vi phạm), không âm.
pub fn compute_column(criteria: &[Crit], scores: &Map<String, Value>, deducted: &HashMap<String, f64>, extra: f64) -> ColCalc {
    let mut items = Map::new();
    let (mut groups, mut total, mut missing) = ([0.0; 3], 0.0, vec![]);
    for c in criteria {
        let cap = round2((c.max - deducted.get(&c.key).copied().unwrap_or(0.0)).max(0.0));
        let raw = scores.get(&c.key).and_then(|v| v.as_f64());
        let mut eff = None;
        match raw {
            None => missing.push(c.key.clone()),
            Some(r) => {
                let e = round2(r.min(cap).max(0.0));
                total = round2(total + e);
                groups[gidx(&c.group)] = round2(groups[gidx(&c.group)] + e);
                eff = Some(e);
            }
        }
        items.insert(c.key.clone(), json!({"entered": raw, "cap": cap, "effective": eff, "capped": raw.map(|r| r > cap).unwrap_or(false)}));
    }
    let ex = round2(extra);
    ColCalc { items, groups, total, extra: ex, official: round2((total - ex).max(0.0)), complete: missing.is_empty(), missing }
}
#[derive(Debug, Clone)]
pub struct Class {
    pub base_rank: Option<String>,
    pub rank: Option<String>,
    pub reasons: Vec<String>,
    pub tntt: i64,
    pub demoted: bool,
}
impl Class {
    pub fn to_json(&self) -> Value {
        json!({"baseRank": self.base_rank, "rank": self.rank, "reasons": self.reasons, "tntt": self.tntt, "demoted": self.demoted})
    }
}
pub struct ClassIn<'a> {
    pub score: f64,
    pub criticisms: i64,
    pub criticisms_quarter: Option<i64>,
    pub discipline: bool,
    pub demote: bool,
    pub demote_reason: Option<String>,
    pub override_rank: Option<&'a str>,
}
/// Xếp loại (Quy chế Điều 8): bậc theo điểm → giới hạn (phê bình/kỷ luật) → hạ 01 bậc → quyết định của người có thẩm quyền (chỉ ≤ kết quả tính).
pub fn classify(i: &ClassIn) -> Class {
    let base = rank_from_score(i.score).to_string();
    let mut rank = base.clone();
    let mut reasons = vec![];
    let cq = i.criticisms_quarter.unwrap_or(0).max(i.criticisms);
    let mut demoted = false;
    if i.discipline {
        if rank != "KHT" {
            reasons.push("Bị kỷ luật, khởi tố, tạm giữ, tạm giam → Không hoàn thành nhiệm vụ (Quy chế Điều 8 khoản 4)".to_string());
        }
        rank = "KHT".into();
    } else {
        if cq >= 2 && rank_index(&rank) > rank_index("HT") {
            reasons.push(format!("Có {cq} văn bản phê bình trong quý → không được xếp loại Hoàn thành tốt nhiệm vụ trở lên (Quy chế Điều 8 khoản 3)"));
            rank = "HT".into();
        } else if i.criticisms >= 1 && rank == "HTXS" {
            reasons.push("Có văn bản phê bình → không được xếp loại Hoàn thành xuất sắc nhiệm vụ (Quy chế Điều 8 khoản 3)".to_string());
            rank = "HTT".into();
        }
        if i.demote {
            let r2 = lower_rank(&rank);
            demoted = true;
            let base_reason = i.demote_reason.clone().unwrap_or_else(|| "Hạ 01 bậc xếp loại".into());
            reasons.push(if r2 != rank { format!("{base_reason}: {} → {}", rank_label(&rank), rank_label(&r2)) } else { format!("{base_reason} (đã ở mức thấp nhất)") });
            rank = r2;
        }
    }
    if let Some(o) = i.override_rank {
        if data().ranks.contains_key(o) && rank_index(o) < rank_index(&rank) {
            reasons.push(format!("Người có thẩm quyền quyết định xếp loại: {}", rank_label(o)));
            rank = o.to_string();
        }
    }
    let tntt = tntt_rate(&rank);
    Class { base_rank: Some(base), rank: Some(rank), reasons, tntt, demoted }
}

#[derive(Clone, Debug, Default)]
pub struct MonthIn {
    pub month: i64,
    pub score: Option<f64>,
    pub demoted: bool,
    pub demote_late30: bool,
    pub criticisms: i64,
    pub discipline: bool,
}
/// Tổng hợp quý (HD Điều 7): bình quân các tháng đã duyệt (làm tròn 2 chữ số) → xếp loại; tháng hạ bậc → quý hạ 01 bậc.
pub fn quarter_summary(months: &[MonthIn], override_rank: Option<&str>, phong: &str) -> Value {
    let valid: Vec<f64> = months.iter().filter_map(|m| m.score).collect();
    let criticisms: i64 = months.iter().map(|m| m.criticisms).sum();
    let discipline = months.iter().any(|m| m.discipline);
    let demoted_months: Vec<i64> = months.iter().filter(|m| m.demoted).map(|m| m.month).collect();
    if valid.is_empty() {
        return json!({"average": null, "sum": null, "monthsCount": 0, "criticisms": criticisms, "discipline": discipline, "demotedMonths": demoted_months,
            "baseRank": null, "rank": null, "reasons": [], "tntt": 0, "demoted": false, "notes": ["Chưa có kết quả đánh giá tháng nào được phê duyệt"]});
    }
    let sum = round2(valid.iter().sum());
    let avg = round2(sum / valid.len() as f64);
    let mut notes = vec![];
    if valid.len() < 3 {
        notes.push(format!("Chỉ có {}/3 tháng có kết quả được phê duyệt — điểm bình quân tạm tính trên số tháng có kết quả; {phong} báo cáo Giám đốc quyết định (HD Điều 7 khoản 4.c)", valid.len()));
    }
    if months.iter().filter(|m| m.demote_late30).count() >= 2 {
        notes.push(format!("Có từ 02 tháng trở lên bị hạ bậc do đi muộn/về sớm → {phong} báo cáo Giám đốc xem xét, tổ chức kiểm điểm, nhắc nhở bằng văn bản (HD Điều 4.1.a(i))"));
    }
    let demote_reason = if demoted_months.is_empty() {
        None
    } else {
        Some(format!("Trong quý có tháng bị hạ 01 bậc (tháng {}) → kết quả quý hạ tương ứng 01 bậc (HD Điều 7 khoản 4.a)", demoted_months.iter().map(|m| m.to_string()).collect::<Vec<_>>().join(", ")))
    };
    let cls = classify(&ClassIn { score: avg, criticisms, criticisms_quarter: Some(criticisms), discipline, demote: !demoted_months.is_empty(), demote_reason, override_rank });
    json!({"average": avg, "sum": sum, "monthsCount": valid.len(), "criticisms": criticisms, "discipline": discipline, "demotedMonths": demoted_months,
           "baseRank": cls.base_rank, "rank": cls.rank, "reasons": cls.reasons, "tntt": cls.tntt, "demoted": cls.demoted, "notes": notes})
}

/// Mức điểm ứng với tỷ lệ: mức đầu tiên (xếp theo `min` giảm dần) mà tỷ lệ đạt.
fn level_for(levels: &[Level], rate: f64) -> Option<f64> {
    let mut l: Vec<&Level> = levels.iter().collect();
    l.sort_by(|a, b| b.min.total_cmp(&a.min));
    l.iter().find(|x| rate >= x.min).or(l.last()).map(|x| x.value)
}
/// Gợi ý một tiêu chí nhóm III từ thống kê Công việc (khớp `suggestFromTaskStats`).
pub fn suggest_from_stats(c: &Crit, auto: &str, stats: Option<&Value>) -> Value {
    let Some(s) = stats else { return json!({"value": null, "note": "Chưa có dữ liệu từ module Công việc"}) };
    let total = vi(s, "total");
    if total == 0 {
        return json!({"value": null, "note": "Không có công việc có hạn hoàn thành trong kỳ — người chấm căn cứ kế hoạch công việc tháng đã được phê duyệt (HD Điều 6)"});
    }
    let pct = |k: &str| s[k].as_f64().map(|x| format!("{}%", fmt_num(x))).unwrap_or_else(|| "—".into());
    let lv = |k: &str| s[k].as_f64().and_then(|r| level_for(&c.levels, r));
    let (done, on_time) = (vi(s, "completed"), vi(s, "onTime"));
    match auto {
        "so_luong" => json!({"value": lv("completionRate"), "rate": s["completionRate"], "note": format!("Hoàn thành {done}/{total} công việc ({})", pct("completionRate"))}),
        "tien_do" => json!({"value": lv("onTimeRate"), "rate": s["onTimeRate"], "note": format!("Bảo đảm tiến độ {on_time}/{total} công việc ({})", pct("onTimeRate"))}),
        "chat_luong" if s["qualityRate"].is_null() => json!({"value": null, "note": "Chưa có công việc hoàn thành được người giao xác nhận chất lượng"}),
        "chat_luong" => {
            let base = if vi(s, "qualityRated") > 0 { vi(s, "qualityRated") } else { done };
            json!({"value": lv("qualityRate"), "rate": s["qualityRate"], "note": format!("Chất lượng đạt {}/{base} công việc được xác nhận ({}) — do Thủ trưởng trực tiếp xác nhận", vi(s, "qualityOk"), pct("qualityRate"))})
        }
        _ => {
            let late = total - on_time;
            if vi(s, "early") == 0 {
                json!({"value": 0, "rate": s["earlyRate"], "note": "Không có nhiệm vụ hoàn thành vượt tiến độ → không tính điểm nội dung này (HD Điều 5 khoản 1.đ)"})
            } else if vf(s, "earlyRate") > 20.0 && late == 0 && vi(s, "overdueOpen") == 0 {
                let q = if vi(s, "qualityRated") > 0 && vi(s, "qualityOk") < vi(s, "qualityRated") { " Lưu ý: còn công việc chất lượng “Không đạt” — đối chiếu điều kiện Quy chế Điều 6 khoản 2.c." } else { "" };
                json!({"value": c.max, "rate": s["earlyRate"], "note": format!("Tỷ lệ hoàn thành vượt tiến độ {} (> 20%), không có việc chậm tiến độ → điểm tối đa.{q}", pct("earlyRate"))})
            } else {
                let tail = if late > 0 { format!("; còn {late} việc chưa hoàn thành đúng hạn") } else { String::new() };
                json!({"value": null, "rate": s["earlyRate"], "note": format!("Tỷ lệ vượt tiến độ {}{tail} → Giám đốc xem xét, quyết định mức điểm (Quy chế Điều 6 khoản 2.c; HD Điều 5 khoản 1.đ)", pct("earlyRate"))})
            }
        }
    }
}

// ── Ngày tháng (thuần) ──
pub fn quarter_of_month(m: i64) -> i64 {
    (m - 1) / 3 + 1
}
fn last_day(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        _ => 28,
    }
}
pub fn month_range(y: i64, m: i64) -> (String, String) {
    (format!("{y}-{m:02}-01"), format!("{y}-{m:02}-{:02}", last_day(y, m)))
}
pub fn quarter_range(y: i64, q: i64) -> (String, String) {
    let (m1, m3) = ((q - 1) * 3 + 1, (q - 1) * 3 + 3);
    (format!("{y}-{m1:02}-01"), format!("{y}-{m3:02}-{:02}", last_day(y, m3)))
}
pub fn period_name(kind: &str, y: i64, m: Option<i64>, q: i64) -> String {
    if kind == "month" { format!("Tháng {:02}/{y}", m.unwrap_or(1)) } else { format!("Quý {}/{y}", ROMAN[q.clamp(1, 4) as usize]) }
}
fn fmt_date(s: &str) -> String {
    if s.len() >= 10 { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) } else { String::new() }
}

// ═══ Truy cập dữ liệu ═════════════════════════════════════════════════════════════════════════
fn row_json(r: &SqliteRow) -> Value {
    let mut m = Map::new();
    for (i, c) in r.columns().iter().enumerate() {
        let v = if let Ok(x) = r.try_get::<Option<i64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else if let Ok(x) = r.try_get::<Option<String>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else if let Ok(x) = r.try_get::<Option<f64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else {
            Value::Null
        };
        m.insert(c.name().to_string(), v);
    }
    Value::Object(m)
}
#[derive(Clone)]
pub enum Arg {
    I(i64),
    F(f64),
    S(String),
    Null,
}
impl From<i64> for Arg {
    fn from(v: i64) -> Self {
        Arg::I(v)
    }
}
impl From<f64> for Arg {
    fn from(v: f64) -> Self {
        Arg::F(v)
    }
}
impl From<&str> for Arg {
    fn from(v: &str) -> Self {
        Arg::S(v.into())
    }
}
impl From<String> for Arg {
    fn from(v: String) -> Self {
        Arg::S(v)
    }
}
impl From<Option<i64>> for Arg {
    fn from(v: Option<i64>) -> Self {
        v.map(Arg::I).unwrap_or(Arg::Null)
    }
}
impl From<Option<f64>> for Arg {
    fn from(v: Option<f64>) -> Self {
        v.map(Arg::F).unwrap_or(Arg::Null)
    }
}
impl From<Option<String>> for Arg {
    fn from(v: Option<String>) -> Self {
        v.map(Arg::S).unwrap_or(Arg::Null)
    }
}
macro_rules! a {
    ($($x:expr),* $(,)?) => { vec![$(Arg::from($x)),*] };
}
mod annual;
mod evidence;
mod products;
mod quarter;
mod util;
use util::{body, done};
type Q<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>;
fn bind_all<'q>(mut q: Q<'q>, args: &'q [Arg]) -> Q<'q> {
    for x in args {
        q = match x {
            Arg::I(i) => q.bind(*i),
            Arg::F(f) => q.bind(*f),
            Arg::S(s) => q.bind(s.as_str()),
            Arg::Null => q.bind(Option::<i64>::None),
        };
    }
    q
}
fn vi(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
}
fn vf(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0)
}
fn vs<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}
fn vopt(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
fn is_null(v: &Value, k: &str) -> bool {
    v.get(k).map(|x| x.is_null()).unwrap_or(true)
}
fn jcol(v: &Value, k: &str) -> Option<Map<String, Value>> {
    v.get(k).and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).and_then(|x| x.as_object().cloned())
}
fn jstr(m: &Map<String, Value>) -> String {
    Value::Object(m.clone()).to_string()
}
fn jbool(b: &Value, k: &str) -> Option<bool> {
    b.get(k).map(|v| v.as_bool().unwrap_or(v.as_i64().unwrap_or(0) != 0))
}
fn txt(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(|v| v.as_str()).map(|s| s.trim().to_string())
}
fn valid_date(s: &str) -> bool {
    s.len() == 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' && s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

#[derive(Clone)]
pub struct KpiService {
    pub db: SqlitePool,
}
impl KpiService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }
    async fn all(&self, sql: &str, args: &[Arg]) -> R<Vec<Value>> {
        let rows = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_all(&self.db).await.map_err(db_err)?;
        Ok(rows.iter().map(row_json).collect())
    }
    async fn one(&self, sql: &str, args: &[Arg]) -> R<Option<Value>> {
        let r = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_optional(&self.db).await.map_err(db_err)?;
        Ok(r.as_ref().map(row_json))
    }
    async fn exec(&self, sql: &str, args: &[Arg]) -> R<u64> {
        Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).execute(&self.db).await.map_err(db_err)?.rows_affected())
    }
    async fn val(&self, sql: &str, args: &[Arg]) -> R<i64> {
        let r = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_optional(&self.db).await.map_err(db_err)?;
        Ok(r.and_then(|r| r.try_get::<Option<i64>, _>(0).ok().flatten()).unwrap_or(0))
    }
    async fn insert_id(&self, sql: &str, args: &[Arg]) -> R<i64> {
        Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).execute(&self.db).await.map_err(db_err)?.last_insert_rowid())
    }

    // ── Quyền ──
    pub fn can(u: &User, p: &str) -> bool {
        u.can(p)
    }
    pub fn can_see_all(u: &User) -> bool {
        u.can(PERM_VIEW_ALL) || u.can(PERM_MANAGE) || u.can(PERM_APPROVE) || u.is_admin
    }
    async fn manages(&self, u: &User, target: i64) -> bool {
        if u.is_admin {
            return true;
        }
        match self.one("SELECT department_id, manager_id FROM users WHERE id = ?", &a![target]).await {
            Ok(Some(t)) => u.manages(vopt(&t, "department_id"), vopt(&t, "manager_id")),
            _ => false,
        }
    }
    /// Thứ tự: `kpi.director_authority` → suy từ `org.parent` → mặc định.
    pub(crate) async fn tham_quyen(&self) -> ThamQuyen {
        let db = &self.db;
        let rieng = cau_hinh::chuoi(db, "kpi.director_authority").await;
        let cap_tren = cau_hinh::da_doi(db, "org.parent", cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await;
        let chua_doi = rieng.is_none() && cap_tren.is_none() && cau_hinh::da_doi(db, "org.name", cau_hinh::TEN_CO_QUAN_MAC_DINH).await.is_none();
        let chu_tich = rieng.unwrap_or_else(|| match cap_tren {
            Some(p) if p.starts_with("Ủy ban nhân dân") || p.starts_with("UBND") => format!("Chủ tịch {}", p.replacen("Ủy ban nhân dân", "UBND", 1)),
            Some(p) => format!("Thủ trưởng {p}"),
            None => cau_hinh::THU_TRUONG_CAP_TREN_MAC_DINH.into(),
        });
        let day_du = if chua_doi { format!("{chu_tich} {}", cau_hinh::DIA_DANH_MAC_DINH) } else { chu_tich.clone() };
        let don_vi = cau_hinh::ten_ngan_rieng(db).await.filter(|s| s != cau_hinh::TEN_NGAN_MAC_DINH).unwrap_or_else(|| "Ban QLDA".into());
        let phong = cau_hinh::phong_hc(db).await;
        let ghi_chu = format!("Thẩm quyền đánh giá, xếp loại đối với Giám đốc {don_vi}: {day_du} (Quy chế Điều 5 khoản 1). Phiếu do Giám đốc tự đánh giá; {phong} tổng hợp hồ sơ, ghi nhận kết quả theo quyết định của {chu_tich}.");
        ThamQuyen { chu_tich, ghi_chu }
    }
    pub async fn director_id(&self) -> Option<i64> {
        if let Ok(Some(s)) = self.one("SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await {
            if let Ok(n) = vs(&s, "value").trim_matches('"').parse::<i64>() {
                if n > 0 {
                    return Some(n);
                }
            }
        }
        self.one("SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1", &[])
            .await
            .ok()
            .flatten()
            .map(|r| vi(&r, "id"))
    }
    async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        let u = self.one("SELECT department_id FROM users WHERE id = ?", &a![uid]).await.ok().flatten()?;
        let mut did = vopt(&u, "department_id");
        let mut guard = 0;
        while let Some(d) = did {
            let dep = self.one("SELECT head_user_id, deputy_user_id, parent_id FROM departments WHERE id = ?", &a![d]).await.ok().flatten()?;
            for k in ["head_user_id", "deputy_user_id"] {
                if let Some(h) = vopt(&dep, k) {
                    if h != uid {
                        return Some(h);
                    }
                }
            }
            did = vopt(&dep, "parent_id");
            guard += 1;
            if guard > 20 {
                break;
            }
        }
        None
    }
    /// Người nhận xét bước 2 (trưởng/phó phòng; nếu phòng không có thì lãnh đạo Ban phụ trách).
    pub async fn dept_reviewer_ids(&self, ev: &Value) -> Vec<i64> {
        if vi(ev, "is_director") != 0 {
            return vec![];
        }
        let uid = vi(ev, "user_id");
        let mut ids: Vec<i64> = vec![];
        if let Some(d) = vopt(ev, "department_id") {
            if let Ok(Some(dep)) = self.one("SELECT head_user_id, deputy_user_id, leader_user_id FROM departments WHERE id = ?", &a![d]).await {
                ids = ["head_user_id", "deputy_user_id"].iter().filter_map(|k| vopt(&dep, k)).filter(|x| *x != uid).collect();
                if ids.is_empty() {
                    if let Some(l) = vopt(&dep, "leader_user_id").filter(|x| *x != uid) {
                        ids.push(l);
                    }
                }
            }
        }
        if ids.is_empty() {
            if let Some(h) = self.dept_head_of(uid).await.filter(|x| *x != uid) {
                ids.push(h);
            }
        }
        if ids.is_empty() {
            if let Some(d) = self.director_id().await.filter(|x| *x != uid) {
                ids.push(d);
            }
        }
        ids.dedup();
        ids
    }
    pub async fn needs_dept_step(&self, ev: &Value) -> bool {
        vi(ev, "is_director") == 0 && !self.dept_reviewer_ids(ev).await.is_empty()
    }
    async fn can_dept_review(&self, u: &User, ev: &Value) -> bool {
        u.id != vi(ev, "user_id") && vi(ev, "is_director") == 0 && (u.is_admin || self.dept_reviewer_ids(ev).await.contains(&u.id) || self.manages(u, vi(ev, "user_id")).await)
    }
    fn can_hr(u: &User, ev: &Value) -> bool {
        u.id != vi(ev, "user_id") && u.can(PERM_MANAGE)
    }
    /// Bước 4: Giám đốc (kpi.approve). Phiếu của Giám đốc: Phòng HCTH ghi nhận kết quả do Chủ tịch UBND phường đánh giá.
    fn can_approve(u: &User, ev: &Value) -> bool {
        u.id != vi(ev, "user_id") && if vi(ev, "is_director") != 0 { u.can(PERM_MANAGE) } else { u.can(PERM_APPROVE) }
    }
    pub async fn can_view_eval(&self, u: &User, ev: &Value) -> bool {
        vi(ev, "user_id") == u.id || Self::can_see_all(u) || self.manages(u, vi(ev, "user_id")).await || self.dept_reviewer_ids(ev).await.contains(&u.id)
    }
    pub async fn can_record_for(&self, actor: &User, target: i64) -> bool {
        if target <= 0 {
            return false;
        }
        if actor.is_admin {
            return true;
        }
        if actor.id == target || !actor.can(PERM_RECORD) {
            return false;
        }
        actor.can(PERM_MANAGE) || self.manages(actor, target).await
    }
    pub fn can_decide_violation(a: &User) -> bool {
        a.is_admin || a.can(PERM_MANAGE) || a.can(PERM_APPROVE)
    }
    pub async fn can_view_violation(&self, u: &User, v: &Value) -> bool {
        vi(v, "user_id") == u.id || Self::can_see_all(u) || self.manages(u, vi(v, "user_id")).await || self.can_record_for(u, vi(v, "user_id")).await
    }

    // ── Kỳ / phiếu ──
    pub async fn get_period(&self, id: i64) -> R<Option<Value>> {
        self.one("SELECT * FROM kpi_periods WHERE id = ? AND deleted_at IS NULL", &a![id]).await
    }
    pub async fn find_period(&self, kind: &str, year: i64, month: Option<i64>, quarter: i64) -> R<Option<Value>> {
        if kind == "month" {
            self.one("SELECT * FROM kpi_periods WHERE kind = 'month' AND year = ? AND month = ? AND deleted_at IS NULL", &a![year, month]).await
        } else {
            self.one("SELECT * FROM kpi_periods WHERE kind = 'quarter' AND year = ? AND quarter = ? AND deleted_at IS NULL", &a![year, quarter]).await
        }
    }
    async fn month_period_of(&self, date: &str) -> R<Option<Value>> {
        let (y, m) = (date.get(0..4).and_then(|x| x.parse::<i64>().ok()), date.get(5..7).and_then(|x| x.parse::<i64>().ok()));
        match (y, m) {
            (Some(y), Some(m)) => self.find_period("month", y, Some(m), 0).await,
            _ => Ok(None),
        }
    }
    pub async fn get_eval(&self, id: i64) -> R<Option<Value>> {
        self.one("SELECT e.*, u.full_name, u.username, d.name AS department_name FROM kpi_evaluations e JOIN users u ON u.id = e.user_id \
                  LEFT JOIN departments d ON d.id = e.department_id WHERE e.id = ? AND e.deleted_at IS NULL", &a![id]).await
    }
    async fn hist(&self, ev_id: i64, uid: i64, action: &str, text: &str) -> R<()> {
        self.exec("INSERT INTO kpi_eval_history (evaluation_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)", &a![ev_id, uid, action, text, now_str()]).await?;
        Ok(())
    }
    async fn name_of(&self, id: Option<i64>) -> String {
        match id {
            Some(i) => self.one("SELECT full_name FROM users WHERE id = ?", &a![i]).await.ok().flatten().map(|u| vs(&u, "full_name").to_string()).unwrap_or_default(),
            None => String::new(),
        }
    }
    async fn active_users(&self) -> R<Vec<Value>> {
        self.all("SELECT u.id, u.full_name, u.department_id, u.job_group, u.support_kind, u.title, p.name AS position_name FROM users u \
                  LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id \
                  WHERE u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin' \
                  ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name", &[]).await
    }
    async fn create_evaluation(&self, period: &Value, u: &Value, actor: i64) -> R<Option<i64>> {
        let (pid, uid) = (vi(period, "id"), vi(u, "id"));
        if self.one("SELECT id FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &a![pid, uid]).await?.is_some() {
            return Ok(None);
        }
        let form = form_code_for(u.get("job_group").and_then(|v| v.as_str()), u.get("support_kind").and_then(|v| v.as_str()));
        let is_dir = (self.director_id().await == Some(uid)) as i64;
        let t = now_str();
        let id = self
            .insert_id(
                "INSERT INTO kpi_evaluations (period_id, user_id, department_id, position_name, title, form_code, criteria_version, is_director, status, created_by, created_at, updated_at) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)",
                &a![pid, uid, vopt(u, "department_id"), u.get("position_name").and_then(|v| v.as_str()).map(String::from), u.get("title").and_then(|v| v.as_str()).map(String::from),
                    form, vs(period, "criteria_version"), is_dir, actor, t.clone(), t],
            )
            .await?;
        Ok(Some(id))
    }
    async fn calendar(&self) -> Calendar {
        Calendar::load(&self.db).await.unwrap_or_default()
    }
    fn add_working_days(cal: &Calendar, from: &str, n: i64) -> String {
        let (mut d, mut added) = (from.to_string(), 0);
        let mut guard = 0;
        while added < n && guard < 400 {
            d = add_days(&d, 1);
            if cal.is_working_day(&d) {
                added += 1;
            }
            guard += 1;
        }
        d
    }
    fn working_days_between(cal: &Calendar, from: &str, to: &str) -> i64 {
        let (mut d, mut n, mut guard) = (from.to_string(), 0, 0);
        while d.as_str() <= to && guard < 400 {
            if cal.is_working_day(&d) {
                n += 1;
            }
            d = add_days(&d, 1);
            guard += 1;
        }
        n
    }
    async fn appeal_deadline(&self, approved_at: &str) -> Option<String> {
        if approved_at.len() < 10 {
            return None;
        }
        Some(Self::add_working_days(&self.calendar().await, &approved_at[..10], data().rules.appeal_days))
    }

    /// Các hành động được phép của `u` trên phiếu `ev` trong kỳ `period`.
    pub async fn actions_for(&self, u: &User, ev: &Value, period: &Value) -> Value {
        let open = vs(period, "status") == "open";
        let owner = u.id == vi(ev, "user_id");
        let status = vs(ev, "status");
        let dept = self.can_dept_review(u, ev).await;
        let hr = Self::can_hr(u, ev);
        let approver = Self::can_approve(u, ev);
        let (edit_self, edit_dept, edit_hr, edit_final) = (open && owner && status == "draft", open && dept && status == "submitted", open && hr && status == "dept_reviewed", open && approver && status == "hr_reviewed");
        let mut targets: Vec<&str> = vec![];
        if open && ((status == "submitted" && dept) || (status == "dept_reviewed" && hr) || (status == "hr_reviewed" && approver)) {
            let idx = STEPS.iter().position(|s| *s == status).unwrap_or(0);
            let needs = self.needs_dept_step(ev).await;
            targets = STEPS[..idx].iter().copied().filter(|s| *s != "submitted" || needs).rev().collect();
        }
        let deadline = if status == "approved" { self.appeal_deadline(vs(ev, "approved_at")).await } else { None };
        let pending = self.val("SELECT COUNT(*) FROM kpi_appeals WHERE target_type = 'evaluation' AND target_id = ? AND status = 'pending' AND deleted_at IS NULL", &a![vi(ev, "id")]).await.unwrap_or(0);
        let appeal = owner && status == "approved" && deadline.as_deref().map(|d| today_str().as_str() <= d).unwrap_or(false) && pending == 0;
        json!({
            "editSelf": edit_self, "editDept": edit_dept, "editHr": edit_hr, "editFinal": edit_final,
            "submit": edit_self, "forward": edit_dept || edit_hr, "approve": edit_final, "returnTargets": targets,
            "revoke": open && status == "approved" && approver, "appealDeadline": deadline, "appeal": appeal,
            "respondAppeal": approver || (hr && u.can(PERM_APPROVE)),
            "attach": owner || dept || hr || approver || u.is_admin,
            "viewPeer": !owner && (dept || hr || approver || Self::can_see_all(u)),
            "remove": open && u.can(PERM_MANAGE) && status == "draft",
            "role": {"owner": owner, "dept": dept, "hr": hr, "approver": approver},
        })
    }

    // ── Sổ vi phạm ──
    fn decorate_violation(mut v: Value) -> Value {
        let item = cat_item(vs(&v, "code"));
        let label = item.map(|i| i.label.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| vs(&v, "code").to_string());
        v["label"] = json!(label);
        v["section"] = json!(item.map(|i| i.section.clone()).unwrap_or_default());
        v["ref"] = json!(item.map(|i| i.reference.clone()).unwrap_or_default());
        v
    }
    pub async fn violations_for(&self, uid: i64, from: &str, to: &str) -> R<Vec<Value>> {
        Ok(self.all("SELECT v.*, r.full_name AS recorder_name FROM kpi_violations v LEFT JOIN users r ON r.id = v.created_by \
                     WHERE v.deleted_at IS NULL AND v.user_id = ? AND v.date BETWEEN ? AND ? ORDER BY v.date, v.id", &a![uid, from, to]).await?.into_iter().map(Self::decorate_violation).collect())
    }
    async fn criticism_count(&self, uid: i64, from: &str, to: &str) -> i64 {
        self.all("SELECT times FROM kpi_violations WHERE deleted_at IS NULL AND excused = 0 AND criticism = 1 AND user_id = ? AND date BETWEEN ? AND ?", &a![uid, from, to])
            .await
            .unwrap_or_default()
            .iter()
            .map(|r| vi(r, "times").max(1))
            .sum()
    }
    /// Mẫu phiếu áp dụng cho một người tại một ngày: theo phiếu của tháng (nếu đã lập), ngược lại theo vị trí hiện tại.
    async fn form_code_at(&self, uid: i64, date: &str) -> R<String> {
        if let Some(p) = self.month_period_of(date).await? {
            if let Some(e) = self.one("SELECT form_code FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &a![vi(&p, "id"), uid]).await? {
                return Ok(vs(&e, "form_code").to_string());
            }
        }
        let u = self.one("SELECT job_group, support_kind FROM users WHERE id = ?", &a![uid]).await?.unwrap_or(json!({}));
        Ok(form_code_for(u.get("job_group").and_then(|v| v.as_str()), u.get("support_kind").and_then(|v| v.as_str())).to_string())
    }
    /// Không cho sửa sổ vi phạm khi phiếu tháng đã phê duyệt hoặc kỳ đã khóa.
    async fn assert_ledger_editable(&self, uid: i64, date: &str) -> R<()> {
        let Some(p) = self.month_period_of(date).await? else { return Ok(()) };
        if vs(&p, "status") == "locked" {
            return Err(bad(format!("Kỳ {} đã khóa — không thể điều chỉnh sổ vi phạm của tháng này", vs(&p, "name"))));
        }
        if let Some(e) = self.one("SELECT status FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &a![vi(&p, "id"), uid]).await? {
            if vs(&e, "status") == "approved" {
                return Err(bad(format!("Phiếu đánh giá {} của người này đã được phê duyệt — đề nghị người có thẩm quyền thu hồi phê duyệt trước khi điều chỉnh sổ vi phạm", vs(&p, "name"))));
            }
        }
        Ok(())
    }
    fn viol_in(v: &Value) -> ViolIn {
        ViolIn { id: vi(v, "id"), date: vs(v, "date").into(), criterion_key: v.get("criterion_key").and_then(|x| x.as_str()).map(String::from), points: vf(v, "points"), times: vf(v, "times"), excused: vi(v, "excused") != 0 }
    }
    fn flag_in(v: &Value) -> FlagIn {
        FlagIn { code: vs(v, "code").into(), times: vf(v, "times"), excused: vi(v, "excused") != 0, criticism: vi(v, "criticism") != 0, reminder: vi(v, "reminder") != 0,
                 discipline: vi(v, "discipline") != 0, demote: vi(v, "demote") != 0, label: vs(v, "label").into(), date: vs(v, "date").into() }
    }

    // ── Tính điểm phiếu ──
    /// Tính điểm các cột của phiếu từ điểm đã lưu + sổ vi phạm của tháng (phiếu đã duyệt → trả ảnh chụp đã chốt).
    pub async fn compute_eval(&self, ev: &Value, period: &Value) -> R<Value> {
        if vs(ev, "status") == "approved" {
            if let Some(mut snap) = ev.get("result_json").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                snap["frozen"] = json!(true);
                // Danh sách căn cứ chỉ trả qua /evidence (phải lọc theo người xem).
                if let Some(o) = snap.as_object_mut() {
                    o.remove("evidence");
                }
                return Ok(snap);
            }
        }
        let f = get_form(vs(ev, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        let is_month = vs(period, "kind") == "month";
        let viols = if is_month { self.violations_for(vi(ev, "user_id"), vs(period, "from_date"), vs(period, "to_date")).await? } else { vec![] };
        let ded = apply_deductions(&f.criteria, &viols.iter().map(Self::viol_in).collect::<Vec<_>>());
        let flags = month_flags(&viols.iter().map(Self::flag_in).collect::<Vec<_>>());
        let q_from = quarter_range(vi(period, "year"), vi(period, "quarter")).0;
        let crit_q = self.criticism_count(vi(ev, "user_id"), &q_from, vs(period, "to_date")).await;
        let mut columns = Map::new();
        let mut latest: Option<&str> = None;
        for (k, field) in [("self", "self_scores"), ("dept", "dept_scores"), ("hr", "hr_scores"), ("final", "final_scores")] {
            let Some(sc) = jcol(ev, field) else {
                columns.insert(k.into(), Value::Null);
                continue;
            };
            let col = compute_column(&f.criteria, &sc, &ded.by_criterion, ded.extra);
            let cls = if col.complete {
                Some(classify(&ClassIn { score: col.official, criticisms: flags.criticisms, criticisms_quarter: Some(crit_q), discipline: flags.discipline, demote: flags.demote,
                    demote_reason: Some("Hạ 01 bậc xếp loại trong tháng".into()), override_rank: if k == "final" { ev.get("rank_override").and_then(|x| x.as_str()) } else { None } }))
            } else {
                None
            };
            columns.insert(k.into(), json!({"items": col.items, "groups": {"I": col.groups[0], "II": col.groups[1], "III": col.groups[2]}, "total": col.total, "extra": col.extra,
                "official": col.official, "complete": col.complete, "missing": col.missing, "classification": cls.map(|c| c.to_json())}));
        }
        for k in ["final", "hr", "dept", "self"] {
            if !columns.get(k).map(|v| v.is_null()).unwrap_or(true) {
                latest = Some(k);
                break;
            }
        }
        let per: HashMap<i64, Value> = ded.per_violation.iter().map(|p| (vi(p, "id"), p.clone())).collect();
        let violations: Vec<Value> = viols.into_iter().map(|mut v| { let c = per.get(&vi(&v, "id")).cloned().unwrap_or(Value::Null); v["calc"] = c; v }).collect();
        let mut flags_json = flags.to_json();
        flags_json["criticismsQuarter"] = json!(crit_q);
        Ok(json!({"frozen": false,
            "deductions": {"byCriterion": ded.by_criterion, "extraRaw": ded.extra_raw, "extra": ded.extra, "extraCapped": ded.extra_raw > ded.extra, "discarded": ded.discarded, "perViolation": ded.per_violation},
            "flags": flags_json, "columns": columns, "latest": latest, "violations": violations}))
    }
    /// Kết quả hiển thị nhanh: phiếu đã duyệt → số đã chốt; ngược lại tạm tính theo cột mới nhất.
    pub async fn quick_result(&self, ev: &Value, period: &Value) -> Value {
        if vs(ev, "status") == "approved" {
            return json!({"official": ev.get("official_score"), "total": ev.get("total_score"), "extra": ev.get("extra_deduction"), "rank": ev.get("final_rank"), "baseRank": ev.get("base_rank"),
                "demoted": vi(ev, "demoted") != 0, "tntt": ev.get("tntt_rate"), "selfOfficial": ev.get("self_official"), "selfRank": ev.get("self_rank"), "provisional": false, "actualDays": ev.get("actual_days")});
        }
        let calc = self.compute_eval(ev, period).await.unwrap_or(json!({}));
        let col = calc.get("latest").and_then(|l| l.as_str()).and_then(|l| calc["columns"].get(l)).cloned().unwrap_or(Value::Null);
        let complete = col.get("complete").and_then(|x| x.as_bool()).unwrap_or(false);
        let cls = col.get("classification").cloned().unwrap_or(Value::Null);
        let self_col = calc["columns"].get("self").cloned().unwrap_or(Value::Null);
        let self_ok = self_col.get("complete").and_then(|x| x.as_bool()).unwrap_or(false);
        json!({"official": if complete { col["official"].clone() } else { Value::Null }, "total": if complete { col["total"].clone() } else { Value::Null },
               "extra": calc["deductions"]["extra"], "rank": cls.get("rank"), "baseRank": cls.get("baseRank"), "demoted": calc["flags"]["demote"],
               "tntt": cls.get("tntt").cloned().unwrap_or(json!(0)), "selfOfficial": if self_ok { self_col["official"].clone() } else { Value::Null },
               "selfRank": self_col.get("classification").and_then(|c| c.get("rank")), "provisional": true, "column": calc["latest"], "actualDays": Value::Null})
    }
    /// Gợi ý chấm điểm: sổ vi phạm + thống kê Công việc + sáng kiến Bảng tin + Nghỉ phép + điểm danh Họp.
    async fn suggestions(&self, ev: &Value, period: &Value, calc: &Value) -> Value {
        let Some(f) = get_form(vs(ev, "form_code")) else { return Value::Null };
        let (uid, from, to) = (vi(ev, "user_id"), vs(period, "from_date"), vs(period, "to_date"));
        let ded = |k: &str| calc["deductions"]["byCriterion"].get(k).and_then(|x| x.as_f64()).unwrap_or(0.0);
        let mut items = Map::new();
        let mut notes: Vec<String> = vec![];
        for c in f.criteria.iter().filter(|c| c.auto.is_none()) {
            let d = ded(&c.key);
            items.insert(c.key.clone(), json!({"value": round2((c.max - d).max(0.0)), "source": "violations",
                "note": if d > 0.0 { format!("Theo sổ theo dõi vi phạm: đã trừ {} điểm", fmt_num(d)) } else { "Không có vi phạm được ghi nhận trong sổ theo dõi".into() }}));
        }
        let stats = self.task_stats(uid, from, to).await;
        if !is_form_1b(vs(ev, "form_code")) {
            for c in &f.criteria {
                let Some(auto) = c.auto.as_deref().filter(|a| *a != "sang_tao") else { continue };
                let mut sug = suggest_from_stats(c, auto, stats.as_ref());
                if let Some(v) = sug["value"].as_f64() {
                    sug["value"] = json!(v.min(round2((c.max - ded(&c.key)).max(0.0))));
                }
                sug["source"] = json!("tasks");
                items.insert(c.key.clone(), sug);
            }
        }
        let ideas = self.all("SELECT id, title, applied_at, idea_status AS status FROM news_posts WHERE deleted_at IS NULL AND type = 'idea' AND author_id = ? AND idea_status = 'applied' \
                              AND applied_at IS NOT NULL AND substr(applied_at, 1, 10) BETWEEN ? AND ? ORDER BY applied_at, id", &a![uid, from, to]).await;
        if let Some(sc) = f.criteria.iter().find(|c| c.auto.as_deref() == Some("sang_tao")) {
            let item = match &ideas {
                Err(_) => json!({"value": null, "source": "news", "note": "Chưa có dữ liệu sáng kiến (module Bảng tin – Ý tưởng chưa có) — người chấm căn cứ minh chứng đính kèm"}),
                Ok(l) if !l.is_empty() => json!({"value": sc.max.min(round2(sc.max - ded(&sc.key))), "source": "news",
                    "note": format!("Có {} sáng kiến/ý tưởng được ghi nhận áp dụng: {}. Sáng kiến chưa hoàn thiện → Giám đốc quyết định từ 1,0 đến dưới 5,0 điểm (HD Điều 5)", l.len(), l.iter().take(3).map(|i| vs(i, "title")).collect::<Vec<_>>().join("; "))}),
                Ok(_) => json!({"value": null, "source": "news", "note": "Không có sáng kiến được ghi nhận áp dụng trong kỳ — không có sáng kiến thì không tính điểm (HD Điều 5)"}),
            };
            items.insert(sc.key.clone(), item);
        }
        let cal = self.calendar().await;
        let work_days = Self::working_days_between(&cal, from, to) as f64;
        let leave = crate::timeoff::leave_summary(&self.db, uid, from, to).await.ok();
        let off = leave.as_ref().and_then(|l| l["nonWorkingDays"].as_f64()).unwrap_or(0.0);
        if leave.is_none() {
            notes.push("Chưa có dữ liệu Nghỉ phép — số ngày làm việc thực tế tạm tính bằng số ngày làm việc của tháng.".into());
        }
        let refs: HashSet<String> = self.all("SELECT source_ref FROM kpi_violations WHERE deleted_at IS NULL AND user_id = ? AND source = 'meetings'", &a![uid]).await.unwrap_or_default().iter().map(|r| vs(r, "source_ref").to_string()).collect();
        let pending = self.meeting_violations(uid, from, to).await.iter().filter(|x| !refs.contains(&format!("meeting:{}:{uid}", vi(x, "meeting_id")))).count();
        if pending > 0 {
            let phong = cau_hinh::phong_hc(&self.db).await;
            notes.push(format!("Có {pending} trường hợp đến muộn/vắng họp chưa có lý do chưa được ghi sổ vi phạm — {phong}/trưởng phòng dùng “Đồng bộ vi phạm”."));
        }
        json!({"items": items, "stats": stats, "tasksAvailable": stats.is_some(), "workDays": work_days, "nonWorkingDays": off, "actualDays": round2((work_days - off).max(0.0)),
               "leave": leave, "timeoffAvailable": leave.is_some(), "ideas": ideas.as_ref().ok().cloned().unwrap_or_default(), "newsAvailable": ideas.is_ok(), "meetingsAvailable": true, "pendingMeetings": pending, "notes": notes})
    }
    /// Thống kê Công việc có hạn trong kỳ (khớp `tasks.statsForUser`). None khi module Công việc chưa có bảng.
    async fn task_stats(&self, uid: i64, from: &str, to: &str) -> Option<Value> {
        let rows = self.all("SELECT status, due_date, submitted_at, completed_at, quality FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' AND parent_id IS NULL \
                             AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?", &a![uid, from, to]).await.ok()?;
        let now = now_str();
        let (mut done, mut on_time, mut ok_n, mut rated, mut early, mut overdue) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
        for t in &rows {
            let due = vs(t, "due_date");
            let at = if vs(t, "submitted_at").is_empty() { vs(t, "completed_at") } else { vs(t, "submitted_at") };
            if vs(t, "status") == "done" {
                done += 1;
                on_time += (!at.is_empty() && at <= due) as i64;
                early += (!at.is_empty() && at.get(..10) < due.get(..10)) as i64;
                if !vs(t, "quality").is_empty() {
                    rated += 1;
                    ok_n += (vs(t, "quality") == "dat") as i64;
                }
            } else if due < now.as_str() {
                overdue += 1;
            }
        }
        let total = rows.len() as i64;
        let pct = |a: i64, b: i64| (b > 0).then(|| (a as f64 / b as f64 * 10000.0).round() / 100.0);
        Some(json!({"total": total, "completed": done, "onTime": on_time, "early": early, "overdueOpen": overdue, "qualityOk": ok_n, "qualityRated": rated,
            "completionRate": pct(done, total), "onTimeRate": pct(on_time, total), "qualityRate": pct(ok_n, if rated > 0 { rated } else { done }), "earlyRate": pct(early, total)}))
    }

    fn clean_scores(f: &Form, input: Option<&Value>) -> R<Map<String, Value>> {
        let mut out = Map::new();
        let Some(Value::Object(m)) = input else { return Ok(out) };
        for (k, v) in m {
            let Some(c) = f.criteria.iter().find(|c| &c.key == k) else { continue };
            if v.is_null() || v.as_str() == Some("") {
                out.insert(k.clone(), Value::Null);
                continue;
            }
            let n = v.as_f64().or_else(|| v.as_str().and_then(|s| s.replace(',', ".").parse().ok())).unwrap_or(f64::NAN);
            if let Some(e) = check_score(c, n) {
                return Err(bad(e));
            }
            out.insert(k.clone(), json!(n));
        }
        Ok(out)
    }
    fn clean_notes(f: &Form, input: Option<&Value>) -> Map<String, Value> {
        let mut out = Map::new();
        if let Some(Value::Object(m)) = input {
            for (k, v) in m {
                if f.criteria.iter().any(|c| &c.key == k) {
                    let s: String = v.as_str().unwrap_or("").trim().chars().take(1000).collect();
                    if !s.is_empty() {
                        out.insert(k.clone(), json!(s));
                    }
                }
            }
        }
        out
    }
    fn merge_scores(base: Option<Map<String, Value>>, add: &Map<String, Value>) -> Map<String, Value> {
        let mut m = base.unwrap_or_default();
        for (k, v) in add {
            m.insert(k.clone(), v.clone());
        }
        m
    }
    fn require_complete(f: &Form, scores: &Map<String, Value>, who: &str) -> R<()> {
        let miss: Vec<&Crit> = f.criteria.iter().filter(|c| scores.get(&c.key).and_then(|v| v.as_f64()).is_none()).collect();
        if miss.is_empty() {
            Ok(())
        } else {
            Err(bad(format!("{who}: còn {} tiêu chí chưa chấm điểm ({})", miss.len(), miss.iter().map(|c| c.no.clone()).collect::<Vec<_>>().join(", "))))
        }
    }
    async fn load_eval(&self, u: &User, id: i64) -> R<(Value, Value)> {
        let ev = self.get_eval(id).await?.ok_or_else(|| not_found("Không tìm thấy phiếu đánh giá"))?;
        if !self.can_view_eval(u, &ev).await {
            return Err(forbidden("Bạn không có quyền xem phiếu đánh giá này"));
        }
        let p = self.get_period(vi(&ev, "period_id")).await?.ok_or_else(|| not_found("Kỳ đánh giá đã bị xóa"))?;
        Ok((ev, p))
    }
    /// Lưu một cột điểm (self/dept/hr/final) theo đúng bước và quyền.
    async fn save_column(&self, u: &User, ev: &Value, period: &Value, column: &str, body: &Value) -> R<Value> {
        let act = self.actions_for(u, ev, period).await;
        let f = get_form(vs(ev, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        let scores = Self::clean_scores(f, body.get("scores"))?;
        let id = vi(ev, "id");
        let t = now_str();
        let lim = |k: &str, n: usize| -> Option<String> { body.get(k).map(|v| v.as_str().unwrap_or("").chars().take(n).collect()) };
        match column {
            "self" => {
                if !act["editSelf"].as_bool().unwrap_or(false) {
                    return Err(forbidden(if vs(period, "status") != "open" { "Kỳ đánh giá đã khóa" } else { "Chỉ người được đánh giá tự chấm khi phiếu chưa nộp" }));
                }
                self.exec("UPDATE kpi_evaluations SET self_scores = ?, updated_at = ? WHERE id = ?", &a![jstr(&Self::merge_scores(jcol(ev, "self_scores"), &scores)), t.clone(), id]).await?;
                if body.get("notes").is_some() {
                    self.exec("UPDATE kpi_evaluations SET self_notes = ? WHERE id = ?", &a![jstr(&Self::clean_notes(f, body.get("notes"))), id]).await?;
                }
                if let Some(r) = lim("report", 20000) {
                    self.exec("UPDATE kpi_evaluations SET self_report = ? WHERE id = ?", &a![r, id]).await?;
                }
            }
            "dept" | "hr" => {
                let hr_msg = format!("Chỉ {} (quyền quản lý đánh giá) rà soát khi phiếu đang chờ tổng hợp", cau_hinh::phong_hc(&self.db).await);
                let (flag, msg, field, cfield, fallback): (&str, &str, &str, &str, &[&str]) = if column == "dept" {
                    ("editDept", "Chỉ trưởng phòng (người quản lý trực tiếp) nhận xét khi phiếu đang chờ nhận xét", "dept_scores", "dept_comment", &["self_scores"])
                } else {
                    ("editHr", hr_msg.as_str(), "hr_scores", "hr_comment", &["dept_scores", "self_scores"])
                };
                if !act[flag].as_bool().unwrap_or(false) {
                    return Err(forbidden(msg));
                }
                let base = jcol(ev, field).or_else(|| fallback.iter().find_map(|k| jcol(ev, k)));
                self.exec(&format!("UPDATE kpi_evaluations SET {field} = ?, updated_at = ? WHERE id = ?"), &a![jstr(&Self::merge_scores(base, &scores)), t.clone(), id]).await?;
                if let Some(c) = lim("comment", 5000) {
                    self.exec(&format!("UPDATE kpi_evaluations SET {cfield} = ? WHERE id = ?"), &a![c, id]).await?;
                }
            }
            "final" => {
                if !act["editFinal"].as_bool().unwrap_or(false) {
                    return Err(forbidden("Chỉ người có thẩm quyền chấm điểm thực tế khi phiếu đang chờ phê duyệt"));
                }
                let base = ["final_scores", "hr_scores", "dept_scores", "self_scores"].iter().find_map(|k| jcol(ev, k));
                self.exec("UPDATE kpi_evaluations SET final_scores = ?, updated_at = ? WHERE id = ?", &a![jstr(&Self::merge_scores(base, &scores)), t.clone(), id]).await?;
                if let Some(c) = lim("comment", 5000) {
                    self.exec("UPDATE kpi_evaluations SET director_comment = ? WHERE id = ?", &a![c, id]).await?;
                }
                if body.get("rank_override").is_some() {
                    let ro = body.get("rank_override").and_then(|v| v.as_str()).filter(|s| !s.is_empty());
                    if let Some(r) = ro {
                        if !data().ranks.contains_key(r) {
                            return Err(bad("Xếp loại quyết định không hợp lệ"));
                        }
                        if txt(body, "override_reason").unwrap_or_default().is_empty() {
                            return Err(bad("Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính"));
                        }
                    }
                    let reason = ro.map(|_| txt(body, "override_reason").unwrap_or_default().chars().take(2000).collect::<String>());
                    self.exec("UPDATE kpi_evaluations SET rank_override = ?, override_reason = ? WHERE id = ?", &a![ro.map(String::from), reason, id]).await?;
                }
            }
            _ => return Err(bad("Cột điểm không hợp lệ")),
        }
        self.get_eval(id).await?.ok_or_else(|| not_found("Không tìm thấy phiếu đánh giá"))
    }

    // ── Quy trình ──
    pub async fn submit(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (mut ev, period) = self.load_eval(u, id).await?;
        if body.get("scores").is_some() || body.get("report").is_some() || body.get("notes").is_some() {
            ev = self.save_column(u, &ev, &period, "self", body).await?;
        }
        if !self.actions_for(u, &ev, &period).await["submit"].as_bool().unwrap_or(false) {
            return Err(forbidden("Phiếu không ở trạng thái được nộp"));
        }
        let f = get_form(vs(&ev, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        Self::require_complete(f, &jcol(&ev, "self_scores").unwrap_or_default(), "Tự chấm điểm")?;
        if vs(&ev, "self_report").trim().is_empty() {
            return Err(bad("Cần lập báo cáo tự đánh giá kết quả công tác trước khi nộp (Quy chế Điều 10, bước 1)"));
        }
        let next = if self.needs_dept_step(&ev).await { "submitted" } else { "dept_reviewed" };
        let t = now_str();
        let late = !is_null(&period, "deadline") && today_str().as_str() > vs(&period, "deadline");
        self.exec("UPDATE kpi_evaluations SET status = ?, submitted_at = ?, return_note = NULL, returned_by = NULL, returned_at = NULL, returned_from = NULL, updated_at = ? WHERE id = ?", &a![next, t.clone(), t, id]).await?;
        let phong = cau_hinh::phong_hc(&self.db).await;
        self.hist(id, u.id, "submit", &format!("nộp phiếu tự đánh giá{}, chuyển {}", if late { " (sau hạn nộp)" } else { "" }, if next == "submitted" { "trưởng phòng nhận xét".to_string() } else { format!("{phong} tổng hợp") })).await?;
        Ok(json!({"ok": true, "status": next}))
    }
    pub async fn forward(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (mut ev, period) = self.load_eval(u, id).await?;
        let f = get_form(vs(&ev, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        let t = now_str();
        match vs(&ev, "status") {
            "submitted" => {
                ev = self.save_column(u, &ev, &period, "dept", body).await?;
                let scores = jcol(&ev, "dept_scores").or_else(|| jcol(&ev, "self_scores")).unwrap_or_default();
                Self::require_complete(f, &scores, "Trưởng phòng đề xuất điểm")?;
                if vs(&ev, "dept_comment").trim().is_empty() {
                    return Err(bad("Cần ghi nhận xét của trưởng phòng"));
                }
                self.exec("UPDATE kpi_evaluations SET status = 'dept_reviewed', dept_scores = ?, dept_reviewer_id = ?, dept_reviewed_at = ?, return_note = NULL, returned_at = NULL, returned_by = NULL, returned_from = NULL, updated_at = ? WHERE id = ?",
                    &a![jstr(&scores), u.id, t.clone(), t, id]).await?;
                self.hist(id, u.id, "dept_review", &format!("nhận xét, đề xuất điểm; chuyển {} rà soát, tổng hợp", cau_hinh::phong_hc(&self.db).await)).await?;
                Ok(json!({"ok": true, "status": "dept_reviewed"}))
            }
            "dept_reviewed" => {
                ev = self.save_column(u, &ev, &period, "hr", body).await?;
                let scores = ["hr_scores", "dept_scores", "self_scores"].iter().find_map(|k| jcol(&ev, k)).unwrap_or_default();
                let phong = cau_hinh::phong_hc(&self.db).await;
                Self::require_complete(f, &scores, &format!("{phong} tổng hợp"))?;
                self.exec("UPDATE kpi_evaluations SET status = 'hr_reviewed', hr_scores = ?, hr_reviewer_id = ?, hr_reviewed_at = ?, return_note = NULL, returned_at = NULL, returned_by = NULL, returned_from = NULL, updated_at = ? WHERE id = ?",
                    &a![jstr(&scores), u.id, t.clone(), t, id]).await?;
                let trinh = if vi(&ev, "is_director") != 0 { format!("ghi nhận kết quả của {}", self.tham_quyen().await.chu_tich) } else { "Giám đốc phê duyệt".into() };
                self.hist(id, u.id, "hr_review", &format!("rà soát, tổng hợp; trình {trinh}")).await?;
                Ok(json!({"ok": true, "status": "hr_reviewed"}))
            }
            _ => Err(bad("Phiếu không ở bước có thể chuyển tiếp")),
        }
    }
    /// Phê duyệt (bước 4): chốt điểm, xếp loại, lưu ảnh chụp kết quả.
    async fn approve_one(&self, u: &User, ev: &Value, period: &Value, body: &Value) -> R<Value> {
        let f = get_form(vs(ev, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        let base = ["final_scores", "hr_scores", "dept_scores", "self_scores"].iter().find_map(|k| jcol(ev, k)).unwrap_or_default();
        let scores = Self::merge_scores(Some(base), &Self::clean_scores(f, body.get("scores"))?);
        Self::require_complete(f, &scores, "Điểm thực tế")?;
        let (mut ovr, mut ovr_reason) = (ev.get("rank_override").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from), ev.get("override_reason").and_then(|v| v.as_str()).map(String::from));
        if body.get("rank_override").is_some() {
            ovr = body.get("rank_override").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from);
            if let Some(o) = &ovr {
                if !data().ranks.contains_key(o.as_str()) {
                    return Err(bad("Xếp loại quyết định không hợp lệ"));
                }
                let r = txt(body, "override_reason").unwrap_or_default();
                if r.is_empty() {
                    return Err(bad("Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính"));
                }
                ovr_reason = Some(r);
            } else {
                ovr_reason = None;
            }
        }
        let mut tmp = ev.clone();
        tmp["status"] = json!("hr_reviewed");
        tmp["result_json"] = Value::Null;
        tmp["final_scores"] = json!(jstr(&scores));
        tmp["rank_override"] = json!(ovr);
        let calc = self.compute_eval(&tmp, period).await?;
        let col = calc["columns"]["final"].clone();
        let cls = col["classification"].clone();
        let rank = cls["rank"].as_str().unwrap_or("").to_string();
        let sug = self.suggestions(&tmp, period, &calc).await;
        let selfc = calc["columns"]["self"].clone();
        let self_ok = selfc.get("complete").and_then(|x| x.as_bool()).unwrap_or(false);
        let t = now_str();
        let evidence = self.raw_evidence(vi(ev, "user_id"), vs(period, "from_date"), vs(period, "to_date")).await?;
        let snapshot = json!({"evidence": evidence, "deductions": calc["deductions"], "flags": calc["flags"], "columns": calc["columns"], "latest": "final", "violations": calc["violations"],
            "suggestions": {"workDays": sug["workDays"], "nonWorkingDays": sug["nonWorkingDays"], "actualDays": sug["actualDays"], "stats": sug["stats"], "items": sug["items"], "notes": sug["notes"]}, "approvedAt": t});
        let comment = body.get("comment").map(|v| v.as_str().unwrap_or("").chars().take(5000).collect::<String>()).or_else(|| ev.get("director_comment").and_then(|v| v.as_str()).map(String::from));
        self.exec(
            "UPDATE kpi_evaluations SET status = 'approved', final_scores = ?, director_comment = ?, rank_override = ?, override_reason = ?, approver_id = ?, approved_at = ?, \
             total_score = ?, extra_deduction = ?, official_score = ?, base_rank = ?, final_rank = ?, demoted = ?, tntt_rate = ?, self_official = ?, self_rank = ?, \
             work_days = ?, actual_days = ?, result_json = ?, return_note = NULL, returned_at = NULL, returned_by = NULL, returned_from = NULL, updated_at = ? WHERE id = ?",
            &[Arg::S(jstr(&scores)), Arg::from(comment), Arg::from(ovr), Arg::from(ovr_reason), Arg::I(u.id), Arg::S(t.clone()),
              Arg::F(vf(&col, "total")), Arg::F(vf(&col, "extra")), Arg::F(vf(&col, "official")), Arg::from(cls["baseRank"].as_str().map(String::from)), Arg::S(rank.clone()),
              Arg::I(calc["flags"]["demote"].as_bool().unwrap_or(false) as i64), Arg::I(vi(&cls, "tntt")),
              Arg::from(if self_ok { selfc["official"].as_f64() } else { None }), Arg::from(if self_ok { selfc["classification"]["rank"].as_str().map(String::from) } else { None }),
              Arg::F(vf(&sug, "workDays")), Arg::F(vf(&sug, "actualDays")), Arg::S(snapshot.to_string()), Arg::S(t), Arg::I(vi(ev, "id"))],
        )
        .await?;
        let viec = if vi(ev, "is_director") != 0 { format!("ghi nhận kết quả đánh giá của {}", self.tham_quyen().await.chu_tich) } else { "phê duyệt".into() };
        self.hist(vi(ev, "id"), u.id, "approve", &format!("{viec}: {} điểm — {}", fmt_num(vf(&col, "official")), rank_label(&rank))).await?;
        Ok(json!({"official": col["official"], "rank": rank}))
    }
    pub async fn approve(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        if !self.actions_for(u, &ev, &period).await["approve"].as_bool().unwrap_or(false) {
            let phong = cau_hinh::phong_hc(&self.db).await;
            let loi = if vi(&ev, "is_director") != 0 { format!("Phiếu của Giám đốc do {phong} ghi nhận kết quả theo quyết định của {}", self.tham_quyen().await.chu_tich) } else { "Chỉ Giám đốc (người có thẩm quyền) phê duyệt phiếu đang chờ phê duyệt".into() };
            return Err(forbidden(&loi));
        }
        let mut r = self.approve_one(u, &ev, &period, body).await?;
        r["ok"] = json!(true);
        Ok(r)
    }
    pub async fn bulk_approve(&self, u: &User, ids: &[i64]) -> R<Value> {
        if ids.is_empty() {
            return Err(bad("Chưa chọn phiếu cần phê duyệt"));
        }
        let (mut approved, mut skipped) = (vec![], vec![]);
        for &id in ids {
            let Some(ev) = self.get_eval(id).await? else {
                skipped.push(json!({"id": id, "reason": "Không tìm thấy phiếu"}));
                continue;
            };
            let Some(period) = self.get_period(vi(&ev, "period_id")).await? else { continue };
            if !self.actions_for(u, &ev, &period).await["approve"].as_bool().unwrap_or(false) {
                let reason = if vs(&ev, "status") != "hr_reviewed" { format!("Phiếu đang ở bước: {}", status_label(vs(&ev, "status"), &cau_hinh::phong_hc(&self.db).await)) } else { "Không có thẩm quyền phê duyệt phiếu này".into() };
                skipped.push(json!({"id": id, "full_name": vs(&ev, "full_name"), "reason": reason}));
                continue;
            }
            match self.approve_one(u, &ev, &period, &json!({})).await {
                Ok(r) => approved.push(json!({"id": id, "full_name": vs(&ev, "full_name"), "official": r["official"], "rank": r["rank"]})),
                Err(e) => skipped.push(json!({"id": id, "full_name": vs(&ev, "full_name"), "reason": e.1})),
            }
        }
        Ok(json!({"approved": approved, "skipped": skipped}))
    }
    pub async fn return_back(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        let act = self.actions_for(u, &ev, &period).await;
        let to = txt(body, "to").unwrap_or_default();
        if !["draft", "submitted", "dept_reviewed"].contains(&to.as_str()) {
            return Err(bad("Bước trả về không hợp lệ"));
        }
        let reason = txt(body, "reason").unwrap_or_default();
        if reason.is_empty() {
            return Err(bad("Lý do trả lại là bắt buộc"));
        }
        if !act["returnTargets"].as_array().map(|t| t.iter().any(|x| x.as_str() == Some(&to))).unwrap_or(false) {
            return Err(forbidden("Bạn không thể trả phiếu về bước này"));
        }
        let reason: String = reason.chars().take(3000).collect();
        let t = now_str();
        self.exec("UPDATE kpi_evaluations SET status = ?, return_note = ?, returned_by = ?, returned_at = ?, returned_from = ?, updated_at = ? WHERE id = ?", &a![to.clone(), reason.clone(), u.id, t.clone(), vs(&ev, "status"), t, id]).await?;
        self.hist(id, u.id, "return", &format!("trả lại về bước “{}”: {reason}", status_label(&to, &cau_hinh::phong_hc(&self.db).await))).await?;
        Ok(json!({"ok": true, "status": to}))
    }
    pub async fn revoke(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        if !self.actions_for(u, &ev, &period).await["revoke"].as_bool().unwrap_or(false) {
            return Err(forbidden("Chỉ người có thẩm quyền thu hồi phê duyệt khi kỳ còn mở"));
        }
        let reason = txt(body, "reason").unwrap_or_default();
        if reason.is_empty() {
            return Err(bad("Lý do thu hồi là bắt buộc"));
        }
        let reason: String = reason.chars().take(3000).collect();
        self.exec("UPDATE kpi_evaluations SET status = 'hr_reviewed', approved_at = NULL, approver_id = NULL, total_score = NULL, extra_deduction = NULL, official_score = NULL, base_rank = NULL, \
                   final_rank = NULL, demoted = NULL, tntt_rate = NULL, self_official = NULL, self_rank = NULL, result_json = NULL, updated_at = ? WHERE id = ?", &a![now_str(), id]).await?;
        self.hist(id, u.id, "revoke", &format!("thu hồi phê duyệt để điều chỉnh: {reason}")).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn remove_eval(&self, u: &User, id: i64) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        if !self.actions_for(u, &ev, &period).await["remove"].as_bool().unwrap_or(false) {
            return Err(forbidden(&format!("Chỉ {} loại phiếu chưa nộp khỏi kỳ đánh giá đang mở", cau_hinh::phong_hc(&self.db).await)));
        }
        self.exec("UPDATE kpi_evaluations SET deleted_at = ? WHERE id = ?", &a![now_str(), id]).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn create_appeal(&self, u: &User, id: i64, body: &Value) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        let act = self.actions_for(u, &ev, &period).await;
        if !act["appeal"].as_bool().unwrap_or(false) {
            return Err(forbidden(if vi(&ev, "user_id") != u.id { "Chỉ người được đánh giá được kiến nghị" } else { "Đã hết thời hạn 03 ngày làm việc kể từ ngày công khai kết quả, hoặc đang có kiến nghị chờ trả lời" }));
        }
        let content = txt(body, "content").unwrap_or_default();
        if content.is_empty() {
            return Err(bad("Nội dung kiến nghị là bắt buộc"));
        }
        if content.chars().count() > 5000 {
            return Err(bad("Nội dung kiến nghị tối đa 5000 ký tự"));
        }
        let t = now_str();
        let aid = self.insert_id("INSERT INTO kpi_appeals (target_type, target_id, user_id, content, deadline, status, created_at, updated_at) VALUES ('evaluation', ?, ?, ?, ?, 'pending', ?, ?)",
            &a![id, u.id, content.clone(), act["appealDeadline"].as_str().map(String::from), t.clone(), t]).await?;
        self.hist(id, u.id, "appeal", &format!("kiến nghị về kết quả đánh giá: {}", content.chars().take(200).collect::<String>())).await?;
        Ok(json!({"id": aid}))
    }
    pub async fn respond_appeal(&self, u: &User, aid: i64, body: &Value) -> R<Value> {
        let ap = self.one("SELECT * FROM kpi_appeals WHERE id = ? AND deleted_at IS NULL", &a![aid]).await?.ok_or_else(|| not_found("Không tìm thấy kiến nghị"))?;
        if vs(&ap, "status") != "pending" {
            return Err(bad("Kiến nghị đã được trả lời"));
        }
        if vi(&ap, "user_id") == u.id {
            return Err(forbidden("Không tự trả lời kiến nghị của mình"));
        }
        let mut ev_id = None;
        let allowed = if vs(&ap, "target_type") == "evaluation" {
            let ev = self.get_eval(vi(&ap, "target_id")).await?;
            ev_id = ev.as_ref().map(|e| vi(e, "id"));
            ev.map(|e| Self::can_approve(u, &e)).unwrap_or(false)
        } else {
            match self.one("SELECT user_id FROM kpi_quarter_results WHERE id = ?", &a![vi(&ap, "target_id")]).await? {
                Some(r) => if Some(vi(&r, "user_id")) == self.director_id().await { u.can(PERM_MANAGE) } else { u.can(PERM_APPROVE) },
                None => false,
            }
        };
        if !allowed {
            return Err(forbidden("Chỉ người có thẩm quyền đánh giá trả lời kiến nghị"));
        }
        let response = txt(body, "response").unwrap_or_default();
        if response.is_empty() {
            return Err(bad("Nội dung trả lời là bắt buộc"));
        }
        let result = txt(body, "result").unwrap_or_default();
        if !["accepted", "partial", "rejected"].contains(&result.as_str()) {
            return Err(bad("Kết quả giải quyết không hợp lệ"));
        }
        let response: String = response.chars().take(5000).collect();
        let t = now_str();
        self.exec("UPDATE kpi_appeals SET status = 'answered', response = ?, result = ?, responder_id = ?, responded_at = ?, updated_at = ? WHERE id = ?", &a![response.clone(), result.clone(), u.id, t.clone(), t, aid]).await?;
        if let Some(e) = ev_id {
            let lb = match result.as_str() { "accepted" => "Chấp nhận kiến nghị", "partial" => "Chấp nhận một phần", _ => "Không chấp nhận" };
            self.hist(e, u.id, "appeal.respond", &format!("trả lời kiến nghị ({lb}): {}", response.chars().take(200).collect::<String>())).await?;
        }
        Ok(json!({"ok": true}))
    }

    // ── Kỳ đánh giá ──
    pub async fn create_period(&self, u: &User, b: &Value) -> R<Value> {
        let kind = txt(b, "kind").unwrap_or_default();
        if kind != "month" && kind != "quarter" {
            return Err(bad("Loại kỳ không hợp lệ"));
        }
        let year = b.get("year").and_then(|v| v.as_i64()).filter(|y| (2020..=2100).contains(y)).ok_or_else(|| bad("Năm không hợp lệ"))?;
        let (month, quarter, range);
        if kind == "month" {
            let m = b.get("month").and_then(|v| v.as_i64()).filter(|m| (1..=12).contains(m)).ok_or_else(|| bad("Cần chọn tháng"))?;
            month = Some(m);
            quarter = quarter_of_month(m);
            range = month_range(year, m);
        } else {
            let q = b.get("quarter").and_then(|v| v.as_i64()).filter(|q| (1..=4).contains(q)).ok_or_else(|| bad("Cần chọn quý"))?;
            month = None;
            quarter = q;
            range = quarter_range(year, q);
        }
        if self.find_period(&kind, year, month, quarter).await?.is_some() {
            return Err(conflict("Kỳ đánh giá này đã được mở"));
        }
        let name = period_name(&kind, year, month, quarter);
        let deadline = match txt(b, "deadline").filter(|s| !s.is_empty()) {
            Some(d) if valid_date(&d) => d,
            Some(_) => return Err(bad("Hạn nộp không hợp lệ")),
            None => if kind == "month" { Self::add_working_days(&self.calendar().await, &range.1, 3) } else { format!("{year}-{:02}-21", quarter * 3) },
        };
        let t = now_str();
        let id = self.insert_id(
            "INSERT INTO kpi_periods (kind, year, month, quarter, name, from_date, to_date, deadline, status, peer_enabled, criteria_version, note, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)",
            &a![kind.clone(), year, month, quarter, name, range.0, range.1, deadline, jbool(b, "peer_enabled").unwrap_or(false) as i64, data().current_version.clone(),
                txt(b, "note").filter(|s| !s.is_empty()).map(|s| s.chars().take(2000).collect::<String>()), u.id, t.clone(), t],
        ).await?;
        let mut created = 0;
        if kind == "month" {
            let p = self.get_period(id).await?.ok_or_else(|| not_found("Kỳ đánh giá"))?;
            for usr in self.active_users().await? {
                if self.create_evaluation(&p, &usr, u.id).await?.is_some() {
                    created += 1;
                }
            }
        }
        Ok(json!({"id": id, "created": created}))
    }
    pub async fn list_periods(&self) -> R<Value> {
        Ok(json!(self.all(
            "SELECT p.*, u.full_name AS created_by_name, \
             (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL) AS total, \
             (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status = 'draft') AS n_draft, \
             (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status IN ('submitted','dept_reviewed','hr_reviewed')) AS n_review, \
             (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status = 'approved') AS n_approved \
             FROM kpi_periods p LEFT JOIN users u ON u.id = p.created_by WHERE p.deleted_at IS NULL \
             ORDER BY p.year DESC, COALESCE(p.month, p.quarter * 3) DESC, CASE p.kind WHEN 'quarter' THEN 0 ELSE 1 END", &[]).await?))
    }
    pub async fn period_detail(&self, u: &User, id: i64) -> R<Value> {
        let p = self.get_period(id).await?.ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá"))?;
        if vs(&p, "kind") == "quarter" {
            return Ok(json!({"period": p, "redirect": format!("/kpi/quarter?year={}&quarter={}", vi(&p, "year"), vi(&p, "quarter"))}));
        }
        let all = Self::can_see_all(u);
        if !all && u.managed_dept_ids.is_empty() {
            return Err(forbidden("Bạn chỉ xem được phiếu đánh giá của mình (trang Đánh giá xếp loại)"));
        }
        let evs = self.all("SELECT e.*, u.full_name, u.username, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_evaluations e JOIN users u ON u.id = e.user_id \
                            LEFT JOIN departments d ON d.id = e.department_id WHERE e.period_id = ? AND e.deleted_at IS NULL ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name", &a![id]).await?;
        let mut rows = vec![];
        for e in evs {
            if !all && !(vopt(&e, "department_id").map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false) || self.dept_reviewer_ids(&e).await.contains(&u.id)) {
                continue;
            }
            let q = self.quick_result(&e, &p).await;
            let late = !is_null(&e, "submitted_at") && !is_null(&p, "deadline") && vs(&e, "submitted_at").get(..10).unwrap_or("") > vs(&p, "deadline");
            let can_approve = vs(&e, "status") == "hr_reviewed" && vs(&p, "status") == "open" && Self::can_approve(u, &e);
            let peer = self.val("SELECT COUNT(*) FROM kpi_peer_reviews WHERE period_id = ? AND reviewee_id = ? AND submitted_at IS NOT NULL", &a![id, vi(&e, "user_id")]).await.unwrap_or(0);
            let mut row = json!({"id": e["id"], "user_id": e["user_id"], "full_name": e["full_name"], "department_id": e["department_id"], "department_name": e["department_name"], "title": e["title"],
                "position_name": e["position_name"], "form_code": e["form_code"], "status": e["status"], "is_director": vi(&e, "is_director") != 0, "submitted_at": e["submitted_at"],
                "late": late, "returned_at": e["returned_at"], "can_approve": can_approve, "peer_count": peer});
            if let (Some(r), Some(qm)) = (row.as_object_mut(), q.as_object()) {
                for (k, v) in qm {
                    r.insert(k.clone(), v.clone());
                }
            }
            rows.push(row);
        }
        Ok(json!({"period": p, "rows": rows, "can": {"manage": u.can(PERM_MANAGE), "approve": u.can(PERM_APPROVE), "viewAll": all}}))
    }
    pub async fn update_period(&self, id: i64, b: &Value) -> R<Value> {
        let p = self.get_period(id).await?.ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá"))?;
        let t = now_str();
        if let Some(d) = txt(b, "deadline") {
            if !d.is_empty() && !valid_date(&d) {
                return Err(bad("Hạn nộp không hợp lệ"));
            }
            self.exec("UPDATE kpi_periods SET deadline = NULLIF(?, '') WHERE id = ?", &a![d, id]).await?;
        }
        if let Some(v) = jbool(b, "peer_enabled") {
            self.exec("UPDATE kpi_periods SET peer_enabled = ? WHERE id = ?", &a![v as i64, id]).await?;
        }
        if let Some(n) = txt(b, "note") {
            self.exec("UPDATE kpi_periods SET note = NULLIF(?, '') WHERE id = ?", &a![n.chars().take(2000).collect::<String>(), id]).await?;
        }
        self.exec("UPDATE kpi_periods SET updated_at = ? WHERE id = ?", &a![t, vi(&p, "id")]).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn set_lock(&self, id: i64, lock: bool) -> R<Value> {
        let p = self.get_period(id).await?.ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá"))?;
        if lock && vs(&p, "status") == "locked" {
            return Err(bad("Kỳ đánh giá đã khóa"));
        }
        if !lock {
            if vs(&p, "status") == "open" {
                return Err(bad("Kỳ đánh giá đang mở"));
            }
            if vs(&p, "kind") == "quarter" && !is_null(&p, "approved_at") {
                return Err(bad("Kết quả quý đã được phê duyệt — dùng chức năng thu hồi phê duyệt ở trang Tổng hợp quý"));
            }
        }
        self.exec("UPDATE kpi_periods SET status = ?, updated_at = ? WHERE id = ?", &a![if lock { "locked" } else { "open" }, now_str(), id]).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn sync_users(&self, u: &User, id: i64) -> R<Value> {
        let p = self.get_period(id).await?.filter(|p| vs(p, "kind") == "month").ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá tháng"))?;
        if vs(&p, "status") != "open" {
            return Err(bad("Kỳ đánh giá đã khóa"));
        }
        let mut created = 0;
        for usr in self.active_users().await? {
            if self.create_evaluation(&p, &usr, u.id).await?.is_some() {
                created += 1;
            }
        }
        Ok(json!({"created": created}))
    }
    pub async fn delete_period(&self, id: i64) -> R<Value> {
        let p = self.get_period(id).await?.ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá"))?;
        if vs(&p, "kind") == "month" && self.val("SELECT COUNT(*) FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status <> 'draft'", &a![id]).await? > 0 {
            return Err(bad("Kỳ đã có phiếu được nộp — không thể xóa. Hãy khóa kỳ thay vì xóa."));
        }
        if vs(&p, "kind") == "quarter" && !is_null(&p, "approved_at") {
            return Err(bad("Kết quả quý đã được phê duyệt — không thể xóa"));
        }
        let t = now_str();
        self.exec("UPDATE kpi_evaluations SET deleted_at = ? WHERE period_id = ? AND deleted_at IS NULL", &a![t.clone(), id]).await?;
        self.exec("UPDATE kpi_periods SET deleted_at = ? WHERE id = ?", &a![t, id]).await?;
        Ok(json!({"ok": true}))
    }

    /// Dòng 516 — tính LẠI các con số gợi ý của một phiếu còn nháp.
    ///
    /// Gợi ý vốn đã được tính mỗi lần mở chi tiết phiếu, nhưng không có cách nào lấy riêng: muốn số
    /// mới sau khi vừa xong thêm việc thì phải tải lại cả phiếu, và người dùng không biết con số
    /// mình đang nhìn được chụp lúc nào.
    ///
    /// Phiếu **đã chốt** thì từ chối, không tính lại: số trên phiếu đã duyệt là số đã duyệt. Trả kèm
    /// `takenAt` để màn hình nói rõ "số liệu tính lúc …".
    pub async fn suggestions_again(&self, u: &User, id: i64) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        let calc = self.compute_eval(&ev, &period).await?;
        if calc["frozen"].as_bool().unwrap_or(false) {
            return Err(bad("Phiếu đã chốt — số liệu trên phiếu là số đã duyệt, không tính lại"));
        }
        let sug = self.suggestions(&ev, &period, &calc).await;
        Ok(json!({ "suggestions": sug, "takenAt": now_str(), "frozen": false }))
    }

    pub async fn evaluation_detail(&self, u: &User, id: i64) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        let calc = self.compute_eval(&ev, &period).await?;
        let actions = self.actions_for(u, &ev, &period).await;
        let suggestions = if calc["frozen"].as_bool().unwrap_or(false) { calc.get("suggestions").cloned().unwrap_or(Value::Null) } else { self.suggestions(&ev, &period, &calc).await };
        let appeals = self.all("SELECT a.*, u.full_name AS user_name, r.full_name AS responder_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id LEFT JOIN users r ON r.id = a.responder_id \
                                WHERE a.target_type = 'evaluation' AND a.target_id = ? AND a.deleted_at IS NULL ORDER BY a.id", &a![id]).await?;
        let history = self.all("SELECT h.*, u.full_name AS user_name FROM kpi_eval_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.evaluation_id = ? ORDER BY h.id DESC", &a![id]).await?;
        let mut e = ev.clone();
        for k in ["self_scores", "dept_scores", "hr_scores", "final_scores", "self_notes"] {
            e[k] = jcol(&ev, k).map(Value::Object).unwrap_or(Value::Null);
        }
        if let Some(o) = e.as_object_mut() {
            o.remove("result_json");
        }
        let revs = self.dept_reviewer_ids(&ev).await;
        let mut dr = vec![];
        for r in revs {
            dr.push(json!({"id": r, "full_name": self.name_of(Some(r)).await}));
        }
        let form = raw_json()["forms"][vs(&ev, "form_code")].clone();
        let peer = if actions["viewPeer"].as_bool().unwrap_or(false) { self.peer_summary(&ev).await? } else { Value::Null };
        let ghi_chu = if vi(&ev, "is_director") != 0 { Some(self.tham_quyen().await.ghi_chu) } else { None };
        Ok(json!({"evaluation": e, "period": period, "form": form, "calc": calc, "suggestions": suggestions, "actions": actions, "peer": peer, "appeals": appeals, "history": history,
            "people": {"dept_reviewer": self.name_of(vopt(&ev, "dept_reviewer_id")).await, "hr_reviewer": self.name_of(vopt(&ev, "hr_reviewer_id")).await,
                       "approver": self.name_of(vopt(&ev, "approver_id")).await, "returned_by": self.name_of(vopt(&ev, "returned_by")).await},
            "deptReviewers": dr, "authorityNote": ghi_chu, "directorName": self.name_of(self.director_id().await).await}))
    }

    // ── Sổ vi phạm: ghi/sửa/xóa ──
    async fn build_violation(&self, actor: &User, d: &Value, existing: Option<&Value>) -> R<Vec<(&'static str, Arg)>> {
        let pick_i = |k: &str| d.get(k).and_then(|v| v.as_i64()).or_else(|| existing.and_then(|e| vopt(e, k)));
        let uid = pick_i("user_id").ok_or_else(|| bad("Người vi phạm là bắt buộc"))?;
        let date = d.get("date").and_then(|v| v.as_str()).map(String::from).or_else(|| existing.map(|e| vs(e, "date").to_string())).ok_or_else(|| bad("Ngày vi phạm là bắt buộc"))?;
        let code = d.get("code").and_then(|v| v.as_str()).map(String::from).or_else(|| existing.map(|e| vs(e, "code").to_string())).ok_or_else(|| bad("Hành vi vi phạm là bắt buộc"))?;
        if !valid_date(&date) {
            return Err(bad("Ngày vi phạm không hợp lệ"));
        }
        let usr = self.one("SELECT id, department_id FROM users WHERE id = ?", &a![uid]).await?.ok_or_else(|| bad("Không tìm thấy người vi phạm"))?;
        if !self.can_record_for(actor, uid).await {
            return Err(forbidden("Bạn không có quyền ghi nhận vi phạm cho người này (trưởng phòng chỉ ghi nhận cho phòng mình; không tự ghi nhận của chính mình)"));
        }
        if date.as_str() > today_str().as_str() {
            return Err(bad("Ngày vi phạm không được sau ngày hôm nay"));
        }
        self.assert_ledger_editable(uid, &date).await?;
        if let Some(e) = existing {
            if vs(e, "date") != date || vi(e, "user_id") != uid {
                self.assert_ledger_editable(vi(e, "user_id"), vs(e, "date")).await?;
            }
        }
        let form = self.form_code_at(uid, &date).await?;
        let item = cat_item(&code).ok_or_else(|| bad("Hành vi vi phạm không có trong danh mục"))?;
        let ex_key = existing.and_then(|e| e.get("criterion_key").and_then(|v| v.as_str()));
        let key = d.get("criterion_key").and_then(|v| v.as_str()).or(ex_key);
        let pts = d.get("points").and_then(|v| v.as_f64()).or_else(|| if item.min || item.code == "khac" { existing.map(|e| vf(e, "points")) } else { None });
        let res = resolve_violation(&code, &form, key, pts).map_err(bad)?;
        let pick_b = |k: &str, def: bool| jbool(d, k).or_else(|| existing.map(|e| vi(e, k) != 0)).unwrap_or(def);
        let (excused, demote, discipline) = (pick_b("excused", false), pick_b("demote", false), pick_b("discipline", item.discipline));
        let changed = existing.map(|e| (excused != (vi(e, "excused") != 0)) || (demote != (vi(e, "demote") != 0)) || (discipline != (vi(e, "discipline") != 0))).unwrap_or(excused || demote || discipline != item.discipline);
        if changed && !Self::can_decide_violation(actor) {
            return Err(forbidden(&format!("Chỉ {}/Giám đốc ghi nhận quyết định miễn trừ (khách quan, bất khả kháng), hạ 01 bậc hoặc kỷ luật", cau_hinh::phong_hc(&self.db).await)));
        }
        if item.discipline && !Self::can_decide_violation(actor) {
            return Err(forbidden(&format!("Chỉ {}/Giám đốc ghi nhận kỷ luật, khởi tố, tạm giữ, tạm giam", cau_hinh::phong_hc(&self.db).await)));
        }
        let note = d.get("excuse_note").and_then(|v| v.as_str()).map(String::from).or_else(|| existing.and_then(|e| e.get("excuse_note").and_then(|v| v.as_str()).map(String::from)));
        if excused && note.as_deref().unwrap_or("").trim().is_empty() {
            return Err(bad("Cần ghi căn cứ không trừ điểm (nguyên nhân khách quan, bất khả kháng hoặc được người có thẩm quyền chấp thuận)"));
        }
        let times = pick_i("times").filter(|t| (1..=31).contains(t)).unwrap_or(1);
        let desc = d.get("description").and_then(|v| v.as_str()).map(String::from).or_else(|| existing.and_then(|e| e.get("description").and_then(|v| v.as_str()).map(String::from))).filter(|s| !s.is_empty());
        Ok(vec![
            ("user_id", Arg::I(uid)), ("department_id", Arg::from(vopt(&usr, "department_id"))), ("date", Arg::S(date)), ("code", Arg::S(code)),
            ("criterion_key", Arg::from(res.criterion_key)), ("form_code", Arg::S(form)), ("times", Arg::I(times)), ("points", Arg::F(res.points)),
            ("total_points", Arg::F(round2(res.points * times as f64))), ("description", Arg::from(desc)),
            ("criticism", Arg::I(pick_b("criticism", item.criticism) as i64)), ("reminder", Arg::I(pick_b("reminder", item.reminder) as i64)),
            ("discipline", Arg::I(discipline as i64)), ("demote", Arg::I(demote as i64)), ("excused", Arg::I(excused as i64)),
            ("excuse_note", Arg::from(if excused { note } else { None })), ("late_minutes", Arg::from(pick_i("late_minutes"))), ("late_days", Arg::from(pick_i("late_days"))),
        ])
    }
    pub async fn create_violation(&self, u: &User, d: &Value) -> R<Value> {
        let cols = self.build_violation(u, d, None).await?;
        let t = now_str();
        let mut names: Vec<&str> = cols.iter().map(|c| c.0).collect();
        let mut args: Vec<Arg> = cols.into_iter().map(|c| c.1).collect();
        names.extend(["source", "created_by", "created_at", "updated_at"]);
        args.extend([Arg::S("manual".into()), Arg::I(u.id), Arg::S(t.clone()), Arg::S(t)]);
        let id = self.insert_id(&format!("INSERT INTO kpi_violations ({}) VALUES ({})", names.join(", "), vec!["?"; names.len()].join(", ")), &args).await?;
        Ok(json!({"id": id}))
    }
    pub async fn update_violation(&self, u: &User, id: i64, d: &Value) -> R<Value> {
        let v = self.one("SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL", &a![id]).await?.ok_or_else(|| not_found("Không tìm thấy vi phạm"))?;
        let cols = self.build_violation(u, d, Some(&v)).await?;
        let sets: Vec<String> = cols.iter().map(|c| format!("{} = ?", c.0)).collect();
        let mut args: Vec<Arg> = cols.into_iter().map(|c| c.1).collect();
        args.push(Arg::S(now_str()));
        args.push(Arg::I(id));
        self.exec(&format!("UPDATE kpi_violations SET {}, updated_at = ? WHERE id = ?", sets.join(", ")), &args).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn delete_violation(&self, u: &User, id: i64) -> R<Value> {
        let v = self.one("SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL", &a![id]).await?.ok_or_else(|| not_found("Không tìm thấy vi phạm"))?;
        if !self.can_record_for(u, vi(&v, "user_id")).await {
            return Err(forbidden("Bạn không có quyền xóa vi phạm này"));
        }
        self.assert_ledger_editable(vi(&v, "user_id"), vs(&v, "date")).await?;
        self.exec("UPDATE kpi_violations SET deleted_at = ? WHERE id = ?", &a![now_str(), id]).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn list_violations(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let today = today_str();
        let month = q.get("month").filter(|m| m.len() == 7).cloned().unwrap_or_else(|| today[..7].to_string());
        let (from, to) = match (q.get("from"), q.get("to")) {
            (Some(f), Some(t)) if valid_date(f) && valid_date(t) => (f.clone(), t.clone()),
            _ => {
                let (y, m) = (month[..4].parse::<i64>().unwrap_or(2026), month[5..7].parse::<i64>().unwrap_or(1).clamp(1, 12));
                month_range(y, m)
            }
        };
        let (mut wh, mut args): (String, Vec<Arg>) = if Self::can_see_all(u) {
            ("1=1".into(), vec![])
        } else if !u.managed_dept_ids.is_empty() {
            (format!("(v.user_id = ? OR v.department_id IN ({}))", u.managed_dept_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",")),
             std::iter::once(Arg::I(u.id)).chain(u.managed_dept_ids.iter().map(|d| Arg::I(*d))).collect())
        } else {
            ("v.user_id = ?".into(), vec![Arg::I(u.id)])
        };
        let mut pre = vec![Arg::S(from.clone()), Arg::S(to.clone())];
        pre.append(&mut args);
        let mut args = pre;
        if let Some(x) = q.get("user_id").and_then(|v| v.parse::<i64>().ok()) {
            wh.push_str(" AND v.user_id = ?");
            args.push(Arg::I(x));
        }
        if let Some(x) = q.get("department_id").and_then(|v| v.parse::<i64>().ok()) {
            wh.push_str(" AND v.department_id = ?");
            args.push(Arg::I(x));
        }
        if let Some(x) = q.get("code").filter(|s| !s.is_empty()) {
            wh.push_str(" AND v.code = ?");
            args.push(Arg::S(x.clone()));
        }
        let rows = self.all(&format!("SELECT v.*, u.full_name, d.name AS department_name, r.full_name AS recorder_name FROM kpi_violations v JOIN users u ON u.id = v.user_id \
            LEFT JOIN departments d ON d.id = v.department_id LEFT JOIN users r ON r.id = v.created_by WHERE v.deleted_at IS NULL AND v.date BETWEEN ? AND ? AND {wh} \
            ORDER BY v.date DESC, v.id DESC LIMIT 2000"), &args).await?;
        let (per, alerts) = self.ledger_calc(&rows).await?;
        let mut out = vec![];
        for v in rows.into_iter().map(Self::decorate_violation) {
            let mut v = v;
            v["calc"] = per.get(&vi(&v, "id")).cloned().unwrap_or(Value::Null);
            v["file_count"] = json!(self.val("SELECT COUNT(*) FROM files WHERE entity = 'kpi_violation' AND entity_id = ? AND deleted_at IS NULL", &a![vi(&v, "id")]).await.unwrap_or(0));
            v["can_edit"] = json!(self.can_record_for(u, vi(&v, "user_id")).await);
            out.push(v);
        }
        Ok(json!({"from": from, "to": to, "rows": out, "alerts": alerts,
            "can": {"record": u.can(PERM_RECORD) || u.is_admin, "decide": Self::can_decide_violation(u), "manage": u.can(PERM_MANAGE), "seeAll": Self::can_see_all(u)}}))
    }
    pub async fn form_of(&self, u: &User, uid: i64, date: &str) -> R<Value> {
        self.one("SELECT id FROM users WHERE id = ?", &a![uid]).await?.ok_or_else(|| bad("Chưa chọn người vi phạm"))?;
        // Mẫu phiếu (nhóm vị trí việc làm) chỉ trả cho chính mình hoặc người mà người gọi được ghi vi phạm — không lộ của phòng khác.
        if uid != u.id && !self.can_record_for(u, uid).await {
            return Err(forbidden("Bạn không có quyền ghi nhận vi phạm cho người này (trưởng phòng chỉ ghi nhận cho phòng mình; không tự ghi nhận của chính mình)"));
        }
        let date = if valid_date(date) { date.to_string() } else { today_str() };
        let fc = self.form_code_at(uid, &date).await?;
        let f = raw_json()["forms"][&fc].clone();
        let crits: Vec<Value> = f["criteria"].as_array().cloned().unwrap_or_default().iter().map(|c| json!({"key": c["key"], "no": c["no"], "group": c["group"], "label": c["label"], "max": c["max"]})).collect();
        let codes: Vec<&str> = data().catalog.iter().filter(|i| catalog_applies(i, &fc)).map(|i| i.code.as_str()).collect();
        Ok(json!({"form_code": fc, "form_name": f["name"], "can_record": self.can_record_for(u, uid).await, "criteria": crits, "codes": codes}))
    }
}

// ═══ Thực thể per-object ══════════════════════════════════════════════════════════════════════
/// `kpi_evaluation`: chỉ người được đánh giá, người có quyền xem-tất-cả/quản lý hoặc trưởng phòng/người nhận xét xem được.
pub struct KpiEvaluationEntity(pub KpiService);
#[async_trait]
impl EntityAccess for KpiEvaluationEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.0.get_eval(id).await {
            Ok(Some(ev)) => self.0.can_view_eval(user, &ev).await,
            _ => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Ok(Some(ev)) = self.0.get_eval(id).await else { return false };
        let Ok(Some(p)) = self.0.get_period(vi(&ev, "period_id")).await else { return false };
        self.0.actions_for(user, &ev, &p).await["attach"].as_bool().unwrap_or(false)
    }
}
/// `kpi_violation`: người bị ghi nhận, người ghi sổ có quyền, quản lý họ, hoặc quyền xem-tất-cả.
pub struct KpiViolationEntity(pub KpiService);
#[async_trait]
impl EntityAccess for KpiViolationEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.0.one("SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL", &a![id]).await {
            Ok(Some(v)) => self.0.can_view_violation(user, &v).await,
            _ => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.0.one("SELECT user_id FROM kpi_violations WHERE id = ? AND deleted_at IS NULL", &a![id]).await {
            Ok(Some(v)) => self.0.can_record_for(user, vi(&v, "user_id")).await || KpiService::can_decide_violation(user),
            _ => false,
        }
    }
}

/// Seed quyền + mặc định theo vai trò (khớp `permissions` + `roleDefaults` của Node; idempotent).
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    for (code, name) in [
        (PERM_MANAGE, "Quản lý kỳ đánh giá; rà soát, tổng hợp phiếu; chốt tổng hợp quý (Phòng HCTH)"),
        (PERM_APPROVE, "Chấm điểm thực tế, xếp loại, phê duyệt phiếu và kết quả quý; trả lời kiến nghị (Giám đốc)"),
        (PERM_VIEW_ALL, "Xem kết quả đánh giá, xếp loại toàn cơ quan"),
        (PERM_RECORD, "Ghi sổ theo dõi vi phạm (HCTH: toàn cơ quan; trưởng phòng: phòng mình)"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'kpi', ?)").bind(code).bind(name).execute(db).await?;
    }
    for (role, perms) in [("director", vec![PERM_APPROVE, PERM_VIEW_ALL]), ("hr", vec![PERM_MANAGE, PERM_VIEW_ALL, PERM_RECORD]), ("manager", vec![PERM_RECORD])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT r.id, ? FROM roles r WHERE r.code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

// ═══ HTTP ═════════════════════════════════════════════════════════════════════════════════════
type Svc = Extension<KpiService>;
fn j(r: R<Value>) -> Out {
    r.map(|v| Json(v).into_response()).map_err(into_resp)
}
fn need(u: &User, perms: &[&str]) -> Result<(), axum::response::Response> {
    if perms.iter().any(|p| u.can(p)) {
        Ok(())
    } else {
        Err(into_resp((axum::http::StatusCode::FORBIDDEN, "bạn không có quyền dùng chức năng này".into())))
    }
}

async fn meta(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    let phong = cau_hinh::phong_hc(&s.db).await;
    let raw = raw_json();
    let catalog: Vec<Value> = data().catalog.iter().map(|c| json!({"code": c.code, "scope": c.scope, "label": c.label, "points": c.points, "p1B": c.p_1b, "min": c.min,
        "choose": c.choose, "counter": c.counter, "criticism": c.criticism, "reminder": c.reminder, "discipline": c.discipline, "noCriterion": c.no_criterion}))
        .collect();
    ok(json!({"version": data().current_version, "groups": raw["groups"], "forms": raw["forms"], "catalog": catalog, "ranks": raw["ranks"], "rankOrder": raw["rank_order"], "rules": raw["rules"],
        "statuses": {"draft": status_label("draft", &phong), "submitted": status_label("submitted", &phong), "dept_reviewed": status_label("dept_reviewed", &phong), "hr_reviewed": status_label("hr_reviewed", &phong), "approved": status_label("approved", &phong)},
        "steps": STEPS,
        "perms": {"manage": u.can(PERM_MANAGE), "approve": u.can(PERM_APPROVE), "viewAll": KpiService::can_see_all(&u), "record": u.can(PERM_RECORD) || u.is_admin, "managedDeptIds": u.managed_dept_ids},
        "modules": {"tasks": true, "timeoff": true, "meetings": true, "news": true}}))
}
/// Danh sách kỳ kèm số phiếu toàn cơ quan: chỉ người xem được phiếu của người khác (cùng điều kiện với chi tiết kỳ).
fn need_period_access(u: &User) -> Result<(), axum::response::Response> {
    if KpiService::can_see_all(u) || !u.managed_dept_ids.is_empty() {
        Ok(())
    } else {
        Err(into_resp(forbidden("Bạn chỉ xem được phiếu đánh giá của mình (trang Đánh giá xếp loại)")))
    }
}
async fn periods_list(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    need_period_access(&u)?;
    j(s.list_periods().await)
}
/// Sau khi một bước trên phiếu thành công: nhật ký, thông báo đúng người, sự kiện A3.
async fn after_eval(st: &AppState, s: &KpiService, u: &User, id: i64, action: &str, event: &str, reason: &str) {
    let Ok(Some(ev)) = s.one("SELECT e.*, us.full_name, p.name AS period_name FROM kpi_evaluations e JOIN users us ON us.id = e.user_id JOIN kpi_periods p ON p.id = e.period_id WHERE e.id = ?", &a![id]).await else { return };
    let (name, period, owner, status) = (vs(&ev, "full_name"), vs(&ev, "period_name"), vi(&ev, "user_id"), vs(&ev, "status"));
    let me = s.name_of(Some(u.id)).await;
    let approvers = || async {
        if vi(&ev, "is_director") != 0 { s.perm_users(PERM_MANAGE).await } else { match s.director_id().await.filter(|d| *d != owner) { Some(d) => vec![d], None => s.perm_users(PERM_APPROVE).await } }
    };
    let phong = cau_hinh::phong_hc(&s.db).await;
    let (ids, title, body): (Vec<i64>, String, String) = match action {
        "submit" if status == "submitted" => (s.dept_reviewer_ids(&ev).await, format!("{} nộp phiếu tự đánh giá {period}", me), "Đề nghị nhận xét, đề xuất điểm (bước 2)".into()),
        "submit" => (s.perm_users(PERM_MANAGE).await, format!("{} nộp phiếu tự đánh giá {period}", me), "Đề nghị rà soát, tổng hợp (bước 3)".into()),
        "forward" if status == "dept_reviewed" => (s.perm_users(PERM_MANAGE).await, format!("Phiếu đánh giá {name} ({period}) chờ {phong} tổng hợp"), format!("Trưởng phòng {} đã nhận xét", me)),
        "forward" => (approvers().await, format!("Trình phê duyệt phiếu đánh giá {name} ({period})"), format!("{phong} đã rà soát, tổng hợp (bước 3)")),
        "approve" => (vec![owner], format!("Kết quả đánh giá, xếp loại {period}: {}", rank_label(vs(&ev, "final_rank"))), format!("Điểm chính thức: {}", fmt_num(vf(&ev, "official_score")))),
        "return" => {
            let to = match status { "draft" => vec![owner], "submitted" => s.dept_reviewer_ids(&ev).await, _ => s.perm_users(PERM_MANAGE).await };
            (to, format!("Phiếu đánh giá {name} ({period}) bị trả lại"), format!("{}: {reason}", me))
        }
        "revoke" => (vec![owner], format!("Thu hồi phê duyệt kết quả đánh giá {period}"), reason.to_string()),
        "appeal" => {
            let mut to = approvers().await;
            to.extend(s.perm_users(PERM_MANAGE).await);
            (to, format!("{} kiến nghị kết quả đánh giá {period}", me), reason.chars().take(300).collect())
        }
        _ => (vec![], String::new(), String::new()),
    };
    s.notify(&ids, "kpi", &title, &body, &format!("/kpi/evaluations/{id}"), Some(("kpi_evaluation", id)), u.id).await;
    s.audit(u.id, &format!("kpi.evaluation.{action}"), "kpi_evaluation", id, &format!("Phiếu {name} — {period}{}{reason}", if reason.is_empty() { "" } else { ": " })).await;
    st.events.emit(event, json!({"id": id, "type": "kpi_evaluation", "user_id": owner, "status": status, "actor_id": u.id}));
}
async fn after_period(st: &AppState, s: &KpiService, u: &User, id: i64, action: &str, summary: &str) {
    s.audit(u.id, &format!("kpi.period.{action}"), "kpi_period", id, summary).await;
    let event = match action { "create" => "kpi.period.created", "delete" => "kpi.period.deleted", _ => "kpi.period.updated" };
    st.events.emit(event, json!({"id": id, "type": "kpi_period", "actor_id": u.id}));
}
async fn period_create(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.create_period(&u, &b).await;
    if let Ok(v) = &r {
        let id = vi(v, "id");
        if let Ok(Some(p)) = s.get_period(id).await {
            for e in s.all("SELECT id, user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL", &a![id]).await.unwrap_or_default() {
                s.notify(&[vi(&e, "user_id")], "kpi.open", &format!("Mở kỳ đánh giá, xếp loại {}", vs(&p, "name")), &format!("Đề nghị tự chấm điểm, lập báo cáo tự đánh giá và nộp phiếu trước ngày {}.", fmt_date(vs(&p, "deadline"))),
                    &format!("/kpi/evaluations/{}", vi(&e, "id")), Some(("kpi_evaluation", vi(&e, "id"))), u.id).await;
            }
            after_period(&st, &s, &u, id, "create", &format!("Mở kỳ đánh giá {} ({} phiếu)", vs(&p, "name"), vi(v, "created"))).await;
        }
    }
    j(r)
}
async fn period_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.period_detail(&u, id).await)
}
async fn period_update(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let before = s.get_period(id).await.map_err(into_resp)?;
    let r = s.update_period(id, &b).await;
    if r.is_ok() {
        if jbool(&b, "peer_enabled") == Some(true) && before.as_ref().map(|p| vi(p, "peer_enabled") == 0).unwrap_or(false) {
            let ids: Vec<i64> = s.all("SELECT user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL", &a![id]).await.unwrap_or_default().iter().map(|x| vi(x, "user_id")).collect();
            let name = before.as_ref().map(|p| vs(p, "name").to_string()).unwrap_or_default();
            s.notify(&ids, "kpi.peer", &format!("Lấy ý kiến đồng nghiệp {name}"), "Đề nghị đánh giá, góp ý đồng nghiệp cùng phòng theo Mẫu 2A/2B (Quy chế Điều 10, bước 2).", &format!("/kpi/peer/{id}"), None, u.id).await;
        }
        after_period(&st, &s, &u, id, "update", "Cập nhật kỳ đánh giá").await;
    }
    j(r)
}
async fn period_lock(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.set_lock(id, true).await;
    if r.is_ok() {
        after_period(&st, &s, &u, id, "lock", "Khóa kỳ").await;
    }
    j(r)
}
async fn period_unlock(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.set_lock(id, false).await;
    if r.is_ok() {
        after_period(&st, &s, &u, id, "unlock", "Mở khóa kỳ").await;
    }
    j(r)
}
async fn period_sync(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.sync_users(&u, id).await;
    if r.is_ok() {
        after_period(&st, &s, &u, id, "sync_users", "Bổ sung phiếu cho kỳ").await;
    }
    j(r)
}
async fn period_delete(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.delete_period(id).await;
    if r.is_ok() {
        after_period(&st, &s, &u, id, "delete", "Xóa kỳ").await;
    }
    j(r)
}
async fn eval_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.evaluation_detail(&u, id).await)
}
/// Dòng 516 — POST, không GET: đây là một HÀNH ĐỘNG người dùng bấm, và nó đọc lại thống kê của cả kỳ.
async fn eval_suggestions(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.suggestions_again(&u, id).await)
}

async fn eval_scores(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let r: R<Value> = async {
        let (ev, period) = s.load_eval(&u, id).await?;
        let column = txt(&b, "column").unwrap_or_default();
        let after = s.save_column(&u, &ev, &period, &column, &b).await?;
        s.audit(u.id, "kpi.evaluation.save", "kpi_evaluation", id, &format!("Lưu điểm ({column}) — {}, {}", vs(&ev, "full_name"), vs(&period, "name"))).await;
        Ok(json!({"ok": true, "calc": s.compute_eval(&after, &period).await?}))
    }
    .await;
    done(&st, "kpi.evaluation.updated", "kpi_evaluation", id, u.id, r)
}
async fn eval_submit(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.submit(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "submit", "kpi.evaluation.submitted", "").await;
    }
    j(r)
}
async fn eval_forward(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.forward(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "forward", "kpi.evaluation.forwarded", "").await;
    }
    j(r)
}
async fn eval_approve(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.approve(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "approve", "kpi.evaluation.approved", "").await;
    }
    j(r)
}
async fn eval_return(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.return_back(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "return", "kpi.evaluation.returned", &txt(&b, "reason").unwrap_or_default()).await;
    }
    j(r)
}
async fn eval_revoke(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.revoke(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "revoke", "kpi.evaluation.revoked", &txt(&b, "reason").unwrap_or_default()).await;
    }
    j(r)
}
async fn eval_appeal(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = s.create_appeal(&u, id, &b).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "appeal", "kpi.evaluation.appealed", &txt(&b, "content").unwrap_or_default()).await;
    }
    j(r)
}
async fn eval_delete(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let r = s.remove_eval(&u, id).await;
    if r.is_ok() {
        after_eval(&st, &s, &u, id, "delete", "kpi.evaluation.deleted", &delete_reason(b)).await;
    }
    j(r)
}
async fn appeal_respond(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let r = s.respond_appeal(&u, aid, &b).await;
    if r.is_ok() {
        if let Ok(Some(ap)) = s.one("SELECT * FROM kpi_appeals WHERE id = ?", &a![aid]).await {
            let lb = match vs(&ap, "result") { "accepted" => "Chấp nhận kiến nghị", "partial" => "Chấp nhận một phần", _ => "Không chấp nhận" };
            let link = if vs(&ap, "target_type") == "evaluation" { format!("/kpi/evaluations/{}", vi(&ap, "target_id")) } else { "/kpi/quarter".into() };
            s.notify(&[vi(&ap, "user_id")], "kpi.appeal", &format!("Trả lời kiến nghị: {lb}"), &format!("{} — Nếu vẫn không đồng ý, được kiến nghị lên cấp trên trực tiếp (Quy chế Điều 10 khoản 3).", vs(&ap, "response").chars().take(300).collect::<String>()), &link, None, u.id).await;
            s.audit(u.id, "kpi.appeal.respond", "kpi_appeal", aid, &format!("Trả lời kiến nghị: {lb}")).await;
        }
    }
    done(&st, "kpi.appeal.answered", "kpi_appeal", aid, u.id, r)
}
async fn bulk_approve(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_APPROVE, PERM_MANAGE])?;
    let ids: Vec<i64> = b.get("ids").and_then(|v| v.as_array()).map(|x| x.iter().filter_map(|y| y.as_i64()).collect()).unwrap_or_default();
    let r = s.bulk_approve(&u, &ids).await;
    if let Ok(v) = &r {
        for id in v["approved"].as_array().into_iter().flatten().filter_map(|x| x["id"].as_i64()) {
            after_eval(&st, &s, &u, id, "approve", "kpi.evaluation.approved", "").await;
        }
    }
    j(r)
}
async fn viol_catalog(AuthUser(_u): AuthUser) -> Out {
    ok(json!(data().catalog.iter().map(|c| json!({"code": c.code, "scope": c.scope, "label": c.label, "points": c.points, "p1B": c.p_1b, "min": c.min, "choose": c.choose,
        "counter": c.counter, "criticism": c.criticism, "reminder": c.reminder, "discipline": c.discipline, "noCriterion": c.no_criterion})).collect::<Vec<_>>()))
}
async fn viol_form_of(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, &[PERM_RECORD])?;
    j(s.form_of(&u, q.get("user_id").and_then(|v| v.parse().ok()).unwrap_or(0), q.get("date").map(String::as_str).unwrap_or("")).await)
}
async fn viol_list(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    j(s.list_violations(&u, &q).await)
}
/// Lý do người xóa nhập (không bắt buộc ở máy chủ, giống bản cũ) — chỉ để ghi nhật ký.
fn delete_reason(b: Option<Json<Value>>) -> String {
    b.and_then(|Json(v)| v.get("reason").and_then(Value::as_str).map(|s| s.trim().chars().take(500).collect())).unwrap_or_default()
}
async fn after_violation(st: &AppState, s: &KpiService, u: &User, id: i64, action: &str, event: &str, reason: &str) {
    s.audit(u.id, &format!("kpi.violation.{action}"), "kpi_violation", id, &format!("Sổ theo dõi vi phạm{}{reason}", if reason.is_empty() { "" } else { ": " })).await;
    st.events.emit(event, json!({"id": id, "type": "kpi_violation", "actor_id": u.id}));
}
async fn viol_create(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_RECORD])?;
    let r = s.create_violation(&u, &b).await;
    if let Ok(v) = &r {
        let id = vi(v, "id");
        s.attach_files(u.id, &b, "kpi_violation", id).await;
        s.notify_violation(u.id, id, "Ghi nhận").await;
        after_violation(&st, &s, &u, id, "create", "kpi.violation.created", "").await;
    }
    j(r)
}
async fn viol_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let r: R<Value> = async {
        let v = s.one("SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL", &a![id]).await?.ok_or_else(|| not_found("Không tìm thấy vi phạm"))?;
        if !s.can_view_violation(&u, &v).await {
            return Err(not_found("Không tìm thấy vi phạm"));
        }
        let mut out = KpiService::decorate_violation(v.clone());
        out["full_name"] = json!(s.name_of(vopt(&v, "user_id")).await);
        out["can_edit"] = json!(s.can_record_for(&u, vi(&v, "user_id")).await);
        Ok(out)
    }
    .await;
    j(r)
}
async fn viol_update(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_RECORD])?;
    let key = |s: &KpiService| { let s = s.clone(); async move { s.one("SELECT excused, times, code FROM kpi_violations WHERE id = ?", &a![id]).await.ok().flatten() } };
    let before = key(&s).await;
    let r = s.update_violation(&u, id, &b).await;
    if r.is_ok() {
        s.attach_files(u.id, &b, "kpi_violation", id).await;
        if key(&s).await != before {
            s.notify_violation(u.id, id, "Điều chỉnh").await;
        }
        after_violation(&st, &s, &u, id, "update", "kpi.violation.updated", "").await;
    }
    j(r)
}
async fn viol_delete(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_RECORD])?;
    let r = s.delete_violation(&u, id).await;
    if r.is_ok() {
        after_violation(&st, &s, &u, id, "delete", "kpi.violation.deleted", &delete_reason(b)).await;
    }
    j(r)
}

/// Route tĩnh TRƯỚC route `{id}` (axum `{id}` thiếu phương thức → 405, không rơi proxy).
pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/kpi/meta", get(meta))
        .route("/api/kpi/periods", get(periods_list).post(period_create))
        .route("/api/kpi/periods/{id}", get(period_get).put(period_update).delete(period_delete))
        .route("/api/kpi/periods/{id}/lock", post(period_lock))
        .route("/api/kpi/periods/{id}/unlock", post(period_unlock))
        .route("/api/kpi/periods/{id}/sync-users", post(period_sync))
        .route("/api/kpi/evaluations/{id}", get(eval_get).delete(eval_delete))
        .route("/api/kpi/evaluations/{id}/evidence", get(evidence::evidence_get))
        // Dòng 516 — tính lại gợi ý khi phiếu còn nháp, không phải tải lại cả phiếu
        .route("/api/kpi/evaluations/{id}/suggestions", post(eval_suggestions))
        .route("/api/kpi/evaluations/{id}/scores", put(eval_scores))
        .route("/api/kpi/evaluations/{id}/submit", post(eval_submit))
        .route("/api/kpi/evaluations/{id}/forward", post(eval_forward))
        .route("/api/kpi/evaluations/{id}/approve", post(eval_approve))
        .route("/api/kpi/evaluations/{id}/return", post(eval_return))
        .route("/api/kpi/evaluations/{id}/revoke", post(eval_revoke))
        .route("/api/kpi/evaluations/{id}/appeals", post(eval_appeal))
        .route("/api/kpi/bulk-approve", post(bulk_approve))
        .route("/api/kpi/appeals/{aid}/respond", post(appeal_respond))
        .route("/api/kpi/violations/catalog", get(viol_catalog))
        .route("/api/kpi/violations/form-of", get(viol_form_of))
        .route("/api/kpi/violations", get(viol_list).post(viol_create))
        .route("/api/kpi/violations/{id}", get(viol_get).put(viol_update).delete(viol_delete))
        .merge(quarter::routes())
        .merge(annual::routes())
        .merge(products::routes())
}
pub fn routes_with(svc: KpiService) -> Router<crate::AppState> {
    routes().layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    #[test]
    fn delete_reason_trimmed_and_capped() {
        assert_eq!(super::delete_reason(None), "");
        let b = axum::Json(serde_json::json!({"reason": format!("  {}  ", "a".repeat(600))}));
        assert_eq!(super::delete_reason(Some(b)).len(), 500);
    }

    use super::*;

    #[test]
    fn ten_phong_trong_nhan_va_ghi_chu_quy_theo_tham_so() {
        assert_eq!(status_label("dept_reviewed", "Văn phòng"), "Chờ Văn phòng rà soát, tổng hợp");
        assert_eq!(status_label("draft", "Văn phòng"), status_label("draft", cau_hinh::PHONG_HC_MAC_DINH));
        let thang = |month| MonthIn { month, score: Some(92.0), demote_late30: true, ..Default::default() };
        let r = quarter_summary(&[thang(10), thang(11)], None, "Văn phòng");
        let ghi = r["notes"].to_string();
        assert_eq!(ghi.matches("Văn phòng báo cáo Giám đốc").count(), 2, "{ghi}");
        assert!(!ghi.contains("HCTH"), "{ghi}");
    }

    #[tokio::test]
    async fn tham_quyen_mac_dinh_giu_nguyen_va_theo_cau_hinh() {
        let db = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let dat = |k: &'static str, v: &'static str| sqlx::query("INSERT OR REPLACE INTO settings VALUES (?, ?)").bind(k).bind(v).execute(&db);
        let s = KpiService::new(db.clone());
        let goc = "Thẩm quyền đánh giá, xếp loại đối với Giám đốc Ban QLDA: Chủ tịch UBND phường Bình Quới (Quy chế Điều 5 khoản 1). Phiếu do Giám đốc tự đánh giá; Phòng HCTH tổng hợp hồ sơ, ghi nhận kết quả theo quyết định của Chủ tịch UBND phường.";
        let t = s.tham_quyen().await;
        assert_eq!((t.chu_tich.as_str(), t.ghi_chu.as_str()), ("Chủ tịch UBND phường", goc));
        // Ghi đúng giá trị mặc định vào org.* cũng không đổi chữ.
        dat("org.parent", "\"Ủy ban nhân dân phường Bình Quới\"").await.unwrap();
        dat("org.short_name", "\"Ban QLDA Bình Quới\"").await.unwrap();
        assert_eq!(s.tham_quyen().await.ghi_chu, goc);

        dat("org.parent", "\"Ủy ban nhân dân xã Thử\"").await.unwrap();
        dat("org.short_name", "\"Ban Thử\"").await.unwrap();
        let t = s.tham_quyen().await;
        assert_eq!(t.chu_tich, "Chủ tịch UBND xã Thử");
        assert!(t.ghi_chu.contains("Giám đốc Ban Thử: Chủ tịch UBND xã Thử (") && !t.ghi_chu.contains("Bình Quới"), "{}", t.ghi_chu);
        dat("org.parent", "\"Sở Thử\"").await.unwrap();
        assert_eq!(s.tham_quyen().await.chu_tich, "Thủ trưởng Sở Thử");
        dat("kpi.director_authority", "\"Giám đốc Sở Thử\"").await.unwrap();
        assert_eq!(s.tham_quyen().await.chu_tich, "Giám đốc Sở Thử");
    }

    fn crit(key: &str, group: &str, max: f64) -> Crit {
        Crit { key: key.into(), group: group.into(), no: "1".into(), max, ctype: "score".into(), levels: vec![], auto: None }
    }
    fn viol(id: i64, date: &str, key: &str, points: f64, times: f64) -> ViolIn {
        ViolIn { id, date: date.into(), criterion_key: Some(key.into()), points, times, excused: false }
    }
    #[test]
    fn data_loads_and_forms_complete() {
        let d = data();
        assert_eq!(d.forms.len(), 6);
        assert_eq!(d.catalog.len(), 50);
        assert_eq!(d.forms["1A_CM"].criteria.iter().map(|c| c.max).sum::<f64>(), 100.0);
        assert_eq!(d.forms["1B_LX"].criteria.iter().map(|c| c.max).sum::<f64>(), 99.0); // Mẫu 1B: 99 (ghi chú 19/20 của quy chế)
    }
    #[test]
    fn rounding_and_ranks() {
        assert_eq!(round2(74.995), 75.0);
        assert_eq!(round2(0.1 + 0.2), 0.3);
        assert_eq!(rank_from_score(90.0), "HTXS");
        assert_eq!(rank_from_score(89.99), "HTT");
        assert_eq!(rank_from_score(74.99), "HT");
        assert_eq!(rank_from_score(49.9), "KHT");
        assert_eq!(lower_rank("KHT"), "KHT");
        assert_eq!(tntt_rate("HTT"), 80);
        assert_eq!(fmt_num(1.5), "1,5");
    }
    #[test]
    fn deductions_overflow_to_extra_only_group_i_with_cap() {
        let crits = vec![crit("a", "I", 5.0), crit("b", "II", 2.0)];
        // a: trừ 3 + 4 = 7 > 5 → phần vượt 2 chuyển trừ bổ sung; b: vượt 3 (nhóm II) → bỏ
        let r = apply_deductions(&crits, &[viol(1, "2026-12-01", "a", 3.0, 1.0), viol(2, "2026-12-02", "a", 4.0, 1.0), viol(3, "2026-12-03", "b", 5.0, 1.0)]);
        assert_eq!(r.by_criterion["a"], 5.0);
        assert_eq!(r.extra, 2.0);
        assert_eq!(r.discarded, 3.0);
        // trần 10 điểm/tháng
        let r2 = apply_deductions(&crits, &[viol(1, "2026-12-01", "a", 30.0, 1.0)]);
        assert_eq!(r2.extra, 10.0);
        assert!(r2.extra_raw > r2.extra);
        // miễn trừ không bị trừ
        let mut v = viol(1, "2026-12-01", "a", 3.0, 1.0);
        v.excused = true;
        assert_eq!(apply_deductions(&crits, &[v]).by_criterion["a"], 0.0);
    }
    #[test]
    fn column_caps_by_deduction_and_extra() {
        let crits = vec![crit("a", "I", 5.0), crit("c", "III", 10.0)];
        let mut sc = Map::new();
        sc.insert("a".into(), json!(5.0));
        sc.insert("c".into(), json!(10.0));
        let ded: HashMap<String, f64> = [("a".to_string(), 2.0)].into();
        let col = compute_column(&crits, &sc, &ded, 1.5);
        assert_eq!(col.items["a"]["effective"], 3.0); // 5 − 2
        assert_eq!(col.total, 13.0);
        assert_eq!(col.official, 11.5);
        assert!(col.complete);
        sc.remove("c");
        assert!(!compute_column(&crits, &sc, &ded, 0.0).complete);
    }
    #[test]
    fn classify_rules() {
        let base = |score, crit, cq, disc, dem| ClassIn { score, criticisms: crit, criticisms_quarter: cq, discipline: disc, demote: dem, demote_reason: None, override_rank: None };
        assert_eq!(classify(&base(95.0, 0, None, false, false)).rank.as_deref(), Some("HTXS"));
        assert_eq!(classify(&base(95.0, 1, None, false, false)).rank.as_deref(), Some("HTT")); // có phê bình → không HTXS
        assert_eq!(classify(&base(95.0, 0, Some(2), false, false)).rank.as_deref(), Some("HT")); // ≥2 phê bình/quý → tối đa HT
        assert_eq!(classify(&base(80.0, 0, None, false, true)).rank.as_deref(), Some("HT")); // hạ 01 bậc
        let k = classify(&base(95.0, 0, None, true, true));
        assert_eq!(k.rank.as_deref(), Some("KHT")); // kỷ luật → KHT, không cộng dồn hạ bậc
        assert!(!k.demoted);
        // quyết định của người có thẩm quyền chỉ được thấp hơn kết quả tính
        let mut o = base(80.0, 0, None, false, false);
        o.override_rank = Some("HT");
        assert_eq!(classify(&o).rank.as_deref(), Some("HT"));
        o.override_rank = Some("HTXS");
        assert_eq!(classify(&o).rank.as_deref(), Some("HTT"));
    }
    #[test]
    fn month_flags_demote_counters() {
        let f = |code: &str, times: f64| FlagIn { code: code.into(), times, excused: false, criticism: false, reminder: false, discipline: false, demote: false, label: String::new(), date: String::new() };
        assert!(month_flags(&[f("tg_muon_tu30", 5.0)]).demote_late30);
        assert!(!month_flags(&[f("tg_muon_tu30", 4.0)]).demote);
        assert!(month_flags(&[f("tg_nghi_kp_ngay", 5.0)]).demote); // 5 ngày nghỉ không phép
        assert!(!month_flags(&[f("tg_nghi_kp_nua", 9.0)]).demote); // 9 × 0,5 = 4,5 < 5
        assert!(month_flags(&[f("tg_vang_chao_co", 3.0)]).demote);
    }
    #[test]
    fn quarter_average_and_demote() {
        let m = |month, score: Option<f64>, demoted| MonthIn { month, score, demoted, ..Default::default() };
        let r = quarter_summary(&[m(10, Some(92.0), false), m(11, Some(88.0), false), m(12, Some(80.0), false)], None, cau_hinh::PHONG_HC_MAC_DINH);
        assert_eq!(r["average"], 86.67);
        assert_eq!(r["rank"], "HTT");
        let r2 = quarter_summary(&[m(10, Some(92.0), true), m(11, Some(92.0), false), m(12, Some(92.0), false)], None, cau_hinh::PHONG_HC_MAC_DINH);
        assert_eq!(r2["rank"], "HTT"); // HTXS hạ 01 bậc vì có tháng bị hạ
        let r3 = quarter_summary(&[m(10, None, false)], None, cau_hinh::PHONG_HC_MAC_DINH);
        assert!(r3["rank"].is_null());
    }
    #[test]
    fn resolve_violation_rules() {
        let r = resolve_violation("tg_muon_duoi30", "1A_CM", None, None).unwrap();
        assert_eq!(r.criterion_key.as_deref(), Some("y_thoi_gian"));
        assert_eq!(r.points, 1.0);
        let full = resolve_violation("tg_nghi_kp_ngay", "1A_CM", None, None).unwrap();
        assert_eq!(full.points, 1.0 * 0.0 + 5.0 * 0.0 + if is_form_1b("1A_CM") { 1.0 } else { 5.0 }); // trừ toàn bộ 5 điểm
        assert_eq!(resolve_violation("tg_nghi_kp_ngay", "1B_LX", None, None).unwrap().points, 1.0); // 1B: 01 điểm/lần
        assert!(resolve_violation("kc_tre_han_1_3", "1B_LX", None, None).is_err()); // hành vi chỉ cho 1A
        assert!(resolve_violation("ld_phe_binh_gd", "1A_CM", None, None).is_err()); // chỉ cho Mẫu 1A lãnh đạo
        assert!(resolve_violation("kc_tra_lai_chu_quan", "1A_CM", None, Some(1.0)).is_err()); // dưới mức tối thiểu 1,5
        assert_eq!(resolve_violation("kc_tra_lai_chu_quan", "1A_CM", None, Some(2.0)).unwrap().points, 2.0);
        assert_eq!(form_code_for(Some("support"), Some("guard")), "1B_BV");
        assert_eq!(form_code_for(None, None), "1A_CM");
    }
    #[test]
    fn periods_and_dates() {
        assert_eq!(month_range(2024, 2).1, "2024-02-29");
        assert_eq!(quarter_range(2026, 4), ("2026-10-01".into(), "2026-12-31".into()));
        assert_eq!(period_name("month", 2026, Some(7), 3), "Tháng 07/2026");
        assert_eq!(period_name("quarter", 2026, None, 4), "Quý IV/2026");
        assert_eq!(quarter_of_month(12), 4);
        let cal = Calendar::default();
        assert_eq!(KpiService::add_working_days(&cal, "2026-12-10", 3), "2026-12-15"); // T5 → T6, T2, T3 (bỏ T7/CN)
        assert_eq!(KpiService::working_days_between(&cal, "2026-12-07", "2026-12-13"), 5);
    }
}
