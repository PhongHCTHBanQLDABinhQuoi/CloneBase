# Thiết kế lại Trang Đích Công khai (`landing.html`)

> Tài liệu ghi nhận phương án tái thiết kế và nâng cấp tương tác [`../../landing.html`](../../landing.html), tuân thủ ranh giới bảo mật tại [`../song-song/ANTIGRAVITY-thiet-ke.md`](../song-song/ANTIGRAVITY-thiet-ke.md) và hệ thống nhận diện [`../../DESIGN.md`](../../DESIGN.md).

## 1. Kiến trúc thị giác & Tương tác nâng cao

1. **Sân khấu Hero 3D Kiến trúc ĐTXD (`Three.js` Twin-Orbit):**
   - Tổ hợp tháp đa tầng với bệ bậc thang, gân đứng dọc mặt kính, cầu nối hai cánh, lõi năng lượng chuyển động dọc trục và 2 vòng quỹ đạo vệ tinh phân hệ ngược chiều.
   - 4 góc quay tương tác trực tiếp trên HUD (*Tổng thể*, *Kết cấu*, *Liên thông*, *Mặt đứng*), chân Hero cắt vát SVG sắc nét xuống nền sáng, kèm đồ họa Isometric SVG dự phòng khi ngoại tuyến hoặc bật `prefers-reduced-motion`.
2. **Bộ sưu tập Bento 6 thẻ đồ họa thực tế (`#features`):**
   - **Tiến độ Gantt liên phòng** · **Phê duyệt Lark & Ủy quyền** · **Văn thư & Ký số NĐ 30** · **Bảng điểm KPI QĐ 09 (`94.2%`)** · **Lịch họp Thông minh (`409 Conflict`)** · **Tìm kiếm Toàn cục `Ctrl+K` & Kho Tri thức Wiki**.
   - Tiếp nối bằng thanh quy trình liên thông 4 chặng (*01 Khởi tạo* -> *02 Điều hành* -> *03 Trình ký* -> *04 Tổng hợp*).
3. **Danh mục 29 phân hệ có Tìm kiếm + Ngăn xem nhanh (`#modules`):**
   - Bộ lọc 5 nhóm nghiệp vụ kết hợp ô tìm kiếm tức thời theo tên/nhóm và ngăn chi tiết tương tác khi bấm chọn từng phân hệ (hiển thị tóm tắt phạm vi nghiệp vụ và nhãn cơ chế phân quyền `Per-Object` / `Cô lập PII`).
4. **Khoang Bảo mật Tương tác 3 tầng (`#security`):**
   - Cho phép bấm từng lớp (*Lớp 1 Per-Request*, *Lớp 2 Per-Object*, *Lớp 3 Kho PII & Audit*) để làm nổi bật trực tiếp vùng bảo vệ tương ứng trên sơ đồ phòng thủ đồng tâm.

## 2. Ranh giới bảo mật & Kiểm định kỹ thuật

- Chỉ chỉnh sửa `platform-rust/landing.html`, không chạm bất kỳ mã nguồn Rust (`.rs`), `DESIGN.md`, `demo.html` hay dữ liệu PII thật.
- 100% biểu tượng và minh họa dùng SVG/WebGL tự sinh tại chỗ, không dùng emoji, không còn tông tím AI hay chấm macOS, đạt `:focus-visible`, `prefers-reduced-motion`, vùng chạm di động `>= 44px` và an toàn khi tắt JS (`no-js`).
