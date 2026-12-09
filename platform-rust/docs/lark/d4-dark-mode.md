# D4 — Biến thể Chế độ Tối (Dark Mode Tokens & Contrast WCAG AA)

> **Mockup tương tác:** [`../../mockups/d4-dark-mode.html`](../../mockups/d4-dark-mode.html).  
> **Đích gộp:** Dùng `[data-theme="dark"]` (hoặc `@media (prefers-color-scheme: dark)`) trong `platform-rust/DESIGN.md`.

## Bộ Token Dark Mode (Đảm bảo tương phản ≥ 4.5:1)

```css
[data-theme="dark"] {
  --bg: #0b1120;
  --surface: #0f172a;
  --surface-2: #1e293b;
  --ink: #f8fafc;         /* tương phản ~16:1 trên --surface */
  --ink-soft: #cbd5e1;    /* tương phản ~10.8:1 trên --surface */
  --ink-faint: #94a3b8;   /* tương phản ~5.7:1 trên --surface (>= 4.5:1) */
  --border: #334155;
  --border-strong: #475569;
  --brand: #020617;
  --accent: #38bdf8;
  --accent-hover: #7dd3fc;
  --accent-ink: #0f172a;
  --accent-soft: rgba(56, 189, 248, 0.16);
  --ok: #34d399;     --ok-soft: rgba(52, 211, 153, 0.16);
  --warn: #fbbf24;   --warn-soft: rgba(251, 191, 36, 0.16);
  --danger: #f87171; --danger-soft: rgba(248, 113, 113, 0.16);
  --info: #60a5fa;   --info-soft: rgba(96, 165, 250, 0.16);
}
```
