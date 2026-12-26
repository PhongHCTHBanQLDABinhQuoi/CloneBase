# Gói 1 — Nền tảng làm việc

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **23 mục** (12 Thiếu hẳn + 11 Một phần) trên 3 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

> **Quyết định đã chốt (26/12/2026, HCTH):** gói 1 và gói 8 từng cùng dựng một tệp
> `components/layout/CommandPalette.vue` cho **hai tính năng khác nhau**. Khi gộp vào `main` đã tách:
> `CommandPalette.vue` = tìm nhanh toàn hệ thống (**Ctrl + K**), `ShortcutPalette.vue` = bảng lệnh
> điều hướng kèm phím tắt (**Ctrl + Shift + K**). **Giữ nguyên cách gán phím này, không gộp lại
> hai tệp, không trả bảng lệnh về Ctrl + K.**

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `portal` — Cổng thông tin | `portal.md` (48 mục) | 12 | 7 | 67% |
| `dashboard` — Bảng điều hành | `dashboard.md` (60 mục) | 0 | 3 | 97% |
| `chat` — Trò chuyện | `chat.md` (61 mục) | 0 | 1 | 99% |
| **Cộng** | | **12** | **11** | |

## 2. Mục Thiếu hẳn — làm trước

### `portal` — Cổng thông tin (12 mục)

- **portal.md #2** · *Đầu trang* — Nút **Thông tin cá nhân** → trang hồ sơ
- **portal.md #3** · *Đầu trang* — Nút **Hồ sơ nhân sự** → `/hrm/{id}`, **chỉ hiện khi có phân hệ HRM**
- **portal.md #8** · *Hồ sơ* — Dòng **Chức danh** (vị trí việc làm) trong bảng thông tin
- **portal.md #10** · *Hồ sơ* — Dòng **Ngày sinh** (chỉ hiện khi có)
- **portal.md #14** · *Hồ sơ* — Nút **Gọi** (`tel:`) và **Gửi thư** (`mailto:`) trên từng thẻ người
- **portal.md #28** · *Thanh công cụ* — Số mục đang hiển thị ("N mục", đếm sau khi ẩn nguồn)
- **portal.md #35** · *Mục lịch* — **Màu mục theo nguồn** và chú thích khi rê chuột (tiêu đề, địa điểm, khoảng giờ)
- **portal.md #38** · *Chú giải* — Chấm màu theo nguồn + **báo lỗi từng nguồn** ngay trong chú giải
- **portal.md #40** · *Ghi chú* — Dòng giải thích cuối trang: chỉ hiện mục của chính bạn theo quyền xem; nền xám = ngày nghỉ; chữ xanh = ngày làm bù; bấm mục để mở chi tiết
- **portal.md #41** · *Lọc nguồn* — Lọc nguồn **phía máy chủ** (tải nhẹ hơn khi ẩn bớt nguồn)
- **portal.md #47** · *Hướng dẫn* — Chỉ dẫn thao tác trong ứng dụng lịch: chọn **"Thêm lịch từ URL"** / "Đăng ký lịch" rồi dán đường dẫn
- **portal.md #48** · *Nhận diện* — Hiện **6 ký tự đầu** của mã để người dùng đối chiếu đường dẫn đang dùng

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`portal` — Cổng thông tin** (7 mục): Hồ sơ (3) · Đầu khối (1) · Khối – chỉ số (1) · Khối (1) · Mục lịch (1)

**`dashboard` — Bảng điều hành** (3 mục): Bộ lọc (2) · Đầu trang (1)

**`chat` — Trò chuyện** (1 mục): Thời gian thực (1)

## 4. Ranh giới riêng của gói này

- Số liệu bảng điều hành **tính theo quyền của người đang xem**, không phải quyền người tạo bảng. Khi thêm widget hay ô số mới, phải đi qua cùng một lớp lọc phạm vi phòng (`scope`) mà máy chủ đã trả; không tự cộng lại ở giao diện.
- Trò chuyện: tin nhắn chỉ được hiện cho thành viên phòng trò chuyện đó. Thêm tìm kiếm hay xem trước tin nhắn thì phải kiểm quyền **ở máy chủ**, không lọc ở trình duyệt.
- Cổng thông tin là màn hình người ngoài Ban cũng có thể thấy ở tài khoản khách: không đưa thêm trường nhân sự, lương, hồ sơ dân vào đây.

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
