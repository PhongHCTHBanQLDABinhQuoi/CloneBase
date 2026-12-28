# Rà soát bản vẽ cũ: Tuyển dụng nhân sự (`recruit`)

> **Bản vẽ:** `platform-rust/mockups/recruit.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/recruit/` (**24 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/recruit.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `recruit.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Tuyển dụng viên chức (Recruit · Ẩn danh) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | RecruitCampaignDrawer.vue, RecruitCampaignForm.vue, RecruitCampaignPicker.vue, RecruitCandidateDrawer.vue, RecruitCandidateForm.vue, RecruitCandidatesTab.vue, RecruitConfirm.vue, RecruitCouncilForm.vue, RecruitImportModal.vue, RecruitPlansTab.vue, RecruitPositionForm.vue, RecruitReportsTab.vue, RecruitRequestsTab.vue, RecruitResultPrint.vue, RecruitRoundsModal.vue, ... (+9 tệp) | Tổng cộng **24 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/recruit.html`:
- Tiêu đề: Tuyển dụng viên chức (Recruit · Ẩn danh)
- Tiêu đề: Đợt Q4/2026 · Vòng Hội đồng (Mã UV-2026-002)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Chưa có đợt tuyển dụng nào đang mở`
- `D1 · recruit`
- `Design System`
- `Duyệt nhanh`
- `Phê duyệt / Xác nhận`
- `Tiêu đề / Nội dung chính *`
- `Workplace`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/recruit/` không xuất hiện trong `recruit.html`)*
- `Ẩn danh`
- `Bị loại`
- `Căn cứ quyết định`
- `Cần trước`
- `Chấm điểm`
- `Chờ chấm`
- `Chờ duyệt`
- `Chốt vòng`
- `Chuyển sang xét chọn`
- `Của tôi / phòng tôi`
- `Đã nộp`
- `Đang nháp`
- `Đạt chỉ tiêu`
- `Địa điểm`
- `Điểm của tôi`
- `Điểm tối thiểu vòng cuối`
- `Ẩn danh hồ sơ quá hạn`
- `Bảng kết quả`
- `Báo cả hội đồng`
- `Báo người chấm`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `RecruitCampaignDrawer.vue, RecruitCampaignForm.vue, RecruitCampaignPicker.vue, RecruitCandidateDrawer.vue, RecruitCandidateForm.vue, RecruitCandidatesTab.vue, RecruitConfirm.vue, RecruitCouncilForm.vue, RecruitImportModal.vue, RecruitPlansTab.vue, RecruitPositionForm.vue, RecruitReportsTab.vue, RecruitRequestsTab.vue, RecruitResultPrint.vue, RecruitRoundsModal.vue, ... (+9 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **24 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `recruit.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
