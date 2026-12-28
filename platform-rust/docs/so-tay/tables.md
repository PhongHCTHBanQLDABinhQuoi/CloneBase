# Bảng dữ liệu

> Dành cho: cán bộ nội bộ được cấp quyền vào từng bảng (theo 3 vai trò **Quản lý**, **Biên tập**, **Xem**); người có quyền tạo bảng hoặc biểu mẫu công khai; quản trị viên cấu hình toàn hệ thống
> Vào ở đâu: thanh bên trái → nhóm **Văn phòng & Điều hành** → **Bảng dữ liệu** (`/tables`)

## Làm được gì

Phân hệ **Bảng dữ liệu** cho phép tạo các sổ theo dõi tùy chỉnh với 12 kiểu cột (văn bản, số, tiền, ngày, chọn một/nhiều, ô đánh dấu, người dùng, tệp, công thức tự tính và liên kết sang bảng khác). Dữ liệu của mỗi bảng xem được dưới 4 kiểu: **Lưới** (sửa nhanh trực tiếp trên ô), **Kanban** (kéo thả thẻ), **Lịch** và **Thư viện**.

Bạn có thể lọc nhiều điều kiện, sắp xếp nhiều cột, lưu các chế độ xem riêng hoặc dùng chung, xuất/nhập tệp Excel và CSV, khôi phục dữ liệu từ **Thùng rác** (tự xóa sau 90 ngày), phân quyền chi tiết theo người hoặc phòng, và mở **Biểu mẫu công khai** (`/form.html?f=...`) để thu thập phản hồi từ bên ngoài.

## Các việc thường làm

### 1. Tạo, sửa hoặc xóa một bảng dữ liệu

- Bước 1: Tại `/tables`, bấm **Tạo bảng mới**.
- Bước 2: Nhập **Tên bảng \***, **Mô tả**, **Người quản lý (để trống = bạn)** → bấm **Tạo bảng**.
- Bước 3: Trong bảng (`/tables?table=<số>`), người quản lý có thể bấm **Sửa thông tin** hoặc **Xóa bảng** (nếu bảng đang được bảng khác liên kết tới, hộp xác nhận sẽ báo rõ ràng buộc và hiện nút **Xóa bắt buộc**).

### 2. Thiết kế và quản lý cột

- Bước 1: Mở thẻ **Cột** (tối đa **100 cột/bảng**) → bấm **Thêm cột** (hoặc **Sửa** trên dòng).
- Bước 2: Nhập **Tên cột \*** và chọn 1 trong 12 kiểu cột.
  - **Chọn một / Chọn nhiều:** thêm tối đa 100 lựa chọn và chọn màu.
  - **Công thức:** tham chiếu `{Tên cột}` (chỉ tham chiếu được cột Số, Tiền, Công thức, Ô đánh dấu, Ngày), dùng các hàm như `SUM`, `AVG`, `MIN`, `MAX`, `ROUND`, `IF`, `AND`, `OR`, `NOT` và bấm **Kiểm tra công thức** trước khi lưu.
  - **Liên kết bảng khác:** chọn **Bảng liên kết \*** và **Cột tra cứu kèm theo (tối đa 5)**.
- Bước 3: Điền **Mô tả**, độ rộng cột, chọn **Bắt buộc nhập** / **Ẩn mặc định** → bấm **Lưu**. Dùng mũi tên lên/xuống để sắp thứ tự.

> Lưu ý: **Cột chính** (cột đầu tiên) luôn là kiểu **Văn bản**, không đổi kiểu, không bỏ bắt buộc và không xóa được. Không thể đổi cột sang/từ **Công thức**, **Liên kết**, **Tệp** sau khi tạo. Khi xóa cột hoặc xóa lựa chọn, dữ liệu cũ sẽ bị ảnh hưởng trực tiếp và trường tương ứng bị gỡ khỏi biểu mẫu công khai.

### 3. Thêm, sửa, xóa bản ghi và chuyển 4 kiểu xem

- Mở thẻ **Dữ liệu** và chuyển qua lại giữa 4 kiểu:
  - **Lưới:** bấm trực tiếp vào ô để sửa nhanh (`Enter` để lưu, `Esc` để hủy), hoặc bấm vào ô cột chính để mở ngăn chi tiết. Tích chọn nhiều dòng để bấm **Xóa `<n>` dòng** (tối đa 5.000 dòng/lần).
  - **Kanban:** chọn **Nhóm theo cột** (cột **Chọn một**), kéo thả thẻ giữa các cột hoặc bấm **`+ Thêm`** ở cuối cột.
  - **Lịch:** chọn **Cột ngày** và dùng mũi tên chuyển tháng.
  - **Thư viện:** chọn **Cột ảnh bìa** (cột **Tệp**).
- Bấm **Thêm bản ghi** (giới hạn 40.000 bản ghi/bảng) → điền các trường bắt buộc (cột **Công thức** tự tính sau khi lưu) → bấm **Thêm bản ghi**.

> Lưu ý: **Kanban** và **Lịch** nạp tối đa 1.000 bản ghi mỗi lần hiển thị. Khi bấm nút **Cột** để ẩn/hiện cột trên Lưới, không nên ẩn cột chính để khỏi mất nhãn dòng.

### 4. Tìm kiếm, lọc, sắp xếp và lưu chế độ xem

- Gõ từ khóa vào ô **Tìm trong bảng...**.
- Bấm **Lọc / Sắp xếp**, chọn **Thỏa tất cả** hoặc **Thỏa một trong**, bấm **Thêm điều kiện** (tối đa 30 điều kiện), thêm tối đa 3 tiêu chí **Sắp xếp**, rồi bấm **Áp dụng**. Trên Lưới cũng có thể bấm thẳng tiêu đề cột để xoay chiều sắp xếp (`↑` / `↓` / `↕`).
- Bấm **Lưu chế độ xem** → đặt **Tên chế độ xem \***. Người quản lý có thể tích **Dùng chung cho người có quyền xem bảng** và giới hạn **Chỉ hiện với người** / **Chỉ hiện với phòng**.

> Lưu ý: Tùy chọn **Chỉ hiện với người / phòng** chỉ ẩn tên chế độ xem khỏi danh sách, **không** thu hẹp quyền xem dữ liệu của bảng.

### 5. Xuất, Nhập dữ liệu và Thùng rác

- **Xuất:** bấm **Xuất** → chọn **Excel (.xlsx)** hoặc **CSV** (theo đúng bộ lọc, sắp xếp và cột đang hiện).
- **Nhập (2 bước):** bấm **Nhập**, chọn tệp `.xlsx` (**≤ 3,5 MB**), `.csv`, `.tsv`, `.txt` hoặc dán dữ liệu → bấm **Đọc dữ liệu dán** → ghép từng cột (bắt buộc ghép cột chính; không nhập vào cột **Công thức** và **Tệp**) → bấm **Kiểm tra** → xem dòng lỗi (có tùy chọn **Bỏ qua dòng lỗi** và **Tự thêm lựa chọn mới** cho Quản lý) → bấm **Nhập `<n>` dòng**.
- **Thùng rác:** mở thẻ **Thùng rác** (tự xóa vĩnh viễn sau **90 ngày**) để **Khôi phục** bản ghi; Quản lý có thêm **Xóa vĩnh viễn** và **Dọn thùng rác**.

### 6. Phân quyền bảng và Biểu mẫu công khai

- **Phân quyền** (thẻ **Phân quyền**): chọn **Người** hoặc **Phòng** (áp dụng cả phòng con; trùng thì lấy vai trò cao nhất), chọn **Quản lý** / **Biên tập** / **Xem** → bấm **Thêm**, đổi **Người quản lý chính** nếu cần, rồi bấm **Lưu phân quyền**.
- **Biểu mẫu công khai** (thẻ **Biểu mẫu công khai**, tối đa 20 biểu mẫu/bảng): bấm **Tạo biểu mẫu**, điền tên, lời giới thiệu, lời cảm ơn, chọn các trường (không dùng được cột **Người dùng**, **Liên kết**, **Công thức**; cột bắt buộc của bảng luôn phải có) → bấm **Lưu**. Dùng **Chép đường dẫn**, **Đóng** / **Mở lại**, **Sửa**, **Đổi đường dẫn** (đường dẫn cũ mất hiệu lực ngay) hoặc **Xóa biểu mẫu**.
- **Cấu hình toàn hệ thống** (nút **Cấu hình** tại `/tables`, dành cho quản trị): bật/tắt **Cho phép biểu mẫu công khai (không cần đăng nhập)**, giới hạn số lần gửi mỗi IP trong 10 phút và mỗi biểu mẫu mỗi ngày.

## Ai thấy được gì

- **Vai trò Xem:** xem dữ liệu ở cả 4 kiểu, tìm/lọc/sắp xếp, xuất tệp, xem chi tiết bản ghi (chỉ đọc), xem thẻ **Cột** và **Phân quyền**, tự lưu chế độ xem cá nhân. **Không** thấy **Thùng rác** và **Biểu mẫu công khai**.
- **Vai trò Biên tập:** thêm/sửa trực tiếp trên lưới, kéo thả Kanban, thêm/sửa/xóa bản ghi, nhập dữ liệu, xem **Thùng rác** và **Khôi phục** bản ghi. Không sửa cột, phân quyền hay xóa vĩnh viễn.
- **Vai trò Quản lý:** toàn quyền trên bảng (sửa/xóa bảng, cột, phân quyền, chế độ xem dùng chung, xóa vĩnh viễn/dọn thùng rác, và xem thẻ **Biểu mẫu công khai**). Cần thêm quyền biểu mẫu công khai mới tạo/sửa/đóng/mở biểu mẫu được.
- **Cột Liên kết:** nếu bản ghi liên kết trỏ sang bảng mà người xem không có quyền truy cập, ô đó hiện **`(không có quyền xem)`** và bị khóa sửa.

## Khi gặp trục trặc

- **“Kanban cần một cột kiểu ‘Chọn một’.” / “Lịch cần một cột kiểu ‘Ngày’.”**: vào thẻ **Cột** tạo cột đúng kiểu tương ứng trước khi chuyển chế độ xem.
- **“Đang hiện `<x>` trên `<tổng>` bản ghi; hãy lọc bớt để thấy đủ.”**: **Kanban** / **Lịch** chỉ nạp 1.000 dòng — dùng ô tìm hoặc bộ lọc để thu hẹp.
- **“Quản trị hệ thống đang tắt biểu mẫu công khai: đường dẫn chưa nhận phản hồi.”**: liên hệ quản trị bật lại ở nút **Cấu hình** tại `/tables`.
- **Cảnh báo máy chủ chưa chạy HTTPS ở Biểu mẫu công khai**: không nên thu thập dữ liệu nhạy cảm của người dân qua kết nối chưa có HTTPS.
- **“Không lưu được ô dữ liệu.”**: kiểm tra lại đúng kiểu số/ngày và các cột bắt buộc nhập.
- **“Tệp không có dữ liệu” / báo dòng lỗi khi Nhập dữ liệu**: kiểm tra đúng sheet Excel, kiểm tra ô **Dòng đầu tiên là tiêu đề cột**, sửa các dòng báo lỗi hoặc tích **Bỏ qua dòng lỗi**.
- **Một số tính năng nâng cao chưa có**: cột tra cứu (Lookup) và tổng hợp (Rollup) tách thành cột riêng, dòng tổng cuối bảng (Đếm/Tổng/Trung bình), cố định cột trái và kéo giãn độ rộng cột trực tiếp, nhóm dòng trong Lưới, phân quyền cấp từng cột, trường có điều kiện trên biểu mẫu công khai và kéo thả đổi ngày trên Lịch.
