# Hệ thống Thiết kế Hợp nhất (Design System — Sẵn sàng gộp vào `DESIGN.md`)

> **Tài liệu nguồn cho Lane A (Nền):** Gom toàn bộ design tokens mới và các thành phần dùng chung đã kiểm chứng qua 12 mockup trong `platform-rust/mockups/`, tuân thủ tuyệt đối nguyên tắc *Minimalism & Swiss Style* của [`../../DESIGN.md`](../../DESIGN.md).  
> **Xem minh họa trực quan:** [`../../mockups/00-design-system.html`](../../mockups/00-design-system.html).

---

## 1. Phần bổ sung `:root` đề xuất gộp vào `DESIGN.md` §2

Các biến gốc trong `DESIGN.md` (`--bg`, `--surface`, `--surface-2`, `--ink`, `--ink-soft`, `--ink-faint`, `--border`, `--border-strong`, `--brand`, `--accent`, `--accent-ink`, `--accent-soft`, `--ok*`, `--warn*`, `--danger*`, `--info*`, `--r*`, `--sh-*`, `--s1..--s8`, `--font`, `--mono`) giữ nguyên **100%**. Đề xuất bổ sung thêm 8 token sau để mọi thành phần không bao giờ phải viết mã hex/rgba rời:

```css
:root {
  /* Bổ sung trạng thái hover & focus chuẩn hóa */
  --accent-hover: #075985;   /* sky-800 — hover nút chính */
  --danger-hover: #991b1b;   /* red-800 — hover nút xóa/từ chối */
  --focus-ring: 0 0 0 3px rgba(3, 105, 161, 0.22);

  /* Bổ sung màu chữ & tương tác trên nền thanh bên tối (--brand #0f172a) */
  --brand-ink: #f8fafc;
  --brand-ink-soft: #94a3b8;
  --brand-border: rgba(255, 255, 255, 0.12);
  --brand-hover: rgba(255, 255, 255, 0.08);
  --brand-active: rgba(255, 255, 255, 0.14);
}
```

---

## 2. Danh mục thành phần chuẩn hóa (Component Inventory)

### 2.1. Khung ứng dụng & Điều hướng (App Shell)
- `.app-shell`: Lưới `248px minmax(0, 1fr)` trên desktop; tại `<= 860px` thu gọn thành 1 cột với `.sidebar` chuyển thành thanh điều hướng ngang cuộn được (vùng chạm tối thiểu `44px`).
- `.sidebar` + `.nav-item` + `.nav-item.active` + `.nav-badge`: Thanh bên nền `--brand`, mục đang chọn có nền `--brand-active` và vạch nhấn trái `3px solid var(--accent-soft)`.
- `.topbar`: Thanh tiêu đề trang (`20px`, bold) + nhãn phân hệ (`.badge.accent`) + chip người dùng (`.user-chip`) + nhóm nút hành động.
- `.view-tabs` / `.tab-btn` / `.tab-btn.active`: Thanh chuyển góc nhìn dưới topbar.

### 2.2. Nhóm Phê duyệt & Quy trình (`requests-approval`, `automation`)
- `.delegation-banner`: Dải thông báo ủy quyền nổi bật (`background: var(--accent-soft); border-left: 4px solid var(--accent)`).
- `.split-layout`: Bố cục 2 cột `370px minmax(0, 1fr)` cho hộp thư danh sách trái + chi tiết phải (gập 1 cột tại `<= 1120px`).
- `.timeline` / `.tl-step` (`.done`, `.active`, `.pending`) / `.tl-dot` / `.tl-box`: Dòng thời gian luồng duyệt dọc.
- `.parallel-branches` / `.branch-card` (`.mine`): Lưới nhánh song song (`ALL` / `ANY`) nằm lồng trong `.tl-box`.
- `.flow-canvas` / `.flow-step` (`.cond`, `.action`) / `.flow-connector` / `.var-chip`: Khối dựng luồng điều kiện & tự động hóa *Khi – Nếu – Thì*.

### 2.3. Nhóm Cộng tác & Dữ liệu (`meetings`, `chat`, `tables`, `docs-wiki`)
- `.week-grid` / `.day-col` / `.mtg-block` (`.live`, `.pending`): Lưới lịch công tác tuần & thẻ sự kiện.
- `.fb-table` / `.slot-free` / `.slot-busy` / `.slot-leave` / `.slot-picked`: Ma trận tìm giờ trống Free/Busy (ẩn tiêu đề họp mật).
- `.chat-workspace` / `.conv-pane` / `.stream-pane` / `.thread-pane`: Không gian tin nhắn 3 cột có ngăn Thread đóng/mở bên phải.
- `.chat-card` / `.chat-card-kv` / `.react-chip`: Thẻ tương tác duyệt nhanh / trợ lý trong luồng chat.
- `table.bitable` / `.col-type-tag` / `.cell-edit` / `.view-switcher`: Bảng tính đa chiều hỗ trợ hàng tổng hợp `tfoot` và sửa ô tại chỗ.
- `.kanban-board` / `.kanban-col` / `.kanban-card` (và biến thể 4 cột `.kanban-4`): Bảng thẻ kéo cột trạng thái.
- `.wiki-shell` / `.wiki-tree` / `.doc-editor` / `.doc-callout` / `.doc-embed` / `.comment-rail`: Không gian Wiki 3 cột có bình luận neo khối.

### 2.4. Nhóm Quản trị mục tiêu, KPI, Thời gian & Tài liệu (`portal`, `goals`, `kpi`, `timeoff`, `drive-esign`)
- `.kpi-strip` / `.action-stat` / `.app-grid` / `.app-tile` / `.bento-grid`: Khối hành động đầu trang và kho ứng dụng Workplace.
- `.align-tree` / `.align-children`: Cây phân cấp căn chỉnh OKR.
- `.metric-card` / `.bar-track` / `.nine-box` / `.box-cell`: Thẻ chỉ số Dashboard BI và ma trận 9 ô KPI.
- `.clock-card` / `.bal-card` / `.deduct-preview`: Thẻ chấm công ca, quỹ phép và tính trước khấu trừ.
- `.pdf-page` / `.sig-box` / `.qr-box` / `.quota-bar`: Khung xem trước PDF, vị trí chữ ký nội bộ và mã QR xác minh.

---

## 3. Quy tắc kiểm tra chất lượng UI (UI Gate Checklist)

Mọi HTML/CSS khi chuyển vào Rust (`platform-web`) phải đạt 7 điều kiện sau:
1. **Không hex/rgba rời trong component** — toàn bộ màu, bo góc, khoảng cách, shadow lấy từ `:root`.
2. **Không gradient, không emoji làm icon** — chỉ dùng SVG nét `1.75–2px`, `stroke="currentColor"`, kèm nhãn chữ hoặc `aria-label`.
3. **Nhãn `<label>` luôn hiển thị** bên cạnh mọi `<input>` / `<select>` / `<textarea>`.
4. **Độ tương phản chữ >= 4.5:1**; phân biệt rõ `--ink`, `--ink-soft`, `--ink-faint`.
5. **Focus ring thấy được** (`:focus-visible` dùng `--focus-ring`) và `cursor: pointer` cho mọi nút bấm/thẻ tương tác.
6. **Responsive 375 / 768 / 1024 / 1440**: không vỡ khung, bảng dài bọc trong `.table-wrap` (`overflow-x: auto`), không cuộn ngang toàn trang.
7. **Tôn trọng `prefers-reduced-motion`:** `@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }`.
