//! Dòng 617 — MẪU IN PHIẾU LƯƠNG bằng tệp Word (.docx) do **chính cơ quan tự thiết kế**.
//!
//! Trước đây chỉ xuất được `.xlsx` theo khuôn cố định trong mã. Nay HC-TH soạn phiếu lương trong Word,
//! đặt các chỗ điền dạng `{{ma_cot}}`, tải lên làm mẫu, rồi in cho từng người trong kỳ lương.
//!
//! An toàn dữ liệu lương (đây là dữ liệu nhạy cảm nhất của cơ quan):
//! * Đặt mẫu và in đều cần quyền **lập bảng lương**; người thường không đụng tới tuyến nào ở đây.
//! * Chỉ in được **kỳ lương có thật** và **người có trong kỳ đó** — không nhận danh sách người tùy ý.
//! * Mẫu lấy từ tệp do **chính người đặt mẫu vừa tải lên** (giống mẫu văn bản nhân sự), không nhận
//!   `file_id` trỏ vào tệp bất kỳ đã có trong hệ thống — nếu không, đặt mẫu thành cách đọc trộm tệp.
//! * Chỗ điền nào không có số liệu thì để TRỐNG và **liệt kê ra**, chứ không điền đại giá trị khác.
use super::svc::{def_of, load_period, period_rows, value_of, PERM_MANAGE};
use super::{bad, forb, id_of, notf, ok, Db, R};
use crate::auth::AuthUser;
use crate::meetings::{now_str, Out};
use crate::tables_svc::{all, insert_id, one, run, vi, vs, P};
use axum::extract::{Extension, Path};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

/// Mỗi lần in tối đa bấy nhiêu phiếu: một kỳ lương cả Ban vẫn đủ, mà không ai kéo sập máy chủ.
const TOI_DA_MOT_LAN: usize = 300;

fn txt(b: &Value, k: &str, max: usize) -> Option<String> {
    b.get(k).and_then(Value::as_str).map(|s| s.trim().chars().take(max).collect::<String>()).filter(|s| !s.is_empty())
}

fn upload_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
}

async fn doc_tep(db: &sqlx::SqlitePool, id: i64) -> R<(Value, Vec<u8>)> {
    let f = one(db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| notf("Không tìm thấy tệp mẫu"))?;
    let p = upload_dir().join(vs(&f, "stored_path"));
    let buf = std::fs::read(&p).map_err(|_| bad("Tệp mẫu đã bị mất trên máy chủ"))?;
    Ok((f, buf))
}

/// Tên tệp an toàn từ họ tên: bỏ dấu, chỉ giữ chữ-số-gạch. Tên có dấu hoặc dấu gạch chéo lọt vào tên
/// tệp là mỗi máy mở ra một kiểu, tệ hơn là ghi đè nhầm chỗ.
fn ten_tep(s: &str) -> String {
    let un = crate::tables_svc::unaccent(s);
    let mut out = String::new();
    let mut gach = false;
    for c in un.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            gach = false;
        } else if !gach && !out.is_empty() {
            out.push('-');
            gach = true;
        }
    }
    out.trim_matches('-').chars().take(60).collect()
}

/// Số tiền kiểu Việt: 1.234.567. Mẫu Word in ra phải đọc được bằng mắt, không phải 1234567.
fn tien(f: f64) -> String {
    let am = f < 0.0;
    let n = f.abs().round() as i64;
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(c);
    }
    if am {
        format!("-{out}")
    } else {
        out
    }
}

// ───────────────────────── danh mục mẫu ─────────────────────────

pub(super) async fn list(Extension(db): Db, AuthUser(u): AuthUser) -> Out {
    super::need(&u, &[PERM_MANAGE])?;
    let rows = all(
        &db.0,
        "SELECT t.id, t.name, t.description, t.file_id, t.placeholders, t.active, t.created_at, f.original_name, f.size \
         FROM pr_print_templates t LEFT JOIN files f ON f.id = t.file_id WHERE t.deleted_at IS NULL ORDER BY t.id DESC",
        &[],
    )
    .await;
    ok(json!({ "rows": rows, "total": rows.len() }))
}

pub(super) async fn create(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    super::need(&u, &[PERM_MANAGE])?;
    let Some(name) = txt(&b, "name", 200) else { return Err(bad("Thiếu tên mẫu in")) };
    let Some(fid) = b.get("file_id").and_then(Value::as_i64).filter(|x| *x > 0) else { return Err(bad("Thiếu tệp mẫu (.docx)")) };
    let (f, buf) = doc_tep(&db.0, fid).await?;
    // Tệp phải do CHÍNH người này vừa tải lên và chưa gắn vào đâu: nếu không, đặt mẫu sẽ thành cách
    // đọc trộm một tệp bất kỳ trong hệ thống (in ra là thấy nội dung).
    if vi(&f, "uploaded_by") != u.id || f.get("entity").is_some_and(|x| !x.is_null()) {
        return Err(bad("Tệp mẫu không hợp lệ (hãy tải tệp lên lại)"));
    }
    let ph = crate::docx_template::list_placeholders(&buf).map_err(|_| bad("Tệp không phải tài liệu Word (.docx) hợp lệ"))?;
    if one(&db.0, "SELECT id FROM pr_print_templates WHERE name = ? AND deleted_at IS NULL", &[P::S(name.clone())]).await.is_some() {
        return Err(bad("Đã có mẫu in trùng tên"));
    }
    let t = now_str();
    let id = insert_id(
        &db.0,
        "INSERT INTO pr_print_templates (name, description, file_id, placeholders, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
        &[
            P::S(name.clone()),
            txt(&b, "description", 1000).map_or(P::N, P::S),
            P::I(fid),
            P::S(serde_json::to_string(&ph).unwrap_or_default()),
            P::I(u.id),
            P::S(t.clone()),
            P::S(t),
        ],
    )
    .await?;
    run(&db.0, "UPDATE files SET entity = 'pr_print_template', entity_id = ? WHERE id = ?", &[P::I(id), P::I(fid)]).await?;
    super::audit(&db.0, u.id, "payroll.print_template.create", "pr_print_template", Some(id), &format!("Thêm mẫu in phiếu lương: {name}"), None).await;
    ok(json!({ "id": id, "placeholders": ph }))
}

pub(super) async fn update(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    super::need(&u, &[PERM_MANAGE])?;
    let id = id_of(&id)?;
    let cu = one(&db.0, "SELECT * FROM pr_print_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| notf("Không tìm thấy mẫu in"))?;
    let name = txt(&b, "name", 200).unwrap_or_else(|| vs(&cu, "name"));
    let desc = txt(&b, "description", 1000).or_else(|| Some(vs(&cu, "description")).filter(|x| !x.is_empty()));
    let act = b.get("active").and_then(Value::as_bool).unwrap_or(vi(&cu, "active") != 0) as i64;
    run(
        &db.0,
        "UPDATE pr_print_templates SET name = ?, description = ?, active = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
        &[P::S(name.clone()), desc.map_or(P::N, P::S), P::I(act), P::S(now_str()), P::I(id)],
    )
    .await?;
    super::audit(&db.0, u.id, "payroll.print_template.update", "pr_print_template", Some(id), &format!("Sửa mẫu in phiếu lương: {name}"), None).await;
    ok(json!({"ok": true}))
}

pub(super) async fn delete(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    super::need(&u, &[PERM_MANAGE])?;
    let id = id_of(&id)?;
    let n = run(&db.0, "UPDATE pr_print_templates SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[P::S(now_str()), P::I(id)]).await?;
    if n == 0 {
        return Err(notf("Không tìm thấy mẫu in"));
    }
    super::audit(&db.0, u.id, "payroll.print_template.delete", "pr_print_template", Some(id), "Xóa mẫu in phiếu lương", None).await;
    ok(json!({"ok": true}))
}

// ───────────────────────── in phiếu ─────────────────────────

/// Dữ liệu điền vào một phiếu: thông tin người + **mọi cột của kỳ lương** theo mã cột, kèm bản `*_so`
/// (số thô) để mẫu nào cần tính tiếp vẫn dùng được.
fn du_lieu(p: &Value, def: &super::svc::Def, row: &super::svc::Row) -> Map<String, Value> {
    let mut d = Map::new();
    d.insert("ho_ten".into(), json!(row.full_name.clone()));
    d.insert("chuc_vu".into(), row.title.clone());
    d.insert("phong".into(), row.department_name.clone());
    d.insert("ky_luong".into(), json!(vs(p, "name")));
    d.insert("thang".into(), json!(vs(p, "month")));
    d.insert("nam".into(), json!(vs(p, "year")));
    for c in &def.columns {
        let v = value_of(def, row, &c.code);
        let text = match &v {
            Value::Number(n) => tien(n.as_f64().unwrap_or(0.0)),
            Value::String(s) => s.clone(),
            Value::Bool(b) => (if *b { "Có" } else { "Không" }).to_string(),
            _ => String::new(),
        };
        d.insert(c.code.clone(), json!(text));
        d.insert(format!("{}_so", c.code), v);
    }
    d
}

/// `POST /api/payroll/periods/{id}/payslips` — in phiếu lương theo mẫu Word tự thiết kế.
/// Một người ⇒ trả thẳng .docx; nhiều người ⇒ .zip.
pub(super) async fn payslips(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<Value>) -> Out {
    crate::meetings::guard_csrf(&h)?;
    super::need(&u, &[PERM_MANAGE])?;
    let pid = id_of(&id)?;
    let p = load_period(&db.0, pid).await?;
    let Some(tid) = b.get("template_id").and_then(Value::as_i64).filter(|x| *x > 0) else { return Err(bad("Chưa chọn mẫu in")) };
    let t = one(&db.0, "SELECT * FROM pr_print_templates WHERE id = ? AND deleted_at IS NULL AND active = 1", &[P::I(tid)])
        .await
        .ok_or_else(|| notf("Không tìm thấy mẫu in đang dùng"))?;
    let (_, tpl) = doc_tep(&db.0, vi(&t, "file_id")).await?;

    let def = def_of(&p);
    let rows = period_rows(&db.0, pid).await;
    // Chỉ in người CÓ TRONG KỲ: không nhận danh sách người tùy ý rồi in phiếu rỗng mang tên họ.
    let xin: Vec<i64> = b.get("user_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    let chon: Vec<&super::svc::Row> = if xin.is_empty() { rows.iter().collect() } else { rows.iter().filter(|r| xin.contains(&r.user_id)).collect() };
    if chon.is_empty() {
        return Err(bad("Không có ai trong kỳ lương này để in phiếu"));
    }
    if !xin.is_empty() && chon.len() != xin.iter().collect::<BTreeSet<_>>().len() {
        return Err(bad("Có người không nằm trong kỳ lương này"));
    }
    if chon.len() > TOI_DA_MOT_LAN {
        return Err(bad(format!("Mỗi lần in tối đa {TOI_DA_MOT_LAN} phiếu")));
    }

    // Chỗ điền nào mẫu có mà kỳ lương không có số liệu: để TRỐNG và nói ra, đừng điền đại.
    let co: BTreeSet<String> = du_lieu(&p, &def, chon[0]).keys().cloned().collect();
    let thieu: Vec<String> = serde_json::from_str::<Vec<String>>(&vs(&t, "placeholders"))
        .unwrap_or_default()
        .into_iter()
        .filter(|k| !co.contains(k.split('|').next().unwrap_or(k).trim()))
        .collect();

    let mut outs: Vec<(String, Vec<u8>)> = vec![];
    let mut used: BTreeSet<String> = BTreeSet::new();
    for r in &chon {
        let data = Value::Object(du_lieu(&p, &def, r));
        let doc = crate::docx_template::render_docx(&tpl, &data).map_err(|e| bad(format!("Không in được phiếu từ mẫu: {e}")))?;
        let base = format!("phieu-luong-{}-{}.docx", vs(&p, "month"), ten_tep(&r.full_name));
        let mut name = base.clone();
        let mut n = 2;
        while used.contains(&name) {
            name = base.replacen(".docx", &format!("-{n}.docx"), 1);
            n += 1;
        }
        used.insert(name.clone());
        outs.push((name, doc));
    }
    super::audit(
        &db.0,
        u.id,
        "payroll.payslip.print",
        "pr_period",
        Some(pid),
        &format!("In {} phiếu lương kỳ “{}” theo mẫu “{}”", outs.len(), vs(&p, "name"), vs(&t, "name")),
        None,
    )
    .await;

    let (ten, body, mime) = if outs.len() == 1 {
        let (n, b) = outs.remove(0);
        (n, b, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    } else {
        let zip = dong_goi(&outs)?;
        (format!("phieu-luong-{}.zip", vs(&p, "month")), zip, "application/zip")
    };
    let mut res = (
        [
            (axum::http::header::CONTENT_TYPE, mime.to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename=\"{ten}\"")),
        ],
        body,
    )
        .into_response();
    if !thieu.is_empty() {
        // Báo ngay trên đầu phản hồi, để màn hình nói được "mẫu có chỗ điền chưa có số liệu" mà vẫn tải về được.
        if let Ok(v) = axum::http::HeaderValue::from_str(&thieu.join(",")) {
            res.headers_mut().insert("X-Thieu-Cho-Dien", v);
        }
    }
    Ok(res)
}

fn dong_goi(files: &[(String, Vec<u8>)]) -> R<Vec<u8>> {
    use std::io::{Cursor, Write};
    let mut zw = zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
    let opts: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in files {
        zw.start_file(name, opts).map_err(|e| bad(format!("đóng gói: {e}")))?;
        zw.write_all(data).map_err(|e| bad(format!("đóng gói: {e}")))?;
    }
    Ok(zw.finish().map_err(|e| bad(format!("đóng gói: {e}")))?.into_inner())
}

pub(super) fn routes() -> Router<crate::AppState> {
    use axum::routing::{get, post, put};
    Router::new()
        .route("/api/payroll/print-templates", get(list).post(create))
        .route("/api/payroll/print-templates/{id}", put(update).delete(delete))
        .route("/api/payroll/periods/{id}/payslips", post(payslips))
}
