//! meetings::extra — thống kê họp (+xlsx), mẫu văn bản (danh sách/xóa), dữ liệu in, xuất kết quả biểu quyết,
//! gửi thông báo kết luận. Port từ `server/modules/meetings/ext.js`.
//! Xuất Word (GET /{id}/docx) đã port native bằng engine docx dùng chung (`crate::docx_template`).
//! Tải mẫu .docx lên (POST /templates) đã port native: trích placeholder bằng `crate::requests::docx::placeholders`.
//! VẪN Ở NODE: gửi thư khách mời (POST /{id}/guests/send, `email_guests` khi gửi kết luận — cần SMTP).

use platform_core::cau_hinh;
use super::*;
use crate::goals::row_json;
use axum::routing::delete;
use sqlx::Row;

const DOC_TYPES: &[(&str, &str)] = &[("invite", "Giấy mời"), ("minutes", "Biên bản cuộc họp"), ("notice", "Thông báo kết luận")];
const ATTENDANCE: &[(&str, &str)] = &[("present", "Có mặt"), ("late", "Đến muộn"), ("absent", "Vắng")];
const PLACEHOLDERS: &[&str] = &[
    "co_quan_chu_quan", "ten_co_quan", "so_ky_hieu", "dia_danh_ngay", "ten_loai", "trich_yeu", "tieu_de", "loai_cuoc_hop", "thu", "ngay", "thoi_gian",
    "gio_bat_dau", "gio_ket_thuc", "dia_diem", "chu_tri", "chuc_vu_chu_tri", "thu_ky", "thanh_phan", "khach_moi", "noi_dung", "bien_ban", "thong_bao",
    "so_co_mat", "vang_mat", "tl", "chuc_vu_ky", "nguoi_ky", "noi_nhan", "#chuong_trinh: stt, noi_dung, nguoi_trinh_bay, thoi_luong",
    "#ket_luan: stt, noi_dung, nguoi_thuc_hien, thoi_han", "#thanh_vien: stt, ho_ten, chuc_vu, phong, diem_danh", "#khach: stt, ho_ten, don_vi, chuc_vu",
];

fn object(t: &[(&str, &str)]) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
fn label(t: &[(&str, &'static str)], k: &str) -> Option<&'static str> {
    t.iter().find(|x| x.0 == k).map(|x| x.1)
}
/// Số làm tròn 1 chữ số, ghi như JS (2 chứ không phải 2.0).
fn num(x: f64) -> Value {
    let r = (x * 10.0).round() / 10.0;
    if r.fract() == 0.0 { json!(r as i64) } else { json!(r) }
}
fn hours(a: &str, b: &str) -> f64 {
    let p = |s: &str| {
        let d = Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()?;
        let n = |r: std::ops::Range<usize>| s.get(r).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
        Some(d.to_julian_day() as i64 * 86400 + n(11..13) * 3600 + n(14..16) * 60 + n(17..19))
    };
    match (p(a), p(b)) {
        (Some(a), Some(b)) => ((b - a) as f64 / 3600.0).max(0.0),
        _ => 0.0,
    }
}
fn s(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
fn i(v: &Value) -> i64 {
    v.as_i64().unwrap_or(0)
}
/// Mảng id (số nguyên do CSDL trả về) ghép thẳng vào `IN (...)`.
fn in_list(ids: &[i64]) -> String {
    if ids.is_empty() { "NULL".into() } else { ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",") }
}
async fn rows(db: &SqlitePool, sql: String, binds: &[&str]) -> Result<Vec<Value>, sqlx::Error> {
    let mut qr = sqlx::query(sqlx::AssertSqlSafe(sql));
    for b in binds {
        qr = qr.bind(b.to_string());
    }
    Ok(qr.fetch_all(db).await?.iter().map(row_json).collect())
}

// ── Xlsx nhiều sheet ─────────────────────────────────────────────────────────────────────────
struct Sheet {
    name: &'static str,
    headers: Vec<&'static str>,
    rows: Vec<Vec<Value>>,
}
fn xlsx(filename: &str, sheets: &[Sheet]) -> Out {
    use rust_xlsxwriter::{Format, Workbook};
    let build = || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        let mut wb = Workbook::new();
        let bold = Format::new().set_bold();
        for sh in sheets {
            let ws = wb.add_worksheet();
            ws.set_name(sh.name)?;
            for (c, h) in sh.headers.iter().enumerate() {
                ws.write_with_format(0, c as u16, *h, &bold)?;
                ws.set_column_width(c as u16, 24)?;
            }
            for (r, row) in sh.rows.iter().enumerate() {
                for (c, v) in row.iter().enumerate() {
                    match v {
                        Value::Number(n) => ws.write_number(r as u32 + 1, c as u16, n.as_f64().unwrap_or(0.0))?,
                        Value::String(t) => ws.write_string(r as u32 + 1, c as u16, t)?,
                        _ => continue,
                    };
                }
            }
        }
        wb.save_to_buffer()
    };
    let buf = build().map_err(|x| {
        tracing::error!("meetings: lỗi xuất Excel: {x}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi xuất Excel")
    })?;
    let name: String = filename.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{name}")),
        ],
        buf,
    )
        .into_response())
}

/// Khóa so sánh theo bảng chữ cái tiếng Việt (như `localeCompare(…, 'vi')`): chữ cái trước, dấu thanh sau.
fn vi_key(name: &str) -> (Vec<u32>, Vec<u8>) {
    // Mỗi nhóm: 6 thanh theo thứ tự ngang, huyền, hỏi, ngã, sắc, nặng.
    const VOWELS: [&str; 12] = ["aàảãáạ", "ăằẳẵắặ", "âầẩẫấậ", "eèẻẽéẹ", "êềểễếệ", "iìỉĩíị", "oòỏõóọ", "ôồổỗốộ", "ơờởỡớợ", "uùủũúụ", "ưừửữứự", "yỳỷỹýỵ"];
    const ORDER: &str = " 0123456789aăâbcdđeêfghijklmnoôơpqrstuưvwxyz";
    let (mut letters, mut tones) = (vec![], vec![]);
    for c in name.to_lowercase().chars() {
        let (base, tone) = VOWELS
            .iter()
            .find_map(|g| g.chars().position(|x| x == c).map(|p| (g.chars().next().unwrap_or(c), p as u8)))
            .unwrap_or((c, 0));
        letters.push(ORDER.chars().position(|x| x == base).map_or(1000 + base as u32, |p| p as u32));
        tones.push(tone);
    }
    (letters, tones)
}

// ── Thống kê ─────────────────────────────────────────────────────────────────────────────────
#[derive(serde::Deserialize)]
struct StatsQ {
    from: Option<String>,
    to: Option<String>,
    dept_id: Option<String>,
    kind: Option<String>,
    format: Option<String>,
}
#[derive(Default, Clone)]
struct Tally {
    id: Option<i64>,
    name: String,
    dept_id: Option<i64>,
    dept_name: Option<String>,
    people: i64,
    declined: i64,
    // invited, checked, present, late, absent_excused, absent_unexcused
    n: [i64; 6],
}
const FIELDS: [&str; 6] = ["invited", "checked", "present", "late", "absent_excused", "absent_unexcused"];
fn rate(n: &[i64; 6]) -> Value {
    if n[1] > 0 { num((n[2] + n[3]) as f64 / n[1] as f64 * 100.0) } else { Value::Null }
}

async fn compute_stats(svc: &MeetingService, u: &User, p: &StatsQ) -> Result<Value, Response> {
    let all = u.can(PERM_VIEW_ALL) || u.can(PERM_STATS);
    if !all && u.managed_dept_ids.is_empty() {
        let phong = cau_hinh::phong_hc(&svc.db).await;
        return Err(into_resp(forbidden(&format!("Thống kê họp dành cho lãnh đạo Ban, {phong} và trưởng phòng"))));
    }
    let today = today_str();
    let day = |v: &Option<String>| {
        v.clone().filter(|x| x.len() == 10 && x.bytes().enumerate().all(|(k, c)| if k == 4 || k == 7 { c == b'-' } else { c.is_ascii_digit() }))
    };
    let from = day(&p.from).unwrap_or_else(|| format!("{}-01-01", &today[..4]));
    let to = day(&p.to).unwrap_or(today);
    if to < from {
        return Err(into_resp(bad("Khoảng thời gian không hợp lệ")));
    }
    let mut depts: Option<Vec<i64>> = (!all).then(|| u.managed_dept_ids.clone());
    let dept_id = p.dept_id.as_ref().and_then(|x| x.parse::<i64>().ok()).filter(|n| *n != 0);
    if let Some(d) = dept_id {
        if depts.as_ref().map_or(false, |l| !l.contains(&d)) {
            return Err(into_resp(forbidden("Bạn chỉ xem được thống kê của phòng mình phụ trách")));
        }
        depts = Some(vec![d]);
    }
    let kind = p.kind.clone().filter(|k| KINDS.iter().any(|x| x.0 == k));
    let mut sql = "SELECT m.id, m.title, m.kind, m.start_at, m.end_at, m.department_id FROM mt_meetings m WHERE m.deleted_at IS NULL \
                   AND m.status <> 'cancelled' AND substr(m.start_at, 1, 10) BETWEEN ? AND ?"
        .to_string();
    let mut binds: Vec<&str> = vec![&from, &to];
    if let Some(k) = &kind {
        sql.push_str(" AND m.kind = ?");
        binds.push(k);
    }
    if let Some(d) = &depts {
        let ph = in_list(d);
        sql.push_str(&format!(
            " AND (m.department_id IN ({ph}) OR EXISTS (SELECT 1 FROM mt_members x JOIN users xu ON xu.id = x.user_id WHERE x.meeting_id = m.id AND xu.department_id IN ({ph})))"
        ));
    }
    sql.push_str(" ORDER BY m.start_at");
    let meetings = q(rows(&svc.db, sql, &binds).await)?;
    let mids: Vec<i64> = meetings.iter().map(|m| i(&m["id"])).collect();
    let h = |m: &Value| hours(s(&m["start_at"]), s(&m["end_at"]));
    let total: f64 = meetings.iter().map(h).sum();
    let total = (total * 10.0).round() / 10.0;
    let by_kind: Vec<Value> = KINDS
        .iter()
        .filter_map(|(k, name)| {
            let l: Vec<&Value> = meetings.iter().filter(|m| m["kind"] == *k).collect();
            (!l.is_empty()).then(|| json!({"kind": k, "label": name, "count": l.len(), "hours": num(l.iter().map(|m| h(m)).sum())}))
        })
        .collect();
    let mut months: std::collections::BTreeMap<String, (i64, f64)> = Default::default();
    for m in &meetings {
        let e = months.entry(s(&m["start_at"]).chars().take(7).collect()).or_default();
        e.0 += 1;
        e.1 = ((e.1 + h(m)) * 10.0).round() / 10.0;
    }
    let by_month: Vec<Value> = months.iter().map(|(k, v)| json!({"month": k, "count": v.0, "hours": num(v.1)})).collect();

    let mut members = q(rows(
        &svc.db,
        format!(
            "SELECT x.user_id, x.meeting_id, x.response, x.attendance, x.late_minutes, x.excused, us.full_name, us.department_id, d.name AS department_name \
             FROM mt_members x JOIN users us ON us.id = x.user_id LEFT JOIN departments d ON d.id = us.department_id WHERE x.meeting_id IN ({})",
            in_list(&mids)
        ),
        &[],
    )
    .await)?;
    if let Some(d) = &depts {
        members.retain(|x| x["department_id"].as_i64().map_or(false, |id| d.contains(&id)));
    }
    let checked: BTreeSet<i64> = members.iter().filter(|x| !s(&x["attendance"]).is_empty()).map(|x| i(&x["meeting_id"])).collect();
    let mut order: Vec<i64> = vec![];
    let mut per: HashMap<i64, Tally> = HashMap::new();
    for x in &members {
        let uid = i(&x["user_id"]);
        let r = per.entry(uid).or_insert_with(|| {
            order.push(uid);
            Tally { id: Some(uid), name: s(&x["full_name"]).into(), dept_id: x["department_id"].as_i64(), dept_name: x["department_name"].as_str().map(str::to_string), ..Default::default() }
        });
        r.n[0] += 1;
        if x["response"] == "decline" {
            r.declined += 1;
        }
        let att = s(&x["attendance"]);
        if !checked.contains(&i(&x["meeting_id"])) || att.is_empty() {
            continue;
        }
        r.n[1] += 1;
        match att {
            "present" => r.n[2] += 1,
            "late" => r.n[3] += 1,
            "absent" if i(&x["excused"]) != 0 => r.n[4] += 1,
            "absent" => r.n[5] += 1,
            _ => {}
        }
    }
    let mut people: Vec<Tally> = order.iter().filter_map(|k| per.remove(k)).collect();
    let key = |t: &Tally| if t.n[1] > 0 { ((t.n[2] + t.n[3]) as f64 / t.n[1] as f64 * 1000.0).round() as i64 } else { 1010 };
    people.sort_by(|a, b| key(a).cmp(&key(b)).then_with(|| vi_key(&a.name).cmp(&vi_key(&b.name))));
    let mut deps: Vec<Tally> = vec![];
    for r in &people {
        let k = r.dept_id.unwrap_or(0);
        let idx = match deps.iter().position(|d| d.dept_id.unwrap_or(0) == k) {
            Some(x) => x,
            None => {
                deps.push(Tally { dept_id: r.dept_id, dept_name: Some(r.dept_name.clone().unwrap_or_else(|| "Chưa phân phòng".into())), ..Default::default() });
                deps.len() - 1
            }
        };
        deps[idx].people += 1;
        for f in 0..6 {
            deps[idx].n[f] += r.n[f];
        }
    }
    deps.sort_by_key(|d| vi_key(d.dept_name.as_deref().unwrap_or_default()));
    let tally = |t: &Tally, mut o: Map<String, Value>| {
        for (k, f) in FIELDS.iter().enumerate() {
            o.insert((*f).into(), json!(t.n[k]));
        }
        o.insert("department_id".into(), json!(t.dept_id));
        o.insert("department_name".into(), json!(t.dept_name));
        o.insert("rate".into(), rate(&t.n));
        Value::Object(o)
    };
    let mut overall = [0i64; 6];
    for r in &people {
        for f in 0..6 {
            overall[f] += r.n[f];
        }
    }
    let people_json: Vec<Value> = people
        .iter()
        .map(|t| {
            let mut o = Map::new();
            o.insert("user_id".into(), json!(t.id));
            o.insert("full_name".into(), json!(t.name));
            o.insert("declined".into(), json!(t.declined));
            tally(t, o)
        })
        .collect();
    let dept_json: Vec<Value> = deps
        .iter()
        .map(|t| {
            let mut o = Map::new();
            o.insert("people".into(), json!(t.people));
            tally(t, o)
        })
        .collect();

    // Việc sau họp (công việc tạo từ kết luận)
    let has_tasks: bool = q(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").fetch_one(&svc.db).await)? > 0;
    let mut tasks = vec![];
    if has_tasks && !mids.is_empty() {
        tasks = q(rows(
            &svc.db,
            format!(
                "SELECT t.id, t.title, t.status, t.due_date, t.completed_at, t.assignee_id, us.full_name AS assignee_name, us.department_id, \
                 t.source_id AS meeting_id, m.title AS meeting_title, t.created_by AS _by FROM tasks t LEFT JOIN users us ON us.id = t.assignee_id \
                 JOIN mt_meetings m ON m.id = t.source_id WHERE t.deleted_at IS NULL AND t.source_type = 'meeting' AND t.source_id IN ({})",
                in_list(&mids)
            ),
            &[],
        )
        .await)?;
        if let Some(d) = &depts {
            tasks.retain(|x| x["department_id"].as_i64().map_or(false, |id| d.contains(&id)));
        }
    }
    let now = now_str();
    for x in &mut tasks {
        let due = Some(s(&x["due_date"])).filter(|d| !d.is_empty()).map(|d| if d.len() <= 10 { format!("{d} 23:59:59") } else { d.to_string() });
        let st = s(&x["status"]).to_string();
        let overdue = st != "done" && st != "cancelled" && due.as_ref().map_or(false, |d| *d < now);
        let on_time = st == "done" && due.as_ref().map_or(true, |d| x["completed_at"].as_str().map_or(false, |c| c <= d.as_str()));
        x["overdue"] = json!(overdue);
        x["on_time"] = json!(on_time);
    }
    let count = |f: &dyn Fn(&Value) -> bool| tasks.iter().filter(|x| f(x)).count();
    let mut late: Vec<Value> = tasks.iter().filter(|x| x["overdue"] == true).cloned().collect();
    late.sort_by(|a, b| s(&a["due_date"]).cmp(s(&b["due_date"])));
    late.truncate(50);
    let mut seen: HashMap<i64, bool> = HashMap::new();
    for x in &mut late {
        // Tên cuộc họp chỉ hiện với người được xem cuộc họp đó (thống kê theo phòng / quyền meetings.stats
        // không mặc nhiên xem được họp kín) — khớp Node `stats`.
        let mid = i(&x["meeting_id"]);
        let can = match seen.get(&mid) {
            Some(v) => *v,
            None => {
                let v = match q(svc.get(mid).await)? {
                    Some(m) => q(svc.can_view(u, &m).await)?,
                    None => false,
                };
                seen.insert(mid, v);
                v
            }
        };
        if !can {
            x["meeting_title"] = json!("Cuộc họp (không có quyền xem)");
        }
        // Tiêu đề việc chỉ hiện cho người giao/nhận, người cùng quản lý phòng hoặc quản trị.
        let see = u.is_admin
            || x["assignee_id"].as_i64() == Some(u.id)
            || x["_by"].as_i64() == Some(u.id)
            || x["department_id"].as_i64().map_or(false, |d| u.managed_dept_ids.contains(&d));
        if !see {
            x["title"] = json!("Công việc (không có quyền xem)");
        }
        if let Value::Object(o) = x {
            o.remove("_by");
        }
    }
    let task_json = json!({
        "total": count(&|x| x["status"] != "cancelled"), "done": count(&|x| x["status"] == "done"), "done_on_time": count(&|x| x["on_time"] == true),
        "open": count(&|x| x["status"] != "done" && x["status"] != "cancelled"), "overdue": count(&|x| x["overdue"] == true),
        "cancelled": count(&|x| x["status"] == "cancelled"), "items": late,
    });
    let n = meetings.len();
    Ok(json!({
        "from": from, "to": to, "scope": if depts.is_some() { "dept" } else { "all" }, "dept_id": dept_id, "meetings": n, "hours": num(total),
        "avg_hours": if n > 0 { num(total / n as f64) } else { json!(0) }, "checked_meetings": checked.len(), "by_kind": by_kind, "by_month": by_month,
        "people": people_json, "depts": dept_json, "tasks": task_json, "has_tasks": has_tasks, "overall_rate": rate(&overall),
    }))
}

async fn stats(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<StatsQ>) -> Out {
    let d = compute_stats(&svc, &u, &p).await?;
    if p.format.as_deref() != Some("xlsx") {
        return ok(d);
    }
    let (from, to) = (s(&d["from"]).to_string(), s(&d["to"]).to_string());
    svc.audit(u.id, "meeting.stats.export", "meeting", None, &format!("Xuất thống kê họp {from} đến {to}"), None).await;
    let t = &d["tasks"];
    let mut summary = vec![
        vec![json!("Từ ngày"), json!(fmt_d_vn(&from))], vec![json!("Đến ngày"), json!(fmt_d_vn(&to))],
        vec![json!("Số cuộc họp"), d["meetings"].clone()], vec![json!("Tổng số giờ họp"), d["hours"].clone()],
        vec![json!("Thời lượng bình quân (giờ)"), d["avg_hours"].clone()], vec![json!("Số cuộc họp đã điểm danh"), d["checked_meetings"].clone()],
        vec![json!("Tỷ lệ tham dự chung (%)"), d["overall_rate"].clone()], vec![json!("Việc sau họp"), t["total"].clone()],
        vec![json!("Đã hoàn thành"), t["done"].clone()], vec![json!("Hoàn thành đúng hạn"), t["done_on_time"].clone()],
        vec![json!("Đang thực hiện"), t["open"].clone()], vec![json!("Quá hạn"), t["overdue"].clone()],
    ];
    for k in d["by_kind"].as_array().into_iter().flatten() {
        summary.push(vec![json!(format!("{} (số cuộc, giờ)", s(&k["label"]))), json!(format!("{} cuộc, {} giờ", k["count"], k["hours"]))]);
    }
    let pick = |list: &Value, keys: &[&str]| -> Vec<Vec<Value>> { list.as_array().into_iter().flatten().map(|r| keys.iter().map(|k| r[*k].clone()).collect()).collect() };
    let mut overdue = pick(&t["items"], &["id", "title", "assignee_name", "due_date", "meeting_title"]);
    for r in &mut overdue {
        r[3] = json!(fmt_d_vn(s(&r[3])));
    }
    xlsx(&format!("thong-ke-hop-{from}-{to}.xlsx"), &[
        Sheet { name: "Tổng hợp", headers: vec!["Chỉ tiêu", "Giá trị"], rows: summary },
        Sheet {
            name: "Theo người",
            headers: vec!["Họ và tên", "Phòng", "Số lần được mời", "Số cuộc đã điểm danh", "Có mặt", "Đến muộn", "Vắng có lý do", "Vắng không lý do", "Báo không tham dự", "Tỷ lệ tham dự (%)"],
            rows: pick(&d["people"], &["full_name", "department_name", "invited", "checked", "present", "late", "absent_excused", "absent_unexcused", "declined", "rate"]),
        },
        Sheet {
            name: "Theo phòng",
            headers: vec!["Phòng", "Số người", "Lượt được mời", "Lượt đã điểm danh", "Có mặt", "Đến muộn", "Vắng có lý do", "Vắng không lý do", "Tỷ lệ tham dự (%)"],
            rows: pick(&d["depts"], &["department_name", "people", "invited", "checked", "present", "late", "absent_excused", "absent_unexcused", "rate"]),
        },
        Sheet { name: "Việc sau họp quá hạn", headers: vec!["Mã việc", "Công việc", "Người thực hiện", "Hạn", "Cuộc họp"], rows: overdue },
    ])
}

// ── Mẫu văn bản ──────────────────────────────────────────────────────────────────────────────
async fn templates(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let list = q(rows(
        &svc.db,
        "SELECT t.*, f.original_name, u.full_name AS created_by_name FROM mt_doc_templates t LEFT JOIN files f ON f.id = t.file_id \
         LEFT JOIN users u ON u.id = t.created_by WHERE t.deleted_at IS NULL ORDER BY t.doc_type, t.meeting_kind IS NULL, t.name"
            .into(),
        &[],
    )
    .await)?;
    ok(json!({"rows": list, "doc_types": object(DOC_TYPES), "kinds": object(KINDS), "can_manage": u.can(PERM_TEMPLATES), "placeholders": PLACEHOLDERS}))
}

/// Tải mẫu .docx lên: validate → đọc tệp đã upload (zip) trích placeholder → lưu mẫu.
/// Port native từ Node `POST /api/meetings/templates` (nhận `file_id` của tệp vừa tải, không phải multipart).
async fn template_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_TEMPLATES)?;
    // validate khớp core/http.validate — thứ tự: doc_type → meeting_kind → name → file_id (báo lỗi key đầu tiên)
    let doc_type = match b.get("doc_type") {
        Some(Value::String(v)) if DOC_TYPES.iter().any(|x| x.0 == v) => v.clone(),
        None | Some(Value::Null) => return Err(into_resp(bad("Loại văn bản là bắt buộc"))),
        Some(Value::String(v)) if v.is_empty() => return Err(into_resp(bad("Loại văn bản là bắt buộc"))),
        Some(_) => return Err(into_resp(bad("Loại văn bản không hợp lệ"))),
    };
    let meeting_kind: Option<String> = match b.get("meeting_kind") {
        None | Some(Value::Null) => None,
        Some(Value::String(v)) if v.is_empty() => None,
        Some(Value::String(v)) if KINDS.iter().any(|x| x.0 == v) => Some(v.clone()),
        Some(_) => return Err(into_resp(bad("Loại cuộc họp không hợp lệ"))),
    };
    let name = match b.get("name") {
        None | Some(Value::Null) => return Err(into_resp(bad("Tên mẫu là bắt buộc"))),
        Some(Value::String(v)) => v.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(x)) => x.to_string(),
        Some(_) => String::new(),
    };
    if name.is_empty() {
        return Err(into_resp(bad("Tên mẫu là bắt buộc")));
    }
    if name.chars().count() > 200 {
        return Err(into_resp(bad("Tên mẫu tối đa 200 ký tự")));
    }
    let file_id = match b.get("file_id") {
        None | Some(Value::Null) => return Err(into_resp(bad("Tệp mẫu .docx là bắt buộc"))),
        Some(Value::String(v)) if v.is_empty() => return Err(into_resp(bad("Tệp mẫu .docx là bắt buộc"))),
        Some(v) => to_i64(v).ok_or_else(|| into_resp(bad("Tệp mẫu .docx phải là số nguyên")))?,
    };
    // Tệp mẫu: do chính người dùng tải lên, chưa gắn thực thể (entity rỗng)
    let f = q(rows(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL".into(), &[file_id.to_string().as_str()]).await)?
        .into_iter()
        .next()
        .filter(|f| i(&f["uploaded_by"]) == u.id && f["entity"].as_str().map_or(true, str::is_empty))
        .ok_or_else(|| into_resp(not_found("Không tìm thấy tệp mẫu vừa tải lên")))?;
    if !s(&f["original_name"]).to_lowercase().ends_with(".docx") {
        return Err(into_resp(bad("Mẫu phải là tệp Word .docx")));
    }
    // Đọc tệp .docx (zip) → trích biến mẫu bằng engine dùng chung; mọi lỗi đọc/zip → cùng thông báo Node
    let bad_docx = || into_resp(bad("Tệp .docx không hợp lệ"));
    let path = tpl_upload_path(s(&f["stored_path"])).ok_or_else(bad_docx)?;
    let buf = tokio::fs::read(&path).await.map_err(|_| bad_docx())?;
    let names = crate::requests::docx::placeholders(&buf).map_err(|_| bad_docx())?;
    // Lưu mẫu + gắn tệp vào thực thể 'meeting_template' (attach: chỉ tệp chưa gắn của chính người dùng)
    let now = now_str();
    let id: i64 = q(sqlx::query_scalar(
        "INSERT INTO mt_doc_templates (doc_type, meeting_kind, name, file_id, active, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, 1, ?, ?, ?) RETURNING id",
    )
    .bind(&doc_type)
    .bind(meeting_kind.as_deref())
    .bind(&name)
    .bind(file_id)
    .bind(u.id)
    .bind(&now)
    .bind(&now)
    .fetch_one(&svc.db)
    .await)?;
    q(sqlx::query("UPDATE files SET entity = 'meeting_template', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id = ?")
        .bind(id)
        .bind(u.id)
        .bind(file_id)
        .execute(&svc.db)
        .await)?;
    svc.audit(
        u.id,
        "meeting.template.create",
        "meeting_template",
        Some(id),
        &format!("Thêm mẫu {}: {}", label(DOC_TYPES, &doc_type).unwrap_or("văn bản").to_lowercase(), name),
        None,
    )
    .await;
    ok(json!({"id": id, "placeholders": names}))
}

async fn template_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_TEMPLATES)?;
    let name: String = q(sqlx::query_scalar("SELECT name FROM mt_doc_templates WHERE id = ? AND deleted_at IS NULL").bind(tid).fetch_optional(&svc.db).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu")))?;
    q(sqlx::query("UPDATE mt_doc_templates SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(tid).execute(&svc.db).await)?;
    svc.audit(u.id, "meeting.template.delete", "meeting_template", Some(tid), &format!("Xóa mẫu: {name}"), None).await;
    ok(json!({"ok": true}))
}

// ── Quyền xem kết luận, dữ liệu in ───────────────────────────────────────────────────────────
struct Concl {
    row: Value,
    drafter: Option<i64>,
    recipients: Vec<i64>,
}
impl MeetingService {
    async fn concl_info(&self, m: &MeetingRow) -> Result<Concl, sqlx::Error> {
        let r = sqlx::query("SELECT concl_status, concl_drafter_id, concl_visibility, concl_recipients, concl_approved_at, notice_no, notice_date, \
                             signer_mode, signer_name, invite_no, minutes_no FROM mt_meetings WHERE id = ?")
            .bind(m.id)
            .fetch_one(&self.db)
            .await?;
        let text: Option<String> = r.try_get("concl_recipients")?;
        let recipients = uniq(serde_json::from_str::<Vec<Value>>(text.as_deref().unwrap_or("[]")).unwrap_or_default().iter().filter_map(to_i64));
        let row = row_json(&r);
        let drafter = row["concl_drafter_id"].as_i64().filter(|x| *x > 0).or(m.secretary_id).or(m.created_by);
        Ok(Concl { row, drafter, recipients })
    }
    async fn can_view_conclusion(&self, u: &User, m: &MeetingRow, c: &Concl) -> Result<bool, sqlx::Error> {
        if self.can_manage(u, m) || c.drafter == Some(u.id) || c.recipients.contains(&u.id) {
            return Ok(true);
        }
        Ok(match c.row["concl_visibility"].as_str().unwrap_or("viewers") {
            "restricted" => false,
            "members" => self.is_member(m.id, u.id).await? || u.can(PERM_VIEW_ALL),
            _ => self.can_view(u, m).await?,
        })
    }
    async fn setting(&self, key: &str, default: &str) -> String {
        let v: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&self.db).await.ok().flatten();
        match v {
            Some(t) => serde_json::from_str::<Value>(&t).ok().and_then(|x| x.as_str().map(str::to_string)).unwrap_or(t),
            None => default.to_string(),
        }
    }

    async fn print_data(&self, u: &User, m: &MeetingRow, doc: &str) -> Result<Value, sqlx::Error> {
        let c = self.concl_info(m).await?;
        // `settings['meetings.config']`: khoá để trống = như mặc định.
        let cfg = cau_hinh::gop(&json!({"place": "", "office_dept_code": "", "director_title": ""}), &cau_hinh::doc_khoa(&self.db, "meetings.config").await);
        let cfg_str = |k: &str| cfg[k].as_str().unwrap_or("").trim().to_string();
        let office = cfg_str("office_dept_code");
        // Đã chỉ rõ mã phòng thì chỉ tìm đúng mã; chưa thì dò phòng hành chính như trước.
        let hcth: Option<(Option<i64>, String)> = sqlx::query_as(
            "SELECT head_user_id, name FROM departments WHERE deleted_at IS NULL \
             AND (code = ?1 OR (?1 = '' AND (name LIKE '%Hành chính%' OR code = ?2))) ORDER BY id LIMIT 1",
        )
        .bind(&office)
        .bind(cau_hinh::MA_PHONG_TL_MAC_DINH)
        .fetch_optional(&self.db)
        .await?;
        let office = if office.is_empty() { cau_hinh::MA_PHONG_TL_MAC_DINH.to_string() } else { office };
        let director_title = Some(cfg_str("director_title").to_uppercase()).filter(|x| !x.is_empty()).unwrap_or_else(|| "GIÁM ĐỐC".into());
        let hcth_head = match &hcth {
            Some(h) => self.name_of(h.0).await,
            None => String::new(),
        };
        let hcth_name = hcth.map(|h| h.1).unwrap_or_else(|| "Phòng Hành chính - Tổng hợp".into());
        let director = self.director_id().await;
        let code = Some(self.setting("docs.org_code", "BQLDA").await).filter(|x| !x.is_empty()).unwrap_or_else(|| "BQLDA".into());
        let place_name = cau_hinh::dia_danh(&self.db, Some(&cfg_str("place"))).await;
        let org = json!({
            "parent": self.setting("org.parent", cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await,
            "name": self.setting("org.name", cau_hinh::TEN_CO_QUAN_MAC_DINH).await,
            "short": self.setting("org.short_name", "").await, "address": self.setting("org.address", "").await,
            "phone": self.setting("org.phone", "").await, "email": self.setting("org.email", "").await,
            "code": code, "place": place_name, "director_name": self.name_of(director).await, "hcth_head_name": hcth_head, "hcth_name": hcth_name,
        });
        let id = m.id;
        let members = rows(&self.db, format!(
            "SELECT x.user_id, x.role, x.response, x.attendance, x.late_minutes, x.excused, us.full_name, us.title, p.name AS position_name, d.name AS department_name \
             FROM mt_members x JOIN users us ON us.id = x.user_id LEFT JOIN positions p ON p.id = us.position_id LEFT JOIN departments d ON d.id = us.department_id \
             WHERE x.meeting_id = {id} ORDER BY CASE x.role WHEN 'chair' THEN 0 WHEN 'secretary' THEN 1 ELSE 2 END, d.sort_order, us.sort_order, us.full_name"), &[]).await?;
        let room = match m.room_id {
            Some(r) => self.get_room(r).await?,
            None => None,
        };
        let place = match room {
            Some(r) => format!("{}{}", r.name, r.location.filter(|l| !l.is_empty()).map(|l| format!(", {l}")).unwrap_or_default()),
            None => m.location.clone().unwrap_or_default(),
        };
        let agenda = rows(&self.db, format!(
            "SELECT a.title, a.duration_min, a.presenter_text, us.full_name AS presenter_name FROM mt_agenda_items a LEFT JOIN users us ON us.id = a.presenter_id \
             WHERE a.meeting_id = {id} AND a.deleted_at IS NULL ORDER BY a.sort_order, a.id"), &[]).await?;
        let see = self.can_view_conclusion(u, m, &c).await?;
        let conclusions = if see {
            rows(&self.db, format!(
                "SELECT c.content, c.due_date, us.full_name AS assignee_name FROM mt_conclusions c LEFT JOIN users us ON us.id = c.assignee_id \
                 WHERE c.meeting_id = {id} AND c.deleted_at IS NULL ORDER BY c.sort_order, c.id"), &[]).await?
        } else {
            vec![]
        };
        let guests = rows(&self.db, format!("SELECT name, org, title FROM mt_guests WHERE meeting_id = {id} AND deleted_at IS NULL ORDER BY id"), &[]).await?;
        let chair = match m.chair_id {
            Some(x) => self.name_of(Some(x)).await,
            None => m.chair_text.clone().unwrap_or_default(),
        };
        let pick = |v: &Value| Some(s(&v["title"])).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&v["position_name"])).to_string();
        let chair_title = m.chair_id.and_then(|cid| members.iter().find(|x| x["user_id"].as_i64() == Some(cid))).map(pick).unwrap_or_default();
        let secretary = self.name_of(m.secretary_id).await;
        let status = c.row["concl_status"].as_str().unwrap_or("draft");
        let kind = label(KINDS, &m.kind).unwrap_or("Cuộc họp");
        let doc_code = match doc { "invite" => "GM", "minutes" => "BB", _ => "TB" };
        let number = s(&c.row[match doc { "invite" => "invite_no", "minutes" => "minutes_no", _ => "notice_no" }]).to_string();
        let long = |d: &str| {
            if d.len() < 10 { "ngày …… tháng …… năm ……".to_string() } else { format!("ngày {} tháng {} năm {}", &d[8..10], &d[5..7], &d[0..4]) }
        };
        let title = match doc {
            "invite" => "GIẤY MỜI",
            "minutes" => match m.kind.as_str() {
                "weekly_briefing" => "BIÊN BẢN HỌP GIAO BAN",
                "external" | "citizen" | "business_trip" => "BIÊN BẢN LÀM VIỆC",
                _ => "BIÊN BẢN CUỘC HỌP",
            },
            _ => "THÔNG BÁO",
        };
        let lanh_dao = cau_hinh::ban_lanh_dao(&self.db).await;
        let subtitle = match doc {
            "notice" if m.kind == "weekly_briefing" => format!("Kết luận chỉ đạo của {lanh_dao} tại cuộc họp giao ban {}", long(&m.start_at)),
            "notice" => {
                let ct = if chair_title.is_empty() { String::new() } else { format!("{chair_title} ") };
                format!("Kết luận của {ct}{chair} tại {} “{}”", kind.to_lowercase(), m.title)
            }
            "minutes" => format!("Về việc: {}", m.title),
            _ => String::new(),
        };
        let line_date = match doc {
            "notice" => Some(s(&c.row["notice_date"])).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&c.row["concl_approved_at"])),
            "minutes" => m.start_at.as_str(),
            _ => "",
        };
        let names: Vec<String> = members.iter().filter(|x| x["role"] == "member").map(|x| s(&x["full_name"]).to_string()).collect();
        let manage = self.can_manage(u, m);
        let weekday = parse_ymd(&m.start_at).map_or("", |d| WEEKDAYS[d.weekday().number_days_from_sunday() as usize]);
        let signer = if doc == "minutes" {
            json!({"left": {"title": "THƯ KÝ", "name": secretary}, "right": {"title": "CHỦ TRÌ", "name": chair}})
        } else {
            let own = s(&c.row["signer_name"]);
            let or = |fallback: &str| if own.is_empty() { fallback.to_string() } else { own.to_string() };
            if c.row["signer_mode"].as_str().filter(|x| !x.is_empty()).unwrap_or("tl") == "tl" {
                json!({"tl": format!("TL. {director_title}"), "title": format!("TRƯỞNG {}", hcth_name.to_uppercase()), "name": or(s(&org["hcth_head_name"]))})
            } else {
                json!({"tl": "", "title": director_title, "name": or(s(&org["director_name"]))})
            }
        };
        let archive = format!("Lưu: VT, {office}.");
        let bao_cao = format!("{lanh_dao} (để b/c);");
        let recipients: Vec<&str> = match doc {
            "invite" => vec!["Như thành phần mời;", &archive],
            "notice" if m.kind == "weekly_briefing" => vec![&bao_cao, "Các phòng chuyên môn (để th/h);", &archive],
            "notice" => vec!["Thành phần dự họp;", "Các phòng, cá nhân liên quan (để th/h);", &archive],
            _ => vec![],
        };
        Ok(json!({
            "doc": doc, "doc_label": label(DOC_TYPES, doc), "title": title, "subtitle": subtitle,
            "number": format!("Số: {}/{doc_code}-{code}{}", if number.is_empty() { "……" } else { &number }, if doc == "minutes" { String::new() } else { format!("-{office}") }),
            "number_raw": number, "date_line": format!("{place_name}, {}", long(line_date)),
            "meeting": {
                "id": m.id, "title": m.title, "kind": m.kind, "kind_name": kind, "start_at": m.start_at, "end_at": m.end_at, "weekday": weekday,
                "date": fmt_d_vn(&m.start_at), "time": format!("{} đến {}", m.start_at.get(11..16).unwrap_or(""), m.end_at.get(11..16).unwrap_or("")),
                "place": place, "chair": chair, "chair_title": chair_title, "secretary": secretary,
                "participants": participants_label(m.participants_text.as_deref(), m.all_staff != 0, m.guests.as_deref(), &names),
                "guests_text": m.guests.clone().unwrap_or_default(), "agenda_text": m.agenda.clone().unwrap_or_default(),
                "minutes": m.minutes.clone().unwrap_or_default(),
                "notice_text": if see && (status == "approved" || manage) { m.conclusion_notice.clone().unwrap_or_default() } else { String::new() },
            },
            "members": members.iter().map(|x| json!({"name": x["full_name"], "title": pick(x), "department": s(&x["department_name"]), "role": x["role"],
                "attendance": label(ATTENDANCE, s(&x["attendance"])).unwrap_or("")})).collect::<Vec<_>>(),
            "present": members.iter().filter(|x| x["attendance"] == "present" || x["attendance"] == "late").count(),
            "absent": members.iter().filter(|x| x["attendance"] == "absent").map(|x| x["full_name"].clone()).collect::<Vec<_>>(),
            "agenda": agenda.iter().enumerate().map(|(k, a)| json!({"stt": k + 1, "title": a["title"],
                "presenter": Some(s(&a["presenter_name"])).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&a["presenter_text"])),
                "duration": if i(&a["duration_min"]) != 0 { a["duration_min"].clone() } else { json!("") }})).collect::<Vec<_>>(),
            "conclusions": conclusions.iter().enumerate().map(|(k, x)| json!({"stt": k + 1, "content": x["content"], "assignee": s(&x["assignee_name"]),
                "due": fmt_d_vn(s(&x["due_date"]))})).collect::<Vec<_>>(),
            "guests": guests, "signer": signer, "recipients": recipients, "conclusion_visible": see, "approved": status == "approved", "org": org,
        }))
    }
}

#[derive(serde::Deserialize)]
struct PrintQ {
    doc: Option<String>,
}
async fn print_data(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(p): Query<PrintQ>) -> Out {
    let m = load(&svc, &u, id).await?;
    let doc = p.doc.filter(|d| label(DOC_TYPES, d).is_some()).unwrap_or_else(|| "invite".into());
    if doc == "notice" {
        let c = q(svc.concl_info(&m).await)?;
        if !q(svc.can_view_conclusion(&u, &m, &c).await)? {
            return Err(into_resp(forbidden("Bạn không có quyền xem kết luận cuộc họp này")));
        }
    }
    ok(q(svc.print_data(&u, &m, &doc).await)?)
}

// ── Xuất kết quả biểu quyết ──────────────────────────────────────────────────────────────────
async fn poll_export(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>) -> Out {
    let (p, m) = ext::load_poll(&svc, &u, pid).await?;
    let v = q(ext::poll_view(&svc, &p, &u, &m).await)?;
    let Some(results) = v["results"].as_array() else {
        return Err(into_resp(forbidden("Kết quả biểu quyết chỉ xem được sau khi bỏ phiếu hoặc khi biểu quyết kết thúc")));
    };
    let (secret, multi) = (v["secret"] == true, v["multi"] == true);
    let voters = i(&v["voters_count"]);
    let mut out: Vec<Vec<Value>> = v["options"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(k, o)| {
            let n = results.get(k).map_or(0, i);
            let mut r = vec![o.clone(), json!(n), if voters > 0 { num(n as f64 / voters as f64 * 100.0) } else { json!(0) }];
            if !secret {
                let names = v["by_option"][k].as_array().map(|a| a.iter().map(|z| s(&z["full_name"])).collect::<Vec<_>>().join(", ")).unwrap_or_default();
                r.push(json!(names));
            }
            r
        })
        .collect();
    for line in [
        format!("Cuộc họp: {} ({})", m.title, fmt_d_vn(&m.start_at)),
        format!("Nội dung: {}", s(&v["question"])),
        format!("Hình thức: {}{}", if secret { "biểu quyết kín" } else { "biểu quyết công khai" }, if multi { ", được chọn nhiều phương án" } else { "" }),
        format!("Số người bỏ phiếu: {voters}/{} người tham dự; trạng thái: {}", v["eligible"], if v["status"] == "closed" { "đã kết thúc" } else { "đang mở" }),
    ] {
        out.push(vec![json!(line)]);
    }
    svc.audit(u.id, "meeting.poll.export", "meeting", Some(m.id), &format!("Xuất kết quả biểu quyết #{pid}"), None).await;
    let mut headers = vec!["Phương án", "Số phiếu", "Tỷ lệ trên số người bỏ phiếu (%)"];
    if !secret {
        headers.push("Người chọn");
    }
    xlsx(&format!("ket-qua-bieu-quyet-{pid}.xlsx"), &[Sheet { name: "Kết quả biểu quyết", headers, rows: out }])
}

// ── Gửi thông báo kết luận ───────────────────────────────────────────────────────────────────
async fn concl_send(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = body.map(|j| j.0).unwrap_or_else(|| json!({}));
    // Gửi thư cho khách ngoài cần SMTP — Node đảm nhiệm cả yêu cầu.
    if b.get("email_guests").map_or(false, truthy) {
        return gw.forward(Method::POST, format!("/api/meetings/{id}/conclusion/send"), h, u, &b).await;
    }
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ người tổ chức cuộc họp gửi thông báo kết luận")));
    }
    let c = q(svc.concl_info(&m).await)?;
    if c.row["concl_status"] != "approved" {
        return Err(into_resp(bad("Kết luận chưa được chủ trì phê duyệt")));
    }
    let extra = b.get("recipients").map(|_| ids_of(&b, "recipients"));
    let related = uniq(c.recipients.iter().copied().chain(extra.clone().unwrap_or_default()));
    if extra.is_some() {
        q(sqlx::query("UPDATE mt_meetings SET concl_recipients = ? WHERE id = ?").bind(json!(related).to_string()).bind(m.id).execute(&svc.db).await)?;
    }
    let assignees: Vec<i64> = q(sqlx::query_scalar("SELECT DISTINCT assignee_id FROM mt_conclusions WHERE meeting_id = ? AND deleted_at IS NULL AND assignee_id IS NOT NULL")
        .bind(m.id)
        .fetch_all(&svc.db)
        .await)?;
    let members = if b.get("include_members").map_or(true, |v| v.is_null() || truthy(v)) { q(svc.member_ids(m.id).await)? } else { vec![] };
    let to = uniq(members.into_iter().chain(related).chain(assignees));
    if to.is_empty() {
        return Err(into_resp(bad("Chưa có người nhận thông báo")));
    }
    let t = now_str();
    q(sqlx::query("UPDATE mt_meetings SET concl_sent_at = ?, concl_sent_by = ?, updated_at = ? WHERE id = ?")
        .bind(&t)
        .bind(u.id)
        .bind(&t)
        .bind(m.id)
        .execute(&svc.db)
        .await)?;
    let number = s(&c.row["notice_no"]);
    let body = format!("Cuộc họp ngày {}{}", fmt_d_vn(&m.start_at), if number.is_empty() { String::new() } else { format!(", số {number}") });
    svc.notify(&m, &to, "Thông báo kết luận", Some(&body), u.id).await;
    svc.hist(m.id, u.id, "conclusion", &format!("gửi thông báo kết luận cho {} người", to.len())).await;
    svc.audit(u.id, "meeting.conclusion.send", "meeting", Some(m.id), &format!("Gửi thông báo kết luận: {}", m.title), Some(json!({"recipients": to.len(), "emailed": 0}))).await;
    ok(json!({"ok": true, "sent": to.len(), "emailed": 0}))
}

// ── Xuất Word theo mẫu (.docx) ─────────────────────────────────────────────────────────────────
const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

fn tpl_upload_path(stored: &str) -> Option<std::path::PathBuf> {
    if stored.is_empty() || stored.contains("..") {
        return None;
    }
    let base = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    Some(std::path::PathBuf::from(base).join(stored))
}

/// HH:MM từ chuỗi thời điểm.
fn hm(s: &str) -> &str {
    s.get(11..16).unwrap_or("")
}

/// Dữ liệu điền mẫu Word từ print_data `pd` (khóa tiếng Việt không dấu) — khớp `docxData` của Node.
fn docx_data(pd: &Value) -> Value {
    let mt = &pd["meeting"];
    let org = &pd["org"];
    let signer = &pd["signer"];
    let agenda: Vec<Value> = pd["agenda"].as_array().into_iter().flatten().map(|a| {
        let thoi_luong = match &a["duration"] {
            Value::Number(n) if n.as_f64().unwrap_or(0.0) != 0.0 => format!("{} phút", n),
            _ => String::new(),
        };
        json!({"stt": a["stt"], "noi_dung": a["title"], "nguoi_trinh_bay": a["presenter"], "thoi_luong": thoi_luong})
    }).collect();
    let ket_luan: Vec<Value> = pd["conclusions"].as_array().into_iter().flatten().map(|c| {
        json!({"stt": c["stt"], "noi_dung": c["content"], "nguoi_thuc_hien": c["assignee"], "thoi_han": c["due"]})
    }).collect();
    let thanh_vien: Vec<Value> = pd["members"].as_array().into_iter().flatten().enumerate().map(|(k, x)| {
        json!({"stt": k + 1, "ho_ten": x["name"], "chuc_vu": x["title"], "phong": x["department"], "diem_danh": x["attendance"]})
    }).collect();
    let khach: Vec<Value> = pd["guests"].as_array().into_iter().flatten().enumerate().map(|(k, g)| {
        json!({"stt": k + 1, "ho_ten": g["name"], "don_vi": s(&g["org"]), "chuc_vu": s(&g["title"])})
    }).collect();
    let absent: Vec<&str> = pd["absent"].as_array().into_iter().flatten().map(|x| x.as_str().unwrap_or("")).collect();
    let recipients: String = pd["recipients"].as_array().into_iter().flatten().map(|x| format!("- {}", s(x))).collect::<Vec<_>>().join("\n");
    let chuc_vu_ky = Some(s(&signer["title"])).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&signer["right"]["title"])).to_string();
    let nguoi_ky = Some(s(&signer["name"])).filter(|x| !x.is_empty()).unwrap_or_else(|| s(&signer["right"]["name"])).to_string();
    let mut d = serde_json::Map::new();
    let mut put = |k: &str, v: Value| {
        d.insert(k.to_string(), v);
    };
    put("co_quan_chu_quan", json!(s(&org["parent"]).to_uppercase()));
    put("ten_co_quan", json!(s(&org["name"]).to_uppercase()));
    put("dia_chi", org["address"].clone());
    put("dien_thoai", org["phone"].clone());
    put("so_ky_hieu", pd["number"].clone());
    put("dia_danh_ngay", pd["date_line"].clone());
    put("ten_loai", pd["title"].clone());
    put("trich_yeu", pd["subtitle"].clone());
    put("tieu_de", mt["title"].clone());
    put("loai_cuoc_hop", mt["kind_name"].clone());
    put("thu", mt["weekday"].clone());
    put("ngay", mt["date"].clone());
    put("thoi_gian", mt["time"].clone());
    put("gio_bat_dau", json!(hm(s(&mt["start_at"]))));
    put("gio_ket_thuc", json!(hm(s(&mt["end_at"]))));
    put("dia_diem", mt["place"].clone());
    put("chu_tri", mt["chair"].clone());
    put("chuc_vu_chu_tri", mt["chair_title"].clone());
    put("thu_ky", mt["secretary"].clone());
    put("thanh_phan", mt["participants"].clone());
    put("khach_moi", mt["guests_text"].clone());
    put("noi_dung", mt["agenda_text"].clone());
    put("bien_ban", mt["minutes"].clone());
    put("thong_bao", mt["notice_text"].clone());
    put("so_co_mat", pd["present"].clone());
    put("vang_mat", json!(absent.join(", ")));
    put("chuong_trinh", Value::Array(agenda));
    put("ket_luan", Value::Array(ket_luan));
    put("thanh_vien", Value::Array(thanh_vien));
    put("khach", Value::Array(khach));
    put("tl", json!(Some(s(&signer["tl"])).filter(|x| !x.is_empty()).unwrap_or("")));
    put("chuc_vu_ky", json!(chuc_vu_ky));
    put("nguoi_ky", json!(nguoi_ky));
    put("noi_nhan", json!(recipients));
    Value::Object(d)
}

#[derive(serde::Deserialize)]
struct DocxQ {
    template_id: Option<i64>,
}
async fn meeting_docx(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(p): Query<DocxQ>) -> Out {
    let m = load(&svc, &u, id).await?;
    let tid = p.template_id.unwrap_or(0);
    let tpl = q(rows(&svc.db, "SELECT * FROM mt_doc_templates WHERE id = ? AND deleted_at IS NULL AND active = 1".into(), &[tid.to_string().as_str()]).await)?
        .into_iter()
        .next()
        .ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu văn bản")))?;
    let doc = s(&tpl["doc_type"]).to_string();
    if doc == "notice" {
        let c = q(svc.concl_info(&m).await)?;
        if !q(svc.can_view_conclusion(&u, &m, &c).await)? {
            return Err(into_resp(forbidden("Bạn không có quyền xem kết luận cuộc họp này")));
        }
    }
    let fid = i(&tpl["file_id"]);
    let f = q(rows(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL".into(), &[fid.to_string().as_str()]).await)?
        .into_iter()
        .next()
        .ok_or_else(|| into_resp(not_found("Tệp mẫu đã bị xóa")))?;
    let path = tpl_upload_path(s(&f["stored_path"])).ok_or_else(|| into_resp(bad("Không đọc được tệp mẫu")))?;
    let buf = tokio::fs::read(&path).await.map_err(|_| into_resp(bad("Không đọc được tệp mẫu")))?;
    let pd = q(svc.print_data(&u, &m, &doc).await)?;
    let out = crate::docx_template::render_docx(&buf, &docx_data(&pd)).map_err(|e| into_resp(bad(format!("Không điền được mẫu: {e}"))))?;
    svc.audit(u.id, "meeting.docx", "meeting", Some(m.id), &format!("Xuất {} theo mẫu \"{}\"", label(DOC_TYPES, &doc).unwrap_or("văn bản").to_lowercase(), s(&tpl["name"])), None).await;
    let fname: String = format!("{} - {}", label(DOC_TYPES, &doc).unwrap_or("Văn bản"), m.title)
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) { ' ' } else { c })
        .collect::<String>()
        .chars()
        .take(120)
        .collect::<String>()
        + ".docx";
    let name: String = fname.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    Ok((
        [
            (header::CONTENT_TYPE, DOCX_MIME.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{name}")),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        out,
    )
        .into_response())
}

/// Tuyến chạy được ngay (không trùng tuyến proxy ở `main.rs`).
pub(super) fn routes<S: Clone + Send + Sync + 'static>() -> Router<S>
where
    Gateway: FromRef<S>,
{
    Router::new()
        .route("/api/meetings/templates/{tid}", delete(template_delete))
        .route("/api/meetings/polls/{pid}/export", get(poll_export))
        .route("/api/meetings/{id}/print-data", get(print_data))
        .route("/api/meetings/{id}/docx", get(meeting_docx))
        .route("/api/meetings/{id}/conclusion/send", post(concl_send))
}

/// `/stats`, `/templates`: chỉ gắn khi `main.rs` đã bỏ dòng proxy tương ứng.
pub(super) fn root_routes<S: Clone + Send + Sync + 'static>() -> Router<S>
where
    Gateway: FromRef<S>,
{
    Router::new()
        .route("/api/meetings/stats", get(stats))
        .route("/api/meetings/templates", get(templates).post(template_create))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ban_in_theo_cau_hinh_co_quan() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for s in [
            "INSERT INTO users (id, username, password_hash, full_name, status) VALUES (901,'u901','x','Người A','active')",
            "INSERT INTO mt_meetings (id, title, kind, start_at, end_at, chair_id, created_by, updated_at) VALUES (1,'Giao ban','weekly_briefing','2026-12-07 07:30:00','2026-12-07 09:00:00',901,901,'2026-12-07 09:00:00')",
        ] {
            sqlx::query(s).execute(&db).await.unwrap();
        }
        let svc = MeetingService::new(db.clone());
        let u = User { id: 901, username: "u901".into(), perms: vec![], is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] };
        let m = load(&svc, &u, 1).await.unwrap();
        let v = svc.print_data(&u, &m, "notice").await.unwrap();
        assert_eq!(v["org"]["parent"], "Ủy ban nhân dân phường Bình Quới");
        assert_eq!(v["org"]["name"], "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới");
        assert_eq!(v["recipients"], json!(["Ban Giám đốc (để b/c);", "Các phòng chuyên môn (để th/h);", "Lưu: VT, HCTH."]));
        assert!(v["subtitle"].as_str().unwrap().starts_with("Kết luận chỉ đạo của Ban Giám đốc tại"), "{v}");
        for (k, x) in [("org.parent", "Sở Thử"), ("org.name", "Trung tâm Thử"), ("org.leadership", "Ban Lãnh đạo Trung tâm")] {
            sqlx::query("INSERT INTO settings VALUES (?, ?)").bind(k).bind(x).execute(&db).await.unwrap();
        }
        let v = svc.print_data(&u, &m, "notice").await.unwrap();
        assert_eq!((v["org"]["parent"].as_str(), v["org"]["name"].as_str()), (Some("Sở Thử"), Some("Trung tâm Thử")));
        assert_eq!(v["recipients"][0], "Ban Lãnh đạo Trung tâm (để b/c);");
        assert!(v["subtitle"].as_str().unwrap().starts_with("Kết luận chỉ đạo của Ban Lãnh đạo Trung tâm tại"), "{v}");
    }
}
