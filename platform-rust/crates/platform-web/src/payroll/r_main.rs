//! Tuyến chính của Lương: mẫu bảng lương, kỳ lương, dòng, nhập dữ liệu, luồng duyệt, phiếu của tôi, thắc mắc, ứng lương.

use super::formula::{self as F, Col, Cst};
use super::svc::*;
use super::{audit, bad, bad_with, body_of, conflict, forb, fail, id_of, name_of, notf, notify, ok, users_exact, v_bool, v_num, v_str, write_guard, Db, Out, R};
use super::{cfg, src};
use crate::auth::AuthUser;
use crate::meetings::{now_str, today_str};
use crate::tables_svc::{all, insert_id, one, run, vi, vs, P};
use axum::body::Bytes;
use axum::extract::{Extension, Path, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum_extra::extract::CookieJar;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;

fn editable(p: &Value) -> R<()> {
    if vs(p, "status") != "draft" {
        return Err(bad("Kỳ lương không ở trạng thái nháp nên không sửa được. Hãy rút lại hoặc mở lại kỳ lương trước."));
    }
    Ok(())
}
fn to_int(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse::<i64>().ok()).filter(|x| *x != 0)
}
fn s_trunc(v: Option<&Value>, max: usize) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.trim().chars().take(max).collect(),
        Some(o) => o.to_string().trim().chars().take(max).collect(),
    }
}
fn opt(s: String) -> Option<String> {
    if s.is_empty() { None } else { Some(s) }
}
fn is_ym(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7 && b[4] == b'-' && b[..4].iter().all(|c| c.is_ascii_digit()) && (matches!((b[5], b[6]), (b'0', b'1'..=b'9') | (b'1', b'0'..=b'2')))
}
fn ints(v: &Value) -> Vec<i64> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())).or_else(|| x.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64))).collect()).unwrap_or_default()
}

// ═══════════════════════════════ MẪU BẢNG LƯƠNG ═══════════════════════════════
pub async fn templates_list(Extension(db): Db, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    ok(Value::Array(
        all(
            &db.0,
            "SELECT t.id, t.name, t.description, t.created_at, t.updated_at, \
             (SELECT COUNT(*) FROM pr_columns c WHERE c.template_id = t.id AND c.deleted_at IS NULL) AS column_count, \
             (SELECT COUNT(*) FROM pr_constants c WHERE c.template_id = t.id AND c.deleted_at IS NULL) AS constant_count, \
             (SELECT COUNT(*) FROM pr_periods p WHERE p.template_id = t.id AND p.deleted_at IS NULL) AS period_count \
             FROM pr_templates t WHERE t.deleted_at IS NULL ORDER BY t.name",
            &[],
        )
        .await,
    ))
}
fn need_manage(u: &platform_core::User) -> R<()> {
    super::need(u, &[PERM_MANAGE])
}
fn need_read(u: &platform_core::User) -> R<()> {
    super::need(u, &[PERM_MANAGE, PERM_APPROVE, PERM_VIEW_ALL])
}

struct DefIn {
    def: Def,
    col_ids: Vec<Option<i64>>,
    cst_ids: Vec<Option<i64>>,
    cst_null: Vec<bool>,
}
/// Chuẩn hóa định nghĩa cột/hằng số gửi lên.
fn norm_def(b: &Value) -> R<DefIn> {
    let cols = b["columns"].as_array().cloned().unwrap_or_default();
    let consts = b["constants"].as_array().cloned().unwrap_or_default();
    if cols.len() > 80 {
        return Err(bad("Một mẫu tối đa 80 cột"));
    }
    if consts.len() > 40 {
        return Err(bad("Một mẫu tối đa 40 hằng số"));
    }
    let mut def = Def::default();
    let (mut col_ids, mut cst_ids, mut cst_null) = (vec![], vec![], vec![]);
    for c in &cols {
        let source = opt(s_trunc(c.get("source"), 60));
        let source = source.map(|s| if let Some(r) = s.strip_prefix("sum:") { format!("sum:{}", r.to_uppercase()) } else { s });
        let show = match c.get("show_on_slip") { Some(Value::Bool(false)) => false, Some(Value::Number(n)) if n.as_f64() == Some(0.0) => false, Some(Value::String(s)) if s == "0" => false, _ => true };
        col_ids.push(c.get("id").and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).filter(|x| *x != 0));
        def.columns.push(Col {
            code: s_trunc(c.get("code"), 40).to_uppercase(),
            name: s_trunc(c.get("name"), 120),
            kind: opt(s_trunc(c.get("kind"), 10)).unwrap_or_else(|| "money".into()),
            grp: opt(s_trunc(c.get("grp"), 12)).unwrap_or_else(|| "income".into()),
            formula: opt(s_trunc(c.get("formula"), 600)),
            source,
            role: opt(s_trunc(c.get("role"), 20)),
            show_on_slip: if show { 1 } else { 0 },
            note: opt(s_trunc(c.get("note"), 300)),
        });
    }
    for c in &consts {
        let raw = match c.get("value") {
            Some(Value::Null) | None => json!(""),
            Some(v) => json!(match v { Value::String(s) => s.clone(), o => o.to_string() }),
        };
        let pv = parse_number(&raw, "number").ok().flatten();
        cst_ids.push(c.get("id").and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).filter(|x| *x != 0));
        cst_null.push(pv.is_none());
        let code = s_trunc(c.get("code"), 40).to_uppercase();
        let mut name = s_trunc(c.get("name"), 120);
        if name.is_empty() {
            name = code.clone();
        }
        def.constants.push(Cst { code, name, value: pv.unwrap_or(f64::NAN), source: opt(s_trunc(c.get("source"), 60)), note: opt(s_trunc(c.get("note"), 300)) });
    }
    Ok(DefIn { def, col_ids, cst_ids, cst_null })
}
/// Hằng số liên kết cấu hình nhưng để trống giá trị: lấy giá trị cấu hình hiện hành.
async fn fill_linked(db: &SqlitePool, d: &mut DefIn) {
    let res = cfg::resolve(db, &today_str()).await;
    for (i, c) in d.def.constants.iter_mut().enumerate() {
        if let Some(k) = c.source.as_deref().and_then(|s| s.strip_prefix("cfg.")) {
            if d.cst_null[i] || !c.value.is_finite() {
                if let Some(v) = res.value(k) {
                    c.value = v;
                    d.cst_null[i] = false;
                }
            }
        }
    }
}
fn all_errors(def: &Def) -> (F::Compiled, Vec<F::CompileErr>) {
    let compiled = compile_def(def);
    let mut errs = compiled.errors.clone();
    errs.extend(check_extras(def));
    (compiled, errs)
}
fn errs_json(e: &[F::CompileErr]) -> Value {
    Value::Array(e.iter().map(|x| x.to_json()).collect())
}
fn check_def(def: &Def) -> R<F::Compiled> {
    let (compiled, errors) = all_errors(def);
    if !errors.is_empty() {
        return Err(bad_with(errors[0].message.clone(), json!({ "errors": errs_json(&errors) })));
    }
    if def.columns.is_empty() {
        return Err(bad("Mẫu cần ít nhất một cột"));
    }
    Ok(compiled)
}

pub async fn template_create(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let b = body_of(&body);
    let name = v_str(&b, "name", "Tên mẫu", true, 200)?.unwrap_or_default();
    let desc = v_str(&b, "description", "description", false, 2000)?.filter(|s| !s.is_empty());
    let copy_from = v_num(&b, "copy_from", "copy_from", false, None, None, true)?.map(|x| x as i64);
    let preset = v_str(&b, "preset", "preset", false, 40)?.filter(|s| !s.is_empty());
    if let Some(p) = &preset {
        if cfg::preset_by_key(p).is_none() {
            return Err(bad("Mẫu dựng sẵn không hợp lệ"));
        }
    }
    let t = now_str();
    let id = if let Some(pk) = preset {
        let pre = cfg::preset_by_key(&pk).unwrap();
        let d = desc.clone().unwrap_or_else(|| pre.description.to_string());
        cfg::insert_preset(&db.0, &pre, Some(&name), Some(Some(&d)), Some(u.id), &t).await.map_err(crate::tables_svc::de)?
    } else {
        // Kiểm mẫu nguồn trước khi tạo (không để lại mẫu rỗng nếu lỗi)
        let src_tpl = match copy_from {
            Some(cf) => Some(get_template(&db.0, cf).await.ok_or_else(|| notf("Không tìm thấy mẫu nguồn"))?),
            None => None,
        };
        let tid = insert_id(&db.0, "INSERT INTO pr_templates (name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", &[P::S(name.clone()), pn(&desc), P::I(u.id), P::S(t.clone()), P::S(t.clone())]).await?;
        if let Some(s) = src_tpl {
            for c in template_columns(&db.0, vi(&s, "id")).await {
                run(&db.0, "INSERT INTO pr_columns (template_id, code, name, kind, grp, formula, source, role, show_on_slip, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[P::I(tid), P::S(vs(&c, "code")), P::S(vs(&c, "name")), P::S(vs(&c, "kind")), P::S(vs(&c, "grp")), pn(&opt_s(&c, "formula")), pn(&opt_s(&c, "source")), pn(&opt_s(&c, "role")), P::I(vi(&c, "show_on_slip")), pn(&opt_s(&c, "note")), P::I(vi(&c, "sort_order")), P::S(t.clone()), P::S(t.clone())]).await?;
            }
            for c in template_constants(&db.0, vi(&s, "id")).await {
                run(&db.0, "INSERT INTO pr_constants (template_id, code, name, value, source, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[P::I(tid), P::S(vs(&c, "code")), P::S(vs(&c, "name")), P::R(c["value"].as_f64().unwrap_or(0.0)), pn(&opt_s(&c, "source")), pn(&opt_s(&c, "note")), P::I(vi(&c, "sort_order")), P::S(t.clone()), P::S(t.clone())]).await?;
            }
        }
        tid
    };
    audit(&db.0, u.id, "payroll.template.create", "pr_template", Some(id), &format!("Tạo mẫu bảng lương: {name}"), None).await;
    ok(json!({ "id": id }))
}

pub async fn template_validate(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let b = body_of(&body);
    let mut d = norm_def(&b)?;
    fill_linked(&db.0, &mut d).await;
    let (compiled, errors) = all_errors(&d.def);
    let mut sample = Value::Null;
    if errors.is_empty() {
        if let Some(sm) = b.get("sample").and_then(|s| s.as_object()) {
            let mut input = Map::new();
            let mut errs: Vec<String> = vec![];
            for c in &d.def.columns {
                if c.formula.is_some() || c.kind == "text" {
                    continue;
                }
                match parse_cell(c, sm.get(&c.code).unwrap_or(&Value::Null)) {
                    Ok(v) => {
                        input.insert(c.code.clone(), v);
                    }
                    Err(e) => errs.push(e),
                }
            }
            if let Some(e) = errs.first() {
                return Err(bad(e.clone()));
            }
            apply_config_constants(&db.0, &mut d.def, &today_str()).await;
            let comp2 = compile_def(&d.def);
            let (calc, errs2) = F::compute_row(&comp2, &input, d.def.tax_brackets().as_deref());
            let consts: Map<String, Value> = d.def.constants.iter().map(|c| (c.code.clone(), F::num_json(c.value))).collect();
            sample = json!({ "calc": calc, "errors": errs2, "constants": consts });
        }
    }
    ok(json!({ "ok": errors.is_empty() && !d.def.columns.is_empty(), "errors": errs_json(&errors), "order": compiled.order, "sample": sample }))
}

pub async fn template_get(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need_manage(&u)?;
    let id = id_of(&id)?;
    let mut t = get_template(&db.0, id).await.ok_or_else(|| notf("Không tìm thấy mẫu bảng lương"))?;
    let columns = template_columns(&db.0, id).await;
    let constants: Vec<Value> = template_constants(&db.0, id).await.into_iter().map(|mut c| { c["value"] = F::num_json(c["value"].as_f64().unwrap_or(0.0)); c }).collect();
    let def = Def { columns: columns.iter().map(col_from_value).collect(), constants: constants.iter().map(cst_from_value).collect(), ..Default::default() };
    let (_, errors) = all_errors(&def);
    let cur = cfg::resolve(&db.0, &today_str()).await;
    t["columns"] = json!(columns);
    t["constants"] = json!(constants);
    t["errors"] = errs_json(&errors);
    t["config_values"] = cur.to_json()["values"].clone();
    ok(t)
}

pub async fn template_put(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let tpl = get_template(&db.0, id).await.ok_or_else(|| notf("Không tìm thấy mẫu bảng lương"))?;
    let b = body_of(&body);
    let name = v_str(&b, "name", "Tên mẫu", true, 200)?.unwrap_or_default();
    let desc = v_str(&b, "description", "description", false, 2000)?.filter(|s| !s.is_empty());
    let mut d = norm_def(&b)?;
    fill_linked(&db.0, &mut d).await;
    check_def(&d.def)?;
    let t = now_str();
    run(&db.0, "UPDATE pr_templates SET name = ?, description = ?, updated_at = ? WHERE id = ?", &[P::S(name.clone()), pn(&desc), P::S(t.clone()), P::I(id)]).await?;
    let mut keep_cols: Vec<i64> = vec![];
    for (i, c) in d.def.columns.iter().enumerate() {
        let ex = match d.col_ids[i] {
            Some(cid) => one(&db.0, "SELECT id FROM pr_columns WHERE id = ? AND template_id = ? AND deleted_at IS NULL", &[P::I(cid), P::I(id)]).await,
            None => None,
        };
        let ps = |tail: Vec<P>| {
            let mut v = vec![P::S(c.code.clone()), P::S(c.name.clone()), P::S(c.kind.clone()), P::S(c.grp.clone()), pn(&c.formula), pn(&c.source), pn(&c.role), P::I(c.show_on_slip), pn(&c.note), P::I(i as i64), P::S(t.clone())];
            v.extend(tail);
            v
        };
        if let Some(ex) = ex {
            run(&db.0, "UPDATE pr_columns SET code = ?, name = ?, kind = ?, grp = ?, formula = ?, source = ?, role = ?, show_on_slip = ?, note = ?, sort_order = ?, updated_at = ? WHERE id = ?", &ps(vec![P::I(vi(&ex, "id"))])).await?;
            keep_cols.push(vi(&ex, "id"));
        } else {
            let nid = insert_id(&db.0, "INSERT INTO pr_columns (code, name, kind, grp, formula, source, role, show_on_slip, note, sort_order, updated_at, template_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", &ps(vec![P::I(id), P::S(t.clone())])).await?;
            keep_cols.push(nid);
        }
    }
    for o in all(&db.0, "SELECT id FROM pr_columns WHERE template_id = ? AND deleted_at IS NULL", &[P::I(id)]).await {
        if !keep_cols.contains(&vi(&o, "id")) {
            run(&db.0, "UPDATE pr_columns SET deleted_at = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::S(t.clone()), P::I(vi(&o, "id"))]).await?;
        }
    }
    let mut keep_c: Vec<i64> = vec![];
    for (i, c) in d.def.constants.iter().enumerate() {
        let ex = match d.cst_ids[i] {
            Some(cid) => one(&db.0, "SELECT id FROM pr_constants WHERE id = ? AND template_id = ? AND deleted_at IS NULL", &[P::I(cid), P::I(id)]).await,
            None => None,
        };
        let val = if c.value.is_finite() { P::R(c.value) } else { P::N };
        let ps = |tail: Vec<P>| {
            let mut v = vec![P::S(c.code.clone()), P::S(c.name.clone()), val.clone(), pn(&c.source), pn(&c.note), P::I(i as i64), P::S(t.clone())];
            v.extend(tail);
            v
        };
        if let Some(ex) = ex {
            run(&db.0, "UPDATE pr_constants SET code = ?, name = ?, value = ?, source = ?, note = ?, sort_order = ?, updated_at = ? WHERE id = ?", &ps(vec![P::I(vi(&ex, "id"))])).await?;
            keep_c.push(vi(&ex, "id"));
        } else {
            let nid = insert_id(&db.0, "INSERT INTO pr_constants (code, name, value, source, note, sort_order, updated_at, template_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", &ps(vec![P::I(id), P::S(t.clone())])).await?;
            keep_c.push(nid);
        }
    }
    for o in all(&db.0, "SELECT id FROM pr_constants WHERE template_id = ? AND deleted_at IS NULL", &[P::I(id)]).await {
        if !keep_c.contains(&vi(&o, "id")) {
            run(&db.0, "UPDATE pr_constants SET deleted_at = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::S(t.clone()), P::I(vi(&o, "id"))]).await?;
        }
    }
    let _ = tpl;
    audit(&db.0, u.id, "payroll.template.update", "pr_template", Some(id), &format!("Cập nhật mẫu bảng lương: {name}"), Some(json!({ "columns": d.def.columns.len(), "constants": d.def.constants.len() }))).await;
    ok(json!({ "ok": true }))
}

pub async fn template_delete(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let tpl = get_template(&db.0, id).await.ok_or_else(|| notf("Không tìm thấy mẫu bảng lương"))?;
    run(&db.0, "UPDATE pr_templates SET deleted_at = ? WHERE id = ?", &[P::S(now_str()), P::I(id)]).await?;
    audit(&db.0, u.id, "payroll.template.delete", "pr_template", Some(id), &format!("Xóa mẫu bảng lương: {}", vs(&tpl, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ═══════════════════════════════ KỲ LƯƠNG ═══════════════════════════════
async fn check_sources(db: &SqlitePool, ids: &Value, self_id: Option<i64>) -> R<Vec<i64>> {
    let mut list: Vec<i64> = vec![];
    for x in ints(ids) {
        if x != 0 && !list.contains(&x) {
            list.push(x);
        }
    }
    if list.is_empty() {
        return Err(bad("Kỳ tổng hợp cần chọn ít nhất một kỳ nguồn đã duyệt"));
    }
    if list.len() > 60 {
        return Err(bad("Tối đa 60 kỳ nguồn"));
    }
    for sid in &list {
        if Some(*sid) == self_id {
            return Err(bad("Không chọn chính kỳ này làm kỳ nguồn"));
        }
        let sp = one(db, "SELECT id, name, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL", &[P::I(*sid)]).await.ok_or_else(|| notf(format!("Không tìm thấy kỳ nguồn #{sid}")))?;
        if !["approved", "sent"].contains(&vs(&sp, "status").as_str()) {
            return Err(bad(format!("Kỳ nguồn \"{}\" chưa được duyệt", vs(&sp, "name"))));
        }
    }
    Ok(list)
}
async fn source_people(db: &SqlitePool, ids: &[i64]) -> Vec<i64> {
    if ids.is_empty() {
        return vec![];
    }
    let sql = format!("SELECT DISTINCT user_id FROM pr_rows WHERE deleted_at IS NULL AND period_id IN ({})", vec!["?"; ids.len()].join(","));
    all(db, &sql, &ids.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await.iter().map(|r| vi(r, "user_id")).collect()
}

pub async fn periods_list(Extension(db): Db, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    need_read(&u)?;
    let mut w = vec!["p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(y) = to_int(&q, "year") {
        w.push("p.year = ?".into());
        ps.push(P::I(y));
    }
    if let Some(s) = q.get("status").filter(|s| !status_label(s).is_empty()) {
        w.push("p.status = ?".into());
        ps.push(P::S(s.clone()));
    }
    if let Some(k) = q.get("kind").filter(|k| *k == "monthly" || *k == "summary") {
        w.push("COALESCE(p.kind, 'monthly') = ?".into());
        ps.push(P::S(k.clone()));
    }
    let sql = format!(
        "SELECT p.id, p.name, p.month, p.year, p.status, p.note, p.template_id, t.name AS template_name, COALESCE(p.kind, 'monthly') AS kind, \
         p.created_at, p.submitted_at, p.approved_at, p.sent_at, p.due_at, u.full_name AS created_by_name, \
         (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL) AS row_count, \
         (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL AND r.errors IS NOT NULL) AS error_count, \
         (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL AND r.warnings IS NOT NULL) AS missing_count \
         FROM pr_periods p LEFT JOIN pr_templates t ON t.id = p.template_id LEFT JOIN users u ON u.id = p.created_by \
         WHERE {} ORDER BY p.year DESC, p.month DESC, p.id DESC LIMIT 500",
        w.join(" AND ")
    );
    ok(Value::Array(all(&db.0, &sql, &ps).await))
}

pub async fn period_create(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let b = body_of(&body);
    let template_id = v_num(&b, "template_id", "Mẫu bảng lương", true, None, None, true)?.unwrap() as i64;
    let month = v_num(&b, "month", "Tháng", true, Some(1.0), Some(12.0), true)?.unwrap() as i64;
    let year = v_num(&b, "year", "Năm", true, Some(2000.0), Some(2100.0), true)?.unwrap() as i64;
    let name_in = v_str(&b, "name", "name", false, 200)?.filter(|s| !s.is_empty());
    let note = v_str(&b, "note", "note", false, 2000)?.filter(|s| !s.is_empty());
    let add_all = v_bool(&b, "add_all", false, "add_all")?.unwrap_or(false);
    let kind = match b.get("kind") {
        None | Some(Value::Null) => "monthly".to_string(),
        Some(Value::String(s)) if s.is_empty() => "monthly".to_string(),
        Some(Value::String(s)) if s == "monthly" || s == "summary" => s.clone(),
        _ => return Err(bad("kind không hợp lệ")),
    };
    if let Some(sv) = b.get("source_ids") {
        if !sv.is_null() && !sv.is_array() {
            return Err(bad("source_ids phải là danh sách"));
        }
    }
    let tpl = get_template(&db.0, template_id).await.ok_or_else(|| notf("Không tìm thấy mẫu bảng lương"))?;
    let mut def = snapshot_template(&db.0, template_id).await;
    apply_config_constants(&db.0, &mut def, &format!("{year}-{month:02}-01")).await;
    let compiled = check_def(&def)?;
    let src_ids = if kind == "summary" { check_sources(&db.0, &b["source_ids"], None).await? } else { vec![] };
    let name = name_in.unwrap_or_else(|| if kind == "summary" { format!("Bảng tổng hợp tháng {month:02}/{year}") } else { format!("Bảng lương tháng {month:02}/{year}") });
    if one(&db.0, "SELECT 1 AS x FROM pr_periods WHERE deleted_at IS NULL AND month = ? AND year = ? AND name = ?", &[P::I(month), P::I(year), P::S(name.clone())]).await.is_some() {
        return Err(conflict("Đã có kỳ lương cùng tên trong tháng này. Hãy đặt tên khác (VD: \"Thu nhập tăng thêm tháng …\")."));
    }
    let t = now_str();
    let pid = insert_id(
        &db.0,
        "INSERT INTO pr_periods (template_id, name, month, year, status, note, kind, sources_json, def_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(template_id), P::S(name.clone()), P::I(month), P::I(year), pn(&note), P::S(kind.clone()), if kind == "summary" { P::S(json!(src_ids).to_string()) } else { P::N }, P::S(def.to_json().to_string()), P::I(u.id), P::S(t.clone()), P::S(t.clone())],
    )
    .await?;
    let mut added = 0;
    if add_all {
        let p = get_period(&db.0, pid).await.ok_or_else(|| notf("Không tìm thấy kỳ lương"))?;
        let ids = if kind == "summary" { source_people(&db.0, &src_ids).await } else { active_staff_ids(&db.0).await };
        added = add_rows(&db.0, &p, &ids, &compiled, def.tax_brackets().as_deref()).await?;
    }
    let txt = format!("lập {} theo mẫu \"{}\"{}", if kind == "summary" { format!("kỳ tổng hợp từ {} kỳ nguồn", src_ids.len()) } else { "kỳ lương".to_string() }, vs(&tpl, "name"), if added > 0 { format!(", thêm {added} người") } else { String::new() });
    log(&db.0, pid, u.id, "create", &txt).await;
    audit(&db.0, u.id, "payroll.period.create", "pr_period", Some(pid), &format!("Lập kỳ lương: {name}"), Some(json!({ "template_id": template_id, "rows": added, "kind": kind }))).await;
    let mut sync = Value::Null;
    if added > 0 && def.has_sources() {
        let p = get_period(&db.0, pid).await.ok_or_else(|| notf("Không tìm thấy kỳ lương"))?;
        sync = match src::sync_period(&db.0, &p, &u, &u.username).await {
            Ok(r) => {
                log(&db.0, pid, u.id, "sync", "lấy dữ liệu nguồn khi lập kỳ").await;
                r.to_json()
            }
            Err(_) => json!({ "error": "Không lấy được dữ liệu nguồn" }),
        };
    }
    ok(json!({ "id": pid, "added": added, "sync": sync }))
}

pub async fn period_get(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need_read(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let def = def_of(&p);
    let rows = period_rows(&db.0, id).await;
    let logs = all(&db.0, "SELECT l.*, u.full_name AS user_name FROM pr_logs l LEFT JOIN users u ON u.id = l.user_id WHERE l.period_id = ? ORDER BY l.id DESC LIMIT 200", &[P::I(id)]).await;
    audit(&db.0, u.id, "payroll.period.view", "pr_period", Some(id), &format!("Xem bảng lương: {}", vs(&p, "name")), None).await;
    let sids = source_ids(&p);
    let sources_list = if sids.is_empty() {
        vec![]
    } else {
        all(&db.0, &format!("SELECT id, name, month, year, status FROM pr_periods WHERE deleted_at IS NULL AND id IN ({})", vec!["?"; sids.len()].join(",")), &sids.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await
    };
    let status = vs(&p, "status");
    let acks = if status == "sent" {
        one(&db.0, "SELECT COUNT(v.viewed_at) AS viewed, COUNT(v.confirmed_at) AS confirmed FROM pr_rows r LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id WHERE r.period_id = ? AND r.deleted_at IS NULL", &[P::I(id)]).await.unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    let mut labels = Map::new();
    for c in def.columns.iter().filter(|c| c.source.is_some()) {
        labels.insert(c.code.clone(), json!(src::label_of(&db.0, c.source.as_deref().unwrap()).await));
    }
    let roles: Map<String, Value> = ROLES.iter().map(|(k, _)| (k.to_string(), json!(role_code(&def, k)))).collect();
    let n = |k: &str| name_of(&db.0, p.get(k).and_then(|x| x.as_i64()));
    let period = json!({
        "id": p["id"], "name": p["name"], "month": p["month"], "year": p["year"], "status": p["status"], "note": p["note"], "template_id": p["template_id"], "template_name": p["template_name"],
        "kind": kind_of(&p), "created_at": p["created_at"], "created_by_name": n("created_by").await, "submitted_at": p["submitted_at"], "submitted_by_name": n("submitted_by").await,
        "due_at": p["due_at"], "approved_at": p["approved_at"], "approved_by_name": n("approved_by").await, "approve_note": p["approve_note"], "sent_at": p["sent_at"], "sent_by_name": n("sent_by").await,
    });
    let (m, a) = (can_manage(&u), can_approve(&u));
    let can = json!({
        "edit": m && status == "draft", "submit": m && status == "draft", "withdraw": m && status == "pending", "approve": a && status == "pending", "return": a && status == "pending",
        "send": (m || a) && status == "approved", "reopen": (m || a) && (status == "approved" || status == "sent"), "remove": m && status == "draft", "sync": m && status == "draft",
        "bank": m && (status == "approved" || status == "sent"), "acks": status == "sent", "remind": m && status == "sent",
    });
    ok(json!({
        "sources": sources_list, "sync": sync_info(&p), "acks": acks, "has_sources": def.has_sources(), "source_labels": labels, "roles": roles, "period": period,
        "def": def.to_json(), "rows": rows.iter().map(|r| r.to_json()).collect::<Vec<_>>(), "totals": totals(&def, &rows), "logs": logs, "can": can,
    }))
}

pub async fn period_put(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let b = body_of(&body);
    let name = if b.get("name").is_some() { v_str(&b, "name", "Tên kỳ lương", true, 200)? } else { None };
    let note = v_str(&b, "note", "note", false, 2000)?;
    let t = now_str();
    if let Some(n) = &name {
        run(&db.0, "UPDATE pr_periods SET name = ?, updated_at = ? WHERE id = ?", &[P::S(n.clone()), P::S(t.clone()), P::I(id)]).await?;
    }
    if let Some(n) = &note {
        run(&db.0, "UPDATE pr_periods SET note = ?, updated_at = ? WHERE id = ?", &[P::S(n.clone()), P::S(t.clone()), P::I(id)]).await?;
    }
    log(&db.0, id, u.id, "update", "cập nhật thông tin kỳ lương").await;
    audit(&db.0, u.id, "payroll.period.update", "pr_period", Some(id), &format!("Cập nhật kỳ lương: {}", name.unwrap_or_else(|| vs(&p, "name"))), None).await;
    ok(json!({ "ok": true }))
}

pub async fn period_delete(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    run(&db.0, "UPDATE pr_periods SET deleted_at = ? WHERE id = ?", &[P::S(now_str()), P::I(id)]).await?;
    run(&db.0, "UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ?", &[P::I(id)]).await?;
    log(&db.0, id, u.id, "delete", "xóa kỳ lương").await;
    audit(&db.0, u.id, "payroll.period.delete", "pr_period", Some(id), &format!("Xóa kỳ lương: {}", vs(&p, "name")), None).await;
    ok(json!({ "ok": true }))
}

pub async fn period_refresh(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let tpl = get_template(&db.0, vi(&p, "template_id")).await.ok_or_else(|| notf("Mẫu bảng lương gốc đã bị xóa"))?;
    let mut def = snapshot_template(&db.0, vi(&tpl, "id")).await;
    apply_config_constants(&db.0, &mut def, &period_date(&p)).await;
    check_def(&def)?;
    run(&db.0, "UPDATE pr_periods SET def_json = ?, updated_at = ? WHERE id = ?", &[P::S(def.to_json().to_string()), P::S(now_str()), P::I(id)]).await?;
    let p2 = load_period(&db.0, id).await?;
    recompute_all(&db.0, &p2).await?;
    log(&db.0, id, u.id, "refresh", &format!("cập nhật cột và hằng số theo mẫu \"{}\"", vs(&tpl, "name"))).await;
    audit(&db.0, u.id, "payroll.period.refresh", "pr_period", Some(id), &format!("Cập nhật kỳ lương theo mẫu: {}", vs(&p, "name")), None).await;
    let mut sync = Value::Null;
    if def.has_sources() {
        let p3 = load_period(&db.0, id).await?;
        sync = match src::sync_period(&db.0, &p3, &u, &u.username).await {
            Ok(r) => r.to_json(),
            Err(_) => json!({ "error": "Không lấy được dữ liệu nguồn" }),
        };
    }
    ok(json!({ "ok": true, "sync": sync }))
}

pub async fn period_constants(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let mut def = def_of(&p);
    let b = body_of(&body);
    let values = b.get("values").and_then(|v| v.as_object()).cloned().unwrap_or_default();
    let mut changed = 0;
    for c in def.constants.iter_mut() {
        let Some(v) = values.get(&c.code) else { continue };
        let raw = match v {
            Value::Null => json!(""),
            Value::String(s) => json!(s),
            o => json!(o.to_string()),
        };
        match parse_number(&raw, "number") {
            Ok(Some(x)) => {
                if x != c.value {
                    c.value = x;
                    changed += 1;
                }
            }
            _ => return Err(bad(format!("Hằng số {}: cần nhập số", c.name))),
        }
    }
    if changed > 0 {
        check_def(&def)?;
        run(&db.0, "UPDATE pr_periods SET def_json = ?, updated_at = ? WHERE id = ?", &[P::S(def.to_json().to_string()), P::S(now_str()), P::I(id)]).await?;
        let p2 = load_period(&db.0, id).await?;
        recompute_all(&db.0, &p2).await?;
        log(&db.0, id, u.id, "constants", &format!("sửa {changed} hằng số của kỳ lương")).await;
        audit(&db.0, u.id, "payroll.period.constants", "pr_period", Some(id), &format!("Sửa hằng số kỳ lương: {}", vs(&p, "name")), Some(json!({ "changed": changed }))).await;
    }
    ok(json!({ "ok": true, "changed": changed }))
}

// ---- Người trong bảng lương
pub async fn rows_add(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let b = body_of(&body);
    let ids: Vec<i64> = if matches!(b.get("all"), Some(v) if !v.is_null() && v != &json!(false) && v != &json!(0) && v != &json!("")) { active_staff_ids(&db.0).await } else { ints(&b["user_ids"]) };
    if ids.is_empty() {
        return Err(bad("Chưa chọn người"));
    }
    let def = def_of(&p);
    let compiled = compile_def(&def);
    let tax = env_of(&db.0, &p, &def).await;
    let added = add_rows(&db.0, &p, &ids, &compiled, tax.as_deref()).await?;
    let mut sync = Value::Null;
    if added > 0 {
        log(&db.0, id, u.id, "rows.add", &format!("thêm {added} người vào bảng lương")).await;
        audit(&db.0, u.id, "payroll.period.rows_add", "pr_period", Some(id), &format!("Thêm {added} người vào {}", vs(&p, "name")), None).await;
        if def.has_sources() {
            let p2 = load_period(&db.0, id).await?;
            sync = match src::sync_period(&db.0, &p2, &u, &u.username).await {
                Ok(r) => r.to_json(),
                Err(_) => json!({ "error": "Không lấy được dữ liệu nguồn" }),
            };
        }
    }
    ok(json!({ "added": added, "sync": sync }))
}

async fn load_row(db: &SqlitePool, pid: i64, rid: i64) -> R<Value> {
    one(db, "SELECT * FROM pr_rows WHERE id = ? AND period_id = ? AND deleted_at IS NULL", &[P::I(rid), P::I(pid)]).await.ok_or_else(|| notf("Không tìm thấy dòng trong bảng lương"))
}

pub async fn row_delete(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path((id, rid)): Path<(String, String)>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let (id, rid) = (id_of(&id)?, id_of(&rid)?);
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let row = load_row(&db.0, id, rid).await?;
    run(&db.0, "UPDATE pr_rows SET deleted_at = ? WHERE id = ?", &[P::S(now_str()), P::I(rid)]).await?;
    run(&db.0, "UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ? AND user_id = ?", &[P::I(id), P::I(vi(&row, "user_id"))]).await?;
    log(&db.0, id, u.id, "rows.remove", &format!("bỏ {} khỏi bảng lương", vs(&row, "full_name"))).await;
    audit(&db.0, u.id, "payroll.period.rows_remove", "pr_period", Some(id), &format!("Bỏ {} khỏi {}", vs(&row, "full_name"), vs(&p, "name")), Some(json!({ "row_id": rid }))).await;
    ok(json!({ "ok": true }))
}

/// Sửa một ô (cột nhập tay). Nhật ký chỉ ghi "đã sửa ô X của Y", không ghi giá trị.
pub async fn row_put(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path((id, rid)): Path<(String, String)>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let (id, rid) = (id_of(&id)?, id_of(&rid)?);
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let row = load_row(&db.0, id, rid).await?;
    let def = def_of(&p);
    let b = body_of(&body);
    let code = match b.get("code") { Some(Value::String(s)) => s.to_uppercase(), Some(Value::Null) | None => String::new(), Some(o) => o.to_string().to_uppercase() };
    let col = def.col(&code).ok_or_else(|| notf("Không có cột này trong bảng lương"))?.clone();
    if col.formula.is_some() {
        return Err(bad(format!("Cột \"{}\" tính theo công thức, không nhập tay", col.name)));
    }
    let pv = parse_cell(&col, b.get("value").unwrap_or(&Value::Null)).map_err(bad)?;
    let mut data = parse_obj(row["data"].as_str());
    let before = data.get(&col.code).cloned().unwrap_or(Value::Null);
    if before != pv {
        data.insert(col.code.clone(), pv.clone());
        let compiled = compile_def(&def);
        let tax = env_of(&db.0, &p, &def).await;
        recompute_row(&db.0, &compiled, rid, &data, tax.as_deref()).await?;
        if col.source.is_some() {
            let mut w = parse_obj(row["warnings"].as_str());
            if w.contains_key(&col.code) && !pv.is_null() {
                w.remove(&col.code);
                run(&db.0, "UPDATE pr_rows SET warnings = ? WHERE id = ?", &[if w.is_empty() { P::N } else { P::S(Value::Object(w).to_string()) }, P::I(rid)]).await?;
            }
        }
        let text = format!("sửa ô {} của {}", col.name, vs(&row, "full_name"));
        let last = one(&db.0, "SELECT id, user_id, action, text FROM pr_logs WHERE period_id = ? ORDER BY id DESC LIMIT 1", &[P::I(id)]).await;
        match last {
            Some(l) if vi(&l, "user_id") == u.id && vs(&l, "action") == "cell" && vs(&l, "text") == text => {
                run(&db.0, "UPDATE pr_logs SET created_at = ? WHERE id = ?", &[P::S(now_str()), P::I(vi(&l, "id"))]).await?;
            }
            _ => log(&db.0, id, u.id, "cell", &text).await,
        }
        audit(&db.0, u.id, "payroll.period.cell", "pr_period", Some(id), &format!("Sửa ô {} của {}, {}", col.name, vs(&row, "full_name"), vs(&p, "name")), Some(json!({ "row_id": rid, "code": col.code }))).await;
    }
    let rows = period_rows(&db.0, id).await;
    ok(json!({ "row": rows.iter().find(|r| r.id == rid).map(|r| r.to_json()), "totals": totals(&def, &rows) }))
}

// ---- Nhập dữ liệu dán từ Excel / CSV
pub async fn import_preview(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let b = body_of(&body);
    ok(analyze_import(&db.0, &p, &b["text"]).await?.to_json())
}
pub async fn import_do(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let b = body_of(&body);
    let a = analyze_import(&db.0, &p, &b["text"]).await?;
    let valid: Vec<&ImportRow> = a.rows.iter().filter(|x| x.errors.is_empty()).collect();
    if valid.is_empty() {
        return Err(bad("Không có dòng hợp lệ để nhập"));
    }
    let def = def_of(&p);
    let compiled = compile_def(&def);
    let tax = env_of(&db.0, &p, &def).await;
    let new_ids: Vec<i64> = valid.iter().filter(|x| !x.in_period).filter_map(|x| x.user_id).collect();
    let added = add_rows(&db.0, &p, &new_ids, &compiled, tax.as_deref()).await?;
    for v in &valid {
        let Some(uid) = v.user_id else { continue };
        let Some(row) = one(&db.0, "SELECT id, data, warnings FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(id), P::I(uid)]).await else { continue };
        let mut data = parse_obj(row["data"].as_str());
        for (k, val) in &v.values {
            data.insert(k.clone(), val.clone());
        }
        recompute_row(&db.0, &compiled, vi(&row, "id"), &data, tax.as_deref()).await?;
        let mut w = parse_obj(row["warnings"].as_str());
        let before = w.len();
        for (code, val) in &v.values {
            if w.contains_key(code) && !val.is_null() {
                w.remove(code);
            }
        }
        if w.len() != before {
            run(&db.0, "UPDATE pr_rows SET warnings = ? WHERE id = ?", &[if w.is_empty() { P::N } else { P::S(Value::Object(w).to_string()) }, P::I(vi(&row, "id"))]).await?;
        }
    }
    let invalid = a.invalid();
    let txt = format!("nhập dữ liệu {} dòng, {} cột{}{}", valid.len(), a.columns.len(), if added > 0 { format!(", thêm mới {added} người") } else { String::new() }, if invalid > 0 { format!(", bỏ qua {invalid} dòng lỗi") } else { String::new() });
    log(&db.0, id, u.id, "import", &txt).await;
    audit(&db.0, u.id, "payroll.period.import", "pr_period", Some(id), &format!("Nhập dữ liệu bảng lương: {}", vs(&p, "name")), Some(json!({ "rows": valid.len(), "columns": a.columns, "added": added, "skipped": invalid }))).await;
    ok(json!({ "imported": valid.len(), "added": added, "skipped": invalid }))
}

// ---- Xuất CSV (xlsx chuyển Node sau khi đã kiểm quyền)
fn csv_cell(v: &str) -> String {
    let mut s = v.to_string();
    let starts = s.starts_with(['=', '+', '-', '@', '\t', '\r']);
    let pure_num = {
        let t = s.strip_prefix('-').unwrap_or(&s);
        let mut parts = t.splitn(2, ['.', ',']);
        let a = parts.next().unwrap_or("");
        let b = parts.next();
        !a.is_empty() && a.bytes().all(|c| c.is_ascii_digit()) && b.map_or(true, |x| !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit()))
    };
    if starts && !pure_num {
        s = format!("'{s}");
    }
    if s.contains(['"', '\n', '\r', ';', ',']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}
fn cell_text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_f64().map_or(n.to_string(), |f| formula_num_text(f)),
        o => o.to_string(),
    }
}
fn formula_num_text(f: f64) -> String {
    if f.fract() == 0.0 && f.abs() < 1e15 { format!("{}", f as i64) } else { format!("{f}") }
}
fn want_xlsx(q: &HashMap<String, String>) -> bool {
    q.get("format").is_some_and(|f| f == "xlsx") || q.get("as").is_some_and(|f| f == "xlsx")
}

pub async fn period_export(Extension(db): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q, req: Request) -> Out {
    need_read(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let def = def_of(&p);
    let rows = period_rows(&db.0, id).await;
    let input_only = q.get("kind").is_some_and(|k| k == "input");
    let cols: Vec<&Col> = def.columns.iter().filter(|c| !input_only || c.formula.is_none()).collect();
    if want_xlsx(&q) {
        // Tệp .xlsx do Node dựng (và tự ghi nhật ký); Rust đã kiểm quyền ở trên.
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    audit(&db.0, u.id, "payroll.period.export", "pr_period", Some(id), &format!("Xuất {} CSV: {}", if input_only { "tệp mẫu nhập" } else { "bảng lương" }, vs(&p, "name")), None).await;
    let mut lines: Vec<Vec<String>> = vec![];
    let mut head: Vec<String> = vec![];
    if !input_only {
        head.push("STT".into());
    }
    head.extend(["Tên đăng nhập".into(), "Họ và tên".into(), "Phòng".into()]);
    head.extend(cols.iter().map(|c| c.name.clone()));
    lines.push(head);
    let mut i = 0;
    for r in &rows {
        i += 1;
        let mut l: Vec<String> = vec![];
        if !input_only {
            l.push(i.to_string());
        }
        l.extend([cell_text(&r.username), r.full_name.clone(), cell_text(&r.department_name)]);
        l.extend(cols.iter().map(|c| cell_text(&value_of(&def, r, &c.code))));
        lines.push(l);
    }
    if !input_only {
        let tot = totals(&def, &rows);
        let mut push = |label: String, sums: &Value| {
            let mut l: Vec<String> = vec![String::new(), String::new(), label, String::new()];
            l.extend(cols.iter().map(|c| cell_text(sums.get(&c.code).unwrap_or(&Value::Null))));
            lines.push(l);
        };
        for d in tot["departments"].as_array().cloned().unwrap_or_default() {
            push(format!("Cộng {} ({} người)", vs(&d, "department_name"), vi(&d, "count")), &d["sums"]);
        }
        push(format!("Tổng cộng toàn Ban ({} người)", vi(&tot["all"], "count")), &tot["all"]["sums"]);
    }
    let mut out = String::from('\u{feff}');
    out.push_str(&lines.iter().map(|l| l.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(",")).collect::<Vec<_>>().join("\r\n"));
    let fname = format!("{}bang-luong-{}-{:02}-ky-{}.csv", if input_only { "mau-nhap-" } else { "" }, vi(&p, "year"), vi(&p, "month"), id);
    Ok(([(header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", pct_encode(&fname)))], out).into_response())
}
pub(crate) fn pct_encode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

// ---- Luồng duyệt
async fn set_status(db: &SqlitePool, id: i64, sets: &str, mut ps: Vec<P>) -> R<()> {
    ps.push(P::S(now_str()));
    ps.push(P::I(id));
    run(db, &format!("UPDATE pr_periods SET {sets}, updated_at = ? WHERE id = ?"), &ps).await?;
    Ok(())
}
pub async fn period_submit(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    editable(&p)?;
    let n = crate::tables_svc::count(&db.0, "SELECT COUNT(*) FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(id)]).await;
    if n == 0 {
        return Err(bad("Bảng lương chưa có người nào"));
    }
    let nb = crate::tables_svc::count(&db.0, "SELECT COUNT(*) FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL AND errors IS NOT NULL", &[P::I(id)]).await;
    if nb > 0 {
        return Err(bad(format!("Còn {nb} dòng có ô tính lỗi (VD chia cho 0). Hãy sửa trước khi trình duyệt.")));
    }
    // Hạn xử lý cho người duyệt. Cài ở `payroll.approve_sla_hours` (số giờ LÀM VIỆC);
    // không đặt ⇒ không có hạn, giữ nguyên nếp cũ. Dùng chung cách tính với Đề xuất.
    let gio = super::svc::setting(&db.0, "payroll.approve_sla_hours")
        .await
        .and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok())))
        .filter(|h| h.is_finite() && *h > 0.0);
    let t = now_str();
    let due = match gio {
        Some(h) => crate::requests::add_working_hours(&db.0, &t, h).await,
        None => None,
    };
    set_status(&db.0, id, "status = 'pending', submitted_by = ?, submitted_at = ?, due_at = ?, sla_reminded_at = NULL", vec![P::I(u.id), P::S(t), pn(&due)]).await?;
    log(&db.0, id, u.id, "submit", "trình duyệt bảng lương").await;
    audit(&db.0, u.id, "payroll.period.submit", "pr_period", Some(id), &format!("Trình duyệt bảng lương: {}", vs(&p, "name")), None).await;
    let to = users_exact(&db.0, PERM_APPROVE).await;
    notify(&db.0, &to, "payroll.pending", &format!("Bảng lương chờ duyệt: {}", vs(&p, "name")), Some(&format!("{} trình duyệt bảng lương tháng {}", name_of(&db.0, Some(u.id)).await, month_label(&p))), &format!("/payroll/periods/{id}"), "pr_period", id, u.id).await;
    ok(json!({ "ok": true }))
}
pub async fn period_withdraw(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "pending" {
        return Err(bad("Chỉ rút lại được bảng lương đang chờ duyệt"));
    }
    set_status(&db.0, id, "status = 'draft', due_at = NULL, sla_reminded_at = NULL", vec![]).await?;
    log(&db.0, id, u.id, "withdraw", "rút lại để chỉnh sửa").await;
    audit(&db.0, u.id, "payroll.period.withdraw", "pr_period", Some(id), &format!("Rút lại bảng lương: {}", vs(&p, "name")), None).await;
    ok(json!({ "ok": true }))
}
pub async fn period_approve(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    super::need(&u, &[PERM_APPROVE])?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "pending" {
        return Err(bad("Bảng lương không ở trạng thái chờ duyệt"));
    }
    let note = v_str(&body_of(&body), "note", "note", false, 2000)?.filter(|s| !s.is_empty());
    set_status(&db.0, id, "status = 'approved', approved_by = ?, approved_at = ?, approve_note = ?", vec![P::I(u.id), P::S(now_str()), pn(&note)]).await?;
    log(&db.0, id, u.id, "approve", &format!("duyệt bảng lương{}", note.as_ref().map_or(String::new(), |n| format!(": {n}")))).await;
    audit(&db.0, u.id, "payroll.period.approve", "pr_period", Some(id), &format!("Duyệt bảng lương: {}", vs(&p, "name")), None).await;
    let mut to = users_exact(&db.0, PERM_MANAGE).await;
    to.push(p.get("submitted_by").and_then(|x| x.as_i64()).unwrap_or(0));
    notify(&db.0, &to, "payroll.approved", &format!("Bảng lương đã được duyệt: {}", vs(&p, "name")), Some("Có thể gửi phiếu lương cho từng người"), &format!("/payroll/periods/{id}"), "pr_period", id, u.id).await;
    ok(json!({ "ok": true }))
}
pub async fn period_return(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    super::need(&u, &[PERM_APPROVE])?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "pending" {
        return Err(bad("Bảng lương không ở trạng thái chờ duyệt"));
    }
    let reason = v_str(&body_of(&body), "reason", "Lý do trả lại", true, 2000)?.unwrap_or_default();
    set_status(&db.0, id, "status = 'draft', due_at = NULL, sla_reminded_at = NULL", vec![]).await?;
    log(&db.0, id, u.id, "return", &format!("trả lại bảng lương: {reason}")).await;
    audit(&db.0, u.id, "payroll.period.return", "pr_period", Some(id), &format!("Trả lại bảng lương: {}", vs(&p, "name")), None).await;
    let mut to = users_exact(&db.0, PERM_MANAGE).await;
    to.push(p.get("submitted_by").and_then(|x| x.as_i64()).unwrap_or(0));
    notify(&db.0, &to, "payroll.returned", &format!("Bảng lương bị trả lại: {}", vs(&p, "name")), Some(&format!("Lý do: {reason}")), &format!("/payroll/periods/{id}"), "pr_period", id, u.id).await;
    ok(json!({ "ok": true }))
}
pub async fn period_send(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    super::need(&u, &[PERM_MANAGE, PERM_APPROVE])?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "approved" {
        return Err(bad("Chỉ gửi phiếu lương khi bảng lương đã được duyệt"));
    }
    let uids: Vec<i64> = all(&db.0, "SELECT user_id FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(id)]).await.iter().map(|x| vi(x, "user_id")).collect();
    set_status(&db.0, id, "status = 'sent', sent_by = ?, sent_at = ?", vec![P::I(u.id), P::S(now_str())]).await?;
    run(&db.0, "DELETE FROM pr_slip_views WHERE period_id = ?", &[P::I(id)]).await?;
    log(&db.0, id, u.id, "send", &format!("gửi phiếu lương cho {} người", uids.len())).await;
    audit(&db.0, u.id, "payroll.period.send", "pr_period", Some(id), &format!("Gửi phiếu lương: {}", vs(&p, "name")), Some(json!({ "recipients": uids.len() }))).await;
    // Thông báo CHỈ báo có phiếu mới kèm liên kết — tuyệt đối không có số tiền
    notify(&db.0, &uids, "payroll.slip", "Bạn có phiếu lương mới", Some(&format!("Phiếu lương tháng {} đã được gửi. Mở liên kết để xem và xác nhận đã nhận phiếu.", month_label(&p))), &format!("/payroll/slips/{id}"), "pr_period", id, u.id).await;
    ok(json!({ "ok": true, "recipients": uids.len() }))
}
pub async fn period_reopen(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    super::need(&u, &[PERM_MANAGE, PERM_APPROVE])?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let st = vs(&p, "status");
    if st != "approved" && st != "sent" {
        return Err(bad("Chỉ mở lại bảng lương đã duyệt hoặc đã gửi phiếu"));
    }
    let reason = v_str(&body_of(&body), "reason", "Lý do mở lại", true, 2000)?.unwrap_or_default();
    set_status(&db.0, id, "status = 'draft', due_at = NULL, sla_reminded_at = NULL", vec![]).await?;
    log(&db.0, id, u.id, "reopen", &format!("mở lại bảng lương ({}). Lý do: {reason}", status_label(&st).to_lowercase())).await;
    audit(&db.0, u.id, "payroll.period.reopen", "pr_period", Some(id), &format!("Mở lại bảng lương: {}", vs(&p, "name")), Some(json!({ "from": st, "reason": reason }))).await;
    let mut to = users_exact(&db.0, PERM_APPROVE).await;
    to.extend(users_exact(&db.0, PERM_MANAGE).await);
    notify(&db.0, &to, "payroll.reopened", &format!("Bảng lương được mở lại: {}", vs(&p, "name")), Some(&format!("{} mở lại. Lý do: {reason}", name_of(&db.0, Some(u.id)).await)), &format!("/payroll/periods/{id}"), "pr_period", id, u.id).await;
    ok(json!({ "ok": true }))
}

/// Phiếu lương của một người bất kỳ (người lập/duyệt/xem toàn bộ) — để in, đối chiếu.
pub async fn slip_other(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar, Path((id, uid)): Path<(String, String)>) -> Out {
    need_read(&u)?;
    let (id, uid) = (id_of(&id)?, id_of(&uid)?);
    if uid == u.id {
        super::reauth::require(&db.0, u.id, &jar).await?;
    }
    let p = load_period(&db.0, id).await?;
    let raw = one(&db.0, "SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(id), P::I(uid)]).await.ok_or_else(|| notf("Người này không có trong bảng lương"))?;
    let row = row_out(&raw);
    audit(&db.0, u.id, "payroll.slip.view_other", "pr_period", Some(id), &format!("Xem phiếu lương của {}, {}", row.full_name, vs(&p, "name")), Some(json!({ "user_id": row.user_id }))).await;
    ok(slip_for(&db.0, &p, &row).await)
}

// ═══════════════════════════════ PHIẾU LƯƠNG CỦA TÔI (chỉ chính chủ) ═══════════════════════════════
pub async fn slips_list(Extension(db): Db, AuthUser(u): AuthUser) -> Out {
    ok(Value::Array(
        all(
            &db.0,
            "SELECT p.id, p.name, p.month, p.year, p.sent_at, COALESCE(p.kind, 'monthly') AS kind, \
             CASE WHEN v.viewed_at IS NOT NULL THEN 1 ELSE 0 END AS viewed, v.viewed_at, v.confirmed_at, \
             (SELECT status FROM pr_inquiries i WHERE i.period_id = p.id AND i.user_id = ? AND i.deleted_at IS NULL) AS inquiry_status \
             FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL \
             LEFT JOIN pr_slip_views v ON v.period_id = p.id AND v.user_id = ? \
             WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC, p.month DESC, p.id DESC",
            &[P::I(u.id), P::I(u.id), P::I(u.id)],
        )
        .await,
    ))
}
/// Mỗi người CHỈ xem phiếu của chính mình, ở kỳ đã gửi phiếu (lớp per-object).
async fn my_slip_row(db: &SqlitePool, uid: i64, pid: &str) -> R<(Value, Row)> {
    let pid = id_of(pid).map_err(|_| notf("Không tìm thấy phiếu lương"))?;
    let p = get_period(db, pid).await;
    let raw = match &p {
        Some(p) if vs(p, "status") == "sent" => one(db, "SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(pid), P::I(uid)]).await,
        _ => None,
    };
    match (p, raw) {
        (Some(p), Some(r)) => Ok((p, row_out(&r))),
        _ => Err(notf("Không tìm thấy phiếu lương")),
    }
}
async fn inquiry_thread(db: &SqlitePool, inq: &Value, viewer: i64) -> Value {
    if inq.is_null() {
        return Value::Null;
    }
    let msgs: Vec<Value> = all(
        db,
        "SELECT m.id, m.user_id, m.body, m.created_at, u.full_name AS user_name, u.avatar_color FROM pr_inquiry_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.inquiry_id = ? AND m.deleted_at IS NULL ORDER BY m.id",
        &[P::I(vi(inq, "id"))],
    )
    .await
    .into_iter()
    .map(|mut m| {
        m["mine"] = json!(vi(&m, "user_id") == viewer);
        m
    })
    .collect();
    json!({ "id": inq["id"], "period_id": inq["period_id"], "user_id": inq["user_id"], "status": inq["status"], "closed_at": inq["closed_at"], "messages": msgs })
}
async fn get_inquiry(db: &SqlitePool, pid: i64, uid: i64) -> Option<Value> {
    one(db, "SELECT * FROM pr_inquiries WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(pid), P::I(uid)]).await
}

/// Phiếu lương của chính mình dạng PDF. Cùng hai lớp quyền với xem trên màn hình.
pub async fn slip_pdf(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar, Path(pid): Path<String>) -> Out {
    super::reauth::require(&db.0, u.id, &jar).await?;
    let (p, row) = my_slip_row(&db.0, u.id, &pid).await?;
    let id = vi(&p, "id");
    let mut slip = slip_for(&db.0, &p, &row).await;
    text_values(&mut slip);
    let font = one(&db.0, "SELECT value FROM settings WHERE key = 'esign.font_path'", &[]).await.map(|r| vs(&r, "value").trim_matches('"').to_string()).unwrap_or_default();
    let pdf = tokio::task::spawn_blocking(move || {
        let mut fonts = crate::esign::pdf::Fonts::resolve(&font);
        crate::esign::pdf::slip::build_slip(&slip, &mut fonts)
    })
    .await
    .map_err(|_| fail(StatusCode::INTERNAL_SERVER_ERROR, "Không dựng được tệp PDF"))?
    .map_err(|e| fail(StatusCode::INTERNAL_SERVER_ERROR, format!("Không dựng được tệp PDF: {e}")))?;
    run(&db.0, "INSERT INTO pr_slip_views (period_id, user_id, viewed_at) VALUES (?, ?, ?) ON CONFLICT(period_id, user_id) DO UPDATE SET viewed_at = COALESCE(pr_slip_views.viewed_at, excluded.viewed_at)", &[P::I(id), P::I(u.id), P::S(now_str())]).await?;
    audit(&db.0, u.id, "payroll.slip.pdf", "pr_period", Some(id), &format!("Tải phiếu lương PDF của mình: {}", vs(&p, "name")), None).await;
    let name = format!("phieu-luong-{:02}-{}.pdf", vi(&p, "month"), vi(&p, "year"));
    Ok((
        [(header::CONTENT_TYPE, "application/pdf".to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")), (header::CACHE_CONTROL, "no-store".to_string())],
        pdf,
    )
        .into_response())
}

/// Gắn chuỗi đã định dạng kiểu Việt Nam vào từng giá trị để bản PDF trình bày giống màn hình.
fn text_values(slip: &mut Value) {
    fn text_of(v: &Value, kind: &str, error: bool) -> String {
        if error {
            return "Lỗi tính".into();
        }
        match v {
            Value::Number(n) => show_number(n.as_f64().unwrap_or(0.0), kind),
            Value::String(s) => s.clone(),
            _ => "—".into(),
        }
    }
    for g in slip["groups"].as_array_mut().into_iter().flatten() {
        for i in g["items"].as_array_mut().into_iter().flatten() {
            let t = text_of(&i["value"], vs(i, "kind").as_str(), !i["error"].is_null());
            i["text"] = json!(t);
        }
    }
    if slip["net"].is_object() {
        let t = text_of(&slip["net"]["value"], "money", false);
        slip["net"]["text"] = json!(t);
    }
}
/// Số chữ số lẻ theo kiểu cột, khớp `fmtVal` của giao diện.
fn show_number(x: f64, kind: &str) -> String {
    match kind {
        "money" => vn_number(x, 0),
        "coef" => vn_number(x, 3),
        "rate" => format!("{}%", vn_number(x * 100.0, 3)),
        _ => vn_number(x, 2),
    }
}
/// `1234567.5` → `1.234.567,5` (tối đa `decimals` chữ số lẻ).
fn vn_number(x: f64, decimals: u32) -> String {
    let scale = 10_i64.pow(decimals);
    let cents = (x.abs() * scale as f64).round() as i64;
    let (int, frac) = (cents / scale, cents % scale);
    let digits = int.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(c);
    }
    if frac > 0 {
        out.push_str(format!(",{frac:0width$}", width = decimals as usize).trim_end_matches('0'));
    }
    if x < 0.0 && cents > 0 {
        out.insert(0, '-');
    }
    out
}

pub async fn slip_mine(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar, Path(pid): Path<String>) -> Out {
    super::reauth::require(&db.0, u.id, &jar).await?;
    let (p, row) = my_slip_row(&db.0, u.id, &pid).await?;
    let id = vi(&p, "id");
    run(&db.0, "INSERT INTO pr_slip_views (period_id, user_id, viewed_at) VALUES (?, ?, ?) ON CONFLICT(period_id, user_id) DO UPDATE SET viewed_at = COALESCE(pr_slip_views.viewed_at, excluded.viewed_at)", &[P::I(id), P::I(u.id), P::S(now_str())]).await?;
    let ack = one(&db.0, "SELECT viewed_at, confirmed_at, confirm_note FROM pr_slip_views WHERE period_id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await.unwrap_or(json!({}));
    let mut out = slip_for(&db.0, &p, &row).await;
    let inq = get_inquiry(&db.0, id, u.id).await.unwrap_or(Value::Null);
    out["ack"] = ack;
    out["inquiry"] = inquiry_thread(&db.0, &inq, u.id).await;
    ok(out)
}
pub async fn slip_confirm(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    let (p, _) = my_slip_row(&db.0, u.id, &pid).await?;
    let id = vi(&p, "id");
    let note = v_str(&body_of(&body), "note", "note", false, 1000)?.filter(|s| !s.is_empty());
    let t = now_str();
    if let Some(ex) = one(&db.0, "SELECT confirmed_at FROM pr_slip_views WHERE period_id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await {
        if opt_s(&ex, "confirmed_at").is_some() {
            return Err(conflict("Bạn đã xác nhận phiếu lương này"));
        }
    }
    run(&db.0, "INSERT INTO pr_slip_views (period_id, user_id, viewed_at, confirmed_at, confirm_note) VALUES (?, ?, ?, ?, ?) ON CONFLICT(period_id, user_id) DO UPDATE SET viewed_at = COALESCE(pr_slip_views.viewed_at, excluded.viewed_at), confirmed_at = excluded.confirmed_at, confirm_note = excluded.confirm_note", &[P::I(id), P::I(u.id), P::S(t.clone()), P::S(t.clone()), pn(&note)]).await?;
    audit(&db.0, u.id, "payroll.slip.confirm", "pr_period", Some(id), &format!("Xác nhận đã nhận phiếu lương: {}", vs(&p, "name")), None).await;
    ok(json!({ "ok": true, "confirmed_at": t }))
}
pub async fn slip_inquiry(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(pid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    let (p, _) = my_slip_row(&db.0, u.id, &pid).await?;
    let id = vi(&p, "id");
    let text = v_str(&body_of(&body), "body", "Nội dung thắc mắc", true, 4000)?.unwrap_or_default();
    let t = now_str();
    let inq = get_inquiry(&db.0, id, u.id).await;
    let iid = match &inq {
        Some(i) => vi(i, "id"),
        None => insert_id(&db.0, "INSERT INTO pr_inquiries (period_id, user_id, status, created_by, created_at, updated_at) VALUES (?, ?, 'open', ?, ?, ?)", &[P::I(id), P::I(u.id), P::I(u.id), P::S(t.clone()), P::S(t.clone())]).await?,
    };
    run(&db.0, "INSERT INTO pr_inquiry_messages (inquiry_id, user_id, body, created_at) VALUES (?, ?, ?, ?)", &[P::I(iid), P::I(u.id), P::S(text), P::S(t.clone())]).await?;
    run(&db.0, "UPDATE pr_inquiries SET status = 'open', last_from = 'owner', last_message_at = ?, closed_by = NULL, closed_at = NULL, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::S(t.clone()), P::I(iid)]).await?;
    audit(&db.0, u.id, if inq.is_some() { "payroll.inquiry.message" } else { "payroll.inquiry.create" }, "pr_inquiry", Some(iid), &format!("Gửi thắc mắc về phiếu lương: {}", vs(&p, "name")), None).await;
    let to = users_exact(&db.0, PERM_MANAGE).await;
    notify(&db.0, &to, "payroll.inquiry", &format!("{} gửi thắc mắc về phiếu lương tháng {}", name_of(&db.0, Some(u.id)).await, month_label(&p)), None, &format!("/payroll?tab=inquiries&open={iid}"), "pr_inquiry", iid, u.id).await;
    let inq2 = one(&db.0, "SELECT * FROM pr_inquiries WHERE id = ?", &[P::I(iid)]).await.unwrap_or(Value::Null);
    ok(inquiry_thread(&db.0, &inq2, u.id).await)
}

// ═══════════════════════════════ THẮC MẮC (người quản lý lương) ═══════════════════════════════
pub async fn inquiries_list(Extension(db): Db, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    need_manage(&u)?;
    let st = q.get("status").filter(|s| ["open", "answered", "closed"].contains(&s.as_str()));
    let sql = format!(
        "SELECT i.id, i.period_id, i.user_id, i.status, i.last_from, i.last_message_at, i.created_at, p.name AS period_name, p.month, p.year, u.full_name AS user_name, d.name AS department_name, \
         (SELECT COUNT(*) FROM pr_inquiry_messages m WHERE m.inquiry_id = i.id AND m.deleted_at IS NULL) AS message_count \
         FROM pr_inquiries i JOIN pr_periods p ON p.id = i.period_id LEFT JOIN users u ON u.id = i.user_id LEFT JOIN departments d ON d.id = u.department_id \
         WHERE i.deleted_at IS NULL {} ORDER BY CASE i.status WHEN 'open' THEN 0 WHEN 'answered' THEN 1 ELSE 2 END, i.last_message_at DESC LIMIT 500",
        if st.is_some() { "AND i.status = ?" } else { "" }
    );
    ok(Value::Array(all(&db.0, &sql, &st.map(|s| vec![P::S(s.clone())]).unwrap_or_default()).await))
}
async fn load_inquiry(db: &SqlitePool, u: &platform_core::User, iid: &str) -> R<(Value, bool)> {
    let iid = id_of(iid).map_err(|_| notf("Không tìm thấy thắc mắc"))?;
    let inq = one(db, "SELECT * FROM pr_inquiries WHERE id = ? AND deleted_at IS NULL", &[P::I(iid)]).await.ok_or_else(|| notf("Không tìm thấy thắc mắc"))?;
    let is_owner = vi(&inq, "user_id") == u.id;
    if !is_owner && !can_manage(u) {
        return Err(notf("Không tìm thấy thắc mắc"));
    }
    Ok((inq, is_owner))
}
pub async fn inquiry_get(Extension(db): Db, AuthUser(u): AuthUser, Path(iid): Path<String>) -> Out {
    let (inq, is_owner) = load_inquiry(&db.0, &u, &iid).await?;
    let p = get_period(&db.0, vi(&inq, "period_id")).await;
    let who = name_of(&db.0, inq.get("user_id").and_then(|x| x.as_i64())).await;
    if !is_owner {
        audit(&db.0, u.id, "payroll.inquiry.view", "pr_inquiry", Some(vi(&inq, "id")), &format!("Xem thắc mắc phiếu lương của {who}"), None).await;
    }
    let mut out = inquiry_thread(&db.0, &inq, u.id).await;
    out["period_name"] = json!(p.as_ref().map(|x| vs(x, "name")).unwrap_or_default());
    out["period_status"] = p.as_ref().map_or(Value::Null, |x| x["status"].clone());
    out["user_name"] = json!(who);
    ok(out)
}
pub async fn inquiry_msg(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(iid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    let (inq, is_owner) = load_inquiry(&db.0, &u, &iid).await?;
    let text = v_str(&body_of(&body), "body", "Nội dung", true, 4000)?.unwrap_or_default();
    let p = get_period(&db.0, vi(&inq, "period_id")).await;
    let t = now_str();
    let id = vi(&inq, "id");
    run(&db.0, "INSERT INTO pr_inquiry_messages (inquiry_id, user_id, body, created_at) VALUES (?, ?, ?, ?)", &[P::I(id), P::I(u.id), P::S(text), P::S(t.clone())]).await?;
    run(&db.0, "UPDATE pr_inquiries SET status = ?, last_from = ?, last_message_at = ?, closed_by = NULL, closed_at = NULL, updated_at = ? WHERE id = ?", &[P::S(if is_owner { "open" } else { "answered" }.into()), P::S(if is_owner { "owner" } else { "staff" }.into()), P::S(t.clone()), P::S(t), P::I(id)]).await?;
    let who = name_of(&db.0, inq.get("user_id").and_then(|x| x.as_i64())).await;
    audit(&db.0, u.id, "payroll.inquiry.message", "pr_inquiry", Some(id), &if is_owner { "Bổ sung thắc mắc phiếu lương".to_string() } else { format!("Trả lời thắc mắc phiếu lương của {who}") }, None).await;
    let ml = p.as_ref().map(month_label).unwrap_or_default();
    let me = name_of(&db.0, Some(u.id)).await;
    if is_owner {
        let to = users_exact(&db.0, PERM_MANAGE).await;
        notify(&db.0, &to, "payroll.inquiry", &format!("{me} gửi thắc mắc về phiếu lương tháng {ml}"), None, &format!("/payroll?tab=inquiries&open={id}"), "pr_inquiry", id, u.id).await;
    } else {
        notify(&db.0, &[vi(&inq, "user_id")], "payroll.inquiry", &format!("Phản hồi thắc mắc về phiếu lương tháng {ml}"), Some(&format!("{me} đã trả lời")), &format!("/payroll/slips/{}", vi(&inq, "period_id")), "pr_inquiry", id, u.id).await;
    }
    let inq2 = one(&db.0, "SELECT * FROM pr_inquiries WHERE id = ?", &[P::I(id)]).await.unwrap_or(Value::Null);
    ok(inquiry_thread(&db.0, &inq2, u.id).await)
}
pub async fn inquiry_close(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(iid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    let (inq, _) = load_inquiry(&db.0, &u, &iid).await?;
    let id = vi(&inq, "id");
    let reopen = matches!(body_of(&body).get("reopen"), Some(v) if !v.is_null() && v != &json!(false) && v != &json!(0) && v != &json!(""));
    let t = now_str();
    if reopen {
        run(&db.0, "UPDATE pr_inquiries SET status = 'open', closed_by = NULL, closed_at = NULL, updated_at = ? WHERE id = ?", &[P::S(t), P::I(id)]).await?;
    } else {
        run(&db.0, "UPDATE pr_inquiries SET status = 'closed', closed_by = ?, closed_at = ?, updated_at = ? WHERE id = ?", &[P::I(u.id), P::S(t.clone()), P::S(t), P::I(id)]).await?;
    }
    let who = name_of(&db.0, inq.get("user_id").and_then(|x| x.as_i64())).await;
    audit(&db.0, u.id, if reopen { "payroll.inquiry.reopen" } else { "payroll.inquiry.close" }, "pr_inquiry", Some(id), &format!("{} thắc mắc phiếu lương của {who}", if reopen { "Mở lại" } else { "Đóng" }), None).await;
    ok(json!({ "ok": true }))
}

// ═══════════════════════════════ ỨNG LƯƠNG ═══════════════════════════════
pub async fn advances_list(Extension(db): Db, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let scope = q.get("scope").filter(|s| ["mine", "pending", "all"].contains(&s.as_str())).map(String::as_str).unwrap_or("mine");
    if scope != "mine" && !can_read(&u) {
        return Err(forb("Bạn không có quyền xem đề xuất ứng lương của người khác"));
    }
    let mut w = vec!["a.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if scope == "mine" {
        w.push("a.user_id = ?".into());
        ps.push(P::I(u.id));
    }
    if scope == "pending" {
        w.push("a.status = 'pending'".into());
    }
    if let Some(s) = q.get("status").filter(|s| !adv_label(s).is_empty()) {
        if scope != "pending" {
            w.push("a.status = ?".into());
            ps.push(P::S(s.clone()));
        }
    }
    let sql = format!(
        "SELECT a.*, u.full_name AS user_name, d.name AS department_name, du.full_name AS decided_by_name, dp.name AS deducted_period_name, dp.status AS deducted_period_status \
         FROM pr_advances a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users du ON du.id = a.decided_by \
         LEFT JOIN pr_periods dp ON dp.id = a.deducted_period_id AND dp.deleted_at IS NULL \
         WHERE {} ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.id DESC LIMIT 500",
        w.join(" AND ")
    );
    let rows = all(&db.0, &sql, &ps).await;
    if scope != "mine" {
        audit(&db.0, u.id, "payroll.advance.list", "pr_advance", None, &format!("Xem danh sách đề xuất ứng lương ({})", if scope == "pending" { "chờ duyệt" } else { "tất cả" }), None).await;
    }
    let (ap, mg) = (can_approve(&u), can_manage(&u));
    ok(Value::Array(
        rows.into_iter()
            .map(|mut a| {
                let st = vs(&a, "status");
                let mine = vi(&a, "user_id") == u.id;
                a["can_cancel"] = json!(mine && st == "pending");
                a["can_decide"] = json!(ap && st == "pending" && !mine);
                a["can_set_deduct"] = json!(mg && st == "approved" && (opt_s(&a, "deducted_period_name").is_none() || vs(&a, "deducted_period_status") == "draft"));
                a
            })
            .collect(),
    ))
}
pub async fn advance_create(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    let b = body_of(&body);
    // Thiếu trường bắt buộc: báo đủ mọi trường một lần kèm `details` để biểu mẫu tô đúng ô.
    let empty = |k: &str| matches!(b.get(k), None | Some(Value::Null)) || b.get(k).and_then(Value::as_str) == Some("");
    let missing: Vec<(&str, String)> = [("amount", "Số tiền đề nghị ứng"), ("reason", "Lý do")].iter()
        .filter(|(k, _)| empty(k)).map(|(k, label)| (*k, format!("{label} là bắt buộc"))).collect();
    if let Some((_, first)) = missing.first() {
        let details: serde_json::Map<String, Value> = missing.iter().map(|(k, m)| ((*k).to_string(), Value::String(m.clone()))).collect();
        return Err(super::bad_with(first.clone(), Value::Object(details)));
    }
    let amount = v_num(&b, "amount", "Số tiền đề nghị ứng", true, Some(1000.0), Some(10_000_000_000.0), false)?.unwrap();
    let reason = v_str(&b, "reason", "Lý do", true, 2000)?.unwrap_or_default();
    let needed = match b.get("needed_date") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s.is_empty() => None,
        Some(v) => {
            let s: String = match v { Value::String(s) => s.clone(), o => o.to_string() }.chars().take(10).collect();
            if !super::date_ok(&s) {
                return Err(bad("Ngày cần nhận không phải ngày hợp lệ"));
            }
            Some(s)
        }
    };
    let t = now_str();
    let id = insert_id(&db.0, "INSERT INTO pr_advances (user_id, amount, reason, needed_date, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)", &[P::I(u.id), P::R(amount.round()), P::S(reason), pn(&needed), P::I(u.id), P::S(t.clone()), P::S(t)]).await?;
    audit(&db.0, u.id, "payroll.advance.create", "pr_advance", Some(id), "Tạo đề xuất ứng lương", None).await;
    let to = users_exact(&db.0, PERM_APPROVE).await;
    notify(&db.0, &to, "payroll.advance", &format!("{} đề xuất ứng lương", name_of(&db.0, Some(u.id)).await), Some("Đề xuất đang chờ duyệt"), "/payroll?tab=advances&scope=pending", "pr_advance", id, u.id).await;
    ok(json!({ "id": id }))
}
async fn load_advance(db: &SqlitePool, u: &platform_core::User, aid: &str) -> R<Value> {
    let aid = id_of(aid).map_err(|_| notf("Không tìm thấy đề xuất ứng lương"))?;
    let a = one(db, "SELECT * FROM pr_advances WHERE id = ? AND deleted_at IS NULL", &[P::I(aid)]).await;
    match a {
        Some(a) if vi(&a, "user_id") == u.id || can_read(u) => Ok(a),
        _ => Err(notf("Không tìm thấy đề xuất ứng lương")),
    }
}
pub async fn advance_cancel(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(aid): Path<String>) -> Out {
    write_guard(&h)?;
    let a = load_advance(&db.0, &u, &aid).await?;
    if vi(&a, "user_id") != u.id {
        return Err(forb("Chỉ người đề xuất mới được hủy"));
    }
    if vs(&a, "status") != "pending" {
        return Err(bad("Chỉ hủy được đề xuất đang chờ duyệt"));
    }
    run(&db.0, "UPDATE pr_advances SET status = 'cancelled', updated_at = ? WHERE id = ?", &[P::S(now_str()), P::I(vi(&a, "id"))]).await?;
    audit(&db.0, u.id, "payroll.advance.cancel", "pr_advance", Some(vi(&a, "id")), "Hủy đề xuất ứng lương", None).await;
    ok(json!({ "ok": true }))
}
pub async fn advance_decide(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(aid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    super::need(&u, &[PERM_APPROVE])?;
    let a = load_advance(&db.0, &u, &aid).await?;
    if vs(&a, "status") != "pending" {
        return Err(bad("Đề xuất đã được xử lý"));
    }
    if vi(&a, "user_id") == u.id {
        return Err(forb("Không tự duyệt đề xuất ứng lương của chính mình"));
    }
    let b = body_of(&body);
    let approve = v_bool(&b, "approve", true, "approve")?.unwrap_or(false);
    let note = v_str(&b, "note", "note", false, 2000)?.filter(|s| !s.is_empty());
    let ym_in = v_str(&b, "deduct_ym", "deduct_ym", false, 7)?.filter(|s| !s.is_empty());
    if !approve && note.is_none() {
        return Err(bad("Cần nêu lý do khi không duyệt"));
    }
    if let Some(y) = &ym_in {
        if !is_ym(y) {
            return Err(bad("Tháng khấu trừ không hợp lệ (YYYY-MM)"));
        }
    }
    let status = if approve { "approved" } else { "rejected" };
    let deduct_ym = if approve { Some(ym_in.unwrap_or_else(|| opt_s(&a, "needed_date").map(|d| d.chars().take(7).collect()).unwrap_or_else(|| today_str().chars().take(7).collect()))) } else { None };
    let id = vi(&a, "id");
    let t = now_str();
    run(&db.0, "UPDATE pr_advances SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, deduct_ym = ?, updated_at = ? WHERE id = ?", &[P::S(status.into()), P::I(u.id), P::S(t.clone()), pn(&note), pn(&deduct_ym), P::S(t), P::I(id)]).await?;
    let who = name_of(&db.0, a.get("user_id").and_then(|x| x.as_i64())).await;
    audit(&db.0, u.id, &format!("payroll.advance.{}", if approve { "approve" } else { "reject" }), "pr_advance", Some(id), &format!("{} đề xuất ứng lương của {who}", if approve { "Duyệt" } else { "Không duyệt" }), None).await;
    let body_txt = note.as_ref().map(|n| format!("Ý kiến: {n}"));
    notify(&db.0, &[vi(&a, "user_id")], "payroll.advance", if approve { "Đề xuất ứng lương của bạn đã được duyệt" } else { "Đề xuất ứng lương của bạn không được duyệt" }, body_txt.as_deref(), "/payroll?tab=advances", "pr_advance", id, u.id).await;
    if approve {
        let to = users_exact(&db.0, PERM_MANAGE).await;
        notify(&db.0, &to, "payroll.advance", &format!("Đề xuất ứng lương của {who} đã được duyệt"), Some("Theo dõi chi tạm ứng và khấu trừ vào kỳ lương"), "/payroll?tab=advances&scope=all", "pr_advance", id, u.id).await;
    }
    ok(json!({ "ok": true }))
}
pub async fn advance_deduct(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(aid): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let a = load_advance(&db.0, &u, &aid).await?;
    if vs(&a, "status") != "approved" {
        return Err(bad("Chỉ đổi tháng khấu trừ của đề xuất đã duyệt"));
    }
    let ym = v_str(&body_of(&body), "deduct_ym", "Tháng khấu trừ", true, 7)?.unwrap_or_default();
    if !is_ym(&ym) {
        return Err(bad("Tháng khấu trừ không hợp lệ (YYYY-MM)"));
    }
    let dp = match a.get("deducted_period_id").and_then(|x| x.as_i64()) {
        Some(d) => one(&db.0, "SELECT id, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL", &[P::I(d)]).await,
        None => None,
    };
    if dp.as_ref().is_some_and(|d| vs(d, "status") != "draft") {
        return Err(bad("Khoản ứng đã được trừ vào kỳ lương đã trình hoặc đã duyệt"));
    }
    let keep = if dp.is_some() { P::N } else { a.get("deducted_period_id").and_then(|x| x.as_i64()).map_or(P::N, P::I) };
    let id = vi(&a, "id");
    run(&db.0, "UPDATE pr_advances SET deduct_ym = ?, deducted_period_id = ?, updated_at = ? WHERE id = ?", &[P::S(ym.clone()), keep, P::S(now_str()), P::I(id)]).await?;
    let who = name_of(&db.0, a.get("user_id").and_then(|x| x.as_i64())).await;
    audit(&db.0, u.id, "payroll.advance.deduct", "pr_advance", Some(id), &format!("Đổi tháng khấu trừ đề xuất ứng lương của {who}"), Some(json!({ "deduct_ym": ym }))).await;
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::show_number;

    #[test]
    fn so_tren_pdf_giong_man_hinh() {
        assert_eq!(show_number(1234567.4, "money"), "1.234.567");
        assert_eq!(show_number(2.34, "coef"), "2,34");
        assert_eq!(show_number(0.105, "rate"), "10,5%");
        assert_eq!(show_number(-1000.5, "number"), "-1.000,5");
        assert_eq!(show_number(0.0, "money"), "0");
    }
}
