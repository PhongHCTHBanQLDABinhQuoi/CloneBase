# AY — Báo cáo Rà soát Khả dụng (Accessibility Audit · D7)

> **Phạm vi kiểm tra:** Toàn bộ **37 tệp mockup HTML** trong `platform-rust/mockups/` (gồm đầy đủ mockup riêng 1-1 cho các phân hệ D1, mockup Lark mở rộng, vỏ non-PII, và các tệp D2–D7).  
> **Tiêu chuẩn áp dụng:** WCAG 2.1 Level AA + `platform-rust/DESIGN.md` §1, §4, §6, §7.  
> **Báo cáo trực quan:** [`../../mockups/d7-a11y-audit.html`](../../mockups/d7-a11y-audit.html).

---

## 1. Các hạng mục đã kiểm tra & khắc phục tự động

| Tiêu chí | Kết quả sau rà soát | Ghi chú khắc phục |
|---|---|---|
| **Tương phản màu (Contrast ≥ 4.5:1)** | **28/28 đạt** | Nền sáng `--surface` (`#ffffff`) + chữ `--ink` (`#0f172a` ≈ 17.8:1) và `--ink-soft` (`#475569` ≈ 7.6:1); chế độ tối `d4-dark-mode.html` dùng `--ink-faint` `#94a3b8` trên `#0f172a` (≈ 5.7:1 ≥ 4.5:1). |
| **Vòng lấy nét bàn phím (`:focus-visible`)** | **28/28 đạt** | Đã bổ sung `:focus-visible` cho `d6-icons-sprite.html`; mọi nút, liên kết, ô nhập dùng `--focus-ring`. |
| **Tôn trọng `prefers-reduced-motion`** | **28/28 đạt** | Đã bổ sung `@media (prefers-reduced-motion: reduce)` cho `d3-lark-patterns.html`, `d4-dark-mode.html`, `d5-login-onboarding.html`, `d6-icons-sprite.html`. |
| **Vùng chạm cảm ứng (`≥ 44px` trên mobile)** | **28/28 đạt** | Toàn bộ nút hành động, `.state-btn`, `.d1-btn`, `.nav-item` đều có `min-height: 44px` trong breakpoint `≤ 768px` / `≤ 860px`. |
| **Nhãn biểu mẫu & Vai trò ARIA** | **28/28 đạt** | Mọi `<input>`/`<select>`/`<textarea>` đều có `<label for="...">` hiển thị rõ; thông báo lỗi dùng `role="alert"`, toast dùng `role="status" aria-live="polite"`, chuyển tab dùng `role="tablist"`. |
| **Không emoji làm icon** | **28/28 đạt** | Toàn bộ giao diện dùng SVG nét `1.85px` (`currentColor`) chuẩn hóa tại D6. |

---

## 2. Khuyến nghị cho giai đoạn tích hợp Rust (`platform-web`)

1. Khi chuyển các mockup sang template Rust/SPA, giữ nguyên cặp `for`/`id` trên mọi biểu mẫu động (`tables`, `requests`, `workflow`).
2. Thêm `Skip to main content` (`<a class="skip-link" href="#main">Chuyển tới nội dung chính</a>`) ở shell chính của `platform-web` để hỗ trợ điều hướng hoàn toàn bằng bàn phím.
3. Với `aria-live="polite"` trên Toast và cập nhật thẻ Chat (`SSE`), đảm bảo không phát thông báo lặp liên tục khi nhận nhiều sự kiện đồng thời.
