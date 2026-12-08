//! entity — SỔ ĐĂNG KÝ THỰC THỂ (per-object authz). Port từ `createEntities()` ở
//! `server/core/services.js`.
//!
//! Mỗi module nghiệp vụ (docs, task, meeting…) ĐĂNG KÝ một loại thực thể kèm cách quyết quyền
//! xem/bình luận/đính kèm cho TỪNG bản ghi (per-object), thay vì chỉ per-request. Tầng lõi chỉ
//! điều phối; không biết nghiệp vụ. Loại CHƯA đăng ký ⇒ từ chối (`false`) — mặc định an toàn.
//!
//! KHÁC BIỆT CỐT LÕI với per-request: ở đây **admin KHÔNG mặc nhiên vượt quyền** một thực thể đã
//! đăng ký (VD văn bản mật). Việc có cho admin xem hay không là do `can_view` của chính thực thể
//! quyết định. Quy tắc "admin bỏ qua" chỉ áp cho tệp CHƯA gắn / public / fallback (xem `files`).

use crate::User;
use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::Arc;

/// Hợp đồng mỗi loại thực thể phải cài. Bản cài thường giữ sẵn `PgPool` (hoặc ngữ cảnh module)
/// bên trong, nên các hàm không nhận pool — giống closure bắt `db` ở bản Node.
#[async_trait]
pub trait EntityAccess: Send + Sync {
    /// Người dùng có được XEM bản ghi `id` của loại này không.
    async fn can_view(&self, user: &User, id: i64) -> bool;
    /// Mặc định = `can_view`. Ghi đè nếu bình luận có luật riêng.
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    /// Mặc định = `can_comment`. Ghi đè nếu đính kèm có luật riêng.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        self.can_comment(user, id).await
    }
}

/// Sổ đăng ký: ánh xạ "loại thực thể" → bộ luật. Nạp lúc khởi động (mỗi module tự đăng ký).
#[derive(Clone, Default)]
pub struct EntityRegistry {
    reg: HashMap<String, Arc<dyn EntityAccess>>,
}

impl EntityRegistry {
    pub fn new() -> Self {
        Self::default()
    }
    /// Đăng ký (hoặc thay) bộ luật cho một loại thực thể.
    pub fn register(&mut self, entity_type: impl Into<String>, def: Arc<dyn EntityAccess>) {
        self.reg.insert(entity_type.into(), def);
    }
    /// Bộ luật của một loại (None nếu chưa đăng ký).
    pub fn get(&self, entity_type: &str) -> Option<&Arc<dyn EntityAccess>> {
        self.reg.get(entity_type)
    }
    pub fn types(&self) -> Vec<&str> {
        self.reg.keys().map(String::as_str).collect()
    }
    /// Điều phối can_view; loại chưa đăng ký ⇒ false.
    pub async fn can_view(&self, user: &User, entity_type: &str, id: i64) -> bool {
        match self.reg.get(entity_type) {
            Some(d) => d.can_view(user, id).await,
            None => false,
        }
    }
    pub async fn can_comment(&self, user: &User, entity_type: &str, id: i64) -> bool {
        match self.reg.get(entity_type) {
            Some(d) => d.can_comment(user, id).await,
            None => false,
        }
    }
    pub async fn can_attach(&self, user: &User, entity_type: &str, id: i64) -> bool {
        match self.reg.get(entity_type) {
            Some(d) => d.can_attach(user, id).await,
            None => false,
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
            perms: if is_admin { vec!["*".into()] } else { vec![] },
            is_admin,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }

    /// Văn bản mật: chỉ đúng một người xem được — KỂ CẢ admin cũng không.
    struct Confidential {
        allowed_user: i64,
    }
    #[async_trait]
    impl EntityAccess for Confidential {
        async fn can_view(&self, user: &User, _id: i64) -> bool {
            user.id == self.allowed_user
        }
    }

    #[tokio::test]
    async fn unregistered_type_is_denied_even_for_admin() {
        let reg = EntityRegistry::new();
        assert!(!reg.can_view(&mk_user(1, true), "khong_ton_tai", 7).await);
    }

    #[tokio::test]
    async fn registered_entity_decides_not_admin() {
        let mut reg = EntityRegistry::new();
        reg.register("mat", Arc::new(Confidential { allowed_user: 5 }));
        // Người được phép xem được.
        assert!(reg.can_view(&mk_user(5, false), "mat", 1).await);
        // admin KHÔNG vượt quyền văn bản mật.
        assert!(!reg.can_view(&mk_user(1, true), "mat", 1).await);
        // can_comment/can_attach mặc định theo can_view.
        assert!(reg.can_comment(&mk_user(5, false), "mat", 1).await);
        assert!(!reg.can_attach(&mk_user(9, false), "mat", 1).await);
    }
}
