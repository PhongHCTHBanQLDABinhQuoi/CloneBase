//! VĂN BẢN ĐẾN — khớp `server/modules/docs/routes-incoming.js`.
//!
//! Công việc liên kết khi chỉ đạo/giao cá nhân: tạo thật qua `crate::tasks::TaskService`.
//! CHƯA port: tệp đính kèm, thông báo, CSV.

use super::db::{self, p, P};
use super::*;
use crate::auth::{forbid_unless, AuthUser};
use axum::extract::{Path, Query, State};
use axum::routing::{get, post};
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;

const OPEN: &str = "('registered','pending_direction','processing')";

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/incoming", get(list).post(create))
        .route("/api/docs/incoming/counts", get(counts))
        .route("/api/docs/incoming/issuers", get(issuers))
        .route("/api/docs/incoming/next-number", get(next_number))
        .route("/api/docs/incoming/options", get(options))
        .route("/api/docs/incoming/{id}", get(detail).put(update_doc).delete(remove))
        .route("/api/docs/incoming/{id}/viewers", post(viewers))
        .route("/api/docs/incoming/{id}/submit", post(submit))
        .route("/api/docs/incoming/{id}/direct", post(direct))
        .route("/api/docs/incoming/{id}/forward", post(forward))
        .route("/api/docs/incoming/{id}/opinion", post(opinion))
        .route("/api/docs/incoming/{id}/complete", post(complete))
        .route("/api/docs/incoming/{id}/reopen", post(reopen))
        .route("/api/docs/incoming/{id}/archive", post(archive))
}

fn is_secret(d: &Value) -> bool {
    !matches!(db::s(d, "secrecy").as_str(), "" | "normal")
}

/// Mô tả của công việc tự sinh khi lãnh đạo chỉ đạo, phân công xử lý văn bản đến (hàm thuần).
/// Công việc hiển thị theo quy tắc của phân hệ Công việc (quản trị đọc được) nên với văn bản MẬT mô tả CHỈ ghi
/// số đến — không cơ quan ban hành, ký hiệu, trích yếu hay nguyên văn ý kiến chỉ đạo. Khớp `routes-incoming.js`.
fn task_description(d: &Value, leader_name: &str, direction: &str) -> String {
    let id = db::i(d, "id");
    let (num, year) = (db::i(d, "number"), db::i(d, "year"));
    let link = format!("Xem văn bản: /#/docs/incoming/{id}");
    if is_secret(d) {
        return [secret_note(num, year), link].join("\n");
    }
    let symbol = Some(db::s(d, "symbol")).filter(|s| !s.is_empty()).unwrap_or_else(|| "—".into());
    let dated = Some(db::s(d, "doc_date")).filter(|x| !x.is_empty()).map(|x| format!(" ngày {}", fmt_d(&x))).unwrap_or_default();
    [
        format!("Văn bản đến số {num}/{year} (ngày đến {})", fmt_d(&db::s(d, "received_date"))),
        format!("Số, ký hiệu: {symbol}{dated} của {}", db::s(d, "issuer")),
        format!("Trích yếu: {}", db::s(d, "summary")),
        format!("Ý kiến chỉ đạo của {leader_name}: {direction}"),
        link,
    ]
    .join("\n")
}

/// Độ khẩn văn bản → độ ưu tiên công việc (khớp `C.URGENCY_PRIORITY` của Node).
fn urgency_priority(u: &str) -> &'static str {
    match u {
        "urgent" => "high",
        "very_urgent" | "flash" => "urgent",
        _ => "normal",
    }
}

fn filtered(svc: &DocsService, u: &User, q: &HashMap<String, String>) -> Visible {
    let vis = svc.in_visible(u);
    let mut wh = vec!["i.deleted_at IS NULL".to_string(), vis.sql];
    let mut ps = vis.ps;
    let get = |k: &str| q.get(k).map(String::as_str).filter(|v| !v.is_empty());
    let mine = "EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.user_id = ? AND x.role IN ('main','collab','handler'))";
    match get("scope") {
        Some("direct") => {
            wh.push("i.status = 'pending_direction' AND i.leader_id = ?".into());
            ps.push(P::I(u.id));
        }
        Some("todo") => {
            wh.push(format!("((i.status = 'pending_direction' AND i.leader_id = ?) OR (i.status = 'processing' AND {mine}))"));
            ps.extend(p![u.id, u.id]);
        }
        Some("mine") => {
            wh.push(mine.into());
            ps.push(P::I(u.id));
        }
        Some("info") => {
            wh.push("EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.role = 'info' AND (x.user_id = ? OR (x.user_id IS NULL AND x.dept_id = ?)))".into());
            ps.extend(p![u.id, u.department_id.unwrap_or(0)]);
        }
        _ => {}
    }
    if let Some(y) = get("year") {
        wh.push("i.year = ?".into());
        ps.push(P::I(y.parse().unwrap_or(0)));
    }
    match get("status") {
        Some("open") => wh.push(format!("i.status IN {OPEN}")),
        Some(s) => {
            wh.push("i.status = ?".into());
            ps.push(P::from(s));
        }
        None => {}
    }
    for (key, cond) in [
        ("urgency", "i.urgency = ?"),
        ("type_code", "i.type_code = ?"),
        ("from", "i.received_date >= ?"),
        ("to", "i.received_date <= ?"),
        ("doc_from", "i.doc_date >= ?"),
        ("doc_to", "i.doc_date <= ?"),
    ] {
        if let Some(v) = get(key) {
            wh.push(cond.into());
            ps.push(P::from(v));
        }
    }
    if let Some(v) = get("issuer") {
        wh.push("i.issuer LIKE ?".into());
        ps.push(P::S(format!("%{}%", v.trim())));
    }
    match get("secrecy") {
        Some("secret") => wh.push("i.secrecy <> 'normal'".into()),
        Some(s) if SECRECY.contains(&s) => {
            wh.push("i.secrecy = ?".into());
            ps.push(P::from(s));
        }
        _ => {}
    }
    if get("overdue") == Some("1") {
        wh.push(format!("i.status IN {OPEN} AND i.due_date < ?"));
        ps.push(P::S(today_str()));
    }
    if let Some(v) = get("q") {
        for w in unaccent(v).split_whitespace().take(8) {
            wh.push("i.search_text LIKE ?".into());
            ps.push(P::S(format!("%{w}%")));
        }
    }
    super::ext::list_filters("in", "i", q, &mut wh, &mut ps);
    Visible { sql: wh.join(" AND "), ps }
}

const LIST_SQL: &str = "SELECT i.*, mu.full_name AS main_user_name, md.name AS main_dept_name, lu.full_name AS leader_name, \
    (SELECT group_concat(tg.name, '|') FROM doc_tag_links tl JOIN doc_tags tg ON tg.id = tl.tag_id AND tg.deleted_at IS NULL WHERE tl.doc_kind = 'in' AND tl.doc_id = i.id) AS tag_names, \
    (SELECT COUNT(*) FROM files f WHERE f.entity IN ('doc_incoming','doc_incoming_mat') AND f.entity_id = i.id AND f.deleted_at IS NULL) AS file_count \
    FROM doc_incoming i LEFT JOIN users mu ON mu.id = i.main_user_id LEFT JOIN departments md ON md.id = i.main_dept_id \
    LEFT JOIN users lu ON lu.id = i.leader_id WHERE ";

fn decorate(mut d: Value) -> Value {
    let due = db::s(&d, "due_date");
    let overdue = !due.is_empty() && matches!(db::s(&d, "status").as_str(), "registered" | "pending_direction" | "processing") && due < today_str();
    let name = type_name(&db::s(&d, "type_code"));
    // Mở rộng đợt 3 (khớp `svc.decorateExt`): hiệu lực, nhãn, trường tùy chỉnh.
    let validity = super::ext::validity_of("in", &d);
    let tags: Vec<String> = {
        let t = db::s(&d, "tag_names");
        if t.is_empty() {
            vec![]
        } else {
            t.split('|').map(str::to_string).collect()
        }
    };
    let custom = super::ext::custom_of(&d);
    if let Some(o) = d.as_object_mut() {
        o.insert("overdue".into(), json!(overdue));
        o.insert("type_name".into(), json!(name));
        o.insert("validity".into(), json!(validity));
        o.insert("tags".into(), json!(tags));
        o.insert("custom".into(), custom);
        o.remove("tag_names");
        o.remove("custom_json");
        o.remove("search_text");
    }
    d
}

pub(super) async fn list(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let f = filtered(&svc, &u, &q);
    let limit = q.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v > 0).unwrap_or(1000).min(5000);
    let rows = svc
        .all(&format!("{LIST_SQL}{} ORDER BY i.year DESC, i.number DESC LIMIT {limit}", f.sql), &f.ps)
        .await
        .map_err(ise)?;
    if super::csv::wanted(&q) {
        let rows: Vec<Value> = rows.into_iter().map(decorate).collect();
        let lbl = |list: &[(&str, &str)], code: &str| list.iter().find(|x| x.0 == code).map(|x| x.1.to_string()).unwrap_or_default();
        const CHANNEL: &[(&str, &str)] = &[("qlvb", "Hệ thống QLVB"), ("email", "Thư điện tử công vụ"), ("post", "Bưu chính"), ("direct", "Trực tiếp")];
        const IN_STATUS: &[(&str, &str)] = &[("registered", "Đã vào sổ"), ("pending_direction", "Chờ chỉ đạo"), ("processing", "Đang xử lý"), ("done", "Đã xử lý"), ("archived", "Lưu")];
        const VALIDITY: &[(&str, &str)] = &[("active", "Còn hiệu lực"), ("pending", "Chưa có hiệu lực"), ("expired", "Hết hiệu lực")];
        const HEADER: &[&str] = &[
            "Số đến", "Ngày đến", "Số, ký hiệu", "Ngày văn bản", "Cơ quan ban hành", "Loại", "Trích yếu", "Độ khẩn", "Độ mật", "Số trang",
            "Phương thức nhận", "Lãnh đạo được trình", "Chủ trì xử lý", "Hạn xử lý", "Trạng thái", "Hiệu lực", "Nhãn",
        ];
        // `routes-incoming.js` nối thêm MỘT CỘT cho MỖI trường tùy chỉnh đang bật của sổ đến,
        // sau cột "Nhãn"; văn bản mật để trống ô. Thiếu các cột này thì bản xuất lệch tiêu đề.
        let cfs = super::ext::field_list(&svc, "in", None, false).await?;
        let mut header: Vec<String> = HEADER.iter().map(|x| x.to_string()).collect();
        header.extend(cfs.iter().map(|f| db::s(f, "label")));
        let mut out = vec![];
        for d in &rows {
            let secret = is_secret(d);
            let tags = d.get("tags").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", ")).unwrap_or_default();
            let chu_tri = {
                let md = db::s(d, "main_dept_name");
                if md.is_empty() { db::s(d, "main_user_name") } else { md }
            };
            let trang_thai = if d.get("overdue") == Some(&Value::Bool(true)) { "Quá hạn".to_string() } else { lbl(IN_STATUS, &db::s(d, "status")) };
            let hieu_luc = {
                let v = db::s(d, "validity");
                if v.is_empty() { String::new() } else { lbl(VALIDITY, &v) }
            };
            out.push(vec![
                format!("{}/{}", db::i(d, "number"), db::i(d, "year")),
                fmt_d(&db::s(d, "received_date")),
                db::s(d, "symbol"),
                fmt_d(&db::s(d, "doc_date")),
                db::s(d, "issuer"),
                db::s(d, "type_name"),
                if secret { "(Văn bản mật)".to_string() } else { db::s(d, "summary") },
                super::meta::label(super::meta::URGENCY, &db::s(d, "urgency")),
                super::meta::label(super::meta::SECRECY, &db::s(d, "secrecy")),
                db::s(d, "pages"),
                lbl(CHANNEL, &db::s(d, "channel")),
                db::s(d, "leader_name"),
                chu_tri,
                fmt_d(&db::s(d, "due_date")),
                trang_thai,
                hieu_luc,
                tags,
            ]);
            let row = out.last_mut().expect("vua day");
            let custom = d.get("custom").cloned().unwrap_or_else(|| json!({}));
            for f in &cfs {
                row.push(if secret {
                    String::new()
                } else {
                    match custom.get(db::s(f, "code")) {
                        Some(Value::String(x)) => x.clone(),
                        Some(Value::Null) | None => String::new(),
                        Some(other) => other.to_string(),
                    }
                });
            }
        }
        let year = q.get("year").map(String::as_str).filter(|s| !s.is_empty()).unwrap_or("tat-ca");
        let head: Vec<&str> = header.iter().map(String::as_str).collect();
        return super::csv::send_rows(&format!("van-ban-den-{year}.csv"), &head, out);
    }
    reply(json!(rows.into_iter().map(decorate).collect::<Vec<_>>()))
}

pub(super) async fn counts(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let mut out = serde_json::Map::new();
    for scope in ["todo", "direct", "mine", "info"] {
        let mut q = HashMap::from([("scope".to_string(), scope.to_string())]);
        if scope != "info" {
            q.insert("status".into(), "open".into());
        }
        let f = filtered(&svc, &u, &q);
        let n = svc.num(&format!("SELECT COUNT(*) FROM doc_incoming i WHERE {}", f.sql), &f.ps).await.map_err(ise)?;
        out.insert(scope.into(), json!(n));
    }
    reply(Value::Object(out))
}

/// Gợi ý cơ quan ban hành — CHỈ từ văn bản người dùng được xem.
pub(super) async fn issuers(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let vis = svc.in_visible(&u);
    let rows = svc
        .all(
            &format!(
                "SELECT i.issuer AS issuer, COUNT(*) AS n, MAX(i.id) AS last FROM doc_incoming i WHERE i.deleted_at IS NULL AND {} \
                 GROUP BY i.issuer ORDER BY n DESC, last DESC LIMIT 300",
                vis.sql
            ),
            &vis.ps,
        )
        .await
        .map_err(ise)?;
    let nq = unaccent(q.get("q").map(String::as_str).unwrap_or("").trim());
    let out: Vec<String> = rows.iter().map(|r| db::s(r, "issuer")).filter(|x| nq.is_empty() || unaccent(x).contains(&nq)).take(50).collect();
    reply(json!(out))
}

pub(super) async fn next_number(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    forbid_unless(&u, PERM_IN_MANAGE)?;
    let year = q.get("year").and_then(|v| v.parse().ok()).unwrap_or_else(this_year);
    let n = svc.num("SELECT MAX(number) FROM doc_incoming WHERE year = ?", &p![year]).await.map_err(ise)? + 1;
    reply(json!({ "year": year, "number": n }))
}

pub(super) async fn options(State(svc): Svc, AuthUser(u): AuthUser) -> Res {
    let vis = svc.in_visible(&u);
    let rows = svc
        .all(
            &format!(
                "SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.secrecy, i.status FROM doc_incoming i \
                 WHERE i.deleted_at IS NULL AND {} ORDER BY i.year DESC, i.number DESC LIMIT 400",
                vis.sql
            ),
            &vis.ps,
        )
        .await
        .map_err(ise)?;
    let out: Vec<Value> = rows
        .iter()
        .map(|d| {
            let mut label = format!("Số đến {}/{}", db::i(d, "number"), db::i(d, "year"));
            let symbol = db::s(d, "symbol");
            if !symbol.is_empty() {
                label.push_str(&format!(" – {symbol}"));
            }
            label.push_str(&format!(" – {}", db::s(d, "issuer")));
            if !is_secret(d) {
                label.push_str(&format!(" – {}", db::s(d, "summary").chars().take(80).collect::<String>()));
            }
            json!({ "id": d["id"], "status": d["status"], "label": label })
        })
        .collect();
    reply(json!(out))
}

pub(super) async fn refresh_search(svc: &DocsService, id: i64) {
    let Ok(Some(d)) = svc.get_in(id).await else { return };
    let (n, y) = (db::i(&d, "number"), db::i(&d, "year"));
    let parts = [
        n.to_string(),
        format!("{n}/{y}"),
        db::s(&d, "symbol"),
        db::s(&d, "issuer"),
        db::s(&d, "summary"),
        type_name(&db::s(&d, "type_code")).to_string(),
        db::s(&d, "note"),
        super::ext::extra_search(svc, "in", &d).await,
    ];
    let joined = parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" | ");
    let _ = svc.one("UPDATE doc_incoming SET search_text = ? WHERE id = ? RETURNING id", &p![unaccent(&joined), id]).await;
}

pub(super) async fn set_viewers(c: &mut sqlx::SqliteConnection, doc_id: i64, uids: &[i64]) -> Result<(), sqlx::Error> {
    db::exec(c, "DELETE FROM doc_incoming_viewers WHERE doc_id = ?", &p![doc_id]).await?;
    for uid in uids {
        db::exec(c, "INSERT OR IGNORE INTO doc_incoming_viewers (doc_id, user_id) VALUES (?, ?)", &p![doc_id, *uid]).await?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn add_assignee(
    c: &mut sqlx::SqliteConnection,
    doc_id: i64,
    user_id: Option<i64>,
    dept_id: Option<i64>,
    role: &str,
    note: Option<&str>,
    by: i64,
) -> Result<(), sqlx::Error> {
    let have = db::num(
        c,
        "SELECT id FROM doc_incoming_assignees WHERE doc_id = ? AND role = ? AND COALESCE(user_id, 0) = ? AND COALESCE(dept_id, 0) = ?",
        &p![doc_id, role, user_id.unwrap_or(0), dept_id.unwrap_or(0)],
    )
    .await?;
    if have == 0 {
        db::insert(
            c,
            "doc_incoming_assignees",
            vec![
                ("doc_id", doc_id.into()),
                ("user_id", user_id.into()),
                ("dept_id", dept_id.into()),
                ("role", role.into()),
                ("note", note.into()),
                ("assigned_by", by.into()),
                ("assigned_at", now_str().into()),
            ],
        )
        .await?;
    }
    Ok(())
}

pub(super) async fn create(State(svc): Svc, Ev(ev): Ev, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    forbid_unless(&u, PERM_IN_MANAGE)?;
    let received = date(&b, "received_date", "Ngày đến")?.ok_or_else(|| bad("Thiếu ngày đến"))?;
    let issuer = need(&b, "issuer", 300, "cơ quan ban hành")?;
    let summary = need(&b, "summary", 3000, "trích yếu")?;
    if received > today_str() {
        return Err(bad("Ngày đến không được sau ngày hôm nay"));
    }
    let doc_date = date(&b, "doc_date", "Ngày văn bản")?;
    if doc_date.as_ref().is_some_and(|d| *d > received) {
        return Err(bad("Ngày văn bản không được sau ngày đến"));
    }
    let due = date(&b, "due_date", "Hạn xử lý")?;
    let effective = date(&b, "effective_date", "Ngày có hiệu lực")?;
    let expiry = date(&b, "expiry_date", "Ngày hết hiệu lực")?;
    if matches!((&effective, &expiry), (Some(a), Some(z)) if z <= a) {
        return Err(bad("Ngày hết hiệu lực phải sau ngày có hiệu lực"));
    }
    let urgency = one_of(&b, "urgency", URGENCY, "Độ khẩn")?.unwrap_or_else(|| "normal".into());
    let secrecy = one_of(&b, "secrecy", SECRECY, "Độ mật")?.unwrap_or_else(|| "normal".into());
    let channel = one_of(&b, "channel", CHANNEL, "Phương thức nhận")?;
    let type_code = text(&b, "type_code", 10).unwrap_or_else(|| "CV".into());
    if type_of(&type_code).is_none() {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let leader = db::id_of(&b, "leader_id");
    if let Some(l) = leader {
        if !svc.leaders().await.contains(&l) {
            return Err(bad("Người được trình không có quyền chỉ đạo văn bản"));
        }
    }
    let year: i64 = received[..4].parse().unwrap_or_else(|_| this_year());
    let secret = secrecy != "normal";
    let mut secret_until = if secret { date(&b, "secret_until", "Thời hạn bảo vệ bí mật")? } else { None };
    if secret && secret_until.is_none() {
        secret_until = super::ext::default_secret_until(&svc, &secrecy, doc_date.as_deref().unwrap_or(&received)).await;
    }
    let custom = super::ext::norm_custom(&svc, "in", &type_code, b.get("custom").filter(|v| !v.is_null()).unwrap_or(&json!({})), &json!({})).await?;
    let marks = if secret { super::ext::norm_marks(&b) } else { None };
    let tag_ids = ids(&b, "tag_ids");
    let viewer_ids = ids(&b, "viewer_ids");
    let leader_name = match leader {
        Some(l) => svc.name_of(l).await,
        None => String::new(),
    };
    let t = now_str();

    let mut tx = svc.begin().await?;
    let number = db::num(&mut tx, "SELECT MAX(number) FROM doc_incoming WHERE year = ?", &p![year]).await.map_err(ise)? + 1;
    let id = db::insert(
        &mut tx,
        "doc_incoming",
        vec![
            ("year", year.into()),
            ("number", number.into()),
            ("received_date", received.as_str().into()),
            ("symbol", text(&b, "symbol", 120).into()),
            ("doc_date", doc_date.into()),
            ("issuer", issuer.into()),
            ("type_code", type_code.into()),
            ("summary", summary.clone().into()),
            ("urgency", urgency.clone().into()),
            ("secrecy", secrecy.into()),
            ("pages", b.get("pages").and_then(Value::as_i64).filter(|x| (0..=100_000).contains(x)).into()),
            ("channel", channel.into()),
            ("due_date", due.into()),
            ("note", text(&b, "note", 3000).into()),
            ("effective_date", effective.into()),
            ("expiry_date", expiry.into()),
            ("secret_until", secret_until.into()),
            ("secret_marks", marks.into()),
            ("custom_json", super::ext::stored_custom(&custom).into()),
            ("status", if leader.is_some() { "pending_direction" } else { "registered" }.into()),
            ("leader_id", leader.into()),
            ("submitted_at", leader.map(|_| t.clone()).into()),
            ("submitted_by", leader.map(|_| u.id).into()),
            ("submit_note", leader.and_then(|_| text(&b, "submit_note", 2000)).into()),
            ("created_by", u.id.into()),
            ("created_at", t.clone().into()),
            ("updated_at", t.clone().into()),
        ],
    )
    .await
    .map_err(ise)?;
    if secret {
        set_viewers(&mut tx, id, &viewer_ids).await.map_err(ise)?;
    }
    super::ext::set_tags(&mut tx, "in", id, &tag_ids).await.map_err(ise)?;
    hist_on(&mut tx, "in", id, u.id, "register", &format!("vào sổ văn bản đến số {number}/{year}")).await.map_err(ise)?;
    if leader.is_some() {
        hist_on(&mut tx, "in", id, u.id, "submit", &format!("trình {leader_name} cho ý kiến chỉ đạo")).await.map_err(ise)?;
    }
    tx.commit().await.map_err(ise)?;
    // Gắn tệp đã tải lên rồi chuyển ngay sang thực thể `*_mat` nếu là văn bản mật (khớp Node).
    svc.attach_files(u.id, &b, "doc_incoming", id).await;
    svc.sync_secure_files(&["doc_incoming"], id, if secret { "secret" } else { "normal" }).await;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_incoming.create", "doc_incoming", id, &format!("Vào sổ văn bản đến số {number}/{year}")).await;
    let label = format!("Văn bản đến số {number}/{year}");
    let title: String = if secret { format!("{label} (văn bản mật)") } else { format!("{label}: {summary}").chars().take(300).collect() };
    ev.emit(
        "docs.incoming.created",
        json!({ "id": id, "type": "doc_incoming", "title": title, "actor_id": u.id, "number": number, "year": year,
                "urgency": urgency, "secret": secret, "leader_id": leader, "link": format!("/docs/incoming/{id}") }),
    );
    reply(json!({ "id": id, "number": number, "year": year }))
}

pub(super) async fn detail(State(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Res {
    let d = svc.load_in(&u, id).await?;
    svc.sync_secure_files(&["doc_incoming"], id, &db::s(&d, "secrecy")).await;
    let full_row = svc.one(&format!("{LIST_SQL} i.id = ?"), &p![id]).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy văn bản đến"))?;
    let mut full = decorate(full_row);
    full["assignees"] = json!(svc
        .all(
            "SELECT x.*, u.full_name AS user_name, dd.name AS dept_name FROM doc_incoming_assignees x \
             LEFT JOIN users u ON u.id = x.user_id LEFT JOIN departments dd ON dd.id = x.dept_id WHERE x.doc_id = ? \
             ORDER BY CASE x.role WHEN 'main' THEN 0 WHEN 'collab' THEN 1 WHEN 'handler' THEN 2 ELSE 3 END, x.id",
            &p![id],
        )
        .await
        .map_err(ise)?);
    full["viewers"] = json!(svc
        .all("SELECT user_id FROM doc_incoming_viewers WHERE doc_id = ?", &p![id])
        .await
        .map_err(ise)?
        .iter()
        .map(|x| db::i(x, "user_id"))
        .collect::<Vec<_>>());
    // Văn bản trả lời: chỉ liệt kê cái người này được xem.
    let mut replies = vec![];
    for o in svc
        .all("SELECT id, symbol, summary, status, issued_date FROM doc_outgoing WHERE reply_to_incoming_id = ? AND deleted_at IS NULL ORDER BY id", &p![id])
        .await
        .map_err(ise)?
    {
        if svc.can_view_out(&u, db::i(&o, "id")).await {
            replies.push(o);
        }
    }
    full["replies"] = json!(replies);
    full["history"] = json!(svc.history("in", id).await);
    // Công việc liên kết (source_type = doc_incoming).
    full["tasks"] = json!(svc
        .all(
            "SELECT t.id, t.title, t.status, t.progress, t.due_date, t.assignee_id, t.assigner_id, t.parent_id, t.completed_at, t.submitted_at, t.result, \
             u.full_name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id \
             WHERE t.source_type = 'doc_incoming' AND t.source_id = ? AND t.deleted_at IS NULL ORDER BY COALESCE(t.parent_id, 0), t.id",
            &p![id],
        )
        .await
        .map_err(ise)?);
    // Văn bản trả lời đã gắn: người không được xem văn bản đi đó chỉ biết "đã có văn bản trả lời" — không ký hiệu, trích yếu.
    full["reply_outgoing"] = match db::id_of(&d, "reply_outgoing_id") {
        Some(rid) => {
            let ro = svc
                .one("SELECT id, symbol, summary, issued_date, status FROM doc_outgoing WHERE id = ? AND deleted_at IS NULL", &p![rid])
                .await
                .map_err(ise)?;
            match ro {
                Some(_) if !svc.can_view_out(&u, rid).await => json!({ "id": rid, "can_view": false }),
                Some(x) => x,
                None => Value::Null,
            }
        }
        None => Value::Null,
    };
    full["secret_marks"] = json!(super::ext::marks_of(&d));
    full["relation_count"] = json!(svc
        .num(
            "SELECT COUNT(*) FROM doc_relations WHERE deleted_at IS NULL AND ((from_kind = 'in' AND from_id = ?) OR (to_kind = 'in' AND to_id = ?))",
            &p![id, id],
        )
        .await
        .map_err(ise)?);
    full["archive_file"] = match super::archive::file_of_doc(&svc, "in", id).await? {
        Some(mut af) => {
            let can = super::archive::can_view(&svc, &u, db::i(&af, "id")).await;
            af["can_view"] = json!(can);
            af
        }
        None => Value::Null,
    };
    for (col, key) in [
        ("directed_by", "directed_by_name"),
        ("dept_note_by", "dept_note_by_name"),
        ("handler_note_by", "handler_note_by_name"),
        ("completed_by", "completed_by_name"),
        ("created_by", "created_by_name"),
    ] {
        full[key] = json!(match db::id_of(&d, col) {
            Some(x) => svc.name_of(x).await,
            None => String::new(),
        });
    }
    let manage = u.can(PERM_IN_MANAGE);
    let direct = svc.can_direct(&u, &d).await;
    let assignee = svc.is_assignee(id, u.id, &["main", "collab", "handler"]).await;
    let moh = svc.is_main_or_head(&u, &d);
    let status = db::s(&d, "status");
    let early = matches!(status.as_str(), "registered" | "pending_direction");
    full["perm"] = json!({
        "manage": manage, "direct": direct,
        "edit": manage && status != "done",
        "remove": manage && status == "registered",
        "submit": manage && early,
        "doDirect": direct && early,
        "archive": manage && early,
        "forward": manage || direct || moh || db::id_of(&d, "leader_id") == Some(u.id),
        "deptOpinion": status == "processing" && moh,
        "handlerOpinion": status == "processing" && assignee,
        "complete": status == "processing" && (moh || svc.is_assignee(id, u.id, &["main", "handler"]).await || manage || direct),
        "reopen": matches!(status.as_str(), "done" | "archived") && (manage || direct),
        "viewers": is_secret(&d) && (manage || direct),
        "upload": manage || db::id_of(&d, "created_by") == Some(u.id),
    });
    let _ = svc
        .one(
            "UPDATE doc_incoming_assignees SET read_at = ? WHERE doc_id = ? AND user_id = ? AND read_at IS NULL RETURNING id",
            &p![now_str(), id, u.id],
        )
        .await;
    reply(full)
}

pub(super) async fn update_doc(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) {
        return Err(deny("Chỉ văn thư được sửa thông tin vào sổ"));
    }
    if db::s(&d, "status") == "done" {
        return Err(bad("Văn bản đã xử lý xong, không sửa thông tin vào sổ"));
    }
    let has = |k: &str| b.get(k).is_some();
    let mut set: Vec<(&str, P)> = vec![];
    if has("received_date") {
        let v = date(&b, "received_date", "Ngày đến")?.ok_or_else(|| bad("Thiếu ngày đến"))?;
        if v[..4].parse::<i64>().ok() != Some(db::i(&d, "year")) {
            return Err(bad("Không đổi được năm của sổ văn bản đến (số đến đã cấp theo năm)"));
        }
        set.push(("received_date", v.into()));
    }
    for (k, max, label) in [("issuer", 300, "cơ quan ban hành"), ("summary", 3000, "trích yếu")] {
        if has(k) {
            set.push((k, need(&b, k, max, label)?.into()));
        }
    }
    for (k, max) in [("symbol", 120), ("note", 3000)] {
        if has(k) {
            set.push((k, text(&b, k, max).into()));
        }
    }
    for (k, label) in [("doc_date", "Ngày văn bản"), ("due_date", "Hạn xử lý"), ("effective_date", "Ngày có hiệu lực"), ("expiry_date", "Ngày hết hiệu lực")] {
        if has(k) {
            set.push((k, date(&b, k, label)?.into()));
        }
    }
    if let Some(v) = one_of(&b, "urgency", URGENCY, "Độ khẩn")? {
        set.push(("urgency", v.into()));
    }
    if let Some(v) = one_of(&b, "channel", CHANNEL, "Phương thức nhận")? {
        set.push(("channel", v.into()));
    }
    if let Some(v) = text(&b, "type_code", 10) {
        if type_of(&v).is_none() {
            return Err(bad("Loại văn bản không hợp lệ"));
        }
        set.push(("type_code", v.into()));
    }
    let new_secrecy = one_of(&b, "secrecy", SECRECY, "Độ mật")?;
    let secrecy = new_secrecy.clone().unwrap_or_else(|| db::s(&d, "secrecy"));
    if let Some(v) = new_secrecy {
        if v == "normal" {
            set.push(("secret_until", P::N));
            set.push(("secret_marks", P::N));
        }
        set.push(("secrecy", v.into()));
    }
    if secrecy != "normal" {
        if let Some(m) = super::ext::norm_marks(&b) {
            set.push(("secret_marks", m.into()));
        }
        match date(&b, "secret_until", "Thời hạn bảo vệ bí mật")? {
            Some(v) => set.push(("secret_until", v.into())),
            None if db::s(&d, "secret_until").is_empty() => {
                let from = [text(&b, "doc_date", 10), Some(db::s(&d, "doc_date")), Some(db::s(&d, "received_date"))]
                    .into_iter()
                    .flatten()
                    .find(|x| !x.is_empty())
                    .unwrap_or_default();
                set.push(("secret_until", super::ext::default_secret_until(&svc, &secrecy, &from).await.into()));
            }
            None => {}
        }
    }
    if let Some(input) = b.get("custom") {
        let type_code = text(&b, "type_code", 10).unwrap_or_else(|| db::s(&d, "type_code"));
        let out = super::ext::norm_custom(&svc, "in", &type_code, input, &super::ext::custom_of(&d)).await?;
        set.push(("custom_json", super::ext::stored_custom(&out).into()));
    }
    let changed: Vec<&str> = set.iter().map(|(k, _)| *k).collect();
    set.push(("updated_at", now_str().into()));
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_incoming", id, set).await.map_err(ise)?;
    if has("tag_ids") {
        super::ext::set_tags(&mut tx, "in", id, &ids(&b, "tag_ids")).await.map_err(ise)?;
    }
    if has("viewer_ids") && secrecy != "normal" {
        set_viewers(&mut tx, id, &ids(&b, "viewer_ids")).await.map_err(ise)?;
    }
    if !changed.is_empty() {
        hist_on(&mut tx, "in", id, u.id, "update", &format!("sửa thông tin vào sổ ({})", changed.join(", "))).await.map_err(ise)?;
    }
    tx.commit().await.map_err(ise)?;
    svc.sync_secure_files(&["doc_incoming"], id, &secrecy).await;
    refresh_search(&svc, id).await;
    svc.audit(u.id, "doc_incoming.update", "doc_incoming", id, "Sửa văn bản đến").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) {
        return Err(deny("không đủ quyền"));
    }
    if db::s(&d, "status") != "registered" {
        return Err(bad("Chỉ xóa được văn bản vừa vào sổ, chưa trình/chuyển"));
    }
    if svc.signing_pending("in", id).await.map_err(ise)? {
        return Err(bad(SIGNING_LOCKED));
    }
    let reason = need(&b, "reason", 1000, "lý do xóa")?;
    svc.one("UPDATE doc_incoming SET deleted_at = ? WHERE id = ? RETURNING id", &p![now_str(), id]).await.map_err(ise)?;
    svc.hist("in", id, u.id, "delete", &format!("xóa khỏi sổ: {reason}")).await;
    svc.audit(u.id, "doc_incoming.delete", "doc_incoming", id, &format!("Xóa văn bản đến: {reason}")).await;
    reply(json!({ "ok": true }))
}

pub(super) async fn viewers(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) && !svc.can_direct(&u, &d).await {
        return Err(deny("không đủ quyền"));
    }
    if !is_secret(&d) {
        return Err(bad("Chỉ chỉ định người xem đối với văn bản mật"));
    }
    let uids = ids(&b, "user_ids");
    let names = svc.names(&uids).await;
    let mut tx = svc.begin().await?;
    set_viewers(&mut tx, id, &uids).await.map_err(ise)?;
    let list = if names.is_empty() { "(không có)" } else { names.as_str() };
    hist_on(&mut tx, "in", id, u.id, "viewers", &format!("chỉ định người được xem: {list}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_incoming.viewers", "doc_incoming", id, "Chỉ định người xem văn bản mật").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn submit(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) {
        return Err(deny("Chỉ văn thư được trình văn bản đến"));
    }
    if !matches!(db::s(&d, "status").as_str(), "registered" | "pending_direction") {
        return Err(bad("Văn bản đã được chỉ đạo xử lý"));
    }
    let leader = db::id_of(&b, "leader_id").ok_or_else(|| bad("Thiếu lãnh đạo được trình"))?;
    if !svc.leaders().await.contains(&leader) {
        return Err(bad("Người được trình không có quyền chỉ đạo văn bản (Giám đốc/Phó Giám đốc)"));
    }
    let note = text(&b, "note", 2000);
    let t = now_str();
    svc.one(
        "UPDATE doc_incoming SET status = 'pending_direction', leader_id = ?, submitted_at = ?, submitted_by = ?, submit_note = ?, updated_at = ? WHERE id = ? RETURNING id",
        &p![leader, t.clone(), u.id, note.clone(), t, id],
    )
    .await
    .map_err(ise)?;
    let tail = note.map(|n| format!(": {n}")).unwrap_or_default();
    svc.hist("in", id, u.id, "submit", &format!("trình {} cho ý kiến chỉ đạo{tail}", svc.name_of(leader).await)).await;
    svc.audit(u.id, "doc_incoming.submit", "doc_incoming", id, "Trình văn bản đến").await;
    reply(json!({ "ok": true }))
}

/// Chỉ đạo: `mode=assign` (phân công → `processing`) hoặc `mode=info` (để biết → `archived`).
pub(super) async fn direct(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !svc.can_direct(&u, &d).await {
        return Err(deny("Bạn không phải lãnh đạo được trình văn bản này"));
    }
    if !matches!(db::s(&d, "status").as_str(), "registered" | "pending_direction") {
        return Err(bad("Văn bản đã có ý kiến chỉ đạo"));
    }
    let direction = need(&b, "direction", 5000, "ý kiến chỉ đạo")?;
    let mode = one_of(&b, "mode", &["assign", "info"], "Hình thức")?.ok_or_else(|| bad("Thiếu hình thức"))?;
    let assign = mode == "assign";
    let (mut main_user, mut main_dept, mut due) = (None, None, None);
    let mut collabs: Vec<(i64, Option<i64>)> = vec![];
    if assign {
        main_dept = db::id_of(&b, "main_dept_id");
        main_user = db::id_of(&b, "main_user_id");
        if main_user.is_none() {
            let dep = main_dept.ok_or_else(|| bad("Cần chọn người hoặc phòng chủ trì xử lý"))?;
            main_user = svc.dept_head(dep).await;
            if main_user.is_none() {
                return Err(bad("Phòng chưa có trưởng phòng/phụ trách — hãy chọn người chủ trì cụ thể"));
            }
        }
        if !svc.active_user(main_user.unwrap_or(0)).await {
            return Err(bad("Người chủ trì không hợp lệ"));
        }
        for x in ids(&b, "collab_user_ids") {
            collabs.push((x, None));
        }
        for dep in ids(&b, "collab_dept_ids") {
            let head = svc.dept_head(dep).await.ok_or_else(|| bad("Phòng phối hợp chưa có trưởng phòng/phụ trách"))?;
            collabs.push((head, Some(dep)));
        }
        collabs.retain(|(x, _)| Some(*x) != main_user);
        let days = svc.setting("docs.due_days").await.and_then(|v| v.as_i64()).filter(|x| *x > 0).unwrap_or(7);
        let dv = match date(&b, "due_date", "Hạn xử lý")?.or_else(|| Some(db::s(&d, "due_date")).filter(|x| !x.is_empty())) {
            Some(v) => v,
            None => add_working_days(&svc, days).await,
        };
        if dv < db::s(&d, "received_date") {
            return Err(bad("Hạn xử lý không được trước ngày đến"));
        }
        due = Some(dv);
    }
    let info_users = ids(&b, "info_user_ids");
    let info_depts = ids(&b, "info_dept_ids");
    let who = match main_user {
        Some(m) if assign => {
            let mut s = format!("giao {} chủ trì", svc.name_of(m).await);
            if !collabs.is_empty() {
                let c: Vec<i64> = collabs.iter().map(|x| x.0).collect();
                s.push_str(&format!(", phối hợp: {}", svc.names(&c).await));
            }
            format!("{s}; hạn {}", fmt_d(due.as_deref().unwrap_or("")))
        }
        _ => "chỉ để biết, lưu".into(),
    };
    // Công việc liên kết: khi phân công xử lý, tạo công việc qua `TaskService` (khớp Node `ctx.tasksService.create`).
    let mut task_id: Option<i64> = None;
    if assign {
        let main = main_user.unwrap_or(0);
        let secret = is_secret(&d);
        let (num, year) = (db::i(&d, "number"), db::i(&d, "year"));
        let in_label = format!("Văn bản đến số {num}/{year}");
        let leader_name = svc.name_of(u.id).await;
        let title: String = if secret {
            format!("Xử lý {} (văn bản mật)", in_label.to_lowercase())
        } else {
            format!("Xử lý VB đến số {num}/{year}: {}", db::s(&d, "summary"))
        }
        .chars()
        .take(480)
        .collect();
        let desc = task_description(&d, &leader_name, &direction);
        let nt = crate::tasks::NewTask {
            title,
            assignee_id: main,
            description: Some(desc),
            expected_output: Some("Kết quả xử lý văn bản đến; dự thảo văn bản trả lời (nếu có)".into()),
            due_date: due.clone(),
            priority: Some(urgency_priority(&db::s(&d, "urgency")).into()),
            source_type: Some("doc_incoming".into()),
            source_id: Some(id),
            collaborators: collabs.iter().map(|x| x.0).collect(),
            ..Default::default()
        };
        let tid = crate::tasks::TaskService::new(svc.pg.clone())
            .create(&u, nt)
            .await
            .map_err(|(code, msg)| match code {
                403 => deny(&msg),
                404 => missing(&msg),
                _ => bad(msg),
            })?;
        task_id = Some(tid);
    }
    let t = now_str();
    let mut tx = svc.begin().await?;
    let mut set: Vec<(&str, P)> = vec![
        ("direction", direction.clone().into()),
        ("directed_by", u.id.into()),
        ("directed_at", t.clone().into()),
        ("updated_at", t.into()),
        ("leader_id", db::id_of(&d, "leader_id").unwrap_or(u.id).into()),
    ];
    if assign {
        set.extend([
            ("status", P::from("processing")),
            ("main_user_id", main_user.into()),
            ("main_dept_id", main_dept.into()),
            ("due_date", due.into()),
            ("task_id", task_id.into()),
        ]);
    } else {
        set.extend([("status", P::from("archived")), ("archived_note", P::from("Lãnh đạo chỉ đạo: để biết, lưu"))]);
    }
    db::update(&mut tx, "doc_incoming", id, set).await.map_err(ise)?;
    if assign {
        add_assignee(&mut tx, id, main_user, main_dept, "main", None, u.id).await.map_err(ise)?;
        for (x, dep) in &collabs {
            add_assignee(&mut tx, id, Some(*x), *dep, "collab", None, u.id).await.map_err(ise)?;
        }
    }
    for x in info_users {
        add_assignee(&mut tx, id, Some(x), None, "info", None, u.id).await.map_err(ise)?;
    }
    for dep in info_depts {
        add_assignee(&mut tx, id, None, Some(dep), "info", None, u.id).await.map_err(ise)?;
    }
    let task_tail = task_id.map(|t| format!(" (tạo công việc #{t})")).unwrap_or_default();
    hist_on(&mut tx, "in", id, u.id, "direct", &format!("cho ý kiến chỉ đạo: “{direction}” — {who}{task_tail}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_incoming.direct", "doc_incoming", id, "Chỉ đạo văn bản đến").await;
    reply(json!({ "ok": true, "task_id": task_id }))
}

/// Cộng `n` ngày làm việc kể từ hôm nay — bỏ Chủ nhật, Thứ bảy (trừ khi `work.saturday`), ngày lễ
/// trong bảng `holidays`; ngày làm bù (`kind='makeup'`) luôn tính là ngày làm việc. Khớp
/// `ctx.calendar.addWorkingDays` của Node (và `Calendar` dùng chung của các module đã port).
pub(super) async fn add_working_days(svc: &DocsService, n: i64) -> String {
    use std::collections::HashSet;
    let t = today_str();
    let parse = |s: &str| -> Option<time::Date> {
        let m = time::Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?;
        time::Date::from_calendar_date(s.get(..4)?.parse().ok()?, m, s.get(8..10)?.parse().ok()?).ok()
    };
    let mut holidays: HashSet<String> = HashSet::new();
    let mut makeup: HashSet<String> = HashSet::new();
    if let Ok(rows) = svc.all("SELECT date, part, kind FROM holidays", &[]).await {
        for r in rows {
            let date = db::s(&r, "date");
            if db::s(&r, "kind") == "makeup" {
                makeup.insert(date);
            } else if !matches!(db::s(&r, "part").as_str(), "morning" | "afternoon") {
                holidays.insert(date);
            }
        }
    }
    let work_sat = svc.setting("work.saturday").await.is_some_and(|v| match v {
        Value::Bool(b) => b,
        Value::Number(x) => x.as_f64().unwrap_or(0.0) != 0.0,
        Value::String(s) => !s.is_empty(),
        _ => false,
    });
    let Some(mut d) = parse(&t) else { return t };
    let is_working = |d: time::Date| -> bool {
        let key = format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day());
        if makeup.contains(&key) {
            return true;
        }
        match d.weekday() {
            time::Weekday::Sunday => false,
            time::Weekday::Saturday if !work_sat => false,
            _ => !holidays.contains(&key),
        }
    };
    let mut left = n.min(365);
    while left > 0 {
        let Some(next) = d.next_day() else { break };
        d = next;
        if is_working(d) {
            left -= 1;
        }
    }
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}

pub(super) async fn forward(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !(u.can(PERM_IN_MANAGE) || svc.can_direct(&u, &d).await || svc.is_main_or_head(&u, &d) || db::id_of(&d, "leader_id") == Some(u.id)) {
        return Err(deny("không đủ quyền chuyển văn bản này"));
    }
    let users = ids(&b, "user_ids");
    let depts = ids(&b, "dept_ids");
    if users.is_empty() && depts.is_empty() {
        return Err(bad("Chọn người hoặc phòng nhận"));
    }
    if is_secret(&d) && !depts.is_empty() {
        return Err(bad("Văn bản mật chỉ chuyển đích danh người nhận, không chuyển cả phòng"));
    }
    // Văn bản mật: chuyển tiếp = mở quyền đọc → chỉ văn thư / lãnh đạo chỉ đạo.
    if is_secret(&d) && !(u.can(PERM_IN_MANAGE) || svc.can_direct(&u, &d).await) {
        return Err(deny("Văn bản mật chỉ văn thư hoặc lãnh đạo chỉ đạo được chuyển"));
    }
    let note = text(&b, "note", 2000);
    let mut who = vec![];
    for x in &users {
        who.push(svc.name_of(*x).await);
    }
    for x in &depts {
        who.push(svc.dept(*x).await.map(|v| db::s(&v, "name")).unwrap_or_default());
    }
    let mut tx = svc.begin().await?;
    for x in &users {
        add_assignee(&mut tx, id, Some(*x), None, "info", note.as_deref(), u.id).await.map_err(ise)?;
    }
    for x in &depts {
        add_assignee(&mut tx, id, None, Some(*x), "info", note.as_deref(), u.id).await.map_err(ise)?;
    }
    let tail = note.map(|n| format!(" — {n}")).unwrap_or_default();
    hist_on(&mut tx, "in", id, u.id, "forward", &format!("chuyển để biết: {}{tail}", who.join(", "))).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_incoming.forward", "doc_incoming", id, "Chuyển văn bản đến để biết").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn opinion(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if db::s(&d, "status") != "processing" {
        return Err(bad("Văn bản không ở trạng thái đang xử lý"));
    }
    let kind = one_of(&b, "kind", &["dept", "handler"], "Loại ý kiến")?.ok_or_else(|| bad("Thiếu loại ý kiến"))?;
    let msg = need(&b, "text", 5000, "ý kiến")?;
    let t = now_str();
    let mut sub_task_id: Option<i64> = None;
    if kind == "dept" {
        if !svc.is_main_or_head(&u, &d) {
            return Err(deny("Chỉ lãnh đạo phòng chủ trì được ghi ý kiến giao cá nhân"));
        }
        let due = date(&b, "due_date", "Hạn giao")?;
        let doc_due = db::s(&d, "due_date");
        if due.as_ref().is_some_and(|x| !doc_due.is_empty() && *x > doc_due) {
            return Err(bad("Hạn giao cá nhân không được sau hạn xử lý văn bản"));
        }
        let assignee = db::id_of(&b, "assignee_id");
        if let Some(a) = assignee {
            if !svc.active_user(a).await {
                return Err(bad("Người được giao không hợp lệ"));
            }
        }
        // Công việc con: giao cá nhân khi lãnh đạo phòng (người ghi ý kiến) chính là người chủ trì công việc gốc
        // và giao cho người khác (khớp Node — tạo sub-task con của `doc_incoming.task_id`).
        if let Some(a) = assignee {
            if a != u.id {
                if let Some(parent_id) = db::id_of(&d, "task_id") {
                    let parent = svc
                        .one("SELECT id, assignee_id FROM tasks WHERE id = ? AND deleted_at IS NULL", &p![parent_id])
                        .await
                        .map_err(ise)?;
                    if parent.as_ref().and_then(|p| db::id_of(p, "assignee_id")) == Some(u.id) {
                        let secret = is_secret(&d);
                        let (num, year) = (db::i(&d, "number"), db::i(&d, "year"));
                        let title: String = if secret {
                            format!("Giải quyết {}", format!("Văn bản đến số {num}/{year}").to_lowercase())
                        } else {
                            format!("Giải quyết VB đến số {num}/{year}: {}", db::s(&d, "summary"))
                        }
                        .chars()
                        .take(480)
                        .collect();
                        let nt = crate::tasks::NewTask {
                            title,
                            assignee_id: a,
                            description: Some(format!(
                                "{}\nXem văn bản: /#/docs/incoming/{id}",
                                if secret { secret_note(num, year) } else { format!("Ý kiến của lãnh đạo phòng: {msg}") }
                            )),
                            parent_id: Some(parent_id),
                            due_date: due.clone().or_else(|| Some(doc_due.clone()).filter(|x| !x.is_empty())),
                            priority: Some(urgency_priority(&db::s(&d, "urgency")).into()),
                            source_type: Some("doc_incoming".into()),
                            source_id: Some(id),
                            ..Default::default()
                        };
                        let tid = crate::tasks::TaskService::new(svc.pg.clone())
                            .create(&u, nt)
                            .await
                            .map_err(|(code, m)| match code {
                                403 => deny(&m),
                                404 => missing(&m),
                                _ => bad(m),
                            })?;
                        sub_task_id = Some(tid);
                    }
                }
            }
        }
        let tail = match assignee {
            Some(a) => format!(" — giao {} giải quyết{}", svc.name_of(a).await, due.map(|x| format!(", hạn {}", fmt_d(&x))).unwrap_or_default()),
            None => String::new(),
        };
        let mut tx = svc.begin().await?;
        db::update(
            &mut tx,
            "doc_incoming",
            id,
            vec![("dept_note", msg.clone().into()), ("dept_note_by", u.id.into()), ("dept_note_at", t.clone().into()), ("updated_at", t.into())],
        )
        .await
        .map_err(ise)?;
        if let Some(a) = assignee {
            add_assignee(&mut tx, id, Some(a), db::id_of(&d, "main_dept_id"), "handler", Some(&msg), u.id).await.map_err(ise)?;
        }
        hist_on(&mut tx, "in", id, u.id, "dept_opinion", &format!("ý kiến lãnh đạo phòng: “{msg}”{tail}")).await.map_err(ise)?;
        tx.commit().await.map_err(ise)?;
    } else {
        if !svc.is_assignee(id, u.id, &["main", "collab", "handler"]).await {
            return Err(deny("Bạn không được phân công xử lý văn bản này"));
        }
        let mut tx = svc.begin().await?;
        db::update(
            &mut tx,
            "doc_incoming",
            id,
            vec![("handler_note", msg.clone().into()), ("handler_note_by", u.id.into()), ("handler_note_at", t.clone().into()), ("updated_at", t.into())],
        )
        .await
        .map_err(ise)?;
        hist_on(&mut tx, "in", id, u.id, "handler_opinion", &format!("đề xuất giải quyết: “{msg}”")).await.map_err(ise)?;
        tx.commit().await.map_err(ise)?;
    }
    svc.audit(u.id, "doc_incoming.opinion", "doc_incoming", id, "Ý kiến trên văn bản đến").await;
    reply(json!({ "ok": true, "task_id": sub_task_id }))
}

pub(super) async fn complete(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    let allowed = svc.is_main_or_head(&u, &d)
        || svc.is_assignee(id, u.id, &["main", "handler"]).await
        || u.can(PERM_IN_MANAGE)
        || svc.can_direct(&u, &d).await;
    if !allowed {
        return Err(deny("Chỉ người chủ trì, văn thư hoặc lãnh đạo được xác nhận hoàn thành xử lý"));
    }
    if db::s(&d, "status") != "processing" {
        return Err(bad("Văn bản không ở trạng thái đang xử lý"));
    }
    let result = need(&b, "result", 10000, "kết quả xử lý")?;
    let reply_id = db::id_of(&b, "reply_outgoing_id");
    if let Some(o) = reply_id {
        if !svc.can_view_out(&u, o).await {
            return Err(bad("Văn bản đi trả lời không hợp lệ"));
        }
    }
    let t = now_str();
    let mut tx = svc.begin().await?;
    db::update(
        &mut tx,
        "doc_incoming",
        id,
        vec![
            ("status", "done".into()),
            ("result", result.clone().into()),
            ("completed_at", t.clone().into()),
            ("completed_by", u.id.into()),
            ("reply_outgoing_id", reply_id.or_else(|| db::id_of(&d, "reply_outgoing_id")).into()),
            ("updated_at", t.into()),
        ],
    )
    .await
    .map_err(ise)?;
    if let Some(o) = reply_id {
        db::exec(&mut tx, "UPDATE doc_outgoing SET reply_to_incoming_id = COALESCE(reply_to_incoming_id, ?) WHERE id = ?", &p![id, o]).await.map_err(ise)?;
    }
    hist_on(&mut tx, "in", id, u.id, "complete", &format!("hoàn thành xử lý: {result}")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc_incoming.complete", "doc_incoming", id, "Hoàn thành xử lý văn bản đến").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn reopen(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) && !svc.can_direct(&u, &d).await {
        return Err(deny("không đủ quyền"));
    }
    if !matches!(db::s(&d, "status").as_str(), "done" | "archived") {
        return Err(bad("Văn bản đang trong quá trình xử lý"));
    }
    let note = need(&b, "note", 2000, "lý do")?;
    let status = if db::id_of(&d, "main_user_id").is_some() { "processing" } else { "registered" };
    svc.one("UPDATE doc_incoming SET status = ?, completed_at = NULL, updated_at = ? WHERE id = ? RETURNING id", &p![status, now_str(), id])
        .await
        .map_err(ise)?;
    svc.hist("in", id, u.id, "reopen", &format!("mở lại để xử lý tiếp: {note}")).await;
    svc.audit(u.id, "doc_incoming.reopen", "doc_incoming", id, "Mở lại văn bản đến").await;
    reply(json!({ "ok": true, "status": status }))
}

/// Văn thư lưu văn bản chỉ để biết (không trình, không giao xử lý).
pub(super) async fn archive(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = svc.load_in(&u, id).await?;
    if !u.can(PERM_IN_MANAGE) {
        return Err(deny("không đủ quyền"));
    }
    if !matches!(db::s(&d, "status").as_str(), "registered" | "pending_direction") {
        return Err(bad("Văn bản đã được chỉ đạo xử lý"));
    }
    let note = text(&b, "note", 2000);
    svc.one(
        "UPDATE doc_incoming SET status = 'archived', archived_note = ?, updated_at = ? WHERE id = ? RETURNING id",
        &p![note.clone().unwrap_or_else(|| "Lưu, để biết".into()), now_str(), id],
    )
    .await
    .map_err(ise)?;
    let tail = note.map(|n| format!(": {n}")).unwrap_or_default();
    svc.hist("in", id, u.id, "archive", &format!("lưu văn bản (chỉ để biết){tail}")).await;
    svc.audit(u.id, "doc_incoming.archive", "doc_incoming", id, "Lưu văn bản đến").await;
    reply(json!({ "ok": true }))
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{list, counts, issuers, next_number, options, create, detail, update_doc, remove, viewers, submit, direct, forward, opinion, complete, reopen, archive};
}

#[cfg(test)]
mod unit {
    use super::*;

    fn doc(secrecy: &str) -> Value {
        serde_json::from_str(&format!(
            r#"{{"id":8,"number":21,"year":2026,"symbol":"33/CV-STC","issuer":"Sở Tài chính","doc_date":"2026-04-01","received_date":"2026-04-03",
                "summary":"Trích yếu riêng","secrecy":"{secrecy}"}}"#
        ))
        .unwrap()
    }

    #[test]
    fn mo_ta_cong_viec_van_ban_thuong_ghi_du() {
        let t = task_description(&doc("normal"), "Giám đốc A", "Khẩn trương xử lý");
        for part in ["Văn bản đến số 21/2026 (ngày đến 03/04/2026)", "Số, ký hiệu: 33/CV-STC ngày 01/04/2026 của Sở Tài chính", "Trích yếu: Trích yếu riêng",
                     "Ý kiến chỉ đạo của Giám đốc A: Khẩn trương xử lý", "Xem văn bản: /#/docs/incoming/8"] {
            assert!(t.contains(part), "thiếu “{part}” trong {t}");
        }
    }

    #[test]
    fn mo_ta_cong_viec_van_ban_mat_chi_ghi_so_den() {
        for secrecy in ["confidential", "secret", "top_secret"] {
            let t = task_description(&doc(secrecy), "Giám đốc A", "Khẩn trương xử lý");
            assert_eq!(t, "Văn bản đến số 21/2026: văn bản mật — xem trong Văn thư.\nXem văn bản: /#/docs/incoming/8");
        }
    }
}
