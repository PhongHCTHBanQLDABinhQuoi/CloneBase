# Rà soát bản vẽ cũ: Mục tiêu OKR (`goals`)

> **Bản vẽ:** `platform-rust/mockups/goals.html` (**162 dòng**, cập nhật lần cuối **2026-12-10**)
> **Giao diện thật:** `platform-rust/web/src/views/goals/` (**11 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/goals.md`
> **Đánh giá nhanh:** **Lạc hậu vừa–nặng** — Đề nghị: **Cập nhật lớn**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `goals.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Mục tiêu & OKR (D1 1-1) — Mockup bql-platform | — |
| Kích thước | 162 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | CheckinModal.vue, GoalDetail.vue, GoalFormModal.vue, goalsShared.js, GoalTreeNode.vue, ImportModal.vue, KrFormModal.vue, PeriodsTab.vue, ProgressBar.vue, ScoreboardTab.vue, TaskLinkModal.vue | Tổng cộng **11 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/goals.html`:
- Tiêu đề: Mục tiêu & OKR theo Ban – Phòng
- Tiêu đề: Tạo Mục tiêu & Kết quả then chốt (KR)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Thêm mục tiêu`
- `Báo chậm`
- `Cả năm 2026`
- `Cập nhật 92%`
- `Cây OKR (Chi tiết)`
- `Check-in tiến độ`
- `Chu kỳ *`
- `Chưa khởi tạo cây OKR cho Quý I/2027`
- `Cổng thông tin`
- `D1 · goals`
- `Design System`
- `Đồng bộ từ Công việc`
- `KPI QĐ 09`
- `KR1 (Trọng số 100%)`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/goals/` không xuất hiện trong `goals.html`)*
- `Cá nhân`
- `Cấp Ban`
- `Cấp phòng`
- `Chệch hướng`
- `Có rủi ro`
- `Đã đánh giá`
- `Đã hoàn thành`
- `Đã hủy`
- `Đang mở`
- `Đang thực hiện`
- `Đánh giá TB`
- `Đến ngày`
- `Điểm`
- `Đúng hướng`
- `Giao việc mới`
- `Hạng`
- `Cấp`
- `Cập nhật`
- `Cấu hình`
- `Chia sẻ`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `CheckinModal.vue, GoalDetail.vue, GoalFormModal.vue, goalsShared.js, GoalTreeNode.vue, ImportModal.vue, KrFormModal.vue, PeriodsTab.vue, ProgressBar.vue, ScoreboardTab.vue, TaskLinkModal.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **11 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `goals.html` chỉ có **162 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
