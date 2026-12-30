//! Module **VĂN BẢN – VĂN THƯ** (Chương III Nghị định 30/2020/NĐ-CP) — port `server/modules/docs/`.
//!
//! * `docs/incoming.rs` — văn bản đến: vào sổ → trình → chỉ đạo, phân công → xử lý → hoàn thành/lưu.
//! * `docs/outgoing.rs` — văn bản đi: dự thảo → ký nháy → ký → cấp số → phát hành → sửa sau phát hành.
//! * `docs/internal.rs` — văn bản nội bộ: sổ, cấp số theo sổ, ban hành, đọc/xác nhận.
//! * `docs/archive.rs`  — kho lưu trữ hồ sơ, mượn – trả.
//! * `docs/ext.rs`      — hiệu lực, liên kết thay thế/bãi bỏ, nhãn, trường tùy chỉnh.
//! * `docs/reports.rs`  — sổ đăng ký đến/đi, sổ theo dõi, thống kê, cấu hình.
//! * `docs/numbers.rs`  — giữ số (duyệt cấp số trước) + bộ sinh số, ký hiệu DÙNG CHUNG.
//!
//! KIỂM QUYỀN 2 lớp khớp `service.js`: per-request (`User::can`) + per-object (mệnh đề
//! `in_visible`/`out_visible`, dùng cho cả danh sách lẫn chi tiết). Văn bản MẬT: quyền `docs.view_all`
//! / văn thư / admin `*` KHÔNG tự mở — chỉ người liên quan đích danh.
//!
//! CHƯA port: tệp đính kèm/dấu chìm văn bản mật, tạo công việc liên kết, thông báo trong ứng dụng.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub(crate) mod db;
pub mod archive;
pub(crate) mod csv; // lớp `as_xlsx` dùng chung cho các phân hệ chỉ xuất CSV
pub(crate) use csv::{cell as csv_cell, enc as enc_filename};
mod docx;
mod import;
mod meta;
mod print;
mod send;
mod templates;
mod ext;
mod incoming;
pub mod internal;
pub mod numbers;
mod reports;
mod outgoing;
mod secure; // WAVE 8.4C: xem/tải văn bản mật có dấu chìm (dùng engine PDF esign::pdf)
#[cfg(test)]
mod tests;

use crate::auth::{csrf_ok, err};
use crate::events::Events;
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{FromRef, FromRequestParts};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router};
use db::{p, P};
use platform_core::cau_hinh::MA_PHONG_TL_MAC_DINH;
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use time::{OffsetDateTime, UtcOffset};

pub const PERM_IN_MANAGE: &str = "docs.incoming.manage";
pub const PERM_OUT_ISSUE: &str = "docs.outgoing.issue";
pub const PERM_DIRECT: &str = "docs.direct";
pub const PERM_VIEW_ALL: &str = "docs.view_all";
pub const PERM_INT_ISSUE: &str = "docs.internal.issue";
pub const PERM_ARCHIVE: &str = "docs.archive.manage";
pub const PERM_SECRET_ORIGINAL: &str = "docs.secret.original";

/// Chuỗi trung tính trả thay cho trích yếu của văn bản mà người xem KHÔNG có quyền xem (Node: `C.NO_VIEW`).
pub(crate) const NO_VIEW: &str = "(Không có quyền xem)";
/// Lời lỗi khi xóa văn bản đang là nguồn của một hồ sơ ký điện tử chờ ký (Node: `C.SIGNING_LOCKED`).
pub(crate) const SIGNING_LOCKED: &str = "Văn bản đang được trình ký — không xóa được";

/// Có ĐÚNG chuỗi quyền — quyền `*` của quản trị KHÔNG thỏa. Dùng cho dữ liệu mật (Node: `svc.hasExactPerm`).
pub(crate) fn has_exact_perm(u: &User, perm: &str) -> bool {
    u.perms.iter().any(|p| p == perm)
}
/// Dòng thay cho nội dung văn bản đến MẬT ở nơi nằm ngoài Văn thư (mô tả công việc, thông báo): chỉ số đến —
/// không cơ quan ban hành, ký hiệu, trích yếu hay nguyên văn ý kiến chỉ đạo (Node: `svc.secretNote`).
pub(crate) fn secret_note(number: i64, year: i64) -> String {
    format!("Văn bản đến số {number}/{year}: văn bản mật — xem trong Văn thư.")
}
/// Loại nguồn mà phân hệ Ký điện tử ghi vào `esign_docs.source_type` cho từng loại văn bản.
pub(crate) fn sign_source_types(kind: &str) -> &'static [&'static str] {
    match kind {
        "in" => &["doc_incoming"],
        "out" => &["doc_outgoing", "doc_outgoing_signed"],
        _ => &[],
    }
}

pub(crate) const URGENCY: &[&str] = &["normal", "urgent", "very_urgent", "flash"];
pub(crate) const SECRECY: &[&str] = &["normal", "confidential", "secret", "top_secret"];
pub(crate) const CHANNEL: &[&str] = &["qlvb", "email", "post", "direct"];
pub(crate) const SIGN_MODE: &[&str] = &["gd", "kt", "tl"];

/// (mã, tên, viết tắt, được ký TL., chỉ dùng cho văn bản đến) — Phụ lục III NĐ 30/2020/NĐ-CP.
pub(crate) const TYPES: &[(&str, &str, &str, bool, bool)] = &[
    ("CV", "Công văn", "", false, false),
    ("QD", "Quyết định", "QĐ", false, false),
    ("TB", "Thông báo", "TB", false, false),
    ("TBKL", "Thông báo kết luận chỉ đạo hằng tuần", "TB", true, false),
    ("BC", "Báo cáo", "BC", false, false),
    ("TTR", "Tờ trình", "TTr", false, false),
    ("KH", "Kế hoạch", "KH", false, false),
    ("BB", "Biên bản", "BB", false, false),
    ("HD", "Hướng dẫn", "HD", false, false),
    ("CTR", "Chương trình", "CTr", false, false),
    ("QC", "Quy chế", "QC", false, false),
    ("QYD", "Quy định", "QyĐ", false, false),
    ("HDONG", "Hợp đồng", "HĐ", false, false),
    ("GM", "Giấy mời", "GM", true, false),
    ("GGT", "Giấy giới thiệu", "GGT", true, false),
    ("GUQ", "Giấy ủy quyền", "GUQ", false, false),
    ("GNP", "Giấy nghỉ phép", "GNP", false, false),
    ("GXN", "Giấy xác nhận", "GXN", true, false),
    ("SY", "Bản sao y", "SY", true, false),
    ("SL", "Bản sao lục", "SL", false, false),
    ("TRS", "Bản trích sao", "TrS", false, false),
    ("NQ", "Nghị quyết (cá biệt)", "NQ", false, false),
    ("CT", "Chỉ thị", "CT", false, false),
    ("TC", "Thông cáo", "TC", false, false),
    ("PA", "Phương án", "PA", false, false),
    ("DEAN", "Đề án", "ĐA", false, false),
    ("DUAN", "Dự án", "DA", false, false),
    ("CD", "Công điện", "CĐ", false, false),
    ("BGN", "Bản ghi nhớ", "BGN", false, false),
    ("BTT", "Bản thỏa thuận", "BTT", false, false),
    ("PG", "Phiếu gửi", "PG", false, false),
    ("PC", "Phiếu chuyển", "PC", false, false),
    ("PB", "Phiếu báo", "PB", false, false),
    ("LUAT", "Luật", "", false, true),
    ("ND", "Nghị định", "NĐ", false, true),
    ("TT", "Thông tư", "TT", false, true),
    ("KHAC", "Văn bản khác", "", false, true),
];
pub(crate) fn type_of(code: &str) -> Option<&'static (&'static str, &'static str, &'static str, bool, bool)> {
    TYPES.iter().find(|t| t.0 == code)
}
pub(crate) fn type_name(code: &str) -> &'static str {
    type_of(code).map_or("", |t| t.1)
}

// ── Lỗi & kiểm đầu vào ───────────────────────────────────────────────────────────────────────
pub(crate) type Res = Result<Response, Response>;

pub(crate) fn ise(e: sqlx::Error) -> Response {
    tracing::error!("docs: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
pub(crate) fn bad(msg: impl AsRef<str>) -> Response {
    err(StatusCode::BAD_REQUEST, msg.as_ref())
}
pub(crate) fn deny(msg: &str) -> Response {
    err(StatusCode::FORBIDDEN, msg)
}
pub(crate) fn missing(msg: &str) -> Response {
    err(StatusCode::NOT_FOUND, msg)
}
pub(crate) fn reply(v: Value) -> Res {
    Ok(Json(v).into_response())
}
pub(crate) fn require_csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(deny("thiếu header X-Requested-With: qtdh"))
    }
}

/// Chuỗi đã cắt khoảng trắng, giới hạn độ dài; rỗng → None.
pub(crate) fn text(b: &Value, k: &str, max: usize) -> Option<String> {
    let v = b.get(k).and_then(Value::as_str)?.trim();
    (!v.is_empty()).then(|| v.chars().take(max).collect())
}
pub(crate) fn need(b: &Value, k: &str, max: usize, label: &str) -> Result<String, Response> {
    text(b, k, max).ok_or_else(|| bad(format!("Thiếu {label}")))
}
/// Ngày `YYYY-MM-DD` hợp lệ; thiếu/rỗng → None; sai định dạng → 400.
pub(crate) fn date(b: &Value, k: &str, label: &str) -> Result<Option<String>, Response> {
    let Some(v) = text(b, k, 10) else { return Ok(None) };
    let part = |r: std::ops::Range<usize>| v.get(r).and_then(|x| x.parse::<u32>().ok());
    let ok = v.len() == 10
        && &v[4..5] == "-"
        && &v[7..8] == "-"
        && match (part(0..4), part(5..7), part(8..10)) {
            (Some(y), Some(m), Some(d)) => u8::try_from(m)
                .ok()
                .and_then(|m| time::Month::try_from(m).ok())
                .is_some_and(|m| time::Date::from_calendar_date(y as i32, m, d as u8).is_ok()),
            _ => false,
        };
    if ok {
        Ok(Some(v))
    } else {
        Err(bad(format!("{label} không hợp lệ")))
    }
}
pub(crate) fn one_of(b: &Value, k: &str, allowed: &[&str], label: &str) -> Result<Option<String>, Response> {
    match text(b, k, 40) {
        None => Ok(None),
        Some(v) if allowed.contains(&v.as_str()) => Ok(Some(v)),
        Some(_) => Err(bad(format!("{label} không hợp lệ"))),
    }
}
/// Mảng id dương, không trùng.
pub(crate) fn ids(b: &Value, k: &str) -> Vec<i64> {
    let mut out: Vec<i64> = b
        .get(k)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.parse().ok())))
                .filter(|x| *x > 0)
                .collect()
        })
        .unwrap_or_default();
    out.sort_unstable();
    out.dedup();
    out
}
pub(crate) fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}

// ── Thời gian (chuỗi địa phương GMT+7, khớp now()/today() của Node) ──────────────────────────
pub fn now_str() -> String {
    let d = OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).expect("offset hợp lệ"));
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
pub(crate) fn this_year() -> i64 {
    now_str()[..4].parse().unwrap_or(2026)
}
/// `YYYY-MM-DD` → `DD/MM/YYYY`.
pub(crate) fn fmt_d(s: &str) -> String {
    match (s.get(8..10), s.get(5..7), s.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => String::new(),
    }
}
/// Bỏ dấu tiếng Việt + chữ thường (khớp `unaccent` của Node, dùng cho `search_text`).
pub(crate) fn unaccent(s: &str) -> String {
    const GROUPS: &[(char, &str)] = &[
        ('a', "àáảãạăằắẳẵặâầấẩẫậ"),
        ('e', "èéẻẽẹêềếểễệ"),
        ('i', "ìíỉĩị"),
        ('o', "òóỏõọôồốổỗộơờớởỡợ"),
        ('u', "ùúủũụưừứửữự"),
        ('y', "ỳýỷỹỵ"),
        ('d', "đ"),
    ];
    s.chars()
        .flat_map(char::to_lowercase)
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .map(|c| GROUPS.iter().find(|(_, g)| g.contains(c)).map_or(c, |(b, _)| *b))
        .collect()
}

// ── Cầu sự kiện A3 ───────────────────────────────────────────────────────────────────────────
/// Extractor lấy cầu sự kiện từ AppState (test truyền cầu TẮT).
#[derive(Clone)]
pub(crate) struct Ev(pub Events);
impl FromRequestParts<AppState> for Ev {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(_: &mut Parts, st: &AppState) -> Result<Self, Self::Rejection> {
        Ok(Ev(st.events.clone()))
    }
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct DocsService {
    pub pg: PgPool,
}
impl FromRef<AppState> for DocsService {
    fn from_ref(st: &AppState) -> Self {
        st.docs.clone()
    }
}

/// Mệnh đề per-object: chuỗi điều kiện + tham số, dùng chung cho danh sách và chi tiết.
pub(crate) struct Visible {
    pub sql: String,
    pub ps: Vec<P>,
}

impl DocsService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    pub(crate) async fn all(&self, sql: &str, ps: &[P]) -> Result<Vec<Value>, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::all(&mut c, sql, ps).await
    }
    pub(crate) async fn one(&self, sql: &str, ps: &[P]) -> Result<Option<Value>, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::one(&mut c, sql, ps).await
    }
    pub(crate) async fn num(&self, sql: &str, ps: &[P]) -> Result<i64, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::num(&mut c, sql, ps).await
    }
    pub(crate) async fn exists(&self, sql: &str, ps: &[P]) -> bool {
        self.one(sql, ps).await.ok().flatten().is_some()
    }
    /// Giao dịch ghi — `BEGIN IMMEDIATE` để cấp số không trùng.
    pub(crate) async fn begin(&self) -> Result<sqlx::Transaction<'static, sqlx::Sqlite>, Response> {
        self.pg.begin_with("BEGIN IMMEDIATE").await.map_err(ise)
    }

    /// Đọc `settings.value` (JSON) — thiếu bảng/khóa → None.
    pub(crate) async fn setting(&self, key: &str) -> Option<Value> {
        let row = self.one("SELECT value FROM settings WHERE key = ?", &p![key]).await.ok().flatten()?;
        serde_json::from_str(&db::s(&row, "value")).ok()
    }
    pub(crate) async fn org_code(&self) -> String {
        self.setting("docs.org_code")
            .await
            .and_then(|v| v.as_str().map(str::to_string))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "BQLDA".into())
    }

    pub(crate) async fn dept(&self, id: i64) -> Option<Value> {
        self.one("SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL", &p![id]).await.ok().flatten()
    }
    pub(crate) async fn dept_head(&self, id: i64) -> Option<i64> {
        let d = self.dept(id).await?;
        db::id_of(&d, "head_user_id").or_else(|| db::id_of(&d, "deputy_user_id"))
    }
    pub(crate) async fn name_of(&self, id: i64) -> String {
        self.one("SELECT full_name FROM users WHERE id = ?", &p![id]).await.ok().flatten().map(|r| db::s(&r, "full_name")).unwrap_or_default()
    }
    pub(crate) async fn names(&self, ids: &[i64]) -> String {
        let mut v = vec![];
        for id in ids {
            v.push(self.name_of(*id).await);
        }
        v.join(", ")
    }
    pub(crate) async fn active_user(&self, id: i64) -> bool {
        self.exists("SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &p![id]).await
    }

    async fn id_list(&self, sql: &str, ps: &[P]) -> Vec<i64> {
        self.all(sql, ps).await.unwrap_or_default().iter().filter_map(|r| db::id_of(r, "id")).collect()
    }
    /// Người có quyền cụ thể (không tính `*`).
    pub(crate) async fn users_with_exact_perm(&self, perm: &str) -> Vec<i64> {
        self.id_list(
            "SELECT DISTINCT u.id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id \
             JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL",
            &p![perm],
        )
        .await
    }
    pub(crate) async fn leaders(&self) -> Vec<i64> {
        self.users_with_exact_perm(PERM_DIRECT).await
    }
    async fn directors(&self) -> Vec<i64> {
        self.id_list(
            "SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id \
             WHERE r.code = 'director' AND u.status = 'active' AND u.deleted_at IS NULL ORDER BY u.id",
            &[],
        )
        .await
    }
    /// Giám đốc: `settings['org.director_user_id']`, mặc định người đầu tiên có vai trò `director`.
    pub(crate) async fn director_id(&self) -> Option<i64> {
        match self.setting("org.director_user_id").await.and_then(|v| v.as_i64()).filter(|x| *x > 0) {
            Some(id) => Some(id),
            None => self.directors().await.first().copied(),
        }
    }
    /// Mã phòng ký thừa lệnh để ghi trên chữ hiển thị.
    pub(crate) async fn ma_phong_tl(&self) -> String {
        self.setting("docs.tl_dept_code").await.and_then(|v| v.as_str().map(str::to_string)).filter(|x| !x.is_empty()).unwrap_or_else(|| MA_PHONG_TL_MAC_DINH.into())
    }
    async fn tl_signers(&self) -> Vec<i64> {
        let code = self.setting("docs.tl_dept_code").await.and_then(|v| v.as_str().map(str::to_string)).unwrap_or_else(|| MA_PHONG_TL_MAC_DINH.into());
        let d = self.one("SELECT head_user_id, deputy_user_id FROM departments WHERE code = ? AND deleted_at IS NULL", &p![code]).await.ok().flatten();
        d.map(|d| ["head_user_id", "deputy_user_id"].iter().filter_map(|k| db::id_of(&d, k)).collect()).unwrap_or_default()
    }

    /// Kiểm thẩm quyền ký (Điều 13 NĐ 30; điểm o khoản 2 Điều 7 QĐ 08/QĐ-BQLDA-HCTH).
    pub async fn check_signer(&self, type_code: &str, mode: &str, signer_id: i64) -> Result<(), Response> {
        let t = type_of(type_code).filter(|t| !t.4).ok_or_else(|| bad("Loại văn bản không hợp lệ"))?;
        match mode {
            "tl" => {
                if !t.3 {
                    return Err(bad(format!("“{}” không thuộc 05 loại văn bản Trưởng phòng {} được ký thừa lệnh (TL.) Giám đốc", t.1, self.ma_phong_tl().await)));
                }
                if !self.tl_signers().await.contains(&signer_id) {
                    return Err(bad("Ký thừa lệnh (TL.) phải do Trưởng phòng (hoặc Phó Trưởng phòng) Hành chính - Tổng hợp ký"));
                }
            }
            "kt" => {
                let director = self.director_id().await;
                if !self.directors().await.iter().any(|x| *x == signer_id && Some(*x) != director) {
                    return Err(bad("Ký thay (KT.) Giám đốc phải là Phó Giám đốc"));
                }
            }
            "gd" => {
                if self.director_id().await != Some(signer_id) {
                    return Err(bad("Văn bản do Giám đốc ký: người ký phải là Giám đốc"));
                }
            }
            _ => return Err(bad("Hình thức ký không hợp lệ")),
        }
        Ok(())
    }

    // ── Per-object: văn bản đến (bí danh bảng `i`) ────────────────────────────────────────
    pub(crate) fn in_visible(&self, u: &User) -> Visible {
        let mut c: Vec<String> = vec![];
        let mut ps = vec![];
        if u.can(PERM_VIEW_ALL) || u.can(PERM_IN_MANAGE) {
            c.push("i.secrecy = 'normal'".into());
        }
        c.push("i.created_by = ?".into());
        c.push("i.leader_id = ?".into());
        c.push("i.directed_by = ?".into());
        c.push("EXISTS (SELECT 1 FROM doc_incoming_viewers v WHERE v.doc_id = i.id AND v.user_id = ?)".into());
        c.push("EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.user_id = ?)".into());
        ps.extend(std::iter::repeat_n(P::I(u.id), 5));
        let mut sub: Vec<String> = vec![];
        if let Some(d) = u.department_id {
            sub.push("EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.role = 'info' AND x.user_id IS NULL AND x.dept_id = ?)".into());
            ps.push(P::I(d));
        }
        let md = &u.managed_dept_ids;
        if !md.is_empty() {
            let ph = marks(md.len());
            sub.push(format!(
                "EXISTS (SELECT 1 FROM doc_incoming_assignees x LEFT JOIN users xu ON xu.id = x.user_id \
                 WHERE x.doc_id = i.id AND (x.dept_id IN ({ph}) OR xu.department_id IN ({ph})))"
            ));
            ps.extend(md.iter().chain(md.iter()).map(|x| P::I(*x)));
        }
        if !sub.is_empty() {
            c.push(format!("(i.secrecy = 'normal' AND ({}))", sub.join(" OR ")));
        }
        Visible { sql: format!("({})", c.join(" OR ")), ps }
    }
    pub(crate) async fn can_view_in(&self, u: &User, id: i64) -> bool {
        let v = self.in_visible(u);
        let mut ps = vec![P::I(id)];
        ps.extend(v.ps);
        self.exists(&format!("SELECT 1 FROM doc_incoming i WHERE i.id = ? AND i.deleted_at IS NULL AND {}", v.sql), &ps).await
    }
    pub(crate) async fn get_in(&self, id: i64) -> Result<Option<Value>, sqlx::Error> {
        self.one("SELECT * FROM doc_incoming WHERE id = ? AND deleted_at IS NULL", &p![id]).await
    }
    /// Tải + kiểm per-object (404 / 403).
    pub(crate) async fn load_in(&self, u: &User, id: i64) -> Result<Value, Response> {
        let d = self.get_in(id).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đến"))?;
        if !self.can_view_in(u, id).await {
            return Err(deny("Bạn không có quyền xem văn bản này"));
        }
        Ok(d)
    }
    /// Lãnh đạo chỉ đạo: có `docs.direct` và là người được trình (Giám đốc chỉ đạo được mọi văn bản).
    pub(crate) async fn can_direct(&self, u: &User, d: &Value) -> bool {
        if !u.can(PERM_DIRECT) {
            return false;
        }
        match db::id_of(d, "leader_id") {
            None => true,
            Some(l) => l == u.id || u.is_admin || self.director_id().await == Some(u.id),
        }
    }
    pub(crate) async fn is_assignee(&self, doc_id: i64, uid: i64, roles: &[&str]) -> bool {
        let sql = format!("SELECT 1 FROM doc_incoming_assignees WHERE doc_id = ? AND user_id = ? AND role IN ({})", marks(roles.len()));
        let mut ps = p![doc_id, uid];
        ps.extend(roles.iter().map(|r| P::from(*r)));
        self.exists(&sql, &ps).await
    }
    pub(crate) fn is_main_or_head(&self, u: &User, d: &Value) -> bool {
        db::id_of(d, "main_user_id") == Some(u.id) || db::id_of(d, "main_dept_id").is_some_and(|m| u.managed_dept_ids.contains(&m))
    }

    // ── Per-object: văn bản đi (bí danh bảng `o`) ─────────────────────────────────────────
    pub(crate) fn out_visible(&self, u: &User) -> Visible {
        let mut c: Vec<String> = vec![];
        let mut ps = vec![];
        if u.can(PERM_VIEW_ALL) || u.can(PERM_OUT_ISSUE) {
            c.push("o.secrecy = 'normal'".into());
        }
        if u.can(PERM_OUT_ISSUE) {
            // Văn thư phải cấp số, phát hành được cả văn bản mật đã ký.
            c.push("o.status IN ('signed','issued')".into());
        }
        for col in ["created_by", "drafter_id", "reviewer_id", "signer_id", "issued_by"] {
            c.push(format!("o.{col} = ?"));
            ps.push(P::I(u.id));
        }
        ps.push(P::I(u.id));
        let by_dept = if let Some(d) = u.department_id {
            ps.push(P::I(d));
            " OR rr.dept_id = ?"
        } else {
            ""
        };
        c.push(format!(
            "(o.status = 'issued' AND EXISTS (SELECT 1 FROM doc_outgoing_recipients rr WHERE rr.doc_id = o.id AND (rr.user_id = ?{by_dept})))"
        ));
        let mut md: Vec<i64> = u.department_id.into_iter().chain(u.managed_dept_ids.iter().copied()).collect();
        md.sort_unstable();
        md.dedup();
        if !md.is_empty() {
            c.push(format!("(o.secrecy = 'normal' AND o.dept_id IN ({}))", marks(md.len())));
            ps.extend(md.into_iter().map(P::I));
        }
        Visible { sql: format!("({})", c.join(" OR ")), ps }
    }
    pub(crate) async fn can_view_out(&self, u: &User, id: i64) -> bool {
        let v = self.out_visible(u);
        let mut ps = vec![P::I(id)];
        ps.extend(v.ps);
        self.exists(&format!("SELECT 1 FROM doc_outgoing o WHERE o.id = ? AND o.deleted_at IS NULL AND {}", v.sql), &ps).await
    }
    pub(crate) async fn get_out(&self, id: i64) -> Result<Option<Value>, sqlx::Error> {
        self.one("SELECT * FROM doc_outgoing WHERE id = ? AND deleted_at IS NULL", &p![id]).await
    }
    pub(crate) async fn load_out(&self, u: &User, id: i64) -> Result<Value, Response> {
        let d = self.get_out(id).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đi"))?;
        if !self.can_view_out(u, id).await {
            return Err(deny("Bạn không có quyền xem văn bản này"));
        }
        Ok(d)
    }
    pub(crate) fn is_drafter(u: &User, d: &Value) -> bool {
        db::id_of(d, "drafter_id") == Some(u.id) || db::id_of(d, "created_by") == Some(u.id)
    }

    // ── Khóa trình ký ────────────────────────────────────────────────────────────────────
    /// Văn bản (`kind` = "in" | "out") đang là NGUỒN của một hồ sơ ký điện tử chờ ký (`esign_docs.status =
    /// 'pending'`) → không xóa được, tránh hồ sơ ký mồ côi. Bảng `esign_docs` thuộc phân hệ Ký điện tử: chưa có
    /// bảng thì chưa có hồ sơ ký nào. Khớp `svc.signingPending` của Node.
    pub(crate) async fn signing_pending(&self, kind: &str, id: i64) -> Result<bool, sqlx::Error> {
        let types = sign_source_types(kind);
        if types.is_empty() || self.num("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'esign_docs'", &[]).await? == 0 {
            return Ok(false);
        }
        let mut ps: Vec<P> = types.iter().map(|t| P::from(*t)).collect();
        ps.push(P::I(id));
        let sql = format!(
            "SELECT COUNT(*) FROM esign_docs WHERE source_type IN ({}) AND source_id = ? AND status = 'pending' AND deleted_at IS NULL",
            marks(types.len())
        );
        Ok(self.num(&sql, &ps).await? > 0)
    }

    // ── Lịch sử & nhật ký ────────────────────────────────────────────────────────────────
    pub(crate) async fn hist(&self, kind: &str, doc_id: i64, user_id: i64, action: &str, msg: &str) {
        let Ok(mut c) = self.pg.acquire().await else { return };
        if let Err(e) = hist_on(&mut c, kind, doc_id, user_id, action, msg).await {
            tracing::warn!("docs: không ghi được lịch sử {kind}#{doc_id}: {e}");
        }
    }
    pub(crate) async fn history(&self, kind: &str, doc_id: i64) -> Vec<Value> {
        self.all(
            "SELECT h.*, u.full_name AS user_name FROM doc_history h LEFT JOIN users u ON u.id = h.user_id \
             WHERE h.doc_kind = ? AND h.doc_id = ? ORDER BY h.id DESC",
            &p![kind, doc_id],
        )
        .await
        .unwrap_or_default()
    }
    /// Nhật ký hệ thống (bảng `audit_logs` của lõi Node) — lỗi không chặn nghiệp vụ.
    pub(crate) async fn audit(&self, user_id: i64, action: &str, entity: &str, id: i64, summary: &str) {
        let summary: String = summary.chars().take(500).collect();
        let r = self
            .one(
                "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
                &p![user_id, action, entity, id, summary, now_str()],
            )
            .await;
        if let Err(e) = r {
            tracing::debug!("docs: bỏ qua nhật ký: {e}");
        }
    }
    /// Số tệp đang gắn với một thực thể, gồm cả bản `*_mat` (thiếu bảng `files` → 0, tức là chặn).
    pub(crate) async fn count_files(&self, entity: &str, id: i64) -> i64 {
        self.num(
            "SELECT COUNT(*) FROM files WHERE entity IN (?, ?) AND entity_id = ? AND deleted_at IS NULL",
            &p![entity, format!("{entity}_mat"), id],
        )
        .await
        .unwrap_or(0)
    }
    /// Gắn các tệp người gọi vừa tải lên (qua `file_ids`) vào văn bản — khớp `files.attach` của Node: chỉ tệp do
    /// CHÍNH người gọi tải, chưa thuộc thực thể nào, chưa xóa. Trước WAVE 8.7 đợt 2 bản Rust bỏ qua `file_ids`
    /// nên bản quét của văn bản MẬT nằm lại ở dạng "tệp chưa gắn" (người tải và quản trị mở được bản gốc qua
    /// `/api/files`). Gọi xong phải `sync_secure_files` để tệp văn bản mật sang thực thể `*_mat`.
    pub(crate) async fn attach_files(&self, uid: i64, b: &Value, entity: &str, id: i64) -> i64 {
        let mut n = 0;
        for fid in ids(b, "file_ids") {
            let done = self
                .all(
                    "UPDATE files SET entity = ?, entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL RETURNING id",
                    &p![entity, id, fid, uid],
                )
                .await;
            if matches!(done, Ok(ref rows) if !rows.is_empty()) {
                n += 1;
            }
        }
        n
    }
    /// Chuyển tệp giữa thực thể thường và `*_mat` theo độ mật hiện tại. Thực thể `*_mat` KHÔNG đăng ký
    /// vào registry nên API tệp chung không tải được bản gốc (kể cả quản trị).
    pub(crate) async fn sync_secure_files(&self, entities: &[&str], id: i64, secrecy: &str) {
        let secret = !matches!(secrecy, "" | "normal");
        for base in entities {
            let mat = format!("{base}_mat");
            let (from, to) = if secret { (base.to_string(), mat) } else { (mat, base.to_string()) };
            // Bảng `files` thuộc lõi Node; thiếu bảng thì không có gì để chuyển.
            let _ = self.all("UPDATE files SET entity = ? WHERE entity = ? AND entity_id = ? RETURNING id", &p![to, from, id]).await;
        }
    }
}

/// Ghi lịch sử trên kết nối/giao dịch đang mở.
pub(crate) async fn hist_on(
    c: &mut sqlx::SqliteConnection,
    kind: &str,
    doc_id: i64,
    user_id: i64,
    action: &str,
    msg: &str,
) -> Result<(), sqlx::Error> {
    let msg: String = msg.chars().take(2000).collect();
    db::exec(
        c,
        "INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        &p![kind, doc_id, user_id, action, msg, now_str()],
    )
    .await?;
    Ok(())
}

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
        self.svc.can_view_in(user, id).await
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Ok(d) = self.svc.load_in(user, id).await else { return false };
        user.can(PERM_IN_MANAGE) || db::id_of(&d, "created_by") == Some(user.id)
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
        self.svc.can_view_out(user, id).await
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Ok(d) = self.svc.load_out(user, id).await else { return false };
        (DocsService::is_drafter(user, &d) && matches!(db::s(&d, "status").as_str(), "draft" | "returned"))
            || db::id_of(&d, "reviewer_id") == Some(user.id)
            || db::id_of(&d, "signer_id") == Some(user.id)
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
    // roleDefaults (khớp server/modules/docs/index.js).
    let grants: &[(&str, &[&str])] = &[
        ("director", &[PERM_DIRECT, PERM_VIEW_ALL]),
        ("clerk", &[PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_VIEW_ALL, PERM_INT_ISSUE, PERM_ARCHIVE, PERM_SECRET_ORIGINAL]),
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
        .merge(incoming::routes())
        .merge(outgoing::routes())
        .merge(numbers::routes())
        .merge(internal::routes())
        .merge(archive::routes())
        .merge(ext::routes())
        .merge(reports::routes())
        .merge(meta::routes())
        .merge(print::routes())
        .merge(import::routes())
        .merge(send::routes())
        .merge(secure::routes())
        .layer(axum::middleware::from_fn(csv::as_xlsx))
}
