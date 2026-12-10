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

mod assets;
mod assets_http;
mod assets_moves;
mod assets_audits;
mod tables_formula;
mod tables_http;
mod tables_svc;
mod assets_reports;
mod auth;
mod booking;
mod delegation;
mod events;
mod goals;
mod meetings;
mod proxy;
// A4: neo lại theo lược đồ Node (SQLite). news ĐÃ XONG (bật theo PORTED_MODULES); tasks/requests đợt sau.
mod news;
// mod requests;  // A4 đợt sau — còn SQL PostgreSQL
mod requests_core;
mod tasks;

/// State dùng chung cho các handler. PgPool, RedisConn và reqwest::Client đều Clone (rẻ).
#[derive(Clone)]
pub struct AppState {
    pub pg: PgPool,
    /// Kết nối Redis (TÙY CHỌN — hạ tầng cũ). `None` ⇒ chạy không có Redis (giai đoạn SQLite).
    pub redis: Option<RedisConn>,
    /// Đặt cờ Secure cho cookie phiên (prod/HTTPS). Lấy từ `Config::cookie_secure`.
    pub cookie_secure: bool,
    /// HTTP client tái dùng để proxy sang Node (strangler-fig).
    pub http: reqwest::Client,
    /// Upstream Node; rỗng ⇒ tắt proxy. Lấy từ `Config::node_upstream`.
    pub node_upstream: String,
    /// Sổ đăng ký thực thể per-object (file/comment). Mỗi module tự đăng ký loại của mình.
    /// A1: trống trong lúc module tạm tắt; module sẽ đăng ký lại khi neo theo lược đồ Node (A4).
    pub entities: Arc<EntityRegistry>,
    /// Cầu nối phát sự kiện Rust → Node (A3). Handler module gọi `st.events.emit(name, payload)`
    /// SAU commit để kích hoạt thông báo/automation/KPI… bên tiến trình Node.
    pub events: events::Events,
    /// A4: service phân hệ Bảng tin (news) — gói logic + 4 tầng kiểm quyền. Handler dùng `st.news`.
    pub news: news::NewsService,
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

    tracing::info!("kết nối SQLite (app.db dùng chung với Node)...");
    let pg = db::connect_pg(&cfg.database_url).await?;

    // Áp migration lõi + gieo vai trò hệ thống TRƯỚC khi nhận request.
    tracing::info!("áp migration lõi...");
    platform_core::migrate::run(&pg).await?;
    tracing::info!("gieo vai trò hệ thống...");
    platform_core::seed::seed_system_roles(&pg).await?;
    // A4: gieo quyền phân hệ đã bật (news) + gán theo vai trò mặc định. Idempotent.
    news::seed_perms(&pg).await?;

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

    // Redis TÙY CHỌN (giai đoạn SQLite): rỗng hoặc kết nối lỗi ⇒ vẫn chạy, không có Redis.
    let redis = if cfg.redis_url.is_empty() {
        tracing::info!("REDIS_URL rỗng — chạy KHÔNG có Redis");
        None
    } else {
        match cache::connect_redis(&cfg.redis_url).await {
            Ok(r) => {
                tracing::info!("đã kết nối Redis");
                Some(r)
            }
            Err(e) => {
                tracing::warn!("không kết nối được Redis ({e}) — chạy KHÔNG có Redis");
                None
            }
        }
    };

    // A4: đăng ký thực thể per-object cho các phân hệ ĐÃ BẬT (news). Loại chưa đăng ký ⇒ từ chối.
    let mut registry = EntityRegistry::new();
    let news_svc = news::NewsService::new(pg.clone());
    registry.register(
        "news_post",
        std::sync::Arc::new(news::NewsPostEntity::new(news_svc.clone())),
    );

    // Lane B — module bật theo PORTED_MODULES (chỉ khi đã phủ ĐỦ tuyến + contract 100% qua cổng).
    let meetings_svc = meetings::MeetingService::new(pg.clone());
    let goals_svc = goals::GoalService::new(pg.clone());
    let tasks_svc = tasks::TaskService::new(pg.clone());
    let requests_svc = requests_core::RequestService::new(pg.clone());
    if cfg.is_ported("requests") {
        requests_core::seed_perms(&pg).await?;
    }
    if cfg.is_ported("tasks") {
        tasks::seed_perms(&pg).await?;
    }
    if cfg.is_ported("goals") {
        goals::seed_perms(&pg).await?;
    }
    let assets_svc = assets::AssetService::new(pg.clone());
    let tables_db = pg.clone();
    let delegation_db = pg.clone();
    if cfg.is_ported("delegation") {
        delegation::seed_perms(&pg).await?;
    }
    if cfg.is_ported("assets") {
        assets::seed_perms(&pg).await?;
    }
    let booking_svc = booking::BookingService::new(pg.clone());
    if cfg.is_ported("meetings") {
        meetings::seed_perms(&pg).await?;
        registry.register("meeting", Arc::new(meetings::MeetingEntity::new(meetings_svc.clone())));
    }
    if cfg.is_ported("booking") {
        booking::seed_perms(&pg).await?;
        registry.register("booking", Arc::new(booking::BookingEntity::new(booking_svc.clone())));
    }

    let http = reqwest::Client::new();
    let events = events::Events::new(http.clone(), &cfg.node_upstream, &cfg.internal_event_secret);
    if events.is_enabled() {
        tracing::info!(
            "cầu nối sự kiện Rust→Node: BẬT (POST {}/_internal/events)",
            cfg.node_upstream.trim_end_matches('/')
        );
    } else {
        tracing::info!(
            "cầu nối sự kiện Rust→Node: TẮT (thiếu NODE_UPSTREAM hoặc INTERNAL_EVENT_SECRET)"
        );
    }

    let state = AppState {
        pg,
        redis,
        cookie_secure: cfg.cookie_secure,
        http,
        node_upstream: cfg.node_upstream.clone(),
        entities: Arc::new(registry),
        events,
        news: news_svc,
    };
    if state.node_upstream.is_empty() {
        tracing::warn!("NODE_UPSTREAM rỗng — route chưa port sẽ trả 502");
    } else {
        tracing::info!("proxy strangler-fig → {}", state.node_upstream);
    }

    // Route gateway TỰ phục vụ; mọi route khác (chưa port) rơi vào fallback → proxy sang Node.
    // Dùng path tuyệt đối (KHÔNG nest) để `/api/<module-chưa-port>` lọt xuống fallback thay vì 404.
    let app = Router::new()
        .route("/health", get(health))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/me", axum::routing::any(proxy::proxy_handler)) // Node trả {user, nav} cho giao diện; phiên dùng chung bảng sessions
        .route("/api/auth/change-password", post(auth::change_password))
        // Route nền tảng (Rust sở hữu, namespace _platform) — minh hoạ enforcement phân quyền.
        .route("/api/_platform/users", get(auth::list_users))
        // Kiểm quyền XEM một thực thể bất kỳ qua sổ thực thể per-object (loại chưa đăng ký ⇒ false).
        .route("/api/_platform/can-view/{type}/{id}", get(entity_can_view))
        // Trang demo tối giản (phục vụ ngay từ gateway, cùng origin ⇒ không vướng CORS) để
        // đăng nhập + bấm thử module Bảng tin trên trình duyệt. Phục vụ cả ở `/` để tránh rơi
        // vào proxy (Node chưa chạy) khi mở trang gốc — DEMO: thực tế `/` sẽ proxy SPA Node.
        .route("/", get(landing_page))
        .route("/app", get(demo_page));

    // A4: mount route Rust cho phân hệ ĐÃ bật trong PORTED_MODULES; còn lại rơi fallback → proxy Node.
    let mut app = app;
    if cfg.is_ported("meetings") {
        // Tuyến đơn-đoạn Node còn (chưa port) phải đi thẳng sang Node, nếu không `{id}` nuốt (GET) hoặc 405 (POST).
        app = app
            .merge(meetings::routes_with::<AppState>(meetings_svc))
            .route("/api/meetings/series", axum::routing::any(proxy::proxy_handler))
            .route("/api/meetings/stats", axum::routing::any(proxy::proxy_handler))
            .route("/api/meetings/templates", axum::routing::any(proxy::proxy_handler));
    }
    if cfg.is_ported("delegation") {
        app = app.merge(delegation::routes_with(delegation_db));
    }
    if cfg.is_ported("tables") {
        app = app.merge(tables_http::routes_with(tables_db));
    }
    if cfg.is_ported("assets") {
        app = app.merge(assets_http::routes_with(assets_svc));
    }
    if cfg.is_ported("requests") {
        app = app.merge(requests_core::routes_with(requests_svc));
    }
    if cfg.is_ported("tasks") {
        // Tuyến đơn-đoạn của Node chưa port phải đi thẳng sang Node (nếu không `{id}` nuốt / 405).
        app = app.merge(tasks::routes_with(tasks_svc, state.clone()));
        app = app
            .route("/api/tasks/config", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/deps", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/hours-report", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/labels", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/matrix", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/milestones", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/projects", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/recurring", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/report", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/team", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/templates", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/views", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/bulk", axum::routing::any(proxy::proxy_handler))
            .route("/api/tasks/import", axum::routing::any(proxy::proxy_handler));
    }
    if cfg.is_ported("goals") {
        // Tuyến đơn-đoạn của ext Node (chưa port) phải đi thẳng sang Node, nếu không `{id}` nuốt/405.
        app = app.merge(goals::routes_with::<AppState>(goals_svc));
        app = app
            .route("/api/goals/scoreboard", axum::routing::any(proxy::proxy_handler))
            .route("/api/goals/export", axum::routing::any(proxy::proxy_handler))
            .route("/api/goals/import", axum::routing::any(proxy::proxy_handler))
            .route("/api/goals/import/template", axum::routing::any(proxy::proxy_handler));
    }
    if cfg.is_ported("booking") {
        app = app
            .merge(booking::routes_with(booking_svc))
            .route("/api/booking/rules", axum::routing::any(proxy::proxy_handler))
            .route("/api/booking/bookings/batch", axum::routing::any(proxy::proxy_handler));
    }
    if cfg.is_ported("news") {
        app = app.merge(news::routes());
        tracing::info!("phân hệ 'news' BẬT — mount route Rust /api/news/*");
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

/// GET / — trang landing public (marketing) kiểu công ty công nghệ: hero 3D + hiệu ứng cao cấp,
/// theo ADN thương hiệu DESIGN.md. File: platform-rust/landing.html (nhúng lúc build).
async fn landing_page() -> axum::response::Html<&'static str> {
    axum::response::Html(include_str!("../../../landing.html"))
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

/// GET /health — trạng thái sống của SQLite (và Redis nếu có). Redis là tùy chọn nên KHÔNG
/// kéo trạng thái xuống "degraded" khi vắng: chỉ cần SQLite sống là "ok".
async fn health(State(state): State<AppState>) -> Json<Value> {
    let pg_ok = db::pg_ping(&state.pg).await.is_ok();
    let redis_ok = match &state.redis {
        Some(r) => cache::redis_ping(r).await.unwrap_or(false),
        None => false,
    };
    Json(json!({
        "status": if pg_ok { "ok" } else { "degraded" },
        "sqlite": pg_ok,
        "redis": if state.redis.is_some() { json!(redis_ok) } else { json!("disabled") },
    }))
}
