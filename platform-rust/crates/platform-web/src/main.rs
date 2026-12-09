//! platform-web — Axum gateway của bql-platform.
//!
//! Bước này: server Axum tối giản với `/health` kiểm tra sống PostgreSQL + Redis.
//! Bước Core sẽ bổ sung xác thực tập trung + proxy ngược sang app Node cho các module
//! chưa port (strangler-fig — xem docs/00-PHASE1-NEN-TANG.md).

use axum::{
    extract::State,
    routing::{get, post},
    Json, Router,
};
use platform_core::entity::EntityRegistry;
use platform_core::{cache, config::Config, db, PgPool, RedisConn};
use serde_json::{json, Value};
use std::sync::Arc;

mod auth;
mod news;
mod proxy;
mod requests;
mod tasks;

/// State dùng chung cho các handler. PgPool, RedisConn và reqwest::Client đều Clone (rẻ).
#[derive(Clone)]
pub struct AppState {
    pub pg: PgPool,
    pub redis: RedisConn,
    /// Đặt cờ Secure cho cookie phiên (prod/HTTPS). Lấy từ `Config::cookie_secure`.
    pub cookie_secure: bool,
    /// HTTP client tái dùng để proxy sang Node (strangler-fig).
    pub http: reqwest::Client,
    /// Upstream Node; rỗng ⇒ tắt proxy. Lấy từ `Config::node_upstream`.
    pub node_upstream: String,
    /// Service module Bảng tin.
    pub news: news::NewsService,
    /// Service module Công việc.
    pub tasks: tasks::TaskService,
    /// Service module Đề xuất – Phê duyệt.
    pub requests: requests::RequestService,
    /// Sổ đăng ký thực thể per-object (file/comment). Mỗi module tự đăng ký loại của mình.
    pub entities: Arc<EntityRegistry>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let cfg = Config::from_env()?;

    tracing::info!("kết nối PostgreSQL...");
    let pg = db::connect_pg(&cfg.database_url).await?;

    // Áp migration lõi + gieo vai trò hệ thống TRƯỚC khi nhận request.
    tracing::info!("áp migration lõi...");
    platform_core::migrate::run(&pg).await?;
    tracing::info!("gieo vai trò hệ thống...");
    platform_core::seed::seed_system_roles(&pg).await?;
    tracing::info!("gieo quyền module news...");
    news::seed_perms(&pg).await?;
    tracing::info!("gieo quyền module tasks...");
    tasks::seed_perms(&pg).await?;
    tracing::info!("gieo quyền module requests...");
    requests::seed_perms(&pg).await?;

    // Tạo admin đầu tiên nếu chưa có — ghi mật khẩu ra file MỘT LẦN (KHÔNG log mật khẩu).
    match platform_core::bootstrap::ensure_admin(&pg).await? {
        Some(pw) => {
            let dir = std::path::Path::new("data");
            std::fs::create_dir_all(dir)?;
            let path = dir.join("MAT-KHAU-ADMIN-LAN-DAU.txt");
            std::fs::write(
                &path,
                format!(
                    "username: admin\npassword: {pw}\n\n\
                     Đổi mật khẩu NGAY sau khi đăng nhập lần đầu, rồi xoá file này.\n"
                ),
            )?;
            tracing::warn!(
                "ĐÃ TẠO tài khoản admin lần đầu — mật khẩu lưu tại {} (đổi ngay, rồi xoá file)",
                path.display()
            );
        }
        None => tracing::info!("admin đã tồn tại — bỏ qua bootstrap"),
    }

    tracing::info!("kết nối Redis...");
    let redis = cache::connect_redis(&cfg.redis_url).await?;

    // Service module + sổ thực thể (mỗi module đăng ký loại của mình để per-object authz file/comment).
    let news_svc = news::NewsService::new(pg.clone());
    let tasks_svc = tasks::TaskService::new(pg.clone());
    let requests_svc = requests::RequestService::new(pg.clone());
    let mut registry = EntityRegistry::new();
    registry.register(
        "news_post",
        Arc::new(news::NewsPostEntity::new(news_svc.clone())),
    );
    registry.register("task", Arc::new(tasks::TaskEntity::new(tasks_svc.clone())));
    registry.register(
        "task_project",
        Arc::new(tasks::TaskProjectEntity::new(tasks_svc.clone())),
    );
    registry.register(
        "request",
        Arc::new(requests::RequestEntity::new(requests_svc.clone())),
    );

    let state = AppState {
        pg,
        redis,
        cookie_secure: cfg.cookie_secure,
        http: reqwest::Client::new(),
        node_upstream: cfg.node_upstream.clone(),
        news: news_svc,
        tasks: tasks_svc,
        requests: requests_svc,
        entities: Arc::new(registry),
    };
    if state.node_upstream.is_empty() {
        tracing::warn!("NODE_UPSTREAM rỗng — route chưa port sẽ trả 502");
    } else {
        tracing::info!("proxy strangler-fig → {}", state.node_upstream);
    }

    // Route gateway TỰ phục vụ; mọi route khác (chưa port) rơi vào fallback → proxy sang Node.
    // Dùng path tuyệt đối (KHÔNG nest) để `/api/<module-chưa-port>` lọt xuống fallback thay vì 404.
    let mut app = Router::new()
        .route("/health", get(health))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/change-password", post(auth::change_password))
        // Route nền tảng (Rust sở hữu, namespace _platform) — minh hoạ enforcement phân quyền.
        .route("/api/_platform/users", get(auth::list_users))
        // Kiểm quyền XEM một thực thể bất kỳ qua sổ thực thể per-object (loại chưa đăng ký ⇒ false).
        .route("/api/_platform/can-view/{type}/{id}", get(entity_can_view))
        // Trang demo tối giản (phục vụ ngay từ gateway, cùng origin ⇒ không vướng CORS) để
        // đăng nhập + bấm thử module Bảng tin trên trình duyệt. Phục vụ cả ở `/` để tránh rơi
        // vào proxy (Node chưa chạy) khi mở trang gốc — DEMO: thực tế `/` sẽ proxy SPA Node.
        .route("/", get(demo_page))
        .route("/app", get(demo_page));

    // Mount route module CHỈ khi phân hệ đã port ĐỦ (PORTED_MODULES). Mặc định rỗng ⇒ không mount
    // route module nào → mọi `/api/<module>/*` rơi xuống fallback → proxy sang Node (tránh axum nuốt
    // nhầm tuyến `{id}` hoặc trả 405 khi mới port một phần). Chỉ thêm tên vào PORTED_MODULES khi đã
    // phủ đủ mọi tuyến + `tests/contract/<m>` đạt 100% qua cổng (xem docs/01-BAN-GIAO-TU-NODE-DOT3 §3.1).
    for m in &cfg.ported_modules {
        tracing::info!("bật route Rust cho phân hệ đã port: {m}");
    }
    if cfg.is_ported("news") {
        app = app.merge(news::routes());
    }
    if cfg.is_ported("tasks") {
        app = app.merge(tasks::routes());
    }
    if cfg.is_ported("requests") {
        app = app.merge(requests::routes());
    }

    let app = app
        .fallback(proxy::proxy_handler)
        // Middleware nạp User từ cookie cho MỌI route (kể cả route proxy, để tiêm x-gateway-*).
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth::auth_middleware,
        ))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(&cfg.bind_addr).await?;
    tracing::info!("bql-platform đang lắng nghe tại http://{}", cfg.bind_addr);
    axum::serve(listener, app).await?;
    Ok(())
}

/// GET /app — trang demo tĩnh (nhúng lúc build) để bấm thử API trên trình duyệt.
async fn demo_page() -> axum::response::Html<&'static str> {
    axum::response::Html(include_str!("demo.html"))
}

/// GET /api/_platform/can-view/{type}/{id} — người dùng hiện tại có quyền XEM thực thể này không
/// (điều phối qua sổ thực thể per-object; loại chưa đăng ký ⇒ false). Hữu ích cho giao diện.
async fn entity_can_view(
    State(st): State<AppState>,
    auth::AuthUser(user): auth::AuthUser,
    axum::extract::Path((entity_type, id)): axum::extract::Path<(String, i64)>,
) -> Json<Value> {
    let can = st.entities.can_view(&user, &entity_type, id).await;
    Json(json!({ "type": entity_type, "id": id, "can_view": can }))
}

/// GET /health — trả về trạng thái sống của PostgreSQL và Redis.
async fn health(State(state): State<AppState>) -> Json<Value> {
    let pg_ok = db::pg_ping(&state.pg).await.is_ok();
    let redis_ok = cache::redis_ping(&state.redis).await.unwrap_or(false);
    Json(json!({
        "status": if pg_ok && redis_ok { "ok" } else { "degraded" },
        "postgres": pg_ok,
        "redis": redis_ok,
    }))
}
