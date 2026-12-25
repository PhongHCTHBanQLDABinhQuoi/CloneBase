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

#[cfg(test)]
mod tests {
    #[test]
    fn moi_mau_dung_su_kien_co_that_va_cau_hinh_hop_le() {
        for t in super::list() {
            let event = t["rule"]["event"].as_str().unwrap();
            assert!(super::super::schedule::EVENTS.iter().any(|e| e.0 == event), "{event}");
            assert!(super::super::schedule::normalize(event, &t["rule"]["schedule"]).is_ok(), "{event}");
        }
    }
}
