//! gpmb — module BỒI THƯỜNG – GIẢI PHÓNG MẶT BẰNG. Port từ `server/modules/gpmb/` (`index.js`, `service.js`,
//! `catalogs.js`, `routes.js`; 22 tuyến).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node: 4 bảng `gpmb_cases / gpmb_owners / gpmb_case_steps / gpmb_payments`
//! (migration `0030_gpmb.sql`). Đọc ngoài module: `ipm_projects` (dự án), `departments`, `users`, `settings`, `files`,
//! `wf_jobs` / `wf_steps` (phiếu quy trình bồi thường).
//!
//! ⛔ MODULE PII (lệnh thường trực). Dữ liệu người dân = chủ sử dụng đất (họ tên, CCCD, điện thoại, địa chỉ, tờ/thửa)
//! và SỐ TIỀN bồi thường (phương án, chi trả). Quy tắc cứng, KHÔNG nới:
//!  1. **Quản trị `*` KHÔNG tự có quyền module này.** Mọi quyền kiểm bằng ĐÚNG mã (`has()` — không dùng `User::can`,
//!     vì `can` cho admin đi qua). Phải cấp `gpmb.view|manage|finance` tường minh.
//!  2. **Kiểm quyền 2 lớp:** per-request (`gpmb.*`) + per-object (phạm vi Tổ phụ trách `inScope`, thực thể `gpmb_case`
//!     trong sổ đăng ký: người xem tệp hồ sơ = cán bộ trong phạm vi Tổ HOẶC người có `gpmb.finance`; admin không vượt).
//!  3. **Lược bỏ trường nhạy cảm (stripSensitive):** CCCD/điện thoại/địa chỉ liên hệ chỉ cán bộ trong phạm vi Tổ
//!     (`canPII`); số tiền từng hồ sơ chỉ `finance` hoặc cán bộ phụ trách (`canMoney`); số tiền báo cáo tổng hợp chỉ
//!     `finance`. Người chỉ có `gpmb.view` KHÔNG thấy họ tên chủ sử dụng, địa chỉ ở danh sách và chi tiết (HCTH chốt 15/12
//!     "danh sách công khai phải lược bỏ"; bản Node `routes.js` đã sửa cho khớp).
//!     Chi tiết hồ sơ cho người không có `canPII` dựng theo DANH SÁCH CỘT CHO PHÉP (`cases::CASE_OPEN_COLS`): mọi cột khác
//!     — nhất là các ô ghi chú tự do (`note`, `assets_note`, `issue_note`, `handover_note`, `enforce_note`, `tdc_note`,
//!     `tdc_wish1..3`, `steps[].note`), nơi cán bộ hay gõ tên/CCCD/điện thoại — trả `null`; `plan_note` (hay chứa số
//!     tiền) theo `canMoney`. Cột thêm sau này mặc định bị che cho tới khi được đưa vào danh sách.
//!     Ô tìm `q` của danh sách KHÔNG được thành máy dò trường đã che: vế tìm theo họ tên/tên đường/số nhà chỉ áp cho hồ
//!     sơ mà người gọi được xem PII (`Access::pii_scope_sql`); người khác chỉ tìm theo mã hồ sơ + tờ/thửa.
//!  4. Nhật ký chỉ ghi MÃ hồ sơ; sự kiện chỉ mang mã hồ sơ; thông báo không kèm tên/CCCD/điện thoại; không tham gia
//!     tìm kiếm toàn cục. Tệp hồ sơ gắn qua API riêng (nhật ký không ghi tên tệp). Tệp đang trình ký (khóa) không xóa được.
//!
//! Đã port native (hết proxy Node): `import/template|preview|commit` (đọc/ghi .xlsx qua `docgen`), `wf-jobs`
//! (liệt kê phiếu quy trình bồi thường — lọc theo quyền xem của module Quy trình qua `WorkflowService::can_view`)
//! và `report?format=xlsx` (dựng workbook báo cáo bằng `rust_xlsxwriter`, sao y cột/tiêu đề/định dạng số của Node).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod cases;
mod config;
mod extra;

use async_trait::async_trait;
use axum::extract::{DefaultBodyLimit, Request};
use axum::middleware::{from_fn, Next};
use axum::routing::{delete, get, post, put};
use axum::{Extension, Json, Router};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::meetings::{now_str, today_str};
use crate::recruit::exec;
use crate::tables_svc::{all, count, one, placeholders, vi, vs, P};

pub(crate) use crate::recruit::R;

pub const PERM_VIEW: &str = "gpmb.view";
pub const PERM_MANAGE: &str = "gpmb.manage";
pub const PERM_FINANCE: &str = "gpmb.finance";

pub(crate) type Table = &'static [(&'static str, &'static str)];
pub(crate) const CASE_KINDS: Table = &[("household", "Hộ gia đình, cá nhân"), ("organization", "Tổ chức")];
pub(crate) const CASE_STATUS: Table = &[("open", "Đang thực hiện"), ("blocked", "Vướng mắc"), ("done", "Hoàn thành"), ("stopped", "Dừng, bảo lưu")];
pub(crate) const RECOVER_KINDS: Table = &[("full", "Thu hồi toàn phần"), ("partial", "Thu hồi một phần")];
pub(crate) const MILESTONES: Table = &[
    ("notice", "Đã có thông báo thu hồi đất"), ("kiem_dem", "Đã kiểm đếm"), ("niem_yet", "Đã niêm yết dự thảo phương án"),
    ("phe_duyet", "Đã phê duyệt phương án"), ("chi_tra", "Đã chi trả"), ("thu_hoi", "Đã có quyết định thu hồi đất"), ("ban_giao", "Đã bàn giao mặt bằng"),
];
const IPM_PHASES: Table = &[("prepare", "Chuẩn bị dự án"), ("execute", "Thực hiện dự án"), ("close", "Kết thúc xây dựng")];
const IPM_STATUSES: Table = &[("active", "Đang triển khai"), ("paused", "Tạm dừng"), ("done", "Hoàn thành"), ("cancelled", "Dừng thực hiện")];

pub(crate) fn lookup(t: Table, k: &str) -> &'static str {
    t.iter().find(|(c, _)| *c == k).map_or("", |(_, v)| *v)
}
pub(crate) fn map_of(t: Table) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}

// ── lỗi ───────────────────────────────────────────────────────────────────────────────────────
pub(crate) use crate::recruit::{bad, conflict, forbidden, not_found};

// ── danh mục, tham số (khớp catalogs.js) ──────────────────────────────────────────────────────
pub(crate) use config::{Cats, CATS};

// ── gác cổng per-request (giống cổng chung của Node `auth.js`) ─────────────────────────────────
/// `AuthUser` chỉ xét phiên; ở đây chặn thêm tài khoản hết hạn (401), tài khoản khách (403) và chưa đổi mật khẩu lần
/// đầu (403). Lỗi CSDL ⇒ chặn. Giống `delegation::gate`.
async fn gate(Extension(svc): Extension<GpmbService>, req: Request, next: Next) -> axum::response::Response {
    if let Some(uid) = req.extensions().get::<User>().map(|u| u.id) {
        let row = sqlx::query_as::<_, (Option<String>, Option<String>, Option<i64>)>("SELECT expires_at, account_type, must_change_password FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&svc.db)
            .await;
        let fail = |code: StatusCode, msg: &str| (code, Json(json!({ "error": msg }))).into_response();
        let Ok(Some((expires, kind, must_change))) = row else { return fail(StatusCode::UNAUTHORIZED, "chưa đăng nhập") };
        let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
        if expires.as_deref().and_then(|e| e.get(..10)).is_some_and(|d| Some(d) < now_str().get(..10)) {
            return fail(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn");
        }
        if kind.as_deref() == Some("guest") {
            return deny("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN");
        }
        if must_change.unwrap_or(0) != 0 {
            return deny("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD");
        }
    }
    next.run(req).await
}

// ── dịch vụ ───────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct GpmbService {
    pub(crate) db: SqlitePool,
}

/// Quyền + phạm vi của MỘT người dùng, tính một lần cho mỗi yêu cầu (tránh truy vấn lặp theo từng hồ sơ).
/// ⛔ `has()` kiểm ĐÚNG mã quyền — quản trị `*` KHÔNG tự có.
pub(crate) struct Access {
    uid: i64,
    perms: Vec<String>,
    is_admin: bool,
    restrict: bool,
    /// Tổ bồi thường mà người dùng là thành viên (kể cả Tổ con).
    pub(crate) mine: Vec<i64>,
    managed: Vec<i64>,
}

impl Access {
    pub fn has(&self, p: &str) -> bool {
        self.perms.iter().any(|x| x == p)
    }
    pub fn can_view(&self) -> bool {
        self.has(PERM_VIEW) || self.has(PERM_MANAGE) || self.has(PERM_FINANCE)
    }
    pub fn manage_any(&self) -> bool {
        self.has(PERM_MANAGE)
    }
    /// Hồ sơ trong phạm vi được cập nhật: không giới hạn Tổ, hoặc thuộc Tổ mình/Tổ mình quản lý, mình phụ trách hoặc tạo.
    pub fn in_scope(&self, c: &Value) -> bool {
        if !self.restrict || self.mine.is_empty() {
            return true;
        }
        if c.get("officer_id").and_then(Value::as_i64) == Some(self.uid) || c.get("created_by").and_then(Value::as_i64) == Some(self.uid) {
            return true;
        }
        match c.get("team_dept_id").and_then(Value::as_i64).filter(|t| *t != 0) {
            None => true,
            Some(t) => self.mine.contains(&t) || self.managed.contains(&t),
        }
    }
    pub fn can_edit(&self, c: &Value) -> bool {
        self.has(PERM_MANAGE) && self.in_scope(c)
    }
    /// CCCD, điện thoại, họ tên, địa chỉ: chỉ cán bộ bồi thường (gpmb.manage) trong phạm vi Tổ.
    pub fn can_pii(&self, c: &Value) -> bool {
        self.can_edit(c)
    }
    /// `can_pii` viết thành biểu thức SQL trên bảng `gpmb_cases` (bí danh `alias`) + tham số — để ghép vào vế tìm theo
    /// họ tên/tên đường/số nhà của danh sách (ô tìm không được dò ra trường đã che ở hồ sơ ngoài phạm vi Tổ).
    /// `None` = không được xem PII của hồ sơ nào (thiếu `gpmb.manage`). ⚠ PHẢI khớp `in_scope`; sửa một bên thì sửa
    /// cả hai (test `pii_scope_sql_matches_in_scope` đối chiếu trên CSDL trong bộ nhớ).
    pub fn pii_scope_sql(&self, alias: &str) -> Option<(String, Vec<P>)> {
        if !self.has(PERM_MANAGE) {
            return None;
        }
        if !self.restrict || self.mine.is_empty() {
            return Some(("1 = 1".into(), vec![]));
        }
        let mut teams: Vec<i64> = self.mine.iter().chain(self.managed.iter()).copied().collect();
        teams.sort_unstable();
        teams.dedup();
        let mut ps = vec![P::I(self.uid), P::I(self.uid)];
        ps.extend(teams.iter().map(|t| P::I(*t)));
        Some((
            format!(
                "({alias}.officer_id = ? OR {alias}.created_by = ? OR {alias}.team_dept_id IS NULL OR {alias}.team_dept_id = 0 OR {alias}.team_dept_id IN ({}))",
                placeholders(teams.len())
            ),
            ps,
        ))
    }
    /// Giá trị phương án, chi trả của từng hồ sơ: quyền tài chính hoặc cán bộ phụ trách trong phạm vi.
    pub fn can_money(&self, c: &Value) -> bool {
        self.has(PERM_FINANCE) || self.can_edit(c)
    }
    pub fn can_pay(&self, c: &Value) -> bool {
        self.can_money(c)
    }
    /// Số tiền trong báo cáo tổng hợp: chỉ người có quyền tài chính.
    pub fn report_money(&self) -> bool {
        self.has(PERM_FINANCE)
    }
    /// Cấu hình danh mục/tham số: cán bộ bồi thường hoặc quản trị hệ thống (không chạm dữ liệu người dân).
    pub fn can_settings(&self) -> bool {
        self.has(PERM_MANAGE) || self.is_admin
    }
}

/// Vị trí chữ số đầu như `parseInt`.
pub(crate) fn leading_int(s: &str) -> Option<i64> {
    let d: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
    d.parse().ok()
}

impl GpmbService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    // ── cấu hình (bảng settings dùng chung với Node) ──
    pub(crate) async fn setting(&self, key: &str) -> Option<Value> {
        let r = one(&self.db, "SELECT value FROM settings WHERE key = ?", &[P::S(key.into())]).await?;
        let raw = vs(&r, "value");
        serde_json::from_str(&raw).ok().or(Some(Value::String(raw)))
    }
    pub(crate) async fn set_setting(&self, key: &str, v: &Value, uid: i64) -> R<()> {
        exec(
            &self.db,
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[P::S(key.into()), P::S(v.to_string()), P::S(now_str()), P::I(uid)],
        )
        .await
        .map(|_| ())
    }
    /// Tham số module: mặc định + `gpmb.options`.
    pub(crate) async fn options(&self) -> Value {
        let mut out = config::options_default();
        if let (Some(Value::Object(x)), Value::Object(o)) = (self.setting("gpmb.options").await, &mut out) {
            o.extend(x);
        }
        out
    }
    pub(crate) async fn cats(&self) -> Cats {
        let mut m = HashMap::new();
        for d in CATS {
            let custom = match self.setting(&format!("gpmb.catalog.{}", d.key)).await {
                Some(Value::Array(a)) if !a.is_empty() => Some(a),
                _ => None,
            };
            m.insert(d.key, custom);
        }
        // Địa bàn mặc định trong mã là của một phường cụ thể: cơ quan đặt địa danh khác thì không thừa hưởng.
        if let Some(noi) = platform_core::cau_hinh::da_doi(&self.db, "org.place", platform_core::cau_hinh::DIA_DANH_MAC_DINH).await {
            for (khoa, md) in [("wards", vec![json!({ "code": "P1", "name": noi })]), ("quarters", vec![])] {
                if m.get(khoa).is_some_and(Option::is_none) {
                    m.insert(khoa, Some(md));
                }
            }
        }
        Cats::new(m)
    }
    pub(crate) async fn customized(&self, key: &str) -> bool {
        matches!(self.setting(&format!("gpmb.catalog.{key}")).await, Some(Value::Array(_)))
    }

    // ── Tổ phụ trách ──
    pub(crate) async fn team_ids(&self, opts: &Value) -> Vec<i64> {
        let from_opts: Vec<i64> = opts.get("team_dept_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).filter(|n| *n != 0).collect()).unwrap_or_default();
        if !from_opts.is_empty() {
            return from_opts;
        }
        all(&self.db, "SELECT id FROM departments WHERE deleted_at IS NULL AND code IN ('TOBT1','TOBT2','TOBT3','TOBT4') ORDER BY sort_order, id", &[]).await.iter().map(|r| vi(r, "id")).collect()
    }
    pub(crate) async fn teams(&self, opts: &Value) -> Vec<Value> {
        let ids = self.team_ids(opts).await;
        if ids.is_empty() {
            return vec![];
        }
        let ps: Vec<P> = ids.iter().map(|i| P::I(*i)).collect();
        all(&self.db, &format!("SELECT id, code, name FROM departments WHERE deleted_at IS NULL AND id IN ({}) ORDER BY sort_order, id", placeholders(ids.len())), &ps).await
    }
    /// Quyền + phạm vi của người dùng cho yêu cầu hiện tại.
    pub(crate) async fn access(&self, u: &User) -> Access {
        let opts = self.options().await;
        let restrict = opts.get("restrict_team").map_or(true, truthy);
        let mut mine = vec![];
        if let Some(d) = u.department_id {
            let ids: HashSet<i64> = self.team_ids(&opts).await.into_iter().collect();
            let tree = platform_core::scope::dept_tree(&self.db).await.unwrap_or_default();
            mine = platform_core::scope::with_descendants(&[d], &tree).into_iter().filter(|x| ids.contains(x)).collect();
            mine.sort_unstable();
        }
        Access { uid: u.id, perms: u.perms.clone(), is_admin: u.is_admin, restrict, mine, managed: u.managed_dept_ids.clone() }
    }

    // ── hồ sơ, tiến trình ──
    pub(crate) async fn get_case(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM gpmb_cases WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    /// Bước đã hoàn thành của từng hồ sơ: case_id → (step_key → ngày).
    pub(crate) async fn step_map(&self, ids: &[i64]) -> HashMap<i64, HashMap<String, String>> {
        let mut m: HashMap<i64, HashMap<String, String>> = HashMap::new();
        for part in ids.chunks(500) {
            let ps: Vec<P> = part.iter().map(|i| P::I(*i)).collect();
            for r in all(&self.db, &format!("SELECT case_id, step_key, done_date FROM gpmb_case_steps WHERE done_date IS NOT NULL AND case_id IN ({})", placeholders(part.len())), &ps).await {
                m.entry(vi(&r, "case_id")).or_default().insert(vs(&r, "step_key"), vs(&r, "done_date"));
            }
        }
        m
    }
    /// Đã chi trả của từng hồ sơ: case_id → số tiền.
    pub(crate) async fn paid_map(&self, ids: &[i64]) -> HashMap<i64, i64> {
        let mut m = HashMap::new();
        for part in ids.chunks(500) {
            let ps: Vec<P> = part.iter().map(|i| P::I(*i)).collect();
            for r in all(&self.db, &format!("SELECT case_id, SUM(amount) AS a FROM gpmb_payments WHERE deleted_at IS NULL AND case_id IN ({}) GROUP BY case_id", placeholders(part.len())), &ps).await {
                m.insert(vi(&r, "case_id"), vi(&r, "a"));
            }
        }
        m
    }
    pub(crate) async fn owners_of(&self, ids: &[i64]) -> HashMap<i64, Vec<Value>> {
        let mut m: HashMap<i64, Vec<Value>> = HashMap::new();
        for part in ids.chunks(500) {
            let ps: Vec<P> = part.iter().map(|i| P::I(*i)).collect();
            for r in all(&self.db, &format!("SELECT * FROM gpmb_owners WHERE case_id IN ({}) ORDER BY sort_order, id", placeholders(part.len())), &ps).await {
                m.entry(vi(&r, "case_id")).or_default().push(r);
            }
        }
        m
    }

    /// Dự án (ipm) — đọc thẳng bảng `ipm_projects`; None nếu module dự án chưa có bảng.
    pub(crate) async fn has_ipm(&self) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'ipm_projects'", &[]).await > 0
    }
    pub(crate) async fn project(&self, id: i64) -> Option<Value> {
        let mut p = one(&self.db, "SELECT id, code, name, phase, status, location, officer_id, department_id FROM ipm_projects WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await?;
        p["label"] = json!(format!("{}: {}", vs(&p, "code"), vs(&p, "name")));
        Some(p)
    }
    pub(crate) async fn project_exists(&self, id: i64) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM ipm_projects WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0
    }
    pub(crate) async fn projects(&self) -> Vec<Value> {
        let mut rows = all(&self.db, "SELECT id, code, name, phase, status, location FROM ipm_projects WHERE deleted_at IS NULL ORDER BY code", &[]).await;
        for p in &mut rows {
            p["label"] = json!(format!("{}: {}", vs(p, "code"), vs(p, "name")));
            p["phase_name"] = json!(lookup(IPM_PHASES, &vs(p, "phase")));
            p["status_name"] = json!(lookup(IPM_STATUSES, &vs(p, "status")));
        }
        rows
    }
    pub(crate) async fn project_codes(&self, ids: &HashSet<i64>) -> HashMap<i64, String> {
        let mut m = HashMap::new();
        if ids.is_empty() || !self.has_ipm().await {
            return m;
        }
        for p in all(&self.db, "SELECT id, code FROM ipm_projects WHERE deleted_at IS NULL", &[]).await {
            if ids.contains(&vi(&p, "id")) {
                m.insert(vi(&p, "id"), vs(&p, "code"));
            }
        }
        m
    }
    pub(crate) async fn team_name(&self, id: Option<i64>) -> String {
        match id.filter(|i| *i != 0) {
            Some(i) => one(&self.db, "SELECT name FROM departments WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    pub(crate) async fn user_name(&self, id: Option<i64>) -> String {
        match id.filter(|i| *i != 0) {
            Some(i) => one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default(),
            None => String::new(),
        }
    }

    // ── ghi phụ: nhật ký (chỉ MÃ hồ sơ), thông báo (không PII) ──
    pub(crate) async fn audit(&self, uid: i64, action: &str, entity: &str, eid: Option<i64>, summary: &str, data: Option<Value>) {
        let _ = exec(
            &self.db,
            "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)",
            &[
                P::I(uid), P::S(action.into()), P::S(entity.into()), eid.map_or(P::N, P::I),
                P::S(summary.chars().take(500).collect()), data.map_or(P::N, |d| P::S(d.to_string())), P::S(now_str()),
            ],
        )
        .await;
    }
    pub(crate) async fn notify(&self, to: i64, kind: &str, title: &str, link: &str, entity: &str, eid: i64, actor: i64) {
        if to == 0 || to == actor {
            return;
        }
        let _ = exec(
            &self.db,
            "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 0, ?, 0)",
            &[P::I(to), P::S(kind.into()), P::S(title.chars().take(300).collect()), P::S(link.into()), P::S(entity.into()), P::I(eid), P::I(actor), P::S(now_str())],
        )
        .await;
    }

    // ── gieo quyền, vai trò ──
    pub async fn seed(&self) -> Result<(), sqlx::Error> {
        let quyen_tai_chinh = ten_quyen_tai_chinh(&self.db).await;
        for (code, name) in [
            (PERM_VIEW, "Xem hồ sơ bồi thường, GPMB và báo cáo tiến độ (không kèm CCCD, điện thoại, số tiền)"),
            (PERM_MANAGE, "Cán bộ bồi thường (bộ phận bồi thường): thêm, cập nhật hồ sơ trong phạm vi Tổ phụ trách; xem CCCD, điện thoại người dân; nhập Excel"),
            (PERM_FINANCE, quyen_tai_chinh.as_str()),
        ] {
            sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'gpmb', ?)").bind(code).bind(name).execute(&self.db).await?;
        }
        // Vai trò nghiệp vụ (Node: migration 002_roles). KHÔNG gán cho `admin` — cấp quyền tường minh.
        for (code, name, desc) in [
            ("gpmb_officer", "Cán bộ bồi thường, giải phóng mặt bằng", "Hồ sơ hộ dân, tiến trình, phương án, chi trả, bàn giao mặt bằng."),
            ("ipm_finance", "Kế hoạch – Tài chính dự án", "Kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; số liệu chi trả bồi thường."),
        ] {
            sqlx::query("INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(code) DO NOTHING")
                .bind(code).bind(name).bind(desc).bind(now_str()).execute(&self.db).await?;
        }
        for (role, perms) in [
            ("director", vec![PERM_VIEW, PERM_FINANCE]),
            ("gpmb_officer", vec![PERM_VIEW, PERM_MANAGE]),
            ("ipm_finance", vec![PERM_VIEW, PERM_FINANCE]),
        ] {
            for p in perms {
                sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(&self.db).await?;
            }
        }
        Ok(())
    }
}

async fn ten_quyen_tai_chinh(db: &SqlitePool) -> String {
    let lanh_dao = platform_core::cau_hinh::ban_lanh_dao(db).await;
    format!("Số liệu tài chính bồi thường: giá trị phương án, chi trả (bộ phận kế hoạch – tài chính, {lanh_dao})")
}

pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    GpmbService::new(db.clone()).seed().await
}

/// Truthy kiểu JS cho cờ cấu hình.
pub(crate) fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

// ── tiến độ, thống kê (khớp service.js) ───────────────────────────────────────────────────────
pub(crate) fn plan_total(c: &Value) -> i64 {
    ["comp_land", "comp_assets", "comp_support", "comp_bonus"].iter().map(|k| vi(c, k)).sum()
}

/// Bước hoàn thành gần nhất, bước kế tiếp, các mốc báo cáo.
pub(crate) fn progress_of(c: &Value, done: &HashMap<String, String>, list: &[Value], paid: i64) -> Value {
    let is_done = |s: &Value| done.get(&vs(s, "code")).is_some_and(|d| !d.is_empty());
    let mut last: Option<usize> = None;
    for (i, s) in list.iter().enumerate() {
        if is_done(s) {
            last = Some(i);
        }
    }
    let mut milestones = Map::new();
    for s in list {
        let ms = vs(s, "milestone");
        if !ms.is_empty() && is_done(s) {
            milestones.insert(ms, json!(done[&vs(s, "code")]));
        }
    }
    let (pn, pd) = (vs(c, "plan_decision_no"), vs(c, "plan_decision_date"));
    if (!pn.is_empty() || !pd.is_empty()) && !milestones.contains_key("phe_duyet") {
        milestones.insert("phe_duyet".into(), if pd.is_empty() { json!(true) } else { json!(pd) });
    }
    if paid > 0 && !milestones.contains_key("chi_tra") {
        milestones.insert("chi_tra".into(), json!(true));
    }
    let hd = vs(c, "handover_date");
    if !hd.is_empty() && !milestones.contains_key("ban_giao") {
        milestones.insert("ban_giao".into(), json!(hd));
    }
    let done_count = list.iter().filter(|s| is_done(s)).count();
    let step = |i: usize| json!({ "code": vs(&list[i], "code"), "no": vs(&list[i], "no"), "name": vs(&list[i], "name") });
    let last_step = last.map(|i| {
        let mut o = step(i);
        o["date"] = json!(done[&vs(&list[i], "code")]);
        o
    });
    let next_i = last.map_or(0, |i| i + 1);
    json!({
        "last_step": last_step,
        "next_step": if next_i < list.len() { step(next_i) } else { Value::Null },
        "milestones": Value::Object(milestones),
        "done_count": done_count, "step_count": list.len(),
        "pct": if list.is_empty() { 0 } else { ((done_count as f64 / list.len() as f64) * 100.0).round() as i64 },
    })
}

/// Quá hạn chi trả: đã phê duyệt phương án, chưa chi lần nào, quá số ngày cấu hình.
pub(crate) fn payment_overdue(c: &Value, paid: i64, opts: &Value) -> bool {
    let date = vs(c, "plan_decision_date");
    if date.is_empty() || paid > 0 || vs(c, "status") == "stopped" {
        return false;
    }
    let days = opts.get("payment_days").and_then(Value::as_i64).unwrap_or(0);
    if days == 0 {
        return false;
    }
    let Some(d) = crate::recruit::parse_date(&date) else { return false };
    let Some(due) = d.checked_add(time::Duration::days(days)) else { return false };
    format!("{:04}-{:02}-{:02}", due.year(), due.month() as u8, due.day()) < today_str()
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

impl GpmbService {
    /// Thống kê tiến độ theo điều kiện — không chứa thông tin người dân.
    pub(crate) async fn stats(&self, where_sql: &str, ps: &[P]) -> Value {
        let rows = all(&self.db, &format!("SELECT * FROM gpmb_cases c WHERE c.deleted_at IS NULL AND {where_sql}"), ps).await;
        let ids: Vec<i64> = rows.iter().map(|c| vi(c, "id")).collect();
        let (sm, pm) = (self.step_map(&ids).await, self.paid_map(&ids).await);
        let list = self.cats().await.get("steps");
        let opts = self.options().await;
        let empty = HashMap::new();
        let (mut total, mut counted, mut listed, mut approved, mut paid, mut handed, mut blocked, mut recovered, mut overdue) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
        let (mut area_total, mut area_handed) = (0f64, 0f64);
        let (mut plan, mut paid_amount) = (0i64, 0i64);
        let mut by_issue: Map<String, Value> = Map::new();
        for c in &rows {
            let id = vi(c, "id");
            let p = pm.get(&id).copied().unwrap_or(0);
            let pr = progress_of(c, sm.get(&id).unwrap_or(&empty), &list, p);
            let m = &pr["milestones"];
            let has = |k: &str| m.get(k).is_some_and(|v| !v.is_null());
            total += 1;
            counted += has("kiem_dem") as i64;
            listed += has("niem_yet") as i64;
            approved += has("phe_duyet") as i64;
            paid += has("chi_tra") as i64;
            recovered += has("thu_hoi") as i64;
            handed += has("ban_giao") as i64;
            let ra = c.get("recover_area").and_then(Value::as_f64).unwrap_or(0.0);
            if vs(c, "status") == "blocked" {
                blocked += 1;
                let k = if vs(c, "issue_type").is_empty() { "KHAC".to_string() } else { vs(c, "issue_type") };
                let n = by_issue.get(&k).and_then(Value::as_i64).unwrap_or(0) + 1;
                by_issue.insert(k, json!(n));
            }
            area_total += ra;
            if has("ban_giao") {
                let ha = c.get("handover_area").and_then(Value::as_f64).unwrap_or(0.0);
                area_handed += if ha != 0.0 { ha } else if !vs(c, "handover_date").is_empty() { ra } else { 0.0 };
            }
            plan += plan_total(c);
            paid_amount += p;
            overdue += payment_overdue(c, p, &opts) as i64;
        }
        json!({
            "total": total, "counted": counted, "listed": listed, "approved": approved, "paid": paid, "handed": handed, "blocked": blocked,
            "area_total": round1(area_total), "area_handed": round1(area_handed), "plan_total": plan, "paid_amount": paid_amount,
            "recovered_decision": recovered, "overdue_payment": overdue, "by_issue": Value::Object(by_issue),
        })
    }
}

// ── thực thể per-object (sổ đăng ký) ──────────────────────────────────────────────────────────
/// `gpmb_case`: xem tệp hồ sơ = cán bộ trong phạm vi Tổ (canPII) HOẶC người có `gpmb.finance`. KHÔNG bình luận, KHÔNG
/// đính kèm qua đường chung (đính kèm qua `/api/gpmb/cases/{id}/files`). Admin KHÔNG vượt quyền.
pub struct GpmbCaseEntity(GpmbService);
impl GpmbCaseEntity {
    pub fn new(svc: GpmbService) -> Self {
        Self(svc)
    }
}
#[async_trait]
impl EntityAccess for GpmbCaseEntity {
    async fn can_view(&self, u: &User, id: i64) -> bool {
        let Some(c) = self.0.get_case(id).await else { return false };
        let a = self.0.access(u).await;
        a.can_pii(&c) || a.has(PERM_FINANCE)
    }
    async fn can_comment(&self, _u: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _u: &User, _id: i64) -> bool {
        false
    }
}
pub fn entities(svc: GpmbService) -> Vec<(&'static str, Arc<dyn EntityAccess>)> {
    vec![("gpmb_case", Arc::new(GpmbCaseEntity::new(svc)) as Arc<dyn EntityAccess>)]
}

// ── tuyến ─────────────────────────────────────────────────────────────────────────────────────
/// Gắn `merge` (KHÔNG nest) vào cổng. Tuyến tĩnh khai TRƯỚC `{id}`; `{id}` có đủ GET/PUT/DELETE để axum không trả 405.
pub fn routes_with(svc: GpmbService) -> Router<crate::AppState> {
    use cases as c;
    Router::new()
        .route("/api/gpmb/meta", get(c::meta))
        .route("/api/gpmb/cases", get(c::list_cases).post(c::create_case))
        .route("/api/gpmb/cases/{id}", get(c::get_case).put(c::update_case).delete(c::delete_case))
        .route("/api/gpmb/cases/{id}/steps/{key}", put(c::put_step))
        .route("/api/gpmb/cases/{id}/plan", put(c::put_plan))
        .route("/api/gpmb/cases/{id}/payments", post(c::add_payment))
        .route("/api/gpmb/payments/{pid}", delete(c::delete_payment))
        .route("/api/gpmb/cases/{id}/workflow", put(c::put_workflow))
        .route("/api/gpmb/cases/{id}/files", post(c::attach_files))
        .route("/api/gpmb/cases/{id}/files/{fid}", delete(c::delete_file))
        .route("/api/gpmb/wf-jobs", get(c::wf_jobs))
        // Chỉ có ở cổng Rust (xem `extra.rs`).
        .route("/api/gpmb/alerts", get(extra::alerts))
        .route("/api/gpmb/cases/export", get(extra::export))
        .route("/api/gpmb/cases/bulk", post(extra::bulk))
        .route("/api/gpmb/cases/{id}/history", get(extra::history))
        .route("/api/gpmb/cases/{id}/document", post(extra::document).layer(DefaultBodyLimit::max(5 * 1024 * 1024)))
        .route("/api/gpmb/import/template", get(c::import_template))
        // Nhập .xlsx: thân yêu cầu là JSON kèm base64 của tệp → giới hạn 2 MB mặc định của axum không đủ.
        // Node nhận tới 5 MB (express.json({ limit: '5mb' }) ở server/index.js) → đặt đúng 5 MB cho hai tuyến này.
        .route("/api/gpmb/import/preview", post(c::import_preview).layer(DefaultBodyLimit::max(5 * 1024 * 1024)))
        .route("/api/gpmb/import/commit", post(c::import_commit).layer(DefaultBodyLimit::max(5 * 1024 * 1024)))
        // Báo cáo tiến độ: JSON + xuất Excel (report?format=xlsx) đều native.
        .route("/api/gpmb/report", get(c::report))
        .route("/api/gpmb/settings", get(c::get_settings))
        .route("/api/gpmb/settings/catalogs/{key}", put(c::put_catalog).delete(c::reset_catalog))
        .route("/api/gpmb/settings/options", put(c::put_options))
        .route_layer(from_fn(gate))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(perms: &[&str], is_admin: bool, mine: Vec<i64>, restrict: bool) -> Access {
        Access { uid: 7, perms: perms.iter().map(|s| s.to_string()).collect(), is_admin, restrict, mine, managed: vec![] }
    }

    #[test]
    fn admin_wildcard_has_no_gpmb_perm() {
        // admin '*' không tự có quyền: perms chứa "*" nhưng has("gpmb.view") phải sai.
        let a = mk(&["*"], true, vec![], true);
        assert!(!a.can_view() && !a.manage_any() && !a.report_money());
        assert!(!a.can_edit(&json!({ "team_dept_id": 1 })));
        // admin vẫn sửa được cấu hình danh mục (không chạm dữ liệu người dân).
        assert!(a.can_settings());
    }

    #[test]
    fn scope_by_team() {
        let a = mk(&[PERM_MANAGE], false, vec![11], true);
        assert!(a.can_edit(&json!({ "team_dept_id": 11 })));
        assert!(!a.can_edit(&json!({ "team_dept_id": 12, "officer_id": 3, "created_by": 4 })));
        // mình phụ trách thì vào phạm vi dù khác Tổ
        assert!(a.can_edit(&json!({ "team_dept_id": 12, "officer_id": 7 })));
        // chưa phân Tổ → trong phạm vi
        assert!(a.can_edit(&json!({ "team_dept_id": null })));
        // tắt giới hạn Tổ
        assert!(mk(&[PERM_MANAGE], false, vec![11], false).can_edit(&json!({ "team_dept_id": 12 })));
        // không thuộc Tổ nào → không giới hạn
        assert!(mk(&[PERM_MANAGE], false, vec![], true).can_edit(&json!({ "team_dept_id": 12 })));
    }

    #[test]
    fn money_and_pii_gating() {
        let c = json!({ "team_dept_id": 12 });
        let fin = mk(&[PERM_VIEW, PERM_FINANCE], false, vec![], true);
        assert!(fin.can_money(&c) && fin.can_pay(&c) && !fin.can_pii(&c) && fin.report_money());
        let view = mk(&[PERM_VIEW], false, vec![], true);
        assert!(view.can_view() && !view.can_money(&c) && !view.can_pii(&c) && !view.report_money());
    }

    #[test]
    fn pii_scope_sql_shape() {
        // Không có gpmb.manage (chỉ xem / chỉ tài chính / admin `*`) → không được xem PII của hồ sơ nào.
        assert!(mk(&[PERM_VIEW], false, vec![11], true).pii_scope_sql("c").is_none());
        assert!(mk(&[PERM_VIEW, PERM_FINANCE], false, vec![], true).pii_scope_sql("c").is_none());
        assert!(mk(&["*"], true, vec![], false).pii_scope_sql("c").is_none());
        // Cán bộ không bị giới hạn Tổ → mọi hồ sơ.
        let (sql, ps) = mk(&[PERM_MANAGE], false, vec![], true).pii_scope_sql("c").unwrap();
        assert_eq!((sql.as_str(), ps.len()), ("1 = 1", 0));
        assert_eq!(mk(&[PERM_MANAGE], false, vec![11], false).pii_scope_sql("c").unwrap().0, "1 = 1");
        // Cán bộ thuộc Tổ 11, quản lý thêm Tổ 12 → 2 tham số người dùng + 2 Tổ.
        let mut a = mk(&[PERM_MANAGE], false, vec![11], true);
        a.managed = vec![12, 11];
        let (sql, ps) = a.pii_scope_sql("c").unwrap();
        assert!(sql.contains("c.officer_id = ?") && sql.contains("c.created_by = ?") && sql.contains("c.team_dept_id IN (?,?)"), "{sql}");
        assert_eq!(ps.len(), 4);
    }

    /// Biểu thức SQL phạm vi PII phải cho ĐÚNG tập hồ sơ mà `can_pii` chấp nhận (không rộng hơn, không hẹp hơn).
    #[tokio::test]
    async fn pii_scope_sql_matches_in_scope() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE gpmb_cases (id INTEGER PRIMARY KEY, team_dept_id INTEGER, officer_id INTEGER, created_by INTEGER)").execute(&db).await.unwrap();
        // (Tổ, cán bộ phụ trách, người lập): Tổ mình, Tổ khác, Tổ mình quản lý, chưa phân Tổ, Tổ = 0, mình phụ trách, mình lập.
        for (id, team, officer, by) in [
            (1, Some(11), Some(3), Some(4)), (2, Some(12), Some(3), Some(4)), (3, Some(13), None, None), (4, None, Some(3), Some(4)),
            (5, Some(0), None, Some(4)), (6, Some(12), Some(7), Some(4)), (7, Some(12), Some(3), Some(7)), (8, Some(14), None, None),
        ] {
            sqlx::query("INSERT INTO gpmb_cases (id, team_dept_id, officer_id, created_by) VALUES (?, ?, ?, ?)").bind(id).bind(team).bind(officer).bind(by).execute(&db).await.unwrap();
        }
        let rows = all(&db, "SELECT * FROM gpmb_cases c ORDER BY id", &[]).await;
        assert_eq!(rows.len(), 8);
        let mut team_mgr = mk(&[PERM_VIEW, PERM_MANAGE], false, vec![11], true);
        team_mgr.managed = vec![13];
        for a in [
            mk(&[PERM_VIEW, PERM_MANAGE], false, vec![11], true),
            team_mgr,
            mk(&[PERM_MANAGE], false, vec![11], false),
            mk(&[PERM_MANAGE], false, vec![], true),
            mk(&[PERM_VIEW, PERM_FINANCE], false, vec![11], true),
        ] {
            let want: Vec<i64> = rows.iter().filter(|c| a.can_pii(c)).map(|c| vi(c, "id")).collect();
            let got: Vec<i64> = match a.pii_scope_sql("c") {
                Some((sql, ps)) => all(&db, &format!("SELECT c.id FROM gpmb_cases c WHERE {sql} ORDER BY c.id"), &ps).await.iter().map(|r| vi(r, "id")).collect(),
                None => vec![],
            };
            assert_eq!(got, want, "perms={:?} mine={:?} restrict={}", a.perms, a.mine, a.restrict);
        }
    }

    #[test]
    fn progress_and_overdue() {
        let list = vec![json!({"code":"a","no":"1","name":"A","milestone":"kiem_dem"}), json!({"code":"b","no":"2","name":"B"})];
        let mut done = HashMap::new();
        done.insert("a".to_string(), "2026-01-02".to_string());
        let pr = progress_of(&json!({}), &done, &list, 0);
        assert_eq!(pr["pct"], 50);
        assert_eq!(pr["next_step"]["code"], "b");
        assert_eq!(pr["milestones"]["kiem_dem"], "2026-01-02");
        let pr2 = progress_of(&json!({ "plan_decision_no": "1/QĐ" }), &done, &list, 5);
        assert_eq!(pr2["milestones"]["phe_duyet"], true);
        assert_eq!(pr2["milestones"]["chi_tra"], true);
        let opts = json!({ "payment_days": 30 });
        assert!(payment_overdue(&json!({ "plan_decision_date": "2000-01-01", "status": "open" }), 0, &opts));
        assert!(!payment_overdue(&json!({ "plan_decision_date": "2000-01-01", "status": "open" }), 1, &opts));
        assert!(!payment_overdue(&json!({ "plan_decision_date": "2000-01-01", "status": "stopped" }), 0, &opts));
    }

    #[test]
    fn leading_int_like_parse_int() {
        assert_eq!(leading_int("0007abc"), Some(7));
        assert_eq!(leading_int("x1"), None);
    }
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[tokio::test]
    async fn ten_quyen_tai_chinh_theo_ban_lanh_dao() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert!(ten_quyen_tai_chinh(&db).await.ends_with("tài chính, Ban Giám đốc)"));
        sqlx::query("INSERT INTO settings VALUES ('org.leadership', '\"Ban Lãnh đạo Sở\"')").execute(&db).await.unwrap();
        assert!(ten_quyen_tai_chinh(&db).await.ends_with("tài chính, Ban Lãnh đạo Sở)"));
    }
}
