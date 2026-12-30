//! Kiểm thử timeoff trên SQLite trong bộ nhớ: migration thật + các bảng lõi Node (settings, holidays,
//! notifications, audit_logs, files) tạo tay; gọi thẳng handler để bắt lỗi SQL/quyền/nghiệp vụ.
use super::util::*;
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde_json::json;
use sqlx::sqlite::SqlitePoolOptions;
use std::collections::HashMap;

async fn setup() -> SqlitePool {
    let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    for ddl in [
        "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER)",
        "CREATE TABLE holidays (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL, part TEXT NOT NULL DEFAULT 'full', kind TEXT NOT NULL DEFAULT 'holiday')",
        "CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT, entity TEXT, entity_id INTEGER, actor_id INTEGER, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, action INTEGER DEFAULT 0)",
        "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL)",
        "CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, original_name TEXT, entity TEXT, entity_id INTEGER, deleted_at TEXT, uploaded_by INTEGER)",
    ] {
        sqlx::query(ddl).execute(&db).await.unwrap();
    }
    platform_core::migrate::run(&db).await.unwrap();
    for r in ["director", "hr", "staff"] {
        sqlx::query("INSERT OR IGNORE INTO roles (code, name) VALUES (?, ?)").bind(r).bind(r).execute(&db).await.unwrap();
    }
    seed_perms(&db).await.unwrap();
    seed_types(&db).await.unwrap();
    seed_perms(&db).await.unwrap(); // idempotent
    seed_types(&db).await.unwrap();
    // 1 = Giám đốc, 2 = trưởng phòng, 3 = nhân viên, 4 = nhân viên khác phòng, 5 = HCTH
    sqlx::query("INSERT INTO departments (id, name, head_user_id, leader_user_id) VALUES (1, 'Phòng A', 2, 1), (2, 'Phòng B', NULL, 1), (3, 'HCTH', NULL, 1)").execute(&db).await.unwrap();
    for (id, un, dep) in [(1, "giamdoc", 2), (2, "truongphong", 1), (3, "nv1", 1), (4, "nv2", 2), (5, "hcth", 3)] {
        sqlx::query("INSERT INTO users (id, username, full_name, department_id, status, joined_at) VALUES (?, ?, ?, ?, 'active', '2018-01-01')").bind(id).bind(un).bind(un).bind(dep).execute(&db).await.unwrap();
    }
    sqlx::query("INSERT INTO user_roles (user_id, role_id) SELECT 1, id FROM roles WHERE code = 'director'").execute(&db).await.unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role_id) SELECT 5, id FROM roles WHERE code = 'hr'").execute(&db).await.unwrap();
    db
}
fn user(id: i64, dep: i64, perms: &[&str], managed: &[i64]) -> User {
    User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: Some(dep), is_manager: !managed.is_empty(), managed_dept_ids: managed.to_vec(), direct_report_ids: vec![] }
}
fn hdr() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("x-requested-with", "qtdh".parse().unwrap());
    h
}
async fn body(r: Result<Response, Response>) -> (StatusCode, serde_json::Value) {
    let resp = match r { Ok(x) | Err(x) => x };
    let st = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (st, serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null))
}
fn qs(pairs: &[(&str, &str)]) -> Query<HashMap<String, String>> {
    Query(pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
}
fn ext(db: &SqlitePool) -> Svc {
    Extension(TimeoffSvc(db.clone()))
}
async fn pn_type_id(db: &SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT id FROM to_types WHERE code = 'PN'").fetch_one(db).await.unwrap()
}
/// Ngày làm việc (T2–T6) cách hôm nay `n` ngày làm việc.
async fn work_day(db: &SqlitePool, n: i64) -> String {
    Env::load(db).await.cal.add_working_days(&crate::meetings::today_str(), n)
}

#[tokio::test]
async fn vong_doi_don_nghi_phep() {
    let db = setup().await;
    let pn = pn_type_id(&db).await;
    let d = work_day(&db, 6).await;
    let nv1 = user(3, 1, &[], &[]);
    // xem trước
    let (st, v) = body(req::preview(ext(&db), AuthUser(nv1.clone()), qs(&[("type_id", &pn.to_string()), ("from_date", &d), ("to_date", &d)])).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["ok"], json!(true), "{v}");
    assert_eq!(v["days"], json!(1.0));
    // tạo đơn 1 ngày → người duyệt cấp lãnh đạo (id 1)
    let (st, v) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "to_date": d, "reason": "Việc gia đình"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["status"], json!("pending"));
    assert_eq!(v["approver_id"], json!(1));
    let rid = v["id"].as_i64().unwrap();
    // người ngoài (cùng cơ quan, không liên quan) KHÔNG xem được đơn — per-object
    let nv2 = user(4, 2, &[], &[]);
    let (st, _) = body(req::detail(ext(&db), AuthUser(nv2.clone()), Path(rid)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // người nộp xem được, có quyền sửa/hủy, không có quyền duyệt
    let (st, v) = body(req::detail(ext(&db), AuthUser(nv1.clone()), Path(rid)).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["perm"]["decide"], json!(false));
    assert_eq!(v["perm"]["cancel"], json!(true));
    // người không phải người duyệt không duyệt được
    let (st, _) = body(req::approve(ext(&db), AuthUser(user(2, 1, &[], &[1])), hdr(), Path(rid), None).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "trưởng phòng không phải người duyệt (đơn 1 ngày do lãnh đạo)");
    // thiếu header CSRF
    let (st, _) = body(req::approve(ext(&db), AuthUser(user(1, 2, &[], &[])), HeaderMap::new(), Path(rid), None).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // danh sách của nv2 không chứa đơn
    let (_, v) = body(req::list(ext(&db), AuthUser(nv2.clone()), qs(&[])).await).await;
    assert!(v.as_array().unwrap().is_empty());
    // lãnh đạo duyệt
    let (st, v) = body(req::approve(ext(&db), AuthUser(user(1, 2, &[], &[])), hdr(), Path(rid), None).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    // quỹ: đã dùng 1
    let year: i64 = d[..4].parse().unwrap();
    let b = Env::load(&db).await.balance(3, year, 0, false).await;
    assert_eq!(b["used"], json!(1.0), "{b}");
    assert!(f_of(&b, "remaining") > 0.0);
    // hủy đơn đã duyệt → hoàn quỹ
    let (st, v) = body(req::cancel(ext(&db), AuthUser(nv1.clone()), hdr(), Path(rid), None).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["refunded"], json!(1.0));
    let b = Env::load(&db).await.balance(3, year, 0, false).await;
    assert_eq!(b["used"], json!(0.0));
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM to_ledger WHERE user_id = 3 AND kind IN ('deduct','refund')").fetch_one(&db).await.unwrap();
    assert_eq!(n, 2);
}

#[tokio::test]
async fn kiem_tra_nghiep_vu() {
    let db = setup().await;
    let pn = pn_type_id(&db).await;
    let nv1 = user(3, 1, &[], &[]);
    let d = work_day(&db, 6).await;
    // ngày đã qua → từ chối
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": "2020-01-06", "reason": "x"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    // nộp sát ngày (< 3 ngày làm việc) → từ chối
    let soon = work_day(&db, 1).await;
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": soon, "reason": "x"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    // vượt quỹ (trên 30 ngày làm việc liên tiếp) → từ chối
    let far = Env::load(&db).await.cal.add_working_days(&d, 40);
    let (st, v) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "to_date": far, "reason": "x"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{v}");
    // trùng đơn
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "a"}))).await).await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "b"}))).await).await;
    assert_eq!(st, StatusCode::CONFLICT);
    // tạo hộ cần quyền quản lý nghỉ phép (lớp 1)
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "a", "user_id": 4}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let hr = user(5, 3, &[PERM_MANAGE, PERM_VIEW_ALL], &[]);
    let d2 = work_day(&db, 7).await;
    let (st, v) = body(req::create(ext(&db), AuthUser(hr.clone()), hdr(), axum::Json(json!({"type_id": pn, "from_date": d2, "reason": "hộ", "user_id": 4}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    // nghỉ theo giờ
    let d3 = work_day(&db, 8).await;
    let (st, v) = body(req::preview(ext(&db), AuthUser(nv1.clone()), qs(&[("type_id", &pn.to_string()), ("from_date", &d3), ("unit", "hour"), ("from_time", "08:00"), ("to_time", "10:00")])).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["ok"], json!(true), "{v}");
    assert_eq!(v["hours"], json!(2.0));
    assert_eq!(v["days"], json!(0.25));
    // nghỉ công tác cần địa điểm
    let ct: i64 = sqlx::query_scalar("SELECT id FROM to_types WHERE code = 'CT'").fetch_one(&db).await.unwrap();
    let (st, _) = body(req::create(ext(&db), AuthUser(nv1.clone()), hdr(), axum::Json(json!({"type_id": ct, "from_date": d3, "reason": "họp"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn tat_ca_endpoint_doc_chay_duoc() {
    let db = setup().await;
    let hr = user(5, 3, &[PERM_MANAGE, PERM_VIEW_ALL, PERM_PERIOD], &[]);
    let au = || AuthUser(hr.clone());
    let pn = pn_type_id(&db).await;
    let d = work_day(&db, 6).await;
    let (st, _) = body(req::create(ext(&db), AuthUser(user(3, 1, &[], &[])), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "x"}))).await).await;
    assert_eq!(st, StatusCode::OK);
    let year = d[..4].to_string();
    for (name, r) in [
        ("types", bal::types_list(ext(&db), au(), qs(&[("all", "1")])).await),
        ("settings", bal::settings_get(ext(&db), au()).await),
        ("list", req::list(ext(&db), au(), qs(&[("scope", "all")])).await),
        ("list_csv", req::list(ext(&db), au(), qs(&[("scope", "all"), ("format", "csv")])).await),
        ("counts", req::counts(ext(&db), au()).await),
        ("calendar", bal::calendar(ext(&db), au(), qs(&[("from", &d), ("to", &d)])).await),
        ("today", bal::today(ext(&db), au(), qs(&[])).await),
        ("balances", bal::balance_get(ext(&db), au(), qs(&[("year", &year), ("user_id", "3")])).await),
        ("balances_all", bal::balance_all(ext(&db), au(), qs(&[("year", &year)])).await),
        ("balances_csv", bal::balance_all(ext(&db), au(), qs(&[("year", &year), ("format", "csv")])).await),
        ("report", bal::report(ext(&db), au(), qs(&[("year", &year), ("month", "6")])).await),
        ("summary", bal::summary(ext(&db), au(), qs(&[("user_id", "3")])).await),
        ("ledger", bal::ledger(ext(&db), au(), qs(&[("user_id", "3"), ("year", &year)])).await),
        ("ledger_report", bal::ledger_report(ext(&db), au(), qs(&[("year", &year)])).await),
        ("comp", bal::comp_get(ext(&db), au(), qs(&[("user_id", "3")])).await),
        ("overview", bal::overview(ext(&db), au(), qs(&[("from", &d), ("to", &d)])).await),
        ("templates", bal::templates_list(ext(&db), au(), qs(&[])).await),
    ] {
        let (st, v) = body(r).await;
        assert_eq!(st, StatusCode::OK, "{name}: {v}");
    }
    // ghi: cấu hình, loại nghỉ, quỹ, nghỉ bù, cộng dồn, kết chuyển, nhập Excel
    let (st, v) = body(bal::settings_put(ext(&db), au(), hdr(), axum::Json(json!({"accrual_mode": "monthly", "carry_expiry": "31/03", "carry_max": 5, "deduct_order": ["annual", "carried"]}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(bal::type_create(ext(&db), au(), hdr(), axum::Json(json!({"code": "xx", "name": "Loại thử", "kind": "leave", "fund_mode": "pool", "advance_days": 1}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let tid = v["id"].as_i64().unwrap();
    let (st, _) = body(bal::type_update(ext(&db), au(), hdr(), Path(tid), axum::Json(json!({"name": "Loại thử 2", "max_days": 2}))).await).await;
    assert_eq!(st, StatusCode::OK);
    let (st, v) = body(bal::type_delete(ext(&db), au(), hdr(), Path(tid)).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["deactivated"], json!(false));
    let (st, v) = body(bal::balance_put(ext(&db), au(), hdr(), Path(3), axum::Json(json!({"year": year.parse::<i64>().unwrap(), "carried_over": 2, "adjustment": 1, "note": "thử"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(bal::comp_add(ext(&db), au(), hdr(), axum::Json(json!({"user_id": 3, "hours": 8, "work_date": d, "note": "làm CN"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let gid = v["id"].as_i64().unwrap();
    let (st, v) = body(bal::comp_revoke(ext(&db), au(), hdr(), Path(gid), axum::Json(json!({"reason": "nhầm"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(bal::accrue(ext(&db), au(), hdr()).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(bal::carry_over(ext(&db), au(), hdr(), axum::Json(json!({"from_year": year.parse::<i64>().unwrap()}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(bal::balance_import(ext(&db), au(), hdr(), axum::Json(json!({"year": year.parse::<i64>().unwrap(), "text": "nv1\t3\tghi chú\nkhongco\t1", "apply": true}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["valid"], json!(1));
    // người thường không quản lý được (lớp 1)
    let nv = user(3, 1, &[], &[]);
    let (st, _) = body(bal::settings_put(ext(&db), AuthUser(nv.clone()), hdr(), axum::Json(json!({}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = body(bal::balance_all(ext(&db), AuthUser(nv.clone()), qs(&[])).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = body(bal::balance_get(ext(&db), AuthUser(nv.clone()), qs(&[("user_id", "4")])).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = body(bal::ledger(ext(&db), AuthUser(nv), qs(&[("user_id", "4")])).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn ngh_bu_va_leave_summary() {
    let db = setup().await;
    let env = Env::load(&db).await;
    let wd = crate::meetings::add_days(&crate::meetings::today_str(), -7); // ngày làm thêm trong quá khứ
    let g = env.upsert_comp_grant(3, "overtime", 77, &wd, 8.0, Some(5), None).await.unwrap().unwrap();
    assert_eq!(g["days"], json!(1.0));
    let again = env.upsert_comp_grant(3, "overtime", 77, &wd, 8.0, Some(5), None).await.unwrap().unwrap();
    assert_eq!(again["grant_id"], g["grant_id"]);
    assert_eq!(f_of(&env.comp_balance(3, 0).await, "available"), 1.0);
    let nb: i64 = sqlx::query_scalar("SELECT id FROM to_types WHERE code = 'NB'").fetch_one(&db).await.unwrap();
    let d = work_day(&db, 3).await;
    let (st, v) = body(req::create(ext(&db), AuthUser(user(3, 1, &[], &[])), hdr(), axum::Json(json!({"type_id": nb, "from_date": d, "reason": "nghỉ bù"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(f_of(&env.comp_balance(3, 0).await, "available"), 0.0);
    assert_eq!(env.revoke_comp_grant("overtime", 77, Some(5), None).await.unwrap(), 0.0); // đã giữ chỗ hết
    let s = bal::leave_summary(&env, 3, &d, &d).await.unwrap();
    assert_eq!(s["nonWorkingDays"], json!(0.0)); // chưa duyệt
}

#[test]
fn dinh_dang_va_lich() {
    assert_eq!(fmt_n(1.5), "1,5");
    assert_eq!(fmt_n(2.0), "2");
    assert_eq!(fmt_h(1.5), "1 giờ 30 phút");
    assert_eq!(add_months("2026-01-31", 1), "2026-02-28");
    assert_eq!(fund::parse_expiry("31/03"), Some((31, 3)));
    assert_eq!(fund::parse_expiry("31/02"), None);
    let cal = Cal::default();
    assert!(cal.is_working("2026-12-11")); // thứ Sáu
    assert!(!cal.is_working("2026-12-12")); // thứ Bảy
    assert_eq!(cal.add_working_days("2026-12-11", 1), "2026-12-14");
    assert_eq!(cal.working_days_between("2026-12-07", "2026-12-13"), 5);
}

#[tokio::test]
async fn gan_tep_va_su_kien_khong_lo_ly_do() {
    let db = setup().await;
    let pn = pn_type_id(&db).await;
    let d = work_day(&db, 6).await;
    // Tệp 1 của chính người nộp, tệp 2 của người khác.
    sqlx::query("INSERT INTO files (id, original_name, uploaded_by) VALUES (1, 'a.pdf', 3), (2, 'b.pdf', 4)").execute(&db).await.unwrap();
    let (st, v) = body(req::create(ext(&db), AuthUser(user(3, 1, &[], &[])), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "bí mật", "file_ids": [1, 2]}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let rid = v["id"].as_i64().unwrap();
    let linked: Vec<i64> = sqlx::query_scalar("SELECT id FROM files WHERE entity = 'timeoff_request' AND entity_id = ?").bind(rid).fetch_all(&db).await.unwrap();
    assert_eq!(linked, vec![1], "không được gắn tệp của người khác");
    let x = Env::load(&db).await.get_req(rid).await.unwrap().unwrap();
    let p = approved_payload(&x, "nv1", 1);
    assert_eq!(p["id"], json!(rid));
    assert_eq!(p["type"], json!("timeoff_request"));
    assert!(!p.to_string().contains("bí mật"));
}

#[tokio::test]
async fn nhap_quy_phep_nhan_tieu_de_co_va_khong_dau() {
    let db = setup().await;
    let hr = user(5, 3, &[PERM_MANAGE], &[]);
    for head in ["Tên đăng nhập;Họ và tên;Phép tồn năm trước", "ten dang nhap;ho ten;phep ton"] {
        let text = format!("{head}\nnv1;Người khác;2,5");
        let (st, v) = body(bal::balance_import(ext(&db), AuthUser(hr.clone()), hdr(), axum::Json(json!({"year": 2026, "text": text}))).await).await;
        assert_eq!(st, StatusCode::OK, "{v}");
        assert_eq!(v["header"], json!(true), "{v}");
        assert_eq!(v["rows"][0]["after"]["carried_over"], json!(2.5), "{v}");
        assert!(v["rows"][0]["warning"].as_str().unwrap_or("").contains("khác họ tên"), "{v}");
    }
}

#[tokio::test]
async fn duyet_hang_loat_giu_nguyen_quyen_tung_don() {
    let db = setup().await;
    let pn = pn_type_id(&db).await;
    let mut ids = vec![];
    for (uid, dep, n) in [(3, 1, 6), (4, 2, 8)] {
        let d = work_day(&db, n).await;
        let (st, v) = body(req::create(ext(&db), AuthUser(user(uid, dep, &[], &[])), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "to_date": d, "reason": "Việc gia đình"}))).await).await;
        assert_eq!(st, StatusCode::OK, "{v}");
        ids.push(v["id"].as_i64().unwrap());
    }
    let svc = TimeoffSvc(db.clone());
    // người không phải người duyệt: không đơn nào qua
    let r = super::bulk_run(&svc, &user(2, 1, &[], &[1]), &hdr(), ids.clone(), json!(null)).await;
    assert!(r.approved.is_empty());
    assert_eq!(r.failed.len(), 2);
    // người duyệt: đơn không tồn tại lỗi riêng, hai đơn còn lại vẫn qua
    let mut with_missing = ids.clone();
    with_missing.insert(0, 9999);
    let r = super::bulk_run(&svc, &user(1, 2, &[], &[]), &hdr(), with_missing, json!(null)).await;
    assert_eq!(r.approved, ids);
    assert_eq!(r.failed.len(), 1);
    assert_eq!(super::bulk_ids(&json!({"ids": [3, 3, -1, "x", 2]})), vec![3, 2]);
}

/// Đơn của Giám đốc và ví dụ biến mẫu in: chưa đặt `org.*` thì y như cũ, đặt rồi thì theo cấu hình.
#[tokio::test]
async fn ten_co_quan_theo_cau_hinh() {
    let db = setup().await;
    let pn = pn_type_id(&db).await;
    let vi_du = |v: &[serde_json::Value], k: &str| v.iter().find(|x| x["key"] == k).unwrap()["example"].as_str().unwrap().to_string();
    for (n, cap_tren, chu_quan, noi_den) in [
        (6, "UBND phường Bình Quới", "ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI", "UBND phường"),
        (8, "UBND xã Thử", "ỦY BAN NHÂN DÂN XÃ THỬ", "UBND xã Thử"),
    ] {
        if n == 8 {
            sqlx::query("INSERT INTO settings (key, value) VALUES ('org.parent', '\"Ủy ban nhân dân xã Thử\"')").execute(&db).await.unwrap();
        }
        let v = tpl::variables(&db).await;
        assert_eq!(vi_du(&v, "co_quan_chu_quan_in_hoa"), chu_quan);
        assert_eq!(vi_du(&v, "dia_diem"), noi_den);
        assert_eq!(vi_du(&v, "co_quan_in_hoa"), "BAN QUẢN LÝ DỰ ÁN ĐẦU TƯ XÂY DỰNG PHƯỜNG BÌNH QUỚI");
        let d = work_day(&db, n).await;
        let (st, v) = body(req::create(ext(&db), AuthUser(user(1, 2, &[], &[])), hdr(), axum::Json(json!({"type_id": pn, "from_date": d, "reason": "Việc gia đình"}))).await).await;
        assert_eq!(st, StatusCode::OK, "{v}");
        let (basis, note): (String, String) = sqlx::query_as("SELECT approver_basis, decision_note FROM to_requests WHERE id = ?").bind(v["id"].as_i64().unwrap()).fetch_one(&db).await.unwrap();
        assert_eq!(basis, format!("Đơn của Giám đốc: tự đăng ký, ghi nhận để báo cáo {cap_tren}"));
        assert_eq!(note, format!("Giám đốc tự đăng ký; ghi nhận, Phòng HCTH tổng hợp báo cáo {cap_tren}"));
        let tin: String = sqlx::query_scalar("SELECT body FROM notifications WHERE type = 'timeoff.self' ORDER BY id DESC LIMIT 1").fetch_one(&db).await.unwrap();
        let ngan = if n == 6 { "UBND phường" } else { cap_tren };
        assert!(tin.ends_with(&format!("tổng hợp báo cáo {ngan}.")), "{tin}");
    }
}
