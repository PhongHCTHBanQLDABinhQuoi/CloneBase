//! Kiểm thử esign trên SQLite trong bộ nhớ: migration thật + bảng lõi Node (settings/notifications/audit_logs/files) tạo tay.
use super::*;
use axum::body::{to_bytes, Bytes};
use axum::extract::Path;
use axum::http::{HeaderMap, StatusCode};
use sqlx::sqlite::SqlitePoolOptions;

async fn setup() -> (SqlitePool, PathBuf) {
    let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    for ddl in [
        "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER)",
        "CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT, entity TEXT, entity_id INTEGER, actor_id INTEGER, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
        "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL)",
        "CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, original_name TEXT, stored_path TEXT, mime TEXT, size INTEGER, sha256 TEXT, uploaded_by INTEGER, entity TEXT, entity_id INTEGER, created_at TEXT, deleted_at TEXT)",
    ] {
        sqlx::query(ddl).execute(&db).await.unwrap();
    }
    platform_core::migrate::run(&db).await.unwrap();
    for r in ["director", "manager", "hr", "clerk", "staff"] {
        sqlx::query("INSERT OR IGNORE INTO roles (code, name) VALUES (?, ?)").bind(r).bind(r).execute(&db).await.unwrap();
    }
    seed_perms(&db).await.unwrap();
    for (id, un) in [(1, "truongphong"), (2, "nv1"), (3, "nv2")] {
        sqlx::query("INSERT INTO users (id, username, full_name, status, password_hash) VALUES (?, ?, ?, 'active', ?)")
            .bind(id).bind(un).bind(un).bind(platform_core::auth::hash_password("Matkhau@123").unwrap()).execute(&db).await.unwrap();
    }
    for id in [1, 2, 3] {
        sqlx::query("INSERT INTO esign_signatures (user_id, kind, name, is_default, created_at) VALUES (?, 'signature', 'ck', 1, '2026-01-01 00:00:00')")
            .bind(id).execute(&db).await.unwrap();
    }
    // Mẫu hiển thị chữ ký mặc định bật ảnh (show_image=true, ext.rs ap_default). Node (service.js:490) và
    // Rust (esign.rs sign_inner) đều ĐÒI tệp ảnh của mẫu chữ ký khi show_image=true — mà các mẫu test ở trên
    // chưa đính ảnh nên luồng ký trả CONFLICT "Tệp … không còn trên hệ thống". Dùng cấu hình chữ-only
    // (show_image=false, giữ show_name) — một cấu hình Node hỗ trợ (service.js:482 → sig=null) — để kiểm luồng
    // ĐÓNG CHỮ KÝ THẬT bằng văn bản mà không cần dựng tệp ảnh.
    sqlx::query("INSERT INTO settings (key, value) VALUES ('esign.appearance', ?)")
        .bind(r#"{"show_image":false}"#).execute(&db).await.unwrap();
    let dir = std::env::temp_dir().join(format!("esign-test-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    std::fs::create_dir_all(&dir).unwrap();
    (db, dir)
}
fn user(id: i64, perms: &[&str]) -> User {
    User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
}
/// Chỉ đăng ký nguồn `request`: người id 2 xem được mục #7, KỂ CẢ admin khác không xem được.
struct OnlyUser2;
#[async_trait]
impl EntityAccess for OnlyUser2 {
    async fn can_view(&self, u: &User, id: i64) -> bool {
        u.id == 2 && id == 7
    }
}
fn core() -> Core {
    let mut reg = EntityRegistry::new();
    reg.register("request", Arc::new(OnlyUser2));
    Core { entities: Arc::new(reg), events: None }
}
fn hdr() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("x-requested-with", "qtdh".parse().unwrap());
    h
}
fn ext(svc: &EsignService) -> Svc {
    Extension(svc.clone())
}
async fn body(r: Result<Response, Response>) -> (StatusCode, Value) {
    let resp = match r { Ok(x) | Err(x) => x };
    let st = resp.status();
    let b = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (st, serde_json::from_slice(&b).unwrap_or(Value::Null))
}
/// Một PDF hợp lệ tối giản (1 trang, không mã hóa) — có cây trang + bảng xref đúng offset để
/// `lopdf` parse và `stamp_signature`/`append_certificate` đóng dấu được (bản cũ là PDF giả,
/// `lopdf` không dựng được trang nên luồng ký thật vỡ). Chữ dạng văn bản để `inspect_pdf` đếm 1 trang.
fn sample_pdf() -> Vec<u8> {
    let objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << >> >>",
    ];
    let mut pdf = String::from("%PDF-1.5\n");
    let mut offsets = Vec::with_capacity(objs.len());
    for (i, body) in objs.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{body}\nendobj\n", i + 1));
    }
    let xref_at = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1));
    for off in &offsets {
        pdf.push_str(&format!("{off:010} 00000 n \n"));
    }
    pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF", objs.len() + 1));
    pdf.into_bytes()
}
async fn upload_pdf(db: &SqlitePool, dir: &PathBuf, uid: i64) -> i64 {
    let bytes = sample_pdf();
    std::fs::create_dir_all(dir.join("2026/01")).unwrap();
    std::fs::write(dir.join("2026/01/t.pdf"), &bytes).unwrap();
    sqlx::query("INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, created_at) VALUES ('to-trinh.pdf', '2026/01/t.pdf', 'application/pdf', ?, ?, ?, ?)")
        .bind(bytes.len() as i64).bind(sha256_hex(&bytes)).bind(uid).bind(now_str()).execute(db).await.unwrap();
    sqlx::query_scalar("SELECT last_insert_rowid()").fetch_one(db).await.unwrap()
}

#[tokio::test]
async fn vong_doi_ho_so_ky_tuan_tu() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let creator = user(2, &[PERM_USE]);
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (st, v) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": "Tờ trình A", "file_id": fid, "signers": [2, 1]}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let id = v["id"].as_i64().unwrap();
    // người thứ 2 (id 1) chưa đến lượt
    let (st, v) = body(do_sign(ext(&svc), AuthUser(user(1, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
    // người ngoài không liên quan không xem được (per-object, lớp 2)
    let (st, _) = body(detail(ext(&svc), AuthUser(user(3, &[PERM_USE])), core(), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // sai mật khẩu
    let (st, _) = body(do_sign(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Path(id), Json(json!({"password": "sai"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    // người đầu ký đúng lượt
    let (st, v) = body(do_sign(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Path(id), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["status"], json!("pending"));
    assert_eq!(v["stamped"], json!(true)); // ký thật (E1) đóng chữ ký lên PDF → stamped=true
    // người thứ hai ký xong -> hoàn thành
    let (st, v) = body(do_sign(ext(&svc), AuthUser(user(1, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["status"], json!("completed"));
    let (_, d) = body(detail(ext(&svc), AuthUser(creator), core(), hdr(), Path(id)).await).await;
    assert_eq!(d["status"], json!("completed"));
    assert_eq!(d["versions"].as_array().unwrap().len(), 4); // gốc + 2 lượt ký + bản cuối
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM esign_history WHERE doc_id = ?").bind(id).fetch_one(&db).await.unwrap();
    assert!(n >= 4);
}

#[tokio::test]
async fn tu_choi_huy_va_khoa_xoa() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let creator = user(2, &[PERM_USE]);
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (_, v) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": "Tờ trình B", "file_id": fid, "signers": [1]}))).await).await;
    let id = v["id"].as_i64().unwrap();
    // thiếu lý do
    let (st, _) = body(do_reject(ext(&svc), AuthUser(user(1, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, _) = body(do_reject(ext(&svc), AuthUser(user(1, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({"reason": "sai nội dung"}))).await).await;
    assert_eq!(st, StatusCode::OK);
    // đã từ chối: không ký được nữa
    let (st, _) = body(do_sign(ext(&svc), AuthUser(user(1, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    // entity: can_attach luôn false -> không ai (kể cả admin) đính/xóa tệp của hồ sơ ký
    let ent = EsignDocEntity(svc.clone());
    let admin = User { id: 9, username: "admin".into(), perms: vec!["*".into()], is_admin: true, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] };
    assert!(!ent.can_attach(&admin, id).await);
    assert!(ent.can_view(&admin, id).await); // view_all của admin vẫn qua lớp 1, nhưng không có route xóa nào tồn tại
    // hồ sơ khác: thu hồi
    let fid2 = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (_, v2) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": "Tờ trình C", "file_id": fid2, "signers": [1]}))).await).await;
    let id2 = v2["id"].as_i64().unwrap();
    let (st, _) = body(do_void(ext(&svc), AuthUser(user(3, &[PERM_USE])), core(), hdr(), Path(id2), Json(json!({"reason": "nhầm"}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "chỉ người trình ký được thu hồi");
    let (st, v) = body(do_void(ext(&svc), AuthUser(creator), core(), hdr(), Path(id2), Json(json!({"reason": "nhầm người ký"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn danh_sach_theo_hop_vai_tro_va_quyen() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let creator = user(2, &[PERM_USE]);
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (_, v) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": "Tờ trình D", "file_id": fid, "signers": [1]}))).await).await;
    let id = v["id"].as_i64().unwrap();
    let mut q = HashMap::new();
    q.insert("box".to_string(), "my_turn".to_string());
    let (_, out) = body(list(ext(&svc), AuthUser(user(1, &[PERM_USE])), Query(q)).await).await;
    assert_eq!(out["total"], json!(1));
    assert_eq!(out["items"][0]["id"], json!(id));
    // nv2 (id 3) không liên quan, không có view_all -> không thấy
    let (_, out3) = body(list(ext(&svc), AuthUser(user(3, &[PERM_USE])), Query(HashMap::new())).await).await;
    assert_eq!(out3["total"], json!(0));
    // thiếu quyền esign.use ở mọi route (lớp 1)
    let (st, _) = body(list(ext(&svc), AuthUser(user(3, &[])), Query(HashMap::new())).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, _) = body(ext::meta(ext(&svc), AuthUser(user(3, &[]))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // người có view_all thấy hết, không cần có tên trong hồ sơ
    let (_, out9) = body(list(ext(&svc), AuthUser(user(9, &[PERM_USE, PERM_VIEW_ALL])), Query(HashMap::new())).await).await;
    assert_eq!(out9["total"], json!(1));
}

#[test]
fn pdf_va_sha256() {
    let ok = inspect_pdf(&sample_pdf()).unwrap();
    assert_eq!(ok.page_count, 1);
    assert!(inspect_pdf(b"khong phai pdf").is_err());
    let mut enc = sample_pdf();
    enc.extend_from_slice(b"\n/Encrypt 1 0 R");
    assert!(inspect_pdf(&enc).is_err());
    assert_eq!(sha256_hex(b"abc").len(), 64);
}

#[tokio::test]
async fn khong_muon_duoc_tep_cua_phan_he_khac() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let set = |e: &'static str| sqlx::query("UPDATE files SET entity = ?, entity_id = 7 WHERE id = ?").bind(e).bind(fid).execute(&db);
    let req = || json!({"title": "X", "file_id": fid, "signers": [2]});
    let mut admin = user(1, &[PERM_USE, PERM_VIEW_ALL]);
    admin.is_admin = true;
    // thực thể ngoài danh sách nguồn (VD hồ sơ nhân sự) bị chặn
    set("hrm_profile").await.unwrap();
    let (st, _) = body(create(ext(&svc), AuthUser(user(2, &[PERM_USE])), core(), hdr(), Json(req())).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    // nguồn hợp lệ nhưng không có quyền xem, kể cả admin
    set("request").await.unwrap();
    let (st, _) = body(create(ext(&svc), AuthUser(admin.clone()), core(), hdr(), Json(req())).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let q = HashMap::from([("source_type".to_string(), "request".to_string()), ("source_id".to_string(), "7".to_string())]);
    let (st, _) = body(source_files(ext(&svc), AuthUser(admin), core(), Query(q.clone())).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // Đề xuất số 7: người số 2 là người đề xuất — chỉ xem được thôi thì không trình ký được.
    sqlx::query("INSERT INTO req_requests (id, type_id, title, requester_id) VALUES (7, 1, 'Đề xuất kiểm thử', 3)").execute(&db).await.unwrap();
    let (st, v) = body(create(ext(&svc), AuthUser(user(2, &[PERM_USE])), core(), hdr(), Json(req())).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "xem được nhưng không phải người đề xuất/duyệt: {v}");
    sqlx::query("UPDATE req_requests SET requester_id = 2 WHERE id = 7").execute(&db).await.unwrap();
    // người có quyền: liệt kê được, trình ký được trên BẢN SAO (tệp nguồn giữ nguyên)
    let (_, v) = body(source_files(ext(&svc), AuthUser(user(2, &[PERM_USE])), core(), Query(q.clone())).await).await;
    assert_eq!(v.as_array().unwrap().len(), 1);
    let (st, v) = body(create(ext(&svc), AuthUser(user(2, &[PERM_USE])), core(), hdr(), Json(req())).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let e: String = sqlx::query_scalar("SELECT entity FROM files WHERE id = ?").bind(fid).fetch_one(&db).await.unwrap();
    assert_eq!(e, "request");
    let (_, v) = body(by_source(ext(&svc), AuthUser(user(2, &[PERM_USE])), Query(q.clone())).await).await;
    assert_eq!(v.as_array().unwrap().len(), 1);
    let (_, v) = body(by_source(ext(&svc), AuthUser(user(3, &[PERM_USE])), Query(q)).await).await;
    assert_eq!(v.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn xac_minh_tep_va_ho_so_thay_the() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let me = || AuthUser(user(2, &[PERM_USE]));
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (_, v) = body(create(ext(&svc), me(), core(), hdr(), Json(json!({"title": "A", "file_id": fid, "signers": [2]}))).await).await;
    let a = v["id"].as_i64().unwrap();
    let check = |who: i64| verify_file(ext(&svc), AuthUser(user(who, &[PERM_USE])), hdr(), Query(HashMap::new()), Bytes::from(sample_pdf()));
    let (_, v) = body(check(2).await).await;
    assert_eq!(v["level"], json!("warning"), "{v}"); // bản gốc trùng phiên bản 1, chưa phải bản cuối
    let (st, _) = body(do_sign(ext(&svc), me(), core(), hdr(), Path(a), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::OK);
    // Ký thật (E1/E2) đóng chữ ký lên PDF + thêm trang xác nhận → BẢN CUỐI khác bản gốc. Xác minh phải
    // tải đúng tệp cuối (final_file_id) mới hợp lệ (trước đây ký chỉ sao chép nên bản gốc trùng bản cuối).
    let final_path: String = sqlx::query_scalar("SELECT f.stored_path FROM files f JOIN esign_docs d ON d.final_file_id = f.id WHERE d.id = ?").bind(a).fetch_one(&db).await.unwrap();
    let final_bytes = std::fs::read(svc.upload_dir.join(&final_path)).unwrap();
    let (_, v) = body(verify_file(ext(&svc), me(), hdr(), Query(HashMap::new()), Bytes::from(final_bytes)).await).await;
    assert_eq!(v["valid"], json!(true), "{v}");
    // người ngoài biết được hợp lệ hay không nhưng không thấy tiêu đề/người ký
    let (_, v) = body(check(3).await).await;
    assert_eq!((v["doc"]["title"].clone(), v["doc"]["signers"].clone()), (json!(""), json!([])));
    // thay thế: người khác bị chặn; chủ hồ sơ thay được đúng một lần, hồ sơ cũ bị vô hiệu
    let f3 = upload_pdf(&db, &svc.upload_dir, 3).await;
    let (st, _) = body(create(ext(&svc), AuthUser(user(3, &[PERM_USE])), core(), hdr(), Json(json!({"title": "B", "file_id": f3, "signers": [3], "replaces_id": a}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let f2 = upload_pdf(&db, &svc.upload_dir, 2).await;
    let req = json!({"title": "B", "file_id": f2, "signers": [2], "replaces_id": a});
    let (st, v) = body(create(ext(&svc), me(), core(), hdr(), Json(req)).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (_, d) = body(detail(ext(&svc), me(), core(), hdr(), Path(a)).await).await;
    assert_eq!((d["status"].clone(), d["replaced_by_id"].clone()), (json!("voided"), v["id"].clone()));
    let f4 = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (st, _) = body(create(ext(&svc), me(), core(), hdr(), Json(json!({"title": "C", "file_id": f4, "signers": [2], "replaces_id": a}))).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn vi_tri_ky_sla_hang_loat_va_bien_ban() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let me = || AuthUser(user(2, &[PERM_USE]));
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    // vị trí ngoài số trang bị từ chối
    let bad = json!({"title": "P", "file_id": fid, "signers": [{"user_id": 2, "placements": [{"page": 9, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.1}]}]});
    let (st, _) = body(create(ext(&svc), me(), core(), hdr(), Json(bad)).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, v) = body(create(ext(&svc), me(), core(), hdr(), Json(json!({"title": "P", "file_id": fid, "signers": [2], "sla_hours": 8}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let id = v["id"].as_i64().unwrap();
    let (_, d) = body(detail(ext(&svc), me(), core(), hdr(), Path(id)).await).await;
    assert_eq!(d["signers"][0]["placements"][0]["page"], json!(1));
    assert!(d["signers"][0]["sla_due_at"].is_string());
    assert_eq!(d["sla_hours"], json!(8));
    // quá hạn lượt: báo đúng một lần
    sqlx::query("UPDATE esign_signers SET sla_due_at = '2020-01-01 00:00:00' WHERE doc_id = ?").bind(id).execute(&db).await.unwrap();
    assert_eq!(super::ext::sla_check(&svc).await.unwrap(), (0, 1));
    assert_eq!(super::ext::sla_check(&svc).await.unwrap(), (0, 0));
    super::ext::due_check(&svc).await.unwrap();
    let (st, v) = body(super::ext::batch_sign(ext(&svc), me(), core(), hdr(), Json(json!({"ids": [id, 999], "password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!((v["signed"].clone(), v["total"].clone()), (json!(1), json!(2)), "{v}");
    let (st, v) = body(super::ext::record(ext(&svc), me(), core(), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["steps"][0]["result"], json!("Đã ký"));
    let (st, _) = body(super::ext::record(ext(&svc), AuthUser(user(3, &[PERM_USE])), core(), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, v) = body(super::ext::report(ext(&svc), AuthUser(user(1, &[PERM_USE, PERM_VIEW_ALL])), Query(HashMap::new())).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["actions"], json!(1));
}

#[tokio::test]
async fn khoa_khi_sai_mat_khau_nhieu_lan() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db, dir);
    let u = user(2, &[PERM_USE]);
    for _ in 0..5 {
        assert!(check_password(&svc, &u, Some("sai")).await.is_err());
    }
    let (st, _) = body(check_password(&svc, &u, Some("Matkhau@123")).await.map(|_| StatusCode::OK.into_response())).await;
    assert_eq!(st, StatusCode::TOO_MANY_REQUESTS);
}

#[test]
fn gio_lam_viec() {
    assert_eq!(super::ext::parse_work("07:30-11:30,13:00-17:00"), vec![(450, 690), (780, 1020)]);
}

// ── WAVE 8.7 đợt 2: nguồn là văn bản MẬT (ES-1), quản trị không quản hồ sơ của người khác (ES-2) ──
fn admin9() -> User {
    let mut a = user(9, &["*"]);
    a.is_admin = true;
    a
}

#[test]
fn nguon_mat_logic_thuan() {
    assert_eq!(secret_src_table("doc_incoming"), Some("doc_incoming"));
    assert_eq!(secret_src_table("doc_outgoing"), Some("doc_outgoing"));
    assert_eq!(secret_src_table("doc_outgoing_signed"), Some("doc_outgoing"));
    assert_eq!(secret_src_table("request"), None);
    assert_eq!(secret_src_table(""), None);
    assert!(!is_secrecy("") && !is_secrecy("normal"));
    assert!(is_secrecy("secret") && is_secrecy("top_secret"));
    // không có view_all: chỉ điều kiện "người liên quan", không đụng bảng văn bản
    let (w, ps) = visible_sql(false, 7, "d");
    assert!(w.starts_with("(d.created_by = ?") && !w.contains("secrecy"), "{w}");
    assert_eq!(ps.len(), 3);
    // có view_all: xem hết TRỪ hồ sơ nguồn mật (khi đó quay về điều kiện người liên quan)
    let (w, ps) = visible_sql(true, 7, "d");
    assert!(w.starts_with("(NOT ((") && w.contains("FROM doc_incoming si0") && w.contains("FROM doc_outgoing so0"), "{w}");
    assert!(w.contains("'doc_outgoing', 'doc_outgoing_signed'") && w.ends_with("w0.user_id = ?)))"), "{w}");
    assert_eq!(ps.len(), 3);
}

#[tokio::test]
async fn nguon_van_ban_mat_khong_ap_view_all() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let creator = user(2, &[PERM_USE]);
    let leader = user(8, &[PERM_USE, PERM_VIEW_ALL]);
    for sec in ["normal", "secret"] {
        sqlx::query("INSERT INTO doc_outgoing (type_code, summary, secrecy) VALUES ('CV', 'van ban di', ?)").bind(sec).execute(&db).await.unwrap();
    }
    sqlx::query("INSERT INTO doc_incoming (year, number, received_date, issuer, summary, secrecy) VALUES (2026, 1, '2026-01-01', 'UBND', 'van ban den', 'top_secret')").execute(&db).await.unwrap();
    // 4 hồ sơ ký của người id 2 (người ký: id 1), gắn nguồn: đi thường #1, đi mật #2, đến mật #1, bản đã ký của đi mật #2
    let mut ids = vec![];
    for (i, (st, sid)) in [("doc_outgoing", 1), ("doc_outgoing", 2), ("doc_incoming", 1), ("doc_outgoing_signed", 2)].into_iter().enumerate() {
        let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
        let (stt, v) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": format!("Ho so {i}"), "file_id": fid, "signers": [1]}))).await).await;
        assert_eq!(stt, StatusCode::OK, "{v}");
        let id = v["id"].as_i64().unwrap();
        sqlx::query("UPDATE esign_docs SET source_type = ?, source_id = ? WHERE id = ?").bind(st).bind(sid).bind(id).execute(&db).await.unwrap();
        ids.push(id);
    }
    let (normal, secret) = (ids[0], ids[1]);
    let ent = EsignDocEntity(svc.clone());
    for who in [admin9(), leader.clone()] {
        // chi tiết, biên bản, thực thể (= quyền mở TỆP): nguồn thường xem được, nguồn mật thì không — kể cả `*`
        let (st, _) = body(detail(ext(&svc), AuthUser(who.clone()), core(), hdr(), Path(normal)).await).await;
        assert_eq!(st, StatusCode::OK);
        assert!(ent.can_view(&who, normal).await);
        for id in &ids[1..] {
            let (st, v) = body(detail(ext(&svc), AuthUser(who.clone()), core(), hdr(), Path(*id)).await).await;
            assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
            assert_eq!(v["error"], json!("Bạn không có quyền xem hồ sơ ký này"));
            let (st, _) = body(super::ext::record(ext(&svc), AuthUser(who.clone()), core(), hdr(), Path(*id)).await).await;
            assert_eq!(st, StatusCode::FORBIDDEN);
            assert!(!ent.can_view(&who, *id).await);
        }
        // danh sách, đếm, theo nguồn: chỉ còn hồ sơ nguồn thường
        let (_, out) = body(list(ext(&svc), AuthUser(who.clone()), Query(HashMap::new())).await).await;
        assert_eq!(out["total"], json!(1), "{out}");
        assert_eq!(out["items"][0]["id"], json!(normal));
        let (st, _) = body(counts(ext(&svc), AuthUser(who.clone())).await).await;
        assert_eq!(st, StatusCode::OK);
        let q = |sid: &str| HashMap::from([("source_type".to_string(), "doc_outgoing".to_string()), ("source_id".to_string(), sid.to_string())]);
        let (_, v) = body(by_source(ext(&svc), AuthUser(who.clone()), Query(q("2"))).await).await;
        assert_eq!(v.as_array().unwrap().len(), 0, "{v}");
        let (_, v) = body(by_source(ext(&svc), AuthUser(who.clone()), Query(q("1"))).await).await;
        assert_eq!(v.as_array().unwrap().len(), 1, "{v}");
        // xác minh theo mã: không lộ tiêu đề, người ký
        let token: String = sqlx::query_scalar("SELECT verify_token FROM esign_docs WHERE id = ?").bind(secret).fetch_one(&db).await.unwrap();
        let (st, v) = body(verify_by_code(ext(&svc), AuthUser(who.clone()), Path(token)).await).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!((v["can_view"].clone(), v["title"].clone(), v["id"].clone(), v["signers"].clone()), (json!(false), json!(""), Value::Null, json!([])), "{v}");
        assert!(v.get("creator_name").is_none());
    }
    // báo cáo: lượt quá hạn của hồ sơ nguồn mật không lộ tiêu đề
    sqlx::query("UPDATE esign_signers SET sla_due_at = '2020-01-01 00:00:00'").execute(&db).await.unwrap();
    let (st, v) = body(super::ext::report(ext(&svc), AuthUser(leader.clone()), Query(HashMap::new())).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let over = v["overdue"].as_array().unwrap();
    assert_eq!(over.len(), 4, "{v}");
    for o in over {
        assert_eq!(o["title"] == json!(""), o["doc_id"] != json!(normal), "{o}");
    }
    // người liên quan vẫn xem đủ: người trình, người ký được giao, người theo dõi (kể cả khi đó là quản trị)
    let (_, out) = body(list(ext(&svc), AuthUser(creator.clone()), Query(HashMap::new())).await).await;
    assert_eq!(out["total"], json!(4));
    assert!(ent.can_view(&creator, secret).await && ent.can_view(&user(1, &[PERM_USE]), secret).await);
    assert!(!ent.can_view(&user(3, &[PERM_USE]), secret).await);
    sqlx::query("INSERT INTO esign_watchers (doc_id, user_id) VALUES (?, 9)").bind(secret).execute(&db).await.unwrap();
    let (st, _) = body(detail(ext(&svc), AuthUser(admin9()), core(), hdr(), Path(secret)).await).await;
    assert_eq!(st, StatusCode::OK);
    let (_, out) = body(list(ext(&svc), AuthUser(admin9()), Query(HashMap::new())).await).await;
    assert_eq!(out["total"], json!(2));
    // văn bản nguồn hạ về "thường" → quy tắc xem toàn bộ áp dụng lại
    sqlx::query("UPDATE doc_outgoing SET secrecy = 'normal' WHERE id = 2").execute(&db).await.unwrap();
    assert!(ent.can_view(&leader, secret).await && ent.can_view(&leader, ids[3]).await && !ent.can_view(&leader, ids[2]).await);
}

#[tokio::test]
async fn quan_tri_khong_quan_ho_so_cua_nguoi_khac() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let creator = user(2, &[PERM_USE]);
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let (_, v) = body(create(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Json(json!({"title": "To trinh E", "file_id": fid, "signers": [1]}))).await).await;
    let id = v["id"].as_i64().unwrap();
    // quản trị không liên quan: xem được (view_all) nhưng KHÔNG sửa người theo dõi, nhắc ký, thay thế
    let (st, d) = body(detail(ext(&svc), AuthUser(admin9()), core(), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::OK);
    let p = &d["perm"];
    assert_eq!((p["watchers"].clone(), p["remind"].clone(), p["replace"].clone(), p["void"].clone()), (json!(false), json!(false), json!(false), json!(true)), "{p}");
    let (st, v) = body(watchers_put(ext(&svc), AuthUser(admin9()), hdr(), Path(id), Json(json!({"watchers": [9, 3]}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["error"], json!("Chỉ người trình ký được sửa người theo dõi"));
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM esign_watchers WHERE doc_id = ?").bind(id).fetch_one(&db).await.unwrap();
    assert_eq!(n, 0);
    let (st, v) = body(remind(ext(&svc), AuthUser(admin9()), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["error"], json!("Chỉ người trình ký được nhắc ký"));
    let f9 = upload_pdf(&db, &svc.upload_dir, 9).await;
    let (st, v) = body(create(ext(&svc), AuthUser(admin9()), core(), hdr(), Json(json!({"title": "Thay", "file_id": f9, "signers": [2], "replaces_id": id}))).await).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["error"], json!("Chỉ người trình hồ sơ cũ được tạo hồ sơ thay thế"));
    // người trình ký vẫn làm được
    let (st, d) = body(detail(ext(&svc), AuthUser(creator.clone()), core(), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!((d["perm"]["watchers"].clone(), d["perm"]["remind"].clone(), d["perm"]["replace"].clone()), (json!(true), json!(true), json!(true)));
    let (st, v) = body(watchers_put(ext(&svc), AuthUser(creator.clone()), hdr(), Path(id), Json(json!({"watchers": [3]}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(remind(ext(&svc), AuthUser(creator), hdr(), Path(id)).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    // lối thoát của quản trị: thu hồi — có ghi nhật ký
    let (st, v) = body(do_void(ext(&svc), AuthUser(admin9()), core(), hdr(), Path(id), Json(json!({"reason": "thu hoi ho"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM audit_logs WHERE action = 'esign.void' AND user_id = 9 AND entity_id = ?").bind(id).fetch_one(&db).await.unwrap();
    assert_eq!(n, 1);
}

#[test]
fn buoc_cap_so_luon_la_buoc_cuoi() {
    let row = |uid: i64, role: &'static str, step: i64| (uid, role, step, "[]".to_string(), false);
    let mut list = vec![row(3, "number", 1), row(1, "sign", 2), row(2, "approve", 3)];
    number_step_last(&mut list).unwrap();
    assert_eq!(list.iter().map(|s| (s.0, s.2)).collect::<Vec<_>>(), vec![(1, 2), (2, 3), (3, 4)]);
    assert!(number_step_last(&mut vec![row(3, "number", 1)]).is_err(), "phải có người ký");
    assert!(number_step_last(&mut vec![row(1, "sign", 1), row(2, "number", 2), row(3, "number", 3)]).is_err(), "chỉ một bước cấp số");
    assert_eq!(ext::number_placements().len(), 2);
}

#[tokio::test]
async fn ban_nhap_ban_giao_va_khung_tren_trang() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let me = user(2, &[PERM_USE]);
    // Bản nháp chỉ của người soạn — người khác (kể cả admin) không sửa/xóa được.
    let (_, v) = body(extra::draft_create(ext(&svc), AuthUser(me.clone()), hdr(), Json(json!({"payload": {"title": "Nháp"}}))).await).await;
    let draft = v["id"].as_i64().unwrap();
    let (_, v) = body(extra::draft_list(ext(&svc), AuthUser(admin9())).await).await;
    assert_eq!(v.as_array().unwrap().len(), 0);
    let (st, _) = body(extra::draft_delete(ext(&svc), AuthUser(admin9()), hdr(), Path(draft)).await).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    // Hồ sơ có khung QR + ngày ký.
    let fid = upload_pdf(&db, &svc.upload_dir, 2).await;
    let marks = json!({"qr": {"page": 1, "x": 0.05, "y": 0.05, "w": 0.15, "h": 0.11}, "date": {"page": 1, "x": 0.55, "y": 0.1, "w": 0.4, "h": 0.04}});
    let (st, v) = body(create(ext(&svc), AuthUser(me.clone()), core(), hdr(), Json(json!({"title": "Tờ trình C", "file_id": fid, "signers": [1], "marks": marks}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let id = v["id"].as_i64().unwrap();
    // Chưa ủy quyền thì không bàn giao được.
    let signer = user(1, &[PERM_USE]);
    let give = || Json(json!({"user_id": 3}));
    let (st, _) = body(extra::handover(ext(&svc), AuthUser(signer.clone()), core(), hdr(), Path(id), give()).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    sqlx::query("INSERT INTO dl_delegations (principal_id, delegate_id, start_at, end_at, status) VALUES (1, 3, '2000-01-01 00:00:00', '2999-01-01 00:00:00', 'active')").execute(&db).await.unwrap();
    // Người nhận phải được dùng Ký điện tử.
    let (st, _) = body(extra::handover(ext(&svc), AuthUser(signer.clone()), core(), hdr(), Path(id), give()).await).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    sqlx::query("INSERT INTO user_roles (user_id, role_id) SELECT 3, role_id FROM role_permissions WHERE perm_code = ? LIMIT 1").bind(PERM_USE).execute(&db).await.unwrap();
    // Người khác không bàn giao hộ được, kể cả quản trị.
    let (st, _) = body(extra::handover(ext(&svc), AuthUser(admin9()), core(), hdr(), Path(id), give()).await).await;
    assert_ne!(st, StatusCode::OK);
    let (st, v) = body(extra::handover(ext(&svc), AuthUser(signer), core(), hdr(), Path(id), give()).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, v) = body(do_sign(ext(&svc), AuthUser(user(3, &[PERM_USE])), core(), hdr(), Path(id), Json(json!({"password": "Matkhau@123"}))).await).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["status"], json!("completed"));
    let from: i64 = sqlx::query_scalar("SELECT delegated_from FROM esign_signers WHERE doc_id = ?").bind(id).fetch_one(&db).await.unwrap();
    assert_eq!(from, 1);
    // Lọc theo loại lượt: chỉ tính lượt của chính người xem.
    let by_role = |r: &str| list_where(&svc, &user(3, &[PERM_USE]), &HashMap::from([("role".to_string(), r.to_string())]));
    for (role, expected) in [("sign", 1i64), ("approve", 0)] {
        let (w, ps) = by_role(role);
        assert_eq!(qn(&db, &format!("SELECT COUNT(*) FROM esign_docs d WHERE {w}"), &ps).await.unwrap(), expected, "{role}");
    }
}

#[tokio::test]
async fn ten_co_quan_theo_cau_hinh() {
    let (db, dir) = setup().await;
    let svc = EsignService::new(db.clone(), dir);
    let goc = ("Ủy ban nhân dân phường Bình Quới".to_string(), "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới".to_string());
    assert_eq!(ext::org_names(&svc).await, goc);
    assert!(ext::disclaimer(&svc).await.starts_with("Đây là chữ ký điện tử NỘI BỘ của Ban Quản lý dự án đầu tư xây dựng phường Bình Quới, "));
    for (k, v) in [("org.parent", "\"\""), ("org.name", "\"Ban Thử Nghiệm\"")] {
        sqlx::query("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind(k).bind(v).execute(&db).await.unwrap();
    }
    assert_eq!(ext::org_names(&svc).await, (String::new(), "Ban Thử Nghiệm".into()));
    let d = ext::disclaimer(&svc).await;
    assert!(d.contains("của Ban Thử Nghiệm, ") && !d.contains("Bình Quới"), "{d}");
}
