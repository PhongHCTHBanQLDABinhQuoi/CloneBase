//! svc — nghiệp vụ Chấm công – Phân ca: nạp dữ liệu, tính bảng công, phân quyền phạm vi xem (kiểm quyền 2 lớp:
//! per-request qua `User::can`, per-object qua `can_view_user`/`can_schedule_group`/người duyệt). Khớp `service.js`.

use super::engine as E;
use super::engine::{fnum, fstr, nv, round2, DayInput, Punch, Slot};
use crate::meetings::{bad, conflict, forbidden, into_resp, not_found};
use crate::tables_svc::{all, count, insert_id, now_ts, one, run, vi, vs, P, R};
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

pub const PERM_MANAGE: &str = "attendance.manage";
pub const PERM_SCHEDULE: &str = "attendance.schedule";
pub const PERM_VIEW_ALL: &str = "attendance.view_all";
pub const PERM_PROXY: &str = "attendance.proxy";

pub const REQ_STATUS: &[(&str, &str)] = &[("pending", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Không duyệt"), ("cancelled", "Đã hủy")];
pub const CORR_KINDS: &[(&str, &str)] = &[
    ("forgot", "Quên chấm công"),
    ("wrong", "Chấm công sai giờ / máy lỗi"),
    ("business", "Đi công tác, làm việc ngoài cơ quan"),
    ("other", "Lý do khác"),
];
pub const DAY_STATUS: &[(&str, &str)] = &[
    ("off", "Nghỉ"), ("holiday", "Ngày lễ"), ("extra", "Làm ngày nghỉ"), ("leave", "Nghỉ phép/chế độ"), ("business", "Công tác"), ("leave_business", "Nghỉ/Công tác"),
    ("future", "Chưa đến ca"), ("ongoing", "Đang trong ca"), ("absent", "Vắng không lý do"), ("incomplete", "Thiếu giờ vào/ra"),
    ("present", "Đúng giờ"), ("late", "Đi muộn"), ("early", "Về sớm"), ("late_early", "Đi muộn, về sớm"),
];
pub const PUNCH_MODES: &[(&str, &str)] = &[
    ("ip", "Theo dải IP mạng cơ quan"),
    ("gps", "Theo vị trí (trong bán kính địa điểm)"),
    ("ip_or_gps", "Dải IP hoặc vị trí"),
    ("ip_and_gps", "Cả dải IP và vị trí"),
    ("none", "Không giới hạn"),
];
pub const OT_COMP: &[(&str, &str)] = &[
    ("pay", "Trả tiền làm thêm giờ"),
    ("comp", "Nghỉ bù"),
    ("both", "Cả hai (một phần trả tiền, một phần nghỉ bù)"),
    ("choice", "Người lao động chọn"),
];
pub const APPROVAL_LEVELS: &[(&str, &str)] = &[
    ("preparer", "Người lập bảng"),
    ("dept_head", "Trưởng phòng"),
    ("hcth", "Phòng Hành chính - Tổng hợp"),
    ("director", "Giám đốc"),
];
pub const SYMBOL_LABELS: &[(&str, &str)] = &[
    ("work", "Làm việc đủ công"), ("half", "Làm việc nửa công (ca nửa ngày)"), ("holiday", "Nghỉ lễ, Tết"), ("absent", "Vắng không lý do"),
    ("incomplete", "Thiếu giờ vào/ra"), ("extra", "Làm việc ngày nghỉ"), ("business", "Công tác (loại chưa khai báo ký hiệu)"),
    ("leave", "Nghỉ (loại chưa khai báo ký hiệu)"), ("ongoing", "Đang trong ca"),
];
pub fn label_of(table: &[(&'static str, &'static str)], k: &str) -> &'static str {
    table.iter().find(|(a, _)| *a == k).map_or("", |(_, v)| *v)
}
pub fn map_of(table: &[(&'static str, &'static str)]) -> Value {
    Value::Object(table.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
pub fn symbol_defaults() -> Value {
    json!({
        "codes": { "work": "x", "half": "x/2", "holiday": "L", "absent": "V", "incomplete": "T", "extra": "NN", "business": "CT", "leave": "P", "ongoing": "…" },
        "types": { "PN": "P", "OM": "Ô", "TS": "TS", "KL": "K", "CT": "CT", "NB": "NB", "VR": "R", "HT": "H" },
        "priority": { "L": 1, "TS": 2, "Ô": 3, "K": 4, "P": 5, "NB": 6, "R": 7, "H": 8, "CT": 9, "x": 10, "x/2": 11, "NN": 12, "T": 13, "V": 14, "…": 15 },
        "marks": true, "shift_code": false
    })
}
/// Mặc định thiết lập (khóa đầy đủ `attendance.*`).
pub fn setting_defaults() -> Vec<(&'static str, Value)> {
    vec![
        ("attendance.allowed_ips", json!("")),
        ("attendance.punch_mode", json!("ip")),
        ("attendance.gps_max_accuracy", json!(100)),
        ("attendance.ot_comp_policy", json!("choice")),
        ("attendance.ot_both_comp_percent", json!(50)),
        ("attendance.ot_comp_hour_ratio", json!(1)),
        ("attendance.ot_rate_normal", json!(150)),
        ("attendance.ot_rate_weekend", json!(200)),
        ("attendance.ot_rate_holiday", json!(300)),
        ("attendance.ot_night_bonus", json!(30)),
        ("attendance.ot_night_day_extra", json!(20)),
        ("attendance.night_start", json!("22:00")),
        ("attendance.night_end", json!("06:00")),
        ("attendance.ot_limit_block", json!(false)),
        ("attendance.ot_require_actual", json!(false)),
        ("attendance.ot_actual_tolerance", json!(15)),
        ("attendance.correction_month_limit", json!(3)),
        ("attendance.approval_levels", json!(["preparer", "dept_head", "hcth", "director"])),
        ("attendance.symbols", symbol_defaults()),
        ("attendance.ot_month_limit", json!(40)),
        ("attendance.ot_year_limit", json!(200)),
        ("attendance.ot_day_limit", json!(12)),
        ("attendance.punch_dedupe_seconds", json!(60)),
        ("attendance.window_before", json!(180)),
        ("attendance.window_after", json!(360)),
        ("attendance.leave_excuses_whole_day", json!(true)),
    ]
}

pub fn today() -> String {
    now_ts()[..10].to_string()
}
pub fn fmt_d(s: &str) -> String {
    if s.len() >= 10 {
        format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4])
    } else {
        String::new()
    }
}
pub fn fmt_n(n: f64) -> String {
    round2(n).to_string().replace('.', ",")
}
pub fn hm_of(ts: &str) -> String {
    ts.get(11..16).unwrap_or("").to_string()
}
pub fn is_one(v: &Value, k: &str) -> bool {
    E::truthy(v, k)
}
pub fn nf(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
pub fn s_or_null(v: &Value, k: &str) -> P {
    match v.get(k).and_then(|x| x.as_str()) {
        Some(s) if !s.is_empty() => P::S(s.to_string()),
        _ => P::N,
    }
}
pub fn in_list(ids: &[i64]) -> String {
    vec!["?"; ids.len()].join(",")
}

pub fn bd<T>(m: impl Into<String>) -> R<T> {
    Err(into_resp(bad(m)))
}
pub fn fb<T>(m: &str) -> R<T> {
    Err(into_resp(forbidden(m)))
}
pub fn nfd<T>(m: &str) -> R<T> {
    Err(into_resp(not_found(m)))
}
pub fn cf<T>(m: impl Into<String>) -> R<T> {
    Err(into_resp(conflict(m)))
}

/// Lịch làm việc (ngày lễ, làm bù, thứ Bảy).
#[derive(Clone, Default)]
pub struct Cal {
    pub hol: HashSet<String>,
    pub makeup: HashSet<String>,
    pub names: HashMap<String, String>,
    pub work_sat: bool,
}
impl Cal {
    pub fn is_working_day(&self, d: &str) -> bool {
        if self.makeup.contains(d) {
            return true;
        }
        match E::dow(d) {
            0 => false,
            6 if !self.work_sat => false,
            _ => !self.hol.contains(d),
        }
    }
    /// Loại ngày cho làm thêm: holiday | weekend | normal (ngày làm bù tính ngày thường).
    pub fn day_type(&self, d: &str) -> String {
        if self.hol.contains(d) {
            "holiday"
        } else if self.makeup.contains(d) {
            "normal"
        } else if self.is_working_day(d) {
            "normal"
        } else {
            "weekend"
        }
        .into()
    }
}

#[derive(Clone)]
pub struct Svc {
    pub db: SqlitePool,
}

pub struct RangeRes {
    pub days: Vec<Value>,
    pub ot_approved: f64,
    pub ot_pending: f64,
}

const USER_SQL: &str = "SELECT u.id, u.username, u.full_name, u.employee_code, u.department_id, u.manager_id, u.title, u.status, u.support_kind, \
 u.sort_order, d.name AS department_name, d.sort_order AS dept_sort, p.level AS position_level \
 FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id";
const USER_ORDER: &str = "ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name";

impl Svc {
    pub fn new(db: SqlitePool) -> Self {
        Svc { db }
    }

    // ── ghi chú, thông báo, nhật ký ────────────────────────────────────────────────────────
    pub async fn hist(&self, entity: &str, id: i64, user: Option<i64>, action: &str, text: &str) {
        let _ = run(&self.db, "INSERT INTO att_history (entity, entity_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::S(entity.into()), P::I(id), user.map_or(P::N, P::I), P::S(action.into()), P::S(text.into()), P::S(now_ts())]).await;
    }
    pub async fn history_of(&self, entity: &str, id: i64) -> Vec<Value> {
        all(&self.db, "SELECT h.*, u.full_name AS user_name FROM att_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.entity = ? AND h.entity_id = ? ORDER BY h.id", &[P::S(entity.into()), P::I(id)]).await
    }
    pub async fn notify(&self, to: &[Option<i64>], kind: &str, title: &str, body: &str, link: &str, actor: i64) {
        let mut seen = HashSet::new();
        for t in to.iter().flatten() {
            if *t == actor || !seen.insert(*t) {
                continue;
            }
            let _ = run(&self.db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'attendance', NULL, ?, 0, ?, 0)",
                &[P::I(*t), P::S(kind.into()), P::S(title.chars().take(300).collect()), P::S(body.chars().take(1000).collect()), P::S(link.into()), P::I(actor), P::S(now_ts())]).await;
        }
    }
    pub async fn audit(&self, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str) {
        let _ = run(&self.db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(uid), P::S(action.into()), P::S(entity.into()), id.map_or(P::N, P::I), P::S(summary.chars().take(500).collect()), P::S(now_ts())]).await;
    }

    // ── thiết lập ───────────────────────────────────────────────────────────────────────────
    pub async fn setting(&self, k: &str) -> Value {
        let key = if k.starts_with("attendance.") { k.to_string() } else { format!("attendance.{k}") };
        let def = setting_defaults().into_iter().find(|(a, _)| *a == key).map(|(_, v)| v).unwrap_or(Value::Null);
        let raw = sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = ?").bind(&key).fetch_optional(&self.db).await.ok().flatten().flatten();
        match raw {
            Some(s) => match serde_json::from_str::<Value>(&s) {
                Ok(Value::Null) | Err(_) => def,
                Ok(v) => v,
            },
            None => def,
        }
    }
    pub async fn num(&self, k: &str) -> f64 {
        match self.setting(k).await {
            Value::Number(n) => n.as_f64().unwrap_or(0.0),
            Value::String(s) => s.parse().unwrap_or(0.0),
            Value::Bool(b) => b as i64 as f64,
            _ => 0.0,
        }
    }
    pub async fn setting_bool(&self, k: &str) -> bool {
        match self.setting(k).await {
            Value::Bool(b) => b,
            Value::Number(n) => n.as_f64().unwrap_or(0.0) != 0.0,
            Value::String(s) => !s.is_empty() && s != "false" && s != "0",
            _ => false,
        }
    }
    pub async fn setting_str(&self, k: &str) -> String {
        match self.setting(k).await {
            Value::String(s) => s,
            Value::Null => String::new(),
            v => v.to_string(),
        }
    }
    pub async fn set_setting(&self, k: &str, v: &Value, uid: i64) -> R<()> {
        let key = format!("attendance.{k}");
        run(&self.db, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[P::S(key), P::S(v.to_string())]).await?;
        let _ = uid;
        Ok(())
    }

    // ── quyền ───────────────────────────────────────────────────────────────────────────────
    pub fn can_manage(u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub fn can_view_all(u: &User) -> bool {
        Self::can_manage(u) || u.can(PERM_VIEW_ALL)
    }
    pub fn can_schedule(u: &User) -> bool {
        Self::can_manage(u) || u.can(PERM_SCHEDULE)
    }
    pub fn can_proxy(u: &User) -> bool {
        u.can(PERM_PROXY) || Self::can_manage(u)
    }
    pub fn need_manage(u: &User) -> R<()> {
        if Self::can_manage(u) {
            Ok(())
        } else {
            fb("Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý chấm công) được thực hiện")
        }
    }
    /// Tầng per-object: `u` quản lý `uid` (admin luôn đúng; cùng phòng/phòng con phụ trách; quản lý trực tiếp).
    pub async fn manages(&self, u: &User, uid: i64) -> bool {
        if u.is_admin {
            return true;
        }
        match one(&self.db, "SELECT department_id, manager_id FROM users WHERE id = ?", &[P::I(uid)]).await {
            Some(o) => u.manages(nf(&o, "department_id"), nf(&o, "manager_id")),
            None => false,
        }
    }

    // ── người dùng ──────────────────────────────────────────────────────────────────────────
    pub async fn user_info(&self, id: i64) -> Option<Value> {
        one(&self.db, &format!("{USER_SQL} WHERE u.id = ? AND u.deleted_at IS NULL"), &[P::I(id)]).await
    }
    pub async fn active_users(&self) -> Vec<Value> {
        all(&self.db, &format!("{USER_SQL} WHERE u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin' {USER_ORDER}"), &[]).await
    }
    pub async fn name_of(&self, id: Option<i64>) -> String {
        let Some(id) = id.filter(|i| *i != 0) else { return String::new() };
        one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default()
    }
    pub async fn is_active(&self, id: i64) -> bool {
        count(&self.db, "SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await > 0
    }

    // ── ca ──────────────────────────────────────────────────────────────────────────────────
    /// `work_units` là cột REAL: Node (JS) in số công nguyên là `1`, sqlx đọc ra `1.0` → đưa về cách in của JS.
    fn norm_shift(mut s: Value) -> Value {
        if let Some(f) = s.get("work_units").and_then(Value::as_f64) {
            s["work_units"] = nv(f);
        }
        s
    }
    pub async fn get_shift(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM att_shifts WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.map(Self::norm_shift)
    }
    pub async fn all_shifts(&self, active_only: bool) -> Vec<Value> {
        let rows = all(&self.db, &format!("SELECT * FROM att_shifts WHERE deleted_at IS NULL {} ORDER BY sort_order, id", if active_only { "AND active = 1" } else { "" }), &[]).await;
        rows.into_iter().map(Self::norm_shift).collect()
    }
    pub async fn default_shift(&self) -> Option<Value> {
        let s = match one(&self.db, "SELECT * FROM att_shifts WHERE deleted_at IS NULL AND active = 1 AND is_default = 1 ORDER BY id LIMIT 1", &[]).await {
            Some(s) => Some(s),
            None => one(&self.db, "SELECT * FROM att_shifts WHERE deleted_at IS NULL AND code = 'HC'", &[]).await,
        };
        s.map(Self::norm_shift)
    }
    pub fn decorate_shift(s: &Value) -> Value {
        let g = E::shift_geometry(s, "2026-01-05");
        let mut o = s.as_object().cloned().unwrap_or_default();
        o.insert("label".into(), json!(E::shift_label(s)));
        o.insert("hours".into(), nv(g.hours));
        o.insert("overnight".into(), json!(g.overnight));
        Value::Object(o)
    }

    // ── nhóm phân ca ────────────────────────────────────────────────────────────────────────
    pub async fn get_group(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM att_groups WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    pub async fn group_members(&self, gid: i64) -> Vec<i64> {
        all(&self.db, "SELECT m.user_id FROM att_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.deleted_at IS NULL ORDER BY m.sort_order, u.full_name", &[P::I(gid)])
            .await
            .iter()
            .map(|r| vi(r, "user_id"))
            .collect()
    }
    pub async fn can_schedule_group(&self, u: &User, g: &Value) -> bool {
        if Self::can_manage(u) {
            return true;
        }
        if !u.can(PERM_SCHEDULE) {
            return false;
        }
        if nf(g, "manager_id") == Some(u.id) {
            return true;
        }
        let mem = self.group_members(vi(g, "id")).await;
        if mem.is_empty() {
            return false;
        }
        for id in mem {
            if id == u.id || !self.manages(u, id).await {
                return false;
            }
        }
        true
    }
    pub async fn can_view_group(&self, u: &User, g: &Value) -> bool {
        Self::can_view_all(u) || self.can_schedule_group(u, g).await || self.group_members(vi(g, "id")).await.contains(&u.id)
    }
    pub async fn visible_groups(&self, u: &User) -> Vec<Value> {
        let mut out = vec![];
        for g in all(&self.db, "SELECT * FROM att_groups WHERE deleted_at IS NULL ORDER BY name", &[]).await {
            if self.can_view_group(u, &g).await {
                out.push(g);
            }
        }
        out
    }
    pub async fn schedule_only_users(&self) -> HashSet<i64> {
        all(&self.db, "SELECT DISTINCT m.user_id FROM att_group_members m JOIN att_groups g ON g.id = m.group_id WHERE g.deleted_at IS NULL AND g.schedule_only = 1", &[]).await.iter().map(|r| vi(r, "user_id")).collect()
    }
    /// Có được xem bảng công/chấm công của người khác không (per-object).
    pub async fn can_view_user(&self, u: &User, uid: i64) -> bool {
        if uid == 0 {
            return false;
        }
        if uid == u.id || Self::can_view_all(u) || self.manages(u, uid).await {
            return true;
        }
        if u.can(PERM_SCHEDULE) {
            for g in self.visible_groups(u).await {
                if self.can_schedule_group(u, &g).await && self.group_members(vi(&g, "id")).await.contains(&uid) {
                    return true;
                }
            }
        }
        false
    }
    pub async fn scope_users(&self, u: &User) -> Vec<Value> {
        let all_u = self.active_users().await;
        if Self::can_view_all(u) {
            return all_u;
        }
        let mut ids: HashSet<i64> = HashSet::new();
        for x in &all_u {
            if nf(x, "manager_id") == Some(u.id) || nf(x, "department_id").is_some_and(|d| u.managed_dept_ids.contains(&d)) {
                ids.insert(vi(x, "id"));
            }
        }
        if u.can(PERM_SCHEDULE) {
            for g in self.visible_groups(u).await {
                if self.can_schedule_group(u, &g).await {
                    ids.extend(self.group_members(vi(&g, "id")).await);
                }
            }
        }
        if ids.is_empty() {
            return vec![];
        }
        ids.insert(u.id);
        all_u.into_iter().filter(|x| ids.contains(&vi(x, "id"))).collect()
    }

    // ── người duyệt ─────────────────────────────────────────────────────────────────────────
    async fn dept_of(&self, uid: i64) -> Option<Value> {
        let u = one(&self.db, "SELECT department_id FROM users WHERE id = ?", &[P::I(uid)]).await?;
        let d = nf(&u, "department_id")?;
        one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(d)]).await
    }
    pub async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        let mut dept = self.dept_of(uid).await;
        while let Some(d) = dept {
            let head = nf(&d, "head_user_id").filter(|h| *h != 0 && *h != uid).or_else(|| nf(&d, "deputy_user_id").filter(|h| *h != 0 && *h != uid));
            if head.is_some() {
                return head;
            }
            dept = match nf(&d, "parent_id") {
                Some(p) => one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(p)]).await,
                None => None,
            };
        }
        None
    }
    pub async fn direct_manager_of(&self, uid: i64) -> Option<i64> {
        if let Some(u) = one(&self.db, "SELECT manager_id FROM users WHERE id = ?", &[P::I(uid)]).await {
            if let Some(m) = nf(&u, "manager_id").filter(|m| *m != 0 && *m != uid) {
                if self.is_active(m).await {
                    return Some(m);
                }
            }
        }
        self.dept_head_of(uid).await
    }
    pub async fn director_id(&self) -> Option<i64> {
        if let Some(s) = one(&self.db, "SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await {
            if let Ok(Value::Number(n)) = serde_json::from_str::<Value>(&vs(&s, "value")) {
                if let Some(i) = n.as_i64().filter(|i| *i != 0) {
                    return Some(i);
                }
            }
        }
        one(&self.db, "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1", &[]).await.map(|r| vi(&r, "user_id"))
    }
    pub async fn dept_leader_of(&self, uid: i64) -> Option<i64> {
        let mut dept = self.dept_of(uid).await;
        while let Some(d) = dept {
            if let Some(l) = nf(&d, "leader_user_id").filter(|l| *l != 0 && *l != uid) {
                return Some(l);
            }
            dept = match nf(&d, "parent_id") {
                Some(p) => one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(p)]).await,
                None => None,
            };
        }
        self.director_id().await
    }
    pub async fn users_with_perm(&self, perm: &str) -> Vec<i64> {
        all(&self.db, "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'", &[P::S(perm.into())]).await.iter().map(|r| vi(r, "user_id")).collect()
    }
    /// Quản lý trực tiếp → lãnh đạo phụ trách → Giám đốc; người nộp là Giám đốc → Phòng HCTH.
    pub async fn approver_for(&self, uid: i64) -> Option<i64> {
        for a in [self.direct_manager_of(uid).await, self.dept_leader_of(uid).await, self.director_id().await].into_iter().flatten() {
            if a != uid && self.is_active(a).await {
                return Some(a);
            }
        }
        self.users_with_perm(PERM_MANAGE).await.into_iter().find(|i| *i != uid)
    }

    // ── lịch, bảng công đã chốt ─────────────────────────────────────────────────────────────
    pub async fn calendar(&self) -> Cal {
        let mut c = Cal::default();
        for r in all(&self.db, "SELECT date, name, part, kind FROM holidays", &[]).await {
            let d = vs(&r, "date");
            c.names.insert(d.clone(), vs(&r, "name"));
            if vs(&r, "kind") == "makeup" {
                c.makeup.insert(d);
            } else if !matches!(vs(&r, "part").as_str(), "morning" | "afternoon") {
                c.hol.insert(d);
            }
        }
        let sat = self.raw_setting("work.saturday").await;
        c.work_sat = matches!(sat.as_deref().map(|s| s.trim_matches('"')), Some("true" | "1"));
        c
    }
    pub async fn raw_setting(&self, key: &str) -> Option<String> {
        sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&self.db).await.ok().flatten().flatten()
    }
    pub fn month_of(date: &str) -> String {
        date.chars().take(7).collect()
    }
    pub async fn sheet_of(&self, month: &str) -> Option<Value> {
        one(&self.db, "SELECT * FROM att_timesheets WHERE month = ?", &[P::S(month.into())]).await
    }
    pub async fn is_locked(&self, month: &str) -> bool {
        self.sheet_of(month).await.is_some_and(|s| matches!(vs(&s, "status").as_str(), "locked" | "approved"))
    }
    pub async fn assert_open(&self, date: &str, what: &str) -> R<()> {
        let m = Self::month_of(date);
        if self.is_locked(&m).await {
            let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
            return bd(format!("Bảng công tháng {}/{} đã chốt — không thể {what}. Liên hệ {phong} để mở lại.", &m[5..7], &m[0..4]));
        }
        Ok(())
    }

    // ── nghỉ phép/công tác đã duyệt (module Nghỉ phép) ───────────────────────────────────────
    pub async fn load_leaves(&self, uids: &[i64], from: &str, to: &str) -> HashMap<String, Vec<Value>> {
        let mut out: HashMap<String, Vec<Value>> = HashMap::new();
        if uids.is_empty() || count(&self.db, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='to_request_days'", &[]).await == 0 {
            return out;
        }
        let has_time = count(&self.db, "SELECT 1 FROM pragma_table_info('to_request_days') WHERE name='from_time'", &[]).await > 0;
        let sql = format!(
            "SELECT d.user_id, d.date, d.part, {} r.kind, r.type_code, r.type_name, r.id AS request_id, r.counts_as_working, r.paid FROM to_request_days d JOIN to_requests r ON r.id = d.request_id \
             WHERE r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ? AND d.user_id IN ({})",
            if has_time { "d.from_time, d.to_time, d.hours," } else { "" },
            in_list(uids)
        );
        let mut ps = vec![P::S(from.into()), P::S(to.into())];
        ps.extend(uids.iter().map(|i| P::I(*i)));
        for r in all(&self.db, &sql, &ps).await {
            let k = format!("{}|{}", vi(&r, "user_id"), vs(&r, "date"));
            let kind = if vs(&r, "kind") == "business" || vi(&r, "counts_as_working") != 0 { "business" } else { "leave" };
            let mut o = json!({ "part": r["part"], "kind": kind, "type_code": r["type_code"], "type_name": r["type_name"], "request_id": r["request_id"], "paid": if nf(&r, "paid") == Some(0) { 0 } else { 1 } });
            if !vs(&r, "from_time").is_empty() && !vs(&r, "to_time").is_empty() {
                o["from_time"] = r["from_time"].clone();
                o["to_time"] = r["to_time"].clone();
                o["hours"] = r["hours"].clone();
            }
            out.entry(k).or_default().push(o);
        }
        out
    }

    // ── ký hiệu ─────────────────────────────────────────────────────────────────────────────
    pub async fn symbols(&self) -> Value {
        let v = self.setting("symbols").await;
        let d = symbol_defaults();
        let merge = |k: &str| -> Value {
            let mut o = d[k].as_object().cloned().unwrap_or_default();
            if let Some(x) = v.get(k).and_then(|x| x.as_object()) {
                for (a, b) in x {
                    o.insert(a.clone(), b.clone());
                }
            }
            Value::Object(o)
        };
        json!({
            "codes": merge("codes"), "types": merge("types"), "priority": merge("priority"),
            "marks": v.get("marks").map_or(d["marks"].clone(), |m| json!(E::truthy(&json!({"m": m}), "m"))),
            "shift_code": v.get("shift_code").map_or(d["shift_code"].clone(), |m| json!(E::truthy(&json!({"m": m}), "m"))),
        })
    }
    pub async fn symbol_legend(&self) -> Vec<Value> {
        let s = self.symbols().await;
        let mut out: Vec<(String, String)> = vec![];
        let mut add = |c: &str, l: &str, out: &mut Vec<(String, String)>| {
            if !c.is_empty() && !out.iter().any(|(x, _)| x == c) {
                out.push((c.to_string(), l.to_string()));
            }
        };
        if count(&self.db, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='to_types'", &[]).await > 0 {
            for t in all(&self.db, "SELECT code, name FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await {
                if let Some(c) = s["types"].get(vs(&t, "code")).and_then(|x| x.as_str()) {
                    add(c, &vs(&t, "name"), &mut out);
                }
            }
        }
        if let Some(codes) = s["codes"].as_object() {
            for (k, c) in codes {
                add(c.as_str().unwrap_or(""), if label_of(SYMBOL_LABELS, k).is_empty() { k } else { label_of(SYMBOL_LABELS, k) }, &mut out);
            }
        }
        let mut v: Vec<Value> = out.into_iter().map(|(code, label)| { let p = s["priority"].get(&code).and_then(|x| x.as_f64()).unwrap_or(50.0); json!({ "code": code, "label": label, "priority": nv(p) }) }).collect();
        v.sort_by(|a, b| a["priority"].as_f64().partial_cmp(&b["priority"].as_f64()).unwrap_or(std::cmp::Ordering::Equal));
        v
    }

    // ── tính bảng công ──────────────────────────────────────────────────────────────────────
    pub fn month_range(month: Option<&str>) -> (String, String, String) {
        let m = match month {
            Some(m) if E::is_month(m) => m.to_string(),
            _ => today()[..7].to_string(),
        };
        let days = E::month_days(&m);
        (m, days[0].clone(), days[days.len() - 1].clone())
    }
    pub async fn compute_range(&self, uids: &[i64], from: &str, to: &str, now_str: Option<&str>) -> HashMap<i64, RangeRes> {
        let mut result = HashMap::new();
        let mut uids: Vec<i64> = uids.iter().copied().filter(|i| *i != 0).collect();
        uids.sort();
        uids.dedup();
        if uids.is_empty() {
            return result;
        }
        let now_s = now_str.map(String::from).unwrap_or_else(now_ts);
        let now_abs = E::ts_to_abs(&now_s);
        let lo = E::add_days(from, -1);
        let hi = E::add_days(to, 1);
        let inq = in_list(&uids);
        let up: Vec<P> = uids.iter().map(|i| P::I(*i)).collect();
        let with = |mut a: Vec<P>| {
            a.extend(up.iter().cloned());
            a
        };
        let shifts: HashMap<i64, Value> = all(&self.db, "SELECT * FROM att_shifts", &[]).await.into_iter().map(|s| (vi(&s, "id"), s)).collect();
        let def = self.default_shift().await;
        let cal = self.calendar().await;
        let sched_only = self.schedule_only_users().await;
        let sched: HashMap<String, Value> = all(&self.db, &format!("SELECT * FROM att_schedules WHERE deleted_at IS NULL AND date BETWEEN ? AND ? AND user_id IN ({inq})"), &with(vec![P::S(lo.clone()), P::S(hi.clone())]))
            .await.into_iter().map(|s| (format!("{}|{}", vi(&s, "user_id"), vs(&s, "date")), s)).collect();
        let leaves = self.load_leaves(&uids, &lo, &hi).await;
        let (mut corr, mut pend): (HashMap<String, Value>, HashMap<String, Value>) = (HashMap::new(), HashMap::new());
        for c in all(&self.db, &format!("SELECT * FROM att_corrections WHERE deleted_at IS NULL AND status IN ('approved','pending') AND date BETWEEN ? AND ? AND user_id IN ({inq}) ORDER BY id"), &with(vec![P::S(lo.clone()), P::S(hi.clone())])).await {
            let k = format!("{}|{}", vi(&c, "user_id"), vs(&c, "date"));
            if vs(&c, "status") == "approved" {
                corr.insert(k, c);
            } else {
                pend.insert(k, c);
            }
        }
        let mut punches: HashMap<i64, Vec<Punch>> = HashMap::new();
        for p in all(&self.db, &format!("SELECT id, user_id, ts, kind, source, ip FROM att_punches WHERE deleted_at IS NULL AND ts >= ? AND ts < ? AND user_id IN ({inq}) ORDER BY ts"),
            &with(vec![P::S(format!("{lo} 00:00:00")), P::S(format!("{} 00:00:00", E::add_days(&hi, 1)))])).await {
            punches.entry(vi(&p, "user_id")).or_default().push(Punch::from_row(&p));
        }
        let mut ot: HashMap<i64, (f64, f64, HashMap<String, f64>)> = HashMap::new();
        for o in all(&self.db, &format!("SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status IN ('approved','pending') AND date BETWEEN ? AND ? AND user_id IN ({inq})"), &with(vec![P::S(from.into()), P::S(to.into())])).await {
            let x = ot.entry(vi(&o, "user_id")).or_insert((0.0, 0.0, HashMap::new()));
            let h = self.ot_effective(&o).2;
            if vs(&o, "status") == "approved" {
                x.0 += h;
                *x.2.entry(vs(&o, "date")).or_insert(0.0) += h;
            } else {
                x.1 += h;
            }
        }
        let sym = self.symbols().await;
        let before = self.num("window_before").await as i64 * 60;
        let after = self.num("window_after").await as i64 * 60;
        let whole = self.setting_bool("leave_excuses_whole_day").await;
        let mut dates = vec![];
        let mut d = lo.clone();
        while d <= hi {
            dates.push(d.clone());
            d = E::add_days(&d, 1);
        }
        for uid in &uids {
            struct Plan<'a> {
                shift: Option<&'a Value>,
                source: Option<&'static str>,
                is_off: bool,
                status: Option<String>,
            }
            let mut plan: HashMap<&str, Plan> = HashMap::new();
            for d in &dates {
                let mut p = Plan { shift: None, source: None, is_off: false, status: None };
                if let Some(s) = sched.get(&format!("{uid}|{d}")) {
                    p.status = Some(vs(s, "status"));
                    if is_one(s, "is_off") || nf(s, "shift_id").is_none_or(|x| x == 0) {
                        p.is_off = true;
                    } else {
                        p.shift = shifts.get(&vi(s, "shift_id"));
                        p.source = Some("schedule");
                    }
                } else if !sched_only.contains(uid) && def.is_some() && cal.is_working_day(d) {
                    p.shift = def.as_ref();
                    p.source = Some("default");
                }
                plan.insert(d.as_str(), p);
            }
            let slots: Vec<Slot> = dates.iter().filter(|d| plan[d.as_str()].shift.is_some()).map(|d| {
                let g = E::shift_geometry(plan[d.as_str()].shift.unwrap(), d);
                Slot { key: d.clone(), start: g.start, end: g.end }
            }).collect();
            let empty = vec![];
            let (by_key, unassigned) = E::assign_punches(&slots, punches.get(uid).unwrap_or(&empty), before, after);
            let mut extra: HashMap<String, Vec<Punch>> = HashMap::new();
            for p in unassigned {
                extra.entry(E::abs_to_ts(p.abs)[..10].to_string()).or_default().push(p);
            }
            let mut days = vec![];
            let mut d = from.to_string();
            while d.as_str() <= to {
                let pl = &plan[d.as_str()];
                let k = format!("{uid}|{d}");
                let none: Vec<Value> = vec![];
                let none_p: Vec<Punch> = vec![];
                let pun: &Vec<Punch> = if pl.shift.is_some() { by_key.get(&d).unwrap_or(&none_p) } else { extra.get(&d).unwrap_or(&none_p) };
                let holiday = cal.names.get(&d).filter(|_| true).map(String::as_str);
                let mut rec = E::evaluate_day(&DayInput {
                    date: &d, shift: pl.shift, source: pl.source, is_off: pl.is_off, holiday, leaves: leaves.get(&k).unwrap_or(&none),
                    correction: corr.get(&k), punches: pun, now_abs, whole_day_excuse: whole,
                });
                rec.insert("schedule_status".into(), json!(pl.status));
                if pl.shift.is_some() {
                    if let Some(ex) = extra.get(&d) {
                        rec.insert("extra_punches".into(), json!(ex.iter().map(|p| E::abs_to_ts(p.abs)).collect::<Vec<_>>()));
                    }
                }
                rec.insert("pending_correction_id".into(), pend.get(&k).map_or(Value::Null, |c| c["id"].clone()));
                let oh = ot.get(uid).and_then(|o| o.2.get(&d)).copied().unwrap_or(0.0);
                rec.insert("ot_hours".into(), nv(round2(oh)));
                let v = Value::Object(rec);
                let code = E::symbol_code(&v, &sym);
                let mut v = v;
                v["code"] = json!(code);
                days.push(v);
                d = E::add_days(&d, 1);
            }
            let o = ot.get(uid);
            result.insert(*uid, RangeRes { days, ot_approved: round2(o.map_or(0.0, |x| x.0)), ot_pending: round2(o.map_or(0.0, |x| x.1)) });
        }
        result
    }
    pub fn summary_of(r: &RangeRes) -> Value {
        E::summarize(&r.days, r.ot_approved, r.ot_pending, 5)
    }
    pub async fn month_for(&self, uid: i64, month: Option<&str>) -> (Vec<Value>, Value) {
        let (_, from, to) = Self::month_range(month);
        match self.compute_range(&[uid], &from, &to, None).await.remove(&uid) {
            Some(r) => { let s = Self::summary_of(&r); (r.days, s) }
            None => (vec![], E::summarize(&[], 0.0, 0.0, 5)),
        }
    }
    /// Ca hiện tại (chấm công web): ca hôm qua qua đêm chưa kết thúc, hoặc ca hôm nay. Trả (now, day, today).
    pub async fn current_shift_state(&self, uid: i64) -> (String, Value, Value) {
        let now_s = now_ts();
        let td = now_s[..10].to_string();
        let r = self.compute_range(&[uid], &E::add_days(&td, -1), &td, Some(&now_s)).await.remove(&uid);
        let (y, t) = match r {
            Some(r) if r.days.len() >= 2 => (r.days[0].clone(), r.days[1].clone()),
            _ => (Value::Null, Value::Null),
        };
        let now_abs = E::ts_to_abs(&now_s);
        let after = self.num("window_after").await as i64 * 60;
        let before = self.num("window_before").await as i64 * 60;
        let mut cur = t.clone();
        if !y["shift"].is_null() {
            let g = E::shift_geometry(&Self::shift_stub(&y["shift"]), &vs(&y, "date"));
            let mut t_started = false;
            if !t["shift"].is_null() {
                t_started = now_abs >= E::shift_geometry(&Self::shift_stub(&t["shift"]), &vs(&t, "date")).start - before && !y["check_out"].is_null();
            }
            if g.overnight && now_abs <= g.end + after && !t_started {
                cur = y.clone();
            }
        }
        (now_s, cur, t)
    }
    fn shift_stub(s: &Value) -> Value {
        s.clone()
    }
    pub async fn timesheet(&self, users: &[Value], month: Option<&str>) -> Vec<Value> {
        let (_, from, to) = Self::month_range(month);
        let ids: Vec<i64> = users.iter().map(|u| vi(u, "id")).collect();
        let mut map = self.compute_range(&ids, &from, &to, None).await;
        users.iter().map(|u| {
            let r = map.remove(&vi(u, "id")).unwrap_or(RangeRes { days: vec![], ot_approved: 0.0, ot_pending: 0.0 });
            let s = Self::summary_of(&r);
            json!({ "user": u, "days": r.days, "summary": s })
        }).collect()
    }

    // ── làm thêm giờ ────────────────────────────────────────────────────────────────────────
    pub fn ot_hours(start: &str, end: &str) -> f64 {
        let s = E::hm(start);
        let mut e = E::hm(end);
        if e <= s {
            e += 1440;
        }
        round2((e - s) as f64 / 60.0)
    }
    pub async fn ot_warnings(&self, uid: i64, date: &str, hours: f64, exclude_id: i64) -> Value {
        let m_limit = self.num("ot_month_limit").await;
        let y_limit = self.num("ot_year_limit").await;
        let d_limit = self.num("ot_day_limit").await;
        let sum = |w: &str, p: P| {
            let sql = format!("SELECT COALESCE(SUM(hours), 0) AS s FROM att_overtime WHERE deleted_at IS NULL AND status IN ('approved','pending') AND user_id = ? AND id <> ? AND {w}");
            let ps = vec![P::I(uid), P::I(exclude_id), p];
            async move { one(&self.db, &sql, &ps).await.map_or(0.0, |r| fnum(&r, "s")) }
        };
        let month = sum("substr(date, 1, 7) = ?", P::S(date[..7].into())).await + hours;
        let year = sum("substr(date, 1, 4) = ?", P::S(date[..4].into())).await + hours;
        let same_day = sum("date = ?", P::S(date.into())).await + hours;
        let day = self.compute_range(&[uid], date, date, None).await.remove(&uid).and_then(|r| r.days.into_iter().next());
        let normal = match &day {
            Some(d) if !d["shift"].is_null() && !matches!(vs(d, "status").as_str(), "leave" | "business" | "leave_business") => fnum(d, "hours_expected"),
            _ => 0.0,
        };
        let mut w = vec![];
        if m_limit > 0.0 && month > m_limit + 1e-9 {
            w.push(format!("Tổng giờ làm thêm tháng {}/{} sẽ là {} giờ — vượt giới hạn {} giờ/tháng (NĐ 145/2020/NĐ-CP, Điều 60).", &date[5..7], &date[0..4], fmt_n(month), m_limit));
        }
        if y_limit > 0.0 && year > y_limit + 1e-9 {
            w.push(format!("Tổng giờ làm thêm năm {} sẽ là {} giờ — vượt giới hạn {} giờ/năm (NĐ 145/2020/NĐ-CP, Điều 60; trên 200 đến 300 giờ chỉ áp dụng trường hợp Điều 61 và phải thông báo Sở Nội vụ theo Điều 62).", &date[0..4], fmt_n(year), y_limit));
        }
        if d_limit > 0.0 && normal + same_day > d_limit + 1e-9 {
            w.push(format!("Ngày {}: giờ làm việc bình thường ({} giờ) + làm thêm ({} giờ) = {} giờ — vượt {} giờ/ngày (NĐ 145/2020/NĐ-CP, Điều 60).", fmt_d(date), fmt_n(normal), fmt_n(same_day), fmt_n(normal + same_day), d_limit));
        }
        json!({ "warnings": w, "month": nv(round2(month)), "year": nv(round2(year)), "day": nv(round2(normal + same_day)), "limits": { "month": nv(m_limit), "year": nv(y_limit), "day": nv(d_limit) } })
    }
    pub async fn ot_rates(&self) -> Value {
        json!({
            "normal": nv(self.num("ot_rate_normal").await), "weekend": nv(self.num("ot_rate_weekend").await), "holiday": nv(self.num("ot_rate_holiday").await),
            "night_bonus": nv(self.num("ot_night_bonus").await), "night_day_extra": nv(self.num("ot_night_day_extra").await),
            "night_start": self.setting_str("night_start").await, "night_end": self.setting_str("night_end").await,
        })
    }
    pub fn night_factor(r: &Value, t: &str) -> f64 {
        fnum(r, t) + fnum(r, "night_bonus") + fnum(r, "night_day_extra") * fnum(r, t) / 100.0
    }
    /// (start, end, hours, confirmed)
    pub fn ot_effective(&self, o: &Value) -> (String, String, f64, bool) {
        let confirmed = vs(o, "actual_status") == "confirmed" && !vs(o, "actual_start").is_empty() && !vs(o, "actual_end").is_empty();
        if confirmed {
            let h = fnum(o, "actual_hours");
            let h = if h != 0.0 { h } else { Self::ot_hours(&vs(o, "actual_start"), &vs(o, "actual_end")) };
            (vs(o, "actual_start"), vs(o, "actual_end"), h, true)
        } else {
            (vs(o, "start_time"), vs(o, "end_time"), fnum(o, "hours"), false)
        }
    }
    pub async fn pay_share(&self, o: &Value) -> f64 {
        match o.get("comp_mode").and_then(|x| x.as_str()).unwrap_or("pay") {
            "comp" => 0.0,
            "both" => (1.0 - self.num("ot_both_comp_percent").await / 100.0).clamp(0.0, 1.0),
            "choice" => if vs(o, "comp_choice") == "comp" { 0.0 } else { 1.0 },
            _ => 1.0,
        }
    }
    /// Tính một đăng ký làm thêm: { hours, split, pay_share, pay, weighted, comp_hours, confirmed, start, end }.
    pub async fn ot_compute(&self, o: &Value, cal: Option<&Cal>) -> Value {
        let owned;
        let cal = match cal {
            Some(c) => c,
            None => {
                owned = self.calendar().await;
                &owned
            }
        };
        let (start, end, _, confirmed) = self.ot_effective(o);
        let rates = self.ot_rates().await;
        let dt = |d: &str| cal.day_type(d);
        let sp = E::ot_split(&vs(o, "date"), &start, &end, &dt, &vs(&rates, "night_start"), &vs(&rates, "night_end"));
        let share = self.pay_share(o).await;
        let pay = json!({ "normal": nv(round2(sp.day[0] * share)), "weekend": nv(round2(sp.day[1] * share)), "holiday": nv(round2(sp.day[2] * share)), "night": nv(round2(sp.night_total * share)) });
        let mut weighted = 0.0;
        for (i, t) in ["normal", "weekend", "holiday"].iter().enumerate() {
            weighted += sp.day[i] * fnum(&rates, t) / 100.0 + sp.night[i] * Self::night_factor(&rates, t) / 100.0;
        }
        let weighted = round2(weighted * share);
        let comp = round2(sp.hours * (1.0 - share) * self.num("ot_comp_hour_ratio").await);
        json!({
            "hours": nv(sp.hours),
            "split": { "hours": nv(sp.hours), "day": { "normal": nv(sp.day[0]), "weekend": nv(sp.day[1]), "holiday": nv(sp.day[2]) }, "night": { "normal": nv(sp.night[0]), "weekend": nv(sp.night[1]), "holiday": nv(sp.night[2]) }, "night_total": nv(sp.night_total) },
            "pay_share": nv(share), "pay": pay, "weighted": nv(weighted), "comp_hours": nv(comp), "confirmed": confirmed, "start": start, "end": end,
        })
    }

    // ── chấm công theo vị trí / chính sách ──────────────────────────────────────────────────
    pub async fn locations(&self, active_only: bool) -> Vec<Value> {
        all(&self.db, &format!("SELECT * FROM att_locations WHERE deleted_at IS NULL {} ORDER BY name", if active_only { "AND active = 1" } else { "" }), &[]).await
    }
    pub async fn policy_for(&self, uid: i64) -> Value {
        let user = one(&self.db, "SELECT * FROM att_punch_policies WHERE deleted_at IS NULL AND scope = 'user' AND target_id = ?", &[P::I(uid)]).await;
        let grp = if user.is_some() { None } else {
            one(&self.db, "SELECT p.*, g.name AS group_name FROM att_punch_policies p JOIN att_groups g ON g.id = p.target_id AND g.deleted_at IS NULL \
                JOIN att_group_members m ON m.group_id = g.id AND m.user_id = ? WHERE p.deleted_at IS NULL AND p.scope = 'group' ORDER BY p.id LIMIT 1", &[P::I(uid)]).await
        };
        let p = user.clone().or(grp.clone());
        let mode = match &p { Some(p) => vs(p, "mode"), None => self.setting_str("punch_mode").await };
        let ids: Vec<i64> = p.as_ref().map(|p| vs(p, "location_ids")).filter(|s| !s.is_empty()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        let locs: Vec<Value> = self.locations(true).await.into_iter().filter(|l| ids.is_empty() || ids.contains(&vi(l, "id"))).collect();
        let mode = if label_of(PUNCH_MODES, &mode).is_empty() { "ip".to_string() } else { mode };
        let (src, src_label) = if user.is_some() { ("user", "Áp dụng riêng cho bạn".to_string()) } else if let Some(g) = &grp { ("group", format!("Theo nhóm “{}”", vs(g, "group_name"))) } else { ("default", "Mặc định toàn cơ quan".into()) };
        json!({
            "mode": mode, "mode_label": label_of(PUNCH_MODES, &mode), "source": src, "source_label": src_label,
            "locations": locs.iter().map(|l| json!({ "id": l["id"], "name": l["name"], "lat": l["lat"], "lng": l["lng"], "radius": l["radius"], "address": l["address"] })).collect::<Vec<_>>(),
        })
    }
    /// Kiểm tra một lần chấm công. Trả { ok, method, ip_ok, gps, message, policy }.
    pub async fn check_punch(&self, uid: i64, ip: &str, geo: Option<(f64, f64, f64)>) -> Value {
        let pol = self.policy_for(uid).await;
        let allowed = self.setting_str("allowed_ips").await;
        let ip_ok = E::ip_allowed(ip, &allowed);
        let mut gps = Value::Null;
        if let Some((lat, lng, acc)) = geo {
            let max_acc = self.num("gps_max_accuracy").await;
            let mut best: Option<(&Value, f64)> = None;
            let locs = pol["locations"].as_array().cloned().unwrap_or_default();
            for l in &locs {
                let d = E::geo_distance(lat, lng, fnum(l, "lat"), fnum(l, "lng"));
                if best.is_none_or(|(b, bd)| d - fnum(l, "radius") < bd - fnum(b, "radius")) {
                    best = Some((l, d));
                }
            }
            let inside = best.is_some_and(|(l, d)| d <= fnum(l, "radius"));
            let acc_ok = max_acc == 0.0 || acc <= max_acc;
            gps = json!({
                "ok": inside && acc_ok, "lat": lat, "lng": lng, "accuracy": acc, "accuracy_ok": acc_ok,
                "location": best.map(|(l, _)| json!({ "id": l["id"], "name": l["name"], "radius": l["radius"] })),
                "distance": best.map(|(_, d)| d.round() as i64),
            });
        }
        let gps_ok = gps["ok"] == json!(true);
        let mode = vs(&pol, "mode");
        let (ok, method) = match mode.as_str() {
            "none" => (true, "none"),
            "gps" => (gps_ok, "gps"),
            "ip_or_gps" => (ip_ok || gps_ok, if ip_ok { "ip" } else { "gps" }),
            "ip_and_gps" => (ip_ok && gps_ok, "ip_gps"),
            _ => (ip_ok, "ip"),
        };
        let mut message = Value::Null;
        if !ok {
            let mut parts: Vec<String> = vec![];
            if (matches!(mode.as_str(), "ip" | "ip_and_gps") || (mode == "ip_or_gps" && gps.is_null())) && !ip_ok {
                parts.push(format!("địa chỉ IP {ip} không thuộc dải mạng cơ quan"));
            }
            if matches!(mode.as_str(), "gps" | "ip_or_gps" | "ip_and_gps") {
                if pol["locations"].as_array().is_none_or(|a| a.is_empty()) {
                    parts.push("chưa khai báo địa điểm chấm công".into());
                } else if gps.is_null() {
                    parts.push("chưa lấy được vị trí của thiết bị (cho phép trình duyệt truy cập vị trí rồi thử lại)".into());
                } else if gps["accuracy_ok"] == json!(false) {
                    parts.push(format!("vị trí chưa đủ chính xác (sai số {} m, yêu cầu không quá {} m); ra chỗ thoáng hoặc bật định vị chính xác", fnum(&gps, "accuracy").round() as i64, self.num("gps_max_accuracy").await));
                } else {
                    let loc = gps["location"].as_object();
                    parts.push(format!("bạn đang cách {} khoảng {} m (bán kính cho phép {} m)",
                        loc.map_or("địa điểm chấm công".to_string(), |l| format!("“{}”", l["name"].as_str().unwrap_or(""))), gps["distance"].as_i64().unwrap_or(0), loc.map_or(0, |l| l["radius"].as_i64().unwrap_or(0))));
                }
            }
            message = json!(format!("Không chấm công được ({}): {}. Nếu đang làm việc ngoài cơ quan, hãy dùng “Tự đề xuất chấm công”.", vs(&pol, "mode_label").to_lowercase(), parts.join("; ")));
        }
        json!({ "ok": ok, "method": method, "ip_ok": ip_ok, "gps": gps, "message": message, "policy": pol })
    }

    // ── khóa phân ca, không sẵn sàng ────────────────────────────────────────────────────────
    pub async fn schedule_lock_of(&self, date: &str, group_id: Option<i64>) -> Option<Value> {
        one(&self.db, "SELECT * FROM att_schedule_locks WHERE deleted_at IS NULL AND ? BETWEEN from_date AND to_date AND (group_id IS NULL OR group_id = ?) ORDER BY id LIMIT 1", &[P::S(date.into()), P::I(group_id.unwrap_or(0))]).await
    }
    pub async fn assert_schedule_open(&self, date: &str, group_id: Option<i64>, what: &str) -> R<()> {
        if let Some(l) = self.schedule_lock_of(date, group_id).await {
            let reason = vs(&l, "reason");
            return bd(format!("Lịch làm việc từ {} đến {} đã khóa{}, không thể {what} ngày {}. Người phụ trách phân ca mở khóa nếu cần.",
                fmt_d(&vs(&l, "from_date")), fmt_d(&vs(&l, "to_date")), if reason.is_empty() { String::new() } else { format!(" ({reason})") }, fmt_d(date)));
        }
        Ok(())
    }
    pub async fn unavailable_in(&self, uids: &[i64], from: &str, to: &str) -> Vec<Value> {
        if uids.is_empty() {
            return vec![];
        }
        let mut ps = vec![P::S(to.into()), P::S(from.into())];
        ps.extend(uids.iter().map(|i| P::I(*i)));
        all(&self.db, &format!("SELECT * FROM att_unavailability WHERE deleted_at IS NULL AND from_date <= ? AND to_date >= ? AND user_id IN ({}) ORDER BY from_date", in_list(uids)), &ps).await
    }

    // ── duyệt bảng công nhiều cấp ───────────────────────────────────────────────────────────
    pub async fn approval_levels(&self) -> Vec<String> {
        let mut out: Vec<String> = vec![];
        if let Value::Array(a) = self.setting("approval_levels").await {
            for k in a.iter().filter_map(|x| x.as_str()) {
                if !label_of(APPROVAL_LEVELS, k).is_empty() && !out.iter().any(|o| o == k) {
                    out.push(k.to_string());
                }
            }
        }
        out
    }
    pub async fn sheet_departments(&self) -> Vec<Value> {
        all(&self.db, "SELECT d.id, d.name, d.head_user_id, d.deputy_user_id, d.sort_order FROM departments d WHERE d.deleted_at IS NULL \
            AND EXISTS (SELECT 1 FROM users u WHERE u.department_id = d.id AND u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin') ORDER BY d.sort_order, d.name", &[]).await
    }
    pub async fn approval_state(&self, month: &str, user: Option<&User>) -> Value {
        let sheet = self.sheet_of(month).await;
        let levels = self.approval_levels().await;
        let rows = if sheet.is_some() {
            all(&self.db, "SELECT a.*, u.full_name FROM att_sheet_approvals a LEFT JOIN users u ON u.id = a.user_id WHERE a.month = ? AND a.revoked_at IS NULL ORDER BY a.id", &[P::S(month.into())]).await
        } else { vec![] };
        let depts = if levels.iter().any(|l| l == "dept_head") { self.sheet_departments().await } else { vec![] };
        let sheet_status = sheet.as_ref().map(|s| vs(s, "status")).unwrap_or_else(|| "open".into());
        let mut out: Vec<Value> = vec![];
        let mut current: Option<String> = None;
        for k in &levels {
            let mine: Vec<&Value> = rows.iter().filter(|x| vs(x, "level") == *k).collect();
            let mut dept_list = Value::Null;
            let done;
            if k == "dept_head" {
                let mut dl = vec![];
                for d in &depts {
                    let a = mine.iter().find(|x| nf(x, "department_id") == Some(vi(d, "id")));
                    let head = nf(d, "head_user_id").filter(|h| *h != 0).or(nf(d, "deputy_user_id").filter(|h| *h != 0));
                    dl.push(json!({ "id": d["id"], "name": d["name"], "head_id": head, "head_name": self.name_of(head).await,
                        "approved_by": a.map(|x| x["full_name"].clone()), "approved_at": a.map(|x| x["created_at"].clone()), "note": a.map(|x| x["note"].clone()) }));
                }
                done = dl.iter().all(|d| !d["approved_at"].is_null());
                dept_list = json!(dl);
            } else {
                done = !mine.is_empty();
            }
            let st = if sheet.is_none() || sheet_status == "open" { "waiting" } else if done { "done" } else if current.is_some() { "waiting" } else { "current" };
            if st == "current" {
                current = Some(k.clone());
            }
            out.push(json!({ "key": k, "label": label_of(APPROVAL_LEVELS, k), "status": st,
                "approvals": mine.iter().map(|x| json!({ "user_id": x["user_id"], "full_name": x["full_name"], "department_id": x["department_id"], "note": x["note"], "created_at": x["created_at"] })).collect::<Vec<_>>(),
                "departments": dept_list }));
        }
        let mut can = json!({ "approve": false, "departments": [] });
        if let (Some(u), Some(sh), Some(cur)) = (user, &sheet, &current) {
            if vs(sh, "status") == "locked" {
                let mut dept_can = vec![];
                if cur == "dept_head" {
                    if let Some(l) = out.iter().find(|x| x["key"] == json!("dept_head")) {
                        for d in l["departments"].as_array().cloned().unwrap_or_default() {
                            if d["approved_at"].is_null() && self.can_approve_dept(u, &d).await {
                                dept_can.push(d["id"].clone());
                            }
                        }
                    }
                }
                let approve = if cur == "dept_head" { !dept_can.is_empty() } else { self.can_approve_level(u, cur, sh).await };
                can = json!({ "approve": approve, "departments": dept_can, "reject": approve });
            }
        }
        json!({ "month": month, "status": sheet_status, "levels": out, "current": current, "can": can })
    }
    pub async fn can_approve_dept(&self, u: &User, d: &Value) -> bool {
        if nf(d, "head_id") == Some(u.id) {
            return true;
        }
        if let Some(dep) = one(&self.db, "SELECT head_user_id, deputy_user_id FROM departments WHERE id = ?", &[P::I(vi(d, "id"))]).await {
            if nf(&dep, "head_user_id") == Some(u.id) || nf(&dep, "deputy_user_id") == Some(u.id) {
                return true;
            }
        }
        nf(d, "head_id").is_none() && Self::can_manage(u)
    }
    pub async fn can_approve_level(&self, u: &User, level: &str, sheet: &Value) -> bool {
        match level {
            "preparer" => nf(sheet, "locked_by") == Some(u.id) || Self::can_manage(u),
            "hcth" => Self::can_manage(u),
            "director" => self.director_id().await == Some(u.id) || u.is_admin,
            _ => false,
        }
    }
    pub async fn approvers_of(&self, month: &str) -> Vec<i64> {
        let st = self.approval_state(month, None).await;
        let Some(cur) = st["current"].as_str() else { return vec![] };
        match cur {
            "dept_head" => {
                let mut v: Vec<i64> = st["levels"].as_array().and_then(|l| l.iter().find(|x| x["key"] == json!("dept_head"))).and_then(|l| l["departments"].as_array().cloned()).unwrap_or_default()
                    .iter().filter(|d| d["approved_at"].is_null()).filter_map(|d| d["head_id"].as_i64()).collect();
                v.sort();
                v.dedup();
                v
            }
            "director" => self.director_id().await.into_iter().collect(),
            "preparer" => self.sheet_of(month).await.and_then(|s| nf(&s, "locked_by")).into_iter().collect(),
            _ => self.users_with_perm(PERM_MANAGE).await,
        }
    }

    // ── tổng hợp tháng cho module Lương ─────────────────────────────────────────────────────
    pub async fn month_summary(&self, ym: Option<&str>) -> Value {
        let (month, from, to) = Self::month_range(ym);
        let sheet = self.sheet_of(&month).await;
        let status = sheet.as_ref().map(|s| vs(s, "status")).unwrap_or_else(|| "open".into());
        if let Some(sh) = &sheet {
            if status != "open" {
                if let Ok(Value::Array(snap)) = serde_json::from_str::<Value>(&vs(sh, "snapshot")) {
                    if !snap.is_empty() && !snap[0]["payroll"].is_null() {
                        return json!({ "ym": month, "status": status, "rows": snap.iter().map(|x| x["payroll"].clone()).collect::<Vec<_>>() });
                    }
                }
            }
        }
        let users = self.active_users().await;
        json!({ "ym": month, "status": status, "rows": self.payroll_rows(&users, &month, &from, &to).await })
    }
    pub async fn payroll_rows(&self, users: &[Value], month: &str, from: &str, to: &str) -> Vec<Value> {
        let sheets = self.timesheet(users, Some(month)).await;
        let ids: Vec<i64> = users.iter().map(|u| vi(u, "id")).collect();
        let mut ots = vec![];
        if !ids.is_empty() {
            let mut ps = vec![P::S(from.into()), P::S(to.into())];
            ps.extend(ids.iter().map(|i| P::I(*i)));
            ots = all(&self.db, &format!("SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND date BETWEEN ? AND ? AND user_id IN ({})", in_list(&ids)), &ps).await;
        }
        let require_actual = self.setting_bool("ot_require_actual").await;
        let cal = self.calendar().await;
        let mut by: HashMap<i64, [f64; 6]> = HashMap::new();
        for o in &ots {
            if require_actual && vs(o, "actual_status") != "confirmed" {
                continue;
            }
            let c = self.ot_compute(o, Some(&cal)).await;
            let x = by.entry(vi(o, "user_id")).or_insert([0.0; 6]);
            x[0] += fnum(&c["pay"], "normal");
            x[1] += fnum(&c["pay"], "weekend");
            x[2] += fnum(&c["pay"], "holiday");
            x[3] += fnum(&c["pay"], "night");
            x[4] += fnum(&c, "weighted");
            x[5] += fnum(&c, "comp_hours");
        }
        sheets.iter().map(|r| {
            let s = &r["summary"];
            let o = by.get(&vi(&r["user"], "id")).copied().unwrap_or([0.0; 6]);
            json!({
                "user_id": r["user"]["id"], "standard_days": s["units_standard"], "work_days": s["units_actual"],
                "paid_leave_days": nv(round2(fnum(s, "units_leave") - fnum(s, "units_leave_unpaid"))), "unpaid_leave_days": s["units_leave_unpaid"],
                "ot_hours": { "normal": nv(round2(o[0])), "weekend": nv(round2(o[1])), "holiday": nv(round2(o[2])), "night": nv(round2(o[3])) },
                "ot_hours_weighted": nv(round2(o[4])), "late_count": fnum(s, "late_under30") + fnum(s, "late_over30"), "late_minutes": s["late_minutes"],
                "ot_comp_hours": nv(round2(o[5])), "business_days": s["units_business"], "absent_days": s["absent_days"],
                // Dòng 576/616: giờ công theo lịch ca và giờ công thực tế, cho người hưởng lương theo giờ.
                "standard_hours": s["hours_standard"], "work_hours": s["hours_actual"], "paid_leave_hours": s["hours_leave"],
            })
        }).collect()
    }
    pub async fn lateness_violations(&self, uid: i64, from: &str, to: &str) -> Vec<Value> {
        if !E::is_date(from) || !E::is_date(to) || from > to {
            return vec![];
        }
        self.compute_range(&[uid], from, to, None).await.remove(&uid).map_or(vec![], |r| E::lateness_of(&r.days))
    }

    // ── tiện ích CSDL dùng chung cho các route ──────────────────────────────────────────────
    pub async fn insert(&self, table: &str, cols: Vec<(&str, P)>) -> R<i64> {
        let names = cols.iter().map(|c| c.0).collect::<Vec<_>>().join(", ");
        let ph = vec!["?"; cols.len()].join(", ");
        let ps: Vec<P> = cols.into_iter().map(|c| c.1).collect();
        insert_id(&self.db, &format!("INSERT INTO {table} ({names}) VALUES ({ph})"), &ps).await
    }
    pub async fn update(&self, table: &str, id: i64, cols: Vec<(&str, P)>) -> R<u64> {
        let set = cols.iter().map(|c| format!("{} = ?", c.0)).collect::<Vec<_>>().join(", ");
        let mut ps: Vec<P> = cols.into_iter().map(|c| c.1).collect();
        ps.push(P::I(id));
        run(&self.db, &format!("UPDATE {table} SET {set} WHERE id = ?"), &ps).await
    }
}

/// JSON object rỗng tiện dùng.
pub fn obj() -> Map<String, Value> {
    Map::new()
}
pub fn _unused(_: &str) -> &str {
    fstr(&Value::Null, "")
}
