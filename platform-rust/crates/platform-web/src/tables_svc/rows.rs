//! tables — quyền cấp DÒNG: lọc theo GIÁ TRỊ TRƯỜNG (chỉ có ở bản Rust, Node không có).
//!
//! Luật lưu ở `tbl_row_rules` (mỗi bảng một dòng). Bảng chưa đặt luật ⇒ [`scope`] trả `None` và mọi
//! đường đọc/ghi chạy y như trước.
//!
//! - Người quản lý bảng luôn thấy hết.
//! - Vai trò không có luật nào nhắc tới ⇒ thấy hết. Có luật ⇒ chỉ thấy dòng khớp ÍT NHẤT MỘT luật.
//! - Mọi trường hợp không đánh giá được (cột đã xóa, đổi kiểu, người xem không có phòng, đọc luật lỗi)
//!   đều thành "không khớp", không bao giờ thành "bỏ qua điều kiện".
//!
//! Điều kiện là một mảnh SQL đứng một mình (giá trị nhúng thẳng, đã bọc nháy) để ghép được vào mọi
//! câu truy vấn, kể cả truy vấn con của cột Tra cứu/Tổng hợp, mà không xê dịch thứ tự tham số `?`.

use super::{columns_of, key, one, role_of, Col, Data, P, R};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::{Row, SqlitePool};
use std::collections::HashMap;

const MAX_RULES: usize = 20;
const MAX_CONDS: usize = 10;
const MAX_VALUES: usize = 50;
const ME: &str = "$me";
const MY_DEPT: &str = "$my_dept";
const CREATED_BY: &str = "_created_by";

/// Chuỗi → hằng SQL. SQLite chỉ có một kiểu thoát trong chuỗi: nháy đơn viết đôi.
fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\0', "").replace('\'', "''"))
}

/// Người đang xem, đủ để thay giá trị động.
#[derive(Default)]
pub(crate) struct Viewer {
    pub id: i64,
    pub dept_name: Option<String>,
}

fn supports(ty: &str, op: &str) -> bool {
    match ty {
        "text" | "select" | "multiselect" | "user" => matches!(op, "eq" | "neq" | "in"),
        "checkbox" => op == "eq",
        _ => false,
    }
}

fn values_of(v: &Value) -> Vec<Value> {
    match v {
        Value::Array(a) => a.clone(),
        Value::Null => vec![],
        o => vec![o.clone()],
    }
}

fn truthy(v: &Value) -> bool {
    v.as_bool() == Some(true) || v.as_i64() == Some(1) || v.as_str() == Some("1")
}

/// SQL của MỘT điều kiện trên bí danh `a`. `None` = không đánh giá được.
fn cond_sql(c: &Value, cols: &HashMap<i64, &Col>, v: &Viewer, a: &str) -> Option<String> {
    let colk = c.get("col")?.as_str()?;
    let op = c.get("op")?.as_str()?;
    let values = values_of(c.get("value")?);
    if colk == CREATED_BY {
        if values.len() != 1 || values[0].as_str() != Some(ME) {
            return None;
        }
        return match op {
            "eq" => Some(format!("{a}.created_by IS {}", v.id)),
            "neq" => Some(format!("{a}.created_by IS NOT {}", v.id)),
            _ => None,
        };
    }
    let col = *cols.get(&colk.strip_prefix('c')?.parse::<i64>().ok()?)?;
    if !supports(&col.ty, op) {
        return None;
    }
    let path = format!("'$.{}'", key(col.id));
    if col.ty == "checkbox" {
        if values.len() != 1 {
            return None;
        }
        return Some(format!("COALESCE(json_extract({a}.data, {path}), 0) = {}", truthy(&values[0]) as i64));
    }
    let mut list = vec![];
    for x in &values {
        if col.ty == "user" {
            list.push(match x.as_str() {
                Some(ME) => v.id.to_string(),
                _ => x.as_i64().filter(|i| *i > 0)?.to_string(),
            });
        } else {
            let s = x.as_str()?;
            list.push(quote(match s {
                MY_DEPT => v.dept_name.as_deref().filter(|d| !d.is_empty())?,
                s if s.starts_with('$') || s.is_empty() => return None,
                s => s,
            }));
        }
    }
    if list.is_empty() {
        return None;
    }
    // `json_each` trả một dòng cho giá trị đơn, mỗi phần tử một dòng cho mảng, không dòng nào khi trống.
    let hit = format!("EXISTS (SELECT 1 FROM json_each({a}.data, {path}) WHERE value IN ({}))", list.join(","));
    Some(if op == "neq" { format!("NOT {hit}") } else { hit })
}

/// Điều kiện gộp cho một vai trò. `None` = vai trò này không bị luật nào giới hạn.
pub(crate) fn compile(rules: &Value, cols: &[Col], role: &str, v: &Viewer, a: &str) -> Option<String> {
    if role == "manager" {
        return None;
    }
    let Some(list) = rules.as_array() else { return Some("0".into()) };
    let by: HashMap<i64, &Col> = cols.iter().map(|c| (c.id, c)).collect();
    let mut any: Vec<String> = vec![];
    let mut applies = false;
    for rule in list {
        let Some(roles) = rule.get("roles").and_then(|r| r.as_array()) else { return Some("0".into()) };
        if !roles.iter().any(|r| r.as_str() == Some(role)) {
            continue;
        }
        applies = true;
        let or = rule.get("match").and_then(|m| m.as_str()) == Some("any");
        let conds: Vec<String> = rule
            .get("when")
            .and_then(|w| w.as_array())
            .map(|w| w.iter().map(|c| cond_sql(c, &by, v, a).unwrap_or_else(|| "0".into())).collect())
            .unwrap_or_default();
        if !conds.is_empty() {
            any.push(format!("({})", conds.join(if or { " OR " } else { " AND " })));
        }
    }
    if !applies {
        None
    } else if any.is_empty() {
        Some("0".into())
    } else {
        Some(format!("({})", any.join(" OR ")))
    }
}

/// Luật đang lưu của bảng. `Err` = đọc không được (người gọi phải coi là cấm).
async fn stored(db: &SqlitePool, tid: i64) -> Result<Option<Value>, ()> {
    let row = sqlx::query("SELECT rules FROM tbl_row_rules WHERE table_id = ?").bind(tid).fetch_optional(db).await;
    match row {
        Ok(None) => Ok(None),
        Ok(Some(r)) => r.try_get::<String, _>(0).ok().and_then(|s| serde_json::from_str(&s).ok()).map(Some).ok_or(()),
        Err(e) => {
            tracing::error!("tables: không đọc được luật xem dòng: {e}");
            Err(())
        }
    }
}

async fn viewer(db: &SqlitePool, u: &User) -> Viewer {
    let dept_name = match u.department_id {
        Some(d) => one(db, "SELECT name FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(d)]).await.and_then(|r| r.get("name").and_then(|n| n.as_str()).map(String::from)),
        None => None,
    };
    Viewer { id: u.id, dept_name }
}

/// Mảnh `WHERE` trên bí danh `a` giới hạn dòng người này được thấy. `None` = không giới hạn.
pub(crate) async fn scope(db: &SqlitePool, u: &User, tid: i64, role: &str, a: &str) -> Option<String> {
    if role == "manager" {
        return None;
    }
    match stored(db, tid).await {
        Ok(None) => None,
        Ok(Some(rules)) => compile(&rules, &columns_of(db, tid).await, role, &viewer(db, u).await, a),
        Err(()) => Some("0".into()),
    }
}

/// Như [`scope`] cho một bảng liên kết: người không có vai trò ở bảng đó bị xét như người chỉ xem.
pub(crate) async fn scope_of_table(db: &SqlitePool, u: &User, tid: i64, a: &str) -> Option<String> {
    let role = match super::get_table(db, tid).await {
        Some(t) => role_of(db, u, &t).await.unwrap_or("viewer"),
        None => "viewer",
    };
    scope(db, u, tid, role, a).await
}

/// ` AND (…)` để nối vào câu truy vấn, rỗng khi không giới hạn.
pub(crate) fn and(scope: &Option<String>) -> String {
    scope.as_ref().map_or_else(String::new, |s| format!(" AND {s}"))
}

/// Bản ghi đã lưu có nằm trong phạm vi không.
pub(crate) async fn record_in(db: &SqlitePool, rid: i64, scope: &Option<String>) -> bool {
    match scope {
        None => true,
        Some(s) => super::count(db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE r.id = ? AND {s}"), &[P::I(rid)]).await > 0,
    }
}

/// Dữ liệu SẮP lưu có nằm trong phạm vi không (`scope` phải viết trên bí danh `r`).
pub(crate) async fn data_in(db: &SqlitePool, data: &Data, created_by: Option<i64>, scope: &Option<String>) -> bool {
    match scope {
        None => true,
        Some(s) => {
            super::count(
                db,
                &format!("SELECT COUNT(*) FROM (SELECT ? AS data, ? AS created_by) r WHERE {s}"),
                &[P::S(Value::Object(data.clone()).to_string()), super::pi(created_by)],
            )
            .await
                > 0
        }
    }
}

/// Kiểm và chuẩn hóa luật người quản lý gửi lên.
pub(crate) fn normalize(input: &Value, cols: &[Col]) -> R<Vec<Value>> {
    let Some(list) = input.as_array() else { return super::bd("Danh sách luật không hợp lệ") };
    if list.len() > MAX_RULES {
        return super::bd(format!("Tối đa {MAX_RULES} luật mỗi bảng"));
    }
    let by: HashMap<i64, &Col> = cols.iter().map(|c| (c.id, c)).collect();
    let sample = Viewer { id: 1, dept_name: Some("x".into()) };
    let mut out = vec![];
    for (i, rule) in list.iter().enumerate() {
        let n = i + 1;
        let mut roles: Vec<&str> = vec![];
        for r in values_of(rule.get("roles").unwrap_or(&Value::Null)) {
            match r.as_str() {
                Some("viewer") => roles.push("viewer"),
                Some("editor") => roles.push("editor"),
                _ => return super::bd(format!("Luật {n}: vai trò chỉ nhận \"viewer\" hoặc \"editor\"")),
            }
        }
        roles.sort_unstable();
        roles.dedup();
        if roles.is_empty() {
            return super::bd(format!("Luật {n}: cần chọn vai trò được áp dụng"));
        }
        let when = rule.get("when").and_then(|w| w.as_array()).cloned().unwrap_or_default();
        if when.is_empty() || when.len() > MAX_CONDS {
            return super::bd(format!("Luật {n}: cần từ 1 đến {MAX_CONDS} điều kiện"));
        }
        let mut conds = vec![];
        for c in &when {
            if values_of(c.get("value").unwrap_or(&Value::Null)).len() > MAX_VALUES {
                return super::bd(format!("Luật {n}: tối đa {MAX_VALUES} giá trị mỗi điều kiện"));
            }
            if cond_sql(c, &by, &sample, "r").is_none() {
                return super::bd(format!(
                    "Luật {n}: điều kiện không hợp lệ. Dùng được cột Văn bản, Chọn một, Chọn nhiều, Người dùng, Ô đánh dấu hoặc Người tạo; giá trị động là \"$me\" (người đang xem) và \"$my_dept\" (tên phòng của người đang xem)"
                ));
            }
            conds.push(json!({ "col": c["col"], "op": c["op"], "value": c["value"] }));
        }
        let m = if rule.get("match").and_then(|m| m.as_str()) == Some("any") { "any" } else { "all" };
        out.push(json!({ "roles": roles, "match": m, "when": conds }));
    }
    Ok(out)
}

pub(crate) async fn load(db: &SqlitePool, tid: i64) -> R<Value> {
    match stored(db, tid).await {
        Ok(v) => Ok(v.unwrap_or_else(|| json!([]))),
        Err(()) => super::bd("Không đọc được luật xem dòng của bảng này; hãy lưu lại luật"),
    }
}

/// Luật của bảng có nhắc tới cột này không (để chặn xóa cột, đổi kiểu cột).
pub(crate) async fn uses_column(db: &SqlitePool, tid: i64, cid: i64) -> bool {
    let k = key(cid);
    match stored(db, tid).await {
        Ok(Some(Value::Array(rules))) => rules.iter().any(|r| r["when"].as_array().is_some_and(|w| w.iter().any(|c| c["col"].as_str() == Some(k.as_str())))),
        Ok(_) => false,
        Err(()) => true,
    }
}

/// Bản ghi có thật, người này vào được bảng, nhưng dòng nằm ngoài luật của họ.
pub(crate) async fn blocked(db: &SqlitePool, u: &User, rid: i64) -> bool {
    let Some(rec) = one(db, "SELECT table_id FROM tbl_records WHERE id = ?", &[P::I(rid)]).await else { return false };
    let Some(t) = super::get_table(db, super::vi(&rec, "table_id")).await else { return false };
    let Some(role) = role_of(db, u, &t).await else { return false };
    !record_in(db, rid, &scope(db, u, super::vi(&t, "id"), role, "r").await).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn col(id: i64, ty: &str) -> Col {
        Col { id, name: format!("c{id}"), ty: ty.into(), required: false, is_primary: id == 1, hidden: false, description: None, width: None, options: Default::default(), calc: None }
    }
    fn viewer_in(dept: Option<&str>) -> Viewer {
        Viewer { id: 7, dept_name: dept.map(String::from) }
    }
    fn rules(col: &str, op: &str, value: Value) -> Value {
        json!([{ "roles": ["viewer"], "match": "all", "when": [{ "col": col, "op": op, "value": value }] }])
    }

    #[test]
    fn khong_luat_hoac_vai_tro_khong_bi_nhac_thi_khong_gioi_han() {
        let cols = [col(2, "select")];
        assert_eq!(compile(&json!([]), &cols, "viewer", &viewer_in(None), "r"), None);
        let r = rules("c2", "eq", json!("$my_dept"));
        assert_eq!(compile(&r, &cols, "editor", &viewer_in(Some("A")), "r"), None);
        assert_eq!(compile(&r, &cols, "manager", &viewer_in(Some("A")), "r"), None);
    }

    #[test]
    fn khong_danh_gia_duoc_thi_cam() {
        let cols = [col(2, "select"), col(3, "number")];
        let deny = Some("((0))".to_string());
        // cột đã xóa, kiểu không hỗ trợ, phép lạ, người xem không có phòng
        assert_eq!(compile(&rules("c9", "eq", json!("A")), &cols, "viewer", &viewer_in(None), "r"), deny);
        assert_eq!(compile(&rules("c3", "eq", json!("1")), &cols, "viewer", &viewer_in(None), "r"), deny);
        assert_eq!(compile(&rules("c2", "gt", json!("A")), &cols, "viewer", &viewer_in(None), "r"), deny);
        assert_eq!(compile(&rules("c2", "eq", json!("$my_dept")), &cols, "viewer", &viewer_in(None), "r"), deny);
        assert_eq!(compile(&rules("c2", "neq", json!("$my_dept")), &cols, "viewer", &viewer_in(None), "r"), deny);
        assert_eq!(compile(&json!({ "sai": 1 }), &cols, "viewer", &viewer_in(None), "r"), Some("0".into()));
    }

    #[test]
    fn gia_tri_duoc_boc_nhay() {
        let cols = [col(2, "text")];
        let got = compile(&rules("c2", "eq", json!("$my_dept")), &cols, "viewer", &viewer_in(Some("x') OR 1=1 --")), "t").unwrap();
        assert_eq!(got, "((EXISTS (SELECT 1 FROM json_each(t.data, '$.c2') WHERE value IN ('x'') OR 1=1 --'))))");
    }

    #[test]
    fn luu_luat_tu_choi_cau_hinh_sai() {
        let cols = [col(2, "select"), col(3, "user"), col(4, "number")];
        assert!(normalize(&rules("c2", "eq", json!("$my_dept")), &cols).is_ok());
        assert!(normalize(&rules("c3", "eq", json!("$me")), &cols).is_ok());
        assert!(normalize(&rules("_created_by", "eq", json!("$me")), &cols).is_ok());
        assert!(normalize(&rules("c4", "eq", json!("1")), &cols).is_err());
        assert!(normalize(&rules("c2", "eq", json!("$me")), &cols).is_err());
        assert!(normalize(&rules("c3", "eq", json!("$my_dept")), &cols).is_err());
        assert!(normalize(&json!([{ "roles": ["manager"], "when": [] }]), &cols).is_err());
    }
}
