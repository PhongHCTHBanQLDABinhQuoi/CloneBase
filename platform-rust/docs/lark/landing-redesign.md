# Thiết kế lại Trang Đích Công khai (`landing.html`)

> Tài liệu ghi nhận phương án tái thiết kế toàn diện [`../../landing.html`](../../landing.html), tuân thủ ranh giới bảo mật tại [`../song-song/ANTIGRAVITY-thiet-ke.md`](../song-song/ANTIGRAVITY-thiet-ke.md) và hệ thống nhận diện [`../../DESIGN.md`](../../DESIGN.md).

## 1. Hướng nghệ thuật & Bố cục song hành (Midnight 3D Hero + Daylight Bento)

1. **Tương phản Sáng – Tối có nhịp điệu (Dual-Contrast Editorial):**
   - **Hero tối kiến trúc (`#050a14` -> `#0c192d`):** Sân khấu rộng bên phải dành trọn cho **mô hình 3D tổ hợp tháp Ban QLDA** (`Three.js` kính-thép + khung `EdgesGeometry` phát sáng + quỹ đạo 3 vệ tinh phân hệ + bộ nút chuyển 3 góc nhìn `Tổng thể` / `Kết cấu` / `Liên thông`), kèm hình minh họa Isometric SVG dự phòng khi ngoại tuyến hoặc bật `prefers-reduced-motion`.
   - **Khu vực nội dung ban ngày (`#f4f7fb` / `#ffffff`):** Đồng bộ tuyệt đối với `DESIGN.md` (`#0f172a`, `#0369a1`, `#e2e8f0`) giúp khối nội dung nghiệp vụ sáng rõ, sang trọng và dễ đọc.
   - **Khoang Bảo mật (`#security`):** Quay lại nền tối kiến trúc sâu với đồ họa Sơ đồ Pháo đài 3 tầng đồng tâm (*Per-Request* -> *Per-Object* -> *Kho PII Cô lập*).
2. **Đồ họa minh họa nghiệp vụ thực trong thẻ Bento (`#features`):**
   - **Tiến độ Gantt liên phòng:** Biểu đồ tiến độ 3 giai đoạn (*Chuẩn bị đầu tư*, *Thẩm định & Đấu thầu*, *Nghiệm thu & Quyết toán*) và mốc thời gian hiện tại.
   - **Phê duyệt Lark & Ủy quyền:** Sơ đồ luồng duyệt nhiều bước kèm nhãn trạng thái (`ĐÃ GỬI`, `CHỜ DUYỆT SLA 4h`, `Ký số`).
   - **Văn thư & Ký số Nghị định 30:** Minh họa tờ văn bản `Số 312/TB-QLDA` kèm con dấu xác thực số `LOCKED · NĐ30`.
   - **Bảng điểm KPI QĐ 09:** Thẻ điểm `94.2%` và biểu đồ vùng xu hướng SVG nhiều điểm.
   - **Chuỗi nghiệp vụ 4 chặng:** *01 Khởi tạo* -> *02 Điều hành* -> *03 Trình ký* -> *04 Tổng hợp*.
3. **Danh mục 29 phân hệ có bộ lọc & biểu tượng SVG hai sắc độ (`#modules`):**
   - Lọc theo 5 miền (*Điều hành & Mục tiêu*, *Hành chính – Văn thư*, *Nhân sự – Thời gian*, *Dự án – GPMB – Tài sản*, *Nền tảng & Tự động*) với icon SVG riêng theo từng nhóm.

## 2. Ranh giới bảo mật & Kiểm định kỹ thuật

- Chỉ chỉnh sửa `platform-rust/landing.html`, không chạm bất kỳ mã nguồn Rust (`.rs`), `DESIGN.md`, `demo.html` hay dữ liệu PII thật.
- 100% biểu tượng và minh họa dùng SVG/WebGL tự sinh tại chỗ (không phụ thuộc file ảnh ngoài có nguy cơ 404), không dùng emoji, tương phản WCAG AA, `:focus-visible`, vùng chạm di động `>= 44px`, an toàn khi tắt JS (`no-js`) hoặc ngoại tuyến.
