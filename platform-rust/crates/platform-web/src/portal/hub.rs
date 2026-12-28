//! Cổng — phần "bàn làm việc": kho ứng dụng theo vai trò, ghim lối tắt + tùy chọn cá nhân, trung tâm
//! "Cần bạn xử lý", lối tắt cấp cơ quan và tìm nhanh (Ctrl+K). Tuyến chỉ có ở Rust.
//!
//! Kiểm quyền: mọi tuyến qua `gate` của cổng (đăng nhập, hết hạn, khách, đổi mật khẩu). Danh mục ứng dụng
//! do MÁY CHỦ lọc theo quyền; tùy chọn cá nhân gắn đúng `user.id`; việc cần xử lý chỉ đếm bản ghi mà chính
//! người xem là người duyệt/xử lý (hoặc được ủy quyền); kết quả tìm kiếm gọi lại kiểm quyền từng bản ghi.

use super::*;
use platform_core::entity::EntityAccess;

/// Quyền quản trị danh mục lối tắt của cơ quan.
const PERM_LINKS: &str = "admin.settings.manage";
pub(super) const MAX_PINS: usize = 8;
const MAX_LINKS: i64 = 30;

/// (đường dẫn giao diện, mã phân hệ, nhãn, biểu tượng, nhóm, quyền — còn một quyền là được vào).
type App = (&'static str, &'static str, &'static str, &'static str, usize, &'static [&'static str]);

const GROUPS: [(&str, &str); 4] = [
    ("core", "Cốt lõi"),
    ("people", "Nhân sự"),
    ("office", "Văn phòng & Điều hành"),
    ("ops", "Nghiệp vụ & Tự động"),
];

const ADMIN_PERMS: &[&str] = &[
    "admin.users.view", "admin.users.manage", "admin.departments.manage", "admin.settings.manage", "admin.groups.manage",
    "admin.api.manage", "admin.backup.manage", "admin.handover.manage", "admin.usage.view", "admin.audit.view",
];

pub(super) const APPS: &[App] = &[
    ("/news", "news", "Bảng tin", "newspaper", 0, &[]),
    ("/tasks", "tasks", "Công việc", "tasks", 0, &[]),
    ("/requests", "requests", "Đề xuất", "send", 0, &[]),
    ("/dashboard", "dashboard", "Bảng điều hành", "chart", 0, &[]),
    ("/portal", "portal", "Cổng thông tin", "grid", 0, &[]),
    ("/hrm", "hrm", "Hồ sơ nhân sự", "users", 1, &[]),
    ("/timeoff", "timeoff", "Nghỉ phép", "calendar", 1, &[]),
    ("/attendance", "attendance", "Chấm công", "clock", 1, &[]),
    ("/onboarding", "onboarding", "Hội nhập", "userCheck", 1, &[]),
    ("/training", "training", "Đào tạo", "book", 1, &["training.view"]),
    ("/recruit", "recruit", "Tuyển dụng", "briefcase", 1, &[]),
    ("/kpi", "kpi", "KPI", "target", 1, &[]),
    ("/payroll", "payroll", "Tiền lương", "banknote", 1, &[]),
    ("/docs", "docs", "Văn thư", "file", 2, &[]),
    ("/drive", "drive", "Kho tệp", "folder", 2, &[]),
    ("/esign", "esign", "Ký số", "pen", 2, &["esign.use"]),
    ("/chat", "chat", "Tin nhắn", "comment", 2, &[]),
    ("/meetings", "meetings", "Cuộc họp", "video", 2, &[]),
    ("/booking", "booking", "Đặt phòng & xe", "pin", 2, &[]),
    ("/goals", "goals", "Mục tiêu OKR", "flag", 2, &[]),
    ("/assets", "assets", "Tài sản", "box", 2, &[]),
    ("/tables", "tables", "Bảng dữ liệu", "table", 2, &[]),
    ("/delegation", "delegation", "Ủy quyền", "key", 2, &[]),
    ("/workflow", "workflow", "Quy trình", "workflow", 3, &[]),
    ("/automation", "automation", "Tự động hóa", "zap", 3, &["automation.manage"]),
    ("/citizen", "citizen", "Tiếp công dân", "landmark", 3, &[]),
    ("/gpmb", "gpmb", "Giải phóng mặt bằng", "hardhat", 3, &["gpmb.view"]),
    ("/ipm", "ipm", "Dự án đầu tư", "kanban", 3, &["ipm.view"]),
    ("/admin", "admin", "Quản trị", "settings", 3, ADMIN_PERMS),
];

/// Ứng dụng người này được thấy. `guest`: `Some(phân hệ được mở)` với tài khoản khách.
pub(super) fn allowed_apps(can: impl Fn(&str) -> bool, guest: Option<&[String]>) -> Vec<&'static App> {
    APPS.iter()
        .filter(|a| a.5.is_empty() || a.5.iter().any(|p| can(p)))
        .filter(|a| guest.is_none_or(|g| g.iter().any(|m| m == a.1)))
        .collect()
}

fn app_json(a: &App, pinned: bool) -> Value {
    json!({"path": a.0, "module": a.1, "label": a.2, "icon": a.3, "pinned": pinned})
}

// ── Tùy chọn cá nhân ─────────────────────────────────────────────────────────────────────────
fn str_list(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

/// Làm sạch danh sách chuỗi ngắn: bỏ rỗng, bỏ trùng, giữ thứ tự, cắt trần.
pub(super) fn clean_list(v: &Value, max: usize) -> Result<Vec<String>, &'static str> {
    let arr = v.as_array().ok_or("Danh sách không hợp lệ")?;
    let mut out: Vec<String> = vec![];
    for x in arr {
        let s = x.as_str().ok_or("Danh sách không hợp lệ")?.trim();
        if !s.is_empty() && s.len() <= 60 && !out.iter().any(|o| o == s) {
            out.push(s.to_string());
        }
    }
    if out.len() > max {
        return Err("Danh sách quá dài");
    }
    Ok(out)
}

struct Prefs {
    pinned: Vec<String>,
    hidden: Vec<String>,
    order: Vec<String>,
    home_board: Option<i64>,
}

async fn load_prefs(db: &SqlitePool, uid: i64) -> DbR<Prefs> {
    let r = q1(db, "SELECT pinned, hidden_blocks, block_order, home_board_id FROM rs_portal_user_prefs WHERE user_id = ?", &[P::I(uid)]).await?.unwrap_or(json!({}));
    Ok(Prefs {
        pinned: str_list(&s_of(&r, "pinned")),
        hidden: str_list(&s_of(&r, "hidden_blocks")),
        order: str_list(&s_of(&r, "block_order")),
        home_board: r.get("home_board_id").and_then(Value::as_i64),
    })
}

/// Bảng điều hành còn xem được (chủ sở hữu hoặc được chia sẻ) — mất quyền thì coi như chưa ghim.
async fn board_visible(db: &SqlitePool, u: &User, id: i64) -> bool {
    qn(db, "SELECT COUNT(*) FROM dash_boards b WHERE b.id = ?1 AND b.deleted_at IS NULL AND (b.owner_id = ?2 OR EXISTS (SELECT 1 FROM dash_board_shares s WHERE s.board_id = b.id AND ((s.kind = 'user' AND s.target_id = ?2) OR (s.kind = 'dept' AND s.target_id = ?3))))",
        &[P::I(id), P::I(u.id), P::I(u.department_id.unwrap_or(-1))]).await.unwrap_or(0) > 0
}

async fn prefs_json(db: &SqlitePool, u: &User) -> DbR<Value> {
    let p = load_prefs(db, u.id).await?;
    let guest = guest_modules(db, u.id).await;
    let apps = allowed_apps(|c| u.can(c), guest.as_deref());
    // Lọc lại lúc đọc: quyền bị thu hồi thì ứng dụng đã ghim cũng biến mất.
    let pinned: Vec<&String> = p.pinned.iter().filter(|m| apps.iter().any(|a| a.1 == m.as_str())).collect();
    let home = match p.home_board {
        Some(id) if board_visible(db, u, id).await => Some(id),
        _ => None,
    };
    Ok(json!({"pinned": pinned, "hidden_blocks": p.hidden, "block_order": p.order, "home_board_id": home, "max_pins": MAX_PINS}))
}

async fn apps(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    let p = load_prefs(&db, u.id).await.map_err(server_err)?;
    let guest = guest_modules(&db, u.id).await;
    let list = allowed_apps(|c| u.can(c), guest.as_deref());
    let groups: Vec<Value> = GROUPS
        .iter()
        .enumerate()
        .filter_map(|(i, (key, label))| {
            let items: Vec<Value> = list.iter().filter(|a| a.4 == i).map(|a| app_json(a, p.pinned.iter().any(|m| m == a.1))).collect();
            (!items.is_empty()).then(|| json!({"key": key, "label": label, "apps": items}))
        })
        .collect();
    let pinned: Vec<Value> = p.pinned.iter().filter_map(|m| list.iter().find(|a| a.1 == m.as_str())).map(|a| app_json(a, true)).collect();
    ok(json!({"groups": groups, "pinned": pinned, "max_pins": MAX_PINS}))
}

async fn prefs_get(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    ok(prefs_json(&db, &u).await.map_err(server_err)?)
}

/// PUT /api/portal/prefs — chỉ đổi những khóa được gửi lên; luôn của CHÍNH người đăng nhập.
async fn prefs_put(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let bad = |m: &str| fail(StatusCode::BAD_REQUEST, m);
    let mut p = load_prefs(&db, u.id).await.map_err(server_err)?;
    if let Some(v) = b.get("pinned") {
        let list = clean_list(v, MAX_PINS).map_err(|_| bad(&format!("Chỉ ghim được tối đa {MAX_PINS} ứng dụng")))?;
        let guest = guest_modules(&db, u.id).await;
        let apps = allowed_apps(|c| u.can(c), guest.as_deref());
        if list.iter().any(|m| !apps.iter().any(|a| a.1 == m)) {
            return Err(bad("Có ứng dụng bạn không được phép dùng"));
        }
        p.pinned = list;
    }
    if let Some(v) = b.get("hidden_blocks") {
        p.hidden = clean_list(v, 60).map_err(bad)?;
    }
    if let Some(v) = b.get("block_order") {
        p.order = clean_list(v, 60).map_err(bad)?;
    }
    if let Some(v) = b.get("home_board_id") {
        p.home_board = match v {
            Value::Null => None,
            v => {
                let id = v.as_i64().ok_or_else(|| bad("Bảng điều hành không hợp lệ"))?;
                if !board_visible(&db, &u, id).await {
                    return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy bảng điều hành"));
                }
                Some(id)
            }
        };
    }
    let j = |l: &[String]| P::S(serde_json::to_string(l).unwrap_or_else(|_| "[]".into()));
    let board = p.home_board.map_or(String::new(), |i| i.to_string());
    qx(&db, "INSERT INTO rs_portal_user_prefs (user_id, pinned, hidden_blocks, block_order, home_board_id, updated_at) VALUES (?, ?, ?, ?, CAST(NULLIF(?, '') AS INTEGER), ?) \
             ON CONFLICT(user_id) DO UPDATE SET pinned = excluded.pinned, hidden_blocks = excluded.hidden_blocks, block_order = excluded.block_order, home_board_id = excluded.home_board_id, updated_at = excluded.updated_at",
        &[P::I(u.id), j(&p.pinned), j(&p.hidden), j(&p.order), P::S(board), P::S(now_str())]).await.map_err(server_err)?;
    ok(prefs_json(&db, &u).await.map_err(server_err)?)
}

// ── Trung tâm "Cần bạn xử lý" ────────────────────────────────────────────────────────────────
/// Người đang ủy quyền phạm vi `scope` cho `uid`.
async fn principals(db: &SqlitePool, uid: i64, scope: &str) -> DbR<Vec<i64>> {
    if !table_exists(db, "dl_delegations").await {
        return Ok(vec![]);
    }
    let now = now_str();
    let rows = qa(db, "SELECT DISTINCT d.principal_id AS id FROM dl_delegations d JOIN users u ON u.id = d.principal_id AND u.deleted_at IS NULL \
                       WHERE d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?",
        &[P::I(uid), P::S(now.clone()), P::S(now), P::S(format!("%\"{scope}\"%"))]).await?;
    Ok(rows.iter().map(|r| i_of(r, "id")).filter(|p| *p != uid && *p > 0).collect())
}

/// `col IN (?, …)` cho danh sách id không rỗng.
fn in_ids(col: &str, ids: &[i64]) -> (String, Vec<P>) {
    (format!("{col} IN ({})", vec!["?"; ids.len()].join(",")), ids.iter().map(|i| P::I(*i)).collect())
}

struct Pending {
    count: i64,
    list: Vec<Value>,
}

fn entry(title: &str, subtitle: String, link: String, due: &str, overdue: bool) -> Value {
    json!({"title": cut(title, 200), "subtitle": cut(&subtitle, 200), "link": link, "due": if due.is_empty() { Value::Null } else { json!(due) }, "overdue": overdue})
}

async fn counted(db: &SqlitePool, from_where: &str, ps: &[P]) -> DbR<i64> {
    qn(db, &format!("SELECT COUNT(*) {from_where}"), ps).await
}

async fn pend_requests(db: &SqlitePool, uid: i64) -> DbR<Option<Pending>> {
    if !all_tables(db, &["req_requests", "req_steps", "req_approvers"]).await {
        return Ok(None);
    }
    let pr = principals(db, uid, "requests").await?;
    let (who, who_p) = if pr.is_empty() {
        ("a.user_id = ?".to_string(), vec![P::I(uid)])
    } else {
        let (i, mut p) = in_ids("a.user_id", &pr);
        let mut all = vec![P::I(uid), P::I(uid)];
        all.append(&mut p);
        (format!("(a.user_id = ? OR (r.requester_id <> ? AND {i}))"), all)
    };
    let body = format!("FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' \
                        WHERE r.deleted_at IS NULL AND r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a WHERE a.step_id = s.id AND a.status = 'pending' AND {who})");
    let count = counted(db, &body, &who_p).await?;
    let now = now_str();
    let rows = qa(db, &format!("SELECT r.id, r.title, r.type_name, s.name AS step_name, s.due_at, r.urgent {body} ORDER BY r.urgent DESC, COALESCE(s.due_at, '9999'), s.activated_at LIMIT 5"), &who_p).await?;
    let list = rows.iter().map(|r| {
        let due = s_of(r, "due_at");
        entry(&s_of(r, "title"), format!("{} · {}", s_of(r, "type_name"), s_of(r, "step_name")), format!("/requests/{}", i_of(r, "id")), &due, !due.is_empty() && due < now)
    }).collect();
    Ok(Some(Pending { count, list }))
}

async fn pend_workflow(db: &SqlitePool, uid: i64) -> DbR<Option<Pending>> {
    if !all_tables(db, &["wf_jobs", "wf_templates", "wf_steps"]).await {
        return Ok(None);
    }
    let mut ids = vec![uid];
    ids.extend(principals(db, uid, "workflow").await?);
    let (cond, ps) = in_ids("j.assignee_id", &ids);
    let body = format!("FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id \
                        WHERE j.deleted_at IS NULL AND j.status = 'active' AND {cond}");
    let count = counted(db, &body, &ps).await?;
    let now = now_str();
    let rows = qa(db, &format!("SELECT j.id, j.title, t.name AS template_name, s.name AS step_name, j.step_due_at {body} ORDER BY COALESCE(j.step_due_at, '9999'), j.id LIMIT 5"), &ps).await?;
    let list = rows.iter().map(|r| {
        let due = s_of(r, "step_due_at");
        entry(&s_of(r, "title"), format!("{} · {}", s_of(r, "template_name"), s_of(r, "step_name")), format!("/workflow/jobs/{}", i_of(r, "id")), &due, !due.is_empty() && due < now)
    }).collect();
    Ok(Some(Pending { count, list }))
}

async fn pend_timeoff(db: &SqlitePool, uid: i64) -> DbR<Option<Pending>> {
    if !all_tables(db, &["to_requests"]).await {
        return Ok(None);
    }
    let pr = principals(db, uid, "timeoff").await?;
    let (cond, ps) = if pr.is_empty() {
        ("r.approver_id = ?".to_string(), vec![P::I(uid)])
    } else {
        let (i, mut p) = in_ids("r.approver_id", &pr);
        let mut all = vec![P::I(uid), P::I(uid)];
        all.append(&mut p);
        (format!("(r.approver_id = ? OR (r.user_id <> ? AND {i}))"), all)
    };
    let body = format!("FROM to_requests r JOIN users u ON u.id = r.user_id WHERE r.deleted_at IS NULL AND r.status = 'pending' AND {cond}");
    let count = counted(db, &body, &ps).await?;
    let today = today_str();
    let rows = qa(db, &format!("SELECT r.id, r.type_name, r.from_date, r.to_date, u.full_name {body} ORDER BY r.from_date, r.id LIMIT 5"), &ps).await?;
    let list = rows.iter().map(|r| {
        let from = s_of(r, "from_date");
        let to = s_of(r, "to_date");
        let span = if from == to { fmt_d(&from) } else { format!("{} – {}", fmt_d(&from), fmt_d(&to)) };
        entry(&s_of(r, "full_name"), format!("{} · {span}", s_of(r, "type_name")), format!("/timeoff/{}", i_of(r, "id")), &from, !from.is_empty() && from < today)
    }).collect();
    Ok(Some(Pending { count, list }))
}

async fn pend_overdue_tasks(db: &SqlitePool, uid: i64) -> DbR<Option<Pending>> {
    if !all_tables(db, &["tasks"]).await {
        return Ok(None);
    }
    let body = "FROM tasks t WHERE t.deleted_at IS NULL AND t.assignee_id = ? AND t.status IN ('todo','doing') AND t.due_date IS NOT NULL AND t.due_date < ?";
    let ps = [P::I(uid), P::S(now_str())];
    let count = counted(db, body, &ps).await?;
    let rows = qa(db, &format!("SELECT t.id, t.title, t.due_date {body} ORDER BY t.due_date LIMIT 5"), &ps).await?;
    let list = rows.iter().map(|r| {
        let due = s_of(r, "due_date");
        entry(&s_of(r, "title"), format!("Hạn {}", if due.len() >= 16 { fmt_dt(&due) } else { fmt_d(&due) }), format!("/tasks/{}", i_of(r, "id")), &due, true)
    }).collect();
    Ok(Some(Pending { count, list }))
}

/// GET /api/portal/actions — 4 nhóm việc khẩn của chính người đăng nhập trong MỘT lời gọi.
async fn actions(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    let guest = guest_modules(&db, u.id).await;
    let open = |m: &str| guest.as_ref().is_none_or(|g| g.iter().any(|x| x == m));
    let mut groups = vec![];
    let mut total = 0;
    macro_rules! group {
        ($module:literal, $key:literal, $label:literal, $icon:literal, $link:literal, $f:ident) => {
            if open($module) {
                match $f(&db, u.id).await {
                    Ok(Some(p)) => {
                        total += p.count;
                        groups.push(json!({"key": $key, "module": $module, "label": $label, "icon": $icon, "link": $link, "count": p.count, "items": p.list}));
                    }
                    Ok(None) => {}
                    Err(e) => {
                        tracing::error!("portal: nhóm việc {}: {e}", $key);
                        groups.push(json!({"key": $key, "module": $module, "label": $label, "icon": $icon, "link": $link, "count": Value::Null, "items": [], "error": "Không đếm được nhóm việc này"}));
                    }
                }
            }
        };
    }
    group!("requests", "requests", "Đề xuất chờ tôi duyệt", "send", "/requests?scope=todo", pend_requests);
    group!("workflow", "workflow", "Phiếu quy trình chờ tôi xử lý", "workflow", "/workflow?scope=mine", pend_workflow);
    group!("timeoff", "timeoff", "Đơn nghỉ chờ tôi duyệt", "calendar", "/timeoff?scope=approve", pend_timeoff);
    group!("tasks", "tasks", "Công việc quá hạn của tôi", "tasks", "/tasks?scope=mine&overdue=1", pend_overdue_tasks);
    ok(json!({"total": total, "groups": groups, "generated_at": now_str()}))
}

// ── Lối tắt cấp cơ quan ──────────────────────────────────────────────────────────────────────
/// Chỉ nhận đường dẫn nội bộ: một dấu '/' đầu, không '//' , không '\', không khoảng trắng/ký tự điều khiển.
pub(crate) fn internal_url(s: &str) -> Option<String> {
    let s = s.trim();
    let ok = s.len() <= 300 && s.starts_with('/') && !s.starts_with("//") && !s.contains('\\') && !s.chars().any(|c| c.is_control() || c.is_whitespace());
    ok.then(|| s.to_string())
}

fn link_input(b: &Value) -> Result<(String, String, String, i64), &'static str> {
    let label = b.get("label").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or("Tên lối tắt là bắt buộc")?;
    if label.chars().count() > 60 {
        return Err("Tên lối tắt tối đa 60 ký tự");
    }
    let url = b.get("url").and_then(Value::as_str).and_then(internal_url).ok_or("Đường dẫn phải là đường dẫn nội bộ, bắt đầu bằng '/'")?;
    let icon = b.get("icon").and_then(Value::as_str).filter(|s| is_ident(s) && s.len() <= 30).unwrap_or("grid");
    let sort = b.get("sort_order").and_then(Value::as_i64).unwrap_or(0).clamp(0, 9999);
    Ok((label.to_string(), url, icon.to_string(), sort))
}

async fn links_list(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    // Khách không thấy danh mục nội bộ của cơ quan.
    let rows = if guest_modules(&db, u.id).await.is_some() {
        vec![]
    } else {
        qa(&db, "SELECT id, label, url, icon, sort_order FROM rs_portal_quick_links WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await.map_err(server_err)?
    };
    ok(json!({"items": rows, "can_manage": u.can(PERM_LINKS)}))
}

async fn manage_links(db: &SqlitePool, u: &User, h: &HeaderMap) -> Result<(), Response> {
    guard_csrf(h)?;
    gate(db, u.id).await?;
    if !u.can(PERM_LINKS) || guest_modules(db, u.id).await.is_some() {
        return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền quản lý lối tắt của cơ quan"));
    }
    Ok(())
}

async fn link_create(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    manage_links(&db, &u, &h).await?;
    let (label, url, icon, sort) = link_input(&b).map_err(|m| fail(StatusCode::BAD_REQUEST, m))?;
    if qn(&db, "SELECT COUNT(*) FROM rs_portal_quick_links WHERE deleted_at IS NULL", &[]).await.map_err(server_err)? >= MAX_LINKS {
        return Err(fail(StatusCode::BAD_REQUEST, "Danh mục lối tắt đã đầy"));
    }
    let now = now_str();
    let id = bind_all(sqlx::query("INSERT INTO rs_portal_quick_links (label, url, icon, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
        &[P::S(label.clone()), P::S(url), P::S(icon), P::I(sort), P::I(u.id), P::S(now.clone()), P::S(now)])
        .execute(&db).await.map_err(server_err)?.last_insert_rowid();
    audit(&db, u.id, "portal.link_create", &format!("Thêm lối tắt cơ quan: {label}")).await;
    ok(json!({"id": id}))
}

async fn link_update(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    manage_links(&db, &u, &h).await?;
    let (label, url, icon, sort) = link_input(&b).map_err(|m| fail(StatusCode::BAD_REQUEST, m))?;
    let n = qx(&db, "UPDATE rs_portal_quick_links SET label = ?, url = ?, icon = ?, sort_order = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
        &[P::S(label.clone()), P::S(url), P::S(icon), P::I(sort), P::S(now_str()), P::I(id)]).await.map_err(server_err)?;
    if n == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy lối tắt"));
    }
    audit(&db, u.id, "portal.link_update", &format!("Sửa lối tắt cơ quan: {label}")).await;
    ok(json!({"ok": true}))
}

async fn link_delete(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    manage_links(&db, &u, &h).await?;
    let n = qx(&db, "UPDATE rs_portal_quick_links SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[P::S(now_str()), P::I(id)]).await.map_err(server_err)?;
    if n == 0 {
        return Err(fail(StatusCode::NOT_FOUND, "Không tìm thấy lối tắt"));
    }
    audit(&db, u.id, "portal.link_delete", "Xóa một lối tắt cơ quan").await;
    ok(json!({"ok": true}))
}

// ── Tìm nhanh (Ctrl+K) ───────────────────────────────────────────────────────────────────────
/// Lối tắt thao tác: (đường dẫn, phân hệ, nhãn, quyền cần có; rỗng = ai dùng phân hệ cũng được).
const QUICK_ACTIONS: &[(&str, &str, &str, &str)] = &[
    ("/requests?new=1", "requests", "Tạo đề xuất", ""),
    ("/tasks?new=1", "tasks", "Giao việc mới", ""),
    ("/timeoff?new=1", "timeoff", "Tạo đơn nghỉ phép", ""),
    ("/booking?new=1", "booking", "Đặt phòng họp, xe", ""),
    ("/meetings?new=1", "meetings", "Lên lịch họp", ""),
    ("/chat", "chat", "Nhắn tin", ""),
];

/// Bỏ dấu + chữ thường để so khớp.
fn fold_vi(s: &str) -> String {
    crate::docs::unaccent(s)
}

/// Nhóm kết quả đọc từ bảng của phân hệ: lấy ứng viên mới nhất rồi lọc bỏ dấu + kiểm quyền từng bản ghi.
async fn hits(db: &SqlitePool, u: &User, needle: &str, table: &str, sql: &str, gatekeeper: &dyn EntityAccess, kind: &str, link: &str) -> Vec<Value> {
    if !table_exists(db, table).await {
        return vec![];
    }
    let rows = match qa(db, sql, &[]).await {
        Ok(r) => r,
        Err(e) => {
            tracing::error!("portal: tìm {kind}: {e}");
            return vec![];
        }
    };
    let mut out = vec![];
    for r in rows {
        let title = s_of(&r, "title");
        if !fold_vi(&format!("{title} {}", s_of(&r, "extra"))).contains(needle) {
            continue;
        }
        let id = i_of(&r, "id");
        if !gatekeeper.can_view(u, id).await {
            continue;
        }
        out.push(json!({"type": kind, "title": cut(&title, 200), "subtitle": cut(&s_of(&r, "extra"), 120), "link": format!("{link}{id}")}));
        if out.len() == 5 {
            break;
        }
    }
    out
}

async fn search(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    gate(&db, u.id).await?;
    let raw: String = q.get("q").map(|s| s.trim().chars().take(80).collect()).unwrap_or_default();
    let needle = fold_vi(&raw);
    let guest = guest_modules(&db, u.id).await;
    let open = |m: &str| guest.as_ref().is_none_or(|g| g.iter().any(|x| x == m));
    let apps = allowed_apps(|c| u.can(c), guest.as_deref());
    let mut out: Vec<Value> = apps
        .iter()
        .filter(|a| needle.is_empty() || fold_vi(a.2).contains(&needle))
        .take(if needle.is_empty() { 0 } else { 6 })
        .map(|a| json!({"type": "Ứng dụng", "title": a.2, "subtitle": null, "link": a.0}))
        .collect();
    out.extend(
        QUICK_ACTIONS
            .iter()
            .filter(|a| open(a.1) && (a.3.is_empty() || u.can(a.3)) && (needle.is_empty() || fold_vi(a.2).contains(&needle)))
            .map(|a| json!({"type": "Thao tác", "title": a.2, "subtitle": null, "link": a.0})),
    );
    if needle.chars().count() >= 2 {
        if open("tasks") {
            let e = crate::tasks::TaskEntity::new(crate::tasks::TaskService::new(db.clone()));
            out.extend(hits(&db, &u, &needle, "tasks", "SELECT id, title, '' AS extra FROM tasks WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000", &e, "Công việc", "/tasks/").await);
        }
        if open("ipm") {
            // Phần tử đầu là thực thể `ipm_project`.
            if let Some((_, gate_ipm)) = crate::ipm::entities(crate::ipm::IpmService::new(db.clone())).first() {
                out.extend(hits(&db, &u, &needle, "ipm_projects", "SELECT id, name AS title, code AS extra FROM ipm_projects WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000", gate_ipm.as_ref(), "Dự án đầu tư", "/ipm/projects/").await);
            }
        }
        if open("requests") {
            let e = crate::requests::RequestEntity::new(crate::requests::RequestService::new(db.clone()));
            out.extend(hits(&db, &u, &needle, "req_requests", "SELECT id, title, COALESCE(code, '') AS extra FROM req_requests WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000", &e, "Đề xuất", "/requests/").await);
        }
        if open("docs") {
            let e = crate::docs::DocIncomingEntity::new(crate::docs::DocsService::new(db.clone()));
            out.extend(hits(&db, &u, &needle, "doc_incoming", "SELECT id, summary AS title, COALESCE(symbol, '') AS extra FROM doc_incoming WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000", &e, "Văn bản đến", "/docs/incoming/").await);
        }
        if open("news") {
            let e = crate::news::NewsPostEntity::new(crate::news::NewsService::new(db.clone()));
            out.extend(hits(&db, &u, &needle, "news_posts", "SELECT id, title, '' AS extra FROM news_posts WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 500", &e, "Bảng tin", "/news/").await);
        }
        if open("meetings") {
            let e = crate::meetings::MeetingEntity::new(crate::meetings::MeetingService::new(db.clone()));
            out.extend(hits(&db, &u, &needle, "mt_meetings", "SELECT id, title, COALESCE(strftime('%d/%m/%Y %H:%M', start_at), '') AS extra FROM mt_meetings WHERE deleted_at IS NULL ORDER BY start_at DESC LIMIT 500", &e, "Cuộc họp", "/meetings/").await);
        }
    }
    ok(json!({"items": out}))
}

pub(super) fn routes() -> Router<crate::AppState> {
    use axum::routing::put;
    Router::new()
        .route("/api/portal/apps", get(apps))
        .route("/api/portal/prefs", get(prefs_get).put(prefs_put))
        .route("/api/portal/actions", get(actions))
        .route("/api/portal/quick-links", get(links_list).post(link_create))
        .route("/api/portal/quick-links/{id}", put(link_update).delete(link_delete))
        .route("/api/portal/search", get(search))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kho_ung_dung_an_muc_khong_co_quyen_va_khach_chi_thay_phan_he_mo() {
        let none = allowed_apps(|_| false, None);
        assert!(none.iter().all(|a| !["/admin", "/gpmb", "/ipm", "/automation", "/esign", "/training"].contains(&a.0)));
        assert_eq!(allowed_apps(|_| true, None).len(), APPS.len());
        let guest = vec!["tasks".to_string(), "gpmb".to_string()];
        let got: Vec<&str> = allowed_apps(|_| false, Some(&guest)).iter().map(|a| a.0).collect();
        assert_eq!(got, vec!["/tasks"], "khách được mở gpmb nhưng thiếu quyền thì vẫn ẩn");
        assert!(allowed_apps(|_| true, Some(&[])).is_empty());
    }

    #[test]
    fn loi_tat_chi_nhan_duong_dan_noi_bo() {
        assert!(internal_url("/requests?new=1").is_some());
        for bad in ["//evil.example", "https://evil.example", "javascript:alert(1)", "/\\evil.example", "/a b", "", "/\t/x"] {
            assert!(internal_url(bad).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn danh_sach_ghim_bo_trung_va_gioi_han() {
        assert_eq!(clean_list(&json!(["a", "a", " ", "b"]), 8).unwrap(), vec!["a", "b"]);
        assert!(clean_list(&json!(["1", "2", "3"]), 2).is_err());
        assert!(clean_list(&json!("a"), 2).is_err());
        assert!(clean_list(&json!([1]), 2).is_err());
    }
}
