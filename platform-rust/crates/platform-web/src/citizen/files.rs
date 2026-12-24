//! Tải tệp đính kèm lên đơn/lượt tiếp — `POST /api/citizen/{kind}/{xid}/files` (multipart/form-data).
//! Khớp `server/modules/citizen/routes.js` (`r.post('/:kind/:xid/files', …)`) + `server/core/files.js` (`register`).
//! axum CHƯA bật feature `multipart` (không sửa Cargo.toml) → tự phân tích body `multipart/form-data`.
//! Tệp không qua nhật ký lõi; chỉ ghi lịch sử nội bộ + nhật ký hệ thống (số vào sổ + SỐ tệp, KHÔNG ghi tên tệp ở cả hai nơi).

use super::*;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use std::path::PathBuf;

/// Đuôi tệp bị chặn (khớp `BLOCKED_EXT` của `files.js`).
const BLOCKED_EXT: [&str; 36] = [
    "exe", "bat", "cmd", "com", "scr", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "msi", "msp", "dll", "cpl", "hta", "jar", "lnk", "reg", "sh", "php", "asp",
    "aspx", "jsp", "html", "htm", "svg", "msc", "gadget", "application", "pif", "ins", "inf", "job", "ws",
];

struct FilePart {
    filename: String,
    mime: String,
    data: Vec<u8>,
}

fn find_sub(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from > hay.len() {
        return None;
    }
    hay[from..].windows(needle.len()).position(|w| w == needle).map(|p| p + from)
}

/// Lấy boundary từ Content-Type `multipart/form-data; boundary=...` (bỏ ngoặc kép nếu có).
fn boundary_of(ct: &str) -> Option<String> {
    let lower = ct.to_ascii_lowercase();
    if !lower.starts_with("multipart/form-data") {
        return None;
    }
    let pos = lower.find("boundary=")? + "boundary=".len();
    let raw = ct[pos..].trim();
    let raw = raw.split(';').next().unwrap_or(raw).trim();
    let raw = raw.trim_matches('"');
    (!raw.is_empty()).then(|| raw.to_string())
}

/// Giá trị thuộc tính `key="..."` trong một dòng Content-Disposition.
fn attr(line: &str, key: &str) -> Option<String> {
    let pat = format!("{key}=\"");
    let start = line.find(&pat)? + pat.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

/// Phân tích body multipart → các phần có `name="files"` và có filename.
fn parse_files(body: &[u8], boundary: &str) -> Vec<FilePart> {
    let delim = format!("--{boundary}");
    let d = delim.as_bytes();
    let mut positions = vec![];
    let mut i = 0;
    while let Some(p) = find_sub(body, d, i) {
        positions.push(p);
        i = p + d.len();
    }
    let mut out = vec![];
    for w in positions.windows(2) {
        let (a, b) = (w[0], w[1]);
        let mut p = a + d.len();
        if body.get(p..p + 2) == Some(b"--") {
            break; // delimiter kết thúc
        }
        if body.get(p..p + 2) == Some(b"\r\n") {
            p += 2;
        }
        let mut seg = &body[p..b];
        if seg.ends_with(b"\r\n") {
            seg = &seg[..seg.len() - 2];
        }
        let Some(hdr_end) = find_sub(seg, b"\r\n\r\n", 0) else { continue };
        let headers = String::from_utf8_lossy(&seg[..hdr_end]);
        let content = &seg[hdr_end + 4..];
        let (mut name, mut filename, mut mime) = (None, None, "application/octet-stream".to_string());
        for line in headers.split("\r\n") {
            let l = line.trim();
            let low = l.to_ascii_lowercase();
            if low.starts_with("content-disposition:") {
                name = attr(l, "name");
                filename = attr(l, "filename");
            } else if low.starts_with("content-type:") {
                if let Some(v) = l.splitn(2, ':').nth(1) {
                    let v = v.trim();
                    if !v.is_empty() {
                        mime = v.to_string();
                    }
                }
            }
        }
        if name.as_deref() == Some("files") {
            if let Some(fname) = filename.filter(|f| !f.is_empty()) {
                out.push(FilePart { filename: fname, mime, data: content.to_vec() });
            }
        }
    }
    out
}

fn ext_of(name: &str) -> String {
    match name.rsplit_once('.') {
        Some((_, e)) if !e.is_empty() && !e.contains('/') && !e.contains('\\') => format!(".{}", e.to_ascii_lowercase()),
        _ => String::new(),
    }
}

fn upload_dir() -> PathBuf {
    PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
}

/// Giới hạn body cho route tải tệp (byte) — khớp UPLOAD_MAX_MB (mặc định 50MB), cộng overhead multipart.
pub(super) fn body_limit() -> usize {
    let mb: usize = std::env::var("UPLOAD_MAX_MB").ok().and_then(|x| x.parse().ok()).unwrap_or(50);
    (mb + 8) * 1024 * 1024
}

/// Kiểm quyền đính kèm cho đơn/lượt tiếp; trả về (entity, code).
async fn file_target(db: &SqlitePool, u: &User, kind: &str, id: i64) -> R<(&'static str, String)> {
    if id <= 0 {
        return Err(not_found("Không tìm thấy"));
    }
    match kind {
        "petitions" => {
            let p = get_petition(db, id).await.ok_or_else(|| not_found("Không tìm thấy đơn"))?;
            need(can_work_petition(u, &p) || can_receive(u), "Bạn không có quyền đính kèm tệp vào đơn này")?;
            Ok(("citizen_petition", s(&p, "code")))
        }
        "receptions" => {
            let x = get_reception(db, id).await.ok_or_else(|| not_found("Không tìm thấy lượt tiếp"))?;
            need(can_receive(u) || io(&x, "created_by") == Some(u.id), "Bạn không có quyền đính kèm tệp vào lượt tiếp này")?;
            Ok(("citizen_reception", s(&x, "code")))
        }
        _ => Err(not_found("Không tìm thấy")),
    }
}

/// Ghi metadata tệp sau khi ghi đĩa (khớp `register` của `files.js`).
async fn register(db: &SqlitePool, uid: i64, part: &FilePart, rel: &str, sha: &str, ent: &str, eid: i64) -> R<Value> {
    let mime = if part.mime.is_empty() { "application/octet-stream".to_string() } else { part.mime.clone() };
    let id = insert_id(
        db,
        "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[
            P::S(cut(&part.filename, 255)),
            p_s(rel),
            p_s(&mime),
            P::I(part.data.len() as i64),
            p_s(sha),
            P::I(uid),
            p_s(ent),
            P::I(eid),
            P::S(now()),
        ],
    )
    .await?;
    Ok(json!({ "id": id, "original_name": cut(&part.filename, 255), "size": part.data.len() }))
}

async fn do_upload(db: &SqlitePool, u: &User, kind: &str, id: i64, h: &HeaderMap, body: &Bytes) -> R<Value> {
    guard_csrf(h)?;
    let (ent, code) = file_target(db, u, kind, id).await?;
    let ct = h.get(axum::http::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let boundary = boundary_of(ct).ok_or_else(|| bad("Yêu cầu tải tệp không hợp lệ (thiếu multipart/form-data)"))?;
    let parts = parse_files(body, &boundary);
    if parts.len() > 20 {
        return Err(bad("Chỉ tải lên tối đa 20 tệp mỗi lần"));
    }
    let dir_rel = {
        let t = today();
        format!("{}/{}", &t[0..4], &t[5..7])
    };
    let base = upload_dir();
    let dir = base.join(&t_slash(&dir_rel));
    if std::fs::create_dir_all(&dir).is_err() {
        return Err(fail(StatusCode::INTERNAL_SERVER_ERROR, "Không ghi được tệp lên máy chủ"));
    }
    let mut out = vec![];
    for part in &parts {
        let ext = ext_of(&part.filename);
        if !ext.is_empty() && BLOCKED_EXT.contains(&ext.trim_start_matches('.')) {
            return Err(bad(format!("Không cho phép tải lên tệp có đuôi {ext}")));
        }
        let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
        let mut rnd = [0u8; 8];
        let _ = getrandom::fill(&mut rnd);
        let fname = format!("{ts}-{}", rnd.iter().map(|b| format!("{b:02x}")).collect::<String>());
        let rel = format!("{dir_rel}/{fname}");
        if std::fs::write(dir.join(&fname), &part.data).is_err() {
            return Err(fail(StatusCode::INTERNAL_SERVER_ERROR, "Không ghi được tệp lên máy chủ"));
        }
        let mut hasher = Sha256::new();
        hasher.update(&part.data);
        let sha = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>();
        out.push(register(db, u.id, part, &rel, &sha, ent, id).await?);
    }
    if !out.is_empty() {
        let he = if ent == "citizen_petition" { "petition" } else { "reception" };
        // Lịch sử chỉ ghi SỐ tệp: tên tệp (thường là "đơn tố cáo – họ tên…") không được lọt cho người xem lịch sử.
        hist(db, he, id, Some(u.id), "file", &format!("đính kèm {} tệp", out.len())).await;
        audit(db, u.id, "citizen.file.upload", ent, Some(id), &format!("{code}: đính kèm {} tệp", out.len())).await;
    }
    Ok(Value::Array(out))
}

fn t_slash(p: &str) -> String {
    p.replace('/', &std::path::MAIN_SEPARATOR.to_string())
}

pub(super) async fn upload_petitions(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, body: Bytes) -> Out {
    Ok(Json(do_upload(&db, &u, "petitions", id, &h, &body).await?).into_response())
}
pub(super) async fn upload_receptions(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, body: Bytes) -> Out {
    Ok(Json(do_upload(&db, &u, "receptions", id, &h, &body).await?).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boundary_parse() {
        assert_eq!(boundary_of("multipart/form-data; boundary=----abc123").as_deref(), Some("----abc123"));
        assert_eq!(boundary_of("multipart/form-data; boundary=\"xy z\"").as_deref(), Some("xy z"));
        assert_eq!(boundary_of("application/json"), None);
    }

    #[test]
    fn ext_and_blocked() {
        assert_eq!(ext_of("a.PDF"), ".pdf");
        assert_eq!(ext_of("noext"), "");
        assert!(BLOCKED_EXT.contains(&"exe"));
        assert!(BLOCKED_EXT.contains(&"svg"));
    }

    #[test]
    fn parse_two_files() {
        let b = "B0undary";
        let mut body = Vec::new();
        body.extend_from_slice(format!("--{b}\r\n").as_bytes());
        body.extend_from_slice(b"Content-Disposition: form-data; name=\"files\"; filename=\"a.txt\"\r\nContent-Type: text/plain\r\n\r\n");
        body.extend_from_slice(b"HELLO");
        body.extend_from_slice(format!("\r\n--{b}\r\n").as_bytes());
        body.extend_from_slice(b"Content-Disposition: form-data; name=\"other\"\r\n\r\n");
        body.extend_from_slice(b"ignored");
        body.extend_from_slice(format!("\r\n--{b}\r\n").as_bytes());
        body.extend_from_slice(b"Content-Disposition: form-data; name=\"files\"; filename=\"b.bin\"\r\n\r\n");
        body.extend_from_slice(b"\x00\x01\x02");
        body.extend_from_slice(format!("\r\n--{b}--\r\n").as_bytes());
        let parts = parse_files(&body, b);
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0].filename, "a.txt");
        assert_eq!(parts[0].mime, "text/plain");
        assert_eq!(parts[0].data, b"HELLO");
        assert_eq!(parts[1].filename, "b.bin");
        assert_eq!(parts[1].mime, "application/octet-stream");
        assert_eq!(parts[1].data, vec![0, 1, 2]);
    }
}
