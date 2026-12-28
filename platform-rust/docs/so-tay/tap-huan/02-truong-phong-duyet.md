# Giáo án tập huấn: Người duyệt (Trưởng phòng, Tổ trưởng, Phó Giám đốc)

> **Mã tài liệu:** `TH-02`
> **Đối tượng:** Trưởng phòng, phó trưởng phòng, tổ trưởng, phó giám đốc và các cán bộ có quyền phê duyệt / nhận ủy quyền
> **Thời lượng:** **60 phút**
> **Hình thức:** Trực tiếp hoặc trực tuyến có chia sẻ màn hình; tối đa 15 học viên/lớp để trao đổi tình huống duyệt thay và xử lý ngoại lệ
> **Nguyên tắc dữ liệu:** Dùng dữ liệu giả lập (*Nguyễn Văn A*, *Trần Thị B*, *Phòng Kỹ thuật*), không chiếu hồ sơ thật hoặc văn bản mật.

---

## 1. Mục tiêu buổi học

Sau 60 phút, người duyệt thành thạo 5 nghiệp vụ quản lý hằng ngày:

1. Xử lý nhanh việc chờ duyệt từ chuông **Thông báo** (**Xử lý nhanh**), thẻ **Cần tôi duyệt** và **Duyệt hàng loạt** trong **Đề xuất**.
2. Kiểm tra tiến độ và tải công việc của cấp dưới ở **Nhân viên của tôi**, duyệt hoặc **Trả lại** công việc và xử lý **Đề nghị gia hạn**.
3. Duyệt / **Không duyệt** đơn **Nghỉ phép**, **Đề xuất** chấm công / làm thêm giờ và **Chốt / Duyệt** **Bảng công tổng hợp** phòng mình.
4. Thiết lập **Ủy quyền** trước khi đi công tác và biết giới hạn không duyệt thay đơn của chính mình.
5. Chấm cột **Trưởng phòng**, nhận xét **Đánh giá năm**, xử lý bước duyệt phiếu **Quy trình** và phê duyệt **Thông báo kết luận** cuộc họp.

---

## 2. Chuẩn bị

### 2.1. Giảng viên
- Bộ dữ liệu tập huấn đã gieo sẵn mỗi phòng: 3 đề xuất chờ duyệt (1 khẩn), 2 công việc chờ duyệt kết quả, 1 đề nghị gia hạn, 2 đơn nghỉ phép, 1 phiếu quy trình chờ chuyển bước, 1 cuộc họp đã trình kết luận.
- Tài khoản thứ 2 đóng vai cấp dưới (*Trần Thị B*) để mô phỏng luồng trả lại – gửi lại.

### 2.2. Học viên
- Tài khoản thử có quyền trưởng phòng / người duyệt (đã đổi mật khẩu và bật 2FA nếu bắt buộc).
- Máy tính cá nhân (hoặc máy tính bảng để thử duyệt nhanh khi họp).

---

## 3. Nội dung theo mốc thời gian (60 phút)

### Phút 00–08 · Một chỗ gom hết việc chờ duyệt (8 phút)
- **Giảng gì:** Cách không bỏ sót hồ sơ nhờ thẻ **Cần xử lý** trong **Thông báo** (`/notifications`) và khối **Việc đang chờ bạn**; phân biệt khi nào bấm **Xử lý nhanh** ngay trên thông báo, khi nào cần mở chi tiết xem tệp đính kèm.
- **Cho học viên bấm gì:**
  1. Mở chuông **Thông báo** → **Xem tất cả thông báo** → chuyển thẻ **Cần xử lý**.
  2. Quan sát khối **Việc đang chờ bạn** ở đầu trang.
  3. Bấm **Xử lý nhanh** trên 1 thông báo mẫu để xem hộp xử lý (chưa cần bấm duyệt nếu chưa đọc nội dung).
- **Lỗi hay gặp:**
  - *Lọc theo một phân hệ rồi thắc mắc mất khối **Việc đang chờ bạn**:* nhắc khối này chỉ hiện ở trang 1 khi chưa lọc phân hệ.

### Phút 08–20 · Duyệt Đề xuất (`/requests`) & Phiếu quy trình (`/workflow`) (12 phút)
- **Giảng gì:** Quy tắc **Duyệt hàng loạt** (chỉ cho phiếu đủ quyền ở **Cần tôi duyệt** / **Quá hạn**); phân biệt **Trả lại** (bắt buộc **Yêu cầu bổ sung**, đi lại từ đầu) và **Từ chối** (dừng hẳn, bắt buộc **Lý do**); menu **`⋯`** (**Chuyển tiếp duyệt thay**, **Bổ sung người duyệt**); **Chuyển bước** / **Trả về** trong **Quy trình**.
- **Cho học viên bấm gì:**
  1. Mở `/requests` → thẻ **Cần tôi duyệt** → tích 2 phiếu mẫu → bấm **Duyệt hàng loạt** → xem bảng kết quả **Đạt** / **Lỗi**.
  2. Mở 1 phiếu còn lại → bấm **Trả lại** → gõ **Yêu cầu bổ sung** → xác nhận.
  3. Mở `/workflow` → bấm ô **Chờ tôi xử lý** → mở 1 phiếu → kiểm tra **Việc cần làm ở bước này** → bấm **Chuyển bước**.
- **Lỗi hay gặp:**
  - *Không bấm được **Chuyển bước** ở `/workflow`:* kiểm tra dòng nhắc **Còn thiếu trường bắt buộc** hoặc mục chưa tích ở **Việc cần làm ở bước này**.
  - *Tìm nút **Từ chối** nhưng quên nhập lý do:* nhắc cả **Trả lại** và **Từ chối** đều bắt buộc ghi lý do.

### Phút 20–32 · Theo dõi phòng & duyệt Công việc (`/tasks`), Họp (`/meetings`) (12 phút)
- **Giảng gì:** Theo dõi khối lượng cấp dưới tại **Nhân viên của tôi** (`/tasks/team`); duyệt công việc bằng **Đạt** / **Không đạt** kèm nhận xét; quy trình **Phê duyệt** **Thông báo kết luận** cuộc họp khi làm chủ trì.
- **Cho học viên bấm gì:**
  1. Mở `/tasks/team` → bấm tên 1 nhân viên mẫu để lọc danh sách việc.
  2. Mở 1 công việc chờ duyệt → bấm **Duyệt hoàn thành** → chọn **Đạt** → **Xác nhận duyệt** (hoặc **Trả lại làm lại**).
  3. Mở 1 cuộc họp đã trình kết luận → bấm **Phê duyệt** (hoặc **Trả lại** để thư ký sửa).
- **Lỗi hay gặp:**
  - *Chủ trì chưa bấm **Phê duyệt** nhưng hỏi sao chưa gửi kết luận được:* nhắc cảnh báo *“Kết luận chưa được chủ trì phê duyệt — đây là bản dự thảo.”*.

### Phút 32–42 · Duyệt Nghỉ phép (`/timeoff`), Chấm công (`/attendance`), Đặt phòng & xe (`/booking`) (10 phút)
- **Giảng gì:** Cẩn trọng kiểm tra **Số người vắng** trên **Lịch tổng quan** trước khi duyệt nghỉ; **Duyệt bảng công — chọn phòng** nếu phụ trách nhiều phòng; cảnh báo đỏ cờ `⚑` đi muộn/về sớm ≥ 30 phút (liên thông KPI QĐ 09).
- **Cho học viên bấm gì:**
  1. Mở `/timeoff` → lọc **Cần tôi duyệt** → mở 1 đơn → xem người nhận bàn giao → bấm **Phê duyệt**.
  2. Mở `/attendance?tab=timesheet` → bấm **Duyệt** (hoặc kiểm tra **Xác nhận của nhân sự**).
  3. Mở `/booking?tab=list` → phạm vi **Chờ tôi duyệt** → bấm **Duyệt** 1 lượt đặt xe mẫu.
- **Lỗi hay gặp:**
  - *Không duyệt được lượt đặt xe vì báo trùng lịch:* giải thích cần **Từ chối**, **Sửa** giờ hoặc **Đổi tài nguyên** trước.
  - *Đơn nghỉ thuộc tháng đã chốt công:* không duyệt/hủy được cho tới khi HCTH **Mở lại bảng công**.

### Phút 42–50 · Ủy quyền (`/delegation`) & Đánh giá KPI (`/kpi`) (8 phút)
- **Giảng gì:** Quy tắc tạo **Ủy quyền** khi đi công tác (không sửa/gia hạn trực tiếp, không vòng tròn, không chuyển tiếp bắc cầu, không duyệt thay đơn của chính người nhận); vai trò trưởng phòng trong **KPI** (chấm cột **Trưởng phòng**, bắt buộc nhập nhận xét trước khi **Chuyển tiếp**).
- **Cho học viên bấm gì:**
  1. Mở `/delegation` → bấm **Tạo ủy quyền** → chọn **Người nhận ủy quyền \***, **Phạm vi ủy quyền \***, kiểm tra ô **Chọn giờ cụ thể** (mặc định kết thúc **17:30** ngày hôm sau) → bấm **Xác nhận ủy quyền**.
  2. Thử bấm **Hủy trước hạn** để nắm cách kết thúc sớm khi về cơ quan.
  3. Mở `/kpi?tab=periods` → mở kỳ tháng mẫu → xem vị trí cột **Trưởng phòng** và ô **Nhận xét của trưởng phòng**.
- **Lỗi hay gặp:**
  - *Cố tìm nút **Sửa** trên ủy quyền đã tạo:* nhắc hệ thống không có sửa/xóa, cần thay đổi thì hủy rồi tạo bản mới.
  - *Người nhận không thấy nút duyệt thay đơn của chính mình:* giải thích đây là kiểm soát xung đột lợi ích.

### Phút 50–56 · Bài thực hành (6 phút)
Phối hợp xử lý trọn 3 tình huống bên dưới theo cặp trưởng phòng – nhân viên.

### Phút 56–60 · Kiểm tra nhanh & tổng kết (4 phút)
Trả lời nhanh 5 câu kiểm tra, công bố đáp án và nhắc danh mục sổ tay phát tay.

---

## 4. Bài thực hành (tình huống Ban QLDA)

1. **Tình huống 1 — Xử lý đề xuất trước giờ họp giao ban:**
   - Vào `/requests` → **Cần tôi duyệt**, duyệt hàng loạt 2 phiếu mua sắm hợp lệ của *Phòng Kỹ thuật*; mở 1 phiếu thiếu báo giá, bấm **Trả lại** và ghi rõ yêu cầu bổ sung.
2. **Tình huống 2 — Cân nhắc duyệt nghỉ phép khi đang có lịch họp:**
   - Mở `/timeoff?tab=overview` để xem ngày đó phòng có bao nhiêu người vắng; mở đơn của *Trần Thị B*, kiểm tra mục **Người nhận bàn giao**, rồi bấm **Phê duyệt**.
3. **Tình huống 3 — Ủy quyền 2 ngày đi kiểm tra dự án:**
   - Vào `/delegation` → **Tạo ủy quyền** cho *Nguyễn Văn A* với phạm vi **Đề xuất** và **Nghỉ phép** (thời hạn 2 ngày). Giải thích xem *Nguyễn Văn A* có duyệt thay được đơn nghỉ của chính *Nguyễn Văn A* không.
4. **Tình huống 4 — Phê duyệt kết luận họp & chuyển tiếp KPI:**
   - Mở biên bản họp mẫu đã trình chủ trì → kiểm tra nội dung → bấm **Phê duyệt**. Sau đó mở phiếu KPI tháng mẫu, ghi nhận xét vào ô **Nhận xét của trưởng phòng** rồi bấm **Chuyển tiếp**.

---

## 5. Câu hỏi kiểm tra (có đáp án)

1. **Trong phân hệ Đề xuất, thẻ nào cho phép sử dụng nút “Duyệt hàng loạt”?**
   - **Đáp án:** Thẻ **Cần tôi duyệt** và thẻ **Quá hạn**.
2. **Khi muốn thay đổi người nhận hoặc gia hạn một ủy quyền đã tạo trong `/delegation`, làm cách nào?**
   - **Đáp án:** **Hủy** (hoặc **Hủy trước hạn**) bản ghi cũ rồi **Tạo ủy quyền** mới, vì hệ thống không có nút sửa/xóa ủy quyền.
3. **Người nhận ủy quyền có được duyệt thay đề xuất hoặc đơn nghỉ của chính mình không?**
   - **Đáp án:** **Không.** Mọi thao tác duyệt thay đều ghi rõ **“(thay mặt <tên>)”** và hệ thống chặn tự duyệt thay chính mình.
4. **Trước khi bấm “Chuyển tiếp” phiếu KPI tháng lên cấp trên, trưởng phòng bắt buộc phải làm gì?**
   - **Đáp án:** Bắt buộc nhập **Nhận xét của trưởng phòng**.
5. **Tại sao trên thẻ “Bảng công tổng hợp”, một số dòng nhân sự có cờ `⚑` đỏ cần lưu ý?**
   - **Đáp án:** Cảnh báo số lần đi muộn/về sớm từ **30 phút** trở lên trong tháng đủ điều kiện hạ bậc xếp loại theo QĐ 09 — cần rà soát và giải trình nếu sai sót chấm công.

---

## 6. Tài liệu phát tay

- [requests.md](../requests.md) — Đề xuất – Tờ trình (mục 4: duyệt, trả lại, từ chối, duyệt hàng loạt).
- [tasks.md](../tasks.md) — Công việc – Dự án (mục 3 & 5: duyệt việc, **Nhân viên của tôi**).
- [workflow.md](../workflow.md) — Quy trình (mục 3: xử lý phiếu, chuyển bước hàng loạt).
- [delegation.md](../delegation.md) — Ủy quyền.
- [timeoff.md](../timeoff.md) — Nghỉ phép – Công tác.
- [attendance.md](../attendance.md) — Chấm công & Phân ca (mục 5: bảng công tổng hợp).
- [booking.md](../booking.md) — Đặt phòng & xe.
- [meetings.md](../meetings.md) — Cuộc họp & Lịch công tác (mục 5: phê duyệt kết luận).
- [kpi.md](../kpi.md) — Đánh giá KPI (QĐ 09).
