# Đặc tả D1: Bảng tin nội bộ & Diễn đàn tri thức (`news`)

> **Phân hệ:** `news` (Bảng tin, Kênh nội bộ, Hỏi đáp & Kho tri thức) · **Đích triển khai:** `platform-rust` (`mod-news`)  
> **Đối chiếu:** Kế thừa toàn bộ tuyến Node đợt 3 (`89` tuyến gồm channels, kb, library, leaderboard, pages, prefs, report, roles, settings, sidebar, trash, read-all, duyệt bài trước khi đăng).  
> **Ranh giới bảo mật:** Chỉ phục vụ truyền thông nội bộ, tin tức, hỏi đáp chuyên môn và sự kiện cơ quan (non-PII). Kênh riêng (`private channel`) kiểm tra tư cách thành viên ở backend.

---

## 1. Luồng nghiệp vụ & Điểm cảm hứng Lark (Lark Moments / Townhall)

1. **Dòng tin thống nhất theo Kênh (`Channels` + `Feed`):** Chuyển đổi nhanh giữa *Trang chủ Bảng tin*, *Tin chính thức cần duyệt*, *Hỏi đáp (Q&A có bình chọn & chấp thuận đáp án)*, *Kho tri thức (KB)*, *Sự kiện & Bình chọn*.
2. **Duyệt bài trước khi xuất bản:** Bài tin tức chính thức đi qua trạng thái `pending_review` → người có quyền `news.approve` duyệt đăng hoặc trả lại kèm ghi chú (kèm thẻ duyệt nhanh).
3. **Đọc & Tương tác:** Thả cảm xúc chuẩn hóa (không emoji rời trong nút điều hướng, dùng SVG icon), bình luận nhiều tầng, đánh dấu *"Đã đọc tất cả"* (`read-all`), thống kê lượt mở bài, và bảng xếp hạng đóng góp tri thức.
4. **Bộ trạng thái D1 đầy đủ:** Danh sách + lọc theo kênh/loại bài + sắp xếp mới nhất/nhiều tương tác; Chi tiết bài viết + bình luận; Form soạn/sửa bài (có hẹn giờ đăng & tắt bình luận); Trạng thái rỗng; Lỗi tải/lỗi 403 kênh riêng; Loading skeleton; Responsive `≤ 768px`.

---

## 2. Trường dữ liệu & API chính

- **Bảng cốt lõi kế thừa:** `news_posts`, `news_channels`, `news_comments`, `news_polls`, `news_kb_articles`, `news_reads`.
- **Tuyến API cần đủ cho Rust (`PORTED_MODULES=news`):**
  - Đọc & quản trị danh mục: `GET /api/news`, `GET /api/news/:id`, `PUT /api/news/:id`, `DELETE /api/news/:id`, `GET/POST /api/news/channels`, `GET /api/news/counts`, `GET/POST /api/news/kb`, `GET/POST /api/news/library`, `GET /api/news/leaderboard`, `GET /api/news/pages`, `GET/PUT /api/news/prefs`, `GET /api/news/report`, `GET /api/news/roles`, `GET/PUT /api/news/settings`, `GET /api/news/sidebar`, `GET /api/news/trash`, `POST /api/news/read-all`.
  - Duyệt bài: `POST /api/news/:id/approve`, `POST /api/news/:id/reject` (kèm kiểm quyền `news.approve` và thẻ duyệt nhanh).
