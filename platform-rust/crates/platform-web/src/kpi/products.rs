//! Danh mục sản phẩm công việc chuẩn và bảng quy đổi KPI theo quý (Phụ lục 4 HD 06-HD/BTCTU). Sao y `products.js`.
//! Nhập danh mục từ Excel (`/products/catalog/import`) đọc .xlsx bằng `docgen::read_xlsx` (đã port native, hết proxy Node).

use super::annual::rank_by;
use super::util::*;
use super::*;
use crate::AppState;
use axum::extract::State;
use axum::response::Response;

const RESULT_LABELS: [(&str, &str); 4] = [("100", "Đạt đầy đủ yêu cầu"), ("80", "Đạt yêu cầu, chỉnh sửa nhỏ"), ("60", "Hoàn thành cơ bản"), ("0", "Không đạt yêu cầu")];
fn sheet_status(s: &str) -> &'static str {
    match s {
        "draft" => "Đang lập",
        "submitted" => "Chờ lãnh đạo xác nhận",
        "confirmed" => "Đã xác nhận",
        _ => "",
    }
}
fn statuses() -> Value {
    json!({"draft": sheet_status("draft"), "submitted": sheet_status("submitted"), "confirmed": sheet_status("confirmed")})
}
fn work_types() -> Value {
    json!({"regular": "Thường xuyên", "adhoc": "Đột xuất"})
}
fn work_type_label(s: &str) -> &'static str {
    if s == "adhoc" { "Đột xuất" } else { "Thường xuyên" }
}

/// Tiến độ % theo số ngày làm việc chậm (bảng cấu hình).
fn progress_from_late(late: i64, c: &Value) -> f64 {
    c["progressByLate"].as_array().and_then(|a| a.iter().find(|lv| lv["max"].as_f64().map(|m| late as f64 <= m).unwrap_or(true))).and_then(|lv| lv["pct"].as_f64()).unwrap_or(0.0)
}
/// Cột 5–10 của Phụ lục 4 cho một dòng. `late` = số ngày làm việc chậm (None khi thiếu ngày).
fn calc_item(it: &Value, c: &Value, late: Option<i64>) -> Value {
    let std = vf(it, "std_points");
    let diff = it["difficulty"].as_f64().filter(|d| *d != 0.0).unwrap_or(100.0);
    let mut progress = it["progress_pct"].as_f64();
    let mut source = "manual";
    if let Some(l) = late {
        progress = Some(progress_from_late(l, c));
        source = "dates";
    }
    let result = it["result_pct"].as_f64();
    let done = !vs(it, "done_date").is_empty() || (progress.map(|p| p > 0.0).unwrap_or(false) && result.is_some());
    let (prog, res) = (progress.unwrap_or(0.0), result.unwrap_or(0.0));
    let max = round2(std * diff / 100.0);
    let exec = round2(std * (c["weights"]["progress"].as_f64().unwrap_or(30.0) * prog + c["weights"]["result"].as_f64().unwrap_or(70.0) * res) / 10000.0);
    let actual = round2(exec * diff / 100.0);
    let (due, d) = (vs(it, "due_date"), vs(it, "done_date"));
    let early = !due.is_empty() && !d.is_empty() && d.get(..10) < due.get(..10);
    json!({"late": late, "progress": progress, "progressSource": source, "maxPts": max, "exec": exec, "actual": actual, "exceed": early && res == 100.0, "early": early, "done": done,
        "notDone": !done || res == 0.0, "isLate": late.map(|l| l > 0).unwrap_or(false)})
}
/// Tổng hợp cả bảng (dòng đã kèm `calc`).
fn summarize(sheet: &Value, mut rows: Vec<Value>, c: &Value) -> Value {
    let cf = |k: &str, d: f64| c[k].as_f64().unwrap_or(d);
    let kpi_max = cf("kpiMax", 70.0);
    let a = round2(rows.iter().map(|r| vf(&r["calc"], "maxPts")).sum());
    let b = round2(rows.iter().map(|r| vf(&r["calc"], "actual")).sum());
    let kpi = (a > 0.0).then(|| round2((b / a * kpi_max).min(kpi_max)));
    let mut bonus_raw = 0.0;
    for r in rows.iter_mut() {
        let item = if a > 0.0 { round2(vf(&r["calc"], "actual") / a * kpi_max) } else { 0.0 };
        let bonus = if vi(r, "outstanding") != 0 { round2(cf("bonusPerItemPct", 5.0) / 100.0 * item) } else { 0.0 };
        r["calc"]["itemKpi"] = json!(item);
        r["calc"]["bonus"] = json!(bonus);
        bonus_raw += bonus;
    }
    let cap = round2(cf("bonusCapPoints", 7.0).min(cf("bonusCapPct", 10.0) / 100.0 * kpi_max));
    let bonus = round2(cap.min(bonus_raw));
    let general = sheet["general_score"].as_f64();
    let total = kpi.zip(general).map(|(k, g)| round2((g + k + bonus).min(100.0)));
    let n = rows.len();
    let count = |k: &str| rows.iter().filter(|r| r["calc"][k].as_bool().unwrap_or(false)).count();
    let (not_done, late, exceed) = (count("notDone"), count("isLate"), count("exceed"));
    let rate = |x: usize| if n > 0 { round2(x as f64 / n as f64 * 100.0) } else { 0.0 };
    let (exceed_rate, late_rate) = (rate(exceed), rate(late));
    let mut rank = rank_by(total, &c["thresholds"]);
    let mut reasons = vec![];
    if rank == Some("HTXS") && !(not_done == 0 && exceed_rate >= cf("exceedMinPct", 30.0)) {
        rank = Some("HTT");
        reasons.push(format!("Chưa đủ điều kiện Hoàn thành xuất sắc: hoàn thành 100% nhiệm vụ, trong đó ít nhất {}% vượt mức (HD 06 mục 7.2)", fmt_num(cf("exceedMinPct", 30.0))));
    }
    if rank == Some("HTT") && (not_done > 0 || late > 0) {
        rank = Some("HT");
        reasons.push("Có nhiệm vụ chưa hoàn thành hoặc chậm tiến độ: không đạt mức Hoàn thành tốt (HD 06 chú thích 4)".to_string());
    }
    if rank == Some("HT") && (not_done > 0 || late_rate > cf("lateMaxPctForHT", 20.0)) {
        rank = Some("KHT");
        reasons.push(format!("Có nhiệm vụ chưa hoàn thành hoặc trên {}% nhiệm vụ chậm tiến độ (HD 06 mục 7.4; trừ lý do khách quan, bất khả kháng được xác nhận)", fmt_num(cf("lateMaxPctForHT", 20.0))));
    }
    json!({"items": rows, "A": a, "B": b, "kpi": kpi, "bonusRaw": round2(bonus_raw), "bonusCap": cap, "bonus": bonus, "kpiWithBonus": kpi.map(|k| round2((k + bonus).min(kpi_max))),
        "general": general, "total": total, "n": n, "notDone": not_done, "lateCount": late, "exceedCount": exceed, "exceedRate": exceed_rate, "lateRate": late_rate,
        "rank": rank, "rankLabel": rank.map(rank_label), "reasons": reasons, "config": c})
}

/// Kiểm tra các trường của một dòng công việc / danh mục; chỉ trả những trường được gửi.
fn clean_fields(b: &Value, fields: &[(&str, char, f64, f64, &str)]) -> R<Vec<(String, Arg)>> {
    let mut out = vec![];
    for &(k, kind, lo, hi, label) in fields {
        if b.get(k).is_none() {
            continue;
        }
        let v = match kind {
            's' => Arg::from(opt_text(b, k, hi as usize, label)?.filter(|s| !s.is_empty())),
            'n' => Arg::from(opt_num(b, k, lo, hi, label)?),
            'i' => Arg::from(opt_num(b, k, lo, hi, label)?.map(|x| x as i64)),
            'd' => Arg::from(opt_date(b, k, label)?),
            'b' => Arg::I(jbool(b, k).unwrap_or(false) as i64),
            _ => {
                let t = txt(b, k).unwrap_or_default();
                if t != "regular" && t != "adhoc" {
                    return Err(bad(format!("{label} không hợp lệ")));
                }
                Arg::S(t)
            }
        };
        out.push((k.to_string(), v));
    }
    Ok(out)
}
const CAT_FIELDS: &[(&str, char, f64, f64, &str)] = &[
    ("code", 's', 0.0, 40.0, "Mã"), ("name", 's', 0.0, 500.0, "Tên công việc"), ("output", 's', 0.0, 1000.0, "Kết quả đầu ra"), ("deadline_text", 's', 0.0, 200.0, "Thời hạn hoàn thành"),
    ("deadline_days", 'i', 0.0, 365.0, "Thời hạn (ngày làm việc)"), ("work_type", 'w', 0.0, 0.0, "Loại công việc"), ("std_points", 'n', 0.0, 1000.0, "Điểm chuẩn"),
    ("difficulty", 'n', 1.0, 1000.0, "Hệ số độ khó (%)"), ("department_id", 'i', 1.0, 1e12, "Phòng áp dụng"), ("position_text", 's', 0.0, 300.0, "Vị trí việc làm áp dụng"),
    ("note", 's', 0.0, 2000.0, "Ghi chú"), ("active", 'b', 0.0, 0.0, "Hiệu lực"), ("sort_order", 'i', -1e9, 1e9, "Thứ tự"),
];
const ITEM_FIELDS: &[(&str, char, f64, f64, &str)] = &[
    ("catalog_id", 'i', 1.0, 1e12, "Danh mục"), ("name", 's', 0.0, 500.0, "Tên công việc"), ("output", 's', 0.0, 1000.0, "Kết quả đầu ra"), ("work_type", 'w', 0.0, 0.0, "Loại công việc"),
    ("std_points", 'n', 0.0, 1000.0, "Điểm chuẩn"), ("difficulty", 'n', 1.0, 1000.0, "Hệ số độ khó (%)"), ("due_date", 'd', 0.0, 0.0, "Thời hạn"), ("done_date", 'd', 0.0, 0.0, "Ngày hoàn thành"),
    ("progress_pct", 'n', 0.0, 100.0, "Tiến độ %"), ("result_pct", 'n', 0.0, 100.0, "Kết quả %"), ("outstanding", 'b', 0.0, 0.0, "Nổi trội"), ("evidence", 's', 0.0, 3000.0, "Minh chứng"),
    ("note", 's', 0.0, 2000.0, "Ghi chú"), ("sort_order", 'i', -1e9, 1e9, "Thứ tự"),
];
fn has(cols: &[(String, Arg)], k: &str) -> bool {
    cols.iter().any(|(n, v)| n == k && !matches!(v, Arg::Null))
}

impl KpiService {
    async fn insert_cols(&self, table: &str, cols: Vec<(String, Arg)>) -> R<i64> {
        let cols: Vec<(String, Arg)> = cols.into_iter().filter(|(_, v)| !matches!(v, Arg::Null)).collect();
        let names: Vec<&str> = cols.iter().map(|c| c.0.as_str()).collect();
        let sql = format!("INSERT INTO {table} ({}) VALUES ({})", names.join(", "), vec!["?"; names.len()].join(", "));
        let args: Vec<Arg> = cols.iter().map(|c| c.1.clone()).collect();
        self.insert_id(&sql, &args).await
    }
    /// `cols` chỉ chứa tên cột lấy từ bảng khai báo cố định ở trên.
    async fn update_cols(&self, table: &str, id: i64, mut cols: Vec<(String, Arg)>) -> R<()> {
        cols.push(("updated_at".into(), Arg::S(now_str())));
        let sets: Vec<String> = cols.iter().map(|c| format!("{} = ?", c.0)).collect();
        let mut args: Vec<Arg> = cols.into_iter().map(|c| c.1).collect();
        args.push(Arg::I(id));
        self.exec(&format!("UPDATE {table} SET {} WHERE id = ?", sets.join(", ")), &args).await?;
        Ok(())
    }

    // ═══ Danh mục chuẩn ═══
    async fn catalog_rows(&self, q: &HashMap<String, String>) -> R<Vec<Value>> {
        let mut wh = vec!["c.deleted_at IS NULL"];
        let mut args = vec![];
        if q.get("active").map(String::as_str) == Some("1") {
            wh.push("c.active = 1");
        }
        if let Some(d) = q_int(q, "dept_id") {
            wh.push("(c.department_id IS NULL OR c.department_id = ?)");
            args.push(Arg::I(d));
        }
        if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
            wh.push("(c.name LIKE ? OR c.output LIKE ? OR c.code LIKE ?)");
            args.extend(std::iter::repeat_n(Arg::S(format!("%{s}%")), 3));
        }
        let rows = self.all(&format!("SELECT c.*, d.name AS department_name FROM kpi_prod_catalog c LEFT JOIN departments d ON d.id = c.department_id WHERE {} ORDER BY c.sort_order, c.department_id IS NOT NULL, d.sort_order, c.name", wh.join(" AND ")), &args).await?;
        Ok(rows.into_iter().map(|mut c| { c["max_points"] = json!(round2(vf(&c, "std_points") * vf(&c, "difficulty") / 100.0)); c }).collect())
    }
    async fn catalog_get(&self, id: i64) -> R<Value> {
        self.one("SELECT * FROM kpi_prod_catalog WHERE id = ? AND deleted_at IS NULL", &a![id]).await?.ok_or_else(|| not_found("Không tìm thấy sản phẩm công việc"))
    }
    async fn catalog_create(&self, u: &User, b: &Value) -> R<Value> {
        let name = req_text(b, "name", 500, "Tên công việc")?;
        let mut cols = clean_fields(b, CAT_FIELDS)?;
        for (k, v) in [("work_type", Arg::S("regular".into())), ("std_points", Arg::F(10.0)), ("difficulty", Arg::F(100.0)), ("active", Arg::I(1))] {
            if !has(&cols, k) {
                cols.retain(|c| c.0 != k);
                cols.push((k.into(), v));
            }
        }
        let t = now_str();
        cols.extend([("created_by".to_string(), Arg::I(u.id)), ("created_at".to_string(), Arg::S(t.clone())), ("updated_at".to_string(), Arg::S(t))]);
        let id = self.insert_cols("kpi_prod_catalog", cols).await?;
        self.audit(u.id, "kpi.product_catalog.create", "kpi_product", id, &format!("Thêm sản phẩm công việc chuẩn: {name}")).await;
        Ok(json!({"id": id}))
    }
    async fn catalog_update(&self, u: &User, id: i64, b: &Value) -> R<Value> {
        let c = self.catalog_get(id).await?;
        if b.get("name").is_some() {
            req_text(b, "name", 500, "Tên công việc")?;
        }
        let cols: Vec<(String, Arg)> = clean_fields(b, CAT_FIELDS)?.into_iter().filter(|(k, v)| !matches!(v, Arg::Null) || !["work_type", "std_points", "difficulty", "active", "name"].contains(&k.as_str())).collect();
        self.update_cols("kpi_prod_catalog", id, cols).await?;
        self.audit(u.id, "kpi.product_catalog.update", "kpi_product", id, &format!("Sửa sản phẩm công việc chuẩn: {}", vs(&c, "name"))).await;
        Ok(json!({"ok": true}))
    }
    async fn catalog_delete(&self, u: &User, id: i64) -> R<Value> {
        let c = self.catalog_get(id).await?;
        self.exec("UPDATE kpi_prod_catalog SET deleted_at = ? WHERE id = ?", &a![now_str(), id]).await?;
        self.audit(u.id, "kpi.product_catalog.delete", "kpi_product", id, &format!("Xóa sản phẩm công việc chuẩn: {}", vs(&c, "name"))).await;
        Ok(json!({"ok": true}))
    }
    /// Nhập danh mục chuẩn từ tệp Excel đã tải lên (sao y `products.js`: dry_run ⇒ chỉ xem trước).
    async fn catalog_import(&self, u: &User, b: &Value) -> R<Value> {
        let fid = opt_int(b, "file_id").filter(|x| *x > 0).ok_or_else(|| bad("Tệp Excel là bắt buộc"))?;
        let dry = jbool(b, "dry_run").unwrap_or(false);
        let f = self
            .one("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &a![fid])
            .await?
            .filter(|f| vi(f, "uploaded_by") == u.id)
            .ok_or_else(|| not_found("Không tìm thấy tệp đã tải lên"))?;
        let bytes = read_upload(&vs(&f, "stored_path")).ok_or_else(|| bad("Không đọc được tệp Excel (.xlsx)"))?;
        let rows = crate::docgen::read_xlsx(&bytes).map_err(|_| bad("Không đọc được tệp Excel (.xlsx)"))?;
        let depts = self.all("SELECT id, name FROM departments WHERE deleted_at IS NULL", &[]).await?;
        let norm = |s: &str| unaccent(s).split_whitespace().collect::<Vec<_>>().join(" ");
        let mut items: Vec<Value> = vec![];
        let mut errors: Vec<String> = vec![];
        for (i, row) in rows.iter().skip(1).enumerate() {
            let cell = |k: usize| row.get(k).map(|s| s.trim().to_string()).unwrap_or_default();
            let (code, name, output, deadline_text, deadline_days, wt, std, diff, dept, pos) =
                (cell(0), cell(1), cell(2), cell(3), cell(4), cell(5), cell(6), cell(7), cell(8), cell(9));
            if name.is_empty() {
                continue;
            }
            let line = i + 2;
            let std_n = if std.is_empty() { Some(10.0) } else { js_num(&std.replace(',', ".")) };
            let diff_n = if diff.is_empty() { Some(100.0) } else { js_num(&diff.replace(',', ".").replace('%', "")) };
            let Some(std_n) = std_n.filter(|x| x.is_finite() && *x >= 0.0) else {
                errors.push(format!("Dòng {line}: điểm chuẩn không hợp lệ"));
                continue;
            };
            let Some(diff_n) = diff_n.filter(|x| x.is_finite() && *x > 0.0) else {
                errors.push(format!("Dòng {line}: hệ số độ khó không hợp lệ"));
                continue;
            };
            let mut dept_id: Option<i64> = None;
            if !dept.is_empty() {
                match depts.iter().find(|x| norm(&vs(x, "name")) == norm(&dept)) {
                    Some(m) => dept_id = Some(vi(m, "id")),
                    None => {
                        errors.push(format!("Dòng {line}: không tìm thấy phòng \"{dept}\""));
                        continue;
                    }
                }
            }
            let work_type = if norm(&wt).contains("dot") { "adhoc" } else { "regular" };
            let difficulty = if diff_n < 10.0 { diff_n * 100.0 } else { diff_n };
            let name500: String = name.chars().take(500).collect();
            let dd: Option<i64> = if !deadline_days.is_empty() && deadline_days.chars().all(|c| c.is_ascii_digit()) { deadline_days.parse().ok() } else { None };
            let blank = |s: String| if s.is_empty() { Value::Null } else { json!(s) };
            items.push(json!({
                "code": blank(code), "name": name500, "output": blank(output), "deadline_text": blank(deadline_text),
                "deadline_days": dd, "work_type": work_type, "std_points": std_n,
                "difficulty": difficulty, "department_id": dept_id, "position_text": blank(pos),
            }));
        }
        if dry || !errors.is_empty() {
            let preview: Vec<Value> = items.iter().take(50).cloned().collect();
            return Ok(json!({"ok": errors.is_empty(), "count": items.len(), "errors": errors, "preview": preview}));
        }
        let t = now_str();
        for it in &items {
            let mut cols: Vec<(String, Arg)> = vec![];
            for k in ["code", "name", "output", "deadline_text", "deadline_days", "work_type", "std_points", "difficulty", "department_id", "position_text"] {
                let v = &it[k];
                let a = match v {
                    Value::Null => continue,
                    Value::String(s) => Arg::S(s.clone()),
                    Value::Number(n) if n.is_i64() => Arg::I(n.as_i64().unwrap()),
                    Value::Number(n) => Arg::F(n.as_f64().unwrap()),
                    _ => continue,
                };
                cols.push((k.to_string(), a));
            }
            cols.push(("active".into(), Arg::I(1)));
            cols.extend([("created_by".to_string(), Arg::I(u.id)), ("created_at".to_string(), Arg::S(t.clone())), ("updated_at".to_string(), Arg::S(t.clone()))]);
            self.insert_cols("kpi_prod_catalog", cols).await?;
        }
        self.audit(u.id, "kpi.product_catalog.import", "kpi_product", 0, &format!("Nhập {} sản phẩm công việc chuẩn từ Excel", items.len())).await;
        Ok(json!({"ok": true, "count": items.len(), "errors": []}))
    }

    // ═══ Bảng của cá nhân theo quý ═══
    async fn get_sheet(&self, id: i64) -> R<Option<Value>> {
        self.one("SELECT s.*, u.full_name, d.name AS department_name FROM kpi_prod_sheets s JOIN users u ON u.id = s.user_id LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = ? AND s.deleted_at IS NULL", &a![id]).await
    }
    async fn calc_sheet(&self, sheet: &Value) -> R<Value> {
        let c = self.config().await["product"].clone();
        let cal = self.calendar().await;
        let items = self.all("SELECT * FROM kpi_prod_items WHERE sheet_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &a![vi(sheet, "id")]).await?;
        let rows = items.into_iter().map(|mut it| {
            let (due, done) = (vs(&it, "due_date").get(..10).unwrap_or("").to_string(), vs(&it, "done_date").get(..10).unwrap_or("").to_string());
            let late = (!due.is_empty() && !done.is_empty()).then(|| if done <= due { 0 } else { Self::working_days_between(&cal, &add_days(&due, 1), &done) });
            it["calc"] = calc_item(&it, &c, late);
            it
        }).collect();
        Ok(summarize(sheet, rows, &c))
    }
    async fn can_view_sheet(&self, u: &User, s: &Value) -> bool {
        vi(s, "user_id") == u.id || Self::can_see_all(u) || self.manages(u, vi(s, "user_id")).await
    }
    async fn can_confirm_sheet(&self, u: &User, s: &Value) -> bool {
        vi(s, "user_id") != u.id && (u.can(PERM_MANAGE) || u.can(PERM_APPROVE) || self.manages(u, vi(s, "user_id")).await)
    }
    async fn can_edit_sheet(&self, u: &User, s: &Value) -> bool {
        vs(s, "status") == "draft" && (vi(s, "user_id") == u.id || (vi(s, "created_by") == u.id && self.manages(u, vi(s, "user_id")).await))
    }
    async fn load_sheet(&self, u: &User, id: i64) -> R<Value> {
        let s = self.get_sheet(id).await?.ok_or_else(|| not_found("Không tìm thấy bảng sản phẩm công việc"))?;
        if !self.can_view_sheet(u, &s).await {
            return Err(forbidden("Bạn không có quyền xem bảng này"));
        }
        Ok(s)
    }
    async fn editable_sheet(&self, u: &User, id: i64) -> R<Value> {
        let s = self.load_sheet(u, id).await?;
        if !self.can_edit_sheet(u, &s).await {
            return Err(forbidden("Bảng đã nộp hoặc bạn không có quyền sửa"));
        }
        Ok(s)
    }
    async fn sheet_list(&self, u: &User, q: &HashMap<String, String>) -> R<(i64, i64, Vec<Value>)> {
        let (year, quarter) = year_quarter(q_int(q, "year"), q_int(q, "quarter"))?;
        let rows = self.all("SELECT s.*, u.full_name, u.sort_order, d.name AS department_name FROM kpi_prod_sheets s JOIN users u ON u.id = s.user_id LEFT JOIN departments d ON d.id = s.department_id \
                             WHERE s.deleted_at IS NULL AND s.year = ? AND s.quarter = ? ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name", &a![year, quarter]).await?;
        let dept = q_int(q, "dept_id");
        let mut out = vec![];
        for s in rows {
            if (dept.is_some() && vopt(&s, "department_id") != dept) || !self.can_view_sheet(u, &s).await {
                continue;
            }
            let c = self.calc_sheet(&s).await?;
            let mut row = json!({});
            for k in ["id", "user_id", "full_name", "department_id", "department_name", "year", "quarter", "status"] {
                row[k] = s[k].clone();
            }
            for k in ["n", "A", "B", "kpi", "bonus", "general", "total", "rank", "exceedCount", "lateCount", "notDone"] {
                row[k] = c[k].clone();
            }
            out.push(row);
        }
        Ok((year, quarter, out))
    }
    async fn sheet_create(&self, u: &User, b: &Value) -> R<Value> {
        let (year, quarter) = year_quarter(opt_int(b, "year"), opt_int(b, "quarter"))?;
        let uid = opt_int(b, "user_id").filter(|x| *x > 0).unwrap_or(u.id);
        if uid != u.id && !u.can(PERM_MANAGE) && !self.manages(u, uid).await {
            return Err(forbidden("Chỉ lập bảng cho mình hoặc nhân sự do mình quản lý"));
        }
        let owner = self.one("SELECT full_name, department_id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &a![uid]).await?.ok_or_else(|| bad("Người dùng không hợp lệ"))?;
        if let Some(e) = self.one("SELECT id FROM kpi_prod_sheets WHERE user_id = ? AND year = ? AND quarter = ? AND deleted_at IS NULL", &a![uid, year, quarter]).await? {
            return Ok(json!({"id": e["id"], "existed": true}));
        }
        let t = now_str();
        let id = self.insert_id("INSERT INTO kpi_prod_sheets (user_id, year, quarter, department_id, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)",
            &a![uid, year, quarter, vopt(&owner, "department_id"), u.id, t.clone(), t]).await?;
        self.audit(u.id, "kpi.product_sheet.create", "kpi_product_sheet", id, &format!("Lập bảng sản phẩm công việc Quý {quarter}/{year} của {}", vs(&owner, "full_name"))).await;
        Ok(json!({"id": id}))
    }
    async fn sheet_detail(&self, u: &User, id: i64) -> R<Value> {
        let s = self.load_sheet(u, id).await?;
        let calc = self.calc_sheet(&s).await?;
        let st = vs(&s, "status");
        let own = vi(&s, "user_id") == u.id;
        let confirm = self.can_confirm_sheet(u, &s).await;
        let edit = self.can_edit_sheet(u, &s).await;
        let labels: Map<String, Value> = RESULT_LABELS.iter().map(|x| (x.0.to_string(), json!(x.1))).collect();
        Ok(json!({"sheet": s, "calc": calc, "statuses": statuses(), "work_types": work_types(), "result_labels": labels,
            "can": {"edit": edit, "submit": st == "draft" && own, "confirm": st == "submitted" && confirm, "reopen": st != "draft" && (confirm || (st == "submitted" && own)),
                    "remove": st == "draft" && (own || u.can(PERM_MANAGE)), "import_tasks": edit},
            "confirmed_by_name": self.name_of(vopt(&s, "confirmed_by")).await}))
    }
    async fn sheet_update(&self, u: &User, id: i64, b: &Value) -> R<Value> {
        self.editable_sheet(u, id).await?;
        let max = self.config().await["product"]["generalMax"].as_f64().unwrap_or(30.0);
        let mut cols = vec![];
        if b.get("general_score").is_some() {
            cols.push(("general_score".to_string(), Arg::from(opt_num(b, "general_score", 0.0, max, "Điểm tiêu chuẩn chung")?)));
        }
        if b.get("note").is_some() {
            cols.push(("note".to_string(), Arg::from(opt_text(b, "note", 4000, "Ghi chú")?)));
        }
        self.update_cols("kpi_prod_sheets", id, cols).await?;
        Ok(json!({"ok": true}))
    }
    /// Trường của một dòng: kiểm mức kết quả, điền từ danh mục chuẩn khi chọn `catalog_id`.
    async fn item_cols(&self, b: &Value, existing: Option<&Value>) -> R<Vec<(String, Arg)>> {
        let cfg = self.config().await["product"].clone();
        let mut cols = clean_fields(b, ITEM_FIELDS)?;
        if let Some(r) = opt_num(b, "result_pct", 0.0, 100.0, "Kết quả %")? {
            let levels: Vec<f64> = cfg["resultLevels"].as_array().map(|a| a.iter().filter_map(|x| x.as_f64()).collect()).unwrap_or_default();
            if !levels.contains(&r) {
                return Err(bad(format!("Kết quả % chỉ nhận các mức {}", levels.iter().map(|x| fmt_num(*x)).collect::<Vec<_>>().join(", "))));
            }
        }
        // Không cho ghi NULL vào cột bắt buộc
        cols.retain(|(k, v)| !matches!(v, Arg::Null) || !["name", "work_type", "std_points", "difficulty", "sort_order"].contains(&k.as_str()));
        let cid = opt_int(b, "catalog_id").filter(|x| *x > 0);
        if let Some(cid) = cid {
            let cat = self.one("SELECT * FROM kpi_prod_catalog WHERE id = ? AND deleted_at IS NULL", &a![cid]).await?.ok_or_else(|| not_found("Không tìm thấy sản phẩm trong danh mục chuẩn"))?;
            let had = |k: &str| existing.map(|e| !vs(e, k).is_empty()).unwrap_or(false);
            if !has(&cols, "name") && !had("name") {
                cols.push(("name".into(), Arg::S(vs(&cat, "name").into())));
            }
            if b.get("output").is_none() && !had("output") && !vs(&cat, "output").is_empty() {
                cols.push(("output".into(), Arg::S(vs(&cat, "output").into())));
            }
            if existing.is_none() {
                for k in ["work_type", "std_points", "difficulty"] {
                    if b.get(k).is_none() {
                        cols.push((k.into(), if k == "work_type" { Arg::S(vs(&cat, k).into()) } else { Arg::F(vf(&cat, k)) }));
                    }
                }
            }
        }
        if existing.is_none() {
            if !has(&cols, "name") {
                return Err(bad("Cần nhập tên công việc hoặc chọn từ danh mục chuẩn"));
            }
            for (k, v) in [("work_type", Arg::S("regular".into())), ("std_points", Arg::F(cfg["defaultStdPoints"].as_f64().unwrap_or(10.0))), ("difficulty", Arg::F(cfg["defaultDifficulty"].as_f64().unwrap_or(100.0)))] {
                if !has(&cols, k) {
                    cols.push((k.into(), v));
                }
            }
        }
        Ok(cols)
    }
    async fn touch_sheet(&self, id: i64) -> R<()> {
        self.exec("UPDATE kpi_prod_sheets SET updated_at = ? WHERE id = ?", &a![now_str(), id]).await?;
        Ok(())
    }
    async fn next_order(&self, sid: i64) -> R<i64> {
        Ok(self.val("SELECT COALESCE(MAX(sort_order), 0) FROM kpi_prod_items WHERE sheet_id = ?", &a![sid]).await? + 1)
    }
    async fn item_create(&self, u: &User, sid: i64, b: &Value) -> R<Value> {
        self.editable_sheet(u, sid).await?;
        let mut cols = self.item_cols(b, None).await?;
        if !has(&cols, "sort_order") {
            cols.push(("sort_order".into(), Arg::I(self.next_order(sid).await?)));
        }
        let t = now_str();
        cols.extend([("sheet_id".to_string(), Arg::I(sid)), ("created_by".to_string(), Arg::I(u.id)), ("created_at".to_string(), Arg::S(t.clone())), ("updated_at".to_string(), Arg::S(t))]);
        let id = self.insert_cols("kpi_prod_items", cols).await?;
        self.touch_sheet(sid).await?;
        Ok(json!({"id": id}))
    }
    /// Sửa (b = Some) hoặc xóa (b = None) một dòng của bảng đang lập.
    async fn item_change(&self, u: &User, sid: i64, iid: i64, b: Option<&Value>) -> R<Value> {
        self.load_sheet(u, sid).await?;
        let it = self.one("SELECT * FROM kpi_prod_items WHERE id = ? AND sheet_id = ? AND deleted_at IS NULL", &a![iid, sid]).await?.ok_or_else(|| not_found("Không tìm thấy dòng công việc"))?;
        self.editable_sheet(u, sid).await?;
        match b {
            Some(b) => {
                let cols = self.item_cols(b, Some(&it)).await?;
                self.update_cols("kpi_prod_items", iid, cols).await?;
            }
            None => {
                self.exec("UPDATE kpi_prod_items SET deleted_at = ? WHERE id = ?", &a![now_str(), iid]).await?;
            }
        }
        self.touch_sheet(sid).await?;
        Ok(json!({"ok": true}))
    }
    /// Lấy công việc có hạn trong quý (module Công việc) vào bảng.
    async fn import_tasks(&self, u: &User, sid: i64) -> R<Value> {
        let s = self.editable_sheet(u, sid).await?;
        let (from, to) = quarter_range(vi(&s, "year"), vi(&s, "quarter"));
        let cfg = self.config().await["product"].clone();
        let tasks = self.all("SELECT id, title, status, due_date, completed_at, quality, expected_output FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' AND parent_id IS NULL \
                              AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ? ORDER BY due_date", &a![vi(&s, "user_id"), from, to]).await
            .map_err(|_| bad("Module Công việc chưa sẵn sàng"))?;
        let have: HashSet<i64> = self.all("SELECT task_id FROM kpi_prod_items WHERE sheet_id = ? AND deleted_at IS NULL AND task_id IS NOT NULL", &a![sid]).await?.iter().map(|x| vi(x, "task_id")).collect();
        let (t, mut n, mut order) = (now_str(), 0, self.next_order(sid).await?);
        for tk in tasks.iter().filter(|tk| !have.contains(&vi(tk, "id"))) {
            let fin = vs(tk, "status") == "done";
            let done = fin.then(|| vs(tk, "completed_at").get(..10).unwrap_or("").to_string()).filter(|s| !s.is_empty());
            let result = fin.then(|| if vs(tk, "quality") == "khong_dat" { 0.0 } else { 100.0 });
            self.exec("INSERT INTO kpi_prod_items (sheet_id, task_id, name, output, work_type, std_points, difficulty, due_date, done_date, result_pct, outstanding, note, sort_order, created_by, created_at, updated_at) \
                       VALUES (?, ?, ?, ?, 'regular', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
                &a![sid, vi(tk, "id"), vs(tk, "title").chars().take(500).collect::<String>(), tk["expected_output"].as_str().map(String::from), cfg["defaultStdPoints"].as_f64().unwrap_or(10.0),
                    cfg["defaultDifficulty"].as_f64().unwrap_or(100.0), vs(tk, "due_date").get(..10).unwrap_or("").to_string(), done, result, (!fin).then(|| "Công việc chưa hoàn thành".to_string()), order, u.id, t.clone(), t.clone()]).await?;
            n += 1;
            order += 1;
        }
        self.audit(u.id, "kpi.product_sheet.import_tasks", "kpi_product_sheet", sid, &format!("Lấy {n} công việc vào bảng sản phẩm Quý {}/{}", vi(&s, "quarter"), vi(&s, "year"))).await;
        Ok(json!({"added": n, "total": tasks.len()}))
    }
    /// submit | confirm | reopen | delete. Trả tên sự kiện.
    async fn sheet_step(&self, u: &User, id: i64, step: &str, b: &Value) -> R<&'static str> {
        let s = self.load_sheet(u, id).await?;
        let (t, st, owner) = (now_str(), vs(&s, "status"), vi(&s, "user_id"));
        let label = format!("Quý {}/{}", ROMAN[vi(&s, "quarter").clamp(1, 4) as usize], vi(&s, "year"));
        let link = format!("/kpi/products/{id}");
        let name = vs(&s, "full_name");
        let (event, action, summary) = match step {
            "submit" => {
                if st != "draft" || owner != u.id {
                    return Err(forbidden("Chỉ người lập nộp bảng đang lập"));
                }
                let c = self.calc_sheet(&s).await?;
                if vi(&c, "n") == 0 {
                    return Err(bad("Bảng chưa có công việc nào"));
                }
                let snap = json!({"kpi": c["kpi"], "bonus": c["bonus"], "total": c["total"], "rank": c["rank"]}).to_string();
                self.exec("UPDATE kpi_prod_sheets SET status = 'submitted', submitted_at = ?, return_note = NULL, result_json = ?, updated_at = ? WHERE id = ?", &a![t.clone(), snap, t, id]).await?;
                let to = match self.dept_head_of(owner).await { Some(h) => vec![h], None => self.perm_users(PERM_MANAGE).await };
                self.notify(&to, "kpi.product", &format!("{name} gửi bảng sản phẩm công việc {label}"), "Đề nghị lãnh đạo xác nhận (Phụ lục 4 HD 06-HD/BTCTU).", &link, None, u.id).await;
                ("kpi.product.submitted", "kpi.product_sheet.submit", format!("Nộp bảng sản phẩm công việc {label}"))
            }
            "confirm" => {
                if st != "submitted" || !self.can_confirm_sheet(u, &s).await {
                    return Err(forbidden(&format!("Chỉ lãnh đạo trực tiếp hoặc {} xác nhận bảng đã nộp", platform_core::cau_hinh::phong_hc(&self.db).await)));
                }
                let note = opt_text(b, "note", 2000, "Ghi chú")?;
                let c = self.calc_sheet(&s).await?;
                let snap = json!({"kpi": c["kpi"], "bonus": c["bonus"], "total": c["total"], "rank": c["rank"]}).to_string();
                self.exec("UPDATE kpi_prod_sheets SET status = 'confirmed', confirmed_by = ?, confirmed_at = ?, confirm_note = ?, result_json = ?, updated_at = ? WHERE id = ?", &a![u.id, t.clone(), note, snap, t, id]).await?;
                self.notify(&[owner], "kpi.product", &format!("Bảng sản phẩm công việc {label} đã được xác nhận"), "", &link, None, u.id).await;
                ("kpi.product.confirmed", "kpi.product_sheet.confirm", format!("Xác nhận bảng sản phẩm công việc của {name} {label}"))
            }
            "reopen" => {
                let own = owner == u.id && st == "submitted";
                if st == "draft" || !(own || self.can_confirm_sheet(u, &s).await) {
                    return Err(forbidden("Bạn không có quyền trả lại bảng này"));
                }
                let note = if own { opt_text(b, "note", 2000, "Lý do")?.unwrap_or_default() } else { req_text(b, "note", 2000, "Lý do trả lại")? };
                self.exec("UPDATE kpi_prod_sheets SET status = 'draft', return_note = NULLIF(?, ''), confirmed_by = NULL, confirmed_at = NULL, updated_at = ? WHERE id = ?", &a![note.clone(), t, id]).await?;
                if !own {
                    self.notify(&[owner], "kpi.product", &format!("Bảng sản phẩm công việc {label} được trả lại để bổ sung"), &note, &link, None, u.id).await;
                }
                ("kpi.product.reopened", "kpi.product_sheet.reopen", format!("{} bảng sản phẩm công việc {label} của {name}", if own { "Rút lại" } else { "Trả lại" }))
            }
            _ => {
                if st != "draft" || !(owner == u.id || u.can(PERM_MANAGE)) {
                    return Err(forbidden("Chỉ xóa được bảng đang lập của mình"));
                }
                self.exec("UPDATE kpi_prod_sheets SET deleted_at = ? WHERE id = ?", &a![t, id]).await?;
                ("kpi.product.deleted", "kpi.product_sheet.delete", format!("Xóa bảng sản phẩm công việc {label} của {name}"))
            }
        };
        self.audit(u.id, action, "kpi_product_sheet", id, &summary).await;
        Ok(event)
    }
}

// ═══ HTTP ═══
type Qs = Query<HashMap<String, String>>;
type Body = Option<Json<Value>>;

fn want_xlsx(q: &HashMap<String, String>) -> bool {
    q.get("format").map(String::as_str) == Some("xlsx")
}
use crate::tables_svc::unaccent;
/// Đọc nội dung tệp đính kèm trên đĩa (giống `files.absPath` của Node: tương đối với `UPLOAD_DIR`).
fn read_upload(stored: &str) -> Option<Vec<u8>> {
    if stored.is_empty() || stored.contains("..") {
        return None;
    }
    let dir = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    std::fs::read(std::path::Path::new(&dir).join(stored)).ok()
}
/// Phân tích số kiểu `Number()` của JS (chuỗi đã thay dấu phẩy → chấm trước khi gọi).
fn js_num(s: &str) -> Option<f64> {
    s.trim().parse::<f64>().ok()
}
async fn catalog_list(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let rows = s.catalog_rows(&q).await.map_err(into_resp)?;
    if !want_xlsx(&q) {
        return ok(json!({"rows": rows, "work_types": work_types(), "can_manage": u.can(PERM_MANAGE)}));
    }
    let head = ["TT", "Mã", "Tên công việc", "Kết quả đầu ra", "Thời hạn hoàn thành", "Thời hạn (ngày làm việc)", "Loại công việc", "Điểm chuẩn", "Hệ số độ khó (%)", "Điểm quy đổi tối đa", "Phòng áp dụng", "Vị trí việc làm", "Ghi chú"];
    let data = rows.iter().enumerate().map(|(i, c)| {
        let mut r = vec![json!(i + 1)];
        r.extend(["code", "name", "output", "deadline_text", "deadline_days"].iter().map(|k| c[*k].clone()));
        r.push(json!(work_type_label(vs(c, "work_type"))));
        r.extend(["std_points", "difficulty", "max_points", "department_name", "position_text", "note"].iter().map(|k| c[*k].clone()));
        r
    }).collect();
    Ok(xlsx("danh-muc-san-pham-cong-viec-chuan.xlsx", &[Sheet { name: "Danh mục chuẩn".into(), head: head.map(String::from).to_vec(), rows: data }]))
}
async fn catalog_template(AuthUser(_u): AuthUser) -> Response {
    let head = ["Mã", "Tên công việc", "Kết quả đầu ra", "Thời hạn hoàn thành", "Thời hạn (ngày làm việc)", "Loại công việc (Thường xuyên/Đột xuất)", "Điểm chuẩn", "Hệ số độ khó (%)", "Phòng áp dụng (để trống: toàn Ban)", "Vị trí việc làm"];
    let row = vec![json!("HCTH-01"), json!("Tham mưu soạn thảo văn bản hành chính"), json!("Dự thảo văn bản trình ký"), json!("Theo thời hạn giao"), json!(3), json!("Thường xuyên"), json!(10), json!(100), Value::Null, Value::Null];
    xlsx("mau-nhap-danh-muc-san-pham-chuan.xlsx", &[Sheet { name: "Danh mục chuẩn".into(), head: head.map(String::from).to_vec(), rows: vec![row] }])
}
async fn catalog_create(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.catalog_create(&u, &body(b)).await;
    done(&st, "kpi.catalog.created", "kpi_product", 0, u.id, r)
}
async fn catalog_import(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    j(s.catalog_import(&u, &body(b)).await)
}
async fn catalog_update(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.catalog_update(&u, id, &body(b)).await;
    done(&st, "kpi.catalog.updated", "kpi_product", id, u.id, r)
}
async fn catalog_delete(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(&u, &[PERM_MANAGE])?;
    let r = s.catalog_delete(&u, id).await;
    done(&st, "kpi.catalog.deleted", "kpi_product", id, u.id, r)
}
async fn sheets_list(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let (year, quarter, list) = s.sheet_list(&u, &q).await.map_err(into_resp)?;
    if want_xlsx(&q) {
        s.audit(u.id, "kpi.product_sheet.export_list", "kpi", 0, &format!("Xuất tổng hợp bảng sản phẩm công việc Quý {quarter}/{year}")).await;
        let head = ["STT", "Họ và tên", "Phòng", "Số nhiệm vụ", "Tổng điểm quy đổi tối đa (A)", "Tổng điểm quy đổi thực tế (B)", "KPI (tối đa 70)", "Điểm thưởng", "Tiêu chuẩn chung (30)", "Tổng điểm",
            "Số nhiệm vụ vượt yêu cầu", "Số nhiệm vụ chậm tiến độ", "Mức xếp loại tham khảo", "Trạng thái"];
        let rows = list.iter().enumerate().map(|(i, x)| {
            let mut r = vec![json!(i + 1)];
            r.extend(["full_name", "department_name", "n", "A", "B", "kpi", "bonus", "general", "total", "exceedCount", "lateCount"].iter().map(|k| x[*k].clone()));
            r.push(json!(rank_label(vs(x, "rank"))));
            r.push(json!(sheet_status(vs(x, "status"))));
            r
        }).collect();
        return Ok(xlsx(&format!("tong-hop-san-pham-cong-viec-quy-{quarter}-{year}.xlsx"), &[Sheet { name: "Tổng hợp".into(), head: head.map(String::from).to_vec(), rows }]));
    }
    let mine = s.one("SELECT id FROM kpi_prod_sheets WHERE user_id = ? AND year = ? AND quarter = ? AND deleted_at IS NULL", &a![u.id, year, quarter]).await.map_err(into_resp)?;
    ok(json!({"year": year, "quarter": quarter, "rows": list, "mine": mine.map(|m| m["id"].clone()), "statuses": statuses(), "can": {"viewAll": KpiService::can_see_all(&u), "manager": !u.managed_dept_ids.is_empty()}}))
}
async fn sheet_create(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.sheet_create(&u, &body(b)).await;
    done(&st, "kpi.product.created", "kpi_product_sheet", 0, u.id, r)
}
async fn sheet_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Qs) -> Out {
    let d = s.sheet_detail(&u, id).await.map_err(into_resp)?;
    if !want_xlsx(&q) {
        return ok(d);
    }
    let (sh, calc) = (&d["sheet"], &d["calc"]);
    let head = ["(1) Stt", "(2) Tên công việc", "(3) Điểm chuẩn", "(4) Hệ số độ khó (%)", "(5) Điểm quy đổi tối đa", "(6) Tiến độ %", "(7) Kết quả %", "(8) Điểm thực hiện", "(9) Điểm quy đổi thực tế", "(10) Vượt yêu cầu",
        "Kết quả đầu ra", "Thời hạn", "Ngày hoàn thành", "Số ngày chậm", "Loại công việc", "Đề xuất điểm thưởng", "Minh chứng"];
    let rows = calc["items"].as_array().cloned().unwrap_or_default().iter().enumerate().map(|(i, it)| {
        let c = &it["calc"];
        vec![json!(i + 1), it["name"].clone(), it["std_points"].clone(), it["difficulty"].clone(), c["maxPts"].clone(), c["progress"].clone(), it["result_pct"].clone(), c["exec"].clone(), c["actual"].clone(),
             json!(if c["exceed"].as_bool().unwrap_or(false) { "X" } else { "" }), it["output"].clone(), it["due_date"].clone(), it["done_date"].clone(), c["late"].clone(), json!(work_type_label(vs(it, "work_type"))),
             if vi(it, "outstanding") != 0 { c["bonus"].clone() } else { Value::Null }, it["evidence"].clone()]
    }).collect();
    let tot = [("Tổng điểm quy đổi tối đa (A)", "A"), ("Tổng điểm quy đổi thực tế (B)", "B"), ("KPI = B / A × hệ số tối đa", "kpi"), ("Tổng số nhiệm vụ thực hiện trong quý", "n"),
        ("Tổng số nhiệm vụ vượt tiến độ, chất lượng", "exceedCount"), ("Tổng số điểm thưởng được đề xuất", "bonus"), ("Tiêu chuẩn chung", "general"), ("Tổng điểm", "total"), ("Mức xếp loại tham khảo", "rankLabel")]
        .iter().map(|(n, k)| vec![json!(n), calc[*k].clone()]).collect();
    s.audit(u.id, "kpi.product_sheet.export", "kpi_product_sheet", id, &format!("Xuất bảng sản phẩm công việc Quý {}/{} của {}", vi(sh, "quarter"), vi(sh, "year"), vs(sh, "full_name"))).await;
    Ok(xlsx(&format!("bang-san-pham-cong-viec-{}-{}-{}.xlsx", vi(sh, "quarter"), vi(sh, "year"), vi(sh, "user_id")),
        &[Sheet { name: "Phụ lục 4".into(), head: head.map(String::from).to_vec(), rows }, Sheet { name: "Tổng hợp".into(), head: vec!["Chỉ tiêu".into(), "Giá trị".into()], rows: tot }]))
}
async fn sheet_update(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.sheet_update(&u, id, &body(b)).await;
    done(&st, "kpi.product.updated", "kpi_product_sheet", id, u.id, r)
}
async fn item_create(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.item_create(&u, id, &body(b)).await;
    done(&st, "kpi.product.updated", "kpi_product_sheet", id, u.id, r)
}
async fn item_update(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(i64, i64)>, h: HeaderMap, b: Body) -> Out {
    guard_csrf(&h)?;
    let r = s.item_change(&u, id, iid, Some(&body(b))).await;
    done(&st, "kpi.product.updated", "kpi_product_sheet", id, u.id, r)
}
async fn item_delete(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let r = s.item_change(&u, id, iid, None).await;
    done(&st, "kpi.product.updated", "kpi_product_sheet", id, u.id, r)
}
async fn import_tasks(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let r = s.import_tasks(&u, id).await;
    done(&st, "kpi.product.updated", "kpi_product_sheet", id, u.id, r)
}
async fn step(st: AppState, s: KpiService, u: User, id: i64, h: HeaderMap, b: Body, which: &'static str) -> Out {
    guard_csrf(&h)?;
    let ev = s.sheet_step(&u, id, which, &body(b)).await.map_err(into_resp)?;
    done(&st, ev, "kpi_product_sheet", id, u.id, Ok(json!({"ok": true})))
}
macro_rules! step_handler {
    ($name:ident, $which:literal) => {
        async fn $name(State(st): State<AppState>, Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
            step(st, s, u, id, h, b, $which).await
        }
    };
}
step_handler!(sheet_submit, "submit");
step_handler!(sheet_confirm, "confirm");
step_handler!(sheet_reopen, "reopen");
step_handler!(sheet_delete, "delete");

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/kpi/products/catalog", get(catalog_list).post(catalog_create))
        .route("/api/kpi/products/catalog/template", get(catalog_template))
        .route("/api/kpi/products/catalog/import", post(catalog_import))
        .route("/api/kpi/products/catalog/{id}", put(catalog_update).delete(catalog_delete))
        .route("/api/kpi/products/sheets", get(sheets_list).post(sheet_create))
        .route("/api/kpi/products/sheets/{id}", get(sheet_get).put(sheet_update).delete(sheet_delete))
        .route("/api/kpi/products/sheets/{id}/items", post(item_create))
        .route("/api/kpi/products/sheets/{id}/items/{iid}", put(item_update).delete(item_delete))
        .route("/api/kpi/products/sheets/{id}/import-tasks", post(import_tasks))
        .route("/api/kpi/products/sheets/{id}/submit", post(sheet_submit))
        .route("/api/kpi/products/sheets/{id}/confirm", post(sheet_confirm))
        .route("/api/kpi/products/sheets/{id}/reopen", post(sheet_reopen))
}
