# Đặc tả UI: Trung tâm Thông báo (SSE) & Tìm kiếm Toàn cục (`notifications-search`)

> **Phạm vi:** Hai bề mặt giao diện dùng chung cho toàn bộ `platform-web` (gắn trên Topbar của App Shell), kết nối với dịch vụ `notify` (SSE `/api/events`) và `Module::search(ctx, user, q)`.  
> **Mockup tương tác:** [`../../mockups/notifications-search.html`](../../mockups/notifications-search.html).  
> **Ranh giới bảo mật:** Thông báo & kết quả tìm kiếm không bao giờ chép nội dung nhạy cảm (tin nhắn riêng 1-1, phiếu lương, CCCD/thông tin công dân, nội dung văn bản mật); luôn lọc quyền per-object ở backend trước khi trả kết quả.

---

## 1. Trung tâm Thông báo Tương tác (Actionable Notification Drawer)

1. **Phân nhóm & Lọc:**
   - **Cần xử lý (`action: true`):** Các đề xuất đến lượt duyệt (gồm cả duyệt thay mặt), công việc chờ duyệt hoàn thành/gia hạn, lời mời họp chờ RSVP. Cho phép bấm xử lý nhanh ngay trên thẻ thông báo hoặc mở thẳng chi tiết.
   - **Chưa đọc / Tất cả / Theo phân hệ:** Bộ lọc nhanh + nút *"Đánh dấu đã đọc tất cả"*.
2. **Trạng thái kết nối SSE (`/api/events`):**
   - Chỉ báo trạng thái kết nối trực tiếp nhẹ nhàng (`Đã kết nối` / `Đang kết nối lại`), tôn trọng `prefers-reduced-motion`.
3. **Cài đặt nhận Email theo nhóm (`categoryOf(type)`):**
   - Cho phép người dùng tự bật/tắt thông báo email cho từng nhóm (`requests`, `tasks`, `meetings`, `comment`, `news`) mà không lộ cấu hình SMTP của hệ thống.

---

## 2. Tìm kiếm Toàn cục (`Ctrl+K` / Global Search)

1. **Nhóm kết quả theo Phân hệ:** Hiển thị tối đa 5 kết quả/module với liên kết nội bộ chuẩn (`/requests/:id`, `/tasks/:id`, `/meetings/:id`, `/tables/:id`).
2. **Cô lập quyền:** Mỗi module tự lọc `Module::search` theo `user`; tài khoản khách bị chặn theo `GUEST_BLOCKED_MODULES`; không trả dữ liệu từ mục riêng tư (`my-note`, hội thoại không tham gia, mục tiêu `custom`).

---

## 3. API tham chiếu

- `GET /api/notifications` (hỗ trợ `?action=1&unread=1&module=`), `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`
- `GET/PUT /api/notifications/prefs` (cài đặt nhận email theo nhóm)
- `GET /api/events` (SSE stream thời gian thực)
- `GET /api/portal/search?q=` (tìm kiếm hợp nhất non-PII)
