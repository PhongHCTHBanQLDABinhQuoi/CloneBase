//! Tiện ích chung: lỗi HTTP, kiểm tra đầu vào, tra cứu tổ chức (port rbac.js), lịch làm việc,
//! thông báo, nhật ký.

use crate::auth::{csrf_ok, err};
pub(crate) use crate::tables_svc::{all, insert_id, now_ts, one, run, vi, vs, P};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use platform_core::User;
use serde_json::Value;
use sqlx::SqlitePool;
use std::collections::HashSet;

pub(crate) type R<T> = Result<T, Response>;

pub(crate) fn bad(m: impl AsRef<str>) -> Response {
    err(StatusCode::BAD_REQUEST, m.as_ref())
}
pub(crate) fn forbid(m: impl AsRef<str>) -> Response {
    err(StatusCode::FORBIDDEN, m.as_ref())
}
pub(crate) fn nf(m: impl AsRef<str>) -> Response {
    err(StatusCode::NOT_FOUND, m.as_ref())
}
pub(crate) fn csrf(h: &HeaderMap) -> R<()> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(forbid("thiếu header X-Requested-With: qtdh"))
    }
}

/// Ghi CSDL, lỗi → 500 (đã ghi log ở `run`).
pub(crate) async fn exec(db: &SqlitePool, sql: &str, ps: &[P]) -> R<u64> {
    run(db, sql, ps).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi ghi dữ liệu"))
}
pub(crate) async fn insert(db: &SqlitePool, sql: &str, ps: &[P]) -> R<i64> {
    insert_id(db, sql, ps).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi ghi dữ liệu"))
}

pub(crate) fn ps(s: impl Into<String>) -> P {
    P::S(s.into())
}
pub(crate) fn popt(s: Option<&str>) -> P {
    s.filter(|x| !x.is_empty()).map_or(P::N, ps)
}
pub(crate) fn pint(v: Option<i64>) -> P {
    v.map_or(P::N, P::I)
}

pub(crate) fn parse_json(v: &Value) -> Value {
    match v {
        Value::String(s) => serde_json::from_str(s).unwrap_or(Value::Null),
        other => other.clone(),
    }
}
/// Cột JSON của bản ghi → mảng (rỗng nếu hỏng).
pub(crate) fn jarr(v: &Value, k: &str) -> Vec<Value> {
    v.get(k).map(parse_json).and_then(|x| x.as_array().cloned()).unwrap_or_default()
}
pub(crate) fn jobj(v: &Value, k: &str) -> serde_json::Map<String, Value> {
    v.get(k).map(parse_json).and_then(|x| x.as_object().cloned()).unwrap_or_default()
}

pub(crate) fn to_int(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}
/// Danh sách id nguyên dương, bỏ trùng (nhận mảng hoặc một giá trị).
pub(crate) fn uniq_ints(v: &Value) -> Vec<i64> {
    let items: Vec<Value> = match v {
        Value::Array(a) => a.clone(),
        Value::Null => vec![],
        x => vec![x.clone()],
    };
    let mut seen = HashSet::new();
    items.iter().filter_map(to_int).filter(|n| *n > 0 && seen.insert(*n)).collect()
}
pub(crate) fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
pub(crate) fn as_bool(v: &Value) -> bool {
    matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on"))
}
pub(crate) fn as_str(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        x => x.to_string(),
    }
}
pub(crate) fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// Trường chuỗi tùy chọn của thân yêu cầu (đã cắt khoảng trắng, kiểm độ dài).
pub(crate) fn opt_str(b: &Value, k: &str, max: usize, label: &str) -> R<Option<String>> {
    match b.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => {
            let s = as_str(v).trim().to_string();
            if s.chars().count() > max {
                return Err(bad(format!("{label} tối đa {max} ký tự")));
            }
            Ok(Some(s))
        }
    }
}
pub(crate) fn req_str(b: &Value, k: &str, max: usize, label: &str) -> R<String> {
    opt_str(b, k, max, label)?.filter(|s| !s.is_empty()).ok_or_else(|| bad(format!("{label} là bắt buộc")))
}
pub(crate) fn req_int(b: &Value, k: &str, label: &str) -> R<i64> {
    b.get(k).and_then(to_int).ok_or_else(|| bad(format!("{label} là bắt buộc")))
}

/// Bỏ dấu tiếng Việt + chữ thường (giống `unaccent` của Node).
pub(crate) fn unaccent(s: &str) -> String {
    const GROUPS: [(&str, char); 7] = [
        ("àáảãạăằắẳẵặâầấẩẫậ", 'a'),
        ("èéẻẽẹêềếểễệ", 'e'),
        ("ìíỉĩị", 'i'),
        ("òóỏõọôồốổỗộơờớởỡợ", 'o'),
        ("ùúủũụưừứửữự", 'u'),
        ("ỳýỷỹỵ", 'y'),
        ("đ", 'd'),
    ];
    s.to_lowercase()
        .chars()
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .map(|c| GROUPS.iter().find(|(g, _)| g.contains(c)).map_or(c, |(_, r)| *r))
        .collect()
}

pub(crate) async fn value_i(db: &SqlitePool, sql: &str, ps: &[P]) -> i64 {
    crate::tables_svc::count(db, sql, ps).await
}
pub(crate) async fn ids(db: &SqlitePool, sql: &str, ps: &[P]) -> Vec<i64> {
    all(db, sql, ps).await.iter().filter_map(|r| r.as_object().and_then(|o| o.values().next()).and_then(Value::as_i64)).collect()
}

// ── tổ chức (port rbac.js) ────────────────────────────────────────────────────
pub(crate) async fn name_of(db: &SqlitePool, uid: i64) -> String {
    one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(uid)])
        .await
        .map(|r| vs(&r, "full_name"))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("#{uid}"))
}
pub(crate) async fn names(db: &SqlitePool, list: &[i64]) -> String {
    let mut out = Vec::new();
    for i in list {
        out.push(name_of(db, *i).await);
    }
    out.join(", ")
}
pub(crate) async fn user_exists(db: &SqlitePool, id: i64) -> bool {
    one(db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.is_some()
}
pub(crate) async fn dept_exists(db: &SqlitePool, id: i64) -> bool {
    one(db, "SELECT 1 AS x FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.is_some()
}
pub(crate) async fn active_user(db: &SqlitePool, id: i64) -> bool {
    one(db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(id)]).await.is_some()
}
pub(crate) async fn filter_users(db: &SqlitePool, list: &[i64]) -> Vec<i64> {
    let mut out = Vec::new();
    for i in list {
        if user_exists(db, *i).await {
            out.push(*i);
        }
    }
    out
}
pub(crate) async fn user_dept(db: &SqlitePool, uid: i64) -> Option<i64> {
    one(db, "SELECT department_id FROM users WHERE id = ?", &[P::I(uid)]).await.and_then(|r| r["department_id"].as_i64())
}
pub(crate) async fn dept_name(db: &SqlitePool, id: i64) -> String {
    one(db, "SELECT name FROM departments WHERE id = ?", &[P::I(id)])
        .await
        .map(|r| vs(&r, "name"))
        .unwrap_or_else(|| format!("#{id}"))
}
pub(crate) async fn with_desc(db: &SqlitePool, roots: &[i64]) -> HashSet<i64> {
    match platform_core::scope::dept_tree(db).await {
        Ok(t) => platform_core::scope::with_descendants(roots, &t),
        Err(_) => roots.iter().copied().collect(),
    }
}
pub(crate) async fn setting(db: &SqlitePool, key: &str) -> Option<Value> {
    let r = one(db, "SELECT value FROM settings WHERE key = ?", &[ps(key)]).await?;
    let v = parse_json(&r["value"]);
    if v.is_null() {
        None
    } else {
        Some(v)
    }
}
pub(crate) async fn director_id(db: &SqlitePool) -> Option<i64> {
    if let Some(v) = setting(db, "org.director_user_id").await.and_then(|v| to_int(&v)).filter(|x| *x > 0) {
        return Some(v);
    }
    ids(
        db,
        "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
         WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1",
        &[],
    )
    .await
    .first()
    .copied()
}
/// Đi ngược cây phòng ban từ phòng của `uid`, trả giá trị đầu tiên `pick` tìm được.
async fn walk_dept(db: &SqlitePool, uid: i64, cols: &[&str]) -> Option<i64> {
    let mut did = user_dept(db, uid).await;
    for _ in 0..20 {
        let d = one(db, "SELECT * FROM departments WHERE id = ?", &[P::I(did?)]).await?;
        for c in cols {
            if let Some(h) = d[*c].as_i64().filter(|h| *h != 0 && *h != uid) {
                return Some(h);
            }
        }
        did = d["parent_id"].as_i64();
    }
    None
}
pub(crate) async fn dept_head_of(db: &SqlitePool, uid: i64) -> Option<i64> {
    walk_dept(db, uid, &["head_user_id", "deputy_user_id"]).await
}
pub(crate) async fn dept_leader_of(db: &SqlitePool, uid: i64) -> Option<i64> {
    if user_dept(db, uid).await.is_none() {
        return None;
    }
    match walk_dept(db, uid, &["leader_user_id"]).await {
        Some(x) => Some(x),
        None => director_id(db).await,
    }
}
pub(crate) async fn direct_manager_of(db: &SqlitePool, uid: i64) -> Option<i64> {
    let m = one(db, "SELECT manager_id FROM users WHERE id = ?", &[P::I(uid)]).await.and_then(|r| r["manager_id"].as_i64());
    if let Some(m) = m.filter(|m| *m != uid && *m != 0) {
        if active_user(db, m).await {
            return Some(m);
        }
    }
    dept_head_of(db, uid).await
}
pub(crate) async fn users_with_role(db: &SqlitePool, code: &str) -> Vec<i64> {
    let mut out = ids(
        db,
        "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
         WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'",
        &[ps(code)],
    )
    .await;
    // Vai trò thừa hưởng qua nhóm (bảng có thể chưa tồn tại → rỗng).
    out.extend(
        ids(
            db,
            "SELECT DISTINCT m.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
             JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id JOIN users u ON u.id = m.user_id \
             WHERE r.code = ? AND r.code <> 'admin' AND u.status = 'active' AND u.deleted_at IS NULL AND u.account_type <> 'guest'",
            &[ps(code)],
        )
        .await,
    );
    let mut seen = HashSet::new();
    out.retain(|x| seen.insert(*x));
    out
}
pub(crate) async fn role_codes(db: &SqlitePool, uid: i64) -> Vec<String> {
    all(db, "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?", &[P::I(uid)])
        .await
        .iter()
        .map(|r| vs(r, "code"))
        .collect()
}

// ── ủy quyền (đọc bảng của phân hệ Ủy quyền) ──────────────────────────────────
async fn delegation_side(db: &SqlitePool, uid: i64, want: &str, by: &str) -> Vec<i64> {
    let t = now_ts();
    let sql = format!(
        "SELECT DISTINCT d.{want} FROM dl_delegations d JOIN users u ON u.id = d.{want} AND u.deleted_at IS NULL \
         WHERE d.{by} = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? \
         AND d.scopes LIKE '%\"requests\"%'"
    );
    let mut v = ids(db, &sql, &[P::I(uid), ps(t.clone()), ps(t)]).await;
    v.retain(|x| *x != uid);
    v
}
/// Điều kiện SQL: ủy quyền `d` không giới hạn loại đề xuất, hoặc có chứa loại `type_expr`.
pub(crate) fn type_limit_sql(type_expr: &str) -> String {
    format!("(d.limits IS NULL OR json_type(d.limits, '$.request_types') IS NULL OR EXISTS (SELECT 1 FROM json_each(d.limits, '$.request_types') WHERE value = {type_expr}))")
}
/// Điều kiện SQL: người ở cột `principal_col` đang ủy quyền cho `uid` cho đề xuất loại `type_expr`.
pub(crate) fn behalf_sql(uid: i64, principal_col: &str, type_expr: &str) -> String {
    let t = now_ts();
    format!(
        "EXISTS (SELECT 1 FROM dl_delegations d JOIN users pu ON pu.id = d.principal_id AND pu.deleted_at IS NULL \
         WHERE d.principal_id = {principal_col} AND d.delegate_id = {uid} AND d.principal_id <> {uid} AND d.status = 'active' AND d.deleted_at IS NULL \
         AND d.start_at <= '{t}' AND d.end_at >= '{t}' AND d.scopes LIKE '%\"requests\"%' AND {})",
        type_limit_sql(type_expr)
    )
}
/// Người đang ủy quyền cho `uid` trên đề xuất thuộc loại `type_id`.
pub(crate) async fn principals_for(db: &SqlitePool, uid: i64, type_id: i64) -> Vec<i64> {
    let sql = format!("SELECT u.id FROM users u WHERE {}", behalf_sql(uid, "u.id", &type_id.to_string()));
    ids(db, &sql, &[]).await
}
/// Người được `uid` ủy quyền cho đề xuất loại `type_id`.
pub(crate) async fn delegates_for(db: &SqlitePool, uid: i64, type_id: i64) -> Vec<i64> {
    let t = now_ts();
    let sql = format!(
        "SELECT DISTINCT d.delegate_id FROM dl_delegations d JOIN users u ON u.id = d.delegate_id AND u.deleted_at IS NULL \
         WHERE d.principal_id = ? AND d.delegate_id <> ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? \
         AND d.scopes LIKE '%\"requests\"%' AND {}",
        type_limit_sql(&type_id.to_string())
    );
    ids(db, &sql, &[P::I(uid), P::I(uid), ps(t.clone()), ps(t)]).await
}

/// Người đang ủy quyền duyệt đề xuất cho `uid` (mọi loại — chỉ để hiển thị).
pub(crate) async fn principals_of(db: &SqlitePool, uid: i64) -> Vec<i64> {
    delegation_side(db, uid, "principal_id", "delegate_id").await
}

// ── thông báo + nhật ký ───────────────────────────────────────────────────────
pub(crate) struct Note<'a> {
    pub kind: &'a str,
    pub title: String,
    pub body: Option<String>,
    pub link: String,
    pub entity_id: Option<i64>,
    pub actor: Option<i64>,
}
pub(crate) async fn notify(db: &SqlitePool, to: &[i64], n: Note<'_>) {
    let action = ["assigned", "pending", "remind", "overdue", "review", "sign", "approve"]
        .iter()
        .any(|s| n.kind.ends_with(&format!(".{s}")));
    let mut seen = HashSet::new();
    for uid in to.iter().copied().filter(|u| *u > 0 && Some(*u) != n.actor) {
        if !seen.insert(uid) {
            continue;
        }
        let _ = run(
            db,
            "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
             VALUES (?, ?, ?, ?, ?, 'request', ?, ?, 0, ?, ?)",
            &[
                P::I(uid),
                ps(n.kind),
                ps(cut(&n.title, 300)),
                n.body.as_deref().filter(|b| !b.is_empty()).map_or(P::N, |b| ps(cut(b, 1000))),
                ps(n.link.clone()),
                pint(n.entity_id),
                pint(n.actor),
                ps(now_ts()),
                P::I(action as i64),
            ],
        )
        .await;
    }
}
pub(crate) async fn audit(db: &SqlitePool, u: &User, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<Value>) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        &[P::I(u.id), ps(action), ps(entity), pint(id), ps(cut(summary, 500)), data.map_or(P::N, |d| ps(d.to_string())), ps(now_ts())],
    )
    .await;
}

// ── lịch làm việc (SLA) ───────────────────────────────────────────────────────
/// Số ngày tính từ 1970-01-01 (thuật toán civil-from-days của H. Hinnant).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
pub(crate) fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { yoe + era * 400 + 1 } else { yoe + era * 400 }, m, d)
}
/// Phút tuyệt đối của chuỗi 'YYYY-MM-DD HH:MM:SS' (giờ địa phương).
pub(crate) fn minutes_of(s: &str) -> Option<i64> {
    let y = s.get(0..4)?.parse().ok()?;
    let m = s.get(5..7)?.parse().ok()?;
    let d = s.get(8..10)?.parse().ok()?;
    let h: i64 = s.get(11..13).and_then(|x| x.parse().ok()).unwrap_or(0);
    let mi: i64 = s.get(14..16).and_then(|x| x.parse().ok()).unwrap_or(0);
    Some(days_from_civil(y, m, d) * 1440 + h * 60 + mi)
}
fn hhmm(s: &str) -> Option<i64> {
    let (h, m) = s.split_once(':')?;
    Some(h.parse::<i64>().ok()? * 60 + m.get(0..2)?.parse::<i64>().ok()?)
}
/// Cộng số giờ làm việc (giờ hành chính, trừ cuối tuần/ngày lễ).
pub(crate) async fn add_working_hours(db: &SqlitePool, start: &str, hours: f64) -> Option<String> {
    let mut remaining = ((hours * 60.0).round() as i64).max(1);
    let mut iv = Vec::new();
    for (ka, a, kb, b) in [
        ("work.morning_start", "07:30", "work.morning_end", "11:30"),
        ("work.afternoon_start", "13:00", "work.afternoon_end", "17:00"),
    ] {
        let a = setting(db, ka).await.and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| a.into());
        let b = setting(db, kb).await.and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| b.into());
        if let (Some(a), Some(b)) = (hhmm(&a), hhmm(&b)) {
            if b > a {
                iv.push((a, b));
            }
        }
    }
    let abs = minutes_of(start)?;
    let (mut day, mut m) = (abs.div_euclid(1440), abs.rem_euclid(1440));
    let fmt = |day: i64, t: i64| {
        let (y, mo, d) = civil_from_days(day + t.div_euclid(1440));
        let t = t.rem_euclid(1440);
        format!("{y:04}-{mo:02}-{d:02} {:02}:{:02}:00", t / 60, t % 60)
    };
    if iv.is_empty() {
        return Some(fmt(day, m + remaining));
    }
    let hol = all(db, "SELECT date, part, kind FROM holidays", &[]).await;
    let sat = setting(db, "work.saturday").await.map_or(false, |v| truthy(&v));
    for _ in 0..3700 {
        let (y, mo, d) = civil_from_days(day);
        let ds = format!("{y:04}-{mo:02}-{d:02}");
        let makeup = hol.iter().any(|h| vs(h, "date") == ds && vs(h, "kind") == "makeup");
        let off = hol.iter().any(|h| vs(h, "date") == ds && vs(h, "kind") != "makeup" && !matches!(vs(h, "part").as_str(), "morning" | "afternoon"));
        let dow = (day + 4).rem_euclid(7); // 0 = Chủ nhật
        if makeup || (dow != 0 && (dow != 6 || sat) && !off) {
            for (a, b) in &iv {
                let from = (*a).max(m);
                if from >= *b {
                    continue;
                }
                if remaining <= b - from {
                    return Some(fmt(day, from + remaining));
                }
                remaining -= b - from;
            }
        }
        day += 1;
        m = 0;
    }
    None
}

pub(crate) fn can(u: &User, p: &str) -> bool {
    u.can(p)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unaccent_viet() {
        assert_eq!(unaccent("Đề xuất MUA sắm"), "de xuat mua sam");
    }
    #[test]
    fn date_roundtrip() {
        assert_eq!(civil_from_days(days_from_civil(2026, 12, 31) + 1), (2027, 1, 1));
        // 2026-12-14 là thứ Hai
        assert_eq!((days_from_civil(2026, 12, 14) + 4).rem_euclid(7), 1);
    }
}
