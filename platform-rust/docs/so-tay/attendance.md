# Chấm công & Phân ca

> Dành cho: toàn thể cán bộ, viên chức, người lao động; người phụ trách nhóm phân ca; trưởng phòng duyệt bảng công; bộ phận Hành chính – Tổng hợp
> Vào ở đâu: thanh bên trái → nhóm **Nhân sự** → **Chấm công** (`/attendance`)

## Làm được gì

Phân hệ **Chấm công & Phân ca** phục vụ việc chấm công vào/ra hằng ngày, theo dõi bảng công cá nhân và xác nhận bảng công tháng. Cán bộ có thể gửi đề xuất chấm công bổ sung khi quên chấm, đăng ký làm thêm giờ, hoặc đề xuất đổi ca và khai báo không sẵn sàng (nếu thuộc nhóm phân ca).

Người phụ trách nhóm và bộ phận Hành chính – Tổng hợp có thể lập lịch phân ca, đăng ca mở, khóa phân ca, chấm công hộ, nhập dữ liệu từ máy chấm công (tệp CSV), duyệt – chốt – mở lại và in bảng công tổng hợp khổ A4 ngang.

## Các việc thường làm

### 1. Chấm công vào/ra hằng ngày

- Bước 1: Mở thẻ **Hôm nay** (mặc định khi vào `/attendance`).
- Bước 2: Xem thông tin trong thẻ **Chấm công hôm nay — `<ngày>`**: **Ca làm việc**, **Giờ vào / ra**, **Trạng thái**, **Đi muộn** / **Về sớm** (nếu có), **Cách kiểm tra**, **Địa chỉ IP**.
- Bước 3: Nhập **Ghi chú (không bắt buộc)** nếu cần, rồi bấm **Chấm vào** hoặc **Chấm ra**.
- Bước 4: Kiểm tra lại ở thẻ **Lần chấm trong ca**. Nếu quên chấm, bấm **Quên chấm? Tự đề xuất chấm công** để chuyển sang thẻ **Đề xuất**.

> Lưu ý: Nếu cách kiểm tra yêu cầu mạng cơ quan mà bạn đang dùng mạng ngoài (hiển thị **— ngoài mạng cơ quan**), nút **Chấm vào** sẽ bị khóa. Nếu yêu cầu định vị (GPS), hãy cho phép trình duyệt truy cập vị trí.

### 2. Xem bảng công cá nhân và xác nhận bảng công tháng

- Bước 1: Mở thẻ **Bảng công** (`/attendance?tab=my`) và chọn **Tháng**.
- Bước 2: Chuyển giữa hai chế độ xem **Lưới tuần** (T2–CN) và **Bảng** (cột **Ngày**, **Ca**, **Vào**, **Ra**, **Trạng thái**, **Muộn / sớm (phút)**, **Ký hiệu**).
- Bước 3: Xem 4 ô tổng hợp tháng: công thực tế/chuẩn, số lần muộn–sớm (`<30′` / `≥30′`), nghỉ phép, và làm thêm đã duyệt.
- Bước 4: Bấm vào một ngày bất kỳ để mở hộp **Chi tiết công ngày `<ngày>`**. Khi bảng công tháng chưa chốt và đang xem của chính mình, có thể bấm **Tạo đề xuất cho ngày này** (với ngày không sau hôm nay) hoặc **Đăng ký làm thêm ngày này**.
- Bước 5: Khi thẻ **Xác nhận bảng công tháng** bật cho phép xác nhận: bấm **Đồng ý** nếu số liệu đúng, hoặc bấm **Có ý kiến** → nhập **Nội dung ý kiến** trong hộp **Ý kiến về bảng công** để gửi phản hồi.

> Lưu ý: Khi người có quyền quản lý bảng công chuyển sang xem bảng công của nhân sự khác, các nút chấm công, tạo đề xuất và xác nhận sẽ ẩn đi; bấm **Về bảng công tổng hợp** để quay lại.

### 3. Gửi và duyệt đề xuất chấm công bổ sung, làm thêm giờ, đổi ca

- Mở thẻ **Đề xuất** (`/attendance?tab=requests`) và chọn một trong 3 loại: **Chấm công bổ sung**, **Làm thêm giờ**, **Đổi ca**. Lọc theo phạm vi (**Của tôi**, **Chờ tôi duyệt**, **Phạm vi phụ trách**), trạng thái hoặc tháng.
- **Tự đề xuất chấm công:**
  - Bấm **Tự đề xuất chấm công**, nhập **Ngày** (không được sau hôm nay), **Loại đề xuất**, **Giờ vào**, **Giờ ra**, **Lý do / giải trình**, đính kèm **Tệp minh chứng** (nếu có) rồi bấm **Gửi**.
- **Đăng ký làm thêm giờ:**
  - Bấm **Đăng ký làm thêm**, điền **Ngày làm thêm**, **Hình thức quy đổi** (**Trả tiền** / **Nghỉ bù**, nếu chính sách cho chọn), **Từ giờ**, **Đến giờ**, **Lý do, nội dung công việc**. Người quản lý bảng công có thêm ô **Người làm thêm (trống = tôi)** để đăng ký hộ.
  - Bấm **Xem trước** để kiểm tra số giờ, quy đổi và cảnh báo vượt giới hạn (cần nhập ngày và khung giờ trước), rồi bấm **Gửi**. Danh sách có thể xuất **CSV** hoặc **Excel**.
- **Đề xuất đổi ca:**
  - Bấm **Đề xuất đổi ca**, chọn **Người đổi ca**, **Ngày đổi ca**, **Ngày trả ca (nếu khác)**, nhập **Lý do** rồi bấm **Gửi**.
- **Duyệt hoặc xử lý phiếu:** bấm vào một dòng để mở ngăn chi tiết bên phải.
  - Người duyệt bấm **Duyệt** hoặc **Không duyệt** (bắt buộc nhập lý do).
  - Người tạo có thể bấm **Hủy đề xuất** khi phiếu còn chờ.
  - Người được đề nghị đổi ca có thể bấm **Từ chối đổi ca** (bắt buộc lý do).
  - Với làm thêm giờ: có bước **Khai giờ thực tế** (**Giờ bắt đầu thực tế**, **Giờ kết thúc thực tế**, **Ghi chú**), sau đó người duyệt bấm **Xác nhận giờ thực tế** hoặc **Thu hồi** phiếu đã duyệt (bắt buộc lý do).

### 4. Xem lịch phân ca, khai báo không sẵn sàng và nhận ca mở

- Mở thẻ **Lịch làm việc** (`/attendance?tab=schedule`), chọn nhóm ở ô **Chọn nhóm phân ca** và tháng.
- **Khai báo không sẵn sàng (thành viên):** bấm **Khai không sẵn sàng**, nhập **Từ ngày**, **Đến ngày**, khung giờ (để trống nếu cả ngày), **Lý do** rồi bấm **Lưu**. Có thể xem hoặc bấm **Xóa** trong khối **Khai báo không sẵn sàng sắp tới của tôi**.
- **Ca mở:** thành viên bấm **Nhận ca** hoặc **Hủy đăng ký** trong khối **Ca mở**. Người phụ trách nhóm bấm **Đăng ca mở** (chọn **Ngày**, **Ca**, **Số người cần**, **Ghi chú**), có thể **Hủy ca**, **Nhận** hoặc **Từ chối** (bắt buộc lý do) đăng ký của thành viên.
- **Phân ca trên lưới (người phụ trách nhóm / có quyền phân ca):**
  - Bấm trực tiếp vào ô trên lưới để chọn ca (**Nghỉ**, **Xóa ô**, hoặc chọn ca cụ thể); hoặc chọn một ca mẫu ở ô **Không chọn bút** / kéo thả thẻ ca vào ô trên lưới.
  - Có thể dùng **Sao chép tuần** để chép lịch sang 1–8 tuần sau, **Khóa phân ca** / **Mở khóa**, hoặc **Thêm nhóm** / **Sửa nhóm** / **Xóa nhóm**.

> Lưu ý: Sau khi gán ca trên lưới, thay đổi mới chỉ tạm hiển thị trên màn hình (viền nét đứt, chữ nghiêng). Bạn **phải** bấm **Lưu `<N>` ô** để lưu nháp, rồi bấm **Xuất bản (`<N>`)** thì lịch mới chính thức và gửi thông báo cho nhân viên. Bấm **Bỏ thay đổi** nếu muốn hủy các ô vừa chỉnh.

### 5. Quản lý, duyệt, chốt và in bảng công tổng hợp

- Bước 1: Mở thẻ **Bảng công tổng hợp** (`/attendance?tab=timesheet`), lọc theo tháng, phòng ban, **Nhóm phân ca**, hoặc gõ ô **Tìm tên...** rồi nhấn `Enter`. Bấm tên nhân sự để mở bảng công chi tiết của người đó.
- Bước 2: Ở thẻ **Xác nhận của nhân sự**, lọc **Mọi tình trạng** (**Đồng ý**, **Có ý kiến**, **Chưa xác nhận**). Tích chọn nhân sự chưa xác nhận rồi bấm **Nhắc `<N>` người đã chọn** (hoặc không tích để bấm **Nhắc mọi người chưa xác nhận**). Bấm **Phản hồi** ở dòng đã có ý kiến để trả lời.
- Bước 3: Bấm **Chốt** để chốt bảng công tháng (hệ thống sẽ cảnh báo nếu còn đề xuất chờ duyệt hoặc người chưa xác nhận). Nếu cần điều chỉnh sau khi chốt, bấm **Mở lại** và nhập **Lý do**.
- Bước 4: Cấp duyệt bấm **Duyệt** (nếu phụ trách nhiều phòng, hộp **Duyệt bảng công — chọn phòng** cho phép tích chọn từng phòng rồi bấm **Duyệt `<N>` phòng**) hoặc **Trả lại** (bắt buộc nhập **Lý do**).
- Bước 5: Bấm **CSV**, **Excel** hoặc **In** (cửa sổ in A4 ngang). Nếu có quyền xem toàn cơ quan, có thể bấm **Xem** ở khối **Số liệu chuyển tính lương**.

> Lưu ý: Sau khi **Chốt** bảng công, cán bộ không thể chấm công, chỉnh lịch phân ca hay gửi đề xuất bổ sung cho tháng đó nữa cho tới khi được **Mở lại**.

### 6. Chấm công hộ, tra nhật ký và nhập máy chấm công (CSV)

- Mở thẻ **Dữ liệu chấm công** (`/attendance?tab=punches`), gồm 3 mục con: **Nhật ký chấm**, **Đã chấm hộ**, **Nhập máy chấm công**.
- **Tra nhật ký:** ở **Nhật ký chấm**, chọn nhân sự, **Từ ngày**, **Đến ngày**, **Nguồn** (**Web** / **Máy chấm công**). Người quản trị có nút **Xóa** kèm **Lý do xóa** cho lần chấm sai.
- **Chấm công hộ:** bấm **Chấm công hộ**, chọn một hoặc nhiều **Nhân sự**, **Ngày**, **Giờ vào**, **Giờ ra**, nhập **Lý do chấm công hộ** rồi bấm **Chấm công**. Kết quả lưu tại mục **Đã chấm hộ**.
- **Nhập từ máy chấm công:** ở **Nhập máy chấm công**, có thể bấm **Tải tệp CSV mẫu** (`mau-nhap-cham-cong.csv`), sau đó chọn tệp `.csv`/`.txt` (mã hóa UTF-8, tối đa 4 MB). Hệ thống xem trước số dòng hợp lệ, trùng, lỗi và từng dòng lỗi — kiểm tra xong bấm **Nhập `<N>` lần chấm**.

### 7. Thiết lập ca, địa điểm, cách chấm công và ký hiệu (dành cho quản trị)

- Mở thẻ **Thiết lập** (`/attendance?tab=config`), gồm 5 mục con:
  - **Ca làm việc**: **Thêm ca**, sửa hoặc xóa (không xóa được ca mặc định).
  - **Nhóm phân ca**: **Thêm nhóm**, sửa hoặc xóa.
  - **Địa điểm**: **Thêm địa điểm** (có nút **Lấy vị trí hiện tại** để điền nhanh vĩ độ/kinh độ, đặt bán kính 10–5000 m).
  - **Cách chấm công**: **Thêm chính sách** áp riêng theo nhóm phân ca hoặc một nhân sự.
  - **Thiết lập chung**: bấm **Sửa thiết lập** để cấu hình cách kiểm tra mặc định, dải IP cơ quan, khung ghép ca, giới hạn đề xuất, hệ số/giới hạn làm thêm giờ và cấp duyệt; bấm **Ký hiệu bảng công** để chỉnh ký hiệu hiển thị và thứ tự ưu tiên.

## Ai thấy được gì

- **Mọi cán bộ**: thấy 3 thẻ **Hôm nay**, **Bảng công** (của chính mình) và **Đề xuất** (phạm vi **Của tôi** và **Chờ tôi duyệt**).
- **Thành viên nhóm phân ca**: thấy thêm thẻ **Lịch làm việc** (xem lịch nhóm, khai không sẵn sàng, đăng ký ca mở) và nút **Đề xuất đổi ca**, **Không sẵn sàng** ở thẻ **Bảng công**.
- **Người phụ trách nhóm / có quyền phân ca**: thêm quyền tạo/sửa/xóa nhóm, gán ca, lưu nháp, **Sao chép tuần**, **Xuất bản**, đăng/hủy ca mở, duyệt/từ chối nhận ca mở và khóa/mở khóa phân ca nhóm.
- **Người quản lý bảng công / cấp duyệt**: thấy thẻ **Bảng công tổng hợp**, chọn xem được bảng công người khác, đăng ký làm thêm hộ người khác, và tra **Nhật ký chấm** trong phạm vi phụ trách (phải chọn đúng một nhân sự nếu không có quyền xem toàn cơ quan).
- **Người có quyền chấm công hộ**: thấy thẻ **Dữ liệu chấm công** với mục **Đã chấm hộ** và nút **Chấm công hộ**.
- **Người có quyền xem toàn cơ quan**: tra được nhật ký của mọi nhân sự và xem khối **Số liệu chuyển tính lương**.
- **Quản trị phân hệ chấm công**: thấy thêm thẻ **Thiết lập**, mục **Nhập máy chấm công**, nút **Xóa** lần chấm sai, khóa phân ca toàn cơ quan và **Phản hồi** ý kiến xác nhận bảng công.

## Khi gặp trục trặc

- **“Trình duyệt đang chặn quyền định vị…” / “Không xác định được vị trí…” / “Hết giờ chờ định vị…” / “Trình duyệt này không hỗ trợ định vị (cần HTTPS).”**: bật GPS trên thiết bị, cấp quyền vị trí cho trang trong cài đặt trình duyệt và truy cập bằng HTTPS (hoặc ra nơi thoáng hơn nếu bắt sóng kém).
- **Dòng “— ngoài mạng cơ quan” và nút Chấm vào bị khóa**: kết nối lại Wi-Fi/LAN cơ quan; nếu đi công tác hoặc làm ngoài hợp lệ, dùng **Tự đề xuất chấm công** ở thẻ **Đề xuất**.
- **Banner “Bảng công tháng này đã chốt.”**: không thể chấm công, sửa lịch hay gửi đề xuất cho tháng đó. Liên hệ Hành chính – Tổng hợp hoặc quản trị nếu cần **Mở lại bảng công**.
- **Cảnh báo đỏ về đi muộn/về sớm từ 30 phút (ký hiệu cờ `⚑` trong bảng tổng hợp)**: hệ thống nhắc khi số lần muộn/sớm ≥ 30 phút trong tháng đủ điều kiện hạ bậc xếp loại theo QĐ 09 — cần rà soát và giải trình kịp thời nếu có sai sót chấm công.
- **“Nhập ngày và khung giờ trước.”**: khi bấm **Xem trước** đăng ký làm thêm giờ, cần điền đủ ngày và giờ bắt đầu/kết thúc trước.
- **“Tệp quá 4 MB.”**: chia nhỏ tệp CSV xuất từ máy chấm công xuống dưới 4 MB và lưu ở định dạng UTF-8.
- **“Trình duyệt đã chặn cửa sổ in.”**: bật cho phép cửa sổ bật lên (pop-up) cho trang web này rồi bấm **In** lại.
- **Không thấy dữ liệu ở Nhật ký chấm**: nếu bạn không có quyền xem toàn cơ quan, hãy chọn một nhân sự cụ thể thuộc phạm vi phụ trách ở ô lọc.
