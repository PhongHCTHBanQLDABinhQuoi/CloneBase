//! Module **VĂN BẢN – VĂN THƯ** (Chương III Nghị định 30/2020/NĐ-CP) — bản port lõi sang Rust.
//!
//! Phạm vi đợt này (lane `port-docs`, worktree `module/docs`): CHỈ lõi **văn bản đến** (vào sổ →
//! trình lãnh đạo chỉ đạo → phân công xử lý → hoàn thành) và **văn bản đi** (dự thảo → ký nháy →
//! ký → cấp số (giao dịch, không trùng số/ký hiệu trong năm) → phát hành), cộng lịch sử thao tác.
//!
//! HOÃN sang đợt sau (ghi `[~]` trong HÀNG-ĐỢI, không chặn gate lõi): văn bản nội bộ
//! (`doc_internal*`), kho lưu trữ hồ sơ (`doc_archive_*`), văn bản mật (dấu chìm/tải bản gốc),
//! nhãn/trường tùy chỉnh/tìm kiếm nâng cao, giữ số, gửi thư điện tử, mẫu in, nhập Excel, CSV. Các
//! bảng tương ứng đã có đủ trong migration `0014_docs.sql` để đợt sau không phải thêm migration.
//!
//! KIỂM QUYỀN theo đúng `server/modules/docs/service.js` (Node): per-request (`docs.*` qua
//! `User::can`) + per-object (hàm `can_view_in`/`can_view_out` dưới đây — PHẦN admin KHÔNG mặc
//! nhiên vượt quyền văn bản mật; ở đây chỉ port văn bản thường nên không có nhánh "mật").

use crate::auth::{csrf_ok, err, forbid_unless, AuthUser};
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;
use time::{OffsetDateTime, UtcOffset};

pub const PERM_IN_MANAGE: &str = "docs.incoming.manage";
pub const PERM_OUT_ISSUE: &str = "docs.outgoing.issue";
pub const PERM_DIRECT: &str = "docs.direct";
pub const PERM_VIEW_ALL: &str = "docs.view_all";
pub const PERM_INT_ISSUE: &str = "docs.internal.issue";
pub const PERM_ARCHIVE: &str = "docs.archive.manage";
pub const PERM_SECRET_ORIGINAL: &str = "docs.secret.original";

const URGENCY: &[&str] = &["normal", "urgent", "very_urgent", "flash"];
const CHANNEL: &[&str] = &["qlvb", "email", "post", "direct"];
const SIGN_MODE: &[&str] = &["gd", "kt", "tl"];
/// 5 loại được Trưởng/Phó phòng HCTH ký thừa lệnh (TL.) theo điểm o khoản 2 Điều 7 QĐ 08/QĐ-BQLDA-HCTH.
const TL_TYPES: &[&str] = &["TBKL", "GM", "GGT", "GXN", "SY"];

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn bad(msg: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, &msg.into())
}

// ── Thời gian (chuỗi địa phương GMT+7, khớp now()/today() của Node) ──────────────────────────
fn local_now() -> OffsetDateTime {
    OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).expect("offset hợp lệ"))
}
pub fn now_str() -> String {
    let d = local_now();
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        d.year(),
        d.month() as u8,
        d.day(),
        d.hour(),
        d.minute(),
        d.second()
    )
}
pub fn today_str() -> String {
    now_str()[..10].to_string()
}

fn uniq_ids(v: Option<&Value>) -> Vec<i64> {
    let mut out: Vec<i64> = match v {
        Some(Value::Array(a)) => a.iter().filter_map(Value::as_i64).filter(|x| *x > 0).collect(),
        Some(Value::Number(n)) => n.as_i64().filter(|x| *x > 0).into_iter().collect(),
        _ => vec![],
    };
    out.sort_unstable();
    out.dedup();
    out
}

// ── Bản ghi ──────────────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Clone)]
pub struct InRow {
    pub id: i64,
    pub year: i64,
    pub number: i64,
    pub received_date: String,
    pub symbol: Option<String>,
    pub doc_date: Option<String>,
    pub issuer: String,
    pub type_code: Option<String>,
    pub summary: String,
    pub urgency: String,
    pub secrecy: String,
    pub pages: Option<i64>,
    pub channel: Option<String>,
    pub due_date: Option<String>,
    pub note: Option<String>,
    pub status: String,
    pub leader_id: Option<i64>,
    pub submitted_at: Option<String>,
    pub submitted_by: Option<i64>,
    pub submit_note: Option<String>,
    pub directed_by: Option<i64>,
    pub directed_at: Option<String>,
    pub main_user_id: Option<i64>,
    pub main_dept_id: Option<i64>,
    pub dept_note: Option<String>,
    pub handler_note: Option<String>,
    pub result: Option<String>,
    pub completed_at: Option<String>,
    pub completed_by: Option<i64>,
    pub reply_outgoing_id: Option<i64>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

fn in_cols() -> &'static str {
    "id, year, number, received_date, symbol, doc_date, issuer, type_code, summary, urgency, secrecy, \
     pages, channel, due_date, note, status, leader_id, submitted_at, submitted_by, submit_note, \
     directed_by, directed_at, main_user_id, main_dept_id, dept_note, handler_note, result, \
     completed_at, completed_by, reply_outgoing_id, created_by, created_at, updated_at"
}

#[derive(sqlx::FromRow, Clone)]
pub struct OutRow {
    pub id: i64,
    pub type_code: String,
    pub summary: String,
    pub dept_id: Option<i64>,
    pub drafter_id: Option<i64>,
    pub reviewer_id: Option<i64>,
    pub signer_id: Option<i64>,
    pub sign_mode: String,
    pub recipients: Option<String>,
    pub copies: Option<i64>,
    pub urgency: String,
    pub secrecy: String,
    pub reply_to_incoming_id: Option<i64>,
    pub note: Option<String>,
    pub status: String,
    pub reviewed_at: Option<String>,
    pub review_note: Option<String>,
    pub signed_at: Option<String>,
    pub returned_at: Option<String>,
    pub returned_by: Option<i64>,
    pub returned_step: Option<String>,
    pub return_reason: Option<String>,
    pub year: Option<i64>,
    pub series: Option<String>,
    pub number: Option<i64>,
    pub symbol: Option<String>,
    pub issued_date: Option<String>,
    pub issued_at: Option<String>,
    pub issued_by: Option<i64>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

fn out_cols() -> &'static str {
    "id, type_code, summary, dept_id, drafter_id, reviewer_id, signer_id, sign_mode, recipients, copies, \
     urgency, secrecy, reply_to_incoming_id, note, status, reviewed_at, review_note, signed_at, \
     returned_at, returned_by, returned_step, return_reason, year, series, number, symbol, issued_date, \
     issued_at, issued_by, created_by, created_at, updated_at"
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct DocsService {
    pub pg: PgPool,
}

impl DocsService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    pub async fn get_in(&self, id: i64) -> Result<Option<InRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM doc_incoming WHERE id = ?1 AND deleted_at IS NULL",
            in_cols()
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }
    pub async fn get_out(&self, id: i64) -> Result<Option<OutRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM doc_outgoing WHERE id = ?1 AND deleted_at IS NULL",
            out_cols()
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    async fn dept_exists(&self, id: i64) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT 1 FROM departments WHERE id = ?1 AND deleted_at IS NULL")
            .bind(id)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .is_some()
    }
    async fn dept_head_deputy(&self, id: i64) -> (Option<i64>, Option<i64>) {
        sqlx::query_as::<_, (Option<i64>, Option<i64>)>(
            "SELECT head_user_id, deputy_user_id FROM departments WHERE id = ?1 AND deleted_at IS NULL",
        )
        .bind(id)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .unwrap_or((None, None))
    }
    async fn tl_signers(&self) -> Vec<i64> {
        let code = "HCTH"; // docs.tl_dept_code — mặc định HCTH (chưa port bảng settings động)
        let (h, d) = sqlx::query_as::<_, (Option<i64>, Option<i64>)>(
            "SELECT head_user_id, deputy_user_id FROM departments WHERE code = ?1 AND deleted_at IS NULL",
        )
        .bind(code)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .unwrap_or((None, None));
        [h, d].into_iter().flatten().collect()
    }
    async fn director_id(&self) -> Option<i64> {
        sqlx::query_scalar::<_, i64>(
            "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id \
             WHERE r.code = 'director' AND u.is_active ORDER BY u.id LIMIT 1",
        )
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
    }
    async fn deputy_director_ids(&self) -> Vec<i64> {
        let director = self.director_id().await;
        let rows: Vec<i64> = sqlx::query_scalar(
            "SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id \
             WHERE r.code = 'director' AND u.is_active",
        )
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default();
        rows.into_iter().filter(|id| Some(*id) != director).collect()
    }
    async fn leaders(&self) -> Vec<i64> {
        self.users_with_exact_perm(PERM_DIRECT).await
    }
    async fn users_with_exact_perm(&self, perm: &str) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id \
             JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ?1 AND u.is_active",
        )
        .bind(perm)
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default()
    }

    /// Kiểm thẩm quyền ký (Điều 13 NĐ 30; điểm o khoản 2 Điều 7 QĐ 08/QĐ-BQLDA-HCTH).
    pub async fn check_signer(&self, type_code: &str, mode: &str, signer_id: i64) -> Result<(), Response> {
        match mode {
            "tl" => {
                if !TL_TYPES.contains(&type_code) {
                    return Err(bad(format!(
                        "\u{201c}{type_code}\u{201d} không thuộc 05 loại văn bản Trưởng phòng HCTH được ký thừa lệnh (TL.) Giám đốc"
                    )));
                }
                if !self.tl_signers().await.contains(&signer_id) {
                    return Err(bad("Ký thừa lệnh (TL.) phải do Trưởng phòng (hoặc Phó Trưởng phòng) Hành chính - Tổng hợp ký"));
                }
            }
            "kt" => {
                if !self.deputy_director_ids().await.contains(&signer_id) {
                    return Err(bad("Ký thay (KT.) Giám đốc phải là Phó Giám đốc"));
                }
            }
            _ => {
                if self.director_id().await != Some(signer_id) {
                    return Err(bad("Văn bản do Giám đốc ký: người ký phải là Giám đốc"));
                }
            }
        }
        Ok(())
    }

    // ── Quyền xem văn bản đến ──────────────────────────────────────────────────────────────
    pub async fn can_view_in(&self, user: &User, d: &InRow) -> bool {
        let uid = user.id;
        if d.created_by == Some(uid) || d.leader_id == Some(uid) || d.directed_by == Some(uid) {
            return true;
        }
        if user.can(PERM_VIEW_ALL) || user.can(PERM_IN_MANAGE) {
            return true;
        }
        let assignee: Option<i64> = sqlx::query_scalar(
            "SELECT 1 FROM doc_incoming_assignees WHERE doc_id = ?1 AND user_id = ?2 LIMIT 1",
        )
        .bind(d.id)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten();
        if assignee.is_some() {
            return true;
        }
        if let Some(dept) = user.department_id {
            let info: Option<i64> = sqlx::query_scalar(
                "SELECT 1 FROM doc_incoming_assignees WHERE doc_id = ?1 AND role = 'info' AND user_id IS NULL AND dept_id = ?2 LIMIT 1",
            )
            .bind(d.id)
            .bind(dept)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten();
            if info.is_some() {
                return true;
            }
        }
        for dept in &user.managed_dept_ids {
            let hit: Option<i64> = sqlx::query_scalar(
                "SELECT 1 FROM doc_incoming_assignees x LEFT JOIN users xu ON xu.id = x.user_id \
                 WHERE x.doc_id = ?1 AND (x.dept_id = ?2 OR xu.department_id = ?2) LIMIT 1",
            )
            .bind(d.id)
            .bind(dept)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten();
            if hit.is_some() {
                return true;
            }
        }
        false
    }
    pub fn can_manage_in(&self, user: &User) -> bool {
        user.can(PERM_IN_MANAGE)
    }
    /// Lãnh đạo chỉ đạo: có quyền `docs.direct` và là người được trình (Giám đốc chỉ đạo được mọi văn bản).
    pub async fn can_direct(&self, user: &User, d: &InRow) -> bool {
        if !user.can(PERM_DIRECT) {
            return false;
        }
        d.leader_id.is_none()
            || d.leader_id == Some(user.id)
            || Some(user.id) == self.director_id().await
            || user.is_admin
    }
    fn is_main_or_head(&self, user: &User, d: &InRow) -> bool {
        d.main_user_id == Some(user.id)
            || d.main_dept_id.is_some_and(|m| user.managed_dept_ids.contains(&m))
    }
    async fn is_assignee(&self, doc_id: i64, uid: i64, roles: &[&str]) -> bool {
        let ph: Vec<String> = roles.iter().map(|r| format!("'{r}'")).collect();
        let sql = format!(
            "SELECT 1 FROM doc_incoming_assignees WHERE doc_id = ?1 AND user_id = ?2 AND role IN ({})",
            ph.join(",")
        );
        sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql))
            .bind(doc_id)
            .bind(uid)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .is_some()
    }
    fn next_in_number_sync(&self) {}
    pub async fn next_in_number(&self, year: i64) -> i64 {
        sqlx::query_scalar::<_, Option<i64>>("SELECT MAX(number) FROM doc_incoming WHERE year = ?1")
            .bind(year)
            .fetch_one(&self.pg)
            .await
            .ok()
            .flatten()
            .unwrap_or(0)
            + 1
    }
    async fn hist(&self, kind: &str, doc_id: i64, user_id: i64, action: &str, text: &str) {
        let t: String = text.chars().take(2000).collect();
        let _ = sqlx::query(
            "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .bind(kind)
        .bind(doc_id)
        .bind(user_id)
        .bind(action)
        .bind(t)
        .bind(now_str())
        .execute(&self.pg)
        .await;
    }
    pub async fn history(&self, kind: &str, doc_id: i64) -> Vec<Value> {
        let rows: Vec<(i64, Option<i64>, Option<String>, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
            "SELECT h.id, h.user_id, u.full_name, h.action, h.text, h.created_at FROM doc_history h \
             LEFT JOIN users u ON u.id = h.user_id WHERE h.doc_kind = ?1 AND h.doc_id = ?2 ORDER BY h.id DESC",
        )
        .bind(kind)
        .bind(doc_id)
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default();
        rows.into_iter()
            .map(|(id, uid, name, action, text, at)| {
                json!({ "id": id, "user_id": uid, "user_name": name, "action": action, "text": text, "created_at": at })
            })
            .collect()
    }

    // ── Quyền xem văn bản đi ───────────────────────────────────────────────────────────────
    pub async fn can_view_out(&self, user: &User, d: &OutRow) -> bool {
        let uid = user.id;
        if [d.created_by, d.drafter_id, d.reviewer_id, d.signer_id, d.issued_by]
            .contains(&Some(uid))
        {
            return true;
        }
        if user.can(PERM_VIEW_ALL) || user.can(PERM_OUT_ISSUE) {
            return true;
        }
        if d.status == "issued" {
            let hit: Option<i64> = sqlx::query_scalar(
                "SELECT 1 FROM doc_outgoing_recipients WHERE doc_id = ?1 AND (user_id = ?2 OR dept_id = ?3) LIMIT 1",
            )
            .bind(d.id)
            .bind(uid)
            .bind(user.department_id.unwrap_or(0))
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten();
            if hit.is_some() {
                return true;
            }
        }
        if let Some(dept) = d.dept_id {
            if user.department_id == Some(dept) || user.managed_dept_ids.contains(&dept) {
                return true;
            }
        }
        false
    }
    pub fn is_drafter(&self, user: &User, d: &OutRow) -> bool {
        d.drafter_id == Some(user.id) || d.created_by == Some(user.id)
    }
    async fn watchers_out(&self, d: &OutRow) -> Vec<i64> {
        let mut v: Vec<i64> = [d.drafter_id, d.created_by, d.reviewer_id, d.signer_id, d.issued_by]
            .into_iter()
            .flatten()
            .collect();
        v.sort_unstable();
        v.dedup();
        v
    }
    fn series_for(&self, secrecy: &str) -> String {
        if secrecy != "normal" {
            "MAT".into()
        } else {
            "CHUNG".into()
        }
    }
    fn make_symbol(&self, number: i64, type_code: &str, dept_code: Option<&str>) -> String {
        let abbr = TYPE_ABBR.iter().find(|(c, _)| *c == type_code).map(|(_, a)| *a).filter(|a| !a.is_empty());
        let mut parts: Vec<&str> = vec![];
        if let Some(a) = abbr {
            parts.push(a);
        }
        parts.push("BQLDA");
        if let Some(d) = dept_code {
            if !d.is_empty() {
                parts.push(d);
            }
        }
        format!("{:02}/{}", number, parts.join("-"))
    }
    async fn dept_code(&self, id: Option<i64>) -> Option<String> {
        let id = id?;
        sqlx::query_scalar::<_, Option<String>>("SELECT code FROM departments WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .flatten()
    }
    /// Cấp số kế tiếp — PHẢI gọi trong 1 transaction (BEGIN IMMEDIATE ngầm của sqlx) để không trùng số.
    /// Số và ký hiệu văn bản đi là DUY NHẤT trong năm (khoản 1 Điều 15 NĐ 30/2020/NĐ-CP).
    async fn allocate_out_number(
        &self,
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        d: &OutRow,
        year: i64,
    ) -> Result<(String, i64, String), sqlx::Error> {
        let series = self.series_for(&d.secrecy);
        let seq: Option<i64> = sqlx::query_scalar("SELECT last_number FROM doc_number_seq WHERE year = ?1 AND series = ?2")
            .bind(year)
            .bind(&series)
            .fetch_optional(&mut **tx)
            .await?;
        let used: Option<i64> = sqlx::query_scalar("SELECT MAX(number) FROM doc_outgoing WHERE year = ?1 AND series = ?2")
            .bind(year)
            .bind(&series)
            .fetch_optional(&mut **tx)
            .await?
            .flatten();
        let dept_code = self.dept_code(d.dept_id).await;
        let mut number = seq.unwrap_or(0).max(used.unwrap_or(0)) + 1;
        let mut symbol = self.make_symbol(number, &d.type_code, dept_code.as_deref());
        loop {
            let dup: Option<i64> = sqlx::query_scalar(
                "SELECT 1 FROM doc_outgoing WHERE year = ?1 AND symbol = ?2 AND id <> ?3",
            )
            .bind(year)
            .bind(&symbol)
            .bind(d.id)
            .fetch_optional(&mut **tx)
            .await?;
            if dup.is_none() {
                break;
            }
            number += 1;
            symbol = self.make_symbol(number, &d.type_code, dept_code.as_deref());
        }
        sqlx::query(
            "INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(year, series) DO UPDATE SET last_number = excluded.last_number, updated_at = excluded.updated_at",
        )
        .bind(year)
        .bind(&series)
        .bind(number)
        .bind(now_str())
        .execute(&mut **tx)
        .await?;
        Ok((series, number, symbol))
    }
}

/// (code, viết tắt) theo Phụ lục III NĐ 30/2020/NĐ-CP — rút gọn, đủ cho cấp số văn bản đi lõi.
const TYPE_ABBR: &[(&str, &str)] = &[
    ("CV", ""), ("QD", "QĐ"), ("TB", "TB"), ("TBKL", "TB"), ("BC", "BC"), ("TTR", "TTr"),
    ("KH", "KH"), ("BB", "BB"), ("HD", "HD"), ("CTR", "CTr"), ("QC", "QC"), ("QYD", "QyĐ"),
    ("HDONG", "HĐ"), ("GM", "GM"), ("GGT", "GGT"), ("GUQ", "GUQ"), ("GNP", "GNP"), ("GXN", "GXN"),
    ("SY", "SY"), ("SL", "SL"), ("TRS", "TrS"), ("NQ", "NQ"), ("CT", "CT"), ("TC", "TC"),
    ("PA", "PA"), ("DEAN", "ĐA"), ("DUAN", "DA"), ("CD", "CĐ"), ("BGN", "BGN"), ("BTT", "BTT"),
    ("PG", "PG"), ("PC", "PC"), ("PB", "PB"),
];

// ── Thực thể per-object ("doc_incoming" / "doc_outgoing") ───────────────────────────────────
pub struct DocIncomingEntity {
    svc: DocsService,
}
impl DocIncomingEntity {
    pub fn new(svc: DocsService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for DocIncomingEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get_in(id).await.ok().flatten() {
            Some(d) => self.svc.can_view_in(user, &d).await,
            None => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Some(d) = self.svc.get_in(id).await.ok().flatten() else {
            return false;
        };
        self.svc.can_view_in(user, &d).await
            && (self.svc.can_manage_in(user) || d.created_by == Some(user.id))
    }
}

pub struct DocOutgoingEntity {
    svc: DocsService,
}
impl DocOutgoingEntity {
    pub fn new(svc: DocsService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for DocOutgoingEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get_out(id).await.ok().flatten() {
            Some(d) => self.svc.can_view_out(user, &d).await,
            None => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Some(d) = self.svc.get_out(id).await.ok().flatten() else {
            return false;
        };
        if !self.svc.can_view_out(user, &d).await {
            return false;
        }
        (self.svc.is_drafter(user, &d) && matches!(d.status.as_str(), "draft" | "returned"))
            || d.reviewer_id == Some(user.id)
            || d.signer_id == Some(user.id)
    }
}

// ── seed_perms ───────────────────────────────────────────────────────────────────────────────
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms: &[(&str, &str)] = &[
        (PERM_IN_MANAGE, "Vào sổ, trình, chuyển văn bản đến (văn thư)"),
        (PERM_OUT_ISSUE, "Cấp số, phát hành văn bản đi (văn thư)"),
        (PERM_DIRECT, "Cho ý kiến chỉ đạo, phân công xử lý văn bản đến (lãnh đạo)"),
        (PERM_VIEW_ALL, "Xem toàn bộ văn bản đến/đi (trừ văn bản mật)"),
        (PERM_INT_ISSUE, "Cấp số, ban hành văn bản nội bộ; quản lý sổ văn bản nội bộ (văn thư)"),
        (PERM_ARCHIVE, "Quản lý kho lưu trữ hồ sơ: đóng, nhận nộp lưu, cho mượn – nhận trả hồ sơ"),
        (PERM_SECRET_ORIGINAL, "Tải bản gốc (không dấu chìm) tệp văn bản mật — có ghi nhật ký"),
    ];
    for (code, desc) in perms {
        sqlx::query(
            "INSERT INTO permissions (code, module, name, description) VALUES (?1, 'docs', ?2, ?3) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(desc)
        .bind(desc)
        .execute(pg)
        .await?;
    }
    // roleDefaults (khớp server/modules/docs/index.js): director → direct+viewAll; clerk (văn thư) → đủ 6 quyền quản trị văn bản.
    let grants: &[(&str, &[&str])] = &[
        ("director", &[PERM_DIRECT, PERM_VIEW_ALL]),
        (
            "clerk",
            &[PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_VIEW_ALL, PERM_INT_ISSUE, PERM_ARCHIVE, PERM_SECRET_ORIGINAL],
        ),
    ];
    for (role_code, codes) in grants {
        for code in *codes {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, perm_code) \
                 SELECT r.id, ?1 FROM roles r WHERE r.code = ?2 ON CONFLICT DO NOTHING",
            )
            .bind(code)
            .bind(role_code)
            .execute(pg)
            .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/incoming", get(list_in).post(create_in))
        .route("/api/docs/incoming/counts", get(counts_in))
        .route("/api/docs/incoming/next-number", get(next_number_in))
        .route("/api/docs/incoming/{id}", get(detail_in).put(update_in).delete(delete_in))
        .route("/api/docs/incoming/{id}/submit", post(submit_in))
        .route("/api/docs/incoming/{id}/direct", post(direct_in))
        .route("/api/docs/incoming/{id}/complete", post(complete_in))
        .route("/api/docs/outgoing", get(list_out).post(create_out))
        .route("/api/docs/outgoing/counts", get(counts_out))
        .route("/api/docs/outgoing/{id}", get(detail_out).put(update_out).delete(delete_out))
        .route("/api/docs/outgoing/{id}/submit", post(submit_out))
        .route("/api/docs/outgoing/{id}/review", post(review_out))
        .route("/api/docs/outgoing/{id}/sign", post(sign_out))
        .route("/api/docs/outgoing/{id}/return", post(return_out))
        .route("/api/docs/outgoing/{id}/issue", post(issue_out))
}

fn require_csrf(headers: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(headers) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"))
    }
}

async fn load_in(st: &AppState, user: &User, id: i64) -> Result<InRow, Response> {
    let Some(d) = st.docs.get_in(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy văn bản đến"));
    };
    if !st.docs.can_view_in(user, &d).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem văn bản này"));
    }
    Ok(d)
}
async fn load_out(st: &AppState, user: &User, id: i64) -> Result<OutRow, Response> {
    let Some(d) = st.docs.get_out(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy văn bản đi"));
    };
    if !st.docs.can_view_out(user, &d).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem văn bản này"));
    }
    Ok(d)
}

fn in_json(d: &InRow) -> Value {
    json!({
        "id": d.id, "year": d.year, "number": d.number, "received_date": d.received_date,
        "symbol": d.symbol, "doc_date": d.doc_date, "issuer": d.issuer, "type_code": d.type_code,
        "summary": d.summary, "urgency": d.urgency, "secrecy": d.secrecy, "pages": d.pages,
        "channel": d.channel, "due_date": d.due_date, "note": d.note, "status": d.status,
        "leader_id": d.leader_id, "submitted_at": d.submitted_at, "submit_note": d.submit_note,
        "directed_by": d.directed_by, "directed_at": d.directed_at, "main_user_id": d.main_user_id,
        "main_dept_id": d.main_dept_id, "dept_note": d.dept_note, "handler_note": d.handler_note,
        "result": d.result, "completed_at": d.completed_at, "reply_outgoing_id": d.reply_outgoing_id,
        "created_by": d.created_by, "created_at": d.created_at, "updated_at": d.updated_at,
        "overdue": d.due_date.as_deref().map(|dd| dd < today_str().as_str() && matches!(d.status.as_str(), "registered" | "pending_direction" | "processing")).unwrap_or(false),
    })
}
fn out_json(d: &OutRow) -> Value {
    json!({
        "id": d.id, "type_code": d.type_code, "summary": d.summary, "dept_id": d.dept_id,
        "drafter_id": d.drafter_id, "reviewer_id": d.reviewer_id, "signer_id": d.signer_id,
        "sign_mode": d.sign_mode, "recipients": d.recipients, "copies": d.copies, "urgency": d.urgency,
        "secrecy": d.secrecy, "reply_to_incoming_id": d.reply_to_incoming_id, "note": d.note,
        "status": d.status, "reviewed_at": d.reviewed_at, "review_note": d.review_note,
        "signed_at": d.signed_at, "returned_at": d.returned_at, "return_reason": d.return_reason,
        "year": d.year, "series": d.series, "number": d.number, "symbol": d.symbol,
        "issued_date": d.issued_date, "issued_at": d.issued_at, "issued_by": d.issued_by,
        "created_by": d.created_by, "created_at": d.created_at, "updated_at": d.updated_at,
    })
}

fn str_opt(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(Value::as_str).map(str::to_string).filter(|s| !s.is_empty())
}
fn i64_opt(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(Value::as_i64)
}

// ── VĂN BẢN ĐẾN ──────────────────────────────────────────────────────────────────────────────

async fn list_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, Response> {
    let mut where_sql = vec!["i.deleted_at IS NULL".to_string()];
    let view_all = user.can(PERM_VIEW_ALL) || user.can(PERM_IN_MANAGE);
    let mut vis = vec![
        "i.created_by = ?".to_string(),
        "i.leader_id = ?".to_string(),
        "i.directed_by = ?".to_string(),
        "EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.user_id = ?)".to_string(),
    ];
    if view_all {
        vis.push("1 = 1".to_string());
    }
    where_sql.push(format!("({})", vis.join(" OR ")));
    if let Some(y) = q.get("year").and_then(|v| v.parse::<i64>().ok()) {
        where_sql.push(format!("i.year = {y}"));
    }
    if q.get("status").map(String::as_str) == Some("open") {
        where_sql.push("i.status IN ('registered','pending_direction','processing')".into());
    } else if let Some(s) = q.get("status").filter(|s| !s.is_empty()) {
        where_sql.push(format!("i.status = '{}'", s.replace('\'', "")));
    }
    let where_clause = where_sql.join(" AND ");
    let sql = format!(
        "SELECT {} FROM doc_incoming i WHERE {} ORDER BY i.year DESC, i.number DESC LIMIT 1000",
        in_cols().split(',').map(|c| format!("i.{}", c.trim())).collect::<Vec<_>>().join(", "),
        where_clause
    );
    let rows: Vec<InRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(user.id)
        .bind(user.id)
        .bind(user.id)
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    Ok(Json(rows.iter().map(in_json).collect::<Vec<_>>()).into_response())
}

async fn counts_in(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    let uid = user.id;
    let todo: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status IN ('registered','pending_direction','processing') \
         AND ((status = 'pending_direction' AND leader_id = ?1) OR (status = 'processing' AND EXISTS \
         (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = doc_incoming.id AND x.user_id = ?1 AND x.role IN ('main','collab','handler'))))",
    )
    .bind(uid)
    .fetch_one(&st.pg)
    .await
    .unwrap_or(0);
    let direct: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status = 'pending_direction' AND leader_id = ?1",
    )
    .bind(uid)
    .fetch_one(&st.pg)
    .await
    .unwrap_or(0);
    let mine: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND EXISTS \
         (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.user_id = ?1 AND x.role IN ('main','collab','handler'))",
    )
    .bind(uid)
    .fetch_one(&st.pg)
    .await
    .unwrap_or(0);
    Ok(Json(json!({ "todo": todo, "direct": direct, "mine": mine })).into_response())
}

async fn next_number_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, Response> {
    forbid_unless(&user, PERM_IN_MANAGE)?;
    let year = q.get("year").and_then(|v| v.parse::<i64>().ok()).unwrap_or_else(|| today_str()[..4].parse().unwrap_or(2026));
    let number = st.docs.next_in_number(year).await;
    Ok(Json(json!({ "year": year, "number": number })).into_response())
}

async fn create_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_IN_MANAGE)?;
    let received_date = str_opt(&b, "received_date").ok_or_else(|| bad("Thiếu ngày đến"))?;
    let issuer = str_opt(&b, "issuer").ok_or_else(|| bad("Thiếu cơ quan ban hành"))?;
    let summary = str_opt(&b, "summary").ok_or_else(|| bad("Thiếu trích yếu"))?;
    if received_date > today_str() {
        return Err(bad("Ngày đến không được sau ngày hôm nay"));
    }
    let doc_date = str_opt(&b, "doc_date");
    if let Some(dd) = &doc_date {
        if dd > &received_date {
            return Err(bad("Ngày văn bản không được sau ngày đến"));
        }
    }
    let urgency = str_opt(&b, "urgency").filter(|u| URGENCY.contains(&u.as_str())).unwrap_or_else(|| "normal".into());
    let channel = str_opt(&b, "channel").filter(|c| CHANNEL.contains(&c.as_str()));
    let type_code = str_opt(&b, "type_code").unwrap_or_else(|| "CV".into());
    let year: i64 = received_date[..4].parse().unwrap_or(0);
    let leader_id = i64_opt(&b, "leader_id");
    if let Some(lid) = leader_id {
        if !st.docs.leaders().await.contains(&lid) {
            return Err(bad("Người được trình không có quyền chỉ đạo văn bản"));
        }
    }
    let t = now_str();
    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    let number = sqlx::query_scalar::<_, Option<i64>>("SELECT MAX(number) FROM doc_incoming WHERE year = ?1")
        .bind(year)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ise())?
        .unwrap_or(0)
        + 1;
    let status = if leader_id.is_some() { "pending_direction" } else { "registered" };
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO doc_incoming (year, number, received_date, symbol, doc_date, issuer, type_code, summary, urgency, \
         secrecy, pages, channel, due_date, note, status, leader_id, submitted_at, submitted_by, submit_note, \
         created_by, created_at, updated_at) \
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'normal',?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21) RETURNING id",
    )
    .bind(year)
    .bind(number)
    .bind(&received_date)
    .bind(str_opt(&b, "symbol"))
    .bind(&doc_date)
    .bind(&issuer)
    .bind(&type_code)
    .bind(&summary)
    .bind(&urgency)
    .bind(i64_opt(&b, "pages"))
    .bind(&channel)
    .bind(str_opt(&b, "due_date"))
    .bind(str_opt(&b, "note"))
    .bind(status)
    .bind(leader_id)
    .bind(if leader_id.is_some() { Some(t.clone()) } else { None })
    .bind(if leader_id.is_some() { Some(user.id) } else { None })
    .bind(str_opt(&b, "submit_note"))
    .bind(user.id)
    .bind(&t)
    .bind(&t)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ise())?;
    sqlx::query(
        "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES ('in', ?1, ?2, 'register', ?3, ?4)",
    )
    .bind(id)
    .bind(user.id)
    .bind(format!("vào sổ văn bản đến số {number}/{year}"))
    .bind(&t)
    .execute(&mut *tx)
    .await
    .map_err(|_| ise())?;
    if leader_id.is_some() {
        sqlx::query(
            "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES ('in', ?1, ?2, 'submit', 'trình lãnh đạo cho ý kiến chỉ đạo', ?3)",
        )
        .bind(id)
        .bind(user.id)
        .bind(&t)
        .execute(&mut *tx)
        .await
        .map_err(|_| ise())?;
    }
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "id": id, "number": number, "year": year })).into_response())
}

async fn detail_in(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>) -> Result<Response, Response> {
    let d = load_in(&st, &user, id).await?;
    let assignees: Vec<(i64, Option<i64>, Option<i64>, String, Option<String>)> = sqlx::query_as(
        "SELECT x.id, x.user_id, x.dept_id, x.role, x.note FROM doc_incoming_assignees x WHERE x.doc_id = ?1 \
         ORDER BY CASE x.role WHEN 'main' THEN 0 WHEN 'collab' THEN 1 WHEN 'handler' THEN 2 ELSE 3 END, x.id",
    )
    .bind(id)
    .fetch_all(&st.pg)
    .await
    .unwrap_or_default();
    let history = st.docs.history("in", id).await;
    let manage = st.docs.can_manage_in(&user);
    let direct = st.docs.can_direct(&user, &d).await;
    let assignee = st.docs.is_assignee(id, user.id, &["main", "collab", "handler"]).await;
    let main_or_head = st.docs.is_main_or_head(&user, &d);
    let mut full = in_json(&d);
    full["assignees"] = json!(assignees
        .into_iter()
        .map(|(aid, uid, did, role, note)| json!({ "id": aid, "user_id": uid, "dept_id": did, "role": role, "note": note }))
        .collect::<Vec<_>>());
    full["history"] = json!(history);
    full["perm"] = json!({
        "manage": manage, "direct": direct,
        "edit": manage && d.status != "done",
        "remove": manage && d.status == "registered",
        "submit": manage && matches!(d.status.as_str(), "registered" | "pending_direction"),
        "do_direct": direct && matches!(d.status.as_str(), "registered" | "pending_direction"),
        "forward": manage || direct || main_or_head || d.leader_id == Some(user.id),
        "complete": d.status == "processing" && (main_or_head || assignee || manage || direct),
        "reopen": matches!(d.status.as_str(), "done" | "archived") && (manage || direct),
    });
    sqlx::query("UPDATE doc_incoming_assignees SET read_at = ?1 WHERE doc_id = ?2 AND user_id = ?3 AND read_at IS NULL")
        .bind(now_str())
        .bind(id)
        .bind(user.id)
        .execute(&st.pg)
        .await
        .ok();
    Ok(Json(full).into_response())
}

async fn update_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_in(&st, &user, id).await?;
    if !st.docs.can_manage_in(&user) {
        return Err(err(StatusCode::FORBIDDEN, "Chỉ văn thư được sửa thông tin vào sổ"));
    }
    if d.status == "done" {
        return Err(bad("Văn bản đã xử lý xong, không sửa thông tin vào sổ"));
    }
    let summary = str_opt(&b, "summary").unwrap_or(d.summary.clone());
    let issuer = str_opt(&b, "issuer").unwrap_or(d.issuer.clone());
    let note = str_opt(&b, "note").or(d.note.clone());
    let due_date = str_opt(&b, "due_date").or(d.due_date.clone());
    sqlx::query("UPDATE doc_incoming SET summary = ?1, issuer = ?2, note = ?3, due_date = ?4, updated_at = ?5 WHERE id = ?6")
        .bind(&summary)
        .bind(&issuer)
        .bind(&note)
        .bind(&due_date)
        .bind(now_str())
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.docs.hist("in", id, user.id, "update", "sửa thông tin vào sổ").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn delete_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_in(&st, &user, id).await?;
    if !st.docs.can_manage_in(&user) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền"));
    }
    if d.status != "registered" {
        return Err(bad("Chỉ xóa được văn bản vừa vào sổ, chưa trình/chuyển"));
    }
    let reason = str_opt(&b, "reason").ok_or_else(|| bad("Thiếu lý do xóa"))?;
    sqlx::query("UPDATE doc_incoming SET deleted_at = ?1 WHERE id = ?2").bind(now_str()).bind(id).execute(&st.pg).await.map_err(|_| ise())?;
    st.docs.hist("in", id, user.id, "delete", &format!("xóa khỏi sổ: {reason}")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn submit_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_in(&st, &user, id).await?;
    if !st.docs.can_manage_in(&user) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền"));
    }
    if !matches!(d.status.as_str(), "registered" | "pending_direction") {
        return Err(bad("Văn bản đã xử lý, không trình lại được"));
    }
    let leader_id = i64_opt(&b, "leader_id").ok_or_else(|| bad("Thiếu người được trình"))?;
    if !st.docs.leaders().await.contains(&leader_id) {
        return Err(bad("Người được trình không có quyền chỉ đạo văn bản"));
    }
    let note = str_opt(&b, "note");
    sqlx::query(
        "UPDATE doc_incoming SET status = 'pending_direction', leader_id = ?1, submitted_at = ?2, submitted_by = ?3, submit_note = ?4, updated_at = ?2 WHERE id = ?5",
    )
    .bind(leader_id)
    .bind(now_str())
    .bind(user.id)
    .bind(&note)
    .bind(id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.docs.hist("in", id, user.id, "submit", "trình lãnh đạo cho ý kiến chỉ đạo").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Chỉ đạo + phân công xử lý (chủ trì/phối hợp/cá nhân giải quyết) → `processing`.
async fn direct_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_in(&st, &user, id).await?;
    if !st.docs.can_direct(&user, &d).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ lãnh đạo được trình mới cho ý kiến chỉ đạo"));
    }
    if !matches!(d.status.as_str(), "registered" | "pending_direction") {
        return Err(bad("Văn bản không ở trạng thái chờ chỉ đạo"));
    }
    let main_user_id = i64_opt(&b, "main_user_id");
    let main_dept_id = i64_opt(&b, "main_dept_id");
    let due_date = str_opt(&b, "due_date").or(d.due_date.clone());
    let note = str_opt(&b, "note");
    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    sqlx::query(
        "UPDATE doc_incoming SET status = 'processing', directed_by = ?1, directed_at = ?2, main_user_id = ?3, main_dept_id = ?4, due_date = ?5, dept_note = ?6, updated_at = ?2 WHERE id = ?7",
    )
    .bind(user.id)
    .bind(now_str())
    .bind(main_user_id)
    .bind(main_dept_id)
    .bind(&due_date)
    .bind(&note)
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|_| ise())?;
    if let Some(uid) = main_user_id {
        sqlx::query(
            "INSERT INTO doc_incoming_assignees (doc_id, user_id, role, assigned_by, assigned_at) VALUES (?1, ?2, 'main', ?3, ?4)",
        )
        .bind(id)
        .bind(uid)
        .bind(user.id)
        .bind(now_str())
        .execute(&mut *tx)
        .await
        .map_err(|_| ise())?;
    }
    for cid in uniq_ids(b.get("collab_ids")) {
        sqlx::query(
            "INSERT INTO doc_incoming_assignees (doc_id, user_id, role, assigned_by, assigned_at) VALUES (?1, ?2, 'collab', ?3, ?4)",
        )
        .bind(id)
        .bind(cid)
        .bind(user.id)
        .bind(now_str())
        .execute(&mut *tx)
        .await
        .map_err(|_| ise())?;
    }
    sqlx::query(
        "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES ('in', ?1, ?2, 'direct', 'chỉ đạo, phân công xử lý', ?3)",
    )
    .bind(id)
    .bind(user.id)
    .bind(now_str())
    .execute(&mut *tx)
    .await
    .map_err(|_| ise())?;
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn complete_in(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_in(&st, &user, id).await?;
    let manage = st.docs.can_manage_in(&user);
    let direct = st.docs.can_direct(&user, &d).await;
    let main_or_head = st.docs.is_main_or_head(&user, &d);
    let assignee = st.docs.is_assignee(id, user.id, &["main", "handler"]).await;
    if d.status != "processing" || !(main_or_head || assignee || manage || direct) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền hoàn thành xử lý văn bản này"));
    }
    let result = str_opt(&b, "result").ok_or_else(|| bad("Thiếu kết quả xử lý"))?;
    sqlx::query("UPDATE doc_incoming SET status = 'done', result = ?1, completed_at = ?2, completed_by = ?3, updated_at = ?2 WHERE id = ?4")
        .bind(&result)
        .bind(now_str())
        .bind(user.id)
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.docs.hist("in", id, user.id, "complete", &format!("hoàn thành xử lý: {result}")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── VĂN BẢN ĐI ───────────────────────────────────────────────────────────────────────────────

async fn list_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, Response> {
    let view_all = user.can(PERM_VIEW_ALL) || user.can(PERM_OUT_ISSUE);
    let mut where_sql = vec!["o.deleted_at IS NULL".to_string()];
    let mut vis = vec![
        "o.created_by = ?".to_string(),
        "o.drafter_id = ?".to_string(),
        "o.reviewer_id = ?".to_string(),
        "o.signer_id = ?".to_string(),
    ];
    if view_all {
        vis.push("1 = 1".to_string());
    }
    where_sql.push(format!("({})", vis.join(" OR ")));
    if let Some(s) = q.get("status").filter(|s| !s.is_empty() && s.as_str() != "open") {
        where_sql.push(format!("o.status = '{}'", s.replace('\'', "")));
    } else if q.get("status").map(String::as_str) == Some("open") {
        where_sql.push("o.status IN ('draft','reviewing','signing','signed','returned')".into());
    }
    let where_clause = where_sql.join(" AND ");
    let sql = format!(
        "SELECT {} FROM doc_outgoing o WHERE {} ORDER BY o.id DESC LIMIT 1000",
        out_cols().split(',').map(|c| format!("o.{}", c.trim())).collect::<Vec<_>>().join(", "),
        where_clause
    );
    let rows: Vec<OutRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(user.id)
        .bind(user.id)
        .bind(user.id)
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    Ok(Json(rows.iter().map(out_json).collect::<Vec<_>>()).into_response())
}

async fn counts_out(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    let uid = user.id;
    let review: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status = 'reviewing' AND reviewer_id = ?1")
        .bind(uid)
        .fetch_one(&st.pg)
        .await
        .unwrap_or(0);
    let sign: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status = 'signing' AND signer_id = ?1")
        .bind(uid)
        .fetch_one(&st.pg)
        .await
        .unwrap_or(0);
    let issue: i64 = if user.can(PERM_OUT_ISSUE) {
        sqlx::query_scalar("SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status = 'signed'").fetch_one(&st.pg).await.unwrap_or(0)
    } else {
        0
    };
    Ok(Json(json!({ "review": review, "sign": sign, "issue": issue })).into_response())
}

async fn create_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let type_code = str_opt(&b, "type_code").ok_or_else(|| bad("Thiếu loại văn bản"))?;
    let summary = str_opt(&b, "summary").ok_or_else(|| bad("Thiếu trích yếu"))?;
    let dept_id = i64_opt(&b, "dept_id").ok_or_else(|| bad("Thiếu phòng soạn thảo"))?;
    let signer_id = i64_opt(&b, "signer_id").ok_or_else(|| bad("Thiếu người ký"))?;
    let sign_mode = str_opt(&b, "sign_mode").filter(|m| SIGN_MODE.contains(&m.as_str())).ok_or_else(|| bad("Thiếu hình thức ký"))?;
    if !st.docs.dept_exists(dept_id).await {
        return Err(bad("Phòng soạn thảo không hợp lệ"));
    }
    st.docs.check_signer(&type_code, &sign_mode, signer_id).await?;
    let urgency = str_opt(&b, "urgency").filter(|u| URGENCY.contains(&u.as_str())).unwrap_or_else(|| "normal".into());
    let reviewer_id = {
        let rv = i64_opt(&b, "reviewer_id");
        let rv = if b.get("reviewer_id").is_some() { rv } else {
            let (head, _) = st.docs.dept_head_deputy(dept_id).await;
            head
        };
        rv.filter(|r| *r != user.id && Some(*r) != Some(signer_id))
    };
    let t = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO doc_outgoing (type_code, summary, dept_id, drafter_id, reviewer_id, signer_id, sign_mode, recipients, \
         copies, urgency, secrecy, reply_to_incoming_id, note, status, created_by, created_at, updated_at) \
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'normal',?11,?12,'draft',?4,?13,?13) RETURNING id",
    )
    .bind(&type_code)
    .bind(&summary)
    .bind(dept_id)
    .bind(user.id)
    .bind(reviewer_id)
    .bind(signer_id)
    .bind(&sign_mode)
    .bind(str_opt(&b, "recipients"))
    .bind(i64_opt(&b, "copies"))
    .bind(&urgency)
    .bind(i64_opt(&b, "reply_to_incoming_id"))
    .bind(str_opt(&b, "note"))
    .bind(&t)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.docs.hist("out", id, user.id, "create", "tạo dự thảo").await;
    Ok(Json(json!({ "id": id, "status": "draft" })).into_response())
}

async fn detail_out(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>) -> Result<Response, Response> {
    let d = load_out(&st, &user, id).await?;
    let history = st.docs.history("out", id).await;
    let drafter = st.docs.is_drafter(&user, &d);
    let issue = user.can(PERM_OUT_ISSUE);
    let mut full = out_json(&d);
    full["history"] = json!(history);
    full["perm"] = json!({
        "edit": (drafter && matches!(d.status.as_str(), "draft" | "returned")) || (issue && d.status == "signed"),
        "remove": drafter && matches!(d.status.as_str(), "draft" | "returned"),
        "submit": drafter && matches!(d.status.as_str(), "draft" | "returned"),
        "review": d.status == "reviewing" && (d.reviewer_id == Some(user.id) || user.is_admin),
        "sign": d.status == "signing" && d.signer_id == Some(user.id),
        "return_back": (d.status == "reviewing" && (d.reviewer_id == Some(user.id) || user.is_admin))
            || (d.status == "signing" && d.signer_id == Some(user.id))
            || (d.status == "signed" && issue),
        "issue": d.status == "signed" && issue,
    });
    Ok(Json(full).into_response())
}

async fn update_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if !(st.docs.is_drafter(&user, &d) && matches!(d.status.as_str(), "draft" | "returned")) {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người soạn được sửa dự thảo/khi bị trả lại"));
    }
    let summary = str_opt(&b, "summary").unwrap_or(d.summary.clone());
    let note = str_opt(&b, "note").or(d.note.clone());
    let recipients = str_opt(&b, "recipients").or(d.recipients.clone());
    sqlx::query("UPDATE doc_outgoing SET summary = ?1, note = ?2, recipients = ?3, updated_at = ?4 WHERE id = ?5")
        .bind(&summary)
        .bind(&note)
        .bind(&recipients)
        .bind(now_str())
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.docs.hist("out", id, user.id, "update", "sửa dự thảo").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn delete_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if !(st.docs.is_drafter(&user, &d) && matches!(d.status.as_str(), "draft" | "returned")) {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người soạn được xóa dự thảo"));
    }
    if d.number.is_some() {
        return Err(bad("Văn bản đã có số, không xóa được"));
    }
    sqlx::query("UPDATE doc_outgoing SET deleted_at = ?1 WHERE id = ?2").bind(now_str()).bind(id).execute(&st.pg).await.map_err(|_| ise())?;
    st.docs.hist("out", id, user.id, "delete", "xóa dự thảo").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Trình ký nháy (nếu có reviewer) hoặc trình ký ngay.
async fn submit_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if !(st.docs.is_drafter(&user, &d) && matches!(d.status.as_str(), "draft" | "returned")) {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người soạn được trình dự thảo"));
    }
    let next = if d.reviewer_id.is_some() { "reviewing" } else { "signing" };
    sqlx::query("UPDATE doc_outgoing SET status = ?1, returned_at = NULL, return_reason = NULL, updated_at = ?2 WHERE id = ?3")
        .bind(next)
        .bind(now_str())
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.docs.hist("out", id, user.id, "submit", if next == "reviewing" { "trình ký nháy" } else { "trình ký" }).await;
    Ok(Json(json!({ "ok": true, "status": next })).into_response())
}

/// Ký nháy: duyệt (→ `signing`) hoặc trả lại (→ `returned`).
async fn review_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if d.status != "reviewing" || !(d.reviewer_id == Some(user.id) || user.is_admin) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền ký nháy văn bản này"));
    }
    let approve = b.get("approve").and_then(Value::as_bool).unwrap_or(true);
    let note = str_opt(&b, "note");
    if approve {
        sqlx::query("UPDATE doc_outgoing SET status = 'signing', reviewed_at = ?1, review_note = ?2, updated_at = ?1 WHERE id = ?3")
            .bind(now_str())
            .bind(&note)
            .bind(id)
            .execute(&st.pg)
            .await
            .map_err(|_| ise())?;
        st.docs.hist("out", id, user.id, "review", "duyệt ký nháy, chuyển trình ký").await;
    } else {
        let reason = note.ok_or_else(|| bad("Thiếu lý do trả lại"))?;
        sqlx::query(
            "UPDATE doc_outgoing SET status = 'returned', returned_at = ?1, returned_by = ?2, returned_step = 'review', return_reason = ?3, updated_at = ?1 WHERE id = ?4",
        )
        .bind(now_str())
        .bind(user.id)
        .bind(&reason)
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
        st.docs.hist("out", id, user.id, "return", &format!("trả lại ở bước ký nháy: {reason}")).await;
    }
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Ký: duyệt (→ `signed`) hoặc trả lại (→ `returned`).
async fn sign_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if d.status != "signing" || d.signer_id != Some(user.id) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền ký văn bản này"));
    }
    let approve = b.get("approve").and_then(Value::as_bool).unwrap_or(true);
    let note = str_opt(&b, "note");
    if approve {
        sqlx::query("UPDATE doc_outgoing SET status = 'signed', signed_at = ?1, updated_at = ?1 WHERE id = ?2")
            .bind(now_str())
            .bind(id)
            .execute(&st.pg)
            .await
            .map_err(|_| ise())?;
        st.docs.hist("out", id, user.id, "sign", "đã ký, chuyển văn thư cấp số").await;
    } else {
        let reason = note.ok_or_else(|| bad("Thiếu lý do trả lại"))?;
        sqlx::query(
            "UPDATE doc_outgoing SET status = 'returned', returned_at = ?1, returned_by = ?2, returned_step = 'sign', return_reason = ?3, updated_at = ?1 WHERE id = ?4",
        )
        .bind(now_str())
        .bind(user.id)
        .bind(&reason)
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
        st.docs.hist("out", id, user.id, "return", &format!("trả lại ở bước ký: {reason}")).await;
    }
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Văn thư trả lại văn bản ĐÃ KÝ (trước cấp số) — vd phát hiện sai sau khi ký.
async fn return_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let d = load_out(&st, &user, id).await?;
    if d.status != "signed" || !user.can(PERM_OUT_ISSUE) {
        return Err(err(StatusCode::FORBIDDEN, "không đủ quyền trả lại văn bản này"));
    }
    let reason = str_opt(&b, "reason").ok_or_else(|| bad("Thiếu lý do trả lại"))?;
    sqlx::query(
        "UPDATE doc_outgoing SET status = 'returned', returned_at = ?1, returned_by = ?2, returned_step = 'issue', return_reason = ?3, updated_at = ?1 WHERE id = ?4",
    )
    .bind(now_str())
    .bind(user.id)
    .bind(&reason)
    .bind(id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.docs.hist("out", id, user.id, "return", &format!("văn thư trả lại trước khi cấp số: {reason}")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Văn thư cấp số (giao dịch, không trùng số/ký hiệu trong năm — khoản 1 Điều 15 NĐ 30) & phát hành.
async fn issue_out(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_OUT_ISSUE)?;
    let d = load_out(&st, &user, id).await?;
    if d.status != "signed" {
        return Err(bad("Chỉ phát hành được văn bản đã ký"));
    }
    let issued_date = str_opt(&b, "issued_date").unwrap_or_else(today_str);
    let year: i64 = issued_date[..4].parse().unwrap_or(0);
    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    let (series, number, symbol) = if d.number.is_some() {
        (d.series.clone().unwrap_or_default(), d.number.unwrap(), d.symbol.clone().unwrap_or_default())
    } else {
        st.docs.allocate_out_number(&mut tx, &d, year).await.map_err(|_| ise())?
    };
    sqlx::query(
        "UPDATE doc_outgoing SET status = 'issued', year = ?1, series = ?2, number = ?3, symbol = ?4, issued_date = ?5, \
         numbered_by = ?6, numbered_at = ?7, issued_at = ?7, issued_by = ?6, updated_at = ?7 WHERE id = ?8",
    )
    .bind(year)
    .bind(&series)
    .bind(number)
    .bind(&symbol)
    .bind(&issued_date)
    .bind(user.id)
    .bind(now_str())
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|_| ise())?;
    sqlx::query(
        "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES ('out', ?1, ?2, 'issue', ?3, ?4)",
    )
    .bind(id)
    .bind(user.id)
    .bind(format!("cấp số {symbol}, phát hành"))
    .bind(now_str())
    .execute(&mut *tx)
    .await
    .map_err(|_| ise())?;
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "symbol": symbol, "number": number, "year": year })).into_response())
}
