# Gói 2 — Phê duyệt và quy trình

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **78 mục** (14 Thiếu hẳn + 64 Một phần) trên 4 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `requests` — Đề xuất | `requests.md` (92 mục) | 1 | 23 | 86% |
| `workflow` — Quy trình | `workflow.md` (90 mục) | 10 | 20 | 77% |
| `esign` — Ký số | `esign.md` (52 mục) | 1 | 8 | 90% |
| `delegation` — Ủy quyền | `delegation.md` (30 mục) | 2 | 13 | 71% |
| **Cộng** | | **14** | **64** | |

## 2. Mục Thiếu hẳn — làm trước

### `requests` — Đề xuất (1 mục)

- **requests.md #83** · *Sửa loại* — **Người theo dõi theo điều kiện**: các quy tắc "khi <điều kiện> thì thêm <người>"

### `workflow` — Quy trình (10 mục)

- **workflow.md #17** · *Bảng* — Cột **Người tạo + ngày tạo**, huy hiệu **Đã lưu trữ**, **lý do thất bại** hiện ngay trên dòng
- **workflow.md #23** · *Form* — Dải giới thiệu đầu form: mô tả quy trình, **bắt đầu tại bước X**, tổng số bước, huy hiệu “Có bộ đếm số phiếu”
- **workflow.md #32** · *Form* — **Tài liệu đính kèm khác** ngay khi tạo phiếu
- **workflow.md #51** · *Xử lý* — Hộp chuyển bước nêu **thời hạn bước đích** (“thời hạn N ngày làm việc”) và **gợi ý người xử lý theo cách giao việc** của bước (theo quy tắc điều kiện / ngẫu nhiên trong nhóm / người ít việc nhất / người phụ trách tự phân công)
- **workflow.md #73** · *Thiết kế – trường* — **Gom trường theo nhóm / bước** (mục gập, đếm số trường, số bắt buộc, số đầu vào), **lọc trường theo tên**, nút Mở tất cả / Thu gọn, nút “Thêm tiêu đề nhóm” riêng
- **workflow.md #75** · *Thiết kế* — **Kiểm tra hợp lệ trước khi lưu** (trường chưa có tên, mã trường sai định dạng, mã trùng, danh sách chọn rỗng, bảng chưa có cột, công thức sai cú pháp, bước chưa có tên hoặc chưa chọn người phụ trách/vai trò/phòng, quy tắc điều kiện thiếu giá trị) và **Xem trước biểu mẫu tạo phiếu**
- **workflow.md #77** · *Thiết kế* — **Nhân bản quy trình** (mở màn tạo mới với toàn bộ dữ liệu của quy trình gốc)
- **workflow.md #82** · *Nhập* — **Tải tệp CSV mẫu** theo đúng các cột của quy trình, **tải danh sách dòng lỗi**, và phần hướng dẫn định dạng (UTF-8, ngày dd/mm/yyyy, số tiền 1.234.567, nhiều lựa chọn cách nhau “;”, người ghi tên đăng nhập hoặc họ tên, trường kiểu Tệp không nhập từ tệp)
- **workflow.md #85** · *Báo cáo quy trình* — Trình bày trực quan: **thanh tiến trình** cho phễu và thời gian xử lý, định dạng thời lượng theo **phút / giờ / ngày**, **tô đỏ** khi trung bình vượt thời hạn bước hoặc % chuyển đổi < 50%
- **workflow.md #88** · *Người xử lý* — Cột **“Không có hạn”** (`no_due`), **bấm một dòng** để xem các phiếu người đó đang xử lý, nút **In**, và đoạn giải thích cách tính “lượt xử lý”

### `esign` — Ký số (1 mục)

- **esign.md #20** · *Trình ký* — Thêm bước "Cấp số, ngày ban hành" cho văn thư trong luồng ký, đặt 2 ô (Số, Ngày) trên trang

### `delegation` — Ủy quyền (2 mục)

- **delegation.md #23** · *Tạo ủy quyền* — Đoạn giải thích trong hộp thoại: người nhận xử lý thay theo phạm vi, người ủy quyền vẫn xử lý được, lịch sử ghi "thay mặt", ủy quyền không chuyển tiếp
- **delegation.md #28** · *Chân trang* — Dòng nhắc quy tắc: không tự ủy quyền, không vòng tròn, người nhận không duyệt thay phiếu do chính mình lập

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`requests` — Đề xuất** (23 mục): Sửa loại (4) · Chi tiết (3) · Công cụ (3) · Bảng (2) · Form (2) · Danh sách loại (2) · Thống kê (2) · Form – trường (1) · Xử lý (1) · Ký điện tử (1) · In (1) · Mẫu in (1)

**`workflow` — Quy trình** (20 mục): Chi tiết (5) · Form – trường (4) · Bảng (3) · Form (2) · Điều hướng (1) · Phạm vi (1) · Chọn quy trình (1) · Xử lý (1) · Màn quy trình (1) · Danh sách quy trình (1)

**`esign` — Ký số** (8 mục): Chữ ký của tôi (3) · Trình ký (2) · Khung chung (1) · Danh sách (1) · Chi tiết (1)

**`delegation` — Ủy quyền** (13 mục): Bảng danh sách (4) · Khối đang hiệu lực (3) · Tạo ủy quyền (2) · Khối đang hiệu lực (đầu trang) (1) · Bộ lọc (1) · Điều hướng (1) · Trạng thái rỗng (1)

## 4. Ranh giới riêng của gói này

- **Tệp đang trình ký khóa xóa, kể cả quản trị hệ thống.** Bất kỳ nút xóa nào thêm vào khối tệp của đề xuất / phiếu quy trình / hồ sơ ký đều phải tôn trọng khóa này ở máy chủ, không chỉ ẩn nút.
- Danh sách đề xuất và phiếu quy trình đã được máy chủ lọc **per-object** (`requests.can_view`, `perm.*`). Khi thêm cột hay bộ lọc, không được gọi tuyến trả danh sách rộng hơn rồi lọc lại ở giao diện.
- Trường bảo mật của quy trình (`hidden_fields`) không được lộ qua đường vòng: bản in, xuất Excel, xem trước, hay thông báo đều phải dùng cùng danh sách ẩn đó.
- Ủy quyền: người được ủy quyền chỉ thấy đúng phạm vi và đúng khoảng thời gian được ủy quyền; kiểm bằng ca kiểm thử, đừng tin vào giao diện.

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
