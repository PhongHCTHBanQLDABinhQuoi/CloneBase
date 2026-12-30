# Sổ tay quản trị cơ quan — từ trắng tới vận hành

> Cập nhật **30/12/2026**. Viết cho **người quản trị cơ quan** (không phải lập trình viên).  
> **Nguyên tắc trung thực:** bước nào phần mềm **chưa có màn hình** hoặc **còn phải nhờ kỹ thuật làm
> tay** thì ghi thẳng là *chưa làm được*, không viết như thể đã có nút bấm.  
> **Căn cứ:** [DUONG-DI-CO-QUAN-MOI.md](../giao-dien/DUONG-DI-CO-QUAN-MOI.md),
> [A5-BA-CACH-DINH-TUYEN.md](../giao-dien/A5-BA-CACH-DINH-TUYEN.md) (đã có lệnh dòng lệnh
> `dinh-tuyen`), và [admin.md](../giao-dien/admin.md).

---

## Cách đọc bảng trạng thái

- **Tự làm được trên giao diện:** mở `/admin` trong trình duyệt và làm xong.
- **Nhờ kỹ thuật (lệnh / tệp):** chưa có giao diện quản trị; kỹ thuật chạy lệnh dòng lệnh.
- **Chưa làm được:** tính năng chưa có trong phần mềm hiện nay.

---

## Bước 1–3. Mở cơ quan mới, CSDL riêng và gắn tên miền

| Việc | Tình trạng | Người quản trị / kỹ thuật làm gì | **Hỏng thì nhận ra bằng dấu hiệu gì?** |
|---|---|---|---|
| **1. Tạo hồ sơ cơ quan** | **Chưa có giao diện** *(mới có mockup)* | Chưa có màn hình quản trị danh bạ cơ quan. Kỹ thuật đăng ký qua công cụ dòng lệnh `dinh-tuyen.exe them ...` (`CONTROL_DB`). | Gõ tên miền vào trình duyệt nhận lỗi **`421` (không nhận diện được cơ quan)** — không tự rơi sang cơ quan khác. |
| **2. Dựng CSDL riêng cho cơ quan** | **Nhờ kỹ thuật** *(chưa làm được trên UI)* | Kỹ thuật tạo thư mục riêng chứa `app.db` (bộ định tuyến từ chối thư mục trống chưa có `app.db` và từ chối hai cơ quan dùng chung/lồng thư mục). | Lệnh `dinh-tuyen them` báo từ chối khởi tạo; hoặc hai cơ quan khai trùng đường dẫn tệp dữ liệu. |
| **3. Trỏ tên miền & HTTPS (TLS)** | **Chờ hạ tầng ngoài + kỹ thuật** | Bộ định tuyến `dinh-tuyen` không tự cấp TLS. Hạ tầng mạng trỏ DNS + đặt HTTPS ở lớp trước rồi bật `TRUST_PROXY=true`. | Trình duyệt cảnh báo **chứng chỉ không hợp lệ**; mở địa chỉ lạ trả mã **`421`**; hoặc tệp sao lưu/liên kết sinh ra sai `http://` thay vì `https://`. |

*(Lưu ý kiến trúc: hệ thống hiện chọn **Cách A — mỗi cơ quan một tiến trình riêng** để hệ điều hành tự
cách ly dữ liệu, sao lưu và tệp tải lên.)*

---

## Bước 4. Bật / tắt phân hệ được phép dùng

- **Tình trạng:** **Chưa có giao diện bật/tắt theo từng cơ quan** *(mới có mockup A2)*. Hiện kỹ thuật
  bật phân hệ qua biến môi trường `PORTED_MODULES`, `PORTED_CORE` khi chạy `dinh-tuyen`.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Người dùng báo **"mất menu"** hoặc không mở được một phân hệ mới dù cơ quan đã thống nhất dùng →
    thường do `PORTED_MODULES` để trống hoặc thiếu mã phân hệ.
  - Ngược lại, thấy phân hệ cơ quan không dùng vẫn hiện trên thanh bên → do chưa có màn hình chặn
    theo từng cơ quan (việc đang chờ hoàn thiện).

---

## Bước 5. Cấu hình thư điện tử (SMTP)

- **Làm ở đâu:** **Quản trị hệ thống → thẻ Email** (`/admin?tab=mail`). *(Lưu ý: thao tác **Lưu** và
  **Gửi thử** hiện vẫn chạy qua tiến trình Node kèm theo — chưa chạy được nếu tắt hẳn Node.)*
- **Bấm gì:**
  1. Nhập **Máy chủ SMTP**, **Cổng** (`465` cho TLS hoặc `587` cho STARTTLS), **Tài khoản**, **Mật khẩu**,
     **Địa chỉ người gửi**, **Tên người gửi**, và **Địa chỉ truy cập hệ thống** (`https://...`).
  2. Bấm **Lưu cấu hình thư**. *(Để trống ô mật khẩu = giữ mật khẩu cũ; không bao giờ hiện lại mật khẩu.)*
  3. Nhập email của bạn và bấm **Gửi thư thử**.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Đầu trang hiện huy hiệu **"Chưa cấu hình, hệ thống chưa gửi email"** → chưa nhập đủ máy chủ SMTP hoặc địa chỉ người gửi.
  - Hiện dải **"Chế độ kiểm thử: thư ghi ra tệp, không gửi thật"** → thư **không** ra tới hộp thư người dùng, chỉ ghi ra tệp `.eml` trên máy chủ (`MAIL_TRANSPORT=file`).
  - Mục **Hàng đợi** tăng số **thư lỗi** và hiện dòng **lỗi gần nhất** (thường do sai mật khẩu SMTP, sai cổng `465/587`, hoặc tường lửa chặn gửi ra ngoài). Sau khi sửa, bấm **Gửi lại thư lỗi**.
  - Nút Lưu / Gửi thử báo lỗi kết nối dịch vụ → kiểm tra tiến trình Node có đang chạy cùng không.

---

## Bước 6. Tài khoản quản trị đầu tiên của cơ quan

- **Tình trạng:** **Chưa làm được qua giao diện mời tự động** *(quy trình gửi liên kết kích hoạt từ mặt
  phẳng điều khiển mới có mockup A6)*. Bên trong một cơ quan đã chạy, quản trị tạo thêm tài khoản tại
  **Quản trị hệ thống → Tài khoản & Nhân sự** (`/admin?tab=users`).
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Người dùng mới báo không nhận được email kích hoạt → kiểm tra Bước 5 (SMTP có ở chế độ *kiểm thử ghi tệp* hay chưa cấu hình không).
  - Bấm quên mật khẩu không có tác dụng → hệ thống đang tắt gửi email.

---

## Bước 7. Nhận diện đơn vị, biểu trưng (logo) & giờ làm việc

- **Làm ở đâu:** **Quản trị hệ thống → Cấu hình** (`/admin?tab=settings`). *(Lưu ý: lưu cấu hình và
  tải/xóa logo hiện vẫn đi qua tiến trình Node.)*
- **Bấm gì:**
  1. Điền **Tên đơn vị**, **Tên viết tắt**, **Cơ quan chủ quản**, **Tên hệ thống**, **Mã số thuế**,
     **Địa chỉ**, **Điện thoại**, **Email**, và chọn **Giám đốc**.
  2. Điền **Thời gian làm việc** (sáng, chiều, có làm thứ Bảy không) theo dạng `HH:MM`.
  3. Tại mục **Biểu trưng**, tải ảnh vuông JPG/PNG/WebP **≤ 1 MB** (nên 320×320 px), rồi bấm **Lưu**.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Văn bản/email in ra vẫn mang **tên đơn vị mặc định cũ** → chưa bấm Lưu hoặc chưa sửa đúng các ô *Tên đơn vị / Tên viết tắt / Cơ quan chủ quản*.
  - Tải logo xong **thanh trên cùng chưa đổi ảnh ngay** → tải lại trang (F5); ảnh quá 1 MB hoặc không phải JPG/PNG/WebP sẽ bị từ chối.
  - Báo lỗi giờ làm việc → gõ sai định dạng `HH:MM` (ví dụ thiếu số 0 ở `8:00` thay vì `08:00`).

---

## Bước 8. Dựng sơ đồ phòng ban & chức danh

- **Làm ở đâu:** **Quản trị hệ thống → Phòng ban & chức danh** (`/admin?tab=org`).
- **Bấm gì:**
  1. Tạo phòng ban từ cấp cao xuống thấp; **bắt buộc điền đủ 3 người**: *Trưởng/Phụ trách*, *Phó phòng*,
     *Lãnh đạo phụ trách* (đây là dữ liệu chạy luồng duyệt, không phải trang trí).
  2. Tạo danh mục **Chức danh** (cấp bậc `1–9`, `1` là cao nhất; chọn đúng nhóm đánh giá).
- **Chưa làm được:** **chưa có nút nhập hàng loạt phòng ban / chức danh từ tệp CSV** — phải thêm tay
  từng phòng ban và chức danh trước khi làm Bước 10.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Khi gửi đề xuất/phiếu quy trình, bước *"Trưởng phòng"* hoặc *"Lãnh đạo phụ trách"* **không tìm thấy người duyệt** → do phòng ban đang để trống 3 ô người phụ trách ở màn này.
  - Không xóa được phòng ban → phòng còn nhân sự *Đang hoạt động* hoặc còn đơn vị con trực thuộc; hãy chuyển nhân sự đi trước.
  - Không đổi được đơn vị cấp trên → chọn trùng chính nó hoặc đơn vị con của nó (tạo vòng lặp).

---

## Bước 9. Dựng vai trò & ma trận phân quyền

- **Làm ở đâu:** **Quản trị hệ thống → Vai trò & Phân quyền** (`/admin?tab=roles`, chế độ lưới quyền × vai trò).
- **Bấm gì:** tạo vai trò mới (mã chữ thường không dấu, ví dụ `van_thu`), tick quyền theo từng phân hệ trên lưới, bấm **Lưu phân quyền**.
- **Chưa làm được:** **vai trò quản trị phân cấp cha–con theo từng phòng/đơn vị** mới chỉ có thiết kế
  và mockup A3; hiện vai trò đang phẳng một cấp.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Đã tick thêm quyền nhưng **người dùng vẫn báo thiếu nút** → nhắc người dùng **tải lại trang (F5)** để nhận quyền mới.
  - Không xóa được vai trò → vai trò đó là **vai trò hệ thống** (bị khóa xóa).
  - Bật bắt buộc xác thực 2 lớp cho vai trò của chính mình → lần kế tiếp đăng nhập phải bật ngay mới vào làm việc tiếp được.

---

## Bước 10. Nhập danh bạ người dùng & nhóm công tác

- **Làm ở đâu:** **Quản trị hệ thống → Tài khoản & Nhân sự → Nhập CSV** (`/admin?tab=users`) và thẻ
  **Nhóm người dùng** (`/admin?tab=groups`). *(Nhóm công tác đã hoạt động trọn vẹn ở Rust.)*
- **Bấm gì:**
  1. Dán nội dung CSV/TSV (hoặc chọn tệp) gồm các cột `username, full_name, department, position, manager, title, email, phone, employee_code, job_group, support_kind`.
  2. Tick **Cập nhật tài khoản đã có** nếu cần sửa hàng loạt, bấm nhập và đọc bảng kết quả *tạo mới / cập nhật / bỏ qua / lỗi*.
  3. Tạo thêm **Nhóm người dùng** cho tổ công tác / hội đồng / tiểu ban nếu cần.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Rất nhiều dòng báo lỗi *"không tìm thấy phòng ban / chức danh / quản lý"* → làm ngược thứ tự (chưa tạo phòng ban/chức danh ở Bước 8, hoặc gõ sai mã).
  - Người dùng vẫn thấy thông tin của người đã nghỉ việc ở danh sách mặc định → kiểm tra bộ lọc **Trạng thái = Đang hoạt động**.
  - Lưu nhóm người dùng báo lỗi ngày → kiểm tra **Ngày kết thúc phải sau Ngày bắt đầu**.

---

## Bước 11. Khai ngày nghỉ lễ & chính sách sao lưu

- **Làm ở đâu:** **Quản trị hệ thống → Ngày nghỉ lễ** (`/admin?tab=holidays`) và **Cấu hình → Sao lưu tự động** (`/admin?tab=settings`).
- **Bấm gì:**
  1. Ở **Ngày nghỉ lễ**, dùng **Sao chép sang năm khác** để chép 4 ngày dương lịch cố định (`1/1`, `30/4`, `1/5`, `2/9`).
  2. Dùng **Khai báo nhiều ngày** (tối đa 400 dòng: `ngày; tên; buổi; loại`) để nhập **ngày Tết, Giỗ Tổ, nghỉ bù, làm bù** của năm đó.
  3. Bật **Sao lưu tự động**, đặt giờ chạy và số bản giữ lại (`1–365`).
- **Chưa làm được:** **sao lưu/phục hồi đồng loạt cho nhiều cơ quan** chưa có giao diện; mỗi cơ quan tự sao lưu vào `<thư-mục>/backups` của riêng mình.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Hạn công việc / hạn xử lý đề xuất rơi trúng ngày Tết → do **chưa khai ngày âm lịch/nghỉ bù** của năm mới.
  - Nhập nhầm ngày thường thành ngày nghỉ → soi cột **Thứ (CN…T7)** ngay trên bảng để bắt lỗi lệch ngày.
  - Tệp sao lưu không thấy xuất hiện hoặc nằm sai chỗ → kiểm tra cấu hình `BACKUP_DIR` cũ (bộ `dinh-tuyen` luôn lưu ở `<thư-mục>/backups`).

---

## Bước 12. Đặt khuôn nghiệp vụ trước khi mở cho toàn cơ quan

- **Làm ở đâu:** đi vào từng phân hệ chính cơ quan bật (`tables` tab *Cột / Phân quyền / Biểu mẫu công khai*, `requests` mục *Loại đề xuất*, `workflow` mục *Quản lý và thiết kế quy trình*, `meetings` mục *Phòng họp & Mẫu văn bản*, `booking` mục *Tài nguyên dùng chung*).
- **Chưa làm được:**
  - Nhiều phân hệ khác (`assets`, `tasks`, `goals`, `drive`, `news`, `chat`, `delegation`, `dashboard`, `automation`, `portal`, `docs-esign`) **chưa có trang cấu hình khuôn cấp cơ quan** (hiện mới có 14 mockup thiết kế).
  - Giao diện đặt **quyền cấp dòng / cấp cột** cho Bảng dữ liệu (`tables`) chưa có (dù backend đã chạy).
  - Nút **"Nạp bộ mẫu chuẩn"** của quy trình hiện còn mang mẫu của cơ quan đầu tiên — phải tự sửa tên, phòng ban và bước duyệt cho hợp cơ quan mình.
- **Hỏng thì nhận ra bằng dấu hiệu gì:**
  - Phiếu quy trình / mẫu văn bản hiện sai phòng phụ trách → do còn giữ nguyên mẫu nạp sẵn chưa chỉnh lại.
  - Người dùng chỉ định được vào một bảng nhưng vẫn thấy cột/dòng không mong muốn → quản trị chưa có UI `row-rules`/`options.acl`, cần nhờ kỹ thuật cấu hình tạm qua API bảng cho tới khi UI ra mắt.

---

## Danh mục kiểm nhanh trước khi bàn giao cơ quan mới

- [ ] Gõ tên miền cơ quan vào trình duyệt mở đúng cơ quan, có ổ khóa HTTPS.
- [ ] Gõ một tên miền lạ bất kỳ nhận mã **`421`** (không rơi vào cơ quan này).
- [ ] Đã **Gửi thư thử** thành công tới hộp thư thật (không còn huy hiệu *chế độ kiểm thử ghi tệp*).
- [ ] Đã đổi tên đơn vị, tên viết tắt, cơ quan chủ quản và logo (tải lại trang thấy đúng).
- [ ] Mọi phòng ban đều đã gắn **Trưởng/Phụ trách** và **Lãnh đạo phụ trách**.
- [ ] Đã khai đủ ngày lễ **âm lịch + làm bù** của năm hiện tại.
- [ ] Đã bật sao lưu tự động và thấy bản sao lưu đầu tiên nằm đúng thư mục `<thư-mục>/backups`.
