# Gói 6 — Họp, đặt chỗ, công việc

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **93 mục** (14 Thiếu hẳn + 79 Một phần) trên 3 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `meetings` — Cuộc họp | `meetings.md` (90 mục) | 7 | 35 | 72% |
| `booking` — Đặt chỗ | `booking.md` (84 mục) | 2 | 6 | 94% |
| `tasks` — Công việc | `tasks.md` (98 mục) | 5 | 38 | 75% |
| **Cộng** | | **14** | **79** | |

## 2. Mục Thiếu hẳn — làm trước

### `meetings` — Cuộc họp (7 mục)

- **meetings.md #10** · *Thẻ sự kiện* — **Màu viền theo loại cuộc họp** + hàng chú giải màu dưới lưới; dấu ↻ cho lần họp thuộc chuỗi; số sự kiện trong tuần
- **meetings.md #15** · *Lời mời* — Nút **Tham dự** / **Không tham dự (bắt buộc lý do)** ngay trên dòng, không phải mở chi tiết
- **meetings.md #41** · *Điểm danh* — Gợi ý sẵn **“Vắng có lý do”** cho người đã báo vắng hoặc đang có đơn nghỉ phép/công tác; huy hiệu **“Có đơn nghỉ/công tác”** trên dòng
- **meetings.md #45** · *Chương trình* — Cảnh báo **tổng thời lượng chương trình vượt thời gian cuộc họp** (hiện “n/m phút”)
- **meetings.md #55** · *Kết luận* — **Mẫu soạn sẵn cho Thông báo kết luận** (“Ngày …, tại …, … chủ trì … Tham dự có: …”, “Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, … kết luận như sau:”, đánh số các kết luận kèm người được giao và thời hạn, câu kết của Phòng HCTH)
- **meetings.md #56** · *Kết luận* — **Tạo dự thảo văn bản đi** từ Thông báo kết luận (mở biểu mẫu văn bản đi với mã loại TBKL/TB, trích yếu, ghi chú kèm liên kết cuộc họp, danh sách người nhận nội bộ = thành phần dự họp)
- **meetings.md #71** · *Danh sách* — **Tạm dừng / Tiếp tục / Kết thúc** ngay trên dòng (theo `can_manage`)

### `booking` — Đặt chỗ (2 mục)

- **booking.md #28** · *Bộ lọc* — Lọc theo **một tài nguyên cụ thể**, chỉ lượt **sắp tới**, đổi số dòng
- **booking.md #69** · *Bảng* — Nút **Lịch** mở Lịch tuần đã lọc đúng loại tài nguyên

### `tasks` — Công việc (5 mục)

- **tasks.md #20** · *Gantt* — Vẽ đường nối phụ thuộc (FS/SS/FF/SF), tô đỏ khi ngày việc sau vi phạm ràng buộc
- **tasks.md #64** · *Ngày hoàn thành* — Điều chỉnh ngày hoàn thành thực tế kèm lý do; xem nhật ký các lần điều chỉnh
- **tasks.md #65** · *Nhóm việc* — Đổi nhóm việc ngay trong chi tiết
- **tasks.md #70** · *Cấu hình phân hệ* — Tiền tố mã việc, bắt buộc hạn, bắt buộc mô tả, số giờ làm/ngày, ngưỡng SPI
- **tasks.md #86** · *Trang dự án – Cấu hình* — Trường tùy chỉnh: thêm / sửa / xóa / sắp thứ tự; bắt buộc, hiện thành cột, điều kiện hiển thị

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`meetings` — Cuộc họp** (35 mục): Chi tiết chuỗi (4) · Điều hướng (3) · Bảng (2) · Biểu mẫu (2) · Điểm danh (2) · Danh sách (2) · Thao tác (2) · Bộ lọc (1) · Lời mời (1) · Phạm vi (1) · Sau khi lưu (1) · Chi tiết (1) · Dải cảnh báo (1) · Thành phần (1) · Chuẩn bị (1) · Biểu quyết (1) · Biên bản (1) · In (1) · Menu ⋯ (1) · Lịch phòng (1) · Công cụ (1) · Biểu đồ (1) · Việc sau họp (1) · Thêm (1) · Trợ giúp (1)

**`booking` — Đặt chỗ** (6 mục): Chi tiết (2) · Điều hướng (1) · Trạng thái rỗng (1) · Bộ lọc (1) · Bảng (1)

**`tasks` — Công việc** (38 mục): Gantt (3) · Thống kê (3) · Chi tiết (2) · Chi tiết – thao tác (2) · Gia hạn (2) · Dự án – danh sách (2) · Trang dự án – quản trị (2) · Việc lặp lại (2) · Nhân viên của tôi (2) · Kanban (1) · Lịch tháng (1) · Giao việc (1) · Phụ thuộc (1) · Nhãn, cờ (1) · Thông tin bổ sung (1) · Nhãn (quản lý) (1) · Mẫu dự án (1) · Trang dự án (1) · Trang dự án – Công việc (1) · Trang dự án – mốc (1) · Trang dự án – nhóm việc (1) · Trang dự án – Tổng quan (1) · Trang dự án – Tài liệu (1) · Trang dự án – Hoạt động (1) · Trang dự án – Báo cáo tiến độ (1) · Trang dự án – Cấu hình (1) · Nhập Excel (1)

## 4. Ranh giới riêng của gói này

- Lịch của người khác chỉ được trả **mức bận/rảnh**, không trả tiêu đề, địa điểm hay thành phần cuộc họp. Màn hình chọn giờ họp và màn hình đặt chỗ đều theo quy tắc này.
- Công việc: người xem chỉ thấy việc trong phạm vi phòng mình phụ trách hoặc việc của chính mình. Thêm bảng Kanban, biểu đồ hay bộ lọc mới thì giữ nguyên phạm vi đó ở máy chủ.
- Tệp đính kèm của công việc đi qua cùng lớp quyền của kho tài liệu, không mở tuyến tải riêng.

## 5. Cấm (nhắc lại, đủ cả ở 00-LUAT-CHUNG.md)

- Không gọi cổng **8080 / 8081** — đó là hệ thống đang chạy thật với cơ sở dữ liệu thật.
- Không chạm `.env`, `data/`, `data-demo/`, `migrations/0007_assets.sql`.
- Không nới lỏng phân quyền để màn hình chạy được. Thấy vướng quyền thì ghi chú lại, để người quyết.
- Không dựng dữ liệu giả để màn hình trông có số. Trống thì để trạng thái rỗng.
- Không đưa tên thật, tài khoản, số điện thoại của cán bộ hay người dân vào mã, tài liệu, thông điệp commit hay báo cáo — kho này **công khai**.
- Không `push --force`, không viết lại lịch sử, không thêm thư viện mới.

## 6. Khi làm xong một mục

1. Sửa đúng dòng đó trong bảng đối chiếu: `**Thiếu**` hoặc `**Một phần**` → `**Có**`, và viết lại ô ghi chú cho đúng thực tế.
2. Cập nhật dòng đếm ở mục 1 của bảng (Có / Một phần / Thiếu / mức phủ) và ghi **"chấm lại <ngày> <giờ>"**.
   Ghi cả giờ là bắt buộc: ngày 25/12 đã có hai bảng chấm **trước** lần gộp 11 phút rồi báo thiếu 31 mục vốn đã làm xong — mất nửa buổi rà lại.
3. Commit theo từng cụm chức năng, đừng dồn một commit cho cả gói.
