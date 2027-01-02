//! automation — module LIÊN KẾT TỰ ĐỘNG (luật "Khi <sự kiện> và <điều kiện> thì <hành động>"), port từ
//! `server/modules/automation/{index,routes,engine,catalog}.js`. DIALECT SQLITE, dùng CHUNG `app.db` với Node
//! (schema `0020_automation.sql` khớp migration Node).
//!
//! KIỂM QUYỀN 2 LỚP (sao y Node, KHÔNG nới):
//!  (a) per-request — MỌI route yêu cầu `automation.manage` (admin `*` có sẵn);
//!  (b) per-object/không vượt quyền — luật chạy dưới danh nghĩa NGƯỜI LƯU LUẬT (`run_as`): kiểm lại còn hoạt động,
//!      còn `automation.manage`, xem được đối tượng của sự kiện (qua sổ entity — admin KHÔNG tự vượt); khi lưu luật
//!      kiểm quyền người lưu trên từng hành động (giao việc → `tasks.create`; tạo bản ghi → quyền Biên tập bảng;
//!      gửi kênh → là thành viên kênh). Khóa ký webhook không bao giờ lộ ra danh sách/chi tiết (chỉ `/rules/{id}/secret`,
//!      có ghi nhật ký). Payload/đối tượng bị lọc khóa nhạy cảm (mật khẩu, token, lương, CCCD, ngân hàng…); sự kiện công
//!      dân/GPMB KHÔNG đọc lại đối tượng (PII).
//!
//! PHẠM VI: quản lý luật (CRUD, bật/tắt, nhân bản, khóa ký), nhật ký thực thi, mẫu luật, dữ liệu mẫu, chạy thử
//! (đánh giá điều kiện + xem trước hành động), chạy thật/chạy lại với hành động `notify`.
//! Chạy thật/chạy lại tại Rust: `notify`, `create_task`, `create_workflow_job`, `create_request`,
//! `create_record`, `chat`, `webhook` (http).
//! Bộ nghe sự kiện vẫn ở Node (Rust phát sang qua `events.rs`) — KHÔNG nghe ở Rust để tránh chạy đôi.
//! Webhook: http/https (rustls, luôn kiểm chứng thư); máy chủ đích giới hạn theo `webhook_host`.
//! Hành động `workflow` ĐÃ chạy được: `workflow::act_on_job_for_automation` mở giao dịch riêng rồi gọi thẳng
//! `engine::forward` / `back` / `complete` / `fail`; mỗi hàm tự kiểm `can_handle` của nó.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod schedule;
mod watch;
mod hooks;
mod templates_more;
pub(crate) mod webhook_host;

use crate::auth::{csrf_ok, err, AuthUser};
use crate::tables_svc::{all, count, ids_p, insert_id, one, parse_json, placeholders, run, unaccent, vi, vs, P, R};
use axum::extract::{Extension, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::entity::EntityRegistry;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};

pub const PERM: &str = "automation.manage";
pub const MAX_DEPTH: i64 = 3;
const MAX_PAYLOAD: usize = 8000;
const RECIPIENT_KINDS: [&str; 7] = ["user", "dept", "role", "var", "var_head", "var_leader", "var_dept"];
const PRIORITIES: [&str; 4] = ["low", "normal", "high", "urgent"];
const WF_OPS: [&str; 4] = ["advance", "rollback", "fail", "complete"];

// ══════════════════════════════════════════════════════════════════════════════════════════════
// DANH MỤC
// ══════════════════════════════════════════════════════════════════════════════════════════════
type Ev = (&'static str, &'static str, &'static str, &'static [&'static str]);
pub(crate) const EVENTS: &[Ev] = &[
    ("task.created", "Công việc được giao", "Công việc", &["id", "title", "actor_id", "assignee_id", "assigner_id", "priority", "due_date", "project_id", "department_id"]),
    ("task.status", "Công việc đổi trạng thái", "Công việc", &["id", "title", "from", "to", "actor_id", "task.assignee_id", "task.priority", "task.department_id"]),
    ("task.done", "Công việc hoàn thành", "Công việc", &["id", "title", "actor_id", "assignee_id", "department_id"]),
    ("request.created", "Đề xuất được gửi", "Đề xuất", &["id", "title", "code", "type_id", "type_name", "actor_id", "requester_id", "department_id"]),
    ("request.approved", "Đề xuất được duyệt", "Đề xuất", &["id", "title", "code", "type_id", "type_name", "actor_id", "requester_id", "department_id"]),
    ("request.rejected", "Đề xuất bị từ chối", "Đề xuất", &["id", "title", "code", "type_id", "type_name", "actor_id", "requester_id"]),
    ("request.returned", "Đề xuất bị trả lại để bổ sung", "Đề xuất", &["id", "title", "code", "type_id", "type_name", "actor_id", "requester_id"]),
    ("workflow.created", "Phiếu quy trình được tạo", "Quy trình", &["id", "title", "code", "template_id", "template_name", "actor_id"]),
    ("workflow.stage", "Phiếu quy trình chuyển bước", "Quy trình", &["id", "title", "code", "template_id", "template_name", "step_name", "actor_id", "assignee_id"]),
    ("workflow.done", "Phiếu quy trình hoàn thành", "Quy trình", &["id", "title", "code", "template_id", "template_name", "actor_id"]),
    ("workflow.failed", "Phiếu quy trình thất bại", "Quy trình", &["id", "title", "code", "template_id", "template_name", "reason", "actor_id"]),
    ("docs.incoming.created", "Văn bản đến được tiếp nhận", "Văn bản", &["id", "title", "number", "symbol", "issuer", "urgency", "actor_id"]),
    ("docs.outgoing.issued", "Văn bản đi được phát hành", "Văn bản", &["id", "title", "number", "symbol", "actor_id"]),
    ("esign.completed", "Hồ sơ ký số hoàn tất", "Ký số", &["id", "title", "code", "actor_id", "source_type", "source_id"]),
    ("timeoff.approved", "Đơn nghỉ phép được duyệt", "Nghỉ phép", &["id", "title", "user_id", "type_name", "from_date", "to_date", "days", "actor_id"]),
    ("meeting.created", "Cuộc họp được tạo", "Lịch họp", &["id", "title", "start_at", "end_at", "chair_id", "actor_id"]),
    ("citizen.petition.created", "Tiếp nhận đơn của công dân", "Tiếp công dân", &["id", "title", "code", "kind", "actor_id"]),
    ("gpmb.case.updated", "Hồ sơ bồi thường, giải phóng mặt bằng được cập nhật", "Bồi thường, GPMB", &["id", "title", "code", "status", "actor_id"]),
    ("tables.record.created", "Bản ghi bảng dữ liệu được tạo", "Bảng dữ liệu", &["id", "title", "table_id", "table_name", "source", "form_id", "actor_id"]),
    // Dò 02/01/2027: năm sự kiện dưới đây máy chủ VẪN PHÁT từ lâu (webhook nhận được), nhưng không
    // có trong danh sách này nên người dùng KHÔNG chọn được làm điều kiện cho luật tự động hóa.
    // Việc hay cần nhất: tiếp nhận nhân sự mới xong thì tự giao việc chuẩn bị chỗ làm, cấp tài khoản.
    ("recruit.hired", "Người trúng tuyển được tiếp nhận thành nhân sự", "Tuyển dụng", &["id", "user_id", "actor_id"]),
    ("training.completed", "Học viên hoàn thành khóa đào tạo", "Đào tạo", &["id", "title", "course_id", "user_id", "actor_id"]),
    ("request.updated", "Đề xuất được sửa", "Đề xuất", &["id", "actor_id"]),
    ("request.deleted", "Đề xuất bị xóa", "Đề xuất", &["id", "actor_id"]),
    ("workflow.updated", "Phiếu quy trình được sửa (đổi người xử lý, sửa thông tin)", "Quy trình", &["id", "title", "code", "template_id", "status", "step_id", "assignee_id", "change", "actor_id"]),
];
fn event_of(name: &str) -> Option<&'static Ev> {
    EVENTS.iter().chain(schedule::EVENTS).find(|e| e.0 == name)
}
fn event_label(name: &str) -> String {
    event_of(name).map_or(name.to_string(), |e| e.1.to_string())
}
/// Đối tượng đọc lại theo tiền tố sự kiện: (tiền tố, entity, nhãn, bảng, trường gợi ý). `table` rỗng = KHÔNG đọc (PII/chưa hỗ trợ).
struct Obj {
    prefix: &'static str,
    entity: &'static str,
    label: &'static str,
    table: &'static str,
    fields: &'static [&'static str],
}
const OBJECTS: &[Obj] = &[
    Obj { prefix: "task.", entity: "task", label: "Công việc", table: "tasks", fields: &["title", "status", "priority", "progress", "assignee_id", "assigner_id", "department_id", "project_id", "due_date", "start_date", "source_type", "source_id", "created_by"] },
    Obj { prefix: "request.", entity: "request", label: "Đề xuất", table: "req_requests", fields: &["code", "title", "type_id", "type_name", "status", "urgent", "requester_id", "department_id", "submitted_at", "decided_at", "data.<mã trường>"] },
    Obj { prefix: "workflow.", entity: "workflow_job", label: "Phiếu quy trình", table: "wf_jobs", fields: &["code", "title", "template_id", "status", "current_step_id", "assignee_id", "department_id", "created_by", "urgent", "fail_reason", "step_due_at", "data.<mã trường>"] },
    Obj { prefix: "docs.incoming.", entity: "doc_incoming", label: "Văn bản đến", table: "doc_incoming", fields: &["number", "symbol", "issuer", "type_code", "summary", "urgency", "status", "due_date", "leader_id", "main_user_id", "main_dept_id"] },
    Obj { prefix: "docs.outgoing.", entity: "doc_outgoing", label: "Văn bản đi", table: "doc_outgoing", fields: &["number", "symbol", "type_code", "summary", "urgency", "status", "dept_id", "drafter_id", "signer_id", "issued_date"] },
    Obj { prefix: "esign.", entity: "esign_doc", label: "Hồ sơ ký số", table: "esign_docs", fields: &["code", "title", "status", "source_type", "source_id", "due_date", "created_by", "completed_at"] },
    Obj { prefix: "timeoff.", entity: "timeoff_request", label: "Đơn nghỉ phép", table: "to_requests", fields: &["user_id", "department_id", "type_name", "from_date", "to_date", "days", "status", "handover_user_id", "decided_by"] },
    Obj { prefix: "meeting.", entity: "meeting", label: "Cuộc họp", table: "mt_meetings", fields: &["title", "kind", "start_at", "end_at", "room_id", "location", "chair_id", "secretary_id", "department_id", "status"] },
    Obj { prefix: "tables.record.", entity: "tables_record", label: "Bản ghi bảng dữ liệu", table: "tbl_records", fields: &["label", "table_id", "table_name", "seq", "source", "created_by", "values.<Tên cột>"] },
    // Tiếp công dân / GPMB: chứa thông tin người dân → KHÔNG đọc lại đối tượng, chỉ dùng dữ liệu sự kiện (mã hồ sơ…)
    Obj { prefix: "citizen.", entity: "citizen_petition", label: "Đơn của công dân", table: "", fields: &[] },
    Obj { prefix: "gpmb.", entity: "", label: "Hồ sơ GPMB", table: "", fields: &[] },
];
fn object_for(event: &str) -> Option<&'static Obj> {
    OBJECTS.iter().find(|o| event.starts_with(o.prefix))
}
const OPS: &[(&str, &str)] = &[
    ("eq", "bằng"), ("neq", "khác"), ("contains", "có chứa"), ("not_contains", "không chứa"), ("gt", "lớn hơn"), ("lt", "nhỏ hơn"),
    ("gte", "lớn hơn hoặc bằng"), ("lte", "nhỏ hơn hoặc bằng"), ("empty", "để trống"), ("not_empty", "có giá trị"),
];
pub(crate) const ACTIONS: &[(&str, &str)] = &[
    ("create_task", "Tạo công việc"),
    ("notify", "Gửi thông báo trong hệ thống"),
    ("workflow", "Chuyển bước, đánh dấu thất bại phiếu quy trình"),
    ("create_workflow_job", "Tạo phiếu quy trình"),
    ("create_request", "Tạo đề xuất"),
    ("create_record", "Tạo bản ghi bảng dữ liệu"),
    ("chat", "Gửi tin vào kênh Tin nhắn"),
    ("webhook", "Gọi webhook ngoài (ký HMAC-SHA256)"),
    ("goal_checkin", "Check-in kết quả then chốt của Mục tiêu"),
];
fn action_label(t: &str) -> String {
    ACTIONS.iter().find(|a| a.0 == t).map_or(t.to_string(), |a| a.1.to_string())
}
fn op_ok(op: &str) -> bool {
    OPS.iter().any(|o| o.0 == op)
}
/// Khóa có thể chứa dữ liệu nhạy cảm: không đưa vào payload, nhật ký, biến mẫu.
fn is_sensitive(k: &str) -> bool {
    const PARTS: [&str; 33] = [
        "password", "passwd", "mat_khau", "matkhau", "secret", "token", "totp", "hash", "salary", "luong", "thu_nhap", "thunhap", "cccd", "cmnd",
        "can_cuoc", "cancuoc", "identity", "id_card", "idcard", "passport", "ho_chieu", "hochieu", "bank", "tai_khoan", "taikhoan", "account_no",
        "accountno", "so_tk", "sotk", "signature_img", "signatureimg", "search_text", "so_tai_khoan",
    ];
    let l = k.to_lowercase();
    PARTS.iter().any(|p| l.contains(p))
}

// ── Lỗi / tiện ích ───────────────────────────────────────────────────────────────────────────
type Out = Result<Response, Response>;
fn e_bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
fn e_forb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn e_nf(m: &str) -> Response {
    err(StatusCode::NOT_FOUND, m)
}
fn bad<T>(m: &str) -> R<T> {
    Err(e_bad(m))
}
fn forb<T>(m: &str) -> R<T> {
    Err(e_forb(m))
}
fn nf<T>(m: &str) -> R<T> {
    Err(e_nf(m))
}
fn de(e: sqlx::Error) -> Response {
    tracing::error!("automation: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn js(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn csrf(h: &HeaderMap) -> R<()> {
    if csrf_ok(h) { Ok(()) } else { Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With")) }
}
fn need(u: &User) -> R<()> {
    if u.can(PERM) { Ok(()) } else { forb("bạn không có quyền dùng chức năng này") }
}
fn now() -> String {
    crate::meetings::now_str()
}
fn today() -> String {
    crate::meetings::today_str()
}
fn oi(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
fn to_int(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}
fn trunc(s: &str, n: usize) -> String {
    if s.chars().count() > n { format!("{}…", s.chars().take(n.saturating_sub(1)).collect::<String>()) } else { s.to_string() }
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
/// Chuỗi từ body (CRLF → LF, cắt độ dài) — như `str()` của routes.js.
fn bstr(v: Option<&Value>, max: usize) -> String {
    let s = match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(o) => o.to_string(),
    };
    cut(&s.replace("\r\n", "\n").replace('\r', "\n"), max)
}
fn is_prim(v: &Value) -> bool {
    matches!(v, Value::Null | Value::String(_) | Value::Number(_) | Value::Bool(_))
}
fn prim_trunc(v: &Value, n: usize) -> Value {
    match v {
        Value::String(s) => json!(trunc(s, n)),
        o => o.clone(),
    }
}
/// `String(v)` của JS cho giá trị đơn giản.
fn val_str(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 && f.abs() < 1e15 => (f as i64).to_string(),
            _ => n.to_string(),
        },
        Some(Value::Array(a)) => a.iter().map(|x| val_str(Some(x))).collect::<Vec<_>>().join(","),
        Some(Value::Object(_)) => "[object Object]".into(),
    }
}
fn rand_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    let _ = getrandom::fill(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn fmt_date(s: &str) -> String {
    let b: Vec<char> = s.chars().collect();
    let digits = |r: std::ops::Range<usize>| b.get(r.clone()).map_or(false, |x| x.len() == r.len() && x.iter().all(|c| c.is_ascii_digit()));
    if b.len() >= 10 && digits(0..4) && b[4] == '-' && digits(5..7) && b[7] == '-' && digits(8..10) {
        let mut out = format!("{}/{}/{}", b[8..10].iter().collect::<String>(), b[5..7].iter().collect::<String>(), b[0..4].iter().collect::<String>());
        if b.len() >= 16 && (b[10] == ' ' || b[10] == 'T') && digits(11..13) && b[13] == ':' && digits(14..16) {
            out.push_str(&format!(" {}:{}", b[11..13].iter().collect::<String>(), b[14..16].iter().collect::<String>()));
        }
        return out;
    }
    s.to_string()
}

async fn resp_msg(r: Response) -> String {
    let b = axum::body::to_bytes(r.into_body(), 1 << 16).await.unwrap_or_default();
    serde_json::from_slice::<Value>(&b).ok().and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from)).unwrap_or_else(|| "lỗi khi thực hiện hành động".into())
}
fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut k = [0u8; 64];
    if key.len() > 64 { k[..32].copy_from_slice(&Sha256::digest(key)); } else { k[..key.len()].copy_from_slice(key); }
    let inner = Sha256::new().chain_update(k.map(|b| b ^ 0x36)).chain_update(msg).finalize();
    let out = Sha256::new().chain_update(k.map(|b| b ^ 0x5c)).chain_update(inner).finalize();
    out.iter().map(|b| format!("{b:02x}")).collect()
}
fn parse_due(v: &str) -> Option<String> {
    let b = v.as_bytes();
    if b.len() >= 10 && looks_date(v) { return v.get(..10).map(String::from); }
    let mut it = v.split('/');
    let (d, m, y) = (it.next()?, it.next()?, it.next()?);
    let y = y.get(..4)?;
    let num = |s: &str, max: usize| if !s.is_empty() && s.len() <= max && s.bytes().all(|c| c.is_ascii_digit()) { s.parse::<u32>().ok() } else { None };
    Some(format!("{:04}-{:02}-{:02}", num(y, 4)?, num(m, 2)?, num(d, 2)?))
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// LÀM SẠCH PAYLOAD, ĐIỀU KIỆN, BIẾN MẪU (logic thuần)
// ══════════════════════════════════════════════════════════════════════════════════════════════
/// Làm sạch payload sự kiện: giữ giá trị đơn giản, làm phẳng một cấp đối tượng lồng, bỏ khóa nhạy cảm và đối tượng người dùng.
pub fn sanitize(raw: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(obj) = raw.as_object() else { return out };
    for (k, v) in obj {
        if is_sensitive(k) { continue; }
        if is_prim(v) { out.insert(k.clone(), prim_trunc(v, 1000)); continue; }
        if let Some(a) = v.as_array() {
            out.insert(k.clone(), Value::Array(a.iter().filter(|x| is_prim(x)).take(50).map(|x| prim_trunc(x, 200)).collect()));
            continue;
        }
        if let Some(o) = v.as_object() {
            if k == "user" || k == "actor" {
                if let Some(id) = o.get("id").filter(|x| !x.is_null()) { if !out.contains_key("actor_id") { out.insert("actor_id".into(), id.clone()); } }
                if let Some(n) = o.get("full_name").and_then(|x| x.as_str()).filter(|x| !x.is_empty()) { if !out.contains_key("actor_name") { out.insert("actor_name".into(), json!(trunc(n, 120))); } }
                continue;
            }
            for (k2, v2) in o {
                if is_sensitive(k2) || !is_prim(v2) { continue; }
                if ["data", "fields", "description", "minutes", "agenda", "search_text"].contains(&k2.as_str()) { continue; }
                out.insert(format!("{k}.{k2}"), prim_trunc(v2, 500));
            }
        }
    }
    // Payload kiểu cũ { task, from, to, user }: suy ra id, title từ đối tượng lồng đầu tiên
    for key in ["id", "title"] {
        if !out.contains_key(key) {
            let suffix = format!(".{key}");
            let found = out.keys().find(|x| x.ends_with(&suffix) && !x[..x.len() - suffix.len()].is_empty() && x[..x.len() - suffix.len()].chars().all(|c| c.is_ascii_lowercase() || c == '_')).cloned();
            if let Some(f) = found { let v = out[&f].clone(); out.insert(key.into(), v); }
        }
    }
    let mut s = Value::Object(out.clone()).to_string();
    if s.len() > MAX_PAYLOAD {
        for (_, v) in out.iter_mut() { if let Value::String(t) = v { if t.chars().count() > 120 { *t = trunc(t, 120); } } }
        s = Value::Object(out.clone()).to_string();
        while s.len() > MAX_PAYLOAD {
            let Some(last) = out.keys().last().cloned() else { break };
            out.remove(&last);
            s = Value::Object(out.clone()).to_string();
        }
    }
    out
}

/// Làm phẳng hàng CSDL của đối tượng: giá trị đơn giản, data.* / values.* (JSON), bỏ khóa nhạy cảm.
fn flatten_object(row: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(o) = row.as_object() else { return out };
    for (k, v) in o {
        if is_sensitive(k) { continue; }
        if k == "data" || k == "values" {
            let d = match v { Value::String(s) => parse_json(Some(s), Value::Null), other => other.clone() };
            if let Some(m) = d.as_object() {
                for (k2, v2) in m {
                    if is_sensitive(k2) { continue; }
                    if is_prim(v2) { out.insert(format!("{k}.{k2}"), prim_trunc(v2, 1000)); }
                    else if let Some(a) = v2.as_array() { out.insert(format!("{k}.{k2}"), Value::Array(a.iter().filter(|x| is_prim(x)).take(50).cloned().collect())); }
                    else if let Some(l) = v2.get("label") { out.insert(format!("{k}.{k2}"), json!(trunc(&val_str(Some(l)), 500))); }
                }
            }
            continue;
        }
        if k == "raw" || k == "fields" { continue; }
        if is_prim(v) { out.insert(k.clone(), prim_trunc(v, 1000)); }
        else if let Some(a) = v.as_array() { out.insert(k.clone(), Value::Array(a.iter().filter(|x| is_prim(x)).take(50).cloned().collect())); }
    }
    out
}

fn get_path<'a>(o: &'a Map<String, Value>, path: &str) -> Option<&'a Value> {
    if let Some(v) = o.get(path) { return Some(v); }
    let mut parts = path.split('.');
    let mut cur = o.get(parts.next()?)?;
    for p in parts { cur = cur.as_object()?.get(p)?; }
    Some(cur)
}
fn norm(v: Option<&Value>) -> String {
    unaccent(&val_str(v)).split_whitespace().collect::<Vec<_>>().join(" ")
}
fn to_num(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => {
            let t = s.trim();
            let body = t.strip_prefix('-').unwrap_or(t);
            let (a, b) = match body.split_once('.') { Some((a, b)) => (a, Some(b)), None => (body, None) };
            let ok = !a.is_empty() && a.chars().all(|c| c.is_ascii_digit()) && b.map_or(true, |b| !b.is_empty() && b.chars().all(|c| c.is_ascii_digit()));
            if ok { t.parse().ok() } else { None }
        }
        _ => None,
    }
}
fn is_empty_v(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        _ => false,
    }
}
fn looks_date(s: &str) -> bool {
    let b: Vec<char> = s.chars().collect();
    b.len() >= 10 && b[..4].iter().all(|c| c.is_ascii_digit()) && b[4] == '-' && b[5..7].iter().all(|c| c.is_ascii_digit()) && b[7] == '-' && b[8..10].iter().all(|c| c.is_ascii_digit())
}
pub fn compare(op: &str, actual: Option<&Value>, expected: &Value) -> bool {
    if op == "empty" { return is_empty_v(actual); }
    if op == "not_empty" { return !is_empty_v(actual); }
    if let Some(Value::Array(arr)) = actual {
        let any = |f: &dyn Fn(&Value) -> bool| arr.iter().any(|a| f(a));
        return match op {
            "eq" => any(&|a| compare("eq", Some(a), expected)),
            "neq" => !any(&|a| compare("eq", Some(a), expected)),
            "contains" => any(&|a| compare("contains", Some(a), expected)),
            "not_contains" => !any(&|a| compare("contains", Some(a), expected)),
            _ => false,
        };
    }
    let (a, e) = (to_num(actual), to_num(Some(expected)));
    let ne = norm(Some(expected));
    match op {
        "eq" => if let (Some(x), Some(y)) = (a, e) { x == y } else { norm(actual) == ne },
        "neq" => if let (Some(x), Some(y)) = (a, e) { x != y } else { norm(actual) != ne },
        "contains" => !ne.is_empty() && norm(actual).contains(&ne),
        "not_contains" => !(!ne.is_empty() && norm(actual).contains(&ne)),
        "gt" | "lt" | "gte" | "lte" => {
            let ord = if let (Some(x), Some(y)) = (a, e) { x.partial_cmp(&y) } else {
                let (xs, ys) = (val_str(actual), val_str(Some(expected)));
                if looks_date(&xs) && looks_date(&ys) { Some(xs.cmp(&ys)) } else { return false; }
            };
            let Some(o) = ord else { return false };
            match op { "gt" => o.is_gt(), "lt" => o.is_lt(), "gte" => o.is_ge(), _ => o.is_le() }
        }
        _ => false,
    }
}

/// Phạm vi biến của một lần chạy: payload, đối tượng đọc lại, và các biến hệ thống.
pub struct Scope {
    pub payload: Map<String, Value>,
    pub obj: Option<Map<String, Value>>,
    pub event: String,
    pub rule_id: i64,
    pub rule_name: String,
    pub link: String,
    pub actor_name: String,
}
impl Scope {
    /// Kết quả của bước đã chạy, dùng làm biến cho bước sau: `{{step1.id}}`, `{{step1.link}}`, `{{step1.message}}`.
    fn set_step(&mut self, index: usize, message: &str, made: Option<&Value>) {
        let field = |k: &str| made.and_then(|r| r.get(k)).cloned().unwrap_or(Value::Null);
        self.payload.insert(format!("step{}", index + 1), json!({ "id": field("id"), "link": field("link"), "message": message }));
    }
    fn value_of(&self, field: &str) -> Option<Value> {
        let f = field.trim();
        if let Some(rest) = f.strip_prefix("obj.") { return self.obj.as_ref().and_then(|o| get_path(o, rest)).cloned(); }
        match f {
            "event" => Some(json!(self.event)),
            "event_label" => Some(json!(event_label(&self.event))),
            "rule_id" => Some(json!(self.rule_id)),
            "rule_name" => Some(json!(self.rule_name)),
            "link" => Some(json!(self.link)),
            "today" => Some(json!(today())),
            "now" => Some(json!(now())),
            "actor_name" => Some(json!(self.actor_name)),
            _ => get_path(&self.payload, f).cloned(),
        }
    }
}

/// Đánh giá điều kiện: (khớp?, chi tiết từng điều kiện).
pub fn eval_conditions(cond: &Value, scope: &Scope) -> (bool, Vec<Value>) {
    let groups: Vec<Value> = cond.get("groups").and_then(|g| g.as_array()).cloned().unwrap_or_default();
    let mut details = vec![];
    let mut gres = vec![];
    for (gi, g) in groups.iter().enumerate() {
        let items: Vec<Value> = g.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default();
        let mut r = vec![];
        for (ii, it) in items.iter().enumerate() {
            let source = it.get("source").and_then(|s| s.as_str()).unwrap_or("payload");
            let field = it.get("field").and_then(|s| s.as_str()).unwrap_or("");
            let op = it.get("op").and_then(|s| s.as_str()).unwrap_or("");
            let (ok, actual): (bool, Option<Value>) = if source == "object" && scope.obj.is_none() { (false, Some(json!("(không đọc được đối tượng)"))) } else {
                let a = scope.value_of(&if source == "object" { format!("obj.{field}") } else { field.to_string() });
                (compare(op, a.as_ref(), it.get("value").unwrap_or(&Value::Null)), a)
            };
            let shown = match &actual { Some(Value::Array(a)) => a.iter().map(|x| val_str(Some(x))).collect::<Vec<_>>().join(", "), other => trunc(&val_str(other.as_ref()), 200) };
            details.push(json!({"group": gi, "item": ii, "source": source, "field": field, "op": op, "value": it.get("value"), "actual": shown, "ok": ok}));
            r.push(ok);
        }
        gres.push(if items.is_empty() { true } else if g.get("match").and_then(|m| m.as_str()) == Some("any") { r.iter().any(|x| *x) } else { r.iter().all(|x| *x) });
    }
    let matched = if groups.is_empty() { true } else if cond.get("match").and_then(|m| m.as_str()) == Some("any") { gres.iter().any(|x| *x) } else { gres.iter().all(|x| *x) };
    (matched, details)
}

/// Địa chỉ webhook hợp lệ: http/https, có máy chủ, không kèm tài khoản.
pub fn webhook_url_ok(u: &str) -> bool {
    let l = u.to_ascii_lowercase();
    let rest = if l.starts_with("http://") { &u[7..] } else if l.starts_with("https://") { &u[8..] } else { return false };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    !authority.is_empty() && !authority.contains('@') && !authority.starts_with(':') && !u.chars().any(|c| c.is_whitespace() || c.is_control())
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// SERVICE — người nhận, biến mẫu, đối tượng, chạy luật
// ══════════════════════════════════════════════════════════════════════════════════════════════
#[derive(Clone)]
pub struct AutomationService {
    db: SqlitePool,
    entities: Arc<OnceLock<Arc<EntityRegistry>>>,
}

pub struct ObjInfo {
    pub status: &'static str, // none | missing | denied | ok
    pub label: Option<&'static str>,
    pub obj: Option<Map<String, Value>>,
    pub link: String,
}

impl AutomationService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db, entities: Arc::new(OnceLock::new()) }
    }
    /// Nền gọi một lần sau khi dựng sổ entity (để kiểm quyền xem đối tượng của sự kiện).
    pub fn attach_entities(&self, reg: Arc<EntityRegistry>) {
        let _ = self.entities.set(reg);
    }

    async fn has_table(&self, t: &str) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(t.into())]).await > 0
    }
    async fn user_name(&self, id: i64) -> String {
        if id <= 0 { return String::new(); }
        one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default()
    }
    async fn active_ids(&self, ids: &[i64]) -> Vec<i64> {
        let mut list: Vec<i64> = vec![];
        for i in ids { if *i > 0 && !list.contains(i) { list.push(*i); } }
        list.truncate(1000);
        if list.is_empty() { return vec![]; }
        all(&self.db, &format!("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN ({})", placeholders(list.len())), &ids_p(&list)).await.iter().map(|r| vi(r, "id")).collect()
    }
    async fn with_descendants(&self, root: i64) -> Vec<i64> {
        let mut out = vec![root];
        let mut i = 0;
        while i < out.len() {
            for r in all(&self.db, "SELECT id FROM departments WHERE parent_id = ? AND deleted_at IS NULL", &[P::I(out[i])]).await {
                let id = vi(&r, "id");
                if !out.contains(&id) { out.push(id); }
            }
            i += 1;
        }
        out
    }
    async fn users_with_role(&self, code: &str) -> Vec<i64> {
        let mut ids: Vec<i64> = all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
            WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'", &[P::S(code.into())]).await.iter().map(|r| vi(r, "id")).collect();
        if code != "admin" {
            for r in all(&self.db, "SELECT DISTINCT m.user_id AS id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
                JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id JOIN users u ON u.id = m.user_id \
                WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &[P::S(code.into())]).await {
                let id = vi(&r, "id");
                if !ids.contains(&id) { ids.push(id); }
            }
        }
        ids
    }
    async fn users_with_perm_exact(&self, perm: &str) -> Vec<i64> {
        all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
            WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'", &[P::S(perm.into())]).await.iter().map(|r| vi(r, "id")).collect()
    }
    async fn dept_row(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM departments WHERE id = ?", &[P::I(id)]).await
    }
    async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        let d = one(&self.db, "SELECT department_id FROM users WHERE id = ?", &[P::I(uid)]).await.and_then(|u| oi(&u, "department_id"))?;
        let mut cur = self.dept_row(d).await;
        let mut guard = 0;
        while let Some(dept) = cur {
            guard += 1;
            if guard > 50 { break; }
            let head = oi(&dept, "head_user_id").filter(|h| *h != uid).or_else(|| oi(&dept, "deputy_user_id").filter(|h| *h != uid));
            if head.is_some() { return head; }
            cur = match oi(&dept, "parent_id") { Some(p) => self.dept_row(p).await, None => None };
        }
        None
    }
    async fn director_id(&self) -> Option<i64> {
        let s = one(&self.db, "SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await.and_then(|r| vs(&r, "value").trim().trim_matches('"').parse::<i64>().ok());
        if let Some(id) = s { if self.active_ids(&[id]).await.len() == 1 { return Some(id); } }
        self.users_with_role("director").await.first().copied()
    }
    async fn dept_leader_of(&self, uid: i64) -> Option<i64> {
        let d = one(&self.db, "SELECT department_id FROM users WHERE id = ?", &[P::I(uid)]).await.and_then(|u| oi(&u, "department_id"))?;
        let mut cur = self.dept_row(d).await;
        let mut guard = 0;
        while let Some(dept) = cur {
            guard += 1;
            if guard > 50 { break; }
            if let Some(l) = oi(&dept, "leader_user_id").filter(|l| *l != uid) { return Some(l); }
            cur = match oi(&dept, "parent_id") { Some(p) => self.dept_row(p).await, None => None };
        }
        self.director_id().await
    }

    /// Người nhận/được giao từ danh sách `{kind, …}`; chỉ giữ người đang hoạt động.
    pub async fn resolve_users(&self, list: &[Value], scope: &Scope) -> Vec<i64> {
        let mut out: Vec<i64> = vec![];
        for r in list {
            let kind = r.get("kind").and_then(|k| k.as_str()).unwrap_or("");
            if !RECIPIENT_KINDS.contains(&kind) { continue; }
            let vals = || -> Vec<i64> {
                match scope.value_of(r.get("field").and_then(|f| f.as_str()).unwrap_or("")) {
                    Some(Value::Array(a)) => a.iter().filter_map(|x| to_int(Some(x))).filter(|x| *x > 0).collect(),
                    Some(v) => to_int(Some(&v)).filter(|x| *x > 0).into_iter().collect(),
                    None => vec![],
                }
            };
            match kind {
                "user" => if let Some(id) = oi(r, "id") { out.push(id); },
                "dept" => {
                    let Some(did) = oi(r, "id") else { continue };
                    let Some(d) = one(&self.db, "SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(did)]).await else { continue };
                    if r.get("scope").and_then(|s| s.as_str()) == Some("head") {
                        if let Some(h) = oi(&d, "head_user_id").or_else(|| oi(&d, "deputy_user_id")).or_else(|| oi(&d, "leader_user_id")) { out.push(h); }
                    } else {
                        let ids = self.with_descendants(did).await;
                        out.extend(all(&self.db, &format!("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN ({})", placeholders(ids.len())), &ids_p(&ids)).await.iter().map(|u| vi(u, "id")));
                    }
                }
                "role" => out.extend(self.users_with_role(r.get("code").and_then(|c| c.as_str()).unwrap_or("")).await),
                "var" => out.extend(vals()),
                "var_head" => for u in vals() { if let Some(h) = self.dept_head_of(u).await { out.push(h); } },
                "var_leader" => for u in vals() { if let Some(h) = self.dept_leader_of(u).await.filter(|h| *h != u) { out.push(h); } },
                "var_dept" => for d in vals() {
                    if let Some(x) = one(&self.db, "SELECT head_user_id, deputy_user_id FROM departments WHERE id = ?", &[P::I(d)]).await {
                        if let Some(h) = oi(&x, "head_user_id").or_else(|| oi(&x, "deputy_user_id")) { out.push(h); }
                    }
                },
                _ => {}
            }
        }
        let mut ids = self.active_ids(&out).await;
        ids.truncate(500);
        ids
    }

    /// Thay biến mẫu `{{truong}}`, `{{obj.truong}}`, bộ lọc `|name` (tên người theo id), `|date` (ngày/tháng/năm).
    pub async fn render(&self, tpl: &str, scope: &Scope, max: usize) -> String {
        let chars: Vec<char> = tpl.chars().collect();
        let mut out = String::new();
        let mut i = 0;
        while i < chars.len() {
            if chars[i] == '{' && chars.get(i + 1) == Some(&'{') {
                if let Some(end) = (i + 2..chars.len().saturating_sub(1)).find(|&k| chars[k] == '}' && chars[k + 1] == '}') {
                    let inner: String = chars[i + 2..end].iter().collect();
                    if !inner.contains('{') && !inner.contains('}') {
                        let t = inner.trim();
                        let fe = t.find(|c: char| c.is_whitespace() || c == '|').unwrap_or(t.len());
                        let (field, rest) = (&t[..fe], t[fe..].trim());
                        let filter = if rest.is_empty() { Some(None) } else if let Some(f) = rest.strip_prefix('|') {
                            let f = f.trim();
                            if !f.is_empty() && f.chars().all(|c| c.is_ascii_lowercase()) { Some(Some(f)) } else { None }
                        } else { None };
                        if !field.is_empty() {
                            if let Some(filter) = filter {
                                if let Some(v) = scope.value_of(field).filter(|v| !v.is_null()) {
                                    let s = match filter {
                                        Some("name") => {
                                            let items = match &v { Value::Array(a) => a.clone(), o => vec![o.clone()] };
                                            let mut names = vec![];
                                            for x in items { let n = self.user_name(to_int(Some(&x)).unwrap_or(0)).await; names.push(if n.is_empty() { val_str(Some(&x)) } else { n }); }
                                            names.join(", ")
                                        }
                                        Some("date") => fmt_date(&val_str(Some(&v))),
                                        _ => match &v { Value::Array(a) => a.iter().map(|x| val_str(Some(x))).collect::<Vec<_>>().join(", "), o => val_str(Some(o)) },
                                    };
                                    out.push_str(&s);
                                }
                                i = end + 2;
                                continue;
                            }
                        }
                    }
                }
            }
            out.push(chars[i]);
            i += 1;
        }
        cut(&out, max)
    }

    /// Dữ liệu biểu mẫu cho hành động tạo phiếu quy trình / tạo đề xuất: `[{key, value}]` → `{key: giá trị}`,
    /// giá trị đã thay biến. Bỏ giá trị rỗng (để module đích áp mặc định / báo thiếu trường bắt buộc).
    async fn render_values(&self, items: &[Value], scope: &Scope) -> Map<String, Value> {
        let mut out = Map::new();
        for it in items {
            let k = vs(it, "key");
            if k.is_empty() { continue; }
            let v = self.render(it.get("value").and_then(|x| x.as_str()).unwrap_or(""), scope, 20000).await;
            if !v.is_empty() { out.insert(k, json!(v)); }
        }
        out
    }

    // ── Đối tượng đọc lại (có kiểm quyền xem của người chạy luật) ─────────────────────────────
    pub async fn load_object(&self, event: &str, payload: &Map<String, Value>, user: &User) -> ObjInfo {
        let def = object_for(event);
        let label = def.map(|d| d.label);
        let id = payload.get("id").and_then(|x| to_int(Some(x))).filter(|x| *x > 0);
        let link_for = |d: &Obj, id: i64, payload: &Map<String, Value>| -> String {
            match d.prefix {
                "task." => format!("/tasks/{id}"),
                "request." => format!("/requests/{id}"),
                "workflow." => format!("/workflow/jobs/{id}"),
                "docs.incoming." => format!("/docs/incoming/{id}"),
                "docs.outgoing." => format!("/docs/outgoing/{id}"),
                "esign." => format!("/esign/{id}"),
                "timeoff." => format!("/timeoff/{id}"),
                "meeting." => format!("/meetings/{id}"),
                "tables.record." => payload.get("table_id").and_then(|t| to_int(Some(t))).map_or(String::new(), |t| format!("/tables/{t}?record={id}")),
                _ => String::new(),
            }
        };
        let none = |link: String| ObjInfo { status: "none", label, obj: None, link };
        let (Some(d), Some(id)) = (def, id) else { return none(String::new()) };
        let link = link_for(d, id, payload);
        if d.table.is_empty() || !self.has_table(d.table).await { return none(link); }
        let row = if d.prefix == "tables.record." {
            let Some(tid) = payload.get("table_id").and_then(|t| to_int(Some(t))) else { return none(link) };
            one(&self.db, "SELECT r.*, t.name AS table_name FROM tbl_records r JOIN tbl_tables t ON t.id = r.table_id WHERE r.id = ? AND r.table_id = ?", &[P::I(id), P::I(tid)]).await
        } else {
            one(&self.db, &format!("SELECT * FROM {} WHERE id = ?", d.table), &[P::I(id)]).await
        };
        let Some(row) = row.filter(|r| r.get("deleted_at").map_or(true, |x| x.is_null())) else { return ObjInfo { status: "missing", label, obj: None, link } };
        // Kiểm quyền xem đối tượng: bảng dữ liệu theo vai trò bảng; còn lại theo sổ entity (loại chưa đăng ký ⇒ không xác minh được → không đọc)
        let can = if d.prefix == "tables.record." {
            match one(&self.db, "SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL", &[P::I(vi(&row, "table_id"))]).await {
                Some(t) => crate::tables_svc::role_of(&self.db, user, &t).await.is_some(),
                None => false,
            }
        } else {
            match self.entities.get().and_then(|r| r.get(d.entity)) {
                Some(e) => e.can_view(user, id).await,
                None => return none(link),
            }
        };
        if !can { return ObjInfo { status: "denied", label, obj: None, link }; }
        let mut flat = flatten_object(&row);
        if d.prefix == "tables.record." && !flat.contains_key("table_name") { if let Some(n) = row.get("table_name") { flat.insert("table_name".into(), n.clone()); } }
        ObjInfo { status: "ok", label, obj: Some(flat), link }
    }
    async fn build_scope(&self, rule: &Value, event: &str, payload: &Map<String, Value>, info: &ObjInfo) -> Scope {
        let actor_name = match payload.get("actor_name").and_then(|a| a.as_str()).filter(|s| !s.is_empty()) {
            Some(n) => n.to_string(),
            None => self.user_name(payload.get("actor_id").and_then(|a| to_int(Some(a))).unwrap_or(0)).await,
        };
        Scope { payload: payload.clone(), obj: info.obj.clone(), event: event.to_string(), rule_id: vi(rule, "id"), rule_name: vs(rule, "name"), link: info.link.clone(), actor_name }
    }
    /// Người chạy luật: còn hoạt động và còn quyền `automation.manage`.
    pub async fn run_as_user(&self, rule: &Value) -> Result<User, String> {
        let Some(id) = oi(rule, "run_as") else { return Err("Tài khoản chạy luật (người lưu luật) không còn hoạt động".into()) };
        let u = platform_core::rbac::load_user(&self.db, id).await.ok().flatten();
        let Some(u) = u else { return Err("Tài khoản chạy luật (người lưu luật) không còn hoạt động".into()) };
        if !u.can(PERM) { return Err(format!("{} không còn quyền quản lý liên kết tự động (automation.manage)", self.user_name(u.id).await)); }
        Ok(u)
    }

    // ── Nhật ký + thông báo ──────────────────────────────────────────────────────────────────
    pub async fn audit(&self, uid: i64, action: &str, entity_id: i64, summary: &str, data: Option<Value>) {
        let _ = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, 'automation_rule', ?, ?, ?, ?)")
            .bind(uid).bind(action).bind(entity_id).bind(cut(summary, 500)).bind(data.map(|d| d.to_string())).bind(now()).execute(&self.db).await;
    }
    #[allow(clippy::too_many_arguments)]
    async fn notify_send(&self, ids: &[i64], typ: &str, title: &str, body: Option<&str>, link: Option<&str>, entity: Option<&str>, entity_id: Option<i64>, actor: Option<i64>) -> usize {
        let mut n = 0;
        let mut seen: Vec<i64> = vec![];
        for id in ids.iter().copied().filter(|i| *i > 0) {
            if seen.contains(&id) { continue; }
            seen.push(id);
            let r = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)")
                .bind(id).bind(typ).bind(cut(title, 300)).bind(body.map(|b| cut(b, 1000))).bind(link).bind(entity).bind(entity_id).bind(actor).bind(now()).execute(&self.db).await;
            if r.is_ok() { n += 1; }
        }
        n
    }
    async fn notify_failure(&self, rule: &Value, run_id: i64, message: &str) {
        let mut to = self.users_with_perm_exact(PERM).await;
        to.extend(self.users_with_role("admin").await);
        if let Some(r) = oi(rule, "run_as") { to.push(r); }
        let pending: HashSet<i64> = all(&self.db, "SELECT user_id FROM notifications WHERE type = 'automation.failed' AND entity = 'automation_rule' AND entity_id = ? AND is_read = 0", &[P::I(vi(rule, "id"))]).await.iter().map(|r| vi(r, "user_id")).collect();
        let ids: Vec<i64> = self.active_ids(&to).await.into_iter().filter(|i| !pending.contains(i)).collect();
        if !ids.is_empty() {
            self.notify_send(&ids, "automation.failed", &format!("Luật tự động “{}” chạy lỗi", vs(rule, "name")), Some(&trunc(message, 300)), Some(&format!("/automation/runs/{run_id}")), Some("automation_rule"), oi(rule, "id"), None).await;
        }
    }

    // ── Chạy luật ────────────────────────────────────────────────────────────────────────────
    /// Lý do KHÔNG chạy được một hành động (chặn trước khi chạy thật/chạy lại); `None` = chạy được.
    /// Đã đối chiếu 02/01/2027: danh sách cho qua dưới đây **đúng bằng** `ACTIONS` — mọi hành động
    /// người dùng chọn được đều chạy ở Rust, và Rust còn rộng hơn bản Node (9 so với 6). Nhánh còn lại
    /// chỉ để bắt luật cũ hoặc dữ liệu hỏng, không phải chỗ thiếu tính năng.
    fn unsupported(a: &Value) -> Option<String> {
        let t = a.get("type").and_then(|x| x.as_str()).unwrap_or("");
        match t {
            "notify" | "create_task" | "create_record" | "chat" | "create_workflow_job" | "create_request" | "workflow" | "webhook" | "goal_checkin" => None,
            _ => Some(format!("hành động “{}” không còn dùng — hãy mở luật ra chọn lại hành động", action_label(t))),
        }
    }
    /// Thực hiện một hành động với quyền của `user` (người lưu luật). KHÔNG phát sự kiện sang Node từ đây: qua cầu nối
    /// sẽ mất chuỗi luật đang chạy ⇒ mất chống vòng lặp.
    async fn do_action(&self, user: &User, scope: &Scope, a: &Value, run_id: i64, index: usize) -> Result<(String, Option<Value>), String> {
        if let Some(m) = Self::unsupported(a) { return Err(m); }
        let t = a.get("type").and_then(|x| x.as_str()).unwrap_or("");
        let cfg = a.get("config").cloned().unwrap_or(json!({}));
        let gs = |k: &str| cfg.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        let list = |k: &str| cfg.get(k).and_then(|r| r.as_array()).cloned().unwrap_or_default();
        match t {
            "notify" => {
                let ids = self.resolve_users(&list("recipients"), scope).await;
                if ids.is_empty() { return Err("Không xác định được người nhận thông báo".into()); }
                let title = self.render(&gs("title"), scope, 300).await.trim().to_string();
                if title.is_empty() { return Err("Tiêu đề thông báo trống sau khi thay biến".into()); }
                let mut link = self.render(&gs("link"), scope, 300).await.trim().to_string();
                if !link.starts_with('/') { link = scope.link.clone(); }
                let body = self.render(&gs("body"), scope, 1000).await;
                let ent = object_for(&scope.event).filter(|o| !o.entity.is_empty() && scope.obj.is_some()).map(|o| o.entity);
                let n = self.notify_send(&ids, "automation.notify", &title, Some(body.as_str()).filter(|b| !b.is_empty()), Some(link.as_str()).filter(|l| !l.is_empty()), ent, scope.payload.get("id").and_then(|x| to_int(Some(x))), Some(user.id)).await;
                Ok((format!("Đã gửi thông báo tới {n} người"), None))
            }
            "create_task" => {
                if !self.has_table("tasks").await { return Err("Module Công việc chưa sẵn sàng".into()); }
                if !user.can("tasks.create") { return Err(format!("{} không có quyền giao việc (tasks.create)", self.user_name(user.id).await)); }
                let title = self.render(&gs("title"), scope, 500).await.trim().to_string();
                if title.is_empty() { return Err("Tiêu đề công việc trống sau khi thay biến".into()); }
                let who = self.resolve_users(&[cfg.get("assignee").cloned().unwrap_or(Value::Null)], scope).await;
                let Some(&assignee) = who.first() else { return Err("Không xác định được người chủ trì công việc (người/phòng/biến đã chọn không có người đang hoạt động)".into()) };
                let due = self.due_date(&cfg["due"], scope).await;
                let followers: Vec<i64> = self.resolve_users(&list("followers"), scope).await.into_iter().filter(|x| *x != assignee).collect();
                let pr = gs("priority");
                let id = crate::tasks::TaskService::new(self.db.clone()).create(user, crate::tasks::NewTask {
                    title: title.clone(),
                    assignee_id: assignee,
                    description: Some(self.render(&gs("description"), scope, 4000).await).filter(|d| !d.is_empty()),
                    priority: Some(if PRIORITIES.contains(&pr.as_str()) { pr } else { "normal".into() }),
                    due_date: due.clone(),
                    require_approval: Some(cfg.get("require_approval").and_then(|b| b.as_bool()) != Some(false)),
                    source_type: Some("automation".into()),
                    source_id: Some(scope.rule_id),
                    followers,
                    ..Default::default()
                }).await.map_err(|(_, m)| m)?;
                self.notify_send(&[assignee], "task.assigned", &format!("Bạn được giao việc: {title}"), None, Some(&format!("/tasks/{id}")), Some("task"), Some(id), Some(user.id)).await;
                let hạn = due.map(|d| format!(", hạn {}", fmt_date(&d))).unwrap_or_default();
                Ok((format!("Đã tạo công việc #{id} giao {}{hạn}", self.user_name(assignee).await), Some(json!({"type": "task", "id": id, "link": format!("/tasks/{id}")}))))
            }
            "goal_checkin" => {
                if !self.has_table("gl_key_results").await { return Err("Module Mục tiêu chưa sẵn sàng".into()); }
                let kid = to_int(cfg.get("kr_id")).unwrap_or(0);
                if kid <= 0 { return Err("Chưa chọn kết quả then chốt".into()); }
                // Con số có thể lấy từ biến của sự kiện, ví dụ `{{so_ho_so}}` — thay biến xong mới đọc số.
                // Phân biệt hai chuyện khác hẳn nhau: cấu hình ĐỂ TRỐNG = chỉ đổi mức tự tin; còn cấu hình
                // có biến mà thay ra RỖNG (biến không có trong sự kiện, hoặc tên biến nghe như dữ liệu nhạy
                // cảm nên bị chặn) thì phải BÁO LỖI — nếu không, người quản trị tưởng luật đang chạy được.
                let cau_hinh = gs("value");
                let raw = self.render(&cau_hinh, scope, 60).await;
                let txt = raw.trim().replace(',', "");
                let value = if txt.is_empty() {
                    if !cau_hinh.trim().is_empty() {
                        return Err(format!("Giá trị check-in lấy từ “{}” nhưng sự kiện không có dữ liệu đó (hoặc tên biến thuộc nhóm bị chặn vì nhạy cảm)", cau_hinh.trim()));
                    }
                    None
                } else {
                    match txt.parse::<f64>() {
                        Ok(v) if v.is_finite() => Some(v),
                        _ => return Err(format!("Giá trị check-in \"{raw}\" không phải là số")),
                    }
                };
                let conf = { let c = gs("confidence"); if c.is_empty() { "on_track".to_string() } else { c } };
                let note = self.render(&gs("note"), scope, 150).await;
                let (progress, ten) = crate::goals::checkin_kr_from_automation(
                    &self.db, user, kid, value, &conf,
                    Some(note).filter(|n: &String| !n.trim().is_empty()),
                ).await?;
                let doi = match value { Some(v) => format!(" = {v}"), None => String::new() };
                Ok((format!("Đã check-in \"{ten}\"{doi}, tiến độ mục tiêu {progress}%"), None))
            }
            "create_workflow_job" => {
                if !self.has_table("wf_jobs").await { return Err("Module Quy trình chưa sẵn sàng".into()); }
                let title = self.render(&gs("title"), scope, 500).await.trim().to_string();
                if title.is_empty() { return Err("Tiêu đề phiếu quy trình trống sau khi thay biến".into()); }
                let desc = self.render(&gs("description"), scope, 20000).await;
                // Người xử lý bước đầu: để trống thì quy trình tự giao theo quy tắc của bước.
                let assignee = self.resolve_users(&[cfg.get("assignee").cloned().unwrap_or(Value::Null)], scope).await.first().copied();
                let followers: Vec<i64> = self.resolve_users(&list("followers"), scope).await.into_iter().filter(|x| Some(*x) != assignee).collect();
                let data = Value::Object(self.render_values(&list("values"), scope).await);
                let o = crate::workflow::AutoJob {
                    template_id: to_int(cfg.get("template_id")).unwrap_or(0),
                    title: &title,
                    description: Some(desc.as_str()).filter(|d| !d.is_empty()),
                    urgent: cfg.get("urgent") == Some(&json!(true)),
                    assignee_id: assignee,
                    followers,
                    data: &data,
                    rule: &scope.rule_name,
                };
                let (id, code) = match crate::workflow::create_job_for_automation(&self.db, user, o).await { Ok(x) => x, Err(r) => return Err(resp_msg(r).await) };
                Ok((format!("Đã tạo phiếu quy trình {code}"), Some(json!({"type": "workflow_job", "id": id, "code": code, "link": format!("/workflow/jobs/{id}")}))))
            }
            "workflow" => {
                if !self.has_table("wf_jobs").await { return Err("Module Quy trình chưa sẵn sàng".into()); }
                let raw = gs("job");
                let raw = if raw.trim().is_empty() { "{{id}}".to_string() } else { raw };
                let doc = self.render(&raw, scope, 30).await;
                let jid: i64 = doc.trim().parse().unwrap_or(0);
                if jid <= 0 { return Err(format!("Không đọc được số phiếu quy trình từ “{}”", doc.trim())); }
                let note = self.render(&gs("note"), scope, 1000).await;
                let note = if note.trim().is_empty() { format!("Tự động theo luật “{}”", scope.rule_name) } else { note };
                let op = cfg.get("op").and_then(|x| x.as_str()).unwrap_or("");
                // Người xử lý bước sau: chỉ có nghĩa với `advance`.
                let assignee = match cfg.get("assignee").filter(|x| !x.is_null()) {
                    Some(a) => self.resolve_users(&[a.clone()], scope).await.first().copied(),
                    None => None,
                };
                let reason = self.render(&gs("reason"), scope, 300).await;
                let o = crate::workflow::AutoAct {
                    job_id: jid,
                    op,
                    note: &note,
                    assignee_id: assignee,
                    reason: &reason,
                    rule: &scope.rule_name,
                };
                match crate::workflow::act_on_job_for_automation(&self.db, user, o).await {
                    Ok(tom_tat) => Ok((tom_tat, Some(json!({"type": "workflow_job", "id": jid, "link": format!("/workflow/jobs/{jid}")})))),
                    Err(r) => Err(resp_msg(r).await),
                }
            }
            "create_request" => {
                if !self.has_table("req_requests").await { return Err("Module Đề xuất chưa sẵn sàng".into()); }
                let title = self.render(&gs("title"), scope, 500).await.trim().to_string();
                if title.is_empty() { return Err("Tiêu đề đề xuất trống sau khi thay biến".into()); }
                let data = Value::Object(self.render_values(&list("values"), scope).await);
                let send = cfg.get("send") != Some(&json!(false));
                let o = crate::requests::flow::AutoReq {
                    type_id: to_int(cfg.get("type_id")).unwrap_or(0),
                    title: &title,
                    data: &data,
                    followers: self.resolve_users(&list("followers"), scope).await,
                    urgent: cfg.get("urgent") == Some(&json!(true)),
                    send,
                    rule: &scope.rule_name,
                };
                // Sự kiện của đề xuất mới KHÔNG phát sang Node từ đây: mất chuỗi luật ⇒ mất chống vòng lặp.
                let mut ob = Vec::new();
                let (id, code, status) = match crate::requests::flow::create_for_automation(&self.db, user, o, &mut ob).await { Ok(x) => x, Err(r) => return Err(resp_msg(r).await) };
                let what = if send { format!("Đã tạo và gửi đề xuất {code}") } else { format!("Đã lưu nháp đề xuất #{id}") };
                Ok((what, Some(json!({"type": "request", "id": id, "code": code, "status": status, "link": format!("/requests/{id}")}))))
            }
            "create_record" => {
                use crate::tables_svc as T;
                if !self.has_table("tbl_tables").await { return Err("Module Bảng dữ liệu chưa sẵn sàng".into()); }
                let tid = to_int(cfg.get("table_id")).unwrap_or(0);
                let Some(tbl) = T::get_table(&self.db, tid).await.filter(|t| t.get("deleted_at").map_or(true, |d| d.is_null())) else { return Err("Không tìm thấy bảng dữ liệu".into()) };
                if !matches!(T::role_of(&self.db, user, &tbl).await, Some("manager") | Some("editor")) { return Err("Người lưu luật không có quyền Biên tập bảng dữ liệu đích".into()); }
                let mut values = Map::new();
                for v in list("values") {
                    let val = self.render(v.get("value").and_then(|x| x.as_str()).unwrap_or(""), scope, 20000).await;
                    if !val.is_empty() { values.insert(format!("c{}", to_int(v.get("col_id")).unwrap_or(0)), json!(val)); }
                }
                let cols = T::columns_of(&self.db, tid).await;
                // Quyền cấp cột áp cả cho luật tự động: người lưu luật không ghi được cột mình bị khóa.
                let role = T::role_of(&self.db, user, &tbl).await.unwrap_or("viewer");
                let (hidden, readonly) = crate::tables_calc::restricted(&cols, role);
                values.retain(|k, _| !k.trim_start_matches('c').parse::<i64>().is_ok_and(|id| hidden.contains(&id) || readonly.contains(&id)));
                if let Err(r) = T::assert_capacity(&self.db, tid, 1).await { return Err(resp_msg(r).await); }
                let data = match T::prepare(&self.db, Some(user), &cols, &Value::Object(values), T::PrepOpts { current: None, partial: false, lenient: true, skip_required: None }, None, None).await { Ok(d) => d, Err(r) => return Err(resp_msg(r).await) };
                let note = format!("Tạo bởi luật tự động “{}”", scope.rule_name);
                let id = match T::insert_record(&self.db, Some(user), tid, &cols, &data, "automation", None, Some(&note)).await { Ok(i) => i, Err(r) => return Err(resp_msg(r).await) };
                Ok((format!("Đã tạo bản ghi #{id} trong bảng dữ liệu"), Some(json!({"type": "tables_record", "id": id, "link": format!("/tables/{tid}?record={id}")}))))
            }
            "chat" => {
                if !self.has_table("chat_members").await { return Err("Module Tin nhắn chưa sẵn sàng".into()); }
                let body = self.render(&gs("body"), scope, 4000).await.trim().to_string();
                if body.is_empty() { return Err("Nội dung tin nhắn trống sau khi thay biến".into()); }
                let cid = to_int(cfg.get("conversation_id")).unwrap_or(0);
                // Thẻ tương tác: liên kết chỉ trong hệ thống; tiêu đề là dòng đầu của nội dung.
                let card = (cfg.get("card") == Some(&json!(true))).then(|| {
                    json!({"type": "card", "link": Some(scope.link.as_str()).filter(|l| l.starts_with('/') && !l.starts_with("//")), "confirm": cfg.get("confirm") == Some(&json!(true)), "confirmed": []})
                });
                let msg = match crate::chat::ChatService::new(self.db.clone()).send_with_card(user, cid, &json!({"body": body}), card).await { Ok(m) => m, Err(e) => return Err(resp_msg(e.into_response()).await) };
                Ok(("Đã gửi tin vào kênh".into(), Some(json!({"type": "chat", "id": msg.get("id"), "link": format!("/chat/{cid}")}))))
            }
            _ => self.call_webhook(scope, &cfg, run_id, index).await,
        }
    }
    /// Hạn công việc: số ngày làm việc kể từ hôm nay, hoặc lấy từ một trường (yyyy-mm-dd | d/m/yyyy).
    async fn due_date(&self, due: &Value, scope: &Scope) -> Option<String> {
        match due.get("kind").and_then(|k| k.as_str())? {
            "days" => {
                let n = to_int(due.get("days")).unwrap_or(0).clamp(0, 365);
                let cal = crate::meetings::series::Calendar::load(&self.db).await.unwrap_or_default();
                let (mut d, mut added, mut guard) = (today(), 0, 0);
                while added < n && guard < 800 {
                    d = crate::meetings::add_days(&d, 1);
                    if cal.is_working_day(&d) { added += 1; }
                    guard += 1;
                }
                Some(d)
            }
            "var" => parse_due(&val_str(scope.value_of(due.get("field").and_then(|f| f.as_str()).unwrap_or("")).as_ref())),
            _ => None,
        }
    }
    /// Gọi webhook ký HMAC-SHA256 trên `<timestamp>.<body>`; thử lại (0s, 1s, 3s) khi lỗi mạng, 5xx hoặc 429.
    async fn call_webhook(&self, scope: &Scope, cfg: &Value, run_id: i64, index: usize) -> Result<(String, Option<Value>), String> {
        let url = cfg.get("url").and_then(|x| x.as_str()).unwrap_or("");
        if !webhook_url_ok(url) { return Err("Địa chỉ webhook không hợp lệ (chỉ nhận http/https, không kèm tài khoản)".into()); }
        let secret = cfg.get("secret").and_then(|x| x.as_str()).unwrap_or("");
        if secret.is_empty() { return Err("Webhook chưa có khóa ký".into()); }
        let mut data = Map::new();
        for f in cfg.get("fields").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
            let k = vs(&f, "key");
            if !k.is_empty() { data.insert(k, json!(self.render(f.get("value").and_then(|x| x.as_str()).unwrap_or(""), scope, 2000).await)); }
        }
        let delivery = format!("{run_id}-{index}-{}", rand_hex(4));
        let body = json!({"event": scope.event, "event_label": event_label(&scope.event), "rule": {"id": scope.rule_id, "name": scope.rule_name},
            "run_id": run_id, "delivery": delivery, "sent_at": now(), "payload": scope.payload, "data": data}).to_string();
        let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs()).to_string();
        let sig = hmac_sha256_hex(secret.as_bytes(), format!("{ts}.{body}").as_bytes());
        let mut builder = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(10));
        if let Some(p) = webhook_host::check(&self.db, url).await? {
            // Kết nối thẳng tới địa chỉ vừa kiểm; qua proxy thì proxy sẽ tự phân giải lại.
            builder = builder.no_proxy().resolve_to_addrs(&p.host, &p.addrs);
        }
        let client = builder.build().map_err(|e| e.to_string())?;
        let mut last = String::from("Gọi webhook thất bại");
        for (i, delay) in [0u64, 1000, 3000].into_iter().enumerate() {
            if delay > 0 { tokio::time::sleep(std::time::Duration::from_millis(delay)).await; }
            let res = client.post(url)
                .header("content-type", "application/json; charset=utf-8").header("user-agent", "QTDH-Automation/1.0")
                .header("x-qtdh-event", &scope.event).header("x-qtdh-delivery", &delivery).header("x-qtdh-timestamp", &ts)
                .header("x-qtdh-signature", format!("sha256={sig}")).body(body.clone()).send().await;
            match res {
                Ok(r) => {
                    let st = r.status().as_u16();
                    if (200..300).contains(&st) {
                        let again = if i > 0 { format!(" (lần thử {})", i + 1) } else { String::new() };
                        return Ok((format!("Webhook nhận {st}{again}"), Some(json!({"type": "webhook", "status": st}))));
                    }
                    let text = r.text().await.unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ");
                    last = if text.is_empty() { format!("Webhook trả mã {st}") } else { format!("Webhook trả mã {st}: {}", cut(&text, 200)) };
                    if st < 500 && st != 429 { break; }
                }
                Err(e) => last = format!("Không gọi được webhook: {}", if e.is_timeout() { "quá 10 giây không phản hồi".to_string() } else { e.without_url().to_string() }),
            }
        }
        Err(last)
    }
    async fn insert_run(&self, rule: &Value, event: &str, payload: &Map<String, Value>, depth: i64, chain: &[i64], run_as: i64, trigger: &str, retry_of: Option<i64>, by: Option<i64>) -> R<i64> {
        let p = cut(&Value::Object(payload.clone()).to_string(), MAX_PAYLOAD + 200);
        insert_id(&self.db, "INSERT INTO auto_runs (rule_id, rule_name, event, payload, depth, chain, status, run_as, trigger, retry_of, triggered_by, started_at) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?)",
            &[P::I(vi(rule, "id")), P::S(vs(rule, "name")), P::S(event.into()), P::S(p), P::I(depth), P::S(json!(chain).to_string()), P::I(run_as), P::S(trigger.into()), retry_of.map_or(P::N, P::I), by.map_or(P::N, P::I), P::S(now())]).await
    }
    fn actions_of(rule: &Value) -> Vec<Value> {
        parse_json(rule.get("actions").and_then(|a| a.as_str()), json!([])).as_array().cloned().unwrap_or_default()
    }
    /// Chạy luật (thủ công / chạy lại). `only` = chỉ chạy các chỉ số hành động này (chạy lại).
    pub async fn execute(&self, rule: &Value, event: &str, payload: &Map<String, Value>, depth: i64, chain: &[i64], info: &ObjInfo, user: &User, trigger: &str, retry_of: Option<i64>, only: Option<&HashSet<i64>>, prev: &[Value], by: Option<i64>) -> R<Value> {
        let started = std::time::Instant::now();
        let run_id = self.insert_run(rule, event, payload, depth, chain, user.id, trigger, retry_of, by).await?;
        let mut scope = self.build_scope(rule, event, payload, info).await;
        let actions = Self::actions_of(rule);
        let mut results: Vec<Value> = vec![];
        for (i, a) in actions.iter().enumerate() {
            let t = a.get("type").and_then(|x| x.as_str()).unwrap_or("");
            if let Some(set) = only {
                if !set.contains(&(i as i64)) {
                    let p = prev.iter().find(|x| oi(x, "index") == Some(i as i64));
                    let msg = match p { Some(p) if p["ok"].as_bool() == Some(true) => format!("Đã thành công ở lần chạy trước: {}", vs(p, "message")), _ => "Không chạy lại".into() };
                    let earlier = p.filter(|p| p["ok"].as_bool() == Some(true));
                    let kept = earlier.and_then(|p| p.get("ref")).cloned().unwrap_or(Value::Null);
                    scope.set_step(i, &msg, Some(&kept));
                    results.push(json!({"index": i, "type": t, "ok": true, "skipped": true, "message": msg, "ref": kept}));
                    continue;
                }
            }
            // Dòng 579 — ghi cả THỜI ĐIỂM bắt đầu mỗi bước, không chỉ thời lượng: một lần chạy dài
            // mà chỉ có “bước 3 mất 8 giây” thì người đọc không biết 8 giây đó rơi vào lúc nào.
            let bat_dau = now();
            let step = std::time::Instant::now();
            let done = self.do_action(user, &scope, a, run_id, i).await;
            let ms = step.elapsed().as_millis() as i64;
            if let Ok((m, r)) = &done {
                scope.set_step(i, m, r.as_ref());
            }
            match done {
                Ok((m, r)) => results.push(json!({"index": i, "type": t, "ok": true, "message": trunc(&m, 500), "ref": r, "ms": ms, "at": bat_dau})),
                Err(m) => results.push(json!({"index": i, "type": t, "ok": false, "message": trunc(&m, 500), "ms": ms, "at": bat_dau})),
            }
        }
        let ran: Vec<&Value> = results.iter().filter(|r| r.get("skipped").is_none()).collect();
        let ok_n = ran.iter().filter(|r| r["ok"].as_bool() == Some(true)).count();
        let status = if ran.is_empty() || ok_n == ran.len() { "success" } else if ok_n == 0 { "failed" } else { "partial" };
        let reason = if status == "success" { None } else {
            Some(cut(&ran.iter().filter(|r| r["ok"].as_bool() != Some(true)).map(|r| format!("{}: {}", action_label(&vs(r, "type")), vs(r, "message"))).collect::<Vec<_>>().join(" | "), 1000))
        };
        run(&self.db, "UPDATE auto_runs SET status = ?, reason = ?, results = ?, finished_at = ?, duration_ms = ? WHERE id = ?",
            &[P::S(status.into()), reason.clone().map_or(P::N, P::S), P::S(json!(results).to_string()), P::S(now()), P::I(started.elapsed().as_millis() as i64), P::I(run_id)]).await?;
        let col = if status == "success" { "success_count" } else { "fail_count" };
        run(&self.db, &format!("UPDATE auto_rules SET run_count = run_count + 1, {col} = {col} + 1, last_run_at = ?, last_status = ? WHERE id = ?"), &[P::S(now()), P::S(status.into()), P::I(vi(rule, "id"))]).await?;
        if status != "success" { self.notify_failure(rule, run_id, reason.as_deref().unwrap_or("")).await; }
        Ok(json!({"runId": run_id, "status": status, "results": results, "reason": reason}))
    }

    /// Chạy thử: đánh giá điều kiện + xem trước hành động (không thực hiện) — hoặc chạy thật khi `execute`.
    pub async fn test(&self, rule: &Value, event: &str, raw: &Value, by: &User, exec: bool) -> R<Value> {
        let payload = sanitize(raw);
        let user = if oi(rule, "run_as").is_some() && vi(rule, "id") > 0 {
            match self.run_as_user(rule).await { Ok(u) => u, Err(m) => return forb(&m) }
        } else { by.clone() };
        let info = self.load_object(event, &payload, &user).await;
        let scope = self.build_scope(rule, event, &payload, &info).await;
        let cond = parse_json(rule.get("conditions").and_then(|c| c.as_str()), json!({}));
        let (matched, details) = eval_conditions(&cond, &scope);
        let actions = Self::actions_of(rule);
        let mut preview = vec![];
        for a in &actions {
            let t = a.get("type").and_then(|x| x.as_str()).unwrap_or("");
            let c = a.get("config").cloned().unwrap_or(json!({}));
            let gs = |k: &str| c.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let mut p = json!({"type": t, "label": action_label(t)});
            match t {
                "create_task" => {
                    p["title"] = json!(self.render(&gs("title"), &scope, 500).await);
                    let who = self.resolve_users(&[c.get("assignee").cloned().unwrap_or(Value::Null)], &scope).await;
                    p["assignee"] = json!(match who.first() { Some(w) => self.user_name(*w).await, None => "(chưa xác định)".into() });
                }
                "notify" => {
                    p["title"] = json!(self.render(&gs("title"), &scope, 300).await);
                    p["body"] = json!(self.render(&gs("body"), &scope, 1000).await);
                    let rs: Vec<Value> = c.get("recipients").and_then(|r| r.as_array()).cloned().unwrap_or_default();
                    let mut names = vec![];
                    for id in self.resolve_users(&rs, &scope).await { names.push(self.user_name(id).await); }
                    p["recipients"] = json!(names);
                }
                "workflow" => { let j = self.render(c.get("job").and_then(|x| x.as_str()).unwrap_or("{{id}}"), &scope, 30).await; p["title"] = json!(format!("Phiếu #{j}: {}", gs("op"))); }
                "create_workflow_job" | "create_request" => {
                    p["title"] = json!(self.render(&gs("title"), &scope, 500).await);
                    let vin = c.get("values").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                    p["values"] = Value::Object(self.render_values(&vin, &scope).await);
                    if t == "create_workflow_job" {
                        let who = self.resolve_users(&[c.get("assignee").cloned().unwrap_or(Value::Null)], &scope).await;
                        p["assignee"] = json!(match who.first() { Some(w) => self.user_name(*w).await, None => "(theo quy tắc của bước)".to_string() });
                    } else {
                        p["send"] = json!(c.get("send") != Some(&json!(false)));
                    }
                }
                "create_record" => {
                    let mut vals = vec![];
                    for v in c.get("values").and_then(|x| x.as_array()).cloned().unwrap_or_default() { vals.push(self.render(v.get("value").and_then(|x| x.as_str()).unwrap_or(""), &scope, 500).await); }
                    p["values"] = json!(vals);
                }
                "chat" => p["body"] = json!(self.render(&gs("body"), &scope, 4000).await),
                "webhook" => {
                    p["url"] = c.get("url").cloned().unwrap_or(Value::Null);
                    let mut data = Map::new();
                    for f in c.get("fields").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
                        data.insert(vs(&f, "key"), json!(self.render(f.get("value").and_then(|x| x.as_str()).unwrap_or(""), &scope, 500).await));
                    }
                    p["data"] = Value::Object(data);
                }
                _ => {}
            }
            preview.push(p);
        }
        let mut out = json!({
            "matched": matched, "conditions": details,
            "object": {"status": info.status, "label": info.label, "fields": info.obj},
            "payload": payload, "preview": preview, "run_as": self.user_name(user.id).await,
        });
        if exec {
            if info.status == "denied" { return forb("Người lưu luật không có quyền xem đối tượng của sự kiện"); }
            let ra = match self.run_as_user(rule).await { Ok(u) => u, Err(m) => return forb(&m) };
            if let Some(m) = actions.iter().find_map(Self::unsupported) {
                return bad(&format!("Chưa chạy thật được: {m} — hãy dùng chạy thử (không thực hiện)"));
            }
            out["run"] = self.execute(rule, event, &payload, 0, &[], &info, &ra, "manual", None, None, &[], Some(by.id)).await?;
        }
        Ok(out)
    }

    /// Các bước của lần chạy này đã chạy lại thành công (để không làm hai lần cùng một việc).
    async fn redone_steps(&self, run_id: i64) -> HashSet<i64> {
        all(&self.db, "SELECT results FROM auto_runs WHERE retry_of = ?", &[P::I(run_id)])
            .await
            .iter()
            .flat_map(|r| parse_json(r.get("results").and_then(Value::as_str), json!([])).as_array().cloned().unwrap_or_default())
            .filter(|r| r["ok"].as_bool() == Some(true) && r.get("skipped").is_none())
            .filter_map(|r| oi(&r, "index"))
            .collect()
    }

    /// Chạy lại các hành động lỗi của một lần chạy (dưới danh nghĩa người lưu luật hiện tại).
    /// `step` = chỉ chạy lại đúng một bước lỗi.
    pub async fn retry(&self, run_row: &Value, by: &User, step: Option<i64>) -> R<Value> {
        let Some(rule) = one(&self.db, "SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL", &[P::I(vi(run_row, "rule_id"))]).await else { return nf("Luật không còn tồn tại") };
        let st = vs(run_row, "status");
        if st != "failed" && st != "partial" { return bad("Chỉ chạy lại được lần chạy bị lỗi"); }
        if run_row.get("retried_at").map_or(false, |x| !x.is_null()) { return bad("Lần chạy này đã được chạy lại"); }
        let prev: Vec<Value> = parse_json(run_row.get("results").and_then(|x| x.as_str()), json!([])).as_array().cloned().unwrap_or_default();
        let payload = parse_json(run_row.get("payload").and_then(|x| x.as_str()), json!({})).as_object().cloned().unwrap_or_default();
        let chain: Vec<i64> = parse_json(run_row.get("chain").and_then(|x| x.as_str()), json!([])).as_array().map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default();
        let ra = match self.run_as_user(&rule).await { Ok(u) => u, Err(m) => return forb(&m) };
        let event = vs(run_row, "event");
        let info = self.load_object(&event, &payload, &ra).await;
        if info.status == "denied" { return forb("Người lưu luật không có quyền xem đối tượng của sự kiện"); }
        let redone = self.redone_steps(vi(run_row, "id")).await;
        let mut failed: Option<HashSet<i64>> = if prev.is_empty() { None } else { Some(prev.iter().filter(|r| r["ok"].as_bool() != Some(true)).filter_map(|r| oi(r, "index")).filter(|i| !redone.contains(i)).collect()) };
        if let Some(i) = step {
            if !failed.as_ref().is_some_and(|f| f.contains(&i)) { return bad("Bước này không lỗi hoặc đã được chạy lại"); }
            failed = Some(HashSet::from([i]));
        } else if failed.as_ref().is_some_and(HashSet::is_empty) {
            return bad("Các bước lỗi đều đã được chạy lại");
        }
        let actions = Self::actions_of(&rule);
        for (i, a) in actions.iter().enumerate() {
            if failed.as_ref().map_or(true, |f| f.contains(&(i as i64))) {
                if let Some(m) = Self::unsupported(a) { return bad(&format!("Chưa chạy lại được: {m}")); }
            }
        }
        // Chạy lại một bước không khóa cả lần chạy: các bước lỗi khác vẫn chạy lại được.
        if step.is_none() {
            run(&self.db, "UPDATE auto_runs SET retried_at = ? WHERE id = ?", &[P::S(now()), P::I(vi(run_row, "id"))]).await?;
        }
        self.execute(&rule, &event, &payload, oi(run_row, "depth").unwrap_or(0), &chain, &info, &ra, "retry", oi(run_row, "id"), failed.as_ref(), &prev, Some(by.id)).await
    }
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// CHUẨN HÓA LUẬT (kiểm quyền người lưu trên từng hành động)
// ══════════════════════════════════════════════════════════════════════════════════════════════
fn no_braces(s: &str) -> bool {
    !s.contains('{') && !s.contains('}')
}
/// Kiểu trường KHÔNG nhận giá trị dạng văn bản từ luật (cần dữ liệu có cấu trúc: id, mảng, tệp).
const NO_TEXT_FIELD: [&str; 6] = ["formula", "title", "file", "files", "users", "table"];

impl AutomationService {
    /// Người lưu luật có tự tạo được phiếu theo quy trình này không (kiểm per-object của Quy trình).
    async fn can_create_job(&self, user: &User, tpl_id: i64) -> bool {
        crate::workflow::can_create_job_for_automation(&self.db, user, tpl_id).await
    }
    /// `values: [{key, value}]` → danh sách đã kiểm: mã trường phải có trong biểu mẫu của quy trình /
    /// loại đề xuất, và là kiểu nhận được giá trị dạng văn bản.
    fn norm_values(c: &Value, flds: &[Value], whr: &str) -> R<Vec<Value>> {
        let mut out: Vec<Value> = vec![];
        for v in c.get("values").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(100) {
            let k = bstr(v.get("key"), 80).trim().to_string();
            if k.is_empty() { return bad(&format!("{whr}: cần chọn trường của biểu mẫu")); }
            let Some(f) = flds.iter().find(|x| vs(x, "key") == k) else { return bad(&format!("{whr}: biểu mẫu không có trường “{k}”")) };
            let ty = vs(f, "type");
            if NO_TEXT_FIELD.contains(&ty.as_str()) {
                return bad(&format!("{whr}: trường “{}” không nhận được giá trị từ luật (kiểu {ty})", if vs(f, "label").is_empty() { k } else { vs(f, "label") }));
            }
            if out.iter().any(|x| vs(x, "key") == k) { return bad(&format!("{whr}: trường “{k}” bị khai hai lần")); }
            let val = bstr(v.get("value"), 2000);
            if !val.trim().is_empty() { out.push(json!({"key": k, "value": val})); }
        }
        Ok(out)
    }
    async fn norm_recipient(&self, x: &Value, whr: &str) -> R<Value> {
        let kind = x.get("kind").and_then(|k| k.as_str()).unwrap_or("");
        if !RECIPIENT_KINDS.contains(&kind) { return bad(&format!("{whr}: loại người nhận không hợp lệ")); }
        match kind {
            "user" => {
                let id = to_int(x.get("id")).unwrap_or(0);
                if id <= 0 || count(&self.db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await == 0 { return bad(&format!("{whr}: cần chọn người dùng")); }
                Ok(json!({"kind": "user", "id": id}))
            }
            "dept" => {
                let id = to_int(x.get("id")).unwrap_or(0);
                if id <= 0 || count(&self.db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await == 0 { return bad(&format!("{whr}: cần chọn phòng")); }
                Ok(json!({"kind": "dept", "id": id, "scope": if x.get("scope").and_then(|s| s.as_str()) == Some("head") { "head" } else { "all" }}))
            }
            "role" => {
                let code = val_str(x.get("code"));
                if count(&self.db, "SELECT COUNT(*) FROM roles WHERE code = ?", &[P::S(code.clone())]).await == 0 { return bad(&format!("{whr}: vai trò không hợp lệ")); }
                Ok(json!({"kind": "role", "code": code}))
            }
            _ => {
                let f = bstr(x.get("field"), 120).trim().to_string();
                if f.is_empty() || !no_braces(&f) { return bad(&format!("{whr}: cần nhập trường chứa người dùng (VD: actor_id, obj.created_by)")); }
                Ok(json!({"kind": kind, "field": f}))
            }
        }
    }
    fn norm_conditions(c: &Value) -> R<Value> {
        let groups: Vec<Value> = c.get("groups").and_then(|g| g.as_array()).cloned().unwrap_or_default();
        if groups.len() > 10 { return bad("Tối đa 10 nhóm điều kiện"); }
        let mut gs = vec![];
        for (gi, g) in groups.iter().enumerate() {
            let items: Vec<Value> = g.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default();
            if items.len() > 20 { return bad(&format!("Nhóm {}: tối đa 20 điều kiện", gi + 1)); }
            let mut its = vec![];
            for (ii, it) in items.iter().enumerate() {
                let w = format!("Nhóm {}, điều kiện {}", gi + 1, ii + 1);
                let f0 = bstr(it.get("field"), 120).trim().to_string();
                let field = f0.strip_prefix("obj.").unwrap_or(&f0).to_string();
                if field.is_empty() || !no_braces(&field) { return bad(&format!("{w}: cần nhập tên trường")); }
                let op = val_str(it.get("op"));
                if !op_ok(&op) { return bad(&format!("{w}: phép so sánh không hợp lệ")); }
                let value = if op == "empty" || op == "not_empty" { String::new() } else { bstr(it.get("value"), 500) };
                if ["contains", "not_contains", "gt", "lt", "gte", "lte"].contains(&op.as_str()) && value.trim().is_empty() { return bad(&format!("{w}: cần nhập giá trị so sánh")); }
                its.push(json!({"source": if it.get("source").and_then(|s| s.as_str()) == Some("object") { "object" } else { "payload" }, "field": field, "op": op, "value": value}));
            }
            gs.push(json!({"match": if g.get("match").and_then(|m| m.as_str()) == Some("any") { "any" } else { "all" }, "items": its}));
        }
        Ok(json!({"match": if c.get("match").and_then(|m| m.as_str()) == Some("any") { "any" } else { "all" }, "groups": gs}))
    }
    async fn norm_actions(&self, list: &Value, user: &User, existing: &[Value]) -> R<Vec<Value>> {
        let Some(list) = list.as_array().filter(|l| !l.is_empty()) else { return bad("Cần ít nhất một hành động") };
        if list.len() > 10 { return bad("Tối đa 10 hành động mỗi luật"); }
        let mut out = vec![];
        for (i, a) in list.iter().enumerate() {
            let whr = format!("Hành động {}", i + 1);
            let t = a.get("type").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if !ACTIONS.iter().any(|x| x.0 == t) { return bad(&format!("{whr}: loại hành động không hợp lệ")); }
            let c = a.get("config").cloned().unwrap_or(json!({}));
            let id = match a.get("id").and_then(|x| x.as_str()) { Some(s) if (6..=16).contains(&s.len()) && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()) => s.to_string(), _ => rand_hex(5) };
            let cs = |k: &str, m: usize| bstr(c.get(k), m);
            let config = match t.as_str() {
                "create_task" => {
                    if !self.has_table("tasks").await { return bad(&format!("{whr}: module Công việc chưa cài đặt")); }
                    if !user.can("tasks.create") { return forb(&format!("{whr}: bạn không có quyền giao việc nên không tạo được luật giao việc")); }
                    let title = cs("title", 500).trim().to_string();
                    if title.is_empty() { return bad(&format!("{whr}: cần nhập tiêu đề công việc")); }
                    let due = c.get("due").cloned().unwrap_or(json!({}));
                    let due_n = match due.get("kind").and_then(|k| k.as_str()) {
                        Some("days") => json!({"kind": "days", "days": to_int(due.get("days")).unwrap_or(0).clamp(0, 365)}),
                        Some("var") if due.get("field").map_or(false, |f| !val_str(Some(f)).is_empty()) => json!({"kind": "var", "field": bstr(due.get("field"), 120).trim()}),
                        _ => json!({"kind": "none"}),
                    };
                    let mut followers = vec![];
                    for f in c.get("followers").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(20) { followers.push(self.norm_recipient(f, &format!("{whr} (người theo dõi)")).await?); }
                    let pr = val_str(c.get("priority"));
                    json!({"title": title, "description": cs("description", 4000), "assignee": self.norm_recipient(c.get("assignee").unwrap_or(&Value::Null), &format!("{whr} (người chủ trì)")).await?,
                        "due": due_n, "priority": if PRIORITIES.contains(&pr.as_str()) { pr } else { "normal".into() }, "followers": followers,
                        "require_approval": c.get("require_approval").and_then(|b| b.as_bool()) != Some(false)})
                }
                "notify" => {
                    let mut recipients = vec![];
                    for r in c.get("recipients").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(20) { recipients.push(self.norm_recipient(r, &format!("{whr} (người nhận)")).await?); }
                    if recipients.is_empty() { return bad(&format!("{whr}: cần chọn người nhận")); }
                    let title = cs("title", 300).trim().to_string();
                    if title.is_empty() { return bad(&format!("{whr}: cần nhập tiêu đề thông báo")); }
                    let link = cs("link", 300).trim().to_string();
                    if !link.is_empty() && !link.starts_with('/') && !link.starts_with("{{") { return bad(&format!("{whr}: đường dẫn phải là đường dẫn trong hệ thống, bắt đầu bằng \"/\"")); }
                    json!({"recipients": recipients, "title": title, "body": cs("body", 1000), "link": link})
                }
                "create_workflow_job" => {
                    if !self.has_table("wf_jobs").await { return bad(&format!("{whr}: module Quy trình chưa cài đặt")); }
                    let tid = to_int(c.get("template_id")).unwrap_or(0);
                    let Some(tpl) = (if tid > 0 { one(&self.db, "SELECT * FROM wf_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await } else { None })
                    else { return bad(&format!("{whr}: cần chọn quy trình")) };
                    if vi(&tpl, "is_active") == 0 { return bad(&format!("{whr}: quy trình “{}” đã ngừng sử dụng", vs(&tpl, "name"))); }
                    // Quyền tạo phiếu là per-object của Quy trình (không có quyền per-request riêng):
                    // người lưu luật phải tự tạo được phiếu theo quy trình này.
                    if !self.can_create_job(user, tid).await { return forb(&format!("{whr}: bạn không thuộc phòng được tạo phiếu theo quy trình “{}”", vs(&tpl, "name"))); }
                    let title = cs("title", 500).trim().to_string();
                    if title.is_empty() { return bad(&format!("{whr}: cần nhập tiêu đề phiếu quy trình")); }
                    let flds = parse_json(tpl.get("fields").and_then(|x| x.as_str()), json!([])).as_array().cloned().unwrap_or_default();
                    let values = Self::norm_values(&c, &flds, &whr)?;
                    let asg = match c.get("assignee").filter(|x| x.get("kind").map_or(false, |k| !k.is_null())) { Some(x) => self.norm_recipient(x, &format!("{whr} (người xử lý bước đầu)")).await?, None => Value::Null };
                    let mut followers = vec![];
                    for f in c.get("followers").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(20) { followers.push(self.norm_recipient(f, &format!("{whr} (người theo dõi)")).await?); }
                    json!({"template_id": tid, "title": title, "description": cs("description", 20000), "values": values,
                        "assignee": asg, "followers": followers, "urgent": c.get("urgent") == Some(&json!(true))})
                }
                "create_request" => {
                    if !self.has_table("req_requests").await { return bad(&format!("{whr}: module Đề xuất chưa cài đặt")); }
                    let tid = to_int(c.get("type_id")).unwrap_or(0);
                    let Some(ty) = (if tid > 0 { one(&self.db, "SELECT * FROM req_types WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await } else { None })
                    else { return bad(&format!("{whr}: cần chọn loại đề xuất")) };
                    if vi(&ty, "is_active") == 0 { return bad(&format!("{whr}: loại đề xuất “{}” đã ngừng sử dụng", vs(&ty, "name"))); }
                    // Quyền lập đề xuất là per-object của Đề xuất: người lưu luật phải thuộc phạm vi của loại.
                    if !crate::requests::flow::can_use_type(&self.db, user, &ty).await {
                        return forb(&format!("{whr}: bạn không thuộc phạm vi được sử dụng loại đề xuất “{}”", vs(&ty, "name")));
                    }
                    let title = cs("title", 500).trim().to_string();
                    if title.is_empty() { return bad(&format!("{whr}: cần nhập tiêu đề đề xuất")); }
                    let flds = parse_json(ty.get("fields").and_then(|x| x.as_str()), json!([])).as_array().cloned().unwrap_or_default();
                    let values = Self::norm_values(&c, &flds, &whr)?;
                    let mut followers = vec![];
                    for f in c.get("followers").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(20) { followers.push(self.norm_recipient(f, &format!("{whr} (người theo dõi)")).await?); }
                    json!({"type_id": tid, "title": title, "values": values, "followers": followers,
                        "urgent": c.get("urgent") == Some(&json!(true)), "send": c.get("send") != Some(&json!(false))})
                }
                "workflow" => {
                    if !self.has_table("wf_jobs").await { return bad(&format!("{whr}: module Quy trình chưa cài đặt")); }
                    let op = val_str(c.get("op"));
                    if !WF_OPS.contains(&op.as_str()) { return bad(&format!("{whr}: chọn thao tác với phiếu quy trình")); }
                    let job = { let j = cs("job", 100).trim().to_string(); if j.is_empty() { "{{id}}".to_string() } else { j } };
                    let reason = cs("reason", 300);
                    if op == "fail" && reason.trim().is_empty() { return bad(&format!("{whr}: cần nhập lý do thất bại")); }
                    let asg = match c.get("assignee").filter(|x| x.get("kind").map_or(false, |k| !k.is_null())) { Some(x) => self.norm_recipient(x, &format!("{whr} (người xử lý bước sau)")).await?, None => Value::Null };
                    json!({"op": op, "job": job, "note": cs("note", 1000), "reason": reason, "assignee": asg})
                }
                "goal_checkin" => {
                    if !self.has_table("gl_key_results").await { return bad(&format!("{whr}: module Mục tiêu chưa cài đặt")); }
                    let kid = to_int(c.get("kr_id")).unwrap_or(0);
                    let kr = if kid > 0 { one(&self.db, "SELECT id, goal_id, title, auto_tasks FROM gl_key_results WHERE id = ? AND deleted_at IS NULL", &[P::I(kid)]).await } else { None };
                    let Some(kr) = kr else { return bad(&format!("{whr}: chọn kết quả then chốt")) };
                    if vi(&kr, "auto_tasks") != 0 { return bad(&format!("{whr}: kết quả then chốt này đang tự tính theo công việc gắn kèm, không nhận giá trị từ ngoài")); }
                    // Luật chạy dưới quyền người lưu luật ⇒ kiểm quyền ngay lúc lưu, đừng để đến lúc chạy mới hỏng.
                    let gsvc = crate::goals::GoalService::new(self.db.clone());
                    let duoc = match gsvc.get(vi(&kr, "goal_id")).await { Ok(Some(g)) => gsvc.can_checkin(user, &g).await, _ => false };
                    if !duoc { return forb(&format!("{whr}: bạn không có quyền check-in mục tiêu của kết quả then chốt này")); }
                    let conf = val_str(c.get("confidence"));
                    let conf = if conf.is_empty() { "on_track".to_string() } else { conf };
                    if !["on_track", "at_risk", "off_track"].contains(&conf.as_str()) { return bad(&format!("{whr}: mức tự tin không hợp lệ")); }
                    json!({"kr_id": kid, "value": cs("value", 60), "confidence": conf, "note": cs("note", 150)})
                }
                "create_record" => {
                    if !self.has_table("tbl_tables").await { return bad(&format!("{whr}: module Bảng dữ liệu chưa cài đặt")); }
                    let tid = to_int(c.get("table_id")).unwrap_or(0);
                    let tbl = if tid > 0 { one(&self.db, "SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await } else { None };
                    let can_edit = match &tbl { Some(t) => matches!(crate::tables_svc::role_of(&self.db, user, t).await, Some("manager") | Some("editor")), None => false };
                    if !can_edit { return forb(&format!("{whr}: bạn cần quyền Biên tập trên bảng dữ liệu đã chọn")); }
                    let cols = all(&self.db, "SELECT id, name, type, is_primary FROM tbl_columns WHERE table_id = ? AND deleted_at IS NULL", &[P::I(tid)]).await;
                    let mut values = vec![];
                    for v in c.get("values").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(100) {
                        let cid = to_int(v.get("col_id")).unwrap_or(0);
                        let Some(col) = cols.iter().find(|x| vi(x, "id") == cid) else { return bad(&format!("{whr}: cột không hợp lệ")) };
                        let ty = vs(col, "type");
                        if ty == "formula" || ty == "file" { return bad(&format!("{whr}: cột không hợp lệ")); }
                        let val = bstr(v.get("value"), 2000);
                        if !val.trim().is_empty() { values.push(json!({"col_id": cid, "value": val})); }
                    }
                    if let Some(p) = cols.iter().find(|x| vi(x, "is_primary") != 0) {
                        if !values.iter().any(|v| oi(v, "col_id") == Some(vi(p, "id"))) { return bad(&format!("{whr}: cần nhập giá trị cho cột \"{}\"", vs(p, "name"))); }
                    }
                    json!({"table_id": tid, "values": values})
                }
                "chat" => {
                    if !self.has_table("chat_members").await { return bad(&format!("{whr}: module Tin nhắn chưa cài đặt")); }
                    let cid = to_int(c.get("conversation_id")).unwrap_or(0);
                    if cid <= 0 || count(&self.db, "SELECT COUNT(*) FROM chat_members WHERE conversation_id = ? AND user_id = ?", &[P::I(cid), P::I(user.id)]).await == 0 {
                        return forb(&format!("{whr}: bạn phải là thành viên của kênh tin nhắn đã chọn"));
                    }
                    let body = cs("body", 4000).trim().to_string();
                    if body.is_empty() { return bad(&format!("{whr}: cần nhập nội dung tin nhắn")); }
                    let mut chat = json!({"conversation_id": cid, "body": body});
                    for k in ["card", "confirm"] {
                        if c.get(k) == Some(&json!(true)) { chat[k] = json!(true); }
                    }
                    chat
                }
                _ => {
                    let url = cs("url", 500).trim().to_string();
                    if !webhook_url_ok(&url) { return bad(&format!("{whr}: địa chỉ webhook không hợp lệ (http:// hoặc https://, không kèm tài khoản)")); }
                    if let Err(m) = webhook_host::check(&self.db, &url).await { return bad(&format!("{whr}: {m}")); }
                    let mut secret = cs("secret", 200).trim().to_string();
                    if secret.is_empty() {
                        if let Some(p) = existing.iter().find(|x| vs(x, "id") == id && vs(x, "type") == "webhook") { secret = vs(&p["config"], "secret"); }
                    }
                    if secret.is_empty() { secret = rand_hex(24); }
                    if secret.chars().count() < 16 { return bad(&format!("{whr}: khóa ký tối thiểu 16 ký tự")); }
                    let mut fields = vec![];
                    for f in c.get("fields").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().take(30) {
                        let k = bstr(f.get("key"), 40).trim().to_string();
                        if k.is_empty() || !k.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_') { return bad(&format!("{whr}: tên trường dữ liệu chỉ gồm chữ không dấu, số, dấu gạch dưới")); }
                        fields.push(json!({"key": k, "value": bstr(f.get("value"), 1000)}));
                    }
                    json!({"url": url, "secret": secret, "fields": fields})
                }
            };
            out.push(json!({"id": id, "type": t, "config": config}));
        }
        Ok(out)
    }
    /// Chuẩn hóa toàn bộ luật từ body. Trả (name, description, event, enabled?, template_key, conditions, actions).
    async fn norm_rule(&self, body: &Value, user: &User, existing: Option<&Value>) -> R<NormRule> {
        let name = bstr(body.get("name"), 200).trim().to_string();
        let event = val_str(body.get("event"));
        // Lỗi kèm `details` theo từng trường, cùng dạng `validate` của Node.
        let mut errors: Vec<(&str, &str)> = vec![];
        if name.is_empty() { errors.push(("name", "Tên luật là bắt buộc")); }
        if event.is_empty() { errors.push(("event", "Sự kiện là bắt buộc")); }
        else if event_of(&event).is_none() { errors.push(("event", "Sự kiện không hợp lệ")); }
        if let Some((_, first)) = errors.first() {
            let details: Map<String, Value> = errors.iter().map(|(k, m)| (k.to_string(), json!(m))).collect();
            return Err((StatusCode::BAD_REQUEST, Json(json!({"error": first, "details": details}))).into_response());
        }
        let enabled = body.get("enabled").and_then(|b| b.as_bool().or_else(|| b.as_i64().map(|i| i != 0)));
        let ex_actions = existing.map(Self::actions_of).unwrap_or_default();
        let timed = event.starts_with("schedule.");
        let schedule = if timed { Some(self.norm_schedule(&event, body.get("schedule").unwrap_or(&Value::Null), user).await?) } else { None };
        let actions = self.norm_actions(body.get("actions").unwrap_or(&Value::Null), user, &ex_actions).await?;
        // Luật theo lịch do cổng Rust chạy: chặn ngay hành động cổng này chưa làm được.
        if let Some(m) = actions.iter().filter(|_| timed).find_map(Self::unsupported) { return bad(&format!("Luật theo lịch: {m}")); }
        Ok(NormRule {
            schedule,
            name, description: bstr(body.get("description"), 1000), event, enabled,
            template_key: Some(bstr(body.get("template_key"), 60)).filter(|s| !s.is_empty()),
            conditions: Self::norm_conditions(&body.get("conditions").cloned().unwrap_or(json!({})))?,
            actions,
        })
    }
    async fn rule_out(&self, x: &Value) -> Value {
        let mut o = x.clone();
        let actions: Vec<Value> = Self::actions_of(x).into_iter().map(|mut a| {
            if vs(&a, "type") == "webhook" {
                let set = !vs(&a["config"], "secret").is_empty();
                if let Some(c) = a.get_mut("config").and_then(|c| c.as_object_mut()) { c.insert("secret".into(), json!("")); c.insert("secret_set".into(), json!(set)); }
            }
            a
        }).collect();
        o["enabled"] = json!(vi(x, "enabled") != 0);
        o["conditions"] = parse_json(x.get("conditions").and_then(|c| c.as_str()), json!({"match": "all", "groups": []}));
        o["actions"] = json!(actions);
        o["event_label"] = json!(event_label(&vs(x, "event")));
        // Chỉ luật theo lịch mới có khóa `schedule` (giữ nguyên dạng JSON cho luật sự kiện).
        if let Some(m) = o.as_object_mut() {
            match m.remove("schedule").and_then(|v| v.as_str().map(String::from)) {
                Some(v) if vs(x, "event").starts_with("schedule.") => { m.insert("schedule".into(), parse_json(Some(&v), Value::Null)); }
                _ => {}
            }
        }
        o["run_as_name"] = match oi(x, "run_as") { Some(id) => json!(self.user_name(id).await), None => Value::Null };
        o
    }
    async fn save_schedule(&self, id: i64, cfg: Option<&Value>) -> R<()> {
        run(&self.db, "UPDATE auto_rules SET schedule = ? WHERE id = ?", &[cfg.map_or(P::N, |v| P::S(v.to_string())), P::I(id)]).await?;
        Ok(())
    }
    async fn load_rule(&self, id: i64) -> R<Value> {
        match one(&self.db, "SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await { Some(x) => Ok(x), None => nf("Không tìm thấy luật") }
    }
}
pub struct NormRule {
    schedule: Option<Value>,
    name: String,
    description: String,
    event: String,
    enabled: Option<bool>,
    template_key: Option<String>,
    conditions: Value,
    actions: Vec<Value>,
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// ROUTES  /api/automation/*   (MỌI route: per-request `automation.manage`)
// ══════════════════════════════════════════════════════════════════════════════════════════════
type Svc = Extension<AutomationService>;
type Q = Query<HashMap<String, String>>;

async fn meta(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>) -> Out {
    need(&u)?;
    let mut events = vec![];
    for e in EVENTS {
        let o = object_for(e.0).filter(|o| !o.table.is_empty());
        events.push(json!({"name": e.0, "label": e.1, "group": e.2, "fields": e.3, "object": o.map(|o| json!({"label": o.label, "fields": o.fields}))}));
    }
    let conversations: Vec<Value> = if s.has_table("chat_members").await {
        all(&s.db, "SELECT c.id, c.name FROM chat_members mb JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL WHERE mb.user_id = ? AND c.kind = 'group' ORDER BY c.name", &[P::I(u.id)]).await
    } else { vec![] };
    let mut tables = vec![];
    if s.has_table("tbl_tables").await {
        for t in all(&s.db, "SELECT * FROM tbl_tables WHERE deleted_at IS NULL ORDER BY name", &[]).await {
            if matches!(crate::tables_svc::role_of(&s.db, &u, &t).await, Some("manager") | Some("editor")) { tables.push(json!({"id": vi(&t, "id"), "name": vs(&t, "name")})); }
        }
    }
    let ops: Map<String, Value> = OPS.iter().map(|o| (o.0.to_string(), json!(o.1))).collect();
    let acts: Map<String, Value> = ACTIONS.iter().map(|o| (o.0.to_string(), json!(o.1))).collect();
    js(json!({
        "events": events, "ops": ops, "actions": acts, "max_depth": MAX_DEPTH,
        "roles": all(&s.db, "SELECT code, name FROM roles ORDER BY id", &[]).await,
        "conversations": conversations, "tables": tables,
        "has": {"tasks": s.has_table("tasks").await, "workflow": s.has_table("wf_jobs").await, "chat": s.has_table("chat_members").await, "tables": s.has_table("tbl_tables").await, "can_task": u.can("tasks.create")},
        // Bộ nghe sự kiện nằm ở Node (onAny); sự kiện phát từ Rust tới được đó qua cầu nối
        "listen_mode": if st.events.is_enabled() { "onAny" } else { "none" },
    }))
}

/// Sự kiện theo lịch + bảng có cột ngày người dùng được xem (tách khỏi `/meta` để giữ khớp bản Node).
async fn schedule_meta(AuthUser(u): AuthUser, Extension(s): Svc) -> Out {
    need(&u)?;
    let events: Vec<Value> = schedule::EVENTS.iter().map(|e| json!({"name": e.0, "label": e.1, "group": e.2, "fields": e.3, "object": Value::Null})).collect();
    let mut tables = vec![];
    if s.has_table("tbl_tables").await {
        for t in all(&s.db, "SELECT * FROM tbl_tables WHERE deleted_at IS NULL ORDER BY name", &[]).await {
            if crate::tables_svc::role_of(&s.db, &u, &t).await.is_none() { continue; }
            let cols = all(&s.db, "SELECT id, name FROM tbl_columns WHERE table_id = ? AND type = 'date' AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(vi(&t, "id"))]).await;
            if !cols.is_empty() { tables.push(json!({"id": vi(&t, "id"), "name": vs(&t, "name"), "columns": cols})); }
        }
    }
    js(json!({"events": events, "tables": tables}))
}

async fn more_templates(AuthUser(u): AuthUser) -> Out {
    need(&u)?;
    js(json!(templates_more::list()))
}
/// Dòng 534 — `GET /api/automation/templates-apps`: bộ kịch bản LIÊN ỨNG DỤNG dựng sẵn (ký số, văn bản
/// đi, đơn công dân, bồi thường, họp, công việc, quy trình, đề xuất trả lại). Để riêng khỏi hai danh sách
/// kia: `/templates` giữ đúng bản Node, `/templates-more` là mẫu theo lịch.
async fn app_templates(AuthUser(u): AuthUser) -> Out {
    need(&u)?;
    js(json!(templates_more::list_lien_ung_dung()))
}
/// Phòng nhận mẫu "văn bản đến khẩn": mã ở `automation.config.office_dept_code`, mặc định HCTH.
/// Vế thứ hai là tên phòng để thay vào lời mẫu, chỉ có khi cơ quan đã đổi mã.
async fn phong_dau_moi(db: &SqlitePool) -> (Option<Value>, Option<String>) {
    let cfg = platform_core::cau_hinh::doc_khoa(db, "automation.config").await;
    let mac_dinh = platform_core::cau_hinh::MA_PHONG_TL_MAC_DINH;
    let ma = cfg["office_dept_code"].as_str().map(str::trim).filter(|x| !x.is_empty()).unwrap_or(mac_dinh);
    let phong = one(db, "SELECT id, name FROM departments WHERE code = ? AND deleted_at IS NULL", &[P::S(ma.into())]).await;
    let ten = phong.as_ref().filter(|_| ma != mac_dinh).map(|d| vs(d, "name"));
    (phong, ten)
}

async fn templates(AuthUser(u): AuthUser, Extension(s): Svc) -> Out {
    need(&u)?;
    let dept = |code: &'static str| { let db = s.db.clone(); async move { one(&db, "SELECT id, name FROM departments WHERE code = ? AND deleted_at IS NULL", &[P::S(code.into())]).await } };
    let khtc = dept("KHTC").await;
    let (hcth, ten_phong) = phong_dau_moi(&s.db).await;
    let phong = platform_core::cau_hinh::phong_hc(&s.db).await;
    let ten_phong = ten_phong.or_else(|| Some(phong.clone()).filter(|p| p != platform_core::cau_hinh::PHONG_HC_MAC_DINH));
    let tieu_de_khan = format!("Văn bản đến khẩn thì báo {}", ten_phong.as_deref().unwrap_or("Phòng Hành chính – Tổng hợp"));
    let mo_ta_khan = format!("Khi tiếp nhận văn bản đến có độ khẩn, gửi thông báo cho trưởng {} để kịp trình xử lý.", ten_phong.as_deref().unwrap_or(&phong));
    let khtc_assignee = khtc.map_or(json!({"kind": "var", "field": "actor_id"}), |d| json!({"kind": "dept", "id": vi(&d, "id"), "scope": "head"}));
    let hcth_rcpt = hcth.map_or(json!([{"kind": "role", "code": "clerk"}]), |d| json!([{"kind": "dept", "id": vi(&d, "id"), "scope": "head"}]));
    let cond = |items: Value| json!({"match": "all", "groups": [{"match": "any", "items": items}]});
    js(json!([
        {"key": "request_purchase_task", "title": "Đề xuất Mua sắm được duyệt thì giao việc cho Phòng Kế hoạch – Tài chính",
         "description": "Khi một đề xuất loại \"Mua sắm\" được duyệt xong, tự tạo công việc cho trưởng bộ phận kế hoạch – tài chính thực hiện mua sắm, hạn 5 ngày làm việc.",
         "rule": {"name": "Giao việc mua sắm sau khi đề xuất được duyệt", "event": "request.approved",
            "conditions": cond(json!([{"source": "payload", "field": "type_name", "op": "contains", "value": "Mua sắm"}, {"source": "object", "field": "type_name", "op": "contains", "value": "Mua sắm"}])),
            "actions": [{"type": "create_task", "config": {"title": "Thực hiện mua sắm theo đề xuất {{code}}: {{title}}",
                "description": "Công việc tạo tự động khi đề xuất {{code}} được duyệt. Xem đề xuất tại {{link}}.", "assignee": khtc_assignee,
                "due": {"kind": "days", "days": 5}, "priority": "normal", "followers": [{"kind": "var", "field": "requester_id"}]}}]}},
        {"key": "workflow_failed_notify", "title": "Phiếu quy trình thất bại thì báo người phụ trách phòng",
         "description": "Khi phiếu quy trình bị đánh dấu thất bại, gửi thông báo cho trưởng phòng của người tạo phiếu và người tạo phiếu.",
         "rule": {"name": "Báo trưởng phòng khi phiếu quy trình thất bại", "event": "workflow.failed", "conditions": {"match": "all", "groups": []},
            "actions": [{"type": "notify", "config": {"recipients": [{"kind": "var_head", "field": "obj.created_by"}, {"kind": "var", "field": "obj.created_by"}],
                "title": "Phiếu {{obj.code}} thất bại: {{title}}", "body": "Lý do: {{obj.fail_reason}}. Đề nghị xem xét, chỉ đạo xử lý.", "link": ""}}]}},
        {"key": "incoming_urgent_notify", "title": tieu_de_khan,
         "description": mo_ta_khan,
         "rule": {"name": "Báo văn bản đến khẩn", "event": "docs.incoming.created",
            "conditions": cond(json!([{"source": "object", "field": "urgency", "op": "neq", "value": "normal"}, {"source": "payload", "field": "urgency", "op": "contains", "value": "urgent"}, {"source": "payload", "field": "urgency", "op": "eq", "value": "flash"}])),
            "actions": [{"type": "notify", "config": {"recipients": hcth_rcpt, "title": "Văn bản đến khẩn: {{title}}", "body": "Số đến {{obj.number}}, nơi gửi {{obj.issuer}}.", "link": ""}}]}},
        {"key": "form_record_task", "title": "Có phản hồi biểu mẫu công khai thì giao việc xử lý",
         "description": "Khi bảng dữ liệu nhận bản ghi mới từ biểu mẫu công khai, tạo công việc cho người được chọn xem xét, phản hồi trong 3 ngày làm việc.",
         "rule": {"name": "Giao xử lý phản hồi biểu mẫu", "event": "tables.record.created",
            "conditions": {"match": "all", "groups": [{"match": "all", "items": [{"source": "payload", "field": "source", "op": "eq", "value": "form"}]}]},
            "actions": [{"type": "create_task", "config": {"title": "Xem xét phản hồi biểu mẫu: {{title}}", "description": "Bảng {{table_name}}. Mở bản ghi: {{link}}",
                "assignee": {"kind": "user", "id": null}, "due": {"kind": "days", "days": 3}, "priority": "normal", "followers": []}}]}},
        {"key": "timeoff_chat", "title": "Đơn nghỉ phép được duyệt thì nhắn vào kênh của phòng",
         "description": "Khi đơn nghỉ phép được duyệt, gửi tin vào kênh Tin nhắn được chọn để các đồng nghiệp biết, chủ động bố trí công việc.",
         "rule": {"name": "Thông báo lịch nghỉ vào kênh phòng", "event": "timeoff.approved", "conditions": {"match": "all", "groups": []},
            "actions": [{"type": "chat", "config": {"conversation_id": null, "body": "{{user_id|name}} nghỉ từ {{from_date|date}} đến {{to_date|date}}."}}]}},
        {"key": "request_rejected_webhook", "title": "Đề xuất bị từ chối thì gửi webhook sang hệ thống khác",
         "description": "Ví dụ tích hợp: gửi dữ liệu sự kiện (đã rút gọn, không có nội dung nhạy cảm) tới địa chỉ webhook, có chữ ký HMAC-SHA256.",
         "rule": {"name": "Webhook đề xuất bị từ chối", "event": "request.rejected", "conditions": {"match": "all", "groups": []},
            "actions": [{"type": "webhook", "config": {"url": "https://", "secret": "", "fields": [{"key": "ma_de_xuat", "value": "{{code}}"}]}}]}}
    ]))
}

async fn sample(AuthUser(u): AuthUser, Extension(s): Svc, Query(q): Q) -> Out {
    need(&u)?;
    let ev = q.get("event").cloned().unwrap_or_default();
    if event_of(&ev).is_none() { return bad("Sự kiện không hợp lệ"); }
    const MAP: &[(&str, &str, &str)] = &[
        ("task.", "tasks", "SELECT id, title, assignee_id, assigner_id, department_id, priority, status, due_date FROM tasks WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("request.", "req_requests", "SELECT id, code, title, type_id, type_name, requester_id, department_id, status FROM req_requests WHERE deleted_at IS NULL AND status <> 'draft' ORDER BY id DESC LIMIT 1"),
        ("workflow.", "wf_jobs", "SELECT id, code, title, template_id, status, created_by, assignee_id FROM wf_jobs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("docs.incoming.", "doc_incoming", "SELECT id, number, symbol, issuer, summary AS title, urgency FROM doc_incoming WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("docs.outgoing.", "doc_outgoing", "SELECT id, number, symbol, summary AS title FROM doc_outgoing WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("esign.", "esign_docs", "SELECT id, code, title FROM esign_docs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("timeoff.", "to_requests", "SELECT id, user_id, type_name, from_date, to_date, days FROM to_requests WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("meeting.", "mt_meetings", "SELECT id, title, start_at, end_at, chair_id FROM mt_meetings WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1"),
        ("tables.record.", "tbl_records", "SELECT r.id, r.label AS title, r.table_id, t.name AS table_name, r.source FROM tbl_records r JOIN tbl_tables t ON t.id = r.table_id WHERE r.deleted_at IS NULL ORDER BY r.id DESC LIMIT 1"),
    ];
    let mut row: Option<Value> = None;
    if let Some(m) = MAP.iter().find(|m| ev.starts_with(m.0)) {
        if s.has_table(m.1).await { row = one(&s.db, m.2, &[]).await; }
    }
    let mut out = Map::new();
    out.insert("id".into(), json!(row.as_ref().map_or(1, |r| vi(r, "id").max(1))));
    out.insert("type".into(), json!(ev.rsplit_once('.').map_or("", |x| x.0)));
    out.insert("title".into(), json!(row.as_ref().map(|r| vs(r, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| "Dữ liệu mẫu".into())));
    out.insert("actor_id".into(), json!(u.id));
    if let Some(Value::Object(r)) = row { for (k, v) in r { out.insert(k, v); } }
    if ev == "task.status" { out.insert("from".into(), json!("doing")); out.insert("to".into(), json!("done")); }
    if ev == "tables.record.created" && out.get("source").map_or(true, |v| v.is_null() || v == "") { out.insert("source".into(), json!("app")); }
    js(Value::Object(sanitize(&Value::Object(out))))
}

async fn list_rules(AuthUser(u): AuthUser, Extension(s): Svc, Query(q): Q) -> Out {
    need(&u)?;
    let qq = unaccent(q.get("q").map(|x| x.trim()).unwrap_or(""));
    let mut out = vec![];
    for x in all(&s.db, "SELECT * FROM auto_rules WHERE deleted_at IS NULL ORDER BY enabled DESC, id DESC", &[]).await {
        let o = s.rule_out(&x).await;
        if !qq.is_empty() && !unaccent(&format!("{} {} {}", vs(&o, "name"), vs(&o, "description"), vs(&o, "event_label"))).contains(&qq) { continue; }
        if q.get("event").map_or(false, |e| !e.is_empty() && *e != vs(&o, "event")) { continue; }
        if let Some(e) = q.get("enabled").filter(|e| !e.is_empty()) { if *e != vi(&x, "enabled").to_string() { continue; } }
        out.push(o);
    }
    js(json!(out))
}

async fn create_rule(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?; need(&u)?;
    let d = s.norm_rule(&b, &u, None).await?;
    if count(&s.db, "SELECT COUNT(*) FROM auto_rules WHERE deleted_at IS NULL", &[]).await >= 500 { return bad("Tối đa 500 luật"); }
    let t = now();
    let id = insert_id(&s.db, "INSERT INTO auto_rules (name, description, event, conditions, actions, enabled, run_as, template_key, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::S(d.name.clone()), if d.description.is_empty() { P::N } else { P::S(d.description.clone()) }, P::S(d.event.clone()), P::S(d.conditions.to_string()), P::S(json!(d.actions).to_string()),
          P::I(if d.enabled == Some(false) { 0 } else { 1 }), P::I(u.id), d.template_key.clone().map_or(P::N, P::S), P::I(u.id), P::I(u.id), P::S(t.clone()), P::S(t)]).await?;
    s.save_schedule(id, d.schedule.as_ref()).await?;
    s.audit(u.id, "automation.rule.create", id, &format!("Tạo luật tự động: {}", d.name), Some(json!({"event": d.event, "actions": d.actions.iter().map(|a| vs(a, "type")).collect::<Vec<_>>()}))).await;
    st.events.emit("automation.rule.created", json!({"id": id, "type": "automation_rule", "actor_id": u.id}));
    js(json!({"id": id}))
}

async fn get_rule(AuthUser(u): AuthUser, Extension(s): Svc, Path(id): Path<i64>) -> Out {
    need(&u)?;
    let x = s.load_rule(id).await?;
    let mut o = s.rule_out(&x).await;
    for (k, f) in [("created_by_name", "created_by"), ("updated_by_name", "updated_by")] {
        o[k] = match oi(&x, f) { Some(i) => json!(s.user_name(i).await), None => Value::Null };
    }
    let ra = s.run_as_user(&x).await;
    o["run_as_ok"] = json!(ra.is_ok());
    o["run_as_error"] = ra.err().map_or(Value::Null, |e| json!(e));
    js(o)
}

async fn update_rule(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?; need(&u)?;
    let x = s.load_rule(id).await?;
    let d = s.norm_rule(&b, &u, Some(&x)).await?;
    let enabled = d.enabled.map_or(vi(&x, "enabled"), |e| e as i64);
    run(&s.db, "UPDATE auto_rules SET name = ?, description = ?, event = ?, conditions = ?, actions = ?, enabled = ?, run_as = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        &[P::S(d.name.clone()), if d.description.is_empty() { P::N } else { P::S(d.description.clone()) }, P::S(d.event.clone()), P::S(d.conditions.to_string()), P::S(json!(d.actions).to_string()),
          P::I(enabled), P::I(u.id), P::I(u.id), P::S(now()), P::I(id)]).await?;
    s.save_schedule(id, d.schedule.as_ref()).await?;
    let chg = if oi(&x, "run_as") != Some(u.id) { " (đổi người chạy luật)" } else { "" };
    s.audit(u.id, "automation.rule.update", id, &format!("Sửa luật tự động: {}{chg}", d.name), Some(json!({"event": d.event, "actions": d.actions.iter().map(|a| vs(a, "type")).collect::<Vec<_>>()}))).await;
    st.events.emit("automation.rule.updated", json!({"id": id, "type": "automation_rule", "actor_id": u.id}));
    js(json!({"ok": true}))
}

async fn toggle_rule(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?; need(&u)?;
    let x = s.load_rule(id).await?;
    let b = body.map(|j| j.0).unwrap_or(json!({}));
    let enabled = match b.get("enabled") { Some(v) if !v.is_null() => v.as_bool().unwrap_or_else(|| v.as_i64().map_or(!val_str(Some(v)).is_empty(), |i| i != 0)), _ => vi(&x, "enabled") == 0 };
    if enabled { if let Err(m) = s.run_as_user(&x).await { return bad(&format!("{m}. Hãy mở luật, kiểm tra rồi lưu lại để chạy dưới danh nghĩa của bạn.")); } }
    run(&s.db, "UPDATE auto_rules SET enabled = ?, updated_at = ? WHERE id = ?", &[P::I(enabled as i64), P::S(now()), P::I(id)]).await?;
    s.audit(u.id, if enabled { "automation.rule.enable" } else { "automation.rule.disable" }, id, &format!("{} luật tự động: {}", if enabled { "Bật" } else { "Tắt" }, vs(&x, "name")), None).await;
    st.events.emit("automation.rule.updated", json!({"id": id, "type": "automation_rule", "actor_id": u.id}));
    js(json!({"ok": true, "enabled": enabled}))
}

async fn duplicate_rule(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?; need(&u)?;
    let x = s.load_rule(id).await?;
    // Luật mới chạy dưới danh nghĩa người nhân bản ⇒ kiểm lại từng hành động với quyền của họ; luôn tắt để xem lại
    let src: Vec<Value> = Self_actions(&x).into_iter().map(|mut a| { if let Some(o) = a.as_object_mut() { o.remove("id"); } a }).collect();
    let actions = s.norm_actions(&json!(src), &u, &[]).await?;
    let t = now();
    let nid = insert_id(&s.db, "INSERT INTO auto_rules (name, description, event, conditions, actions, enabled, run_as, template_key, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)",
        &[P::S(cut(&format!("{} (bản sao)", vs(&x, "name")), 200)), x.get("description").and_then(|d| d.as_str()).map_or(P::N, |d| P::S(d.into())), P::S(vs(&x, "event")), P::S(vs(&x, "conditions")), P::S(json!(actions).to_string()),
          P::I(u.id), x.get("template_key").and_then(|d| d.as_str()).map_or(P::N, |d| P::S(d.into())), P::I(u.id), P::I(u.id), P::S(t.clone()), P::S(t)]).await?;
    s.save_schedule(nid, x.get("schedule").and_then(|v| v.as_str()).map(|v| parse_json(Some(v), Value::Null)).as_ref()).await?;
    s.audit(u.id, "automation.rule.duplicate", nid, &format!("Nhân bản luật tự động: {}", vs(&x, "name")), None).await;
    st.events.emit("automation.rule.created", json!({"id": nid, "type": "automation_rule", "actor_id": u.id}));
    js(json!({"id": nid}))
}
#[allow(non_snake_case)]
fn Self_actions(x: &Value) -> Vec<Value> {
    AutomationService::actions_of(x)
}

async fn delete_rule(AuthUser(u): AuthUser, Extension(s): Svc, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?; need(&u)?;
    let x = s.load_rule(id).await?;
    run(&s.db, "UPDATE auto_rules SET deleted_at = ?, enabled = 0 WHERE id = ?", &[P::S(now()), P::I(id)]).await?;
    s.audit(u.id, "automation.rule.delete", id, &format!("Xóa luật tự động: {}", vs(&x, "name")), None).await;
    st.events.emit("automation.rule.deleted", json!({"id": id, "type": "automation_rule", "actor_id": u.id}));
    js(json!({"ok": true}))
}

async fn rule_secret(AuthUser(u): AuthUser, Extension(s): Svc, Path(id): Path<i64>, Query(q): Q) -> Out {
    need(&u)?;
    let x = s.load_rule(id).await?;
    let want = q.get("action").cloned().unwrap_or_default();
    let Some(a) = Self_actions(&x).into_iter().find(|y| vs(y, "id") == want && vs(y, "type") == "webhook") else { return nf("Không tìm thấy hành động webhook") };
    s.audit(u.id, "automation.rule.secret", id, &format!("Xem khóa ký webhook của luật: {}", vs(&x, "name")), None).await;
    js(json!({"secret": a["config"]["secret"]}))
}

async fn test_unsaved(AuthUser(u): AuthUser, Extension(s): Svc, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?; need(&u)?;
    let d = s.norm_rule(b.get("rule").unwrap_or(&json!({})), &u, None).await?;
    let rule = json!({"id": 0, "name": d.name, "event": d.event, "run_as": u.id, "conditions": d.conditions.to_string(), "actions": json!(d.actions).to_string()});
    js(s.test(&rule, &d.event, b.get("payload").unwrap_or(&json!({})), &u, false).await?)
}

async fn test_saved(AuthUser(u): AuthUser, Extension(s): Svc, Path(id): Path<i64>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?; need(&u)?;
    let x = s.load_rule(id).await?;
    let b = body.map(|j| j.0).unwrap_or(json!({}));
    let exec = b.get("execute").map_or(false, |e| e == &json!(true) || e == &json!(1));
    let out = s.test(&x, &vs(&x, "event"), b.get("payload").unwrap_or(&json!({})), &u, exec).await?;
    if exec { s.audit(u.id, "automation.rule.run", id, &format!("Chạy thủ công luật tự động: {}", vs(&x, "name")), None).await; }
    js(out)
}

async fn list_runs(AuthUser(u): AuthUser, Extension(s): Svc, Query(q): Q) -> Out {
    need(&u)?;
    let mut base = vec!["1=1".to_string()];
    let mut bp: Vec<P> = vec![];
    if let Some(r) = q.get("rule_id").and_then(|x| x.parse::<i64>().ok()) { base.push("x.rule_id = ?".into()); bp.push(P::I(r)); }
    if let Some(e) = q.get("event").filter(|e| !e.is_empty()) { base.push("x.event = ?".into()); bp.push(P::S(e.clone())); }
    if let Some(f) = q.get("from").filter(|e| !e.is_empty()) { base.push("x.started_at >= ?".into()); bp.push(P::S(format!("{} 00:00:00", cut(f, 10)))); }
    if let Some(t) = q.get("to").filter(|e| !e.is_empty()) { base.push("x.started_at <= ?".into()); bp.push(P::S(format!("{} 23:59:59", cut(t, 10)))); }
    let mut wh = base.clone();
    let mut params = bp.clone();
    if let Some(st) = q.get("status").filter(|e| !e.is_empty()) { wh.push("x.status = ?".into()); params.push(P::S(st.clone())); }
    let size = q.get("size").and_then(|x| x.parse::<i64>().ok()).unwrap_or(30).clamp(1, 200);
    let page = q.get("page").and_then(|x| x.parse::<i64>().ok()).unwrap_or(1).max(1);
    let total = count(&s.db, &format!("SELECT COUNT(*) FROM auto_runs x WHERE {}", wh.join(" AND ")), &params).await;
    let mut p2 = params.clone();
    p2.push(P::I(size)); p2.push(P::I((page - 1) * size));
    let mut rows = all(&s.db, &format!("SELECT x.id, x.rule_id, x.rule_name, x.event, x.depth, x.status, x.reason, x.trigger, x.retry_of, x.retried_at, x.started_at, x.finished_at, x.duration_ms, u.full_name AS run_as_name \
        FROM auto_runs x LEFT JOIN users u ON u.id = x.run_as WHERE {} ORDER BY x.id DESC LIMIT ? OFFSET ?", wh.join(" AND ")), &p2).await;
    for r in rows.iter_mut() { r["event_label"] = json!(event_label(&vs(r, "event"))); }
    let mut counts = Map::new();
    for c in all(&s.db, &format!("SELECT status, COUNT(*) AS n FROM auto_runs x WHERE {} GROUP BY status", base.join(" AND ")), &bp).await { counts.insert(vs(&c, "status"), json!(vi(&c, "n"))); }
    js(json!({"total": total, "page": page, "size": size, "rows": rows, "counts": counts}))
}

async fn get_run(AuthUser(u): AuthUser, Extension(s): Svc, Path(rid): Path<i64>) -> Out {
    need(&u)?;
    let Some(mut x) = one(&s.db, "SELECT x.*, u.full_name AS run_as_name, tb.full_name AS triggered_by_name FROM auto_runs x LEFT JOIN users u ON u.id = x.run_as LEFT JOIN users tb ON tb.id = x.triggered_by WHERE x.id = ?", &[P::I(rid)]).await else { return nf("Không tìm thấy lần chạy") };
    let retries = all(&s.db, "SELECT id, status, started_at FROM auto_runs WHERE retry_of = ? ORDER BY id", &[P::I(rid)]).await;
    let chain: Vec<i64> = parse_json(x.get("chain").and_then(|c| c.as_str()), json!([])).as_array().map(|a| a.iter().filter_map(|v| v.as_i64()).collect()).unwrap_or_default();
    let mut names = vec![];
    for c in &chain { names.push(one(&s.db, "SELECT name FROM auto_rules WHERE id = ?", &[P::I(*c)]).await.map_or(format!("#{c}"), |r| vs(&r, "name"))); }
    x["payload"] = parse_json(x.get("payload").and_then(|c| c.as_str()), json!({}));
    x["chain"] = json!(chain);
    x["results"] = parse_json(x.get("results").and_then(|c| c.as_str()), json!([]));
    // Dòng 579 — NHẬT KÝ TỪNG BƯỚC đọc được: thêm nhãn tiếng Việt cho kiểu hành động, đánh số bước từ 1
    // (giao diện hiển thị “Bước 1” chứ không phải “index 0”), và một dòng tóm tắt nói ngay bước nào chậm
    // nhất, bước nào lỗi. Không thêm bảng mới: mọi thứ đã nằm trong `results`, chỉ là trước đây trả ra thô.
    let mut cham: Option<(i64, i64)> = None; // (số bước, mili giây)
    let (mut so_buoc, mut so_loi, mut tong_ms) = (0i64, 0i64, 0i64);
    if let Some(ds) = x["results"].as_array_mut() {
        for r in ds.iter_mut() {
            let t = vs(r, "type");
            let i = oi(r, "index").unwrap_or(0);
            let ms = oi(r, "ms").unwrap_or(0);
            if let Some(o) = r.as_object_mut() {
                o.insert("type_label".into(), json!(action_label(&t)));
                o.insert("step_no".into(), json!(i + 1));
            }
            if r.get("skipped").is_some() { continue; }
            so_buoc += 1;
            tong_ms += ms;
            if r["ok"].as_bool() != Some(true) { so_loi += 1; }
            if cham.map_or(true, |(_, m)| ms > m) { cham = Some((i + 1, ms)); }
        }
    }
    x["steps_summary"] = json!({
        "steps": so_buoc, "failed": so_loi, "sum_ms": tong_ms,
        "slowest_step": cham.map(|(n, _)| n), "slowest_ms": cham.map(|(_, m)| m),
    });
    x["retries"] = json!(retries);
    x["event_label"] = json!(event_label(&vs(&x, "event")));
    x["chain_names"] = json!(names);
    x["rule_exists"] = json!(count(&s.db, "SELECT COUNT(*) FROM auto_rules WHERE id = ? AND deleted_at IS NULL", &[P::I(vi(&x, "rule_id"))]).await > 0);
    js(x)
}

async fn retry_run(AuthUser(u): AuthUser, Extension(s): Svc, Path(rid): Path<i64>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?; need(&u)?;
    let Some(x) = one(&s.db, "SELECT * FROM auto_runs WHERE id = ?", &[P::I(rid)]).await else { return nf("Không tìm thấy lần chạy") };
    let out = s.retry(&x, &u, body.as_ref().and_then(|b| b.0.get("step")).and_then(Value::as_i64)).await?;
    s.audit(u.id, "automation.run.retry", vi(&x, "rule_id"), &format!("Chạy lại luật tự động “{}” (lần chạy #{rid})", vs(&x, "rule_name")), None).await;
    js(out)
}

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/automation/meta", get(meta))
        .route("/api/automation/schedule-meta", get(schedule_meta))
        .route("/api/automation/templates", get(templates))
        .route("/api/automation/templates-more", get(more_templates))
        .route("/api/automation/templates-apps", get(app_templates))
        .route("/api/automation/sample", get(sample))
        .route("/api/automation/test", post(test_unsaved))
        .route("/api/automation/rules", get(list_rules).post(create_rule))
        .route("/api/automation/rules/{id}", get(get_rule).put(update_rule).delete(delete_rule))
        .route("/api/automation/rules/{id}/toggle", post(toggle_rule))
        .route("/api/automation/rules/{id}/duplicate", post(duplicate_rule))
        .route("/api/automation/rules/{id}/secret", get(rule_secret))
        .route("/api/automation/rules/{id}/test", post(test_saved))
        .route("/api/automation/runs", get(list_runs))
        .route("/api/automation/runs/{runId}", get(get_run))
        .route("/api/automation/runs/{runId}/retry", post(retry_run))
        .route("/api/automation/rules/{id}/hook", post(hooks::create))
        .route("/api/public/automation/hooks/{id}", post(hooks::receive))
}
pub fn routes_with(svc: AutomationService) -> Router<crate::AppState> {
    routes().layer(Extension(svc))
}

/// Xóa nhật ký thực thi cũ hơn `automation.log_days` (mặc định 180, tối thiểu 30). Nền gọi mỗi ngày (~03:20).
pub async fn purge_old_runs(db: &SqlitePool) -> u64 {
    let days = one(db, "SELECT value FROM settings WHERE key = 'automation.log_days'", &[]).await
        .and_then(|r| vs(&r, "value").trim().trim_matches('"').parse::<i64>().ok()).unwrap_or(180).max(30);
    let cutoff = crate::meetings::add_days(&today(), -days);
    run(db, "DELETE FROM auto_runs WHERE started_at < ?", &[P::S(format!("{cutoff} 00:00:00"))]).await.unwrap_or(0)
}

/// Quyền `automation.manage` (mặc định chỉ admin `*`; Node cũng không gán vai trò nào) — chỉ khai báo quyền.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'automation', 'Quản lý liên kết tự động')").bind(PERM).execute(db).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_drops_sensitive_and_flattens() {
        let p = sanitize(&json!({"id": 5, "password": "x", "api_token": "t", "task": {"id": 9, "title": "A", "salary": 1, "data": {"a": 1}}, "user": {"id": 3, "full_name": "B"}}));
        assert!(!p.contains_key("password") && !p.contains_key("api_token") && !p.contains_key("task.salary") && !p.contains_key("task.data"));
        assert_eq!(p["task.id"], json!(9));
        assert_eq!(p["actor_id"], json!(3));
        assert_eq!(p["title"], json!("A"));
    }
    #[test]
    fn compare_ops() {
        assert!(compare("eq", Some(&json!("10")), &json!(10)));
        assert!(compare("contains", Some(&json!("Mua sắm vật tư")), &json!("mua sam")));
        assert!(compare("gt", Some(&json!("2026-05-02")), &json!("2026-05-01")));
        assert!(!compare("gt", Some(&json!("abc")), &json!("1")));
        assert!(compare("empty", None, &json!("")));
        assert!(compare("eq", Some(&json!(["a", "b"])), &json!("b")));
        assert!(compare("not_contains", Some(&json!("abc")), &json!("zzz")));
    }
    #[test]
    fn conditions_and_groups() {
        let mut payload = Map::new();
        payload.insert("type_name".into(), json!("Mua sắm"));
        let sc = Scope { payload, obj: None, event: "request.approved".into(), rule_id: 1, rule_name: "r".into(), link: String::new(), actor_name: String::new() };
        let c = json!({"match": "all", "groups": [{"match": "any", "items": [
            {"source": "payload", "field": "type_name", "op": "contains", "value": "mua sam"},
            {"source": "object", "field": "x", "op": "eq", "value": "1"}]}]});
        let (m, d) = eval_conditions(&c, &sc);
        assert!(m);
        assert_eq!(d.len(), 2);
        assert_eq!(d[1]["ok"], json!(false)); // đối tượng không đọc được ⇒ không khớp
        assert!(eval_conditions(&json!({"groups": []}), &sc).0);
    }
    #[test]
    fn webhook_url_rules() {
        assert!(webhook_url_ok("https://example.com/hook?a=1"));
        assert!(!webhook_url_ok("ftp://example.com"));
        assert!(!webhook_url_ok("https://user:pw@example.com"));
        assert!(!webhook_url_ok("https://"));
    }
    #[test]
    fn norm_conditions_limits() {
        assert!(AutomationService::norm_conditions(&json!({"groups": [{"items": [{"field": "a", "op": "bogus"}]}]})).is_err());
        assert!(AutomationService::norm_conditions(&json!({"groups": [{"items": [{"field": "a", "op": "contains", "value": " "}]}]})).is_err());
        let ok = AutomationService::norm_conditions(&json!({"groups": [{"items": [{"field": "obj.a", "op": "empty", "source": "object"}]}]})).unwrap();
        assert_eq!(ok["groups"][0]["items"][0]["field"], json!("a"));
    }
    #[test]
    fn hmac_and_due() {
        // RFC 4231, ca thử 2
        assert_eq!(hmac_sha256_hex(b"Jefe", b"what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
        assert_eq!(parse_due("2026-05-02 08:00").as_deref(), Some("2026-05-02"));
        assert_eq!(parse_due("2/5/2026").as_deref(), Some("2026-05-02"));
        assert_eq!(parse_due("mai"), None);
    }
    #[test]
    fn unsupported_actions() {
        assert!(AutomationService::unsupported(&json!({"type": "chat"})).is_none());
        // `workflow` chạy thật ở bản Rust từ `ac46f23` — không còn bị từ chối nữa.
        assert!(AutomationService::unsupported(&json!({"type": "workflow"})).is_none());
        // TLS da bat nen `webhook` https chay that duoc — doi tu is_some() sang is_none().
        assert!(AutomationService::unsupported(&json!({"type": "webhook", "config": {"url": "https://a.test"}})).is_none());
        // Hai hành động TẠO: chạy thật được ở bản Rust.
        assert!(AutomationService::unsupported(&json!({"type": "create_workflow_job"})).is_none());
        assert!(AutomationService::unsupported(&json!({"type": "create_request"})).is_none());
        assert_eq!(action_label("create_workflow_job"), "Tạo phiếu quy trình");
        assert_eq!(action_label("create_request"), "Tạo đề xuất");
    }
    #[test]
    fn values_checked_against_form() {
        let flds = json!([{"key": "so_tien", "type": "money", "label": "Số tiền"}, {"key": "tong", "type": "formula", "label": "Tổng"}]);
        let flds = flds.as_array().unwrap();
        let okv = AutomationService::norm_values(&json!({"values": [{"key": "so_tien", "value": "{{title}}"}]}), flds, "Hành động 1").unwrap();
        assert_eq!(okv.len(), 1);
        assert_eq!(okv[0]["key"], json!("so_tien"));
        // Trường lạ, trường công thức, trường khai hai lần: báo lỗi tiếng Việt.
        assert!(AutomationService::norm_values(&json!({"values": [{"key": "khong_co", "value": "x"}]}), flds, "Hành động 1").is_err());
        assert!(AutomationService::norm_values(&json!({"values": [{"key": "tong", "value": "x"}]}), flds, "Hành động 1").is_err());
        assert!(AutomationService::norm_values(&json!({"values": [{"key": "so_tien", "value": "1"}, {"key": "so_tien", "value": "2"}]}), flds, "Hành động 1").is_err());
        // Không khai trường nào cũng hợp lệ (để module đích áp mặc định).
        assert!(AutomationService::norm_values(&json!({}), flds, "Hành động 1").unwrap().is_empty());
    }
    #[test]
    fn date_format() {
        assert_eq!(fmt_date("2026-05-02 08:30:00"), "02/05/2026 08:30");
        assert_eq!(fmt_date("xyz"), "xyz");
    }
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[tokio::test]
    async fn phong_nhan_van_ban_khan_theo_cau_hinh() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        sqlx::query("CREATE TABLE departments (id INTEGER PRIMARY KEY, code TEXT, name TEXT, deleted_at TEXT)").execute(&db).await.unwrap();
        sqlx::query("INSERT INTO departments (id, code, name) VALUES (1, 'HCTH', 'Phòng Một'), (2, 'VP', 'Văn phòng Thử')").execute(&db).await.unwrap();
        let (phong, ten) = phong_dau_moi(&db).await;
        assert_eq!((phong.map(|d| vs(&d, "name")), ten), (Some("Phòng Một".to_string()), None));
        sqlx::query("INSERT INTO settings VALUES ('automation.config', '{\"office_dept_code\":\"VP\"}')").execute(&db).await.unwrap();
        let (phong, ten) = phong_dau_moi(&db).await;
        assert_eq!((phong.map(|d| vs(&d, "name")), ten.as_deref()), (Some("Văn phòng Thử".to_string()), Some("Văn phòng Thử")));
    }
}
