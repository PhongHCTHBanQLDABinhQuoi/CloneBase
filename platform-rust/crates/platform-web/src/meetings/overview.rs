//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/meetings/index.js.

use super::{fmt_dt, fmt_dt_vn, local_now, now_str, today_str, KINDS, PERM_VIEW_ALL};
use crate::tables_svc::{all, count, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn kind(k: &str) -> Option<&'static str> {
    KINDS.iter().find(|(c, _)| *c == k).map(|(_, v)| *v)
}

/// `visibleWhere(user, 'm')` của Node.
fn visible_where(u: &User) -> (String, Vec<P>) {
    if u.can(PERM_VIEW_ALL) {
        return ("1=1".into(), vec![]);
    }
    (
        "(m.in_week_schedule = 1 OR m.created_by = ? OR m.chair_id = ? OR m.secretary_id = ? OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ?))".into(),
        vec![P::I(u.id), P::I(u.id), P::I(u.id), P::I(u.id)],
    )
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let (wh, mut ps) = visible_where(u);
    let like = format!("%{q}%");
    ps.extend([P::S(like.clone()), P::S(like.clone()), P::S(like)]);
    let sql = format!("SELECT m.id, m.title, m.start_at, m.kind, m.status FROM mt_meetings m WHERE m.deleted_at IS NULL AND {wh} AND (m.title LIKE ? OR m.agenda LIKE ? OR m.location LIKE ?) ORDER BY m.start_at DESC LIMIT 10");
    Ok(all(db, &sql, &ps)
        .await
        .iter()
        .map(|m| {
            let cancelled = if vs(m, "status") == "cancelled" { ", Đã hủy" } else { "" };
            json!({ "type": "Cuộc họp", "title": m["title"], "subtitle": format!("{}, {}{cancelled}", fmt_dt_vn(&vs(m, "start_at")), kind(&vs(m, "kind")).unwrap_or("")), "link": format!("/meetings/{}", vi(m, "id")) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let td = today_str();
    let n = now_str();
    let today_count = count(db, "SELECT COUNT(*) FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ? WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline' AND substr(m.start_at, 1, 10) <= ? AND substr(m.end_at, 1, 10) >= ?", &[P::I(u.id), P::S(td.clone()), P::S(td.clone())]).await;
    let invites = count(db, "SELECT COUNT(*) FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ? WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response = 'pending' AND m.end_at >= ?", &[P::I(u.id), P::S(n.clone())]).await;
    let limit = fmt_dt(local_now() + time::Duration::days(7));
    let (wh, params) = visible_where(u);
    let mut ps = vec![P::S(n.clone()), P::S(limit)];
    ps.extend(params);
    ps.extend([P::I(u.id), P::I(u.id)]);
    let upcoming = all(db, &format!("SELECT m.*, r.name AS room_name FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ? AND m.start_at <= ? AND {wh} AND (m.in_week_schedule = 1 OR m.created_by = ? OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ? AND x.response <> 'decline')) ORDER BY m.start_at LIMIT 8"), &ps).await;
    let prep_open = count(db, "SELECT COUNT(*) FROM mt_prep_items p JOIN mt_meetings m ON m.id = p.meeting_id WHERE p.deleted_at IS NULL AND p.status <> 'done' AND p.user_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ?", &[P::I(u.id), P::S(n)]).await;
    let concl = count(db, "SELECT COUNT(*) FROM mt_meetings m WHERE m.deleted_at IS NULL AND m.concl_status = 'submitted' AND COALESCE(m.chair_id, m.created_by) = ?", &[P::I(u.id)]).await;
    let mut cards = vec![json!({ "label": "Cuộc họp hôm nay của tôi", "value": today_count, "link": "/meetings?tab=mine", "tone": "cyan", "icon": "calendar" })];
    for (v, label, tone, icon) in [
        (invites, "Lời mời họp chờ phản hồi", "orange", "bell"),
        (prep_open, "Nội dung cần chuẩn bị trước cuộc họp", "orange", "clipboard"),
        (concl, "Kết luận cuộc họp chờ tôi phê duyệt", "violet", "check-square"),
    ] {
        if v > 0 {
            cards.push(json!({ "label": label, "value": v, "link": "/meetings?tab=mine", "tone": tone, "icon": icon }));
        }
    }
    let items: Vec<Value> = upcoming
        .iter()
        .map(|m| {
            let start = vs(m, "start_at");
            let k = vs(m, "kind");
            let is_today = start.get(0..10) == Some(td.as_str());
            let room = vs(m, "room_name");
            let place = if room.is_empty() { vs(m, "location") } else { room };
            let mut it = json!({
                "title": m["title"], "link": format!("/meetings/{}", vi(m, "id")),
                "subtitle": format!("{}, {place}", fmt_dt_vn(&start)),
                "badgeColor": if is_today || k == "flag_ceremony" { "red" } else { "blue" },
            });
            if let Some(b) = if is_today { Some("Hôm nay") } else { kind(&k) } {
                it["badge"] = json!(b);
            }
            it
        })
        .collect();
    Ok(Some(json!({
        "cards": cards,
        "lists": [{ "title": "Lịch họp sắp tới", "link": "/meetings", "icon": "calendar", "emptyText": "Không có lịch họp trong 7 ngày tới", "items": items }],
    })))
}
