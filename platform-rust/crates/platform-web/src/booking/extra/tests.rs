use super::*;

fn user(id: i64, perms: &[&str]) -> User {
    User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
}
fn field(id: i64, ty: &str, required: i64) -> Field {
    Field { id, kind: "vehicle".into(), label: format!("T{id}"), ty: ty.into(), options: Some("Một\nHai".into()), required, sort_order: None }
}

#[test]
fn custom_fields_validate_type_and_required() {
    let f = [field(1, "text", 1), field(2, "number", 0), field(3, "select", 0), field(4, "date", 0)];
    assert!(check_custom(&f, None).is_err());
    assert_eq!(check_custom(&f, Some(&json!({"1": " QĐ 5 ", "2": 3, "3": "Hai"}))).unwrap(), vec![(1, "QĐ 5".into()), (2, "3".into()), (3, "Hai".into())]);
    for bad in [json!({"1": "a", "2": "x"}), json!({"1": "a", "3": "Ba"}), json!({"1": "a", "4": "31/12"}), json!([1])] {
        assert!(check_custom(&f, Some(&bad)).is_err(), "{bad}");
    }
}

#[test]
fn sla_stages() {
    let (c, s) = ("2026-12-01 08:00:00", "2026-12-05 08:00:00");
    assert_eq!(sla_stage(c, s, 8.0, "2026-12-01 13:00:00"), None);
    assert_eq!(sla_stage(c, s, 8.0, "2026-12-01 14:00:00"), Some("remind"));
    assert_eq!(sla_stage(c, s, 8.0, "2026-12-01 16:00:00"), Some("escalate"));
    // Hạn không muộn hơn giờ bắt đầu sử dụng.
    assert_eq!(sla_due(c, "2026-12-01 10:00:00", 8.0), "2026-12-01 10:00:00");
}

async fn db() -> SqlitePool {
    let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    platform_core::migrate::run(&db).await.unwrap();
    for s in [
        "INSERT INTO users (id, username, password_hash, full_name, status) VALUES (901,'u901','x','Người A','active')",
        "INSERT INTO bk_resources (id, kind, name) VALUES (1,'vehicle','Xe 1'), (2,'vehicle','Xe 2')",
        "INSERT INTO bk_groups (id, name, manager_id) VALUES (1,'Xe công',901)",
        "INSERT INTO bk_resource_groups (kind, resource_id, group_id) VALUES ('vehicle',1,1)",
    ] {
        sqlx::query(s).execute(&db).await.unwrap();
    }
    db
}

#[tokio::test]
async fn group_manager_approves_only_resources_in_group_and_loses_it_on_delete() {
    let svc = BookingService::new(db().await);
    let u = user(901, &[]);
    let (a, b) = (svc.get_resource("vehicle", 1).await.unwrap().unwrap(), svc.get_resource("vehicle", 2).await.unwrap().unwrap());
    assert!(svc.is_approver_of(&u, Some(&a)) && !svc.is_approver_of(&u, Some(&b)));
    assert!(svc.is_any_approver(&u).await.unwrap());
    sqlx::query("UPDATE bk_groups SET deleted_at = 'x'").execute(&svc.db).await.unwrap();
    let a = svc.get_resource("vehicle", 1).await.unwrap().unwrap();
    assert!(!svc.is_approver_of(&u, Some(&a)) && !svc.is_any_approver(&u).await.unwrap());
}

#[tokio::test]
async fn group_and_field_admin_need_manage_permission() {
    let svc = BookingService::new(db().await);
    let mut h = HeaderMap::new();
    h.insert("x-requested-with", "qtdh".parse().unwrap());
    let r = group_create(Extension(svc.clone()), AuthUser(user(901, &[])), h.clone(), axum::Json(json!({"name": "N"}))).await;
    assert_eq!(r.unwrap_err().status(), axum::http::StatusCode::FORBIDDEN);
    let r = field_create(Extension(svc), AuthUser(user(901, &[])), h, axum::Json(json!({"kind": "vehicle", "label": "L", "type": "text"}))).await;
    assert_eq!(r.unwrap_err().status(), axum::http::StatusCode::FORBIDDEN);
}
