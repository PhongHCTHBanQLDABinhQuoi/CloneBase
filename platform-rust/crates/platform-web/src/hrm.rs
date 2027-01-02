//! hrm — module HỒ SƠ NHÂN SỰ (Lane B, nhánh `module/hrm`). Port phần LÕI (H2) từ `server/modules/hrm/`
//! (`service.js` + `routes.js` + `index.js`). DIALECT SQLITE, dùng CHUNG `app.db` với Node: đọc/ghi các bảng
//! `hrm_*` (schema ở `platform-core/migrations/0013_hrm.sql`) và bảng lõi `users`, `departments`, `positions`.
//!
//! ĐÃ PORT (H2): `GET /people`, `GET|PUT /people/{uid}` (HR sửa thẳng; chính chủ tách theo chính sách tự cập nhật:
//! sửa thẳng / tạo đề xuất), CRUD thẻ con (`contracts|work|salary|rewards|trainings`), `GET /reports`,
//! `GET /export` (CSV), `GET|PUT /settings`, `POST /reminders/run` (hợp đồng + nâng bậc). Gieo quyền
//! `hrm.manage`/`hrm.view_all`, đăng ký thực thể per-object `hrm_contract` + `hrm_profile`.
//!
//! KIỂM QUYỀN 3 TẦNG (sao y Node, KHÔNG nới):
//!   (a) per-request — `hrm.manage` cho ghi/quản trị; `hrm.view_all` xem toàn cơ quan;
//!   (b) per-object  — `can_view_profile`: chính chủ, người có `view_all`/`manage`, hoặc người quản lý phòng/cấp trên trực tiếp;
//!   (c) trường nhạy cảm (CCCD/BHXH/MST/tài khoản/trường tùy chỉnh gắn cờ) — chỉ chính chủ + người có ĐÚNG
//!       `hrm.manage` (`has_sensitive`: kiểm `perms` trực tiếp) ⇒ admin `*` KHÔNG tự có. `/people` luôn `strip_sensitive`.
//!
//! H3 (nhánh `module/hrm-h3`, 2026-12-14): `hrm/h3.rs` = danh mục, trường tùy chỉnh, vị trí việc làm, người phụ
//! thuộc, đề xuất cập nhật, quy định tự cập nhật; `hrm/h4.rs` = giấy tờ, quyết định, tạm nghỉ, biến động nhân sự.
//! VẪN rơi proxy Node: mọi `?format=xlsx`. Tác vụ hằng ngày
//! (áp dụng quyết định 07:00, nhắc việc) do bộ lập lịch Node chạy.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod h3;
mod h4;
mod extra;
mod handover;
mod noi_quy;
pub(crate) use handover::offboard_pending;
mod tpl;
use h3::*;
use h4::*;
use tpl::*;

use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{add_days, bad, conflict, csv_response, db_err, fmt_d_vn, forbidden, guard_csrf, into_resp, not_found, now_str, ok, ok_count, today_str, Out, R};
use async_trait::async_trait;
use axum::extract::{Extension, Path, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{BTreeSet, HashMap};
use time::{Date, Duration, Month};

pub const PERM_MANAGE: &str = "hrm.manage";
pub const PERM_VIEW_ALL: &str = "hrm.view_all";

const STAFF_TYPES: &[(&str, &str)] = &[("vien_chuc", "Viên chức"), ("hdld", "Hợp đồng lao động"), ("hd111", "Hợp đồng theo NĐ 111/2022/NĐ-CP")];
const GRADE_GROUPS: &[(&str, &str)] = &[
    ("high", "Chuyên viên / ngạch trình độ đại học trở lên (chu kỳ 3 năm)"),
    ("low", "Nhân viên / ngạch dưới đại học (chu kỳ 2 năm)"),
    ("none", "Lương thỏa thuận – không nâng bậc định kỳ"),
];
const WORK_STATUS: &[(&str, &str)] = &[("working", "Đang làm việc"), ("leave", "Đang tạm nghỉ"), ("resigned", "Đã thôi việc"), ("retired", "Đã nghỉ hưu")];
// ── H3 ───────────────────────────────────────────────────────────────────────────────────────
const JP_GROUPS: &[(&str, &str)] = &[("leader", "Lãnh đạo, quản lý"), ("professional", "Chuyên môn, nghiệp vụ"), ("support", "Hỗ trợ, phục vụ")];
const LR_CATEGORIES: &[(&str, &str)] = &[("voluntary", "Tự nguyện"), ("involuntary", "Không tự nguyện"), ("retire", "Nghỉ hưu"), ("transfer", "Chuyển công tác"), ("other", "Khác")];
const LR_CAT_KEYS: &[&str] = &["voluntary", "involuntary", "retire", "transfer", "other"];
const DEP_RELATIONS: &[&str] = &["Con", "Vợ", "Chồng", "Cha đẻ", "Mẹ đẻ", "Cha vợ", "Mẹ vợ", "Cha chồng", "Mẹ chồng", "Cha nuôi", "Mẹ nuôi", "Anh ruột", "Chị ruột", "Em ruột", "Ông nội", "Bà nội", "Ông ngoại", "Bà ngoại", "Cháu ruột", "Người khác"];
fn dep_rules(req: bool) -> Vec<Rule> {
    vec![
        r("full_name", "Họ và tên", Ty::S(200), req), r("relation", "Quan hệ", Ty::S(60), req), r("dob", "Ngày sinh", Ty::Date, false),
        r("id_number", "Số định danh/CCCD", Ty::S(20), false), r("tax_code", "Mã số thuế", Ty::S(20), false),
        r("is_tax_dependent", "Đăng ký giảm trừ gia cảnh", Ty::Int(0, 1), false), r("from_date", "Giảm trừ từ ngày", Ty::Date, false),
        r("to_date", "Giảm trừ đến ngày", Ty::Date, false), r("note", "Ghi chú", Ty::S(1000), false),
    ]
}
fn ct_rules(req: bool) -> Vec<Rule> {
    vec![
        r("code", "Mã loại", Ty::S(30), false), r("name", "Tên loại hợp đồng", Ty::S(200), req), r("has_term", "Có thời hạn", Ty::Int(0, 1), false),
        r("remind_days", "Số ngày nhắc trước khi hết hạn", Ty::Int(0, 365), false), r("note", "Ghi chú", Ty::S(1000), false),
        r("sort_order", "Thứ tự", Ty::Int(0, 9999), false), r("active", "Đang dùng", Ty::Int(0, 1), false),
    ]
}
fn lr_rules(req: bool) -> Vec<Rule> {
    vec![
        r("code", "Mã", Ty::S(30), false), r("name", "Lý do nghỉ việc", Ty::S(300), req), r("category", "Nhóm lý do", Ty::Enum(LR_CAT_KEYS), req),
        r("sort_order", "Thứ tự", Ty::Int(0, 9999), false), r("active", "Đang dùng", Ty::Int(0, 1), false),
    ]
}
fn cf_rules(req: bool) -> Vec<Rule> {
    vec![
        r("label", "Tên trường", Ty::S(200), req), r("group_name", "Nhóm", Ty::S(120), false),
        r("field_type", "Kiểu dữ liệu", Ty::Enum(&["text", "number", "date", "select", "multiselect", "bool"]), req),
        r("required", "Bắt buộc", Ty::Int(0, 1), false), r("sensitive", "Nhạy cảm", Ty::Int(0, 1), false), r("help", "Hướng dẫn", Ty::S(500), false),
        r("sort_order", "Thứ tự", Ty::Int(0, 9999), false), r("active", "Đang dùng", Ty::Int(0, 1), false),
    ]
}
fn pos_rules(req: bool) -> Vec<Rule> {
    vec![
        r("code", "Mã vị trí", Ty::S(30), req), r("name", "Tên vị trí việc làm", Ty::S(200), req),
        r("group_kind", "Nhóm vị trí", Ty::Enum(&["leader", "professional", "support"]), req),
        r("description", "Bản mô tả công việc", Ty::S(10000), false), r("competency", "Khung năng lực", Ty::S(10000), false),
        r("rank_title", "Chức danh nghề nghiệp tương ứng", Ty::S(200), false), r("rank_grade", "Hạng", Ty::S(60), false), r("rank_code", "Mã số CDNN", Ty::S(30), false),
        r("sort_order", "Thứ tự", Ty::Int(0, 9999), false), r("active", "Đang sử dụng", Ty::Int(0, 1), false), r("note", "Ghi chú", Ty::S(2000), false),
    ]
}
fn label_of(list: &[(&str, &str)], k: &str) -> String {
    list.iter().find(|(c, _)| *c == k).map(|(_, n)| n.to_string()).unwrap_or_default()
}

// ── Định nghĩa trường & kiểm dữ liệu ─────────────────────────────────────────────────────────
#[derive(Clone, Copy)]
enum Ty {
    S(usize),
    Date,
    Enum(&'static [&'static str]),
    Int(i64, i64),
    Num(f64, f64),
}
struct Fld {
    key: &'static str,
    label: &'static str,
    group: &'static str, // personal | sensitive | qualification | employment
    ty: Ty,
}
const ST_KEYS: &[&str] = &["vien_chuc", "hdld", "hd111"];
const GG_KEYS: &[&str] = &["high", "low", "none"];
const WS_KEYS: &[&str] = &["working", "leave", "resigned", "retired"];
const NOLIM: i64 = i64::MAX;
const fn f(key: &'static str, label: &'static str, group: &'static str, ty: Ty) -> Fld {
    Fld { key, label, group, ty }
}
/// Trường hồ sơ mở rộng (bảng `hrm_profiles`) — khớp `FIELDS` của `service.js`.
const FIELDS: &[Fld] = &[
    f("birth_place", "Nơi sinh", "personal", Ty::S(200)),
    f("ethnicity", "Dân tộc", "personal", Ty::S(200)),
    f("religion", "Tôn giáo", "personal", Ty::S(200)),
    f("hometown", "Quê quán", "personal", Ty::S(200)),
    f("permanent_address", "Nơi thường trú", "personal", Ty::S(500)),
    f("current_address", "Chỗ ở hiện nay", "personal", Ty::S(500)),
    f("emergency_name", "Người liên hệ khẩn cấp", "personal", Ty::S(200)),
    f("emergency_relation", "Quan hệ với người liên hệ khẩn cấp", "personal", Ty::S(200)),
    f("emergency_phone", "Điện thoại liên hệ khẩn cấp", "personal", Ty::S(30)),
    f("unions", "Đoàn thể (Công đoàn, Đoàn TN…)", "personal", Ty::S(200)),
    f("id_number", "Số CCCD", "sensitive", Ty::S(20)),
    f("id_issue_date", "Ngày cấp CCCD", "sensitive", Ty::Date),
    f("id_issue_place", "Nơi cấp CCCD", "sensitive", Ty::S(200)),
    f("social_insurance_no", "Mã số BHXH", "sensitive", Ty::S(20)),
    f("tax_code", "Mã số thuế cá nhân", "sensitive", Ty::S(20)),
    f("bank_account", "Số tài khoản ngân hàng", "sensitive", Ty::S(40)),
    f("bank_name", "Ngân hàng, chi nhánh", "sensitive", Ty::S(200)),
    f("education_level", "Trình độ chuyên môn", "qualification", Ty::S(200)),
    f("major", "Chuyên ngành", "qualification", Ty::S(200)),
    f("political_theory", "Lý luận chính trị", "qualification", Ty::S(200)),
    f("state_mgmt", "Quản lý nhà nước", "qualification", Ty::S(200)),
    f("it_level", "Tin học", "qualification", Ty::S(200)),
    f("foreign_language", "Ngoại ngữ", "qualification", Ty::S(200)),
    f("party_date", "Ngày vào Đảng", "qualification", Ty::Date),
    f("staff_type", "Loại nhân sự", "employment", Ty::Enum(ST_KEYS)),
    f("rank_title", "Chức danh nghề nghiệp / ngạch", "employment", Ty::S(200)),
    f("rank_code", "Mã ngạch / mã chức danh nghề nghiệp", "employment", Ty::S(30)),
    f("salary_step", "Bậc lương", "employment", Ty::Int(0, 30)),
    f("salary_coef", "Hệ số lương", "employment", Ty::Num(0.0, 20.0)),
    f("step_date", "Ngày hưởng bậc hiện tại", "employment", Ty::Date),
    f("grade_group", "Nhóm chu kỳ nâng bậc", "employment", Ty::Enum(GG_KEYS)),
    f("raise_cycle_months", "Chu kỳ nâng bậc riêng (tháng)", "employment", Ty::Int(0, 120)),
    f("raise_delay_months", "Kéo dài thời hạn nâng bậc (tháng)", "employment", Ty::Int(0, 60)),
    f("position_allowance", "Phụ cấp chức vụ (hệ số)", "employment", Ty::Num(0.0, 5.0)),
    f("seniority_pct", "Phụ cấp thâm niên vượt khung (%)", "employment", Ty::Num(0.0, 100.0)),
    f("other_allowance", "Phụ cấp khác", "employment", Ty::S(200)),
    // Chính sách thuế TNCN riêng của người này (dòng 615): 0 biểu lũy tiến, 1 khoán theo tỷ lệ,
    // 2 không khấu trừ. Bảng lương lấy làm mặc định, vẫn sửa tay được cho từng kỳ.
    f("tax_policy", "Chính sách thuế TNCN", "employment", Ty::Int(0, 2)),
    f("tax_rate", "Tỷ lệ khấu trừ thuế khoán (%)", "employment", Ty::Num(0.0, 100.0)),
    f("job_position_id", "Vị trí việc làm (danh mục)", "employment", Ty::Int(1, NOLIM)),
    f("job_position", "Vị trí việc làm", "employment", Ty::S(200)),
    f("recruited_at", "Ngày tuyển dụng", "employment", Ty::Date),
    f("work_status", "Tình trạng làm việc", "employment", Ty::Enum(WS_KEYS)),
    f("left_at", "Ngày nghỉ việc", "employment", Ty::Date),
    f("leave_reason_id", "Lý do nghỉ việc", "employment", Ty::Int(1, NOLIM)),
    f("left_note", "Ghi chú nghỉ việc", "employment", Ty::S(1000)),
    f("note", "Ghi chú", "employment", Ty::S(3000)),
];
const GENDERS: &[&str] = &["Nam", "Nữ"];
/// Trường thuộc bảng `users` (lõi) do HR cập nhật qua hồ sơ.
const USER_FIELDS: &[Fld] = &[
    f("gender", "Giới tính", "user", Ty::Enum(GENDERS)),
    f("birth_date", "Ngày sinh", "user", Ty::Date),
    f("joined_at", "Ngày vào làm", "user", Ty::Date),
];
fn fld(k: &str) -> Option<&'static Fld> {
    FIELDS.iter().find(|x| x.key == k)
}
fn ufld(k: &str) -> Option<&'static Fld> {
    USER_FIELDS.iter().find(|x| x.key == k)
}
fn is_sensitive_key_static(k: &str) -> bool {
    fld(k).map_or(false, |x| x.group == "sensitive")
}
fn sensitive_keys() -> impl Iterator<Item = &'static str> {
    FIELDS.iter().filter(|x| x.group == "sensitive").map(|x| x.key)
}

struct Rule {
    key: &'static str,
    label: &'static str,
    ty: Ty,
    req: bool,
}
const fn r(key: &'static str, label: &'static str, ty: Ty, req: bool) -> Rule {
    Rule { key, label, ty, req }
}

fn valid_date(s: &str) -> bool {
    parse_ymd(s).is_some() && s.len() == 10
}
/// Kiểm một giá trị theo kiểu (khớp `validate` của `core/http.js`). `Ok(Null)` = rỗng.
fn check_val(v: &Value, ty: Ty, label: &str) -> Result<Value, String> {
    if v.is_null() {
        return Ok(Value::Null);
    }
    if let Value::String(s) = v {
        if s.is_empty() && !matches!(ty, Ty::S(_)) {
            return Ok(Value::Null);
        }
    }
    match ty {
        Ty::S(max) => {
            let s = match v {
                Value::String(s) => s.trim().to_string(),
                o => o.to_string(),
            };
            if s.chars().count() > max {
                return Err(format!("{label} tối đa {max} ký tự"));
            }
            Ok(json!(s))
        }
        Ty::Date => {
            let s = v.as_str().map(|x| x.trim().chars().take(10).collect::<String>()).unwrap_or_default();
            if !valid_date(&s) {
                return Err(format!("{label} không phải ngày hợp lệ"));
            }
            Ok(json!(s))
        }
        Ty::Enum(vals) => {
            let s = v.as_str().unwrap_or("");
            if !vals.contains(&s) {
                return Err(format!("{label} không hợp lệ"));
            }
            Ok(json!(s))
        }
        Ty::Int(lo, hi) => {
            let n = match v {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                Value::Bool(b) => Some(*b as i64 as f64),
                _ => None,
            };
            let n = n.filter(|x| x.fract() == 0.0).ok_or_else(|| format!("{label} phải là số nguyên"))? as i64;
            if n < lo {
                return Err(format!("{label} tối thiểu {lo}"));
            }
            if hi != NOLIM && n > hi {
                return Err(format!("{label} tối đa {hi}"));
            }
            Ok(json!(n))
        }
        Ty::Num(lo, hi) => {
            let n = match v {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                _ => None,
            };
            let n = n.filter(|x| x.is_finite()).ok_or_else(|| format!("{label} phải là số"))?;
            if n < lo {
                return Err(format!("{label} tối thiểu {lo}"));
            }
            if n > hi {
                return Err(format!("{label} tối đa {hi}"));
            }
            Ok(json!(n))
        }
    }
}
/// Kiểm `body` theo `rules`. `partial` = chỉ trường có gửi lên (sửa).
fn validate(body: &Value, rules: &[Rule], partial: bool) -> Result<Vec<(&'static str, Value)>, String> {
    let mut out = vec![];
    for rl in rules {
        match body.get(rl.key) {
            None => {
                if !partial && rl.req {
                    return Err(format!("{} là bắt buộc", rl.label));
                }
            }
            Some(v) => {
                let c = check_val(v, rl.ty, rl.label)?;
                let empty = c.is_null() || (rl.req && c.as_str() == Some(""));
                if rl.req && empty {
                    return Err(format!("{} là bắt buộc", rl.label));
                }
                out.push((rl.key, c));
            }
        }
    }
    Ok(out)
}
fn rules_for(keys: &[&str]) -> Vec<Rule> {
    FIELDS.iter().filter(|x| keys.contains(&x.key)).map(|x| r(x.key, x.label, x.ty, false)).collect()
}
fn user_rules(keys: &[&str]) -> Vec<Rule> {
    USER_FIELDS.iter().filter(|x| keys.contains(&x.key)).map(|x| r(x.key, x.label, x.ty, false)).collect()
}

// ── Thẻ con (CRUD do HR thực hiện) ───────────────────────────────────────────────────────────
struct Sub {
    key: &'static str,
    table: &'static str,
    label: &'static str,
    order: &'static str,
    rules: Vec<Rule>,
    check: fn(&Map<String, Value>) -> Result<(), String>,
    describe: fn(&Map<String, Value>) -> String,
}
fn gs(m: &Map<String, Value>, k: &str) -> String {
    m.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn no_check(_: &Map<String, Value>) -> Result<(), String> {
    Ok(())
}
fn subs() -> Vec<Sub> {
    vec![
        Sub {
            key: "contracts", table: "hrm_contracts", label: "hợp đồng", order: "start_date DESC, id DESC",
            rules: vec![
                r("contract_no", "Số hợp đồng", Ty::S(60), false), r("contract_type", "Loại hợp đồng", Ty::S(150), true),
                r("contract_type_id", "Loại hợp đồng (danh mục)", Ty::Int(1, NOLIM), false), r("signed_date", "Ngày ký", Ty::Date, false),
                r("start_date", "Hiệu lực từ ngày", Ty::Date, true), r("end_date", "Đến ngày", Ty::Date, false), r("note", "note", Ty::S(2000), false),
            ],
            check: |d| {
                if !gs(d, "end_date").is_empty() && !gs(d, "start_date").is_empty() && gs(d, "end_date") < gs(d, "start_date") {
                    return Err("Ngày kết thúc hợp đồng phải sau ngày hiệu lực".into());
                }
                Ok(())
            },
            describe: |d| {
                let t = gs(d, "contract_type");
                let no = gs(d, "contract_no");
                format!("{}{}", if t.is_empty() { "Hợp đồng".to_string() } else { t }, if no.is_empty() { String::new() } else { format!(" số {no}") })
            },
        },
        Sub {
            key: "work", table: "hrm_work_history", label: "quá trình công tác", order: "from_date DESC, id DESC",
            rules: vec![
                r("from_date", "Từ ngày", Ty::Date, true), r("to_date", "Đến ngày", Ty::Date, false), r("unit", "Cơ quan, đơn vị", Ty::S(300), true),
                r("position", "Chức vụ, chức danh", Ty::S(200), false), r("decision_no", "Số quyết định", Ty::S(100), false), r("note", "note", Ty::S(2000), false),
            ],
            check: |d| {
                if !gs(d, "to_date").is_empty() && !gs(d, "from_date").is_empty() && gs(d, "to_date") < gs(d, "from_date") {
                    return Err("“Đến ngày” phải sau “Từ ngày”".into());
                }
                Ok(())
            },
            describe: |d| format!("{} {}", gs(d, "position"), gs(d, "unit")).trim().to_string(),
        },
        Sub {
            key: "salary", table: "hrm_salary_history", label: "diễn biến lương", order: "effective_date DESC, id DESC",
            rules: vec![
                r("effective_date", "Ngày hưởng", Ty::Date, true), r("rank_title", "Ngạch / chức danh nghề nghiệp", Ty::S(200), false),
                r("rank_code", "Mã ngạch", Ty::S(30), false), r("step", "Bậc", Ty::Int(0, 30), false), r("coef", "Hệ số", Ty::Num(0.0, 20.0), false),
                r("seniority_pct", "Thâm niên vượt khung (%)", Ty::Num(0.0, 100.0), false), r("decision_no", "Số quyết định", Ty::S(100), false), r("note", "note", Ty::S(2000), false),
            ],
            check: no_check,
            describe: |d| format!("Diễn biến lương từ ngày {}", gs(d, "effective_date")),
        },
        Sub {
            key: "rewards", table: "hrm_rewards", label: "khen thưởng – kỷ luật", order: "date DESC, id DESC",
            rules: vec![
                r("kind", "Loại", Ty::Enum(&["reward", "discipline"]), true), r("date", "Ngày quyết định", Ty::Date, true), r("decision_no", "Số quyết định", Ty::S(100), false),
                r("form", "Hình thức", Ty::S(300), true), r("reason", "Lý do / thành tích", Ty::S(2000), false), r("level", "Cấp quyết định", Ty::S(200), false),
            ],
            check: no_check,
            describe: |d| format!("{}: {}", if gs(d, "kind") == "discipline" { "Kỷ luật" } else { "Khen thưởng" }, gs(d, "form")),
        },
        Sub {
            key: "trainings", table: "hrm_trainings", label: "đào tạo – bồi dưỡng", order: "from_date DESC, id DESC",
            rules: vec![
                r("course", "Tên khóa học", Ty::S(300), true), r("institution", "Cơ sở đào tạo", Ty::S(300), false), r("from_date", "Từ ngày", Ty::Date, false),
                r("to_date", "Đến ngày", Ty::Date, false), r("certificate", "Văn bằng, chứng chỉ", Ty::S(300), false), r("note", "note", Ty::S(2000), false),
            ],
            check: |d| {
                if !gs(d, "to_date").is_empty() && !gs(d, "from_date").is_empty() && gs(d, "to_date") < gs(d, "from_date") {
                    return Err("“Đến ngày” phải sau “Từ ngày”".into());
                }
                Ok(())
            },
            describe: |d| gs(d, "course"),
        },
    ]
}
fn sub_of(key: &str) -> Sub {
    subs().into_iter().find(|s| s.key == key).expect("thẻ con hợp lệ")
}

// ── Ngày tháng ───────────────────────────────────────────────────────────────────────────────
fn parse_ymd(s: &str) -> Option<Date> {
    let s = s.get(..10)?;
    Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()
}
fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
/// Cộng tháng, kẹp ngày về cuối tháng nếu vượt (khớp `addMonths` Node).
fn add_months(s: &str, m: i64) -> Option<String> {
    let d = parse_ymd(s)?;
    let total = d.year() as i64 * 12 + (d.month() as i64 - 1) + m;
    let (y, mo) = (total.div_euclid(12) as i32, (total.rem_euclid(12) + 1) as u8);
    let first = Date::from_calendar_date(y, Month::try_from(mo).ok()?, 1).ok()?;
    let last = (first + Duration::days(31)).replace_day(1).ok()? - Duration::days(1);
    let day = d.day().min(last.day());
    Some(ymd(Date::from_calendar_date(y, Month::try_from(mo).ok()?, day).ok()?))
}
fn days_between(a: &str, b: &str) -> i64 {
    match (parse_ymd(a), parse_ymd(b)) {
        (Some(x), Some(y)) => (y - x).whole_days(),
        _ => 0,
    }
}
fn norm_no(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace() && !matches!(c, '.' | '-' | '_' | '/')).collect::<String>().to_uppercase()
}
fn vs(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn vi(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64)))
}
fn vf(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}
/// So sánh giá trị JSON kiểu `a ?? null === b ?? null` (số 3 và 3.0 coi như bằng).
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        _ => a == b,
    }
}
fn strip_sensitive(v: &mut Value) {
    if let Some(m) = v.as_object_mut() {
        for k in sensitive_keys() {
            m.remove(k);
        }
    }
}
fn id_param(s: &str) -> Result<i64, Response> {
    s.parse::<i64>().ok().filter(|n| *n > 0).ok_or_else(|| into_resp(not_found("Không tìm thấy")))
}
fn e<T>(x: R<T>) -> Result<T, Response> {
    x.map_err(into_resp)
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
/// Chu kỳ nâng bậc cấu hình (`hrm.raise_cycle_*`).
#[derive(Clone, Copy)]
struct Cycles {
    high: i64,
    low: i64,
    hd111: i64,
}

#[derive(Clone)]
pub struct HrmService {
    db: SqlitePool,
}

struct Applied {
    labels: Vec<String>,
    log: Value,
}

impl HrmService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    // — truy vấn tiện ích
    async fn rows(&self, sql: &str, binds: &[Value]) -> R<Vec<Value>> {
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for b in binds {
            q = bind_one(q, b);
        }
        Ok(q.fetch_all(&self.db).await.map_err(db_err)?.iter().map(row_json).collect())
    }
    async fn row(&self, sql: &str, binds: &[Value]) -> R<Option<Value>> {
        Ok(self.rows(sql, binds).await?.into_iter().next())
    }
    async fn count(&self, sql: &str, binds: &[Value]) -> R<i64> {
        let v = self.row(sql, binds).await?;
        Ok(v.and_then(|m| m.as_object().and_then(|o| o.values().next().and_then(Value::as_i64))).unwrap_or(0))
    }
    async fn exec(&self, sql: &str, binds: &[Value]) -> R<u64> {
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for b in binds {
            q = bind_one(q, b);
        }
        Ok(q.execute(&self.db).await.map_err(db_err)?.rows_affected())
    }

    // — quyền (3 tầng)
    pub fn can_manage(u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub fn can_view_all(u: &User) -> bool {
        u.can(PERM_VIEW_ALL) || Self::can_manage(u)
    }
    /// Dữ liệu nhạy cảm: ĐÚNG quyền `hrm.manage` (kiểm `perms` trực tiếp — admin `*` KHÔNG tự có).
    pub fn has_sensitive(u: &User) -> bool {
        u.perms.iter().any(|p| p == PERM_MANAGE)
    }
    /// Xem hồ sơ (phần không nhạy cảm): chính chủ, HR, `view_all`, người quản lý phòng/trực tiếp.
    pub fn can_view_profile(u: &User, target: &Value) -> bool {
        vi(target, "id") == Some(u.id) || Self::can_view_all(u) || u.manages(vi(target, "department_id"), vi(target, "manager_id"))
    }
    pub fn can_view_sensitive(u: &User, uid: i64) -> bool {
        u.id == uid || Self::has_sensitive(u)
    }
    /// Danh sách phòng được xem (None = tất cả).
    fn scope_dept_ids(u: &User) -> Option<Vec<i64>> {
        if Self::can_view_all(u) { None } else { Some(u.managed_dept_ids.clone()) }
    }

    pub(crate) async fn user_row(&self, uid: i64) -> R<Option<Value>> {
        self.row(
            "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at, \
             u.department_id, u.position_id, u.title, u.is_manager, u.job_group, u.support_kind, u.status, u.avatar_color, u.manager_id, \
             d.name AS department_name, p.name AS position_name, p.code AS position_code \
             FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id \
             WHERE u.id = ? AND u.deleted_at IS NULL",
            &[json!(uid)],
        )
        .await
    }
    async fn profile_row(&self, uid: i64) -> R<Value> {
        Ok(self.row("SELECT * FROM hrm_profiles WHERE user_id = ?", &[json!(uid)]).await?.unwrap_or_else(|| json!({ "user_id": uid })))
    }
    async fn ensure_profile(&self, uid: i64) -> R<()> {
        let t = now_str();
        self.exec("INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)", &[json!(uid), json!(t), json!(t)]).await?;
        Ok(())
    }

    // — cấu hình (bảng settings: value là JSON)
    async fn setting(&self, key: &str) -> Option<Value> {
        let s: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&self.db).await.ok().flatten();
        s.map(|x| serde_json::from_str::<Value>(&x).unwrap_or(Value::String(x)))
    }
    async fn setting_i64(&self, key: &str, def: i64) -> i64 {
        match self.setting(key).await {
            Some(Value::Number(n)) => n.as_i64().unwrap_or(def),
            Some(Value::String(s)) => s.trim().parse().unwrap_or(def),
            _ => def,
        }
    }
    async fn set_setting(&self, key: &str, v: &Value, by: i64) -> R<()> {
        self.exec(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[json!(key), json!(v.to_string()), json!(now_str()), json!(by)],
        )
        .await?;
        Ok(())
    }
    async fn cycles(&self) -> Cycles {
        Cycles { high: self.setting_i64("hrm.raise_cycle_high", 36).await, low: self.setting_i64("hrm.raise_cycle_low", 24).await, hd111: self.setting_i64("hrm.raise_cycle_hd111", 36).await }
    }

    // — nhật ký + thông báo (ghi thẳng bảng lõi)
    async fn audit(&self, uid: Option<i64>, action: &str, entity: &str, entity_id: Option<i64>, summary: &str, data: Option<Value>) {
        let s: String = summary.chars().take(500).collect();
        let d = data.map(|x| x.to_string().chars().take(20000).collect::<String>());
        let _ = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)")
            .bind(uid).bind(action).bind(entity).bind(entity_id).bind(s).bind(d).bind(now_str())
            .execute(&self.db)
            .await;
    }
    async fn notify(&self, ids: &[i64], typ: &str, title: &str, body: &str, link: &str, entity: Option<&str>, entity_id: Option<i64>, actor: Option<i64>) {
        let uniq: BTreeSet<i64> = ids.iter().copied().filter(|x| *x > 0).collect();
        for uid in uniq {
            let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)")
                .bind(uid).bind(typ).bind(title).bind(body).bind(link).bind(entity).bind(entity_id).bind(actor).bind(now_str())
                .execute(&self.db)
                .await;
        }
    }

    /// Người có ĐÚNG quyền `hrm.manage` qua vai trò (không gồm tài khoản quản trị `*`).
    async fn hr_ids(&self) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id \
             JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL",
        )
        .bind(PERM_MANAGE)
        .fetch_all(&self.db)
        .await
        .unwrap_or_default()
    }
    async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        sqlx::query_scalar::<_, Option<i64>>("SELECT d.head_user_id FROM users u JOIN departments d ON d.id = u.department_id WHERE u.id = ?")
            .bind(uid)
            .fetch_optional(&self.db)
            .await
            .ok()
            .flatten()
            .flatten()
    }

    // — nâng bậc lương
    /// Cổng nhân viên: ngày nâng bậc dự kiến của một người (cùng cách tính với hồ sơ nhân sự).
    pub(crate) async fn next_raise_date(&self, profile: &Value, user_row: &Value) -> Option<String> {
        Self::next_raise(profile, user_row, self.cycles().await)["date"].as_str().map(str::to_string)
    }
    fn default_group(u: &Value) -> &'static str {
        if vs(u, "job_group") == "support" {
            return "none";
        }
        if vs(u, "position_name").to_lowercase().contains("nhân viên") {
            return "low";
        }
        "high"
    }
    /// Ngày nâng bậc dự kiến (khớp `nextRaise`): `{date, group, months, basis}`.
    fn next_raise(p: &Value, u: &Value, c: Cycles) -> Value {
        let g = vs(p, "grade_group");
        let group = if g.is_empty() { Self::default_group(u).to_string() } else { g };
        if group == "none" {
            return json!({ "date": null, "group": group, "months": null, "basis": label_of(GRADE_GROUPS, "none") });
        }
        let own = vi(p, "raise_cycle_months").unwrap_or(0);
        let (mut months, mut basis);
        if own != 0 {
            months = own;
            basis = format!("Chu kỳ riêng {months} tháng");
        } else if vs(p, "staff_type") == "hd111" {
            months = c.hd111;
            basis = format!("HĐ theo NĐ 111: đủ {months} tháng (QĐ 03/QĐ-BQLDA-HCTH, Điều 4 khoản 1)");
        } else if group == "low" {
            months = c.low;
            basis = format!("Nhân viên / ngạch dưới đại học: {months} tháng");
        } else {
            months = c.high;
            basis = format!("Chuyên viên / ngạch đại học trở lên: {months} tháng");
        }
        let delay = vi(p, "raise_delay_months").unwrap_or(0);
        if delay != 0 {
            months += delay;
            basis += &format!(", kéo dài {delay} tháng");
        }
        let step = vs(p, "step_date");
        if step.is_empty() {
            return json!({ "date": null, "group": group, "months": months, "basis": format!("{basis} — chưa có ngày hưởng bậc hiện tại") });
        }
        json!({ "date": add_months(&step, months), "group": group, "months": months, "basis": basis })
    }

    async fn current_contract(&self, uid: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM hrm_contracts WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC LIMIT 1", &[json!(uid)]).await
    }

    fn dept_filter(col: &str, dept_ids: &Option<Vec<i64>>, binds: &mut Vec<Value>) -> String {
        match dept_ids {
            None => String::new(),
            Some(ids) if ids.is_empty() => "AND 0".into(),
            Some(ids) => {
                binds.extend(ids.iter().map(|i| json!(i)));
                format!("AND {col} IN ({})", ids.iter().map(|_| "?").collect::<Vec<_>>().join(","))
            }
        }
    }

    /// Số ngày nhắc trước của một hợp đồng: theo loại hợp đồng; không có loại → mặc định.
    async fn remind_days_of(&self, c: &Value, fallback: i64) -> i64 {
        let mut t = None;
        if let Some(tid) = vi(c, "contract_type_id") {
            t = self.row("SELECT * FROM hrm_contract_types WHERE id = ? AND deleted_at IS NULL", &[json!(tid)]).await.ok().flatten();
        }
        if t.is_none() && !vs(c, "contract_type").is_empty() {
            t = self.row("SELECT * FROM hrm_contract_types WHERE name = ? AND deleted_at IS NULL", &[json!(vs(c, "contract_type"))]).await.ok().flatten();
        }
        match t.and_then(|x| vi(&x, "remind_days")) {
            Some(d) if d > 0 => d,
            _ => fallback,
        }
    }
    /// Hợp đồng sắp hết hạn (mới nhất mỗi người, chưa có HĐ kế tiếp) trong [today - past, today + days].
    async fn expiring_contracts(&self, days: i64, past_days: i64, dept_ids: &Option<Vec<i64>>, per_type: bool) -> R<Vec<Value>> {
        let td = today_str();
        let max_type = if per_type { self.count("SELECT COALESCE(MAX(remind_days), 0) FROM hrm_contract_types WHERE deleted_at IS NULL AND active = 1", &[]).await? } else { 0 };
        let lo = if past_days > 0 { add_days(&td, -past_days) } else { td.clone() };
        let hi = add_days(&td, days.max(max_type));
        let mut binds = vec![json!(lo), json!(hi)];
        let dw = Self::dept_filter("u.department_id", dept_ids, &mut binds);
        let rows = self
            .rows(
                &format!(
                    "SELECT c.*, u.full_name, u.department_id, d.name AS department_name FROM hrm_contracts c \
                     JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id \
                     WHERE c.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status = 'active' AND c.end_date IS NOT NULL \
                     AND c.end_date BETWEEN ? AND ? {dw} \
                     AND NOT EXISTS (SELECT 1 FROM hrm_contracts c2 WHERE c2.user_id = c.user_id AND c2.deleted_at IS NULL AND c2.id <> c.id \
                       AND (c2.start_date > c.start_date OR (c2.start_date = c.start_date AND c2.id > c.id))) \
                     ORDER BY c.end_date"
                ),
                &binds,
            )
            .await?;
        let mut out = vec![];
        for mut c in rows {
            let left = days_between(&td, &vs(&c, "end_date"));
            let rd = self.remind_days_of(&c, days).await;
            let keep = if per_type { left <= rd } else { left <= days };
            if let Some(m) = c.as_object_mut() {
                m.insert("days_left".into(), json!(left));
                m.insert("remind_days".into(), json!(rd));
            }
            if keep {
                out.push(c);
            }
        }
        Ok(out)
    }
    /// Người sắp đến kỳ nâng bậc (kể cả đã đến hạn).
    async fn upcoming_raises(&self, days: i64, dept_ids: &Option<Vec<i64>>, include_overdue: bool) -> R<Vec<Value>> {
        let td = today_str();
        let hi = add_days(&td, days);
        let mut binds = vec![];
        let dw = Self::dept_filter("u.department_id", dept_ids, &mut binds);
        let rows = self
            .rows(
                &format!(
                    "SELECT u.id AS user_id, u.full_name, u.job_group, u.department_id, d.name AS department_name, ps.name AS position_name, p.* \
                     FROM users u JOIN hrm_profiles p ON p.user_id = u.id LEFT JOIN departments d ON d.id = u.department_id \
                     LEFT JOIN positions ps ON ps.id = u.position_id \
                     WHERE u.deleted_at IS NULL AND u.status = 'active' AND p.step_date IS NOT NULL \
                     AND COALESCE(p.work_status, 'working') IN ('working', 'leave') {dw}"
                ),
                &binds,
            )
            .await?;
        let cy = self.cycles().await;
        let mut out = vec![];
        for r0 in rows {
            let nr = Self::next_raise(&r0, &r0, cy);
            let Some(date) = nr["date"].as_str().map(String::from) else { continue };
            if date > hi {
                continue;
            }
            let overdue = date < td;
            if overdue && !include_overdue {
                continue;
            }
            out.push(json!({
                "user_id": r0["user_id"], "full_name": r0["full_name"], "department_name": r0["department_name"], "rank_title": r0["rank_title"],
                "rank_code": r0["rank_code"], "salary_step": r0["salary_step"], "salary_coef": r0["salary_coef"], "step_date": r0["step_date"],
                "next_date": date, "months": nr["months"], "basis": nr["basis"], "overdue": overdue, "days_left": days_between(&td, &date),
            }));
        }
        out.sort_by(|a, b| a["next_date"].as_str().cmp(&b["next_date"].as_str()));
        Ok(out)
    }
    /// Gửi nhắc hợp đồng sắp hết hạn + nâng lương sắp đến (không gửi trùng).
    async fn run_reminders(&self) -> R<(i64, i64)> {
        let contract_days = self.setting_i64("hrm.contract_remind_days", 30).await;
        let raise_days = self.setting_i64("hrm.raise_remind_days", 60).await;
        let hr = self.hr_ids().await;
        let t = now_str();
        let (mut contracts, mut raises) = (0, 0);
        for c in self.expiring_contracts(contract_days, 0, &None, true).await? {
            let (cid, uid) = (vi(&c, "id").unwrap_or(0), vi(&c, "user_id").unwrap_or(0));
            let n = self.exec("INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES ('contract', ?, ?, ?, ?)", &[json!(cid), c["end_date"].clone(), json!(uid), json!(t)]).await?;
            if n == 0 {
                continue;
            }
            let head = self.dept_head_of(uid).await;
            let mut to: Vec<i64> = hr.clone();
            to.extend(head);
            to.retain(|x| *x != uid);
            let t0 = vs(&c, "contract_type");
            let no = vs(&c, "contract_no");
            self.notify(
                &to, "hrm.contract_expiring", &format!("Hợp đồng sắp hết hạn: {}", vs(&c, "full_name")),
                &format!(
                    "{}{} hết hạn ngày {} (còn {} ngày). Đề nghị rà soát, tham mưu gia hạn / ký tiếp.",
                    if t0.is_empty() { "Hợp đồng".to_string() } else { t0 }, if no.is_empty() { String::new() } else { format!(" số {no}") },
                    fmt_d_vn(&vs(&c, "end_date")), vi(&c, "days_left").unwrap_or(0)
                ),
                &format!("/hrm/{uid}?tab=contracts"), Some("hrm_contract"), Some(cid), None,
            )
            .await;
            contracts += 1;
        }
        for x in self.upcoming_raises(raise_days, &None, false).await? {
            let uid = vi(&x, "user_id").unwrap_or(0);
            let n = self.exec("INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES ('raise', ?, ?, ?, ?)", &[json!(uid), x["next_date"].clone(), json!(uid), json!(t)]).await?;
            if n == 0 {
                continue;
            }
            let to: Vec<i64> = hr.iter().copied().filter(|i| *i != uid).collect();
            self.notify(
                &to, "hrm.raise_due", &format!("Sắp đến kỳ nâng bậc lương: {}", vs(&x, "full_name")),
                &format!("Dự kiến nâng bậc ngày {} ({}). Đề nghị rà soát điều kiện, trình Hội đồng xét nâng lương.", fmt_d_vn(&vs(&x, "next_date")), vs(&x, "basis")),
                &format!("/hrm/{uid}?tab=salary"), Some("user"), Some(uid), None,
            )
            .await;
            raises += 1;
        }
        Ok((contracts, raises))
    }

    // — trùng CCCD / BHXH (kể cả người đã nghỉ)
    async fn find_duplicates(&self, uid: i64, data: &Map<String, Value>) -> R<Vec<(String, i64, String, bool)>> {
        let mut out = vec![];
        for (k, label) in [("id_number", "Số CCCD"), ("social_insurance_no", "Mã số BHXH")] {
            let want = norm_no(data.get(k).and_then(Value::as_str).unwrap_or(""));
            if want.is_empty() {
                continue;
            }
            let rows = self
                .rows(
                    &format!(
                        "SELECT p.user_id, p.{k} AS v, u.full_name, u.status, u.deleted_at, p.work_status FROM hrm_profiles p \
                         LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id <> ? AND p.{k} IS NOT NULL AND p.{k} <> ''"
                    ),
                    &[json!(uid)],
                )
                .await?;
            for r0 in rows {
                if norm_no(&vs(&r0, "v")) != want {
                    continue;
                }
                let left = !r0["deleted_at"].is_null() || vs(&r0, "status") != "active" || matches!(vs(&r0, "work_status").as_str(), "resigned" | "retired");
                let name = r0["full_name"].as_str().map(String::from).unwrap_or_else(|| format!("#{}", vi(&r0, "user_id").unwrap_or(0)));
                out.push((label.to_string(), vi(&r0, "user_id").unwrap_or(0), name, left));
            }
        }
        Ok(out)
    }
    async fn assert_no_duplicates(&self, uid: i64, data: &Map<String, Value>, reveal: bool) -> R<()> {
        let d = self.find_duplicates(uid, data).await?;
        let Some((label, _, name, left)) = d.first() else { return Ok(()) };
        if reveal {
            return Err(conflict(format!("{label} đã có trong hồ sơ của {name}{}. Kiểm tra lại trước khi lưu.", if *left { " (đã nghỉ việc hoặc tài khoản đã khóa)" } else { "" })));
        }
        Err(conflict(format!("{label} trùng với một hồ sơ khác trong hệ thống. Đề nghị liên hệ Phòng Hành chính - Tổng hợp.")))
    }

    // — trường tùy chỉnh
    async fn custom_fields(&self, all: bool) -> R<Vec<Value>> {
        let mut rows = self
            .rows(&format!("SELECT * FROM hrm_custom_fields WHERE deleted_at IS NULL {} ORDER BY group_name, sort_order, id", if all { "" } else { "AND active = 1" }), &[])
            .await?;
        for f in rows.iter_mut() {
            let o = parse_json(f["options"].as_str(), json!([]));
            f["options"] = o;
        }
        Ok(rows)
    }
    async fn custom_field(&self, id: i64) -> R<Option<Value>> {
        let mut f = self.row("SELECT * FROM hrm_custom_fields WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await?;
        if let Some(x) = f.as_mut() {
            let o = parse_json(x["options"].as_str(), json!([]));
            x["options"] = o;
        }
        Ok(f)
    }
    /// Giá trị trường tùy chỉnh của một người; `with_sensitive = false` ⇒ bỏ hẳn trường nhạy cảm.
    async fn custom_values(&self, uid: i64, with_sensitive: bool) -> R<Vec<Value>> {
        let vals: HashMap<i64, String> = self.rows("SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?", &[json!(uid)]).await?
            .into_iter().filter_map(|r0| Some((vi(&r0, "field_id")?, r0["value"].as_str()?.to_string()))).collect();
        let mut out = vec![];
        for mut f in self.custom_fields(false).await? {
            if !with_sensitive && vi(&f, "sensitive").unwrap_or(0) != 0 {
                continue;
            }
            let raw = vals.get(&vi(&f, "id").unwrap_or(0));
            let ft = vs(&f, "field_type");
            let v = match raw {
                None => Value::Null,
                Some(r0) => match ft.as_str() {
                    "multiselect" => parse_json(Some(r0), json!([])),
                    "number" => if r0.is_empty() { Value::Null } else { r0.parse::<f64>().map(|x| json!(x)).unwrap_or(Value::Null) },
                    "bool" => match r0.as_str() { "1" => json!(1), "0" => json!(0), _ => Value::Null },
                    _ => json!(r0),
                },
            };
            f["value"] = v;
            out.push(f);
        }
        Ok(out)
    }
    /// Kiểm giá trị nhập cho trường tùy chỉnh → (id trường, chuỗi lưu | None = xóa).
    async fn validate_custom(&self, input: Option<&Value>, check_required: bool) -> R<Vec<(i64, Option<String>)>> {
        let mut out = vec![];
        let Some(m) = input.and_then(Value::as_object) else { return Ok(out) };
        let defs: HashMap<String, Value> = self.custom_fields(true).await?.into_iter().map(|f| (vi(&f, "id").unwrap_or(0).to_string(), f)).collect();
        for (k, v) in m {
            let f = defs.get(k.trim_start_matches("cf_")).ok_or_else(|| bad(format!("Trường tùy chỉnh #{k} không tồn tại")))?;
            let fid = vi(f, "id").unwrap_or(0);
            let label = vs(f, "label");
            let empty = v.is_null() || v.as_str() == Some("") || v.as_array().map_or(false, |a| a.is_empty());
            if empty {
                if check_required && vi(f, "required").unwrap_or(0) != 0 && vi(f, "active").unwrap_or(0) != 0 {
                    return Err(bad(format!("{label} là bắt buộc")));
                }
                out.push((fid, None));
                continue;
            }
            let opts: Vec<String> = f["options"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            let s = |x: &Value| x.as_str().map(String::from).unwrap_or_else(|| x.to_string());
            let stored = match vs(f, "field_type").as_str() {
                "number" => {
                    let n = match v { Value::Number(n) => n.as_f64(), Value::String(t) => t.trim().parse().ok(), _ => None };
                    let n = n.filter(|x| x.is_finite()).ok_or_else(|| bad(format!("{label} phải là số")))?;
                    if n.fract() == 0.0 { format!("{}", n as i64) } else { n.to_string() }
                }
                "date" => {
                    let t: String = s(v).chars().take(10).collect();
                    if !valid_date(&t) { return Err(bad(format!("{label} không phải ngày hợp lệ"))); }
                    t
                }
                "select" => {
                    let t = s(v);
                    if !opts.is_empty() && !opts.contains(&t) { return Err(bad(format!("{label}: giá trị không thuộc danh sách"))); }
                    t
                }
                "multiselect" => {
                    let arr: Vec<String> = match v { Value::Array(a) => a.iter().map(&s).collect(), o => vec![s(o)] };
                    if !opts.is_empty() && arr.iter().any(|x| !opts.contains(x)) { return Err(bad(format!("{label}: giá trị không thuộc danh sách"))); }
                    serde_json::to_string(&arr).unwrap_or_default()
                }
                "bool" => if matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true")) { "1".into() } else { "0".into() },
                _ => {
                    let t = s(v).trim().to_string();
                    if t.chars().count() > 2000 { return Err(bad(format!("{label} tối đa 2000 ký tự"))); }
                    t
                }
            };
            out.push((fid, Some(stored)));
        }
        Ok(out)
    }
    async fn is_sensitive_custom(&self, fid: i64) -> bool {
        self.custom_field(fid).await.ok().flatten().map_or(false, |f| vi(&f, "sensitive").unwrap_or(0) != 0)
    }
    async fn custom_label(&self, fid: i64) -> String {
        self.custom_field(fid).await.ok().flatten().map(|f| vs(&f, "label")).unwrap_or_else(|| format!("Trường #{fid}"))
    }

    // — chính sách tự cập nhật
    async fn policy(&self) -> R<Map<String, Value>> {
        let saved = self.setting("hrm.self_edit_policy").await.and_then(|v| v.as_object().cloned()).unwrap_or_default();
        let mut out = Map::new();
        let get = |k: &str, def: &str| saved.get(k).and_then(Value::as_str).unwrap_or(def).to_string();
        for x in FIELDS {
            let def = match x.group { "personal" => "direct", "sensitive" | "qualification" => "approval", _ => "none" };
            let mut p = get(x.key, def);
            if x.group == "employment" && p == "direct" {
                p = "approval".into();
            }
            out.insert(x.key.into(), json!(p));
        }
        for x in USER_FIELDS {
            let def = if x.key == "joined_at" { "none" } else { "approval" };
            let mut p = get(x.key, def);
            if x.key == "joined_at" && p == "direct" {
                p = "approval".into();
            }
            out.insert(x.key.into(), json!(p));
        }
        for f in self.custom_fields(true).await? {
            let k = format!("cf_{}", vi(&f, "id").unwrap_or(0));
            let p = get(&k, "approval");
            out.insert(k, json!(p));
        }
        Ok(out)
    }
    async fn field_label(&self, k: &str) -> String {
        if let Some(x) = fld(k).or_else(|| ufld(k)) {
            return x.label.to_string();
        }
        match k.strip_prefix("cf_").and_then(|n| n.parse::<i64>().ok()) {
            Some(fid) => self.custom_label(fid).await,
            None => k.to_string(),
        }
    }

    // — ghi thay đổi hồ sơ (HR sửa, duyệt đề xuất, nhập Excel)
    async fn apply_profile(&self, actor: Option<i64>, uid: i64, body: &Value, reveal: bool, check_required: bool) -> R<Applied> {
        let keys: Vec<&str> = FIELDS.iter().map(|x| x.key).filter(|k| body.get(*k).is_some()).collect();
        let mut data: Vec<(&'static str, Value)> = validate(body, &rules_for(&keys), true).map_err(bad)?;
        let ukeys: Vec<&str> = USER_FIELDS.iter().map(|x| x.key).filter(|k| body.get(*k).is_some()).collect();
        let udata = validate(body, &user_rules(&ukeys), true).map_err(bad)?;
        let custom = self.validate_custom(body.get("custom"), check_required).await?;
        let get = |d: &Vec<(&'static str, Value)>, k: &str| d.iter().find(|(n, _)| *n == k).map(|(_, v)| v.clone());
        if let Some(jp) = get(&data, "job_position_id").filter(|v| !v.is_null()) {
            let row = self.row("SELECT * FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL", &[jp]).await?.ok_or_else(|| bad("Vị trí việc làm không tồn tại"))?;
            if get(&data, "job_position").is_none() {
                data.push(("job_position", json!(vs(&row, "name"))));
            }
        }
        if let Some(rid) = get(&data, "leave_reason_id").filter(|v| !v.is_null()) {
            if self.row("SELECT 1 AS x FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL", &[rid]).await?.is_none() {
                return Err(bad("Lý do nghỉ việc không tồn tại"));
            }
        }
        for (k, v) in data.iter_mut() {
            if matches!(*k, "id_number" | "social_insurance_no" | "tax_code" | "bank_account") {
                if let Some(s) = v.as_str() {
                    let t: String = s.split_whitespace().collect();
                    *v = if t.is_empty() { Value::Null } else { json!(t) };
                }
            }
        }
        let before = self.profile_row(uid).await?;
        let ubefore = self.user_row(uid).await?.unwrap_or(json!({}));
        let changed: Vec<&(&'static str, Value)> = data.iter().filter(|(k, v)| !same(v, &before[*k])).collect();
        let uchanged: Vec<&(&'static str, Value)> = udata.iter().filter(|(k, v)| !same(v, &ubefore[*k])).collect();
        let mut dup = Map::new();
        for (k, v) in &changed {
            if matches!(*k, "id_number" | "social_insurance_no") {
                dup.insert(k.to_string(), v.clone());
            }
        }
        if !dup.is_empty() {
            self.assert_no_duplicates(uid, &dup, reveal).await?;
        }
        let old_custom: HashMap<i64, String> = self.rows("SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?", &[json!(uid)]).await?
            .into_iter().filter_map(|r0| Some((vi(&r0, "field_id")?, r0["value"].as_str()?.to_string()))).collect();
        let cchanged: Vec<&(i64, Option<String>)> = custom.iter().filter(|(fid, v)| old_custom.get(fid) != v.as_ref()).collect();

        let t = now_str();
        let by = actor.map(|x| json!(x)).unwrap_or(Value::Null);
        let mut tx = self.db.begin().await.map_err(db_err)?;
        sqlx::query("INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)").bind(uid).bind(&t).bind(&t).execute(&mut *tx).await.map_err(db_err)?;
        if !changed.is_empty() {
            let sql = format!("UPDATE hrm_profiles SET {}, updated_by = ?, updated_at = ? WHERE user_id = ?", changed.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", "));
            let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
            for (_, v) in &changed {
                q = bind_one(q, v);
            }
            q = bind_one(q, &by);
            q = q.bind(t.clone()).bind(uid);
            q.execute(&mut *tx).await.map_err(db_err)?;
        }
        if !uchanged.is_empty() {
            let sql = format!("UPDATE users SET {}, updated_at = ? WHERE id = ?", uchanged.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", "));
            let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
            for (_, v) in &uchanged {
                q = bind_one(q, v);
            }
            q = q.bind(t.clone()).bind(uid);
            q.execute(&mut *tx).await.map_err(db_err)?;
        }
        for (fid, v) in &cchanged {
            match v {
                None => { sqlx::query("DELETE FROM hrm_custom_values WHERE user_id = ? AND field_id = ?").bind(uid).bind(fid).execute(&mut *tx).await.map_err(db_err)?; }
                Some(s) => {
                    sqlx::query(
                        "INSERT INTO hrm_custom_values (user_id, field_id, value, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) \
                         ON CONFLICT(user_id, field_id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                    )
                    .bind(uid).bind(fid).bind(s).bind(actor).bind(&t)
                    .execute(&mut *tx).await.map_err(db_err)?;
                }
            }
        }
        tx.commit().await.map_err(db_err)?;

        let mut labels: Vec<String> = changed.iter().map(|(k, _)| fld(k).map(|x| x.label.to_string()).unwrap_or_default()).collect();
        labels.extend(uchanged.iter().map(|(k, _)| ufld(k).map(|x| x.label.to_string()).unwrap_or_default()));
        let mut log = Map::new();
        for (k, v) in &changed {
            log.insert(k.to_string(), if is_sensitive_key_static(k) { json!("***") } else { v.clone() });
        }
        for (k, v) in &uchanged {
            log.insert(k.to_string(), v.clone());
        }
        for (fid, v) in &cchanged {
            labels.push(self.custom_label(*fid).await);
            log.insert(format!("cf_{fid}"), if self.is_sensitive_custom(*fid).await { json!("***") } else { json!(v) });
        }
        Ok(Applied { labels, log: Value::Object(log) })
    }

    /// Tạo đề xuất cập nhật hồ sơ (kind = profile) cho chính chủ tự gửi. Bảng `hrm_change_requests` dùng chung với Node.
    ///
    /// `pub(crate)` vì bảng lương cũng dựng đề xuất kiểu này khi đẩy số liệu ngược về hồ sơ
    /// (dòng 527): người làm lương không sửa thẳng hồ sơ, chỉ đề xuất để nhân sự duyệt.
    pub(crate) async fn create_profile_request(&self, actor: &User, uid: i64, payload: &Value, note: Option<String>, source: Option<(&str, i64)>) -> R<(i64, Vec<String>)> {
        let subject = self.user_row(uid).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự"))?;
        let mut labels = vec![];
        let p = self.profile_row(uid).await?;
        let mut before = Map::new();
        for (k, v) in payload.as_object().cloned().unwrap_or_default() {
            if k == "custom" {
                let mut bc = Map::new();
                for fid in v.as_object().map(|o| o.keys().cloned().collect::<Vec<_>>()).unwrap_or_default() {
                    let n: i64 = fid.trim_start_matches("cf_").parse().unwrap_or(0);
                    labels.push(self.custom_label(n).await);
                    let cur = self.row("SELECT value FROM hrm_custom_values WHERE user_id = ? AND field_id = ?", &[json!(uid), json!(n)]).await?;
                    bc.insert(fid, cur.map(|c| c["value"].clone()).unwrap_or(Value::Null));
                }
                before.insert("custom".into(), Value::Object(bc));
            } else {
                labels.push(self.field_label(&k).await);
                let cur = if fld(&k).is_some() { p[&k].clone() } else { subject[&k].clone() };
                before.insert(k, cur);
            }
        }
        if labels.is_empty() {
            return Err(bad("Đề xuất không có thay đổi nào"));
        }
        let summary = format!("Cập nhật: {}", labels.join(", "));
        let assigned = self.setting("hrm.change_reviewer_id").await.and_then(|v| v.as_i64());
        let t = now_str();
        let res = sqlx::query(
            "INSERT INTO hrm_change_requests (user_id, kind, action, target_id, payload, before_data, summary, note, status, assigned_to, source, source_id, created_by, created_at, updated_at) \
             VALUES (?, 'profile', 'update', NULL, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)",
        )
        .bind(uid).bind(payload.to_string()).bind(Value::Object(before).to_string()).bind(summary.chars().take(500).collect::<String>())
        .bind(note.map(|n| n.chars().take(2000).collect::<String>())).bind(assigned).bind(source.map(|s| s.0)).bind(source.map(|s| s.1)).bind(actor.id).bind(&t).bind(&t)
        .execute(&self.db).await.map_err(db_err)?;
        let id = res.last_insert_rowid();
        self.audit(Some(actor.id), "hrm.change.create", "hrm_change_request", Some(id), &format!("Gửi đề xuất cập nhật thông tin ({}): {summary}", vs(&subject, "full_name")), None).await;
        let reviewers = match assigned { Some(a) => vec![a], None => self.hr_ids().await };
        self.notify(
            &reviewers, "hrm.change_request", &format!("Đề xuất cập nhật thông tin nhân sự: {}", vs(&subject, "full_name")),
            &summary.chars().take(300).collect::<String>(), &format!("/hrm/changes/{id}"), Some("hrm_change_request"), Some(id), Some(actor.id),
        )
        .await;
        Ok((id, labels))
    }

    /// Tách dữ liệu tự gửi theo chính sách: (ghi ngay, gửi duyệt, không được sửa).
    async fn split_self(&self, uid: i64, body: &Value) -> R<(Value, Value, Vec<String>)> {
        let pol = self.policy().await?;
        let before = self.profile_row(uid).await?;
        let ubefore = self.user_row(uid).await?.unwrap_or(json!({}));
        let cur_custom: HashMap<i64, String> = self.rows("SELECT field_id, value FROM hrm_custom_values WHERE user_id = ?", &[json!(uid)]).await?
            .into_iter().filter_map(|r0| Some((vi(&r0, "field_id")?, r0["value"].as_str()?.to_string()))).collect();
        let (mut direct, mut approval, mut denied) = (Map::new(), Map::new(), vec![]);
        let norm = |v: &Value| -> String {
            match v { Value::Null => String::new(), Value::String(s) => s.clone(), o => o.to_string().trim_matches('"').to_string() }
        };
        for (k, v) in body.as_object().cloned().unwrap_or_default() {
            if k == "custom" || (fld(&k).is_none() && ufld(&k).is_none()) {
                continue;
            }
            let cur = if fld(&k).is_some() { before[&k].clone() } else { ubefore[&k].clone() };
            if norm(&v) == norm(&cur) {
                continue;
            }
            match pol.get(&k).and_then(Value::as_str).unwrap_or("none") {
                "direct" => { direct.insert(k, v); }
                "approval" => { approval.insert(k, v); }
                _ => denied.push(self.field_label(&k).await),
            }
        }
        for (fid0, v) in body.get("custom").and_then(Value::as_object).cloned().unwrap_or_default() {
            let fid: i64 = fid0.trim_start_matches("cf_").parse().unwrap_or(0);
            let Some(f) = self.custom_field(fid).await? else { continue };
            if vi(&f, "active").unwrap_or(0) == 0 {
                continue;
            }
            let nv = match &v { Value::Array(a) => serde_json::to_string(&a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect::<Vec<_>>()).unwrap_or_default(), Value::Bool(true) => "1".into(), Value::Bool(false) => "0".into(), o => norm(o) };
            if nv == cur_custom.get(&fid).cloned().unwrap_or_default() {
                continue;
            }
            let bucket = match pol.get(&format!("cf_{fid}")).and_then(Value::as_str).unwrap_or("approval") { "direct" => Some(&mut direct), "approval" => Some(&mut approval), _ => None };
            match bucket {
                None => denied.push(vs(&f, "label")),
                Some(b) => {
                    let c = b.entry("custom").or_insert_with(|| json!({}));
                    c[fid.to_string()] = v;
                }
            }
        }
        Ok((Value::Object(direct), Value::Object(approval), denied))
    }
    /// Kiểm trước giá trị đề xuất (không ghi): định dạng, danh sách chọn, trùng CCCD/BHXH.
    async fn precheck_profile(&self, uid: i64, body: &Value) -> R<()> {
        let keys: Vec<&str> = FIELDS.iter().map(|x| x.key).filter(|k| body.get(*k).is_some()).collect();
        validate(body, &rules_for(&keys), true).map_err(bad)?;
        let ukeys: Vec<&str> = USER_FIELDS.iter().map(|x| x.key).filter(|k| body.get(*k).is_some()).collect();
        validate(body, &user_rules(&ukeys), true).map_err(bad)?;
        self.validate_custom(body.get("custom"), false).await?;
        let mut dup = Map::new();
        for k in ["id_number", "social_insurance_no"] {
            if let Some(v) = body.get(k).filter(|v| v.as_str().map_or(false, |s| !s.is_empty())) {
                dup.insert(k.into(), v.clone());
            }
        }
        if !dup.is_empty() {
            self.assert_no_duplicates(uid, &dup, false).await?;
        }
        Ok(())
    }

    /// Đồng bộ ngạch/bậc/hệ số/ngày hưởng bậc, % TNVK trong hồ sơ theo diễn biến lương mới nhất.
    async fn sync_salary(&self, uid: i64, by: i64) -> R<()> {
        let last = self.row("SELECT * FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL AND COALESCE(kind, '') <> 'tnvk' ORDER BY effective_date DESC, id DESC LIMIT 1", &[json!(uid)]).await?;
        let last_pct = self.row("SELECT seniority_pct FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL AND seniority_pct IS NOT NULL ORDER BY effective_date DESC, id DESC LIMIT 1", &[json!(uid)]).await?;
        if last.is_none() && last_pct.is_none() {
            return Ok(());
        }
        self.ensure_profile(uid).await?;
        let mut sets: Vec<(&str, Value)> = vec![];
        if let Some(l) = &last {
            sets.push(("step_date", l["effective_date"].clone()));
            if !vs(l, "rank_title").is_empty() { sets.push(("rank_title", l["rank_title"].clone())); }
            if !vs(l, "rank_code").is_empty() { sets.push(("rank_code", l["rank_code"].clone())); }
            if !l["step"].is_null() { sets.push(("salary_step", l["step"].clone())); }
            if !l["coef"].is_null() { sets.push(("salary_coef", l["coef"].clone())); }
        }
        if let Some(p) = &last_pct {
            sets.push(("seniority_pct", p["seniority_pct"].clone()));
        }
        let sql = format!("UPDATE hrm_profiles SET {}, updated_by = ?, updated_at = ? WHERE user_id = ?", sets.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", "));
        let mut binds: Vec<Value> = sets.into_iter().map(|(_, v)| v).collect();
        binds.extend([json!(by), json!(now_str()), json!(uid)]);
        self.exec(&sql, &binds).await?;
        Ok(())
    }

    // ── H3: danh mục (loại hợp đồng / lý do nghỉ việc) ──────────────────────────────────────
    async fn cat_used(&self, used_sql: &'static str, id: i64, name: &str) -> i64 {
        self.count(used_sql, &[json!(id), json!(name)]).await.unwrap_or(0)
    }
    async fn cat_list(&self, table: &'static str, all: bool, used_sql: &'static str) -> R<Vec<Value>> {
        let mut rows = self.rows(&format!("SELECT * FROM {table} WHERE deleted_at IS NULL {}ORDER BY sort_order, id", if all { "" } else { "AND active = 1 " }), &[]).await?;
        for x in rows.iter_mut() {
            let n = self.cat_used(used_sql, vi(x, "id").unwrap_or(0), &vs(x, "name")).await;
            x["used"] = json!(n);
        }
        Ok(rows)
    }
    async fn cat_code_taken(&self, table: &'static str, code: &str, except: Option<i64>) -> bool {
        match except {
            Some(id) => self.count(&format!("SELECT 1 FROM {table} WHERE code = ? AND id <> ? AND deleted_at IS NULL"), &[json!(code), json!(id)]).await,
            None => self.count(&format!("SELECT 1 FROM {table} WHERE code = ? AND deleted_at IS NULL"), &[json!(code)]).await,
        }
        .unwrap_or(0) > 0
    }

    // ── H3: trường tùy chỉnh (CRUD) ─────────────────────────────────────────────────────────
    fn clean_options(opts: Option<&Value>, ty: &str) -> R<Option<String>> {
        if !matches!(ty, "select" | "multiselect") {
            return Ok(None);
        }
        let mut seen = std::collections::HashSet::new();
        let list: Vec<String> = opts.and_then(Value::as_array).into_iter().flatten().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty() && seen.insert(s.clone())).take(200).collect();
        if list.is_empty() {
            return Err(bad("Kiểu chọn cần có ít nhất một lựa chọn"));
        }
        Ok(Some(serde_json::to_string(&list).unwrap_or_default()))
    }

    // ── H3: vị trí việc làm (NĐ 106/2020/NĐ-CP) + định biên theo phòng ──────────────────────
    /// `(top[dept_id] = id phòng gốc, roots = các phòng cấp cao nhất)`.
    async fn top_dept_map(&self) -> R<(HashMap<i64, i64>, Vec<Value>)> {
        let tree = self.rows("SELECT id, parent_id, name, sort_order FROM departments WHERE deleted_at IS NULL", &[]).await?;
        let by_id: HashMap<i64, Value> = tree.iter().filter_map(|d| Some((vi(d, "id")?, d.clone()))).collect();
        let mut top = HashMap::new();
        for d in &tree {
            let mut x = d.clone();
            let mut guard = 0;
            while let Some(pid) = vi(&x, "parent_id").filter(|p| by_id.contains_key(p)) {
                if guard >= 20 {
                    break;
                }
                x = by_id[&pid].clone();
                guard += 1;
            }
            top.insert(vi(d, "id").unwrap_or(0), vi(&x, "id").unwrap_or(0));
        }
        let mut roots: Vec<Value> = tree.into_iter().filter(|d| vi(d, "parent_id").is_none_or(|p| !by_id.contains_key(&p))).collect();
        roots.sort_by_key(|d| (vi(d, "sort_order").unwrap_or(0), vi(d, "id").unwrap_or(0)));
        Ok((top, roots))
    }
    /// Danh mục vị trí việc làm (mặc định chỉ đang dùng) kèm định biên + số hiện có theo phòng gốc.
    async fn positions(&self, all: bool) -> R<Vec<Value>> {
        let rows = self.rows(&format!("SELECT * FROM hrm_job_positions WHERE deleted_at IS NULL {} ORDER BY CASE group_kind WHEN 'leader' THEN 0 WHEN 'professional' THEN 1 ELSE 2 END, sort_order, id", if all { "" } else { "AND active = 1" }), &[]).await?;
        if rows.is_empty() {
            return Ok(vec![]);
        }
        let (top, roots) = self.top_dept_map().await?;
        let name_of_dept = |id: i64| roots.iter().find(|d| vi(d, "id") == Some(id)).map(|d| vs(d, "name")).unwrap_or_else(|| format!("#{id}"));
        let quotas = self.rows("SELECT * FROM hrm_job_position_quotas", &[]).await?;
        let people = self.rows(
            "SELECT p.job_position_id, u.department_id FROM hrm_profiles p JOIN users u ON u.id = p.user_id \
             WHERE p.job_position_id IS NOT NULL AND u.deleted_at IS NULL AND u.status = 'active' AND COALESCE(p.work_status, 'working') IN ('working', 'leave')",
            &[],
        )
        .await?;
        let mut out = vec![];
        for r0 in rows {
            let pid = vi(&r0, "id").unwrap_or(0);
            // dept_id (0 = chưa xác định) → (quota, note)
            let mut dept_ids: Vec<i64> = vec![];
            let mut meta: HashMap<i64, (Value, Value)> = HashMap::new();
            for q in quotas.iter().filter(|x| vi(x, "position_id") == Some(pid)) {
                let d = vi(q, "department_id").unwrap_or(0);
                dept_ids.push(d);
                meta.insert(d, (q["quota"].clone(), q["note"].clone()));
            }
            for p in people.iter().filter(|x| vi(x, "job_position_id") == Some(pid)) {
                let d = vi(p, "department_id").map(|dd| *top.get(&dd).unwrap_or(&dd)).unwrap_or(0);
                if !dept_ids.contains(&d) {
                    dept_ids.push(d);
                }
            }
            let mut list: Vec<Value> = vec![];
            for d in &dept_ids {
                let current = people.iter().filter(|p| vi(p, "job_position_id") == Some(pid) && vi(p, "department_id").map(|dd| *top.get(&dd).unwrap_or(&dd)).unwrap_or(0) == *d).count() as i64;
                let (quota, note) = meta.get(d).cloned().unwrap_or((Value::Null, Value::Null));
                list.push(json!({ "department_id": if *d == 0 { Value::Null } else { json!(d) }, "department_name": if *d == 0 { "Chưa xác định phòng".to_string() } else { name_of_dept(*d) }, "quota": quota, "note": note, "current": current }));
            }
            let quota_total: i64 = list.iter().map(|x| x["quota"].as_i64().unwrap_or(0)).sum();
            let current_total: i64 = list.iter().map(|x| x["current"].as_i64().unwrap_or(0)).sum();
            let mut o = r0.as_object().cloned().unwrap_or_default();
            o.insert("group_name".into(), json!(label_of(JP_GROUPS, &vs(&r0, "group_kind"))));
            o.insert("quotas".into(), json!(list));
            o.insert("quota_total".into(), json!(quota_total));
            o.insert("current_total".into(), json!(current_total));
            o.insert("diff".into(), json!(current_total - quota_total));
            out.push(Value::Object(o));
        }
        Ok(out)
    }
    async fn job_position(&self, id: i64) -> R<Option<Value>> {
        if id <= 0 {
            return Ok(None);
        }
        self.row("SELECT * FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
    }

    // ── H3: người phụ thuộc ─────────────────────────────────────────────────────────────────
    /// Thêm/sửa/xóa (đã qua kiểm quyền ở route). Trả về id bản ghi.
    async fn apply_dependent(&self, uid: i64, action: &str, target_id: Option<i64>, payload: &Value) -> R<i64> {
        if action == "create" {
            let data = dependent_values(validate(payload, &dep_rules(true), false).map_err(bad)?);
            let map: Map<String, Value> = data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
            h3::check_dependent(&Value::Object(map))?;
            let t = now_str();
            let mut cols: Vec<String> = data.iter().map(|(k, _)| k.to_string()).collect();
            let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
            for (c, v) in [("user_id", json!(uid)), ("created_at", json!(t.clone())), ("updated_at", json!(t))] {
                cols.push(c.into());
                binds.push(v);
            }
            let sql = format!("INSERT INTO hrm_dependents ({}) VALUES ({})", cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
            let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
            for v in &binds {
                q = bind_one(q, v);
            }
            return Ok(q.execute(&self.db).await.map_err(db_err)?.last_insert_rowid());
        }
        let Some(rid) = target_id else { return Err(not_found("Không tìm thấy người phụ thuộc")) };
        let row = self.row("SELECT * FROM hrm_dependents WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[json!(rid), json!(uid)]).await?.ok_or_else(|| not_found("Không tìm thấy người phụ thuộc (có thể đã bị xóa)"))?;
        if action == "delete" {
            self.exec("UPDATE hrm_dependents SET deleted_at = ?, updated_at = ? WHERE id = ?", &[json!(now_str()), json!(now_str()), json!(rid)]).await?;
            return Ok(rid);
        }
        let data = dependent_values(validate(payload, &dep_rules(true), true).map_err(bad)?);
        let mut merged = row.as_object().cloned().unwrap_or_default();
        for (k, v) in &data {
            merged.insert(k.to_string(), v.clone());
        }
        h3::check_dependent(&Value::Object(merged))?;
        let mut sets: Vec<String> = data.iter().map(|(k, _)| format!("{k} = ?")).collect();
        let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
        sets.push("updated_at = ?".into());
        binds.extend([json!(now_str()), json!(rid)]);
        self.exec(&format!("UPDATE hrm_dependents SET {} WHERE id = ?", sets.join(", ")), &binds).await?;
        Ok(rid)
    }

    // ── H3: đề xuất cập nhật thông tin (chung cho profile + dependent) ──────────────────────
    async fn create_dependent_request(&self, actor: &User, uid: i64, action: &str, target_id: Option<i64>, payload: &Value, note: Option<String>) -> R<i64> {
        let subject = self.user_row(uid).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự"))?;
        let before = match target_id {
            Some(id) => self.row("SELECT * FROM hrm_dependents WHERE id = ?", &[json!(id)]).await?,
            None => None,
        };
        let name = payload.get("full_name").and_then(Value::as_str).or_else(|| before.as_ref().and_then(|b| b["full_name"].as_str())).unwrap_or("").to_string();
        let action_label = match action { "create" => "Thêm mới", "delete" => "Xóa", _ => "Cập nhật" };
        let summary = format!("{action_label} người phụ thuộc: {name}").trim().to_string();
        let assigned = self.setting("hrm.change_reviewer_id").await.and_then(|v| v.as_i64());
        let t = now_str();
        let res = sqlx::query(
            "INSERT INTO hrm_change_requests (user_id, kind, action, target_id, payload, before_data, summary, note, status, assigned_to, created_by, created_at, updated_at) \
             VALUES (?, 'dependent', ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
        )
        .bind(uid).bind(action).bind(target_id).bind(payload.to_string()).bind(before.map(|b| b.to_string())).bind(summary.chars().take(500).collect::<String>())
        .bind(note.map(|n| n.chars().take(2000).collect::<String>())).bind(assigned).bind(actor.id).bind(&t).bind(&t)
        .execute(&self.db).await.map_err(db_err)?;
        let id = res.last_insert_rowid();
        // Nhật ký hệ thống không ghi tên thân nhân (thông báo tới người duyệt — có đúng quyền hrm.manage — vẫn giữ tóm tắt đầy đủ).
        self.audit(Some(actor.id), "hrm.change.create", "hrm_change_request", Some(id), &format!("Gửi đề xuất cập nhật thông tin ({}): {}", vs(&subject, "full_name"), h3::audit_summary("dependent", action, &summary)), None).await;
        let reviewers = match assigned { Some(a) => vec![a], None => self.hr_ids().await };
        self.notify(&reviewers, "hrm.change_request", &format!("Đề xuất cập nhật thông tin nhân sự: {}", vs(&subject, "full_name")), &summary.chars().take(300).collect::<String>(), &format!("/hrm/changes/{id}"), Some("hrm_change_request"), Some(id), Some(actor.id)).await;
        Ok(id)
    }
    pub(crate) async fn get_change_request(&self, id: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM hrm_change_requests WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
    }
    pub(crate) fn can_view_change_request(u: &User, cr: &Value) -> bool {
        vi(cr, "user_id") == Some(u.id) || vi(cr, "created_by") == Some(u.id) || Self::has_sensitive(u)
    }
    /// Duyệt/từ chối một đề xuất (hồ sơ, người phụ thuộc, giấy tờ).
    async fn decide_change_request(&self, actor: &User, cr: &Value, approve: bool, note: Option<String>) -> R<Option<i64>> {
        if vs(cr, "status") != "pending" {
            return Err(bad("Đề xuất không còn ở trạng thái chờ duyệt"));
        }
        let uid = vi(cr, "user_id").unwrap_or(0);
        let payload = parse_json(Some(vs(cr, "payload").as_str()), json!({}));
        let mut result_id = None;
        let status = if approve { "approved" } else { "rejected" };
        // Giành đề xuất trước khi áp dụng để hai lượt duyệt song song không ghi trùng
        if self.exec("UPDATE hrm_change_requests SET status = ? WHERE id = ? AND status = 'pending'", &[json!(status), cr["id"].clone()]).await? == 0 {
            return Err(bad("Đề xuất không còn ở trạng thái chờ duyệt"));
        }
        if approve {
            let applied: R<Option<i64>> = async { Ok(match vs(cr, "kind").as_str() {
                "profile" => {
                    self.apply_profile(Some(actor.id), uid, &payload, true, false).await?;
                    None
                }
                "dependent" => Some(self.apply_dependent(uid, &vs(cr, "action"), vi(cr, "target_id"), &payload).await?),
                "document" => Some(self.apply_document(actor.id, uid, &vs(cr, "action"), vi(cr, "target_id"), &payload, vi(cr, "id"), &[]).await?),
                _ => return Err(bad("Loại đề xuất không hợp lệ")),
            }) }.await;
            result_id = match applied {
                Ok(x) => x,
                Err(err) => {
                    self.exec("UPDATE hrm_change_requests SET status = 'pending' WHERE id = ?", &[cr["id"].clone()]).await?;
                    return Err(err);
                }
            };
        }
        self.exec(
            "UPDATE hrm_change_requests SET status = ?, reviewer_id = ?, reviewed_at = ?, review_note = ?, result_id = ?, updated_at = ? WHERE id = ?",
            &[json!(status), json!(actor.id), json!(now_str()), note.clone().map_or(Value::Null, |n| json!(n)), result_id.map_or(Value::Null, |x| json!(x)), json!(now_str()), cr["id"].clone()],
        )
        .await?;
        let subject = self.user_row(uid).await?.unwrap_or_default();
        self.audit(Some(actor.id), if approve { "hrm.change.approve" } else { "hrm.change.reject" }, "hrm_change_request", vi(cr, "id"), &format!("{} đề xuất cập nhật thông tin ({}): {}", if approve { "Duyệt" } else { "Từ chối" }, vs(&subject, "full_name"), h3::audit_summary(&vs(cr, "kind"), &vs(cr, "action"), &vs(cr, "summary"))), None).await;
        self.notify(
            &[uid, vi(cr, "created_by").unwrap_or(0)],
            "hrm.change_decided",
            if approve { "Đề xuất cập nhật thông tin của bạn đã được duyệt" } else { "Đề xuất cập nhật thông tin của bạn bị từ chối" },
            &format!("{}{}", vs(cr, "summary"), note.map(|n| format!(". Ý kiến: {n}")).unwrap_or_default()),
            &format!("/hrm/changes/{}", vi(cr, "id").unwrap_or(0)), Some("hrm_change_request"), vi(cr, "id"), Some(actor.id),
        )
        .await;
        Ok(result_id)
    }
}

/// Bỏ khoảng trắng số định danh/MST; cờ giảm trừ rỗng → 0 (cột NOT NULL).
fn dependent_values(data: Vec<(&'static str, Value)>) -> Vec<(&'static str, Value)> {
    data.into_iter()
        .map(|(k, v)| match k {
            "id_number" | "tax_code" => {
                let t: String = v.as_str().unwrap_or("").split_whitespace().collect();
                (k, if t.is_empty() { Value::Null } else { json!(t) })
            }
            "is_tax_dependent" if v.is_null() => (k, json!(0)),
            _ => (k, v),
        })
        .collect()
}
fn parse_json(s: Option<&str>, def: Value) -> Value {
    match s {
        Some(t) if !t.is_empty() => serde_json::from_str(t).unwrap_or(def),
        _ => def,
    }
}
type Q<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>;
fn bind_one<'q>(q: Q<'q>, v: &Value) -> Q<'q> {
    match v {
        Value::Null => q.bind(Option::<i64>::None),
        Value::Bool(b) => q.bind(*b as i64),
        Value::Number(n) => match n.as_i64() {
            Some(i) => q.bind(i),
            None => q.bind(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(s) => q.bind(s.clone()),
        o => q.bind(o.to_string()),
    }
}

// ── Biểu mẫu khai báo của phân hệ Hội nhập (`ctx.hrmService` của Node) ───────────────────────
fn form_def(k: &str) -> Option<&'static Fld> {
    fld(k).or_else(|| ufld(k))
}
/// Khóa được phép đưa vào biểu mẫu hội nhập (mọi trường hồ sơ + trường người dùng).
pub(crate) fn profile_field_keys() -> impl Iterator<Item = &'static str> {
    FIELDS.iter().chain(USER_FIELDS).map(|x| x.key)
}
/// `meta.profile_fields` của phân hệ Hội nhập.
pub(crate) fn onboarding_profile_fields() -> Vec<Value> {
    USER_FIELDS
        .iter()
        .map(|x| json!({ "key": x.key, "label": x.label, "group": "Thông tin chung" }))
        .chain(FIELDS.iter().filter(|x| x.group != "employment").map(|x| json!({ "key": x.key, "label": x.label, "group": x.group })))
        .collect()
}
/// Chuỗi hóa như `String(v ?? '')` của JavaScript để so giá trị gửi lên với giá trị đang lưu.
fn js_text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(n) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 => format!("{f:.0}"),
            _ => n.to_string(),
        },
        o => o.to_string(),
    }
}

impl HrmService {
    /// Trường + giá trị đang có trong hồ sơ của CHÍNH người gọi (người gọi phải tự bảo đảm `uid` là chính chủ).
    pub(crate) async fn own_form_fields(&self, uid: i64, keys: &[String]) -> Result<Vec<Value>, Response> {
        let prof = e(self.profile_row(uid).await)?;
        let user = e(self.user_row(uid).await)?.unwrap_or_else(|| json!({}));
        Ok(keys
            .iter()
            .filter_map(|k| {
                let d = form_def(k)?;
                let (ty, values) = match d.ty {
                    Ty::S(_) => ("string", Value::Null),
                    Ty::Date => ("date", Value::Null),
                    Ty::Enum(v) => ("enum", json!(v)),
                    Ty::Int(..) => ("int", Value::Null),
                    Ty::Num(..) => ("number", Value::Null),
                };
                let value = if fld(k).is_some() { prof[k.as_str()].clone() } else { user[k.as_str()].clone() };
                Some(json!({ "key": k, "label": d.label, "type": ty, "values": values, "group": d.group, "sensitive": d.group == "sensitive", "value": value }))
            })
            .collect())
    }

    /// Những giá trị khác với hồ sơ hiện tại (chuỗi rỗng = xóa giá trị), chỉ trong các khóa của biểu mẫu.
    pub(crate) async fn own_form_changes(&self, uid: i64, keys: &[String], values: &Value) -> Result<Map<String, Value>, Response> {
        let prof = e(self.profile_row(uid).await)?;
        let user = e(self.user_row(uid).await)?.unwrap_or_else(|| json!({}));
        let mut changed = Map::new();
        for k in keys {
            let Some(v) = values.get(k.as_str()) else { continue };
            if form_def(k).is_none() {
                continue;
            }
            let cur = if fld(k).is_some() { &prof[k.as_str()] } else { &user[k.as_str()] };
            let v = if v.as_str() == Some("") { Value::Null } else { v.clone() };
            if js_text(&v) != js_text(cur) {
                changed.insert(k.clone(), v);
            }
        }
        Ok(changed)
    }

    /// Kiểm giá trị rồi tạo đề xuất cập nhật hồ sơ chờ duyệt, gắn nguồn `onboarding`.
    pub(crate) async fn submit_own_form(&self, actor: &User, changed: Map<String, Value>, item_id: i64, title: &str) -> Result<(i64, usize), Response> {
        let payload = Value::Object(changed);
        e(self.precheck_profile(actor.id, &payload).await)?;
        let note = Some(format!("Khai báo khi hội nhập: {title}"));
        let (id, labels) = e(self.create_profile_request(actor, actor.id, &payload, note, Some(("onboarding", item_id))).await)?;
        Ok((id, labels.len()))
    }
}

// ── Thực thể per-object ──────────────────────────────────────────────────────────────────────
/// Hợp đồng lao động: xem theo quyền xem hồ sơ chủ hợp đồng; đính kèm chỉ HR.
pub struct HrmContractEntity {
    svc: HrmService,
}
impl HrmContractEntity {
    pub fn new(svc: HrmService) -> Self {
        Self { svc }
    }
    async fn owner(&self, id: i64) -> Option<Value> {
        let uid: Option<i64> = sqlx::query_scalar("SELECT user_id FROM hrm_contracts WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.svc.db).await.ok().flatten();
        self.svc.user_row(uid?).await.ok().flatten()
    }
}
#[async_trait]
impl EntityAccess for HrmContractEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.owner(id).await.map_or(false, |o| HrmService::can_view_profile(user, &o))
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.owner(id).await.map_or(false, |o| vi(&o, "id") == Some(user.id) || HrmService::can_manage(user))
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        self.owner(id).await.is_some() && HrmService::can_manage(user)
    }
}
/// Giấy tờ hồ sơ cá nhân (id = user_id): chỉ chính chủ và người có ĐÚNG `hrm.manage`; admin `*` KHÔNG vượt.
pub struct HrmProfileEntity {
    svc: HrmService,
}
impl HrmProfileEntity {
    pub fn new(svc: HrmService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for HrmProfileEntity {
    async fn can_view(&self, user: &User, uid: i64) -> bool {
        HrmService::can_view_sensitive(user, uid)
    }
    async fn can_attach(&self, user: &User, uid: i64) -> bool {
        self.svc.user_row(uid).await.ok().flatten().is_some() && (user.id == uid || HrmService::has_sensitive(user))
    }
}

// ── Gieo quyền & cấu hình mặc định ───────────────────────────────────────────────────────────
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_MANAGE, "Quản lý hồ sơ nhân sự: sửa toàn bộ, xem trường nhạy cảm, hợp đồng, lương, giấy tờ, người phụ thuộc; duyệt đề xuất cập nhật; quyết định nhân sự (Phòng HCTH)"),
        (PERM_VIEW_ALL, "Xem hồ sơ nhân sự toàn cơ quan (không gồm trường nhạy cảm)"),
    ];
    for (code, name) in perms {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'hrm', ?)").bind(code).bind(name).execute(db).await?;
    }
    let grants: [(&str, &[&str]); 2] = [("director", &[PERM_VIEW_ALL]), ("hr", &[PERM_MANAGE, PERM_VIEW_ALL])];
    for (role, codes) in grants {
        for code in codes {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(code).bind(role).execute(db).await?;
        }
    }
    for (k, v) in [("hrm.raise_cycle_high", 36), ("hrm.raise_cycle_low", 24), ("hrm.raise_cycle_hd111", 36), ("hrm.contract_remind_days", 30), ("hrm.raise_remind_days", 60)] {
        sqlx::query("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)").bind(k).bind(v.to_string()).bind(now_str()).execute(db).await?;
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
/// Gắn bằng `.merge(hrm::routes_with(svc))` (KHÔNG `nest`). Chỉ khai các tuyến ĐÃ port; tuyến còn lại
/// (templates, import) để rơi xuống proxy Node. Tuyến tĩnh (`people`, `reports`, `export`, `settings`, `reminders/run`) không đụng `{uid}`.
pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/meta", get(meta))
        .route("/api/hrm/people", get(people_list))
        .route("/api/hrm/people/{uid}", get(person_detail).put(person_update))
        .route("/api/hrm/people/{uid}/contracts", get(sub_list_contracts).post(sub_create_contracts))
        .route("/api/hrm/people/{uid}/work", get(sub_list_work).post(sub_create_work))
        .route("/api/hrm/people/{uid}/salary", get(sub_list_salary).post(sub_create_salary))
        .route("/api/hrm/people/{uid}/rewards", get(sub_list_rewards).post(sub_create_rewards))
        .route("/api/hrm/people/{uid}/trainings", get(sub_list_trainings).post(sub_create_trainings))
        .route("/api/hrm/contracts/{rid}", put(sub_update_contracts).delete(sub_delete_contracts))
        .route("/api/hrm/work/{rid}", put(sub_update_work).delete(sub_delete_work))
        .route("/api/hrm/salary/{rid}", put(sub_update_salary).delete(sub_delete_salary))
        .route("/api/hrm/rewards/{rid}", put(sub_update_rewards).delete(sub_delete_rewards))
        .route("/api/hrm/trainings/{rid}", put(sub_update_trainings).delete(sub_delete_trainings))
        .route("/api/hrm/reports", get(reports))
        .route("/api/hrm/export", get(export))
        .route("/api/hrm/reminders/run", post(reminders_run))
        .route("/api/hrm/settings", get(settings_get).put(settings_put))
        // ── H3 ──────────────────────────────────────────────────────────────────────────────
        .route("/api/hrm/contract-types", get(ct_list).post(ct_create))
        .route("/api/hrm/contract-types/{rid}", put(ct_update).delete(ct_delete))
        .route("/api/hrm/leave-reasons", get(lr_list).post(lr_create))
        .route("/api/hrm/leave-reasons/{rid}", put(lr_update).delete(lr_delete))
        .route("/api/hrm/leave-reason-categories", get(leave_reason_categories))
        .route("/api/hrm/custom-fields", get(cf_list).post(cf_create))
        .route("/api/hrm/custom-fields/{rid}", put(cf_update).delete(cf_delete))
        .route("/api/hrm/positions", get(pos_list).post(pos_create))
        .route("/api/hrm/positions/report", get(pos_report))
        .route("/api/hrm/positions/export", get(pos_export))
        .route("/api/hrm/positions/{rid}", get(pos_detail).put(pos_update).delete(pos_delete))
        .route("/api/hrm/positions/{rid}/quotas", put(pos_quotas))
        .route("/api/hrm/positions/{rid}/assign", post(pos_assign))
        .route("/api/hrm/dependents/meta", get(dep_meta))
        .route("/api/hrm/dependents/export", get(dep_export))
        .route("/api/hrm/dependents/{rid}", put(dep_update).delete(dep_delete))
        .route("/api/hrm/people/{uid}/dependents", get(dep_list).post(dep_create))
        .route("/api/hrm/changes", get(chg_list))
        .route("/api/hrm/changes/bulk", post(chg_bulk))
        .route("/api/hrm/changes/{rid}", get(chg_detail))
        .route("/api/hrm/changes/{rid}/approve", post(chg_approve))
        .route("/api/hrm/changes/{rid}/reject", post(chg_reject))
        .route("/api/hrm/changes/{rid}/cancel", post(chg_cancel))
        .route("/api/hrm/edit-policy", get(edit_policy_get).put(edit_policy_put))
        .route("/api/hrm/doc-types", get(type_list).post(type_create))
        .route("/api/hrm/doc-types/{rid}", put(type_update).delete(type_delete))
        .route("/api/hrm/people/{uid}/documents", get(doc_of_person).post(doc_create))
        .route("/api/hrm/documents", get(doc_list))
        .route("/api/hrm/documents/bulk", post(doc_bulk))
        .route("/api/hrm/documents/reminders/run", post(doc_reminders_run))
        .route("/api/hrm/documents/{rid}", get(doc_get).put(doc_update).delete(doc_delete))
        .route("/api/hrm/decisions", get(dec_list).post(dec_create))
        .route("/api/hrm/decisions/meta", get(dec_meta_get))
        .route("/api/hrm/decisions/run", post(dec_run))
        .route("/api/hrm/decisions/{rid}", get(dec_get).put(dec_update).delete(dec_delete))
        .route("/api/hrm/decisions/{rid}/apply", post(dec_apply))
        .route("/api/hrm/decisions/{rid}/cancel", post(dec_cancel))
        .route("/api/hrm/people/{uid}/decisions", get(dec_of_person))
        .route("/api/hrm/leaves", get(leave_list))
        .route("/api/hrm/leaves/{rid}", put(leave_update))
        .route("/api/hrm/leaves/{rid}/return", post(leave_return))
        .route("/api/hrm/leaves/{rid}/cancel", post(leave_cancel))
        .route("/api/hrm/people/{uid}/leaves", get(leave_of_person).post(leave_create))
        .route("/api/hrm/reports/movement", get(movement))
        .route("/api/hrm/handover/{uid}", get(handover::preview).post(handover::execute))
        // Dòng 600 — nội quy lao động: danh mục do chính cơ quan đặt + sổ vi phạm nội quy
        .route("/api/hrm/rule-catalog", get(noi_quy::catalog))
        .route("/api/hrm/rule-groups", post(noi_quy::group_create))
        .route("/api/hrm/rule-groups/{gid}", put(noi_quy::group_update).delete(noi_quy::group_delete))
        .route("/api/hrm/rules", post(noi_quy::rule_create))
        .route("/api/hrm/rules/{rid}", put(noi_quy::rule_update).delete(noi_quy::rule_delete))
        .route("/api/hrm/rule-violations", get(noi_quy::viol_list).post(noi_quy::viol_create))
        .route("/api/hrm/rule-violations/{vid}", put(noi_quy::viol_update).delete(noi_quy::viol_delete))
        .route("/api/hrm/rule-violations/{vid}/handle", post(noi_quy::viol_handle))
        // ── WAVE 8.4: mẫu công văn (sinh .docx) + nhập Excel ──────────────────────────────────
        .route("/api/hrm/templates", get(tpl_list).post(tpl_create))
        .route("/api/hrm/templates/variables", get(tpl_variables))
        .route("/api/hrm/templates/{rid}", get(tpl_get).put(tpl_update).delete(tpl_delete))
        .route("/api/hrm/templates/{rid}/generate", post(tpl_generate))
        .route("/api/hrm/import", post(import_run))
        .route("/api/hrm/import/template", get(import_template))
}
pub fn routes_with(svc: HrmService) -> Router<crate::AppState> {
    extra::start_scheduler(svc.clone());
    routes().merge(extra::routes()).layer(Extension(svc))
}
type Svc = Extension<HrmService>;

fn need_manage(u: &User) -> Result<(), Response> {
    if HrmService::can_manage(u) { Ok(()) } else { Err(into_resp(forbidden("Chỉ cán bộ tổ chức – nhân sự (quyền quản lý hồ sơ) được thực hiện"))) }
}
/// Nạp nhân sự + kiểm quyền xem hồ sơ (404/403).
async fn load_user(svc: &HrmService, u: &User, uid: i64) -> Result<Value, Response> {
    let row = e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    if !HrmService::can_view_profile(u, &row) {
        return Err(into_resp(forbidden("Bạn không có quyền xem hồ sơ của người này")));
    }
    Ok(row)
}

// ---- Danh sách
/// Dựng mệnh đề WHERE của danh sách nhân sự (GỒM lọc theo quyền của người gọi). Dùng chung cho cả
/// truy vấn lấy dữ liệu lẫn truy vấn đếm tổng, để tổng số luôn tính SAU khi đã lọc quyền.
async fn people_where(svc: &HrmService, user: &User, q: &HashMap<String, String>) -> R<(String, Vec<Value>)> {
    let mut wh: Vec<String> = vec!["u.deleted_at IS NULL".into(), "u.username <> 'admin'".into()];
    let mut b: Vec<Value> = vec![];
    if let Some(ids) = HrmService::scope_dept_ids(user) {
        // Người thường: chỉ chính mình; trưởng phòng: phòng mình phụ trách (+ chính mình)
        if ids.is_empty() {
            wh.push("u.id = ?".into());
            b.push(json!(user.id));
        } else {
            wh.push(format!("(u.department_id IN ({}) OR u.id = ?)", ids.iter().map(|_| "?").collect::<Vec<_>>().join(",")));
            b.extend(ids.iter().map(|i| json!(i)));
            b.push(json!(user.id));
        }
    }
    if q.get("status").map(String::as_str) != Some("all") {
        wh.push("u.status = 'active'".into());
    }
    if let Some(d) = q.get("department_id").and_then(|x| x.parse::<i64>().ok()) {
        let tree = platform_core::scope::dept_tree(&svc.db).await.map_err(db_err)?;
        let ids: Vec<i64> = platform_core::scope::with_descendants(&[d], &tree).into_iter().collect();
        wh.push(format!("u.department_id IN ({})", ids.iter().map(|_| "?").collect::<Vec<_>>().join(",")));
        b.extend(ids.iter().map(|i| json!(i)));
    }
    if let Some(s) = q.get("staff_type").filter(|s| !s.is_empty()) {
        wh.push("p.staff_type = ?".into());
        b.push(json!(s));
    }
    if let Some(n) = q.get("job_position_id").and_then(|x| x.parse::<i64>().ok()) {
        wh.push("p.job_position_id = ?".into());
        b.push(json!(n));
    }
    if let Some(s) = q.get("work_status").filter(|s| !s.is_empty()) {
        if s == "working" {
            wh.push("COALESCE(p.work_status, 'working') = 'working'".into());
        } else {
            wh.push("p.work_status = ?".into());
            b.push(json!(s));
        }
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("(u.full_name LIKE ? OR u.username LIKE ? OR u.employee_code LIKE ? OR p.job_position LIKE ? OR p.rank_title LIKE ?)".into());
        for _ in 0..5 {
            b.push(json!(format!("%{s}%")));
        }
    }
    if let (Some(cf), Some(cfv)) = (q.get("cf").and_then(|x| x.parse::<i64>().ok()), q.get("cfv").filter(|s| !s.is_empty())) {
        if let Some(f) = svc.custom_field(cf).await? {
            if vi(&f, "sensitive").unwrap_or(0) == 0 || HrmService::has_sensitive(user) {
                if matches!(vs(&f, "field_type").as_str(), "multiselect" | "text") {
                    wh.push("EXISTS (SELECT 1 FROM hrm_custom_values cv WHERE cv.user_id = u.id AND cv.field_id = ? AND cv.value LIKE ?)".into());
                    b.extend([json!(cf), json!(format!("%{cfv}%"))]);
                } else {
                    wh.push("EXISTS (SELECT 1 FROM hrm_custom_values cv WHERE cv.user_id = u.id AND cv.field_id = ? AND cv.value = ?)".into());
                    b.extend([json!(cf), json!(cfv)]);
                }
            }
        }
    }
    Ok((wh.join(" AND "), b))
}

// Các bảng nối của danh sách nhân sự — DÙNG CHUNG cho truy vấn lấy dữ liệu và truy vấn đếm tổng.
const PEOPLE_FROM: &str = "FROM users u LEFT JOIN departments d ON d.id = u.department_id \
     LEFT JOIN positions ps ON ps.id = u.position_id \
     LEFT JOIN hrm_profiles p ON p.user_id = u.id LEFT JOIN hrm_job_positions jp ON jp.id = p.job_position_id";

/// Tổng số hồ sơ NHÌN THẤY sau khi đã lọc theo quyền của người gọi (đếm trên cùng WHERE với danh sách).
async fn people_count(svc: &HrmService, user: &User, q: &HashMap<String, String>) -> R<i64> {
    let (where_sql, b) = people_where(svc, user, q).await?;
    svc.count(&format!("SELECT COUNT(*) {PEOPLE_FROM} WHERE {where_sql}"), &b).await
}

async fn people_rows(svc: &HrmService, user: &User, q: &HashMap<String, String>) -> R<Vec<Value>> {
    let (where_sql, b) = people_where(svc, user, q).await?;
    let mut sql = format!(
        "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.gender, u.birth_date, u.joined_at, u.department_id, u.title, u.job_group, \
         u.status, u.avatar_color, u.employee_code, d.name AS department_name, ps.name AS position_name, p.*, jp.name AS job_position_name, jp.code AS job_position_code \
         {PEOPLE_FROM} WHERE {where_sql} ORDER BY d.sort_order, COALESCE(ps.level, 9), u.sort_order, u.full_name"
    );
    // Phân trang TÙY CHỌN: giữ mặc định cũ (trả tất cả) khi KHÔNG có `limit` để không phá bên gọi hiện có
    // (báo cáo và xuất Excel gọi không kèm `limit` nên vẫn nhận đủ). Có `limit` thì chỉ nạp + làm giàu 1 trang.
    if let Some(lim) = q.get("limit").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n > 0) {
        let off = q.get("offset").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n >= 0).unwrap_or(0);
        sql.push_str(&format!(" LIMIT {} OFFSET {}", lim.min(5000), off));
    }
    let rows = svc.rows(&sql, &b).await?;
    let cy = svc.cycles().await;
    let mut out = vec![];
    for mut x in rows {
        // Cột `id` bị `p.*` che nếu trùng — dựng lại từ user_id (như Node: x.id = x.id || x.user_id)
        let id = vi(&x, "id").or_else(|| vi(&x, "user_id")).unwrap_or(0);
        let c = svc.current_contract(id).await?;
        let nr = HrmService::next_raise(&x, &x, cy);
        if let Some(m) = x.as_object_mut() {
            m.insert("id".into(), json!(id));
            m.insert("user_id".into(), json!(id));
            m.insert("contract_end".into(), c.as_ref().map(|c| c["end_date"].clone()).unwrap_or(Value::Null));
            m.insert("contract_type".into(), c.as_ref().map(|c| c["contract_type"].clone()).unwrap_or(Value::Null));
            m.insert("next_raise".into(), nr["date"].clone());
        }
        out.push(x);
    }
    Ok(out)
}

async fn people_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    // Danh sách chỉ trả trường không nhạy cảm (kể cả với HR) — trường nhạy cảm xem trong chi tiết từng hồ sơ
    let total = e(people_count(&svc, &u, &q).await)?;
    let mut rows = e(people_rows(&svc, &u, &q).await)?;
    rows.iter_mut().for_each(strip_sensitive);
    // Chỉ coi là "bị cắt" khi người gọi CÓ phân trang (limit) mà vẫn còn hồ sơ phía sau trang hiện tại.
    let paged = q.get("limit").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n > 0).is_some();
    let off = q.get("offset").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n >= 0).unwrap_or(0);
    let truncated = paged && (off + rows.len() as i64) < total;
    ok_count(json!(rows), total, truncated)
}

// ---- Chi tiết
async fn person_detail(Extension(svc): Svc, AuthUser(me): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    let u = load_user(&svc, &me, uid).await?;
    let sensitive = HrmService::can_view_sensitive(&me, uid);
    let manage = HrmService::can_manage(&me);
    let hr_sens = HrmService::has_sensitive(&me);
    let is_self = uid == me.id;
    let p0 = e(svc.profile_row(uid).await)?;
    let mut profile = p0.clone();
    if !sensitive {
        strip_sensitive(&mut profile);
    }
    let list = |s: &Sub| {
        let sql = format!("SELECT * FROM {} WHERE user_id = ? AND deleted_at IS NULL ORDER BY {}", s.table, s.order);
        let svc = svc.clone();
        async move { svc.rows(&sql, &[json!(uid)]).await }
    };
    let mut contracts = e(list(&sub_of("contracts")).await)?;
    for c in contracts.iter_mut() {
        let n = e(svc.count("SELECT COUNT(*) FROM files WHERE entity = 'hrm_contract' AND entity_id = ? AND deleted_at IS NULL", &[c["id"].clone()]).await)?;
        c["file_count"] = json!(n);
    }
    let jp = match vi(&p0, "job_position_id") {
        Some(id) => e(svc.row("SELECT * FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?,
        None => None,
    };
    let reason = match vi(&p0, "leave_reason_id") {
        Some(id) => e(svc.row("SELECT name FROM hrm_leave_reasons WHERE id = ?", &[json!(id)]).await)?,
        None => None,
    };
    let cy = svc.cycles().await;
    let next_raise = HrmService::next_raise(&p0, &u, cy);
    let cnt = |sql: &'static str| {
        let svc = svc.clone();
        async move { svc.count(sql, &[json!(uid)]).await }
    };
    let family = sensitive;
    let docs_ok = hr_sens || is_self;
    let docs_sql = if hr_sens {
        "SELECT COUNT(*) FROM hrm_documents WHERE user_id = ? AND deleted_at IS NULL"
    } else {
        "SELECT COUNT(*) FROM hrm_documents WHERE user_id = ? AND deleted_at IS NULL AND hidden_from_self = 0 AND type_id NOT IN (SELECT id FROM hrm_doc_types WHERE hidden_from_self = 1)"
    };
    let counts = json!({
        "dependents": if family { json!(e(cnt("SELECT COUNT(*) FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL").await)?) } else { Value::Null },
        "documents": if docs_ok { json!(e(cnt(docs_sql).await)?) } else { Value::Null },
        "decisions": e(cnt("SELECT COUNT(*) FROM hrm_decisions WHERE user_id = ? AND deleted_at IS NULL").await)?,
        "changes_pending": if docs_ok { json!(e(cnt("SELECT COUNT(*) FROM hrm_change_requests WHERE user_id = ? AND status = 'pending' AND deleted_at IS NULL").await)?) } else { Value::Null },
    });
    let active_leave = e(svc.row("SELECT * FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL AND status IN ('scheduled','on_leave') ORDER BY start_date LIMIT 1", &[json!(uid)]).await)?;
    let policy = if is_self { json!(e(svc.policy().await)?) } else { Value::Null };
    // Quỹ phép năm nay (phân hệ Nghỉ phép). Ai xem được hồ sơ thì xem được, như bản Node.
    let year: i64 = today_str()[..4].parse().unwrap_or(0);
    let mut leave = crate::timeoff::balance_of(&svc.db, uid, year).await;
    leave["year"] = json!(year);
    ok(json!({
        "user": u, "profile": profile,
        "perm": { "sensitive": sensitive, "manage": manage, "edit_self": is_self, "files": sensitive, "hr_sensitive": hr_sens, "family": family, "documents": docs_ok, "changes": docs_ok },
        "job_position": jp.map(|j| json!({ "id": j["id"], "code": j["code"], "name": j["name"], "group_kind": j["group_kind"], "rank_title": j["rank_title"], "rank_grade": j["rank_grade"] })),
        "leave_reason": reason.map(|r| r["name"].clone()),
        "next_raise": next_raise, "default_group": HrmService::default_group(&u),
        "current_contract": contracts.first().cloned(), "contracts": contracts,
        "work": e(list(&sub_of("work")).await)?, "salary": e(list(&sub_of("salary")).await)?,
        "rewards": e(list(&sub_of("rewards")).await)?, "trainings": e(list(&sub_of("trainings")).await)?,
        "custom": e(svc.custom_values(uid, sensitive).await)?,
        "counts": counts, "active_leave": active_leave, "policy": policy,
        "leave": leave,
    }))
}

// ---- Cập nhật hồ sơ
async fn person_update(Extension(svc): Svc, AuthUser(me): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    let u = load_user(&svc, &me, uid).await?;
    let manage = HrmService::can_manage(&me);
    let is_self = uid == me.id;
    if !manage && !is_self {
        return Err(into_resp(forbidden("Bạn chỉ được cập nhật hồ sơ của chính mình")));
    }
    if manage {
        // Trường nhạy cảm (kể cả trường tùy chỉnh gắn cờ nhạy cảm): chỉ người có ĐÚNG quyền hrm.manage
        if !HrmService::has_sensitive(&me) {
            let mut bad_key = sensitive_keys().any(|k| body.get(k).is_some());
            if !bad_key {
                for k in body.get("custom").and_then(Value::as_object).map(|o| o.keys().cloned().collect::<Vec<_>>()).unwrap_or_default() {
                    if svc.is_sensitive_custom(k.trim_start_matches("cf_").parse().unwrap_or(0)).await {
                        bad_key = true;
                    }
                }
            }
            if bad_key {
                return Err(into_resp(forbidden("Trường nhạy cảm chỉ do cán bộ được cấp quyền quản lý hồ sơ nhân sự cập nhật")));
            }
        }
        let r1 = e(svc.apply_profile(Some(me.id), uid, &body, true, body.get("check_required") == Some(&json!(true))).await)?;
        let name = vs(&u, "full_name");
        svc.audit(Some(me.id), "hrm.profile.update", "user", Some(uid), &format!("Cập nhật hồ sơ nhân sự {name}: {}", if r1.labels.is_empty() { "không thay đổi".into() } else { r1.labels.join(", ") }), Some(r1.log.clone())).await;
        if !is_self && !r1.labels.is_empty() {
            let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
            svc.notify(&[uid], "hrm.update", &format!("{phong} cập nhật hồ sơ nhân sự của bạn"), &r1.labels.join(", "), &format!("/hrm/{uid}"), None, None, Some(me.id)).await;
        }
        return ok(json!({ "ok": true, "changed": r1.labels, "pending": [], "request_id": null }));
    }
    // Chính chủ: tách theo chính sách tự cập nhật
    let (direct, approval, denied) = e(svc.split_self(uid, &body).await)?;
    if !denied.is_empty() {
        let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
        return Err(into_resp(forbidden(&format!("Bạn không được tự sửa: {}. Liên hệ {phong}.", denied.join(", ")))));
    }
    let has_approval = approval.as_object().map_or(false, |o| !o.is_empty());
    if has_approval {
        e(svc.precheck_profile(uid, &approval).await)?;
    }
    let mut changed = vec![];
    if direct.as_object().map_or(false, |o| !o.is_empty()) {
        let r1 = e(svc.apply_profile(Some(me.id), uid, &direct, false, false).await)?;
        changed = r1.labels;
        if !changed.is_empty() {
            svc.audit(Some(me.id), "hrm.profile.self_update", "user", Some(uid), &format!("Tự cập nhật thông tin cá nhân: {}", changed.join(", ")), Some(r1.log)).await;
            let hr = svc.hr_ids().await;
            svc.notify(&hr, "hrm.self_update", &format!("{} cập nhật thông tin cá nhân trong hồ sơ", me.username), &changed.join(", "), &format!("/hrm/{uid}"), None, None, Some(me.id)).await;
        }
    }
    let (mut request_id, mut pending) = (Value::Null, vec![]);
    if has_approval {
        let note = body.get("request_note").and_then(Value::as_str).map(String::from);
        let (id, labels) = e(svc.create_profile_request(&me, uid, &approval, note, None).await)?;
        request_id = json!(id);
        pending = labels;
    }
    ok(json!({ "ok": true, "changed": changed, "pending": pending, "request_id": request_id }))
}

// ---- Thẻ con (CRUD)
async fn sub_list(key: &'static str, svc: HrmService, u: User, uid: String) -> Out {
    let uid = id_param(&uid)?;
    load_user(&svc, &u, uid).await?;
    let s = sub_of(key);
    ok(json!(e(svc.rows(&format!("SELECT * FROM {} WHERE user_id = ? AND deleted_at IS NULL ORDER BY {}", s.table, s.order), &[json!(uid)]).await)?))
}
/// Loại hợp đồng chọn từ danh mục → điền tên loại (giữ trường chữ cũ để tương thích).
async fn fill_contract_type(svc: &HrmService, body: &Value) -> R<Value> {
    let mut b = body.clone();
    if let Some(tid) = body.get("contract_type_id").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).filter(|n| *n > 0) {
        let t = svc.row("SELECT * FROM hrm_contract_types WHERE id = ? AND deleted_at IS NULL", &[json!(tid)]).await?.ok_or_else(|| bad("Loại hợp đồng không tồn tại"))?;
        b["contract_type"] = t["name"].clone();
    }
    Ok(b)
}
async fn sub_create(key: &'static str, svc: HrmService, me: User, h: HeaderMap, uid: String, body: Value) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let uid = id_param(&uid)?;
    let u = load_user(&svc, &me, uid).await?;
    let s = sub_of(key);
    let b = if key == "contracts" { e(fill_contract_type(&svc, &body).await)? } else { body.clone() };
    let data = validate(&b, &s.rules, false).map_err(|m| into_resp(bad(m)))?;
    let map: Map<String, Value> = data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
    (s.check)(&map).map_err(|m| into_resp(bad(m)))?;
    let t = now_str();
    let mut cols: Vec<String> = data.iter().map(|(k, _)| k.to_string()).collect();
    let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
    for (c, v) in [("user_id", json!(uid)), ("created_by", json!(me.id)), ("created_at", json!(t)), ("updated_at", json!(t))] {
        cols.push(c.into());
        binds.push(v);
    }
    let sql = format!("INSERT INTO {} ({}) VALUES ({})", s.table, cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    let id = q.execute(&svc.db).await.map_err(|x| into_resp(db_err(x)))?.last_insert_rowid();
    if key == "salary" && body.get("apply_to_profile") != Some(&json!(false)) {
        e(svc.sync_salary(uid, me.id).await)?;
    }
    if key == "contracts" {
        // Gắn tệp người dùng vừa tải lên (chưa gắn) vào hợp đồng
        for fid in body.get("file_ids").and_then(Value::as_array).cloned().unwrap_or_default().iter().filter_map(Value::as_i64) {
            let _ = sqlx::query("UPDATE files SET entity = 'hrm_contract', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL").bind(id).bind(fid).bind(me.id).execute(&svc.db).await;
        }
    }
    svc.audit(Some(me.id), &format!("hrm.{key}.create"), "user", Some(uid), &format!("Thêm {} cho {}: {}", s.label, vs(&u, "full_name"), (s.describe)(&map)), if key == "salary" { None } else { Some(Value::Object(map)) }).await;
    ok(json!({ "id": id }))
}
async fn sub_update(key: &'static str, svc: HrmService, me: User, h: HeaderMap, rid: String, body: Value) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let rid = id_param(&rid)?;
    let s = sub_of(key);
    let row = e(svc.row(&format!("SELECT * FROM {} WHERE id = ? AND deleted_at IS NULL", s.table), &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found(&format!("Không tìm thấy {}", s.label))))?;
    let b = if key == "contracts" { e(fill_contract_type(&svc, &body).await)? } else { body.clone() };
    let data = validate(&b, &s.rules, true).map_err(|m| into_resp(bad(m)))?;
    let mut merged = row.as_object().cloned().unwrap_or_default();
    for (k, v) in &data {
        merged.insert(k.to_string(), v.clone());
    }
    (s.check)(&merged).map_err(|m| into_resp(bad(m)))?;
    let uid = vi(&row, "user_id").unwrap_or(0);
    let mut sets: Vec<String> = data.iter().map(|(k, _)| format!("{k} = ?")).collect();
    let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
    sets.push("updated_at = ?".into());
    binds.extend([json!(now_str()), json!(rid)]);
    e(svc.exec(&format!("UPDATE {} SET {} WHERE id = ?", s.table, sets.join(", ")), &binds).await)?;
    if key == "salary" && body.get("apply_to_profile") != Some(&json!(false)) {
        e(svc.sync_salary(uid, me.id).await)?;
    }
    let name = e(svc.user_row(uid).await)?.map(|x| vs(&x, "full_name")).unwrap_or_default();
    let patch: Map<String, Value> = data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
    svc.audit(Some(me.id), &format!("hrm.{key}.update"), "user", Some(uid), &format!("Sửa {} của {name}: {}", s.label, (s.describe)(&merged)), if key == "salary" { None } else { Some(Value::Object(patch)) }).await;
    ok(json!({ "ok": true }))
}
async fn sub_delete(key: &'static str, svc: HrmService, me: User, h: HeaderMap, rid: String) -> Out {
    guard_csrf(&h)?;
    need_manage(&me)?;
    let rid = id_param(&rid)?;
    let s = sub_of(key);
    let row = e(svc.row(&format!("SELECT * FROM {} WHERE id = ? AND deleted_at IS NULL", s.table), &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found(&format!("Không tìm thấy {}", s.label))))?;
    let uid = vi(&row, "user_id").unwrap_or(0);
    e(svc.exec(&format!("UPDATE {} SET deleted_at = ? WHERE id = ?", s.table), &[json!(now_str()), json!(rid)]).await)?;
    if key == "salary" {
        e(svc.sync_salary(uid, me.id).await)?;
    }
    let name = e(svc.user_row(uid).await)?.map(|x| vs(&x, "full_name")).unwrap_or_default();
    let map = row.as_object().cloned().unwrap_or_default();
    svc.audit(Some(me.id), &format!("hrm.{key}.delete"), "user", Some(uid), &format!("Xóa {} của {name}: {}", s.label, (s.describe)(&map)), None).await;
    ok(json!({ "ok": true }))
}
macro_rules! sub_handlers {
    ($key:literal, $list:ident, $create:ident, $update:ident, $delete:ident) => {
        async fn $list(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
            sub_list($key, svc, u, uid).await
        }
        async fn $create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(b): Json<Value>) -> Out {
            sub_create($key, svc, u, h, uid, b).await
        }
        async fn $update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
            sub_update($key, svc, u, h, rid, b).await
        }
        async fn $delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
            sub_delete($key, svc, u, h, rid).await
        }
    };
}
sub_handlers!("contracts", sub_list_contracts, sub_create_contracts, sub_update_contracts, sub_delete_contracts);
sub_handlers!("work", sub_list_work, sub_create_work, sub_update_work, sub_delete_work);
sub_handlers!("salary", sub_list_salary, sub_create_salary, sub_update_salary, sub_delete_salary);
sub_handlers!("rewards", sub_list_rewards, sub_create_rewards, sub_update_rewards, sub_delete_rewards);
sub_handlers!("trainings", sub_list_trainings, sub_create_trainings, sub_update_trainings, sub_delete_trainings);

// ---- Báo cáo
async fn report_scope(svc: &HrmService, u: &User, q: &HashMap<String, String>) -> Result<Option<Vec<i64>>, Response> {
    let ids = HrmService::scope_dept_ids(u);
    if matches!(&ids, Some(v) if v.is_empty()) {
        return Err(into_resp(forbidden("Bạn không có quyền xem báo cáo nhân sự")));
    }
    if let Some(d) = q.get("department_id").and_then(|x| x.parse::<i64>().ok()) {
        if matches!(&ids, Some(v) if !v.contains(&d)) {
            return Err(into_resp(forbidden("Bạn không có quyền xem báo cáo phòng này")));
        }
        let tree = platform_core::scope::dept_tree(&svc.db).await.map_err(|x| into_resp(db_err(x)))?;
        return Ok(Some(platform_core::scope::with_descendants(&[d], &tree).into_iter().collect()));
    }
    Ok(ids)
}
fn tally(rows: &[&Value], f: impl Fn(&Value) -> Option<String>) -> Vec<Value> {
    let mut m: Vec<(String, i64)> = vec![];
    for x in rows {
        let k = f(x).filter(|s| !s.is_empty()).unwrap_or_else(|| "Chưa cập nhật".into());
        match m.iter_mut().find(|(l, _)| *l == k) {
            Some(e) => e.1 += 1,
            None => m.push((k, 1)),
        }
    }
    m.sort_by(|a, b| b.1.cmp(&a.1));
    m.into_iter().map(|(label, value)| json!({ "label": label, "value": value })).collect()
}
async fn reports(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let dept_ids = report_scope(&svc, &u, &q).await?;
    let all = e(people_rows(&svc, &u, &HashMap::new()).await)?;
    let rows: Vec<&Value> = all
        .iter()
        .filter(|x| {
            vs(x, "status") == "active"
                && dept_ids.as_ref().map_or(true, |ids| vi(x, "department_id").map_or(false, |d| ids.contains(&d)))
                && matches!(x["work_status"].as_str().unwrap_or("working"), "working" | "leave")
        })
        .collect();
    let td = today_str();
    let age = |x: &Value| -> Option<String> {
        let b = x["birth_date"].as_str()?;
        let b = b.get(..10)?;
        let mut a = td[..4].parse::<i64>().ok()? - b[..4].parse::<i64>().ok()?;
        if td[5..] < b[5..] {
            a -= 1;
        }
        Some(match a { ..=29 => "Dưới 30 tuổi", 30..=39 => "Từ 30 đến 39 tuổi", 40..=49 => "Từ 40 đến 49 tuổi", 50..=59 => "Từ 50 đến 59 tuổi", _ => "Từ 60 tuổi trở lên" }.into())
    };
    const AGE_ORDER: [&str; 6] = ["Dưới 30 tuổi", "Từ 30 đến 39 tuổi", "Từ 40 đến 49 tuổi", "Từ 50 đến 59 tuổi", "Từ 60 tuổi trở lên", "Chưa cập nhật"];
    let mut by_age = tally(&rows, age);
    by_age.sort_by_key(|x| AGE_ORDER.iter().position(|a| Some(*a) == x["label"].as_str()).unwrap_or(99));
    let days = q.get("days").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(svc.setting_i64("hrm.contract_remind_days", 30).await).min(365);
    let raise_days = q.get("raise_days").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(svc.setting_i64("hrm.raise_remind_days", 60).await).min(365);
    let s = |k: &'static str| move |x: &Value| x[k].as_str().map(String::from);
    ok(json!({
        "total": rows.len(),
        "by_department": tally(&rows, s("department_name")), "by_position": tally(&rows, s("position_name")),
        "by_job_position": tally(&rows, |x| x["job_position_name"].as_str().or_else(|| x["job_position"].as_str()).map(String::from)),
        "by_gender": tally(&rows, s("gender")), "by_age": by_age,
        "by_education": tally(&rows, s("education_level")), "by_political": tally(&rows, s("political_theory")),
        "by_staff_type": tally(&rows, |x| x["staff_type"].as_str().map(|k| label_of(STAFF_TYPES, k)).filter(|l| !l.is_empty())),
        "contracts_expiring": e(svc.expiring_contracts(days, 30, &dept_ids, false).await)?,
        "upcoming_raises": e(svc.upcoming_raises(raise_days, &dept_ids, true).await)?,
        "days": days, "raise_days": raise_days,
    }))
}

// ---- Xuất “Danh sách trích ngang” (CSV; ?format=xlsx → chuyển Node)
fn csv_safe(s: String) -> String {
    // Chống chèn công thức khi mở bằng Excel (trừ số thuần)
    let numeric = s.parse::<f64>().is_ok();
    if !numeric && s.starts_with(['=', '+', '-', '@', '\t', '\r']) { format!("'{s}") } else { s }
}
async fn export(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>, req: axum::extract::Request) -> Response {
    if q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match export_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn export_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let dept_ids = report_scope(&svc, &u, &q).await?;
    let sens = HrmService::has_sensitive(&u);
    let mut fq: HashMap<String, String> = HashMap::new();
    for k in ["department_id", "staff_type", "job_position_id", "work_status", "q", "cf", "cfv"] {
        if let Some(v) = q.get(k) {
            fq.insert(k.into(), v.clone());
        }
    }
    let rows: Vec<Value> = e(people_rows(&svc, &u, &fq).await)?
        .into_iter()
        .filter(|x| vs(x, "status") == "active" && dept_ids.as_ref().map_or(true, |ids| vi(x, "department_id").map_or(false, |d| ids.contains(&d))))
        .collect();
    type Col = (&'static str, Box<dyn Fn(&Value) -> String + Send + Sync>);
    let k = |key: &'static str| -> Box<dyn Fn(&Value) -> String + Send + Sync> {
        Box::new(move |x: &Value| match &x[key] { Value::Null => String::new(), Value::String(s) => s.clone(), o => o.to_string() })
    };
    let d = |key: &'static str| -> Box<dyn Fn(&Value) -> String + Send + Sync> { Box::new(move |x: &Value| fmt_d_vn(x[key].as_str().unwrap_or(""))) };
    let mut cols: Vec<Col> = vec![
        ("Mã nhân sự", Box::new(|x| x["employee_code"].as_str().filter(|s| !s.is_empty()).or(x["username"].as_str()).unwrap_or("").to_string())),
        ("Họ và tên", k("full_name")), ("Ngày sinh", d("birth_date")), ("Giới tính", k("gender")), ("Phòng", k("department_name")),
        ("Chức vụ / chức danh", Box::new(|x| x["title"].as_str().filter(|s| !s.is_empty()).or(x["position_name"].as_str()).unwrap_or("").to_string())),
        ("Loại nhân sự", Box::new(|x| label_of(STAFF_TYPES, x["staff_type"].as_str().unwrap_or("")))),
        ("Vị trí việc làm", Box::new(|x| x["job_position_name"].as_str().filter(|s| !s.is_empty()).or(x["job_position"].as_str()).unwrap_or("").to_string())),
        ("Mã vị trí việc làm", k("job_position_code")),
        ("Tình trạng", Box::new(|x| label_of(WORK_STATUS, x["work_status"].as_str().unwrap_or("working")))),
        ("Chức danh nghề nghiệp / ngạch", k("rank_title")), ("Mã ngạch", k("rank_code")), ("Bậc", k("salary_step")), ("Hệ số lương", k("salary_coef")),
        ("Ngày hưởng bậc", d("step_date")), ("Nâng bậc dự kiến", d("next_raise")), ("Phụ cấp chức vụ", k("position_allowance")),
        ("Thâm niên vượt khung (%)", k("seniority_pct")), ("Phụ cấp khác", k("other_allowance")), ("Ngày tuyển dụng", d("recruited_at")),
        ("Ngày vào làm", d("joined_at")), ("Hợp đồng hiện hành", k("contract_type")), ("Hợp đồng đến ngày", d("contract_end")),
        ("Trình độ chuyên môn", k("education_level")), ("Chuyên ngành", k("major")), ("Lý luận chính trị", k("political_theory")),
        ("Quản lý nhà nước", k("state_mgmt")), ("Tin học", k("it_level")), ("Ngoại ngữ", k("foreign_language")), ("Ngày vào Đảng", d("party_date")),
        ("Đoàn thể", k("unions")), ("Dân tộc", k("ethnicity")), ("Tôn giáo", k("religion")), ("Quê quán", k("hometown")),
        ("Nơi thường trú", k("permanent_address")), ("Chỗ ở hiện nay", k("current_address")), ("Điện thoại", k("phone")), ("Email", k("email")),
    ];
    if sens {
        cols.extend([
            ("Số CCCD", k("id_number")), ("Ngày cấp", d("id_issue_date")), ("Nơi cấp", k("id_issue_place")), ("Mã số BHXH", k("social_insurance_no")),
            ("Mã số thuế", k("tax_code")), ("Số tài khoản", k("bank_account")), ("Ngân hàng", k("bank_name")),
        ]);
    }
    // Trường tùy chỉnh (trường nhạy cảm chỉ xuất cho HR có quyền)
    let cfs: Vec<Value> = e(svc.custom_fields(false).await)?.into_iter().filter(|f| sens || vi(f, "sensitive").unwrap_or(0) == 0).collect();
    let mut cmap: HashMap<(i64, i64), String> = HashMap::new();
    if !cfs.is_empty() {
        let ids: Vec<Value> = cfs.iter().map(|f| f["id"].clone()).collect();
        let sql = format!("SELECT user_id, field_id, value FROM hrm_custom_values WHERE field_id IN ({})", ids.iter().map(|_| "?").collect::<Vec<_>>().join(","));
        for r0 in e(svc.rows(&sql, &ids).await)? {
            cmap.insert((vi(&r0, "user_id").unwrap_or(0), vi(&r0, "field_id").unwrap_or(0)), vs(&r0, "value"));
        }
    }
    let header: Vec<String> = ["STT"].into_iter().map(String::from).chain(cols.iter().map(|c| c.0.to_string())).chain(cfs.iter().map(|f| vs(f, "label"))).collect();
    let mut out: Vec<Vec<String>> = vec![];
    for (i, x) in rows.iter().enumerate() {
        let mut line = vec![(i + 1).to_string()];
        line.extend(cols.iter().map(|c| csv_safe((c.1)(x))));
        for f in &cfs {
            let raw = cmap.get(&(vi(x, "id").unwrap_or(0), vi(f, "id").unwrap_or(0)));
            line.push(csv_safe(match (raw, vs(f, "field_type").as_str()) {
                (None, _) => String::new(),
                (Some(r0), "multiselect") => parse_json(Some(r0), json!([])).as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect::<Vec<_>>().join("; ")).unwrap_or_default(),
                (Some(r0), "bool") => if r0 == "1" { "Có".into() } else { "Không".into() },
                (Some(r0), "date") => fmt_d_vn(r0),
                (Some(r0), _) => r0.clone(),
            }));
        }
        out.push(line);
    }
    svc.audit(Some(u.id), "hrm.export", "user", None, &format!("Xuất danh sách trích ngang ({} người{})", rows.len(), if sens { ", gồm trường nhạy cảm" } else { "" }), None).await;
    let hdr: Vec<&str> = header.iter().map(String::as_str).collect();
    Ok(csv_response(&format!("danh-sach-trich-ngang-{}.csv", today_str()), &hdr, out))
}

// ---- Nhắc việc & cấu hình
async fn reminders_run(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let (contracts, raises) = e(svc.run_reminders().await)?;
    let documents = e(svc.run_doc_reminders().await)?;
    let leaves = e(svc.run_leave_reminders().await)?;
    svc.audit(Some(u.id), "hrm.reminders.run", "settings", None, &format!("Chạy nhắc: {contracts} hợp đồng, {raises} nâng lương, {documents} giấy tờ, {leaves} tạm nghỉ"), None).await;
    ok(json!({ "contracts": contracts, "raises": raises, "documents": documents, "leaves": leaves }))
}
const SETTING_KEYS: &[(&str, i64)] = &[("raise_cycle_high", 36), ("raise_cycle_low", 24), ("raise_cycle_hd111", 36), ("contract_remind_days", 30), ("raise_remind_days", 60), ("leave_return_remind_days", 7)];
/// Cờ quyền cấp phân hệ cho giao diện (ẩn/hiện thẻ Danh mục, Giấy tờ, nút quản lý vị trí…).
/// CHỈ trả cờ quyền của chính người gọi — không danh sách người, không dữ liệu cá nhân.
/// Giá trị lấy đúng từ các hàm quyền đang dùng để chặn tuyến, nên cờ không bao giờ rộng hơn
/// quyền thật: `can_manage` = `hrm.manage` (như `GET /api/hrm/decisions`),
/// `can_review` = ĐÚNG `hrm.manage` cấp trực tiếp — admin `*` không tự có (như `GET /api/hrm/changes`).
async fn meta(AuthUser(u): AuthUser) -> Out {
    ok(json!({
        "can_manage": HrmService::can_manage(&u),
        "can_view_all": HrmService::can_view_all(&u),
        "can_review": HrmService::has_sensitive(&u),
    }))
}
async fn settings_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let mut out = Map::new();
    for (k, def) in SETTING_KEYS {
        out.insert((*k).into(), svc.setting(&format!("hrm.{k}")).await.unwrap_or(json!(def)));
    }
    out.insert("dependent_nationality".into(), svc.setting("hrm.dependent_nationality").await.unwrap_or(json!("Việt Nam")));
    out.insert("change_reviewer_id".into(), svc.setting("hrm.change_reviewer_id").await.unwrap_or(Value::Null));
    ok(Value::Object(out))
}
async fn settings_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut rules: Vec<Rule> = vec![
        r("dependent_nationality", "Quốc tịch mặc định của người phụ thuộc", Ty::S(60), false),
        r("change_reviewer_id", "Người duyệt đề xuất cập nhật", Ty::Int(1, NOLIM), false),
    ];
    for (k, _) in SETTING_KEYS {
        rules.push(r(k, k, Ty::Int(1, 365), false));
    }
    let data = validate(&body, &rules, true).map_err(|m| into_resp(bad(m)))?;
    for (k, v) in &data {
        if *k == "change_reviewer_id" && !v.is_null() {
            let id = v.as_i64().unwrap_or(0);
            let rv = platform_core::rbac::load_user(&svc.db, id).await.map_err(|x| into_resp(db_err(x)))?;
            if !rv.map_or(false, |r| HrmService::has_sensitive(&r)) {
                return Err(into_resp(bad("Người duyệt phải có quyền quản lý hồ sơ nhân sự")));
            }
        }
    }
    for (k, v) in &data {
        if *k == "change_reviewer_id" {
            e(svc.set_setting("hrm.change_reviewer_id", v, u.id).await)?;
        } else if !v.is_null() && v.as_str() != Some("") {
            e(svc.set_setting(&format!("hrm.{k}"), v, u.id).await)?;
        }
    }
    let log: Map<String, Value> = data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
    svc.audit(Some(u.id), "hrm.settings", "settings", None, "Cập nhật cấu hình hồ sơ nhân sự (chu kỳ nâng bậc, thời hạn nhắc)", Some(Value::Object(log))).await;
    ok(json!({ "ok": true }))
}

// ── Kiểm thử logic thuần ─────────────────────────────────────────────────────────────────────
#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    #[test]
    fn admin_khong_co_quyen_nhay_cam() {
        let admin = user(1, &["*"], true);
        let hr = user(2, &[PERM_MANAGE], false);
        // admin có mọi quyền per-request nhưng KHÔNG có trường nhạy cảm của người khác
        assert!(HrmService::can_manage(&admin) && HrmService::can_view_all(&admin));
        assert!(!HrmService::has_sensitive(&admin));
        assert!(!HrmService::can_view_sensitive(&admin, 9));
        assert!(HrmService::can_view_sensitive(&hr, 9));
        assert!(HrmService::can_view_sensitive(&admin, 1), "chính chủ luôn xem được");
    }

    #[test]
    fn pham_vi_xem_ho_so() {
        let staff = user(5, &[], false);
        let mut mgr = user(6, &[], false);
        mgr.managed_dept_ids = vec![3];
        let other = json!({ "id": 7, "department_id": 3, "manager_id": null });
        let far = json!({ "id": 8, "department_id": 9, "manager_id": null });
        assert!(!HrmService::can_view_profile(&staff, &other), "nhân viên không xem người khác");
        assert!(HrmService::can_view_profile(&staff, &json!({ "id": 5 })), "chính chủ");
        assert!(HrmService::can_view_profile(&mgr, &other) && !HrmService::can_view_profile(&mgr, &far), "trưởng phòng theo phòng");
        assert!(HrmService::can_view_profile(&user(9, &[PERM_VIEW_ALL], false), &far));
    }

    #[test]
    fn nang_bac_theo_chu_ky() {
        let c = Cycles { high: 36, low: 24, hd111: 36 };
        let u = json!({ "position_name": "Chuyên viên" });
        let p = json!({ "step_date": "2024-01-31" });
        assert_eq!(HrmService::next_raise(&p, &u, c)["date"], "2027-01-31");
        let low = json!({ "position_name": "Nhân viên" });
        assert_eq!(HrmService::next_raise(&p, &low, c)["date"], "2026-01-31");
        // kẹp cuối tháng + kéo dài do kỷ luật
        let p2 = json!({ "step_date": "2024-02-29", "raise_delay_months": 6, "grade_group": "low" });
        assert_eq!(HrmService::next_raise(&p2, &u, c)["date"], "2026-08-29");
        assert!(HrmService::next_raise(&json!({ "grade_group": "none" }), &u, c)["date"].is_null());
        assert_eq!(add_months("2024-01-31", 1).as_deref(), Some("2024-02-29"));
    }

    #[test]
    fn kiem_du_lieu() {
        let rules = rules_for(&["salary_step", "staff_type", "step_date", "salary_coef"]);
        assert!(validate(&json!({ "salary_step": 31 }), &rules, true).is_err());
        assert!(validate(&json!({ "staff_type": "xyz" }), &rules, true).is_err());
        assert!(validate(&json!({ "step_date": "2026-13-40" }), &rules, true).is_err());
        let ok = validate(&json!({ "salary_step": "3", "salary_coef": 3, "step_date": "2026-06-01T00:00" }), &rules, true).unwrap();
        assert_eq!(ok.len(), 3);
        assert!(same(&json!(3), &json!(3.0)));
        assert_eq!(norm_no("0790 0000.0001"), "079000000001");
    }
}
