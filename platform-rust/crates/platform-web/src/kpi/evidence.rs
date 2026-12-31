//! Căn cứ chấm điểm: danh sách chi tiết đứng sau các con số gợi ý trên phiếu tháng
//! (công việc đúng hạn / trễ hạn, điểm danh họp, ngày nghỉ, sáng kiến).
//!
//! Hai lớp quyền: (1) phải xem được phiếu (`load_eval`); (2) từng dòng chỉ lộ tên khi người gọi xem
//! được chính bản ghi đó theo luật của phân hệ gốc — không xem được thì giữ dòng (để khớp số đếm)
//! nhưng che tên và mã bản ghi.
//! Khi phiếu được duyệt, danh sách được chụp lại vào `result_json.evidence` để còn giải trình về sau.

use super::*;
use platform_core::entity::EntityAccess;

const LIMIT: usize = 500;

/// Cờ của một công việc, cùng cách tính với `task_stats`.
pub(super) fn task_flags(status: &str, due: &str, submitted: &str, completed: &str, now: &str) -> Value {
    let at = if submitted.is_empty() { completed } else { submitted };
    let done = status == "done";
    json!({
        "done": done,
        "onTime": done && !at.is_empty() && at <= due,
        "early": done && !at.is_empty() && at.get(..10) < due.get(..10),
        "late": done && !at.is_empty() && at > due,
        "overdue": !done && due < now,
    })
}

/// Nguồn minh chứng đứng sau MỘT tiêu chí — dùng ĐÚNG luật của `suggestions` (kpi.rs:1145) để
/// hai nơi không bao giờ nói khác nhau: tiêu chí không tự động ⇒ sổ vi phạm; `sang_tao` ⇒ sáng kiến
/// bên Bảng tin; tiêu chí tự động khác ⇒ thống kê Công việc. Biểu mẫu 1b không gợi ý từ Công việc
/// nên tiêu chí tự động của nó KHÔNG có nguồn chi tiết.
pub(super) fn crit_source(c: &Crit, form_code: &str) -> &'static str {
    match c.auto.as_deref() {
        None => "violations",
        Some("sang_tao") => "news",
        Some(_) if is_form_1b(form_code) => "none",
        Some(_) => "tasks",
    }
}

impl KpiService {
    /// Danh sách thô (chưa che) của một người trong khoảng ngày.
    pub(super) async fn raw_evidence(&self, uid: i64, from: &str, to: &str) -> R<Value> {
        let now = now_str();
        // Lỗi truy vấn phải nổi lên, KHÔNG đổi thành danh sách rỗng: người chấm sẽ tưởng là không có
        // minh chứng, và ảnh chụp lúc phê duyệt sẽ giữ cái rỗng đó mãi.
        let tasks: Vec<Value> = self.all("SELECT id, title, status, due_date, submitted_at, completed_at, quality FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? \
                AND status <> 'cancelled' AND parent_id IS NULL AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ? ORDER BY due_date, id", &a![uid, from, to])
            .await?.into_iter().map(|mut t| {
                let f = task_flags(vs(&t, "status"), vs(&t, "due_date"), vs(&t, "submitted_at"), vs(&t, "completed_at"), &now);
                t["flags"] = f;
                t
            }).collect();
        let meetings = self.all("SELECT m.id, m.title, substr(m.start_at, 1, 16) AS start_at, x.attendance, x.late_minutes, COALESCE(x.excused, 0) AS excused FROM mt_members x \
                JOIN mt_meetings m ON m.id = x.meeting_id WHERE x.user_id = ? AND m.deleted_at IS NULL AND m.status <> 'cancelled' AND substr(m.start_at, 1, 10) BETWEEN ? AND ? ORDER BY m.start_at, m.id",
            &a![uid, from, to]).await?;
        let leave = self.all("SELECT r.id, r.type_name, d.date, d.portion, r.counts_as_working FROM to_request_days d JOIN to_requests r ON r.id = d.request_id \
                WHERE r.user_id = ? AND r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ? ORDER BY d.date, r.id", &a![uid, from, to]).await?;
        let ideas = self.all("SELECT id, title, substr(applied_at, 1, 10) AS date FROM news_posts WHERE deleted_at IS NULL AND type = 'idea' AND author_id = ? AND idea_status = 'applied' \
                AND applied_at IS NOT NULL AND substr(applied_at, 1, 10) BETWEEN ? AND ? ORDER BY applied_at, id", &a![uid, from, to]).await?;
        Ok(json!({"takenAt": now, "tasks": tasks, "meetings": meetings, "leave": leave, "ideas": ideas}))
    }

    /// Che tên những dòng người gọi không được xem, rồi cắt ở `LIMIT` kèm tổng thật.
    async fn mask_list(&self, u: &User, list: Value, access: &dyn EntityAccess, hide: &[&str]) -> Value {
        let all = list.as_array().cloned().unwrap_or_default();
        let total = all.len();
        let mut rows = Vec::with_capacity(total.min(LIMIT));
        // Nhiều dòng cùng một bản ghi (đơn nghỉ nhiều ngày) chỉ hỏi quyền một lần.
        let mut seen = std::collections::HashMap::new();
        for mut r in all.into_iter().take(LIMIT) {
            let id = vi(&r, "id");
            let ok = match seen.get(&id) {
                Some(v) => *v,
                None => {
                    let v = access.can_view(u, id).await;
                    seen.insert(id, v);
                    v
                }
            };
            if !ok {
                for k in hide {
                    r[*k] = Value::Null;
                }
                r["id"] = Value::Null;
                r["hidden"] = json!(true);
            }
            rows.push(r);
        }
        json!({"rows": rows, "total": total})
    }

    /// `criterion = None` ⇒ trả trọn bốn danh sách như trước (giữ nguyên hợp đồng cũ).
    /// `criterion = Some(khóa)` ⇒ chỉ trả danh sách đứng sau ĐÚNG tiêu chí đó, để mở thẳng từ dòng
    /// tiêu chí trên phiếu mà không phải tự lọc ở giao diện.
    pub async fn evidence(&self, u: &User, id: i64, criterion: Option<&str>) -> R<Value> {
        let (ev, period) = self.load_eval(u, id).await?;
        if vs(&period, "kind") != "month" {
            return Err(bad("Căn cứ chi tiết chỉ có ở phiếu tháng"));
        }
        let saved = (vs(&ev, "status") == "approved")
            .then(|| serde_json::from_str::<Value>(vs(&ev, "result_json")).ok())
            .flatten()
            .and_then(|s| s.get("evidence").cloned())
            .filter(|v| v.is_object());
        let frozen = saved.is_some();
        let raw = match saved {
            Some(v) => v,
            None => self.raw_evidence(vi(&ev, "user_id"), vs(&period, "from_date"), vs(&period, "to_date")).await?,
        };
        let tasks_access = crate::tasks::TaskEntity::new(crate::tasks::TaskService::new(self.db.clone()));
        let meet_access = crate::meetings::MeetingEntity::new(crate::meetings::MeetingService::new(self.db.clone()));
        let leave_access = crate::timeoff::TimeoffEntity::new(self.db.clone());
        if let Some(key) = criterion {
            let code = vs(&ev, "form_code").to_string();
            let f = get_form(&code).ok_or_else(|| bad("Phiếu chưa gắn biểu mẫu nên không tra được tiêu chí"))?;
            let c = f.criteria.iter().find(|c| c.key == key).ok_or_else(|| bad("Tiêu chí không có trong biểu mẫu của phiếu"))?;
            let src = crit_source(c, &code);
            let mut out = json!({ "criterion": key, "criterionNo": c.no, "source": src, "frozen": frozen,
                "snapshotMissing": !frozen && vs(&ev, "status") == "approved", "takenAt": raw["takenAt"] });
            match src {
                "tasks" => out["tasks"] = self.mask_list(u, raw["tasks"].clone(), &tasks_access, &["title"]).await,
                "news" => out["ideas"] = json!({"total": raw["ideas"].as_array().map_or(0, Vec::len), "rows": raw["ideas"]}),
                "violations" => {
                    // Lấy thẳng từ `compute_eval` để số điểm trừ KHÔNG tính lại ở đây (tính hai nơi là
                    // hai nơi lệch nhau). Lọc theo đúng khóa tiêu chí của từng vi phạm.
                    let calc = self.compute_eval(&ev, &period).await?;
                    let rows: Vec<Value> = calc["violations"].as_array().cloned().unwrap_or_default().into_iter().filter(|v| vs(v, "criterion_key") == key).collect();
                    out["violations"] = json!({"total": rows.len(), "rows": rows});
                    // Điểm danh họp là NGUỒN sinh ra vi phạm đi muộn / vắng họp, nên kèm theo để đối chiếu.
                    out["meetings"] = self.mask_list(u, raw["meetings"].clone(), &meet_access, &["title"]).await;
                }
                // "none": tiêu chí tự động của biểu mẫu 1b — nói rõ là không có danh sách, KHÔNG trả rỗng
                // im lặng (rỗng trông y hệt "không có minh chứng").
                _ => out["note"] = json!("Tiêu chí này không có danh sách chi tiết: biểu mẫu 1b không lấy gợi ý từ phân hệ Công việc"),
            }
            let _ = &leave_access;
            return Ok(out);
        }
        Ok(json!({
            "frozen": frozen,
            // Phiếu duyệt trước khi có ảnh chụp: chỉ còn số liệu hiện tại, phải nói rõ.
            "snapshotMissing": !frozen && vs(&ev, "status") == "approved",
            "takenAt": raw["takenAt"],
            "tasks": self.mask_list(u, raw["tasks"].clone(), &tasks_access, &["title"]).await,
            "meetings": self.mask_list(u, raw["meetings"].clone(), &meet_access, &["title"]).await,
            "leave": self.mask_list(u, raw["leave"].clone(), &leave_access, &["type_name"]).await,
            // Sáng kiến đã được áp dụng là bài công bố chung; phiếu đã nêu tên trong phần gợi ý.
            "ideas": {"total": raw["ideas"].as_array().map_or(0, Vec::len), "rows": raw["ideas"]},
        }))
    }
}

pub(super) async fn evidence_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let crit = q.get("criterion").map(|x| x.trim()).filter(|x| !x.is_empty());
    j(s.evidence(&u, id, crit).await)
}

#[cfg(test)]
mod tests {
    use super::task_flags;

    #[test]
    fn co_cong_viec_khop_cach_tinh_thong_ke() {
        let now = "2026-12-20 00:00:00";
        let f = |st, sub, done| task_flags(st, "2026-12-10 17:00", sub, done, now);
        assert_eq!(f("done", "", "2026-12-09 08:00")["early"], true);
        assert_eq!(f("done", "", "2026-12-09 08:00")["onTime"], true);
        // Mốc nộp được ưu tiên hơn mốc hoàn thành.
        assert_eq!(f("done", "2026-12-10 16:00", "2026-12-12 08:00")["onTime"], true);
        assert_eq!(f("done", "", "2026-12-11 08:00")["late"], true);
        assert_eq!(f("doing", "", "")["overdue"], true);
        assert_eq!(f("done", "", "")["onTime"], false);
    }
}
