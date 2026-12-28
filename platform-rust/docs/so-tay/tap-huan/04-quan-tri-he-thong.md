# Giáo án tập huấn: Quản trị hệ thống

> **Mã tài liệu:** `TH-04`
> **Đối tượng:** Quản trị viên hệ thống và cán bộ phụ trách từng mảng quản trị (tài khoản, tổ chức, phân quyền, cấu hình, sao lưu, tự động hóa, nhật ký)
> **Thời lượng:** **120 phút**
> **Hình thức:** Đào tạo chuyên sâu tại phòng làm việc IT/Hành chính (tối đa 8 người/lớp), mỗi người 1 máy tính thao tác trên môi trường thử nghiệm riêng
> **Nguyên tắc dữ liệu:** Tuyệt đối **không** thử **Phục hồi** sao lưu, **Gộp** đơn vị hay **Bàn giao** trên hệ thống vận hành thật. Không đọc/dán dữ liệu từ 5 phân hệ nhạy cảm (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`).

---

## 1. Mục tiêu buổi học

Sau 120 phút, đội ngũ quản trị vận hành an toàn toàn bộ 17 thẻ của `/admin` và phân hệ `/automation`:

1. Quản lý vòng đời tài khoản (tạo mới, nhập CSV, khóa, **Đặt lại mật khẩu** / **Đặt lại 2 lớp**, **Mời khách**), **Phòng ban & chức danh**, **Vai trò & quyền**, **Nhóm người dùng**.
2. Cấu hình đúng các khối **lưu riêng** trong thẻ **Cấu hình**, thiết lập **Email (SMTP)**, **Ngày lễ**, **Mã API** và **Webhook**.
3. Thực hiện đúng quy trình **Sao lưu – Phục hồi** (tải CSDL an toàn, gõ xác nhận `PHUC HOI`) và **Bàn giao** khi cán bộ nghỉ/chuyển việc.
4. Dựng, **Chạy thử**, đọc **Nhật ký thực thi** và xử lý lỗi trong phân hệ **Tự động hóa** (`/automation`).
5. Rà soát định kỳ **Sử dụng**, **Nhật ký**, **Thao tác nhạy cảm**, **Đăng nhập** và thu hồi **Phiên** bất thường.

---

## 2. Chuẩn bị

### 2.1. Giảng viên
- Môi trường thử nghiệm riêng (đã tách khỏi dữ liệu vận hành), có sẵn 1 bản sao lưu thử và 1 tệp `mau-tai-khoan.csv` chứa 3 tài khoản giả (`nv_mau_1..3`).
- Quyền quản trị toàn quyền cho giảng viên để minh họa các nút chỉ quản trị tối cao mới thấy.
- Bảng phân vai dự kiến cho **93 cán bộ** (chỉ ghi số lượng và mã vai trò, không ghi thông tin cá nhân).

### 2.2. Học viên
- Tài khoản thử có quyền quản trị trên môi trường tập huấn (đã bật 2FA).
- Chuẩn bị sẵn 1 ứng dụng xác thực 2FA trên điện thoại để kiểm thử tình huống **Đặt lại 2 lớp**.

---

## 3. Nội dung theo mốc thời gian (120 phút)

### Phút 00–25 · Tài khoản, Tổ chức & Phân quyền (`/admin`) (25 phút)
- **Giảng gì:** Nguyên tắc chỉ thấy đúng thẻ theo quyền; phân biệt 3 loại tài khoản (**Viên chức, người lao động**, **Khách**, **Tài khoản dịch vụ**); cơ chế thừa hưởng quyền từ **Nhóm người dùng**; rủi ro **không hoàn tác** của **Gộp** đơn vị.
- **Cho học viên bấm gì:**
  1. Thẻ **Tài khoản** → **Tạo tài khoản** thử (`nv_tap_huan`), kiểm tra bắt buộc chọn **Nhóm đánh giá (QĐ 09)** với viên chức/người lao động.
  2. Mở chi tiết tài khoản vừa tạo → bấm **Đặt lại mật khẩu** → lưu ý hộp mật khẩu tạm **chỉ hiện 1 lần**.
  3. Thử **Nhập từ tệp** bằng `mau-tai-khoan.csv` (kiểm tra màn hình đếm dòng hợp lệ).
  4. Thẻ **Phòng ban & chức danh** → xem cách kéo thả đổi đơn vị cấp trên (không bấm **Gộp** lên phòng đang dùng).
  5. Thẻ **Vai trò & quyền** → chuyển đổi **Theo vai trò** và **Lưới quyền × vai trò**; mở **Nhóm người dùng** xem mục **Vai trò hệ thống thành viên được thừa hưởng**.
- **Lỗi hay gặp:**
  - *Quên không khóa ô **Tên đăng nhập \*** khi sửa tài khoản:* nhắc học viên kiểm tra kỹ vì giao diện hiện chưa khóa ô này.
  - *Bỏ trống mật khẩu khởi tạo nhưng máy chủ chưa đặt mật khẩu mặc định:* hướng dẫn tự nhập mật khẩu hoặc báo kỹ thuật.
  - *Đóng nhầm hộp mật khẩu tạm:* phải bấm **Đặt lại mật khẩu** lại từ đầu.

### Phút 25–48 · Cấu hình, Mật khẩu, Giới hạn IP, Email, Ngày lễ (23 phút)
- **Giảng gì:** Điểm hay nhầm nhất ở thẻ **Cấu hình** là **4 khối lưu chung** bằng nút **Lưu cấu hình** cuối trang vs **3 khối lưu riêng** (**Chính sách mật khẩu** → **Lưu chính sách**, **Giới hạn truy cập theo địa chỉ mạng** → **Lưu giới hạn**, **Biểu trưng đơn vị**); cách kiểm tra SMTP và xử lý cảnh báo địa chỉ mạng nội bộ sau proxy/đường hầm.
- **Cho học viên bấm gì:**
  1. Thẻ **Cấu hình** → tìm đủ 3 nút lưu riêng và phân biệt với nút **Lưu cấu hình**.
  2. Rà mục **Vai trò bắt buộc xác thực hai lớp** trong khối **Bảo mật và hồ sơ**.
  3. Thẻ **Email** → xem trạng thái (**Chưa cấu hình...** / **Chế độ kiểm thử**), nút **Gửi thử** và **Gửi lại thư lỗi**.
  4. Thẻ **Ngày lễ** → lọc năm, xem **Khai báo hàng loạt** (`ngày; tên; buổi; loại`) và **Sao chép sang năm khác** (chỉ cho ngày dương lịch cố định).
- **Lỗi hay gặp:**
  - *Sửa **Chính sách mật khẩu** rồi bấm **Lưu cấu hình** ở cuối trang:* thay đổi **không** được lưu! Nhấn mạnh phải bấm **Lưu chính sách** ngay trong khối đó.
  - *Lưu dải IP quá hẹp khiến tự khóa ngoài hệ thống:* nhắc kiểm tra cảnh báo proxy/đường hầm trước khi bấm **Lưu giới hạn**.

### Phút 48–66 · Mã API, Webhook, Mời khách, Sao lưu & Bàn giao (18 phút)
- **Giảng gì:** Nguyên tắc **chỉ hiện 1 lần** cho mật khẩu tạm, **Mã API**, **Khóa ký webhook**, **Liên kết mời khách**; cảnh báo bảo mật khi bấm **Tải CSDL**; thao tác **không hoàn tác** của **Bàn giao** và **Phục hồi**.
- **Cho học viên bấm gì:**
  1. Thẻ **Mã API** → xem nút **Thêm tài khoản dịch vụ**, **Tài liệu API** và **Tạo mã** (chọn phạm vi **Chỉ đọc** / **Đọc và ghi**).
  2. Thẻ **Webhook** → xem lịch sử gửi, nút **Gửi thử**, **Đổi khóa ký**.
  3. Thẻ **Mời khách** → tạo thử 1 liên kết mời giới hạn phân hệ và ngày hết hạn → bấm **Thu hồi** ngay sau khi thử.
  4. Thẻ **Sao lưu** → bấm **Tạo bản sao lưu** (ghi chú *“Tập huấn”*) → chỉ cho học viên thấy ô yêu cầu gõ `PHUC HOI` (không bấm phục hồi thật).
  5. Thẻ **Bàn giao** → chọn 2 tài khoản giả → bấm **Xem trước** → kiểm tra khối **Phân hệ hỗ trợ bàn giao** (chỉ đọc, không bấm **Thực hiện bàn giao**).
- **Lỗi hay gặp:**
  - *Phải chuyển tay các phân hệ không hỗ trợ bàn giao tự động:* nhắc luôn đọc bảng **Phân hệ hỗ trợ bàn giao** trước khi vô hiệu hóa tài khoản.

### Phút 66–95 · Tự động hóa (`/automation`) (29 phút)
- **Giảng gì:** Quy tắc bảo mật lõi: luật luôn chạy dưới **danh nghĩa và quyền của người lưu luật gần nhất**; giới hạn chống vòng lặp tối đa **3 cấp**; phân biệt **Chạy thử → Đánh giá** (không làm thật) và **Chạy thật với dữ liệu này** (bỏ qua điều kiện, làm thật ngay); lưu ý hiện trạng cầu nối sự kiện `onAny`, hành động `workflow` và webhook `https://`.
- **Cho học viên bấm gì:**
  1. Mở `/automation` → kiểm tra xem có dải cảnh báo **“Cầu nối sự kiện đang tắt...”** hay không.
  2. Sang thẻ **Mẫu luật dựng sẵn** → bấm **Dùng mẫu này** cho 1 mẫu đơn giản (ví dụ tạo thông báo khi đề xuất được duyệt).
  3. Xem khối **Khi**, **Và** (tối đa 10 nhóm × 20 điều kiện), **Thì** (tối đa 10 hành động). Mở mục gập **Biến dùng trong tiêu đề, nội dung**.
  4. Bấm **Chạy thử** → bấm **Đánh giá** để kiểm tra khớp **Đúng** / **Sai** và **Xem trước hành động**.
  5. Lưu luật ở trạng thái **tắt** (để không bắn thông báo rác).
  6. Sang thẻ **Nhật ký thực thi** → lọc **Lỗi** / **Lỗi một phần** → mở chi tiết xem kết quả từng bước và vị trí nút **Chạy lại bước này** / **Chạy lại hành động lỗi**.
- **Lỗi hay gặp:**
  - *Sửa luật của người khác rồi bấm **Lưu luật**:* danh nghĩa chạy tự chuyển sang tài khoản người vừa lưu.
  - *Cảnh báo đỏ người lưu cũ mất quyền:* phải mở **Sửa luật**, kiểm tra hành động rồi lưu lại để tiếp quản.
  - *Lỗi khi chạy thử hành động **Thao tác phiếu quy trình** hoặc webhook HTTPS:* nhắc đây là giới hạn đã biết trên bản Rust.

### Phút 95–107 · Giám sát định kỳ: Sử dụng, Nhật ký, Bảo mật, Phiên (12 phút)
- **Giảng gì:** Lịch kiểm tra hằng tuần/hằng tháng: tài khoản lâu ngày không đăng nhập ở **Sử dụng**, rà **Bị từ chối (403)** ở **Thao tác nhạy cảm**, kiểm tra IP lạ ở **Đăng nhập** và **Thu hồi** phiên bất thường ở **Phiên**.
- **Cho học viên bấm gì:**
  1. Thẻ **Sử dụng** → bấm **Xem** → kiểm tra nút **Xuất Excel** và **Vô hiệu các tài khoản đã chọn**.
  2. Thẻ **Thao tác nhạy cảm** → lọc kết quả **Bị từ chối (403)**.
  3. Thẻ **Phiên** → tìm dòng có nhãn **Phiên hiện tại** (tránh thu hồi nhầm chính mình).
- **Lỗi hay gặp:**
  - *Thu hồi nhầm phiên hiện tại:* nhắc kiểm tra nhãn **Phiên hiện tại** trước khi bấm **Thu hồi**.

### Phút 107–115 · Bài thực hành tổng hợp (8 phút)
Thực hiện 4 tình huống ngắn bên dưới trên môi trường tập huấn.

### Phút 115–120 · Kiểm tra nhanh & tổng kết (5 phút)
Chấm 5 câu kiểm tra, công bố đáp án và nhắc quy trình sao lưu/bàn giao định kỳ.

---

## 4. Bài thực hành (tình huống Ban QLDA)

1. **Tình huống 1 — Tiếp nhận 3 cán bộ mới vào tổ chức:**
   - Dùng `mau-tai-khoan.csv` trong thẻ **Tài khoản → Nhập từ tệp**, gán đúng phòng ban và **Nhóm đánh giá (QĐ 09)**, kiểm tra cờ bắt buộc đổi mật khẩu lần đầu.
2. **Tình huống 2 — Cấp tài khoản khách cho đơn vị tư vấn:**
   - Vào **Mời khách**, tạo liên kết chỉ mở các phân hệ được phép, đặt hạn liên kết và hạn tài khoản, sau đó thực hành **Thu hồi** ngay.
3. **Tình huống 3 — Chuẩn bị bàn giao khi cán bộ chuyển công tác:**
   - Mở **Bàn giao**, chọn 2 tài khoản giả, bấm **Xem trước**, liệt kê những phân hệ hỗ trợ bàn giao tự động và những mục cần nhắc làm tay trong **Nhật ký bàn giao**.
4. **Tình huống 4 — Dựng và kiểm thử luật tự động an toàn:**
   - Tạo 1 luật từ thẻ **Mẫu luật dựng sẵn** ở trạng thái **tắt**, mở **Chạy thử → Đánh giá** với dữ liệu JSON mẫu (chỉnh thử một điều kiện để thấy kết quả **Sai**), kiểm tra không phát sinh lỗi cú pháp.

---

## 5. Câu hỏi kiểm tra (có đáp án)

1. **Trong thẻ “Cấu hình” của `/admin`, hai khối bảo mật nào KHÔNG được lưu khi bấm nút “Lưu cấu hình” ở cuối trang?**
   - **Đáp án:** **Chính sách mật khẩu** (dùng **Lưu chính sách**) và **Giới hạn truy cập theo địa chỉ mạng** (dùng **Lưu giới hạn**).
2. **Những giá trị bảo mật nào trong `/admin` chỉ hiển thị đúng 1 lần khi tạo/cấp mới?**
   - **Đáp án:** Mật khẩu tạm (từ **Đặt lại mật khẩu**), **Mã API**, **Khóa ký webhook** và **Liên kết mời khách**.
3. **Để xác nhận thao tác “Phục hồi” từ một bản sao lưu trong `/admin?tab=backups`, quản trị viên phải gõ chính xác chuỗi gì?**
   - **Đáp án:** `PHUC HOI`.
4. **Trong phân hệ Tự động hóa, luật luôn chạy theo quyền hạn của tài khoản nào?**
   - **Đáp án:** Theo quyền của **người lưu luật gần nhất** (giới hạn chống vòng lặp tối đa **3 cấp**).
5. **Thao tác “Chạy thật với dữ liệu này” khác gì so với nút “Đánh giá” trong hộp thoại Chạy thử?**
   - **Đáp án:** **Đánh giá** chỉ kiểm tra điều kiện và xem trước (không làm thật); **Chạy thật** **bỏ qua điều kiện** và thực thi hành động ngay với dữ liệu nhập vào.

---

## 6. Tài liệu phát tay

- [admin.md](../admin.md) — Quản trị hệ thống (đủ 17 thẻ).
- [automation.md](../automation.md) — Tự động hóa.
- [00-BAT-DAU.md](../00-BAT-DAU.md) — Đăng nhập, 2FA, mật khẩu tạm (để hỗ trợ người dùng khi hỏi).
- [automation-flow-builder.md](../../lark/automation-flow-builder.md) — Định hướng nâng cấp Trình dựng luồng tự động hóa (tham khảo nội bộ đội kỹ thuật).
