//! Kết nối Redis (không TLS — dùng cho localhost).

use redis::aio::MultiplexedConnection;

/// Mở kết nối multiplexed tới Redis (chia sẻ/clone được giữa các request).
pub async fn connect_redis(url: &str) -> redis::RedisResult<MultiplexedConnection> {
    let client = redis::Client::open(url)?;
    client.get_multiplexed_async_connection().await
}

/// PING Redis (dùng cho /health). Trả về true nếu nhận "PONG".
pub async fn redis_ping(conn: &MultiplexedConnection) -> redis::RedisResult<bool> {
    let mut c = conn.clone();
    let pong: String = redis::cmd("PING").query_async(&mut c).await?;
    Ok(pong.eq_ignore_ascii_case("pong"))
}
