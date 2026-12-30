# Ghi chú bộ mockup mặt phẳng điều khiển đa cơ quan (A3–A6)

> **Nhánh:** `thiet-ke/lark-con-lai`  
> **Phong cách chung:** tệp HTML/CSS/JS tĩnh tự chứa, không gọi mạng, không nhúng phông ngoài, theo
> design tokens tại [tokens.css](../lark/tokens.css). Tất cả dữ liệu đều là minh họa rõ ràng
> (*Cơ quan Thử Nghiệm A/B/C/D*, *Nguyễn Văn A*, `*.example.vn`).  
> **Liên kết màn hình A2 đã có sẵn:** [cau-hinh-phan-he-co-quan.html](../../../mockups/cau-hinh-phan-he-co-quan.html)
> (hai khóa `org.apps_use_allow` và `org.apps_use_block`, rỗng = cho hết, chặn thắng cho phép).

---

## 1. Danh bạ cơ quan (A4) — `mockups/danh-ba-co-quan.html`

- **Phục vụ việc nào:** **A4 — Mặt phẳng điều khiển** (màn hình đầu tiên admin tổng nhìn thấy sau
  khi mở mặt phẳng). Hiển thị tên cơ quan, mã, tên miền, số người dùng (minh họa), số phân hệ đang
  bật trên tổng **29**, admin cơ quan, trạng thái (*Đang hoạt động / Tạm khóa / Đang khởi tạo*), và
  nút **Vào cơ quan** mở ngăn chỉ chứa metadata quản trị cùng hai khóa `org.apps_use_allow` và
  `org.apps_use_block`.
- **Giả định đang ghi rõ trên màn hình:** admin tổng **chỉ quản lý**, không đọc dữ liệu nghiệp vụ
  bên trong từng cơ quan.
- **Chờ HCTH quyết:**
  1. Xác nhận admin tổng **chỉ quản lý** hay có cần màn hình báo cáo tổng hợp đọc chéo nhiều CSDL
     cơ quan (xem [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md)).
  2. Thống nhất chính sách khi **Tạm khóa** một cơ quan: chỉ chặn đăng nhập mới hay cắt luôn các
     phiên/webhook/mã API đang chạy.
  3. Chốt xem ngăn quản trị có cần hiển thị thêm dung lượng CSDL / sao lưu gần nhất của từng cơ quan
     hay không.

---

## 2. Tạo cơ quan mới (A6) — `mockups/tao-co-quan-moi.html`

- **Phục vụ việc nào:** **A6 — Quy trình tạo cơ quan mới** theo 5 bước:
  1. Thông tin cơ quan (tên, mã, tên miền dự kiến, tên viết tắt, ghi chú);
  2. Chọn phân hệ bật trong **29 phân hệ** (mã lấy từ
     [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):58–86), lưu vào hai khóa
     `org.apps_use_allow` và `org.apps_use_block` (rỗng = cho hết, chặn thắng cho phép);
  3. Tạo admin đầu tiên — **chỉ có ô email và nút "Gửi liên kết đặt mật khẩu"**, tuyệt đối không có
     ô mật khẩu hay mật khẩu sinh sẵn;
  4. Gieo danh mục ban đầu (địa bàn, phòng ban, chức danh — minh họa, có thể bỏ chọn để tự nhập sau);
  5. Xác nhận toàn bộ và xem trước cấu hình JSON trước khi khởi tạo.
- **Giả định đang ghi rõ trên màn hình:** admin tổng chỉ khởi tạo CSDL riêng, đặt hai khóa phân hệ
  và gửi lời mời email; không đọc dữ liệu bên trong cơ quan sau khi tạo.
- **Chờ HCTH quyết:**
  1. Khi tạo cơ quan mới chưa có SMTP cấu hình sẵn thì xử lý bước gửi liên kết đặt mật khẩu như thế
     nào (xếp hàng đợi chờ cấu hình thư hay sinh liên kết kích hoạt thủ công ở bước khác).
  2. Thời hạn hiệu lực của liên kết đặt mật khẩu admin đầu tiên và số lần được phép gửi lại.
  3. Bộ danh mục mẫu mặc định (địa bàn, phòng ban, chức danh) có tách thành nhiều gói mẫu theo loại
     cơ quan (sở/ban/phường/đơn vị sự nghiệp) hay chỉ một mẫu trống chung.

---

## 3. Cây vai trò phân cấp (A3) — `mockups/cay-vai-tro-phan-cap.html`

- **Phục vụ việc nào:** **A3 — Vai trò quản trị phân cấp** (`parent_role_id`, quyền chia tiếp vai
  trò con, và `management_scope` theo phòng/đơn vị). Cây thể hiện rõ quan hệ cha → con → cháu; khi
  chọn vai trò con, các phòng/đơn vị nằm ngoài phạm vi của vai trò cha bị **khóa cứng** và gắn nhãn
  *"Ngoài phạm vi cha — bị khóa"*. Có nút **Thử cấp vượt phạm vi cha** để kiểm chứng thông báo chặn,
  và khi thu hẹp phạm vi ở cha thì phạm vi ở các vai trò con tự thu hẹp theo
  (`phạm_vi(con) ⊆ phạm_vi(cha)`).
- **Chờ HCTH quyết:**
  1. Giới hạn độ sâu tối đa của cây vai trò (2 tầng hay nhiều tầng tùy ý).
  2. Khi thu hẹp phạm vi của vai trò cha: **tự động thu hẹp** phạm vi con (như mockup đang mô phỏng)
     hay **chặn sửa cha** cho đến khi quản trị tự gỡ ở các vai trò con trước.
  3. Ngoài phạm vi theo **phòng/đơn vị**, có cần thêm phạm vi theo **địa bàn** hoặc **nhóm ứng dụng**
     ngay ở đợt A3 hay để đợt sau.

---

## 4. Tên miền → cơ quan (A5) — `mockups/ten-mien-co-quan.html`

- **Phục vụ việc nào:** **A5 — Bộ định tuyến theo tên miền** (bảng ánh xạ `Host` → cơ quan / CSDL
  riêng). Thể hiện cả tên miền chính, tên miền phụ, trạng thái (*Hoạt động / Tạm khóa / Chờ xác
  minh*), kèm ô mô phỏng kiểm tra trực tiếp cho thấy **tên miền lạ bị từ chối HTTP 404 và tuyệt đối
  không rơi về cơ quan mặc định**.
- **Giả định đang ghi rõ trên màn hình:** admin tổng chỉ quản lý bảng ánh xạ tên miền ở mặt phẳng
  điều khiển, không đọc dữ liệu nghiệp vụ trong từng CSDL cơ quan.
- **Chờ HCTH quyết:**
  1. Chính sách cho tên miền **chờ xác minh DNS** và tên miền **cũ khi đổi tên miền** (chuyển hướng
     301 hay khóa hẳn).
  2. Môi trường phát triển/nội bộ dùng `localhost` có cho phép ngoại lệ rõ ràng qua cấu hình môi
     trường hay vẫn bắt buộc khai báo trong bảng ánh xạ.
  3. Có cho phép **một cơ quan gắn nhiều tên miền phụ** (như `vanphong-a.example.vn` trong mockup)
     hay chỉ đúng một tên miền chính duy nhất.
