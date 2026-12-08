//! Kết nối PostgreSQL qua sqlx (không TLS — dùng cho localhost, xem docs/00).

use sqlx::postgres::{PgPool, PgPoolOptions};

/// Mở pool kết nối tới PostgreSQL.
pub async fn connect_pg(url: &str) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(5)
        .connect(url)
        .await
}

/// Kiểm tra DB còn sống (dùng cho /health).
pub async fn pg_ping(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT 1").execute(pool).await?;
    Ok(())
}
