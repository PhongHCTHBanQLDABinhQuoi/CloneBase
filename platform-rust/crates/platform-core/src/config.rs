//! Cấu hình đọc từ biến môi trường (nạp từ `.env` bởi binary).

use std::env;

/// Cấu hình runtime của nền tảng.
#[derive(Debug, Clone)]
pub struct Config {
    /// Chuỗi kết nối PostgreSQL, ví dụ `postgres://user:pw@localhost:5432/db?sslmode=disable`.
    pub database_url: String,
    /// Chuỗi kết nối Redis, ví dụ `redis://:pw@localhost:6379`.
    pub redis_url: String,
    /// Địa chỉ HTTP lắng nghe, mặc định `127.0.0.1:8080`.
    pub bind_addr: String,
    /// Đặt cờ `Secure` cho cookie phiên. Bật ở production (HTTPS); tắt khi dev HTTP localhost
    /// (cookie Secure bị trình duyệt loại bỏ trên http). Biến `COOKIE_SECURE=1/true`.
    pub cookie_secure: bool,
    /// Upstream app Node (strangler-fig): mọi route CHƯA port ở Rust sẽ proxy sang đây.
    /// Biến `NODE_UPSTREAM`, mặc định `http://127.0.0.1:8081` (Node chạy cổng nội bộ 8081;
    /// gateway Rust giữ cổng trước 8080). Để trống "" ⇒ tắt proxy (route lạ trả 502).
    pub node_upstream: String,
}

impl Config {
    /// Đọc cấu hình từ môi trường. Thiếu biến bắt buộc → lỗi.
    pub fn from_env() -> Result<Self, ConfigError> {
        Ok(Self {
            database_url: require("DATABASE_URL")?,
            redis_url: require("REDIS_URL")?,
            bind_addr: env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string()),
            cookie_secure: matches!(
                env::var("COOKIE_SECURE").unwrap_or_default().as_str(),
                "1" | "true" | "TRUE"
            ),
            node_upstream: env::var("NODE_UPSTREAM")
                .unwrap_or_else(|_| "http://127.0.0.1:8081".to_string()),
        })
    }
}

fn require(key: &str) -> Result<String, ConfigError> {
    env::var(key).map_err(|_| ConfigError::Missing(key.to_string()))
}

/// Lỗi cấu hình.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("thiếu biến môi trường bắt buộc: {0}")]
    Missing(String),
}
