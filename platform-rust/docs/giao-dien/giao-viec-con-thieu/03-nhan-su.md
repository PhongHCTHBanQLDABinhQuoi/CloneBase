# Gói 3 — Nhân sự

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **76 mục** (13 Thiếu hẳn + 63 Một phần) trên 4 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `hrm` — Nhân sự | `hrm.md` (114 mục) | 0 | 3 | 98% |
| `onboarding` — Nhận việc | `onboarding.md` (68 mục) | 3 | 17 | 83% |
| `recruit` — Tuyển dụng | `recruit.md` (87 mục) | 4 | 24 | 81% |
| `training` — Đào tạo | `training.md` (76 mục) | 6 | 19 | 79% |
| **Cộng** | | **13** | **63** | |

## 2. Mục Thiếu hẳn — làm trước

### `onboarding` — Nhận việc (3 mục)

- **onboarding.md #11** · *Bộ lọc* — Dòng "N quy trình" bên phải thanh lọc
- **onboarding.md #24** · *Khởi tạo quy trình* — Cảnh báo chữ đỏ "**N đầu mục chưa xác định người phụ trách**" ngay trên bảng xem trước
- **onboarding.md #26** · *Khởi tạo quy trình* — Dòng chú thích "Có thể đổi người phụ trách từng đầu mục trước khi khởi tạo. **Hạn tính theo ngày làm việc** (trừ thứ Bảy, Chủ nhật, ngày lễ)"

### `recruit` — Tuyển dụng (4 mục)

- **recruit.md #14** · *Kế hoạch năm* — Tệp đính kèm kế hoạch (tờ trình, quyết định phê duyệt): xem, tải lên, xóa
- **recruit.md #31** · *Thông tin chung* — Văn bản của đợt (thông báo tuyển dụng, quyết định thành lập hội đồng, biên bản): xem, tải lên, xóa
- **recruit.md #41** · *Ứng viên* — Kéo thẻ sang cột vòng khác để chuyển vòng; sang "Bị loại" để loại (hỏi lý do); kéo thẻ bị loại về cột vòng để khôi phục; chặn kéo vào hai cột kết quả
- **recruit.md #58** · *Hồ sơ ứng viên* — Tệp hồ sơ dự tuyển: xem, tải xuống, tải lên, xóa

### `training` — Đào tạo (6 mục)

- **training.md #6** · *Khóa của tôi* — Ba tab phạm vi kèm số lượng: **Cần hoàn thành** (`status = 'active'`) · **Đã hoàn thành** (`status = 'completed'`) · **Tự ghi danh** (danh mục khóa mở)
- **training.md #23** · *Học bài* — Khối **Hỏi đáp** (bình luận) của khóa ngay dưới nội dung bài, cho người đã ghi danh
- **training.md #27** · *Làm bài* — Hiện **hướng dẫn làm bài** của bài kiểm tra ở đầu màn làm bài
- **training.md #33** · *Kết quả bài làm* — Dòng nhắc "Bài kiểm tra này không hiển thị đáp án sau khi nộp" khi bài không công bố đáp án
- **training.md #56** · *Học viên, tiến độ* — Ô tìm theo tên học viên/phòng + ô lọc Tất cả / Đang học / Đã hoàn thành / Quá hạn
- **training.md #76** · *Cấu hình* — Xem trước mẫu chứng nhận đã nhập (tiêu đề, dòng phụ, nội dung) ngay dưới biểu mẫu

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`hrm` — Nhân sự** (3 mục): Danh sách (1) · Hồ sơ → Nghỉ phép (1) · Hồ sơ → Quyết định, tạm nghỉ (1)

**`onboarding` — Nhận việc** (17 mục): Bảng danh sách (3) · Khởi tạo quy trình (3) · Đầu mục (3) · Danh sách — tab phạm vi (2) · Chi tiết quy trình (2) · Điều hướng (1) · Trạng thái rỗng (1) · Mẫu quy trình — danh sách (1) · Mẫu — chi tiết (1)

**`recruit` — Tuyển dụng** (24 mục): Ứng viên (5) · Kế hoạch năm (4) · Hồ sơ ứng viên (3) · Kết quả (3) · Tổng quan (2) · Đợt tuyển dụng (2) · Hội đồng và vòng (2) · Thông tin chung (1) · Báo cáo (1) · Cấu hình (1)

**`training` — Đào tạo** (19 mục): Học bài (4) · Kết quả bài làm (2) · Học viên, tiến độ (2) · Chi tiết kế hoạch (2) · Khóa của tôi (1) · Làm bài (1) · Chấm bài (1) · Chứng nhận (1) · Danh mục khóa học (1) · Chi tiết khóa học (1) · Ngân hàng câu hỏi (1) · Kế hoạch năm (1) · Báo cáo (1)

## 4. Ranh giới riêng của gói này

- `hrm/h3.rs` đang có **4 ca kiểm thử giữ lớp che dữ liệu người phụ thuộc** (bản tóm tắt không được lộ tên người phụ thuộc, giá trị thông tin gia đình che theo người xem, danh sách rút gọn cho người khác, đề xuất người phụ thuộc che khi chưa có quyền). Mọi màn hình mới của gói này phải **thêm ca kiểm thử cùng kiểu**, nếu không lớp che đó sẽ bị thủng mà không ai biết.
- Hồ sơ ứng viên là dữ liệu cá nhân của người ngoài cơ quan: không đưa tên, số điện thoại, email ứng viên vào tệp tài liệu, thông điệp commit hay báo cáo.
- Nhận việc và đào tạo gắn với hồ sơ nhân sự: thêm cột hay bộ lọc nào cũng phải đi qua cùng lớp quyền của `hrm`, không mở tuyến mới rộng hơn.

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
