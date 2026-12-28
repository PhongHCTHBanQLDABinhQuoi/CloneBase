//! Kiểm thử đơn vị cho phần thuần (không cần CSDL). Luồng HTTP đã kiểm tay trên bản sao app.db.

use super::*;

#[test]
fn sanitize_drops_scripts_and_handlers() {
    let out = html::sanitize(r#"<p onclick="x()" style="a">Chào <script>alert(1)</script><img src=x onerror=alert(1)><b>bạn</p>"#);
    assert_eq!(out, "<p>Chào <b>bạn</b></p>");
}

#[test]
fn sanitize_links() {
    for bad in ["javascript:alert(1)", "java&#115;cript:alert(1)", "data:text/html,x", "//evil.example", "jav\tascript:alert(1)"] {
        assert_eq!(html::sanitize(&format!("<a href=\"{bad}\">x</a>")), "<a>x</a>", "{bad}");
    }
    assert_eq!(html::sanitize("<a href='/news/1'>x</a>"), "<a href=\"/news/1\">x</a>");
}

#[test]
fn sanitize_escapes_stray_brackets() {
    assert_eq!(html::sanitize("a < b & \"c\""), "a &lt; b &amp; &quot;c&quot;");
    assert_eq!(html::sanitize("<a title=\"x>y\">t</a>"), "<a title=\"x&gt;y\">t</a>");
    assert!(!html::sanitize("<scr<script>ipt>alert(1)</script>").contains("<script"));
    assert_eq!(html::to_text("<h2>Tiêu đề</h2><p>nội&nbsp;dung</p>"), "Tiêu đề nội dung");
}

#[test]
fn datetime_formats() {
    assert_eq!(datetime("2026-12-16T08:30", "x").ok().unwrap(), "2026-12-16 08:30:00");
    assert_eq!(datetime("2026-12-16", "x").ok().unwrap(), "2026-12-16");
    assert!(datetime("16/12/2026", "x").is_err());
    assert!(datetime("2026-12-16 8h", "x").is_err());
}

#[test]
fn upload_path_rejects_traversal() {
    assert!(kb::upload_path("2026/12/a.pdf").is_some());
    for bad in ["../secret", "2026/../../x", "/etc/passwd", "C:\\x", ""] {
        assert!(kb::upload_path(bad).is_none(), "{bad}");
    }
}

#[test]
fn tags_and_birthdays() {
    assert_eq!(kb::norm_tags(&json!("A, b ;a")), vec!["a", "b"]);
    assert_eq!(inside::month_day("1990-02-28"), Some((2, 28)));
    assert_eq!(inside::month_day("28/02/1990"), Some((2, 28)));
    assert_eq!(inside::month_day("x"), None);
}

#[tokio::test]
async fn can_xac_nhan_chi_bai_quan_trong_nhin_thay_duoc_va_chua_xac_nhan() {
    let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    platform_core::migrate::run(&db).await.unwrap();
    for sql in [
        "INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A','active'), (2,'b','B','active')",
        "INSERT INTO news_posts (id, title, important, status, publish_at, author_id) VALUES \
         (1,'phải đọc',1,'published','2020-01-01 00:00:00',1), (2,'bài thường',0,'published','2020-01-01 00:00:00',1), \
         (3,'nháp',1,'draft','2020-01-01 00:00:00',1), (4,'hẹn giờ',1,'published','2999-01-01 00:00:00',1)",
    ] {
        sqlx::query(sql).execute(&db).await.unwrap();
    }
    let svc = NewsService::new(db.clone());
    let b = platform_core::rbac::load_user(&db, 2).await.unwrap().unwrap();
    let ids = |v: Vec<Value>| v.iter().filter_map(|x| x["id"].as_i64()).collect::<Vec<_>>();
    assert_eq!(ids(posts::pending_confirm(&svc, &b).await.unwrap()), vec![1]);
    sqlx::query("INSERT INTO news_reads (post_id, user_id, read_at, confirmed_at) VALUES (1,2,'2020-01-02','2020-01-02')").execute(&db).await.unwrap();
    assert!(posts::pending_confirm(&svc, &b).await.unwrap().is_empty());
}

#[tokio::test]
async fn tat_thong_bao_bai_thi_khong_nhan_nua() {
    let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    platform_core::migrate::run(&db).await.unwrap();
    for sql in [
        "INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A','active'), (2,'b','B','active'), (3,'c','C','active')",
        "INSERT INTO news_mutes (post_id, user_id, created_at) VALUES (7, 2, '2020-01-01')",
    ] {
        sqlx::query(sql).execute(&db).await.unwrap();
    }
    let svc = NewsService::new(db);
    assert_eq!(svc.notify(&[2, 3], "news.reply", "t", None, "/news/7", ("news_post", 7), Some(1)).await, 1);
    // Bài khác không bị ảnh hưởng.
    assert_eq!(svc.notify(&[2, 3], "news.reply", "t", None, "/news/8", ("news_post", 8), Some(1)).await, 2);
}
