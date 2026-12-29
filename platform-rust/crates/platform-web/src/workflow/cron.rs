//! Tác vụ nền của quy trình (port `scheduler.daily` của Node): tự lưu trữ và nhắc phiếu quá hạn bước.
//!
//! Trong giai đoạn chuyển tiếp Node vẫn có thể chạy cùng `app.db` với hai lịch tương ứng (01:30, 08:00),
//! nên Rust chạy trễ 5 phút và bỏ qua phiếu đã được nhắc trong ngày: không nhắc đôi.

use super::*;

const ARCHIVE_AT: u32 = 3600 + 35 * 60; // 01:35
const OVERDUE_AT: u32 = 8 * 3600 + 5 * 60; // 08:05

/// Số giây từ `now` ("YYYY-MM-DD HH:MM:SS") đến lần `at` (giây trong ngày) kế tiếp.
fn secs_until(now: &str, at: u32) -> u64 {
    let part = |r: std::ops::Range<usize>| now.get(r).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let cur = part(11..13) * 3600 + part(14..16) * 60 + part(17..19);
    (i64::from(at) - cur - 1).rem_euclid(86_400) as u64 + 1
}

/// Tự lưu trữ phiếu đã kết thúc theo cấu hình từng quy trình. Trả số phiếu đã lưu trữ.
pub(super) async fn archive_all(pool: &SqlitePool) -> R<i64> {
    let mut db = open(pool, 0, true).await?;
    let mut total = 0;
    for t in db.rows("SELECT id, options FROM wf_templates WHERE deleted_at IS NULL", &[]).await? {
        let options: Value = serde_json::from_str(&s(&t, "options")).unwrap_or_default();
        let Some(days) = n(&options, "auto_archive_days").filter(|d| *d > 0) else { continue };
        let ly_do = options.get("auto_archive_reason").and_then(Value::as_str).map(str::trim).filter(|r| !r.is_empty());
        total += engine::auto_archive(&mut db, None, n(&t, "id").unwrap_or(0), days, ly_do).await?;
    }
    if total > 0 {
        let msg = format!("Tự động lưu trữ {total} phiếu quy trình đã kết thúc");
        db.exec("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (NULL, 'workflow_job.auto_archive', 'workflow_job', NULL, ?, ?)", &p![msg, now_str()]).await?;
    }
    db.tx.commit().await.map_err(db_err)?;
    Ok(total)
}

/// Nhắc phiếu đang xử lý đã quá hạn bước (chỉ ngày làm việc). Trả số phiếu được nhắc.
pub(super) async fn remind_overdue(pool: &SqlitePool) -> R<i64> {
    let mut db = open(pool, 0, true).await?;
    let today = today_str();
    if !db.cal.is_working(&today) {
        return Ok(0);
    }
    let rows = db
        .rows(
            "SELECT j.*, s.name AS step_name FROM wf_jobs j LEFT JOIN wf_steps s ON s.id = j.current_step_id \
             WHERE j.deleted_at IS NULL AND j.status = 'active' AND j.step_due_at IS NOT NULL AND j.step_due_at < ? \
             AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.entity = 'workflow_job' AND x.entity_id = j.id AND x.type = 'workflow.overdue' AND x.created_at >= ?)",
            &p![now_str(), today],
        )
        .await?;
    for j in &rows {
        let due = s(j, "step_due_at");
        let due = format!("Hạn xử lý bước: {}/{}/{}", due.get(8..10).unwrap_or(""), due.get(5..7).unwrap_or(""), due.get(0..4).unwrap_or(""));
        let step = s(j, "step_name");
        let assignee = n(j, "assignee_id").unwrap_or(0);
        let body = format!("{due}. Đề nghị khẩn trương xử lý, chuyển bước.");
        engine::notify_assignee(&mut db, j, assignee, &format!("Quá hạn bước “{step}”"), Some(&body), None, "workflow.overdue").await?;
        let creator = n(j, "created_by").unwrap_or(0);
        if j["overdue_notified_at"].is_null() && creator != assignee {
            let who = db.name_of(Some(assignee)).await?;
            engine::notify_job(&mut db, j, &[creator], &format!("Phiếu quá hạn ở bước “{step}” ({who} đang xử lý)"), Some(&due), None, "workflow.overdue").await?;
        }
        if j["overdue_notified_at"].is_null() {
            mail::send(&mut db, n(j, "id").unwrap_or(0), "overdue", n(j, "current_step_id"), Some(assignee)).await?;
        }
        db.exec("UPDATE wf_jobs SET overdue_notified_at = ? WHERE id = ?", &p![now_str(), j["id"]]).await?;
    }
    db.tx.commit().await.map_err(db_err)?;
    Ok(rows.len() as i64)
}

/// Quá hạn bước thêm chừng này ngày làm việc thì báo quản lý quy trình.
const ESCALATE_AFTER_DAYS: i64 = 2;

/// Nhắc phiếu đến hạn trong ngày làm việc kế tiếp và leo thang phiếu quá hạn lâu. Mỗi lượt bước một lần.
pub(super) async fn soon_and_escalate(pool: &SqlitePool) -> R<(usize, usize)> {
    let mut db = open(pool, 0, true).await?;
    let today = today_str();
    if !db.cal.is_working(&today) {
        return Ok((0, 0));
    }
    let now = now_str();
    let until = format!("{} 23:59:59", &db.cal.add_working_days(&today, 1)[..10]);
    const BASE: &str = "SELECT j.*, s.name AS step_name FROM wf_jobs j LEFT JOIN wf_steps s ON s.id = j.current_step_id \
        WHERE j.deleted_at IS NULL AND j.status = 'active' AND j.step_due_at IS NOT NULL";
    let soon = db
        .rows(&format!("{BASE} AND j.step_due_at >= ? AND j.step_due_at <= ? AND IFNULL(j.soon_visit_id, 0) <> IFNULL(j.current_visit_id, 0)"), &p![now, until])
        .await?;
    for j in &soon {
        let due = s(j, "step_due_at");
        let body = format!("Hạn xử lý bước: {}/{}/{}.", due.get(8..10).unwrap_or(""), due.get(5..7).unwrap_or(""), due.get(0..4).unwrap_or(""));
        engine::notify_assignee(&mut db, j, n(j, "assignee_id").unwrap_or(0), &format!("Sắp đến hạn bước “{}”", s(j, "step_name")), Some(&body), None, "workflow.due_soon").await?;
        db.exec("UPDATE wf_jobs SET soon_visit_id = current_visit_id WHERE id = ?", &p![j["id"]]).await?;
    }
    let mut escalated = 0;
    let late = db
        .rows(&format!("{BASE} AND j.step_due_at < ? AND IFNULL(j.escalated_visit_id, 0) <> IFNULL(j.current_visit_id, 0)"), &p![now])
        .await?;
    for j in &late {
        let due_day: String = s(j, "step_due_at").chars().take(10).collect();
        if db.cal.add_working_days(&due_day, ESCALATE_AFTER_DAYS) > today {
            continue;
        }
        let assignee = n(j, "assignee_id").unwrap_or(0);
        let managers = db.row("SELECT managers FROM wf_templates WHERE id = ?", &p![j["template_id"]]).await?;
        let mut to = managers.map_or(vec![], |t| ids_of(&serde_json::from_str::<Value>(&s(&t, "managers")).unwrap_or_default()));
        to.retain(|x| *x != assignee);
        if !to.is_empty() {
            let who = db.name_of(Some(assignee)).await?;
            engine::notify_job(&mut db, j, &to, &format!("Phiếu quá hạn lâu ở bước “{}” ({who} đang xử lý)", s(j, "step_name")), Some("Đề nghị đôn đốc xử lý."), None, "workflow.overdue").await?;
            escalated += 1;
        }
        db.exec("UPDATE wf_jobs SET escalated_visit_id = current_visit_id WHERE id = ?", &p![j["id"]]).await?;
    }
    db.tx.commit().await.map_err(db_err)?;
    Ok((soon.len(), escalated))
}

/// Chạy lịch nền (như Node). Tắt bằng `DISABLE_JOBS=true`.
pub(super) fn spawn(pool: SqlitePool) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
    let p2 = pool.clone();
    rt.spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(secs_until(&now_str(), ARCHIVE_AT))).await;
            match archive_all(&pool).await {
                Ok(n) => tracing::info!("workflow.auto_archive: lưu trữ {n} phiếu"),
                Err(_) => tracing::warn!("workflow.auto_archive: thất bại"),
            }
        }
    });
    rt.spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(secs_until(&now_str(), OVERDUE_AT))).await;
            match remind_overdue(&p2).await {
                Ok(n) => tracing::info!("workflow.overdue: nhắc {n} phiếu"),
                Err(_) => tracing::warn!("workflow.overdue: thất bại"),
            }
            match soon_and_escalate(&p2).await {
                Ok((a, b)) => tracing::info!("workflow.sla: nhắc sắp hạn {a}, leo thang {b}"),
                Err(_) => tracing::warn!("workflow.sla: thất bại"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{archive_all, remind_overdue, secs_until};
    use super::super::*;

    /// Chạy hai tác vụ trên BẢN SAO/CSDL thử: `WF_TEST_DB=<tệp> cargo test cron -- --ignored`.
    #[tokio::test]
    #[ignore = "cần WF_TEST_DB trỏ tới CSDL thử đã có phiếu"]
    async fn jobs_on_test_db() {
        let path = std::env::var("WF_TEST_DB").expect("WF_TEST_DB");
        let pool = SqlitePool::connect(&format!("sqlite:{path}")).await.unwrap();
        let q = |sql: &'static str| sqlx::query(sql);
        // Ép một phiếu đã xong thành cũ, một phiếu đang xử lý thành quá hạn.
        q("UPDATE wf_templates SET options = json_set(COALESCE(options, '{}'), '$.auto_archive_days', 1)").execute(&pool).await.unwrap();
        q("UPDATE wf_jobs SET archived_at = NULL, completed_at = '2020-01-01 00:00:00', failed_at = NULL, cancelled_at = NULL WHERE status = 'done'").execute(&pool).await.unwrap();
        q("UPDATE wf_jobs SET step_due_at = '2020-01-01 00:00:00' WHERE status = 'active'").execute(&pool).await.unwrap();
        q("DELETE FROM notifications WHERE type = 'workflow.overdue'").execute(&pool).await.unwrap();
        assert!(archive_all(&pool).await.ok().unwrap() > 0);
        assert_eq!(archive_all(&pool).await.ok().unwrap(), 0);
        // Ngày nghỉ không nhắc; ngày làm việc nhắc một lần rồi thôi.
        let first = remind_overdue(&pool).await.ok().unwrap();
        assert_eq!(remind_overdue(&pool).await.ok().unwrap(), 0);
        println!("nhắc quá hạn: {first} phiếu");
    }

    #[test]
    fn next_run() {
        assert_eq!(secs_until("2026-12-16 08:00:00", 8 * 3600), 86_400);
        assert_eq!(secs_until("2026-12-16 07:59:59", 8 * 3600), 1);
        assert_eq!(secs_until("2026-12-16 09:00:00", 8 * 3600), 23 * 3600);
    }

    #[tokio::test]
    async fn soon_reminder_and_escalation_run_once_per_visit() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&pool).await.unwrap();
        let today = today_str();
        for sql in [
            "CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT, entity TEXT, entity_id INTEGER, actor_id INTEGER, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)".to_string(),
            "INSERT INTO users (id, username, full_name, status) VALUES (1, 'ql', 'Quản lý', 'active'), (2, 'xl', 'Người xử lý', 'active')".to_string(),
            // Ép hôm nay là ngày làm việc để kiểm thử không phụ thuộc thứ trong tuần.
            format!("INSERT OR REPLACE INTO holidays (date, name, kind) VALUES ('{today}', 'làm bù', 'makeup')"),
            "INSERT INTO wf_templates (id, name, managers) VALUES (1, 'Q', '[1]')".to_string(),
            "INSERT INTO wf_steps (id, template_id, step_no, name) VALUES (1, 1, 1, 'B1')".to_string(),
            format!("INSERT INTO wf_jobs (id, template_id, title, current_step_id, current_visit_id, assignee_id, step_due_at) VALUES (1, 1, 'sắp hạn', 1, 10, 2, '{today} 23:59:59'), (2, 1, 'quá hạn', 1, 11, 2, '2020-01-01 00:00:00')"),
        ] {
            sqlx::query(sqlx::AssertSqlSafe(sql)).execute(&pool).await.unwrap();
        }
        assert_eq!(super::soon_and_escalate(&pool).await.ok().unwrap(), (1, 1));
        assert_eq!(super::soon_and_escalate(&pool).await.ok().unwrap(), (0, 0), "mỗi lượt bước một lần");
    }
}
