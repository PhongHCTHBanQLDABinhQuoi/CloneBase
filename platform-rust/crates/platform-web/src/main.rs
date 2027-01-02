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

mod account; // Tài khoản của chính mình: 2 lớp, quên mật khẩu, hồ sơ, phiên, ảnh đại diện.
mod core_files; // Nhóm lõi `files` (PORTED_CORE).
mod groups;
mod policy;
mod role_impact;
mod ip_guard;
mod invites;
mod security_log;
mod sso; // Dòng 473: đăng nhập một lần (OpenID Connect) — chỉ liên kết tài khoản đã đăng ký.
mod auth;
mod core_comments; // Bình luận dùng chung (PORTED_CORE=comments).
mod core_home; // Đợt 3 (w6): /api/home/summary
mod core_overview;
mod core_search; // Đợt 3 (w6): /api/search
mod docgen; // WAVE 8.1: tiện ích xuất/nhập Excel dùng chung cho các lane
mod events;
mod formula_kit; // Công thức dùng chung cho requests và workflow.
mod proxy;
// WAVE 8.4: engine điền mẫu Word (.docx) dùng chung cho hrm/timeoff/meetings/docs doc-gen.
mod docx_template;
// A4: neo lại theo lược đồ Node (SQLite). news ĐÃ XONG (bật theo PORTED_MODULES); tasks/requests đợt sau.
mod nav;
mod news;
mod tasks;
mod requests;
// Lane Nền: phân hệ Hồ sơ nhân sự (hrm) — SqlitePool native như news/tasks/requests.
mod hrm;
// Lane Nền: phân hệ Văn bản – Văn thư (docs) — NĐ30/2020, SqlitePool native.
mod docs;
// ===== Lane Nền GỘP ĐỢT 2: 11 phân hệ port Rust (drive 0015, chat 0016, timeoff 0017,
// attendance 0018, automation 0020, workflow 0021, kpi 0022, dashboard 0023, portal 0024,
// onboarding 0025, training 0026). esign (0019) chưa viết → chừa trống số.
mod drive;
mod drive_sign;
mod chat;
mod timeoff;
mod attendance;
// Lane B (esign): Ký điện tử nội bộ — SqlitePool native, dùng chung bảng `files`/`notifications`.
mod esign;
mod admin;
mod apps; // Sổ đăng ký ứng dụng: "cơ quan được dùng ứng dụng nào" khoá theo đây.
mod automation;
mod workflow;
mod kpi;
mod dashboard;
mod portal;
mod onboarding;
mod training;
// Lane B (recruit): Tuyển dụng — SqlitePool native, migration 0028 (recruit_*).
mod recruit;
// WAVE 7 (PII) — 4 phân hệ cuối: citizen 0029, gpmb 0030, ipm 0031, payroll 0032.
mod citizen;
mod gpmb;
mod ipm;
mod jobs;
mod payroll;
// Lane B (porter) — 6 phân hệ đã port Rust: tiện ích nền `meetings` + goals/assets(5)/tables(3)/booking/delegation.
mod meetings;
mod node_compat;
mod goals;
mod assets;
mod assets_custom;
mod assets_http;
mod assets_import;
mod assets_moves;
mod assets_audits;
mod assets_reports;
mod assets_xlsx;
mod tables_calc;
mod tables_formula;
mod tables_http;
mod tables_svc;
mod booking;
mod delegation;
// Đợt 3 (w7): thông báo — tuyến lõi, chỉ mount khi PORTED_CORE có 'notifications'.
mod core_notifications;
/// Bảng phân công nhân sự ngoài kho (định danh cán bộ không nằm trong Git — kho CÔNG KHAI).
mod phan_cong;
/// Nhóm tuyến lõi `directory` (đợt 3, sau cờ `PORTED_CORE`).
mod core_directory;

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
    /// A4: service phân hệ Công việc (tasks) — gói logic + 4 tầng kiểm quyền. Handler dùng `st.tasks`.
    pub tasks: tasks::TaskService,
    /// A4: service phân hệ Đề xuất (requests) — logic + 4 tầng kiểm quyền.
    pub requests: requests::RequestService,
    /// Lane Nền: service Văn bản – Văn thư (docs, NĐ30). Handler dùng `st.docs`.
    pub docs: docs::DocsService,
    /// Lane Nền GỘP: service Bảng điều hành (dashboard). Handler dùng `st.dashboard`.
    pub dashboard: dashboard::DashboardService,
    /// Tuyến lõi `home` (`PORTED_CORE=home`) đã bật hay chưa. Bật ⇒ Bảng điều hành tự tính thẻ
    /// "Việc cần tôi xử lý" tại chỗ thay vì gọi `GET /api/home/summary` của Node.
    pub home_noi_bo: bool,
    /// WAVE 6: service Ký điện tử (esign) — để `requests` gọi được `sign-approve` native
    /// (xác thực mật khẩu bằng `platform_core::auth::verify_password`, đọc cả scrypt lẫn Argon2id).
    pub esign: esign::EsignService,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Chạy dưới bộ định tuyến theo tên miền (`dinh-tuyen`): ống stdin đóng = tiến trình cha đã chết,
    // thoát theo để không còn tiến trình mồ côi chạy tác vụ định kỳ.
    if std::env::var("THOAT_KHI_DONG_STDIN").is_ok_and(|v| v == "1") {
        std::thread::spawn(|| {
            let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
            std::process::exit(0);
        });
    }
    dotenvy::dotenv().ok();
    // ĐỢT 4 — lane xlsx/docx: kho tệp tải lên phải trùng Node. `server/config.js` tính
    // `uploadDir = <DATA_DIR>/uploads`; Rust lại mặc định cứng `../data/uploads`, nên khi chạy với
    // `DATA_DIR` khác (bộ kiểm hợp đồng, máy kiểm thử) hai bên ghi/đọc HAI thư mục khác nhau: tệp
    // Rust nhận được Node không thấy, và ngược lại — tuyến nào rơi xuống Node liền báo "tệp đã bị
    // mất trên máy chủ". Đặt một lần ở đây để cả 19 chỗ đọc `UPLOAD_DIR` cùng trỏ đúng.
    if std::env::var_os("UPLOAD_DIR").is_none() {
        if let Some(data) = std::env::var_os("DATA_DIR") {
            // Node tính theo GỐC KHO (`path.resolve(ROOT, DATA_DIR)`); tiến trình Rust chạy trong
            // `platform-rust/`, nên đường dẫn tương đối phải lùi một cấp — đúng như mặc định cũ
            // `../data/uploads`. Đường dẫn tuyệt đối giữ nguyên.
            let d = std::path::Path::new(&data);
            let up = if d.is_absolute() { d.join("uploads") } else { std::path::Path::new("..").join(d).join("uploads") };
            std::env::set_var("UPLOAD_DIR", &up);
            eprintln!("UPLOAD_DIR theo DATA_DIR: {}", up.display());
        }
    }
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
    // `dinh-tuyen tao` gọi `khoi-tao`: ghi tên cơ quan TRƯỚC các `seed_perms`, để phần gieo riêng
    // của một cơ quan khác (mẫu bảng lương) biết đây không phải cơ quan đó.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("khoi-tao") {
        let [_, goc, ten, khai] = args.as_slice() else { anyhow::bail!("lệnh này do `dinh-tuyen tao` gọi") };
        let khai = platform_core::co_quan_moi::CauHinh::doc(khai).map_err(anyhow::Error::msg)?;
        platform_core::co_quan_moi::gieo(&pg, ten, goc, &khai).await?;
    }
    // A4: gieo quyền phân hệ đã bật (news) + gán theo vai trò mặc định. Idempotent.
    news::seed_perms(&pg).await?;
    tasks::seed_perms(&pg).await?;
    requests::seed_perms(&pg).await?;

    // Admin đầu tiên chưa đăng nhập được; mật khẩu đặt qua liên kết dùng một lần.
    if platform_core::bootstrap::ensure_admin(&pg).await? {
        tracing::warn!("ĐÃ TẠO tài khoản 'admin' chưa có mật khẩu — cấp liên kết bằng `platform-web lien-ket-admin <địa chỉ>`");
    }
    // Bản cũ ghi mật khẩu ra tệp: xoá tệp cạnh CSDL nếu chắc đã hết hiệu lực, còn lại chỉ nhắc.
    don_tep_mat_khau(&pg).await;
    // Bản Rust cũ ghi theo thư mục làm việc — có thể không phải thư mục của CSDL này nên không tự xoá.
    if std::path::Path::new("data/MAT-KHAU-ADMIN-LAN-DAU.txt").exists() {
        tracing::warn!("còn tệp data/MAT-KHAU-ADMIN-LAN-DAU.txt (tính theo thư mục đang chạy) — kiểm tra rồi xoá tay");
    }
    // Lệnh một lần: cấp liên kết đặt mật khẩu rồi thoát, không mở cổng.
    if args.first().map(String::as_str) == Some("lien-ket-admin") {
        let goc = args.get(1).map(|s| s.trim_end_matches('/')).filter(|s| !s.is_empty());
        let goc = goc.ok_or_else(|| anyhow::anyhow!("cách dùng: platform-web lien-ket-admin <địa chỉ, ví dụ https://ten-mien>"))?;
        in_lien_ket(&pg, goc).await?;
        return Ok(());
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
    let tasks_svc = tasks::TaskService::new(pg.clone());
    registry.register(
        "task",
        std::sync::Arc::new(tasks::TaskEntity::new(tasks_svc.clone())),
    );
    registry.register(
        "task_project",
        std::sync::Arc::new(tasks::TaskProjectEntity::new(tasks_svc.clone())),
    );
    let requests_svc = requests::RequestService::new(pg.clone());
    registry.register(
        "request",
        std::sync::Arc::new(requests::RequestEntity::new(requests_svc.clone())),
    );

    // Lane B (porter): dựng service + gieo quyền + đăng ký thực thể cho 6 phân hệ đã port.
    let meetings_svc = meetings::MeetingService::new(pg.clone());
    let goals_svc = goals::GoalService::new(pg.clone());
    let assets_svc = assets::AssetService::new(pg.clone());
    let booking_svc = booking::BookingService::new(pg.clone());
    let tables_db = pg.clone();
    let delegation_db = pg.clone();
    if cfg.is_ported("meetings") {
        meetings::seed_perms(&pg).await?;
        registry.register("meeting", std::sync::Arc::new(meetings::MeetingEntity::new(meetings_svc.clone())));
    }
    if cfg.is_ported("booking") {
        booking::seed_perms(&pg).await?;
        registry.register("booking", std::sync::Arc::new(booking::BookingEntity::new(booking_svc.clone())));
    }
    if cfg.is_ported("goals") {
        goals::seed_perms(&pg).await?;
        registry.register("goal", std::sync::Arc::new(goals::GoalEntity::new(goals_svc.clone())));
    }
    if cfg.is_ported("assets") { assets::seed_perms(&pg).await?; }
    if cfg.is_ported("delegation") { delegation::seed_perms(&pg).await?; }
    if cfg.is_ported("tables") { tables_http::seed_perms(&pg).await?; }

    // Lane Nền: Hồ sơ nhân sự (hrm). Gieo quyền + đăng ký thực thể per-object (hợp đồng, hồ sơ) khi BẬT.
    let hrm_svc = hrm::HrmService::new(pg.clone());
    if cfg.is_ported("hrm") {
        hrm::seed_perms(&pg).await?;
        registry.register("hrm_contract", std::sync::Arc::new(hrm::HrmContractEntity::new(hrm_svc.clone())));
        registry.register("hrm_profile", std::sync::Arc::new(hrm::HrmProfileEntity::new(hrm_svc.clone())));
    }

    // Lane Nền: Văn bản – Văn thư (docs). Service luôn dựng (có field AppState); seed + per-object khi BẬT.
    let docs_svc = docs::DocsService::new(pg.clone());
    if cfg.is_ported("docs") {
        docs::seed_perms(&pg).await?;
        registry.register("doc_incoming", std::sync::Arc::new(docs::DocIncomingEntity::new(docs_svc.clone())));
        registry.register("doc_outgoing", std::sync::Arc::new(docs::DocOutgoingEntity::new(docs_svc.clone())));
    }

    // ===== Lane Nền GỘP ĐỢT 2: dựng service + gieo quyền + đăng ký thực thể per-object cho 11 phân hệ.
    // Service/db dựng TRƯỚC khi `pg` bị move vào state; mount ở khối dưới. Chỉ `dashboard` cần field AppState.
    let drive_up = std::path::PathBuf::from(
        std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()),
    );
    let drive_svc = drive::DriveService::new(pg.clone(), drive_up);
    let chat_svc = chat::ChatService::new(pg.clone());
    let automation_svc = automation::AutomationService::new(pg.clone());
    let workflow_svc = workflow::WorkflowService::new(pg.clone());
    let kpi_svc = kpi::KpiService::new(pg.clone());
    let dashboard_svc = dashboard::DashboardService::new(pg.clone());
    let training_svc = training::TrainingService::new(pg.clone());
    let recruit_svc = recruit::RecruitService::new(pg.clone());
    let citizen_svc = citizen::CitizenService::new(pg.clone());
    let gpmb_svc = gpmb::GpmbService::new(pg.clone());
    let ipm_svc = ipm::IpmService::new(pg.clone());
    let timeoff_db = pg.clone();
    let attendance_db = pg.clone();
    let portal_db = pg.clone();
    let esign_up = std::path::PathBuf::from(
        std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()),
    );
    let esign_svc = esign::EsignService::new(pg.clone(), esign_up);

    if cfg.is_ported("drive") {
        drive::seed_perms(&pg).await?;
        registry.register("drive_file", std::sync::Arc::new(drive::DriveEntity::new(drive_svc.clone())));
    }
    if cfg.is_ported("chat") {
        chat::seed_perms(&pg).await?;
        registry.register("chat_conversation", std::sync::Arc::new(chat::ChatConversationEntity(chat_svc.clone())));
        registry.register("chat_message", std::sync::Arc::new(chat::ChatMessageEntity(chat_svc.clone())));
    }
    if cfg.is_ported("timeoff") {
        timeoff::seed_perms(&pg).await?;
        registry.register("timeoff_request", std::sync::Arc::new(timeoff::TimeoffEntity::new(pg.clone())));
    }
    if cfg.is_ported("attendance") {
        attendance::seed_perms(&pg).await?;
    }
    if cfg.is_ported("esign") {
        esign::seed_perms(&pg).await?;
        registry.register("esign_doc", std::sync::Arc::new(esign::EsignDocEntity(esign_svc.clone())));
        registry.register("esign_signature", std::sync::Arc::new(esign::EsignSigEntity(esign_svc.clone())));
    }
    if cfg.is_ported("automation") {
        automation::seed_perms(&pg).await?;
    }
    if cfg.is_ported("workflow") {
        workflow::seed_perms(&pg).await?;
        registry.register("workflow_job", std::sync::Arc::new(workflow::WorkflowJobEntity(workflow_svc.clone())));
    }
    if cfg.is_ported("kpi") {
        kpi::seed_perms(&pg).await?;
        registry.register("kpi_evaluation", std::sync::Arc::new(kpi::KpiEvaluationEntity(kpi_svc.clone())));
        registry.register("kpi_violation", std::sync::Arc::new(kpi::KpiViolationEntity(kpi_svc.clone())));
    }
    if cfg.is_ported("dashboard") {
        dashboard::seed_perms(&pg).await?;
    }
    if cfg.is_ported("portal") {
        portal::seed_perms(&pg).await?;
    }
    if cfg.is_ported("onboarding") {
        onboarding::seed_perms(&pg).await?;
    }
    if cfg.is_ported("training") {
        training::seed_perms(&pg).await?;
        for (n, e) in training::entities(training_svc.clone()) {
            registry.register(n, e);
        }
    }
    if cfg.is_ported("recruit") {
        recruit::seed_perms(&pg).await?;
        for (n, e) in recruit::entities(recruit_svc.clone()) {
            registry.register(n, e);
        }
    }
    if cfg.is_ported("admin") {
        admin::seed_perms(&pg).await?;
        registry.register("user", std::sync::Arc::new(admin::UserEntity(pg.clone())));
    }
    if cfg.is_ported("citizen") {
        citizen::seed_perms(&pg).await?;
        for (n, e) in citizen::entities(citizen_svc.clone()) {
            registry.register(n, e);
        }
    }
    if cfg.is_ported("gpmb") {
        gpmb::seed_perms(&pg).await?;
        for (n, e) in gpmb::entities(gpmb_svc.clone()) {
            registry.register(n, e);
        }
    }
    if cfg.is_ported("ipm") {
        ipm::seed_perms(&pg).await?;
        for (n, e) in ipm::entities(ipm_svc.clone()) {
            registry.register(n, e);
        }
    }
    if cfg.is_ported("payroll") {
        payroll::seed_perms(&pg).await?;
        registry.register("pr_period", std::sync::Arc::new(payroll::PeriodEntity(pg.clone())));
        registry.register("pr_row", std::sync::Arc::new(payroll::RowEntity(pg.clone())));
    }

    // Gieo xong hết: cơ quan mới gỡ nội dung riêng, in liên kết rồi thoát, không mở cổng.
    if let Some(goc) = args.get(1).filter(|_| args[0] == "khoi-tao") {
        platform_core::co_quan_moi::go_noi_dung_rieng(&pg).await?;
        in_lien_ket(&pg, goc).await?;
        return Ok(());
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
        pg: pg.clone(),
        redis,
        cookie_secure: cfg.cookie_secure,
        http,
        node_upstream: cfg.node_upstream.clone(),
        entities: Arc::new(registry),
        events,
        news: news_svc,
        tasks: tasks_svc,
        requests: requests_svc,
        docs: docs_svc,
        dashboard: dashboard_svc,
        home_noi_bo: cfg.is_core_ported("home"),
        esign: esign_svc.clone(),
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
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/change-password", post(auth::change_password))
        // Route nền tảng (Rust sở hữu, namespace _platform) — minh hoạ enforcement phân quyền.
        .route("/api/_platform/users", get(auth::list_users))
        // Kiểm quyền XEM một thực thể bất kỳ qua sổ thực thể per-object (loại chưa đăng ký ⇒ false).
        .route("/api/_platform/can-view/{type}/{id}", get(entity_can_view))
        // Trang demo tối giản (phục vụ ngay từ gateway, cùng origin ⇒ không vướng CORS) để
        // đăng nhập + bấm thử module Bảng tin trên trình duyệt. Phục vụ cả ở `/` để tránh rơi
        // vào proxy (Node chưa chạy) khi mở trang gốc — DEMO: thực tế `/` sẽ proxy SPA Node.
        .route("/", get(landing_page))
        .route("/app", get(workspace_page))
        .route("/app-demo", get(demo_page));

    // A4: mount route Rust cho phân hệ ĐÃ bật trong PORTED_MODULES; còn lại rơi fallback → proxy Node.
    let mut app = app.merge(account::routes()).merge(groups::routes()).merge(policy::routes()).merge(security_log::routes()).merge(sso::routes()).merge(role_impact::routes()).merge(ip_guard::routes()).merge(invites::routes());
    if cfg.is_ported("news") {
        app = app.merge(news::routes());
        tracing::info!("phân hệ 'news' BẬT — mount route Rust /api/news/*");
    }
    if cfg.is_ported("tasks") {
        app = app.merge(tasks::routes());
        tracing::info!("phân hệ 'tasks' BẬT — mount route Rust /api/tasks/*");
    }
    if cfg.is_ported("requests") {
        requests::spawn_jobs(pg.clone());
        app = app.merge(requests::routes());
        tracing::info!("phân hệ 'requests' BẬT — mount route Rust /api/requests/*");
    }
    if cfg.is_ported("hrm") {
        app = app.merge(hrm::routes_with(hrm_svc));
        tracing::info!("phân hệ 'hrm' BẬT — mount route Rust /api/hrm/*");
    }
    if cfg.is_ported("docs") {
        app = app.merge(docs::routes());
        tracing::info!("phân hệ 'docs' BẬT — mount route Rust /api/docs/*");
    }
    // ===== Lane Nền GỘP ĐỢT 2: mount 11 phân hệ (toàn bộ /api/<module>/* do Rust phục vụ).
    if cfg.is_ported("drive") { app = app.merge(drive::routes_with(drive_svc)); tracing::info!("phân hệ 'drive' BẬT — /api/drive/*"); }
    if cfg.is_ported("chat") { app = app.merge(chat::routes_with::<AppState>(chat_svc)); tracing::info!("phân hệ 'chat' BẬT — /api/chat/*"); }
    if cfg.is_ported("timeoff") { app = app.merge(timeoff::routes_with(timeoff_db)); tracing::info!("phân hệ 'timeoff' BẬT — /api/timeoff/*"); }
    if cfg.is_ported("attendance") { app = app.merge(attendance::routes_with(attendance_db)); tracing::info!("phân hệ 'attendance' BẬT — /api/attendance/*"); }
    if cfg.is_ported("esign") { app = app.merge(esign::routes_with(esign_svc)); tracing::info!("phân hệ 'esign' BẬT — /api/esign/*"); }
    if cfg.is_ported("automation") { automation_svc.attach_entities(state.entities.clone()); automation_svc.start_scheduler(); app = app.merge(automation::routes_with(automation_svc)); tracing::info!("phân hệ 'automation' BẬT — /api/automation/*"); }
    if cfg.is_ported("workflow") { app = app.merge(workflow::routes_with(workflow_svc)); tracing::info!("phân hệ 'workflow' BẬT — /api/workflow/*"); }
    if cfg.is_ported("kpi") { app = app.merge(kpi::routes_with(kpi_svc)); tracing::info!("phân hệ 'kpi' BẬT — /api/kpi/*"); }
    if cfg.is_ported("dashboard") { dashboard::start_digest(state.dashboard.clone()); app = app.merge(dashboard::routes()); tracing::info!("phân hệ 'dashboard' BẬT — /api/dashboard/*"); }
    if cfg.is_ported("portal") { app = app.merge(portal::routes_with(portal_db)); tracing::info!("phân hệ 'portal' BẬT — /api/portal/*"); }
    if cfg.is_ported("onboarding") { onboarding::start_scheduler(state.pg.clone()); app = app.merge(onboarding::routes()); tracing::info!("phân hệ 'onboarding' BẬT — /api/onboarding/*"); }
    if cfg.is_ported("training") { app = app.merge(training::routes_with(training_svc)); tracing::info!("phân hệ 'training' BẬT — /api/training/*"); }
    if cfg.is_ported("recruit") { app = app.merge(recruit::routes_with(recruit_svc)); tracing::info!("phân hệ 'recruit' BẬT — /api/recruit/*"); }
    if cfg.is_ported("admin") { app = app.merge(admin::routes_with(state.clone())); tracing::info!("phân hệ 'admin' BẬT — /api/admin/*"); }
    // Gắn cùng `admin`: Node không có tuyến này, bật riêng sẽ rơi proxy rồi 404.
    if cfg.is_ported("admin") { app = app.merge(apps::routes()); }
    if cfg.is_ported("citizen") { app = app.merge(citizen::routes_with(citizen_svc.clone())); tracing::info!("phân hệ 'citizen' BẬT — /api/citizen/*"); }
    if cfg.is_ported("gpmb") {
        let s = gpmb_svc.clone();
        jobs::daily(s.db.clone(), "gpmb.reminders", "07:50", move || { let s = s.clone(); async move { s.run_reminders().await; } });
        app = app.merge(gpmb::routes_with(gpmb_svc)); tracing::info!("phân hệ 'gpmb' BẬT — /api/gpmb/*");
    }
    if cfg.is_ported("ipm") {
        let s = ipm_svc.clone();
        jobs::daily(s.db.clone(), "ipm.reminders", "07:40", move || { let s = s.clone(); async move { s.run_reminders().await; } });
        app = app.merge(ipm::routes_with(ipm_svc)); tracing::info!("phân hệ 'ipm' BẬT — /api/ipm/*");
    }
    if cfg.is_ported("payroll") { app = app.merge(payroll::routes_with(pg.clone())); tracing::info!("phân hệ 'payroll' BẬT — /api/payroll/*"); }
    // ---- Lane B (porter): 6 phân hệ. Tuyến đơn-đoạn Node chưa port đẩy thẳng sang Node
    // (nếu không `{id}` nuốt GET / 405 POST → không rơi fallback).
    if cfg.is_ported("meetings") {
        app = app
            .merge(meetings::routes_with::<AppState>(meetings_svc.clone()))
            .merge(meetings::root_routes::<AppState>(meetings_svc));
        // WAVE 8.4: /series /stats /templates giờ native (POST /templates handler tự forward Node vì cần đọc zip).
        tracing::info!("phân hệ 'meetings' BẬT — /api/meetings/*");
    }
    if cfg.is_ported("delegation") {
        app = app.merge(delegation::routes_with(delegation_db));
        tracing::info!("phân hệ 'delegation' BẬT — /api/delegation/*");
    }
    if cfg.is_ported("tables") {
        app = app.merge(tables_http::routes_with(tables_db));
        tracing::info!("phân hệ 'tables' BẬT — /api/tables/*");
    }
    if cfg.is_ported("assets") {
        let s = assets_svc.clone();
        jobs::daily(s.db.clone(), "assets.maintenance", "07:45", move || { let s = s.clone(); async move { assets_reports::remind_maintenance(&s).await; } });
        app = app.merge(assets_http::routes_with(assets_svc));
        tracing::info!("phân hệ 'assets' BẬT — /api/assets/*");
    }
    if cfg.is_ported("goals") {
        app = app
            .merge(goals::routes_with::<AppState>(goals_svc.clone()))
            .merge(goals::file_routes::<AppState>(goals_svc));
        tracing::info!("phân hệ 'goals' BẬT — /api/goals/*");
    }
    if cfg.is_ported("booking") {
        app = app
            .merge(booking::routes_with(booking_svc.clone()))
            .merge(booking::routes_rest(booking_svc));
        tracing::info!("phân hệ 'booking' BẬT — /api/booking/*");
    }

    // Nhóm lõi (PORTED_CORE): mặc định TẮT ⇒ `/api/files*` vẫn chuyển sang Node.
    if cfg.is_core_ported("files") {
        app = app.merge(core_files::routes(pg.clone()));
        tracing::info!("lõi 'files' BẬT — /api/files*");
    }
    if cfg.is_core_ported("comments") {
        app = app.merge(core_comments::routes());
        tracing::info!("lõi 'comments' BẬT — /api/comments*");
    }
    if cfg.is_core_ported("search") {
        app = app.merge(core_search::routes());
        tracing::info!("tuyến lõi 'search' BẬT — /api/search");
    }
    if cfg.is_core_ported("home") {
        app = app.merge(core_home::routes());
        tracing::info!("tuyến lõi 'home' BẬT — /api/home/summary");
    }
    if cfg.is_core_ported("notifications") {
        app = app.merge(core_notifications::routes(state.clone()));
        tracing::info!("lõi 'notifications' BẬT — mount route Rust /api/notifications/*");
    }
    if cfg.is_core_ported("directory") {
        app = app.merge(core_directory::routes());
        tracing::info!("nhóm lõi 'directory' BẬT — /api/directory/*");
    }

    // Phục vụ bản giao diện mới (Vue + Vite build ra web/dist) tại /ui — SPA fallback cho vue-router.
    // An toàn khi web/dist CHƯA tồn tại (Antigravity chưa build): ServeDir trả 404, KHÔNG panic.
    // Đổi đường dẫn dist bằng env UI_DIST_DIR nếu cần.
    let ui_dir = std::env::var("UI_DIST_DIR").unwrap_or_else(|_| "web/dist".to_string());
    let ui_service = tower_http::services::ServeDir::new(&ui_dir)
        .fallback(tower_http::services::ServeFile::new(format!("{ui_dir}/index.html")));
    tracing::info!("giao diện Vue (nếu đã build) phục vụ tại /ui ← {}", ui_dir);

    let app = app
        .nest_service("/ui", ui_service)
        .fallback(proxy::proxy_handler)
        // Ghi tuyến của mọi phản hồi 5xx do Rust tự trả (lớp trong cùng, xem `log_5xx`).
        .layer(axum::middleware::from_fn(log_5xx))
        // ĐỢT 4 — lane xlsx/docx: `?format=xlsx` / `?as=xlsx` đổi phản hồi CSV thành .xlsx cho MỌI
        // tuyến xuất, đúng như Node làm trong `sendCsv` của `server/core/http.js` (một chỗ duy nhất,
        // nên mọi tuyến xuất của Node đều có). Trước đây lớp này chỉ gắn lẻ cho booking/delegation/docs,
        // nên 20+ tuyến xuất khác trả CSV nơi Node trả bảng tính. Lớp TRONG CÙNG để thấy phản hồi gốc
        // của handler; tuyến đã tự sinh .xlsx và tuyến rơi xuống Node đi qua nguyên vẹn (xem `docs::csv`).
        .layer(axum::middleware::from_fn(docs::csv::as_xlsx))
        // Mã API Bearer → Node (Rust không xác thực Bearer). Lớp TRONG CÙNG: chạy ngay trước khi
        // chọn route, sau `peer_ip`/`ip_guard` nên vẫn giữ giới hạn theo dải IP.
        .layer(axum::middleware::from_fn_with_state(state.clone(), bearer_to_node))
        // Ứng dụng cơ quan chưa được dùng → 403. Bọc ngoài `bearer_to_node` để mã API cũng bị chặn.
        .layer(axum::middleware::from_fn_with_state(state.clone(), apps::enforce))
        // Ghi thao tác nhạy cảm kèm kết quả — nằm trong auth để đã biết người dùng.
        .layer(axum::middleware::from_fn_with_state(state.clone(), security_log::record))
        // Middleware nạp User từ cookie cho MỌI route (kể cả route proxy, để tiêm x-gateway-*).
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth::auth_middleware,
        ))
        // Giới hạn theo dải IP — chạy sau `peer_ip` (cần địa chỉ khách), trước xác thực.
        .layer(axum::middleware::from_fn_with_state(state.clone(), ip_guard::enforce))
        // WAVE 8.6: IP máy khách đáng tin cho MỌI route (esign/docs/citizen/portal/tables đọc
        // `x-forwarded-for` để ghi bằng chứng + làm khoá giới hạn tần suất) — chạy TRƯỚC auth và handler.
        .layer(axum::middleware::from_fn(peer_ip))
        // Header bảo mật (giống helmet Node) cho MỌI phản hồi — layer ngoài cùng.
        .layer(axum::middleware::from_fn(security_headers))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(&cfg.bind_addr).await?;
    tracing::info!("bql-platform đang lắng nghe tại http://{}", cfg.bind_addr);
    // WAVE 8.4: phục vụ kèm ConnectInfo để middleware peer_ip lấy được IP máy khách
    // (chống giả mạo X-Forwarded-For khi TRUST_PROXY != true; khớp req.ip của Node).
    axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>()).await?;
    Ok(())
}

/// Gọi lúc khởi động và sau mỗi lần đổi/đặt lại mật khẩu (xem `bootstrap::don_tep_mat_khau_cu`).
pub(crate) async fn don_tep_mat_khau(pg: &PgPool) {
    use platform_core::bootstrap::TepMatKhau;
    match platform_core::bootstrap::don_tep_mat_khau_cu(pg).await {
        Ok(TepMatKhau::KhongCo) => {}
        Ok(TepMatKhau::DaXoa(tep)) => tracing::info!("đã xoá {}: admin đã đặt mật khẩu mới", tep.display()),
        Ok(TepMatKhau::GiuLai(tep, ly_do)) => tracing::warn!("còn tệp mật khẩu {}: {ly_do}", tep.display()),
        Err(e) => tracing::warn!("không kiểm được tệp mật khẩu cũ: {e}"),
    }
}

/// Hạn của liên kết đặt mật khẩu admin đầu tiên (chuyển tay nên dài hơn liên kết quên mật khẩu).
const GIO_LIEN_KET_ADMIN: i64 = 24;

/// In liên kết ra stdout cho người vận hành (KHÔNG qua `tracing`: mã không được nằm trong nhật ký).
async fn in_lien_ket(pg: &PgPool, goc: &str) -> anyhow::Result<()> {
    let token = platform_core::bootstrap::cap_lien_ket_admin(pg, GIO_LIEN_KET_ADMIN)
        .await?
        .ok_or_else(|| anyhow::anyhow!("admin đã đặt mật khẩu hoặc đã đăng nhập — không cấp liên kết nữa"))?;
    println!("LIEN_KET={goc}/ui/reset-password?token={token}");
    Ok(())
}

/// Middleware gắn header bảo mật cho MỌI phản hồi (khớp helmet của bản Node): CSP, X-Frame-Options,
/// Referrer-Policy, Permissions-Policy, X-Content-Type-Options; thêm `Cache-Control: no-store` cho `/api/*`.
/// `content-security-policy` và `cache-control` chỉ đặt khi handler (hoặc upstream Node qua proxy)
/// CHƯA đặt — xem chú thích trong thân hàm.
/// Yêu cầu mang `Authorization` (mã API Bearer) → chuyển thẳng sang Node.
///
/// Lớp xác thực của Rust chỉ nhận phiên qua cookie `qtdh_sid`; **không phân hệ nào ở Rust xác thực
/// mã API Bearer**. Hệ quả trước đây: phân hệ vừa được port sẽ tự trả lời, và client dùng mã API
/// nhận 401 — tức là cứ port thêm một phân hệ là client API mất quyền với phân hệ đó. Node sở hữu
/// xác thực Bearer (kèm nhật ký và giới hạn tần suất), nên chuyển tiếp mới là hành vi đúng.
///
/// `admin` đã tự làm việc này trong `admin::gate`; lớp này phủ mọi phân hệ còn lại. Đặt ở lớp trong
/// cùng nên `peer_ip` và `ip_guard` vẫn chạy trước (giữ giới hạn theo dải IP).
async fn bearer_to_node(
    State(st): State<AppState>,
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    if req.uri().path().starts_with("/api/") && req.headers().contains_key(axum::http::header::AUTHORIZATION) {
        return proxy::proxy_handler(State(st), req).await;
    }
    next.run(req).await
}

/// Một dòng `http 5xx: <mã> <PHƯƠNG THỨC> <mẫu tuyến>` cho mỗi lỗi 5xx của tuyến Rust, để quy được lỗi về
/// đường nào (`internal()` của các phân hệ chỉ ghi thông điệp). Ghi MẪU tuyến (`/api/files/{id}`), không
/// ghi đường dẫn thật — tuyến công khai mang mã bí mật ngay trong đường dẫn. Tuyến proxy không có mẫu
/// tuyến nên không ghi ở đây: Node đã ghi `[error]` của nó.
async fn log_5xx(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let route = req.extensions().get::<axum::extract::MatchedPath>().cloned();
    let method = req.method().clone();
    let res = next.run(req).await;
    if let Some(route) = route.filter(|_| res.status().is_server_error()) {
        tracing::error!("http 5xx: {} {method} {}", res.status().as_u16(), route.as_str());
    }
    res
}

async fn security_headers(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let is_api = req.uri().path().starts_with("/api/");
    let csp = csp_for(req.uri().path());
    let mut res = next.run(req).await;
    use axum::http::HeaderValue as V;
    let h = res.headers_mut();
    h.insert("x-content-type-options", V::from_static("nosniff"));
    h.insert("x-frame-options", V::from_static("SAMEORIGIN"));
    h.insert("referrer-policy", V::from_static("same-origin"));
    h.insert(
        "permissions-policy",
        V::from_static("camera=(), microphone=(), geolocation=(self)"),
    );
    // `content-security-policy` và `cache-control`: HANDLER THẮNG.
    //
    // Node đặt hai header này như *mặc định trước* handler (`server/index.js`: `app.use('/api', …
    // Cache-Control: no-store)`), rồi handler ghi đè khi cần — ví dụ ảnh đại diện và ảnh đã lưu trả
    // `private, max-age=86400` + CSP `default-src 'none'; sandbox` (`server/core/files.js`,
    // `sendStoredImage`); tuyến tải tệp dùng chung cũng tự đặt CSP sandbox / `frame-ancestors` cho PDF
    // (`core_files.rs`). Ở Rust, `security_headers` là layer NGOÀI CÙNG nên chạy SAU handler:
    // `insert` sẽ đè mất giá trị handler vừa đặt — ngược hẳn Node. Vì vậy chỉ đặt khi handler chưa đặt.
    //
    // Phép kiểm chung này thay cho dấu `core_files::KeepCsp` của gói w4: tuyến tệp đã tự đặt header
    // nên không cần dấu riêng nữa.
    if !h.contains_key("content-security-policy") {
        h.insert("content-security-policy", V::from_static(csp));
    }
    if is_api && !h.contains_key("cache-control") {
        h.insert("cache-control", V::from_static("no-store"));
    }
    res
}

/// CSP chặt (giống helmet của Node) — áp cho API và mọi thứ không thuộc hai nhóm dưới.
const CSP_STRICT: &str = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";
/// Giao diện Vue `/ui`: KHÔNG mở ra mạng ngoài. Phông Be Vietnam Pro tự lưu trữ trong gói (web/public/fonts).
const CSP_UI: &str = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";
/// Ba trang HTML nhúng sẵn (`/`, `/app`, `/app-demo`): mã viết ngay trong trang. Thư viện hiệu ứng của
/// trang chủ (GSAP/ScrollTrigger/Lenis/three.js) nay TỰ LƯU TRỮ tại `/ui/vendor/landing/` (cùng nguồn),
/// KHÔNG còn lấy từ CDN ngoài — mạng nội bộ tách biệt vẫn chạy, không lộ dấu vết gọi ra ngoài.
/// Nội dung do chính binary phát (include_str!), không chứa dữ liệu người dùng.
const CSP_EMBEDDED_PAGE: &str = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";

/// Chọn CSP theo đường dẫn. WAVE 8.3 áp CSP chặt cho MỌI phản hồi nên ba trang nhúng sẵn bị chặn toàn bộ
/// mã trong trang (nút Đăng nhập của `/app` không chạy, trang chủ mất hiệu ứng) và `/ui` mất phông chữ.
fn csp_for(path: &str) -> &'static str {
    match path {
        "/" | "/app" | "/app-demo" => CSP_EMBEDDED_PAGE,
        p if p == "/ui" || p.starts_with("/ui/") => CSP_UI,
        _ => CSP_STRICT,
    }
}

#[cfg(test)]
mod csp_tests {
    use super::{csp_for, CSP_EMBEDDED_PAGE, CSP_STRICT, CSP_UI};

    #[test]
    fn api_va_duong_dan_la_giu_csp_chat() {
        for p in ["/api/tasks", "/api/files/1/download", "/health", "/apple", "/app/x", "/uix", "/vendor/pdfjs/pdf.mjs"] {
            assert_eq!(csp_for(p), CSP_STRICT, "{p}");
        }
        assert!(!CSP_STRICT.contains("https:") && CSP_STRICT.contains("script-src 'self';"));
    }

    #[test]
    fn ui_chi_mo_them_phong_chu_khong_mo_ma_chay() {
        for p in ["/ui", "/ui/", "/ui/login", "/ui/assets/index.js"] {
            assert_eq!(csp_for(p), CSP_UI, "{p}");
        }
        assert!(CSP_UI.contains("script-src 'self';") && !CSP_UI.contains("cdn.jsdelivr.net"));
        // Phong tu luu tru: /ui khong duoc phep goi ra Google (lo dia chi may tram ra ngoai).
        assert!(!CSP_UI.contains("fonts.googleapis.com") && !CSP_UI.contains("fonts.gstatic.com"));
    }

    #[test]
    fn ba_trang_nhung_san_duoc_chay_ma_trong_trang() {
        for p in ["/", "/app", "/app-demo"] {
            assert_eq!(csp_for(p), CSP_EMBEDDED_PAGE, "{p}");
        }
        assert!(!CSP_EMBEDDED_PAGE.contains("fonts.googleapis.com") && !CSP_EMBEDDED_PAGE.contains("fonts.gstatic.com"));
        // Thu vien hieu ung trang chu da tu luu tru (/ui/vendor/landing) — KHONG duoc mo lai CDN ngoai.
        assert!(!CSP_EMBEDDED_PAGE.contains("cdn.jsdelivr.net") && !CSP_EMBEDDED_PAGE.contains("jsdelivr"));
        // Chi con cung nguon: script-src khong con dia chi https ngoai (van giu 'unsafe-inline' cho ma trong trang).
        assert!(!CSP_EMBEDDED_PAGE.contains("https://"));
    }
}

/// Địa chỉ máy khách như `req.ip` của Node: chỉ tin `X-Forwarded-For`/`X-Real-IP` khi `TRUST_PROXY=true`;
/// ngược lại BỎ header do máy khách tự gửi (chống giả mạo IP trong bằng chứng ký số, dấu chìm văn bản mật,
/// khoá giới hạn tần suất tra cứu công khai, giới hạn dải IP chấm công) và ghi địa chỉ kết nối thật vào
/// `x-forwarded-for` để mọi handler đọc một chỗ. Cần phục vụ bằng
/// `into_make_service_with_connect_info::<SocketAddr>()`; thiếu thì IP rỗng.
pub(crate) async fn peer_ip(
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let trust = std::env::var("TRUST_PROXY").as_deref() == Ok("true");
    let peer = req
        .extensions()
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
        .map(|c| c.0.ip());
    set_peer_ip(req.headers_mut(), peer, trust);
    next.run(req).await
}

/// Phần thuần của [`peer_ip`] (tách ra để kiểm thử không cần máy chủ).
fn set_peer_ip(headers: &mut axum::http::HeaderMap, peer: Option<std::net::IpAddr>, trust_proxy: bool) {
    if trust_proxy {
        return;
    }
    headers.remove("x-forwarded-for");
    headers.remove("x-real-ip");
    // Ổ cắm hai ngăn xếp báo IPv4 dưới dạng `::ffff:a.b.c.d` — đưa về IPv4 thuần cho khớp dải IP cấu hình.
    let ip = peer.map(|ip| match ip {
        std::net::IpAddr::V6(v6) => v6.to_ipv4_mapped().map(std::net::IpAddr::V4).unwrap_or(ip),
        v4 => v4,
    });
    if let Some(v) = ip.and_then(|ip| ip.to_string().parse().ok()) {
        headers.insert("x-forwarded-for", v);
    }
}

#[cfg(test)]
mod peer_ip_tests {
    use super::set_peer_ip;
    use axum::http::HeaderMap;

    fn spoofed() -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "203.0.113.9, 10.0.0.1".parse().unwrap());
        h.insert("x-real-ip", "203.0.113.9".parse().unwrap());
        h
    }

    #[test]
    fn bo_ip_gia_mao_va_ghi_dia_chi_ket_noi() {
        let mut h = spoofed();
        set_peer_ip(&mut h, Some("192.168.1.20".parse().unwrap()), false);
        assert_eq!(h.get("x-forwarded-for").unwrap(), "192.168.1.20");
        assert!(h.get("x-real-ip").is_none());
        assert_eq!(h.get_all("x-forwarded-for").iter().count(), 1);
    }

    #[test]
    fn khong_co_dia_chi_ket_noi_thi_ip_rong() {
        let mut h = spoofed();
        set_peer_ip(&mut h, None, false);
        assert!(h.get("x-forwarded-for").is_none());
    }

    #[test]
    fn ipv4_boc_trong_ipv6_ve_ipv4_thuan() {
        let mut h = HeaderMap::new();
        set_peer_ip(&mut h, Some("::ffff:10.1.2.3".parse().unwrap()), false);
        assert_eq!(h.get("x-forwarded-for").unwrap(), "10.1.2.3");
    }

    #[test]
    fn tin_proxy_thi_giu_nguyen_header() {
        let mut h = spoofed();
        set_peer_ip(&mut h, Some("127.0.0.1".parse().unwrap()), true);
        assert_eq!(h.get("x-forwarded-for").unwrap(), "203.0.113.9, 10.0.0.1");
    }
}

/// GET / — trang landing public (marketing) kiểu công ty công nghệ: hero 3D + hiệu ứng cao cấp,
/// theo ADN thương hiệu DESIGN.md. File: platform-rust/landing.html (nhúng lúc build).
async fn landing_page() -> axum::response::Html<&'static str> {
    axum::response::Html(include_str!("../../../landing.html"))
}

/// GET /app — KHÔNG GIAN LÀM VIỆC thật (UI sản phẩm, nhúng lúc build): app-shell Base-style,
/// feed Bảng tin, Công việc (list + bảng Kanban + drawer), Đề xuất (stepper + drawer). Nối API thật.
async fn workspace_page() -> axum::response::Html<&'static str> {
    axum::response::Html(include_str!("workspace.html"))
}

/// GET /app-demo — trang demo kỹ thuật cũ (nhúng lúc build) để bấm thử API thô khi cần debug.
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
    let mut v = json!({
        "status": if pg_ok { "ok" } else { "degraded" },
        "sqlite": pg_ok,
        "redis": if state.redis.is_some() { json!(redis_ok) } else { json!("disabled") },
    });
    // `dinh-tuyen` đối chiếu mã lượt chạy để chắc cổng nội bộ đúng là tiến trình nó vừa mở.
    if let Ok(ma) = std::env::var("INSTANCE_ID") {
        v["instance"] = json!(ma);
    }
    Json(v)
}
