//! tables — dịch vụ: quyền (Quản lý/Biên tập/Xem), chuẩn hóa ô, công thức, truy vấn bản ghi. Khớp `service.js`.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub(crate) mod rows; // quyền cấp dòng theo giá trị trường
use crate::goals::row_json;
use crate::meetings::{bad, db_err, forbidden, into_resp};
use crate::tables_calc as C;
use crate::tables_formula as F;
use crate::tables_formula::{js_num, js_round};
use axum::response::Response;
use serde_json::{json, Map, Value};
use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet};

pub(crate) const PERM_CREATE: &str = "tables.create";
pub(crate) const PERM_MANAGE_ALL: &str = "tables.manage_all";
pub(crate) const PERM_FORMS: &str = "tables.public_forms";

pub(crate) const TYPES: &[(&str, &str)] = &[
    ("text", "Văn bản"),
    ("longtext", "Văn bản dài"),
    ("number", "Số"),
    ("currency", "Tiền"),
    ("date", "Ngày"),
    ("select", "Chọn một"),
    ("multiselect", "Chọn nhiều"),
    ("checkbox", "Ô đánh dấu"),
    ("user", "Người dùng"),
    ("file", "Tệp"),
    ("formula", "Công thức"),
    ("link", "Liên kết bảng khác"),
];
/// Kiểu chỉ có ở bản Rust: không đưa vào `TYPES` để `/api/tables/meta` giữ nguyên dạng của Node.
const EXTRA_TYPES: &[(&str, &str)] = &[("lookup", "Tra cứu"), ("rollup", "Tổng hợp")];
pub(crate) const ROLES: &[(&str, &str)] = &[("manager", "Quản lý"), ("editor", "Biên tập"), ("viewer", "Xem")];
pub(crate) const CHOICE_COLORS: &[&str] = &["blue", "green", "orange", "red", "violet", "cyan", "gray"];
pub(crate) const PUBLIC_FORM_TYPES: &[&str] = &["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "file"];
pub(crate) const MAX_COLUMNS: usize = 100;
pub(crate) const MAX_RECORDS: i64 = 40000;
const MAX_CHOICES: usize = 100;
const MAX_LINKS: usize = 100;
const MAX_FILES: i64 = 10;
const MAX_TEXT: usize = 1000;
const MAX_LONGTEXT: usize = 20000;

pub(crate) type R<T> = Result<T, Response>;
pub(crate) fn bd<T>(m: impl Into<String>) -> R<T> {
    Err(into_resp(bad(m)))
}
pub(crate) fn fb<T>(m: &str) -> R<T> {
    Err(into_resp(forbidden(m)))
}
pub(crate) fn de(e: sqlx::Error) -> Response {
    into_resp(db_err(e))
}
pub(crate) fn type_label(t: &str) -> &'static str {
    TYPES.iter().chain(EXTRA_TYPES).find(|(k, _)| *k == t).map(|(_, v)| *v).unwrap_or("")
}
pub(crate) fn key(id: i64) -> String {
    format!("c{id}")
}

pub(crate) fn unaccent(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars().flat_map(|c| c.to_lowercase()) {
        let m = match c {
            'à' | 'á' | 'ả' | 'ã' | 'ạ' | 'ă' | 'ằ' | 'ắ' | 'ẳ' | 'ẵ' | 'ặ' | 'â' | 'ầ' | 'ấ' | 'ẩ' | 'ẫ' | 'ậ' | 'ä' | 'å' => 'a',
            'è' | 'é' | 'ẻ' | 'ẽ' | 'ẹ' | 'ê' | 'ề' | 'ế' | 'ể' | 'ễ' | 'ệ' | 'ë' => 'e',
            'ì' | 'í' | 'ỉ' | 'ĩ' | 'ị' | 'ï' | 'î' => 'i',
            'ò' | 'ó' | 'ỏ' | 'õ' | 'ọ' | 'ô' | 'ồ' | 'ố' | 'ổ' | 'ỗ' | 'ộ' | 'ơ' | 'ờ' | 'ớ' | 'ở' | 'ỡ' | 'ợ' | 'ö' => 'o',
            'ù' | 'ú' | 'ủ' | 'ũ' | 'ụ' | 'ư' | 'ừ' | 'ứ' | 'ử' | 'ữ' | 'ự' | 'ü' | 'û' => 'u',
            'ỳ' | 'ý' | 'ỷ' | 'ỹ' | 'ỵ' => 'y',
            'đ' => 'd',
            'ç' => 'c',
            'ñ' => 'n',
            '\u{0300}'..='\u{036f}' => continue,
            o => o,
        };
        out.push(m);
    }
    out
}
fn like_esc(s: &str) -> String {
    s.chars().fold(String::new(), |mut a, c| {
        if matches!(c, '\\' | '%' | '_') {
            a.push('\\');
        }
        a.push(c);
        a
    })
}
fn strip_ctl(s: &str, keep_nl: bool) -> String {
    s.chars()
        .filter_map(|c| {
            let n = c as u32;
            let bad_c = if keep_nl { n <= 8 || n == 0x0B || n == 0x0C || (0x0E..=0x1F).contains(&n) || n == 0x7F } else { n <= 0x1F || n == 0x7F };
            if bad_c {
                if keep_nl { None } else { Some(' ') }
            } else {
                Some(c)
            }
        })
        .collect()
}
/// `String(v)` của JS.
pub(crate) fn js_str(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_f64().map(js_num).unwrap_or_default(),
        Value::Bool(b) => b.to_string(),
        Value::Null => "null".into(),
        Value::Array(a) => a.iter().map(js_str).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}
pub(crate) fn is_empty(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        _ => false,
    }
}
/// Số → JSON (nguyên nếu là số nguyên).
pub(crate) fn numv(x: f64) -> Value {
    if x.is_finite() && x.fract() == 0.0 && x.abs() < 1e15 {
        json!(x as i64)
    } else {
        json!(x)
    }
}
pub(crate) fn parse_json(s: Option<&str>, def: Value) -> Value {
    match s {
        Some(s) if !s.is_empty() => serde_json::from_str(s).unwrap_or(def),
        _ => def,
    }
}
fn obj_of(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

// ── tham số SQL động ──────────────────────────────────────────────────────────────────────────
#[derive(Clone, Debug)]
pub(crate) enum P {
    I(i64),
    R(f64),
    S(String),
    N,
}
pub(crate) fn pi(v: Option<i64>) -> P {
    v.map_or(P::N, P::I)
}
pub(crate) fn ps_(v: Option<&str>) -> P {
    v.map_or(P::N, |x| P::S(x.to_string()))
}
fn bind_all<'q>(mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>, ps: &[P]) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::R(r) => q.bind(*r),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<i64>::None),
        };
    }
    q
}
pub(crate) async fn all(db: &SqlitePool, sql: &str, ps: &[P]) -> Vec<Value> {
    match bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).fetch_all(db).await {
        Ok(rs) => rs.iter().map(row_json).collect(),
        Err(e) => {
            tracing::error!("tables: lỗi CSDL: {e} — {sql}");
            vec![]
        }
    }
}
pub(crate) async fn one(db: &SqlitePool, sql: &str, ps: &[P]) -> Option<Value> {
    all(db, sql, ps).await.into_iter().next()
}
pub(crate) async fn run(db: &SqlitePool, sql: &str, ps: &[P]) -> R<u64> {
    bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(db).await.map(|r| r.rows_affected()).map_err(de)
}
pub(crate) async fn insert_id(db: &SqlitePool, sql: &str, ps: &[P]) -> R<i64> {
    let row = bind_all(sqlx::query(sqlx::AssertSqlSafe(format!("{sql} RETURNING id"))), ps).fetch_one(db).await.map_err(de)?;
    Ok(row.try_get::<i64, _>(0).unwrap_or(0))
}
pub(crate) async fn count(db: &SqlitePool, sql: &str, ps: &[P]) -> i64 {
    match bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).fetch_optional(db).await {
        Ok(Some(r)) => r.try_get::<i64, _>(0).unwrap_or(0),
        _ => 0,
    }
}
pub(crate) fn placeholders(n: usize) -> String {
    vec!["?"; n].join(",")
}
pub(crate) fn ids_p(v: &[i64]) -> Vec<P> {
    v.iter().map(|x| P::I(*x)).collect()
}
pub(crate) fn vs(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
pub(crate) fn vi(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
}

// ── bảng, cột ─────────────────────────────────────────────────────────────────────────────────
#[derive(Clone, Debug)]
pub(crate) struct Col {
    pub id: i64,
    pub name: String,
    pub ty: String,
    pub required: bool,
    pub is_primary: bool,
    pub hidden: bool,
    pub description: Option<String>,
    pub width: Option<i64>,
    pub options: Map<String, Value>,
    /// Chỉ cho cột Tra cứu/Tổng hợp, gắn bởi `tables_calc::resolve` theo người đọc.
    pub calc: Option<Box<C::Calc>>,
}
impl Col {
    fn from_json(v: &Value) -> Col {
        Col {
            id: vi(v, "id"),
            name: vs(v, "name"),
            ty: vs(v, "type"),
            required: vi(v, "required") != 0,
            is_primary: vi(v, "is_primary") != 0,
            hidden: vi(v, "hidden") != 0,
            description: v.get("description").and_then(|x| x.as_str()).map(String::from),
            width: v.get("width").and_then(|x| x.as_i64()),
            options: obj_of(parse_json(v.get("options").and_then(|x| x.as_str()), json!({}))),
            calc: None,
        }
    }
    pub fn opt_i(&self, k: &str) -> Option<i64> {
        self.options.get(k).and_then(|x| x.as_i64())
    }
    pub fn opt_b(&self, k: &str) -> bool {
        self.options.get(k).map_or(false, |x| x.as_bool().unwrap_or(false) || x.as_i64() == Some(1))
    }
    pub fn choices(&self) -> Vec<(String, String)> {
        self.options
            .get("choices")
            .and_then(|c| c.as_array())
            .map(|a| a.iter().map(|c| (vs(c, "label"), vs(c, "color"))).collect())
            .unwrap_or_default()
    }
    pub fn refs(&self) -> Vec<i64> {
        self.options.get("refs").and_then(|r| r.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default()
    }
}
pub(crate) async fn get_table(db: &SqlitePool, id: i64) -> Option<Value> {
    if id <= 0 {
        return None;
    }
    one(db, "SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
pub(crate) async fn columns_of(db: &SqlitePool, tid: i64) -> Vec<Col> {
    all(db, "SELECT * FROM tbl_columns WHERE table_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(tid)]).await.iter().map(Col::from_json).collect()
}
/// Mọi cột kể cả đã xóa — lịch sử bản ghi còn giữ giá trị của chúng nên phải xét quyền cả chúng.
pub(crate) async fn all_columns_of(db: &SqlitePool, tid: i64) -> Vec<Col> {
    all(db, "SELECT * FROM tbl_columns WHERE table_id = ? ORDER BY sort_order, id", &[P::I(tid)]).await.iter().map(Col::from_json).collect()
}
/// (tải được, sửa/xóa được) một tệp của bản ghi theo quyền cột đang chứa nó. Tệp không nằm ở cột nào: theo quyền bản ghi.
pub(crate) async fn file_access(db: &SqlitePool, u: &platform_core::User, rid: i64, fid: i64) -> (bool, bool) {
    let Some(rec) = one(db, "SELECT table_id, data FROM tbl_records WHERE id = ?", &[P::I(rid)]).await else { return (false, false) };
    let Some(t) = get_table(db, vi(&rec, "table_id")).await else { return (false, false) };
    let Some(role) = role_of(db, u, &t).await else { return (false, false) };
    let cols = columns_of(db, vi(&t, "id")).await;
    let (hidden, readonly) = C::restricted(&cols, role);
    let data = data_of(&rec);
    match cols.iter().find(|c| c.ty == "file" && data.get(&key(c.id)).is_some_and(|v| id_list(v).contains(&fid))) {
        Some(c) => (!hidden.contains(&c.id), !hidden.contains(&c.id) && !readonly.contains(&c.id)),
        None => (true, true),
    }
}
pub(crate) fn primary_col(cols: &[Col]) -> Option<&Col> {
    cols.iter().find(|c| c.is_primary).or_else(|| cols.first())
}
pub(crate) async fn record_count(db: &SqlitePool, tid: i64) -> i64 {
    count(db, "SELECT COUNT(*) FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL", &[P::I(tid)]).await
}
pub(crate) async fn user_name(db: &SqlitePool, id: Option<i64>) -> String {
    match id {
        Some(id) if id != 0 => one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|u| vs(&u, "full_name")).unwrap_or_else(|| format!("#{id}")),
        _ => String::new(),
    }
}

// ── quyền ─────────────────────────────────────────────────────────────────────────────────────
pub(crate) fn has_manage_all(u: &platform_core::User) -> bool {
    u.perms.iter().any(|p| p == PERM_MANAGE_ALL)
}
pub(crate) async fn dept_chain(db: &SqlitePool, u: &platform_core::User) -> Vec<i64> {
    let Some(mut d) = u.department_id else { return vec![] };
    let rows = all(db, "SELECT id, parent_id FROM departments WHERE deleted_at IS NULL", &[]).await;
    let parent: HashMap<i64, Option<i64>> = rows.iter().map(|r| (vi(r, "id"), r.get("parent_id").and_then(|x| x.as_i64()))).collect();
    let mut out = vec![];
    let mut guard = 0;
    while parent.contains_key(&d) && guard < 50 {
        out.push(d);
        guard += 1;
        match parent[&d] {
            Some(p) => d = p,
            None => break,
        }
    }
    out
}
fn rank(r: &str) -> i32 {
    match r {
        "viewer" => 1,
        "editor" => 2,
        "manager" => 3,
        _ => 0,
    }
}
pub(crate) async fn role_of(db: &SqlitePool, u: &platform_core::User, t: &Value) -> Option<&'static str> {
    if has_manage_all(u) || t.get("owner_id").and_then(|x| x.as_i64()) == Some(u.id) {
        return Some("manager");
    }
    let depts = dept_chain(db, u).await;
    let mut sql = "SELECT role FROM tbl_members WHERE table_id = ? AND ((kind = 'user' AND ref_id = ?)".to_string();
    let mut ps = vec![P::I(vi(t, "id")), P::I(u.id)];
    if !depts.is_empty() {
        sql.push_str(&format!(" OR (kind = 'dept' AND ref_id IN ({}))", placeholders(depts.len())));
        ps.extend(ids_p(&depts));
    }
    sql.push(')');
    let mut best: Option<&'static str> = None;
    for r in all(db, &sql, &ps).await {
        let role = match vs(&r, "role").as_str() {
            "manager" => "manager",
            "editor" => "editor",
            "viewer" => "viewer",
            _ => continue,
        };
        if best.map_or(true, |b| rank(role) > rank(b)) {
            best = Some(role);
        }
    }
    best
}
pub(crate) async fn visible_where(db: &SqlitePool, u: &platform_core::User, alias: &str) -> (String, Vec<P>) {
    if has_manage_all(u) {
        return ("1=1".into(), vec![]);
    }
    let depts = dept_chain(db, u).await;
    let dsql = if depts.is_empty() { String::new() } else { format!("OR (m.kind = 'dept' AND m.ref_id IN ({}))", placeholders(depts.len())) };
    let mut ps = vec![P::I(u.id), P::I(u.id)];
    ps.extend(ids_p(&depts));
    (
        format!("({alias}.owner_id = ? OR EXISTS (SELECT 1 FROM tbl_members m WHERE m.table_id = {alias}.id AND ((m.kind = 'user' AND m.ref_id = ?) {dsql})))"),
        ps,
    )
}

// ── tùy chọn cột ──────────────────────────────────────────────────────────────────────────────
fn dec_of(o: &Value, def: i64) -> i64 {
    match o.get("decimals").and_then(|x| x.as_f64()) {
        Some(n) if n.fract() == 0.0 && (0.0..=6.0).contains(&n) => n as i64,
        _ => def,
    }
}
fn norm_choices(list: &Value) -> R<Value> {
    let mut out: Vec<Value> = vec![];
    let mut seen = HashSet::new();
    let items = list.as_array().cloned().unwrap_or_default();
    for c in items.iter().take(MAX_CHOICES) {
        let raw = match c {
            Value::Object(_) => c.get("label").map(js_str).unwrap_or_default(),
            o => js_str(o),
        };
        let label: String = strip_ctl(&raw, false).trim().chars().take(120).collect();
        if label.is_empty() {
            continue;
        }
        let k = unaccent(&label);
        if !seen.insert(k) {
            return bd(format!("Lựa chọn \"{label}\" bị trùng"));
        }
        let color = c.get("color").and_then(|x| x.as_str()).filter(|x| CHOICE_COLORS.contains(x)).map(String::from).unwrap_or_else(|| CHOICE_COLORS[out.len() % CHOICE_COLORS.len()].to_string());
        out.push(json!({ "label": label, "color": color }));
    }
    Ok(Value::Array(out))
}
fn assert_no_cycle(cols: &[Col], col_id: i64, refs: &[i64]) -> R<()> {
    let mut graph: HashMap<i64, Vec<i64>> = HashMap::new();
    for c in cols {
        if c.ty == "formula" && c.id != col_id {
            graph.insert(c.id, c.refs());
        }
    }
    graph.insert(col_id, refs.to_vec());
    fn visit(id: i64, g: &HashMap<i64, Vec<i64>>, seen: &mut HashSet<i64>, stack: &mut HashSet<i64>) -> bool {
        if stack.contains(&id) {
            return false;
        }
        if seen.contains(&id) || !g.contains_key(&id) {
            return true;
        }
        stack.insert(id);
        for r in &g[&id] {
            if !visit(*r, g, seen, stack) {
                return false;
            }
        }
        stack.remove(&id);
        seen.insert(id);
        true
    }
    if !visit(col_id, &graph, &mut HashSet::new(), &mut HashSet::new()) {
        return bd("Công thức tham chiếu vòng (cột tự tham chiếu lại chính nó qua cột khác)");
    }
    Ok(())
}
pub(crate) fn compile_user_formula(cols: &[Col], src: &str, col_id: Option<i64>) -> R<(String, Vec<i64>)> {
    let text = src.trim();
    if text.is_empty() {
        return bd("Cần nhập công thức");
    }
    let by_name: HashMap<String, &Col> = cols.iter().filter(|c| Some(c.id) != col_id).map(|c| (unaccent(&c.name).trim().to_string(), c)).collect();
    let resolve = |name: &str| -> Result<i64, String> {
        let Some(c) = by_name.get(unaccent(name).trim()) else { return Err(format!("Không có cột \"{name}\"")) };
        if !["number", "currency", "formula", "checkbox", "date"].contains(&c.ty.as_str()) {
            return Err(format!("Cột \"{}\" ({}) không dùng được trong công thức; chỉ dùng cột Số, Tiền, Ngày, Ô đánh dấu, Công thức", c.name, type_label(&c.ty)));
        }
        Ok(c.id)
    };
    match F::to_internal(text, &resolve) {
        Ok((expr, refs)) => {
            if let Some(cid) = col_id {
                assert_no_cycle(cols, cid, &refs)?;
            }
            Ok((expr, refs))
        }
        Err(m) => bd(format!("Công thức sai: {m}")),
    }
}
/// `current` = cột hiện có khi sửa (kiểm bảng liên kết không đổi).
pub(crate) async fn norm_options(db: &SqlitePool, u: &platform_core::User, cols: &[Col], ty: &str, raw: &Value, col_id: Option<i64>, current: Option<&Col>) -> R<Value> {
    let o = if raw.is_object() { raw.clone() } else { json!({}) };
    Ok(match ty {
        "number" => json!({ "decimals": dec_of(&o, 2) }),
        "currency" => json!({ "decimals": dec_of(&o, 0), "unit": o.get("unit").map(js_str).filter(|s| !s.is_empty()).unwrap_or_else(|| "đồng".into()).chars().take(20).collect::<String>() }),
        "date" => json!({ "with_time": o.get("with_time").map_or(false, |x| x.as_bool() == Some(true) || x.as_i64().map_or(false, |n| n != 0)) }),
        "select" | "multiselect" => json!({ "choices": norm_choices(o.get("choices").unwrap_or(&Value::Null))? }),
        "user" => json!({ "multi": o.get("multi").map_or(false, |x| x.as_bool() == Some(true) || x.as_i64().map_or(false, |n| n != 0)) }),
        "file" => {
            let n = o.get("max_files").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let n = if n == 0.0 || n.is_nan() { 5.0 } else { n };
            json!({ "max_files": n.max(1.0).min(MAX_FILES as f64) as i64 })
        }
        "formula" => {
            let src = o.get("formula").or_else(|| o.get("expr_display")).map(js_str).unwrap_or_default();
            let (expr, refs) = compile_user_formula(cols, &src, col_id)?;
            json!({ "expr": expr, "refs": refs, "decimals": dec_of(&o, 2) })
        }
        "link" => {
            let tid = o.get("table_id").and_then(|x| x.as_i64()).or_else(|| current.and_then(|c| c.opt_i("table_id"))).unwrap_or(0);
            let Some(lt) = get_table(db, tid).await else { return bd("Cần chọn bảng liên kết") };
            if let Some(c) = current {
                if let Some(old) = c.opt_i("table_id") {
                    if old != tid {
                        return bd("Không đổi được bảng liên kết của cột đã tạo; hãy tạo cột mới");
                    }
                }
            }
            if role_of(db, u, &lt).await.is_none() {
                return fb("Bạn không có quyền xem bảng được liên kết");
            }
            let lcols = columns_of(db, tid).await;
            let mut lookups: Vec<i64> = vec![];
            for x in o.get("lookup_cols").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
                if let Some(id) = x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())) {
                    if !lookups.contains(&id) && lcols.iter().any(|c| c.id == id && !c.is_primary && c.ty != "link" && c.ty != "file") {
                        lookups.push(id);
                    }
                }
            }
            lookups.truncate(5);
            let multi = match o.get("multi") {
                None | Some(Value::Null) => true,
                Some(x) => x.as_bool() == Some(true) || x.as_i64().map_or(false, |n| n != 0),
            };
            json!({ "table_id": tid, "multi": multi, "lookup_cols": lookups })
        }
        "lookup" | "rollup" => {
            let link = o.get("link_col").and_then(|x| x.as_i64()).unwrap_or(0);
            let Some(lc) = cols.iter().find(|c| c.id == link && c.ty == "link") else { return bd("Cần chọn cột Liên kết của bảng này") };
            let tid = lc.opt_i("table_id").unwrap_or(0);
            let Some(lt) = get_table(db, tid).await else { return bd("Bảng được liên kết không còn") };
            let Some(role) = role_of(db, u, &lt).await else { return fb("Bạn không có quyền xem bảng được liên kết") };
            let lcols = columns_of(db, tid).await;
            let (hidden, _) = C::restricted(&lcols, role);
            let want = o.get("target_col").and_then(|x| x.as_i64()).unwrap_or(0);
            let target = lcols.iter().find(|c| c.id == want && C::can_be_target(&c.ty) && !hidden.contains(&c.id));
            if ty == "lookup" {
                let Some(t) = target else { return bd("Cần chọn cột của bảng được liên kết để tra cứu") };
                return Ok(json!({ "link_col": link, "target_col": t.id }));
            }
            let agg = o.get("agg").and_then(|x| x.as_str()).filter(|a| C::AGGS.contains(a)).unwrap_or("count");
            if agg == "count" {
                return Ok(json!({ "link_col": link, "agg": agg, "decimals": 0 }));
            }
            let Some(t) = target else { return bd("Cần chọn cột của bảng được liên kết để tổng hợp") };
            let numeric = matches!(t.ty.as_str(), "number" | "currency" | "formula");
            if !numeric && !(t.ty == "date" && matches!(agg, "min" | "max")) {
                return bd(format!("Không tính được trên cột \"{}\" ({}); chỉ dùng cột Số, Tiền, Công thức (Ngày chỉ lấy nhỏ nhất, lớn nhất)", t.name, type_label(&t.ty)));
            }
            json!({ "link_col": link, "target_col": t.id, "agg": agg, "decimals": dec_of(&o, t.opt_i("decimals").unwrap_or(2)) })
        }
        _ => json!({}),
    })
}

// ── chuẩn hóa số, ngày ────────────────────────────────────────────────────────────────────────
fn all_digits(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_digit())
}
/// `^-?\d{1,3}(sep\d{3}){min,}$`
fn grouped(s: &str, sep: char, min: usize) -> bool {
    let s = s.strip_prefix('-').unwrap_or(s);
    let parts: Vec<&str> = s.split(sep).collect();
    if parts.len() < min + 1 {
        return false;
    }
    let f = parts[0];
    all_digits(f) && f.len() <= 3 && parts[1..].iter().all(|p| p.len() == 3 && all_digits(p))
}
/// `^-?[1-9]\d{0,2}sep\d{3}$`
fn one_group(s: &str, sep: char) -> bool {
    let s = s.strip_prefix('-').unwrap_or(s);
    let parts: Vec<&str> = s.split(sep).collect();
    parts.len() == 2 && all_digits(parts[0]) && parts[0].len() <= 3 && !parts[0].starts_with('0') && parts[1].len() == 3 && all_digits(parts[1])
}
fn plain_number(s: &str) -> bool {
    // ^-?\d+(\.\d+)?(e[+-]?\d+)?$ (không phân biệt hoa thường)
    let s = s.strip_prefix('-').unwrap_or(s);
    let (mant, exp) = match s.find(['e', 'E']) {
        Some(i) => (&s[..i], Some(&s[i + 1..])),
        None => (s, None),
    };
    let mant_ok = match mant.split_once('.') {
        Some((a, b)) => all_digits(a) && all_digits(b),
        None => all_digits(mant),
    };
    let exp_ok = match exp {
        None => true,
        Some(e) => all_digits(e.strip_prefix(['+', '-']).unwrap_or(e)),
    };
    mant_ok && exp_ok
}
/// Đọc số kiểu Việt Nam/Excel; `None` = NaN.
pub(crate) fn parse_number(v: &Value, int_hint: bool) -> Option<f64> {
    match v {
        Value::Number(n) => return n.as_f64().filter(|x| x.is_finite()),
        Value::Bool(b) => return Some(*b as i64 as f64),
        _ => {}
    }
    let mut s: String = js_str(v).chars().filter(|c| !c.is_whitespace()).collect();
    let low = s.to_lowercase();
    for suf in ["vnđ", "vnd", "đồng", "đ", "₫"] {
        if low.ends_with(suf) {
            let n = low.chars().count() - suf.chars().count();
            s = s.chars().take(n).collect();
            break;
        }
    }
    if s.is_empty() {
        return None;
    }
    let neg = s.starts_with('(') && s.ends_with(')') && s.len() >= 2;
    if neg {
        s = s[1..s.len() - 1].to_string();
    }
    let last_dot = s.rfind('.');
    let last_comma = s.rfind(',');
    match (last_dot, last_comma) {
        (Some(d), Some(c)) => {
            s = if c > d { s.replace('.', "").replacen(',', ".", 1) } else { s.replace(',', "") };
        }
        (None, Some(_)) => {
            s = if grouped(&s, ',', 2) || (int_hint && one_group(&s, ',')) { s.replace(',', "") } else { s.replacen(',', ".", 1) };
        }
        (Some(_), None) => {
            if grouped(&s, '.', 2) || (int_hint && one_group(&s, '.')) {
                s = s.replace('.', "");
            }
        }
        _ => {}
    }
    if !plain_number(&s) {
        return None;
    }
    let n: f64 = s.parse().ok()?;
    Some(if neg { -n } else { n })
}

struct Cur {
    c: Vec<char>,
    i: usize,
}
impl Cur {
    fn digits(&mut self, min: usize, max: usize) -> Option<i64> {
        let st = self.i;
        while self.i < self.c.len() && self.i - st < max && self.c[self.i].is_ascii_digit() {
            self.i += 1;
        }
        if self.i - st < min {
            self.i = st;
            return None;
        }
        self.c[st..self.i].iter().collect::<String>().parse().ok()
    }
    fn eat(&mut self, ch: char) -> bool {
        if self.i < self.c.len() && self.c[self.i] == ch {
            self.i += 1;
            true
        } else {
            false
        }
    }
    fn eof(&self) -> bool {
        self.i >= self.c.len()
    }
}
fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}
pub(crate) fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
fn p1(s: &str) -> Option<(i64, i64, i64, i64, i64)> {
    let mut c = Cur { c: s.chars().collect(), i: 0 };
    let y = c.digits(4, 4)?;
    if !c.eat('-') {
        return None;
    }
    let m = c.digits(1, 2)?;
    if !c.eat('-') {
        return None;
    }
    let d = c.digits(1, 2)?;
    let (mut hh, mut mi) = (0, 0);
    if !c.eof() {
        if !(c.eat(' ') || c.eat('T')) {
            return None;
        }
        hh = c.digits(1, 2)?;
        if !c.eat(':') {
            return None;
        }
        mi = c.digits(2, 2)?;
        if c.eat(':') {
            c.digits(2, 2)?;
            if c.eat('.') {
                c.digits(1, 30)?;
            }
        }
        if !c.eat('Z') && (c.eat('+') || c.eat('-')) {
            c.digits(2, 2)?;
            c.eat(':');
            c.digits(2, 2)?;
        }
        if !c.eof() {
            return None;
        }
    }
    Some((y, m, d, hh, mi))
}
fn p2(s: &str) -> Option<(i64, i64, i64, i64, i64)> {
    let mut c = Cur { c: s.chars().collect(), i: 0 };
    let d = c.digits(1, 2)?;
    if !(c.eat('/') || c.eat('.') || c.eat('-')) {
        return None;
    }
    let m = c.digits(1, 2)?;
    if !(c.eat('/') || c.eat('.') || c.eat('-')) {
        return None;
    }
    let y = c.digits(4, 4)?;
    let (mut hh, mut mi) = (0, 0);
    if !c.eof() {
        if !c.c[c.i].is_whitespace() {
            return None;
        }
        while !c.eof() && c.c[c.i].is_whitespace() {
            c.i += 1;
        }
        hh = c.digits(1, 2)?;
        if !c.eat(':') {
            return None;
        }
        mi = c.digits(2, 2)?;
        if c.eat(':') {
            c.digits(2, 2)?;
        }
        if !c.eof() {
            return None;
        }
    }
    Some((y, m, d, hh, mi))
}
/// `None` = không hợp lệ.
pub(crate) fn parse_date(v: &Value, with_time: bool, lenient: bool) -> Option<String> {
    let s = js_str(v);
    let s = s.trim();
    let numeric_str = lenient && {
        let (a, b) = match s.split_once('.') {
            Some((a, b)) => (a, Some(b)),
            None => (s, None),
        };
        (4..=5).contains(&a.len()) && all_digits(a) && b.map_or(true, all_digits)
    };
    let (y, m, d, hh, mi);
    if v.is_number() || numeric_str {
        let n: f64 = if let Some(x) = v.as_f64() { x } else { s.parse().ok()? };
        if !lenient || !(1.0..=2958465.0).contains(&n) {
            return None;
        }
        let ms = js_round((n - 25569.0) * 86400000.0);
        let days = (ms / 86400000.0).floor();
        let rem = ms - days * 86400000.0;
        let (yy, mm, dd) = civil_from_days(days as i64);
        y = yy;
        m = mm;
        d = dd;
        hh = (rem / 3600000.0).floor() as i64;
        mi = ((rem % 3600000.0) / 60000.0).floor() as i64;
    } else {
        let t = p1(s).or_else(|| p2(s))?;
        y = t.0;
        m = t.1;
        d = t.2;
        hh = t.3;
        mi = t.4;
    }
    if !(1900..=2200).contains(&y) || m < 1 || m > 12 || d < 1 || d > days_in_month(y, m) || hh > 23 || mi > 59 {
        return None;
    }
    let ymd = format!("{y:04}-{m:02}-{d:02}");
    Some(if with_time { format!("{ymd} {hh:02}:{mi:02}") } else { ymd })
}
pub(crate) fn day_number(s: &str) -> Option<f64> {
    let b: Vec<char> = s.chars().collect();
    if b.len() < 10 || b[4] != '-' || b[7] != '-' {
        return None;
    }
    let y: i64 = b[0..4].iter().collect::<String>().parse().ok()?;
    let m: i64 = b[5..7].iter().collect::<String>().parse().ok()?;
    let d: i64 = b[8..10].iter().collect::<String>().parse().ok()?;
    Some(days_from_civil(y, m, d) as f64)
}
fn true_word(s: &str) -> bool {
    ["1", "true", "x", "có", "co", "yes", "đúng", "dung", "v", "✓", "checked", "on"].contains(&s.trim().to_lowercase().as_str())
}
/// Tách danh sách: mảng, hoặc chuỗi theo `[;\n]|,(?!\d)`.
pub(crate) fn split_list(v: &Value) -> Vec<Value> {
    let items: Vec<Value> = match v {
        Value::Array(a) => a.clone(),
        o => {
            let s = js_str(o);
            let c: Vec<char> = s.chars().collect();
            let mut parts = vec![];
            let mut cur = String::new();
            for (i, ch) in c.iter().enumerate() {
                let cut = *ch == ';' || *ch == '\n' || (*ch == ',' && !c.get(i + 1).map_or(false, |n| n.is_ascii_digit()));
                if cut {
                    parts.push(Value::String(std::mem::take(&mut cur)));
                } else {
                    cur.push(*ch);
                }
            }
            parts.push(Value::String(cur));
            parts
        }
    };
    items
        .into_iter()
        .map(|x| if let Value::String(s) = &x { Value::String(s.trim().to_string()) } else { x })
        .filter(|x| !x.is_null() && x.as_str() != Some(""))
        .collect()
}

// ── giá trị ô ─────────────────────────────────────────────────────────────────────────────────
#[derive(Default)]
pub(crate) struct UserIdx {
    by_user: HashMap<String, i64>,
    by_name: HashMap<String, i64>,
}
pub(crate) async fn load_user_idx(db: &SqlitePool) -> UserIdx {
    let mut ix = UserIdx::default();
    for u in all(db, "SELECT id, username, full_name FROM users WHERE deleted_at IS NULL", &[]).await {
        ix.by_user.insert(vs(&u, "username").to_lowercase(), vi(&u, "id"));
        let k = unaccent(&vs(&u, "full_name")).split_whitespace().collect::<Vec<_>>().join(" ");
        let id = vi(&u, "id");
        ix.by_name.entry(k).and_modify(|e| *e = -1).or_insert(id);
    }
    ix
}
pub(crate) struct Opts<'a> {
    pub lenient: bool,
    pub add_choice: Option<&'a mut HashMap<i64, Vec<String>>>,
    pub users: Option<&'a UserIdx>,
    /// Ô Liên kết: phạm vi dòng của bảng nguồn (bí danh `r`) và các id đã có sẵn trong ô.
    pub link_scope: Option<String>,
    pub keep: HashSet<i64>,
}
impl Opts<'_> {
    pub fn plain() -> Opts<'static> {
        Opts { lenient: false, add_choice: None, users: None, link_scope: None, keep: HashSet::new() }
    }
}
async fn active_user(db: &SqlitePool, id: i64) -> bool {
    count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0
}
fn as_id(x: &Value) -> Option<i64> {
    match x {
        Value::Number(n) => n.as_i64(),
        o => {
            let s = js_str(o);
            let s = s.trim();
            if all_digits(s) {
                s.parse().ok()
            } else {
                None
            }
        }
    }
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// `Ok(None)` = ô trống (null); `Err` = sai. Cột công thức không gọi hàm này.
pub(crate) async fn clean_value(db: &SqlitePool, col: &Col, v: &Value, opts: &mut Opts<'_>) -> R<Option<Value>> {
    let label = format!("\"{}\"", col.name);
    if col.ty == "formula" {
        return Ok(None);
    }
    if v.is_null() || v.as_str() == Some("") || v.as_array().map_or(false, |a| a.is_empty()) {
        return Ok(if col.ty == "checkbox" { Some(json!(0)) } else { None });
    }
    match col.ty.as_str() {
        "text" => {
            let s = strip_ctl(&js_str(v), false).trim().to_string();
            if s.chars().count() > MAX_TEXT {
                return bd(format!("{label} tối đa {MAX_TEXT} ký tự"));
            }
            Ok(if s.is_empty() { None } else { Some(json!(s)) })
        }
        "longtext" => {
            let s = strip_ctl(&js_str(v), true).replace("\r\n", "\n").replace('\r', "\n").trim().to_string();
            if s.chars().count() > MAX_LONGTEXT {
                return bd(format!("{label} tối đa {MAX_LONGTEXT} ký tự"));
            }
            Ok(if s.is_empty() { None } else { Some(json!(s)) })
        }
        "number" | "currency" => {
            let d = col.opt_i("decimals").unwrap_or(if col.ty == "currency" { 0 } else { 2 });
            let Some(n) = parse_number(v, d == 0) else { return bd(format!("{label} phải là số")) };
            if n.abs() > 1e15 {
                return bd(format!("{label} vượt quá giới hạn"));
            }
            let f = 10f64.powi(d as i32);
            Ok(Some(numv(js_round(n * f) / f)))
        }
        "date" => match parse_date(v, col.opt_b("with_time"), opts.lenient) {
            Some(d) => Ok(Some(json!(d))),
            None => bd(format!("{label} không phải ngày hợp lệ (dạng ngày/tháng/năm)")),
        },
        "checkbox" => Ok(Some(json!(if v.as_bool() == Some(true) || v.as_i64() == Some(1) || true_word(&js_str(v)) { 1 } else { 0 }))),
        "select" | "multiselect" => {
            let choices = col.choices();
            let mut found = |x: &Value, add: &mut Option<&mut HashMap<i64, Vec<String>>>| -> R<Option<String>> {
                let s = strip_ctl(&js_str(x), false).trim().to_string();
                if s.is_empty() {
                    return Ok(None);
                }
                if let Some((l, _)) = choices.iter().find(|(l, _)| unaccent(l) == unaccent(&s)) {
                    return Ok(Some(l.clone()));
                }
                if let Some(map) = add.as_deref_mut() {
                    let s = cut(&s, 120);
                    let list = map.entry(col.id).or_default();
                    if let Some(ex) = list.iter().find(|x| unaccent(x) == unaccent(&s)) {
                        return Ok(Some(ex.clone()));
                    }
                    if choices.len() + list.len() >= MAX_CHOICES {
                        return bd(format!("\"{}\": vượt quá {MAX_CHOICES} lựa chọn", col.name));
                    }
                    list.push(s.clone());
                    return Ok(Some(s));
                }
                bd(format!("{label}: \"{}\" không có trong danh sách lựa chọn", cut(&s, 60)))
            };
            if col.ty == "select" {
                let one = match v {
                    Value::Array(a) => a[0].clone(),
                    o => o.clone(),
                };
                return Ok(found(&one, &mut opts.add_choice)?.map(Value::String));
            }
            let mut out: Vec<String> = vec![];
            for x in split_list(v) {
                if let Some(l) = found(&x, &mut opts.add_choice)? {
                    if !out.contains(&l) {
                        out.push(l);
                    }
                }
            }
            Ok(if out.is_empty() { None } else { Some(json!(out)) })
        }
        "user" => {
            let multi = col.opt_b("multi");
            let list: Vec<Value> = if multi { split_list(v) } else { vec![match v { Value::Array(a) => a[0].clone(), o => o.clone() }] };
            let mut out: Vec<i64> = vec![];
            for x in list {
                let mut id = as_id(&x);
                if id.is_none() && opts.lenient {
                    let t = js_str(&x);
                    let t = t.trim();
                    let loaded;
                    let ix = match opts.users {
                        Some(i) => i,
                        None => {
                            loaded = load_user_idx(db).await;
                            &loaded
                        }
                    };
                    id = ix.by_user.get(&t.to_lowercase()).copied().or_else(|| ix.by_name.get(&unaccent(t).split_whitespace().collect::<Vec<_>>().join(" ")).copied().filter(|i| *i > 0));
                }
                match id {
                    Some(i) if i > 0 && active_user(db, i).await => {
                        if !out.contains(&i) {
                            out.push(i);
                        }
                    }
                    _ => return bd(format!("{label}: không tìm thấy người dùng \"{}\"", cut(&js_str(&x), 60))),
                }
            }
            if out.is_empty() {
                return Ok(None);
            }
            Ok(Some(if multi { json!(out.into_iter().take(50).collect::<Vec<_>>()) } else { json!(out[0]) }))
        }
        "link" => {
            let tid = col.opt_i("table_id").unwrap_or(0);
            let mut out: Vec<i64> = vec![];
            for x in split_list(v) {
                let mut id = match &x {
                    Value::Number(n) => n.as_i64(),
                    Value::String(s) if all_digits(s.trim()) => s.trim().parse().ok(),
                    _ => None,
                };
                if id.is_none() && opts.lenient {
                    let sql = format!("SELECT r.id FROM tbl_records r WHERE r.table_id = ? AND r.deleted_at IS NULL AND lower(r.label) = lower(?){} LIMIT 1", rows::and(&opts.link_scope));
                    id = one(db, &sql, &[P::I(tid), P::S(js_str(&x).trim().to_string())]).await.map(|r| vi(&r, "id"));
                } else if id.is_none() {
                    if let Value::Object(_) = &x {
                        id = x.get("id").and_then(as_id);
                    }
                }
                let shown = if x.is_object() { x.get("id").map(js_str).unwrap_or_default() } else { js_str(&x) };
                match id {
                    Some(i) if i > 0
                        && count(db, "SELECT COUNT(*) FROM tbl_records WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::I(i), P::I(tid)]).await > 0
                        && (opts.keep.contains(&i) || rows::record_in(db, i, &opts.link_scope).await) =>
                    {
                        if !out.contains(&i) {
                            out.push(i);
                        }
                    }
                    _ => return bd(format!("{label}: bản ghi liên kết \"{}\" không tồn tại", cut(&shown, 60))),
                }
            }
            if !col.opt_b("multi") && out.len() > 1 {
                return bd(format!("{label} chỉ liên kết một bản ghi"));
            }
            if out.len() > MAX_LINKS {
                return bd(format!("{label} tối đa {MAX_LINKS} bản ghi liên kết"));
            }
            Ok(if out.is_empty() { None } else { Some(json!(out)) })
        }
        "file" => {
            let items = match v {
                Value::Array(a) => a.clone(),
                o => vec![o.clone()],
            };
            let mut ids: Vec<i64> = vec![];
            for x in items {
                let n = x.as_f64().or_else(|| js_str(&x).trim().parse().ok());
                if let Some(n) = n.filter(|n| n.fract() == 0.0 && *n > 0.0) {
                    if !ids.contains(&(n as i64)) {
                        ids.push(n as i64);
                    }
                }
            }
            let max = col.opt_i("max_files").unwrap_or(MAX_FILES);
            if ids.len() as i64 > max {
                return bd(format!("{label} tối đa {max} tệp"));
            }
            Ok(if ids.is_empty() { None } else { Some(json!(ids)) })
        }
        _ => Ok(None),
    }
}

pub(crate) type Data = Map<String, Value>;

/// Tính lại các cột công thức (theo thứ tự phụ thuộc).
pub(crate) fn compute_formulas(cols: &[Col], data: &mut Data) {
    let formulas: Vec<&Col> = cols.iter().filter(|c| c.ty == "formula" && c.options.get("expr").and_then(|e| e.as_str()).map_or(false, |e| !e.is_empty())).collect();
    if formulas.is_empty() {
        return;
    }
    let asts: HashMap<i64, (F::Ast, Vec<i64>)> = formulas.iter().filter_map(|c| F::compile_internal(c.options["expr"].as_str().unwrap_or("")).ok().map(|a| (c.id, a))).collect();
    let mut order: Vec<i64> = vec![];
    let mut visiting = HashSet::new();
    fn dfs(id: i64, asts: &HashMap<i64, (F::Ast, Vec<i64>)>, order: &mut Vec<i64>, visiting: &mut HashSet<i64>) {
        if order.contains(&id) || visiting.contains(&id) || !asts.contains_key(&id) {
            return;
        }
        visiting.insert(id);
        for r in &asts[&id].1 {
            dfs(*r, asts, order, visiting);
        }
        visiting.remove(&id);
        order.push(id);
    }
    for c in &formulas {
        dfs(c.id, &asts, &mut order, &mut visiting);
    }
    // cột công thức không biên dịch được: xóa giá trị (giống Node: ast=null ⇒ v=null ⇒ delete)
    for c in &formulas {
        if !asts.contains_key(&c.id) {
            data.remove(&key(c.id));
        }
    }
    let by_id: HashMap<i64, &Col> = cols.iter().map(|c| (c.id, c)).collect();
    for id in order {
        let (ast, _) = &asts[&id];
        let c = by_id[&id];
        let v = {
            let get = |rid: i64| -> Option<f64> {
                let rc = by_id.get(&rid)?;
                let raw = data.get(&key(rid));
                match rc.ty.as_str() {
                    "checkbox" => Some(if raw.map_or(false, |x| x.as_f64().map_or(false, |n| n != 0.0) || x.as_bool() == Some(true)) { 1.0 } else { 0.0 }),
                    "date" => raw.and_then(|x| x.as_str()).and_then(day_number),
                    _ => raw.and_then(|x| x.as_f64()),
                }
            };
            F::evaluate(ast, &get)
        };
        match v {
            Some(x) => {
                let f = 10f64.powi(c.opt_i("decimals").unwrap_or(2) as i32);
                data.insert(key(id), numv(js_round(x * f) / f));
            }
            None => {
                data.remove(&key(id));
            }
        }
    }
}

// ── hiển thị dạng chữ ─────────────────────────────────────────────────────────────────────────
pub(crate) fn fmt_num(n: f64, d: Option<i64>) -> String {
    let d = d.unwrap_or(6).clamp(0, 20) as usize;
    let s = format!("{:.*}", d, n.abs());
    let (int, frac) = match s.split_once('.') {
        Some((a, b)) => (a.to_string(), b.trim_end_matches('0').to_string()),
        None => (s.clone(), String::new()),
    };
    let mut g = String::new();
    for (i, ch) in int.chars().enumerate() {
        if i > 0 && (int.len() - i) % 3 == 0 {
            g.push('.');
        }
        g.push(ch);
    }
    let neg = n < 0.0 && (g != "0" || !frac.is_empty());
    format!("{}{}{}", if neg { "-" } else { "" }, g, if frac.is_empty() { String::new() } else { format!(",{frac}") })
}
pub(crate) fn fmt_date(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    if c.len() < 10 {
        return String::new();
    }
    let mut o = format!("{}/{}/{}", c[8..10].iter().collect::<String>(), c[5..7].iter().collect::<String>(), c[0..4].iter().collect::<String>());
    if c.len() > 10 && c.len() >= 16 {
        o.push(' ');
        o.push_str(&c[11..16].iter().collect::<String>());
    }
    o
}
async fn link_labels(db: &SqlitePool, tid: i64, ids: &[i64]) -> HashMap<i64, String> {
    if ids.is_empty() {
        return HashMap::new();
    }
    let mut ps = vec![P::I(tid)];
    ps.extend(ids_p(ids));
    all(db, &format!("SELECT id, label, seq FROM tbl_records WHERE table_id = ? AND id IN ({})", placeholders(ids.len())), &ps)
        .await
        .iter()
        .map(|r| (vi(r, "id"), r.get("label").and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| format!("Bản ghi {}", vi(r, "seq")))))
        .collect()
}
fn id_list(v: &Value) -> Vec<i64> {
    match v {
        Value::Array(a) => a.iter().filter_map(|x| x.as_i64()).collect(),
        o => o.as_i64().into_iter().collect(),
    }
}
pub(crate) async fn text_of(db: &SqlitePool, col: &Col, v: Option<&Value>, for_search: bool) -> String {
    let Some(v) = v.filter(|v| !is_empty(Some(v))) else { return String::new() };
    match col.ty.as_str() {
        "number" | "currency" | "formula" => {
            if for_search {
                js_str(v)
            } else {
                v.as_f64().map(|n| fmt_num(n, col.opt_i("decimals"))).unwrap_or_default()
            }
        }
        "date" => {
            let s = js_str(v);
            if for_search { format!("{s} {}", fmt_date(&s)) } else { fmt_date(&s) }
        }
        "checkbox" => {
            if v.as_f64().map_or(true, |n| n != 0.0) { "Có".into() } else { String::new() }
        }
        "multiselect" => match v {
            Value::Array(a) => a.iter().map(js_str).collect::<Vec<_>>().join("; "),
            o => js_str(o),
        },
        "user" => {
            let mut names = vec![];
            for id in id_list(v) {
                names.push(user_name(db, Some(id)).await);
            }
            names.join("; ")
        }
        "link" => {
            let ids = id_list(v);
            let m = link_labels(db, col.opt_i("table_id").unwrap_or(0), &ids).await;
            ids.iter().map(|id| m.get(id).cloned().unwrap_or_else(|| format!("#{id}"))).collect::<Vec<_>>().join("; ")
        }
        "file" => {
            let ids = id_list(v);
            if ids.is_empty() {
                return String::new();
            }
            all(db, &format!("SELECT original_name FROM files WHERE id IN ({})", placeholders(ids.len())), &ids_p(&ids)).await.iter().map(|f| vs(f, "original_name")).collect::<Vec<_>>().join("; ")
        }
        _ => js_str(v),
    }
}
/// Chữ thay cho nhãn bản ghi liên kết khi người xem không có quyền xem bảng nguồn.
pub(crate) const NO_VIEW: &str = "(không có quyền xem)";
/// Cột liên kết mà người xem KHÔNG xem được bảng nguồn (cùng phép thử với `decorate`: bảng nguồn đã xóa cũng tính là ẩn).
/// Nhãn bản ghi nguồn của các cột này không được hiện ở ô, ở lịch sử và không được dùng để so khớp tìm kiếm.
/// `user = None` (dịch vụ nội bộ) → không ẩn theo quyền.
pub(crate) async fn hidden_link_ids(db: &SqlitePool, user: Option<&platform_core::User>, cols: &[Col]) -> HashSet<i64> {
    let mut out = HashSet::new();
    for c in cols.iter().filter(|c| c.ty == "link") {
        let ok = match (get_table(db, c.opt_i("table_id").unwrap_or(0)).await, user) {
            (Some(t), Some(u)) => match role_of(db, u, &t).await {
                Some(role) => rows::scope(db, u, vi(&t, "id"), role, "r").await.is_none(),
                None => false,
            },
            (Some(_), None) => true,
            _ => false,
        };
        if !ok {
            out.insert(c.id);
        }
    }
    out
}
/// Cột liên kết bị ẩn của bảng `tid` để che lịch sử — xét cả cột đã xóa (lịch sử cũ vẫn còn nhãn của chúng).
pub(crate) async fn hidden_history_links(db: &SqlitePool, user: Option<&platform_core::User>, tid: i64) -> HashSet<i64> {
    let cols: Vec<Col> = all(db, "SELECT * FROM tbl_columns WHERE table_id = ? AND type = 'link'", &[P::I(tid)]).await.iter().map(Col::from_json).collect();
    hidden_link_ids(db, user, &cols).await
}
/// Lịch sử bản ghi: thay nhãn bản ghi nguồn (`f`/`t`) của cột liên kết bị ẩn bằng chuỗi trung tính (giá trị rỗng giữ nguyên).
pub(crate) fn mask_history_changes(changes: &mut Value, hidden: &HashSet<i64>) {
    let Some(list) = changes.as_array_mut() else { return };
    for ch in list {
        if !ch.get("c").and_then(|c| c.as_i64()).is_some_and(|c| hidden.contains(&c)) {
            continue;
        }
        for k in ["f", "t"] {
            let shown = match ch.get(k) {
                None | Some(Value::Null) | Some(Value::Bool(false)) => false,
                Some(Value::String(s)) => !s.is_empty(),
                Some(Value::Number(n)) => n.as_f64() != Some(0.0),
                Some(_) => true,
            };
            if shown {
                ch[k] = json!(NO_VIEW);
            }
        }
    }
}
/// Điều kiện SQL so khớp MỘT từ khóa (mẫu LIKE) trên bản ghi `r`; trả (sql, số tham số — tất cả là cùng mẫu LIKE).
/// Không có cột liên kết bị ẩn → so trên `search_text` như thường. Có → từ khóa còn phải khớp ở ít nhất một cột được xem
/// (`search_text` chứa cả nhãn bản ghi nguồn nên không dùng một mình được). Khớp `searchWordSql` của Node.
pub(crate) fn search_word_sql(cols: &[Col], hidden: &HashSet<i64>) -> (String, usize) {
    const BASE: &str = "r.search_text LIKE ? ESCAPE '\\'";
    if hidden.is_empty() {
        return (BASE.into(), 1);
    }
    let mut ex = vec![];
    for c in cols.iter().filter(|c| !hidden.contains(&c.id)) {
        let d = col_expr(c, "data");
        match c.ty.as_str() {
            "text" | "longtext" | "select" | "multiselect" | "user" | "link" => ex.push(col_expr(c, "sdata")),
            "number" | "currency" | "formula" => ex.push(format!("CAST({d} AS TEXT)")),
            "date" => ex.push(format!("({d} || ' ' || substr({d}, 9, 2) || '/' || substr({d}, 6, 2) || '/' || substr({d}, 1, 4) || ' ' || substr({d}, 12, 5))")),
            _ => {}
        }
    }
    if ex.is_empty() {
        return ("0".into(), 0);
    }
    let any = ex.iter().map(|x| format!("{x} LIKE ? ESCAPE '\\'")).collect::<Vec<_>>().join(" OR ");
    (format!("({BASE} AND ({any}))"), 1 + ex.len())
}
/// (sdata, search_text, label)
pub(crate) async fn index_of(db: &SqlitePool, cols: &[Col], data: &Data) -> (Data, String, Option<String>) {
    let mut sdata = Map::new();
    let mut parts: Vec<String> = vec![];
    for c in cols {
        let v = data.get(&key(c.id));
        if is_empty(v) {
            continue;
        }
        if ["text", "longtext", "select", "multiselect", "user", "link"].contains(&c.ty.as_str()) {
            let t = text_of(db, c, v, false).await;
            sdata.insert(key(c.id), json!(cut(&unaccent(&t), 2000)));
            parts.push(cut(&t, 500));
        } else if ["number", "currency", "date", "formula"].contains(&c.ty.as_str()) {
            parts.push(text_of(db, c, v, true).await);
        }
    }
    let label = primary_col(cols).and_then(|p| data.get(&key(p.id)).filter(|v| !is_empty(Some(v))).map(|v| cut(&js_str(v), 500)));
    (sdata, cut(&unaccent(&parts.join(" ")), 6000), label)
}

// ── ghi bản ghi ───────────────────────────────────────────────────────────────────────────────
pub(crate) fn data_of(rec: &Value) -> Data {
    obj_of(parse_json(rec.get("data").and_then(|x| x.as_str()), json!({})))
}
pub(crate) struct PrepOpts<'a> {
    pub current: Option<&'a Value>,
    pub partial: bool,
    pub lenient: bool,
    pub skip_required: Option<&'a HashSet<i64>>,
}
pub(crate) async fn prepare(db: &SqlitePool, user: Option<&platform_core::User>, cols: &[Col], input: &Value, po: PrepOpts<'_>, add_choice: Option<&mut HashMap<i64, Vec<String>>>, users: Option<&UserIdx>) -> R<Data> {
    let Some(inp) = input.as_object() else { return bd("Dữ liệu bản ghi không hợp lệ") };
    let by_name: HashMap<String, &Col> = if po.lenient { cols.iter().map(|c| (unaccent(&c.name).trim().to_string(), c)).collect() } else { HashMap::new() };
    let mut data = po.current.map(data_of).unwrap_or_default();
    let before = po.current.map(data_of).unwrap_or_default();
    let mut touched: HashSet<i64> = HashSet::new();
    let mut opts = Opts { lenient: po.lenient, add_choice, users, link_scope: None, keep: HashSet::new() };
    for (k, raw) in inp {
        let id_ref = {
            let t = k.strip_prefix('c').unwrap_or(k);
            if all_digits(t) { t.parse::<i64>().ok() } else { None }
        };
        let col = match id_ref {
            Some(id) => cols.iter().find(|c| c.id == id),
            None if po.lenient => by_name.get(unaccent(k).trim()).copied(),
            None => None,
        };
        let Some(col) = col.filter(|c| !C::is_computed(&c.ty)) else { continue };
        if col.ty == "link" {
            opts.link_scope = match user {
                Some(u) => rows::scope_of_table(db, u, col.opt_i("table_id").unwrap_or(0), "r").await,
                None => None,
            };
            opts.keep = before.get(&key(col.id)).map(id_list).unwrap_or_default().into_iter().collect();
        }
        let v = clean_value(db, col, raw, &mut opts).await?;
        touched.insert(col.id);
        if col.ty == "file" {
            let had: HashSet<i64> = id_list(before.get(&key(col.id)).unwrap_or(&Value::Null)).into_iter().collect();
            for fid in v.as_ref().map(id_list).unwrap_or_default() {
                if had.contains(&fid) {
                    continue;
                }
                let f = one(db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)]).await;
                let ok = f.as_ref().map_or(false, |f| {
                    (f.get("entity").map_or(true, |e| e.is_null()) && user.map_or(false, |u| vi(f, "uploaded_by") == u.id))
                        || (po.current.map_or(false, |c| vs(f, "entity") == "tables_record" && vi(f, "entity_id") == vi(c, "id")))
                });
                if !ok {
                    return bd(format!("\"{}\": tệp #{fid} không hợp lệ (tệp phải do bạn vừa tải lên)", col.name));
                }
            }
        }
        match v {
            None => {
                data.remove(&key(col.id));
            }
            Some(x) if col.ty == "checkbox" && x.as_i64() == Some(0) => {
                data.remove(&key(col.id));
            }
            Some(x) => {
                data.insert(key(col.id), x);
            }
        }
    }
    for c in cols {
        if !c.required || C::is_computed(&c.ty) || c.ty == "checkbox" {
            continue;
        }
        if po.partial && !touched.contains(&c.id) {
            continue;
        }
        if po.skip_required.map_or(false, |s| s.contains(&c.id)) {
            continue;
        }
        if is_empty(data.get(&key(c.id))) {
            return bd(format!("\"{}\" là bắt buộc", c.name));
        }
    }
    compute_formulas(cols, &mut data);
    Ok(data)
}
pub(crate) async fn sync_files(db: &SqlitePool, user: Option<&platform_core::User>, cols: &[Col], rid: i64, before: &Data, after: &Data, ts: &str) {
    for c in cols.iter().filter(|c| c.ty == "file") {
        let a: HashSet<i64> = before.get(&key(c.id)).map(id_list).unwrap_or_default().into_iter().collect();
        let b: HashSet<i64> = after.get(&key(c.id)).map(id_list).unwrap_or_default().into_iter().collect();
        let added: Vec<i64> = b.difference(&a).copied().collect();
        let removed: Vec<i64> = a.difference(&b).copied().collect();
        if let (false, Some(u)) = (added.is_empty(), user) {
            let mut ps = vec![P::I(rid), P::I(u.id)];
            ps.extend(ids_p(&added));
            let _ = run(db, &format!("UPDATE files SET entity = 'tables_record', entity_id = ? WHERE entity IS NULL AND uploaded_by = ? AND deleted_at IS NULL AND id IN ({})", placeholders(added.len())), &ps).await;
        }
        if !removed.is_empty() {
            let mut p = vec![P::S(ts.to_string()), pi(user.map(|u| u.id)), P::I(rid)];
            p.extend(ids_p(&removed));
            let _ = run(db, &format!("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'tables_record' AND entity_id = ? AND id IN ({})", placeholders(removed.len())), &p).await;
        }
    }
}
pub(crate) async fn diff(db: &SqlitePool, cols: &[Col], before: &Data, after: &Data) -> Vec<Value> {
    let mut out = vec![];
    for c in cols {
        if C::is_computed(&c.ty) {
            continue;
        }
        let a = before.get(&key(c.id)).cloned().unwrap_or(Value::Null);
        let b = after.get(&key(c.id)).cloned().unwrap_or(Value::Null);
        if a == b {
            continue;
        }
        out.push(json!({ "c": c.id, "n": c.name, "f": cut(&text_of(db, c, Some(&a), false).await, 300), "t": cut(&text_of(db, c, Some(&b), false).await, 300) }));
    }
    out
}
pub(crate) async fn hist(db: &SqlitePool, rid: i64, tid: i64, uid: Option<i64>, action: &str, changes: Option<&Value>, note: Option<&str>, ts: &str) {
    let ch = changes.map(|c| cut(&c.to_string(), 60000));
    let _ = run(
        db,
        "INSERT INTO tbl_record_history (record_id, table_id, user_id, action, changes, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        &[P::I(rid), P::I(tid), pi(uid), P::S(action.into()), ps_(ch.as_deref()), ps_(note.map(|n| cut(n, 500)).as_deref()), P::S(ts.into())],
    )
    .await;
}
pub(crate) async fn assert_capacity(db: &SqlitePool, tid: i64, adding: i64) -> R<()> {
    let n = record_count(db, tid).await;
    if n + adding > MAX_RECORDS {
        let extra = if adding > 1 { format!(" (đang có {}, thêm {})", fmt_num(n as f64, Some(0)), fmt_num(adding as f64, Some(0))) } else { String::new() };
        return bd(format!("Bảng đã đạt giới hạn {} bản ghi{extra}", fmt_num(MAX_RECORDS as f64, Some(0))));
    }
    Ok(())
}
pub(crate) fn now_ts() -> String {
    crate::meetings::now_str()
}
pub(crate) async fn insert_record(db: &SqlitePool, user: Option<&platform_core::User>, tid: i64, cols: &[Col], data: &Data, source: &str, form_id: Option<i64>, note: Option<&str>) -> R<i64> {
    let ts = now_ts();
    let seq = count(db, "SELECT COALESCE(MAX(seq), 0) FROM tbl_records WHERE table_id = ?", &[P::I(tid)]).await + 1;
    let (sdata, search, label) = index_of(db, cols, data).await;
    let uid = user.map(|u| u.id);
    let id = insert_id(
        db,
        "INSERT INTO tbl_records (table_id, seq, data, sdata, search_text, label, source, form_id, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[
            P::I(tid),
            P::I(seq),
            P::S(Value::Object(data.clone()).to_string()),
            P::S(Value::Object(sdata).to_string()),
            P::S(search),
            ps_(label.as_deref()),
            P::S(source.into()),
            pi(form_id),
            pi(uid),
            pi(uid),
            P::S(ts.clone()),
            P::S(ts.clone()),
        ],
    )
    .await?;
    sync_files(db, user, cols, id, &Map::new(), data, &ts).await;
    hist(db, id, tid, uid, "create", None, note, &ts).await;
    let _ = run(db, "UPDATE tbl_tables SET updated_at = ? WHERE id = ?", &[P::S(ts), P::I(tid)]).await;
    Ok(id)
}
pub(crate) async fn update_record(db: &SqlitePool, user: Option<&platform_core::User>, tid: i64, cols: &[Col], rec: &Value, data: &Data) -> R<Vec<Value>> {
    let before = data_of(rec);
    let changes = diff(db, cols, &before, data).await;
    if changes.is_empty() {
        return Ok(changes);
    }
    let (sdata, search, label) = index_of(db, cols, data).await;
    let ts = now_ts();
    let rid = vi(rec, "id");
    run(
        db,
        "UPDATE tbl_records SET data = ?, sdata = ?, search_text = ?, label = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        &[
            P::S(Value::Object(data.clone()).to_string()),
            P::S(Value::Object(sdata).to_string()),
            P::S(search),
            ps_(label.as_deref()),
            pi(user.map(|u| u.id)),
            P::S(ts.clone()),
            P::I(rid),
        ],
    )
    .await?;
    sync_files(db, user, cols, rid, &before, data, &ts).await;
    hist(db, rid, tid, user.map(|u| u.id), "update", Some(&Value::Array(changes.clone())), None, &ts).await;
    let _ = run(db, "UPDATE tbl_tables SET updated_at = ? WHERE id = ?", &[P::S(ts), P::I(tid)]).await;
    Ok(changes)
}
/// Tính lại công thức + chỉ mục cho mọi bản ghi (sau khi đổi cột). `mutate` chỉnh dữ liệu từng bản ghi.
pub(crate) async fn reindex_all(db: &SqlitePool, tid: i64, mutate: Option<&(dyn Fn(&mut Data) + Sync)>) {
    let cols = columns_of(db, tid).await;
    for r in all(db, "SELECT id, data FROM tbl_records WHERE table_id = ?", &[P::I(tid)]).await {
        let mut data = data_of(&r);
        if let Some(m) = mutate {
            m(&mut data);
        }
        compute_formulas(&cols, &mut data);
        let (sdata, search, label) = index_of(db, &cols, &data).await;
        let _ = run(
            db,
            "UPDATE tbl_records SET data = ?, sdata = ?, search_text = ?, label = ? WHERE id = ?",
            &[P::S(Value::Object(data).to_string()), P::S(Value::Object(sdata).to_string()), P::S(search), ps_(label.as_deref()), P::I(vi(&r, "id"))],
        )
        .await;
    }
}
pub(crate) async fn get_record_row(db: &SqlitePool, tid: i64, rid: i64) -> Option<Value> {
    one(db, "SELECT * FROM tbl_records WHERE id = ? AND table_id = ?", &[P::I(rid), P::I(tid)]).await
}

// ── truy vấn ──────────────────────────────────────────────────────────────────────────────────
fn col_expr(col: &Col, which: &str) -> String {
    format!("json_extract(r.{which}, '$.{}')", key(col.id))
}
fn sys_col(k: &str) -> Option<(&'static str, &'static str)> {
    Some(match k {
        "_seq" => ("number", "r.seq"),
        "_created_at" => ("date", "r.created_at"),
        "_updated_at" => ("date", "r.updated_at"),
        "_created_by" => ("user", "r.created_by"),
        _ => return None,
    })
}
fn ref_id(s: &str) -> Option<i64> {
    let t = s.strip_prefix('c').unwrap_or(s);
    if all_digits(t) { t.parse().ok() } else { None }
}
type Frag = (String, Vec<P>);
pub(crate) fn filter_sql(f: &Value, cols: &HashMap<i64, &Col>, uid: i64) -> R<Option<Frag>> {
    let op = f.get("op").map(js_str).unwrap_or_default();
    let val = f.get("value").cloned().unwrap_or(Value::Null);
    let colk = f.get("col").map(js_str).unwrap_or_default();
    let sys = sys_col(&colk);
    let mut col: Option<&Col> = None;
    if sys.is_none() {
        match ref_id(&colk).and_then(|id| cols.get(&id)) {
            Some(c) => col = Some(c),
            None => return Ok(None),
        }
    }
    if let Some(c) = col.filter(|c| C::is_virtual(&c.ty)) {
        return C::filter(c, f, uid);
    }
    let ty: &str = match (&sys, col) {
        (Some((t, _)), _) => t,
        (None, Some(c)) => c.ty.as_str(),
        _ => return Ok(None),
    };
    let ex: String = match (&sys, col) {
        (Some((_, e)), _) => e.to_string(),
        (None, Some(c)) => col_expr(c, "data"),
        _ => return Ok(None),
    };
    let empty = format!("COALESCE({ex}, '') IN ('', '[]')");
    if op == "empty" {
        return Ok(Some((if ty == "checkbox" { format!("COALESCE({ex}, 0) = 0") } else { empty }, vec![])));
    }
    if op == "not_empty" {
        return Ok(Some((if ty == "checkbox" { format!("{ex} = 1") } else { format!("NOT ({empty})") }, vec![])));
    }
    let num_val = || -> R<f64> { parse_number(&val, false).map_or_else(|| bd("Giá trị lọc phải là số"), Ok) };
    let cmp_map = |o: &str| match o {
        "eq" => Some("="),
        "neq" => Some("<>"),
        "gt" => Some(">"),
        "gte" => Some(">="),
        "lt" => Some("<"),
        "lte" => Some("<="),
        _ => None,
    };
    let arr = |multi: bool| -> String {
        if multi {
            format!("EXISTS (SELECT 1 FROM json_each(r.data, '$.{}') je WHERE je.value = ?)", key(col.map_or(0, |c| c.id)))
        } else {
            format!("{ex} = ?")
        }
    };
    match ty {
        "text" | "longtext" => {
            let s = unaccent(js_str(&val).trim());
            if s.is_empty() || val.is_null() {
                return Ok(None);
            }
            let Some(c) = col else { return Ok(None) };
            let sx = col_expr(c, "sdata");
            Ok(match op.as_str() {
                "contains" => Some((format!("{sx} LIKE ? ESCAPE '\\'"), vec![P::S(format!("%{}%", like_esc(&s)))])),
                "not_contains" => Some((format!("COALESCE({sx}, '') NOT LIKE ? ESCAPE '\\'"), vec![P::S(format!("%{}%", like_esc(&s)))])),
                "eq" => Some((format!("{sx} = ?"), vec![P::S(s)])),
                "neq" => Some((format!("COALESCE({sx}, '') <> ?"), vec![P::S(s)])),
                "starts" => Some((format!("{sx} LIKE ? ESCAPE '\\'"), vec![P::S(format!("{}%", like_esc(&s)))])),
                _ => None,
            })
        }
        "number" | "currency" | "formula" => {
            let Some(o) = cmp_map(&op) else { return Ok(None) };
            if val.is_null() || val.as_str() == Some("") {
                return Ok(None);
            }
            if op == "neq" {
                return Ok(Some((format!("({ex} IS NULL OR {ex} <> ?)"), vec![P::R(num_val()?)])));
            }
            Ok(Some((format!("{ex} {o} ?"), vec![P::R(num_val()?)])))
        }
        "date" => {
            let day = || parse_date(&val, false, false);
            if op == "today" {
                return Ok(Some((format!("substr({ex}, 1, 10) = ?"), vec![P::S(now_ts()[..10].to_string())])));
            }
            if op == "overdue" {
                return Ok(Some((format!("substr({ex}, 1, 10) < ?"), vec![P::S(now_ts()[..10].to_string())])));
            }
            if op == "between" {
                let a = parse_date(&val, false, false);
                let b = f.get("value2").and_then(|v| parse_date(v, false, false));
                let (Some(a), Some(b)) = (a, b) else { return bd("Khoảng ngày lọc không hợp lệ") };
                return Ok(Some((format!("substr({ex}, 1, 10) BETWEEN ? AND ?"), vec![P::S(a), P::S(b)])));
            }
            let Some(o) = cmp_map(&op) else { return Ok(None) };
            if val.is_null() || val.as_str() == Some("") {
                return Ok(None);
            }
            let Some(d) = day() else { return bd("Giá trị lọc phải là ngày hợp lệ") };
            Ok(Some((format!("substr({ex}, 1, 10) {o} ?"), vec![P::S(d)])))
        }
        "checkbox" => Ok(match op.as_str() {
            "checked" => Some((format!("{ex} = 1"), vec![])),
            "unchecked" => Some((format!("COALESCE({ex}, 0) = 0"), vec![])),
            _ => None,
        }),
        "select" => {
            if val.is_null() || val.as_str() == Some("") {
                return Ok(None);
            }
            Ok(match op.as_str() {
                "eq" => Some((format!("{ex} = ?"), vec![P::S(js_str(&val))])),
                "neq" => Some((format!("COALESCE({ex}, '') <> ?"), vec![P::S(js_str(&val))])),
                "in" => {
                    let list: Vec<String> = split_list(&val).iter().map(js_str).take(50).collect();
                    if list.is_empty() {
                        None
                    } else {
                        Some((format!("{ex} IN ({})", placeholders(list.len())), list.into_iter().map(P::S).collect()))
                    }
                }
                _ => None,
            })
        }
        "multiselect" => {
            if val.is_null() || val.as_str() == Some("") {
                return Ok(None);
            }
            Ok(match op.as_str() {
                "has" => Some((arr(true), vec![P::S(js_str(&val))])),
                "not_has" => Some((format!("NOT {}", arr(true)), vec![P::S(js_str(&val))])),
                _ => None,
            })
        }
        "user" => {
            let id = if val.as_str() == Some("me") { Some(uid) } else { val.as_f64().or_else(|| js_str(&val).trim().parse().ok()).filter(|n| n.fract() == 0.0).map(|n| n as i64) };
            let Some(id) = id.filter(|i| *i >= 1) else { return Ok(None) };
            let multi = sys.is_none() && col.map_or(false, |c| c.opt_b("multi"));
            Ok(match op.as_str() {
                "eq" | "has" => Some((if sys.is_some() { format!("{ex} = ?") } else { arr(multi) }, vec![P::I(id)])),
                "neq" | "not_has" => Some((if sys.is_some() { format!("COALESCE({ex}, 0) <> ?") } else { format!("NOT ({})", arr(multi)) }, vec![P::I(id)])),
                _ => None,
            })
        }
        "link" => {
            let id = val.as_f64().or_else(|| js_str(&val).trim().parse().ok()).filter(|n| n.fract() == 0.0).map(|n| n as i64);
            let Some(id) = id else { return Ok(None) };
            Ok(match op.as_str() {
                "has" => Some((arr(true), vec![P::I(id)])),
                "not_has" => Some((format!("NOT {}", arr(true)), vec![P::I(id)])),
                _ => None,
            })
        }
        _ => Ok(None),
    }
}
fn sort_sql(s: &Value, cols: &HashMap<i64, &Col>) -> Option<Frag> {
    let dir = if s.get("dir").map(js_str).unwrap_or_default().to_lowercase() == "desc" { "DESC" } else { "ASC" };
    let colk = s.get("col").map(js_str).unwrap_or_default();
    let sys = match colk.as_str() {
        "_seq" => Some("r.seq"),
        "_created_at" => Some("r.created_at"),
        "_updated_at" => Some("r.updated_at"),
        "_created_by" => Some("(SELECT u.full_name FROM users u WHERE u.id = r.created_by)"),
        _ => None,
    };
    if let Some(e) = sys {
        return Some((format!("{e} {dir}"), vec![]));
    }
    let col = *cols.get(&ref_id(&colk)?)?;
    let (ex, ps) = if C::is_virtual(&col.ty) { C::sort_expr(col)? } else { sort_expr(col) };
    let mut all_ps = ps.clone();
    all_ps.extend(ps);
    Some((format!("({ex} IS NULL) ASC, {ex} {dir}"), all_ps))
}
/// Biểu thức SQL (trên bản ghi `r`) để sắp xếp theo một cột thường.
pub(crate) fn sort_expr(col: &Col) -> Frag {
    let mut ps: Vec<P> = vec![];
    let ex = match col.ty.as_str() {
        "text" | "longtext" => col_expr(col, "sdata"),
        "select" => {
            let ch: Vec<(String, String)> = col.choices().into_iter().take(MAX_CHOICES).collect();
            if ch.is_empty() {
                col_expr(col, "data")
            } else {
                for (i, (l, _)) in ch.iter().enumerate() {
                    ps.push(P::S(l.clone()));
                    ps.push(P::I(i as i64));
                }
                format!("CASE {} {} ELSE NULL END", col_expr(col, "data"), vec!["WHEN ? THEN ?"; ch.len()].join(" "))
            }
        }
        "multiselect" => format!("json_extract(r.data, '$.{}[0]')", key(col.id)),
        "link" | "file" => format!("json_array_length(r.data, '$.{}')", key(col.id)),
        "user" => format!("(SELECT u.full_name FROM users u WHERE u.id = {})", if col.opt_b("multi") { format!("json_extract(r.data, '$.{}[0]')", key(col.id)) } else { col_expr(col, "data") }),
        _ => col_expr(col, "data"),
    };
    (ex, ps)
}
pub(crate) struct Built {
    pub where_: String,
    pub params: Vec<P>,
    pub order: String,
    pub order_params: Vec<P>,
}
/// `hidden_links`: cột liên kết người xem không xem được bảng nguồn (`hidden_link_ids`) — ô tìm không so khớp trên nhãn của chúng.
#[allow(clippy::too_many_arguments)]
pub(crate) fn build_query(tid: i64, cols: &[Col], uid: i64, q: &str, filters: &[Value], any: bool, sort: &[Value], trash: bool, hidden_links: &HashSet<i64>) -> R<Built> {
    let by_id: HashMap<i64, &Col> = cols.iter().map(|c| (c.id, c)).collect();
    let mut wh = vec!["r.table_id = ?".to_string(), if trash { "r.deleted_at IS NOT NULL".into() } else { "r.deleted_at IS NULL".into() }];
    let mut ps = vec![P::I(tid)];
    let qs = cut(unaccent(q.trim()).as_str(), 200);
    if !qs.is_empty() {
        let (word_sql, n) = search_word_sql(cols, hidden_links);
        for w in qs.split_whitespace().take(8) {
            wh.push(word_sql.clone());
            for _ in 0..n {
                ps.push(P::S(format!("%{}%", like_esc(w))));
            }
        }
    }
    let mut conds = vec![];
    let mut cps = vec![];
    for f in filters.iter().take(30) {
        if let Some((s, p)) = filter_sql(f, &by_id, uid)? {
            conds.push(s);
            cps.extend(p);
        }
    }
    if !conds.is_empty() {
        wh.push(format!("({})", conds.join(if any { " OR " } else { " AND " })));
        ps.extend(cps);
    }
    let mut orders = vec![];
    let mut ops = vec![];
    for s in sort.iter().take(3) {
        if let Some((o, p)) = sort_sql(s, &by_id) {
            orders.push(o);
            ops.extend(p);
        }
    }
    orders.push(if trash { "r.deleted_at DESC".into() } else { "r.id DESC".into() });
    Ok(Built { where_: wh.join(" AND "), params: ps, order: orders.join(", "), order_params: ops })
}

/// Bản ghi + nhãn liên kết (có kiểm quyền xem bảng liên kết) + thông tin tệp.
pub(crate) async fn decorate(db: &SqlitePool, user: Option<&platform_core::User>, cols: &[Col], rows: &[Value]) -> Vec<Value> {
    let mut recs: Vec<Map<String, Value>> = rows
        .iter()
        .map(|r| {
            let mut m = Map::new();
            for k in ["id", "seq", "label", "source", "form_id", "created_by", "created_at", "updated_by", "updated_at"] {
                m.insert(k.into(), r.get(k).cloned().unwrap_or(Value::Null));
            }
            m.insert("data".into(), Value::Object(data_of(r)));
            if let Some(d) = r.get("deleted_at").filter(|d| !d.is_null()) {
                m.insert("deleted_at".into(), d.clone());
            }
            m
        })
        .collect();
    let link_cols: Vec<&Col> = cols.iter().filter(|c| c.ty == "link").collect();
    let file_cols: Vec<&Col> = cols.iter().filter(|c| c.ty == "file").collect();
    let mut links: HashMap<i64, HashMap<i64, Value>> = HashMap::new();
    for c in &link_cols {
        let tid = c.opt_i("table_id").unwrap_or(0);
        let lt = get_table(db, tid).await;
        let ok = match (&lt, user) {
            (Some(t), Some(u)) => role_of(db, u, t).await.is_some(),
            (Some(_), None) => true,
            _ => false,
        };
        let mut ids: Vec<i64> = vec![];
        for r in &recs {
            for id in r["data"].get(key(c.id)).map(id_list).unwrap_or_default() {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
        let lcols = if ok { columns_of(db, tid).await } else { vec![] };
        let want = c.options.get("lookup_cols").map(id_list).unwrap_or_default();
        // Chú giải ô Liên kết cũng phải theo quyền cấp cột của bảng nguồn.
        let secret = match (&lt, user) {
            (Some(t), Some(u)) => role_of(db, u, t).await.map(|role| C::restricted(&lcols, role).0).unwrap_or_default(),
            _ => HashSet::new(),
        };
        let lookups: Vec<&Col> = lcols.iter().filter(|x| want.contains(&x.id) && !secret.contains(&x.id)).collect();
        let visible = match user {
            Some(u) if ok => rows::scope_of_table(db, u, tid, "r").await,
            _ => None,
        };
        let visible = visible.map_or_else(|| "1".to_string(), |s| format!("COALESCE({s}, 0)"));
        let mut map = HashMap::new();
        for part in ids.chunks(500) {
            let mut ps = vec![P::I(tid)];
            ps.extend(ids_p(part));
            for x in all(db, &format!("SELECT r.id, r.seq, r.label, r.data, r.deleted_at, {visible} AS visible FROM tbl_records r WHERE r.table_id = ? AND r.id IN ({})", placeholders(part.len())), &ps).await {
                let id = vi(&x, "id");
                if !ok || vi(&x, "visible") == 0 {
                    map.insert(id, json!({ "id": id, "hidden": true }));
                    continue;
                }
                let d = data_of(&x);
                let mut lk = vec![];
                for lc in &lookups {
                    let t = text_of(db, lc, d.get(&key(lc.id)), false).await;
                    if !t.is_empty() {
                        lk.push(json!({ "name": lc.name, "text": t }));
                    }
                }
                map.insert(
                    id,
                    json!({ "id": id, "label": x.get("label").and_then(|l| l.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| format!("Bản ghi {}", vi(&x, "seq"))), "deleted": x.get("deleted_at").map_or(false, |d| !d.is_null()), "lookups": lk }),
                );
            }
        }
        links.insert(c.id, map);
    }
    let mut fids: Vec<i64> = vec![];
    for r in &recs {
        for c in &file_cols {
            for id in r["data"].get(key(c.id)).map(id_list).unwrap_or_default() {
                if !fids.contains(&id) {
                    fids.push(id);
                }
            }
        }
    }
    let mut fmap: HashMap<i64, Value> = HashMap::new();
    for part in fids.chunks(500) {
        for f in all(db, &format!("SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN ({})", placeholders(part.len())), &ids_p(part)).await {
            fmap.insert(vi(&f, "id"), f);
        }
    }
    for r in recs.iter_mut() {
        if !link_cols.is_empty() {
            let mut m = Map::new();
            for c in &link_cols {
                let ids = r["data"].get(key(c.id)).map(id_list).unwrap_or_default();
                m.insert(key(c.id), Value::Array(ids.iter().map(|id| links[&c.id].get(id).cloned().unwrap_or_else(|| json!({ "id": id, "missing": true }))).collect()));
            }
            r.insert("links".into(), Value::Object(m));
        }
        if !file_cols.is_empty() {
            let mut m = Map::new();
            for c in &file_cols {
                let ids = r["data"].get(key(c.id)).map(id_list).unwrap_or_default();
                m.insert(key(c.id), Value::Array(ids.iter().filter_map(|id| fmap.get(id).cloned()).collect()));
            }
            r.insert("files".into(), Value::Object(m));
        }
    }
    C::fill(db, cols, &mut recs).await;
    recs.into_iter().map(Value::Object).collect()
}

/// Chọn bản ghi: [{id,label}] (không kiểm quyền — nơi gọi kiểm).
pub(crate) async fn options(db: &SqlitePool, tid: i64, q: &str, limit: i64, scope: &Option<String>) -> Vec<Value> {
    let cols = columns_of(db, tid).await;
    let Some(p) = primary_col(&cols) else { return vec![] };
    let lim = limit.clamp(1, 500);
    let qs = cut(&unaccent(q.trim()), 200);
    let mut ps = vec![P::I(tid)];
    let mut wh = "r.table_id = ? AND r.deleted_at IS NULL".to_string();
    let pk = key(p.id);
    if !qs.is_empty() {
        if all_digits(&qs) {
            let n: i64 = qs.parse().unwrap_or(0);
            wh.push_str(&format!(" AND (r.id = ? OR r.seq = ? OR json_extract(r.sdata, '$.{pk}') LIKE ? ESCAPE '\\')"));
            ps.extend([P::I(n), P::I(n), P::S(format!("%{}%", like_esc(&qs)))]);
        } else {
            wh.push_str(&format!(" AND json_extract(r.sdata, '$.{pk}') LIKE ? ESCAPE '\\'"));
            ps.push(P::S(format!("%{}%", like_esc(&qs))));
        }
    }
    wh.push_str(&rows::and(scope));
    all(db, &format!("SELECT r.id, r.seq, r.label FROM tbl_records r WHERE {wh} ORDER BY json_extract(r.sdata, '$.{pk}'), r.id LIMIT {lim}"), &ps)
        .await
        .iter()
        .map(|r| json!({ "id": vi(r, "id"), "label": r.get("label").and_then(|l| l.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| format!("Bản ghi {}", vi(r, "seq"))) }))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn col(id: i64, ty: &str) -> Col {
        Col { id, name: format!("c{id}"), ty: ty.into(), required: false, is_primary: id == 1, hidden: false, description: None, width: None, options: Map::new(), calc: None }
    }

    #[test]
    fn tim_kiem_thuong_dung_search_text() {
        let cols = [col(1, "text"), col(2, "link")];
        let (sql, n) = search_word_sql(&cols, &HashSet::new());
        assert_eq!(sql, "r.search_text LIKE ? ESCAPE '\\'");
        assert_eq!(n, 1);
    }

    #[test]
    fn tim_kiem_khi_co_cot_lien_ket_bi_an_khong_so_tren_nhan_nguon() {
        let cols = [col(1, "text"), col(2, "link"), col(3, "number"), col(4, "date"), col(5, "checkbox"), col(6, "link")];
        let hidden: HashSet<i64> = [2].into_iter().collect();
        let (sql, n) = search_word_sql(&cols, &hidden);
        // Cột liên kết bị ẩn (c2) không có mặt; cột liên kết còn xem được (c6), văn bản, số, ngày thì có.
        assert!(!sql.contains("$.c2"), "{sql}");
        assert!(sql.contains("json_extract(r.sdata, '$.c1') LIKE ?"), "{sql}");
        assert!(sql.contains("json_extract(r.sdata, '$.c6') LIKE ?"), "{sql}");
        assert!(sql.contains("CAST(json_extract(r.data, '$.c3') AS TEXT) LIKE ?"), "{sql}");
        assert!(sql.contains("substr(json_extract(r.data, '$.c4'), 9, 2)"), "{sql}");
        assert!(!sql.contains("$.c5"), "{sql}");
        assert!(sql.starts_with("(r.search_text LIKE ? ESCAPE '\\' AND ("), "{sql}");
        // Số dấu ? đúng bằng số tham số trả về.
        assert_eq!(sql.matches('?').count(), n);
        assert_eq!(n, 5);
    }

    #[test]
    fn tim_kiem_khi_chi_con_cot_bi_an_thi_khong_khop_gi() {
        let cols = [col(2, "link"), col(5, "file")];
        let hidden: HashSet<i64> = [2].into_iter().collect();
        assert_eq!(search_word_sql(&cols, &hidden), ("0".to_string(), 0));
    }

    #[test]
    fn lich_su_che_nhan_cot_lien_ket_bi_an() {
        let mut ch: Value = serde_json::from_str(
            r#"[{"c":2,"n":"LK nguồn","f":"NGUON-KIN-A","t":"NGUON-KIN-B"},{"c":2,"n":"LK nguồn","f":"","t":"NGUON-KIN-A"},{"c":1,"n":"Tên","f":"a","t":"b"},{"c":7,"n":"LK khác","f":"X","t":"Y"}]"#,
        )
        .unwrap();
        let hidden: HashSet<i64> = [2].into_iter().collect();
        mask_history_changes(&mut ch, &hidden);
        assert_eq!(ch[0]["f"], NO_VIEW);
        assert_eq!(ch[0]["t"], NO_VIEW);
        assert_eq!(ch[0]["n"], "LK nguồn");
        // Giá trị rỗng (chưa có liên kết) giữ nguyên rỗng.
        assert_eq!(ch[1]["f"], "");
        assert_eq!(ch[1]["t"], NO_VIEW);
        // Cột khác và cột liên kết còn xem được không bị đụng.
        assert_eq!(ch[2]["f"], "a");
        assert_eq!(ch[3]["t"], "Y");
        assert!(!ch.to_string().contains("NGUON-KIN"));
    }

    #[test]
    fn lich_su_khong_phai_mang_thi_bo_qua() {
        let mut v = Value::Null;
        mask_history_changes(&mut v, &[2].into_iter().collect());
        assert!(v.is_null());
    }
}
