//! Sổ đăng ký ứng dụng — "cơ quan này được dùng những ứng dụng nào" khoá theo đây.
//!
//! HCTH chốt 29/12/2026: admin tổng phân cấp mỗi cơ quan một admin, và quyết cơ quan đó
//! được dùng ứng dụng nào (yêu cầu Y3). Chưa có danh sách "ứng dụng là cái gì" thì không
//! có gì để bật/tắt — nên đây là bước đầu tiên.
//! Xem `docs/giao-dien/QUYET-DINH-DA-DON-VI.md`.
//!
//! Mã ứng dụng TRÙNG cột `permissions.module`. Không đặt bộ mã thứ hai: quyền đã nhóm theo
//! `module` từ `0001_node_core.sql:20`, cứ dùng lại.
//!
//! ## Quyền DÙNG ứng dụng theo cơ quan
//!
//! Mỗi cơ quan một CSDL (cách C), nên cấu hình là hai khoá `settings` trong chính CSDL đó,
//! giá trị là mảng JSON các mã ứng dụng:
//!
//!   * `org.apps_use_allow` — danh sách được dùng. Trống ⇒ không giới hạn.
//!   * `org.apps_use_block` — danh sách bị chặn. **Chặn thắng cho phép.**
//!
//! Cả hai trống ⇒ bật tất cả, không đổi hành vi nào. Ứng dụng nền (`can_disable = false`) luôn bật.
//! Khoá có giá trị nhưng không đọc được thành mảng chuỗi ⇒ **đóng**: tắt mọi ứng dụng tắt được.
//!
//! Hai khoá này chỉ nói *ai được DÙNG* ứng dụng. *Ứng dụng ĐỌC được dữ liệu nào* là khái niệm
//! khác, chưa dựng, và không được gộp vào đây (vd quy trình vẫn tra cứu được Bảng dữ liệu).
//!
//! ## Đường ghi: chỉ admin tổng (Y3)
//!
//! `PUT /api/admin/settings` không nhận hai khoá này; đường ghi duy nhất là `PUT /api/admin/apps`,
//! đòi khoá admin tổng ở header `X-Platform-Key`, đối chiếu với biến môi trường `PLATFORM_ADMIN_KEY`
//! của máy chủ. Khoá nằm NGOÀI CSDL cơ quan là cố ý: quyền nào lưu trong CSDL cơ quan thì quản trị
//! cơ quan cũng tự gán cho mình được. Chưa đặt khoá (hoặc ngắn hơn 32 ký tự) ⇒ không ai ghi được.
//! Đây là bước tạm của mặt phẳng điều khiển; khoá chỉ mở đúng việc bật/tắt ứng dụng, không mở
//! dữ liệu nghiệp vụ nào.

use std::collections::HashSet;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Extension, Json, Router};
use platform_core::{PgPool, User};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::auth::{csrf_ok, err, AuthUser};
use crate::tables_svc::now_ts;
use crate::AppState;

/// `(mã, tên tiếng Việt, cơ quan có được tắt không)`.
///
/// `false` = phân hệ nền, tắt là hỏng hệ thống. Mã trùng `permissions.module`.
pub const APPS: &[(&str, &str, bool)] = &[
    ("core", "Lõi hệ thống", false),
    ("admin", "Quản trị hệ thống", false),
    ("dashboard", "Bảng điều khiển", false),
    ("delegation", "Uỷ quyền", false),
    ("assets", "Tài sản", true),
    ("attendance", "Chấm công", true),
    ("automation", "Tự động hoá", true),
    ("booking", "Đặt phòng, đặt xe", true),
    ("chat", "Tin nhắn", true),
    ("citizen", "Tiếp công dân", true),
    ("docs", "Văn bản", true),
    ("drive", "Kho tệp", true),
    ("esign", "Ký số", true),
    ("goals", "Mục tiêu", true),
    ("gpmb", "Bồi thường, giải phóng mặt bằng", true),
    ("hrm", "Nhân sự", true),
    ("ipm", "Quản lý dự án đầu tư", true),
    ("kpi", "Đánh giá KPI", true),
    ("meetings", "Cuộc họp", true),
    ("news", "Bản tin nội bộ", true),
    ("onboarding", "Tiếp nhận nhân sự mới", true),
    ("payroll", "Tiền lương", true),
    ("portal", "Cổng nhân viên", true),
    ("recruit", "Tuyển dụng", true),
    ("requests", "Đề xuất", true),
    // `tables` là chỗ loại trường `table_ref` (tra cứu) trỏ tới. Tắt Bảng dữ liệu mà quy
    // trình đang có trường tra cứu thì trường đó mất nguồn — bước 2 phải kiểm ràng buộc này.
    ("tables", "Bảng dữ liệu", true),
    ("tasks", "Công việc", true),
    ("timeoff", "Nghỉ phép", true),
    ("training", "Đào tạo", true),
    ("workflow", "Quy trình", true),
];

/// Ứng dụng này có trong sổ và cơ quan được phép tắt không.
pub fn can_disable(code: &str) -> bool {
    APPS.iter().any(|(c, _, t)| *c == code && *t)
}

const KHOA_CHO_PHEP: &str = "org.apps_use_allow";
const KHOA_CHAN: &str = "org.apps_use_block";

/// Giá trị một khoá: `Ok(rỗng)` = không cấu hình; `Err` = có giá trị nhưng hỏng.
fn doc_danh_sach(raw: Option<&str>) -> Result<Vec<String>, ()> {
    match raw.map(str::trim) {
        None | Some("") | Some("null") => Ok(Vec::new()),
        Some(s) => serde_json::from_str::<Vec<String>>(s).map_err(|_| ()),
    }
}

/// Tập ứng dụng đang TẮT, tính từ giá trị thô của hai khoá cấu hình.
fn tinh_tat(cho_phep: Option<&str>, chan: Option<&str>) -> HashSet<&'static str> {
    let (cp, ch) = (doc_danh_sach(cho_phep), doc_danh_sach(chan));
    let hong = cp.is_err() || ch.is_err();
    if hong {
        tracing::error!("cấu hình {KHOA_CHO_PHEP}/{KHOA_CHAN} hỏng — tắt mọi ứng dụng tắt được");
    }
    let (cp, ch) = (cp.unwrap_or_default(), ch.unwrap_or_default());
    APPS.iter()
        .filter(|(ma, _, tat_duoc)| {
            *tat_duoc && (hong || ch.iter().any(|x| x == ma) || (!cp.is_empty() && !cp.iter().any(|x| x == ma)))
        })
        .map(|(ma, _, _)| *ma)
        .collect()
}

/// Giá trị thô của `(danh sách cho phép, danh sách chặn)`.
async fn doc_cau_hinh(db: &PgPool) -> Result<(Option<String>, Option<String>), sqlx::Error> {
    sqlx::query_as("SELECT (SELECT value FROM settings WHERE key = ?), (SELECT value FROM settings WHERE key = ?)")
        .bind(KHOA_CHO_PHEP)
        .bind(KHOA_CHAN)
        .fetch_one(db)
        .await
}

/// Tập ứng dụng cơ quan này đang tắt. Đọc thẳng mỗi lần (mặt phẳng điều khiển có thể đổi bất cứ lúc nào).
pub(crate) async fn dang_tat(db: &PgPool) -> HashSet<&'static str> {
    match doc_cau_hinh(db).await {
        Ok((cp, ch)) => tinh_tat(cp.as_deref(), ch.as_deref()),
        Err(e) => {
            tracing::error!("đọc cấu hình ứng dụng: {e}");
            APPS.iter().filter(|a| a.2).map(|a| a.0).collect()
        }
    }
}

/// Đường dẫn thuộc ứng dụng TẮT ĐƯỢC nào: `/api/<mã>/…` và `/api/public/<mã>/…`.
/// So không phân biệt hoa thường: Node đã khớp tuyến chặt, đây chỉ là lớp phòng thêm.
fn app_cua_duong_dan(path: &str) -> Option<String> {
    let mut doan = path.split('/').skip(1);
    if !doan.next()?.eq_ignore_ascii_case("api") {
        return None;
    }
    let mut ma = doan.next()?.to_ascii_lowercase();
    if ma == "public" {
        ma = doan.next()?.to_ascii_lowercase();
    }
    can_disable(&ma).then_some(ma)
}

/// Chốt tầng tuyến: phủ cả tuyến Rust lẫn tuyến chuyển tiếp sang Node, cả đăng nhập, mã API lẫn
/// trang công khai. Quyết theo CƠ QUAN nên không phụ thuộc người dùng — quản trị cũng bị chặn.
pub async fn enforce(State(st): State<AppState>, req: Request, next: Next) -> Response {
    if let Some(ma) = app_cua_duong_dan(req.uri().path()) {
        if dang_tat(&st.pg).await.contains(ma.as_str()) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Cơ quan chưa được dùng ứng dụng này", "details": { "code": "APP_DISABLED" } })),
            )
                .into_response();
        }
    }
    next.run(req).await
}

/// Bỏ khỏi menu (`nav`) những ứng dụng đang tắt. Chỉ là hiển thị; chốt thật là [`enforce`].
pub(crate) async fn an_menu(db: &PgPool, mut nav: Vec<Value>) -> Vec<Value> {
    let tat = dang_tat(db).await;
    nav.retain(|n| n["module"].as_str().is_none_or(|m| !tat.contains(m)));
    nav
}

async fn dem_quyen(db: &PgPool) -> Result<Vec<(String, i64)>, sqlx::Error> {
    sqlx::query_as("SELECT module, COUNT(*) FROM permissions WHERE module IS NOT NULL AND module <> '' GROUP BY module")
        .fetch_all(db)
        .await
}

/// Danh sách ứng dụng, kèm số quyền mỗi ứng dụng đang có trong CSDL.
///
/// `chua_dang_ky` phơi ra phân hệ nào đã gieo quyền mà CHƯA có trong `APPS`. Ai thêm phân
/// hệ mới mà quên đăng ký thì nó hiện ở đây, thay vì âm thầm không bật/tắt được.
async fn list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Response {
    if !u.can("admin.users.view") {
        return err(StatusCode::FORBIDDEN, "Bạn không có quyền xem danh sách ứng dụng");
    }
    let rows = match dem_quyen(&st.pg).await {
        Ok(r) => r,
        Err(e) => {
            tracing::error!("apps list: {e}");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Không đọc được danh sách ứng dụng");
        }
    };
    let (cho_phep, chan) = match doc_cau_hinh(&st.pg).await {
        Ok(v) => v,
        Err(e) => {
            tracing::error!("apps list: {e}");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Không đọc được cấu hình ứng dụng");
        }
    };
    let tat_ca = tinh_tat(cho_phep.as_deref(), chan.as_deref());
    let (cp, ch) = (doc_danh_sach(cho_phep.as_deref()), doc_danh_sach(chan.as_deref()));
    let hong = cp.is_err() || ch.is_err();
    let (cp, ch) = (cp.unwrap_or_default(), ch.unwrap_or_default());
    let co = |ds: &[String], ma: &str| ds.iter().any(|x| x == ma);
    let dem = |m: &str| rows.iter().find(|(k, _)| k == m).map_or(0, |(_, n)| *n);

    let apps: Vec<Value> = APPS
        .iter()
        // `blocked` và `not_allowed` là hai lý do tắt KHÁC nhau, có thể cùng đúng.
        .map(|(c, ten, tat)| json!({
            "code": c, "name": ten, "can_disable": tat, "enabled": !tat_ca.contains(c), "perms": dem(c),
            "blocked": *tat && co(&ch, c),
            "not_allowed": *tat && !cp.is_empty() && !co(&cp, c),
        }))
        .collect();
    // `t` là dữ liệu dựng sẵn của phép thử trong `role_impact.rs`, không phải phân hệ thật.
    let chua: Vec<&str> = rows
        .iter()
        .map(|(m, _)| m.as_str())
        .filter(|m| *m != "t" && !APPS.iter().any(|(c, _, _)| c == m))
        .collect();

    Json(json!({
        "apps": apps, "chua_dang_ky": chua,
        "allow": cp, "block": ch, "broken": hong, "writable": khoa_may_chu().is_some(),
    }))
    .into_response()
}

const HEADER_KHOA: &str = "x-platform-key";
const DO_DAI_KHOA_TOI_THIEU: usize = 32;

fn khoa_hop_le(cau_hinh: Option<String>) -> Option<String> {
    cau_hinh.filter(|k| k.len() >= DO_DAI_KHOA_TOI_THIEU)
}

fn khoa_may_chu() -> Option<String> {
    khoa_hop_le(std::env::var("PLATFORM_ADMIN_KEY").ok())
}

/// So bản băm: thời gian so sánh không lộ khoá.
fn dung_khoa(khoa: &str, gui: &[u8]) -> bool {
    Sha256::digest(khoa.as_bytes()) == Sha256::digest(gui)
}

/// Kiểm danh sách gửi lên, trả bản đã bỏ trùng và xếp theo thứ tự sổ đăng ký.
fn chuan_hoa(ds: &[String], la_chan: bool) -> Result<Vec<&'static str>, String> {
    if let Some(la) = ds.iter().find(|x| !APPS.iter().any(|a| a.0 == x.as_str())) {
        return Err(format!("Không có ứng dụng mã \"{}\"", la.chars().take(40).collect::<String>()));
    }
    if la_chan {
        if let Some((_, ten, _)) = APPS.iter().find(|a| !a.2 && ds.iter().any(|x| x == a.0)) {
            return Err(format!("Không được tắt \"{ten}\": đây là phân hệ nền"));
        }
    }
    Ok(APPS.iter().map(|a| a.0).filter(|ma| ds.iter().any(|x| x == ma)).collect())
}

/// Thay TRỌN hai danh sách; danh sách rỗng = bỏ khoá (trở về mặc định).
#[derive(Deserialize)]
struct CauHinhMoi {
    allow: Vec<String>,
    block: Vec<String>,
}

/// Ghi hai khoá và nhật ký trong CÙNG giao dịch: không có thay đổi nào thiếu dấu vết.
async fn luu(db: &PgPool, nguoi: Option<i64>, ip: &str, cp: &[&str], ch: &[&str]) -> Result<Value, sqlx::Error> {
    let ts = now_ts();
    let mut tx = db.begin().await?;
    // Ghi trước, đọc sau (`RETURNING`): giao dịch giữ khoá ghi ngay, hai lượt lưu không đè số liệu nhau.
    let mut cu: [Option<String>; 2] = [None, None];
    for (i, khoa) in [KHOA_CHO_PHEP, KHOA_CHAN].into_iter().enumerate() {
        cu[i] = sqlx::query_scalar::<_, Option<String>>("DELETE FROM settings WHERE key = ? RETURNING value")
            .bind(khoa)
            .fetch_optional(&mut *tx)
            .await?
            .flatten();
    }
    let mut moi: [Option<String>; 2] = [None, None];
    for (i, (khoa, ds)) in [(KHOA_CHO_PHEP, cp), (KHOA_CHAN, ch)].into_iter().enumerate() {
        if ds.is_empty() {
            continue;
        }
        let v = json!(ds).to_string();
        sqlx::query("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)")
            .bind(khoa)
            .bind(&v)
            .bind(&ts)
            .bind(nguoi)
            .execute(&mut *tx)
            .await?;
        moi[i] = Some(v);
    }

    let truoc = tinh_tat(cu[0].as_deref(), cu[1].as_deref());
    let sau = tinh_tat(moi[0].as_deref(), moi[1].as_deref());
    let khac = |a: &HashSet<&str>, b: &HashSet<&str>| -> Vec<(&'static str, &'static str)> {
        APPS.iter().filter(|x| a.contains(x.0) && !b.contains(x.0)).map(|x| (x.0, x.1)).collect()
    };
    let (tat, bat) = (khac(&sau, &truoc), khac(&truoc, &sau));
    let ten = |ds: &[(&str, &str)]| if ds.is_empty() { "không".to_string() } else { ds.iter().map(|x| x.1).collect::<Vec<_>>().join(", ") };
    let tom_tat: String = format!("Admin tổng đổi phân hệ được dùng. Tắt: {}. Bật lại: {}", ten(&tat), ten(&bat)).chars().take(500).collect();
    let ma = |ds: &[(&'static str, &str)]| ds.iter().map(|x| x.0).collect::<Vec<_>>();
    let kq = json!({ "disabled": ma(&tat), "enabled": ma(&bat) });
    let data = json!({ "disabled": kq["disabled"], "enabled": kq["enabled"], "before": { "allow": cu[0], "block": cu[1] }, "after": { "allow": cp, "block": ch } });
    sqlx::query("INSERT INTO audit_logs (user_id, action, entity, summary, data, ip, created_at) VALUES (?, 'settings.apps', 'settings', ?, ?, ?, ?)")
        .bind(nguoi)
        .bind(tom_tat)
        .bind(data.to_string())
        .bind(ip)
        .bind(&ts)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(kq)
}

/// Ghi cấu hình. Quyền đến từ khoá admin tổng, KHÔNG từ vai trò trong cơ quan — nên không đòi
/// tài khoản ở cơ quan này (admin tổng chỉ quản, không đọc). Có phiên thì nhật ký ghi tên người đó.
async fn update(State(st): State<AppState>, user: Option<Extension<User>>, h: HeaderMap, Json(b): Json<CauHinhMoi>) -> Response {
    if !csrf_ok(&h) {
        return err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With");
    }
    let Some(khoa) = khoa_may_chu() else {
        return err(StatusCode::FORBIDDEN, "Máy chủ chưa cấu hình khoá admin tổng nên chưa ai đổi được");
    };
    let gui = h.get(HEADER_KHOA).map_or(&b""[..], |v| v.as_bytes());
    let nguoi = user.map(|Extension(u)| u.id);
    let ip = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("");
    if !dung_khoa(&khoa, gui) {
        tracing::warn!("đổi cấu hình ứng dụng: sai khoá admin tổng (ip {ip}, người dùng {nguoi:?})");
        return err(StatusCode::FORBIDDEN, "Sai khoá admin tổng");
    }
    let (cp, ch) = match (chuan_hoa(&b.allow, false), chuan_hoa(&b.block, true)) {
        (Ok(a), Ok(c)) => (a, c),
        (Err(e), _) | (_, Err(e)) => return err(StatusCode::BAD_REQUEST, &e),
    };
    match luu(&st.pg, nguoi, ip, &cp, &ch).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => {
            tracing::error!("apps update: {e}");
            err(StatusCode::INTERNAL_SERVER_ERROR, "Không lưu được cấu hình ứng dụng")
        }
    }
}

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/admin/apps", get(list).put(update))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn de_trong_la_bat_tat_ca() {
        for v in [None, Some(""), Some("null"), Some("[]")] {
            assert!(tinh_tat(v, v).is_empty(), "{v:?}");
        }
    }

    #[test]
    fn chan_thang_cho_phep_va_ung_dung_nen_luon_bat() {
        let t = tinh_tat(Some(r#"["tasks","news"]"#), Some(r#"["news","admin","core"]"#));
        assert!(!t.contains("tasks") && t.contains("news") && t.contains("hrm"));
        assert!(!t.contains("admin") && !t.contains("core") && !t.contains("delegation"));
    }

    #[test]
    fn cau_hinh_hong_thi_dong() {
        for hong in ["khong-phai-json", r#""tasks""#, "[1]"] {
            let t = tinh_tat(None, Some(hong));
            assert!(t.contains("tasks") && t.contains("hrm") && !t.contains("admin"), "{hong}");
        }
    }

    #[test]
    fn duong_dan_ve_ma_ung_dung() {
        for (p, ma) in [("/api/tasks", "tasks"), ("/api/tasks/5/x", "tasks"), ("/api/public/citizen/lookup", "citizen"), ("/api/public/Citizen/lookup", "citizen")] {
            assert_eq!(app_cua_duong_dan(p).as_deref(), Some(ma), "{p}");
        }
        for p in ["/api/admin/apps", "/api/auth/me", "/api/files/1", "/api/public/invite/accept", "/api/tasksx", "/ui/tasks", "/api"] {
            assert_eq!(app_cua_duong_dan(p), None, "{p}");
        }
    }

    #[test]
    fn khoa_admin_tong_phai_du_dai_va_dung() {
        let k = "k".repeat(32);
        assert_eq!(khoa_hop_le(None), None);
        assert_eq!(khoa_hop_le(Some(String::new())), None);
        assert_eq!(khoa_hop_le(Some("k".repeat(31))), None);
        assert_eq!(khoa_hop_le(Some(k.clone())), Some(k.clone()));
        assert!(dung_khoa(&k, k.as_bytes()));
        assert!(!dung_khoa(&k, b"") && !dung_khoa(&k, &k.as_bytes()[1..]));
    }

    #[test]
    fn chuan_hoa_tu_choi_ma_la_va_phan_he_nen() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(chuan_hoa(&s(&["tasks", "news", "tasks"]), true), Ok(vec!["news", "tasks"]));
        for nen in ["core", "admin", "dashboard", "delegation"] {
            assert!(chuan_hoa(&s(&[nen]), true).is_err(), "{nen}");
            assert!(chuan_hoa(&s(&[nen]), false).is_ok(), "{nen}");
        }
        assert!(chuan_hoa(&s(&["khong-co"]), false).is_err());
    }

    #[test]
    fn so_dang_ky_du_moi_phan_he() {
        for (ma, _) in crate::admin::MODULES {
            assert!(APPS.iter().any(|a| a.0 == *ma), "thiếu {ma} trong APPS");
        }
    }
}
