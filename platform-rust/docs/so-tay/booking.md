# Đặt phòng & xe

> Dành cho: toàn thể cán bộ, viên chức; lái xe; người phụ trách tài nguyên; bộ phận văn thư / nhân sự quản lý tài nguyên
> Vào ở đâu: thanh bên trái → nhóm **Văn phòng & Điều hành** → **Đặt phòng & xe** (`/booking`)

## Làm được gì

Phân hệ **Đặt phòng & xe** giúp đăng ký sử dụng xe công, thiết bị dùng chung và phòng họp, đồng thời theo dõi trùng lịch tự động trước khi gửi yêu cầu. Cán bộ có thể đặt một hoặc nhiều tài nguyên cùng lúc, đặt lịch lặp lại theo ngày hoặc theo tuần, xem lại lịch tuần và ghi nhận giờ nhận – trả (kèm nhật ký km và nhiên liệu đối với xe công).

Người phụ trách tài nguyên duyệt hoặc từ chối lượt đặt ngay trên danh sách hoặc trong ngăn chi tiết, đặt quy định sử dụng cho từng tài nguyên và đăng ký thay người khác. Người có quyền quản lý tài nguyên có thể thêm/sửa/xóa xe công và thiết bị, cũng như xem và xuất **Báo cáo sử dụng** theo tháng.

## Các việc thường làm

### 1. Xem lịch tuần và đặt nhanh một lượt

- Bước 1: Mở thẻ **Lịch tuần** (mặc định tại `/booking`).
- Bước 2: Chọn loại tài nguyên: **Xe công**, **Thiết bị** hoặc **Phòng họp**.
- Bước 3: Dùng các nút **Tuần trước**, **Tuần này**, **Tuần sau** để chuyển tuần. Chú thích màu ở dưới lưới phân biệt **Chờ duyệt**, **Đã duyệt**, **Đã hoàn thành** (thêm **Cuộc họp** khi xem phòng họp).
- Bước 4: Từ ngày hôm nay trở đi, bấm dấu **+** trong ô ngày muốn đặt để mở hộp thoại **Đặt lịch tài nguyên** đã điền sẵn tài nguyên và ngày đó.

> Lưu ý: Ở loại **Phòng họp**, lưới hiển thị cả các cuộc họp đã đặt phòng ở phân hệ **Cuộc họp**. Cuộc họp kín không có quyền xem sẽ bị ẩn tiêu đề và không bấm mở được.

### 2. Đặt lịch mới (một tài nguyên, nhiều tài nguyên hoặc lặp lại)

- Bước 1: Bấm **Đặt lịch** ở góc trên (hoặc dấu **+** trên **Lịch tuần**).
- Bước 2: Chọn **Tài nguyên \*** (nếu có quy định đặt sẽ hiện ngay bên dưới), nhập **Mục đích sử dụng \***, chọn **Bắt đầu \*** và **Kết thúc \***.
- Bước 3: Theo dõi khung kiểm tra lịch trống tự động ngay bên dưới (**Khung giờ còn trống** hoặc **Trùng lịch:** có tính cả khoảng đệm giữa các lượt).
- Bước 4: Nếu chọn **Xe công**, điền **Điểm đến \*** (bắt buộc), **Điểm đón** (mặc định là trụ sở Ban) và **Số người đi**. Có thể thêm **Người tham gia, đi cùng**, **Khách, người ngoài cơ quan** và **Ghi chú**.
- Bước 5: Người duyệt của tất cả tài nguyên đã chọn có thêm ô **Đăng ký thay cho** (để trống nếu tự đặt).
- Bước 6 (tùy chọn khi tạo mới): Mở mục **Đặt thêm tài nguyên, đặt lặp lại** để chọn **Đặt cùng lúc thêm tài nguyên (tối đa 10)** hoặc bật **Lặp lại** (**Hằng ngày** kèm **Chỉ ngày làm việc**, hoặc **Hằng tuần** kèm **Chu kỳ (tuần)**, **Vào các thứ**, **Bỏ qua ngày nghỉ lễ**) và chọn **Đến ngày \***.
- Bước 7: Xem danh sách xem trước tối đa 40 lượt đầu. Nếu có lượt trùng mà vẫn muốn đặt các lượt còn lại, tích **Bỏ qua các lượt bị trùng hoặc vượt quy định, đặt các lượt còn lại**. Bấm **Đặt lịch**.

> Lưu ý: Đặt lặp lại chỉ áp dụng cho các lượt trong cùng một ngày (không hỗ trợ qua đêm). Nếu không tích ô bỏ qua lượt lỗi, chỉ cần 1 lượt bị trùng hoặc vượt quy định là cả yêu cầu bị từ chối.

### 3. Tìm, lọc và duyệt nhanh ở Danh sách

- Bước 1: Mở thẻ **Danh sách** (`/booking?tab=list`).
- Bước 2: Chọn phạm vi **Của tôi**, **Chờ tôi duyệt** (nếu là người duyệt) hoặc **Tất cả**.
- Bước 3: Lọc theo ô **Tìm mục đích, điểm đến, người đặt...**, **Loại tài nguyên**, **Tài nguyên cụ thể**, **Trạng thái**, **Mọi thời điểm** / **Sắp tới**, **Từ ngày**, **Đến ngày** và số dòng hiển thị (**300 dòng** / **500 dòng** / **1000 dòng**).
- Bước 4: Người duyệt có thể bấm **Duyệt** hoặc **Từ chối** (bắt buộc nhập **Lý do từ chối**) ngay trên dòng, hoặc bấm vào dòng để mở ngăn kéo chi tiết.

> Lưu ý: Lượt xe công hoặc thiết bị đã duyệt nhưng quá giờ kết thúc chưa ghi nhận trả sẽ gắn nhãn đỏ **Chưa trả**.

### 4. Nhận, trả tài nguyên, ghi nhật ký xe và xử lý nhóm lượt đặt

- Mở ngăn kéo **Chi tiết lượt đặt** (bấm dòng trong **Danh sách** hoặc thẻ trên **Lịch tuần**).
- **Nhận tài nguyên** (nút **Nhận xe** / **Nhận phòng** / **Nhận thiết bị**, mở trong vòng 2 giờ trước giờ dùng): với xe công cần nhập **Số km đồng hồ khi nhận \***, có thể bổ sung **Mức nhiên liệu khi nhận (%)**, **Thời gian nhận**, **Ghi chú tình trạng khi nhận** rồi bấm **Xác nhận**.
- **Trả tài nguyên** (nút **Trả xe, ghi nhật ký** / **Xác nhận đã trả**): với xe công nhập **Số km đầu \***, **Số km cuối \*** (lớn hơn hoặc bằng km đầu), **Mức nhiên liệu khi trả (%)**, **Số lít đổ thêm**, **Chi phí nhiên liệu (đồng)**, **Thời gian trả**, **Ghi chú tình trạng khi trả** rồi bấm **Xác nhận**.
- **Đổi tài nguyên** (khi chưa nhận): chọn **Tài nguyên mới \*** (cùng loại) và nhập **Lý do đổi \*** rồi bấm **Xác nhận**. Nếu tài nguyên mới yêu cầu duyệt, lượt đặt sẽ chuyển lại trạng thái chờ duyệt.
- **Sửa**, **Sửa nhật ký** (người quản lý tài nguyên sửa sau khi đã hoàn thành), hoặc **Hủy lượt đặt** (bắt buộc nhập **Lý do hủy**).
- **Với nhóm lượt đặt (đặt nhiều hoặc lặp lại):** trong khối **Nhóm lượt đặt**, bấm chuyển giữa các lượt, bấm **Duyệt các lượt chờ duyệt** hoặc **Hủy các lượt từ lượt này** (bắt buộc nhập **Lý do hủy**).

### 5. Quản lý tài nguyên và quy định đặt

- Mở thẻ **Tài nguyên** (`/booking?tab=resources`), xem 3 nhóm **Xe công**, **Thiết bị**, **Phòng họp**.
- Bấm **Lịch** trên một dòng để mở **Lịch tuần** đã lọc đúng loại tài nguyên đó.
- Bấm **Nhật ký** (xe công và thiết bị) để xem 100 lượt đã hoàn thành gần nhất.
- Người duyệt bấm **Quy định** để cài **Số lượt tối đa mỗi tháng của mỗi người**, **Số giờ tối đa mỗi lượt**, **Khoảng đệm giữa các lượt (phút)** (để trống nghĩa là không giới hạn).
- Người có quyền quản lý tài nguyên có thể bấm **Thêm xe công**, **Thêm thiết bị**, **Sửa**, **Xóa** (giữ lại lịch sử lượt đặt cũ) và bật/tắt ô **Lượt đặt phòng họp tại mục này cần người quản lý tài nguyên duyệt** ở cuối trang. Phòng họp được quản lý trực tiếp bên phân hệ **Cuộc họp** (bấm liên kết **Quản lý phòng họp tại mục Cuộc họp**).

### 6. Xem và xuất Báo cáo sử dụng theo tháng

- Bước 1: Mở thẻ **Báo cáo sử dụng** (`/booking?tab=report`, chỉ hiện với người có quyền quản lý tài nguyên).
- Bước 2: Chọn tháng và **Loại tài nguyên**.
- Bước 3: Theo dõi 4 ô tổng hợp (**Lượt sử dụng đã duyệt**, **Giờ sử dụng**, **Km xe công**, **Cuộc họp đặt phòng**) và bảng chi tiết 12 cột (cột **Chưa trả** tô đỏ khi lớn hơn 0).
- Bước 4: Bấm **Excel tổng hợp** hoặc **Excel nhật ký chi tiết** để tải tệp `.xlsx`.

## Ai thấy được gì

- **Mọi cán bộ**: xem được **Lịch tuần**, **Danh sách** (**Của tôi**, **Tất cả**), danh mục tài nguyên đang hoạt động và tự **Đặt lịch**. Trong ngăn chi tiết, chỉ người liên quan (người đặt, người đi cùng, lái xe, người duyệt/quản lý) mới xem được nhóm lượt đặt, tệp đính kèm, bình luận và lịch sử. Tự **Sửa** khi lượt còn **Chờ duyệt**; **Hủy** hoặc **Đổi tài nguyên** trước khi kết thúc (khi chưa nhận).
- **Người quản lý / duyệt riêng từng tài nguyên**: thấy ô và phạm vi **Chờ tôi duyệt**; duyệt/từ chối, sửa, hủy, nhận, trả, đổi tài nguyên, **Đăng ký thay cho** người khác và cài **Quy định** cho tài nguyên mình phụ trách (tự đặt tài nguyên mình quản lý sẽ được xác nhận ngay, không bị giới hạn lượt/giờ).
- **Người có quyền quản lý tài nguyên (văn thư, nhân sự)**: có toàn quyền duyệt/xử lý trên mọi tài nguyên, thêm/sửa/xóa xe công và thiết bị, xem cả tài nguyên **Tạm ngừng**, bật/tắt yêu cầu duyệt phòng họp, **Sửa nhật ký** sau khi hoàn thành, và mở thẻ **Báo cáo sử dụng**.

## Khi gặp trục trặc

- **“Thời gian kết thúc phải sau thời gian bắt đầu”**: chọn lại giờ kết thúc muộn hơn giờ bắt đầu.
- **“Cần nhập điểm đến khi đặt xe”**: điền ô **Điểm đến \*** trước khi bấm **Đặt lịch**.
- **“Chọn ngày kết thúc lặp lại”**: điền ô **Đến ngày \*** khi đang bật chế độ lặp lại.
- **Báo trùng lịch hoặc vượt quy định khi gửi nhiều lượt**: tích ô **Bỏ qua các lượt bị trùng hoặc vượt quy định, đặt các lượt còn lại**, hoặc chọn giờ/tài nguyên khác.
- **Không duyệt được vì trùng lịch**: đã có lượt đặt hoặc cuộc họp khác chen vào khung giờ đó. Cần **Từ chối**, **Sửa** giờ hoặc **Đổi tài nguyên** trước khi duyệt.
- **“Cần nhập số km đồng hồ” / “Số km cuối phải lớn hơn hoặc bằng số km đầu”**: nhập đúng chỉ số công-tơ-mét xe. Nếu nhập km nhận nhỏ hơn số km trên hệ thống, màn hình sẽ cảnh báo vàng — hãy kiểm tra lại đồng hồ và ghi chú tình trạng.
- **“Chưa có phòng họp nào. Thêm phòng họp tại mục Cuộc họp.”**: phòng họp được khai báo ở phân hệ **Cuộc họp**, không thêm trực tiếp tại đây.
- **Danh sách báo “có thể còn nữa — hãy tăng giới hạn hoặc lọc thêm”**: tăng ô số dòng lên **500 dòng** / **1000 dòng** hoặc thu hẹp **Từ ngày**, **Đến ngày**.
- **Mức độ đáp ứng hiện tại**: các chức năng trong bảng đối chiếu đều đã có trên giao diện. Một số tính năng mở rộng chưa xây dựng gồm: nhóm tài nguyên, trường tùy chỉnh theo mục đích sử dụng, thời hạn SLA duyệt lượt đặt, người theo dõi tài nguyên, xuất Excel ngay từ danh sách đơn đang lọc, tạo công việc trực tiếp từ lượt đặt và lưới lịch ngang theo giờ.
