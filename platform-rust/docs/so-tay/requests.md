# Đề xuất – Tờ trình

> Dành cho: toàn thể cán bộ, viên chức (lập, gửi và theo dõi đề xuất); người phê duyệt và người được ủy quyền duyệt thay; trưởng phòng / lãnh đạo xem toàn cơ quan; và người quản lý loại đề xuất
> Vào ở đâu: thanh bên trái → nhóm **Cốt lõi** → **Đề xuất** (`/requests`)

## Làm được gì

Phân hệ **Đề xuất – Tờ trình** chuẩn hóa việc lập tờ trình theo biểu mẫu điện tử và phê duyệt nhiều cấp. Người lập chọn loại đề xuất, điền biểu mẫu (hỗ trợ số tiền tự đọc chữ, công thức tự tính, bảng nhiều dòng nhập từ Excel/CSV), xem trước **Luồng phê duyệt dự kiến** ngay khi nhập, lưu nháp hoặc gửi duyệt.

Người duyệt có thể phê duyệt đơn lẻ hoặc **Duyệt hàng loạt**, trả lại để bổ sung, từ chối, chuyển tiếp duyệt thay, bổ sung người duyệt, ký điện tử nội bộ, giao công việc sau khi duyệt, in **PHIẾU ĐỀ XUẤT** khổ A4 hoặc mẫu Word, và theo dõi **Thống kê đề xuất** kèm tuân thủ SLA.

## Các việc thường làm

### 1. Theo dõi, lọc, đánh dấu sao và xuất danh sách

- Bước 1: Mở `/requests`. Nếu có phiếu chờ bạn duyệt, hệ thống tự mở thẻ **Cần tôi duyệt**; nếu không, mở **Tôi tạo**. Các thẻ khác gồm: **Quá hạn**, **Tôi theo dõi**, **Tôi đã xử lý**, **Đã đánh dấu**, **Nháp**, **Phòng tôi** (khi quản lý phòng), **Tất cả** (khi có quyền xem toàn bộ).
- Bước 2: Dùng ô tìm **Tìm mã, bộ đếm, tiêu đề, nội dung...**, lọc **Danh mục**, **Loại đề xuất**, **Trạng thái**, **Nhãn**, **Từ ngày**, **Đến ngày**, tích **Khẩn**.
- Bước 3: Bấm biểu tượng ngôi sao ở đầu dòng để đánh dấu theo dõi nhanh. Bấm **Excel** (xuất CSV theo bộ lọc) hoặc **Excel nhóm** (xuất `.xlsx` tách mỗi trạng thái một trang tính).

### 2. Lập và gửi đề xuất mới

- Bước 1: Bấm **Tạo đề xuất** → chọn loại trong hộp thoại **Chọn loại đề xuất**.
- Bước 2: Nhập **Tiêu đề đề xuất \***, tích **Đề xuất khẩn** nếu cần, điền các trường biểu mẫu. Với **Bảng nhiều dòng**, bấm **Thêm dòng** hoặc **Nhập Excel/CSV** (`.xlsx`/`.xls`/`.csv`, tối đa **3 MB**, mặc định 200 dòng; nếu bảng đã có dữ liệu, chọn **Thay toàn bộ** hoặc **Thêm vào cuối**).
- Bước 3: Nếu loại có bước tự chọn, chọn đủ người ở khối **Chọn người duyệt cho các bước tự chọn** (không chọn chính người lập). Đính kèm tệp nếu có yêu cầu (dấu `*`).
- Bước 4: Rà soát cột phải **Luồng phê duyệt dự kiến** (cập nhật tự động; bước không thỏa điều kiện sẽ bị gạch ngang kèm lý do bỏ qua).
- Bước 5: Bấm **Lưu nháp** để lưu tạm, hoặc **Gửi duyệt** → xác nhận trong hộp thoại **Gửi đề xuất duyệt?**.

> Lưu ý: Nếu **Luồng phê duyệt dự kiến** báo đỏ **“Thiếu người duyệt: …”**, nút **Gửi duyệt** sẽ bị khóa. Các trường gắn nhãn **Người duyệt** không hiện trên biểu mẫu của người lập mà do người duyệt điền khi phê duyệt.

### 3. Sửa nháp hoặc bổ sung phiếu bị trả lại

- Mở chi tiết phiếu (`/requests/<số>`). Với phiếu bị trả lại, xem dải cảnh báo **Bị trả lại bổ sung:** ở đầu trang → bấm **Sửa**, chỉnh nội dung/tệp rồi bấm **Gửi lại duyệt** → xác nhận **Gửi lại** (phiếu sẽ đi lại từ bước duyệt đầu tiên).

### 4. Phê duyệt, trả lại, từ chối và duyệt hàng loạt

- **Duyệt hàng loạt** (chỉ ở thẻ **Cần tôi duyệt** và **Quá hạn**): tích chọn các dòng đủ quyền xử lý → bấm **Duyệt hàng loạt** → nhập ý kiến chung (nếu có) → **Xác nhận duyệt**, sau đó kiểm tra bảng kết quả **Đạt** / **Lỗi**.
- **Xử lý đơn lẻ** (trên `/requests/<số>`):
  - **Phê duyệt**: điền các trường dành cho người duyệt ở bước này (nếu có), nhập **Ý kiến phê duyệt** → **Phê duyệt**.
  - **Trả lại**: **bắt buộc** nhập **Yêu cầu bổ sung** → **Trả lại**.
  - **Từ chối**: **bắt buộc** nhập **Lý do** → **Từ chối**.
- **Menu `⋯` (Thêm thao tác):** **Chuyển tiếp duyệt thay**, **Bổ sung người duyệt**, **Giao hẳn bước**, **Gắn nhãn**, **Theo dõi đề xuất** / **Bỏ theo dõi**, **Chuyển sang loại khác**, **Tạo đề xuất tương tự**, **Sao chép liên kết**, **In mẫu Word**, **Hủy đề xuất**, **Vô hiệu hóa** (chỉ phiếu đã duyệt, bắt buộc lý do), **Xóa đề xuất nháp**.

### 5. Ký điện tử, in phiếu, liên kết và tạo công việc

- **Khóa tệp & Ký điện tử:** ở cột phải **Tệp đính kèm**, bấm biểu tượng ổ khóa để **Khóa tệp** PDF trước khi bấm biểu tượng bút **Trình ký điện tử**. Khi đến lượt ký và có quyền duyệt, bấm **Ký & duyệt** trong khối **Ký điện tử** và tự nhập **Mật khẩu xác thực ký điện tử \***.
- **In phiếu:** bấm **In** (trên phiếu khác trạng thái nháp) để mở bản in khổ A4 (**PHIẾU ĐỀ XUẤT**); người duyệt thay được ghi rõ `(thay mặt <tên>)`.
- **Liên kết & Công việc:** bấm **`+ Thêm`** ở khối **Liên kết** để gắn đề xuất/công việc/phiếu quy trình; khi đề xuất đã duyệt, bấm **`+ Tạo việc`** ở khối **Công việc thực hiện**.

### 6. Quản trị Loại đề xuất và xem Thống kê

- **Loại đề xuất** (`/requests/types`): người quản lý loại có các nút **Nhãn**, **Thay người duyệt** (xem trước và thay người duyệt hàng loạt), **Kiểm tra quá hạn**, **Nạp bộ mẫu**, **Thêm loại**, và thao tác **Sửa**, **Nhân bản**, **Ngừng** / **Dùng lại**, **Xóa** (loại đã có phiếu chỉ bấm **Ngừng**, không xóa được).
- **Thiết kế loại** (`/requests/types/<số>`): cấu hình 4 thẻ (**1. Thông tin chung & tùy chọn**, **2. Biểu mẫu nhập liệu**, **3. Luồng phê duyệt** — bắt buộc có ít nhất 1 bước, **4. Người theo dõi theo điều kiện**), **Xem trước biểu mẫu**, **Mẫu in Word** và **Lưu loại đề xuất**.
- **Thống kê** (`/requests/report`): chọn **Từ ngày**, **Đến ngày**, phòng ban → bấm **Xem báo cáo**. Bấm vào một dòng ở bảng **Theo loại đề xuất** để nhảy sang danh sách đề xuất đã lọc tương ứng. Hỗ trợ **Xuất Excel** và **In**.

## Ai thấy được gì

- **Người lập:** thấy phiếu mình tạo ở **Tôi tạo** và **Nháp**; chỉ thấy và lập được các loại đề xuất trong phạm vi phòng/người/vai trò được phép.
- **Người duyệt và người được ủy quyền:** thấy phiếu chờ duyệt ở **Cần tôi duyệt** và **Quá hạn** (dòng ủy quyền ghi rõ **Duyệt thay `<tên>` (ủy quyền)**).
- **Người theo dõi:** thấy phiếu ở **Tôi theo dõi** và có thể tự bật/tắt theo dõi với phiếu đã gửi.
- **Trưởng phòng / người có quyền xem toàn bộ:** thấy thêm thẻ **Phòng tôi** / **Tất cả**.
- **Người quản lý loại / có quyền vô hiệu hóa:** thấy công cụ quản trị trên `/requests/types` và trình thiết kế loại / nút **Vô hiệu hóa** phiếu đã duyệt.
- **Bảo mật nội dung:** trường hoặc liên kết vượt quyền xem hiển thị **Bảo mật — bạn không được xem** hoặc **Mục bảo mật (không có quyền xem)**.

## Khi gặp trục trặc

- **Nút Gửi duyệt bị khóa kèm “Thiếu người duyệt: …”**: chọn đủ người duyệt cho bước tự chọn (không chọn chính mình), hoặc báo người quản lý loại kiểm tra lại cấu hình bước duyệt.
- **“Loại đề xuất này bắt buộc đính kèm tệp khi gửi.”**: tải lên ít nhất 1 tệp ở mục đính kèm trước khi gửi.
- **“Tệp vượt quá giới hạn 3 MB.”** khi nhập bảng nhiều dòng: giảm dung lượng tệp `.xlsx`/`.xls`/`.csv` xuống dưới 3 MB.
- **“Trao đổi sẽ được mở sau khi gửi đề xuất.”**: phiếu còn ở trạng thái **Nháp** nên chưa bình luận được.
- **Không thấy nút Trình ký hoặc không xóa được tệp đính kèm**: phải **Khóa tệp** PDF trước thì mới trình ký được; tệp đang khóa không thể xóa cho tới khi mở khóa.
- **“Chưa có bước duyệt — cần ít nhất một bước mới lưu được loại đề xuất.”**: thêm tối thiểu 1 bước trong thẻ **3. Luồng phê duyệt** trước khi lưu loại.
- **Một số tính năng nâng cao chưa có**: thẻ duyệt nhanh trong **Tin nhắn** (mới có **Xử lý nhanh** trong **Thông báo**), nhắc duyệt thủ công từ người lập, nhắc sắp đến hạn trước SLA và leo thang tự động, xin ý kiến ngoài luồng/chèn bước duyệt động, và trình dựng luồng rẽ nhánh song song dạng cây.
