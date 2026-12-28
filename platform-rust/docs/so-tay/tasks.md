# Công việc – Dự án

> Dành cho: toàn thể cán bộ, viên chức (nhận, thực hiện và báo cáo công việc); trưởng phòng / quản lý trực tiếp (theo dõi cấp dưới và phòng mình); người quản lý dự án; quản trị phân hệ
> Vào ở đâu: thanh bên trái → nhóm **Cốt lõi** → **Công việc** (`/tasks`)

## Làm được gì

Phân hệ **Công việc – Dự án** giúp giao việc, theo dõi tiến độ theo 4 góc nhìn (**Danh sách**, **Kanban**, **Gantt**, **Lịch**), quản lý **Dự án** kèm nhóm việc, mốc tiến độ, tài liệu và chỉ số SPI, tự sinh **Việc lặp lại** định kỳ, nhập hàng loạt từ tệp Excel, theo dõi khối lượng của cấp dưới ở mục **Nhân viên của tôi** và xem báo cáo **Thống kê công việc** (kết quả thực hiện, thời lượng & mức tải, ma trận ưu tiên).

## Các việc thường làm

### 1. Giao công việc mới (hoặc thêm việc con, sửa việc)

- Bước 1: Tại `/tasks`, bấm **Giao việc** (hoặc **Thêm việc** trong trang dự án, **`+ Việc con`** trong chi tiết việc).
- Bước 2: Điền **Tên công việc \***, **Người chủ trì \*** (1 người), **Mức ưu tiên**, **Ngày bắt đầu**, **Hạn hoàn thành** (nếu để trống giờ mặc định là `17:00`), **Dự án**, **Thời lượng định mức (giờ)**, **Người phối hợp**, **Người theo dõi**, **Nhãn**, **Sản phẩm đầu ra dự kiến**, **Nội dung / mô tả**, **Các bước thực hiện (mỗi dòng một bước)** và **Tệp đính kèm**.
- Bước 3: Tích **Khẩn cấp**, **Quan trọng**, hoặc **Người giao duyệt kết quả trước khi hoàn thành** (mặc định đang bật). Nếu dự án có trường tùy chỉnh, điền thêm các ô có dấu `*` trong khối **Thông tin bổ sung của dự án**.
- Bước 4: Bấm **Giao việc** (hoặc **Lưu thay đổi** khi sửa).

> Lưu ý: Khi thêm việc con, việc con tự động theo dự án của việc cha. Một số dự án hoặc phân hệ bật cấu hình bắt buộc nhập hạn hoàn thành hoặc mô tả.

### 2. Theo dõi, lọc, thao tác hàng loạt và lưu chế độ xem

- Chuyển giữa 7 thẻ phạm vi: **Tôi chủ trì**, **Tôi giao**, **Tôi phối hợp**, **Tôi theo dõi**, **Nhân viên của tôi**, **Phòng tôi**, **Tất cả** (tùy quyền).
- Chuyển giữa 4 chế độ xem:
  - **Danh sách**: lọc, chọn **Nhóm theo**, bật/tắt cột qua **Cột hiển thị**, xuất **Excel**. Tích chọn nhiều dòng để dùng thanh thao tác hàng loạt (**Đổi trạng thái**, **Đổi hạn**, **Người chủ trì**, **Theo dõi**, **Chuyển dự án**, **Nhãn**, **Cờ**, **Xóa**).
  - **Kanban**: tại `/tasks` chia 4 cột trạng thái; trong trang dự án chia theo nhóm việc để kéo thả chuyển nhóm.
  - **Gantt**: phóng theo **Tuần** / **Tháng** / **Quý**, nhóm theo dự án/chủ trì, xem mốc hình thoi, mũi tên phụ thuộc `FS/SS/FF/SF` (màu đỏ khi **Vi phạm phụ thuộc**) và bấm **Xuất Gantt Excel**.
  - **Lịch**: xem theo **Hạn hoàn thành** từng ngày (việc không có hạn sẽ không hiện trên Lịch).
- Bấm **Chế độ xem** để lưu bộ lọc/cột đang dùng thành chế độ xem riêng (**Đổi tên**, **Nhân bản**, **Xóa**).
- Menu **`…`** góc trên phải gồm: **Nhập từ Excel**, **Quản lý nhãn**, **Xuất Gantt Excel**, **Xuất CSV**, **Cấu hình phân hệ**.

> Lưu ý: Trên bảng **Kanban** của `/tasks`, không kéo thẻ thẳng sang cột **Chờ duyệt kết quả** hoặc **Hoàn thành** được — hãy mở chi tiết công việc để bấm **Báo cáo kết quả** hoặc **Duyệt hoàn thành**.

### 3. Thực hiện, đề nghị gia hạn, báo cáo kết quả và duyệt công việc

- Mở chi tiết công việc (`/tasks/<số>`):
  - **Bắt đầu** và tích các mục ở **Các bước thực hiện**, hoặc bấm **Cập nhật %** (0–100%). Có thể đổi **Nhóm việc** ngay tại cột **Thông tin** và cập nhật **Thông tin bổ sung**.
  - **Đề nghị gia hạn** (trong menu **`…`**): người chủ trì nhập **Hạn mới đề xuất \*** và **Lý do \*** → **Gửi đề nghị**. Người quản lý bấm **Đồng ý** hoặc **Từ chối** (bắt buộc nhập **Ý kiến**) ngay trên băng vàng đầu trang.
  - **Báo cáo kết quả**: nhập **Kết quả thực hiện \*** và đính kèm tệp sản phẩm → bấm **Nộp kết quả**. Nếu còn việc con chưa xong, hộp thoại sẽ hỏi xác nhận trước khi bấm **Vẫn nộp kết quả**.
  - **Duyệt hoàn thành** / **Trả lại**: người duyệt chọn **Đánh giá chất lượng** (**Đạt** / **Không đạt**) và nhận xét → **Xác nhận duyệt**; hoặc bấm **Trả lại** / **Trả lại làm lại** (bắt buộc nhập **Lý do trả lại**).
  - Menu **`…`** còn có: **Sửa công việc**, **Nhãn & cờ**, **Mở lại việc**, **Nhân bản việc**, **Sao chép liên kết**, **Hủy công việc** (bắt buộc lý do), **Xóa công việc** (xóa kèm việc con). Ở dòng **Xong thực tế** có nút **Điều chỉnh** / **Đặt ngày hoàn thành** (bắt buộc nhập lý do).

### 4. Quản lý Dự án và Mẫu dự án

- Mở `/tasks/projects` (3 thẻ: **Đang thực hiện**, **Đã đóng**, **Mẫu dự án**). Bấm **Tạo dự án** (hoặc ở thẻ **Mẫu dự án** bấm **Tạo từ mẫu** và nhập **Tên dự án mới \***, **Ngày bắt đầu \***).
- Trong chi tiết dự án (`/tasks/projects/<số>`), làm việc qua 7 thẻ: **Công việc** (thêm **`+ Nhóm việc`**, **`+ Mốc dự án`**), **Tổng quan**, **Thảo luận**, **Tài liệu** (cây thư mục và tệp đính kèm), **Hoạt động**, **Báo cáo tiến độ** (tính % thực tế, % kế hoạch, **Chỉ số SPI**, độ lệch ngày, **Xuất Excel**, **In**), và **Cấu hình** (dành cho người quản lý dự án: kiểm soát phụ thuộc/bắt buộc hạn/bắt buộc mô tả/tự dời ngày, **Nhân bản dự án**, **Đóng dự án**, **Lưu thành mẫu**, **Xóa dự án**, và **Trường tùy chỉnh của dự án** với 13 kiểu dữ liệu).

### 5. Việc lặp lại, Nhập từ Excel, Nhân viên của tôi và Thống kê

- **Việc lặp lại** (`/tasks/recurring`): bấm **Tạo lịch lặp**, chọn chu kỳ (**Hằng tuần**, **Hằng tháng**, **Hằng quý**, **Hằng năm**), số ngày tạo trước, quy tắc hạn. Chọn nhiều người chủ trì sẽ tạo mỗi người một lịch riêng. Hỗ trợ **Tạo ngay**, **Dừng** / **Chạy**, **Sửa**, **Xóa**.
- **Nhập từ Excel** (`/tasks/import`): chọn dự án đích (nếu có) → bấm **Tải mẫu Excel** → chọn tệp `.xlsx` (**≤ 3 MB**) hoặc dán trực tiếp bảng từ Excel → bấm **Kiểm tra dữ liệu** → xem dòng lỗi rồi bấm **Nhập `<n>` dòng hợp lệ**.
- **Nhân viên của tôi** (`/tasks/team`): xem khối lượng công việc của từng cấp dưới trực tiếp; bấm vào dòng một nhân viên để lọc việc ở phần **Danh sách** / **Gantt** bên dưới.
- **Thống kê** (`/tasks/report`): gồm 3 thẻ **Kết quả thực hiện** (bấm vào dòng nhân sự để mở danh sách việc tương ứng, hỗ trợ **Xuất Excel**, **Xuất CSV**, **In**), **Thời lượng & mức tải** và **Ma trận ưu tiên**.

## Ai thấy được gì

- **Cán bộ, viên chức:** thấy 4 thẻ phạm vi cá nhân (**Tôi chủ trì**, **Tôi giao**, **Tôi phối hợp**, **Tôi theo dõi**), dự án thuộc phạm vi được xem và thống kê cá nhân.
- **Trưởng bộ phận / quản lý trực tiếp:** thấy thêm **Nhân viên của tôi**, nút **Nhân viên**, và **Phòng tôi** (khi quản lý phòng).
- **Người có quyền giao việc:** thấy nút **Giao việc**, **Nhập từ Excel**, **Tạo lịch lặp**, thêm nhãn và nhân bản việc.
- **Người có quyền xem toàn cơ quan:** thấy thẻ **Tất cả** và phạm vi **Toàn cơ quan** trong **Ma trận ưu tiên**.
- **Người quản lý dự án / đồng quản lý:** thấy thẻ **Cấu hình** của dự án và được sửa dự án, nhóm việc, mốc, trường tùy chỉnh, đóng/mở/xóa dự án.
- **Quản trị phân hệ:** thấy mục **Cấu hình phân hệ** trong menu **`…`**.

## Khi gặp trục trặc

- **“Vui lòng mở chi tiết và dùng nút ‘Báo cáo kết quả’ hoặc ‘Duyệt hoàn thành’.”**: bạn đang kéo thả thẻ **Kanban** thẳng vào hai cột kết quả — mở chi tiết công việc để bấm đúng nút.
- **Hộp thoại “Vẫn còn việc con chưa hoàn thành”**: đóng để hoàn tất việc con trước, hoặc bấm **Vẫn nộp kết quả** nếu muốn báo cáo việc cha ngay.
- **Không thấy một việc mình biết có tồn tại**: kiểm tra lại bộ lọc **Trạng thái** (mặc định đang lọc **Đang mở**), thẻ phạm vi đang đứng hoặc băng **Đang lọc: …** (bấm **Bỏ lọc này**).
- **“Tệp vượt quá 3 MB.”** khi nhập Excel: chia nhỏ tệp `.xlsx` xuống dưới 3 MB hoặc dán từng phần bảng trực tiếp.
- **Báo lỗi trong hộp thoại “Kết quả thao tác hàng loạt”**: đọc cột **Lý do** cho từng việc bị bỏ qua (thường do không đủ quyền thao tác hoặc không đúng trạng thái).
- **Cảnh báo vàng ngày phụ thuộc / tự dời ngày**: kiểm tra lại ngày bắt đầu và hạn của các công việc có ràng buộc trên biểu đồ **Gantt**.
- **Một số tính năng nâng cao chưa có**: chấm điểm tách riêng từng công việc (hiện dùng **Đạt / Không đạt** kèm nhận xét), đồng bộ lịch Google, đổi nhanh trạng thái bằng cách bấm huy hiệu ngay trên dòng, ngăn kéo chi tiết trượt cạnh danh sách (hiện mở trang riêng), và nhập nhanh một dòng gõ tên việc + `Enter`.
