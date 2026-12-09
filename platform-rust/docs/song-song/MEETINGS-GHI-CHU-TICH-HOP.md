# Meetings (Cuộc họp) — ghi chú tích hợp cho AI chính

Nhánh `module/meetings`. File duy nhất: `crates/platform-web/src/meetings.rs` (không sửa file chung nào).

## Cần AI chính làm khi merge (sau khi nền SQLite xong)
1. `Cargo.toml` platform-web: thêm feature `sqlite` cho `sqlx` (đã kiểm: build + 11 unit test xanh với `"postgres","sqlite","macros"`).
2. `main.rs`: `mod meetings;` → tạo `MeetingService::new(sqlite_pool)`, `meetings::seed_perms(&pool)`,
   `registry.register("meeting", Arc::new(meetings::MeetingEntity::new(svc.clone())))`,
   `.merge(meetings::routes_with(svc))` — CHỈ khi `meetings` nằm trong `PORTED_MODULES`.
   Routes dùng `Extension<MeetingService>` + `AuthUser` nên không cần thêm field vào `AppState`.
3. `migrate.rs`: không cần — không thêm bảng/migration nào (đọc/ghi thẳng `mt_*` của Node).
4. `demo.html`: tab UI chưa làm.

## CHƯA port — KHÔNG bật `meetings` vào PORTED_MODULES khi còn thiếu (lỗi 405/nuốt tuyến §3.1)
- `series.js`: toàn bộ `/api/meetings/series*`, sửa/hủy `scope=following` (hiện trả 501).
- `ext.js` (đợt 3): chương trình họp, chuẩn bị, ghi chú, biểu quyết, khách mời, mẫu .docx, thống kê, bàn giao.
- `POST /conclusions/{cid}/assign` và `assign` khi tạo kết luận (cần tasks ghi được trên SQLite).
- `?format=xlsx`; chặn trùng với phân hệ `booking`; thông báo/audit/sự kiện `meeting.*`/đính kèm tệp (chờ hạ tầng + cầu nối sự kiện §3.3 mục 5).
Nếu muốn bật sớm: proxy các tuyến chưa có sang Node bằng danh sách tuyến cụ thể, không dùng `{id}` rộng.

## Kiểm
`cargo test -p platform-web meetings` (logic quyền/thời gian/CSV + SQLite bộ nhớ: trùng phòng, lọc hiển thị, đồng bộ thành viên).
Chưa chạy được `tests/contract/meetings-booking` qua cổng (chờ nền).

## Đợt 2 (series — động cơ quy tắc)
`meetings/series.rs`: `rule_dates`, `rule_text`, `normalize_rule`, `Calendar` (đọc `holidays` + `settings.work.saturday` của Node) — 8 test xanh.
Còn lại của series: sinh/gỡ/bố trí lại từng lần (`generate`, `healIssues`, `removeOccurrence`), CRUD `/series*`, tạm dừng/kết thúc,
lịch cố định hằng tuần, tác vụ hằng ngày `generateAll` (cần scheduler + thông báo của lane Nền; `usersWithRole` cần đọc `user_roles`).
