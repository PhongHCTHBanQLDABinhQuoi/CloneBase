//! Báo cáo định kỳ công tác tiếp công dân, xử lý đơn thư. CHỈ SỐ LIỆU TỔNG HỢP — không họ tên, địa chỉ, CCCD.

use super::*;
use axum::extract::Query;

const ROMAN: [&str; 4] = ["I", "II", "III", "IV"];

fn days_in(y: i32, m: u8) -> u8 {
    time::Month::try_from(m).map_or(30, |mo| mo.length(y))
}
fn pad(n: i64) -> String {
    format!("{n:02}")
}
fn vn_rev(d: &str) -> String {
    d.split('-').rev().collect::<Vec<_>>().join("/")
}

/// Khoảng kỳ báo cáo: month | quarter | half | year | custom; mode `cutoff15` = 15 tháng trước → 14 tháng cuối kỳ.
pub(super) fn period_range(q: &HashMap<String, String>, mode: &str) -> (String, String, String) {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let t = today();
    let (cy, cm): (i64, i64) = (t[..4].parse().unwrap_or(2026), t[5..7].parse().unwrap_or(1));
    let y = g("year").trim().parse::<i64>().ok().filter(|v| *v != 0).unwrap_or(cy);
    let n = g("n").trim().parse::<i64>().ok().filter(|v| *v != 0);
    let (m1, m2, label): (i64, i64, String);
    match g("period") {
        "quarter" => {
            let qn = n.unwrap_or(1).clamp(1, 4);
            m1 = (qn - 1) * 3 + 1;
            m2 = m1 + 2;
            label = format!("Quý {} năm {y}", ROMAN[(qn - 1) as usize]);
        }
        "half" => {
            let h = n.unwrap_or(1).clamp(1, 2);
            m1 = if h == 1 { 1 } else { 7 };
            m2 = if h == 1 { 6 } else { 12 };
            label = format!("{} năm {y}", if h == 1 { "6 tháng đầu" } else { "6 tháng cuối" });
        }
        "year" => {
            m1 = 1;
            m2 = 12;
            label = format!("Năm {y}");
        }
        "custom" => {
            let f = if is_ymd(g("from")) { g("from").to_string() } else { format!("{y}-01-01") };
            let to = if is_ymd(g("to")) { g("to").to_string() } else { format!("{y}-12-31") };
            let (a, b) = if f <= to { (f.clone(), to.clone()) } else { (to.clone(), f.clone()) };
            return (a, b, format!("Từ ngày {} đến ngày {}", vn_rev(&f), vn_rev(&to)));
        }
        _ => {
            let m = n.unwrap_or(cm).clamp(1, 12);
            m1 = m;
            m2 = m;
            label = format!("Tháng {} năm {y}", pad(m));
        }
    }
    if mode == "cutoff15" {
        let py = if m1 == 1 { y - 1 } else { y };
        let pm = if m1 == 1 { 12 } else { m1 - 1 };
        return (format!("{py}-{}-15", pad(pm)), format!("{y}-{}-14", pad(m2)), format!("{label} (số liệu từ 15/{}/{py} đến 14/{}/{y})", pad(pm), pad(m2)));
    }
    (format!("{y}-{}-01", pad(m1)), format!("{y}-{}-{}", pad(m2), pad(i64::from(days_in(y as i32, m2 as u8)))), label)
}

pub(super) async fn build_report(db: &SqlitePool, from: &str, to: &str, label: &str) -> Value {
    let to_end = format!("{to} 23:59:59");
    let cats = keys(&CATEGORY);
    let recs = all(db, "SELECT kind, category, result, is_group, group_size, host_id FROM ct_receptions WHERE deleted_at IS NULL AND received_at >= ? AND received_at <= ?", &[p_s(from), P::S(to_end)]).await;
    let people: i64 = recs.iter().map(|r| if truthy(r, "is_group") { io(r, "group_size").unwrap_or(1).max(1) } else { 1 }).sum();
    let cnt = |v: &[&Value], f: &dyn Fn(&Value) -> bool| v.iter().filter(|x| f(x)).count() as i64;
    let recs_r: Vec<&Value> = recs.iter().collect();

    let allp = all(db, "SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND received_date <= ?", &[p_s(to)]).await;
    let closed_day = |p: &Value| so(p, "closed_at").map(|c| c[..10].to_string());
    let prior: Vec<&Value> = allp.iter().filter(|p| s(p, "received_date").as_str() < from && closed_day(p).map_or(true, |c| c.as_str() >= from)).collect();
    let incoming: Vec<&Value> = allp.iter().filter(|p| s(p, "received_date").as_str() >= from).collect();
    let in_scope: Vec<&Value> = prior.iter().chain(incoming.iter()).copied().collect();
    let closed_in: Vec<&Value> = allp.iter().filter(|p| closed_day(p).is_some_and(|c| c.as_str() >= from && c.as_str() <= to)).collect();
    let open_at_end: Vec<&Value> = in_scope.iter().copied().filter(|p| closed_day(p).map_or(true, |c| c.as_str() > to)).collect();
    let accepted_in: Vec<&Value> = allp.iter().filter(|p| so(p, "accepted_date").is_some_and(|a| a.as_str() >= from && a.as_str() <= to)).collect();
    let resolved_in: Vec<&Value> = closed_in.iter().copied().filter(|p| s(p, "status") == "resolved").collect();
    let on_t = |p: &Value| so(p, "closed_due").map_or(true, |d| closed_day(p).unwrap_or_default() <= d);
    let due_of = |p: &Value| if so(p, "accepted_date").is_some() { so(p, "resolve_due") } else { so(p, "initial_due") };
    let overdue_end: Vec<&Value> = open_at_end.iter().copied().filter(|p| s(p, "status") != "suspended" && due_of(p).is_some_and(|d| d.as_str() < to)).collect();
    let followups = all(db, "SELECT f.kind FROM ct_followups f JOIN ct_petitions p ON p.id = f.petition_id AND p.deleted_at IS NULL WHERE f.date >= ? AND f.date <= ?", &[p_s(from), p_s(to)]).await;

    let mut rows: Vec<Value> = vec![];
    let mut g = |t: &str| rows.push(json!({ "group": true, "label": t }));
    g("I. Công tác tiếp công dân");
    let mut r = |l: String, v: Value, n: &str| rows.push(json!({ "label": l, "value": v, "note": n }));
    r("Tổng số lượt tiếp công dân".into(), json!(recs.len()), "lượt");
    r("Số người được tiếp".into(), json!(people), "người");
    r("Tiếp thường xuyên (Tổ Tiếp dân)".into(), json!(cnt(&recs_r, &|x| s(x, "kind") == "regular")), "lượt");
    r("Tiếp định kỳ của lãnh đạo Ban".into(), json!(cnt(&recs_r, &|x| s(x, "kind") == "periodic")), "lượt");
    r("Tiếp đột xuất".into(), json!(cnt(&recs_r, &|x| s(x, "kind") == "adhoc")), "lượt");
    r("Số đoàn đông người".into(), json!(cnt(&recs_r, &|x| truthy(x, "is_group"))), "đoàn");
    for k in keys(&RECEPTION_CATEGORY) {
        r(format!("Nội dung: {}", lab(&RECEPTION_CATEGORY, &k).to_lowercase()), json!(cnt(&recs_r, &|x| s(x, "category") == k)), "lượt");
    }
    for k in keys(&RECEPTION_RESULT) {
        r(format!("Kết quả: {}", lab(&RECEPTION_RESULT, &k).to_lowercase()), json!(cnt(&recs_r, &|x| s(x, "result") == k)), "lượt");
    }
    drop(r);
    let mut g2 = |t: &str| rows.push(json!({ "group": true, "label": t }));
    g2("II. Tiếp nhận, phân loại, xử lý đơn");
    let mut r = |l: String, v: Value, n: &str| rows.push(json!({ "label": l, "value": v, "note": n }));
    r("Tổng số đơn phải xử lý trong kỳ".into(), json!(in_scope.len()), "đơn");
    r("Đơn kỳ trước chuyển sang".into(), json!(prior.len()), "đơn");
    r("Đơn tiếp nhận trong kỳ".into(), json!(incoming.len()), "đơn");
    for k in keys(&SOURCE) {
        let n = cnt(&incoming, &|x| s(x, "source") == k);
        if n > 0 {
            r(format!("Nguồn: {}", lab(&SOURCE, &k).to_lowercase()), json!(n), "đơn");
        }
    }
    for k in &cats {
        r(format!("Đơn {}", lab(&CATEGORY, k).to_lowercase()), json!(cnt(&in_scope, &|x| &s(x, "category") == k)), "đơn");
    }
    r("Trong đó khiếu nại lần hai".into(), json!(cnt(&in_scope, &|x| s(x, "category") == "khieu_nai" && io(x, "complaint_round") == Some(2))), "đơn");
    r("Đơn có nhiều nội dung".into(), json!(cnt(&in_scope, &|x| truthy(x, "is_multi"))), "đơn");
    r("Đơn trùng, gửi nhiều lần".into(), json!(cnt(&incoming, &|x| io(x, "duplicate_of").is_some() || io(x, "times_sent").unwrap_or(1) > 1)), "đơn");
    r("Đơn đủ điều kiện xử lý".into(), json!(cnt(&incoming, &|x| io(x, "eligible") == Some(1))), "đơn");
    r("Đơn không đủ điều kiện xử lý".into(), json!(cnt(&incoming, &|x| io(x, "eligible") == Some(0))), "đơn");
    r("Đơn thuộc thẩm quyền của Ban".into(), json!(cnt(&in_scope, &|x| s(x, "authority") == "ban")), "đơn");
    r("Đơn không thuộc thẩm quyền của Ban".into(), json!(cnt(&in_scope, &|x| so(x, "authority").is_some_and(|a| a != "ban"))), "đơn");
    r("Đã thụ lý trong kỳ".into(), json!(accepted_in.len()), "đơn");
    for st in ["guided", "forwarded", "not_accepted", "returned", "filed", "withdrawn", "terminated"] {
        r(lab(&STATUS, st), json!(cnt(&closed_in, &|x| s(x, "status") == st)), "đơn");
    }
    drop(r);
    let mut g3 = |t: &str| rows.push(json!({ "group": true, "label": t }));
    g3("III. Kết quả giải quyết");
    let mut r = |l: String, v: Value, n: &str| rows.push(json!({ "label": l, "value": v, "note": n }));
    r("Đã giải quyết xong trong kỳ".into(), json!(resolved_in.len()), "đơn");
    for k in ["correct", "partly", "incorrect"] {
        r(format!("Khiếu nại, tố cáo {}", lab(&RESULT, k).to_lowercase()), json!(cnt(&resolved_in, &|x| matches!(s(x, "category").as_str(), "khieu_nai" | "to_cao") && s(x, "result_kind") == k)), "đơn");
    }
    for k in ["accepted", "explained"] {
        r(format!("Kiến nghị, phản ánh: {}", lab(&RESULT, k).to_lowercase()), json!(cnt(&resolved_in, &|x| matches!(s(x, "category").as_str(), "kien_nghi" | "phan_anh") && s(x, "result_kind") == k)), "đơn");
    }
    r("Đang giải quyết cuối kỳ".into(), json!(open_at_end.len()), "đơn");
    r("Trong đó tạm đình chỉ".into(), json!(cnt(&open_at_end, &|x| s(x, "status") == "suspended")), "đơn");
    r("Kết thúc xử lý đúng hạn trong kỳ".into(), json!(cnt(&closed_in, &|x| on_t(x))), "đơn");
    r("Kết thúc xử lý quá hạn trong kỳ".into(), json!(cnt(&closed_in, &|x| !on_t(x))), "đơn");
    r("Đang quá hạn tại thời điểm cuối kỳ".into(), json!(overdue_end.len()), "đơn");
    let rate = if closed_in.is_empty() {
        json!("")
    } else {
        let v = ((cnt(&closed_in, &|x| on_t(x)) as f64 / closed_in.len() as f64) * 1000.0).round() / 10.0;
        json!(if v.fract() == 0.0 { format!("{}%", v as i64) } else { format!("{v}%") })
    };
    r("Tỷ lệ đúng hạn".into(), rate, "");
    let fu: Vec<&Value> = followups.iter().collect();
    for k in keys(&FOLLOWUP_KIND) {
        if k != "other" {
            r(lab(&FOLLOWUP_KIND, &k), json!(cnt(&fu, &|x| s(x, "kind") == k)), "vụ việc");
        }
    }
    drop(r);

    let by_type: Vec<Value> = cats
        .iter()
        .map(|k| {
            let sc: Vec<&&Value> = in_scope.iter().filter(|x| &s(x, "category") == k).collect();
            let c: Vec<&&Value> = closed_in.iter().filter(|x| &s(x, "category") == k).collect();
            json!({
                "category": k, "label": lab(&CATEGORY, k), "total": sc.len(), "prior": sc.iter().filter(|x| s(x, "received_date").as_str() < from).count(),
                "incoming": sc.iter().filter(|x| s(x, "received_date").as_str() >= from).count(),
                "resolved": c.iter().filter(|x| s(x, "status") == "resolved").count(), "closed_other": c.iter().filter(|x| s(x, "status") != "resolved").count(),
                "open": open_at_end.iter().filter(|x| &s(x, "category") == k).count(), "on_time": c.iter().filter(|x| on_t(x)).count(), "late": c.iter().filter(|x| !on_t(x)).count(),
            })
        })
        .collect();
    let mut sorted: Vec<&Value> = in_scope.clone();
    sorted.sort_by(|a, b| s(a, "received_date").cmp(&s(b, "received_date")).then(vi(a, "id").cmp(&vi(b, "id"))));
    let mut list = vec![];
    for p in sorted {
        let cat = format!("{}{}", lab(&CATEGORY, &s(p, "category")), if s(p, "category") == "khieu_nai" && io(p, "complaint_round") == Some(2) { " lần hai" } else { "" });
        let st = lab(&STATUS, &s(p, "status"));
        list.push(json!({
            "code": p["code"], "received_date": p["received_date"], "category": cat, "source": lab(&SOURCE, &s(p, "source")),
            "status": if st.is_empty() { s(p, "status") } else { st }, "accepted_date": s(p, "accepted_date"), "due": due_of(p).unwrap_or_default(),
            "closed": closed_day(p).unwrap_or_default(), "on_time": if closed_day(p).is_some() { if on_t(p) { "Đúng hạn" } else { "Quá hạn" } } else { "" },
            "result": so(p, "result_kind").map(|k| lab(&RESULT, &k)).unwrap_or_default(), "handler": user_name(db, io(p, "handler_id")).await,
        }));
    }
    json!({
        "range": { "from": from, "to": to, "label": label }, "rows": rows, "byType": by_type, "list": list,
        "totals": { "receptions": recs.len(), "people": people, "petitions": in_scope.len(), "incoming": incoming.len(), "resolved": resolved_in.len(), "open": open_at_end.len(), "overdue": overdue_end.len() },
    })
}

pub(super) async fn report(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(can_report(&u), "Bạn không có quyền xem báo cáo tiếp công dân, xử lý đơn thư")?;
    let c = cfg(&db).await;
    let (from, to, label) = period_range(&q, &s(&c, "report_period"));
    ok(build_report(&db, &from, &to, &label).await)
}
