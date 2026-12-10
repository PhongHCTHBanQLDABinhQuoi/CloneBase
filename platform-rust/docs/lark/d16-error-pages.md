# D16 · Đặc tả UI Các Trang Lỗi Hệ thống (`d16-error-pages`)

> Bộ trang lỗi chuẩn hóa cho Gateway Rust & Strangler-Fig Proxy (`platform-rust`), sử dụng minh họa SVG non-brand, hỗ trợ Dark Mode `[data-theme="dark"]` và tuân thủ [`../../DESIGN.md`](../../DESIGN.md). Mockup: [`../../mockups/d16-error-pages.html`](../../mockups/d16-error-pages.html).

## 1. Danh mục 6 màn hình lỗi & điều hướng phục hồi

1. **`401` · Chưa đăng nhập:** Yêu cầu phiên hợp lệ trước khi truy cập tài nguyên; CTA *"Đăng nhập hệ thống"*.
2. **`403` · Không đủ quyền (`Per-Request` / `Per-Object`):** Giải thích rõ nguyên nhân theo phạm vi phòng ban/hồ sơ mà không lộ dữ liệu mật; CTA *"Quay về Cổng thông tin"*.
3. **`404` · Không tìm thấy trang/hồ sơ:** Đường dẫn sai hoặc tài liệu đã chuyển vị trí; cung cấp ô quay về danh sách chính hoặc tìm kiếm.
4. **`500` · Lỗi xử lý máy chủ nội bộ:** Tuyệt đối không hiển thị stack trace/SQL; cung cấp mã tham chiếu ẩn danh giả lập (`ERR-REF-000`) và nút *"Thử tải lại"*.
5. **`502` · "Module đang hoàn thiện" (Strangler-Fig Gateway):** Xuất hiện khi phân hệ đích đang trong lộ trình chuyển sang Rust hoặc tạm tắt qua `PORTED_MODULES`; giữ nguyên app shell và gợi ý truy cập các phân hệ đã hoạt động (`Bảng tin`, `Công việc`, `Đề xuất`).
6. **Bảo trì định kỳ:** Thông báo lịch nâng cấp nội bộ kèm mốc thời gian dự kiến hoạt động trở lại.
