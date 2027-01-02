//! Dòng 600 — NỘI QUY LAO ĐỘNG: danh mục nhóm quy định/điều khoản do **chính cơ quan đặt**, và sổ
//! vi phạm nội quy kèm số biên bản.
//!
//! Vì sao đứng riêng, không nhập vào sổ vi phạm của KPI: sổ KPI bám quy chế chấm điểm (mã hành vi,
//! tiêu chí, điểm trừ) gắn sẵn trong mã theo quy chế hiện hành — đụng vào đó là đụng thẳng vào điểm
//! của người lao động. Nội quy lao động thì mỗi cơ quan một khác nên phải tự đặt được. Ghi vi phạm
//! nội quy **không** tự trừ điểm KPI; muốn trừ điểm thì vẫn ghi một dòng ở sổ KPI như trước.
//!
//! Quyền: đặt danh mục và ghi/sửa/xóa vi phạm cần `hrm.manage`. Người bị ghi **xem được của chính
//! mình** (biết mình bị ghi gì là quyền tối thiểu), `hrm.view_all` xem toàn cơ quan.
use super::*;

/// Hình thức xử lý cho phép — khớp Điều 124 Bộ luật Lao động 2019 cộng mức "nhắc nhở" nội bộ.
/// Để chuỗi tự do thì mỗi người gõ một kiểu, không thống kê được.
const FORMS: [(&str, &str); 6] = [
    ("nhac_nho", "Nhắc nhở"),
    ("khien_trach", "Khiển trách"),
    ("keo_dai", "Kéo dài thời hạn nâng lương không quá 06 tháng"),
    ("cach_chuc", "Cách chức"),
    ("sa_thai", "Sa thải"),
    ("khac", "Hình thức khác"),
];

fn form_label(k: &str) -> Option<&'static str> {
    FORMS.iter().find(|(c, _)| *c == k).map(|(_, l)| *l)
}

/// Chuỗi người dùng nhập: cắt khoảng trắng, giới hạn độ dài, rỗng ⇒ None.
fn txt(b: &Value, k: &str, max: usize) -> Option<String> {
    b.get(k).and_then(Value::as_str).map(|s| s.trim().chars().take(max).collect::<String>()).filter(|s| !s.is_empty())
}

impl HrmService {
    fn can_set_rules(u: &User) -> bool {
        Self::can_manage(u)
    }

    // ───────────────────────── danh mục ─────────────────────────

    /// Cả danh mục: nhóm kèm điều khoản. Ai cũng đọc được — nội quy là thứ phải công khai
    /// cho người lao động, giấu đi thì không ai biết đường mà tuân thủ.
    pub async fn rule_catalog(&self, _u: &User, all: bool) -> R<Value> {
        let loc = if all { "" } else { " AND is_active = 1" };
        let groups = self
            .rows(&format!("SELECT id, name, description, sort_order, is_active FROM hrm_rule_groups WHERE deleted_at IS NULL{loc} ORDER BY sort_order, id"), &[])
            .await?;
        let rules = self
            .rows(&format!("SELECT id, group_id, code, content, default_form, sort_order, is_active FROM hrm_rules WHERE deleted_at IS NULL{loc} ORDER BY sort_order, id"), &[])
            .await?;
        let mut out = vec![];
        for mut g in groups {
            let gid = vi(&g, "id");
            let mut con: Vec<Value> = rules.iter().filter(|r| vi(r, "group_id") == gid).cloned().collect();
            for r in con.iter_mut() {
                let f = vs(r, "default_form");
                r["default_form_label"] = json!(form_label(&f).unwrap_or(""));
            }
            g["rules"] = json!(con);
            out.push(g);
        }
        Ok(json!({ "groups": out, "forms": FORMS.iter().map(|(c, l)| json!({"code": c, "label": l})).collect::<Vec<_>>() }))
    }

    pub async fn rule_group_save(&self, u: &User, id: Option<i64>, b: &Value) -> R<Value> {
        if !Self::can_set_rules(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự đặt được danh mục nội quy"));
        }
        // Sửa MỘT PHẦN (chỉ gửi `is_active` chẳng hạn) phải giữ nguyên các giá trị cũ, không đòi gửi lại hết.
        let cu = match id {
            Some(gid) => self.row("SELECT * FROM hrm_rule_groups WHERE id = ? AND deleted_at IS NULL", &[json!(gid)]).await?,
            None => None,
        };
        if id.is_some() && cu.is_none() {
            return Err(not_found("Không tìm thấy nhóm quy định"));
        }
        let name = txt(b, "name", 200).or_else(|| cu.as_ref().and_then(|c| txt(c, "name", 200))).ok_or_else(|| bad("Thiếu tên nhóm quy định"))?;
        let desc = txt(b, "description", 2000).or_else(|| cu.as_ref().and_then(|c| txt(c, "description", 2000)));
        let sort = vi(b, "sort_order").or_else(|| cu.as_ref().and_then(|c| vi(c, "sort_order"))).unwrap_or(0);
        let act = b.get("is_active").and_then(Value::as_bool).unwrap_or_else(|| cu.as_ref().map(|c| vi(c, "is_active") != Some(0)).unwrap_or(true)) as i64;
        let now = now_str();
        // Trùng tên thì báo rõ, đừng để hai nhóm cùng tên rồi không ai biết chọn nhóm nào.
        let dup = self
            .count("SELECT COUNT(*) FROM hrm_rule_groups WHERE name = ? AND deleted_at IS NULL AND id <> ?", &[json!(name), json!(id.unwrap_or(0))])
            .await?;
        if dup > 0 {
            return Err(conflict("Đã có nhóm quy định trùng tên"));
        }
        match id {
            Some(gid) => {
                let n = self
                    .exec(
                        "UPDATE hrm_rule_groups SET name = ?, description = ?, sort_order = ?, is_active = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
                        &[json!(name), json!(desc), json!(sort), json!(act), json!(now), json!(gid)],
                    )
                    .await?;
                if n == 0 {
                    return Err(not_found("Không tìm thấy nhóm quy định"));
                }
                self.audit(Some(u.id), "hrm.rule_group.update", "hrm_rule_group", Some(gid), &format!("Sửa nhóm quy định: {name}"), None).await;
                Ok(json!({"ok": true, "id": gid}))
            }
            None => {
                self.exec(
                    "INSERT INTO hrm_rule_groups (name, description, sort_order, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    &[json!(name), json!(desc), json!(sort), json!(act), json!(u.id), json!(now), json!(now)],
                )
                .await?;
                let gid = self.count("SELECT id FROM hrm_rule_groups ORDER BY id DESC LIMIT 1", &[]).await?;
                self.audit(Some(u.id), "hrm.rule_group.create", "hrm_rule_group", Some(gid), &format!("Thêm nhóm quy định: {name}"), None).await;
                Ok(json!({"ok": true, "id": gid}))
            }
        }
    }

    /// Xóa nhóm: chỉ khi trong nhóm KHÔNG còn điều khoản nào. Xóa kéo theo thì những lần vi phạm đã
    /// ghi sẽ trỏ vào điều khoản không còn nữa — sổ hỏng mà không ai hay.
    pub async fn rule_group_delete(&self, u: &User, gid: i64) -> R<Value> {
        if !Self::can_set_rules(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự đặt được danh mục nội quy"));
        }
        let con = self.count("SELECT COUNT(*) FROM hrm_rules WHERE group_id = ? AND deleted_at IS NULL", &[json!(gid)]).await?;
        if con > 0 {
            return Err(bad(format!("Nhóm còn {con} điều khoản — xóa hoặc chuyển các điều khoản trước, hoặc chỉ cần tắt nhóm")));
        }
        let n = self.exec("UPDATE hrm_rule_groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[json!(now_str()), json!(gid)]).await?;
        if n == 0 {
            return Err(not_found("Không tìm thấy nhóm quy định"));
        }
        self.audit(Some(u.id), "hrm.rule_group.delete", "hrm_rule_group", Some(gid), "Xóa nhóm quy định", None).await;
        Ok(json!({"ok": true}))
    }

    pub async fn rule_save(&self, u: &User, id: Option<i64>, b: &Value) -> R<Value> {
        if !Self::can_set_rules(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự đặt được danh mục nội quy"));
        }
        // Sửa MỘT PHẦN (chỉ gửi `is_active` chẳng hạn) phải giữ nguyên các giá trị cũ, không đòi gửi lại hết.
        let cu = match id {
            Some(rid) => self.row("SELECT * FROM hrm_rules WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await?,
            None => None,
        };
        if id.is_some() && cu.is_none() {
            return Err(not_found("Không tìm thấy điều khoản"));
        }
        let code = txt(b, "code", 40).or_else(|| cu.as_ref().and_then(|c| txt(c, "code", 40))).ok_or_else(|| bad("Thiếu số điều/khoản"))?;
        let content = txt(b, "content", 4000).or_else(|| cu.as_ref().and_then(|c| txt(c, "content", 4000))).ok_or_else(|| bad("Thiếu nội dung điều khoản"))?;
        let form = match b.get("default_form").and_then(Value::as_str).map(str::trim) {
            Some("") => None,
            Some(f) => {
                if form_label(f).is_none() {
                    return Err(bad("Hình thức xử lý không có trong danh mục"));
                }
                Some(f.to_string())
            }
            None => cu.as_ref().and_then(|c| txt(c, "default_form", 40)),
        };
        let sort = vi(b, "sort_order").or_else(|| cu.as_ref().and_then(|c| vi(c, "sort_order"))).unwrap_or(0);
        let act = b.get("is_active").and_then(Value::as_bool).unwrap_or_else(|| cu.as_ref().map(|c| vi(c, "is_active") != Some(0)).unwrap_or(true)) as i64;
        let now = now_str();
        // Nhóm của điều khoản: khi sửa mà không gửi lại group_id thì giữ nhóm cũ.
        let gid = match (vi(b, "group_id"), cu.as_ref().and_then(|c| vi(c, "group_id"))) {
            (Some(g), _) => g,
            (None, Some(g)) => g,
            (None, None) => return Err(bad("Thiếu nhóm quy định")),
        };
        if self.count("SELECT COUNT(*) FROM hrm_rule_groups WHERE id = ? AND deleted_at IS NULL", &[json!(gid)]).await? == 0 {
            return Err(bad("Không tìm thấy nhóm quy định"));
        }
        let dup = self
            .count("SELECT COUNT(*) FROM hrm_rules WHERE group_id = ? AND code = ? AND deleted_at IS NULL AND id <> ?", &[json!(gid), json!(code), json!(id.unwrap_or(0))])
            .await?;
        if dup > 0 {
            return Err(conflict("Trong nhóm đã có điều khoản trùng số"));
        }
        match id {
            Some(rid) => {
                let n = self
                    .exec(
                        "UPDATE hrm_rules SET group_id = ?, code = ?, content = ?, default_form = ?, sort_order = ?, is_active = ?, updated_at = ? \
                         WHERE id = ? AND deleted_at IS NULL",
                        &[json!(gid), json!(code), json!(content), json!(form), json!(sort), json!(act), json!(now), json!(rid)],
                    )
                    .await?;
                if n == 0 {
                    return Err(not_found("Không tìm thấy điều khoản"));
                }
                self.audit(Some(u.id), "hrm.rule.update", "hrm_rule", Some(rid), &format!("Sửa điều khoản nội quy {code}"), None).await;
                Ok(json!({"ok": true, "id": rid}))
            }
            None => {
                self.exec(
                    "INSERT INTO hrm_rules (group_id, code, content, default_form, sort_order, is_active, created_by, created_at, updated_at) \
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[json!(gid), json!(code), json!(content), json!(form), json!(sort), json!(act), json!(u.id), json!(now), json!(now)],
                )
                .await?;
                let rid = self.count("SELECT id FROM hrm_rules ORDER BY id DESC LIMIT 1", &[]).await?;
                self.audit(Some(u.id), "hrm.rule.create", "hrm_rule", Some(rid), &format!("Thêm điều khoản nội quy {code}"), None).await;
                Ok(json!({"ok": true, "id": rid}))
            }
        }
    }

    /// Xóa điều khoản: chỉ khi CHƯA có lần vi phạm nào ghi theo nó. Đã có rồi thì tắt (`is_active`),
    /// để sổ cũ vẫn đọc được tên điều khoản.
    pub async fn rule_delete(&self, u: &User, rid: i64) -> R<Value> {
        if !Self::can_set_rules(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự đặt được danh mục nội quy"));
        }
        let used = self.count("SELECT COUNT(*) FROM hrm_rule_violations WHERE rule_id = ? AND deleted_at IS NULL", &[json!(rid)]).await?;
        if used > 0 {
            return Err(bad(format!("Đã có {used} lần vi phạm ghi theo điều khoản này — hãy tắt điều khoản thay vì xóa, để sổ cũ còn đọc được")));
        }
        let n = self.exec("UPDATE hrm_rules SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[json!(now_str()), json!(rid)]).await?;
        if n == 0 {
            return Err(not_found("Không tìm thấy điều khoản"));
        }
        self.audit(Some(u.id), "hrm.rule.delete", "hrm_rule", Some(rid), "Xóa điều khoản nội quy", None).await;
        Ok(json!({"ok": true}))
    }

    // ───────────────────────── sổ vi phạm ─────────────────────────

    /// Lọc theo người / khoảng ngày / nhóm. Người thường chỉ thấy của chính mình, kể cả khi hỏi
    /// `user_id` của người khác — lặng lẽ thu về chính mình thì người ta tưởng người kia sạch sổ,
    /// nên ở đây từ chối thẳng.
    pub async fn rule_violations(&self, u: &User, q: &HashMap<String, String>) -> R<Value> {
        let hoi = q.get("user_id").and_then(|x| x.parse::<i64>().ok());
        let uid = match (hoi, Self::can_view_all(u)) {
            (Some(x), false) if x != u.id => return Err(forbidden("Bạn chỉ xem được sổ vi phạm nội quy của chính mình")),
            (Some(x), _) => Some(x),
            (None, false) => Some(u.id),
            (None, true) => None,
        };
        let mut w = String::from("v.deleted_at IS NULL");
        let mut p: Vec<Value> = vec![];
        if let Some(x) = uid {
            w.push_str(" AND v.user_id = ?");
            p.push(json!(x));
        }
        for (k, col) in [("from", ">="), ("to", "<=")] {
            if let Some(d) = q.get(k).filter(|s| valid_date(s)) {
                w.push_str(&format!(" AND v.date {col} ?"));
                p.push(json!(d));
            }
        }
        if let Some(g) = q.get("group_id").and_then(|x| x.parse::<i64>().ok()) {
            w.push_str(" AND r.group_id = ?");
            p.push(json!(g));
        }
        let mut rows = self
            .rows(
                &format!(
                    "SELECT v.*, r.code AS rule_code, r.content AS rule_content, r.group_id, g.name AS group_name, u.full_name AS user_name \
                     FROM hrm_rule_violations v JOIN hrm_rules r ON r.id = v.rule_id JOIN hrm_rule_groups g ON g.id = r.group_id \
                     LEFT JOIN users u ON u.id = v.user_id WHERE {w} ORDER BY v.date DESC, v.id DESC LIMIT 500"
                ),
                &p,
            )
            .await?;
        for r in rows.iter_mut() {
            let f = vs(r, "form");
            r["form_label"] = json!(form_label(&f).unwrap_or(""));
        }
        Ok(json!({"rows": rows, "total": rows.len()}))
    }

    pub async fn rule_violation_save(&self, u: &User, id: Option<i64>, b: &Value) -> R<Value> {
        if !Self::can_manage(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự ghi được sổ vi phạm nội quy"));
        }
        let cu = match id {
            Some(vid) => self.row("SELECT * FROM hrm_rule_violations WHERE id = ? AND deleted_at IS NULL", &[json!(vid)]).await?,
            None => None,
        };
        if id.is_some() && cu.is_none() {
            return Err(not_found("Không tìm thấy lần vi phạm"));
        }
        let uid = vi(b, "user_id").or_else(|| cu.as_ref().and_then(|c| vi(c, "user_id"))).ok_or_else(|| bad("Thiếu người vi phạm"))?;
        if self.count("SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active'", &[json!(uid)]).await? == 0 {
            return Err(bad("Không tìm thấy người này trong danh sách đang làm việc"));
        }
        let rid = vi(b, "rule_id").or_else(|| cu.as_ref().and_then(|c| vi(c, "rule_id"))).ok_or_else(|| bad("Thiếu điều khoản vi phạm"))?;
        // Chỉ ghi theo điều khoản CÒN HIỆU LỰC; điều khoản đã tắt là điều khoản không còn áp dụng.
        if self.count("SELECT COUNT(*) FROM hrm_rules WHERE id = ? AND is_active = 1 AND deleted_at IS NULL", &[json!(rid)]).await? == 0 {
            return Err(bad("Điều khoản không có hoặc đã ngừng áp dụng"));
        }
        let date = b
            .get("date")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| cu.as_ref().map(|c| vs(c, "date")))
            .filter(|d| valid_date(d))
            .ok_or_else(|| bad("Ngày vi phạm không hợp lệ (yyyy-mm-dd)"))?;
        if date > now_str()[..10].to_string() {
            return Err(bad("Ngày vi phạm không được sau ngày hôm nay"));
        }
        let form = match b.get("form").and_then(Value::as_str).map(str::trim) {
            Some("") => None,
            Some(f) => {
                if form_label(f).is_none() {
                    return Err(bad("Hình thức xử lý không có trong danh mục"));
                }
                Some(f.to_string())
            }
            None => cu.as_ref().map(|c| vs(c, "form")).filter(|s| !s.is_empty()),
        };
        let desc = txt(b, "description", 4000).or_else(|| cu.as_ref().and_then(|c| txt(c, "description", 4000)));
        let mno = txt(b, "minutes_no", 100).or_else(|| cu.as_ref().and_then(|c| txt(c, "minutes_no", 100)));
        let mdate = match b.get("minutes_date").and_then(Value::as_str).map(str::trim) {
            Some("") => None,
            Some(d) if valid_date(d) => Some(d.to_string()),
            Some(_) => return Err(bad("Ngày biên bản không hợp lệ (yyyy-mm-dd)")),
            None => cu.as_ref().map(|c| vs(c, "minutes_date")).filter(|s| !s.is_empty()),
        };
        // Có số biên bản thì phải có ngày, và ngược lại: một nửa biên bản thì không tra cứu được.
        if mno.is_some() != mdate.is_some() {
            return Err(bad("Biên bản phải có cả số và ngày"));
        }
        let now = now_str();
        match id {
            Some(vid) => {
                self.exec(
                    "UPDATE hrm_rule_violations SET user_id = ?, rule_id = ?, date = ?, description = ?, form = ?, minutes_no = ?, minutes_date = ?, updated_at = ? \
                     WHERE id = ? AND deleted_at IS NULL",
                    &[json!(uid), json!(rid), json!(date), json!(desc), json!(form), json!(mno), json!(mdate), json!(now), json!(vid)],
                )
                .await?;
                self.audit(Some(u.id), "hrm.rule_violation.update", "hrm_rule_violation", Some(vid), "Sửa một lần vi phạm nội quy", None).await;
                Ok(json!({"ok": true, "id": vid}))
            }
            None => {
                self.exec(
                    "INSERT INTO hrm_rule_violations (user_id, rule_id, date, description, form, minutes_no, minutes_date, created_by, created_at, updated_at) \
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[json!(uid), json!(rid), json!(date), json!(desc), json!(form), json!(mno), json!(mdate), json!(u.id), json!(now), json!(now)],
                )
                .await?;
                let vid = self.count("SELECT id FROM hrm_rule_violations ORDER BY id DESC LIMIT 1", &[]).await?;
                self.audit(Some(u.id), "hrm.rule_violation.create", "hrm_rule_violation", Some(vid), "Ghi một lần vi phạm nội quy", None).await;
                Ok(json!({"ok": true, "id": vid}))
            }
        }
    }

    /// Đánh dấu đã xử lý xong (kèm ghi chú). Tách khỏi `save` vì đây là một bước nghiệp vụ riêng.
    pub async fn rule_violation_handle(&self, u: &User, vid: i64, b: &Value) -> R<Value> {
        if !Self::can_manage(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự ghi được sổ vi phạm nội quy"));
        }
        let note = txt(b, "note", 2000);
        let n = self
            .exec(
                "UPDATE hrm_rule_violations SET handled_at = ?, handled_note = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND handled_at IS NULL",
                &[json!(now_str()), json!(note), json!(now_str()), json!(vid)],
            )
            .await?;
        if n == 0 {
            return Err(not_found("Không tìm thấy lần vi phạm chưa xử lý"));
        }
        self.audit(Some(u.id), "hrm.rule_violation.handle", "hrm_rule_violation", Some(vid), "Đánh dấu đã xử lý vi phạm nội quy", None).await;
        Ok(json!({"ok": true}))
    }

    pub async fn rule_violation_delete(&self, u: &User, vid: i64) -> R<Value> {
        if !Self::can_manage(u) {
            return Err(forbidden("Chỉ người quản lý nhân sự ghi được sổ vi phạm nội quy"));
        }
        let n = self.exec("UPDATE hrm_rule_violations SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[json!(now_str()), json!(vid)]).await?;
        if n == 0 {
            return Err(not_found("Không tìm thấy lần vi phạm"));
        }
        self.audit(Some(u.id), "hrm.rule_violation.delete", "hrm_rule_violation", Some(vid), "Xóa một lần vi phạm nội quy", None).await;
        Ok(json!({"ok": true}))
    }
}

// ───────────────────────── tuyến ─────────────────────────

pub(super) async fn catalog(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let all = q.get("all").map(|x| x == "1" || x == "true").unwrap_or(false) && HrmService::can_manage(&u);
    ok(e(svc.rule_catalog(&u, all).await)?)
}

pub(super) async fn group_create(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_group_save(&u, None, &b).await)?)
}

pub(super) async fn group_update(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_group_save(&u, Some(id_param(&gid)?), &b).await)?)
}

pub(super) async fn group_delete(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<String>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_group_delete(&u, id_param(&gid)?).await)?)
}

pub(super) async fn rule_create(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_save(&u, None, &b).await)?)
}

pub(super) async fn rule_update(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_save(&u, Some(id_param(&rid)?), &b).await)?)
}

pub(super) async fn rule_delete(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_delete(&u, id_param(&rid)?).await)?)
}

pub(super) async fn viol_list(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(e(svc.rule_violations(&u, &q).await)?)
}

pub(super) async fn viol_create(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_violation_save(&u, None, &b).await)?)
}

pub(super) async fn viol_update(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(vid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_violation_save(&u, Some(id_param(&vid)?), &b).await)?)
}

pub(super) async fn viol_handle(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(vid): Path<String>, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let b = b.map(|Json(v)| v).unwrap_or(Value::Null);
    ok(e(svc.rule_violation_handle(&u, id_param(&vid)?, &b).await)?)
}

pub(super) async fn viol_delete(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(vid): Path<String>) -> Out {
    guard_csrf(&h)?;
    ok(e(svc.rule_violation_delete(&u, id_param(&vid)?).await)?)
}
