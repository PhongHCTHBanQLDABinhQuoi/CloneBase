# D12 — Bộ Biểu đồ & Bảng màu Trực quan hóa Dữ liệu (Data-Viz)

> **Mockup tương tác:** [`../../mockups/d12-dataviz.html`](../../mockups/d12-dataviz.html).  
> **Nguyên tắc:** Biểu đồ SVG thuần nhẹ nhàng, không phụ thuộc thư viện nặng, dùng bảng màu 5 bậc phân biệt rõ cả với người mù màu (`--viz-1..--viz-5`) đạt tương phản trên cả nền sáng và Dark Mode.

## Ánh xạ Token Biểu đồ & Loại Biểu đồ Khuyên dùng

| Mục đích Dashboard | Loại biểu đồ | Token màu đề xuất |
|---|---|---|
| Tiến độ theo phòng ban (`kpi`, `tasks`) | Thanh ngang xếp hạng (Horizontal Bar) | `--viz-1` (`#0369a1`), `--viz-2` (`#047857`), `--viz-3` (`#b45309`) |
| Xu hướng đúng hạn SLA qua 6 tháng | Đường xu hướng (Line / Area SVG) | `--viz-1` (`#0369a1`) |
| Phân bổ xếp loại A / B / C / D | Donut SVG / Stacked Bar | `--viz-2` (A), `--viz-1` (B), `--viz-3` (C), `--viz-4` (D) |
| Phễu xử lý quy trình (`workflow`, `requests`) | Funnel Bar | `--viz-1` → `--viz-5` |
