//! Lập kế hoạch một đơn nghỉ: số ngày theo buổi/giờ, thời hạn nộp, trùng đơn, quỹ phép, người duyệt.
//! Port `plan()`, `resolveApprover()`, `hourlySpan()` của `server/modules/timeoff/service.js`.
use super::fund::{DayPlan, Env};
use super::util::*;
use crate::meetings::{bad, conflict};
use crate::tb;
use platform_core::cau_hinh;
use serde_json::{json, Value};

pub struct Approver {
    pub id: i64,
    pub level: &'static str,
    pub basis: String,
    pub self_approve: bool,
    /// Bước đang chờ, chỉ có khi loại nghỉ cấu hình duyệt nhiều bước (dòng 544).
    pub step_seq: Option<i64>,
}
/// Tên gọi từng cấp duyệt, dùng cho câu giải thích gửi người dùng.
pub const LEVEL_NAMES: [(&str, &str); 4] = [
    ("head", "Phụ trách phòng"),
    ("leader", "Lãnh đạo Ban phụ trách phòng"),
    ("director", "Giám đốc"),
    ("user", "Người duyệt chỉ định"),
];
pub struct Span {
    pub hours: f64,
    pub minutes: i64,
    pub raw_minutes: i64,
    pub portion: f64,
    pub part: &'static str,
}
pub struct Plan {
    pub type_row: Value,
    pub from: String,
    pub to: String,
    pub from_part: String,
    pub to_part: String,
    pub days: Vec<DayPlan>,
    pub total: f64,
    pub return_date: String,
    pub deadline: Option<String>,
    pub urgent: bool,
    pub approver: Approver,
    pub warnings: Vec<String>,
    pub per_year: Vec<(String, f64)>,
    pub is_late: bool,
    pub fund_mode: String,
    pub unit: &'static str,
    pub from_time: Option<String>,
    pub to_time: Option<String>,
    pub hours: Option<f64>,
    pub span: Option<Span>,
    pub allocation: Vec<Value>,
}
#[derive(Default)]
pub struct PlanOpts {
    pub exclude_id: i64,
    pub has_files: bool,
    pub relax: bool,
}

impl Env {
    pub async fn get_type(&self, id: i64) -> R<Option<Value>> {
        one(&self.db, "SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL", &tb![id]).await
    }
    pub async fn get_req(&self, id: i64) -> R<Option<Value>> {
        one(&self.db, "SELECT * FROM to_requests WHERE id = ? AND deleted_at IS NULL", &tb![id]).await
    }
    /// Các bước duyệt đã cấu hình cho một loại nghỉ, đã lọc theo số ngày của đơn (dòng 544).
    /// Bước có `min_days` thì chỉ áp dụng khi đơn nghỉ từ ngần ấy ngày trở lên, nên cùng một
    /// loại nghỉ có thể một bước với đơn ngắn và nhiều bước với đơn dài.
    pub async fn steps_of(&self, type_id: i64, days: f64) -> R<Vec<Value>> {
        let all = rows(
            &self.db,
            "SELECT s.*, u.full_name AS user_name FROM to_type_steps s LEFT JOIN users u ON u.id = s.user_id \
             WHERE s.type_id = ? AND s.deleted_at IS NULL ORDER BY s.seq",
            &tb![type_id],
        )
        .await?;
        Ok(all.into_iter().filter(|x| x.get("min_days").and_then(Value::as_f64).map_or(true, |m| days + 1e-9 >= m)).collect())
    }
    /// Người thật đứng sau một cấp duyệt. Không nhận chính người nộp đơn và người đã nghỉ việc.
    async fn user_at_level(&self, uid: i64, level: &str, user_id: Option<i64>) -> Option<i64> {
        let a = match level {
            "head" => self.dept_head_of(uid).await,
            "leader" => self.dept_leader_of(uid).await,
            "director" => self.director_id().await,
            "user" => user_id.filter(|x| *x != 0),
            _ => None,
        };
        match a.filter(|a| *a != uid) {
            Some(a) if self.is_active(a).await => Some(a),
            _ => None,
        }
    }
    /// Bước kế tiếp còn hiệu lực sau bước `sau_buoc` (None = tìm bước đầu tiên).
    /// Bỏ qua bước không tìm được người duyệt thật (ví dụ phòng chưa có phụ trách), để đơn
    /// không kẹt vì một mắt xích trống.
    pub async fn next_step(&self, uid: i64, type_id: i64, days: f64, sau_buoc: Option<i64>) -> R<Option<(i64, &'static str, i64, String)>> {
        for x in self.steps_of(type_id, days).await? {
            let seq = i_of(&x, "seq").unwrap_or(0);
            if sau_buoc.map_or(false, |s| seq <= s) {
                continue;
            }
            let lv = s_of(&x, "level");
            let level: &'static str = match lv.as_str() {
                "head" => "head",
                "leader" => "leader",
                "user" => "user",
                _ => "director",
            };
            if let Some(a) = self.user_at_level(uid, level, i_of(&x, "user_id")).await {
                let ghi = opt_s(&x, "note").unwrap_or_default();
                return Ok(Some((seq, level, a, ghi)));
            }
        }
        Ok(None)
    }
    /// Người duyệt: head → leader → director; trùng người nộp/không hoạt động → lên cấp trên.
    pub async fn resolve_approver(&self, uid: i64, t: &Value, days: f64) -> R<Approver> {
        let director = self.director_id().await;
        let rule = { let r = s_of(t, "approver_rule"); if r.is_empty() { "duration".to_string() } else { r } };
        let tname = s_of(t, "name");
        let (level, mut basis): (&str, String);
        match rule.as_str() {
            "duration" => {
                level = if days <= 0.5 { "head" } else if days <= 1.0 { "leader" } else { "director" };
                basis = if days <= 0.5 {
                    "Nghỉ không quá nửa buổi làm việc: Phụ trách phòng xem xét, phê duyệt".to_string()
                } else if days <= 1.0 {
                    "Nghỉ 01 ngày làm việc: Lãnh đạo Ban phụ trách phòng xem xét, quyết định".to_string()
                } else {
                    format!("Nghỉ {} ngày (trên 01 ngày làm việc): Giám đốc xem xét, phê duyệt", fmt_n(days))
                };
                basis += " (Hướng dẫn chấm điểm – QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii))";
            }
            "dept_head" => {
                level = "head";
                basis = if s_of(t, "kind") == "business" {
                    "Đi họp, công tác bên ngoài cơ quan: Phụ trách phòng phê duyệt (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(iv))".to_string()
                } else {
                    format!("Loại “{tname}”: Phụ trách phòng phê duyệt")
                };
            }
            "leader" => {
                level = "leader";
                basis = format!("Loại “{tname}”: Lãnh đạo Ban phụ trách phòng phê duyệt");
            }
            // Duyệt nhiều bước (dòng 544): người duyệt của đơn là người ở BƯỚC ĐẦU còn hiệu lực.
            // Chưa cấu hình bước nào, hoặc không bước nào có người duyệt thật, thì rơi xuống
            // nhánh mặc định bên dưới (Giám đốc) để đơn vẫn nộp được.
            "steps" => {
                let tid = i_of(t, "id").unwrap_or(0);
                let tong = self.steps_of(tid, days).await?.len();
                if let Some((seq, lv, a, ghi)) = self.next_step(uid, tid, days, None).await? {
                    let ten = LEVEL_NAMES.iter().find(|(k, _)| *k == lv).map(|(_, v)| *v).unwrap_or("Người duyệt");
                    let b = format!(
                        "Loại “{tname}” duyệt {tong} bước; bước {seq}/{tong}: {ten} ({}){}",
                        self.name_of(Some(a)).await,
                        if ghi.is_empty() { String::new() } else { format!(" — {ghi}") }
                    );
                    return Ok(Approver { id: a, level: lv, basis: b, self_approve: false, step_seq: Some(seq) });
                }
                level = "director";
                basis = format!("Loại “{tname}”: chưa cấu hình được bước duyệt nào nên Giám đốc phê duyệt");
            }
            "user" if i_of(t, "approver_user_id").map_or(false, |a| a != 0 && a != uid) && self.is_active(i_of(t, "approver_user_id").unwrap_or(0)).await => {
                let a = i_of(t, "approver_user_id").unwrap_or(0);
                return Ok(Approver { id: a, level: "user", basis: format!("Loại “{tname}”: người duyệt chỉ định {}", self.name_of(Some(a)).await), self_approve: false, step_seq: None });
            }
            _ => {
                level = "director";
                basis = if i_of(t, "paid") == Some(0) && s_of(t, "code") == "KL" {
                    "Nghỉ không hưởng lương: Giám đốc phê duyệt (Nội quy cơ quan – QĐ 14/QĐ-BQLDA-HCTH, Điều 5 khoản 4)".to_string()
                } else {
                    format!("Loại “{tname}”: Giám đốc phê duyệt")
                };
            }
        }
        let order = ["head", "leader", "director"];
        let start = order.iter().position(|x| *x == level).unwrap_or(2);
        for (i, lv) in order.iter().enumerate().skip(start) {
            let a = match *lv {
                "head" => self.dept_head_of(uid).await,
                "leader" => self.dept_leader_of(uid).await,
                _ => director,
            };
            if let Some(a) = a.filter(|a| *a != uid) {
                if self.is_active(a).await {
                    let escalated = i > start;
                    let b = if escalated { format!("{basis}; {} là chính người nộp đơn hoặc chưa được phân công nên chuyển lên {}", level_name(order[start]), level_name(lv)) } else { basis };
                    return Ok(Approver { id: a, level: lv, basis: b, self_approve: false, step_seq: None });
                }
            }
        }
        if director == Some(uid) {
            let cap_tren = cau_hinh::chu_quan_ngan_rieng(&self.db).await.unwrap_or_else(|| format!("UBND phường {}", cau_hinh::DIA_DANH_MAC_DINH));
            return Ok(Approver { id: uid, level: "self", basis: format!("Đơn của Giám đốc: tự đăng ký, ghi nhận để báo cáo {cap_tren}"), self_approve: true, step_seq: None });
        }
        Err(bad("Chưa xác định được người duyệt (thiếu cấu hình phụ trách phòng / lãnh đạo phụ trách / Giám đốc). Liên hệ quản trị hệ thống."))
    }

    /// Khung giờ làm việc (phút): (ws, we, bs, be).
    pub fn work_window(&self) -> (i64, i64, Option<i64>, Option<i64>) {
        let ws = hm_to_min(&self.cfg.s("work_start")).unwrap_or(450);
        let we = hm_to_min(&self.cfg.s("work_end")).unwrap_or(1020);
        let (mut bs, mut be) = (hm_to_min(&self.cfg.s("break_start")), hm_to_min(&self.cfg.s("break_end")));
        if bs.is_none() || be.is_none() || be.unwrap() <= bs.unwrap() || bs.unwrap() < ws || be.unwrap() > we {
            bs = None;
            be = None;
        }
        (ws, we, bs, be)
    }
    /// Khoảng giờ (phút) của một ngày nghỉ.
    pub fn span_of(&self, part: &str, from_time: Option<&str>, to_time: Option<&str>) -> (i64, i64) {
        let (ws, we, bs, be) = self.work_window();
        if let (Some(f), Some(t)) = (from_time.and_then(hm_to_min), to_time.and_then(hm_to_min)) {
            return (f, t);
        }
        let mid = (ws + we + 1) / 2;
        match part {
            "am" => (ws, bs.unwrap_or(mid)),
            "pm" => (be.unwrap_or(mid), we),
            _ => (ws, we),
        }
    }
    pub fn hourly_span(&self, from_time: &str, to_time: &str) -> R<Span> {
        if !is_hm(from_time) || !is_hm(to_time) {
            return Err(bad("Giờ bắt đầu / kết thúc nghỉ phải dạng HH:MM"));
        }
        let (f, t) = (hm_to_min(from_time).unwrap(), hm_to_min(to_time).unwrap());
        if t <= f {
            return Err(bad("Giờ kết thúc nghỉ phải sau giờ bắt đầu (nghỉ theo giờ trong cùng một ngày)"));
        }
        let (ws, we, bs, be) = self.work_window();
        if f < ws || t > we {
            return Err(bad(format!("Nghỉ theo giờ phải nằm trong giờ làm việc {} đến {}", min_to_hm(ws), min_to_hm(we))));
        }
        let mid = (ws + we + 1) / 2;
        let am = match bs { Some(b) => overlap(f, t, ws, b), None => overlap(f, t, ws, mid) };
        let pm = match (be, bs) { (Some(e), Some(_)) => overlap(f, t, e, we), _ => overlap(f, t, mid, we) };
        let raw = am + pm;
        if raw <= 0 {
            return Err(bad("Khoảng giờ đã chọn trùng hoàn toàn giờ nghỉ trưa, không có giờ làm việc nào"));
        }
        let step = self.cfg.f("hour_rounding") as i64;
        let minutes = if step > 0 { ((raw as f64 / step as f64).ceil() as i64) * step } else { raw };
        let h = self.hpd();
        let hours = rd(minutes as f64 / 60.0).min(h);
        Ok(Span { hours, minutes, raw_minutes: raw, portion: rd((hours / h).min(1.0)), part: if am >= pm { "am" } else { "pm" } })
    }

    /// Lập kế hoạch đơn (kiểm tra toàn bộ). `input`: JSON body đã qua kiểm đầu vào.
    pub async fn plan(&self, uid: i64, input: &Value, o: &PlanOpts) -> R<Plan> {
        let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
        let type_row = match self.get_type(i_of(input, "type_id").unwrap_or(0)).await? {
            Some(t) if i_of(&t, "active") == Some(1) => t,
            _ => return Err(bad("Loại nghỉ / vắng mặt không hợp lệ hoặc đã ngừng sử dụng")),
        };
        let tname = s_of(&type_row, "name");
        let hourly = s_of(input, "unit") == "hour";
        if hourly && i_of(&type_row, "allow_hourly") != Some(1) {
            return Err(bad(format!("Loại “{tname}” không cho phép nghỉ theo giờ")));
        }
        let from = s_of(input, "from_date");
        let to = if hourly { from.clone() } else { opt_s(input, "to_date").unwrap_or_else(|| from.clone()) };
        if !valid_date(&from) || !valid_date(&to) {
            return Err(bad("Ngày bắt đầu / kết thúc không hợp lệ"));
        }
        let is_part = |p: &str| PARTS.iter().any(|(c, _)| *c == p);
        let mut from_part = { let p = s_of(input, "from_part"); if is_part(&p) { p } else { "full".to_string() } };
        let mut to_part = { let p = s_of(input, "to_part"); if is_part(&p) { p } else if from == to { from_part.clone() } else { "full".to_string() } };
        if to < from {
            return Err(bad("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu"));
        }
        if days_between(&from, &to) > 366 {
            return Err(bad("Mỗi đơn tối đa 01 năm"));
        }
        let mut days: Vec<DayPlan> = vec![];
        let mut span = None;
        if hourly {
            if !self.cal.is_working(&from) {
                return Err(bad("Ngày nghỉ theo giờ phải là ngày làm việc"));
            }
            let (ft, tt) = (s_of(input, "from_time"), s_of(input, "to_time"));
            let sp = self.hourly_span(&ft, &tt)?;
            from_part = sp.part.to_string();
            to_part = sp.part.to_string();
            days.push(DayPlan { date: from.clone(), part: sp.part.to_string(), portion: sp.portion, from_time: Some(ft), to_time: Some(tt), hours: Some(sp.hours) });
            span = Some(sp);
        } else {
            let start_half = if from_part == "pm" { "pm" } else { "am" };
            let end_half = if to_part == "am" { "am" } else { "pm" };
            if from == to && start_half == "pm" && end_half == "am" {
                return Err(bad("Buổi kết thúc phải sau buổi bắt đầu"));
            }
            let mut d = from.clone();
            while d <= to {
                if self.cal.is_working(&d) {
                    let s = if d == from { start_half } else { "am" };
                    let e = if d == to { end_half } else { "pm" };
                    let part = if s == e { s } else { "full" };
                    days.push(DayPlan { date: d.clone(), part: part.to_string(), portion: if part == "full" { 1.0 } else { 0.5 }, from_time: None, to_time: None, hours: None });
                }
                d = next_day(&d);
            }
        }
        let total = rd(days.iter().map(|x| x.portion).sum());
        if total == 0.0 {
            return Err(bad("Khoảng thời gian đã chọn không có ngày làm việc nào (thứ Bảy, Chủ nhật hoặc ngày lễ)"));
        }
        if let Some(md) = f_opt(&type_row, "max_days").filter(|m| *m > 0.0) {
            if total > md + 1e-9 {
                return Err(bad(format!("Loại “{tname}” tối đa {} ngày mỗi đơn (đơn này {} ngày)", fmt_n(md), fmt_n(total))));
            }
        }
        if s_of(&type_row, "kind") == "business" && opt_s(input, "location").is_none() {
            return Err(bad("Vui lòng nhập địa điểm / nơi đi họp, công tác"));
        }
        if i_of(input, "handover_user_id") == Some(uid) {
            return Err(bad("Người nhận bàn giao phải là người khác"));
        }

        let td = self.today.clone();
        let urgent = truthy(input, "is_urgent");
        let last = days.last().unwrap();
        let return_date = if hourly { from.clone() } else if last.part == "am" { last.date.clone() } else { self.cal.add_working_days(&last.date, 1) };
        let mut warnings: Vec<String> = vec![];
        let mut deadline: Option<String> = None;
        let mut is_late = false;
        let late_days = self.cfg.f("urgent_late_days") as i64;
        if o.relax {
            if urgent {
                deadline = Some(self.cal.add_working_days(&return_date, late_days));
            }
            if from < td {
                warnings.push(format!("Đơn tạo hộ cho thời gian đã qua (từ {}); {phong} chịu trách nhiệm về căn cứ ghi nhận.", fmt_d(&from)));
            }
        } else if urgent {
            if i_of(&type_row, "allow_urgent") != Some(1) {
                return Err(bad(format!("Loại “{tname}” không áp dụng hình thức nghỉ đột xuất / nộp sau")));
            }
            let dl = self.cal.add_working_days(&return_date, late_days);
            if td > dl {
                return Err(bad(format!(
                    "Đã quá hạn hoàn thiện đơn nghỉ đột xuất: chậm nhất {late_days} ngày làm việc kể từ ngày trở lại làm việc ({}), hạn chót {}. Theo Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii)), trường hợp này bị xác định là NGHỈ VIỆC KHÔNG PHÉP. Đề nghị liên hệ Phòng Hành chính - Tổng hợp.",
                    fmt_d(&return_date), fmt_d(&dl)
                )));
            }
            warnings.push(format!("Nghỉ đột xuất: phải thông báo ngay cho Phụ trách phòng và {phong}; hoàn thiện đơn và giấy tờ chứng minh chậm nhất ngày {}.", fmt_d(&dl)));
            deadline = Some(dl);
        } else {
            if from < td {
                return Err(bad("Ngày bắt đầu đã qua. Nếu nghỉ đột xuất do sự kiện bất khả kháng (ốm đau, tai nạn, thiên tai…), hãy chọn “Nghỉ đột xuất” để nộp bổ sung đơn."));
            }
            let adv = i_of(&type_row, "advance_days").unwrap_or(0);
            if adv > 0 {
                let earliest = self.cal.add_working_days(&td, adv);
                if from < earliest {
                    let msg = format!("Loại “{tname}” phải nộp đơn trước ít nhất {adv} ngày làm việc; nộp hôm nay thì chỉ đăng ký đúng hạn từ ngày {}.", fmt_d(&earliest));
                    if s_of(&type_row, "late_policy") == "warn" {
                        is_late = true;
                        warnings.push(format!("{msg} Đơn được ghi nhận là NỘP MUỘN; người duyệt xem xét."));
                    } else {
                        return Err(bad(format!("{msg} Nếu nghỉ đột xuất do sự kiện bất khả kháng, hãy chọn “Nghỉ đột xuất”.")));
                    }
                }
            }
        }

        // Số đơn tối đa mỗi tháng theo loại
        if let Some(mx) = i_of(&type_row, "max_per_month").filter(|m| *m > 0) {
            let month = &from[..7];
            let n = scalar_i(&self.db, "SELECT COUNT(*) FROM to_requests WHERE user_id = ? AND type_id = ? AND deleted_at IS NULL AND status IN ('pending','approved') AND substr(from_date, 1, 7) = ? AND id <> ?", &tb![uid, i_of(&type_row, "id").unwrap_or(0), month, o.exclude_id]).await?;
            if n >= mx {
                let msg = format!("Loại “{tname}” tối đa {mx} đơn mỗi tháng; tháng {}/{} đã có {n} đơn (chờ duyệt hoặc đã duyệt).", &month[5..7], &month[..4]);
                if o.relax { warnings.push(msg) } else { return Err(bad(msg)) }
            }
        }

        // Trùng đơn khác (theo buổi; nghỉ theo giờ so theo khung giờ)
        let others = rows(&self.db, "SELECT d.date, d.part, d.from_time, d.to_time, r.id, r.status, r.type_name FROM to_request_days d JOIN to_requests r ON r.id = d.request_id WHERE r.user_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved') AND d.date BETWEEN ? AND ? AND r.id <> ?", &tb![uid, &from, &to, o.exclude_id]).await?;
        for x in &days {
            for ot in &others {
                if s_of(ot, "date") != x.date {
                    continue;
                }
                let (a1, a2) = self.span_of(&x.part, x.from_time.as_deref(), x.to_time.as_deref());
                let (ft, tt) = (opt_s(ot, "from_time"), opt_s(ot, "to_time"));
                let (b1, b2) = self.span_of(&s_of(ot, "part"), ft.as_deref(), tt.as_deref());
                if overlap(a1, a2, b1, b2) > 0 {
                    let what = match (&ft, &tt) { (Some(f), Some(t)) => format!("từ {f} đến {t}"), _ => lbl(&PARTS, &s_of(ot, "part")).to_lowercase() };
                    return Err(conflict(format!("Trùng thời gian với đơn #{}, {} ({}) ngày {} {}", i_of(ot, "id").unwrap_or(0), s_of(ot, "type_name"), lbl(&STATUS, &s_of(ot, "status")), fmt_d(&x.date), what)));
                }
            }
        }

        // Quỹ phép
        let mut allocation: Vec<Value> = vec![];
        let fund_mode = {
            let fm = s_of(&type_row, "fund_mode");
            if FUND_MODES.iter().any(|(c, _)| *c == fm) { fm } else if i_of(&type_row, "deduct_annual") == Some(1) { "pool".to_string() } else { "none".to_string() }
        };
        if fund_mode != "none" {
            let a = self.allocate(uid, &days, o.exclude_id, &fund_mode, false, false).await;
            if !a.ok {
                return Err(bad(a.message.unwrap_or_else(|| "Không đủ quỹ phép".into())));
            }
            allocation = a.allocations;
        }

        // Giấy tờ đính kèm
        let file_count = input.get("file_ids").and_then(Value::as_array).map_or(0, |a| a.len());
        if i_of(&type_row, "require_attachment") == Some(1) && file_count == 0 && !o.has_files {
            if urgent || o.relax {
                warnings.push(format!("Loại “{tname}” cần giấy tờ chứng minh; bổ sung tệp đính kèm{}.", deadline.as_ref().map(|d| format!(" trước ngày {}", fmt_d(d))).unwrap_or_default()));
            } else {
                return Err(bad(format!("Loại “{tname}” cần đính kèm giấy tờ liên quan (VD: giấy đăng ký kết hôn, giấy báo tử, giấy chứng nhận nghỉ việc hưởng BHXH…)")));
            }
        }

        let approver = self.resolve_approver(uid, &type_row, total).await?;
        let mut per_year: Vec<(String, f64)> = vec![];
        for x in &days {
            let y = x.date[..4].to_string();
            match per_year.iter_mut().find(|p| p.0 == y) {
                Some(p) => p.1 = rd(p.1 + x.portion),
                None => per_year.push((y, x.portion)),
            }
        }
        Ok(Plan {
            type_row, from, to, from_part, to_part, days, total, return_date, deadline, urgent, approver, warnings, per_year, is_late, fund_mode,
            unit: if hourly { "hour" } else { "day" },
            from_time: if hourly { opt_s(input, "from_time") } else { None },
            to_time: if hourly { opt_s(input, "to_time") } else { None },
            hours: span.as_ref().map(|s| s.hours),
            span,
            allocation,
        })
    }
}

pub fn level_name(l: &str) -> &'static str {
    match l {
        "head" => "Phụ trách phòng",
        "leader" => "Lãnh đạo Ban phụ trách",
        "director" => "Giám đốc",
        "user" => "Người duyệt chỉ định",
        _ => "Giám đốc tự đăng ký",
    }
}

/// Mô tả ngắn một đơn (khớp `describe` của Node).
pub fn describe(r: &Value) -> String {
    let part = |p: &str| lbl(&PARTS, p).to_lowercase();
    if s_of(r, "unit") == "hour" {
        return format!("{}: {} từ {} đến {}, {} ({} ngày)", s_of(r, "type_name"), fmt_d(&s_of(r, "from_date")), s_of(r, "from_time"), s_of(r, "to_time"), fmt_h(f_of(r, "hours")), fmt_n(f_of(r, "days")));
    }
    let (fp, tp) = (s_of(r, "from_part"), s_of(r, "to_part"));
    let mut s = format!("{}: {}{}", s_of(r, "type_name"), fmt_d(&s_of(r, "from_date")), if fp != "full" { format!(" ({})", part(&fp)) } else { String::new() });
    if s_of(r, "to_date") != s_of(r, "from_date") || tp != fp {
        s += &format!(" – {}{}", fmt_d(&s_of(r, "to_date")), if tp != "full" { format!(" ({})", part(&tp)) } else { String::new() });
    }
    s + &format!(", {} ngày", fmt_n(f_of(r, "days")))
}

pub fn day_json(d: &DayPlan) -> Value {
    json!({"date": d.date, "part": d.part, "portion": d.portion, "from_time": d.from_time, "to_time": d.to_time, "hours": d.hours})
}
