# Rà soát bản vẽ cũ: Ủy quyền (`delegation`)

> **Bản vẽ:** `platform-rust/mockups/delegation.html` (**166 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/delegation/` (**3 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/delegation.md`
> **Đánh giá nhanh:** **Đã cập nhật & gỡ CDN 28/12 (Đợt 5 Gói 3)**.
> **Lưu ý riêng:** Màn thật gọn (`3` tệp), dễ cập nhật lại bản vẽ nếu cần.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `delegation.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Ủy quyền phê duyệt (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 166 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | DelegationDetailDrawer.vue, DelegationFormModal.vue, delegationState.js | Tổng cộng **3 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/delegation.html`:
- Tiêu đề: Ủy quyền phê duyệt tạm thời

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo ủy quyền`
- `Bạn chưa tạo hoặc nhận ủy quyền nào`
- `Chọn lại`
- `D1 Full States`
- `Đang hiệu lực`
- `Đặng Thu Hà (Phòng KH-TC)`
- `Đề xuất`
- `Đề xuất (requests)`
- `Điều hành & Phê duyệt`
- `Hiệu lực`
- `Không thể ủy quyền bắc cầu:`
- `Kích hoạt ủy quyền`
- `Nghỉ phép (timeoff)`
- `Người được ủy quyền *`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/delegation/` không xuất hiện trong `delegation.html`)*
- `Bắt đầu`
- `Chọn giờ cụ thể`
- `Ghi chú`
- `Kết thúc`
- `Lý do / ghi chú`
- `Lý do hủy`
- `Người hủy`
- `Người nhận ủy quyền`
- `Người tạo`
- `Phạm vi`
- `Phạm vi ủy quyền`
- `Xác nhận ủy quyền`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `DelegationDetailDrawer.vue, DelegationFormModal.vue, delegationState.js`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **3 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `delegation.html` chỉ có **166 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật vừa**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.

## 4. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 4 phạm vi của `DelegationView.vue` (`Tôi ủy quyền`, `Tôi nhận ủy quyền`, `Liên quan`, `Tất cả`), 3 KPI, quy tắc chống ủy quyền vòng tròn và modal `Tạo ủy quyền`.
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
