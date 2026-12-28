# Giáo án tập huấn: Cán bộ, viên chức sử dụng hằng ngày

> **Mã tài liệu:** `TH-01`
> **Đối tượng:** Toàn thể cán bộ, viên chức, người lao động (khoảng 93 người theo khảo sát; chia lớp 20–25 người/buổi để hỗ trợ thực hành)
> **Thời lượng:** **90 phút**
> **Hình thức:** Trực tiếp tại phòng họp có máy chiếu, mỗi học viên một máy tính (hoặc điện thoại) thao tác trên tài khoản thử
> **Nguyên tắc dữ liệu:** Mọi thao tác trong lớp dùng dữ liệu giả lập (ví dụ *Nguyễn Văn A*, *Trần Thị B*, *Phòng Kỹ thuật*), không dùng hồ sơ thật hoặc văn bản mật.

---

## 1. Mục tiêu buổi học

Sau 90 phút, học viên tự làm được 5 việc thiết yếu mỗi ngày mà không cần nhờ hỗ trợ:

1. Đăng nhập, đổi mật khẩu lần đầu, bật xác thực hai lớp (2FA) nếu được yêu cầu và mở nhanh các phân hệ bằng `Ctrl + K` / **Bảng lệnh**.
2. Nhận, cập nhật tiến độ, **Đề nghị gia hạn** và **Báo cáo kết quả** trong phân hệ **Công việc**.
3. Lập **Đề xuất** (kể cả lưu nháp và sửa phiếu bị trả lại), theo dõi luồng phê duyệt dự kiến.
4. Chấm công hằng ngày, xem **Bảng công**, gửi **Tự đề xuất chấm công** / **Đăng ký nghỉ / công tác** và kiểm tra **Quỹ phép**.
5. Trao đổi trong **Tin nhắn** (nhắc `@`, ghim thẻ, tạo việc từ tin nhắn) và đặt **Phòng họp / Xe công** đúng lịch trống.

---

## 2. Chuẩn bị

### 2.1. Giảng viên
- Máy chiếu độ phân giải tối thiểu `1280×720`, đường truyền mạng nội bộ ổn định.
- Tài khoản mẫu **đại diện cấp duyệt** (mở sẵn trên một cửa sổ khác để duyệt tức thì khi học viên gửi bài thực hành).
- In sẵn bảng mã đăng nhập tạm (mỗi học viên 1 phiếu, ghi rõ `tên_đăng_nhập` mẫu và địa chỉ `/ui/`).
- Bật sẵn chế độ thử nghiệm trên môi trường tập huấn (không dùng cổng vận hành thật).

### 2.2. Học viên
- Máy tính cá nhân hoặc điện thoại có trình duyệt Chrome/Edge bản mới.
- Nếu lớp bật bắt buộc 2FA: cài sẵn **Google Authenticator** hoặc **Microsoft Authenticator** trên điện thoại và bật giờ tự động.
- Bảng phân nhóm cặp 2 người để thực hành nhắn tin, phối hợp công việc và đặt xe.

---

## 3. Nội dung theo mốc thời gian (90 phút)

### Phút 00–10 · Mở đầu & làm quen khung làm việc (10 phút)
- **Giảng gì:** Mục đích gom việc nội bộ về một địa chỉ `/ui/`; cách đọc 4 nhóm trên thanh bên trái (**Cốt lõi**, **Nhân sự**, **Văn phòng & Điều hành**, **Nghiệp vụ & Tự động**) và phân biệt nhanh giữa `Ctrl + K` (**Tìm nhanh**) với `Ctrl + Shift + K` (**Bảng lệnh**).
- **Cho học viên bấm gì:**
  1. Đăng nhập với mật khẩu tạm → hoàn tất bước **Đổi mật khẩu lần đầu**.
  2. Nếu bị giữ ở màn **Bật xác thực hai lớp**: quét QR → nhập **Mã xác nhận 6 số** → **Tải tệp văn bản** mã dự phòng → bấm **Tôi đã lưu các mã này**.
  3. Bấm `Ctrl + K`, gõ `cong viec` không dấu để nhảy vào `/tasks`.
  4. Mở chuông **Thông báo**, thử chuyển thẻ **Cần xử lý**.
- **Lỗi hay gặp:**
  - *Lệch giờ điện thoại làm sai mã 6 số:* nhắc bật đặt giờ tự động.
  - *Bỏ qua lưu mã dự phòng:* dừng lại chờ 100% lớp bấm tải/sao chép xong mới đi tiếp.
  - *Gõ nhầm `Caps Lock` ở bước đổi mật khẩu tạm.*

### Phút 10–28 · Phân hệ Công việc (`/tasks`) (18 phút)
- **Giảng gì:** Ý nghĩa 4 góc nhìn (**Danh sách**, **Kanban**, **Gantt**, **Lịch**); nguyên tắc không kéo thả thẻ Kanban thẳng sang **Chờ duyệt kết quả** / **Hoàn thành**; phân biệt 4 thẻ cá nhân (**Tôi chủ trì**, **Tôi giao**, **Tôi phối hợp**, **Tôi theo dõi**).
- **Cho học viên bấm gì:**
  1. Mở một việc mẫu ở **Tôi chủ trì** → bấm **Bắt đầu** → tích một mục trong **Các bước thực hiện** → bấm **Cập nhật %**.
  2. Mở menu **`…`** → **Đề nghị gia hạn** (nhập thử lý do, chưa cần gửi nếu không dùng bài thực hành).
  3. Bấm **Báo cáo kết quả**, gõ **Kết quả thực hiện \*** và bấm **Nộp kết quả**.
- **Lỗi hay gặp:**
  - *Kéo thẻ Kanban vào cột Hoàn thành không được:* giải thích lại quy tắc bắt buộc mở chi tiết để nộp/duyệt kết quả.
  - *Không thấy việc vừa xong:* nhắc kiểm tra bộ lọc **Trạng thái** (mặc định đang lọc **Đang mở**).
  - *Cảnh báo còn việc con chưa xong:* chỉ học viên chọn **Vẫn nộp kết quả** hoặc đóng việc con trước.

### Phút 28–45 · Phân hệ Đề xuất (`/requests`) (17 phút)
- **Giảng gì:** Lợi ích của biểu mẫu điện tử và cột phải **Luồng phê duyệt dự kiến**; cách xử lý phiếu **Nháp** và phiếu bị trả lại (phải đi lại từ bước duyệt đầu tiên).
- **Cho học viên bấm gì:**
  1. Bấm **Tạo đề xuất** → chọn 1 loại mẫu trong **Chọn loại đề xuất**.
  2. Điền **Tiêu đề đề xuất \*** và các ô bắt buộc; xem cột **Luồng phê duyệt dự kiến** đổi trực tiếp.
  3. Bấm **Lưu nháp**, quay lại thẻ **Nháp** mở lại rồi bấm **Gửi duyệt** → **Gửi đề xuất duyệt?**.
- **Lỗi hay gặp:**
  - *Nút **Gửi duyệt** bị khóa kèm “Thiếu người duyệt: …”:* chỉ học viên chọn đủ người cho bước tự chọn (không chọn chính mình).
  - *Quên đính kèm tệp bắt buộc:* xem dòng đỏ báo loại đề xuất yêu cầu tệp đính kèm.
  - *Thử bình luận khi phiếu còn là **Nháp**:* nhắc bình luận chỉ mở sau khi gửi.

### Phút 45–62 · Chấm công (`/attendance`) & Nghỉ phép (`/timeoff`) (17 phút)
- **Giảng gì:** Thao tác vào/ra trên thẻ **Hôm nay**, cách đọc bảng công tháng và bấm xác nhận cuối tháng; quy định đặt **Buổi bắt đầu** / **Buổi kết thúc** khi nghỉ qua đêm và cách đọc **khối xem trước** trước khi gửi đơn.
- **Cho học viên bấm gì:**
  1. Vào `/attendance` → kiểm tra **Cách kiểm tra** / **Địa chỉ IP** → bấm **Chấm vào** (trên môi trường tập huấn).
  2. Sang thẻ **Bảng công** → bấm vào 1 ngày → xem **Chi tiết công ngày** → biết chỗ bấm **Tạo đề xuất cho ngày này**.
  3. Sang `/timeoff` → bấm **Đăng ký nghỉ / công tác** → thử chọn từ **Buổi chiều** hôm nay đến **Buổi sáng** ngày mai → xem **khối xem trước** → bấm **Gửi đơn** (hoặc đóng lại sau khi kiểm tra).
  4. Mở thẻ **Quỹ phép** xem 4 ô (**Tổng được hưởng**, **Đã nghỉ**, **Chờ duyệt**, **Còn lại**).
- **Lỗi hay gặp:**
  - *Hiện “— ngoài mạng cơ quan” hoặc trình duyệt chặn GPS:* hướng dẫn mở cài đặt vị trí trình duyệt hoặc dùng **Tự đề xuất chấm công** khi đi công tác.
  - *Khối xem trước tô đỏ ở `/timeoff` khiến khóa nút **Gửi đơn**:* hướng dẫn đọc nguyên nhân (vượt quỹ, trùng ngày, nộp trễ).

### Phút 62–75 · Tin nhắn (`/chat`), Đặt phòng & xe (`/booking`) & Lịch họp (`/meetings`) (13 phút)
- **Giảng gì:** Phản hồi tin nhắn theo luồng riêng để tránh trôi thông tin, biến tin nhắn thành công việc; kiểm tra trùng lịch trước khi đặt xe/phòng; phản hồi lời mời họp ngay trên danh sách.
- **Cho học viên bấm gì:**
  1. Mở `/chat` → nhắn 1 tin cho bạn cùng cặp, dùng `@` nhắc tên → bấm **`…`** → **Trả lời trong luồng**.
  2. Dùng nút **`…`** trên tin nhắn chọn **Lập đề xuất từ tin này** (chỉ mở xem biểu mẫu rồi đóng).
  3. Mở `/booking` → thẻ **Lịch tuần** → chọn **Xe công** → bấm dấu **`+`** trên 1 ô ngày trống → gõ thử **Điểm đến \*** và xem khung **Khung giờ còn trống**.
  4. Mở `/meetings?tab=list` → mục **Lời mời chờ phản hồi** → chỉ cách bấm **Tham dự** / **Không dự**.
- **Lỗi hay gặp:**
  - *Đặt xe công quên ô **Điểm đến \***:* nhắc ô bắt buộc.
  - *Nhắn tin vào kênh thông báo không gửi được:* giải thích kênh thông báo chỉ quản trị kênh được đăng tin.
  - *Tìm nút thêm phòng họp bên `/booking`:* lưu ý phòng họp được quản lý bên `/meetings`.

### Phút 75–85 · Bài thực hành tổng hợp (10 phút)
Thực hiện **Bài thực hành 1–3** bên dưới theo cặp; giảng viên đi quanh lớp hỗ trợ và duyệt nhanh vài phiếu mẫu trên máy chiếu để cả lớp thấy thông báo **Thông báo** hiện ngay.

### Phút 85–90 · Kiểm tra nhanh & giải đáp (5 phút)
- Phát 5 câu kiểm tra (trắc nghiệm/giơ tay hoặc phiếu giấy).
- Công bố đáp án, giải đáp 2–3 vướng mắc thực tế và chỉ nơi xem lại sổ tay phát tay.

---

## 4. Bài thực hành (tình huống Ban QLDA)

1. **Tình huống 1 — Nhận việc khảo sát hiện trường:**
   - Mở công việc mẫu *“Tổng hợp báo cáo tiến độ tuần — Phòng Kỹ thuật”* giao cho *Nguyễn Văn A*.
   - Bấm **Bắt đầu**, cập nhật tiến độ lên `60%`, sau đó lập **Đề nghị gia hạn** thêm 2 ngày với lý do hợp lý và gửi.
2. **Tình huống 2 — Gửi đề xuất mua văn phòng phẩm:**
   - Bấm **Tạo đề xuất**, chọn loại đề xuất mua sắm mẫu, nhập tiêu đề *“Mua giấy in quý I — Tổ Hành chính”*.
   - Kiểm tra cột **Luồng phê duyệt dự kiến**, bấm **Lưu nháp**, mở lại từ thẻ **Nháp** rồi bấm **Gửi duyệt**.
3. **Tình huống 3 — Xin nghỉ nửa ngày và bàn giao:**
   - Vào **Nghỉ phép** → **Đăng ký nghỉ / công tác**, chọn nghỉ từ **Buổi chiều** ngày kế tiếp đến **Buổi chiều** cùng ngày, chọn bạn cùng cặp làm **Người nhận bàn giao**.
   - Kiểm tra **khối xem trước** đúng `0,5` ngày trước khi bấm **Gửi đơn**.
4. **Tình huống 4 — Phối hợp qua Tin nhắn và đặt xe công:**
   - Gửi tin nhắn nhắc `@` bạn cùng cặp trong nhóm lớp về lịch đi công tác mẫu.
   - Vào **Đặt phòng & xe**, kiểm tra **Lịch tuần → Xe công**, bấm **`+`** ở một ngày trống trong tuần sau và kiểm tra báo **Khung giờ còn trống** (không cần gửi thật nếu lớp dùng chung 1 xe mẫu).

---

## 5. Câu hỏi kiểm tra (có đáp án)

1. **Tổ hợp phím nào mở hộp thoại “Tìm nhanh” để tìm ứng dụng, công việc, đề xuất, văn bản?**
   - **Đáp án:** `Ctrl + K` (trên máy Mac: `⌘ + K`). *(Lưu ý: `Ctrl + Shift + K` mở **Bảng lệnh**.)*
2. **Trên bảng Kanban của `/tasks`, có kéo thả thẳng thẻ công việc sang cột “Hoàn thành” được không? Nếu không thì làm thế nào?**
   - **Đáp án:** Không. Phải mở chi tiết công việc để bấm **Báo cáo kết quả** (người làm) hoặc **Duyệt hoàn thành** (người duyệt).
3. **Khi đề xuất bị trả lại để bổ sung, sau khi bấm “Sửa” và “Gửi lại duyệt”, phiếu sẽ đi từ bước nào?**
   - **Đáp án:** Đi lại từ **bước duyệt đầu tiên**.
4. **Trong màn “Đăng ký nghỉ / công tác”, muốn nghỉ từ chiều hôm nay đến hết sáng hôm sau thì chọn hai ô buổi thế nào?**
   - **Đáp án:** **Buổi bắt đầu** = **Buổi chiều**, **Buổi kết thúc** = **Buổi sáng**.
5. **Khi quên chấm công vào lúc sáng, cán bộ cần vào đâu để bổ sung?**
   - **Đáp án:** Vào `/attendance` → bấm **Quên chấm? Tự đề xuất chấm công** (chuyển sang thẻ **Đề xuất**), điền giải trình và bấm **Gửi**.

---

## 6. Tài liệu phát tay

Gửi đường dẫn (hoặc bản PDF in sẵn) cho học viên sau buổi học:
- [00-BAT-DAU.md](../00-BAT-DAU.md) — Đăng nhập, 2FA, phím tắt, thông báo, dùng trên điện thoại.
- [tasks.md](../tasks.md) — Công việc – Dự án.
- [requests.md](../requests.md) — Đề xuất – Tờ trình.
- [attendance.md](../attendance.md) — Chấm công & Phân ca.
- [timeoff.md](../timeoff.md) — Nghỉ phép – Công tác.
- [chat.md](../chat.md) — Tin nhắn nội bộ.
- [booking.md](../booking.md) — Đặt phòng & xe.
- [meetings.md](../meetings.md) — Cuộc họp & Lịch công tác.
