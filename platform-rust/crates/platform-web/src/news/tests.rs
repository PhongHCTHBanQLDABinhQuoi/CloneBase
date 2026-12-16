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
