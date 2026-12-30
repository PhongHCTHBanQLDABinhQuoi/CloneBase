//! `GET /api/docs/meta` — danh mục, cấu hình, quyền của người đang đăng nhập (khớp `index.js`).

use super::db::p;
use super::{ise, reply, this_year, today_str, DocsService, Res, TYPES};
use super::{PERM_ARCHIVE, PERM_DIRECT, PERM_INT_ISSUE, PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_SECRET_ORIGINAL, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::State;
use axum::routing::get;
use axum::Router;
use platform_core::User;
use serde_json::{json, Map, Value};

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/api/docs/meta", get(meta))
}

pub(super) fn labels(list: &[(&str, &str)]) -> Value {
    Value::Object(list.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<Map<_, _>>())
}

pub(super) const URGENCY: &[(&str, &str)] = &[("normal", "Thường"), ("urgent", "Khẩn"), ("very_urgent", "Thượng khẩn"), ("flash", "Hỏa tốc")];
pub(super) const SECRECY: &[(&str, &str)] = &[("normal", "Thường"), ("confidential", "Mật"), ("secret", "Tối mật"), ("top_secret", "Tuyệt mật")];
pub(super) const SIGN_MODE: &[(&str, &str)] = &[
    ("gd", "Giám đốc ký"),
    ("kt", "KT. Giám đốc – Phó Giám đốc ký thay"),
    ("tl", "TL. Giám đốc – Trưởng phòng HCTH ký thừa lệnh"),
];

pub(super) fn label(list: &[(&str, &str)], code: &str) -> String {
    list.iter().find(|x| x.0 == code).map(|x| x.1.to_string()).unwrap_or_default()
}

/// Nhãn hình thức ký, ghi đúng mã phòng ký thừa lệnh đang cấu hình.
pub(super) fn sign_label(mode: &str, ma_phong: &str) -> String {
    label(SIGN_MODE, mode).replace(platform_core::cau_hinh::MA_PHONG_TL_MAC_DINH, ma_phong)
}

/// Văn thư hoặc quản trị cấu hình: danh bạ nơi nhận, mẫu in, danh mục dùng chung.
pub(super) fn can_setup(u: &User) -> bool {
    ["admin.settings.manage", PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_INT_ISSUE].iter().any(|x| u.can(x))
}

async fn meta(State(svc): State<DocsService>, AuthUser(u): AuthUser) -> Res {
    let cfg = super::numbers::config(&svc).await;
    let tl_code = svc.ma_phong_tl().await;
    let due_days = svc.setting("docs.due_days").await.and_then(|v| v.as_i64()).filter(|x| *x != 0).unwrap_or(7);
    let separate = svc.setting("docs.separate_series").await.unwrap_or_else(|| json!([]));
    let secret_series = svc.setting("docs.secret_series").await != Some(Value::Bool(false));

    let mut terms = Map::new();
    let custom_terms = svc.setting("docs.secret_term_years").await;
    for (k, years) in [("confidential", 10), ("secret", 20), ("top_secret", 30)] {
        let v = custom_terms.as_ref().and_then(|v| v.get(k)).and_then(Value::as_i64).filter(|x| *x > 0).unwrap_or(years);
        terms.insert(k.into(), json!(v));
    }

    let director = svc.director_id().await;
    let ids = |rows: Vec<Value>| rows.iter().filter_map(|r| super::db::id_of(r, "id")).collect::<Vec<i64>>();
    let deputies = ids(svc
        .all(
            "SELECT DISTINCT u.id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest' ORDER BY u.id",
            &p!["director"],
        )
        .await
        .map_err(ise)?)
    .into_iter()
    .filter(|x| Some(*x) != director)
    .collect::<Vec<_>>();
    let tl_signers: Vec<i64> = svc
        .one("SELECT head_user_id, deputy_user_id FROM departments WHERE code = ? AND deleted_at IS NULL", &p![tl_code.clone()])
        .await
        .map_err(ise)?
        .map(|d| ["head_user_id", "deputy_user_id"].iter().filter_map(|k| super::db::id_of(&d, k)).collect())
        .unwrap_or_default();

    let books: Vec<Value> = svc
        .all("SELECT * FROM doc_internal_books WHERE deleted_at IS NULL AND active = 1 ORDER BY sort_order, id", &[])
        .await
        .map_err(ise)?
        .into_iter()
        .map(|mut b| {
            b["type_codes"] = serde_json::from_str::<Value>(&super::db::s(&b, "type_codes")).ok().filter(Value::is_array).unwrap_or_else(|| json!([]));
            b
        })
        .collect();
    let tags = svc.all("SELECT id, name, color, sort_order FROM doc_tags WHERE deleted_at IS NULL ORDER BY sort_order, name", &[]).await.map_err(ise)?;
    let mut fields = Map::new();
    for k in ["in", "out", "internal"] {
        fields.insert(k.into(), json!(super::ext::field_list(&svc, k, None, false).await?));
    }

    let year = this_year();
    let next_incoming = if u.can(PERM_IN_MANAGE) {
        let n = svc.num("SELECT MAX(number) FROM doc_incoming WHERE year = ?", &p![year]).await.map_err(ise)?;
        json!({ "year": year, "number": n + 1 })
    } else {
        Value::Null
    };

    let types: Vec<Value> = TYPES.iter().map(|t| json!({ "code": t.0, "name": t.1, "abbr": t.2, "tl": t.3, "scope": if t.4 { "in" } else { "all" } })).collect();
    let mut out = Map::new();
    let mut put = |k: &str, v: Value| {
        out.insert(k.to_string(), v);
    };
    put("types", json!(types));
    put("urgency", labels(URGENCY));
    put("secrecy", labels(SECRECY));
    put("channels", labels(&[("qlvb", "Hệ thống QLVB"), ("email", "Thư điện tử công vụ"), ("post", "Bưu chính"), ("direct", "Trực tiếp")]));
    put("inStatus", labels(&[("registered", "Đã vào sổ"), ("pending_direction", "Chờ chỉ đạo"), ("processing", "Đang xử lý"), ("done", "Đã xử lý"), ("archived", "Lưu")]));
    put(
        "outStatus",
        labels(&[("draft", "Dự thảo"), ("reviewing", "Chờ ký nháy"), ("signing", "Chờ ký"), ("signed", "Đã ký – chờ cấp số, phát hành"), ("issued", "Đã phát hành"), ("returned", "Bị trả lại")]),
    );
    put("signModes", Value::Object(SIGN_MODE.iter().map(|x| (x.0.to_string(), json!(sign_label(x.0, &tl_code)))).collect()));
    put("roles", labels(&[("main", "Chủ trì"), ("collab", "Phối hợp"), ("handler", "Cá nhân giải quyết"), ("info", "Để biết")]));
    put("orgCode", json!(cfg.org));
    put("tlDeptCode", json!(tl_code));
    put("dueDays", json!(due_days));
    put("separateSeries", separate);
    put("secretSeries", json!(secret_series));
    put("directorId", json!(director));
    put("deputyIds", json!(deputies));
    put("tlSignerIds", json!(tl_signers));
    put("leaderIds", json!(svc.leaders().await));
    put("today", json!(today_str()));
    put("defaultDue", json!(super::incoming::add_working_days(&svc, due_days).await));
    put("nextIncoming", next_incoming);
    put("hasTasks", json!(true));
    put("intStatus", labels(&[("draft", "Dự thảo"), ("pending", "Chờ cấp số, ban hành"), ("returned", "Bị trả lại"), ("issued", "Đã ban hành")]));
    put("archiveStatus", labels(&[("open", "Đang lập"), ("closed", "Đã đóng"), ("submitted", "Đã nộp lưu")]));
    put("loanStatus", labels(&[("borrowed", "Đang mượn"), ("returned", "Đã trả")]));
    put("retentionYears", json!([2, 5, 10, 15, 20, 30, 50, 70]));
    put("docKinds", labels(&[("in", "Văn bản đến"), ("out", "Văn bản đi"), ("internal", "Văn bản nội bộ")]));
    put("books", json!(books));
    put("relTypes", labels(&[("replace", "Thay thế"), ("amend", "Sửa đổi, bổ sung"), ("repeal", "Bãi bỏ")]));
    put("relInverse", labels(&[("replace", "Bị thay thế bởi"), ("amend", "Được sửa đổi, bổ sung bởi"), ("repeal", "Bị bãi bỏ bởi")]));
    put("validity", labels(&[("active", "Còn hiệu lực"), ("pending", "Chưa có hiệu lực"), ("expired", "Hết hiệu lực")]));
    put(
        "resStatus",
        labels(&[("pending", "Chờ duyệt cấp số"), ("approved", "Đã cấp số, chưa dùng"), ("used", "Đã dùng"), ("rejected", "Từ chối"), ("cancelled", "Đã hủy")]),
    );
    put("cfTypes", labels(&[("text", "Chữ"), ("textarea", "Đoạn văn"), ("number", "Số"), ("date", "Ngày"), ("select", "Danh sách chọn")]));
    put("secretMarks", labels(&[("recall", "Tài liệu thu hồi"), ("named", "Chỉ người có tên mới được bóc bì")]));
    put("secretTermYears", Value::Object(terms));
    put("tags", json!(tags));
    put("customFields", Value::Object(fields));
    put("mailConfigured", json!(super::send::mail_configured(&svc).await));
    put(
        "perms",
        json!({
            "manage": u.can(PERM_IN_MANAGE), "issue": u.can(PERM_OUT_ISSUE), "direct": u.can(PERM_DIRECT),
            "viewAll": u.can(PERM_VIEW_ALL), "settings": u.can("admin.settings.manage"),
            "intIssue": u.can(PERM_INT_ISSUE), "archive": u.can(PERM_ARCHIVE),
            // Bản gốc văn bản mật: KHÔNG tính quyền '*' của quản trị.
            "setup": can_setup(&u), "secretOriginal": u.perms.iter().any(|x| x == PERM_SECRET_ORIGINAL),
        }),
    );
    reply(Value::Object(out))
}
