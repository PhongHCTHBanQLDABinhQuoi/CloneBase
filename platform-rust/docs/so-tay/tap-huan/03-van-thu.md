# Giáo án tập huấn: Văn thư (Văn bản đến/đi, Ký số, Kho tài liệu)

> **Mã tài liệu:** `TH-03`
> **Đối tượng:** Cán bộ văn thư, chuyên viên lưu trữ, đầu mối tổng hợp lịch công tác tuần và trình ký nội bộ
> **Thời lượng:** **90 phút**
> **Hình thức:** Thực hành trực tiếp theo nhóm nhỏ (tối đa 12 người/lớp) trên môi trường tập huấn có sẵn mẫu tệp PDF và Excel
> **Nguyên tắc dữ liệu:** Chỉ dùng văn bản giả lập loại **Thường** khi chiếu chung; thao tác **Văn bản mật** giải thích cơ chế bằng dữ liệu giả (*“Dự thảo mẫu A”*), tuyệt đối không nạp văn bản thật/MẬT.

---

## 1. Mục tiêu buổi học

Sau 90 phút, cán bộ văn thư làm chủ trọn quy trình xử lý văn bản điện tử:

1. Vào sổ, trình lãnh đạo, theo dõi xử lý và in phiếu giải quyết **Văn bản đến** (nắm rõ cách xử lý và che trích yếu với văn bản mật).
2. Soạn, trình ký điện tử nội bộ, cấp số, đính kèm bản đã ký và phát hành **Văn bản đi**; duyệt yêu cầu **Cấp số** (giữ số).
3. Quản lý **Văn bản nội bộ** và nhắc người chưa xác nhận đã đọc.
4. Vận hành **Kho lưu trữ** (lập hồ sơ, in mục lục A4 ngang, cho mượn/nhận trả), **Sổ văn bản**, **Nhập Excel** và tổ chức tài liệu trên **Kho tệp**.
5. Thành thạo **Ký điện tử nội bộ** (`/esign`), đặc biệt là vai trò **Cấp số, ngày ban hành** và **Xác minh tài liệu**.

---

## 2. Chuẩn bị

### 2.1. Giảng viên
- Thư mục tệp mẫu phát cho học viên: `vb-den-mau.pdf`, `vb-di-da-ky-mau.pdf`, `mau-nhap-vb.xlsx` (chỉ dữ liệu giả).
- 1 tài khoản thử đóng vai **Lãnh đạo** (mở sẵn trên máy chiếu để cho bút phê và ký duyệt tức thì).
- Kiểm tra trước xem máy chủ tập huấn có sẵn phông tiếng Việt `.ttf` cho `/esign` hay không (tránh cảnh báo mất dấu PDF).

### 2.2. Học viên
- Tài khoản thử có quyền **Văn thư** (vào sổ, cấp số, phát hành, kho lưu trữ, in sổ) và quyền mở `/esign`, `/drive`.
- Lưu sẵn 2 tệp PDF mẫu trên máy trước giờ học.

---

## 3. Nội dung theo mốc thời gian (90 phút)

### Phút 00–20 · Văn bản đến (`/docs`) (20 phút)
- **Giảng gì:** Thanh 5 bước **Vào sổ → Trình → Chỉ đạo → Xử lý → Hoàn thành**; sự khác nhau giữa **Thường** và **Mật** (khi chọn độ mật khác Thường, **Chuyển để biết** chỉ chọn được đích danh từng cá nhân và trích yếu bị che khi xuất CSV/in phiếu).
- **Cho học viên bấm gì:**
  1. Bấm **+ Vào sổ VB đến**, điền các trường có dấu `*`, đính `vb-den-mau.pdf`, bấm **Lưu vào sổ**.
  2. Mở chi tiết `/docs/incoming/<số>` → bấm **Trình lãnh đạo** → chờ giảng viên cho bút phê trên máy chiếu.
  3. Bấm **In phiếu** xem mẫu A4; thử mở menu **`…`** xem **Soạn VB đi trả lời**, **Chuyển để biết**, **Lưu (để biết)**.
- **Lỗi hay gặp:**
  - *Xóa khỏi sổ rồi thắc mắc sao số đến bị khuyết:* giải thích số đến đã xóa sẽ không được cấp lại để bảo toàn sổ.
  - *Cảnh báo còn công việc liên kết chưa xong khi bấm **Hoàn thành**:* hướng dẫn kiểm tra hoặc xác nhận hoàn thành đúng thẩm quyền.

### Phút 20–40 · Văn bản đi, Giữ số & Văn bản nội bộ (`/docs`) (20 phút)
- **Giảng gì:** Thanh 5 bước **Dự thảo → Ký nháy → Ký duyệt → Cấp số → Phát hành**; điều kiện bắt buộc phải có tệp ở **Bản đã ký (phát hành)** trước khi phát hành; phân biệt **Sửa** và **Sửa sau ban hành** (giữ nguyên số, bắt buộc **Lý do sửa đổi \***); quy trình xin – duyệt giữ số ở thẻ **Cấp số**.
- **Cho học viên bấm gì:**
  1. Vào thẻ **Cấp số** → bấm **+ Xin giữ số** (hoặc **Duyệt** một yêu cầu mẫu) → bấm **Tạo văn bản** trên số vừa được cấp.
  2. Ở form **+ Soạn văn bản đi**, điền trích yếu, **Người ký \***, đính tệp dự thảo → **Lưu & trình ký**.
  3. Trên trang chi tiết, thử tải `vb-di-da-ky-mau.pdf` vào mục **Bản đã ký (phát hành)** để thấy nút **Phát hành** sáng lên.
  4. Mở thẻ **Văn bản nội bộ** → xem nút **Sổ văn bản** và tính năng **Tình hình đọc → Nhắc chưa đọc**.
- **Lỗi hay gặp:**
  - *Nút **Phát hành** bị khóa:* quên tải tệp vào đúng ô **Bản đã ký (phát hành)** ở cột phải (không phải ô tệp dự thảo).
  - *Văn bản nội bộ báo “Chưa chọn nơi nhận”: * phải chọn ít nhất 1 phòng nhận hoặc 1 cá nhân nhận trước khi trình/ban hành.
  - *Tìm nút gửi email nhưng không thấy hoặc báo chưa cấu hình SMTP:* nhắc chỉ gửi email được với văn bản **Thường** khi máy chủ thư đã bật; văn bản mật **không** gửi qua email.

### Phút 40–62 · Ký điện tử nội bộ (`/esign`) (22 phút)
- **Giảng gì:** Bốn vai trò trong luồng ký (**Ký**, **Ký nháy**, **Xác nhận**, **Cấp số, ngày ban hành** — tối đa 1 người cấp số); ký **Tuần tự** vs **Song song**; cách đặt **Ô Số** và **Ô Ngày ban hành**; cơ chế **Xác minh tài liệu** đối chiếu mã băm mà không lưu lại tệp.
- **Cho học viên bấm gì:**
  1. Vào `/esign` → bấm **Trình ký** → tải `vb-den-mau.pdf` → chọn 1 người **Ký** và chính mình vai trò **Cấp số, ngày ban hành**.
  2. Trên bản xem trước PDF: bấm lần 1 đặt **Ô Số**, lần 2 đặt **Ô Ngày ban hành** → bấm **Trình ký**.
  3. Mở một hồ sơ đến lượt văn thư → bấm **Điền số, ngày ban hành** → chọn **Dùng số đã giữ** hoặc **Cấp số mới theo sổ** → nhập mật khẩu đăng nhập → bấm **Điền vào tài liệu**.
  4. Mở thẻ **Xác minh tài liệu** → thử tải lại tệp PDF vừa ký để kiểm tra kết quả đối chiếu.
- **Lỗi hay gặp:**
  - *Đổi tệp PDF sau khi đặt ô:* hệ thống xóa toàn bộ ô cũ, phải đặt lại.
  - *Quên vai trò **Ký**:* bắt buộc có tối thiểu 1 người vai trò **Ký** (không chỉ mỗi người xác nhận/cấp số).
  - *Hiểu nhầm chữ ký điện tử nội bộ với chữ ký số CA:* nhấn mạnh lưu ý hiện trạng hệ thống đang dùng **ký điện tử nội bộ** (chứng thư CA chưa cấu hình).

### Phút 62–76 · Kho lưu trữ, Sổ văn bản, Nhập Excel (`/docs`) & Kho tệp (`/drive`) (14 phút)
- **Giảng gì:** Điều kiện đưa văn bản vào hồ sơ (VB đi/nội bộ phải **đã phát hành / ban hành**); 4 sổ trong **Sổ văn bản**; nguyên tắc 5 mức quyền kế thừa và hạn mức dung lượng ở **Kho tệp** (kể cả tệp trong **Thùng rác** vẫn tính dung lượng).
- **Cho học viên bấm gì:**
  1. Vào `/docs?tab=archive` → **+ Lập hồ sơ mới** → mở hồ sơ → **+ Thêm văn bản** → bấm **In mục lục** (A4 ngang).
  2. Vào `/docs?tab=registers` → chọn **Sổ đăng ký văn bản đến** → bấm **Xem sổ** → xem nút **Xuất CSV**, **Tải Word**, **In sổ**.
  3. Mở `/docs/import` → bấm **Tải mẫu .xlsx** → xem màn hình **Xem trước** (bỏ qua dòng nghi trùng).
  4. Mở `/drive` → thẻ **Tài liệu chung cơ quan** → giải thích ai được tải lên/xóa và cách bấm **Dung lượng** kiểm tra hạn mức.
- **Lỗi hay gặp:**
  - *Cố đưa dự thảo VB đi vào hồ sơ lưu trữ:* báo lỗi chỉ đưa vào hồ sơ sau khi đã phát hành.
  - *Tạo thư mục bằng cách kéo cả thư mục lên `/drive`:* nhắc phải tạo thư mục trước rồi mới kéo các tệp bên trong vào.
  - *Xóa vĩnh viễn tệp PDF đang trình ký:* hệ thống chặn cho tới khi hồ sơ ký kết thúc hoặc hủy.

### Phút 76–85 · Bài thực hành tổng hợp (9 phút)
Chạy xuyên suốt 1 hồ sơ giả lập theo kịch bản bên dưới.

### Phút 85–90 · Kiểm tra nhanh & tổng kết (5 phút)
5 câu kiểm tra, chữa đáp án, phát đường dẫn sổ tay.

---

## 4. Bài thực hành (tình huống Ban QLDA)

1. **Tình huống 1 — Tiếp nhận & giải quyết văn bản đến:**
   - Vào sổ 1 văn bản giả lập *“Công văn mời họp phối hợp mẫu”* (độ khẩn: Thường), đính `vb-den-mau.pdf`, chọn **Trình ngay cho lãnh đạo**.
   - Xem trước bản **In phiếu** A4 và xuất thử tệp **CSV** để kiểm tra cột.
2. **Tình huống 2 — Giữ số & phát hành văn bản đi:**
   - Xin giữ 1 số văn bản đi cho *Phòng Hành chính – Tổng hợp*, duyệt số đó (nếu tài khoản thử có quyền phát hành), bấm **Tạo văn bản** từ dòng số đã giữ.
   - Đính tệp dự thảo → tải thêm `vb-di-da-ky-mau.pdf` vào **Bản đã ký (phát hành)** → kiểm tra nút **Phát hành**.
3. **Tình huống 3 — Đặt ô Số & Ngày ban hành trên `/esign`:**
   - Tạo hồ sơ trình ký gồm 1 người **Ký** và 1 người **Cấp số, ngày ban hành**; đặt đúng vị trí **Ô Số** và **Ô Ngày ban hành** trên trang 1 trước khi bấm **Trình ký**.
4. **Tình huống 4 — Lập hồ sơ lưu trữ & in mục lục:**
   - Tạo hồ sơ *“Hồ sơ văn bản mẫu năm 2026”*, thêm văn bản đến vừa tạo ở Tình huống 1, sửa số tờ rồi bấm **In mục lục** kiểm tra khổ A4 ngang.

---

## 5. Câu hỏi kiểm tra (có đáp án)

1. **Muốn nút “Phát hành” trên trang chi tiết Văn bản đi sáng lên, văn thư phải tải tệp vào mục nào?**
   - **Đáp án:** Mục **Bản đã ký (phát hành)** ở cột phải.
2. **Đối với Văn bản mật, thao tác “Chuyển để biết” và “Gửi văn bản qua email” có giới hạn gì?**
   - **Đáp án:** **Chuyển để biết** chỉ chọn được đích danh từng cá nhân (không chọn cả phòng); **không** gửi văn bản mật qua email; trích yếu bị che khi xuất CSV và in phiếu.
3. **Trong một hồ sơ `/esign`, tối đa được phép có bao nhiêu người mang vai trò “Cấp số, ngày ban hành”?**
   - **Đáp án:** Tối đa **1 người**.
4. **Khi đưa văn bản đi hoặc văn bản nội bộ vào Hồ sơ lưu trữ, văn bản đó phải ở trạng thái nào?**
   - **Đáp án:** Phải **đã phát hành** (văn bản đi) hoặc **đã ban hành** (văn bản nội bộ).
5. **Tệp nằm trong “Thùng rác” của Kho tệp (`/drive`) có còn tính vào hạn mức dung lượng không?**
   - **Đáp án:** **Có**, cho tới khi bị xóa vĩnh viễn (mặc định tự xóa sau **30 ngày**).

---

## 6. Tài liệu phát tay

- [docs.md](../docs.md) — Văn bản – Văn thư.
- [esign.md](../esign.md) — Ký điện tử nội bộ.
- [drive.md](../drive.md) — Kho tệp & Tài liệu.
- [meetings.md](../meetings.md) — Cuộc họp & Lịch công tác (phối hợp **In lịch tuần** và **Thông báo kết luận**).
