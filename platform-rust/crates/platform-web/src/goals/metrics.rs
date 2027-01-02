//! goals/metrics — dòng 594: BỘ CHỈ SỐ và NHÓM CHỈ SỐ của phân hệ Mục tiêu.
//!
//! Trước đây mỗi kết quả then chốt tự khai tên, đơn vị và kiểu đo riêng. Hai mục tiêu cùng đo
//! “tỷ lệ hồ sơ đúng hạn” nhưng gõ khác nhau thì không gộp, không so sánh và không ai sửa được
//! đơn vị ở một chỗ. Bộ chỉ số là danh mục dùng chung: mã, tên, đơn vị, kiểu, CHIỀU TỐT (lên hay
//! xuống), xếp theo nhóm. KR trỏ vào một chỉ số thì thừa hưởng toàn bộ.
//!
//! Sửa / xóa chỉ số cần quyền quản lý mục tiêu (`goals.manage`) hoặc lãnh đạo Ban — đây là danh
//! mục dùng chung cả cơ quan, không phải cấu hình riêng của một mục tiêu. Đọc thì ai cũng được,
//! vì người lập mục tiêu phải chọn được chỉ số.

use super::*;
use axum::extract::Query;
use axum::response::{IntoResponse, Response};
use serde_json::Map;
use std::collections::HashMap;

/// Đọc một chuỗi trong JSON (`""` khi thiếu) — y như `st` của các phân hệ khác.
pub(super) fn st_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
use st_of as st;

type Fail = Response;

fn dbe(e: sqlx::Error) -> Fail {
    into_resp(db_err(e))
}
fn fail(m: impl Into<String>) -> Fail {
    into_resp(bad(m))
}

pub(super) const KINDS: [(&str, &str); 4] =
    [("number", "Số lượng"), ("percent", "Phần trăm"), ("money", "Số tiền"), ("boolean", "Hoàn thành có/không")];
pub(super) const DIRECTIONS: [(&str, &str); 2] = [("up", "Càng cao càng tốt"), ("down", "Càng thấp càng tốt")];

/// Mã chỉ số / mã KR: chữ thường, số và gạch dưới, bắt đầu bằng chữ — để công thức gọi được.
pub(super) fn norm_code(raw: &str) -> Result<String, String> {
    let c = raw.trim().to_lowercase();
    if c.is_empty() {
        return Err("Mã là bắt buộc".into());
    }
    if c.len() > 40 {
        return Err("Mã tối đa 40 ký tự".into());
    }
    if !c.starts_with(|x: char| x.is_ascii_lowercase()) {
        return Err("Mã phải bắt đầu bằng chữ cái không dấu".into());
    }
    if !c.chars().all(|x| x.is_ascii_lowercase() || x.is_ascii_digit() || x == '_') {
        return Err("Mã chỉ gồm chữ thường không dấu, số và dấu gạch dưới".into());
    }
    Ok(c)
}

fn text_of(b: &Value, key: &str, label: &str, max: usize) -> Result<String, Fail> {
    let v = b.get(key).and_then(Value::as_str).map(str::trim).unwrap_or("");
    if v.is_empty() {
        return Err(fail(format!("{label} là bắt buộc")));
    }
    if v.chars().count() > max {
        return Err(fail(format!("{label} tối đa {max} ký tự")));
    }
    Ok(v.to_string())
}

async fn need_manage(svc: &GoalService, u: &User) -> Result<(), Fail> {
    if svc.can_manage(u) || svc.is_director(u).await {
        return Ok(());
    }
    Err(into_resp(forbidden("Chỉ người quản lý mục tiêu được sửa bộ chỉ số dùng chung")))
}

fn row_group(r: &sqlx::sqlite::SqliteRow) -> Value {
    json!({ "id": r.get::<i64, _>("id"), "name": r.get::<String, _>("name"), "sort_order": r.get::<i64, _>("sort_order") })
}
fn row_metric(r: &sqlx::sqlite::SqliteRow) -> Value {
    json!({
        "id": r.get::<i64, _>("id"), "group_id": r.get::<Option<i64>, _>("group_id"), "code": r.get::<String, _>("code"),
        "name": r.get::<String, _>("name"), "unit": r.get::<Option<String>, _>("unit"), "kind": r.get::<String, _>("kind"),
        "direction": r.get::<String, _>("direction"), "description": r.get::<Option<String>, _>("description"),
        "is_active": r.get::<i64, _>("is_active") != 0, "sort_order": r.get::<i64, _>("sort_order"),
        "kr_count": r.get::<i64, _>("kr_count"),
    })
}

// ── Nhóm chỉ số ────────────────────────────────────────────────────────────────
pub(super) async fn groups_list(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let rows = sqlx::query("SELECT id, name, sort_order FROM gl_metric_groups WHERE deleted_at IS NULL ORDER BY sort_order, name")
        .fetch_all(&svc.db)
        .await
        .map_err(dbe)?;
    Ok(Json(json!({ "data": rows.iter().map(row_group).collect::<Vec<_>>() })).into_response())
}

pub(super) async fn group_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let name = text_of(&b, "name", "Tên nhóm chỉ số", 120)?;
    let sort = b.get("sort_order").and_then(Value::as_i64).unwrap_or(0);
    let now = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO gl_metric_groups (name, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(&name)
    .bind(sort)
    .bind(u.id)
    .bind(&now)
    .bind(&now)
    .fetch_one(&svc.db)
    .await
    .map_err(dbe)?;
    svc.audit(u.id, "goal_metric_group.create", "gl_metric_group", id, format!("Thêm nhóm chỉ số “{name}”")).await;
    Ok(Json(json!({ "id": id, "name": name, "sort_order": sort })).into_response())
}

pub(super) async fn group_update(
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<i64>,
    h: HeaderMap,
    Json(b): Json<Value>,
) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let cu: Option<String> = sqlx::query_scalar("SELECT name FROM gl_metric_groups WHERE id = ? AND deleted_at IS NULL")
        .bind(id)
        .fetch_optional(&svc.db)
        .await
        .map_err(dbe)?;
    let cu = cu.ok_or_else(|| into_resp(not_found("Không tìm thấy nhóm chỉ số")))?;
    let name = match b.get("name") {
        Some(_) => text_of(&b, "name", "Tên nhóm chỉ số", 120)?,
        None => cu,
    };
    let sort = b.get("sort_order").and_then(Value::as_i64);
    sqlx::query("UPDATE gl_metric_groups SET name = ?, sort_order = COALESCE(?, sort_order), updated_at = ? WHERE id = ?")
        .bind(&name)
        .bind(sort)
        .bind(now_str())
        .bind(id)
        .execute(&svc.db)
        .await
        .map_err(dbe)?;
    svc.audit(u.id, "goal_metric_group.update", "gl_metric_group", id, format!("Sửa nhóm chỉ số “{name}”")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

pub(super) async fn group_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_metrics WHERE group_id = ? AND deleted_at IS NULL")
        .bind(id)
        .fetch_one(&svc.db)
        .await
        .map_err(dbe)?;
    if n > 0 {
        return Err(fail(format!("Nhóm còn {n} chỉ số — chuyển chúng sang nhóm khác trước khi xóa")));
    }
    let r = sqlx::query("UPDATE gl_metric_groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
        .bind(now_str())
        .bind(id)
        .execute(&svc.db)
        .await
        .map_err(dbe)?;
    if r.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy nhóm chỉ số")));
    }
    svc.audit(u.id, "goal_metric_group.delete", "gl_metric_group", id, "Xóa nhóm chỉ số".into()).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── Chỉ số ─────────────────────────────────────────────────────────────────────
pub(super) async fn metrics_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let mut sql = String::from(
        "SELECT m.id, m.group_id, m.code, m.name, m.unit, m.kind, m.direction, m.description, m.is_active, m.sort_order, \
         (SELECT COUNT(*) FROM gl_key_results k WHERE k.metric_id = m.id AND k.deleted_at IS NULL) AS kr_count \
         FROM gl_metrics m WHERE m.deleted_at IS NULL",
    );
    let gid = q.get("group_id").and_then(|x| x.parse::<i64>().ok());
    if gid.is_some() {
        sql.push_str(" AND m.group_id = ?");
    }
    // Mặc định chỉ trả chỉ số đang dùng; `?all=1` để màn hình quản trị thấy cả chỉ số đã ngừng.
    let het = q.get("all").is_some_and(|x| x == "1" || x == "true");
    if !het {
        sql.push_str(" AND m.is_active = 1");
    }
    sql.push_str(" ORDER BY m.sort_order, m.name");
    let mut qy = sqlx::query(sqlx::AssertSqlSafe(sql.clone()));
    if let Some(g) = gid {
        qy = qy.bind(g);
    }
    let rows = qy.fetch_all(&svc.db).await.map_err(dbe)?;
    Ok(Json(json!({ "data": rows.iter().map(row_metric).collect::<Vec<_>>(), "kinds": KINDS.iter().map(|(k, v)| json!({"key": k, "label": v})).collect::<Vec<_>>(), "directions": DIRECTIONS.iter().map(|(k, v)| json!({"key": k, "label": v})).collect::<Vec<_>>() })).into_response())
}

fn read_metric(b: &Value, cur: Option<&Value>) -> Result<(String, Option<String>, String, String, Option<String>, bool, i64), Fail> {
    let name = match (b.get("name"), cur) {
        (None, Some(c)) => st(c, "name"),
        _ => text_of(b, "name", "Tên chỉ số", 200)?,
    };
    let kind = match b.get("kind").and_then(Value::as_str) {
        Some(k) => {
            if !KINDS.iter().any(|(x, _)| *x == k) {
                return Err(fail("Kiểu chỉ số không hợp lệ"));
            }
            k.to_string()
        }
        None => cur.map(|c| st(c, "kind")).unwrap_or_else(|| "number".into()),
    };
    let dir = match b.get("direction").and_then(Value::as_str) {
        Some(d) => {
            if !DIRECTIONS.iter().any(|(x, _)| *x == d) {
                return Err(fail("Chiều tốt của chỉ số phải là “up” hoặc “down”"));
            }
            d.to_string()
        }
        None => cur.map(|c| st(c, "direction")).unwrap_or_else(|| "up".into()),
    };
    // Phần trăm thì mặc định đơn vị là “%” cho khỏi ai cũng phải gõ lại.
    let unit = match b.get("unit").and_then(Value::as_str).map(str::trim) {
        Some(x) if !x.is_empty() => Some(x.chars().take(20).collect::<String>()),
        Some(_) => None,
        None => match cur {
            Some(c) => c.get("unit").and_then(Value::as_str).map(str::to_string),
            None if kind == "percent" => Some("%".into()),
            None => None,
        },
    };
    let desc = match b.get("description").and_then(Value::as_str).map(str::trim) {
        Some(x) if !x.is_empty() => Some(x.chars().take(2000).collect::<String>()),
        Some(_) => None,
        None => cur.and_then(|c| c.get("description").and_then(Value::as_str).map(str::to_string)),
    };
    let active = b
        .get("is_active")
        .and_then(Value::as_bool)
        .unwrap_or_else(|| cur.and_then(|c| c.get("is_active").and_then(Value::as_bool)).unwrap_or(true));
    let sort = b
        .get("sort_order")
        .and_then(Value::as_i64)
        .unwrap_or_else(|| cur.and_then(|c| c.get("sort_order").and_then(Value::as_i64)).unwrap_or(0));
    Ok((name, unit, kind, dir, desc, active, sort))
}

pub(super) async fn metric_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let code = norm_code(b.get("code").and_then(Value::as_str).unwrap_or("")).map_err(fail)?;
    let trung: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_metrics WHERE code = ? AND deleted_at IS NULL")
        .bind(&code)
        .fetch_one(&svc.db)
        .await
        .map_err(dbe)?;
    if trung > 0 {
        return Err(fail(format!("Mã chỉ số “{code}” đã có")));
    }
    let gid = b.get("group_id").and_then(Value::as_i64).filter(|x| *x > 0);
    if let Some(g) = gid {
        let co: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_metric_groups WHERE id = ? AND deleted_at IS NULL")
            .bind(g)
            .fetch_one(&svc.db)
            .await
            .map_err(dbe)?;
        if co == 0 {
            return Err(fail("Nhóm chỉ số không tồn tại"));
        }
    }
    let (name, unit, kind, dir, desc, active, sort) = read_metric(&b, None)?;
    let now = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO gl_metrics (group_id, code, name, unit, kind, direction, description, is_active, sort_order, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(gid)
    .bind(&code)
    .bind(&name)
    .bind(&unit)
    .bind(&kind)
    .bind(&dir)
    .bind(&desc)
    .bind(i64::from(active))
    .bind(sort)
    .bind(u.id)
    .bind(&now)
    .bind(&now)
    .fetch_one(&svc.db)
    .await
    .map_err(dbe)?;
    svc.audit(u.id, "goal_metric.create", "gl_metric", id, format!("Thêm chỉ số “{name}” ({code})")).await;
    Ok(Json(json!({ "id": id, "code": code, "name": name, "unit": unit, "kind": kind, "direction": dir, "is_active": active })).into_response())
}

pub(super) async fn metric_update(
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<i64>,
    h: HeaderMap,
    Json(b): Json<Value>,
) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let row = sqlx::query(
        "SELECT id, group_id, code, name, unit, kind, direction, description, is_active, sort_order, 0 AS kr_count \
         FROM gl_metrics WHERE id = ? AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_optional(&svc.db)
    .await
    .map_err(dbe)?
    .ok_or_else(|| into_resp(not_found("Không tìm thấy chỉ số")))?;
    let cur = row_metric(&row);
    // Mã KHÔNG đổi được: công thức của KR gọi chỉ số theo mã, đổi mã là làm hỏng công thức của
    // người khác ở những mục tiêu mình không thấy. Muốn đổi thì ngừng dùng rồi khai mã mới.
    if b.get("code").and_then(Value::as_str).map(str::trim).is_some_and(|x| !x.is_empty() && *x != st(&cur, "code")) {
        return Err(fail("Không đổi được mã chỉ số — hãy ngừng dùng chỉ số này và khai một chỉ số mới"));
    }
    let gid = match b.get("group_id") {
        None => cur.get("group_id").and_then(Value::as_i64),
        Some(Value::Null) => None,
        Some(v) => {
            let g = v.as_i64().filter(|x| *x > 0).ok_or_else(|| fail("Nhóm chỉ số không hợp lệ"))?;
            let co: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_metric_groups WHERE id = ? AND deleted_at IS NULL")
                .bind(g)
                .fetch_one(&svc.db)
                .await
                .map_err(dbe)?;
            if co == 0 {
                return Err(fail("Nhóm chỉ số không tồn tại"));
            }
            Some(g)
        }
    };
    let (name, unit, kind, dir, desc, active, sort) = read_metric(&b, Some(&cur))?;
    sqlx::query(
        "UPDATE gl_metrics SET group_id = ?, name = ?, unit = ?, kind = ?, direction = ?, description = ?, is_active = ?, sort_order = ?, updated_at = ? WHERE id = ?",
    )
    .bind(gid)
    .bind(&name)
    .bind(&unit)
    .bind(&kind)
    .bind(&dir)
    .bind(&desc)
    .bind(i64::from(active))
    .bind(sort)
    .bind(now_str())
    .bind(id)
    .execute(&svc.db)
    .await
    .map_err(dbe)?;
    svc.audit(u.id, "goal_metric.update", "gl_metric", id, format!("Sửa chỉ số “{name}”")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

pub(super) async fn metric_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    // Chỉ số đang được KR dùng thì KHÔNG xóa: số liệu cũ sẽ mất chỗ dựa. Ngừng dùng là đủ.
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_key_results WHERE metric_id = ? AND deleted_at IS NULL")
        .bind(id)
        .fetch_one(&svc.db)
        .await
        .map_err(dbe)?;
    if n > 0 {
        return Err(fail(format!(
            "Chỉ số đang dùng ở {n} kết quả then chốt — đặt “ngừng dùng” thay vì xóa, để số liệu cũ giữ nguyên"
        )));
    }
    let r = sqlx::query("UPDATE gl_metrics SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
        .bind(now_str())
        .bind(id)
        .execute(&svc.db)
        .await
        .map_err(dbe)?;
    if r.rows_affected() == 0 {
        return Err(into_resp(not_found("Không tìm thấy chỉ số")));
    }
    svc.audit(u.id, "goal_metric.delete", "gl_metric", id, "Xóa chỉ số".into()).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── Nối chỉ số và CÔNG THỨC vào kết quả then chốt ───────────────────────────────

/// Đọc `metric_id` trong thân yêu cầu.
/// `Ok(None)` = không nhắc tới; `Ok(Some(None))` = gỡ chỉ số; `Ok(Some(Some(..)))` = đặt chỉ số.
#[allow(clippy::type_complexity)]
pub(super) async fn read_metric_ref(svc: &GoalService, b: &Value) -> Result<Option<Option<Value>>, Fail> {
    match b.get("metric_id") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(v) => {
            let id = v.as_i64().filter(|x| *x > 0).ok_or_else(|| fail("Chỉ số không hợp lệ"))?;
            let row = sqlx::query("SELECT id, code, name, unit, kind, direction, is_active FROM gl_metrics WHERE id = ? AND deleted_at IS NULL")
                .bind(id)
                .fetch_optional(&svc.db)
                .await
                .map_err(dbe)?
                .ok_or_else(|| fail("Chỉ số không tồn tại"))?;
            if row.get::<i64, _>("is_active") == 0 {
                return Err(fail(format!("Chỉ số “{}” đã ngừng dùng", row.get::<String, _>("name"))));
            }
            Ok(Some(Some(json!({
                "id": row.get::<i64, _>("id"), "code": row.get::<String, _>("code"), "name": row.get::<String, _>("name"),
                "unit": row.get::<Option<String>, _>("unit"), "kind": row.get::<String, _>("kind"), "direction": row.get::<String, _>("direction"),
            }))))
        }
    }
}

/// Mã của KR trong phạm vi một mục tiêu. Không gửi thì sinh `kr1`, `kr2`… cho khỏi ai cũng phải
/// nghĩ ra mã; gửi thì phải hợp lệ và chưa trùng trong chính mục tiêu đó.
pub(super) async fn read_kr_code(svc: &GoalService, goal_id: i64, kid: Option<i64>, b: &Value, cu: Option<&str>) -> Result<String, Fail> {
    let raw = b.get("code").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if raw.is_empty() {
        if let Some(c) = cu.filter(|x| !x.is_empty()) {
            return Ok(c.to_string());
        }
        let mut n = 1;
        loop {
            let c = format!("kr{n}");
            let trung: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_key_results WHERE goal_id = ? AND code = ? AND deleted_at IS NULL")
                .bind(goal_id)
                .bind(&c)
                .fetch_one(&svc.db)
                .await
                .map_err(dbe)?;
            if trung == 0 {
                return Ok(c);
            }
            n += 1;
            if n > 500 {
                return Err(fail("Mục tiêu có quá nhiều kết quả then chốt"));
            }
        }
    }
    let code = norm_code(raw).map_err(fail)?;
    let trung: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM gl_key_results WHERE goal_id = ? AND code = ? AND deleted_at IS NULL AND id <> COALESCE(?, 0)",
    )
    .bind(goal_id)
    .bind(&code)
    .bind(kid)
    .fetch_one(&svc.db)
    .await
    .map_err(dbe)?;
    if trung > 0 {
        return Err(fail(format!("Mã “{code}” đã có trong mục tiêu này")));
    }
    Ok(code)
}

/// Các KR của một mục tiêu dưới dạng “trường” để dùng chung `formula_kit` với Đề xuất và Bảng dữ
/// liệu. Một KR công thức thành trường `formula`, KR thường thành trường `number`.
async fn kr_fields(svc: &GoalService, goal_id: i64, them: Option<(Option<i64>, &str, &str, &str)>) -> Result<(Vec<Value>, Map<String, Value>), Fail> {
    let rows = sqlx::query("SELECT id, code, title, kind, formula, current_value FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL ORDER BY sort_order, id")
        .bind(goal_id)
        .fetch_all(&svc.db)
        .await
        .map_err(dbe)?;
    let moi_id = them.and_then(|x| x.0);
    let mut fields = vec![];
    let mut data = Map::new();
    for r in &rows {
        let id = r.get::<i64, _>("id");
        if moi_id == Some(id) {
            continue; // bản đang sửa: dùng giá trị MỚI ở dưới, không dùng bản trong CSDL
        }
        let code = r.get::<Option<String>, _>("code").unwrap_or_default();
        if code.is_empty() {
            continue;
        }
        let kind = r.get::<String, _>("kind");
        let ct = r.get::<Option<String>, _>("formula").unwrap_or_default();
        if kind == "formula" && !ct.is_empty() {
            fields.push(json!({ "key": code, "label": r.get::<String, _>("title"), "type": "formula", "formula": ct }));
        } else {
            fields.push(json!({ "key": code, "label": r.get::<String, _>("title"), "type": "number" }));
        }
        data.insert(code, json!(r.get::<f64, _>("current_value")));
    }
    if let Some((_, code, title, ct)) = them {
        if ct.is_empty() {
            fields.push(json!({ "key": code, "label": title, "type": "number" }));
        } else {
            fields.push(json!({ "key": code, "label": title, "type": "formula", "formula": ct }));
        }
    }
    Ok((fields, data))
}

/// Kiểm công thức của một KR NGAY LÚC LƯU: tham chiếu phải là mã KR có thật trong cùng mục tiêu,
/// không tự gọi mình, không vòng tròn. Báo lỗi bằng chính lời của `formula_kit`.
pub(super) async fn check_kr_formula(
    svc: &GoalService,
    goal_id: i64,
    kid: Option<i64>,
    code: &str,
    title: &str,
    ct: &str,
) -> Result<(), Fail> {
    if ct.trim().is_empty() {
        return Err(fail("Kết quả then chốt kiểu công thức phải có công thức"));
    }
    if ct.chars().count() > 1000 {
        return Err(fail("Công thức tối đa 1000 ký tự"));
    }
    let (fields, _) = kr_fields(svc, goal_id, Some((kid, code, title, ct))).await?;
    crate::formula_kit::check_formulas(&fields).map_err(fail)
}

/// Tính lại mọi KR công thức của một mục tiêu sau khi một giá trị đổi, rồi tính lại tiến độ của
/// chính chúng. Đặt ở một chỗ để không lối vào nào (check-in, sửa KR, lấy số từ Bảng dữ liệu) quên.
pub(super) async fn recalc_formula_krs(svc: &GoalService, goal_id: i64) -> Result<(), sqlx::Error> {
    let rows = match sqlx::query("SELECT id, code, title, kind, formula, current_value, start_value, target_value FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL ORDER BY sort_order, id")
        .bind(goal_id)
        .fetch_all(&svc.db)
        .await
    {
        Ok(r) => r,
        Err(e) => return Err(e),
    };
    if !rows.iter().any(|r| r.get::<String, _>("kind") == "formula") {
        return Ok(());
    }
    let mut fields = vec![];
    let mut data = Map::new();
    for r in &rows {
        let code = r.get::<Option<String>, _>("code").unwrap_or_default();
        if code.is_empty() {
            continue;
        }
        let ct = r.get::<Option<String>, _>("formula").unwrap_or_default();
        if r.get::<String, _>("kind") == "formula" && !ct.is_empty() {
            fields.push(json!({ "key": code.clone(), "label": r.get::<String, _>("title"), "type": "formula", "formula": ct, "decimals": 2 }));
        } else {
            fields.push(json!({ "key": code.clone(), "label": r.get::<String, _>("title"), "type": "number" }));
        }
        data.insert(code, json!(r.get::<f64, _>("current_value")));
    }
    crate::formula_kit::compute_formulas(&fields, &mut data);
    let now = now_str();
    for r in rows.iter().filter(|r| r.get::<String, _>("kind") == "formula") {
        let code = r.get::<Option<String>, _>("code").unwrap_or_default();
        let moi = data.get(&code).and_then(Value::as_f64).unwrap_or(0.0);
        let cu = r.get::<f64, _>("current_value");
        if (moi - cu).abs() <= f64::EPSILON {
            continue;
        }
        let p = kr_value_progress("formula", r.get::<f64, _>("start_value"), r.get::<f64, _>("target_value"), moi);
        sqlx::query("UPDATE gl_key_results SET current_value = ?, progress = ?, updated_at = ? WHERE id = ?")
            .bind(moi)
            .bind(p)
            .bind(&now)
            .bind(r.get::<i64, _>("id"))
            .execute(&svc.db)
            .await?;
    }
    Ok(())
}
