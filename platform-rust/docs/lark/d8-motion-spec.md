# D8 — Đặc tả Chuyển động & Vi tương tác (Motion Spec)

> **Mockup tương tác:** [`../../mockups/d8-motion-spec.html`](../../mockups/d8-motion-spec.html).  
> **Nguyên tắc `DESIGN.md` §6:** Tinh tế, chức năng trên hết (`150–250ms`), chỉ hoạt họa `opacity` và `transform` (GPU-composited, không kích hoạt reflow layout), bắt buộc bọc trong `@media (prefers-reduced-motion: reduce)`.

---

## 1. Bảng Token Thời lượng & Đường cong Easing

| Token / Nhóm | Thời lượng | Easing | Thuộc tính hoạt họa | Áp dụng |
|---|---|---|---|---|
| `--dur-fast` | `150ms` | `cubic-bezier(.2, .8, .2, 1)` | `opacity`, `background-color` | Hover nút, chuyển pill lọc, focus ring |
| `--dur-base` | `200ms` | `cubic-bezier(.2, .8, .2, 1)` | `opacity`, `transform` | Mở/đóng Dropdown, Toast vào/ra, đổi tab |
| `--dur-panel` | `240ms` | `cubic-bezier(.2, .8, .2, 1)` | `transform`, `opacity` | Modal scale `0.97 → 1`, Drawer trượt `translateX(24px → 0)` |
| `--dur-toast-hold` | `2400ms` | — | Tự ẩn sau 2.4s | Toast xác nhận thao tác (tạm dừng nếu hover/focus) |
| **Skeleton Pulse** | `1400ms` | `ease-in-out infinite` | `opacity` (`0.55 ↔ 1`) | Khối `.d1-skel` khi tải dữ liệu (tắt khi `prefers-reduced-motion`) |

---

## 2. Quy chuẩn GSAP Preset & Guard `prefers-reduced-motion` (cho `platform-web` / `landing`)

1. **Public Landing / Hero (`GSAP`):**
   - `revealUp`: `y: 18 -> 0, opacity: 0 -> 1, duration: 0.45, stagger: 0.06, ease: "power2.out"`.
   - Bắt buộc kiểm tra `window.matchMedia('(prefers-reduced-motion: reduce)').matches` trước khi khởi tạo tween/scroll trigger; nếu `true` → hiển thị thẳng trạng thái cuối (`clearProps: 'all'`).
2. **App Shell / Dashboard (`bql-platform`):**
   - Dùng CSS thuần (`opacity` + `transform`) để đạt độ trễ 0ms và không phụ thuộc thư viện ngoài khi offline/mạng nội bộ.
   - Tuyệt đối không dùng `scroll-behavior: smooth` cùng lúc với smooth-scroll JS (tránh xung đột giựt cuộn như đã ghi nhận tại commit `a3313a6`).
