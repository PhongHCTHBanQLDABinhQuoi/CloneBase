# AZ — Tổng kiểm tra Bộ Thiết kế & Cổng duyệt Mockup (`mockups/index.html`)

> **Cổng duyệt tương tác:** Mở trực tiếp [`../../mockups/index.html`](../../mockups/index.html) trên trình duyệt để lọc, tìm kiếm và kiểm tra nhanh toàn bộ hệ thống giao diện `bql-platform`.

## Quy mô hoàn thiện (Lane C)
- **28/28 phân hệ D1** có mockup HTML tĩnh hỗ trợ đầy đủ **6 trạng thái**: Danh sách + Chi tiết, Form tạo/sửa, Trạng thái Rỗng, Trạng thái Lỗi, Loading Skeleton, và Mobile `≤ 768px` (kèm thẻ duyệt nhanh đối với phân hệ có quy trình phê duyệt).
- **5 phân hệ nhạy cảm** (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`) được tách thành 5 vỏ UI non-PII 1-1 + 1 trang tổng hợp `shell-ui-pii-modules.html`, hoàn toàn không chứa dữ liệu thật, PII, hay logic backend.
- **Hệ thống Thiết kế & Thành phần (D2–D7 + Thông báo/Tìm kiếm):**
  - `00-design-system.md` / `.html` — bảng token hợp nhất + `[data-theme="dark"]` sẵn sàng gộp vào `DESIGN.md`.
  - `d2-component-gallery.html` — toàn bộ biến thể nút, form, bảng, modal, drawer, tooltip, toast, stepper, pagination.
  - `d3-lark-patterns.html` — Gantt phụ thuộc, bộ lọc điều kiện lồng AND/OR, Command Palette `Ctrl+K`.
  - `d4-dark-mode.html` + hỗ trợ `Sáng / Tối` trên **100% các tệp mockup**.
  - `d5-login-onboarding.html` — vỏ giao diện đăng nhập, 2FA và thiết lập lần đầu (không auth thật).
  - `d6-icons-sprite.html` — sprite 25 icon SVG nét kiểu Lucide.
  - `d7-a11y-audit.html` & `AY-accessibility.md` — kết quả kiểm tra khả dụng đạt 100%.
  - `d14-illustration-tour.html` — tranh minh họa SVG non-brand & tour onboarding 3 bước.
  - `notifications-search.html` — trung tâm thông báo SSE & tìm kiếm toàn cục non-PII (tổng 51/51 mockup đạt chuẩn).
