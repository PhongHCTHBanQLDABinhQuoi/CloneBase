# D13 — Khung Ứng dụng Di động (Mobile App-Shell & PWA)

> **Mockup tương tác:** [`../../mockups/d13-mobile-shell.html`](../../mockups/d13-mobile-shell.html).  
> **Phạm vi:** Dành cho chế độ PWA cài lên điện thoại (`07-RA-SOAT-DOI-CHIEU-BASE.md` §1) và màn hình `≤ 768px`.

## Quy chuẩn Mobile App-Shell
1. **Bottom Navigation tối đa 5 mục (≤ 5):** *Workplace*, *Đề xuất (kèm badge số chờ duyệt)*, *Công việc*, *Tin nhắn*, *Thêm (mở Sheet chọn 24 phân hệ còn lại)*.
2. **Safe Area & Touch Target:** Toàn bộ thanh đáy áp `padding-bottom: max(8px, env(safe-area-inset-bottom))`; mỗi mục bấm tối thiểu `48×44px`.
3. **Top Header gọn:** Nút quay lại + Tiêu đề rút gọn `text-overflow: ellipsis` + nút Tìm kiếm `Ctrl+K` / Thông báo.
4. **Cử chỉ & Tác vụ một tay:** Nút chính (Duyệt / Tạo mới) đặt ở nửa dưới màn hình (thumb zone) hoặc thanh hành động ghim đáy.
