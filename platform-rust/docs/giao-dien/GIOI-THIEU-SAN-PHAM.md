# Giới thiệu sản phẩm — CloneBase (nền tảng quản trị – điều hành cho cơ quan)

> Cập nhật **30/12/2026**. Tài liệu dành cho **một cơ quan đang cân nhắc triển khai**.  
> **Cam kết trung thực:** **không chấm phần trăm** và **không giấu phần thiếu** — mục 4 liệt kê
> thẳng những gì Base/Lark có mà sản phẩm hiện chưa có, cùng những hạn chế vận hành cần biết trước
> khi quyết định.

---

## 1. Sản phẩm làm được gì?

Một bộ **29 phân hệ** gói gọn trong cùng một giao diện tiếng Việt, tự lưu trữ tại hạ tầng của cơ
quan (CSDL SQLite tách riêng cho từng cơ quan):

- **Điều hành & Văn thư:** văn bản đến/đi/nội bộ/sổ cấp số (`docs`), trình ký điện tử nội bộ có mã
  băm SHA-256 & biên bản ký (`esign`), lịch họp có giấy mời/biên bản/kết luận in khổ A4 (`meetings`),
  đặt phòng/xe/thiết bị **tránh trùng hợp nhất** kèm nhật ký km/xăng (`booking`).
- **Quy trình & Dữ liệu:** bảng dữ liệu tùy biến 14 loại cột + công thức + 4 dạng xem + biểu mẫu
  công khai + phân quyền dòng/cột ở backend (`tables`), đề xuất–phê duyệt (`requests`), quy trình nhiều
  bước có tự chuyển bước theo điều kiện (`workflow`), tự động hóa (`automation`).
- **Công việc & Mục tiêu:** quản lý việc/dự án 4 chế độ xem gồm **Gantt có phụ thuộc `FS/SS/FF/SF`
  và xuất Excel** (`tasks`), mục tiêu OKR có KR tự tính theo công việc (`goals`), ủy quyền xử lý thay
  mặt (`delegation`), bảng điều hành (`dashboard`).
- **Tài liệu & Cộng tác:** kho tệp 7 không gian có soạn thảo nội bộ & hạn mức (`drive`), bảng tin +
  **kho tri thức có phiên bản, xác nhận đã đọc & cổng duyệt trước khi đăng** (`news`), trao đổi nội
  bộ có chủ đề & chat nổi (`chat`), cổng cá nhân (`portal`).
- **Tài sản, Đào tạo & Chuyên ngành VN:** tài sản công có kiểm kê, tem QR và chốt hao mòn năm
  (`assets`), đánh giá KPI theo QĐ 09/2026 (`kpi`), đào tạo–bồi dưỡng (`training`), hội nhập–nghỉ việc
  (`onboarding`), quản lý dự án đầu tư xây dựng (`ipm`).
- **Quản trị & cô lập theo cơ quan:** trang `/admin` 15 thẻ (tài khoản, phòng ban, vai trò lưới
  quyền, SMTP, ngày lễ, sao lưu/phục hồi, mã API, webhook, bàn giao, nhật ký), và bộ định tuyến
  **`dinh-tuyen` Cách A** (mỗi cơ quan một tiến trình + thư mục dữ liệu riêng; tên miền lạ bị từ chối
  mã `421`).

---

## 2. Hợp với ai — và KHÔNG hợp với ai?

- **Rất hợp với:** cơ quan hành chính, ban quản lý dự án, đơn vị sự nghiệp công lập quy mô nhỏ–vừa
  tại Việt Nam cần **tự chủ dữ liệu trên máy chủ riêng**, dùng đúng thể thức văn thư/cuộc họp/tài sản
  công VN và muốn gom nhiều việc vào một hệ thống duy nhất.
- **Chưa hợp với:** đơn vị cần ngay ngày đầu một nền tảng *SaaS thuê bao* có máy chủ email tích hợp,
  gọi video họp trực tuyến, AI nội bộ, bảng dữ liệu low-code ngang Lark Base/Bitable, hoặc đăng nhập
  SSO liên thông ngay không cần phát triển thêm.

---

## 3. Cần gì để chạy?

Theo số đo thực tế trong [A5-BA-CACH-DINH-TUYEN.md](A5-BA-CACH-DINH-TUYEN.md) *(đo trên CSDL trống, tải nhẹ — tải thật sẽ cao hơn)*:

- **Máy chủ:** mỗi cơ quan một tiến trình cổng Rust tốn khoảng **~30 MB RAM private** *(nếu chạy
  kèm tiến trình Node cho các tuyến chưa port sang Rust thì cộng thêm khoảng **~130 MB RAM private**
  mỗi cơ quan)*.
- **Hạ tầng ngoài bắt buộc tự chuẩn bị:** tên miền DNS, lớp reverse proxy làm **HTTPS / TLS** đặt
  trước `dinh-tuyen` (bật `TRUST_PROXY=true`), và **máy chủ SMTP thật** nếu muốn gửi email nhắc việc /
  đặt lại mật khẩu.
- **Vận hành ban đầu:** hiện **cần người kỹ thuật** tạo cơ quan bằng công cụ dòng lệnh A6 (`dinh-tuyen tao` — một thao tác, cấp **liên kết đặt mật khẩu một lần**, không ghi mật khẩu ra tệp),
  và định kỳ sao chép thư mục `<thư-mục>/backups/`, `co-quan.env`, `CONTROL_DB` ra ổ khác.

---

## 4. **CHƯA LÀM ĐƯỢC** (nói thẳng trước khi quyết định)

Những thứ Base.vn, Lark, hoặc kỳ vọng SaaS hoàn chỉnh **đã có mà sản phẩm này hiện CHƯA có**:

### A. Hạ tầng đa cơ quan & chạy đơn tiến trình
- **Chưa có giao diện web quản trị danh bạ cơ quan** (admin tổng đang quản bằng dòng lệnh `dinh-tuyen.exe`; đã có mockup `qt-*.html` chỉ siêu dữ liệu và công cụ CLI A6 `35bb66e` tạo cơ quan + liên kết đặt mật khẩu một lần);
  chưa có màn hình tự động tạo cơ quan từ trình duyệt hay sao lưu/nâng cấp đồng loạt N cơ quan.
- **Chưa có bật/tắt phân hệ theo từng cơ quan trên giao diện** và **chưa có vai trò quản trị phân cấp
  cha–con theo phạm vi phòng ban** (mới ở mức mockup).
- **Chưa tắt được hoàn toàn tiến trình Node:** `PUT /api/admin/settings` và `PUT /api/admin/mail`
  đã chuyển sang Rust ngày 31/12 (`a233494`), nhưng **`POST /api/admin/mail/test`**,
  **`POST/DELETE /api/admin/logo`**, và **`POST /api/admin/backups/{name}/restore`** vẫn đi qua Node
  (`KE-HOACH-CHUYEN-DUONG-GHI.md`). *(Riêng đường ghi mật khẩu admin ra tệp bên Node đã đóng nốt ở
  **A7 `b1248f8`**, dùng chung liên kết một lần 24h như Rust.)*
- **Chưa có SSO** (đăng nhập một lần với hệ thống định danh ngoài) và chưa có chính sách mật khẩu
  cấu hình động từ giao diện.

### B. Khoảng cách lớn nhất so với **Lark**
- **`tables` vẫn thua Lark `bitable`:** chưa có giao diện cấu hình quyền dòng/cột (dù backend đã có),
  chưa có liên kết hai chiều (`DuplexLink`), chưa có dạng xem Gantt trong bảng, chưa có nhóm trường,
  chưa có `AutoNumber` + 4 kiểu cột phụ, chưa có `condition_groups[]` lồng nhau, chưa có dashboard
  nhúng ngay trong bảng (`TABLES-BAT-KIP-BITABLE.md`).
- **Không có máy chủ thư điện tử (`mail`), không có gọi video (`vc`), không có biên bản ghi âm tự
  động (`minutes`), không có AI nội bộ (`my_ai_*`)**, không có trình dựng cổng kiểu Workplace Builder.

### C. Khoảng cách so với **Base.vn**
- **Lớp cấu hình mở ở nhiều phân hệ còn mỏng hơn Base:** chưa có trang cấu hình khuôn cấp cơ quan
  cho phần lớn phân hệ ngoài `tables`/`requests`/`workflow` (mới có 14 mockup thiết kế).
- **`assets`:** đóng cứng trạng thái & 6 loại biến động (chưa tự tạo), chưa có kho linh kiện/tồn kho
  theo số lượng, chưa tách danh mục nhà cung cấp/nhãn/trường tùy chỉnh theo từng loại tài sản.
- **`goals`:** chưa có thư viện chỉ số `Metric`/công thức Metric, chưa tách OKR/KPI (`metatype`), chưa
  có liên kết chéo song song với cây cha–con.
- **`booking` & `meetings`:** chưa có thực thể mục đích sử dụng (`purpose`) kèm trường tùy chỉnh,
  chưa có ACL theo phòng cho từng tài nguyên, chưa có 3 kiểu duyệt booking, chưa có nhóm họp mở.
- **`requests` & `workflow`:** chưa có đề xuất tự do (`direct`), chưa có bài đăng cha bọc bình luận
  2 tầng, chưa có lịch làm việc riêng từng nhân viên để tính SLA, chưa có hạn giờ:phút khi chuyển bước.
- **`docs` & `esign`:** chưa có theo dõi vị trí lưu bản cứng (`storage_id`), **chưa tích hợp chữ ký
  số CA chuyên dùng công vụ + con dấu** (hiện là chữ ký điện tử nội bộ, có lưu ý pháp lý rõ ràng).
- **`tasks`, `training`, `onboarding`, `automation`, `chat`:** thiếu trường dạng bảng/công thức trong
  công việc; chưa tách ngân hàng câu hỏi khỏi khóa học; chưa có trường tùy chỉnh/mẫu email riêng cho
  từng quy trình onboarding; chưa có màn tổng hợp *Luồng đang hỏng* & hạn mức tần suất nội bộ ở
  `automation`; chưa có `@all` và đóng kênh riêng ở `chat`/`news`.

---

## 5. Tài liệu đi kèm nên đọc tiếp

- Người quản trị cơ quan: [SO-TAY-QUAN-TRI-CO-QUAN.md](../huong-dan/SO-TAY-QUAN-TRI-CO-QUAN.md)
- Người dùng hằng ngày: [SO-TAY-NGUOI-DUNG.md](../huong-dan/SO-TAY-NGUOI-DUNG.md)
- Người vận hành máy chủ: [SO-TAY-VAN-HANH.md](../huong-dan/SO-TAY-VAN-HANH.md)
- Bản đồ 29 phân hệ: [BAN-DO-SAN-PHAM.md](BAN-DO-SAN-PHAM.md)
