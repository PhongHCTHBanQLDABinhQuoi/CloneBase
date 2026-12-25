//! Kích hoạt luật bằng webhook đến. Hệ thống ngoài gửi POST kèm khóa bí mật; luật chạy dưới quyền người lưu luật.
//! Khóa chỉ hiện một lần lúc tạo, lưu dạng băm, mất hiệu lực khi người khác lưu lại luật.

use super::*;
use sha2::{Digest, Sha256};

pub const EVENT: &str = "schedule.on.webhook";
const PER_MINUTE: i64 = 30;

fn digest(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

impl AutomationService {
    /// Tạo (hoặc đổi) khóa. Chỉ người đang là "người lưu luật" được tạo: khóa chạy dưới quyền của họ.
    pub(super) async fn new_hook(&self, rule: &Value, user: &User) -> R<String> {
        if vs(rule, "event") != EVENT {
            return bad("Luật này không dùng kích hoạt bằng webhook");
        }
        if oi(rule, "run_as") != Some(user.id) {
            return forb("Chỉ người lưu luật gần nhất được tạo khóa, vì luật chạy dưới quyền của người đó. Hãy lưu lại luật trước.");
        }
        let Some(token) = platform_core::security::random_token() else { return bad("Không sinh được khóa, hãy thử lại") };
        run(&self.db, "INSERT INTO auto_hooks (rule_id, token_hash, owner_id, created_at) VALUES (?, ?, ?, ?) \
             ON CONFLICT(rule_id) DO UPDATE SET token_hash = excluded.token_hash, owner_id = excluded.owner_id, created_at = excluded.created_at, last_used_at = NULL",
            &[P::I(vi(rule, "id")), P::S(digest(&token)), P::I(user.id), P::S(now())]).await?;
        Ok(token)
    }

    /// Luật được phép chạy với khóa này; sai bất cứ điều gì đều trả `None` như nhau.
    async fn hook_rule(&self, rule_id: i64, token: &str) -> Option<Value> {
        let hook = one(&self.db, "SELECT token_hash, owner_id FROM auto_hooks WHERE rule_id = ?", &[P::I(rule_id)]).await?;
        if !platform_core::security::ct_eq(vs(&hook, "token_hash").as_bytes(), digest(token).as_bytes()) {
            return None;
        }
        let rule = one(&self.db, "SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL AND enabled = 1 AND event = ?", &[P::I(rule_id), P::S(EVENT.into())]).await?;
        (oi(&rule, "run_as") == oi(&hook, "owner_id")).then_some(rule)
    }

    /// Chạy luật từ lời gọi ngoài. Chỉ nhận `title` và `body` dạng chữ; mọi trường khác bị bỏ.
    pub(super) async fn fire_hook(&self, rule_id: i64, token: &str, raw: &Value) -> Result<(), StatusCode> {
        let rule = self.hook_rule(rule_id, token).await.ok_or(StatusCode::NOT_FOUND)?;
        if !crate::account::rate_hit(&self.db, &format!("hook:{rule_id}"), PER_MINUTE, 60_000).await {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let user = self.run_as_user(&rule).await.map_err(|_| StatusCode::FORBIDDEN)?;
        let text = |k: &str, max: usize| raw.get(k).and_then(Value::as_str).unwrap_or("").chars().take(max).collect::<String>();
        let payload = sanitize(&json!({ "id": rule_id, "title": text("title", 300), "body": text("body", 2000) }));
        let info = ObjInfo { status: "none", label: None, obj: None, link: String::new() };
        let _ = run(&self.db, "UPDATE auto_hooks SET last_used_at = ? WHERE rule_id = ?", &[P::S(now()), P::I(rule_id)]).await;
        let scope = self.build_scope(&rule, EVENT, &payload, &info).await;
        let cond = parse_json(rule.get("conditions").and_then(Value::as_str), json!({}));
        if !eval_conditions(&cond, &scope).0 {
            let _ = run(&self.db, "UPDATE auto_rules SET nomatch_count = nomatch_count + 1 WHERE id = ?", &[P::I(rule_id)]).await;
            return Ok(());
        }
        self.execute(&rule, EVENT, &payload, 0, &[], &info, &user, "webhook", None, None, &[], None)
            .await
            .map(|_| ())
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
    }
}

pub(super) async fn create(AuthUser(u): AuthUser, Extension(s): Svc, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u)?;
    let Some(rule) = one(&s.db, "SELECT * FROM auto_rules WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nf("Không tìm thấy luật") };
    let token = s.new_hook(&rule, &u).await?;
    s.audit(u.id, "automation.hook.create", id, &format!("Tạo khóa webhook đến cho luật “{}”", vs(&rule, "name")), None).await;
    js(json!({ "token": token, "path": format!("/api/public/automation/hooks/{id}") }))
}

pub(super) async fn receive(Extension(s): Svc, Path(id): Path<i64>, h: HeaderMap, body: axum::body::Bytes) -> Response {
    let token = h.get("x-hook-token").and_then(|v| v.to_str().ok()).unwrap_or("");
    let raw: Value = if body.is_empty() {
        json!({})
    } else if body.len() > 16 * 1024 {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => return StatusCode::BAD_REQUEST.into_response(),
        }
    };
    match s.fire_hook(id, token, &raw).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(code) => code.into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::super::schedule::tests::setup;
    use super::*;

    #[tokio::test]
    async fn chi_dung_khoa_va_dung_nguoi_luu_moi_chay() {
        let (db, svc) = setup().await;
        sqlx::query("UPDATE auto_rules SET event = 'schedule.on.webhook', schedule = '{}', actions = ? WHERE id = 1")
            .bind(r#"[{"type":"notify","config":{"recipients":[{"kind":"user","id":2}],"title":"Ngoài gọi: {{title}}"}}]"#)
            .execute(&db).await.unwrap();
        let rule = one(&db, "SELECT * FROM auto_rules WHERE id = 1", &[]).await.unwrap();
        let other = platform_core::rbac::load_user(&db, 2).await.unwrap().unwrap();
        assert!(svc.new_hook(&rule, &other).await.is_err(), "không phải người lưu luật");
        let owner = platform_core::rbac::load_user(&db, 1).await.unwrap().unwrap();
        let token = svc.new_hook(&rule, &owner).await.unwrap();
        assert_eq!(svc.fire_hook(1, "sai", &json!({})).await, Err(StatusCode::NOT_FOUND));
        assert_eq!(svc.fire_hook(1, &token, &json!({"title": "A"})).await, Ok(()));
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications WHERE title = 'Ngoài gọi: A'", &[]).await, 1);
        // Người khác lưu lại luật ⇒ khóa cũ không chạy được dưới quyền người mới.
        sqlx::query("UPDATE auto_rules SET run_as = 2 WHERE id = 1").execute(&db).await.unwrap();
        assert_eq!(svc.fire_hook(1, &token, &json!({})).await, Err(StatusCode::NOT_FOUND));
    }
}
