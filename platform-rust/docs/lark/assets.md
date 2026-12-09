# Đặc tả D1: Quản lý tài sản công (`assets`)

> **Phân hệ:** `assets` (Sổ TSCĐ – CCDC, Cấp phát, Điều chuyển, Kiểm kê QR) · **Đích triển khai:** `platform-rust` (`mod-assets`)  
> **Đối chiếu:** Sổ TSCĐ – CCDC, tính hao mòn, cấp phát – thu hồi – điều chuyển – sửa chữa – thanh lý, kiểm kê quét mã QR, in tem, nhập CSV, báo cáo tài sản.  
> **Ranh giới bảo mật:** Chỉ quản lý mã tài sản, vị trí, đơn vị/vị trí công tác giữ tài sản (non-PII).

## Điểm cảm hứng Lark & Trạng thái D1
- Danh sách tài sản có bộ lọc đa tiêu chí (Loại TSCĐ/CCDC, Trạng thái, Phòng sử dụng) + sắp xếp theo giá trị/ngày đưa vào sử dụng; Chi tiết thẻ tài sản kèm mã QR & lịch sử bàn giao; Form tạo/điều chuyển; Trạng thái rỗng; Lỗi nhập CSV; Loading skeleton; Giao diện quét/đối chiếu kiểm kê trên mobile ≤ 768px.
- Đường dẫn chính: `GET/POST /api/assets`, `GET/PUT/DELETE /api/assets/:id`, `POST /api/assets/:id/assign|transfer|recall|dispose`, `POST /api/assets/inventory/scan`, `GET /api/assets/export`.
