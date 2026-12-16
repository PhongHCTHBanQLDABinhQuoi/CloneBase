# Module workflow (Quy trình) — Rust, WAVE 8.2

Mã: `platform-rust/crates/platform-web/src/workflow.rs` và `workflow/` (`engine`, `jobs`, `tpl`, `extras`, `fields`,
`kit`, `cron`). Không cần migration mới: dùng bảng `wf_*` có sẵn.

## Đã native
Mẫu quy trình, vòng đời phiếu, sửa phiếu, checklist, liên kết đề xuất, tạo công việc, trình ký, khóa tệp, lưu trữ,
nhãn, người theo dõi, thao tác hàng loạt, nhập Excel/CSV, báo cáo/thống kê, 13 quy trình nạp sẵn.

## Tác vụ nền (`cron.rs`)
- 01:35 tự lưu trữ phiếu đã kết thúc (theo `auto_archive_days` của quy trình).
- 08:05 ngày làm việc: nhắc phiếu quá hạn bước, mỗi phiếu tối đa một lần/ngày.
- Chạy trễ 5 phút so với Node để không nhắc đôi khi hai bên dùng chung `app.db`. Tắt: `DISABLE_JOBS=true`.

## Còn ở Node
- Mẫu in Word: tải mẫu gợi ý, thêm mẫu, in phiếu (cần crate đọc/ghi zip cho `.docx`, thuộc lane Nền).
- Gửi email theo mẫu quy trình: cấu hình được lưu, Rust không gửi thư (kể cả sự kiện quá hạn).

## Kiểm thử
- Contract `requests-workflow` qua cổng Rust: 150/150 (16/12/2026), với hai điều kiện ở mục "Nợ của Nền".
- `WF_TEST_DB=<DB thử> .\build.ps1 test -p platform-web workflow '--' --include-ignored` chạy cả tác vụ nền.
  Test này sửa dữ liệu, chỉ trỏ vào DB thử.

## Nợ của Nền (phát hiện khi chạy gate)
1. `platform-core/src/migrate.rs`: `apply_tolerant` tách câu theo `;` kể cả trong chú thích, gateway sập khi khởi
   động trên DB mà Node đã tạo cột trước (`near "chỉ": syntax error`, `0006_tasks_full.sql`). Bản vá:
   `song-song/nen-migrate-comment-split.patch`.
2. `GET /api/auth/me` (`auth.rs`) không trả `department_id` như Node; bộ contract dùng trường này khi tạo quy trình.
