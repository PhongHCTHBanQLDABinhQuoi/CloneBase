//! Nguồn sự kiện theo DÕI DỮ LIỆU: trình quét mỗi phút tìm việc / đề xuất quá hạn, đơn nghỉ mới, lượt đặt mới,
//! tài sản vừa bàn giao. Mỗi (luật, mục) chỉ kích hoạt một lần; chỉ tính mục phát sinh SAU lần lưu luật.
//! Mục người lưu luật không xem được thì đánh dấu đã qua, không đưa vào luật.

use super::*;

type Item = (String, Value, String);

impl AutomationService {
    async fn entity_ok(&self, entity: &str, user: &User, id: i64) -> bool {
        match self.entities.get().and_then(|r| r.get(entity)) {
            Some(e) => e.can_view(user, id).await,
            None => false,
        }
    }

    pub(super) async fn watch_items(&self, rule: &Value, event: &str, cfg: &Value, user: &User, today: &str) -> Vec<Item> {
        let rid = vi(rule, "id");
        let saved = vs(rule, "updated_at");
        let saved_day = saved.get(..10).unwrap_or("").to_string();
        // (tiền tố khóa, thực thể kiểm quyền, câu truy vấn, tham số, đường dẫn)
        let (prefix, entity, sql, arg, link): (&str, &str, &str, String, &str) = match event {
            "schedule.on.task_overdue" => (
                "task",
                "task",
                "SELECT id, title, due_date, assignee_id, assigner_id, priority, status, department_id FROM tasks \
                 WHERE deleted_at IS NULL AND status NOT IN ('done','cancelled') AND due_date IS NOT NULL AND substr(due_date,1,10) >= ?1 AND substr(due_date,1,10) < ?2",
                saved_day,
                "/tasks/",
            ),
            "schedule.on.request_overdue" => {
                let days = vi(cfg, "days_before");
                (
                    "request",
                    "request",
                    "SELECT id, code, title, type_name, requester_id, department_id, submitted_at FROM req_requests \
                     WHERE deleted_at IS NULL AND status = 'pending' AND submitted_at IS NOT NULL AND substr(submitted_at,1,10) >= ?1 AND substr(submitted_at,1,10) <= ?2",
                    crate::meetings::add_days(&saved_day, -days),
                    "/requests/",
                )
            }
            "schedule.on.leave_created" => (
                "leave",
                "timeoff_request",
                "SELECT id, type_name || ' ' || from_date || ' – ' || to_date AS title, user_id, type_name, from_date, to_date, days, department_id FROM to_requests WHERE created_at > ?1 AND ?2 <> ''",
                saved.clone(),
                "/timeoff/",
            ),
            "schedule.on.booking_created" => (
                "booking",
                "booking",
                "SELECT id, title, start_at, end_at, requester_id, department_id FROM bk_bookings WHERE deleted_at IS NULL AND created_at > ?1 AND ?2 <> ''",
                saved.clone(),
                "/booking/",
            ),
            "schedule.on.asset_assigned" => (
                "asset",
                "",
                "SELECT i.id AS id, a.id AS asset_id, a.code, a.name AS title, a.holder_id, a.department_id, m.to_user_id, m.type FROM ast_moves m \
                 JOIN ast_move_items i ON i.move_id = m.id JOIN ast_assets a ON a.id = i.asset_id \
                 WHERE m.deleted_at IS NULL AND m.type IN ('allocate','transfer') AND m.created_at > ?1 AND ?2 <> ''",
                saved.clone(),
                "/assets/",
            ),
            _ => return vec![],
        };
        let until = if event == "schedule.on.request_overdue" { crate::meetings::add_days(today, -vi(cfg, "days_before")) } else { today.to_string() };
        // Bỏ sẵn mục đã xử lý để giới hạn số dòng không bị các mục cũ chiếm chỗ.
        let full = format!(
            "SELECT * FROM ({sql}) x WHERE NOT EXISTS (SELECT 1 FROM auto_schedule_fires f WHERE f.rule_id = ?3 AND f.fire_key = '{prefix}:' || x.id) ORDER BY x.id LIMIT ?4"
        );
        let rows = all(&self.db, &full, &[P::S(arg), P::S(until), P::I(rid), P::I(schedule::MAX_ITEMS)]).await;
        let assets = crate::assets::AssetService::new(self.db.clone());
        let mut out = vec![];
        for row in rows {
            let id = vi(&row, "id");
            let key = format!("{prefix}:{id}");
            let target = if prefix == "asset" { vi(&row, "asset_id") } else { id };
            let visible = if prefix == "asset" {
                crate::assets_http::can_view_asset(&assets, user, &json!({ "id": target, "holder_id": row["holder_id"], "department_id": row["department_id"] })).await
            } else {
                self.entity_ok(entity, user, target).await
            };
            if !visible {
                self.claim(rid, &key).await;
                continue;
            }
            out.push((key, row, format!("{link}{target}")));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::super::schedule::tests::setup;
    use super::*;

    struct Only(i64);
    #[async_trait::async_trait]
    impl platform_core::entity::EntityAccess for Only {
        async fn can_view(&self, _u: &User, id: i64) -> bool {
            id == self.0
        }
        async fn can_attach(&self, _u: &User, _id: i64) -> bool {
            false
        }
    }

    #[tokio::test]
    async fn qua_han_chay_mot_lan_va_bo_viec_khong_xem_duoc() {
        let (db, svc) = setup().await;
        let mut reg = EntityRegistry::new();
        reg.register("task", Arc::new(Only(5)));
        svc.attach_entities(Arc::new(reg));
        sqlx::query("UPDATE auto_rules SET event = 'schedule.on.task_overdue', schedule = '{}' WHERE id = 1").execute(&db).await.unwrap();
        for sql in [
            "INSERT INTO tasks (id, title, due_date, status, created_by) VALUES (5, 'Xem được', '2026-12-20', 'todo', 1), (6, 'Kín', '2026-12-20', 'todo', 2)",
            // Quá hạn từ trước khi lưu luật (01/12) ⇒ không chạy bù.
            "INSERT INTO tasks (id, title, due_date, status, created_by) VALUES (7, 'Cũ', '2026-11-01', 'todo', 1)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert_eq!(svc.tick("2026-12-28 09:00:00").await, 1);
        assert_eq!(svc.tick("2026-12-28 09:01:00").await, 0);
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications", &[]).await, 1);
    }

    #[tokio::test]
    async fn chay_lai_tung_buoc_chi_buoc_loi() {
        let (db, svc) = setup().await;
        sqlx::query("UPDATE auto_rules SET actions = ?").bind(
            r#"[{"type":"notify","config":{"recipients":[{"kind":"user","id":2}],"title":"Được"}},{"type":"create_task","config":{"title":"x","assignee":{"kind":"user","id":2}}}]"#,
        ).execute(&db).await.unwrap();
        assert_eq!(svc.tick("2026-12-28 08:01:00").await, 1);
        let user = platform_core::rbac::load_user(&db, 1).await.unwrap().unwrap();
        let run = one(&db, "SELECT * FROM auto_runs ORDER BY id LIMIT 1", &[]).await.unwrap();
        assert_eq!(run["status"], "partial");
        assert!(svc.retry(&run, &user, Some(0)).await.is_err(), "bước đã thành công không chạy lại");
        let again = svc.retry(&run, &user, Some(1)).await.unwrap();
        assert_eq!(again["results"][0]["skipped"], true);
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications WHERE title = 'Được'", &[]).await, 1);
        let run = one(&db, "SELECT * FROM auto_runs WHERE id = ?", &[P::I(vi(&run, "id"))]).await.unwrap();
        assert!(run["retried_at"].is_null(), "chạy lại một bước không khóa cả lần chạy");
    }

    #[tokio::test]
    async fn buoc_sau_dung_duoc_ket_qua_buoc_truoc() {
        let (db, svc) = setup().await;
        sqlx::query("UPDATE auto_rules SET actions = ?").bind(
            r#"[{"type":"notify","config":{"recipients":[{"kind":"user","id":2}],"title":"Một"}},{"type":"notify","config":{"recipients":[{"kind":"user","id":2}],"title":"Sau: {{step1.message}}"}}]"#,
        ).execute(&db).await.unwrap();
        assert_eq!(svc.tick("2026-12-28 08:01:00").await, 1);
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications WHERE title LIKE 'Sau: Đã gửi%'", &[]).await, 1);
    }

    #[tokio::test]
    async fn the_tuong_tac_chi_thanh_vien_xac_nhan_mot_lan() {
        let (db, _) = setup().await;
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (3,'c','C','active')",
            "INSERT OR IGNORE INTO role_permissions (role_id, perm_code) VALUES (90,'chat.use')",
            "INSERT INTO chat_conversations (id, kind, name) VALUES (5,'group','Tổ')",
            "INSERT INTO chat_members (conversation_id, user_id) VALUES (5,1), (5,2)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        let chat = crate::chat::ChatService::new(db.clone());
        let user = |id| {
            let db = db.clone();
            async move { platform_core::rbac::load_user(&db, id).await.unwrap().unwrap() }
        };
        let card = json!({"type": "card", "link": "/tasks/1", "confirm": true, "confirmed": []});
        let m = chat.send_with_card(&user(1).await, 5, &json!({"body": "Họp"}), Some(card)).await.ok().unwrap();
        let mid = m["id"].as_i64().unwrap();
        assert!(chat.confirm_card(&user(3).await, mid).await.is_err(), "người ngoài kênh");
        let b = user(2).await;
        chat.confirm_card(&b, mid).await.ok().unwrap();
        let after = chat.confirm_card(&b, mid).await.ok().unwrap();
        assert_eq!(after["meta"]["confirmed"], json!([2]));
        let plain = chat.send_message(&b, 5, &json!({"body": "thường", "meta": {"type": "card"}})).await.ok().unwrap();
        assert!(chat.confirm_card(&b, plain["id"].as_i64().unwrap()).await.is_err(), "client không tự tạo được thẻ");
    }
}
