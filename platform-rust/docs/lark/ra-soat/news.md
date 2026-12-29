# Rà soát bản vẽ cũ: Bảng tin – Tri thức (`news`)

> **Bản vẽ:** `platform-rust/mockups/news.html` (**247 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/news/` (**10 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/news.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `news.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Bảng tin nội bộ & Tri thức (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 247 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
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


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/news.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 4 khu vực của `NewsView.vue` (`Bảng tin`, `Kênh nội bộ`, `Kho tri thức`, `Trang đơn vị`), 5 loại bài mẫu (kèm bình chọn trực tiếp), drawer xem bài và modal `Đăng bài mới`.
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
