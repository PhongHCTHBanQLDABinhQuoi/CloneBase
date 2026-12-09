# D9 — Biến thể Trang Landing Công khai (Landing Variants)

> **Mục đích:** Đề xuất 3 hướng bố cục Hero + khối Section thay thế bổ trợ cho `platform-rust/landing.html` (do Lane A dựng), giữ đúng bảng màu Navy (`#0f172a`) + Accent (`#0369a1`), phông `Be Vietnam Pro`, không gradient tím/hồng, không sao chép thương hiệu.  
> **Mockup tương tác:** [`../../mockups/d9-landing-variants.html`](../../mockups/d9-landing-variants.html).

## 3 Phương án Bố cục Thay thế
1. **Hướng A — Bento Điều hành (Executive Bento Hero):** Chia 2 cột (Tiêu đề + CTA mở Cổng nội bộ/Tra cứu đơn ở trái; Bento 4 khối số liệu minh họa trực quan kiến trúc 29 phân hệ & bảo mật 2 lớp ở phải). Phù hợp khi muốn tải siêu nhanh trên mạng nội bộ không phụ thuộc WebGL.
2. **Hướng B — Lưới Kiến trúc & Bảo mật (Swiss Grid + Architecture Strip):** Hero chữ lớn căn giữa, bên dưới là dải 3 trụ cột (*Chủ quyền dữ liệu SQLite/PG*, *Kiểm quyền 4 tầng*, *29 phân hệ khép kín*) + danh mục mô-đun chia nhóm.
3. **Hướng C — Tương tác Cổng Công dân & Nội bộ (Dual-Entry Public Gateway):** Tách 2 thẻ hành động nổi bật ở Hero: *Cán bộ đăng nhập hệ thống điều hành* và *Tra cứu hồ sơ / Biểu mẫu công khai* (liên kết tuyến `/api/public/*` có rate-limit).
