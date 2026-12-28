# Quản trị hệ thống

> Dành cho: quản trị viên hệ thống và cán bộ được giao quyền quản trị theo từng mảng (tài khoản, cơ cấu tổ chức, phân quyền, nhóm người dùng, cấu hình, tích hợp, sao lưu, bàn giao, báo cáo sử dụng, nhật ký giám sát)
> Vào ở đâu: thanh bên trái → nhóm **Nghiệp vụ & Tự động** → **Quản trị** (`/admin`)

## Làm được gì

Phân hệ **Quản trị hệ thống** tập trung toàn bộ công việc vận hành nội bộ: quản lý tài khoản (nhân sự, tài khoản khách, tài khoản dịch vụ), cây phòng ban và chức danh, vai trò và phân quyền, nhóm người dùng, cấu hình chung của đơn vị, chính sách mật khẩu, giới hạn địa chỉ mạng, máy chủ email, ngày nghỉ lễ, sao lưu – phục hồi dữ liệu, bàn giao công việc khi chuyển/nghỉ việc, mời khách, báo cáo sử dụng và theo dõi nhật ký hoạt động, thao tác nhạy cảm, đăng nhập, phiên làm việc.

Màn hình có tối đa **17 thẻ**, nhưng mỗi người chỉ nhìn thấy đúng những thẻ tương ứng với quyền mình được giao.

## Các việc thường làm

### 1. Tạo, sửa, khóa, đặt lại mật khẩu và nhập/xuất tài khoản

- Mở thẻ **Tài khoản** (`/admin?tab=users`). Tìm theo **Tìm họ tên, tài khoản, email, điện thoại...** hoặc lọc theo **Trạng thái**, **Loại tài khoản**, **Vai trò**, **Phòng ban**.
- **Tạo mới / Sửa:** bấm **Tạo tài khoản** (hoặc **Sửa** trên dòng). Điền **Tên đăng nhập \***, **Họ và tên \***, **Loại tài khoản** (**Viên chức, người lao động**, **Khách**, **Tài khoản dịch vụ**), **Mật khẩu khởi tạo** (chỉ khi tạo mới; để trống dùng mật khẩu mặc định), **Phòng ban**, **Chức danh**, **Chức vụ / vị trí**, **Quản lý trực tiếp**, **Nhóm đánh giá (QĐ 09)** (bắt buộc với viên chức, người lao động), **Vai trò** và các ô tích liên quan. Với tài khoản **Khách**, bắt buộc điền **Ngày hết hạn**. Bấm **Tạo tài khoản** / **Lưu thay đổi**.
- **Đặt lại mật khẩu / 2FA / khóa / xóa:** bấm vào dòng để mở ngăn kéo **Chi tiết tài khoản**. Chọn **Sửa**, **Đặt lại mật khẩu** (tự nhập mật khẩu tạm hoặc để trống cho hệ thống tự sinh — mật khẩu chỉ hiện **1 lần**, có nút **Sao chép** và **Đã lưu lại, đóng**), **Mở khóa**, **Mở khóa đăng nhập** (khi bị khóa tạm do nhập sai nhiều lần), **Khóa**, **Đặt lại 2 lớp**, hoặc **Xóa** (xóa mềm, không khôi phục từ giao diện).
- **Thao tác hàng loạt:** tích chọn nhiều dòng → chọn việc ở **Thao tác hàng loạt** (**Khóa**, **Mở khóa**, **Đặt lại mật khẩu**, **Chuyển phòng ban**, **Gán vai trò**, **Gỡ vai trò**) → bấm **Thực hiện**.
- **Nhập / Xuất CSV:** bấm **Xuất CSV**, hoặc bấm **Nhập từ tệp** (chọn tệp `.csv`/`.txt`/`.tsv` hoặc dán nội dung; dòng đầu bắt buộc có `username`, `full_name`; có tùy chọn **Cập nhật tài khoản đã tồn tại**) → bấm **Nhập `<N>` dòng**.

> Lưu ý: Tài khoản mới tạo phải đổi mật khẩu ngay ở lần đăng nhập đầu. Trên màn hình **Sửa tài khoản**, cần chú ý không tự ý đổi ô **Tên đăng nhập \*** vì giao diện hiện chưa khóa ô này.

### 2. Quản lý cây phòng ban, chức danh và gộp đơn vị

- Mở thẻ **Phòng ban & chức danh** (`/admin?tab=org`).
- Bấm **Thêm** ở khối **Phòng ban** hoặc **Chức danh**, hoặc bấm trực tiếp vào một dòng để sửa/xóa.
- Có thể kéo thả một phòng ban thả lên phòng ban khác (hoặc thả vào vùng **Thả vào đây để đưa lên cấp cao nhất**) để đổi đơn vị cấp trên.
- Khi sửa một phòng ban, có thêm mục **Gộp đơn vị này vào đơn vị khác** → bấm **Gộp** để chuyển toàn bộ nhân sự và đơn vị con sang đơn vị nhận và xóa đơn vị cũ.

> Lưu ý: Thao tác **Gộp** đơn vị không thể hoàn tác.

### 3. Phân quyền theo vai trò và nhóm người dùng

- **Vai trò & quyền** (`/admin?tab=roles`): chuyển qua lại giữa hai chế độ **Theo vai trò** và **Lưới quyền × vai trò**.
  - Bấm **Thêm vai trò** để tạo vai trò tùy chỉnh (mã chữ thường, số, dấu `_`).
  - Chọn một vai trò để sửa tên, xóa, hoặc tích chọn quyền rồi bấm **Lưu quyền** (hộp xác nhận cho biết quyền thêm/bớt và số người bị ảnh hưởng). Ở chế độ lưới, bấm **Lưu phân quyền (`<N>` vai trò)** hoặc **Hoàn tác**.
  - Vai trò quản trị hệ thống bị khóa không chỉnh sửa tập quyền. Sau khi lưu, người dùng bị ảnh hưởng cần tải lại trang để áp dụng.
- **Nhóm người dùng** (`/admin?tab=groups`): bấm **Tạo nhóm** để lập tổ công tác, ban chỉ đạo, hội đồng…; chọn **Người quản lý nhóm**, **Thành viên** và **Vai trò hệ thống thành viên được thừa hưởng** (không gán được vai trò quản trị hệ thống). Bấm vào dòng nhóm để quản lý thành viên, đặt/bỏ quản lý, giao **Nhiệm vụ trong nhóm** hoặc **Gỡ**.

> Lưu ý: Thành viên của nhóm người dùng sẽ được thừa hưởng quyền của các vai trò gắn vào nhóm trong thời gian thuộc nhóm.

### 4. Cấu hình chung, chính sách mật khẩu, giới hạn mạng, email và ngày nghỉ lễ

- **Cấu hình** (`/admin?tab=settings`):
  - 4 khối **Đơn vị**, **Giờ làm việc**, **Bảo mật và hồ sơ** (gồm **Vai trò bắt buộc xác thực hai lớp**, khóa tự sửa điện thoại/ngày sinh), và **API và sao lưu** được lưu chung bằng nút **Lưu cấu hình** (hoặc **Hoàn tác**) ở cuối trang.
  - 3 khối lưu riêng: **Chính sách mật khẩu** (bấm **Lưu chính sách**), **Giới hạn truy cập theo địa chỉ mạng** (mỗi dòng một địa chỉ IP hoặc dải mạng; để trống = không giới hạn; bấm **Lưu giới hạn**), và **Biểu trưng đơn vị** (ảnh JPG/PNG/WebP vuông tối đa 1 MB, hoặc **Dùng mặc định**).
- **Email** (`/admin?tab=mail`): điền thông tin máy chủ thư (SMTP) rồi bấm **Lưu**. Xem thống kê gửi thư 24 giờ, nhập địa chỉ nhận thử rồi bấm **Gửi thử**, hoặc bấm **Gửi lại thư lỗi**.
- **Ngày lễ** (`/admin?tab=holidays`): lọc theo năm, bấm **Thêm ngày** để thêm/sửa/xóa ngày nghỉ cả ngày, nghỉ buổi sáng/chiều hoặc **Làm bù**; dùng **Khai báo hàng loạt** (mẫu `ngày; tên; buổi; loại`) hoặc **Sao chép sang năm khác** cho các ngày dương lịch cố định (ngày âm lịch, nghỉ bù, làm bù phải khai riêng).

> Lưu ý: Nút **Lưu cấu hình** ở cuối thẻ **Cấu hình** **không** lưu hai khối **Chính sách mật khẩu** và **Giới hạn truy cập theo địa chỉ mạng** — phải bấm nút lưu riêng ngay trong từng khối đó.

### 5. Mã API, Webhook và mời tài khoản khách

- **Mã API** (`/admin?tab=api`): bấm **Tài liệu API** để xem hướng dẫn kết nối; tạo **Thêm tài khoản dịch vụ** trước (tài khoản dịch vụ không đăng nhập vào giao diện), rồi bấm **Tạo mã** (chọn phạm vi **Chỉ đọc** hoặc **Đọc và ghi**, hạn tối đa 3 năm, chức năng được gọi). Mã chỉ hiện **1 lần**. Bấm vào dòng mã để xem lượt gọi hoặc **Thu hồi mã**.
- **Webhook** (`/admin?tab=webhooks`): bấm **Thêm webhook** (điền tên, địa chỉ nhận, sự kiện), bật/tắt nhanh trên dòng, xem lịch sử lượt gửi, bấm **Gửi thử**, **Gửi lại**, **Gửi hàng đợi ngay**, **Đổi khóa ký** (khóa mới chỉ hiện 1 lần) hoặc **Xóa**.
- **Mời khách** (`/admin?tab=invites`): tạo liên kết mời dùng một lần bằng cách chọn **Phân hệ được dùng \***, **Liên kết có hạn (giờ)**, **Tài khoản có hạn (ngày)** → bấm **Tạo liên kết** (chép ngay vì **chỉ hiện 1 lần**). Có thể bấm **Thu hồi** ở danh sách bên dưới.

### 6. Sao lưu – phục hồi dữ liệu và bàn giao công việc

- **Sao lưu** (`/admin?tab=backups`): nhập ghi chú rồi bấm **Tạo bản sao lưu**. Với mỗi bản sao lưu (**Thủ công**, **Tự động**, **Trước phục hồi**), có thể **Tải CSDL** (cảnh báo chứa dữ liệu cá nhân và mật khẩu đã băm), **Phục hồi** (phải gõ đúng `PHUC HOI` để xác nhận), hoặc **Xóa**.
- **Bàn giao** (`/admin?tab=handover`): chọn **Người bàn giao \*** và **Người nhận \*** → bấm **Xem trước** → tích chọn các phân hệ muốn chuyển, nhập ghi chú, tích **Vô hiệu hóa tài khoản người bàn giao sau khi xong** (nếu cần) → bấm **Thực hiện bàn giao**. Xem khối **Phân hệ hỗ trợ bàn giao** để biết phân hệ nào phải chuyển tay, và tra lại ở **Nhật ký bàn giao**.

> Lưu ý: Bàn giao tự động không hoàn tác được; hãy kiểm tra kỹ danh sách xem trước trước khi bấm **Thực hiện bàn giao**.

### 7. Theo dõi sử dụng, nhật ký, đăng nhập và phiên đang mở

- **Sử dụng** (`/admin?tab=usage`): lọc **Từ ngày**, **Đến ngày**, **Theo ngày** / **Theo tuần**, số ngày vắng → bấm **Xem** hoặc **Xuất Excel**. Có thể tích chọn các tài khoản không đăng nhập lâu ngày rồi bấm **Vô hiệu các tài khoản đã chọn**.
- **Nhật ký** (`/admin?tab=audit`): lọc theo ngày, người dùng, hành động, loại đối tượng; bấm **Xuất CSV**; bấm vào dòng để xem chi tiết.
- **Thao tác nhạy cảm** (`/admin?tab=security`): tra các thao tác quan trọng theo đường dẫn, ngày, người dùng và kết quả (**Thành công**, **Bị từ chối (403)**, **Lỗi khác**).
- **Đăng nhập** (`/admin?tab=logins`): lọc lịch sử đăng nhập theo ngày, người dùng, kết quả, địa chỉ IP; bấm **Xuất CSV**.
- **Phiên** (`/admin?tab=sessions`): xem các phiên đang mở (nhãn **Phiên hiện tại**) và bấm **Thu hồi** để đăng xuất phiên bất thường.

## Ai thấy được gì

- **Người có quyền chỉ xem**: thấy các thẻ **Tài khoản**, **Phòng ban & chức danh**, **Vai trò & quyền**, **Nhóm người dùng**, **Cấu hình**, **Ngày lễ** ở chế độ chỉ đọc; ẩn các nút chỉnh sửa, ẩn thời gian đăng nhập thực tế và thông tin bảo mật nhạy cảm.
- **Theo từng mảng quản trị**: mỗi cán bộ chỉ mở được đúng thẻ mình được giao (tài khoản kèm **Mời khách**, **Phiên**, **Đăng nhập**; phân quyền; phòng ban & chức danh; nhóm người dùng; cấu hình kèm **Email** và **Ngày lễ**; mã API & webhook; sao lưu; bàn giao; báo cáo sử dụng; nhật ký & thao tác nhạy cảm). Người quản lý một nhóm cụ thể sửa được thông tin và thành viên của nhóm đó.
- **Quản trị hệ thống toàn quyền**: là người duy nhất được **Xóa** tài khoản (trừ chính mình), **Phục hồi** bản sao lưu, gán/gỡ vai trò quản trị hệ thống, và khóa/đặt lại mật khẩu/đặt lại 2FA cho tài khoản quản trị khác.

## Khi gặp trục trặc

- **“Tài khoản quản trị: một số thao tác chỉ quản trị hệ thống thực hiện được.”**: bạn không có quyền quản trị tối cao nên không tác động được lên tài khoản quản trị khác.
- **Lỗi khi tạo tài khoản bỏ trống mật khẩu**: máy chủ chưa thiết lập mật khẩu mặc định — hãy tự nhập vào ô **Mật khẩu khởi tạo** hoặc báo kỹ thuật kiểm tra cấu hình máy chủ.
- **Đóng mất hộp mật khẩu tạm / mã API / khóa ký webhook / liên kết mời khách**: các mã này **chỉ hiện 1 lần** vì lý do an toàn. Hãy thực hiện đặt lại mật khẩu, đổi khóa ký hoặc tạo mã/liên kết mới. Nếu trình duyệt không cho sao chép, bôi đen để chép tay.
- **Cảnh báo đang nhìn thấy địa chỉ mạng nội bộ ở khối Giới hạn truy cập theo địa chỉ mạng**: nếu người dùng truy cập qua máy chủ chuyển tiếp/đường hầm, cần báo kỹ thuật bật nhận diện đúng địa chỉ thật trước khi lưu giới hạn để tránh khóa nhầm hoặc vô hiệu tác dụng.
- **Thư không gửi được ở thẻ Email**: kiểm tra nhãn **Chưa cấu hình, hệ thống chưa gửi email** hoặc **Chế độ kiểm thử**, xem **Lỗi gần nhất**, sửa cấu hình rồi bấm **Lưu** trước khi bấm **Gửi thử** và **Gửi lại thư lỗi**.
- **Tài khoản hiện “Tạm khóa”, “Vô hiệu” hoặc “Hết hạn”**: bị khóa tạm do nhập sai mật khẩu thì bấm **Mở khóa đăng nhập**; bị vô hiệu thì bấm **Mở khóa** / **Kích hoạt lại**; khách hết hạn thì vào **Sửa** để gia hạn **Ngày hết hạn**.
- **Lưu ý tính năng hiện trạng**: hệ thống chưa có **đăng nhập một lần (SSO)**. Ở thẻ **Email**, hiện chưa có dòng nhắc trên màn hình rằng để trống máy chủ SMTP rồi lưu để tắt gửi email; ở thẻ **Ngày lễ**, năm lọc chưa lưu trên thanh địa chỉ. Ngoài ra, một số thao tác cấu hình, biểu trưng, email, phục hồi sao lưu, gửi thử/gửi lại webhook, bàn giao và quản lý nhóm vẫn phụ thuộc dịch vụ nền phía sau hoạt động bình thường.
