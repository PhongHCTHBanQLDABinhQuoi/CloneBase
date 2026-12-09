# Thiết kế lại Trang Đích Công khai (`landing.html`)

> Tài liệu ghi nhận phương án nâng cấp giao diện và trải nghiệm cho [`../../landing.html`](../../landing.html), tuân thủ ranh giới bảo mật tại [`../song-song/ANTIGRAVITY-thiet-ke.md`](../song-song/ANTIGRAVITY-thiet-ke.md) và hệ thống nhận diện tại [`../../DESIGN.md`](../../DESIGN.md).

## 1. Mục tiêu nâng cấp

1. **Khử cảm giác "mẫu AI chung chung":** Loại bỏ hoàn toàn mảng màu tím/indigo (`#6366f1`), chấm cửa sổ macOS (`#ff5f57`, `#febc2e`, `#28c840`), hiệu ứng hạt nhiễu toàn màn hình và đốm sáng bám chuột gây phân tâm.
2. **Ngôn ngữ kiến trúc công quyền hiện đại:** Đồng bộ hệ màu xanh bản vẽ kỹ thuật (`#0369a1` / `#0284c7` / `#38bdf8`) trên nền xanh đậm (`#070d18` / `#0f1a2e`), kết hợp phông `Be Vietnam Pro` và `JetBrains Mono` (`tabular-nums`) cho mã văn bản, số liệu.
3. **Thể hiện giá trị nghiệp vụ thực ngay ở Hero:** Thay thẻ tĩnh bằng mô phỏng **Bàn làm việc tương tác 4 tab** (*Phê duyệt*, *Văn thư NĐ 30*, *Lịch họp*, *Dự án & KPI*) sử dụng hoàn toàn dữ liệu minh họa phi định danh (non-PII).

## 2. Cấu trúc trang & Cải tiến UX

- **Điều hướng trên cùng (`#nav`) + Ngăn kéo di động (`#mobileDrawer`):**
  - Bổ sung ngăn kéo điều hướng thật cho `#menuBtn` với `aria-expanded`, `aria-controls`, đóng bằng phím `Escape` và vùng chạm tối thiểu `44px` trên di động (`<= 768px`).
  - Giữ liên kết chuyển hướng chính tới `/app` (`Đăng nhập`) và `skip-link` đầu trang.
- **Hero + Skyline 3D tiết chế (`#scene`):**
  - Tinh chỉnh cảnh Three.js về dải màu xanh dương kiến trúc, tắt tự động khi `prefers-reduced-motion: reduce`, ngoại tuyến hoặc cuộn trang để nhường khung hình.
- **Quy trình khép kín 4 chặng (`#lifecycle`):**
  - Minh họa dòng chảy liên thông: *Chặng 01 Khởi tạo & Giao việc* -> *Chặng 02 Phối hợp & Họp* -> *Chặng 03 Đề xuất & Trình ký* -> *Chặng 04 Tổng hợp & KPI*.
- **Danh mục 29 phân hệ có bộ lọc (`#modules`):**
  - Nâng cấp từ dải chữ chạy đơn thuần thành lưới 29 phân hệ cho phép lọc theo 5 nhóm nghiệp vụ (*Điều hành & Mục tiêu*, *Hành chính – Văn thư*, *Nhân sự – Thời gian*, *Dự án – GPMB – Tài sản*, *Nền tảng & Tự động*) kèm dải ticker phụ phía dưới.
- **Sơ đồ Phòng thủ chiều sâu (`#security`):**
  - Trực quan hóa cơ chế kiểm quyền 2 lớp ở backend (*Lớp 1 Per-Request* -> *Lớp 2 Per-Object* -> *Lớp 3 Cô lập PII*).

## 3. Ranh giới bảo mật & Kiểm định kỹ thuật

- Chỉ chỉnh sửa `platform-rust/landing.html`, không chạm bất kỳ mã nguồn Rust (`.rs`), `DESIGN.md`, `demo.html` hay dữ liệu thực.
- 100% icon dùng SVG nét (`stroke`), không dùng emoji, tương phản WCAG AA >= 4.5:1 và an toàn khi trình duyệt tắt JS (`no-js`) hoặc CDN ngoại tuyến.
