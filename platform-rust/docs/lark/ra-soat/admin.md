# Rà soát bản vẽ cũ: Quản trị hệ thống (`admin`)

> **Bản vẽ:** `platform-rust/mockups/admin.html` (**1447 dòng**, cập nhật lần cuối **2026-12-28**)
> **Giao diện thật:** `platform-rust/web/src/views/admin/` (**26 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/admin.md`
> **Đánh giá nhanh:** **Khớp cao** — Đề nghị: **Giữ (đã làm mới 28/12)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `admin.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Quản trị hệ thống — Mockup bql-platform | — |
| Kích thước | 1447 dòng | Tương đối chi tiết |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Không nạp CDN ngoài (tốt) | — |
| Tệp nguồn màn thật | ApiTab.vue, BackupsTab.vue, BarList.vue, DeptTree.vue, GroupsTab.vue, HandoverTab.vue, HolidaysTab.vue, InvitesTab.vue, IpAllowCard.vue, LogsTab.vue, MailTab.vue, OrgTab.vue, PasswordPolicyCard.vue, RoleMatrix.vue, RolesTab.vue, ... (+11 tệp) | Tổng cộng **26 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/admin.html`:
- Phòng ban & chức danh
- Vai trò & quyền
- Nhóm người dùng
- Mã API
- Webhook
- Cấu hình
- Email
- Ngày lễ
- Sao lưu
- Bàn giao
- Sử dụng
- Nhật ký

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- *(Không phát hiện chuỗi độc lập đáng chú ý chỉ có ở bản vẽ)*

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/admin/` không xuất hiện trong `admin.html`)*
- `Ban chỉ đạo`
- `Chức năng được gọi`
- `Chuyển phòng ban`
- `Đã thu hồi`
- `Đang dùng`
- `Đọc và ghi`
- `Dùng gần nhất`
- `Gán vai trò`
- `Ghi chú`
- `Gỡ vai trò`
- `Hạn liên kết`
- `Hết hạn`
- `Họ tên`
- `Hoạt động cuối`
- `Hội đồng`
- `Kích hoạt lại`
- `Authorization: Bearer <mã>`
- `Bạn chỉ có quyền xem cấu hình.`
- `Bàn giao công việc`
- `Bản sao lưu`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `ApiTab.vue, BackupsTab.vue, BarList.vue, DeptTree.vue, GroupsTab.vue, HandoverTab.vue, HolidaysTab.vue, InvitesTab.vue, IpAllowCard.vue, LogsTab.vue, MailTab.vue, OrgTab.vue, PasswordPolicyCard.vue, RoleMatrix.vue, RolesTab.vue, ... (+11 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **26 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `admin.html` gồm **1447 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Giữ (đã làm mới 28/12)**. Bản vẽ đã sạch CDN ngoài.
