//! Cấu hình đọc từ biến môi trường (nạp từ `.env` bởi binary).

use std::env;

/// Cấu hình runtime của nền tảng.
#[derive(Debug, Clone)]
pub struct Config {
    /// Chuỗi kết nối SQLite (giai đoạn chuyển tiếp — dùng chung tệp app.db với Node),
    /// ví dụ `sqlite://./data/app.db`. Biến `DATABASE_URL`.
    pub database_url: String,
    /// Chuỗi kết nối Redis (TÙY CHỌN — chỉ cho hạ tầng cũ). Rỗng ⇒ chạy không cần Redis.
    /// Biến `REDIS_URL`; thiếu ⇒ "".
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
    /// Secret chung Rust↔Node cho cầu nối sự kiện nội bộ (`POST /_internal/events`). Biến
    /// `INTERNAL_EVENT_SECRET`; cả gateway Rust lẫn app Node phải đặt CÙNG giá trị. Rỗng ⇒ cầu nối
    /// sự kiện TẮT (an toàn: Node từ chối, Rust không phát). KHÔNG commit giá trị thật (đặt ở `.env`).
    pub internal_event_secret: String,
    /// Danh sách phân hệ ĐÃ PORT ĐỦ — gateway mới mount route Rust cho chúng. Biến `PORTED_MODULES`
    /// phân tách bằng dấu phẩy, ví dụ `PORTED_MODULES=news,tasks`. Mặc định RỖNG ⇒ KHÔNG mount route
    /// module nào, mọi `/api/<module>/*` proxy sang Node (an toàn: tránh nuốt nhầm tuyến / 405 khi một
    /// phân hệ mới port MỘT PHẦN). Chỉ thêm tên khi đã phủ ĐỦ mọi tuyến + `tests/contract/<m>` 100% qua cổng.
    pub ported_modules: Vec<String>,
    /// Danh sách NHÓM TUYẾN LÕI nền tảng (`/api/*` không thuộc module) đã port đủ — gateway mới
    /// mount route Rust cho chúng. Biến `PORTED_CORE`, phân tách bằng dấu phẩy, ví dụ
    /// `PORTED_CORE=directory,comments`. Mặc định RỖNG ⇒ KHÔNG mount nhóm lõi nào, mọi tuyến lõi
    /// proxy sang Node (an toàn: tuyến lõi LUÔN bật cho mọi người dùng, không có cờ module để tắt).
    /// Tên nhóm dùng trong mã: `directory`, `avatars`, `comments`, `files`, `me`, `search`,
    /// `home`, `notifications`. Chỉ thêm tên khi `tests/contract/core` 100% qua cổng cho nhóm đó.
    pub ported_core: Vec<String>,
}

impl Config {
    /// Đọc cấu hình từ môi trường. Thiếu biến bắt buộc → lỗi.
    pub fn from_env() -> Result<Self, ConfigError> {
        Ok(Self {
            database_url: require("DATABASE_URL")?,
            redis_url: env::var("REDIS_URL").unwrap_or_default(),
            bind_addr: env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string()),
            cookie_secure: matches!(
                env::var("COOKIE_SECURE").unwrap_or_default().as_str(),
                "1" | "true" | "TRUE"
            ),
            node_upstream: env::var("NODE_UPSTREAM")
                .unwrap_or_else(|_| "http://127.0.0.1:8081".to_string()),
            internal_event_secret: env::var("INTERNAL_EVENT_SECRET").unwrap_or_default(),
            ported_modules: env::var("PORTED_MODULES")
                .unwrap_or_default()
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            ported_core: env::var("PORTED_CORE")
                .unwrap_or_default()
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
        })
    }

    /// Phân hệ `module` đã được bật (port đủ) để gateway mount route Rust? (xem `ported_modules`).
    pub fn is_ported(&self, module: &str) -> bool {
        self.ported_modules.iter().any(|m| m == module)
    }

    /// Nhóm tuyến LÕI `group` đã được bật (port đủ + qua cổng) để gateway mount route Rust?
    /// (xem `ported_core`). Rỗng ⇒ false ⇒ proxy sang Node như trước.
    pub fn is_core_ported(&self, group: &str) -> bool {
        self.ported_core.iter().any(|g| g == group)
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
