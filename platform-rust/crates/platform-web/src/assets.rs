//! assets — module TÀI SẢN CÔNG, port từ Node `server/modules/assets/service.js` (dialect SQLite).
//!
//! Đã port (lõi thuần, có test): định dạng tiền, đọc ngày/tiền nhập tay, đọc mã quét, sinh mã theo mẫu,
//! bảng hao mòn đường thẳng (3 quy tắc năm đầu, số đã chốt, số dư đầu kỳ), quyền xem theo phạm vi
//! (all / phòng quản lý / người giữ), gieo quyền + đếm mã tự sinh.
//! NỢ: routes `/api/assets/*` (danh mục, sổ, biến động, kiểm kê, báo cáo, CSV, QR), đăng ký entity,
//! thông báo/audit, chốt hao mòn cuối năm.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use platform_core::{PgPool, User};
use std::collections::HashMap;

pub const PERM_MANAGE: &str = "assets.manage";
pub const PERM_VIEW_ALL: &str = "assets.view_all";

/// Tình trạng còn theo dõi trên sổ (chưa ghi giảm).
pub const ON_BOOK: &[&str] = &["in_use", "unused", "broken", "repairing", "pending_disposal"];

/// 1234567 → "1.234.567 đ"
pub fn fmt_money(n: Option<f64>) -> String {
    let Some(n) = n else { return String::new() };
    let v = n.round() as i64;
    let digits = v.abs().to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    format!("{}{} đ", if v < 0 { "-" } else { "" }, out)
}

/// Ngày nhập tay: YYYY-MM-DD, DD/MM/YYYY, MM/YYYY, YYYY. `Ok(None)` = trống; `Err(())` = không hợp lệ.
pub fn parse_date_loose(v: &str) -> Result<Option<String>, ()> {
    let s = v.trim();
    if s.is_empty() {
        return Ok(None);
    }
    let nums = |sep: &[char]| -> Option<Vec<u32>> { s.split(|c| sep.contains(&c)).map(|p| if p.is_empty() || !p.chars().all(|c| c.is_ascii_digit()) { None } else { p.parse().ok() }).collect() };
    if s.len() >= 8 && s.as_bytes()[4] == b'-' {
        if let Some(p) = nums(&['-']).filter(|p| p.len() == 3 || (p.len() == 4)) .or_else(|| nums(&['-', ' ', 'T']).filter(|p| p.len() >= 3)) {
            if s[..4].chars().all(|c| c.is_ascii_digit()) {
                return Ok(Some(format!("{:04}-{:02}-{:02}", p[0], p[1], p[2])));
            }
        }
        let head: Vec<&str> = s.get(..10).unwrap_or(s).split('-').collect();
        if head.len() == 3 {
            if let (Ok(y), Ok(m), Ok(d)) = (head[0].parse::<u32>(), head[1].parse::<u32>(), head[2].parse::<u32>()) {
                return Ok(Some(format!("{y:04}-{m:02}-{d:02}")));
            }
        }
        return Err(());
    }
    if s.len() == 4 && s.chars().all(|c| c.is_ascii_digit()) {
        return Ok(Some(format!("{s}-01-01")));
    }
    match nums(&['/', '.', '-']) {
        Some(p) if p.len() == 3 && s.rsplit(|c| "/.-".contains(c)).next().map_or(false, |y| y.len() == 4) => Ok(Some(format!("{:04}-{:02}-{:02}", p[2], p[1], p[0]))),
        Some(p) if p.len() == 2 && s.rsplit(|c| "/.-".contains(c)).next().map_or(false, |y| y.len() == 4) => Ok(Some(format!("{:04}-{:02}-01", p[1], p[0]))),
        _ => Err(()),
    }
}

/// Số tiền: "20.000.000", "20,000,000", "20000000 đ", "1.234.567,50" → đồng (làm tròn). `Ok(None)` = trống.
pub fn parse_money(v: &str) -> Result<Option<i64>, ()> {
    let mut s = v.trim().to_lowercase();
    for suf in ["vnđ", "vnd", "đ"] {
        s = s.replace(suf, "");
    }
    s.retain(|c| !c.is_whitespace());
    if s.is_empty() {
        return Ok(None);
    }
    let (neg, body) = match s.strip_prefix('-') {
        Some(b) => (true, b.to_string()),
        None => (false, s.clone()),
    };
    let sign = |x: i64| if neg { -x } else { x };
    if body.chars().all(|c| c.is_ascii_digit()) {
        return body.parse::<i64>().map(|x| Some(sign(x))).map_err(|_| ());
    }
    if !body.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',') {
        return Err(());
    }
    // nhóm nghìn thuần: 1-3 chữ số rồi (sep + 3 chữ số)+, cùng một loại sep
    let seps: Vec<char> = body.chars().filter(|c| *c == '.' || *c == ',').collect();
    let parts: Vec<&str> = body.split(|c| c == '.' || c == ',').collect();
    let same_sep = seps.iter().all(|c| *c == seps[0]);
    if same_sep && parts[0].len() <= 3 && !parts[0].is_empty() && parts[1..].iter().all(|p| p.len() == 3) {
        return body.replace(['.', ','], "").parse::<i64>().map(|x| Some(sign(x))).map_err(|_| ());
    }
    // có phần lẻ: ký tự phân cách cuối + 1–2 chữ số
    let last = body.rfind(|c| c == '.' || c == ',').ok_or(())?;
    let (int_part, frac) = (&body[..last], &body[last + 1..]);
    if (1..=2).contains(&frac.len()) && frac.chars().all(|c| c.is_ascii_digit()) {
        let int_clean: String = int_part.chars().filter(|c| c.is_ascii_digit()).collect();
        if int_clean.is_empty() {
            return Err(());
        }
        let f: f64 = format!("{int_clean}.{frac}").parse().map_err(|_| ())?;
        return Ok(Some(sign(f.round() as i64)));
    }
    Err(())
}

#[derive(Debug, PartialEq)]
pub enum CodeInput {
    Code(String),
    Id(i64),
    Empty,
}
/// Mã từ nội dung quét/nhập: mã thuần, `.../assets/code/<mã>` hoặc `.../#/assets/<id>`.
pub fn parse_code_input(s: &str) -> CodeInput {
    let st = s.trim();
    if st.is_empty() {
        return CodeInput::Empty;
    }
    for tok in st.split_whitespace() {
        if let Some(i) = tok.find("/assets/code/") {
            let rest = &tok[i + 13..];
            let end = rest.find(|c| c == '/' || c == '?' || c == '#').unwrap_or(rest.len());
            return CodeInput::Code(rest[..end].to_string());
        }
        if let Some(i) = tok.find("#/assets/") {
            let rest = &tok[i + 9..];
            let d: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            let after = &rest[d.len()..];
            if !d.is_empty() && (after.is_empty() || after.starts_with('/') || after.starts_with('?')) {
                return CodeInput::Id(d.parse().unwrap_or(0));
            }
        }
    }
    CodeInput::Code(st.split_whitespace().next().unwrap_or("").to_string())
}

/// Mã theo mẫu: `{prefix}` `{yyyy}` `{yy}` `{seq}` `{seq:N}`.
pub fn render_code(pattern: &str, prefix: &str, year: &str, seq: i64) -> String {
    let mut out = pattern.replace("{prefix}", prefix).replace("{yyyy}", year).replace("{yy}", year.get(2..).unwrap_or(year));
    while let Some(i) = out.find("{seq") {
        let Some(j) = out[i..].find('}') else { break };
        let spec = &out[i + 4..i + j];
        let w: usize = spec.strip_prefix(':').and_then(|x| x.parse().ok()).unwrap_or(1);
        out.replace_range(i..i + j + 1, &format!("{seq:0w$}"));
    }
    out
}
pub fn clean_prefix(s: &str) -> String {
    let c: String = s.to_uppercase().chars().filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || "_.-".contains(*c)).collect();
    if c.is_empty() { "TS".into() } else { c }
}

// ── Hao mòn đường thẳng ──────────────────────────────────────────────────────────────────────
#[derive(Default, Clone)]
pub struct AssetFin {
    pub id: i64,
    pub original_cost: f64,
    /// tỷ lệ %/năm đã chọn (ưu tiên riêng tài sản, không thì của danh mục)
    pub rate: f64,
    pub in_use_date: Option<String>,
    pub purchase_date: Option<String>,
    pub decrease_date: Option<String>,
    pub opening_depreciation: Option<f64>,
    pub opening_year: Option<i64>,
}
#[derive(Debug, Clone, PartialEq)]
pub struct YearRow {
    pub year: i64,
    pub amount: f64,
    pub accumulated: f64,
    pub remaining: f64,
    pub closed: bool,
}
#[derive(Debug, Default)]
pub struct Schedule {
    pub rate: f64,
    pub annual: f64,
    pub rows: Vec<YearRow>,
    pub accumulated: f64,
    pub remaining: f64,
    pub amount_year: f64,
    pub accumulated_begin: f64,
    pub start_year: Option<i64>,
    pub end_year: Option<i64>,
}
/// `closed`: năm → (mức, lũy kế) đã chốt. `rule`: full | months | next_year.
pub fn schedule(a: &AssetFin, to_year: i64, closed: &HashMap<i64, (f64, f64)>, rule: &str) -> Schedule {
    let cost = a.original_cost.max(0.0);
    let start = a.in_use_date.as_deref().or(a.purchase_date.as_deref());
    let mut res = Schedule { rate: a.rate, remaining: cost, ..Default::default() };
    if !(a.rate > 0.0) || cost == 0.0 || start.is_none() {
        if let Some(op) = a.opening_depreciation {
            res.accumulated = cost.min(op.max(0.0));
            res.remaining = cost - res.accumulated;
            res.accumulated_begin = res.accumulated;
        }
        return res;
    }
    let start = start.unwrap();
    let annual = (cost * a.rate / 100.0).round();
    res.annual = annual;
    let sy: i64 = start.get(..4).and_then(|x| x.parse().ok()).unwrap_or(0);
    let sm: i64 = start.get(5..7).and_then(|x| x.parse().ok()).filter(|m| *m > 0).unwrap_or(1);
    let dy: Option<i64> = a.decrease_date.as_deref().and_then(|d| d.get(..4)).and_then(|x| x.parse().ok());
    let dm: i64 = a.decrease_date.as_deref().and_then(|d| d.get(5..7)).and_then(|x| x.parse().ok()).filter(|m| *m > 0).unwrap_or(12);
    res.start_year = Some(sy);
    let (mut acc, mut y) = (0.0f64, sy);
    if let (Some(op), Some(oy)) = (a.opening_depreciation, a.opening_year) {
        if oy > 0 {
            acc = cost.min(op.max(0.0));
            y = sy.max(oy + 1);
        }
    }
    while y <= to_year {
        if dy.map_or(false, |d| y > d) {
            break;
        }
        let (amt, closed_flag);
        if let Some((ca, cacc)) = closed.get(&y) {
            amt = *ca;
            acc = *cacc;
            closed_flag = true;
        } else {
            let first_m = if y == sy { sm } else { 1 };
            let last_m = if dy == Some(y) { dm } else { 12 };
            let months = (last_m - first_m + 1).max(0);
            let raw = match rule {
                "months" => (annual * months as f64 / 12.0).round(),
                "next_year" => if y == sy { 0.0 } else { annual },
                _ => if months > 0 { annual } else { 0.0 },
            };
            amt = raw.min(cost - acc).max(0.0);
            acc += amt;
            closed_flag = false;
        }
        res.rows.push(YearRow { year: y, amount: amt, accumulated: acc, remaining: cost - acc, closed: closed_flag });
        if acc >= cost && res.end_year.is_none() {
            res.end_year = Some(y);
        }
        y += 1;
    }
    res.accumulated = acc;
    res.remaining = cost - acc;
    if let Some(last) = res.rows.last() {
        if last.year == to_year {
            res.amount_year = last.amount;
        }
    }
    res.accumulated_begin = acc - res.amount_year;
    res
}

// ── Quyền xem ─────────────────────────────────────────────────────────────────────────────────
#[derive(Debug, PartialEq)]
pub struct Scope {
    pub all: bool,
    pub manage: bool,
    pub dept_ids: Vec<i64>,
}

#[derive(Clone)]
pub struct AssetService {
    pub(crate) db: PgPool,
    /// Cầu sự kiện A3 (Rust → Node). Dựng từ cùng biến môi trường với `Config`.
    events: crate::events::Events,
}

impl AssetService {
    pub fn new(db: PgPool) -> Self {
        let upstream = std::env::var("NODE_UPSTREAM").unwrap_or_else(|_| "http://127.0.0.1:8081".to_string());
        let secret = std::env::var("INTERNAL_EVENT_SECRET").unwrap_or_default();
        Self { db, events: crate::events::Events::new(reqwest::Client::new(), &upstream, &secret) }
    }
    /// Phát sự kiện create/update/delete ứng với một thao tác đã ghi nhật ký. Payload chỉ có id, không nội dung.
    pub(crate) fn emit_change(&self, uid: i64, action: &str, entity: &str, id: Option<i64>) {
        self.events.emit(&event_name(action), serde_json::json!({ "id": id, "type": entity, "action": action, "actor_id": uid }));
    }
    /// Phạm vi dữ liệu: quản lý ⇒ tất cả; có `view_all` từ vai trò khác `manager` ⇒ tất cả; còn lại ⇒ phòng mình quản lý.
    pub async fn scope_of(&self, u: &User) -> Scope {
        if u.can(PERM_MANAGE) {
            return Scope { all: true, manage: true, dept_ids: vec![] };
        }
        if u.can(PERM_VIEW_ALL) {
            let other: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN role_permissions rp ON rp.role_id = r.id \
                 WHERE ur.user_id = ? AND r.code <> 'manager' AND rp.perm_code = ?",
            )
            .bind(u.id)
            .bind(PERM_VIEW_ALL)
            .fetch_one(&self.db)
            .await
            .unwrap_or(0);
            if other > 0 {
                return Scope { all: true, manage: false, dept_ids: vec![] };
            }
        }
        Scope { all: false, manage: false, dept_ids: u.managed_dept_ids.clone() }
    }
    /// Người giữ / phòng quản lý / quản lý được xem tài sản (tầng 2 rút gọn; lịch sử giao nhận + tổ kiểm kê sẽ bổ sung cùng routes).
    pub fn can_view_basic(scope: &Scope, user_id: i64, holder_id: Option<i64>, department_id: Option<i64>) -> bool {
        scope.all || holder_id == Some(user_id) || department_id.map_or(false, |d| scope.dept_ids.contains(&d))
    }
    /// Đếm mã tự sinh (`ast_counters`), nguyên tử.
    pub async fn next_seq(&self, key: &str) -> Result<i64, sqlx::Error> {
        sqlx::query_scalar("INSERT INTO ast_counters (key, last) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET last = last + 1 RETURNING last")
            .bind(key)
            .fetch_one(&self.db)
            .await
    }
    /// Sinh mã tài sản theo mẫu; bỏ qua số đã bị mã khác chiếm.
    pub async fn gen_asset_code(&self, pattern: &str, code_prefix: &str, date: &str) -> Result<String, sqlx::Error> {
        let prefix = clean_prefix(code_prefix);
        let year = date.get(..4).unwrap_or("0000");
        let key = format!("asset|{}|{}", prefix, if pattern.contains("{yy}") || pattern.contains("{yyyy}") { year } else { "" });
        for _ in 0..1000 {
            let seq = self.next_seq(&key).await?;
            let code = render_code(pattern, &prefix, year, seq);
            let taken: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_assets WHERE code = ? AND deleted_at IS NULL").bind(&code).fetch_one(&self.db).await?;
            if taken == 0 {
                return Ok(code);
            }
        }
        Err(sqlx::Error::Protocol("Không sinh được mã tài sản — kiểm tra mẫu mã".into()))
    }
}

/// `asset.create` → `asset.created`; lập biên bản (`asset_move.<loại>`) → `asset_move.created`; còn lại là `updated`.
pub fn event_name(action: &str) -> String {
    let (entity, verb) = action.split_once('.').unwrap_or((action, "update"));
    let kind = match verb {
        "create" => "created",
        "delete" => "deleted",
        "allocate" | "revoke" | "transfer" | "repair" | "dispose" | "report" if entity == "asset_move" => "created",
        _ => "updated",
    };
    format!("{entity}.{kind}")
}

/// Gieo 2 quyền + gán vai trò mặc định (admin, asset_manager: cả hai; director, manager: xem toàn bộ).
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    for (c, n) in [
        (PERM_MANAGE, "Quản lý tài sản công: danh mục, sổ tài sản, cấp phát, thu hồi, điều chuyển, sửa chữa, thanh lý, kiểm kê, chốt hao mòn, nhập CSV"),
        (PERM_VIEW_ALL, "Xem toàn bộ tài sản và báo cáo tài sản (cấp qua vai trò Trưởng/Phó phòng: chỉ phòng mình quản lý)"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'assets', ?)").bind(c).bind(n).execute(db).await?;
    }
    for (role, perms) in [("admin", &[PERM_MANAGE, PERM_VIEW_ALL][..]), ("asset_manager", &[PERM_MANAGE, PERM_VIEW_ALL][..]), ("director", &[PERM_VIEW_ALL][..]), ("manager", &[PERM_VIEW_ALL][..])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT r.id, ? FROM roles r WHERE r.code = ?").bind(*p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn money_fmt_parse() {
        assert_eq!(fmt_money(Some(1234567.0)), "1.234.567 đ");
        assert_eq!(fmt_money(Some(-500.0)), "-500 đ");
        assert_eq!(fmt_money(None), "");
        assert_eq!(parse_money("20.000.000"), Ok(Some(20_000_000)));
        assert_eq!(parse_money("20,000,000"), Ok(Some(20_000_000)));
        assert_eq!(parse_money("20000000 đ"), Ok(Some(20_000_000)));
        assert_eq!(parse_money("1.234.567,50"), Ok(Some(1_234_568)));
        assert_eq!(parse_money("1,234,567.50"), Ok(Some(1_234_568)));
        assert_eq!(parse_money(""), Ok(None));
        assert!(parse_money("abc").is_err());
    }

    #[test]
    fn dates() {
        assert_eq!(parse_date_loose("2026-3-5"), Ok(Some("2026-03-05".into())));
        assert_eq!(parse_date_loose("05/03/2026"), Ok(Some("2026-03-05".into())));
        assert_eq!(parse_date_loose("3/2026"), Ok(Some("2026-03-01".into())));
        assert_eq!(parse_date_loose("2026"), Ok(Some("2026-01-01".into())));
        assert_eq!(parse_date_loose("2026-03-05 10:00:00"), Ok(Some("2026-03-05".into())));
        assert_eq!(parse_date_loose(" "), Ok(None));
        assert!(parse_date_loose("hôm qua").is_err());
    }

    #[test]
    fn code_input_and_render() {
        assert_eq!(parse_code_input("https://x/#/assets/code/MMVP-2026-0003?x=1"), CodeInput::Code("MMVP-2026-0003".into()));
        assert_eq!(parse_code_input("https://x/#/assets/42"), CodeInput::Id(42));
        assert_eq!(parse_code_input("  MMVP-1 abc "), CodeInput::Code("MMVP-1".into()));
        assert_eq!(parse_code_input(""), CodeInput::Empty);
        assert_eq!(render_code("{prefix}-{yyyy}-{seq:4}", "MMVP", "2026", 7), "MMVP-2026-0007");
        assert_eq!(render_code("{prefix}{yy}/{seq}", "OTO", "2026", 12), "OTO26/12");
        assert_eq!(clean_prefix("mmvp ü!"), "MMVP");
        assert_eq!(clean_prefix("###"), "TS");
    }

    fn fin() -> AssetFin {
        AssetFin { id: 1, original_cost: 12_000_000.0, rate: 20.0, in_use_date: Some("2024-07-15".into()), ..Default::default() }
    }

    #[test]
    fn depreciation_rules() {
        let none = HashMap::new();
        // full: năm đầu tính đủ 2.400.000
        let s = schedule(&fin(), 2026, &none, "full");
        assert_eq!(s.annual, 2_400_000.0);
        assert_eq!(s.rows.iter().map(|r| r.amount).collect::<Vec<_>>(), vec![2_400_000.0; 3]);
        assert_eq!(s.accumulated, 7_200_000.0);
        assert_eq!(s.remaining, 4_800_000.0);
        // months: 2024 từ tháng 7 → 6 tháng
        let s = schedule(&fin(), 2025, &none, "months");
        assert_eq!(s.rows[0].amount, 1_200_000.0);
        assert_eq!(s.rows[1].amount, 2_400_000.0);
        // next_year: năm đầu 0
        let s = schedule(&fin(), 2025, &none, "next_year");
        assert_eq!(s.rows[0].amount, 0.0);
        assert_eq!(s.accumulated, 2_400_000.0);
    }

    #[test]
    fn depreciation_caps_decrease_closed() {
        let none = HashMap::new();
        // hết nguyên giá sau 5 năm, không vượt
        let s = schedule(&fin(), 2040, &none, "full");
        assert_eq!(s.accumulated, 12_000_000.0);
        assert_eq!(s.remaining, 0.0);
        assert_eq!(s.end_year, Some(2028));
        // ghi giảm giữa 2026 (tháng 6): dừng sau 2026
        let mut a = fin();
        a.decrease_date = Some("2026-06-30".into());
        let s = schedule(&a, 2030, &none, "months");
        assert_eq!(s.rows.last().unwrap().year, 2026);
        assert_eq!(s.rows.last().unwrap().amount, 1_200_000.0);
        // số đã chốt thắng tính toán
        let mut closed = HashMap::new();
        closed.insert(2025, (1_000_000.0, 3_000_000.0));
        let s = schedule(&fin(), 2026, &closed, "full");
        assert!(s.rows[1].closed);
        assert_eq!(s.rows[1].accumulated, 3_000_000.0);
        assert_eq!(s.accumulated, 5_400_000.0);
        // không tỷ lệ → chỉ số dư đầu kỳ
        let mut b = fin();
        b.rate = 0.0;
        b.opening_depreciation = Some(500_000.0);
        let s = schedule(&b, 2026, &none, "full");
        assert_eq!((s.accumulated, s.remaining), (500_000.0, 11_500_000.0));
    }

    #[test]
    fn event_names() {
        assert_eq!(event_name("asset.create"), "asset.created");
        assert_eq!(event_name("asset_category.delete"), "asset_category.deleted");
        assert_eq!(event_name("asset_move.allocate"), "asset_move.created");
        assert_eq!(event_name("asset.status"), "asset.updated");
    }

    #[test]
    fn view_basic() {
        let sc = Scope { all: false, manage: false, dept_ids: vec![3] };
        assert!(AssetService::can_view_basic(&sc, 9, Some(9), None));
        assert!(AssetService::can_view_basic(&sc, 9, None, Some(3)));
        assert!(!AssetService::can_view_basic(&sc, 9, Some(1), Some(4)));
    }

    #[tokio::test]
    async fn counters_and_codes() {
        let p = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE ast_counters (key TEXT PRIMARY KEY, last INTEGER)").execute(&p).await.unwrap();
        sqlx::query("CREATE TABLE ast_assets (id INTEGER PRIMARY KEY, code TEXT, deleted_at TEXT)").execute(&p).await.unwrap();
        sqlx::query("INSERT INTO ast_assets (code) VALUES ('MMVP-2026-0002')").execute(&p).await.unwrap();
        let svc = AssetService::new(p);
        assert_eq!(svc.gen_asset_code("{prefix}-{yyyy}-{seq:4}", "mmvp", "2026-05-01").await.unwrap(), "MMVP-2026-0001");
        // 0002 đã bị chiếm → nhảy sang 0003
        assert_eq!(svc.gen_asset_code("{prefix}-{yyyy}-{seq:4}", "mmvp", "2026-05-02").await.unwrap(), "MMVP-2026-0003");
        // năm khác đếm riêng
        assert_eq!(svc.gen_asset_code("{prefix}-{yyyy}-{seq:4}", "mmvp", "2027-01-01").await.unwrap(), "MMVP-2027-0001");
    }
}
