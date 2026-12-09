//! files — QUYẾT QUYỀN truy cập tệp đính kèm per-object. Port `canAccess` ở `server/core/files.js`.
//!
//! Chỉ phần QUYẾT QUYỀN (bảo mật) được port ở nền này; tải lên/tải xuống (multer, ghi đĩa, sniff
//! ảnh) thuộc module `drive`/files sẽ port sau cùng tầng HTTP.
//!
//! Luật (khớp Node):
//!  - Tệp CHƯA gắn (entity = NULL): chỉ người tải lên hoặc admin.
//!  - Tệp đã gắn vào THỰC THỂ ĐÃ ĐĂNG KÝ (khác 'comment'/'public'): quyền do `entities.can_view`
//!    của thực thể quyết — **admin KHÔNG vượt quyền** (VD văn bản mật).
//!  - Ngược lại (chưa đăng ký / 'comment' / 'public'): admin xem được; người tải xem được;
//!    'comment' → theo thực thể của bình luận; 'public' → ai cũng xem; còn lại → điều phối
//!    `can_view` (loại chưa đăng ký ⇒ false).

use crate::entity::EntityRegistry;
use crate::User;
use crate::PgPool;

/// Thông tin tệp cần để quyết quyền (không gồm nội dung/đường dẫn).
#[derive(Debug, Clone)]
pub struct FileAcl {
    pub uploaded_by: i64,
    pub entity: Option<String>,
    pub entity_id: Option<i64>,
    pub deleted: bool,
}

/// Kết quả phân loại THUẦN (không I/O) — tách để test được mà không cần CSDL.
#[derive(Debug, PartialEq, Eq)]
pub enum FileAccess {
    Allow,
    Deny,
    /// Hoãn cho `can_view` của thực thể (type, id).
    ViaEntity(String, i64),
    /// Tệp của một bình luận: tra thực thể của bình luận `comment_id` rồi theo thực thể đó.
    ViaComment(i64),
}

/// Phân loại thuần: `registered(type)` = loại đó đã đăng ký trong sổ thực thể chưa.
pub fn classify_file_access(
    registered: impl Fn(&str) -> bool,
    user: &User,
    f: &FileAcl,
) -> FileAccess {
    if f.deleted {
        return FileAccess::Deny;
    }
    let Some(entity) = f.entity.as_deref() else {
        // Chưa gắn: người tải hoặc admin.
        return if f.uploaded_by == user.id || user.is_admin {
            FileAccess::Allow
        } else {
            FileAccess::Deny
        };
    };
    let eid = f.entity_id.unwrap_or(0);
    // Thực thể đã đăng ký (khác comment/public): thực thể tự quyết — KHÔNG cho admin vượt quyền.
    if entity != "comment" && entity != "public" && registered(entity) {
        return FileAccess::ViaEntity(entity.to_string(), eid);
    }
    if user.is_admin {
        return FileAccess::Allow;
    }
    if f.uploaded_by == user.id {
        return FileAccess::Allow;
    }
    match entity {
        "comment" => FileAccess::ViaComment(eid),
        "public" => FileAccess::Allow,
        other => FileAccess::ViaEntity(other.to_string(), eid),
    }
}

/// Quyết quyền truy cập tệp (có I/O: nhánh bình luận tra bảng comments).
pub async fn can_access_file(
    reg: &EntityRegistry,
    pool: &PgPool,
    user: &User,
    f: &FileAcl,
) -> Result<bool, sqlx::Error> {
    match classify_file_access(|t| reg.get(t).is_some(), user, f) {
        FileAccess::Allow => Ok(true),
        FileAccess::Deny => Ok(false),
        FileAccess::ViaEntity(t, id) => Ok(reg.can_view(user, &t, id).await),
        FileAccess::ViaComment(comment_id) => {
            let row: Option<(String, i64)> =
                sqlx::query_as("SELECT entity, entity_id FROM comments WHERE id = $1")
                    .bind(comment_id)
                    .fetch_optional(pool)
                    .await?;
            match row {
                Some((t, id)) => Ok(reg.can_view(user, &t, id).await),
                None => Ok(false),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_user(id: i64, is_admin: bool) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms: vec![],
            is_admin,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }
    fn file(uploaded_by: i64, entity: Option<&str>, entity_id: Option<i64>) -> FileAcl {
        FileAcl {
            uploaded_by,
            entity: entity.map(String::from),
            entity_id,
            deleted: false,
        }
    }
    // Giả lập: chỉ 'docs' được đăng ký.
    fn reg(t: &str) -> bool {
        t == "docs"
    }

    #[test]
    fn deleted_file_denied() {
        let mut f = file(1, None, None);
        f.deleted = true;
        assert_eq!(classify_file_access(reg, &mk_user(1, true), &f), FileAccess::Deny);
    }

    #[test]
    fn unattached_only_owner_or_admin() {
        let f = file(5, None, None);
        assert_eq!(classify_file_access(reg, &mk_user(5, false), &f), FileAccess::Allow);
        assert_eq!(classify_file_access(reg, &mk_user(1, true), &f), FileAccess::Allow);
        assert_eq!(classify_file_access(reg, &mk_user(9, false), &f), FileAccess::Deny);
    }

    #[test]
    fn registered_entity_no_admin_bypass() {
        // Tệp gắn vào 'docs' (đã đăng ký) → luôn hoãn cho thực thể, KỂ CẢ admin & người tải.
        let f = file(5, Some("docs"), Some(42));
        assert_eq!(
            classify_file_access(reg, &mk_user(1, true), &f),
            FileAccess::ViaEntity("docs".into(), 42)
        );
        assert_eq!(
            classify_file_access(reg, &mk_user(5, false), &f),
            FileAccess::ViaEntity("docs".into(), 42)
        );
    }

    #[test]
    fn public_is_open_but_admin_shortcircuits() {
        let f = file(5, Some("public"), Some(1));
        assert_eq!(classify_file_access(reg, &mk_user(9, false), &f), FileAccess::Allow);
    }

    #[test]
    fn comment_defers_to_comment_entity() {
        let f = file(5, Some("comment"), Some(77));
        // Người khác (không admin, không phải người tải) → tra thực thể của bình luận.
        assert_eq!(
            classify_file_access(reg, &mk_user(9, false), &f),
            FileAccess::ViaComment(77)
        );
        // admin đi lối tắt Allow (khớp Node: admin xem được tệp bình luận).
        assert_eq!(classify_file_access(reg, &mk_user(1, true), &f), FileAccess::Allow);
    }

    #[test]
    fn unregistered_entity_defers_and_will_deny() {
        // Loại chưa đăng ký → ViaEntity; can_view sẽ trả false ở tầng async.
        let f = file(5, Some("chua_dang_ky"), Some(3));
        assert_eq!(
            classify_file_access(reg, &mk_user(9, false), &f),
            FileAccess::ViaEntity("chua_dang_ky".into(), 3)
        );
    }
}
