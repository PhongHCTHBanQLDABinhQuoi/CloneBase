# D2 — Thư viện Thành phần Chuẩn hóa (Component Gallery)

> **Đích gộp:** Dành cho Lane A (Nền) fold vào `platform-rust/DESIGN.md`.  
> **Mockup tương tác:** [`../../mockups/d2-component-gallery.html`](../../mockups/d2-component-gallery.html).

## Bảng ánh xạ Thành phần → Token CSS

| Thành phần | Biến thể | Token sử dụng |
|---|---|---|
| **Button (`.btn`)** | Primary, Secondary, Ghost, Ok, Warn, Danger, Disabled, Loading | `--accent`, `--accent-hover`, `--ok`, `--warn`, `--danger`, `--surface`, `--border-strong`, `--focus-ring` |
| **Form Controls** | Input, Select, Textarea, Checkbox, Radio, Switch (`.switch`) | `--surface`, `--border-strong`, `--accent`, `--danger` (`.is-invalid`), `--r-sm` |
| **Table (`.data-table`)** | Sortable header (`aria-sort`), Row selection checkbox, Pagination | `--surface-2`, `--border`, `--accent-soft` (selected row), `--mono` |
| **Badge / Chip** | Neutral, Info, Warn, Ok, Danger, Accent | `--*-soft` nền + `--*` chữ, `--r-pill` |
| **Navigation & Flow** | Tabs, Breadcrumb (`.breadcrumb`), Stepper (`.stepper`), Pagination | `--accent`, `--ink-soft`, `--border` |
| **Overlays & Feedback** | Modal (`.modal-backdrop` + `.modal`), Drawer (`.drawer`), Tooltip, Toast, Progress Bar, Avatar | `--sh-2`, `--surface`, `--ink`, `--accent`, `--ok` |
