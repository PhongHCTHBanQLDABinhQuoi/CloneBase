# Gói 7 — Dự án, đất đai, tài sản, hồ sơ dân

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **4 mục** (1 Thiếu hẳn + 3 Một phần) trên 4 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `ipm` — Dự án đầu tư | `ipm.md` (111 mục) | 0 | 0 | 100% |
| `gpmb` — Giải phóng mặt bằng | `gpmb.md` (65 mục) | 0 | 2 | 98% |
| `assets` — Tài sản | `assets.md` (83 mục) | 1 | 0 | 98% |
| `citizen` — Hồ sơ dân | `citizen.md` (99 mục) | 0 | 1 | 99% |
| **Cộng** | | **1** | **3** | |

## 2. Mục Thiếu hẳn — làm trước

### `assets` — Tài sản (1 mục)

- **assets.md #81** · *Trường tùy biến* — Thêm trường dữ liệu tự định nghĩa cho tài sản (ngoài 27 trường cố định)

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`gpmb` — Giải phóng mặt bằng** (2 mục): Chi tiết · Thông tin (1) · Cấu hình (1)

**`citizen` — Hồ sơ dân** (1 mục): Cấu hình (1)

## 4. Ranh giới riêng của gói này

- **Hồ sơ dân là PII tuyệt đối không được lên Git, Google hay NotebookLM.** Không đưa tên, địa chỉ, số giấy tờ vào tệp tài liệu, tệp mẫu, thông điệp commit hay báo cáo — kể cả làm ví dụ.
- Chỗ nào Rust đang **chặt hơn** Node (đã ghi nhận ở `ipm.rs:289`) thì **giữ nguyên cái chặt hơn** và ghi vào cổng đối chiếu như một ngoại lệ cố ý. Tuyệt đối không nới Rust cho khớp Node.
- Gói này chỉ còn 4 mục nên phần lớn thời gian là **kiểm lại**: chạy cổng đối chiếu cho cả 4 phân hệ và bấm thử thật, đừng mở thêm việc ngoài bảng.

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
