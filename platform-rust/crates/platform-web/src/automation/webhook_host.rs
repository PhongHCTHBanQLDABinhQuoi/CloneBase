//! Danh sách máy chủ webhook được phép gọi (`settings['automation.webhook_hosts']`).
//!
//! - Chưa đặt / để trống ⇒ không giới hạn.
//! - Đã đặt ⇒ máy chủ trong URL phải có trong danh sách (khớp đúng, không có ký tự đại diện). Tên miền còn được
//!   phân giải: địa chỉ không công khai chỉ được gọi khi chính địa chỉ đó cũng có trong danh sách.
//!
//! Bản Node tương ứng: `server/modules/automation/webhook-host.js` — sửa một bên thì sửa cả bên kia.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use serde_json::Value;
use sqlx::SqlitePool;

const KEY: &str = "automation.webhook_hosts";

/// Kết quả kiểm: máy chủ và các địa chỉ đã kiểm, để kết nối đúng vào đó (không phân giải lại).
#[derive(Debug)]
pub struct Pinned {
    pub host: String,
    pub addrs: Vec<SocketAddr>,
}

/// Đưa máy chủ về cùng một dạng với máy chủ mà trình gọi HTTP thực sự dùng.
fn canon(raw: &str) -> Option<String> {
    let s = raw.trim();
    let s = if s.parse::<Ipv6Addr>().is_ok() { format!("[{s}]") } else { s.to_string() };
    let u = reqwest::Url::parse(&format!("http://{s}/")).ok()?;
    // Mục chỉ là máy chủ: kèm cổng, đường dẫn, tài khoản đều không tính.
    if u.port().is_some() || u.path() != "/" || u.query().is_some() || u.fragment().is_some() || !u.username().is_empty() {
        return None;
    }
    Some(bare(u.host_str()?))
}
fn bare(host: &str) -> String {
    host.trim_start_matches('[').trim_end_matches(']').trim_end_matches('.').to_ascii_lowercase()
}

/// `None` = không giới hạn. Giá trị đã đặt mà không đọc ra được máy chủ nào thì chặn tất cả.
fn parse_list(raw: Option<&str>) -> Option<Vec<String>> {
    let raw = raw?.trim();
    let v = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
    let items: Vec<String> = match v {
        Value::Null => return None,
        Value::String(s) => s.split(|c: char| c == ',' || c == ';' || c.is_whitespace()).filter(|x| !x.is_empty()).map(String::from).collect(),
        Value::Array(a) => a.iter().map(|x| x.as_str().unwrap_or("").trim().to_string()).collect(),
        _ => return Some(vec![]),
    };
    if items.is_empty() {
        return None;
    }
    Some(items.iter().filter_map(|x| canon(x)).collect())
}

fn public_v4(a: Ipv4Addr) -> bool {
    let [x, y, z, _] = a.octets();
    !(x == 0 || a.is_private() || a.is_loopback() || a.is_link_local() || x >= 224
        || (x == 100 && (64..128).contains(&y))
        || (x == 192 && y == 0 && z == 0)
        || (x == 198 && (y == 18 || y == 19)))
}
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => public_v4(a),
        IpAddr::V6(a) => {
            let s = a.segments();
            let tail = Ipv4Addr::from((u32::from(s[6]) << 16) | u32::from(s[7]));
            if let Some(m) = a.to_ipv4_mapped() {
                return public_v4(m);
            }
            // NAT64 và 6to4 chuyển tiếp tới địa chỉ IPv4 nằm bên trong.
            if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
                return public_v4(tail);
            }
            if s[0] == 0x2002 {
                return public_v4(Ipv4Addr::from((u32::from(s[1]) << 16) | u32::from(s[2])));
            }
            (s[0] & 0xe000) == 0x2000
        }
    }
}

/// Dòng 473 — máy chủ này có nằm ngoài mạng nội bộ không (dùng cho đăng nhập một lần).
///
/// Tách riêng khỏi [`check`] vì SSO **không** dùng danh sách webhook: nhà cung cấp do quản trị tự
/// nhập, nhưng vẫn phải chặn việc trỏ vào mạng trong — một địa chỉ nội bộ ở đây là đường để người
/// nhập cấu hình bắt máy chủ gọi hộ vào chỗ họ không tới được.
pub async fn host_cong_khai(host: &str) -> bool {
    let host = bare(host);
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_public(ip);
    }
    let found = tokio::time::timeout(std::time::Duration::from_secs(10), tokio::net::lookup_host((host.as_str(), 443u16))).await;
    let Ok(Ok(found)) = found else { return false };
    let addrs: Vec<SocketAddr> = found.collect();
    !addrs.is_empty() && addrs.iter().all(|a| is_public(a.ip()))
}

/// Kiểm các địa chỉ đã phân giải của một tên miền có trong danh sách.
fn check_addrs(addrs: &[SocketAddr], list: &[String]) -> bool {
    !addrs.is_empty() && addrs.iter().all(|a| is_public(a.ip()) || list.iter().any(|x| x.parse::<IpAddr>().ok() == Some(a.ip())))
}

/// `Ok(None)` = không giới hạn; `Ok(Some(_))` = được phép, kèm địa chỉ để ghim; `Err` = bị chặn.
pub async fn check(db: &SqlitePool, url: &str) -> Result<Option<Pinned>, String> {
    let raw: Option<Option<String>> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
        .bind(KEY).fetch_optional(db).await.map_err(|_| "Không đọc được danh sách máy chủ webhook được phép".to_string())?;
    let Some(list) = parse_list(raw.flatten().as_deref()) else { return Ok(None) };
    let u = reqwest::Url::parse(url).map_err(|_| "Địa chỉ webhook không hợp lệ".to_string())?;
    let written = u.host_str().unwrap_or("").to_string();
    let host = bare(&written);
    if !list.contains(&host) {
        return Err(format!("Máy chủ “{host}” không có trong danh sách được phép gọi webhook"));
    }
    let port = u.port_or_known_default().unwrap_or(80);
    let addrs: Vec<SocketAddr> = match host.parse::<IpAddr>() {
        // Địa chỉ IP ghi thẳng trong danh sách: người cấu hình đã cho phép đích danh.
        Ok(ip) => vec![SocketAddr::new(ip, port)],
        Err(_) => {
            let found = tokio::time::timeout(std::time::Duration::from_secs(10), tokio::net::lookup_host((host.as_str(), port))).await;
            let Ok(Ok(found)) = found else { return Err(format!("Không phân giải được tên miền “{host}”")) };
            let addrs: Vec<SocketAddr> = found.collect();
            if !check_addrs(&addrs, &list) {
                return Err(format!("Tên miền “{host}” trỏ tới địa chỉ nội bộ chưa được phép gọi webhook"));
            }
            addrs
        }
    };
    Ok(Some(Pinned { host: written, addrs }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sa(s: &str) -> SocketAddr {
        SocketAddr::new(s.parse().unwrap(), 443)
    }

    #[test]
    fn list_forms() {
        assert_eq!(parse_list(None), None);
        for empty in ["", "[]", "\"\"", "null", "  "] {
            assert_eq!(parse_list(Some(empty)), None, "{empty:?}");
        }
        assert_eq!(parse_list(Some(r#"["A.Example.COM.", "::1"]"#)), Some(vec!["a.example.com".into(), "::1".into()]));
        assert_eq!(parse_list(Some(r#""a.vn, b.vn""#)), Some(vec!["a.vn".into(), "b.vn".into()]));
        assert_eq!(parse_list(Some("a.vn\nb.vn")), Some(vec!["a.vn".into(), "b.vn".into()]));
        // Đặt sai thì chặn, không mở.
        for bad in ["5", "{}", r#"["https://a.vn"]"#, r#"["a.vn:8443"]"#, r#"[""]"#] {
            assert_eq!(parse_list(Some(bad)), Some(vec![]), "{bad:?}");
        }
    }

    #[test]
    fn public_addresses() {
        for ip in ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
            "224.0.0.1", "255.255.255.255", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:0a00:0001::1"]
        {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "172.32.0.1", "2001:4860:4860::8888", "::ffff:8.8.8.8"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn resolved_addresses() {
        let list = vec!["a.vn".to_string()];
        assert!(check_addrs(&[sa("8.8.8.8")], &list));
        assert!(!check_addrs(&[sa("127.0.0.1")], &list));
        assert!(!check_addrs(&[sa("8.8.8.8"), sa("10.0.0.1")], &list));
        assert!(!check_addrs(&[], &list));
        let list = vec!["a.vn".to_string(), "10.0.0.1".to_string()];
        assert!(check_addrs(&[sa("10.0.0.1")], &list));
    }

    #[tokio::test]
    async fn check_reads_setting() {
        let db = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert!(check(&db, "http://127.0.0.1:9/").await.unwrap().is_none());
        sqlx::query("INSERT INTO settings VALUES ('automation.webhook_hosts', '[\"localhost\"]')").execute(&db).await.unwrap();
        // Tên có trong danh sách nhưng trỏ về máy này, địa chỉ chưa được liệt kê.
        assert!(check(&db, "http://localhost:9/").await.unwrap_err().contains("địa chỉ nội bộ"));
        assert!(check(&db, "http://127.0.0.1:9/").await.unwrap_err().contains("không có trong danh sách"));
        sqlx::query("UPDATE settings SET value = '[\"localhost\",\"127.0.0.1\",\"::1\"]'").execute(&db).await.unwrap();
        let p = check(&db, "http://LocalHost.:9/x").await.unwrap().unwrap();
        assert!(!p.addrs.is_empty() && p.addrs.iter().all(|a| a.port() == 9 && a.ip().is_loopback()));
        // Cách viết khác của cùng một địa chỉ được quy về một dạng.
        assert!(check(&db, "http://0x7f.1:9/").await.unwrap().is_some());
    }
}
