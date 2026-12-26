# Gói 8 — Quản trị và tự động hóa

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **43 mục** (3 Thiếu hẳn + 40 Một phần) trên 2 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

> **Quyết định đã chốt (26/12/2026, HCTH):** gói 1 và gói 8 từng cùng dựng một tệp
> `components/layout/CommandPalette.vue` cho **hai tính năng khác nhau**. Khi gộp vào `main` đã tách:
> `CommandPalette.vue` = tìm nhanh toàn hệ thống (**Ctrl + K**), `ShortcutPalette.vue` = bảng lệnh
> điều hướng kèm phím tắt (**Ctrl + Shift + K**). **Giữ nguyên cách gán phím này, không gộp lại
> hai tệp, không trả bảng lệnh về Ctrl + K.**

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `admin` — Quản trị hệ thống | `admin.md` (118 mục) | 3 | 40 | 80% |
| `automation` — Tự động hóa | `automation.md` (46 mục) | 0 | 0 | 100% |
| **Cộng** | | **3** | **40** | |

## 2. Mục Thiếu hẳn — làm trước

### `admin` — Quản trị hệ thống (3 mục)

- **admin.md #10** · *Bảng* — Cột **Đăng nhập gần nhất** (hoặc "Chưa đăng nhập")
- **admin.md #59** · *Thông tin* — Khối **Phân hệ hỗ trợ bàn giao** (phân hệ tự khai báo móc nối)
- **admin.md #118** · *Nền tảng* — **Cài như ứng dụng (PWA)**: đăng ký service worker trong ngữ cảnh an toàn, không lưu đệm `/api/` và `/files/`

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`admin` — Quản trị hệ thống** (40 mục): Bảng (9) · Đăng nhập (4) · Biểu đồ (3) · Điều hướng (2) · Bộ lọc (2) · Thao tác (2) · Hàng loạt (2) · Ma trận (2) · Mã API (2) · Webhook (2) · Tài liệu API (2) · Form (1) · Biểu trưng (1) · Trạng thái (1) · Công cụ (1) · Nhật ký (1) · Phiên (1) · Danh sách (1) · Thanh trên (1)

## 4. Ranh giới riêng của gói này

- Vai trò thừa kế theo nhóm là **đường leo thang quyền**: mỗi màn hình mới về vai trò, nhóm, hay gán quyền phải có ca kiểm thử chứng minh người dùng thường không lấy được quyền cao hơn qua đường thừa kế.
- **Quản trị hệ thống KHÔNG vượt quyền thực thể đã đăng ký.** Màn hình quản trị không được thêm lối đi tắt bỏ qua kiểm quyền per-object.
- Hai lỗi của Node đã ghi nhận, phải sửa ở bản Rust chứ đừng chép theo: (a) nhân sự đổi được email của tài khoản quản trị; (b) khai báo hàng loạt nhận cả ngày không tồn tại.
- Tự động hóa chạy dưới quyền nào thì phải ghi rõ trên màn hình; không để một kịch bản tự động chạy bằng quyền cao hơn người tạo ra nó.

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
