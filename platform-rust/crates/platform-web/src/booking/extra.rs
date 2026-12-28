//! Gói 6 (mức Base/Lark): nhóm tài nguyên, trường riêng theo loại, hạn duyệt, người theo dõi tài nguyên,
//! giao việc từ lượt đặt, xuất Excel danh sách. Tuyến và bảng RIÊNG của bản Rust.

use super::*;
use platform_core::entity::EntityAccess;
use std::collections::HashMap;

pub(super) fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/booking/groups", get(groups).post(group_create))
        .route("/api/booking/groups/{gid}", put(group_update).delete(group_delete))
        .route("/api/booking/fields", get(fields).post(field_create))
        .route("/api/booking/fields/{fid}", put(field_update).delete(field_delete))
        .route("/api/booking/sla", get(sla_get).put(sla_put))
        .route("/api/booking/resources/{rid}/{sub}/watch", get(watch_get).put(watch_on).delete(watch_off))
        .route("/api/booking/bookings/{id}/extras", get(extras))
        .route("/api/booking/bookings/{id}/tasks", post(task_create))
}

// ── Trường riêng ─────────────────────────────────────────────────────────────────────────────
const FIELD_TYPES: &[&str] = &["text", "number", "date", "select"];

#[derive(sqlx::FromRow, Serialize, Clone, Debug)]
pub(super) struct Field {
    pub id: i64,
    pub kind: String,
    pub label: String,
    #[sqlx(rename = "type")]
    #[serde(rename = "type")]
    pub ty: String,
    pub options: Option<String>,
    pub required: i64,
    pub sort_order: Option<i64>,
}

/// Kiểm giá trị người dùng nhập theo định nghĩa trường của MỘT loại tài nguyên; trả các cặp cần lưu.
pub(super) fn check_custom(fields: &[Field], input: Option<&Value>) -> Result<Vec<(i64, String)>, String> {
    let empty = Map::new();
    let map = match input {
        None | Some(Value::Null) => &empty,
        Some(Value::Object(o)) => o,
        Some(_) => return Err("Dữ liệu trường riêng không hợp lệ".into()),
    };
    let mut out = vec![];
    for f in fields {
        let v = match map.get(&f.id.to_string()) {
            Some(Value::String(s)) => s.trim().to_string(),
            Some(Value::Number(n)) => n.to_string(),
            _ => String::new(),
        };
        if v.is_empty() {
            if f.required != 0 {
                return Err(format!("{} là bắt buộc", f.label));
            }
            continue;
        }
        if v.chars().count() > 1000 {
            return Err(format!("{} quá dài", f.label));
        }
        let bad = match f.ty.as_str() {
            "number" => !v.parse::<f64>().map_or(false, f64::is_finite),
            "date" => crate::meetings::norm_datetime(&format!("{v} 00:00")).is_err(),
            "select" => !f.options.as_deref().unwrap_or("").lines().any(|o| o.trim() == v),
            _ => false,
        };
        if bad {
            return Err(format!("{} không hợp lệ", f.label));
        }
        out.push((f.id, v));
    }
    Ok(out)
}

impl BookingService {
    pub(super) async fn fields_of(&self, kind: &str) -> Result<Vec<Field>, sqlx::Error> {
        sqlx::query_as("SELECT id, kind, label, type, options, required, sort_order FROM bk_fields WHERE deleted_at IS NULL AND kind = ? ORDER BY sort_order, id")
            .bind(kind)
            .fetch_all(&self.db)
            .await
    }
    pub(super) async fn custom_of(&self, kind: &str, body: &Value) -> Result<Vec<(i64, String)>, axum::response::Response> {
        let fields = q(self.fields_of(kind).await)?;
        check_custom(&fields, body.get("custom")).map_err(|m| into_resp(bad(m)))
    }
    /// Thay toàn bộ giá trị trường riêng của lượt đặt.
    pub(super) async fn save_custom(&self, bid: i64, values: &[(i64, String)]) -> Result<(), sqlx::Error> {
        let mut tx = self.db.begin().await?;
        sqlx::query("DELETE FROM bk_field_values WHERE booking_id = ?").bind(bid).execute(&mut *tx).await?;
        for (fid, v) in values {
            sqlx::query("INSERT INTO bk_field_values (booking_id, field_id, value) VALUES (?, ?, ?)").bind(bid).bind(fid).bind(v).execute(&mut *tx).await?;
        }
        tx.commit().await
    }

    // ── Nhóm tài nguyên ──────────────────────────────────────────────────────────────────────
    /// Người quản lý nhóm của từng tài nguyên. Lỗi đọc ⇒ không ai được thêm quyền.
    pub(super) async fn group_managers(&self) -> HashMap<(String, i64), i64> {
        sqlx::query_as::<_, (String, i64, i64)>(
            "SELECT rg.kind, rg.resource_id, g.manager_id FROM bk_resource_groups rg JOIN bk_groups g ON g.id = rg.group_id \
             WHERE g.deleted_at IS NULL AND g.manager_id IS NOT NULL",
        )
        .fetch_all(&self.db)
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|(k, r, m)| ((k, r), m))
        .collect()
    }

    // ── Người theo dõi ───────────────────────────────────────────────────────────────────────
    /// Báo cho người theo dõi tài nguyên, trừ những người đã nhận thông báo cùng sự kiện.
    pub(super) async fn notify_watchers(&self, kind: &str, rid: i64, skip: &[Option<i64>], n: Note<'_>) {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT w.user_id FROM bk_watchers w JOIN users u ON u.id = w.user_id WHERE w.kind = ? AND w.resource_id = ? AND u.status = 'active' AND u.deleted_at IS NULL",
        )
        .bind(kind)
        .bind(rid)
        .fetch_all(&self.db)
        .await
        .unwrap_or_default();
        let to: Vec<Option<i64>> = ids.into_iter().map(Some).filter(|x| !skip.contains(x)).collect();
        self.notify(&to, n).await;
    }

    pub(super) async fn sla_hours(&self) -> f64 {
        sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'booking.sla_hours'")
            .fetch_optional(&self.db)
            .await
            .ok()
            .flatten()
            .and_then(|v| v.trim_matches('"').parse::<f64>().ok())
            .filter(|h| h.is_finite() && *h > 0.0)
            .unwrap_or(0.0)
    }
}

/// Hạn duyệt = lúc gửi + `hours` giờ, nhưng không muộn hơn giờ bắt đầu sử dụng.
pub(super) fn sla_due(created_at: &str, start_at: &str, hours: f64) -> String {
    let due = shift_min(created_at, (hours * 60.0).round() as i64);
    if due.as_str() > start_at && start_at > created_at { start_at.to_string() } else { due }
}

/// Giai đoạn cần báo: `remind` khi đã qua 3/4 thời hạn, `escalate` khi quá hạn.
pub(super) fn sla_stage(created_at: &str, start_at: &str, hours: f64, now: &str) -> Option<&'static str> {
    let due = sla_due(created_at, start_at, hours);
    let span = hours_between(created_at, &due);
    if now >= due.as_str() {
        Some("escalate")
    } else if now >= shift_min(created_at, (span * 45.0).round() as i64).as_str() {
        Some("remind")
    } else {
        None
    }
}

pub(super) async fn sla_tick(svc: &BookingService, now: &str) -> Result<(), sqlx::Error> {
    let hours = svc.sla_hours().await;
    if hours <= 0.0 {
        return Ok(());
    }
    let rows: Vec<BookingRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {BK_COLS} FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'pending' AND b.end_at > ?"
    )))
    .bind(now)
    .fetch_all(&svc.db)
    .await?;
    for b in rows {
        let Some(stage) = b.created_at.as_deref().and_then(|c| sla_stage(c, &b.start_at, hours, now)) else { continue };
        let first = sqlx::query("INSERT OR IGNORE INTO bk_sla_marks (booking_id, stage, at) VALUES (?, ?, ?)")
            .bind(b.id).bind(stage).bind(now).execute(&svc.db).await?.rows_affected() == 1;
        if !first {
            continue;
        }
        let res = svc.get_resource(&b.resource_kind, b.resource_id).await?;
        let Some(res) = res else { continue };
        let mut to = svc.approver_ids(&res).await;
        let title = if stage == "escalate" {
            // Leo thang: thêm mọi người có quyền quản lý chung.
            to.extend(svc.manage_ids().await.into_iter().map(Some));
            format!("Quá hạn duyệt lượt đặt: {}", res.label())
        } else {
            format!("Sắp đến hạn duyệt lượt đặt: {}", res.label())
        };
        svc.notify(&to, Note { typ: "booking.remind", title, body: Some(fmt_booking(&b.title, &b.start_at, &b.end_at)), bid: b.id, actor: None }).await;
    }
    Ok(())
}

impl BookingService {
    async fn manage_ids(&self) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL",
        )
        .bind(PERM_MANAGE)
        .fetch_all(&self.db)
        .await
        .unwrap_or_default()
    }
}

// ── Tuyến: nhóm ──────────────────────────────────────────────────────────────────────────────
async fn groups(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let rows: Vec<(i64, String, Option<i64>, Option<String>)> = q(sqlx::query_as(
        "SELECT g.id, g.name, g.manager_id, u.full_name FROM bk_groups g LEFT JOIN users u ON u.id = g.manager_id WHERE g.deleted_at IS NULL ORDER BY g.name",
    )
    .fetch_all(&svc.db)
    .await)?;
    let links: Vec<(i64, String, i64)> = q(sqlx::query_as("SELECT group_id, kind, resource_id FROM bk_resource_groups").fetch_all(&svc.db).await)?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|(id, name, manager_id, manager_name)| {
            let res: Vec<Value> = links.iter().filter(|l| l.0 == id).map(|l| json!({"kind": l.1, "resource_id": l.2})).collect();
            json!({"id": id, "name": name, "manager_id": manager_id, "manager_name": manager_name, "resources": res})
        })
        .collect();
    ok(json!(out))
}

fn group_input(b: &Value) -> Result<(String, Option<i64>), axum::response::Response> {
    let name = b.get("name").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if name.is_empty() || name.chars().count() > 200 {
        return Err(bad_r("Tên nhóm là bắt buộc (tối đa 200 ký tự)"));
    }
    Ok((name, b.get("manager_id").and_then(to_i64).filter(|x| *x > 0)))
}

/// Gán lại tài nguyên của nhóm; mỗi tài nguyên thuộc tối đa một nhóm.
async fn set_group_resources(svc: &BookingService, gid: i64, b: &Value) -> Result<(), axum::response::Response> {
    let Some(list) = b.get("resources").and_then(Value::as_array) else { return Ok(()) };
    let mut tx = q(svc.db.begin().await)?;
    q(sqlx::query("DELETE FROM bk_resource_groups WHERE group_id = ?").bind(gid).execute(&mut *tx).await)?;
    for it in list {
        let kind = it.get("kind").and_then(Value::as_str).unwrap_or("");
        let rid = it.get("resource_id").and_then(to_i64).unwrap_or(0);
        if !KINDS.iter().any(|(c, _)| *c == kind) || rid <= 0 {
            return Err(bad_r("Tài nguyên không hợp lệ"));
        }
        q(sqlx::query("INSERT OR REPLACE INTO bk_resource_groups (kind, resource_id, group_id) VALUES (?, ?, ?)").bind(kind).bind(rid).bind(gid).execute(&mut *tx).await)?;
    }
    q(tx.commit().await)
}

async fn group_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let (name, mgr) = group_input(&b)?;
    let id = q(sqlx::query("INSERT INTO bk_groups (name, manager_id, created_by, created_at) VALUES (?, ?, ?, ?)")
        .bind(&name).bind(mgr).bind(u.id).bind(now_str()).execute(&svc.db).await)?
    .last_insert_rowid();
    set_group_resources(&svc, id, &b).await?;
    svc.audit(u.id, "booking.group.create", "booking_group", Some(id), &format!("Tạo nhóm tài nguyên {name}"), Some(&b)).await;
    ok(json!({"id": id}))
}

async fn group_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let (name, mgr) = group_input(&b)?;
    let n = q(sqlx::query("UPDATE bk_groups SET name = ?, manager_id = ? WHERE id = ? AND deleted_at IS NULL").bind(&name).bind(mgr).bind(gid).execute(&svc.db).await)?;
    if n.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy nhóm")));
    }
    set_group_resources(&svc, gid, &b).await?;
    svc.audit(u.id, "booking.group.update", "booking_group", Some(gid), &format!("Sửa nhóm tài nguyên {name}"), Some(&b)).await;
    ok(json!({"ok": true}))
}

async fn group_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let n = q(sqlx::query("UPDATE bk_groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").bind(now_str()).bind(gid).execute(&svc.db).await)?;
    if n.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy nhóm")));
    }
    q(sqlx::query("DELETE FROM bk_resource_groups WHERE group_id = ?").bind(gid).execute(&svc.db).await)?;
    svc.audit(u.id, "booking.group.delete", "booking_group", Some(gid), "Xóa nhóm tài nguyên", None).await;
    ok(json!({"ok": true}))
}

// ── Tuyến: trường riêng ──────────────────────────────────────────────────────────────────────
#[derive(serde::Deserialize, Default)]
struct KindQ {
    kind: Option<String>,
}
async fn fields(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(p): Query<KindQ>) -> Out {
    let mut out = vec![];
    for (k, _) in KINDS.iter().filter(|(k, _)| p.kind.as_deref().map_or(true, |x| x == *k)) {
        out.extend(q(svc.fields_of(k).await)?);
    }
    ok(json!(out))
}

fn field_input(b: &Value) -> Result<(String, String, String, Option<String>, i64, i64), axum::response::Response> {
    let s = |k: &str| b.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string();
    let (kind, label, ty, options) = (s("kind"), s("label"), s("type"), s("options"));
    if !KINDS.iter().any(|(c, _)| *c == kind) {
        return Err(bad_r("Loại tài nguyên không hợp lệ"));
    }
    if label.is_empty() || label.chars().count() > 200 {
        return Err(bad_r("Tên trường là bắt buộc (tối đa 200 ký tự)"));
    }
    if !FIELD_TYPES.contains(&ty.as_str()) {
        return Err(bad_r("Kiểu trường không hợp lệ"));
    }
    if ty == "select" && options.lines().all(|l| l.trim().is_empty()) {
        return Err(bad_r("Cần nhập ít nhất một lựa chọn"));
    }
    let required = b.get("required").map_or(false, |v| v.as_bool().unwrap_or(v.as_i64() == Some(1))) as i64;
    let sort = b.get("sort_order").and_then(to_i64).unwrap_or(0);
    Ok((kind, label, ty, (!options.is_empty()).then_some(options), required, sort))
}

async fn field_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let (kind, label, ty, options, required, sort) = field_input(&b)?;
    let id = q(sqlx::query("INSERT INTO bk_fields (kind, label, type, options, required, sort_order) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(kind).bind(&label).bind(ty).bind(options).bind(required).bind(sort).execute(&svc.db).await)?
    .last_insert_rowid();
    svc.audit(u.id, "booking.field.create", "booking_field", Some(id), &format!("Thêm trường đặt chỗ {label}"), None).await;
    ok(json!({"id": id}))
}

async fn field_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(fid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let (kind, label, ty, options, required, sort) = field_input(&b)?;
    let n = q(sqlx::query("UPDATE bk_fields SET kind = ?, label = ?, type = ?, options = ?, required = ?, sort_order = ? WHERE id = ? AND deleted_at IS NULL")
        .bind(kind).bind(&label).bind(ty).bind(options).bind(required).bind(sort).bind(fid).execute(&svc.db).await)?;
    if n.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy trường")));
    }
    svc.audit(u.id, "booking.field.update", "booking_field", Some(fid), &format!("Sửa trường đặt chỗ {label}"), None).await;
    ok(json!({"ok": true}))
}

async fn field_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(fid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let n = q(sqlx::query("UPDATE bk_fields SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").bind(now_str()).bind(fid).execute(&svc.db).await)?;
    if n.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy trường")));
    }
    svc.audit(u.id, "booking.field.delete", "booking_field", Some(fid), "Xóa trường đặt chỗ", None).await;
    ok(json!({"ok": true}))
}

// ── Tuyến: hạn duyệt ─────────────────────────────────────────────────────────────────────────
async fn sla_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(json!({"hours": svc.sla_hours().await}))
}
async fn sla_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let Some(hours) = b.get("hours").and_then(Value::as_f64).filter(|x| (0.0..=720.0).contains(x)) else {
        return Err(bad_r("Hạn duyệt từ 0 (tắt) đến 720 giờ"));
    };
    q(sqlx::query("INSERT INTO settings (key, value) VALUES ('booking.sla_hours', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(hours.to_string()).execute(&svc.db).await)?;
    svc.audit(u.id, "booking.settings", "booking", None, &format!("Hạn duyệt lượt đặt: {hours} giờ"), None).await;
    ok(json!({"ok": true}))
}

// ── Tuyến: theo dõi ──────────────────────────────────────────────────────────────────────────
async fn resource_or_404(svc: &BookingService, kind: &str, rid: &str) -> Result<i64, axum::response::Response> {
    let id = rid.parse::<i64>().unwrap_or(0);
    q(svc.get_resource(kind, id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))?;
    Ok(id)
}
async fn watch_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path((kind, rid)): Path<(String, String)>) -> Out {
    let id = resource_or_404(&svc, &kind, &rid).await?;
    let on: Option<i64> = q(sqlx::query_scalar("SELECT 1 FROM bk_watchers WHERE kind = ? AND resource_id = ? AND user_id = ?").bind(&kind).bind(id).bind(u.id).fetch_optional(&svc.db).await)?;
    ok(json!({"watching": on.is_some()}))
}
async fn watch_on(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, rid)): Path<(String, String)>) -> Out {
    guard_csrf(&h)?;
    let id = resource_or_404(&svc, &kind, &rid).await?;
    q(sqlx::query("INSERT OR IGNORE INTO bk_watchers (kind, resource_id, user_id) VALUES (?, ?, ?)").bind(&kind).bind(id).bind(u.id).execute(&svc.db).await)?;
    ok(json!({"watching": true}))
}
async fn watch_off(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, rid)): Path<(String, String)>) -> Out {
    guard_csrf(&h)?;
    let id = rid.parse::<i64>().unwrap_or(0);
    q(sqlx::query("DELETE FROM bk_watchers WHERE kind = ? AND resource_id = ? AND user_id = ?").bind(&kind).bind(id).bind(u.id).execute(&svc.db).await)?;
    ok(json!({"watching": false}))
}

// ── Tuyến: phần thêm của lượt đặt và giao việc ───────────────────────────────────────────────
/// Chỉ người liên quan tới lượt đặt. Công việc liên kết còn phải qua quyền xem của phân hệ Công việc.
async fn extras(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let b = load(&svc, id).await?;
    if !q(svc.is_involved(&u, &b).await)? {
        return Err(into_resp(forbidden("Bạn không liên quan tới lượt đặt này")));
    }
    let custom: Vec<(i64, String, String)> = q(sqlx::query_as(
        "SELECT f.id, f.label, v.value FROM bk_field_values v JOIN bk_fields f ON f.id = v.field_id WHERE v.booking_id = ? ORDER BY f.sort_order, f.id",
    )
    .bind(b.id).fetch_all(&svc.db).await)?;
    let linked: Vec<(i64, String, String, Option<String>)> = q(sqlx::query_as(
        "SELECT t.id, t.title, t.status, u.full_name FROM bk_booking_tasks l JOIN tasks t ON t.id = l.task_id AND t.deleted_at IS NULL \
         LEFT JOIN users u ON u.id = t.assignee_id WHERE l.booking_id = ? ORDER BY t.id",
    )
    .bind(b.id).fetch_all(&svc.db).await)?;
    let entity = crate::tasks::TaskEntity::new(crate::tasks::TaskService::new(svc.db.clone()));
    let mut tasks = vec![];
    for (tid, title, status, assignee) in linked {
        if entity.can_view(&u, tid).await {
            tasks.push(json!({"id": tid, "title": title, "status": status, "assignee_name": assignee}));
        }
    }
    let hours = svc.sla_hours().await;
    let due = (b.status == "pending" && hours > 0.0).then(|| b.created_at.as_deref().map(|c| sla_due(c, &b.start_at, hours))).flatten();
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    let can_task = b.requester_id == u.id || svc.is_approver_of(&u, res.as_ref());
    ok(json!({
        "custom": custom.into_iter().map(|(fid, label, value)| json!({"field_id": fid, "label": label, "value": value})).collect::<Vec<_>>(),
        "tasks": tasks, "sla_due_at": due, "can_create_task": can_task && b.status != "cancelled" && b.status != "rejected",
    }))
}

async fn task_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let bk = load(&svc, id).await?;
    let res = q(svc.get_resource(&bk.resource_kind, bk.resource_id).await)?;
    if !(bk.requester_id == u.id || svc.is_approver_of(&u, res.as_ref())) {
        return Err(into_resp(forbidden("Chỉ người đăng ký hoặc người quản lý tài nguyên được giao việc chuẩn bị")));
    }
    if bk.status == "cancelled" || bk.status == "rejected" {
        return Err(bad_r("Lượt đặt đã hủy hoặc bị từ chối"));
    }
    let title = b.get("title").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let Some(assignee) = b.get("assignee_id").and_then(to_i64).filter(|x| *x > 0) else { return Err(bad_r("Cần chọn người thực hiện")) };
    if title.is_empty() || title.chars().count() > 480 {
        return Err(bad_r("Tên công việc là bắt buộc (tối đa 480 ký tự)"));
    }
    let due = b.get("due_date").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
    if due.as_deref().map_or(false, |d| crate::meetings::norm_datetime(&format!("{d} 00:00")).is_err()) {
        return Err(bad_r("Hạn không phải ngày hợp lệ"));
    }
    let label = res.as_ref().map(Resource::label).unwrap_or_default();
    let nt = crate::tasks::NewTask {
        title,
        assignee_id: assignee,
        description: Some(format!("Chuẩn bị cho lượt đặt {label}: {}\nXem lượt đặt: /#/booking/{}", fmt_booking(&bk.title, &bk.start_at, &bk.end_at), bk.id)),
        due_date: due.or_else(|| bk.start_at.get(..10).map(str::to_string)),
        source_type: Some("booking".into()),
        source_id: Some(bk.id),
        ..Default::default()
    };
    let tid = crate::tasks::TaskService::new(svc.db.clone()).create(&u, nt).await.map_err(|(code, msg)| match code {
        403 => into_resp(forbidden(&msg)),
        404 => into_resp(not_found(&msg)),
        _ => into_resp(bad(msg)),
    })?;
    q(sqlx::query("INSERT INTO bk_booking_tasks (booking_id, task_id) VALUES (?, ?)").bind(bk.id).bind(tid).execute(&svc.db).await)?;
    svc.hist(bk.id, u.id, "task", &format!("giao việc chuẩn bị #{tid}")).await;
    ok(json!({"task_id": tid}))
}

#[cfg(test)]
mod tests;
