//! Bảng điều hành — phần bổ sung chỉ có ở Rust: tiến độ dự án / giải ngân vốn, widget tự đặt câu hỏi dữ liệu,
//! xuất Excel và bản tóm tắt gửi định kỳ.
//!
//! Kiểm quyền: mọi tuyến cần quyền xem bảng điều hành (khách phải được mở phân hệ). Số liệu theo phạm vi
//! phòng của NGƯỜI XEM. Số liệu dự án thêm quyền của chính phân hệ nguồn: `ipm.view` mới thấy dự án, chỉ
//! `ipm.manage`/`ipm.finance` thấy tiền (quản trị `*` không tự có); `gpmb.view` mới thấy số hộ.

use super::*;
use axum::routing::post;

pub(super) const EXTRA_WIDGETS: &[(&str, &str, &str)] = &[
    ("projects", "Tiến độ dự án, giải ngân vốn", "Theo phân hệ Dự án đầu tư và Bồi thường, giải phóng mặt bằng"),
    ("kpi_rank", "Xếp loại KPI theo phòng", "Số người theo mức A/B/C/D và xu hướng 4 quý"),
    ("query", "Câu hỏi dữ liệu", "Chọn nguồn, cách nhóm và kiểu biểu đồ"),
];

/// (nguồn, nhãn, bảng, biểu thức ngày, cột phòng, điều kiện gốc, [(mã nhóm, nhãn nhóm, biểu thức)]).
type Source = (&'static str, &'static str, &'static str, &'static str, &'static str, &'static str, &'static [(&'static str, &'static str, &'static str)]);

const DEPT_NAME: &str = "(SELECT name FROM departments d WHERE d.id = x.dept)";

const SOURCES: &[Source] = &[
    ("tasks", "Công việc", "tasks", "t.created_at", "t.department_id", "t.deleted_at IS NULL AND t.parent_id IS NULL",
        &[("status", "Trạng thái", "t.status"), ("department", "Phòng", "t.department_id"), ("month", "Tháng tạo", "substr(t.created_at, 1, 7)")]),
    ("requests", "Đề xuất", "req_requests", "COALESCE(t.submitted_at, t.created_at)", "t.department_id", "t.deleted_at IS NULL AND t.status <> 'draft'",
        &[("status", "Trạng thái", "t.status"), ("department", "Phòng", "t.department_id"), ("type", "Loại đề xuất", "COALESCE(t.type_name, 'Khác')"), ("month", "Tháng gửi", "substr(COALESCE(t.submitted_at, t.created_at), 1, 7)")]),
    ("docs", "Văn bản đến", "doc_incoming", "t.received_date", "t.main_dept_id", "t.deleted_at IS NULL AND t.secrecy = 'normal'",
        &[("status", "Trạng thái", "t.status"), ("department", "Phòng chủ trì", "t.main_dept_id"), ("month", "Tháng đến", "substr(t.received_date, 1, 7)")]),
    ("timeoff", "Nghỉ phép, công tác", "to_requests", "t.from_date", "t.department_id", "t.deleted_at IS NULL AND t.status = 'approved'",
        &[("type", "Loại đơn", "t.type_name"), ("department", "Phòng", "t.department_id"), ("month", "Tháng", "substr(t.from_date, 1, 7)")]),
];

const CHARTS: &[&str] = &["bar", "donut", "table"];

pub(super) fn source_of(key: &str) -> Option<&'static Source> {
    SOURCES.iter().find(|s| s.0 == key)
}

/// Cấu hình widget câu hỏi hợp lệ (nguồn + nhóm trong danh sách trắng) — trả bản đã làm sạch.
pub(super) fn clean_query(q: &Value) -> Option<Value> {
    let src = source_of(q.get("source")?.as_str()?)?;
    let group = q.get("group")?.as_str()?;
    src.6.iter().find(|g| g.0 == group)?;
    let chart = q.get("chart").and_then(Value::as_str).filter(|c| CHARTS.contains(c)).unwrap_or("bar");
    let title: String = q.get("title").and_then(Value::as_str).unwrap_or_default().trim().chars().take(80).collect();
    Some(json!({"source": src.0, "group": group, "chart": chart, "title": title}))
}

fn label_of(source: &str, group: &str, key: &str) -> Option<&'static str> {
    if group != "status" {
        return None;
    }
    let map: &[(&str, &str)] = match source {
        "tasks" => &[("todo", "Chưa làm"), ("doing", "Đang làm"), ("review", "Chờ duyệt"), ("done", "Hoàn thành"), ("cancelled", "Đã hủy")],
        "requests" => &[("pending", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Từ chối"), ("returned", "Trả lại"), ("cancelled", "Đã hủy")],
        "docs" => &[("registered", "Đã vào sổ"), ("pending_direction", "Chờ chỉ đạo"), ("processing", "Đang xử lý"), ("completed", "Hoàn thành"), ("done", "Hoàn thành")],
        _ => &[],
    };
    map.iter().find(|m| m.0 == key).map(|m| m.1)
}

async fn gate(st: &AppState, user: &User) -> Result<(), Response> {
    guard_guest(&st.pg, user).await?;
    if !can_dash(user) {
        return Err(forbidden("Bạn không có quyền thực hiện thao tác này"));
    }
    Ok(())
}

fn range(q: &HashMap<String, String>) -> Result<(String, String), Response> {
    let td = now_str()[..10].to_string();
    let from = q.get("from").filter(|v| is_date(v)).cloned().unwrap_or_else(|| format!("{}-01-01", &td[..4]));
    let to = q.get("to").filter(|v| is_date(v)).cloned().unwrap_or(td);
    if from > to {
        return Err(bad("Ngày bắt đầu phải trước ngày kết thúc"));
    }
    Ok((from, to))
}

fn dept_param(q: &HashMap<String, String>) -> Option<i64> {
    q.get("department_id").filter(|v| !v.is_empty()).map(|v| v.parse().unwrap_or(-1))
}

async fn extra_widgets(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    guard_guest(&st.pg, &user).await?;
    let can = can_dash(&user);
    let projects = can && (crate::ipm::IpmService::can_view(&user) || crate::gpmb::GpmbService::new(st.pg.clone()).access(&user).await.can_view());
    let widgets: Vec<Value> = EXTRA_WIDGETS
        .iter()
        .map(|(key, label, desc)| {
            let available = match *key { "projects" => projects, _ => can };
            json!({"key": key, "label": label, "description": desc, "scope": "dashboard", "available": available})
        })
        .collect();
    let sources: Vec<Value> = SOURCES
        .iter()
        .map(|s| json!({"key": s.0, "label": s.1, "groups": s.6.iter().map(|g| json!({"key": g.0, "label": g.1})).collect::<Vec<_>>()}))
        .collect();
    Ok(Json(json!({"widgets": widgets, "sources": sources, "charts": CHARTS})).into_response())
}

/// Đếm theo một chiều của nguồn đã chọn, trong phạm vi phòng và khoảng ngày của người xem.
pub(super) async fn run_query(svc: &DashboardService, sc: &Scope, src: &Source, group: &str, from: &str, to: &str) -> Result<Vec<Value>, sqlx::Error> {
    let Some(g) = src.6.iter().find(|g| g.0 == group) else { return Ok(vec![]) };
    if !svc.has_tables(&[src.2]).await? {
        return Ok(vec![]);
    }
    let (d_sql, d_p) = sc.in_dept(src.4);
    let by_dept = group == "department";
    let label = if by_dept { DEPT_NAME.replace("x.dept", "x.k") } else { "x.k".to_string() };
    let order = if group == "month" { "x.k" } else { "x.n DESC, x.k" };
    let sql = format!(
        "SELECT json_object('key', x.k, 'label', {label}, 'n', x.n) FROM (SELECT {expr} AS k, COUNT(*) AS n FROM {table} t \
         WHERE {base} AND substr({date}, 1, 10) BETWEEN ? AND ?{d_sql} GROUP BY 1) x ORDER BY {order} LIMIT 50",
        expr = g.2, table = src.2, base = src.5, date = src.3,
    );
    let mut ps = vec![s(from), s(to)];
    ps.extend(d_p);
    let mut rows = svc.rows(sql, &ps).await?;
    for r in &mut rows {
        let key = match &r["key"] {
            Value::String(x) => x.clone(),
            Value::Null => String::new(),
            v => v.to_string(),
        };
        if let Some(l) = label_of(src.0, group, &key) {
            r["label"] = json!(l);
        }
        if r["label"].is_null() || r["label"] == json!("") {
            r["label"] = json!("Chưa xác định");
        }
    }
    Ok(rows)
}

async fn query(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<HashMap<String, String>>) -> Result<Response, Response> {
    gate(&st, &user).await?;
    let src = q.get("source").and_then(|k| source_of(k)).ok_or_else(|| bad("Nguồn dữ liệu không hợp lệ"))?;
    let group = q.get("group").filter(|g| src.6.iter().any(|x| x.0 == g.as_str())).ok_or_else(|| bad("Cách nhóm không hợp lệ"))?;
    let (from, to) = range(&q)?;
    let sc = st.dashboard.scope_of(&user, dept_param(&q)).await.map_err(|(c, m)| err(c, &m))?;
    let rows = run_query(&st.dashboard, &sc, src, group, &from, &to).await.map_err(db_err)?;
    let total: i64 = rows.iter().map(|r| int(r, "n")).sum();
    Ok(Json(json!({"source": src.0, "group": group, "from": from, "to": to, "scope": sc.label, "total": total, "rows": rows})).into_response())
}

// ── Tiến độ dự án, giải ngân vốn ─────────────────────────────────────────────────────────────
async fn ipm_part(st: &AppState, user: &User, year: i64, dept: Option<i64>) -> Result<Option<Value>, sqlx::Error> {
    let svc = &st.dashboard;
    if !crate::ipm::IpmService::can_view(user) || !svc.has_tables(&["ipm_projects", "ipm_capital_plans", "ipm_disbursements", "ipm_milestones"]).await? {
        return Ok(None);
    }
    let ipm = crate::ipm::IpmService::new(st.pg.clone());
    let money = crate::ipm::IpmService::can_values(user);
    let mut plan: HashMap<i64, i64> = HashMap::new();
    let mut paid: HashMap<i64, i64> = HashMap::new();
    let opts = ipm.options().await;
    if money {
        let cat = ipm.cat().await;
        for r in ipm.capital_summary(&opts, &cat, year, None, None, None).await {
            *plan.entry(r.project_id).or_default() += r.plan;
            *paid.entry(r.project_id).or_default() += r.disbursed;
        }
    }
    let (cond, ps) = match dept {
        Some(d) => (" AND p.department_id = ?", vec![P::I(d)]),
        None => ("", vec![]),
    };
    let mut all_ps = vec![s(&now_str()[..10])];
    all_ps.extend(ps);
    let rows = svc.rows(format!(
        "SELECT json_object('id', p.id, 'code', p.code, 'name', p.name, 'progress', p.progress_pct, 'phase', p.phase, \
           'late_milestones', (SELECT COUNT(*) FROM ipm_milestones m WHERE m.project_id = p.id AND m.deleted_at IS NULL AND m.actual_date IS NULL AND m.planned_date < ?)) \
         FROM ipm_projects p WHERE p.deleted_at IS NULL AND p.status = 'active'{cond} ORDER BY p.code LIMIT 200"
    ), &all_ps).await?;
    let (mut t_plan, mut t_paid, mut t_prog, mut t_late, mut late_disb) = (0i64, 0i64, 0f64, 0i64, 0i64);
    let mut list = vec![];
    for mut p in rows {
        let id = int(&p, "id");
        t_prog += p["progress"].as_f64().unwrap_or(0.0);
        if int(&p, "late_milestones") > 0 {
            t_late += 1;
        }
        if money {
            let (pl, pd) = (plan.get(&id).copied().unwrap_or(0), paid.get(&id).copied().unwrap_or(0));
            let flag = crate::ipm::IpmService::late_flag(&opts, year, pl, pd);
            t_plan += pl;
            t_paid += pd;
            if flag.late {
                late_disb += 1;
            }
            p["plan"] = json!(pl);
            p["disbursed"] = json!(pd);
            p["rate"] = json!(rate(pd, pl));
            p["late"] = json!(flag.late);
        }
        p["link"] = json!(format!("/ipm/projects/{id}"));
        list.push(p);
    }
    let n = list.len() as i64;
    let mut totals = json!({"count": n, "avg_progress": if n > 0 { (t_prog / n as f64 * 10.0).round() / 10.0 } else { 0.0 }, "late_milestones": t_late});
    if money {
        totals["plan"] = json!(t_plan);
        totals["disbursed"] = json!(t_paid);
        totals["rate"] = json!(rate(t_paid, t_plan));
        totals["late_disbursement"] = json!(late_disb);
    }
    Ok(Some(json!({"year": year, "money": money, "totals": totals, "items": list, "link": "/ipm"})))
}

async fn gpmb_part(st: &AppState, user: &User) -> Result<Option<Value>, sqlx::Error> {
    let svc = &st.dashboard;
    let access = crate::gpmb::GpmbService::new(st.pg.clone()).access(user).await;
    if !access.can_view() || !svc.has_tables(&["gpmb_cases"]).await? {
        return Ok(None);
    }
    // Chỉ số đếm theo dự án, không có họ tên, địa chỉ hay số tiền.
    let name = if svc.has_tables(&["ipm_projects"]).await? {
        "(SELECT p.name FROM ipm_projects p WHERE p.id = c.project_id)"
    } else {
        "NULL"
    };
    let rows = svc.rows(format!(
        "SELECT json_object('project_id', c.project_id, 'name', {name}, 'cases', COUNT(*), \
           'handed_over', SUM(CASE WHEN c.handover_date IS NOT NULL AND c.handover_date <> '' THEN 1 ELSE 0 END), \
           'issues', SUM(CASE WHEN c.issue_type IS NOT NULL AND c.issue_type <> '' THEN 1 ELSE 0 END)) \
         FROM gpmb_cases c WHERE c.deleted_at IS NULL GROUP BY c.project_id ORDER BY COUNT(*) DESC LIMIT 50"
    ), &[]).await?;
    let (cases, done): (i64, i64) = rows.iter().fold((0, 0), |a, r| (a.0 + int(r, "cases"), a.1 + int(r, "handed_over")));
    let items: Vec<Value> = rows.into_iter().map(|mut r| {
        r["rate"] = json!(rate(int(&r, "handed_over"), int(&r, "cases")));
        if r["name"].is_null() {
            r["name"] = json!(format!("Dự án #{}", int(&r, "project_id")));
        }
        r
    }).collect();
    Ok(Some(json!({"totals": {"cases": cases, "handed_over": done, "rate": rate(done, cases)}, "items": items, "link": "/gpmb"})))
}

async fn projects(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<HashMap<String, String>>) -> Result<Response, Response> {
    gate(&st, &user).await?;
    let year: i64 = q.get("year").and_then(|v| v.parse().ok()).filter(|y| (2000..=2100).contains(y)).unwrap_or_else(|| now_str()[..4].parse().unwrap_or(2000));
    // Lọc phòng chỉ nhận phòng nằm trong phạm vi bảng điều hành của người xem.
    let dept = dept_param(&q);
    if dept.is_some() {
        st.dashboard.scope_of(&user, dept).await.map_err(|(c, m)| err(c, &m))?;
    }
    let ipm = section("ipm", ipm_part(&st, &user, year, dept).await);
    let gpmb = section("gpmb", gpmb_part(&st, &user).await);
    Ok(Json(json!({"ipm": ipm, "gpmb": gpmb, "generated_at": now_str()})).into_response())
}

// ── Xuất Excel ───────────────────────────────────────────────────────────────────────────────
/// Trải số liệu bảng điều hành thành các dòng [Mục, Nội dung, Chỉ tiêu, Giá trị].
pub(super) fn export_rows(d: &Value) -> Vec<Vec<String>> {
    let cell = |v: &Value| match v {
        Value::Null => String::new(),
        Value::String(x) => x.clone(),
        v => v.to_string(),
    };
    let mut out: Vec<Vec<String>> = vec![];
    let mut push = |a: &str, b: &str, c: &str, v: String| out.push(vec![a.into(), b.into(), c.into(), v]);
    push("Chung", "", "Phạm vi", cell(&d["scope"]["label"]));
    push("Chung", "", "Từ ngày", cell(&d["range"]["from"]));
    push("Chung", "", "Đến ngày", cell(&d["range"]["to"]));
    push("Chung", "", "Lập lúc", cell(&d["generated_at"]));
    const TASK: [(&str, &str); 6] = [("open", "Đang mở"), ("review", "Chờ duyệt"), ("overdue", "Quá hạn"), ("done", "Hoàn thành trong kỳ"), ("on_time", "Đúng hạn"), ("on_time_rate", "Tỷ lệ đúng hạn (%)")];
    for r in d["tasks"]["rows"].as_array().into_iter().flatten() {
        for (k, l) in TASK {
            push("Công việc theo phòng", &cell(&r["name"]), l, cell(&r[k]));
        }
    }
    for (k, l) in TASK {
        push("Công việc theo phòng", "Cộng", l, cell(&d["tasks"]["totals"][k]));
    }
    let totals: [(&str, &str, &[(&str, &str)]); 3] = [
        ("requests", "Đề xuất – phê duyệt", &[("pending", "Chờ duyệt"), ("overdue", "Quá hạn"), ("returned", "Trả lại"), ("submitted", "Gửi trong kỳ"), ("approved", "Duyệt trong kỳ"), ("rejected", "Từ chối trong kỳ")]),
        ("workflow", "Phiếu quy trình", &[("active", "Đang xử lý"), ("overdue", "Quá hạn bước"), ("done", "Hoàn thành trong kỳ"), ("failed", "Thất bại trong kỳ")]),
        ("docs", "Văn bản đến", &[("open", "Đang xử lý"), ("overdue", "Quá hạn"), ("due_soon", "Sắp đến hạn"), ("received", "Đến trong kỳ")]),
    ];
    for (key, title, fields) in totals {
        for (k, l) in fields {
            push(title, "", l, cell(&d[key]["totals"][*k]));
        }
    }
    push("Lịch họp tuần này", "", "Số cuộc họp", cell(&d["meetings"]["total"]));
    push("Nghỉ phép, công tác hôm nay", "", "Số người vắng", cell(&d["timeoff"]["total"]));
    push("Nghỉ phép, công tác hôm nay", "", "Đơn chờ duyệt", cell(&d["timeoff"]["pending"]));
    out
}

async fn export(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<HashMap<String, String>>) -> Result<Response, Response> {
    gate(&st, &user).await?;
    let data = build_dashboard(&st.dashboard, &user, &q).await.map_err(|(c, m)| err(c, &m))?;
    let bytes = crate::docgen::xlsx_bytes("Bang dieu hanh", &["Mục", "Nội dung", "Chỉ tiêu", "Giá trị"], &export_rows(&data)).map_err(|e| {
        tracing::error!("dashboard: xuất Excel: {e}");
        ise()
    })?;
    let name = format!("bang-dieu-hanh-{}-{}.xlsx", data["range"]["from"].as_str().unwrap_or(""), data["range"]["to"].as_str().unwrap_or(""));
    record(&st, user.id, "dashboard.exported", "dashboard.export", 0, "Xuất bảng điều hành ra Excel".into()).await;
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")),
        ],
        bytes,
    )
        .into_response())
}

// ── Bản tóm tắt định kỳ ──────────────────────────────────────────────────────────────────────
/// Nội dung một bản tóm tắt: chỉ số đếm, không có tên người hay tiêu đề hồ sơ.
pub(super) fn digest_text(d: &Value) -> String {
    let n = |a: &str, b: &str| d[a]["totals"][b].as_i64().unwrap_or(0);
    format!(
        "{}: việc đang mở {}, quá hạn {} · đề xuất chờ duyệt {} · phiếu quy trình quá hạn {} · văn bản quá hạn {} · họp tuần này {} · vắng hôm nay {}",
        d["scope"]["label"].as_str().unwrap_or(""),
        n("tasks", "open"), n("tasks", "overdue"), n("requests", "pending"), n("workflow", "overdue"), n("docs", "overdue"),
        d["meetings"]["total"].as_i64().unwrap_or(0), d["timeoff"]["total"].as_i64().unwrap_or(0),
    )
}

/// Dựng nội dung theo quyền HIỆN TẠI của người nhận; mất quyền hoặc bị khóa thì không gửi.
async fn digest_for(svc: &DashboardService, uid: i64) -> Option<String> {
    let user = platform_core::rbac::load_user(&svc.pg, uid).await.ok().flatten()?;
    if !can_dash(&user) || guard_guest(&svc.pg, &user).await.is_err() {
        return None;
    }
    let data = build_dashboard(svc, &user, &HashMap::new()).await.ok()?;
    Some(digest_text(&data))
}

async fn notify_digest(pg: &PgPool, uid: i64, body: &str) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, created_at) VALUES (?, 'dashboard.digest', 'Tóm tắt bảng điều hành', ?, '/dashboard', ?)")
        .bind(uid)
        .bind(body)
        .bind(now_str())
        .execute(pg)
        .await?;
    Ok(())
}

/// Đến lịch chưa: đúng thứ, đã tới giờ, hôm nay chưa gửi.
pub(super) fn is_due(weekday: i64, hour: i64, last: Option<&str>, now: &str) -> bool {
    let Some(today) = parse_ymd(&now[..10]) else { return false };
    let wd = today.weekday().number_from_monday() as i64;
    let h: i64 = now.get(11..13).and_then(|x| x.parse().ok()).unwrap_or(0);
    wd == weekday && h >= hour && last != Some(&now[..10])
}

pub(super) async fn digest_tick(svc: &DashboardService, now: &str) -> Result<usize, sqlx::Error> {
    let rows: Vec<(i64, i64, i64, Option<String>)> = sqlx::query_as("SELECT user_id, weekday, hour, last_sent_on FROM rs_dash_digests WHERE enabled = 1").fetch_all(&svc.pg).await?;
    let mut sent = 0;
    for (uid, weekday, hour, last) in rows {
        if !is_due(weekday, hour, last.as_deref(), now) {
            continue;
        }
        // Giữ chỗ trước khi dựng: hai tiến trình cùng chạy cũng chỉ một bên gửi.
        let claimed = sqlx::query("UPDATE rs_dash_digests SET last_sent_on = ?1 WHERE user_id = ?2 AND COALESCE(last_sent_on, '') <> ?1")
            .bind(&now[..10])
            .bind(uid)
            .execute(&svc.pg)
            .await?
            .rows_affected();
        if claimed == 0 {
            continue;
        }
        if let Some(body) = digest_for(svc, uid).await {
            notify_digest(&svc.pg, uid, &body).await?;
            sent += 1;
        }
    }
    Ok(sent)
}

pub(crate) fn start_digest(svc: DashboardService) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(600));
        loop {
            tick.tick().await;
            if let Err(e) = digest_tick(&svc, &now_str()).await {
                tracing::error!("dashboard.digest: {e}");
            }
        }
    });
}

async fn digest_json(pg: &PgPool, uid: i64) -> Result<Value, Response> {
    let row: Option<(i64, i64, i64, Option<String>)> = sqlx::query_as("SELECT enabled, weekday, hour, last_sent_on FROM rs_dash_digests WHERE user_id = ?")
        .bind(uid)
        .fetch_optional(pg)
        .await
        .map_err(db_err)?;
    let (enabled, weekday, hour, last) = row.unwrap_or((0, 1, 7, None));
    Ok(json!({"enabled": enabled != 0, "weekday": weekday, "hour": hour, "last_sent_on": last}))
}

async fn digest_get(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    gate(&st, &user).await?;
    Ok(Json(digest_json(&st.pg, user.id).await?).into_response())
}

async fn digest_put(State(st): State<AppState>, AuthUser(user): AuthUser, headers: HeaderMap, Json(b): Json<Value>) -> Result<Response, Response> {
    require_csrf(&headers)?;
    gate(&st, &user).await?;
    let enabled = b.get("enabled").and_then(Value::as_bool).ok_or_else(|| bad("Thiếu trạng thái bật/tắt"))?;
    let weekday = b.get("weekday").and_then(Value::as_i64).filter(|v| (1..=7).contains(v)).ok_or_else(|| bad("Thứ trong tuần không hợp lệ"))?;
    let hour = b.get("hour").and_then(Value::as_i64).filter(|v| (0..=23).contains(v)).ok_or_else(|| bad("Giờ gửi không hợp lệ"))?;
    sqlx::query("INSERT INTO rs_dash_digests (user_id, enabled, weekday, hour, updated_at) VALUES (?, ?, ?, ?, ?) \
                 ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, weekday = excluded.weekday, hour = excluded.hour, updated_at = excluded.updated_at")
        .bind(user.id)
        .bind(enabled as i64)
        .bind(weekday)
        .bind(hour)
        .bind(now_str())
        .execute(&st.pg)
        .await
        .map_err(db_err)?;
    Ok(Json(digest_json(&st.pg, user.id).await?).into_response())
}

/// Gửi thử ngay cho CHÍNH mình.
async fn digest_test(State(st): State<AppState>, AuthUser(user): AuthUser, headers: HeaderMap) -> Result<Response, Response> {
    require_csrf(&headers)?;
    gate(&st, &user).await?;
    let data = build_dashboard(&st.dashboard, &user, &HashMap::new()).await.map_err(|(c, m)| err(c, &m))?;
    let body = digest_text(&data);
    notify_digest(&st.pg, user.id, &body).await.map_err(db_err)?;
    Ok(Json(json!({"ok": true, "body": body})).into_response())
}

pub(super) fn routes(r: Router<AppState>) -> Router<AppState> {
    r.route("/api/dashboard/extra-widgets", get(extra_widgets))
        .route("/api/dashboard/query", get(query))
        .route("/api/dashboard/projects", get(projects))
        .route("/api/dashboard/export", get(export))
        .route("/api/dashboard/digest", get(digest_get).put(digest_put))
        .route("/api/dashboard/digest/test", post(digest_test))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cau_hoi_du_lieu_chi_nhan_danh_sach_trang() {
        let ok = clean_query(&json!({"source": "tasks", "group": "status", "chart": "donut", "title": " Việc "})).unwrap();
        assert_eq!(ok, json!({"source": "tasks", "group": "status", "chart": "donut", "title": "Việc"}));
        assert_eq!(clean_query(&json!({"source": "tasks", "group": "month", "chart": "radar"})).unwrap()["chart"], "bar");
        for bad in [json!({"source": "users", "group": "status"}), json!({"source": "tasks", "group": "t.title"}), json!({"source": "tasks"})] {
            assert!(clean_query(&bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn lich_tom_tat_dung_thu_dung_gio_moi_ngay_mot_lan() {
        // 2026-12-21 là thứ Hai.
        assert!(is_due(1, 7, None, "2026-12-21 07:05:00"));
        assert!(is_due(1, 7, Some("2026-12-14"), "2026-12-21 23:00:00"));
        assert!(!is_due(1, 7, None, "2026-12-21 06:59:00"));
        assert!(!is_due(2, 7, None, "2026-12-21 08:00:00"));
        assert!(!is_due(1, 7, Some("2026-12-21"), "2026-12-21 08:00:00"));
    }

    #[test]
    fn xuat_excel_co_dong_cong_va_pham_vi() {
        let d = json!({"scope": {"label": "Toàn Ban"}, "range": {"from": "2026-12-01", "to": "2026-12-25"},
            "tasks": {"rows": [{"name": "Phòng A", "open": 2}], "totals": {"open": 2}}, "requests": {"totals": {"pending": 3}}});
        let rows = export_rows(&d);
        assert!(rows.iter().any(|r| r[2] == "Phạm vi" && r[3] == "Toàn Ban"));
        assert!(rows.iter().any(|r| r[1] == "Cộng" && r[2] == "Đang mở" && r[3] == "2"));
        assert!(rows.iter().any(|r| r[0] == "Đề xuất – phê duyệt" && r[2] == "Chờ duyệt" && r[3] == "3"));
        assert!(digest_text(&d).contains("đề xuất chờ duyệt 3"));
    }
}
