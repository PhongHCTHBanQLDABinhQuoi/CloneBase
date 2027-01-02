//! Nghiệp vụ luồng duyệt: port `service.js` (quyền xem/xử lý, lập kế hoạch, gửi, duyệt, từ chối,
//! trả lại, chuyển tiếp, bổ sung/giao bước, vô hiệu, thay người duyệt, hủy, SLA).

use super::fields::{self, DataOpts};
use super::util::*;
use super::{PERM_INVALIDATE, PERM_TYPES, PERM_VIEW_ALL};
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use tokio::sync::Mutex;

/// Tuần tự hóa mọi thao tác ghi của phân hệ trong tiến trình gateway (tránh hai người duyệt cùng lúc).
pub(crate) static WRITE_LOCK: Mutex<()> = Mutex::const_new(());

pub(crate) const APPROVER_TYPES: [(&str, &str); 8] = [
    ("direct_manager", "Quản lý trực tiếp của người đề xuất"),
    ("dept_head", "Trưởng phòng của người đề xuất"),
    ("dept_leader", "Lãnh đạo Ban phụ trách phòng"),
    ("director", "Giám đốc"),
    ("user", "Người cụ thể"),
    ("users", "Nhiều người cụ thể (cố định)"),
    ("role", "Người có vai trò"),
    ("flexible", "Người đề xuất tự chọn (từ danh sách cho trước)"),
];
pub(crate) const STEP_MODES: [(&str, &str); 3] = [
    ("sequential", "Tuần tự – lần lượt từng người"),
    ("parallel", "Song song – tất cả cùng nhận, phải đồng ý hết"),
    ("any", "Một người bất kỳ đồng ý là đủ"),
];
pub(crate) const STATUS: [(&str, &str); 7] = [
    ("draft", "Nháp"),
    ("pending", "Chờ duyệt"),
    ("approved", "Đã duyệt"),
    ("rejected", "Từ chối"),
    ("returned", "Trả lại bổ sung"),
    ("cancelled", "Đã hủy"),
    ("invalidated", "Đã vô hiệu"),
];
const MAX_PICK: usize = 20;
/// Dòng 624/636: số nhánh tối đa của một bước. Nhiều hơn thì người dựng luồng không đọc nổi.
const MAX_NHANH: usize = 10;

pub(crate) fn status_label(s: &str) -> &'static str {
    STATUS.iter().find(|(k, _)| *k == s).map_or("", |(_, v)| *v)
}
pub(crate) fn step_mode(s: &Value) -> String {
    let m = vs(s, "mode");
    if STEP_MODES.iter().any(|(k, _)| *k == m) {
        m
    } else if vs(s, "approver_type") == "role" {
        "any".into()
    } else {
        "sequential".into()
    }
}
pub(crate) fn step_key(s: &Value, i: usize) -> String {
    let k = vs(s, "key");
    if k.is_empty() {
        format!("idx{}", i + 1)
    } else {
        k
    }
}

// ── loại đề xuất ─────────────────────────────────────────────────────────────
pub(crate) fn decode_type(mut t: Value) -> Value {
    for k in ["fields", "steps", "default_followers", "allow_users", "allow_depts", "allow_roles", "cond_followers"] {
        t[k] = Value::Array(jarr(&t, k));
    }
    for k in ["counter_enabled", "attach_required", "sla_editable", "print_approved_only"] {
        t[k] = json!(truthy(&t[k]) as i64);
    }
    t
}
pub(crate) async fn get_type(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM req_types WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.map(decode_type)
}
pub(crate) fn is_restricted(t: &Value) -> bool {
    ["allow_users", "allow_depts", "allow_roles"].iter().any(|k| !jarr(t, k).is_empty())
}
pub(crate) async fn can_use_type(db: &SqlitePool, user: &User, t: &Value) -> bool {
    if !is_restricted(t) || user.is_admin {
        return true;
    }
    if jarr(t, "allow_users").iter().filter_map(to_int).any(|x| x == user.id) {
        return true;
    }
    let roles = jarr(t, "allow_roles");
    if !roles.is_empty() && role_codes(db, user.id).await.iter().any(|r| roles.iter().any(|x| x.as_str() == Some(r))) {
        return true;
    }
    let depts: Vec<i64> = jarr(t, "allow_depts").iter().filter_map(to_int).collect();
    match user.department_id {
        Some(d) if !depts.is_empty() => with_desc(db, &depts).await.contains(&d),
        _ => false,
    }
}
pub(crate) async fn scope_text(db: &SqlitePool, t: &Value) -> String {
    if !is_restricted(t) {
        return "Mọi người".into();
    }
    let mut parts = Vec::new();
    let users = uniq_ints(&t["allow_users"]);
    if !users.is_empty() {
        parts.push(format!("người: {}", names(db, &users).await));
    }
    let depts = uniq_ints(&t["allow_depts"]);
    if !depts.is_empty() {
        let mut n = Vec::new();
        for d in depts {
            n.push(dept_name(db, d).await);
        }
        parts.push(format!("phòng/tổ: {}", n.join(", ")));
    }
    let roles = jarr(t, "allow_roles");
    if !roles.is_empty() {
        let mut n = Vec::new();
        for c in roles {
            let c = as_str(&c);
            n.push(one(db, "SELECT name FROM roles WHERE code = ?", &[ps(c.clone())]).await.map_or(c, |r| vs(&r, "name")));
        }
        parts.push(format!("vai trò: {}", n.join(", ")));
    }
    parts.join("; ")
}

pub(crate) async fn norm_steps(db: &SqlitePool, list: &Value, flds: &[Value]) -> R<Vec<Value>> {
    let list = parse_json(list);
    let Some(list) = list.as_array().filter(|a| !a.is_empty()) else { return Err(bad("Luồng duyệt cần ít nhất một bước")) };
    if list.len() > 15 {
        return Err(bad("Luồng duyệt tối đa 15 bước"));
    }
    let mut keys = HashSet::new();
    let mut out = Vec::new();
    for (i, s) in list.iter().enumerate() {
        let name = cut(vs(s, "name").trim(), 200);
        if name.is_empty() {
            return Err(bad(format!("Bước duyệt thứ {} chưa có tên", i + 1)));
        }
        let ty = vs(s, "approver_type");
        if !APPROVER_TYPES.iter().any(|(k, _)| *k == ty) {
            return Err(bad(format!("Bước \"{name}\": loại người duyệt không hợp lệ")));
        }
        let mut key = vs(s, "key").trim().to_string();
        if !fields::step_ref_ok(&key) || keys.contains(&key) {
            let mut n = 0;
            loop {
                let mut buf = [0u8; 4];
                let _ = getrandom::fill(&mut buf);
                key = format!("b{:08x}", u32::from_le_bytes(buf));
                n += 1;
                if !keys.contains(&key) || n > 20 {
                    break;
                }
            }
        }
        keys.insert(key.clone());
        let mut o = json!({ "key": key, "name": name, "approver_type": ty });
        match ty.as_str() {
            "user" => match to_int(&s["user_id"]) {
                Some(u) if user_exists(db, u).await => o["user_id"] = json!(u),
                _ => return Err(bad(format!("Bước \"{name}\": cần chọn người duyệt"))),
            },
            "users" => {
                let l = filter_users(db, &uniq_ints(&s["user_ids"])).await;
                if l.is_empty() {
                    return Err(bad(format!("Bước \"{name}\": cần chọn ít nhất một người duyệt")));
                }
                if l.len() > MAX_PICK {
                    return Err(bad(format!("Bước \"{name}\": tối đa {MAX_PICK} người duyệt")));
                }
                o["user_ids"] = json!(l);
            }
            "role" => {
                let role = vs(s, "role");
                if one(db, "SELECT 1 AS x FROM roles WHERE code = ?", &[ps(role.clone())]).await.is_none() {
                    return Err(bad(format!("Bước \"{name}\": cần chọn vai trò")));
                }
                o["role"] = json!(role);
            }
            "flexible" => {
                let all_users = truthy(&s["candidates_all"]);
                o["candidates_all"] = json!(all_users);
                if !all_users {
                    let l = filter_users(db, &uniq_ints(&s["candidates"])).await;
                    if l.is_empty() {
                        return Err(bad(format!("Bước \"{name}\": cần chọn danh sách người duyệt để người đề xuất lựa chọn (hoặc chọn “toàn bộ nhân sự”)")));
                    }
                    if l.len() > 200 {
                        return Err(bad(format!("Bước \"{name}\": danh sách lựa chọn tối đa 200 người")));
                    }
                    o["candidates"] = json!(l);
                }
                o["required"] = json!(truthy(&s["required"]));
                let max = if s["max"].is_null() || s["max"].as_str() == Some("") { Some(1) } else { to_int(&s["max"]) };
                match max {
                    Some(m) if (1..=MAX_PICK as i64).contains(&m) => o["max"] = json!(m),
                    _ => return Err(bad(format!("Bước \"{name}\": số người được chọn tối đa phải từ 1 đến {MAX_PICK}"))),
                }
            }
            _ => {}
        }
        o["mode"] = json!(step_mode(s));
        if !s["sla_hours"].is_null() && !as_str(&s["sla_hours"]).trim().is_empty() {
            let h = sla_hours(&s["sla_hours"], &name)?;
            if h > 0.0 {
                o["sla_hours"] = json!(h);
            }
        }
        if let Some(c) = fields::norm_condition(&s["condition"], flds, &name)? {
            o["condition"] = c;
        }
        let raw = uniq_ints(&s["dept_condition"]["ids"]);
        if !raw.is_empty() {
            let mut l = Vec::new();
            for d in raw {
                if dept_exists(db, d).await {
                    l.push(d);
                }
            }
            if l.is_empty() {
                return Err(bad(format!("Điều kiện phòng/tổ của bước \"{name}\": phòng/tổ không tồn tại")));
            }
            o["dept_condition"] = json!({ "op": if vs(&s["dept_condition"], "op") == "not_in" { "not_in" } else { "in" }, "ids": l });
        }
        if let Some(t) = fields::norm_cond_tree(db, &s["cond"], flds, &format!("Điều kiện của bước \"{name}\"")).await? {
            o["cond"] = t;
        }
        if truthy(&s["require_sign"]) {
            o["require_sign"] = json!(true);
        }
        if truthy(&s["note"]) {
            o["note"] = json!(cut(vs(s, "note").trim(), 500));
        }
        // Dòng 624/636: rẽ nhánh. Giữ nguyên để kiểm ở lượt hai, khi đã biết hết mã bước.
        if s["branches"].is_array() || truthy(&s["goto_else"]) {
            o["branches"] = s["branches"].clone();
            o["goto_else"] = s["goto_else"].clone();
        }
        out.push(o);
    }
    // ── Lượt hai: kiểm đích rẽ nhánh. Đích phải là một bước ĐỨNG SAU, nên luồng không chạy vòng.
    let ma: Vec<String> = out.iter().map(|o| vs(o, "key")).collect();
    for i in 0..out.len() {
        let ten = vs(&out[i], "name");
        let mut nhanh: Vec<Value> = vec![];
        let tho = out[i]["branches"].clone();
        for (j, b) in tho.as_array().unwrap_or(&vec![]).iter().enumerate() {
            let dich = vs(b, "goto");
            let Some(k) = ma.iter().position(|x| *x == dich) else {
                return Err(bad(format!("Bước \"{ten}\": nhánh thứ {} trỏ tới bước không có trong luồng", j + 1)));
            };
            if k <= i {
                return Err(bad(format!("Bước \"{ten}\": nhánh thứ {} phải trỏ tới một bước ĐỨNG SAU, không quay ngược lại", j + 1)));
            }
            let Some(c) = fields::norm_cond_tree(db, &b["cond"], flds, &format!("Nhánh thứ {} của bước \"{ten}\"", j + 1)).await? else {
                return Err(bad(format!("Bước \"{ten}\": nhánh thứ {} chưa có điều kiện", j + 1)));
            };
            nhanh.push(json!({ "cond": c, "goto": dich }));
        }
        if nhanh.len() > MAX_NHANH {
            return Err(bad(format!("Bước \"{ten}\": tối đa {MAX_NHANH} nhánh")));
        }
        let khac = vs(&out[i], "goto_else");
        let mut khac_ok = Value::Null;
        if !khac.is_empty() {
            let Some(k) = ma.iter().position(|x| *x == khac) else {
                return Err(bad(format!("Bước \"{ten}\": nhánh mặc định trỏ tới bước không có trong luồng")));
            };
            if k <= i {
                return Err(bad(format!("Bước \"{ten}\": nhánh mặc định phải trỏ tới một bước ĐỨNG SAU")));
            }
            khac_ok = json!(khac);
        }
        if let Some(o) = out[i].as_object_mut() {
            o.remove("branches");
            o.remove("goto_else");
            if !nhanh.is_empty() || !khac_ok.is_null() {
                let mut b = json!({ "branches": nhanh });
                if !khac_ok.is_null() {
                    b["goto_else"] = khac_ok;
                }
                o.insert("branch".into(), b);
            }
        }
    }
    Ok(out)
}
fn sla_hours(v: &Value, name: &str) -> R<f64> {
    as_str(v)
        .replace(',', ".")
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|h| h.is_finite() && (0.0..=2000.0).contains(h))
        .map(|h| (h * 100.0).round() / 100.0)
        .ok_or_else(|| bad(format!("Bước “{name}”: SLA phải là số giờ từ 0 đến 2000")))
}
pub(crate) fn norm_sla_overrides(t: &Value, input: &Value) -> R<Value> {
    let input = parse_json(input);
    let mut out = Map::new();
    for (i, s) in jarr(t, "steps").iter().enumerate() {
        let k = step_key(s, i);
        let v = &input[&k];
        if v.is_null() || as_str(v).trim().is_empty() {
            continue;
        }
        out.insert(k, json!(sla_hours(v, &vs(s, "name"))?));
    }
    Ok(Value::Object(out))
}
pub(crate) async fn norm_cond_followers(db: &SqlitePool, list: &Value, flds: &[Value]) -> R<Vec<Value>> {
    if list.is_null() {
        return Ok(vec![]);
    }
    let list = parse_json(list);
    let Some(list) = list.as_array() else { return Err(bad("Người theo dõi theo điều kiện không hợp lệ")) };
    if list.len() > 20 {
        return Err(bad("Tối đa 20 quy tắc người theo dõi theo điều kiện"));
    }
    let mut out = Vec::new();
    for (i, x) in list.iter().enumerate() {
        let mut l = filter_users(db, &uniq_ints(&x["user_ids"])).await;
        l.truncate(50);
        if l.is_empty() {
            return Err(bad(format!("Quy tắc người theo dõi thứ {}: cần chọn người theo dõi", i + 1)));
        }
        let cond = fields::norm_cond_tree(db, &x["cond"], flds, &format!("Quy tắc người theo dõi thứ {}", i + 1)).await?;
        let at = vs(x, "at");
        let mut rule = json!({ "cond": cond, "user_ids": l });
        if at == "approved" || at.strip_prefix("step:").is_some_and(|k| !k.is_empty() && k.len() <= 40) {
            rule["at"] = json!(at);
        }
        out.push(rule);
    }
    Ok(out)
}
pub(crate) async fn norm_choices(db: &SqlitePool, t: &Value, input: &Value, requester: i64, lenient: bool) -> R<Value> {
    let input = parse_json(input);
    let mut out = Map::new();
    for (i, s) in jarr(t, "steps").iter().enumerate() {
        if vs(s, "approver_type") != "flexible" {
            continue;
        }
        let key = step_key(s, i);
        let name = vs(s, "name");
        let list = uniq_ints(&input[&key]);
        if list.is_empty() {
            continue;
        }
        let allowed = (!truthy(&s["candidates_all"])).then(|| uniq_ints(&s["candidates"]));
        let mut ok = Vec::new();
        for id in list {
            let e = if id == requester {
                Some(format!("Bước “{name}”: không thể chọn chính người đề xuất"))
            } else if allowed.as_ref().is_some_and(|a| !a.contains(&id)) {
                Some(format!("Bước “{name}”: {} không thuộc danh sách được chọn", name_of(db, id).await))
            } else if !active_user(db, id).await {
                Some(format!("Bước “{name}”: {} không còn hoạt động", name_of(db, id).await))
            } else {
                None
            };
            match e {
                Some(_) if lenient => {}
                Some(e) => return Err(bad(e)),
                None => ok.push(id),
            }
        }
        let max = s["max"].as_u64().unwrap_or(1).max(1) as usize;
        if ok.len() > max {
            if !lenient {
                return Err(bad(format!("Bước “{name}”: chỉ được chọn tối đa {max} người")));
            }
            ok.truncate(max);
        }
        if !ok.is_empty() {
            out.insert(key, json!(ok));
        }
    }
    Ok(Value::Object(out))
}

// ── đề xuất ──────────────────────────────────────────────────────────────────
pub(crate) async fn get_req(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM req_requests WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
pub(crate) async fn follower_ids(db: &SqlitePool, rid: i64) -> Vec<i64> {
    ids(db, "SELECT user_id FROM req_followers WHERE request_id = ?", &[P::I(rid)]).await
}
pub(crate) async fn is_follower(db: &SqlitePool, rid: i64, uid: i64) -> bool {
    one(db, "SELECT 1 AS x FROM req_followers WHERE request_id = ? AND user_id = ?", &[P::I(rid), P::I(uid)]).await.is_some()
}
pub(crate) async fn is_approver_any(db: &SqlitePool, rid: i64, uid: i64) -> bool {
    one(db, "SELECT 1 AS x FROM req_approvers WHERE request_id = ? AND user_id = ?", &[P::I(rid), P::I(uid)]).await.is_some()
}
pub(crate) async fn is_starred(db: &SqlitePool, rid: i64, uid: i64) -> bool {
    one(db, "SELECT 1 AS x FROM req_stars WHERE request_id = ? AND user_id = ?", &[P::I(rid), P::I(uid)]).await.is_some()
}
pub(crate) async fn current_step(db: &SqlitePool, r: &Value) -> Option<Value> {
    let sid = r["current_step_id"].as_i64()?;
    one(db, "SELECT * FROM req_steps WHERE id = ?", &[P::I(sid)]).await
}
pub(crate) async fn pending_approvers(db: &SqlitePool, step_id: i64) -> Vec<i64> {
    ids(db, "SELECT user_id FROM req_approvers WHERE step_id = ? AND status = 'pending'", &[P::I(step_id)]).await
}

/// Lượt duyệt `uid` được xử lý ở bước hiện tại: của mình, hoặc theo ủy quyền. (dòng, thay mặt ai)
pub(crate) async fn actor_row(db: &SqlitePool, r: &Value, uid: i64) -> Option<(Value, Option<i64>)> {
    if vs(r, "status") != "pending" {
        return None;
    }
    let sid = r["current_step_id"].as_i64()?;
    const SQL: &str = "SELECT a.* FROM req_approvers a JOIN req_steps s ON s.id = a.step_id \
        WHERE a.step_id = ? AND a.status = 'pending' AND s.status = 'pending' AND a.user_id = ?";
    if let Some(row) = one(db, SQL, &[P::I(sid), P::I(uid)]).await {
        return Some((row, None));
    }
    if vi(r, "requester_id") == uid {
        return None;
    }
    for p in principals_for(db, uid, vi(r, "type_id")).await {
        if let Some(row) = one(db, SQL, &[P::I(sid), P::I(p)]).await {
            return Some((row, Some(p)));
        }
    }
    None
}

pub(crate) async fn can_view(db: &SqlitePool, user: &User, r: &Value) -> bool {
    let rid = vi(r, "id");
    if vi(r, "requester_id") == user.id || r["created_by"].as_i64() == Some(user.id) {
        return true;
    }
    if vs(r, "status") == "draft" {
        return user.is_admin;
    }
    can(user, PERM_VIEW_ALL)
        || is_follower(db, rid, user.id).await
        || is_approver_any(db, rid, user.id).await
        || r["department_id"].as_i64().is_some_and(|d| user.managed_dept_ids.contains(&d))
        || one(db, "SELECT 1 AS x FROM req_approvers WHERE request_id = ? AND acted_by = ?", &[P::I(rid), P::I(user.id)]).await.is_some()
        || one(db, "SELECT 1 AS x FROM req_consults WHERE request_id = ? AND user_id = ?", &[P::I(rid), P::I(user.id)]).await.is_some()
        || actor_row(db, r, user.id).await.is_some()
}

/// Điều kiện SQL (bí danh `r`) các đề xuất người dùng được xem. Id là số nguyên nên nhúng trực tiếp.
pub(crate) async fn visible_where(db: &SqlitePool, user: &User) -> String {
    let uid = user.id;
    if can(user, PERM_VIEW_ALL) {
        return format!("(r.status <> 'draft' OR r.requester_id = {uid})");
    }
    let mut w = format!(
        "(r.requester_id = {uid} OR (r.status <> 'draft' AND (\
         EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = {uid}) \
         OR EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id AND (a.user_id = {uid} OR a.acted_by = {uid})) \
         OR EXISTS (SELECT 1 FROM req_consults c WHERE c.request_id = r.id AND c.user_id = {uid})"
    );
    if !user.managed_dept_ids.is_empty() {
        w.push_str(&format!(" OR r.department_id IN ({})", csv_ids(&user.managed_dept_ids)));
    }
    w.push_str(&format!(
        " OR (r.status = 'pending' AND r.requester_id <> {uid} AND EXISTS (SELECT 1 FROM req_approvers ad \
         WHERE ad.step_id = r.current_step_id AND ad.status = 'pending' AND {}))",
        behalf_sql(uid, "ad.user_id", "r.type_id")
    ));
    w.push_str(")))");
    w
}
pub(crate) fn csv_ids(v: &[i64]) -> String {
    if v.is_empty() {
        "-1".into()
    } else {
        v.iter().map(i64::to_string).collect::<Vec<_>>().join(",")
    }
}

pub(crate) async fn watchers(db: &SqlitePool, rid: i64) -> Vec<i64> {
    let Some(r) = get_req(db, rid).await else { return vec![] };
    let mut out = vec![vi(&r, "requester_id")];
    out.extend(follower_ids(db, rid).await);
    out.extend(
        ids(
            db,
            "SELECT DISTINCT a.user_id FROM req_approvers a JOIN req_steps s ON s.id = a.step_id \
             WHERE a.request_id = ? AND s.round = ? AND s.status <> 'waiting' AND a.status NOT IN ('skipped','queued')",
            &[P::I(rid), P::I(vi(&r, "round"))],
        )
        .await,
    );
    out
}

pub(crate) async fn hist(db: &SqlitePool, rid: i64, uid: Option<i64>, action: &str, text: &str, on_behalf: Option<i64>) {
    let _ = run(
        db,
        "INSERT INTO req_history (request_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)",
        &[P::I(rid), pint(uid), ps(action), ps(cut(text, 4000)), ps(now_ts()), pint(on_behalf)],
    )
    .await;
}
pub(crate) async fn set_followers(db: &SqlitePool, rid: i64, list: &[i64], requester: i64) -> R<()> {
    exec(db, &format!("DELETE FROM req_followers WHERE request_id = ? AND user_id NOT IN ({})", csv_ids(list)), &[P::I(rid)]).await?;
    let mut seen = HashSet::new();
    for id in list.iter().copied() {
        if id != requester && seen.insert(id) && user_exists(db, id).await {
            exec(db, "INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)", &[P::I(rid), P::I(id)]).await?;
        }
    }
    Ok(())
}
fn label(r: &Value) -> String {
    let mut s = String::new();
    for (k, pre, post) in [("code", "", " "), ("counter_label", "(số ", ") ")] {
        if !vs(r, k).is_empty() {
            s.push_str(&format!("{pre}{}{post}", vs(r, k)));
        }
    }
    s + &vs(r, "title")
}
pub(crate) async fn notify_req(db: &SqlitePool, r: &Value, to: &[i64], title: &str, body: Option<&str>, actor: Option<i64>, kind: &str) {
    let id = vi(r, "id");
    notify(
        db,
        to,
        Note { kind, title: format!("{title}: {}", label(r)), body: body.map(String::from), link: format!("/requests/{id}"), entity_id: Some(id), actor },
    )
    .await;
}
pub(crate) async fn notify_approvers(db: &SqlitePool, r: &Value, list: &[i64], title: &str, body: Option<&str>, actor: Option<i64>) {
    notify_req(db, r, list, title, body, actor, "request.approve").await;
    for a in list {
        let mut ds = delegates_for(db, *a, vi(r, "type_id")).await;
        ds.retain(|d| *d != vi(r, "requester_id") && !list.contains(d));
        if !ds.is_empty() {
            let t = format!("{title} (thay mặt {}, theo ủy quyền)", name_of(db, *a).await);
            notify_req(db, r, &ds, &t, body, actor, "request.approve").await;
        }
    }
}
async fn notify_principal(db: &SqlitePool, r: &Value, on_behalf: Option<i64>, user: &User, me: &str, what: &str, note: Option<&str>) {
    if let Some(p) = on_behalf {
        notify_req(db, r, &[p], &format!("{me} (được bạn ủy quyền) đã {what}"), note, Some(user.id), "request").await;
    }
}
async fn actor_name(db: &SqlitePool, uid: i64, on_behalf: Option<i64>) -> String {
    let me = name_of(db, uid).await;
    match on_behalf {
        Some(p) => format!("{me} (thay mặt {})", name_of(db, p).await),
        None => me,
    }
}

// ── sự kiện liên module ──────────────────────────────────────────────────────
/// Sự kiện chờ phát sau khi thao tác xong.
pub(crate) type Outbox = Vec<(&'static str, Value)>;
pub(crate) fn queue_event(out: &mut Outbox, name: &'static str, r: &Value, actor: i64, extra: Value) {
    let mut p = json!({
        "id": r["id"], "type": "request", "title": r["title"], "code": r["code"], "counter_label": r["counter_label"],
        "type_id": r["type_id"], "type_name": r["type_name"], "status": r["status"], "requester_id": r["requester_id"],
        "department_id": r["department_id"], "actor_id": actor,
    });
    if let (Some(o), Some(e)) = (p.as_object_mut(), extra.as_object()) {
        o.extend(e.clone());
    }
    out.push((name, p));
}

// ── kế hoạch duyệt ───────────────────────────────────────────────────────────
async fn resolve_step(db: &SqlitePool, s: &Value, i: usize, requester: i64, choices: &Value) -> Vec<i64> {
    let list: Vec<i64> = match vs(s, "approver_type").as_str() {
        "direct_manager" => direct_manager_of(db, requester).await.into_iter().collect(),
        "dept_head" => dept_head_of(db, requester).await.into_iter().collect(),
        "dept_leader" => dept_leader_of(db, requester).await.into_iter().collect(),
        "director" => director_id(db).await.into_iter().collect(),
        "user" => to_int(&s["user_id"]).into_iter().collect(),
        "users" => uniq_ints(&s["user_ids"]),
        "role" => users_with_role(db, &vs(s, "role")).await,
        "flexible" => uniq_ints(&choices[&step_key(s, i)]),
        _ => vec![],
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for id in list {
        if seen.insert(id) && active_user(db, id).await {
            out.push(id);
        }
    }
    out
}

fn cond_uses_approver_fields(s: &Value, flds: &[Value]) -> bool {
    let mut ap: HashSet<String> = flds.iter().filter(|f| truthy(&f["approver_step"])).map(|f| vs(f, "key")).collect();
    if ap.is_empty() {
        return false;
    }
    let uses = |src: &str, ap: &HashSet<String>| {
        let mut refs = Vec::new();
        if let Ok(t) = fields::parse_formula(src) {
            fields::formula_refs(&t, &mut refs);
        }
        refs.iter().any(|(k, _)| ap.contains(k))
    };
    for _ in 0..5 {
        for f in flds.iter().filter(|f| vs(f, "type") == "formula") {
            if !ap.contains(&vs(f, "key")) && uses(&vs(f, "formula"), &ap) {
                ap.insert(vs(f, "key"));
            }
        }
    }
    ap.contains(&vs(&s["condition"], "field"))
        || s["cond"]["groups"].as_array().into_iter().flatten().any(|g| {
            g["items"].as_array().into_iter().flatten().any(|it| {
                (vs(it, "kind") == "field" && ap.contains(&vs(it, "field"))) || (vs(it, "kind") == "expr" && uses(&vs(it, "expr"), &ap))
            })
        })
}
async fn step_matches(db: &SqlitePool, s: &Value, flds: &[Value], data: &Map<String, Value>, req_dept: Option<i64>) -> bool {
    let dc = &s["dept_condition"];
    if dc.is_object() {
        let set = with_desc(db, &uniq_ints(&dc["ids"])).await;
        let inside = req_dept.is_some_and(|d| set.contains(&d));
        if (vs(dc, "op") == "not_in") == inside {
            return false;
        }
    }
    if s["condition"].is_object() && !fields::eval_condition(&s["condition"], flds, data) {
        return false;
    }
    !s["cond"].is_object() || fields::eval_cond_tree(db, &s["cond"], flds, data, req_dept).await
}
async fn step_cond_text(db: &SqlitePool, s: &Value, flds: &[Value]) -> String {
    let mut parts = Vec::new();
    let dc = &s["dept_condition"];
    let ds = uniq_ints(&dc["ids"]);
    if !ds.is_empty() {
        let mut n = Vec::new();
        for d in ds {
            n.push(dept_name(db, d).await);
        }
        parts.push(format!(
            "Người đề xuất {} {} (kể cả phòng/tổ trực thuộc)",
            if vs(dc, "op") == "not_in" { "không thuộc" } else { "thuộc" },
            n.join(", ")
        ));
    }
    if s["condition"].is_object() {
        parts.push(fields::cond_text(&s["condition"], flds));
    }
    if s["cond"].is_object() {
        parts.push(fields::cond_tree_text(db, &s["cond"], flds).await);
    }
    parts.retain(|p| !p.is_empty());
    parts.join("; ")
}

/// Kế hoạch duyệt: mỗi phần tử là một JSON cùng hình dạng `buildPlan` của Node.
pub(crate) async fn build_plan(
    db: &SqlitePool,
    t: &Value,
    data: &Map<String, Value>,
    requester: i64,
    choices: &Value,
    strict: bool,
    sla_ov: &Value,
) -> R<Vec<Value>> {
    let flds = jarr(t, "fields");
    let mut plan = Vec::new();
    let mut prev = String::new();
    let req_dept = user_dept(db, requester).await;
    for (i, s) in jarr(t, "steps").iter().enumerate() {
        let key = step_key(s, i);
        let ty = vs(s, "approver_type");
        let name = vs(s, "name");
        let ov = if truthy(&t["sla_editable"]) { sla_ov.get(&key) } else { None };
        let sla = match ov {
            Some(v) => if truthy(v) { v.clone() } else { Value::Null },
            None => if truthy(&s["sla_hours"]) { s["sla_hours"].clone() } else { Value::Null },
        };
        let mut text = step_cond_text(db, s, &flds).await;
        let conditional = s["condition"].is_object() || s["cond"].is_object() || s["dept_condition"].is_object();
        let mut item = json!({
            "step_no": i + 1, "key": key, "name": name, "approver_type": ty, "mode": step_mode(s), "sla_hours": sla,
            "sla_default": if truthy(&s["sla_hours"]) { s["sla_hours"].clone() } else { Value::Null },
            "approvers": [], "status": "waiting", "skip_reason": null, "note": null,
            "flexible": if ty == "flexible" { json!({ "required": truthy(&s["required"]), "max": s["max"].as_u64().unwrap_or(1), "candidates_all": truthy(&s["candidates_all"]) }) } else { Value::Null },
            "missing": false, "cond_skipped": false,
            "cond_json": if conditional { json!(json!({ "condition": s["condition"], "cond": s["cond"], "dept_condition": s["dept_condition"] }).to_string()) } else { Value::Null },
        });
        // Dòng 624/636: định nghĩa rẽ nhánh của bước này (đích đã kiểm lúc lưu mẫu).
        if s["branch"].is_object() {
            item["branch_json"] = json!(s["branch"].to_string());
        }
        if truthy(&s["require_sign"]) {
            item["require_sign"] = json!(true);
        }
        let deferred = cond_uses_approver_fields(s, &flds);
        let fail = !deferred && !step_matches(db, s, &flds, data, req_dept).await;
        if deferred {
            text = format!("{text} (xét khi đến bước, theo thông tin người duyệt điền)");
        }
        item["condition_text"] = if text.is_empty() { Value::Null } else { json!(text) };
        macro_rules! skip {
            ($why:expr) => {{
                item["status"] = json!("skipped");
                item["skip_reason"] = json!($why);
                plan.push(item);
                continue;
            }};
        }
        if fail {
            item["cond_skipped"] = json!(true);
            skip!(format!("Không áp dụng (điều kiện: {text})"));
        }
        let mut list = resolve_step(db, s, i, requester, choices).await;
        if ty == "flexible" {
            list.retain(|x| *x != requester);
            if list.is_empty() {
                if truthy(&s["required"]) {
                    if strict {
                        return Err(bad(format!("Bước “{name}”: cần chọn người duyệt")));
                    }
                    item["missing"] = json!(true);
                    item["note"] = json!("Chưa chọn người duyệt (bắt buộc)");
                    plan.push(item);
                    continue;
                }
                skip!("Người đề xuất không chọn người duyệt (bước tùy chọn)");
            }
        } else if list.is_empty() {
            if let Some(d) = director_id(db).await {
                if active_user(db, d).await {
                    list = vec![d];
                }
            }
            item["note"] = json!("Không xác định được người duyệt theo cấu hình – chuyển Giám đốc");
        }
        let had_self = list.contains(&requester);
        list.retain(|x| *x != requester);
        if list.is_empty() {
            skip!(if had_self { "Người duyệt trùng người đề xuất" } else { "Không xác định được người duyệt" });
        }
        let mut sorted = list.clone();
        sorted.sort_unstable();
        let appr_key = csv_ids(&sorted);
        item["approvers"] = json!(list);
        if appr_key == prev {
            skip!("Trùng người duyệt bước trước");
        }
        prev = appr_key;
        plan.push(item);
    }
    Ok(plan)
}

/// Tuần tự: chuyển lượt cho người kế tiếp đang chờ.
async fn promote_queued(db: &SqlitePool, r: &Value, step: &Value, actor: i64, silent: bool) -> R<Option<i64>> {
    let sid = vi(step, "id");
    loop {
        let Some(q) = one(db, "SELECT * FROM req_approvers WHERE step_id = ? AND status = 'queued' ORDER BY grp, id LIMIT 1", &[P::I(sid)]).await else {
            return Ok(None);
        };
        let uid = vi(&q, "user_id");
        if !active_user(db, uid).await {
            exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(vi(&q, "id"))]).await?;
            continue;
        }
        exec(db, "UPDATE req_approvers SET status = 'pending' WHERE id = ?", &[P::I(vi(&q, "id"))]).await?;
        if !silent {
            let name = vs(step, "name");
            hist(db, vi(r, "id"), None, "turn", &format!("bước “{name}”: đến lượt {} duyệt", name_of(db, uid).await), None).await;
            let body = format!("Bước {}: {name} — người đề xuất: {}", vi(step, "step_no"), name_of(db, vi(r, "requester_id")).await);
            notify_approvers(db, r, &[uid], "Đến lượt bạn duyệt đề xuất", Some(&body), Some(actor)).await;
        }
        return Ok(Some(uid));
    }
}

/// Thêm người nhận bản sao của mốc `at` và báo cho họ.
async fn add_milestone_followers(db: &SqlitePool, rid: i64, actor: i64, at: &str) -> R<()> {
    let Some(cur) = get_req(db, rid).await else { return Ok(()) };
    let Some(t) = get_type(db, vi(&cur, "type_id")).await else { return Ok(()) };
    let requester = vi(&cur, "requester_id");
    let mut added = Vec::new();
    for id in cond_followers_for(db, &t, &jobj(&cur, "data"), requester, at).await {
        if id != requester && !is_follower(db, rid, id).await {
            exec(db, "INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)", &[P::I(rid), P::I(id)]).await?;
            added.push(id);
        }
    }
    if !added.is_empty() {
        hist(db, rid, None, "followers", &format!("gửi bản sao cho {}", names(db, &added).await), None).await;
        let title = if at == "approved" { "Bản sao đề xuất đã được phê duyệt" } else { "Bạn nhận bản sao đề xuất" };
        notify_req(db, &cur, &added, title, None, Some(actor), "request").await;
    }
    Ok(())
}

/// Kích hoạt bước chờ kế tiếp; hết bước → duyệt (trả None).
/// Dòng 624/636 — RẼ NHÁNH dạng cây. Sau khi một bước được duyệt, nếu bước đó có định nghĩa nhánh
/// thì xét từng nhánh theo thứ tự với dữ liệu HIỆN TẠI của đề xuất; nhánh đầu tiên thỏa quyết bước
/// đích. Mọi bước đang chờ nằm GIỮA bước vừa duyệt và bước đích bị đánh dấu "không đi nhánh này".
///
/// Đích luôn là bước đứng sau (đã chặn lúc lưu mẫu) nên luồng không bao giờ chạy vòng.
async fn buoc_re_nhanh(db: &SqlitePool, r: &Value, after: i64) -> Option<i64> {
    let rid = vi(r, "id");
    let cur = one(
        db,
        "SELECT * FROM req_steps WHERE request_id = ? AND round = ? AND step_no = ?",
        &[P::I(rid), P::I(vi(r, "round")), P::I(after)],
    )
    .await?;
    let b = vs(&cur, "branch_json");
    if b.is_empty() {
        return None;
    }
    let b: Value = serde_json::from_str(&b).ok()?;
    let moi = get_req(db, rid).await.unwrap_or_else(|| r.clone());
    let dept = match moi["department_id"].as_i64() {
        Some(d) => Some(d),
        None => user_dept(db, vi(&moi, "requester_id")).await,
    };
    let flds = jarr(&moi, "fields");
    let data = jobj(&moi, "data");
    let mut dich = String::new();
    for nh in b["branches"].as_array().unwrap_or(&vec![]) {
        let c = json!({ "cond": nh["cond"] });
        if step_matches(db, &c, &flds, &data, dept).await {
            dich = vs(nh, "goto");
            break;
        }
    }
    if dich.is_empty() {
        dich = vs(&b, "goto_else");
    }
    if dich.is_empty() {
        return None;
    }
    let d = one(
        db,
        "SELECT step_no FROM req_steps WHERE request_id = ? AND round = ? AND step_key = ?",
        &[P::I(rid), P::I(vi(r, "round")), ps(dich)],
    )
    .await?;
    let n = vi(&d, "step_no");
    (n > after).then_some(n)
}

pub(crate) async fn activate_next(db: &SqlitePool, r: &Value, actor: i64, mut after: i64) -> R<Option<Value>> {
    let rid = vi(r, "id");
    let requester = vi(r, "requester_id");
    // Dòng 624/636: bước vừa duyệt có rẽ nhánh thì bỏ qua các bước không nằm trên nhánh đã chọn.
    if after > 0 {
        if let Some(dich) = buoc_re_nhanh(db, r, after).await {
            let t = now_ts();
            for b in all(
                db,
                "SELECT id, step_no, name FROM req_steps WHERE request_id = ? AND round = ? AND status = 'waiting' AND step_no > ? AND step_no < ? ORDER BY step_no",
                &[P::I(rid), P::I(vi(r, "round")), P::I(after), P::I(dich)],
            )
            .await
            {
                let sid = vi(&b, "id");
                exec(db, "UPDATE req_steps SET status = 'skipped', skip_reason = ? WHERE id = ?", &[ps("Không đi nhánh này"), P::I(sid)]).await?;
                exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND status IN ('pending','queued')", &[ps(t.clone()), P::I(sid)]).await?;
                hist(db, rid, None, "skip", &format!("bỏ qua bước “{}” — luồng đi nhánh khác", vs(&b, "name")), None).await;
            }
            after = dich - 1;
        }
    }
    loop {
        let t = now_ts();
        let next = one(
            db,
            "SELECT * FROM req_steps WHERE request_id = ? AND round = ? AND status = 'waiting' AND step_no > ? ORDER BY step_no LIMIT 1",
            &[P::I(rid), P::I(vi(r, "round")), P::I(after)],
        )
        .await;
        let Some(next) = next else {
            exec(db, "UPDATE req_requests SET status = 'approved', current_step_id = NULL, decided_at = ?, updated_at = ? WHERE id = ?", &[ps(t.clone()), ps(t), P::I(rid)]).await?;
            add_milestone_followers(db, rid, actor, "approved").await?;
            return Ok(None);
        };
        let sid = vi(&next, "id");
        let name = vs(&next, "name");
        let step_no = vi(&next, "step_no");
        // Đánh giá lại điều kiện theo dữ liệu người duyệt đã điền ở bước trước.
        if !vs(&next, "cond_json").is_empty() && after > 0 {
            let c = parse_json(&next["cond_json"]);
            let cur = get_req(db, rid).await.unwrap_or_else(|| r.clone());
            let dept = match cur["department_id"].as_i64() {
                Some(d) => Some(d),
                None => user_dept(db, vi(&cur, "requester_id")).await,
            };
            if c.is_object() && !step_matches(db, &c, &jarr(&cur, "fields"), &jobj(&cur, "data"), dept).await {
                exec(db, "UPDATE req_steps SET status = 'skipped', skip_reason = ? WHERE id = ?", &[ps("Không áp dụng (điều kiện không còn thỏa theo thông tin người duyệt đã điền)"), P::I(sid)]).await?;
                exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND status IN ('pending','queued')", &[ps(t), P::I(sid)]).await?;
                hist(db, rid, None, "skip", &format!("bỏ qua bước “{name}” do điều kiện không còn thỏa"), None).await;
                after = step_no;
                continue;
            }
        }
        for a in all(db, "SELECT id, user_id FROM req_approvers WHERE step_id = ? AND status IN ('pending','queued')", &[P::I(sid)]).await {
            if !active_user(db, vi(&a, "user_id")).await {
                exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE id = ?", &[ps(t.clone()), P::I(vi(&a, "id"))]).await?;
            }
        }
        if pending_approvers(db, sid).await.is_empty() {
            promote_queued(db, r, &next, actor, true).await?;
        }
        if pending_approvers(db, sid).await.is_empty() {
            match director_id(db).await {
                Some(d) if d != requester && active_user(db, d).await => {
                    exec(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, created_at) VALUES (?, ?, ?, 1, 'auto', 'pending', ?)", &[P::I(sid), P::I(rid), P::I(d), ps(t.clone())]).await?;
                    hist(db, rid, None, "fallback", &format!("bước “{name}”: người duyệt không còn hoạt động – chuyển Giám đốc duyệt"), None).await;
                }
                _ => {
                    exec(db, "UPDATE req_steps SET status = 'skipped', skip_reason = 'Người duyệt không còn hoạt động' WHERE id = ?", &[P::I(sid)]).await?;
                    after = step_no;
                    continue;
                }
            }
        }
        let due = match next["sla_hours"].as_f64().filter(|h| *h > 0.0) {
            Some(h) => add_working_hours(db, &t, h).await,
            None => None,
        };
        exec(db, "UPDATE req_steps SET status = 'pending', activated_at = ?, due_at = ? WHERE id = ?", &[ps(t.clone()), popt(due.as_deref()), P::I(sid)]).await?;
        exec(db, "UPDATE req_requests SET status = 'pending', current_step_id = ?, updated_at = ? WHERE id = ?", &[P::I(sid), ps(t), P::I(rid)]).await?;
        let list = pending_approvers(db, sid).await;
        let mut body = format!("Bước {step_no}: {name} — người đề xuất: {}", name_of(db, requester).await);
        if vi(&next, "require_sign") == 1 {
            let locked = super::extra::lock_for_signing(db, rid, actor).await?;
            if locked > 0 {
                hist(db, rid, None, "lock_file", &format!("bước “{name}” yêu cầu ký điện tử: khóa {locked} tệp đính kèm"), None).await;
            }
            body.push_str(" — bước này yêu cầu ký điện tử");
            // Dòng 537 — dựng sẵn hồ sơ ký cho chính những người đang chờ duyệt ở bước này, thay vì
            // bắt họ tự sang phân hệ Ký điện tử ráp lại. Chỉ dựng khi đoán được chắc chắn (đúng một
            // tệp PDF, chưa có hồ sơ nào còn hiệu lực); không dựng được thì lối trình ký tay vẫn còn.
            if let Some((ma, sl)) = crate::esign::tu_dung_cho_buoc(db, "request", rid, &format!("{} — {}", vs(r, "code"), vs(r, "title")), &list, requester).await {
                hist(db, rid, None, "esign", &format!("tự dựng hồ sơ ký {ma} cho {sl} người ở bước “{name}”"), None).await;
                body.push_str(&format!(" — hồ sơ ký {ma} đã được dựng sẵn"));
            }
        }
        if let Some(d) = &due {
            body.push_str(&format!(" — hạn xử lý {}", fields::date_text(d)));
        }
        notify_approvers(db, r, &list, "Đề xuất cần bạn duyệt", Some(&body), Some(actor)).await;
        add_milestone_followers(db, rid, actor, &format!("step:{}", vs(&next, "step_key"))).await?;
        return Ok(Some(next));
    }
}

async fn issue_code(db: &SqlitePool) -> (String, i64, i64) {
    let year: i64 = now_ts().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let seq = value_i(db, "SELECT COALESCE(MAX(code_seq), 0) FROM req_requests WHERE code_year = ?", &[P::I(year)]).await + 1;
    (format!("ĐX-{year}-{seq:04}"), year, seq)
}
async fn issue_counter(db: &SqlitePool, type_id: i64, at: &str) -> R<(i64, String)> {
    let row = one(db, "SELECT counter_value, counter_start, counter_pattern FROM req_types WHERE id = ?", &[P::I(type_id)]).await.unwrap_or(Value::Null);
    let n = (vi(&row, "counter_value") + 1).max(vi(&row, "counter_start").max(1));
    exec(db, "UPDATE req_types SET counter_value = ? WHERE id = ?", &[P::I(n), P::I(type_id)]).await?;
    let pat = Some(vs(&row, "counter_pattern")).filter(|p| !p.is_empty()).unwrap_or_else(|| "{counter}/{day}-{month}-{year}".into());
    let label = pat
        .replace("{counter}", &n.to_string())
        .replace("{day}", at.get(8..10).unwrap_or(""))
        .replace("{month}", at.get(5..7).unwrap_or(""))
        .replace("{year}", at.get(0..4).unwrap_or(""));
    Ok((n, label))
}
/// Người nhận bản sao của các quy tắc gắn với mốc `at` ("" = khi gửi).
async fn cond_followers_for(db: &SqlitePool, t: &Value, data: &Map<String, Value>, requester: i64, at: &str) -> Vec<i64> {
    let rules = jarr(t, "cond_followers");
    let flds = jarr(t, "fields");
    let dept = user_dept(db, requester).await;
    let mut out = Vec::new();
    for r in rules.into_iter().filter(|r| vs(r, "at") == at) {
        if !r["cond"].is_object() || fields::eval_cond_tree(db, &r["cond"], &flds, data, dept).await {
            for id in uniq_ints(&r["user_ids"]) {
                if !out.contains(&id) && active_user(db, id).await {
                    out.push(id);
                }
            }
        }
    }
    out
}

/// Gửi đề xuất (lần đầu hoặc gửi lại) → tạo vòng duyệt mới. Kiểm toàn bộ TRƯỚC khi ghi.
pub(crate) async fn submit(db: &SqlitePool, user: &User, r: &Value, ob: &mut Outbox) -> R<Value> {
    let rid = vi(r, "id");
    let requester = vi(r, "requester_id");
    if requester != user.id && !user.is_admin {
        return Err(forbid("Chỉ người đề xuất được gửi đề xuất"));
    }
    let was = vs(r, "status");
    if was != "draft" && was != "returned" {
        return Err(bad("Đề xuất không ở trạng thái nháp / trả lại"));
    }
    let t = get_type(db, vi(r, "type_id")).await.ok_or_else(|| bad("Loại đề xuất đã bị xóa — không thể gửi"))?;
    if !truthy(&t["is_active"]) {
        return Err(bad("Loại đề xuất đã ngừng sử dụng — không thể gửi"));
    }
    if is_restricted(&t) {
        let who = if requester == user.id { Some(user.clone()) } else { platform_core::rbac::load_user(db, requester).await.ok().flatten() };
        let ok = match &who {
            Some(w) => can_use_type(db, w, &t).await,
            None => false,
        };
        if !ok {
            return Err(forbid(format!("Người đề xuất không thuộc phạm vi được sử dụng loại đề xuất “{}” ({})", vs(&t, "name"), scope_text(db, &t).await)));
        }
    }
    let flds = jarr(&t, "fields");
    let old = jobj(r, "data");
    let data = fields::validate_data(db, &flds, &Value::Object(old.clone()), DataOpts { base: Some(&old), check: Some((user.id, Some(rid))), ..Default::default() }).await?;
    let choices = norm_choices(db, &t, &r["approver_choices"], requester, false).await?;
    let sla_ov = if truthy(&t["sla_editable"]) { norm_sla_overrides(&t, &r["sla_overrides"])? } else { json!({}) };
    if truthy(&t["attach_required"]) && value_i(db, "SELECT COUNT(*) FROM files WHERE entity = 'request' AND entity_id = ? AND deleted_at IS NULL", &[P::I(rid)]).await == 0 {
        let l = Some(vs(&t, "attach_label")).filter(|s| !s.is_empty()).unwrap_or_else(|| "tài liệu".into());
        return Err(bad(format!("Cần đính kèm: {l}")));
    }
    let plan = build_plan(db, &t, &data, requester, &choices, true, &sla_ov).await?;
    let now = now_ts();
    let round = vi(r, "round") + 1;
    exec(
        db,
        "UPDATE req_requests SET fields = ?, type_name = ?, data = ?, approver_choices = ?, sla_overrides = ?, round = ?, \
         submitted_at = ?, updated_at = ?, decided_at = NULL, decided_note = NULL WHERE id = ?",
        &[ps(Value::Array(flds).to_string()), ps(vs(&t, "name")), ps(Value::Object(data.clone()).to_string()), ps(choices.to_string()), ps(sla_ov.to_string()), P::I(round), ps(now.clone()), ps(now.clone()), P::I(rid)],
    )
    .await?;
    if vs(r, "code").is_empty() {
        let (code, y, seq) = issue_code(db).await;
        exec(db, "UPDATE req_requests SET code = ?, code_year = ?, code_seq = ? WHERE id = ?", &[ps(code), P::I(y), P::I(seq), P::I(rid)]).await?;
    }
    let mut counter_label = String::new();
    if truthy(&t["counter_enabled"]) && vi(r, "counter_no") == 0 {
        let (n, l) = issue_counter(db, vi(&t, "id"), &now).await?;
        exec(db, "UPDATE req_requests SET counter_no = ?, counter_label = ? WHERE id = ?", &[P::I(n), ps(l.clone()), P::I(rid)]).await?;
        counter_label = l;
    }
    for p in &plan {
        let waiting = vs(p, "status") == "waiting";
        let reason = if vs(p, "skip_reason").is_empty() { vs(p, "note") } else { vs(p, "skip_reason") };
        let sid = insert(
            db,
            "INSERT INTO req_steps (request_id, round, step_no, name, approver_type, condition_text, status, skip_reason, step_key, mode, sla_hours, cond_json, require_sign, branch_json) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[
                P::I(rid), P::I(round), P::I(vi(p, "step_no")), ps(vs(p, "name")), ps(vs(p, "approver_type")), popt(p["condition_text"].as_str()),
                ps(vs(p, "status")), popt(Some(&reason)), ps(vs(p, "key")), ps(vs(p, "mode")),
                p["sla_hours"].as_f64().map_or(P::N, P::R), popt(p["cond_json"].as_str().filter(|_| waiting)),
                P::I(i64::from(truthy(&p["require_sign"]))), popt(p["branch_json"].as_str()),
            ],
        )
        .await?;
        if waiting {
            let mode = vs(p, "mode");
            for (i, uid) in uniq_ints(&p["approvers"]).iter().enumerate() {
                let grp = if mode == "any" { 1 } else { i as i64 + 1 };
                let status = if mode == "sequential" && i > 0 { "queued" } else { "pending" };
                exec(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, created_at) VALUES (?, ?, ?, ?, 'auto', ?, ?)", &[P::I(sid), P::I(rid), P::I(*uid), P::I(grp), ps(status), ps(now.clone())]).await?;
            }
        }
    }
    let mut cf = Vec::new();
    for id in cond_followers_for(db, &t, &data, requester, "").await {
        if id != requester && !is_follower(db, rid, id).await {
            exec(db, "INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)", &[P::I(rid), P::I(id)]).await?;
            cf.push(id);
        }
    }
    if !cf.is_empty() {
        hist(db, rid, None, "followers", &format!("thêm người theo dõi theo điều kiện: {}", names(db, &cf).await), None).await;
    }
    let fresh = get_req(db, rid).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    let (action, mut text) = if was == "returned" { ("resubmit", format!("gửi lại đề xuất (vòng duyệt {round})")) } else { ("submit", "gửi đề xuất".into()) };
    if !counter_label.is_empty() {
        text.push_str(&format!(" — số {counter_label}"));
    }
    hist(db, rid, Some(user.id), action, &text, None).await;
    let first = activate_next(db, &fresh, user.id, 0).await?;
    let after = get_req(db, rid).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    if first.is_none() {
        hist(db, rid, None, "auto_approve", "đề xuất được duyệt tự động (không có bước duyệt nào áp dụng)", None).await;
    }
    let verb = if was == "returned" { "gửi lại" } else { "gửi" };
    let title = format!("{} {verb} đề xuất", name_of(db, user.id).await);
    notify_req(db, &after, &follower_ids(db, rid).await, &title, None, Some(user.id), "request").await;
    queue_event(ob, if round == 1 { "request.created" } else { "request.updated" }, &after, user.id, json!({}));
    if first.is_none() {
        queue_event(ob, "request.approved", &after, user.id, json!({ "auto": true }));
    }
    Ok(after)
}

/// Tham số tạo đề xuất cho động cơ luật tự động.
pub(crate) struct AutoReq<'a> {
    pub type_id: i64,
    pub title: &'a str,
    /// Dữ liệu biểu mẫu đã thay biến (khóa = mã trường của loại đề xuất).
    pub data: &'a Value,
    pub followers: Vec<i64>,
    pub urgent: bool,
    /// Gửi luôn (tạo vòng duyệt) hay chỉ lưu nháp.
    pub send: bool,
    /// Tên luật, để ghi nhật ký.
    pub rule: &'a str,
}
/// Tạo đề xuất theo yêu cầu của động cơ luật tự động (`automation`), dưới danh nghĩa NGƯỜI LƯU LUẬT.
/// Đi ĐÚNG đường của tuyến người dùng (`http_req::create`): kiểm per-object `can_use_type` →
/// `fields::validate_data` theo trường của loại → lưu nháp → `submit` (nếu `send`).
/// Gửi lỗi (vd. không xác định được người duyệt) thì BỎ bản nháp vừa tạo, không để lại nháp mồ côi.
/// Trả (id, mã, trạng thái).
pub(crate) async fn create_for_automation(db: &SqlitePool, user: &User, o: AutoReq<'_>, ob: &mut Outbox) -> R<(i64, String, String)> {
    let t = get_type(db, o.type_id).await.filter(|t| truthy(&t["is_active"])).ok_or_else(|| bad("Loại đề xuất không tồn tại hoặc đã ngừng sử dụng"))?;
    if !can_use_type(db, user, &t).await {
        return Err(forbid(format!(
            "Người lưu luật không thuộc phạm vi được sử dụng loại đề xuất “{}” ({})",
            vs(&t, "name"),
            scope_text(db, &t).await
        )));
    }
    let _g = WRITE_LOCK.lock().await;
    let ob_len = ob.len();
    let flds = jarr(&t, "fields");
    let data = fields::validate_data(db, &flds, o.data, DataOpts { draft: !o.send, check: Some((user.id, None)), ..Default::default() }).await?;
    let choices = norm_choices(db, &t, &Value::Null, user.id, false).await?;
    let now = now_ts();
    let id = insert(
        db,
        "INSERT INTO req_requests (type_id, type_name, fields, title, data, approver_choices, sla_overrides, urgent, requester_id, \
         department_id, status, round, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, 'draft', 0, ?, ?, ?)",
        &[
            P::I(vi(&t, "id")), ps(vs(&t, "name")), ps(Value::Array(flds.clone()).to_string()), ps(o.title.to_string()),
            ps(Value::Object(data.clone()).to_string()), ps(choices.to_string()), P::I(i64::from(o.urgent)), P::I(user.id),
            pint(user_dept(db, user.id).await), P::I(user.id), ps(now.clone()), ps(now),
        ],
    )
    .await?;
    let mut followers = uniq_ints(&t["default_followers"]);
    followers.extend(o.followers.iter().copied());
    set_followers(db, id, &followers, user.id).await?;
    attach_field_files(db, user.id, &flds, id, &data).await?;
    hist(db, id, Some(user.id), "create", &format!("luật tự động “{}” lập đề xuất “{}”", o.rule, vs(&t, "name")), None).await;
    let mut r = get_req(db, id).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    if o.send {
        match submit(db, user, &r, ob).await {
            Ok(after) => r = after,
            Err(e) => {
                exec(db, "UPDATE files SET entity = NULL, entity_id = NULL WHERE entity = 'request' AND entity_id = ?", &[P::I(id)]).await?;
                exec(db, "UPDATE req_requests SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(id)]).await?;
                ob.truncate(ob_len);
                return Err(e);
            }
        }
    }
    audit(
        db,
        user,
        if o.send { "request.submit" } else { "request.create" },
        "request",
        Some(id),
        &format!("Luật tự động “{}” {} đề xuất: {} {}", o.rule, if o.send { "gửi" } else { "lưu nháp" }, vs(&r, "code"), o.title),
        None,
    )
    .await;
    Ok((id, vs(&r, "code"), vs(&r, "status")))
}

struct Actor {
    row: Value,
    step: Value,
    on_behalf: Option<i64>,
}
async fn require_actor(db: &SqlitePool, user: &User, r: &Value) -> R<Actor> {
    if vs(r, "status") != "pending" {
        return Err(bad("Đề xuất không ở trạng thái chờ duyệt"));
    }
    let not = || forbid("Bạn không phải người duyệt ở bước hiện tại (hoặc chưa đến lượt bạn)");
    let (row, on_behalf) = actor_row(db, r, user.id).await.ok_or_else(not)?;
    let step = current_step(db, r).await.ok_or_else(not)?;
    Ok(Actor { row, step, on_behalf })
}

pub(crate) fn approver_fields_of(r: &Value, step: &Value) -> Vec<Value> {
    let key = vs(step, "step_key");
    if key.is_empty() {
        return vec![];
    }
    jarr(r, "fields").into_iter().filter(|f| vs(f, "approver_step") == key && !fields::no_input(&vs(f, "type"))).collect()
}
pub(crate) async fn attach_files(db: &SqlitePool, uid: i64, list: &[i64], rid: i64) -> R<()> {
    if !list.is_empty() {
        let sql = format!("UPDATE files SET entity = 'request', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({})", csv_ids(list));
        exec(db, &sql, &[P::I(rid), P::I(uid)]).await?;
    }
    Ok(())
}
pub(crate) async fn attach_field_files(db: &SqlitePool, uid: i64, flds: &[Value], rid: i64, data: &Map<String, Value>) -> R<()> {
    let list: Vec<i64> = flds.iter().filter(|f| vs(f, "type") == "files").flat_map(|f| uniq_ints(data.get(&vs(f, "key")).unwrap_or(&Value::Null))).collect();
    attach_files(db, uid, &list, rid).await
}

pub(crate) async fn approve(db: &SqlitePool, user: &User, r: &Value, note: &str, input: &Value, ob: &mut Outbox) -> R<Value> {
    let Actor { row, step, on_behalf } = require_actor(db, user, r).await?;
    let rid = vi(r, "id");
    let sid = vi(&step, "id");
    let step_no = vi(&step, "step_no");
    let step_name = vs(&step, "name");
    let now = now_ts();
    if vi(&step, "require_sign") == 1 && !super::extra::signed_for_step(db, rid, user.id, &vs(&step, "activated_at")).await {
        return Err(bad(format!("Bước “{step_name}” yêu cầu ký điện tử: hãy trình ký và ký tệp của đề xuất trước khi duyệt")));
    }
    // Trường dành cho người duyệt ở bước này.
    let afs = approver_fields_of(r, &step);
    if !afs.is_empty() {
        let flds = jarr(r, "fields");
        let old = jobj(r, "data");
        let keys: HashSet<String> = afs.iter().map(|f| vs(f, "key")).collect();
        let data = fields::validate_data(db, &flds, input, DataOpts { base: Some(&old), only: Some(&keys), check: Some((user.id, Some(rid))), draft: false }).await?;
        let mut merged = old.clone();
        merged.extend(data);
        fields::compute_formulas(&flds, &mut merged);
        exec(db, "UPDATE req_requests SET data = ?, updated_at = ? WHERE id = ?", &[ps(Value::Object(merged.clone()).to_string()), ps(now.clone()), P::I(rid)]).await?;
        attach_field_files(db, user.id, &afs, rid, &merged).await?;
        let changed: Vec<String> = afs
            .iter()
            .filter(|f| {
                let k = vs(f, "key");
                merged.get(&k).unwrap_or(&Value::Null) != old.get(&k).unwrap_or(&Value::Null)
            })
            .map(|f| vs(f, "label"))
            .collect();
        if !changed.is_empty() {
            hist(db, rid, Some(user.id), "approver_data", &format!("điền thông tin bước “{step_name}”: {}", changed.join(", ")), on_behalf).await;
        }
    }
    let note_opt = Some(note).filter(|n| !n.is_empty());
    exec(db, "UPDATE req_approvers SET status = 'approved', note = ?, acted_at = ?, acted_by = ? WHERE id = ?", &[popt(note_opt), ps(now.clone()), P::I(user.id), P::I(vi(&row, "id"))]).await?;
    exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND grp = ? AND status = 'pending'", &[ps(now.clone()), P::I(sid), P::I(vi(&row, "grp"))]).await?;
    let suffix = note_opt.map(|n| format!(": {n}")).unwrap_or_default();
    hist(db, rid, Some(user.id), "approve", &format!("duyệt bước {step_no} “{step_name}”{suffix}"), on_behalf).await;
    let me = name_of(db, user.id).await;
    notify_principal(db, r, on_behalf, user, &me, &format!("duyệt thay bạn bước “{step_name}”"), note_opt).await;
    let fresh = get_req(db, rid).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    if !pending_approvers(db, sid).await.is_empty() {
        queue_event(ob, "request.updated", &fresh, user.id, json!({}));
        return Ok(json!({ "stepDone": false, "onBehalf": on_behalf }));
    }
    if let Some(n) = promote_queued(db, &fresh, &step, user.id, false).await? {
        queue_event(ob, "request.updated", &fresh, user.id, json!({}));
        return Ok(json!({ "stepDone": false, "nextApprover": n, "onBehalf": on_behalf }));
    }
    exec(db, "UPDATE req_steps SET status = 'approved', decided_at = ? WHERE id = ?", &[ps(now), P::I(sid)]).await?;
    let next = activate_next(db, &fresh, user.id, step_no).await?;
    let after = get_req(db, rid).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    let requester = vi(r, "requester_id");
    match &next {
        None => {
            hist(db, rid, None, "approved", "đề xuất đã được phê duyệt", None).await;
            let mut to = vec![requester];
            to.extend(follower_ids(db, rid).await);
            let title = format!("{} đã phê duyệt đề xuất", actor_name(db, user.id, on_behalf).await);
            notify_req(db, &after, &to, &title, note_opt, Some(user.id), "request.approved").await;
            queue_event(ob, "request.approved", &after, user.id, json!({}));
        }
        Some(n) => {
            let body = format!("Chuyển bước {}: {}", vi(n, "step_no"), vs(n, "name"));
            notify_req(db, &after, &[requester], &format!("Bước “{step_name}” đã được duyệt"), Some(&body), Some(user.id), "request").await;
            queue_event(ob, "request.updated", &after, user.id, json!({}));
        }
    }
    Ok(json!({ "stepDone": true, "final": next.is_none(), "onBehalf": on_behalf }))
}

async fn close_round(db: &SqlitePool, r: &Value, status: &str, step: &Value) -> R<()> {
    let t = now_ts();
    let sid = vi(step, "id");
    exec(db, "UPDATE req_steps SET status = ?, decided_at = ? WHERE id = ?", &[ps(status), ps(t.clone()), P::I(sid)]).await?;
    exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ? WHERE step_id = ? AND status IN ('pending','queued')", &[ps(t), P::I(sid)]).await?;
    exec(db, "UPDATE req_steps SET status = 'cancelled' WHERE request_id = ? AND round = ? AND status = 'waiting'", &[P::I(vi(r, "id")), P::I(vi(r, "round"))]).await?;
    Ok(())
}

/// Từ chối (`reject = true`) hoặc trả lại bổ sung.
pub(crate) async fn decline(db: &SqlitePool, user: &User, r: &Value, note: &str, reject: bool, ob: &mut Outbox) -> R<Option<i64>> {
    let Actor { row, step, on_behalf } = require_actor(db, user, r).await?;
    let rid = vi(r, "id");
    let step_no = vi(&step, "step_no");
    let step_name = vs(&step, "name");
    let st = if reject { "rejected" } else { "returned" };
    let now = now_ts();
    exec(db, "UPDATE req_approvers SET status = ?, note = ?, acted_at = ?, acted_by = ? WHERE id = ?", &[ps(st), ps(note), ps(now.clone()), P::I(user.id), P::I(vi(&row, "id"))]).await?;
    close_round(db, r, st, &step).await?;
    let decided = if reject { ps(now.clone()) } else { P::N };
    exec(db, "UPDATE req_requests SET status = ?, current_step_id = NULL, decided_at = ?, decided_note = ?, updated_at = ? WHERE id = ?", &[ps(st), decided, ps(note), ps(now), P::I(rid)]).await?;
    let text = if reject { "từ chối" } else { "trả lại yêu cầu bổ sung" };
    hist(db, rid, Some(user.id), if reject { "reject" } else { "return" }, &format!("{text} tại bước {step_no} “{step_name}”: {note}"), on_behalf).await;
    let mut to = vec![vi(r, "requester_id")];
    to.extend(follower_ids(db, rid).await);
    let who = actor_name(db, user.id, on_behalf).await;
    let title = if reject { format!("{who} từ chối đề xuất") } else { format!("{who} trả lại đề xuất để bổ sung") };
    notify_req(db, r, &to, &title, Some(note), Some(user.id), &format!("request.{st}")).await;
    let what = if reject { format!("từ chối thay bạn đề xuất ở bước “{step_name}”") } else { format!("trả lại thay bạn đề xuất ở bước “{step_name}”") };
    notify_principal(db, r, on_behalf, user, &name_of(db, user.id).await, &what, Some(note)).await;
    let after = get_req(db, rid).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    queue_event(ob, if reject { "request.rejected" } else { "request.returned" }, &after, user.id, json!({ "step_name": step_name }));
    Ok(on_behalf)
}

async fn already_in_step(db: &SqlitePool, sid: i64, uid: i64) -> bool {
    one(db, "SELECT 1 AS x FROM req_approvers WHERE step_id = ? AND user_id = ? AND status IN ('pending','queued','approved')", &[P::I(sid), P::I(uid)]).await.is_some()
}

pub(crate) async fn transfer_step(db: &SqlitePool, user: &User, r: &Value, to: i64, note: &str) -> R<Option<i64>> {
    if vs(r, "status") != "pending" {
        return Err(bad("Đề xuất không ở trạng thái chờ duyệt"));
    }
    let step = match current_step(db, r).await {
        Some(s) if vs(&s, "status") == "pending" => s,
        _ => return Err(bad("Đề xuất không có bước đang chờ duyệt")),
    };
    let a = actor_row(db, r, user.id).await;
    if a.is_none() && !can(user, PERM_TYPES) {
        return Err(forbid("Chỉ người duyệt đang đến lượt hoặc người quản lý loại đề xuất được giao bước cho người khác"));
    }
    if !active_user(db, to).await {
        return Err(bad("Người nhận không tồn tại hoặc đã ngừng hoạt động"));
    }
    let requester = vi(r, "requester_id");
    if to == requester {
        return Err(bad("Không thể giao bước cho người đề xuất duyệt"));
    }
    if to == user.id && a.is_some() {
        return Err(bad("Bạn đang là người duyệt của bước này"));
    }
    let rid = vi(r, "id");
    let sid = vi(&step, "id");
    let name = vs(&step, "name");
    let now = now_ts();
    let olds = ids(db, "SELECT user_id FROM req_approvers WHERE step_id = ? AND status IN ('pending','queued')", &[P::I(sid)]).await;
    let to_name = name_of(db, to).await;
    if olds.len() == 1 && olds[0] == to {
        return Err(bad(format!("{to_name} đã là người duyệt duy nhất của bước")));
    }
    let note_opt = Some(note).filter(|n| !n.is_empty());
    exec(db, "UPDATE req_approvers SET status = 'transferred', note = ?, acted_at = ?, acted_by = ? WHERE step_id = ? AND status IN ('pending','queued')", &[popt(note_opt), ps(now.clone()), P::I(user.id), P::I(sid)]).await?;
    exec(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, added_by, created_at) VALUES (?, ?, ?, 1, 'transferred', 'pending', ?, ?)", &[P::I(sid), P::I(rid), P::I(to), P::I(user.id), ps(now)]).await?;
    exec(db, "UPDATE req_steps SET mode = 'sequential' WHERE id = ?", &[P::I(sid)]).await?;
    let on_behalf = a.and_then(|(_, p)| p);
    let mut seen = HashSet::new();
    let uniq: Vec<i64> = olds.into_iter().filter(|x| seen.insert(*x)).collect();
    let mut text = format!("giao hẳn bước “{name}” cho {to_name} duyệt");
    if !uniq.is_empty() {
        text.push_str(&format!(" (thay {})", names(db, &uniq).await));
    }
    if let Some(n) = note_opt {
        text.push_str(&format!(": {n}"));
    }
    hist(db, rid, Some(user.id), "transfer_step", &text, on_behalf).await;
    let title = format!("{} giao bạn duyệt đề xuất", actor_name(db, user.id, on_behalf).await);
    let body = note_opt.map(String::from).unwrap_or_else(|| format!("Bước {}: {name}", vi(&step, "step_no")));
    notify_approvers(db, r, &[to], &title, Some(&body), Some(user.id)).await;
    let mut others: Vec<i64> = uniq.into_iter().filter(|x| *x != user.id && *x != to).collect();
    notify_req(db, r, &others, &format!("Bước “{name}” đã được giao cho {to_name} duyệt"), note_opt, Some(user.id), "request").await;
    others = vec![requester];
    notify_req(db, r, &others, &format!("Bước “{name}” được giao cho {to_name} duyệt"), note_opt, Some(user.id), "request").await;
    Ok(on_behalf)
}

pub(crate) async fn forward(db: &SqlitePool, user: &User, r: &Value, to: i64, note: &str) -> R<Option<i64>> {
    let Actor { row, step, on_behalf } = require_actor(db, user, r).await?;
    if to == user.id {
        return Err(bad("Không thể chuyển tiếp cho chính mình"));
    }
    if Some(to) == on_behalf {
        return Err(bad("Không thể chuyển tiếp cho chính người đã ủy quyền"));
    }
    let requester = vi(r, "requester_id");
    if to == requester {
        return Err(bad("Không thể chuyển cho người đề xuất duyệt"));
    }
    if !active_user(db, to).await {
        return Err(bad("Người nhận không tồn tại hoặc đã ngừng hoạt động"));
    }
    let sid = vi(&step, "id");
    let rid = vi(r, "id");
    let name = vs(&step, "name");
    let to_name = name_of(db, to).await;
    if already_in_step(db, sid, to).await {
        return Err(bad(format!("{to_name} đã là người duyệt của bước này")));
    }
    let now = now_ts();
    let note_opt = Some(note).filter(|n| !n.is_empty());
    exec(db, "UPDATE req_approvers SET status = 'forwarded', note = ?, acted_at = ?, acted_by = ? WHERE id = ?", &[popt(note_opt), ps(now.clone()), P::I(user.id), P::I(vi(&row, "id"))]).await?;
    exec(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, added_by, created_at) VALUES (?, ?, ?, ?, 'forwarded', 'pending', ?, ?)", &[P::I(sid), P::I(rid), P::I(to), P::I(vi(&row, "grp")), P::I(user.id), ps(now)]).await?;
    let suffix = note_opt.map(|n| format!(": {n}")).unwrap_or_default();
    hist(db, rid, Some(user.id), "forward", &format!("chuyển tiếp bước “{name}” cho {to_name}{suffix}"), on_behalf).await;
    let title = format!("{} chuyển đề xuất cho bạn duyệt", actor_name(db, user.id, on_behalf).await);
    let body = note_opt.map(String::from).unwrap_or_else(|| format!("Bước {}: {name}", vi(&step, "step_no")));
    notify_approvers(db, r, &[to], &title, Some(&body), Some(user.id)).await;
    notify_req(db, r, &[requester], &format!("Đề xuất được chuyển tiếp cho {to_name}"), note_opt, Some(user.id), "request").await;
    notify_principal(db, r, on_behalf, user, &name_of(db, user.id).await, &format!("chuyển tiếp thay bạn cho {to_name} duyệt bước “{name}”"), note_opt).await;
    Ok(on_behalf)
}

pub(crate) async fn add_approvers(db: &SqlitePool, user: &User, r: &Value, list: &[i64], note: &str) -> R<Vec<i64>> {
    let Actor { step, on_behalf, .. } = require_actor(db, user, r).await?;
    let sid = vi(&step, "id");
    let rid = vi(r, "id");
    let name = vs(&step, "name");
    let now = now_ts();
    let mut grp = value_i(db, "SELECT COALESCE(MAX(grp), 0) FROM req_approvers WHERE step_id = ?", &[P::I(sid)]).await;
    let mut added = Vec::new();
    for id in list.iter().copied() {
        if id == vi(r, "requester_id") || added.contains(&id) || !active_user(db, id).await || already_in_step(db, sid, id).await {
            continue;
        }
        grp += 1;
        exec(db, "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status, added_by, created_at) VALUES (?, ?, ?, ?, 'added', 'pending', ?, ?)", &[P::I(sid), P::I(rid), P::I(id), P::I(grp), P::I(user.id), ps(now.clone())]).await?;
        added.push(id);
    }
    if added.is_empty() {
        return Err(bad("Không có người duyệt hợp lệ để bổ sung (trùng người duyệt hoặc người đề xuất)"));
    }
    let note_opt = Some(note).filter(|n| !n.is_empty());
    let suffix = note_opt.map(|n| format!(" — {n}")).unwrap_or_default();
    hist(db, rid, Some(user.id), "add_approver", &format!("bổ sung người duyệt bước “{name}”: {}{suffix}", names(db, &added).await), on_behalf).await;
    let title = format!("{} mời bạn cùng duyệt đề xuất", actor_name(db, user.id, on_behalf).await);
    let body = note_opt.map(String::from).unwrap_or_else(|| format!("Bước {}: {name}", vi(&step, "step_no")));
    notify_approvers(db, r, &added, &title, Some(&body), Some(user.id)).await;
    Ok(added)
}

pub(crate) async fn invalidate(db: &SqlitePool, user: &User, r: &Value, reason: &str, ob: &mut Outbox) -> R<()> {
    if vs(r, "status") != "approved" {
        return Err(bad("Chỉ vô hiệu hóa được đề xuất đã duyệt"));
    }
    if !can(user, PERM_INVALIDATE) {
        return Err(forbid("Bạn không có quyền vô hiệu hóa đề xuất"));
    }
    let rid = vi(r, "id");
    let now = now_ts();
    exec(db, "UPDATE req_requests SET status = 'invalidated', invalidated_at = ?, invalidated_by = ?, invalidate_reason = ?, updated_at = ? WHERE id = ?", &[ps(now.clone()), P::I(user.id), ps(reason), ps(now), P::I(rid)]).await?;
    hist(db, rid, Some(user.id), "invalidate", &format!("vô hiệu hóa đề xuất đã duyệt: {reason}"), None).await;
    let mut to = vec![vi(r, "requester_id")];
    to.extend(follower_ids(db, rid).await);
    to.extend(ids(db, "SELECT DISTINCT user_id FROM req_approvers WHERE request_id = ? AND status = 'approved'", &[P::I(rid)]).await);
    let title = format!("{} đã vô hiệu hóa đề xuất", name_of(db, user.id).await);
    notify_req(db, r, &to, &title, Some(reason), Some(user.id), "request.invalidated").await;
    if let Some(a) = get_req(db, rid).await {
        queue_event(ob, "request.updated", &a, user.id, json!({}));
    }
    Ok(())
}

pub(crate) async fn cancel(db: &SqlitePool, user: &User, r: &Value, reason: &str, ob: &mut Outbox) -> R<()> {
    if vi(r, "requester_id") != user.id && !user.is_admin {
        return Err(forbid("Chỉ người đề xuất được hủy đề xuất"));
    }
    if !matches!(vs(r, "status").as_str(), "pending" | "returned") {
        return Err(bad("Chỉ hủy được đề xuất đang chờ duyệt hoặc bị trả lại"));
    }
    let rid = vi(r, "id");
    let now = now_ts();
    let step = current_step(db, r).await;
    let mut to = match &step {
        Some(s) => pending_approvers(db, vi(s, "id")).await,
        None => vec![],
    };
    if let Some(s) = step.filter(|s| vs(s, "status") == "pending") {
        close_round(db, r, "cancelled", &s).await?;
    }
    exec(db, "UPDATE req_steps SET status = 'cancelled' WHERE request_id = ? AND round = ? AND status = 'waiting'", &[P::I(rid), P::I(vi(r, "round"))]).await?;
    let reason_opt = Some(reason).filter(|n| !n.is_empty());
    exec(db, "UPDATE req_requests SET status = 'cancelled', current_step_id = NULL, decided_at = ?, decided_note = ?, updated_at = ? WHERE id = ?", &[ps(now.clone()), popt(reason_opt), ps(now), P::I(rid)]).await?;
    let suffix = reason_opt.map(|n| format!(": {n}")).unwrap_or_default();
    hist(db, rid, Some(user.id), "cancel", &format!("hủy đề xuất{suffix}"), None).await;
    to.extend(follower_ids(db, rid).await);
    to.push(vi(r, "requester_id"));
    let title = format!("{} đã hủy đề xuất", name_of(db, user.id).await);
    notify_req(db, r, &to, &title, reason_opt, Some(user.id), "request.cancelled").await;
    if let Some(a) = get_req(db, rid).await {
        queue_event(ob, "request.updated", &a, user.id, json!({}));
    }
    Ok(())
}

// ── thay người duyệt hàng loạt ───────────────────────────────────────────────
pub(crate) async fn replace_approver(db: &SqlitePool, user: &User, from: i64, to: i64, note: &str, ob: &mut Outbox) -> R<Value> {
    if from == to {
        return Err(bad("Người thay thế phải khác người được thay"));
    }
    if !active_user(db, to).await {
        return Err(bad("Người thay thế không tồn tại hoặc đã ngừng hoạt động"));
    }
    let rows = all(
        db,
        "SELECT a.* FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id \
         WHERE a.user_id = ? AND a.status IN ('pending','queued') AND r.status = 'pending' AND r.deleted_at IS NULL \
         AND s.status IN ('pending','waiting') AND s.round = r.round ORDER BY a.request_id, a.id",
        &[P::I(from)],
    )
    .await;
    let mut order = Vec::new();
    let mut by: HashMap<i64, Vec<Value>> = HashMap::new();
    for a in rows {
        let rid = vi(&a, "request_id");
        if !by.contains_key(&rid) {
            order.push(rid);
        }
        by.entry(rid).or_default().push(a);
    }
    let (from_name, to_name) = (name_of(db, from).await, name_of(db, to).await);
    let now = now_ts();
    let mut done = Vec::new();
    let mut skipped = Vec::new();
    for rid in order {
        let Some(r) = get_req(db, rid).await else { continue };
        if vi(&r, "requester_id") == to {
            skipped.push(json!({ "id": rid, "code": r["code"], "title": r["title"], "reason": format!("{to_name} là người đề xuất") }));
            continue;
        }
        let list = by.remove(&rid).unwrap_or_default();
        let mut touched = HashSet::new();
        for a in &list {
            let sid = vi(a, "step_id");
            if already_in_step(db, sid, to).await {
                exec(db, "UPDATE req_approvers SET status = 'skipped', acted_at = ?, note = ? WHERE id = ?", &[ps(now.clone()), ps(format!("Thay thế người duyệt: {to_name} đã là người duyệt của bước")), P::I(vi(a, "id"))]).await?;
            } else {
                exec(db, "UPDATE req_approvers SET user_id = ?, replaced_from = ?, added_by = ?, sla_reminded_at = NULL WHERE id = ?", &[P::I(to), P::I(from), P::I(user.id), P::I(vi(a, "id"))]).await?;
            }
            touched.insert(sid);
        }
        let suffix = if note.is_empty() { String::new() } else { format!(": {note}") };
        hist(db, rid, Some(user.id), "replace_approver", &format!("thay thế người duyệt {from_name} bằng {to_name}{suffix}"), None).await;
        if let Some(cur) = current_step(db, &r).await {
            let sid = vi(&cur, "id");
            if touched.contains(&sid) && vs(&cur, "status") == "pending" {
                let pend = pending_approvers(db, sid).await;
                if pend.contains(&to) {
                    let title = format!("{} chuyển đề xuất cho bạn duyệt (thay {from_name})", name_of(db, user.id).await);
                    let body = if note.is_empty() { format!("Bước {}: {}", vi(&cur, "step_no"), vs(&cur, "name")) } else { note.to_string() };
                    notify_approvers(db, &r, &[to], &title, Some(&body), Some(user.id)).await;
                } else if pend.is_empty() && promote_queued(db, &r, &cur, user.id, false).await?.is_none() {
                    exec(db, "UPDATE req_steps SET status = 'approved', decided_at = ? WHERE id = ?", &[ps(now.clone()), P::I(sid)]).await?;
                    if activate_next(db, &r, user.id, vi(&cur, "step_no")).await?.is_none() {
                        hist(db, rid, None, "approved", "đề xuất đã được phê duyệt", None).await;
                        if let Some(a) = get_req(db, rid).await {
                            let mut l = vec![vi(&r, "requester_id")];
                            l.extend(follower_ids(db, rid).await);
                            notify_req(db, &a, &l, "Đề xuất đã được phê duyệt", None, Some(user.id), "request.approved").await;
                            queue_event(ob, "request.approved", &a, user.id, json!({}));
                        }
                    }
                }
            }
        }
        if let Some(a) = get_req(db, rid).await {
            queue_event(ob, "request.updated", &a, user.id, json!({}));
        }
        done.push(json!({ "id": rid, "code": r["code"], "title": r["title"], "rows": list.len() }));
    }
    Ok(json!({ "requests": done, "skipped": skipped }))
}
pub(crate) async fn replace_in_types(db: &SqlitePool, from: i64, to: i64) -> R<Vec<String>> {
    let mut changed = Vec::new();
    for t in all(db, "SELECT id, name, steps FROM req_types WHERE deleted_at IS NULL", &[]).await {
        let mut steps = jarr(&t, "steps");
        let mut touched = false;
        for s in steps.iter_mut() {
            if to_int(&s["user_id"]) == Some(from) {
                s["user_id"] = json!(to);
                touched = true;
            }
            for k in ["user_ids", "candidates"] {
                if s[k].as_array().is_some_and(|a| a.iter().any(|x| to_int(x) == Some(from))) {
                    let mut seen = HashSet::new();
                    let l: Vec<i64> = s[k].as_array().into_iter().flatten().filter_map(to_int).map(|x| if x == from { to } else { x }).filter(|x| seen.insert(*x)).collect();
                    s[k] = json!(l);
                    touched = true;
                }
            }
        }
        if touched {
            exec(db, "UPDATE req_types SET steps = ?, updated_at = ? WHERE id = ?", &[ps(Value::Array(steps).to_string()), ps(now_ts()), P::I(vi(&t, "id"))]).await?;
            changed.push(vs(&t, "name"));
        }
    }
    Ok(changed)
}
pub(crate) async fn types_using(db: &SqlitePool, uid: i64) -> Vec<Value> {
    all(db, "SELECT id, name, steps FROM req_types WHERE deleted_at IS NULL", &[])
        .await
        .into_iter()
        .filter(|t| {
            jarr(t, "steps").iter().any(|s| {
                to_int(&s["user_id"]) == Some(uid) || uniq_ints(&s["user_ids"]).contains(&uid) || uniq_ints(&s["candidates"]).contains(&uid)
            })
        })
        .map(|t| json!({ "id": t["id"], "name": t["name"] }))
        .collect()
}

/// Đánh dấu bước quá hạn + nhắc người duyệt (mỗi người một lần). Lịch định kỳ vẫn chạy ở Node.
pub(crate) async fn check_sla(db: &SqlitePool) -> R<Value> {
    let t = now_ts();
    let rows = all(
        db,
        "SELECT s.id AS step_id, s.name AS step_name, s.step_no, s.due_at, s.overdue_at, s.sla_hours, r.* \
         FROM req_steps s JOIN req_requests r ON r.id = s.request_id AND r.current_step_id = s.id \
         WHERE s.status = 'pending' AND r.status = 'pending' AND r.deleted_at IS NULL AND s.due_at IS NOT NULL AND s.due_at < ?",
        &[ps(t.clone())],
    )
    .await;
    let (mut marked, mut reminded) = (0, 0);
    for x in &rows {
        let sid = vi(x, "step_id");
        let rid = vi(x, "id");
        let due = fields::date_text(&vs(x, "due_at"));
        let step = vs(x, "step_name");
        if vs(x, "overdue_at").is_empty() {
            exec(db, "UPDATE req_steps SET overdue_at = ? WHERE id = ?", &[ps(t.clone()), P::I(sid)]).await?;
            hist(db, rid, None, "overdue", &format!("bước {} “{step}” quá hạn xử lý (hạn {due})", vi(x, "step_no")), None).await;
            marked += 1;
        }
        let appr = ids(db, "SELECT user_id FROM req_approvers WHERE step_id = ? AND status = 'pending' AND sla_reminded_at IS NULL", &[P::I(sid)]).await;
        if appr.is_empty() {
            continue;
        }
        let body = format!("Bước “{step}” đã quá hạn xử lý (hạn {due}). Đề nghị xem xét, cho ý kiến.");
        notify_req(db, x, &appr, "Đề xuất quá hạn duyệt", Some(&body), None, "request.overdue").await;
        exec(db, "UPDATE req_approvers SET sla_reminded_at = ? WHERE step_id = ? AND status = 'pending' AND sla_reminded_at IS NULL", &[ps(t.clone()), P::I(sid)]).await?;
        reminded += appr.len();
        for a in appr {
            let mut ds = delegates_for(db, a, vi(x, "type_id")).await;
            ds.retain(|d| *d != vi(x, "requester_id"));
            let title = format!("Đề xuất quá hạn duyệt (thay mặt {})", name_of(db, a).await);
            notify_req(db, x, &ds, &title, Some(&body), None, "request.overdue").await;
        }
    }
    let (soon, escalated) = super::extra::due_soon_and_escalate(db, &t).await?;
    // Hai khóa mới chỉ có mặt khi có việc, để kết quả lúc không có gì giữ nguyên hình dạng cũ.
    let mut out = json!({ "overdue": rows.len(), "marked": marked, "reminded": reminded });
    if soon > 0 {
        out["due_soon"] = json!(soon);
    }
    if escalated > 0 {
        out["escalated"] = json!(escalated);
    }
    Ok(out)
}
