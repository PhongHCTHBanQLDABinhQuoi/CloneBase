# Vỏ giao diện (UI Shell Non-PII) cho 5 phân hệ nhạy cảm: HRM · Payroll · Citizen · GPMB · IPM

> **Phạm vi nghiêm ngặt:** Tài liệu và mockup đi kèm ([`../../mockups/shell-ui-pii-modules.html`](../../mockups/shell-ui-pii-modules.html)) **CHỈ mô tả khung bố cục (layout shell), nhãn trường và ô giả lập trống** theo `DESIGN.md`.  
> **⛔ Ranh giới bảo mật:** Không đọc mã nguồn backend, không mô tả chi tiết thuật toán phân quyền/mã hóa, **KHÔNG chứa bất kỳ dữ liệu thật hay PII nào** (không tên thật, không CCCD, không số điện thoại, không địa chỉ, không số tài khoản ngân hàng, không số tiền lương hay giá trị bồi thường thật). Toàn bộ hiện thực backend, mã hóa at-rest và kiểm quyền field-level do AI chính thực hiện ở cuối lộ trình Lane B.

---

## 1. Nguyên tắc thiết kế chung cho vùng giao diện nhạy cảm

1. **Cảnh báo phạm vi & Masking mặc định trên UI:** Mọi trường nhạy cảm (CCCD, tài khoản ngân hàng, nội dung đơn tố cáo, phiếu lương, số tiền bồi thường/vốn) trên giao diện phải hỗ trợ trạng thái **che mặc định (`[Ẩn theo quyền]`)** và chỉ giải mã/hiển thị khi phiên hiện tại được backend xác thực đúng vai trò nghiệp vụ (quản trị hệ thống `*` không tự động được xem).
2. **Không đưa giá trị nhạy cảm vào tiêu đề trang, breadcrumb, toast, hay URL:** Đường dẫn chỉ dùng mã định danh trừu tượng (`/hrm/:id`, `/citizen/petitions/:id`, `/gpmb/cases/:id`, `/ipm/projects/:id`), không gắn tên người dân hoặc số CCCD lên URL hoặc thông báo trình duyệt.
3. **Thống nhất App Shell & Design Tokens:** Giữ nguyên thanh bên `--brand`, màu nhấn `--accent`, nút chuẩn, thẻ chuẩn, bảng `.table-wrap` và quy tắc responsive `≤ 768px` từ `00-design-system.md`.

---

## 2. Cấu trúc bố cục từng phân hệ (Chỉ Layout & Nhãn)

### 2.1. `hrm` — Hồ sơ nhân sự
- **Thanh trên:** Bộ lọc theo Phòng ban / Vị trí việc làm + nút *"Đề xuất cập nhật hồ sơ"* (dành cho cá nhân gửi duyệt) + nút *"Xuất báo cáo biến động"* (chỉ hiện với vai trò CBNS).
- **Vùng danh sách (trái) / Chi tiết phân tab (phải):**
  - Tab 1: *Vị trí việc làm & Định biên* (Mã vị trí, Phòng ban, Trạng thái công tác).
  - Tab 2: *Giấy tờ có hạn & Nhắc hạn* (Nhãn loại giấy tờ, Ngày hết hạn, Trạng thái nhắc — giá trị định danh cá nhân hiển thị dạng ô che `[Ẩn theo quyền]`).
  - Tab 3: *Người phụ thuộc & Quyết định nhân sự* (Tài khoản ngân hàng / CCCD luôn có khóa bảo vệ, không xuất trong tìm kiếm toàn cục).

### 2.2. `payroll` — Lương & Thu nhập
- **Quy tắc hiển thị bắt buộc:** Tách rạch ròi 2 góc nhìn:
  - *Phiếu lương cá nhân ("Phiếu của tôi"):* Chỉ chính chủ mới xem được sau bước xác thực; gồm các ô nhãn *Kỳ lương*, *Tổng hợp công*, *Khấu trừ*, *Thực lĩnh* và nút *"Xác nhận phiếu lương"* / *"Gửi thắc mắc"*.
  - *Quản lý kỳ lương (chỉ Kế toán/CBNS được cấp quyền `payroll.*`):* Bảng chọn kỳ tổng hợp, thanh trạng thái luồng (*Nháp → Kiểm tra công thức → Trình duyệt → Phát hành phiếu*), nút tải mẫu chuyển khoản (xử lý hoàn toàn tại backend).

### 2.3. `citizen` — Tiếp công dân & Đơn thư
- **Quy tắc ẩn danh người tố cáo:** Thanh cảnh báo đầu trang nhắc chế độ bảo mật danh tính người tố cáo (`[Danh tính được cô lập]`).
- **Bố cục 2 khối:**
  - *Thanh chuyển góc nhìn:* `Lịch & Sổ tiếp công dân` | `Danh sách đơn thư theo hạn Luật` | `Tra cứu tình trạng đơn`.
  - *Bảng theo dõi tiến độ xử lý:* Cột `Mã đơn`, `Loại phân loại`, `Thời hạn luật định`, `Trạng thái xử lý`, `Đơn vị thụ lý` (tuyệt đối không đưa họ tên/địa chỉ công dân ra bảng tổng hợp công khai).

### 2.4. `gpmb` — Bồi thường & Giải phóng mặt bằng
- **Bố cục tiến trình 21 bước:** Thanh bước ngang/dọc đánh số `Bước 1 → Bước 21` (hiển thị mốc hiện tại của hồ sơ đang mở) kèm tỷ lệ hoàn thành chung của dự án.
- **Các tab chi tiết trên một hồ sơ (dùng mã hồ sơ trừu tượng `HS-000`):**
  - *Tiến trình 21 bước* | *Phương án & Chi trả* | *Tái định cư* | *Bàn giao mặt bằng* | *Tệp hồ sơ (API tệp riêng)*.

### 2.5. `ipm` — Dự án đầu tư
- **Bố cục tổng quan dự án đầu tư công:**
  - Hàng thẻ chỉ số (chỉ label + placeholder số liệu): `Tổng số dự án`, `Kế hoạch vốn năm`, `Giá trị giải ngân`, `Hợp đồng đang thực hiện`.
  - Thanh tab chi tiết dự án: `Hồ sơ pháp lý` | `Gói thầu & Nhà thầu` | `Hợp đồng & Bảo lãnh` | `Kế hoạch vốn & Giải ngân` | `Báo cáo giám sát`.

---

## 3. Bàn giao cho AI chính (Lane A / Lane B cuối lộ trình)

- Mockup HTML chỉ dựng **vỏ giao diện tĩnh và placeholder trống** để thống nhất trải nghiệm trực quan trên cả 29 phân hệ theo `DESIGN.md`.
- Khi Lane B triển khai 5 phân hệ này ở cuối lộ trình, toàn bộ endpoint, schema mã hóa at-rest, kiểm quyền field-level (`user.perms.has(...)` không bypass admin), và tách kho tệp riêng (`citizen`/`gpmb`) do AI chính thiết kế và kiểm thử độc lập.
