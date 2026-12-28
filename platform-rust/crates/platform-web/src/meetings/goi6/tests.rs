use super::*;

async fn db() -> SqlitePool {
    let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    platform_core::migrate::run(&db).await.unwrap();
    for s in [
        "INSERT INTO users (id, username, password_hash, full_name, status) VALUES (901,'u901','x','Người A','active'), (902,'u902','x','Người B','active')",
        "INSERT INTO mt_meetings (id, title, start_at, end_at, chair_id, created_by, updated_at, series_id) VALUES \
         (1,'BÍ MẬT kỳ trước','2026-12-01 08:00:00','2026-12-01 09:00:00',901,901,'2026-12-01 09:00:00',5), \
         (2,'BÍ MẬT kỳ này','2026-12-08 08:00:00','2026-12-08 09:00:00',901,901,'2026-12-02 09:00:00',5), \
         (3,'BÍ MẬT chồng giờ','2026-12-08 08:30:00','2026-12-08 10:00:00',901,901,'2026-12-02 09:00:00',NULL)",
        "INSERT INTO mt_members (meeting_id, user_id) VALUES (2,901), (3,901)",
        "INSERT INTO mt_conclusions (id, meeting_id, content, sort_order) VALUES (1,1,'Việc tồn',1)",
    ] {
        sqlx::query(s).execute(&db).await.unwrap();
    }
    db
}
fn user(id: i64) -> User {
    User { id, username: format!("u{id}"), perms: vec![], is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
}
async fn json_of(r: Out) -> (StatusCode, Value) {
    let r = match r { Ok(r) | Err(r) => r };
    let st = r.status();
    let b = axum::body::to_bytes(r.into_body(), 1 << 20).await.unwrap();
    (st, serde_json::from_slice(&b).unwrap_or_else(|_| json!(String::from_utf8_lossy(&b))))
}

#[tokio::test]
async fn availability_returns_only_merged_time_ranges() {
    let svc = MeetingService::new(db().await);
    let p = AvailQ { user_ids: Some("901,901,999".into()), date: Some("2026-12-08".into()), ..Default::default() };
    let (st, v) = json_of(availability(Extension(svc), AuthUser(user(902)), Query(p)).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(v["users"].as_array().unwrap().len(), 1);
    assert_eq!(v["users"][0]["busy"], json!([{"start_at": "2026-12-08 08:00:00", "end_at": "2026-12-08 10:00:00", "status": "busy"}]));
    assert!(!v.to_string().contains("BÍ MẬT"));
}

#[tokio::test]
async fn carry_over_and_ics_require_view_permission() {
    let svc = MeetingService::new(db().await);
    let (st, _) = json_of(carry_over(Extension(svc.clone()), AuthUser(user(902)), Path(2)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = json_of(ics_file(Extension(svc.clone()), AuthUser(user(902)), Path(2)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (_, v) = json_of(carry_over(Extension(svc), AuthUser(user(901)), Path(2)).await).await;
    assert_eq!(v["items"][0]["content"], "Việc tồn");
}

#[test]
fn ics_marks_cancel_and_bumps_sequence() {
    let a = meeting_ics(7, "Giao ban; tuần", "2026-12-08 08:00:00", "2026-12-08 09:00:00", "P1", false, "2026-12-01 08:00:00", None);
    let b = meeting_ics(7, "Giao ban; tuần", "2026-12-08 08:00:00", "2026-12-08 09:00:00", "P1", true, "2026-12-02 08:00:00", None);
    assert!(a.contains("UID:meeting-7@qtdh-binhquoi") && a.contains("SUMMARY:Giao ban\\; tuần") && a.contains("STATUS:CONFIRMED"));
    assert!(b.contains("STATUS:CANCELLED") && b.contains("METHOD:CANCEL"));
    let seq = |s: &str| s.lines().find_map(|l| l.strip_prefix("SEQUENCE:")).unwrap().parse::<i64>().unwrap();
    assert!(seq(&b) > seq(&a) && seq(&b) < i32::MAX as i64);
}

#[test]
fn leave_state_and_link_rules() {
    let w = ["07:30".to_string(), "11:30".to_string(), "13:00".to_string(), "17:00".to_string()];
    assert_eq!(leave_span("day", "2026-12-08", "pm", "2026-12-09", "am", None, None, &w), ("2026-12-08 13:00:00".into(), "2026-12-09 11:30:00".into()));
    assert_eq!(leave_span("hour", "2026-12-08", "full", "2026-12-08", "full", Some("09:00"), Some("10:00"), &w).1, "2026-12-08 10:00:00");
    assert_eq!(meeting_state("scheduled", "2026-12-08 08:00:00", "2026-12-08 09:00:00", None, "2026-12-08 08:30:00"), "live");
    assert_eq!(meeting_state("scheduled", "2026-12-08 08:00:00", "2026-12-08 09:00:00", Some("ended"), "2026-12-08 08:30:00"), "ended");
    assert_eq!(meeting_state("cancelled", "a", "b", Some("live"), "c"), "cancelled");
    assert!(valid_link("https://hop.example.vn/a") && !valid_link("javascript:alert(1)") && !valid_link("https://a b"));
}

#[tokio::test]
async fn guest_accounts_cannot_probe_availability() {
    let svc = MeetingService::new(db().await);
    sqlx::query("UPDATE users SET account_type = 'guest' WHERE id = 902").execute(&svc.db).await.unwrap();
    let p = AvailQ { user_ids: Some("901".into()), date: Some("2026-12-08".into()), ..Default::default() };
    let (st, v) = json_of(availability(Extension(svc), AuthUser(user(902)), Query(p)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert!(!v.to_string().contains("busy\""));
}