//! Thư theo sự kiện bước (port `sendEmails` của Node): chỉ XẾP HÀNG vào `email_queue`, tác vụ SMTP do Node chạy.
//! Người nhận chỉ là tài khoản nội bộ đang hoạt động; nội dung chỉ gồm thông tin chung, không gồm dữ liệu trường.

use super::*;

const VARS: [&str; 9] = ["ma_phieu", "so_phieu", "tieu_de", "quy_trinh", "buoc", "nguoi_xu_ly", "han_buoc", "nguoi_tao", "lien_ket"];

/// Thay `{{ ten_bien }}`; biến lạ giữ nguyên.
pub(super) fn fill(template: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = String::new();
    let mut rest = template;
    while let Some(a) = rest.find("{{") {
        let Some(len) = rest[a + 2..].find("}}") else { break };
        out.push_str(&rest[..a]);
        let name = rest[a + 2..a + 2 + len].trim();
        match VARS.contains(&name).then(|| vars.get(name)).flatten() {
            Some(v) => out.push_str(v),
            None => out.push_str(&rest[a..a + len + 4]),
        }
        rest = &rest[a + len + 4..];
    }
    out.push_str(rest);
    out
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// `step_id`, `assignee_id` lấy theo thời điểm xảy ra sự kiện (một giao dịch có thể chuyển nhiều bước).
pub(super) async fn send(db: &mut Db, jid: i64, event: &str, step_id: Option<i64>, assignee_id: Option<i64>) -> R<usize> {
    let Some(job) = db.row("SELECT * FROM wf_jobs WHERE id = ?", &p![jid]).await? else { return Ok(0) };
    let Some(tpl) = db.row("SELECT name, options, managers FROM wf_templates WHERE id = ?", &p![job["template_id"]]).await? else { return Ok(0) };
    let options: Value = serde_json::from_str(&s(&tpl, "options")).unwrap_or_default();
    let step = db.row("SELECT name, step_key FROM wf_steps WHERE id = ?", &p![step_id]).await?;
    let step_key = step.as_ref().map(|x| s(x, "step_key")).unwrap_or_default();
    let rules: Vec<Value> = options["email_rules"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["active"] != json!(false) && s(r, "event") == event && (s(r, "step_key").is_empty() || s(r, "step_key") == step_key))
        .cloned()
        .collect();
    if rules.is_empty() || !tpl::mail_configured(db).await? {
        return Ok(0);
    }
    let base = extras::setting_str(db, "mail.app_url", "").await?;
    let link = if base.is_empty() { String::new() } else { format!("{}/ui/workflow?job={jid}", base.trim_end_matches('/')) };
    let due = s(&job, "step_due_at");
    let creator = n(&job, "created_by");
    let vars: HashMap<&str, String> = [
        ("ma_phieu", s(&job, "code")),
        ("so_phieu", n(&job, "counter_no").filter(|x| *x > 0).map(|x| x.to_string()).unwrap_or_default()),
        ("tieu_de", s(&job, "title")),
        ("quy_trinh", s(&tpl, "name")),
        ("buoc", step.as_ref().map(|x| s(x, "name")).unwrap_or_default()),
        ("nguoi_xu_ly", db.name_of(assignee_id).await?),
        ("han_buoc", if due.len() >= 10 { format!("{}/{}/{}", &due[8..10], &due[5..7], &due[..4]) } else { String::new() }),
        ("nguoi_tao", db.name_of(creator).await?),
        ("lien_ket", link.clone()),
    ]
    .into_iter()
    .collect();
    let mut sent = 0;
    for r in rules {
        let to: Vec<String> = r["to"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect();
        let has = |k: &str| to.iter().any(|x| x == k);
        let mut ids = vec![];
        if has("assignee") {
            ids.extend(assignee_id);
        }
        if has("creator") {
            ids.extend(creator);
        }
        if has("followers") {
            ids.extend(db.ids("SELECT user_id FROM wf_job_followers WHERE job_id = ?", &p![jid]).await?);
        }
        if has("managers") {
            ids.extend(ids_of(&serde_json::from_str::<Value>(&s(&tpl, "managers")).unwrap_or_default()));
        }
        ids.sort_unstable();
        ids.dedup();
        let subject: String = fill(&s(&r, "subject"), &vars).replace(['\r', '\n'], " ").chars().take(300).collect();
        let text = fill(&s(&r, "body"), &vars);
        let button = if link.is_empty() { String::new() } else { format!("<p><a href=\"{}\">Mở phiếu</a></p>", esc(&link)) };
        let html = format!("<h3>{}</h3>{}{button}", esc(&subject), text.split("\n\n").filter(|p| !p.trim().is_empty()).map(|p| format!("<p>{}</p>", esc(p).replace('\n', "<br>"))).collect::<String>());
        for uid in ids {
            let Some(u) = db.row("SELECT email FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &p![uid]).await? else { continue };
            let email = s(&u, "email");
            if email.len() > 200 || !crate::recruit::email_ok(&email) {
                continue;
            }
            db.exec(
                "INSERT INTO email_queue (to_addr, user_id, kind, priority, subject, body_text, body_html, status, attempts, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, 'pending', 0, ?)",
                &p![email, uid, format!("workflow:{event}"), subject, text, html, now_str()],
            )
            .await?;
            sent += 1;
        }
    }
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fills_known_variables_only() {
        let v: HashMap<&str, String> = [("ma_phieu", "QT-1".to_string())].into_iter().collect();
        assert_eq!(fill("Phiếu {{ ma_phieu }} / {{la}} {{", &v), "Phiếu QT-1 / {{la}} {{");
    }
}
