//! Kênh thành viên riêng, bình chọn, sự kiện, khối bên phải, tác vụ định kỳ.

use super::*;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use std::collections::HashMap;

type St = State<AppState>;
const RESULTS: &[&str] = &["always", "voted", "closed"];
const MAX_OPTIONS: usize = 30;

// ══ Bình chọn ══════════════════════════════════════════════════════════════════════════════
pub async fn get_poll(svc: &NewsService, post_id: i64) -> Result<Option<Value>, E> {
    Ok(svc.one("SELECT * FROM news_polls WHERE post_id = ? AND deleted_at IS NULL", &p![post_id]).await?)
}
async fn poll_options(svc: &NewsService, post_id: i64) -> Result<Vec<Value>, E> {
    Ok(svc.all("SELECT id, label, sort_order FROM news_poll_options WHERE post_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &p![post_id]).await?)
}
fn poll_state(poll: &Value) -> &'static str {
    let dl = s(poll, "deadline");
    if !poll["closed_at"].is_null() {
        "closed"
    } else if !dl.is_empty() && dl <= now_str() {
        "ended"
    } else {
        "open"
    }
}

/// Dữ liệu bình chọn đã chuẩn hóa (rỗng = không đổi).
#[derive(Default)]
pub struct PollData {
    options: Option<Vec<String>>,
    cols: Vec<(&'static str, P)>,
}

pub async fn norm_poll(svc: &NewsService, body: Option<&Value>, existing: Option<Value>) -> Result<PollData, E> {
    let Some(b) = body.filter(|v| !v.is_null()) else {
        if existing.is_some() {
            return Ok(PollData::default());
        }
        return Err(bad("Thiếu thông tin bình chọn"));
    };
    if !b.is_object() {
        return Err(bad("Thông tin bình chọn không hợp lệ"));
    }
    let mut out = PollData::default();
    if let Some(list) = b.get("options").and_then(Value::as_array) {
        let mut seen = std::collections::HashSet::new();
        let mut opts = vec![];
        for o in list {
            let raw = o.as_str().map(str::to_string).unwrap_or_else(|| s(o, "label"));
            let label = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            if label.is_empty() {
                continue;
            }
            if label.chars().count() > 200 {
                return Err(bad("Mỗi lựa chọn tối đa 200 ký tự"));
            }
            if !seen.insert(label.to_lowercase()) {
                return Err(bad(format!("Lựa chọn bị trùng: {label}")));
            }
            opts.push(label);
        }
        if opts.len() < 2 {
            return Err(bad("Bình chọn cần ít nhất 2 lựa chọn"));
        }
        if opts.len() > MAX_OPTIONS {
            return Err(bad(format!("Bình chọn tối đa {MAX_OPTIONS} lựa chọn")));
        }
        out.options = Some(opts);
    } else if existing.is_none() {
        return Err(bad("Bình chọn cần ít nhất 2 lựa chọn"));
    }
    let multi = opt_bool(b, "multi");
    let anonymous = opt_bool(b, "anonymous");
    let allow_change = opt_bool(b, "allow_change");
    let results = opt_str(b, "results", 20, "Hiển thị kết quả")?.filter(|x| !x.is_empty());
    if results.as_deref().is_some_and(|r| !RESULTS.contains(&r)) {
        return Err(bad("Hiển thị kết quả không hợp lệ"));
    }
    let deadline = opt_datetime(b, "deadline", "Hạn bình chọn")?;
    if let Some(Some(d)) = &deadline {
        let unchanged = existing.as_ref().is_some_and(|e| &s(e, "deadline") == d);
        if !unchanged && *d <= now_str() {
            return Err(bad("Hạn bình chọn phải sau thời điểm hiện tại"));
        }
    }
    let is_multi = multi.unwrap_or_else(|| existing.as_ref().is_some_and(|e| i(e, "multi") != 0));
    let mut max_choices = if b.get("max_choices").is_some() {
        opt_int(b, "max_choices").filter(|x| *x > 0)
    } else {
        existing.as_ref().and_then(|e| id_of(e, "max_choices"))
    };
    if let Some(e) = &existing {
        let pid = i(e, "post_id");
        if svc.num("SELECT COUNT(*) FROM news_poll_votes WHERE post_id = ?", &p![pid]).await? > 0 {
            if let Some(new) = &out.options {
                let cur: Vec<String> = poll_options(svc, pid).await?.iter().map(|o| s(o, "label")).collect();
                if &cur != new {
                    return Err(bad("Bình chọn đã có phiếu, không sửa được các lựa chọn"));
                }
                out.options = None;
            }
            if is_multi != (i(e, "multi") != 0) || (is_multi && max_choices != id_of(e, "max_choices")) {
                return Err(bad("Bình chọn đã có phiếu, không đổi được cách chọn (một/nhiều)"));
            }
            if i(e, "anonymous") != 0 && anonymous == Some(false) {
                return Err(bad("Bình chọn ẩn danh đã có phiếu, không chuyển sang công khai người chọn được"));
            }
        }
    }
    let n_opts = match (&out.options, &existing) {
        (Some(o), _) => o.len(),
        (None, Some(e)) => poll_options(svc, i(e, "post_id")).await?.len(),
        _ => 0,
    };
    if !is_multi || max_choices.is_some_and(|m| m > n_opts as i64) {
        max_choices = None;
    }
    if is_multi && max_choices == Some(1) {
        return Err(bad("Chọn nhiều thì số lựa chọn tối đa phải từ 2 trở lên"));
    }
    out.cols.push(("max_choices", max_choices.into()));
    for (col, v) in [("multi", multi), ("anonymous", anonymous), ("allow_change", allow_change)] {
        if let Some(v) = v {
            out.cols.push((col, v.into()));
        }
    }
    if let Some(v) = results {
        out.cols.push(("results", v.into()));
    }
    if let Some(v) = deadline {
        let changed = existing.as_ref().is_some_and(|e| v.clone().unwrap_or_default() != s(e, "deadline"));
        out.cols.push(("deadline", v.into()));
        if changed {
            out.cols.push(("end_notified_at", P::N));
        }
    }
    Ok(out)
}

pub async fn save_poll(svc: &NewsService, post_id: i64, data: PollData, uid: i64) -> Result<(), E> {
    let t = now_str();
    if !svc.exists("SELECT 1 AS x FROM news_polls WHERE post_id = ?", &p![post_id]).await? {
        svc.run("INSERT INTO news_polls (post_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)", &p![post_id, uid, t.clone(), t.clone()]).await?;
    }
    if !data.cols.is_empty() {
        let set: Vec<String> = data.cols.iter().map(|c| format!("{} = ?", c.0)).collect();
        let mut ps: Vec<P> = data.cols.into_iter().map(|c| c.1).collect();
        ps.extend(p![t.clone(), post_id]);
        svc.run(&format!("UPDATE news_polls SET {}, updated_at = ? WHERE post_id = ?", set.join(", ")), &ps).await?;
    }
    if let Some(opts) = data.options {
        svc.run("UPDATE news_poll_options SET deleted_at = ?, updated_at = ? WHERE post_id = ? AND deleted_at IS NULL", &p![t.clone(), t.clone(), post_id]).await?;
        for (n, label) in opts.into_iter().enumerate() {
            svc.run(
                "INSERT INTO news_poll_options (post_id, label, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                &p![post_id, label, n as i64, uid, t.clone(), t.clone()],
            )
            .await?;
        }
    }
    Ok(())
}

fn pct(n: i64, total: i64) -> f64 {
    if total > 0 { (n as f64 * 1000.0 / total as f64).round() / 10.0 } else { 0.0 }
}

/// Dữ liệu bình chọn trả cho người xem — KHÔNG lộ người chọn khi ẩn danh.
pub async fn poll_view(svc: &NewsService, post: &Value, user: &User, brief: bool) -> Result<Value, E> {
    let pid = i(post, "id");
    let Some(poll) = get_poll(svc, pid).await? else { return Ok(Value::Null) };
    let state = poll_state(&poll);
    let counts: HashMap<i64, i64> = svc
        .all("SELECT option_id, COUNT(*) AS n FROM news_poll_votes WHERE post_id = ? GROUP BY option_id", &p![pid])
        .await?
        .iter()
        .map(|r| (i(r, "option_id"), i(r, "n")))
        .collect();
    let voters = svc.num("SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?", &p![pid]).await?;
    let mine = svc.ids("SELECT option_id FROM news_poll_votes WHERE post_id = ? AND user_id = ?", &p![pid, user.id]).await?;
    let owner = svc.can_edit(user, post).await?;
    let results = s(&poll, "results");
    let show = owner || state != "open" || results == "always" || (results == "voted" && !mine.is_empty());
    let mut voter_map: HashMap<i64, Vec<i64>> = HashMap::new();
    let named = show && i(&poll, "anonymous") == 0 && !brief;
    if named {
        for r in svc.all("SELECT option_id, user_id FROM news_poll_votes WHERE post_id = ? ORDER BY created_at, user_id", &p![pid]).await? {
            voter_map.entry(i(&r, "option_id")).or_default().push(i(&r, "user_id"));
        }
    }
    let options: Vec<Value> = poll_options(svc, pid)
        .await?
        .iter()
        .map(|o| {
            let id = i(o, "id");
            let n = counts.get(&id).copied().unwrap_or(0);
            let mut item = json!({ "id": id, "label": o["label"], "mine": mine.contains(&id) });
            if show {
                item["count"] = json!(n);
                item["pct"] = json!(pct(n, voters));
            }
            if named {
                item["voter_ids"] = json!(voter_map.get(&id).cloned().unwrap_or_default());
            }
            item
        })
        .collect();
    let published = NewsService::is_published(post);
    let closed_by = match id_of(&poll, "closed_by") {
        Some(x) => json!(svc.name_of(x).await),
        None => Value::Null,
    };
    Ok(json!({
        "multi": i(&poll, "multi") != 0, "max_choices": poll["max_choices"], "anonymous": i(&poll, "anonymous") != 0,
        "allow_change": i(&poll, "allow_change") != 0, "results": results, "deadline": poll["deadline"], "closed_at": poll["closed_at"],
        "closed_by_name": closed_by, "state": state, "open": state == "open", "show_results": show, "voter_count": voters,
        "options": options, "my_votes": mine, "voted": !mine.is_empty(),
        "can_vote": published && state == "open" && (mine.is_empty() || i(&poll, "allow_change") != 0),
        "can_close": owner && published && state == "open",
        "can_reopen": owner && state != "open",
    }))
}

async fn load_poll(st: &AppState, user: &User, id: i64, edit: bool) -> Result<(Value, Value), E> {
    let post = if edit { st.news.editable(user, id).await? } else { st.news.viewable(user, id).await? };
    if s(&post, "type") != "poll" {
        return Err(bad("Bài viết không phải bình chọn"));
    }
    let poll = get_poll(&st.news, id).await?.ok_or_else(|| missing("Không tìm thấy thông tin bình chọn"))?;
    Ok((post, poll))
}

pub async fn poll_get(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let (post, _) = load_poll(&st, &u.0, id, false).await?;
    ok(poll_view(&st.news, &post, &u.0, false).await?)
}

pub async fn poll_vote(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let (post, poll) = load_poll(&st, &u, id, false).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Bài bình chọn chưa được đăng"));
    }
    match poll_state(&poll) {
        "closed" => return Err(bad("Bình chọn đã được đóng")),
        "ended" => return Err(bad("Đã hết hạn bình chọn")),
        _ => {}
    }
    let ids = match b.get("option_ids") {
        Some(v) => ids_of(Some(v)),
        None => opt_int(&b, "option_id").into_iter().collect(),
    };
    if ids.is_empty() {
        return Err(bad("Chọn ít nhất một lựa chọn"));
    }
    let valid: Vec<i64> = poll_options(&st.news, id).await?.iter().map(|o| i(o, "id")).collect();
    if ids.iter().any(|x| !valid.contains(x)) {
        return Err(bad("Lựa chọn không thuộc bình chọn này"));
    }
    if i(&poll, "multi") == 0 && ids.len() > 1 {
        return Err(bad("Bình chọn này chỉ được chọn một lựa chọn"));
    }
    if let Some(m) = id_of(&poll, "max_choices").filter(|m| i(&poll, "multi") != 0 && ids.len() as i64 > *m) {
        return Err(bad(format!("Chỉ được chọn tối đa {m} lựa chọn")));
    }
    let mut tx = st.news.pg.begin_with("BEGIN IMMEDIATE").await?;
    let had = db::num(&mut tx, "SELECT COUNT(*) FROM news_poll_votes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    if had > 0 && i(&poll, "allow_change") == 0 {
        return Err(bad("Bạn đã bình chọn; bình chọn này không cho phép đổi lựa chọn"));
    }
    db::exec(&mut tx, "DELETE FROM news_poll_votes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    for o in &ids {
        db::exec(&mut tx, "INSERT INTO news_poll_votes (post_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)", &p![id, *o, u.id, now_str()]).await?;
    }
    tx.commit().await?;
    st.news.mark_read(id, u.id, false).await?;
    // Nhật ký KHÔNG ghi lựa chọn (bảo toàn ẩn danh).
    st.news.audit(Some(u.id), "news.poll_vote", "news_post", id, &format!("Bình chọn: {}", s(&post, "title"))).await;
    ok(poll_view(&st.news, &post, &u, false).await?)
}

pub async fn poll_unvote(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let (post, poll) = load_poll(&st, &u, id, false).await?;
    if poll_state(&poll) != "open" {
        return Err(bad("Bình chọn đã kết thúc"));
    }
    if i(&poll, "allow_change") == 0 {
        return Err(bad("Bình chọn này không cho phép rút lại lựa chọn"));
    }
    st.news.run("DELETE FROM news_poll_votes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    ok(poll_view(&st.news, &post, &u, false).await?)
}

pub async fn poll_close(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let (post, poll) = load_poll(&st, &u, id, true).await?;
    if poll_state(&poll) != "open" {
        return Err(bad("Bình chọn đã kết thúc"));
    }
    let t = now_str();
    st.news.run("UPDATE news_polls SET closed_at = ?, closed_by = ?, end_notified_at = ?, updated_at = ? WHERE post_id = ?", &p![t.clone(), u.id, t.clone(), t, id]).await?;
    let mut voters = st.news.ids("SELECT DISTINCT user_id FROM news_poll_votes WHERE post_id = ?", &p![id]).await?;
    voters.push(i(&post, "author_id"));
    let body = format!("{} đã đóng bình chọn, xem kết quả", st.news.name_of(u.id).await);
    st.news.notify(&voters, "news.poll_end", &format!("Bình chọn đã đóng: {}", s(&post, "title")), Some(&body), &format!("/news/{id}"), ("news_post", id), Some(u.id)).await;
    st.news.audit(Some(u.id), "news.poll_close", "news_post", id, &format!("Đóng bình chọn: {}", s(&post, "title"))).await;
    ok(poll_view(&st.news, &post, &u, false).await?)
}

pub async fn poll_reopen(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let (post, poll) = load_poll(&st, &u, id, true).await?;
    let dl = match opt_datetime(&b, "deadline", "Hạn bình chọn mới")? {
        Some(v) => v,
        None => Some(s(&poll, "deadline")).filter(|x| !x.is_empty()),
    };
    if dl.as_ref().is_some_and(|d| *d <= now_str()) {
        return Err(bad("Hạn bình chọn mới phải sau thời điểm hiện tại"));
    }
    st.news
        .run("UPDATE news_polls SET closed_at = NULL, closed_by = NULL, end_notified_at = NULL, deadline = ?, updated_at = ? WHERE post_id = ?", &p![dl, now_str(), id])
        .await?;
    st.news.audit(Some(u.id), "news.poll_reopen", "news_post", id, &format!("Mở lại bình chọn: {}", s(&post, "title"))).await;
    ok(poll_view(&st.news, &post, &u, false).await?)
}

pub async fn poll_export(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> Result<Response, E> {
    let u = u.0;
    let (post, poll) = load_poll(&st, &u, id, false).await?;
    if !st.news.can_edit(&u, &post).await? && !extra::can_report(&st.news, &u) {
        return Err(deny("Chỉ người tạo bình chọn hoặc người có quyền báo cáo được xuất kết quả"));
    }
    let anon = i(&poll, "anonymous") != 0;
    let voters = st.news.num("SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?", &p![id]).await?;
    let rows = st
        .news
        .all(
            "SELECT o.label, (SELECT COUNT(*) FROM news_poll_votes v WHERE v.option_id = o.id) AS n FROM news_poll_options o \
             WHERE o.post_id = ? AND o.deleted_at IS NULL ORDER BY o.sort_order, o.id",
            &p![id],
        )
        .await?;
    let mut result: Vec<Vec<Value>> = rows.iter().map(|r| vec![r["label"].clone(), r["n"].clone(), json!(pct(i(r, "n"), voters))]).collect();
    result.push(vec![json!(format!("Tổng số người bình chọn{}", if anon { " (ẩn danh)" } else { "" })), json!(voters), Value::Null]);
    let mut sheets = vec![extra::Sheet::new("Kết quả", &[("Lựa chọn", 50), ("Số phiếu", 12), ("Tỷ lệ (%)", 12)], result)];
    if !anon {
        let who = st
            .news
            .all(
                "SELECT u.full_name, d.name AS department_name, GROUP_CONCAT(o.label, '; ') AS choices, MIN(v.created_at) AS voted_at \
                 FROM news_poll_votes v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = u.department_id \
                 JOIN news_poll_options o ON o.id = v.option_id WHERE v.post_id = ? GROUP BY v.user_id ORDER BY d.sort_order, u.full_name",
                &p![id],
            )
            .await?;
        sheets.push(extra::Sheet::new(
            "Người bình chọn",
            &[("Họ và tên", 28), ("Phòng", 28), ("Lựa chọn", 50), ("Thời điểm", 20)],
            who.iter().map(|r| ["full_name", "department_name", "choices", "voted_at"].map(|k| r[k].clone()).to_vec()).collect(),
        ));
    }
    st.news.audit(Some(u.id), "news.poll_export", "news_post", id, &format!("Xuất kết quả bình chọn: {}", s(&post, "title"))).await;
    extra::xlsx_response(&format!("ket-qua-binh-chon-{}.xlsx", slug(&s(&post, "title"))), &sheets)
}

// ══ Sự kiện ════════════════════════════════════════════════════════════════════════════════
pub async fn get_event(svc: &NewsService, post_id: i64) -> Result<Option<Value>, E> {
    Ok(svc.one("SELECT * FROM news_events WHERE post_id = ? AND deleted_at IS NULL", &p![post_id]).await?)
}
pub(super) fn event_state(e: &Value) -> &'static str {
    let now = now_str();
    let (start, end) = (s(e, "start_at"), s(e, "end_at"));
    if !e["cancelled_at"].is_null() {
        "cancelled"
    } else if start > now {
        "upcoming"
    } else if (!end.is_empty() && end >= now) || (end.is_empty() && start.get(..10) == now.get(..10)) {
        "ongoing"
    } else {
        "ended"
    }
}

#[derive(Default)]
pub struct EventData {
    cols: Vec<(&'static str, P)>,
    existing: Option<Value>,
}

pub async fn norm_event(svc: &NewsService, body: Option<&Value>, existing: Option<Value>) -> Result<EventData, E> {
    let Some(b) = body.filter(|v| !v.is_null()) else {
        if existing.is_some() {
            return Ok(EventData::default());
        }
        return Err(bad("Thiếu thông tin sự kiện"));
    };
    if !b.is_object() {
        return Err(bad("Thông tin sự kiện không hợp lệ"));
    }
    let mut cols: Vec<(&str, P)> = vec![];
    let old = |k: &str| existing.as_ref().map(|e| s(e, k)).unwrap_or_default();
    let mut times = [old("start_at"), old("end_at"), old("rsvp_deadline")];
    for (n, (key, label, hour)) in [("start_at", "Thời gian bắt đầu", "08:00:00"), ("end_at", "Thời gian kết thúc", "17:00:00"), ("rsvp_deadline", "Hạn đăng ký", "23:59:59")]
        .into_iter()
        .enumerate()
    {
        if let Some(v) = opt_datetime(b, key, label)? {
            let v = v.map(|x| if x.len() == 10 { format!("{x} {hour}") } else { x });
            times[n] = v.clone().unwrap_or_default();
            cols.push((key, v.into()));
        }
    }
    let [start, end, deadline] = times;
    if start.is_empty() {
        return Err(bad("Thời gian bắt đầu là bắt buộc"));
    }
    if !end.is_empty() && end < start {
        return Err(bad("Thời gian kết thúc phải sau thời gian bắt đầu"));
    }
    if !deadline.is_empty() && deadline > start {
        return Err(bad("Hạn đăng ký tham dự không được sau thời gian bắt đầu"));
    }
    if existing.is_none() && start < now_str()[..10].to_string() {
        return Err(bad("Không tạo sự kiện đã diễn ra trước hôm nay"));
    }
    for (key, label, max) in [("location", "Địa điểm", 300), ("organizer", "Đơn vị tổ chức", 200)] {
        if let Some(v) = opt_str(b, key, max, label)? {
            cols.push((key, Some(v).filter(|x| !x.is_empty()).into()));
        }
    }
    if let Some(uid) = opt_int(b, "organizer_user_id").filter(|x| *x > 0) {
        if !svc.exists("SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &p![uid]).await? {
            return Err(bad("Người tổ chức không hợp lệ"));
        }
        cols.push(("organizer_user_id", uid.into()));
    }
    if let Some(v) = opt_bool(b, "rsvp_enabled") {
        cols.push(("rsvp_enabled", v.into()));
    }
    if b.get("capacity").is_some() {
        let v = opt_int(b, "capacity").filter(|x| *x > 0);
        if v.is_some_and(|x| x > 100_000) {
            return Err(bad("Số người tối đa không hợp lệ"));
        }
        cols.push(("capacity", v.into()));
    }
    if let Some(v) = opt_int(b, "remind_minutes") {
        if !(0..=20_160).contains(&v) {
            return Err(bad("Nhắc trước không hợp lệ"));
        }
        cols.push(("remind_minutes", v.into()));
    }
    Ok(EventData { cols, existing })
}

fn col_str(v: &P) -> String {
    match v {
        P::S(x) => x.clone(),
        P::I(n) => n.to_string(),
        P::N => String::new(),
    }
}

/// Trả `true` nếu đổi thời gian/địa điểm của sự kiện đã có.
pub async fn save_event(svc: &NewsService, post_id: i64, data: EventData, uid: i64) -> Result<bool, E> {
    let t = now_str();
    let mut cols = data.cols;
    let mut moved = false;
    match &data.existing {
        None => {
            if !cols.iter().any(|c| c.0 == "organizer_user_id") {
                cols.push(("organizer_user_id", uid.into()));
            }
            cols.extend([("post_id", post_id.into()), ("created_by", uid.into()), ("created_at", t.clone().into()), ("updated_at", t.into())]);
            svc.insert("news_events", cols).await?;
        }
        Some(ex) => {
            if cols.is_empty() {
                return Ok(false);
            }
            let diff = |k: &str| cols.iter().any(|c| c.0 == k && col_str(&c.1) != s(ex, k));
            moved = diff("start_at") || diff("end_at") || diff("location");
            if diff("start_at") || diff("remind_minutes") {
                cols.push(("reminded_at", P::N));
            }
            let set: Vec<String> = cols.iter().map(|c| format!("{} = ?", c.0)).collect();
            let mut ps: Vec<P> = cols.into_iter().map(|c| c.1).collect();
            ps.extend(p![t, post_id]);
            svc.run(&format!("UPDATE news_events SET {}, updated_at = ? WHERE post_id = ?", set.join(", ")), &ps).await?;
        }
    }
    Ok(moved)
}

async fn rsvp_counts(svc: &NewsService, post_id: i64) -> Result<Value, E> {
    let mut out = json!({ "going": 0, "maybe": 0, "not_going": 0 });
    for r in svc
        .all("SELECT r.status, COUNT(*) AS n FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL WHERE r.post_id = ? GROUP BY r.status", &p![post_id])
        .await?
    {
        out[s(&r, "status")] = r["n"].clone();
    }
    Ok(out)
}
async fn rsvp_users(svc: &NewsService, post_id: i64) -> Result<Vec<i64>, E> {
    Ok(svc.ids("SELECT user_id FROM news_event_rsvps WHERE post_id = ? AND status IN ('going','maybe')", &p![post_id]).await?)
}

pub async fn event_view(svc: &NewsService, post: &Value, user: &User, brief: bool) -> Result<Value, E> {
    let pid = i(post, "id");
    let Some(e) = get_event(svc, pid).await? else { return Ok(Value::Null) };
    let state = event_state(&e);
    let counts = rsvp_counts(svc, pid).await?;
    let mine = svc.one("SELECT status, note FROM news_event_rsvps WHERE post_id = ? AND user_id = ?", &p![pid, user.id]).await?;
    let limit = Some(s(&e, "rsvp_deadline")).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&e, "start_at"));
    let published = NewsService::is_published(post);
    let owner = svc.can_edit(user, post).await?;
    let organizer = match id_of(&e, "organizer_user_id") {
        Some(x) => json!(svc.name_of(x).await),
        None => Value::Null,
    };
    let rsvp = i(&e, "rsvp_enabled") != 0;
    let mut out = json!({
        "start_at": e["start_at"], "end_at": e["end_at"], "location": e["location"], "organizer": e["organizer"],
        "organizer_user_id": e["organizer_user_id"], "organizer_name": organizer,
        "rsvp_enabled": rsvp, "rsvp_deadline": e["rsvp_deadline"], "capacity": e["capacity"], "remind_minutes": e["remind_minutes"],
        "cancelled_at": e["cancelled_at"], "cancel_reason": e["cancel_reason"], "state": state, "counts": counts,
        "my_rsvp": mine.as_ref().map(|m| m["status"].clone()), "my_note": mine.as_ref().map(|m| m["note"].clone()),
        "can_rsvp": published && rsvp && state == "upcoming" && now_str() < limit,
        "full": id_of(&e, "capacity").is_some_and(|c| i(&counts, "going") >= c),
        "can_cancel": owner && published && (state == "upcoming" || state == "ongoing"),
    });
    if !brief {
        out["going_ids"] = json!(svc
            .ids("SELECT r.user_id FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL WHERE r.post_id = ? AND r.status = 'going' ORDER BY r.updated_at LIMIT 12", &p![pid])
            .await?);
    }
    Ok(out)
}

pub async fn notify_event_changed(svc: &NewsService, post_id: i64, actor: i64) -> Result<(), E> {
    let (Some(post), Some(e)) = (svc.get(post_id).await?, get_event(svc, post_id).await?) else { return Ok(()) };
    let loc = s(&e, "location");
    let body = format!("Thời gian {}{}", fmt_dt(&s(&e, "start_at")), if loc.is_empty() { String::new() } else { format!(", địa điểm {loc}") });
    svc.notify(&rsvp_users(svc, post_id).await?, "news.event_change", &format!("Sự kiện thay đổi: {}", s(&post, "title")), Some(&body), &format!("/news/{post_id}"), ("news_post", post_id), Some(actor)).await;
    Ok(())
}

async fn load_event(st: &AppState, user: &User, id: i64, edit: bool) -> Result<(Value, Value), E> {
    let post = if edit { st.news.editable(user, id).await? } else { st.news.viewable(user, id).await? };
    if s(&post, "type") != "event" {
        return Err(bad("Bài viết không phải sự kiện"));
    }
    let e = get_event(&st.news, id).await?.ok_or_else(|| missing("Không tìm thấy thông tin sự kiện"))?;
    Ok((post, e))
}

pub async fn rsvp(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let (post, e) = load_event(&st, &u, id, false).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Sự kiện chưa được đăng"));
    }
    let status = s(&b, "status");
    if !["going", "maybe", "not_going"].contains(&status.as_str()) {
        return Err(bad("Trạng thái tham dự không hợp lệ"));
    }
    let note = opt_str(&b, "note", 500, "Ghi chú")?.filter(|x| !x.is_empty());
    if i(&e, "rsvp_enabled") == 0 {
        return Err(bad("Sự kiện không yêu cầu đăng ký tham dự"));
    }
    if event_state(&e) != "upcoming" {
        return Err(bad(if e["cancelled_at"].is_null() { "Sự kiện đã bắt đầu hoặc đã kết thúc" } else { "Sự kiện đã bị hủy" }));
    }
    let limit = Some(s(&e, "rsvp_deadline")).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&e, "start_at"));
    let now = now_str();
    if now >= limit {
        return Err(bad("Đã hết hạn đăng ký tham dự"));
    }
    let mut tx = st.news.pg.begin_with("BEGIN IMMEDIATE").await?;
    if status == "going" {
        if let Some(cap) = id_of(&e, "capacity") {
            let n = db::num(&mut tx, "SELECT COUNT(*) FROM news_event_rsvps WHERE post_id = ? AND status = 'going' AND user_id <> ?", &p![id, u.id]).await?;
            if n >= cap {
                return Err(bad(format!("Sự kiện đã đủ {cap} người tham gia")));
            }
        }
    }
    db::exec(
        &mut tx,
        "INSERT INTO news_event_rsvps (post_id, user_id, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) \
         ON CONFLICT(post_id, user_id) DO UPDATE SET status = excluded.status, note = excluded.note, updated_at = excluded.updated_at",
        &p![id, u.id, status, note, now.clone(), now],
    )
    .await?;
    tx.commit().await?;
    st.news.mark_read(id, u.id, false).await?;
    st.news.audit(Some(u.id), "news.event_rsvp", "news_post", id, &format!("Đăng ký tham dự: {}", s(&post, "title"))).await;
    ok(event_view(&st.news, &post, &u, false).await?)
}

const ATTENDEE_SQL: &str = "SELECT r.user_id, r.status, r.note, r.updated_at, u.full_name, u.title, u.avatar_color, d.name AS department_name \
  FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL LEFT JOIN departments d ON d.id = u.department_id \
  WHERE r.post_id = ? ORDER BY CASE r.status WHEN 'going' THEN 0 WHEN 'maybe' THEN 1 ELSE 2 END, r.updated_at";

pub async fn attendees(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let u = u.0;
    let (post, _) = load_event(&st, &u, id, false).await?;
    let mut rows = st.news.all(ATTENDEE_SQL, &p![id]).await?;
    if !st.news.can_edit(&u, &post).await? {
        for r in &mut rows {
            if i(r, "user_id") != u.id {
                r.as_object_mut().map(|o| o.remove("note"));
            }
        }
    }
    ok(json!({ "counts": rsvp_counts(&st.news, id).await?, "items": rows }))
}

pub async fn attendees_export(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> Result<Response, E> {
    let u = u.0;
    let (post, _) = load_event(&st, &u, id, false).await?;
    if !st.news.can_edit(&u, &post).await? && !extra::can_report(&st.news, &u) {
        return Err(deny("Chỉ người tạo sự kiện hoặc người có quyền báo cáo được xuất danh sách"));
    }
    let rows = st
        .news
        .all(ATTENDEE_SQL, &p![id])
        .await?
        .iter()
        .enumerate()
        .map(|(n, r)| {
            let label = match s(r, "status").as_str() {
                "going" => "Tham gia",
                "maybe" => "Có thể",
                _ => "Không tham gia",
            };
            vec![json!(n + 1), r["full_name"].clone(), r["title"].clone(), r["department_name"].clone(), json!(label), r["note"].clone(), r["updated_at"].clone()]
        })
        .collect();
    let sheet = extra::Sheet::new("Đăng ký tham dự", &[("STT", 6), ("Họ và tên", 28), ("Chức danh", 28), ("Phòng", 28), ("Đăng ký", 16), ("Ghi chú", 30), ("Cập nhật lúc", 20)], rows);
    st.news.audit(Some(u.id), "news.event_export", "news_post", id, &format!("Xuất danh sách đăng ký sự kiện: {}", s(&post, "title"))).await;
    extra::xlsx_response(&format!("dang-ky-su-kien-{}.xlsx", slug(&s(&post, "title"))), &[sheet])
}

pub async fn event_cancel(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let (post, e) = load_event(&st, &u, id, true).await?;
    match event_state(&e) {
        "cancelled" => return Err(bad("Sự kiện đã bị hủy")),
        "ended" => return Err(bad("Sự kiện đã kết thúc")),
        _ => {}
    }
    let reason = req_str(&b, "reason", 1000, "Lý do hủy")?;
    let t = now_str();
    st.news.run("UPDATE news_events SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE post_id = ?", &p![t.clone(), u.id, reason.clone(), t, id]).await?;
    st.news.notify(&rsvp_users(&st.news, id).await?, "news.event_cancel", &format!("Hủy sự kiện: {}", s(&post, "title")), Some(&reason), &format!("/news/{id}"), ("news_post", id), Some(u.id)).await;
    st.news.audit(Some(u.id), "news.event_cancel", "news_post", id, &format!("Hủy sự kiện: {}", s(&post, "title"))).await;
    ok(event_view(&st.news, &post, &u, false).await?)
}

// ══ Khối bên phải ══════════════════════════════════════════════════════════════════════════
async fn channel_row(svc: &NewsService, ch: &Value, user: &User) -> Result<Value, E> {
    let cid = i(ch, "id");
    let members = svc
        .num("SELECT COUNT(*) FROM news_channel_members m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.status = 'active' WHERE m.channel_id = ?", &p![cid])
        .await?;
    let role = svc.channel_role(cid, user.id).await?;
    let mut out = json!({
        "id": cid, "name": ch["name"], "description": ch["description"], "color": ch["color"], "owner_id": ch["owner_id"],
        "created_at": ch["created_at"], "member_count": members, "is_member": role.is_some(), "my_role": role,
        "can_manage": svc.can_manage_channel(user, ch).await?, "review_required": i(ch, "review_required") != 0,
        "reviewer_ids": parse_ids(&s(ch, "reviewer_ids")),
    });
    if out["is_member"] == json!(true) {
        let now = now_str();
        out["post_count"] = json!(svc.num("SELECT COUNT(*) FROM news_posts WHERE deleted_at IS NULL AND channel_id = ? AND status = 'published' AND publish_at <= ?", &p![cid, now.clone()]).await?);
        out["unread"] = json!(svc
            .num(
                "SELECT COUNT(*) FROM news_posts p LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ? \
                 WHERE p.deleted_at IS NULL AND p.channel_id = ? AND p.status = 'published' AND p.publish_at <= ? AND p.author_id <> ? AND r.read_at IS NULL",
                &p![user.id, cid, now, user.id],
            )
            .await?);
    }
    Ok(out)
}

async fn channel_rows(svc: &NewsService, rows: Vec<Value>, user: &User) -> Result<Vec<Value>, E> {
    let mut out = vec![];
    for c in &rows {
        out.push(channel_row(svc, c, user).await?);
    }
    Ok(out)
}
const MY_CHANNELS: &str = "SELECT c.* FROM news_channels c JOIN news_channel_members m ON m.channel_id = c.id AND m.user_id = ? WHERE c.deleted_at IS NULL ORDER BY c.name";

fn date_of(y: i32, m: u8, d: u8) -> Option<time::Date> {
    time::Date::from_calendar_date(y, time::Month::try_from(m).ok()?, d).ok()
}
/// `YYYY-MM-DD…` → ngày.
pub(super) fn parse_date(v: &str) -> Option<time::Date> {
    date_of(v.get(..4)?.parse().ok()?, v.get(5..7)?.parse().ok()?, v.get(8..10)?.parse().ok()?)
}
/// `YYYY-MM-DD` hoặc `DD/MM/YYYY` → (tháng, ngày).
pub(super) fn month_day(v: &str) -> Option<(u8, u8)> {
    let v = v.trim();
    let parts: Vec<&str> = v.get(..10).unwrap_or(v).split(['-', '/']).collect();
    if parts.len() != 3 {
        return None;
    }
    let (m, d) = if parts[0].len() == 4 { (parts[1], parts[2]) } else { (parts[1], parts[0]) };
    let (m, d) = (m.parse().ok()?, d.parse().ok()?);
    date_of(2000, m, d).map(|_| (m, d))
}

/// Sinh nhật sắp tới — chỉ trả ngày/tháng, người dùng có thể ẩn.
async fn birthdays(svc: &NewsService, days: i64) -> Result<Vec<Value>, E> {
    let rows = svc
        .all(
            "SELECT u.id AS user_id, u.full_name, u.avatar_color, u.title, d.name AS department_name, u.birth_date AS bd \
             FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN news_user_prefs np ON np.user_id = u.id \
             WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' AND COALESCE(np.hide_birthday, 0) = 0 \
               AND COALESCE(u.hide_birth_date, 0) = 0 AND u.birth_date IS NOT NULL",
            &[],
        )
        .await?;
    let Some(today) = parse_date(&now_str()) else { return Ok(vec![]) };
    let year = today.year();
    let mut out = vec![];
    for mut r in rows {
        let bd = s(&r, "bd");
        r.as_object_mut().map(|o| o.remove("bd"));
        let Some((month, day)) = month_day(&bd) else { continue };
        let Some(left) = [year, year + 1].into_iter().find_map(|y| {
            let d = date_of(y, month, day).or_else(|| (month == 2 && day == 29).then(|| date_of(y, 2, 28)).flatten())?;
            let diff = (d - today).whole_days();
            (diff >= 0).then_some(diff)
        }) else {
            continue;
        };
        if left > days {
            continue;
        }
        r["day"] = json!(day);
        r["month"] = json!(month);
        r["days_left"] = json!(left);
        r["is_today"] = json!(left == 0);
        out.push(r);
    }
    out.sort_by_key(|r| (i(r, "days_left"), unaccent(&s(r, "full_name"))));
    Ok(out)
}

pub async fn sidebar(State(st): St, u: crate::auth::AuthUser, Query(q): Query<HashMap<String, String>>) -> R {
    let user = u.0;
    let days = q.get("days").and_then(|x| x.parse::<i64>().ok()).unwrap_or(30).clamp(1, 60);
    let now = now_str();
    let (cond, vp) = st.news.visible_where(&user).await?;
    let until = parse_date(&now)
        .and_then(|d| d.checked_add(time::Duration::days(days)))
        .map(|d| format!("{:04}-{:02}-{:02} 23:59:59", d.year(), d.month() as u8, d.day()))
        .unwrap_or_else(|| "9999".into());
    let mut ps = p![user.id];
    ps.extend(vp.iter().cloned());
    ps.extend(p![now[..10].to_string(), until]);
    let events = st
        .news
        .all(
            &format!(
                "SELECT p.id, p.title, e.start_at, e.end_at, e.location, (SELECT status FROM news_event_rsvps r WHERE r.post_id = p.id AND r.user_id = ?) AS my_rsvp \
                 FROM news_posts p JOIN news_events e ON e.post_id = p.id AND e.deleted_at IS NULL \
                 WHERE p.deleted_at IS NULL AND {cond} AND p.type = 'event' AND e.cancelled_at IS NULL AND COALESCE(e.end_at, e.start_at) >= ? AND e.start_at <= ? \
                 ORDER BY e.start_at LIMIT 5"
            ),
            &ps,
        )
        .await?;
    let mut ps = vp.clone();
    ps.extend(p![now, user.id]);
    let polls = st
        .news
        .all(
            &format!(
                "SELECT p.id, p.title, b.deadline FROM news_posts p JOIN news_polls b ON b.post_id = p.id AND b.deleted_at IS NULL \
                 WHERE p.deleted_at IS NULL AND {cond} AND p.type = 'poll' AND b.closed_at IS NULL AND (b.deadline IS NULL OR b.deadline > ?) \
                   AND NOT EXISTS (SELECT 1 FROM news_poll_votes x WHERE x.post_id = p.id AND x.user_id = ?) \
                 ORDER BY COALESCE(b.deadline, '9999'), p.publish_at DESC LIMIT 5"
            ),
            &ps,
        )
        .await?;
    let members = st
        .news
        .all(
            "SELECT u.id AS user_id, u.full_name, u.avatar_color, u.title, d.name AS department_name, substr(u.created_at, 1, 10) AS joined_on \
             FROM users u LEFT JOIN departments d ON d.id = u.department_id \
             WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' AND u.created_at >= datetime('now', '+7 hours', '-30 days') \
             ORDER BY u.created_at DESC, u.id DESC",
            &[],
        )
        .await?;
    let chans = channel_rows(&st.news, st.news.all(MY_CHANNELS, &p![user.id]).await?, &user).await?;
    let hide = st.news.num("SELECT hide_birthday FROM news_user_prefs WHERE user_id = ?", &p![user.id]).await?;
    let mut bd = birthdays(&st.news, days).await?;
    bd.truncate(20);
    ok(json!({
        "birthdays": bd, "birthday_days": days,
        "new_members": members.iter().take(12).collect::<Vec<_>>(), "new_member_count": members.len(),
        "events": events, "polls": polls, "channels": chans,
        "prefs": { "hide_birthday": hide != 0 },
        "can_create_channel": st.news.official(&user),
    }))
}

pub async fn prefs(State(st): St, u: crate::auth::AuthUser) -> R {
    let hide = st.news.num("SELECT hide_birthday FROM news_user_prefs WHERE user_id = ?", &p![u.0.id]).await?;
    ok(json!({ "hide_birthday": hide != 0 }))
}
pub async fn prefs_save(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    let hide = opt_bool(&b, "hide_birthday").ok_or_else(|| bad("Ẩn sinh nhật là bắt buộc"))?;
    let t = now_str();
    st.news
        .run(
            "INSERT INTO news_user_prefs (user_id, hide_birthday, created_at, updated_at) VALUES (?, ?, ?, ?) \
             ON CONFLICT(user_id) DO UPDATE SET hide_birthday = excluded.hide_birthday, updated_at = excluded.updated_at",
            &p![u.id, hide, t.clone(), t],
        )
        .await?;
    ok(json!({ "hide_birthday": hide }))
}

// ══ Kênh ═══════════════════════════════════════════════════════════════════════════════════
pub async fn channels(State(st): St, u: crate::auth::AuthUser) -> R {
    let user = u.0;
    let rows = if user.is_admin || st.news.is_manager(&user) {
        st.news.all("SELECT * FROM news_channels WHERE deleted_at IS NULL ORDER BY name", &[]).await?
    } else {
        st.news.all(MY_CHANNELS, &p![user.id]).await?
    };
    ok(Value::Array(channel_rows(&st.news, rows, &user).await?))
}

fn channel_cols(b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "name", 120, "Tên kênh")? {
        if v.is_empty() {
            return Err(bad("Tên kênh là bắt buộc"));
        }
        cols.push(("name", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 1000, "Mô tả")? {
        cols.push(("description", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = opt_str(b, "color", 20, "Màu")? {
        if !v.is_empty() && !(v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit())) {
            return Err(bad("Màu không hợp lệ"));
        }
        cols.push(("color", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = opt_bool(b, "review_required") {
        cols.push(("review_required", v.into()));
    }
    if b.get("reviewer_ids").is_some() {
        cols.push(("reviewer_ids", json!(ids_of(b.get("reviewer_ids"))).to_string().into()));
    }
    Ok(cols)
}

async fn active_users(svc: &NewsService, ids: &[i64]) -> Result<Vec<i64>, E> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let sql = format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN ({})", marks(ids.len()));
    Ok(svc.ids(&sql, &id_list(ids)).await?)
}

/// Đặt lại thành viên kênh → người mới được thêm.
async fn set_members(svc: &NewsService, cid: i64, owner: i64, members: &[i64], owners: &[i64], actor: i64) -> Result<Vec<i64>, E> {
    let mut owners = active_users(svc, owners).await?;
    owners.push(owner);
    let mut all = active_users(svc, members).await?;
    all.extend(owners.iter().copied());
    all.sort_unstable();
    all.dedup();
    let before = svc.ids("SELECT user_id FROM news_channel_members WHERE channel_id = ?", &p![cid]).await?;
    for u in before.iter().filter(|u| !all.contains(u)) {
        svc.run("DELETE FROM news_channel_members WHERE channel_id = ? AND user_id = ?", &p![cid, *u]).await?;
    }
    for u in &all {
        let role = if owners.contains(u) { "owner" } else { "member" };
        svc.run(
            "INSERT INTO news_channel_members (channel_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?) \
             ON CONFLICT(channel_id, user_id) DO UPDATE SET role = excluded.role",
            &p![cid, *u, role, actor, now_str()],
        )
        .await?;
    }
    Ok(all.into_iter().filter(|u| !before.contains(u)).collect())
}

async fn notify_added(svc: &NewsService, ids: &[i64], cid: i64, name: &str, actor: i64) {
    let body = format!("{} đã thêm bạn vào kênh thành viên riêng trên Bảng tin", svc.name_of(actor).await);
    svc.notify(ids, "news.channel", &format!("Bạn được thêm vào kênh “{name}”"), Some(&body), &format!("/news?channel={cid}"), ("news_channel", cid), Some(actor)).await;
}

pub async fn channel_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    if !st.news.official(&u) {
        return Err(deny("Bạn không có quyền tạo kênh"));
    }
    let name = req_str(&b, "name", 120, "Tên kênh")?;
    let t = now_str();
    let mut cols = channel_cols(&b)?;
    cols.extend([("owner_id", u.id.into()), ("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_at", t.into())]);
    let id = st.news.insert("news_channels", cols).await?;
    let added = set_members(&st.news, id, u.id, &ids_of(b.get("member_ids")), &ids_of(b.get("owner_ids")), u.id).await?;
    notify_added(&st.news, &added, id, &name, u.id).await;
    st.news.audit(Some(u.id), "news_channel.create", "news_channel", id, &format!("Tạo kênh {name}")).await;
    ok(json!({ "id": id }))
}

async fn load_channel(st: &AppState, cid: i64) -> Result<Value, E> {
    st.news.channel(cid).await?.ok_or_else(|| missing("Không tìm thấy kênh"))
}

pub async fn channel_detail(State(st): St, u: crate::auth::AuthUser, Path(cid): Path<i64>) -> R {
    let user = u.0;
    let ch = load_channel(&st, cid).await?;
    if !st.news.is_member(cid, user.id).await? && !st.news.can_manage_channel(&user, &ch).await? {
        return Err(deny("Bạn không phải thành viên kênh này"));
    }
    let mut out = channel_row(&st.news, &ch, &user).await?;
    out["members"] = json!(st
        .news
        .all(
            "SELECT m.user_id, m.role, m.added_at, u.full_name, u.title, u.avatar_color, d.name AS department_name \
             FROM news_channel_members m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL LEFT JOIN departments d ON d.id = u.department_id \
             WHERE m.channel_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, u.full_name",
            &p![cid],
        )
        .await?);
    ok(out)
}

/// `POST /api/news/channels/{cid}/close` — đóng kênh; `DELETE` cùng đường dẫn — mở lại.
///
/// Kênh của một việc đã xong (một đợt công tác, một hội nghị) thì không nên xóa: nội dung vẫn cần
/// tra cứu. Nhưng để mở thì người ta lại đăng bài mới vào chỗ không còn ai theo dõi.
pub async fn channel_close(State(st): St, Mu(u): Mu, Path(cid): Path<i64>) -> R {
    let ch = load_channel(&st, cid).await?;
    if !st.news.can_manage_channel(&u, &ch).await? {
        return Err(deny("Chỉ người quản lý kênh được đóng kênh"));
    }
    if !ch["closed_at"].is_null() {
        return Err(bad("Kênh đã đóng rồi"));
    }
    let t = now_str();
    st.news
        .update("news_channels", cid, vec![("closed_at", t.clone().into()), ("closed_by", u.id.into()), ("updated_at", t.clone().into())])
        .await?;
    st.news.audit(Some(u.id), "news_channel.close", "news_channel", cid, &format!("Đóng kênh {}", s(&ch, "name"))).await;
    ok(json!({ "ok": true, "closed_at": t }))
}

pub async fn channel_reopen(State(st): St, Mu(u): Mu, Path(cid): Path<i64>) -> R {
    let ch = load_channel(&st, cid).await?;
    if !st.news.can_manage_channel(&u, &ch).await? {
        return Err(deny("Chỉ người quản lý kênh được mở lại kênh"));
    }
    if ch["closed_at"].is_null() {
        return Err(bad("Kênh đang mở"));
    }
    st.news
        .update("news_channels", cid, vec![("closed_at", P::N), ("closed_by", P::N), ("updated_at", now_str().into())])
        .await?;
    st.news.audit(Some(u.id), "news_channel.reopen", "news_channel", cid, &format!("Mở lại kênh {}", s(&ch, "name"))).await;
    ok(json!({ "ok": true, "closed_at": Value::Null }))
}

pub async fn channel_update(State(st): St, Mu(u): Mu, Path(cid): Path<i64>, Body(b): Body) -> R {
    let ch = load_channel(&st, cid).await?;
    if !st.news.can_manage_channel(&u, &ch).await? {
        return Err(deny("Chỉ người quản lý kênh được sửa kênh"));
    }
    // Đổi thành viên = mở quyền đọc bài riêng ⇒ quản trị ngoài kênh không tự thêm mình vào được.
    let changes_members = b.get("member_ids").is_some() || b.get("owner_ids").is_some();
    if changes_members && !st.news.is_member(cid, u.id).await? {
        return Err(deny("Chỉ thành viên quản lý kênh được đổi danh sách thành viên"));
    }
    let mut cols = channel_cols(&b)?;
    cols.push(("updated_at", now_str().into()));
    st.news.update("news_channels", cid, cols).await?;
    let name = opt_str(&b, "name", 120, "Tên kênh")?.unwrap_or_else(|| s(&ch, "name"));
    if changes_members {
        let cur = st.news.all("SELECT user_id, role FROM news_channel_members WHERE channel_id = ?", &p![cid]).await?;
        let members = match b.get("member_ids") {
            Some(v) => ids_of(Some(v)),
            None => cur.iter().map(|x| i(x, "user_id")).collect(),
        };
        let owners = match b.get("owner_ids") {
            Some(v) => ids_of(Some(v)),
            None => cur.iter().filter(|x| s(x, "role") == "owner").map(|x| i(x, "user_id")).collect(),
        };
        let added = set_members(&st.news, cid, i(&ch, "owner_id"), &members, &owners, u.id).await?;
        notify_added(&st.news, &added, cid, &name, u.id).await;
    }
    st.news.audit(Some(u.id), "news_channel.update", "news_channel", cid, &format!("Sửa kênh {name}")).await;
    ok(json!({ "ok": true }))
}

pub async fn channel_delete(State(st): St, Mu(u): Mu, Path(cid): Path<i64>) -> R {
    let ch = load_channel(&st, cid).await?;
    if !st.news.can_manage_channel(&u, &ch).await? {
        return Err(deny("Chỉ người quản lý kênh được xóa kênh"));
    }
    let t = now_str();
    st.news.update("news_channels", cid, vec![("deleted_at", t.clone().into()), ("updated_at", t.into())]).await?;
    st.news.audit(Some(u.id), "news_channel.delete", "news_channel", cid, &format!("Xóa kênh {}", s(&ch, "name"))).await;
    ok(json!({ "ok": true }))
}

pub async fn channel_leave(State(st): St, Mu(u): Mu, Path(cid): Path<i64>) -> R {
    let ch = load_channel(&st, cid).await?;
    if !st.news.is_member(cid, u.id).await? {
        return Err(bad("Bạn không phải thành viên kênh này"));
    }
    if i(&ch, "owner_id") == u.id {
        return Err(bad("Người tạo kênh không rời kênh được (có thể xóa kênh)"));
    }
    st.news.run("DELETE FROM news_channel_members WHERE channel_id = ? AND user_id = ?", &p![cid, u.id]).await?;
    st.news.audit(Some(u.id), "news_channel.leave", "news_channel", cid, &format!("Rời kênh {}", s(&ch, "name"))).await;
    ok(json!({ "ok": true }))
}

// ══ Tác vụ định kỳ ═════════════════════════════════════════════════════════════════════════
pub async fn run_scheduled(svc: &NewsService) -> Result<(), sqlx::Error> {
    let now = now_str();
    // Bài hẹn giờ tới lúc đăng.
    for id in svc.ids("SELECT id FROM news_posts WHERE deleted_at IS NULL AND status = 'published' AND notified_at IS NULL AND publish_at <= ? LIMIT 100", &p![now.clone()]).await? {
        svc.dispatch_publish(id).await?;
    }
    // Nhắc trước sự kiện.
    let events = svc
        .all(
            "SELECT e.post_id, e.start_at, e.location, e.rsvp_enabled, e.organizer_user_id, p.title FROM news_events e JOIN news_posts p ON p.id = e.post_id \
             WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published' AND p.publish_at <= ? AND e.cancelled_at IS NULL \
               AND e.reminded_at IS NULL AND e.remind_minutes > 0 AND e.start_at > ? \
               AND datetime(e.start_at, '-' || e.remind_minutes || ' minutes') <= ?",
            &p![now.clone(), now.clone(), now.clone()],
        )
        .await?;
    for e in events {
        let pid = i(&e, "post_id");
        if svc.run("UPDATE news_events SET reminded_at = ? WHERE post_id = ? AND reminded_at IS NULL", &p![now.clone(), pid]).await?.1 == 0 {
            continue;
        }
        let mut to = if i(&e, "rsvp_enabled") != 0 {
            svc.ids("SELECT user_id FROM news_event_rsvps WHERE post_id = ? AND status IN ('going','maybe')", &p![pid]).await?
        } else {
            match svc.get(pid).await? {
                Some(post) => svc.recipients(&post, false).await?.iter().map(|u| i(u, "id")).collect(),
                None => vec![],
            }
        };
        to.extend(id_of(&e, "organizer_user_id"));
        let loc = s(&e, "location");
        let body = format!("Bắt đầu lúc {}{}", fmt_dt(&s(&e, "start_at")), if loc.is_empty() { String::new() } else { format!(", tại {loc}") });
        svc.notify(&to, "news.event_remind", &format!("Sắp diễn ra: {}", s(&e, "title")), Some(&body), &format!("/news/{pid}"), ("news_post", pid), None).await;
    }
    // Bình chọn hết hạn → báo người tạo.
    let polls = svc
        .all(
            "SELECT b.post_id, p.title, p.author_id FROM news_polls b JOIN news_posts p ON p.id = b.post_id \
             WHERE b.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published' AND b.closed_at IS NULL \
               AND b.end_notified_at IS NULL AND b.deadline IS NOT NULL AND b.deadline <= ?",
            &p![now.clone()],
        )
        .await?;
    for b in polls {
        let pid = i(&b, "post_id");
        if svc.run("UPDATE news_polls SET end_notified_at = ? WHERE post_id = ? AND end_notified_at IS NULL", &p![now.clone(), pid]).await?.1 == 0 {
            continue;
        }
        let n = svc.num("SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?", &p![pid]).await?;
        svc.notify(&[i(&b, "author_id")], "news.poll_end", &format!("Bình chọn đã kết thúc: {}", s(&b, "title")), Some(&format!("{n} người đã tham gia bình chọn")), &format!("/news/{pid}"), ("news_post", pid), None).await;
    }
    Ok(())
}
