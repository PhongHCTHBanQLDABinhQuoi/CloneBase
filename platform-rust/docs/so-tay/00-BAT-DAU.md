# Bắt đầu sử dụng hệ thống

> Dành cho: toàn thể cán bộ, viên chức, người lao động (và tài khoản khách được cấp tạm)
> Vào ở đâu: địa chỉ `/ui/` của hệ thống (có nút **Bản /app** ở thanh trên cùng nếu cần chuyển sang giao diện truyền thống)

## Làm được gì

Đây là không gian làm việc nội bộ tập trung giúp cán bộ tra cứu việc cần xử lý hằng ngày, gửi đề xuất, xử lý văn bản, theo dõi chấm công – nghỉ phép, trao đổi nội bộ và mở nhanh các phân hệ theo đúng quyền được giao. Ngay sau khi đăng nhập, **Trang chủ** tổng hợp lời chào, các nút lối tắt (như **Giao việc**, **Tạo đề xuất**, **Đăng ký nghỉ / công tác**, **Vào sổ văn bản đến** tùy quyền), ứng dụng đã ghim, việc đang chờ bạn và danh sách cập nhật từ các phân hệ.

Hướng dẫn này bao quát các thao tác dùng chung: đăng nhập, đổi mật khẩu, xác thực hai lớp (2FA), di chuyển giữa các phân hệ, tìm nhanh, dùng bảng lệnh – phím tắt, xem thông báo, quản lý hồ sơ cá nhân và thao tác trên điện thoại.

## Các việc thường làm

### 1. Đăng nhập và nhận lời mời tài khoản mới

- **Trường hợp đã được cấp tài khoản:**
  - Bước 1: Nhập **Tên đăng nhập** và **Mật khẩu** (bấm biểu tượng con mắt để hiện/ẩn mật khẩu nếu cần).
  - Bước 2: Có thể tích **Ghi nhớ đăng nhập trên máy này** nếu làm việc trên máy tính cá nhân cố định. Không tích khi dùng máy dùng chung.
  - Bước 3: Bấm **Đăng nhập**.
- **Trường hợp nhận liên kết mời (`/invite`):**
  - Bước 1: Mở đúng liên kết mời được gửi.
  - Bước 2: Điền **Họ và tên**, **Tên đăng nhập**, **Mật khẩu** và **Nhập lại mật khẩu**, sau đó bấm **Tạo tài khoản**.
  - Bước 3: Bấm **Đăng nhập** để vào hệ thống bằng tài khoản vừa tạo.
- **Trường hợp đang dùng mật khẩu tạm (lần đầu đăng nhập):**
  - Màn hình tự chuyển sang bước **Đổi mật khẩu lần đầu**.
  - Nhập **Mật khẩu hiện tại (mật khẩu tạm được cấp)** nếu màn hình hỏi, điền **Mật khẩu mới** và **Nhập lại mật khẩu mới**, rồi bấm **Đổi mật khẩu và vào hệ thống** (hoặc **Đăng xuất** nếu chưa muốn đổi lúc này).
- **Trường hợp quên mật khẩu:**
  - Ở màn đăng nhập, bấm **Quên mật khẩu?**. Nếu hệ thống chưa bật gửi email, màn hình sẽ nhắc liên hệ quản trị hệ thống để được cấp lại.
  - Nhập **Tên đăng nhập hoặc email**, bấm **Gửi hướng dẫn**. Nút gửi lại sẽ đếm ngược 30 giây trước khi bấm tiếp.
  - Mở email nhận mã đặt lại (hoặc bấm **Đã có mã đặt lại trong email** để mở `/reset-password`).
  - Điền **Mã đặt lại (trong email)** (tự điền sẵn nếu mở trực tiếp từ liên kết trong thư; muốn nhập tay thì bấm **Nhập mã khác**), **Mật khẩu mới**, **Nhập lại mật khẩu mới**, rồi bấm **Lưu mật khẩu mới**.
  > Lưu ý: Sau khi đặt lại mật khẩu, mọi thiết bị đang đăng nhập đều bị đăng xuất và bạn cần đăng nhập lại bằng mật khẩu mới.

### 2. Bật và sử dụng xác thực hai lớp (2FA)

- **Khi hệ thống bắt buộc bật ngay sau khi đăng nhập:**
  - Màn hình **Bật xác thực hai lớp** sẽ giữ bạn tại chỗ cho tới khi thiết lập xong.
  - Bước 1: Cài ứng dụng xác thực trên điện thoại (như Google Authenticator hoặc Microsoft Authenticator).
  - Bước 2: Bấm **Bắt đầu thiết lập**, dùng điện thoại quét mã QR trên màn hình (hoặc bấm **Sao chép khóa** để nhập khóa thủ công).
  - Bước 3: Nhập mã 6 số đang hiển thị trên ứng dụng vào ô **Mã xác nhận 6 số** và bấm **Xác nhận và bật**.
  - Bước 4: Hộp thoại **Lưu mã dự phòng (chỉ hiện một lần)** hiện ra. Bấm **Sao chép** hoặc **Tải tệp văn bản** để cất giữ, sau đó mới bấm **Tôi đã lưu các mã này**.
- **Khi đăng nhập với tài khoản đã bật 2FA:**
  - Bước 1: Sau khi nhập tên đăng nhập và mật khẩu, màn hình chuyển sang bước **Xác thực hai lớp**.
  - Bước 2: Nhập mã 6 số trong ứng dụng xác thực vào ô **Mã xác thực** rồi bấm **Xác nhận**.
  - Bước 3: Nếu không mang điện thoại, bấm **Không dùng được điện thoại? Nhập mã dự phòng** và nhập một mã dự phòng đã lưu (mỗi mã chỉ dùng một lần). Bấm **Dùng mã 6 số trong ứng dụng** hoặc **Quay lại đăng nhập** nếu muốn đổi cách.
- **Quản lý 2FA khi đang dùng hệ thống:**
  - Mở menu tài khoản góc trên bên phải → **Bảo mật & đổi mật khẩu** (vào `/profile?tab=security`).
  - Trong thẻ **Xác thực hai lớp (2FA)**: bấm **Bật xác thực hai lớp** nếu chưa bật; nếu đang bật có thể bấm **Tạo mã dự phòng mới** hoặc **Tắt 2FA** (chỉ hiện khi vai trò không bắt buộc 2FA; cả hai thao tác đều yêu cầu nhập **Mật khẩu hiện tại** và **Mã 6 số hoặc mã dự phòng**).
  > Lưu ý: Hệ thống sẽ cảnh báo khi chỉ còn từ 3 mã dự phòng trở xuống; hãy tạo bộ mã mới trước khi dùng hết.

### 3. Đổi mật khẩu, hồ sơ cá nhân và thiết bị đăng nhập

- Bấm tên/ảnh đại diện ở góc trên bên phải → chọn **Hồ sơ cá nhân** (hoặc **Bảo mật & đổi mật khẩu**).
- **Thẻ Thông tin:**
  - Đổi ảnh bằng nút **Tải ảnh đại diện** / **Đổi ảnh đại diện** (ảnh JPG, PNG hoặc WebP, tối đa 2 MB; hệ thống cắt vuông theo phần giữa) hoặc bấm **Xóa ảnh**.
  - Cập nhật **Điện thoại**, **Email**, **Ngày sinh** (nếu quản trị không khóa tự sửa) và chọn mức hiển thị cạnh từng mục: **Công khai với đồng nghiệp** hoặc **Riêng tư**. Có thể chọn **Màu ảnh đại diện (khi chưa có ảnh)**.
  - Bấm **Lưu thông tin**.
  - Cột bên phải **Quyền của tôi** liệt kê các quyền đang được cấp cho tài khoản.
- **Thẻ Bảo mật & đăng nhập:**
  - **Đổi mật khẩu:** nhập **Mật khẩu hiện tại**, **Mật khẩu mới**, **Nhập lại mật khẩu mới**, rồi bấm **Lưu mật khẩu mới**. Các thiết bị khác sẽ tự động bị đăng xuất.
  - **Thiết bị đang đăng nhập:** xem danh sách thiết bị, địa chỉ IP, thời điểm đăng nhập và lần hoạt động gần nhất. Bấm **Đăng xuất** ở từng dòng (trừ dòng gắn nhãn **Thiết bị này**) hoặc bấm **Đăng xuất các thiết bị khác**.
  - **Lịch sử đăng nhập:** tra cứu thời gian, **Kết quả** (Thành công / Thất bại kèm lý do), **Phương thức**, **IP** và **Trình duyệt**.
- **Thẻ Thông báo qua email** (chỉ hiện khi hệ thống đã cấu hình máy chủ thư):
  - Chọn từng nhóm thông báo muốn nhận thêm qua email (hoặc **Chọn tất cả** / **Bỏ chọn tất cả**), sau đó bấm **Lưu lựa chọn**.
  > Lưu ý: Cần khai báo địa chỉ email ở thẻ **Thông tin** thì mới nhận được thư.

### 4. Di chuyển trên thanh điều hướng và thanh trên cùng

- **Thanh bên trái (màn hình máy tính):**
  - Gõ vào ô **Tìm nhanh phân hệ...** ở đầu thanh bên để lọc nhanh menu (hỗ trợ gõ không dấu).
  - Các phân hệ được xếp thành 4 nhóm: **Cốt lõi**, **Nhân sự**, **Văn phòng & Điều hành**, **Nghiệp vụ & Tự động**.
  - Bấm **Thu gọn** ở đáy thanh bên để thu nhỏ còn cột biểu tượng cho rộng màn hình làm việc (trạng thái được lưu trên trình duyệt). Bấm lại để mở rộng.
  - Một số mục có số báo chưa đọc/chờ xử lý ngay bên phải tên phân hệ: **Công việc**, **Đề xuất**, **Nghỉ phép**, **Tin nhắn** (hiển thị `99+` nếu trên 99).
- **Thanh trên cùng:**
  - Bên trái hiện tên phân hệ hiện tại và mô tả ngắn.
  - Bên phải gồm: ô tìm kiếm **Tìm công việc, văn bản, đề xuất...**, nút **Bản /app**, nút chuyển **Chế độ Tối** / **Chế độ Sáng** (biểu tượng mặt trăng/mặt trời), chấm trạng thái kết nối (**Đang kết nối** / **Trực tuyến** / **Mất kết nối, đang thử lại**), nút chuông **Thông báo** và menu tài khoản.
  - Trong **Menu tài khoản**: có lối tắt **Trang chủ tổng hợp**, **Cổng nhân viên**, **Lịch của tôi** (ẩn với tài khoản khách), **Hồ sơ cá nhân**, **Bảo mật & đổi mật khẩu**, **Tất cả thông báo** và **Đăng xuất**.
  - Khi bấm **Đăng xuất**, hộp thoại xác nhận **Đăng xuất khỏi hệ thống** hiện ra — bấm **Đăng xuất** để kết thúc phiên hoặc **Ở lại** để tiếp tục làm việc.

### 5. Tìm nhanh, Bảng lệnh và phím tắt

Hệ thống có **3 cách tìm và nhảy nhanh** khác nhau:

- **Ô tìm kiếm trên thanh trên cùng:** nhập ít nhất 2 ký tự vào ô **Tìm công việc, văn bản, đề xuất...**, chọn thẳng kết quả trong danh sách xổ xuống. Nhấn `Esc` để xóa và đóng.
- **Tìm nhanh (`Ctrl + K`, máy Mac: `⌘ + K`):** mở hộp thoại **Tìm nhanh** để tìm ứng dụng, thao tác, công việc, đề xuất, văn bản… Dùng phím `↑` `↓` để di chuyển, `Enter` để mở, `Esc` để đóng.
- **Bảng lệnh (`Ctrl + Shift + K`, máy Mac: `⌘ + Shift + K`):** mở hộp thoại **Bảng lệnh** để gõ tên trang cần mở (lọc không dấu) đồng thời tìm luôn nội dung (khi gõ từ 2 ký tự trở lên). Dùng `↑` `↓`, `Enter` để mở.
- **Phím tắt khác** (hoạt động khi không gõ trong ô nhập và không mở hộp thoại):
  - `?`: mở hộp thoại **Phím tắt** để xem lại danh sách.
  - `g` rồi `h`: về **Trang chủ**.
  - `g` rồi `n`: mở **Thông báo**.
  - `g` rồi `t`: mở **Công việc**.
  - `g` rồi `r`: mở **Đề xuất**.
  - `Esc`: đóng hộp thoại đang mở.
  > Lưu ý: Hai tổ hợp `Ctrl + K` và `Ctrl + Shift + K` mở hai hộp thoại khác nhau (Tìm nhanh và Bảng lệnh). Khi đang ở chế độ xem mẫu (`?preview=sample`), hộp thoại **Tìm nhanh** không truy vấn dữ liệu thật.

### 6. Xem và xử lý thông báo

- **Xem nhanh bằng nút chuông ở thanh trên cùng:**
  - Chấm đỏ hiển thị số thông báo chưa đọc (`99+` nếu nhiều hơn 99).
  - Bấm vào biểu tượng chuông để xem tối đa 15 thông báo mới nhất, chuyển nhanh sang **Cần xử lý** hoặc **Nhắc tới tôi**, bấm **Đánh dấu đã đọc hết**, hoặc **Xem tất cả thông báo**.
- **Trang Thông báo đầy đủ (`/notifications`):**
  - Chuyển giữa 4 thẻ: **Tất cả**, **Chưa đọc**, **Cần xử lý**, **Nhắc tới tôi**.
  - Lọc theo phân hệ bằng ô **Tất cả phân hệ**.
  - Ở thẻ **Cần xử lý** (trang 1, chưa lọc phân hệ), hệ thống hiện thêm khối **Việc đang chờ bạn** gom số lượng từ các phân hệ.
  - Với các thông báo có gắn nhãn hành động hoặc thư mời họp phù hợp (đề xuất, nghỉ phép, đặt phòng & xe, cuộc họp, quy trình), bấm **Xử lý nhanh** ngay trên dòng để xử lý mà không cần chuyển trang.
  - Bấm **Đánh dấu đã đọc hết** (khi xem tất cả) hoặc **Đánh dấu đã đọc mục đang lọc** (khi đang lọc theo thẻ hoặc phân hệ).
  - Bấm vào nội dung thông báo để đánh dấu đã đọc và mở thẳng bản ghi liên quan.

### 7. Dùng trên điện thoại và màn hình nhỏ

- Trên màn hình nhỏ hơn `1024px`, thanh bên trái được thu gọn thành ngăn trượt: bấm nút biểu tượng ba gạch ngang ở góc trên bên trái (**Mở danh mục phân hệ**) để chọn phân hệ, hoặc bấm dấu `×` (**Đóng thanh điều hướng**) để đóng lại.
- Trên màn hình điện thoại nhỏ (`≤ 768px`):
  - Dòng mô tả phụ, tên – vai trò cạnh ảnh đại diện và nút **Bản /app** được ẩn gọn để nhường chỗ cho nội dung chính; bấm trực tiếp vào ảnh đại diện để mở menu tài khoản.
  - Ô tìm kiếm trên thanh trên cùng được ẩn; bạn có thể dùng ô **Tìm nhanh phân hệ...** bên trong ngăn danh mục hoặc truy cập từ **Trang chủ**.
  - Danh sách thông báo tự xếp dọc (thời gian và nút **Xử lý nhanh** xuống dưới tiêu đề) để dễ bấm bằng ngón tay.

## Ai thấy được gì

- **Menu và lối tắt** tự động ẩn những phân hệ mà tài khoản không được cấp quyền (ví dụ: chỉ người có quyền phù hợp mới thấy **Ký số**, **Đào tạo**, **Tự động hóa**, **Quản trị** hoặc các nút lối tắt như **Giao việc**, **Vào sổ văn bản đến** trên Trang chủ).
- **Tài khoản khách** chỉ thấy các phân hệ được mở riêng, có nhãn **Khách** (kèm ngày hết hạn nếu có) cạnh tên ở thanh trên cùng và không hiện lối tắt **Cổng nhân viên** / **Lịch của tôi** trong menu tài khoản.
- **Kết quả tìm kiếm và thông báo** chỉ trả về những nội dung mà tài khoản của bạn được phép xem trên máy chủ.
- **Quyền riêng tư cá nhân**: trong **Hồ sơ cá nhân → Thông tin**, bạn tự chọn **Công khai với đồng nghiệp** hoặc **Riêng tư** cho từng mục Điện thoại, Email, Ngày sinh (nếu không bị quản trị khóa).

## Khi gặp trục trặc

- **“Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.”**: kiểm tra xem đã gõ đủ hai ô chưa và tắt phím `Caps Lock` nếu gõ nhầm.
- **Thông báo sai mật khẩu, bị từ chối hoặc tài khoản bị khóa**: nhập lại cẩn thận; nếu vẫn không vào được, dùng **Quên mật khẩu?** (khi đã bật email) hoặc liên hệ quản trị hệ thống.
- **Màn hình yêu cầu “Đổi mật khẩu lần đầu” dù bạn đang gõ địa chỉ trang khác**: tài khoản còn dùng mật khẩu tạm nên hệ thống giữ lại ở bước đổi mật khẩu cho tới khi đổi xong.
- **Màn hình yêu cầu “Bật xác thực hai lớp” không thoát được**: vai trò của bạn bắt buộc phải bật 2FA. Hãy hoàn tất quét mã QR, xác nhận mã 6 số và bấm **Tôi đã lưu các mã này**.
- **“Mã xác thực không đúng hoặc đã hết hạn.”**: kiểm tra giờ trên điện thoại có đang đặt tự động hay không (lệch giờ sẽ làm sai mã 6 số), rồi nhập mã mới nhất; nếu mất điện thoại, dùng mã dự phòng hoặc báo quản trị hệ thống.
- **Chỉ còn ≤ 3 mã dự phòng**: vào **Hồ sơ cá nhân → Bảo mật & đăng nhập → Tạo mã dự phòng mới** để lưu bộ mã mới.
- **Trạng thái trên thanh trên cùng báo “Mất kết nối, đang thử lại”**: kết nối mạng nội bộ vừa gián đoạn; hệ thống sẽ tự nối lại. Nếu kéo dài, thử tải lại trang.
- **Hệ thống báo “Dữ liệu hệ thống vừa được phục hồi, đang tải lại…”**: quản trị vừa khôi phục dữ liệu; đợi vài giây để trang tự tải lại rồi tiếp tục làm việc.
- **Không thấy nút ảnh/thông tin để tự sửa ở Hồ sơ cá nhân**: thông báo **“Quản trị đã khóa tự sửa. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.”** — gửi yêu cầu để Phòng HCTH điều chỉnh.
- **Không thấy mục “Thông báo qua email”**: hệ thống chưa cấu hình máy chủ gửi thư; liên hệ quản trị hệ thống khi cần bật.
- **Cảnh báo “Chế độ xem mẫu phi-PII” ở đầu màn hình**: bạn đang mở liên kết có `?preview=sample`, mọi số liệu chỉ là mẫu giả lập. Bỏ phần `?preview=sample` trên thanh địa chỉ và đăng nhập lại để làm việc với dữ liệu thật.
