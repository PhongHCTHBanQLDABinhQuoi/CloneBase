# Cuộc họp & Lịch công tác

> Dành cho: toàn thể cán bộ, viên chức (xem lịch tuần, phản hồi lời mời, bỏ phiếu, chuẩn bị họp); người tổ chức / chủ trì / thư ký; bộ phận quản lý phòng họp và Phòng Hành chính – Tổng hợp
> Vào ở đâu: thanh bên trái → nhóm **Văn phòng & Điều hành** → **Cuộc họp** (`/meetings`)

## Làm được gì

Phân hệ **Cuộc họp & Lịch công tác** quản lý trọn vòng đời cuộc họp: xem và in **LỊCH CÔNG TÁC TUẦN** khổ A4 ngang, theo dõi phòng họp và chuỗi họp lặp lại, phản hồi lời mời ngay trên danh sách, xây dựng chương trình – giao việc chuẩn bị – điểm danh (liên thông trừ điểm theo QĐ 09), mở biểu quyết, ghi biên bản, soạn/trình/duyệt **Thông báo kết luận**, giao việc trực tiếp từ kết luận, tạo dự thảo văn bản đi và in **Giấy mời**, **Biên bản**, **Thông báo kết luận** theo thể thức Nghị định 30/2020/NĐ-CP.

## Các việc thường làm

### 1. Xem, in Lịch công tác tuần và phản hồi lời mời nhanh

- **Lịch tuần** (`/meetings`): chọn phạm vi (**Lịch cơ quan**, **Lịch của tôi**, **Lịch phòng**, **Tất cả tôi được xem**), chuyển tuần bằng **Tuần trước**, **Tuần này**, **Tuần sau**. Viền màu phân biệt loại cuộc họp (xem hàng chú giải bên dưới); dấu `↻` báo cuộc họp thuộc chuỗi lặp lại.
  - Bấm dấu **`+`** ở đầu ô ngày để tạo nhanh lịch vào ngày đó.
  - Bấm **In lịch tuần** để mở bản in A4 ngang 7 cột, hoặc **Xuất CSV**.
- **Cuộc họp** (`/meetings?tab=list`): gồm các mục con **Của tôi**, **Lời mời chờ phản hồi**, **Tôi tổ chức**, **Lịch cơ quan**, **Tất cả**. Ngay trên dòng lời mời có nút **Tham dự** và **Không dự** (bắt buộc nhập **Lý do không tham dự**).

### 2. Tạo, sửa, nhân bản, hủy hoặc xóa cuộc họp

- Bước 1: Bấm **Tạo cuộc họp** ở đầu trang (hoặc nút **`+`** trên **Lịch tuần** / **Phòng họp**).
- Bước 2: Điền **Tiêu đề \***, **Loại cuộc họp \*** (chọn **Chào cờ** tự bật toàn cơ quan và lịch tuần; chọn **Giao ban tuần** tự bật lịch tuần; chọn **Công tác** tự bỏ phòng họp), **Ngày bắt đầu \***, **Giờ bắt đầu \***, **Kết thúc \*** (có thêm **Ngày kết thúc (nếu nhiều ngày)**).
- Bước 3: Chọn **Phòng họp** (hoặc nhập **Địa điểm khác** — ô này bị khóa nếu đã chọn phòng), **Chủ trì**, **Thư ký**, **Thành phần tham dự**, **Thêm cả phòng**, tùy chọn **Toàn cơ quan** và **Đưa vào lịch công tác tuần (mọi người xem được)**.
- Bước 4: Xem cảnh báo trùng phòng, vượt sức chứa hoặc trùng lịch thành viên hiển thị trực tiếp, đính kèm **Tài liệu đính kèm** (nếu cần), rồi bấm **Tạo**.
- Trong trang chi tiết (`/meetings/<số>`): có các nút **Sửa** (chỉ lần này), **Sửa lần này và sau** (với chuỗi lặp), **Tạo lịch tương tự** (chép sang đúng 7 ngày sau), **Sao chép liên kết**, **Hủy họp** (bắt buộc lý do) và **Xóa** (chỉ hiện khi chưa ai được điểm danh).

### 3. Tạo và quản lý cuộc họp lặp lại, phòng họp

- **Lặp lại** (`/meetings?tab=series`): bấm **Tạo cuộc họp lặp lại** (hoặc tích **Lặp lại** trong form tạo họp), chọn kiểu lặp (**Hằng ngày** / **Hằng tuần** / **Hằng tháng**), chu kỳ, điều kiện kết thúc và **Bỏ qua ngày lễ** → bấm **Tạo**. Nếu có lần họp bị trùng phòng, các lần đó **vẫn được tạo nhưng chưa có phòng** — mở lần họp đó và bấm **Sửa** (chỉ lần này) để chọn lại phòng hoặc giờ. Quản lý chuỗi hỗ trợ **Sửa quy tắc / mẫu**, **Tạm dừng**, **Tiếp tục**, **Kết thúc chuỗi** (bắt buộc lý do).
- **Phòng họp** (`/meetings?tab=rooms`): xem lịch 7 ngày theo phòng, bấm **`+`** để đặt nhanh. Người quản lý phòng có thêm **Thêm phòng**, **Sửa**, **Xóa**.

### 4. Điểm danh, chương trình, chuẩn bị và biểu quyết (trong `/meetings/<số>`)

- **Thành phần (Điểm danh):** bấm **Điểm danh**, chọn trạng thái từng người (**Chưa điểm danh**, **Có mặt**, **Đến muộn**, **Vắng có lý do**, **Vắng không lý do**) hoặc bấm **Đánh dấu còn lại có mặt** → bấm **Lưu điểm danh**. Người đã báo vắng hoặc có huy hiệu **Có đơn nghỉ/công tác** được gợi ý sẵn **Vắng có lý do**.
- **Chương trình & Chuẩn bị:** bấm **Thêm mục** (cảnh báo **Vượt thời lượng cuộc họp** nếu tổng phút lớn hơn thời gian họp) và **Giao chuẩn bị**. Người được giao bấm **Đã chuẩn bị** và đính kèm tài liệu (tự đưa vào **Tài liệu họp**).
- **Biểu quyết:** người tổ chức bấm **Tổ chức biểu quyết** (mặc định điền sẵn 3 phương án **Đồng ý**, **Không đồng ý**, **Ý kiến khác**; có tùy chọn chọn nhiều và biểu quyết kín). Thành viên chọn rồi bấm **Bỏ phiếu**.

> Lưu ý: Khi chọn **Đến muộn** lúc điểm danh, **bắt buộc nhập số phút (`Phút *`)**. Nếu muộn từ ngưỡng quy định trở lên và không tích **Muộn được chấp thuận**, hệ thống ghi nhận phục vụ đánh giá theo QĐ 09.

### 5. Biên bản, Thông báo kết luận, giao việc và in ấn

- **Biên bản & kết luận:** bấm **Ghi biên bản / thông báo** (có nút **Chèn mẫu biên bản** và **Soạn theo mẫu TBKL**), có thể bấm **Tạo dự thảo văn bản đi** để mở sẵn dự thảo loại `TBKL` bên phân hệ **Văn bản – Văn thư**.
- **Kết luận & giao việc:** bấm **Thêm kết luận** (có thể tích **Giao thành công việc ngay**) hoặc bấm **Giao việc** trên kết luận đã tạo (bắt buộc chọn **Người chủ trì thực hiện**). Kết luận đã giao việc sẽ không xóa được.
- **Trình và duyệt kết luận:** bấm **Thiết lập** (chọn người tổng hợp, ai được xem, số thông báo/giấy mời/biên bản, người ký) → **Trình chủ trì** → Chủ trì bấm **Phê duyệt** hoặc **Trả lại** (bắt buộc ý kiến chỉnh sửa) → **Gửi thông báo kết luận**.
- **Khách mời, Ghi chú & Văn bản:** thẻ **Khách mời** (chỉ người tổ chức thấy) quản lý danh sách và nút **Gửi giấy mời qua thư**; thẻ **Ghi chú & trao đổi** tách riêng **Ghi chú riêng (chỉ mình tôi xem)** và **Ghi chú chung**; thẻ **Văn bản** hoặc `/meetings/<số>/print` xem và in **Giấy mời**, **Biên bản cuộc họp**, **Thông báo kết luận** (hoặc **Xuất Word**).

### 6. Thống kê và Mẫu văn bản

- **Thống kê** (`/meetings?tab=stats`): lọc khoảng ngày, phòng ban, loại họp → bấm **Xem** hoặc **Xuất Excel**.
- **Mẫu văn bản** (`/meetings?tab=templates`): tra **Bảng tra biến dùng trong mẫu Word** và tải lên mẫu `.docx` riêng cho từng loại văn bản/loại cuộc họp.

## Ai thấy được gì

- **Cuộc họp đưa vào lịch công tác tuần:** toàn cơ quan xem được. Cuộc họp không đưa vào lịch tuần chỉ thành phần tham dự, người tạo, chủ trì, thư ký và người có quyền xem tất cả cuộc họp xem được (trên lưới phòng họp hiện ô mờ **Đã có lịch** với người không có quyền).
- **Thành viên cuộc họp:** xác nhận tham dự/vắng, hoàn thành mục chuẩn bị được giao, bỏ phiếu (nếu không báo vắng/vắng mặt), tải tài liệu và viết ghi chú chung của riêng mình. **Ghi chú riêng** chỉ cá nhân tự xem.
- **Người tổ chức / chủ trì / thư ký:** quản lý thành phần, điểm danh, chương trình, biểu quyết, biên bản, kết luận, giao việc và thấy thẻ **Khách mời**. Riêng **Chủ trì** có quyền **Phê duyệt** / **Trả lại** kết luận.
- **Người quản lý phòng / thống kê / mẫu văn bản / lịch cố định:** thấy các nút và thẻ quản trị tương ứng với quyền được giao.

## Khi gặp trục trặc

- **Cảnh báo “Trùng phòng họp — n lần” khi tạo lịch lặp lại**: các lần họp đó vẫn được tạo nhưng chưa gán phòng. Mở từng lần và bấm **Sửa** (chỉ lần này) để chọn phòng hoặc giờ khác.
- **“Vui lòng nhập số phút muộn cho: …”**: nhập số phút lớn hơn 0 cho mọi người đang đánh dấu **Đến muộn**.
- **“Bạn không được xem kết luận của cuộc họp này.”**: người tổ chức/chủ trì đang giới hạn phạm vi xem kết luận.
- **“Kết luận chưa được chủ trì phê duyệt — đây là bản dự thảo.”**: hoàn tất bước **Trình chủ trì** và chờ chủ trì bấm **Phê duyệt**.
- **“Máy chủ chưa bật gửi thư, nên chưa gửi được giấy mời qua thư.”**: liên hệ quản trị cấu hình email; tạm thời mở thẻ **Văn bản** để in hoặc tải **Giấy mời**.
- **Một số tính năng nâng cao chưa có**: lưới tìm giờ trống (rảnh/bận), nút xác nhận tham dự ngay trong thẻ thông báo, xuất tệp `.ics` riêng từ cuộc họp (có thể dùng lịch `.ics` trong **Cổng thông tin**), chế độ điều hành họp trực tiếp và lịch hợp nhất ngày/tuần/tháng.
