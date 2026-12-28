//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/booking/index.js.

use super::{describe_range, BookingService, PERM_MANAGE, STATUS};
use crate::meetings::now_str;
use crate::tables_svc::{all, count, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn status(s: &str) -> Option<&'static str> {
    STATUS.iter().find(|(c, _)| *c == s).map(|(_, v)| *v)
}

/// `resourceLabel(getResource(kind, id))`; không còn tài nguyên ⇒ rỗng.
async fn resource_label(svc: &BookingService, b: &Value) -> anyhow::Result<String> {
    Ok(svc.get_resource(&vs(b, "resource_kind"), vi(b, "resource_id")).await?.map(|r| r.label()).unwrap_or_default())
}

pub(crate) async fn search(db: &SqlitePool, _u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = BookingService::new(db.clone());
    let like = format!("%{q}%");
    let rows = all(db, "SELECT b.id, b.title, b.start_at, b.end_at, b.status, b.resource_kind, b.resource_id, u.full_name AS requester_name FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id WHERE b.deleted_at IS NULL AND (b.title LIKE ? OR b.destination LIKE ?) ORDER BY b.start_at DESC LIMIT 10", &[P::S(like.clone()), P::S(like)]).await;
    let mut out = vec![];
    for b in &rows {
        out.push(json!({
            "type": "Đặt lịch tài nguyên",
            "title": format!("{}: {}", resource_label(&svc, b).await?, vs(b, "title")),
            "subtitle": format!("{}, {}, {}", describe_range(&vs(b, "start_at"), &vs(b, "end_at")), vs(b, "requester_name"), status(&vs(b, "status")).unwrap_or("undefined")),
            "link": format!("/booking/{}", vi(b, "id")),
        }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = BookingService::new(db.clone());
    let n = now_str();
    let mut cards = vec![];
    // Node (`isAnyApprover`/`approverWhere`) chỉ xét quyền quản lý và `manager_id` của tài nguyên — không xét nhóm tài nguyên.
    let manage = u.can(PERM_MANAGE);
    if manage || count(db, "SELECT COUNT(*) FROM bk_resources WHERE manager_id = ? AND deleted_at IS NULL", &[P::I(u.id)]).await > 0 {
        let (wh, ps) = if manage {
            ("1=1", vec![])
        } else {
            ("(b.resource_kind <> 'room' AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = b.resource_id AND x.kind = b.resource_kind AND x.manager_id = ?))", vec![P::I(u.id)])
        };
        let pending = count(db, &format!("SELECT COUNT(*) FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'pending' AND {wh}"), &ps).await;
        cards.push(json!({ "label": "Lượt đặt xe, thiết bị, phòng chờ tôi duyệt", "value": pending, "link": "/booking/list?scope=approve", "tone": if pending > 0 { "orange" } else { "green" }, "icon": "key" }));
    }
    let upcoming = all(db, "SELECT b.* FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status IN ('pending','approved') AND b.end_at >= ? AND (b.requester_id = ? OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ?)) ORDER BY b.start_at LIMIT 6", &[P::S(n.clone()), P::I(u.id), P::I(u.id)]).await;
    let not_returned = count(db, "SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND status = 'approved' AND resource_kind <> 'room' AND requester_id = ? AND end_at < ?", &[P::I(u.id), P::S(n)]).await;
    if not_returned > 0 {
        cards.push(json!({ "label": "Xe, thiết bị đã dùng chưa ghi nhận trả", "value": not_returned, "link": "/booking/list?scope=mine&status=approved", "tone": "red", "icon": "key" }));
    }
    let mut lists = vec![];
    if !upcoming.is_empty() {
        cards.push(json!({ "label": "Lượt đặt tài nguyên sắp tới của tôi", "value": upcoming.len(), "link": "/booking/list?scope=mine", "tone": "cyan", "icon": "key", "kind": "info" }));
        let mut items = vec![];
        for b in &upcoming {
            let st = vs(b, "status");
            let mut it = json!({
                "title": format!("{}: {}", resource_label(&svc, b).await?, vs(b, "title")),
                "subtitle": describe_range(&vs(b, "start_at"), &vs(b, "end_at")),
                "link": format!("/booking/{}", vi(b, "id")),
                "badgeColor": if st == "pending" { "orange" } else { "blue" },
            });
            if let Some(s) = status(&st) {
                it["badge"] = json!(s);
            }
            items.push(it);
        }
        lists.push(json!({ "title": "Lịch xe, thiết bị, phòng của tôi", "link": "/booking/list?scope=mine", "icon": "key", "emptyText": "Không có lượt đặt sắp tới", "items": items }));
    }
    if cards.is_empty() && lists.is_empty() {
        return Ok(None);
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
