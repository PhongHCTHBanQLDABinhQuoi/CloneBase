//! tables — cột Tra cứu / Tổng hợp (tính lúc đọc), quyền cấp cột và số tổng hợp cuối bảng.
//! Tính lúc đọc, không lưu vào bản ghi: quyền xem bảng nguồn được kiểm ở mỗi lần đọc.

use crate::tables_svc::*;
use crate::tables_svc::rows;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

pub(crate) const AGGS: &[&str] = &["count", "sum", "avg", "min", "max"];

pub(crate) fn is_virtual(ty: &str) -> bool {
    ty == "lookup" || ty == "rollup"
}
/// Cột do máy chủ tính, người dùng không nhập.
pub(crate) fn is_computed(ty: &str) -> bool {
    ty == "formula" || is_virtual(ty)
}
/// Kiểu cột đích được phép kéo sang (không cho Liên kết/Tệp/cột tính từ bảng khác để tránh chuỗi vòng).
pub(crate) fn can_be_target(ty: &str) -> bool {
    ["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "user", "formula"].contains(&ty)
}
fn numeric(ty: &str) -> bool {
    matches!(ty, "number" | "currency" | "formula")
}

/// Thông tin đã giải quyết của một cột Tra cứu/Tổng hợp. `None` trên cột = người xem không được biết giá trị.
#[derive(Clone, Debug)]
pub(crate) struct Calc {
    pub link_key: String,
    pub table_id: i64,
    pub target: Option<Col>,
    pub agg: String,
    /// Phạm vi dòng của bảng nguồn (bí danh `t`) đối với người đọc.
    pub scope: Option<String>,
}

// ── quyền cấp cột ─────────────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Access {
    Full,
    Read,
    Hidden,
}
/// Người quản lý luôn thấy hết. Cột chính ("Tên") không giới hạn được vì là nhãn của bản ghi.
pub(crate) fn access(c: &Col, role: &str) -> Access {
    if role == "manager" || c.is_primary {
        return Access::Full;
    }
    let v = c.options.get("acl").and_then(|a| a.get(role)).and_then(|x| x.as_str()).unwrap_or("");
    match v {
        "hidden" => Access::Hidden,
        "read" => Access::Read,
        _ => Access::Full,
    }
}
/// Chuẩn hóa `acl` gửi lên: chỉ giữ khóa có tác dụng.
pub(crate) fn norm_acl(raw: &Value) -> Option<Value> {
    let mut m = Map::new();
    if raw.get("viewer").and_then(|x| x.as_str()) == Some("hidden") {
        m.insert("viewer".into(), json!("hidden"));
    }
    if let Some(e @ ("hidden" | "read")) = raw.get("editor").and_then(|x| x.as_str()) {
        m.insert("editor".into(), json!(e));
    }
    (!m.is_empty()).then(|| Value::Object(m))
}
/// (cột ẩn, cột chỉ đọc) theo vai trò. Công thức và cột Tra cứu/Tổng hợp đi theo cột nguồn bị ẩn.
pub(crate) fn restricted(cols: &[Col], role: &str) -> (HashSet<i64>, HashSet<i64>) {
    let mut hidden: HashSet<i64> = cols.iter().filter(|c| access(c, role) == Access::Hidden).map(|c| c.id).collect();
    let readonly: HashSet<i64> = cols.iter().filter(|c| access(c, role) == Access::Read).map(|c| c.id).collect();
    loop {
        let more: Vec<i64> = cols
            .iter()
            .filter(|c| !hidden.contains(&c.id))
            .filter(|c| match c.ty.as_str() {
                "formula" => c.refs().iter().any(|r| hidden.contains(r)),
                "lookup" | "rollup" => c.opt_i("link_col").is_some_and(|l| hidden.contains(&l)),
                _ => false,
            })
            .map(|c| c.id)
            .collect();
        if more.is_empty() {
            break;
        }
        hidden.extend(more);
    }
    (hidden, readonly)
}
/// Bỏ khỏi bản ghi trả về mọi giá trị của cột ẩn.
pub(crate) fn strip_hidden(records: &mut [Value], hidden: &HashSet<i64>) {
    if hidden.is_empty() {
        return;
    }
    for r in records {
        for group in ["data", "links", "files"] {
            if let Some(m) = r.get_mut(group).and_then(|g| g.as_object_mut()) {
                for id in hidden {
                    m.remove(&key(*id));
                }
            }
        }
    }
}

// ── giải quyết cột Tra cứu/Tổng hợp ───────────────────────────────────────────────────────────
/// Gắn `calc` cho cột Tra cứu/Tổng hợp mà người dùng được đọc (xem được bảng nguồn và cột đích).
pub(crate) async fn resolve(db: &SqlitePool, user: Option<&platform_core::User>, cols: &mut [Col]) {
    if !cols.iter().any(|c| is_virtual(&c.ty)) {
        return;
    }
    let links: HashMap<i64, i64> = cols.iter().filter(|c| c.ty == "link").map(|c| (c.id, c.opt_i("table_id").unwrap_or(0))).collect();
    let mut sources: HashMap<i64, Option<(Vec<Col>, Option<String>)>> = HashMap::new();
    for c in cols.iter_mut().filter(|c| is_virtual(&c.ty)) {
        c.calc = None;
        let Some(link) = c.opt_i("link_col") else { continue };
        let Some(&tid) = links.get(&link) else { continue };
        if !sources.contains_key(&tid) {
            let src = match get_table(db, tid).await {
                Some(t) => {
                    let role = match user {
                        Some(u) => role_of(db, u, &t).await,
                        None => Some("manager"),
                    };
                    match role {
                        Some(role) => {
                            let all = columns_of(db, tid).await;
                            let (hidden, _) = restricted(&all, role);
                            let scope = match user {
                                Some(u) => rows::scope(db, u, tid, role, "t").await,
                                None => None,
                            };
                            Some((all.into_iter().filter(|x| !hidden.contains(&x.id)).collect(), scope))
                        }
                        None => None,
                    }
                }
                None => None,
            };
            sources.insert(tid, src);
        }
        let Some(Some((src, scope))) = sources.get(&tid) else { continue };
        let agg = if c.ty == "rollup" { c.options.get("agg").and_then(|a| a.as_str()).unwrap_or("count").to_string() } else { String::new() };
        let target = c.opt_i("target_col").and_then(|id| src.iter().find(|x| x.id == id && can_be_target(&x.ty))).cloned();
        if target.is_none() && agg != "count" {
            continue;
        }
        c.calc = Some(Box::new(Calc { link_key: key(link), table_id: tid, target, agg, scope: scope.clone() }));
    }
}
/// Kiểu của giá trị sau khi tính, dùng để lọc/định dạng.
pub(crate) fn result_type(calc: &Calc) -> &'static str {
    let target = calc.target.as_ref().map(|t| t.ty.as_str()).unwrap_or("");
    match (calc.agg.as_str(), target) {
        ("", t) if numeric(t) => "number",
        ("", "date") | ("min" | "max", "date") => "date",
        ("", _) => "text",
        _ => "number",
    }
}
/// `FROM … WHERE …` các bản ghi nguồn còn sống mà bản ghi ngoài (`r`) liên kết tới (bí danh `t`).
fn linked_from(calc: &Calc) -> String {
    format!("FROM json_each(r.data, '$.{}') j JOIN tbl_records t ON t.id = j.value WHERE t.table_id = {} AND t.deleted_at IS NULL{}", calc.link_key, calc.table_id, rows::and(&calc.scope))
}
/// Biểu thức SQL vô hướng của cột Tổng hợp trên bản ghi `r`.
pub(crate) fn rollup_sql(calc: &Calc) -> String {
    let inner = match &calc.target {
        Some(t) => {
            let ex = format!("json_extract(t.data, '$.{}')", key(t.id));
            let ex = if numeric(&t.ty) || t.ty == "checkbox" { format!("CAST({ex} AS REAL)") } else { ex };
            match calc.agg.as_str() {
                "sum" => format!("SUM({ex})"),
                "avg" => format!("AVG({ex})"),
                "min" => format!("MIN({ex})"),
                "max" => format!("MAX({ex})"),
                _ => "COUNT(t.id)".into(),
            }
        }
        None => "COUNT(t.id)".into(),
    };
    format!("(SELECT {inner} {})", linked_from(calc))
}
/// Chuyển một mảnh SQL viết cho bản ghi `r` sang bản ghi nguồn `t`.
fn on_source(sql: &str) -> String {
    sql.replace("r.data", "t.data").replace("r.sdata", "t.sdata")
}
/// Điều kiện lọc trên cột Tra cứu/Tổng hợp.
pub(crate) fn filter(col: &Col, f: &Value, uid: i64) -> R<Option<(String, Vec<P>)>> {
    let Some(calc) = &col.calc else { return Ok(None) };
    let op = f.get("op").map(js_str).unwrap_or_default();
    let mut g = f.clone();
    if col.ty == "rollup" {
        let mut fake = col.clone();
        fake.ty = result_type(calc).into();
        fake.calc = None;
        let by: HashMap<i64, &Col> = [(col.id, &fake)].into_iter().collect();
        let col_data = format!("json_extract(r.data, '$.{}')", key(col.id));
        return Ok(filter_sql(&g, &by, uid)?.map(|(sql, ps)| (sql.replace(&col_data, &rollup_sql(calc)), ps)));
    }
    let Some(target) = &calc.target else { return Ok(None) };
    // Phủ định = "không bản ghi liên kết nào khớp", không phải "có một bản ghi không khớp".
    let (positive, negate) = match op.as_str() {
        "empty" => ("not_empty", true),
        "neq" => ("eq", true),
        "not_has" => ("has", true),
        "not_contains" => ("contains", true),
        o => (o, false),
    };
    g["op"] = json!(positive);
    g["col"] = json!(key(target.id));
    let by: HashMap<i64, &Col> = [(target.id, target)].into_iter().collect();
    Ok(filter_sql(&g, &by, uid)?.map(|(sql, ps)| {
        let not = if negate { "NOT " } else { "" };
        (format!("{not}EXISTS (SELECT 1 {} AND ({}))", linked_from(calc), on_source(&sql)), ps)
    }))
}
/// Biểu thức sắp xếp: Tra cứu lấy theo bản ghi liên kết đầu tiên.
pub(crate) fn sort_expr(col: &Col) -> Option<(String, Vec<P>)> {
    let calc = col.calc.as_ref()?;
    if col.ty == "rollup" {
        return Some((rollup_sql(calc), vec![]));
    }
    let target = calc.target.as_ref()?;
    let (ex, ps) = crate::tables_svc::sort_expr(target);
    Some((format!("(SELECT {} {} ORDER BY j.key LIMIT 1)", on_source(&ex), linked_from(calc)), ps))
}

/// Điền giá trị cột Tra cứu/Tổng hợp vào `data` của các bản ghi đã trình bày.
pub(crate) async fn fill(db: &SqlitePool, cols: &[Col], records: &mut [Map<String, Value>]) {
    let ids: Vec<i64> = records.iter().filter_map(|r| r.get("id").and_then(|x| x.as_i64())).collect();
    for c in cols.iter().filter(|c| is_virtual(&c.ty)) {
        let k = key(c.id);
        let mut values: HashMap<i64, Value> = HashMap::new();
        if let Some(calc) = &c.calc {
            for part in ids.chunks(500) {
                if c.ty == "rollup" {
                    let sql = format!("SELECT r.id AS id, {} AS v FROM tbl_records r WHERE r.id IN ({})", rollup_sql(calc), placeholders(part.len()));
                    for row in all(db, &sql, &ids_p(part)).await {
                        if let Some(v) = row.get("v").filter(|v| !v.is_null()) {
                            let v = v.as_f64().map(numv).unwrap_or_else(|| v.clone());
                            values.insert(vi(&row, "id"), v);
                        }
                    }
                } else if let Some(target) = &calc.target {
                    let sql = format!("SELECT r.id AS id, t.data AS d FROM tbl_records r, json_each(r.data, '$.{}') j JOIN tbl_records t ON t.id = j.value WHERE t.table_id = ? AND t.deleted_at IS NULL AND r.id IN ({}){} ORDER BY r.id, j.key", calc.link_key, placeholders(part.len()), rows::and(&calc.scope));
                    let mut ps = vec![P::I(calc.table_id)];
                    ps.extend(ids_p(part));
                    let mut found: HashMap<i64, Vec<Value>> = HashMap::new();
                    for row in all(db, &sql, &ps).await {
                        let d = parse_json(row.get("d").and_then(|x| x.as_str()), json!({}));
                        if let Some(v) = d.get(key(target.id)).filter(|v| !is_empty(Some(v))) {
                            found.entry(vi(&row, "id")).or_default().push(v.clone());
                        }
                    }
                    for (rid, list) in found {
                        // Một giá trị số giữ nguyên kiểu số để căn phải và xuất Excel đúng ô số.
                        if list.len() == 1 && numeric(&target.ty) {
                            values.insert(rid, list[0].clone());
                            continue;
                        }
                        let mut texts = vec![];
                        for v in &list {
                            let t = text_of(db, target, Some(v), false).await;
                            if !t.is_empty() {
                                texts.push(t);
                            }
                        }
                        if !texts.is_empty() {
                            values.insert(rid, json!(texts.join("; ")));
                        }
                    }
                }
            }
        }
        for r in records.iter_mut() {
            let Some(rid) = r.get("id").and_then(|x| x.as_i64()) else { continue };
            let Some(data) = r.get_mut("data").and_then(|d| d.as_object_mut()) else { continue };
            match values.get(&rid) {
                Some(v) => {
                    data.insert(k.clone(), v.clone());
                }
                None => {
                    data.remove(&k);
                }
            }
        }
    }
}

// ── số tổng hợp cuối bảng và đếm theo nhóm ────────────────────────────────────────────────────
/// Biểu thức giá trị của một cột trên `r`, hoặc `None` nếu người xem không được đọc.
fn value_expr(c: &Col) -> Option<String> {
    match c.ty.as_str() {
        "rollup" => c.calc.as_ref().map(|x| rollup_sql(x)),
        "lookup" => sort_expr(c).map(|x| x.0),
        _ => Some(format!("json_extract(r.data, '$.{}')", key(c.id))),
    }
}
/// `fields` = "c3:sum,c4:avg". Phép không hợp với kiểu cột thì bỏ qua.
pub(crate) fn parse_fields<'a>(fields: &str, cols: &'a [Col]) -> Vec<(&'a Col, &'static str)> {
    let mut out: Vec<(&Col, &'static str)> = vec![];
    for part in fields.split(',').take(100) {
        let Some((k, a)) = part.split_once(':') else { continue };
        let Some(agg) = AGGS.iter().find(|x| **x == a) else { continue };
        let Some(c) = k.trim().strip_prefix('c').and_then(|x| x.parse::<i64>().ok()).and_then(|id| cols.iter().find(|c| c.id == id)) else { continue };
        let ty = match &c.calc {
            Some(calc) => result_type(calc),
            None => c.ty.as_str(),
        };
        if *agg != "count" && !numeric(ty) {
            continue;
        }
        if !out.iter().any(|(x, _)| x.id == c.id) {
            out.push((c, agg));
        }
    }
    out
}
pub(crate) async fn summarize(db: &SqlitePool, fields: &[(&Col, &'static str)], where_: &str, params: &[P]) -> Map<String, Value> {
    let mut out = Map::new();
    for (c, agg) in fields {
        let Some(ex) = value_expr(c) else { continue };
        let filled = format!("COALESCE({ex}, '') NOT IN ('', '[]')");
        let (sel, cond) = match *agg {
            "count" => ("COUNT(*)".to_string(), filled),
            a => (format!("{}(CAST({ex} AS REAL))", a.to_uppercase()), filled),
        };
        let sql = format!("SELECT {sel} AS v FROM tbl_records r WHERE {where_} AND {cond}");
        let v = one(db, &sql, params).await.and_then(|r| r.get("v").cloned()).unwrap_or(Value::Null);
        let v = v.as_f64().map(|n| numv((n * 1e6).round() / 1e6)).unwrap_or(Value::Null);
        out.insert(key(c.id), json!({ "agg": agg, "value": v }));
    }
    out
}
/// Số bản ghi theo từng giá trị của cột nhóm (tối đa 200 nhóm).
pub(crate) async fn group_counts(db: &SqlitePool, col: &Col, where_: &str, params: &[P]) -> Vec<Value> {
    let Some(ex) = value_expr(col) else { return vec![] };
    let sql = format!("SELECT {ex} AS v, COUNT(*) AS n FROM tbl_records r WHERE {where_} GROUP BY 1 ORDER BY 1 LIMIT 200");
    all(db, &sql, params).await.into_iter().map(|r| json!({ "value": r.get("v").cloned().unwrap_or(Value::Null), "count": vi(&r, "n") })).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn col(id: i64, ty: &str, options: Value) -> Col {
        Col { id, name: format!("c{id}"), ty: ty.into(), required: false, is_primary: id == 1, hidden: false, description: None, width: None, options: options.as_object().cloned().unwrap_or_default(), calc: None }
    }

    #[test]
    fn quyen_cot_theo_vai_tro() {
        let c = col(2, "number", json!({ "acl": { "viewer": "hidden", "editor": "read" } }));
        assert_eq!(access(&c, "manager"), Access::Full);
        assert_eq!(access(&c, "editor"), Access::Read);
        assert_eq!(access(&c, "viewer"), Access::Hidden);
        let primary = col(1, "text", json!({ "acl": { "viewer": "hidden" } }));
        assert_eq!(access(&primary, "viewer"), Access::Full);
        assert_eq!(norm_acl(&json!({ "viewer": "read", "editor": "x" })), None);
    }

    #[test]
    fn cong_thuc_va_cot_tong_hop_an_theo_cot_nguon() {
        let cols = [
            col(1, "text", json!({})),
            col(2, "number", json!({ "acl": { "viewer": "hidden" } })),
            col(3, "formula", json!({ "refs": [2] })),
            col(4, "formula", json!({ "refs": [3] })),
            col(5, "link", json!({ "table_id": 9, "acl": { "viewer": "hidden" } })),
            col(6, "rollup", json!({ "link_col": 5 })),
        ];
        let (hidden, _) = restricted(&cols, "viewer");
        assert_eq!(hidden, [2, 3, 4, 5, 6].into_iter().collect());
        assert!(restricted(&cols, "editor").0.is_empty());
    }

    #[test]
    fn bo_gia_tri_cot_an_khoi_ban_ghi() {
        let mut recs = vec![json!({ "data": { "c1": "a", "c2": 5 }, "links": { "c2": [1] } })];
        strip_hidden(&mut recs, &[2].into_iter().collect());
        assert_eq!(recs[0], json!({ "data": { "c1": "a" }, "links": {} }));
    }

    #[test]
    fn loc_cot_khong_doc_duoc_thi_bo_qua() {
        let c = col(6, "rollup", json!({ "link_col": 5 }));
        assert!(filter(&c, &json!({ "col": "c6", "op": "gt", "value": 1 }), 1).ok().unwrap().is_none());
        assert!(sort_expr(&c).is_none());
    }
}
