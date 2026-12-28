//! drive — kiểm kê ra Excel và tải nhiều mục dưới dạng tệp nén. Cả hai đi theo đúng quyền xem:
//! chỉ lấy những gì `list_children` trả cho chính người gọi.

use super::*;
use std::io::Write;

const MAX_ENTRIES: usize = 5000;
const MAX_ZIP_FILES: usize = 1000;
const MAX_ZIP_BYTES: i64 = 200 * MB;

/// Duyệt một nơi chứa và mọi thư mục con mà người gọi xem được. Trả (đường dẫn thư mục, dòng).
async fn walk(svc: &DriveService, cx: &Cx<'_>, start: Cont, inherited: i32, prefix: String) -> Vec<(String, Value)> {
    let mut out = vec![];
    let mut stack = vec![(start, inherited, prefix)];
    let mut seen = 0usize;
    while let Some((cont, inherited, path)) = stack.pop() {
        let (folders, files) = svc.list_children(cx, &cont, inherited).await;
        for f in folders {
            let Some(row) = svc.get_folder(vi(&f, "id")).await else { continue };
            let a = svc.access(cx, "folder", &row).await;
            if a.level < VIEW || a.trashed { continue; }
            let ids: Vec<i64> = a.chain.iter().map(|x| vi(x, "id")).collect();
            let child = Cont { space: vs(&row, "space"), owner_id: oi(&row, "owner_id"), department_id: oi(&row, "department_id"), folder_id: Some(vi(&row, "id")), level: a.level, folder: None };
            let inner = format!("{path}{}/", vs(&f, "name"));
            out.push((path.clone(), f));
            stack.push((child, DriveService::share_level_from(cx, None, &ids), inner));
            seen += 1;
        }
        for f in files {
            out.push((path.clone(), f));
            seen += 1;
        }
        if seen >= MAX_ENTRIES { break; }
    }
    out.truncate(MAX_ENTRIES);
    out
}

fn attachment(name: &str, ctype: &str, body: Vec<u8>) -> Response {
    let encoded: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    (
        [
            (axum::http::header::CONTENT_TYPE, ctype.to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{encoded}")),
        ],
        body,
    )
        .into_response()
}

/// `GET /api/drive/export?space=&dept=&folder=` — danh sách kiểm kê của nơi đang xem.
pub(super) async fn export_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let cx = svc.cx(&u).await;
    let (cont, inherited, label) = match q.get("folder").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0) {
        Some(id) => {
            let (row, a) = load_item(&svc, &cx, "folder", id, VIEW, false).await?;
            let ids: Vec<i64> = a.chain.iter().map(|x| vi(x, "id")).collect();
            let c = Cont { space: vs(&row, "space"), owner_id: oi(&row, "owner_id"), department_id: oi(&row, "department_id"), folder_id: Some(id), level: a.level, folder: None };
            (c, DriveService::share_level_from(&cx, None, &ids), vs(&row, "name"))
        }
        None => {
            let space = q.get("space").map(String::as_str).filter(|s| SPACES.contains(s)).unwrap_or("my");
            let dept = if space == "dept" { q.get("dept").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0).or(u.department_id) } else { None };
            if space == "dept" && dept.is_none() { return bad("Bạn chưa thuộc phòng ban nào"); }
            let owner = if space == "my" { Some(u.id) } else { None };
            let level = svc.space_level(&cx, space, owner, dept);
            if level < VIEW { return forb("Bạn không có quyền xem tài liệu của không gian này"); }
            let label = match space { "my" => "Tai lieu cua toi", "dept" => "Tai lieu phong", _ => "Tai lieu co quan" };
            (Cont { space: space.into(), owner_id: owner, department_id: dept, folder_id: None, level, folder: None }, NONE, label.to_string())
        }
    };
    let rows = walk(&svc, &cx, cont, inherited, String::new()).await;
    let count = rows.len();
    let locked = crate::drive_sign::locked_files(&svc.db).await;
    let build = || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let bold = rust_xlsxwriter::Format::new().set_bold();
        let ws = wb.add_worksheet();
        for (c, (h, w)) in [("Thư mục", 45.0), ("Tên", 45.0), ("Loại", 14.0), ("Kích thước (byte)", 18.0), ("Phiên bản", 10.0), ("Người tạo", 26.0), ("Cập nhật", 20.0), ("Khóa trình ký", 14.0)].into_iter().enumerate() {
            ws.write_string_with_format(0, c as u16, h, &bold)?;
            ws.set_column_width(c as u16, w)?;
        }
        ws.set_freeze_panes(1, 0)?;
        for (i, (path, r)) in rows.iter().enumerate() {
            let line = i as u32 + 1;
            let folder = vs(r, "type") == "folder";
            ws.write_string(line, 0, path)?;
            ws.write_string(line, 1, vs(r, "name"))?;
            ws.write_string(line, 2, if folder { "Thư mục" } else if vs(r, "kind") == "doc" { "Tài liệu" } else { "Tệp" })?;
            if !folder {
                ws.write_number(line, 3, vi(r, "size") as f64)?;
                ws.write_number(line, 4, vi(r, "version") as f64)?;
            }
            ws.write_string(line, 5, vs(r, "created_by_name"))?;
            ws.write_string(line, 6, vs(r, "updated_at"))?;
            if !folder && locked.contains(&vi(r, "id")) {
                ws.write_string(line, 7, "Có")?;
            }
        }
        wb.save_to_buffer()
    };
    let bytes = build().map_err(|_| e_bad("Không tạo được tệp Excel"))?;
    svc.audit(Some(u.id), "drive.export", "drive", None, &format!("Xuất danh sách kiểm kê {count} mục ({label})"), None).await;
    Ok(attachment(&format!("kiem-ke-{label}.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes))
}

/// `GET /api/drive/zip?items=file:3,folder:5` — tải nhiều mục thành một tệp nén, giữ cấu trúc thư mục.
pub(super) async fn zip_items(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let cx = svc.cx(&u).await;
    let wanted: Vec<(String, i64)> = q
        .get("items")
        .map(|s| s.split(',').filter_map(|x| x.split_once(':')).filter_map(|(t, id)| Some((t.to_string(), id.parse::<i64>().ok()?))).filter(|(t, _)| t == "file" || t == "folder").take(200).collect())
        .unwrap_or_default();
    if wanted.is_empty() { return bad("Chưa chọn mục cần tải"); }
    let mut files: Vec<(String, Value)> = vec![];
    for (typ, id) in &wanted {
        let (row, a) = load_item(&svc, &cx, typ, *id, VIEW, false).await?;
        if typ == "file" {
            files.push((String::new(), row));
            continue;
        }
        let ids: Vec<i64> = a.chain.iter().map(|x| vi(x, "id")).collect();
        let cont = Cont { space: vs(&row, "space"), owner_id: oi(&row, "owner_id"), department_id: oi(&row, "department_id"), folder_id: Some(*id), level: a.level, folder: None };
        let inner = walk(&svc, &cx, cont, DriveService::share_level_from(&cx, None, &ids), format!("{}/", vs(&row, "name"))).await;
        files.extend(inner.into_iter().filter(|(_, r)| vs(r, "type") == "file"));
    }
    if files.len() > MAX_ZIP_FILES { return bad("Tối đa 1.000 tệp mỗi lần tải; hãy chọn ít hơn"); }
    let total: i64 = files.iter().map(|(_, r)| vi(r, "size")).sum();
    if total > MAX_ZIP_BYTES { return bad("Tổng dung lượng vượt 200 MB; hãy chọn ít hơn"); }
    // Đường dẫn trên đĩa tra trước, việc nén chạy ở luồng riêng.
    let mut plan: Vec<(String, std::path::PathBuf)> = vec![];
    let mut skipped: Vec<String> = vec![];
    for (path, r) in &files {
        let Some(it) = svc.get_file(vi(r, "id")).await else { continue };
        let name = format!("{path}{}", vs(&it, "name")).replace('\\', "_").replace("../", "_");
        let row = one(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(&it, "current_file_id"))]).await;
        match row.filter(|_| vs(&it, "kind") != "doc").and_then(|f| svc.abs_path(&f)) {
            Some(p) => plan.push((name, p)),
            None => skipped.push(name),
        }
    }
    let count = plan.len();
    let bytes = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
        let mut zw = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let mut used = std::collections::HashSet::new();
        for (name, path) in plan {
            let mut name = name;
            while !used.insert(name.to_lowercase()) { name = format!("trung-{name}"); }
            zw.start_file(name, opt).map_err(std::io::Error::other)?;
            std::io::copy(&mut std::fs::File::open(path)?, &mut zw)?;
        }
        if !skipped.is_empty() {
            zw.start_file("_khong-kem-duoc.txt", opt).map_err(std::io::Error::other)?;
            zw.write_all(format!("Tài liệu soạn thảo (hãy dùng Xuất Word) hoặc tệp không còn trên máy chủ:\r\n{}", skipped.join("\r\n")).as_bytes())?;
        }
        Ok(zw.finish().map_err(std::io::Error::other)?.into_inner())
    })
    .await
    .map_err(|_| e_bad("Không tạo được tệp nén"))?
    .map_err(DriveService::io_err)?;
    svc.audit(Some(u.id), "drive.download_zip", "drive", None, &format!("Tải {count} tệp dạng nén"), None).await;
    Ok(attachment("tai-lieu.zip", "application/zip", bytes))
}
