//! events — cầu nối sự kiện Rust → Node (A3).
//!
//! Bản ghi do gateway Rust tạo KHÔNG tự kích hoạt bộ nghe sự kiện trong tiến trình Node
//! (thông báo, Liên kết tự động `automation`, KPI, webhook…). Cầu nối này cho phép handler Rust
//! phát một sự kiện sang `ctx.events.emit(name, payload)` của Node qua một tuyến NỘI BỘ
//! (`POST {NODE_UPSTREAM}/_internal/events`) — Node chỉ nhận từ loopback + đúng secret chung.
//!
//! Nguyên tắc (docs/01 §3.3, docs/03 §2.4):
//!   * Phát **SAU COMMIT**, payload **tối thiểu** (id + vài trường), đúng tên sự kiện chuẩn
//!     (`ctx.events.STANDARD`), ví dụ `news.post.created`, `task.status`.
//!   * **Fire-and-forget**: không bao giờ làm chậm/ hỏng request của người dùng. Lỗi chỉ ghi log.
//!   * TẮT an toàn: thiếu `NODE_UPSTREAM` hoặc `INTERNAL_EVENT_SECRET` ⇒ không phát (no-op).

use serde_json::Value;

/// Client phát sự kiện sang Node. Clone rẻ (reqwest::Client + 2 String). Giữ trong AppState.
#[derive(Clone)]
pub struct Events {
    http: reqwest::Client,
    /// URL tuyến nội bộ đầy đủ, ví dụ `http://127.0.0.1:8081/_internal/events`.
    url: String,
    /// Secret chung Rust↔Node (header `x-internal-event-secret`).
    secret: String,
    /// Bật chỉ khi có đủ upstream + secret.
    enabled: bool,
}

impl Events {
    /// Dựng từ cấu hình. `node_upstream` rỗng hoặc `secret` rỗng ⇒ cầu nối TẮT (emit là no-op).
    pub fn new(http: reqwest::Client, node_upstream: &str, secret: &str) -> Self {
        let enabled = !node_upstream.is_empty() && !secret.is_empty();
        let url = format!("{}/_internal/events", node_upstream.trim_end_matches('/'));
        Self {
            http,
            url,
            secret: secret.to_string(),
            enabled,
        }
    }

    /// Cầu nối có đang bật không (đủ upstream + secret)?
    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    /// Hỏi Node danh sách TÁC VỤ NỀN của nó (`GET /_internal/jobs`).
    ///
    /// Node vẫn là worker nền (hàng đợi thư, quét chuông thông báo, webhook ra, dọn phiên…), nhưng
    /// trang Quản trị đọc danh sách tác vụ nền từ Rust — mà Rust chỉ biết tác vụ của chính nó. Không
    /// gộp thì người quản trị thấy **một** tác vụ nền trong khi hệ thống chạy cả chục, và tác vụ nào
    /// chết cũng không chỗ nào hiện ra.
    ///
    /// Hỏi không được (Node tắt, cầu nối tắt, quá hạn) ⇒ trả danh sách rỗng, KHÔNG làm hỏng trang.
    pub async fn node_jobs(&self) -> Vec<Value> {
        if !self.enabled {
            return vec![];
        }
        let url = self.url.replace("/_internal/events", "/_internal/jobs");
        let res = self
            .http
            .get(&url)
            .header("x-internal-event-secret", &self.secret)
            .timeout(std::time::Duration::from_secs(2))
            .send()
            .await;
        match res {
            Ok(r) if r.status().is_success() => match r.text().await {
                Ok(t) => serde_json::from_str::<Value>(&t)
                    .ok()
                    .as_ref()
                    .and_then(|v| v.get("jobs"))
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default(),
                Err(e) => {
                    tracing::warn!("đọc danh sách tác vụ nền của Node lỗi: {e}");
                    vec![]
                }
            },
            Ok(r) => {
                tracing::warn!("hỏi tác vụ nền: Node trả {}", r.status());
                vec![]
            }
            Err(e) => {
                tracing::warn!("hỏi tác vụ nền của Node lỗi: {e}");
                vec![]
            }
        }
    }

    /// Ai đang MỞ trang (giữ kết nối SSE). Chỉ Node biết, vì Node giữ các kết nối đó.
    ///
    /// Hỏi không được (Node tắt, cầu chưa bật, quá 2 giây) ⇒ trả danh sách RỖNG, nghĩa là "không
    /// chắc ai đang trực tuyến" ⇒ chấm xám. Thà báo ngoại tuyến nhầm còn hơn báo trực tuyến nhầm:
    /// người dùng nhắn cho một chấm xanh rồi ngồi đợi trả lời thì khó chịu hơn nhiều.
    pub async fn node_online(&self) -> std::collections::HashSet<i64> {
        use std::collections::HashSet;
        if !self.enabled {
            return HashSet::new();
        }
        let url = self.url.replace("/_internal/events", "/_internal/online");
        let res = self
            .http
            .get(&url)
            .header("x-internal-event-secret", &self.secret)
            .timeout(std::time::Duration::from_secs(2))
            .send()
            .await;
        let body = match res {
            Ok(r) if r.status().is_success() => r.text().await.ok(),
            Ok(r) => {
                tracing::warn!("hỏi ai đang trực tuyến: Node trả {}", r.status());
                None
            }
            Err(e) => {
                tracing::warn!("hỏi ai đang trực tuyến của Node lỗi: {e}");
                None
            }
        };
        body.as_deref()
            .and_then(|t| serde_json::from_str::<Value>(t).ok())
            .as_ref()
            .and_then(|v| v.get("online"))
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_i64).collect())
            .unwrap_or_default()
    }

    /// Báo Node bỏ bộ nhớ đệm `settings` sau khi Rust ghi. Chỉ gửi TÊN khoá, không gửi giá trị
    /// (mật khẩu SMTP không được đi qua cầu). **Chờ** Node trả lời (tối đa 2 giây) để yêu cầu kế tiếp
    /// phía Node thấy giá trị mới; không báo được chỉ ghi log, lệnh ghi của Rust vẫn thành công.
    pub async fn settings_changed(&self, keys: &[&str]) {
        if !self.enabled {
            tracing::warn!("cầu sự kiện tắt: Node (nếu đang chạy) giữ cấu hình cũ tới khi khởi động lại: {keys:?}");
            return;
        }
        let body = serde_json::json!({ "name": "core.settings.changed", "payload": { "keys": keys } });
        let res = self
            .http
            .post(&self.url)
            .header("x-internal-event-secret", &self.secret)
            .header("content-type", "application/json")
            .body(body.to_string())
            .timeout(std::time::Duration::from_secs(2))
            .send()
            .await;
        match res {
            Ok(r) if r.status().is_success() => {}
            Ok(r) => tracing::warn!("báo đổi cấu hình: Node trả {}, Node giữ giá trị cũ tới khi khởi động lại", r.status()),
            Err(e) => tracing::warn!("báo đổi cấu hình lỗi, Node giữ giá trị cũ tới khi khởi động lại: {e}"),
        }
    }

    /// Phát một sự kiện sang Node. **Không chặn**: đẩy việc POST vào task nền rồi trả ngay.
    /// Gọi SAU khi giao dịch CSDL đã commit. `name` theo danh mục sự kiện chuẩn của Node.
    pub fn emit(&self, name: &str, payload: Value) {
        if !self.enabled {
            return;
        }
        let http = self.http.clone();
        let url = self.url.clone();
        let secret = self.secret.clone();
        let name = name.to_string();
        tokio::spawn(async move {
            let body = serde_json::json!({ "name": name, "payload": payload });
            let bytes = match serde_json::to_vec(&body) {
                Ok(b) => b,
                Err(e) => {
                    tracing::warn!("phát sự kiện '{name}': lỗi tuần tự hóa JSON: {e}");
                    return;
                }
            };
            let res = http
                .post(&url)
                .header("x-internal-event-secret", secret)
                .header("content-type", "application/json")
                .body(bytes)
                .send()
                .await;
            match res {
                Ok(r) if r.status().is_success() => {}
                Ok(r) => tracing::warn!("phát sự kiện '{name}' → Node trả {}", r.status()),
                Err(e) => tracing::warn!("phát sự kiện '{name}' → Node lỗi: {e}"),
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// emit() POST đúng tuyến `/_internal/events`, kèm header secret + thân `{name,payload}`.
    #[tokio::test]
    async fn emit_posts_internal_route_with_secret_and_body() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let upstream = format!("http://{addr}");
        let ev = Events::new(reqwest::Client::new(), &upstream, "s3cr3t");
        assert!(ev.is_enabled());

        ev.emit("test.ev", serde_json::json!({ "id": 7 }));

        let (mut sock, _) =
            tokio::time::timeout(std::time::Duration::from_secs(5), listener.accept())
                .await
                .expect("không có kết nối tới mock Node")
                .unwrap();

        // Đọc gom tới khi thấy đủ phần thân (hoặc hết giờ).
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
        let mut acc = Vec::new();
        loop {
            let mut buf = [0u8; 2048];
            match tokio::time::timeout_at(deadline, sock.read(&mut buf)).await {
                Ok(Ok(0)) => break,
                Ok(Ok(k)) => {
                    acc.extend_from_slice(&buf[..k]);
                    let s = String::from_utf8_lossy(&acc);
                    if s.contains("\r\n\r\n") && s.contains("\"id\":7") {
                        break;
                    }
                }
                _ => break,
            }
        }
        let _ = sock
            .write_all(b"HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n")
            .await;

        let req = String::from_utf8_lossy(&acc);
        assert!(req.contains("POST /_internal/events"), "path sai:\n{req}");
        assert!(
            req.to_lowercase().contains("x-internal-event-secret: s3cr3t"),
            "thiếu header secret:\n{req}"
        );
        assert!(req.contains("\"name\":\"test.ev\""), "thiếu name:\n{req}");
        assert!(req.contains("\"id\":7"), "thiếu payload:\n{req}");
    }

    /// Thiếu secret ⇒ cầu nối TẮT ⇒ emit là no-op (không panic, không gửi).
    #[tokio::test]
    async fn emit_is_noop_when_disabled() {
        let ev = Events::new(reqwest::Client::new(), "http://127.0.0.1:1", "");
        assert!(!ev.is_enabled());
        ev.emit("x", serde_json::json!({}));
        // Không có gì để chờ; chỉ cần không panic.
    }
}
