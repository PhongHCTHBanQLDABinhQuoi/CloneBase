//! Duyệt bài, đã lưu/sao/theo dõi, hỏi đáp, điểm thưởng, báo cáo + Excel, trang Đơn vị, thùng rác.

use super::*;
use axum::extract::{Path, Query, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use std::collections::HashMap;

type St = State<AppState>;
type Q = Query<HashMap<String, String>>;
pub(super) const TRASH_DAYS: i64 = 30;

const PAGE_KEYS: [(&str, &str); 5] = [
    ("leader_letter", "Thư của lãnh đạo"),
    ("core_values", "Giá trị cốt lõi"),
    ("principles", "Nguyên tắc làm việc"),
    ("about", "Giới thiệu đơn vị"),
    // Không gieo sẵn (giữ danh sách 4 trang như bản Node); chỉ có dòng sau lần lưu đầu tiên.
    ("welcome", "Chào đón thành viên mới"),
];

/// Dữ liệu ban đầu: trang Đơn vị (khung trống để HCTH soạn), chuyên mục tri thức, chủ đề hỏi đáp.
pub async fn seed_data(svc: &NewsService) -> Result<(), sqlx::Error> {
    let t = now_str();
    for (n, (key, title)) in PAGE_KEYS.iter().take(4).enumerate() {
        svc.run(
            "INSERT OR IGNORE INTO news_pages (key, title, body, sort_order, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?)",
            &p![*key, *title, n as i64, t.clone(), t.clone()],
        )
        .await?;
    }
    if svc.num("SELECT COUNT(*) FROM news_kb_categories", &[]).await? == 0 {
        for (n, name) in ["Quy trình nghiệp vụ", "Đầu tư xây dựng", "Bồi thường, giải phóng mặt bằng", "Tài chính, kế toán", "Hành chính, văn thư", "Chuyển đổi số", "Hỏi – đáp"].iter().enumerate() {
            svc.run("INSERT INTO news_kb_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)", &p![*name, n as i64, t.clone(), t.clone()]).await?;
        }
    }
    if svc.num("SELECT COUNT(*) FROM news_qa_topics", &[]).await? == 0 {
        for (n, name) in ["Sử dụng hệ thống", "Thủ tục hành chính, văn thư", "Tài chính, thanh toán", "Đầu tư xây dựng", "Bồi thường, giải phóng mặt bằng", "Chế độ, chính sách"].iter().enumerate() {
            svc.run("INSERT INTO news_qa_topics (name, expert_ids, sort_order, created_at, updated_at) VALUES (?, '[]', ?, ?, ?)", &p![*name, n as i64, t.clone(), t.clone()]).await?;
        }
    }
    Ok(())
}

pub fn is_kb_manager(svc: &NewsService, u: &User) -> bool {
    u.can(PERM_KB) || svc.is_manager(u)
}
pub fn can_report(svc: &NewsService, u: &User) -> bool {
    u.can(PERM_REPORT) || svc.is_manager(u)
}

// ══ Điểm thưởng ════════════════════════════════════════════════════════════════════════════
pub struct Points {
    pub initial: i64,
    pub accepted: i64,
    pub vote: i64,
    pub kb: i64,
    pub max_bounty: i64,
}
impl Points {
    fn json(&self) -> Value {
        json!({ "initial": self.initial, "accepted": self.accepted, "vote": self.vote, "kb": self.kb, "max_bounty": self.max_bounty })
    }
}
pub async fn points(svc: &NewsService) -> Points {
    let v = svc.setting("news.points").await.unwrap_or(Value::Null);
    let get = |k: &str, d: i64| v.get(k).and_then(Value::as_i64).unwrap_or(d);
    Points { initial: get("initial", 100), accepted: get("accepted", 10), vote: get("vote", 2), kb: get("kb", 15), max_bounty: get("max_bounty", 50) }
}
/// Loại điểm của một dòng sổ. Xem `0905_news_rewards.sql`.
/// `earn` cộng cả hai, `spend` chỉ điểm tiêu được, `rep` chỉ điểm uy tín.
fn kind_of(reason: &str) -> &'static str {
    match reason {
        // Treo thưởng, hoàn thưởng, đổi quà: chỉ đụng điểm tiêu được — uy tín không đổi.
        "bounty_hold" | "bounty_refund" | "reward_redeem" | "reward_refund" => "spend",
        "rep" => "rep",
        _ => "earn",
    }
}

/// Điểm TIÊU ĐƯỢC: dùng để treo thưởng và đổi quà.
pub async fn balance(svc: &NewsService, uid: i64) -> Result<i64, sqlx::Error> {
    Ok(points(svc).await.initial
        + svc.num("SELECT COALESCE(SUM(delta), 0) FROM news_points WHERE user_id = ? AND kind IN ('earn', 'spend')", &p![uid]).await?)
}

/// Điểm UY TÍN: ghi nhận đóng góp, KHÔNG tiêu được, nên đổi quà không làm nó tụt.
pub async fn reputation(svc: &NewsService, uid: i64) -> Result<i64, sqlx::Error> {
    svc.num("SELECT COALESCE(SUM(delta), 0) FROM news_points WHERE user_id = ? AND kind IN ('earn', 'rep')", &p![uid]).await
}

pub async fn ledger(svc: &NewsService, uid: i64, delta: i64, reason: &str, post_id: Option<i64>, note: &str) -> Result<(), sqlx::Error> {
    if delta != 0 {
        let note: String = note.chars().take(300).collect();
        svc.run(
            "INSERT INTO news_points (user_id, delta, reason, post_id, note, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &p![uid, delta, reason, post_id, note, kind_of(reason), now_str()],
        )
        .await?;
    }
    Ok(())
}
/// Chuyển điểm treo khi chọn / bỏ chọn câu trả lời.
pub async fn settle_bounty(svc: &NewsService, post_id: i64, answerer: Option<i64>) -> Result<(), sqlx::Error> {
    let Some(post) = svc.get(post_id).await? else { return Ok(()) };
    let bounty = i(&post, "bounty");
    let prev = id_of(&post, "bounty_awarded_to");
    if bounty == 0 || (prev.is_some() && prev == answerer) {
        return Ok(());
    }
    if let Some(u) = prev {
        ledger(svc, u, -bounty, "bounty_revoke", Some(post_id), "Câu trả lời không còn được chấp nhận").await?;
    }
    let to = answerer.filter(|a| *a != i(&post, "author_id"));
    if let Some(u) = to {
        ledger(svc, u, bounty, "bounty_award", Some(post_id), &format!("Câu trả lời được chấp nhận: {}", s(&post, "title"))).await?;
    }
    svc.update("news_posts", post_id, vec![("bounty_awarded_to", to.into())]).await?;
    Ok(())
}
pub async fn set_follow(svc: &NewsService, kind: &str, id: i64, uid: i64, on: bool) -> Result<(), sqlx::Error> {
    if on {
        svc.run("INSERT OR IGNORE INTO news_follows (target_type, target_id, user_id, created_at) VALUES (?, ?, ?, ?)", &p![kind, id, uid, now_str()]).await?;
    } else {
        svc.run("DELETE FROM news_follows WHERE target_type = ? AND target_id = ? AND user_id = ?", &p![kind, id, uid]).await?;
    }
    Ok(())
}
/// `follow` trong body, không gửi ⇒ đảo trạng thái.
pub(super) async fn toggle_follow(svc: &NewsService, kind: &str, id: i64, uid: i64, b: &Value) -> Result<(bool, usize), sqlx::Error> {
    let had = svc.followers(kind, id).await?.contains(&uid);
    let want = opt_bool(b, "follow").unwrap_or(!had);
    set_follow(svc, kind, id, uid, want).await?;
    Ok((want, svc.followers(kind, id).await?.len()))
}

// ══ Danh mục, cấu hình ═════════════════════════════════════════════════════════════════════
pub async fn roles(State(st): St, _u: crate::auth::AuthUser) -> R {
    ok(json!(st.news.all("SELECT code, name FROM roles WHERE code <> 'admin' ORDER BY id", &[]).await?))
}
pub(super) async fn lib_types(svc: &NewsService) -> Vec<String> {
    let custom: Vec<String> = svc
        .setting("news.library.types")
        .await
        .and_then(|v| v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()))
        .unwrap_or_default();
    if custom.is_empty() {
        ["Văn bản pháp luật", "Quy chế, quy định nội bộ", "Biểu mẫu", "Hướng dẫn nghiệp vụ", "Tài liệu tập huấn", "Báo cáo", "Khác"].map(String::from).to_vec()
    } else {
        custom
    }
}
pub async fn settings(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(json!({ "points": points(&st.news).await.json(), "library_types": lib_types(&st.news).await, "can_manage": st.news.is_manager(&u.0) }))
}
pub async fn settings_save(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    if !st.news.is_manager(&u) {
        return Err(deny("Chỉ người quản lý Bảng tin được đổi cấu hình"));
    }
    let mut cur = points(&st.news).await.json();
    for (k, max) in [("initial", 100_000), ("accepted", 1000), ("vote", 1000), ("kb", 1000), ("max_bounty", 100_000)] {
        if let Some(v) = opt_int(&b, k) {
            if !(0..=max).contains(&v) {
                return Err(bad("Giá trị điểm không hợp lệ"));
            }
            cur[k] = json!(v);
        }
    }
    st.news.set_setting("news.points", &cur, u.id).await?;
    if let Some(list) = b.get("library_types").and_then(Value::as_array) {
        let mut out: Vec<String> = vec![];
        for x in list.iter().filter_map(Value::as_str).map(str::trim) {
            if !x.is_empty() && !out.iter().any(|y| y == x) && out.len() < 30 {
                out.push(x.to_string());
            }
        }
        if !out.is_empty() {
            st.news.set_setting("news.library.types", &json!(out), u.id).await?;
        }
    }
    st.news.audit(Some(u.id), "news.settings", "news", 0, "Cập nhật cấu hình điểm thưởng, loại tài liệu thư viện").await;
    ok(json!({ "points": cur, "library_types": lib_types(&st.news).await }))
}

// ══ Duyệt bài ══════════════════════════════════════════════════════════════════════════════
async fn review_hist(svc: &NewsService, post_id: i64, uid: i64, action: &str, note: Option<String>) -> Result<(), sqlx::Error> {
    svc.run("INSERT INTO news_review_history (post_id, user_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)", &p![post_id, uid, action, note, now_str()]).await?;
    Ok(())
}
pub async fn submit_for_review(svc: &NewsService, post_id: i64, user: &User) -> Result<(), E> {
    let t = now_str();
    svc.update("news_posts", post_id, vec![("status", "review".into()), ("review_status", "pending".into()), ("submitted_at", t.clone().into()), ("updated_at", t.into())]).await?;
    review_hist(svc, post_id, user.id, "submit", None).await?;
    let Some(post) = svc.get(post_id).await? else { return Ok(()) };
    if let Some((ids, _, name)) = svc.review_config(id_of(&post, "channel_id"), id_of(&post, "category_id")).await? {
        let body = format!("{} gửi {} chờ duyệt trước khi đăng", svc.name_of(user.id).await, type_name(&s(&post, "type")).to_lowercase());
        svc.notify(&ids, "news.review", &format!("Bài chờ duyệt ({name}): {}", s(&post, "title")), Some(&body), &format!("/news/{post_id}"), ("news_post", post_id), Some(user.id)).await;
    }
    Ok(())
}
async fn queue(svc: &NewsService, user: &User) -> Result<Vec<Value>, E> {
    let rows = svc
        .all(
            "SELECT p.*, u.full_name AS author_name, c.name AS category_name, ch.name AS channel_name FROM news_posts p \
             LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_categories c ON c.id = p.category_id LEFT JOIN news_channels ch ON ch.id = p.channel_id \
             WHERE p.deleted_at IS NULL AND p.status = 'review' ORDER BY p.submitted_at, p.id",
            &[],
        )
        .await?;
    let mut out = vec![];
    for r in rows {
        if svc.is_reviewer(user, &r).await? {
            out.push(json!({
                "id": r["id"], "title": r["title"], "type": r["type"], "author_id": r["author_id"], "author_name": r["author_name"],
                "category_name": r["category_name"], "channel_name": r["channel_name"], "submitted_at": r["submitted_at"],
                "publish_at": r["publish_at"], "excerpt": s(&r, "body").chars().take(240).collect::<String>(),
            }));
        }
    }
    Ok(out)
}
pub async fn review_queue(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(Value::Array(queue(&st.news, &u.0).await?))
}
pub async fn review_count(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(json!({ "count": queue(&st.news, &u.0).await?.len() }))
}
pub async fn review(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.get(id).await?.ok_or_else(|| missing("Không tìm thấy bài viết"))?;
    if !st.news.is_reviewer(&u, &post).await? {
        return Err(deny("Bạn không phải người duyệt của chuyên mục / kênh này"));
    }
    if s(&post, "status") != "review" {
        return Err(bad("Bài viết không ở trạng thái chờ duyệt"));
    }
    let action = s(&b, "action");
    if action != "approve" && action != "return" {
        return Err(bad("Thao tác không hợp lệ"));
    }
    let note = opt_str(&b, "note", 3000, "Ý kiến")?.filter(|x| !x.is_empty());
    let approve = action == "approve";
    if !approve && note.is_none() {
        return Err(bad("Nhập ý kiến khi trả lại bài để tác giả chỉnh sửa"));
    }
    let t = now_str();
    let publish_at = Some(s(&post, "publish_at")).filter(|x| *x >= t).unwrap_or_else(|| t.clone());
    let mut upd: Vec<(&str, P)> = vec![
        ("status", if approve { "published" } else { "draft" }.into()),
        ("review_status", if approve { "approved" } else { "returned" }.into()),
        ("review_note", note.clone().into()),
        ("reviewed_by", u.id.into()),
        ("reviewed_at", t.clone().into()),
        ("updated_at", t.clone().into()),
    ];
    if approve {
        upd.push(("publish_at", publish_at.clone().into()));
    }
    st.news.update("news_posts", id, upd).await?;
    review_hist(&st.news, id, u.id, if approve { "approve" } else { "return" }, note.clone()).await?;
    let name = st.news.name_of(u.id).await;
    let title = s(&post, "title");
    let (head, body) = if approve {
        st.news.dispatch_publish(id).await?;
        st.events.emit("news.post.approved", json!({ "id": id, "type": "news_post", "title": title, "actor_id": u.id }));
        let when = if publish_at > t { format!(", bài sẽ đăng lúc {}", fmt_dt(&publish_at)) } else { ", bài đã được đăng".into() };
        let note = note.map(|n| format!(". Ý kiến: {n}")).unwrap_or_default();
        (format!("Bài đã được duyệt: {title}"), format!("{name} đã duyệt{when}{note}"))
    } else {
        (format!("Bài bị trả lại, cần chỉnh sửa: {title}"), format!("Ý kiến của {name}: {}", note.unwrap_or_default()))
    };
    st.news.notify(&[i(&post, "author_id")], "news.review_result", &head, Some(&body), &format!("/news/{id}"), ("news_post", id), Some(u.id)).await;
    let verb = if approve { "Duyệt" } else { "Trả lại" };
    st.news.audit(Some(u.id), &format!("news.review_{action}"), "news_post", id, &format!("{verb} bài: {title}")).await;
    ok(json!({ "ok": true }))
}
pub async fn review_history(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    st.news.viewable(&u.0, id).await?;
    ok(json!(st.news.all("SELECT h.*, u.full_name AS user_name FROM news_review_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.post_id = ? ORDER BY h.id DESC", &p![id]).await?))
}

// ══ Đã lưu, sao, theo dõi ══════════════════════════════════════════════════════════════════
pub async fn save(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    st.news.viewable(&u, id).await?;
    let had = st.news.exists("SELECT 1 AS x FROM news_saved WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    let want = opt_bool(&b, "saved").unwrap_or(!had);
    if want {
        st.news.run("INSERT OR IGNORE INTO news_saved (post_id, user_id, created_at) VALUES (?, ?, ?)", &p![id, u.id, now_str()]).await?;
    } else {
        st.news.run("DELETE FROM news_saved WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    }
    ok(json!({ "saved": want }))
}
pub async fn star(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let post = st.news.viewable(&u, id).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Bài viết chưa được đăng"));
    }
    let had = st.news.run("DELETE FROM news_stars WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?.1 > 0;
    if !had {
        st.news.run("INSERT INTO news_stars (post_id, user_id, created_at) VALUES (?, ?, ?)", &p![id, u.id, now_str()]).await?;
    }
    let n = st.news.num("SELECT COUNT(*) FROM news_stars WHERE post_id = ?", &p![id]).await?;
    ok(json!({ "starred": !had, "star_count": n }))
}
pub async fn follow(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    st.news.viewable(&u, id).await?;
    let (following, n) = toggle_follow(&st.news, "post", id, u.id, &b).await?;
    ok(json!({ "following": following, "follower_count": n }))
}

// ══ Hỏi đáp ════════════════════════════════════════════════════════════════════════════════
async fn topic(svc: &NewsService, id: Option<i64>) -> Result<Option<Value>, sqlx::Error> {
    svc.one("SELECT * FROM news_qa_topics WHERE id = ? AND deleted_at IS NULL", &p![id]).await
}
async fn load_question(st: &AppState, u: &User, id: i64) -> Result<Value, E> {
    let post = st.news.viewable(u, id).await?;
    if s(&post, "type") != "question" {
        return Err(bad("Chỉ áp dụng cho câu hỏi"));
    }
    Ok(post)
}
pub async fn answers(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let u = u.0;
    let post = load_question(&st, &u, id).await?;
    let experts = topic(&st.news, id_of(&post, "qa_topic_id")).await?.map(|t| parse_ids(&s(&t, "expert_ids"))).unwrap_or_default();
    let mut rows = st
        .news
        .all(
            "SELECT c.id, c.user_id, c.body, c.created_at, c.updated_at, u.full_name AS user_name, u.avatar_color, u.title AS user_title, \
               COALESCE((SELECT SUM(v.value) FROM news_answer_votes v WHERE v.comment_id = c.id), 0) AS score, \
               COALESCE((SELECT v.value FROM news_answer_votes v WHERE v.comment_id = c.id AND v.user_id = ?), 0) AS my_vote \
             FROM comments c JOIN users u ON u.id = c.user_id WHERE c.entity = 'news_post' AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY c.id",
            &p![u.id, id],
        )
        .await?;
    let accepted = id_of(&post, "accepted_comment_id");
    for r in &mut rows {
        let author = i(r, "user_id");
        r["accepted"] = json!(accepted == Some(i(r, "id")));
        r["expert"] = json!(experts.contains(&author));
        r["mine"] = json!(author == u.id);
        r["can_vote"] = json!(author != u.id && NewsService::is_published(&post));
        r["files"] = json!(kb::files_of(&st.news, "comment", i(r, "id")).await?);
    }
    rows.sort_by_key(|r| (r["accepted"] != json!(true), -i(r, "score"), i(r, "id")));
    ok(Value::Array(rows))
}
pub async fn answer_vote(State(st): St, Mu(u): Mu, Path((id, aid)): Path<(i64, i64)>, Body(b): Body) -> R {
    let post = load_question(&st, &u, id).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Câu hỏi chưa được đăng"));
    }
    let c = st
        .news
        .one("SELECT * FROM comments WHERE id = ? AND entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL", &p![aid, id])
        .await?
        .ok_or_else(|| missing("Không tìm thấy câu trả lời"))?;
    if i(&c, "user_id") == u.id {
        return Err(bad("Không tự bình chọn cho câu trả lời của mình"));
    }
    let value = opt_int(&b, "value").filter(|v| (-1..=1).contains(v)).ok_or_else(|| bad("Bình chọn không hợp lệ"))?;
    if value == 0 {
        st.news.run("DELETE FROM news_answer_votes WHERE comment_id = ? AND user_id = ?", &p![aid, u.id]).await?;
    } else {
        st.news
            .run(
                "INSERT INTO news_answer_votes (comment_id, user_id, value, created_at) VALUES (?, ?, ?, ?) \
                 ON CONFLICT(comment_id, user_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at",
                &p![aid, u.id, value, now_str()],
            )
            .await?;
    }
    let score = st.news.num("SELECT COALESCE(SUM(value), 0) FROM news_answer_votes WHERE comment_id = ?", &p![aid]).await?;
    ok(json!({ "my_vote": value, "score": score }))
}

pub async fn topics(State(st): St, u: crate::auth::AuthUser) -> R {
    let u = u.0;
    let mut rows = st
        .news
        .all(
            "SELECT t.*, (SELECT COUNT(*) FROM news_posts p WHERE p.qa_topic_id = t.id AND p.deleted_at IS NULL AND p.type = 'question' AND p.status = 'published') AS question_count, \
               (SELECT COUNT(*) FROM news_follows f WHERE f.target_type = 'topic' AND f.target_id = t.id) AS follower_count, \
               EXISTS (SELECT 1 FROM news_follows f WHERE f.target_type = 'topic' AND f.target_id = t.id AND f.user_id = ?) AS following \
             FROM news_qa_topics t WHERE t.deleted_at IS NULL ORDER BY t.sort_order, t.name",
            &p![u.id],
        )
        .await?;
    for r in &mut rows {
        let ex = parse_ids(&s(r, "expert_ids"));
        r["is_expert"] = json!(ex.contains(&u.id));
        r["expert_ids"] = json!(ex);
        r["following"] = json!(i(r, "following") != 0);
    }
    ok(Value::Array(rows))
}
fn topic_cols(b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "name", 150, "Tên chủ đề")? {
        if v.is_empty() {
            return Err(bad("Tên chủ đề là bắt buộc"));
        }
        cols.push(("name", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 1000, "Mô tả")? {
        cols.push(("description", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if b.get("expert_ids").is_some() {
        cols.push(("expert_ids", json!(ids_of(b.get("expert_ids"))).to_string().into()));
    }
    if let Some(v) = opt_int(b, "sort_order") {
        cols.push(("sort_order", v.into()));
    }
    Ok(cols)
}
fn require_kb(svc: &NewsService, u: &User) -> Result<(), E> {
    if is_kb_manager(svc, u) { Ok(()) } else { Err(deny("Chỉ người quản lý Bảng tin hoặc Kho tri thức được thực hiện thao tác này")) }
}
pub async fn topic_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    require_kb(&st.news, &u)?;
    let name = req_str(&b, "name", 150, "Tên chủ đề")?;
    let mut cols = topic_cols(&b)?;
    cols.extend([("created_by", u.id.into()), ("created_at", now_str().into()), ("updated_at", now_str().into())]);
    let id = st.news.insert("news_qa_topics", cols).await?;
    st.news.audit(Some(u.id), "news.qa_topic.create", "news_qa_topic", id, &format!("Thêm chủ đề hỏi – đáp: {name}")).await;
    ok(json!({ "id": id }))
}
async fn load_topic(st: &AppState, id: i64) -> Result<Value, E> {
    topic(&st.news, Some(id)).await?.ok_or_else(|| missing("Không tìm thấy chủ đề"))
}
pub async fn topic_update(State(st): St, Mu(u): Mu, Path(tid): Path<i64>, Body(b): Body) -> R {
    require_kb(&st.news, &u)?;
    let t = load_topic(&st, tid).await?;
    let mut cols = topic_cols(&b)?;
    cols.push(("updated_at", now_str().into()));
    st.news.update("news_qa_topics", tid, cols).await?;
    st.news.audit(Some(u.id), "news.qa_topic.update", "news_qa_topic", tid, &format!("Sửa chủ đề hỏi – đáp: {}", s(&t, "name"))).await;
    ok(json!({ "ok": true }))
}
pub async fn topic_delete(State(st): St, Mu(u): Mu, Path(tid): Path<i64>) -> R {
    require_kb(&st.news, &u)?;
    let t = load_topic(&st, tid).await?;
    st.news.update("news_qa_topics", tid, vec![("deleted_at", now_str().into()), ("updated_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.qa_topic.delete", "news_qa_topic", tid, &format!("Xóa chủ đề hỏi – đáp: {}", s(&t, "name"))).await;
    ok(json!({ "ok": true }))
}
pub async fn topic_follow(State(st): St, Mu(u): Mu, Path(tid): Path<i64>, Body(b): Body) -> R {
    load_topic(&st, tid).await?;
    let (following, _) = toggle_follow(&st.news, "topic", tid, u.id, &b).await?;
    ok(json!({ "following": following }))
}

pub async fn points_me(State(st): St, u: crate::auth::AuthUser) -> R {
    let uid = u.0.id;
    let items = st.news.all("SELECT pt.*, p.title AS post_title FROM news_points pt LEFT JOIN news_posts p ON p.id = pt.post_id WHERE pt.user_id = ? ORDER BY pt.id DESC LIMIT 100", &p![uid]).await?;
    let pts = points(&st.news).await;
    ok(json!({
        "balance": balance(&st.news, uid).await?,
        "reputation": reputation(&st.news, uid).await?,
        "initial": pts.initial, "max_bounty": pts.max_bounty, "items": items
    }))
}

/// Đúc kết câu hỏi thành bài tri thức nháp.
pub async fn to_kb(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let post = load_question(&st, &u, id).await?;
    let tp = topic(&st.news, id_of(&post, "qa_topic_id")).await?;
    let experts = tp.as_ref().map(|t| parse_ids(&s(t, "expert_ids"))).unwrap_or_default();
    if !st.news.can_edit(&u, &post).await? && !experts.contains(&u.id) && !is_kb_manager(&st.news, &u) {
        return Err(deny("Chỉ tác giả câu hỏi, chuyên gia chủ đề hoặc người quản lý Kho tri thức được đánh dấu tri thức"));
    }
    // Bài trong kênh riêng không đưa ra kho chung (tránh lộ nội dung kênh).
    if id_of(&post, "channel_id").is_some() {
        return Err(bad("Câu hỏi trong kênh riêng không đưa được vào Kho tri thức chung"));
    }
    if let Some(k) = st.news.one("SELECT id FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL", &p![id_of(&post, "kb_article_id")]).await? {
        return ok(json!({ "id": k["id"], "existed": true }));
    }
    let answers = st
        .news
        .all(
            "SELECT c.id, c.body, u.full_name AS user_name, COALESCE((SELECT SUM(v.value) FROM news_answer_votes v WHERE v.comment_id = c.id), 0) AS score \
             FROM comments c JOIN users u ON u.id = c.user_id WHERE c.entity = 'news_post' AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY score DESC, c.id",
            &p![id],
        )
        .await?;
    let accepted = id_of(&post, "accepted_comment_id");
    let main = answers
        .iter()
        .find(|a| Some(i(a, "id")) == accepted)
        .or_else(|| answers.first())
        .ok_or_else(|| bad("Câu hỏi chưa có câu trả lời để đúc kết thành tri thức"))?;
    let para = |t: &str| {
        t.replace('\r', "").split("\n\n").map(str::trim).filter(|x| !x.is_empty()).map(|x| format!("<p>{}</p>", html::escape(x).replace('\n', "<br>"))).collect::<String>()
    };
    let question = Some(para(&s(&post, "body"))).filter(|x| !x.is_empty()).unwrap_or_else(|| format!("<p>{}</p>", html::escape(&s(&post, "title"))));
    let mut body = format!("<h2>Câu hỏi</h2>{question}<h2>Trả lời</h2>{}<p><i>Người trả lời: {}</i></p>", para(&s(main, "body")), html::escape(&s(main, "user_name")));
    let others: String = answers
        .iter()
        .filter(|a| i(a, "id") != i(main, "id") && i(a, "score") > 0)
        .take(3)
        .map(|a| format!("{}<p><i>{}</i></p>", para(&s(a, "body")), html::escape(&s(a, "user_name"))))
        .collect();
    if !others.is_empty() {
        body += &format!("<h3>Ý kiến khác</h3>{others}");
    }
    body += &format!("<p>Nguồn: <a href=\"#/news/{id}\">câu hỏi trên diễn đàn hỏi – đáp</a></p>");
    let body = html::sanitize(&body);
    let cat = st.news.one("SELECT id FROM news_kb_categories WHERE deleted_at IS NULL AND name = 'Hỏi – đáp' LIMIT 1", &[]).await?.map(|c| i(&c, "id"));
    let tags = kb::tag_str(&kb::norm_tags(&tp.map(|t| json!([s(&t, "name")])).unwrap_or(json!([]))));
    let t = now_str();
    let text: String = unaccent(&html::to_text(&body)).chars().take(200_000).collect();
    let aid = st
        .news
        .insert(
            "news_kb_articles",
            vec![
                ("category_id", cat.into()), ("title", s(&post, "title").into()), ("body", body.into()), ("body_text", text.into()),
                ("tags", tags.into()), ("status", "draft".into()), ("author_id", u.id.into()), ("source_post_id", id.into()),
                ("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_by", u.id.into()), ("updated_at", t.into()),
            ],
        )
        .await?;
    kb::save_version(&st.news, aid, u.id, "Đúc kết từ câu hỏi diễn đàn").await?;
    st.news.update("news_posts", id, vec![("kb_article_id", aid.into())]).await?;
    set_follow(&st.news, "kb", aid, u.id, true).await?;
    st.news.audit(Some(u.id), "news.to_kb", "news_post", id, &format!("Đánh dấu tri thức (bài tri thức nháp #{aid}): {}", s(&post, "title"))).await;
    ok(json!({ "id": aid }))
}

// ══ Bảng xếp hạng ══════════════════════════════════════════════════════════════════════════
pub async fn leaderboard(State(st): St, _u: crate::auth::AuthUser, Query(q): Q) -> R {
    let year = q.get("period").is_some_and(|p| p == "year");
    let now = now_str();
    let len: usize = if year { 4 } else { 7 };
    let key = q
        .get(if year { "year" } else { "month" })
        .filter(|k| k.len() == len && k.chars().all(|c| c.is_ascii_digit() || c == '-'))
        .cloned()
        .unwrap_or_else(|| now[..len].to_string());
    let pts = points(&st.news).await;
    let mut m: HashMap<i64, [i64; 4]> = HashMap::new(); // accepted, votes, kb, bounty
    let queries = [
        "SELECT c.user_id, COUNT(*) AS n FROM news_posts p JOIN comments c ON c.id = p.accepted_comment_id AND c.deleted_at IS NULL \
         WHERE p.type = 'question' AND p.deleted_at IS NULL AND p.channel_id IS NULL AND c.user_id <> p.author_id AND substr(COALESCE(p.accepted_at, p.resolved_at), 1, ?) = ? GROUP BY c.user_id",
        "SELECT c.user_id, SUM(v.value) AS n FROM news_answer_votes v JOIN comments c ON c.id = v.comment_id AND c.deleted_at IS NULL \
         JOIN news_posts p ON p.id = c.entity_id AND c.entity = 'news_post' AND p.deleted_at IS NULL \
         WHERE v.user_id <> c.user_id AND substr(v.created_at, 1, ?) = ? GROUP BY c.user_id",
        "SELECT author_id AS user_id, COUNT(*) AS n FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published' AND substr(published_at, 1, ?) = ? GROUP BY author_id",
        "SELECT user_id, SUM(delta) AS n FROM news_points WHERE reason IN ('bounty_award', 'bounty_revoke') AND substr(created_at, 1, ?) = ? GROUP BY user_id",
    ];
    for (n, sql) in queries.iter().enumerate() {
        for r in st.news.all(sql, &p![len as i64, key.clone()]).await? {
            m.entry(i(&r, "user_id")).or_default()[n] = i(&r, "n");
        }
    }
    let mut items = vec![];
    for (uid, [acc, votes, kbs, bounty]) in m {
        let score = acc * pts.accepted + votes.max(0) * pts.vote + kbs * pts.kb + bounty.max(0);
        if score <= 0 {
            continue;
        }
        let Some(mut row) = st
            .news
            .one("SELECT u.id, u.full_name, u.avatar_color, u.title, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?", &p![uid])
            .await?
        else {
            continue;
        };
        for (k, v) in [("user_id", uid), ("accepted", acc), ("votes", votes), ("kb", kbs), ("bounty", bounty), ("score", score)] {
            row[k] = json!(v);
        }
        items.push(row);
    }
    items.sort_by_key(|x| (-i(x, "score"), -i(x, "accepted"), unaccent(&s(x, "full_name"))));
    items.truncate(100);
    for (n, x) in items.iter_mut().enumerate() {
        x["rank"] = json!(n + 1);
    }
    ok(json!({ "period": if year { "year" } else { "month" }, "key": key, "weights": pts.json(), "items": items }))
}

// ══ Excel nhiều sheet ══════════════════════════════════════════════════════════════════════
pub struct Sheet {
    name: String,
    cols: Vec<(&'static str, u16)>,
    rows: Vec<Vec<Value>>,
}
impl Sheet {
    pub fn new(name: &str, cols: &[(&'static str, u16)], rows: Vec<Vec<Value>>) -> Self {
        Self { name: name.into(), cols: cols.to_vec(), rows }
    }
}
/// Chuỗi luôn ghi dạng văn bản (không bao giờ thành công thức).
fn build_xlsx(sheets: &[Sheet]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    use rust_xlsxwriter::{Format, Workbook};
    let mut wb = Workbook::new();
    let bold = Format::new().set_bold();
    for sh in sheets {
        let ws = wb.add_worksheet();
        ws.set_name(&sh.name)?;
        for (c, (h, w)) in sh.cols.iter().enumerate() {
            ws.write_with_format(0, c as u16, *h, &bold)?;
            ws.set_column_width(c as u16, *w)?;
        }
        for (r, row) in sh.rows.iter().enumerate() {
            for (c, v) in row.iter().enumerate() {
                let (r, c) = (r as u32 + 1, c as u16);
                match v {
                    Value::Number(n) => {
                        ws.write_number(r, c, n.as_f64().unwrap_or(0.0))?;
                    }
                    Value::String(x) => {
                        ws.write_string(r, c, x.as_str())?;
                    }
                    _ => {}
                }
            }
        }
    }
    wb.save_to_buffer()
}
pub fn xlsx_response(name: &str, sheets: &[Sheet]) -> Result<Response, E> {
    let buf = build_xlsx(sheets).map_err(|e| {
        tracing::error!("news: lỗi dựng Excel: {e}");
        E(axum::http::StatusCode::INTERNAL_SERVER_ERROR, "không tạo được tệp Excel".into())
    })?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")),
        ],
        buf,
    )
        .into_response())
}

// ══ Báo cáo tương tác ══════════════════════════════════════════════════════════════════════
struct Report {
    data: Value,
    rows: Vec<Value>,
}
fn aggregate(rows: &[Value], key: impl Fn(&Value) -> String) -> Vec<Value> {
    let mut m: std::collections::BTreeMap<String, [i64; 5]> = Default::default();
    for r in rows {
        let a = m.entry(key(r)).or_default();
        for (n, v) in [1, i(r, "view_count"), i(r, "viewers"), i(r, "likes"), i(r, "comments")].into_iter().enumerate() {
            a[n] += v;
        }
    }
    m.into_iter().map(|(k, [posts, views, viewers, likes, comments])| json!({ "key": k, "posts": posts, "views": views, "viewers": viewers, "likes": likes, "comments": comments })).collect()
}
async fn report_data(svc: &NewsService, q: &HashMap<String, String>) -> Result<Report, E> {
    let today = now_str()[..10].to_string();
    let date = |k: &str, d: String| q.get(k).filter(|v| v.len() == 10 && datetime(v, "Ngày").is_ok()).cloned().unwrap_or(d);
    let from = date("from", format!("{}-01-01", &today[..4]));
    let to = date("to", today.clone());
    let mut w = String::from("p.deleted_at IS NULL AND p.status = 'published' AND p.channel_id IS NULL AND p.publish_at >= ? AND p.publish_at <= ?");
    let mut ps = p![format!("{from} 00:00:00"), format!("{to} 23:59:59")];
    if let Some(c) = q.get("category_id").and_then(|x| x.parse::<i64>().ok()) {
        w += " AND p.category_id = ?";
        ps.push(P::I(c));
    }
    if let Some(t) = q.get("type").filter(|t| TYPES.iter().any(|x| x.0 == t.as_str())) {
        w += " AND p.type = ?";
        ps.push(t.into());
    }
    let mut rows = svc
        .all(
            &format!(
                "SELECT p.id, p.title, p.type, p.publish_at, p.view_count, p.important, c.name AS category_name, u.full_name AS author_name, d.name AS department_name, \
                   (SELECT COUNT(*) FROM news_views v WHERE v.post_id = p.id AND v.user_id <> p.author_id) AS viewers, \
                   (SELECT COUNT(*) FROM news_likes l WHERE l.post_id = p.id) AS likes, \
                   (SELECT COUNT(*) FROM comments cm WHERE cm.entity = 'news_post' AND cm.entity_id = p.id AND cm.deleted_at IS NULL) AS comments, \
                   (SELECT COUNT(*) FROM news_saved s WHERE s.post_id = p.id) AS saves \
                 FROM news_posts p LEFT JOIN news_categories c ON c.id = p.category_id LEFT JOIN users u ON u.id = p.author_id \
                 LEFT JOIN departments d ON d.id = u.department_id WHERE {w} ORDER BY p.publish_at DESC"
            ),
            &ps,
        )
        .await?;
    for r in &mut rows {
        r["score"] = json!(i(r, "viewers") + 3 * i(r, "likes") + 5 * i(r, "comments") + 2 * i(r, "saves"));
        r["type_name"] = json!(type_name(&s(r, "type")));
    }
    let by_day = matches!((inside::parse_date(&from), inside::parse_date(&to)), (Some(a), Some(b)) if (b - a).whole_days() < 62);
    let mut by_cat = aggregate(&rows, |r| Some(s(r, "category_name")).filter(|x| !x.is_empty()).unwrap_or_else(|| "(Không chuyên mục)".into()));
    by_cat.sort_by_key(|x| -i(x, "views"));
    let by_time = aggregate(&rows, |r| s(r, "publish_at").chars().take(if by_day { 10 } else { 7 }).collect());
    let mut by_type = aggregate(&rows, |r| s(r, "type_name"));
    by_type.sort_by_key(|x| -i(x, "posts"));
    let total = |k: &str| rows.iter().map(|r| i(r, k)).sum::<i64>();
    let totals = json!({ "posts": rows.len(), "views": total("view_count"), "viewers": total("viewers"), "likes": total("likes"), "comments": total("comments") });
    let mut featured = rows.clone();
    featured.sort_by_key(|x| -i(x, "score"));
    featured.truncate(5);
    let data = json!({
        "from": from, "to": to, "group": if by_day { "day" } else { "month" }, "totals": totals,
        "byCategory": by_cat, "byTime": by_time, "byType": by_type, "featured": featured,
    });
    Ok(Report { data, rows })
}
pub async fn report(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    if !can_report(&st.news, &u.0) {
        return Err(deny("Bạn không có quyền xem báo cáo tương tác Bảng tin"));
    }
    let Report { mut data, rows } = report_data(&st.news, &q).await?;
    let (page, size, offset) = posts::page_of(&q, 20, 200);
    data["total"] = json!(rows.len());
    data["rows"] = json!(rows.into_iter().skip(offset as usize).take(size as usize).collect::<Vec<_>>());
    data["page"] = json!(page);
    data["size"] = json!(size);
    ok(data)
}
pub async fn report_export(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> Result<Response, E> {
    let u = u.0;
    if !can_report(&st.news, &u) {
        return Err(deny("Bạn không có quyền xuất báo cáo tương tác Bảng tin"));
    }
    let Report { data, rows } = report_data(&st.news, &q).await?;
    let pick = |list: &[Value], keys: &[&str]| -> Vec<Vec<Value>> { list.iter().map(|r| keys.iter().map(|k| r[*k].clone()).collect()).collect() };
    let arr = |k: &str| data[k].as_array().cloned().unwrap_or_default();
    let agg_keys = ["key", "posts", "views", "viewers", "likes", "comments"];
    let agg = |name: &str, head: &'static str, k: &str| {
        Sheet::new(name, &[(head, 30), ("Số bài", 12), ("Lượt mở", 12), ("Người xem", 12), ("Lượt thích", 12), ("Bình luận", 12)], pick(&arr(k), &agg_keys))
    };
    let day = s(&data, "group") == "day";
    let sheets = [
        Sheet::new(
            "Theo bài viết",
            &[("Mã", 8), ("Tiêu đề", 50), ("Loại", 14), ("Chuyên mục", 22), ("Người đăng", 24), ("Phòng", 26), ("Ngày đăng", 20), ("Lượt mở", 12), ("Người xem", 12), ("Lượt thích", 12), ("Bình luận", 12), ("Lượt lưu", 12), ("Điểm nổi bật", 12)],
            pick(&rows, &["id", "title", "type_name", "category_name", "author_name", "department_name", "publish_at", "view_count", "viewers", "likes", "comments", "saves", "score"]),
        ),
        agg("Theo chuyên mục", "Chuyên mục", "byCategory"),
        agg(if day { "Theo ngày" } else { "Theo tháng" }, if day { "Ngày" } else { "Tháng" }, "byTime"),
        agg("Theo loại bài", "Loại bài", "byType"),
        Sheet::new(
            "Bài nổi bật",
            &[("Tiêu đề", 50), ("Chuyên mục", 22), ("Người xem", 12), ("Lượt thích", 12), ("Bình luận", 12), ("Điểm nổi bật", 12)],
            pick(&arr("featured"), &["title", "category_name", "viewers", "likes", "comments", "score"]),
        ),
    ];
    let (from, to) = (s(&data, "from"), s(&data, "to"));
    st.news.audit(Some(u.id), "news.report.export", "news", 0, &format!("Xuất báo cáo tương tác Bảng tin từ {from} đến {to}")).await;
    xlsx_response(&format!("bao-cao-tuong-tac-bang-tin_{from}_{to}.xlsx"), &sheets)
}

// ══ Trang Đơn vị ═══════════════════════════════════════════════════════════════════════════
fn page_key(k: &str) -> Result<usize, E> {
    PAGE_KEYS.iter().position(|x| x.0 == k).ok_or_else(|| missing("Không tìm thấy trang"))
}
pub async fn pages(State(st): St, u: crate::auth::AuthUser) -> R {
    let rows = st
        .news
        .all("SELECT n.key, n.title, n.updated_at, n.updated_by, n.sort_order, COALESCE(u.full_name, '') AS updated_by_name FROM news_pages n LEFT JOIN users u ON u.id = n.updated_by ORDER BY n.sort_order, n.key", &[])
        .await?;
    ok(json!({ "items": rows, "can_edit": u.0.can(PERM_PAGES) }))
}
pub async fn page_get(State(st): St, u: crate::auth::AuthUser, Path(key): Path<String>) -> R {
    page_key(&key)?;
    let mut pg = st.news.one("SELECT * FROM news_pages WHERE key = ?", &p![&key]).await?.ok_or_else(|| missing("Không tìm thấy trang"))?;
    pg["body"] = json!(html::sanitize(&s(&pg, "body")));
    pg["updated_by_name"] = match id_of(&pg, "updated_by") {
        Some(x) => json!(st.news.name_of(x).await),
        None => json!(""),
    };
    pg["can_edit"] = json!(u.0.can(PERM_PAGES));
    ok(pg)
}
pub async fn page_save(State(st): St, Mu(u): Mu, Path(key): Path<String>, Body(b): Body) -> R {
    let order = page_key(&key)? as i64;
    if !u.can(PERM_PAGES) {
        return Err(deny("Bạn không có quyền sửa trang Đơn vị"));
    }
    let title = req_str(&b, "title", 200, "Tiêu đề")?;
    let body = html::sanitize(&s(&b, "body"));
    let t = now_str();
    st.news
        .run(
            "INSERT INTO news_pages (key, title, body, sort_order, updated_by, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET title = excluded.title, body = excluded.body, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            &p![&key, title.clone(), body, order, u.id, t.clone(), t],
        )
        .await?;
    st.news.audit(Some(u.id), "news.page.update", "news_page", 0, &format!("Cập nhật trang Đơn vị: {title}")).await;
    ok(json!({ "ok": true }))
}

// ══ Thùng rác ══════════════════════════════════════════════════════════════════════════════
fn table_of(kind: &str) -> &'static str {
    match kind {
        "kb" => "news_kb_articles",
        "lib" => "news_library",
        _ => "news_posts",
    }
}
async fn purge(svc: &NewsService, kind: &str, id: i64, uid: Option<i64>) -> Result<(), sqlx::Error> {
    let t = now_str();
    let mut tx = svc.pg.begin_with("BEGIN IMMEDIATE").await?;
    let entity = match kind {
        "post" => {
            db::exec(&mut tx, "DELETE FROM news_answer_votes WHERE comment_id IN (SELECT id FROM comments WHERE entity = 'news_post' AND entity_id = ?)", &p![id]).await?;
            for tb in ["news_post_depts", "news_post_users", "news_post_roles", "news_reads", "news_likes", "news_views", "news_saved", "news_stars",
                "news_idea_history", "news_review_history", "news_poll_votes", "news_poll_options", "news_polls", "news_event_rsvps", "news_events"]
            {
                db::exec(&mut tx, &format!("DELETE FROM {tb} WHERE post_id = ?"), &p![id]).await?;
            }
            db::exec(&mut tx, "DELETE FROM news_follows WHERE target_type = 'post' AND target_id = ?", &p![id]).await?;
            "news_post"
        }
        "kb" => {
            db::exec(&mut tx, "DELETE FROM news_kb_versions WHERE article_id = ?", &p![id]).await?;
            db::exec(&mut tx, "DELETE FROM news_kb_review_history WHERE article_id = ?", &p![id]).await?;
            db::exec(&mut tx, "DELETE FROM news_follows WHERE target_type = 'kb' AND target_id = ?", &p![id]).await?;
            db::exec(&mut tx, "UPDATE news_posts SET kb_article_id = NULL WHERE kb_article_id = ?", &p![id]).await?;
            "news_kb"
        }
        _ => "news_lib",
    };
    db::exec(&mut tx, "UPDATE comments SET deleted_at = COALESCE(deleted_at, ?) WHERE entity = ? AND entity_id = ?", &p![t.clone(), entity, id]).await?;
    db::exec(&mut tx, "UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL", &p![t, uid, entity, id]).await?;
    db::exec(&mut tx, &format!("DELETE FROM {} WHERE id = ?", table_of(kind)), &p![id]).await?;
    tx.commit().await
}
pub async fn purge_expired(svc: &NewsService) -> Result<(), sqlx::Error> {
    let mut n = 0;
    for kind in ["post", "kb", "lib"] {
        let sql = format!("SELECT id FROM {} WHERE deleted_at IS NOT NULL AND deleted_at < datetime('now', '+7 hours', '-30 days')", table_of(kind));
        for id in svc.ids(&sql, &[]).await? {
            purge(svc, kind, id, None).await?;
            n += 1;
        }
    }
    if n > 0 {
        svc.audit(None, "news.auto_purge", "news", 0, &format!("Tự động xóa vĩnh viễn {n} mục quá {TRASH_DAYS} ngày trong thùng rác Bảng tin")).await;
    }
    Ok(())
}

/// Mục trong thùng rác mà người này được thấy.
async fn trash_items(svc: &NewsService, u: &User) -> Result<Vec<Value>, E> {
    let manager = svc.is_manager(u) || u.is_admin;
    let kbm = is_kb_manager(svc, u);
    let days = format!("max(0, {TRASH_DAYS} - CAST(julianday('now', '+7 hours') - julianday(x.deleted_at) AS INTEGER)) AS days_left");
    let mut out = vec![];
    let posts = svc
        .all(
            &format!(
                "SELECT 'post' AS kind, x.id, x.title, x.type, x.author_id, x.channel_id, x.deleted_at, x.deleted_by, d.full_name AS deleted_by_name, a.full_name AS author_name, {days} \
                 FROM news_posts x LEFT JOIN users d ON d.id = x.deleted_by LEFT JOIN users a ON a.id = x.author_id WHERE x.deleted_at IS NOT NULL"
            ),
            &[],
        )
        .await?;
    for mut r in posts {
        let own = i(&r, "author_id") == u.id || i(&r, "deleted_by") == u.id;
        let by_role = manager
            && match id_of(&r, "channel_id") {
                Some(c) => svc.is_member(c, u.id).await?,
                None => true,
            };
        if own || by_role {
            r["type_name"] = json!(type_name(&s(&r, "type")));
            out.push(r);
        }
    }
    let kbs = svc
        .all(
            &format!(
                "SELECT 'kb' AS kind, x.id, x.title, x.author_id, x.deleted_at, x.deleted_by, d.full_name AS deleted_by_name, a.full_name AS author_name, {days} \
                 FROM news_kb_articles x LEFT JOIN users d ON d.id = x.deleted_by LEFT JOIN users a ON a.id = x.author_id WHERE x.deleted_at IS NOT NULL"
            ),
            &[],
        )
        .await?;
    for mut r in kbs {
        if kbm || i(&r, "author_id") == u.id || i(&r, "deleted_by") == u.id {
            r["type_name"] = json!("Bài tri thức");
            out.push(r);
        }
    }
    if kbm {
        let libs = svc
            .all(
                &format!(
                    "SELECT 'lib' AS kind, x.id, x.title, x.deleted_at, d.full_name AS deleted_by_name, a.full_name AS author_name, {days} \
                     FROM news_library x LEFT JOIN users d ON d.id = x.deleted_by LEFT JOIN users a ON a.id = x.created_by WHERE x.deleted_at IS NOT NULL"
                ),
                &[],
            )
            .await?;
        for mut r in libs {
            r["type_name"] = json!("Tài liệu thư viện");
            out.push(r);
        }
    }
    out.sort_by_key(|r| std::cmp::Reverse(s(r, "deleted_at")));
    Ok(out)
}
pub async fn trash(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(json!({ "items": trash_items(&st.news, &u.0).await?, "trash_days": TRASH_DAYS }))
}
async fn find_trash(st: &AppState, u: &User, kind: &str, id: i64) -> Result<Value, E> {
    trash_items(&st.news, u)
        .await?
        .into_iter()
        .find(|x| s(x, "kind") == kind && i(x, "id") == id)
        .ok_or_else(|| missing("Không tìm thấy mục trong thùng rác hoặc bạn không có quyền"))
}
async fn restore(st: &AppState, u: &User, kind: &str, id: i64) -> R {
    let it = find_trash(st, u, kind, id).await?;
    let sql = format!("UPDATE {} SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?", table_of(kind));
    st.news.run(&sql, &p![now_str(), id]).await?;
    st.news.audit(Some(u.id), "news.trash.restore", &format!("news_{kind}"), id, &format!("Khôi phục từ thùng rác: {}", s(&it, "title"))).await;
    ok(json!({ "ok": true }))
}
async fn destroy(st: &AppState, u: &User, kind: &str, id: i64) -> R {
    let it = find_trash(st, u, kind, id).await?;
    purge(&st.news, kind, id, Some(u.id)).await?;
    st.news.audit(Some(u.id), "news.trash.purge", &format!("news_{kind}"), id, &format!("Xóa vĩnh viễn: {}", s(&it, "title"))).await;
    ok(json!({ "ok": true }))
}
pub async fn trash_restore(State(st): St, Mu(u): Mu, Path((kind, id)): Path<(String, i64)>) -> R {
    restore(&st, &u, &kind, id).await
}
pub async fn trash_purge(State(st): St, Mu(u): Mu, Path((kind, id)): Path<(String, i64)>) -> R {
    destroy(&st, &u, &kind, id).await
}
pub async fn post_restore(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    restore(&st, &u, "post", id).await
}
pub async fn post_purge(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    destroy(&st, &u, "post", id).await
}

// ══ Quà và đổi điểm lấy quà ══════════════════════════════════════════════════
// Điểm tiêu được trừ NGAY lúc đăng ký đổi, không đợi duyệt — để không ai đổi vượt số điểm
// mình có bằng cách bấm nhiều lần. Từ chối hoặc tự rút thì hoàn điểm và trả lại suất.

const CLAIM_STATUS: [(&str, &str); 4] = [
    ("pending", "Chờ duyệt"),
    ("approved", "Đã duyệt"),
    ("given", "Đã trao"),
    ("rejected", "Từ chối"),
];

fn reward_cols(b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "name", 150, "Tên quà")? {
        cols.push(("name", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 1000, "Mô tả quà")? {
        cols.push(("description", v.into()));
    }
    if let Some(v) = opt_int(b, "cost") {
        if !(1..=1_000_000).contains(&v) {
            return Err(bad("Số điểm đổi quà phải từ 1 đến 1.000.000"));
        }
        cols.push(("cost", v.into()));
    }
    // stock = null nghĩa là không giới hạn số suất.
    if b.get("stock").is_some() {
        match b["stock"].as_i64() {
            None if b["stock"].is_null() => cols.push(("stock", P::N)),
            Some(v) if (0..=1_000_000).contains(&v) => cols.push(("stock", v.into())),
            _ => return Err(bad("Số suất phải từ 0 đến 1.000.000, hoặc để trống nếu không giới hạn")),
        }
    }
    if let Some(v) = b.get("active").and_then(Value::as_bool) {
        cols.push(("active", (v as i64).into()));
    }
    Ok(cols)
}

pub async fn rewards(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let quan_ly = st.news.is_manager(&u.0);
    // Người thường chỉ thấy quà đang mở; người quản lý thấy cả quà đã tắt để sửa.
    let loc = if quan_ly && q.get("all").map(String::as_str) == Some("1") { "" } else { " AND active = 1" };
    let rows = st
        .news
        .all(&format!("SELECT * FROM news_rewards WHERE deleted_at IS NULL{loc} ORDER BY cost, id"), &[])
        .await?;
    ok(json!({
        "rewards": rows,
        "balance": balance(&st.news, u.0.id).await?,
        "reputation": reputation(&st.news, u.0.id).await?,
        "can_manage": quan_ly,
    }))
}

pub async fn reward_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    if !st.news.is_manager(&u) {
        return Err(deny("Chỉ người quản lý Bảng tin được thêm quà"));
    }
    let name = req_str(&b, "name", 150, "Tên quà")?;
    if opt_int(&b, "cost").is_none() {
        return Err(bad("Thiếu số điểm đổi quà"));
    }
    let mut cols = reward_cols(&b)?;
    cols.extend([("created_by", u.id.into()), ("created_at", now_str().into()), ("updated_at", now_str().into())]);
    let id = st.news.insert("news_rewards", cols).await?;
    st.news.audit(Some(u.id), "news.reward.create", "news_reward", id, &format!("Thêm quà đổi điểm: {name}")).await;
    ok(json!({ "id": id }))
}

async fn load_reward(st: &AppState, id: i64) -> Result<Value, E> {
    st.news
        .one("SELECT * FROM news_rewards WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await?
        .ok_or_else(|| missing("Không tìm thấy quà"))
}

pub async fn reward_update(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    if !st.news.is_manager(&u) {
        return Err(deny("Chỉ người quản lý Bảng tin được sửa quà"));
    }
    let r = load_reward(&st, id).await?;
    let mut cols = reward_cols(&b)?;
    cols.push(("updated_at", now_str().into()));
    st.news.update("news_rewards", id, cols).await?;
    st.news.audit(Some(u.id), "news.reward.update", "news_reward", id, &format!("Sửa quà đổi điểm: {}", s(&r, "name"))).await;
    ok(json!({ "ok": true }))
}

pub async fn reward_delete(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    if !st.news.is_manager(&u) {
        return Err(deny("Chỉ người quản lý Bảng tin được xóa quà"));
    }
    let r = load_reward(&st, id).await?;
    // Còn đơn chờ duyệt thì xóa quà là mất dấu điểm đã trừ của người ta.
    if st.news.exists("SELECT 1 FROM news_reward_claims WHERE reward_id = ? AND status = 'pending'", &p![id]).await? {
        return Err(bad("Quà này còn đơn đổi chờ duyệt. Hãy xử lý hết các đơn đó trước, hoặc tắt quà thay vì xóa."));
    }
    st.news.update("news_rewards", id, vec![("deleted_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.reward.delete", "news_reward", id, &format!("Xóa quà đổi điểm: {}", s(&r, "name"))).await;
    ok(json!({ "ok": true }))
}

pub async fn reward_redeem(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let r = load_reward(&st, id).await?;
    if i(&r, "active") == 0 {
        return Err(bad("Quà này đang tạm ngừng đổi"));
    }
    let cost = i(&r, "cost");
    let con = balance(&st.news, u.id).await?;
    if con < cost {
        return Err(bad(format!("Bạn còn {con} điểm, chưa đủ {cost} điểm để đổi “{}”", s(&r, "name"))));
    }
    if let Some(suat) = r.get("stock").and_then(Value::as_i64) {
        if suat <= 0 {
            return Err(bad("Quà này đã hết suất"));
        }
        st.news.update("news_rewards", id, vec![("stock", (suat - 1).into()), ("updated_at", now_str().into())]).await?;
    }
    let note = opt_str(&b, "note", 300, "Ghi chú")?;
    let cid = st
        .news
        .insert(
            "news_reward_claims",
            vec![
                ("reward_id", id.into()),
                ("user_id", u.id.into()),
                ("cost", cost.into()),
                ("status", "pending".into()),
                ("note", note.clone().into()),
                ("created_at", now_str().into()),
            ],
        )
        .await?;
    ledger(&st.news, u.id, -cost, "reward_redeem", None, &format!("Đổi quà: {}", s(&r, "name"))).await?;
    st.news.audit(Some(u.id), "news.reward.redeem", "news_reward", id, &format!("Đổi {cost} điểm lấy quà: {}", s(&r, "name"))).await;
    ok(json!({ "id": cid, "balance": balance(&st.news, u.id).await?, "reputation": reputation(&st.news, u.id).await? }))
}

const CLAIM_SQL: &str = "SELECT c.*, r.name AS reward_name, u.full_name AS user_name FROM news_reward_claims c \
     LEFT JOIN news_rewards r ON r.id = c.reward_id LEFT JOIN users u ON u.id = c.user_id";

pub async fn reward_claims(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let quan_ly = st.news.is_manager(&u.0);
    let tat_ca = quan_ly && q.get("all").map(String::as_str) == Some("1");
    let (loc, ps) = if tat_ca { (String::new(), vec![]) } else { (" WHERE c.user_id = ?".to_string(), p![u.0.id]) };
    let rows = st.news.all(&format!("{CLAIM_SQL}{loc} ORDER BY c.id DESC LIMIT 200"), &ps).await?;
    ok(json!({ "claims": rows, "statuses": kv_list(&CLAIM_STATUS), "can_manage": quan_ly }))
}

fn kv_list(items: &[(&str, &str)]) -> Value {
    json!(items.iter().map(|(k, v)| json!({ "code": k, "label": v })).collect::<Vec<_>>())
}

/// Duyệt / từ chối / đánh dấu đã trao, hoặc chính người đổi tự rút đơn.
pub async fn reward_claim_decide(State(st): St, Mu(u): Mu, Path(cid): Path<i64>, Body(b): Body) -> R {
    let Some(c) = st.news.one("SELECT * FROM news_reward_claims WHERE id = ?", &p![cid]).await? else {
        return Err(missing("Không tìm thấy đơn đổi quà"));
    };
    let moi = b.get("status").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if !CLAIM_STATUS.iter().any(|(k, _)| *k == moi) {
        return Err(bad("Trạng thái đơn đổi quà không hợp lệ"));
    }
    let cu = s(&c, "status");
    let la_chu = i(&c, "user_id") == u.id;
    let quan_ly = st.news.is_manager(&u);
    // Người đổi chỉ được tự rút đơn của mình khi còn chờ duyệt; mọi quyết định khác là của người quản lý.
    if !quan_ly && !(la_chu && moi == "rejected" && cu == "pending") {
        return Err(deny("Chỉ người quản lý Bảng tin được xử lý đơn đổi quà"));
    }
    if cu == moi {
        return ok(json!({ "ok": true }));
    }
    if cu == "rejected" {
        return Err(bad("Đơn đã bị từ chối và đã hoàn điểm, không mở lại được. Hãy đổi lại nếu cần."));
    }
    if cu == "given" {
        return Err(bad("Đơn đã trao quà, không đổi trạng thái được nữa"));
    }
    if moi == "rejected" {
        // Hoàn điểm và trả lại suất.
        let ten = s(&c, "reward_name");
        ledger(&st.news, i(&c, "user_id"), i(&c, "cost"), "reward_refund", None, &format!("Hoàn điểm do không đổi được quà: {ten}")).await?;
        if let Some(r) = st.news.one("SELECT * FROM news_rewards WHERE id = ?", &p![i(&c, "reward_id")]).await? {
            if let Some(suat) = r.get("stock").and_then(Value::as_i64) {
                st.news.update("news_rewards", i(&r, "id"), vec![("stock", (suat + 1).into())]).await?;
            }
        }
    }
    st.news
        .update(
            "news_reward_claims",
            cid,
            vec![("status", moi.clone().into()), ("decided_by", u.id.into()), ("decided_at", now_str().into())],
        )
        .await?;
    let nhan = CLAIM_STATUS.iter().find(|(k, _)| *k == moi).map(|(_, v)| *v).unwrap_or("");
    st.news.audit(Some(u.id), "news.reward.claim", "news_reward_claim", cid, &format!("Đơn đổi quà: {nhan}")).await;
    if !la_chu {
        st.news
            .notify(
                &[i(&c, "user_id")],
                "news.reward",
                &format!("Đơn đổi quà “{}”: {nhan}", s(&c, "reward_name")),
                None,
                "/bang-tin/qua",
                ("news_reward_claim", cid),
                Some(u.id),
            )
            .await;
    }
    ok(json!({ "ok": true, "status": moi }))
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// DÒNG 611 — TRANG "CHÀO ĐÓN" THÀNH VIÊN MỚI
//
// Trước đây chỉ có khối nhỏ "Thành viên mới" ở cột bên phải bản tin: thấy tên, không làm được gì.
// Trang chào đón gộp ba thứ vào một chỗ: lời chào của cơ quan (trang `welcome` do HC-TH soạn),
// danh sách người mới vào kèm phòng/chức vụ/ngày vào, và LỜI CHÀO của đồng nghiệp gửi tới từng người.
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/// Mỗi lời chào dài tối đa bấy nhiêu: đây là lời chào, không phải bài viết.
const TOI_DA_LOI_CHAO: usize = 500;

/// `GET /api/news/welcome?days=30` — trang Chào đón.
pub async fn welcome(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let user = u.0;
    // 180 ngày là trần: quá nửa năm thì không còn là "thành viên mới" nữa.
    let days = q.get("days").and_then(|x| x.parse::<i64>().ok()).unwrap_or(30).clamp(1, 180);
    let page = st.news.one("SELECT key, title, body, updated_at FROM news_pages WHERE key = 'welcome'", &[]).await?.map(|mut pg| {
        pg["body"] = json!(html::sanitize(&s(&pg, "body")));
        pg
    });
    let members = st
        .news
        .all(
            &format!(
                "SELECT u.id AS user_id, u.full_name, u.avatar_color, u.title, u.email, d.name AS department_name, \
                        substr(u.created_at, 1, 10) AS joined_on, \
                        CAST(julianday('now', '+7 hours') - julianday(substr(u.created_at, 1, 10)) AS INTEGER) AS days_in, \
                        (SELECT COUNT(*) FROM news_welcome_greets g WHERE g.user_id = u.id) AS greet_count, \
                        (SELECT COUNT(*) FROM news_welcome_greets g WHERE g.user_id = u.id AND g.by_user_id = ?) AS greeted_by_me \
                 FROM users u LEFT JOIN departments d ON d.id = u.department_id \
                 WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' \
                   AND u.created_at >= datetime('now', '+7 hours', '-{days} days') \
                 ORDER BY u.created_at DESC, u.id DESC"
            ),
            &p![user.id],
        )
        .await?;
    ok(json!({
        "page": page, "days": days,
        "members": members, "total": members.len(),
        "can_edit_page": user.can(PERM_PAGES),
    }))
}

/// `GET /api/news/welcome/{uid}/greets` — các lời chào đã gửi cho một thành viên mới.
pub async fn greets(State(st): St, u: crate::auth::AuthUser, Path(uid): Path<i64>) -> R {
    let _ = u;
    let rows = st
        .news
        .all(
            "SELECT g.id, g.message, g.created_at, g.by_user_id, COALESCE(b.full_name, '') AS by_name, b.avatar_color AS by_avatar_color \
             FROM news_welcome_greets g LEFT JOIN users b ON b.id = g.by_user_id WHERE g.user_id = ? ORDER BY g.id DESC",
            &p![uid],
        )
        .await?;
    ok(json!({ "items": rows, "total": rows.len() }))
}

/// `POST /api/news/welcome/{uid}/greet` — gửi lời chào tới một thành viên mới.
pub async fn greet(State(st): St, Mu(u): Mu, Path(uid): Path<i64>, Body(b): Body) -> R {
    if uid == u.id {
        return Err(deny("Không tự gửi lời chào cho chính mình"));
    }
    // Chỉ chào được người ĐANG là thành viên mới (trong 180 ngày): ngoài khoảng đó thì lời chào
    // không còn nghĩa gì, mà lại thành đường gửi thông báo tới bất kỳ ai.
    let _nguoi = st
        .news
        .one(
            "SELECT id, full_name FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active' \
               AND created_at >= datetime('now', '+7 hours', '-180 days')",
            &p![uid],
        )
        .await?
        .ok_or_else(|| missing("Không tìm thấy thành viên mới này"))?;
    let msg = req_str(&b, "message", TOI_DA_LOI_CHAO, "Lời chào")?;
    let t = now_str();
    let (_, n) = st
        .news
        .run(
            "INSERT OR IGNORE INTO news_welcome_greets (user_id, by_user_id, message, created_at) VALUES (?, ?, ?, ?)",
            &p![uid, u.id, &msg, t],
        )
        .await?;
    if n == 0 {
        return Err(deny("Bạn đã gửi lời chào cho người này rồi"));
    }
    st.news
        .notify(
            &[uid],
            "news.welcome",
            &format!("{} gửi lời chào mừng bạn", st.news.name_of(u.id).await),
            Some(&msg),
            "/bang-tin/chao-don",
            ("news_welcome", uid),
            Some(u.id),
        )
        .await;
    ok(json!({ "ok": true }))
}

/// `DELETE /api/news/welcome/{uid}/greet` — rút lại lời chào của chính mình (gõ nhầm thì sửa được).
pub async fn greet_delete(State(st): St, Mu(u): Mu, Path(uid): Path<i64>) -> R {
    let (_, n) = st.news.run("DELETE FROM news_welcome_greets WHERE user_id = ? AND by_user_id = ?", &p![uid, u.id]).await?;
    if n == 0 {
        return Err(missing("Bạn chưa gửi lời chào cho người này"));
    }
    ok(json!({ "ok": true }))
}
