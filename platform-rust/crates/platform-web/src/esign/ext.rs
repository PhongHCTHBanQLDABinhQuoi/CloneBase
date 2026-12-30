//! Phần bổ sung WAVE 8.3 của esign: danh mục/cấu hình, vị trí ký, SLA giờ làm việc + nhắc/quá hạn,
//! mẫu hiển thị chữ ký, ký hàng loạt, báo cáo ký, biên bản ký (khớp `server/modules/esign/`).

use super::*;
use axum::extract::State;
use time::{Date, Month};
use platform_core::cau_hinh::{CO_QUAN_CHU_QUAN_MAC_DINH, TEN_CO_QUAN_MAC_DINH};

pub(super) const DEFAULT_WORK: &str = "07:30-11:30,13:00-17:00";
const SLA_DEFAULT_HOURS: f64 = 24.0;
const DEFAULT_FONT: &str = "C:\\Windows\\Fonts\\times.ttf";

pub(super) const SOURCE_GROUP: [(&str, &str); 4] = [("esign", "Ký điện tử"), ("request", "Đề xuất"), ("workflow", "Quy trình"), ("docs", "Văn bản")];
const DATE_FORMATS: [(&str, &str); 5] = [
    ("HH:mm dd/MM/yyyy", "Giờ:phút ngày/tháng/năm (09:30 08/12/2026)"),
    ("dd/MM/yyyy HH:mm", "Ngày/tháng/năm giờ:phút (08/12/2026 09:30)"),
    ("HH:mm:ss dd/MM/yyyy", "Có giây (09:30:15 08/12/2026)"),
    ("dd/MM/yyyy", "Chỉ ngày (08/12/2026)"),
    ("long", "Đầy đủ (lúc 09:30 ngày 08 tháng 12 năm 2026)"),
];
const AP_BOOLS: [&str; 6] = ["show_image", "show_label", "show_name", "show_title", "show_time", "allow_personal"];
const AP_PERSONAL: [&str; 7] = ["show_image", "show_label", "show_name", "show_title", "show_time", "date_format", "color"];

pub(super) fn group_types(group: &str) -> Option<&'static [&'static str]> {
    match group {
        "request" => Some(&["request"]),
        "workflow" => Some(&["workflow_job"]),
        "docs" => Some(&["doc_outgoing", "doc_incoming", "doc_outgoing_signed"]),
        _ => None,
    }
}
pub(super) fn group_of(t: &str) -> &'static str {
    ["request", "workflow", "docs"].into_iter().find(|g| group_types(g).is_some_and(|x| x.contains(&t))).unwrap_or("esign")
}

// ── Định dạng thời gian ──────────────────────────────────────────────────────────────────────
pub(super) fn fmt_stamp(t: &str) -> String {
    if t.len() < 16 { return String::new(); }
    format!("{} {}/{}/{}", &t[11..16], &t[8..10], &t[5..7], &t[..4])
}
pub(super) fn fmt_full(t: &str) -> String {
    if t.len() < 19 { return String::new(); }
    format!("{} {}/{}/{}", &t[11..19], &t[8..10], &t[5..7], &t[..4])
}
/// Hạn ký: chỉ có ngày → 17:00 cùng ngày.
pub(super) fn norm_due(v: &str) -> Result<Option<String>, Response> {
    let s = v.trim().replacen('T', " ", 1);
    if s.is_empty() { return Ok(None); }
    let shape: String = s.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
    match shape.as_str() {
        "0000-00-00" => Ok(Some(format!("{s} 17:00:00"))),
        "0000-00-00 00:00" => Ok(Some(format!("{s}:00"))),
        "0000-00-00 00:00:00" => Ok(Some(s)),
        _ => Err(fail(StatusCode::BAD_REQUEST, "Hạn ký không hợp lệ")),
    }
}

// ── Cấu hình (bảng settings, giá trị JSON) ───────────────────────────────────────────────────
pub(super) async fn setting(svc: &EsignService, key: &str) -> Option<Value> {
    let r = q1(&svc.db, "SELECT value FROM settings WHERE key = ?", &[P::S(key.into())]).await.ok().flatten()?;
    let raw = opt_s(&r, "value")?;
    Some(serde_json::from_str(&raw).unwrap_or(Value::String(raw)))
}
pub(super) async fn setting_str(svc: &EsignService, key: &str, def: &str) -> String {
    match setting(svc, key).await {
        Some(Value::String(s)) => s,
        Some(Value::Null) | None => def.into(),
        Some(v) => v.to_string(),
    }
}
fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
}
/// Số nguyên ghi không phần thập phân (khớp JSON của JS).
pub(super) fn jnum(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9e15 { json!(f as i64) } else { json!(f) }
}
pub(super) async fn sla_hours_default(svc: &EsignService) -> f64 {
    setting(svc, "esign.sla_hours").await.as_ref().and_then(num).filter(|v| *v > 0.0).unwrap_or(SLA_DEFAULT_HOURS)
}
pub(super) async fn sla_hours_of(svc: &EsignService, d: &Value) -> f64 {
    match d.get("sla_hours").and_then(Value::as_f64).filter(|h| *h > 0.0) {
        Some(h) => h,
        None => sla_hours_default(svc).await,
    }
}

// ── SLA theo giờ làm việc ────────────────────────────────────────────────────────────────────
pub(super) fn parse_work(spec: &str) -> Vec<(i64, i64)> {
    let hm = |s: &str| -> Option<i64> {
        let (h, m) = s.trim().split_once(':')?;
        if h.is_empty() || h.len() > 2 || m.len() != 2 { return None; }
        Some(h.parse::<i64>().ok()? * 60 + m.parse::<i64>().ok()?)
    };
    let mut out: Vec<(i64, i64)> = spec.split(',').filter_map(|p| {
        let (a, b) = p.split_once('-')?;
        let (a, b) = (hm(a)?, hm(b)?);
        (a < b && b <= 24 * 60).then_some((a, b))
    }).collect();
    out.sort_unstable();
    if out.is_empty() { vec![(450, 690), (780, 1020)] } else { out }
}
pub(super) struct Sla {
    ranges: Vec<(i64, i64)>,
    off: std::collections::HashSet<String>,
    makeup: std::collections::HashSet<String>,
    saturday: bool,
}
fn split_dt(s: &str) -> Option<(Date, f64)> {
    let y: i32 = s.get(0..4)?.parse().ok()?;
    let m: u8 = s.get(5..7)?.parse().ok()?;
    let d: u8 = s.get(8..10)?.parse().ok()?;
    let date = Date::from_calendar_date(y, Month::try_from(m).ok()?, d).ok()?;
    let p = |r: std::ops::Range<usize>| s.get(r).and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.0);
    Some((date, p(11..13) * 60.0 + p(14..16) + p(17..19) / 60.0))
}
fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
impl Sla {
    pub(super) async fn load(svc: &EsignService) -> Sla {
        let ranges = parse_work(&setting_str(svc, "esign.work_hours", DEFAULT_WORK).await);
        let saturday = matches!(setting(svc, "work.saturday").await, Some(Value::Bool(true)));
        let (mut off, mut makeup) = (std::collections::HashSet::new(), std::collections::HashSet::new());
        // DB cũ chưa có bảng holidays → coi như không có ngày lễ.
        for r in qa(&svc.db, "SELECT date, part, kind FROM holidays", &[]).await.unwrap_or_default() {
            if s_of(&r, "kind") == "makeup" {
                makeup.insert(s_of(&r, "date"));
            } else if !["morning", "afternoon"].contains(&s_of(&r, "part").as_str()) {
                off.insert(s_of(&r, "date"));
            }
        }
        Sla { ranges, off, makeup, saturday }
    }
    fn is_work(&self, d: Date) -> bool {
        let k = ymd(d);
        if self.makeup.contains(&k) { return true; }
        match d.weekday() {
            time::Weekday::Sunday => false,
            time::Weekday::Saturday if !self.saturday => false,
            _ => !self.off.contains(&k),
        }
    }
    /// Cộng số phút làm việc vào thời điểm bắt đầu.
    pub(super) fn add_minutes(&self, start: &str, minutes: f64) -> Option<String> {
        let (mut day, mut m) = split_dt(start)?;
        let mut left = minutes.round().max(0.0);
        for _ in 0..800 {
            if self.is_work(day) {
                for (a, b) in &self.ranges {
                    if m >= *b as f64 { continue; }
                    let from = m.max(*a as f64);
                    let avail = *b as f64 - from;
                    if left <= avail {
                        let secs = ((from + left) * 60.0) as i64;
                        let day = if secs >= 86400 { day.next_day()? } else { day };
                        let secs = secs % 86400;
                        return Some(format!("{} {:02}:{:02}:{:02}", ymd(day), secs / 3600, secs / 60 % 60, secs % 60));
                    }
                    left -= avail;
                }
            }
            day = day.next_day()?;
            m = 0.0;
        }
        None
    }
    /// Số phút làm việc giữa hai thời điểm (a ≤ b).
    pub(super) fn between(&self, a: &str, b: &str) -> i64 {
        let (Some((mut day, mut m0)), Some((end, me))) = (split_dt(a), split_dt(b)) else { return 0 };
        if a >= b { return 0; }
        let mut total = 0.0;
        for _ in 0..4000 {
            if day > end { break; }
            if self.is_work(day) {
                let m1 = if day == end { me } else { 1440.0 };
                for (a2, b2) in &self.ranges {
                    total += ((*b2 as f64).min(m1) - (*a2 as f64).max(m0)).max(0.0);
                }
            }
            let Some(n) = day.next_day() else { break };
            day = n;
            m0 = 0.0;
        }
        total.round() as i64
    }
}

// ── Mẫu hiển thị chữ ký ──────────────────────────────────────────────────────────────────────
fn ap_default() -> Value {
    json!({"show_image": true, "show_label": true, "show_name": true, "show_title": true, "show_time": true,
        "date_format": "HH:mm dd/MM/yyyy", "color": "blue", "allow_personal": true})
}
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
fn norm_appearance(v: Option<&Value>, base: Value) -> Value {
    let mut o = base;
    if let Some(v) = v.and_then(Value::as_object) {
        for k in AP_BOOLS {
            if let Some(x) = v.get(k) { o[k] = json!(truthy(x)); }
        }
        if let Some(f) = v.get("date_format").and_then(Value::as_str).filter(|f| DATE_FORMATS.iter().any(|(c, _)| c == f)) {
            o["date_format"] = json!(f);
        }
        if let Some(c) = v.get("color").and_then(Value::as_str).filter(|c| ["blue", "black"].contains(c)) {
            o["color"] = json!(c);
        }
    }
    o
}
async fn global_appearance(svc: &EsignService) -> Value {
    norm_appearance(setting(svc, "esign.appearance").await.as_ref(), ap_default())
}
async fn personal_appearance(svc: &EsignService, uid: i64) -> Value {
    q1(&svc.db, "SELECT appearance FROM esign_user_prefs WHERE user_id = ?", &[P::I(uid)]).await.ok().flatten()
        .and_then(|r| opt_s(&r, "appearance"))
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(Value::is_object)
        .unwrap_or(Value::Null)
}
pub(super) async fn effective_appearance(svc: &EsignService, uid: i64) -> Value {
    let g = global_appearance(svc).await;
    if g["allow_personal"] != json!(true) { return g; }
    let mine = personal_appearance(svc, uid).await;
    let pick: serde_json::Map<String, Value> = AP_PERSONAL.iter().filter_map(|k| mine.get(*k).map(|v| (k.to_string(), v.clone()))).collect();
    norm_appearance(Some(&Value::Object(pick)), g)
}
fn fmt_by(t: &str, fmt: &str) -> String {
    if t.len() < 19 { return String::new(); }
    let (y, mo, d, h, mi, s) = (&t[..4], &t[5..7], &t[8..10], &t[11..13], &t[14..16], &t[17..19]);
    match fmt {
        "dd/MM/yyyy HH:mm" => format!("{d}/{mo}/{y} {h}:{mi}"),
        "HH:mm:ss dd/MM/yyyy" => format!("{h}:{mi}:{s} {d}/{mo}/{y}"),
        "dd/MM/yyyy" => format!("{d}/{mo}/{y}"),
        "long" => format!("lúc {h}:{mi} ngày {d} tháng {mo} năm {y}"),
        _ => format!("{h}:{mi} {d}/{mo}/{y}"),
    }
}
pub(super) fn sign_text(ap: &Value, role: &str, name: &str, title: &str, t: &str) -> String {
    let on = |k: &str| ap[k] == json!(true);
    let verb = if role == "initial" { "Đã ký nháy" } else { "Đã ký" };
    let parts: Vec<String> = [
        on("show_name").then(|| name.to_string()),
        (on("show_title") && !title.is_empty()).then(|| title.to_string()),
        on("show_time").then(|| fmt_by(t, ap["date_format"].as_str().unwrap_or(""))),
    ].into_iter().flatten().filter(|s| !s.is_empty()).collect();
    if parts.is_empty() { return if on("show_label") { verb.into() } else { String::new() }; }
    format!("{}{}", if on("show_label") { format!("{verb}: ") } else { String::new() }, parts.join(" – "))
}
/// (họ tên, chức danh hoặc tên chức vụ) của người dùng.
pub(super) async fn name_title(svc: &EsignService, uid: i64) -> (String, String) {
    let r = q1(&svc.db, "SELECT u.full_name, u.title, p.name AS position_name FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?", &[P::I(uid)]).await.ok().flatten().unwrap_or_default();
    (s_of(&r, "full_name"), opt_s(&r, "title").unwrap_or_else(|| s_of(&r, "position_name")))
}
async fn sample(svc: &EsignService, uid: i64, ap: &Value, role: &str) -> String {
    let (n, t) = name_title(svc, uid).await;
    sign_text(ap, role, &n, &t, &now_str())
}
pub(super) async fn appearance_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    let eff = effective_appearance(&svc, u.id).await;
    ok(json!({"global": global_appearance(&svc).await, "mine": personal_appearance(&svc, u.id).await, "effective": eff,
        "formats": kv(&DATE_FORMATS), "sample": sample(&svc, u.id, &eff, "sign").await, "sample_initial": sample(&svc, u.id, &eff, "initial").await}))
}
pub(super) async fn appearance_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let g = global_appearance(&svc).await;
    if g["allow_personal"] != json!(true) {
        return Err(fail(StatusCode::FORBIDDEN, "Quản trị hệ thống đang dùng một mẫu hiển thị chung, không cho đổi mẫu cá nhân"));
    }
    let v = norm_appearance(Some(&b), g);
    if v["show_image"] != json!(true) && v["show_name"] != json!(true) {
        return Err(fail(StatusCode::BAD_REQUEST, "Cần hiển thị ít nhất ảnh chữ ký hoặc họ tên"));
    }
    let mine: serde_json::Map<String, Value> = AP_PERSONAL.iter().map(|k| (k.to_string(), v[*k].clone())).collect();
    qx(&svc.db, "INSERT INTO esign_user_prefs (user_id, appearance, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET appearance = excluded.appearance, updated_at = excluded.updated_at",
        &[P::I(u.id), P::S(Value::Object(mine).to_string()), P::S(now_str())]).await.map_err(server_err)?;
    svc.audit(u.id, "esign.appearance", None, "Cập nhật mẫu hiển thị chữ ký cá nhân").await;
    let eff = effective_appearance(&svc, u.id).await;
    ok(json!({"ok": true, "sample": sample(&svc, u.id, &eff, "sign").await, "effective": eff}))
}
pub(super) async fn appearance_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    qx(&svc.db, "DELETE FROM esign_user_prefs WHERE user_id = ?", &[P::I(u.id)]).await.map_err(server_err)?;
    svc.audit(u.id, "esign.appearance", None, "Dùng lại mẫu hiển thị chữ ký chung").await;
    ok(json!({"ok": true}))
}

// ── Danh mục, cấu hình ───────────────────────────────────────────────────────────────────────
fn provider_list() -> Value {
    json!([
        {"code": "internal", "name": "Chữ ký điện tử nội bộ", "configured": true, "note": null, "builtin": true},
        {"code": "ca", "name": "Chữ ký số qua nhà cung cấp (CA)", "configured": false, "note": "Chưa cấu hình — cần hợp đồng và tích hợp với tổ chức cung cấp dịch vụ chứng thực chữ ký số", "builtin": false},
    ])
}
pub(super) async fn providers(AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    ok(provider_list())
}
/// Người được làm bước "Cấp số, ngày ban hành": quyền cấp số khai báo tường minh (không tính `*`).
pub(super) async fn number_users(svc: &EsignService) -> Vec<i64> {
    let mut out: Vec<i64> = vec![];
    for perm in ["docs.outgoing.issue", "docs.internal.issue"] {
        let rows = qa(&svc.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
            WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'", &[P::S(perm.into())]).await.unwrap_or_default();
        // Vai trò thừa hưởng qua nhóm (bảng có thể chưa tồn tại).
        let via = qa(&svc.db, "SELECT DISTINCT m.user_id AS id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
            JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id WHERE EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.perm_code = ?)", &[P::S(perm.into())]).await.unwrap_or_default();
        for r in rows.iter().chain(via.iter()) {
            let id = i_of(r, "id");
            if !out.contains(&id) { out.push(id); }
        }
    }
    out
}
/// (cơ quan chủ quản, tên cơ quan) ghi trên biên bản và trang xác nhận ký.
/// Đặt chuỗi rỗng thì giữ rỗng (cơ quan không có chủ quản).
pub(super) async fn org_names(svc: &EsignService) -> (String, String) {
    (setting_str(svc, "org.parent", CO_QUAN_CHU_QUAN_MAC_DINH).await, setting_str(svc, "org.name", TEN_CO_QUAN_MAC_DINH).await)
}
pub(super) async fn disclaimer(svc: &EsignService) -> String {
    let org = org_names(svc).await.1;
    format!("Đây là chữ ký điện tử NỘI BỘ của {org}, được xác thực bằng mật khẩu đăng nhập hệ thống, ảnh chữ ký, dấu thời gian của máy chủ và mã băm SHA-256; chỉ có giá trị ghi nhận ý kiến, phê duyệt trong nội bộ cơ quan. Chữ ký điện tử nội bộ KHÔNG thay thế chữ ký số sử dụng chứng thư số do tổ chức cung cấp dịch vụ chứng thực chữ ký số (CA) cấp (như MISA eSign) đối với văn bản phát hành ra bên ngoài cơ quan.")
}
async fn font_info(svc: &EsignService) -> Value {
    let p = setting_str(svc, "esign.font_path", "").await.trim().to_string();
    let p = if p.is_empty() { DEFAULT_FONT.to_string() } else { p };
    if std::path::Path::new(&p).is_file() {
        json!({"ok": true, "path": p, "warning": null})
    } else {
        json!({"ok": false, "path": p, "warning": format!("Không tìm thấy phông tiếng Việt tại \"{p}\" — chữ trên PDF sẽ in KHÔNG DẤU. Quản trị hệ thống cần cấu hình đường dẫn phông (esign.font_path).")})
    }
}
/// `^\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*(,…)*$` của Node.
fn work_hours_ok(spec: &str) -> bool {
    let digits = |s: &str, lo: usize| (lo..=2).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    let hm = |s: &str| s.trim().split_once(':').is_some_and(|(h, m)| digits(h, 1) && digits(m, 2));
    spec.split(',').all(|p| p.split_once('-').is_some_and(|(a, b)| hm(a) && hm(b)))
}

const SETTING_KEYS: [&str; 7] = ["font_path", "base_url", "sla_hours", "sla_remind_hours", "work_hours", "place_name", "appearance"];

/// Kiểm và chuẩn hoá toàn bộ thân yêu cầu, khớp `r.put('/settings')` của Node: trả (khoá, giá trị) cần ghi.
fn normalize_settings(body: &serde_json::Map<String, Value>) -> Result<Vec<(&'static str, Value)>, &'static str> {
    // `String(x || '').trim()` của JavaScript.
    let text = |v: &Value| match v {
        _ if !crate::account::js_truthy(v) => String::new(),
        Value::String(s) => s.trim().to_string(),
        other => other.to_string(),
    };
    let mut out = Vec::new();
    for key in SETTING_KEYS {
        let Some(v) = body.get(key) else { continue };
        let blank = v.is_null() || v.as_str() == Some("");
        let hours = |lo: f64, hi: f64, msg: &'static str| num(v).filter(|h| *h >= lo && *h <= hi).map(jnum).ok_or(msg);
        let value = match key {
            "font_path" => json!(text(v).chars().take(300).collect::<String>()),
            "place_name" => json!(text(v).chars().take(60).collect::<String>()),
            "base_url" => {
                let url = text(v).trim_end_matches('/').to_string();
                let low = url.to_ascii_lowercase();
                let valid = low.strip_prefix("http://").or_else(|| low.strip_prefix("https://"))
                    .is_some_and(|r| !r.is_empty() && !r.chars().any(char::is_whitespace));
                if !url.is_empty() && !valid {
                    return Err("Địa chỉ hệ thống phải bắt đầu bằng http:// hoặc https://");
                }
                json!(url)
            }
            "sla_hours" | "sla_remind_hours" if blank => continue,
            "sla_hours" => hours(1.0, 720.0, "Thời hạn ký mỗi lượt phải từ 1 đến 720 giờ làm việc")?,
            "sla_remind_hours" => hours(0.0, 72.0, "Số giờ nhắc trước hạn phải từ 0 đến 72")?,
            "work_hours" => {
                let w = Some(text(v)).filter(|w| !w.is_empty()).unwrap_or_else(|| DEFAULT_WORK.into());
                if !work_hours_ok(&w) {
                    return Err("Giờ làm việc dạng 07:30-11:30,13:00-17:00");
                }
                let hhmm = |m: i64| format!("{:02}:{:02}", m / 60, m % 60);
                json!(parse_work(&w).iter().map(|(a, b)| format!("{}-{}", hhmm(*a), hhmm(*b))).collect::<Vec<_>>().join(","))
            }
            _ => norm_appearance(Some(v), ap_default()),
        };
        out.push((key, value));
    }
    Ok(out)
}

/// Ghi cấu hình Ký điện tử: cần cả `esign.use` và `admin.settings.manage`.
/// CHẶT HƠN Node, không phải "như Node": Node chỉ đòi `admin.settings.manage` trên đường này
/// (`esign/index.js:261`). Giữ chặt hơn vì lệch về phía từ chối, hợp lệnh kiểm quyền 2 lớp —
/// nhưng ai có `admin.settings.manage` mà thiếu `esign.use` thì đặt được bên Node, không đặt được ở đây. Kiểm hết rồi mới ghi, trong một
/// giao dịch (Node ghi từng khoá nên lỗi giữa chừng để lại cấu hình dở dang). Ghi xong báo Node bỏ đệm.
pub(super) async fn settings_put(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_use(&u)?;
    need_settings(&u)?;
    let body = crate::admin::settings_body(&b, &SETTING_KEYS, &["appearance"])?;
    let values = normalize_settings(body).map_err(|m| fail(StatusCode::BAD_REQUEST, m))?;
    let keys: Vec<String> = values.iter().map(|(k, _)| format!("esign.{k}")).collect();
    let items: Vec<(&str, Value)> = keys.iter().map(String::as_str).zip(values.iter().map(|(_, v)| v.clone())).collect();
    crate::admin::save_settings(&st.pg, &st.events, u.id, &items).await?;
    let logged = Value::Object(values.into_iter().map(|(k, v)| (k.to_string(), v)).collect());
    crate::admin::audit(&st.pg, u.id, "esign.settings", "setting", None, "Cập nhật cấu hình Ký điện tử", Some(&logged)).await;
    ok(json!({ "ok": true, "font": font_info(&svc).await }))
}

pub(super) async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    let admin = u.can(PERM_SETTINGS);
    let nums = number_users(&svc).await;
    let settings = if admin {
        json!({"font_path": setting_str(&svc, "esign.font_path", "").await, "base_url": setting_str(&svc, "esign.base_url", "").await,
            "sla_hours": jnum(sla_hours_default(&svc).await), "work_hours": setting_str(&svc, "esign.work_hours", DEFAULT_WORK).await,
            "sla_remind_hours": jnum(setting(&svc, "esign.sla_remind_hours").await.as_ref().and_then(num).unwrap_or(4.0)),
            "place_name": setting_str(&svc, "esign.place_name", "").await, "appearance": global_appearance(&svc).await})
    } else {
        Value::Null
    };
    let max_mb: i64 = std::env::var("UPLOAD_MAX_MB").ok().and_then(|v| v.parse().ok()).unwrap_or(50);
    ok(json!({
        "statuses": kv(&STATUS), "roles": kv(&ROLE), "signerStatuses": kv(&SIGNER_STATUS), "sources": kv(&SOURCE_GROUP), "sourceTypes": kv(&SOURCE_TYPES_ALL),
        "disclaimer": disclaimer(&svc).await, "font": font_info(&svc).await,
        "perms": {"viewAll": u.can(PERM_VIEW_ALL), "settings": admin, "number": nums.contains(&u.id), "report": u.can(PERM_VIEW_ALL) || admin},
        "settings": settings, "slaHours": jnum(sla_hours_default(&svc).await), "providers": provider_list(), "dateFormats": kv(&DATE_FORMATS),
        "appearance": effective_appearance(&svc, u.id).await, "hasDocs": true, "numberUsers": nums, "uploadMaxMb": max_mb,
    }))
}

// ── Vị trí chữ ký ────────────────────────────────────────────────────────────────────────────
pub(super) fn norm_placements(v: Option<&Value>, page_count: i64, who: &str) -> Result<Vec<Value>, Response> {
    let bad = |m: String| fail(StatusCode::BAD_REQUEST, &m);
    let Some(v) = v.filter(|v| !v.is_null()) else { return Ok(vec![]) };
    let arr = v.as_array().ok_or_else(|| bad(format!("Vị trí chữ ký của {who} không hợp lệ")))?;
    if arr.len() > 50 { return Err(bad(format!("Tối đa 50 vị trí chữ ký cho mỗi người ({who})"))); }
    let r4 = |v: f64| jnum((v * 10000.0).round() / 10000.0);
    arr.iter().map(|p| {
        let page = p.get("page").and_then(num).map(|f| f as i64).unwrap_or(0);
        if page < 1 || page > page_count { return Err(bad(format!("Vị trí chữ ký của {who} nằm ngoài số trang tài liệu ({page_count} trang)"))); }
        let g = |k: &str| p.get(k).and_then(num).filter(|f| f.is_finite()).unwrap_or(-1.0);
        let (x, y, w, h) = (g("x"), g("y"), g("w"), g("h"));
        if x < 0.0 || y < 0.0 || w < 0.02 || h < 0.015 || w > 1.0 || h > 1.0 || x + w > 1.001 || y + h > 1.001 {
            return Err(bad(format!("Vị trí chữ ký của {who} không hợp lệ")));
        }
        Ok(json!({"page": page, "x": r4(x), "y": r4(y), "w": r4(w), "h": r4(h)}))
    }).collect()
}
/// Ô Số (trái) và ô Địa danh, ngày tháng (phải) ở đầu trang 1 — theo thể thức NĐ 30, khớp Node.
pub(super) fn number_placements() -> Vec<Value> {
    vec![json!({"page": 1, "x": 0.07, "y": 0.118, "w": 0.34, "h": 0.026}), json!({"page": 1, "x": 0.47, "y": 0.118, "w": 0.47, "h": 0.026})]
}
/// Vị trí tự động: cuối trang cuối, xếp 2 cột từ dưới lên.
pub(super) fn auto_placement(page_count: i64, role: &str, k: usize) -> Value {
    let (w, h) = if role == "initial" { (0.16, 0.06) } else { (0.3, 0.09) };
    let y = ((0.82 - (k / 2) as f64 * 0.11).max(0.04) * 10000.0).round() / 10000.0;
    json!({"page": page_count, "x": if k % 2 == 1 { 0.6 } else { 0.08 }, "y": y, "w": w, "h": h})
}

// ── Nhắc / SLA ───────────────────────────────────────────────────────────────────────────────
/// Nhắc trước hạn lượt + báo quá hạn (khớp `slaCheck`). Trả (số nhắc, số quá hạn).
pub(super) async fn sla_check(svc: &EsignService) -> DbR<(i64, i64)> {
    let _g = svc.write_lock.clone().lock_owned().await;
    let n = now_str();
    let before = (setting(svc, "esign.sla_remind_hours").await.as_ref().and_then(num).unwrap_or(4.0).max(0.0) * 60.0) as i64;
    let sla = Sla::load(svc).await;
    let rows = qa(&svc.db, "SELECT s.id, s.doc_id, s.user_id, s.sla_due_at, s.sla_overdue_at, s.sla_reminded_at FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id \
        WHERE s.status = 'pending' AND d.status = 'pending' AND d.deleted_at IS NULL AND s.sla_due_at IS NOT NULL AND s.sla_due_at <> ''", &[]).await?;
    let (mut reminded, mut overdue) = (0, 0);
    for r in &rows {
        let Some(d) = svc.doc(i_of(r, "doc_id")).await? else { continue };
        let (uid, due) = (i_of(r, "user_id"), s_of(r, "sla_due_at"));
        if due <= n {
            if opt_s(r, "sla_overdue_at").is_some() { continue; }
            let hours = sla_hours_of(svc, &d).await;
            svc.notify_doc(&d, &[uid], "esign.sla_overdue", "Quá thời hạn ký", &format!("Thời hạn lượt của bạn: {} ({} giờ làm việc). Đề nghị ký/xác nhận hoặc từ chối.", fmt_stamp(&due), jnum(hours)), None).await;
            let name = svc.name_of(uid).await;
            svc.notify_doc(&d, &[i_of(&d, "created_by")], "esign.sla_overdue", &format!("{name} quá thời hạn ký"), &format!("Thời hạn: {}", fmt_stamp(&due)), None).await;
            qx(&svc.db, "UPDATE esign_signers SET sla_overdue_at = ? WHERE id = ?", &[P::S(n.clone()), P::I(i_of(r, "id"))]).await?;
            svc.hist(i_of(r, "doc_id"), None, "sla_overdue", &format!("{name} quá thời hạn ký ({})", fmt_stamp(&due)), None).await?;
            overdue += 1;
        } else if opt_s(r, "sla_reminded_at").is_none() && before > 0 && sla.between(&n, &due) <= before {
            svc.notify_doc(&d, &[uid], "esign.sla_remind", "Sắp hết thời hạn ký", &format!("Hạn lượt của bạn: {}", fmt_stamp(&due)), None).await;
            qx(&svc.db, "UPDATE esign_signers SET sla_reminded_at = ? WHERE id = ?", &[P::S(n.clone()), P::I(i_of(r, "id"))]).await?;
            reminded += 1;
        }
    }
    Ok((reminded, overdue))
}
/// Nhắc hạn hồ sơ: sắp đến hạn (24 giờ) và quá hạn (08:00 ngày làm việc), mỗi hồ sơ một lần.
pub(super) async fn due_check(svc: &EsignService) -> DbR<()> {
    let _g = svc.write_lock.clone().lock_owned().await;
    let n = now_str();
    let limit = crate::meetings::fmt_dt(crate::meetings::local_now() + time::Duration::hours(24));
    let sla = Sla::load(svc).await;
    let morning = n.get(11..13).and_then(|h| h.parse::<u8>().ok()).is_some_and(|h| h >= 8)
        && split_dt(&n).is_some_and(|(d, _)| sla.is_work(d));
    let soon = qa(&svc.db, "SELECT * FROM esign_docs WHERE deleted_at IS NULL AND status = 'pending' AND due_date <> '' AND due_date > ? AND due_date <= ? AND reminded_at IS NULL", &[P::S(n.clone()), P::S(limit)]).await?;
    let late = if morning {
        // Một lần mỗi ngày: chỉ lấy hồ sơ chưa báo quá hạn hôm nay.
        qa(&svc.db, "SELECT * FROM esign_docs WHERE deleted_at IS NULL AND status = 'pending' AND due_date <> '' AND due_date < ? AND (overdue_notified_at IS NULL OR substr(overdue_notified_at, 1, 10) < ?)", &[P::S(n.clone()), P::S(n[..10].into())]).await?
    } else {
        vec![]
    };
    for (rows, overdue) in [(soon, false), (late, true)] {
        for d in rows {
            let id = i_of(&d, "id");
            let mut ids: Vec<i64> = qa(&svc.db, "SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'", &[P::I(id)]).await?.iter().map(|r| i_of(r, "user_id")).collect();
            let due = fmt_stamp(&s_of(&d, "due_date"));
            if overdue {
                ids.push(i_of(&d, "created_by"));
                svc.notify_doc(&d, &ids, "esign.overdue", "Quá hạn ký", &format!("Hạn ký {due} — đề nghị khẩn trương ký/xác nhận hoặc từ chối"), None).await;
                qx(&svc.db, "UPDATE esign_docs SET overdue_notified_at = ? WHERE id = ?", &[P::S(n.clone()), P::I(id)]).await?;
            } else {
                svc.notify_doc(&d, &ids, "esign.due_soon", "Sắp đến hạn ký", &format!("Hạn ký: {due} — mã hồ sơ {}", s_of(&d, "code")), None).await;
                qx(&svc.db, "UPDATE esign_docs SET reminded_at = ? WHERE id = ?", &[P::S(n.clone()), P::I(id)]).await?;
            }
        }
    }
    Ok(())
}
/// Lịch 30 phút/lần (tắt bằng `DISABLE_JOBS=true`, như Node).
pub(super) fn spawn_jobs(svc: EsignService) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true") { return; }
    let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
    rt.spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
        tick.tick().await; // bỏ nhịp đầu: không chạy ngay lúc khởi động
        loop {
            tick.tick().await;
            if let Err(e) = sla_check(&svc).await { tracing::error!("esign.sla: {e}"); }
            if let Err(e) = due_check(&svc).await { tracing::error!("esign.due: {e}"); }
        }
    });
}
pub(super) async fn sla_run(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    need_use(&u)?;
    need_settings(&u)?;
    guard_csrf(&h)?;
    let (reminded, overdue) = sla_check(&svc).await.map_err(server_err)?;
    svc.audit(u.id, "esign.sla_run", None, &format!("Chạy kiểm tra thời hạn ký: nhắc {reminded}, quá hạn {overdue}")).await;
    ok(json!({"reminded": reminded, "overdue": overdue}))
}

// ── Ký hàng loạt ─────────────────────────────────────────────────────────────────────────────
async fn error_text(r: Response) -> String {
    let b = axum::body::to_bytes(r.into_body(), 64 * 1024).await.unwrap_or_default();
    serde_json::from_slice::<Value>(&b).ok().map(|v| s_of(&v, "error")).unwrap_or_default()
}
pub(super) async fn batch_sign(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let mut list: Vec<i64> = vec![];
    for v in b.get("ids").and_then(Value::as_array).into_iter().flatten() {
        if let Some(n) = num(v).filter(|n| n.fract() == 0.0 && *n > 0.0) {
            if !list.contains(&(n as i64)) { list.push(n as i64); }
        }
    }
    if list.is_empty() { return Err(fail(StatusCode::BAD_REQUEST, "Chọn ít nhất một hồ sơ để ký")); }
    if list.len() > 30 { return Err(fail(StatusCode::BAD_REQUEST, "Ký hàng loạt tối đa 30 hồ sơ mỗi lần")); }
    check_password(&svc, &u, b.get("password").and_then(Value::as_str)).await?;
    let body = json!({"signature_id": b.get("signature_id"), "note": b.get("note")});
    let ip = client(&h);
    let mut results = vec![];
    for id in &list {
        let d = svc.doc(*id).await.map_err(server_err)?;
        let visible = match &d { Some(d) => svc.can_view(&u, d).await, None => false };
        let Some(d) = d.filter(|_| visible) else { results.push(json!({"id": id, "ok": false, "error": "Không tìm thấy hồ sơ ký"})); continue };
        match sign_inner(&svc, &core, &u, *id, &body, true, &ip).await {
            Ok(r) => results.push(json!({"id": id, "code": d["code"], "title": d["title"], "ok": true, "status": r["status"], "version": r["version"], "warning": r["warning"]})),
            Err(e) => results.push(json!({"id": id, "code": d["code"], "title": d["title"], "ok": false, "error": error_text(e).await})),
        }
    }
    let signed = results.iter().filter(|r| r["ok"] == json!(true)).count();
    svc.audit(u.id, "esign.batch_sign", None, &format!("Ký hàng loạt {signed}/{} hồ sơ", list.len())).await;
    ok(json!({"ok": true, "total": list.len(), "signed": signed, "results": results}))
}

// ── Báo cáo ──────────────────────────────────────────────────────────────────────────────────
#[derive(Default)]
struct Person {
    name: String,
    dept: String,
    signed: i64,
    initial: i64,
    approved: i64,
    numbered: i64,
    rejected: i64,
    total: i64,
    minutes: i64,
    timed: i64,
    late: i64,
    pending: i64,
    pending_overdue: i64,
}
fn hours1(mins: i64, count: i64) -> Value {
    if count == 0 { Value::Null } else { jnum((mins as f64 / count as f64 / 60.0 * 10.0).round() / 10.0) }
}
fn is_date(s: &str) -> bool {
    s.len() == 10 && s.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() })
}
fn csv_cell(s: &str) -> String {
    // Chống chèn công thức khi mở bằng Excel.
    let numeric = s.trim_start_matches('-').replace(',', ".").parse::<f64>().is_ok();
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && !numeric { format!("'{s}") } else { s.to_string() };
    if s.contains(['"', ',', '\n', '\r', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}
/// `encodeURIComponent` cho tên tệp trong `Content-Disposition` (RFC 5987). BẮT BUỘC: mã hồ sơ ký
/// bắt đầu bằng "KĐT" nên tên tệp LUÔN có ký tự ngoài ASCII; đặt thẳng vào tiêu đề thì axum từ chối
/// ("failed to parse header value", 500) — `index.js` cũng bọc bằng `encodeURIComponent`.
pub(super) fn pct_encode(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}
fn download(bytes: Vec<u8>, ctype: &str, name: &str) -> Response {
    ([(axum::http::header::CONTENT_TYPE, ctype.to_string()), (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", pct_encode(name)))], bytes).into_response()
}
pub(super) async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_use(&u)?;
    if !u.can(PERM_VIEW_ALL) && !u.can(PERM_SETTINGS) {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ lãnh đạo hoặc quản trị được xem báo cáo ký"));
    }
    let y = today_str()[..4].to_string();
    let pick = |k: &str, d: String| q.get(k).filter(|s| !s.is_empty()).map(|s| trunc(s, 10)).unwrap_or(d);
    let (from, to) = (pick("from", format!("{y}-01-01")), pick("to", today_str()));
    if !is_date(&from) || !is_date(&to) || from > to {
        return Err(fail(StatusCode::BAD_REQUEST, "Khoảng thời gian không hợp lệ"));
    }
    let n = now_str();
    let range = [P::S(format!("{from} 00:00:00")), P::S(format!("{to} 23:59:59"))];
    const BASE: &str = "SELECT s.*, u.full_name, dp.name AS dept_name, d.code AS doc_code, d.title AS doc_title FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id AND d.deleted_at IS NULL";
    let acts = qa(&svc.db, &format!("{BASE} JOIN users u ON u.id = s.user_id LEFT JOIN departments dp ON dp.id = u.department_id WHERE s.acted_at BETWEEN ? AND ? AND s.status IN ('signed','approved','rejected')"), &range).await.map_err(server_err)?;
    let pend = qa(&svc.db, &format!("{BASE} AND d.status = 'pending' JOIN users u ON u.id = s.user_id LEFT JOIN departments dp ON dp.id = u.department_id WHERE s.status = 'pending'"), &[]).await.map_err(server_err)?;
    let sla = Sla::load(&svc).await;
    let mut order: Vec<i64> = vec![];
    let mut by: HashMap<i64, Person> = HashMap::new();
    let mut row = |x: &Value, f: &mut dyn FnMut(&mut Person)| {
        let uid = i_of(x, "user_id");
        let p = by.entry(uid).or_insert_with(|| {
            order.push(uid);
            Person { name: s_of(x, "full_name"), dept: s_of(x, "dept_name"), ..Default::default() }
        });
        f(p);
    };
    for x in &acts {
        let mins = match x.get("work_minutes").and_then(Value::as_i64) {
            Some(m) => Some(m),
            None => opt_s(x, "activated_at").map(|a| sla.between(&a, &s_of(x, "acted_at"))),
        };
        let late = opt_s(x, "sla_due_at").is_some_and(|d| s_of(x, "acted_at") > d);
        row(x, &mut |p| {
            p.total += 1;
            match (s_of(x, "status").as_str(), s_of(x, "role").as_str()) {
                ("rejected", _) => p.rejected += 1,
                (_, "approve") => p.approved += 1,
                (_, "number") => p.numbered += 1,
                (_, "initial") => p.initial += 1,
                _ => p.signed += 1,
            }
            if let Some(m) = mins { p.minutes += m; p.timed += 1; }
            if late { p.late += 1; }
        });
    }
    let is_late = |x: &Value| opt_s(x, "sla_due_at").is_some_and(|d| d < n);
    for x in &pend {
        row(x, &mut |p| { p.pending += 1; if is_late(x) { p.pending_overdue += 1; } });
    }
    let (minutes, timed) = by.values().fold((0, 0), |a, p| (a.0 + p.minutes, a.1 + p.timed));
    let mut people: Vec<(i64, Person)> = order.into_iter().filter_map(|id| by.remove(&id).map(|p| (id, p))).collect();
    people.sort_by(|a, b| b.1.total.cmp(&a.1.total).then(b.1.pending.cmp(&a.1.pending)).then_with(|| a.1.name.cmp(&b.1.name)));
    let people: Vec<Value> = people.into_iter().map(|(id, p)| json!({"user_id": id, "name": p.name, "dept": p.dept, "signed": p.signed, "initial": p.initial,
        "approved": p.approved, "numbered": p.numbered, "rejected": p.rejected, "total": p.total, "minutes": p.minutes, "timed": p.timed, "late": p.late,
        "pending": p.pending, "pending_overdue": p.pending_overdue, "avg_hours": hours1(p.minutes, p.timed)})).collect();

    let format = q.get("format").map(String::as_str);
    if matches!(format, Some("csv") | Some("xlsx")) {
        const COLS: [(&str, &str); 12] = [("Họ và tên", "name"), ("Phòng", "dept"), ("Tổng lượt đã xử lý", "total"), ("Ký", "signed"), ("Ký nháy", "initial"), ("Xác nhận", "approved"),
            ("Cấp số", "numbered"), ("Từ chối", "rejected"), ("Thời gian xử lý trung bình (giờ làm việc)", "avg_hours"), ("Lượt xử lý quá hạn", "late"), ("Đang chờ", "pending"), ("Đang chờ, quá hạn", "pending_overdue")];
        let headers: Vec<&str> = COLS.iter().map(|c| c.0).collect();
        let rows: Vec<Vec<String>> = people.iter().map(|r| COLS.iter().map(|c| s_of(r, c.1)).collect()).collect();
        let name = format!("bao-cao-ky-dien-tu-{from}-{to}");
        if format == Some("xlsx") {
            let x = crate::docgen::xlsx_bytes(&name.chars().take(31).collect::<String>(), &headers, &rows).map_err(|e| { tracing::error!("esign: xuất xlsx: {e}"); server_err_io() })?;
            return Ok(download(x, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", &format!("{name}.xlsx")));
        }
        let line = |v: &[String]| v.iter().map(|s| csv_cell(s)).collect::<Vec<_>>().join(",");
        let mut lines = vec![line(&headers.iter().map(|s| s.to_string()).collect::<Vec<_>>())];
        lines.extend(rows.iter().map(|r| line(r)));
        return Ok(download(format!("\u{feff}{}", lines.join("\r\n")).into_bytes(), "text/csv; charset=utf-8", &format!("{name}.csv")));
    }

    let docs = qa(&svc.db, "SELECT status, COUNT(*) AS n FROM esign_docs WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ? GROUP BY status", &range).await.map_err(server_err)?;
    let done = qa(&svc.db, "SELECT created_at, completed_at FROM esign_docs WHERE deleted_at IS NULL AND status = 'completed' AND completed_at BETWEEN ? AND ?", &range).await.map_err(server_err)?;
    let done_mins: i64 = done.iter().map(|x| sla.between(&s_of(x, "created_at"), &s_of(x, "completed_at"))).sum();
    let mut overdue: Vec<Value> = pend.iter().filter(|x| is_late(x)).map(|x| {
        let due = s_of(x, "sla_due_at");
        json!({"doc_id": x["doc_id"], "code": x["doc_code"], "title": x["doc_title"], "user_id": x["user_id"], "name": x["full_name"], "role": x["role"],
            "activated_at": x["activated_at"], "sla_due_at": due, "late_hours": jnum((sla.between(&due, &n) as f64 / 60.0 * 10.0).round() / 10.0)})
    }).collect();
    overdue.sort_by_key(|x| s_of(x, "sla_due_at"));
    // Tiêu đề hồ sơ quá hạn chỉ hiện cho người được xem hồ sơ (người chỉ có quyền cấu hình thì ẩn; hồ sơ có nguồn
    // là văn bản mật thì `esign.view_all` cũng không thấy — `can_view` quyết định).
    for o in &mut overdue {
        let d = svc.doc(i_of(o, "doc_id")).await.map_err(server_err)?;
        if !match &d { Some(d) => svc.can_view(&u, d).await, None => false } { o["title"] = json!(""); }
    }
    let by_status: serde_json::Map<String, Value> = STATUS.iter().map(|(k, _)| (k.to_string(), json!(docs.iter().find(|x| s_of(x, "status") == *k).map_or(0, |x| i_of(x, "n"))))).collect();
    ok(json!({
        "from": from, "to": to, "sla_hours": jnum(sla_hours_default(&svc).await), "work_hours": setting_str(&svc, "esign.work_hours", DEFAULT_WORK).await,
        "docs": by_status, "docs_total": docs.iter().map(|x| i_of(x, "n")).sum::<i64>(), "avg_doc_hours": hours1(done_mins, done.len() as i64), "completed": done.len(),
        "actions": acts.len(), "pending": pend.len(), "pending_overdue": overdue.len(), "avg_action_hours": hours1(minutes, timed), "people": people, "overdue": overdue,
    }))
}

// ── Biên bản ký (JSON; bản PDF còn chờ thư viện PDF) ─────────────────────────────────────────
pub(super) async fn verify_url(svc: &EsignService, h: &HeaderMap, d: &Value) -> String {
    let get = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    verify_url_from(svc, get("host").as_deref(), get("x-forwarded-proto").as_deref(), d).await
}
/// Như `verify_url` nhưng nhận host/proto rời (dùng khi không có `HeaderMap`, ví dụ `complete` sau khi ký).
pub(super) async fn verify_url_from(svc: &EsignService, host: Option<&str>, proto: Option<&str>, d: &Value) -> String {
    let mut base = setting_str(svc, "esign.base_url", "").await.trim().trim_end_matches('/').to_string();
    if base.is_empty() {
        base = match host {
            Some(h) => format!("{}://{h}", proto.unwrap_or("http")),
            None => "http://localhost:8080".into(),
        };
    }
    // verify_token là base64url/hex nên không cần mã hóa URL.
    format!("{base}/#/esign/verify?code={}", s_of(d, "verify_token"))
}
fn result_label(s: &Value) -> String {
    if s_of(s, "role") == "number" && s_of(s, "status") == "signed" { "Đã điền số, ngày ban hành".into() } else { lbl(&SIGNER_STATUS, &s_of(s, "status")) }
}
pub(super) async fn record(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    ok(record_info(&svc, &u, &core, &h, id).await?)
}
/// Dựng dữ liệu biên bản ký (JSON) — dùng cho cả route JSON (`/record`) lẫn PDF (`/record.pdf`).
pub(super) async fn record_info(svc: &EsignService, u: &User, core: &Core, h: &HeaderMap, id: i64) -> Result<Value, Response> {
    let d = load_doc(svc, u, id).await?;
    let p = [P::I(id)];
    let rows = qa(&svc.db, "SELECT s.*, u.full_name, u.title AS user_title FROM esign_signers s JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &p).await.map_err(server_err)?;
    let versions = qa(&svc.db, "SELECT v.*, u.full_name AS user_name, s.role FROM esign_versions v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version", &p).await.map_err(server_err)?;
    let events = qa(&svc.db, "SELECT h.*, u.full_name AS user_name FROM esign_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.doc_id = ? ORDER BY h.id", &p).await.map_err(server_err)?;
    let creator = q1(&svc.db, "SELECT full_name, title FROM users WHERE id = ?", &[P::I(i_of(&d, "created_by"))]).await.map_err(server_err)?.unwrap_or_default();
    let sla = Sla::load(svc).await;
    let n = now_str();
    let source = match opt_s(&d, "source_type") {
        Some(t) => {
            let sid = i_of(&d, "source_id");
            let title = if core.entities.can_view(u, &t, sid).await { source_title(svc, &t, sid).await } else { None };
            format!("{} #{sid}{}", lbl(&SOURCE_TYPES_ALL, &t), title.map(|x| format!(" – {x}")).unwrap_or_default())
        }
        None => "Ký điện tử (tải lên trực tiếp)".into(),
    };
    let mut links = vec![];
    for k in ["replaces_id", "replaced_by_id"] {
        let x = svc.doc(i_of(&d, k)).await.map_err(server_err)?;
        links.push(match x {
            Some(x) if svc.can_view(u, &x).await => Some(format!("{} – {}", s_of(&x, "code"), s_of(&x, "title"))),
            Some(x) => Some(s_of(&x, "code")),
            None => None,
        });
    }
    let dur = |m: i64| if m < 60 { format!("{m} phút làm việc") } else { format!("{} giờ làm việc", jnum((m as f64 / 60.0 * 10.0).round() / 10.0)) };
    let steps: Vec<Value> = rows.iter().map(|s| {
        let (act, acted, due) = (opt_s(s, "activated_at"), opt_s(s, "acted_at"), opt_s(s, "sla_due_at"));
        let mins = s.get("work_minutes").and_then(Value::as_i64).or_else(|| Some(sla.between(act.as_deref()?, acted.as_deref()?)));
        let late = due.as_ref().is_some_and(|due| acted.as_ref().map_or(s_of(s, "status") == "pending" && *due < n, |a| a > due));
        json!({"name": opt_s(s, "signer_name").unwrap_or_else(|| s_of(s, "full_name")), "title": opt_s(s, "signer_title").unwrap_or_else(|| s_of(s, "user_title")),
            "role": lbl(&ROLE, &s_of(s, "role")), "activated": fmt_full(act.as_deref().unwrap_or("")), "acted": fmt_full(acted.as_deref().unwrap_or("")),
            "duration": if acted.is_some() { mins.map(dur).unwrap_or_default() } else { String::new() }, "ip": s["ip"], "result": result_label(s), "note": s["note"],
            "sla_due": fmt_full(due.as_deref().unwrap_or("")), "late": late})
    }).collect();
    let versions: Vec<Value> = versions.iter().map(|v| {
        let (ver, at) = (i_of(v, "version"), fmt_full(&s_of(v, "created_at")));
        let label = match s_of(v, "kind").as_str() {
            "original" => format!("Phiên bản {ver} – bản gốc ({at})"),
            "final" => format!("Phiên bản {ver} – bản cuối có trang xác nhận ({at})"),
            _ => format!("Phiên bản {ver} – sau khi {} {} ({at})", s_of(v, "user_name"), match s_of(v, "role").as_str() { "initial" => "ký nháy", "number" => "điền số, ngày ban hành", _ => "ký" }),
        };
        json!({"label": label, "sha256": v["sha256"]})
    }).collect();
    let events: Vec<Value> = events.iter().map(|x| json!({"time": fmt_full(&s_of(x, "created_at")), "user": s_of(x, "user_name"), "text": x["text"], "ip": x["ip"]})).collect();
    let (name, title) = (s_of(&creator, "full_name"), s_of(&creator, "title"));
    let (org_parent, org_name) = org_names(svc).await;
    Ok(json!({
        "orgParent": org_parent,
        "orgName": org_name,
        "code": d["code"], "title": d["title"], "status": lbl(&STATUS, &s_of(&d, "status")), "status_code": d["status"],
        "creator": if title.is_empty() { name } else { format!("{name} – {title}") },
        "createdAt": fmt_full(&s_of(&d, "created_at")), "completedAt": fmt_full(&s_of(&d, "completed_at")),
        "signOrder": if s_of(&d, "sign_order") == "parallel" { "Song song" } else { "Tuần tự" }, "source": source,
        "replaces": links[0], "replacedBy": links[1], "provider": "Chữ ký điện tử nội bộ",
        "number_text": d["number_text"], "number_date": d["number_date"], "sla_hours": jnum(sla_hours_of(svc, &d).await),
        "verifyUrl": verify_url(svc, h, &d).await, "steps": steps, "versions": versions, "events": events,
        "generatedAt": fmt_full(&n), "generatedBy": svc.name_of(u.id).await, "disclaimer": disclaimer(svc).await,
    }))
}
/// Dựng bản PDF cuối CÓ TRANG XÁC NHẬN + QR (port `complete` của Node): thêm trang xác nhận vào
/// `pdf_bytes` (bản đã ký). Trả về bytes PDF cuối. Gọi trong khóa ghi, bối cảnh hệ thống (không `HeaderMap`).
pub(super) async fn build_certificate(svc: &EsignService, host: Option<&str>, proto: Option<&str>, d: &Value, pdf_bytes: &[u8], completed_at: &str) -> Result<Vec<u8>, Response> {
    let p = [P::I(i_of(d, "id"))];
    let creator = q1(&svc.db, "SELECT u.full_name, u.title, pos.name AS position_name FROM users u LEFT JOIN positions pos ON pos.id = u.position_id WHERE u.id = ?", &[P::I(i_of(d, "created_by"))]).await.map_err(server_err)?.unwrap_or_default();
    let rows = qa(&svc.db, "SELECT s.*, u.full_name, u.title AS user_title FROM esign_signers s JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, COALESCE(s.acted_at, '9999'), s.id", &p).await.map_err(server_err)?;
    let versions = qa(&svc.db, "SELECT v.*, u.full_name AS user_name, s.role FROM esign_versions v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version", &p).await.map_err(server_err)?;
    let source = match opt_s(d, "source_type") {
        Some(t) => {
            let sid = i_of(d, "source_id");
            let title = source_title(svc, &t, sid).await;
            format!("{} #{sid}{}", lbl(&SOURCE_TYPES_ALL, &t), title.map(|x| format!(" – {x}")).unwrap_or_default())
        }
        None => "Ký điện tử (tải lên trực tiếp)".into(),
    };
    let signers: Vec<Value> = rows.iter().map(|s| json!({
        "name": opt_s(s, "signer_name").unwrap_or_else(|| s_of(s, "full_name")),
        "title": opt_s(s, "signer_title").unwrap_or_else(|| s_of(s, "user_title")),
        "role": lbl(&ROLE, &s_of(s, "role")), "time": fmt_full(opt_s(s, "acted_at").as_deref().unwrap_or("")),
        "ip": s["ip"], "result": result_label(s), "note": s["note"],
    })).collect();
    let versions_j: Vec<Value> = versions.iter().map(|v| {
        let (ver, at) = (i_of(v, "version"), fmt_full(&s_of(v, "created_at")));
        let label = match s_of(v, "kind").as_str() {
            "original" => format!("Phiên bản {ver} – bản gốc (trình ký lúc {at})"),
            "final" => format!("Phiên bản {ver} – bản cuối có trang xác nhận ({at})"),
            _ => format!("Phiên bản {ver} – sau khi {} {} lúc {at}", s_of(v, "user_name"), match s_of(v, "role").as_str() { "initial" => "ký nháy", "number" => "điền số, ngày ban hành", _ => "ký" }),
        };
        json!({"label": label, "sha256": v["sha256"]})
    }).collect();
    let (cname, ctitle) = (s_of(&creator, "full_name"), opt_s(&creator, "title").filter(|x| !x.is_empty()).unwrap_or_else(|| s_of(&creator, "position_name")));
    let font_path = setting_str(svc, "esign.font_path", "").await;
    let mut fonts = crate::esign::pdf::Fonts::resolve(&font_path);
    let (org_parent, org_name) = org_names(svc).await;
    let info = json!({
        "orgParent": org_parent,
        "orgName": org_name,
        "code": d["code"], "title": d["title"],
        "creator": if ctitle.is_empty() { cname } else { format!("{cname} – {ctitle}") },
        "createdAt": fmt_full(&s_of(d, "created_at")), "completedAt": fmt_full(completed_at),
        "signOrder": if s_of(d, "sign_order") == "parallel" { "Song song (ký đồng thời)" } else { "Tuần tự (lần lượt theo thứ tự)" },
        "pageCount": d["page_count"], "source": source, "signers": signers, "versions": versions_j,
        "verifyUrl": verify_url_from(svc, host, proto, d).await, "token": d["verify_token"],
        "generatedAt": fmt_full(completed_at), "disclaimer": disclaimer(svc).await, "fontWarning": !fonts.unicode,
    });
    crate::esign::pdf::append_certificate(pdf_bytes, &info, &mut fonts).map_err(|e| { tracing::error!("esign: dựng trang xác nhận: {e}"); server_err_io() })
}

/// `GET /api/esign/{id}/record.pdf` — biên bản ký PDF (port buildRecord). Kiểm quyền qua `record_info`.
pub(super) async fn record_pdf(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>) -> Result<Response, Response> {
    need_use(&u)?;
    let info = record_info(&svc, &u, &core, &h, id).await?;
    let font_path = setting_str(&svc, "esign.font_path", "").await;
    let mut fonts = crate::esign::pdf::Fonts::resolve(&font_path);
    let bytes = crate::esign::pdf::build_record(&info, &mut fonts).map_err(|e| { tracing::error!("esign: dựng biên bản PDF: {e}"); server_err_io() })?;
    let code = s_of(&info, "code");
    svc.audit(u.id, "esign.record", Some(id), &format!("Tải biên bản ký {code} (sha256 {})", &sha256_hex(&bytes)[..16])).await;
    let name = format!("bien-ban-ky-{code}.pdf");
    Ok(([(axum::http::header::CONTENT_TYPE, "application/pdf".to_string()),
        (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", pct_encode(&name))),
        (axum::http::header::CACHE_CONTROL, "no-store".to_string())], bytes).into_response())
}
/// Tên mục nguồn (chỉ gọi SAU khi đã kiểm quyền xem per-object).
pub(super) async fn source_title(svc: &EsignService, kind: &str, id: i64) -> Option<String> {
    let sql = match kind {
        "request" => "SELECT code, title FROM req_requests WHERE id = ?",
        "workflow_job" => "SELECT code, title FROM wf_jobs WHERE id = ?",
        _ => return None,
    };
    let r = q1(&svc.db, sql, &[P::I(id)]).await.ok().flatten()?;
    let code = opt_s(&r, "code").unwrap_or_else(|| if kind == "request" { "Đề xuất (nháp)".into() } else { String::new() });
    Some(format!("{code} – {}", s_of(&r, "title")))
}

#[cfg(test)]
mod settings_tests {
    use super::*;

    fn run(b: Value) -> Result<Vec<(&'static str, Value)>, &'static str> {
        normalize_settings(b.as_object().unwrap())
    }

    #[test]
    fn chuan_hoa_cau_hinh_ky() {
        let out = run(json!({ "base_url": " https://a.test// ", "sla_hours": "", "sla_remind_hours": "2", "work_hours": "8:00 - 12:00", "place_name": null })).unwrap();
        assert_eq!(out, vec![
            ("base_url", json!("https://a.test")),
            ("sla_remind_hours", json!(2)),
            ("work_hours", json!("08:00-12:00")),
            ("place_name", json!("")),
        ]);
        assert_eq!(run(json!({ "work_hours": "" })).unwrap()[0].1, json!(DEFAULT_WORK));
        for b in [json!({ "work_hours": "8-12" }), json!({ "work_hours": "8:00-12:00," }), json!({ "base_url": "https://" }), json!({ "sla_hours": 0 })] {
            assert!(run(b.clone()).is_err(), "{b}");
        }
    }
}
