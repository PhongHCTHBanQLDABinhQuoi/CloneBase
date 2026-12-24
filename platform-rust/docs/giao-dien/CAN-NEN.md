# Việc cần phiên Nền xử lý ở tệp dùng chung

| Phân hệ | Tệp | Cần đổi | Lý do |
|---|---|---|---|
| hrm | web/src/router/index.js | Thêm redirect `/hrm/:id(\\d+)` → `/hrm?uid=:id`, `/hrm/changes/:id` → `/hrm?tab=changes&change=:id`, `/hrm/decisions` → `/hrm?tab=decisions` | Link trong thông báo của backend đang rơi về /home |
| (timeoff và các view tự bọc) | web/src/App.vue hoặc view | `App.vue` đã bọc `AppShell`; view nào bọc thêm lần nữa sẽ lặp khung (cần kiểm trên trình duyệt) | AppShell không tự chống lồng |

## recruit
- router: thông báo backend trỏ tới `/recruit/campaigns/{id}[?tab=]`, `/recruit/plans/{id}`, `/recruit/requests[?scope=pending]` nhưng router chưa có (rơi về /home). Cần redirect sang `/recruit?tab=...` (hiện chỉ có `/recruit/scoring`).

## attendance
- router: thông báo backend trỏ tới `/attendance/requests?type=&open=`, `/attendance/schedule?group_id=&month=`, `/attendance/timesheet?month=&tab=confirm` nhưng router chỉ có `/attendance` (rơi về /home). Cần redirect 3 đường dẫn này về `/attendance` giữ nguyên query (trang đã đọc sẵn `type/open/group_id/month/tab`).
- ToastHost chỉ nhận tone `ok/danger/warn`; `AttachmentsPanel` (và một số view) đẩy `success/error` nên hiện dạng thông tin thường. Cần cho ToastHost nhận thêm 2 tên này.
