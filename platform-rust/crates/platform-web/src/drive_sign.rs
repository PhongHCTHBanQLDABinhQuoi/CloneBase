//! drive — khóa trình ký và khối "Hồ sơ ký liên quan".
//! Liên kết do máy chủ ghi khi gửi trình ký; không tin `source_type` do trình duyệt gửi lên Ký điện tử,
//! nếu không ai cũng khóa được tệp của người khác.

use crate::tables_svc::{all, run, vi, vs, P, R};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashSet;

/// Hồ sơ ký còn chờ ký mà tệp gốc của nó là bản chép của liên kết.
const PENDING: &str = "FROM drive_sign_links l JOIN esign_docs d ON d.original_file_id = l.copy_file_id AND d.deleted_at IS NULL AND d.status = 'pending'";

pub(crate) async fn record(db: &SqlitePool, drive_file_id: i64, copy_file_id: i64, user_id: i64, locks: bool, now: &str) -> R<u64> {
    run(
        db,
        "INSERT INTO drive_sign_links (drive_file_id, copy_file_id, locks, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
        &[P::I(drive_file_id), P::I(copy_file_id), P::I(locks as i64), P::I(user_id), P::S(now.into())],
    )
    .await
}
/// Id các tệp Tài liệu đang bị khóa vì trình ký (khóa với MỌI người, kể cả quản trị).
pub(crate) async fn locked_files(db: &SqlitePool) -> HashSet<i64> {
    all(db, &format!("SELECT DISTINCT l.drive_file_id AS id {PENDING} WHERE l.locks = 1"), &[]).await.iter().map(|r| vi(r, "id")).collect()
}
/// Gắn cờ `sign_locked` lên các dòng tệp đang bị khóa. Chỉ thêm khóa khi đúng, để dạng JSON của
/// dòng thường giữ nguyên như bản Node.
pub(crate) fn mark(rows: &mut [Value], locked: &HashSet<i64>) {
    for r in rows {
        if vs(r, "type") == "file" && locked.contains(&vi(r, "id")) {
            r["sign_locked"] = json!(true);
        }
    }
}
/// Hồ sơ ký đã tạo từ tệp. Tiêu đề và người ký chỉ trả cho người trong cuộc (người trình, người ký,
/// người theo dõi); người khác chỉ thấy mã và trạng thái.
pub(crate) async fn related(db: &SqlitePool, drive_file_id: i64, user_id: i64) -> Vec<Value> {
    let docs = all(
        db,
        "SELECT d.id, d.code, d.title, d.status, d.created_by, d.created_at, d.completed_at, d.final_file_id, u.full_name AS creator_name \
         FROM drive_sign_links l JOIN esign_docs d ON d.original_file_id = l.copy_file_id AND d.deleted_at IS NULL \
         LEFT JOIN users u ON u.id = d.created_by WHERE l.drive_file_id = ? ORDER BY d.id DESC LIMIT 50",
        &[P::I(drive_file_id)],
    )
    .await;
    let mut out = vec![];
    for d in docs {
        let id = vi(&d, "id");
        let involved = vi(&d, "created_by") == user_id
            || !all(
                db,
                "SELECT 1 AS x FROM esign_signers WHERE doc_id = ? AND user_id = ? UNION SELECT 1 FROM esign_watchers WHERE doc_id = ? AND user_id = ?",
                &[P::I(id), P::I(user_id), P::I(id), P::I(user_id)],
            )
            .await
            .is_empty();
        let mut o = json!({ "id": id, "code": d["code"], "status": d["status"], "created_at": d["created_at"], "completed_at": d["completed_at"], "can_open": involved });
        if involved {
            o["title"] = d["title"].clone();
            o["creator_name"] = d["creator_name"].clone();
            o["signers"] = json!(all(db, "SELECT COALESCE(s.signer_name, u.full_name) AS name, s.role, s.status, s.acted_at FROM esign_signers s LEFT JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &[P::I(id)]).await);
        }
        out.push(o);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn khoa_chi_khi_ho_so_con_cho_ky_va_an_tieu_de_voi_nguoi_ngoai() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        sqlx::query("INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A','active'), (2,'b','B','active')").execute(&db).await.unwrap();
        record(&db, 10, 100, 1, true, "2020-01-01").await.unwrap();
        record(&db, 11, 101, 1, false, "2020-01-01").await.unwrap();
        // Chưa có hồ sơ ký nào: không khóa.
        assert!(locked_files(&db).await.is_empty());
        sqlx::query("INSERT INTO esign_docs (id, code, title, status, original_file_id, current_file_id, verify_token, created_by) VALUES (1,'KS-1','Kín','pending',100,100,'t1',1), (2,'KS-2','x','pending',101,101,'t2',1)")
            .execute(&db)
            .await
            .unwrap();
        assert_eq!(locked_files(&db).await, [10].into_iter().collect());
        let outsider = related(&db, 10, 2).await;
        assert_eq!(outsider[0]["code"], "KS-1");
        assert!(outsider[0].get("title").is_none() && outsider[0]["can_open"] == false);
        assert_eq!(related(&db, 10, 1).await[0]["title"], "Kín");
        sqlx::query("UPDATE esign_docs SET status = 'completed' WHERE id = 1").execute(&db).await.unwrap();
        assert!(locked_files(&db).await.is_empty());
    }
}
