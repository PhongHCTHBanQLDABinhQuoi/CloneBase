//! Kiểm thử portal trên SQLite trong bộ nhớ: migration thật + bảng lõi Node (settings/holidays/audit_logs/notifications) tạo tay.
use super::*;
use axum::extract::{Path, Query};
use axum::http::{HeaderMap, StatusCode};
use sqlx::sqlite::SqlitePoolOptions;

async fn setup() -> SqlitePool {
    let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    for ddl in [
        "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_by INTEGER, updated_at TEXT)",
        "CREATE TABLE holidays (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL, part TEXT NOT NULL DEFAULT 'full', kind TEXT NOT NULL DEFAULT 'holiday')",
        "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL)",
    ] {
        sqlx::query(ddl).execute(&db).await.unwrap();
    }
    platform_core::migrate::run(&db).await.unwrap();
    sqlx::query("INSERT INTO departments (id, name, head_user_id, leader_user_id) VALUES (1, 'Phòng A', 2, 1)").execute(&db).await.unwrap();
    for (id, un) in [(1, "giamdoc"), (2, "truongphong"), (3, "nv1"), (4, "nv2")] {
        sqlx::query("INSERT INTO users (id, username, full_name, department_id, status, joined_at, must_change_password) VALUES (?, ?, ?, 1, 'active', '2020-01-15', 0)").bind(id).bind(un).bind(un).execute(&db).await.unwrap();
    }
    db
}
fn user(id: i64) -> User {
    User { id, username: format!("u{id}"), perms: vec![], is_admin: false, department_id: Some(1), is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
}
fn hdr() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("x-requested-with", "qtdh".parse().unwrap());
    h
}
fn ext(db: &SqlitePool) -> Db {
    Extension(PortalDb(db.clone()))
}
async fn body(r: Result<Response, Response>) -> (StatusCode, String) {
    let resp = match r { Ok(x) | Err(x) => x };
    let st = resp.status();
    (st, String::from_utf8(axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap().to_vec()).unwrap())
}
fn js(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}
fn qs(p: &[(&str, &str)]) -> Query<HashMap<String, String>> {
    Query(p.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
}

#[tokio::test]
async fn cong_chi_tra_du_lieu_cua_chinh_minh() {
    let db = setup().await;
    let td = today_str();
    let due = format!("{td} 17:00:00");
    for (id, who) in [(1, 3), (2, 4)] {
        sqlx::query("INSERT INTO tasks (id, title, assignee_id, assigner_id, status, due_date, created_by) VALUES (?, ?, ?, 1, 'todo', ?, 1)").bind(id).bind(format!("Việc của {who}")).bind(who).bind(&due).execute(&db).await.unwrap();
    }
    sqlx::query("INSERT INTO to_requests (user_id, type_id, type_code, type_name, kind, from_date, from_part, to_date, to_part, days, status) VALUES (4, 1, 'annual', 'Nghỉ phép năm', 'leave', ?, 'full', ?, 'full', 1, 'approved')").bind(&td).bind(&td).execute(&db).await.unwrap();
    sqlx::query("INSERT INTO gl_periods (id, name, year, start_date, end_date) VALUES (1, 'Quý 4', 2026, '2026-10-01', '2026-12-31')").execute(&db).await.unwrap();
    sqlx::query("INSERT INTO gl_goals (period_id, owner_id, title, progress) VALUES (1, 3, 'Mục tiêu A', 40), (1, 4, 'Mục tiêu B', 10)").execute(&db).await.unwrap();
    let (st, b) = body(home(ext(&db), AuthUser(user(3))).await).await;
    assert_eq!(st, StatusCode::OK, "{b}");
    let v = js(&b);
    assert_eq!(v["profile"]["id"], json!(3));
    assert_eq!(v["profile"]["manager"]["id"], json!(2), "quản lý = trưởng phòng");
    assert!(v["profile"]["seniority"]["text"].as_str().unwrap().contains("năm"));
    let blocks = v["blocks"].as_array().unwrap();
    assert!(blocks.iter().all(|x| x.get("error").is_none()), "không khối nào lỗi SQL: {b}");
    let tasks = blocks.iter().find(|x| x["key"] == "tasks").unwrap();
    assert_eq!(tasks["items"][0]["value"], json!("1"), "chỉ đếm việc của chính mình");
    assert_eq!(tasks["list"].as_array().unwrap().len(), 1);
    assert!(blocks.iter().any(|x| x["key"] == "timeoff"));
    let goals = blocks.iter().find(|x| x["key"] == "goals").unwrap();
    assert_eq!(goals["list"].as_array().unwrap().len(), 1);
    assert_eq!(goals["list"][0]["badge"], json!("40%"));
    // đơn nghỉ của người khác không lọt vào lịch của nv1
    let (st, b) = body(calendar(ext(&db), AuthUser(user(3)), qs(&[("from", &td), ("to", &td)])).await).await;
    assert_eq!(st, StatusCode::OK, "{b}");
    let c = js(&b);
    let items = c["items"].as_array().unwrap();
    assert_eq!(items.len(), 1, "{b}");
    assert_eq!(items[0]["source"], json!("tasks"));
    assert!(c["sources"].as_array().unwrap().iter().all(|s| s.get("error").is_none()), "{b}");
    // tham số user_id bị bỏ qua
    let (_, b) = body(calendar(ext(&db), AuthUser(user(3)), qs(&[("from", &td), ("to", &td), ("user_id", "4")])).await).await;
    assert_eq!(js(&b)["items"].as_array().unwrap().len(), 1);
    let (_, b) = body(calendar(ext(&db), AuthUser(user(4)), qs(&[("from", &td), ("to", &td)])).await).await;
    assert_eq!(js(&b)["items"][0]["source"], json!("timeoff"));
    // khoảng ngày sai
    let (st, _) = body(calendar(ext(&db), AuthUser(user(3)), qs(&[("from", "2026-02-01"), ("to", "2026-01-01")])).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, _) = body(calendar(ext(&db), AuthUser(user(3)), qs(&[("from", "2020-01-01"), ("to", "2022-01-01")])).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, ics_txt) = body(calendar_ics(ext(&db), AuthUser(user(3)), qs(&[("from", &td), ("to", &td)])).await).await;
    assert_eq!(st, StatusCode::OK);
    assert!(ics_txt.starts_with("BEGIN:VCALENDAR") && ics_txt.contains("SUMMARY:Hạn: Việc của 3") && ics_txt.contains("END:VCALENDAR"));
    assert!(!ics_txt.contains("Việc của 4"));
}

#[tokio::test]
async fn vong_doi_ma_ical() {
    let db = setup().await;
    let td = today_str();
    sqlx::query("INSERT INTO tasks (id, title, assignee_id, assigner_id, status, due_date, created_by) VALUES (1, 'Việc riêng', 3, 1, 'doing', ?, 1)").bind(format!("{td} 09:00:00")).execute(&db).await.unwrap();
    let (st, _) = body(ical_new(ext(&db), AuthUser(user(3)), HeaderMap::new()).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "thiếu CSRF");
    let (_, b) = body(ical_get(ext(&db), AuthUser(user(3))).await).await;
    assert_eq!(js(&b)["active"], json!(false));
    let (st, b) = body(ical_new(ext(&db), AuthUser(user(3)), hdr()).await).await;
    assert_eq!(st, StatusCode::OK, "{b}");
    let v = js(&b);
    let path = v["path"].as_str().unwrap().to_string();
    let tok = path.rsplit('/').next().unwrap().to_string();
    // DB chỉ lưu băm, không lưu mã thật
    let stored: String = sqlx::query_scalar("SELECT token_hash FROM portal_ical_tokens WHERE user_id = 3").fetch_one(&db).await.unwrap();
    assert_ne!(stored, tok.trim_end_matches(".ics"));
    assert_eq!(stored.len(), 64);
    // nguồn công khai trả lịch của đúng người
    let (st, feed) = body(ical_feed(ext(&db), HeaderMap::new(), Path(tok.clone())).await).await;
    assert_eq!(st, StatusCode::OK, "{feed}");
    assert!(feed.contains("Việc riêng"));
    let n: i64 = sqlx::query_scalar("SELECT use_count FROM portal_ical_tokens WHERE user_id = 3").fetch_one(&db).await.unwrap();
    assert_eq!(n, 1);
    // mã sai / ngắn → 404
    let (st, _) = body(ical_feed(ext(&db), HeaderMap::new(), Path("abc.ics".into())).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (st, _) = body(ical_feed(ext(&db), HeaderMap::new(), Path(format!("{}.ics", "a".repeat(64)))).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    // tạo lại → mã cũ bị thu hồi
    let (_, b2) = body(ical_new(ext(&db), AuthUser(user(3)), hdr()).await).await;
    let tok2 = js(&b2)["path"].as_str().unwrap().rsplit('/').next().unwrap().to_string();
    assert_ne!(tok, tok2);
    let (st, _) = body(ical_feed(ext(&db), HeaderMap::new(), Path(tok)).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    // người khác không thu hồi hộ được mã của mình
    let (_, b) = body(ical_revoke(ext(&db), AuthUser(user(4)), hdr()).await).await;
    assert_eq!(js(&b)["revoked"], json!(0));
    let (_, b) = body(ical_revoke(ext(&db), AuthUser(user(3)), hdr()).await).await;
    assert_eq!(js(&b)["revoked"], json!(1));
    let (st, _) = body(ical_feed(ext(&db), HeaderMap::new(), Path(tok2)).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    // tài khoản bị khóa → 404
    let (_, b3) = body(ical_new(ext(&db), AuthUser(user(3)), hdr()).await).await;
    let tok3 = js(&b3)["path"].as_str().unwrap().rsplit('/').next().unwrap().to_string();
    sqlx::query("UPDATE users SET status = 'locked' WHERE id = 3").execute(&db).await.unwrap();
    let (st, _) = body(ical_feed(ext(&db), HeaderMap::new(), Path(tok3)).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn khach_va_pham_vi_xem() {
    let db = setup().await;
    let td = today_str();
    let run = |sql: &'static str| {
        let db = db.clone();
        async move { sqlx::query(sql).execute(&db).await.unwrap() }
    };
    run("INSERT INTO departments (id, name) VALUES (2, 'Phòng B')").await;
    run("INSERT INTO news_posts (id, type, title, audience, author_id, status, publish_at) VALUES (1, 'post', 'Bài phòng A', 'depts', 1, 'published', '2020-01-01 00:00:00'), (2, 'post', 'Bài phòng B', 'depts', 1, 'published', '2020-01-01 00:00:00')").await;
    run("INSERT INTO news_post_depts (post_id, department_id) VALUES (1, 1), (2, 2)").await;
    let (_, b) = body(home(ext(&db), AuthUser(user(3))).await).await;
    assert!(b.contains("Bài phòng A") && !b.contains("Bài phòng B"), "tin theo phòng: {b}");
    // họp toàn cơ quan: khách không được mời thì không thấy
    sqlx::query("INSERT INTO mt_meetings (title, start_at, end_at, status, all_staff, chair_id, created_by) VALUES ('Họp toàn Ban', ?, ?, 'scheduled', 1, 1, 1)")
        .bind(format!("{td} 08:00:00")).bind(format!("{td} 09:00:00")).execute(&db).await.unwrap();
    run("UPDATE users SET account_type = 'guest', allowed_modules = '[\"meetings\",\"hrm\"]' WHERE id = 4").await;
    for r in [home(ext(&db), AuthUser(user(4))).await, calendar(ext(&db), AuthUser(user(4)), qs(&[])).await, ical_get(ext(&db), AuthUser(user(4))).await, ical_new(ext(&db), AuthUser(user(4)), hdr()).await] {
        let (st, b) = body(r).await;
        assert_eq!(st, StatusCode::FORBIDDEN, "khách chưa được cấp portal: {b}");
    }
    run("UPDATE users SET allowed_modules = '[\"portal\",\"meetings\",\"hrm\"]' WHERE id = 4").await;
    let (st, b) = body(calendar(ext(&db), AuthUser(user(4)), qs(&[("from", &td), ("to", &td)])).await).await;
    assert_eq!(st, StatusCode::OK, "{b}");
    assert!(!b.contains("Họp toàn Ban"), "{b}");
    let (_, b) = body(calendar(ext(&db), AuthUser(user(3)), qs(&[("from", &td), ("to", &td)])).await).await;
    assert!(b.contains("Họp toàn Ban"), "{b}");
    // chưa đổi mật khẩu lần đầu → 403; hết hạn → 401, ngày hết hạn là hôm nay vẫn dùng được
    run("UPDATE users SET must_change_password = 1 WHERE id = 3").await;
    assert_eq!(body(home(ext(&db), AuthUser(user(3))).await).await.0, StatusCode::FORBIDDEN);
    sqlx::query("UPDATE users SET must_change_password = 0, expires_at = ? WHERE id = 3").bind(&td).execute(&db).await.unwrap();
    assert_eq!(body(home(ext(&db), AuthUser(user(3))).await).await.0, StatusCode::OK);
    run("UPDATE users SET expires_at = '2020-01-01' WHERE id = 3").await;
    assert_eq!(body(home(ext(&db), AuthUser(user(3))).await).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn url_tuyet_doi() {
    let db = setup().await;
    let mut h = hdr();
    h.insert("host", "noi-bo.example.test".parse().unwrap());
    let (_, b) = body(ical_new(ext(&db), AuthUser(user(3)), h.clone()).await).await;
    assert!(js(&b)["url"].as_str().unwrap().starts_with("http://noi-bo.example.test/api/public/portal/ical/"), "{b}");
    sqlx::query("INSERT INTO settings (key, value) VALUES ('mail.app_url', '\"https://app.example.test/\"')").execute(&db).await.unwrap();
    let (_, b) = body(ical_new(ext(&db), AuthUser(user(3)), h).await).await;
    assert!(js(&b)["url"].as_str().unwrap().starts_with("https://app.example.test/api/public/"), "{b}");
    let item = ev("x-1".into(), "tasks", "T".into(), "2026-12-14 09:00:00", "2026-12-14 09:00:00", false, None, "/tasks/1".into(), None);
    assert!(ics(&[item], "n", Some("https://app.example.test")).contains("URL:https://app.example.test/#/tasks/1"));
}

#[test]
fn ics_va_dinh_dang() {
    let long = "x".repeat(200);
    let folded = fold(&format!("SUMMARY:{long}"));
    assert!(folded.split("\r\n").all(|l| l.len() <= 75));
    assert_eq!(folded.replace("\r\n ", ""), format!("SUMMARY:{long}"));
    assert_eq!(ics_esc("a,b;c\nd"), r"a\,b\;c\nd");
    assert_eq!(dt_ics("2026-12-11 09:30:00"), "20261211T093000");
    assert_eq!(fmt_n(1234.5, 1), "1.234,5");
    assert_eq!(fmt_n(2.0, 1), "2");
    assert_eq!(fmt_d("2026-12-11"), "11/12/2026");
    assert_eq!(lnk(Some("//evil.com")), Value::Null);
    assert_eq!(lnk(Some("#/tasks/1")), json!("/tasks/1"));
    assert_eq!(days_from_civil(1970, 1, 1), 0);
    assert_eq!(month_len(2028, 2), 29);
}
