//! Tổng hợp quý (HD Điều 7), đánh giá đồng nghiệp (Mẫu 2A/2B), trang "của tôi", nhắc việc, xuất danh sách kỳ,
//! đồng bộ vi phạm từ Họp/Công việc/Chấm công và Phụ lục II. Sao y `routes.js`/`service.js` của Node.

use super::util::*;
use super::*;
use crate::AppState;
use axum::extract::State;

fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}
fn jarr(v: &Value, k: &str) -> Value {
    v.get(k).and_then(|x| x.as_str()).and_then(|s| serde_json::from_str(s).ok()).unwrap_or_else(|| json!([]))
}
fn form_json(code: &str) -> Value {
    raw_json()["forms"][code].clone()
}
pub(super) fn form_short(code: &str) -> String {
    form_json(code)["short"].as_str().unwrap_or(code).to_string()
}
fn group_peer_max(code: &str) -> f64 {
    let f = form_json(code);
    f["groupMax"]["I"].as_f64().unwrap_or(0.0) + f["groupMax"]["II"].as_f64().unwrap_or(0.0)
}
/// Đối tượng mà mã nguồn đề xuất (`source_ref`) chỉ tới, theo đúng cách `sync_list` sinh mã:
/// `meeting:<id họp>:<id người>` và `attendance:<id người>:<ngày>:<late|early>` mang sẵn người; `task:<id việc>` phải tra người được giao.
#[derive(Debug, PartialEq)]
enum SrefSubject {
    User(i64),
    Task(i64),
}
/// None = nguồn lạ hoặc mã sai dạng.
fn sref_subject(src: &str, sref: &str) -> Option<SrefSubject> {
    let p: Vec<&str> = sref.split(':').collect();
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    let id = |s: &str| if digits(s) { s.parse::<i64>().ok() } else { None };
    match (src, p.as_slice()) {
        ("meetings", ["meeting", m, uid]) if digits(m) => id(uid).map(SrefSubject::User),
        ("tasks", ["task", t]) => id(t).map(SrefSubject::Task),
        ("attendance", ["attendance", uid, _, _]) => id(uid).map(SrefSubject::User),
        _ => None,
    }
}
/// Mã nguồn có thuộc đúng người vi phạm không (`owner`: người mà mã chỉ tới; `target`: `user_id` gửi lên). Thiếu một trong hai ⇒ không khớp.
fn sref_owner_ok(owner: Option<i64>, target: Option<i64>) -> bool {
    owner.is_some() && owner == target
}

impl KpiService {
    // ═══ Tổng hợp quý ═══
    async fn month_periods(&self, year: i64, quarter: i64) -> R<Vec<Value>> {
        self.all("SELECT * FROM kpi_periods WHERE kind = 'month' AND year = ? AND quarter = ? AND deleted_at IS NULL ORDER BY month", &a![year, quarter]).await
    }
    /// Tính trực tiếp từ các phiếu tháng (chỉ tháng đã phê duyệt có điểm).
    async fn live_quarter_rows(&self, quarter: i64, mps: &[Value]) -> R<Vec<Value>> {
        let months: Vec<i64> = (0..3).map(|i| (quarter - 1) * 3 + 1 + i).collect();
        let mut order: Vec<i64> = vec![];
        let mut by_user: HashMap<i64, (Value, HashMap<i64, Value>)> = HashMap::new();
        for p in mps {
            let month = vi(p, "month");
            let evs = self.all("SELECT e.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_evaluations e JOIN users u ON u.id = e.user_id \
                                LEFT JOIN departments d ON d.id = e.department_id WHERE e.period_id = ? AND e.deleted_at IS NULL", &a![vi(p, "id")]).await?;
            for e in evs {
                let uid = vi(&e, "user_id");
                let approved = vs(&e, "status") == "approved";
                let snap: Value = if approved { serde_json::from_str(vs(&e, "result_json")).unwrap_or(json!({})) } else { json!({}) };
                let flags = &snap["flags"];
                let m = json!({"month": month, "period_id": p["id"], "evaluation_id": e["id"], "status": e["status"],
                    "score": if approved { e["official_score"].clone() } else { Value::Null }, "rank": if approved { e["final_rank"].clone() } else { Value::Null },
                    "demoted": approved && vi(&e, "demoted") != 0, "demoteLate30": flags["demoteLate30"].as_bool().unwrap_or(false),
                    "criticisms": flags["criticisms"].as_i64().unwrap_or(0), "discipline": flags["discipline"].as_bool().unwrap_or(false), "actualDays": e["actual_days"]});
                let rec = by_user.entry(uid).or_insert_with(|| {
                    order.push(uid);
                    (e.clone(), HashMap::new())
                });
                rec.0 = e; // các kỳ đã sắp theo tháng ⇒ thông tin người lấy theo tháng mới nhất
                rec.1.insert(month, m);
            }
        }
        let mut rows = vec![];
        for uid in order {
            let Some((u, ms)) = by_user.remove(&uid) else { continue };
            let list: Vec<Value> = months.iter().map(|m| ms.get(m).cloned().unwrap_or_else(|| json!({"month": m, "score": null, "status": null}))).collect();
            let inputs: Vec<MonthIn> = list.iter().map(|m| MonthIn { month: vi(m, "month"), score: m["score"].as_f64(), demoted: m["demoted"].as_bool().unwrap_or(false),
                demote_late30: m["demoteLate30"].as_bool().unwrap_or(false), criticisms: vi(m, "criticisms"), discipline: m["discipline"].as_bool().unwrap_or(false) }).collect();
            let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
            let sum = quarter_summary(&inputs, None, &phong);
            let mut notes = sum["notes"].as_array().cloned().unwrap_or_default();
            for m in &list {
                let st = vs(m, "status");
                if !st.is_empty() && st != "approved" {
                    notes.push(json!(format!("Tháng {}: phiếu chưa được phê duyệt ({})", vi(m, "month"), status_label(st, &phong))));
                }
            }
            let actual: f64 = list.iter().filter_map(|m| m["actualDays"].as_f64()).sum();
            rows.push(json!({"user_id": uid, "full_name": u["full_name"], "department_id": u["department_id"], "department_name": u["department_name"], "dept_sort": u["dept_sort"], "sort_order": u["sort_order"],
                "position_name": u["position_name"], "title": u["title"], "form_code": u["form_code"], "months": list, "average": sum["average"], "baseRank": sum["baseRank"],
                "computedRank": sum["rank"], "rank": sum["rank"], "rankOverride": null, "overrideReason": null, "tntt": sum["tntt"], "criticisms": sum["criticisms"],
                "discipline": sum["discipline"], "demoted": sum["demoted"], "actualDays": round2(actual), "reasons": sum["reasons"], "notes": notes, "snapshot": false}));
        }
        Ok(rows)
    }
    /// Toàn bộ dòng của quý (chưa lọc theo người xem): ảnh chụp khi đã chốt, ngược lại tính trực tiếp.
    pub(super) async fn quarter_all(&self, year: i64, quarter: i64) -> R<(Option<Value>, Vec<Value>, Vec<Value>)> {
        let qp = self.find_period("quarter", year, None, quarter).await?;
        let mps = self.month_periods(year, quarter).await?;
        let mut rows = match &qp {
            Some(p) if !is_null(p, "closed_at") => self
                .all("SELECT r.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_quarter_results r JOIN users u ON u.id = r.user_id \
                      LEFT JOIN departments d ON d.id = r.department_id WHERE r.period_id = ?", &a![vi(p, "id")])
                .await?
                .into_iter()
                .map(|r| json!({"id": r["id"], "user_id": r["user_id"], "full_name": r["full_name"], "department_id": r["department_id"], "department_name": r["department_name"], "dept_sort": r["dept_sort"], "sort_order": r["sort_order"],
                    "position_name": r["position_name"], "title": r["title"], "form_code": r["form_code"], "months": jarr(&r, "months_json"), "average": r["average"], "baseRank": r["base_rank"],
                    "computedRank": r["computed_rank"], "rank": r["final_rank"], "rankOverride": r["rank_override"], "overrideReason": r["override_reason"], "tntt": r["tntt_rate"],
                    "criticisms": r["criticisms"], "discipline": vi(&r, "discipline") != 0, "demoted": vi(&r, "demoted") != 0, "actualDays": r["actual_days"],
                    "reasons": jarr(&r, "reasons_json"), "notes": jarr(&r, "notes_json"), "snapshot": true}))
                .collect(),
            _ => self.live_quarter_rows(quarter, &mps).await?,
        };
        let key = |r: &Value| (r["dept_sort"].as_i64().unwrap_or(99), r["sort_order"].as_i64().unwrap_or(100), vs(r, "full_name").to_string());
        rows.sort_by_key(key);
        Ok((qp, mps, rows))
    }
    async fn quarter_visible(&self, u: &User, year: i64, quarter: i64) -> R<(Option<Value>, Vec<Value>, Vec<Value>)> {
        let (qp, mps, rows) = self.quarter_all(year, quarter).await?;
        let all = Self::can_see_all(u);
        let rows = rows.into_iter().filter(|r| all || vi(r, "user_id") == u.id || vopt(r, "department_id").map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false)).collect();
        Ok((qp, mps, rows))
    }
    async fn quarter_view(&self, u: &User, year: i64, quarter: i64) -> R<Value> {
        let (qp, mps, rows) = self.quarter_visible(u, year, quarter).await?;
        let ids: Vec<i64> = rows.iter().filter_map(|r| vopt(r, "id")).collect();
        let appeals = if ids.is_empty() {
            vec![]
        } else {
            let args: Vec<Arg> = ids.iter().map(|i| Arg::I(*i)).collect();
            self.all(&format!("SELECT a.*, u.full_name AS user_name, r.full_name AS responder_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id LEFT JOIN users r ON r.id = a.responder_id \
                               WHERE a.target_type = 'quarter' AND a.deleted_at IS NULL AND a.target_id IN ({}) ORDER BY a.id", marks(ids.len())), &args).await?
        };
        let closed = qp.as_ref().map(|p| !is_null(p, "closed_at")).unwrap_or(false);
        let approved_at = qp.as_ref().map(|p| vs(p, "approved_at").to_string()).unwrap_or_default();
        let approved = !approved_at.is_empty();
        let deadline = if approved { self.appeal_deadline(&approved_at).await } else { None };
        let months: Vec<i64> = (0..3).map(|i| (quarter - 1) * 3 + 1 + i).collect();
        let month_periods: Vec<Value> = mps.iter().map(|p| json!({"id": p["id"], "month": p["month"], "name": p["name"], "status": p["status"]})).collect();
        Ok(json!({"year": year, "quarter": quarter, "name": period_name("quarter", year, None, quarter), "quarterPeriod": qp, "monthPeriods": month_periods, "months": months,
            "rows": rows, "appeals": appeals, "appealDeadline": deadline, "directorId": self.director_id().await,
            "can": {"close": u.can(PERM_MANAGE) && !approved, "approve": u.can(PERM_APPROVE) && closed && !approved, "reopen": closed && !approved && u.can(PERM_MANAGE),
                    "revoke": approved && u.can(PERM_APPROVE), "appeal": deadline.as_deref().map(|d| today_str().as_str() <= d).unwrap_or(false),
                    "respond": u.can(PERM_APPROVE) || u.can(PERM_MANAGE), "export": Self::can_see_all(u) || !u.managed_dept_ids.is_empty()}}))
    }
    async fn quarter_close(&self, u: &User, year: i64, quarter: i64) -> R<Value> {
        let qp = self.find_period("quarter", year, None, quarter).await?;
        if qp.as_ref().map(|p| !is_null(p, "approved_at")).unwrap_or(false) {
            return Err(bad("Kết quả quý đã được phê duyệt"));
        }
        let mps = self.month_periods(year, quarter).await?;
        if mps.is_empty() {
            return Err(bad("Chưa có kỳ đánh giá tháng nào trong quý"));
        }
        let t = now_str();
        let name = period_name("quarter", year, None, quarter);
        let pid = match &qp {
            Some(p) => vi(p, "id"),
            None => {
                let range = quarter_range(year, quarter);
                self.insert_id("INSERT INTO kpi_periods (kind, year, month, quarter, name, from_date, to_date, deadline, status, peer_enabled, criteria_version, created_by, created_at, updated_at) \
                                VALUES ('quarter', ?, NULL, ?, ?, ?, ?, ?, 'open', 0, ?, ?, ?, ?)",
                    &a![year, quarter, name.clone(), range.0, range.1, format!("{year}-{:02}-21", quarter * 3), data().current_version.clone(), u.id, t.clone(), t.clone()]).await?
            }
        };
        // Tính lại từ kết quả tháng (không dùng ảnh chụp cũ)
        let rows = self.live_quarter_rows(quarter, &mps).await?;
        let mut tx = self.db.begin().await.map_err(db_err)?;
        sqlx::query("DELETE FROM kpi_quarter_results WHERE period_id = ?").bind(pid).execute(&mut *tx).await.map_err(db_err)?;
        for x in &rows {
            let args = a![pid, vi(x, "user_id"), vopt(x, "department_id"), x["position_name"].as_str().map(String::from), x["title"].as_str().map(String::from), vs(x, "form_code"),
                x["months"].to_string(), x["average"].as_f64(), x["baseRank"].as_str().map(String::from), x["computedRank"].as_str().map(String::from), x["rank"].as_str().map(String::from), vi(x, "tntt"),
                vi(x, "criticisms"), x["discipline"].as_bool().unwrap_or(false) as i64, x["demoted"].as_bool().unwrap_or(false) as i64, vf(x, "actualDays"),
                x["reasons"].to_string(), x["notes"].to_string(), t.clone(), t.clone()];
            bind_all(sqlx::query("INSERT INTO kpi_quarter_results (period_id, user_id, department_id, position_name, title, form_code, months_json, average, base_rank, computed_rank, final_rank, tntt_rate, \
                                  criticisms, discipline, demoted, actual_days, reasons_json, notes_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"), &args)
                .execute(&mut *tx).await.map_err(db_err)?;
        }
        sqlx::query("UPDATE kpi_periods SET closed_by = ?, closed_at = ?, updated_at = ? WHERE id = ?").bind(u.id).bind(&t).bind(&t).bind(pid).execute(&mut *tx).await.map_err(db_err)?;
        tx.commit().await.map_err(db_err)?;
        let to = match self.director_id().await { Some(d) => vec![d], None => self.perm_users(PERM_APPROVE).await };
        let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
        self.notify(&to, "kpi.quarter", &format!("Trình phê duyệt kết quả đánh giá, xếp loại {name}"), &format!("{phong} đã tổng hợp {} người (bình quân 03 tháng).", rows.len()),
            &format!("/kpi/quarter?year={year}&quarter={quarter}"), None, u.id).await;
        self.audit(u.id, "kpi.quarter.close", "kpi_period", pid, &format!("Chốt tổng hợp {name} ({} người)", rows.len())).await;
        Ok(json!({"ok": true, "period_id": pid, "count": rows.len()}))
    }
    async fn quarter_approve(&self, u: &User, year: i64, quarter: i64, b: &Value) -> R<Value> {
        let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
        let qp = self.find_period("quarter", year, None, quarter).await?.filter(|p| !is_null(p, "closed_at")).ok_or_else(|| bad(&format!("{phong} chưa chốt tổng hợp quý")))?;
        if !is_null(&qp, "approved_at") {
            return Err(bad("Kết quả quý đã được phê duyệt"));
        }
        let pid = vi(&qp, "id");
        let t = now_str();
        let dir = self.director_id().await;
        // Kiểm tra hết các quyết định điều chỉnh trước khi ghi
        let mut changes = vec![];
        for o in b.get("overrides").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
            let rank = txt(&o, "rank").unwrap_or_default();
            let row = self.one("SELECT * FROM kpi_quarter_results WHERE period_id = ? AND user_id = ?", &a![pid, opt_int(&o, "user_id").unwrap_or(0)]).await?;
            let Some(row) = row.filter(|_| !rank.is_empty()) else { continue };
            if !data().ranks.contains_key(&rank) {
                return Err(bad("Xếp loại quyết định không hợp lệ"));
            }
            if vi(&row, "user_id") == u.id || Some(vi(&row, "user_id")) == dir {
                return Err(bad(format!("Kết quả của Giám đốc do {} quyết định — không điều chỉnh tại đây", self.tham_quyen().await.chu_tich)));
            }
            let reason = txt(&o, "reason").unwrap_or_default();
            if reason.is_empty() {
                return Err(bad("Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính"));
            }
            if rank_index(&rank) >= rank_index(vs(&row, "computed_rank")) {
                continue; // chỉ được bằng hoặc thấp hơn
            }
            let mut reasons = jarr(&row, "reasons_json").as_array().cloned().unwrap_or_default();
            reasons.push(json!(format!("Giám đốc quyết định xếp loại: {} — {reason}", rank_label(&rank))));
            changes.push((vi(&row, "id"), rank, reason.chars().take(2000).collect::<String>(), Value::Array(reasons).to_string()));
        }
        for (rid, rank, reason, reasons) in changes {
            self.exec("UPDATE kpi_quarter_results SET rank_override = ?, override_reason = ?, final_rank = ?, tntt_rate = ?, reasons_json = ?, updated_at = ? WHERE id = ?",
                &a![rank.clone(), reason, rank.clone(), tntt_rate(&rank), reasons, t.clone(), rid]).await?;
        }
        self.exec("UPDATE kpi_periods SET approved_by = ?, approved_at = ?, status = 'locked', updated_at = ? WHERE id = ?", &a![u.id, t.clone(), t.clone(), pid]).await?;
        let deadline = self.appeal_deadline(&t).await.unwrap_or_default();
        for row in self.all("SELECT user_id, average, final_rank FROM kpi_quarter_results WHERE period_id = ?", &a![pid]).await? {
            let lb = rank_label(vs(&row, "final_rank"));
            self.notify(&[vi(&row, "user_id")], "kpi.quarter", &format!("Kết quả xếp loại {}: {}", vs(&qp, "name"), if lb.is_empty() { "chưa xếp loại" } else { lb }),
                &format!("Điểm bình quân quý {}. Nếu không đồng ý, được kiến nghị trong 03 ngày làm việc (đến hết ngày {}).", row["average"].as_f64().map(fmt_num).unwrap_or_default(), fmt_date(&deadline)),
                &format!("/kpi/quarter?year={year}&quarter={quarter}"), None, u.id).await;
        }
        self.audit(u.id, "kpi.quarter.approve", "kpi_period", pid, &format!("Phê duyệt kết quả {}", vs(&qp, "name"))).await;
        Ok(json!({"ok": true, "period_id": pid}))
    }
    async fn quarter_reopen(&self, u: &User, year: i64, quarter: i64, b: &Value) -> R<Value> {
        let qp = self.find_period("quarter", year, None, quarter).await?.filter(|p| !is_null(p, "closed_at")).ok_or_else(|| bad("Quý chưa được chốt"))?;
        let reason = txt(b, "reason").unwrap_or_default();
        if reason.is_empty() {
            return Err(bad("Cần nêu lý do"));
        }
        let (pid, t) = (vi(&qp, "id"), now_str());
        if !is_null(&qp, "approved_at") {
            if !u.can(PERM_APPROVE) {
                return Err(forbidden("Chỉ Giám đốc thu hồi phê duyệt kết quả quý"));
            }
            self.exec("UPDATE kpi_periods SET approved_at = NULL, approved_by = NULL, status = 'open', updated_at = ? WHERE id = ?", &a![t, pid]).await?;
            self.audit(u.id, "kpi.quarter.revoke", "kpi_period", pid, &format!("Thu hồi phê duyệt {}: {reason}", vs(&qp, "name"))).await;
        } else {
            if !u.can(PERM_MANAGE) {
                return Err(forbidden("Bạn không có quyền mở lại tổng hợp quý"));
            }
            self.exec("DELETE FROM kpi_quarter_results WHERE period_id = ?", &a![pid]).await?;
            self.exec("UPDATE kpi_periods SET closed_at = NULL, closed_by = NULL, updated_at = ? WHERE id = ?", &a![t, pid]).await?;
            self.audit(u.id, "kpi.quarter.reopen", "kpi_period", pid, &format!("Mở lại tổng hợp {}: {reason}", vs(&qp, "name"))).await;
        }
        Ok(json!({"ok": true, "period_id": pid}))
    }
    async fn quarter_appeal(&self, u: &User, rid: i64, b: &Value) -> R<Value> {
        let row = self.one("SELECT r.*, q.approved_at, q.name, q.year, q.quarter FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id WHERE r.id = ? AND q.deleted_at IS NULL", &a![rid])
            .await?.ok_or_else(|| not_found("Không tìm thấy kết quả quý"))?;
        if vi(&row, "user_id") != u.id {
            return Err(forbidden("Chỉ người được đánh giá được kiến nghị"));
        }
        if is_null(&row, "approved_at") {
            return Err(bad("Kết quả quý chưa được công khai"));
        }
        let deadline = self.appeal_deadline(vs(&row, "approved_at")).await.unwrap_or_default();
        if today_str() > deadline {
            return Err(bad(format!("Đã hết thời hạn kiến nghị (03 ngày làm việc, đến hết ngày {})", fmt_date(&deadline))));
        }
        if self.val("SELECT COUNT(*) FROM kpi_appeals WHERE target_type = 'quarter' AND target_id = ? AND status = 'pending' AND deleted_at IS NULL", &a![rid]).await? > 0 {
            return Err(bad("Đang có kiến nghị chờ trả lời"));
        }
        let content = req_text(b, "content", 5000, "Nội dung kiến nghị")?;
        let t = now_str();
        let id = self.insert_id("INSERT INTO kpi_appeals (target_type, target_id, user_id, content, deadline, status, created_at, updated_at) VALUES ('quarter', ?, ?, ?, ?, 'pending', ?, ?)",
            &a![rid, u.id, content.clone(), deadline, t.clone(), t]).await?;
        let mut to = self.perm_users(PERM_MANAGE).await;
        if let Some(d) = self.director_id().await.filter(|d| *d != vi(&row, "user_id")) {
            to.push(d);
        }
        let me = self.name_of(Some(u.id)).await;
        self.notify(&to, "kpi.appeal", &format!("{} kiến nghị kết quả {}", me, vs(&row, "name")), &content.chars().take(300).collect::<String>(),
            &format!("/kpi/quarter?year={}&quarter={}", vi(&row, "year"), vi(&row, "quarter")), None, u.id).await;
        self.audit(u.id, "kpi.appeal.create", "kpi_quarter_result", rid, &format!("Kiến nghị kết quả {}", vs(&row, "name"))).await;
        Ok(json!({"id": id}))
    }

    // ═══ Đồng nghiệp (Mẫu 2A/2B) ═══
    async fn peer_targets(&self, u: &User, pid: i64) -> R<Vec<Value>> {
        let heads: HashSet<i64> = self.all("SELECT head_user_id FROM departments WHERE deleted_at IS NULL AND head_user_id IS NOT NULL", &[]).await?.iter().map(|r| vi(r, "head_user_id")).collect();
        let evs = self.all("SELECT e.id, e.user_id, e.form_code, e.department_id, e.is_director, u.full_name, u.title, d.name AS department_name FROM kpi_evaluations e JOIN users u ON u.id = e.user_id \
                            LEFT JOIN departments d ON d.id = e.department_id WHERE e.period_id = ? AND e.deleted_at IS NULL AND e.user_id <> ? ORDER BY u.sort_order, u.full_name", &a![pid, u.id]).await?;
        Ok(evs.into_iter().filter(|e| (u.department_id.is_some() && vopt(e, "department_id") == u.department_id) || (vi(e, "is_director") != 0 && heads.contains(&u.id))).collect())
    }
    pub(super) async fn peer_summary(&self, ev: &Value) -> R<Value> {
        let Some(f) = get_form(vs(ev, "form_code")) else { return Ok(Value::Null) };
        let rows = self.all("SELECT p.*, u.full_name AS reviewer_name FROM kpi_peer_reviews p JOIN users u ON u.id = p.reviewer_id WHERE p.period_id = ? AND p.reviewee_id = ? AND p.submitted_at IS NOT NULL ORDER BY p.id",
            &a![vi(ev, "period_id"), vi(ev, "user_id")]).await?;
        let scores: Vec<Map<String, Value>> = rows.iter().map(|r| jcol(r, "scores").unwrap_or_default()).collect();
        let avg = |v: Vec<f64>| if v.is_empty() { Value::Null } else { json!(round2(v.iter().sum::<f64>() / v.len() as f64)) };
        let mut by = Map::new();
        for c in f.criteria.iter().filter(|c| c.group != "III") {
            by.insert(c.key.clone(), avg(scores.iter().filter_map(|s| s.get(&c.key).and_then(|x| x.as_f64())).collect()));
        }
        let comments: Vec<Value> = rows.iter().filter(|r| !vs(r, "comment").is_empty()).map(|r| json!({"reviewer_name": r["reviewer_name"], "comment": r["comment"], "total": r["total"], "at": r["submitted_at"]})).collect();
        Ok(json!({"count": rows.len(), "maxTotal": group_peer_max(vs(ev, "form_code")), "avgTotal": avg(rows.iter().filter_map(|r| r["total"].as_f64()).collect()), "byCriterion": by, "comments": comments}))
    }
    async fn month_period(&self, pid: i64) -> R<Value> {
        self.get_period(pid).await?.filter(|p| vs(p, "kind") == "month").ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá"))
    }
    async fn peer_view(&self, u: &User, pid: i64) -> R<Value> {
        let p = self.month_period(pid).await?;
        let mut targets = vec![];
        for e in self.peer_targets(u, pid).await? {
            let code = vs(&e, "form_code");
            let f = form_json(code);
            let mine = self.one("SELECT * FROM kpi_peer_reviews WHERE period_id = ? AND reviewer_id = ? AND reviewee_id = ?", &a![pid, u.id, vi(&e, "user_id")]).await?;
            let crits: Vec<Value> = f["criteria"].as_array().cloned().unwrap_or_default().into_iter().filter(|c| c["group"] != "III").collect();
            targets.push(json!({"user_id": e["user_id"], "full_name": e["full_name"], "title": e["title"], "department_name": e["department_name"], "form_code": code, "peerMau": f["peerMau"],
                "criteria": crits, "maxTotal": group_peer_max(code), "warning": f["warning"],
                "review": mine.map(|m| json!({"scores": jcol(&m, "scores").unwrap_or_default(), "comment": m["comment"], "total": m["total"], "submitted_at": m["submitted_at"]}))}));
        }
        Ok(json!({"period": p, "enabled": vi(&p, "peer_enabled") != 0, "open": vs(&p, "status") == "open", "targets": targets}))
    }
    async fn peer_save(&self, u: &User, pid: i64, rid: i64, b: &Value) -> R<Value> {
        let p = self.month_period(pid).await?;
        if vi(&p, "peer_enabled") == 0 {
            return Err(bad("Kỳ này không lấy ý kiến đồng nghiệp"));
        }
        if vs(&p, "status") != "open" {
            return Err(bad("Kỳ đánh giá đã khóa"));
        }
        let target = self.peer_targets(u, pid).await?.into_iter().find(|e| vi(e, "user_id") == rid)
            .ok_or_else(|| forbidden("Chỉ đánh giá đồng nghiệp có mối liên hệ trực tiếp làm việc chung trong phòng (Quy chế Điều 10, bước 2)"))?;
        let f = get_form(vs(&target, "form_code")).ok_or_else(|| bad("Không xác định được mẫu phiếu"))?;
        let mut scores = Self::clean_scores(f, b.get("scores"))?;
        scores.retain(|k, _| f.criteria.iter().any(|c| &c.key == k && c.group != "III"));
        let crit: Vec<&Crit> = f.criteria.iter().filter(|c| c.group != "III").collect();
        let miss: Vec<String> = crit.iter().filter(|c| scores.get(&c.key).and_then(|v| v.as_f64()).is_none()).map(|c| c.no.clone()).collect();
        if !miss.is_empty() {
            return Err(bad(format!("Còn {} tiêu chí chưa chấm ({})", miss.len(), miss.join(", "))));
        }
        let total = round2(crit.iter().filter_map(|c| scores.get(&c.key).and_then(|v| v.as_f64())).sum());
        let comment: String = txt(b, "comment").unwrap_or_default().chars().take(4000).collect();
        let t = now_str();
        self.exec("INSERT INTO kpi_peer_reviews (period_id, reviewer_id, reviewee_id, scores, total, comment, submitted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?) \
                   ON CONFLICT (period_id, reviewer_id, reviewee_id) DO UPDATE SET scores = excluded.scores, total = excluded.total, comment = excluded.comment, submitted_at = excluded.submitted_at, updated_at = excluded.updated_at",
            &a![pid, u.id, rid, jstr(&scores), total, comment, t.clone(), t.clone(), t]).await?;
        self.audit(u.id, "kpi.peer.save", "kpi_period", pid, &format!("Đánh giá đồng nghiệp {} — {}", vs(&target, "full_name"), vs(&p, "name"))).await;
        Ok(json!({"ok": true, "total": total}))
    }

    // ═══ Việc cần xử lý + trang "của tôi" ═══
    pub(super) async fn inbox(&self, u: &User) -> R<Vec<Value>> {
        let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
        let mut items = vec![];
        let evs = self.all("SELECT e.*, u.full_name, p.name AS period_name, p.deadline, p.status AS period_status FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id JOIN users u ON u.id = e.user_id \
                            WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'open' AND e.status <> 'approved' ORDER BY p.year DESC, p.month DESC, u.sort_order", &[]).await?;
        let dir = self.director_id().await;
        for e in &evs {
            let (st, link, name, period) = (vs(e, "status"), format!("/kpi/evaluations/{}", vi(e, "id")), vs(e, "full_name"), vs(e, "period_name"));
            if vi(e, "user_id") == u.id {
                if st == "draft" {
                    let returned = !is_null(e, "returned_at");
                    let sub = if returned { format!("Bị trả lại: {}", vs(e, "return_note")) } else if !is_null(e, "deadline") { format!("Hạn nộp {}", fmt_date(vs(e, "deadline"))) } else { "Chưa nộp".into() };
                    items.push(json!({"kind": "self", "evaluation_id": e["id"], "period_name": period, "deadline": e["deadline"], "returned": returned, "title": format!("Tự đánh giá {period}"), "link": link,
                        "subtitle": sub, "badge": if returned { "Bị trả lại" } else { "Chưa nộp" }, "badgeColor": if returned { "red" } else { "orange" }}));
                }
                continue;
            }
            let (kind, title, badge, color) = if st == "submitted" && self.dept_reviewer_ids(e).await.contains(&u.id) {
                ("dept", format!("Nhận xét, đề xuất điểm: {name}"), "Trưởng phòng", "blue")
            } else if st == "dept_reviewed" && u.can(PERM_MANAGE) {
                ("hr", format!("Rà soát, tổng hợp: {name}"), phong.as_str(), "cyan")
            } else if st == "hr_reviewed" && if vi(e, "is_director") != 0 { u.can(PERM_MANAGE) } else { u.can(PERM_APPROVE) && dir.map(|d| d == u.id).unwrap_or(true) } {
                ("approve", format!("Phê duyệt: {name}"), "Chờ phê duyệt", "violet")
            } else {
                continue;
            };
            items.push(json!({"kind": kind, "evaluation_id": e["id"], "title": title, "subtitle": period, "link": link, "badge": badge, "badgeColor": color}));
        }
        if u.can(PERM_APPROVE) || u.can(PERM_MANAGE) {
            for a in self.all("SELECT a.*, u.full_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' AND a.deleted_at IS NULL AND a.user_id <> ?", &a![u.id]).await? {
                let link = if vs(&a, "target_type") == "evaluation" {
                    format!("/kpi/evaluations/{}", vi(&a, "target_id"))
                } else {
                    match self.one("SELECT q.year, q.quarter FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id WHERE r.id = ?", &a![vi(&a, "target_id")]).await? {
                        Some(q) => format!("/kpi/quarter?year={}&quarter={}", vi(&q, "year"), vi(&q, "quarter")),
                        None => "/kpi/quarter".into(),
                    }
                };
                items.push(json!({"kind": "appeal", "appeal_id": a["id"], "title": format!("Kiến nghị của {}", vs(&a, "full_name")), "subtitle": vs(&a, "content").chars().take(100).collect::<String>(), "link": link, "badge": "Kiến nghị", "badgeColor": "red"}));
            }
        }
        for p in self.all("SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND status = 'open' AND peer_enabled = 1 AND kind = 'month'", &[]).await? {
            let targets = self.peer_targets(u, vi(&p, "id")).await?;
            if targets.is_empty() {
                continue;
            }
            let fin: HashSet<i64> = self.all("SELECT reviewee_id FROM kpi_peer_reviews WHERE period_id = ? AND reviewer_id = ? AND submitted_at IS NOT NULL", &a![vi(&p, "id"), u.id]).await?.iter().map(|r| vi(r, "reviewee_id")).collect();
            let left = targets.iter().filter(|t| !fin.contains(&vi(t, "user_id"))).count();
            if left > 0 {
                items.push(json!({"kind": "peer", "period_id": p["id"], "title": format!("Đánh giá đồng nghiệp {}", vs(&p, "name")), "subtitle": format!("Còn {left}/{} đồng nghiệp chưa đánh giá (Mẫu 2A/2B)", targets.len()),
                    "link": format!("/kpi/peer/{}", vi(&p, "id")), "badge": "Đồng nghiệp", "badgeColor": "gray"}));
            }
        }
        if u.can(PERM_APPROVE) && dir.map(|d| d == u.id).unwrap_or(true) {
            for q in self.all("SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND kind = 'quarter' AND closed_at IS NOT NULL AND approved_at IS NULL", &[]).await? {
                items.push(json!({"kind": "quarter", "period_id": q["id"], "title": format!("Phê duyệt kết quả xếp loại {}", vs(&q, "name")), "subtitle": format!("{phong} đã tổng hợp, trình Giám đốc"),
                    "link": format!("/kpi/quarter?year={}&quarter={}", vi(&q, "year"), vi(&q, "quarter")), "badge": "Kết quả quý", "badgeColor": "violet"}));
            }
        }
        items.extend(self.annual_inbox(u).await?);
        Ok(items)
    }
    async fn home(&self, u: &User) -> R<Value> {
        let mine = self.all("SELECT e.*, p.name AS period_name, p.kind, p.year, p.month, p.quarter, p.deadline, p.status AS period_status, p.from_date, p.to_date, p.peer_enabled \
                             FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.year DESC, p.month DESC", &a![u.id]).await?;
        let mut history = vec![];
        for e in mine {
            let period = json!({"id": e["period_id"], "kind": e["kind"], "year": e["year"], "month": e["month"], "quarter": e["quarter"], "from_date": e["from_date"], "to_date": e["to_date"], "status": e["period_status"]});
            let deadline = if vs(&e, "status") == "approved" { self.appeal_deadline(vs(&e, "approved_at")).await } else { None };
            let mut row = json!({"id": e["id"], "period_id": e["period_id"], "period_name": e["period_name"], "period_status": e["period_status"], "deadline": e["deadline"], "status": e["status"],
                "form_code": e["form_code"], "submitted_at": e["submitted_at"], "approved_at": e["approved_at"], "returned_at": e["returned_at"], "return_note": e["return_note"], "appeal_deadline": deadline});
            let q = self.quick_result(&e, &period).await;
            if let (Some(r), Some(qm)) = (row.as_object_mut(), q.as_object()) {
                r.extend(qm.clone());
            }
            history.push(row);
        }
        let current = history.iter().find(|h| h["period_status"] == "open").cloned();
        let quarters: Vec<Value> = self.all("SELECT r.*, q.name AS period_name, q.year, q.quarter, q.approved_at FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id \
                                             WHERE r.user_id = ? AND q.deleted_at IS NULL AND q.approved_at IS NOT NULL ORDER BY q.year DESC, q.quarter DESC", &a![u.id]).await?
            .into_iter().map(|x| json!({"id": x["id"], "period_name": x["period_name"], "year": x["year"], "quarter": x["quarter"], "average": x["average"], "rank": x["final_rank"], "tntt": x["tntt_rate"], "approved_at": x["approved_at"]})).collect();
        Ok(json!({"current": current, "history": history, "quarters": quarters, "inbox": self.inbox(u).await?}))
    }

    // ═══ Nhắc việc ═══
    async fn run_reminders(&self, d: &str) -> R<Value> {
        let cal = self.calendar().await;
        let (mut drafts_n, mut hr_n) = (0, 0);
        if !cal.is_working_day(d) {
            return Ok(json!({"drafts": 0, "hr": 0}));
        }
        for p in self.all("SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND kind = 'month' AND status = 'open' AND deadline IS NOT NULL", &[]).await? {
            let dl = vs(&p, "deadline").to_string();
            let near = d <= dl.as_str() && Self::working_days_between(&cal, d, &dl) <= 3;
            let late = d > dl.as_str() && Self::working_days_between(&cal, &dl, d) == 2;
            if !near && !late {
                continue;
            }
            for e in self.all("SELECT id, user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'draft'", &a![vi(&p, "id")]).await? {
                let body = if near { format!("Hạn nộp: {}. Đề nghị hoàn thành tự chấm điểm, báo cáo tự đánh giá và nộp phiếu.", fmt_date(&dl)) } else { format!("Đã quá hạn nộp ({}). Đề nghị nộp phiếu ngay.", fmt_date(&dl)) };
                self.notify(&[vi(&e, "user_id")], "kpi.remind", &format!("Phiếu tự đánh giá {} chưa nộp", vs(&p, "name")), &body, &format!("/kpi/evaluations/{}", vi(&e, "id")), Some(("kpi_evaluation", vi(&e, "id"))), 0).await;
                drafts_n += 1;
            }
            let mut by_rev: HashMap<i64, i64> = HashMap::new();
            for e in self.all("SELECT * FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'submitted'", &a![vi(&p, "id")]).await? {
                for r in self.dept_reviewer_ids(&e).await {
                    *by_rev.entry(r).or_default() += 1;
                }
            }
            for (rid, n) in by_rev {
                self.notify(&[rid], "kpi.remind", &format!("Còn {n} phiếu đánh giá {} chờ trưởng phòng nhận xét", vs(&p, "name")), "", &format!("/kpi/periods/{}", vi(&p, "id")), None, 0).await;
            }
        }
        // Mốc của Phòng HCTH (Quy chế Điều 10)
        let (y, m) = (d[..4].parse::<i64>().unwrap_or(0), d[5..7].parse::<i64>().unwrap_or(0));
        let hr = self.perm_users(PERM_MANAGE).await;
        let on_or_after = |mut x: String| { for _ in 0..20 { if cal.is_working_day(&x) { break; } x = add_days(&x, 1); } x };
        let before = |x: &str| { let mut z = add_days(x, -1); for _ in 0..20 { if cal.is_working_day(&z) { break; } z = add_days(&z, -1); } z };
        let mut msgs: Vec<(String, String, String)> = vec![];
        if m % 3 == 0 {
            let q = m / 3;
            let roman = ROMAN[q as usize];
            let link = format!("/kpi/quarter?year={y}&quarter={q}");
            if d == on_or_after(format!("{y}-{m:02}-15")) || d == before(&format!("{y}-{m:02}-22")) {
                let open = self.val("SELECT COUNT(*) FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id WHERE p.kind = 'month' AND p.year = ? AND p.quarter = ? AND p.deleted_at IS NULL AND e.deleted_at IS NULL AND e.status <> 'approved'", &a![y, q]).await?;
                msgs.push((format!("Mốc trước ngày 22/{m:02}/{y}: hoàn thành đánh giá, xếp loại Quý {roman}/{y}"), format!("Quy chế Điều 10: quy trình 4 bước thực hiện trước ngày 22 của tháng cuối quý. Hiện còn {open} phiếu tháng trong quý chưa được phê duyệt."), link.clone()));
            }
            let (nm, ny) = if m == 12 { (1, y + 1) } else { (m + 1, y) };
            if d == on_or_after(format!("{y}-{m:02}-25")) {
                msgs.push((format!("Chuẩn bị hồ sơ gửi Phòng Văn hóa - Xã hội trước ngày 02/{nm:02}/{ny}"), format!("Hồ sơ đánh giá, xếp loại của Giám đốc Ban và báo cáo kết quả đánh giá VC, NLĐ Quý {roman}/{y} (Quy chế Điều 10 khoản 2). Xuất “Danh sách tổng hợp kết quả” (Phụ lục I) tại trang Tổng hợp quý."), link.clone()));
            }
        }
        // Ngày làm việc cuối cùng trước ngày 02 của tháng đầu quý tiếp theo
        let (nm, ny) = if m % 3 == 0 { if m == 12 { (1, y + 1) } else { (m + 1, y) } } else { (m, y) };
        if [1, 4, 7, 10].contains(&nm) && d == before(&format!("{ny}-{nm:02}-02")) {
            let (pq, py) = if nm == 1 { (4, ny - 1) } else { ((nm - 1) / 3, ny) };
            msgs.push((format!("Hạn gửi Phòng Văn hóa - Xã hội: trước ngày 02/{nm:02}/{ny}"), format!("Gửi hồ sơ đánh giá Giám đốc Ban và báo cáo kết quả đánh giá, xếp loại Quý {}/{py} (Quy chế Điều 10 khoản 2).", ROMAN[pq as usize]), format!("/kpi/quarter?year={py}&quarter={pq}")));
        }
        for (title, body, link) in msgs {
            self.notify(&hr, "kpi.milestone", &title, &body, &link, None, 0).await;
            hr_n += hr.len();
        }
        Ok(json!({"drafts": drafts_n, "hr": hr_n}))
    }

    // ═══ Sổ vi phạm: tính trừ điểm theo người–tháng, đồng bộ, Phụ lục II ═══
    pub(super) async fn ledger_calc(&self, rows: &[Value]) -> R<(HashMap<i64, Value>, Vec<Value>)> {
        let mut seen = HashSet::new();
        let (mut per, mut alerts) = (HashMap::new(), vec![]);
        for v in rows {
            let (uid, month) = (vi(v, "user_id"), vs(v, "date").get(..7).unwrap_or("").to_string());
            if !seen.insert((uid, month.clone())) {
                continue;
            }
            let (from, to) = month_range(month.get(..4).and_then(|x| x.parse().ok()).unwrap_or(2026), month.get(5..7).and_then(|x| x.parse().ok()).unwrap_or(1));
            let all = self.violations_for(uid, &from, &to).await?;
            let code = self.form_code_at(uid, &from).await?;
            let Some(f) = get_form(&code) else { continue };
            let ded = apply_deductions(&f.criteria, &all.iter().map(Self::viol_in).collect::<Vec<_>>());
            let flags = month_flags(&all.iter().map(Self::flag_in).collect::<Vec<_>>());
            let fj = form_json(&code);
            for mut p in ded.per_violation {
                let c = fj["criteria"].as_array().and_then(|a| a.iter().find(|c| c["key"] == p["criterion_key"])).cloned().unwrap_or(Value::Null);
                p["criterion_no"] = c["no"].clone();
                p["criterion_label"] = c["label"].clone();
                per.insert(vi(&p, "id"), p);
            }
            if flags.demote || ded.extra > 0.0 || flags.criticisms > 0 || flags.discipline {
                alerts.push(json!({"user_id": uid, "month": month, "full_name": v["full_name"], "department_name": v["department_name"], "form_code": code, "extra": ded.extra, "extraRaw": ded.extra_raw,
                    "demote": flags.demote, "demoteReasons": flags.demote_reasons, "criticisms": flags.criticisms, "discipline": flags.discipline, "late30": flags.late30, "unpaid": flags.unpaid, "flag": flags.flag}));
            }
        }
        Ok((per, alerts))
    }
    async fn sync_list(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let today = today_str();
        let month = q.get("month").cloned().unwrap_or_else(|| today[..7].to_string());
        let (y, m) = match (month.get(..4).and_then(|x| x.parse::<i64>().ok()), month.get(5..7).and_then(|x| x.parse::<i64>().ok())) {
            (Some(y), Some(m)) if month.len() == 7 && (1..=12).contains(&m) => (y, m),
            _ => return Err(bad("Tháng không hợp lệ")),
        };
        let (from, to) = month_range(y, m);
        let dep = q_int(q, "department_id");
        let mut existing: HashMap<String, (i64, String)> = HashMap::new();
        for x in self.all("SELECT id, source_ref, code FROM kpi_violations WHERE deleted_at IS NULL AND source_ref IS NOT NULL", &[]).await? {
            existing.insert(vs(&x, "source_ref").to_string(), (vi(&x, "id"), vs(&x, "code").to_string()));
        }
        let now = now_str();
        let cal = self.calendar().await;
        let label = |c: &str| cat_item(c).map(|i| i.label.clone()).unwrap_or_else(|| c.to_string());
        let attendance = crate::attendance::Svc::new(self.db.clone());
        let mut items: Vec<Value> = vec![];
        for usr in self.active_users().await? {
            let uid = vi(&usr, "id");
            if (dep.is_some() && vopt(&usr, "department_id") != dep) || !self.can_record_for(u, uid).await {
                continue;
            }
            let fc = self.form_code_at(uid, &from).await?;
            let item = |source: &str, sref: &str, date: &str, code: &str, desc: String, note: String, extra: (&str, Value), existing_id: Option<i64>| {
                let points = resolve_violation(code, &fc, None, None).ok().map(|r| r.points);
                let mut v = json!({"source": source, "source_ref": sref, "existing_id": existing_id, "user_id": uid, "full_name": usr["full_name"], "department_name": usr["department_name"],
                    "date": date, "code": code, "label": label(code), "points": points, "times": 1, "description": desc, "note": note});
                v[extra.0] = extra.1;
                v
            };
            let applies = |code: &str| cat_item(code).map(|c| catalog_applies(c, &fc)).unwrap_or(false);
            // Lịch họp: đến muộn ≥ 15 phút / vắng — chỉ trường hợp chưa có lý do
            for x in self.meeting_violations(uid, &from, &to).await {
                let (status, kind) = (vs(&x, "status"), vs(&x, "kind"));
                let code = if status == "absent" { if kind == "flag_ceremony" { "tg_vang_chao_co" } else { "tg_vang_hop" } } else { "tg_hop_muon" };
                let sref = format!("meeting:{}:{uid}", vi(&x, "meeting_id"));
                if !applies(code) || existing.contains_key(&sref) {
                    continue;
                }
                let late = x["late_minutes"].as_i64();
                let desc = format!("{}: {}{}", if kind == "flag_ceremony" { "Lễ chào cờ" } else { "Cuộc họp" }, vs(&x, "title"), late.map(|n| format!(" — đến muộn {n} phút")).unwrap_or_default());
                items.push(item("meetings", &sref, vs(&x, "date"), code, desc, String::new(), ("late_minutes", x["late_minutes"].clone()), None));
            }
            // Công việc trễ hạn theo số ngày làm việc (HD Điều 4.1.b(i)) — chỉ Mẫu 1A
            if !is_form_1b(&fc) {
                let tasks = self.all("SELECT id, title, status, due_date, submitted_at, completed_at FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' \
                                      AND parent_id IS NULL AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?", &a![uid, from.clone(), to.clone()]).await.unwrap_or_default();
                for tk in tasks {
                    let due = vs(&tk, "due_date");
                    let done_at = if vs(&tk, "submitted_at").is_empty() { vs(&tk, "completed_at") } else { vs(&tk, "submitted_at") };
                    let (end, open) = if !done_at.is_empty() && ["done", "review"].contains(&vs(&tk, "status")) {
                        if done_at <= due { continue; }
                        (done_at.get(..10).unwrap_or("").to_string(), false)
                    } else if due < now.as_str() {
                        (today.clone(), true)
                    } else {
                        continue;
                    };
                    let due_day = due.get(..10).unwrap_or("").to_string();
                    let next = Self::add_working_days(&cal, &due_day, 1);
                    let days = if end >= next { Self::working_days_between(&cal, &next, &end) } else { 0 }.max(1);
                    let code = if days <= 3 { "kc_tre_han_1_3" } else if days <= 5 { "kc_tre_han_4_5" } else { "kc_tre_han_tren5" };
                    let sref = format!("task:{}", vi(&tk, "id"));
                    let ex = existing.get(&sref);
                    if ex.map(|e| e.1 == code).unwrap_or(false) {
                        continue;
                    }
                    let desc = format!("Công việc #{}: {} — trễ {days} ngày làm việc{}", vi(&tk, "id"), vs(&tk, "title"), if open { " (đang quá hạn, tính đến hôm nay)" } else { "" });
                    let note = match ex { Some(e) => format!("Đã ghi sổ mức “{}” — xác nhận để cập nhật theo số ngày trễ mới", label(&e.1)), None if open => "Việc chưa hoàn thành — số ngày trễ còn tăng".into(), None => String::new() };
                    items.push(item("tasks", &sref, &due_day, code, desc, note, ("late_days", json!(days)), ex.map(|e| e.0)));
                }
            }
            // Chấm công: đi muộn / về sớm
            for x in attendance.lateness_violations(uid, &from, &to).await {
                let minutes = x["minutes"].as_i64().unwrap_or(0);
                if x["excused"].as_bool().unwrap_or(false) || minutes == 0 {
                    continue;
                }
                let code = if x["over30"].as_bool().unwrap_or(false) { "tg_muon_tu30" } else { "tg_muon_duoi30" };
                if !applies(code) {
                    continue;
                }
                let (date, early) = (vs(&x, "date"), vs(&x, "kind") == "early");
                let sref = format!("attendance:{uid}:{date}:{}", if early { "early" } else { "late" });
                let ex = existing.get(&sref);
                if ex.map(|e| e.1 == code).unwrap_or(false) {
                    continue;
                }
                let desc = format!("Chấm công ngày {}: {} {minutes} phút", fmt_date(date), if early { "về sớm" } else { "đi muộn" });
                let note = ex.map(|e| format!("Đã ghi sổ mức “{}” — xác nhận để cập nhật theo số phút mới", label(&e.1))).unwrap_or_default();
                items.push(item("attendance", &sref, date, code, desc, note, ("late_minutes", json!(minutes)), ex.map(|e| e.0)));
            }
        }
        items.sort_by(|a, b| (vs(a, "date"), vs(a, "full_name")).cmp(&(vs(b, "date"), vs(b, "full_name"))));
        Ok(json!({"month": month, "from": from, "to": to, "available": {"meetings": true, "tasks": true, "attendance": true}, "items": items}))
    }
    pub(super) async fn meeting_violations(&self, uid: i64, from: &str, to: &str) -> Vec<Value> {
        self.all("SELECT m.id AS meeting_id, substr(m.start_at, 1, 10) AS date, m.title, m.kind, x.attendance AS status, \
                  CASE WHEN x.attendance = 'late' THEN x.late_minutes END AS late_minutes FROM mt_members x JOIN mt_meetings m ON m.id = x.meeting_id \
                  WHERE x.user_id = ? AND m.deleted_at IS NULL AND m.status <> 'cancelled' AND substr(m.start_at, 1, 10) BETWEEN ? AND ? \
                  AND ((x.attendance = 'late' AND COALESCE(x.late_minutes, 0) >= 15) OR x.attendance = 'absent') AND COALESCE(x.excused, 0) = 0 ORDER BY m.start_at", &a![uid, from, to])
            .await
            .unwrap_or_default()
    }
    async fn sync_confirm(&self, u: &User, b: &Value) -> R<Value> {
        let list = b.get("items").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if list.is_empty() {
            return Err(bad("Chưa chọn dòng nào để ghi sổ"));
        }
        let (mut created, mut updated, mut skipped) = (vec![], vec![], vec![]);
        for raw in list.into_iter().take(500) {
            let sref = txt(&raw, "source_ref").unwrap_or_default();
            match self.confirm_one(u, &raw, &sref).await {
                Ok((id, true)) => created.push(id),
                Ok((id, false)) => updated.push(id),
                Err(e) => skipped.push(json!({"source_ref": sref, "reason": e.1})),
            }
        }
        Ok(json!({"created": created, "updated": updated, "skipped": skipped}))
    }
    async fn confirm_one(&self, u: &User, raw: &Value, sref: &str) -> R<(i64, bool)> {
        let src = txt(raw, "source").unwrap_or_default();
        let p: Vec<&str> = sref.split(':').collect();
        let num = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
        let valid = match src.as_str() {
            "meetings" => p.len() == 3 && p[0] == "meeting" && num(p[1]) && num(p[2]),
            "tasks" => p.len() == 2 && p[0] == "task" && num(p[1]),
            "attendance" => p.len() == 4 && p[0] == "attendance" && num(p[1]) && valid_date(p[2]) && ["late", "early"].contains(&p[3]),
            _ => return Err(bad("Nguồn đề xuất không hợp lệ")),
        };
        if !valid {
            return Err(bad("Mã nguồn không hợp lệ"));
        }
        if src == "attendance" && (p[1].parse::<i64>().ok() != opt_int(raw, "user_id") || Some(p[2]) != raw["date"].as_str()) {
            return Err(bad("Mã nguồn không khớp người/ngày vi phạm"));
        }
        // Lịch họp / công việc: mã nguồn phải thuộc đúng người vi phạm (theo cách `sync_list` sinh mã) — nếu không, bản ghi của người
        // này chiếm mã của người khác và đề xuất thật của người kia bị ẩn khỏi danh sách đồng bộ.
        let owner = match sref_subject(&src, sref) {
            Some(SrefSubject::User(uid)) => Some(uid),
            Some(SrefSubject::Task(tid)) => self.one("SELECT assignee_id FROM tasks WHERE id = ? AND deleted_at IS NULL", &a![tid]).await.ok().flatten().and_then(|t| vopt(&t, "assignee_id")),
            None => None,
        };
        if src != "attendance" && !sref_owner_ok(owner, opt_int(raw, "user_id")) {
            return Err(bad("Mã nguồn không khớp người vi phạm"));
        }
        let t = now_str();
        if let Some(ex) = self.one("SELECT * FROM kpi_violations WHERE source_ref = ? AND deleted_at IS NULL", &a![sref]).await? {
            if opt_int(raw, "existing_id") != Some(vi(&ex, "id")) {
                return Err(bad("Đã có trong sổ vi phạm"));
            }
            let mut d = json!({});
            for k in ["code", "late_days", "late_minutes", "description"] {
                if !is_null(raw, k) {
                    d[k] = raw[k].clone();
                }
            }
            self.update_violation(u, vi(&ex, "id"), &d).await?;
            return Ok((vi(&ex, "id"), false));
        }
        // Chỉ nhận các trường dữ kiện; quyết định miễn trừ/hạ bậc ghi qua màn hình sổ vi phạm
        let id = vi(&self.create_violation(u, raw).await?, "id");
        self.exec("UPDATE kpi_violations SET source = ?, source_ref = ?, updated_at = ? WHERE id = ?", &a![src, sref, t, id]).await?;
        Ok((id, true))
    }
    pub(super) async fn notify_violation(&self, actor: i64, id: i64, verb: &str) {
        let Ok(Some(v)) = self.one("SELECT * FROM kpi_violations WHERE id = ?", &a![id]).await else { return };
        let label = cat_item(vs(&v, "code")).map(|i| i.label.clone()).unwrap_or_else(|| vs(&v, "code").to_string());
        let times = vi(&v, "times");
        let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
        let body = format!("{label}{}{}. Liên hệ {phong} nếu có ý kiến.", if times > 1 { format!(" ({times} lần)") } else { String::new() },
            if vi(&v, "excused") != 0 { " — không trừ điểm".to_string() } else { format!(" — trừ {} điểm/lần", fmt_num(vf(&v, "points"))) });
        self.notify(&[vi(&v, "user_id")], "kpi.violation", &format!("{verb} vi phạm ngày {}", fmt_date(vs(&v, "date"))), &body,
            &format!("/kpi/violations?month={}&user_id={}", vs(&v, "date").get(..7).unwrap_or(""), vi(&v, "user_id")), Some(("kpi_violation", id)), actor).await;
    }
}

// ═══ HTTP ═══
type Qs = Query<HashMap<String, String>>;
type Body = Option<Json<Value>>;

async fn home(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.home(&u).await)
}
async fn period_export(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(query): Qs) -> Out {
    let r: R<axum::response::Response> = async {
        let p = s.get_period(id).await?.filter(|p| vs(p, "kind") == "month").ok_or_else(|| not_found("Không tìm thấy kỳ đánh giá tháng"))?;
        let all = KpiService::can_see_all(&u);
        if !all && u.managed_dept_ids.is_empty() {
            return Err(forbidden("Bạn không có quyền xuất kết quả kỳ này"));
        }
        let evs = s.all("SELECT e.*, u.full_name, d.name AS department_name FROM kpi_evaluations e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = e.department_id \
                         WHERE e.period_id = ? AND e.deleted_at IS NULL ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name", &a![id]).await?;
        let chu_tich = s.tham_quyen().await.chu_tich;
        let phong = platform_core::cau_hinh::phong_hc(&s.db).await;
        let mut rows = vec![];
        for e in evs.into_iter().filter(|e| all || vopt(e, "department_id").map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false)) {
            let q = s.quick_result(&e, &p).await;
            let lb = |k: &str| json!(rank_label(q[k].as_str().unwrap_or("")));
            let mut note = if q["provisional"].as_bool().unwrap_or(false) { "Tạm tính — chưa được Giám đốc phê duyệt".to_string() } else { String::new() };
            if vi(&e, "is_director") != 0 {
                note.push_str(&format!(" Thẩm quyền đánh giá: {chu_tich}"));
            }
            let title = if vs(&e, "title").is_empty() { e["position_name"].clone() } else { e["title"].clone() };
            rows.push(vec![json!(rows.len() + 1), e["full_name"].clone(), title, e["department_name"].clone(), json!(form_short(vs(&e, "form_code"))), json!(status_label(vs(&e, "status"), &phong)),
                q["selfOfficial"].clone(), lb("selfRank"), q["total"].clone(), q["extra"].clone(), q["official"].clone(), lb("rank"), json!(q["demoted"].as_bool().unwrap_or(false)),
                if q["rank"].is_null() { Value::Null } else { q["tntt"].clone() }, q["actualDays"].clone(), json!(note)]);
        }
        s.audit(u.id, "kpi.period.export", "kpi_period", id, &format!("Xuất kết quả kỳ {}", vs(&p, "name"))).await;
        Ok(table(&query, &format!("ket-qua-danh-gia-{:02}-{}.csv", vi(&p, "month"), vi(&p, "year")), &["STT", "Họ và tên", "Chức vụ, chức danh", "Phòng", "Mẫu phiếu", "Trạng thái", "Điểm tự chấm (chính thức)", "Cá nhân tự xếp loại",
            "Tổng điểm đạt được", "Điểm trừ bổ sung", "Tổng điểm chính thức", "Xếp loại", "Hạ 01 bậc trong tháng", "Tỷ lệ TNTT (%)", "Ngày làm việc thực tế", "Ghi chú"], rows))
    }
    .await;
    r.map_err(into_resp)
}
async fn quarter_get(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    j(async { let (y, qt) = year_quarter(q_int(&q, "year"), q_int(&q, "quarter"))?; s.quarter_view(&u, y, qt).await }.await)
}
async fn quarter_close(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let b = body(b);
    let r = async { let (y, q) = year_quarter(opt_int(&b, "year"), opt_int(&b, "quarter"))?; s.quarter_close(&u, y, q).await }.await;
    done(&st, "kpi.quarter.closed", "kpi_period", 0, u.id, r)
}
async fn quarter_approve(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_APPROVE])?;
    let b = body(b);
    let r = async { let (y, q) = year_quarter(opt_int(&b, "year"), opt_int(&b, "quarter"))?; s.quarter_approve(&u, y, q, &b).await }.await;
    done(&st, "kpi.quarter.approved", "kpi_period", 0, u.id, r)
}
async fn quarter_reopen(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let b = body(b);
    let r = async { let (y, q) = year_quarter(opt_int(&b, "year"), opt_int(&b, "quarter"))?; s.quarter_reopen(&u, y, q, &b).await }.await;
    done(&st, "kpi.quarter.reopened", "kpi_period", 0, u.id, r)
}
async fn quarter_export(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let r: R<axum::response::Response> = async {
        let (year, quarter) = year_quarter(q_int(&q, "year"), q_int(&q, "quarter"))?;
        if !KpiService::can_see_all(&u) && u.managed_dept_ids.is_empty() {
            return Err(forbidden("Bạn không có quyền xuất tổng hợp quý"));
        }
        let (qp, _, data) = s.quarter_visible(&u, year, quarter).await?;
        let approved = qp.as_ref().map(|p| !is_null(p, "approved_at")).unwrap_or(false);
        let dir = s.director_id().await;
        let months: Vec<i64> = (0..3).map(|i| (quarter - 1) * 3 + 1 + i).collect();
        let chu_tich = s.tham_quyen().await.chu_tich;
        let heads: Vec<String> = months.iter().map(|m| format!("Điểm tháng {m}")).collect();
        let rows: Vec<Vec<Value>> = data.iter().enumerate().map(|(i, x)| {
            let score = |m: i64| json!(x["months"].as_array().and_then(|a| a.iter().find(|k| vi(k, "month") == m)).and_then(|k| k["score"].as_f64()).map(fmt_num));
            let lb = |k: &str| json!(rank_label(x[k].as_str().unwrap_or("")));
            let join = |k: &str| x[k].as_array().map(|a| a.iter().filter_map(|y| y.as_str()).collect::<Vec<_>>().join("; ")).unwrap_or_default();
            let mut notes = join("notes");
            if Some(vi(x, "user_id")) == dir {
                notes.push_str(&format!("; Thẩm quyền đánh giá: {chu_tich} (Quy chế Điều 5)"));
            }
            if !approved {
                notes.push_str("; Chưa được Giám đốc phê duyệt");
            }
            let mau = form_json(vs(x, "form_code"))["mau"].as_str().map(|m| format!("Mẫu {m}"));
            let title = if vs(x, "title").is_empty() { x["position_name"].clone() } else { x["title"].clone() };
            vec![json!(i + 1), x["full_name"].clone(), title, x["department_name"].clone(), json!(mau), score(months[0]), score(months[1]), score(months[2]), json!(x["average"].as_f64().map(fmt_num)),
                 lb("baseRank"), json!(join("reasons")), lb("rank"), if x["rank"].is_null() { Value::Null } else { x["tntt"].clone() }, json!(x["actualDays"].as_f64().filter(|d| *d > 0.0).map(fmt_num)), json!(notes.trim_start_matches("; "))]
        }).collect();
        s.audit(u.id, "kpi.quarter.export", "kpi_period", qp.as_ref().map(|p| vi(p, "id")).unwrap_or(0), &format!("Xuất Phụ lục I Quý {quarter}/{year}")).await;
        Ok(table(&q, &format!("phu-luc-I-tong-hop-ket-qua-quy-{quarter}-{year}.csv"), &["STT", "Họ và tên", "Chức vụ, chức danh", "Phòng", "Mẫu phiếu", heads[0].as_str(), heads[1].as_str(), heads[2].as_str(),
            "Điểm bình quân quý", "Xếp loại theo điểm", "Căn cứ điều chỉnh", "Xếp loại chất lượng quý", "Mức chi TNTT (%)", "Số ngày làm việc thực tế", "Ghi chú"], rows))
    }
    .await;
    r.map_err(into_resp)
}
async fn quarter_appeal(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(rid): Path<i64>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.quarter_appeal(&u, rid, &body(b)).await;
    done(&st, "kpi.appeal.created", "kpi_appeal", 0, u.id, r)
}
async fn peer_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>) -> Out {
    j(s.peer_view(&u, pid).await)
}
async fn peer_put(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path((pid, rid)): Path<(i64, i64)>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.peer_save(&u, pid, rid, &body(b)).await;
    done(&st, "kpi.peer.saved", "kpi_period", pid, u.id, r)
}
async fn reminders_run(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let d = txt(&body(b), "date").filter(|d| valid_date(d)).unwrap_or_else(today_str);
    let r = s.run_reminders(&d).await.map(|mut v| {
        v["date"] = json!(d);
        v
    });
    s.audit(u.id, "kpi.reminders.run", "kpi_period", 0, &format!("Chạy nhắc việc đánh giá ngày {d}")).await;
    j(r)
}
async fn sync_get(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(&u, &[PERM_RECORD])?;
    j(s.sync_list(&u, &q).await)
}
async fn confirm_post(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_RECORD])?;
    let r = s.sync_confirm(&u, &body(b)).await;
    if let Ok(v) = &r {
        for id in v["created"].as_array().into_iter().flatten().filter_map(|x| x.as_i64()) {
            s.audit(u.id, "kpi.violation.create", "kpi_violation", id, "Ghi sổ vi phạm (đồng bộ)").await;
            s.notify_violation(u.id, id, "Ghi nhận").await;
            st.events.emit("kpi.violation.created", json!({"id": id, "type": "kpi_violation", "actor_id": u.id}));
        }
        for id in v["updated"].as_array().into_iter().flatten().filter_map(|x| x.as_i64()) {
            s.audit(u.id, "kpi.violation.update", "kpi_violation", id, "Cập nhật vi phạm từ đồng bộ").await;
            st.events.emit("kpi.violation.updated", json!({"id": id, "type": "kpi_violation", "actor_id": u.id}));
        }
    }
    j(r)
}
async fn export_pl2(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let r: R<axum::response::Response> = async {
        let month = q.get("month").cloned().unwrap_or_else(|| today_str()[..7].to_string());
        let (y, m) = match (month.get(..4).and_then(|x| x.parse::<i64>().ok()), month.get(5..7).and_then(|x| x.parse::<i64>().ok())) {
            (Some(y), Some(m)) if month.len() == 7 && (1..=12).contains(&m) => (y, m),
            _ => return Err(bad("Tháng không hợp lệ")),
        };
        if !KpiService::can_see_all(&u) && u.managed_dept_ids.is_empty() {
            return Err(forbidden("Bạn không có quyền xuất Phụ lục II"));
        }
        let (from, to) = month_range(y, m);
        let mut args = a![from, to];
        let scope = if KpiService::can_see_all(&u) {
            "1=1".to_string()
        } else {
            args.push(Arg::I(u.id));
            args.extend(u.managed_dept_ids.iter().map(|d| Arg::I(*d)));
            format!("(v.user_id = ? OR v.department_id IN ({}))", marks(u.managed_dept_ids.len()))
        };
        let rows: Vec<Value> = s.all(&format!("SELECT v.*, u.full_name, d.name AS department_name FROM kpi_violations v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = v.department_id \
                               WHERE v.deleted_at IS NULL AND v.date BETWEEN ? AND ? AND {scope} ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name, v.date, v.id"), &args).await?
            .into_iter().map(KpiService::decorate_violation).collect();
        let (per, alerts) = s.ledger_calc(&rows).await?;
        let totals: HashMap<i64, f64> = alerts.iter().map(|a| (vi(a, "user_id"), vf(a, "extra"))).collect();
        let out: Vec<Vec<Value>> = rows.iter().filter_map(|v| per.get(&vi(v, "id")).filter(|c| vf(c, "extra") > 0.0).map(|c| (v, c))).enumerate().map(|(i, (v, c))| {
            vec![json!(i + 1), v["full_name"].clone(), v["department_name"].clone(), json!(format!("{m:02}/{y}")), json!(format!("{}. {}", vs(c, "criterion_no"), vs(c, "criterion_label"))), v["label"].clone(),
                 json!(fmt_date(vs(v, "date"))), v["times"].clone(), json!(fmt_num(vf(v, "points"))), json!(fmt_num(vf(c, "applied"))), json!(fmt_num(vf(c, "extra"))),
                 json!(fmt_num(totals.get(&vi(v, "user_id")).copied().unwrap_or(0.0))), v["description"].clone()]
        }).collect();
        s.audit(u.id, "kpi.violation.export_pl2", "kpi_violation", 0, &format!("Xuất Phụ lục II tháng {month}")).await;
        Ok(table(&q, &format!("phu-luc-II-diem-tru-bo-sung-thang-{m:02}-{y}.csv"), &["STT", "Họ và tên", "Phòng", "Tháng", "Tiêu chí", "Hành vi vi phạm", "Ngày vi phạm", "Số lần vi phạm", "Mức điểm trừ/lần",
            "Điểm trừ trong khung tiêu chí", "Điểm trừ bổ sung", "Tổng điểm trừ bổ sung của cá nhân trong tháng (tối đa 10)", "Ghi chú"], out))
    }
    .await;
    r.map_err(into_resp)
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/kpi/home", get(home))
        .route("/api/kpi/periods/{id}/export", get(period_export))
        .route("/api/kpi/quarter", get(quarter_get))
        .route("/api/kpi/quarter/close", post(quarter_close))
        .route("/api/kpi/quarter/approve", post(quarter_approve))
        .route("/api/kpi/quarter/reopen", post(quarter_reopen))
        .route("/api/kpi/quarter/export", get(quarter_export))
        .route("/api/kpi/quarter/results/{rid}/appeals", post(quarter_appeal))
        .route("/api/kpi/peer/{pid}", get(peer_get))
        .route("/api/kpi/peer/{pid}/{rid}", put(peer_put))
        .route("/api/kpi/reminders/run", post(reminders_run))
        .route("/api/kpi/violations/sync", get(sync_get))
        .route("/api/kpi/violations/confirm", post(confirm_post))
        .route("/api/kpi/violations/export-pl2", get(export_pl2))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sref_subject_follows_sync_list_formats() {
        assert_eq!(sref_subject("meetings", "meeting:999:2"), Some(SrefSubject::User(2)));
        assert_eq!(sref_subject("tasks", "task:41"), Some(SrefSubject::Task(41)));
        assert_eq!(sref_subject("attendance", "attendance:7:2026-03-02:late"), Some(SrefSubject::User(7)));
        assert_eq!(sref_subject("meetings", "meeting:99999999999999999999:2"), Some(SrefSubject::User(2)));
        // Sai dạng / nguồn lệch tiền tố / số không hợp lệ
        for (src, sref) in [("meetings", "meeting:999"), ("meetings", "meeting:999:x"), ("meetings", "meeting::2"), ("meetings", "task:5"), ("tasks", "task:5:2"),
            ("tasks", "task:-5"), ("tasks", "meeting:1:2"), ("manual", "meeting:1:2"), ("meetings", ""), ("meetings", "meeting:1:99999999999999999999")] {
            assert_eq!(sref_subject(src, sref), None, "{src} {sref}");
        }
    }
    #[test]
    fn sref_owner_must_be_the_violator() {
        // Trưởng phòng gửi mã của id 2 cho user_id 5 ⇒ lệch người.
        let owner = match sref_subject("meetings", "meeting:999:2") {
            Some(SrefSubject::User(u)) => Some(u),
            _ => None,
        };
        assert!(!sref_owner_ok(owner, Some(5)));
        assert!(sref_owner_ok(owner, Some(2)));
        assert!(!sref_owner_ok(owner, None));
        // Công việc không tồn tại / chưa giao cho ai ⇒ không có chủ ⇒ không khớp (kể cả khi không gửi user_id).
        assert!(!sref_owner_ok(None, Some(5)));
        assert!(!sref_owner_ok(None, None));
    }
}
