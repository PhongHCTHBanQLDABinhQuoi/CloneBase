# Rà soát bản vẽ cũ: Tin nhắn nội bộ (`chat`)

> **Bản vẽ:** `platform-rust/mockups/chat.html` (**842 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/chat/` (**25 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/chat.md`
> **Đánh giá nhanh:** **Khá đầy đủ** — Đề nghị: **Cập nhật nhẹ / đối chiếu bổ sung**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `chat.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Tin nhắn & Cộng tác (Lark Messenger) — Mockup bql-platform | — |
| Kích thước | 842 dòng | Tương đối chi tiết |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | AdminTab.vue, AssistantTab.vue, CardMessage.vue, ChatAvatar.vue, ChatSidebar.vue, chatUtils.js, ConversationPane.vue, FloatingChat.vue, ForwardModal.vue, GroupFormModal.vue, GroupToolsModal.vue, HitList.vue, InfoPanel.vue, MessageComposer.vue, MessageFiles.vue, ... (+10 tệp) | Tổng cộng **25 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/chat.html`:
- Tin nhắn
- Việc & Đề xuất liên kết (3)
- Tệp & Ảnh (8)
- Tin đã ghim (2)
- Tiêu đề: Tin nhắn & Cộng tác

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `Ẩn/Hiện Thread`
- `Bảng dữ liệu`
- `Bình chọn`
- `Bố cục 3 cột hội thoại:`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/chat/` không xuất hiện trong `chat.html`)*
- `@ Nhắc tôi`
- `Ban Giám đốc`
- `Bỏ quyền quản trị kênh`
- `Cá nhân`
- `Chỉ định làm quản trị kênh`
- `Chuyển tiếp`
- `Lập đề xuất từ tin này`
- `Mời ra khỏi nhóm`
- `Người tạo`
- `Nhắc khẩn mọi người`
- `Nhắn tin riêng`
- `Nhóm`
- `Nhóm / kênh`
- `Quản trị kênh`
- `Sao chép liên kết tin`
- `Sao chép nội dung`
- `Ẩn danh (không hiện ai chọn gì)`
- `Bạn không là thành viên`
- `Bản tin của tôi`
- `Bật cho toàn hệ thống`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `AdminTab.vue, AssistantTab.vue, CardMessage.vue, ChatAvatar.vue, ChatSidebar.vue, chatUtils.js, ConversationPane.vue, FloatingChat.vue, ForwardModal.vue, GroupFormModal.vue, GroupToolsModal.vue, HitList.vue, InfoPanel.vue, MessageComposer.vue, MessageFiles.vue, ... (+10 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **25 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `chat.html` chỉ có **842 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật nhẹ / đối chiếu bổ sung**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
