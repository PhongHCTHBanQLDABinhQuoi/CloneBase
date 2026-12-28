# Quy trình

> Dành cho: toàn thể cán bộ, viên chức (khởi tạo và xử lý phiếu theo bước); người theo dõi; trưởng phòng / quản lý trực tiếp; quản lý quy trình; người thiết kế quy trình và lãnh đạo xem toàn cơ quan
> Vào ở đâu: thanh bên trái → nhóm **Nghiệp vụ & Tự động** → **Quy trình** (`/workflow`)

## Làm được gì

Phân hệ **Quy trình** điều phối các luồng công việc nhiều bước có biểu mẫu nhập liệu riêng, thời hạn từng bước, việc cần làm ở mỗi bước, khóa tệp PDF trình ký điện tử, liên kết đề xuất, giao việc từ phiếu và chuyển tiếp sang quy trình khác. Phiếu được theo dõi qua **Phiếu** (danh sách) và **Bảng theo bước** (kéo thả Kanban).

Người thiết kế và quản lý quy trình có thể dựng biểu mẫu và các bước, cấu hình mẫu in Word, in **PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH** khổ A4, nhập phiếu hàng loạt từ tệp CSV/Excel, lưu trữ phiếu cũ, và xem **Báo cáo quy trình** cùng thống kê **Người xử lý**.

## Các việc thường làm

### 1. Tìm kiếm, lọc và tra nhanh phiếu

- Bước 1: Mở thẻ **Phiếu** (`/workflow`). Bấm nhanh 5 ô số đầu trang (**Chờ tôi xử lý**, **Tôi đang quá hạn**, **Tôi tạo (đang mở)**, **Đang theo dõi**, **Của nhân viên tôi**).
- Bước 2: Chọn phạm vi (**Tôi xử lý**, **Tôi tạo**, **Theo dõi**, **Đã xử lý**, **Nhân viên của tôi**, **Toàn cơ quan** hoặc **Tất cả tôi được xem**) và chip trạng thái (**Tất cả**, **Đang xử lý**, **Quá hạn**, **Hoàn thành**, **Thất bại**, **Đã hủy**, **Lưu trữ**).
- Bước 3: Lọc chi tiết theo từ khóa, **Quy trình**, **Đang ở bước**, **Người xử lý**, **Tạo từ** / **Đến**, **Nhãn**, hoặc nhập mã vào ô **Tra mã / số phiếu** → **Tra cứu**. Bấm **Excel** hoặc **CSV** để xuất danh sách đang lọc.

> Lưu ý: Phiếu **Đã lưu trữ** chỉ hiện khi chọn đúng chip trạng thái **Lưu trữ**; ô tìm kiếm không tìm trong các trường bảo mật.

### 2. Khởi tạo phiếu mới

- Bước 1: Bấm **Khởi tạo phiếu** ở đầu trang, tìm và chọn quy trình bạn được phép tạo (hoặc bấm **Tạo phiếu** trong thẻ **Quy trình**).
- Bước 2: Kiểm tra dòng giới thiệu (**Bắt đầu tại bước**, **Tổng cộng: … bước**, nhãn **Có bộ đếm số phiếu**).
- Bước 3: Điền **Tiêu đề phiếu \***, **Mô tả, ghi chú**, tích **Phiếu khẩn** nếu cần, điền các trường chung và trường đầu vào của bước đầu. Với bảng nhiều dòng, có thể bấm **Thêm dòng** hoặc **Nạp từ Excel / CSV** (chú ý ô **Nạp tệp sẽ thay toàn bộ dòng đang có**).
- Bước 4: Có thể chọn **Người xử lý bước đầu**, **Người theo dõi**, **Liên kết đề xuất**, và **Tài liệu đính kèm khác** (**Chọn tệp**). Bấm **Khởi tạo**.

### 3. Xử lý phiếu, trình ký, in và xử lý hàng loạt

- **Chi tiết phiếu:** bấm vào dòng phiếu để mở ngăn kéo **Chi tiết phiếu**:
  - Xem các dải nhắc đầu ngăn kéo (ủy quyền xử lý thay, quá hạn, **Hướng dẫn bước**, **Còn thiếu trường bắt buộc**).
  - Trong **Dữ liệu theo bước**, bấm **Nhập / sửa tại chỗ** → **Lưu dữ liệu bước** (hoặc bấm **Sửa** ở chân ngăn kéo).
  - Tích hoàn thành các mục ở **Việc cần làm ở bước này** trước khi chuyển bước; bấm **Khóa tệp** trên tệp PDF nếu cần bấm **Trình ký tệp** (khi đến lượt ký, bấm **Ký** và nhập mật khẩu đăng nhập).
  - Chân ngăn kéo có các nút theo quyền: **Chuyển bước** (quản lý quy trình có thể chọn nhảy vượt bước), **Hoàn thành** (chỉ ở bước kết thúc), **Trả về** (bắt buộc nhập **Lý do trả về \***), **Giao lại** (giữ nguyên hạn bước), **Thất bại** (chọn/nhập **Lý do thất bại \***; nếu chọn **Khác** bắt buộc nhập **Ghi chú**), **Hủy phiếu** (bắt buộc lý do), **Mở lại**, **Chuyển tiếp** (sang quy trình khác), **Giao việc**, **Lưu trữ** / **Bỏ lưu trữ**, **In phiếu** (A4, có ô **In kèm thảo luận**), **Sao chép liên kết**.
- **Xử lý hàng loạt:** tại thẻ **Phiếu**, tích chọn tối đa **20** phiếu **Đang xử lý** → bấm **Chuyển bước hàng loạt** hoặc **Trả về hàng loạt** → **Thực hiện**.
- **Bảng theo bước** (`/workflow?tab=board`): chọn quy trình để xem cột theo từng bước; kéo thả thẻ sang cột sau (**Chuyển bước**), cột trước (**Trả về**), **Hoàn thành (gần đây)** hoặc **Thất bại (gần đây)** — hộp thoại xác nhận sẽ mở trước khi lưu.

> Lưu ý: Tệp PDF phải bấm **Khóa tệp** trước thì mới hiện trong danh sách khi bấm **Trình ký tệp**. Phiếu đánh dấu **Thất bại** có thể **Mở lại** và được thống kê theo lý do; phiếu **Đã hủy** thì không.

### 4. Quản lý, thiết kế quy trình, mẫu in Word và nhập phiếu từ tệp

- Mở thẻ **Quy trình** (`/workflow?tab=templates`), bấm vào dòng để mở chi tiết với các nút **Tạo phiếu**, **Xem phiếu**, **Bảng theo bước**, **Thống kê & báo cáo**, **Người xử lý**, **Mẫu in**, **Nhập từ tệp**, **Lưu trữ hàng loạt**, **Chạy tự lưu trữ**, **Thiết kế**, **Nhân bản**, **Ngừng sử dụng** / **Kích hoạt**, **Xóa** (chỉ xóa khi chưa có phiếu). Người thiết kế có thêm **Nạp bộ mẫu chuẩn** và **Tạo quy trình**.
- **Thiết kế quy trình** (5 thẻ: **Thông tin**, **Các bước**, **Biểu mẫu**, **Quyền & tùy chọn**, **Mẫu email**): bấm **Xem trước biểu mẫu** để kiểm tra trước khi bấm **Lưu quy trình**. *(Lưu ý: ở thẻ **Mẫu email**, cấu hình được lưu nhưng máy chủ hiện chưa gửi thư ra ngoài.)*
- **Mẫu in Word:** bấm **Tải mẫu gợi ý**, tra **Biến dùng trong mẫu**, tải tệp `.docx` riêng qua **Thêm mẫu in**.
- **Nhập phiếu từ tệp:** bấm **Tải CSV mẫu** → chọn tệp `.csv`/`.txt`/`.xlsx` (≤ **5 MB** / 3.000 dòng, UTF-8, ngày `dd/mm/yyyy`) → ghép ít nhất một cột với **Tiêu đề phiếu** → **bắt buộc bấm `Chạy thử`** trước → kiểm tra/tải dòng lỗi → bấm **Nhập thật**.

### 5. Xem Báo cáo quy trình và Người xử lý

- **Báo cáo quy trình** (`/workflow?tab=report`): chọn **Quy trình** và khoảng ngày **Tạo từ** / **Đến** để xem 6 ô số, bảng **Theo bước**, **Phễu chuyển đổi**, **Theo bước và người xử lý**, **Lý do thất bại** (tô đỏ khi TB vượt hạn bước hoặc tỷ lệ chuyển đổi < 50%). Hỗ trợ xuất Excel/CSV.
- **Người xử lý** (`/workflow?tab=handlers`): lọc khoảng ngày, quy trình, phòng. Bấm vào một dòng để mở danh sách phiếu người đó đang giữ. Hỗ trợ **Excel**, **CSV**, **In**.

> Lưu ý: Một “lượt xử lý” tính mỗi lần phiếu rời bước (chuyển bước, trả về, hoàn thành, thất bại, hủy) — **không** tính lượt **Giao lại**, và lượt do người được ủy quyền làm thay vẫn tính cho người được giao.

## Ai thấy được gì

- **Cán bộ thông thường:** thấy các phiếu mình tạo, đang xử lý (hoặc xử lý thay), theo dõi, đã xử lý, hoặc thuộc phòng được xem mọi phiếu; chỉ tạo được phiếu ở những quy trình mở cho phòng mình.
- **Trưởng phòng / quản lý trực tiếp:** thấy thêm phạm vi **Nhân viên của tôi**.
- **Quản lý quy trình:** được chuyển vượt bước, sửa thông tin chung khi đã khóa, lưu trữ hàng loạt và chạy tự lưu trữ trên quy trình mình phụ trách.
- **Người có quyền xem toàn cơ quan / thiết kế quy trình:** thấy phạm vi **Toàn cơ quan**, các quy trình ngừng sử dụng, công cụ thiết kế, nhân bản, nạp mẫu chuẩn và quản lý mẫu in Word.
- **Trường bảo mật:** người không được chỉ định xem chỉ thấy dòng **🔒 Bảo mật — bạn không được xem**, không tìm ra qua ô tìm kiếm và không thấy trên bản in A4.

## Khi gặp trục trặc

- **“Không có quy trình nào bạn được tạo phiếu.”**: tài khoản chưa thuộc phòng được phép tạo phiếu của quy trình nào — liên hệ quản lý/người thiết kế quy trình.
- **“Còn thiếu trường bắt buộc: …” / “Phải hoàn thành hết trước khi chuyển bước.”**: điền đủ trường có dấu `*` và tích hết các mục trong **Việc cần làm ở bước này** trước khi chuyển bước.
- **“Thông tin chung đã khóa sau bước đầu tiên (quản lý quy trình vẫn sửa được).”**: người xử lý thường chỉ sửa được trường của bước hiện tại; nhờ quản lý quy trình nếu cần sửa tiêu đề hoặc thông tin chung.
- **“Mỗi lần tối đa 20 phiếu”**: bỏ bớt phiếu đang tích chọn trước khi xử lý hàng loạt.
- **Không thấy tệp PDF khi bấm Trình ký tệp**: quay lại khối **Tệp đính kèm** và bấm **Khóa tệp** trên tệp PDF đó trước.
- **Nút Nhập thật bị khóa**: phải bấm **Chạy thử** trước và đảm bảo có ít nhất 1 dòng hợp lệ (cùng ít nhất 1 cột ghép với **Tiêu đề phiếu**).
- **Một số tính năng nâng cao chưa có**: gửi email thật theo sự kiện bước (hiện mới lưu cấu hình), nhắc sắp đến hạn trước khi quá hạn và leo thang tự động, luồng rẽ nhánh song song dạng cây, chuyển bước ngay trong thông báo/điện thoại và mã QR tra cứu trên bản in.
