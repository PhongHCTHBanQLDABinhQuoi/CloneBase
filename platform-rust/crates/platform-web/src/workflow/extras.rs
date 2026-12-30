//! Chức năng mở rộng: tra mã phiếu, thao tác hàng loạt, việc cần làm, nhập phiếu (CSV/Excel), trường
//! bảng, liên kết đề xuất, giao việc, khóa tệp, ký điện tử, mẫu in. Port `server/modules/workflow/extras.js`.

use super::engine::{self, NewJob, Step};
use super::fields;
use super::jobs::{is_involved, load_job, user_names};
use super::kit::{self, list, st, text_of, truthy};
use super::tpl::{can_import, load_tpl, step_title, Q};
use super::*;
use crate::auth::AuthUser;
use crate::meetings::{csv_response, now_str};
use axum::extract::{Path, Query};
use axum::http::{header, HeaderMap};
use axum::Extension;
use base64::Engine as _;
use std::collections::HashSet;

// ── Xuất bảng ────────────────────────────────────────────────────────────────
const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
fn xlsx_file(name: &str, bytes: Vec<u8>) -> Response {
    ([(header::CONTENT_TYPE, XLSX_MIME.to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}.xlsx\""))], bytes).into_response()
}
/// Một bảng: CSV (chống chèn công thức) hoặc .xlsx theo `format`.
pub(crate) fn table_response(name: &str, head: &[&str], rows: Vec<Vec<String>>, format: &str) -> Out {
    if format == "xlsx" {
        let bytes = crate::docgen::xlsx_bytes("Dữ liệu", head, &rows).map_err(|_| bad("Không tạo được tệp Excel"))?;
        Ok(xlsx_file(name, bytes))
    } else {
        Ok(csv_response(&format!("{name}.csv"), head, rows))
    }
}
/// Nhiều sheet; số ghi dạng số, còn lại ghi chuỗi.
pub(crate) fn book_response(name: &str, sheets: Vec<(&str, Vec<&str>, Vec<Vec<Value>>)>) -> Out {
    let build = || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let bold = rust_xlsxwriter::Format::new().set_bold();
        for (title, head, rows) in &sheets {
            let ws = wb.add_worksheet();
            ws.set_name(*title)?;
            for (c, h) in head.iter().enumerate() {
                ws.write_with_format(0, c as u16, *h, &bold)?;
            }
            for (r, row) in rows.iter().enumerate() {
                for (c, v) in row.iter().enumerate() {
                    let (r, c) = (r as u32 + 1, c as u16);
                    match v {
                        Value::Number(x) => ws.write_number(r, c, x.as_f64().unwrap_or(0.0))?,
                        Value::Null => continue,
                        other => ws.write_string(r, c, text_of(other))?,
                    };
                }
            }
        }
        wb.save_to_buffer()
    };
    Ok(xlsx_file(name, build().map_err(|_| bad("Không tạo được tệp Excel"))?))
}
/// Thông điệp lỗi của một `Response` (gom kết quả từng dòng khi xử lý hàng loạt).
async fn error_text(r: Response) -> String {
    let server = r.status().is_server_error();
    let body = axum::body::to_bytes(r.into_body(), 64 * 1024).await.unwrap_or_default();
    let msg = serde_json::from_slice::<Value>(&body).ok().map(|v| s(&v, "error")).unwrap_or_default();
    if server || msg.is_empty() { "Lỗi hệ thống".into() } else { msg }
}

// ── Tra mã phiếu, thao tác hàng loạt ─────────────────────────────────────────
pub async fn lookup(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let code: String = q.get("code").map(|x| x.trim().chars().take(60).collect()).unwrap_or_default();
    if code.is_empty() {
        return ok(json!([]));
    }
    let mut db = w.read(&u).await?;
    let (vis, mut binds) = engine::visible_where(&mut db, &u).await?;
    binds.extend([json!(code), json!(code), json!(format!("%{code}%")), json!(format!("{code}%")), json!(code), json!(code)]);
    let rows = db
        .rows(
            &format!("SELECT j.id, j.code, j.counter_no, j.title, j.status, j.archived_at, t.name AS template_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id \
                      WHERE j.deleted_at IS NULL AND {vis} AND (upper(j.code) = upper(?) OR j.counter_no = ? OR j.code LIKE ? OR j.counter_no LIKE ?) \
                      ORDER BY CASE WHEN upper(j.code) = upper(?) OR j.counter_no = ? THEN 0 ELSE 1 END, j.id DESC LIMIT 20"),
            &binds,
        )
        .await?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|mut x| {
            let exact = st(&x, "code").eq_ignore_ascii_case(&code) || st(&x, "counter_no") == code;
            x["status_label"] = job_statuses()[st(&x, "status")].clone();
            x["exact"] = json!(exact);
            x
        })
        .collect();
    ok(json!(out))
}

/// Chuyển bước / kéo ngược hàng loạt (tối đa 20 phiếu), mỗi phiếu một giao dịch riêng.
pub async fn bulk(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    let ids = ids_of(&body["ids"]);
    let action = s(&body, "action");
    let note = text(&body, "note", 4000);
    if !["forward", "back"].contains(&action.as_str()) {
        return Err(bad("Thao tác không hợp lệ"));
    }
    if ids.is_empty() {
        return Err(bad("Chưa chọn phiếu nào"));
    }
    if ids.len() > 20 {
        return Err(bad("Mỗi lần xử lý hàng loạt tối đa 20 phiếu"));
    }
    if action == "back" && note.is_none() {
        return Err(bad("Kéo ngược hàng loạt cần ghi lý do"));
    }
    let mut results = vec![];
    for id in ids {
        let one = async {
            let mut db = w.write(&u, &h).await?;
            let j = load_job(&mut db, &u, &id.to_string()).await?;
            if st(&j, "status") != "active" {
                return Err(bad("Phiếu đã kết thúc"));
            }
            if action == "forward" {
                engine::forward(&mut db, &u, &j, Step { assignee_id: n(&body, "assignee_id"), note: note.clone(), ..Step::default() }).await?;
            } else {
                engine::back(&mut db, &u, &j, None, note.as_deref().unwrap_or("")).await?;
            }
            let a = db.job_req(id).await?;
            let step = db.step(n(&a, "current_step_id")).await?.map(|x| s(&x, "name")).unwrap_or_default();
            let who = db.name_of(n(&a, "assignee_id")).await?;
            let word = if action == "forward" { "Chuyển bước" } else { "Kéo ngược" };
            db.audit(&u, &format!("workflow_job.bulk_{action}"), "workflow_job", id, &format!("{word} hàng loạt phiếu {}", st(&a, "code"))).await?;
            w.commit(db).await?;
            Ok::<Value, Response>(json!({ "id": id, "ok": true, "code": a["code"], "title": a["title"], "step_name": step, "assignee_name": who }))
        };
        match one.await {
            Ok(v) => results.push(v),
            Err(r) => {
                let msg = error_text(r).await;
                results.push(json!({ "id": id, "ok": false, "code": Value::Null, "title": Value::Null, "error": msg }));
            }
        }
    }
    let done = results.iter().filter(|x| x["ok"] == json!(true)).count();
    ok(json!({ "total": results.len(), "ok": done, "failed": results.len() - done, "results": results }))
}

// ── Việc cần làm của bước ────────────────────────────────────────────────────
async fn checklist_job(db: &mut Db, u: &User, id: &str, what: &str) -> R<Value> {
    let j = load_job(db, u, id).await?;
    if st(&j, "status") != "active" || !(engine::is_handler(db, u, &j) || engine::can_manage_job(db, u, &j).await?) {
        return Err(deny(format!("Chỉ người đang xử lý hoặc quản lý quy trình được {what} việc cần làm")));
    }
    Ok(j)
}
pub async fn checklist_add(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = checklist_job(&mut db, &u, &id, "thêm").await?;
    let content = text(&body, "content", 300).ok_or_else(|| bad("Nội dung việc cần làm là bắt buộc"))?;
    let jid = n(&j, "id").unwrap_or(0);
    if db.int("SELECT COUNT(*) FROM wf_checklist WHERE visit_id = ?", &p![n(&j, "current_visit_id")]).await? >= 50 {
        return Err(bad("Mỗi bước tối đa 50 việc cần làm"));
    }
    let cid = db
        .exec("INSERT INTO wf_checklist (job_id, step_id, visit_id, content, sort_order, done, created_by, created_at) VALUES (?, ?, ?, ?, 999, 0, ?, ?)",
            &p![jid, n(&j, "current_step_id"), n(&j, "current_visit_id"), content, u.id, now_str()])
        .await?;
    engine::hist(&mut db, jid, Some(u.id), "checklist", &format!("thêm việc cần làm “{content}”"), None).await?;
    w.commit(db).await?;
    ok(json!({ "id": cid }))
}
pub async fn checklist_set(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path((id, cid)): Path<(String, String)>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = checklist_job(&mut db, &u, &id, "cập nhật").await?;
    let jid = n(&j, "id").unwrap_or(0);
    let c = db
        .row("SELECT * FROM wf_checklist WHERE id = ? AND job_id = ? AND visit_id = ?", &p![id_param(&cid)?, jid, n(&j, "current_visit_id")])
        .await?
        .ok_or_else(|| nf("Không tìm thấy việc cần làm của bước hiện tại"))?;
    let done = body.get("done").filter(|v| !v.is_null()).map(|v| truthy(Some(v))).ok_or_else(|| bad("Trạng thái là bắt buộc"))?;
    db.exec("UPDATE wf_checklist SET done = ?, done_by = ?, done_at = ? WHERE id = ?", &p![done as i64, done.then_some(u.id), done.then(now_str), c["id"]]).await?;
    let behalf = engine::on_behalf_of(&db, &u, &j);
    engine::hist(&mut db, jid, Some(u.id), "checklist", &format!("{} việc cần làm “{}”", if done { "hoàn thành" } else { "bỏ đánh dấu" }, st(&c, "content")), behalf).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

// ── Nhập phiếu hàng loạt (CSV / Excel) ───────────────────────────────────────
const SPECIAL: [(&str, &str, &[&str]); 6] = [
    ("__title", "Tiêu đề phiếu", &["tieu de", "tieu de phieu", "ten", "ten phieu", "ten nhiem vu", "ten ho so", "ho so", "chu ho", "ten chu ho", "ho ten chu ho"]),
    ("__description", "Mô tả, ghi chú", &["mo ta", "ghi chu", "mo ta ghi chu"]),
    ("__urgent", "Khẩn (có/không)", &["khan", "muc do khan"]),
    ("__owner", "Người tạo phiếu (tên đăng nhập hoặc họ tên)", &["nguoi tao", "tao boi", "nguoi tao phieu"]),
    ("__assignee", "Người xử lý bước bắt đầu (tên đăng nhập hoặc họ tên)", &["nguoi xu ly", "nguoi dang xu ly", "nguoi phu trach", "nguoi thuc hien", "giao cho", "nguoi duoc giao"]),
    ("__followers", "Người theo dõi (cách nhau bởi ;)", &["nguoi theo doi"]),
];

struct Import {
    tpl: Value,
    steps: Vec<Value>,
    headers: Vec<String>,
    rows: Vec<Vec<String>>,
    delimiter: String,
}
/// Đầu vào: `csv` (chuỗi) hoặc `xlsx` (base64 của tệp Excel).
async fn read_import(db: &mut Db, u: &User, body: &Value) -> R<Import> {
    let tpl = match n(body, "template_id") {
        Some(id) => db.tpl(id).await?,
        None => None,
    }
    .ok_or_else(|| nf("Không tìm thấy quy trình"))?;
    if !can_import(u, &tpl).await {
        return Err(deny("Chỉ quản lý quy trình được nhập phiếu hàng loạt"));
    }
    let (headers, rows, delimiter) = match body.get("xlsx").and_then(Value::as_str).filter(|x| !x.is_empty()) {
        Some(b64) => {
            let mut m = decode_xlsx(b64)?;
            let headers: Vec<String> = if m.is_empty() { vec![] } else { m.remove(0).into_iter().map(|h| h.trim().to_string()).collect() };
            let rows = m.into_iter().filter(|r| r.iter().any(|c| !c.trim().is_empty())).collect();
            (headers, rows, "xlsx".to_string())
        }
        None => {
            let csv = s(body, "csv");
            if csv.trim().is_empty() {
                return Err(bad("Tệp CSV trống"));
            }
            if csv.len() > 5 * 1024 * 1024 {
                return Err(bad("Tệp CSV quá lớn (tối đa 5 MB)"));
            }
            let (h, r, d) = fields::parse_csv(&csv);
            (h, r, if d == '\t' { "tab".into() } else { d.to_string() })
        }
    };
    if headers.iter().all(|h| h.is_empty()) {
        return Err(bad("Không đọc được dòng tiêu đề cột của tệp"));
    }
    let steps = db.steps_of(n(&tpl, "id").unwrap_or(0)).await?;
    Ok(Import { tpl, steps, headers, rows, delimiter })
}
fn decode_xlsx(b64: &str) -> R<Vec<Vec<String>>> {
    if b64.len() > 7_000_000 {
        return Err(bad("Tệp Excel quá lớn (tối đa 5 MB)"));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| bad("Nội dung tệp không hợp lệ"))?;
    crate::docgen::read_xlsx(&bytes).map_err(|_| bad("Không đọc được tệp Excel (.xlsx)"))
}
fn targets(im: &Import) -> Vec<Value> {
    let mut out: Vec<Value> = SPECIAL.iter().map(|(v, l, _)| json!({ "value": v, "label": l, "group": "Phiếu" })).collect();
    for f in list(&im.tpl, "fields").iter().filter(|f| !["title", "file"].contains(&st(f, "type"))) {
        let group = im.steps.iter().find(|x| st(x, "step_key") == st(f, "stage_key")).map_or("Trường chung".to_string(), |x| format!("Bước {}", step_title(&x["step_no"], st(x, "name"))));
        out.push(json!({ "value": f["key"], "label": f["label"], "group": group, "required": f["required"], "type": f["type"] }));
    }
    out
}
fn suggest(headers: &[String], targets: &[Value]) -> Vec<String> {
    headers
        .iter()
        .map(|h| {
            let norm = fields::norm_label(h);
            if let Some(x) = SPECIAL.iter().find(|x| x.2.contains(&norm.as_str())) {
                return x.0.to_string();
            }
            targets
                .iter()
                .find(|x| !st(x, "value").starts_with("__") && (fields::norm_label(st(x, "label")) == norm || st(x, "value") == h.trim().to_lowercase()))
                .map(|x| s(x, "value"))
                .unwrap_or_default()
        })
        .collect()
}
pub async fn import_preview(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    let mut db = w.read(&u).await?;
    let im = read_import(&mut db, &u, &body).await?;
    let t = targets(&im);
    ok(json!({
        "headers": im.headers, "sample": im.rows.iter().take(5).collect::<Vec<_>>(), "total": im.rows.len(), "delimiter": im.delimiter,
        "suggestions": suggest(&im.headers, &t), "targets": t,
        "steps": im.steps.iter().map(|x| json!({ "id": x["id"], "step_no": x["step_no"], "name": x["name"] })).collect::<Vec<_>>(),
        "start_step_id": engine::start_step(&im.tpl, &im.steps).map_or(Value::Null, |x| x["id"].clone()),
    }))
}

struct Users {
    by_login: HashMap<String, i64>,
    by_name: HashMap<String, i64>,
}
impl Users {
    fn find(&self, x: &str) -> Option<i64> {
        let x = x.trim();
        if x.is_empty() {
            return None;
        }
        // Họ tên trùng (giá trị -1) ⇒ không đoán.
        self.by_login.get(&x.to_lowercase()).copied().or_else(|| self.by_name.get(&fields::norm_label(x)).copied().filter(|v| *v > 0))
    }
}

async fn import_row(db: &mut Db, u: &User, im: &Import, mapping: &[String], row: &[String], users: &Users, start: &Value, allow_missing: bool, title: &mut String) -> R<i64> {
    let mut raw = Map::new();
    let (mut desc, mut urgent, mut owner, mut assignee, mut followers) = (String::new(), false, None, None, vec![]);
    for (idx, target) in mapping.iter().enumerate() {
        let cell = row.get(idx).map(|x| x.trim()).unwrap_or("");
        match target.as_str() {
            "" => {}
            "__title" => *title = cell.chars().take(500).collect(),
            "__description" if !cell.is_empty() => {
                if !desc.is_empty() {
                    desc.push('\n');
                }
                desc.push_str(cell);
            }
            "__description" => {}
            "__urgent" => urgent = ["x", "có", "co", "1", "true", "khẩn", "khan", "yes"].contains(&cell.to_lowercase().as_str()),
            "__owner" if !cell.is_empty() => owner = Some(users.find(cell).ok_or_else(|| bad(format!("Không tìm thấy người tạo “{cell}”")))?),
            "__assignee" if !cell.is_empty() => assignee = Some(users.find(cell).ok_or_else(|| bad(format!("Không tìm thấy người xử lý “{cell}”")))?),
            "__followers" => {
                for x in cell.split([';', '|', '\n']).map(str::trim).filter(|x| !x.is_empty()) {
                    followers.push(users.find(x).ok_or_else(|| bad(format!("Không tìm thấy người theo dõi “{x}”")))?);
                }
            }
            key => {
                if let Some(f) = list(&im.tpl, "fields").iter().find(|f| st(f, "key") == key) {
                    if !cell.is_empty() {
                        let v = fields::parse_import(f, cell, &|x| users.find(x))?;
                        raw.insert(key.to_string(), v);
                    }
                }
            }
        }
    }
    if title.is_empty() {
        return Err(bad("Thiếu tiêu đề phiếu"));
    }
    let not_file = |f: &Value| st(f, "type") != "file";
    let data = fields::validate_data(db, list(&im.tpl, "fields"), &Value::Object(raw), fields::Scope { only: &not_file, draft: &|_| true, partial: true }).await?;
    if !allow_missing {
        let key = st(start, "step_key");
        let miss = fields::missing_required(list(&im.tpl, "fields"), &data, &HashSet::new(), |f| {
            let k = st(f, "stage_key");
            st(f, "type") != "file" && (k.is_empty() || (k == key && st(f, "io") == "input"))
        });
        if !miss.is_empty() {
            return Err(bad(format!("Thiếu trường bắt buộc: {}", miss.iter().map(|f| st(f, "label")).collect::<Vec<_>>().join(", "))));
        }
    }
    engine::create(db, u, &im.tpl, NewJob { title, description: Some(&desc), data, urgent, followers, assignee_id: assignee, start_step_id: n(start, "id"), owner_id: owner, silent: true }).await
}

pub async fn import(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let im = read_import(&mut db, &u, &body).await?;
    if im.rows.len() > 3000 {
        return Err(bad("Mỗi lần nhập tối đa 3.000 dòng"));
    }
    let t = targets(&im);
    let valid: HashSet<String> = t.iter().map(|x| s(x, "value")).collect();
    let mapping: Vec<String> = match body.get("mapping").and_then(Value::as_array) {
        Some(a) => a.iter().map(text_of).map(|x| if valid.contains(&x) { x } else { String::new() }).collect(),
        None => suggest(&im.headers, &t),
    };
    if !mapping.iter().any(|x| x == "__title") {
        return Err(bad("Cần ghép một cột với “Tiêu đề phiếu”"));
    }
    let start = match n(&body, "start_step_id") {
        Some(id) => im.steps.iter().find(|x| n(x, "id") == Some(id)),
        None => engine::start_step(&im.tpl, &im.steps),
    }
    .ok_or_else(|| bad("Bước bắt đầu không hợp lệ"))?
    .clone();
    let allow_missing = truthy(body.get("allow_missing"));
    let dry = truthy(body.get("dry_run"));
    let mut users = Users { by_login: HashMap::new(), by_name: HashMap::new() };
    for r in db.rows("SELECT id, username, full_name FROM users WHERE deleted_at IS NULL AND status = 'active'", &[]).await? {
        let id = n(&r, "id").unwrap_or(0);
        users.by_login.insert(st(&r, "username").to_lowercase(), id);
        users.by_name.entry(fields::norm_label(st(&r, "full_name"))).and_modify(|v| *v = -1).or_insert(id);
    }
    let names = user_names(&mut db).await?;
    let mut results = vec![];
    for (i, row) in im.rows.iter().enumerate() {
        let line = i + 2;
        let mut title = String::new();
        // Mỗi dòng một savepoint: dòng lỗi không làm hỏng dòng khác.
        db.exec("SAVEPOINT imp", &[]).await?;
        let events = db.events.len();
        match import_row(&mut db, &u, &im, &mapping, row, &users, &start, allow_missing, &mut title).await {
            Ok(id) => {
                let j = db.job_req(id).await?;
                db.exec("RELEASE imp", &[]).await?;
                let who = n(&j, "assignee_id").and_then(|a| names.get(&a)).cloned().unwrap_or_default();
                results.push(json!({ "line": line, "ok": true, "id": if dry { Value::Null } else { json!(id) }, "code": j["code"], "counter_no": j["counter_no"], "title": title, "assignee_name": who }));
            }
            Err(r) => {
                db.exec("ROLLBACK TO imp", &[]).await?;
                db.exec("RELEASE imp", &[]).await?;
                db.events.truncate(events);
                results.push(json!({ "line": line, "ok": false, "title": title, "error": error_text(r).await }));
            }
        }
    }
    let created = results.iter().filter(|x| x["ok"] == json!(true)).count();
    let start_info = json!({ "id": start["id"], "step_no": start["step_no"], "name": start["name"] });
    if !dry {
        let summary = format!("Nhập {created}/{} phiếu từ tệp vào quy trình “{}” (bước {})", results.len(), st(&im.tpl, "name"), step_title(&start["step_no"], st(&start, "name")));
        db.audit(&u, "workflow_job.import", "workflow_template", n(&im.tpl, "id").unwrap_or(0), &summary).await?;
        w.commit(db).await?;
    }
    // dry_run: bỏ `db` không commit ⇒ hoàn tác toàn bộ.
    ok(json!({ "dry_run": dry, "total": results.len(), "created": created, "failed": results.len() - created, "start_step": start_info, "results": results }))
}

// ── Trường bảng; "Từ bảng dữ liệu" ───────────────────────────────────────────
pub async fn table_parse(AuthUser(_u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    let name = s(&body, "name").to_lowercase();
    let data = s(&body, "data");
    let cols = kit::norm_columns(Some(&engine::parse(&body["columns"], Value::Null)), "Bảng").map_err(bad)?;
    let matrix = if name.ends_with(".xlsx") {
        decode_xlsx(&data)?
    } else if name.ends_with(".csv") || name.ends_with(".txt") {
        if data.len() > 4_500_000 {
            return Err(bad("Tệp quá lớn"));
        }
        let bytes = base64::engine::general_purpose::STANDARD.decode(&data).map_err(|_| bad("Nội dung tệp không hợp lệ"))?;
        let (h, mut r, _) = fields::parse_csv(&String::from_utf8_lossy(&bytes));
        r.insert(0, h);
        r
    } else {
        return Err(bad("Chỉ nhận tệp Excel (.xlsx) hoặc CSV"));
    };
    let Some((head, lines)) = matrix.split_first() else { return Err(bad("Tệp không có dữ liệu")) };
    // Ghép cột theo nhãn hoặc mã cột.
    let map: Vec<Option<String>> = head
        .iter()
        .map(|h| {
            let norm = fields::norm_label(h);
            cols.iter().find(|c| fields::norm_label(st(c, "label")) == norm || st(c, "key").eq_ignore_ascii_case(h.trim())).map(|c| s(c, "key"))
        })
        .collect();
    if map.iter().all(Option::is_none) {
        return Err(bad("Không có cột nào của tệp khớp với cột của bảng"));
    }
    let warnings: Vec<String> = head.iter().zip(&map).filter(|(h, m)| m.is_none() && !h.trim().is_empty()).map(|(h, _)| format!("Bỏ qua cột “{}”", h.trim())).collect();
    let rows: Vec<Value> = lines
        .iter()
        .filter(|r| r.iter().any(|c| !c.trim().is_empty()))
        .map(|r| Value::Object(map.iter().zip(r).filter_map(|(k, v)| k.as_ref().map(|k| (k.clone(), json!(v.trim())))).collect()))
        .collect();
    let field = json!({ "label": "Bảng", "columns": cols, "max_rows": 500 });
    let rows = kit::clean_table(&field, &json!(rows), true).map_err(bad)?;
    let total = rows.as_array().map_or(0, Vec::len);
    ok(json!({ "rows": rows, "warnings": warnings, "total": total }))
}

pub async fn table_options(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let tid = q.get("table_id").and_then(|v| v.parse::<i64>().ok()).ok_or_else(|| bad("Thiếu bảng dữ liệu"))?;
    // Per-object: chỉ người xem được bảng mới tra được.
    if !w.st.entities.can_view(&u, "table", tid).await {
        return Err(deny("Bạn không có quyền xem bảng dữ liệu này"));
    }
    let term: String = q.get("q").map(|x| x.chars().take(100).collect()).unwrap_or_default();
    let scope = crate::tables_svc::rows::scope_of_table(&w.st.pg, &u, tid, "r").await;
    let rows = crate::tables_svc::options(&w.st.pg, tid, &term, 50, &scope).await;
    let out: Vec<Value> = rows.iter().map(|x| json!({ "id": text_of(&x["id"]), "label": x.get("label").map_or_else(|| text_of(&x["id"]), text_of) })).collect();
    ok(json!(out))
}

// ── Liên kết đề xuất, giao việc ──────────────────────────────────────────────
/// Đề xuất người dùng được xem (None = không tồn tại hoặc không có quyền).
pub(crate) async fn visible_request(w: &Wf, u: &User, rid: i64) -> Option<Value> {
    let r = w.st.requests.get(rid).await.ok().flatten()?;
    w.st.requests.can_view(u, &r).await.then_some(r)
}
pub(crate) async fn add_request_link(db: &mut Db, u: &User, r: &Value, jid: i64, note: Option<&str>) -> R<i64> {
    let rid = n(r, "id").unwrap_or(0);
    if db.int("SELECT COUNT(*) FROM req_links WHERE request_id = ? AND target_type = 'workflow_job' AND target_id = ?", &p![rid, jid]).await? > 0 {
        return Err(bad("Đã có liên kết này"));
    }
    let id = db
        .exec("INSERT INTO req_links (request_id, target_type, target_id, note, created_by, created_at) VALUES (?, 'workflow_job', ?, ?, ?, ?)", &p![rid, jid, note, u.id, now_str()])
        .await?;
    let label = format!("{} {}", st(r, "code"), st(r, "title"));
    engine::hist(db, jid, Some(u.id), "link", &format!("liên kết với đề xuất {}", label.trim()), None).await?;
    let j = db.job_req(jid).await?;
    db.exec("INSERT INTO req_history (request_id, user_id, action, text, created_at) VALUES (?, ?, 'link', ?, ?)", &p![rid, u.id, format!("liên kết phiếu quy trình {} {}", st(&j, "code"), st(&j, "title")), now_str()]).await?;
    Ok(id)
}
pub(crate) async fn request_links(db: &mut Db, w: &Wf, u: &User, jid: i64) -> R<Vec<Value>> {
    let links = db.rows("SELECT * FROM req_links WHERE target_type = 'workflow_job' AND target_id = ? ORDER BY id", &p![jid]).await?;
    let mut out = vec![];
    for l in links {
        let Some(r) = w.st.requests.get(n(&l, "request_id").unwrap_or(0)).await.ok().flatten() else { continue };
        let req = if w.st.requests.can_view(u, &r).await {
            json!({ "id": r["id"], "code": r["code"], "counter_label": r["counter_label"], "title": r["title"], "status": r["status"], "type_name": r["type_name"] })
        } else {
            // Không xem được đề xuất ⇒ không trả mã thật (khóa `code` giữ lại = null cho giao diện), khớp bản Node.
            json!({ "id": r["id"], "code": null, "hidden": true, "title": "Đề xuất (không có quyền xem)" })
        };
        out.push(json!({ "link_id": l["id"], "note": l["note"], "created_at": l["created_at"], "request": req }));
    }
    Ok(out)
}
pub async fn link_request(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let rid = n(&body, "request_id").ok_or_else(|| bad("Đề xuất là bắt buộc"))?;
    let req = visible_request(&w, &u, rid).await;
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    if !is_involved(&mut db, &u, &j).await? {
        return Err(deny("Chỉ người tạo, người xử lý hoặc quản lý quy trình được liên kết"));
    }
    let req = req.ok_or_else(|| nf("Không tìm thấy đề xuất hoặc bạn không có quyền xem"))?;
    let jid = n(&j, "id").unwrap_or(0);
    let lid = add_request_link(&mut db, &u, &req, jid, text(&body, "note", 500).as_deref()).await?;
    db.audit(&u, "workflow_job.link_request", "workflow_job", jid, &format!("Liên kết phiếu {} với đề xuất #{rid}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "id": lid }))
}
pub async fn unlink_request(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path((id, lid)): Path<(String, String)>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let jid = n(&j, "id").unwrap_or(0);
    let l = db
        .row("SELECT * FROM req_links WHERE id = ? AND target_type = 'workflow_job' AND target_id = ?", &p![id_param(&lid)?, jid])
        .await?
        .ok_or_else(|| nf("Không tìm thấy liên kết"))?;
    if !(n(&l, "created_by") == Some(u.id) || n(&j, "created_by") == Some(u.id) || engine::can_manage_job(&mut db, &u, &j).await?) {
        return Err(deny("Chỉ người tạo liên kết, người tạo phiếu hoặc quản lý quy trình được bỏ liên kết"));
    }
    let rid = n(&l, "request_id").unwrap_or(0);
    db.exec("DELETE FROM req_links WHERE id = ?", &p![l["id"]]).await?;
    engine::hist(&mut db, jid, Some(u.id), "unlink", &format!("bỏ liên kết với đề xuất #{rid}"), None).await?;
    db.audit(&u, "workflow_job.unlink_request", "workflow_job", jid, &format!("Bỏ liên kết phiếu {} với đề xuất #{rid}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

/// Giao việc từ phiếu → phân hệ Công việc (quyền `tasks.create`).
pub async fn create_task(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    let title = text(&body, "title", 500).ok_or_else(|| bad("Tên công việc là bắt buộc"))?;
    let assignee = n(&body, "assignee_id").ok_or_else(|| bad("Người chủ trì là bắt buộc"))?;
    let j = {
        let mut db = w.read(&u).await?;
        let j = load_job(&mut db, &u, &id).await?;
        if st(&j, "status") != "active" {
            return Err(bad("Phiếu đã kết thúc"));
        }
        if !is_involved(&mut db, &u, &j).await? {
            return Err(deny("Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được giao việc từ phiếu"));
        }
        j
    };
    let jid = n(&j, "id").unwrap_or(0);
    let task = crate::tasks::NewTask {
        title: title.clone(), assignee_id: assignee, description: text(&body, "description", 20000), due_date: text(&body, "due_date", 25),
        source_type: Some("workflow".into()), source_id: Some(jid), ..Default::default()
    };
    let task_id = w.st.tasks.create(&u, task).await.map_err(|(c, m)| err(StatusCode::from_u16(c).unwrap_or(StatusCode::BAD_REQUEST), m))?;
    let mut db = w.write(&u, &h).await?;
    let who = db.name_of(Some(assignee)).await?;
    engine::hist(&mut db, jid, Some(u.id), "task", &format!("giao việc “{title}” cho {who}"), None).await?;
    db.audit(&u, "task.create", "task", task_id, &format!("Giao việc từ phiếu {}: {title}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "id": task_id }))
}

// ── Khóa tệp, ký điện tử ─────────────────────────────────────────────────────
async fn job_file(db: &mut Db, jid: i64, fid: i64) -> R<Option<Value>> {
    db.row("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL AND entity = 'workflow_job' AND entity_id = ?", &p![fid, jid]).await
}
pub async fn lock_file(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path((id, fid)): Path<(String, String)>, body: Option<Json<Value>>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let jid = n(&j, "id").unwrap_or(0);
    let f = job_file(&mut db, jid, id_param(&fid)?).await?.ok_or_else(|| nf("Tệp không thuộc phiếu này"))?;
    if !is_involved(&mut db, &u, &j).await? {
        return Err(deny("Chỉ người tạo, người xử lý hoặc quản lý quy trình được khóa tệp"));
    }
    let want = body.as_ref().and_then(|b| b.0.get("locked")).filter(|v| !v.is_null()).is_none_or(|v| truthy(Some(v)));
    if want {
        db.exec("INSERT OR IGNORE INTO wf_locked_files (file_id, job_id, locked_by, locked_at) VALUES (?, ?, ?, ?)", &p![f["id"], jid, u.id, now_str()]).await?;
    } else {
        if !(n(&j, "created_by") == Some(u.id) || engine::can_manage_job(&mut db, &u, &j).await?) {
            return Err(deny("Chỉ người tạo phiếu hoặc quản lý quy trình được mở khóa tệp"));
        }
        if db.int("SELECT COUNT(*) FROM esign_docs WHERE source_type = 'workflow_job' AND source_id = ? AND source_file_id = ? AND status = 'pending' AND deleted_at IS NULL", &p![jid, f["id"]]).await? > 0 {
            return Err(bad("Tệp đang được trình ký — không mở khóa được"));
        }
        db.exec("DELETE FROM wf_locked_files WHERE file_id = ?", &p![f["id"]]).await?;
    }
    let (act, word) = if want { ("lock_file", "khóa") } else { ("unlock_file", "mở khóa") };
    engine::hist(&mut db, jid, Some(u.id), act, &format!("{word} tệp “{}”", st(&f, "original_name")), None).await?;
    db.audit(&u, &format!("workflow_job.{act}"), "workflow_job", jid, &format!("{word} tệp {} của phiếu {}", st(&f, "original_name"), st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "locked": want }))
}

pub(crate) async fn esign_docs(db: &mut Db, u: &User, jid: i64) -> R<Vec<Value>> {
    let label = |s: &str| match s {
        "pending" => "Chờ ký",
        "completed" => "Hoàn thành",
        "rejected" => "Đã từ chối",
        "voided" => "Đã vô hiệu",
        x => x,
    }
    .to_string();
    let signer_label = |s: &str| match s {
        "waiting" => "Chưa đến lượt",
        "pending" => "Đến lượt",
        "signed" => "Đã ký",
        "approved" => "Đã xác nhận",
        "rejected" => "Từ chối",
        "skipped" => "Không thực hiện",
        x => x,
    }
    .to_string();
    let docs = db.rows("SELECT id, code, title, status, source_file_id, created_by, created_at, completed_at FROM esign_docs WHERE source_type = 'workflow_job' AND source_id = ? AND deleted_at IS NULL ORDER BY id", &p![jid]).await?;
    let mut out = vec![];
    for mut d in docs {
        let signers = db
            .rows("SELECT s.user_id, s.role, s.status, s.acted_at, u.full_name AS name FROM esign_signers s LEFT JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &p![d["id"]])
            .await?;
        let my_turn = st(&d, "status") == "pending" && signers.iter().any(|x| n(x, "user_id") == Some(u.id) && st(x, "status") == "pending" && st(x, "role") != "approve");
        let signers: Vec<Value> = signers
            .into_iter()
            .map(|mut x| {
                x["status_label"] = json!(signer_label(st(&x, "status")));
                x
            })
            .collect();
        d["status_label"] = json!(label(st(&d, "status")));
        d["link"] = json!(format!("/esign/{}", n(&d, "id").unwrap_or(0)));
        d["signers"] = json!(signers);
        d["my_turn"] = json!(my_turn);
        out.push(d);
    }
    Ok(out)
}

fn esign_core(st_: &crate::AppState) -> crate::esign::Core {
    crate::esign::Core { entities: st_.entities.clone(), events: Some(st_.events.clone()) }
}

/// Trình ký tệp đã khóa của phiếu ở bước được phép.
pub async fn esign(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    let file_id = n(&body, "file_id").ok_or_else(|| bad("Tệp trình ký là bắt buộc"))?;
    let signers = body["signers"].as_array().filter(|a| !a.is_empty()).ok_or_else(|| bad("Người ký là bắt buộc"))?.len();
    let uid = u.id;
    let (j, step, file) = {
        let mut db = w.read(&u).await?;
        let j = load_job(&mut db, &u, &id).await?;
        if st(&j, "status") != "active" {
            return Err(bad("Phiếu đã kết thúc"));
        }
        let step = db.step(n(&j, "current_step_id")).await?.filter(|c| truthy(c["config"].get("esign"))).ok_or_else(|| deny("Bước hiện tại không được phép trình ký điện tử"))?;
        if !is_involved(&mut db, &u, &j).await? {
            return Err(deny("Chỉ người tạo, người xử lý hoặc quản lý quy trình được trình ký"));
        }
        let jid = n(&j, "id").unwrap_or(0);
        let file = job_file(&mut db, jid, file_id).await?.ok_or_else(|| bad("Tệp không thuộc phiếu này"))?;
        if db.int("SELECT COUNT(*) FROM wf_locked_files WHERE file_id = ?", &p![file_id]).await? == 0 {
            return Err(bad("Chỉ trình ký tệp đã khóa — hãy khóa tệp trước khi trình ký"));
        }
        (j, step, file)
    };
    let jid = n(&j, "id").unwrap_or(0);
    let title = text(&body, "title", 300).unwrap_or_else(|| format!("{}: {}", st(&j, "code"), st(&j, "title")).chars().take(300).collect());
    let mut req = body.clone();
    req["title"] = json!(title);
    req["source_type"] = json!("workflow_job");
    req["source_id"] = json!(jid);
    let svc = Extension(w.st.esign.clone());
    let res = crate::esign::create(svc, AuthUser(u), esign_core(&w.st), h.clone(), Json(req)).await?;
    // Ghi nhật ký phiếu sau khi hồ sơ ký đã tạo.
    let mut db = super::open(&w.st.pg, uid, true).await?;
    engine::hist(&mut db, jid, Some(uid), "esign", &format!("trình ký điện tử tệp “{}” tại bước “{}” ({signers} người ký)", st(&file, "original_name"), st(&step, "name")), None).await?;
    w.commit(db).await?;
    Ok(res)
}

/// Ký (và chuyển bước): người ký đang đến lượt của hồ sơ ký thuộc phiếu.
pub async fn sign_forward(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    crate::meetings::need_perm(&u, "esign.use")?;
    let doc_id = n(&body, "esign_doc_id").ok_or_else(|| bad("Hồ sơ ký là bắt buộc"))?;
    if st(&body, "password").is_empty() {
        return Err(bad("Vui lòng nhập mật khẩu đăng nhập để xác thực"));
    }
    let forward = truthy(body.get("forward"));
    let (j, code) = {
        let mut db = w.read(&u).await?;
        let j = load_job(&mut db, &u, &id).await?;
        let jid = n(&j, "id").unwrap_or(0);
        let doc = db.row("SELECT * FROM esign_docs WHERE id = ? AND source_type = 'workflow_job' AND source_id = ? AND deleted_at IS NULL", &p![doc_id, jid]).await?.ok_or_else(|| nf("Hồ sơ ký không thuộc phiếu này"))?;
        let mine = db.int("SELECT COUNT(*) FROM esign_signers WHERE doc_id = ? AND user_id = ? AND status = 'pending' AND role <> 'approve'", &p![doc_id, u.id]).await?;
        if mine == 0 {
            return Err(bad("Chưa đến lượt bạn ký hồ sơ này"));
        }
        if forward && !engine::can_handle(&mut db, &u, &j).await? {
            return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được chuyển bước"));
        }
        if forward && engine::steps_after(&mut db, &j).await?.is_empty() {
            return Err(bad("Phiếu đang ở bước cuối — ký rồi chọn “Hoàn thành”"));
        }
        (j, s(&doc, "code"))
    };
    let jid = n(&j, "id").unwrap_or(0);
    let signed = crate::esign::sign_doc(&w.st.esign, &esign_core(&w.st), &u, doc_id, &body).await?;
    let mut db = super::open(&w.st.pg, u.id, true).await?;
    engine::hist(&mut db, jid, Some(u.id), "esign", &format!("ký điện tử hồ sơ {code}"), None).await?;
    db.audit(&u, "workflow_job.sign", "workflow_job", jid, &format!("Ký điện tử {code} phiếu {}", st(&j, "code"))).await?;
    w.commit(db).await?;
    if forward {
        let step = async {
            let mut db = super::open(&w.st.pg, u.id, true).await?;
            let j = db.job_req(jid).await?;
            let note = match text(&body, "note", 1000) {
                Some(x) => format!("{x} (đã ký điện tử {code})"),
                None => format!("Đã ký điện tử {code}"),
            };
            engine::forward(&mut db, &u, &j, Step { assignee_id: n(&body, "assignee_id"), note: Some(note), ..Step::default() }).await?;
            w.commit(db).await
        };
        if let Err(r) = step.await {
            return Err(bad(format!("Đã ký hồ sơ {code} nhưng chưa chuyển bước được: {}", error_text(r).await)));
        }
    }
    let mut db = w.read(&u).await?;
    let after = db.job_req(jid).await?;
    ok(json!({ "ok": true, "esign": signed, "forwarded": forward, "status": after["status"] }))
}

// ── Mẫu in Word (tạo/in vẫn qua Node: cần thư viện đọc ghi .docx) ────────────
fn print_vars(t: &Value) -> Vec<Value> {
    const COMMON: [(&str, &str); 27] = [
        ("ma_phieu", "Mã phiếu"), ("so_phieu", "Số phiếu (bộ đếm)"), ("ma_tra_cuu", "Mã tra cứu"), ("tieu_de", "Tiêu đề phiếu"), ("quy_trinh", "Tên quy trình"),
        ("phong_phu_trach", "Phòng phụ trách quy trình"), ("trang_thai", "Trạng thái"), ("buoc_hien_tai", "Bước hiện tại / bước kết thúc"),
        ("nguoi_xu_ly", "Người đang xử lý / xử lý cuối"), ("han_buoc", "Hạn bước"), ("nguoi_tao", "Người tạo phiếu"), ("ngay_tao", "Ngày tạo"),
        ("ngay_hoan_thanh", "Ngày hoàn thành"), ("ly_do_that_bai", "Lý do thất bại"), ("mo_ta", "Mô tả, ghi chú"), ("nhan", "Nhãn"),
        ("lien_ket", "Đường dẫn tới phiếu"), ("ma_qr", "Ảnh mã QR dẫn tới phiếu (đặt trong một ô riêng)"), ("ngay_in", "Ngày giờ in"),
        ("ngay", "Ngày"), ("thang", "Tháng"), ("nam", "Năm"), ("co_quan", "Tên cơ quan"), ("co_quan_cap_tren", "Cơ quan cấp trên"),
        ("#cac_buoc", "Lặp dòng các bước đã xử lý: {{buoc}} {{nguoi_xu_ly}} {{nhan_luc}} {{ket_thuc}} {{thoi_luong}} {{ket_qua}} {{ghi_chu}}"),
        ("#thao_luan", "Lặp dòng thảo luận (khi mẫu bật “in kèm thảo luận”): {{nguoi_viet}} {{thoi_gian}} {{noi_dung}}"),
        ("stt", "Số thứ tự dòng"),
    ];
    let mut out: Vec<Value> = COMMON.iter().map(|(v, l)| json!({ "var": v, "label": l, "group": "Chung" })).collect();
    let money = |f: &Value| ["money", "currency"].contains(&st(f, "type")) || (st(f, "type") == "formula" && st(f, "format") == "money");
    for f in list(t, "fields").iter().filter(|f| st(f, "type") != "title") {
        let group = if st(f, "stage_key").is_empty() { "Trường chung" } else { "Trường theo bước" };
        let (key, label) = (st(f, "key"), st(f, "label"));
        if st(f, "type") == "table" {
            let cols: Vec<String> = list(f, "columns").iter().map(|c| format!("{{{{{}}}}}", st(c, "key"))).collect();
            out.push(json!({ "var": format!("#{key}"), "label": format!("{label} (lặp dòng: {})", cols.join(" ")), "group": group }));
            for c in list(f, "columns").iter().filter(|c| ["number", "money"].contains(&st(c, "type"))) {
                out.push(json!({ "var": format!("{key}_tong_{}", st(c, "key")), "label": format!("{label}: tổng cột {}", st(c, "label")), "group": group }));
            }
            continue;
        }
        let secure = if f.get("secure").is_some_and(Value::is_object) { " (bảo mật: chỉ in khi người in được xem)" } else { "" };
        out.push(json!({ "var": key, "label": format!("{label}{secure}"), "group": group }));
        if money(f) {
            out.push(json!({ "var": format!("{key}_bang_chu"), "label": format!("{label} (bằng chữ)"), "group": group }));
        }
    }
    out
}
pub async fn print_list(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let mut rows = db
        .rows("SELECT p.*, f.original_name, f.size FROM wf_print_templates p LEFT JOIN files f ON f.id = p.file_id WHERE p.template_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id", &p![t["id"]])
        .await?;
    if !u.can(PERM_TEMPLATES) {
        rows.retain(|x| truthy(x.get("is_active")));
    }
    ok(json!({ "templates": rows, "vars": print_vars(&t) }))
}
async fn print_tpl(db: &mut Db, id: &str) -> R<Value> {
    db.row("SELECT * FROM wf_print_templates WHERE id = ? AND deleted_at IS NULL", &p![id_param(id)?]).await?.ok_or_else(|| nf("Không tìm thấy mẫu in"))
}
/// Sửa thông tin mẫu in. Thay tệp .docx: xóa mẫu rồi thêm mẫu mới (bước kiểm tệp chạy ở Node).
pub async fn print_update(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<String>, Json(body): Json<Value>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let p_ = print_tpl(&mut db, &pid).await?;
    if n(&body, "file_id").is_some_and(|f| Some(f) != n(&p_, "file_id")) {
        return Err(bad("Để thay tệp mẫu, hãy thêm mẫu in mới rồi xóa mẫu cũ"));
    }
    let pick = |k: &str, v: Value| body.get(k).filter(|x| !x.is_null()).map(|_| v).unwrap_or_else(|| p_[k].clone());
    let binds = p![
        pick("name", json!(text(&body, "name", 200).unwrap_or_else(|| s(&p_, "name")))),
        pick("description", json!(text(&body, "description", 1000))),
        pick("is_active", json!(truthy(body.get("is_active")) as i64)),
        pick("include_comments", json!(truthy(body.get("include_comments")) as i64)),
        pick("sort_order", json!(n(&body, "sort_order"))),
        now_str(),
        p_["id"]
    ];
    db.exec("UPDATE wf_print_templates SET name = ?, description = ?, is_active = ?, include_comments = ?, sort_order = ?, updated_at = ? WHERE id = ?", &binds).await?;
    db.audit(&u, "workflow_template.print_template_update", "workflow_template", n(&p_, "template_id").unwrap_or(0), &format!("Sửa mẫu in “{}”", st(&p_, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "vars": Value::Null }))
}
pub async fn print_remove(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<String>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let p_ = print_tpl(&mut db, &pid).await?;
    db.exec("UPDATE wf_print_templates SET deleted_at = ? WHERE id = ?", &p![now_str(), p_["id"]]).await?;
    db.audit(&u, "workflow_template.print_template_delete", "workflow_template", n(&p_, "template_id").unwrap_or(0), &format!("Xóa mẫu in “{}”", st(&p_, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

// ── In phiếu / mẫu gợi ý Word (.docx) — port native từ extras.js, dùng engine `crate::requests::docx` ──
use crate::requests::docx;
const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
fn docx_response(name: &str, bytes: Vec<u8>) -> Response {
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    (
        [
            (header::CONTENT_TYPE, DOCX_MIME.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}")),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response()
}
fn read_upload(stored: &str) -> Option<Vec<u8>> {
    let dir = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    std::fs::read(std::path::Path::new(&dir).join(stored)).ok()
}
fn money_like(f: &Value) -> bool {
    ["money", "currency"].contains(&st(f, "type")) || (st(f, "type") == "formula" && st(f, "format") == "money")
}
pub(super) async fn setting_str(db: &mut Db, key: &str, default: &str) -> R<String> {
    if let Some(r) = db.row("SELECT value FROM settings WHERE key = ?", &p![key]).await? {
        if let Some(s_) = engine::parse(&r["value"], Value::Null).as_str() {
            if !s_.is_empty() {
                return Ok(s_.to_string());
            }
        }
    }
    Ok(default.to_string())
}
fn slug_docx(name: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in crate::tables_svc::unaccent(name).to_lowercase().chars() {
        if c.is_ascii_digit() || c.is_ascii_lowercase() {
            out.push(c);
            dash = false;
        } else if !dash {
            out.push('-');
            dash = true;
        }
    }
    out
}
// ── ngày giờ + số (khớp extras.js/fields.js của Node) ──
fn fmt_d(s_: &str) -> String {
    match (s_.get(8..10), s_.get(5..7), s_.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => String::new(),
    }
}
fn fmt_dt(s_: &str) -> String {
    s_.get(11..16).map_or_else(String::new, |t| format!("{t} {}", fmt_d(s_)))
}
fn fmt_date_vn(s_: &str) -> String {
    match (s_.get(8..10), s_.get(5..7), s_.get(0..4)) {
        (Some(d), Some(m), Some(y)) => {
            let time = if s_.len() > 10 { s_.get(11..16).map(|t| format!(" {t}")).unwrap_or_default() } else { String::new() };
            format!("{d}/{m}/{y}{time}")
        }
        _ => String::new(),
    }
}
/// Giây kể từ 1970 (lịch dân sự, bỏ qua múi giờ — hiệu hai mốc cùng múi nên triệt tiêu, như `new Date` của Node).
fn ts_secs(s_: &str) -> Option<i64> {
    let y: i64 = s_.get(0..4)?.parse().ok()?;
    let mo: i64 = s_.get(5..7)?.parse().ok()?;
    let d: i64 = s_.get(8..10)?.parse().ok()?;
    let hh: i64 = s_.get(11..13).and_then(|x| x.parse().ok()).unwrap_or(0);
    let mi: i64 = s_.get(14..16).and_then(|x| x.parse().ok()).unwrap_or(0);
    let se: i64 = s_.get(17..19).and_then(|x| x.parse().ok()).unwrap_or(0);
    let yy = if mo <= 2 { y - 1 } else { y };
    let era = (if yy >= 0 { yy } else { yy - 399 }) / 400;
    let yoe = yy - era * 400;
    let doy = (153 * (if mo > 2 { mo - 3 } else { mo + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + hh * 3600 + mi * 60 + se)
}
fn hours_between(a: &str, b: &str) -> Option<f64> {
    let h = (ts_secs(b)? - ts_secs(a)?) as f64 / 3600.0;
    (h >= 0.0).then(|| (h * 10.0).round() / 10.0)
}
fn is_empty_val(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s_) => s_.is_empty(),
        Value::Array(a) => a.is_empty(),
        _ => false,
    }
}
/// Giá trị hiển thị một trường (port `F.formatValue`); tên người / tên tệp tra DB.
async fn fmt_value(db: &mut Db, f: &Value, v: &Value) -> R<String> {
    if is_empty_val(v) {
        return Ok(String::new());
    }
    let num = || v.as_f64().or_else(|| v.as_str().and_then(|x| x.trim().parse().ok())).unwrap_or(0.0);
    let out = match st(f, "type") {
        "money" | "currency" => format!("{} đồng", kit::fmt_num(num(), 3)),
        "number" | "float" | "int" => kit::fmt_num(num(), 3),
        "formula" => {
            if st(f, "format") == "money" {
                format!("{} đồng", kit::fmt_num(num(), 3))
            } else {
                let dec = f.get("decimals").and_then(Value::as_u64).map_or(4, |x| x as usize);
                kit::fmt_num(num(), dec)
            }
        }
        "table_ref" => {
            if v.is_object() {
                let lbl = s(v, "label");
                if lbl.is_empty() { format!("#{}", s(v, "id")) } else { lbl }
            } else {
                text_of(v)
            }
        }
        "richtext" => kit::html_to_text(&text_of(v)),
        "date" | "datetime" => fmt_date_vn(&text_of(v)),
        "checkbox" => if truthy(Some(v)) { "Có".into() } else { "Không".into() },
        "user" => match int(v) {
            Some(i) => db.name_of(Some(i)).await?,
            None => String::new(),
        },
        "users" => {
            let ids = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else { vec![v.clone()] };
            let mut names = vec![];
            for x in &ids {
                if let Some(i) = int(x) {
                    names.push(db.name_of(Some(i)).await?);
                }
            }
            names.join(", ")
        }
        "select_multi" => {
            let arr = if v.is_array() { v.as_array().unwrap().iter().map(text_of).collect::<Vec<_>>() } else { vec![text_of(v)] };
            arr.join("; ")
        }
        "file" => {
            let ids = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else { vec![v.clone()] };
            let mut names = vec![];
            for x in &ids {
                if let Some(i) = int(x) {
                    if let Some(r) = db.row("SELECT original_name FROM files WHERE id = ? AND deleted_at IS NULL", &p![i]).await? {
                        let nm = s(&r, "original_name");
                        if !nm.is_empty() {
                            names.push(nm);
                        }
                    }
                }
            }
            names.join("; ")
        }
        "title" => String::new(),
        _ => text_of(v),
    };
    Ok(out)
}
/// Giá trị một ô bảng khi in (port `cellText`).
fn cell_text(c: &Value, v: &Value) -> String {
    if is_empty_val(v) {
        return String::new();
    }
    let num = || v.as_f64().or_else(|| v.as_str().and_then(|x| x.trim().parse().ok())).unwrap_or(0.0);
    match st(c, "type") {
        "money" => kit::fmt_num(num(), 3),
        "number" => kit::fmt_num(num(), 4),
        "date" => fmt_d(&text_of(v)),
        _ => text_of(v),
    }
}
/// Số tiền bằng chữ (port `K.moneyWords` của `requests/fieldkit`, giống bản `requests` Rust).
fn money_words(n_: f64) -> String {
    const D: [&str; 10] = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
    const UNITS: [&str; 6] = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];
    let neg = n_ < 0.0;
    let mut v = n_.abs().round() as u64;
    if v >= 1_000_000_000_000_000_000 {
        return format!("{v} đồng");
    }
    let mut groups = Vec::new();
    while v > 0 {
        groups.push((v % 1000) as usize);
        v /= 1000;
    }
    let mut parts: Vec<&str> = Vec::new();
    if neg {
        parts.push("âm");
    }
    for (i, &g) in groups.iter().enumerate().rev() {
        if g == 0 {
            continue;
        }
        let (h, t, u) = (g / 100, g % 100 / 10, g % 10);
        let full = i + 1 != groups.len();
        if full || h > 0 {
            parts.extend([D[h], "trăm"]);
        }
        match t {
            0 => {
                if u > 0 {
                    if full || h > 0 {
                        parts.push("linh");
                    }
                    parts.push(D[u]);
                }
            }
            1 => {
                parts.push("mười");
                if u == 5 {
                    parts.push("lăm");
                } else if u > 0 {
                    parts.push(D[u]);
                }
            }
            _ => {
                parts.extend([D[t], "mươi"]);
                match u {
                    0 => {}
                    1 => parts.push("mốt"),
                    4 => parts.push("tư"),
                    5 => parts.push("lăm"),
                    _ => parts.push(D[u]),
                }
            }
        }
        if !UNITS[i].is_empty() {
            parts.push(UNITS[i]);
        }
    }
    let s_ = if parts.is_empty() { "không".to_string() } else { parts.join(" ") };
    let mut c = s_.chars();
    let first: String = c.next().map(|x| x.to_uppercase().collect()).unwrap_or_default();
    format!("{first}{} đồng", c.as_str())
}

/// Dữ liệu điền mẫu in một phiếu (port `buildPrintData`).
async fn build_print_data(db: &mut Db, u: &User, j: &Value, t: &Value, include_comments: bool, link: &str) -> R<Map<String, Value>> {
    let (data, _hidden) = engine::visible_data(db, u, j, t).await?;
    let jid = n(j, "id").unwrap_or(0);
    let t0 = now_str();
    let visits = db
        .rows(
            "SELECT v.*, u.full_name AS assignee_name, e.full_name AS ended_name FROM wf_visits v \
             LEFT JOIN users u ON u.id = v.assignee_id LEFT JOIN users e ON e.id = v.ended_by WHERE v.job_id = ? ORDER BY v.id",
            &p![jid],
        )
        .await?;
    let cur = db.step(n(j, "current_step_id")).await?;
    let org_name = setting_str(db, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await?;
    let org_parent = setting_str(db, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await?;
    let dept = match n(t, "department_id") {
        Some(d) => db.row("SELECT name FROM departments WHERE id = ?", &p![d]).await?.map_or_else(String::new, |r| s(&r, "name")),
        None => String::new(),
    };
    let status = s(j, "status");
    let status_label = job_statuses().get(&status).map(text_of).unwrap_or_else(|| status.clone());
    let fail = {
        let fr = s(j, "fail_reason");
        if fr.is_empty() {
            String::new()
        } else {
            let fnote = s(j, "fail_note");
            if fnote.is_empty() { fr } else { format!("{fr}: {fnote}") }
        }
    };
    let tags: Vec<String> = db.rows("SELECT tag FROM wf_job_tags WHERE job_id = ? ORDER BY tag", &p![jid]).await?.iter().map(|r| s(r, "tag")).collect();
    let counter = j.get("counter_no").cloned().unwrap_or(Value::Null);
    let has_counter = truthy(Some(&counter));
    let so_phieu = if has_counter { counter.clone() } else { json!("") };
    let ma_tra_cuu = format!("{}{}", s(j, "code"), if has_counter { format!(" (số {})", text_of(&counter)) } else { String::new() });

    let visit_labels = visit_results();
    let mut cac_buoc = Vec::new();
    for v in &visits {
        let assignee = s(v, "assignee_name");
        let nguoi = match (n(v, "ended_by"), n(v, "assignee_id")) {
            (Some(eb), aid) if Some(eb) != aid => format!("{assignee} (thực hiện: {})", s(v, "ended_name")),
            _ => assignee,
        };
        let ended = s(v, "ended_at");
        let thoi_luong = match hours_between(&s(v, "started_at"), if ended.is_empty() { &t0 } else { &ended }) {
            Some(h) => format!("{} giờ", kit::fmt_num(h, 3)),
            None => String::new(),
        };
        let result = s(v, "result");
        let ket_qua = if result.is_empty() { String::new() } else { visit_labels.get(&result).map(text_of).unwrap_or(result) };
        cac_buoc.push(json!({
            "buoc": v.get("step_name").cloned().unwrap_or_else(|| json!("")),
            "nguoi_xu_ly": nguoi,
            "nhan_luc": fmt_dt(&s(v, "started_at")),
            "ket_thuc": if ended.is_empty() { "Đang xử lý".to_string() } else { fmt_dt(&ended) },
            "thoi_luong": thoi_luong,
            "ket_qua": ket_qua,
            "ghi_chu": s(v, "note"),
        }));
    }
    let mut thao_luan = Vec::new();
    if include_comments {
        for c in db
            .rows(
                "SELECT c.body, c.created_at, u.full_name FROM comments c JOIN users u ON u.id = c.user_id \
                 WHERE c.entity = 'workflow_job' AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY c.id",
                &p![jid],
            )
            .await?
        {
            thao_luan.push(json!({ "nguoi_viet": s(&c, "full_name"), "thoi_gian": fmt_dt(&s(&c, "created_at")), "noi_dung": s(&c, "body") }));
        }
    }

    let mut out = Map::new();
    out.insert("ma_phieu".into(), json!(s(j, "code")));
    out.insert("so_phieu".into(), so_phieu);
    out.insert("ma_tra_cuu".into(), json!(ma_tra_cuu));
    out.insert("tieu_de".into(), json!(s(j, "title")));
    out.insert("quy_trinh".into(), json!(s(t, "name")));
    out.insert("phong_phu_trach".into(), json!(dept));
    out.insert("trang_thai".into(), json!(status_label));
    out.insert("buoc_hien_tai".into(), json!(cur.as_ref().map_or_else(String::new, |c| s(c, "name"))));
    out.insert("nguoi_xu_ly".into(), json!(db.name_of(n(j, "assignee_id")).await?));
    out.insert("han_buoc".into(), json!(if status == "active" { fmt_d(&s(j, "step_due_at")) } else { String::new() }));
    out.insert("nguoi_tao".into(), json!(db.name_of(n(j, "created_by")).await?));
    out.insert("ngay_tao".into(), json!(fmt_d(&s(j, "created_at"))));
    out.insert("ngay_hoan_thanh".into(), json!(fmt_dt(&s(j, "completed_at"))));
    out.insert("ly_do_that_bai".into(), json!(fail));
    out.insert("mo_ta".into(), json!(s(j, "description")));
    out.insert("nhan".into(), json!(tags.join(", ")));
    out.insert("lien_ket".into(), json!(link));
    out.insert("ngay_in".into(), json!(fmt_dt(&t0)));
    out.insert("ngay".into(), json!(t0.get(8..10).unwrap_or("")));
    out.insert("thang".into(), json!(t0.get(5..7).unwrap_or("")));
    out.insert("nam".into(), json!(t0.get(0..4).unwrap_or("")));
    out.insert("co_quan".into(), json!(org_name));
    out.insert("co_quan_cap_tren".into(), json!(org_parent));
    out.insert("cac_buoc".into(), Value::Array(cac_buoc));
    out.insert("thao_luan".into(), Value::Array(thao_luan));

    for f in list(t, "fields") {
        if st(f, "type") == "title" {
            continue;
        }
        let key = st(f, "key");
        let v = data.get(key).cloned().unwrap_or(Value::Null);
        if st(f, "type") == "table" {
            let rows_v = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else { vec![] };
            let cols = list(f, "columns").to_vec();
            let rows_out: Vec<Value> = rows_v
                .iter()
                .map(|row| Value::Object(cols.iter().map(|c| (st(c, "key").to_string(), json!(cell_text(c, row.get(st(c, "key")).unwrap_or(&Value::Null))))).collect()))
                .collect();
            let tot = kit::table_totals(f, &v);
            for c in &cols {
                if let Some(tv) = tot.get(st(c, "key")) {
                    out.insert(format!("{key}_tong_{}", st(c, "key")), json!(cell_text(c, &json!(tv))));
                }
            }
            out.insert(key.to_string(), Value::Array(rows_out));
            continue;
        }
        out.insert(key.to_string(), json!(fmt_value(db, f, &v).await?));
        if money_like(f) {
            let words = if is_empty_val(&v) { String::new() } else { money_words(v.as_f64().or_else(|| v.as_str().and_then(|x| x.trim().parse().ok())).unwrap_or(0.0)) };
            out.insert(format!("{key}_bang_chu"), json!(words));
        }
    }
    Ok(out)
}

/// GET `/templates/{id}/print-templates/sample` — tệp .docx mẫu gợi ý (các biến + bảng lặp).
pub async fn print_sample(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let steps = db.steps_of(n(&t, "id").unwrap_or(0)).await?;
    let step_map: HashMap<String, Value> = steps.iter().map(|x| (st(x, "step_key").to_string(), x.clone())).collect();
    let fields: Vec<Value> = list(&t, "fields").iter().filter(|f| st(f, "type") != "title").cloned().collect();

    let mut rows: Vec<(String, String)> = vec![
        ("Mã phiếu".into(), "{{ma_phieu}}".into()),
        ("Số phiếu".into(), "{{so_phieu}}".into()),
        ("Tiêu đề".into(), "{{tieu_de}}".into()),
        ("Người tạo".into(), "{{nguoi_tao}}, {{ngay_tao}}".into()),
        ("Trạng thái".into(), "{{trang_thai}} — {{buoc_hien_tai}}".into()),
    ];
    for f in fields.iter().filter(|f| st(f, "type") != "table") {
        let label = st(f, "label");
        let sk = st(f, "stage_key");
        let suffix = if !sk.is_empty() {
            step_map.get(sk).map(|x| format!(" (bước {})", text_of(&x["step_no"]))).unwrap_or_default()
        } else {
            String::new()
        };
        rows.push((format!("{label}{suffix}"), format!("{{{{{}}}}}", st(f, "key"))));
        if money_like(f) {
            rows.push((format!("{label} (bằng chữ)"), format!("{{{{{}_bang_chu}}}}", st(f, "key"))));
        }
    }
    rows.push(("Mã QR tra cứu".into(), "{{ma_qr}}".into()));

    let mut loops: Vec<docx::Loop> = Vec::new();
    for f in fields.iter().filter(|f| st(f, "type") == "table") {
        let key = st(f, "key").to_string();
        let columns: Vec<(String, String)> = list(f, "columns").iter().map(|c| (st(c, "label").to_string(), st(c, "key").to_string())).collect();
        let totals: Vec<(String, String)> = list(f, "columns")
            .iter()
            .filter(|c| ["number", "money"].contains(&st(c, "type")))
            .map(|c| (st(c, "key").to_string(), format!("{{{{{key}_tong_{}}}}}", st(c, "key"))))
            .collect();
        loops.push(docx::Loop { title: st(f, "label").to_string(), name: key, columns, totals });
    }
    loops.push(docx::Loop {
        title: "Các bước xử lý".into(),
        name: "cac_buoc".into(),
        columns: [("Bước", "buoc"), ("Người xử lý", "nguoi_xu_ly"), ("Nhận lúc", "nhan_luc"), ("Kết thúc", "ket_thuc"), ("Kết quả, ghi chú", "ket_qua")]
            .iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect(),
        totals: vec![],
    });
    loops.push(docx::Loop {
        title: "Thảo luận (in khi mẫu bật “in kèm thảo luận”)".into(),
        name: "thao_luan".into(),
        columns: [("Người viết", "nguoi_viet"), ("Thời gian", "thoi_gian"), ("Nội dung", "noi_dung")].iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
        totals: vec![],
    });

    let org_name = setting_str(&mut db, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await?;
    let org_parent = setting_str(&mut db, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await?;
    let note = "Mẫu gợi ý do hệ thống tạo. Có thể sửa định dạng, thêm bớt biến (tên biến đặt trong cặp ngoặc nhọn kép); dòng bảng có biến bắt đầu bằng dấu # được lặp cho từng dòng dữ liệu.";
    let buf = docx::sample(&org_parent, &org_name, "PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH", st(&t, "name"), &rows, &loops, note);
    let code = s(&t, "code");
    let base = if code.is_empty() { "qt".to_string() } else { code };
    Ok(docx_response(&format!("mau-in-{}.docx", crate::tables_svc::unaccent(&base)), buf))
}

/// GET `/jobs/{id}/print/{pid}` — in phiếu theo mẫu .docx (điền biến + QR + lặp dòng bước/thảo luận).
pub async fn print_docx(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path((id, pid)): Path<(String, String)>, Query(q): Q) -> Out {
    let mut db = w.log(&u).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let tid = n(&j, "template_id").unwrap_or(0);
    let t = db.tpl_any(tid).await?;
    let p = db
        .row("SELECT * FROM wf_print_templates WHERE id = ? AND template_id = ? AND deleted_at IS NULL", &p![id_param(&pid)?, tid])
        .await?
        .ok_or_else(|| nf("Không tìm thấy mẫu in của quy trình này"))?;
    let f = db.row("SELECT stored_path FROM files WHERE id = ? AND deleted_at IS NULL", &p![p["file_id"]]).await?.ok_or_else(|| nf("Tệp mẫu in đã bị xóa"))?;
    let buf = read_upload(&s(&f, "stored_path")).ok_or_else(|| nf("Tệp mẫu in đã bị xóa"))?;
    let with_comments = match q.get("comments") {
        Some(c) => c.as_str() == "1",
        None => truthy(p.get("include_comments")),
    };
    let head = |k: &str| h.get(k).and_then(|v| v.to_str().ok());
    let link = format!("{}://{}/#/workflow/jobs/{}", head("x-forwarded-proto").unwrap_or("http"), head("host").unwrap_or(""), n(&j, "id").unwrap_or(0));
    let data = build_print_data(&mut db, &u, &j, &t, with_comments, &link).await?;
    let lookup = data.get("ma_tra_cuu").and_then(Value::as_str).unwrap_or("").to_string();
    let out = docx::render_with_qr(&buf, &data, &link, &lookup).map_err(|e| bad(format!("Không điền được mẫu in: {e}")))?;
    db.audit(&u, "workflow_job.print_docx", "workflow_job", n(&j, "id").unwrap_or(0), &format!("In phiếu {} theo mẫu “{}”{}", s(&j, "code"), s(&p, "name"), if with_comments { " (kèm thảo luận)" } else { "" })).await?;
    w.commit(db).await?;
    Ok(docx_response(&format!("{}-{}.docx", s(&j, "code"), slug_docx(&s(&p, "name"))), out))
}
