# Rà soát bản vẽ cũ: Đào tạo & Bồi dưỡng (`training`)

> **Bản vẽ:** `platform-rust/mockups/training.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/training/` (**20 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/training.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `training.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Đào tạo & Quy chế nội bộ (Training) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | AttemptView.vue, CertificateModal.vue, CourseDetail.vue, CourseFormModal.vue, CourseLearners.vue, CoursesTab.vue, EnrollModal.vue, GradingTab.vue, LearnView.vue, LessonFormModal.vue, MyTab.vue, PlanDetail.vue, PlanFormModal.vue, PlanItemModal.vue, PlansTab.vue, ... (+5 tệp) | Tổng cộng **20 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/training.html`:
- Tiêu đề: Đào tạo & Quy chế nội bộ (Training)
- Tiêu đề: Nghiệp vụ Văn thư theo NĐ 30/2020 (Bắt buộc)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Bạn chưa được gán khóa học nào`
- `D1 · training`
- `Đào tạo & Quy chế nội bộ (Training)`
- `Design System`
- `Tiêu đề / Nội dung chính *`
- `Workplace`
- `Xem chi tiết`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/training/` không xuất hiện trong `training.html`)*
- `Bài học`
- `Bài kiểm tra`
- `Cần hoàn thành`
- `Chi tiết`
- `Chờ chấm`
- `Chọn từng người`
- `Chứng nhận`
- `Đã chấm`
- `Đã hoàn thành`
- `Đang học`
- `Điểm`
- `Điểm TB`
- `Đúng`
- `Ghi danh`
- `Giờ đã học`
- `Hạn`
- `Báo trưởng phòng khi quá hạn`
- `Bắt buộc`
- `Bắt buộc để hoàn thành khóa`
- `Biến dùng được:`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `Nộp bài`
- `Xác nhận đã đọc`
- `Bắt đầu làm bài`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **20 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `training.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
