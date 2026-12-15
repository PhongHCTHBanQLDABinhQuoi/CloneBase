//! Lịch tiếp công dân (định kỳ, thường xuyên, đột xuất; tạo lịch lặp). Lịch là thông tin niêm yết — mọi người dùng xem; lập/sửa cần quyền tiếp nhận.

use super::*;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;

pub(super) fn body_of(b: Option<Json<Value>>) -> Value {
    b.map_or_else(|| json!({}), |j| j.0)
}
pub(super) fn id_of(t: &str) -> R<i64> {
    t.parse::<i64>().ok().filter(|n| *n > 0).ok_or_else(|| not_found("Không tìm thấy"))
}

fn schedule_rules() -> Vec<Rule> {
    vec![
        rule("kind", T::Enum, "Loại lịch").req().vals(&RECEPTION_KIND),
        rule("title", T::Str, "Nội dung").max(300),
        rule("date", T::Date, "Ngày tiếp").req(),
        rule("start_time", T::Str, "Giờ bắt đầu").req().hhmm(),
        rule("end_time", T::Str, "Giờ kết thúc").req().hhmm(),
        rule("location", T::Str, "Địa điểm").max(300),
        rule("host_id", T::Int, "Người chủ trì tiếp"),
        rule("member_ids", T::IntArr, "Người tiếp, thành phần"),
        rule("status", T::Enum, "Tình trạng").vals(&SCHEDULE_STATUS),
        rule("note", T::Str, "Ghi chú").max(2000),
    ]
}

async fn check_schedule(db: &SqlitePool, d: &mut Map<String, Value>, start: Option<String>, end: Option<String>) -> R<()> {
    if let (Some(a), Some(b)) = (start, end) {
        if b <= a {
            return Err(bad("Giờ kết thúc phải sau giờ bắt đầu"));
        }
    }
    if let Some(h) = d.get("host_id").and_then(|x| x.as_i64()).filter(|h| *h != 0) {
        if !is_active_user(db, h).await {
            return Err(bad("Người chủ trì không hợp lệ"));
        }
    }
    if let Some(ids) = d.get("member_ids").map(id_list) {
        let mut out: Vec<i64> = vec![];
        for id in ids {
            if !out.contains(&id) && is_active_user(db, id).await {
                out.push(id);
            }
        }
        d.insert("member_ids".into(), json!(out));
    }
    Ok(())
}

pub(super) async fn schedule_out(db: &SqlitePool, mut s_: Value) -> Value {
    let id = vi(&s_, "id");
    let members = jv(&s_, "member_ids", json!([]));
    s_["member_ids"] = members;
    s_["host_name"] = json!(user_name(db, io(&s_, "host_id")).await);
    s_["reception_count"] = json!(crate::tables_svc::count(db, "SELECT COUNT(*) FROM ct_receptions WHERE schedule_id = ? AND deleted_at IS NULL", &[P::I(id)]).await);
    s_
}

pub(super) async fn list(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let from = if is_ymd(g("from")) { g("from").to_string() } else { format!("{}-01", &today()[..7]) };
    let to = if is_ymd(g("to")) { g("to").to_string() } else { format!("{}-31", &from[..7]) };
    let mut w = vec!["deleted_at IS NULL".to_string(), "date >= ?".into(), "date <= ?".into()];
    let mut ps = vec![P::S(from.clone()), P::S(to.clone())];
    if has_key(&RECEPTION_KIND, g("kind")) {
        w.push("kind = ?".into());
        ps.push(p_s(g("kind")));
    }
    let mine = g("mine") == "1";
    if mine {
        w.push("(host_id = ? OR member_ids LIKE ?)".into());
        ps.extend([P::I(u.id), P::S(format!("%{}%", u.id))]);
    }
    let rows = all(&db, &format!("SELECT * FROM ct_schedules WHERE {} ORDER BY date, start_time, id LIMIT 1000", w.join(" AND ")), &ps).await;
    let mut items = vec![];
    for r in rows {
        items.push(schedule_out(&db, r).await);
    }
    if mine {
        items.retain(|s_| io(s_, "host_id") == Some(u.id) || id_list(&s_["member_ids"]).contains(&u.id));
    }
    ok(json!({ "from": from, "to": to, "items": items, "can_edit": can_edit_schedule(&u) }))
}

pub(super) async fn create(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(can_edit_schedule(&u), "Chỉ Tổ Tiếp dân, người quản lý công tác tiếp công dân được lập lịch")?;
    let mut d = validate(&body_of(body), &schedule_rules(), false)?;
    let (st, en) = (d.get("start_time").and_then(|x| x.as_str()).map(String::from), d.get("end_time").and_then(|x| x.as_str()).map(String::from));
    check_schedule(&db, &mut d, st, en).await?;
    let t = now();
    let kind = d.get("kind").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let title = d.get("title").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map_or_else(|| lab(&RECEPTION_KIND, &kind), String::from);
    let members = d.get("member_ids").cloned().unwrap_or(json!([]));
    let mut row = d.clone();
    set(&mut row, "title", title);
    set(&mut row, "member_ids", members.to_string());
    if !truthy(&Value::Object(d.clone()), "status") {
        set(&mut row, "status", "planned");
    }
    set(&mut row, "created_by", u.id);
    set(&mut row, "created_at", t.clone());
    set(&mut row, "updated_at", t);
    let id = db_insert(&db, "ct_schedules", &row).await?;
    hist(&db, "schedule", id, Some(u.id), "create", "lập lịch tiếp công dân").await;
    let date = s(&Value::Object(d.clone()), "date");
    audit(&db, u.id, "citizen.schedule.create", "citizen_schedule", Some(id), &format!("Lập lịch tiếp công dân ngày {date}")).await;
    let mut to_ids = id_list(&members);
    if let Some(hid) = d.get("host_id").and_then(|x| x.as_i64()) {
        to_ids.push(hid);
    }
    let loc = so(&Value::Object(d.clone()), "location").map_or(String::new(), |l| format!(", tại {l}"));
    notify(
        &db, &to_ids, Some(u.id), "citizen.schedule",
        &format!("Lịch tiếp công dân {} ngày {}", s(&Value::Object(d.clone()), "start_time"), fmt_vn(&date)),
        Some(&format!("{}{loc}", lab(&RECEPTION_KIND, &kind))), &format!("/citizen/schedule?month={}", &date[..7]), None, false,
    )
    .await;
    ok(json!({ "id": id }))
}

fn base36(mut n: u128) -> String {
    if n == 0 {
        return "0".into();
    }
    let mut v = vec![];
    while n > 0 {
        v.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize] as char);
        n /= 36;
    }
    v.iter().rev().collect()
}

/// Tạo lịch lặp (hằng ngày làm việc / hằng tuần / hằng tháng theo ngày hoặc thứ-tuần). Ngày nghỉ: bỏ qua hoặc dời.
pub(super) async fn generate(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(can_edit_schedule(&u), "Chỉ Tổ Tiếp dân, người quản lý công tác tiếp công dân được lập lịch")?;
    let mut rules: Vec<Rule> = schedule_rules().into_iter().filter(|r| r.key != "date").collect();
    rules.push(rule("date", T::Date, ""));
    rules.push(rule("rule", T::Enum, "Cách lặp").req().list(&["daily", "weekly", "monthly_day", "monthly_weekday"]));
    rules.push(rule("from", T::Date, "Từ ngày").req());
    rules.push(rule("to", T::Date, "Đến ngày").req());
    rules.push(rule("weekday", T::Int, "Thứ").min(1).max(6));
    rules.push(rule("day", T::Int, "Ngày trong tháng").min(1).max(31));
    rules.push(rule("nth", T::Int, "Tuần thứ").min(-1).max(5));
    rules.push(rule("holiday", T::Enum, "").list(&["skip", "next"]));
    let mut gm = validate(&body_of(body), &rules, false)?;
    let (st, en) = (gm.get("start_time").and_then(|x| x.as_str()).map(String::from), gm.get("end_time").and_then(|x| x.as_str()).map(String::from));
    check_schedule(&db, &mut gm, st, en).await?;
    let g = Value::Object(gm);
    let (from, to) = (s(&g, "from"), s(&g, "to"));
    if to < from {
        return Err(bad("Khoảng thời gian không hợp lệ"));
    }
    if days_between(&from, &to) > 400 {
        return Err(bad("Chỉ tạo lịch lặp tối đa 13 tháng mỗi lần"));
    }
    let rule_k = s(&g, "rule");
    let (weekday, day, nth) = (io(&g, "weekday").unwrap_or(0), io(&g, "day").unwrap_or(0), io(&g, "nth").unwrap_or(0));
    if rule_k == "weekly" && weekday == 0 {
        return Err(bad("Chọn thứ trong tuần"));
    }
    if rule_k == "monthly_day" && day == 0 {
        return Err(bad("Chọn ngày trong tháng"));
    }
    if rule_k == "monthly_weekday" && (weekday == 0 || nth == 0) {
        return Err(bad("Chọn thứ và tuần trong tháng"));
    }
    let skip = s(&g, "holiday") == "skip";
    let cal = Cal::load(&db).await;
    let mut dates: std::collections::BTreeSet<String> = Default::default();
    let (Some(mut x), Some(end)) = (parse_ymd(&from), parse_ymd(&to)) else { return Err(bad("Khoảng thời gian không hợp lệ")) };
    while x <= end {
        let t = ymd(x);
        let dow = i64::from(x.weekday().number_days_from_sunday());
        let dom = i64::from(x.day());
        let hit = match rule_k.as_str() {
            "daily" => cal.is_working(&t),
            "weekly" => dow == weekday,
            "monthly_day" => dom == day,
            _ => {
                if dow == weekday {
                    let nth_of = (dom - 1) / 7 + 1;
                    let is_last = dom + 7 > i64::from(x.month().length(x.year()));
                    if nth == -1 { is_last } else { nth_of == nth }
                } else {
                    false
                }
            }
        };
        if hit {
            let fixed = if rule_k == "daily" || cal.is_working(&t) {
                Some(t.clone())
            } else if skip {
                None
            } else {
                let mut y = t.clone();
                let mut guard = 0;
                loop {
                    y = add_cal(&y, 1);
                    guard += 1;
                    if cal.is_working(&y) || guard >= 30 {
                        break;
                    }
                }
                if y <= to { Some(y) } else { None }
            };
            if let Some(f) = fixed {
                dates.insert(f);
            }
        }
        let Some(n) = x.next_day() else { break };
        x = n;
    }
    if dates.is_empty() {
        return Err(bad("Không có ngày nào phù hợp trong khoảng đã chọn"));
    }
    let series = format!("S{}", base36(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis())));
    let t = now();
    let kind = s(&g, "kind");
    let host = io(&g, "host_id");
    let mut created = 0i64;
    for d in &dates {
        if one(
            &db,
            "SELECT 1 AS x FROM ct_schedules WHERE deleted_at IS NULL AND date = ? AND start_time = ? AND kind = ? AND COALESCE(host_id,0) = ?",
            &[p_s(d), p_s(&s(&g, "start_time")), p_s(&kind), P::I(host.unwrap_or(0))],
        )
        .await
        .is_some()
        {
            continue;
        }
        let mut row = Map::new();
        set(&mut row, "kind", kind.clone());
        set(&mut row, "title", so(&g, "title").unwrap_or_else(|| lab(&RECEPTION_KIND, &kind)));
        set(&mut row, "date", d.clone());
        set(&mut row, "start_time", s(&g, "start_time"));
        set(&mut row, "end_time", s(&g, "end_time"));
        set(&mut row, "location", so(&g, "location").map_or(Value::Null, Value::from));
        set(&mut row, "host_id", host.filter(|h| *h != 0).map_or(Value::Null, Value::from));
        set(&mut row, "member_ids", jv(&g, "member_ids", json!([])).to_string());
        set(&mut row, "status", "planned");
        set(&mut row, "note", so(&g, "note").map_or(Value::Null, Value::from));
        set(&mut row, "series_id", series.clone());
        set(&mut row, "created_by", u.id);
        set(&mut row, "created_at", t.clone());
        set(&mut row, "updated_at", t.clone());
        db_insert(&db, "ct_schedules", &row).await?;
        created += 1;
    }
    audit(&db, u.id, "citizen.schedule.generate", "citizen_schedule", None, &format!("Tạo {created} buổi lịch tiếp công dân từ {from} đến {to}")).await;
    if created > 0 {
        let mut to_ids = id_list(&jv(&g, "member_ids", json!([])));
        if let Some(hid) = host {
            to_ids.push(hid);
        }
        notify(
            &db, &to_ids, Some(u.id), "citizen.schedule",
            &format!("Đã lập {created} buổi lịch tiếp công dân từ {} đến {}", fmt_vn(&from), fmt_vn(&to)),
            Some(&lab(&RECEPTION_KIND, &kind)), &format!("/citizen/schedule?month={}", &from[..7]), None, false,
        )
        .await;
    }
    ok(json!({ "created": created, "skipped": dates.len() as i64 - created, "series_id": series }))
}

pub(super) async fn update(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(sid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(can_edit_schedule(&u), NO_PERM)?;
    let id = id_of(&sid)?;
    let Some(cur) = one(&db, "SELECT * FROM ct_schedules WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return Err(not_found("Không tìm thấy lịch tiếp")) };
    let mut d = validate(&body_of(body), &schedule_rules(), true)?;
    let dv = Value::Object(d.clone());
    let st = so(&dv, "start_time").or_else(|| so(&cur, "start_time"));
    let en = so(&dv, "end_time").or_else(|| so(&cur, "end_time"));
    check_schedule(&db, &mut d, st, en).await?;
    if let Some(m) = d.get("member_ids").cloned() {
        d.insert("member_ids".into(), json!(m.to_string()));
    }
    set(&mut d, "updated_at", now());
    db_update(&db, "ct_schedules", id, &d).await?;
    hist(&db, "schedule", id, Some(u.id), "update", "cập nhật lịch tiếp").await;
    let date = so(&dv, "date").unwrap_or_else(|| s(&cur, "date"));
    audit(&db, u.id, "citizen.schedule.update", "citizen_schedule", Some(id), &format!("Cập nhật lịch tiếp công dân ngày {date}")).await;
    ok(json!({ "ok": true }))
}

pub(super) async fn remove(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(sid): Path<String>, Query(q): Query<HashMap<String, String>>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(can_edit_schedule(&u), NO_PERM)?;
    let id = id_of(&sid)?;
    let Some(cur) = one(&db, "SELECT * FROM ct_schedules WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return Err(not_found("Không tìm thấy lịch tiếp")) };
    let ids: Vec<i64> = match (q.get("series").map(String::as_str) == Some("1"), so(&cur, "series_id")) {
        (true, Some(sr)) => all(&db, "SELECT id FROM ct_schedules WHERE series_id = ? AND deleted_at IS NULL AND date >= ?", &[P::S(sr), p_s(&s(&cur, "date"))]).await.iter().map(|r| vi(r, "id")).collect(),
        _ => vec![id],
    };
    let t = now();
    for i in &ids {
        run(&db, "UPDATE ct_schedules SET deleted_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(*i)]).await?;
    }
    audit(&db, u.id, "citizen.schedule.delete", "citizen_schedule", Some(id), &format!("Xóa {} buổi lịch tiếp công dân", ids.len())).await;
    ok(json!({ "ok": true, "deleted": ids.len() }))
}
