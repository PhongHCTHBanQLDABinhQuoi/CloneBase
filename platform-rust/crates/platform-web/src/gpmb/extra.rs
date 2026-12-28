//! Phần bổ sung chỉ có ở cổng Rust: cảnh báo hạn luật định (niêm yết dự thảo, thông báo thu hồi đất, chi trả), nhắc
//! hạn hằng ngày, xem lịch sử hồ sơ, xuất danh sách Excel, thao tác hàng loạt, điền mẫu văn bản từ hồ sơ.
//!
//! Giữ nguyên quy tắc PII của phân hệ: quyền kiểm qua `Access` (admin `*` không tự có); thông báo, nhật ký chỉ mang MÃ
//! hồ sơ; cột che theo quyền giống hệt danh sách và chi tiết.

use super::*;
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::recruit::parse_date;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use base64::Engine;

type Svc = Extension<GpmbService>;
type Qs = Query<HashMap<String, String>>;

/// Còn từ ngần này ngày trở xuống thì một hạn được coi là "sắp đến".
const SOON_DAYS: i64 = 7;
/// Loại đất nông nghiệp trong danh mục mặc định. Loại khác (kể cả chưa nhập) áp thời hạn DÀI HƠN cho an toàn.
const AGRI: &[&str] = &["CLN", "HNK", "NTS", "NKH"];

fn ymd(d: time::Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
fn vn(d: &str) -> String {
    if d.len() >= 10 { format!("{}/{}/{}", &d[8..10], &d[5..7], &d[0..4]) } else { d.to_string() }
}

/// Cảnh báo hạn của một hồ sơ. `ms` là `progress.milestones` (mốc → ngày hoặc `true`), `steps` là danh mục bước.
/// Mức: `violation` (đã làm trái thời hạn), `overdue` (đã qua hạn chưa làm), `soon` (sắp đến), `info`.
/// Số ngày lấy từ tham số phân hệ; bằng 0 = tắt loại cảnh báo đó.
pub(crate) fn deadlines(c: &Value, ms: &Value, steps: &[Value], paid: i64, opts: &Value, today: &str) -> Vec<Value> {
    let status = vs(c, "status");
    let mut out = vec![];
    if status == "stopped" {
        return out;
    }
    let Some(now) = parse_date(today) else { return out };
    let date_of = |k: &str| ms.get(k).and_then(Value::as_str).and_then(parse_date);
    let has = |k: &str| ms.get(k).is_some_and(|v| !v.is_null());
    let days_opt = |k: &str| opts.get(k).and_then(Value::as_i64).filter(|d| *d > 0);
    let mut push = |kind: &str, level: &str, due: time::Date, text: String| {
        out.push(json!({ "kind": kind, "level": level, "date": ymd(due), "days_left": (due - now).whole_days(), "text": text }));
    };
    let closed = status == "done";

    // 1. Niêm yết dự thảo phương án: đủ số ngày rồi mới được phê duyệt.
    if let (Some(days), Some(start)) = (days_opt("listing_days"), date_of("niem_yet")) {
        if let Some(end) = start.checked_add(time::Duration::days(days)) {
            let approved = date_of("phe_duyet");
            // Bước ngay sau bước niêm yết (lấy ý kiến) đã ghi nhận chưa.
            let after = steps.iter().position(|s| vs(s, "milestone") == "niem_yet").and_then(|i| steps.get(i + 1));
            let followed = after.is_some_and(|s| c["_done"].get(vs(s, "code")).is_some());
            if approved.is_some_and(|a| a < end) {
                push("listing", "violation", end, format!("Phương án được phê duyệt khi chưa đủ {days} ngày niêm yết dự thảo (đủ hạn ngày {})", vn(&ymd(end))));
            } else if !has("phe_duyet") && !closed {
                let left = (end - now).whole_days();
                if left >= 0 {
                    let level = if left <= SOON_DAYS { "soon" } else { "info" };
                    push("listing", level, end, format!("Đang niêm yết dự thảo phương án, đủ {days} ngày vào {}", vn(&ymd(end))));
                } else if !followed {
                    push("listing", "overdue", end, format!("Đã hết thời hạn niêm yết dự thảo ngày {}, chưa ghi nhận bước lấy ý kiến", vn(&ymd(end))));
                }
            }
        }
    }

    // 2. Thông báo thu hồi đất phải đi trước quyết định thu hồi 90 ngày (nông nghiệp) / 180 ngày (phi nông nghiệp).
    let land = vs(c, "land_type");
    let agri = AGRI.contains(&land.as_str());
    if let Some(days) = days_opt(if agri { "notice_days_agri" } else { "notice_days_nonagri" }) {
        let group = if agri { "đất nông nghiệp" } else if land.is_empty() { "chưa nhập loại đất, tính theo đất phi nông nghiệp" } else { "đất phi nông nghiệp" };
        match date_of("notice").and_then(|d| d.checked_add(time::Duration::days(days))) {
            Some(earliest) => {
                if let Some(rec) = date_of("thu_hoi") {
                    if rec < earliest {
                        push("notice", "violation", earliest, format!("Quyết định thu hồi đất ghi ngày {} sớm hơn hạn {days} ngày kể từ thông báo ({group}; sớm nhất là {})", vn(&ymd(rec)), vn(&ymd(earliest))));
                    }
                } else if !closed && now < earliest {
                    push("notice", "info", earliest, format!("Quyết định thu hồi đất chỉ được ban hành từ ngày {} ({group}, {days} ngày sau thông báo)", vn(&ymd(earliest))));
                }
            }
            None => {
                if !has("notice") && (has("kiem_dem") || has("phe_duyet") || has("thu_hoi")) {
                    push("notice", "violation", now, "Hồ sơ đã qua các bước sau nhưng chưa ghi nhận thông báo thu hồi đất".to_string());
                }
            }
        }
    }

    // 3. Chi trả: cùng quy tắc với cờ `overdue_payment` sẵn có.
    if let (Some(days), Some(d)) = (days_opt("payment_days"), parse_date(&vs(c, "plan_decision_date"))) {
        if paid <= 0 {
            if let Some(due) = d.checked_add(time::Duration::days(days)) {
                let left = (due - now).whole_days();
                if left < 0 {
                    push("payment", "overdue", due, format!("Quá hạn chi trả từ ngày {}", vn(&ymd(due))));
                } else if left <= SOON_DAYS && !closed {
                    push("payment", "soon", due, format!("Hạn chi trả ngày {}", vn(&ymd(due))));
                }
            }
        }
    }
    let rank = |v: &Value| match v["level"].as_str() { Some("violation") => 0, Some("overdue") => 1, Some("soon") => 2, _ => 3 };
    out.sort_by_key(rank);
    out
}

/// Cảnh báo của mọi hồ sơ trong `rows` (đã kèm tiến độ). Trả (hồ sơ, danh sách cảnh báo) chỉ cho hồ sơ có cảnh báo.
async fn alerts_of(svc: &GpmbService, rows: Vec<(Value, Value, i64)>) -> Vec<(Value, Vec<Value>)> {
    let ids: Vec<i64> = rows.iter().map(|(c, _, _)| vi(c, "id")).collect();
    let done = svc.step_map(&ids).await;
    let steps = svc.cats().await.get("steps");
    let opts = svc.options().await;
    let today = today_str();
    rows.into_iter()
        .filter_map(|(mut c, pr, paid)| {
            c["_done"] = done.get(&vi(&c, "id")).map_or_else(|| json!({}), |m| json!(m));
            let a = deadlines(&c, &pr["milestones"], &steps, paid, &opts, &today);
            (!a.is_empty()).then_some((c, a))
        })
        .collect()
}

/// `GET /api/gpmb/alerts?project_id&level` — không trả tên hay địa chỉ.
pub(super) async fn alerts(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let a = svc.access(&u).await;
    if !a.can_view() {
        return Err(forbidden("Bạn không có quyền xem hồ sơ bồi thường, GPMB"));
    }
    let level = q.get("level").cloned().unwrap_or_default();
    let rows = cases::filtered(&svc, &a, u.id, &q).await;
    let found = alerts_of(&svc, rows).await;
    let pids: HashSet<i64> = found.iter().map(|(c, _)| vi(c, "project_id")).collect();
    let codes = svc.project_codes(&pids).await;
    let mut items = vec![];
    for (c, list) in &found {
        for al in list {
            if !level.is_empty() && al["level"] != level.as_str() {
                continue;
            }
            let mut o = al.clone();
            o["id"] = c["id"].clone();
            o["code"] = c["code"].clone();
            o["project_code"] = json!(codes.get(&vi(c, "project_id")).cloned().unwrap_or_default());
            items.push(o);
        }
    }
    items.sort_by_key(|x| (match x["level"].as_str() { Some("violation") => 0, Some("overdue") => 1, Some("soon") => 2, _ => 3 }, vs(x, "date")));
    ok(json!({ "total": items.len(), "items": items }))
}

impl GpmbService {
    /// Nhắc hạn hằng ngày. Người nhận: cán bộ phụ trách (còn quyền xem hồ sơ đó); riêng hạn chi trả thêm người có
    /// `gpmb.finance`. Mỗi (hồ sơ, loại, mức, ngày hạn, người nhận) chỉ nhắc một lần. Gộp một thông báo cho mỗi người.
    pub(crate) async fn run_reminders(&self) -> usize {
        let cases = all(&self.db, "SELECT * FROM gpmb_cases WHERE deleted_at IS NULL AND status IN ('open','blocked','done') ORDER BY id", &[]).await;
        let ids: Vec<i64> = cases.iter().map(|c| vi(c, "id")).collect();
        let (sm, pm) = (self.step_map(&ids).await, self.paid_map(&ids).await);
        let steps = self.cats().await.get("steps");
        let empty = HashMap::new();
        let rows = cases
            .into_iter()
            .map(|c| {
                let id = vi(&c, "id");
                let paid = pm.get(&id).copied().unwrap_or(0);
                let pr = progress_of(&c, sm.get(&id).unwrap_or(&empty), &steps, paid);
                (c, pr, paid)
            })
            .collect();
        let found = alerts_of(self, rows).await;
        let finance: Vec<i64> = all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id WHERE rp.perm_code = ?", &[P::S(PERM_FINANCE.into())])
            .await.iter().map(|r| vi(r, "id")).collect();
        // người → (access còn hiệu lực)
        let mut access: HashMap<i64, Option<Access>> = HashMap::new();
        let mut batch: HashMap<i64, Vec<(i64, String)>> = HashMap::new();
        for (c, list) in &found {
            for al in list {
                let (kind, level, date) = (vs(al, "kind"), vs(al, "level"), vs(al, "date"));
                if level == "info" {
                    continue;
                }
                let mut to: Vec<i64> = c["officer_id"].as_i64().into_iter().collect();
                if kind == "payment" {
                    to.extend(finance.iter().copied());
                }
                to.sort_unstable();
                to.dedup();
                for uid in to {
                    if !access.contains_key(&uid) {
                        let u = platform_core::rbac::load_user(&self.db, uid).await.ok().flatten();
                        let a = match u { Some(u) => Some(self.access(&u).await), None => None };
                        access.insert(uid, a);
                    }
                    let Some(Some(a)) = access.get(&uid) else { continue };
                    if !(a.can_pii(c) || (kind == "payment" && a.has(PERM_FINANCE))) {
                        continue;
                    }
                    let fresh = exec(&self.db, "INSERT OR IGNORE INTO gpmb_reminders (case_id, kind, level, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)",
                        &[P::I(vi(c, "id")), P::S(kind.clone()), P::S(level.clone()), P::S(date.clone()), P::I(uid), P::S(now_str())]).await.unwrap_or(0);
                    if fresh > 0 {
                        batch.entry(uid).or_default().push((vi(c, "id"), format!("{}: {}", vs(c, "code"), vs(al, "text"))));
                    }
                }
            }
        }
        let sent = batch.len();
        for (uid, lines) in batch {
            let first = lines[0].0;
            let one_case = lines.iter().all(|l| l.0 == first);
            let title = if lines.len() == 1 { format!("Hồ sơ bồi thường {}", lines[0].1) } else { format!("{} hạn hồ sơ bồi thường cần xử lý", lines.len()) };
            let body = lines.iter().take(8).map(|l| l.1.as_str()).collect::<Vec<_>>().join("\n");
            let link = if one_case { format!("/gpmb/cases/{first}") } else { "/gpmb".to_string() };
            let _ = exec(&self.db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'gpmb.overdue', ?, ?, ?, 'gpmb_case', ?, NULL, 0, ?, 0)",
                &[P::I(uid), P::S(title.chars().take(300).collect()), P::S(body.chars().take(1000).collect()), P::S(link), P::I(first), P::S(now_str())]).await;
        }
        sent
    }
}

async fn case_and_access(svc: &GpmbService, u: &User, id: &str) -> R<(Value, Access)> {
    let a = svc.access(u).await;
    if !a.can_view() {
        return Err(forbidden("Bạn không có quyền xem hồ sơ bồi thường, GPMB"));
    }
    let id = id.parse::<i64>().ok().filter(|n| *n >= 1).ok_or_else(|| not_found("Không tìm thấy hồ sơ"))?;
    let c = svc.get_case(id).await.ok_or_else(|| not_found("Không tìm thấy hồ sơ"))?;
    Ok((c, a))
}

/// `GET /api/gpmb/cases/{id}/history` — cùng điều kiện với xem tệp hồ sơ (cán bộ trong phạm vi hoặc tài chính).
pub(super) async fn history(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = case_and_access(&svc, &u, &id).await?;
    if !(a.can_pii(&c) || a.has(PERM_FINANCE)) {
        return Err(forbidden("Bạn không có quyền xem lịch sử hồ sơ này"));
    }
    let items: Vec<Value> = all(&svc.db, "SELECT l.id, l.action, l.summary, l.data, l.created_at, u.full_name AS user_name FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id WHERE l.entity = 'gpmb_case' AND l.entity_id = ? ORDER BY l.id DESC LIMIT 200", &[P::I(vi(&c, "id"))])
        .await
        .into_iter()
        .map(|mut r| {
            let fields = serde_json::from_str::<Value>(&vs(&r, "data")).ok().map(|d| d["fields"].clone()).unwrap_or(Value::Null);
            r["fields"] = fields;
            if let Some(o) = r.as_object_mut() {
                o.remove("data");
            }
            r
        })
        .collect();
    ok(json!({ "items": items }))
}

/// `GET /api/gpmb/cases/export` — cùng bộ lọc và cùng cách che cột như danh sách.
pub(super) async fn export(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Result<axum::response::Response, axum::response::Response> {
    let a = svc.access(&u).await;
    if !a.can_view() {
        return Err(forbidden("Bạn không có quyền xem hồ sơ bồi thường, GPMB"));
    }
    let rows = cases::filtered(&svc, &a, u.id, &q).await;
    let ids: Vec<i64> = rows.iter().map(|(c, _, _)| vi(c, "id")).collect();
    let owners = svc.owners_of(&ids).await;
    let pcodes = svc.project_codes(&rows.iter().map(|(c, _, _)| vi(c, "project_id")).collect()).await;
    let cats = svc.cats().await;
    let mut teams: HashMap<i64, String> = HashMap::new();
    let mut officers: HashMap<i64, String> = HashMap::new();
    let money_any = rows.iter().any(|(c, _, _)| a.can_money(c));
    let mut headers = vec!["Dự án", "Mã hồ sơ", "Chủ sử dụng", "Địa chỉ", "Tờ", "Thửa", "Loại đất", "DT thu hồi (m²)", "Tổ phụ trách", "Cán bộ phụ trách", "Trạng thái", "Bước gần nhất", "Tiến độ (%)"];
    if money_any {
        headers.extend(["Giá trị phương án (đồng)", "Đã chi trả (đồng)"]);
    }
    let mut out = vec![];
    for (c, pr, paid) in &rows {
        let id = vi(c, "id");
        let pii = a.can_pii(c);
        let (t, o) = (vi(c, "team_dept_id"), vi(c, "officer_id"));
        if !teams.contains_key(&t) {
            teams.insert(t, svc.team_name(Some(t).filter(|x| *x != 0)).await);
        }
        if !officers.contains_key(&o) {
            officers.insert(o, svc.user_name(Some(o).filter(|x| *x != 0)).await);
        }
        let status = vs(c, "status");
        let address = if pii { [vs(c, "house_no"), vs(c, "street"), cats.name_of("quarters", &vs(c, "quarter")), cats.name_of("wards", &vs(c, "ward"))].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ") } else { String::new() };
        let mut row = vec![
            pcodes.get(&vi(c, "project_id")).cloned().unwrap_or_default(),
            vs(c, "code"),
            if pii { owners.get(&id).map(|l| l.iter().map(|x| vs(x, "full_name")).collect::<Vec<_>>().join("; ")).unwrap_or_default() } else { String::new() },
            address,
            vs(c, "map_sheet"),
            vs(c, "parcel_no"),
            cats.name_of("land_types", &vs(c, "land_type")),
            c["recover_area"].as_f64().map(|x| x.to_string()).unwrap_or_default(),
            teams[&t].clone(),
            officers[&o].clone(),
            match lookup(CASE_STATUS, &status) { "" => status.clone(), n => n.to_string() },
            pr["last_step"]["name"].as_str().unwrap_or("").to_string(),
            pr["pct"].to_string(),
        ];
        if money_any {
            let m = a.can_money(c);
            row.push(if m { plan_total(c).to_string() } else { String::new() });
            row.push(if m { paid.to_string() } else { String::new() });
        }
        out.push(row);
    }
    svc.audit(u.id, "gpmb.case.export", "gpmb", None, &format!("Xuất danh sách {} hồ sơ GPMB", out.len()), None).await;
    let buf = crate::docgen::xlsx_bytes("Ho so GPMB", &headers, &out).map_err(|_| bad("Không tạo được tệp Excel"))?;
    Ok(crate::docgen::attachment(crate::docgen::XLSX_MIME, "danh-sach-ho-so-gpmb.xlsx", buf))
}

/// Số hồ sơ tối đa một lượt thao tác hàng loạt.
const BULK_MAX: usize = 500;

/// `POST /api/gpmb/cases/bulk` `{ids, team_dept_id?, officer_id?, step?:{key, done_date}}`. Kiểm quyền từng hồ sơ; hồ sơ
/// ngoài phạm vi bị bỏ qua và trả mã trong `skipped`.
pub(super) async fn bulk(Extension(svc): Svc, State(st): State<crate::AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    if !a.manage_any() {
        return Err(forbidden("Chỉ cán bộ bồi thường được thao tác hàng loạt"));
    }
    let mut ids: Vec<i64> = b["ids"].as_array().map(|l| l.iter().filter_map(Value::as_i64).filter(|n| *n > 0).collect()).unwrap_or_default();
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() {
        return Err(bad("Chưa chọn hồ sơ"));
    }
    if ids.len() > BULK_MAX {
        return Err(bad(format!("Mỗi lượt tối đa {BULK_MAX} hồ sơ")));
    }
    // `null` = bỏ phân công; không gửi khóa = giữ nguyên.
    let team = b.get("team_dept_id").map(|v| v.as_i64().filter(|n| *n > 0));
    let officer = b.get("officer_id").map(|v| v.as_i64().filter(|n| *n > 0));
    if let Some(Some(t)) = team {
        if !svc.team_ids(&svc.options().await).await.contains(&t) {
            return Err(bad("Tổ phụ trách không tồn tại"));
        }
    }
    if let Some(Some(o)) = officer {
        if count(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(o)]).await == 0 {
            return Err(bad("Cán bộ phụ trách không tồn tại"));
        }
    }
    let step = match b.get("step").filter(|v| !v.is_null()) {
        Some(s) => {
            let key = vs(s, "key");
            if !svc.cats().await.get("steps").iter().any(|x| vs(x, "code") == key) {
                return Err(bad("Bước không có trong danh mục"));
            }
            let date = vs(s, "done_date");
            if parse_date(&date).is_none() || date.as_str() > today_str().as_str() {
                return Err(bad("Ngày hoàn thành phải hợp lệ và không sau ngày hôm nay"));
            }
            Some((key, date))
        }
        None => None,
    };
    if team.is_none() && officer.is_none() && step.is_none() {
        return Err(bad("Chưa chọn việc cần làm"));
    }
    let (mut done, mut skipped, mut assigned) = (0usize, vec![], 0usize);
    for id in ids {
        let Some(c) = svc.get_case(id).await else { continue };
        if !a.can_edit(&c) {
            skipped.push(json!(vs(&c, "code")));
            continue;
        }
        let mut fields: Vec<&str> = vec![];
        if let Some(t) = team {
            exec(&svc.db, "UPDATE gpmb_cases SET team_dept_id = ? WHERE id = ?", &[t.map_or(P::N, P::I), P::I(id)]).await?;
            fields.push("team_dept_id");
        }
        if let Some(o) = officer {
            exec(&svc.db, "UPDATE gpmb_cases SET officer_id = ? WHERE id = ?", &[o.map_or(P::N, P::I), P::I(id)]).await?;
            fields.push("officer_id");
            if o.is_some_and(|o| Some(o) != c["officer_id"].as_i64()) {
                assigned += 1;
            }
        }
        if let Some((key, date)) = &step {
            // Không ghi đè ngày đã ghi nhận trước đó và giữ nguyên ghi chú.
            exec(&svc.db, "INSERT INTO gpmb_case_steps (case_id, step_key, done_date, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(case_id, step_key) DO UPDATE SET done_date = COALESCE(NULLIF(done_date, ''), excluded.done_date), updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                &[P::I(id), P::S(key.clone()), P::S(date.clone()), P::I(u.id), P::S(now_str())]).await?;
            fields.push("step");
        }
        exec(&svc.db, "UPDATE gpmb_cases SET updated_at = ? WHERE id = ?", &[P::S(now_str()), P::I(id)]).await?;
        svc.audit(u.id, "gpmb.case.bulk", "gpmb_case", Some(id), &format!("Cập nhật hàng loạt hồ sơ {}", vs(&c, "code")), Some(json!({ "fields": fields }))).await;
        st.events.emit("gpmb.case.updated", json!({ "id": id, "type": "gpmb.case", "title": vs(&c, "code"), "code": vs(&c, "code"), "action": "bulk", "actor_id": u.id }));
        done += 1;
    }
    if let Some(Some(o)) = officer {
        if assigned > 0 {
            svc.notify(o, "gpmb.assigned", &format!("Bạn được giao phụ trách {assigned} hồ sơ bồi thường"), "/gpmb", "gpmb_case", 0, u.id).await;
        }
    }
    ok(json!({ "done": done, "skipped": skipped }))
}

/// Dữ liệu điền mẫu văn bản. Chỉ gọi khi người dùng xem được PII của hồ sơ; số tiền theo `can_money`.
pub(crate) fn document_data(c: &Value, owners: &[Value], cats: &Cats, project: Option<&Value>, money: bool, today: &str) -> Value {
    let name = |k: &str, col: &str| cats.name_of(k, &vs(c, col));
    let area = |col: &str| c[col].as_f64().map(|x| x.to_string().replace('.', ",")).unwrap_or_default();
    let mut d = json!({
        "ma_ho_so": vs(c, "code"),
        "du_an": project.map(|p| vs(p, "name")).unwrap_or_default(),
        "ma_du_an": project.map(|p| vs(p, "code")).unwrap_or_default(),
        "so_nha": vs(c, "house_no"), "ten_duong": vs(c, "street"), "khu_pho": name("quarters", "quarter"), "phuong": name("wards", "ward"),
        "to_ban_do": vs(c, "map_sheet"), "thua_dat": vs(c, "parcel_no"), "loai_dat": name("land_types", "land_type"),
        "phap_ly": name("legal_statuses", "legal_status"), "dien_tich_thua": area("parcel_area"), "dien_tich_thu_hoi": area("recover_area"),
        "so_qd_phuong_an": vs(c, "plan_decision_no"), "ngay_qd_phuong_an": vn(&vs(c, "plan_decision_date")),
        "ngay_lap": vn(today),
        "chu_su_dung": owners.iter().map(|o| vs(o, "full_name")).collect::<Vec<_>>().join("; "),
        "ds_chu": owners.iter().map(|o| json!({ "ho_ten": vs(o, "full_name"), "vai_tro": cats.name_of("owner_roles", &vs(o, "role")), "cccd": vs(o, "id_number"), "dien_thoai": vs(o, "phone"), "dia_chi": vs(o, "address") })).collect::<Vec<_>>(),
    });
    if money {
        let num = |x: i64| {
            let s = x.to_string();
            let mut o = String::new();
            for (i, ch) in s.chars().enumerate() {
                if i > 0 && (s.len() - i) % 3 == 0 {
                    o.push('.');
                }
                o.push(ch);
            }
            o
        };
        d["bt_dat"] = json!(num(vi(c, "comp_land")));
        d["bt_tai_san"] = json!(num(vi(c, "comp_assets")));
        d["ho_tro"] = json!(num(vi(c, "comp_support")));
        d["thuong"] = json!(num(vi(c, "comp_bonus")));
        d["tong_phuong_an"] = json!(num(plan_total(c)));
    }
    d
}

/// `POST /api/gpmb/cases/{id}/document` `{template_b64}` — điền dữ liệu hồ sơ vào mẫu .docx do người dùng đưa lên.
pub(super) async fn document(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Result<axum::response::Response, axum::response::Response> {
    guard_csrf(&h)?;
    let (c, a) = case_and_access(&svc, &u, &id).await?;
    if !a.can_pii(&c) {
        return Err(forbidden("Chỉ cán bộ phụ trách trong phạm vi Tổ được soạn văn bản từ hồ sơ"));
    }
    let raw = b["template_b64"].as_str().unwrap_or("");
    let raw = raw.split_once(',').map_or(raw, |x| x.1);
    let tpl = base64::engine::general_purpose::STANDARD.decode(raw.trim()).map_err(|_| bad("Tệp mẫu không hợp lệ"))?;
    let owners = svc.owners_of(&[vi(&c, "id")]).await.remove(&vi(&c, "id")).unwrap_or_default();
    let cats = svc.cats().await;
    let project = svc.project(vi(&c, "project_id")).await;
    let data = document_data(&c, &owners, &cats, project.as_ref(), a.can_money(&c), &today_str());
    let out = crate::docx_template::render_docx(&tpl, &data).map_err(|_| bad("Không đọc được mẫu — cần tệp Word (.docx)"))?;
    svc.audit(u.id, "gpmb.case.document", "gpmb_case", Some(vi(&c, "id")), &format!("Soạn văn bản từ hồ sơ {}", vs(&c, "code")), None).await;
    Ok(crate::docgen::attachment("application/vnd.openxmlformats-officedocument.wordprocessingml.document", &format!("{}.docx", vs(&c, "code")), out))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steps() -> Vec<Value> {
        super::super::config::default_items("steps")
    }
    fn opts() -> Value {
        super::super::config::options_default()
    }
    fn kinds(v: &[Value]) -> Vec<(String, String)> {
        v.iter().map(|x| (vs(x, "kind"), vs(x, "level"))).collect()
    }

    #[test]
    fn niem_yet_thieu_ngay_va_het_han_chua_lay_y_kien() {
        let c = json!({ "land_type": "ODT", "status": "open", "_done": {} });
        let early = json!({ "notice": "2026-01-02", "niem_yet": "2026-05-02", "phe_duyet": "2026-05-20" });
        assert!(kinds(&deadlines(&c, &early, &steps(), 1, &opts(), "2026-05-21")).contains(&("listing".into(), "violation".into())));
        let waiting = json!({ "notice": "2026-01-02", "niem_yet": "2026-05-02" });
        let v = deadlines(&c, &waiting, &steps(), 0, &opts(), "2026-05-30");
        assert!(kinds(&v).contains(&("listing".into(), "soon".into())), "{v:?}");
        let v = deadlines(&c, &waiting, &steps(), 0, &opts(), "2026-06-05");
        assert!(kinds(&v).contains(&("listing".into(), "overdue".into())), "{v:?}");
        let answered = json!({ "land_type": "ODT", "status": "open", "_done": { "s13": "2026-06-02" } });
        assert!(!kinds(&deadlines(&answered, &waiting, &steps(), 0, &opts(), "2026-06-05")).iter().any(|k| k.0 == "listing"));
    }

    #[test]
    fn thong_bao_thu_hoi_theo_loai_dat() {
        let ms = json!({ "notice": "2026-01-01", "thu_hoi": "2026-04-15" });
        let agri = json!({ "land_type": "CLN", "status": "open" });
        assert!(deadlines(&agri, &ms, &steps(), 0, &opts(), "2026-04-16").is_empty(), "104 ngày > 90");
        for land in ["ODT", ""] {
            let c = json!({ "land_type": land, "status": "open" });
            let v = deadlines(&c, &ms, &steps(), 0, &opts(), "2026-04-16");
            assert_eq!(kinds(&v), vec![("notice".to_string(), "violation".to_string())], "180 ngày");
            assert_eq!(v[0]["date"], "2026-06-30");
        }
        let missing = json!({ "kiem_dem": "2026-02-01" });
        assert_eq!(kinds(&deadlines(&agri, &missing, &steps(), 0, &opts(), "2026-04-16"))[0].1, "violation");
        let stopped = json!({ "land_type": "ODT", "status": "stopped" });
        assert!(deadlines(&stopped, &ms, &steps(), 0, &opts(), "2026-04-16").is_empty());
    }

    #[test]
    fn van_ban_khong_co_so_tien_khi_thieu_quyen() {
        let c = json!({ "code": "H1", "comp_land": 5_000_000, "plan_decision_date": "2026-02-03" });
        let cats = Cats::new(HashMap::new());
        let d = document_data(&c, &[json!({ "full_name": "Chủ mẫu" })], &cats, None, false, "2026-12-28");
        assert!(d.get("bt_dat").is_none() && d.get("tong_phuong_an").is_none());
        assert_eq!(d["ngay_qd_phuong_an"], "03/02/2026");
        assert_eq!(document_data(&c, &[], &cats, None, true, "2026-12-28")["bt_dat"], "5.000.000");
    }
}
