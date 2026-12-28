# Rà soát bản vẽ cũ: Cuộc họp & Lịch công tác (`meetings`)

> **Bản vẽ:** `platform-rust/mockups/meetings.html` (**925 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/meetings/` (**19 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/meetings.md`
> **Đánh giá nhanh:** **Khá đầy đủ** — Đề nghị: **Cập nhật nhẹ / đối chiếu bổ sung**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `meetings.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Cuộc họp & Lịch điều hành (Lark Meetings) — Mockup bql-platform | — |
| Kích thước | 925 dòng | Tương đối chi tiết |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | AgendaPanel.vue, ConclusionPanel.vue, DocsPanel.vue, GuestsPanel.vue, ListTab.vue, MeetingFormModal.vue, MeetingPrintBody.vue, MembersPanel.vue, NotesPanel.vue, OverviewPanel.vue, PollsPanel.vue, RoomsTab.vue, SeriesResultModal.vue, SeriesTab.vue, StatsTab.vue, ... (+4 tệp) | Tổng cộng **19 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/meetings.html`:
- Tiêu đề: Cuộc họp & Lịch điều hành

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Thêm dòng kết luận`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/meetings/` không xuất hiện trong `meetings.html`)*
- `Ai xem được cuộc họp`
- `Biên bản cuộc họp`
- `Biến khác`
- `Chỉ thành phần dự họp`
- `Chưa điểm danh`
- `Chưa gửi`
- `Chưa phản hồi`
- `Có mặt`
- `Của tôi`
- `Cuộc họp lặp lại`
- `Đã diễn ra`
- `Đã gửi`
- `Đã họp`
- `Đã hủy`
- `Đã lên lịch`
- `Đến muộn`
- `Ai được xem kết luận`
- `Bấm vào mã để sao chép.`
- `Bảng tra biến dùng trong mẫu Word`
- `Biên bản`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `NGƯỜI LẬP`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **19 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `meetings.html` chỉ có **925 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật nhẹ / đối chiếu bổ sung**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
