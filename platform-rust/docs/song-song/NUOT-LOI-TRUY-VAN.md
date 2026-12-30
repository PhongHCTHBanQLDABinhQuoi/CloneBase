# Nuốt lỗi truy vấn — kiểm kê ngày 30/12/2026

Lỗi nuốt biến **lỗi SQL** thành **"không có dữ liệu"**. Hai thứ đó khác hẳn nhau.

## Cách đo

1. Quét `platform-web/src/` (bỏ mô-đun kiểm thử), lấy mọi truy vấn hoặc lệnh ghi có kết quả đi vào `.ok()`,
   `.unwrap_or*()`, `if let` / `let … else`, `let _ =`, `.is_ok()`, hoặc `.map…` rồi nuốt.
2. Cho SQLite `EXPLAIN` từng câu SQL tĩnh trên lược đồ mà cổng kiểm dựng ra (Node + Rust cùng một CSDL).
   Cách này bắt được câu sai tên bảng, tên cột — đúng kiểu lỗi của minh chứng KPI.

**Giới hạn:** 27 chỗ có SQL ghép động nên chưa `EXPLAIN` được. `EXPLAIN` không bắt lỗi lúc chạy (khoá CSDL,
vi phạm ràng buộc, sai kiểu khi đọc cột). Lược đồ đo là của hai bên gộp lại, chưa đo CSDL chỉ có Rust dựng.
Số dòng theo mã tại thời điểm quét. Phân loại làm theo quy tắc tự động (tên hàm, loại câu lệnh), tôi chưa đọc
tay từng chỗ: lane nhận việc cần đọc lại trước khi vá.

## Đã vá trong tuyến này

| Tệp | Hàm | Trước | Sau |
|---|---|---|---|
| `kpi/evidence.rs` | `raw_evidence` (công việc) | Chọn cột `tasks.code` không tồn tại, luôn rỗng | Bỏ cột; lỗi trả lên |
| `kpi/evidence.rs` | `raw_evidence` (nghỉ phép) | Chọn cột `to_requests.code` không tồn tại, luôn rỗng | Lấy `type_name`; lỗi trả lên |
| `kpi/evidence.rs` | `raw_evidence` (họp, sáng kiến) | Nuốt lỗi | Lỗi trả lên |

## Còn đang hỏng thật (phát tuyến riêng)

`workflow.rs` `seed_perms` ghi `role_permissions (role, perm_code)`, bảng chỉ có `role_id`. Quyền mặc định của
Quy trình cho Giám đốc và Trưởng phòng **không bao giờ được Rust gieo**. Hậu quả là thiếu quyền, không phải thừa.
Hiện Node gieo hộ trên CSDL dùng chung (`server/modules/workflow/index.js`, `roleDefaults`); bỏ Node thì mất.

## Ảnh chụp cũ vẫn giữ danh sách rỗng

Phiếu tháng đã duyệt bằng bản Rust trước bản vá đã lưu `tasks: []`, `leave: []` vào `result_json.evidence`.
Bản vá **không sửa** các ảnh chụp đó: màn hình vẫn báo không có công việc, không có ngày nghỉ. Cần người quyết
cách xử lý (xem lại số liệu hiện tại, hoặc chụp lại).

## Bảng

Che lỗi (đọc): 59, Lành: 49, Che lỗi (ghi): 36, Che lỗi (ghi phụ): 21, HỎNG NGAY: 1. Bảng này không phải danh sách đầy đủ: một phần được
ghi riêng ngoài kho.

| Tệp (`platform-web/src/`) | Dòng | Hàm | Cách nuốt | Phân loại | Lý do |
|---|---|---|---|---|---|
| `workflow.rs` | 556 | `seed_perms` | `let _ =` | HỎNG NGAY | Câu lệnh lỗi trên lược đồ thật (`table role_permissions has no column named role`), lỗi bị nuốt |
| `admin/platform.rs` | 64 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `admin/platform.rs` | 809 | `usage` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_audits.rs` | 77 | `notify_audit` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `assets_audits.rs` | 391 | `audit_scan` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_audits.rs` | 392 | `audit_scan` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_http.rs` | 68 | `settings_json` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `assets_http.rs` | 86 | `list_rows` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_http.rs` | 366 | `row_by_id` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_http.rs` | 819 | `rows_of` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_http.rs` | 1023 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `assets_http.rs` | 1042 | `notify_asset` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `assets_http.rs` | 1279 | `asset_update` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_http.rs` | 1390 | `assets_mine` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_moves.rs` | 51 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `assets_moves.rs` | 57 | `dept_name` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `assets_moves.rs` | 63 | `loc_name` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `assets_moves.rs` | 114 | `notify_move` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `assets_moves.rs` | 224 | `store_location` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_moves.rs` | 683 | `setting_str` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `assets_moves.rs` | 734 | `one_of_sql` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_moves.rs` | 986 | `move_complete` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_reports.rs` | 278 | `movements_inner` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_reports.rs` | 382 | `dep_close` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `assets_reports.rs` | 419 | `dep_close` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `assets_reports.rs` | 469 | `remind_maintenance` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `assets_reports.rs` | 501 | `remind_maintenance` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `attendance/r_ext.rs` | 270 | `loc_update` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `attendance/r_ext.rs` | 855 | `conf_mine` | `.unwrap_or()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `attendance/r_requests.rs` | 1079 | `ot_confirm_actual` | `.unwrap_or()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `attendance/svc.rs` | 203 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `attendance/svc.rs` | 215 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `attendance/svc.rs` | 227 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `attendance/svc.rs` | 306 | `name_of` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `attendance/svc.rs` | 516 | `raw_setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `automation.rs` | 502 | `user_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `booking.rs` | 338 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `booking/extra.rs` | 128 | `sla_hours` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `chat.rs` | 275 | `user_name` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `chat/extra.rs` | 686 | `assist_cfg` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `citizen/mod.rs` | 867 | `user_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `citizen/mod.rs` | 874 | `dept_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `core_comments.rs` | 307 | `add` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `delegation.rs` | 567 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `delegation/overview.rs` | 17 | `names` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `docs.rs` | 318 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `docs.rs` | 337 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `esign.rs` | 334 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `esign/ext.rs` | 59 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `goals.rs` | 520 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `goals/ext.rs` | 106 | `unreviewed_score` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `goals/ext.rs` | 224 | `review_put` | `if let` / `let … else` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `gpmb.rs` | 349 | `team_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `gpmb.rs` | 355 | `user_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `gpmb.rs` | 381 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `gpmb/cases.rs` | 55 | `touch` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `gpmb/cases.rs` | 847 | `put_workflow` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `gpmb/extra.rs` | 201 | `run_reminders` | `.unwrap_or()` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `gpmb/extra.rs` | 216 | `run_reminders` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `hrm.rs` | 543 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `hrm.rs` | 581 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `hrm.rs` | 673 | `remind_days_of` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `hrm.rs` | 676 | `remind_days_of` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `hrm/h3.rs` | 712 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `ipm.rs` | 416 | `name_of_user` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `ipm.rs` | 422 | `dept_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `ipm.rs` | 802 | `run_reminders` | `.unwrap_or()` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `ipm.rs` | 824 | `run_reminders` | `.unwrap_or()` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `kpi.rs` | 931 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `kpi.rs` | 1037 | `criticism_count` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `kpi.rs` | 1184 | `suggestions` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `kpi.rs` | 1195 | `task_stats` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `kpi.rs` | 1991 | `after_eval` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `kpi.rs` | 2050 | `period_update` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `kpi.rs` | 2244 | `viol_update` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `kpi/annual.rs` | 119 | `config` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `kpi/quarter.rs` | 579 | `sync_list` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `kpi/quarter.rs` | 634 | `meeting_violations` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `kpi/quarter.rs` | 673 | `confirm_one` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `kpi/quarter.rs` | 699 | `notify_violation` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `kpi/util.rs` | 35 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `kpi/util.rs` | 66 | `dept_name` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `meetings.rs` | 543 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `meetings.rs` | 1262 | `meta` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `meetings.rs` | 2122 | `attendance` | `if let` / `let … else` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `meetings/ext.rs` | 16 | `setting_str` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `meetings/ext.rs` | 202 | `users_on_leave` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `meetings/extra.rs` | 551 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `meetings/goi6.rs` | 95 | `availability` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `meetings/series_api.rs` | 243 | `horizon` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `meetings/series_api.rs` | 1466 | `series_preview` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `news.rs` | 246 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `news.rs` | 249 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `news.rs` | 551 | `notify` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `onboarding.rs` | 133 | `name_of` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `onboarding.rs` | 237 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `onboarding.rs` | 259 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `onboarding.rs` | 464 | `refresh_process` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 473 | `refresh_process` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 494 | `apply_task_status_inner` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 509 | `apply_task_status_inner` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 512 | `apply_task_status_inner` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 515 | `apply_task_status_inner` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 531 | `reconcile` | `.unwrap_or()` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 722 | `settings_put` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 728 | `settings_put` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 745 | `run_probation_reminders` | `.unwrap_or()` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 772 | `scheduler_tick` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 929 | `template_item_add` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `onboarding.rs` | 1039 | `template_copy` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1060 | `template_reorder` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1245 | `start_process` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1427 | `process_item_add` | `.map…` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `onboarding.rs` | 1435 | `process_item_add` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1438 | `process_item_add` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1506 | `item_put` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1512 | `item_put` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1519 | `item_put` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1626 | `item_start` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1666 | `linked_change` | `.unwrap_or()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `onboarding.rs` | 1722 | `on_change_decided` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `onboarding.rs` | 1733 | `on_change_decided` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `onboarding.rs` | 1739 | `on_change_decided` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `payroll/cfg.rs` | 85 | `load` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `payroll/svc.rs` | 727 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `portal.rs` | 226 | `seniority` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `portal.rs` | 285 | `person` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `portal.rs` | 1009 | `app_url` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `portal.rs` | 1061 | `full_name` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `recruit.rs` | 641 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `recruit.rs` | 845 | `mail_candidate` | `.is_ok()` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `recruit/approval.rs` | 22 | `state` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `recruit/campaign.rs` | 1838 | `transfer` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `requests/flow.rs` | 448 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `requests/flow.rs` | 704 | `promote_queued` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `requests/flow.rs` | 830 | `issue_counter` | `.unwrap_or()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `requests/util.rs` | 152 | `name_of` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `requests/util.rs` | 187 | `dept_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `requests/util.rs` | 368 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `tables_http.rs` | 765 | `reindex_with` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `tables_http.rs` | 1488 | `load_view` | `if let` / `let … else` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `tables_svc.rs` | 289 | `user_name` | `.map…` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `tables_svc.rs` | 1406 | `hist` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `tables_svc.rs` | 1445 | `insert_record` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `tables_svc.rs` | 1473 | `update_record` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `tables_svc.rs` | 1491 | `reindex_all` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `timeoff/bal.rs` | 270 | `calendar` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/bal.rs` | 767 | `overview` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 50 | `name_of` | `.ok()` | Lành | Chỉ tra tên hiển thị, hỏng thì để trống |
| `timeoff/fund.rs` | 285 | `bal_row` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `timeoff/fund.rs` | 313 | `ledger_sum` | `.unwrap_or()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 493 | `allocations_of` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 555 | `balance` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 598 | `balance` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 617 | `comp_balance` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/fund.rs` | 618 | `comp_balance` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/req.rs` | 77 | `req_dates` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/tpl.rs` | 63 | `setting` | `.ok()` | Lành | Đọc cấu hình, không có thì dùng mặc định (lỗi đọc cũng ra mặc định) |
| `timeoff/tpl.rs` | 160 | `build_data` | `.ok()` | Che lỗi (đọc) | Lỗi SQL thành "không tìm thấy" hoặc bỏ qua một phần việc |
| `timeoff/tpl.rs` | 162 | `build_data` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/util.rs` | 209 | `load` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
| `timeoff/util.rs` | 401 | `notify` | `let _ =` | Che lỗi (ghi phụ) | Mất nhật ký hoặc thông báo mà không ai biết |
| `training/http.rs` | 600 | `set_graders` | `let _ =` | Che lỗi (ghi) | Ghi hỏng nhưng luồng vẫn chạy tiếp như đã ghi xong |
| `workflow.rs` | 548 | `seed_perms` | `let _ =` | Che lỗi (ghi) | Gieo lúc khởi động hỏng thì không ai biết |
| `workflow.rs` | 553 | `seed_perms` | `let _ =` | Che lỗi (ghi) | Gieo lúc khởi động hỏng thì không ai biết |
| `workflow/tpl.rs` | 57 | `meta` | `.unwrap_or_default()` | Che lỗi (đọc) | Lỗi SQL thành danh sách rỗng hoặc số 0 |
