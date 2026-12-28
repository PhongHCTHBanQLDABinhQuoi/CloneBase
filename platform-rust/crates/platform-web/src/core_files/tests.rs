use super::*;

fn user(id: i64, perms: &[&str]) -> User {
    User {
        id,
        username: format!("u{id}"),
        perms: perms.iter().map(|p| p.to_string()).collect(),
        is_admin: perms.contains(&"*"),
        department_id: None,
        is_manager: false,
        managed_dept_ids: vec![],
        direct_report_ids: vec![],
    }
}

#[test]
fn to_int_nhu_parse_int() {
    assert_eq!(to_int(" 12abc"), Some(12));
    assert_eq!(to_int("-1"), Some(-1));
    assert_eq!(to_int("abc"), None);
    assert_eq!(to_int(""), None);
}

#[test]
fn duoi_tep_va_ten() {
    assert_eq!(ext_of("a.EXE"), "exe");
    assert_eq!(ext_of(".exe"), "");
    assert_eq!(ext_of("..exe"), "");
    assert_eq!(ext_of("a.tar.gz"), "gz");
    assert_eq!(encode_uri_component("Tờ (1)'.txt"), "T%E1%BB%9D%20(1)'.txt");
    assert_eq!(cut_name(&"ă".repeat(300)).chars().count(), 255);
    assert_eq!(clean_mime(Some("Text/Plain; charset=utf-8")), "text/plain");
    assert_eq!(clean_mime(None), "application/octet-stream");
}

#[test]
fn duong_dan_khong_thoat_khoi_kho() {
    let root = std::path::Path::new("kho");
    assert!(abs_path(root, "2026/12/x").is_ok());
    assert!(abs_path(root, "../app.db").is_err());
    assert!(abs_path(root, "/etc/passwd").is_err());
}

/// Khóa trình ký xét trước mọi quyền; loại khai `() => false` thì quản trị `*` không vượt.
#[tokio::test]
async fn khoa_trinh_ky_va_quan_tri_khong_vuot() {
    // Một kết nối duy nhất: mỗi kết nối `:memory:` là một CSDL riêng.
    let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    for sql in [
        "CREATE TABLE req_locked_files (file_id INTEGER PRIMARY KEY, request_id INTEGER)",
        "CREATE TABLE req_requests (id INTEGER PRIMARY KEY, requester_id INTEGER, status TEXT, deleted_at TEXT)",
        "INSERT INTO req_requests VALUES (1, 5, 'draft', NULL)",
        "INSERT INTO req_locked_files VALUES (10, 1)",
    ] {
        sqlx::query(sql).execute(&db).await.unwrap();
    }
    let rules = Rules::new(db, PathBuf::from("kho"));
    let admin = user(1, &["*"]);
    let owner = user(5, &[]);
    let file = |id, entity| FileRef { id, entity: Some(entity), entity_id: Some(1), uploaded_by: Some(5) };

    assert!(matches!(rules.delete(&admin, &file(10, "request")).await, Delete::Locked));
    assert!(matches!(rules.delete(&owner, &file(10, "request")).await, Delete::Locked));
    assert!(matches!(rules.delete(&owner, &file(11, "request")).await, Delete::Allow));
    assert!(matches!(rules.delete(&admin, &file(11, "request")).await, Delete::Deny));
    for t in ["citizen_petition", "citizen_reception", "chat_message", "drive_file", "esign_doc"] {
        assert!(matches!(rules.delete(&admin, &file(11, t)).await, Delete::Deny), "{t}");
    }
    // Không đọc được bảng khóa ⇒ coi là đang khóa.
    assert!(matches!(rules.delete(&admin, &file(11, "workflow_job")).await, Delete::Locked));
    // Loại không khai luật xóa: quản trị và người tải.
    assert!(matches!(rules.delete(&admin, &file(11, "task")).await, Delete::Allow));
    assert!(matches!(rules.delete(&user(9, &[]), &file(11, "task")).await, Delete::Deny));
}
