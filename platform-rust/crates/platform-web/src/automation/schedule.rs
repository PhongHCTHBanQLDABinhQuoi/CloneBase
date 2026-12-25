//! Trình kích hoạt theo LỊCH: hằng ngày / hằng tuần / hằng tháng (kể cả cuối tháng) và "nhắc trước N ngày"
//! so với hạn công việc hoặc một cột ngày của bảng dữ liệu. Chạy ngay trong cổng Rust (Node không biết các
//! sự kiện này nên không chạy đôi).
//!
//! KHÔNG VƯỢT QUYỀN: mỗi lần kích hoạt đều nạp lại NGƯỜI LƯU LUẬT (còn hoạt động, còn `automation.manage`);
//! chỉ đưa vào luật công việc người đó xem được (sổ thực thể, không xác minh được thì bỏ) và bản ghi của bảng
//! người đó còn vai trò.

use super::*;

pub const EVENTS: &[Ev] = &[
    ("schedule.daily", "Hằng ngày vào giờ đã hẹn", "Theo lịch", &["title", "date", "weekday"]),
    ("schedule.weekly", "Hằng tuần vào thứ đã hẹn", "Theo lịch", &["title", "date", "weekday"]),
    ("schedule.monthly", "Hằng tháng (chọn ngày hoặc cuối tháng)", "Theo lịch", &["title", "date", "weekday"]),
    ("schedule.date_reminder", "Nhắc trước N ngày theo cột ngày", "Theo lịch", &["id", "title", "due_date", "days_left", "assignee_id", "assigner_id", "priority", "status", "department_id"]),
    ("schedule.on.task_overdue", "Công việc vừa quá hạn", "Theo dõi dữ liệu", &["id", "title", "due_date", "assignee_id", "assigner_id", "priority", "department_id"]),
    ("schedule.on.request_overdue", "Đề xuất chờ duyệt quá số ngày đã hẹn", "Theo dõi dữ liệu", &["id", "title", "code", "type_name", "requester_id", "department_id"]),
    ("schedule.on.leave_created", "Có đơn nghỉ mới", "Theo dõi dữ liệu", &["id", "title", "user_id", "type_name", "from_date", "to_date", "days", "department_id"]),
    ("schedule.on.booking_created", "Có lượt đặt phòng / xe mới", "Theo dõi dữ liệu", &["id", "title", "start_at", "end_at", "requester_id", "department_id"]),
    ("schedule.on.asset_assigned", "Tài sản được cấp phát / điều chuyển", "Theo dõi dữ liệu", &["id", "title", "code", "asset_id", "to_user_id", "department_id"]),
    ("schedule.on.webhook", "Hệ thống ngoài gọi webhook đến", "Theo dõi dữ liệu", &["id", "title", "body"]),
];
/// Số mục tối đa một luật nhắc hạn xử lý mỗi lượt quét.
pub(super) const MAX_ITEMS: i64 = 200;

fn hhmm_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && s[..2].parse::<u8>().is_ok_and(|h| h < 24) && s[3..].parse::<u8>().is_ok_and(|m| m < 60)
}

/// Kiểm phần cấu hình không cần CSDL; trả cấu hình đã chuẩn hóa.
pub fn normalize(event: &str, raw: &Value) -> Result<Value, String> {
    // Sự kiện theo dõi dữ liệu không cần giờ chạy.
    if event.starts_with("schedule.on.") {
        if !EVENTS.iter().any(|e| e.0 == event) {
            return Err("Sự kiện theo dõi không hợp lệ".into());
        }
        if event == "schedule.on.request_overdue" {
            let days = to_int(raw.get("days_before")).filter(|d| (1..=365).contains(d)).ok_or("Số ngày chờ phải từ 1 đến 365")?;
            return Ok(json!({ "days_before": days }));
        }
        return Ok(json!({}));
    }
    let time = raw.get("time").and_then(Value::as_str).unwrap_or("");
    if !hhmm_ok(time) {
        return Err("Chọn giờ chạy (dạng HH:MM)".into());
    }
    let mut out = json!({ "time": time });
    match event {
        "schedule.daily" => {}
        "schedule.weekly" => {
            let d = to_int(raw.get("weekday")).filter(|d| (1..=7).contains(d)).ok_or("Chọn thứ trong tuần")?;
            out["weekday"] = json!(d);
        }
        "schedule.monthly" => {
            out["day"] = match raw.get("day") {
                Some(Value::String(s)) if s == "last" => json!("last"),
                v => json!(to_int(v).filter(|d| (1..=28).contains(d)).ok_or("Chọn ngày 1–28 hoặc cuối tháng")?),
            };
        }
        "schedule.date_reminder" => {
            let days = to_int(raw.get("days_before")).filter(|d| (0..=365).contains(d)).ok_or("Số ngày nhắc trước phải từ 0 đến 365")?;
            out["days_before"] = json!(days);
            match raw.get("source").and_then(Value::as_str) {
                Some("task") => out["source"] = json!("task"),
                Some("table") => {
                    out["source"] = json!("table");
                    out["table_id"] = json!(to_int(raw.get("table_id")).filter(|x| *x > 0).ok_or("Chọn bảng dữ liệu")?);
                    out["column_id"] = json!(to_int(raw.get("column_id")).filter(|x| *x > 0).ok_or("Chọn cột ngày")?);
                }
                _ => return Err("Chọn nguồn ngày: hạn công việc hoặc cột ngày của bảng".into()),
            }
        }
        _ => return Err("Sự kiện theo lịch không hợp lệ".into()),
    }
    Ok(out)
}

fn weekday_of(date: &str) -> Option<(u8, bool)> {
    let y: i32 = date.get(0..4)?.parse().ok()?;
    let m = time::Month::try_from(date.get(5..7)?.parse::<u8>().ok()?).ok()?;
    let d = time::Date::from_calendar_date(y, m, date.get(8..10)?.parse().ok()?).ok()?;
    Some((d.weekday().number_from_monday(), d.next_day().is_none_or(|n| n.month() != m)))
}

/// Luật theo lịch đến giờ chạy chưa. `now` dạng 'YYYY-MM-DD HH:MM:SS'; `saved_at` = lần lưu/bật gần nhất —
/// khung giờ đã trôi qua TRƯỚC khi lưu thì không chạy bù.
pub fn is_due(event: &str, cfg: &Value, now: &str, saved_at: &str) -> bool {
    if event.starts_with("schedule.on.") {
        return true;
    }
    let (Some(date), Some(time)) = (now.get(..10), cfg.get("time").and_then(Value::as_str)) else { return false };
    let slot = format!("{date} {time}:00");
    if now < slot.as_str() || saved_at > slot.as_str() {
        return false;
    }
    let Some((dow, last)) = weekday_of(date) else { return false };
    match event {
        "schedule.daily" | "schedule.date_reminder" => true,
        "schedule.weekly" => to_int(cfg.get("weekday")) == Some(dow as i64),
        "schedule.monthly" => match cfg.get("day") {
            Some(Value::String(s)) => s == "last" && last,
            v => to_int(v) == date.get(8..10).and_then(|d| d.parse().ok()),
        },
        _ => false,
    }
}

impl AutomationService {
    /// Kiểm cấu hình lịch khi lưu luật (nguồn bảng: người lưu phải có vai trò trên bảng, cột phải là cột ngày).
    pub(super) async fn norm_schedule(&self, event: &str, raw: &Value, user: &User) -> R<Value> {
        let cfg = normalize(event, raw).map_err(|m| e_bad(&m))?;
        if cfg["source"] == "table" {
            let tid = vi(&cfg, "table_id");
            let table = one(&self.db, "SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await;
            let can = match &table {
                Some(t) => crate::tables_svc::role_of(&self.db, user, t).await.is_some(),
                None => false,
            };
            if !can {
                return forb("Bạn không có quyền xem bảng dữ liệu đã chọn");
            }
            if count(&self.db, "SELECT COUNT(*) FROM tbl_columns WHERE id = ? AND table_id = ? AND type = 'date' AND deleted_at IS NULL", &[P::I(vi(&cfg, "column_id")), P::I(tid)]).await == 0 {
                return bad("Cột được chọn không phải cột ngày của bảng");
            }
        }
        Ok(cfg)
    }

    /// Giành quyền chạy cho một (luật, khóa): chỉ lượt đầu tiên trả `true`.
    pub(super) async fn claim(&self, rule_id: i64, key: &str) -> bool {
        run(&self.db, "INSERT OR IGNORE INTO auto_schedule_fires (rule_id, fire_key, fired_at) VALUES (?, ?, ?)", &[P::I(rule_id), P::S(key.into()), P::S(now())])
            .await
            .is_ok_and(|n| n == 1)
    }

    /// Các mục đến hạn mà người chạy luật được xem: (khóa chống lặp, dữ liệu, liên kết).
    async fn due_items(&self, cfg: &Value, user: &User, today: &str) -> Vec<(String, Value, String)> {
        let days = vi(cfg, "days_before");
        let target = crate::meetings::add_days(today, days);
        let mut out = vec![];
        if cfg["source"] == "task" {
            let Some(entity) = self.entities.get().and_then(|r| r.get("task")) else { return out };
            let rows = all(
                &self.db,
                "SELECT id, title, due_date, assignee_id, assigner_id, priority, status, department_id FROM tasks \
                 WHERE deleted_at IS NULL AND substr(due_date, 1, 10) = ? AND status NOT IN ('done','cancelled') ORDER BY id LIMIT ?",
                &[P::S(target.clone()), P::I(MAX_ITEMS)],
            )
            .await;
            for mut row in rows {
                let id = vi(&row, "id");
                if !entity.can_view(user, id).await {
                    continue;
                }
                row["days_left"] = json!(days);
                out.push((format!("task:{id}:{target}"), row, format!("/tasks/{id}")));
            }
        } else {
            let tid = vi(cfg, "table_id");
            let Some(table) = one(&self.db, "SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await else { return out };
            if crate::tables_svc::role_of(&self.db, user, &table).await.is_none() {
                return out;
            }
            let path = format!("$.c{}", vi(cfg, "column_id"));
            let rows = all(
                &self.db,
                "SELECT id, label, created_by FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL AND substr(json_extract(data, ?), 1, 10) = ? ORDER BY id LIMIT ?",
                &[P::I(tid), P::S(path), P::S(target.clone()), P::I(MAX_ITEMS)],
            )
            .await;
            for row in rows {
                let id = vi(&row, "id");
                let item = json!({ "id": id, "title": row["label"], "due_date": target, "days_left": days, "table_id": tid, "table_name": table["name"], "created_by": row["created_by"] });
                out.push((format!("table:{tid}:{id}:{target}"), item, format!("/tables/{tid}?record={id}")));
            }
        }
        out
    }

    /// Một lượt quét. Trả số lần đã chạy luật.
    pub async fn tick(&self, now_s: &str) -> usize {
        let rules = all(&self.db, "SELECT * FROM auto_rules WHERE deleted_at IS NULL AND enabled = 1 AND event LIKE 'schedule.%'", &[]).await;
        let mut fired = 0;
        for rule in rules {
            let event = vs(&rule, "event");
            let cfg = parse_json(rule.get("schedule").and_then(Value::as_str), Value::Null);
            if !is_due(&event, &cfg, now_s, &vs(&rule, "updated_at")) {
                continue;
            }
            let id = vi(&rule, "id");
            let today = now_s.get(..10).unwrap_or("").to_string();
            let user = match self.run_as_user(&rule).await {
                Ok(u) => u,
                Err(m) => {
                    // Ghi một lần mỗi ngày để người quản lý biết luật đang không chạy được.
                    if self.claim(id, &format!("denied:{today}")).await {
                        let _ = run(&self.db, "UPDATE auto_rules SET denied_count = denied_count + 1, last_run_at = ?, last_status = 'failed' WHERE id = ?", &[P::S(now()), P::I(id)]).await;
                        self.notify_failure(&rule, 0, &m).await;
                    }
                    continue;
                }
            };
            let items = if event.starts_with("schedule.on.") {
                self.watch_items(&rule, &event, &cfg, &user, &today).await
            } else if event == "schedule.date_reminder" {
                self.due_items(&cfg, &user, &today).await
            } else {
                let dow = weekday_of(&today).map_or(0, |x| x.0);
                vec![(today.clone(), json!({ "title": fmt_date(&today), "date": today, "weekday": dow }), String::new())]
            };
            let cond = parse_json(rule.get("conditions").and_then(Value::as_str), json!({}));
            for (key, raw, link) in items {
                if !self.claim(id, &key).await {
                    continue;
                }
                let payload = sanitize(&raw);
                let info = ObjInfo { status: "none", label: None, obj: None, link };
                let scope = self.build_scope(&rule, &event, &payload, &info).await;
                if !eval_conditions(&cond, &scope).0 {
                    let _ = run(&self.db, "UPDATE auto_rules SET nomatch_count = nomatch_count + 1 WHERE id = ?", &[P::I(id)]).await;
                    continue;
                }
                match self.execute(&rule, &event, &payload, 0, &[], &info, &user, "schedule", None, None, &[], None).await {
                    Ok(_) => fired += 1,
                    Err(_) => tracing::error!("automation: luật #{id} chạy theo lịch thất bại"),
                }
            }
        }
        fired
    }

    /// Vòng quét mỗi phút; nền gọi một lần khi khởi động.
    pub fn start_scheduler(&self) {
        let svc = self.clone();
        tokio::spawn(async move {
            let mut every = tokio::time::interval(std::time::Duration::from_secs(60));
            loop {
                every.tick().await;
                svc.tick(&now()).await;
            }
        });
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    #[test]
    fn cau_hinh_lich() {
        assert!(normalize("schedule.weekly", &json!({"time": "08:00", "weekday": 1})).is_ok());
        assert!(normalize("schedule.weekly", &json!({"time": "8:00", "weekday": 1})).is_err());
        assert!(normalize("schedule.weekly", &json!({"time": "08:00", "weekday": 8})).is_err());
        assert_eq!(normalize("schedule.monthly", &json!({"time": "17:00", "day": "last"})).unwrap()["day"], "last");
        assert!(normalize("schedule.monthly", &json!({"time": "17:00", "day": 31})).is_err());
        assert!(normalize("schedule.date_reminder", &json!({"time": "08:00", "days_before": 3, "source": "users"})).is_err());
    }

    #[test]
    fn den_gio_dung_ngay_va_khong_chay_bu_khung_da_qua_khi_luu() {
        let weekly = json!({"time": "08:00", "weekday": 1}); // thứ Hai 2026-12-28
        assert!(is_due("schedule.weekly", &weekly, "2026-12-28 08:00:00", "2026-12-25 10:00:00"));
        assert!(!is_due("schedule.weekly", &weekly, "2026-12-28 07:59:00", "2026-12-25 10:00:00"));
        assert!(!is_due("schedule.weekly", &weekly, "2026-12-29 09:00:00", "2026-12-25 10:00:00"));
        assert!(!is_due("schedule.weekly", &weekly, "2026-12-28 09:00:00", "2026-12-28 08:30:00"));
        let end = json!({"time": "17:00", "day": "last"});
        assert!(is_due("schedule.monthly", &end, "2028-02-29 17:30:00", ""));
        assert!(!is_due("schedule.monthly", &end, "2028-02-28 17:30:00", ""));
    }

    pub(in crate::automation) async fn setup() -> (SqlitePool, AutomationService) {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        crate::automation::seed_perms(&db).await.unwrap();
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A','active'), (2,'b','B','active')",
            "INSERT OR IGNORE INTO roles (id, code, name) VALUES (90,'tudong','Tự động')",
            "INSERT OR IGNORE INTO role_permissions (role_id, perm_code) VALUES (90,'automation.manage')",
            "INSERT INTO user_roles (user_id, role_id) VALUES (1, 90)",
            "INSERT INTO auto_rules (id, name, event, conditions, actions, enabled, run_as, schedule, updated_at) VALUES (1, 'Nhắc đầu ngày', 'schedule.daily', '{}', \
             '[{\"type\":\"notify\",\"config\":{\"recipients\":[{\"kind\":\"user\",\"id\":2}],\"title\":\"Nhắc {{date}}\"}}]', 1, 1, '{\"time\":\"08:00\"}', '2026-12-01 00:00:00')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        let svc = AutomationService::new(db.clone());
        (db, svc)
    }

    #[tokio::test]
    async fn chay_dung_mot_lan_moi_khung_va_dung_khi_mat_quyen() {
        let (db, svc) = setup().await;
        assert_eq!(svc.tick("2026-12-28 08:01:00").await, 1);
        assert_eq!(svc.tick("2026-12-28 08:02:00").await, 0, "không lặp trong cùng ngày");
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications WHERE user_id = 2 AND title = 'Nhắc 2026-12-28'", &[]).await, 1);
        // Người lưu luật mất quyền ⇒ không chạy, đếm "từ chối".
        sqlx::query("DELETE FROM user_roles WHERE user_id = 1").execute(&db).await.unwrap();
        assert_eq!(svc.tick("2026-12-29 08:01:00").await, 0);
        assert_eq!(count(&db, "SELECT denied_count FROM auto_rules WHERE id = 1", &[]).await, 1);
    }

    #[tokio::test]
    async fn nhac_han_khong_xac_minh_duoc_quyen_thi_khong_dua_du_lieu() {
        let (db, svc) = setup().await;
        sqlx::query("UPDATE auto_rules SET event = 'schedule.date_reminder', schedule = '{\"time\":\"08:00\",\"source\":\"task\",\"days_before\":1}' WHERE id = 1").execute(&db).await.unwrap();
        sqlx::query("INSERT INTO tasks (id, title, due_date, status, created_by) VALUES (5, 'Việc kín', '2026-12-29', 'todo', 2)").execute(&db).await.unwrap();
        // Chưa gắn sổ thực thể ⇒ không kiểm được quyền xem ⇒ không chạy.
        assert_eq!(svc.tick("2026-12-28 08:01:00").await, 0);
        assert_eq!(count(&db, "SELECT COUNT(*) FROM notifications", &[]).await, 0);
    }
}
