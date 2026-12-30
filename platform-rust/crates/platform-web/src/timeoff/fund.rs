//! Quỹ phép của timeoff: quyền xem/duyệt, quỹ phép năm, phân bổ trừ quỹ, nghỉ bù, nhật ký biến động.
//! Port `server/modules/timeoff/service.js`. Mọi hàm đọc dùng pool; GHI (ledger/allocations) nhận executor
//! để chạy trong cùng giao dịch với đơn.
use super::util::*;
use crate::meetings::{bad, now_str, today_str, ApiErr};
use crate::tb;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::{Executor, Sqlite, SqlitePool};
use std::collections::HashMap;

pub const PERM_MANAGE: &str = "timeoff.manage";
pub const PERM_VIEW_ALL: &str = "timeoff.view_all";
pub const PERM_PERIOD: &str = "timeoff.period_override";
pub const DL_SCOPE: &str = "timeoff";

/// Môi trường tính toán: pool + cấu hình + lịch, nạp mới cho mỗi yêu cầu.
#[derive(Clone)]
pub struct Env {
    pub db: SqlitePool,
    pub cfg: Cfg,
    pub cal: Cal,
    pub today: String,
}

pub fn parse_expiry(s: &str) -> Option<(u32, u32)> {
    let (d, m) = s.trim().split_once('/')?;
    let (d, m): (u32, u32) = (d.trim().parse().ok()?, m.trim().parse().ok()?);
    if !(1..=12).contains(&m) || d < 1 {
        return None;
    }
    let max = time::util::days_in_year_month(2001, time::Month::try_from(m as u8).ok()?) as u32;
    if d > max && !(m == 2 && d == 29) { None } else { Some((d, m)) }
}

impl Env {
    pub async fn load(db: &SqlitePool) -> Env {
        Env { db: db.clone(), cfg: Cfg::load(db).await, cal: Cal::load(db).await, today: today_str() }
    }
    pub fn hpd(&self) -> f64 {
        self.cfg.hpd()
    }

    // ── Người dùng / phân quyền ───────────────────────────────────────────────────────────────
    pub async fn user_row(&self, id: i64) -> R<Option<Value>> {
        one(&self.db, "SELECT id, full_name, department_id, status, joined_at, username FROM users WHERE id = ? AND deleted_at IS NULL", &tb![id]).await
    }
    pub async fn name_of(&self, id: Option<i64>) -> String {
        match id {
            Some(i) => one(&self.db, "SELECT full_name FROM users WHERE id = ?", &tb![i]).await.ok().flatten().map(|v| s_of(&v, "full_name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    pub async fn is_active(&self, id: i64) -> bool {
        exists(&self.db, "SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &tb![id]).await.unwrap_or(false)
    }
    pub async fn active_user_ids(&self) -> Vec<i64> {
        rows(&self.db, "SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin'", &[])
            .await
            .unwrap_or_default()
            .iter()
            .filter_map(|r| i_of(r, "id"))
            .collect()
    }
    /// Người có đúng quyền timeoff.manage qua vai trò (Phòng HCTH), không gồm admin '*'.
    pub async fn hr_ids(&self) -> Vec<i64> {
        rows(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &tb![PERM_MANAGE])
            .await
            .unwrap_or_default()
            .iter()
            .filter_map(|r| i_of(r, "id"))
            .collect()
    }
    pub async fn director_id(&self) -> Option<i64> {
        if let Ok(Some(v)) = one(&self.db, "SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await {
            if let Some(n) = serde_json::from_str::<Value>(&s_of(&v, "value")).ok().and_then(|x| x.as_i64()).filter(|n| *n != 0) {
                return Some(n);
            }
        }
        one(&self.db, "SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1", &[])
            .await
            .ok()
            .flatten()
            .and_then(|v| i_of(&v, "id"))
    }
    async fn dept_walk(&self, uid: i64, leader: bool) -> Option<i64> {
        let mut dept = one(&self.db, "SELECT department_id FROM users WHERE id = ?", &tb![uid]).await.ok().flatten().and_then(|u| i_of(&u, "department_id"))?;
        for _ in 0..16 {
            let d = one(&self.db, "SELECT * FROM departments WHERE id = ?", &tb![dept]).await.ok().flatten()?;
            if leader {
                if let Some(l) = i_of(&d, "leader_user_id").filter(|l| *l != 0 && *l != uid) {
                    return Some(l);
                }
            } else {
                let head = i_of(&d, "head_user_id").filter(|h| *h != 0 && *h != uid).or_else(|| i_of(&d, "deputy_user_id").filter(|h| *h != 0 && *h != uid));
                if head.is_some() {
                    return head;
                }
            }
            match i_of(&d, "parent_id").filter(|p| *p != 0) {
                Some(p) => dept = p,
                None => break,
            }
        }
        if leader { self.director_id().await } else { None }
    }
    pub async fn dept_head_of(&self, uid: i64) -> Option<i64> {
        self.dept_walk(uid, false).await
    }
    pub async fn dept_leader_of(&self, uid: i64) -> Option<i64> {
        self.dept_walk(uid, true).await
    }

    // ── Ủy quyền (bảng dl_delegations của module Ủy quyền) ────────────────────────────────────
    pub async fn principals_of(&self, uid: i64) -> Vec<i64> {
        let t = now_str();
        rows(&self.db, "SELECT DISTINCT d.principal_id AS id FROM dl_delegations d WHERE d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?", &tb![uid, &t, &t, format!("%\"{DL_SCOPE}\"%")])
            .await
            .unwrap_or_default()
            .iter()
            .filter_map(|r| i_of(r, "id"))
            .filter(|p| *p != uid)
            .collect()
    }
    pub async fn delegates_of(&self, uid: i64) -> Vec<i64> {
        let t = now_str();
        rows(&self.db, "SELECT DISTINCT d.delegate_id AS id FROM dl_delegations d JOIN users u ON u.id = d.delegate_id AND u.deleted_at IS NULL AND u.status = 'active' WHERE d.principal_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?", &tb![uid, &t, &t, format!("%\"{DL_SCOPE}\"%")])
            .await
            .unwrap_or_default()
            .iter()
            .filter_map(|r| i_of(r, "id"))
            .filter(|p| *p != uid)
            .collect()
    }
    pub async fn can_act_for(&self, actor: i64, principal: i64) -> bool {
        if actor == 0 || principal == 0 || actor == principal {
            return false;
        }
        let t = now_str();
        exists(&self.db, "SELECT 1 FROM dl_delegations d WHERE d.principal_id = ? AND d.delegate_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE ?", &tb![principal, actor, &t, &t, format!("%\"{DL_SCOPE}\"%")]).await.unwrap_or(false)
    }

    // ── Quyền 2 lớp: per-request (perm) + per-object (can_view / can_decide) ──────────────────
    pub fn can_manage(&self, u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub fn can_view_all(&self, u: &User) -> bool {
        u.can(PERM_VIEW_ALL) || self.can_manage(u)
    }
    pub fn can_override_period(&self, u: &User) -> bool {
        u.can(PERM_PERIOD)
    }
    pub async fn is_delegate_for(&self, u: &User, r: &Value) -> bool {
        s_of(r, "status") == "pending" && i_of(r, "user_id") != Some(u.id) && i_of(r, "approver_id") != Some(u.id) && self.can_act_for(u.id, i_of(r, "approver_id").unwrap_or(0)).await
    }
    pub async fn can_view(&self, u: &User, r: &Value) -> bool {
        if self.can_view_all(u) {
            return true;
        }
        for k in ["user_id", "created_by", "approver_id", "decided_by", "handover_user_id"] {
            if i_of(r, k) == Some(u.id) {
                return true;
            }
        }
        if let Some(d) = i_of(r, "department_id") {
            if u.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        self.is_delegate_for(u, r).await
    }
    pub async fn can_decide(&self, u: &User, r: &Value) -> bool {
        s_of(r, "status") == "pending" && (i_of(r, "approver_id") == Some(u.id) || self.director_id().await == Some(u.id) || self.is_delegate_for(u, r).await)
    }
    pub async fn decide_mode(&self, u: &User, r: &Value) -> Option<&'static str> {
        if !self.can_decide(u, r).await {
            return None;
        }
        if i_of(r, "approver_id") == Some(u.id) {
            Some("approver")
        } else if self.director_id().await == Some(u.id) {
            Some("director")
        } else {
            Some("delegate")
        }
    }
    /// Điều kiện WHERE giới hạn đơn người dùng được xem (lớp per-object cho truy vấn danh sách).
    pub async fn visible_where(&self, u: &User, alias: &str) -> (String, Vec<B>) {
        if self.can_view_all(u) {
            return ("1=1".into(), vec![]);
        }
        let mut params = tb![u.id, u.id, u.id, u.id, u.id];
        let mut w = format!("({a}.user_id = ? OR {a}.created_by = ? OR {a}.approver_id = ? OR {a}.decided_by = ? OR {a}.handover_user_id = ?", a = alias);
        if !u.managed_dept_ids.is_empty() {
            w += &format!(" OR {alias}.department_id IN ({})", qmarks(u.managed_dept_ids.len()));
            params.extend(u.managed_dept_ids.iter().map(|d| B::I(*d)));
        }
        let ps = self.principals_of(u.id).await;
        if !ps.is_empty() {
            w += &format!(" OR ({alias}.status = 'pending' AND {alias}.user_id <> ? AND {alias}.approver_id IN ({}))", qmarks(ps.len()));
            params.push(B::I(u.id));
            params.extend(ps.iter().map(|d| B::I(*d)));
        }
        (format!("{w})"), params)
    }
    /// Người dùng xem được dữ liệu của `uid` (chính mình / xem-tất-cả / quản lý theo phòng hoặc trực tiếp).
    pub async fn can_see_user(&self, u: &User, uid: i64) -> bool {
        if uid == u.id || self.can_view_all(u) {
            return true;
        }
        match one(&self.db, "SELECT department_id, manager_id FROM users WHERE id = ?", &tb![uid]).await.ok().flatten() {
            Some(o) => u.manages(i_of(&o, "department_id"), i_of(&o, "manager_id")),
            None => false,
        }
    }

    // ── Kỳ chốt công (att_timesheets của module Chấm công, có thể chưa tồn tại) ───────────────
    pub async fn locked_months(&self, dates: &[String]) -> Vec<(String, String, Option<String>)> {
        let mut months: Vec<String> = dates.iter().filter(|d| d.len() >= 7).map(|d| d[..7].to_string()).collect();
        months.sort();
        months.dedup();
        let mut out = vec![];
        for m in months {
            if let Ok(Some(s)) = one(&self.db, "SELECT status, locked_at FROM att_timesheets WHERE month = ?", &tb![&m]).await {
                let st = s_of(&s, "status");
                if st == "locked" || st == "approved" {
                    out.push((m, st, s.get("locked_at").and_then(Value::as_str).map(String::from)));
                }
            }
        }
        out
    }
    /// Ngày thuộc tháng đã chốt công: chỉ người có quyền mở khóa kỳ được thao tác. Trả cảnh báo cho người có quyền.
    pub async fn assert_period(&self, u: Option<&User>, dates: &[String], action: &str) -> Result<Option<String>, ApiErr> {
        let locked = self.locked_months(dates).await;
        if locked.is_empty() {
            return Ok(None);
        }
        let label = locked.iter().map(|(m, _, _)| format!("{}/{}", &m[5..7], &m[..4])).collect::<Vec<_>>().join(", ");
        if u.map_or(false, |x| self.can_override_period(x)) {
            let phong = platform_core::cau_hinh::phong_hc(&self.db).await;
            return Ok(Some(format!("Tháng {label} đã chốt bảng công — bạn {action} đơn bằng quyền mở khóa kỳ chốt công; đề nghị {phong} rà soát lại bảng công tháng này.")));
        }
        let at = locked[0].2.as_deref().map(|s| format!(" (ngày {})", fmt_d(&s[..s.len().min(10)]))).unwrap_or_default();
        Err(bad(format!("Không thể {action} đơn: bảng công tháng {label} đã được chốt{at}. Đơn có ngày thuộc kỳ đã chốt công chỉ được tạo, sửa, duyệt hoặc hủy bởi người có quyền mở khóa kỳ chốt công (Phòng Hành chính - Tổng hợp).")))
    }

    // ── Quỹ phép năm ──────────────────────────────────────────────────────────────────────────
    pub async fn entitlement(&self, uid: i64, year: i64) -> Value {
        let u = self.user_row(uid).await.ok().flatten().unwrap_or(json!({}));
        let base = self.cfg.f("annual_base");
        let step = self.cfg.f("seniority_step_years");
        let joined = u.get("joined_at").and_then(Value::as_str).map(|s| s[..s.len().min(10)].to_string()).filter(|s| valid_date(s));
        let (mut seniority, mut months, mut service_years, mut first_month) = (0.0, 12.0, Value::Null, 1.0);
        if let Some(j) = &joined {
            let (jy, jm, jd): (i64, i64, i64) = (j[0..4].parse().unwrap_or(0), j[5..7].parse().unwrap_or(1), j[8..10].parse().unwrap_or(1));
            if jy > year {
                months = 0.0;
                first_month = 13.0;
            } else {
                service_years = json!(year - jy);
                seniority = if step > 0.0 { ((year - jy) as f64 / step).floor() } else { 0.0 };
                if jy == year {
                    months = ((12 - jm + 1) - if jd > 15 { 1 } else { 0 }).max(0) as f64;
                    first_month = 13.0 - months;
                }
            }
        }
        let full = base + seniority;
        let annual = if months >= 12.0 { full } else { (full * months / 12.0).round() };
        json!({"base": base, "seniority": seniority, "months": months, "annual": annual, "full": full, "first_month": first_month, "joined_at": joined, "serviceYears": service_years})
    }
    /// Hạn dùng phép tồn của năm `year` (YYYY-MM-DD), None = không giới hạn.
    pub fn carry_expiry(&self, year: i64) -> Option<String> {
        let (d, m) = parse_expiry(&self.cfg.s("carry_expiry"))?;
        let s = format!("{year:04}-{m:02}-{d:02}");
        if valid_date(&s) {
            Some(s)
        } else if m == 2 {
            Some(format!("{year:04}-02-28"))
        } else {
            None
        }
    }
    pub async fn bal_row(&self, uid: i64, year: i64) -> Value {
        one(&self.db, "SELECT * FROM to_balances WHERE user_id = ? AND year = ?", &tb![uid, year]).await.ok().flatten().unwrap_or(json!({}))
    }
    /// (phép năm đầy đủ, ent, có ấn định ghi đè?)
    pub async fn full_annual(&self, uid: i64, year: i64) -> (f64, Value, bool) {
        let b = self.bal_row(uid, year).await;
        let ent = self.entitlement(uid, year).await;
        match f_opt(&b, "base_override") {
            Some(o) => (o, ent, true),
            None => (f_of(&ent, "annual"), ent, false),
        }
    }
    /// Mức phép năm phải có đến hiện tại: (target, full)
    pub async fn target_annual(&self, uid: i64, year: i64) -> (f64, f64) {
        let (full, ent, over) = self.full_annual(uid, year).await;
        if !self.cfg.monthly() {
            return (full, full);
        }
        let (cy, cm): (i64, i64) = (self.today[..4].parse().unwrap_or(0), self.today[5..7].parse().unwrap_or(1));
        let up_to = if year < cy { 12 } else if year > cy { 0 } else { cm };
        let first = if over { 1.0 } else { f_of(&ent, "first_month") };
        let eligible = (up_to as f64 - first + 1.0).max(0.0);
        let year_full = if over { full } else { f_of(&ent, "base") + f_of(&ent, "seniority") };
        let tgt = if up_to >= 12 { full } else { rd(full.min(year_full * eligible / 12.0)) };
        (tgt, full)
    }
    pub async fn ledger_sum(&self, uid: i64, year: i64, kinds: &[&str]) -> f64 {
        let mut b = tb![uid, year];
        b.extend(kinds.iter().map(|k| B::from(*k)));
        scalar_f(&self.db, &format!("SELECT COALESCE(SUM(days), 0) FROM to_ledger WHERE user_id = ? AND year = ? AND kind IN ({})", qmarks(kinds.len())), &b).await.unwrap_or(0.0)
    }
    /// Đồng bộ nhật ký cấp/cộng dồn phép năm với mức phải có (idempotent).
    pub async fn sync_annual_ledger(&self, uid: i64, year: i64, actor: Option<i64>) -> R<f64> {
        let (target, full) = self.target_annual(uid, year).await;
        let kind = if self.cfg.monthly() { "accrual" } else { "grant" };
        let have = self.ledger_sum(uid, year, &["grant", "accrual"]).await;
        let delta = rd(target - have);
        if delta.abs() < 1e-6 {
            return Ok(0.0);
        }
        let cy: i64 = self.today[..4].parse().unwrap_or(0);
        let period = if self.cfg.monthly() { if cy == year { self.today[..7].to_string() } else { format!("{year}-12") } } else { year.to_string() };
        let note = if self.cfg.monthly() {
            format!("Cộng dồn đến tháng {}/{year}: {}/{} ngày", &period[5..7], fmt_n(target), fmt_n(full))
        } else {
            format!("Phép năm {year}: {} ngày{}", fmt_n(full), if have != 0.0 { format!(" (điều chỉnh từ {})", fmt_n(have)) } else { String::new() })
        };
        self.ledger(&self.db, LedgerEntry { user_id: uid, year: Some(year), fund: "annual", kind, days: delta, period: Some(period), actor, note: Some(note), ..Default::default() }).await?;
        Ok(delta)
    }
    pub async fn run_accrual(&self, actor: Option<i64>) -> R<Value> {
        let year: i64 = self.today[..4].parse().unwrap_or(0);
        let mut n = 0;
        for uid in self.active_user_ids().await {
            if self.sync_annual_ledger(uid, year, actor).await? != 0.0 {
                n += 1;
            }
        }
        Ok(json!({"year": year, "mode": if self.cfg.monthly() {"monthly"} else {"annual"}, "changed": n}))
    }
    /// Phép năm dùng để tính quỹ (annual: đủ năm; monthly: số đã cộng dồn đến hiện tại).
    pub async fn annual_cap(&self, uid: i64, year: i64) -> f64 {
        let (target, full) = self.target_annual(uid, year).await;
        if self.cfg.monthly() { rd(full.min(target)) } else { full }
    }

    // ── Nhật ký biến động ─────────────────────────────────────────────────────────────────────
    pub async fn ledger<'e, E: Executor<'e, Database = Sqlite>>(&self, ex: E, e: LedgerEntry) -> R<()> {
        exec(
            ex,
            "INSERT INTO to_ledger (user_id, year, fund, kind, days, hours, request_id, grant_id, period, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &tb![e.user_id, e.year, e.fund, e.kind, rd(e.days), e.hours.map(rd), e.request_id, e.grant_id, e.period, e.note, e.actor, now_str()],
        )
        .await?;
        Ok(())
    }

    // ── Phân bổ trừ quỹ ───────────────────────────────────────────────────────────────────────
    pub fn fund_order(&self, mode: &str) -> Vec<String> {
        if mode == "comp" { vec!["comp".into()] } else { self.cfg.deduct_order() }
    }
    /// Phần quỹ đã giữ chỗ/đã trừ bởi đơn khác: khóa `fund|năm` hoặc `comp|grant`.
    async fn used_map(&self, uid: i64, exclude: i64, approved_only: bool) -> HashMap<String, f64> {
        let st = if approved_only { "'approved'" } else { "'pending','approved'" };
        let rs = rows(&self.db, &format!("SELECT a.fund, a.ref_year, a.grant_id, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.user_id = ? AND r.deleted_at IS NULL AND r.status IN ({st}) AND r.id <> ? GROUP BY a.fund, a.ref_year, a.grant_id"), &tb![uid, exclude]).await.unwrap_or_default();
        let mut m = HashMap::new();
        for r in rs {
            let k = if s_of(&r, "fund") == "comp" { format!("comp|{}", i_of(&r, "grant_id").unwrap_or(0)) } else { format!("{}|{}", s_of(&r, "fund"), i_of(&r, "ref_year").unwrap_or(0)) };
            *m.entry(k).or_insert(0.0) += f_of(&r, "days");
        }
        m.values_mut().for_each(|v| *v = rd(*v));
        m
    }
    pub async fn comp_grants_active(&self, uid: i64) -> Vec<Value> {
        rows(&self.db, "SELECT * FROM to_comp_grants WHERE user_id = ? AND status = 'active' AND days > 0 ORDER BY COALESCE(expires_on, '9999-12-31'), work_date, id", &tb![uid]).await.unwrap_or_default()
    }
    /// Phân bổ các ngày nghỉ (date, portion) vào các quỹ theo thứ tự cấu hình (ngày sớm trước).
    pub async fn allocate(&self, uid: i64, days: &[DayPlan], exclude: i64, mode: &str, force: bool, approved_only: bool) -> Alloc {
        let order = self.fund_order(mode);
        let used = self.used_map(uid, exclude, approved_only).await;
        let mut take: HashMap<String, f64> = HashMap::new();
        let mut caps: HashMap<String, f64> = HashMap::new();
        let grants = if order.iter().any(|o| o == "comp") { self.comp_grants_active(uid).await } else { vec![] };
        let mut out: Vec<(String, i64, Option<i64>, f64)> = vec![];
        let mut short = 0.0;
        let mut sorted: Vec<&DayPlan> = days.iter().collect();
        sorted.sort_by(|a, b| a.date.cmp(&b.date));
        for d in sorted {
            let mut need = rd(d.portion);
            let y: i64 = d.date[..4].parse().unwrap_or(0);
            for f in &order {
                if need <= 1e-9 {
                    break;
                }
                if f == "carried" || f == "annual" {
                    if f == "carried" {
                        if let Some(exp) = self.carry_expiry(y) {
                            if d.date > exp || self.today > exp {
                                continue;
                            }
                        }
                    }
                    let k = format!("{f}|{y}");
                    if !caps.contains_key(&k) {
                        let br = self.bal_row(uid, y).await;
                        let cap = if f == "carried" { f_of(&br, "carried_over") } else { rd(self.annual_cap(uid, y).await + f_of(&br, "adjustment")) };
                        caps.insert(k.clone(), cap);
                    }
                    let avail = rd(caps[&k] - used.get(&k).copied().unwrap_or(0.0) - take.get(&k).copied().unwrap_or(0.0));
                    let t = need.min(avail.max(0.0));
                    if t > 1e-9 {
                        *take.entry(k).or_insert(0.0) += t;
                        push_alloc(&mut out, f, y, None, t);
                        need = rd(need - t);
                    }
                } else if f == "comp" {
                    for g in &grants {
                        if need <= 1e-9 {
                            break;
                        }
                        let (wd, ex) = (s_of(g, "work_date"), g.get("expires_on").and_then(Value::as_str).map(String::from));
                        if !wd.is_empty() && wd > d.date {
                            continue;
                        }
                        if let Some(e) = &ex {
                            if d.date > *e || self.today > *e {
                                continue;
                            }
                        }
                        let gid = i_of(g, "id").unwrap_or(0);
                        let k = format!("comp|{gid}");
                        let avail = rd(f_of(g, "days") - used.get(&k).copied().unwrap_or(0.0) - take.get(&k).copied().unwrap_or(0.0));
                        let t = need.min(avail.max(0.0));
                        if t > 1e-9 {
                            *take.entry(k).or_insert(0.0) += t;
                            push_alloc(&mut out, "comp", y, Some(gid), t);
                            need = rd(need - t);
                        }
                    }
                }
            }
            if need > 1e-9 {
                short = rd(short + need);
                if force {
                    push_alloc(&mut out, if mode == "comp" { "comp" } else { "annual" }, y, None, need);
                }
            }
        }
        let ok = short <= 1e-9;
        let mut message = None;
        if !ok {
            let need = rd(days.iter().map(|x| x.portion).sum());
            let mut years: Vec<i64> = days.iter().map(|x| x.date[..4].parse().unwrap_or(0)).collect();
            years.sort();
            years.dedup();
            let mut parts: Vec<String> = vec![];
            for f in &order {
                if f == "comp" {
                    let cb = self.comp_balance(uid, exclude).await;
                    parts.push(format!("nghỉ bù còn {} ngày ({})", fmt_n(f_of(&cb, "available")), fmt_h(f_of(&cb, "available") * self.hpd())));
                } else {
                    for y in &years {
                        let k = format!("{f}|{y}");
                        let cap = caps.get(&k).copied().unwrap_or(0.0);
                        let mut avail = rd(cap - used.get(&k).copied().unwrap_or(0.0));
                        if f == "carried" {
                            let exp = self.carry_expiry(*y);
                            if exp.as_ref().map_or(false, |e| self.today > *e) {
                                avail = 0.0;
                            }
                            if cap == 0.0 {
                                continue;
                            }
                            parts.push(format!("phép tồn năm trước (dùng trong năm {y}) còn {} ngày{}", fmt_n(avail.max(0.0)), exp.map(|e| format!(", chỉ cho ngày nghỉ đến hết {}", fmt_d(&e))).unwrap_or_default()));
                        } else {
                            parts.push(format!("phép năm {y} còn {} ngày{}", fmt_n(avail.max(0.0)), if self.cfg.monthly() && self.today[..4].parse::<i64>().ok() == Some(*y) { " (đã cộng dồn đến tháng này)" } else { "" }));
                        }
                    }
                }
            }
            message = Some(if mode == "comp" {
                format!("Không đủ quỹ nghỉ bù: đơn {} ngày, còn thiếu {} ngày; {}. Nghỉ bù chỉ dùng cho ngày nghỉ sau ngày làm thêm và trước hạn dùng.", fmt_n(need), fmt_n(short), parts.join("; "))
            } else {
                format!("Không đủ quỹ phép: đơn {} ngày, còn thiếu {} ngày. Thứ tự trừ: {}; {}.", fmt_n(need), fmt_n(short), order.iter().map(|f| lbl(&FUNDS, f).to_lowercase()).collect::<Vec<_>>().join(", "), parts.join("; "))
            });
        }
        Alloc { ok, allocations: out.into_iter().map(|(fund, y, g, d)| json!({"fund": fund, "ref_year": y, "grant_id": g, "days": d})).collect(), short, message }
    }
    pub async fn allocations_of(&self, request_id: i64) -> Vec<Value> {
        rows(&self.db, "SELECT a.fund, a.ref_year, a.grant_id, a.days, g.work_date, g.expires_on FROM to_allocations a LEFT JOIN to_comp_grants g ON g.id = a.grant_id WHERE a.request_id = ? ORDER BY a.id", &tb![request_id]).await.unwrap_or_default()
    }
    pub fn allocation_text(list: &[Value]) -> String {
        list.iter()
            .map(|a| {
                let f = s_of(a, "fund");
                format!("{}{}: {} ngày", lbl(&FUNDS, &f), if f == "comp" { String::new() } else { format!(" {}", i_of(a, "ref_year").unwrap_or(0)) }, fmt_n(f_of(a, "days")))
            })
            .collect::<Vec<_>>()
            .join("; ")
    }
    pub async fn save_allocations(conn: &mut sqlx::SqliteConnection, request_id: i64, uid: i64, allocs: &[Value]) -> R<()> {
        exec(&mut *conn, "DELETE FROM to_allocations WHERE request_id = ?", &tb![request_id]).await?;
        for a in allocs {
            if f_of(a, "days") <= 1e-9 {
                continue;
            }
            exec(&mut *conn, "INSERT INTO to_allocations (request_id, user_id, fund, ref_year, grant_id, days, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", &tb![request_id, uid, s_of(a, "fund"), i_of(a, "ref_year"), i_of(a, "grant_id"), rd(f_of(a, "days")), now_str()]).await?;
        }
        Ok(())
    }
    /// Ghi nhật ký trừ (duyệt) hoặc hoàn (hủy đơn đã duyệt) theo đúng phân bổ đã có.
    pub async fn ledger_for_request(&self, conn: &mut sqlx::SqliteConnection, r: &Value, allocs: &[Value], kind: &str, actor: Option<i64>, note: Option<String>) -> R<()> {
        for a in allocs {
            let d = f_of(a, "days");
            let signed = if kind == "deduct" { -d } else { d };
            let fund: &'static str = match s_of(a, "fund").as_str() {
                "comp" => "comp",
                "carried" => "carried",
                _ => "annual",
            };
            self.ledger(
                &mut *conn,
                LedgerEntry {
                    user_id: i_of(r, "user_id").unwrap_or(0),
                    year: i_of(a, "ref_year"),
                    fund,
                    kind: if kind == "deduct" { "deduct" } else { "refund" },
                    days: signed,
                    hours: if fund == "comp" { Some(signed * self.hpd()) } else { None },
                    request_id: i_of(r, "id"),
                    grant_id: i_of(a, "grant_id"),
                    actor,
                    note: Some(note.clone().unwrap_or_else(|| format!("Đơn #{}: {}", i_of(r, "id").unwrap_or(0), s_of(r, "type_name")))),
                    ..Default::default()
                },
            )
            .await?;
        }
        Ok(())
    }

    /// Quỹ phép năm (tương thích module khác): total, used, pending, remaining, available…
    pub async fn balance(&self, uid: i64, year: i64, exclude: i64, detail: bool) -> Value {
        let ent = self.entitlement(uid, year).await;
        let b = self.bal_row(uid, year).await;
        let (fa_full, _, _) = self.full_annual(uid, year).await;
        let annual = self.annual_cap(uid, year).await;
        let carried = f_of(&b, "carried_over");
        let adjustment = f_of(&b, "adjustment");
        let expiry = self.carry_expiry(year);
        let expired = expiry.as_ref().map_or(false, |e| self.today > *e);
        let sums = rows(&self.db, "SELECT a.fund, r.status, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.user_id = ? AND a.ref_year = ? AND a.fund IN ('carried','annual') AND r.deleted_at IS NULL AND r.status IN ('approved','pending') AND r.id <> ? GROUP BY a.fund, r.status", &tb![uid, year, exclude]).await.unwrap_or_default();
        let s = |f: &str, st: &str| rd(sums.iter().find(|x| s_of(x, "fund") == f && s_of(x, "status") == st).map(|x| f_of(x, "days")).unwrap_or(0.0));
        let used = rd(s("carried", "approved") + s("annual", "approved"));
        let pending = rd(s("carried", "pending") + s("annual", "pending"));
        let carried_used = rd(s("carried", "approved") + s("carried", "pending"));
        let regular = rd(annual + adjustment);
        let carried_usable = if expired { carried_used } else { carried };
        let total = rd(regular + carried_usable);
        let regular_used = rd(s("annual", "approved") + s("annual", "pending"));
        let mut out = Map::new();
        if let Value::Object(e) = &ent {
            out.extend(e.clone());
        }
        for (k, v) in [
            ("user_id", json!(uid)),
            ("year", json!(year)),
            ("annual", json!(annual)),
            ("annual_full", json!(fa_full)),
            ("accrual_mode", json!(if self.cfg.monthly() { "monthly" } else { "annual" })),
            ("base_override", b.get("base_override").cloned().unwrap_or(Value::Null)),
            ("carried_over", json!(carried)),
            ("adjustment", json!(adjustment)),
            ("note", b.get("note").cloned().unwrap_or(Value::Null)),
            ("total", json!(total)),
            ("used", json!(used)),
            ("pending", json!(pending)),
            ("remaining", json!(rd(total - used))),
            ("available", json!(rd(total - used - pending))),
            ("updated_at", b.get("updated_at").cloned().unwrap_or(Value::Null)),
            ("updated_by", b.get("updated_by").cloned().unwrap_or(Value::Null)),
            ("carry_expiry", json!(expiry)),
            ("carry_expired", json!(expired)),
            ("carried_used", json!(carried_used)),
            ("carried_expired", json!(rd(carried - carried_usable))),
            ("carried_left", json!(if expired { 0.0 } else { rd(carried - carried_used) })),
            ("regular_total", json!(regular)),
            ("regular_used", json!(regular_used)),
            ("available_after_expiry", if expiry.is_some() && !expired { json!(rd(regular - regular_used)) } else { Value::Null }),
        ] {
            out.insert(k.into(), v);
        }
        if detail {
            let mut alloc: Map<String, Value> = Map::new();
            for a in rows(&self.db, "SELECT a.request_id, a.fund, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.user_id = ? AND a.ref_year = ? AND r.deleted_at IS NULL GROUP BY a.request_id, a.fund", &tb![uid, year]).await.unwrap_or_default() {
                let rid = i_of(&a, "request_id").unwrap_or(0).to_string();
                let e = alloc.entry(rid).or_insert(json!({"carried": 0.0, "regular": 0.0, "comp": 0.0}));
                let key = match s_of(&a, "fund").as_str() {
                    "carried" => "carried",
                    "annual" => "regular",
                    _ => "comp",
                };
                let cur = f_of(e, key);
                e[key] = json!(rd(cur + f_of(&a, "days")));
            }
            out.insert("allocation".into(), Value::Object(alloc));
        }
        Value::Object(out)
    }

    // ── Quỹ nghỉ bù ───────────────────────────────────────────────────────────────────────────
    pub async fn comp_balance(&self, uid: i64, exclude: i64) -> Value {
        let td = &self.today;
        let grants = rows(&self.db, "SELECT * FROM to_comp_grants WHERE user_id = ? AND status IN ('active','revoked') ORDER BY work_date DESC, id DESC", &tb![uid]).await.unwrap_or_default();
        let used_rows = rows(&self.db, "SELECT a.grant_id, r.status, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.user_id = ? AND a.fund = 'comp' AND r.deleted_at IS NULL AND r.status IN ('pending','approved') AND r.id <> ? GROUP BY a.grant_id, r.status", &tb![uid, exclude]).await.unwrap_or_default();
        let u = |gid: i64, st: &str| rd(used_rows.iter().find(|x| i_of(x, "grant_id").unwrap_or(0) == gid && s_of(x, "status") == st).map(|x| f_of(x, "days")).unwrap_or(0.0));
        let (mut total, mut used, mut pending, mut available, mut expired_left) = (0.0, 0.0, 0.0, 0.0, 0.0);
        let mut list = vec![];
        for g in &grants {
            let gid = i_of(g, "id").unwrap_or(0);
            let (ua, up) = (u(gid, "approved"), u(gid, "pending"));
            let left = rd(f_of(g, "days") - ua - up);
            let expired = g.get("expires_on").and_then(Value::as_str).map_or(false, |e| td.as_str() > e);
            if s_of(g, "status") == "active" {
                total += f_of(g, "days");
                used += ua;
                pending += up;
                if expired {
                    expired_left += left.max(0.0)
                } else {
                    available += left.max(0.0)
                }
            }
            let mut m = g.as_object().cloned().unwrap_or_default();
            m.insert("used".into(), json!(ua));
            m.insert("pending".into(), json!(up));
            m.insert("left".into(), json!(left));
            m.insert("expired".into(), json!(expired));
            list.push(Value::Object(m));
        }
        let orphan = u(0, "approved") + u(0, "pending");
        used = rd(used + u(0, "approved"));
        pending = rd(pending + u(0, "pending"));
        available = rd(available - orphan);
        let h = self.hpd();
        json!({"total": rd(total), "used": used, "pending": pending, "available": available, "expired": rd(expired_left), "hours_per_day": h, "available_hours": rd(available * h), "grants": list})
    }
    /// Cộng/cập nhật khoản nghỉ bù theo nguồn (module Chấm công gọi). hours ≤ 0 → thu hồi.
    pub async fn upsert_comp_grant(&self, uid: i64, source_type: &str, source_id: i64, work_date: &str, hours: f64, actor: Option<i64>, note: Option<String>) -> R<Option<Value>> {
        let hours = rd(hours.max(0.0));
        let ex = one(&self.db, "SELECT * FROM to_comp_grants WHERE source_type = ? AND source_id = ? AND status = 'active'", &tb![source_type, source_id]).await?;
        if hours == 0.0 {
            if ex.is_some() {
                self.revoke_comp_grant(source_type, source_id, actor, Some(note.unwrap_or_else(|| "Không còn giờ quy đổi nghỉ bù".into()))).await?;
            }
            return Ok(None);
        }
        let days = rd(hours / self.hpd());
        let months = self.cfg.f("comp_expiry_months") as i64;
        let expires = if months > 0 { Some(add_months(work_date, months)) } else { None };
        let year: i64 = work_date[..4].parse().unwrap_or(0);
        let label = if source_type == "overtime" { "làm thêm giờ".to_string() } else { source_type.to_string() };
        if let Some(e) = ex {
            if (f_of(&e, "hours") - hours).abs() < 1e-6 {
                return Ok(Some(json!({"grant_id": i_of(&e, "id"), "days": f_of(&e, "days"), "hours": f_of(&e, "hours"), "expires_on": e.get("expires_on")})));
            }
            let gid = i_of(&e, "id").unwrap_or(0);
            exec(&self.db, "UPDATE to_comp_grants SET hours = ?, days = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?", &tb![hours, days, note.clone(), now_str(), gid]).await?;
            self.ledger(&self.db, LedgerEntry { user_id: uid, year: Some(year), fund: "comp", kind: "comp_adjust", days: rd(days - f_of(&e, "days")), hours: Some(rd(hours - f_of(&e, "hours"))), grant_id: Some(gid), actor, note: Some(format!("Cập nhật nghỉ bù từ {label} #{source_id}: {} thành {}", fmt_h(f_of(&e, "hours")), fmt_h(hours))), ..Default::default() }).await?;
            return Ok(Some(json!({"grant_id": gid, "days": days, "hours": hours, "expires_on": e.get("expires_on")})));
        }
        let gid = exec(&self.db, "INSERT INTO to_comp_grants (user_id, source_type, source_id, work_date, hours, days, expires_on, note, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)", &tb![uid, source_type, source_id, work_date, hours, days, expires.clone(), note.clone(), actor, now_str(), now_str()]).await?;
        let src = if source_type == "overtime" { format!("Làm thêm giờ #{source_id}") } else if source_type == "manual" { format!("{} cộng", platform_core::cau_hinh::phong_hc(&self.db).await) } else { source_type.to_string() };
        self.ledger(&self.db, LedgerEntry { user_id: uid, year: Some(year), fund: "comp", kind: "comp_grant", days, hours: Some(hours), grant_id: Some(gid), actor, note: Some(format!("{src} ngày {}: {}{}{}", fmt_d(work_date), fmt_h(hours), expires.as_ref().map(|e| format!(", hạn dùng đến {}", fmt_d(e))).unwrap_or_default(), note.map(|n| format!(" ({n})")).unwrap_or_default())), ..Default::default() }).await?;
        Ok(Some(json!({"grant_id": gid, "days": days, "hours": hours, "expires_on": expires})))
    }
    /// Thu hồi khoản nghỉ bù theo nguồn (phần đã dùng vẫn giữ). Trả về số ngày còn lại bị thu hồi.
    pub async fn revoke_comp_grant(&self, source_type: &str, source_id: i64, actor: Option<i64>, note: Option<String>) -> R<f64> {
        let Some(g) = one(&self.db, "SELECT * FROM to_comp_grants WHERE source_type = ? AND source_id = ? AND status = 'active'", &tb![source_type, source_id]).await? else { return Ok(0.0) };
        let gid = i_of(&g, "id").unwrap_or(0);
        let used = rd(scalar_f(&self.db, "SELECT COALESCE(SUM(a.days), 0) FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.grant_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved')", &tb![gid]).await?);
        let left = rd(f_of(&g, "days") - used);
        exec(&self.db, "UPDATE to_comp_grants SET status = 'revoked', days = ?, hours = ?, revoked_at = ?, updated_at = ? WHERE id = ?", &tb![used, rd(used * self.hpd()), now_str(), now_str(), gid]).await?;
        let wd = s_of(&g, "work_date");
        let year: i64 = wd.get(..4).and_then(|s| s.parse().ok()).unwrap_or(0);
        let what = if source_type == "overtime" { format!("làm thêm giờ #{source_id}") } else { format!("#{gid}") };
        self.ledger(&self.db, LedgerEntry { user_id: i_of(&g, "user_id").unwrap_or(0), year: Some(year), fund: "comp", kind: "comp_revoke", days: -left, hours: Some(-rd(left * self.hpd())), grant_id: Some(gid), actor, note: Some(format!("Thu hồi nghỉ bù {what}{}{}", if used > 0.0 { format!(" (đã dùng {} ngày, giữ nguyên)", fmt_n(used)) } else { String::new() }, note.map(|n| format!(": {n}")).unwrap_or_default())), ..Default::default() }).await?;
        Ok(left)
    }
    /// Ghi nhật ký phép tồn/nghỉ bù hết hạn (một lần cho mỗi khoản).
    pub async fn log_expirations(&self) -> R<i64> {
        let td = self.today.clone();
        let y: i64 = td[..4].parse().unwrap_or(0);
        let mut n = 0;
        if let Some(exp) = self.carry_expiry(y) {
            if td > exp {
                for uid in self.active_user_ids().await {
                    if exists(&self.db, "SELECT 1 FROM to_ledger WHERE user_id = ? AND year = ? AND kind = 'expire'", &tb![uid, y]).await? {
                        continue;
                    }
                    let b = self.balance(uid, y, 0, false).await;
                    let ce = f_of(&b, "carried_expired");
                    if ce > 1e-9 {
                        self.ledger(&self.db, LedgerEntry { user_id: uid, year: Some(y), fund: "carried", kind: "expire", days: -ce, note: Some(format!("Phép tồn năm trước chưa dùng hết hạn ngày {}", fmt_d(&exp))), ..Default::default() }).await?;
                        n += 1;
                    }
                }
            }
        }
        for g in rows(&self.db, "SELECT * FROM to_comp_grants WHERE status = 'active' AND expires_on IS NOT NULL AND expires_on < ?", &tb![&td]).await? {
            let gid = i_of(&g, "id").unwrap_or(0);
            if exists(&self.db, "SELECT 1 FROM to_ledger WHERE grant_id = ? AND kind = 'comp_expire'", &tb![gid]).await? {
                continue;
            }
            let used = rd(scalar_f(&self.db, "SELECT COALESCE(SUM(a.days), 0) FROM to_allocations a JOIN to_requests r ON r.id = a.request_id WHERE a.grant_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved')", &tb![gid]).await?);
            let left = rd(f_of(&g, "days") - used);
            if left > 1e-9 {
                let (wd, eo) = (s_of(&g, "work_date"), s_of(&g, "expires_on"));
                self.ledger(&self.db, LedgerEntry { user_id: i_of(&g, "user_id").unwrap_or(0), year: eo.get(..4).and_then(|s| s.parse().ok()), fund: "comp", kind: "comp_expire", days: -left, hours: Some(-rd(left * self.hpd())), grant_id: Some(gid), note: Some(format!("Nghỉ bù làm thêm ngày {} hết hạn ngày {}", fmt_d(&wd), fmt_d(&eo))), ..Default::default() }).await?;
                n += 1;
            }
        }
        Ok(n)
    }
}

fn push_alloc(out: &mut Vec<(String, i64, Option<i64>, f64)>, fund: &str, y: i64, g: Option<i64>, amt: f64) {
    let same = |e: &(String, i64, Option<i64>, f64)| e.0 == fund && (fund == "comp" || e.1 == y) && e.2 == g;
    if let Some(e) = out.iter_mut().find(|e| same(e)) {
        e.3 = rd(e.3 + amt);
    } else {
        out.push((fund.to_string(), y, g, rd(amt)));
    }
}

#[derive(Default, Clone)]
pub struct LedgerEntry {
    pub user_id: i64,
    pub year: Option<i64>,
    pub fund: &'static str,
    pub kind: &'static str,
    pub days: f64,
    pub hours: Option<f64>,
    pub request_id: Option<i64>,
    pub grant_id: Option<i64>,
    pub period: Option<String>,
    pub note: Option<String>,
    pub actor: Option<i64>,
}
#[derive(Clone, Debug)]
pub struct DayPlan {
    pub date: String,
    pub part: String,
    pub portion: f64,
    pub from_time: Option<String>,
    pub to_time: Option<String>,
    pub hours: Option<f64>,
}
pub struct Alloc {
    pub ok: bool,
    pub allocations: Vec<Value>,
    pub short: f64,
    pub message: Option<String>,
}
