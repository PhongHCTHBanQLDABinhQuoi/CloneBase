# BQL Platform — Hệ thống thiết kế (DESIGN.md)

> Nguồn chân lý DUY NHẤT về màu sắc, phông chữ, khoảng cách, thành phần và phong cách cho
> **toàn bộ giao diện** của bql-platform (gateway Rust). Mọi module khi dựng UI PHẢI theo file
> này để 29 module trông như **một sản phẩm thống nhất**. Rút ra từ UI/UX Pro Max Skill
> (phong cách *Minimalism & Swiss Style*, mật độ dashboard) + điều chỉnh cho tiếng Việt.
> Đã **fold** tokens/thành phần dùng lại từ Lane C (`docs/lark/00-design-system.md`, kiểm qua 51 mockup) — xem §2.1 Dark Mode và §5.1 Danh mục thành phần.

## 1. Nguyên tắc
1. **Swiss / Tối giản, chức năng trên hết.** Lưới rõ ràng, nhiều khoảng trắng có chủ đích, phân cấp bằng cỡ chữ & khoảng cách — KHÔNG trang trí thừa.
2. **Tương phản cao, nghiêm túc.** Nền sáng, mực gần đen, một màu nhấn xanh. Đây là hệ thống điều hành của cơ quan nhà nước → tin cậy, điềm đạm.
3. **KHÔNG:** gradient (nhất là tím/hồng kiểu AI), đổ bóng nặng, bo góc quá lớn, emoji làm icon, hiệu ứng động phô trương.
4. **Dễ tiếp cận (WCAG AA):** chữ thường ≥ 4.5:1, vùng chạm ≥ 44px, luôn có focus thấy được, tôn trọng `prefers-reduced-motion`.
5. **Mobile-first, responsive** tại 375 / 768 / 1024 / 1440.

## 2. Design tokens (CSS variables — nguồn gốc duy nhất)
Khai báo ở `:root`; **component KHÔNG dùng mã hex trực tiếp**, chỉ dùng biến.

```css
:root{
  /* Màu nền & mực */
  --bg:#f1f5f9;            /* nền app (slate-100) */
  --surface:#ffffff;      /* thẻ/card, thanh bên */
  --surface-2:#f8fafc;    /* nền phụ, hàng hover */
  --ink:#0f172a;          /* chữ chính (slate-900) */
  --ink-soft:#475569;     /* chữ phụ (slate-600) */
  --ink-faint:#94a3b8;    /* chú thích (slate-400) */
  --border:#e2e8f0;       /* viền (slate-200) */
  --border-strong:#cbd5e1;
  /* Thương hiệu / nhấn */
  --brand:#0f172a;        /* xanh đen chủ đạo (thanh bên, tiêu đề) */
  --accent:#0369a1;       /* xanh nhấn — nút chính, liên kết, focus (sky-700) */
  --accent-ink:#ffffff;
  --accent-soft:#e0f2fe;  /* nền nhạt của nhấn (sky-100) */
  /* Ngữ nghĩa */
  --ok:#047857; --ok-soft:#d1fae5;      /* xanh lá — hoàn thành/đạt */
  --warn:#b45309; --warn-soft:#fef3c7;  /* hổ phách — chờ duyệt/cảnh báo */
  --danger:#b91c1c; --danger-soft:#fee2e2; /* đỏ — quá hạn/hủy/lỗi */
  --info:#1d4ed8; --info-soft:#dbeafe;  /* xanh dương — đang làm/thông tin */
  /* Hình khối */
  --r-sm:6px; --r:10px; --r-lg:14px; --r-pill:999px;
  --sh-1:0 1px 2px rgba(15,23,42,.06);
  --sh-2:0 4px 12px rgba(15,23,42,.08);
  /* Khoảng cách (mật độ dashboard: thang 4→32) */
  --s1:4px; --s2:8px; --s3:12px; --s4:16px; --s5:20px; --s6:24px; --s8:32px;
  /* Chữ */
  --font: "Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif;
  --mono: ui-monospace, "Cascadia Code", Consolas, monospace;
  /* Bổ sung (fold Lane C) — hover/focus chuẩn hóa & nền thanh bên tối (--brand) */
  --accent-hover:#075985;    /* hover nút chính (sky-800) */
  --danger-hover:#991b1b;    /* hover nút xóa/từ chối (red-800) */
  --focus-ring:0 0 0 3px rgba(3,105,161,.22);
  --brand-ink:#f8fafc; --brand-ink-soft:#94a3b8;
  --brand-border:rgba(255,255,255,.12);
  --brand-hover:rgba(255,255,255,.08); --brand-active:rgba(255,255,255,.14);
  --backdrop:rgba(15,23,42,.45);
}
```

### 2.1. Chế độ tối (Dark Mode — WCAG AA ≥ 4.5:1)
Bật bằng thuộc tính `[data-theme="dark"]` trên `<html>`; **chỉ ghi đè token**, component giữ nguyên.

```css
[data-theme="dark"]{
  --bg:#0b1120; --surface:#0f172a; --surface-2:#1e293b;
  --ink:#f8fafc; --ink-soft:#cbd5e1; --ink-faint:#94a3b8;
  --border:#334155; --border-strong:#475569;
  --brand:#020617;
  --accent:#38bdf8; --accent-hover:#7dd3fc; --accent-ink:#0f172a; --accent-soft:rgba(56,189,248,.16);
  --ok:#34d399; --ok-soft:rgba(52,211,153,.16);
  --warn:#fbbf24; --warn-soft:rgba(251,191,36,.16);
  --danger:#f87171; --danger-hover:#fca5a5; --danger-soft:rgba(248,113,113,.16);
  --info:#60a5fa; --info-soft:rgba(96,165,250,.16);
  --focus-ring:0 0 0 3px rgba(56,189,248,.3);
}
```

## 3. Phông chữ
- **Chính (heading + body): Be Vietnam Pro** — thiết kế riêng cho tiếng Việt (dấu chuẩn, rõ), sạch kiểu Swiss. Nạp qua Google Fonts; **luôn có fallback hệ thống** (Segoe UI hỗ trợ tiếng Việt tốt) để offline vẫn đẹp.
  `@import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');`
  *(Lý do đổi so với gợi ý Atkinson Hyperlegible của skill: Atkinson thiếu phủ ký tự tiếng Việt.)*
- **Mono** (mã CV-000123, token): `--mono`.
- **Thang cỡ chữ:** 12 (chú thích) · 13 (phụ) · 14 (thân) · 16 (nhấn/thân lớn) · 18–20 (tiêu đề mục) · 22–26 (tiêu đề trang). Dòng 1.5 cho văn bản, 1.3 cho tiêu đề. Nhãn SECTION: 12px, viết HOA, letter-spacing .04em, màu `--ink-faint`.

## 4. Icon
**Chỉ dùng SVG nét (phong cách Lucide/Heroicons), nét 1.75–2px, `currentColor`, 18–20px.** KHÔNG dùng emoji. Mỗi icon có nhãn chữ hoặc `aria-label` đi kèm (không để nút chỉ-icon mà thiếu nhãn). Bộ tối thiểu: newspaper, check-square, folder, pin, thumbs-up, plus, user, log-out, clock, flag, chevron.

## 5. Thành phần (component)
- **App shell:** thanh bên trái cố định (điều hướng module) + thanh trên (tiêu đề trang, người dùng) + vùng nội dung. ≤ 860px: thanh bên thu thành dải điều hướng ngang trên đầu.
- **Nút:** `.btn` (nền `--accent`, chữ trắng, radius `--r-sm`, cao ≥ 36px, hover đậm hơn ~8%, transition 160ms). Biến thể: `.btn.secondary` (viền, nền trắng), `.btn.ghost` (không viền), `.btn.danger` (`--danger`), `.btn.sm`. Luôn `cursor:pointer` + focus ring (`box-shadow 0 0 0 3px` màu nhấn mờ).
- **Input/select/textarea:** viền `--border`, radius `--r-sm`, padding 8–10px, focus → viền `--accent` + ring. Nhãn `<label>` LUÔN hiện (không dùng placeholder thay nhãn).
- **Card:** nền `--surface`, viền `--border`, radius `--r`, shadow `--sh-1`, padding `--s5`.
- **Chip/badge trạng thái:** radius pill, 12px, nền *-soft, chữ màu đậm tương ứng. Bảng màu trạng thái công việc:
  | Trạng thái | Token | Nhãn |
  |---|---|---|
  | todo | `--ink-soft` trên `--surface-2` | Chưa thực hiện |
  | doing | `--info` / `--info-soft` | Đang thực hiện |
  | review | `--warn` / `--warn-soft` | Chờ duyệt |
  | done | `--ok` / `--ok-soft` | Hoàn thành |
  | cancelled | `--danger` / `--danger-soft` | Đã hủy |
  | quá hạn | `--danger` / `--danger-soft` | Quá hạn |
- **Thanh tiến độ:** cao 6px, nền `--border`, phần chạy `--accent` (hoặc `--ok` khi 100%).
- **Toast:** góc dưới, nền `--ink`, chữ trắng, tự ẩn ~2.4s.

## 5.1. Danh mục thành phần chuẩn hóa (fold Lane C — kiểm qua 51 mockup)
Tên lớp dùng lại cho toàn bộ module; component mới PHẢI tái dùng, không tự chế.

- **Khung & điều hướng:** `.app-shell` (lưới `248px minmax(0,1fr)`; ≤860px gập 1 cột, `.sidebar` thành thanh ngang cuộn, chạm ≥44px) · `.sidebar`/`.nav-item`(`.active`)/`.nav-badge` (nền `--brand`, mục chọn nền `--brand-active` + vạch trái `3px var(--accent-soft)`) · `.topbar`/`.user-chip`/`.badge.accent` · `.view-tabs`/`.tab-btn`(`.active`).
- **Phê duyệt & quy trình:** `.delegation-banner` (nền `--accent-soft`, viền trái `4px var(--accent)`) · `.split-layout` (2 cột `370px minmax(0,1fr)`, gập ≤1120px) · `.timeline`/`.tl-step`(`.done`/`.active`/`.pending`)/`.tl-dot`/`.tl-box` · `.parallel-branches`/`.branch-card`(`.mine`) · `.flow-canvas`/`.flow-step`(`.cond`/`.action`)/`.flow-connector`/`.var-chip`.
- **Cộng tác & dữ liệu:** `.week-grid`/`.day-col`/`.mtg-block`(`.live`/`.pending`) · `.fb-table`/`.slot-free|busy|leave|picked` (ẩn tiêu đề họp mật) · `.chat-workspace`/`.conv-pane`/`.stream-pane`/`.thread-pane` · `.chat-card`/`.react-chip` · `table.bitable`/`.col-type-tag`/`.cell-edit`/`.view-switcher` · `.kanban-board`/`.kanban-col`/`.kanban-card`(`.kanban-4`) · `.wiki-shell`/`.wiki-tree`/`.doc-editor`/`.doc-callout`/`.comment-rail`.
- **Mục tiêu / KPI / thời gian / tài liệu:** `.kpi-strip`/`.action-stat`/`.app-grid`/`.app-tile`/`.bento-grid` · `.align-tree`/`.align-children` · `.metric-card`/`.bar-track`/`.nine-box`/`.box-cell` · `.clock-card`/`.bal-card`/`.deduct-preview` · `.pdf-page`/`.sig-box`/`.qr-box`/`.quota-bar`.
- **Trạng thái & lớp phủ (D1/D2):** `.empty-state`/`.error-banner`/`.warn-banner`/`.field-error`/`.input.is-invalid`/`.skel` · `.modal-backdrop`/`.modal` · `.drawer-backdrop`/`.drawer` · `.switch`(`aria-checked`) · `.breadcrumb`/`.stepper`/`.tooltip-wrap`/`.tooltip-box`.
- **Che dữ liệu nhạy cảm (PII):** `.guard-banner`/`.slot-box`/`.slot-label`/`.slot-mask` — chỉ vỏ bố cục, KHÔNG render dữ liệu thật.

## 6. Chuyển động
Tinh tế: 150–250ms, easing `ease`/`cubic-bezier(.2,.8,.2,1)`. Chỉ hoạt họa `opacity`/`transform`. Bọc mọi chuyển động không thiết yếu trong `@media (prefers-reduced-motion: reduce){ *{transition:none!important} }`.

## 7. Checklist trước khi giao UI
- [ ] Không emoji làm icon (dùng SVG).
- [ ] Mọi phần tử bấm được có `cursor:pointer` + focus thấy được.
- [ ] Tương phản chữ ≥ 4.5:1; không chữ xám-trên-xám.
- [ ] Chỉ dùng token màu, không hex rời trong component.
- [ ] Responsive 375/768/1024/1440; không cuộn ngang; không chặn zoom; bảng dài bọc `.table-wrap` (`overflow-x:auto`).
- [ ] `prefers-reduced-motion` được tôn trọng.
- [ ] Nhãn form hiện rõ; lỗi đặt cạnh trường.

## 8. Dùng cho module mới
Khi port module có UI: dùng **cùng app shell**, cùng tokens, cùng component ở trên; chỉ thêm phần nội dung riêng của module vào vùng content và một mục điều hướng ở thanh bên. Không tự chế màu/nút/khoảng cách mới — nếu thiếu, bổ sung token vào file này trước rồi mới dùng.
