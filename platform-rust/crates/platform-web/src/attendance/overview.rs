//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/attendance/index.js.

use super::svc::{fmt_d, fmt_n, Svc, CORR_KINDS, DAY_STATUS};
use crate::tables_svc::{all, count, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn label<'a>(m: &[(&str, &'a str)], k: &str) -> Option<&'a str> {
    m.iter().find(|(c, _)| *c == k).map(|(_, v)| *v)
}
fn hm(ts: &str) -> &str {
    ts.get(11..16).unwrap_or("")
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = Svc::new(db.clone());
    let (_, d, _) = svc.current_shift_state(u.id).await;
    anyhow::ensure!(!d.is_null(), "không tính được ca hôm nay");
    let check_in = vs(&d, "check_in");
    let status = vs(&d, "status");
    let shift = &d["shift"];
    let late = d["late_minutes"].as_f64().filter(|n| *n != 0.0).map(|_| d["late_minutes"].to_string());
    let (value, tone, lbl): (Option<String>, &str, String) = if !check_in.is_empty() {
        let mut l = "Hôm nay".to_string();
        if !shift.is_null() {
            l += &format!(" — {}", vs(shift, "name"));
        }
        if let Some(m) = &late {
            l += &format!(" (muộn {m} phút)");
        }
        let out = vs(&d, "check_out");
        if !out.is_empty() {
            l += &format!(", ra ca {}", hm(&out));
        }
        (Some(format!("Vào ca lúc {}", hm(&check_in))), if late.is_some() { "orange" } else { "green" }, l)
    } else if ["leave", "business", "leave_business"].contains(&status.as_str()) {
        (label(DAY_STATUS, &status).map(String::from), "cyan", "Hôm nay".into())
    } else if !shift.is_null() {
        (
            Some("Chưa chấm công".into()),
            if status == "ongoing" { "red" } else { "orange" },
            format!("Hôm nay — {} {}–{}", vs(shift, "name"), vs(shift, "start_time"), vs(shift, "end_time")),
        )
    } else {
        (Some("Chưa chấm công".into()), "cyan", "Hôm nay — không có ca làm việc".into())
    };
    let me = [P::I(u.id)];
    let corr_n = count(db, "SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?", &me).await;
    let ot_n = count(db, "SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?", &me).await;
    let sw_n = count(db, "SELECT COUNT(*) FROM att_swaps WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?", &me).await;
    let mut first = json!({ "label": lbl, "link": "/attendance", "tone": tone, "icon": "clock" });
    if let Some(v) = value {
        first["value"] = json!(v);
    }
    let mut cards = vec![
        first,
        json!({ "label": "Đề xuất chấm công chờ tôi duyệt", "value": corr_n, "link": "/attendance/requests?type=correction&scope=approve", "tone": if corr_n > 0 { "orange" } else { "green" }, "icon": "user-check" }),
    ];
    let act_n = count(db, "SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND actual_status = 'declared' AND approver_id = ?", &me).await;
    if act_n > 0 {
        cards.push(json!({ "label": "Giờ làm thêm thực tế chờ tôi xác nhận", "value": act_n, "link": "/attendance/requests?type=overtime&scope=approve&actual=declared", "tone": "orange", "icon": "clock" }));
    }
    for sh in all(db, "SELECT month FROM att_timesheets WHERE status = 'locked' ORDER BY month DESC LIMIT 3", &[]).await {
        let month = vs(&sh, "month");
        let st = svc.approval_state(&month, Some(u)).await;
        if st["can"]["approve"].as_bool() == Some(true) {
            cards.push(json!({ "label": format!("Bảng công tháng {}/{} chờ tôi duyệt", month.get(5..7).unwrap_or(""), month.get(0..4).unwrap_or("")), "value": 1, "link": format!("/attendance/timesheet?month={month}"), "tone": "red", "icon": "check-square" }));
        }
    }
    let mut lists = vec![];
    let total = corr_n + ot_n + sw_n;
    if total > 0 {
        let mut items: Vec<Value> = vec![];
        for c in all(db, "SELECT c.id, c.date, c.kind, u.full_name FROM att_corrections c JOIN users u ON u.id = c.user_id WHERE c.deleted_at IS NULL AND c.status = 'pending' AND c.approver_id = ? ORDER BY c.id LIMIT 8", &me).await {
            let mut it = json!({ "title": format!("{} — đề xuất chấm công ngày {}", vs(&c, "full_name"), fmt_d(&vs(&c, "date"))), "link": format!("/attendance/requests?type=correction&open={}", vi(&c, "id")), "badge": "Chấm công", "badgeColor": "orange" });
            if let Some(k) = label(CORR_KINDS, &vs(&c, "kind")) {
                it["subtitle"] = json!(k);
            }
            items.push(it);
        }
        for o in all(db, "SELECT o.id, o.date, o.hours, u.full_name FROM att_overtime o JOIN users u ON u.id = o.user_id WHERE o.deleted_at IS NULL AND o.status = 'pending' AND o.approver_id = ? ORDER BY o.id LIMIT 8", &me).await {
            items.push(json!({ "title": format!("{} — làm thêm {} giờ ngày {}", vs(&o, "full_name"), fmt_n(o["hours"].as_f64().unwrap_or(0.0)), fmt_d(&vs(&o, "date"))), "link": format!("/attendance/requests?type=overtime&open={}", vi(&o, "id")), "badge": "Làm thêm", "badgeColor": "violet" }));
        }
        for s in all(db, "SELECT s.id, s.date, a.full_name, b.full_name AS target_name FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id WHERE s.deleted_at IS NULL AND s.status = 'pending' AND s.approver_id = ? ORDER BY s.id LIMIT 8", &me).await {
            items.push(json!({ "title": format!("{} ↔ {} — đổi ca ngày {}", vs(&s, "full_name"), vs(&s, "target_name"), fmt_d(&vs(&s, "date"))), "link": format!("/attendance/requests?type=swap&open={}", vi(&s, "id")), "badge": "Đổi ca", "badgeColor": "blue" }));
        }
        items.truncate(12);
        lists.push(json!({ "title": format!("Chấm công – Phân ca: chờ tôi duyệt ({total})"), "link": "/attendance/requests?scope=approve", "icon": "clock", "emptyText": "Không có đề xuất chờ duyệt", "items": items }));
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
