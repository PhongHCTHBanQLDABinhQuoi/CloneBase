//! Contract test phân hệ docs: SQLite trong bộ nhớ, migration thật + vài bảng lõi Node tạo tay.
//! Toàn bộ dữ liệu là tổng hợp.
use super::db::{self, p};
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query, State};
use sqlx::sqlite::SqlitePoolOptions;
use std::collections::HashMap;

// Người dùng tổng hợp: 1 giám đốc · 2 văn thư · 3 trưởng phòng A · 4 chuyên viên A · 5 người ngoài (phòng B).
const GD: i64 = 1;
const VT: i64 = 2;
const TP: i64 = 3;
const CV: i64 = 4;
const LA: i64 = 5;

async fn setup() -> DocsService {
    let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    for ddl in [
        "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER)",
        "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL)",
        "CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, original_name TEXT, entity TEXT, entity_id INTEGER, uploaded_by INTEGER, deleted_at TEXT)",
    ] {
        sqlx::query(ddl).execute(&db).await.unwrap();
    }
    platform_core::migrate::run(&db).await.unwrap();
    let svc = DocsService::new(db.clone());
    for (id, code, head) in [(1, "HCTH", TP), (2, "KT", LA)] {
        svc.one("INSERT INTO departments (id, code, name, head_user_id) VALUES (?, ?, ?, ?) RETURNING id", &p![id, code, format!("Phòng {code}"), head]).await.unwrap();
    }
    for (id, dept) in [(GD, 1), (VT, 1), (TP, 1), (CV, 1), (LA, 2)] {
        svc.one("INSERT INTO users (id, username, full_name, department_id, status) VALUES (?, ?, ?, ?, 'active') RETURNING id", &p![id, format!("u{id}"), format!("Người dùng {id}"), dept]).await.unwrap();
    }
    for (id, code) in [(901, "director"), (902, "clerk")] {
        svc.one("INSERT OR IGNORE INTO roles (id, code, name) VALUES (?, ?, ?) RETURNING id", &p![id, code, code]).await.unwrap();
    }
    seed_perms(&db).await.unwrap();
    for (uid, code) in [(GD, "director"), (VT, "clerk")] {
        svc.one("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ? RETURNING user_id", &p![uid, code]).await.unwrap();
    }
    svc
}

fn user(id: i64) -> User {
    // `tasks.create` có ở MỌI role qua roleDefaults (director/manager/hr/clerk/staff) — lãnh đạo chỉ đạo
    // và trưởng phòng giao cá nhân tạo công việc liên kết (GAP-D1) cần nó, giống thực tế.
    const TASK_CREATE: &str = crate::tasks::PERM_CREATE;
    let perms: &[&str] = match id {
        GD => &[PERM_DIRECT, PERM_VIEW_ALL, TASK_CREATE],
        VT => &[PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_VIEW_ALL, PERM_INT_ISSUE, TASK_CREATE],
        TP => &[TASK_CREATE],
        _ => &[],
    };
    User {
        id,
        username: format!("u{id}"),
        perms: perms.iter().map(|s| s.to_string()).collect(),
        is_admin: false,
        department_id: Some(if id == LA { 2 } else { 1 }),
        is_manager: id == TP,
        managed_dept_ids: match id {
            TP => vec![1],
            LA => vec![2],
            _ => vec![],
        },
        direct_report_ids: vec![],
    }
}
/// Quản trị `*` không liên quan văn bản nào.
fn admin() -> User {
    User { id: 99, username: "admin".into(), perms: vec![], is_admin: true, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
}
fn hdr() -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("x-requested-with", "qtdh".parse().unwrap());
    h
}
fn st(svc: &DocsService) -> State<DocsService> {
    State(svc.clone())
}
fn ev() -> Ev {
    Ev(Events::new(reqwest::Client::new(), "", ""))
}
fn me(id: i64) -> AuthUser {
    AuthUser(user(id))
}
fn q(p: &[(&str, &str)]) -> Query<HashMap<String, String>> {
    Query(p.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())
}
async fn body(r: Res) -> (u16, Value) {
    let resp = match r {
        Ok(x) | Err(x) => x,
    };
    let code = resp.status().as_u16();
    let b = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (code, serde_json::from_slice(&b).unwrap_or(Value::Null))
}
/// Lấy thân của một phản hồi phải thành công.
async fn good(r: Res) -> Value {
    let (code, v) = body(r).await;
    assert_eq!(code, 200, "{v}");
    v
}
async fn code_of(r: Res) -> u16 {
    body(r).await.0
}
async fn attach(svc: &DocsService, entity: &str, id: i64) {
    svc.one("INSERT INTO files (original_name, entity, entity_id) VALUES ('thu.pdf', ?, ?) RETURNING id", &p![entity, id]).await.unwrap();
}

mod vb_den {
    use super::*;
    use crate::docs::incoming::t::*;

    async fn vao_so(svc: &DocsService, extra: Value) -> i64 {
        let mut b = json!({ "received_date": today_str(), "issuer": "UBND phường", "summary": "Đề nghị phối hợp" });
        for (k, v) in extra.as_object().unwrap() {
            b[k] = v.clone();
        }
        good(create(st(svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap()
    }

    #[tokio::test]
    async fn luong_vao_so_chi_dao_xu_ly_hoan_thanh() {
        let svc = setup().await;
        // Không có quyền / thiếu CSRF
        let b = json!({ "received_date": today_str(), "issuer": "X", "summary": "Y" });
        assert_eq!(code_of(create(st(&svc), ev(), me(CV), hdr(), Json(b.clone())).await).await, 403);
        assert_eq!(code_of(create(st(&svc), ev(), me(VT), HeaderMap::new(), Json(b)).await).await, 403);
        let id = vao_so(&svc, json!({ "leader_id": GD })).await;
        let d = good(detail(st(&svc), me(GD), Path(id)).await).await;
        assert_eq!(d["status"], "pending_direction");
        assert_eq!(d["perm"]["doDirect"], true);
        // Người ngoài không xem được
        assert_eq!(code_of(detail(st(&svc), me(LA), Path(id)).await).await, 403);
        assert_eq!(code_of(direct(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "direction": "x", "mode": "info" }))).await).await, 403);
        good(direct(st(&svc), me(GD), hdr(), Path(id), Json(json!({ "direction": "Giao HCTH", "mode": "assign", "main_dept_id": 1 }))).await).await;
        let d = good(detail(st(&svc), me(TP), Path(id)).await).await;
        assert_eq!(d["status"], "processing");
        assert_eq!(d["main_user_id"], TP);
        assert!(d["due_date"].as_str().unwrap() > today_str().as_str());
        good(opinion(st(&svc), me(TP), hdr(), Path(id), Json(json!({ "kind": "dept", "text": "CV làm", "assignee_id": CV }))).await).await;
        good(opinion(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "kind": "handler", "text": "Đề xuất trả lời" }))).await).await;
        good(complete(st(&svc), me(TP), hdr(), Path(id), Json(json!({ "result": "Đã xử lý" }))).await).await;
        let d = good(detail(st(&svc), me(VT), Path(id)).await).await;
        assert_eq!(d["status"], "done");
        assert!(d["history"].as_array().unwrap().len() >= 5);
        assert_eq!(good(reopen(st(&svc), me(GD), hdr(), Path(id), Json(json!({ "note": "bổ sung" }))).await).await["status"], "processing");
        // Đã chỉ đạo thì không xóa được
        assert_eq!(code_of(remove(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "nhầm" }))).await).await, 400);
    }

    #[tokio::test]
    async fn van_ban_mat_khong_mo_cho_view_all_hay_admin() {
        let svc = setup().await;
        let thuong = vao_so(&svc, json!({})).await;
        // Văn thư vào sổ văn bản mật; một người có view_all khác (giám đốc) không tự thấy.
        let mat = vao_so(&svc, json!({ "secrecy": "secret", "summary": "Nội dung kín", "viewer_ids": [CV] })).await;
        assert_eq!(code_of(detail(st(&svc), me(GD), Path(mat)).await).await, 403);
        assert_eq!(code_of(detail(st(&svc), AuthUser(admin()), Path(mat)).await).await, 403);
        good(detail(st(&svc), me(CV), Path(mat)).await).await;
        let ids = |v: Value| v.as_array().unwrap().iter().map(|x| x["id"].as_i64().unwrap()).collect::<Vec<_>>();
        assert_eq!(ids(good(list(st(&svc), me(GD), q(&[])).await).await), vec![thuong]);
        assert_eq!(ids(good(list(st(&svc), AuthUser(admin()), q(&[])).await).await), vec![thuong]);
        assert_eq!(ids(good(list(st(&svc), me(CV), q(&[])).await).await), vec![mat]);
        // Gợi ý chọn không lộ trích yếu văn bản mật
        let o = good(options(st(&svc), me(CV)).await).await;
        assert!(!o[0]["label"].as_str().unwrap().contains("Nội dung kín"));
        // Trưởng phòng không thấy văn bản mật chỉ vì nhân viên phòng mình được phân công/xem
        assert_eq!(code_of(detail(st(&svc), me(TP), Path(mat)).await).await, 403);
        // Văn bản mật không chuyển cả phòng
        assert_eq!(code_of(forward(st(&svc), me(VT), hdr(), Path(mat), Json(json!({ "dept_ids": [2] }))).await).await, 400);
    }

    /// WAVE 8.7: chỉ đạo văn bản MẬT → công việc tự sinh không mang cơ quan/ký hiệu/trích yếu/nguyên văn chỉ đạo.
    #[tokio::test]
    async fn chi_dao_van_ban_mat_khong_lo_qua_cong_viec() {
        let svc = setup().await;
        let mat = vao_so(&svc, json!({ "secrecy": "secret", "summary": "Nội dung kín", "symbol": "12/CV-KIN", "leader_id": GD })).await;
        let r = good(direct(st(&svc), me(GD), hdr(), Path(mat), Json(json!({ "direction": "Chỉ đạo riêng ABC", "mode": "assign", "main_user_id": TP }))).await).await;
        let t = svc.one("SELECT title, description FROM tasks WHERE id = ?", &p![r["task_id"].as_i64().unwrap()]).await.unwrap().unwrap();
        let text = format!("{} | {}", db::s(&t, "title"), db::s(&t, "description"));
        for leak in ["Nội dung kín", "12/CV-KIN", "UBND phường", "Chỉ đạo riêng ABC"] {
            assert!(!text.contains(leak), "lộ “{leak}”: {text}");
        }
        assert!(text.contains("văn bản mật — xem trong Văn thư"), "{text}");
        // Giao cá nhân: việc con cũng không mang nguyên văn ý kiến lãnh đạo phòng
        let r = good(opinion(st(&svc), me(TP), hdr(), Path(mat), Json(json!({ "kind": "dept", "text": "Ý kiến phòng XYZ", "assignee_id": CV }))).await).await;
        let t = svc.one("SELECT description FROM tasks WHERE id = ?", &p![r["task_id"].as_i64().unwrap()]).await.unwrap().unwrap();
        assert!(!db::s(&t, "description").contains("Ý kiến phòng XYZ"), "{t}");
        // Văn bản thường vẫn ghi đủ để người xử lý nắm việc
        let thuong = vao_so(&svc, json!({ "summary": "Việc thường", "leader_id": GD })).await;
        let r = good(direct(st(&svc), me(GD), hdr(), Path(thuong), Json(json!({ "direction": "Xử lý sớm", "mode": "assign", "main_user_id": TP }))).await).await;
        let t = svc.one("SELECT description FROM tasks WHERE id = ?", &p![r["task_id"].as_i64().unwrap()]).await.unwrap().unwrap();
        assert!(db::s(&t, "description").contains("Xử lý sớm") && db::s(&t, "description").contains("Việc thường"));
    }

    #[tokio::test]
    async fn tim_kiem_khong_dau_va_dem() {
        let svc = setup().await;
        let id = vao_so(&svc, json!({ "summary": "Đề nghị giải phóng mặt bằng", "leader_id": GD })).await;
        let v = good(list(st(&svc), me(VT), q(&[("q", "giai phong mat bang")])).await).await;
        assert_eq!(v[0]["id"], id);
        assert_eq!(good(counts(st(&svc), me(GD)).await).await["direct"], 1);
        assert_eq!(good(issuers(st(&svc), me(VT), q(&[("q", "ubnd")])).await).await[0], "UBND phường");
        assert_eq!(good(next_number(st(&svc), me(VT), q(&[])).await).await["number"], 2);
    }
}

mod vb_di {
    use super::*;
    use crate::docs::outgoing::t::*;

    fn draft(extra: Value) -> Value {
        let mut b = json!({ "type_code": "QD", "summary": "Khen thưởng quý", "dept_id": 1, "signer_id": GD, "sign_mode": "gd" });
        for (k, v) in extra.as_object().unwrap() {
            b[k] = v.clone();
        }
        b
    }
    async fn tao(svc: &DocsService, extra: Value) -> i64 {
        good(create(st(svc), me(CV), hdr(), Json(draft(extra))).await).await["id"].as_i64().unwrap()
    }
    async fn ky(svc: &DocsService, id: i64) {
        attach(svc, "doc_outgoing", id).await;
        assert_eq!(good(submit(st(svc), me(CV), hdr(), Path(id)).await).await["status"], "reviewing");
        good(review(st(svc), me(TP), hdr(), Path(id), Json(json!({}))).await).await;
        good(sign(st(svc), me(GD), hdr(), Path(id), Json(json!({}))).await).await;
    }

    #[tokio::test]
    async fn luong_du_thao_ky_cap_so_phat_hanh_sua_sau() {
        let svc = setup().await;
        // Người ký không đúng thẩm quyền
        assert_eq!(code_of(create(st(&svc), me(CV), hdr(), Json(draft(json!({ "signer_id": TP })))).await).await, 400);
        assert_eq!(code_of(create(st(&svc), me(CV), hdr(), Json(draft(json!({ "sign_mode": "tl", "signer_id": TP })))).await).await, 400);
        let id = tao(&svc, json!({ "internal_dept_ids": [2] })).await;
        // Chưa có tệp dự thảo thì không trình được
        assert_eq!(code_of(submit(st(&svc), me(CV), hdr(), Path(id)).await).await, 400);
        ky(&svc, id).await;
        assert_eq!(code_of(sign(st(&svc), me(GD), hdr(), Path(id), Json(json!({}))).await).await, 400);
        // Phát hành: chỉ văn thư, bắt buộc bản đã ký
        assert_eq!(code_of(issue(st(&svc), ev(), me(CV), hdr(), Path(id), Json(json!({}))).await).await, 403);
        assert_eq!(code_of(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await, 400);
        attach(&svc, "doc_outgoing_signed", id).await;
        let r = good(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await;
        assert_eq!(r["symbol"], "01/QĐ-BQLDA-HCTH");
        // Nơi nhận đã phát hành thì xem được
        good(detail(st(&svc), me(LA), Path(id)).await).await;
        assert_eq!(code_of(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "summary": "Mới" }))).await).await, 400);
        assert_eq!(good(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "summary": "Mới", "reason": "đính chính" }))).await).await["version"], 1);
        assert_eq!(good(versions(st(&svc), me(VT), Path(id)).await).await[0]["changes"][0]["field"], "summary");
        // Sửa nơi nhận nội bộ: lịch sử ghi tên phòng; tệp không thuộc người gọi không được tính là thay đổi
        assert_eq!(code_of(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "tệp lạ", "file_ids": [999999] }))).await).await, 400);
        good(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "thêm nơi nhận", "internal_dept_ids": [1, 2] }))).await).await;
        let ch = good(versions(st(&svc), me(VT), Path(id)).await).await[0]["changes"][0].clone();
        assert_eq!(ch["field"], "internal");
        assert!(ch["before"].as_str().is_some_and(|x| !x.is_empty()) && ch["after"].as_str().is_some_and(|x| x.contains("; ")));
        // Số thứ hai tăng tiếp
        let id2 = tao(&svc, json!({})).await;
        ky(&svc, id2).await;
        assert_eq!(good(number(st(&svc), me(VT), hdr(), Path(id2), Json(json!({}))).await).await["number"], 2);
    }

    #[tokio::test]
    async fn rut_lai_tra_lai_xoa() {
        let svc = setup().await;
        let id = tao(&svc, json!({})).await;
        attach(&svc, "doc_outgoing", id).await;
        good(submit(st(&svc), me(CV), hdr(), Path(id)).await).await;
        assert_eq!(code_of(update_doc(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "summary": "x" }))).await).await, 403);
        good(withdraw(st(&svc), me(CV), hdr(), Path(id)).await).await;
        good(update_doc(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "summary": "Sửa lại" }))).await).await;
        good(submit(st(&svc), me(CV), hdr(), Path(id)).await).await;
        assert_eq!(code_of(give_back(st(&svc), me(TP), hdr(), Path(id), Json(json!({}))).await).await, 400);
        good(give_back(st(&svc), me(TP), hdr(), Path(id), Json(json!({ "reason": "chưa đạt" }))).await).await;
        assert_eq!(code_of(remove(st(&svc), me(LA), hdr(), Path(id)).await).await, 403);
        good(remove(st(&svc), me(CV), hdr(), Path(id)).await).await;
        assert_eq!(code_of(detail(st(&svc), me(CV), Path(id)).await).await, 404);
    }

    /// WAVE 8.7 (DOC-4): ký nháy / trả lại ở bước ký nháy là việc đích danh của người ký nháy — quản trị không làm thay.
    #[tokio::test]
    async fn quan_tri_khong_ky_nhay_thay() {
        let svc = setup().await;
        let id = tao(&svc, json!({})).await;
        attach(&svc, "doc_outgoing", id).await;
        assert_eq!(good(submit(st(&svc), me(CV), hdr(), Path(id)).await).await["status"], "reviewing");
        // Quản trị vẫn ĐỌC được văn bản thường (không đổi quyền đọc) nhưng không có nút và không gọi được.
        let d = good(detail(st(&svc), AuthUser(admin()), Path(id)).await).await;
        assert_eq!((d["perm"]["review"].as_bool(), d["perm"]["return_back"].as_bool()), (Some(false), Some(false)));
        assert_eq!(code_of(review(st(&svc), AuthUser(admin()), hdr(), Path(id), Json(json!({}))).await).await, 403);
        assert_eq!(code_of(give_back(st(&svc), AuthUser(admin()), hdr(), Path(id), Json(json!({ "reason": "x" }))).await).await, 403);
        let d = good(detail(st(&svc), me(TP), Path(id)).await).await;
        assert_eq!((d["status"].as_str(), d["perm"]["review"].as_bool()), (Some("reviewing"), Some(true)));
        good(review(st(&svc), me(TP), hdr(), Path(id), Json(json!({}))).await).await;
    }

    /// WAVE 8.7 (DOC-2): `reply_to` / `reply_outgoing` không lộ số, ký hiệu, cơ quan, trích yếu của văn bản người xem không được xem.
    #[tokio::test]
    async fn van_ban_tra_loi_khong_lo_van_ban_khong_duoc_xem() {
        use crate::docs::incoming::t as den;
        let svc = setup().await;
        let b = json!({ "received_date": today_str(), "issuer": "Cơ quan kín", "summary": "Nội dung kín", "symbol": "9/CV-KIN", "secrecy": "secret", "viewer_ids": [CV] });
        let mat = good(den::create(st(&svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap();
        let id = tao(&svc, json!({ "reply_to_incoming_id": mat })).await;
        // Người soạn được chỉ định xem văn bản mật: thấy số, ký hiệu; trích yếu mật vẫn không lặp lại ở đây.
        let d = good(detail(st(&svc), me(CV), Path(id)).await).await;
        assert_eq!((d["reply_to"]["can_view"].as_bool(), d["reply_to"]["symbol"].as_str(), d["reply_to"]["summary"].is_null()), (Some(true), Some("9/CV-KIN"), true));
        // Trưởng phòng xem được dự thảo của phòng nhưng KHÔNG được xem văn bản mật → chỉ còn id + can_view.
        let d = good(detail(st(&svc), me(TP), Path(id)).await).await;
        assert_eq!(d["reply_to"], json!({ "id": mat, "can_view": false }));
        // Chiều ngược: văn bản đến thường, văn bản đi trả lời là dự thảo MẬT mà văn thư chưa được xem.
        let b = json!({ "received_date": today_str(), "issuer": "UBND phường", "summary": "Hỏi ý kiến" });
        let thuong = good(den::create(st(&svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap();
        let kin = tao(&svc, json!({ "secrecy": "confidential", "summary": "Trả lời kín" })).await;
        svc.one("UPDATE doc_incoming SET reply_outgoing_id = ? WHERE id = ? RETURNING id", &p![kin, thuong]).await.unwrap();
        assert_eq!(good(den::detail(st(&svc), me(VT), Path(thuong)).await).await["reply_outgoing"], json!({ "id": kin, "can_view": false }));
        // Giám đốc là người ký dự thảo đó → thấy đủ.
        assert_eq!(good(den::detail(st(&svc), me(GD), Path(thuong)).await).await["reply_outgoing"]["summary"], "Trả lời kín");
    }

    /// WAVE 8.7 (khóa trình ký): dự thảo đang là nguồn của hồ sơ ký điện tử chờ ký thì không xóa được.
    #[tokio::test]
    async fn dang_trinh_ky_khong_xoa_duoc() {
        let svc = setup().await;
        let id = tao(&svc, json!({})).await;
        let other = tao(&svc, json!({})).await;
        // Hồ sơ ký điện tử chờ ký (bảng `esign_docs` của phân hệ Ký điện tử, migration 0027).
        for (n, (ty, src)) in [("doc_outgoing", id), ("request", other), ("doc_incoming", other)].into_iter().enumerate() {
            svc.one(
                "INSERT INTO esign_docs (code, title, original_file_id, current_file_id, verify_token, source_type, source_id) VALUES (?, 'Hồ sơ ký', 1, 1, ?, ?, ?) RETURNING id",
                &p![format!("KY-{n}"), format!("tok-{n}"), ty, src],
            )
            .await
            .unwrap();
        }
        let (code, v) = body(remove(st(&svc), me(CV), hdr(), Path(id)).await).await;
        assert_eq!((code, v["error"].as_str()), (400, Some(SIGNING_LOCKED)));
        good(detail(st(&svc), me(CV), Path(id)).await).await;
        // Người không phải người soạn vẫn nhận 403 như cũ (không lộ trạng thái trình ký).
        assert_eq!(code_of(remove(st(&svc), me(LA), hdr(), Path(id)).await).await, 403);
        // Hồ sơ ký của loại nguồn khác / văn bản khác không khóa nhầm.
        good(remove(st(&svc), me(CV), hdr(), Path(other)).await).await;
        // Hồ sơ ký kết thúc (hoàn thành / từ chối / vô hiệu) → hết khóa.
        svc.one("UPDATE esign_docs SET status = 'voided' WHERE source_id = ? AND source_type = 'doc_outgoing' RETURNING id", &p![id]).await.unwrap();
        good(remove(st(&svc), me(CV), hdr(), Path(id)).await).await;
    }

    #[tokio::test]
    async fn du_thao_mat_va_day_so_rieng() {
        let svc = setup().await;
        let id = tao(&svc, json!({ "secrecy": "confidential" })).await;
        // Văn thư chưa thấy dự thảo mật; admin không liên quan cũng không.
        assert_eq!(code_of(detail(st(&svc), me(VT), Path(id)).await).await, 403);
        assert_eq!(code_of(detail(st(&svc), AuthUser(admin()), Path(id)).await).await, 403);
        ky(&svc, id).await;
        attach(&svc, "doc_outgoing_signed", id).await;
        good(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await;
        let d = good(detail(st(&svc), me(VT), Path(id)).await).await;
        assert_eq!(d["series"], "MAT");
        // Dãy thường không được trùng ký hiệu với văn bản mật đã cấp
        let id2 = tao(&svc, json!({})).await;
        ky(&svc, id2).await;
        assert_eq!(good(number(st(&svc), me(VT), hdr(), Path(id2), Json(json!({}))).await).await["number"], 2);
    }
}

mod giu_so {
    use super::*;
    use crate::docs::numbers::t::*;

    fn req(extra: Value) -> Value {
        let mut b = json!({ "kind": "out", "type_code": "QD", "dept_id": 1, "summary": "Giữ số khen thưởng" });
        for (k, v) in extra.as_object().unwrap() {
            b[k] = v.clone();
        }
        b
    }

    #[tokio::test]
    async fn giu_so_duyet_dung_va_tra_lai() {
        let svc = setup().await;
        let v = good(create(st(&svc), me(CV), hdr(), Json(req(json!({})))).await).await;
        let id = v["id"].as_i64().unwrap();
        assert_eq!(code_of(approve(st(&svc), me(CV), hdr(), Path(id), Json(json!({}))).await).await, 403);
        let v = good(approve(st(&svc), me(VT), hdr(), Path(id), Json(json!({}))).await).await;
        assert_eq!((v["number"].as_i64(), v["symbol"].as_str()), (Some(1), Some("01/QĐ-BQLDA-HCTH")));
        assert_eq!(code_of(approve(st(&svc), me(VT), hdr(), Path(id), Json(json!({}))).await).await, 400);
        assert_eq!(code_of(detail(st(&svc), me(LA), Path(id)).await).await, 403);
        // Số đã giữ chặn dãy chung
        let s = good(suggest(st(&svc), me(VT), q(&[("kind", "out"), ("type_code", "QD"), ("dept_id", "1"), ("number", "1")])).await).await;
        assert_eq!((s["number"].as_i64(), s["check"]["ok"].as_bool()), (Some(2), Some(false)));
        // Dùng số đã giữ cho dự thảo → xóa dự thảo → số trở lại "đã cấp, chưa dùng"
        use crate::docs::outgoing::t as out;
        let d = json!({ "type_code": "QD", "summary": "QĐ", "dept_id": 1, "signer_id": GD, "sign_mode": "gd", "reservation_id": id });
        let doc = good(out::create(st(&svc), me(CV), hdr(), Json(d.clone())).await).await["id"].as_i64().unwrap();
        assert_eq!(good(detail(st(&svc), me(CV), Path(id)).await).await["status"], "used");
        assert_eq!(code_of(out::create(st(&svc), me(CV), hdr(), Json(d)).await).await, 400);
        good(out::remove(st(&svc), me(CV), hdr(), Path(doc)).await).await;
        assert_eq!(good(detail(st(&svc), me(CV), Path(id)).await).await["status"], "approved");
        // Số đã cấp: chỉ văn thư hủy
        assert_eq!(code_of(cancel(st(&svc), me(CV), hdr(), Path(id), Json(json!({}))).await).await, 403);
        good(cancel(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "đổi ý" }))).await).await;
        // Văn thư đổi được năm khi duyệt; năm ngoài khoảng bị từ chối
        let id3 = good(create(st(&svc), me(CV), hdr(), Json(req(json!({})))).await).await["id"].as_i64().unwrap();
        assert_eq!(code_of(approve(st(&svc), me(VT), hdr(), Path(id3), Json(json!({ "year": 1900 }))).await).await, 400);
        assert_eq!(good(approve(st(&svc), me(VT), hdr(), Path(id3), Json(json!({ "year": 2025, "number": 7 }))).await).await["year"], 2025);
    }

    /// WAVE 8.7 (DOC-5): phiếu giữ số của văn bản MẬT — quản trị (`*`) không xem/duyệt; danh sách che trích yếu.
    #[tokio::test]
    async fn phieu_giu_so_mat_khong_mo_cho_quan_tri() {
        let svc = setup().await;
        let v = good(create(st(&svc), me(CV), hdr(), Json(req(json!({ "secrecy": "confidential", "summary": "Trích yếu kín", "note": "Ghi chú kín" })))).await).await;
        let id = v["id"].as_i64().unwrap();
        let thuong = good(create(st(&svc), me(CV), hdr(), Json(req(json!({})))).await).await["id"].as_i64().unwrap();
        let ad = || AuthUser(admin());
        assert_eq!(code_of(detail(st(&svc), ad(), Path(id)).await).await, 403);
        assert_eq!(code_of(approve(st(&svc), ad(), hdr(), Path(id), Json(json!({}))).await).await, 403);
        assert_eq!(code_of(reject(st(&svc), ad(), hdr(), Path(id), Json(json!({ "reason": "x" }))).await).await, 403);
        assert_eq!(code_of(cancel(st(&svc), ad(), hdr(), Path(id), Json(json!({}))).await).await, 403);
        let rows = good(list(st(&svc), ad(), q(&[])).await).await;
        let row = rows.as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone();
        assert_eq!((row["summary"].as_str(), row["note"].is_null(), row["can_decide"].as_bool()), (Some("(Văn bản mật)"), true, Some(false)));
        assert!(!rows.to_string().contains("kín"), "{rows}");
        // Phiếu thường: quyền `*` vẫn như cũ (để HCTH quyết).
        assert_eq!(good(detail(st(&svc), ad(), Path(thuong)).await).await["summary"], "Giữ số khen thưởng");
        // Người yêu cầu và văn thư có ĐÚNG quyền cấp số vẫn làm việc bình thường.
        assert_eq!(good(detail(st(&svc), me(CV), Path(id)).await).await["summary"], "Trích yếu kín");
        let d = good(detail(st(&svc), me(VT), Path(id)).await).await;
        assert_eq!((d["summary"].as_str(), d["can_decide"].as_bool()), (Some("Trích yếu kín"), Some(true)));
        assert_eq!(good(approve(st(&svc), me(VT), hdr(), Path(id), Json(json!({}))).await).await["series"], "MAT");
        // Sổ đăng ký văn bản đi: dòng "số giữ trước" của phiếu mật cũng che với quản trị.
        use crate::docs::reports::t as so;
        let v = good(so::outgoing(st(&svc), ad(), q(&[])).await).await;
        assert!(!v.to_string().contains("Trích yếu kín"), "{v}");
        let v = good(so::outgoing(st(&svc), me(VT), q(&[])).await).await;
        assert!(v.to_string().contains("Trích yếu kín"), "{v}");
    }

    #[tokio::test]
    async fn so_noi_bo_va_tu_choi() {
        let svc = setup().await;
        let mut c = svc.pg.acquire().await.unwrap();
        let book = db::num(&mut c, "SELECT id FROM doc_internal_books WHERE code = 'TBNB'", &[]).await.unwrap();
        drop(c);
        let v = good(create(st(&svc), me(CV), hdr(), Json(req(json!({ "kind": "internal", "type_code": "TB", "book_id": book })))).await).await;
        let id = v["id"].as_i64().unwrap();
        let v = good(approve(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "number": 5 }))).await).await;
        assert_eq!(v["symbol"], "05/TB-BQLDA-HCTH-NB");
        let v = good(create(st(&svc), me(CV), hdr(), Json(req(json!({})))).await).await;
        let id2 = v["id"].as_i64().unwrap();
        assert_eq!(code_of(reject(st(&svc), me(VT), hdr(), Path(id2), Json(json!({}))).await).await, 400);
        good(reject(st(&svc), me(VT), hdr(), Path(id2), Json(json!({ "reason": "sai mẫu" }))).await).await;
        assert_eq!(good(counts(st(&svc), me(VT)).await).await["pending"], 0);
        assert_eq!(good(list(st(&svc), me(CV), q(&[])).await).await.as_array().unwrap().len(), 2);
    }
}

mod noi_bo {
    use super::*;
    use crate::docs::internal::t::*;

    async fn book(svc: &DocsService, code: &str) -> i64 {
        let mut c = svc.pg.acquire().await.unwrap();
        db::num(&mut c, "SELECT id FROM doc_internal_books WHERE code = ?", &p![code]).await.unwrap()
    }

    #[tokio::test]
    async fn ban_hanh_doc_xac_nhan_sua_sau() {
        let svc = setup().await;
        let b = json!({ "book_id": book(&svc, "TBNB").await, "type_code": "TB", "dept_id": 1, "summary": "Lịch trực", "content": "Nội dung tổng hợp", "recipient_dept_ids": [2], "submit": true });
        let v = good(create(st(&svc), ev(), me(CV), hdr(), Json(b.clone())).await).await;
        assert_eq!((v["status"].as_str(), v["error"].is_null()), (Some("pending"), true));
        let id = v["id"].as_i64().unwrap();
        // Người ngoài chưa được xem khi chưa ban hành; người soạn không tự cấp số được
        assert_eq!(code_of(detail(st(&svc), me(LA), Path(id)).await).await, 403);
        assert_eq!(code_of(issue(st(&svc), ev(), me(CV), hdr(), Path(id), Json(json!({}))).await).await, 403);
        let r = good(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await;
        assert_eq!(r["symbol"], "01/TB-BQLDA-HCTH-NB");
        assert_eq!(code_of(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await, 400);
        assert_eq!(good(list(st(&svc), me(LA), q(&[("scope", "unread")])).await).await.as_array().unwrap().len(), 1);
        let d = good(detail(st(&svc), me(LA), Path(id)).await).await;
        assert_eq!(d["perm"]["confirm"], true);
        assert!(d.get("rec_total").is_none(), "người nhận phòng khác không được theo dõi tình hình đọc");
        good(confirm(st(&svc), me(LA), hdr(), Path(id)).await).await;
        let r = good(reads(st(&svc), me(CV), Path(id)).await).await;
        assert_eq!((r["total"].as_i64(), r["confirmed"].as_i64()), (Some(1), Some(1)));
        assert_eq!(good(remind(st(&svc), me(CV), hdr(), Path(id), Json(json!({}))).await).await["count"], 0);
        // Sửa sau ban hành buộc có lý do; yêu cầu xác nhận lại
        assert_eq!(code_of(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "summary": "Mới" }))).await).await, 400);
        assert_eq!(good(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "summary": "Mới", "reason": "đính chính", "reconfirm": true }))).await).await["version"], 2);
        assert_eq!(good(reads(st(&svc), me(VT), Path(id)).await).await["confirmed"], 0);
        // Lịch sử sửa đổi ghi tên phòng nhận, không để trống
        good(amend(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "thêm phòng nhận", "recipient_dept_ids": [1, 2] }))).await).await;
        let ch = good(versions(st(&svc), me(VT), Path(id)).await).await[0]["changes"][0].clone();
        assert_eq!(ch["field"], "recipients");
        assert!(ch["after"].as_str().is_some_and(|x| x.contains("; ")), "{ch}");
        assert_eq!(good(register(st(&svc), me(VT), q(&[])).await).await["rows"][0]["symbol"], "01/TB-BQLDA-HCTH-NB");
        assert_eq!(code_of(register(st(&svc), me(CV), q(&[])).await).await, 403);
        assert_eq!(code_of(remove(st(&svc), me(CV), hdr(), Path(id)).await).await, 403);
    }

    #[tokio::test]
    async fn so_va_kiem_so() {
        let svc = setup().await;
        // Loại đã có sổ riêng không được vào sổ "khác"
        let b = json!({ "book_id": book(&svc, "KHAC").await, "type_code": "TB", "dept_id": 1, "summary": "x" });
        assert_eq!(code_of(create(st(&svc), ev(), me(CV), hdr(), Json(b)).await).await, 400);
        assert_eq!(code_of(book_create(st(&svc), me(CV), hdr(), Json(json!({ "code": "AB", "name": "Sổ" }))).await).await, 403);
        let id = good(book_create(st(&svc), me(VT), hdr(), Json(json!({ "code": "ab", "name": "Sổ thử" }))).await).await["id"].as_i64().unwrap();
        assert_eq!(code_of(book_create(st(&svc), me(VT), hdr(), Json(json!({ "code": "AB", "name": "Trùng" }))).await).await, 400);
        good(book_delete(st(&svc), me(VT), hdr(), Path(id)).await).await;
        assert!(good(books(st(&svc), me(CV)).await).await.as_array().unwrap().iter().all(|x| x["id"] != id));
        // Trả lại
        let b = json!({ "book_id": book(&svc, "TBNB").await, "type_code": "TB", "dept_id": 1, "summary": "x", "submit": true });
        let id = good(create(st(&svc), ev(), me(CV), hdr(), Json(b)).await).await["id"].as_i64().unwrap();
        // Chưa có nội dung/tệp → không ban hành
        assert_eq!(code_of(issue(st(&svc), ev(), me(VT), hdr(), Path(id), Json(json!({}))).await).await, 400);
        good(give_back(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "reason": "thiếu nội dung" }))).await).await;
    }
}

mod luu_tru {
    use super::*;
    use crate::docs::archive::t::*;
    use crate::docs::incoming::t as den;

    #[tokio::test]
    async fn lap_ho_so_muc_luc_dong_nop_luu_muon_tra() {
        let clerk = || {
            let mut u = user(VT);
            u.perms.push(PERM_ARCHIVE.into());
            AuthUser(u)
        };
        let svc = setup().await;
        let vb = |extra: &str| json!({ "received_date": today_str(), "issuer": "UBND phường", "summary": extra, "pages": 3 });
        let thuong = good(den::create(st(&svc), ev(), me(VT), hdr(), Json(vb("Thường"))).await).await["id"].as_i64().unwrap();
        let mut b = vb("Nội dung kín");
        b["secrecy"] = json!("secret");
        let mat = good(den::create(st(&svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap();
        // Chuyên viên phòng A lập hồ sơ cho đơn vị mình, không được lập cho phòng khác
        assert_eq!(code_of(create(st(&svc), me(CV), hdr(), Json(json!({ "title": "x", "dept_id": 2, "retention_years": 5 }))).await).await, 403);
        assert_eq!(code_of(create(st(&svc), me(CV), hdr(), Json(json!({ "title": "x" }))).await).await, 400);
        let r = good(create(st(&svc), me(CV), hdr(), Json(json!({ "title": "Hồ sơ thử", "retention_years": 5 }))).await).await;
        let id = r["id"].as_i64().unwrap();
        assert_eq!(r["code"], "HCTH.01");
        assert_eq!(code_of(detail(st(&svc), me(LA), Path(id)).await).await, 403);
        assert_eq!(code_of(close(st(&svc), me(CV), hdr(), Path(id)).await).await, 400);
        // Không đưa được văn bản mình không xem được
        assert_eq!(code_of(item_add(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "doc_kind": "in", "doc_id": mat }))).await).await, 400);
        good(item_add(st(&svc), clerk(), hdr(), Path(id), Json(json!({ "doc_kind": "in", "doc_id": thuong }))).await).await;
        good(item_add(st(&svc), clerk(), hdr(), Path(id), Json(json!({ "doc_kind": "in", "doc_id": mat, "pages": 2 }))).await).await;
        assert_eq!(code_of(item_add(st(&svc), clerk(), hdr(), Path(id), Json(json!({ "doc_kind": "in", "doc_id": thuong }))).await).await, 400);
        assert_eq!(code_of(item_add(st(&svc), me(VT), hdr(), Path(id), Json(json!({ "doc_kind": "in", "doc_id": thuong }))).await).await, 403);
        // Xem được hồ sơ KHÔNG mở được văn bản mật bên trong
        let d = good(detail(st(&svc), me(CV), Path(id)).await).await;
        assert_eq!((d["items"][1]["summary"].as_str(), d["items"][1]["link"].is_null()), (Some("(Văn bản mật)"), true));
        // WAVE 8.7 (DOC-1): văn bản THƯỜNG mà người xem hồ sơ không được xem cũng không lộ trích yếu; văn bản mật che cả tác giả.
        assert_eq!((d["items"][0]["summary"].as_str(), d["items"][0]["can_view"].as_bool(), d["items"][0]["author"].as_str()), (Some(NO_VIEW), Some(false), Some("UBND phường")));
        assert_eq!((d["items"][1]["author"].as_str(), d["items"][1]["symbol"].as_str(), d["items"][1]["can_view"].as_bool()), (Some(""), Some(""), Some(false)));
        assert!(!d["items"].to_string().contains("Nội dung kín") && !d["items"].to_string().contains("Thường"), "{}", d["items"]);
        let d = good(detail(st(&svc), me(VT), Path(id)).await).await;
        assert_eq!(d["items"][1]["sheets"], "4-5");
        let second = d["items"][1]["id"].as_i64().unwrap();
        good(item_move(st(&svc), clerk(), hdr(), Path((id, second)), Json(json!({ "dir": "up" }))).await).await;
        assert_eq!(good(detail(st(&svc), me(VT), Path(id)).await).await["items"][0]["id"], second);
        assert_eq!(code_of(remove(st(&svc), me(CV), hdr(), Path(id)).await).await, 400);
        good(close(st(&svc), me(CV), hdr(), Path(id)).await).await;
        // Đã đóng: người lập không sửa được, chỉ lưu trữ nhận nộp lưu
        assert_eq!(code_of(update_doc(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "title": "y" }))).await).await, 403);
        assert_eq!(code_of(submit(st(&svc), me(CV), hdr(), Path(id), Json(json!({ "storage": "A" }))).await).await, 403);
        assert_eq!(code_of(submit(st(&svc), clerk(), hdr(), Path(id), Json(json!({}))).await).await, 400);
        good(submit(st(&svc), clerk(), hdr(), Path(id), Json(json!({ "storage": "A", "box": "3" }))).await).await;
        assert_eq!(code_of(reopen(st(&svc), clerk(), hdr(), Path(id), Json(json!({ "note": "x" }))).await).await, 400);
        // Mượn – trả
        let loan = json!({ "borrower_id": LA, "due_date": today_str() });
        let lid = good(lend(st(&svc), clerk(), hdr(), Path(id), Json(loan.clone())).await).await["id"].as_i64().unwrap();
        assert_eq!(code_of(lend(st(&svc), clerk(), hdr(), Path(id), Json(loan)).await).await, 400);
        good(detail(st(&svc), me(LA), Path(id)).await).await;
        assert_eq!(good(loans(st(&svc), me(LA), q(&[])).await).await.as_array().unwrap().len(), 1);
        assert_eq!(good(tree(st(&svc), clerk()).await).await["loans"], 1);
        good(give_back(st(&svc), clerk(), hdr(), Path((id, lid)), Json(json!({}))).await).await;
        assert_eq!(code_of(give_back(st(&svc), clerk(), hdr(), Path((id, lid)), Json(json!({}))).await).await, 400);
    }
}

mod mo_rong {
    use super::*;
    use crate::docs::ext::t::*;
    use crate::docs::incoming::t as den;

    async fn vb(svc: &DocsService, summary: &str, secrecy: &str) -> i64 {
        let b = json!({ "received_date": today_str(), "issuer": "UBND phường", "summary": summary, "secrecy": secrecy, "symbol": "1/QĐ-UBND" });
        good(den::create(st(svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap()
    }
    fn k(id: i64) -> Path<(String, i64)> {
        Path(("in".to_string(), id))
    }

    #[tokio::test]
    async fn lien_ket_thay_the_va_hieu_luc() {
        let svc = setup().await;
        let (cu, moi) = (vb(&svc, "Văn bản cũ", "normal").await, vb(&svc, "Văn bản mới", "normal").await);
        let b = json!({ "to_kind": "in", "to_id": cu, "rel_type": "replace", "effective_date": "2020-01-01" });
        assert_eq!(code_of(link_add(st(&svc), me(CV), hdr(), k(moi), Json(b.clone())).await).await, 403);
        let r = good(link_add(st(&svc), me(VT), hdr(), k(moi), Json(b.clone())).await).await;
        assert_eq!(r["expiry_applied"], "2020-01-01");
        assert_eq!(code_of(link_add(st(&svc), me(VT), hdr(), k(moi), Json(b)).await).await, 409);
        let back = json!({ "to_kind": "in", "to_id": moi, "rel_type": "amend" });
        assert_eq!(code_of(link_add(st(&svc), me(VT), hdr(), k(cu), Json(back)).await).await, 400);
        let v = good(links(st(&svc), me(VT), k(cu)).await).await;
        assert_eq!((v["validity"].as_str(), v["relations"][0]["label"].as_str()), (Some("expired"), Some("Bị thay thế bởi")));
        let rows = good(den::list(st(&svc), me(VT), q(&[("validity", "expired")])).await).await;
        assert_eq!(rows.as_array().unwrap().len(), 1);
        // Gỡ liên kết → khôi phục hiệu lực
        good(link_remove(st(&svc), me(VT), hdr(), Path(("in".into(), moi, r["id"].as_i64().unwrap()))).await).await;
        assert_eq!(good(links(st(&svc), me(VT), k(cu)).await).await["validity"], "active");
        assert_eq!(code_of(validity_set(st(&svc), me(VT), hdr(), k(cu), Json(json!({ "effective_date": "2026-02-01", "expiry_date": "2026-01-01" }))).await).await, 400);
    }

    #[tokio::test]
    async fn nhan_truong_tuy_chinh_va_khong_lo_van_ban_mat() {
        let svc = setup().await;
        let id = vb(&svc, "Thường", "normal").await;
        let mat = vb(&svc, "Nội dung kín", "secret").await;
        // Văn bản mật: người không liên quan không đọc liên kết, không dò được trích yếu
        assert_eq!(code_of(links(st(&svc), me(GD), k(mat)).await).await, 403);
        let o = good(link_options(st(&svc), me(VT), q(&[("q", "kín")])).await).await;
        assert!(o.as_array().unwrap().is_empty(), "{o}");
        assert_eq!(code_of(tag_create(st(&svc), me(CV), hdr(), Json(json!({ "name": "x" }))).await).await, 403);
        let tag = good(tag_create(st(&svc), me(VT), hdr(), Json(json!({ "name": "Nhãn thử" }))).await).await["id"].as_i64().unwrap();
        let v = good(tags_of_set(st(&svc), me(VT), hdr(), k(id), Json(json!({ "tag_ids": [tag, 9999] }))).await).await;
        assert_eq!(v["tags"].as_array().unwrap().len(), 1);
        assert_eq!(good(den::list(st(&svc), me(VT), q(&[("tag", &tag.to_string())])).await).await.as_array().unwrap().len(), 1);
        let f = json!({ "kind": "in", "label": "Số tiền", "field_type": "number", "required": true });
        assert_eq!(good(field_create(st(&svc), me(VT), hdr(), Json(f)).await).await["code"], "so_tien");
        assert_eq!(code_of(custom_set(st(&svc), me(VT), hdr(), k(id), Json(json!({ "custom": {} }))).await).await, 400);
        assert_eq!(code_of(custom_set(st(&svc), me(VT), hdr(), k(id), Json(json!({ "custom": { "so_tien": "abc" } }))).await).await, 400);
        let v = good(custom_set(st(&svc), me(VT), hdr(), k(id), Json(json!({ "custom": { "so_tien": "12,5", "la": "bỏ" } }))).await).await;
        assert_eq!(v["custom"], json!({ "so_tien": 12.5 }));
        assert_eq!(good(fields(st(&svc), me(CV), q(&[("kind", "in")])).await).await.as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn vao_so_kem_nhan_truong_tuy_chinh_va_dau_mat() {
        let svc = setup().await;
        let tag = good(tag_create(st(&svc), me(VT), hdr(), Json(json!({ "name": "Đầu tư" }))).await).await["id"].as_i64().unwrap();
        good(field_create(st(&svc), me(VT), hdr(), Json(json!({ "kind": "in", "label": "Mã hồ sơ", "field_type": "text", "required": true }))).await).await;
        let base = json!({ "received_date": "2026-03-10", "issuer": "Sở X", "summary": "Kèm trường" });
        // Thiếu trường bắt buộc → không vào sổ
        assert_eq!(code_of(den::create(st(&svc), ev(), me(VT), hdr(), Json(base.clone())).await).await, 400);
        let mut b = base.clone();
        b["custom"] = json!({ "ma_ho_so": "HS-77" });
        b["tag_ids"] = json!([tag]);
        b["secrecy"] = json!("confidential");
        b["secret_marks"] = json!(["named", "bậy"]);
        let id = good(den::create(st(&svc), ev(), me(VT), hdr(), Json(b)).await).await["id"].as_i64().unwrap();
        let d = good(den::detail(st(&svc), me(VT), Path(id)).await).await;
        assert_eq!(d["custom"]["ma_ho_so"], "HS-77");
        assert_eq!(d["secret_until"], "2036-03-10");
        assert_eq!(d["secret_marks"], json!(["named"]));
        let count = |v: Value| v.as_array().unwrap().len();
        assert_eq!(count(good(den::list(st(&svc), me(VT), q(&[("cf_ma_ho_so", "hs-7")])).await).await), 1);
        assert_eq!(count(good(den::list(st(&svc), me(VT), q(&[("cf_ma_ho_so", "khác")])).await).await), 0);
        assert_eq!(count(good(den::list(st(&svc), me(VT), q(&[("tag", &tag.to_string())])).await).await), 1);
        // Người không liên quan: lọc theo giá trị không làm lộ văn bản mật
        assert_eq!(count(good(den::list(st(&svc), me(LA), q(&[("cf_ma_ho_so", "HS-77")])).await).await), 0);
    }

    #[tokio::test]
    async fn tep_van_ban_mat_tach_sang_thuc_the_rieng() {
        let svc = setup().await;
        let mat = vb(&svc, "Kín", "secret").await;
        attach(&svc, "doc_incoming", mat).await;
        good(den::detail(st(&svc), me(VT), Path(mat)).await).await;
        assert_eq!(svc.num("SELECT COUNT(*) FROM files WHERE entity = 'doc_incoming_mat' AND entity_id = ?", &p![mat]).await.unwrap(), 1);
        assert_eq!(svc.count_files("doc_incoming", mat).await, 1);
    }
}

/// Dựng router thật: route trùng/xung đột sẽ panic ngay tại đây thay vì lúc gateway khởi động.
#[test]
fn router_khong_xung_dot() {
    let _ = routes();
}

mod bao_cao {
    use super::*;
    use crate::docs::incoming::t as den;
    use crate::docs::numbers::t as so;
    use crate::docs::reports::t::*;

    #[tokio::test]
    async fn so_dang_ky_che_trich_yeu_mat_va_thong_ke() {
        let svc = setup().await;
        let b = json!({ "received_date": today_str(), "issuer": "UBND phường", "summary": "Nội dung kín", "secrecy": "secret", "due_date": "2020-01-01" });
        good(den::create(st(&svc), ev(), me(VT), hdr(), Json(b)).await).await;
        assert_eq!(code_of(incoming(st(&svc), me(CV), q(&[])).await).await, 403);
        let v = good(incoming(st(&svc), me(GD), q(&[])).await).await;
        assert_eq!(v["rows"][0]["type_summary"], "(Văn bản mật)");
        let s = good(stats(st(&svc), me(GD), q(&[])).await).await;
        assert_eq!((s["incoming"]["total"].as_i64(), s["overdue_list"][0]["summary"].as_str()), (Some(1), Some("(Văn bản mật)")));
        assert!(good(tracking(st(&svc), me(VT), q(&[])).await).await["rows"].as_array().unwrap().is_empty());
        // Số giữ trước chưa dùng vẫn nằm trong sổ văn bản đi
        let r = json!({ "kind": "out", "type_code": "QD", "dept_id": 1, "summary": "Giữ số", "immediate": true });
        good(so::create(st(&svc), me(VT), hdr(), Json(r)).await).await;
        let v = good(outgoing(st(&svc), me(VT), q(&[])).await).await;
        assert_eq!(v["rows"][0]["symbol"], "01/QĐ-BQLDA-HCTH");
        // CSV: đúng kiểu tệp, không có trích yếu mật
        for r in [incoming(st(&svc), me(GD), q(&[("format", "csv")])).await, den::list(st(&svc), me(VT), q(&[("format", "csv")])).await] {
            let resp = r.ok().unwrap();
            assert!(resp.headers()["content-type"].to_str().unwrap().starts_with("text/csv"));
            let text = String::from_utf8(axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap().to_vec()).unwrap();
            assert!(text.contains("UBND phường") && !text.contains("Nội dung kín"), "{text}");
        }
        // Cấu hình chỉ quản trị
        assert_eq!(code_of(settings_put(st(&svc), me(VT), hdr(), Json(json!({ "orgCode": "ABC" }))).await).await, 403);
        let v = good(settings_put(st(&svc), AuthUser(admin()), hdr(), Json(json!({ "orgCode": "abc", "dueDays": 5 }))).await).await;
        assert_eq!((v["orgCode"].as_str(), v["dueDays"].as_i64()), (Some("ABC"), Some(5)));
        assert_eq!(good(settings_get(st(&svc), me(CV)).await).await["orgCode"], "ABC");
    }
}

/// Tên cơ quan và mã phòng trên chữ sinh ra: chưa đặt thì y như cũ, đặt rồi thì theo cấu hình.
#[tokio::test]
async fn ten_co_quan_theo_cau_hinh() {
    let svc = setup().await;
    let dat = |k: &'static str, v: &'static str| {
        let svc = svc.clone();
        async move { svc.one("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?) RETURNING key", &p![k, v]).await.unwrap() }
    };
    let o = super::print::org(&svc).await;
    assert_eq!(o["co_quan_chu_quan"], "ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI");
    assert_eq!(o["co_quan"], "BAN QUẢN LÝ DỰ ÁN ĐẦU TƯ XÂY DỰNG PHƯỜNG BÌNH QUỚI");
    assert_eq!(super::send::org_names(&svc).await, ("Ban Quản lý dự án đầu tư xây dựng phường Bình Quới".into(), "Ban QLDA Bình Quới".into()));
    assert_eq!(svc.ma_phong_tl().await, "HCTH");
    assert_eq!(super::meta::sign_label("tl", "HCTH"), "TL. Giám đốc – Trưởng phòng HCTH ký thừa lệnh");

    dat("org.parent", "\"Sở Thử\"").await;
    dat("org.name", "\"Ban Thử Nghiệm\"").await;
    dat("docs.tl_dept_code", "\"KT\"").await;
    let o = super::print::org(&svc).await;
    assert_eq!((o["co_quan_chu_quan"].as_str(), o["co_quan"].as_str()), (Some("SỞ THỬ"), Some("BAN THỬ NGHIỆM")));
    assert_eq!(super::send::org_names(&svc).await, ("Ban Thử Nghiệm".into(), "Ban Thử Nghiệm".into()));
    let ma = svc.ma_phong_tl().await;
    assert_eq!(super::meta::sign_label("tl", &ma), "TL. Giám đốc – Trưởng phòng KT ký thừa lệnh");
    assert_eq!(super::meta::sign_label("gd", &ma), "Giám đốc ký");
}
