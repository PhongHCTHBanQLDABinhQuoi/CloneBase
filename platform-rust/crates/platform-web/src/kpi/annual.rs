//! So sánh giữa các kỳ, đánh giá xếp loại NĂM, ma trận 9 ô và cấu hình mở rộng. Sao y `ext.js` của Node.

use super::util::*;
use super::*;
use crate::AppState;
use platform_core::cau_hinh::gop;
use axum::extract::State;

const POTENTIAL: [(&str, &str); 3] = [("1", "Thấp"), ("2", "Trung bình"), ("3", "Cao")];
/// Khóa "tiềm năng-hiệu suất" → (tên ô, gợi ý).
const BOX: [(&str, &str, &str); 9] = [
    ("3-1", "Tiềm năng cần khai thác", "Tìm nguyên nhân hiệu suất thấp, điều chỉnh công việc"),
    ("3-2", "Tiềm năng phát triển", "Kèm cặp, tạo cơ hội thể hiện"),
    ("3-3", "Nhân tố nổi bật", "Bồi dưỡng, quy hoạch, giao nhiệm vụ thử thách"),
    ("2-1", "Cần cải thiện", "Kế hoạch cải thiện, theo dõi hằng tháng"),
    ("2-2", "Nòng cốt", "Duy trì, đào tạo nâng cao"),
    ("2-3", "Hiệu suất cao", "Ghi nhận, giao thêm trách nhiệm"),
    ("1-1", "Cần xem xét", "Xem xét bố trí lại, kế hoạch cải thiện cụ thể"),
    ("1-2", "Ổn định", "Duy trì, hướng dẫn thêm"),
    ("1-3", "Chuyên môn vững", "Phát huy chuyên môn, chuyển giao kinh nghiệm"),
];
fn annual_status(s: &str) -> &'static str {
    match s {
        "draft" => "Chờ cá nhân tự đánh giá",
        "self_submitted" => "Chờ lãnh đạo trực tiếp nhận xét",
        "reviewed" => "Chờ Giám đốc phê duyệt",
        "approved" => "Đã phê duyệt",
        _ => "",
    }
}
fn statuses_json() -> Value {
    json!({"draft": annual_status("draft"), "self_submitted": annual_status("self_submitted"), "reviewed": annual_status("reviewed"), "approved": annual_status("approved")})
}

/// Cấu hình mặc định (khớp DEFAULT_CONFIG của Node).
pub(super) fn default_config() -> Value {
    json!({
        "annual": {"thresholds": {"HTXS": 90, "HTT": 75, "HT": 50}, "basis": "quarters", "noHtxsIfQuarterKht": true, "disciplineKht": true, "htxsCapPercent": 20, "capBase": "HTT_UP"},
        "matrix": {"perfHigh": 90, "perfMid": 75},
        "product": {"weights": {"progress": 30, "result": 70}, "progressByLate": [{"max": 0, "pct": 100}, {"max": 3, "pct": 80}, {"max": 5, "pct": 60}, {"max": null, "pct": 0}],
            "resultLevels": [100, 80, 60, 0], "kpiMax": 70, "generalMax": 30, "bonusPerItemPct": 5, "bonusCapPct": 10, "bonusCapPoints": 7,
            "thresholds": {"HTXS": 90, "HTT": 70, "HT": 50}, "exceedMinPct": 30, "lateMaxPctForHT": 20, "defaultStdPoints": 10, "defaultDifficulty": 100}
    })
}
fn config_notes(phong: &str) -> Value {
    json!({
        "annual.thresholds": format!("Khung điểm xếp loại năm áp dụng như khung điểm quý tại QĐ 09/QĐ-BQLDA-HCTH (Điều 8). Cần {phong} xác nhận khi có hướng dẫn mới."),
        "annual.basis": "Điểm năm = bình quân điểm các quý (Hướng dẫn Điều 8: kết quả quý là căn cứ đánh giá năm); chưa có quý thì dùng bình quân các tháng đã phê duyệt.",
        "annual.noHtxsIfQuarterKht": "HD 06-HD/BTCTU mục 7.5: có 01 quý xếp loại Không hoàn thành nhiệm vụ thì không xếp loại Hoàn thành xuất sắc nhiệm vụ cả năm.",
        "annual.disciplineKht": "Nghị định 90/2020/NĐ-CP (sửa đổi, bổ sung bởi Nghị định 48/2023/NĐ-CP): viên chức bị kỷ luật trong năm đánh giá xếp loại Không hoàn thành nhiệm vụ (trừ trường hợp pháp luật có quy định khác).",
        "annual.htxsCapPercent": "Nghị định 90/2020/NĐ-CP (sửa đổi bởi Nghị định 48/2023/NĐ-CP): số được xếp loại Hoàn thành xuất sắc nhiệm vụ không vượt quá tỷ lệ 20% số được xếp loại Hoàn thành tốt nhiệm vụ trở lên (làm tròn từ 0,5 lên 1). Hệ thống chỉ cảnh báo, không tự hạ bậc.",
        "matrix": "Trục hiệu suất của ma trận 9 ô chia 3 mức theo điểm KPI kỳ chọn; trục tiềm năng do lãnh đạo đánh giá 3 mức theo năm (công cụ quản trị nhân sự nội bộ, không thay thế kết quả xếp loại).",
        "product": "HD 06-HD/BTCTU ngày 12/8/2026 (Phụ lục 4): Điểm thực hiện = Điểm chuẩn × (30% Tiến độ + 70% Kết quả); KPI = B/A × 70; điểm thưởng 5%/việc, tối đa 10% (07 điểm)."
    })
}
pub(super) fn rank_by(score: Option<f64>, th: &Value) -> Option<&'static str> {
    let s = score?;
    let at = |k: &str| th[k].as_f64().unwrap_or(f64::MAX);
    Some(if s >= at("HTXS") { "HTXS" } else if s >= at("HTT") { "HTT" } else if s >= at("HT") { "HT" } else { "KHT" })
}
fn avg(v: &[f64]) -> Option<f64> {
    if v.is_empty() { None } else { Some(round2(v.iter().sum::<f64>() / v.len() as f64)) }
}
fn trend(values: &[Option<f64>]) -> Value {
    let v: Vec<(f64, f64)> = values.iter().enumerate().filter_map(|(i, x)| x.map(|x| (i as f64, x))).collect();
    if v.len() < 2 {
        let one = v.first().map(|x| x.1);
        return json!({"direction": "none", "label": "Chưa đủ dữ liệu để xác định xu hướng", "slope": null, "delta": null, "first": one, "last": one});
    }
    let n = v.len() as f64;
    let (mx, my) = (v.iter().map(|x| x.0).sum::<f64>() / n, v.iter().map(|x| x.1).sum::<f64>() / n);
    let num: f64 = v.iter().map(|x| (x.0 - mx) * (x.1 - my)).sum();
    let den: f64 = v.iter().map(|x| (x.0 - mx).powi(2)).sum();
    let slope = round2(num / if den == 0.0 { 1.0 } else { den });
    let (first, last) = (v[0].1, v[v.len() - 1].1);
    let (direction, name) = if slope.abs() < 0.5 { ("flat", "Ổn định") } else if slope > 0.0 { ("up", "Tăng") } else { ("down", "Giảm") };
    let label = format!("{name} (bình quân {}{} điểm mỗi kỳ; từ {} đến {})", if slope > 0.0 { "+" } else { "" }, fmt_num(slope), fmt_num(first), fmt_num(last));
    json!({"direction": direction, "label": label, "slope": slope, "delta": round2(last - first), "first": first, "last": last})
}
fn scoped_all(u: &User) -> bool {
    KpiService::can_see_all(u)
}
/// Số người có điểm tối thiểu trong kỳ để người NGOÀI nhóm (không xem toàn bộ, không quản lý phòng/Ban đó) được thấy bình quân nhóm.
/// Nhóm nhỏ hơn ⇒ biết điểm mình + bình quân là suy ngược được điểm/xếp loại đồng nghiệp. Khớp `MIN_GROUP` ở `server/modules/kpi/ext.js`.
const MIN_GROUP: usize = 5;
/// Che một điểm của chuỗi bình quân nhóm với người ngoài nhóm: luôn bỏ số người và phân bố xếp loại (giữ khoá, giá trị null);
/// nhóm có dưới `MIN_GROUP` người có điểm ⇒ không trả bình quân (`value: null`, `suppressed: true`).
fn mask_group_point(mut p: Value, n: usize) -> Value {
    p["n"] = Value::Null;
    p["ranks"] = Value::Null;
    if n < MIN_GROUP {
        p["value"] = Value::Null;
        p["suppressed"] = json!(true);
    }
    p
}

#[derive(Default)]
struct YearAcc {
    quarters: Vec<Value>,
    months: Vec<Value>,
    discipline: bool,
    department_id: Option<i64>,
}
#[derive(Clone)]
pub(super) struct YearOut {
    quarters: Vec<Value>,
    months: Vec<Value>,
    score: Option<f64>,
    basis: Option<&'static str>,
    base_rank: Option<&'static str>,
    rank: Option<&'static str>,
    reasons: Vec<String>,
    notes: Vec<String>,
}

impl KpiService {
    pub(super) async fn config(&self) -> Value {
        let over = self.one("SELECT value FROM settings WHERE key = 'kpi.ext_config'", &[]).await.ok().flatten().and_then(|r| serde_json::from_str::<Value>(vs(&r, "value")).ok()).unwrap_or(Value::Null);
        gop(&default_config(), &over)
    }
    async fn save_config(&self, u: &User, b: &Value) -> R<Value> {
        let mut next = self.config().await;
        let num = |v: &Value, lo: f64, hi: f64, label: &str| -> R<Value> {
            let n = v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).filter(|n| *n >= lo && *n <= hi).ok_or_else(|| bad(format!("{label} phải từ {} đến {}", fmt_num(lo), fmt_num(hi))))?;
            Ok(if n.fract() == 0.0 { json!(n as i64) } else { json!(n) })
        };
        let thresholds = |v: &Value| -> R<Value> {
            let t = [num(&v["HTXS"], 0.0, 100.0, "Ngưỡng HTXSNV")?, num(&v["HTT"], 0.0, 100.0, "Ngưỡng HTTNV")?, num(&v["HT"], 0.0, 100.0, "Ngưỡng HTNV")?];
            if !(t[0].as_f64() > t[1].as_f64() && t[1].as_f64() > t[2].as_f64()) {
                return Err(bad("Ngưỡng phải giảm dần: HTXSNV > HTTNV > HTNV"));
            }
            Ok(json!({"HTXS": t[0], "HTT": t[1], "HT": t[2]}))
        };
        let a = &b["annual"];
        if a.is_object() {
            if a["thresholds"].is_object() {
                next["annual"]["thresholds"] = thresholds(&a["thresholds"])?;
            }
            for (k, allowed, msg) in [("basis", ["quarters", "months"], "Cách tính điểm năm không hợp lệ"), ("capBase", ["HTT_UP", "HTT"], "Cơ sở tính tỷ lệ không hợp lệ")] {
                if let Some(v) = a.get(k) {
                    if !allowed.iter().any(|x| v.as_str() == Some(x)) {
                        return Err(bad(msg));
                    }
                    next["annual"][k] = v.clone();
                }
            }
            for k in ["noHtxsIfQuarterKht", "disciplineKht"] {
                if let Some(v) = jbool(a, k) {
                    next["annual"][k] = json!(v);
                }
            }
            if let Some(v) = a.get("htxsCapPercent") {
                next["annual"]["htxsCapPercent"] = num(v, 0.0, 100.0, "Tỷ lệ tối đa HTXSNV")?;
            }
        }
        if b["matrix"].is_object() {
            let hi = num(&b["matrix"]["perfHigh"], 0.0, 100.0, "Ngưỡng hiệu suất cao")?;
            let mid = num(&b["matrix"]["perfMid"], 0.0, 100.0, "Ngưỡng hiệu suất trung bình")?;
            if hi.as_f64() <= mid.as_f64() {
                return Err(bad("Ngưỡng hiệu suất cao phải lớn hơn ngưỡng trung bình"));
            }
            next["matrix"] = json!({"perfHigh": hi, "perfMid": mid});
        }
        let p = &b["product"];
        if p.is_object() {
            if p["weights"].is_object() {
                let pr = num(&p["weights"]["progress"], 0.0, 100.0, "Tỷ trọng tiến độ")?;
                let re = num(&p["weights"]["result"], 0.0, 100.0, "Tỷ trọng kết quả")?;
                if pr.as_f64().unwrap_or(0.0) + re.as_f64().unwrap_or(0.0) != 100.0 {
                    return Err(bad("Tỷ trọng tiến độ và kết quả phải có tổng 100%"));
                }
                next["product"]["weights"] = json!({"progress": pr, "result": re});
            }
            if let Some(list) = p["progressByLate"].as_array() {
                let mut out = vec![];
                for (i, it) in list.iter().enumerate() {
                    let max = if it["max"].is_null() || it["max"] == "" { Value::Null } else { num(&it["max"], 0.0, 365.0, &format!("Số ngày chậm (mức {})", i + 1))? };
                    out.push(json!({"max": max, "pct": num(&it["pct"], 0.0, 100.0, &format!("Tỷ lệ tiến độ (mức {})", i + 1))?}));
                }
                if out.last().map(|x| !x["max"].is_null()).unwrap_or(true) {
                    return Err(bad("Mức cuối của bảng tiến độ phải để trống số ngày (chậm trên các mức trước)"));
                }
                next["product"]["progressByLate"] = json!(out);
            }
            for (k, lo, hi, label) in [("kpiMax", 1.0, 100.0, "Điểm KPI tối đa"), ("generalMax", 0.0, 100.0, "Điểm tiêu chuẩn chung tối đa"), ("bonusPerItemPct", 0.0, 100.0, "Điểm thưởng mỗi việc (%)"),
                ("bonusCapPct", 0.0, 100.0, "Trần điểm thưởng (%)"), ("bonusCapPoints", 0.0, 100.0, "Trần điểm thưởng (điểm)"), ("exceedMinPct", 0.0, 100.0, "Tỷ lệ vượt mức tối thiểu"),
                ("lateMaxPctForHT", 0.0, 100.0, "Tỷ lệ chậm tiến độ tối đa (HTNV)"), ("defaultStdPoints", 0.0, 1000.0, "Điểm chuẩn mặc định"), ("defaultDifficulty", 1.0, 1000.0, "Hệ số độ khó mặc định (%)")] {
                if let Some(v) = p.get(k) {
                    next["product"][k] = num(v, lo, hi, label)?;
                }
            }
            if p["thresholds"].is_object() {
                next["product"]["thresholds"] = thresholds(&p["thresholds"])?;
            }
        }
        self.exec("INSERT INTO settings (key, value, updated_by, updated_at) VALUES ('kpi.ext_config', ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            &a![next.to_string(), u.id, now_str()]).await?;
        self.audit(u.id, "kpi.ext_config", "kpi", 0, "Cập nhật cấu hình đánh giá năm, ma trận 9 ô, quy đổi sản phẩm công việc").await;
        Ok(json!({"ok": true, "config": next}))
    }

    // ═══ So sánh giữa các kỳ ═══
    async fn approved_month_rows(&self, y1: i64, y2: i64) -> R<Vec<Value>> {
        self.all("SELECT e.user_id, e.department_id, e.official_score AS score, e.final_rank AS rank, p.id AS period_id, p.year, p.month FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id \
                  WHERE p.kind = 'month' AND p.deleted_at IS NULL AND e.deleted_at IS NULL AND e.status = 'approved' AND p.year BETWEEN ? AND ? ORDER BY p.year, p.month", &a![y1, y2]).await
    }
    /// Kết quả quý của mọi người: (user_id, department_id, score, rank, discipline).
    async fn quarter_results(&self, year: i64, quarter: i64) -> R<Vec<Value>> {
        Ok(self.quarter_all(year, quarter).await?.2.into_iter().map(|r| json!({"user_id": r["user_id"], "department_id": r["department_id"], "score": r["average"], "rank": r["rank"], "discipline": r["discipline"]})).collect())
    }
    async fn compare(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let scope = q.get("scope").map(String::as_str).filter(|s| ["user", "dept", "org"].contains(s)).unwrap_or("user");
        let kind = if q.get("kind").map(String::as_str) == Some("quarter") { "quarter" } else { "month" };
        let mut y2 = q_int(q, "to_year").unwrap_or_else(|| today_str()[..4].parse().unwrap_or(2026));
        let mut y1 = q_int(q, "from_year").unwrap_or(y2);
        if y1 > y2 {
            std::mem::swap(&mut y1, &mut y2);
        }
        if y1 < 2020 || y2 > 2100 || y2 - y1 > 5 {
            return Err(bad("Khoảng năm không hợp lệ (tối đa 06 năm)"));
        }
        let all = scoped_all(u);
        let (subject, label) = match scope {
            "user" => {
                let id = q_int(q, "user_id").unwrap_or(u.id);
                if id != u.id && !all && !self.manages(u, id).await {
                    return Err(forbidden("Bạn chỉ xem được kết quả của mình hoặc nhân sự do mình quản lý"));
                }
                let n = self.name_of(Some(id)).await;
                (Some(id), if n.is_empty() { format!("#{id}") } else { n })
            }
            "dept" => {
                let id = q_int(q, "dept_id").or(u.department_id).ok_or_else(|| bad("Cần chọn phòng"))?;
                if !all && !u.managed_dept_ids.contains(&id) {
                    return Err(forbidden("Bạn chỉ xem được tổng hợp của phòng mình phụ trách"));
                }
                (Some(id), self.dept_name(id).await.unwrap_or_else(|| format!("Phòng #{id}")))
            }
            _ => {
                if !all {
                    return Err(forbidden(&format!("Chỉ lãnh đạo Ban, {} xem được tổng hợp toàn Ban", platform_core::cau_hinh::phong_hc(&self.db).await)));
                }
                (None, "Toàn Ban".to_string())
            }
        };
        // (khóa, nhãn, nhãn dài, dòng)
        let mut periods: Vec<(String, String, String, Vec<Value>)> = vec![];
        if kind == "month" {
            let rows = self.approved_month_rows(y1, y2).await?;
            for k in self.all("SELECT id, year, month FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year BETWEEN ? AND ? ORDER BY year, month", &a![y1, y2]).await? {
                let (y, m) = (vi(&k, "year"), vi(&k, "month"));
                periods.push((format!("{y}-{m:02}"), format!("T{m:02}/{y}"), format!("Tháng {m:02}/{y}"), rows.iter().filter(|r| vi(r, "period_id") == vi(&k, "id")).cloned().collect()));
            }
        } else {
            for k in self.all("SELECT DISTINCT year, quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year BETWEEN ? AND ? ORDER BY year, quarter", &a![y1, y2]).await? {
                let (y, qt) = (vi(&k, "year"), vi(&k, "quarter"));
                let r = ROMAN[qt.clamp(1, 4) as usize];
                periods.push((format!("{y}-Q{qt}"), format!("Q{r}/{y}"), format!("Quý {r}/{y}"), self.quarter_results(y, qt).await?.into_iter().filter(|x| !x["score"].is_null()).collect()));
            }
        }
        let user_dept = match (scope, subject) {
            ("user", Some(id)) => self.one("SELECT department_id FROM users WHERE id = ?", &a![id]).await?.and_then(|r| vopt(&r, "department_id")),
            _ => None,
        };
        let dept_of_series = if scope == "dept" { subject } else { user_dept };
        let pick = |r: &Value, which: &str| match which {
            "user" => Some(vi(r, "user_id")) == subject,
            "dept" => vopt(r, "department_id") == dept_of_series,
            _ => true,
        };
        // Chuỗi bình quân của nhóm mà người gọi không xem toàn bộ và không quản lý (phòng của đối tượng / toàn Ban) ⇒ che (xem `mask_group_point`).
        let dept_masked = !all && !dept_of_series.map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false);
        let mk = |which: &str, name: &str| -> Value {
            let masked = match which {
                "dept" => dept_masked,
                "org" => !all,
                _ => false,
            };
            let points: Vec<Value> = periods.iter().map(|p| {
                let rs: Vec<&Value> = p.3.iter().filter(|r| pick(r, which) && !r["score"].is_null()).collect();
                let n = |k: &str| rs.iter().filter(|r| vs(r, "rank") == k).count();
                let pt = json!({"key": p.0, "label": p.1, "value": avg(&rs.iter().filter_map(|r| r["score"].as_f64()).collect::<Vec<_>>()), "n": rs.len(),
                    "ranks": {"HTXS": n("HTXS"), "HTT": n("HTT"), "HT": n("HT"), "KHT": n("KHT")}, "rank": if which == "user" { rs.first().map(|r| r["rank"].clone()) } else { None }});
                if masked { mask_group_point(pt, rs.len()) } else { pt }
            }).collect();
            json!({"key": which, "label": name, "points": points})
        };
        let mut series = vec![];
        match scope {
            "user" => {
                series.push(mk("user", &label));
                if let Some(d) = user_dept {
                    series.push(mk("dept", &format!("Bình quân {}", self.dept_name(d).await.unwrap_or_else(|| "phòng".into()))));
                }
                series.push(mk("org", "Bình quân toàn Ban"));
            }
            "dept" => {
                series.push(mk("dept", &label));
                series.push(mk("org", "Bình quân toàn Ban"));
            }
            _ => series.push(mk("org", "Toàn Ban")),
        }
        let values: Vec<Option<f64>> = series[0]["points"].as_array().map(|a| a.iter().map(|p| p["value"].as_f64()).collect()).unwrap_or_default();
        let mut prev = None;
        for (i, v) in values.iter().enumerate() {
            series[0]["points"][i]["delta"] = json!(v.zip(prev).map(|(a, b): (f64, f64)| round2(a - b)));
            prev = v.or(prev);
        }
        let mut members = Value::Null;
        if scope != "user" {
            let mut order = vec![];
            let mut by: HashMap<i64, (Vec<Value>, Vec<Value>)> = HashMap::new();
            for (idx, p) in periods.iter().enumerate() {
                for r in p.3.iter().filter(|r| pick(r, scope)) {
                    let uid = vi(r, "user_id");
                    let x = by.entry(uid).or_insert_with(|| {
                        order.push(uid);
                        (vec![Value::Null; periods.len()], vec![Value::Null; periods.len()])
                    });
                    x.0[idx] = r["score"].clone();
                    x.1[idx] = r["rank"].clone();
                }
            }
            let mut list = vec![];
            for uid in order {
                let Some((vals, ranks)) = by.remove(&uid) else { continue };
                let nums: Vec<Option<f64>> = vals.iter().map(|v| v.as_f64()).collect();
                let t = trend(&nums);
                list.push(json!({"user_id": uid, "full_name": self.name_of(Some(uid)).await, "values": vals, "ranks": ranks, "average": avg(&nums.iter().flatten().copied().collect::<Vec<_>>()), "trend": t["direction"]}));
            }
            list.sort_by(|a, b| b["average"].as_f64().unwrap_or(-1.0).total_cmp(&a["average"].as_f64().unwrap_or(-1.0)));
            members = json!(list);
        }
        let list: Vec<Value> = periods.iter().map(|p| json!({"key": p.0, "label": p.1, "long": p.2})).collect();
        Ok(json!({"scope": scope, "kind": kind, "from_year": y1, "to_year": y2, "subject": {"id": subject, "label": label}, "periods": list, "series": series, "trend": trend(&values), "members": members}))
    }

    // ═══ Đánh giá năm ═══
    pub(super) async fn compute_year(&self, year: i64) -> R<HashMap<i64, YearOut>> {
        let cfg = self.config().await["annual"].clone();
        let mut map: HashMap<i64, YearAcc> = HashMap::new();
        for q in 1..=4 {
            let (qp, _, rows) = self.quarter_all(year, q).await?;
            let st = match &qp {
                Some(p) if !is_null(p, "approved_at") => "approved",
                Some(p) if !is_null(p, "closed_at") => "closed",
                _ => "live",
            };
            for r in rows {
                let e = map.entry(vi(&r, "user_id")).or_default();
                e.quarters.push(json!({"quarter": q, "score": r["average"], "rank": r["rank"], "status": st, "discipline": r["discipline"], "demoted": r["demoted"]}));
                e.department_id = e.department_id.or(vopt(&r, "department_id"));
            }
        }
        for r in self.approved_month_rows(year, year).await? {
            let e = map.entry(vi(&r, "user_id")).or_default();
            e.months.push(json!({"month": r["month"], "score": r["score"], "rank": r["rank"]}));
            e.department_id = e.department_id.or(vopt(&r, "department_id"));
        }
        for r in self.all("SELECT DISTINCT user_id FROM kpi_violations WHERE deleted_at IS NULL AND excused = 0 AND discipline = 1 AND date BETWEEN ? AND ?", &a![format!("{year}-01-01"), format!("{year}-12-31")]).await? {
            map.entry(vi(&r, "user_id")).or_default().discipline = true;
        }
        let mut out = HashMap::new();
        for (uid, e) in map {
            let qs: Vec<&Value> = e.quarters.iter().filter(|x| !x["score"].is_null()).collect();
            let ms: Vec<f64> = e.months.iter().filter_map(|x| x["score"].as_f64()).collect();
            let qv: Vec<f64> = qs.iter().filter_map(|x| x["score"].as_f64()).collect();
            let (score, basis) = if vs(&cfg, "basis") != "months" && !qv.is_empty() { (avg(&qv), Some("quarters")) }
                else if !ms.is_empty() { (avg(&ms), Some("months")) }
                else if !qv.is_empty() { (avg(&qv), Some("quarters")) }
                else { (None, None) };
            let base_rank = rank_by(score, &cfg["thresholds"]);
            let mut rank = base_rank;
            let (mut reasons, mut notes) = (vec![], vec![]);
            let kht = qs.iter().filter(|x| vs(x, "rank") == "KHT").count();
            if rank.is_some() {
                if cfg["disciplineKht"].as_bool().unwrap_or(true) && (e.discipline || qs.iter().any(|x| x["discipline"].as_bool().unwrap_or(false))) {
                    if rank != Some("KHT") {
                        reasons.push("Bị kỷ luật trong năm đánh giá: xếp loại Không hoàn thành nhiệm vụ (Nghị định 90/2020/NĐ-CP, sửa đổi bởi Nghị định 48/2023/NĐ-CP)".to_string());
                    }
                    rank = Some("KHT");
                } else if cfg["noHtxsIfQuarterKht"].as_bool().unwrap_or(true) && rank == Some("HTXS") && kht > 0 {
                    reasons.push("Có quý xếp loại Không hoàn thành nhiệm vụ: không xếp loại Hoàn thành xuất sắc nhiệm vụ cả năm (HD 06-HD/BTCTU mục 7.5)".to_string());
                    rank = Some("HTT");
                }
            }
            if !qs.is_empty() && qs.len() < 4 {
                notes.push(format!("Có {}/4 quý có kết quả; điểm năm tính trên số quý có kết quả", qs.len()));
            }
            if qs.is_empty() && !ms.is_empty() {
                notes.push(format!("Chưa có kết quả quý; tạm tính bình quân {} tháng đã phê duyệt", ms.len()));
            }
            if kht >= 2 {
                notes.push("Có từ 02 quý trở lên xếp loại Không hoàn thành nhiệm vụ (HD 06-HD/BTCTU mục 7.5)".to_string());
            }
            if qs.iter().any(|x| vs(x, "status") != "approved") {
                notes.push("Có quý chưa được Giám đốc phê duyệt kết quả".to_string());
            }
            if score.is_none() {
                notes.push("Chưa có kết quả đánh giá tháng, quý được phê duyệt trong năm".to_string());
            }
            out.insert(uid, YearOut { quarters: e.quarters.clone(), months: e.months.clone(), score, basis, base_rank, rank, reasons, notes });
        }
        Ok(out)
    }
    async fn get_annual(&self, id: i64) -> R<Option<Value>> {
        self.one("SELECT a.*, u.full_name, d.name AS department_name FROM kpi_annual a JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ? AND a.deleted_at IS NULL", &a![id]).await
    }
    async fn ahist(&self, id: i64, uid: i64, action: &str, text: &str) -> R<()> {
        self.exec("INSERT INTO kpi_annual_history (annual_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)", &a![id, uid, action, text.chars().take(2000).collect::<String>(), now_str()]).await?;
        Ok(())
    }
    async fn apply_computed(&self, id: i64, c: Option<&YearOut>) -> R<()> {
        let notes = c.map(|c| json!(c.notes)).unwrap_or_else(|| json!(["Chưa có kết quả đánh giá trong năm"]));
        self.exec("UPDATE kpi_annual SET quarters_json = ?, months_json = ?, score = ?, basis = ?, base_rank = ?, computed_rank = ?, reasons_json = ?, notes_json = ?, computed_at = ? WHERE id = ?",
            &a![json!(c.map(|c| c.quarters.clone()).unwrap_or_default()).to_string(), json!(c.map(|c| c.months.clone()).unwrap_or_default()).to_string(), c.and_then(|c| c.score),
                c.and_then(|c| c.basis).map(String::from), c.and_then(|c| c.base_rank).map(String::from), c.and_then(|c| c.rank).map(String::from),
                json!(c.map(|c| c.reasons.clone()).unwrap_or_default()).to_string(), notes.to_string(), now_str(), id]).await?;
        Ok(())
    }
    async fn leader_ids_of(&self, row: &Value) -> Vec<i64> {
        self.dept_reviewer_ids(row).await
    }
    async fn can_view_annual(&self, u: &User, row: &Value) -> bool {
        vi(row, "user_id") == u.id || scoped_all(u) || self.manages(u, vi(row, "user_id")).await || self.leader_ids_of(row).await.contains(&u.id)
    }
    async fn annual_actions(&self, u: &User, row: &Value) -> Value {
        let owner = vi(row, "user_id") == u.id;
        let dir = vi(row, "is_director") != 0;
        let status = vs(row, "status");
        let leader = !owner && !dir && (self.leader_ids_of(row).await.contains(&u.id) || self.manages(u, vi(row, "user_id")).await);
        let approver = !owner && if dir { u.can(PERM_MANAGE) } else { u.can(PERM_APPROVE) };
        json!({"self": owner && status == "draft", "review": leader && status == "self_submitted",
            "approve": approver && (status == "reviewed" || (dir && status == "self_submitted")), "revoke": approver && status == "approved",
            "return": (status == "self_submitted" && (leader || approver)) || (status == "reviewed" && approver),
            "role": {"owner": owner, "leader": leader, "approver": approver}})
    }
    fn annual_payload(row: &Value) -> Value {
        let mut o = row.clone();
        if let Some(m) = o.as_object_mut() {
            for (k, src) in [("quarters", "quarters_json"), ("months", "months_json"), ("reasons", "reasons_json"), ("notes", "notes_json")] {
                let v = m.remove(src).and_then(|x| x.as_str().and_then(|s| serde_json::from_str::<Value>(s).ok())).unwrap_or_else(|| json!([]));
                m.insert(k.into(), v);
            }
        }
        o["proposed_rank"] = ["final_rank", "leader_rank", "computed_rank"].iter().map(|k| row[*k].clone()).find(|v| !v.is_null()).unwrap_or(Value::Null);
        o
    }
    async fn annual_rows(&self, u: &User, year: i64, q: &HashMap<String, String>) -> R<Vec<Value>> {
        let rows = self.all("SELECT a.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_annual a JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = a.department_id \
                             WHERE a.year = ? AND a.deleted_at IS NULL ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name", &a![year]).await?;
        let all = scoped_all(u);
        let dept = q_int(q, "dept_id");
        let status = q.get("status").filter(|s| !annual_status(s).is_empty());
        let mut out = vec![];
        for r in rows {
            if !all && vi(&r, "user_id") != u.id && !vopt(&r, "department_id").map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false) && !self.leader_ids_of(&r).await.contains(&u.id) {
                continue;
            }
            if (dept.is_some() && vopt(&r, "department_id") != dept) || status.map(|s| vs(&r, "status") != s).unwrap_or(false) {
                continue;
            }
            out.push(Self::annual_payload(&r));
        }
        Ok(out)
    }
    async fn cap_info(&self, year: i64) -> R<Value> {
        let cfg = self.config().await["annual"].clone();
        let rows = self.all("SELECT final_rank, leader_rank, computed_rank, is_director FROM kpi_annual WHERE year = ? AND deleted_at IS NULL", &a![year]).await?;
        let rk = |r: &Value| ["final_rank", "leader_rank", "computed_rank"].iter().find_map(|k| r[*k].as_str().map(String::from)).unwrap_or_default();
        let only_htt = vs(&cfg, "capBase") == "HTT";
        let staff: Vec<String> = rows.iter().filter(|r| vi(r, "is_director") == 0).map(rk).collect();
        let htxs = staff.iter().filter(|r| *r == "HTXS").count() as f64;
        let base = staff.iter().filter(|r| if only_htt { *r == "HTT" } else { *r == "HTXS" || *r == "HTT" }).count() as f64;
        let pct = cfg["htxsCapPercent"].as_f64().unwrap_or(20.0);
        let cap = (pct / 100.0 * base).round();
        Ok(json!({"htxs": htxs as i64, "base": base as i64, "cap": cap as i64, "percent": cfg["htxsCapPercent"], "exceeded": htxs > cap, "basis": cfg["capBase"]}))
    }
    async fn annual_list(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let year = year_of(q_int(q, "year"))?;
        let mut rows = self.annual_rows(u, year, q).await?;
        let mut counts = [0i64; 5];
        for r in rows.iter_mut() {
            let actions = self.annual_actions(u, r).await;
            let i = ["HTXS", "HTT", "HT", "KHT"].iter().position(|k| r["proposed_rank"].as_str() == Some(k)).unwrap_or(4);
            counts[i] += 1;
            r["actions"] = actions;
        }
        let total = self.val("SELECT COUNT(*) FROM kpi_annual WHERE year = ? AND deleted_at IS NULL", &a![year]).await?;
        let cap = if scoped_all(u) { self.cap_info(year).await? } else { Value::Null };
        let mine = self.one("SELECT id, status FROM kpi_annual WHERE year = ? AND user_id = ? AND deleted_at IS NULL", &a![year, u.id]).await?;
        Ok(json!({"year": year, "rows": rows, "counts": {"HTXS": counts[0], "HTT": counts[1], "HT": counts[2], "KHT": counts[3], "none": counts[4]}, "cap": cap, "total": total, "generated": total > 0, "statuses": statuses_json(),
            "can": {"generate": u.can(PERM_MANAGE), "recompute": u.can(PERM_MANAGE), "bulkApprove": u.can(PERM_APPROVE), "export": scoped_all(u) || !u.managed_dept_ids.is_empty()}, "mine": mine}))
    }
    async fn recompute_year(&self, year: i64) -> R<i64> {
        let map = self.compute_year(year).await?;
        let rows = self.all("SELECT id, user_id FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status <> 'approved'", &a![year]).await?;
        for r in &rows {
            self.apply_computed(vi(r, "id"), map.get(&vi(r, "user_id"))).await?;
        }
        Ok(rows.len() as i64)
    }
    async fn annual_generate(&self, u: &User, year: i64) -> R<Value> {
        let map = self.compute_year(year).await?;
        let dir = self.director_id().await;
        let t = now_str();
        let mut ids = vec![];
        for usr in self.active_users().await? {
            let uid = vi(&usr, "id");
            if self.one("SELECT id FROM kpi_annual WHERE year = ? AND user_id = ? AND deleted_at IS NULL", &a![year, uid]).await?.is_some() {
                continue;
            }
            let form = form_code_for(usr["job_group"].as_str(), usr["support_kind"].as_str());
            let id = self.insert_id("INSERT INTO kpi_annual (year, user_id, department_id, position_name, title, form_code, is_director, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)",
                &a![year, uid, vopt(&usr, "department_id"), usr["position_name"].as_str().map(String::from), usr["title"].as_str().map(String::from), form, (dir == Some(uid)) as i64, u.id, t.clone(), t.clone()]).await?;
            self.apply_computed(id, map.get(&uid)).await?;
            self.ahist(id, u.id, "create", "lập phiếu đánh giá năm").await?;
            ids.push(uid);
        }
        let updated = self.recompute_year(year).await?;
        self.notify(&ids, "kpi.annual", &format!("Tự đánh giá, xếp loại chất lượng năm {year}"), "Đề nghị viết báo cáo tự đánh giá kết quả công tác năm và tự xếp loại trên phiếu đánh giá năm.", &format!("/kpi/annual?year={year}&mine=1"), None, u.id).await;
        self.audit(u.id, "kpi.annual.generate", "kpi", 0, &format!("Lập phiếu đánh giá năm {year}: tạo {}, tính lại {updated}", ids.len())).await;
        Ok(json!({"created": ids.len(), "updated": updated}))
    }
    async fn annual_bulk_approve(&self, u: &User, b: &Value) -> R<Value> {
        let year = year_of(opt_int(b, "year"))?;
        let ids: Option<Vec<i64>> = b.get("ids").and_then(|v| v.as_array()).map(|x| x.iter().filter_map(|y| y.as_i64()).collect());
        let (t, mut n, mut skipped) = (now_str(), 0, 0);
        for row in self.all("SELECT * FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status = 'reviewed'", &a![year]).await? {
            let id = vi(&row, "id");
            if ids.as_ref().map(|x| !x.contains(&id)).unwrap_or(false) {
                continue;
            }
            let rank = if vs(&row, "leader_rank").is_empty() { vs(&row, "computed_rank") } else { vs(&row, "leader_rank") }.to_string();
            if !self.annual_actions(u, &row).await["approve"].as_bool().unwrap_or(false) || rank.is_empty() {
                skipped += 1;
                continue;
            }
            self.exec("UPDATE kpi_annual SET status = 'approved', final_rank = ?, approver_id = ?, approved_at = ?, updated_at = ? WHERE id = ?", &a![rank.clone(), u.id, t.clone(), t.clone(), id]).await?;
            self.ahist(id, u.id, "approve", &format!("phê duyệt xếp loại năm: {}", rank_label(&rank))).await?;
            self.notify(&[vi(&row, "user_id")], "kpi.annual", &format!("Kết quả xếp loại chất lượng năm {year}: {}", rank_label(&rank)), "", &format!("/kpi/annual/{id}"), None, u.id).await;
            n += 1;
        }
        self.audit(u.id, "kpi.annual.bulk_approve", "kpi", 0, &format!("Phê duyệt hàng loạt xếp loại năm {year}: {n} phiếu")).await;
        Ok(json!({"approved": n, "skipped": skipped}))
    }
    async fn load_annual(&self, u: &User, id: i64) -> R<Value> {
        let row = self.get_annual(id).await?.ok_or_else(|| not_found("Không tìm thấy phiếu đánh giá năm"))?;
        if !self.can_view_annual(u, &row).await {
            return Err(forbidden("Bạn không có quyền xem phiếu đánh giá năm này"));
        }
        Ok(row)
    }
    async fn annual_detail(&self, u: &User, id: i64) -> R<Value> {
        let row = self.load_annual(u, id).await?;
        let user = self.one("SELECT u.id, u.username, u.full_name, u.department_id, u.job_group, u.support_kind, u.title, u.status, d.name AS department_name, p.name AS position_name \
                             FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?", &a![vi(&row, "user_id")]).await?;
        let mut leaders = vec![];
        for l in self.leader_ids_of(&row).await {
            leaders.push(json!({"id": l, "full_name": self.name_of(Some(l)).await}));
        }
        let history = self.all("SELECT h.*, u.full_name AS user_name FROM kpi_annual_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.annual_id = ? ORDER BY h.id DESC", &a![id]).await?;
        let ghi_chu = if vi(&row, "is_director") != 0 { json!(self.tham_quyen().await.ghi_chu) } else { Value::Null };
        Ok(json!({"annual": Self::annual_payload(&row), "actions": self.annual_actions(u, &row).await, "user": user, "statuses": statuses_json(), "leaders": leaders,
            "people": {"leader": self.name_of(vopt(&row, "leader_id")).await, "approver": self.name_of(vopt(&row, "approver_id")).await, "returned_by": self.name_of(vopt(&row, "returned_by")).await},
            "history": history, "directorName": self.name_of(self.director_id().await).await,
            "authorityNote": ghi_chu}))
    }
    /// Các bước trên một phiếu năm: self | review | approve | return | revoke | recompute. Trả (kết quả, tên sự kiện).
    async fn annual_step(&self, u: &User, id: i64, step: &str, b: &Value) -> R<(Value, &'static str)> {
        let row = self.load_annual(u, id).await?;
        let act = self.annual_actions(u, &row).await;
        let can = |k: &str| act[k].as_bool().unwrap_or(false);
        let (t, year, owner) = (now_str(), vi(&row, "year"), vi(&row, "user_id"));
        let name = vs(&row, "full_name").to_string();
        let link = format!("/kpi/annual/{id}");
        let rank_of = |k: &str, label: &str| -> R<Option<String>> {
            match txt(b, k).filter(|s| !s.is_empty()) {
                Some(r) if !data().ranks.contains_key(&r) => Err(bad(format!("{label} không hợp lệ"))),
                x => Ok(x),
            }
        };
        match step {
            "self" => {
                if !can("self") {
                    return Err(forbidden("Chỉ người được đánh giá sửa phần tự đánh giá khi phiếu chưa nộp"));
                }
                let report = match opt_text(b, "self_report", 20000, "Báo cáo tự đánh giá")? { Some(s) => s, None => vs(&row, "self_report").to_string() };
                let rank = if b.get("self_rank").is_some() { rank_of("self_rank", "Tự xếp loại")?.unwrap_or_default() } else { vs(&row, "self_rank").to_string() };
                let submit = jbool(b, "submit").unwrap_or(false);
                if submit && report.trim().is_empty() {
                    return Err(bad("Cần viết báo cáo tự đánh giá trước khi nộp"));
                }
                if submit && rank.is_empty() {
                    return Err(bad("Cần tự xếp loại trước khi nộp"));
                }
                self.exec("UPDATE kpi_annual SET self_report = NULLIF(?, ''), self_rank = NULLIF(?, ''), updated_at = ? WHERE id = ?", &a![report, rank.clone(), t.clone(), id]).await?;
                if submit {
                    self.exec("UPDATE kpi_annual SET status = 'self_submitted', self_submitted_at = ?, return_note = NULL WHERE id = ?", &a![t, id]).await?;
                    let to = if vi(&row, "is_director") != 0 { self.perm_users(PERM_MANAGE).await } else { self.leader_ids_of(&row).await };
                    let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
                    let nhac = if vi(&row, "is_director") != 0 { format!("{phong} tổng hợp hồ sơ, ghi nhận kết quả do {} đánh giá.", self.tham_quyen().await.chu_tich) } else { "Đề nghị lãnh đạo trực tiếp nhận xét, đề xuất xếp loại.".into() };
                    self.notify(&to, "kpi.annual", &format!("{name} đã nộp phiếu tự đánh giá năm {year}"), &nhac, &link, None, u.id).await;
                }
                self.ahist(id, u.id, if submit { "submit" } else { "self" }, &if submit { format!("nộp phiếu tự đánh giá năm, tự xếp loại: {}", rank_label(&rank)) } else { "lưu nháp tự đánh giá".into() }).await?;
                self.audit(u.id, if submit { "kpi.annual.submit" } else { "kpi.annual.self" }, "kpi_annual", id, &format!("Tự đánh giá năm {year}")).await;
                Ok((json!({"ok": true}), if submit { "kpi.annual.submitted" } else { "kpi.annual.updated" }))
            }
            "review" => {
                if !can("review") {
                    return Err(forbidden("Chỉ lãnh đạo trực tiếp nhận xét khi cá nhân đã nộp phiếu"));
                }
                let comment = req_text(b, "leader_comment", 10000, "Nhận xét của lãnh đạo")?;
                let rank = rank_of("leader_rank", "Đề xuất xếp loại")?.ok_or_else(|| bad("Đề xuất xếp loại là bắt buộc"))?;
                self.exec("UPDATE kpi_annual SET leader_comment = ?, leader_rank = ?, leader_id = ?, leader_reviewed_at = ?, status = 'reviewed', return_note = NULL, updated_at = ? WHERE id = ?", &a![comment, rank.clone(), u.id, t.clone(), t, id]).await?;
                self.ahist(id, u.id, "review", &format!("nhận xét, đề xuất xếp loại: {}", rank_label(&rank))).await?;
                let to = match self.director_id().await.filter(|d| *d != owner) { Some(d) => vec![d], None => self.perm_users(PERM_APPROVE).await };
                self.notify(&to, "kpi.annual", &format!("Trình phê duyệt xếp loại năm {year}: {name}"), &format!("Lãnh đạo trực tiếp đề xuất: {}", rank_label(&rank)), &link, None, u.id).await;
                self.audit(u.id, "kpi.annual.review", "kpi_annual", id, &format!("Nhận xét phiếu đánh giá năm {year} của {name}")).await;
                Ok((json!({"ok": true}), "kpi.annual.reviewed"))
            }
            "approve" => {
                if !can("approve") {
                    let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
                    let loi = if vi(&row, "is_director") != 0 { format!("{phong} ghi nhận kết quả của Giám đốc do {} quyết định", self.tham_quyen().await.chu_tich) } else { "Chỉ Giám đốc phê duyệt xếp loại năm".into() };
                    return Err(forbidden(&loi));
                }
                let rank = rank_of("final_rank", "Xếp loại chất lượng năm")?.ok_or_else(|| bad("Xếp loại chất lượng năm là bắt buộc"))?;
                let note = opt_text(b, "note", 4000, "Căn cứ")?.unwrap_or_default();
                let proposed = if vs(&row, "leader_rank").is_empty() { vs(&row, "computed_rank") } else { vs(&row, "leader_rank") };
                if !proposed.is_empty() && rank != proposed && note.is_empty() {
                    return Err(bad("Cần nêu căn cứ khi quyết định xếp loại khác mức đề xuất"));
                }
                self.exec("UPDATE kpi_annual SET status = 'approved', final_rank = ?, approve_note = NULLIF(?, ''), approver_id = ?, approved_at = ?, updated_at = ? WHERE id = ?", &a![rank.clone(), note.clone(), u.id, t.clone(), t, id]).await?;
                let verb = if vi(&row, "is_director") != 0 { "ghi nhận" } else { "phê duyệt" };
                self.ahist(id, u.id, "approve", &format!("{verb} xếp loại năm: {}{}", rank_label(&rank), if note.is_empty() { String::new() } else { format!(" ({note})") })).await?;
                self.notify(&[owner], "kpi.annual", &format!("Kết quả xếp loại chất lượng năm {year}: {}", rank_label(&rank)), "", &link, None, u.id).await;
                self.audit(u.id, "kpi.annual.approve", "kpi_annual", id, &format!("Phê duyệt xếp loại năm {year}: {name}, {}", rank_label(&rank))).await;
                Ok((json!({"ok": true}), "kpi.annual.approved"))
            }
            "return" => {
                if !can("return") {
                    return Err(forbidden("Không thể trả lại phiếu ở bước này"));
                }
                let note = req_text(b, "note", 2000, "Lý do trả lại")?;
                let to_req = txt(b, "to").unwrap_or_default();
                if !["", "draft", "self_submitted"].contains(&to_req.as_str()) {
                    return Err(bad("Bước trả về không hợp lệ"));
                }
                let target = if vs(&row, "status") == "reviewed" && to_req == "self_submitted" { "self_submitted" } else { "draft" };
                self.exec("UPDATE kpi_annual SET status = ?, return_note = ?, returned_by = ?, returned_at = ?, updated_at = ? WHERE id = ?", &a![target, note.clone(), u.id, t.clone(), t, id]).await?;
                self.ahist(id, u.id, "return", &format!("trả lại ({}): {note}", annual_status(target))).await?;
                let to = if target == "draft" { vec![owner] } else { self.leader_ids_of(&row).await };
                self.notify(&to, "kpi.annual", &format!("Phiếu đánh giá năm {year} bị trả lại"), &note, &link, None, u.id).await;
                self.audit(u.id, "kpi.annual.return", "kpi_annual", id, &format!("Trả lại phiếu đánh giá năm {year} của {name}")).await;
                Ok((json!({"ok": true, "status": target}), "kpi.annual.returned"))
            }
            "revoke" => {
                if !can("revoke") {
                    return Err(forbidden("Chỉ người có thẩm quyền thu hồi phê duyệt"));
                }
                let note = req_text(b, "note", 2000, "Lý do thu hồi")?;
                self.exec("UPDATE kpi_annual SET status = 'reviewed', final_rank = NULL, approver_id = NULL, approved_at = NULL, updated_at = ? WHERE id = ?", &a![t, id]).await?;
                self.ahist(id, u.id, "revoke", &format!("thu hồi phê duyệt: {note}")).await?;
                self.audit(u.id, "kpi.annual.revoke", "kpi_annual", id, &format!("Thu hồi phê duyệt xếp loại năm {year} của {name}")).await;
                Ok((json!({"ok": true}), "kpi.annual.revoked"))
            }
            _ => {
                if !u.can(PERM_MANAGE) && owner != u.id {
                    return Err(forbidden("Bạn không có quyền tính lại phiếu này"));
                }
                if vs(&row, "status") == "approved" {
                    return Err(bad("Phiếu đã phê duyệt"));
                }
                let map = self.compute_year(year).await?;
                self.apply_computed(id, map.get(&owner)).await?;
                Ok((json!({"ok": true}), "kpi.annual.updated"))
            }
        }
    }
    pub(super) async fn annual_inbox(&self, u: &User) -> R<Vec<Value>> {
        let mut out = vec![];
        for row in self.all("SELECT a.*, u.full_name FROM kpi_annual a JOIN users u ON u.id = a.user_id WHERE a.deleted_at IS NULL AND a.status <> 'approved'", &[]).await? {
            let a = self.annual_actions(u, &row).await;
            let on = |k: &str| a[k].as_bool().unwrap_or(false);
            let (year, name, link) = (vi(&row, "year"), vs(&row, "full_name"), format!("/kpi/annual/{}", vi(&row, "id")));
            let (kind, title, sub, color) = if on("self") {
                ("self", format!("Tự đánh giá, xếp loại năm {year}"), if vs(&row, "return_note").is_empty() { "Chưa nộp phiếu tự đánh giá năm".to_string() } else { format!("Bị trả lại: {}", vs(&row, "return_note")) }, "orange")
            } else if on("review") {
                ("review", format!("Nhận xét phiếu đánh giá năm {year}: {name}"), "Lãnh đạo trực tiếp nhận xét, đề xuất xếp loại".to_string(), "blue")
            } else if on("approve") {
                ("approve", format!("Phê duyệt xếp loại năm {year}: {name}"), rank_label(if vs(&row, "leader_rank").is_empty() { vs(&row, "computed_rank") } else { vs(&row, "leader_rank") }).to_string(), "violet")
            } else {
                continue;
            };
            out.push(json!({"kind": kind, "title": title, "subtitle": sub, "link": link, "badge": "Đánh giá năm", "badgeColor": color}));
        }
        Ok(out)
    }

    // ═══ Ma trận 9 ô ═══
    async fn matrix_periods(&self) -> R<Vec<Value>> {
        let mut out = vec![];
        for y in self.all("SELECT DISTINCT year FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL ORDER BY year DESC", &[]).await? {
            let y = vi(&y, "year");
            out.push(json!({"value": format!("y:{y}"), "label": format!("Năm {y}"), "year": y}));
            for q in self.all("SELECT DISTINCT quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY quarter DESC", &a![y]).await? {
                let q = vi(&q, "quarter");
                out.push(json!({"value": format!("q:{y}-{q}"), "label": format!("Quý {}/{y}", ROMAN[q.clamp(1, 4) as usize]), "year": y}));
            }
            for p in self.all("SELECT id, month FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY month DESC", &a![y]).await? {
                out.push(json!({"value": format!("m:{}", vi(&p, "id")), "label": format!("Tháng {:02}/{y}", vi(&p, "month")), "year": y}));
            }
        }
        Ok(out)
    }
    /// Điểm theo kỳ chọn: (user → (điểm, xếp loại), nhãn, năm).
    async fn scores_for(&self, period: &str) -> R<(HashMap<i64, (f64, Value)>, String, Option<i64>)> {
        let mut map = HashMap::new();
        let (kind, rest) = period.split_once(':').unwrap_or(("", ""));
        match kind {
            "y" => {
                let Ok(year) = rest.parse::<i64>() else { return Ok((map, String::new(), None)) };
                for (uid, e) in self.compute_year(year).await? {
                    if let Some(s) = e.score {
                        map.insert(uid, (s, json!(e.rank)));
                    }
                }
                for a in self.all("SELECT user_id, score, final_rank FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status = 'approved'", &a![year]).await? {
                    if let Some(s) = a["score"].as_f64() {
                        map.insert(vi(&a, "user_id"), (s, a["final_rank"].clone()));
                    }
                }
                Ok((map, format!("Năm {year}"), Some(year)))
            }
            "q" => {
                let (y, q) = rest.split_once('-').unwrap_or(("", ""));
                let (Ok(y), Ok(q)) = (y.parse::<i64>(), q.parse::<i64>()) else { return Ok((map, String::new(), None)) };
                if !(1..=4).contains(&q) {
                    return Ok((map, String::new(), None));
                }
                for r in self.quarter_results(y, q).await? {
                    if let Some(s) = r["score"].as_f64() {
                        map.insert(vi(&r, "user_id"), (s, r["rank"].clone()));
                    }
                }
                Ok((map, format!("Quý {}/{y}", ROMAN[q as usize]), Some(y)))
            }
            "m" => {
                let Some(p) = self.get_period(rest.parse().unwrap_or(0)).await?.filter(|p| vs(p, "kind") == "month") else { return Ok((map, String::new(), None)) };
                for r in self.all("SELECT user_id, official_score, final_rank FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'approved'", &a![vi(&p, "id")]).await? {
                    if let Some(s) = r["official_score"].as_f64() {
                        map.insert(vi(&r, "user_id"), (s, r["final_rank"].clone()));
                    }
                }
                Ok((map, vs(&p, "name").to_string(), Some(vi(&p, "year"))))
            }
            _ => Ok((map, String::new(), None)),
        }
    }
    async fn can_rate_potential(&self, u: &User, uid: i64) -> bool {
        u.id != uid && (u.can(PERM_APPROVE) || u.can(PERM_MANAGE) || self.manages(u, uid).await)
    }
    async fn matrix(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let wide = scoped_all(u) || u.can(PERM_APPROVE);
        if !wide && u.managed_dept_ids.is_empty() {
            return Err(forbidden(&format!("Ma trận 9 ô dành cho lãnh đạo Ban, {} và trưởng phòng", platform_core::cau_hinh::phong_hc(&self.db).await)));
        }
        let periods = self.matrix_periods().await?;
        let sel = q.get("period").filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| {
            periods.iter().find(|p| vs(p, "value").starts_with("q:")).or(periods.first()).map(|p| vs(p, "value").to_string()).unwrap_or_default()
        });
        let (map, label, year) = self.scores_for(&sel).await?;
        let year = year.unwrap_or_else(|| today_str()[..4].parse().unwrap_or(2026));
        let dept = q_int(q, "dept_id");
        let cfg = self.config().await["matrix"].clone();
        let mut pots = HashMap::new();
        for p in self.all("SELECT * FROM kpi_potential WHERE year = ?", &a![year]).await? {
            pots.insert(vi(&p, "user_id"), p);
        }
        let mut people = vec![];
        for p in self.active_users().await? {
            let uid = vi(&p, "id");
            let d = vopt(&p, "department_id");
            if (!wide && !d.map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false)) || (dept.is_some() && d != dept) {
                continue;
            }
            let s = map.get(&uid);
            let pot = pots.get(&uid);
            let perf = s.map(|s| perf_band(s.0, &cfg));
            let title = if vs(&p, "title").is_empty() { p["position_name"].clone() } else { p["title"].clone() };
            people.push(json!({"user_id": uid, "full_name": p["full_name"], "department_id": d, "department_name": p["department_name"], "title": title,
                "score": s.map(|s| s.0), "rank": s.map(|s| s.1.clone()), "perf": perf, "potential": pot.map(|x| x["level"].clone()), "potential_note": pot.map(|x| x["note"].clone()),
                "rated_by": match pot { Some(x) => Some(self.name_of(vopt(x, "rated_by")).await), None => None }, "rated_at": pot.map(|x| x["rated_at"].clone()),
                "box": perf.zip(pot).map(|(perf, x)| format!("{}-{perf}", vi(x, "level"))), "can_rate": self.can_rate_potential(u, uid).await}));
        }
        let mut cells = vec![];
        for pot in [3, 2, 1] {
            for perf in [1, 2, 3] {
                let key = format!("{pot}-{perf}");
                let b = BOX.iter().find(|b| b.0 == key);
                let users: Vec<Value> = people.iter().filter(|p| p["box"].as_str() == Some(&key)).map(|p| p["user_id"].clone()).collect();
                cells.push(json!({"key": key, "potential": pot, "perf": perf, "label": b.map(|b| b.1), "hint": b.map(|b| b.2), "users": users}));
            }
        }
        let depts: Vec<Value> = self.all("SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name", &[]).await?.into_iter().filter(|d| wide || u.managed_dept_ids.contains(&vi(d, "id"))).collect();
        let boxes: Map<String, Value> = BOX.iter().map(|b| (b.0.to_string(), json!(b.1))).collect();
        let pot_map: Map<String, Value> = POTENTIAL.iter().map(|b| (b.0.to_string(), json!(b.1))).collect();
        Ok(json!({"period": sel, "period_label": label, "year": year, "periods": periods, "config": cfg, "people": people, "cells": cells, "depts": depts, "dept_id": dept, "boxes": boxes, "potential": pot_map, "perf": pot_map}))
    }
    async fn save_potential(&self, u: &User, b: &Value) -> R<Value> {
        let year = opt_int(b, "year").filter(|y| (2020..=2100).contains(y)).ok_or_else(|| bad("Năm không hợp lệ"))?;
        let items = b.get("items").and_then(|v| v.as_array()).ok_or_else(|| bad("Danh sách đánh giá là bắt buộc"))?;
        // Kiểm quyền và dữ liệu toàn bộ trước khi ghi
        let mut list = vec![];
        for it in items {
            let uid = opt_int(it, "user_id").ok_or_else(|| bad("Thiếu người được đánh giá"))?;
            if !self.can_rate_potential(u, uid).await {
                let n = self.name_of(Some(uid)).await;
                return Err(forbidden(&format!("Bạn không có quyền đánh giá tiềm năng của {}", if n.is_empty() { "người này".into() } else { n })));
            }
            let level = opt_num(it, "level", 1.0, 3.0, "Mức tiềm năng")?.map(|x| x as i64);
            list.push((uid, level, opt_text(it, "note", 1000, "Ghi chú")?.unwrap_or_default()));
        }
        let t = now_str();
        for (uid, level, note) in &list {
            match level {
                None => {
                    self.exec("DELETE FROM kpi_potential WHERE year = ? AND user_id = ?", &a![year, *uid]).await?;
                }
                Some(l) => {
                    self.exec("INSERT INTO kpi_potential (year, user_id, level, note, rated_by, rated_at, created_at, updated_at) VALUES (?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?) \
                               ON CONFLICT (year, user_id) DO UPDATE SET level = excluded.level, note = excluded.note, rated_by = excluded.rated_by, rated_at = excluded.rated_at, updated_at = excluded.updated_at",
                        &a![year, *uid, *l, note.clone(), u.id, t.clone(), t.clone(), t.clone()]).await?;
                }
            }
        }
        self.audit(u.id, "kpi.potential.save", "kpi", 0, &format!("Đánh giá tiềm năng năm {year}: {} người", list.len())).await;
        Ok(json!({"ok": true, "saved": list.len()}))
    }
    async fn matrix_history(&self, u: &User, uid: i64) -> R<Value> {
        if uid != u.id && !scoped_all(u) && !self.manages(u, uid).await {
            return Err(forbidden("Bạn không có quyền xem lịch sử của người này"));
        }
        if uid == u.id && !scoped_all(u) && u.managed_dept_ids.is_empty() {
            return Err(forbidden(&format!("Ma trận 9 ô dành cho lãnh đạo Ban, {} và trưởng phòng", platform_core::cau_hinh::phong_hc(&self.db).await)));
        }
        let cfg = self.config().await["matrix"].clone();
        let mut pots = HashMap::new();
        for p in self.all("SELECT * FROM kpi_potential WHERE user_id = ?", &a![uid]).await? {
            pots.insert(vi(&p, "year"), p);
        }
        let item = |period: String, label: String, score: Option<f64>, rank: Value, pot: Option<&Value>| {
            let perf = score.map(|s| perf_band(s, &cfg));
            let key = perf.zip(pot).map(|(perf, x)| format!("{}-{perf}", vi(x, "level")));
            json!({"period": period, "label": label, "score": score, "rank": rank, "perf": perf, "potential": pot.map(|x| x["level"].clone()), "box": key,
                "box_label": key.as_deref().and_then(|k| BOX.iter().find(|b| b.0 == k)).map(|b| b.1)})
        };
        let mut items = vec![];
        for y in self.all("SELECT DISTINCT year FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL ORDER BY year", &[]).await? {
            let y = vi(&y, "year");
            for q in self.all("SELECT DISTINCT quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY quarter", &a![y]).await? {
                let q = vi(&q, "quarter");
                let rr = self.quarter_results(y, q).await?.into_iter().find(|r| vi(r, "user_id") == uid);
                items.push(item(format!("q:{y}-{q}"), format!("Quý {}/{y}", ROMAN[q.clamp(1, 4) as usize]), rr.as_ref().and_then(|r| r["score"].as_f64()), rr.map(|r| r["rank"].clone()).unwrap_or(Value::Null), pots.get(&y)));
            }
            let ann = self.compute_year(y).await?.remove(&uid);
            let mut it = item(format!("y:{y}"), format!("Năm {y}"), ann.as_ref().and_then(|a| a.score), json!(ann.as_ref().and_then(|a| a.rank)), pots.get(&y));
            it["potential_note"] = pots.get(&y).map(|x| x["note"].clone()).unwrap_or(Value::Null);
            items.push(it);
        }
        Ok(json!({"user_id": uid, "full_name": self.name_of(Some(uid)).await, "items": items}))
    }
}
fn perf_band(score: f64, cfg: &Value) -> i64 {
    if score >= cfg["perfHigh"].as_f64().unwrap_or(90.0) { 3 } else if score >= cfg["perfMid"].as_f64().unwrap_or(75.0) { 2 } else { 1 }
}
fn year_of(y: Option<i64>) -> R<i64> {
    let y = y.unwrap_or_else(|| today_str()[..4].parse().unwrap_or(2026));
    if (2020..=2100).contains(&y) { Ok(y) } else { Err(bad("Năm không hợp lệ")) }
}

// ═══ HTTP ═══
type Qs = Query<HashMap<String, String>>;
type Body = Option<Json<Value>>;

async fn ext_meta(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    let all = scoped_all(&u);
    let pot: Map<String, Value> = POTENTIAL.iter().map(|b| (b.0.to_string(), json!(b.1))).collect();
    let boxes: Map<String, Value> = BOX.iter().map(|b| (b.0.to_string(), json!(b.1))).collect();
    let hints: Map<String, Value> = BOX.iter().map(|b| (b.0.to_string(), json!(b.2))).collect();
    ok(json!({"config": s.config().await, "defaults": default_config(), "notes": config_notes(&platform_core::cau_hinh::phong_hc(&s.db).await), "annualStatus": statuses_json(), "potential": pot, "perf": pot, "boxes": boxes, "boxHints": hints,
        "perms": {"manage": u.can(PERM_MANAGE), "approve": u.can(PERM_APPROVE), "viewAll": all, "managedDeptIds": u.managed_dept_ids, "matrix": all || !u.managed_dept_ids.is_empty() || u.can(PERM_APPROVE), "admin": u.is_admin}}))
}
async fn ext_config(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.save_config(&u, &body(b)).await;
    done(&st, "kpi.config.updated", "kpi", 0, u.id, r)
}
// ── Quy chế riêng của cơ quan ───────────────────────────────────────────────────────────────────
//
// Bộ tiêu chí, bộ biểu mẫu, nhóm chức danh và mã xếp loại trước đây nhúng cứng lúc build theo quy
// chế của Ban (QĐ 09/QĐ-BQLDA-HCTH). Cơ quan khác có quy chế khác — không sửa được nghĩa là bán
// không được. Ba tuyến dưới đây cho cơ quan xem, nạp và gỡ bộ quy chế của chính mình.
//
// Có hiệu lực sau khi khởi động lại tiến trình của cơ quan (xem `kpi::data`), nên câu trả lời nói
// thẳng điều đó thay vì để người quản trị tưởng đã đổi ngay rồi chấm nhầm cả quý.
async fn quy_che_get(AuthUser(u): AuthUser) -> Out {
    need(&u, &[PERM_MANAGE])?;
    let tep = crate::kpi::tep_quy_che();
    let co_tep = tep.exists();
    ok(json!({
        "nguon": crate::kpi::nguon_quy_che(),
        "coTepRieng": co_tep,
        "phienBan": crate::kpi::data().current_version,
        "soBieuMau": crate::kpi::data().forms.len(),
        "soTieuChi": crate::kpi::data().catalog.len(),
        "soXepLoai": crate::kpi::data().ranks.len(),
        "ghiChu": "Nạp hoặc gỡ quy chế chỉ có hiệu lực sau khi khởi động lại phần mềm của cơ quan.",
    }))
}
async fn quy_che_put(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let moi = body(b);
    // Kiểm ngay tại đây bằng CHÍNH kiểu dữ liệu mà hệ thống đọc: nạp được thành `Data` thì mới ghi.
    // Nếu chỉ ghi rồi để lúc khởi động mới phát hiện hỏng, cơ quan mất cả lần khởi động để biết.
    let d: crate::kpi::Data = serde_json::from_value(moi.clone())
        .map_err(|e| into_resp(bad(format!("Quy chế không hợp lệ: {e}"))))?;
    if d.forms.is_empty() || d.catalog.is_empty() || d.ranks.is_empty() || d.rank_order.is_empty() {
        return Err(into_resp(bad("Quy chế phải có đủ: bộ biểu mẫu, bộ tiêu chí, mã xếp loại và thứ tự xếp loại")));
    }
    for ma in &d.rank_order {
        if !d.ranks.contains_key(ma) {
            return Err(into_resp(bad(format!("Thứ tự xếp loại nhắc mã “{ma}” mà bộ mã xếp loại không có"))));
        }
    }
    let tep = crate::kpi::tep_quy_che();
    if let Some(cha) = tep.parent() {
        let _ = std::fs::create_dir_all(cha);
    }
    std::fs::write(&tep, serde_json::to_vec_pretty(&moi).unwrap_or_default())
        .map_err(|e| into_resp(bad(format!("Không ghi được tệp quy chế: {e}"))))?;
    let tom_tat = format!(
        "Nạp quy chế riêng của cơ quan: {} biểu mẫu, {} tiêu chí, {} mã xếp loại",
        d.forms.len(), d.catalog.len(), d.ranks.len()
    );
    s.audit(u.id, "kpi.quy_che.nap", "kpi", 0, &tom_tat).await;
    done(&st, "kpi.config.updated", "kpi", 0, u.id, Ok(json!({
        "daGhi": true,
        "soBieuMau": d.forms.len(), "soTieuChi": d.catalog.len(), "soXepLoai": d.ranks.len(),
        "ghiChu": "Đã ghi. Khởi động lại phần mềm của cơ quan để quy chế mới có hiệu lực.",
    })))
}
async fn quy_che_del(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let tep = crate::kpi::tep_quy_che();
    if !tep.exists() {
        return Err(into_resp(bad("Cơ quan chưa nạp quy chế riêng nào")));
    }
    std::fs::remove_file(&tep).map_err(|e| into_resp(bad(format!("Không xóa được tệp quy chế: {e}"))))?;
    s.audit(u.id, "kpi.quy_che.go", "kpi", 0, "Gỡ quy chế riêng, quay về bản mặc định").await;
    done(&st, "kpi.config.updated", "kpi", 0, u.id, Ok(json!({
        "daGo": true,
        "ghiChu": "Đã gỡ. Khởi động lại phần mềm của cơ quan để quay về quy chế mặc định.",
    })))
}
async fn compare(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let d = s.compare(&u, &q).await.map_err(into_resp)?;
    if !matches!(q.get("format").map(String::as_str), Some("xlsx" | "csv")) {
        return ok(d);
    }
    let empty = vec![];
    let series = d["series"].as_array().unwrap_or(&empty);
    let main = series.first().cloned().unwrap_or(Value::Null);
    let user = d["scope"] == "user";
    let mut head = vec!["Kỳ".to_string(), format!("Điểm {}", vs(&main, "label")), "Thay đổi so với kỳ trước".into(), if user { "Xếp loại".into() } else { "Số người".into() }];
    head.extend(series.iter().skip(1).map(|x| vs(x, "label").to_string()));
    if !user {
        head.extend(["HTXSNV", "HTTNV", "HTNV", "KHTNV"].iter().map(|x| format!("Số {x}")));
    }
    let rows = main["points"].as_array().unwrap_or(&empty).iter().enumerate().map(|(i, p)| {
        let mut r = vec![p["label"].clone(), p["value"].clone(), p["delta"].clone(), if user { json!(rank_label(vs(p, "rank"))) } else { p["n"].clone() }];
        r.extend(series.iter().skip(1).map(|x| x["points"][i]["value"].clone()));
        if !user {
            r.extend(["HTXS", "HTT", "HT", "KHT"].iter().map(|k| p["ranks"][*k].clone()));
        }
        r
    }).collect();
    let mut sheets = vec![Sheet { name: "Theo kỳ".into(), head, rows }];
    if let Some(members) = d["members"].as_array() {
        let mut head = vec!["STT".to_string(), "Họ và tên".into()];
        head.extend(d["periods"].as_array().unwrap_or(&empty).iter().map(|p| vs(p, "label").to_string()));
        head.extend(["Bình quân".into(), "Xu hướng".into()]);
        let rows = members.iter().enumerate().map(|(i, m)| {
            let mut r = vec![json!(i + 1), m["full_name"].clone()];
            r.extend(m["values"].as_array().cloned().unwrap_or_default());
            r.push(m["average"].clone());
            r.push(json!(match vs(m, "trend") { "up" => "Tăng", "down" => "Giảm", "flat" => "Ổn định", _ => "" }));
            r
        }).collect();
        sheets.push(Sheet { name: "Theo người".into(), head, rows });
    }
    s.audit(u.id, "kpi.compare.export", "kpi", 0, &format!("Xuất so sánh kết quả {}", vs(&d["subject"], "label"))).await;
    Ok(xlsx(&format!("so-sanh-ket-qua-{}-{}-{}.xlsx", vs(&d, "scope"), vi(&d, "from_year"), vi(&d, "to_year")), &sheets))
}
async fn annual_list(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    j(s.annual_list(&u, &q).await)
}
async fn annual_generate(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let b = body(b);
    let r = async { s.annual_generate(&u, year_of(opt_int(&b, "year"))?).await }.await;
    done(&st, "kpi.annual.created", "kpi_annual", 0, u.id, r)
}
async fn annual_recompute(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let b = body(b);
    let r = async {
        let year = year_of(opt_int(&b, "year"))?;
        let n = s.recompute_year(year).await?;
        s.audit(u.id, "kpi.annual.recompute", "kpi", 0, &format!("Tính lại điểm năm {year} ({n} phiếu)")).await;
        Ok(json!({"updated": n}))
    }
    .await;
    done(&st, "kpi.annual.updated", "kpi_annual", 0, u.id, r)
}
async fn annual_bulk(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_APPROVE])?;
    let r = s.annual_bulk_approve(&u, &body(b)).await;
    done(&st, "kpi.annual.approved", "kpi_annual", 0, u.id, r)
}
async fn annual_export(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let r: R<axum::response::Response> = async {
        let year = year_of(q_int(&q, "year"))?;
        if !scoped_all(&u) && u.managed_dept_ids.is_empty() {
            return Err(forbidden("Bạn không có quyền xuất danh sách năm"));
        }
        let chu_tich = s.tham_quyen().await.chu_tich;
        let rows = s.annual_rows(&u, year, &q).await?.iter().enumerate().map(|(i, r)| {
            let lb = |k: &str| json!(rank_label(vs(r, k)));
            let qs = |n: i64| r["quarters"].as_array().and_then(|a| a.iter().find(|k| vi(k, "quarter") == n)).map(|k| k["score"].clone()).unwrap_or(Value::Null);
            let join = |k: &str| r[k].as_array().map(|a| a.iter().filter_map(|y| y.as_str()).collect::<Vec<_>>().join("; ")).unwrap_or_default();
            let mut notes = join("notes");
            if vi(r, "is_director") != 0 {
                notes.push_str(&format!("; Thẩm quyền đánh giá: {chu_tich}"));
            }
            let title = if vs(r, "title").is_empty() { r["position_name"].clone() } else { r["title"].clone() };
            vec![json!(i + 1), r["full_name"].clone(), title, r["department_name"].clone(), qs(1), qs(2), qs(3), qs(4), r["score"].clone(), lb("base_rank"), json!(join("reasons")), lb("computed_rank"),
                 lb("self_rank"), lb("leader_rank"), lb("final_rank"), json!(annual_status(vs(r, "status"))), json!(notes)]
        }).collect::<Vec<_>>();
        s.audit(u.id, "kpi.annual.export", "kpi", 0, &format!("Xuất danh sách xếp loại năm {year}")).await;
        Ok(table(&q, &format!("danh-sach-xep-loai-nam-{year}.csv"), &["STT", "Họ và tên", "Chức vụ, chức danh", "Phòng", "Điểm quý I", "Điểm quý II", "Điểm quý III", "Điểm quý IV", "Điểm bình quân năm", "Xếp loại theo điểm",
            "Căn cứ điều chỉnh", "Xếp loại theo tính toán", "Cá nhân tự xếp loại", "Lãnh đạo trực tiếp đề xuất", "Xếp loại chất lượng năm", "Trạng thái", "Ghi chú"], rows))
    }
    .await;
    r.map_err(into_resp)
}
async fn annual_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.annual_detail(&u, id).await)
}
async fn step(st: AppState, s: KpiService, u: User, id: i64, h: HeaderMap, b: Body, which: &'static str) -> Out {
    guard_csrf(&h)?;
    let (v, ev) = s.annual_step(&u, id, which, &body(b)).await.map_err(into_resp)?;
    done(&st, ev, "kpi_annual", id, u.id, Ok(v))
}
macro_rules! step_handler {
    ($name:ident, $which:literal) => {
        async fn $name(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
            step(st, s, u, id, h, b, $which).await
        }
    };
}
step_handler!(annual_self, "self");
step_handler!(annual_review, "review");
step_handler!(annual_approve, "approve");
step_handler!(annual_return, "return");
step_handler!(annual_revoke, "revoke");
step_handler!(annual_one_recompute, "recompute");

async fn matrix_get(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    j(s.matrix(&u, &q).await)
}
async fn potential_put(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.save_potential(&u, &body(b)).await;
    done(&st, "kpi.potential.updated", "kpi", 0, u.id, r)
}
async fn matrix_history(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    j(async { s.matrix_history(&u, q_int(&q, "user_id").ok_or_else(|| bad("Cần chọn người"))?).await }.await)
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/kpi/ext/meta", get(ext_meta))
        .route("/api/kpi/ext/config", put(ext_config))
        .route("/api/kpi/quy-che", get(quy_che_get).put(quy_che_put).delete(quy_che_del))
        .route("/api/kpi/compare", get(compare))
        .route("/api/kpi/annual", get(annual_list))
        .route("/api/kpi/annual/generate", post(annual_generate))
        .route("/api/kpi/annual/recompute", post(annual_recompute))
        .route("/api/kpi/annual/bulk-approve", post(annual_bulk))
        .route("/api/kpi/annual/export", get(annual_export))
        .route("/api/kpi/annual/{id}", get(annual_get))
        .route("/api/kpi/annual/{id}/self", put(annual_self))
        .route("/api/kpi/annual/{id}/review", put(annual_review))
        .route("/api/kpi/annual/{id}/approve", post(annual_approve))
        .route("/api/kpi/annual/{id}/return", post(annual_return))
        .route("/api/kpi/annual/{id}/revoke", post(annual_revoke))
        .route("/api/kpi/annual/{id}/recompute", post(annual_one_recompute))
        .route("/api/kpi/matrix", get(matrix_get))
        .route("/api/kpi/matrix/potential", put(potential_put))
        .route("/api/kpi/matrix/history", get(matrix_history))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn point(value: f64, n: usize) -> Value {
        json!({"key": "2026-01", "label": "T01/2026", "value": value, "n": n, "ranks": {"HTXS": n, "HTT": 0, "HT": 0, "KHT": 0}, "rank": null})
    }
    #[test]
    fn mask_hides_headcount_and_ranks_but_keeps_keys() {
        let p = mask_group_point(point(88.5, MIN_GROUP), MIN_GROUP);
        assert_eq!(p["value"], json!(88.5));
        assert!(p["n"].is_null() && p["ranks"].is_null());
        let o = p.as_object().unwrap();
        assert!(o.contains_key("n") && o.contains_key("ranks") && o.contains_key("rank"));
        assert!(!o.contains_key("suppressed"));
    }
    #[test]
    fn mask_suppresses_average_of_small_groups() {
        // Phòng 2 người: 99 (mình) + bình quân 94.5 ⇒ suy ra đồng nghiệp 90 — không được trả bình quân.
        for n in 0..MIN_GROUP {
            let p = mask_group_point(point(94.5, n), n);
            assert!(p["value"].is_null(), "n = {n}");
            assert_eq!(p["suppressed"], json!(true));
            assert!(p["n"].is_null() && p["ranks"].is_null());
        }
    }
}
