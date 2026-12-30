//! training — module ĐÀO TẠO – BỒI DƯỠNG. Port từ `server/modules/training/` (`service.js` + `routes.js` + `index.js`).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node: bảng `tr_*` (migration `0026_training.sql`). Đọc ngoài module: `users`,
//! `departments`, `positions`, `settings`, `files`; ghi kết quả vào `hrm_trainings` (module Hồ sơ nhân sự) khi có bảng.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `training.view` / `training.manage`; (2) per-object — học viên chỉ xem nội dung
//! khóa khi đã ghi danh, người chấm chỉ chấm khóa được phân, không tự chấm bài của mình, kế hoạch chỉ quản lý/lãnh đạo/
//! trưởng phòng xem; đáp án đúng KHÔNG gửi xuống trước khi nộp bài. Ba thực thể đăng ký (`tr_lesson`, `tr_course`,
//! `tr_plan`) — admin KHÔNG mặc nhiên vượt quyền xem tệp bài học.
//!
//! Sự kiện A3: `training.completed` (như Node) + `training.<đối tượng>.<hành động>` khi tạo/sửa/xóa. Tác vụ nền (nhắc hạn
//! 07:30, tự nộp bài hết giờ) chạy trong `routes_with`. Xuất `format=xlsx` chuyển tiếp Node. Thẻ tổng quan, tìm kiếm,
//! cổng nhân viên, bàn giao người chấm vẫn do Node (đọc chung CSDL).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod http;
mod validate;
pub use http::{entities, routes_with};

use async_trait::async_trait;
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use time::{Date, Duration, Month};

use crate::meetings::{bad, fmt_dt, local_now, now_str, today_str, ApiErr};
use crate::tables_svc::{all, count, one, pi, placeholders, ps_, vi, vs, P};

pub type R<T> = Result<T, ApiErr>;

pub const PERM_VIEW: &str = "training.view";
pub const PERM_MANAGE: &str = "training.manage";
const GRACE_SECS: i64 = 60;

pub const PLAN_STATUS: &[(&str, &str)] = &[("draft", "Đang soạn"), ("submitted", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Không duyệt")];
pub const ITEM_KINDS: &[(&str, &str)] = &[("internal", "Nội bộ (Ban tổ chức)"), ("external", "Cử đi học (đơn vị ngoài)"), ("online", "Trực tuyến")];
pub const ITEM_STATUS: &[(&str, &str)] = &[("planned", "Theo kế hoạch"), ("ongoing", "Đang thực hiện"), ("done", "Đã hoàn thành"), ("cancelled", "Hủy")];
pub const COURSE_KINDS: &[(&str, &str)] = &[("course", "Khóa học"), ("policy", "Tài liệu, quy chế cần xác nhận đã đọc")];
pub const COURSE_STATUS: &[(&str, &str)] = &[("draft", "Đang soạn"), ("published", "Đang mở"), ("archived", "Đã lưu trữ")];
pub const LESSON_KINDS: &[(&str, &str)] = &[("text", "Văn bản soạn sẵn"), ("file", "Tệp PDF, tài liệu"), ("video", "Video"), ("link", "Liên kết")];
pub const Q_TYPES: &[(&str, &str)] = &[("single", "Một đáp án"), ("multi", "Nhiều đáp án"), ("truefalse", "Đúng hoặc sai"), ("short", "Tự luận ngắn (chấm tay)")];
pub const ENR_STATUS: &[(&str, &str)] = &[("active", "Đang học"), ("completed", "Đã hoàn thành"), ("cancelled", "Đã hủy ghi danh")];
const LEGAL_BASIS: &str = "Nghị định 101/2017/NĐ-CP (sửa đổi bởi Nghị định 89/2021/NĐ-CP) về đào tạo, bồi dưỡng cán bộ, công chức, viên chức; quy định về đào tạo, bồi dưỡng viên chức tại Nghị định 259/2026/NĐ-CP (nếu áp dụng) — HCTH xác nhận văn bản hiện hành.";
const CERT_VARS: &[(&str, &str)] = &[
    ("ho_ten", "Họ và tên"), ("chuc_danh", "Chức vụ, vị trí"), ("phong", "Phòng"), ("khoa_hoc", "Tên khóa học"), ("so_gio", "Số giờ"),
    ("ket_qua", "Kết quả (điểm, đạt)"), ("ngay_hoan_thanh", "Ngày hoàn thành"), ("so_chung_nhan", "Số chứng nhận"), ("co_quan", "Tên cơ quan"),
];

pub fn lookup(t: &'static [(&'static str, &'static str)], k: &str) -> Option<&'static str> {
    t.iter().find(|(c, _)| *c == k).map(|(_, v)| *v)
}
pub fn map_of(t: &'static [(&'static str, &'static str)]) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
pub fn keys(t: &'static [(&'static str, &'static str)]) -> Vec<&'static str> {
    t.iter().map(|(k, _)| *k).collect()
}

fn default_cfg() -> Value {
    json!({ "remind_days": 3, "default_due_days": 30, "default_pass_percent": 70, "notify_manager_overdue": false, "hrm_sync": true, "cert_prefix": "CN" })
}
pub fn default_cert() -> Value {
    json!({
        "title": "GIẤY CHỨNG NHẬN", "subtitle": "Hoàn thành chương trình đào tạo, bồi dưỡng",
        "body": "Chứng nhận Ông/Bà: {{ho_ten}}\nChức vụ, vị trí: {{chuc_danh}}, {{phong}}\nĐã hoàn thành {{khoa_hoc}} ({{so_gio}} giờ) do {{co_quan}} tổ chức.\nKết quả: {{ket_qua}}.",
        "signer_title": "GIÁM ĐỐC", "signer_name": "", "place": platform_core::cau_hinh::DIA_DANH_MAC_DINH,
    })
}
pub fn const_defaults() -> (Value, Value, &'static str, Value) {
    (default_cfg(), default_cert(), LEGAL_BASIS, map_of(CERT_VARS))
}

// ── tiện ích số, ngày, JSON ──────────────────────────────────────────────────────────────────
pub fn vf(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0)
}
pub fn vo(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
pub fn vso(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).map(String::from)
}
pub fn fmt_d(s: &str) -> String {
    if s.len() >= 10 { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) } else { String::new() }
}
fn parse_d(s: &str) -> Option<Date> {
    let s = s.get(..10)?;
    Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()
}
pub fn add_days_ymd(s: &str, n: i64) -> String {
    parse_d(s).map(|d| { let x = d + Duration::days(n); format!("{:04}-{:02}-{:02}", x.year(), x.month() as u8, x.day()) }).unwrap_or_else(|| s.to_string())
}
pub fn valid_date(s: &str) -> bool {
    s.len() == 10 && parse_d(s).is_some_and(|d| format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day()) == s)
}
fn parse_j(s: Option<&str>, d: Value) -> Value {
    s.and_then(|x| serde_json::from_str::<Value>(x).ok()).filter(|v| !v.is_null()).unwrap_or(d)
}
fn round1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}
fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}
fn shuffle<T: Clone>(v: &[T]) -> Vec<T> {
    let mut a = v.to_vec();
    for i in (1..a.len()).rev() {
        let mut b = [0u8; 4];
        let _ = getrandom::fill(&mut b);
        let j = (u32::from_le_bytes(b) as usize) % (i + 1);
        a.swap(i, j);
    }
    a
}
pub(crate) async fn exec(db: &SqlitePool, sql: &str, ps: &[P]) -> R<u64> {
    crate::tables_svc::run(db, sql, ps).await.map_err(|_| (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn".to_string()))
}
pub(crate) async fn insert(db: &SqlitePool, table: &str, cols: &[(&str, P)]) -> R<i64> {
    let names = cols.iter().map(|(k, _)| *k).collect::<Vec<_>>().join(", ");
    let ps: Vec<P> = cols.iter().map(|(_, v)| v.clone()).collect();
    crate::tables_svc::insert_id(db, &format!("INSERT INTO {table} ({names}) VALUES ({})", placeholders(ps.len())), &ps)
        .await
        .map_err(|_| (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn".to_string()))
}
pub(crate) async fn update(db: &SqlitePool, table: &str, id: i64, cols: &[(&str, P)]) -> R<()> {
    if cols.is_empty() {
        return Ok(());
    }
    let sets = cols.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", ");
    let mut ps: Vec<P> = cols.iter().map(|(_, v)| v.clone()).collect();
    ps.push(P::I(id));
    exec(db, &format!("UPDATE {table} SET {sets} WHERE id = ?"), &ps).await.map(|_| ())
}

pub struct Progress {
    pub pct: i64,
    pub total: usize,
    pub before_ack: bool,
    pub best: Option<f64>,
}
pub struct Access {
    pub enrolled: bool,
    pub enrollment: Option<Value>,
    pub staff: bool,
    pub content: bool,
}

#[derive(Clone)]
pub struct TrainingService {
    pub(crate) db: SqlitePool,
    /// Sự kiện `training.completed` chờ handler phát sang Node (service không giữ cầu nối sự kiện).
    completed: std::sync::Arc<std::sync::Mutex<Vec<Value>>>,
}

impl TrainingService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db, completed: Default::default() }
    }

    pub(crate) fn take_completed(&self) -> Vec<Value> {
        self.completed.lock().map(|mut q| std::mem::take(&mut *q)).unwrap_or_default()
    }

    // ── cấu hình ──────────────────────────────────────────────────────────────────────────────
    pub async fn setting(&self, key: &str) -> Option<Value> {
        let r = one(&self.db, "SELECT value FROM settings WHERE key = ?", &[P::S(key.into())]).await?;
        let s = vs(&r, "value");
        serde_json::from_str(&s).ok().or(Some(Value::String(s)))
    }
    pub async fn set_setting(&self, key: &str, v: &Value, uid: i64) -> R<()> {
        exec(
            &self.db,
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[P::S(key.into()), P::S(v.to_string()), P::S(now_str()), P::I(uid)],
        )
        .await
        .map(|_| ())
    }
    async fn merged(&self, key: &str, def: Value) -> Value {
        let mut out = def;
        if let (Some(Value::Object(s)), Value::Object(o)) = (self.setting(key).await, &mut out) {
            o.extend(s);
        }
        out
    }
    pub async fn cfg(&self) -> Value {
        self.merged("training.config", default_cfg()).await
    }
    pub async fn cert_template(&self) -> Value {
        self.merged("training.certificate", self.default_cert_co_quan().await).await
    }
    /// Mẫu chứng nhận mặc định, ghi địa danh của cơ quan đang cài.
    pub async fn default_cert_co_quan(&self) -> Value {
        let mut d = default_cert();
        d["place"] = json!(platform_core::cau_hinh::dia_danh(&self.db, None).await);
        d
    }
    pub async fn org_name(&self) -> String {
        self.setting("org.name").await.and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH.into())
    }
    pub async fn table_exists(&self, name: &str) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(name.into())]).await > 0
    }

    // ── thông báo, nhật ký ────────────────────────────────────────────────────────────────────
    pub async fn notify(&self, to: &[i64], kind: &str, title: &str, body: Option<&str>, link: &str, entity: &str, eid: i64, actor: Option<i64>) -> usize {
        let mut seen = HashSet::new();
        let mut n = 0;
        for &t in to {
            if t == 0 || Some(t) == actor || !seen.insert(t) {
                continue;
            }
            let r = exec(
                &self.db,
                "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)",
                &[P::I(t), P::S(kind.into()), P::S(title.chars().take(300).collect()), ps_(body.map(|b| b.chars().take(1000).collect::<String>()).as_deref()), P::S(link.into()), P::S(entity.into()), P::I(eid), pi(actor), P::S(now_str())],
            )
            .await;
            if r.is_ok() {
                n += 1;
            }
        }
        n
    }
    pub async fn audit(&self, uid: i64, action: &str, entity: &str, eid: Option<i64>, summary: &str) {
        let _ = exec(
            &self.db,
            "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(uid), P::S(action.into()), P::S(entity.into()), pi(eid), P::S(summary.chars().take(500).collect()), P::S(now_str())],
        )
        .await;
    }
    pub async fn name_of(&self, id: Option<i64>) -> Option<String> {
        let i = id.filter(|i| *i != 0)?;
        one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "full_name"))
    }

    // ── tổ chức (rbac) ────────────────────────────────────────────────────────────────────────
    pub async fn director_id(&self) -> Option<i64> {
        if let Some(v) = self.setting("org.director_user_id").await {
            if let Some(i) = v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).filter(|i| *i != 0) {
                return Some(i);
            }
        }
        one(&self.db, "SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1", &[]).await.map(|r| vi(&r, "id"))
    }
    pub async fn director_ids(&self) -> Vec<i64> {
        let mut v: Vec<i64> = self.director_id().await.into_iter().collect();
        for r in all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' AND u.deleted_at IS NULL", &[]).await {
            v.push(vi(&r, "id"));
        }
        v.sort();
        v.dedup();
        v
    }
    /// Người có đúng quyền `training.manage` qua vai trò (không gồm admin '*').
    pub async fn managers(&self) -> Vec<i64> {
        all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &[P::S(PERM_MANAGE.into())])
            .await
            .iter()
            .map(|r| vi(r, "id"))
            .collect()
    }
    pub async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        let u = one(&self.db, "SELECT department_id FROM users WHERE id = ?", &[P::I(uid)]).await?;
        let mut dept = one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(vo(&u, "department_id")?)]).await;
        let mut guard = 0;
        while let Some(d) = dept {
            guard += 1;
            if guard > 20 {
                break;
            }
            if let Some(h) = vo(&d, "head_user_id").filter(|h| *h != uid && *h != 0).or_else(|| vo(&d, "deputy_user_id").filter(|h| *h != uid && *h != 0)) {
                return Some(h);
            }
            dept = match vo(&d, "parent_id") {
                Some(p) if p != 0 => one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(p)]).await,
                _ => None,
            };
        }
        None
    }
    pub async fn with_descendants(&self, ids: &[i64]) -> Vec<i64> {
        let mut set = ids.to_vec();
        let mut i = 0;
        while i < set.len() {
            for k in all(&self.db, "SELECT id FROM departments WHERE parent_id = ?", &[P::I(set[i])]).await {
                let id = vi(&k, "id");
                if !set.contains(&id) {
                    set.push(id);
                }
            }
            i += 1;
        }
        set
    }

    // ── phân quyền per-object ─────────────────────────────────────────────────────────────────
    pub fn can_manage(&self, u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub async fn is_leader(&self, u: &User) -> bool {
        if self.director_id().await == Some(u.id) {
            return true;
        }
        count(&self.db, "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'director'", &[P::I(u.id)]).await > 0
    }
    pub async fn can_decide_plan(&self, u: &User) -> bool {
        self.is_leader(u).await || u.is_admin
    }
    pub async fn can_see_plans(&self, u: &User) -> bool {
        self.can_manage(u) || self.is_leader(u).await || !u.managed_dept_ids.is_empty()
    }
    pub async fn is_grader(&self, uid: i64, cid: i64) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM tr_course_graders WHERE course_id = ? AND user_id = ?", &[P::I(cid), P::I(uid)]).await > 0
    }
    pub async fn can_grade(&self, u: &User, cid: i64) -> bool {
        self.can_manage(u) || self.is_grader(u.id, cid).await
    }
    pub async fn grader_course_ids(&self, uid: i64) -> Vec<i64> {
        all(&self.db, "SELECT course_id FROM tr_course_graders WHERE user_id = ?", &[P::I(uid)]).await.iter().map(|r| vi(r, "course_id")).collect()
    }
    pub async fn enrollment_of(&self, cid: i64, uid: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM tr_enrollments WHERE course_id = ? AND user_id = ?", &[P::I(cid), P::I(uid)]).await
    }
    pub async fn learner_access(&self, u: &User, course_id: i64) -> Access {
        let e = self.enrollment_of(course_id, u.id).await;
        let enrolled = e.as_ref().is_some_and(|x| vs(x, "status") != "cancelled");
        let staff = self.can_grade(u, course_id).await;
        Access { enrolled, enrollment: e, staff, content: enrolled || staff }
    }
    pub async fn get_course(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM tr_courses WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    pub async fn lessons(&self, cid: i64) -> Vec<Value> {
        all(&self.db, "SELECT * FROM tr_lessons WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(cid)]).await
    }
    pub async fn quizzes(&self, cid: i64) -> Vec<Value> {
        all(&self.db, "SELECT * FROM tr_quizzes WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(cid)]).await
    }
    pub async fn get_quiz(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM tr_quizzes WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    pub async fn questions(&self, qzid: i64, active_only: bool) -> Vec<Value> {
        all(&self.db, &format!("SELECT * FROM tr_questions WHERE quiz_id = ? AND deleted_at IS NULL {} ORDER BY sort_order, id", if active_only { "AND active = 1" } else { "" }), &[P::I(qzid)]).await
    }

    // ── câu hỏi ───────────────────────────────────────────────────────────────────────────────
    pub fn options_of(q: &Value) -> Vec<Value> {
        if vs(q, "type") == "truefalse" {
            return vec![json!({ "id": "true", "text": "Đúng" }), json!({ "id": "false", "text": "Sai" })];
        }
        parse_j(q.get("options").and_then(|x| x.as_str()), json!([])).as_array().cloned().unwrap_or_default()
    }
    /// Câu hỏi gửi học viên: KHÔNG có đáp án đúng, giải thích, gợi ý chấm.
    pub fn public_question(q: &Value, opt_order: &[String]) -> Value {
        let mut opts = Self::options_of(q);
        if !opt_order.is_empty() {
            let m: HashMap<String, Value> = opts.iter().map(|o| (vs(o, "id"), o.clone())).collect();
            opts = opt_order.iter().filter_map(|id| m.get(id).cloned()).collect();
        }
        let o: Vec<Value> = if vs(q, "type") == "short" { vec![] } else { opts.iter().map(|o| json!({ "id": o["id"], "text": o["text"] })).collect() };
        json!({ "id": q["id"], "type": q["type"], "text": q["text"], "points": q["points"], "options": o })
    }
    /// Chuẩn hóa đáp án: short → chuỗi; còn lại → danh sách id hợp lệ (single chỉ 1).
    pub fn norm_answer(q: &Value, a: Option<&Value>) -> Value {
        if vs(q, "type") == "short" {
            return json!(match a { Some(Value::String(s)) => s.chars().take(4000).collect::<String>(), Some(Value::Null) | None => String::new(), Some(v) => v.to_string().chars().take(4000).collect() });
        }
        let ids: HashSet<String> = Self::options_of(q).iter().map(|o| vs(o, "id")).collect();
        let arr: Vec<String> = match a {
            Some(Value::Array(v)) => v.iter().filter_map(|x| x.as_str().map(String::from).or_else(|| x.as_i64().map(|i| i.to_string()))).collect(),
            Some(Value::String(s)) if !s.is_empty() => vec![s.clone()],
            Some(Value::Bool(b)) => vec![b.to_string()],
            _ => vec![],
        };
        let mut seen = HashSet::new();
        let arr: Vec<String> = arr.into_iter().filter(|x| ids.contains(x)).filter(|x| seen.insert(x.clone())).collect();
        if vs(q, "type") == "multi" { json!(arr) } else { json!(arr.into_iter().take(1).collect::<Vec<_>>()) }
    }
    pub fn auto_score(q: &Value, ans: &Value) -> Option<f64> {
        if vs(q, "type") == "short" {
            return None;
        }
        let correct: HashSet<String> = parse_j(q.get("correct").and_then(|x| x.as_str()), json!([])).as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let given: HashSet<String> = ans.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let ok = !correct.is_empty() && correct == given;
        Some(if ok { vf(q, "points") } else { 0.0 })
    }

    // ── lượt làm bài ──────────────────────────────────────────────────────────────────────────
    pub async fn get_attempt(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM tr_attempts WHERE id = ?", &[P::I(id)]).await
    }
    async fn question_row(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM tr_questions WHERE id = ?", &[P::I(id)]).await
    }
    pub async fn draw_questions(&self, quiz: &Value) -> R<Vec<Value>> {
        let mut qs = self.questions(vi(quiz, "id"), true).await;
        if qs.is_empty() {
            return Err(bad("Bài kiểm tra chưa có câu hỏi"));
        }
        let draw = vi(quiz, "draw_count");
        if draw > 0 && (draw as usize) < qs.len() {
            qs = shuffle(&qs).into_iter().take(draw as usize).collect();
        } else if vi(quiz, "shuffle_questions") != 0 {
            qs = shuffle(&qs);
        }
        Ok(qs
            .iter()
            .map(|q| {
                let t = vs(q, "type");
                let opt: Value = if t == "short" || t == "truefalse" {
                    Value::Null
                } else {
                    let ids: Vec<String> = Self::options_of(q).iter().map(|o| vs(o, "id")).collect();
                    json!(if vi(quiz, "shuffle_options") != 0 { shuffle(&ids) } else { ids })
                };
                json!({ "id": q["id"], "opt": opt })
            })
            .collect())
    }
    /// Chấm tự động; còn tự luận chưa chấm → pending_grading. Trả các cột điểm.
    pub async fn grade_attempt(&self, att: &Value, quiz: &Value, answers: &Value, manual: &Value) -> Value {
        let drawn = parse_j(att.get("questions").and_then(|x| x.as_str()), json!([]));
        let (mut auto, mut manual_pts, mut max, mut need_manual) = (0.0, 0.0, 0.0, false);
        for d in drawn.as_array().cloned().unwrap_or_default() {
            let Some(q) = self.question_row(vi(&d, "id")).await else { continue };
            let pts = vf(&q, "points");
            max += pts;
            let key = vi(&q, "id").to_string();
            if vs(&q, "type") == "short" {
                match manual.get(&key).and_then(|v| v.as_f64()) {
                    Some(m) => manual_pts += m.min(pts),
                    None => need_manual = true,
                }
            } else {
                let a = Self::norm_answer(&q, answers.get(&key));
                auto += Self::auto_score(&q, &a).unwrap_or(0.0);
            }
        }
        let points = round2(auto + manual_pts);
        let percent = if max > 0.0 { (points / max * 1000.0).round() / 10.0 } else { 0.0 };
        json!({
            "auto_points": auto, "manual_points": manual_pts, "points": points, "max_points": max,
            "percent": if need_manual { Value::Null } else { json!(percent) },
            "passed": if need_manual { Value::Null } else { json!(if percent >= vf(quiz, "pass_percent") { 1 } else { 0 }) },
            "status": if need_manual { "pending_grading" } else { "graded" },
        })
    }
    pub async fn save_grade(&self, aid: i64, g: &Value, extra: &[(&str, P)]) -> R<()> {
        let t = now_str();
        let graded = vs(g, "status") == "graded";
        let mut cols: Vec<(&str, P)> = vec![
            ("auto_points", P::R(vf(g, "auto_points"))), ("manual_points", P::R(vf(g, "manual_points"))), ("points", P::R(vf(g, "points"))), ("max_points", P::R(vf(g, "max_points"))),
            ("percent", g.get("percent").and_then(|x| x.as_f64()).map_or(P::N, P::R)), ("passed", pi(vo(g, "passed"))), ("status", P::S(vs(g, "status"))),
            ("graded_at", if graded { P::S(t.clone()) } else { P::N }), ("updated_at", P::S(t)),
        ];
        cols.extend(extra.iter().map(|(k, v)| (*k, v.clone())));
        update(&self.db, "tr_attempts", aid, &cols).await
    }
    pub async fn submit_attempt(&self, att: &Value, answers_in: Option<&Value>, late: bool) -> R<Value> {
        let quiz = one(&self.db, "SELECT * FROM tr_quizzes WHERE id = ?", &[P::I(vi(att, "quiz_id"))]).await.unwrap_or(json!({}));
        let mut answers = parse_j(att.get("answers").and_then(|x| x.as_str()), json!({}));
        if let (Some(inp), false) = (answers_in, late) {
            let mut m = Map::new();
            for d in parse_j(att.get("questions").and_then(|x| x.as_str()), json!([])).as_array().cloned().unwrap_or_default() {
                if let Some(q) = self.question_row(vi(&d, "id")).await {
                    m.insert(vi(&q, "id").to_string(), Self::norm_answer(&q, inp.get(vi(&q, "id").to_string())));
                }
            }
            answers = Value::Object(m);
        }
        let manual = parse_j(att.get("manual_scores").and_then(|x| x.as_str()), json!({}));
        let g = self.grade_attempt(att, &quiz, &answers, &manual).await;
        let aid = vi(att, "id");
        self.save_grade(aid, &g, &[("answers", P::S(answers.to_string())), ("submitted_at", P::S(now_str()))]).await?;
        if let Some(e) = vo(att, "enrollment_id") {
            self.recompute(e).await;
        }
        if vs(&g, "status") == "pending_grading" {
            let course = self.get_course(vi(&quiz, "course_id")).await;
            let mut to: Vec<i64> = all(&self.db, "SELECT user_id FROM tr_course_graders WHERE course_id = ?", &[P::I(vi(&quiz, "course_id"))]).await.iter().map(|r| vi(r, "user_id")).collect();
            if to.is_empty() {
                to = self.managers().await;
            }
            self.notify(&to, "training.grading", &format!("Bài kiểm tra cần chấm tự luận: {}", vs(&quiz, "title")), course.as_ref().map(|c| vs(c, "title")).as_deref(), &format!("/training/grading/{aid}"), "tr_course", vi(&quiz, "course_id"), vo(att, "user_id")).await;
        }
        Ok(self.get_attempt(aid).await.unwrap_or(json!({})))
    }
    /// Quá hạn + 60 giây dung sai: nộp tự động với câu đã lưu.
    pub async fn expire_if_needed(&self, att: Value) -> Value {
        if vs(&att, "status") == "in_progress" {
            if let Some(dl) = vso(&att, "deadline_at") {
                if dl < fmt_dt(local_now() - Duration::seconds(GRACE_SECS)) {
                    return self.submit_attempt(&att, None, true).await.unwrap_or(att);
                }
            }
        }
        att
    }
    pub async fn expire_all(&self) -> usize {
        let cut = fmt_dt(local_now() - Duration::seconds(GRACE_SECS));
        let rows = all(&self.db, "SELECT * FROM tr_attempts WHERE status = 'in_progress' AND deadline_at IS NOT NULL AND deadline_at < ?", &[P::S(cut)]).await;
        for a in &rows {
            let _ = self.submit_attempt(a, None, true).await;
        }
        rows.len()
    }

    // ── tiến độ, hoàn thành ───────────────────────────────────────────────────────────────────
    pub async fn progress_of(&self, e: &Value) -> Progress {
        let cid = vi(e, "course_id");
        let Some(course) = self.get_course(cid).await else { return Progress { pct: 0, total: 0, before_ack: false, best: None } };
        let ls = self.lessons(cid).await;
        let done: HashSet<i64> = all(&self.db, "SELECT lesson_id FROM tr_lesson_done WHERE enrollment_id = ?", &[P::I(vi(e, "id"))]).await.iter().map(|r| vi(r, "lesson_id")).collect();
        let qz = self.quizzes(cid).await;
        let passed: HashSet<i64> = all(&self.db, "SELECT DISTINCT quiz_id FROM tr_attempts WHERE user_id = ? AND passed = 1", &[P::I(vi(e, "user_id"))]).await.iter().map(|r| vi(r, "quiz_id")).collect();
        let req_l: Vec<&Value> = ls.iter().filter(|l| vi(l, "required") != 0).collect();
        let pool: Vec<&Value> = if !req_l.is_empty() { req_l } else if qz.iter().any(|q| vi(q, "required") != 0) { vec![] } else { ls.iter().collect() };
        let mut items: Vec<bool> = pool.iter().map(|l| done.contains(&vi(l, "id"))).collect();
        items.extend(qz.iter().filter(|q| vi(q, "required") != 0).map(|q| passed.contains(&vi(q, "id"))));
        let before_ack = items.iter().all(|d| *d);
        if vs(&course, "kind") == "policy" {
            items.push(e.get("ack_at").is_some_and(|a| !a.is_null()));
        }
        let total = items.len();
        let pct = if total > 0 { (items.iter().filter(|d| **d).count() as f64 / total as f64 * 100.0).round() as i64 } else { 0 };
        let best = one(&self.db, "SELECT MAX(a.percent) AS m FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE q.course_id = ? AND a.user_id = ? AND a.status = 'graded'", &[P::I(cid), P::I(vi(e, "user_id"))]).await.and_then(|r| r.get("m").and_then(|x| x.as_f64()));
        Progress { pct, total, before_ack, best }
    }
    async fn next_cert_no(&self) -> String {
        let y = &today_str()[..4];
        let cfg = self.cfg().await;
        let prefix = format!("{}-{y}-", vs(&cfg, "cert_prefix").trim().to_string().pipe_default("CN"));
        let last = one(&self.db, "SELECT certificate_no FROM tr_enrollments WHERE certificate_no LIKE ? ORDER BY certificate_no DESC LIMIT 1", &[P::S(format!("{prefix}%"))]).await.map(|r| vs(&r, "certificate_no"));
        let n = last.and_then(|l| l.get(prefix.len()..).and_then(|s| s.parse::<i64>().ok())).unwrap_or(0) + 1;
        format!("{prefix}{n:04}")
    }
    /// Ghi kết quả vào hồ sơ đào tạo (`hrm_trainings`) nếu bật đồng bộ và bảng có sẵn.
    pub async fn sync_hrm(&self, e: &Value, by: Option<i64>) -> Option<i64> {
        let cfg = self.cfg().await;
        if cfg["hrm_sync"] != json!(true) || vo(e, "hrm_record_id").is_some_and(|x| x != 0) || vs(e, "status") != "completed" || !self.table_exists("hrm_trainings").await {
            return None;
        }
        let course = self.get_course(vi(e, "course_id")).await?;
        let org = self.org_name().await;
        let hours = vf(&course, "hours");
        let note = format!(
            "Ghi tự động từ module Đào tạo – Bồi dưỡng (khóa #{}{}{})",
            vi(&course, "id"),
            if hours > 0.0 { format!(", {hours} giờ") } else { String::new() },
            e.get("best_percent").and_then(|x| x.as_f64()).map(|b| format!(", kết quả {b}%")).unwrap_or_default()
        );
        let t = now_str();
        let id = insert(
            &self.db,
            "hrm_trainings",
            &[
                ("user_id", P::I(vi(e, "user_id"))), ("course", P::S(vs(&course, "title").chars().take(300).collect())), ("institution", P::S(format!("{org} (đào tạo nội bộ)").chars().take(300).collect())),
                ("from_date", ps_(vso(e, "enrolled_at").map(|s| s.chars().take(10).collect::<String>()).as_deref())), ("to_date", ps_(vso(e, "completed_at").map(|s| s.chars().take(10).collect::<String>()).as_deref())),
                ("certificate", ps_(vso(e, "certificate_no").map(|c| format!("Chứng nhận số {c}")).as_deref())), ("note", P::S(note)),
                ("created_by", pi(by)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
            ],
        )
        .await
        .ok()?;
        let _ = update(&self.db, "tr_enrollments", vi(e, "id"), &[("hrm_record_id", P::I(id))]).await;
        Some(id)
    }
    /// Tính lại tiến độ; đủ điều kiện thì hoàn thành (cấp số chứng nhận, ghi hồ sơ, thông báo).
    pub async fn recompute(&self, eid: i64) -> Option<Value> {
        let e = one(&self.db, "SELECT * FROM tr_enrollments WHERE id = ?", &[P::I(eid)]).await?;
        if vs(&e, "status") == "cancelled" {
            return Some(e);
        }
        let p = self.progress_of(&e).await;
        let mut upd: Vec<(&str, P)> = vec![("progress_pct", P::I(p.pct)), ("best_percent", p.best.map_or(P::N, P::R)), ("updated_at", P::S(now_str()))];
        let mut completed_now = false;
        if vs(&e, "status") == "active" && p.total > 0 && p.pct >= 100 {
            let course = self.get_course(vi(&e, "course_id")).await;
            upd.push(("status", P::S("completed".into())));
            upd.push(("completed_at", P::S(now_str())));
            if course.as_ref().is_some_and(|c| vi(c, "certificate") != 0) {
                upd.push(("certificate_no", P::S(self.next_cert_no().await)));
                upd.push(("certificate_at", P::S(now_str())));
            }
            completed_now = true;
        }
        let _ = update(&self.db, "tr_enrollments", eid, &upd).await;
        let fresh = one(&self.db, "SELECT * FROM tr_enrollments WHERE id = ?", &[P::I(eid)]).await;
        if completed_now {
            if let (Some(f), Some(c)) = (&fresh, self.get_course(vi(&e, "course_id")).await) {
                self.sync_hrm(f, vo(&e, "user_id")).await;
                if let Ok(mut q) = self.completed.lock() {
                    q.push(json!({ "id": vi(&e, "id"), "type": "tr_enrollment", "title": vs(&c, "title"), "actor_id": vi(&e, "user_id"), "course_id": vi(&c, "id"), "user_id": vi(&e, "user_id") }));
                }
                let cn = vso(f, "certificate_no").map(|n| format!("Chứng nhận số {n}"));
                self.notify(&[vi(&e, "user_id")], "training.completed", &format!("Bạn đã hoàn thành: {}", vs(&c, "title")), cn.as_deref(), &format!("/training/learn/{}", vi(&c, "id")), "tr_course", vi(&c, "id"), None).await;
            }
        }
        one(&self.db, "SELECT * FROM tr_enrollments WHERE id = ?", &[P::I(eid)]).await
    }

    // ── ghi danh ──────────────────────────────────────────────────────────────────────────────
    pub async fn users_for(&self, mode: &str, ids: &[i64]) -> Vec<i64> {
        let base = "SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin'";
        let (sql, ps): (String, Vec<P>) = match mode {
            "all" => (base.to_string(), vec![]),
            _ if ids.is_empty() => return vec![],
            "department" => {
                let d = self.with_descendants(ids).await;
                (format!("{base} AND department_id IN ({})", placeholders(d.len())), d.iter().map(|x| P::I(*x)).collect())
            }
            "position" => (format!("{base} AND position_id IN ({})", placeholders(ids.len())), ids.iter().map(|x| P::I(*x)).collect()),
            _ => (format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN ({})", placeholders(ids.len())), ids.iter().map(|x| P::I(*x)).collect()),
        };
        all(&self.db, &sql, &ps).await.iter().map(|r| vi(r, "id")).collect()
    }
    /// (added, reactivated, existing, ids)
    pub async fn enroll(&self, course: &Value, user_ids: &[i64], by: i64, source: &str, due_date: Option<&str>) -> (i64, i64, i64, Vec<i64>) {
        let cfg = self.cfg().await;
        let dd = vo(course, "default_due_days").filter(|d| *d > 0).or_else(|| cfg["default_due_days"].as_i64().filter(|d| *d > 0));
        let due: Option<String> = due_date.map(String::from).or_else(|| dd.map(|d| add_days_ymd(&today_str(), d)));
        let (mut added, mut react, mut existing, mut ids) = (0, 0, 0, vec![]);
        let mut seen = HashSet::new();
        let cid = vi(course, "id");
        for &uid in user_ids {
            if !seen.insert(uid) {
                continue;
            }
            let t = now_str();
            match self.enrollment_of(cid, uid).await {
                Some(e) if vs(&e, "status") != "cancelled" => existing += 1,
                Some(e) => {
                    let _ = update(&self.db, "tr_enrollments", vi(&e, "id"), &[
                        ("status", P::S("active".into())), ("source", P::S(source.into())), ("enrolled_by", P::I(by)), ("enrolled_at", P::S(t.clone())), ("due_date", ps_(due.as_deref())),
                        ("cancelled_at", P::N), ("cancelled_by", P::N), ("reminded_due", P::N), ("overdue_notified", P::N), ("updated_at", P::S(t)),
                    ]).await;
                    react += 1;
                    ids.push(uid);
                    self.recompute(vi(&e, "id")).await;
                }
                None => {
                    if let Ok(id) = insert(&self.db, "tr_enrollments", &[
                        ("course_id", P::I(cid)), ("user_id", P::I(uid)), ("source", P::S(source.into())), ("enrolled_by", P::I(by)), ("enrolled_at", P::S(t.clone())), ("due_date", ps_(due.as_deref())),
                        ("status", P::S("active".into())), ("progress_pct", P::I(0)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
                    ]).await {
                        added += 1;
                        ids.push(uid);
                        self.recompute(id).await;
                    }
                }
            }
        }
        (added, react, existing, ids)
    }

    /// Ghi danh các khóa bắt buộc theo lộ trình (chung + theo vị trí việc làm) khi một người hoàn tất hội nhập.
    pub async fn apply_paths(&self, user_id: i64, by: i64) -> usize {
        let courses = all(&self.db, "SELECT DISTINCT c.* FROM tr_paths p JOIN tr_courses c ON c.id = p.course_id AND c.deleted_at IS NULL AND c.status = 'published' \
            WHERE p.job_position_id IS NULL OR p.job_position_id = (SELECT job_position_id FROM hrm_profiles WHERE user_id = ?)", &[P::I(user_id)]).await;
        let mut n = 0;
        for c in &courses {
            let (added, again, _, ids) = self.enroll(c, &[user_id], by, "path", None).await;
            if added + again > 0 {
                self.notify(&ids, "training.enroll", &format!("Khóa bắt buộc cho người mới: {}", vs(c, "title")), None, &format!("/training/learn/{}", vi(c, "id")), "tr_course", vi(c, "id"), None).await;
                n += 1;
            }
        }
        n
    }

    // ── nhắc hạn ──────────────────────────────────────────────────────────────────────────────
    pub async fn run_reminders(&self) -> usize {
        let c = self.cfg().await;
        let td = today_str();
        let soon = add_days_ymd(&td, c["remind_days"].as_i64().unwrap_or(0));
        let mut n = 0;
        let rows = all(
            &self.db,
            "SELECT e.*, k.title FROM tr_enrollments e JOIN tr_courses k ON k.id = e.course_id AND k.deleted_at IS NULL AND k.status = 'published' JOIN users u ON u.id = e.user_id AND u.status = 'active' AND u.deleted_at IS NULL WHERE e.status = 'active' AND e.due_date IS NOT NULL",
            &[],
        )
        .await;
        for e in rows {
            let due = vs(&e, "due_date");
            let (uid, cid, eid) = (vi(&e, "user_id"), vi(&e, "course_id"), vi(&e, "id"));
            let body = format!("Hạn {}, tiến độ {}%", fmt_d(&due), vi(&e, "progress_pct"));
            let link = format!("/training/learn/{cid}");
            if due < td {
                if vso(&e, "overdue_notified").as_deref() == Some(due.as_str()) {
                    continue;
                }
                let _ = update(&self.db, "tr_enrollments", eid, &[("overdue_notified", P::S(due.clone()))]).await;
                let mut to = vec![uid];
                if c["notify_manager_overdue"] == json!(true) {
                    to.extend(self.dept_head_of(uid).await);
                }
                self.notify(&to, "training.overdue", &format!("Quá hạn hoàn thành: {}", vs(&e, "title")), Some(&body), &link, "tr_course", cid, None).await;
                n += 1;
            } else if due <= soon && vso(&e, "reminded_due").as_deref() != Some(due.as_str()) {
                let _ = update(&self.db, "tr_enrollments", eid, &[("reminded_due", P::S(due.clone()))]).await;
                self.notify(&[uid], "training.remind", &format!("Sắp đến hạn hoàn thành: {}", vs(&e, "title")), Some(&body), &link, "tr_course", cid, None).await;
                n += 1;
            }
        }
        n
    }

    /// Gieo quyền + vai trò mặc định. Idempotent.
    pub async fn seed(&self) -> Result<(), sqlx::Error> {
        for (code, name) in [
            (PERM_VIEW, "Học các khóa được ghi danh, tự ghi danh, làm bài kiểm tra, xem chứng nhận của mình"),
            (PERM_MANAGE, "Quản lý đào tạo, bồi dưỡng: kế hoạch năm, khóa học, ngân hàng câu hỏi, ghi danh, chấm, báo cáo (Phòng HCTH)"),
        ] {
            sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'training', ?)").bind(code).bind(name).execute(&self.db).await?;
        }
        for (role, perms) in [("director", vec![PERM_VIEW]), ("manager", vec![PERM_VIEW]), ("hr", vec![PERM_VIEW, PERM_MANAGE]), ("clerk", vec![PERM_VIEW]), ("staff", vec![PERM_VIEW])] {
            for p in perms {
                sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(&self.db).await?;
            }
        }
        Ok(())
    }
}

trait PipeDefault {
    fn pipe_default(self, d: &str) -> String;
}
impl PipeDefault for String {
    fn pipe_default(self, d: &str) -> String {
        if self.is_empty() { d.to_string() } else { self }
    }
}

// ── Thực thể per-object ─────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy)]
pub enum EntityKind {
    Lesson,
    Course,
    Plan,
}
pub struct TrainingEntity {
    svc: TrainingService,
    kind: EntityKind,
}
impl TrainingEntity {
    pub fn new(svc: TrainingService, kind: EntityKind) -> Self {
        Self { svc, kind }
    }
}
#[async_trait]
impl EntityAccess for TrainingEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.kind {
            EntityKind::Lesson => {
                let Some(l) = one(&self.svc.db, "SELECT course_id FROM tr_lessons WHERE id = ?", &[P::I(id)]).await else { return false };
                self.svc.get_course(vi(&l, "course_id")).await.is_some() && self.svc.learner_access(user, vi(&l, "course_id")).await.content
            }
            EntityKind::Course => match self.svc.get_course(id).await {
                Some(c) => self.svc.learner_access(user, id).await.content || (vs(&c, "status") == "published" && vi(&c, "self_enroll") != 0),
                None => false,
            },
            EntityKind::Plan => self.svc.can_see_plans(user).await,
        }
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        match self.kind {
            EntityKind::Lesson => false,
            EntityKind::Course => self.svc.get_course(id).await.is_some() && self.svc.learner_access(user, id).await.content,
            EntityKind::Plan => self.svc.can_see_plans(user).await,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.kind {
            EntityKind::Lesson | EntityKind::Plan => self.svc.can_manage(user),
            EntityKind::Course => self.svc.get_course(id).await.is_some() && self.svc.learner_access(user, id).await.content,
        }
    }
}

/// Gieo quyền + vai trò mặc định. Idempotent.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    TrainingService::new(db.clone()).seed().await
}

#[cfg(test)]
mod path_tests {
    use super::*;

    #[tokio::test]
    async fn lo_trinh_ghi_danh_dung_vi_tri_va_khong_lap() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A mẫu','active')",
            "INSERT INTO hrm_profiles (user_id, job_position_id) VALUES (1, 7)",
            "INSERT INTO tr_courses (id, title, status, created_at, updated_at) VALUES (1,'Chung','published','x','x'), (2,'Vị trí 7','published','x','x'), (3,'Vị trí 8','published','x','x'), (4,'Nháp','draft','x','x')",
            "INSERT INTO tr_paths (job_position_id, course_id, created_at) VALUES (NULL,1,'x'), (7,2,'x'), (8,3,'x'), (NULL,4,'x')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        let svc = TrainingService::new(db.clone());
        assert_eq!(svc.apply_paths(1, 1).await, 2, "khóa chung + khóa đúng vị trí");
        let ids: Vec<i64> = sqlx::query_scalar("SELECT course_id FROM tr_enrollments WHERE user_id = 1 ORDER BY course_id").fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![1, 2]);
        assert_eq!(svc.apply_paths(1, 1).await, 0, "chạy lại không ghi danh thêm");
    }
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[tokio::test]
    async fn mau_chung_nhan_ghi_dia_danh_co_quan() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let svc = TrainingService::new(db.clone());
        assert_eq!(svc.cert_template().await["place"], "Bình Quới");
        sqlx::query("INSERT INTO settings VALUES ('org.place', '\"Địa Danh Thử\"')").execute(&db).await.unwrap();
        assert_eq!(svc.cert_template().await["place"], "Địa Danh Thử");
    }
}
