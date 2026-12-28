//! Sao chép khung mục tiêu (mục tiêu + kết quả then chốt) từ kỳ trước sang kỳ mới.
//!
//! Chỉ chép những mục tiêu người gọi XEM được và được phép TẠO ở cấp đó; số đếm trả về cũng chỉ tính
//! trên phần xem được (không tiết lộ có bao nhiêu mục tiêu hạn chế). Tiến độ, check-in, đánh giá,
//! liên kết công việc không mang theo.

use super::*;
use std::collections::HashMap;

/// Xếp thứ tự để cha luôn đứng trước con; phần còn lại (vòng lặp do dữ liệu hỏng) giữ cuối danh sách.
pub(super) fn parents_first(items: &[(i64, Option<i64>)]) -> Vec<usize> {
    let ids: HashSet<i64> = items.iter().map(|x| x.0).collect();
    let mut done: HashSet<i64> = HashSet::new();
    let mut order = Vec::with_capacity(items.len());
    loop {
        let before = order.len();
        for (i, (id, parent)) in items.iter().enumerate() {
            if !done.contains(id) && parent.map_or(true, |p| !ids.contains(&p) || done.contains(&p)) {
                done.insert(*id);
                order.push(i);
            }
        }
        if order.len() == before {
            break;
        }
    }
    order.extend(items.iter().enumerate().filter(|(_, x)| !done.contains(&x.0)).map(|(i, _)| i));
    order
}

fn key(g: &Goal) -> (String, String, Option<i64>, i64) {
    (g.title.trim().to_lowercase(), g.level.clone(), g.department_id, g.owner_id)
}

pub(super) async fn copy_from(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let dbe = |e| into_resp(db_err(e));
    let from = b.get("from_period_id").and_then(Value::as_i64).unwrap_or(0);
    let dry = b.get("dry_run").and_then(Value::as_bool).unwrap_or(false);
    if from <= 0 || from == pid {
        return Err(into_resp(bad("Chọn kỳ nguồn khác kỳ đang làm việc")));
    }
    let Some(target) = svc.period_row(pid).await.map_err(dbe)? else {
        return Err(into_resp(not_found("Không tìm thấy kỳ mục tiêu")));
    };
    let Some(source) = svc.period_row(from).await.map_err(dbe)? else {
        return Err(into_resp(not_found("Không tìm thấy kỳ nguồn")));
    };
    if target.get::<String, _>("status") != "open" && !svc.can_manage(&u) {
        return Err(into_resp(bad("Kỳ mục tiêu đã đóng, không thể thêm mục tiêu")));
    }
    svc.assert_unlocked(pid).await.map_err(|(_, m)| into_resp(bad(m)))?;

    let all: Vec<Goal> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{GOAL_SELECT} WHERE period_id = ? AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY CASE level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, sort_order, id"
    )))
    .bind(from)
    .fetch_all(&svc.db)
    .await
    .map_err(dbe)?;
    let mut seen = Vec::new();
    for g in all {
        if svc.can_view(&u, &g).await {
            seen.push(g);
        }
    }
    let existing: Vec<Goal> = sqlx::query_as(sqlx::AssertSqlSafe(format!("{GOAL_SELECT} WHERE period_id = ? AND deleted_at IS NULL")))
        .bind(pid)
        .fetch_all(&svc.db)
        .await
        .map_err(dbe)?;
    let existing: HashMap<_, i64> = existing.iter().map(|g| (key(g), g.id)).collect();

    let order = parents_first(&seen.iter().map(|g| (g.id, g.parent_id)).collect::<Vec<_>>());
    let mut map: HashMap<i64, i64> = HashMap::new();
    let (mut created, mut dup, mut denied, mut krs_n) = (0u32, 0u32, 0u32, 0u32);
    let now = now_str();
    let mut tx = svc.db.begin().await.map_err(dbe)?;
    for i in order {
        let g = &seen[i];
        if let Some(id) = existing.get(&key(g)) {
            map.insert(g.id, *id);
            dup += 1;
            continue;
        }
        if !svc.user_active(g.owner_id).await || !svc.can_create(&u, &g.level, g.department_id, g.owner_id).await {
            denied += 1;
            continue;
        }
        created += 1;
        let parent = g.parent_id.and_then(|p| map.get(&p).copied());
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO gl_goals (period_id, parent_id, level, department_id, owner_id, title, description, weight, progress_mode, progress, status, visibility, \
             checkin_freq, sort_order, created_by, created_at, updated_at) SELECT ?, ?, level, department_id, owner_id, title, description, weight, progress_mode, 0, 'active', \
             visibility, checkin_freq, sort_order, ?, ?, ? FROM gl_goals WHERE id = ? RETURNING id",
        )
        .bind(pid).bind(parent).bind(u.id).bind(&now).bind(&now).bind(g.id)
        .fetch_one(&mut *tx).await.map_err(dbe)?;
        map.insert(g.id, id);
        // Giá trị hiện tại trở về mốc đầu; hạn riêng của KR thuộc kỳ cũ nên không chép.
        krs_n += sqlx::query(
            "INSERT INTO gl_key_results (goal_id, title, kind, start_value, target_value, current_value, unit, weight, owner_id, auto_tasks, progress, sort_order, created_by, created_at, updated_at) \
             SELECT ?, title, kind, start_value, target_value, start_value, unit, weight, owner_id, auto_tasks, 0, sort_order, ?, ?, ? FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL",
        )
        .bind(id).bind(u.id).bind(&now).bind(&now).bind(g.id)
        .execute(&mut *tx).await.map_err(dbe)?.rows_affected() as u32;
        sqlx::query("INSERT OR IGNORE INTO gl_goal_viewers (goal_id, user_id, created_by, created_at) SELECT ?, user_id, ?, ? FROM gl_goal_viewers WHERE goal_id = ?")
            .bind(id).bind(u.id).bind(&now).bind(g.id)
            .execute(&mut *tx).await.map_err(dbe)?;
    }
    if dry {
        tx.rollback().await.map_err(dbe)?;
    } else {
        tx.commit().await.map_err(dbe)?;
        if created > 0 {
            let (s, t): (String, String) = (source.get("name"), target.get("name"));
            svc.audit(u.id, "goal.copy", "goal_period", pid, format!("Sao chép {created} mục tiêu, {krs_n} kết quả then chốt từ {s} sang {t}")).await;
        }
    }
    ok(json!({"dry_run": dry, "created": created, "key_results": krs_n, "skipped_existing": dup, "skipped_no_permission": denied}))
}

#[cfg(test)]
mod tests {
    use super::parents_first;

    #[test]
    fn cha_dung_truoc_con() {
        // con (3) khai trước cha (2) và ông (1); 4 có cha ngoài danh sách.
        let order = parents_first(&[(3, Some(2)), (2, Some(1)), (1, None), (4, Some(99))]);
        let pos = |i: usize| order.iter().position(|x| *x == i).unwrap();
        assert_eq!(order.len(), 4);
        assert!(pos(2) < pos(1) && pos(1) < pos(0));
    }

    #[test]
    fn vong_lap_khong_treo() {
        assert_eq!(parents_first(&[(1, Some(2)), (2, Some(1))]).len(), 2);
    }
}
