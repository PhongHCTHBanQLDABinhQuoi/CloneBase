# Giao Antigravity — toàn bộ phần giao diện được phép chạm

> **245 mục** trên **11 phân hệ**. Chỉ sửa giao diện trong `platform-rust/web/src/**`.
> Nguồn danh sách: `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số hiệu mục = số dòng trong bảng đó.
> Ngày giao: 26/12/2026.

## 1. Ba vùng cấm tuyệt đối

### 1.1. Năm phân hệ KHÔNG được mở (`CLAUDE.md` §4)

Antigravity gửi dữ liệu về Google, nên **không đọc, không mở, không sửa** tệp của:
`hrm` (hồ sơ nhân sự) · `payroll` (tiền lương) · `citizen` (tiếp công dân) · `gpmb` (giải phóng mặt bằng) · `ipm` (dự án đầu tư).
13 mục còn thiếu của 5 phân hệ này **không nằm trong bản giao việc này**; phiên chạy tại máy sẽ làm.

### 1.2. Không chạm máy chủ

Không sửa `crates/**`, `migrations/**`, `server/**`, `.env`, `data/`, `data-demo/`; không chạm `auth` hay `rbac` ở bất kỳ đâu.
Gặp mục cần máy chủ đổi (thêm trường trong phản hồi, thêm tuyến, đổi quyền) thì **không tự làm**: ghi vào `platform-rust/docs/giao-dien/CAN-MAY-CHU-ANTIGRAVITY.md` theo mẫu
`- <phân hệ>.md #<số> — cần gì ở máy chủ` rồi làm tiếp mục khác.

### 1.3. Không đụng việc của phiên khác

Bốn phiên đang chạy giữ 14 phân hệ: `portal` `dashboard` `chat` `admin` `automation` `tables` `drive` `docs` `news` `payroll` `goals` `attendance` `timeoff` `kpi`.
**Không mở tệp giao diện của 14 phân hệ đó**, kể cả để "sửa nhỏ cho đồng bộ".
Tệp dùng chung (`components/ui/**`, `components/shared/**`, `assets/**`, `router/index.js`) thì được sửa, nhưng **chỉ thêm, không đổi hành vi sẵn có** — bốn phiên kia đang dựa vào chúng.

## 2. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Cộng |
|---|---|---:|---:|---:|
| `tasks` — Công việc | `tasks.md` | 5 | 38 | 43 |
| `meetings` — Cuộc họp | `meetings.md` | 7 | 35 | 42 |
| `workflow` — Quy trình | `workflow.md` | 10 | 20 | 30 |
| `recruit` — Tuyển dụng | `recruit.md` | 4 | 24 | 28 |
| `training` — Đào tạo | `training.md` | 6 | 19 | 25 |
| `requests` — Đề xuất | `requests.md` | 1 | 23 | 24 |
| `onboarding` — Nhận việc | `onboarding.md` | 3 | 17 | 20 |
| `delegation` — Ủy quyền | `delegation.md` | 2 | 13 | 15 |
| `esign` — Ký số | `esign.md` | 1 | 8 | 9 |
| `booking` — Đặt chỗ | `booking.md` | 2 | 6 | 8 |
| `assets` — Tài sản | `assets.md` | 1 | 0 | 1 |
| **Cộng** | | **42** | **203** | **245** |

Thứ tự: làm hết **Thiếu** của một phân hệ rồi mới sang **Một phần** của chính phân hệ đó; xong hẳn một phân hệ mới sang phân hệ kế. Đừng nhảy qua lại.

## 3. Mục Thiếu hẳn (42 mục) — làm trước

### `tasks` — Công việc (5 mục)

- **tasks.md #20** · *Gantt* — Vẽ đường nối phụ thuộc (FS/SS/FF/SF), tô đỏ khi ngày việc sau vi phạm ràng buộc
- **tasks.md #64** · *Ngày hoàn thành* — Điều chỉnh ngày hoàn thành thực tế kèm lý do; xem nhật ký các lần điều chỉnh
- **tasks.md #65** · *Nhóm việc* — Đổi nhóm việc ngay trong chi tiết
- **tasks.md #70** · *Cấu hình phân hệ* — Tiền tố mã việc, bắt buộc hạn, bắt buộc mô tả, số giờ làm/ngày, ngưỡng SPI
- **tasks.md #86** · *Trang dự án – Cấu hình* — Trường tùy chỉnh: thêm / sửa / xóa / sắp thứ tự; bắt buộc, hiện thành cột, điều kiện hiển thị

### `meetings` — Cuộc họp (7 mục)

- **meetings.md #10** · *Thẻ sự kiện* — **Màu viền theo loại cuộc họp** + hàng chú giải màu dưới lưới; dấu ↻ cho lần họp thuộc chuỗi; số sự kiện trong tuần
- **meetings.md #15** · *Lời mời* — Nút **Tham dự** / **Không tham dự (bắt buộc lý do)** ngay trên dòng, không phải mở chi tiết
- **meetings.md #41** · *Điểm danh* — Gợi ý sẵn **“Vắng có lý do”** cho người đã báo vắng hoặc đang có đơn nghỉ phép/công tác; huy hiệu **“Có đơn nghỉ/công tác”** trên dòng
- **meetings.md #45** · *Chương trình* — Cảnh báo **tổng thời lượng chương trình vượt thời gian cuộc họp** (hiện “n/m phút”)
- **meetings.md #55** · *Kết luận* — **Mẫu soạn sẵn cho Thông báo kết luận** (“Ngày …, tại …, … chủ trì … Tham dự có: …”, “Sau khi nghe báo cáo và ý kiến của các thành viên dự họp, … kết luận như sau:”, đánh số các kết luận kèm người được giao và thời hạn, câu kết của Phòng HCTH)
- **meetings.md #56** · *Kết luận* — **Tạo dự thảo văn bản đi** từ Thông báo kết luận (mở biểu mẫu văn bản đi với mã loại TBKL/TB, trích yếu, ghi chú kèm liên kết cuộc họp, danh sách người nhận nội bộ = thành phần dự họp)
- **meetings.md #71** · *Danh sách* — **Tạm dừng / Tiếp tục / Kết thúc** ngay trên dòng (theo `can_manage`)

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

### `requests` — Đề xuất (1 mục)

- **requests.md #83** · *Sửa loại* — **Người theo dõi theo điều kiện**: các quy tắc "khi <điều kiện> thì thêm <người>"

### `onboarding` — Nhận việc (3 mục)

- **onboarding.md #11** · *Bộ lọc* — Dòng "N quy trình" bên phải thanh lọc
- **onboarding.md #24** · *Khởi tạo quy trình* — Cảnh báo chữ đỏ "**N đầu mục chưa xác định người phụ trách**" ngay trên bảng xem trước
- **onboarding.md #26** · *Khởi tạo quy trình* — Dòng chú thích "Có thể đổi người phụ trách từng đầu mục trước khi khởi tạo. **Hạn tính theo ngày làm việc** (trừ thứ Bảy, Chủ nhật, ngày lễ)"

### `delegation` — Ủy quyền (2 mục)

- **delegation.md #23** · *Tạo ủy quyền* — Đoạn giải thích trong hộp thoại: người nhận xử lý thay theo phạm vi, người ủy quyền vẫn xử lý được, lịch sử ghi "thay mặt", ủy quyền không chuyển tiếp
- **delegation.md #28** · *Chân trang* — Dòng nhắc quy tắc: không tự ủy quyền, không vòng tròn, người nhận không duyệt thay phiếu do chính mình lập

### `esign` — Ký số (1 mục)

- **esign.md #20** · *Trình ký* — Thêm bước "Cấp số, ngày ban hành" cho văn thư trong luồng ký, đặt 2 ô (Số, Ngày) trên trang

### `booking` — Đặt chỗ (2 mục)

- **booking.md #28** · *Bộ lọc* — Lọc theo **một tài nguyên cụ thể**, chỉ lượt **sắp tới**, đổi số dòng
- **booking.md #69** · *Bảng* — Nút **Lịch** mở Lịch tuần đã lọc đúng loại tài nguyên

### `assets` — Tài sản (1 mục)

- **assets.md #81** · *Trường tùy biến* — Thêm trường dữ liệu tự định nghĩa cho tài sản (ngoài 27 trường cố định)

## 4. Mục Một phần (203 mục) — gom theo nhóm màn hình

Bảng đối chiếu ghi sẵn **khuyết đúng cái gì** trong ngoặc ngay sau chữ "Một phần", còn ô Ghi chú nói cách sửa. Đọc đúng dòng đó rồi làm — không đoán, và **không dựng lại từ đầu màn hình đang chạy được**.

**`tasks` — Công việc** (38 mục): Gantt (3) · Thống kê (3) · Chi tiết (2) · Chi tiết – thao tác (2) · Gia hạn (2) · Dự án – danh sách (2) · Trang dự án – quản trị (2) · Việc lặp lại (2) · Nhân viên của tôi (2) · Kanban (1) · Lịch tháng (1) · Giao việc (1) · Phụ thuộc (1) · Nhãn, cờ (1) · Thông tin bổ sung (1) · Nhãn (quản lý) (1) · Mẫu dự án (1) · Trang dự án (1) · Trang dự án – Công việc (1) · Trang dự án – mốc (1) · Trang dự án – nhóm việc (1) · Trang dự án – Tổng quan (1) · Trang dự án – Tài liệu (1) · Trang dự án – Hoạt động (1) · Trang dự án – Báo cáo tiến độ (1) · Trang dự án – Cấu hình (1) · Nhập Excel (1)

**`meetings` — Cuộc họp** (35 mục): Chi tiết chuỗi (4) · Điều hướng (3) · Bảng (2) · Biểu mẫu (2) · Điểm danh (2) · Danh sách (2) · Thao tác (2) · Bộ lọc (1) · Lời mời (1) · Phạm vi (1) · Sau khi lưu (1) · Chi tiết (1) · Dải cảnh báo (1) · Thành phần (1) · Chuẩn bị (1) · Biểu quyết (1) · Biên bản (1) · In (1) · Menu ⋯ (1) · Lịch phòng (1) · Công cụ (1) · Biểu đồ (1) · Việc sau họp (1) · Thêm (1) · Trợ giúp (1)

**`workflow` — Quy trình** (20 mục): Chi tiết (5) · Form – trường (4) · Bảng (3) · Form (2) · Điều hướng (1) · Phạm vi (1) · Chọn quy trình (1) · Xử lý (1) · Màn quy trình (1) · Danh sách quy trình (1)

**`recruit` — Tuyển dụng** (24 mục): Ứng viên (5) · Kế hoạch năm (4) · Hồ sơ ứng viên (3) · Kết quả (3) · Tổng quan (2) · Đợt tuyển dụng (2) · Hội đồng và vòng (2) · Thông tin chung (1) · Báo cáo (1) · Cấu hình (1)

**`training` — Đào tạo** (19 mục): Học bài (4) · Kết quả bài làm (2) · Học viên, tiến độ (2) · Chi tiết kế hoạch (2) · Khóa của tôi (1) · Làm bài (1) · Chấm bài (1) · Chứng nhận (1) · Danh mục khóa học (1) · Chi tiết khóa học (1) · Ngân hàng câu hỏi (1) · Kế hoạch năm (1) · Báo cáo (1)

**`requests` — Đề xuất** (23 mục): Sửa loại (4) · Chi tiết (3) · Công cụ (3) · Bảng (2) · Form (2) · Danh sách loại (2) · Thống kê (2) · Form – trường (1) · Xử lý (1) · Ký điện tử (1) · In (1) · Mẫu in (1)

**`onboarding` — Nhận việc** (17 mục): Bảng danh sách (3) · Khởi tạo quy trình (3) · Đầu mục (3) · Danh sách — tab phạm vi (2) · Chi tiết quy trình (2) · Điều hướng (1) · Trạng thái rỗng (1) · Mẫu quy trình — danh sách (1) · Mẫu — chi tiết (1)

**`delegation` — Ủy quyền** (13 mục): Bảng danh sách (4) · Khối đang hiệu lực (3) · Tạo ủy quyền (2) · Khối đang hiệu lực (đầu trang) (1) · Bộ lọc (1) · Điều hướng (1) · Trạng thái rỗng (1)

**`esign` — Ký số** (8 mục): Chữ ký của tôi (3) · Trình ký (2) · Khung chung (1) · Danh sách (1) · Chi tiết (1)

**`booking` — Đặt chỗ** (6 mục): Chi tiết (2) · Điều hướng (1) · Trạng thái rỗng (1) · Bộ lọc (1) · Bảng (1)

## 5. Một mục chỉ được tính là xong khi

1. **Bấm thử thật** trên bản mẫu tự dựng (`npm run dev` trong `platform-rust/web`), không phải chỉ build qua.
2. **Dùng được bằng bàn phím**: Tab tới được, Enter/Space bấm được, không bẫy tiêu điểm trong hộp thoại, vòng tiêu điểm còn nguyên (không đặt `outline: none` trần).
3. **Chạy đúng ở bề rộng 375px**: không tràn ngang, không chữ nhỏ hơn 12px.
4. `npm run build` sạch, không thêm cảnh báo mới.
5. Sửa đúng dòng trong bảng đối chiếu: `**Thiếu**` hoặc `**Một phần**` → `**Có**`, viết lại ô Ghi chú cho đúng thực tế, rồi cập nhật dòng đếm ở mục 1 của bảng kèm **ngày VÀ giờ** chấm lại.
   Ghi cả giờ là bắt buộc: ngày 25/12 có hai bảng chấm trước lần gộp vài phút rồi báo thiếu 31 mục vốn đã làm xong, mất nửa buổi rà lại.

## 6. Cấm khác

- Không gọi cổng **8080 / 8081** — đó là hệ thống đang chạy thật với cơ sở dữ liệu thật.
- Không thêm thư viện mới, không thêm nguồn CDN (bản phát hành đã bỏ hết `cdn.jsdelivr.net`, CSP chặn sẵn).
- Không chép mã, giao diện, chuỗi chữ, biểu tượng hay tên thương hiệu của Base / Lark.
- Không dựng dữ liệu giả để màn hình trông có số. Trống thì để trạng thái rỗng.
- Kho này **công khai**: không đưa tên thật, tài khoản, số điện thoại, email của cán bộ hay người dân vào mã, tệp mẫu, thông điệp commit hay báo cáo. Ở `recruit` tuyệt đối không lấy hồ sơ ứng viên thật làm ví dụ.
- Không `push --force`, không viết lại lịch sử, không xóa nhánh hay worktree nào.
