//! Mẫu luật dựng sẵn liên phân hệ dùng sự kiện theo lịch và theo dõi dữ liệu. Để riêng khỏi `/templates`
//! (danh sách đó giữ đúng như bản Node).

use serde_json::{json, Value};

fn notify(who: &str, title: &str, body: &str) -> Value {
    json!({ "type": "notify", "config": { "recipients": [{ "kind": "var", "field": who }], "title": title, "body": body, "link": "" } })
}

fn item(key: &str, title: &str, description: &str, event: &str, schedule: Value, actions: Vec<Value>) -> Value {
    json!({ "key": key, "title": title, "description": description,
        "rule": { "name": title, "event": event, "schedule": schedule, "conditions": { "match": "all", "groups": [] }, "actions": actions } })
}

pub fn list() -> Vec<Value> {
    vec![
        item("task_overdue_remind", "Công việc quá hạn thì nhắc người chủ trì và người giao",
            "Ngay khi một công việc qua hạn mà chưa xong, gửi thông báo cho người chủ trì và người giao việc.",
            "schedule.on.task_overdue", json!({}),
            vec![notify("assignee_id", "Công việc đã quá hạn: {{title}}", "Hạn {{due_date|date}}. Đề nghị cập nhật tiến độ."),
                 notify("assigner_id", "Việc bạn giao đã quá hạn: {{title}}", "Hạn {{due_date|date}}.")]),
        item("task_due_soon", "Nhắc trước hạn công việc 2 ngày",
            "Mỗi sáng, nhắc người chủ trì các công việc còn 2 ngày là đến hạn.",
            "schedule.date_reminder", json!({ "time": "08:00", "days_before": 2, "source": "task" }),
            vec![notify("assignee_id", "Sắp đến hạn: {{title}}", "Còn {{days_left}} ngày.")]),
        item("request_waiting", "Đề xuất chờ duyệt quá 3 ngày thì báo người đề xuất",
            "Đề xuất gửi đã quá 3 ngày mà chưa xong thì báo người đề xuất để đôn đốc.",
            "schedule.on.request_overdue", json!({ "days_before": 3 }),
            vec![notify("requester_id", "Đề xuất {{code}} vẫn đang chờ duyệt", "{{title}}")]),
        item("leave_created_head", "Có đơn nghỉ mới thì báo trưởng phòng",
            "Khi có đơn nghỉ mới, gửi thông báo cho trưởng phòng của người nộp đơn để bố trí người làm thay.",
            "schedule.on.leave_created", json!({}),
            vec![json!({ "type": "notify", "config": { "recipients": [{ "kind": "var_head", "field": "user_id" }], "title": "Đơn nghỉ mới: {{title}}", "body": "", "link": "" } })]),
        item("asset_assigned_ack", "Được cấp tài sản thì nhắc người nhận kiểm tra",
            "Khi có biên bản cấp phát hoặc điều chuyển, báo người nhận kiểm tra hiện trạng tài sản.",
            "schedule.on.asset_assigned", json!({}),
            vec![notify("to_user_id", "Bạn được giao tài sản {{code}}", "{{title}}. Đề nghị kiểm tra và xác nhận.")]),
    ]
}

/// Dòng 534 — BỘ KỊCH BẢN LIÊN ỨNG DỤNG dựng sẵn, cho những sự kiện **chưa mẫu nào dùng tới**:
/// ký số xong, văn bản đi phát hành, đơn công dân, hồ sơ bồi thường, cuộc họp, công việc xong,
/// phiếu quy trình xong, đề xuất bị trả lại.
///
/// Mỗi mẫu là một luật **chạy được ngay**, chỉ việc chọn người nhận cho đúng cơ quan. Không mẫu nào
/// tự gửi ra ngoài (không `webhook`): mẫu dựng sẵn mà gửi dữ liệu ra ngoài thì người bấm "dùng mẫu"
/// không kịp nhận ra mình vừa mở một đường ra.
fn mau(key: &str, title: &str, description: &str, event: &str, actions: Vec<Value>) -> Value {
    json!({ "key": key, "title": title, "description": description,
        "rule": { "name": title, "event": event, "conditions": { "match": "all", "groups": [] }, "actions": actions } })
}

fn bao(who: &str, title: &str, body: &str) -> Value {
    json!({ "type": "notify", "config": { "recipients": [{ "kind": "var", "field": who }], "title": title, "body": body, "link": "" } })
}

fn bao_truong_phong(who: &str, title: &str, body: &str) -> Value {
    json!({ "type": "notify", "config": { "recipients": [{ "kind": "var_head", "field": who }], "title": title, "body": body, "link": "" } })
}

fn giao_viec(title: &str, description: &str, who: &str, days: i64) -> Value {
    json!({ "type": "create_task", "config": { "title": title, "description": description,
        "assignee": { "kind": "var", "field": who }, "due": { "kind": "days", "days": days }, "priority": "normal" } })
}

pub fn list_lien_ung_dung() -> Vec<Value> {
    vec![
        mau("esign_done_notify", "Ký số xong thì báo người trình và trưởng phòng",
            "Khi một hồ sơ ký điện tử hoàn tất, báo ngay cho người trình ký và trưởng phòng của người đó, để kịp phát hành.",
            "esign.completed",
            vec![bao("actor_id", "Hồ sơ ký số đã hoàn tất: {{title}}", "Mã hồ sơ {{code}}."),
                 bao_truong_phong("actor_id", "Hồ sơ ký số đã hoàn tất: {{title}}", "Mã hồ sơ {{code}}.")]),
        mau("outgoing_issued_task", "Văn bản đi phát hành thì giao việc theo dõi thực hiện",
            "Khi một văn bản đi được phát hành, tự tạo công việc theo dõi thực hiện cho chính người phát hành, hạn 7 ngày.",
            "docs.outgoing.issued",
            vec![giao_viec("Theo dõi thực hiện văn bản {{number}}/{{symbol}}",
                    "Công việc tạo tự động khi văn bản “{{title}}” được phát hành.", "actor_id", 7)]),
        mau("petition_received_task", "Tiếp nhận đơn của công dân thì giao việc xử lý trong 10 ngày",
            "Khi tiếp nhận một đơn của công dân, tự tạo công việc xử lý cho người tiếp nhận với hạn 10 ngày, để không quá hạn giải quyết.",
            "citizen.petition.created",
            vec![giao_viec("Xử lý đơn {{code}}: {{title}}",
                    "Công việc tạo tự động khi tiếp nhận đơn. Hạn 10 ngày kể từ ngày tiếp nhận.", "actor_id", 10),
                 bao_truong_phong("actor_id", "Đã tiếp nhận đơn của công dân: {{title}}", "Mã đơn {{code}}.")]),
        mau("gpmb_case_notify", "Hồ sơ bồi thường đổi trạng thái thì báo trưởng phòng",
            "Khi một hồ sơ bồi thường, giải phóng mặt bằng được cập nhật trạng thái, báo trưởng phòng của người cập nhật.",
            "gpmb.case.updated",
            vec![bao_truong_phong("actor_id", "Hồ sơ bồi thường {{code}} chuyển sang “{{status}}”", "{{title}}")]),
        mau("meeting_created_chair", "Có cuộc họp mới thì nhắc người chủ trì chuẩn bị tài liệu",
            "Khi một cuộc họp được tạo, nhắc người chủ trì chuẩn bị tài liệu và chốt thành phần dự họp.",
            "meeting.created",
            vec![bao("chair_id", "Bạn chủ trì cuộc họp: {{title}}", "Bắt đầu {{start_at}}. Đề nghị chuẩn bị tài liệu và chốt thành phần.")]),
        mau("task_done_notify_assigner", "Công việc hoàn thành thì báo người giao việc",
            "Khi người thực hiện báo xong một công việc, báo lại người đã giao để nghiệm thu.",
            "task.done",
            vec![bao("actor_id", "Công việc đã hoàn thành: {{title}}", "Đề nghị kiểm tra và nghiệm thu.")]),
        mau("workflow_done_notify", "Phiếu quy trình hoàn thành thì báo người tạo phiếu",
            "Khi một phiếu quy trình chạy xong, báo người tạo phiếu để làm bước tiếp theo ngoài hệ thống (nếu có).",
            "workflow.done",
            vec![bao("actor_id", "Phiếu {{code}} đã hoàn thành", "{{title}} (quy trình {{template_name}}).")]),
        mau("request_returned_notify", "Đề xuất bị trả lại thì nhắc người đề xuất bổ sung",
            "Khi một đề xuất bị trả lại để bổ sung, nhắc ngay người đề xuất, kèm việc cần làm với hạn 3 ngày.",
            "request.returned",
            vec![bao("requester_id", "Đề xuất {{code}} bị trả lại để bổ sung", "{{title}}"),
                 giao_viec("Bổ sung đề xuất {{code}}", "Đề xuất “{{title}}” bị trả lại để bổ sung.", "requester_id", 3)]),
    ]
}

#[cfg(test)]
mod tests {
    /// Dòng 534 — mẫu liên ứng dụng phải dùng sự kiện CÓ THẬT, hành động có thật, và biến trong lời
    /// mẫu phải là trường mà chính sự kiện đó mang theo. Mẫu nói tới một trường sự kiện không có thì
    /// người dùng mẫu nhận được thông báo có chỗ trống, không ai biết vì sao.
    #[test]
    fn mau_lien_ung_dung_dung_su_kien_truong_va_hanh_dong_co_that() {
        for t in super::list_lien_ung_dung() {
            let event = t["rule"]["event"].as_str().unwrap();
            let ev = super::super::EVENTS.iter().find(|e| e.0 == event).unwrap_or_else(|| panic!("sự kiện không có thật: {event}"));
            for a in t["rule"]["actions"].as_array().unwrap() {
                let kind = a["type"].as_str().unwrap();
                assert!(super::super::ACTIONS.iter().any(|x| x.0 == kind), "hành động không có thật: {kind}");
                // Biến trong tiêu đề / nội dung / người nhận phải nằm trong trường của sự kiện.
                let text = a["config"].to_string();
                let mut i = 0;
                while let Some(p) = text[i..].find("{{") {
                    let b = i + p + 2;
                    let Some(e) = text[b..].find("}}") else { break };
                    let ten = text[b..b + e].split('|').next().unwrap_or("").trim().to_string();
                    assert!(ev.3.contains(&ten.as_str()), "mẫu {} dùng biến “{ten}” mà sự kiện {event} không mang", t["key"]);
                    i = b + e + 2;
                }
                for r in a["config"]["recipients"].as_array().map(|v| v.as_slice()).unwrap_or(&[]) {
                    if let Some(f) = r["field"].as_str() {
                        assert!(ev.3.contains(&f), "mẫu {} gửi theo trường “{f}” mà sự kiện {event} không mang", t["key"]);
                    }
                }
                if let Some(f) = a["config"]["assignee"]["field"].as_str() {
                    assert!(ev.3.contains(&f), "mẫu {} giao việc theo trường “{f}” mà sự kiện {event} không mang", t["key"]);
                }
            }
        }
    }

    /// Mẫu dựng sẵn KHÔNG được tự mở đường gửi dữ liệu ra ngoài: người bấm "dùng mẫu" không kịp nhận ra.
    #[test]
    fn khong_mau_lien_ung_dung_nao_tu_gui_ra_ngoai() {
        for t in super::list_lien_ung_dung() {
            for a in t["rule"]["actions"].as_array().unwrap() {
                assert_ne!(a["type"].as_str(), Some("webhook"), "mẫu {} tự mở đường gửi ra ngoài", t["key"]);
            }
        }
    }

    #[test]
    fn moi_mau_dung_su_kien_co_that_va_cau_hinh_hop_le() {
        for t in super::list() {
            let event = t["rule"]["event"].as_str().unwrap();
            assert!(super::super::schedule::EVENTS.iter().any(|e| e.0 == event), "{event}");
            assert!(super::super::schedule::normalize(event, &t["rule"]["schedule"]).is_ok(), "{event}");
        }
    }
}
