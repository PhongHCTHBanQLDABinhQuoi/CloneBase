# Thiết kế lại Trang Đích Công khai (`landing.html`)

> Tài liệu ghi nhận phương án tái thiết kế và nâng cấp hiệu ứng chuyên sâu [`../../landing.html`](../../landing.html), tuân thủ ranh giới bảo mật tại [`../song-song/ANTIGRAVITY-thiet-ke.md`](../song-song/ANTIGRAVITY-thiet-ke.md) và hệ thống nhận diện [`../../DESIGN.md`](../../DESIGN.md).

## 1. Hệ thống hiệu ứng & Chuyển động chuyên sâu (GPU-Only + Safe Fallback)

1. **Đồ họa WebGL 3D Hậu kỳ Bloom & Luồng dữ liệu Bezier (`#scene`):**
   - Tích hợp `EffectComposer` + `UnrealBloomPass` + `OutputPass` kết hợp `mix-blend-mode: screen` trên nền đen thuần, tạo ánh sáng rực nét trên cạnh kính và hạt năng lượng mà không để lộ đường viền khung canvas.
   - Bổ sung 3 tuyến cong `QuadraticBezierCurve3` nối giữa các khối cánh với tháp trung tâm kèm hạt truyền gói dữ liệu chuyển động liên tục, cộng mặt phẳng quét Hologram di chuyển dọc trục đứng tháp chính và 4 góc quay camera (*Tổng thể*, *Kết cấu*, *Liên thông*, *Mặt đứng*).
2. **Biên đạo cuộn & Vẽ đồ họa SVG thời gian thực (`GSAP` + `ScrollTrigger` + `Lenis`):**
   - Thanh tiến độ cuộn siêu mảnh trên đỉnh (`#scrollProgress`) đồng bộ mượt với `Lenis`.
   - Khối Hero tách lớp xuất hiện có nhịp (`stagger: 0.08`), thanh quy trình 4 chặng trượt nối tiếp (`stagger: 0.1`).
   - Biểu đồ Gantt trượt mở thanh ngang theo tỷ lệ `scaleX(0 -> 1)`, đường xu hướng KPI `94.2%` tự vẽ nét qua `stroke-dashoffset`, con dấu NĐ 30 và vòng radar Bảo mật xoay đồng tâm ngược chiều bằng CSS GPU-only.
   - Ánh sáng phản chiếu theo con trỏ nhẹ trên bề mặt 6 thẻ Bento (`--bx`, `--by`) và vệt quét sáng khi rê chuột lên nút CTA chính.
3. **Tương tác nghiệp vụ thực tế (`#modules` & `#security`):**
   - Lọc 29 phân hệ theo 5 miền + ô tìm kiếm tức thời (`#modSearch`) + ngăn chi tiết tương tác (`#modDetail`) hiển thị phạm vi nghiệp vụ và nhãn phân quyền (`Per-Object`, `Cô lập PII`, `File Lock`).
   - Khoang Bảo mật 3 tầng cho phép bấm từng lớp (*Lớp 1 Per-Request*, *Lớp 2 Per-Object*, *Lớp 3 Kho PII & Audit*) để làm nổi bật tương ứng trên sơ đồ phòng thủ.

## 2. Ranh giới bảo mật & Kiểm định kỹ thuật

- Chỉ chỉnh sửa `platform-rust/landing.html`, không chạm bất kỳ mã nguồn Rust (`.rs`), `DESIGN.md`, `demo.html` hay dữ liệu PII thật.
- Tự động tắt toàn bộ hoạt ảnh, WebGL 3D và thanh tiến độ cuộn khi `prefers-reduced-motion: reduce`, hiển thị đồ họa Isometric SVG dự phòng khi ngoại tuyến hoặc tắt WebGL.
