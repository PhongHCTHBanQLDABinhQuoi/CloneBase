# Tự động hóa

> Dành cho: quản trị viên hoặc cán bộ được cấp quyền quản lý tự động hóa
> Vào ở đâu: thanh bên trái → nhóm **Nghiệp vụ & Tự động** → **Tự động hóa** (`/automation`)

## Làm được gì

Phân hệ **Tự động hóa** giúp thiết lập các quy tắc “khi có việc X xảy ra và đúng điều kiện thì hệ thống tự làm việc Y”. Ví dụ: khi một đề xuất được duyệt thì tự tạo công việc, khi công việc sắp đến hạn thì gửi thông báo nhắc, hoặc khi có sự kiện cần thiết thì gửi tin vào kênh trao đổi nội bộ, tạo dòng mới trong bảng dữ liệu hay gọi hệ thống ngoài.

Mọi luật luôn chạy dưới danh nghĩa và quyền hạn của người lưu luật gần nhất, không vượt quá quyền của người đó. Ngay ở đầu màn hình có 4 ô tổng hợp: **Tổng số luật**, **Đang bật**, **Lần chạy được lưu**, **Lần chạy có lỗi**, kèm hai nút **Tải lại** và **Tạo luật**.

## Các việc thường làm

### 1. Xem, tìm và bật/tắt nhanh một luật

- Bước 1: Mở thẻ **Luật**.
- Bước 2: Dùng ô **Tìm theo tên, mô tả, sự kiện...**, bộ lọc **Mọi sự kiện** hoặc **Mọi trạng thái** (**Đang bật** / **Đang tắt**) để thu hẹp danh sách.
- Bước 3: Theo dõi các cột **Luật**, **Khi**, **Thì**, **Trạng thái**, **Số lần chạy**, **Lần gần nhất**, **Chạy dưới danh nghĩa**.
- Bước 4: Bấm nút **Bật** hoặc **Tắt** ở cuối dòng để bật/tắt nhanh. Bấm trực tiếp vào dòng luật để mở ngăn kéo **Chi tiết luật**.

> Lưu ý: Để mở nhanh một luật hay lần chạy từ liên kết được gửi, đường dẫn `/automation/rules/<số>` và `/automation/runs/<số>` tự mở đúng ngăn chi tiết tương ứng.

### 2. Tạo mới hoặc sửa một luật tự động

- Bước 1: Bấm **Tạo luật** ở góc trên (hoặc mở chi tiết một luật rồi bấm **Sửa luật**).
- Bước 2: Điền **Tên luật \***, **Mô tả** (nếu cần), chọn **Bật luật sau khi lưu** nếu muốn luật hoạt động ngay.
- Bước 3: Ở khối **Khi**, chọn **Sự kiện**.
  - Nếu chọn sự kiện theo lịch hoặc hẹn giờ, điền thêm các ô tương ứng như **Giờ chạy \***, **Thứ \*** (hằng tuần), **Ngày trong tháng \*** (hằng tháng), **Chờ duyệt quá (số ngày) \*** (quá hạn duyệt), hoặc **Nhắc trước (số ngày) \*** và **Theo ngày của \*** (khi nhắc trước hạn công việc hoặc cột ngày của bảng dữ liệu).
  - Nếu chọn sự kiện nhận tín hiệu từ bên ngoài, sau khi lưu hãy mở chi tiết luật để bấm **Tạo khóa** trong khối **Khóa gọi webhook**.
- Bước 4: Ở khối **Và** (điều kiện), để trống nếu muốn chạy với mọi sự kiện. Muốn lọc điều kiện thì bấm **Thêm nhóm điều kiện** (tối đa 10 nhóm), chọn cách kết hợp giữa các nhóm (**Tất cả nhóm điều kiện đúng (VÀ)** hoặc **Một nhóm bất kỳ đúng (HOẶC)**), rồi bấm **Thêm điều kiện** trong từng nhóm (tối đa 20 điều kiện mỗi nhóm). Việc so sánh không phân biệt chữ hoa/thường hay dấu tiếng Việt.
- Bước 5: Ở khối **Thì** (hành động), bấm **Thêm hành động** (tối đa 10 hành động) và chọn một trong 6 loại:
  - **Tạo công việc**: điền **Tiêu đề công việc \***, **Mô tả**, **Người chủ trì \***, **Hạn hoàn thành**, **Độ ưu tiên**, **Người theo dõi** và ô tích **Công việc cần duyệt hoàn thành**.
  - **Gửi thông báo**: chọn **Người nhận \***, điền **Tiêu đề thông báo \***, **Nội dung**, và **Đường dẫn khi bấm thông báo** (bắt đầu bằng `/`; để trống sẽ mở thẳng đối tượng của sự kiện).
  - **Thao tác phiếu quy trình**: chọn **Thao tác** (**Chuyển sang bước kế tiếp**, **Trả về bước trước**, **Hoàn thành phiếu (đang ở bước cuối)** hoặc **Đánh dấu thất bại**), **Mã số phiếu (id)**, **Lý do thất bại \*** (nếu đánh dấu thất bại), **Ghi chú** và **Người xử lý bước sau (không bắt buộc)** khi chuyển bước kế tiếp.
  - **Tạo bản ghi bảng dữ liệu**: chọn **Bảng dữ liệu (bạn có quyền Biên tập) \*** rồi điền giá trị các cột (không gồm cột công thức và tệp).
  - **Gửi tin vào kênh Tin nhắn**: chọn **Kênh tin nhắn (bạn là thành viên) \***, nhập **Nội dung tin nhắn \***; có thể tích **Gửi dạng thẻ, có nút mở phiếu** và **Thêm nút “Xác nhận”, hiện số người đã bấm**.
  - **Gọi webhook ngoài**: nhập **Địa chỉ webhook (https:// hoặc http:// nội bộ) \***, **Khóa ký HMAC-SHA256 (tối thiểu 16 ký tự)** (để trống khi tạo mới sẽ tự sinh; để trống khi sửa sẽ giữ khóa cũ), và **Trường dữ liệu bổ sung** nếu cần.
  - Dùng các nút mũi tên lên/xuống để sắp xếp thứ tự hành động, hoặc biểu tượng thùng rác để bỏ.
- Bước 6: Mở mục gập **Biến dùng trong tiêu đề, nội dung** để xem danh sách biến như `{{title}}`, `{{actor_name}}`, `{{today}}`, `{{step1.link}}`… rồi chép tay vào ô tiêu đề/nội dung (hiện chưa có nút bấm để chèn thẳng).
- Bước 7: Nên bấm **Chạy thử** để kiểm tra trước khi bấm **Lưu luật**.

> Lưu ý: Đổi loại hành động giữa chừng sẽ xóa cấu hình cũ của hành động đó và đưa về mặc định. Khi sửa một luật của người khác rồi bấm **Lưu luật**, danh nghĩa chạy luật sẽ chuyển sang tài khoản của bạn.

### 3. Dùng mẫu luật dựng sẵn

- Bước 1: Mở thẻ **Mẫu luật dựng sẵn**.
- Bước 2: Xem mô tả **Khi**, **Điều kiện**, **Thì** của từng mẫu rồi bấm **Dùng mẫu này**.
- Bước 3: Trình soạn mở ra với thông tin điền sẵn. Rà soát lại người nhận, kênh tin nhắn, điều kiện (một số mẫu để trống người nhận hoặc kênh) rồi mới bấm **Lưu luật**.

### 4. Chạy thử và chạy thật để kiểm tra

- Bước 1: Bấm **Chạy thử** ở chân trình soạn luật hoặc ở chân ngăn kéo **Chi tiết luật**.
- Bước 2: Kiểm tra hoặc chỉnh sửa dữ liệu mẫu trong ô **Dữ liệu sự kiện mẫu**, sau đó bấm **Đánh giá**.
- Bước 3: Xem kết quả đối chiếu từng điều kiện (**Đúng** / **Sai**) và mục **Xem trước hành động**. Bước này **không** thực hiện hành động thật.
- Bước 4 (chỉ có với luật đã lưu): Nếu muốn chạy thực sự để kiểm tra kết quả, bấm **Chạy thật với dữ liệu này** → xác nhận **Chạy thật** trong hộp thoại **Chạy thật luật**, sau đó có thể bấm **Xem lần chạy #<số>** để mở nhật ký.

> Lưu ý: Thao tác **Chạy thật** **không** xét điều kiện của luật — hệ thống sẽ thực thi hành động ngay với dữ liệu bạn nhập. Ngoài ra, hành động **Thao tác phiếu quy trình** và gọi webhook bên ngoài qua địa chỉ HTTPS hiện chưa hỗ trợ chạy thủ công hay chạy lại.

### 5. Nhân bản hoặc xóa luật

- Bước 1: Mở ngăn kéo **Chi tiết luật** bằng cách bấm vào một dòng ở thẻ **Luật**.
- Bước 2: Bấm **Nhân bản** để tạo một bản sao đang ở trạng thái **tắt** cho bạn rà soát trước khi bật; hoặc bấm **Xóa luật** → xác nhận ở hộp thoại **Xóa luật tự động**.

> Lưu ý: Khi xóa luật, **Nhật ký thực thi** cũ vẫn được giữ lại để tra cứu.

### 6. Theo dõi khóa gọi từ bên ngoài (webhook nhận vào)

- Bước 1: Tạo và lưu luật dùng sự kiện nhận webhook từ bên ngoài.
- Bước 2: Mở ngăn kéo **Chi tiết luật**, tìm khối **Khóa gọi webhook** và bấm **Tạo khóa**.
- Bước 3: Chép ngay khóa hoặc bấm **Sao chép lệnh** vì khóa **chỉ hiện một lần**.

> Lưu ý: Bấm tạo khóa mới sẽ làm khóa cũ hết hiệu lực ngay. Với khóa gửi đi ở hành động **Gọi webhook ngoài**, luật đã lưu có nút **Xem khóa đang lưu** (kèm **Sao chép** và **Ẩn**), và mỗi lần bấm xem đều được ghi lại nhật ký.

### 7. Xem Nhật ký thực thi và chạy lại hành động lỗi

- Bước 1: Mở thẻ **Nhật ký thực thi** (số cạnh tên thẻ là tổng số lần lỗi và lỗi một phần).
- Bước 2: Lọc theo kết quả, luật, sự kiện, **Từ ngày**, **Đến ngày** rồi bấm **Tải lại** nếu cần cập nhật.
- Bước 3: Xem các cột **Thời điểm**, **Luật**, **Sự kiện**, **Kết quả** (**Thành công**, **Lỗi một phần**, **Lỗi**, **Bỏ qua**, **Đang chạy**), **Lý do, lỗi**, **Kích hoạt**, **Thời gian**.
- Bước 4: Bấm vào một dòng để mở ngăn kéo **Chi tiết lần chạy** và xem kết quả từng bước. Có thể bấm **Mở** để đi tới đối tượng vừa được tạo, hoặc **Xem luật** để quay lại chi tiết luật.
- Bước 5: Với lần chạy bị **Lỗi** hoặc **Lỗi một phần** (chưa từng chạy lại và luật còn tồn tại), bấm **Chạy lại bước này** ở bước bị lỗi hoặc **Chạy lại hành động lỗi** ở chân ngăn kéo.

## Ai thấy được gì

- **Truy cập phân hệ**: chỉ tài khoản được cấp quyền quản lý tự động hóa mới nhìn thấy mục **Tự động hóa** và mở được trang này. Người không có quyền sẽ thấy thông báo không có quyền truy cập.
- **Quyền chạy của luật**: mỗi luật luôn hoạt động theo đúng quyền của **người lưu luật gần nhất**.
  - Nếu người lưu không có quyền xem đối tượng phát sinh sự kiện (hoặc không có quyền xem dữ liệu khi chạy theo lịch), luật sẽ bị **Bỏ qua** và cộng vào mục **Bỏ qua do không có quyền xem**. Một số sự kiện chứa dữ liệu nhạy cảm không hỗ trợ đọc lại đối tượng.
  - Khi chọn **Tạo công việc**, tài khoản phải có quyền giao việc.
  - Khi chọn **Thao tác phiếu quy trình**, tài khoản phải đang là người xử lý hoặc người quản lý quy trình của phiếu đó.
  - Danh sách **Bảng dữ liệu** chỉ hiện các bảng bạn có quyền Biên tập; danh sách **Kênh tin nhắn** chỉ hiện các kênh bạn là thành viên.
- **Chống vòng lặp**: khi luật này tạo sự kiện kích hoạt luật khác, hệ thống chỉ cho chạy nối tiếp tối đa 3 cấp; quá giới hạn sẽ tự động bỏ qua và ghi vào **Bỏ qua chống vòng lặp**.

## Khi gặp trục trặc

- **Dải thông báo đầu trang: “Cầu nối sự kiện đang tắt: sự kiện phát sinh trên hệ thống chưa được chuyển tới bộ nghe, luật có thể không tự chạy.”**: máy chủ chưa bật cầu nối sự kiện. Liên hệ quản trị hệ thống để kiểm tra cấu hình.
- **Cảnh báo đỏ trong chi tiết luật nhắc người lưu cũ mất quyền hoặc ngừng hoạt động**: không thể bật luật cho tới khi có người hợp lệ tiếp quản. Mở **Sửa luật**, kiểm tra lại các hành động rồi bấm **Lưu luật** để chuyển danh nghĩa chạy sang tài khoản của bạn.
- **“Vui lòng nhập tên luật” / “Cần ít nhất một hành động”**: điền tên luật và thêm tối thiểu 1 hành động ở khối **Thì** trước khi lưu.
- **“Bạn không có quyền giao việc nên không lưu được hành động này.”**: đổi sang hành động khác hoặc nhờ người có quyền giao việc sửa và lưu luật.
- **“Module Quy trình chưa cài đặt.”**: phân hệ Quy trình chưa được bật trên hệ thống nên chưa thể dùng hành động thao tác phiếu.
- **“Dữ liệu JSON không hợp lệ”** (khi bấm **Đánh giá** lúc chạy thử): kiểm tra lại dấu ngoặc kép, dấu phẩy và dấu ngoặc nhọn trong ô dữ liệu sự kiện mẫu.
- **Cảnh báo chưa hỗ trợ chạy thủ công/chạy lại** (với hành động **Thao tác phiếu quy trình** hoặc gọi webhook HTTPS): hệ thống không cho chạy lại trực tiếp từ màn hình kiểm thử; cần kiểm tra bằng sự kiện thực tế.
- **Không sao chép được khóa hoặc lệnh mẫu**: trình duyệt chặn quyền sao chép tự động — hãy bôi đen nội dung trên màn hình rồi chép tay.
- **Luật không tự chạy dù đang bật**: mở thẻ **Nhật ký thực thi** và lọc theo luật đó để xem lý do (không khớp điều kiện, thiếu quyền xem đối tượng, bị chống vòng lặp, hay dữ liệu sự kiện thiếu trường).
