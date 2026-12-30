//! dinh-tuyen — tên miền nào → cơ quan nào (mỗi cơ quan MỘT TIẾN TRÌNH `platform-web`).
//! Lý do chọn cách này: `docs/giao-dien/A5-BA-CACH-DINH-TUYEN.md`.
//!
//! Tiến trình này KHÔNG mở CSDL của cơ quan nào. Nó chỉ đọc **danh bạ** (`CONTROL_DB`), khởi động
//! tiến trình cho từng cơ quan với môi trường RIÊNG (CSDL, tệp, sao lưu, Node), rồi chuyển tiếp theo
//! header `Host`. Tên miền lạ ⇒ từ chối, KHÔNG có cơ quan mặc định.
//!
//! ```text
//! dinh-tuyen them <ma> <ten> <thu-muc> <ten-mien[,ten-mien]> [node-upstream]
//! dinh-tuyen tao <ma> <ten> <thu-muc> <ten-mien[,ten-mien]> <cau-hinh.json>
//!                                 # dựng cơ quan mới trên thư mục trống, in liên kết cho admin
//! dinh-tuyen xoa <ma> --xac-nhan <ma>   # XOÁ HẲN dữ liệu cơ quan do `tao` dựng
//! dinh-tuyen lien-ket <ma>        # liên kết đặt mật khẩu cho admin chưa từng đăng nhập
//! dinh-tuyen                      # chạy; cần CONTROL_DB và DINH_TUYEN_BIND
//! ```
//!
//! `<thu-muc>` chứa `app.db`, `uploads/`, `backups/`, `phan-cong.json` và (tùy chọn) `co-quan.env`
//! cho hai biến riêng từng cơ quan: `DEFAULT_PASSWORD`, `INTERNAL_EVENT_SECRET`.

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode, Uri, Version};
use axum::response::{IntoResponse, Response};
use hyper_util::client::legacy::{connect::HttpConnector, Client};
use hyper_util::rt::TokioExecutor;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

/// Biến môi trường được truyền nguyên cho mọi cơ quan. Mọi biến khác bị XOÁ: thứ gì gắn với dữ liệu
/// của một cơ quan phải đặt riêng trong [`chay_co_quan`].
const TRUYEN_CHUNG: &[&str] = &[
    "SystemRoot", "windir", "PATH", "TEMP", "TMP", "COMSPEC", "HOME", "TZ", "RUST_LOG",
    "PORTED_MODULES", "PORTED_CORE", "COOKIE_SECURE", "UPLOAD_MAX_MB", "DISABLE_JOBS",
    "MAIL_TRANSPORT", "PLATFORM_ADMIN_KEY",
];
/// Khoá được phép trong `<thu-muc>/co-quan.env`.
const RIENG_CO_QUAN: &[&str] = &["DEFAULT_PASSWORD", "INTERNAL_EVENT_SECRET"];

#[derive(Clone, PartialEq)]
struct CoQuan {
    ma: String,
    thu_muc: PathBuf,
    node: String,
}

struct TienTrinh {
    cau_hinh: CoQuan,
    child: Child,
    cong: u16,
}

#[derive(Default)]
struct Khe {
    tt: Option<TienTrinh>,
    loi_luc: Option<Instant>,
}

#[derive(Clone)]
struct App {
    danh_ba: SqlitePool,
    khe: Arc<Mutex<HashMap<String, Arc<Mutex<Khe>>>>>,
    cong_da_cap: Arc<std::sync::Mutex<HashSet<u16>>>,
    client: Client<HttpConnector, Body>,
    exe: PathBuf,
    ui_dist: PathBuf,
    tin_proxy: bool,
}

async fn mo_danh_ba(path: &str) -> Result<SqlitePool, sqlx::Error> {
    let opts = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    let db = SqlitePoolOptions::new().max_connections(3).connect_with(opts).await?;
    for q in [
        "CREATE TABLE IF NOT EXISTS co_quan (ma TEXT PRIMARY KEY, ten TEXT NOT NULL, thu_muc TEXT NOT NULL UNIQUE, \
         node_upstream TEXT, hoat_dong INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE IF NOT EXISTS ten_mien (ten_mien TEXT PRIMARY KEY, ma TEXT NOT NULL REFERENCES co_quan(ma) ON DELETE CASCADE)",
    ] {
        sqlx::query(q).execute(&db).await?;
    }
    Ok(db)
}

/// Tên máy chủ chuẩn hoá từ giá trị `Host`: bỏ cổng, bỏ MỘT dấu chấm cuối, chữ thường. Sai dạng ⇒ `None`.
fn chuan_host(raw: &str) -> Option<String> {
    let (host, port) = if let Some(rest) = raw.strip_prefix('[') {
        let (h, sau) = rest.split_once(']')?;
        h.parse::<std::net::Ipv6Addr>().ok()?;
        (format!("[{h}]"), if sau.is_empty() { None } else { Some(sau.strip_prefix(':')?) })
    } else {
        let (h, p) = match raw.split_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (raw, None),
        };
        let h = h.strip_suffix('.').unwrap_or(h);
        let dung = !h.is_empty()
            && h.split('.').all(|d| !d.is_empty() && d.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'));
        if !dung {
            return None;
        }
        (h.to_string(), p)
    };
    if port.is_some_and(|p| p.parse::<u16>().is_err()) {
        return None;
    }
    Some(host.to_ascii_lowercase())
}

/// Tên miền của yêu cầu: đúng MỘT header `Host`; địa chỉ tuyệt đối trên dòng yêu cầu (nếu có) phải khớp.
fn ten_mien_yeu_cau(h: &HeaderMap, uri: &Uri) -> Option<String> {
    let mut it = h.get_all(header::HOST).iter();
    let host = chuan_host(it.next()?.to_str().ok()?)?;
    if it.next().is_some() {
        return None;
    }
    if let Some(a) = uri.authority() {
        if chuan_host(a.as_str()).as_deref() != Some(&host) {
            return None;
        }
    }
    Some(host)
}

fn chuan_node(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_ascii_lowercase().replace("//localhost", "//127.0.0.1")
}

/// Hai cơ quan không được chung (hoặc lồng) thư mục, cũng không được chung Node: Node chỉ giữ dữ liệu
/// của một cơ quan. Vi phạm ⇒ loại CẢ HAI bên (đóng), vì không biết bên nào khai đúng.
fn loai_trung(ds: Vec<CoQuan>) -> Vec<CoQuan> {
    let hong: Vec<bool> = ds
        .iter()
        .enumerate()
        .map(|(i, a)| {
            ds.iter().enumerate().any(|(j, b)| {
                i != j
                    && (a.thu_muc.starts_with(&b.thu_muc)
                        || b.thu_muc.starts_with(&a.thu_muc)
                        || (!a.node.is_empty() && a.node == b.node))
            })
        })
        .collect();
    ds.into_iter()
        .zip(hong)
        .filter_map(|(c, h)| {
            if h {
                tracing::error!("cơ quan '{}' dùng chung thư mục hoặc Node với cơ quan khác — TỪ CHỐI phục vụ", c.ma);
            }
            (!h).then_some(c)
        })
        .collect()
}

/// Các cơ quan đang hoạt động và hợp lệ. Thư mục thiếu `app.db` ⇒ bỏ (không tự tạo CSDL trống).
async fn tai_co_quan(db: &SqlitePool) -> Result<Vec<CoQuan>, sqlx::Error> {
    let rows: Vec<(String, String, Option<String>)> =
        sqlx::query_as("SELECT ma, thu_muc, node_upstream FROM co_quan WHERE hoat_dong = 1 ORDER BY ma")
            .fetch_all(db)
            .await?;
    let ds = rows
        .into_iter()
        .filter_map(|(ma, thu_muc, node)| match std::fs::canonicalize(&thu_muc) {
            Ok(p) if p.join("app.db").is_file() => {
                Some(CoQuan { ma, thu_muc: bo_tien_to_dai(p), node: chuan_node(node.as_deref().unwrap_or("")) })
            }
            _ => {
                tracing::error!("cơ quan '{ma}': thư mục không có app.db — TỪ CHỐI phục vụ");
                None
            }
        })
        .collect();
    Ok(loai_trung(ds))
}

/// Windows: `canonicalize` trả `\\?\C:\…`; SQLite và thư mục làm việc cần dạng thường.
fn bo_tien_to_dai(p: PathBuf) -> PathBuf {
    match p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(s) if !s.starts_with("UNC") => PathBuf::from(s),
        _ => p,
    }
}

/// Lệnh `platform-web` với môi trường RIÊNG của một cơ quan. Mọi nơi chạy `platform-web` cho cơ quan
/// (phục vụ hay lệnh một lần) đều phải đi qua đây.
fn lenh_co_quan(exe: &Path, ui_dist: &Path, c: &CoQuan) -> Command {
    let dir = &c.thu_muc;
    let mut cmd = Command::new(exe);
    cmd.current_dir(dir).env_clear();
    for k in TRUYEN_CHUNG {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    // Đặt CẢ khi rỗng: biến vắng mặt thì `.env` ở thư mục cha hoặc mặc định trong mã sẽ chen vào
    // (mặc định của NODE_UPSTREAM là hệ thật ở 8081).
    for k in RIENG_CO_QUAN {
        cmd.env(k, "");
    }
    if let Ok(it) = dotenvy::from_path_iter(dir.join("co-quan.env")) {
        for (k, v) in it.flatten() {
            if RIENG_CO_QUAN.contains(&k.as_str()) {
                cmd.env(k, v);
            }
        }
    }
    cmd.env("DATABASE_URL", format!("sqlite:{}", dir.join("app.db").to_string_lossy().replace('\\', "/")))
        .env("DATA_DIR", dir)
        .env("UPLOAD_DIR", dir.join("uploads"))
        .env("BACKUP_DIR", dir.join("backups"))
        .env("PHAN_CONG_FILE", dir.join("phan-cong.json"))
        .env("UI_DIST_DIR", ui_dist)
        .env("REDIS_URL", "")
        .env("NODE_UPSTREAM", &c.node);
    cmd
}

fn exe_co_quan() -> anyhow::Result<PathBuf> {
    let exe = match std::env::var_os("CO_QUAN_EXE") {
        Some(p) => PathBuf::from(p),
        None => std::env::current_exe()?.with_file_name(format!("platform-web{}", std::env::consts::EXE_SUFFIX)),
    };
    anyhow::ensure!(exe.is_file(), "không thấy {}", exe.display());
    Ok(exe)
}

fn ui_dist() -> std::io::Result<PathBuf> {
    let ui = std::env::var("UI_DIST_DIR").unwrap_or_else(|_| "web/dist".to_string());
    std::path::absolute(Path::new(&ui))
}

/// Địa chỉ người dùng gõ để vào cơ quan. Chưa bật `COOKIE_SECURE` = chưa đặt sau lớp TLS.
fn goc_cua(ten_mien: &str) -> String {
    let https = std::env::var("COOKIE_SECURE").as_deref() == Ok("true");
    format!("{}://{ten_mien}", if https { "https" } else { "http" })
}

/// Chạy một lệnh một lần của `platform-web` cho cơ quan, trả liên kết nó in ra.
async fn chay_mot_lan(c: &CoQuan, args: &[&str]) -> anyhow::Result<String> {
    let mut cmd = lenh_co_quan(&exe_co_quan()?, &ui_dist()?, c);
    cmd.args(args).stdin(std::process::Stdio::null()).kill_on_drop(true);
    let ra = tokio::time::timeout(Duration::from_secs(180), cmd.output())
        .await
        .map_err(|_| anyhow::anyhow!("platform-web không xong sau 180 giây"))??;
    let stdout = String::from_utf8_lossy(&ra.stdout);
    match stdout.lines().find_map(|l| l.strip_prefix("LIEN_KET=")) {
        Some(l) if ra.status.success() => Ok(l.trim().to_string()),
        _ => anyhow::bail!(
            "platform-web thất bại ({}): {}{}",
            ra.status,
            stdout,
            String::from_utf8_lossy(&ra.stderr)
        ),
    }
}

/// `dinh-tuyen lien-ket <ma>` — cấp (lại) liên kết đặt mật khẩu cho admin chưa từng đăng nhập.
async fn lien_ket(db: &SqlitePool, args: &[String]) -> anyhow::Result<()> {
    let [ma] = args else { anyhow::bail!("cách dùng: dinh-tuyen lien-ket <ma>") };
    let c = tai_co_quan(db)
        .await?
        .into_iter()
        .find(|c| &c.ma == ma)
        .ok_or_else(|| anyhow::anyhow!("không có cơ quan '{ma}' đang hoạt động"))?;
    let mien: String = sqlx::query_scalar("SELECT ten_mien FROM ten_mien WHERE ma = ? ORDER BY rowid LIMIT 1")
        .bind(ma)
        .fetch_one(db)
        .await?;
    in_cho_nguoi_van_hanh(&chay_mot_lan(&c, &["lien-ket-admin", &goc_cua(&mien)]).await?);
    Ok(())
}

fn in_cho_nguoi_van_hanh(lien_ket: &str) {
    println!("Liên kết đặt mật khẩu cho tài khoản 'admin' (dùng một lần, hạn 24 giờ).");
    println!("Chuyển tận tay quản trị cơ quan; đừng lưu vào tệp hay nhóm chat:");
    println!("{lien_ket}");
}

fn ma_ngau_nhien() -> std::io::Result<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| std::io::Error::other(e.to_string()))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

impl App {
    /// Cổng loopback còn trống, không trùng cổng đã cấp cho cơ quan nào trong lần chạy này.
    fn cap_cong(&self) -> std::io::Result<u16> {
        loop {
            let cong = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
            if self.cong_da_cap.lock().unwrap_or_else(|e| e.into_inner()).insert(cong) {
                return Ok(cong);
            }
        }
    }

    async fn chay_co_quan(&self, c: &CoQuan) -> std::io::Result<TienTrinh> {
        let cong = self.cap_cong()?;
        let ma_luot = ma_ngau_nhien()?;
        let mut cmd = lenh_co_quan(&self.exe, &self.ui_dist, c);
        cmd.env("BIND_ADDR", format!("127.0.0.1:{cong}"))
            // Địa chỉ khách do bộ chuyển tiếp này ghi (xem `chuyen_tiep`); tiến trình con chỉ nghe loopback.
            .env("TRUST_PROXY", "true")
            .env("INSTANCE_ID", &ma_luot)
            .env("THOAT_KHI_DONG_STDIN", "1")
            .stdin(std::process::Stdio::piped())
            .kill_on_drop(true);
        let mut child = cmd.spawn()?;
        // Chờ đúng tiến trình VỪA chạy trả lời: cổng có thể đã bị tiến trình khác (cơ quan khác) giữ.
        let het_han = Instant::now() + Duration::from_secs(90);
        while Instant::now() < het_han {
            if let Some(st) = child.try_wait()? {
                return Err(std::io::Error::other(format!("tiến trình thoát sớm: {st}")));
            }
            if self.ma_luot_o(cong).await.as_deref() == Some(&ma_luot) {
                tracing::info!("cơ quan '{}' sẵn sàng ở cổng nội bộ {cong} (pid {:?})", c.ma, child.id());
                return Ok(TienTrinh { cau_hinh: c.clone(), child, cong });
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        Err(std::io::Error::other("tiến trình không trả lời sau 90 giây"))
    }

    async fn ma_luot_o(&self, cong: u16) -> Option<String> {
        let uri: Uri = format!("http://127.0.0.1:{cong}/health").parse().ok()?;
        let res = tokio::time::timeout(Duration::from_secs(3), self.client.get(uri)).await.ok()?.ok()?;
        let body = axum::body::to_bytes(Body::new(res.into_body()), 4096).await.ok()?;
        serde_json::from_slice::<serde_json::Value>(&body).ok()?["instance"].as_str().map(str::to_string)
    }

    /// Cổng của tiến trình đang phục vụ cơ quan `c`; chưa chạy, đã chết hoặc đổi cấu hình thì chạy lại.
    async fn cong_cua(&self, c: &CoQuan) -> Option<u16> {
        let khe = self.khe.lock().await.entry(c.ma.clone()).or_default().clone();
        let mut khe = khe.lock().await;
        if let Some(t) = khe.tt.as_mut() {
            if t.cau_hinh == *c && matches!(t.child.try_wait(), Ok(None)) {
                return Some(t.cong);
            }
        }
        if let Some(mut t) = khe.tt.take() {
            let _ = t.child.kill().await;
        }
        if khe.loi_luc.is_some_and(|l| l.elapsed() < Duration::from_secs(10)) {
            return None;
        }
        match self.chay_co_quan(c).await {
            Ok(t) => {
                let cong = t.cong;
                *khe = Khe { tt: Some(t), loi_luc: None };
                Some(cong)
            }
            Err(e) => {
                tracing::error!("không chạy được cơ quan '{}': {e}", c.ma);
                khe.loi_luc = Some(Instant::now());
                None
            }
        }
    }

    /// Chạy mọi cơ quan đang hoạt động (tác vụ định kỳ của họ cần tiến trình sống dù không ai truy cập),
    /// tắt tiến trình của cơ quan đã ngừng.
    async fn dong_bo(&self) {
        let ds = match tai_co_quan(&self.danh_ba).await {
            Ok(ds) => ds,
            Err(e) => return tracing::error!("đọc danh bạ: {e}"),
        };
        let cu: Vec<_> = self.khe.lock().await.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        for (ma, khe) in cu {
            if !ds.iter().any(|c| c.ma == ma) {
                if let Some(mut t) = khe.lock().await.tt.take() {
                    tracing::info!("cơ quan '{ma}' ngừng hoạt động — tắt tiến trình");
                    let _ = t.child.kill().await;
                }
            }
        }
        for c in ds {
            let app = self.clone();
            tokio::spawn(async move {
                app.cong_cua(&c).await;
            });
        }
    }
}

fn tu_choi(code: StatusCode, msg: &str) -> Response {
    (code, axum::Json(serde_json::json!({ "error": msg }))).into_response()
}

const HOP_BY_HOP: &[&str] =
    &["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"];

fn bo_hop_by_hop(h: &mut HeaderMap) {
    let them: Vec<String> = h
        .get_all(header::CONNECTION)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(|s| s.trim().to_ascii_lowercase())
        .collect();
    for k in HOP_BY_HOP.iter().copied().chain(them.iter().map(String::as_str)) {
        // `Host` không bao giờ bị bỏ, dù máy khách liệt nó trong `Connection`.
        if k != "host" {
            h.remove(k);
        }
    }
}

/// Địa chỉ khách: mặc định ghi đè bằng địa chỉ kết nối thật; `TRUST_PROXY=true` (đứng sau lớp TLS) thì giữ.
fn dat_dia_chi_khach(h: &mut HeaderMap, peer: IpAddr, tin_proxy: bool) {
    h.remove("x-forwarded-host");
    if tin_proxy && h.contains_key("x-forwarded-for") {
        return;
    }
    h.remove("x-real-ip");
    if !tin_proxy {
        h.remove("x-forwarded-proto");
    }
    let peer = match peer {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(peer, IpAddr::V4),
        v4 => v4,
    };
    if let Ok(v) = HeaderValue::from_str(&peer.to_string()) {
        h.insert("x-forwarded-for", v);
    }
}

async fn chuyen_tiep(State(app): State<App>, ConnectInfo(peer): ConnectInfo<SocketAddr>, mut req: Request) -> Response {
    let la = || tu_choi(StatusCode::MISDIRECTED_REQUEST, "Tên miền này chưa được đăng ký");
    let Some(host) = ten_mien_yeu_cau(req.headers(), req.uri()) else { return la() };
    let ma: Result<Option<String>, _> = sqlx::query_scalar("SELECT ma FROM ten_mien WHERE ten_mien = ?")
        .bind(&host)
        .fetch_optional(&app.danh_ba)
        .await;
    let ds = tai_co_quan(&app.danh_ba).await;
    let (Ok(ma), Ok(ds)) = (ma, ds) else {
        return tu_choi(StatusCode::SERVICE_UNAVAILABLE, "Không đọc được danh bạ cơ quan");
    };
    let Some(c) = ma.and_then(|ma| ds.into_iter().find(|c| c.ma == ma)) else { return la() };
    let Some(cong) = app.cong_cua(&c).await else {
        return tu_choi(StatusCode::SERVICE_UNAVAILABLE, "Hệ thống của cơ quan đang khởi động, vui lòng thử lại");
    };

    let path_q = req.uri().path_and_query().map_or("/", |p| p.as_str());
    let Ok(uri) = format!("http://127.0.0.1:{cong}{path_q}").parse::<Uri>() else {
        return tu_choi(StatusCode::BAD_REQUEST, "Địa chỉ không hợp lệ");
    };
    *req.uri_mut() = uri;
    *req.version_mut() = Version::HTTP_11;
    bo_hop_by_hop(req.headers_mut());
    dat_dia_chi_khach(req.headers_mut(), peer.ip(), app.tin_proxy);
    match app.client.request(req).await {
        Ok(res) => {
            let mut res = res.map(Body::new);
            bo_hop_by_hop(res.headers_mut());
            res.into_response()
        }
        Err(e) => {
            tracing::warn!("chuyển tiếp tới cơ quan '{}' lỗi: {e}", c.ma);
            tu_choi(StatusCode::BAD_GATEWAY, "Không kết nối được hệ thống của cơ quan")
        }
    }
}

/// `dinh-tuyen them …` — ghi một cơ quan vào danh bạ (một giao dịch; tên miền đã có thì từ chối cả lệnh).
async fn them(db: &SqlitePool, args: &[String]) -> anyhow::Result<()> {
    let [ma, ten, thu_muc, mien, rest @ ..] = args else {
        anyhow::bail!("cách dùng: dinh-tuyen them <ma> <ten> <thu-muc> <ten-mien[,ten-mien]> [node-upstream]");
    };
    anyhow::ensure!(ma_hop_le(ma), "mã cơ quan chỉ gồm a-z, 0-9, dấu gạch ngang");
    let dir = bo_tien_to_dai(std::fs::canonicalize(thu_muc)?);
    anyhow::ensure!(dir.join("app.db").is_file(), "thư mục chưa có app.db");
    let node = chuan_node(rest.first().map_or("", String::as_str));
    for c in tai_co_quan(db).await? {
        anyhow::ensure!(
            !dir.starts_with(&c.thu_muc) && !c.thu_muc.starts_with(&dir),
            "thư mục trùng hoặc lồng với cơ quan '{}'",
            c.ma
        );
        anyhow::ensure!(node.is_empty() || node != c.node, "Node này đang phục vụ cơ quan '{}'", c.ma);
    }
    let mut tx = db.begin().await?;
    sqlx::query("INSERT INTO co_quan (ma, ten, thu_muc, node_upstream) VALUES (?, ?, ?, ?)")
        .bind(ma)
        .bind(ten)
        .bind(dir.to_string_lossy().into_owned())
        .bind((!node.is_empty()).then_some(node))
        .execute(&mut *tx)
        .await?;
    for m in mien.split(',') {
        let host = chuan_host(m.trim()).ok_or_else(|| anyhow::anyhow!("tên miền không hợp lệ: {m}"))?;
        sqlx::query("INSERT INTO ten_mien (ten_mien, ma) VALUES (?, ?)").bind(host).bind(ma).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Tệp đánh dấu thư mục do `tao` dựng (nội dung = mã cơ quan). `xoa` chỉ xoá thư mục có tệp này, nên
/// dữ liệu có sẵn được ghi vào danh bạ bằng `them` không bao giờ bị xoá.
const DAU_DA_TAO: &str = ".co-quan-tao";

fn ma_hop_le(ma: &str) -> bool {
    !ma.is_empty() && ma.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Thư mục của mọi cơ quan trong danh bạ, KỂ CẢ cơ quan đã ngừng.
async fn moi_thu_muc(db: &SqlitePool) -> Result<Vec<(String, PathBuf)>, sqlx::Error> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT ma, thu_muc FROM co_quan").fetch_all(db).await?;
    Ok(rows.into_iter().map(|(ma, t)| (ma, PathBuf::from(t))).collect())
}

fn long_nhau(a: &Path, b: &Path) -> bool {
    a.starts_with(b) || b.starts_with(a)
}

/// `dinh-tuyen tao …` — dựng CSDL từ migration, gieo, ghi danh bạ, in liên kết đặt mật khẩu.
/// Lỗi ở bước nào thì gỡ thư mục vừa dựng: không bao giờ để lại cơ quan dở dang trong danh bạ.
async fn tao(db: &SqlitePool, args: &[String]) -> anyhow::Result<()> {
    let [ma, ten, thu_muc, mien, tep] = args else {
        anyhow::bail!("cách dùng: dinh-tuyen tao <ma> <ten> <thu-muc> <ten-mien[,ten-mien]> <cau-hinh.json>");
    };
    anyhow::ensure!(ma_hop_le(ma), "mã cơ quan chỉ gồm a-z, 0-9, dấu gạch ngang");
    anyhow::ensure!(!ten.trim().is_empty(), "thiếu tên cơ quan");
    let khai = std::fs::read_to_string(tep).map_err(|e| anyhow::anyhow!("không đọc được {tep}: {e}"))?;
    let khai = platform_core::co_quan_moi::CauHinh::doc(&khai).map_err(anyhow::Error::msg)?;
    let da_co = moi_thu_muc(db).await?;
    anyhow::ensure!(!da_co.iter().any(|(m, _)| m == ma), "đã có cơ quan mã '{ma}'");
    let mut goc = None;
    for m in mien.split(',') {
        let host = chuan_host(m.trim()).ok_or_else(|| anyhow::anyhow!("tên miền không hợp lệ: {m}"))?;
        let chu: Option<String> =
            sqlx::query_scalar("SELECT ma FROM ten_mien WHERE ten_mien = ?").bind(&host).fetch_optional(db).await?;
        anyhow::ensure!(chu.is_none(), "tên miền {host} đang thuộc cơ quan khác");
        goc.get_or_insert_with(|| goc_cua(&host));
    }
    let goc = goc.ok_or_else(|| anyhow::anyhow!("thiếu tên miền"))?;

    let dich = std::path::absolute(thu_muc)?;
    anyhow::ensure!(
        !dich.exists() || std::fs::read_dir(&dich)?.next().is_none(),
        "thư mục đã có dữ liệu — cơ quan mới chỉ dựng trên thư mục trống"
    );
    anyhow::ensure!(!da_co.iter().any(|(_, t)| long_nhau(&dich, t)), "thư mục trùng hoặc lồng với cơ quan khác");
    std::fs::create_dir_all(&dich)?;
    let dung = async {
        let dir = bo_tien_to_dai(std::fs::canonicalize(&dich)?);
        anyhow::ensure!(!da_co.iter().any(|(_, t)| long_nhau(&dir, t)), "thư mục trùng hoặc lồng với cơ quan khác");
        std::fs::write(dir.join(DAU_DA_TAO), ma)?;
        std::fs::File::create_new(dir.join("app.db"))?;
        let c = CoQuan { ma: ma.clone(), thu_muc: dir.clone(), node: String::new() };
        let khai = serde_json::to_string(&khai)?;
        let lien_ket = chay_mot_lan(&c, &["khoi-tao", &goc, ten.trim(), &khai]).await?;
        // Ghi danh bạ SAU CÙNG: trước đó bộ định tuyến không phục vụ cơ quan này.
        them(db, &[ma.clone(), ten.trim().to_string(), dir.to_string_lossy().into_owned(), mien.clone()]).await?;
        Ok::<_, anyhow::Error>(lien_ket)
    };
    match dung.await {
        Ok(lien_ket) => {
            println!("Đã tạo cơ quan '{ma}'.");
            in_cho_nguoi_van_hanh(&lien_ket);
            Ok(())
        }
        Err(e) => {
            if let Err(x) = std::fs::remove_dir_all(&dich) {
                tracing::error!("không gỡ được thư mục dở dang {}: {x}", dich.display());
            }
            Err(e)
        }
    }
}

/// `dinh-tuyen xoa <ma> --xac-nhan <ma>` — ngừng cơ quan, chờ tiến trình của nó tắt, xoá toàn bộ thư mục
/// (CSDL, tệp tải lên, BẢN SAO LƯU) rồi bỏ khỏi danh bạ. Không hoàn lại được.
async fn xoa(db: &SqlitePool, args: &[String]) -> anyhow::Result<()> {
    let [ma, co, lai] = args else { anyhow::bail!("cách dùng: dinh-tuyen xoa <ma> --xac-nhan <ma>") };
    anyhow::ensure!(co == "--xac-nhan" && lai == ma && ma_hop_le(ma), "xác nhận không khớp — không xoá gì");
    let cac = moi_thu_muc(db).await?;
    let dir = cac.iter().find(|(m, _)| m == ma).map(|(_, t)| t.clone());
    let dir = dir.ok_or_else(|| anyhow::anyhow!("không có cơ quan '{ma}'"))?;
    let ten = dir.file_name().ok_or_else(|| anyhow::anyhow!("đường dẫn thư mục không hợp lệ"))?.to_string_lossy();
    // Đổi tên trước rồi mới xoá: đổi tên chỉ được khi không còn tiến trình nào giữ tệp (Windows).
    let tam = dir.with_file_name(format!("{ten}.dang-xoa-{ma}"));
    let dang_do = !dir.exists() && tam.is_dir();
    if !dang_do {
        anyhow::ensure!(
            std::fs::read_to_string(dir.join(DAU_DA_TAO)).is_ok_and(|s| s == *ma),
            "thư mục {} không do lệnh `tao` dựng — không xoá dữ liệu",
            dir.display()
        );
        anyhow::ensure!(
            !cac.iter().any(|(m, t)| m != ma && long_nhau(&dir, t)),
            "thư mục trùng hoặc lồng với cơ quan khác — không xoá"
        );
        anyhow::ensure!(!tam.exists(), "đã có {} — xử lý trước khi xoá", tam.display());
    }
    sqlx::query("UPDATE co_quan SET hoat_dong = 0 WHERE ma = ?").bind(ma).execute(db).await?;
    if !dang_do {
        // Bộ định tuyến đang chạy tắt tiến trình của cơ quan ngừng hoạt động trong vòng 10 giây.
        let het_han = Instant::now() + Duration::from_secs(60);
        while let Err(e) = std::fs::rename(&dir, &tam) {
            anyhow::ensure!(
                Instant::now() < het_han,
                "không giải phóng được {} ({e}). Cơ quan đã NGỪNG, dữ liệu còn nguyên — đóng chương trình đang mở thư mục rồi chạy lại",
                dir.display()
            );
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }
    std::fs::remove_dir_all(&tam).map_err(|e| anyhow::anyhow!("xoá {} chưa xong ({e}) — chạy lại lệnh", tam.display()))?;
    sqlx::query("DELETE FROM co_quan WHERE ma = ?").bind(ma).execute(db).await?;
    println!("Đã xoá cơ quan '{ma}' và toàn bộ dữ liệu của nó.");
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();
    let control = std::env::var("CONTROL_DB").map_err(|_| anyhow::anyhow!("thiếu CONTROL_DB (tệp danh bạ cơ quan)"))?;
    let danh_ba = mo_danh_ba(&control).await?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("them") => return them(&danh_ba, &args[1..]).await,
        Some("tao") => return tao(&danh_ba, &args[1..]).await,
        Some("xoa") => return xoa(&danh_ba, &args[1..]).await,
        Some("lien-ket") => return lien_ket(&danh_ba, &args[1..]).await,
        Some(l) => anyhow::bail!("lệnh không rõ: {l}"),
        None => {}
    }
    // Không có mặc định: nhầm cổng là chiếm chỗ hệ đang chạy.
    let bind = std::env::var("DINH_TUYEN_BIND").map_err(|_| anyhow::anyhow!("thiếu DINH_TUYEN_BIND, ví dụ 127.0.0.1:8090"))?;
    let exe = exe_co_quan()?;
    let app = App {
        danh_ba,
        khe: Arc::default(),
        cong_da_cap: Arc::default(),
        client: Client::builder(TokioExecutor::new()).build_http(),
        exe,
        ui_dist: ui_dist()?,
        tin_proxy: std::env::var("TRUST_PROXY").as_deref() == Ok("true"),
    };
    let nen = app.clone();
    tokio::spawn(async move {
        let mut nhip = tokio::time::interval(Duration::from_secs(10));
        loop {
            nhip.tick().await;
            nen.dong_bo().await;
        }
    });
    let listener = tokio::net::TcpListener::bind(&bind).await?;
    tracing::info!("định tuyến theo tên miền đang lắng nghe tại http://{bind}");
    let router = axum::Router::new().fallback(chuyen_tiep).with_state(app);
    axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_chuan_hoa() {
        for (vao, ra) in [("A.Example.VN", "a.example.vn"), ("a.example.vn:8443", "a.example.vn"), ("a.example.vn.", "a.example.vn"), ("127.0.0.1:80", "127.0.0.1"), ("[::1]:80", "[::1]")] {
            assert_eq!(chuan_host(vao).as_deref(), Some(ra), "{vao}");
        }
        for sai in ["", ".", "a..vn", "a.vn..", "a.vn:", "a.vn:x", "a.vn:80:1", "u@a.vn", "a.vn/x", "a.vn, b.vn", "a vn", "[abc]", "[::1]x"] {
            assert_eq!(chuan_host(sai), None, "{sai}");
        }
    }

    #[test]
    fn mot_host_va_khop_dia_chi_tuyet_doi() {
        let mut h = HeaderMap::new();
        assert_eq!(ten_mien_yeu_cau(&h, &Uri::from_static("/x")), None);
        h.insert(header::HOST, HeaderValue::from_static("a.vn"));
        assert_eq!(ten_mien_yeu_cau(&h, &Uri::from_static("/x")).as_deref(), Some("a.vn"));
        assert_eq!(ten_mien_yeu_cau(&h, &Uri::from_static("http://b.vn/x")), None);
        h.append(header::HOST, HeaderValue::from_static("b.vn"));
        assert_eq!(ten_mien_yeu_cau(&h, &Uri::from_static("/x")), None);
    }

    #[test]
    fn chung_thu_muc_hoac_node_thi_loai_ca_hai() {
        let c = |ma: &str, dir: &str, node: &str| CoQuan { ma: ma.into(), thu_muc: dir.into(), node: node.into() };
        let con = loai_trung(vec![c("a", "/d/a", ""), c("b", "/d/a/uploads/b", ""), c("c", "/d/c", "http://n"), c("d", "/d/d", "http://n"), c("e", "/d/e", ""), c("f", "/d/ee", "")]);
        assert_eq!(con.iter().map(|x| x.ma.as_str()).collect::<Vec<_>>(), ["e", "f"]);
        assert_eq!(chuan_node("http://LocalHost:8081/"), "http://127.0.0.1:8081");
    }

    #[test]
    fn khong_tin_dia_chi_do_khach_tu_khai() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", HeaderValue::from_static("203.0.113.9"));
        h.insert("x-real-ip", HeaderValue::from_static("203.0.113.9"));
        h.insert("x-forwarded-host", HeaderValue::from_static("b.vn"));
        dat_dia_chi_khach(&mut h, "::ffff:10.0.0.5".parse().unwrap(), false);
        assert_eq!(h.get("x-forwarded-for").unwrap(), "10.0.0.5");
        assert!(h.get("x-real-ip").is_none() && h.get("x-forwarded-host").is_none());
    }
}
