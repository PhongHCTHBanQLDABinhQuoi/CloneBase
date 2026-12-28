# Văn bản – Văn thư

> Dành cho: cán bộ văn thư; lãnh đạo cơ quan và lãnh đạo phòng (chỉ đạo, bút phê, ký nháy, ký duyệt); chuyên viên (soạn dự thảo, xử lý văn bản, xin giữ số, lập hồ sơ lưu trữ, xác nhận đã đọc văn bản nội bộ)
> Vào ở đâu: thanh bên trái → nhóm **Văn phòng & Điều hành** → **Văn bản – Văn thư** (`/docs`)

## Làm được gì

Phân hệ **Văn bản – Văn thư** quản lý trọn vòng đời văn bản theo thể thức Nghị định 30/2020/NĐ-CP: vào sổ và phân công xử lý **Văn bản đến**, soạn – trình ký – cấp số – phát hành **Văn bản đi**, ban hành và theo dõi tỷ lệ đọc **Văn bản nội bộ**, lập hồ sơ và quản lý mượn – trả tại **Kho lưu trữ**, duyệt giữ số ở thẻ **Cấp số**, in **Sổ văn bản**, xem **Thống kê**, nhập hàng loạt từ Excel (`/docs/import`) và cấu hình nhãn, trường bổ sung, danh bạ cơ quan, mẫu in Word.

Ngay ở đầu trang có nút **Nhập Excel** và nút bánh răng **Cấu hình ký hiệu** (hiển thị tùy quyền).

## Các việc thường làm

### 1. Vào sổ và xử lý Văn bản đến

- **Vào sổ mới:** tại thẻ **Văn bản đến** (`/docs`), bấm **+ Vào sổ VB đến**. Điền **Ngày đến \*** (tự hiện số đến dự kiến), **Cơ quan ban hành \***, **Loại văn bản \***, **Trích yếu nội dung \***, **Số ký hiệu**, **Ngày văn bản**, **Độ khẩn**, **Độ mật** (nếu khác Thường sẽ hiện thêm **Bảo vệ bí mật đến ngày**, **Chỉ dẫn phạm vi lưu hành**, **Người được xem văn bản mật**), **Hạn xử lý**, **Trình ngay cho lãnh đạo** (nếu muốn trình luôn), trường bổ sung, **Nhãn** và **Tệp đính kèm** → bấm **Lưu vào sổ**.
- **Tìm và lọc:** chọn phạm vi (**Chờ tôi chỉ đạo/xử lý**, **Tôi được giao**, **Chuyển để biết**, **Tất cả được xem**); mở **Tìm kiếm nâng cao** để lọc sâu hơn; bấm **Cột** để ẩn/hiện cột, hoặc **CSV** để xuất danh sách.
- **Xử lý trên trang chi tiết (`/docs/incoming/<số>`):** theo thanh 5 bước **Vào sổ → Trình → Chỉ đạo → Xử lý → Hoàn thành**, dùng các nút theo quyền:
  - **Trình lãnh đạo**: chọn **Lãnh đạo \*** và ghi chú trình.
  - **Cho bút phê**: nhập **Ý kiến chỉ đạo (bút phê) \***, chọn **Giao xử lý** (chủ trì/phối hợp phòng hoặc cá nhân, hạn xử lý) hoặc **Chỉ để biết**.
  - **Ý kiến phòng**: ghi nội dung và giao cá nhân trong phòng giải quyết.
  - **Đề xuất giải quyết** và **Hoàn thành** (nhập **Kết quả xử lý \***, có thể gắn **Văn bản đi trả lời (nếu có)**).
  - **In phiếu** (mẫu phiếu giải quyết khổ A4), **Phiếu Word** (tải `.docx`), **Sửa**, và trong menu **`…`**: **Soạn VB đi trả lời**, **Sao chép liên kết**, **Chuyển để biết**, **Người xem VB mật**, **Lưu (để biết)**, **Mở lại**, **Xóa khỏi sổ** (số đến sẽ không được cấp lại).

> Lưu ý: Với văn bản mật, khi **Chuyển để biết** chỉ chọn được đích danh từng cá nhân (không chuyển cho cả phòng). Trích yếu văn bản mật cũng bị che khi xuất CSV và in phiếu.

### 2. Soạn, trình ký, cấp số, phát hành và gửi email Văn bản đi

- **Soạn dự thảo:** mở thẻ **Văn bản đi** (`/docs?tab=outgoing`) → bấm **+ Soạn văn bản đi**. Có thể chọn **Dùng số đã giữ** (sẽ khóa loại văn bản, phòng soạn và độ mật). Điền **Loại văn bản \***, **Phòng soạn \***, **Trích yếu \***, **Hình thức ký**, **Người ký \***, **Người ký nháy**, **Nơi nhận**, **Nơi nhận nội bộ**, **Độ khẩn**, **Độ mật**, đính kèm **Tệp dự thảo** → bấm **Lưu dự thảo** hoặc **Lưu & trình ký**.
- **Xử lý trên chi tiết (`/docs/outgoing/<số>`):** theo 5 bước **Dự thảo → Ký nháy → Ký duyệt → Cấp số → Phát hành** bằng các nút **Trình ký**, **Ký nháy**, **Ký duyệt** (có thể kèm **Bản đã ký số**), **Cấp số**, **Phát hành**, **Trả lại**, **Rút lại**, **Sửa**, **Sửa sau ban hành** (giữ nguyên số và bắt buộc nhập **Lý do sửa đổi \***), **Word**, **Xóa**.
- **Ký điện tử nội bộ:** khi văn bản ở bước dự thảo/trả lại/ký nháy/ký duyệt và có tệp PDF ở mục **Tệp dự thảo & kèm theo**, bấm **Trình ký điện tử** để tạo luồng ký nội bộ.
- **Gửi văn bản qua thư điện tử** (chỉ áp dụng với văn bản thường, không dùng cho văn bản mật): bấm **Gửi văn bản**, chọn nơi nhận trong danh bạ hoặc nhập email khác, đặt số ngày hiệu lực liên kết tải → **Tiếp tục xác nhận** → **Xác nhận gửi**. Có thể bấm dấu `×` để **Thu hồi liên kết tải**.

> Lưu ý: Nút **Phát hành** sẽ bị khóa nếu chưa tải tệp vào mục **Bản đã ký (phát hành)** ở cột phải.

### 3. Soạn, ban hành và theo dõi đọc Văn bản nội bộ

- **Quản lý sổ (văn thư):** tại thẻ **Văn bản nội bộ** (`/docs?tab=internal`), bấm **Sổ văn bản** để thêm/sửa/xóa các sổ nội bộ.
- **Soạn văn bản:** bấm **+ Soạn VB nội bộ**, chọn **Sổ văn bản \***, **Loại văn bản \***, **Đơn vị soạn \***, **Trích yếu \***, **Nội dung**, **Người ký**, **Phòng nhận** / **Cá nhân nhận**, tích **Yêu cầu xác nhận đã đọc** nếu cần, đính kèm tệp rồi bấm **Lưu dự thảo**, **Lưu & trình** hoặc **Cấp số & ban hành ngay** (nếu có quyền phát hành).
- **Xử lý trên chi tiết (`/docs/internal/<số>`):** người nhận bấm **Xác nhận đã đọc**; văn thư/lãnh đạo bấm **Trình ban hành**, **Cấp số & ban hành**, **Sửa**, **Sửa sau ban hành**, **Trả lại**, hoặc **Tình hình đọc** (lọc người chưa đọc/chưa xác nhận và bấm **Nhắc chưa đọc**).

> Lưu ý: Khi bấm **Lưu & trình** hoặc **Cấp số & ban hành ngay**, bắt buộc phải chọn ít nhất 1 phòng nhận hoặc 1 cá nhân nhận.

### 4. Xin và duyệt giữ số văn bản

- Mở thẻ **Cấp số** (`/docs?tab=numbers`), bấm **+ Xin giữ số**.
- Chọn **Loại sổ** (**Văn bản đi** hoặc **Văn bản nội bộ**), **Đơn vị \***, **Loại văn bản \***, **Trích yếu dự kiến \***, **Độ mật**, **Ngày dự kiến** → bấm **Gửi yêu cầu** (người có quyền phát hành có thể tích **Cấp số ngay (không chờ duyệt)**).
- Người duyệt bấm **Duyệt** (có thể chỉnh **Số**, **Năm** và xem trước kiểm trùng) hoặc **Từ chối** (bắt buộc lý do). Khi số đã được cấp, bấm **Tạo văn bản** ngay trên dòng để mở biểu mẫu soạn văn bản gắn sẵn số đó.

### 5. Lập hồ sơ lưu trữ, in mục lục và quản lý mượn – trả

- Mở thẻ **Kho lưu trữ** (`/docs?tab=archive`), có 2 mục con: **Hồ sơ** và **Phiếu mượn**.
- Bấm **+ Lập hồ sơ mới** để tạo hồ sơ (tiêu đề, năm, đơn vị lập, thời hạn bảo quản, kho/kệ/hộp). Hoặc từ trang chi tiết một văn bản đến / văn bản đi đã phát hành / văn bản nội bộ đã ban hành, bấm **Đưa vào hồ sơ** ở khối **Hồ sơ lưu trữ**.
- Trong chi tiết hồ sơ (`/docs/archive/<số>`): bấm **+ Thêm văn bản** (từ VB đến, đi, nội bộ), sắp xếp thứ tự và sửa số tờ trong **Mục lục văn bản**, bấm **In mục lục** (khổ A4 ngang), **Đóng hồ sơ**, **Nộp lưu** (chọn kho/kệ/hộp), **Cho mượn** / **Nhận trả** / **Nhắc trả**, **Mở lại** hoặc **Xóa** (chỉ khi hồ sơ rỗng).

> Lưu ý: Văn bản đi và văn bản nội bộ chỉ đưa vào hồ sơ lưu trữ được sau khi đã phát hành / ban hành.

### 6. Xem Sổ văn bản, Thống kê, Nhập Excel và Thiết lập

- **Sổ văn bản** (`/docs?tab=registers`): chọn 1 trong 4 sổ (**Sổ đăng ký văn bản đến**, **Sổ đăng ký văn bản đi**, **Sổ văn bản nội bộ**, **Sổ theo dõi giải quyết**), chọn khoảng ngày → bấm **Xem sổ**, **Xuất CSV**, **Tải Word** (trừ sổ theo dõi giải quyết) hoặc **In sổ**.
- **Thống kê** (`/docs?tab=stats`): chọn khoảng ngày hoặc **Tháng này** / **Quý này** / **Năm nay** → bấm **Xem thống kê** hoặc **In**.
- **Nhập Excel** (`/docs/import`): chọn **Loại sổ** (**Văn bản đến** hoặc **Văn bản đi đã phát hành**) → bấm **Tải mẫu .xlsx** → chọn tệp đã điền → bấm **Xem trước** → kiểm tra lỗi/nghi trùng (tùy chọn **Bỏ qua dòng nghi trùng khi ghi**) → bấm **Ghi vào sổ**.
- **Thiết lập** (`/docs?tab=setup`): quản lý 5 mục con **Nhãn văn bản**, **Trường bổ sung**, **Danh bạ cơ quan**, **Mẫu in Word** (xem **Danh sách biến**, tải lên mẫu `.docx` riêng hoặc **Về mặc định**), **Nhật ký gửi thư**.

## Ai thấy được gì

- **Mọi cán bộ**: thấy 5 thẻ **Văn bản đến**, **Văn bản đi**, **Văn bản nội bộ**, **Kho lưu trữ** và **Cấp số** theo đúng phạm vi hồ sơ mình liên quan; ai cũng xin giữ số được.
- **Văn bản mật**: chỉ những người được chỉ định xem mới mở được chi tiết và tệp. Người xem thông thường xem tệp qua khung có dấu chìm chống sao chép và không tải được bản gốc nếu không có quyền.
- **Văn thư / lãnh đạo có quyền xem toàn bộ hoặc phát hành**: thấy thêm thẻ **Sổ văn bản**, **Thống kê**, các nút **Nhập Excel**, **Cấu hình ký hiệu**, **Cấp số ngay (không chờ duyệt)**, **Duyệt**/**Từ chối** giữ số, **Sổ văn bản nội bộ**, và quản lý mượn – trả toàn kho lưu trữ.
- **Người có quyền thiết lập**: thấy thẻ **Thiết lập**.

## Khi gặp trục trặc

- **Nút Phát hành văn bản đi bị khóa**: tải bản đã ký lên mục **Bản đã ký (phát hành)** ở cột phải trước rồi mở lại hộp thoại **Phát hành**.
- **“Chưa chọn nơi nhận nên chưa trình hoặc ban hành được.”** (văn bản nội bộ): chọn ít nhất 1 phòng hoặc 1 cá nhân nhận trước khi trình/ban hành.
- **“Còn N công việc liên kết chưa xong: …”** khi hoàn thành văn bản đến: hệ thống cảnh báo để bạn kiểm tra lại các việc liên quan; có thể đóng việc trước hoặc xác nhận tiếp tục hoàn thành.
- **“Máy chủ thư (SMTP) chưa được cấu hình…”**: liên hệ quản trị hệ thống cấu hình máy chủ email ở **Quản trị → Email** trước khi gửi văn bản đi ra ngoài.
- **“Số đã giữ này không còn dùng được.”**: số có thể đã bị hủy, hết hạn hoặc đã sử dụng — quay lại thẻ **Cấp số** để kiểm tra.
- **“Chỉ đưa vào hồ sơ sau khi văn bản đã phát hành.”**: hoàn tất bước phát hành/ban hành trước khi đưa văn bản đi hoặc nội bộ vào hồ sơ lưu trữ.
- **Cảnh báo biến lạ khi tải Mẫu in Word**: đối chiếu lại chính tả biến trong `{{...}}` theo mục **Danh sách biến**.
- **Một số tính năng mở rộng chưa có**: xuất trực tiếp `.xlsx` cho danh sách/sổ (hiện xuất CSV và Word), mã QR trên bản in văn bản, kho tri thức dạng cây, ký số bằng chứng thư CA thật trên văn bản phát hành (hệ thống hiện hỗ trợ ký điện tử nội bộ).
