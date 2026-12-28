# Rà soát bản vẽ cũ: Bảng tin – Tri thức (`news`)

> **Bản vẽ:** `platform-rust/mockups/news.html` (**247 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/news/` (**10 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/news.md`
> **Đánh giá nhanh:** **Lạc hậu vừa–nặng** — Đề nghị: **Cập nhật lớn**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `news.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Bảng tin nội bộ & Tri thức (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 247 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | NewsAdminModals.vue, NewsChannelsTab.vue, NewsKbCategories.vue, NewsKbTab.vue, NewsPeopleModal.vue, NewsPostDrawer.vue, NewsPostModal.vue, NewsSidebar.vue, NewsTopicsPanel.vue, NewsUnitTab.vue | Tổng cộng **10 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/news.html`:
- Tiêu đề: Bảng tin nội bộ & Hỏi đáp
- Tiêu đề: Kế hoạch kiểm kê tài sản công cuối năm 2026

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Đăng bài đầu tiên`
- `+ Đăng bài mới`
- `Bảng tin & Tri thức`
- `Bảng tin nội bộ & Hỏi đáp`
- `Bình luận (2):`
- `Chờ duyệt đăng`
- `Chờ duyệt đăng tin`
- `Chưa có bài viết nào trong kênh này`
- `Công việc`
- `D1 Full States`
- `Đánh dấu đã đọc tất cả`
- `Đề xuất`
- `Duyệt đăng bài`
- `Duyệt nhanh bài đăng · 375px`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/news/` không xuất hiện trong `news.html`)*
- `Ẩn bài`
- `Bài tri thức`
- `Bài viết / Tin tức`
- `Bảng xếp hạng`
- `Bình chọn`
- `Câu hỏi`
- `Chưa đọc`
- `Chưa xác nhận`
- `Chuyên mục`
- `Còn (ngày)`
- `Đã đọc`
- `Đã hủy`
- `Đã kết thúc`
- `Đã xác nhận`
- `+ Tạo`
- `Ai đã thích`
- `Ẩn danh`
- `Ảnh bìa (JPG, PNG, WebP)`
- `Bài nổi bật`
- `Bảng tin`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `NewsAdminModals.vue, NewsChannelsTab.vue, NewsKbCategories.vue, NewsKbTab.vue, NewsPeopleModal.vue, NewsPostDrawer.vue, NewsPostModal.vue, NewsSidebar.vue, NewsTopicsPanel.vue, NewsUnitTab.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **10 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `news.html` chỉ có **247 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
