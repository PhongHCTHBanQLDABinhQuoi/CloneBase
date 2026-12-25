//! Móc nối khối Cổng theo phân hệ: bản Rust của `module.portal(ctx, user)` mà 5 phân hệ Node khai báo
//! (đặt lịch, hội nhập, lương, tuyển dụng, đào tạo). Chữ, thứ tự và liên kết khớp từng trường với Node.
//! Mọi truy vấn lọc theo chính người đăng nhập.

use super::*;

pub(super) async fn booking(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !table_exists(db, "bk_bookings").await {
        return Ok(None);
    }
    let svc = crate::booking::BookingService::new(db.clone());
    let n = now_str();
    let mine = qa(db, "SELECT id, resource_kind, resource_id, title, status, start_at, end_at FROM bk_bookings WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','approved') AND end_at >= ? ORDER BY start_at LIMIT 5", &[P::I(user.id), P::S(n.clone())]).await?;
    let pending = mine.iter().filter(|b| s_of(b, "status") == "pending").count();
    let not_returned = qn(db, "SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND resource_kind <> 'room' AND requester_id = ? AND end_at < ?", &[P::I(user.id), P::S(n)]).await?;
    let mut items = vec![it("Lượt đặt sắp tới", mine.len(), Some("/booking/list?scope=mine"), None)];
    if pending > 0 {
        items.push(it("Đang chờ duyệt", pending, Some("/booking/list?scope=mine&status=pending"), Some("orange")));
    }
    if not_returned > 0 {
        items.push(it("Chưa ghi nhận trả", not_returned, Some("/booking/list?scope=mine&status=approved"), Some("red")));
    }
    let mut list = vec![];
    for b in &mine {
        let res = svc.get_resource(&s_of(b, "resource_kind"), i_of(b, "resource_id")).await?;
        let name = res.map(|r| r.label()).unwrap_or_default();
        let status = s_of(b, "status");
        let badge = crate::booking::STATUS.iter().find(|x| x.0 == status).map(|x| x.1);
        list.push(li(&format!("{name}: {}", s_of(b, "title")), Some(crate::booking::describe_range(&s_of(b, "start_at"), &s_of(b, "end_at"))),
            Some(&format!("/booking/{}", i_of(b, "id"))), badge, if status == "pending" { "orange" } else { "blue" }));
    }
    Ok(Some(Blk { key: "booking", module: "booking", title: "Đặt xe, thiết bị, phòng".into(), icon: "key", link: Some("/booking"), order: 70, items, list, note: None, empty: Some("Không có lượt đặt sắp tới") }.json()))
}

/// Phần trăm hoàn thành quy trình (đầu mục bỏ qua không tính vào mẫu số) — khớp `progress` của Node.
pub(super) fn pct(total: i64, done: i64, skipped: i64) -> i64 {
    let base = total - skipped;
    if base > 0 { (done * 200 + base) / (base * 2) } else if total > 0 { 100 } else { 0 }
}

pub(super) async fn onboarding(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["ob_processes", "ob_items"]).await {
        return Ok(None);
    }
    let td = today_str();
    let p = q1(db, "SELECT id, kind, status, start_date, probation_end FROM ob_processes WHERE deleted_at IS NULL AND employee_id = ? AND status IN ('active','done') ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, id DESC LIMIT 1", &[P::I(user.id)]).await?;
    let owned = qa(db, "SELECT i.id, i.title, i.due_date, i.process_id, e.full_name AS employee_name FROM ob_items i JOIN ob_processes p ON p.id = i.process_id \
                        LEFT JOIN users e ON e.id = p.employee_id \
                        WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id = ? AND p.employee_id <> ? \
                        ORDER BY i.due_date LIMIT 5", &[P::I(user.id), P::I(user.id)]).await?;
    if p.is_none() && owned.is_empty() {
        return Ok(None);
    }
    let mut items = vec![];
    if let Some(p) = &p {
        let pid = i_of(p, "id");
        let link = format!("/onboarding/{pid}");
        let st = qa(db, "SELECT status, due_date FROM ob_items WHERE process_id = ?", &[P::I(pid)]).await?;
        let is = |r: &Value, v: &[&str]| v.contains(&s_of(r, "status").as_str());
        let done = st.iter().filter(|r| is(r, &["done"])).count() as i64;
        let skipped = st.iter().filter(|r| is(r, &["skipped"])).count() as i64;
        let open: Vec<&Value> = st.iter().filter(|r| is(r, &["open", "pending"])).collect();
        let overdue = open.iter().filter(|r| !s_of(r, "due_date").is_empty() && s_of(r, "due_date") < td).count();
        let status = match s_of(p, "status").as_str() { "active" => "đang thực hiện", "done" => "hoàn thành", _ => "đã hủy" };
        let onboard = s_of(p, "kind") == "onboard";
        items.push(it(if onboard { "Quy trình hội nhập của tôi" } else { "Thủ tục nghỉ việc của tôi" }, format!("{}%, {status}", pct(st.len() as i64, done, skipped)), Some(&link), None));
        items.push(it("Ngày bắt đầu", fmt_d(&s_of(p, "start_date")), None, None));
        if !open.is_empty() {
            let v = if overdue > 0 { format!("{}, {overdue} quá hạn", open.len()) } else { open.len().to_string() };
            items.push(it("Đầu mục còn lại", v, Some(&link), if overdue > 0 { Some("red") } else { None }));
        }
        let mine = qn(db, "SELECT COUNT(*) FROM ob_items WHERE process_id = ? AND owner_id = ? AND item_kind IN ('read_ack','form') AND status IN ('open','pending')", &[P::I(pid), P::I(user.id)]).await?;
        if mine > 0 && s_of(p, "status") == "active" {
            items.push(it("Bước tôi cần tự thực hiện", mine, Some(&link), Some("orange")));
        }
        if onboard && !s_of(p, "probation_end").is_empty() {
            items.push(it("Hết thời gian thử việc", fmt_d(&s_of(p, "probation_end")), None, None));
        }
    }
    if !owned.is_empty() {
        let late = owned.iter().any(|i| s_of(i, "due_date") < td);
        items.push(it("Đầu mục tôi phụ trách cho người khác", owned.len(), Some("/onboarding?scope=mine"), if late { Some("red") } else { None }));
    }
    let list = owned.iter().map(|i| {
        let late = s_of(i, "due_date") < td;
        li(&s_of(i, "title"), Some(format!("{}, hạn {}", s_of(i, "employee_name"), fmt_d(&s_of(i, "due_date")))), Some(&format!("/onboarding/{}", i_of(i, "process_id"))), late.then_some("Quá hạn"), "red")
    }).collect();
    Ok(Some(Blk { key: "onboarding", module: "onboarding", title: "Hội nhập – nghỉ việc".into(), icon: "clipboard", link: Some("/onboarding"), order: 15, items, list, note: None, empty: None }.json()))
}

/// Phiếu lương: chỉ số lượng và liên kết, KHÔNG có số liệu lương.
pub(super) async fn payroll(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["pr_periods", "pr_rows", "pr_slip_views"]).await {
        return Ok(None);
    }
    let r = q1(db, "SELECT COUNT(*) AS total, SUM(CASE WHEN v.viewed_at IS NULL THEN 1 ELSE 0 END) AS fresh, SUM(CASE WHEN v.confirmed_at IS NULL THEN 1 ELSE 0 END) AS unconfirmed \
                    FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL \
                    LEFT JOIN pr_slip_views v ON v.period_id = p.id AND v.user_id = ? \
                    WHERE p.deleted_at IS NULL AND p.status = 'sent'", &[P::I(user.id), P::I(user.id)]).await?.unwrap_or(json!({}));
    let (total, fresh, unconfirmed) = (i_of(&r, "total"), i_of(&r, "fresh"), i_of(&r, "unconfirmed"));
    let items = vec![
        it("Phiếu lương mới", fresh, Some("/payroll?tab=slips"), if fresh > 0 { Some("green") } else { None }),
        it("Chưa xác nhận", unconfirmed, Some("/payroll?tab=slips"), if unconfirmed > 0 { Some("orange") } else { None }),
        it("Thu nhập năm của tôi", "Xem", Some("/payroll?tab=income"), None),
    ];
    let note = if total > 0 { "Số liệu lương chỉ hiển thị trong module Lương, chỉ bạn xem được." } else { "Chưa có phiếu lương nào được gửi cho bạn." };
    Ok(Some(Blk { key: "payroll", module: "payroll", title: "Phiếu lương".into(), icon: "file-text", link: Some("/payroll?tab=slips"), order: 45, items, list: vec![], note: Some(note), empty: None }.json()))
}

pub(super) async fn recruit(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["rc_council", "rc_campaigns", "rc_schedules", "rc_scores"]).await {
        return Ok(None);
    }
    let svc = crate::recruit::RecruitService::new(db.clone());
    if svc.council_campaign_ids(user.id).await.is_empty() {
        return Ok(None);
    }
    let pending = svc.pending_sheets(user.id, 8).await;
    let items = vec![it("Phiếu chấm cần chấm", pending.len(), Some("/recruit/scoring"), Some(if pending.is_empty() { "green" } else { "orange" }))];
    let list = pending.iter().map(|x| li(&format!("{}, {}", s_of(x, "full_name"), s_of(x, "round_name")), Some(s_of(x, "campaign_title")),
        Some(&format!("/recruit/candidates/{}?round={}", i_of(x, "candidate_id"), i_of(x, "round_id"))), None, "gray")).collect();
    Ok(Some(Blk { key: "recruit", module: "recruit", title: "Hội đồng tuyển dụng".into(), icon: "user-check", link: Some("/recruit/scoring"), order: 90, items, list, note: None, empty: Some("Không có phiếu cần chấm") }.json()))
}

pub(super) async fn training(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["tr_enrollments", "tr_courses"]).await {
        return Ok(None);
    }
    let td = today_str();
    let rows = qa(db, "SELECT e.course_id, e.status, e.due_date, e.progress_pct, c.title FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status <> 'draft' \
                       WHERE e.user_id = ? AND e.status <> 'cancelled' ORDER BY CASE e.status WHEN 'active' THEN 0 ELSE 1 END, COALESCE(e.due_date, '9999') LIMIT 30", &[P::I(user.id)]).await?;
    if rows.is_empty() {
        return Ok(None);
    }
    let active: Vec<&Value> = rows.iter().filter(|e| s_of(e, "status") == "active").collect();
    let late = |e: &Value| !s_of(e, "due_date").is_empty() && s_of(e, "due_date") < td;
    let overdue = active.iter().filter(|e| late(e)).count();
    let mut items = vec![it("Đang học", active.len(), Some("/training"), None), it("Đã hoàn thành", rows.len() - active.len(), Some("/training?tab=done"), Some("green"))];
    if overdue > 0 {
        items.push(it("Quá hạn", overdue, Some("/training"), Some("red")));
    }
    let list = active.iter().take(8).map(|e| {
        let due = s_of(e, "due_date");
        let tail = if due.is_empty() { String::new() } else { format!(", hạn {}", fmt_d(&due)) };
        li(&s_of(e, "title"), Some(format!("Tiến độ {}%{tail}", i_of(e, "progress_pct"))), Some(&format!("/training/learn/{}", i_of(e, "course_id"))), late(e).then_some("Quá hạn"), "red")
    }).collect();
    Ok(Some(Blk { key: "training", module: "training", title: "Đào tạo – Bồi dưỡng".into(), icon: "book", link: Some("/training"), order: 80, items, list, note: None, empty: Some("Không có khóa học đang học") }.json()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phan_tram_hoi_nhap_bo_muc_bo_qua_khoi_mau_so() {
        assert_eq!(pct(4, 1, 0), 25);
        assert_eq!(pct(3, 1, 1), 50);
        assert_eq!(pct(3, 2, 0), 67);
        assert_eq!(pct(2, 0, 2), 100);
        assert_eq!(pct(0, 0, 0), 0);
    }
}
