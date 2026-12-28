//! MỞ RỘNG — khớp `routes-ext.js`/`service-ext.js`: hiệu lực & liên kết văn bản, nhãn, trường tùy chỉnh.
//!
//! Liên kết thay thế / bãi bỏ: văn bản cũ tự hết hiệu lực từ ngày văn bản mới có hiệu lực (áp dụng khi
//! văn bản mới đã ban hành). CHƯA port: xem tệp văn bản mật có dấu chìm (cần thư viện PDF + kho tệp).

use super::db::{self, p, P};
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Path, Query, State};
use axum::routing::{delete, get, put};
use std::collections::HashMap;

type Qs = Query<HashMap<String, String>>;
type Svc = State<DocsService>;

const KINDS: &[&str] = &["in", "out", "internal"];
const REL: &[(&str, &str, &str)] = &[
    ("replace", "Thay thế", "Bị thay thế bởi"),
    ("amend", "Sửa đổi, bổ sung", "Được sửa đổi, bổ sung bởi"),
    ("repeal", "Bãi bỏ", "Bị bãi bỏ bởi"),
];
const COLORS: &[&str] = &["blue", "green", "orange", "red", "violet", "cyan", "gray"];
const CF_TYPES: &[&str] = &["text", "textarea", "number", "date", "select"];

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/links/options", get(link_options))
        .route("/api/docs/links/{kind}/{id}", get(links).post(link_add))
        .route("/api/docs/links/{kind}/{id}/validity", put(validity_set))
        .route("/api/docs/links/{kind}/{id}/{rid}", delete(link_remove))
        .route("/api/docs/tags", get(tags).post(tag_create))
        .route("/api/docs/tags/{tid}", put(tag_update).delete(tag_delete))
        .route("/api/docs/tags-of/{kind}/{id}", put(tags_of_set))
        .route("/api/docs/custom-fields", get(fields).post(field_create))
        .route("/api/docs/custom-fields/{tid}", put(field_update).delete(field_delete))
        .route("/api/docs/custom/{kind}/{id}", put(custom_set))
}

fn table(kind: &str) -> &'static str {
    match kind {
        "in" => "doc_incoming",
        "out" => "doc_outgoing",
        _ => "doc_internal",
    }
}
fn rel_of(code: &str) -> Option<&'static (&'static str, &'static str, &'static str)> {
    REL.iter().find(|r| r.0 == code)
}

async fn get_doc(svc: &DocsService, kind: &str, id: i64) -> Option<Value> {
    if !KINDS.contains(&kind) {
        return None;
    }
    svc.one(&format!("SELECT * FROM {} WHERE id = ? AND deleted_at IS NULL", table(kind)), &p![id]).await.ok().flatten()
}
async fn can_view(svc: &DocsService, u: &User, kind: &str, id: i64) -> bool {
    match kind {
        "in" => svc.can_view_in(u, id).await,
        "out" => svc.can_view_out(u, id).await,
        "internal" => internal::can_view(svc, u, id).await,
        _ => false,
    }
}
async fn load(svc: &DocsService, u: &User, kind: &str, id: i64) -> Result<Value, Response> {
    let d = get_doc(svc, kind, id).await.ok_or_else(|| missing("Không tìm thấy văn bản"))?;
    if !can_view(svc, u, kind, id).await {
        return Err(deny("Bạn không có quyền xem văn bản này"));
    }
    Ok(d)
}
/// Người quản lý hiệu lực, liên kết: văn thư của sổ tương ứng (hoặc người soạn khi còn dự thảo).
fn can_manage(u: &User, kind: &str, d: &Value) -> bool {
    let own_draft = DocsService::is_drafter(u, d) && matches!(db::s(d, "status").as_str(), "draft" | "returned");
    match kind {
        "in" => u.can(PERM_IN_MANAGE),
        "out" => u.can(PERM_OUT_ISSUE) || own_draft,
        _ => u.can(PERM_INT_ISSUE) || own_draft,
    }
}
fn can_tag(svc: &DocsService, u: &User, kind: &str, d: &Value) -> bool {
    can_manage(u, kind, d) || kind == "in" && svc.is_main_or_head(u, d)
}
/// Danh mục dùng chung (nhãn, trường tùy chỉnh): văn thư hoặc quản trị cấu hình.
fn can_setup(u: &User) -> bool {
    ["admin.settings.manage", PERM_IN_MANAGE, PERM_OUT_ISSUE, PERM_INT_ISSUE].iter().any(|x| u.can(x))
}
fn require_setup(u: &User) -> Result<(), Response> {
    if can_setup(u) {
        Ok(())
    } else {
        Err(deny("Chỉ văn thư hoặc quản trị được quản lý danh mục văn bản"))
    }
}

/// Danh sách chỉ dẫn phạm vi lưu hành hợp lệ của văn bản mật (khớp `marksOf` Node).
pub(super) fn marks_of(d: &Value) -> Vec<String> {
    serde_json::from_str::<Value>(&db::s(d, "secret_marks"))
        .ok()
        .and_then(|v| v.as_array().cloned())
        .map(|a| {
            a.into_iter()
                .filter_map(|x| x.as_str().map(str::to_string))
                .filter(|k| k == "recall" || k == "named")
                .collect()
        })
        .unwrap_or_default()
}

/// Trạng thái hiệu lực (None nếu đi/nội bộ chưa ban hành).
pub(super) fn validity_of(kind: &str, d: &Value) -> Option<&'static str> {
    if kind != "in" && db::s(d, "status") != "issued" {
        return None;
    }
    let today = today_str();
    let (from, to) = (db::s(d, "effective_date"), db::s(d, "expiry_date"));
    Some(if !to.is_empty() && to <= today {
        "expired"
    } else if from > today {
        "pending"
    } else {
        "active"
    })
}
/// Điều kiện lọc danh sách theo hiệu lực (`validity`) và nhãn (`tag`).
pub(super) fn list_filters(kind: &str, a: &str, q: &HashMap<String, String>, wh: &mut Vec<String>, ps: &mut Vec<P>) {
    let today = today_str();
    let issued = if kind == "in" { String::new() } else { format!("{a}.status = 'issued' AND ") };
    match q.get("validity").map(String::as_str) {
        Some("active") => {
            wh.push(format!("({issued}({a}.expiry_date IS NULL OR {a}.expiry_date > ?) AND ({a}.effective_date IS NULL OR {a}.effective_date <= ?))"));
            ps.extend(p![today.clone(), today]);
        }
        Some("expired") => {
            wh.push(format!("({a}.expiry_date IS NOT NULL AND {a}.expiry_date <= ?)"));
            ps.push(P::S(today));
        }
        Some("pending") => {
            wh.push(format!("({issued}{a}.effective_date IS NOT NULL AND {a}.effective_date > ?)"));
            ps.push(P::S(today));
        }
        _ => {}
    }
    if let Some(t) = q.get("tag").and_then(|x| x.parse::<i64>().ok()) {
        wh.push(format!("EXISTS (SELECT 1 FROM doc_tag_links tl WHERE tl.doc_kind = ? AND tl.doc_id = {a}.id AND tl.tag_id = ?)"));
        ps.extend(p![kind, t]);
    }
    // Trường tùy chỉnh `cf_<mã>=giá trị` (khớp `listFilters` Node): mã không có trong sổ thì bỏ qua.
    let mut keys: Vec<&String> = q.keys().filter(|k| k.starts_with("cf_")).collect();
    keys.sort();
    for key in keys.into_iter().take(10) {
        let code = &key[3..];
        let value = q[key].trim();
        if value.is_empty() || code.is_empty() || !code.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        let at = format!("json_extract({a}.custom_json, ?)");
        wh.push(format!(
            "NOT EXISTS (SELECT 1 FROM doc_custom_fields cf WHERE cf.kind = ? AND cf.code = ? AND cf.deleted_at IS NULL AND cf.active = 1 \
             AND COALESCE(CASE WHEN cf.field_type IN ('text','textarea') THEN {at} LIKE ? \
             WHEN cf.field_type = 'number' THEN CAST({at} AS REAL) = CAST(? AS REAL) ELSE {at} = ? END, 0) = 0)"
        ));
        let path = format!("$.{code}");
        ps.extend(p![kind, code, path.clone(), format!("%{value}%"), path.clone(), value.replace(',', "."), path, value]);
    }
}

/// Chỉ dẫn phạm vi lưu hành gửi lên → chuỗi JSON để lưu; không gửi mảng → None (giữ nguyên).
pub(super) fn norm_marks(b: &Value) -> Option<String> {
    let a = b.get("secret_marks")?.as_array()?;
    let mut out: Vec<&str> = vec![];
    for k in a.iter().filter_map(Value::as_str).filter(|k| *k == "recall" || *k == "named") {
        if !out.contains(&k) {
            out.push(k);
        }
    }
    Some(json!(out).to_string())
}

/// Ngày hết thời hạn bảo vệ mặc định: ngày văn bản + số năm theo độ mật (cấu hình `docs.secret_term_years`).
pub(super) async fn default_secret_until(svc: &DocsService, secrecy: &str, from: &str) -> Option<String> {
    let base = match secrecy {
        "confidential" => 10,
        "secret" => 20,
        "top_secret" => 30,
        _ => return None,
    };
    let years = svc
        .setting("docs.secret_term_years")
        .await
        .and_then(|v| v.get(secrecy).and_then(Value::as_i64))
        .filter(|x| *x > 0)
        .unwrap_or(base);
    add_years(from, years)
}
/// Cộng số năm vào ngày `YYYY-MM-DD`; 29/02 rơi vào năm thường thì sang 01/03 (như `Date.setFullYear`).
fn add_years(from: &str, years: i64) -> Option<String> {
    let y: i64 = from.get(0..4)?.parse().ok()?;
    let md = from.get(4..10)?;
    let y = y + years;
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let md = if md == "-02-29" && !leap { "-03-01" } else { md };
    Some(format!("{y:04}{md}"))
}

/// Gắn lại toàn bộ nhãn của một văn bản (nhãn đã xóa bị bỏ qua).
pub(super) async fn set_tags(c: &mut sqlx::SqliteConnection, kind: &str, id: i64, tag_ids: &[i64]) -> Result<(), sqlx::Error> {
    db::exec(c, "DELETE FROM doc_tag_links WHERE doc_kind = ? AND doc_id = ?", &p![kind, id]).await?;
    for t in tag_ids {
        db::exec(c, "INSERT OR IGNORE INTO doc_tag_links (tag_id, doc_kind, doc_id) SELECT id, ?, ? FROM doc_tags WHERE id = ? AND deleted_at IS NULL", &p![kind, id, *t]).await?;
    }
    Ok(())
}

/// Nhãn ngắn của một văn bản; trích yếu chỉ hiện khi được xem và không mật.
pub(super) async fn doc_ref(svc: &DocsService, u: &User, kind: &str, id: i64) -> Option<Value> {
    let d = get_doc(svc, kind, id).await?;
    let can = can_view(svc, u, kind, id).await;
    let t = type_name(&db::s(&d, "type_code"));
    let symbol = db::s(&d, "symbol");
    let dated = |k: &str| Some(db::s(&d, k)).filter(|x| !x.is_empty()).map(|x| format!(" ngày {}", fmt_d(&x))).unwrap_or_default();
    let label = match kind {
        "in" => format!(
            "{t} số {}{} của {} (số đến {}/{})",
            if symbol.is_empty() { "(không số)" } else { &symbol },
            dated("doc_date"),
            db::s(&d, "issuer"),
            db::i(&d, "number"),
            db::i(&d, "year")
        ),
        "out" if !symbol.is_empty() => format!("{t} số {symbol}{}", dated("issued_date")),
        "out" => format!("Dự thảo {} #{id}", t.to_lowercase()),
        _ if !symbol.is_empty() => format!("{t} số {symbol}{} (nội bộ)", dated("issued_date")),
        _ => format!("Dự thảo nội bộ #{id}"),
    };
    let secret = !matches!(db::s(&d, "secrecy").as_str(), "" | "normal");
    let path = match kind {
        "in" => "incoming",
        "out" => "outgoing",
        _ => "internal",
    };
    Some(json!({ "kind": kind, "id": id, "label": label, "summary": if can && !secret { d["summary"].clone() } else { Value::Null },
                 "can_view": can, "link": format!("/docs/{path}/{id}"), "effective_date": d["effective_date"], "expiry_date": d["expiry_date"],
                 "validity": validity_of(kind, &d), "status": d["status"] }))
}

async fn relations(svc: &DocsService, u: &User, kind: &str, id: i64) -> Result<Vec<Value>, Response> {
    let rows = svc
        .all(
            "SELECT * FROM doc_relations WHERE deleted_at IS NULL AND ((from_kind = ? AND from_id = ?) OR (to_kind = ? AND to_id = ?)) ORDER BY id",
            &p![kind, id, kind, id],
        )
        .await
        .map_err(ise)?;
    let mut out = vec![];
    for r in rows {
        let outward = db::s(&r, "from_kind") == kind && db::i(&r, "from_id") == id;
        let (k, i) = if outward { ("to_kind", "to_id") } else { ("from_kind", "from_id") };
        let Some(other) = doc_ref(svc, u, &db::s(&r, k), db::i(&r, i)).await else { continue };
        let rel = rel_of(&db::s(&r, "rel_type"));
        out.push(json!({ "id": r["id"], "rel_type": r["rel_type"], "direction": if outward { "from" } else { "to" },
            "label": rel.map_or("", |x| if outward { x.1 } else { x.2 }), "note": r["note"], "effective_date": r["effective_date"],
            "created_at": r["created_at"], "created_by": r["created_by"], "other": other }));
    }
    Ok(out)
}

/// Hệ quả thay thế / bãi bỏ: văn bản cũ hết hiệu lực từ ngày văn bản mới có hiệu lực.
async fn apply(svc: &DocsService, u: &User, rel_id: i64) -> Result<Option<String>, Response> {
    let Some(rel) = svc.one("SELECT * FROM doc_relations WHERE id = ? AND deleted_at IS NULL", &p![rel_id]).await.map_err(ise)? else { return Ok(None) };
    let code = db::s(&rel, "rel_type");
    if !matches!(code.as_str(), "replace" | "repeal") {
        return Ok(None);
    }
    let (fk, fid, tk, tid) = (db::s(&rel, "from_kind"), db::i(&rel, "from_id"), db::s(&rel, "to_kind"), db::i(&rel, "to_id"));
    let (Some(from), Some(to)) = (get_doc(svc, &fk, fid).await, get_doc(svc, &tk, tid).await) else { return Ok(None) };
    let eff = [db::s(&rel, "effective_date"), db::s(&from, "effective_date"), db::s(&from, "issued_date"), db::s(&from, "doc_date")]
        .into_iter()
        .find(|x| !x.is_empty())
        .unwrap_or_else(today_str);
    let source = doc_ref(svc, u, &fk, fid).await.map(|x| db::s(&x, "label")).unwrap_or_else(|| format!("văn bản #{fid}"));
    let note: String = format!("{} {source}", rel_of(&code).map_or("", |x| x.2)).chars().take(500).collect();
    let old = db::s(&to, "expiry_date");
    let keep = !old.is_empty() && old <= eff;
    let applied = if keep { old.clone() } else { eff.clone() };
    let mut tx = svc.begin().await?;
    db::update(&mut tx, table(&tk), tid, vec![("expiry_date", applied.clone().into()), ("validity_note", note.clone().into()), ("updated_at", now_str().into())])
        .await
        .map_err(ise)?;
    db::update(&mut tx, "doc_relations", rel_id, vec![("prev_expiry", Some(old).filter(|x| !x.is_empty()).into()), ("applied_expiry", applied.into())])
        .await
        .map_err(ise)?;
    hist_on(&mut tx, &tk, tid, u.id, "validity", &format!("hết hiệu lực từ ngày {}: {note}", fmt_d(&eff))).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    Ok(Some(eff))
}
/// Gọi khi văn bản đi / nội bộ được ban hành: áp dụng các liên kết đang chờ.
pub(super) async fn apply_pending(svc: &DocsService, u: &User, kind: &str, id: i64) {
    let rows = svc
        .all("SELECT id FROM doc_relations WHERE deleted_at IS NULL AND from_kind = ? AND from_id = ? AND rel_type IN ('replace','repeal')", &p![kind, id])
        .await
        .unwrap_or_default();
    for r in rows {
        if apply(svc, u, db::i(&r, "id")).await.is_err() {
            tracing::warn!("docs: không áp dụng được liên kết {} của {kind}#{id}", db::i(&r, "id"));
        }
    }
}

pub(super) async fn link_options(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let like = q.get("q").map(|x| x.trim()).filter(|x| !x.is_empty()).map(|x| format!("%{}%", x.chars().take(100).collect::<String>()));
    let mut out = vec![];
    for (kind, alias, extra, cols) in [
        ("in", "i", "", &["symbol", "summary", "issuer"][..]),
        ("out", "o", " AND o.status = 'issued'", &["symbol", "summary"][..]),
        ("internal", "n", " AND n.status = 'issued'", &["symbol", "summary"][..]),
    ] {
        let vis = match kind {
            "in" => svc.in_visible(&u),
            "out" => svc.out_visible(&u),
            _ => internal::visible(&u),
        };
        let mut sql = format!("SELECT {alias}.id FROM {} {alias} WHERE {alias}.deleted_at IS NULL{extra} AND {}", table(kind), vis.sql);
        let mut ps = vis.ps;
        if let Some(l) = &like {
            // Văn bản mật không tìm được theo trích yếu (tránh dò nội dung).
            let conds: Vec<String> = cols.iter().map(|c| {
                if *c == "summary" && kind != "internal" { format!("({alias}.secrecy = 'normal' AND {alias}.{c} LIKE ?)") } else { format!("{alias}.{c} LIKE ?") }
            }).collect();
            sql.push_str(&format!(" AND ({})", conds.join(" OR ")));
            ps.extend(cols.iter().map(|_| P::from(l)));
        }
        sql.push_str(&format!(" ORDER BY {alias}.id DESC LIMIT 150"));
        for r in svc.all(&sql, &ps).await.map_err(ise)? {
            if let Some(x) = doc_ref(&svc, &u, kind, db::i(&r, "id")).await {
                let mut label = db::s(&x, "label");
                let summary = db::s(&x, "summary");
                if !summary.is_empty() {
                    label.push_str(&format!(" – {}", summary.chars().take(90).collect::<String>()));
                }
                out.push(json!({ "kind": kind, "id": x["id"], "label": label, "validity": x["validity"] }));
            }
        }
    }
    reply(json!(out))
}

pub(super) async fn links(State(svc): Svc, AuthUser(u): AuthUser, Path((kind, id)): Path<(String, i64)>) -> Res {
    let d = load(&svc, &u, &kind, id).await?;
    let type_code = db::s(&d, "type_code");
    reply(json!({
        "effective_date": d["effective_date"], "expiry_date": d["expiry_date"], "validity_note": d["validity_note"],
        "validity": validity_of(&kind, &d), "relations": relations(&svc, &u, &kind, id).await?,
        "can_manage": can_manage(&u, &kind, &d), "can_tag": can_tag(&svc, &u, &kind, &d),
        "tags": tags_of(&svc, &kind, id).await?, "custom": custom_of(&d),
        "fields": field_list(&svc, &kind, Some(&type_code), false).await?,
    }))
}

pub(super) async fn link_add(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, id)): Path<(String, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, &kind, id).await?;
    if !can_manage(&u, &kind, &d) {
        return Err(deny("Bạn không được quản lý liên kết của văn bản này"));
    }
    let to_kind = one_of(&b, "to_kind", KINDS, "Loại văn bản liên kết")?.ok_or_else(|| bad("Thiếu loại văn bản liên kết"))?;
    let to_id = db::id_of(&b, "to_id").ok_or_else(|| bad("Thiếu văn bản liên kết"))?;
    let rel = rel_of(&db::s(&b, "rel_type")).ok_or_else(|| bad("Loại liên kết không hợp lệ"))?;
    if kind == to_kind && id == to_id {
        return Err(bad("Không liên kết văn bản với chính nó"));
    }
    load(&svc, &u, &to_kind, to_id).await?;
    let pair = "SELECT 1 FROM doc_relations WHERE deleted_at IS NULL AND from_kind = ? AND from_id = ? AND to_kind = ? AND to_id = ?";
    if svc.exists(&format!("{pair} AND rel_type = ?"), &p![kind.as_str(), id, to_kind.as_str(), to_id, rel.0]).await {
        return Err(crate::auth::err(StatusCode::CONFLICT, "Liên kết này đã có"));
    }
    if svc.exists(pair, &p![to_kind.as_str(), to_id, kind.as_str(), id]).await {
        return Err(bad("Hai văn bản đã liên kết theo chiều ngược lại"));
    }
    let effective = date(&b, "effective_date", "Ngày có hiệu lực")?;
    let other = doc_ref(&svc, &u, &to_kind, to_id).await.map(|x| db::s(&x, "label")).unwrap_or_default();
    let this = doc_ref(&svc, &u, &kind, id).await.map(|x| db::s(&x, "label")).unwrap_or_default();
    let mut tx = svc.begin().await?;
    let rid = db::insert(&mut tx, "doc_relations", vec![
        ("from_kind", kind.as_str().into()),
        ("from_id", id.into()),
        ("to_kind", to_kind.as_str().into()),
        ("to_id", to_id.into()),
        ("rel_type", rel.0.into()),
        ("note", text(&b, "note", 1000).into()),
        ("effective_date", effective.into()),
        ("created_by", u.id.into()),
        ("created_at", now_str().into()),
    ])
    .await
    .map_err(ise)?;
    hist_on(&mut tx, &kind, id, u.id, "relation", &format!("{} {other}", rel.1.to_lowercase())).await.map_err(ise)?;
    hist_on(&mut tx, &to_kind, to_id, u.id, "relation", &format!("{} {this}", rel.2.to_lowercase())).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    // Dự thảo chưa ban hành → hệ quả áp dụng khi ban hành.
    let applied = if kind == "in" || db::s(&d, "status") == "issued" { apply(&svc, &u, rid).await? } else { None };
    svc.audit(u.id, "doc.relation.add", table(&kind), id, "Liên kết văn bản").await;
    reply(json!({ "ok": true, "id": rid, "expiry_applied": applied }))
}

pub(super) async fn link_remove(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, id, rid)): Path<(String, i64, i64)>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, &kind, id).await?;
    if !can_manage(&u, &kind, &d) {
        return Err(deny("Bạn không được quản lý liên kết của văn bản này"));
    }
    let r = svc
        .one("SELECT * FROM doc_relations WHERE id = ? AND deleted_at IS NULL", &p![rid])
        .await
        .map_err(ise)?
        .filter(|r| db::s(r, "from_kind") == kind && db::i(r, "from_id") == id || db::s(r, "to_kind") == kind && db::i(r, "to_id") == id)
        .ok_or_else(|| missing("Không tìm thấy liên kết"))?;
    let (fk, fid, tk, tid) = (db::s(&r, "from_kind"), db::i(&r, "from_id"), db::s(&r, "to_kind"), db::i(&r, "to_id"));
    let applied = db::s(&r, "applied_expiry");
    // Khôi phục ngày hết hiệu lực nếu chính liên kết này đã đặt.
    let restore = !applied.is_empty() && get_doc(&svc, &tk, tid).await.is_some_and(|x| db::s(&x, "expiry_date") == applied);
    let name = rel_of(&db::s(&r, "rel_type")).map_or("", |x| x.1).to_lowercase();
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_relations", rid, vec![("deleted_at", now_str().into()), ("deleted_by", u.id.into())]).await.map_err(ise)?;
    if restore {
        db::update(&mut tx, table(&tk), tid, vec![("expiry_date", P::from(&r["prev_expiry"])), ("validity_note", P::N), ("updated_at", now_str().into())])
            .await
            .map_err(ise)?;
    }
    hist_on(&mut tx, &fk, fid, u.id, "relation", &format!("gỡ liên kết “{name}”")).await.map_err(ise)?;
    hist_on(&mut tx, &tk, tid, u.id, "relation", &format!("gỡ liên kết “{name}”")).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc.relation.remove", table(&kind), id, "Gỡ liên kết văn bản").await;
    reply(json!({ "ok": true }))
}

pub(super) async fn validity_set(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, id)): Path<(String, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, &kind, id).await?;
    if !can_manage(&u, &kind, &d) {
        return Err(deny("Bạn không được sửa hiệu lực của văn bản này"));
    }
    let pick = |k: &str, label: &str| -> Result<Option<String>, Response> {
        if b.get(k).is_some() { date(&b, k, label) } else { Ok(Some(db::s(&d, k)).filter(|x| !x.is_empty())) }
    };
    let from = pick("effective_date", "Ngày có hiệu lực")?;
    let to = pick("expiry_date", "Ngày hết hiệu lực")?;
    if matches!((&from, &to), (Some(a), Some(z)) if z <= a) {
        return Err(bad("Ngày hết hiệu lực phải sau ngày có hiệu lực"));
    }
    let msg = format!(
        "cập nhật hiệu lực: {}{}",
        from.as_ref().map_or_else(|| "không ghi ngày hiệu lực".into(), |x| format!("có hiệu lực từ {}", fmt_d(x))),
        to.as_ref().map(|x| format!(", hết hiệu lực từ {}", fmt_d(x))).unwrap_or_default()
    );
    let mut set: Vec<(&str, P)> = vec![("effective_date", from.into()), ("expiry_date", to.into()), ("updated_at", now_str().into())];
    if b.get("validity_note").is_some() {
        set.push(("validity_note", text(&b, "validity_note", 500).into()));
    }
    let mut tx = svc.begin().await?;
    db::update(&mut tx, table(&kind), id, set).await.map_err(ise)?;
    hist_on(&mut tx, &kind, id, u.id, "validity", &msg).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc.validity", table(&kind), id, "Cập nhật hiệu lực văn bản").await;
    let fresh = get_doc(&svc, &kind, id).await.unwrap_or(Value::Null);
    reply(json!({ "ok": true, "validity": validity_of(&kind, &fresh) }))
}

// ── Nhãn ─────────────────────────────────────────────────────────────────────────────────────
async fn tags_of(svc: &DocsService, kind: &str, id: i64) -> Result<Vec<Value>, Response> {
    svc.all(
        "SELECT t.id, t.name, t.color FROM doc_tag_links l JOIN doc_tags t ON t.id = l.tag_id AND t.deleted_at IS NULL \
         WHERE l.doc_kind = ? AND l.doc_id = ? ORDER BY t.sort_order, t.name",
        &p![kind, id],
    )
    .await
    .map_err(ise)
}
pub(super) async fn tags(State(svc): Svc, AuthUser(_u): AuthUser) -> Res {
    let rows = svc
        .all(
            "SELECT t.id, t.name, t.color, t.sort_order, (SELECT COUNT(*) FROM doc_tag_links l WHERE l.tag_id = t.id) AS count \
             FROM doc_tags t WHERE t.deleted_at IS NULL ORDER BY t.sort_order, t.name",
            &[],
        )
        .await
        .map_err(ise)?;
    reply(json!(rows))
}
async fn get_tag(svc: &DocsService, id: i64) -> Result<Value, Response> {
    svc.one("SELECT * FROM doc_tags WHERE id = ? AND deleted_at IS NULL", &p![id]).await.map_err(ise)?.ok_or_else(|| missing("Không tìm thấy nhãn"))
}
async fn tag_name_used(svc: &DocsService, name: &str, except: i64) -> bool {
    svc.exists("SELECT 1 FROM doc_tags WHERE name = ? AND id <> ? AND deleted_at IS NULL", &p![name, except]).await
}
fn tag_cols(b: &Value) -> Result<Vec<(&'static str, P)>, Response> {
    let mut set: Vec<(&'static str, P)> = vec![];
    if b.get("name").is_some() {
        set.push(("name", need(b, "name", 60, "tên nhãn")?.into()));
    }
    if let Some(c) = one_of(b, "color", COLORS, "Màu")? {
        set.push(("color", c.into()));
    }
    if let Some(v) = b.get("sort_order").and_then(Value::as_i64).filter(|x| (0..=9999).contains(x)) {
        set.push(("sort_order", v.into()));
    }
    Ok(set)
}
pub(super) async fn tag_create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    let name = need(&b, "name", 60, "tên nhãn")?;
    if tag_name_used(&svc, &name, 0).await {
        return Err(crate::auth::err(StatusCode::CONFLICT, "Nhãn đã có"));
    }
    let mut set = tag_cols(&b)?;
    if !set.iter().any(|x| x.0 == "color") {
        set.push(("color", "blue".into()));
    }
    let t = now_str();
    set.extend([("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_at", t.into())]);
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    let id = db::insert(&mut c, "doc_tags", set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.tag.create", "doc_tag", id, &format!("Thêm nhãn: {name}")).await;
    reply(json!({ "id": id }))
}
async fn tag_update(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    get_tag(&svc, tid).await?;
    let mut set = tag_cols(&b)?;
    if let Some((_, P::S(n))) = set.iter().find(|x| x.0 == "name") {
        if tag_name_used(&svc, n, tid).await {
            return Err(crate::auth::err(StatusCode::CONFLICT, "Nhãn đã có"));
        }
    }
    set.push(("updated_at", now_str().into()));
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_tags", tid, set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.tag.update", "doc_tag", tid, "Sửa nhãn").await;
    reply(json!({ "ok": true }))
}
async fn tag_delete(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    get_tag(&svc, tid).await?;
    let mut tx = svc.begin().await?;
    db::update(&mut tx, "doc_tags", tid, vec![("deleted_at", now_str().into())]).await.map_err(ise)?;
    db::exec(&mut tx, "DELETE FROM doc_tag_links WHERE tag_id = ?", &p![tid]).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    svc.audit(u.id, "doc.tag.delete", "doc_tag", tid, "Xóa nhãn").await;
    reply(json!({ "ok": true }))
}
pub(super) async fn tags_of_set(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, id)): Path<(String, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, &kind, id).await?;
    if !can_tag(&svc, &u, &kind, &d) {
        return Err(deny("Bạn không được gắn nhãn văn bản này"));
    }
    let wanted = ids(&b, "tag_ids");
    let mut tx = svc.begin().await?;
    set_tags(&mut tx, &kind, id, &wanted).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    refresh(&svc, &kind, id).await;
    svc.audit(u.id, "doc.tags", table(&kind), id, "Gắn nhãn văn bản").await;
    reply(json!({ "ok": true, "tags": tags_of(&svc, &kind, id).await? }))
}

/// `refresh(kind, id)` của `routes-ext.js`: dựng lại `search_text` sau khi đổi nhãn hoặc trường tùy chỉnh.
pub(super) async fn refresh(svc: &DocsService, kind: &str, id: i64) {
    match kind {
        "in" => super::incoming::refresh_search(svc, id).await,
        "out" => super::outgoing::refresh_search(svc, id).await,
        _ => super::internal::refresh_search(svc, id).await,
    }
}

/// `extraSearch` của `service-ext.js`: giá trị các trường tùy chỉnh + tên nhãn, nối bằng " | ".
/// Thiếu phần này thì `?q=` không tìm được văn bản theo tên nhãn hay theo giá trị trường tùy chỉnh.
pub(super) async fn extra_search(svc: &DocsService, kind: &str, d: &Value) -> String {
    let mut parts: Vec<String> = custom_of(d)
        .as_object()
        .map(|m| {
            m.values()
                .map(|v| match v {
                    Value::String(x) => x.clone(),
                    Value::Null => String::new(),
                    other => other.to_string(),
                })
                .collect()
        })
        .unwrap_or_default();
    if let Ok(tags) = tags_of(svc, kind, db::i(d, "id")).await {
        parts.extend(tags.iter().map(|t| db::s(t, "name")));
    }
    parts.join(" | ")
}

// ── Trường tùy chỉnh ─────────────────────────────────────────────────────────────────────────
pub(super) fn custom_of(d: &Value) -> Value {
    serde_json::from_str::<Value>(&db::s(d, "custom_json")).ok().filter(Value::is_object).unwrap_or_else(|| json!({}))
}
pub(super) async fn field_list(svc: &DocsService, kind: &str, type_code: Option<&str>, all: bool) -> Result<Vec<Value>, Response> {
    let active = if all { "" } else { " AND active = 1" };
    let rows = svc
        .all(&format!("SELECT * FROM doc_custom_fields WHERE deleted_at IS NULL AND kind = ?{active} ORDER BY sort_order, id"), &p![kind])
        .await
        .map_err(ise)?;
    Ok(rows
        .into_iter()
        .filter(|f| type_code.is_none_or(|t| db::s(f, "type_code").is_empty() || db::s(f, "type_code") == t))
        .map(|mut f| {
            f["options"] = serde_json::from_str(&db::s(&f, "options")).unwrap_or_else(|_| json!([]));
            f["required"] = json!(db::i(&f, "required") != 0);
            f["active"] = json!(db::i(&f, "active") != 0);
            f
        })
        .collect())
}
pub(super) async fn fields(State(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Res {
    let all = q.get("all").map(String::as_str) == Some("1") && can_setup(&u);
    let type_code = q.get("type_code").map(String::as_str).filter(|x| !x.is_empty());
    let mut out = vec![];
    match q.get("kind").map(String::as_str).filter(|k| KINDS.contains(k)) {
        Some(k) => out = field_list(&svc, k, type_code, all).await?,
        None => {
            for k in KINDS {
                out.extend(field_list(&svc, k, None, all).await?);
            }
        }
    }
    reply(json!(out))
}
fn field_cols(b: &Value) -> Result<Vec<(&'static str, P)>, Response> {
    let mut set: Vec<(&'static str, P)> = vec![];
    if b.get("type_code").is_some() {
        let t = text(b, "type_code", 20);
        if t.as_ref().is_some_and(|x| type_of(x).is_none()) {
            return Err(bad("Loại văn bản không hợp lệ"));
        }
        set.push(("type_code", t.into()));
    }
    if b.get("label").is_some() {
        set.push(("label", need(b, "label", 100, "tên trường")?.into()));
    }
    if let Some(t) = one_of(b, "field_type", CF_TYPES, "Kiểu dữ liệu")? {
        set.push(("field_type", t.into()));
    }
    if let Some(a) = b.get("options").and_then(Value::as_array) {
        let mut opts: Vec<String> = vec![];
        for x in a.iter().filter_map(Value::as_str).map(str::trim).filter(|x| !x.is_empty()) {
            if opts.len() < 100 && !opts.iter().any(|o| o == x) {
                opts.push(x.to_string());
            }
        }
        if db::s(b, "field_type") == "select" && opts.is_empty() {
            return Err(bad("Danh sách chọn cần ít nhất một lựa chọn"));
        }
        set.push(("options", json!(opts).to_string().into()));
    }
    for k in ["required", "active"] {
        if let Some(v) = b.get(k).and_then(Value::as_bool) {
            set.push((k, v.into()));
        }
    }
    if b.get("help").is_some() {
        set.push(("help", text(b, "help", 300).into()));
    }
    if let Some(v) = b.get("sort_order").and_then(Value::as_i64).filter(|x| (0..=9999).contains(x)) {
        set.push(("sort_order", v.into()));
    }
    Ok(set)
}
pub(super) async fn field_create(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    let kind = one_of(&b, "kind", KINDS, "Sổ văn bản")?.ok_or_else(|| bad("Thiếu sổ văn bản"))?;
    let label = need(&b, "label", 100, "tên trường")?;
    need(&b, "field_type", 20, "kiểu dữ liệu")?;
    // Mã trường sinh từ tên (bỏ dấu), duy nhất trong sổ.
    let base: String = unaccent(&label).split(|c: char| !c.is_ascii_alphanumeric()).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("_").chars().take(36).collect();
    let base = if base.is_empty() { "truong".to_string() } else { base };
    let mut code = base.clone();
    let mut n = 1;
    while svc.exists("SELECT 1 FROM doc_custom_fields WHERE kind = ? AND code = ? AND deleted_at IS NULL", &p![kind.as_str(), code.as_str()]).await {
        n += 1;
        code = format!("{base}_{n}");
    }
    let mut set = field_cols(&b)?;
    for (k, v) in [("active", 1), ("required", 0)] {
        if !set.iter().any(|x| x.0 == k) {
            set.push((k, P::I(v)));
        }
    }
    let t = now_str();
    set.extend([("kind", kind.into()), ("code", code.clone().into()), ("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_at", t.into())]);
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    let id = db::insert(&mut c, "doc_custom_fields", set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.custom_field.create", "doc_custom_field", id, &format!("Thêm trường: {label}")).await;
    reply(json!({ "id": id, "code": code }))
}
async fn field_exists(svc: &DocsService, id: i64) -> Result<(), Response> {
    if svc.exists("SELECT 1 FROM doc_custom_fields WHERE id = ? AND deleted_at IS NULL", &p![id]).await {
        Ok(())
    } else {
        Err(missing("Không tìm thấy trường"))
    }
}
async fn field_update(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    field_exists(&svc, tid).await?;
    let mut set = field_cols(&b)?;
    set.push(("updated_at", now_str().into()));
    let mut c = svc.pg.acquire().await.map_err(ise)?;
    db::update(&mut c, "doc_custom_fields", tid, set).await.map_err(ise)?;
    drop(c);
    svc.audit(u.id, "doc.custom_field.update", "doc_custom_field", tid, "Sửa trường tùy chỉnh").await;
    reply(json!({ "ok": true }))
}
async fn field_delete(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>) -> Res {
    require_csrf(&h)?;
    require_setup(&u)?;
    field_exists(&svc, tid).await?;
    svc.one("UPDATE doc_custom_fields SET deleted_at = ?, active = 0 WHERE id = ? RETURNING id", &p![now_str(), tid]).await.map_err(ise)?;
    svc.audit(u.id, "doc.custom_field.delete", "doc_custom_field", tid, "Xóa trường tùy chỉnh (giữ dữ liệu đã nhập)").await;
    reply(json!({ "ok": true }))
}
/// Kiểm và chuẩn hóa trường tùy chỉnh theo định nghĩa của sổ + loại văn bản; trường không gửi giữ giá trị cũ.
pub(super) async fn norm_custom(svc: &DocsService, kind: &str, type_code: &str, input: &Value, prev: &Value) -> Result<serde_json::Map<String, Value>, Response> {
    let input = input.as_object().ok_or_else(|| bad("Trường tùy chỉnh không hợp lệ"))?;
    let mut out = serde_json::Map::new();
    for f in field_list(svc, kind, Some(type_code), false).await? {
        let (code, label) = (db::s(&f, "code"), db::s(&f, "label"));
        let v = input.get(&code).or_else(|| prev.get(&code)).cloned().unwrap_or(Value::Null);
        let raw = match &v {
            Value::String(s) => s.trim().to_string(),
            Value::Number(n) => n.to_string(),
            _ => String::new(),
        };
        if raw.is_empty() {
            if f["required"] == json!(true) {
                return Err(bad(format!("Vui lòng nhập “{label}”")));
            }
            continue;
        }
        let value = match db::s(&f, "field_type").as_str() {
            "number" => json!(raw.replace(',', ".").parse::<f64>().ok().filter(|x| x.is_finite()).ok_or_else(|| bad(format!("“{label}” phải là số")))?),
            "date" => json!(date(&json!({ "d": raw }), "d", &label)?),
            "select" => {
                let options = f["options"].as_array().cloned().unwrap_or_default();
                if !options.is_empty() && !options.contains(&json!(raw)) {
                    return Err(bad(format!("“{label}” phải chọn trong danh sách")));
                }
                json!(raw)
            }
            "textarea" => json!(raw.chars().take(5000).collect::<String>()),
            _ => json!(raw.chars().take(500).collect::<String>()),
        };
        out.insert(code, value);
    }
    Ok(out)
}
pub(super) fn stored_custom(m: &serde_json::Map<String, Value>) -> Option<String> {
    (!m.is_empty()).then(|| Value::Object(m.clone()).to_string())
}
pub(super) async fn custom_set(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, id)): Path<(String, i64)>, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let d = load(&svc, &u, &kind, id).await?;
    if !can_manage(&u, &kind, &d) {
        return Err(deny("Bạn không được sửa thông tin bổ sung của văn bản này"));
    }
    let input = b.get("custom").ok_or_else(|| bad("Trường tùy chỉnh không hợp lệ"))?;
    let out = norm_custom(&svc, &kind, &db::s(&d, "type_code"), input, &custom_of(&d)).await?;
    let stored = stored_custom(&out);
    let mut tx = svc.begin().await?;
    db::update(&mut tx, table(&kind), id, vec![("custom_json", stored.into()), ("updated_at", now_str().into())]).await.map_err(ise)?;
    hist_on(&mut tx, &kind, id, u.id, "custom", "cập nhật thông tin bổ sung (trường tùy chỉnh)").await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    refresh(&svc, &kind, id).await;
    svc.audit(u.id, "doc.custom", table(&kind), id, "Cập nhật trường tùy chỉnh").await;
    reply(json!({ "ok": true, "custom": out }))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn cong_nam_giu_ngay_va_xu_ly_29_thang_2() {
        assert_eq!(add_years("2026-03-15", 10).as_deref(), Some("2036-03-15"));
        assert_eq!(add_years("2024-02-29", 1).as_deref(), Some("2025-03-01"));
        assert_eq!(add_years("2024-02-29", 4).as_deref(), Some("2028-02-29"));
        assert_eq!(add_years("", 4), None);
    }
    #[test]
    fn chi_dan_luu_hanh_chi_nhan_ma_hop_le() {
        assert_eq!(norm_marks(&json!({ "secret_marks": ["named", "x", "named", "recall"] })).as_deref(), Some(r#"["named","recall"]"#));
        assert_eq!(norm_marks(&json!({})), None);
    }
    #[test]
    fn loc_truong_tuy_chinh_bo_qua_ma_sai_dang() {
        let q: HashMap<String, String> = [("cf_a'b".to_string(), "1".to_string()), ("cf_so_tien".to_string(), "1,5".to_string()), ("cf_rong".to_string(), " ".to_string())].into();
        let (mut wh, mut ps) = (vec![], vec![]);
        list_filters("out", "o", &q, &mut wh, &mut ps);
        assert_eq!(wh.len(), 1);
        assert_eq!(ps.len(), 8);
        assert_eq!(wh[0].matches('?').count(), 8);
    }
}

#[cfg(test)]
pub(super) mod t {
    #![allow(unused_imports)]
    pub(in crate::docs) use super::{custom_set, field_create, fields, link_add, link_options, link_remove, links, tag_create, tags, tags_of_set, validity_set};
}
